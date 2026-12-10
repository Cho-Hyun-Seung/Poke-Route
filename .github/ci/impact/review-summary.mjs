const headings = { approve: '승인', reject: '수정 필요', hold: '병합 보류' };

function plain(value) {
  return String(value).replace(/\s+/g, ' ').trim()
    .replace(/[&<>\\|[\]()*_!~`@#$]/g, char => `&#${char.codePointAt(0)};`);
}

function details(title, lines) {
  return ['', `<details><summary>${title}</summary>`, '', ...lines, '', '</details>'];
}

export function renderReview(decision, { repoUrl, prUrl, merge, scanUrl, runUrl, artifact, digest, packet }) {
  const state = Object.hasOwn(headings, decision.state) ? decision.state : 'hold';
  const reason = decision.reason.replace(/\s+/g, ' ').trim();
  const lines = [`## 서비스 영향 판정 · ${headings[state]}`, '',
    plain(reason.length > 280 ? reason.slice(0, 279) + '…' : reason)];

  if (state === 'reject') {
    lines.push('', decision.agent_request
      ? '**다음 할 일** — 아래 수정 요청문을 에이전트에 전달하고 수정한 코드로 다시 검사해 주세요.'
      : '**다음 할 일** — 근거 위치에서 확인된 문제를 수정하고 다시 검사해 주세요.');
  } else if (state === 'hold') {
    const next = decision.next_step || '최신 검사와 리뷰의 실행 기록을 확인해 주세요.';
    lines.push('', '**다음 할 일** — ' + plain(next));
  }

  if (state === 'reject' && decision.agent_request) {
    const request = ['~~~text', decision.agent_request, '~~~'];
    if (decision.request_truncated) request.push('', `[수정 요청문 전문 다운로드](${artifact || runUrl})`);
    lines.push(...details('수정 에이전트에게 보낼 요청', request));
  }
  if (state === 'hold' && digest && artifact) {
    lines.push(...details('Codex에 보낼 검토 요청문', [
      '연결된 GitHub 계정으로 아래 문장을 복사해 PR에 댓글로 남겨 주세요.', '', '~~~text',
      `@codex review 병합 커밋 ${merge}과 보고서 ${digest}의 보안 탐지를 기존 문제까지 검토해 주세요. 서비스 경로와 근거를 확인하고, 영향이 확인된 항목은 수정 에이전트에게 보낼 요청문을 작성해 주세요.`,
      '~~~'
    ]));
  }

  const evidence = [];
  if (reason.length > 280) evidence.push(plain(reason), '');
  if (decision.origin) evidence.push(plain(decision.origin), '');
  for (const ref of decision.evidence.slice(0, 12)) {
    const match = /^(.*):(\d+)$/.exec(ref);
    if (match) {
      const path = match[1].split('/').map(segment =>
        encodeURIComponent(segment).replace(/[()]/g, char => '%' + char.charCodeAt(0).toString(16))).join('/');
      evidence.push(`- [<code>${plain(ref)}</code>](${repoUrl}/blob/${merge}/${path}#L${match[2]})`);
    } else {
      evidence.push(`- <code>${plain(ref)}</code>`);
    }
  }
  if (decision.review_id) evidence.push('', `[Codex 원본 리뷰](${prUrl}#pullrequestreview-${decision.review_id})`);
  evidence.push('', `[검사 보고서와 SBOM](${scanUrl}) · [판정 실행 기록](${runUrl})`);
  if (digest && artifact) {
    evidence.push('', `[전체 탐지 목록과 검토 자료](${artifact}) · [검토 지침](${repoUrl}/blob/${merge}/.github/ci/impact/prompt.md)`,
      '', `검사한 병합 커밋 \`${merge}\` · 보고서 \`${digest}\``);
  }
  lines.push(...details('판정 근거와 검사 자료', evidence));
  if (packet) {
    // The inventory is bounded and normalized by review_index in review.py.
    const index = Buffer.from(packet, 'base64').toString('utf8');
    lines.push(...details('탐지 ID와 규칙', ['~~~text', index, '~~~']));
  }
  return lines.join('\n');
}
