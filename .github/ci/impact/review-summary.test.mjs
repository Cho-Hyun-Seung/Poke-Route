import assert from 'node:assert/strict';
import test from 'node:test';
import { renderReview } from './review-summary.mjs';

const context = {
  repoUrl: 'https://example.com/repo', prUrl: 'https://example.com/repo/pull/1',
  merge: 'merge-sha', scanUrl: '/scan', runUrl: '/run', artifact: '/artifact', digest: 'report-hash',
  packet: Buffer.from('finding-id  rule').toString('base64')
};

test('보류는 이유와 할 일을 먼저 보여주고 검토 요청과 식별자는 접는다', () => {
  const body = renderReview({ state: 'hold', reason: '영향을 검토 중입니다.',
    next_step: '검토 요청을 보내 주세요.', evidence: [] }, context);
  const overview = body.split('<details>')[0];
  assert.match(overview, /병합 보류[\s\S]*영향을 검토 중입니다[\s\S]*검토 요청을 보내 주세요/);
  assert.doesNotMatch(overview, /merge-sha|report-hash|finding-id/);
  assert.match(body, /<details><summary>Codex에 보낼 검토 요청문<\/summary>[\s\S]*@codex review/);
  assert.ok(body.includes('finding-id  rule'));
});

test('변경 요청은 실제 서비스 영향과 복사할 수정 요청문을 보존한다', () => {
  const request = '탐지 ID  finding-id\n수정 목표  한도를 적용해 주세요.';
  const body = renderReview({ state: 'reject', reason: '인증 DB를 조회합니다. </details>',
    agent_request: request, request_truncated: true, evidence: ['src/app.ts:5'] }, context);
  assert.match(body.split('<details>')[0], /수정 필요[\s\S]*인증 DB를 조회합니다/);
  assert.doesNotMatch(body.split('<details>')[0], /<\/details>/);
  assert.ok(body.includes('~~~text\n' + request + '\n~~~'));
  assert.ok(body.includes('[수정 요청문 전문 다운로드](/artifact)'));
  assert.ok(body.includes('/blob/merge-sha/src/app.ts#L5'));
  assert.doesNotMatch(body, /@codex review/);
});

test('승인은 추가 작업을 요구하지 않고 자료가 없는 보류는 실행 확인으로 안내한다', () => {
  const approve = renderReview({ state: 'approve', reason: '서비스 영향 없음', evidence: [] }, context);
  assert.match(approve.split('<details>')[0], /승인[\s\S]*서비스 영향 없음/);
  assert.doesNotMatch(approve, /다음 할 일|@codex review/);
  const hold = renderReview({ state: 'hold', reason: '검사 자료 누락', evidence: [] },
    { ...context, digest: '', artifact: '', packet: '' });
  assert.match(hold.split('<details>')[0], /검사 자료 누락[\s\S]*실행 기록/);
  assert.doesNotMatch(hold, /@codex review|탐지 ID와 규칙/);
});
