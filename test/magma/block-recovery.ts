// Session recovery and diagnostics, Magma 2.18-5.
import { spawnSync } from "node:child_process";
import { magmaIsIncomplete } from "../../src/magma";
import { test, assert, CLI, WALL, magmaToPython } from "./_shared";

function session(input: string, prompt = false) {
  const r = spawnSync(process.execPath, [CLI, "--magma", ...(prompt ? ["-i"] : [])], { input: input + "\n", encoding: "utf8", timeout: WALL(60000) });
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
    ["time if false then", "end if;"], ["if false then else time repeat", "until true; end if;"],
    ["case 0: when 1: if true then", "end if; end case;"], ["try 1; catch e while true do", "end while; end try;"],
    ["function f()", "end function;"], ["procedure p()", "end procedure;"],
    ["h := function() repeat if true then", "end if; until true; leak := 3; end function;"],
  ];
  const refused = [
    // (only forms no open change implements: $1, P<[X]>, two loop variables and case< > are being added elsewhere)
    "for i in S, j in T do i; end for;",
    "load galpols;", "G.-1;", "G.<1,2>;", "x = 1;", "{* 1^^2 *};", "x: Hex;", "x where x is 1;",
    'eval "1";', "try (1); catch e x := 2; end try;", "f := function(x, ...) return x; end function;",
    "random{1,2};", "G.i = 1;", "Z!!1;", "x := 1 \\ + 2;",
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

test("a keyword in a print level does not open a block or swallow the next line", () => {
  const lines = ["if", "for", "while", "repeat", "case", "try", "function", "procedure"].map(w => `print 1: ${w};`);
  for (const line of lines) assert.ok(!magmaIsIncomplete(line), line);
  assert.equal(session([...lines, "print 42;"].join("\n")),
    lines.map(line => `\n>> ${line}\n            ^\nUser error: bad syntax\n`).join("") + "42\n");
});

test("case expressions in until keep the refused repeat intact", () => {
  const bad = "if false then x where x is 1;";
  const cond = "case< 1 | 1: true, default: false >";
  const start = `repeat\n${bad}\nx := 1;\nend if;`;
  assert.ok(magmaIsIncomplete(start));
  const block = start + `\nuntil ${cond};`;
  assert.ok(!magmaIsIncomplete(block));
  assert.equal(session("x := 0;\n" + block + "\nx;"),
    `\n>> ${bad}\n                   ^\nUser error: where x is ... (a definition after an expression) is not supported yet\n0\n`);
  for (const expr of [cond, `(${cond})`, `f(${cond})`, `case< ${cond} | true: true >`]) {
    const py = magmaToPython(`${start}\nuntil ${expr}; after := 4;`, "<stdin>", { recover: "session" });
    assert.match(py, /after = /, expr);
    assert.doesNotMatch(py, /x = /, expr);
  }
});

test("the prompt and stdin both finish a second block after a refused one on the same line", () => {
  const line = "if false then x where x is 1; end if; if false then x := 1;";
  const block = line + "\nx := 2;\nend if;";
  assert.ok(magmaIsIncomplete(line));
  assert.ok(!magmaIsIncomplete(block));
  const input = "x := 0;\n" + block + "\nx;";
  const error = `\n>> ${line}\n                   ^\nUser error: where x is ... (a definition after an expression) is not supported yet\n`;
  assert.equal(session(input), error + "0\n");
  assert.equal(session(input, true), "> > " + error + "> 0\n> ");
});

const iso = "b,f:=IsIsomorphic(Sym(1),Sym(2));";
const missing = (line: string, spaces: number) =>
  `\n>> ${line}\n${" ".repeat(spaces)}^\nUser error: Identifier 'f' has not been declared or assigned\n`;

test("select checks reads inside both arms without running their operations or reading bound names", () => {
  const lines = [iso + " b select (f) else 0;", "b select <f> else 0;", "b select (1 @ f) else 0;", "true select 0 else [f];"];
  const ok = [
    "b select [f : f in [1]] else 2;", "b select assigned f else 3;", "b select 1 div 0 else 4;",
    "true select (exists(w){i:i in [5]} select w else 0) else 0;",
  ];
  assert.equal(session([...lines, ...ok].join("\n")),
    missing(lines[0], 47) + missing(lines[1], 13) + missing(lines[2], 17) + missing(lines[3], 23) + "2\n3\n4\n5\n");
});

test("a later witness binding does not declare a missing map for an earlier select", () => {
  const line = iso + " b select f else 0;";
  assert.equal(session(line + "\nexists(f){i:i in [1]};\nb select 0 else f;"), missing(line, 46) + "true\n1\n");
});

test("the select caret points at the read, past a string containing the same name", () => {
  const line = 'print "f", b select f else 0;';
  assert.equal(session(iso + "\n" + line), missing(line, 23));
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

test("the prompt's completeness check never throws: a failure that isn't a recovered syntax error means the input runs", () => {
  for (const src of ["print \"abc;", "x := 1 $$$ 2;", "(".repeat(20000) + "1" + ")".repeat(20000) + ";", "@@@;", "print 1: if;"]) {
    assert.doesNotThrow(() => magmaIsIncomplete(src), JSON.stringify(src.slice(0, 20)));
  }
});
