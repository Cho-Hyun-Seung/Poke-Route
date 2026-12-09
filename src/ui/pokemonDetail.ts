import { BALANCE as B } from '../config/balance';
import { casterArea, effectiveInterval } from '../core/combat';
import type { Controller } from '../app/controller';
import { knownSpeciesIds } from '../core/discovery';
import { canEvolve } from '../core/evolution';
import { formRoot, hasShiny } from '../core/families';
import { allyMaxHp, attackIntervalMs, moveDurationMs, researchStatMultiplier, xpToNextLevel } from '../core/formulas';
import { learnedMoves, MAX_ALLOWED_MOVES, movePp, selectedMoves } from '../core/moveset';
import { evolutionTargets, getMove } from '../core/pack';
import { equippedCount } from '../core/progression';
import { isResearchMember } from '../core/research';
import { speedMultOf } from '../core/state';
import { cooldownClock } from './moveCooldown';
import type { Command, Move, Species } from '../core/types';
import { fmt, h } from './dom';
import { startEvolution } from './evolution';
import { ITEM_ICON, RARITY_LABEL, REASON, TIME_WORD } from './labels';
import { showModal } from './modal';
import { portrait } from './portraits';
import { toast } from './toast';
import { typeIcons } from './typeIcons';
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
  const pre = px.pack.species.find((other) => evolutionTargets(other).includes(sp.id));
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
    const content = h('div', { class: 'detail-summary' });
    const status = h('span');
    const meta = h('p', { class: 'pokemon-meta' }, typeIcons(sp.types), h('span', {}, RARITY_LABEL[sp.rarity]), status);
    let shownShiny = !!ctl.world.save.owned[id]?.shiny || (!ctl.world.save.owned[id] && !!ctl.world.save.shinyDex?.includes(id));
    const heading = h('div', { class: 'pokemon-heading' }, portrait(sp, shownShiny),
      h('div', {}, h('h2', {}, sp.name), meta),
      h('button', { class: 'detail-close', 'aria-label': origin === 'dex' ? '도감으로 돌아가기' : '상세 보기 닫기', onclick: close }, '닫기'));
    const moveTitle = h('h3', { id: 'detail-move-title' });
    const moveHint = h('p', { class: 'move-hint' });
    const moveList = h('div', {
      class: 'move-list scroller', role: 'region', 'aria-labelledby': moveTitle.id, tabindex: 0,
    });
    const moveHeader = h('div', { class: 'detail-section move-section' }, moveTitle, moveHint);
    const detail = h('div', { class: 'pokemon-detail' }, heading, moveHeader, moveList, content);
    const xpRules = h('details', { class: 'xp-rules' },
      h('summary', { 'data-focus-key': 'xp-rules' }, '경험치 획득 규칙'),
      h('p', {}, `야생전이 끝나거나 보스를 잡으면 출전 경험치 최대 ${B.BATTLE_XP}를 받아요. 같은 계열을 다시 잡으면 최대 ${B.CAPTURE_XP}를 더 받아요. 상대보다 ${B.XP_FULL_REWARD_GAP + 1}레벨 이상 높으면 두 보상 모두 레벨 차이에 따라 1까지 줄어요.`));
    let signature = '';
    let live: Array<() => void> = [];
    const command = async (input: Command) => {
      const result = await ctl.execute(input);
      if (!result.ok) toast(REASON[result.reason] ?? '지금은 할 수 없어요', 'err');
      refresh();
    };
    const refresh = () => {
      const w = ctl.world;
      const s = w.save;
      const owned = s.owned[id];
      const multiplier = researchStatMultiplier(s, sp);
      const slot = s.party.indexOf(id);
      const researching = isResearchMember(s, id);
      const unit = w.units.find((u) => u.side === 'ally' && u.speciesId === id);
      const configured = selectedMoves(sp, owned);
      const next = JSON.stringify([owned?.level, owned?.itemId, multiplier, configured, slot, s.party.includes(null), unit?.uid,
        s.items, Object.values(s.owned).map((o) => o.itemId), s.encounteredAt, s.dex, s.shinyDex, owned?.shiny, ctl.isBoss, !!w.gym,
        s.research?.active?.members]);
      if (next === signature) {
        live.forEach((update) => update());
        return;
      }
      signature = next;
      const focusKey = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.focusKey : undefined;
      const scrollBox = detail.closest<HTMLElement>('.modal');
      const scroll = scrollBox?.scrollTop ?? 0;
      const moveScroll = moveList.scrollTop;
      live = [];
      const shiny = owned ? !!owned.shiny : !!s.shinyDex?.includes(id);
      if (shiny !== shownShiny) {
        heading.firstElementChild?.replaceWith(portrait(sp, shiny));
        shownShiny = shiny;
      }
      status.textContent = owned ? `Lv${owned.level} · ${researching ? '조사 중' : slot >= 0 ? '출전 중' : '보유 중'}`
        : s.dex.includes(id) ? '도감 등록' : '발견 · 미보유';
      if (s.shinyDex?.includes(id)) status.textContent += ' · 이로치 포획';
      const learned = learnedMoves(sp, owned?.level ?? 0);
      const selected = configured.filter((moveId) => learned.includes(moveId));
      let hint = '';
      if (slot < 0) hint = '출전하면 허용한 기술을 쓸 수 있어요.';
      if (selected.length === MAX_ALLOWED_MOVES) hint = '다른 기술을 쓰려면 선택한 기술을 하나 금지하세요.';
      if (!selected.length) hint = '전투에서 자동으로 사용할 기술을 선택하세요.';
      moveHeader.hidden = moveList.hidden = !owned;
      moveTitle.textContent = '자동으로 사용할 기술';
      if (owned) moveTitle.append(h('span', { class: 'move-count', 'aria-live': 'polite', 'aria-label': '허용한 기술 수' }, `${selected.length} / ${MAX_ALLOWED_MOVES}`));
      moveHint.hidden = !hint;
      moveHint.textContent = hint;
      const rows: HTMLElement[] = [];
      for (const moveId of learned) {
        const m = getMove(w.px, moveId);
        const enabled = selected.includes(moveId);
        const row = h('div', { class: 'move-row' }, h('b', { class: 'move-name' }, m.name));
        const info = h('div', { class: 'move-info' });
        const pp = h('span');
        const tier = m.id === sp.moves[0] ? '기본기' : '습득';
        const duration = h('span', { title: `기준 ${m.cooldownMs / 1000}초 · 스피드와 상태 반영` });
        info.append(typeIcons([m.type]), h('span', {}, tier, pp), duration);
        live.push(() => {
          const interval = unit ? effectiveInterval(unit) : attackIntervalMs(sp, speedMultOf(w, owned?.itemId) * multiplier);
          const ms = unit?.moveCooldowns?.[m.id]?.durationMs ?? moveDurationMs(m, interval);
          const label = `쿨타임 ${ms / 1000}초`;
          if (duration.textContent !== label) duration.textContent = label;
        });
        const updatePp = () => { pp.textContent = m.id !== sp.moves[0] ? ` · PP ${movePp(sp, unit, m)}/${m.maxPp}` : ''; };
        live.push(updatePp);
        row.append(info, h('p', { class: 'move-effect' }, moveEffect(m)));
        const full = !enabled && selected.length >= MAX_ALLOWED_MOVES;
        row.append(h('button', {
          class: 'move-choice', role: 'switch', 'aria-checked': String(enabled), 'aria-label': `${m.name} 사용 허용`,
          'data-move-id': m.id, 'data-focus-key': `allow-${m.id}`, disabled: full,
          title: full ? hint : undefined,
          onclick: () => {
            const moveIds = configured.filter((mid) => mid !== m.id);
            if (!enabled) {
              // 기존 저장의 미습득 기술은 새 선택에 자리가 필요할 때만 교체한다.
              if (moveIds.length === MAX_ALLOWED_MOVES) {
                const pending = moveIds.findIndex((mid) => !learned.includes(mid));
                if (pending >= 0) moveIds.splice(pending, 1);
              }
              moveIds.push(m.id);
            }
            command({ type: 'setAllowedMoves', speciesId: id, moveIds });
          },
        }, enabled ? '✓ 허용' : '금지'));
        if (enabled && unit) {
          const clock = cooldownClock(m);
          row.append(clock.el);
          live.push(() => clock.update(w, unit, sp));
        }
        rows.push(row);
      }
      moveList.replaceChildren(...rows);
      content.replaceChildren();
      if (owned) {
        const hp = h('p');
        live.push(() => {
          const max = unit?.maxHp ?? allyMaxHp(owned.level, sp, multiplier);
          hp.textContent = `HP ${fmt(unit?.hp ?? max)}/${fmt(max)}`;
        });
        const manage = h('section', { class: 'detail-section' }, h('h3', {}, '육성 및 편성'), hp);
        if (multiplier > 1) manage.append(h('p', {}, `특별 관찰 · 능력치 +${Math.round((multiplier - 1) * 100)}%`));
        if (owned.level >= B.MAX_LEVEL) {
          manage.append(h('p', { class: 'detail-xp' }, '최고 레벨'));
        } else {
          const target = xpToNextLevel(owned.level);
          const reading = h('span');
          const progress = h('progress', { max: target });
          live.push(() => {
            const xp = ctl.world.save.owned[id]!.xp;
            if (!reading.textContent || progress.value !== xp) {
              reading.textContent = `Lv.${owned.level + 1}까지 경험치 ${xp} / ${target}`;
              progress.value = xp;
            }
          });
          manage.append(h('label', { class: 'detail-xp' }, reading, progress), xpRules);
        }
        const freeSlot = s.party.indexOf(null);
        const actions = h('div', { class: 'detail-actions' },
          h('button', { class: 'btn', 'data-focus-key': 'party', disabled: researching || !!w.gym || ctl.isBoss || (slot < 0 && freeSlot < 0),
            title: researching ? REASON.onResearch : w.gym ? REASON.gymPartyLocked : ctl.isBoss ? REASON.inBoss : slot < 0 && freeSlot < 0 ? '출전 중인 포켓몬을 먼저 해제하세요' : undefined,
            onclick: () => command({ type: 'setParty', slot: (slot >= 0 ? slot : freeSlot) as 0 | 1 | 2, speciesId: slot >= 0 ? null : id }) },
          researching ? '조사 중' : w.gym ? '출전 파티 고정' : slot >= 0 ? '출전 해제' : freeSlot < 0 ? '슬롯 가득 참' : '출전'));
        if (canEvolve(w.px, s, id, ctl.isBoss, undefined, !!w.gym).ok) actions.append(h('button', {
          class: 'btn evo', 'aria-label': `${sp.name} 진화`, onclick: () => { close(); startEvolution(ctl, id); },
        }, '진화'));
        manage.append(actions);
        if (hasShiny(w.px, s, id)) {
          const colors = h('div', { class: 'stone-choices' }, h('h4', {}, '색상'));
          for (const enabled of [false, true]) colors.append(h('button', {
            class: 'btn', 'aria-pressed': String(shiny === enabled), 'data-focus-key': `skin-${enabled}`,
            disabled: !!w.gym || shiny === enabled,
            onclick: () => command({ type: 'setShiny', speciesId: id, enabled }),
          }, enabled ? '이로치' : '일반색'));
          manage.append(colors);
        }
        const root = formRoot(w.px, id);
        if (root && root.stoneEvolutions?.some(({ to }) => s.dex.includes(to))) {
          const forms = h('div', { class: 'stone-choices' }, h('h4', {}, '모습 변경'),
            h('p', { class: 'move-hint' }, w.gym ? REASON.gymPartyLocked : '한번 해금한 모습은 돌 없이 바꿀 수 있어요. 레벨과 경험치는 함께 써요.'));
          for (const to of [root.id, ...root.stoneEvolutions.map((rule) => rule.to).filter((to) => s.dex.includes(to))]) {
            forms.append(h('button', {
              class: 'btn', disabled: to === id || !!w.gym || ctl.isBoss || researching,
              'aria-pressed': String(to === id), 'data-focus-key': `form-${to}`,
              onclick: async () => {
                const result = await ctl.execute({ type: 'changeForm', speciesId: id, to });
                if (!result.ok) return toast(REASON[result.reason] ?? '지금은 모습을 바꿀 수 없어요', 'err');
                close();
                showPokemonDetail(ctl, to, origin);
              },
            }, w.px.species.get(to)!.name));
          }
          manage.append(forms);
        }
        const rules = (root ?? sp).stoneEvolutions?.filter(({ to }) => !root || !s.dex.includes(to));
        if (rules?.length) {
          const choices = h('div', { class: 'stone-choices' }, h('h4', {}, '진화의 돌'),
            h('p', { class: 'move-hint' }, root ? '새 모습을 처음 해금할 때 해당 돌을 1개 사용해요.' : '야생 포켓몬을 잡으면 가끔 얻어요. 진화할 때 1개를 사용해요.'));
          for (const { itemId, to } of rules) {
            const stone = w.px.items.get(itemId)!;
            const target = w.px.species.get(to)!;
            const check = canEvolve(w.px, s, id, ctl.isBoss, itemId, !!w.gym);
            choices.append(h('button', { class: 'btn evo', disabled: !check.ok, 'data-focus-key': itemId,
              title: check.ok ? undefined : REASON[check.reason],
              onclick: () => { close(); startEvolution(ctl, id, itemId); } },
              `${stone.name} → ${target.name} · 보유 ${s.items[itemId] ?? 0}개`));
          }
          manage.append(choices);
        }
        const items = w.px.pack.items.filter((item) => item.effect.kind !== 'evolutionStone' && (s.items[item.id] ?? 0) > 0);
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
      if (focusKey) detail.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(focusKey)}"]:not(:disabled)`)?.focus({ preventScroll: true });
      moveList.scrollTop = moveScroll;
      if (scrollBox) scrollBox.scrollTop = scroll;
    };
    refresh();
    refreshTimer = window.setInterval(refresh, B.TICK_MS);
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
