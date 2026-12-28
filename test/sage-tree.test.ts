// The tree of Sage code in the front end and the tools (src/sage-tree.ts): what a cell defines and reads (src/dataflow.ts),
// renaming (src/rename.ts), and %time and %timeit (src/magic-syntax.ts).
//
// The answers follow from the language: R.<x> = v binds R and x, f(x) = e binds f, and x by the var("x") it stands for.
import test from "node:test";
import assert from "node:assert/strict";
import { lowerSage, parseSage } from "../pyparse/src/sage";
import { parse } from "../pyparse/src/index";
import { argumentNames, rawParse } from "../src/sage-tree";
import { analyzeCell } from "../src/dataflow";
import { endsWithSemicolon, expandMagics, codeParser, magicSyntax } from "../src/magic-syntax";
import { renameInCell, renameRedefinitions } from "../src/rename";
import { preparseText } from "../pyparse/src/sage-text";

const nodes = (tree: any, type: string): any[] => {
  const out: any[] = [];
  const walk = (n: any): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(walk);
    if (n._type === type) out.push(n);
    for (const k of Object.keys(n)) if (k !== "_type") walk(n[k]);
  };
  walk(tree);
  return out;
};
const sorted = (s: Iterable<string>) => [...s].sort().join(" ");
const show = (v: any) => JSON.stringify(v, (k, x) => (/lineno|col_offset|^silent$/.test(k) ? undefined : typeof x === "bigint" ? `${x}n` : x));

test("plainIntegers: a whole number is an int constant of its value", () => {
  const big = "7".repeat(5000);
  for (const [typed, value] of [["5", 5n], ["042", 42n], ["00", 0n], ["1_000", 1000n], ["0x1F", 31n], ["0b101", 5n], [big, BigInt(big)]] as const) {
    for (const hoist of [false, true]) {
      const tree = lowerSage(parseSage(`y = ${typed}`), { plainIntegers: true, hoist });
      assert.equal(tree.body.length, 1, typed);
      const c = tree.body[0].value;
      assert.deepEqual([c._type, c.value, c.lineno, c.col_offset, c.end_col_offset], ["Constant", value, 1, 4, 4 + typed.length], typed.slice(0, 20));
    }
  }
  const names = (src: string, opts: any) => sorted(nodes(lowerSage(parseSage(src), opts), "Name").map((n) => n.id));
  assert.equal(names("y = 1.5 + 2j + 3", { plainIntegers: true }), "ComplexNumber RealNumber y");
  assert.equal(names("y = 1.5 + 3", { plainIntegers: true, hoist: true }), ".RealNumber(1.5) .RealNumber(1.5) RealNumber y");
  assert.equal(names("x: Literal[3]", { plainIntegers: true, hoist: true }), "Literal x");
  assert.equal(names("y = 3", {}), "Integer y"); // (off by default)
});

test("rawParse: Python's nodes, at the places typed", () => {
  // (^ is a power in Sage, xor in Python)
  assert.equal(rawParse("a^b", "exec", { sage: true }).body[0].value.op._type, "Pow");
  assert.equal(rawParse("a^b").body[0].value.op._type, "BitXor");
  assert.equal(show(rawParse("x = a**2 + 3", "exec", { sage: true })), show(parse("x = a**2 + 3")));
  const n = nodes(rawParse("s = 'é'; K.<a> = F", "exec", { sage: true }), "Name").find((x) => x.id === "a");
  assert.deepEqual([n.col_offset, n.end_col_offset], [13, 14]); // (bytes)
  assert.throws(() => rawParse("x = 1.5 +* 2", "exec", { sage: true }), (e: any) => e.info.lineno === 1 && e.info.offset === 10);
  assert.throws(() => rawParse("R.<x> = QQ[]"));
  // (a file's numbers are made at its top; in a cell the names would go to the 2)
  assert.throws(() => rawParse("V.<a,b> = QQ^2", "exec", { sage: true }), /must be a name, a call or an index/);
  assert.equal(rawParse("V.<a,b> = QQ^2", "exec", { sage: true, file: true }).body[0].targets[0].id, "V");
  assert.equal(sorted(argumentNames(rawParse("if a:\n  f(x, y) = x\ndef g():\n  h(z) = z\nvar('w')", "exec", { sage: true }))), "x y z");
});

test("dataflow: what a Sage cell defines and reads", () => {
  const cell = (src: string) => {
    const a = analyzeCell(src, "c", { mode: "sage" });
    // (what Sage's syntax itself reads is Sage's)
    const refs = [...a.refs].filter((n) => !["var", "function", "symbolic_expression", "RealNumber", "ComplexNumber", "ellipsis_range", "ellipsis_iter", "__pyjs_magic_api__"].includes(n));
    return `${sorted(a.defs)} | ${sorted(refs)}`;
  };
  for (const [src, want] of [
    ["R.<x> = QQ[]", "R x | QQ"],
    ["K.<a> = NumberField(p)", "K a | NumberField p"],
    ["f(x) = x^2", "f x | "],
    ["f(x) = x^2 + c", "f x | c"],
    ["f(x, y) = x*y\nprint(x + z)", "f x y | print z"],
    ["print(x)\nf(x) = x", "f x | print x"], // (the first x is another cell's)
    ["%time f(x) = x^2", "f x | "],
    ["%time R.<x> = QQ[]", "R x | QQ"],
    ["v = [1..n]", "v | n"],
    ["g = R.0", "g | R"],
    ["y = 1.5e3 + 042", "y | "],
    ["var('u v')\nu + v", "u v | "],
    ["def f(x):\n    return x^k", "f | k"],
    // (the wider values of R.<x> = v, and the wider ranges)
    ["R.<x> = S if c else T", "R x | S T c"],
    ["R.<x>, y = S, f(1)", "R x y | S f"],
    ["R\\\n.<x> = QQ[]", "R x | QQ"],
    ["def g():\n    R.<x> = yield S", "g | S"],
    ["%time R.<x> = S or T", "R x | S T"],
    ["[s:=1..n]", "s | n"],
    ["[1..3, *a, **k]", " | a k"],
    ["f(x) = x,", "f x | "],
    ["f(x) = y := 2", "f x y | "],
    ["g = R.00; h = 5r.0", "g h | R"],
  ]) assert.equal(cell(src), want, src);
  // (x of f(x) = ... yields to an ordinary definition elsewhere; f doesn't, nor R.<x>'s)
  assert.equal(sorted(analyzeCell("f(x) = x^2", "c", { mode: "sage" }).injects ?? []), "x");
  assert.equal(analyzeCell("f(x) = x^2", "c", { mode: "sage" }).injectedBy?.get("x"), "var");
  assert.equal(sorted(analyzeCell("R.<x> = QQ[]", "c", { mode: "sage" }).injects ?? []), "");
  // (the var() that f(x) stands for is no value to show, an expression is)
  assert.equal(analyzeCell("f(x) = x^2", "c", { mode: "sage" }).mayShow, false);
  assert.equal(analyzeCell("f(x) = x^2; f(2)", "c", { mode: "sage" }).mayShow, true);
});

test("rename: each typed place once, what was typed around it kept", () => {
  const all = (src: string, name: string, to = "new") => renameInCell(src, name, to, { mode: "sage" });
  for (const [src, name, want] of [
    ["K.<a> = NumberField(x^2+1); a^2 + 1.50", "a", "K.<new> = NumberField(x^2+1); new^2 + 1.50"],
    ["K.<a> = NumberField(x^2+1); a^2", "K", "new.<a> = NumberField(x^2+1); a^2"],
    ["R.<x, y> = QQ[]  # x and y", "y", "R.<x, new> = QQ[]  # x and y"],
    ["f(x) = x^2 + 1/2", "f", "new(x) = x^2 + 1/2"],
    ["f(x) = x^2 + a", "a", "f(x) = x^2 + new"],
    ["f(x, y) = x^2 + y", "x", "f(new, y) = new^2 + y"],
    ["v = [1..n]; n.0; m.n", "n", "v = [1..new]; new.0; m.n"],
    ["n..n2", "n", null],
    ["v = [n..5, 7..n]", "n", "v = [new..5, 7..new]"],
    ["x: int = 5^2", "x", "new = 5^2; x: int"],
    ["é = 'x'; x^x", "x", "é = 'x'; new^new"],
    ['f"{x^2}"', "x", 'f"{new^2}"'],
    ["y = 1.5", "RealNumber", null], // (reads the name, without a letter of it)
    ["RealNumber = 3", "RealNumber", "new = 3"],
    ["f(x) = x", "var", null],
    ["%autoreload 2\nx^2", "x", "%autoreload 2\nnew^2"],
    ["R.<x> = S if c else T; R.00", "R", "new.<x> = S if c else T; new.00"],
    ["R.<x> = S if c else T", "T", "R.<x> = S if c else new"],
    ["R.<x>, y = S, f(1)\ny", "y", "R.<x>, new = S, f(1)\nnew"],
    ["S.<y> = T\nR.<x> = S or R", "R", "S.<y> = T\nnew.<x> = S or new"],
    ["R\\\n.<x> = QQ[]; R", "R", "new\\\n.<x> = QQ[]; new"],
    ["R.\\\n<x> = QQ[]; x", "x", "R.\\\n<new> = QQ[]; new"],
    ["[s:=1..n]\ns", "s", "[new:=1..n]\nnew"],
    ["[1..3, *a, **k]", "k", "[1..3, *a, **new]"],
    ["f(x) = x,\nf(3)", "f", "new(x) = x,\nnew(3)"],
    ["x = 5\\\n", "x", "new = 5\\\n"],
  ] as [string, string, string | null][]) assert.equal(all(src, name), want, src);
  const later = (src: string, name: string) => renameInCell(src, name, name + "_2", { mode: "sage", from: "definition" });
  for (const [src, name, want] of [
    ["x = x^2 + 1.5", "x", "x_2 = x^2 + 1.5"],
    ["x += 1.5", "x", "x_2 = x; x_2 += 1.5"],
    ["R.<x> = R[]; x + R.0", "R", "R_2.<x> = R[]; x + R_2.0"],
    ["R.<x> = R if c else R[]; R.0", "R", "R_2.<x> = R if c else R[]; R_2.0"],
    ["R.<x> = QQ.extension(x^2 - 2); x^2", "x", "R.<x_2> = QQ.extension(x^2 - 2); x_2^2"],
    ["f(t) = f(t)^2; f(3)", "f", "f_2(t) = f(t)^2; f_2(3)"],
    ["y = 1.5; RealNumber = 3; z = 5", "RealNumber", "y = 1.5; RealNumber_2 = 3; z = 5"],
    ["RealNumber = 3; y = 1.5", "RealNumber", null],
  ] as [string, string, string | null][]) assert.equal(later(src, name), want, src);
});

test("rename: a notebook's cells", () => {
  const cells = (...codes: [string, boolean, boolean, boolean?][]) => codes.map(([code, defines, reads, soft], i) => ({ id: String(i), code, defines, reads, soft }));
  const run = (...codes: [string, boolean, boolean, boolean?][]) => {
    const r = renameRedefinitions(cells(...codes), "x", new Set(["x"]), "sage");
    return r === null ? null : [...r].map(([id, code]) => `${id}: ${code}`);
  };
  assert.deepEqual(run(["x = 1", true, false], ["x = x^2 + 1/2", true, true], ["[1..x]", false, true]), ["1: x_2 = x^2 + 1/2", "2: [1..x_2]"]);
  assert.deepEqual(run(["R.<x> = QQ[]", true, false], ["S.<x> = GF(5)[]", true, false], ["x^2", false, true]), ["1: S.<x_2> = GF(5)[]", "2: x_2^2"]);
  assert.deepEqual(run(["x = 1", true, false], ["x = var('x')", true, false]), ["1: x_2 = SR.var('x')"]);
  // (f(x) = ... binds x itself: below the second definition it can't be told apart; above it nothing changes)
  assert.equal(run(["x = 1", true, false], ["x = 2", true, false], ["f(x) = x^2", true, false, true]), null);
  assert.deepEqual(run(["f(x) = x^2", true, false, true], ["x = 1", true, false], ["x = 2.5", true, false]), ["2: x_2 = 2.5"]);
  // (another argument's name is no obstacle)
  assert.deepEqual(run(["x = 1", true, false], ["x = 2", true, false], ["f(t) = t^x", false, true]), ["1: x_2 = 2", "2: f(t) = t^x_2"]);
  // (var is the notebook's own)
  assert.equal(run(["var(t) = t", false, false], ["x = 1", true, false], ["x = 2", true, false]), null);
});

test("magics: the code of %time and %timeit in Sage's syntax", () => {
  const tree = (src: string) => {
    const t = rawParse(magicSyntax(src, true), "exec", { sage: true });
    expandMagics(t, codeParser(true), true);
    return t;
  };
  const t = tree("%time f(x) = x^2");
  assert.equal(t.body[0]._type, "With");
  assert.deepEqual(t.body[0].body.map((s: any) => s._type), ["Expr", "Assign"]);
  assert.equal(sorted(argumentNames(t)), "x");
  assert.equal(tree("%time 2^5").body.length, 2); // (its value is shown)
  assert.equal(tree("%time 2^5;").body.length, 1);
  for (const src of ["5r;", "042;", "5r.0;", "R.00;", "[1..3, *a];", "x.0; # done", "[1..5];"]) assert.equal(endsWithSemicolon(src, true), true, src);
  for (const src of ["5r", "'a;'", "x # ;"]) assert.equal(endsWithSemicolon(src, true), false, src);
  assert.equal(nodes(tree("%timeit R.<x> = QQ[]"), "FunctionDef").length, 1);
  assert.equal(nodes(tree("%%time\nK.<a> = QQ[]\na^2"), "With").length, 1);
});

test("rename: a name is found by its token, not by its letters", () => {
  // (𝑓 is read as f; the same letters stand in strings, comments and longer words beside it)
  for (const mode of ["sage", "python"] as const) {
    for (const [src, want] of [
      ["𝑓 = 2\nfrom math import pi as 𝑓\nprint(𝑓)", "new = 2\nfrom math import pi as new\nprint(new)"],
      ["from math import factorial as 𝑓\nprint(𝑓(4))", "from math import factorial as new\nprint(new(4))"],
      ["from f import (f # f\n, ff as f)", "from f import (f as new # f\n, ff as new)"],
      ["from m import (a as # f\n 𝑓), b".replace("), b", ", b)"), "from m import (a as # f\n new, b)"],
      ["from m import a as f, ff, c as ff", "from m import a as new, ff, c as ff"],
      ["'f'; import 𝑓; 𝑓", "'f'; import f as new; new"],
      ["import x as f; import f1 as f2", "import x as new; import f1 as f2"],
      ["import f.g", null],
      ['def 𝑓(): return "def f()"\nprint(𝑓())', 'def new(): return "def f()"\nprint(new())'],
      ["𝑓 = 2\ndef 𝑓(): return 1\nprint(𝑓())", "new = 2\ndef new(): return 1\nprint(new())"],
      ["'def f'; f = 1\ndef 𝑓(): pass # def f", "'def f'; new = 1\ndef new(): pass # def f"],
      ["def \\\n  f(): pass\nf()", "def \\\n  new(): pass\nnew()"],
      ["async def 𝑓(): 'def f'", "async def new(): 'def f'"],
      ["@f\nclass 𝑓: 'class f'\n𝑓()", "@new\nclass new: 'class f'\nnew()"],
      ["def g():\n    'global f'; global ff, 𝑓; 𝑓 = 3", "def g():\n    'global f'; global ff, new; new = 3"],
      ["try: pass\nexcept (E) as 𝑓: 'as f:'", "try: pass\nexcept (E) as new: 'as f:'"],
      ["match v:\n    case {'f': 1, **𝑓 , }: f\n    case [a, *𝑓]: f\n    case (1 as 𝑓): f", "match v:\n    case {'f': 1, **new , }: new\n    case [a, *new]: new\n    case (1 as new): new"],
      ["'é𝑓'; f\"{𝑓}é{f}\"", "'é𝑓'; f\"{new}é{new}\""],
      // (Python ends a line at a lone \r, our lines don't: no place is certain)
      ["1\rdef f(): pass", null],
      ["%timeit 𝑓\nf = 1", null],
      ["f = 1\nx: '𝑓' = 3", null],
    ] as [string, string | null][]) assert.equal(renameInCell(src, "f", "new", { mode }), want, `${mode}: ${src}`);
  }
});

test("rename: many names on one line take time in proportion", () => {
  // (eight times the fields in at most twenty times the time, where a scan of the line for each name takes about sixty; the
  // best of a few turns, for a busy machine)
  for (const [what, cell] of [["ASCII", (n: number) => `f"${"{x}".repeat(n)}"`], ["é", (n: number) => `f"é${"{x}".repeat(n)}"`]] as const) {
    let small = Infinity, large = Infinity, good = false;
    for (let turn = 0; turn < 3 && !good; turn++) {
      const time = (n: number) => { const t = performance.now(); assert.equal(renameInCell(cell(n), "x", "x2", { mode: "sage" }), cell(n).replaceAll("x", "x2")); return performance.now() - t; };
      small = Math.min(small, time(8000));
      large = Math.min(large, time(64000));
      good = large < 20 * Math.max(small, 50);
    }
    assert.ok(good, `${what}: ${Math.round(small)} ms for 8,000 fields, ${Math.round(large)} ms for 64,000`);
  }
});
