import type { Controller } from '../app/controller';
import { encounterChecklist } from '../core/discovery';
import { bossLocation, currentLocation, nextHopTo, nextJourneyStop, travelOptions } from '../core/journey';
import { h } from './dom';
import { mapPoint } from './mapCoordinates';
import { JourneyMap, type MapMode, type MapPin } from './journeyMap';
import { REASON } from './labels';
import { showModal } from './modal';
import './travel.css';

export function showTravel(ctl: Controller, destinationId?: string): void {
  let dispose = () => {};
  showModal((close) => {
    const title = ctl.pack.id === 'kanto' ? '관동 지도' : '지역 지도';
    const heading = h('h2', { tabindex: '-1' }, title);
    const modeSwitch = h('div', { class: 'map-range', role: 'group', 'aria-label': '지도 범위' });
    const map = new JourneyMap();
    const info = h('section', { class: 'map-info', 'aria-label': '장소 정보', 'aria-live': 'polite' });
    const note = h('p', { class: 'map-message', role: 'status', hidden: true });
    const guide = h('div', { class: 'map-guide' });
    const species = h('div', { class: 'map-encounters' });
    let mode: MapMode = 'region';
    let selectedId = ctl.world.save.locationId;
    let goalId = destinationId;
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
        species.replaceChildren(h('span', { class: 'map-empty' }, '야생 포켓몬이 나타나지 않아요.'));
        return;
      }
      const names = checklist.map((id) => id ? px.species.get(id)!.name : '???');
      species.replaceChildren(h('span', {}, '출현 기록'), h('span', { class: 'map-species' }, names.join(' · ')));
    }

    function refreshInfo(): void {
      const w = ctl.world, here = currentLocation(w);
      const place = w.px.locations.get(selectedId)!;
      const label = here.id === place.id ? '현재 위치' : '선택한 장소';
      const head = h('div', { class: 'place-summary' }, h('span', {}, label), h('h3', {}, place.name));
      if (selectedId !== here.id && !condition && nextHopTo(w, selectedId) && goalId !== selectedId) {
        head.append(h('button', { type: 'button', class: 'guide-button', onclick: () => {
          goalId = selectedId; inspectAnchor = undefined; selectedId = ctl.world.save.locationId; condition = ''; mode = 'local'; draw();
        } }, '길 안내'));
      }
      info.replaceChildren(head, species);
      refreshSightings();
      note.hidden = !condition;
      note.textContent = condition;
    }

    function draw(): void {
      const w = ctl.world, here = currentLocation(w);
      if (!w.px.locations.has(selectedId)) selectedId = here.id;
      const options = travelOptions(w);
      const goal = goalId ? w.px.locations.get(goalId) : null;
      const next = (goal && nextHopTo(w, goal.id)) || nextJourneyStop(w);
      const inspect = (id: string, message = '') => {
        selectedId = id; condition = message;
        for (const el of map.element.querySelectorAll<HTMLElement>('.map-detail')) {
          el.setAttribute('aria-pressed', String(el.dataset.place === id));
        }
        refreshInfo();
      };
      const exits: MapPin[] = options.map(({ location, missing, requiresBoss }) => {
        const blocked = missing.length > 0 || requiresBoss;
        const reason = missing.length ? `${missing.map((place) => place.name).join(' · ')} 방문 후 이동할 수 있어요.`
          : requiresBoss ? `${bossLocation(w, 'b3').name}에서 보스를 포획하면 이동할 수 있어요.` : '';
        const suggested = location.id === next?.id;
        return {
          place: location, state: blocked ? 'locked' : suggested ? 'next' : 'open',
          description: blocked ? `${location.name} · 잠긴 길 · ${reason}` : `${location.name} 이동${suggested ? ' · 추천 길' : ''}`,
          activate: () => {
            if (blocked) { inspect(location.id, reason); return; }
            const finished = w.completed;
            const result = ctl.command({ type: 'travel', locationId: location.id });
            if (!result.ok) { inspect(location.id, REASON[result.reason] ?? '지금은 이동할 수 없어요.'); return; }
            if ((!finished && w.completed) || location.id === goalId) { close(); return; }
            selectedId = w.save.locationId; condition = ''; inspectAnchor = undefined;
            draw(); heading.focus({ preventScroll: true });
          },
        };
      });
      const expand = (id: string) => {
        inspectAnchor = coordinateKey(id); selectedId = id; condition = ''; mode = 'local'; draw();
        (map.element.querySelector<HTMLButtonElement>('.map-detail, .map-current'))?.focus({ preventScroll: true });
      };
      const pins = inspectAnchor ? exits.filter(({ place }) => coordinateKey(place.id) === inspectAnchor) : exits;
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
        if (key === inspectAnchor) {
          for (const place of members) {
            if (place.id === here.id || labeled.some((pin) => pin.place.id === place.id)) continue;
            pins.push({ place, state: 'detail', description: `${place.name} 기록 보기`, activate: () => inspect(place.id) });
          }
          continue;
        }
        if (key === hereKey || (members.length === 1 && labeled.length)) continue;
        const primary = members.find((place) => place.kind === 'town') ?? members[0]!;
        const state = primary.kind === 'town' ? 'town' : 'site';
        pins.push({ place: primary, state, description: `${primary.name} 주변 살펴보기`, activate: () => expand(primary.id) });
      }
      for (const [i, button] of buttons.entries()) button.setAttribute('aria-pressed', String((i === 0) === (mode === 'region')));
      map.update(mode, pins, focus);
      for (const el of map.element.querySelectorAll<HTMLElement>('.map-detail')) {
        el.setAttribute('aria-pressed', String(el.dataset.place === selectedId));
      }
      guide.replaceChildren();
      if (goal) guide.append(h('span', {}, `목적지 · ${goal.name}`),
        h('button', { type: 'button', onclick: () => { goalId = undefined; draw(); } }, '안내 해제'));
      else if (next) guide.append(h('span', {}, '다음 길'), h('strong', {}, next.name));
      guide.hidden = !guide.childElementCount;
      refreshInfo();
    }
    const stopEvents = ctl.on((events) => {
      if (events.some((event) => event.t === 'discovery')) refreshSightings();
    });
    const stopWorld = ctl.onWorldReplaced(() => {
      selectedId = ctl.world.save.locationId; condition = ''; inspectAnchor = undefined; draw();
    });
    dispose = () => { map.destroy(); stopEvents(); stopWorld(); };
    draw();
    return sheet;
  }, { label: '지역 지도', onClose: () => dispose() });
}
