import { describe, expect, it } from 'vitest';
import { cleanModelOutput } from '../src/shared/parse';

describe('cleanModelOutput', () => {
  it('returns plain output as-is', () => {
    expect(cleanModelOutput('Hello, world.', 'helo world')).toBe('Hello, world.');
  });

  it('restores the original leading and trailing whitespace', () => {
    expect(cleanModelOutput('Fixed text.', '  fixd text  \n')).toBe('  Fixed text.  \n');
    expect(cleanModelOutput('\n\nFixed.\n', 'fixd')).toBe('Fixed.');
  });

  it('strips <text> wrapper tags', () => {
    expect(cleanModelOutput('<text>\nThe fox.\n</text>', 'teh fox')).toBe('The fox.');
    expect(cleanModelOutput('Sure!\n<text>The fox.</text>\nLet me know.', 'teh fox')).toBe('The fox.');
  });

  it('strips reasoning blocks from local models', () => {
    expect(cleanModelOutput('<think>\nThe user wants...\n</think>\n\nThe fox.', 'teh fox')).toBe('The fox.');
    expect(() => cleanModelOutput('<think>unfinished reasoning', 'teh fox')).toThrow(/empty/);
  });

  it('keeps literal <text> and reasoning tags that are part of the original', () => {
    const draft = 'Use <text>hello</text> in teh template';
    expect(cleanModelOutput('Use <text>hello</text> in the template', draft)).toBe('Use <text>hello</text> in the template');
    expect(cleanModelOutput('<text>\nUse <text>hello</text> in the template\n</text>', draft)).toBe(
      'Use <text>hello</text> in the template',
    );
    const thinky = 'Wrap it in <think>notes</think> pls';
    expect(cleanModelOutput(thinky, thinky)).toBe(thinky);
  });

  it('strips code fences unless the original was fenced', () => {
    expect(cleanModelOutput('```\nThe fox.\n```', 'teh fox')).toBe('The fox.');
    expect(cleanModelOutput('```text\nLine one.\nLine two.\n```', 'line one\nline two')).toBe('Line one.\nLine two.');
    const fenced = '```js\nconst a = 1;\n```';
    expect(cleanModelOutput(fenced, fenced)).toBe(fenced);
  });

  it('strips chatty preambles', () => {
    expect(cleanModelOutput("Here's the corrected text:\n\nThe fox.", 'teh fox')).toBe('The fox.');
    expect(cleanModelOutput('Sure! Here is the revised version:\nThe fox.', 'teh fox')).toBe('The fox.');
  });

  it('keeps a preamble-like line when the original had it', () => {
    const original = 'Here is the corrected text:\nteh fox';
    expect(cleanModelOutput('Here is the corrected text:\nThe fox.', original)).toBe('Here is the corrected text:\nThe fox.');
  });

  it('strips wrapping quotes only when the original was not quoted', () => {
    expect(cleanModelOutput('"The fox."', 'teh fox')).toBe('The fox.');
    expect(cleanModelOutput('\u201cThe fox.\u201d', 'teh fox')).toBe('The fox.');
    expect(cleanModelOutput('"The fox."', '"teh fox"')).toBe('"The fox."');
  });

  it('preserves internal line breaks and normalizes CRLF', () => {
    expect(cleanModelOutput('Line one.\r\n\r\nLine two.', 'line one\n\nline two')).toBe('Line one.\n\nLine two.');
  });

  it('rejects empty output', () => {
    expect(() => cleanModelOutput('   ', 'text')).toThrow(/empty/);
    expect(() => cleanModelOutput('<text></text>', 'text')).toThrow(/empty/);
  });
});
