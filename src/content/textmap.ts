/**
 * Plain-text view of a contenteditable subtree with a mapping from text
 * offsets back to DOM positions. <br> and block boundaries become "\n".
 */
export interface DomPoint {
  node: Node;
  offset: number;
}

interface TextSegment {
  kind: 'text';
  start: number;
  end: number;
  node: Text;
}

interface VirtualSegment {
  kind: 'virtual';
  start: number;
  end: number;
  before: DomPoint;
  after: DomPoint;
}

type Segment = TextSegment | VirtualSegment;

export interface TextMap {
  root: HTMLElement;
  text: string;
  segments: Segment[];
}

const BLOCK_TAGS = new Set([
  'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DD', 'DETAILS', 'DIV', 'DL', 'DT', 'FIELDSET', 'FIGCAPTION', 'FIGURE',
  'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE',
  'SECTION', 'SUMMARY', 'TABLE', 'TR', 'UL',
]);
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT']);

export function isBlock(el: Element): boolean {
  return BLOCK_TAGS.has(el.tagName);
}

function preservesWhitespace(node: Node): boolean {
  const parent = node.parentElement;
  if (!parent) return false;
  const view = parent.ownerDocument.defaultView;
  const ws = view ? view.getComputedStyle(parent).whiteSpace : '';
  return ws.startsWith('pre') || ws === 'break-spaces';
}

export function buildTextMap(root: HTMLElement): TextMap {
  const segments: Segment[] = [];
  let text = '';
  let needBreak = false;
  let lastPoint: DomPoint = { node: root, offset: 0 };

  const pushVirtual = (before: DomPoint, after: DomPoint) => {
    segments.push({ kind: 'virtual', start: text.length, end: text.length + 1, before, after });
    text += '\n';
  };
  const flushBreak = (next: DomPoint) => {
    if (needBreak && text.length > 0 && !text.endsWith('\n')) pushVirtual(lastPoint, next);
    needBreak = false;
  };

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = node as Text;
      const data = t.data;
      if (!data) return;
      // Source-formatting whitespace between blocks is not rendered.
      if (/^\s*$/.test(data) && data.includes('\n') && !preservesWhitespace(t)) return;
      flushBreak({ node: t, offset: 0 });
      segments.push({ kind: 'text', start: text.length, end: text.length + data.length, node: t });
      text += data;
      lastPoint = { node: t, offset: data.length };
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (SKIP_TAGS.has(el.tagName)) return;
    const parent = el.parentNode!;
    const index = Array.prototype.indexOf.call(parent.childNodes, el) as number;
    if (el.tagName === 'BR') {
      const before = { node: parent, offset: index };
      flushBreak(before);
      pushVirtual(before, { node: parent, offset: index + 1 });
      lastPoint = { node: parent, offset: index + 1 };
      return;
    }
    const block = el !== root && isBlock(el);
    if (block) needBreak = true;
    for (const child of Array.from(el.childNodes)) walk(child);
    if (block) needBreak = true;
  };

  for (const child of Array.from(root.childNodes)) walk(child);
  return { root, text, segments };
}

/** Maps a text offset to a DOM point. `bias` decides which side of a boundary to use. */
export function offsetToPoint(map: TextMap, offset: number, bias: 'start' | 'end'): DomPoint {
  const { segments, root } = map;
  if (bias === 'start') {
    for (const s of segments) {
      if (offset >= s.start && offset < s.end) {
        return s.kind === 'text' ? { node: s.node, offset: offset - s.start } : s.before;
      }
    }
  } else {
    for (const s of segments) {
      if (offset > s.start && offset <= s.end) {
        return s.kind === 'text' ? { node: s.node, offset: offset - s.start } : s.after;
      }
    }
  }
  // Offset at the very beginning/end (or an empty editor).
  const edge = offset <= 0 ? segments[0] : segments[segments.length - 1];
  if (edge) {
    if (offset <= 0) return edge.kind === 'text' ? { node: edge.node, offset: 0 } : edge.before;
    return edge.kind === 'text' ? { node: edge.node, offset: edge.node.data.length } : edge.after;
  }
  return { node: root, offset: offset <= 0 ? 0 : root.childNodes.length };
}

/**
 * Maps a DOM point (e.g. a selection boundary) to a text offset. A point that
 * falls inside a virtual line break resolves after it for 'start' and before it for 'end'.
 */
export function pointToOffset(map: TextMap, node: Node, offset: number, bias: 'start' | 'end' = 'start'): number {
  const doc = map.root.ownerDocument;
  for (const s of map.segments) {
    if (s.kind === 'text' && s.node === node) return s.start + Math.min(offset, s.node.data.length);
  }
  const probe = doc.createRange();
  probe.setStart(node, offset);
  probe.collapse(true);
  // comparePoint(p) >= 0 means the probe is at or before p.
  for (const s of map.segments) {
    if (s.kind === 'text') {
      if (probe.comparePoint(s.node, 0) >= 0) return s.start;
    } else {
      if (probe.comparePoint(s.before.node, s.before.offset) >= 0) return s.start;
      if (probe.comparePoint(s.after.node, s.after.offset) >= 0) return bias === 'start' ? s.end : s.start;
    }
  }
  return map.text.length;
}

export function rangeForOffsets(map: TextMap, start: number, end: number): Range {
  const range = map.root.ownerDocument.createRange();
  const a = offsetToPoint(map, start, 'start');
  const b = start === end ? a : offsetToPoint(map, end, 'end');
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  return range;
}
