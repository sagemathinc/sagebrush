// MATLAB functions marked %#jit (src/jit/matlab*.ts, design/jit.md): each program runs compiled and interpreted, and
// must print the same; the report says what was compiled, so that a test can't pass by never compiling.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "../src/compile";
import { matlabToPython } from "../src/matlab";
import { BUILTINS, CONSTANTS, INLINE, TESTS } from "../src/jit/matlab-ops";

const CLI = join(__dirname, "..", "src", "cli.js"), FUZZ = join(__dirname, "..", "..", "scripts", "matlab-jit-fuzz.mjs");

interface Run { out: string; report: string }
function run(file: string, mode: string): Promise<Run> {
  return new Promise((done, fail) => {
    const p = spawn(process.execPath, [CLI, "--matlab", file], { env: { ...process.env, SAGEBRUSH_MATLAB_JIT: mode, SAGEBRUSH_JIT_REPORT: "1" }, timeout: 120_000 });
    let out = "", report = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (report += d));
    p.on("error", fail);
    p.on("close", (code) => done({ out: `${out}[exit ${code}]`, report }));
  });
}
/** Runs a program compiled and interpreted, checks that they agree, and gives the output and the compiled run's report. */
async function both(src: string, mode = "1"): Promise<Run> {
  const dir = mkdtempSync(join(tmpdir(), "matlab-jit-"));
  try {
    const file = join(dir, "prog.m");
    writeFileSync(file, src);
    const [on, off] = await Promise.all([run(file, mode), run(file, "0")]);
    assert.equal(on.out, off.out);
    assert.doesNotMatch(off.report, /compiled, giving/);
    assert.doesNotMatch(on.report, /compiler: /, "an error inside the compiler");
    return on;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const show = "function sh(v)\nfprintf('%s %s:%s\\n', class(v), mat2str(size(v)), sprintf(' %.17g', double(v(:))));\nend\n";
const lines = (r: Run) => r.out.split("\n").slice(0, -1);

test("loops, conditions, indexing and calls: the interpreter's answers, compiled", async () => {
  const cases: [call: string, fn: string, want: string][] = [
    ["s1(10)", "function s = s1(n) %#jit\ns = 0; for k = 1:n, s = s + k; end\nend", "double [1 1]: 55"],
    // (the pragma among the comments before the first statement)
    ["s2(3)", "function s = s2(n)\n% Adds.\n%#jit\ns = 0; for k = n:-1:1, s = 10*s + k; end\nend", "double [1 1]: 321"],
    ["s3(4)", "function s = s3(n) %#jit\ns = 0; for t = 0:0.25:n/4, s = s + t; end\nend", "double [1 1]: 2.5"],
    ["s4([1 2;3 4])", "function s = s4(A) %#jit\ns = A(end) + 10*A(end,1) + 100*A(1,end) + 1000*A(3);\nend", "double [1 1]: 2234"],
    ["s5(3)", "function A = s5(n) %#jit\nA = zeros(n); for i = 1:n, for j = 1:i, A(i,j) = i + 10*j; end, end\nend", "double [3 3]: 11 12 13 0 22 23 0 0 33"],
    ["s6(20)", "function r = s6(n) %#jit\nr = 0; k = 0;\nwhile true\n k = k + 1; if mod(k,2) == 0, continue; end\n if k > n, break; end\n r = r + k;\nend\nend", "double [1 1]: 100"],
    // (a loop variable changed in the body: the next turn takes the range's next value; after the loop it is the last)
    ["s7(3)", "function r = s7(n) %#jit\nr = 0; for k = 1:n, k = 2*k; r = r + k; end, r = r + 100*k;\nend", "double [1 1]: 612"],
    ["s8([1 2 3],[1;2])", "function C = s8(x,y) %#jit\nC = x .* y - x ./ 2 + 1;\nend", "double [2 3]: 1.5 2.5 2 4 2.5 5.5"],
    ["s9(5)", "function b = s9(n) %#jit\nb = true(1,n); b(2) = 0; b(3) = 7; b(4) = false;\nend", "logical [1 5]: 1 0 1 0 1"],
    ["s10(3,-0)", "function r = s10(a,b) %#jit\nr = a / b;\nend", "double [1 1]: -Inf"],
    ["s11([5 6 7])", "function s = s11(v) %#jit\ns = 0; for x = v, s = 10*s + x; end\nend", "double [1 1]: 567"],
    ["s12(-7,3)", "function r = s12(a,b) %#jit\nr = 100*mod(a,b) + rem(a,b);\nend", "double [1 1]: 199"],
    ["s13(4)", "function s = s13(n) %#jit\n[a, b] = s13b(n); if b, s = a; else, s = -a; end\nend\nfunction [x, y] = s13b(n) %#jit\nx = n^2; y = x > 10;\nend", "double [1 1]: 16"],
    ["s14([1 2;3 4])", "function s = s14(A) %#jit\n[m, n] = size(A'); B = A'; s = m*n + numel(A) + B(1,2) + length(A);\nend", "double [1 1]: 13"],
    ["s15(3)", "function r = s15(x) %#jit\nif x > 2 && ~(x > 5) || x == 9, r = 1; elseif x, r = 2; else, r = 3; end\nend", "double [1 1]: 1"],
    ["s16(1)", "function r = s16(x) %#jit\nx(1) = 4; r = x;\nend", "double [1 1]: 4"],
  ];
  const compiled = cases.filter(([c]) => c !== "s16(1)");
  const r = await both(cases.map(([c]) => `sh(${c});`).join("\n") + "\n" + cases.map(([, f]) => f).join("\n") + "\n" + show);
  assert.deepEqual(lines(r), cases.map(([, , w]) => w));
  for (const [c] of compiled) assert.match(r.report, new RegExp(`^${c.split("(")[0]}: 1 compiled calls, 0 interpreted calls, 0 given up$`, "m"));
  assert.match(r.report, /s16: 0 compiled calls, 1 interpreted.*\n.*not compiled: it changes an array's size/);
});

test("integers round and saturate as the interpreter's; arrays grow on assignment", async () => {
  const cases: [call: string, fn: string, want: string][] = [
    // (MathWorks' page on integer arithmetic: to the nearest whole number, a half away from zero, and within the class)
    ["n1(int8(100))", "function r = n1(a) %#jit\nr = [a+a, -a-a, a*0.025, -a*0.025, a/int8(8), a/0, a*0.5e-9];\nend", "int8 [1 7]: 127 -128 3 -3 13 127 0"],
    ["n2(5)", "function r = n2(n) %#jit\nr = zeros(1,n,'uint8'); for k = 1:n, r(k) = 100*k - 150.5; end\nend", "uint8 [1 5]: 0 50 150 250 255"],
    ["n3([1 2 3])", "function s = n3(v) %#jit\ns = int32(0); for k = 1:numel(v), s = s + v(k) / 2; end\nend", "int32 [1 1]: 4"],
    ["n4(uint8([200 100]))", "function s = n4(v) %#jit\nw = v; for k = int32(1):int32(2), w(k) = w(k) + v(k); end, s = double(w(1)) + double(w(2));\nend", "double [1 1]: 455"],
    ["n5(int16(7))", "function r = n5(a) %#jit\nr = [mod(a,4), idivide(a,int16(2)), bitand(a,5), bitshift(a,2), max(a,9.6), intmin('int16'), abs(intmin('int16'))];\nend", "int16 [1 7]: 3 3 5 28 10 -32768 32767"],
    ["n6(4)", "function x = n6(n) %#jit\nx = []; for k = 1:n, x(end+1) = k^2; end, x(7) = 1;\nend", "double [1 7]: 1 4 9 16 0 0 1"],
    ["n7(3)", "function y = n7(n) %#jit\nfor k = 1:n, y(k,2) = k; end\nend", "double [3 2]: 0 0 0 1 2 3"],
    ["n11(-0)", "function r = n11(a) %#jit\nr = [a^-1, a^-3, a^-2, a^-0.5, a.^-1, (-a)^-1, a^3];\nend", "double [1 7]: -Inf -Inf Inf Inf -Inf Inf -0"],
    ["n12(zeros(3,0))", "function x = n12(x) %#jit\nx(3) = 1;\nend", "double [1 3]: 0 0 1"],
    ["n13(zeros(3,0))", "function x = n13(x) %#jit\nx(end+2) = 1; x(end+1) = 4;\nend", "double [1 3]: 0 1 4"],
    ["n14(zeros(3,0))", "function x = n14(x) %#jit\nx(2,1) = 1;\nend", "double [3 1]: 0 1 0"],
    ["n8([1;2])", "function x = n8(x) %#jit\nx(end+1) = 3; x(end+1) = 4;\nend", "double [4 1]: 1 2 3 4"],
    ["n9(40)", "function n = n9(m) %#jit\nx = true(1,2); for k = 1:m, x(end+1) = mod(k,3); end, n = 0; for t = x, if t, n = n + 1; end, end\nend", "double [1 1]: 29"],
  ];
  const r = await both(cases.map(([c]) => `sh(${c});`).join("\n") + "\n" + cases.map(([, f]) => f).join("\n") + "\n" + show);
  assert.deepEqual(lines(r), cases.map(([, , w]) => w));
  for (const [c] of cases) assert.match(r.report, new RegExp(`^${c.split("(")[0]}: 1 compiled calls, 0 interpreted calls, 0 given up$`, "m"));
});

test("integers and growing arrays: the cases a review found", async () => {
  const cases: [call: string, body: string, want: string][] = [
    ["r1(uint8(5))", "r = +x;", "uint8 [1 1]: 5"], ["r2(int8([-128 7]))", "r = +x;", "int8 [1 2]: -128 7"], ["r3(true)", "r = +x;", "double [1 1]: 1"],
    ["r4(-0)", "r = x^int8(-1);", "int8 [1 1]: -128"], ["r5(-0)", "r = 1/bitshift(x,1);", "double [1 1]: Inf"],
    // (a variable without a value has none in its own subscript either: the interpreter's answer, whatever it is)
    ["r6(3)", "y(length(y)+1) = x; r = y;", "Unrecognized function or variable 'y'."], ["r7(3)", "for k = 1:x, r(end+1) = k; end", "double [1 3]: 1 2 3"],
    ["r8(3)", "if x > 5, r = 'abc'; else, r = x; end", "double [1 1]: 3"], ["r9(3)", "r = 'abc';", "char [1 3]: 97 98 99"],
  ];
  const r = await both(cases.map(([c]) => `try, sh(${c}); catch e, disp(e.message); end`).join("\n") + "\n" +
    cases.map(([c, b]) => `function r = ${c.split("(")[0]}(x) %#jit\n${b}\nend\n`).join("") + show);
  assert.deepEqual(lines(r), cases.map(([, , w]) => w));
  for (const n of ["r1", "r2", "r3", "r5", "r7"]) assert.match(r.report, new RegExp(`^${n}: 1 compiled calls, 0 interpreted calls, 0 given up$`, "m"));
});

test("every built-in it compiles, with no argument to four: the interpreter's answer or error", async () => {
  // (the names from the compiler's own table, so that a new one is tested too; numbers, arrays, integers, and a text last)
  const names = [...new Set([...Object.keys(BUILTINS), ...Object.keys(CONSTANTS), ...Object.keys(INLINE), ...Object.keys(TESTS)])];
  assert.ok(names.length > 55, `${names.length} built-ins`);
  const args = [["2.5", "3", "2", "1"], ["[1 -2 3]", "2", "3", "1"], ["int8(7)", "int8(2)", "2", "1"], ["3", "2", "'int32'"], ["int8(7)", "2", "'floor'", "3"], ["2", "'int32'"], ["'int32'"], ["true", "2", "1"]];
  const calls: string[] = [], fns: string[] = [];
  for (const f of names) {
    const seen = new Set<string>();
    for (const a of args) for (let n = 0; n <= a.length; n++) {
      const list = a.slice(0, n).join(", ");
      if (seen.has(list)) continue;
      seen.add(list);
      const g = `t${fns.length}`;
      calls.push(`try, fprintf('${f} ${n}: '); sh(${g}()); catch e, disp(e.message); end`);
      fns.push(`function r = ${g}() %#jit\nr = ${f}(${list});\nend`);
    }
  }
  const r = await both(calls.join("\n") + "\n" + fns.join("\n") + "\n" + show);
  assert.equal(lines(r).filter((l) => /^\w+ \d: /.test(l)).length, calls.length);
  const compiled = new Set([...r.report.matchAll(/^t(\d+): 1 compiled calls/gm)].map((m) => /\nr = (\w+)/.exec(fns[+m[1]])![1]));
  assert.deepEqual(names.filter((f) => !compiled.has(f)), []);
});

test("arguments keep their values, and outputs are arrays of their own", async () => {
  const r = await both(`A = [1 2 3]; [B, C] = g(A); B(1) = 50; sh(A); sh(B); sh(C);
D = h(A); D(2) = 7; sh(A); sh(D);
E = k(A); E(3) = 9; sh(A);
function [X, Y] = g(X) %#jit
X(2) = 20; Y = X; Y(3) = 30;
end
function X = h(X) %#jit
end
function Z = k(X) %#jit
Z = X; Z(1) = Z(1) + 1;
end
${show}`);
  assert.deepEqual(lines(r), ["double [1 3]: 1 2 3", "double [1 3]: 50 20 3", "double [1 3]: 1 20 30", "double [1 3]: 1 2 3", "double [1 3]: 1 7 3", "double [1 3]: 1 2 3"]);
  assert.equal(r.report.match(/: 1 compiled calls, 0 interpreted/g)?.length, 3);
});

test("what the compiled code gives up on, the interpreter answers: errors, growth, complex results, unset variables", async () => {
  const f = (name: string, body: string, params = "x") => `function r = ${name}(${params}) %#jit\n${body}\nend\n`;
  const calls = ["range([1 2 3])", "zero([1 2 3])", "half([1 2 3])", "grow([1 2 3])", "root(-4)", "pw(-8)", "unset(-1)", "never(0)", "nan(NaN)", "sizes([1 2 3])", "fails(3)", "missing()"];
  const r = await both(calls.map((c) => `try, sh(${c}); catch e, disp(e.message); end`).join("\n") + "\n" +
    f("range", "r = 0; for k = 1:4, r = r + x(k); end") + f("zero", "r = 0; for k = 0:2, r = r + x(k); end") + f("half", "r = x(1.5);") +
    f("grow", "for k = 1:5, x(k,2) = k; end, x(16) = 1; r = x;") + f("root", "r = sqrt(x);") + f("pw", "r = x^(1/3);") +
    f("unset", "if x > 0, y = 1; end, r = y;") + f("never", "for k = 1:x, end, r = k;") + f("nan", "if x, r = 1; else, r = 2; end") +
    f("sizes", "r = x + [1 2];") + f("fails", "r = x; if x > 2, error('too big: %d', x); end") + f("missing", "r = x + 1;") + show);
  assert.match(r.out, /Index exceeds the number of array elements/);
  assert.match(r.out, /grow array along ambiguous dimension/);
  assert.match(r.out, /double \[0 0\]:/);
  assert.match(r.out, /too big: 3/);
  // (each was compiled, and gave its call back: but missing, whose argument is never there)
  for (const c of calls.slice(0, -1)) assert.match(r.report, new RegExp(`^${c.split("(")[0]}: 0 compiled calls, 1 interpreted calls, 1 given up$`, "m"));
});

test("a function that keeps giving up is left to the interpreter", async () => {
  const r = await both("s = 0; for k = 1:20, s = s + numel(g([1 2], k)); end, sh(s);\nfunction x = g(x, k) %#jit\nx = k; for c = [1 2;3 4], x = x + 1; end\nend\n" + show);
  assert.match(r.report, /^g: 0 compiled calls, 20 interpreted calls, 4 given up$/m);
});

test("what is not compiled is refused with a reason, and runs as written", async () => {
  const bodies: Record<string, [string, RegExp]> = {
    prints: ["r = x", /a statement that prints/], cells: ["c = {x}; r = c{1};", /a cell array/], text: ["s = 'a'; r = double(s);", /text/],
    field: ["s.a = x; r = s.a;", /a structure or a cell array/], sw: ["switch x, case 1, r = 1; otherwise, r = 2; end", /a switch statement/],
    tr: ["try, r = x; catch, r = 0; end", /a try statement/], hand: ["f = @(t) t + 1; r = f(x);", /a function handle/], gl: ["global G; G = x; r = G;", /a global variable/],
    outer: ["r = other(x);", /a call of other, which is not marked/], prod: ["A = [x 1;1 x]; A = A*A; r = A(1);", /a matrix product/], rec: ["if x < 1, r = 0; else, r = x + rec(x-1); end", /recursion/],
    slice: ["A = [x 1 2]; r = A(:); r = r(3);", /an index of a whole row or column/], un: ["r = constructor(x);", /a call of constructor/],
  };
  const names = Object.keys(bodies);
  const r = await both(names.map((n) => `try, sh(${n}(3)); catch e, disp(e.message); end`).join("\n") + "\n" +
    names.map((n) => `function r = ${n}(x) %#jit\n${bodies[n][0]}\nend\n`).join("") + "function r = other(x)\nr = 2*x;\nend\n" + show);
  for (const n of names) assert.match(r.report, new RegExp(`^${n}: 0 compiled calls.*(\\n  .*)*not compiled: .*${bodies[n][1].source}`, "m"), n);
});

test("only marked functions are compiled", async () => {
  const src = (mark: string) => `sh(f(3));\nfunction r = f(n)\n${mark}\nr = 0; for k = 1:n, r = r + k; end\nend\n` + show;
  await Promise.all(["", "% jit", "%#jitter", "% %#jit", "r = 1; %#jit"].map(async (mark) => assert.equal((await both(src(mark))).report.trim(), "", mark)));
  assert.match((await both(src("%#jit"))).report, /^f: 1 compiled/);
  assert.match((await both(src(""), "force")).report, /^f: 1 compiled/m);
});

test("a built-in's name taken by a function of the program's is that function", async () => {
  const r = await both("sh(f(-3));\nfunction r = f(x) %#jit\nr = abs(x);\nend\nfunction r = abs(x) %#jit\nr = 100 + x;\nend\n" + show);
  assert.deepEqual(lines(r), ["double [1 1]: 97"]);
});

test("names, & and | in a value, and ans: as the interpreter has them", async () => {
  const bodies: [name: string, call: string, body: string][] = [
    // (the value of a statement alone is ans)
    ["a1", "a1(3)", "ans = 1; abs(x+1); r = ans;"],
    // (& and | short-circuit in a condition only, not in the value of && or ||, even inside a condition)
    ["a2", "a2([1 2 3])", "r = (1 | x(10)) && 1;"], ["a3", "a3([1 2 3])", "r = ~(0 & x(10)) || 0;"],
    ["a4", "a4([1 2 3])", "r = 0; if ((1 | x(10)) && 1) == 1, r = 1; end"], ["a5", "a5([1 2 3])", "r = 0; if (1 | x(10)) && 1, r = 1; end"],
    // (an assignment that never runs makes its name a variable all the same)
    ["a6", "a6(-1)", "if x > 0, r = 1; return; pi = 4; end, r = pi;"],
    // (a function of the file, and a variable of its name)
    ["a7", "a7(3)", "r = other(x) + 1; other = 2; r = r*other;"],
    ["a8", "a8(3)", "for k = 1:x, if k == 2, w = [k k]; end, end, r = w(1);"], ["a9", "a9(3)", "for k = 1:x, r = k; end"],
  ];
  const r = await both(bodies.map(([, c]) => `try, sh(${c}); catch e, disp(e.message); end`).join("\n") + "\n" +
    bodies.map(([n, , b]) => `function r = ${n}(x) %#jit\n${b}\nend\n`).join("") + "function r = other(x) %#jit\nr = x;\nend\n" + show);
  assert.deepEqual(lines(r), ["double [1 1]: 4", "Index exceeds the number of array elements. Index must not exceed 3.", "Index exceeds the number of array elements. Index must not exceed 3.",
    "Index exceeds the number of array elements. Index must not exceed 3.", "double [1 1]: 1", "Unrecognized function or variable 'pi'.", "Unrecognized function or variable 'other'.", "double [1 1]: 2", "double [1 1]: 3"]);
  for (const n of ["a5", "a8", "a9"]) assert.match(r.report, new RegExp(`^${n}: 1 compiled calls, 0 interpreted calls, 0 given up$`, "m"));
});

test("a long function with many variables set on some paths only compiles in time", async () => {
  const n = 100, each = (f: (k: number) => string) => Array.from({ length: n }, (_, k) => f(k)).join("\n");
  const r = await both(`t = tic; y = f(${n}); s = toc(t); sh(y); if s > 10, disp(s); end
function r = f(x) %#jit
${each((k) => `if x > ${k}, v${k} = ${k}; end`)}
r = 0;
${each((k) => `if x > ${k}, r = r + v${k}; end`)}
end
${show}`);
  assert.deepEqual(lines(r), [`double [1 1]: ${(n * (n - 1)) / 2}`]);
  assert.match(r.report, /^f: 1 compiled calls, 0 interpreted calls, 0 given up$/m);
});

test("names of its own and the count of arguments, and assignments in code that never runs", async () => {
  // (nargin alone is the count, though a function has the name; a loop makes every name its body assigns a variable)
  const bodies: [name: string, body: string, want: string][] = [
    ["b1", "r = nargin;", "double [1 1]: 1"], ["b2", "r = nargout;", "double [1 1]: 1"], ["b3", "x + 1; r = ans;", "double [1 1]: 5"], ["b4", "r = nargin();", "double [1 1]: 7"],
    ["b5", "for k = 1:x, r = pi; break; pi(2) = 3; end", "Unrecognized function or variable 'pi'."],
    ["b6", "if x < 0, return; try, pi(2) = 3; catch q, end, end, r = pi;", "Unrecognized function or variable 'pi'."],
    ["b7", "if x < 0, return; switch x, case 1, pi = 3; end, end, r = pi;", "Unrecognized function or variable 'pi'."],
    ["b8", "if x < 0, return; try, x = 1; catch pi, end, end, r = pi;", "Unrecognized function or variable 'pi'."],
    ["b9", "if x < 0, return; global pi, end, r = pi;", "double [0 0]: "],
  ];
  const r = await both(bodies.map(([n]) => `try, sh(${n}(4)); catch e, disp(e.message); end`).join("\n") + "\n" +
    bodies.map(([n, b]) => `function r = ${n}(x) %#jit\n${b}\nend\n`).join("") + ["nargin", "nargout", "ans"].map((f, k) => `function r = ${f}() %#jit\nr = ${k + 7};\nend\n`).join("") + show);
  assert.deepEqual(lines(r), bodies.map(([, , w]) => w));
  assert.match(r.report, /^b1: 1 compiled calls/m);
});

test("empty arrays of any width take no time", async () => {
  const r = await both("sh(e1(1e15)); sh(e2(1e15)); sh(e3(1e15));\nfunction r = e1(n) %#jit\nA = zeros(0,n); r = size(A',1);\nend\nfunction r = e2(n) %#jit\nA = zeros(0,n); r = size(A+zeros(0,1),2);\nend\nfunction r = e3(n) %#jit\nA = zeros(0,n); B = A; B = -B; r = size(B,2) + numel(B);\nend\n" + show);
  assert.deepEqual(lines(r), Array(3).fill("double [1 1]: 1000000000000000"));
  for (const n of ["e1", "e2", "e3"]) assert.match(r.report, new RegExp(`^${n}: 1 compiled calls, 0 interpreted calls, 0 given up$`, "m"));
});

test("many outputs, and outputs of two classes", async () => {
  const outs = (n: number) => Array.from({ length: n }, (_, k) => `x${k}`), many = (n: number) => `function [${outs(n).join(",")}] = m${n}(x) %#jit\n${outs(n).map((o, k) => `${o} = x + ${k};`).join(" ")}\nend\n`;
  const r = await both([16, 17].map((n) => `[${outs(n).join(",")}] = m${n}(2); sh(x${n - 1});`).join("\n") + `
for k = [1 3], [a, b] = two(k); sh(a); sh(b); [a, b] = early(k); sh(a); sh(b); sh(either(k)); end
function [a, b] = two(x) %#jit
if x > 2, a = true; else, a = 2.5; end, b = x;
end
function [a, b] = early(x) %#jit
a = x; b = 1; if x > 2, b = true; a = 1; return; end
end
function a = either(x) %#jit
if x > 2, a = true; else, a = 2.5; end
end
` + many(16) + many(17) + show);
  assert.deepEqual(lines(r), ["17", "18", "2.5", "1", "1", "1", "2.5"].map((x) => `double [1 1]: ${x}`).concat("logical [1 1]: 1", "double [1 1]: 3", "double [1 1]: 1", "logical [1 1]: 1", "logical [1 1]: 1"));
  assert.match(r.report, /^m16: 1 compiled/m);
  assert.match(r.report, /^either: 2 compiled/m);
  assert.match(r.report, /^m17: 0 compiled.*\n.*not compiled: more than 16 outputs/m);
});

test("long expressions, and calls through many functions", async () => {
  const plus = "+1".repeat(3000), chain = (k: number, n: number) => `function r = c${n}_${k}(x) %#jit\nr = ${k === n ? "abs(x)" : `c${n}_${k + 1}(x) + 1`};\nend\n`;
  const r = await both(`sh(long(1)); sh(some(1)); for k = 1:3, sh(c30_0(-1)); end, sh(c70_0(-1));
function r = long(x) %#jit
r = (x${plus})${plus};
end
function r = some(x) %#jit
r = x${"+1".repeat(200)};
end
` + [30, 70].map((n) => Array.from({ length: n + 1 }, (_, k) => chain(k, n)).join("")).join("") + show);
  assert.deepEqual(lines(r), [6001, 201, 31, 31, 31, 71].map((x) => `double [1 1]: ${x}`));
  assert.match(r.report, /^long: 0 compiled.*\n.*not compiled: an expression or statement nested too deeply/m);
  assert.match(r.report, /^some: 1 compiled/m);
  assert.match(r.report, /^c30_0: 3 compiled calls, 0 interpreted/m);
  assert.match(r.report, /^c70_0: 0 compiled.*\n.*calls nested too deeply/m);
});

test("a function's relied-on names are checked once each, however many calls lead to them", async () => {
  const time = async (n: number) => {
    const src = `f0(1); t = tic; for k = 1:300, f0(1); end, fprintf(2, 'time %g\\n', toc(t));\n` + Array.from({ length: n + 1 }, (_, k) => `function r = f${k}(x) %#jit\nr = ${k === n ? "abs(x)" : `f${k + 1}(x) + 1`};\nend\n`).join("");
    return Number(/time (\S+)/.exec((await both(src)).report)![1]);
  };
  // (300 calls: each checked 98,302 names when a callee's were added at every use)
  assert.ok((await time(15)) < 2);
});

test("arguments it does not take are named in the report", async () => {
  const args: [string, string][] = [["single(3)", "class single"], ["int64(3)", "class int64"], ["2+1i", "a complex number"], ["'ab'", "text"], ["ones(2,2,2)", "3 dimensions"], ["{1}", "a cell array"]];
  const r = await both(args.map(([a], k) => `y = g${k}(${a}); disp(class(y));`).join("\n") + "\n" + args.map((_, k) => `function r = g${k}(x) %#jit\nr = x;\nend\n`).join(""));
  args.forEach(([, what], k) => assert.match(r.report, new RegExp(`^g${k}: 0 compiled calls, 1 interpreted calls, 0 given up\\n  not compiled x1: .*(${what})`, "m")));
});

test("a NaN is a NaN wherever it is moved (its bits are not promised)", async () => {
  // (a signalling one from typecast; the interpreter's own answer for its bits varies from run to run)
  const fns = ["r = [v(1) v(2)];", "r = zeros(1,2); r(1) = v(2);", "r = v(2);", "r = v; r(1) = v(2);", "r = v';", "r = -v;", "r = v + 1;", "y = v(2); r = [y; y];", "r = v; r(int8(1)) = v(2);", "r = []; r(2) = v(2);", "r = v; r(1) = double(v(2));"];
  const r = await both(`x = typecast(uint32([13 2146959360 42 2146435072]), 'double');\n` + fns.map((_, k) => `fprintf(' %g', n${k}(x)); disp(' ');`).join("\n") + "\n" + fns.map((b, k) => `function r = n${k}(v) %#jit\n${b}\nend\n`).join(""));
  assert.match(r.out, /^ NaN NaN/);
  fns.forEach((_, k) => assert.match(r.report, new RegExp(`^n${k}: 1 compiled`, "m")));
});

test("idivide takes its four rounding options and no other text", async () => {
  const how = ["fix", "floor", "ceil", "round", "constructor", "toString", "__proto__", "hasOwnProperty", ""];
  const r = await both(how.map((_, k) => `try, sh(d${k}(int8(-7))); catch e, disp(e.message); end`).join("\n") + "\n" + how.map((h, k) => `function r = d${k}(x) %#jit\nr = idivide(x, int8(2), '${h}');\nend\n`).join("") + show);
  assert.deepEqual(lines(r).slice(0, 4), ["-3", "-4", "-3", "-4"].map((x) => `int8 [1 1]: ${x}`));
  assert.equal(lines(r).filter((l) => /rounding option must be/.test(l)).length, how.length - 4);
  assert.match(r.report, /^d3: 1 compiled/m);
});

test("two outputs of the same value stay two variables", async () => {
  // (numbers and arrays; a loop with an if, where each may change alone afterwards)
  const r = await both(`sh(one(6)); sh(sum2(6)); sh(arrays([1 2 3]));
function r = one(n) %#jit
r = 0; hi = 0;
for i = 1:n
  [lo, hi] = same(i);
  if mod(i, 2) == 0, lo = lo + 10; end
  if i > 4, hi = -hi; end
  r = 100*r + lo - hi;
end
end
function s = sum2(n) %#jit
s = 0; for i = 1:n, [a, b] = same(i); s = s + a + b; end
end
function r = arrays(v) %#jit
r = 0;
for i = 1:3, [a, b] = same(v); a(i) = 50; if i > 1, b(1) = 7; end, r = 1000*r + a(1) + b(1) + b(i) + v(i); end
end
function [a, b] = same(x) %#jit
a = x; b = x;
end
${show}`);
  assert.deepEqual(lines(r)[1], "double [1 1]: 42");
  for (const f of ["one", "sum2", "arrays"]) assert.match(r.report, new RegExp(`^${f}: 1 compiled calls, 0 interpreted calls, 0 given up$`, "m"));
});

test("the names of a file's functions are given once: a file twice as long translates to twice as much", async () => {
  const file = (n: number) => Array.from({ length: n }, (_, k) => `function y = f${k}(x) %#jit\n  y = x + ${k % 7};\nend\n`).join("");
  const size = (n: number) => matlabToPython(file(n), "x.m", { file: true }).length;
  assert.ok(size(800) < 2.1 * size(400), `${size(400)} and ${size(800)} characters`);
  // (each of two files calls its own function g, also when the other file's marks come between)
  const dir = mkdtempSync(join(tmpdir(), "matlab-jit-"));
  try {
    const path = (n: string, k: number) => `function y = ${n}(x) %#jit\n  y = 0;\n  for i = 1:x\n    y = y + g(i);\n  end\nend\nfunction y = g(x) %#jit\n  y = ${k}*x;\nend\n`;
    writeFileSync(join(dir, "a1.m"), path("a1", 2));
    writeFileSync(join(dir, "a2.m"), path("a2", 3));
    writeFileSync(join(dir, "prog.m"), `disp([a1(4) p(4) a2(4) a1(5) p(5)])\nfunction y = p(x) %#jit\n  y = g(x);\n  for i = 1:2, y = y + g(i); end\nend\nfunction y = g(x) %#jit\n  y = 100*x;\nend\n`);
    const r = await run(join(dir, "prog.m"), "1");
    assert.equal(r.out.trim(), "20   700    30    30   800\n[exit 0]");
    for (const f of ["a1", "a2", "p"]) assert.match(r.report, new RegExp(`^${f}: [12] compiled calls, 0 interpreted calls`, "m"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a file whose first marked function is nested: the others still call the file's own functions", async () => {
  // (a nested function's mark runs when its parent is called, after the marks of the functions below it)
  const nested = (name: string, call: string) => `function y = ${name}(x)\n  function z = inner(t) %#jit\n    z = t;\n  end\n  y = ${call}(inner(x));\nend\n`;
  const rest = `function y = compute(x) %#jit\n  y = abs(x);\nend\nfunction y = abs(x) %#jit\n  y = x + 100;\nend\nfunction y = double2(x) %#jit\n  y = twice(x);\nend\nfunction y = twice(x) %#jit\n  y = 2*x;\nend\n`;
  const dir = mkdtempSync(join(tmpdir(), "matlab-jit-"));
  try {
    writeFileSync(join(dir, "wrapper.m"), nested("wrapper", "compute") + rest);
    writeFileSync(join(dir, "wrapper2.m"), nested("wrapper2", "double2") + rest);
    writeFileSync(join(dir, "path.m"), "disp([wrapper(-3) wrapper2(-3) wrapper(-3)])\n");
    writeFileSync(join(dir, "own.m"), `disp([own1(-3) own2(-3) own1(-3)])\n${nested("own1", "compute")}${nested("own2", "double2")}${rest}`);
    for (const f of ["path.m", "own.m"]) {
      const [on, off] = await Promise.all([run(join(dir, f), "1"), run(join(dir, f), "0")]);
      assert.equal(on.out.trim(), "97    -6    97\n[exit 0]", f);
      assert.equal(off.out, on.out, f);
      for (const g of ["compute", "double2"]) assert.match(on.report, new RegExp(`^${g}: [12] compiled calls, 0 interpreted calls`, "m"), f);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("random programs: compiled and interpreted agree", async () => {
  let compiled = 0;
  await Promise.all([1, 2, 3, 4, 5, 6].map(async (seed) => {
    const src = spawnSync(process.execPath, [FUZZ, String(seed), "8", ...(seed % 2 ? ["int"] : [])], { encoding: "utf8" }).stdout;
    const { report } = await both(src);
    compiled += report.match(/compiled, giving/g)?.length ?? 0;
  }));
  assert.ok(compiled > 50, `${compiled} signatures compiled`);
});

test("a function defined again in a later cell, on the same line: calls and a caller compiled before run the new one", async () => {
  // (each marked function keeps the tree it was made from, and a compiled caller its callee: nothing is looked up by line)
  const f = (n: number) => `function s = f(a) %#jit\n  s = 0;\n  for k = 1:numel(a)\n    s = s + ${n};\n  end\nend\n`;
  const g = "function y = g(a) %#jit\n  y = 0;\n  for i = 1:1\n    y = f(a);\n  end\nend\n";
  const cells = [f(1) + g, f(2), f(3) + g, f(4).replace(" %#jit", ""), "if true\nend\n" + f(5), f(6) + g];
  const script = `const { notebookSession } = require(${JSON.stringify(join(__dirname, "..", "src", "notebook-session.js"))});
(async () => {
  let id = 0, out = "";
  const s = notebookSession(m => { if (m.stream || m.error) out += m.text ?? JSON.stringify(m); }, { captureStreams: true }); await s.ready;
  for (const code of ["a = ones(1, 1500);", ...${JSON.stringify(cells)}.flatMap(c => [c, "fprintf('%d ', [f(a) f(a) g(a) g(a)] / 1500);"])]) await s.handle({ id: ++id, code, matlab: true });
  process.stdout.write(out, () => process.exit(0));
})();`;
  for (const mode of ["1", "0"]) {
    const r = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", env: { ...process.env, SAGEBRUSH_MATLAB_JIT: mode, SAGEBRUSH_JIT_REPORT: "1" } });
    assert.equal(r.stdout.trim(), "1 1 1 1 2 2 2 2 3 3 3 3 4 4 4 4 5 5 5 5 6 6 6 6", r.stderr);
    if (mode === "1") assert.match(r.stderr, /^g: [1-9]\d* compiled calls/m);
  }
});
