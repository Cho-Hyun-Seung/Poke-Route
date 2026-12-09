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
        for result in run.get("results", []):
            findings.append(result)

print(f"## {os.environ['REPORT_NAME']} 검사 결과\n")
print(f"탐지 {len(findings)}건 · [전체 보고서 다운로드]({os.environ['ARTIFACT_URL']})\n")
counts = Counter(result.get("level", "warning") for result in findings)
levels = ("error", "warning", "note", "none")
if findings:
    print(" / ".join(f"{level} {counts[level]}건" for level in levels if counts[level]))
    print("\n상위 20건까지 표시합니다.\n<pre>")
    for result in sorted(findings, key=lambda item: levels.index(item.get("level", "warning")))[:20]:
        locations = result.get("locations") or [{}]
        location = locations[0].get("physicalLocation", {})
        uri = location.get("artifactLocation", {}).get("uri", "")
        line = location.get("region", {}).get("startLine")
        position = f"{uri}:{line}" if line else uri
        message = " ".join(result["message"].get("text", "").split())[:400]
        print(escape(f"{result.get('ruleId', '')}  {position}  {message}"))
    print("</pre>")
