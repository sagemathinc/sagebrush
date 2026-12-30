// Magma rows: a program run through the command line as a session (the loader's own row file).
import { test, assert, WALL, CLI } from "./_shared";

test("a Magma program on stdin prints its values and goes on after an error (test/magma/ row file)", () => {
  const { spawnSync } = require("node:child_process");
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: 'print 2 + 3;\nx := 1 div 0;\nprint "AFTER";\n', encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^5\n/);
  assert.match(r.stdout, /Division by zero/);
  assert.match(r.stdout, /AFTER\n$/);
});

// #3496: each prompt (or cell) is translated on its own, so a call through a variable an earlier input assigned was
// said at the statement's start, not at its "(" as in one translation of the same lines (Magma 2.18 puts it at "(")
test("a call through a variable an earlier input assigned is located at its '(' (#3496)", () => {
  const { magmaToPython, MagmaSyntaxError, MagmaSession } = require("../../src/magma");
  const located = (py: string) => /_m\._call\w*\(1, 2,/.test(py);
  // (without a session, as before; with one, as one translation would)
  assert.equal(located(magmaToPython("f(1, 2);", "<stdin>", { recover: "session" })), false);
  const s = new MagmaSession(), b = s.bindings;
  magmaToPython("f := ChangeRing;", "<stdin>", { recover: "session", session: s });
  assert.equal(b.get("f"), "var");
  assert.deepEqual(s.touched, ["f"]);
  assert.equal(located(magmaToPython("f(1, 2);", "<stdin>", { recover: "session", session: s })), true);
  // (a function defined later is the user's own again; the number of its arguments is checked at the "(")
  magmaToPython("function f(x) return x; end function;", "<stdin>", { recover: "session", session: s });
  assert.equal(b.get("f"), "fn");
  assert.equal(located(magmaToPython("f(1, 2);", "<stdin>", { recover: "session", session: s })), true);
  // (an input that doesn't translate, a cell's syntax error, runs nothing and leaves the bindings as they were)
  assert.throws(() => magmaToPython("k := ChangeRing; f := 1; k(;", "<cell>", { session: s }), MagmaSyntaxError);
  assert.equal(b.has("k"), false);
  assert.equal(b.get("f"), "fn");
  // (a parameter of an earlier function is not a top-level binding)
  magmaToPython("function p(y) return y(1); end function;", "<cell>", { session: s });
  assert.equal(b.has("y"), false);
});

// (PR #8963's review: a statement a session drops for its bad syntax binds nothing, in one input as across inputs)
test("a Magma statement dropped for bad syntax doesn't make a variable's name a function's (#3496)", () => {
  const { magmaToPython, MagmaSession } = require("../../src/magma");
  const located = (py: string, line: number) => new RegExp(`_m\\._call\\w*\\(${line}, 2,`).test(py);
  assert.equal(located(magmaToPython("q := ChangeRing;\nfunction q(x) return x; end procedure;\nq(1, 2);", "<stdin>", { recover: "session" }), 3), true);
  const s = new MagmaSession();
  magmaToPython("q := ChangeRing;", "<stdin>", { recover: "session", session: s });
  magmaToPython("function q(x) return x; end procedure;", "<stdin>", { recover: "session", session: s });
  assert.equal(s.bindings.get("q"), "var");
  assert.equal(located(magmaToPython("q(1, 2);", "<stdin>", { recover: "session", session: s }), 1), true);
});

// (PR #8963's review: what an input binds is checked against what ran, magmaSessionRan; a name deleted is forgotten,
// so a long session's bindings hold only what is assigned)
test("a Magma session's bindings are what ran: a deleted name is forgotten (#3496)", () => {
  const { magmaToPython, MagmaSession } = require("../../src/magma");
  const { magmaSessionRan } = require("../../src/magma-session");
  const s = new MagmaSession();
  // (main: a namespace with only what ran; none of these assignments survive)
  const main: any = { __name__: "__main__" };
  for (let k = 0; k < 4000; k++) {
    magmaToPython(`temporary${k} := 1; delete temporary${k};`, "<cell>", { session: s });
    magmaSessionRan(s, main);
  }
  assert.equal(s.bindings.size, 0);
  // (a name deleted at a later input is forgotten too)
  magmaToPython("w := 1;", "<cell>", { session: s });
  main.w = 1;
  magmaSessionRan(s, main);
  assert.equal(s.bindings.get("w"), "var");
  magmaToPython("delete w;", "<cell>", { session: s });
  delete main.w;
  magmaSessionRan(s, main);
  assert.equal(s.bindings.has("w"), false);
  // (a definition that didn't run leaves the name a variable's: the last test here, through a notebook session)
});

test("the Magma prompt and notebook cells locate a call through an earlier input's variable at its '(' (#3496)", async () => {
  const { spawnSync } = require("node:child_process");
  const inputs = ["q := hom< Integers() -> Integers() | x :-> x >;", "Q := Rationals();", "q(Q);", "f := ChangeRing;", "f(1,2);"];
  if (spawnSync("sh", ["-c", "command -v script"]).status === 0) {
    // (the interactive prompt, in a pseudo-terminal: each line its own input)
    const r = spawnSync("script", ["-qfec", `exec '${process.execPath}' '${CLI}' --magma`, "/dev/null"],
      { input: inputs.join("\n") + "\nquit;\n", encoding: "utf8", timeout: WALL(60000), env: { ...process.env, TERM: "dumb" } });
    assert.equal(r.status, 0, r.stderr);
    const out = r.stdout.replace(/\r/g, "");
    assert.match(out, /\n>> q\(Q\);\n {4}\^\nRuntime error in map application: Element is not in the domain of the map\n/, out);
    assert.match(out, /\n>> f\(1,2\);\n {4}\^\nRuntime error in 'ChangeRing': Bad argument types\n/, out);
  }
  const { notebookSession } = require("../../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  for (let i = 0; i < inputs.length; i++) await s.handle({ id: i + 1, code: inputs[i], magma: true });
  const out = (id: number) => msgs.filter((m) => m.id === id && m.stream === "stdout").map((m) => m.text).join("");
  assert.match(out(3), /line 1, column 2:\n>> q\(Q\);\n {4}\^\n/, out(3));
  assert.match(out(5), /line 1, column 2:\n>> f\(1,2\);\n {4}\^\n/, out(5));
});

// (PR #8963's review: a redefinition that didn't run, or was dropped or rejected, leaves q the map Magma still has)
test("the Magma prompt and notebook cells locate a call through a map an unrun redefinition left alone (#3496)", async () => {
  const { spawnSync } = require("node:child_process");
  const setup = ["q := hom< Integers() -> Integers() | x :-> x >;", "Q := Rationals();"];
  const err = /\n>> q\(Q\);\n {4}\^\nRuntime error in map application: Element is not in the domain of the map\n/g;
  if (spawnSync("sh", ["-c", "command -v script"]).status === 0) {
    const inputs = [...setup, "function q(x) return x; end procedure;", "q(Q);", "if false then function q(x) return x; end function; end if;", "q(Q);",
      "function q(x) return nosuchname; end function;", "q(Q);"];
    const r = spawnSync("script", ["-qfec", `exec '${process.execPath}' '${CLI}' --magma`, "/dev/null"],
      { input: inputs.join("\n") + "\nquit;\n", encoding: "utf8", timeout: WALL(60000), env: { ...process.env, TERM: "dumb" } });
    assert.equal(r.status, 0, r.stderr);
    const out = r.stdout.replace(/\r/g, "");
    assert.equal(out.match(err)?.length, 3, out);
  }
  const { notebookSession } = require("../../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  const cells = [...setup, 'error "stop"; function q(x) return x; end function;', "q(Q);"];
  for (let i = 0; i < cells.length; i++) await s.handle({ id: i + 1, code: cells[i], magma: true });
  const out = (id: number) => msgs.filter((m) => m.id === id && m.stream === "stdout").map((m) => m.text).join("");
  assert.match(out(3), /Runtime error: stop/, out(3));
  assert.match(out(4), /line 1, column 2:\n>> q\(Q\);\n {4}\^\n/, out(4));
});

// Magma 2.18-5. A comma-separated print is one entry: $1 replays the line, but in $2 + $1
// only its first value participates, so after "8 7" the sum is 8 + 8.
function previousValues(input: string) {
  const { spawnSync } = require("node:child_process");
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
}

test("Magma previous values follow expression statements and print, skipping assignments", () => {
  const input = [
    "2+3;", "$1;", "$1 * 10;", "7; 8;", "$1, $2;", "$2 + $1;", "x := 5;", "$1;",
    "print 11;", "$1;", "[1,2,3];", "#$1;", "Factorization(12);", "$1[1];",
  ];
  assert.equal(previousValues(input.join("\n") + "\n"),
    "5\n5\n50\n7\n8\n8 7\n16\n16\n11\n11\n[ 1, 2, 3 ]\n3\n[ <2, 2>, <3, 1> ]\n<2, 2>\n");
});

test("Magma previous values keep three top-level results, including multiple values and snapshots", () => {
  const input = [
    "$1;", "2;", "$2;", "3; 4; 5;", "$4;", "$3;", "9, 6;", "$1;", "a,b := $1;", "a+b;",
    "print 4, 7;", "$1, $2;", "$1+1;", "Maximum([3,7,4]);", "$1;", "a := [1,2]; a; a[1] := 8; $1;",
    "procedure p() print 101; end procedure;", "p();", 'printf "x\\n";', "$1;", "$0;", "$0001;", "$32768;",
  ];
  assert.equal(previousValues(input.join("\n") + "\n"), [
    "", ">> $1;", "   ^", "Runtime error: Previous value number (1) should be in the range [1 .. 0]", "",
    "2", "", ">> $2;", "   ^", "Runtime error: Previous value number (2) should be in the range [1 .. 1]", "",
    "3", "4", "5", "", ">> $4;", "   ^", "Runtime error: Previous value number (4) should be in the range [1 .. 3]", "",
    "3", "9 6", "9 6", "15", "4 7", "4 7 15", "5", "7 2", "7 2", "[ 1, 2 ]", "[ 1, 2 ]", "101", "x", "[ 1, 2 ]",
    "", ">> $0;", "     ^", "User error: Illegal $0", "[ 1, 2 ]",
    "", ">> $32768;", "        ^", "User error: $ value too high", "",
  ].join("\n"));
});

test("Magma previous values copy recalled containers, allow discarded results and track loop prints", () => {
  const input = [
    "R := recformat< a >; r := rec< R | >; [1,2]; r`a := $1; r`a[1] := 9; $1;",
    "Factorization(12); F, _ := $1; F;",
    "9; for i in [1..2] do print i; end for; $1;",
    "function F(:x := [0]) x[1] := 99; return x; end function; [1,2]; t := F(:x := $1); $1;",
  ];
  assert.equal(previousValues(input.join("\n") + "\n"), [
    "[ 1, 2 ]", "[ 1, 2 ]",
    "[ <2, 2>, <3, 1> ]", "[ <2, 2>, <3, 1> ]",
    "9", "1", "2", "2",
    "[ 1, 2 ]", "[ 1, 2 ]", "",
  ].join("\n"));
  assert.match(previousValues("Factorization(12); _, sign := $1;\n"), /assigning hidden results from a previous print/);
});

test("Magma previous values persist across separately translated notebook cells", async () => {
  const { notebookSession } = require("../../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  await s.handle({ id: 1, code: "7; 8;", magma: true });
  await s.handle({ id: 2, code: "$1, $2;", magma: true });
  await s.handle({ id: 3, code: "$2 + $1;", magma: true });
  const out = (id: number) => msgs.filter((m) => m.id === id && m.stream === "stdout").map((m) => m.text).join("");
  assert.equal(out(2), "8 7\n");
  assert.equal(out(3), "16\n");
});

test("a session keeps the names of unresolved forwards only, and a later input resolves one", async () => {
  const { magmaToPython, MagmaSyntaxError, MagmaSession } = require("../../src/magma");
  const { magmaSessionRan } = require("../../src/magma-session");
  const s = new MagmaSession();
  for (let k = 0; k < 20; k++) {
    magmaToPython(`forward v${k}; delete v${k};`, "<cell>", { session: s });
    magmaSessionRan(s, {});
    assert.throws(() => magmaToPython(`forward w${k}; w${k}(;`, "<cell>", { session: s }), MagmaSyntaxError);
  }
  assert.equal(s.forwards.size, 0);
  const { notebookSession } = require("../../src/notebook-session");
  const msgs: any[] = [];
  const n = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await n.ready;
  const cells = ["forward a, b; g := func<k | a(k)>;", "a := 5;", "a := func<k | k + 1>; g(1);", "a := 7; g(1), a; b;"];
  for (const [k, code] of cells.entries()) await n.handle({ id: k + 1, code, magma: true });
  const out = (id: number) => msgs.filter((m) => m.id === id && (m.stream === "stdout" || m.stream === "stderr")).map((m) => m.text).join("");
  assert.equal(out(1), "");
  assert.match(JSON.stringify(msgs.filter((m) => m.id === 2)), /Forward declared variable must be resolved to a user(?: |\\n)+program/);
  assert.equal(out(3), "2\n");
  assert.equal(out(4), "2 7\nUnresolved user program\n");
});

test("a recursive function saved from an earlier cell goes on calling itself after a later cell defines another", () => {
  const { spawnSync } = require("node:child_process");
  const { magmaToPython } = require("../../src/magma");
  const cells = [
    `f := function(n) if n eq 0 then return "first"; end if; return $$(n - 1); end function; g := f;`,
    `function h(n) if n eq 0 then return "own name"; end if; return h(n - 1); end function; k := h;`,
    `f := function(n) if n eq 0 then return "second"; end if; return $$(n - 1); end function; f(2); g(2); k(2);`,
  ].map((c) => magmaToPython(c));
  const r = spawnSync(process.execPath, [CLI, "-c", `for s in ${JSON.stringify(cells)}:\n    exec(s, globals())\n`], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.stdout, "second\nfirst\nown name\n", r.stderr);
});

test("a procedure and a function saved from an earlier cell keep their references and their names in errors after a later cell", () => {
  const { spawnSync } = require("node:child_process");
  const { magmaToPython } = require("../../src/magma");
  const cells = [
    `procedure P(n, ~a) if n eq 0 then a := 7; error "stop"; end if; $$(n - 1, ~a); end procedure;`,
    `function H(x) return x; end function;`,
    `u := 0; try P(1, ~u); catch e print u; end try;`,
    `q := function(x) return 1/x; end function;`,
    `r := function(y) return y; end function; r(3);`,
    `q(0);`,
  ].map((c) => magmaToPython(c));
  const r = spawnSync(process.execPath, [CLI, "-c", `for s in ${JSON.stringify(cells)}:\n    exec(s, globals())\n`], { encoding: "utf8", timeout: WALL(60000) });
  assert.match(r.stdout, /^7\n3\n\nq\(\n    x: 0\n\)\n/, r.stderr);
});
