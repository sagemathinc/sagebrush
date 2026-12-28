// The tree of Sage code in the front end and the tools (src/sage-tree.ts): what a cell defines and reads (src/dataflow.ts),
// renaming (src/rename.ts), %time and %timeit (src/magic-syntax.ts), and Sage examples as Python (web/agents/om/search.ts).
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
import { pyExample } from "../web/agents/om/search";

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

test("a Sage example as Python", () => {
  for (const [sage, python] of [
    ["factor(2^10 - 1)", "factor(2**10 - 1)"],
    ["5 ^^ 3", "5 ^ 3"],
    ["1/2 + 1/3", "QQ(1)/2 + QQ(1)/3"],
    ["x^(1/2)", "x**(QQ(1)/2)"],
    ["1/2/3", "QQ(1)/2/3"],
    ["2*3/4", "QQ(2*3)/4"],
    ["(1+2)/4", "(QQ(1+2))/4"],
    ["2^-1", "QQ(2)**-1"],
    ["n/2 + 6//4", "n/2 + 6//4"],
    ["1_000 + 0x1F + 042", "1_000 + 0x1F + 42"],
    ["12.factor()", "Integer(12).factor()"],
    ["(2^5+1).factor()", "(Integer(2**5+1)).factor()"],
    ["R.<x> = QQ[]", "R = QQ['x']; (x,) = R._first_ngens(1)"],
    ["R.<x> = QQ[]; (x^2/3).parent()", "R = QQ['x']; (x,) = R._first_ngens(1); (x**2/3).parent()"],
    ["N(1.5)", "N(RealNumber('1.5'))"],
    ["[1..5]", "(ellipsis_range(1,Ellipsis,5))"],
    ["f(x) = x^2", '__tmp__=var("x"); f = symbolic_expression(x**2).function(x)'],
    ["f(x) = 1/2", '__tmp__=var("x"); f = symbolic_expression(QQ(1)/2).function(x)'],
    ["5r/2r", "5/2"],
    // (not a statement: the signs and numbers alone)
    ["for n in [1..3]: print(n^2", "for n in (ellipsis_range(1,Ellipsis,3)): print(n**2"],
    ["print(1/2, 042, 3%1/2", "print(QQ(1)/2, 42, 3%1/2"],
    ["print('a^b')", "print('a^b')"],
    // (a power -n of a whole number is exact, whatever n is)
    ["2^-3, RR(2^-30)", "QQ(2)**-3, RR(QQ(2)**-30)"],
    ["2^-n", "QQ(2)**-n"],
    ["2^(-3)", "QQ(2)**(-3)"],
    ["(1+2)^-n", "(QQ(1+2))**-n"],
    ["x^2^-1", "x**QQ(2)**-1"],
    ["1/2^-1", "1/QQ(2)**-1"],
    ["2^^-1", "2^-1"],
    ["2r^-1", "2**-1"],
    ["RR(2^-30", "RR(QQ(2)**-30"],
    // (with what the text took on since: names in the last part, *a in ranges, 5r.0, line ends as typed)
    ["R.<x> = S if c else f(1/2)", "R = S if c else f(QQ(1)/2, names=('x',)); (x,) = R._first_ngens(1)"],
    ["R.<x> = S or 5", "R = S or Integer(5, names=('x',)); (x,) = R._first_ngens(1)"],
    ["[1..3, *[1/2]]", "(ellipsis_range(1,Ellipsis,3, *[QQ(1)/2]))"],
    ["5r.0 + 1", "5.0 + 1"],
    ["1/2\r\n2^-1\r\n", "QQ(1)/2\r\nQQ(2)**-1\r\n"],
    ["9".repeat(5000), `Integer('${"9".repeat(5000)}')`], // (Python reads no number so long)
  ]) assert.equal(pyExample(sage), python, sage);
});
