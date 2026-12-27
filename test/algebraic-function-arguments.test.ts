import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const sage = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", program], { encoding: "utf8" }).trim().split("\n");

// The rows of sage-tests/test_algebraic_function_arguments.deviations.md.
test("functions of algebraic numbers where Sagebrush differs from Sage 10.10", () => {
  assert.deepEqual(sage(`
r = AA(3).sqrt(); s = QQbar(2).sqrt(); w = QQbar(-1).sqrt()*r/2
print(bool(arctanh(-w) == -arctanh(w)), bool(arccos(-w) == pi - arccos(w)), bool(arccos(-w) == arccos(w)))
print(arccosh(-r), max_symbolic(1, s), parent(max_symbolic(1, s)), sgn(-r), parent(sgn(-r)))
for f in [lambda: arcsec(r).n(), lambda: log(w - 1/2).n()]:
    try:
        print(f())
    except NotImplementedError:
        print('NotImplementedError')
`), [
    "True True False",
    "arccosh(-1.732050807568878?) 1.414213562373095? Symbolic Ring -1 Integer Ring",
    "0.955316618124509",   // (Sage's, refused before)
    "NotImplementedError",
  ]);
});
