// Magma rows: a value that a variable no longer has is given back (#26490).
import { test, assert, WALL, CLI } from "./_shared";
import { magmaToPython } from "../../src/magma";

// At 96 MiB, a list of 50 sequences of 5000 entries (about 2 MB) made 20 times: it stayed in a name of the translator's own
// each time, which was a new one at every statement, and the memory was full after about 7.  (Not larger: V8 may end a
// process whose heap is over 80% full.)
function made(name: string, defs: string, make: string, times = 20) {
  const { spawnSync } = require("node:child_process");
  const input = `F := GF(4); T := [F|1 : j in [1..5000]];\n${defs}\n` + `${make}\nprint #H;\nH := 0;\n`.repeat(times);
  const r = spawnSync(process.execPath, ["--max-old-space-size=96", CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, name + (r.error?.message ?? r.stdout + r.stderr));
  assert.equal(r.stdout, "50\n".repeat(times), name);
}
test("a list filled with Append(~H, x) is given back when H gets another value (#26490)", () =>
  made("Append: ", "", "H := [**]; for i in [1..50] do Append(~H, T cat [F!i]); end for;"));
test("a list that a procedure with two references or a function with two values gives is given back when H gets another value", () => {
  made("procedure: ", "procedure p(~A, ~b) for i in [1..50] do Append(~A, T cat [F!i]); end for; b := 1; end procedure;", "H := [**]; b := 0; p(~H, ~b);");
  made("function: ", "function two() A := [**]; for i in [1..50] do Append(~A, T cat [F!i]); end for; return A, 2; end function;", "H, b := two();");
});
test("values that a write refuses are given back too, when a try catches the error", () => {
  const two = "function two() A := [**]; for i in [1..50] do Append(~A, T cat [F!i]); end for; return A, 2; end function;";
  made("multiple assignment: ", two + " v := [1];", "try H, v[0] := two(); catch e x := 1; end try;", 12);
  made("references: ", two + ' v := [1]; procedure p(~a, ~b) a := two(); b := "bad"; end procedure;', "H := [**]; try p(~H, ~v[1]); catch e x := 1; end try;", 12);
});
test("a loop's variable gives back the value its name had before", () =>
  made("loop: ", "function two() A := [**]; for i in [1..50] do Append(~A, T cat [F!i]); end for; return A, 2; end function;", "H := two(); for H in [1..2] do end for;", 12));
test("the values of references and of a multiple assignment stay in no name of the translator's own", () => {
  const py = magmaToPython("S := [1]; b := 0;\nAppend(~S, 2);\np(~S, ~b);\np(~S[1]);\nS, b := f(1);\ntry S, b := f(1); catch e b := 1; end try;\n").split("\n").map((l) => l.trim());
  assert.equal(py.filter((l) => /^_mt0 = (?!None)/.test(l)).length, 5);
  assert.equal(py.filter((l) => l === "_mt0 = None").length, 6, py.join("\n"));
  assert.equal(py[py.findIndex((l) => l === "except Exception as _mte:") + 1], "_mt0 = None");
});
test("a call with a reference allows an argument nested as deeply as before", () => {
  const { spawnSync } = require("node:child_process");
  let e = "1*x";
  for (let k = 2; k <= 16; k++) e = `(${e}+${k})*x`;
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: `S := []; x := 2; Append(~S, ${e}+1); print S;\n`, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.stdout, "[ 262109 ]\n", r.stderr);
});
