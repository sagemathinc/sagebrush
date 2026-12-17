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

// The warning is attributed to int()'s caller, so a module-filtered "error"
// filter still raises, and two callers casting the same scalar warn twice;
// complex64's int() rounds the real part to single precision even when a
// subclass's .real returns the unrounded value. Compared with the runner's NumPy.
test("int() of a NumPy complex scalar: warning filters by caller module, complex64 subclass rounding", () => {
  const src = `import numpy as np, warnings
def cast(z):
    return int(z)
def cast2(z):
    return int(z)
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    int(np.complex128(1j))
CW = w[0].category
for T in [np.complex64, np.complex128]:
    with warnings.catch_warnings():
        warnings.filterwarnings("error", category=CW, module="^__main__$")
        try:
            print(T.__name__, "returned", cast(T(3+4j)))
        except CW as e:
            print(T.__name__, "raised", e)
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("default")
        z = T(3+4j)
        cast(z); cast2(z)
    print(T.__name__, len(w))
class Scalar(np.complex64):
    def __new__(cls, x):
        z = super().__new__(cls, x)
        z.original = x
        return z
    @property
    def real(self):
        return self.original
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    print(int(Scalar(16777217)), int(Scalar(1.99999999)))`;
  const want = execFileSync("python3", ["-c", src], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" });
  assert.equal(got, want);
});
