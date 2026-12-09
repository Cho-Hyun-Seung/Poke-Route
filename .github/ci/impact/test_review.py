import json
import tempfile
import unittest
from pathlib import Path

from review import TARGETS, decide, inventory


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

    def test_invalid_evidence(self):
        for change in ({"ids": ["missing"]}, {"ids": ["a", "a"]}, {"evidence": ["Dockerfile:99999"]},
                       {"evidence": ["grype-api/grype.sarif"]}, {"evidence": ["Dockerfile:1"]}, {"reason": ""}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                decide(self.items, [dict(self.note, **change)], self.repo, True)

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
