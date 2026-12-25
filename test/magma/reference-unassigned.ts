// Magma rows: a variable without a value passed by reference, where the procedure reads it (magma-tests/test_stdin_reference_unassigned.m
// has the ones that give it a value, whole).
import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

const run = (src: string) => {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

test("a procedure reading a reference argument that has no value: Magma's error, and the variable stays unassigned", () => {
  const out = run("procedure P(~x) print x; end procedure;\nP(~u);\nassigned u;\nprocedure Q(~x) x +:= 1; end procedure;\nQ(~u);\nassigned u;\n");
  assert.equal(out.match(/x: <unassigned>/g)?.length, 2, out);
  assert.equal(out.match(/Runtime error: Variable 'x' has not been initialized/g)?.length, 2, out);
  assert.equal(out.match(/^false$/gm)?.length, 2, out);
});

test("an intrinsic held in a variable, given a reference argument that has no value, shows it as *nothing", () => {
  const out = run("P := Append;\nP(~u, 1);\nassigned u;\n");
  assert.match(out, /Runtime error in 'Append': Bad argument types\nArgument types given: \*nothing ~, RngIntElt\n/);
  assert.match(out, /^false$/m);
});

test("a reference argument a failed witness search leaves without a value is unassigned afterwards, through a second procedure too", () => {
  const out = run([
    "procedure P(~a) t := exists(a){i : i in [1 .. 3] | i gt 5}; end procedure;", "procedure Q(~a) P(~a); end procedure;",
    "x := 0; P(~x);", "x;", "y := 0; Q(~y);", "y;", "assigned x, assigned y;", "function F() z := 0; Q(~z); return z; end function;", "F();", "x := 3; P(~x); x := 4; x;",
  ].join("\n") + "\n");
  for (const v of ["x", "y"]) assert.match(out, new RegExp(`User error: Identifier '${v}' has not been declared or assigned`));
  assert.match(out, /^false false$/m);
  assert.match(out, /Runtime error: Variable 'z' has not been initialized/);
  assert.ok(out.endsWith("\n4\n"), out);
});

test("a value parameter refuses a reference argument before the procedure runs, and the variable stays unassigned", () => {
  const out = run("procedure N(x) print 8; end procedure;\nN(~u);\nassigned u;\nv := 2; N(~v);\nv;\nN(v);\n");
  assert.equal(out.match(/Argument 1 must be a value \(not a variable\s+reference\)/g)?.length, 2, out);
  assert.match(out, /^false$/m);
  assert.equal(out.match(/^8$/gm)?.length, 1, out);
});
