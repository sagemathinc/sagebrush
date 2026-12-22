// Magma rows: long operator chains (src/magma.ts Parser.chain) run through the command line.
import { test, assert, WALL, CLI } from "./_shared";

const run = (src: string) => {
  const { spawnSync } = require("node:child_process");
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.split("\n").filter((l: string) => l && !/^>>|^ *\^$/.test(l));
};

test("a long chain with an operand binding a quantifier's witness runs, the witness the statement's (#5194)", () => {
  const ones = (n: number, t = "1", op = "+") => Array(n).fill(t).join(` ${op} `);
  const W = "(exists(w){i : i in [2,3] | i gt 2} select w else 0)";
  const src = [
    // the issue's: 60 ones, then the witness
    `print ${ones(60)} + ${W}, w;`,
    // the witness first, in the middle read by later steps, two witnesses
    `print ${W} + ${ones(60)}, w;`,
    `print ${ones(30)} + ${W} + ${ones(30, "w")}, w;`,
    `print ${ones(20)} + ${W} + ${ones(20)} + (exists(v){i : i in [5,6] | i gt 5} select v else 0) + ${ones(20)}, w, v;`,
    // other operators: - * and or (skipped: the old value stays) xor cat
    `print ${ones(60, "1", "-")} - ${W}, w;`,
    `print ${ones(60, "1", "*")} * ${W}, w;`,
    `print ${ones(60, "false", "or")} or exists(w){i : i in [2,3] | i gt 2}, w;`,
    `w := 7; print ${ones(60, "true", "or")} or exists(w){i : i in [2,3] | i gt 2}, w;`,
    `print ${ones(60, "true", "and")} and exists(w){i : i in [2,3] | i gt 2}, w;`,
    `print ${ones(60, "false", "xor")} xor exists(w){i : i in [2,3] | i gt 2}, w;`,
    `print #([1] cat ${ones(60, "[1]", "cat")} cat [exists(w){i : i in [2,3] | i gt 2} select w else 0]), w;`,
    // forall's witness; none found: unassigned
    `print ${ones(60)} + (forall(u){i : i in [2,3] | i lt 3} select 0 else u), u;`,
    `w := 5; print ${ones(60)} + (exists(w){i : i in [2,3] | i gt 9} select w else 0); print assigned w;`,
    // in a function: the witness its local
    `function f()\n  x := ${ones(60)} + ${W};\n  return x, w;\nend function;\na, b := f(); print a, b;`,
    "",
  ].join("\n");
  assert.deepEqual(run(src), ["63 3", "63 3", "123 3", "69 3 6", "-61 3", "3 3", "true 3", "true 7", "true 3", "true 3", "62 3", "63 3", "60", "false", "63 3"]);
});
