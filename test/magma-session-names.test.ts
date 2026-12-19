import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { magmaToPython } from "../src/magma";
import { startInterpreter, type Interpreter } from "../src/reactive-session";

// A Magma session's own top-level names against the library's (lib/_magma.py _session, _forget): a name the
// library binds too (Sqrt, GrpPC) that the session assigns is the session's, assigned, and kept from one cell to
// the next, though each cell's translation imports the library's names again; deleted, left unassigned by a
// missing return value, a loop's variable after the loop, or forgotten by the notebook (its cell removed), it is
// the library's again. Each expected output is Magma 2.18-5's for the same statements in one session.
const CLI = join(__dirname, "..", "src", "cli.js");
require.main!.filename = CLI;

const CASES: { name: string; cells: string[]; forgetAfter?: [number, string[]]; want: string }[] = [
  { name: "assigned in one cell, read in the next", cells: ["GrpPC := 9;", "print assigned GrpPC, GrpPC;"], want: "true 9\n" },
  { name: "Sqrt := Sqrt is the session's", cells: ["print assigned Sqrt; Sqrt := Sqrt;", "print assigned Sqrt;"], want: "false\ntrue\n" },
  { name: "deleted: the library's again", cells: ["Sqrt := 9;", "delete Sqrt;", "print assigned Sqrt; print Sqrt(16);"], want: "false\n4.00000000000000000000000000000\n" },
  {
    name: "left unassigned by a missing value: the library's again",
    cells: ["function F() return 2, _; end function; Sqrt := 9; a, Sqrt := F();", "print assigned Sqrt; print Sqrt(16);"],
    want: "false\n4.00000000000000000000000000000\n",
  },
  { name: "a loop's variable: the library's after the loop", cells: ["for GrpPC in [1, 2] do x := GrpPC; end for;", "print assigned GrpPC, x;"], want: "false 2\n" },
  {
    name: "a loop's variable: the session's value again after the loop, run or not",
    cells: ["Sqrt := 9;", "for Sqrt in [1, 2] do x := Sqrt; end for;", "print Sqrt, x;", "for Sqrt := 2 to 1 do x := 1; end for;", "print assigned Sqrt, Sqrt;"],
    want: "9 2\ntrue 9\n",
  },
  { name: "a witness found is the session's", cells: ["Sqrt := 9;", "print exists(Sqrt){v : v in [17]};", "print Sqrt;"], want: "true\n17\n" },
  {
    // (each translation's own names for what a func< > makes its functions with: another input's never replace them)
    name: "functions made in func< >s of separate cells",
    cells: [
      "add := func<x | function(y) return x + y; end function>;",
      "mul := func<x | function(y) return x * y; end function>;",
      "pick := func<x : g := function(y) return y - x; end function | g(10)>;",
      "sq := func<x : g := function(y) return y * y; end function | g(x)>;",
      "print add(3)(4); print mul(3)(4); print pick(1), sq(5);",
    ],
    want: "7\n12\n9 25\n",
  },
  {
    name: "two func< >s' functions, each its own",
    cells: ["add:=func<x | function(y) return x+y; end function>;", "mul:=func<x | function(y) return x*y; end function>;", "print add(3)(4), mul(3)(4);"],
    want: "7 12\n",
  },
];

/** Each cell its own translation, all run in one Python session (the compile builtin's way). */
function viaTranslations(cells: string[]): string {
  const py = cells.map((c, k) => magmaToPython(c + "\n", `<cell ${k}>`, { recover: "session" })).join("\n");
  const f = join(mkdtempSync(join(tmpdir(), "magma-session-names-")), "cells.py");
  writeFileSync(f, py);
  return spawnSync(process.execPath, [CLI, f], { encoding: "utf8" }).stdout;
}

/** Each cell sent to one interpreter, as the notebook sends them (forget: names to delete before a cell). */
async function viaInterpreter(interp: Interpreter, cells: string[], forgetBefore = new Map<number, string[]>()): Promise<string> {
  let out = "";
  for (const [k, code] of cells.entries()) {
    const forget = forgetBefore.get(k);
    if (forget) await interp.send({ cell: "forget", code: "", opts: { forget } }, () => {});
    await interp.send({ cell: "c" + k, code }, (m) => { if (m.stream === "stdout") out += String(m.text ?? ""); }, 60_000);
  }
  return out;
}

test("a Magma session's names against the library's: compile builtin", () => {
  for (const c of CASES) assert.equal(viaTranslations(c.cells), c.want, c.name);
});

test("a Magma session's names against the library's: notebook interpreter, and a forgotten cell", async () => {
  const interp = await startInterpreter({ mode: "magma" });
  try {
    for (const c of CASES) {
      // (each case's names its own: the previous case's forgotten first)
      await interp.send({ cell: "forget", code: "", opts: { forget: ["Sqrt", "GrpPC", "a", "x", "F"] } }, () => {});
      assert.equal(await viaInterpreter(interp, c.cells), c.want, c.name);
    }
    // (the cell that assigned Sqrt removed: the notebook forgets its names; Sqrt is the library's in the next)
    await interp.send({ cell: "forget", code: "", opts: { forget: ["Sqrt"] } }, () => {});
    assert.equal(await viaInterpreter(interp, ["Sqrt := 9;", "print Sqrt(16);"], new Map([[1, ["Sqrt"]]])), "4.00000000000000000000000000000\n");
  } finally {
    await interp.close();
  }
});
