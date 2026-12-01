// 패널: 파티 · 도감 · 가방 · 강화. 모바일은 바텀시트, 웹은 오른쪽 열.
import type { Controller } from '../app/controller';
import { encounterChecklist, knownSpeciesIds } from '../core/discovery';
import { currentLocation } from '../core/journey';
import { canLevelUp, nextBall, zoneBonus } from '../core/progression';
import type { Species } from '../core/types';
import { $, fmt, h } from './dom';
import { BALL_LABEL, ITEM_ICON, REASON, typeNames } from './labels';
import { evolvable } from './evolution';
import { portrait } from './portraits';
import { showPokemonDetail } from './pokemonDetail';
import { toast } from './toast';
import './discovery.css';

type Tab = 'party' | 'dex' | 'bag' | 'up';
const TABS: [Tab, string][] = [
  ['party', '파티'],
  ['dex', '도감'],
  ['bag', '가방'],
  ['up', '강화'],
];

export class Panel {
  tab: Tab = 'party';
  expanded = false;
  private root = $('panel');
  private grab = h('button', { class: 'grab', 'aria-label': '패널 펼치기/접기', 'aria-expanded': 'false' });
  private body = h('div', { class: 'tabbody scroller', role: 'tabpanel' });
  private tabBtns = new Map<Tab, HTMLButtonElement>();
  private sig = '';
  constructor(private ctl: Controller) {
    const grab = this.grab;
    const tabs = h('div', { class: 'tabs', role: 'tablist' });
    for (const [id, label] of TABS) {
      const b = h('button', { role: 'tab', 'aria-selected': 'false', onclick: () => this.select(id) }, label) as HTMLButtonElement;
      this.tabBtns.set(id, b);
      tabs.append(b);
    }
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

  select(t: Tab, expand = true): void {
    const isMobile = document.body.classList.contains('layout-mobile');
    if (isMobile && expand) this.setExpanded(this.tab === t ? !this.expanded : true);
    this.tab = t;
    for (const [id, b] of this.tabBtns) b.setAttribute('aria-selected', String(id === t));
    this.sig = '';
    this.body.scrollTop = 0;
    this.render();
  }

  private signature(): string {
    const s = this.ctl.world.save;
    if (this.tab === 'party') return JSON.stringify([s.party, Object.entries(s.owned).map(([id, o]) => [id, o.level])]);
    const aff = Object.keys(s.owned)
      .map((id) => (canLevelUp(s, id).ok ? 1 : 0))
      .join('');
    const nb = nextBall(s);
    return JSON.stringify([this.tab, s.locationId, s.owned, s.party, s.items, s.ball, s.repeatStage, s.autoSkill, s.dex, this.tab === 'dex' ? s.encounteredAt : null, s.bosses.b1.caught, s.bosses.b2.caught, aff, nb ? s.coins >= nb.cost : 0, this.ctl.isBoss, evolvable(this.ctl, false).join()]);
  }

  render(force = false): void {
    evolvable(this.ctl);
    this.renderDots();
    const sig = this.signature();
    if (!force && sig === this.sig) return;
    this.sig = sig;
    const top = this.body.scrollTop;
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement.dataset : undefined;
    const focusedSpecies = focused?.dexSpecies ?? focused?.partySpecies;
    const bonusOpen = this.body.querySelector<HTMLDetailsElement>('.dex-bonuses')?.open;
    const content =
      this.tab === 'party' ? this.partyTab() : this.tab === 'dex' ? this.dexTab() : this.tab === 'bag' ? this.bagTab() : this.upTab();
    this.body.replaceChildren(content);
    if (this.tab === 'dex') {
      const bonuses = this.body.querySelector<HTMLDetailsElement>('.dex-bonuses');
      if (bonuses && bonusOpen) bonuses.open = true;
    }
    if (focusedSpecies) {
      const attr = this.tab === 'dex' ? 'data-dex-species' : 'data-party-species';
      this.body.querySelector<HTMLElement>(`[${attr}="${CSS.escape(focusedSpecies)}"]`)?.focus({ preventScroll: true });
    }
    this.body.scrollTop = top;
  }

  private renderDots(): void {
    const s = this.ctl.world.save;
    const partyDot = s.party.some((p) => p && canLevelUp(s, p).ok) || evolvable(this.ctl, false).length > 0;
    const nb = nextBall(s);
    const upDot = !!nb && nb.unlocked && s.coins >= nb.cost;
    for (const [id, b] of this.tabBtns) {
      const want = (id === 'party' && partyDot) || (id === 'up' && upDot);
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
  private partyTab(): HTMLElement {
    const w = this.ctl.world;
    const s = w.save;
    const ids = Object.keys(s.owned).sort((a, b) => {
      const pa = s.party.includes(a) ? 0 : 1;
      const pb = s.party.includes(b) ? 0 : 1;
      return pa - pb || (this.sp(a)?.dexNo ?? 0) - (this.sp(b)?.dexNo ?? 0);
    });
    const list = h('div', { class: 'list' });
    for (const id of ids) {
      const sp = this.sp(id);
      if (!sp) continue;
      const level = s.owned[id]!.level;
      list.append(h('button', {
        class: 'pokemon-row', 'data-party-species': id,
        'aria-label': `${sp.name} · ${typeNames(sp)} · Lv${level} 상세 보기`,
        onclick: () => showPokemonDetail(this.ctl, id),
      }, portrait(sp), h('span', { class: 'pokemon-row-name' }, h('b', {}, sp.name), h('span', {}, typeNames(sp))),
      h('span', { class: 'pokemon-row-level' }, `Lv${level}`), h('span', { class: 'pokemon-chevron', 'aria-hidden': 'true' }, '›')));
    }
    return list;
  }

  // ---------- 도감 ----------
  private dexTab(): HTMLElement {
    const w = this.ctl.world;
    const s = w.save;
    const wrap = h('div', { class: 'dex-zone' });
    const here = currentLocation(w);
    const species = [...w.px.species.values()].sort((a, b) => a.dexNo - b.dexNo);
    const known = knownSpeciesIds(s);
    const grid = h('div', { class: 'dex-grid' });
    for (const sp of species) {
      if (!known.has(sp.id)) {
        grid.append(h('div', { class: 'dex-cell unk', 'aria-label': '미발견 포켓몬' },
          h('i', { class: 'dex-unknown-mark', 'aria-hidden': 'true' }), h('span', {}, '???')));
        continue;
      }

      const owned = s.owned[sp.id];
      const level = owned ? ` · Lv${owned.level}` : '';
      grid.append(h('button', {
        class: 'dex-cell', 'data-dex-species': sp.id, 'aria-label': `${sp.name} · ${typeNames(sp)}${level} 상세 보기`,
        onclick: () => showPokemonDetail(this.ctl, sp.id, 'dex'),
      }, portrait(sp), h('span', {}, sp.name), h('span', { class: 'dex-type' }, typeNames(sp)),
      owned ? h('span', { class: 'dex-level' }, `Lv${owned.level}`) : null));
    }
    const checklist = encounterChecklist(s, here);
    const localNames = checklist.map((id) => id ? this.sp(id)!.name : '???');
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
      h('p', { class: 'dex-local' }, localNames.length ? `${here.name} 발견 기록 · ${localNames.join(', ')}` : `${here.name} · 야생 포켓몬 없음`),
      grid, bonuses);
    return wrap;
  }

  // ---------- 가방 ----------
  private bagTab(): HTMLElement {
    const w = this.ctl.world;
    const s = w.save;
    const list = h('div', { class: 'list' });
    const entries = w.px.pack.items.filter((it) => (s.items[it.id] ?? 0) > 0);
    if (!entries.length) return h('div', { class: 'empty-note' }, '아직 물건이 없어요. 포획하면 가끔 얻어요.');
    for (const it of entries) {
      const n = s.items[it.id] ?? 0;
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
    list.append(h('div', { class: 'note', style: 'padding:6px 2px' }, '파티에서 포켓몬을 선택해 물건을 하나씩 장착하세요.'));
    return list;
  }

  // ---------- 강화 ----------
  private upTab(): HTMLElement {
    const s = this.ctl.world.save;
    const wrap = h('div');
    const nb = nextBall(s);
    const ballBtn = nb
      ? h(
          'button',
          {
            class: 'btn primary',
            disabled: !nb.unlocked || s.coins < nb.cost,
            onclick: () => {
              const r = this.ctl.command({ type: 'upgradeBall' });
              this.act(r, r.ok ? `${BALL_LABEL[nb.ball]}로 바꿨어요` : undefined);
            },
          },
          `${nb.unlocked ? '' : '🔒 '}${fmt(nb.cost)}`,
        )
      : h('span', { class: 'tag' }, '최고 등급');
    wrap.append(
      h(
        'div',
        { class: 'toggle' },
        h(
          'div',
          {},
          `볼 · 지금 ${BALL_LABEL[s.ball]}`,
          h(
            'small',
            {},
            nb
              ? `${BALL_LABEL[nb.ball]}: 포획률 ×${nb.ball === 'great' ? '1.5' : '2'} · ${nb.unlocked ? '구매 가능' : `보스 ${nb.ball === 'great' ? 1 : 2}을 포획하면 열려요`}`
              : '더 좋은 볼은 없어요',
          ),
        ),
        ballBtn,
      ),
    );
    const sw = (on: boolean, disabled: boolean, label: string, onclick: () => void) =>
      h('button', { class: 'sw', role: 'switch', 'aria-checked': String(on), 'aria-label': label, disabled, onclick });
    wrap.append(
      h(
        'div',
        { class: 'toggle' },
        h('div', {}, '단계 반복', h('small', {}, '10마리를 잡아도 이 단계에 머물러요')),
        sw(s.repeatStage, false, '단계 반복', () => {
          const r = this.ctl.command({ type: 'toggleRepeat' });
          this.act(r, this.ctl.world.save.repeatStage ? '이 단계에 머물러요' : '단계 반복을 껐어요');
        }),
      ),
      h(
        'div',
        { class: 'toggle' },
        h('div', {}, '기술 자동 사용', h('small', {}, s.bosses.b1.caught ? '기술을 PP가 있을 때 알아서 써요' : '🔒 보스 1을 포획하면 열려요')),
        sw(s.autoSkill, !s.bosses.b1.caught, '기술 자동 사용', () => this.act(this.ctl.command({ type: 'toggleAutoSkill' }))),
      ),
    );
    return wrap;
  }
}
