import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("Sage fuzz: 50 deterministic programs cover the registry", { timeout: 900_000 }, () => {
  function generate() {
    const p = spawnSync("python3", ["sage-fuzz/gen.py", "--test"], { encoding: "utf8" });
    assert.equal(p.status, 0, p.stderr);
    return p.stdout;
  }
  const data = generate();
  assert.equal(generate(), data);
  const { programs, drawn, ops } = JSON.parse(data);
  assert.equal(programs.length, 50);
  assert.deepEqual(ops.filter(op => !drawn.includes(op)), []);
  assert.ok(drawn.some(op => op.startsWith("fixture.")));
  const dir = mkdtempSync(join(tmpdir(), "sage-fuzz-"));
  try {
    const file = join(dir, "case.sage");
    for (const code of programs) {
      writeFileSync(file, code);
      const r = spawnSync(process.execPath, ["dist/src/cli.js", "--sage", file], { encoding: "utf8", timeout: 60_000 });
      assert.equal(r.status, 0, code + r.stderr);
      const lines = r.stdout.trimEnd().split("\n");
      const count = code.match(/^v\d+ = show/gm).length;
      assert.ok(count >= 5 && count <= 20);
      assert.equal(lines.length, count, code + r.stdout);
      lines.forEach((line, i) => {
        assert.ok(line.startsWith(`v${i} | `), line);
        assert.match(line, /^v\d+ \| (?:ERR \w+|.* \| .+)$/);
        assert.doesNotMatch(line, /\| ERR (SyntaxError|NameError|RecursionError|IndexError|KeyError|AttributeError)$/);
      });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
