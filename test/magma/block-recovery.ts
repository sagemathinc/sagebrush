// Session recovery and diagnostics, Magma 2.18-5.
import { spawnSync } from "node:child_process";
import { magmaIsIncomplete } from "../../src/magma";
import { test, assert, CLI, WALL, magmaToPython } from "./_shared";

function session(input: string) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: input + "\n", encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("a refused where drops the whole if and the session reads the old value", () => {
  const start = "if false then x where x is 1;";
  const block = start + "\nx := 1; end if;";
  assert.ok(magmaIsIncomplete(start));
  assert.ok(!magmaIsIncomplete(block));
  assert.equal(session("x := 0;\n" + block + "\nx;"),
    "\n>> " + start + "\n                   ^\nUser error: where x is ... (a definition after an expression) is not supported yet\n0\n");
});

test("parse refusals drop every enclosing block through its terminator", () => {
  const blocks = [
    ["if false then", "end if;"], ["for i in [1] do", "end for;"], ["while false do", "end while;"],
    ["repeat", "until true;"], ["case 0: when 1:", "end case;"], ["try", "catch e leak := 2; end try;"],
    ["case <1,2>: when <2,1>:", "end case;"], ["try (1);", "catch e leak := 2; end try;"],
    ["function f()", "end function;"], ["procedure p()", "end procedure;"],
    ["h := function() repeat if true then", "end if; until true; leak := 3; end function;"],
  ];
  const refused = [
    "$1;", "P<[X]> := ZZ;", "for x,y in S do x; end for;", "for i in S, j in T do i; end for;",
    "load galpols;", "G.-1;", "G.<1,2>;", "x = 1;", "{* 1^^2 *};", "x: Hex;", "x where x is 1;",
    'eval "1";', "try (1); catch e x := 2; end try;", "f := function(x, ...) return x; end function;",
    "x := case< 1 | 1: 2 >;", "random{1,2};", "G.i = 1;", "Z!!1;", "x := 1 \\ + 2;",
    "error if false, 1; x where x is 1;", "print 1: Bogus;", "1/0;", "&foo [1];", "0x;", "1e;", "'bad name';", "x := ;",
    "print 1: try;", "print 1: if;", "print 1/0 if;", "'bad\n;", "(".repeat(110) + "1" + ")".repeat(110) + ";", "1+".repeat(2001) + "1;",
  ];
  for (const [start, end] of blocks) for (const bad of refused) {
    const src = start + "\n" + bad + '\nleak := 1; print "end", "if", ";"; // end if;\n' + end + " after := 4;";
    const py = magmaToPython(src, "<stdin>", { recover: "session" }).split("\n").filter(l => !l.includes("_m._source(")).join("\n");
    assert.equal(py.match(/_m\._syntax_error\(/g)?.length, 1, src);
    assert.doesNotMatch(py, /leak|_m\._print_line/, src);
    assert.match(py, /after = /, src);
  }
});

test("IsIsomorphic leaves its missing map undeclared even in an untaken select arm", () => {
  const src = "b,f:=IsIsomorphic(Sym(1),Sym(2)); b select f else 0;";
  assert.equal(session("f := 9;\n" + src + "\nassigned f;\nf := 3; b select 1 div 0 else f;"),
    "\n>> " + src + "\n                                              ^\nUser error: Identifier 'f' has not been declared or assigned\nfalse\n3\n");
});

test("IsIsomorphic accepts two discards on failure without returning a third value", () => {
  assert.equal(session("b,_,_:=IsIsomorphic(Sym(1),Sym(2)); b;"), "false\n");
  assert.match(session("b,_,g:=IsIsomorphic(Sym(1),Sym(2));"), /Expected to assign 3 value\(s\) but only computed 2/);
});

test("Coefficients reports invalid arguments by Magma type at the call", () => {
  const rows = [
    ["1", "RngIntElt"], ["0", "RngIntElt"], ["1/2", "FldRatElt"], ["1.0", "FldReElt"],
    ["true", "BoolElt"], ['"a"', "MonStgElt"], ["[1]", "SeqEnum[RngIntElt]"], ["<1,2>", "Tup"],
    ["{1,2}", "SetEnum[RngIntElt]"], ["Integers()", "RngInt"], ["Integers(9)!2", "RngIntResElt"],
    ["Sym(3)", "GrpPerm"], ["PolynomialRing(Rationals())", "RngUPol[FldRat]"],
  ];
  const calls = rows.map(([arg]) => `Coefficients(${arg});`);
  assert.equal(session(calls.join("\n")), rows.map(([, type], i) =>
    `\n>> ${calls[i]}\n               ^\nRuntime error in 'Coefficients': Bad argument types\nArgument types given: ${type}\n\n`).join(""));
});
