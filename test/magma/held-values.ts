// Magma rows: a value that a variable no longer has is given back (#26490).
import { test, assert, WALL, CLI } from "./_shared";
import { magmaToPython } from "../../src/magma";

// At 96 MiB, a list of 80 sequences of 5000 entries (about 3 MB) made 12 times: it stayed in a name of the translator's own
// each time, which is a new one at every statement.
function made12(name: string, defs: string, make: string) {
  const { spawnSync } = require("node:child_process");
  const input = `F := GF(4); T := [F|1 : j in [1..5000]];\n${defs}\n` + `${make}\nprint #H;\nH := 0;\n`.repeat(12);
  const r = spawnSync(process.execPath, ["--max-old-space-size=96", CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, name + (r.error?.message ?? r.stdout + r.stderr));
  assert.equal(r.stdout, "80\n".repeat(12), name);
}
test("a list filled with Append(~H, x) is given back when H gets another value (#26490)", () =>
  made12("Append: ", "", "H := [**]; for i in [1..80] do Append(~H, T cat [F!i]); end for;"));
test("a list that a procedure with two references or a function with two values gives is given back when H gets another value", () => {
  made12("procedure: ", "procedure p(~A, ~b) for i in [1..80] do Append(~A, T cat [F!i]); end for; b := 1; end procedure;", "H := [**]; b := 0; p(~H, ~b);");
  made12("function: ", "function two() A := [**]; for i in [1..80] do Append(~A, T cat [F!i]); end for; return A, 2; end function;", "H, b := two();");
});
test("the values of references and of a multiple assignment stay in no name of the translator's own", () => {
  const py = magmaToPython("S := [1]; b := 0;\nAppend(~S, 2);\np(~S, ~b);\np(~S[1]);\nS, b := f(1);\n");
  for (const t of new Set(py.match(/\b_mt\d+\b/g))) assert.match(py, new RegExp(`^ *${t} = None$`, "m"), py);
  assert.match(py, /^ *S = _m\._own\(_m\._ref1\(_m\._refcall\(Append, /m);
});
