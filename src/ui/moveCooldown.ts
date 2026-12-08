import { learnedMoves, movePp, moveUnlock, ppRechargeInterval, selectedMoves } from '../core/moveset';
import { hasStatus, itemEffect, type World } from '../core/state';
import type { Move, Species, Unit } from '../core/types';
import { h } from './dom';

function countdown(remaining: number, total: number, pp = false) {
  const seconds = (Math.ceil(remaining / 100) / 10).toFixed(1);
  return {
    label: pp ? `PP ${seconds}초` : `${seconds}초`,
    progress: Math.max(0, 1 - remaining / total),
    state: 'waiting',
  };
}

export function moveCooldown(w: World, u: Unit, sp: Species, move: Move) {
  const level = moveUnlock(sp, move.id);
  if (u.level < level) return { label: `Lv${level}`, progress: 0, state: 'paused' };
  if (u.state === 'rest') return { label: '회복 중', progress: 0, state: 'paused' };
  if (u.state === 'retreat') return { label: '센터 이동', progress: 0, state: 'paused' };
  const timer = u.moveCooldowns?.[move.id];
  if (timer) return countdown(timer.remainingMs, timer.durationMs);
  if (movePp(sp, u, move) === 0) {
    const item = itemEffect(w, u.itemId);
    const duration = ppRechargeInterval(move, item?.kind === 'ppRegen' ? item.mult : 1);
    const elapsed = move.id === sp.moves[1] ? u.ppTimerMs : u.moveEnergy?.[move.id]?.timerMs;
    return countdown(Math.max(0, duration - (elapsed ?? 0)), duration, true);
  }
  if ((u.burrowMs ?? 0) > 0) return { label: '잠복 중', progress: 0, state: 'paused' };
  if (hasStatus(u, 'confuse')) return { label: '혼란', progress: 0, state: 'paused' };
  return { label: '준비', progress: 1, state: 'ready' };
}

export function cooldownClock(move: Move, showName = false) {
  const face = h('span', { class: 'cooldown-face', 'aria-hidden': 'true' });
  const text = h('span');
  const el = h('span', { class: 'move-clock', 'data-clock-move': move.id },
    face, showName ? h('span', { class: 'clock-name' }, move.name) : null, text);
  function update(w: World, u: Unit, sp: Species) {
    const { label, progress, state } = moveCooldown(w, u, sp, move);
    const angle = `${Math.round(progress * 360)}deg`;
    if (face.style.getPropertyValue('--sweep') !== angle) face.style.setProperty('--sweep', angle);
    if (el.dataset.state !== state) el.dataset.state = state;
    if (text.textContent !== label) {
      text.textContent = label;
      el.title = `${move.name} · ${label}`;
    }
  }
  return { el, update };
}

export function partyMoveClocks() {
  const el = h('span', { class: 'party-move-clocks' });
  let key: string | undefined;
  let clocks: ReturnType<typeof cooldownClock>[] = [];
  function update(w: World, u: Unit, sp: Species) {
    const ids = learnedMoves(sp, u.level, selectedMoves(sp, w.save.owned[sp.id]));
    const next = ids.join(',');
    if (next !== key) {
      key = next;
      clocks = ids.map((id) => cooldownClock(w.px.moves.get(id)!, true));
      el.replaceChildren(...clocks.map((clock) => clock.el));
      if (!clocks.length) el.textContent = '허용한 기술 없음';
    }
    for (const clock of clocks) clock.update(w, u, sp);
  }
  return { el, update };
}
