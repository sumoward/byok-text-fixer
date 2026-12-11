import { describe, expect, it } from 'vitest';
import { applyHunks, diffHunks, minimalSpan, tokenize } from '../src/shared/diff';

describe('tokenize', () => {
  it('splits words, whitespace and punctuation', () => {
    expect(tokenize("Don't stop, café!\n")).toEqual(["Don't", ' ', 'stop', ',', ' ', 'café', '!', '\n']);
  });
});

describe('minimalSpan', () => {
  it('returns null for identical strings', () => {
    expect(minimalSpan('abc', 'abc')).toBeNull();
  });

  it('trims common prefix and suffix', () => {
    expect(minimalSpan('I recieve mail', 'I receive mail')).toEqual({ start: 5, end: 7, text: 'ei' });
    expect(minimalSpan('hello world', 'hello, world')).toEqual({ start: 5, end: 5, text: ',' });
    expect(minimalSpan('hello  world', 'hello world')).toEqual({ start: 6, end: 7, text: '' });
  });

  it('never splits surrogate pairs', () => {
    const span = minimalSpan('a \u{1F600} b', 'a \u{1F601} b')!;
    expect(span.text).toBe('\u{1F601}');
    expect(span.end - span.start).toBe(2);
  });
});

describe('diffHunks', () => {
  const cases: Array<[string, string]> = [
    ['teh quick brown fox jump over teh dog', 'The quick brown fox jumps over the dog.'],
    ['i dont know', "I don't know."],
    ['same', 'same'],
    ['', 'new text'],
    ['old text', ''],
    ['line one\nline too\n\nline three', 'Line one.\nLine two.\n\nLine three.'],
    ['Bonjour, je suis tres content', 'Bonjour, je suis très content.'],
  ];

  it.each(cases)('applying hunks for %j reproduces the fixed text', (a, b) => {
    expect(applyHunks(a, diffHunks(a, b))).toBe(b);
  });

  it('produces small word-level hunks in ascending order', () => {
    const a = 'teh quick brown fox jump over teh dog';
    const hunks = diffHunks(a, 'the quick brown fox jumps over the dog');
    expect(hunks).toEqual([
      { start: 0, end: 3, text: 'the' },
      { start: 20, end: 24, text: 'jumps' },
      { start: 30, end: 33, text: 'the' },
    ]);
  });

  it('represents pure insertions as empty ranges', () => {
    expect(diffHunks('hello world', 'hello, world')).toEqual([{ start: 5, end: 5, text: ',' }]);
  });

  it('falls back to a single hunk for huge rewrites', () => {
    const a = Array.from({ length: 3000 }, (_, i) => `a${i}`).join(' ');
    const b = Array.from({ length: 3000 }, (_, i) => `b${i}`).join(' ');
    const hunks = diffHunks(a, b);
    expect(hunks).toHaveLength(1);
    expect(applyHunks(a, hunks)).toBe(b);
  });

  it('round-trips random edits', () => {
    const words = ['the', 'teh', 'cat', 'sat', ',', '.', 'on', 'mat', '\n', 'a'];
    let seed = 42;
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const make = () => Array.from({ length: 5 + Math.floor(rand() * 30) }, () => words[Math.floor(rand() * words.length)]).join(rand() > 0.5 ? ' ' : '');
    for (let i = 0; i < 200; i++) {
      const a = make();
      const b = make();
      expect(applyHunks(a, diffHunks(a, b))).toBe(b);
    }
  });
});
