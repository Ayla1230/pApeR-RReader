import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from easyread import config, usage


class CliUsageTest(unittest.TestCase):
    def test_cli_calls_are_recorded_and_all_three_listed(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(usage, "_ledger_path", lambda: Path(d) / "u.json"):
            usage.record_cli("claude", "claude-opus", {"input": 100, "output": 20})
            usage.record_cli("claude", "claude-opus", {"input": 50, "output": 5})
            s = usage.summary()
            ids = [p["id"] for p in s["providers"]]
            for want in ("claude-code", "codex", "antigravity"):
                self.assertIn(want, ids)
            cc = next(p for p in s["providers"] if p["id"] == "claude-code")
            self.assertTrue(cc["cli"])
            self.assertEqual(cc["models"][0]["calls"], 2)
            self.assertEqual(cc["models"][0]["input"], 150)
            self.assertIn("claude.ai", cc["usage_url"])


if __name__ == "__main__":
    unittest.main()
