import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { magmaToPython } from "../src/magma";

// The scope events of Magma functions (forward, define, read, assign,
// skipped or failed assignment, delete, local) in every order, against the
// outcome Magma 2.18 gives for each statement (test/magma-scope.json, made
// by scripts/magma-scope-table.py).  Each case runs three ways: all in one
// translation, each statement in its own (as notebook cells), and split in
// two; the outcomes must be Magma's every time.
const table = JSON.parse(readFileSync(join(__dirname, "..", "..", "test", "magma-scope.json"), "utf8"));
const cli = join(__dirname, "..", "src", "cli.js");

/** Runs the cases with each case's statements cut into translations by
 * `split`; the outcome of each statement, in order. */
function run(split: (n: number) => number[]): string[] {
  const translations: string[] = [];
  let k = 0;
  const cell = (stmts: string[], first: number) =>
    magmaToPython(stmts.map((s, j) => `print "@@${first + j}";\n${s}`).join("\n") + "\n", `<cell ${translations.length}>`, { recover: "session" });
  translations.push(magmaToPython(table.prelude.join("\n") + "\n", "<prelude>", { recover: "session" }));
  for (const c of table.cases) {
    const stmts: string[] = c.statements;
    let at = 0;
    for (const len of split(stmts.length)) {
      translations.push(cell(stmts.slice(at, at + len), k + at));
      at += len;
    }
    k += stmts.length;
  }
  const f = join(mkdtempSync(join(tmpdir(), "magma-scope-")), "cells.py");
  writeFileSync(f, translations.join("\n"));
  const r = spawnSync(process.execPath, [cli, f], { encoding: "utf8", maxBuffer: 1 << 26 });
  const cells = new Map<number, string[]>();
  let cur = -1;
  for (const line of r.stdout.split("\n")) {
    const m = /^@@(\d+)$/.exec(line.trim());
    if (m) cells.set((cur = Number(m[1])), []);
    else if (cur >= 0) cells.get(cur)!.push(line);
  }
  return Array.from({ length: k }, (_, j) => {
    const lines = cells.get(j);
    if (!lines) return "missing";
    const err = lines.find((l) => /error/i.test(l));
    return err !== undefined ? err.trim() : lines.filter((l) => l.trim()).join("\n");
  });
}

function check(name: string, split: (n: number) => number[]) {
  const got = run(split);
  const bad: string[] = [];
  let k = 0;
  for (const c of table.cases)
    c.statements.forEach((s: string) => {
      if (got[k] !== table.outcomes[k]) bad.push(`${name} ${c.name} ${JSON.stringify(s)}: Magma ${JSON.stringify(table.outcomes[k])}, Sagebrush ${JSON.stringify(got[k])}`);
      k++;
    });
  assert.deepEqual(bad.slice(0, 30), [], `${bad.length} differ`);
}

test("function scopes agree with Magma: each case in one translation", () => check("one", (n) => [n]));
test("function scopes agree with Magma: each statement its own translation (notebook cells)", () => check("each", (n) => Array(n).fill(1)));
test("function scopes agree with Magma: each case split in two translations", () =>
  check("halves", (n) => (n > 1 ? [Math.floor(n / 2), n - Math.floor(n / 2)] : [n])));

// (the oracle here is Magma 2.30-1, not the 2.18-5 of the table above and of magma-tests: 2.18-5 crashes on this input
// (an internal error at G := F), so it records no outcome. In 2.30-1 a name given a forward's value before its
// definition is that function once it is defined)
test("a forward's value, once the forward is defined, is the function: cmpeq and eq say so (Magma 2.30-1's outcome)", () => {
  const src = "forward F; G := F; function F() return 5; end function;\nprint G cmpeq F, G eq F, F eq G, G cmpne F;\nprint G();\n" +
    "forward A; B := A; print B cmpeq A;\n";
  const out = spawnSync(process.execPath, [cli, "--magma"], { input: src, encoding: "utf8" }).stdout;
  assert.equal(out, "true true true false\n5\ntrue\n");
});

// (a call's parameters are evaluated before its arguments, a bare name's read among them, which may fail: Magma 2.18-5
// prints 2, then the error; its call trace, which Sagebrush doesn't print, keeps this out of magma-tests)
test("a parameter is evaluated before an argument that reads an unassigned name", () => {
  const src = "function M(x) print x; return x; end function; function F(x : P := 0) return x; end function;\n" +
    "function G(b) if b then x := 8; end if; return F(x : P := M(2)); end function;\nprint G(false);\n";
  const out = spawnSync(process.execPath, [cli, "--magma"], { input: src, encoding: "utf8" }).stdout;
  assert.match(out, /^2\n[\s\S]*Runtime error: Variable 'x' has not been initialized\n/);
});
