import type { Controller } from '../app/controller';
import { BALANCE as B } from '../config/balance';
import { researchCondition } from '../core/research';
import { observationPayment, stampCount } from '../core/researchStamps';
import { TYPE_NAMES, type ResearchOffer, type TypeName } from '../core/types';
import { fmt, h, hm } from './dom';
import { REASON, stampName, typeNames } from './labels';
import { typeIcons } from './typeIcons';

const visibleOffers = 3;

export function createManualResearch(ctl: Controller, initialType?: TypeName) {
  let selectedType = initialType;
  let offerId: string | undefined;
  let members: string[] = [];
  let locationId = '';
  let expanded = false;
  let error = '';

  function render(refresh: () => void, onStarted: () => void): HTMLElement {
    const { save, px } = ctl.world;
    const board = save.research;
    const view = h('div', { class: 'research-manual' });
    if (!board || board.active) {
      view.append(h('p', { role: 'status' }, board ? REASON.researchActive : REASON.researchLocked));
      return view;
    }

    const specials = TYPE_NAMES.filter((type) => type === selectedType ||
      (board.invitations[type] ?? 0) > 0 || stampCount(save.items, type) >= B.RESEARCH_EXCHANGE_COST);
    if (!selectedType && !board.offers.some((offer) => offer.id === offerId)) {
      offerId = board.offers[0]?.id;
      if (!offerId) selectedType = specials[0];
      members = [];
    }
    const offer = board.offers.find((entry) => entry.id === offerId);
    const special = selectedType;

    function choose(id?: string, type?: TypeName): void {
      if (id === offerId && type === selectedType) return;
      offerId = id;
      selectedType = type;
      members = [];
      error = '';
      refresh();
    }

    const choice = (item: ResearchOffer) => h('button', {
      class: 'research-choice', 'data-research-key': `manual-offer-${item.id}`,
      'aria-pressed': String(offerId === item.id), onclick: () => choose(item.id),
    }, typeIcons([item.targetType]), `${typeNames([item.targetType])} · ${item.count}마리 · 목표 Lv.${item.levelGoal}`);
    const regular = h('section', { class: 'research-section' }, h('h3', {}, `일반 의뢰 · 대기 ${board.offers.length}건`));
    if (board.offers.length) {
      const firstOffers = board.offers.slice(0, visibleOffers);
      if (!expanded && offer && !firstOffers.includes(offer)) firstOffers[visibleOffers - 1] = offer;
      regular.append(h('div', { class: 'research-choices' }, ...firstOffers.map(choice)));
      const extra = board.offers.slice(visibleOffers);
      if (extra.length) {
        regular.append(h('button', {
          class: 'btn', 'data-research-key': 'manual-more', 'aria-expanded': String(expanded),
          onclick: () => { expanded = !expanded; refresh(); },
        }, expanded ? '나머지 의뢰 접기' : `나머지 ${extra.length}건 보기`));
        if (expanded) regular.append(h('div', { class: 'research-choices' }, ...extra.map(choice)));
      }
    } else regular.append(h('p', {}, '대기 중인 일반 의뢰가 없어요.'));
    view.append(regular);

    const observations = h('section', { class: 'research-section' });
    if (specials.length) {
      const select = h('select', { class: 'btn', 'data-research-key': 'manual-special-type',
        onchange: () => choose(undefined, select.value as TypeName) },
        h('option', { value: '', selected: !special, disabled: true }, '타입 선택'),
        ...specials.map((type) => h('option', { value: type, selected: special === type }, typeNames([type]))));
      observations.append(h('label', { class: 'research-location' }, h('b', {}, '특별 관찰 타입'), select));
    } else {
      observations.append(h('h3', {}, '특별 관찰'), h('p', {},
        `일반 의뢰에서 ${B.RESEARCH_SPECIAL_CHANCE * 100}% 확률로 관찰권을 얻어요. 같은 타입 도장 ${B.RESEARCH_EXCHANGE_COST}개로도 관찰할 수 있어요.`));
    }
    view.append(observations);

    const target = special ?? offer?.targetType;
    if (!target) return view;
    const needed = offer?.count ?? 1;
    const bench = px.pack.species.filter((sp) => save.owned[sp.id] && !save.party.includes(sp.id));
    members = members.filter((id) => bench.some((sp) => sp.id === id));
    const levels = members.reduce((sum, id) => sum + save.owned[id]!.level, 0);
    const hasType = members.some((id) => px.species.get(id)?.types.includes(target));
    const form = h('section', { class: 'research-section research-form' },
      h('h3', {}, special ? '특별 관찰 파견' : '일반 의뢰 파견', typeIcons([target])));
    const duration = hm(B.RESEARCH_DURATION_MS);
    const invitations = board.invitations[target] ?? 0;
    const payment = special && observationPayment(save.items, special, invitations, true);
    let submitLabel = '일반 의뢰 시작';
    if (offer) {
      form.append(h('p', {}, `${duration} 후 각 경험치 +${B.RESEARCH_XP} · ${stampName(target)} +1`),
        h('p', {}, `${typeNames([target])} 타입 1마리 이상 · 레벨 합 ${levels}/${offer.levelGoal}. 목표에 도달하면 컨디션이 남은 멤버에게 경험치 +${B.RESEARCH_BONUS_XP}`));
    } else {
      const stamp = payment?.stamp ?? target;
      const cost = invitations > 0 ? B.RESEARCH_STAMP_COST : B.RESEARCH_EXCHANGE_COST;
      const price = `${stampName(stamp)} ${cost}개`;
      const costLabel = invitations ? `관찰권 1장 + ${price}` : price;
      submitLabel = `${costLabel}로 관찰 시작`;
      form.append(h('p', {}, `${duration} 후 ${typeNames([target])} 타입 능력치 +${B.RESEARCH_STAT_BONUS * 100}% (영구 누적)`),
        h('p', {}, `파견 비용 · ${costLabel}`),
        h('p', {}, `보유 · 관찰권 ${fmt(invitations)}장 · ${stampName(stamp)} ${fmt(stampCount(save.items, stamp))}개`),
        h('p', {}, `게시판 빈자리 ${B.RESEARCH_MAX_OFFERS - board.offers.length}칸 · 특별 관찰에 1칸 필요`));
      const places = px.pack.journey.locations.filter((place) => place.slots.length && save.visitedLocations.includes(place.id));
      if (!places.some((place) => place.id === locationId)) locationId = places[0]?.id ?? '';
      const select = h('select', { class: 'btn', disabled: !places.length, 'data-research-key': 'manual-place',
        onchange: () => { locationId = select.value; error = ''; refresh(); } },
        ...places.map((place) => h('option', { value: place.id, selected: place.id === locationId }, place.name)));
      if (!places.length) select.append(h('option', {}, '방문한 서식지 없음'));
      form.append(h('label', { class: 'research-location' }, '관찰 장소', select));
    }

    const list = h('div', { class: 'research-members scroller', role: 'group', 'aria-label': '파견할 대기 포켓몬' });
    for (const sp of bench) {
      const checked = members.includes(sp.id);
      const input = h('input', { type: needed === 1 ? 'radio' : 'checkbox', name: needed === 1 ? 'manual-member' : undefined,
        checked, disabled: needed > 1 && !checked && members.length >= needed, 'data-research-key': `manual-member-${sp.id}`,
        onchange: () => {
          if (needed === 1) members = [sp.id];
          else if (input.checked) members.push(sp.id);
          else members = members.filter((id) => id !== sp.id);
          error = '';
          refresh();
        } });
      list.append(h('label', {}, input, h('span', {}, sp.name, h('small', {},
        `Lv.${save.owned[sp.id]!.level} · 컨디션 ${researchCondition(save, sp.id)}/${B.RESEARCH_CONDITION_MAX}`)), typeIcons(sp.types)));
    }
    form.append(h('h4', {}, `대기 포켓몬 · ${members.length}/${needed}마리 선택`), list);

    let reason = '';
    if (ctl.catchingUp) reason = REASON.busy!;
    else if (special && board.offers.length >= B.RESEARCH_MAX_OFFERS) reason = REASON.researchFull!;
    else if (special && !payment) reason = invitations
      ? `관찰권과 함께 쓸 ${stampName(target)} 또는 공용 연구 도장 ${B.RESEARCH_STAMP_COST}개가 필요해요.`
      : `확정 관찰에는 ${stampName(target)} ${B.RESEARCH_EXCHANGE_COST}개가 필요해요.`;
    else if (special && !locationId) reason = REASON.researchLocation!;
    else if (bench.length < needed) reason = `출전하지 않은 포켓몬 ${needed}마리가 필요해요.`;
    else if (Object.keys(save.owned).length <= needed) reason = '본대에 남을 포켓몬이 한 마리 필요해요.';
    else if (members.length !== needed) reason = `파견할 포켓몬 ${needed}마리를 선택하세요.`;
    else if (offer && !hasType) reason = `${typeNames([target])} 타입을 한 마리 이상 포함해 주세요.`;
    const start = async () => {
      const result = special
        ? await ctl.execute({ type: 'startObservation', member: members[0]!, targetType: special, locationId, allowStampExchange: payment?.useInvitation === false })
        : await ctl.execute({ type: 'startResearch', offerId: offer!.id, members: [...members] });
      if (!result.ok) {
        error = REASON[result.reason] ?? '의뢰 조건을 다시 확인해 주세요.';
        refresh();
        return;
      }
      error = '';
      members = [];
      offerId = undefined;
      selectedType = undefined;
      onStarted();
    };
    form.append(h('button', { class: 'btn primary research-submit', disabled: !!reason, onclick: start,
      'data-research-key': 'manual-start' }, submitLabel));
    if (reason) form.append(h('p', { role: 'status' }, reason));
    if (error) form.append(h('p', { role: 'alert' }, error));
    view.append(form);
    return view;
  }

  return { render };
}
