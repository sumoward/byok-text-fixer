/**
 * jsdom has no editing engine, so emulate Chrome's execCommand('insertText'/'delete')
 * for inputs/textareas and contenteditable selections.
 */
export function installExecCommand(doc: Document = document) {
  const calls: Array<{ command: string; value?: string }> = [];
  (doc as Document & { execCommand: Document['execCommand'] }).execCommand = (command: string, _ui?: boolean, value?: string) => {
    calls.push({ command, value });
    if (command !== 'insertText' && command !== 'delete') return false;
    const text = command === 'insertText' ? (value ?? '') : '';
    const active = doc.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
      const el = active as HTMLInputElement;
      el.setRangeText(text, el.selectionStart ?? 0, el.selectionEnd ?? 0, 'end');
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      return true;
    }
    const sel = doc.getSelection();
    if (!sel || sel.rangeCount === 0) return false;
    const range = sel.getRangeAt(0);
    const start = range.startContainer;
    // Like Chrome, insert into the existing text node (inheriting its formatting) when possible.
    range.deleteContents();
    if (text) {
      if (start.nodeType === Node.TEXT_NODE) {
        const t = start as Text;
        t.insertData(range.startOffset, text);
        range.setStart(t, range.startOffset + text.length);
      } else {
        const node = doc.createTextNode(text);
        range.insertNode(node);
        range.setStartAfter(node);
      }
      range.collapse(true);
    }
    return true;
  };
  return calls;
}

export function removeExecCommand(doc: Document = document) {
  (doc as unknown as { execCommand?: unknown }).execCommand = undefined;
}

export function selectText(node: Node, start: number, endNode: Node = node, end: number = start) {
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(endNode, end);
  const sel = document.getSelection()!;
  sel.removeAllRanges();
  sel.addRange(range);
}
