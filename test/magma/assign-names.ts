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
