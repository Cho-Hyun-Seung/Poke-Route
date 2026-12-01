import type { Controller } from '../app/controller';
import { movePp, moveUnlock, queuedMove, quickMove } from '../core/moveset';
import { isExhausted } from '../core/state';
import { $, h } from './dom';
import { REASON, typeNames } from './labels';
import { showPokemonDetail } from './pokemonDetail';
import { portrait } from './portraits';
import { toast } from './toast';

export class PartyBar {
  private slots = [0, 1, 2].map(() => ({ root: h('div', { class: 'slot' }), key: '' }));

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
        if (slot.key !== 'empty') {
          slot.key = 'empty';
          slot.root.className = 'slot empty';
          slot.root.replaceChildren(h('button', { class: 'slot-empty', onclick: this.openParty }, '+ 출전 슬롯'));
        }
        continue;
      }
      const key = `${id}|${unit.level}`;
      if (key !== slot.key) {
        slot.key = key;
        slot.root.className = 'slot filled';
        slot.root.replaceChildren(h('button', {
          class: 'slot-summary', 'data-slot-species': id,
          'aria-label': `${sp.name} · ${typeNames(sp)} · Lv${unit.level} 상세 보기`,
          onclick: () => showPokemonDetail(this.ctl, id),
        }, portrait(sp), h('b', {}, sp.name), h('span', {}, `${typeNames(sp)} · Lv${unit.level}`)),
        h('button', { class: 'quick-cast', 'aria-label': `${sp.name} 빠른 기술 사용`, 'aria-keyshortcuts': String(i + 1),
          onclick: () => this.use(i as 0 | 1 | 2) }, '기술 사용'));
      }
      const cast = slot.root.querySelector<HTMLButtonElement>('.quick-cast')!;
      const moveId = quickMove(sp, w.save.owned[id], unit, w.px);
      const move = moveId ? w.px.moves.get(moveId) : undefined;
      const reason = isExhausted(unit) ? REASON.exhausted : !move ? REASON.noMoves : unit.level < moveUnlock(sp, move.id)
        ? REASON.locked : movePp(sp, unit, move) < 1 ? REASON.noPp : undefined;
      cast.disabled = !!reason;
      cast.title = reason ?? `다음 행동에 사용 (${i + 1})`;
      const pending = !!move && queuedMove(sp, unit) === move.id;
      cast.setAttribute('aria-pressed', String(pending));
      cast.textContent = pending ? '예약 취소' : '기술 사용';
    }
  }

  use(slot: 0 | 1 | 2): void {
    const r = this.ctl.command({ type: 'useSkill', slot });
    if (!r.ok) toast(REASON[r.reason] ?? '지금은 쓸 수 없어요', 'err');
    this.render();
  }
}
