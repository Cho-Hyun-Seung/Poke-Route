import type { Controller } from '../app/controller';
import { encounterChecklist } from '../core/discovery';
import { bossLocation, currentLocation, nextJourneyStop, stageHunt, travelOptions, type TravelOption } from '../core/journey';
import { h } from './dom';
import { mapPoint } from './mapCoordinates';
import { JourneyMap, type MapMode, type MapPin } from './journeyMap';
import { REASON } from './labels';
import { showModal } from './modal';
import './travel.css';

const routeDestinations = new WeakMap<Controller['world'], string>();

export function showTravel(ctl: Controller, destinationId?: string): void {
  let dispose = () => {};
  showModal((close) => {
    const title = ctl.pack.id === 'kanto' ? '관동 지도' : '지역 지도';
    const heading = h('h2', {}, title);
    const modeSwitch = h('div', { class: 'map-range', role: 'group', 'aria-label': '지도 범위' });
    const map = new JourneyMap();
    const info = h('section', { class: 'map-info', 'aria-label': '장소 정보', 'aria-live': 'polite' });
    const note = h('p', { class: 'map-message', role: 'status', hidden: true });
    const guide = h('div', { class: 'map-guide' });
    const species = h('div', { class: 'map-encounters' });
    let mode: MapMode = 'region';
    if (destinationId && ctl.world.px.locations.has(destinationId)) routeDestinations.set(ctl.world, destinationId);
    let selectedId = routeDestinations.get(ctl.world) ?? ctl.world.save.locationId;
    const options = new Map<string, TravelOption>();
    let condition = '';
    let inspectAnchor: string | undefined;
    // The same overworld tile can represent, for example, both a town and its gym.
    const groups = new Map<string, typeof ctl.pack.journey.locations>();
    const coordinateKey = (id: string) => mapPoint(id).join(',');
    for (const place of ctl.pack.journey.locations) {
      const key = coordinateKey(place.id);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(place);
    }
    const sheet = h('div', { class: 'travel-map' },
      h('header', { class: 'map-header' }, heading, modeSwitch,
        h('button', { type: 'button', class: 'map-close', title: '필드로 돌아가기', 'aria-label': '필드로 돌아가기', onclick: close })),
      map.element,
      h('div', { class: 'map-key', 'aria-label': '지도 범례' },
        h('span', { class: 'key-here' }, '현재 위치'), h('span', { class: 'key-open' }, '이동'),
        h('span', { class: 'key-next' }, '추천 길'), h('span', { class: 'key-lock' }, '잠긴 길')),
      note, info, guide,
    );

    const buttons = (['region', 'local'] as const).map((value) => h('button', {
      type: 'button', onclick: () => { mode = value; inspectAnchor = undefined; selectedId = ctl.world.save.locationId; condition = ''; draw(); },
    }, value === 'region' ? '전체' : '주변 확대'));
    modeSwitch.append(...buttons);

    function refreshSightings(): void {
      const { save, px } = ctl.world;
      const place = px.locations.get(selectedId)!;
      const checklist = encounterChecklist(save, place);
      if (!checklist.length) {
        const gift = place.gift;
        const message = gift && !save.owned[gift.speciesId]
          ? `이곳에 도착하면 Lv.${gift.level} 포켓몬을 선물로 받아요.` : '야생 포켓몬이 나타나지 않아요.';
        species.replaceChildren(h('span', { class: 'map-empty' }, message));
        return;
      }
      const names = checklist.map((id) => id ? px.species.get(id)!.name : '???');
      species.replaceChildren(h('span', {}, '출현 기록'), h('span', { class: 'map-species' }, names.join(' · ')));
    }

    async function moveTo(id: string): Promise<void> {
      const result = await ctl.execute({ type: 'travel', locationId: id });
      if (!result.ok) {
        selectedId = id;
        condition = REASON[result.reason] ?? '지금은 이동할 수 없어요.';
        draw();
        return;
      }
      if (routeDestinations.get(ctl.world) === id) routeDestinations.delete(ctl.world);
      close();
    }

    function lockReason(option: TravelOption): string {
      const w = ctl.world;
      if (option.stageLocked) {
        return `${option.location.unlockStage}단계에 열려요. 현재 ${w.save.stage}단계 · 추천 사냥터 ${stageHunt(w.px, w.save.stage).name}`;
      }
      if (option.requiresBoss) return `${bossLocation(ctl.world, 'b3').name}에서 보스를 포획하면 이동할 수 있어요.`;
      return REASON.routeLocked!;
    }

    function refreshInfo(): void {
      const w = ctl.world, here = currentLocation(w);
      const place = w.px.locations.get(selectedId)!;
      const label = here.id === place.id ? '현재 위치' : '선택한 장소';
      const head = h('div', { class: 'place-summary' }, h('span', {}, label), h('h3', {}, place.name));
      const option = options.get(selectedId);
      if (option?.reachable) {
        head.append(h('button', { type: 'button', class: 'guide-button', onclick: () => moveTo(place.id) }, '바로 이동'));
      }
      info.replaceChildren(head, species);
      refreshSightings();
      const message = condition || (option && !option.reachable ? lockReason(option) : '');
      note.hidden = !message;
      note.textContent = message;
    }

    function draw(): void {
      const w = ctl.world, here = currentLocation(w);
      if (!w.px.locations.has(selectedId)) selectedId = here.id;
      options.clear();
      for (const option of travelOptions(w)) options.set(option.location.id, option);
      const goalId = routeDestinations.get(w);
      const goal = goalId ? w.px.locations.get(goalId) : null;
      const next = goal && options.get(goal.id)?.reachable ? goal : nextJourneyStop(w);
      const inspect = (id: string) => {
        selectedId = id; condition = '';
        refreshInfo();
      };
      const exitPin = (option: TravelOption): MapPin => {
        const { location, reachable } = option;
        const suggested = location.id === next?.id;
        return {
          place: location, state: reachable ? (suggested ? 'next' : 'open') : 'locked',
          description: reachable ? `${location.name} 바로 이동${suggested ? ' · 추천 길' : ''}` : `${location.name} · 잠긴 길 · ${lockReason(option)}`,
          activate: () => reachable ? moveTo(location.id) : inspect(location.id),
        };
      };
      const expand = (id: string) => {
        inspectAnchor = coordinateKey(id); selectedId = id; condition = ''; mode = 'local'; draw();
        (map.element.querySelector<HTMLButtonElement>('.map-open, .map-next, .map-locked, .map-current'))?.focus({ preventScroll: true });
      };
      // 전체 지도에는 가까운 출구만 이름표로 표시하고, 먼 장소는 지점 하나로 표시한다.
      const places = inspectAnchor ? groups.get(inspectAnchor)!.map((place) => place.id) : w.px.exits.get(here.id)!;
      const pins = places.filter((id) => id !== here.id).map((id) => exitPin(options.get(id)!));
      pins.sort((a, b) => {
        const shared = (pin: MapPin) => Number(coordinateKey(pin.place.id) === coordinateKey(here.id));
        return shared(a) - shared(b) || Number(b.state === 'next') - Number(a.state === 'next');
      });
      const hereKey = coordinateKey(here.id);
      const currentPin: MapPin = { place: here, state: 'current', description: `${here.name} · 현재 위치`, activate: () => expand(here.id) };
      pins.push(currentPin);
      const focus = inspectAnchor ? groups.get(inspectAnchor)![0]!.id : here.id;
      for (const [key, members] of groups) {
        const labeled = pins.filter(({ place, state }) => state !== 'current' && coordinateKey(place.id) === key);
        if (key === inspectAnchor || key === hereKey || (members.length === 1 && labeled.length)) continue;
        const primary = members.find((place) => place.kind === 'town') ?? members[0]!;
        const reachable = members.some((place) => options.get(place.id)?.reachable);
        const direct = members.length === 1 && reachable;
        pins.push({
          place: primary, state: primary.kind === 'town' ? 'town' : 'site', reachable,
          description: direct ? `${primary.name} 바로 이동` : `${primary.name} 주변 살펴보기`,
          activate: () => direct ? moveTo(primary.id) : expand(primary.id),
        });
      }
      for (const [i, button] of buttons.entries()) button.setAttribute('aria-pressed', String((i === 0) === (mode === 'region')));
      map.update(mode, pins, focus);
      guide.replaceChildren();
      if (goal) guide.append(h('span', {}, `목적지 · ${goal.name}`),
        h('button', { type: 'button', onclick: () => { routeDestinations.delete(w); draw(); } }, '안내 해제'));
      else if (next) guide.append(h('span', {}, '다음 길'), h('strong', {}, next.name),
        h('button', { type: 'button', onclick: () => moveTo(next.id) }, '바로 이동'));
      else {
        const upcoming = w.px.stageHunts.filter((place) => place.unlockStage > w.save.stage).at(-1);
        if (upcoming) guide.append(h('span', {}, `${upcoming.unlockStage}단계에 개방`), h('strong', {}, upcoming.name));
      }
      guide.hidden = !guide.childElementCount;
      refreshInfo();
    }
    const stopEvents = ctl.on((events) => {
      if (events.some((event) => event.t === 'stageUp' || event.t === 'bossEnd')) {
        condition = ''; draw();
      } else if (events.some((event) => event.t === 'discovery')) refreshSightings();
    });
    const stopWorld = ctl.onWorldReplaced(() => {
      selectedId = ctl.world.save.locationId; condition = ''; inspectAnchor = undefined; draw();
    });
    dispose = () => { map.destroy(); stopEvents(); stopWorld(); };
    draw();
    return sheet;
  }, { label: '지역 지도', onClose: () => dispose() });
}
