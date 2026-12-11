import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyEdit, getFixSpan, readText } from '../src/content/replace';
import { findEditTarget, type EditTarget } from '../src/content/target';
import { installExecCommand, removeExecCommand, selectText } from './helpers';

function focus(html: string, id = 'f'): EditTarget {
  document.body.innerHTML = html;
  const el = document.getElementById(id) as HTMLElement;
  el.focus();
  return findEditTarget(document)!;
}

afterEach(() => removeExecCommand());

describe('getFixSpan (inputs)', () => {
  it('uses the whole value when nothing is selected', () => {
    const t = focus('<textarea id="f">teh fox</textarea>');
    expect(getFixSpan(t, 1000)).toEqual({ start: 0, end: 7, text: 'teh fox', selection: false });
  });

  it('uses only the selection when there is one', () => {
    const t = focus('<input id="f" value="ok. teh fox. ok">');
    (t as Extract<EditTarget, { kind: 'input' }>).el.setSelectionRange(4, 12);
    expect(getFixSpan(t, 1000)).toEqual({ start: 4, end: 12, text: 'teh fox.', selection: true });
  });

  it('enforces maxChars', () => {
    const t = focus(`<textarea id="f">${'a'.repeat(200)}</textarea>`);
    expect(getFixSpan(t, 100)).toEqual({ error: expect.stringMatching(/longer than 100/) });
  });
});

describe('getFixSpan (contenteditable)', () => {
  it('uses the whole editor when nothing is selected', () => {
    const t = focus('<div id="f" contenteditable="true"><p>one</p><p>too</p></div>');
    expect(getFixSpan(t, 1000)).toMatchObject({ start: 0, end: 7, text: 'one\ntoo', selection: false });
  });

  it('uses the selection inside the editor', () => {
    const t = focus('<div id="f" contenteditable="true">Hello <b>wrold</b> again</div>');
    const b = document.querySelector('b')!.firstChild!;
    selectText(b, 0, b, 5);
    expect(getFixSpan(t, 1000)).toEqual({ start: 6, end: 11, text: 'wrold', selection: true });
  });

  it('reads the selection from the shadow root for editors in shadow DOM', () => {
    document.body.innerHTML = '<div id="host"></div>';
    const shadow = document.getElementById('host')!.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<div contenteditable="true">keep this. teh fox. keep that.</div>';
    const root = shadow.querySelector('div') as HTMLElement;
    const text = root.firstChild!;
    const range = document.createRange();
    range.setStart(text, 11);
    range.setEnd(text, 19);
    const shadowSel = { rangeCount: 1, isCollapsed: false, getRangeAt: () => range, anchorNode: text } as unknown as Selection;
    (shadow as unknown as { getSelection: () => Selection }).getSelection = () => shadowSel;
    const t: EditTarget = { kind: 'rich', root, doc: document };
    expect(getFixSpan(t, 1000)).toEqual({ start: 11, end: 19, text: 'teh fox.', selection: true });
  });

  it('normalizes non-breaking spaces', () => {
    const t = focus('<div id="f" contenteditable="true">a&nbsp;&nbsp;b</div>');
    expect(getFixSpan(t, 1000)).toMatchObject({ text: 'a  b' });
  });

  it('falls back to the caret paragraph for large editors', () => {
    const long = 'x'.repeat(150);
    const t = focus(`<div id="f" contenteditable="true"><p>${long}</p><p id="p">teh paragraph</p><p>${long}</p></div>`);
    selectText(document.getElementById('p')!.firstChild!, 3);
    expect(getFixSpan(t, 100)).toEqual({ start: 151, end: 164, text: 'teh paragraph', selection: false });
  });
});

describe('applyEdit (inputs)', () => {
  it('uses execCommand insertText with a minimal span', () => {
    const calls = installExecCommand();
    const t = focus('<textarea id="f">I recieve teh mail</textarea>');
    const el = (t as Extract<EditTarget, { kind: 'input' }>).el;
    let inputs = 0;
    el.addEventListener('input', () => inputs++);
    expect(applyEdit(t, 0, el.value, 'I receive the mail.')).toBe(true);
    expect(el.value).toBe('I receive the mail.');
    expect(calls).toEqual([{ command: 'insertText', value: 'eive the mail.' }]);
    expect(inputs).toBe(1);
  });

  it('replaces only the selected range', () => {
    installExecCommand();
    const t = focus('<input id="f" value="keep teh this">');
    expect(applyEdit(t, 5, 'teh', 'the')).toBe(true);
    expect(readText(t)).toBe('keep the this');
  });

  it('falls back to setRangeText + input event without execCommand', () => {
    removeExecCommand();
    const t = focus('<textarea id="f">teh fox</textarea>');
    const events: string[] = [];
    (t as Extract<EditTarget, { kind: 'input' }>).el.addEventListener('input', (e) => events.push((e as InputEvent).inputType));
    expect(applyEdit(t, 0, 'teh fox', 'The fox.')).toBe(true);
    expect(readText(t)).toBe('The fox.');
    expect(events).toEqual(['insertReplacementText']);
  });

  it('uses delete for pure deletions', () => {
    const calls = installExecCommand();
    const t = focus('<input id="f" value="hello  world">');
    expect(applyEdit(t, 0, 'hello  world', 'hello world')).toBe(true);
    expect(calls[0].command).toBe('delete');
    expect(readText(t)).toBe('hello world');
  });
});

describe('applyEdit (contenteditable, atomic content)', () => {
  beforeEach(() => installExecCommand());

  it('skips hunks that would delete inline images but applies the rest', () => {
    const t = focus('<div id="f" contenteditable="true">teh  <img src="x.png">  fox</div>');
    const ok = applyEdit(t, 0, readText(t), 'the fox');
    expect(ok).toBe(false);
    expect(document.querySelector('#f img')).not.toBeNull();
    expect(readText(t)).toBe('the    fox');
  });
});

describe('applyEdit (contenteditable)', () => {
  beforeEach(() => installExecCommand());

  it('applies word-level hunks and keeps formatting of untouched words', () => {
    const t = focus('<div id="f" contenteditable="true">teh <b>important</b> mesage is <a href="#">here</a> now</div>');
    expect(applyEdit(t, 0, readText(t), 'The important message is here now.')).toBe(true);
    const root = document.getElementById('f')!;
    expect(root.textContent).toBe('The important message is here now.');
    expect(root.querySelector('b')!.textContent).toBe('important');
    expect(root.querySelector('a')!.textContent).toBe('here');
  });

  it('applies multi-paragraph fixes', () => {
    const t = focus('<div id="f" contenteditable="true"><p>line one</p><p>line too</p></div>');
    expect(applyEdit(t, 0, readText(t), 'Line one.\nLine two.')).toBe(true);
    expect([...document.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['Line one.', 'Line two.']);
  });

  it('applies fixes within a selection offset', () => {
    const t = focus('<div id="f" contenteditable="true">Keep this. teh fox. Keep that.</div>');
    expect(applyEdit(t, 11, 'teh fox.', 'The fox.')).toBe(true);
    expect(readText(t)).toBe('Keep this. The fox. Keep that.');
  });

  it('falls back to direct DOM edits when execCommand is unavailable', () => {
    removeExecCommand();
    const t = focus('<div id="f" contenteditable="true">teh <b>bold</b> fox</div>');
    let inputs = 0;
    document.getElementById('f')!.addEventListener('input', () => inputs++);
    expect(applyEdit(t, 0, readText(t), 'The bold fox.')).toBe(true);
    expect(readText(t)).toBe('The bold fox.');
    expect(document.querySelector('b')!.textContent).toBe('bold');
    expect(inputs).toBe(2);
  });

  it('round-trips (fix then undo) back to the original', () => {
    const t = focus('<div id="f" contenteditable="true"><p>i dont <i>realy</i> know</p><p>maybe</p></div>');
    const original = readText(t);
    const fixed = "I don't really know.\nMaybe.";
    expect(applyEdit(t, 0, original, fixed)).toBe(true);
    expect(applyEdit(t, 0, fixed, original)).toBe(true);
    expect(readText(t)).toBe(original);
  });
});
