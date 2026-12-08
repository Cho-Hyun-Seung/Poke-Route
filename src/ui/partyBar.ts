import type { Controller } from '../app/controller';
import { partyMoveClocks } from './moveCooldown';
import { $, h } from './dom';
import { typeNames } from './labels';
import { showPokemonDetail } from './pokemonDetail';
import { portrait } from './portraits';
import { typeIcons } from './typeIcons';

export class PartyBar {
  private slots = [0, 1, 2].map(() => ({ root: h('div', { class: 'slot' }), key: '', clock: partyMoveClocks() }));

  constructor(private ctl: Controller, private openParty: () => void) {
    $('party').append(...this.slots.map((slot) => slot.root));
  }

  render(): void {
    const w = this.ctl.world;
    for (const [i, slot] of this.slots.entries()) {
      const id = w.save.party[i];
      const unit = w.units.find((u) => u.side === 'ally' && u.slot === i);
      const sp = id ? w.px.species.get(id) : undefined;
      if (!id || !unit || !sp) {
        const key = w.gym ? 'locked' : 'empty';
        if (slot.key !== key) {
          slot.key = key;
          slot.root.className = 'slot empty';
          slot.root.replaceChildren(h('button', { class: 'slot-empty', disabled: !!w.gym, onclick: this.openParty }, w.gym ? '빈 슬롯 · 고정' : '+ 출전 슬롯'));
        }
        continue;
      }
      const shiny = !!w.save.owned[id]?.shiny;
      const key = `${id}|${unit.level}|${shiny}`;
      if (key !== slot.key) {
        slot.key = key;
        slot.root.className = 'slot filled';
        slot.clock.el.id = `slot-clock-${i}`;
        slot.root.replaceChildren(h('button', {
          class: 'slot-summary', 'data-slot-species': id, 'aria-describedby': slot.clock.el.id,
          'aria-label': `${sp.name} · ${typeNames(sp.types)} · Lv${unit.level} 상세 보기`,
          onclick: () => showPokemonDetail(this.ctl, id),
        }, portrait(sp, shiny), h('b', {}, sp.name), h('span', { class: 'slot-meta' }, typeIcons(sp.types), `Lv${unit.level}`)),
        slot.clock.el);
      }
      slot.clock.update(w, unit, sp);
    }
  }
}
