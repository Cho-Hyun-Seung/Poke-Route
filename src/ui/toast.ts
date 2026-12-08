import { $, h } from './dom';

export function toast(text: string | HTMLElement, kind: 'info' | 'err' = 'info'): void {
  const root = $('toasts');
  const el = h('div', { class: `toast${kind === 'err' ? ' err' : ''}` }, text);
  root.append(el);
  while (root.children.length > 3) root.firstElementChild?.remove();
  setTimeout(() => el.remove(), 2000);
}
