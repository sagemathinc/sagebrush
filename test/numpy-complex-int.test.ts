import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// int() of a NumPy complex scalar is its real part's int(), with NumPy's
// ComplexWarning; here it was a TypeError (no __int__), so a Sage word of
// bytes refused np.complex128(1) where Sage takes it (#4788). Compared with
// the runner's NumPy.
test("int() of a NumPy complex scalar is its real part's, with NumPy's ComplexWarning", () => {
  const src = `import numpy as np, warnings
for x in [np.complex64(1.5+2j), np.complex128(-2.7), np.complex128(3), np.complex64(-0.5j), np.complex128(2**60), np.complex64(1.99999999), np.complex64(16777217)]:
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        r = int(x)
    print(type(x).__name__, type(r).__name__, r, [(m.category.__name__, str(m.message)) for m in w])
for x in [np.complex128(complex("inf")), np.complex64(complex("nan"))]:
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            int(x)
        except Exception as e:
            print(type(x).__name__, type(e).__name__, e)`;
  const want = execFileSync("python3", ["-c", src], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" });
  assert.equal(got, want);
});
