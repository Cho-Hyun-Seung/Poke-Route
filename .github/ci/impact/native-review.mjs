// Read only GitHub-authored identity and revision metadata. PR bodies and
// ordinary issue comments cannot supply an assessment.
import { createHash } from 'node:crypto';

export default async function nativeReview(github, params, head) {
  const isCodex = user => user?.id === 199175422 && user.type === 'Bot' &&
    user.login === 'chatgpt-codex-connector[bot]';
  const reviews = await github.paginate(github.rest.pulls.listReviews, { ...params, per_page: 100 });
  const review = reviews.filter(r => r.commit_id === head && isCodex(r.user)).at(-1);
  if (!review) return {};
  const snapshot = { id: review.id, state: review.state, bodies: [] };
  if (['APPROVED', 'COMMENTED', 'CHANGES_REQUESTED'].includes(review.state)) {
    const comments = await github.paginate(github.rest.pulls.listCommentsForReview,
      { ...params, review_id: review.id, per_page: 100 });
    snapshot.bodies = [review.body ?? '', ...comments.filter(c => isCodex(c.user) &&
      c.commit_id === head && c.pull_request_review_id === review.id).map(c => c.body)];
  }
  snapshot.version = createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
  return snapshot;
}
