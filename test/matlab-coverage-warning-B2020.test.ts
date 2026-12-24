import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Audit B2020 (MATLAB warning): warning(state, 'last') names the last warning
// displayed, warning('') resets lastwarn, and a warning structure's state is
// 'on' or 'off' only.

const run = (code: string, env: Record<string, string> = {}) => {
  const d = mkdtempSync(join(tmpdir(), "sb-cov-"));
  try {
    return execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--matlab", "-c", code],
      { cwd: d, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};
// (the CLI's notes of the figures it draws are not MATLAB's output)
const lines = (s: string) => s.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim() !== "" && !/^(Plot: |Saved |\(figures are removed )/.test(l.trim()));

test("warning('query'/'off', 'last'): the last displayed warning's identifier", () => {
  const out = lines(run([
    "warning('Audit:A', 'visible'); warning('off', 'Audit:B'); warning('Audit:B', 'hidden');",
    "s = warning('query', 'last'); fprintf('[%s][%s]\\n', s.identifier, s.state);",
    "warning('Audit:C', 'c shown'); p = warning('off', 'last'); fprintf('[%s][%s]\\n', p.identifier, p.state);",
    "s = warning('query', 'Audit:C'); fprintf('[%s]\\n', s.state);",
    "lastwarn('', ''); warning('Audit:C', 'c again'); [m, id] = lastwarn; fprintf('[%s][%s]\\n', m, id);",
    "s = warning('query', 'Audit:A'); fprintf('[%s]\\n', s.state);",
  ].join("\n")));
  assert.deepEqual(out.filter((l) => !l.startsWith("Warning:")), [
    "[Audit:A][on]", "[Audit:C][on]", "[off]", "[c again][Audit:C]", "[on]",
  ]);
});

test("warning('') and warning(\"\") reset lastwarn, displaying nothing", () => {
  const out = run([
    "lastwarn('seed', 'Audit:A'); warning(''); [m, id] = lastwarn; fprintf('[%s][%s] %d %d\\n', m, id, size(m));",
    "lastwarn('seed', 'Audit:A'); warning(\"\"); [m, id] = lastwarn; fprintf('[%s][%s]\\n', m, id);",
  ].join("\n"));
  assert.deepEqual(lines(out), ["[][] 0 0", "[][]"]);
});

test("warning(struct): a state other than 'on' or 'off' is refused, nothing set", () => {
  const out = lines(run([
    "try, warning(struct('identifier', {'Audit:B', 'Audit:A'}, 'state', {'off', 'query'})), disp('accepted'), catch e, disp('refused'), end",
    "s = warning('query', 'Audit:A'); t = warning('query', 'Audit:B'); fprintf('[%s][%s]\\n', s.state, t.state);",
    "warning(struct('identifier', 'Audit:A', 'state', 'OFF')); s = warning('query', 'Audit:A'); fprintf('[%s]\\n', s.state);",
  ].join("\n")));
  assert.deepEqual(out, ["refused", "[on][on]", "[off]"]);
});

test("warning 'last': a fresh session starts with none, as lastwarn does (Codex round 1 on #16547)", () => {
  const py = [
    "import _matlab_examples as e",
    "e.run(\"warning('Audit:A', 'issued');\")",
    "print(e.run(\"p = warning('off', 'last'); fprintf('[%s]\\\\n', p.identifier); s = warning('query', 'Audit:A'); fprintf('[%s]\\\\n', s.state);\"))",
  ].join("\n");
  const out = lines(execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", py], { encoding: "utf8" }));
  assert.deepEqual(out, ["[]", "[on]"]);
});
