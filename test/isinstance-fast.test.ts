import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// isinstance() looks up x.__class__ only where it can differ from type(x) (builtins.ts advertisesClass), and a call
// site keeps the class of objects whose own dict holds the function called, a module's (object.ts siteCall):
// test/isinstance_fast_cases.py, whose .out is CPython 3.14.10's (python3 -I), for what both give; then, in one
// process, the runtime's counters, that neither slow path is taken where it need not be, and that each cache lets go
// when it must at one call site.
const ROOT = join(__dirname, "../..");
const DIST = join(__dirname, "..");
const CLI = join(DIST, "src/cli.js");
const CASES = join(ROOT, "test/isinstance_fast_cases.py");
const OUT = join(ROOT, "test/isinstance_fast_cases.out");

test("isinstance()/issubclass() and obj.f(...) of an own-dict function, as CPython 3.14.10's", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8", timeout: 60_000 }).split("\n");
  assert.ok(want.length > 140, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `isinstance_fast_cases.py line ${i + 1}`);
});

// (the recording's provenance: CI's CPython, when it is 3.14.10, prints the committed .out)
test("isinstance_fast_cases.out is what CPython 3.14.10 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-I", "-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

// Python run in a fresh process with the runtime's modules at hand: `js` after `py`, given the module's globals as m
// and the counters; what it returns is printed as JSON.
function run(py: string, js: string): any {
  const script = `
const c = require(${JSON.stringify(join(DIST, "src/compile.js"))});
const B = require(${JSON.stringify(join(DIST, "src/runtime/builtins.js"))});
const O = require(${JSON.stringify(join(DIST, "src/runtime/object.js"))});
Promise.resolve(c.initParser && c.initParser()).then(() => {
  // (the library on sys.path, as the CLI puts it)
  require(${JSON.stringify(join(DIST, "src/runtime/modules.js"))}).importModule("sys").path.push(c.libDir());
  const m = c.execModule(${JSON.stringify(py)}, "<isinstance-fast>", "__main__");
  const r = ((m, B, O) => { ${js} })(m, B, O);
  require("fs").writeSync(1, "RESULT " + JSON.stringify(r) + "\\n");
}).catch((e) => {
  require("fs").writeSync(1, (e && e.$cls ? c.R.formatException(e) : String(e && e.stack)) + "\\n");
});
`;
  const out = execFileSync(process.execPath, ["-e", script], { encoding: "utf8", timeout: 60_000 });
  const line = out.split("\n").find((l) => l.startsWith("RESULT "));
  assert.ok(line, out);
  return JSON.parse(line.slice(7));
}

test("isinstance misses on plain objects never look up __class__; a __class__ property's are looked up per class", () => {
  const r = run(
    `
class A: pass
class B: pass
class Liar:
    @property
    def __class__(self): return A
def misses(x, n):
    k = 0
    for i in range(n):
        if isinstance(x, (int, float, complex, A, B)): k += 1
        if isinstance(x, A): k += 1
    return k
`,
    `
    const n0 = B.isinstanceClassLookups();
    const plain = m.misses(m.B ? new m.B.$ctor() : null, 1000);
    const n1 = B.isinstanceClassLookups();
    for (const x of [1.5, "s", null, [], 7n]) m.misses(x, 100);
    const n2 = B.isinstanceClassLookups();
    const liar = m.misses(new m.Liar.$ctor(), 10);
    const n3 = B.isinstanceClassLookups();
    return { plain, plainLookups: n1 - n0, builtinLookups: n2 - n1, liar, liarLookups: n3 - n2 };
`,
  );
  // (B() is in B but not A: one hit per round, from the tuple)
  assert.deepEqual(r, { plain: 1000, plainLookups: 0, builtinLookups: 0, liar: 20, liarLookups: 50 });
});

test("a __class__ added to a class's dict after first use (a version bump) is looked up, for its subclasses too", () => {
  const r = run(
    `
class A: pass
class Later: pass
class Sub(Later): pass
prop = property(lambda self: A)
def check(x): return isinstance(x, A), isinstance(x, (int, A))
`,
    `
    const x = new m.Later.$ctor(), y = new m.Sub.$ctor();
    const before = [m.check(x), m.check(y)];
    const n0 = B.isinstanceClassLookups();
    m.Later.$dict.set("__class__", m.prop);
    O.bumpVersion(m.Later);
    const added = [m.check(x), m.check(y)];
    const n1 = B.isinstanceClassLookups();
    m.Later.$dict.delete("__class__");
    O.bumpVersion(m.Later);
    const removed = [m.check(x), m.check(y)];
    const n2 = B.isinstanceClassLookups();
    return { before, added, removed, addedLookups: n1 - n0, removedLookups: n2 - n1 };
`,
  );
  const no = [false, false], yes = [true, true];
  assert.deepEqual(r, { before: [no, no], added: [yes, yes], removed: [no, no], addedLookups: 6, removedLookups: 0 });
});

test("mod.f(...) at one site: the slow path once, then the site's cache, let go on every change", () => {
  const r = run(
    `
import types, math
def one(x): return "one"
def two(x): return "two"
def call(o, x):
    try:
        return o.f(x)
    except AttributeError as e:
        return "AttributeError"
def roots(n):
    s = 0.0
    for i in range(n):
        s += math.sqrt(i)
    return s
class PropModule(types.ModuleType):
    @property
    def f(self): return lambda x: "property"
class PlainModule(types.ModuleType): pass
class Holder: pass
mod = types.ModuleType("mod")
sub = PlainModule("sub")
h = Holder()
log = []
def go(o, label, n=3):
    for i in range(n): log.append(label + ":" + call(o, i))
def steps():
    mod.f = one
    go(mod, "set")
    mod.f = two
    go(mod, "reassigned")
    del mod.f
    go(mod, "deleted", 1)
    mod.__getattr__ = lambda name: one
    go(mod, "pep562", 1)
    mod.f = two
    go(mod, "set over pep562")
    mod.__class__ = PropModule
    go(mod, "__class__ PropModule")
    mod.__class__ = types.ModuleType
    go(mod, "__class__ back")
    sub.f = one
    go(sub, "subclass")
    PlainModule.f = property(lambda self: lambda x: "added property")
    go(sub, "subclass property added")
    del PlainModule.f
    go(sub, "subclass property deleted")
    h.f = two
    go(h, "instance")
    Holder.f = property(lambda self: lambda x: "Holder property")
    go(h, "instance, property added")
`,
    `
    const n0 = O.ownCallMisses();
    m.roots(1000);
    const n1 = O.ownCallMisses();
    m.steps();
    return { rootsMisses: n1 - n0, log: m.log.map(String) };
`,
  );
  assert.ok(r.rootsMisses <= 1, `math.sqrt in a loop missed its site ${r.rootsMisses} times`);
  const rows = (label: string, v: string, n = 3) => Array.from({ length: n }, () => `${label}:${v}`);
  assert.deepEqual(r.log, [
    ...rows("set", "one"),
    ...rows("reassigned", "two"),
    ...rows("deleted", "AttributeError", 1),
    ...rows("pep562", "one", 1),
    ...rows("set over pep562", "two"),
    // (a data descriptor of the module's new class wins; CPython 3.14's specialized site keeps the old function,
    // its generic lookup the property: test/isinstance_fast_cases.py)
    ...rows("__class__ PropModule", "property"),
    ...rows("__class__ back", "two"),
    ...rows("subclass", "one"),
    ...rows("subclass property added", "added property"),
    ...rows("subclass property deleted", "one"),
    ...rows("instance", "two"),
    ...rows("instance, property added", "Holder property"),
  ]);
});

test("an own function over a class's plain function keeps its site's cache; over a non-data descriptor, never", () => {
  const r = run(
    `
class D:
    def __get__(self, obj, owner): return lambda: "descriptor"
class WithMethod:
    def f(self): return "method"
class WithDescriptor:
    f = D()
class Bare: pass
def call(o): return o.f()
def loop(o, n):
    return [call(o) for i in range(n)][-1]
w = WithMethod(); w.f = lambda: "own"
d = WithDescriptor(); d.f = lambda: "own"
b = Bare(); b.f = lambda: "own"
def promote(): D.__set__ = lambda self, obj, value: None
`,
    `
    const n0 = O.ownCallMisses();
    const method = m.loop(m.w, 1000);
    const n1 = O.ownCallMisses();
    const bare = m.loop(m.b, 1000);
    const n2 = O.ownCallMisses();
    const before = m.loop(m.d, 10);
    const n3 = O.ownCallMisses();
    m.promote();
    const after = m.loop(m.d, 10);
    return { method, bare, before, after, methodMisses: n1 - n0, bareMisses: n2 - n1, descriptorMisses: n3 - n2 };
`,
  );
  assert.ok(r.methodMisses <= 1, `an own function over a method missed its site ${r.methodMisses} times`);
  assert.ok(r.bareMisses <= 1, `an own function missed its site ${r.bareMisses} times`);
  assert.deepEqual(
    { method: r.method, bare: r.bare, before: r.before, after: r.after, descriptorMisses: r.descriptorMisses },
    { method: "own", bare: "own", before: "own", after: "descriptor", descriptorMisses: 10 },
  );
});

// A __bases__ cycle: CPython recurses forever through two bases (a
// RecursionError) and loops forever through one (a hang), so neither is in the
// recording; here both end in RecursionError, never a hang.
test("a __bases__ cycle, through one base or two, is a RecursionError, not a hang", () => {
  const r = run(
    `
L = type("L", (), {})
def outcome(bases):
    x = L()
    x.__bases__ = bases(x)
    try:
        return repr(issubclass(x, object))
    except RecursionError:
        return "RecursionError"
one = outcome(lambda x: (x,))
two = outcome(lambda x: (x, object))
`,
    `return { one: m.one, two: m.two };`,
  );
  assert.deepEqual(r, { one: "RecursionError", two: "RecursionError" });
});
