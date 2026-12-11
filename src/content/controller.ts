import type { FixResult, ModeId } from '../shared/types';
import { applyEdit, exceedsMaxLength, getFixSpan, normalizeSpaces, readSpan, readText } from './replace';
import { findEditTarget, type EditTarget } from './target';
import { hideToast, showToast } from './toast';

export type FixFn = (text: string, mode: ModeId) => Promise<FixResult>;

interface LastEdit {
  target: EditTarget;
  start: number;
  original: string;
  fixed: string;
}

function isConnected(target: EditTarget): boolean {
  return (target.kind === 'input' ? target.el : target.root).isConnected;
}

function countChanges(a: string, b: string): number {
  const wa = a.split(/\s+/);
  const wb = b.split(/\s+/);
  let n = Math.abs(wa.length - wb.length);
  for (let i = 0; i < Math.min(wa.length, wb.length); i++) if (wa[i] !== wb[i]) n++;
  return Math.max(1, n);
}

export class FixController {
  private busy = false;
  private last: LastEdit | null = null;

  constructor(
    private readonly fix: FixFn,
    private readonly doc: Document = document,
  ) {}

  async run(mode: ModeId, maxChars: number): Promise<void> {
    if (this.busy) return;
    const target = findEditTarget(this.doc);
    if (!target) {
      showToast({ message: 'Focus a text field (or select text) first.', tone: 'error' }, this.doc);
      return;
    }
    const span = getFixSpan(target, maxChars);
    if ('error' in span) {
      showToast({ message: span.error, tone: 'error' }, this.doc);
      return;
    }
    if (!span.text.trim()) {
      showToast({ message: 'Nothing to fix.' }, this.doc);
      return;
    }

    const fieldLength = readText(target).length;
    this.busy = true;
    showToast({ message: span.selection ? 'Fixing selection\u2026' : 'Fixing\u2026', busy: true }, this.doc);
    let result: FixResult;
    try {
      result = await this.fix(span.text, mode);
    } catch (err) {
      result = { ok: false, error: err instanceof Error ? err.message : String(err) };
    } finally {
      this.busy = false;
    }

    if (!result.ok) {
      showToast({ message: result.error, tone: 'error', durationMs: 8000 }, this.doc);
      return;
    }
    const fixed = result.text;
    if (fixed === span.text) {
      showToast({ message: 'Looks good \u2014 no changes.', tone: 'success' }, this.doc);
      return;
    }
    if (
      !isConnected(target) ||
      readText(target).length !== fieldLength ||
      normalizeSpaces(readSpan(target, span.start, span.end)) !== normalizeSpaces(span.text)
    ) {
      showToast({ message: 'The text changed while fixing, so nothing was replaced. Try again.', tone: 'error' }, this.doc);
      return;
    }

    if (exceedsMaxLength(target, span.text, fixed)) {
      showToast({ message: 'The fix would exceed this field\'s length limit, so nothing was replaced.', tone: 'error' }, this.doc);
      return;
    }

    const beforeEdit = readText(target);
    const applied = applyEdit(target, span.start, span.text, fixed);
    if (!applied && readText(target) === beforeEdit) {
      this.last = null;
      showToast({ message: 'The editor blocked these changes, so nothing was replaced.', tone: 'error' }, this.doc);
      return;
    }
    if (!applied) {
      // The field no longer matches a known state, so a text-based Undo could corrupt it.
      this.last = null;
      showToast({ message: 'Fixed, but the editor adjusted the result. Review the text (Ctrl+Z reverts).', tone: 'success' }, this.doc);
      return;
    }
    this.last = { target, start: span.start, original: span.text, fixed };
    const changes = countChanges(span.text, fixed);
    showToast(
      {
        message: `Fixed ${changes} ${changes === 1 ? 'change' : 'changes'}.`,
        tone: 'success',
        action: { label: 'Undo', onClick: () => this.undo() },
      },
      this.doc,
    );
  }

  /** Reverts the last fix if the fixed text is still in place. */
  undo(): boolean {
    const last = this.last;
    this.last = null;
    if (!last || !isConnected(last.target)) {
      showToast({ message: 'Nothing to undo.' }, this.doc);
      return false;
    }
    const current = normalizeSpaces(readSpan(last.target, last.start, last.start + last.fixed.length));
    if (current !== normalizeSpaces(last.fixed)) {
      showToast({ message: 'The text was edited after the fix; use Ctrl+Z instead.', tone: 'error' }, this.doc);
      return false;
    }
    const ok = applyEdit(last.target, last.start, last.fixed, last.original);
    if (ok) hideToast(this.doc);
    else showToast({ message: 'Could not fully restore the original text; use Ctrl+Z.', tone: 'error' }, this.doc);
    return ok;
  }
}
