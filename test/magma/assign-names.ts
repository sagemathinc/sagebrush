// Magma rows: R<x, ...> := value (AssignNames and Name, #1708). magma-tests/test_stdin_assign_names pins the forms
// Sagebrush gives as Magma does; these rows pin what stays a refusal where Sagebrush can't name the value.
import { test, assert, WALL, CLI } from "./_shared";

// (the time R<x> := value takes against a baseline, the same input with no names: 4000 holds of a shared
// sequence, typed once for AssignNames' error, add next to nothing, where typing it each time took 22-26 s
// against 5-6 s (#5453); a ratio, not a deadline, since SAGEBRUSH_TIME_SCALE stretches a deadline in CI.
// A run over twice its baseline is timed again once, so that one stalled run is not taken for the slowdown.)
function namedAgainstBaseline(src: string) {
  const { spawnSync } = require("node:child_process");
  const run = (input: string) => {
    const t0 = Date.now();
    const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(30000) });
    return { r, ms: Date.now() - t0 };
  };
  const base = src.replace("A<x> :=", "A :=");
  assert.notEqual(base, src);
  let named = run(src), plain = run(base);
  if (named.ms > 2 * plain.ms) {
    named = run(src);
    plain = run(base);
  }
  assert.equal(plain.r.status, 0, plain.r.stderr);
  assert.match(plain.r.stdout, /after\n$/);
  assert.ok(named.ms <= 2 * plain.ms, `R<x> := value took ${named.ms} ms, its baseline with no names ${plain.ms} ms`);
  return named.r;
}

test("a value with no Magma type in Sagebrush keeps its refusal, never AssignNames' Bad argument types (a rational function)", () => {
  // (Magma 2.18-5 takes a<t> := 1/x; without a word, as it takes a polynomial; Sagebrush's rational function over Q
  // has no Magma type, so it is refused as before, not called a UserProgram)
  const { spawnSync } = require("node:child_process");
  const src = "P<x> := PolynomialRing(Rationals());\na<t> := 1/x;\nb<t> := x/(x+1);\nf<t> := func< y | y >;\nprint \"after\";\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  const errors = r.stdout.split("\n").filter((l: string) => /error/.test(l));
  assert.deepEqual(errors, [
    "Runtime error: generators of this structure (its .i) are not supported yet",
    "Runtime error: generators of this structure (its .i) are not supported yet",
    "Runtime error in 'AssignNames': Bad argument types",
  ]);
  assert.match(r.stdout, /Argument types given: UserProgram ~, SeqEnum\[MonStgElt\]\n/);
  assert.match(r.stdout, /after\n$/);
});

test("a sequence holding one shared inner sequence many times is typed once for AssignNames' error, not once per hold", () => {
  // (Codex on #5156: 4000 holds of a 600-string sequence; master reported its refusal and went on in about 3 s)
  const src = 'S := ["item" : i in [1..600]];\nprint "before";\nA<x> := [S : j in [1..4000]];\nprint "after";\n';
  const r = namedAgainstBaseline(src);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^before\n/);
  assert.match(r.stdout, /Runtime error in 'AssignNames': Bad argument types\nArgument types given: SeqEnum\[SeqEnum\[MonStgElt\]\] ~, SeqEnum\[MonStgElt\]\n/);
  assert.match(r.stdout, /after\n$/);
});

test("a shared inner sequence one level deeper, [[S] : ...], is typed once too: the AssignNames error comes as quickly as master's refusal", () => {
  // (Codex on #5156: each element a new one-element sequence holding the shared S; master went on in about 5 s)
  const src = 'S := ["item" : i in [1..600]];\nprint "before";\nA<x> := [[S] : j in [1..4000]];\nprint "after";\n';
  const r = namedAgainstBaseline(src);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Runtime error in 'AssignNames': Bad argument types\nArgument types given: SeqEnum\[SeqEnum\[SeqEnum\[MonStgElt\]\]\] ~, SeqEnum\[MonStgElt\]\n/);
  assert.match(r.stdout, /after\n$/);
});
