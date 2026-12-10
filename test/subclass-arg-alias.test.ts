import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A builtin subclass's constructor makes a new object even where the base call hands back its own argument
// (complex(z) is z): the caller's object keeps its type and value. NumPy's complex128 and complex64 are complex
// subclasses, so np.complex64(z) once retyped z itself.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("a complex subclass made from a complex leaves the argument alone", () => {
  const out = py(`
import numpy as np
z = 0.1 + 0.1j
w = np.complex64(z)
x = np.complex128(z)
class C(complex):
    pass
c = C(z)
k = C(real=z)
def f():
    a = 1 / 3 + 2j / 3
    np.complex64(a)
    return a
print(type(z).__name__, repr(z), z == 0.1 + 0.1j, w is z, x is z, c is z, k is z)
print(type(w).__name__, type(x).__name__, type(c).__name__, type(f()).__name__, repr(f()))
print(complex(z) is z, complex.__new__(complex, z) is z, type(complex.__new__(C, z)).__name__, type(z).__name__)
`);
  assert.equal(out, [
    "complex (0.1+0.1j) True False False False False",
    "complex64 complex128 C complex (0.3333333333333333+0.6666666666666666j)",
    "True True C complex",
    "",
  ].join("\n"));
});

// (frozenset is not one of the allocator's bases; a frozenset subclass's comparison and iteration hit a separate,
// pre-existing RecursionError, filed apart)
test("each base the allocator covers: the subclass instance has its own type, the value and hash, the caller's object is unchanged", () => {
  const out = py(`
for base, v in ((complex, 1.5 - 2j), (complex, complex(float("inf"), -0.0)), (bytes, b"ab"), (tuple, (1, 2))):
    S = type("S", (base,), {})
    h = hash(v)
    s = S(v)
    print(base.__name__, type(v).__name__, type(s).__name__, s == v, hash(s) == h, hash(v) == h, s is v, repr(v))
`);
  assert.equal(out, [
    "complex complex S True True True False (1.5-2j)",
    "complex complex S True True True False (inf-0j)",
    "bytes bytes S True True True False b'ab'",
    "tuple tuple S True True True False (1, 2)",
    "",
  ].join("\n"));
});

test("a reversed subclass whose __reversed__ returns itself stays that one iterator, as CPython's", () => {
  const out = py(`
class R(reversed):
    def __reversed__(self):
        return self
a = R((10, 20, 30))
b = R(a)
print(b is a, next(a), next(b))
class Seq:
    def __len__(self): return 2
    def __getitem__(self, i): return (1, 2)[i]
r = R(Seq())
s = R(r)
print(type(r).__name__, type(s).__name__, r is s, next(s), next(r))
`);
  assert.equal(out, "True 30 20\nR R True 2 1\n");
});
