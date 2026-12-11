// End-to-end check of the built extension (dist/) in a real, headed Chrome:
// loads it unpacked, points it at a mock OpenAI-compatible server, presses the
// real Alt+Shift+F hotkey via xdotool, and asserts in-place fixes + undo.
// Requires: a Chrome/Chromium that allows --load-extension (Chrome for Testing
// or Chromium), an X display, and xdotool. Run `npm run build` first.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const artifacts = join(root, 'e2e/artifacts');
const HOTKEY = process.env.HOTKEY || 'alt+shift+f';

const FIXES = [
  [/\bteh\b/g, 'the'],
  [/\bTeh\b/g, 'The'],
  [/\brecieve\b/g, 'receive'],
  [/\bwrold\b/g, 'world'],
  [/\bdont\b/g, "don't"],
  [/\bi\b/g, 'I'],
  [/\bmesage\b/g, 'message'],
];

const requests = [];
let failNext = false;

const PAGE = `<!doctype html><html><head><title>BYOK E2E Test</title>
<style>body{font:16px system-ui;margin:24px} textarea,input,[contenteditable]{display:block;width:600px;margin:12px 0;padding:6px;border:1px solid #888;font:inherit} [contenteditable]{min-height:60px}</style></head>
<body><h2>BYOK Text Fixer E2E</h2>
<textarea id="ta" rows="3">i dont think teh package will recieve on time</textarea>
<input id="inp" value="Keep this. teh wrold is big. Keep that.">
<div id="ce" contenteditable="true">Teh <b>important</b> mesage for teh <a href="#">wrold</a> today</div>
<textarea id="err" rows="2">teh error case</textarea>
</body></html>`;

function mockServer() {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const cors = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      };
      if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
      if (req.url === '/test.html') return res.writeHead(200, { 'Content-Type': 'text/html' }).end(PAGE);
      if (req.url === '/v1/chat/completions' && req.method === 'POST') {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          const json = JSON.parse(body);
          requests.push({ auth: req.headers.authorization, ...json });
          if (failNext) {
            failNext = false;
            return res
              .writeHead(401, { ...cors, 'Content-Type': 'application/json' })
              .end(JSON.stringify({ error: { message: 'Invalid key (mock)' } }));
          }
          const user = json.messages.at(-1).content;
          let text = user.replace(/^<text>\n/, '').replace(/\n<\/text>$/, '');
          for (const [re, rep] of FIXES) text = text.replace(re, rep);
          text = text.replace(/([a-z])$/, '$1.');
          // Simulate a chatty model so response parsing is exercised end to end.
          const content = `Here is the corrected text:\n\n${text.trim()}`;
          res
            .writeHead(200, { ...cors, 'Content-Type': 'application/json' })
            .end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }));
        });
        return;
      }
      res.writeHead(404, cors).end();
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

const results = [];
function check(name, cond, detail = '') {
  results.push({ name, ok: !!cond });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

async function waitFor(fn, timeout = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
}

/** Reads the toast inside the extension's closed shadow root via CDP (pierce: true). */
async function toastInfo(cdp) {
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  let host = null;
  const walk = (n) => {
    if (host) return;
    if (n.attributes && n.attributes.includes('id') && n.attributes[n.attributes.indexOf('id') + 1] === 'byok-text-fixer-toast') host = n;
    for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) walk(c);
  };
  walk(root);
  if (!host) return null;
  const texts = [];
  const buttons = [];
  const collect = (n) => {
    if (n.nodeType === 3 && n.nodeValue.trim()) texts.push(n.nodeValue.trim());
    if (n.nodeName === 'BUTTON') buttons.push(n);
    for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) collect(c);
  };
  collect(host);
  return { text: texts.filter((t) => !t.includes('{')).join(' '), buttons };
}

async function clickToastButton(cdp, page, label) {
  const info = await toastInfo(cdp);
  const btn = info?.buttons.find((b) => (b.children ?? []).some((c) => c.nodeValue === label));
  if (!btn) return false;
  const { model } = await cdp.send('DOM.getBoxModel', { backendNodeId: btn.backendNodeId });
  const [x1, y1, , , x3, y3] = model.content;
  await page.mouse.click((x1 + x3) / 2, (y1 + y3) / 2);
  return true;
}

function pressHotkey() {
  const win = execFileSync('xdotool', ['search', '--name', 'BYOK E2E Test']).toString().trim().split('\n').at(-1);
  execFileSync('xdotool', ['windowactivate', '--sync', win]);
  execFileSync('xdotool', ['key', '--clearmodifiers', '--window', win, HOTKEY]);
}

const server = await mockServer();
const base = `http://127.0.0.1:${server.address().port}`;
const userDataDir = await mkdtemp(join(tmpdir(), 'byok-e2e-'));
await mkdir(artifacts, { recursive: true });

const context = await chromium.launchPersistentContext(userDataDir, {
  headless: false,
  executablePath: process.env.CHROME_PATH,
  viewport: { width: 1000, height: 700 },
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--no-first-run', '--no-default-browser-check'],
});

try {
  // Keep a tab open so closing the options page does not end the browser.
  const page = await context.newPage();
  const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const extId = new URL(sw.url()).host;
  check('extension service worker started', extId, extId);

  // The install handler opens the options page; verify it renders, then close it.
  let optionsPage = await waitFor(() => context.pages().find((p) => p !== page && p.url().includes('options.html')), 8000);
  // onInstalled can race browser window creation; the auto-open is best-effort.
  console.log(`info  options page auto-opened on install: ${!!optionsPage}`);
  if (!optionsPage) {
    optionsPage = await context.newPage();
    await optionsPage.goto(`chrome-extension://${extId}/options.html`);
  }
  {
    await optionsPage.waitForSelector('#provider option', { state: 'attached' });
    check('options page renders', (await optionsPage.locator('#provider option').count()) === 5);
    await optionsPage.screenshot({ path: join(artifacts, 'options.png'), fullPage: true });
    await optionsPage.close();
  }

  const commands = await sw.evaluate(() => chrome.commands.getAll());
  const shortcut = commands.find((c) => c.name === 'fix-text')?.shortcut;
  check('Alt+Shift+F registered for fix-text', /Alt\+Shift\+F/i.test(shortcut ?? ''), shortcut);

  await sw.evaluate(
    (baseUrl) =>
      chrome.storage.local.set({
        settings: { provider: 'openai-compatible', providers: { 'openai-compatible': { baseUrl, model: 'mock-model', apiKey: 'test-key' } } },
      }),
    `${base}/v1`,
  );

  await page.goto(`${base}/test.html`);
  await page.bringToFront();
  const cdp = await context.newCDPSession(page);
  const value = (sel) => page.$eval(sel, (el) => el.value);

  // 1. Full textarea.
  await page.focus('#ta');
  pressHotkey();
  const taFixed = await waitFor(async () => ((await value('#ta')).startsWith('I ') ? value('#ta') : null));
  check('textarea fixed in place via hotkey', taFixed === "I don't think the package will receive on time.", taFixed);
  const sys = requests.at(-1)?.messages[0].content ?? '';
  check('request used Fix-only prompt and API key', /smallest possible edits/.test(sys) && requests.at(-1).auth === 'Bearer test-key');
  const toast1 = await waitFor(() => toastInfo(cdp).then((t) => (t?.text.includes('Fixed') ? t : null)));
  check('success toast with Undo shown', toast1 && toast1.buttons.length === 2, toast1?.text);
  await page.screenshot({ path: join(artifacts, 'textarea-fixed.png') });

  // Native undo works because the edit went through execCommand('insertText').
  await page.focus('#ta');
  await page.keyboard.press('Control+z');
  check('Ctrl+Z restores original textarea text', (await value('#ta')) === 'i dont think teh package will recieve on time', await value('#ta'));

  // 2. Selection-only fix in an input.
  await page.$eval('#inp', (el) => {
    el.focus();
    el.setSelectionRange(11, 28);
  });
  pressHotkey();
  const inpFixed = await waitFor(async () => ((await value('#inp')).includes('the world') ? value('#inp') : null));
  check('input selection-only fix leaves the rest untouched', inpFixed === 'Keep this. the world is big. Keep that.', inpFixed);

  // Undo via the toast button.
  await waitFor(() => toastInfo(cdp).then((t) => t?.text.includes('Fixed')));
  check('toast Undo button clicked', await clickToastButton(cdp, page, 'Undo'));
  const inpUndone = await waitFor(async () => ((await value('#inp')).includes('teh wrold') ? value('#inp') : null), 3000);
  check('toast Undo reverts the fix', inpUndone === 'Keep this. teh wrold is big. Keep that.', inpUndone);
  check('toast removed after Undo (zero DOM when idle)', (await page.$('#byok-text-fixer-toast')) === null);

  // 3. contenteditable with formatting.
  await page.focus('#ce');
  pressHotkey();
  const ceText = await waitFor(async () => {
    const t = await page.$eval('#ce', (el) => el.textContent);
    return t.includes('message') ? t : null;
  });
  check('contenteditable fixed in place', ceText === 'The important message for the world today.', ceText);
  const ceHtml = await page.$eval('#ce', (el) => el.innerHTML);
  check('formatting preserved (<b>, <a>)', /<b>important<\/b>/.test(ceHtml) && /<a href="#">world<\/a>/.test(ceHtml), ceHtml);
  await page.screenshot({ path: join(artifacts, 'contenteditable-fixed.png') });
  // Rich editors get one undo step per corrected word.
  let presses = 0;
  let ceUndone = '';
  while (presses < 10 && ceUndone !== 'Teh important mesage for teh wrold today') {
    await page.keyboard.press('Control+z');
    presses++;
    ceUndone = await page.$eval('#ce', (el) => el.textContent);
  }
  check('Ctrl+Z steps back through contenteditable corrections', ceUndone === 'Teh important mesage for teh wrold today', `${presses} presses`);
  check('formatting intact after native undo', /<b>important<\/b>/.test(await page.$eval('#ce', (el) => el.innerHTML)));

  // 4. Provider error surfaces as a toast and leaves the field alone.
  failNext = true;
  await page.focus('#err');
  pressHotkey();
  const errToast = await waitFor(() => toastInfo(cdp).then((t) => (t?.text.includes('Authentication') ? t : null)));
  check('provider error shown in toast', errToast, errToast?.text);
  check('field untouched on error', (await value('#err')) === 'teh error case');
  await page.screenshot({ path: join(artifacts, 'error-toast.png') });

  // 5. Mode command via settings: Tighten as default mode.
  await sw.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({ settings: { ...settings, defaultMode: 'tighten' } });
  });
  await page.focus('#err');
  pressHotkey();
  await waitFor(async () => (await value('#err')).startsWith('the'));
  check('default mode setting switches the prompt (Tighten)', /concise/.test(requests.at(-1)?.messages[0].content ?? ''));
} catch (err) {
  console.error(err);
  results.push({ name: 'uncaught error', ok: false });
} finally {
  await context.close();
  server.close();
  await rm(userDataDir, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
