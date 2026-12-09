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
    for record in json.loads((HERE / "confirmed.json").read_text()):
        unchanged = subprocess.run(["git", "-C", repo, "diff", "--quiet", record["reviewed_commit"],
                                    "HEAD", "--", *record["runtime_paths"]]).returncode == 0
        matches = [key for key, item in items.items() if all(
            item[k] == record[k] for k in ("category", "rule", "file"))]
        if unchanged and matches:
            return dict(ids=matches, impact="affected", reason=record["reason"], evidence=record["evidence"])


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
    unknown = False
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
        unknown |= impact == "unknown"
        seen.update(keys)
    if not trusted or seen != items.keys() or unknown:
        return "hold", "일부 서비스 경로의 영향 또는 분석 정책의 무결성을 확인해야 합니다.", []
    return "approve", f"{len(items)}개 SAST/SCA 탐지의 서비스 영향 검토를 완료했습니다.", []


def native_assessment(review, context):
    if review.get("state") not in ("APPROVED", "COMMENTED", "CHANGES_REQUESTED"):
        return None
    # Accept a single designated block from this review or its own inline notes.
    blocks = [block for body in review["bodies"] for block in
              re.findall(r"^```service-impact[ \t]*\r?\n(.*?)^```[ \t]*\r?$", body, re.MULTILINE | re.DOTALL)]
    if len(blocks) != 1:
        return None
    data = json.loads(blocks[0])
    if not isinstance(data, dict) or any(data.get(k) != v for k, v in context.items()):
        return None
    return data["assessments"]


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
    try:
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
        match = confirmed(repo, items)
        review = json.loads((root / "native-review.json").read_text())
        external = False
        native = None
        if match:
            assessments = [match]
            origin = "기검토 근거와 현재 서비스 코드 대조"
        else:
            supplied = json.loads(os.environ.get("EXTERNAL_ASSESSMENT") or "{}")
            external = bool(supplied) and all(supplied.get(k) == v for k, v in context.items())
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
        state, reason, evidence = decide(items, assessments, repo, trust == "trusted" or external)
        if state == "approve" and review.get("state") == "CHANGES_REQUESTED":
            state, reason = "hold", "현재 Codex 리뷰에서 변경을 요청했습니다. 검토 결과를 대조하세요."
        elif not match and not external and native is None:
            state = "hold"
            reason = "현재 병합 커밋과 보고서에 대응하는 전체 판정이 없습니다. GitHub Codex 리뷰의 근거를 확인하세요."
    except (ValueError, OSError, KeyError, TypeError, subprocess.CalledProcessError) as error:
        state, reason, evidence, origin = "hold", f"분석 자료 확인 필요 ({str(error)[:200]})", [], "분석 자료 확인"
    print(json.dumps(dict(state=state, reason=reason[:3000], evidence=evidence[:12], origin=origin,
                          review_id=review.get("id"), native_version=review.get("version")), ensure_ascii=False))


if __name__ == "__main__":
    main()
