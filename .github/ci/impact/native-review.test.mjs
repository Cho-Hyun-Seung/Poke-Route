import assert from 'node:assert/strict';
import test from 'node:test';
import read from './native-review.mjs';

test('공식 봇의 현재 커밋 리뷰 및 같은 리뷰의 인라인 의견만 사용한다', async () => {
  const bot = { id: 199175422, type: 'Bot', login: 'chatgpt-codex-connector[bot]' };
  const review = { id: 2, user: bot, commit_id: 'head', body: '검토', state: 'COMMENTED' };
  const inline = { user: bot, commit_id: 'head', pull_request_review_id: 2, body: '근거' };
  const reviews = [review, { ...review, commit_id: 'old' }, { ...review, user: { ...bot, id: 1 } }];
  const comments = [inline, { ...inline, pull_request_review_id: 5 }, { ...inline, commit_id: 'old' },
    { ...inline, user: { ...bot, type: 'User' } }];
  const github = { rest: { pulls: { listReviews: reviews, listCommentsForReview: comments } },
    paginate: async rows => rows };
  const result = await read(github, {}, 'head');
  assert.deepEqual(result.bodies, ['검토', '근거']);
  assert.deepEqual(await read(github, {}, 'unreviewed'), {});
  reviews.push({ ...review, state: 'DISMISSED' });
  const dismissed = await read(github, {}, 'head');
  assert.deepEqual(dismissed.bodies, []);
  assert.notEqual(dismissed.version, result.version);
});
