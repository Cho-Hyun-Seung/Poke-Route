"""Render the five analysis artifacts as one bounded GitHub PR comment."""
import json
import re
import sys
from collections import Counter, defaultdict
from html import escape
from pathlib import Path
from textwrap import shorten
from urllib.parse import quote

directory, repo_url, revision, run_url = sys.argv[1:]
SEVERITIES = ("critical", "high", "medium", "low", "negligible", "unknown")


def cell(value):
    text = escape(" ".join(str(value).split())[:500])
    return text.translate({ord(c): f"&#{ord(c)};" for c in r"\|[]()!*_`~@#"})


def code(value):
    return f"<code>{cell(value)}</code>"


def advisory(identifier):
    if re.fullmatch(r"CVE-\d{4}-\d{4,}", identifier):
        return f"[{identifier}](https://www.cve.org/CVERecord?id={identifier})"
    if re.fullmatch(r"GHSA-[a-z0-9-]+", identifier):
        return f"[{identifier}](https://github.com/advisories/{identifier})"
    return code(identifier)


def source_row(result):
    locations = result.get("locations") or [{}]
    location = locations[0].get("physicalLocation", {})
    uri = location.get("artifactLocation", {}).get("uri", "")
    line = location.get("region", {}).get("startLine")
    source = "위치 미제공"
    if uri:
        anchor = f"#L{line}" if isinstance(line, int) else ""
        label = f"{uri}:{line}" if anchor else uri
        source = f"[{code(label)}]({repo_url}/blob/{revision}/{quote(uri, safe='/')}{anchor})"
    message = re.sub(r"\[([^\]]+)\]\(\d+\)", r"\1", result["message"].get("text", ""))
    # CodeQL can describe multiple related locations using the same sentence.
    message = " ".join(dict.fromkeys(message.splitlines()))
    return f"| {code(result.get('ruleId', '진단'))} | {source} | {code(message[:350])} |"


def bounded_rows(rows, budget):
    selected = []
    for row in rows:
        size = len(row.encode()) + 1
        if size > budget:
            break
        selected.append(row)
        budget -= size
    if len(selected) < len(rows):
        selected.extend(["", f"나머지 {len(rows) - len(selected)}개 항목은 전체 보고서에서 확인할 수 있습니다."])
    return selected


def packages(findings, budget):
    groups = defaultdict(set)
    descriptions = {}
    counts = Counter()
    for result, rule in findings:
        help_text = rule.get("help", {}).get("text", "")
        fields = dict(line.split(": ", 1) for line in help_text.splitlines() if ": " in line)
        identifier = help_text.split("\n", 1)[0].removeprefix("Vulnerability ") or result["ruleId"]
        severity = fields.get("Severity", "unknown").lower()
        if severity not in SEVERITIES:
            severity = "unknown"
        # Grype's rule can cover multiple versions of the same package.
        version = re.search(r", version (\S+) was found", result["message"].get("text", ""))
        installed = version.group(1) if version else fields.get("Version", "버전 미제공")
        key = (SEVERITIES.index(severity), identifier, installed, fields.get("Fix Version") or "정보 없음")
        groups[key].add(fields.get("Package") or result["ruleId"])
        descriptions[key] = rule.get("fullDescription", {}).get("text", "")
        counts[severity] += 1

    header = ["| 심각도 | 취약점 | 패키지 | 설치 버전 | 수정 버전 |", "| --- | --- | --- | --- | --- |"]
    detail, preview = [], []
    for key in sorted(groups):
        rank, identifier, installed, fixed = key
        names = ", ".join(sorted(groups[key]))
        row = f"| {SEVERITIES[rank].title()} | {advisory(identifier)} | {code(names)} | {code(installed)} | {code(fixed)} |"
        if len(preview) < 3:
            description = shorten(descriptions[key], width=200, placeholder="…")
            preview.append(f"{row} {cell(description)} |")
        else:
            detail.append(row)
    lines = [", ".join(f"{s.title()} {counts[s]}건" for s in SEVERITIES if counts[s]), "",
             f"{header[0]} 공고 설명 |", f"{header[1]} --- |", *bounded_rows(preview, budget)]
    budget = max(0, budget - len("\n".join(lines).encode()))
    if detail:
        lines.extend(["", "그 밖의 취약점", "", *header, *bounded_rows(detail, budget)])
    return lines


targets = [("eslint", "코드 린트", 6000), ("codeql-javascript-typescript", "코드 보안", 7500),
           ("grype-npm", "npm 의존성", 7500), ("grype-web", "웹 이미지", 11000), ("grype-api", "API 이미지", 23000)]
detected, clean, missing, details = [], [], [], []
unused = 0
for category, title, budget in targets:
    budget += unused
    files = sorted((Path(directory) / category).glob("*.sarif"))
    if not files:
        missing.append(title)
        unused = budget
        continue
    findings = []
    for file in files:
        for run in json.loads(file.read_text())["runs"]:
            components = [run["tool"]["driver"], *run["tool"].get("extensions", [])]
            rules = {rule["id"]: rule for c in components for rule in c.get("rules", [])}
            findings.extend((r, rules.get(r.get("ruleId"), {})) for r in run.get("results", []))
    if not findings:
        clean.append(title)
        unused = budget
        continue

    detected.append(f"{title} {len(findings)}건")
    if category.startswith("grype-"):
        rows = packages(findings, budget)
        caption = f"{title} · 취약점과 수정 버전"
    else:
        rows = ["| 규칙 | 소스 위치 | 검사 메시지 |", "| --- | --- | --- |",
                *bounded_rows([source_row(r) for r, _ in findings], budget)]
        caption = f"{title} · 규칙과 코드 위치"
    details.extend(["", f"<details><summary>{caption} ({len(findings)}건)</summary>", "", *rows, "", "</details>"])
    unused = max(0, budget - len("\n".join(rows).encode()))

overview = ["## 린트 및 보안 검사 결과", ""]
if missing:
    overview.extend([f"**검사 미완료** — {', '.join(missing)} 보고서가 없습니다. [실행 기록]({run_url})에서 해당 검사를 확인해 주세요.", ""])
if detected:
    overview.extend([f"**검토할 항목** — {', '.join(detected)}", ""])
if clean:
    overview.extend([f"**탐지 없음** — {', '.join(clean)}", ""])
overview.append("병합 여부와 그 이유는 이 PR의 **서비스 영향 판정** 리뷰에서 확인하세요.")
print("\n".join([*overview, *details, "", f"[전체 검사 보고서와 SBOM]({run_url}) · 검사한 PR 버전 {code(revision[:7])}"]))
