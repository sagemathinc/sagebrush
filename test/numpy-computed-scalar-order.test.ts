import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A computed complex64 scalar (a 0-d arithmetic result) converted by np.asarray / np.array with an explicit order
// (C, F, A, K) or copy=None is a new array, as NumPy's: writing to it leaves the scalar unchanged, and its value is the
// scalar's (no float32 re-rounding of the stored parts); copy=False is NumPy's ValueError. Compared with the runner's
// NumPy.
test("computed complex64 scalars convert to new arrays under every order and copy=None", () => {
  const src = `import numpy as np
for order in ["C", "F", "A", "K"]:
    s = np.array(4097+4097j, dtype=np.complex64) + 0
    y = np.asarray(s, order=order)
    print("product", order, (y*y).item())
    a = np.array(1+2j, dtype=np.complex64)
    s = a + a
    b = np.asarray(s, order=order)
    b[()] = 9
    print("asarray alias", order, s.item(), b.item())
    s = np.square(np.array(2+1j, dtype=np.complex64))
    r = np.array(s, order=order, copy=None)
    r[()] = 0
    print("array copy=None alias", order, s.item(), r.item())
try:
    np.array(np.array(1+2j, dtype=np.complex64) + 0, copy=False)
    print("copy=False", "no error")
except ValueError:
    print("copy=False", "ValueError")`;
  const want = execFileSync("python3", ["-c", src], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" });
  assert.equal(got, want);
});

// Every dtype's computed 0-d result (a + a, a * a, a - a, np.square(a) of 0-d arrays) is a NumPy scalar in NumPy:
// np.array(s, copy=None), np.asarray(s) and np.asanyarray(s) make a new array (writing to it leaves s unchanged),
// copy=False is NumPy's ValueError, and s.astype(s.dtype, copy=False) is not s itself. The complex128 witness of the
// review (np.array(1+2j)) first. A real 0-d ndarray (np.array(1+2j), np.array(5), a float32 one; a 1-d control) is still
// returned itself by np.asarray, np.array(copy=None) and astype(copy=False), as NumPy's. Compared with the runner's NumPy.
test("computed 0-d results of every dtype are never aliased by np.array(copy=None), asarray or astype(copy=False)", () => {
  const src = `import numpy as np
ops = [("+", lambda a: a + a), ("*", lambda a: a * a), ("-", lambda a: a - a), ("square", np.square)]
conv = [("array copy=None", lambda s: np.array(s, copy=None)), ("asarray", np.asarray), ("asanyarray", np.asanyarray),
        ("asarray order=C", lambda s: np.asarray(s, order="C")), ("array dtype", lambda s: np.array(s, dtype=s.dtype, copy=None))]
a = np.array(1+2j)
for name, op in ops:
    for cname, f in conv:
        s = op(a)
        b = f(s)
        b[()] = 9
        print("complex128", name, cname, s.item(), b.item())
    s = op(a)
    for cname, f in [("array copy=False", lambda s: np.array(s, copy=False)), ("asarray copy=False", lambda s: np.asarray(s, copy=False))]:
        try:
            f(s)
            print("complex128", name, cname, "no error")
        except ValueError:
            print("complex128", name, cname, "ValueError")
    print("complex128", name, "astype copy=False is s", s.astype(s.dtype, copy=False) is s)
for dt in ["float64", "float32", "int64", "int32", "int16", "int8", "uint64", "uint32", "uint8", "bool", "complex64", "complex128"]:
    a = np.array(3, dtype=dt)
    for name, op in ops:
        if dt == "bool" and name in ("-", "square"):
            continue
        s = op(a)
        b = np.array(s, copy=None)
        b[()] = 0
        c = np.asarray(s)
        c[()] = 0
        try:
            np.array(s, copy=False)
            e = "no error"
        except ValueError:
            e = "ValueError"
        # (bool: NumPy's np.True_ and np.False_ are singletons, so its astype is s by identity, not by aliasing; a 0-d
        # array cannot be one, so that identity alone is left out for bool)
        same = s.astype(s.dtype, copy=False) is s if dt != "bool" else "-"
        print(dt, name, repr(s.item()), repr(b.item()), repr(c.item()), e, same)
for x in [np.array(1+2j), np.array(5), np.array(2.5, dtype=np.float32), np.array([True])]:
    print("real 0-d", x.dtype, np.asarray(x) is x, np.array(x, copy=None) is x, np.array(x, copy=False) is x,
          x.astype(x.dtype, copy=False) is x, np.array(x) is x)`;
  const want = execFileSync("python3", ["-c", src], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" });
  assert.equal(got, want);
});
