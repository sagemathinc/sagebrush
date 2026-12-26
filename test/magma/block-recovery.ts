// Session recovery and diagnostics, Magma 2.18-5.
import { spawnSync } from "node:child_process";
import { magmaIsIncomplete } from "../../src/magma";
import { test, assert, CLI, WALL, magmaToPython } from "./_shared";

function session(input: string, prompt = false) {
  const r = spawnSync(process.execPath, [CLI, "--magma", ...(prompt ? ["-i"] : [])], { input: input + "\n", encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

/** The inputs one after another in one session, a marker after each: their outputs. */
function sessions(inputs: string[], prompt = false) {
  const out = session(inputs.map((s, i) => `${s}\nprint "-- ${i}";`).join("\n"), prompt);
  // (at the prompt: each prompt taken away, and the empty line it stands on)
  const text = prompt ? out.replace(/^(> )+/gm, "").replace(/^\n(?=>> )/gm, "") : out;
  return text.split(/^-- \d+\n/m).slice(0, -1);
}

test("a refused coercion drops the whole if and the session reads the old value", () => {
  const start = "if false then x !! 1;";
  const block = start + "\nx := 1; end if;";
  assert.ok(magmaIsIncomplete(start));
  assert.ok(!magmaIsIncomplete(block));
  assert.equal(session("x := 0;\n" + block + "\nx;"),
    "\n>> " + start + "\n                   ^\nUser error: !! (a coercion that may change the structure) is not supported yet\n0\n");
});

test("a statement only Sagebrush refuses drops every enclosing block through its terminator", () => {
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
    "y := 1; x: Hex;",
    "load galpols;", "G.-1;", "G.<1,2>;", "x = 1;", "{* 1^^2 *};", "x: Hex;", "x !! 1;",
    'eval "1";', "try (1); catch e x := 2; end try;", "f := function(x, ...) return x; end function;",
    "random{1,2};", "G.i = 1;", "Z!!1;",
    "error if false, 1; x !! 1;", "'bad name';", "(".repeat(110) + "1" + ")".repeat(110) + ";", "1+".repeat(2001) + "1;",
    'fprintf "a", "b";', "assert2 true;", "vprintf User1, 2: 3;", "vtime User1: x := 2;", "y := 2 adj 3;", "y := a notadj b;",
    // (and one Magma reads and then rejects whole)
    "print 1: Bogus;",
  ];
  for (const [start, end] of blocks) for (const bad of refused) {
    const src = start + "\n" + bad + '\nleak := 1; print "end", "if", ";"; // end if;\n' + end + " after := 4;";
    const py = magmaToPython(src, "<stdin>", { recover: "session" }).split("\n").filter(l => !l.includes("_m._source(")).join("\n");
    assert.equal(py.match(/_m\._syntax_error\(/g)?.length, 1, src);
    assert.doesNotMatch(py, /leak|_m\._print_line/, src);
    assert.match(py, /after = /, src);
  }
});

// Input, then Magma 2.18-5's output for it (all of these checked against it): after a syntax error it goes on with the
// next line, inside a block too, whose other lines are then statements of their own.
const SYNTAX: [string, string][] = [
  ["x := 5;\nif x eq 5 then\n  x := 6;\nend;\nx;\ny := 3;\ny;", "\n>> end;\n      ^\nUser error: bad syntax\n5\n3\n"],
  ["x := 1;\nfor i in [1..3] do\n x := x+1;\nend;\nx;", "\n>> end;\n      ^\nUser error: bad syntax\n1\n"],
  ["x := 1;\nfor i in [1..3] do\n x := x+1;\nend if;\nx;", "\n>> end if;\n       ^\nUser error: bad syntax\n1\n"],
  ["x := 1;\nfunction f(a)\n return a;\nend;\nx;", "\n>> end;\n      ^\nUser error: bad syntax\n1\n"],
  ["x := 1;\nfunction f(a)\n return a;\nend procedure;\nassigned f;", "\n>> end procedure;\n       ^\nUser error: bad syntax\nfalse\n"],
  ["x := 1;\nprocedure f(a)\n x := 2;\nend function;\nassigned f;", "\n>> end function;\n       ^\nUser error: bad syntax\nfalse\n"],
  ["x := 1;\nfor i in [1..3] do\nif i eq 1 then\n x := x+1;\nend for;\nx;", "\n>> end for;\n       ^\nUser error: bad syntax\n1\n"],
  ["x := 1;\nfunction f(a)\nif a eq 1 then\n a := 2;\nend function;\nx;", "\n>> end function;\n       ^\nUser error: bad syntax\n1\n"],
  ["x := 1;\nif x eq 1 then\n x := x+1;\n}\nx;", "\n>> }\n   ^\nUser error: bad syntax\n1\n"],
  ["x := 1;\nrepeat\nx := x+1;\nend repeat;\nx;", "\n>> end repeat;\n   ^\nUser error: bad syntax\n1\n"],
  ["x := 1;\nif true then\nx := x+1;\nuntil true;\nx;", "\n>> until true;\n   ^\nUser error: bad syntax\n1\n"],
  ["print 1: function();\nprint 42;", "\n>> print 1: function();\n            ^\nUser error: bad syntax\n42\n"],
  // (Magma's lines after an error in a block run)
  ["x := 0;\nfor i in [1..3] do\n  y := i +* 2;\n  x := x + 100;\nend for;\nx;",
    "\n>>   y := i +* 2;\n             ^\nUser error: bad syntax\n\n>> end for;\n   ^\nUser error: bad syntax\n100\n"],
  ["x := 1;\nif true then\ny := 0x;\nx := 5;\nend if;\nx;",
    "\n>> y := 0x;\n         ^\nUser error: Invalid hexadecimal integer\n\n>> end if;\n   ^\nUser error: bad syntax\n5\n"],
  ["if true then\nprint 1/0;\nprint 5;\nend if;\nprint 6;",
    "\n>> print 1/0;\n           ^\nUser error: Illegal zero denominator\n5\n\n>> end if;\n   ^\nUser error: bad syntax\n6\n"],
  ["x := 0;\nif false then\nprint 1: end;\nif true then print 1; end if;\nx := 1;\nend if;\nx;",
    "\n>> print 1: end;\n            ^\nUser error: bad syntax\n1\n\n>> end if;\n   ^\nUser error: bad syntax\n1\n"],
  ["x := 0;\nif true then\nreturn +;\nx := 6;\nx;", "\n>> return +;\n           ^\nUser error: bad syntax\n6\n"],
  ["x := 0;\nif true then\ny := $$ +* 2;\nx := 6;\nx;", "\n>> y := $$ +* 2;\n            ^\nUser error: bad syntax\n6\n"],
  ["x := 0;\nif true then\nprint 1: Bogus +;\nx := 6;\nx;", "\n>> print 1: Bogus +;\n                  ^\nUser error: bad syntax\n6\n"],
  ["x := 0;\nif true then\ncatch e;\nx := 6;\nx;", "\n>> catch e;\n   ^\nUser error: bad syntax\n6\n"],
  ["x := 0;\nif true then\nreturn 3;\nx := 6;\nend if;\nx;", "\n>> return 3;\n   ^\nUser error: A 'return' can only be used inside a procedure or function\n0\n"],
  ["x := 0;\nif true then\nreturn;\nx := 6;\nend if;\nx;", "\n>> return;\n   ^\nUser error: A 'return' can only be used inside a procedure or function\n0\n"],
  ["x := 0;\nif true then\ndelete 3;\nx := 6;\nend if;\nx;", "\n>> delete 3;\n          ^\nUser error: Bad delete argument\n0\n"],
  ["x := 0;\nif true then\ndelete x+1;\nx := 6;\nend if;\nx;", "\n>> delete x+1;\n           ^\nUser error: Bad delete argument\n0\n"],
];

test("a syntax error in a block, a wrong terminator among them, ends the statement at its line, as in Magma", () => {
  assert.deepEqual(sessions(SYNTAX.map(([src]) => src)), SYNTAX.map(([, out]) => out));
});

test("a statement's start and a refused block's end are found in one walk, however many statements they hold", () => {
  const time = (n: number) => {
    const src = "if false then\n" + "print 1: Magma;\n".repeat(n) + "y := z !! 2;\n" + "if true then print 1; end if;\n".repeat(n) + "end if;";
    const t = process.cpuUsage().user;
    magmaToPython(src, "<stdin>", { recover: "session" });
    return process.cpuUsage(({ user: t, system: 0 })).user;
  };
  // (the best of three, after runs that warm up: a busy machine makes some runs slower, never faster. The smaller
  // size takes tens of milliseconds, far above the clock's step; the larger one fails in seconds when quadratic)
  const best = (n: number) => Math.min(time(n), time(n), time(n));
  time(2000), time(2000);
  const small = best(2000), large = best(16000);
  // (8 times the statements: about 8 times the work, 64 when quadratic)
  assert.ok(large < 24 * small, `${large} us of CPU for 16000 statements, ${small} for 2000`);
});

test("the prompt reports a wrong terminator at once and takes the next line", () => {
  assert.deepEqual(sessions(SYNTAX.map(([src]) => src), true), SYNTAX.map(([, out]) => out.replace(/^\n(?=>> )/gm, "")));
});

const REFUSED = "y := z !! 2;";
const refusal = `\n>> ${REFUSED}\n          ^\nUser error: !! (a coercion that may change the structure) is not supported yet\n`;

test("a syntax error after a refused statement ends the block there, and the session goes on", () => {
  // the lines after the refused one, and Magma's output for the input (recorded with `y := z where z is 2;` as the refused line, which works in Magma, so it reports the rest)
  const rows: [string, string][] = [
    ["end;\nx;", "\n>> end;\n      ^\nUser error: bad syntax\n0\n"],
    ["end;\nprint 3; x;", "\n>> end;\n      ^\nUser error: bad syntax\n3\n0\n"],
    ["}\nx;", "\n>> }\n   ^\nUser error: bad syntax\n0\n"],
    ["end for;\nx := 3;\nend if;\nx;", "\n>> end for;\n       ^\nUser error: bad syntax\n\n>> end if;\n   ^\nUser error: bad syntax\n3\n"],
    ["when 3:\nx := 5;\nx;", "\n>> when 3:\n   ^\nUser error: bad syntax\n5\n"],
    ["until true;\nx;", "\n>> until true;\n   ^\nUser error: bad syntax\n0\n"],
    ["elsif true then\nx := 3;\nx;", "\n>> elsif true then\n         ^\nUser error: bad syntax\n3\n"],
    ["end 'if';\nx := 1;\nx;", "\n>> end 'if';\n       ^\nUser error: bad syntax\n1\n"],
    ["y := [1);\nx := 1;\nx;", "\n>> y := [1);\n          ^\nUser error: bad syntax\n1\n"],
    ["y := (1;\nx := 1;\nx;", "\n>> y := (1;\n          ^\nUser error: bad syntax\n1\n"],
    ["y := (1\nend if;\nx;", "\n>> end if;\n   ^\nUser error: bad syntax\n0\n"],
    ["if (1 eq 1 then x := 4; end if;\nx := 7;\nx;", "\n>> if (1 eq 1 then x := 4; end if;\n              ^\nUser error: bad syntax\n7\n"],
    ["y := 3 +* 4;\nx := 6;\nx;", "\n>> y := 3 +* 4;\n           ^\nUser error: bad syntax\n6\n"],
    ["y := (3,);\nx := 6;\nx;", "\n>> y := (3,);\n           ^\nUser error: bad syntax\n6\n"],
    ["y := 1 eq;\nx := 6;\nx;", "\n>> y := 1 eq;\n            ^\nUser error: bad syntax\n6\n"],
    ["y := ;\nx := 6;\nx;", "\n>> y := ;\n        ^\nUser error: bad syntax\n6\n"],
    ["while do;\nx := 6;\nx;", "\n>> while do;\n         ^\nUser error: bad syntax\n6\n"],
  ];
  assert.deepEqual(sessions(rows.map(([rest]) => `x := 0;\nif false then\n${REFUSED}\n${rest}`)), rows.map(([, out]) => refusal + out));
  assert.equal(session(`x := 0;\nfunction f(a)\n${REFUSED}\nreturn a;\nend procedure;\nassigned f;`),
    refusal + "\n>> end procedure;\n       ^\nUser error: bad syntax\nfalse\n");
  // (refused once the whole statement is read)
  assert.equal(session("x := 1; y := 2;\nif true then\ndelete x, y;\nx := 5;\nend if;\nx;"),
    "\n>> delete x, y;\n          ^\nUser error: delete with several variables is not supported yet\n1\n");
  assert.equal(session(`x := 0;\nrepeat\n${REFUSED}\nend repeat;\nx;`), refusal + "\n>> end repeat;\n   ^\nUser error: bad syntax\n0\n");
});

test("what follows a refused statement in its block is read as Magma reads it", () => {
  // nothing here is a syntax error, and none of it runs
  const rows = [
    "y := <1, 2>; if x gt 3 then x := 5; end if; h := func< a | a >;",
    "h := function(a : b := 1) if a eq b then return 1; end if; return 2; end function;",
    "h := IsPrime(7 : Proof := false); if true then x := 3; end if;",
    "h := [* function(a) return a; end function, 3 *]; k := {@ 1, 2 @}; m := {* 1, 1 *};",
    "h := hom< Integers() -> Integers() | x :-> x >; x := 4;", "case<1 | 1: 2, default: 3>;", "error if x eq 1, 3; x := 5;", "'end' := 3; y := 'end'; x := 1;",
    "'try' := 3;\n'try';", "'catch' := 3;\n'catch';",
    "vtime User1: if true then print 1; end if;\nx := 1;", "time if true then x := 5; end if;\nx := 3;",
    "try\nx := 1;\ncatch e if true then x := 2; end if;\nend try;\nx := 7;",
    "case 3:\nwhen 1: x := 2;\nelse if true then x := 3; end if; x := 4;\nend case;\nx := 6;",
    "case 3:\nwhen 1, 2: if true then x := 3; end if;\nelse: if true then x := 3; end if;\nend case;\nx := 6;",
    "case false:\nwhen x lt 3: if true then x := 3; end if;\nend case;\nx := 6;",
    "y := true select 1\nelse 2;", "elif x eq 4 then x := 3; else x := 0;",
  ];
  const got = sessions(rows.map((rest) => `x := 0;\nif false then\n${REFUSED}\n${rest}\nend if; print 3;\nx;`));
  rows.forEach((rest, i) => assert.equal(got[i], refusal + "3\n0\n", rest));
});

test("a keyword in a print level does not open a block or swallow the next line", () => {
  const lines = ["if", "for", "while", "repeat", "case", "try", "function", "procedure"].map(w => `print 1: ${w};`);
  for (const line of lines) assert.ok(!magmaIsIncomplete(line), line);
  assert.equal(session([...lines, "print 42;"].join("\n")),
    lines.map(line => `\n>> ${line}\n            ^\nUser error: bad syntax\n`).join("") + "42\n");
});

test("case expressions in until keep the refused repeat intact", () => {
  const bad = "if false then x !! 1;";
  const cond = "case< 1 | 1: true, default: false >";
  const start = `repeat\n${bad}\nx := 1;\nend if;`;
  assert.ok(magmaIsIncomplete(start));
  const block = start + `\nuntil ${cond};`;
  assert.ok(!magmaIsIncomplete(block));
  assert.equal(session("x := 0;\n" + block + "\nx;"),
    `\n>> ${bad}\n                   ^\nUser error: !! (a coercion that may change the structure) is not supported yet\n0\n`);
  for (const expr of [cond, `(${cond})`, `f(${cond})`, `case< ${cond} | true: true >`]) {
    const py = magmaToPython(`${start}\nuntil ${expr}; after := 4;`, "<stdin>", { recover: "session" });
    assert.match(py, /after = /, expr);
    assert.doesNotMatch(py, /x = /, expr);
  }
});

test("the prompt and stdin both finish a second block after a refused one on the same line", () => {
  const line = "if false then x !! 1; end if; if false then x := 1;";
  const block = line + "\nx := 2;\nend if;";
  assert.ok(magmaIsIncomplete(line));
  assert.ok(!magmaIsIncomplete(block));
  const input = "x := 0;\n" + block + "\nx;";
  const error = `\n>> ${line}\n                   ^\nUser error: !! (a coercion that may change the structure) is not supported yet\n`;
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

test("for x, y in S inside S's own functions: a few levels are translated, more refused in words, never an exponential translation", () => {
  const nested = (n: number) => {
    let set = "[1]";
    for (let k = 1; k <= n; k++) set = `(function() for a${k}, b${k} in ${set} do ; end for; return [1]; end function)()`;
    return `print ${set};`;
  };
  assert.equal(session(nested(4)), "[ 1 ]\n");
  assert.ok(magmaToPython(nested(4)).length < 40000);
  assert.throws(() => magmaToPython(nested(40)), /so many loops for x, y in S inside one another's sets are not supported yet/);
});
