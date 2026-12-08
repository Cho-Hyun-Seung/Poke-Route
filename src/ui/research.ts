import type { Controller } from '../app/controller';
import { BALANCE as B } from '../config/balance';
import { researchCondition, researchXp } from '../core/research';
import { observationPayment, STAMP_TYPES, stampCount, totalStamps } from '../core/researchStamps';
import type { PackIndex } from '../core/pack';
import { TYPE_NAMES, type Command, type ResearchResult, type ResearchState, type TypeName } from '../core/types';
import { fmt, h, mmss } from './dom';
import { createManualResearch } from './researchManual';
import { createResearchPreferences } from './researchPreferences';
import { REASON, stampName, typeNames } from './labels';
import { showModal } from './modal';
import { portrait } from './portraits';
import { typeIcons } from './typeIcons';
import './research.css';

export function researchEntry(ctl: Controller) {
  const status = h('span');
  const entry = h('button', { class: 'research-entry', 'data-research-entry': '', onclick: () => showResearch(ctl) },
    h('img', { class: 'pix', src: '/oak/professor.png', width: 32, height: 34, alt: '' }),
    h('span', {}, h('b', {}, '오박사의 의뢰'), status), h('span', { class: 'research-arrow', 'aria-hidden': 'true' }, '›'));
  const update = () => {
    const state = ctl.world.save.research!;
    const run = state.active;
    const queued = `대기 ${state.offers.length}건`;
    const label = run ? `${state.auto ? '자동 파견 중' : '파견 중'} · ${run.members.map((id) => ctl.world.px.species.get(id)?.name ?? id).join('·')} · ${mmss(run.startedAt + B.RESEARCH_DURATION_MS - state.clockMs)} 남음`
      : `${state.auto ? '자동 파견 대기' : '수동 파견'} · ${queued} · 도장 ${fmt(totalStamps(ctl.world.save.items))}개`;
    if (status.textContent !== label) status.textContent = label;
  };
  update();
  return { entry, update };
}

const bonusPercent = B.RESEARCH_STAT_BONUS * 100;

function notebook(state: ResearchState, px: PackIndex): HTMLElement[] {
  const bonuses = TYPE_NAMES.filter((type) => (state.typeStacks[type] ?? 0) > 0);
  const summary = h('section', { class: 'research-section' }, h('h3', {}, '타입별 능력치 강화'),
    bonuses.length ? h('div', { class: 'research-bonuses' }, ...bonuses.map((type) =>
      h('span', {}, typeIcons([type]), `+${fmt(state.typeStacks[type]! * bonusPercent)}%`))) :
      h('p', {}, `특별 관찰을 마치면 해당 타입의 능력치가 영구적으로 ${bonusPercent}%씩 올라요.`));
  const records = h('section', { class: 'research-section' }, h('h3', {}, '특별 관찰 기록'));
  if (!state.observations.length) records.append(h('p', {}, '아직 완료한 특별 관찰이 없어요.'));
  for (const note of state.observations) {
    const sp = px.species.get(note.member);
    records.append(h('div', { class: 'research-record' }, sp ? portrait(sp) : null, h('div', {},
      h('b', {}, `${sp?.name ?? note.member} · ${px.locations.get(note.locationId)?.name ?? note.locationId}`),
      h('p', {}, typeIcons([note.targetType]), ` 관찰 ${fmt(note.count)}회`),
      note.clueType ? h('p', {}, '미발견 종의 흔적 ', typeIcons([note.clueType])) : null)));
  }
  const collection = h('section', { class: 'research-section' }, h('h3', {}, '연구 도장 누적 획득량'),
    h('ul', { class: 'stamp-totals' }, ...TYPE_NAMES.map((type) =>
      h('li', {}, typeIcons([type]), typeNames([type]), h('b', {}, `${fmt(state.stampsEarned[type] ?? 0)}개`)))));
  return [collection, summary, records];
}

function lastResult(last: ResearchResult, px: PackIndex): HTMLElement {
  const regular = last.kind === 'regular';
  const stampReward = `${stampName(last.stampType ?? 'common')} +1`;
  return h('div', { class: 'research-result', role: 'status' },
    h('b', {}, '최근 완료'), h('span', {}, last.members.map((id) => px.species.get(id)?.name ?? id).join(' · ')),
    h('p', {}, regular ? (last.baseOnly?.length
      ? last.members.map((id) => `${px.species.get(id)?.name ?? id} +${researchXp(last, id)}`).join(' · ') + ` 경험치 · ${stampReward}`
      : `각 경험치 +${last.xp} · ${stampReward}`) : px.locations.get(last.locationId ?? '')?.name ?? '',
      regular ? null : h('span', {}, ' · ', typeIcons([last.targetType]), ` 능력치 +${bonusPercent}%`)),
    last.invitation ? h('p', {}, typeIcons([last.targetType]), ' 특별 관찰 의뢰 발견!') : null,
    last.clueType ? h('p', {}, '미발견 종의 흔적 ', typeIcons([last.clueType])) : null);
}

function waitingReason(ctl: Controller, state: ResearchState, benchSize: number, eligible: number): string {
  if (ctl.catchingUp) return REASON.busy!;
  if (!benchSize) return '파티에 있는 포켓몬을 한 마리 대기로 바꾸면 자동 선발할 수 있어요.';
  if (!eligible) return '자동 선발 멤버에서 파견할 포켓몬을 한 마리 이상 선택하세요.';
  if (Object.keys(ctl.world.save.owned).length < 2) return '조사대를 보내려면 본대에 남을 포켓몬이 한 마리 필요해요.';
  const offer = state.offers[0];
  if (offer) {
    return `편성 대기 중 · 가장 오래된 의뢰는 ${typeNames([offer.targetType])} 타입을 포함해 ${offer.count}마리가 필요해요. 조건이 맞는 의뢰부터 출발해요.`;
  }
  if (state.specialType) {
    const type = state.specialType;
    const paid = observationPayment(ctl.world.save.items, type, state.invitations[type] ?? 0, state.allowStampExchange);
    if (!paid) return '일반 의뢰가 도착하면 출발해요. 특별 관찰에 필요한 관찰권과 도장은 자동 파견 설정에서 확인하세요.';
    if (!ctl.world.save.visitedLocations.some((id) => ctl.world.px.locations.get(id)?.slots.length)) {
      return '특별 관찰을 보내려면 야생 포켓몬이 있는 서식지를 먼저 방문하세요.';
    }
  }
  return '새 의뢰를 기다리고 있어요. 조건이 맞으면 바로 출발해요.';
}

function activeResearch(ctl: Controller, run: NonNullable<ResearchState['active']>): HTMLElement {
  const { px, save } = ctl.world;
  const team = h('ul', { class: 'research-team', 'aria-label': '파견 중인 포켓몬' });
  for (const id of run.members) {
    const sp = px.species.get(id);
    team.append(h('li', {}, sp ? portrait(sp, save.owned[id]?.shiny) : null, sp?.name ?? id));
  }
  const subject = run.kind === 'regular' ? '일반 의뢰' : '특별 관찰';
  return h('section', { class: 'research-active' },
    h('div', { class: 'research-active-heading' }, h('h3', {}, typeIcons([run.targetType]), `${typeNames([run.targetType])} ${subject}`),
      h('span', { class: 'research-running' }, '진행 중')),
    team,
    run.locationId ? h('p', {}, px.locations.get(run.locationId)?.name ?? run.locationId) : null,
    h('div', { class: 'research-arrival' }, '귀환까지', h('b', { 'data-remaining': '' })),
    h('progress', { max: B.RESEARCH_DURATION_MS, 'aria-label': '의뢰 진행도' }));
}

function queuedResearch(state: ResearchState): HTMLElement {
  const groups = new Map<string, { offer: ResearchState['offers'][number]; total: number }>();
  for (const offer of state.offers) {
    const key = `${offer.targetType}/${offer.count}/${offer.levelGoal}`;
    const group = groups.get(key);
    if (group) group.total++;
    else groups.set(key, { offer, total: 1 });
  }
  return h('section', { class: 'research-section' }, h('h3', {}, `대기 의뢰 ${state.offers.length}건`),
    h('p', {}, state.auto ? '다음 의뢰를 직접 고르려면 파견 현황에서 자동 파견을 끄세요. 지금 조사대는 귀환할 때까지 계속 조사해요.'
      : '조사대가 돌아오면 직접 파견할 수 있어요.'),
    h('ul', { class: 'research-queue-list' }, ...[...groups.values()].map(({ offer, total }) =>
      h('li', {}, typeIcons([offer.targetType]), h('span', {}, `${typeNames([offer.targetType])} · ${offer.count}마리 · 목표 Lv.${offer.levelGoal}`), h('b', {}, `${total}건`)))));
}

export function showResearch(ctl: Controller, targetType?: TypeName, onClose?: () => void): void {
  let timer: number | undefined;
  showModal((close) => {
    const stamps = h('span', { class: 'research-stamps' });
    const content = h('div', { class: 'research-content' });
    const heading = h('header', { class: 'research-heading' },
      h('img', { class: 'pix', src: '/oak/professor.png', width: 32, height: 34, alt: '' }),
      h('div', {}, h('h2', {}, '오박사의 의뢰'), stamps),
      h('button', { class: 'btn', 'aria-label': '의뢰 창 닫기', onclick: close }, '닫기'));
    const board = h('div', { class: 'research-board' }, heading, content);
    const manual = createManualResearch(ctl, targetType);
    const preferences = createResearchPreferences(ctl);
    let mode: 'board' | 'manual' | 'notes' = targetType ? 'manual' : 'board';
    let signature = '';
    let error = '';
    let remaining: HTMLElement | null = null;
    let progress: HTMLProgressElement | null = null;
    let nextTime: HTMLElement | null = null;

    function updateTimers(state: ResearchState): void {
      if (state.active) {
        const elapsed = state.clockMs - state.active.startedAt;
        const time = mmss(B.RESEARCH_DURATION_MS - elapsed);
        if (remaining && remaining.textContent !== time) remaining.textContent = time;
        if (progress) progress.value = elapsed;
      }
      const full = state.offers.length + Number(!!state.active) >= B.RESEARCH_MAX_OFFERS;
      const untilNext = full ? '게시판 가득 참' : `다음 게시 ${mmss(state.nextOfferAt - state.clockMs)}`;
      if (nextTime && nextTime.textContent !== untilNext) nextTime.textContent = untilNext;
    }

    function navigate(to: typeof mode): void {
      mode = to;
      render(true);
      content.querySelector<HTMLElement>(`[data-research-key="${to}"]`)?.focus({ preventScroll: true });
      board.closest('.modal')?.scrollTo({ top: 0, behavior: 'instant' });
    }

    async function control(command: Command): Promise<void> {
      const result = await ctl.execute(command);
      error = result.ok ? '' : REASON[result.reason] ?? '설정을 확인해 주세요.';
      render(true);
    }

    function render(force = false): void {
      const { save, px } = ctl.world;
      const state = save.research;
      if (!state) { queueMicrotask(close); return; }
      const { clockMs: _clockMs, ...boardState } = state;
      const bench = px.pack.species.filter((sp) => save.owned[sp.id] && !save.party.includes(sp.id));
      const next = JSON.stringify([boardState, STAMP_TYPES.map((type) => stampCount(save.items, type)),
        bench.map(({ id }) => [id, save.owned[id]!.level, save.owned[id]!.shiny, researchCondition(save, id), save.owned[id]!.researchExcluded]),
        save.visitedLocations, ctl.catchingUp]);
      if (!force && signature === next) { updateTimers(state); return; }
      signature = next;
      const modal = board.closest<HTMLElement>('.modal');
      const top = modal?.scrollTop ?? 0;
      const scrollers = [...content.querySelectorAll<HTMLElement>('.research-members, .research-choices')].map((list) => list.scrollTop);
      const focus = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.researchKey : undefined;
      const expanded = new Set([...content.querySelectorAll('details[open]')].map((detail) => detail.className));
      const tab = (value: typeof mode, name: string) => h('button', {
        class: 'research-tab', 'aria-pressed': String(mode === value), 'data-research-key': value,
        onclick: () => navigate(value),
      }, name);
      stamps.textContent = `연구 도장 ${fmt(totalStamps(save.items))}개 보유`;
      content.replaceChildren(h('div', { class: 'research-tabs', role: 'group', 'aria-label': '연구소 메뉴' },
        tab('board', '파견 현황'), tab('manual', '직접 파견'), tab('notes', '연구 수첩')));

      if (mode === 'notes') {
        content.append(...notebook(state, px));
      } else if (mode === 'manual') {
        if (state.active) content.append(activeResearch(ctl, state.active), queuedResearch(state));
        else content.append(manual.render(() => render(true), () => navigate('board')));
      } else {
        const eligible = bench.filter(({ id }) => !save.owned[id]!.researchExcluded).length;
        const status = state.active
          ? (state.auto ? '조사대가 돌아오면 다음 의뢰도 자동으로 시작해요.' : '지금 진행 중인 의뢰까지만 수행해요.')
          : state.auto ? waitingReason(ctl, state, bench.length, eligible)
          : '켜면 대기 포켓몬이 일반 의뢰를 맡아 경험치와 도장을 모아요. 의뢰 한 건에 15분 걸려요.';
        const toggle = h('button', { class: 'research-switch', role: 'switch', 'aria-label': '자동 파견',
          'aria-checked': String(state.auto), disabled: ctl.catchingUp, 'data-research-key': 'auto',
          onclick: () => {
            preferences.reset();
            control({ type: 'setResearchAuto', enabled: !state.auto, specialType: null });
          } }, h('span', {}, state.auto ? '켜짐' : '꺼짐'), h('i', { 'aria-hidden': 'true' }));
        content.append(h('section', { class: 'research-dispatch' },
          h('div', { class: 'research-dispatch-heading' }, h('h3', {}, '자동 파견'), toggle),
          h('p', { role: 'status' }, status)));
        if (error) content.append(h('p', { role: 'alert' }, error));
        if (state.active) content.append(activeResearch(ctl, state.active));
        content.append(h('div', { class: 'research-queue-summary' },
          h('span', {}, '대기 의뢰 ', h('b', {}, `${state.offers.length}건`)), h('small', { 'data-next-post': '' })));
        content.append(preferences.render(control));
        const roster = h('details', { class: 'research-roster research-section' },
          h('summary', { tabindex: 0, 'data-research-key': 'roster' }, '자동 선발 멤버', h('small', {}, `${eligible}/${bench.length}마리`)),
          h('p', {}, bench.length ? '선택한 포켓몬 중 컨디션이 높은 순서로 보내요. 컨디션이 같으면 레벨이 낮은 포켓몬을 먼저 보내요.'
            : '파티에서 포켓몬을 대기로 바꾸면 이곳에 표시돼요.'));
        if (bench.length) {
          roster.append(h('div', { class: 'research-members scroller' }, ...bench.map((sp) => {
            const condition = researchCondition(save, sp.id);
            const input = h('input', { type: 'checkbox', checked: !save.owned[sp.id]!.researchExcluded,
              disabled: ctl.catchingUp, 'data-research-key': `member-${sp.id}`, 'aria-label': `${sp.name} 자동 선발 허용`,
              onchange: () => control({ type: 'setResearchExcluded', speciesId: sp.id, excluded: !input.checked }) });
            return h('label', {}, input, h('span', {}, sp.name, h('small', {}, `컨디션 ${condition}/${B.RESEARCH_CONDITION_MAX}`)));
          })), h('p', {}, '귀환할 때 컨디션 1칸을 쓰고, 쉬는 동안 30분마다 1칸씩 회복해요.'));
        }
        content.append(roster);
        if (state.lastResult) content.append(lastResult(state.lastResult, px));
      }
      for (const detail of content.querySelectorAll('details')) {
        if (expanded.has(detail.className)) detail.open = true;
      }
      remaining = content.querySelector('[data-remaining]');
      progress = content.querySelector('.research-active progress');
      nextTime = content.querySelector('[data-next-post]');
      updateTimers(state);
      content.querySelectorAll<HTMLElement>('.research-members, .research-choices').forEach((list, i) => { list.scrollTop = scrollers[i] ?? 0; });
      if (focus) {
        const restore = content.querySelector<HTMLElement>(`[data-research-key="${CSS.escape(focus)}"]:not(:disabled)`)
          ?? (focus === 'preferences-apply' ? content.querySelector<HTMLElement>('[data-research-key="preferences-summary"]') : null)
          ?? content.querySelector<HTMLElement>(`[data-research-key="${mode}"]`);
        restore?.focus({ preventScroll: true });
      }
      if (modal) modal.scrollTop = top;
    }
    render();
    queueMicrotask(() => {
      const key = targetType ? 'manual-special-type' : 'auto';
      board.querySelector<HTMLElement>(`[data-research-key="${key}"]:not(:disabled)`)?.focus();
    });
    timer = window.setInterval(render, 500);
    return board;
  }, { label: '오박사의 의뢰', onClose: () => {
    window.clearInterval(timer);
    onClose?.();
  } });
}
