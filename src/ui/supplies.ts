import type { Controller } from '../app/controller';
import { BALANCE as B } from '../config/balance';
import { lureTypesAt } from '../core/environment';
import { currentLocation } from '../core/journey';
import { ENCOUNTER_ITEMS, INCENSE_IDS, INCENSE_USE_QUANTITIES, type BallKind, type Command, type CommandResult, type EncounterItem, type IncenseId, type TypeName } from '../core/types';
import { fmt, h, hm, mmss } from './dom';
import { BALL_LABEL, typeNames } from './labels';
import { typeIcons } from './typeIcons';

const balls = ['great', 'ultra'] as const;
const minutes = B.INCENSE_DURATION_MS / 60_000;
const names: Record<EncounterItem, string> = { rare_incense: '희귀 향로', shiny_incense: '이로치 향로', type_lure: '타입 미끼' };
const effects: Record<EncounterItem, string> = {
  rare_incense: `${minutes}분간 희귀종 출현 가중치 ×${B.RARE_WEIGHT_MULT}`,
  shiny_incense: `${minutes}분간 이로치 조우 확률 ×${B.SHINY_CHANCE_MULT}`,
  type_lure: `야생 ${B.LURE_ENCOUNTERS}회 동안 선택한 타입의 출현 가중치 ×${B.LURE_WEIGHT_MULT}`,
};

// 도트 아이콘은 PokeAPI/sprites의 아이템 이미지를 로컬에 보관한다.
function icon(id: BallKind | EncounterItem): HTMLImageElement {
  return h('img', { class: 'pix supply-icon', src: `/supplies/${id}.png`, width: 30, height: 30, alt: '' });
}

function row(id: BallKind | EncounterItem, name: string, detail: string, action: HTMLElement, status?: string | HTMLElement): HTMLElement {
  return h('div', { class: 'supply-row' }, icon(id),
    h('div', { class: 'supply-info' }, h('b', {}, name), h('small', {}, detail),
      typeof status === 'string' ? h('small', { class: 'supply-status' }, status) : status), action);
}

export class Supplies {
  private ballQuantity: 1 | 10 = 1;
  private lureChoice?: TypeName;

  constructor(
    private ctl: Controller,
    private act: (result: CommandResult, message: string) => void,
    private render: () => void,
  ) {}

  shopPrices(): boolean[] {
    const coins = this.ctl.world.save.coins;
    return [...balls.map((ball) => coins >= B.BALL_COST[ball] * this.ballQuantity),
      ...ENCOUNTER_ITEMS.map((item) => coins >= B.ENCOUNTER_COST[item])];
  }

  private buy(id: string, label: string, cost: number, command: Command, locked = false): HTMLButtonElement {
    return h('button', {
      class: 'btn primary', disabled: locked || this.ctl.world.save.coins < cost,
      'aria-label': `${label} 구매 · ${fmt(cost)}코인`, 'data-supply-control': `buy-${id}`,
      onclick: async () => this.act(await this.ctl.execute(command), `${label} 구매 · −${fmt(cost)}코인`),
    }, `${fmt(cost)}코인`);
  }

  shop(registerUpdate: (update: () => void) => void, openBag: () => void): HTMLElement {
    const s = this.ctl.world.save;
    const wrap = h('div', { class: 'supply-list' });
    const balance = h('div', { class: 'shop-balance' });
    const updateBalance = () => {
      const label = `보유 ${fmt(this.ctl.world.save.coins)}코인`;
      if (balance.textContent !== label) balance.textContent = label;
    };
    updateBalance();
    registerUpdate(updateBalance);
    const quantity = h('select', { class: 'btn', 'aria-label': '볼 구매 수량', 'data-supply-control': 'quantity',
      onchange: () => { this.ballQuantity = quantity.value === '10' ? 10 : 1; this.render(); } },
    ...([1, 10] as const).map((n) => h('option', { value: n, selected: n === this.ballQuantity }, `${n}개씩`)));
    const ballShop = h('section', { class: 'supply-section' },
      h('div', { class: 'supply-heading' }, h('h4', {}, '몬스터볼'), quantity),
      h('p', {}, '구매한 볼은 가방에서 선택하세요.'));
    for (const ball of balls) {
      const cost = B.BALL_COST[ball] * this.ballQuantity;
      const stock = `보유 ${fmt(s.ballStock[ball])}개`;
      ballShop.append(row(ball, BALL_LABEL[ball], `포획률 ×${B.BALL_MULT[ball]} · ${stock}`,
        this.buy(ball, `${BALL_LABEL[ball]} ${this.ballQuantity}개`, cost, { type: 'buyBall', ball, quantity: this.ballQuantity })));
    }
    const encounterShop = h('section', { class: 'supply-section' }, h('h4', {}, '조우 도구'));
    for (const item of ENCOUNTER_ITEMS) {
      const cost = B.ENCOUNTER_COST[item];
      const locked = item === 'type_lure' && !s.bosses.b2.caught;
      const status = locked ? '두 번째 보스를 포획하면 열려요' : undefined;
      encounterShop.append(row(item, `${names[item]} · 보유 ${fmt(s.items[item] ?? 0)}개`, effects[item],
        this.buy(item, names[item], cost, { type: 'buyEncounterItem', item }, locked), status));
    }
    wrap.append(balance, ballShop, encounterShop, h('button', { class: 'btn supply-link', onclick: openBag }, '가방 열기'));
    return wrap;
  }

  bag(registerUpdate: (update: () => void) => void, openShop: () => void): HTMLElement {
    const w = this.ctl.world;
    const s = w.save;
    const select = h('select', { class: 'btn', 'aria-label': '자동 포획에 사용할 볼', 'data-supply-control': 'select-ball',
      onchange: async () => {
        const ball = select.value as BallKind;
        this.act(await this.ctl.execute({ type: 'selectBall', ball }), `다음 포획부터 ${BALL_LABEL[ball]}을 사용해요`);
      } }, ...(['poke', ...balls] as const).map((ball) => h('option', {
        value: ball, selected: s.ball === ball, disabled: ball !== 'poke' && !s.ballStock[ball],
      }, `${BALL_LABEL[ball]} · ${ball === 'poke' ? '무제한' : `${fmt(s.ballStock[ball])}개`}`)));
    const wrap = h('div', { class: 'supply-list' }, h('section', { class: 'supply-section' },
      h('div', { class: 'supply-heading' }, h('h4', {}, '자동 포획 볼'), h('button', { class: 'btn', onclick: openShop }, '상점 열기')),
      h('label', { class: 'supply-ball-select' }, icon(s.ball), select),
      h('p', {}, '던질 때마다 1개를 써요. 모두 쓰면 기본 볼로 돌아가요.')));
    const section = h('section', { class: 'supply-section' }, h('h4', {}, '조우 도구'));
    for (const item of INCENSE_IDS) {
      const count = s.items[item] ?? 0;
      const end = s.encounterBoosts?.[item] ?? 0;
      if (!count && end <= w.now) continue;
      const active = end > w.now;
      const clock = active ? this.clock(item, registerUpdate) : undefined;
      const actions = h('div', { class: 'incense-actions', role: 'group', 'aria-label': `${names[item]} 사용 수량` });
      for (const quantity of INCENSE_USE_QUANTITIES) {
        const duration = hm(B.INCENSE_DURATION_MS * quantity);
        const effect = active ? `${duration} 연장` : duration;
        actions.append(h('button', {
          class: 'btn', disabled: count < quantity,
          'aria-label': `${names[item]} ${quantity}개 사용 · ${effect}`,
          'data-supply-control': quantity === 1 ? `use-${item}` : `use-${item}-${quantity}`,
          onclick: async () => this.act(await this.ctl.execute({ type: 'useEncounterItem', item, quantity }),
            `${names[item]} ${quantity}개 사용 · ${duration} ${active ? '연장' : '시작'}`),
        }, `${quantity}개 사용`, h('small', {}, effect)));
      }
      section.append(row(item, `${names[item]} ×${fmt(count)}`, effects[item], actions, clock));
    }
    if (s.items.type_lure || s.lure) section.append(this.lure());
    if (section.childElementCount > 1) wrap.append(section);
    return wrap;
  }

  private clock(item: IncenseId, registerUpdate: (update: () => void) => void): HTMLElement {
    const clock = h('small', { class: 'supply-status' });
    const update = () => {
      const w = this.ctl.world;
      const remaining = (w.save.encounterBoosts?.[item] ?? 0) - w.now;
      const time = remaining >= 3_600_000 ? hm(Math.ceil(remaining / 60_000) * 60_000) : mmss(remaining);
      const text = `사용 중 · ${time} 남음`;
      if (clock.textContent !== text) clock.textContent = text;
    };
    update();
    registerUpdate(update);
    return clock;
  }

  private lure(): HTMLElement {
    const w = this.ctl.world;
    const s = w.save;
    const types = lureTypesAt(w.px, currentLocation(w));
    const shop = h('div', { class: 'lure-shop' }, h('div', { class: 'supply-row' }, icon('type_lure'),
      h('div', { class: 'supply-info' }, h('b', {}, `타입 미끼 ×${fmt(s.items.type_lure ?? 0)}`), h('small', {}, effects.type_lure))));
    if (s.lure) {
      const active = !this.ctl.isBoss && types.includes(s.lure.type);
      shop.append(h('div', { class: 'lure-status' }, typeIcons([s.lure.type]), `${s.lure.remaining}회 남음`,
        h('small', {}, active ? '사용 중' : '적용할 수 있는 사냥터에서 이어져요.')));
    } else if (!types.length) {
      shop.append(h('small', {}, '여러 타입을 만날 수 있는 사냥터에서 사용하세요.'));
    } else {
      if (this.lureChoice && !types.includes(this.lureChoice)) this.lureChoice = undefined;
      const use = h('button', { class: 'btn', disabled: !this.lureChoice, 'aria-label': '타입 미끼 사용', 'data-supply-control': 'use-type_lure',
        onclick: async () => {
          if (!this.lureChoice) return;
          const result = await this.ctl.execute({ type: 'useEncounterItem', item: 'type_lure', targetType: this.lureChoice });
          if (result.ok) this.lureChoice = undefined;
          this.act(result, '타입 미끼를 사용했어요');
        } }, '사용');
      const choices = h('div', { class: 'lure-choices', role: 'radiogroup', 'aria-label': '미끼로 유인할 타입' });
      for (const type of types) {
        const name = `${typeNames([type])} 타입`;
        choices.append(h('label', { title: name }, h('input', {
          type: 'radio', name: 'lure-type', 'aria-label': name, 'data-supply-control': `lure-${type}`, checked: this.lureChoice === type,
          onchange: () => { this.lureChoice = type; use.disabled = false; },
        }), typeIcons([type])));
      }
      shop.append(h('small', {}, '유인할 타입을 선택하세요.'), h('div', { class: 'lure-controls' }, choices, use));
    }
    return shop;
  }
}
