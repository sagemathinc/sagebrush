import test from "node:test";
import assert from "node:assert/strict";
import { preparse } from "../src/sagepre";

// Each statement of a line is preparsed, as Sage's preparser does (z = 1; P.<t> = QQ[]; f(t) = t^2), in one pass
// over the line: it recursed once per ';', so a line of many statements could exhaust the stack.

test("preparse: every statement of a line, as Sage", () => {
  assert.equal(preparse("f(x) = x; g(y) = y"),
    '__tmp__=var("x"); f = symbolic_expression(x).function(x); __tmp__=var("y"); g = symbolic_expression(y).function(y)');
  assert.equal(preparse("R.<x> = QQ[]; f(t) = t"),
    "R = QQ[('x',)]; (x,) = R._first_ngens(1); __tmp__=var(\"t\"); f = symbolic_expression(t).function(t)");
  assert.equal(preparse("z = 1; P.<t> = QQ[] # c"), "z = 1; P = QQ[('t',)]; (t,) = P._first_ngens(1)# c");
  // (a line the preparser does not rewrite is left exactly as it was)
  assert.equal(preparse("a=1;b = [2;3]  # x; f(t) = t"), "a=1;b = [2;3]  # x; f(t) = t");
});

test("preparse: a line of 100000 statements", () => {
  const src = "a=0;".repeat(100000) + "f(t)=t; R.<x>=QQ[]";
  const out = preparse(src);
  assert.ok(out.startsWith("a=0;a=0;"));
  assert.ok(out.endsWith('__tmp__=var("t"); f = symbolic_expression(t).function(t); R = QQ[(\'x\',)]; (x,) = R._first_ngens(1)'));
});
