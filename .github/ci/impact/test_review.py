import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from review import TARGETS, agent_request, decide, inventory, native_assessment


class ImpactGateTest(unittest.TestCase):
    def setUp(self):
        self.repo = Path(__file__).resolve().parents[3]
        self.items = {"a": {"category": "grype-api", "evidence": "grype-api/grype.sarif"},
                      "b": {"evidence": "codeql-javascript-typescript/javascript.sarif"}}
        self.note = {"ids": ["a", "b"], "impact": "not_affected", "reason": "테스트용 근거",
                     "evidence": ["Dockerfile:1", "grype-api/grype.sarif"]}

    def test_service_impact_and_coverage(self):
        cases = [
            ([self.note], True, "approve"),
            ([self.note], False, "hold"),
            ([dict(self.note, ids=["a"])], True, "hold"),
            ([dict(self.note, impact="unknown")], True, "hold"),
            ([dict(self.note, ids=["b"], impact="affected", evidence=["Dockerfile:1"])], True, "reject"),
        ]
        for assessments, trusted, expected in cases:
            with self.subTest(expected=expected):
                self.assertEqual(decide(self.items, assessments, self.repo, trusted)[0], expected)

    def test_native_review_requires_one_block_for_the_same_merge_and_reports(self):
        context = {"merge": "merge", "reports_sha256": "digest"}
        def block(**changes):
            data = {**context, "assessments": [self.note], **changes}
            return "```service-impact\n" + json.dumps(data) + "\n```"

        review = {"state": "COMMENTED", "bodies": ["검토 의견", block()]}
        self.assertEqual(native_assessment(review, context), [self.note])
        folded = "<details><summary>자동 판정 근거</summary>\n\n" + block() + "\n\n</details>"
        self.assertEqual(native_assessment(dict(review, bodies=[folded]), context), [self.note])
        for bodies in (["👍"], ["문제 없음"], [block(merge="old")],
                       [block(reports_sha256="other")], [block(), block()]):
            self.assertIsNone(native_assessment(dict(review, bodies=bodies), context))
        self.assertIsNone(native_assessment(dict(review, state="DISMISSED"), context))

    def test_invalid_evidence(self):
        with self.assertRaises(ValueError):
            decide({}, {}, self.repo, True)
        for change in ({"ids": ["missing"]}, {"ids": ["a", "a"]}, {"evidence": ["Dockerfile:99999"]},
                       {"evidence": ["grype-api/grype.sarif"]}, {"evidence": ["Dockerfile:1"]}, {"reason": ""}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                decide(self.items, [dict(self.note, **change)], self.repo, True)

    def test_agent_request_includes_only_verified_blockers_and_deduplicates_ids(self):
        items = {key: dict(category="codeql-javascript-typescript", rule=key, evidence="scan.sarif")
                 for key in ["first", "second", "cleared", "unknown", "invalid"]}
        group = dict(ids=["first"], impact="affected", reason="확인된 영향", evidence=["Dockerfile:1"],
                     remediation=dict(change="입력 경계를 수정해 주세요.", verification="정상 입력은 통과해야 합니다."))
        groups = [group, group, dict(group, ids=["second"], remediation=None),
                  dict(group, ids=["cleared"], impact="not_affected"), dict(group, ids=["unknown"], impact="unknown"),
                  dict(group, ids=["invalid"], evidence=["absent:1"])]
        full, preview = agent_request(items, groups, self.repo, "merge-sha", "https://example.org/pull/11")
        self.assertEqual(full, preview)
        self.assertEqual(full.count("탐지 ID  first"), 1)
        for value in ("second", "merge-sha", "https://example.org/pull/11", "Dockerfile:1", group["reason"],
                      group["remediation"]["change"], group["remediation"]["verification"], "회귀 테스트"):
            self.assertIn(value, full)
        for key in ("cleared", "unknown", "invalid"):
            self.assertNotIn(key, full)
        full, preview = agent_request(items, [group, dict(group, ids=["second"], reason="가"*5000)],
                                     self.repo, "merge-sha", None)
        self.assertIn("first", preview)
        self.assertNotIn("second", preview)
        self.assertIn("agent-request.txt", preview)
        self.assertIn("second", full)

    def test_plan_review_drives_service_gate_with_real_report_digest(self):
        policy = Path(__file__).with_name("review.py")
        merge = subprocess.check_output(["git", "-C", self.repo, "rev-parse", "HEAD"], text=True).strip()
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            for category in TARGETS:
                folder = root / "reports" / category
                folder.mkdir(parents=True)
                (folder / "revision.json").write_text(json.dumps({"merge": merge, "exit": "0"}))
                (folder / "sbom.syft.json").write_text('{"artifacts":[{"name":"fixture"}]}')
                sast = category == TARGETS[0]
                run = {"tool": {"driver": {"name": "CodeQL" if sast else "Grype"}},
                       "results": [{"ruleId": "fixture", "message": {"text": "fixture"}}] if sast else []}
                (folder / "scan.sarif").write_text(json.dumps({"version": "2.1.0", "runs": [run]}))

            def gate(review, trust="trusted"):
                (root / "native-review.json").write_text(json.dumps(review))
                output = subprocess.check_output([sys.executable, policy, root, self.repo, merge, trust],
                                                 env={**os.environ, "EXTERNAL_ASSESSMENT": ""})
                return json.loads(output)["state"]

            self.assertEqual(gate({}), "hold")
            context = json.loads((root / "review-context.json").read_text())
            key = json.loads((root / "inventory.json").read_text())[0]["id"]
            group = dict(self.note, ids=[key], evidence=["Dockerfile:1"])

            def result(impact, **changes):
                data = {**context, "assessments": [dict(group, impact=impact)], **changes}
                return {"state": "COMMENTED", "bodies": ["```service-impact\n" + json.dumps(data) + "\n```"]}

            self.assertEqual(gate(result("not_affected")), "approve")
            self.assertEqual(gate(result("affected")), "reject")
            request_file = root / "agent-request.txt"
            self.assertIn(key, request_file.read_text())
            self.assertIn(merge, request_file.read_text())
            self.assertEqual(gate(result("unknown")), "hold")
            self.assertFalse(request_file.exists())
            self.assertEqual(gate(result("not_affected", reports_sha256="old")), "hold")
            self.assertEqual(gate(result("not_affected"), "unverified"), "hold")
            self.assertEqual(gate(dict(result("not_affected"), state="CHANGES_REQUESTED")), "hold")

    def test_empty_reports_require_success_and_exact_revision(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            for target in TARGETS:
                directory = root / target
                directory.mkdir()
                (directory / "revision.json").write_text(json.dumps({"merge": "merge", "exit": "0"}))
                (directory / "sbom.syft.json").write_text(json.dumps({"artifacts": [{"name": "package"}]}))
                run = {"tool": {"driver": {"name": "grype" if target.startswith("grype-") else "CodeQL"}}, "results": []}
                (directory / "report.sarif").write_text(json.dumps({"version": "2.1.0", "runs": [run]}))
            self.assertEqual(inventory(root, "merge"), {})
            with self.assertRaises(ValueError):
                inventory(root, "old")
            stamp = root / "grype-api" / "revision.json"
            for status in ("1", "2"):
                stamp.write_text(json.dumps({"merge": "merge", "exit": status}))
                with self.assertRaises(ValueError):
                    inventory(root, "merge")
            stamp.unlink()
            with self.assertRaises(FileNotFoundError):
                inventory(root, "merge")


if __name__ == "__main__":
    unittest.main()
