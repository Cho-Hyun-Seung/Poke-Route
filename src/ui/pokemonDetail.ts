import { casterArea } from '../core/combat';
import type { Controller } from '../app/controller';
import { knownSpeciesIds } from '../core/discovery';
import { canEvolve } from '../core/evolution';
import { allyMaxHp, levelCap, levelUpCost } from '../core/formulas';
import { MAX_ALLOWED_MOVES, movePp, moveUnlock, queuedMove, selectedMoves } from '../core/moveset';
import { getMove } from '../core/pack';
import { canLevelUp, equippedCount } from '../core/progression';
import { isExhausted } from '../core/state';
import type { Command, Move, Species } from '../core/types';
import { fmt, h } from './dom';
import { startEvolution } from './evolution';
import { ITEM_ICON, REASON, TIME_WORD, TYPE_KO, typeNames } from './labels';
import { showModal } from './modal';
import { portrait } from './portraits';
import { toast } from './toast';
import './pokemonDetail.css';

const STAT_NAME = { attack: '공격', defense: '방어', accuracy: '명중률', speed: '속도' };
const STATUS_NAME = { paralyze: '마비', confuse: '혼란', slow: '감속', rooted: '이동 봉쇄' };
function moveEffect(m: Move): string {
  if (m.modifier) {
    const { stat, multiplier, durationSec } = m.modifier;
    const target = m.kind === 'buff' ? '우리 팀 전체' : `자신의 반경 ${m.radius}px 안의 적`;
    const change = multiplier > 1 ? '증가' : '감소';
    return `${target} · ${durationSec}초간 ${STAT_NAME[stat]} ${Math.round(Math.abs(multiplier - 1) * 100)}% ${change}`;
  }
  if (m.kind === 'heal') return `우리 팀 전체 · HP ${Math.round((m.healPct ?? 0) * 100)}% 회복`;
  const effect = m.status ? `${STATUS_NAME[m.status.kind]} ${m.status.durationSec}초` : '';
  const target = casterArea(m) ? `자신의 반경 ${m.radius}px 안의 적` : m.radius ? `대상 주변 ${m.radius}px` : '적 하나';
  return [target, m.power > 0 ? `위력 ${m.power}` : '', effect,
    m.kind === 'drain' ? `피해의 ${Math.round((m.drainPct ?? 0) * 100)}% 흡수` : '',
    m.kind === 'bind' ? `${m.ticks}회 타격` : ''].filter(Boolean).join(' · ');
}

function discoveryNotes(ctl: Controller, sp: Species): HTMLElement {
  const { px, save } = ctl.world;
  const where = [...px.locations.values()].filter((place) => save.encounteredAt[place.id]?.includes(sp.id));
  const best = Object.entries(sp.encounterFactors?.time ?? {}).sort((a, b) => b[1] - a[1])[0];
  const pre = px.pack.species.find((other) => other.evolution?.to === sp.id);
  return h('section', { class: 'detail-section' }, h('h3', {}, '발견한 장소'),
    h('p', {}, where.length ? where.map((place) => place.name).join(' · ') : '아직 야생에서 만난 장소가 없어요.'),
    where.length && best ? h('p', {}, `${TIME_WORD[best[0] as keyof typeof TIME_WORD]}에 더 자주 보여요.`) : null,
    pre && knownSpeciesIds(save).has(pre.id) ? h('p', {}, `${pre.name}에서 진화한 포켓몬이에요.`) : null);
}

export function showPokemonDetail(ctl: Controller, id: string, origin: 'party' | 'dex' = 'party'): void {
  const sp = ctl.world.px.species.get(id);
  if (!sp || !knownSpeciesIds(ctl.world.save).has(id)) return;
  const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
  const opener = ['data-party-species', 'data-slot-species', 'data-dex-species'].find((attr) => trigger?.hasAttribute(attr));
  let refreshTimer: number | undefined;
  let off: (() => void) | undefined;
  showModal((close) => {
    const content = h('div');
    const meta = h('p');
    const heading = h('div', { class: 'pokemon-heading' }, portrait(sp),
      h('div', {}, h('h2', {}, sp.name), meta),
      h('button', { class: 'detail-close', 'aria-label': origin === 'dex' ? '도감으로 돌아가기' : '상세 보기 닫기', onclick: close }, '닫기'));
    const detail = h('div', { class: 'pokemon-detail' }, heading, content);
    let signature = '';
    let live: Array<() => void> = [];
    const command = (input: Command) => {
      const result = ctl.command(input);
      if (!result.ok) toast(REASON[result.reason] ?? '지금은 할 수 없어요', 'err');
      if (result.ok && input.type === 'levelUp') {
        const level = ctl.world.save.owned[id]!.level;
        const learned = sp.moves.filter((mid) => moveUnlock(sp, mid) === level).map((mid) => getMove(ctl.world.px, mid).name);
        if (learned.length) toast(`새 기술을 배웠어요 · ${learned.join(', ')}`);
      }
      refresh();
    };
    const refresh = () => {
      const w = ctl.world;
      const s = w.save;
      const owned = s.owned[id];
      const slot = s.party.indexOf(id);
      const unit = w.units.find((u) => u.side === 'ally' && u.speciesId === id);
      const selected = selectedMoves(sp, owned);
      const levelUp = canLevelUp(s, id);
      const next = JSON.stringify([owned, slot, s.party.includes(null), unit?.uid, s.items, Object.values(s.owned).map((o) => o.itemId),
        s.encounteredAt, s.dex, s.autoSkill, levelUp.ok, ctl.isBoss]);
      if (next === signature) {
        live.forEach((update) => update());
        return;
      }
      signature = next;
      const focusKey = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.focusKey : undefined;
      const scrollBox = detail.closest<HTMLElement>('.modal');
      const scroll = scrollBox?.scrollTop ?? 0;
      live = [];
      meta.textContent = [typeNames(sp), owned ? `Lv${owned.level}` : '', owned ? (slot >= 0 ? '출전 중' : '보유 중') : s.dex.includes(id) ? '도감 등록' : '발견 · 미보유'].filter(Boolean).join(' · ');
      let hint = s.autoSkill ? '자동 전투에서 허용한 기술을 사용해요.' : '자동 기술이 꺼져 있어요. 직접 쓰려면 사용 예약을 누르세요.';
      if (slot < 0) hint = '출전하면 허용한 기술을 쓸 수 있어요.';
      if (selected.length === MAX_ALLOWED_MOVES) hint = '다른 기술을 쓰려면 선택한 기술을 하나 금지하세요.';
      if (!selected.length) hint = '모든 기술을 금지했어요. 전투에 쓰려는 기술을 허용하세요.';
      const moves = h('section', { class: 'detail-section move-section' },
        h('h3', {}, owned ? '사용할 기술' : '배울 수 있는 기술', owned ? h('span', { class: 'move-count', 'aria-live': 'polite', 'aria-label': '허용한 기술 수' }, `${selected.length} / ${MAX_ALLOWED_MOVES}`) : null),
        owned ? h('p', { class: 'move-hint' }, hint) : null);
      for (const moveId of sp.moves) {
        const m = getMove(w.px, moveId);
        const level = moveUnlock(sp, moveId);
        const learned = !!owned && owned.level >= level;
        const enabled = selected.includes(moveId);
        const row = h('div', { class: 'move-row' }, h('b', { class: 'move-name' }, m.name));
        const info = h('div', { class: 'move-info' });
        const pp = h('span');
        const tier = m.id === sp.moves[0] ? '기본기' : !owned || !learned ? `Lv${level} 습득` : '습득';
        info.append(h('span', {}, `${TYPE_KO[m.type]} · ${tier}`), pp);
        const updatePp = () => { pp.textContent = learned && m.id !== sp.moves[0] ? ` · PP ${movePp(sp, unit, m)}/${m.maxPp}` : ''; };
        live.push(updatePp);
        row.append(info, h('p', { class: 'move-effect' }, moveEffect(m)));
        if (owned) {
          const full = !enabled && selected.length >= MAX_ALLOWED_MOVES;
          row.append(h('button', {
            class: 'move-choice', role: 'switch', 'aria-checked': String(enabled), 'aria-label': `${m.name} 사용 허용`,
            'data-move-id': m.id, 'data-focus-key': `allow-${m.id}`, disabled: full,
            title: full ? hint : !learned ? `Lv${level}에 배우면 선택한 설정이 적용돼요` : undefined,
            onclick: () => {
              const current = selectedMoves(sp, ctl.world.save.owned[id]);
              command({ type: 'setAllowedMoves', speciesId: id, moveIds: current.includes(m.id) ? current.filter((mid) => mid !== m.id) : [...current, m.id] });
            },
          }, enabled ? '✓ 허용' : '금지'));
          if (enabled && learned && unit?.slot !== undefined) {
            const castSlot = unit.slot;
            const cast = h('button', {
              class: 'move-cast', 'data-cast-id': m.id, 'data-focus-key': `cast-${m.id}`, 'aria-label': `${m.name} 사용 예약`,
              onclick: () => command({ type: 'useSkill', slot: castSlot, moveId: m.id }),
            });
            live.push(() => {
              const queued = queuedMove(sp, unit) === m.id;
              const tired = isExhausted(unit);
              const empty = movePp(sp, unit, m) < 1;
              cast.disabled = tired || empty;
              cast.textContent = tired ? '휴식 중' : empty ? 'PP 회복 중' : queued ? '예약 취소' : '사용 예약';
              cast.setAttribute('aria-pressed', String(queued));
            });
            row.append(cast);
          }
        }
        moves.append(row);
      }
      content.replaceChildren(moves);
      if (owned) {
        const hp = h('p');
        live.push(() => {
          const max = unit?.maxHp ?? allyMaxHp(owned.level, sp);
          hp.textContent = `HP ${fmt(unit?.hp ?? max)}/${fmt(max)} · 별 ${owned.stars} · 레벨 상한 ${levelCap(owned.stars)}`;
        });
        const manage = h('section', { class: 'detail-section' }, h('h3', {}, '육성 및 편성'), hp);
        const freeSlot = s.party.indexOf(null);
        const actions = h('div', { class: 'detail-actions' },
          h('button', { class: 'btn primary', 'data-focus-key': 'level', disabled: !levelUp.ok,
            title: levelUp.ok ? undefined : REASON[levelUp.reason],
            onclick: () => command({ type: 'levelUp', speciesId: id }) },
          owned.level >= levelCap(owned.stars) ? '최대 레벨' : `레벨업 · ${fmt(levelUpCost(owned.level))} 코인`),
          h('button', { class: 'btn', 'data-focus-key': 'party', disabled: ctl.isBoss || (slot < 0 && freeSlot < 0),
            title: ctl.isBoss ? REASON.inBoss : slot < 0 && freeSlot < 0 ? '출전 중인 포켓몬을 먼저 해제하세요' : undefined,
            onclick: () => command({ type: 'setParty', slot: (slot >= 0 ? slot : freeSlot) as 0 | 1 | 2, speciesId: slot >= 0 ? null : id }) },
          slot >= 0 ? '출전 해제' : freeSlot < 0 ? '슬롯 가득 참' : '출전'));
        if (canEvolve(w.px, s, id, ctl.isBoss).ok) actions.append(h('button', {
          class: 'btn evo', 'aria-label': `${sp.name} 진화`, onclick: () => { close(); startEvolution(ctl, id); },
        }, '진화'));
        manage.append(actions);
        const items = w.px.pack.items.filter((item) => (s.items[item.id] ?? 0) > 0);
        if (items.length) {
          const select = h('select', { class: 'btn', 'data-focus-key': 'item', 'aria-label': `${sp.name} 지닌 물건` },
            h('option', { value: '' }, '물건 없음'));
          for (const item of items) select.append(h('option', { value: item.id, disabled: owned.itemId !== item.id && equippedCount(s, item.id) >= s.items[item.id]! },
            `${ITEM_ICON[item.id] ?? ''} ${item.name}`));
          select.value = owned.itemId ?? '';
          select.addEventListener('change', () => command({ type: 'equipItem', speciesId: id, itemId: select.value || null }));
          manage.append(h('label', { class: 'detail-item' }, '지닌 물건', select));
        }
        content.append(manage);
      }
      content.append(discoveryNotes(ctl, sp));
      live.forEach((update) => update());
      if (focusKey) content.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(focusKey)}"]:not(:disabled)`)?.focus({ preventScroll: true });
      if (scrollBox) scrollBox.scrollTop = scroll;
    };
    refresh();
    refreshTimer = window.setInterval(refresh, 350);
    off = ctl.onWorldReplaced(close);
    return detail;
  }, {
    label: origin === 'dex' ? `${sp.name} 도감 정보` : `${sp.name} 상세 보기`,
    onClose: () => {
      clearInterval(refreshTimer);
      off?.();
      if (opener && !trigger?.isConnected) document.querySelector<HTMLElement>(`[${opener}="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    },
  });
}
