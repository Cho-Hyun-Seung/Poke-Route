import { $, h } from './dom';

let open: { el: HTMLElement; close: () => void; opts: ModalOpts } | null = null;
const queue: Array<() => void> = [];

export interface ModalOpts {
  root?: HTMLElement;
  dismissable?: boolean;
  onClose?: () => void;
  label?: string;
}

/** 모달 하나만 띄운다. 이미 열려 있으면 큐에 쌓는다. */
export function showModal(build: (close: () => void) => HTMLElement, opts: ModalOpts = {}): void {
  const run = () => {
    const root = opts.root ?? $('modalRoot');
    const prevFocus = document.activeElement as HTMLElement | null;
    const close = () => {
      if (!open || open.el !== scrim) return;
      scrim.remove();
      open = null;
      opts.onClose?.();
      prevFocus?.focus?.();
      const next = queue.shift();
      if (next) next();
    };
    const box = h('div', { class: 'modal scroller', role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.label ?? '' });
    box.append(build(close));
    const scrim = h('div', { class: 'scrim' }, box);
    scrim.addEventListener('click', (e) => {
      if (e.target === scrim && opts.dismissable !== false) close();
    });
    scrim.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && opts.dismissable !== false) close();
      if (e.key === 'Tab') {
        const f = [...box.querySelectorAll<HTMLElement>('button:not(:disabled), [href], iframe, select:not(:disabled), input:not(:disabled), [tabindex]:not(:disabled)')]
          .filter((node) => node.tabIndex >= 0 && node.getClientRects().length > 0);
        const first = f[0];
        const last = f[f.length - 1];
        if (!first || !last) return;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });
    root.append(scrim);
    open = { el: scrim, close, opts };
    (box.querySelector<HTMLElement>('.cta:not(:disabled)') ?? box.querySelector<HTMLElement>('button:not(:disabled)'))?.focus();
  };
  if (open) queue.push(run);
  else run();
}

export function isModalOpen(): boolean {
  return open !== null;
}
export function closeModal(): void {
  if (open && open.opts.dismissable !== false) open.close();
}
