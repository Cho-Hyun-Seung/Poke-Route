import { BALANCE } from '../config/balance';
import { researchXp } from '../core/research';
import { TYPE_NAMES, type ResearchResult, type ResearchState } from '../core/types';
import { fmt, h, mmss } from './dom';
import { stampName } from './labels';
import { typeIcons } from './typeIcons';

export function researchReward(result: ResearchResult): HTMLElement {
  if (result.kind === 'special') {
    return h('span', {}, '특별 관찰 완료 · ', typeIcons([result.targetType]),
      ` 능력치 +${BALANCE.RESEARCH_STAT_BONUS * 100}%`);
  }
  const line = h('span', {}, '조사 완료 · ', result.stampType ? typeIcons([result.stampType]) : null,
    ` ${stampName(result.stampType ?? 'common')} +1`);
  if (result.invitation) line.append(' · ', typeIcons([result.targetType]), ' 특별 관찰 의뢰 발견!');
  return line;
}

/** 복귀 정산은 한 번에 끝난 모든 파견을 같은 목록에서 집계한다. */
export function offlineResearchReward(results: ResearchResult[], board: ResearchState): HTMLElement {
  const regular = results.filter((r) => r.kind === 'regular');
  const xp = regular.reduce((sum, r) => sum + r.members.reduce((n, id) => n + researchXp(r, id), 0), 0);
  const line = h('div', { class: 'research-offline' }, h('b', {}, `의뢰 ${results.length}건 완료`),
    h('div', {}, `일반 ${regular.length}건 · 획득 경험치 ${fmt(xp)} · 획득 도장 ${regular.length}개`));
  for (const type of TYPE_NAMES) {
    const earned = regular.filter((r) => r.stampType === type);
    const invites = earned.filter((r) => r.invitation).length;
    const specials = results.filter((r) => r.targetType === type && r.kind === 'special').length;
    if (earned.length || specials) line.append(h('div', {}, typeIcons([type]),
      earned.length ? ` ${stampName(type)} +${fmt(earned.length)}` : '',
      invites ? ` 관찰권 ${invites}장 발견` : '', specials ? ` 특별 관찰 ${specials}건 · 능력치 +${specials * BALANCE.RESEARCH_STAT_BONUS * 100}%` : ''));
  }
  line.append(h('small', {}, board.active ? `진행 중 · ${mmss(board.active.startedAt + BALANCE.RESEARCH_DURATION_MS - board.clockMs)} 남음 · ` : '',
    `대기 ${board.offers.length}건 · 방치 상한 12시간`));
  return line;
}
