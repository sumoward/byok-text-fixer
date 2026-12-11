const PREAMBLE =
  /^(?:sure[,!.]?\s*)?(?:here(?:'s| is)|below is)\s+(?:the|your)\s+(?:corrected|fixed|revised|edited|improved|updated|proofread|polished|rewritten|tightened|polite)[^\n:]{0,60}:[ \t]*\n+/i;

const QUOTE_PAIRS: Array<[string, string]> = [
  ['"', '"'],
  ['\u201c', '\u201d'],
  ["'", "'"],
  ['\u2018', '\u2019'],
];

const THINK_TAG = /<\/?(think|thinking|reasoning)>/i;
const TEXT_TAG = /<\/?text>/i;

function stripThinking(s: string, original: string): string {
  // Literal tags in the user's own text must survive.
  if (THINK_TAG.test(original)) return s;
  let out = s.replace(/<(think|thinking|reasoning)>[\s\S]*?<\/\1>/gi, '');
  // Unterminated reasoning block at the start: nothing usable after it.
  out = out.replace(/^\s*<(think|thinking|reasoning)>[\s\S]*$/i, '');
  return out;
}

function stripTextTags(s: string, original: string): string {
  if (TEXT_TAG.test(original)) {
    // Only remove an outer wrapper the original did not have.
    const t = s.trim();
    const o = original.trim();
    const wrapped = (x: string) => /^<text>/i.test(x) && /<\/text>$/i.test(x);
    return wrapped(t) && !wrapped(o) ? t.replace(/^<text>\s?/i, '').replace(/\s?<\/text>$/i, '') : s;
  }
  const m = s.match(/<text>\s?([\s\S]*?)\s?<\/text>/i);
  if (m) return m[1];
  return s.replace(/^\s*<text>\s?/i, '').replace(/\s?<\/text>\s*$/i, '');
}

function stripFence(s: string, original: string): string {
  if (original.trimStart().startsWith('```')) return s;
  const m = s.trim().match(/^```[\w-]*[ \t]*\n([\s\S]*?)\n?```$/);
  return m ? m[1] : s;
}

function stripQuotes(s: string, original: string): string {
  const t = s.trim();
  const o = original.trim();
  for (const [open, close] of QUOTE_PAIRS) {
    if (t.length >= 2 && t.startsWith(open) && t.endsWith(close) && !(o.startsWith(open) && o.endsWith(close))) {
      return t.slice(open.length, t.length - close.length);
    }
  }
  return s;
}

/**
 * Turns a raw model completion into replacement text for `original`:
 * strips reasoning blocks, wrapper tags, code fences, chatty preambles and
 * stray quotes, and re-applies the original's leading/trailing whitespace.
 */
export function cleanModelOutput(raw: string, original: string): string {
  let s = raw;
  if (!original.includes('\r')) s = s.replace(/\r\n?/g, '\n');
  s = stripThinking(s, original);
  s = stripTextTags(s, original);
  s = stripFence(s, original);
  if (!PREAMBLE.test(original)) s = s.replace(PREAMBLE, '');
  s = stripQuotes(s, original);
  const core = s.trim();
  if (!core) throw new Error('The model returned an empty response.');
  const lead = original.match(/^\s*/)?.[0] ?? '';
  const trail = original.match(/\s*$/)?.[0] ?? '';
  return lead + core + trail;
}
