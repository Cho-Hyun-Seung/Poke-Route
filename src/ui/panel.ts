// 패널: 파티 · 도감 · 가방 · 상점. 모바일은 바텀시트, 웹은 오른쪽 열.
import { BALANCE } from '../config/balance';
import type { Controller } from '../app/controller';
import { encounterChecklist, journeyDex, knownSpeciesIds } from '../core/discovery';
import { canEvolve } from '../core/evolution';
import { formRoot, ownedFamilyMember } from '../core/families';
import { allyMaxHp, researchStatMultiplier, xpToNextLevel } from '../core/formulas';
import { currentLocation } from '../core/journey';
import { STAMP_TYPES, stampCount } from '../core/researchStamps';
import { zoneBonus } from '../core/progression';
import { INCENSE_IDS, type Species } from '../core/types';
import { $, fmt, h } from './dom';
import { ITEM_ICON, REASON, stampName, typeNames } from './labels';
import { evolvable, startEvolution } from './evolution';
import { gymBadgeCase } from './gym';
import { isModalOpen } from './modal';
import { portrait } from './portraits';
import { showPokemonDetail } from './pokemonDetail';
import { partySortControl, sortedPartySpecies } from './partySort';
import { researchEntry, showResearch } from './research';
import { Supplies } from './supplies';
import { toast } from './toast';
import { typeIcons } from './typeIcons';
import './discovery.css';

type Tab = 'party' | 'dex' | 'bag' | 'up';
const TABS: [Tab, string][] = [
  ['party', '파티'],
  ['dex', '도감'],
  ['bag', '가방'],
  ['up', '상점'],
];

function partyMeter(label: '체력' | '경험치') {
  const fill = h('i');
  const reading = h('span', { class: 'pokemon-meter-value' });
  const row = h('span', { class: 'pokemon-meter' }, h('span', {}, label),
    h('span', { class: 'pokemon-meter-track', 'aria-hidden': 'true' }, fill), reading);
  let lastValue: number | undefined;
  let lastMax: number | null | undefined;
  function update(value: number, max: number | null): void {
    if (value === lastValue && max === lastMax) return;
    lastValue = value;
    lastMax = max;
    const ratio = max === null ? 1 : value / max;
    fill.style.width = `${ratio * 100}%`;
    if (label === '체력') fill.style.backgroundColor = ratio > 0.5 ? 'var(--hp)' : ratio > 0.2 ? 'var(--hp-mid)' : 'var(--hp-low)';
    reading.textContent = max === null ? '최고 레벨' : `${fmt(value)} / ${fmt(max)}`;
  }
  return { row, update };
}

export class Panel {
  tab: Tab = 'party';
  expanded = false;
  private root = $('panel');
  private grab = h('button', { class: 'grab', 'aria-label': '패널 펼치기/접기', 'aria-expanded': 'false' });
  private body = h('div', { class: 'tabbody scroller', role: 'tabpanel' });
  private tabContent = h('div');
  private partySort = partySortControl(() => this.render(true));
  private tabBtns = new Map<Tab, HTMLButtonElement>();
  private sig = '';
  private liveUpdates: Array<() => void> = [];
  private supplies: Supplies;
  constructor(private ctl: Controller) {
    this.supplies = new Supplies(ctl, (result, message) => this.act(result, message), () => this.render(true));
    const grab = this.grab;
    const tabs = h('div', { class: 'tabs', role: 'tablist' });
    for (const [id, label] of TABS) {
      const b = h('button', { role: 'tab', 'aria-selected': 'false', onclick: () => this.select(id) }, label) as HTMLButtonElement;
      this.tabBtns.set(id, b);
      tabs.append(b);
    }
    this.body.append(this.partySort.element, this.tabContent);
    this.root.append(grab, tabs, this.body);
    let startY = 0;
    let dragged = false;
    grab.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary) return;
      startY = e.clientY;
      dragged = false;
      grab.setPointerCapture(e.pointerId);
    });
    grab.addEventListener('pointerup', (e) => {
      if (!e.isPrimary) return;
      const dy = e.clientY - startY;
      dragged = Math.abs(dy) > 30;
      if (dragged) this.setExpanded(dy < 0);
    });
    grab.addEventListener('click', (e) => {
      if (!dragged || e.detail === 0) this.setExpanded(!this.expanded);
      dragged = false;
    });
    this.select('party', false);
  }

  setExpanded(v: boolean): void {
    this.expanded = v && document.body.classList.contains('layout-mobile');
    this.root.classList.toggle('expanded', this.expanded);
    this.grab.setAttribute('aria-expanded', String(this.expanded));
  }

  openBadgeCase(): void {
    this.select('bag', false);
    this.setExpanded(true);
    const badgeCase = this.body.querySelector<HTMLDetailsElement>('.badge-case')!;
    badgeCase.open = true;
    if (!isModalOpen()) badgeCase.querySelector('summary')?.focus({ preventScroll: true });
  }

  select(t: Tab, expand = true): void {
    const isMobile = document.body.classList.contains('layout-mobile');
    if (isMobile && expand) this.setExpanded(this.tab === t ? !this.expanded : true);
    this.tab = t;
    for (const [id, b] of this.tabBtns) b.setAttribute('aria-selected', String(id === t));
    this.sig = '';
    this.body.scrollTop = 0;
    this.render();
  }

  private signature(readyToEvolve: readonly string[]): string {
    const s = this.ctl.world.save;
    if (this.tab === 'party') return JSON.stringify([s.party, readyToEvolve, !!s.research, s.research?.active?.members, s.research?.typeStacks, Object.entries(s.owned).map(([id, o]) => [id, o.level, o.shiny])]);
    const owned = Object.entries(s.owned).map(([id, o]) => [id, o.level, o.itemId, o.shiny]);
    const activeIncense = this.tab === 'bag' ? INCENSE_IDS.map((id) => (s.encounterBoosts?.[id] ?? 0) > this.ctl.world.now) : null;
    const inventory = this.tab === 'up' || this.tab === 'bag' ? [s.ballStock, s.ball, s.lure, activeIncense, this.tab === 'bag' && !!s.research?.active, this.tab === 'bag' && s.gymBadges] : null;
    const prices = this.tab === 'up' ? this.supplies.shopPrices() : null;
    return JSON.stringify([this.tab, s.locationId, owned, s.party, s.items, !!s.research, s.repeatStage, s.dex, s.shinyDex, this.tab === 'dex' ? s.encounteredAt : null, s.bosses.b2.caught, inventory, prices, this.ctl.isBoss, !!this.ctl.world.gym, readyToEvolve]);
  }

  render(force = false): void {
    const readyToEvolve = evolvable(this.ctl);
    this.renderDots(readyToEvolve.length > 0);
    const sig = this.signature(readyToEvolve);
    if (!force && sig === this.sig) {
      for (const update of this.liveUpdates) update();
      return;
    }
    this.sig = sig;
    this.liveUpdates = [];
    this.partySort.element.hidden = this.tab !== 'party' || Object.keys(this.ctl.world.save.owned).length < 2;
    const top = this.body.scrollTop;
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement.dataset : undefined;
    const focusedSpecies = focused?.dexSpecies ?? focused?.partySpecies;
    const bonusOpen = this.body.querySelector<HTMLDetailsElement>('.dex-bonuses')?.open;
    const content =
      this.tab === 'party' ? this.partyTab(readyToEvolve) : this.tab === 'dex' ? this.dexTab() : this.tab === 'bag' ? this.bagTab() : this.upTab();
    this.tabContent.replaceChildren(content);
    if (this.tab === 'dex') {
      const bonuses = this.body.querySelector<HTMLDetailsElement>('.dex-bonuses');
      if (bonuses && bonusOpen) bonuses.open = true;
    }
    if (focusedSpecies) {
      const attr = this.tab === 'dex' ? 'data-dex-species' : 'data-party-species';
      this.body.querySelector<HTMLElement>(`[${attr}="${CSS.escape(focusedSpecies)}"]`)?.focus({ preventScroll: true });
    }
    if (focused?.researchEntry !== undefined) this.body.querySelector<HTMLElement>('[data-research-entry]')?.focus({ preventScroll: true });
    if (focused?.supplyControl) this.body.querySelector<HTMLElement>(`[data-supply-control="${CSS.escape(focused.supplyControl)}"]`)?.focus({ preventScroll: true });
    this.body.scrollTop = top;
  }

  private renderDots(partyDot: boolean): void {
    for (const [id, b] of this.tabBtns) {
      const want = id === 'party' && partyDot;
      const has = !!b.querySelector('.dot');
      if (want && !has) b.append(h('span', { class: 'dot', 'aria-label': '새 소식' }));
      if (!want && has) b.querySelector('.dot')?.remove();
    }
  }

  private sp(id: string): Species | undefined {
    return this.ctl.world.px.species.get(id);
  }

  private act(r: { ok: boolean; reason?: string }, okMsg?: string): void {
    if (!r.ok) toast(REASON[r.reason ?? ''] ?? '할 수 없어요', 'err');
    else if (okMsg) toast(okMsg);
    this.render(true);
  }

  // ---------- 파티 ----------
  private partyTab(readyToEvolve: readonly string[]): HTMLElement {
    const w = this.ctl.world;
    const s = w.save;
    const roster = sortedPartySpecies(w.px.pack.species, s, this.partySort.mode);
    const list = h('div', { class: 'list' });
    if (s.research) {
      const research = researchEntry(this.ctl);
      list.append(research.entry);
      this.liveUpdates.push(research.update);
    }
    for (const sp of roster) {
      const id = sp.id;
      const level = s.owned[id]!.level;
      const deployed = s.party.includes(id);
      const evolutionLabel = readyToEvolve.includes(id) ? '진화 가능' : '';
      const hp = partyMeter('체력');
      const xp = partyMeter('경험치');
      const stats = h('span', { class: 'pokemon-row-stats', id: `party-stats-${id}` }, hp.row, xp.row);
      const nextLevelXp = level >= BALANCE.MAX_LEVEL ? null : xpToNextLevel(level);
      const update = () => {
        const { units, save } = this.ctl.world;
        const unit = units.find((u) => u.side === 'ally' && u.speciesId === id);
        const maxHp = unit?.maxHp ?? allyMaxHp(level, sp, researchStatMultiplier(save, sp));
        hp.update(unit?.hp ?? maxHp, maxHp);
        xp.update(save.owned[id]!.xp, nextLevelXp);
      };
      update();
      this.liveUpdates.push(update);
      list.append(h('button', {
        class: 'pokemon-row', 'data-party-species': id, 'data-deployed': deployed,
        'aria-label': `${sp.name} · ${typeNames(sp.types)} · Lv${level}${deployed ? ' · 출전 중' : ''}${evolutionLabel ? ` · ${evolutionLabel}` : ''} 상세 보기`,
        'aria-describedby': stats.id,
        onclick: () => showPokemonDetail(this.ctl, id),
      }, portrait(sp, s.owned[id]?.shiny), h('span', { class: 'pokemon-row-heading' },
        h('b', {}, sp.name), evolutionLabel ? h('span', { class: 'evo-badge' }, evolutionLabel) : null, typeIcons(sp.types),
        deployed ? h('span', { class: 'pokemon-deployed' }, '출전 중') : null,
        s.research?.active?.members.includes(id) ? h('span', { class: 'research-away' }, '조사 중') : null,
        h('span', { class: 'pokemon-row-level' }, `Lv${level}`),
        h('span', { class: 'pokemon-chevron', 'aria-hidden': 'true' }, '›')), stats));
    }
    return list;
  }

  // ---------- 도감 ----------
  private dexTab(): HTMLElement {
    const w = this.ctl.world;
    const s = w.save;
    const wrap = h('div', { class: 'dex-zone' });
    const here = currentLocation(w);
    const species = journeyDex(w).sort((a, b) => a.dexNo - b.dexNo);
    const known = knownSpeciesIds(s);
    const grid = h('div', { class: 'dex-grid' });
    for (const sp of species) {
      if (!known.has(sp.id)) {
        grid.append(h('div', { class: 'dex-cell unk', role: 'img', 'aria-label': '미발견 포켓몬' },
          h('i', { class: 'dex-unknown-mark', 'aria-hidden': 'true' })));
        continue;
      }

      const owned = s.owned[sp.id];
      const level = owned ? ` · Lv${owned.level}` : '';
      grid.append(h('button', {
        class: 'dex-cell', 'data-dex-species': sp.id, 'aria-label': `${sp.name} · ${typeNames(sp.types)}${level} 상세 보기`,
        onclick: () => showPokemonDetail(this.ctl, sp.id, 'dex'),
      }, portrait(sp, owned?.shiny ?? s.shinyDex?.includes(sp.id)), h('span', {}, sp.name), typeIcons(sp.types),
      s.shinyDex?.includes(sp.id) ? h('span', { class: 'dex-level' }, '이로치 포획') : null,
      owned ? h('span', { class: 'dex-level' }, `Lv${owned.level}`) : null));
    }
    const checklist = encounterChecklist(s, here);
    const localNames = checklist.flatMap((id) => id ? [this.sp(id)!.name] : []);
    const localCount = checklist.length
      ? `${here.name} ${localNames.length}/${checklist.length}종 발견`
      : `${here.name}에 야생 포켓몬 없음`;
    const previous = this.body.querySelector<HTMLDetailsElement>('details.dex-local');
    const localRecord = localNames.length
      ? h('details', { class: 'dex-local', 'data-location': here.id, open: previous?.open && previous.dataset.location === here.id },
        h('summary', {}, localCount), h('p', {}, localNames.join(', ')))
      : h('p', { class: 'dex-local' }, localCount);
    const bonuses = h('details', { class: 'dex-bonuses' }, h('summary', {}, '구간 수집 보너스'));
    for (const z of w.px.zones) {
      const ids = [...new Set(z.areas.flatMap((a) => a.slots.map((slot) => slot.speciesId)))];
      const complete = zoneBonus(s, w.px, z.stages[0]) > 1;
      const got = ids.filter((id) => s.dex.includes(id)).length;
      bonuses.append(h('h4', {},
        h('span', {}, `${z.stages[0]}~${z.stages[1]}단계`),
        h('span', { class: complete ? 'done' : '' }, `등록 ${got}/${ids.length}${complete ? ' · 피해 +10%' : ''}`)));
    }
    wrap.append(h('h4', {}, h('b', {}, '포켓몬 도감'),
      h('span', {}, `발견 ${known.size}/${species.length} · 보유 ${Object.keys(s.owned).length}`)),
      localRecord,
      grid, bonuses);
    return wrap;
  }

  // ---------- 가방 ----------
  private bagTab(): HTMLElement {
    const w = this.ctl.world;
    const s = w.save;
    const caseOpen = this.body.querySelector<HTMLDetailsElement>('.badge-case')?.open ?? false;
    const list = h('div', { class: 'list' }, gymBadgeCase(w, caseOpen),
      this.supplies.bag((update) => this.liveUpdates.push(update), () => this.select('up', false)));
    const entries = w.px.pack.items.filter((it) => (s.items[it.id] ?? 0) > 0);
    const stamps = STAMP_TYPES.filter((type) => stampCount(s.items, type) > 0 ||
      (type !== 'common' && (s.research?.stampsEarned[type] ?? 0) > 0));
    if (s.research || stamps.length) {
      const section = h('section', { class: 'bag-stamps', 'aria-label': '연구 도장' }, h('h4', {}, '연구 도장'));
      if (stamps.length) {
        const quantities = h('ul');
        const goal = BALANCE.RESEARCH_EXCHANGE_COST;
        for (const type of stamps) {
          const face = h('span', { class: 'stamp-face', 'aria-hidden': 'true' }, type === 'common' ? '인' : typeIcons([type]));
          const count = stampCount(s.items, type);
          const label = stampName(type);
          const entry = h('li', {}, h('div', { class: 'stamp-heading' }, face, label,
            h('b', {}, type === 'common' || count >= goal ? `${fmt(count)}개` : `${fmt(count)}/${goal}`)));
          if (type !== 'common') {
            entry.append(h('progress', { max: goal, value: Math.min(count, goal), 'aria-label': `${label} 확정 관찰 진행도` }));
            if (count < goal) entry.append(h('small', {}, `확정 관찰까지 ${goal - count}개`));
            else if (s.research && !s.research.active) {
              entry.append(h('button', { class: 'btn', 'aria-label': `${typeNames([type])} 관찰 파견 선택`,
                onclick: () => showResearch(this.ctl, type, () => {
                  this.render();
                  this.tabBtns.get('bag')?.focus({ preventScroll: true });
                }) }, '관찰 파견 선택'));
            } else entry.append(h('small', {}, '확정 관찰 가능'));
          }
          quantities.append(entry);
        }
        section.append(quantities, h('p', {}, `관찰권이 있으면 도장 ${BALANCE.RESEARCH_STAMP_COST}개, 확정 관찰은 같은 타입 도장 ${BALANCE.RESEARCH_EXCHANGE_COST}개를 써요.`,
          stamps.includes('common') ? ' 공용 도장은 관찰권과 함께 쓸 수 있어요.' : ''));
      } else {
        section.append(h('p', {}, '일반 의뢰를 마치면 해당 타입의 도장이 여기에 쌓여요.'));
      }
      list.append(section);
    }
    for (const it of entries) {
      const n = s.items[it.id] ?? 0;
      if (it.effect.kind === 'evolutionStone') {
        const info = h('div', { class: 't' }, h('b', {}, `${it.name} ×${n}`), h('span', {}, it.desc));
        for (const sp of w.px.pack.species) {
          const rule = sp.stoneEvolutions?.find((r) => r.itemId === it.id);
          if (!rule) continue;
          const target = w.px.species.get(rule.to)!;
          const source = (formRoot(w.px, sp.id) && ownedFamilyMember(w.px, s, sp.id)) || sp.id;
          const check = canEvolve(w.px, s, source, this.ctl.isBoss, it.id, !!w.gym);
          const state = !s.owned[source] ? ' · 미보유' : !check.ok && check.reason === 'formUnlocked' ? ' · 해금 완료' : '';
          info.append(h('button', { class: 'btn', disabled: !check.ok, title: check.ok ? undefined : REASON[check.reason],
            onclick: () => startEvolution(this.ctl, source, it.id) },
            `${w.px.species.get(source)!.name} → ${target.name}${state}`));
        }
        list.append(h('div', { class: 'row bag-stone' }, h('div', { class: 'item-ico' }, ITEM_ICON[it.id]), info));
        continue;
      }
      const who = Object.entries(s.owned)
        .filter(([, o]) => o.itemId === it.id)
        .map(([id]) => this.sp(id)?.name ?? id);
      list.append(
        h(
          'div',
          { class: 'row' },
          h('div', { class: 'item-ico' }, ITEM_ICON[it.id] ?? '❔'),
          h('div', { class: 't' }, h('b', {}, `${it.name} ×${n}`), h('span', {}, `${it.desc} · 장착: ${who.length ? who.join(', ') : '없음'}`)),
          h('button', { class: 'btn', onclick: () => this.select('party', false) }, '장착'),
        ),
      );
    }
    return list;
  }

  // ---------- 상점 ----------
  private upTab(): HTMLElement {
    const s = this.ctl.world.save;
    const wrap = this.supplies.shop((update) => this.liveUpdates.push(update), () => this.select('bag', false));
    const sw = (on: boolean, disabled: boolean, label: string, onclick: () => void) =>
      h('button', { class: 'sw', role: 'switch', 'aria-checked': String(on), 'aria-label': label, disabled, onclick });
    wrap.append(
      h(
        'div',
        { class: 'toggle' },
        h('div', {}, '단계 반복', h('small', {}, '10마리를 잡아도 이 단계에 머물러요')),
        sw(s.repeatStage, false, '단계 반복', async () => {
          const r = await this.ctl.execute({ type: 'toggleRepeat' });
          this.act(r, this.ctl.world.save.repeatStage ? '이 단계에 머물러요' : '단계 반복을 껐어요');
        }),
      ),
    );
    return wrap;
  }
}
