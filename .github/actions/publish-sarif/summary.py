import json
import os
from html import escape
from pathlib import Path

directory = Path(os.environ["RUNNER_TEMP"]) / "reports"
files = sorted(directory.glob("*.sarif"))
if not files:
    raise SystemExit("SARIF 보고서를 생성하지 못했습니다.")

findings = []
for path in files:
    for run in json.loads(path.read_text())["runs"]:
        components = [run["tool"]["driver"], *run["tool"].get("extensions", [])]
        defaults = {
            rule["id"]: rule.get("defaultConfiguration", {}).get("level", "warning")
            for component in components
            for rule in component.get("rules", [])
        }
        for result in run.get("results", []):
            level = result.get("level", defaults.get(result.get("ruleId"), "warning"))
            findings.append((level, result))

report_name = os.environ["REPORT_NAME"]
artifact_url = os.environ["ARTIFACT_URL"]
levels = ("error", "warning", "note", "none")
titles = {
    "eslint": ("코드 린트", "린트 위반"),
    "codeql-javascript-typescript": ("코드 보안", "보안 경고"),
    "grype-npm": ("npm 의존성", "취약점 탐지"),
    "grype-web": ("웹 이미지", "취약점 탐지"),
    "grype-api": ("API 이미지", "취약점 탐지"),
}
title, kind = titles.get(report_name, (report_name, "탐지"))
total = f"{kind} {len(findings)}건"
print(f"::notice title={report_name}::{total}")

summary = [f"## {title}", "", f"**{total}**" if findings else "검사에서 발견된 항목이 없습니다."]
if findings:
    summary.extend(["", f"<details><summary>탐지 내용 {min(20, len(findings))}건 보기</summary>", "",
                    "<table><tr><th>규칙</th><th>위치</th><th>검사 메시지</th></tr>"])
    for _, result in sorted(findings, key=lambda item: levels.index(item[0]))[:20]:
        locations = result.get("locations") or [{}]
        location = locations[0].get("physicalLocation", {})
        uri = location.get("artifactLocation", {}).get("uri", "")
        line = location.get("region", {}).get("startLine")
        position = f"{uri}:{line}" if uri and line else uri or "위치 미제공"
        message = " ".join(result["message"].get("text", "").split())[:400]
        fields = (result.get("ruleId") or "규칙 미제공", position, message)
        summary.append("<tr>" + "".join(f"<td>{escape(value)}</td>" for value in fields) + "</tr>")
    summary.extend(["</table>", "", "</details>"])
summary.extend(["", f"[전체 검사 보고서 다운로드]({artifact_url})"])
with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as output:
    print("\n".join(summary), file=output)
