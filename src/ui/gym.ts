import type { Controller } from '../app/controller';
import { currentLocation } from '../core/journey';
import type { GymResult, SaveData } from '../core/types';
import type { World } from '../core/world';
import { h } from './dom';
import { REASON } from './labels';
import { showModal } from './modal';
import { portrait } from './portraits';
import { typeIcons } from './typeIcons';
import './gym.css';

function badgeImage(spriteId: number, size: number): HTMLImageElement {
  return h('img', { src: `/badges/${spriteId}.png`, width: size, height: size, alt: '' });
}

export function gymBadgeCase(w: World, open: boolean): HTMLDetailsElement {
  const icons = h('span', { class: 'badge-case-icons', 'aria-hidden': 'true' });
  const list = h('ul', { class: 'badge-case-list' });
  const owned = new Set(w.save.gymBadges);
  for (const place of w.px.locations.values()) {
    if (!place.gym) continue;
    const { spriteId } = place.gym.badge;
    const earned = owned.has(place.id);
    if (earned) icons.append(badgeImage(spriteId, 20));
    list.append(h('li', {},
      h('span', { class: earned ? 'badge-slot' : 'badge-slot empty' }, badgeImage(spriteId, 38)),
      h('div', {}, h('b', {}, `${place.name} 배지`),
        h('small', {}, earned ? '획득 완료' : `${place.name}에서 승리하면 획득해요.`))));
  }
  return h('details', { class: 'badge-case', open },
    h('summary', { 'data-supply-control': 'gym-badge-case' },
      h('b', {}, '체육관 배지 케이스'), icons, h('span', { class: 'badge-count' }, `${icons.childElementCount}개`)), list);
}

export function confirmGym(ctl: Controller, editParty: () => void, started: () => void): void {
  const place = currentLocation(ctl.world);
  const gym = place.gym;
  if (!gym || ctl.world.gym) return;
  showModal((close) => {
    const { px, save } = ctl.world;
    const party: SaveData['party'] = [...save.party];
    const lineup = h('ul', { class: 'gym-lineup', 'aria-label': '출전 포켓몬' });
    for (const id of party) {
      if (!id) continue;
      const sp = px.species.get(id)!;
      lineup.append(h('li', {}, portrait(sp, save.owned[id]!.shiny), h('b', {}, sp.name), typeIcons(sp.types), h('span', {}, `Lv.${save.owned[id]!.level}`)));
    }
    const empty = !party.some(Boolean);
    const error = h('p', { role: 'alert', hidden: true });
    const confirm = h('button', { class: 'cta', disabled: empty, onclick: async () => {
      confirm.disabled = true;
      const result = await ctl.execute({ type: 'challengeGym', locationId: place.id, party });
      if (!result.ok) {
        error.hidden = false;
        error.textContent = REASON[result.reason] ?? '지금은 도전할 수 없어요.';
        confirm.disabled = result.reason === 'gymPartyChanged' || result.reason === 'gymLocation';
        return;
      }
      close();
      started();
    } }, '이 파티로 도전');
    return h('div', {}, h('h2', {}, `${place.name}에 도전할까요?`),
      h('p', { class: 'sub' }, '관장의 마지막 포켓몬까지 같은 파티로 싸워요. 도전 중에는 출전 포켓몬을 바꿀 수 없어요.'),
      h('h3', {}, '내 출전 파티'), empty ? h('p', {}, '출전할 포켓몬을 한 마리 이상 편성해 주세요.') : lineup,
      h('p', { class: 'callout' }, '상대 출전 순서 · ', gym.opponents.map((op) => `${px.species.get(op.speciesId)!.name} Lv.${op.level}`).join(' → ')),
      error, confirm, h('div', { class: 'detail-actions' },
        h('button', { class: 'btn', onclick: () => { close(); editParty(); } }, '파티 편성'),
        h('button', { class: 'btn', onclick: close }, '취소')));
  }, { label: '체육관 도전 확인' });
}

export function gymResult(ctl: Controller, result: GymResult, openCase: () => void): void {
  const { locations } = ctl.world.px;
  const place = locations.get(result.locationId)!;
  const badge = place.gym!.badge;
  showModal((close) => {
    if (result.badgeEarned) return h('div', { class: 'badge-award' },
      badgeImage(badge.spriteId, 85), h('h2', {}, `${place.name} 배지 획득!`),
      h('button', { class: 'cta', onclick: () => { close(); openCase(); } }, '배지 케이스 보기'),
      h('button', { class: 'ghost', onclick: close }, '확인'));
    return h('div', {}, h('h2', {}, `${place.name} ${result.won ? '재도전 승리!' : '도전 종료'}`),
      h('p', { class: 'sub' }, result.won ? '가방에서 획득한 배지를 확인할 수 있어요.' : '파티를 다시 편성해서 도전할 수 있어요.'),
      h('button', { class: 'cta', onclick: close }, '확인'));
  }, { label: '체육관 도전 결과' });
}
