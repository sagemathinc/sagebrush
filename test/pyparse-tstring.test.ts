import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "../pyparse/src/index";

// Interpolation.str of a t-string field: the expression's text as written, trailing whitespace included;
// a debug field ("=") drops only that "=" and the whitespace after it (#6548). Expected values are what
// CPython 3.14.10's ast.parse gives for the same source.

const strOf = (src: string): string[] =>
  parse(src, "eval").body.values.filter((v: any) => v._type === "Interpolation").map((v: any) => v.str);

const CASES: [string, string][] = [
  ['t"{x +  y = }"', "x +  y "],
  ['t"{ x = !r}"', " x "],
  ['t"{x\t= }"', "x\t"],
  ['t"{x  }"', "x  "],
  ['t"{x}"', "x"],
  ['t"{x=:>3}"', "x"],
  ['t"{x == y}"', "x == y"],
  ['t"{x==y=}"', "x==y"],
  ['t"{x=}"', "x"],
  ['t"{ x=}"', " x"],
  ['t"{ x }"', " x "],
  ['t"{x = :>3}"', "x "],
  ['t"{x !r}"', "x "],
  ['t"{x :>3}"', "x "],
  ['t"{x=!r:>3}"', "x"],
  ['t"{x  =  }"', "x  "],
  ['t"{x=  !s}"', "x"],
  ['t"{x=\t!r}"', "x"],
  ['t"{x != y }"', "x != y "],
  ['t"{(x:=1) }"', "(x:=1) "],
  ['t"{x\t}"', "x\t"],
  ['t"{x\f}"', "x\f"],
  ['t"""{x\n}"""', "x\n"],
  ['t"""{x\n= }"""', "x\n"],
  ['t"""{x =\n}"""', "x "],
  ['t"""{x # c\n}"""', "x \n"],
  ['t"""{x = # c\n}"""', "x "],
  ['t"""{x # c\n= }"""', "x \n"],
  // a line continuation after the debug "=" goes with it; one before it stays
  ["t'{x=\\\n}'", "x"],
  ["t'{x=\\\n!r}'", "x"],
  ["t'{x=\\\n:>3}'", "x"],
  ["t'{x = \\\n }'", "x "],
  ["t'{x=\\\n\\\n}'", "x"],
  ["t'{x = # c\n\\\n}'", "x "],
  ["t'{x\\\n= }'", "x\\\n"],
  ["t'{x \\\n}'", "x \\\n"],
  // "!=" is an operator, not a conversion: the text runs on to the format spec
  ["t'{x!=y:>3}'", "x!=y"],
  ["t'{x!=y=:>3}'", "x!=y"],
  ["t'{x!=y!r}'", "x!=y"],
  ["t'{x != y = !r:>3}'", "x != y "],
  // a "#" after an escaped quote inside a string still starts a comment
  ['t"""{"a\\"b" # c\n}"""', '"a\\"b" \n'],
  ["t'''{'a\\'b' # c\n}'''", "'a\\'b' \n"],
  ['t"""{"#" # c\n}"""', '"#" \n'],
];

test("t-string Interpolation.str keeps trailing whitespace; a debug field drops only its '=' (#6548)", () => {
  for (const [src, want] of CASES) assert.deepEqual(strOf(src), [want], src);
  assert.deepEqual(strOf('t"{x!r}" t"{ y = }"'), ["x", " y "]);
});

test("the debug text before a t-string or f-string field is unchanged", () => {
  const first = (src: string) => parse(src, "eval").body.values[0].value;
  assert.equal(first('t"{x +  y = }"'), "x +  y = ");
  assert.equal(first('f"{x +  y = }"'), "x +  y = ");
  assert.equal(first('t"{ x = !r}"'), " x = ");
  assert.equal(first('f"{x!=y=:>3}"'), "x!=y=");
  assert.equal(first("f'{x=\\\n}'"), "x=\\\n");
});

// What CPython 3.14.10's ast.parse gives for the same source, an f-string's parts and labels.
const parts = (src: string): any[] =>
  parse(src, "eval").body.values.map((v: any) => (v._type === "Constant" ? v.value : v.format_spec ? parts2(v.format_spec) : v._type));
const parts2 = (spec: any): any[] => spec.values.map((v: any) => (v._type === "Constant" ? v.value : v._type));
const F = "FormattedValue";

const PARTS: [string, any[]][] = [
  // a backslash before a field's brace
  ['f"\\{2}"', ["\\", F]],
  ['t"\\{2}"', ["\\", "Interpolation"]],
  ['f"a\\{2}b"', ["a\\", F, "b"]],
  ['f"{1}\\{2}"', [F, "\\", F]],
  ['f"\\q\\{2}"', ["\\q\\", F]],
  ['f"\\n\\{2}"', ["\n\\", F]],
  ['f"\\{{2}}"', ["\\{2}"]],
  ['f"\\}}"', ["\\}"]],
  ['f"{1:\\{2}}"', [["\\", F]]],
  ['f"{1:a\\{2}b}"', [["a\\", F, "b"]]],
  ['f"{1:\\}"', [["\\"]]],
  // a second field in a format: its label is its own text
  ['f"{x:{y}{z=}}"', [[F, "z=", F]]],
  ['f"{x:{y=}{z=}}"', [["y=", F, "z=", F]]],
  ['f"{x:<{y!r}{z = }}"', [["<", F, "z = ", F]]],
];

test("pyparse: an f-string's parts match CPython", () => {
  for (const [src, want] of PARTS) assert.deepEqual(parts(src), want, src);
  for (const [src, msg] of [['f"\\{"', "f-string: expecting '}'"], ['f"\\}"', "f-string: single '}' is not allowed"]]) {
    assert.throws(() => parse(src, "eval"), (e: any) => e.info?.msg === msg, src);
  }
});

test("pyparse: a wrong escape in an f-string is marked where its part stands", () => {
  const rows: [string, number[]][] = [
    ['f"\\x4"', [1, 3, 1, 6]], ['x = f"a{1}\\x4{2}b" + 1', [1, 11, 1, 14]], ['"a" f"\\x4" "b"', [1, 7, 1, 10]],
    ['é + f"é\\x4é{1}"', [1, 7, 1, 12]], ['f"{f"\\x4"}"', [1, 6, 1, 9]], ['t"\\x4{1}"', [1, 3, 1, 6]],
    ['f"""a\n\\x4\n{1}"""', [1, 5, 3, 1]], ['x = "\\x4" + 1', [1, 5, 1, 10]],
  ];
  for (const [src, want] of rows) {
    assert.throws(() => parse(src), (e: any) => {
      assert.deepEqual([e.info.lineno, e.info.offset, e.info.end_lineno, e.info.end_offset], want, src);
      return true;
    });
  }
});

test("pyparse: a wrong number or prefix after an é is marked in characters", () => {
  const rows: [string, number[]][] = [["é+01", [1, 3, 1, 4]], ["é+1+ 007", [1, 6, 1, 8]], ['é = tf"a"', [1, 5, 1, 7]], ['é = ub"a"', [1, 5, 1, 7]]];
  for (const [src, want] of rows) {
    assert.throws(() => parse(src), (e: any) => {
      assert.deepEqual([e.info.lineno, e.info.offset, e.info.end_lineno, e.info.end_offset], want, src);
      return true;
    });
  }
});

test("pyparse: names with their character's number", () => {
  const read: [string, number][] = [
    ["CJK UNIFIED IDEOGRAPH-4E00", 0x4e00], ["cjk unified ideograph-4e00", 0x4e00], ["CJK UNIFIED IDEOGRAPH-20000", 0x20000],
    ["CJK COMPATIBILITY IDEOGRAPH-F900", 0xf900], ["TANGUT IDEOGRAPH-17000", 0x17000], ["HANGUL SYLLABLE GA", 0xac00],
  ];
  for (const [name, cp] of read) assert.equal(parse(`"\\N{${name}}"`, "eval").body.value, String.fromCodePoint(cp), name);
  for (const n of ["4E001e", "110000", "0041", "04E00", "A000", "", "4E0"]) {
    const src = `f"\\N{CJK UNIFIED IDEOGRAPH-${n}}"`;
    assert.throws(() => parse(src, "eval"), (e: any) => /unknown Unicode character name/.test(e.info?.msg), src);
  }
});
