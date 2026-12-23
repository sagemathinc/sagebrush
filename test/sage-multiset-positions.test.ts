import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Sage 10.10 changes positional access when it caches a list. Check our
// deliberate stability separately from the fresh Sage stdout fixture.
test("listing multiset permutations leaves fresh ranks and positions intact", () => {
  const src = `
for P in [Permutations([2, 1, 1]), Permutations([2, 1, 2]),
          Permutations([3, 1, 3, 2, 1]), Permutations([2, 1, 2], 2)]:
    xs = list(P)
    n = len(xs)
    values = [P.unrank(i) for i in range(n)]
    for listed in (P.list, lambda: P[:]):
        assert listed() == list(P) == xs
        assert (P.first(), P.last()) == (xs[0], xs[-1])
        for i in range(n):
            x = values[i]
            assert P.unrank(i) == P[i] == P[i-n] == x
            assert P.rank(x) == i
            assert P.unrank(P.rank(xs[i])) == xs[i]
            try:
                P.unrank(i-n)
            except ValueError:
                continue
            raise AssertionError("negative ranks became valid after listing")
print("ok")
`;
  const stdout = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.equal(stdout.trim(), "ok");
});
