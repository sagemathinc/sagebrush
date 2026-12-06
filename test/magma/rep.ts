// Magma rows: rep{ ... } and random{ ... } (comprehensions taking one element).
import { test, assert, magmaToPython, MagmaSyntaxError } from "./_shared";

test("rep{ ... } is parsed (its first element); random{ ... } is not supported yet, in words (Magma Handbook worked examples)", () => {
  const py = magmaToPython("a := rep{ x : x in [1..9] | x gt 3 };\n");
  assert.match(py, /_m\._rep\(\(x for x in _m\._iter\(.* if _m\._rep_test\(.*\), \(1, 6\)\)/);
  // (random followed by a string, not a brace: bad syntax, as Magma says)
  assert.throws(() => magmaToPython('print random "{";\n', "<cell>"), (e: any) => e instanceof MagmaSyntaxError && !/random\{/.test(e.message));
  assert.throws(() => magmaToPython("a := random{ x : x in [1..9] };\n", "<cell>"), (e: any) => e instanceof MagmaSyntaxError && /random\{ \.\.\. \} is not supported yet/.test(e.message));
});
