import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

test("repr and ascii honor byte overrides, string subclass identity and metaclass result validation", () => {
  const code = String.raw`
class S(str):
    def __format__(self, spec): return "formatted:" + spec
for text in ["x", "é", "\u200b", "\U0001f600", "\ud800"]:
    value = S(text)
    class C:
        def __repr__(self): return value
    class M(type):
        def __repr__(self): return value
    class D(metaclass=M): pass
    for obj in [C(), D]:
        r, a = repr(obj), ascii(obj)
        print(type(r).__name__, r is value, type(a).__name__, a is value, str.__repr__(a))
        print("{!r:spec}".format(obj), f"{obj!r:spec}")
for base in [bytes, bytearray]:
    class B(base):
        def __repr__(self): return "é"
    b = B(b"hi")
    print(repr(b), ascii(b), repr([b]), base.__repr__(b))
    class Inherited(base): pass
    print(repr(Inherited(b"hi")))
    class Super(base):
        def __repr__(self): return "wrap:" + super().__repr__()
    print(repr(Super(b"hi")))
for bad in [1, None, b"x", ["x"]]:
    class C:
        def __repr__(self): return bad
    class M(type):
        def __repr__(self): return bad
    class D(metaclass=M): pass
    for obj in [C(), D]:
        for fn in [repr, ascii]:
            try: fn(obj)
            except TypeError as e: print(type(e).__name__, str(e))
print(repr(None), repr(True), repr(1), repr(1.5), repr("é"), repr([1]), repr({"x": 2}))
`;
  const want = execFileSync("python3", ["-c", code], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });
  assert.equal(got, want);
});
