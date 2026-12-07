// Magma rows: R<x, ...> := value (AssignNames and Name, #1708). magma-tests/test_stdin_assign_names pins the forms
// Sagebrush gives as Magma does; these rows pin what stays a refusal where Sagebrush can't name the value.
import { test, assert, WALL, CLI } from "./_shared";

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
  const { spawnSync } = require("node:child_process");
  const src = 'S := ["item" : i in [1..600]];\nprint "before";\nA<x> := [S : j in [1..4000]];\nprint "after";\n';
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(30000) });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^before\n/);
  assert.match(r.stdout, /Runtime error in 'AssignNames': Bad argument types\nArgument types given: SeqEnum\[SeqEnum\[MonStgElt\]\] ~, SeqEnum\[MonStgElt\]\n/);
  assert.match(r.stdout, /after\n$/);
});

test("a shared inner sequence one level deeper, [[S] : ...], is typed once too: the AssignNames error comes as quickly as master's refusal", () => {
  // (Codex on #5156: each element a new one-element sequence holding the shared S; master went on in about 5 s)
  const { spawnSync } = require("node:child_process");
  const src = 'S := ["item" : i in [1..600]];\nprint "before";\nA<x> := [[S] : j in [1..4000]];\nprint "after";\n';
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(30000) });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Runtime error in 'AssignNames': Bad argument types\nArgument types given: SeqEnum\[SeqEnum\[SeqEnum\[MonStgElt\]\]\] ~, SeqEnum\[MonStgElt\]\n/);
  assert.match(r.stdout, /after\n$/);
});
