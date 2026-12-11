"""Prepare service findings and independently aggregate the evidence for the merge decision."""
import hashlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path

TARGETS = ("codeql-javascript-typescript", "grype-npm", "grype-web", "grype-api")
HERE = Path(__file__).resolve().parent


def git(repo, *args):
    return subprocess.check_output(["git", "-C", repo, *args], text=True).strip()


def inventory(reports, merge):
    entries = {}
    for target in TARGETS:
        directory = reports / target
        stamp = json.loads((directory / "revision.json").read_text())
        if stamp["merge"] != merge:
            raise ValueError(f"{target} 보고서의 병합 커밋 불일치")
        if stamp["exit"] not in (("0", "2") if target.startswith("grype-") else ("0",)):
            raise ValueError(f"{target} 분석 실행 실패")
        if target.startswith("grype-"):
            if not json.loads((directory / "sbom.syft.json").read_text())["artifacts"]:
                raise ValueError(f"{target} SBOM 패키지 목록 누락")
        files = sorted(directory.glob("*.sarif"))
        if not files:
            raise ValueError(f"{target} SARIF 누락")
        for file in files:
            sarif = json.loads(file.read_text())
            if sarif.get("version") != "2.1.0" or not sarif["runs"]:
                raise ValueError(f"{target} SARIF 형식 오류")
            for run in sarif["runs"]:
                tool = run["tool"]["driver"]["name"].lower()
                if tool != ("grype" if target.startswith("grype-") else "codeql"):
                    raise ValueError(f"{target} SARIF 분석기 불일치")
                if stamp["exit"] == "2" and not run["results"]:
                    raise ValueError(f"{target} 실패를 설명하는 결과 누락")
                if any(i.get("executionSuccessful") is False for i in run.get("invocations", [])):
                    raise ValueError(f"{target} 분석기 실행 실패")
                for row in run["results"]:
                    location = (row.get("locations") or [{}])[0].get("physicalLocation", {})
                    path = location.get("artifactLocation", {}).get("uri", "")
                    line = location.get("region", {}).get("startLine", 1)
                    item = dict(category=target, rule=row["ruleId"], file=path, line=line,
                                message=row["message"]["text"], evidence=f"{target}/{file.name}")
                    key = hashlib.sha256(json.dumps(item, sort_keys=True).encode()).hexdigest()[:20]
                    entries[key] = dict(id=key, **item)
    return entries


def confirmed(repo, items):
    groups = []
    for record in json.loads((HERE / "confirmed.json").read_text()):
        unchanged = subprocess.run(["git", "-C", repo, "diff", "--quiet", record["reviewed_commit"],
                                    "HEAD", "--", *record["runtime_paths"]]).returncode == 0
        matches = [key for key, item in items.items() if all(
            item[k] == record[k] for k in ("category", "rule", "file"))]
        if unchanged and matches:
            groups.append(dict(ids=matches, impact="affected", reason=record["reason"], evidence=record["evidence"],
                               remediation=record.get("remediation")))
    return groups


def valid_ref(ref, repo, records):
    if not isinstance(ref, str):
        return False
    if ref in {row["evidence"] for row in records}:
        return True
    match = re.fullmatch(r"([^:\n]+):([1-9][0-9]{0,7})", ref)
    if not match or ".." in Path(match[1]).parts or Path(match[1]).is_absolute():
        return False
    # Read tracked blobs from Git, never a candidate symlink or a runner file.
    blob = subprocess.run(["git", "-C", repo, "show", f"HEAD:{match[1]}"], capture_output=True)
    return blob.returncode == 0 and 0 < int(match[2]) <= len(blob.stdout.splitlines())


def decide(items, assessments, repo, trusted):
    seen = set()
    unknown = 0
    if not isinstance(assessments, list):
        raise ValueError("판정 목록 형식 오류")
    for group in assessments:
        keys = group["ids"]
        if (not isinstance(keys, list) or not keys or not all(isinstance(key, str) for key in keys)
                or len(set(keys)) != len(keys) or not set(keys) <= items.keys() - seen):
            raise ValueError("판정 ID 누락, 중복 또는 불일치")
        reason, evidence = group["reason"], group["evidence"]
        if not isinstance(reason, str) or not reason.strip() or not isinstance(evidence, list):
            raise ValueError("판정 근거 형식 오류")
        records = [items[key] for key in keys]
        impact = group["impact"]
        if impact not in ("affected", "not_affected", "unknown"):
            raise ValueError("지원하지 않는 서비스 영향 판정")
        if impact != "unknown" and (not evidence or not all(valid_ref(r, repo, records) for r in evidence)):
            raise ValueError("확인할 수 있는 소스 또는 보고서 근거 누락")
        if impact != "unknown" and not any(re.fullmatch(r".+:[1-9][0-9]*", r) for r in evidence):
            raise ValueError("서비스 영향 경로를 확인할 소스 또는 배포 설정 위치 누락")
        if impact != "unknown":
            package_reports = {row["evidence"] for row in records if row.get("category", "").startswith("grype-")}
            if not package_reports.issubset(evidence):
                raise ValueError("패키지 영향 판정의 스캔 근거 누락")
        if impact == "affected":
            return "reject", reason, evidence
        if impact == "unknown":
            unknown += len(keys)
        seen.update(keys)
    remaining = len(items) - len(seen) + unknown
    if remaining:
        return "hold", f"보안 탐지 {len(items)}건 중 {remaining}건은 실제 서비스에 영향을 주는지 추가 확인이 필요합니다.", []
    if not trusted:
        return "hold", "모든 탐지의 검토를 마쳤습니다. 이 PR의 검사 정책은 관리자의 독립 검증이 필요합니다.", []
    reason = (f"보안 탐지 {len(items)}건을 모두 검토했고 서비스에 영향이 없음을 확인했습니다."
              if items else "코드와 의존성 검사에서 보안 경고가 발견되지 않았습니다.")
    return "approve", reason, []


def bound_report(data, context):
    return isinstance(data, dict) and all(data.get(key) == value for key, value in context.items())


def native_assessment(review, context):
    if review.get("state") not in ("APPROVED", "COMMENTED", "CHANGES_REQUESTED"):
        return None
    # Accept a single designated block from this review or its own inline notes.
    blocks = [block for body in review["bodies"] for block in
              re.findall(r"^```service-impact[ \t]*\r?\n(.*?)^```[ \t]*\r?$", body, re.MULTILINE | re.DOTALL)]
    if len(blocks) != 1:
        return None
    data = json.loads(blocks[0])
    if not bound_report(data, context):
        return None
    return data["assessments"]


def agent_request(items, assessments, repo, merge, pr_url):
    sections = []
    seen = set()
    for group in assessments:
        if not isinstance(group, dict) or group.get("impact") != "affected":
            continue
        # Early rejection stops at the first blocker. Check each further finding before handing it off.
        try:
            decide(items, [group], repo, False)
        except (ValueError, KeyError, TypeError):
            continue
        ids = [key for key in group["ids"] if key not in seen]
        if not ids:
            continue
        seen.update(ids)
        rules = ", ".join(dict.fromkeys(f'{items[key]["category"]} / {items[key]["rule"]}' for key in ids))
        advice = group.get("remediation")
        advice = advice if isinstance(advice, dict) else {}
        change = advice.get("change")
        verify = advice.get("verification")
        if not isinstance(change, str) or not change.strip():
            change = "표시된 근거 위치에서 확인된 원인을 수정해 해당 서비스 영향을 해소해 주세요."
        if not isinstance(verify, str) or not verify.strip():
            verify = "수정 대상 경로와 정상 경로의 회귀 테스트를 실행하고 해당 분석기를 다시 실행해 결과를 대조해 주세요."
        fields = [("탐지 ID", ", ".join(ids)), ("분석기와 규칙", rules), ("서비스 영향", group["reason"]),
                  ("근거 위치", ", ".join(group["evidence"])), ("수정 목표", change), ("완료 기준", verify)]
        sections.append("\n".join(f"{label}  {' '.join(value.split())}" for label, value in fields))

    header = f"아래 코드 리뷰에서 서비스 영향이 확인된 항목을 수정해 주세요.\n검토한 병합 커밋  {merge}"
    if pr_url:
        header += f"\n대상 PR  {pr_url}"
    footer = "수정 후 각 탐지 ID에 대해 변경 파일, 실행한 검증 명령과 실제 결과, 남은 제약을 보고해 주세요."
    full = "\n\n".join([header, *sections, footer])
    included = []
    size = 0
    for section in sections:
        size += len(section.encode()) + 2
        if size > 10000:
            break
        included.append(section)
    omitted = len(sections) - len(included)
    if omitted:
        included.append(f"추가 수정 항목 {omitted}개 그룹은 첨부된 agent-request.txt에서 확인해 주세요.")
    return full, "\n\n".join([header, *included, footer])


def review_index(items):
    lines, size = [], 0
    for item in items.values():
        # Keep the PR review within GitHub's body limit, including HTML escaping.
        label = str(item["rule"])
        if item["category"] == "codeql-javascript-typescript":
            label += f'  {item["file"]}:{item["line"]}'
        label = re.sub(r"[^a-zA-Z0-9_./:+@ -]", "?", label)[:250]
        line = f'{item["id"]}  {item["category"]}  {label}'
        size += len(line) + 1
        if size > 33000:
            lines.append("이후 항목은 전체 탐지 목록에서 확인하세요.")
            break
        lines.append(line)
    return "\n".join(lines) or "탐지 0건"


def main():
    directory, candidate, merge, trust = sys.argv[1:]
    root, repo = Path(directory), Path(candidate)
    review = {}
    request = {}
    try:
        (root / "agent-request.txt").unlink(missing_ok=True)
        if git(repo, "rev-parse", "HEAD") != merge:
            raise ValueError("현재 병합 커밋과 검사 대상 불일치")
        items = inventory(root / "reports", merge)
        inventory_text = json.dumps(list(items.values()), ensure_ascii=False)
        (root / "inventory.json").write_text(inventory_text)
        (root / "review-index.txt").write_text(review_index(items))
        # The same source revision can have different scanner databases or image bytes.
        digest = hashlib.sha256()
        for target in TARGETS:
            for file in sorted((root / "reports" / target).iterdir()):
                digest.update(f"{target}/{file.name}\0".encode())
                digest.update(hashlib.sha256(file.read_bytes()).digest())
        context = {"merge": merge, "reports_sha256": digest.hexdigest()}
        (root / "review-context.json").write_text(json.dumps(context))
        matches = confirmed(repo, items)
        review = json.loads((root / "native-review.json").read_text())
        external = False
        native = None
        supplied = {}
        if matches:
            assessments = matches
            origin = "기검토 근거와 현재 서비스 코드 대조"
        else:
            supplied = json.loads(os.environ.get("EXTERNAL_ASSESSMENT") or "{}")
            external = bound_report(supplied, context)
            native = native_assessment(review, context)
            # An independently confirmed runtime impact takes precedence over a clearance.
            native_reject = external and native and decide(items, native, repo, False)[0] == "reject"
            if external and not native_reject:
                assessments = supplied["assessments"]
                origin = "병합 커밋과 보고서에 귀속된 외부 검토"
            else:
                assessments = native if native is not None else []
                origin = "GitHub Codex 리뷰" if native is not None else "분석 자료 확인"
        (root / "assessment.json").write_text(json.dumps({**context, "origin": origin, "assessments": assessments},
                                                          ensure_ascii=False))
        trusted = trust == "trusted" or external
        state, reason, evidence = decide(items, assessments, repo, trusted)
        next_step = "남은 경고가 가리키는 코드나 패키지가 실제 배포 경로에 있는지 확인해 주세요."
        if not trusted:
            next_step = "저장소 관리자가 검토 근거를 확인하고 독립 판정을 등록해 주세요."
        if state == "approve" and review.get("state") == "CHANGES_REQUESTED":
            state, reason = "hold", "현재 버전의 Codex 리뷰에 해결해야 할 변경 요청이 있습니다."
            next_step = "원본 리뷰의 변경 요청을 확인해 주세요."
        elif not matches and not external and native is None:
            state = "hold"
            reason = (f"이번 검사에서 발견한 보안 경고 {len(items)}건의 서비스 영향을 검토한 결과가 아직 없습니다."
                      if items else "보안 경고는 발견되지 않았고, 이번 검사에 대한 서비스 영향 판정을 기다리고 있습니다.")
            next_step = "아래 검토 요청문을 복사해 이 PR에 댓글로 남겨 주세요."
            if not trusted:
                next_step += " 승인하려면 저장소 관리자의 독립 검증도 필요합니다."
        if state == "reject":
            groups = list(assessments)
            if matches:
                # Incomplete supplemental reviews must not invalidate an independently confirmed blocker.
                try:
                    native = native_assessment(review, context)
                except (ValueError, KeyError, TypeError):
                    native = None
                try:
                    supplied = json.loads(os.environ.get("EXTERNAL_ASSESSMENT") or "{}")
                except ValueError:
                    supplied = {}
            external_groups = supplied.get("assessments") if bound_report(supplied, context) else None
            for extra in (native, external_groups):
                if extra is not assessments and isinstance(extra, list):
                    groups.extend(extra)
            full, preview = agent_request(items, groups, repo, merge, os.environ.get("PR_URL"))
            (root / "agent-request.txt").write_text(full + "\n")
            request = dict(agent_request=preview, request_digest=hashlib.sha256(full.encode()).hexdigest(),
                           request_truncated=full != preview)
    except (ValueError, OSError, KeyError, TypeError, subprocess.CalledProcessError) as error:
        state, reason, evidence, origin = "hold", f"판정에 필요한 자료를 확인하지 못했습니다 ({str(error)[:200]}).", [], "분석 자료 확인"
        next_step = "실행 기록에서 누락되거나 일치하지 않는 자료를 확인하고 검사를 다시 실행해 주세요."
    print(json.dumps(dict(state=state, reason=reason[:3000], evidence=evidence[:12], origin=origin,
                          next_step=next_step if state == "hold" else None, review_id=review.get("id"),
                          native_version=review.get("version"), **request), ensure_ascii=False))


if __name__ == "__main__":
    main()
