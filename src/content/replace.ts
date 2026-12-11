import { diffHunks, minimalSpan, tokenize } from '../shared/diff';
import type { EditTarget } from './target';
import { buildTextMap, isBlock, pointToOffset, rangeForOffsets } from './textmap';

export interface FixSpan {
  start: number;
  end: number;
  text: string;
  selection: boolean;
}

/** Non-breaking spaces are what editors use for runs of spaces; treat them as spaces. */
export function normalizeSpaces(text: string): string {
  return text.replace(/\u00a0/g, ' ');
}

export function readText(target: EditTarget): string {
  return target.kind === 'input' ? target.el.value : normalizeSpaces(buildTextMap(target.root).text);
}

export function readSpan(target: EditTarget, start: number, end: number): string {
  return readText(target).slice(start, end);
}

/**
 * The selection as seen from inside `root`'s tree. Chrome's document selection
 * retargets ranges inside shadow roots to the host, so prefer the shadow
 * root's own (non-standard) getSelection().
 */
export function selectionFor(root: Node, doc: Document): Selection | null {
  const tree = root.getRootNode() as Node & { getSelection?: () => Selection | null };
  if (tree !== doc && typeof tree.getSelection === 'function') return tree.getSelection();
  return doc.getSelection();
}

/**
 * Chooses what to fix: the selection if there is one, otherwise the whole
 * field, or (for large rich-text editors) the paragraph containing the caret.
 */
export function getFixSpan(target: EditTarget, maxChars: number): FixSpan | { error: string } {
  if (target.kind === 'input') {
    const { el } = target;
    const value = el.value;
    let start = 0;
    let end = 0;
    try {
      start = el.selectionStart ?? 0;
      end = el.selectionEnd ?? 0;
    } catch {
      // Some input types do not expose a selection.
    }
    if (start !== end) return checkLength({ start, end, text: value.slice(start, end), selection: true }, maxChars);
    return checkLength({ start: 0, end: value.length, text: value, selection: false }, maxChars);
  }

  const { root, doc } = target;
  const map = buildTextMap(root);
  const full = normalizeSpaces(map.text);
  const sel = selectionFor(root, doc);
  if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
    const range = sel.getRangeAt(0);
    if (root.contains(range.startContainer) && root.contains(range.endContainer)) {
      const start = pointToOffset(map, range.startContainer, range.startOffset);
      const end = pointToOffset(map, range.endContainer, range.endOffset, 'end');
      if (end > start) return checkLength({ start, end, text: full.slice(start, end), selection: true }, maxChars);
    }
  }
  if (full.length <= maxChars) return { start: 0, end: full.length, text: full, selection: false };

  const anchor = sel?.anchorNode;
  if (anchor && root.contains(anchor)) {
    let block: Node | null = anchor;
    while (block && block !== root && !(block.nodeType === Node.ELEMENT_NODE && isBlock(block as Element))) {
      block = block.parentNode;
    }
    if (block && block !== root) {
      const start = pointToOffset(map, block, 0);
      const end = pointToOffset(map, block, block.childNodes.length, 'end');
      return checkLength({ start, end, text: full.slice(start, end), selection: false }, maxChars);
    }
  }
  return { error: `This field has more than ${maxChars} characters; select the part you want to fix.` };
}

/** True if writing `newText` over `oldText` would exceed an input's `maxlength`. */
export function exceedsMaxLength(target: EditTarget, oldText: string, newText: string): boolean {
  if (target.kind !== 'input') return false;
  const max = target.el.maxLength;
  return max >= 0 && target.el.value.length - oldText.length + newText.length > max;
}

function checkLength(span: FixSpan, maxChars: number): FixSpan | { error: string } {
  if (span.text.length > maxChars) {
    return { error: `${span.selection ? 'Selection' : 'Text'} is longer than ${maxChars} characters; select a smaller part.` };
  }
  return span;
}

function execCommand(doc: Document, text: string): boolean {
  try {
    if (typeof doc.execCommand !== 'function') return false;
    return text ? doc.execCommand('insertText', false, text) : doc.execCommand('delete', false);
  } catch {
    return false;
  }
}

function replaceInInput(el: HTMLInputElement | HTMLTextAreaElement, doc: Document, start: number, end: number, text: string) {
  const before = el.value;
  el.focus();
  el.setSelectionRange(start, end);
  // insertText goes through the browser's editing pipeline: native undo + input events.
  const ok = execCommand(doc, text);
  if (!ok || el.value === before) {
    el.setRangeText(text, start, end, 'end');
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText', data: text }));
  }
}

function manualRichReplace(range: Range, text: string, doc: Document, root: HTMLElement) {
  range.deleteContents();
  if (text) {
    const frag = doc.createDocumentFragment();
    text.split('\n').forEach((line, i) => {
      if (i > 0) frag.appendChild(doc.createElement('br'));
      if (line) frag.appendChild(doc.createTextNode(line));
    });
    const last = frag.lastChild;
    range.insertNode(frag);
    if (last) range.setStartAfter(last);
    range.collapse(true);
  }
  root.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText', data: text }));
}

/** Content with no text in the text map; a hunk spanning it would silently delete it. */
const ATOMIC = 'img,picture,video,audio,iframe,canvas,svg,object,embed,input,textarea,select,button,hr';

/** Returns false (and changes nothing) if the range would delete atomic content. */
function replaceInRich(root: HTMLElement, doc: Document, start: number, end: number, text: string): boolean {
  const map = buildTextMap(root);
  const range = rangeForOffsets(map, start, end);
  if (!range.collapsed && range.cloneContents().querySelector(ATOMIC)) return false;
  const sel = selectionFor(root, doc);
  const before = map.text;
  if (sel) {
    sel.removeAllRanges();
    sel.addRange(range);
  }
  const ok = sel ? execCommand(doc, text) : false;
  if (!ok || buildTextMap(root).text === before) manualRichReplace(range, text, doc, root);
  return true;
}

/** Applies one hunk; if it spans atomic content, retries token by token so the rest still lands. */
function applyRichHunk(root: HTMLElement, doc: Document, start: number, oldText: string, newText: string) {
  if (replaceInRich(root, doc, start, start + oldText.length, newText)) return;
  const a = tokenize(oldText);
  const b = tokenize(newText);
  if (a.length < 2 || a.length !== b.length) return;
  const offsets: number[] = [];
  let pos = start;
  for (const tok of a) {
    offsets.push(pos);
    pos += tok.length;
  }
  for (let i = a.length - 1; i >= 0; i--) {
    if (a[i] !== b[i]) replaceInRich(root, doc, offsets[i], offsets[i] + a[i].length, b[i]);
  }
}

/**
 * Replaces `oldText` at [start, end) with `newText` in place. Inputs get one
 * minimal replacement (one undo step); rich editors get word-level hunks so
 * formatting on untouched words survives. Returns true if the field ended up
 * containing `newText` at `start`.
 */
export function applyEdit(target: EditTarget, start: number, oldText: string, newText: string): boolean {
  const before = normalizeSpaces(readText(target));
  const expected = before.slice(0, start) + normalizeSpaces(newText) + before.slice(start + oldText.length);
  if (target.kind === 'input') {
    const span = minimalSpan(oldText, newText);
    if (span) replaceInInput(target.el, target.doc, start + span.start, start + span.end, span.text);
  } else {
    target.root.focus({ preventScroll: true });
    const hunks = diffHunks(oldText, newText);
    for (let i = hunks.length - 1; i >= 0; i--) {
      const h = hunks[i];
      applyRichHunk(target.root, target.doc, start + h.start, oldText.slice(h.start, h.end), h.text);
    }
    placeCaret(target, start + newText.length);
  }
  return normalizeSpaces(readText(target)) === expected;
}

function placeCaret(target: Extract<EditTarget, { kind: 'rich' }>, offset: number) {
  const sel = selectionFor(target.root, target.doc);
  if (!sel) return;
  const range = rangeForOffsets(buildTextMap(target.root), offset, offset);
  sel.removeAllRanges();
  sel.addRange(range);
}
