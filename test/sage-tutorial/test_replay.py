"""Targeted Sage 10.10 transcript rows for the tutorial replay driver."""
import json
import unittest

from run import HERE, ROOT, replay


class ReplayTest(unittest.TestCase):
    command = ["node", str(ROOT / "build/cli/pyjs.cjs"), "--sage", "-q", "-i"]

    def tutorial_rows(self, section, first, last):
        cases = json.loads((HERE / "cases.json").read_text())[section][first - 1:last]
        references = json.loads((HERE / "reference-overrides.json").read_text())
        return {row["id"]: row for row in replay(section, cases, references, self.command, 15)}

    def replay_rows(self, rows):
        cases = [{"id": str(i), "input": src, "documented": expected, **options}
                 for i, (src, expected, options) in enumerate(rows)]
        results = list(replay("probe", cases, {}, self.command, 15))
        self.assertEqual([row["outcome"] for row in results], ["match"] * len(cases), results)

    def test_documented_eof_starts_a_fresh_session(self):
        rows = json.loads((HERE / "cases.json").read_text())["interactive_shell"]
        exit_row = next(row for row in rows if row["id"] == "interactive_shell:027")
        self.replay_rows([
            ("E = EllipticCurve('389a'); restart_witness = True", "", {}),
            (exit_row["input"], "", {"eof": exit_row.get("eof", False)}),
            ('load("setup")', "FileNotFoundError: [Errno 2] No such file or directory: 'setup.sobj'", {}),
            ('print("restart_witness" in globals())', "False", {}),
        ])

    def test_tutorial_indentation_error(self):
        row = self.tutorial_rows("tour_help", 32, 32)["tour_help:032"]
        self.assertEqual(row["outcome"], "match", row)

    def test_tutorial_singleton_intersection(self):
        rows = self.tutorial_rows("programming", 72, 83)
        for case in ("programming:078", "programming:083"):
            self.assertEqual(rows[case]["outcome"], "match", rows[case])

    def test_flushed_prompt_text_and_output_without_newline(self):
        self.replay_rows([
            ("import time; print('sage: ', end='', flush=True); time.sleep(float('0.25')); print('marker')",
             "sage: marker", {}),
            ("1+1", "2", {}),
            ("print('tail', end='')", "tail", {}),
            ("2+2", "4", {}),
        ])


if __name__ == "__main__":
    unittest.main()
