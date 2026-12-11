export type EditTarget =
  | { kind: 'input'; el: HTMLInputElement | HTMLTextAreaElement; doc: Document }
  | { kind: 'rich'; root: HTMLElement; doc: Document };

const TEXT_INPUT_TYPES = new Set(['', 'text', 'search']);

function isEditableAttr(el: Element): boolean | null {
  const v = el.getAttribute('contenteditable');
  if (v === null) return null;
  return v.toLowerCase() !== 'false';
}

/** jsdom lacks isContentEditable, so resolve the attribute chain ourselves. */
export function isContentEditable(el: Element | null): el is HTMLElement {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const attr = isEditableAttr(node);
    if (attr !== null) return attr;
  }
  return !!el && el.ownerDocument.designMode === 'on';
}

/** Outermost contenteditable ancestor of `el` (the editor root). */
export function editableRoot(el: HTMLElement): HTMLElement {
  let root = el;
  for (let p = el.parentElement; p && isContentEditable(p); p = p.parentElement) root = p;
  return root;
}

/** Follows focus through open shadow roots and same-origin iframes. */
export function deepActiveElement(doc: Document): Element | null {
  let el: Element | null = doc.activeElement;
  for (let guard = 0; el && guard < 32; guard++) {
    const shadowActive = (el as HTMLElement).shadowRoot?.activeElement;
    if (shadowActive) {
      el = shadowActive;
      continue;
    }
    if (el.tagName === 'IFRAME' || el.tagName === 'FRAME') {
      let inner: Document | null = null;
      try {
        inner = (el as HTMLIFrameElement).contentDocument;
      } catch {
        inner = null;
      }
      if (inner?.activeElement && inner.activeElement !== inner.documentElement) {
        el = inner.activeElement;
        continue;
      }
    }
    break;
  }
  return el;
}

export function findEditTarget(doc: Document): EditTarget | null {
  const el = deepActiveElement(doc);
  if (!el) return null;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'INPUT') {
    const field = el as HTMLInputElement | HTMLTextAreaElement;
    if (field.disabled || field.readOnly) return null;
    if (tag === 'INPUT' && !TEXT_INPUT_TYPES.has((field as HTMLInputElement).type.toLowerCase())) return null;
    return { kind: 'input', el: field, doc: el.ownerDocument };
  }
  if (isContentEditable(el)) {
    const root = el.ownerDocument.designMode === 'on' && el === el.ownerDocument.body ? el : editableRoot(el);
    return { kind: 'rich', root, doc: el.ownerDocument };
  }
  return null;
}
