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
});
