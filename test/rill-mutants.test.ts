import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

test("Rill mutation replay rejects successful CLI stderr instead of silently surviving", () => {
  const root = join(__dirname, "..", "..");
  const source = `
import ast, importlib.util, json, pathlib, subprocess, sys, tempfile
from unittest.mock import patch
spec = importlib.util.spec_from_file_location("rill_mutants", ${JSON.stringify(join(root, "scripts", "rill-mutants.py"))})
m = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = m
spec.loader.exec_module(m)
payload = json.dumps({"results": [], "modules": []})
warning = "Warning message:\\nNAs introduced by coercion \\n"
with tempfile.TemporaryDirectory() as tmp:
    directory = pathlib.Path(tmp)
    def replay(stderr="", status=0, stdout=payload):
        proc = subprocess.CompletedProcess([], status, stdout, stderr)
        with patch.object(m.subprocess, "run", return_value=proc):
            return m.replay(directory, [], 1)
    assert replay() == {"results": [], "modules": []}
    for stderr in (warning, warning + warning, "\\n"):
        result = replay(stderr)
        assert "unexpected CLI stderr:" in result["error"]
    for status, stdout in ((1, payload), (0, "not JSON")):
        try:
            replay(status=status, stdout=stdout)
        except RuntimeError:
            pass
        else:
            raise AssertionError("malformed/failed CLI replay must fail")
    proc = subprocess.CompletedProcess([], 0, payload, warning + warning)
    with patch.object(m.subprocess, "run", return_value=proc):
        try:
            m.baseline(directory, [[], [], [], []], 1)
        except RuntimeError as exc:
            assert "unexpected CLI stderr:" in str(exc)
        else:
            raise AssertionError("baseline accepted host stderr")
        source = b"x = 0\\n"
        target = directory / "probe.py"
        target.write_bytes(source)
        node = ast.parse(source).body[0].value
        mutant = m.Mutant("probe.py", "constant", node, ast.Constant(1))
        outcome, detail = m.run_mutant(mutant, source, target, directory,
                                      [("test.R#warning", "1", {}, None)], 1, {"test.R#warning": {}})
        assert outcome == "KILLED", (outcome, detail)
        assert "unexpected CLI stderr:" in detail
        assert target.read_bytes() == source
print("clean replay, warning controls, baseline rejection, mutant kill and restoration pass")
`;
  const result = spawnSync("python3", ["-c", source], { encoding: "utf8", timeout: 30000 });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});
