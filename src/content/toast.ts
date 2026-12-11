export interface ToastOptions {
  message: string;
  tone?: 'info' | 'success' | 'error';
  busy?: boolean;
  action?: { label: string; onClick: () => void };
  durationMs?: number;
}

const HOST_ID = 'byok-text-fixer-toast';

const STYLE = `
:host { all: initial; }
.toast {
  position: fixed; right: 16px; bottom: 16px; z-index: 2147483647;
  display: flex; align-items: center; gap: 10px; max-width: min(420px, calc(100vw - 32px));
  padding: 8px 12px; border-radius: 8px; box-shadow: 0 4px 16px rgba(0,0,0,.25);
  background: #1f2328; color: #f0f3f6; font: 13px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
  animation: in .12s ease-out;
}
.toast.error { background: #8b1a1a; }
.toast.success { background: #1a4d2e; }
.msg { white-space: pre-wrap; word-break: break-word; }
button {
  all: unset; cursor: pointer; padding: 2px 8px; border-radius: 4px; font-weight: 600;
  background: rgba(255,255,255,.15); color: inherit;
}
button:hover, button:focus-visible { background: rgba(255,255,255,.3); }
.close { padding: 0 6px; font-weight: 400; background: transparent; }
.spin { width: 12px; height: 12px; border: 2px solid rgba(255,255,255,.35); border-top-color: #fff; border-radius: 50%; animation: spin .8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@keyframes in { from { opacity: 0; transform: translateY(6px); } }
@media (prefers-reduced-motion: reduce) { .toast, .spin { animation: none; } }
`;

let timer: ReturnType<typeof setTimeout> | undefined;

export function hideToast(doc: Document = document): void {
  clearTimeout(timer);
  doc.getElementById(HOST_ID)?.remove();
}

/** Shows a single transient toast in a closed shadow root; removed from the DOM when hidden. */
export function showToast(opts: ToastOptions, doc: Document = document): void {
  hideToast(doc);
  const host = doc.createElement('div');
  host.id = HOST_ID;
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = doc.createElement('style');
  style.textContent = STYLE;
  const box = doc.createElement('div');
  box.className = `toast ${opts.tone ?? 'info'}`;
  box.setAttribute('role', opts.tone === 'error' ? 'alert' : 'status');
  if (opts.busy) {
    const spin = doc.createElement('div');
    spin.className = 'spin';
    box.appendChild(spin);
  }
  const msg = doc.createElement('span');
  msg.className = 'msg';
  msg.textContent = opts.message;
  box.appendChild(msg);
  if (opts.action) {
    const { label, onClick } = opts.action;
    const btn = doc.createElement('button');
    btn.textContent = label;
    btn.dataset.action = 'primary';
    // Keep focus (and the selection) in the edited field.
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => {
      hideToast(doc);
      onClick();
    });
    box.appendChild(btn);
  }
  if (!opts.busy) {
    const close = doc.createElement('button');
    close.className = 'close';
    close.textContent = '\u00d7';
    close.setAttribute('aria-label', 'Dismiss');
    close.addEventListener('mousedown', (e) => e.preventDefault());
    close.addEventListener('click', () => hideToast(doc));
    box.appendChild(close);
  }
  shadow.append(style, box);
  (doc.body ?? doc.documentElement).appendChild(host);
  // Exposed for automated tests; the shadow root itself stays closed to the page.
  (host as HTMLElement & { __shadow?: ShadowRoot }).__shadow = shadow;
  const duration = opts.durationMs ?? (opts.busy ? 0 : opts.action ? 8000 : 4000);
  if (duration > 0) timer = setTimeout(() => hideToast(doc), duration);
}
