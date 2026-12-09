import json
import os
from collections import Counter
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
counts = Counter(level for level, _ in findings)
breakdown = " / ".join(f"{level} {counts[level]}건" for level in levels if counts[level])
total = f"SARIF 전체 탐지 {len(findings)}건"
if breakdown:
    total += f" ({breakdown})"
# A check annotation also appears on the PR when results have no changed source line.
print(f"::notice title={report_name}::{total}")

summary = [f"## {report_name} 검사 결과", "", total, "", f"[전체 보고서 다운로드]({artifact_url})"]
if findings:
    summary.extend(["", "상위 20건까지 표시합니다.", "", "<pre>"])
    for _, result in sorted(findings, key=lambda item: levels.index(item[0]))[:20]:
        locations = result.get("locations") or [{}]
        location = locations[0].get("physicalLocation", {})
        uri = location.get("artifactLocation", {}).get("uri", "")
        line = location.get("region", {}).get("startLine")
        position = f"{uri}:{line}" if line else uri
        message = " ".join(result["message"].get("text", "").split())[:400]
        summary.append(escape(f"{result.get('ruleId', '')}  {position}  {message}"))
    summary.append("</pre>")
with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as output:
    print("\n".join(summary), file=output)
