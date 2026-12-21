import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function session(input: string) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("bad argument types point at the intrinsic call's opening parenthesis (Magma 2.18-5)", () => {
  const rows: [string, number, string, string][] = [
    ['Dimension("abc");', 12, "Dimension", "MonStgElt"],
    ['x := 1; IsSquare( "a" );', 19, "IsSquare", "MonStgElt"],
    ['y := Order(["a"][1]);', 13, "Order", "MonStgElt"],
    ['IsIsomorphic("a","b");', 15, "IsIsomorphic", "MonStgElt, MonStgElt"],
    ['z := 2 + Dimension("q");', 21, "Dimension", "MonStgElt"],
    ['print IsSquare(4), IsSquare(  "bad");', 30, "IsSquare", "MonStgElt"],
    ['print Dimension( Dimension("nested") );', 29, "Dimension", "MonStgElt"],
    ['f := Dimension; print f("alias");', 26, "Dimension", "MonStgElt"],
    ["print IntegerRing(GF(5));", 20, "Integers", "FldFin"],
    ["print Gcd(false, 6);", 12, "Gcd", "BoolElt, RngIntElt"],
  ];
  assert.equal(session(rows.map(([s]) => s + "\n").join("")), rows.map(([s, spaces, name, types]) =>
    `\n>> ${s}\n${" ".repeat(spaces)}^\nRuntime error in '${name}': Bad argument types\nArgument types given: ${types}\n\n`).join(""));
});

test("other errors in an intrinsic or its argument keep their positions", () => {
  assert.equal(session("print Order(GF(5)!0);\nprint Order(1 div 0);\n"),
    "\n>> print Order(GF(5)!0);\n   ^\nRuntime error in 'Order': Can not take order of zero element\n\n" +
    "\n>> print Order(1 div 0);\n                 ^\nRuntime error in 'div': Division by zero\n\n");
});
