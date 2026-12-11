/** A replacement of original[start, end) with `text`. */
export interface Hunk {
  start: number;
  end: number;
  text: string;
}

const TOKEN = /\s+|[\p{L}\p{M}\p{N}_'\u2019]+|./gsu;

export function tokenize(text: string): string[] {
  return text.match(TOKEN) ?? [];
}

const MAX_DP_CELLS = 4_000_000;

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/** Smallest single replacement turning `a` into `b` (common prefix/suffix trimmed). */
export function minimalSpan(a: string, b: string): Hunk | null {
  if (a === b) return null;
  let prefix = 0;
  const maxPrefix = Math.min(a.length, b.length);
  while (prefix < maxPrefix && a.charCodeAt(prefix) === b.charCodeAt(prefix)) prefix++;
  if (prefix > 0 && isLowSurrogate(a.charCodeAt(prefix))) prefix--;
  let suffix = 0;
  const maxSuffix = Math.min(a.length, b.length) - prefix;
  while (suffix < maxSuffix && a.charCodeAt(a.length - 1 - suffix) === b.charCodeAt(b.length - 1 - suffix)) suffix++;
  if (suffix > 0 && isLowSurrogate(a.charCodeAt(a.length - suffix))) suffix--;
  return { start: prefix, end: a.length - suffix, text: b.slice(prefix, b.length - suffix) };
}

/**
 * Word-level diff from `a` to `b`, as non-overlapping hunks in ascending order
 * with offsets into `a`. Small hunks keep untouched words (and their formatting)
 * intact when applied to rich-text editors.
 */
export function diffHunks(a: string, b: string): Hunk[] {
  if (a === b) return [];
  const ta = tokenize(a);
  const tb = tokenize(b);
  let pre = 0;
  while (pre < ta.length && pre < tb.length && ta[pre] === tb[pre]) pre++;
  let suf = 0;
  while (suf < ta.length - pre && suf < tb.length - pre && ta[ta.length - 1 - suf] === tb[tb.length - 1 - suf]) suf++;

  const midA = ta.slice(pre, ta.length - suf);
  const midB = tb.slice(pre, tb.length - suf);

  const offsets: number[] = [0];
  for (const t of ta) offsets.push(offsets[offsets.length - 1] + t.length);
  const startA = offsets[pre];
  const startB = tb.slice(0, pre).join('').length;

  const n = midA.length;
  const m = midB.length;
  if (n === 0 || m === 0 || (n + 1) * (m + 1) > MAX_DP_CELLS) {
    return [{ start: startA, end: offsets[ta.length - suf], text: midB.join('') }];
  }

  // LCS table over the differing middle section.
  const w = m + 1;
  const dp = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * w + j] = midA[i] === midB[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
    }
  }

  const hunks: Hunk[] = [];
  let i = 0;
  let j = 0;
  let posA = startA;
  let posB = startB;
  let open: Hunk | null = null;
  const bText = b;
  const flush = () => {
    if (open) {
      hunks.push(open);
      open = null;
    }
  };
  while (i < n || j < m) {
    if (i < n && j < m && midA[i] === midB[j]) {
      flush();
      posA += midA[i].length;
      posB += midB[j].length;
      i++;
      j++;
    } else if (j < m && (i === n || dp[i * w + j + 1] >= dp[(i + 1) * w + j])) {
      open ??= { start: posA, end: posA, text: '' };
      open.text += bText.slice(posB, posB + midB[j].length);
      posB += midB[j].length;
      j++;
    } else {
      open ??= { start: posA, end: posA, text: '' };
      posA += midA[i].length;
      open.end = posA;
      i++;
    }
  }
  flush();
  return hunks;
}

export function applyHunks(a: string, hunks: Hunk[]): string {
  let out = '';
  let pos = 0;
  for (const h of hunks) {
    out += a.slice(pos, h.start) + h.text;
    pos = h.end;
  }
  return out + a.slice(pos);
}
