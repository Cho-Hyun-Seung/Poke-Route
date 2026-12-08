import type { Controller } from '../app/controller';
import { BALANCE as B } from '../config/balance';
import { observationPayment, stampCount } from '../core/researchStamps';
import { TYPE_NAMES, type Command, type TypeName } from '../core/types';
import { fmt, h } from './dom';
import { stampName, typeNames } from './labels';

type Preference = { specialType: TypeName | null; allowStampExchange: boolean };

export function createResearchPreferences(ctl: Controller) {
  let draft: Preference | null = null;

  function render(control: (command: Command) => void): HTMLDetailsElement {
    const save = ctl.world.save;
    const state = save.research!;
    const applied: Preference = {
      specialType: state.auto ? state.specialType : null,
      allowStampExchange: state.auto && state.allowStampExchange,
    };
    if (draft?.specialType === applied.specialType && draft.allowStampExchange === applied.allowStampExchange) draft = null;
    const selected = draft ?? applied;
    const scope = applied.specialType ? `${typeNames([applied.specialType])} 관찰 우선` : '일반 의뢰만';
    const exchangeStatus = applied.allowStampExchange ? ` · 도장 ${B.RESEARCH_EXCHANGE_COST}개 자동 사용` : '';
    const summary = h('summary', { tabindex: 0, 'data-research-key': 'preferences-summary' },
      h('b', {}, '자동 파견 설정'), h('small', {}, state.auto ? `${scope}${exchangeStatus}` : '특별 관찰 선택'));
    const select = h('select', { class: 'btn', disabled: ctl.catchingUp, 'data-research-key': 'preferences-type' },
      h('option', { value: '' }, '일반 의뢰만'),
      h('optgroup', { label: '특별 관찰 우선' }, ...TYPE_NAMES.map((type) =>
        h('option', { value: type }, `${typeNames([type])} 특별 관찰 우선`))));
    select.value = selected.specialType ?? '';
    const inventory = h('p', { class: 'research-preference-stock' });
    const exchange = h('input', { type: 'checkbox', disabled: ctl.catchingUp, 'data-research-key': 'preferences-exchange' });
    exchange.checked = selected.allowStampExchange;
    const consent = h('span');
    const special = h('div', { class: 'research-preference-special' }, inventory,
      h('label', { class: 'research-auto-exchange' }, exchange, consent));
    const cost = h('p', { class: 'research-preference-cost', 'aria-live': 'polite' });
    const apply = h('button', { type: 'button', class: 'btn primary', 'data-research-key': 'preferences-apply' },
      state.auto ? '설정 적용' : '이 설정으로 자동 파견 시작');
    const details = h('details', { class: 'research-preferences research-section' }, summary,
      h('label', { class: 'research-location' }, '우선할 의뢰', select), special, cost, apply);

    function updatePreview() {
      const { specialType: type, allowStampExchange } = draft ?? applied;
      const unchanged = type === applied.specialType && allowStampExchange === applied.allowStampExchange;
      apply.disabled = ctl.catchingUp || (state.auto && unchanged);
      special.hidden = !type;
      if (!type) {
        cost.textContent = '일반 의뢰는 무료예요.';
        return;
      }
      const name = typeNames([type]);
      const invitations = state.invitations[type] ?? 0;
      const held = stampCount(save.items, type);
      inventory.textContent = `보유 · ${name} 관찰권 ${fmt(invitations)}장 · ${stampName(type)} ${fmt(held)}개 · 공용 연구 도장 ${fmt(stampCount(save.items, 'common'))}개`;
      consent.textContent = `관찰권이 없으면 ${stampName(type)} ${B.RESEARCH_EXCHANGE_COST}개씩 자동 사용`;
      const payment = observationPayment(save.items, type, invitations, allowStampExchange);
      if (payment) {
        const ticket = payment.useInvitation ? `${name} 관찰권 1장과 ` : '';
        cost.textContent = `지금 특별 관찰을 시작하면 ${ticket}${stampName(payment.stamp)} ${payment.cost}개를 써요.`;
      } else if (invitations > 0) {
        cost.textContent = `관찰권과 함께 쓸 ${stampName(type)} 또는 공용 연구 도장 ${B.RESEARCH_STAMP_COST}개가 필요해요. 그동안 일반 의뢰를 찾아요.`;
      } else if (allowStampExchange) {
        cost.textContent = `확정 관찰까지 ${stampName(type)} ${fmt(B.RESEARCH_EXCHANGE_COST - held)}개가 더 필요해요. 그동안 일반 의뢰를 찾아요.`;
      } else {
        cost.textContent = `${name} 관찰권을 얻으면 1장과 같은 타입의 도장 ${B.RESEARCH_STAMP_COST}개를 써요. 같은 타입 도장이 부족하면 공용 도장을 써요. 그동안 일반 의뢰를 찾아요.`;
      }
    }
    select.addEventListener('change', () => {
      draft = { specialType: select.value ? select.value as TypeName : null, allowStampExchange: false };
      exchange.checked = false;
      updatePreview();
    });
    exchange.addEventListener('change', () => {
      draft = { specialType: select.value as TypeName, allowStampExchange: exchange.checked };
      updatePreview();
    });
    apply.addEventListener('click', () => {
      control({ type: 'setResearchAuto', enabled: true, ...(draft ?? applied) });
    });
    updatePreview();
    return details;
  }
  return { render, reset: () => { draft = null; } };
}
