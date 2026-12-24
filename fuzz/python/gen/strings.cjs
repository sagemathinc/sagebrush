"use strict";
// The strings domain of the Python differential fuzzer (fuzz/python/README.md): str, bytes and bytearray. Each statement
// is one check, `P(lambda: expression)`, which prints the value's repr or the exception's type and text, so the checks
// of a program are independent: a differing line is its own minimal program.
const { mulberry32, pick } = require("./files.cjs");

const S = ["''", "'a'", "'abc'", "'Hello World'", "'  pad\\t'", "'a,b,,c'", "'aXbXc'", "'\\n'", "'one\\ntwo\\r\\nthree\\r'", "'x\\x0by\\x0cz\\x1cw\\x85v\\u2028u'",
  "'stra\\xdfe'", "'\\u0130stanbul'", "'\\ufb01x'", "'\\u039f\\u03a3 \\u03a3a\\u03a3'", "'e\\u0301'", "'\\U0001f600x'", "'\\U00010400'", "'123'", "'-12'", "'\\u0663\\u0664'", "'\\xb2'", "'\\u2167'",
  "'a\\xa0b\\u3000c'", "'__x__'", "'a_b1'", "'1a'", "'class'", "'TITLE case\\'s'", "'%s'", "'{}'", "'{0!r:>5}'", "'\\x00\\x7f'", "'aaa'", "'abcabc'", "'0x1F'", "'1_000'", "' 7 '", "'nan'", "'1e5'", "'\\ud800'", "'\\u01c5'", "'\\xe9'"];
const B = ["b''", "b'a'", "b'abc'", "b'Hello World'", "b'  pad\\t'", "b'a,b,,c'", "b'\\n\\r\\nx\\r'", "b'\\xff\\xfe'", "b'\\xc3\\xa9'", "b'aaa'", "b'abcabc'", "b'123'", "b'\\x00\\x7f'", "b'x\\x0by\\x0cz'", "bytearray(b'abc')", "bytearray(b'')", "bytearray(b'a b')", "b'6162'", "b'%d'", "b'\\xe2\\x82'", "b'+AGE-'", "b'\\xa0\\xc0b\\x85'", "b'\\xb5\\xe0Z\\xb2'", "b'A\\x1cb\\x1fC'", "b'Ab Cd'", "bytearray(b'\\xe9A')"];
const N = ["0", "1", "2", "3", "5", "-1", "-2", "-9", "10", "None", "True"];
const CH = ["' '", "'x'", "'\\u20ac'", "'ab'", "''", "b' '", "'0'"];
const BCH = ["b' '", "b'x'", "b'ab'", "b''", "' '", "bytearray(b'0')"];
const NUM = ["0", "1", "-1", "7", "255", "-255", "1234567", "10**20", "-10**20", "2**63", "True", "0.0", "-0.0", "1.5", "-2.25", "1e100", "1e-7", "123456.789", "float('inf')", "float('nan')", "0.1", "1e16", "2.5", "3+4j", "-1.5j"];
const ENC = ["'utf-8'", "'ascii'", "'latin-1'", "'utf-16'", "'utf-16-le'", "'utf-32-be'", "'utf-8-sig'", "'cp1252'", "'utf-7'", "'unicode_escape'", "'raw_unicode_escape'", "'idna'", "'punycode'", "'UTF8'", "'nope'"];
const ERR = ["'strict'", "'ignore'", "'replace'", "'backslashreplace'", "'xmlcharrefreplace'", "'surrogateescape'", "'surrogatepass'", "'namereplace'", "'bad'"];
const NOARG = ["upper", "lower", "title", "capitalize", "swapcase", "casefold", "strip", "lstrip", "rstrip", "split", "rsplit", "splitlines", "isalpha", "isdigit", "isdecimal", "isnumeric", "isalnum", "isspace", "isupper", "islower", "istitle", "isidentifier", "isprintable", "isascii"];
const BNOARG = ["upper", "lower", "title", "capitalize", "swapcase", "strip", "lstrip", "rstrip", "split", "rsplit", "splitlines", "isalpha", "isdigit", "isalnum", "isspace", "isupper", "islower", "istitle", "isascii", "hex", "copy"];
const FINDS = ["find", "rfind", "index", "rindex", "count", "startswith", "endswith"];

const FLAG = (r) => (r() < 0.4 ? pick(r, ["-", "+", " ", "#", "0", "-0", "+0", "#0"]) : "");
const W = (r) => (r() < 0.5 ? pick(r, ["1", "5", "8", "12", "*"]) : "");
const PR = (r) => (r() < 0.4 ? pick(r, [".", ".0", ".1", ".3", ".10", ".*"]) : "");
const pct = (r, conv) => {
  const w = W(r), p = PR(r), stars = [w, p].filter((x) => x.includes("*")).map(() => pick(r, ["3", "-4", "0", "6"]));
  return [`%${FLAG(r)}${w}${p}${pick(r, conv)}`, stars];
};
const spec = (r) => `${r() < 0.4 ? pick(r, ["", "*", "0", "\\u20ac", " "]) + pick(r, ["<", ">", "^", "="]) : ""}${r() < 0.3 ? pick(r, ["+", "-", " "]) : ""}${r() < 0.1 ? "z" : ""}${r() < 0.2 ? "#" : ""}${r() < 0.2 ? "0" : ""}${r() < 0.5 ? pick(r, ["1", "6", "12"]) : ""}${r() < 0.25 ? pick(r, [",", "_"]) : ""}${r() < 0.4 ? "." + pick(r, ["0", "1", "3", "10"]) : ""}${r() < 0.75 ? pick(r, ["s", "d", "b", "o", "x", "X", "c", "e", "E", "f", "F", "g", "G", "n", "%", "q"]) : ""}`;
const idx = (r) => (r() < 0.75 ? `${r() < 0.7 ? pick(r, N) : ""}:${r() < 0.7 ? pick(r, N) : ""}${r() < 0.4 ? ":" + pick(r, ["1", "2", "-1", "-2", "0", "3"]) : ""}` : pick(r, N));
const val = (r) => (r() < 0.6 ? pick(r, NUM) : pick(r, S));
const tup = (xs) => `(${xs.join(", ")}${xs.length === 1 ? "," : ""})`;
const two = (r, X) => `${pick(r, X)}`;
const range2 = (r) => (r() < 0.5 ? "" : r() < 0.5 ? `, ${pick(r, N)}` : `, ${pick(r, N)}, ${pick(r, N)}`);

const OPS = [
  ["str-method", 14, (r) => `${pick(r, S)}.${pick(r, NOARG)}()`],
  ["bytes-method", 8, (r) => `${pick(r, B)}.${pick(r, BNOARG)}()`],
  ["str-find", 8, (r) => `${pick(r, S)}.${pick(r, FINDS)}(${r() < 0.85 ? pick(r, S) : r() < 0.5 ? tup([pick(r, S), pick(r, S)]) : pick(r, B)}${range2(r)})`],
  ["bytes-find", 5, (r) => `${pick(r, B)}.${pick(r, FINDS)}(${r() < 0.7 ? pick(r, B) : r() < 0.5 ? pick(r, ["97", "256", "-1"]) : r() < 0.5 ? tup([pick(r, B), pick(r, B)]) : pick(r, S)}${range2(r)})`],
  ["index", 8, (r) => `${r() < 0.6 ? pick(r, S) : pick(r, B)}[${idx(r)}]`],
  ["split", 7, (r) => `${pick(r, S)}.${pick(r, ["split", "rsplit"])}(${pick(r, ["None", ...CH, "'\\n'", "','", "'a'"])}${r() < 0.5 ? ", " + (r() < 0.3 ? "maxsplit=" : "") + pick(r, ["0", "1", "2", "-1"]) : ""})`],
  ["bytes-split", 4, (r) => `${pick(r, B)}.${pick(r, ["split", "rsplit"])}(${pick(r, ["None", ...BCH, "b','"])}${r() < 0.5 ? ", " + pick(r, ["0", "1", "2", "-1"]) : ""})`],
  ["partition", 3, (r) => (r() < 0.6 ? `${pick(r, S)}.${pick(r, ["partition", "rpartition"])}(${pick(r, S)})` : `${pick(r, B)}.${pick(r, ["partition", "rpartition"])}(${pick(r, B)})`)],
  ["splitlines", 2, (r) => `${r() < 0.6 ? pick(r, S) : pick(r, B)}.splitlines(${pick(r, ["True", "False", "keepends=True", "1", "'x'"])})`],
  ["replace", 6, (r) => (r() < 0.65 ? `${pick(r, S)}.replace(${pick(r, S)}, ${pick(r, S)}${r() < 0.4 ? ", " + (r() < 0.4 ? "count=" : "") + pick(r, N) : ""})` : `${pick(r, B)}.replace(${pick(r, B)}, ${pick(r, B)}${r() < 0.4 ? ", " + pick(r, N) : ""})`)],
  ["strip", 5, (r) => (r() < 0.65 ? `${pick(r, S)}.${pick(r, ["strip", "lstrip", "rstrip", "removeprefix", "removesuffix"])}(${r() < 0.1 ? "None" : pick(r, S)})` : `${pick(r, B)}.${pick(r, ["strip", "lstrip", "rstrip", "removeprefix", "removesuffix"])}(${r() < 0.1 ? "None" : pick(r, B)})`)],
  ["justify", 5, (r) => (r() < 0.7 ? `${pick(r, S)}.${pick(r, ["ljust", "rjust", "center"])}(${pick(r, ["0", "5", "8", "13", "-3", "2.0"])}${r() < 0.6 ? ", " + pick(r, CH) : ""})` : `${pick(r, B)}.${pick(r, ["ljust", "rjust", "center"])}(${pick(r, ["0", "5", "8", "13"])}${r() < 0.6 ? ", " + pick(r, BCH) : ""})`)],
  ["zfill", 3, (r) => `${pick(r, [...S, ...B, "'+5'", "b'-5'"])}.${r() < 0.6 ? "zfill" : "expandtabs"}(${pick(r, ["0", "3", "8", "1", "-1"])})`],
  ["join", 3, (r) => (r() < 0.7 ? `${pick(r, S)}.join(${pick(r, [pick(r, S), `[${pick(r, S)}, ${pick(r, S)}]`, `[${pick(r, S)}, 1]`, `[${pick(r, B)}]`, "5", `(c for c in ${pick(r, S)})`])})` : `${pick(r, B)}.join([${pick(r, B)}, ${pick(r, r() < 0.8 ? B : S)}])`)],
  ["encode", 8, (r) => `${pick(r, S)}.encode(${pick(r, ENC)}${r() < 0.6 ? ", " + pick(r, ERR) : ""})`],
  ["decode", 8, (r) => `${pick(r, B)}.decode(${pick(r, ENC)}${r() < 0.6 ? ", " + pick(r, ERR) : ""})`],
  ["percent", 10, (r) => {
    const [f, stars] = pct(r, ["s", "r", "a", "d", "i", "u", "x", "X", "o", "c", "e", "E", "f", "F", "g", "G", "%", "q"]);
    return `'<${f}>' % ${tup([...stars, val(r)])}`;
  }],
  ["bytes-percent", 4, (r) => {
    const [f, stars] = pct(r, ["s", "b", "a", "r", "d", "x", "c", "f", "g", "%"]);
    return `b'<${f}>' % ${tup([...stars, r() < 0.5 ? pick(r, NUM) : pick(r, B)])}`;
  }],
  ["percent-map", 2, (r) => `${pick(r, ["'%(a)s'", "'%(a)5d|%(b)s'", "'%(a)'", "'%(a'", "'%(c)s'", "'%s %(a)s'", "'%%'", "'%'", "'%s'", "'%s %s'", "'x'"])} % ${pick(r, ["{'a': 1, 'b': 'z'}", "1", "()", "(1,)", "(1, 2)", "'q'", "[1]", "{}"])}`],
  ["format", 14, (r) => `format(${val(r)}, '${spec(r)}')`],
  ["str-format", 5, (r) => `${pick(r, ["'{}'", "'{0}{1}'", "'{}{0}'", "'{a}'", "'{a!r}'", "'{0[0]}'", "'{0.real}'", "'{!s:>6}'", "'{:{}}'", "'{{}}'", "'{'", "'}'", "'{0!x}'", "'{a[k]}'", "'{2}'", "'{:>{w}}'", "'{!r}{!a}'", "'{0.x}'", "'{a:'", "'{[0]}'", "'{-1}'", "'{ }'"])}.format(${pick(r, [val(r), `${val(r)}, ${val(r)}`, `a=${val(r)}`, `${val(r)}, a={'k': 1}, w=7`, "5, 9", "[1, 2]", ""])})`],
  ["f-string", 4, (r) => `f'{${val(r).replace(/'/g, '"')}${pick(r, ["", "!r", "!s", "!a", "="])}${r() < 0.6 ? ":" + spec(r) : ""}}'`],
  ["number-text", 9, (r) => `${pick(r, ["int", "float", "complex", "int", "float"])}(${pick(r, [pick(r, S), pick(r, B), "'1_0'", "'_1'", "'1__0'", "'+ 1'", "'0b11'", "'1.5e3'", "'.5'", "'5.'", "'1e'", "'Infinity'", "'-nan'", "'1+2j'", "'(1-2j)'", "'1 + 2j'", "'\\u0661.5'", "'0777'", "'inf'"])}${r() < 0.15 ? ", " + pick(r, ["0", "2", "8", "16", "36", "1", "37"]) : ""})`],
  ["convert", 7, (r) => `${pick(r, ["repr", "ascii", "str", "len", "list", "ord", "bool", "sorted", "set", "min", "bytes", "bytearray", "tuple", "chr", "bin"])}(${r() < 0.55 ? pick(r, S) : r() < 0.7 ? pick(r, B) : pick(r, NUM)})`],
  ["make", 4, (r) => pick(r, [`bytes.fromhex(${pick(r, ["'61 62'", "'6'", "'zz'", "' 61'", "'61\\n62'", "b'6162'", "'\\u0666'"])})`, `bytes([${pick(r, N)}, ${pick(r, ["255", "256", "97"])}])`, `bytes(${pick(r, N)})`, `str(${pick(r, B)}, ${pick(r, ENC)})`, `${pick(r, B)}.hex(${pick(r, ["':'", "'-', 2", "':', -2", "b':'", "''", "'ab'", "sep=' '"])})`, `str.maketrans(${pick(r, ["'ab', 'xy'", "'ab', 'x'", "{'a': None, 98: 'zz'}", "'a', 'b', 'c'", "{'ab': 1}"])})`, `chr(${pick(r, ["97", "0x110000", "-1", "0xd800", "0x1f600", "'a'"])})`])],
  ["translate", 3, (r) => (r() < 0.6 ? `${pick(r, S)}.translate(${pick(r, ["{97: 'X', 98: None}", "str.maketrans('abc', 'xyz', 'l')", "{97: 0x110000}", "{97: 1.5}", "'abc'", "[None] * 200"])})` : `${pick(r, B)}.translate(${pick(r, ["None, b'a'", "bytes(range(256))", "b'x'", "None", "bytes(range(256)), delete=b'b'"])})`)],
  ["compare", 6, (r) => `${pick(r, S)} ${pick(r, ["==", "<", ">=", "in", "not in", "+", "!="])} ${r() < 0.85 ? pick(r, S) : pick(r, B)}`],
  ["bytes-compare", 4, (r) => `${pick(r, B)} ${pick(r, ["==", "<", ">=", "in", "+", "!="])} ${r() < 0.85 ? pick(r, B) : pick(r, ["97", "300", pick(r, S)])}`],
  ["repeat", 2, (r) => `${pick(r, [...S, ...B])} * ${pick(r, ["0", "2", "-1", "3", "1.0", "True"])}`],
  ["bytearray", 7, (r) => {
    const v = pick(r, ["", "abc", "a,b", "hello"]);
    return `M(bytearray(b'${v}'), lambda x: ${pick(r, [`x.append(${pick(r, ["65", "256", "'a'"])})`, `x.extend(${pick(r, [pick(r, B), "[1, 2]", "'ab'", "[300]", "x"])})`, `x.insert(${pick(r, N)}, 66)`, `x.pop(${pick(r, ["", "0", "-1", "9"])})`, "x.reverse()", `x.remove(${pick(r, ["97", "1", "'a'"])})`, "x.clear()", `x.__setitem__(slice(${pick(r, N)}, ${pick(r, N)}), ${pick(r, B)})`, `x.__setitem__(slice(None, None, 2), ${pick(r, B)})`, `x.__delitem__(slice(${pick(r, N)}, ${pick(r, N)}))`, `x.__setitem__(${pick(r, N)}, ${pick(r, ["65", "-1", "256"])})`, `x.__iadd__(${pick(r, [pick(r, B), "'a'", "[1]"])})`, `x.__imul__(${pick(r, ["2", "0", "-1"])})`])})`;
  }],
];

const PRELUDE = `def P(f):
    try:
        v = f()
    except Exception as e:
        print(type(e).__name__ + ':', ascii(str(e)))
    else:
        print(type(v).__name__, ascii(sorted(v, key=repr)) if type(v) is set else ascii(v))
def M(x, f):
    try:
        r = f(x)
    except Exception as e:
        r = type(e).__name__ + ': ' + str(e)
    return x, r
# a value or its error
if 0:
    print('missing')`;

function program(seed) {
  const r = mulberry32(seed);
  const total = OPS.reduce((s, o) => s + o[1], 0);
  const lines = [PRELUDE];
  for (let i = 0; i < 60; i++) {
    let x = r() * total, op = OPS[0];
    for (const o of OPS) {
      if ((x -= o[1]) < 0) {
        op = o;
        break;
      }
    }
    lines.push(`P(lambda: ${op[2](r)})`);
  }
  return lines.join("\n") + "\n";
}

module.exports = { program, OPS: OPS.map(([name, weight]) => ({ name, weight })) };

if (require.main === module) {
  const a = process.argv[2];
  if (a === "--ops") console.log(JSON.stringify(module.exports.OPS));
  else process.stdout.write(program(Number(a)));
}
