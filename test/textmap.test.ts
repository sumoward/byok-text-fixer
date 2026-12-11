import { beforeEach, describe, expect, it } from 'vitest';
import { buildTextMap, offsetToPoint, pointToOffset, rangeForOffsets } from '../src/content/textmap';

function editor(html: string): HTMLElement {
  document.body.innerHTML = `<div id="ed" contenteditable="true">${html}</div>`;
  return document.getElementById('ed')!;
}

describe('buildTextMap', () => {
  beforeEach(() => (document.body.innerHTML = ''));

  it('concatenates inline text', () => {
    expect(buildTextMap(editor('Hello <b>bold</b> <i>world</i>')).text).toBe('Hello bold world');
  });

  it('turns <br> and blocks into newlines', () => {
    expect(buildTextMap(editor('one<br>two')).text).toBe('one\ntwo');
    expect(buildTextMap(editor('<div>one</div><div>two</div>')).text).toBe('one\ntwo');
    expect(buildTextMap(editor('<p>one</p><p>two</p>')).text).toBe('one\ntwo');
    expect(buildTextMap(editor('<div>one</div><div><br></div><div>three</div>')).text).toBe('one\n\nthree');
    expect(buildTextMap(editor('intro<ul><li>a</li><li>b</li></ul>outro')).text).toBe('intro\na\nb\noutro');
  });

  it('ignores source-formatting whitespace and scripts', () => {
    expect(buildTextMap(editor('\n  <p>one</p>\n  <p>two</p>\n<script>x()</script>')).text).toBe('one\ntwo');
  });
});

describe('offset mapping', () => {
  it('maps offsets inside text nodes', () => {
    const root = editor('Hello <b>bold</b> world');
    const map = buildTextMap(root);
    const p = offsetToPoint(map, 7, 'start');
    expect(p.node.textContent).toBe('bold');
    expect(p.offset).toBe(1);
  });

  it('uses bias at node boundaries', () => {
    const root = editor('Hello <b>bold</b>');
    const map = buildTextMap(root);
    expect(offsetToPoint(map, 6, 'start').node.textContent).toBe('bold');
    expect(offsetToPoint(map, 6, 'end').node.textContent).toBe('Hello ');
  });

  it('round-trips points to offsets', () => {
    const root = editor('<div>one</div><div>two <b>three</b></div>');
    const map = buildTextMap(root);
    for (let i = 0; i <= map.text.length; i++) {
      const p = offsetToPoint(map, i, 'start');
      expect(pointToOffset(map, p.node, p.offset)).toBe(i);
    }
  });

  it('maps element-container points', () => {
    const root = editor('one<br>two');
    const map = buildTextMap(root);
    expect(pointToOffset(map, root, 0)).toBe(0);
    expect(pointToOffset(map, root, 1)).toBe(3);
    expect(pointToOffset(map, root, 2)).toBe(4);
    expect(pointToOffset(map, root, 3)).toBe(7);
  });

  it('builds ranges whose text matches the offsets', () => {
    const root = editor('Hello <b>bold</b> world');
    const map = buildTextMap(root);
    expect(rangeForOffsets(map, 4, 13).toString()).toBe('o bold wo');
  });

  it('handles empty editors', () => {
    const root = editor('');
    const map = buildTextMap(root);
    expect(map.text).toBe('');
    expect(offsetToPoint(map, 0, 'start')).toEqual({ node: root, offset: 0 });
  });
});
