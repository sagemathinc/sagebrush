import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { mapCode, preparse } from "../src/sagepre";
import { PyScanner } from "../src/py-scan";
import { magicSyntax } from "../src/magic-syntax";
import { helpSyntax } from "../src/help-syntax";
import { renameInCell } from "../src/rename";

// Strings as Python 3.12 and later read them (PEP 701: a replacement field may reuse the quotes around it, and hold
// comments and line breaks), for both preparsers and the other rewriters that share src/py-scan.ts.

const PREPARSER = join(__dirname, "..", "..", "lib", "sagebrush", "preparse.py");
/** The CPython package's preparser on each source, then `each` (Python, of the result s and the row r). */
function python(rows: unknown[], each: string, srcOf = "r"): any {
  const script = "import importlib.util, json, sys, warnings\nwarnings.simplefilter('ignore')\n" +
    "spec = importlib.util.spec_from_file_location('pp', sys.argv[1]); pp = importlib.util.module_from_spec(spec); spec.loader.exec_module(pp)\n" +
    "ENV = {'RealNumber': float, 'Integer': int, 'ComplexNumber': lambda a, b: complex(a, float(b)), 'd': {'k1.5r': 'v'}, 'x': 'X'}\n" +
    `def each(r):\n  s = pp.preparse(${srcOf})\n  return ${each}\n` +
    "print(json.dumps([sys.version_info >= (3, 14), [each(r) for r in json.loads(sys.stdin.buffer.read())]]))\n";
  const r = spawnSync("python3", ["-I", "-X", "utf8", "-c", script, PREPARSER], { input: JSON.stringify(rows), encoding: "utf8", maxBuffer: 1 << 28 });
  assert.equal(r.status, 0, r.stderr.slice(-2000));
  return JSON.parse(r.stdout);
}

// [source, this preparser's text, the CPython package's if it differs (integers, ^)]. Sage 10.10 writes the same but
// for the rows marked "not Sage's" (design/sage-deviations.md).
const REUSED: [string, string, string?][] = [
  // (#15741, #15744, #11577, #10378, #10494)
  [`f"{f"{x}"} {1j=}"`, `f"{f"{x}"} {ComplexNumber(0, '1')=}"`],
  [`f'''{f"{ ":" + str(type(1.5) is float) }":=>8}'''`, `f'''{f"{ ":" + str(type(RealNumber('1.5')) is float) }":=>8}'''`],
  [`f"{"a:b"+str(1.5r)}"`, `f"{"a:b"+str(1.5)}"`],
  [`f"{f"literal 1.5 {2.5}"}"`, `f"{f"literal 1.5 {RealNumber('2.5')}"}"`],
  [`f"{dict(k=y)["k"] + 0r}"`, `f"{dict(k=y)["k"] + 0}"`],
  // text after a string, and strings in strings
  [`f"{"1.5"} 2.5 {3.5}"`, `f"{"1.5"} 2.5 {RealNumber('3.5')}"`],
  [`f"{f"{f"{1.5}"}"} 2.5"`, `f"{f"{f"{RealNumber('1.5')}"}"} 2.5"`],
  [`f'{f'{1.5}'}'`, `f'{f'{RealNumber("1.5")}'}'`],
  [`f"{f"""{1.5}"""}"`, `f"{f"""{RealNumber('1.5')}"""}"`],
  [`f"{f"{1.5=}"=}"`, `f"{f"{RealNumber('1.5')=}"=}"`],
  [`f"{"[1..3]"}" + "a"`, `f"{"[1..3]"}" + "a"`],
  [`f'{"'"} 1.5'`, `f'{"'"} 1.5'`],
  [`f"{1.5:{"{"}>9}"`, `f"{RealNumber('1.5'):{"{"}>9}"`],
  [`f"{x:{"1.5"}} 2.5"`, `f"{x:{"1.5"}} 2.5"`],
  [`f"{f"{1.5r} 1.5r"}"`, `f"{f"{1.5} 1.5r"}"`],
  [`f"{d["7"]^7}"`, `f"{d["7"]^7}"`, `f"{d["7"]**Integer(7)}"`],
  // a line break in a field, escapes, prefixes
  [`f"{\n1.5\n}1.5" + 1.5`, `f"{\nRealNumber('1.5')\n}1.5" + RealNumber('1.5')`],
  [`f"{"\\"1.5"}1.5"`, `f"{"\\"1.5"}1.5"`],
  [`rf"\\{1.5}" + r"\\"1.5"`, `rf"\\{RealNumber('1.5')}" + r"\\"1.5"`],
  [`Rb"{1.5}" + FR"{1.5}{{1.5}}"`, `Rb"{1.5}" + FR"{RealNumber('1.5')}{{1.5}}"`],
  // strings left open: nothing is lost, and the lines after go on
  [`f"{1.5`, `f"{RealNumber('1.5')`],
  [`f"{"1.5`, `f"{"1.5`],
  [`f"1.5{`, `f"1.5{`],
  [`"1.5\n1.5`, `"1.5\nRealNumber('1.5')`],
  [`f"{x:1.5\n1.5`, `f"{x:1.5\nRealNumber('1.5')`],
  [`'''1.5\n1.5`, `'''1.5\n1.5`],
  [`f"{x!"1.5" f"{1.5r}"}" 1.5r`, `f"{x!"1.5" f"{1.5}"}" 1.5`],
  // (not Sage's) a comment in a field is text, and what follows it is code
  [`f"{x # "1.5\n + 1.5}1.5"`, `f"{x # "1.5\n + RealNumber('1.5')}1.5"`],
  // (not Sage's) a t-string's fields are code, and its text is not
  [`t"{1.5}{d["1.5"]} 1.5"`, `t"{RealNumber('1.5')}{d["1.5"]} 1.5"`],
  [`tR'{f'{1.5r}'} 1.5'`, `tR'{f'{1.5}'} 1.5'`],
  // (not Sage's) a word that ends in f is no prefix; a field two format specs deep is code
  [`0r if"{1.5}"else 1r`, `0 if"{1.5}"else 1`],
  [`f"{x:{x:{1.5r}}}"`, `f"{x:{x:{1.5}}}"`],
  // a comment ends at a lone carriage return, as Python ends the line there; a NUL, which Python refuses, stays
  [`# 1.5\r1.5r`, `# 1.5\r1.5`],
  [`"a" \0${"0"}\0 1.5`, `"a" \0${"0"}\0 1.5`],
];

test("preparse: strings that reuse quotes, comments and line breaks in fields, open strings, in both preparsers", () => {
  for (const [src, want] of REUSED) assert.equal(preparse(src), want, src);
  const [, got] = python(REUSED.map(([s]) => s), "s");
  assert.deepEqual(got, REUSED.map(([, want, py]) => py ?? want));
});

// Random nested strings. gen makes an expression whose value is a str, twice: with Sage's raw numbers (1.5r) in its
// code, and the same without the r, plain Python. Its literal text is full of what the preparser would change in code.
type Two = [string, string];
function generator(seed: number, real: boolean, debugs = !real) {
  const rnd = (k: number) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 12) % k; };
  const pick = <T>(xs: T[]): T => xs[rnd(xs.length)];
  const join2 = (...xs: (string | Two)[]): Two => [xs.map((x) => (typeof x === "string" ? x : x[0])).join(""), xs.map((x) => (typeof x === "string" ? x : x[1])).join("")];
  const TEXT = ["1.5", "2.5r", "3r", " ", "[1..3]", "R.0", "2j", "#", "a:b", "!r", "(", "]", "0x1r", "f", "=", "é", "𝐱", ";", "f(x) = 1.5"];
  const num = (): Two => (real && rnd(2) ? ["1.5", "1.5"] : pick<Two>([["1.5r", "1.5"], ["7r", "7"], ["2jr", "2j"], [".5R", ".5"]]));
  // (q: the quotes around; f: braces are doubled; raw)
  const text = (q: string, f: boolean, raw: boolean): string => {
    let s = "";
    for (let n = rnd(4); n > 0; n--) {
      const k = rnd(12);
      if (k === 0) s += pick(q[0] === "'" ? ['"', '" '] : ["'", "' "]);
      else if (k === 1) s += pick(["\\\\", "\\" + q[0], "\\" + (raw ? "d" : "t")]);
      else if (k === 2) s += f ? pick(["{{", "}}", "{{1.5r}}"]) : pick(["{", "}", "{1.5r}"]);
      else if (k === 3 && !raw) s += "\\N{DIGIT ONE}";
      else if (k === 4 && q.length === 3) s += pick(["\n", q[0] + " ", "\n1.5r\n"]);
      else s += pick(TEXT);
    }
    return s;
  };
  const string = (d: number): Two => {
    const q = pick(["'", '"', "'''", '"""']);
    const kind = d > 0 ? pick(["", "r", "u", "f", "f", "f", "F", "rf", "fR", "Rf"]) : pick(["", "R", "f"]);
    const raw = /r/i.test(kind), f = /f/i.test(kind);
    let out = join2(kind + q);
    for (let n = 1 + rnd(3); n > 0; n--) out = join2(out, text(q, f, raw), f && d > 0 ? field(d - 1, q) : "");
    return join2(out, q);
  };
  // (a word before a quote is no prefix; before a prefix it needs a space)
  const glued = (s: Two): Two => (/^['"]/.test(s[0]) ? s : join2(" ", s));
  const space = (): string => pick(["", "", "", " ", "\n", " # it's \"1.5r\" } {\n", " \\\n"]);
  const field = (d: number, q: string): Two => {
    const spec = (level: number): Two => {
      const fill = pick(["*", "=", "#", "1", "!", q[0] === "'" ? '"' : "'", "~"]);
      const width = pick<Two>([["12", "12"], ["{12r}", "{12}"], join2("{", string(0), ":.0}{9", ["r", ""], "}")]);
      return join2(fill, pick(["<", ">", "^"]), level && rnd(3) === 0 ? ["{12r:{1r}}", "{12:{1}}"] : width);
    };
    // (a debug field shows its text: only raw numbers in it, the same in both)
    const [e, debug] = [expr(d), debugs && rnd(5) === 0];
    return join2("{", pick([" ", "\n"]), e, space(), debug ? "=" : "", rnd(4) === 0 ? pick(["!r", "!s", "!a", "!r\n"]) : "", rnd(3) === 0 ? join2(":", spec(1)) : "", "}");
  };
  const expr = (d: number): Two => {
    switch (rnd(d > 0 ? 9 : 4)) {
      case 0: return join2("str(", num(), space(), ")");
      case 1: return ['d["k1.5r"]', 'd["k1.5r"]'];
      case 2: return ["d['k1.5r']", "d['k1.5r']"];
      case 3: return ["x", "x"];
      case 4: return join2("(", expr(d - 1), space(), "+", expr(d - 1), ")");
      case 5: return join2("(lambda y: y)(", expr(d - 1), ")");
      case 6: return join2("(x if", glued(string(0)), "else", glued(string(d - 1)), ")");
      case 7: return join2("{", num(), ": ", expr(d - 1), "}.popitem()[", ["1r", "1"], rnd(2) ? "" : space().replace("\\\n", ""), "]");
      default: return string(d);
    }
  };
  return { rnd, make: (d: number) => string(d), expr };
}

test("preparse: random nested f-strings: literal text never changes, fields are Python's values, in both preparsers and runtimes", () => {
  const rows: Two[] = [];
  let g = generator(701, false);
  for (let n = 0; n < 4000; n++) {
    const [sage, plain] = g.make(1 + (n % 5));
    rows.push([sage, plain]);
    // (the only change is the numbers' r)
    assert.equal(preparse(sage), plain, sage);
  }
  // (and with Sage's own numbers, compared by value)
  g = generator(750, true);
  const real = rows.length;
  for (let n = 0; n < 2000; n++) rows.push(g.make(1 + (n % 5)));
  const mine = rows.map(([sage, plain]) => [sage, plain, preparse(sage)]);
  const [new_, got] = python(mine, "[s, eval(r[1], ENV), eval(s, ENV), eval(r[2], ENV)] if sys.version_info >= (3, 14) else [s, 0, 0, 0]", "r[0]");
  got.forEach(([text, want, py, ts]: string[], i: number) => {
    if (i < real) assert.equal(text, rows[i][1], rows[i][0]);
    assert.equal(py, want, rows[i][0]);
    assert.equal(ts, want, rows[i][0]);
  });
  if (!new_) return; // (python3 before 3.14 can't run them)
  // the TypeScript runtime, in Sage mode, on rows with raw numbers; it shows a debug field as it was typed, so those
  // are apart: the typed text, "=" and the value's repr (without comments, which Python leaves out of the text)
  g = generator(702, false, false);
  const some = Array.from({ length: 400 }, (_, n) => g.make(1 + (n % 5)));
  const fields: Two[] = [];
  while (fields.length < 200) {
    const e = g.expr(1 + (fields.length % 4));
    if (!e[0].includes("#")) fields.push(e);
  }
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--sage", "-"],
    { input: "d = {'k1.5r': 'v'}; x = 'X'\n" + some.map(([s]) => `print(ascii(${s}))\n`).join("") + fields.map(([s]) => `print(ascii(f"""{ ${s}=}"""))\n`).join(""), encoding: "utf8", timeout: 120_000 });
  assert.equal(r.status, 0, r.stderr.slice(-1000));
  const [, want] = python([...some, ...fields].map(([s, p], i) => [s, p, i < some.length]), "ascii(eval(r[1], ENV) if r[2] else ' ' + r[0] + '=' + repr(eval('(' + r[1] + ')', ENV)))", "r[0]");
  assert.deepEqual(r.stdout.split("\n").slice(0, -1), want);
});

test("the scanner on random text: it ends, loses nothing, and both preparsers agree", () => {
  let seed = 312;
  const rnd = (k: number) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 12) % k; };
  const BITS = ["'", '"', "'''", '"""', "{", "}", "{{", "}}", " f'", ' f"', ' rf"', " t'''", " F'''", "\\", "\\N{", "#", "\n", "\r", "\r\n", ":", "!", "!=", "(", ")", "]", "[", ",", "x", " 1.5 ", " 2j ", " 1.5r ", "é", ".."];
  const srcs: string[] = [];
  for (let n = 0; n < 6000; n++) {
    let s = "";
    for (let k = 1 + rnd(24); k > 0; k--) s += BITS[rnd(BITS.length)];
    srcs.push(s);
    const scan = new PyScanner();
    let i = 0;
    for (let steps = 0; i < s.length; steps++) {
      const j = scan.step(s, i);
      assert.ok(j > i || scan.token === "broken", JSON.stringify(s));
      assert.ok(steps <= 2 * s.length, JSON.stringify(s));
      i = j;
    }
    assert.equal(i, s.length, JSON.stringify(s));
    // (only the numbers and ranges are rewritten: the other characters are all there, in order)
    if (!s.includes("..")) {
      const back = preparse(s).replace(/str\(\)\.join\(map\(chr, \[([\d, ]*)\]\)\)/g, (_, c: string) => `'${String.fromCharCode(...c.split(", ").map(Number))}'`)
        .replace(/RealNumber\((['"])1\.5\1\)/g, "1.5").replace(/ComplexNumber\(0, (['"])2\1\)/g, "2j");
      assert.equal(back.replaceAll("1.5r", "1.5"), s.replaceAll("1.5r", "1.5"), JSON.stringify(s));
    }
  }
  const [, py] = python(srcs, "s");
  srcs.forEach((s, i) => assert.equal(py[i], preparse(s), JSON.stringify(s)));
});

test("preparse: linear on 1 MB of f-strings, open ones and deep ones too", () => {
  const big = (s: string) => s.repeat(Math.ceil((1 << 20) / s.length));
  const deep = (n: number) => 'f"{'.repeat(n) + "1r" + '}"'.repeat(n);
  assert.equal(preparse(deep(149)), deep(149).replace("1r", "1"));
  const LIMIT = 10_000 * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1);
  for (const s of [big('x = f"{f"{x["1.5"]}"} 1.5 {1r:>{8r}}"\n'), big('f"{'), big("f'''{"), big("f'{x:"), big('"'), big("{"), big("'\\"), big('f"{x!'),
    'f"{' + big("1.5r + "), 'f"""' + big("{1.5r} 1.5 "), deep(148).replace("1r", big("1.5r, "))]) {
    const t = performance.now();
    assert.ok(preparse(s + " 1").length > s.length / 2);
    assert.ok(performance.now() - t < LIMIT, s.slice(0, 40));
  }
});

test("a {{ after a field in a format spec is text, as in CPython", () => {
  const rows: [string, string][] = [
    ['t"{x:{"a"}{{1.5}}}"', 't"{x:{"a"}{{1.5}}}"'],
    ['f"{x:{1r}{{1.5 {2.5}}}}"', `f"{x:{1}{{1.5 {RealNumber('2.5')}}}}"`],
    // (before the first field it opens one)
    ['f"{x:{{2.5}.pop()}}"', `f"{x:{{RealNumber('2.5')}.pop()}}"`],
    // (each spec has its own first field)
    ['f"{x:{y:{1r}{{1.5}{{2.5}.pop()}}"', `f"{x:{y:{1}{{1.5}{{2.5}.pop()}}"`],
  ];
  const [, py] = python(rows.map(([s]) => s), "s");
  rows.forEach(([s, want], i) => {
    assert.equal(preparse(s), want);
    assert.equal(py[i], want, s);
  });
});

test("a carriage return ends a line, in both preparsers", () => {
  const def = "__tmp__=var(\"t\"); f = symbolic_expression(t).function(t)";
  for (const nl of ["\r", "\n", "\r\n"]) {
    const src = `f(t)=t # c${nl}f(t)=t${nl}P.<x> = QQ[] # d${nl}print(x)`;
    const want = `${def}  # c${nl}${def}${nl}P = QQ[('x',)]; (x,) = P._first_ngens(1) # d${nl}print(x)`;
    assert.equal(preparse(src).replace(/ *#/g, " #"), want.replace(/ *#/g, " #"));
    const [, [py]] = python([src], "s");
    assert.equal(py.replace(/ *#/g, " #"), want.replace(/ *#/g, " #"));
  }
});

test("magics and help lines: linear on 1 MB of unfinished fields and format specs", () => {
  const LIMIT = 10_000 * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1);
  for (const s of ["{x:", "{", "{x:{y}", "{x!r:"]) {
    const src = 'f"' + s.repeat(Math.ceil((1 << 20) / s.length)) + "?%", t = performance.now();
    assert.equal(helpSyntax(src), src);
    assert.equal(magicSyntax(src), src);
    assert.ok(performance.now() - t < LIMIT, s);
  }
});

test("magics, help lines and the renamer read the same strings", () => {
  // (the line after a field that reuses its string's quotes starts a statement; one in a field does not)
  assert.equal(magicSyntax('x = f"{d["("]}"\n%foo a'), 'x = f"{d["("]}"\n__pyjs_magic__("foo", "a")');
  assert.equal(magicSyntax('x = f"{y:\'>3}"\n%foo a'), 'x = f"{y:\'>3}"\n__pyjs_magic__("foo", "a")');
  assert.equal(magicSyntax('x = f"{y\n%foo\n}"'), 'x = f"{y\n%foo\n}"');
  assert.equal(magicSyntax('x = f"{y # "\n}"\n%foo a'), 'x = f"{y # "\n}"\n__pyjs_magic__("foo", "a")');
  // (quotes in a string or a comment open nothing)
  assert.equal(helpSyntax(`x = "'''" # """\nabs?`), `x = "'''" # """\n__pyjs_help__(abs, 1, "abs")`);
  assert.equal(helpSyntax("x = '''\nabs?\n'''\nabs?"), "x = '''\nabs?\n'''\n__pyjs_help__(abs, 1, \"abs\")");
  assert.equal(helpSyntax('x = f"""{f"{"""\nabs?\n"""}"}"""'), 'x = f"""{f"{"""\nabs?\n"""}"}"""');
  for (const mode of ["python", "sage"] as const) {
    const src = 'a = 1\nprint(f"{f"{a!a:a>{a}} a"} a {d["a"]}{a}")';
    assert.equal(renameInCell(src, "a", "b", { mode, from: "all" } as any), 'b = 1\nprint(f"{f"{b!a:a>{b}} a"} a {d["a"]}{b}")', mode);
  }
});

test("mapCode rewrites code and the code in fields, never a string or a comment", () => {
  const f = (s: string) => mapCode(s, (c) => c.replace(/\^/g, "**"));
  assert.equal(f(`x^2 + "a^b" # c^d`), `x**2 + "a^b" # c^d`);
  assert.equal(f(`f"{x^2} ^ {y:{w^2}^5}"`), `f"{x**2} ^ {y:{w**2}^5}"`);
  assert.equal(f("x^2\0"), "x^2\0"); // (Python refuses a NUL)
});
