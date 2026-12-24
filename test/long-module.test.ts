import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Long programs. A module's own code is one JavaScript function: with a constant for each call site, 125,000 of them
// were a stack frame of a megabyte, which V8 refuses to enter ("maximum recursion depth exceeded", at line 0).

const cli = join(__dirname, "..", "src", "cli.js");

function run(name: string, source: string, args: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "sb-long-"));
  writeFileSync(join(dir, name), source);
  return spawnSync(process.execPath, [cli, ...args, name], { cwd: dir, encoding: "utf8", timeout: 100_000, maxBuffer: 1 << 28 });
}

test("a module with 130,000 call sites in its own code runs, and its errors have their lines", () => {
  const line = `t += sum([${Array.from({ length: 100 }, (_, i) => `x.f(${i})`).join(", ")}])\n`;
  const r = run("long.py", `class X:\n    def f(self, v): return v\nx = X()\nt = 0\n${line.repeat(1300)}print(t)\nx.g()\n`);
  assert.equal(r.stdout, `${1300 * 4950}\n`, r.stderr.slice(0, 500));
  assert.match(r.stderr, /line 1306, in <module>[^]*AttributeError: 'X' object has no attribute 'g'/);
});

test("only the first 4096 call sites of a module's own code are JavaScript constants; a function's are as before", () => {
  const consts = (source: string) => {
    const r = run("m.py", source, ["--emit"]);
    assert.equal(r.status, 0, r.stderr);
    return [(r.stdout.match(/^const \$K\d+ = /gm) ?? []).length, (r.stdout.match(/\$KA\[\d+\] = /g) ?? []).length];
  };
  assert.deepEqual(consts("x.f()\n".repeat(4096)), [4096, 0]);
  assert.deepEqual(consts("x.f()\n".repeat(4100)), [4096, 4]);
  // (5000 in g, the last line's, and the def's own)
  assert.deepEqual(consts(`def g():\n${"    x.f()\n".repeat(5000)}x.f()\n`), [5002, 0]);
});

test("MATLAB: clear on every line of a long script", () => {
  // (each clear took time in the square of the names the script had made: more than 100 seconds for these 700 lines)
  const r = run("main.m", `${Array.from({ length: 700 }, (_, i) =>
    `clear s; s(3).a = ${i}; try, [s(1:2).a] = deal(5, 6); catch, disp('E'); end, if isstruct(s), t = 1; end, for k = 1:numel(s), t = t + s(k).a; end`).join("\n")}\nfprintf('%d %d\\n', t, exist('s'));\n`);
  assert.equal(r.stdout, `${1 + 5 + 6 + 699} 1\n`, r.stderr);
});
