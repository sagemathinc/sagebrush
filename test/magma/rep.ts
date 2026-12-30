// Magma rows: rep{ ... } and random{ ... } (comprehensions taking one element).
import { test, assert, magmaToPython, MagmaSyntaxError } from "./_shared";

test("rep{ ... } is parsed (its first element); random{ ... } is not supported yet, in words", () => {
  const py = magmaToPython("a := rep{ k : k in [20..35] | k mod 7 eq 0 };\n");
  assert.match(py, /_m\._rep\(\(k for k in _m\._iter\(.* if _m\._rep_test\(.*\), \(1, 6\)\)/);
  // (random followed by a string, not a brace: bad syntax, as Magma says)
  assert.throws(() => magmaToPython('print random "{";\n', "<cell>"), (e: any) => e instanceof MagmaSyntaxError && !/random\{/.test(e.message));
  assert.throws(() => magmaToPython("a := random{ k : k in {2, 11, 23} };\n", "<cell>"), (e: any) => e instanceof MagmaSyntaxError && /random\{ \.\.\. \} is not supported yet/.test(e.message));
});
