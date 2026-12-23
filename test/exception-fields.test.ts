import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// An exception's C fields (args, OSError's errno, SyntaxError's lineno, ...) are descriptors, never entries of its
// __dict__, and it pickles as CPython's (src/runtime/types.ts excFields). The .out is CPython 3.14.10's.
const ROOT = join(__dirname, "../..");
const CASES = join(ROOT, "test/exception_fields_cases.py");
const OUT = join(ROOT, "test/exception_fields_cases.out");

test("exceptions' fields, instance dicts and pickles are CPython 3.14.10's", () => {
  assert.equal(execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

test("exception_fields_cases.out is what CPython 3.14.10 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

// CPython loses the slots of such a copy, and calls the class's own __init__ with args, which can raise or change them
// (design/python-deviations.md); Sagebrush keeps both.
test("a copy or a pickle keeps an exception's __slots__, and one whose __init__ takes other arguments than args", () => {
  const src = `
import copy, pickle
class F(AttributeError):
    def __init__(self, code, field): super().__init__(f"{code}: {field}"); self.code = code; self.field = field
class O(OSError):
    def __init__(self, path, *, why): super().__init__(2, why, path); self.why = why
class I(ImportError):
    def __init__(self): super().__init__("m", name="n", path="p")
class S(SystemExit):
    def __init__(self, a, b): super().__init__(a)
class T(StopIteration):
    def __init__(self, a, b): super().__init__(a); self.b = b
class Y(SyntaxError):
    def __init__(self, a, b, c): super().__init__(a, ("f", 1, b, "t"))
class U(UnicodeDecodeError):
    def __init__(self, r): super().__init__("utf-8", b"\\xff", 0, 1, r)
class D(ValueError):
    __slots__ = ("x",)
    def __init__(self, a, b=2, *, c=3): super().__init__(); self.x = b
class N(Exception):
    def __init__(self, a, b): super().__init__(a); self.b = b
for e in (F(1, "x"), O("pp", why="w"), I(), S(5, 6), T(7, 8), Y("m", 3, 4), U("r"), D(1), N(1, 2)):
    for f in (copy.copy, copy.deepcopy, *(lambda x, p=p: pickle.loads(pickle.dumps(x, p)) for p in range(6))):
        g = f(e)
        assert (type(g), g.args, vars(g), str(g)) == (type(e), e.args, vars(e), str(e)), (g, vars(g), str(g))
        for k in ("code", "value", "errno", "filename", "strerror", "msg", "name", "path", "lineno", "offset", "reason", "object", "start", "end", "x", "b", "field"):
            assert getattr(g, k, "no") == getattr(e, k, "no"), (type(e), k)
    print(type(e).__name__, "ok")
class A(OSError): __slots__ = ("code",)
class B(ValueError): __slots__ = ("code", "__p", "unset")
class C(ImportError): __slots__ = ("code",)
class E(B): pass
class G(ExceptionGroup): __slots__ = ("code",)
for e in (A(2, "x", "f"), A(1), B(1), C("m", name="n"), E(3), G("g", [ValueError(1)])):
    e.code = 7; e.note = 1
    for f in (copy.copy, copy.deepcopy, *(lambda x, p=p: pickle.loads(pickle.dumps(x, p)) for p in range(6))):
        g = f(e)
        assert (type(g), g.code, vars(g), str(g)) == (type(e), 7, {"note": 1}, str(e)), (g, vars(g))
b = B(1); b._B__p = 3
assert copy.copy(b)._B__p == 3 and not hasattr(copy.copy(b), "unset") and B(1).__reduce__() == (B, (1,))
print("slots ok")
`;
  const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", src], { encoding: "utf8" });
  assert.equal(out, ["F", "O", "I", "S", "T", "Y", "U", "D", "N", "slots"].map((n) => `${n} ok\n`).join(""));
});

test("a copy has the fields, args and __dict__ of the original, whatever its class's __init__ takes; pickles of earlier versions load", () => {
  assert.equal(
    execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), join(ROOT, "test/exception_copy_cases.py")], { encoding: "utf8" }),
    readFileSync(join(ROOT, "test/exception_copy_cases.out"), "utf8"),
  );
});

// (what a pickle of such an exception holds for a CPython with the same classes: made there by __new__, which gives an
// OSError no args, then the state's entries set as attributes)
const INTERCHANGE = `
import pickle, sys
class RequestError(ConnectionError):
    def __init__(self, message, retryable=False): super().__init__(message); self.retryable = retryable
class Path(OSError):
    def __init__(self, path, *, why): super().__init__(2, why, path); self.why = why
class Two(Exception):
    def __init__(self, a, b): super().__init__(a); self.b = b
class Imp(ImportError):
    def __init__(self, x): super().__init__("m", name=x, path="p")
class Att(AttributeError):
    def __init__(self, x): super().__init__("m", name=x)
class Nam(NameError):
    def __init__(self, x): super().__init__("m", name=x)
class Stop(StopIteration):
    def __init__(self, a, b): super().__init__(a); self.b = b
class Ex(SystemExit):
    def __init__(self, a, b): super().__init__(a)
class Syn(SyntaxError):
    def __init__(self, a, b): super().__init__(a, ("f", 1, b, "t"))
class Dec(UnicodeDecodeError):
    def __init__(self, r): super().__init__("utf-8", b"\\xff", 0, 1, r)
class Grp(ExceptionGroup):
    def __init__(self, a, b): self.extra = 3
L = [RequestError("offline", True), RequestError("x"), Path("pp", why="w"), Two(1, 2), Imp("n"), Att("n"), Nam("n"), Stop(1, 2), Ex(3, 4), Syn("m", 2), Dec("r"), Grp("g", [ValueError(1)])]
FIELDS = "errno strerror filename filename2 name path value code lineno offset text reason start end object message exceptions".split()
def show(e): return repr((type(e).__name__, e.args, str(e), sorted(vars(e).items()), [getattr(e, k, "none") for k in FIELDS]))
if len(sys.argv) == 1:
    for e in L: print(*(pickle.dumps(e, p).hex() for p in range(6)), sep=",")
else:
    for e, line in zip(L, sys.argv[1].split()):
        for p, h in enumerate(line.split(",")):
            g = show(pickle.loads(bytes.fromhex(h)))
            print("ok" if g == show(e) else (p, g, show(e)))
`;
test("CPython 3.14.10 reads what Sagebrush pickles of an exception with its own __init__", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "exc-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "interchange.py"), cli = join(__dirname, "../src/cli.js");
  writeFileSync(file, INTERCHANGE);
  const data = execFileSync(process.execPath, [cli, file], { encoding: "utf8" });
  const all = "ok\n".repeat(72);
  assert.equal(execFileSync(process.execPath, [cli, file, data], { encoding: "utf8" }), all);
  // (args are in the state, whatever python3 there is)
  const state = execFileSync(process.execPath, [cli, "-c", "class R(ConnectionError):\n    def __init__(self, m, r): super().__init__(m); self.r = r\nprint(R('offline', True).__reduce__()[2])"], { encoding: "utf8" });
  assert.equal(state, "{'args': ('offline',), 'r': True}\n");
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", file, data], { encoding: "utf8" }), all);
});
