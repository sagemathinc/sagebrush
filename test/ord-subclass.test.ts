import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

test("ord accepts string subclasses and uses CPython length and bounded type diagnostics", () => {
  const code = String.raw`
class S(str):
    def __str__(self): raise AssertionError("no coercion")
    def __len__(self): return 100
    def __getitem__(self, k): raise AssertionError("no Python indexing")
class B(bytes): pass
class BA(bytearray): pass
for text in ["", "a", "é", "\U0001f600", "\ud800", "ab"]:
    for cls in [str, S]:
        try: print(ord(cls(text)))
        except TypeError as e: print(str(e))
for cls in [bytes, bytearray, B, BA]:
    for data in [b"", b"x", b"\xff", b"xy"]:
        try: print(ord(cls(data)))
        except TypeError as e: print(str(e))
for name in ["x"*200, "x"*201, "é"*201, "😀"*201, "x"+"é"*201, "x"*199+"😀"]:
    try: ord(type(name, (), {})())
    except TypeError as e: print(str(e))
class I(int): pass
class F(float): pass
for obj in [None, 1, 1.5, I(1), F(1.5), [], {}]:
    try: ord(obj)
    except TypeError as e: print(str(e))
`;
  const want = execFileSync("python3", ["-c", code], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });
  assert.equal(got, want);
});
