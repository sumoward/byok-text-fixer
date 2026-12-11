import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FixController, type FixFn } from '../src/content/controller';
import { hideToast } from '../src/content/toast';
import { installExecCommand, removeExecCommand } from './helpers';

function toast(): { text: string; tone: string; click: (label: string) => void } | null {
  const host = document.getElementById('byok-text-fixer-toast') as (HTMLElement & { __shadow?: ShadowRoot }) | null;
  if (!host?.__shadow) return null;
  const box = host.__shadow.querySelector('.toast')!;
  return {
    text: box.querySelector('.msg')!.textContent!,
    tone: box.className.replace('toast ', ''),
    click: (label) => [...box.querySelectorAll('button')].find((b) => b.textContent === label)!.click(),
  };
}

function setup(html: string, fix: FixFn) {
  document.body.innerHTML = html;
  (document.getElementById('f') as HTMLElement).focus();
  return new FixController(fix, document);
}

beforeEach(() => installExecCommand());
afterEach(() => {
  hideToast();
  removeExecCommand();
});

describe('FixController', () => {
  it('fixes the focused textarea and offers undo', async () => {
    const fix = vi.fn<FixFn>(async () => ({ ok: true, text: 'The fox jumps.' }));
    const c = setup('<textarea id="f">teh fox jump</textarea>', fix);
    await c.run('fix', 1000);
    const ta = document.getElementById('f') as HTMLTextAreaElement;
    expect(fix).toHaveBeenCalledWith('teh fox jump', 'fix');
    expect(ta.value).toBe('The fox jumps.');
    expect(toast()).toMatchObject({ text: 'Fixed 2 changes.', tone: 'success' });
    toast()!.click('Undo');
    expect(ta.value).toBe('teh fox jump');
    expect(toast()).toBeNull();
  });

  it('shows a busy toast while waiting and passes the mode', async () => {
    let resolve!: (v: { ok: true; text: string }) => void;
    const fix = vi.fn<FixFn>(() => new Promise((r) => (resolve = r)));
    const c = setup('<input id="f" value="helo">', fix);
    const run = c.run('polite', 1000);
    expect(toast()?.text).toBe('Fixing\u2026');
    await c.run('polite', 1000); // ignored while busy
    expect(fix).toHaveBeenCalledTimes(1);
    resolve({ ok: true, text: 'Hello' });
    await run;
    expect((document.getElementById('f') as HTMLInputElement).value).toBe('Hello');
    expect(fix).toHaveBeenCalledWith('helo', 'polite');
  });

  it('fixes inputs that contain non-breaking spaces', async () => {
    const c = setup('<input id="f" value="teh\u00a0fox">', async () => ({ ok: true, text: 'the\u00a0fox' }));
    await c.run('fix', 1000);
    expect((document.getElementById('f') as HTMLInputElement).value).toBe('the\u00a0fox');
    expect(toast()?.tone).toBe('success');
  });

  it('refuses fixes that would exceed the input maxlength', async () => {
    const c = setup('<input id="f" maxlength="5" value="helo">', async () => ({ ok: true, text: 'Hello!' }));
    await c.run('fix', 1000);
    expect((document.getElementById('f') as HTMLInputElement).value).toBe('helo');
    expect(toast()).toMatchObject({ tone: 'error', text: expect.stringMatching(/length limit/) });
  });

  it('keeps inline images and offers no text Undo when a fix is only partly applied', async () => {
    const c = setup('<div id="f" contenteditable="true">teh  <img src="x.png">  fox</div>', async () => ({
      ok: true,
      text: 'the fox',
    }));
    await c.run('fix', 1000);
    const ed = document.getElementById('f')!;
    expect(ed.textContent).toBe('the    fox');
    expect(ed.querySelector('img')).not.toBeNull();
    expect(toast()?.text).toMatch(/adjusted/);
    const host = document.getElementById('byok-text-fixer-toast') as HTMLElement & { __shadow: ShadowRoot };
    expect([...host.__shadow.querySelectorAll('button')].map((x) => x.textContent)).not.toContain('Undo');
    expect(c.undo()).toBe(false);
    expect(ed.textContent).toBe('the    fox');
  });

  it('reports an error instead of pointing to Ctrl+Z when every change is blocked', async () => {
    const c = setup('<div id="f" contenteditable="true">the fox <img src="x.png"> jumps</div>', async () => ({
      ok: true,
      text: 'the fox jumps',
    }));
    await c.run('fix', 1000);
    const ed = document.getElementById('f')!;
    expect(ed.textContent).toBe('the fox  jumps');
    expect(ed.querySelector('img')).not.toBeNull();
    expect(toast()?.text).toMatch(/nothing was replaced/);
    expect(c.undo()).toBe(false);
  });

  it('reports provider errors without touching the field', async () => {
    const c = setup('<textarea id="f">teh</textarea>', async () => ({ ok: false, error: 'Authentication failed (401)' }));
    await c.run('fix', 1000);
    expect((document.getElementById('f') as HTMLTextAreaElement).value).toBe('teh');
    expect(toast()).toMatchObject({ text: 'Authentication failed (401)', tone: 'error' });
  });

  it('says so when nothing changed', async () => {
    const c = setup('<textarea id="f">Fine.</textarea>', async (t) => ({ ok: true, text: t }));
    await c.run('fix', 1000);
    expect(toast()?.text).toMatch(/no changes/);
  });

  it('does not apply if the user edited the field meanwhile', async () => {
    const ta = () => document.getElementById('f') as HTMLTextAreaElement;
    const c = setup('<textarea id="f">teh</textarea>', async () => {
      ta().value = 'teh and more';
      return { ok: true, text: 'The' };
    });
    await c.run('fix', 1000);
    expect(ta().value).toBe('teh and more');
    expect(toast()?.text).toMatch(/changed while fixing/);
  });

  it('refuses undo after further edits', async () => {
    const c = setup('<textarea id="f">teh</textarea>', async () => ({ ok: true, text: 'The' }));
    await c.run('fix', 1000);
    const ta = document.getElementById('f') as HTMLTextAreaElement;
    ta.value = 'Something else';
    expect(c.undo()).toBe(false);
    expect(ta.value).toBe('Something else');
    expect(toast()?.text).toMatch(/Ctrl\+Z/);
  });

  it('asks for focus when no field is focused', async () => {
    const fix = vi.fn<FixFn>();
    document.body.innerHTML = '<p>static</p>';
    await new FixController(fix, document).run('fix', 1000);
    expect(fix).not.toHaveBeenCalled();
    expect(toast()).toMatchObject({ tone: 'error', text: expect.stringMatching(/Focus a text field/) });
  });

  it('skips whitespace-only fields', async () => {
    const fix = vi.fn<FixFn>();
    await setup('<textarea id="f">   </textarea>', fix).run('fix', 1000);
    expect(fix).not.toHaveBeenCalled();
    expect(toast()?.text).toBe('Nothing to fix.');
  });

  it('fixes rich text editors in place and undoes', async () => {
    const c = setup('<div id="f" contenteditable="true">helo <b>wrold</b></div>', async () => ({ ok: true, text: 'Hello world!' }));
    await c.run('fix', 1000);
    const root = document.getElementById('f')!;
    expect(root.textContent).toBe('Hello world!');
    expect(root.querySelector('b')).not.toBeNull();
    expect(c.undo()).toBe(true);
    expect(root.textContent).toBe('helo wrold');
  });

  it('leaves no DOM behind once toasts are dismissed', async () => {
    const c = setup('<textarea id="f">teh</textarea>', async () => ({ ok: true, text: 'The' }));
    await c.run('fix', 1000);
    toast()!.click('\u00d7');
    expect(document.getElementById('byok-text-fixer-toast')).toBeNull();
  });
});
