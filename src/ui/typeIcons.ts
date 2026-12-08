import type { TypeName } from '../core/types';
import { h } from './dom';
import { typeNames } from './labels';
import './typeIcons.css';

export function typeIcons(types: readonly TypeName[]): HTMLSpanElement {
  return h('span', { class: 'type-icons', role: 'img', 'aria-label': `${typeNames(types)} 타입` },
    ...types.map((type) => h('img', {
      class: 'type-icon', src: `/types/${type}.png`, width: 16, height: 16, alt: '',
    })),
  );
}
