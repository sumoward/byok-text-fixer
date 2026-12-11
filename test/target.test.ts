import { beforeEach, describe, expect, it } from 'vitest';
import { deepActiveElement, findEditTarget, isContentEditable } from '../src/content/target';

beforeEach(() => (document.body.innerHTML = ''));

describe('findEditTarget', () => {
  it('finds focused textareas and text inputs', () => {
    document.body.innerHTML = '<textarea id="t"></textarea><input id="i"><input id="s" type="search">';
    for (const id of ['t', 'i', 's']) {
      (document.getElementById(id) as HTMLElement).focus();
      expect(findEditTarget(document)).toMatchObject({ kind: 'input', el: document.getElementById(id) });
    }
  });

  it('ignores password, non-text, readonly and disabled fields', () => {
    document.body.innerHTML =
      '<input id="p" type="password"><input id="n" type="number"><input id="r" readonly><textarea id="d" disabled></textarea><button id="b">x</button>';
    for (const id of ['p', 'n', 'r', 'd', 'b']) {
      (document.getElementById(id) as HTMLElement).focus();
      expect(findEditTarget(document)).toBeNull();
    }
  });

  it('returns the outermost contenteditable root', () => {
    document.body.innerHTML = '<div id="root" contenteditable="true"><p><span id="inner" tabindex="0">x</span></p></div>';
    (document.getElementById('inner') as HTMLElement).focus();
    expect(findEditTarget(document)).toMatchObject({ kind: 'rich', root: document.getElementById('root') });
  });

  it('respects contenteditable=false islands', () => {
    document.body.innerHTML = '<div contenteditable="true"><span id="chip" contenteditable="false" tabindex="0">@bob</span></div>';
    expect(isContentEditable(document.getElementById('chip'))).toBe(false);
  });

  it('follows focus into open shadow roots', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<textarea></textarea>';
    const ta = shadow.querySelector('textarea')!;
    ta.focus();
    expect(deepActiveElement(document)).toBe(ta);
    expect(findEditTarget(document)).toMatchObject({ kind: 'input', el: ta });
  });

  it('follows focus into same-origin iframes (designMode editors)', () => {
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    const inner = frame.contentDocument!;
    inner.body.innerHTML = '<div id="ed" contenteditable="true">hi</div>';
    frame.focus();
    (inner.getElementById('ed') as HTMLElement).focus();
    const target = findEditTarget(document);
    expect(target?.kind).toBe('rich');
    expect(target?.doc).toBe(inner);
  });
});
