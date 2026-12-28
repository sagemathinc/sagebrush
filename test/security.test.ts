import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scriptName } from "../src/compile";
import { runInThisContext } from "../web/shims/vm";
import { R } from "../src/runtime/index";
import { siteGet, objectType, T, setHardened, isHardened } from "../src/runtime/object";

// Python must never reach JavaScript (design/security.md, rule 6).  The
// escapes the hardening review found at 983418b, and the shapes around them.
const run = (src: string, cwd?: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8", cwd, stdio: ["ignore", "pipe", "pipe"] });

// SEC-983-1: an attribute read site primed by an own attribute answered the
// next instance with an inherited JavaScript property (Array, then through
// a __proto__ store, Function).
test("SEC-983-1: a cached attribute read never returns an inherited JavaScript property", () => {
  const src = `
class L(list):
    pass

def inherited_constructor(o):
    return o.constructor

a = L()
a.constructor = None
inherited_constructor(a)
b = L()
try:
    Array = inherited_constructor(b)
    setattr(b, "__proto__", Array)
    Function = inherited_constructor(b)
    print(Function("return 6 * 7")())
except AttributeError as e:
    print("AttributeError", e)
`;
  assert.equal(run(src), "AttributeError 'L' object has no attribute 'constructor'\n");
});

test("SEC-983-1: every layout (list, dict, int, plain) keeps JavaScript's properties out of Python's", () => {
  const src = `
class L(list): pass
class D(dict): pass
class I(int): pass
class P: pass

def get(o, name):
    return getattr(o, name)

def ctor(o):
    return o.constructor

def proto(o):
    return o.__proto__

out = []
for mk in (L, D, lambda: I(3), P):
    x = mk()
    x.constructor = 1
    ctor(x)
    for name in ("constructor", "toString", "valueOf", "__proto__", "hasOwnProperty", "length", "push"):
        y = mk()
        try:
            get(y, name)
            out.append("leak " + name)
        except AttributeError:
            pass
    y = mk()
    for f in (ctor, proto):
        try:
            f(y)
            out.append("leak " + f.__name__)
        except AttributeError:
            pass
    # __proto__ is an ordinary attribute, as in CPython
    z = mk()
    setattr(z, "__proto__", 123)
    w = mk()
    w.__proto__ = [1]
    v = mk()
    v.__dict__["__proto__"] = "s"
    out.append((type(z).__name__, getattr(z, "__proto__"), proto(z), w.__proto__, v.__proto__, sorted(vars(v))))
print(out)
`;
  assert.equal(run(src), "[('L', 123, 123, [1], 's', ['__proto__']), ('D', 123, 123, [1], 's', ['__proto__']), ('I', 123, 123, [1], 's', ['__proto__']), ('P', 123, 123, [1], 's', ['__proto__'])]\n");
});

// The runtime's own slots ($cls, $m, ...) are not Python attributes: a
// deliberate difference from CPython, where any string is a valid name.
// the hardening review SEC-61C-1 (61c9cfe): __pyjs_host__ dispatched through the
// host object's prototype, so a Python-chosen op like "constructor" called a
// JavaScript method and returned a raw JS value.  Only an own function operation.
test("SEC-61C-1: __pyjs_host__ answers only an own host operation", () => {
  const src = `
import builtins
for op in ("constructor", "toString", "__defineGetter__", "valueOf", "hasOwnProperty"):
    print(op, builtins.__pyjs_host__(op))
print("int", builtins.__pyjs_host__(1))
`;
  assert.equal(run(src), "constructor None\ntoString None\n__defineGetter__ None\nvalueOf None\nhasOwnProperty None\nint None\n");
});

// the hardening review SEC-61C-2: a subclass of a JS-backed builtin exposed the
// runtime's implementation fields (bytes' Uint8Array, a reversed iterator's raw
// closure) as Python attributes.  Those names are the runtime's, like $ slots.
test("SEC-61C-2: a JS-backed builtin subclass never exposes its implementation fields", () => {
  const src = `
class B(bytes): pass
class BA(bytearray): pass
class R(reversed): pass
class E(enumerate): pass
class Z(zip): pass
class M(map): pass
class CX(complex): pass
out = []
cases = [(B(b"abc"), "a"), (B(b"abc"), "n"), (BA(b"xy"), "a"), (R([10, 20]), "get"), (R([10, 20]), "a"),
         (E([1]), "it"), (Z([1]), "its"), (M(str, [1]), "f"), (CX(1, 2), "re"), (CX(1, 2), "im")]
for x, name in cases:
    try:
        getattr(x, name); out.append("leak:" + name)
    except AttributeError:
        pass
# a user attribute works, one named as a field too, and the buffer is intact: the field itself is never read or written
b = B(b"xy"); b.user = 5; b.a = "mine"; b.n = 99
out.append((bytes(b) == b"xy", len(b), b[1], b.user, b.a, b.n, sorted(vars(b))))
del b.a, b.n
out.append((bytes(b) == b"xy", len(b), hasattr(b, "a"), hasattr(b, "n"), vars(b)))
for x, name in cases[:3] + cases[5:]:
    before = repr(x) if isinstance(x, (bytes, bytearray, complex)) else None
    setattr(x, name, "mine"); ok = getattr(x, name) == "mine" and vars(x) == {name: "mine"}
    if not ok or (before is not None and repr(x) != before): out.append("mixed:" + name)
    delattr(x, name)
    if hasattr(x, name): out.append("leak:" + name)
out.append((list(cases[3][0]), list(cases[5][0]), list(cases[6][0]), list(cases[7][0])))
print(out)
`;
  assert.equal(run(src), "[(True, 2, 121, 5, 'mine', 99, ['a', 'n', 'user']), (True, 2, False, False, {'user': 5}), ([20, 10], [(0, 1)], [(1,)], ['1'])]\n");
});

// the hardening review SEC-BBB-1/2 (bbb4432): built-in descriptors and methods
// had no owner, so one fetched through vars(cls) could be applied to any
// receiver.  Each now records its type and checks the receiver on every path.
test("SEC-BBB-1/2: built-in descriptors and methods apply only to their own type's instances", () => {
  const src = `
import array
out = []
def attempt(f):
    try:
        f(); out.append("ran")
    except TypeError:
        out.append("TypeError")
attempt(lambda: vars(range)["step"].__get__(object(), object))
attempt(lambda: vars(range)["start"].__set__(object(), 1))
class B(bytes): pass
b = B(b"abc")
m = vars(array.array)["__imul__"]
attempt(lambda: m.__get__(b, B)(2))
attempt(lambda: m(b, 2))
attempt(lambda: vars(range)["__repr__"](object()))
out.append(bytes(b))
a = array.array("i", [1, 2]); m(a, 2)
out.append((list(a), vars(range)["step"].__get__(range(0, 9, 3), range), vars(str)["upper"]("x")))
print(out)
`;
  assert.equal(run(src), "['TypeError', 'TypeError', 'TypeError', 'TypeError', 'TypeError', b'abc', ([1, 2, 1, 2], 3, 'X')]\n");
});

// the hardening review SEC-15B-1..3 (15bfb45): built-in methods still reached
// Python unchecked by other ways: a bound method's __func__, keyword calls
// (generated and custom keyword adapters, self= included), class lookup on a
// type with instances of its own (ModuleType.__repr__), a str subclass's
// copies of str's methods, and a wrapper cached for whichever class was
// reached first (bool.bit_length checked for bool).  Now every way gives one
// receiver-checking form, made for the method's own type.
test("SEC-15B-1..3: a built-in method checks its receiver however Python reaches or calls it", () => {
  const src = `
import array, types, _nprandom
out = []
def attempt(f):
    try:
        f(); out.append("ran")
    except TypeError:
        out.append("TypeError")
class B(bytes): pass
b = B(b"abc"); b.tc = "B"
attempt(lambda: array.array("B", [1]).__imul__.__func__(b, 2))
raw = _nprandom.pcg64([1] * 8)
f = vars(str)["encode"]
attempt(lambda: f(raw, encoding="utf-8"))
attempt(lambda: str.encode(raw, encoding="utf-8"))
attempt(lambda: str.encode(self=raw, encoding="utf-8"))
attempt(lambda: f.__get__(raw, object)(encoding="utf-8"))
class C: pass
c = C()
attempt(lambda: vars(types.SimpleNamespace)["__init__"](c, injected=7))
attempt(lambda: types.ModuleType.__repr__(raw))
class S(str): pass
attempt(lambda: S.upper(raw))
attempt(lambda: super(S, S).upper(raw))
out.append((bytes(b), vars(c)))
# the right receivers still work, in either order of first access
out.append((bool.bit_length(1), int.bit_length(1), bool.bit_length(True)))
out.append((str.encode("x", encoding="utf-8"), S.upper(S("ab")), "ab".upper.__func__("cd"), types.MethodType(str.upper, "z")()))
class U:
    def m(self): return 42
out.append(U().m.__func__ is U.__dict__["m"])
print(out)
`;
  assert.equal(
    run(src),
    "['TypeError', 'TypeError', 'TypeError', 'TypeError', 'TypeError', 'TypeError', 'TypeError', 'TypeError', 'TypeError', (b'abc', {}), (1, 1, 1), (b'x', 'AB', 'CD', 'Z'), True]\n",
  );
  // int first, then bool: the same answers
  assert.equal(run("print(int.bit_length(1), bool.bit_length(1), bool.bit_length(True))"), "1 1 1\n");
});

// the hardening review CORR-65E-1 and HARD-65E-2 (65e998a): coroutine shared
// the generator's methods (owned by generator, so now refused for a
// coroutine through its class), and some builtin __new__ (int's, str's and
// float's by keyword, BaseException's, tuple's, frozenset's) made an instance
// of any class, a str subclass holding an int.  The structure, for every
// builtin type: a method in its dict is its own or an ancestor's, and its
// __new__ is object's, type's, or an allocator for it (types.ts allocator(),
// which checks the class it is asked to make, by keyword too).
test("CORR-65E-1/HARD-65E-2: every builtin type's methods are its own; every builtin __new__ checks the class it makes", () => {
  void R;
  const seen = new Set<any>();
  const walk = (c: any) => {
    if (!c || seen.has(c)) return;
    seen.add(c);
    for (const s of c.$subclasses ?? []) walk(s?.deref?.() ?? s);
  };
  for (const v of Object.values(T)) if (v && (v as any).$mro) walk(v);
  assert.ok(seen.size > 50, `types found: ${seen.size}`);
  const bad: string[] = [];
  for (const c of seen) {
    for (const [k, v] of c.$dict as Map<string, any>) {
      if (typeof v === "function" && v.$owner !== undefined && !c.$mro.includes(v.$owner)) bad.push(`${c.$name}.${k} is ${v.$owner.$name}'s`);
    }
    const nw = c.$dict.get("__new__");
    if (typeof nw === "function" && c !== T.object && c !== T.type && !(nw.$allocator !== undefined && c.$mro.includes(nw.$allocator))) bad.push(`${c.$name}.__new__ is not an allocator`);
  }
  assert.deepEqual(bad, []);
  // and a function in a builtin type's dict with neither an owner nor an
  // allocator is one of these, which apply to any object (every value is an
  // object) or make classes: a new builtin cannot fall outside the rules unseen
  const ownerless: string[] = [];
  for (const c of seen) for (const [k, v] of c.$dict as Map<string, any>) if (typeof v === "function" && v.$owner === undefined && v.$allocator === undefined) ownerless.push(`${c.$name}.${k}`);
  assert.deepEqual(ownerless.sort(), ["object.__eq__", "object.__ge__", "object.__gt__", "object.__hash__", "object.__init__", "object.__le__", "object.__lt__", "object.__ne__", "object.__new__", "object.__setattr__", "type.__new__", "type.__prepare__"]);
  const src = `
import types
async def f():
    return 7
out = []
for call in (lambda c: type(c).send(c, None), lambda c: vars(type(c))["send"](c, None)):
    c = f()
    try:
        call(c)
    except StopIteration as e:
        out.append(e.value)
class S(str): pass
class I(int): pass
for call in (lambda: int.__new__(S, "10", base=16), lambda: str.__new__(I, object="hello"), lambda: BaseException.__new__(types.SimpleNamespace),
             lambda: tuple.__new__(int), lambda: frozenset.__new__(list), lambda: bytes.__new__(S, source=b"x")):
    try:
        call(); out.append("made")
    except TypeError:
        out.append("TypeError")
out.append((int.__new__(I, "10", base=16), str.__new__(S, object="hi"), type(BaseException.__new__(ValueError, 1)).__name__))
print(out)
`;
  assert.equal(run(src), "[7, 7, 'TypeError', 'TypeError', 'TypeError', 'TypeError', 'TypeError', 'TypeError', (16, 'hi', 'ValueError')]\n");
});

// the hardening review SEC-2C5-1 (2c5ccc1): __pyjs_run__ passed any Python
// object as the compiled code's globals, so a Python function as ns let it
// read `constructor` through Function.prototype.  Only a module or a dict.
test("SEC-2C5-1: __pyjs_run__ runs only in a module or dict namespace", () => {
  const src = `
def fn(): pass
out = []
for ns in (fn, [], 0, "s"):
    try:
        __pyjs_run__("r = 1", ns, False); out.append("ran")
    except TypeError:
        out.append("TypeError")
o, e = __pyjs_run__("print(1 + 1)", {}, False)
out.append((o.strip(), e))
o, e = __pyjs_run__("print(constructor)", {}, False)
out.append("NameError" in (e or ""))
d = {"x": 5}
__pyjs_run__("y = x + 1", d, False)
out.append(d["y"])
print(out)
`;
  assert.equal(run(src), "['TypeError', 'TypeError', 'TypeError', 'TypeError', ('2', None), True, 6]\n");
});

// SEC-2C5-2: _numpy.printopt indexed its options object with a Python key, so
// `constructor` returned JavaScript Object.  Only its own keys.
test("SEC-2C5-2: _numpy.printopt returns only its own options", () => {
  const src = `
import _numpy
print([_numpy.printopt(k) for k in ("constructor", "__proto__", "toString", "hasOwnProperty")], _numpy.printopt("precision"))
`;
  assert.equal(run(src), "[None, None, None, None] 8\n");
});

// the hardening review's re-review of dd9b8cb (SEC-DD9-1..3): lookup tables
// matched inherited names ("constructor"), __getstate__ walked raw properties,
// and __dict__ writes, assignment and deletion reached a layout's own storage.
test("SEC-DD9-1: a lookup table finds only its own entries (array typecodes, memoryview formats, dtypes)", () => {
  const src = `
from array import array
out = []
for tc in ("constructor", "toString", "__proto__", "hasOwnProperty", "zz"):
    try:
        array(tc); out.append("made " + tc)
    except (TypeError, ValueError) as e:
        out.append(type(e).__name__)
for fmt in ("constructor", "toString"):
    try:
        memoryview(b"abcd").cast(fmt); out.append("cast " + fmt)
    except ValueError:
        out.append("ValueError")
out.append(array("i").itemsize)
print(out)
`;
  assert.equal(run(src), "['TypeError', 'TypeError', 'TypeError', 'TypeError', 'TypeError', 'ValueError', 'ValueError', 4]\n");
});

test("SEC-DD9-2: default pickle state is the attribute dict, never a layout's own storage", () => {
  const src = `
import pickle
from array import array
class R(reversed): pass
class E(enumerate): pass
class Z(zip): pass
class M(map): pass
class CX(complex): pass
class A(array): pass
class B(bytes): pass
out = [R([1]).__getstate__(), E([1]).__getstate__(), Z([1]).__getstate__(), M(str, [1]).__getstate__(), CX(1).__getstate__()]
a = A("B", [1]); a.user = 3
out.append(a.__getstate__())
b = B(b"xy"); b.user = 4
p = pickle.loads(pickle.dumps(b))
out.append((type(p).__name__, bytes(p), p.user))
print(out)
`;
  assert.equal(run(src), "[None, None, None, None, None, {'user': 3}, ('B', b'xy', 4)]\n");
});

test("SEC-DD9-3: __dict__ writes, assignment and deletion never reach a layout's own storage", () => {
  const src = `
from array import array
class B(bytes): pass
class A(array): pass
b = B(b"xy"); b.user = 1
a = A("B", [1])
out = []
for f in (lambda: vars(b).__setitem__("n", 0), lambda: b.__dict__.setdefault("a", 0), lambda: b.__dict__.update({"n": 0}),
          lambda: setattr(b, "__dict__", {"n": 0}), lambda: vars(a).__setitem__("tc", "constructor")):
    f(); out.append((len(b), bytes(b), a.itemsize, a.typecode, list(a)))
out.append((vars(b), vars(a)))
del b.__dict__
out.append((len(b), bytes(b), hasattr(b, "user"), hasattr(b, "n")))
print(out)
`;
  assert.equal(run(src), "[" + "(2, b'xy', 1, 'B', [1]), ".repeat(5) + "({'n': 0}, {'tc': 'constructor'}), (2, b'xy', False, False)]\n");
});

test("names starting with $ are the runtime's: not readable, writable or deletable from Python", () => {
  const src = `
class L(list): pass
class P: pass
out = []
for o in (L(), P()):
    for f in (lambda: getattr(o, "$cls"), lambda: setattr(o, "$cls", int), lambda: delattr(o, "$cls")):
        try:
            f()
            out.append("ok")
        except AttributeError:
            out.append("AttributeError")
    try:
        o.__dict__["$cls"] = int
        out.append("ok")
    except TypeError:
        out.append("TypeError")
    out.append(type(o).__name__)
    out.append(getattr(o, "$m", "default"))
    out.append(hasattr(o, "$cls"))
print(out)
`;
  assert.equal(run(src), "['AttributeError', 'AttributeError', 'AttributeError', 'TypeError', 'L', 'default', False, 'AttributeError', 'AttributeError', 'AttributeError', 'TypeError', 'P', 'default', False]\n");
});

// the hardening review at 18f5216: globals() wrote `$cls` and `$m` onto the
// module object, so a module could pass for a list subclass and mislead the
// attribute cache.  No namespace takes a `$` name; and the cache primes only
// for an object with its class's own layout.
test("no namespace takes the runtime's $ names: globals(), a module's __dict__, SimpleNamespace", () => {
  const src = `
import sys, types
class L(list): pass
out = []
def attempt(f):
    try:
        f()
        out.append("ok")
    except (TypeError, AttributeError) as e:
        out.append(type(e).__name__)
attempt(lambda: globals().__setitem__("$cls", L))
attempt(lambda: globals().__setitem__("$m", {}))
out.append(globals().get("$cls", "absent"))
m = types.ModuleType("m")
attempt(lambda: vars(m).__setitem__("$cls", L))
attempt(lambda: types.SimpleNamespace(**{"$cls": L}))
attempt(lambda: types.SimpleNamespace({"$cls": L}))
out.append(type(sys.modules[__name__]).__name__)
out.append(type(m).__name__)
globals()["__proto__"] = [1]
out.append(globals()["__proto__"])
out.append(types.SimpleNamespace(a=1, b=2).b)
print(out)
`;
  assert.equal(run(src), "['TypeError', 'TypeError', 'absent', 'TypeError', 'AttributeError', 'TypeError', 'module', 'module', [1], 2]\n");
});

// PERF/SEC: putAttr defines every new Python name as an own data property,
// rather than taking V8's generic dynamic-store path (which normalizes a
// populated module to dictionary properties).  Pin the Python-visible side of
// that representation choice, including every inherited JavaScript name that
// motivated the old __proto__ special case.
test("late module and instance attributes are live own dict entries through create, overwrite, delete and recreate", () => {
  const src = `
import types

class C: pass
names = ("__proto__", "constructor", "toString", "hasOwnProperty")
out = []
for make in (lambda: types.ModuleType("m"), C):
    o = make()
    d = vars(o)
    for i, name in enumerate(names):
        setattr(o, name, i)
    out.append(([name for name in d if name in names], [getattr(o, name) for name in names]))
    for i, name in enumerate(names):
        d[name] = i + 10
    out.append([getattr(o, name) for name in names])
    for i, name in enumerate(names):
        if i % 2:
            delattr(o, name)
            d[name] = i + 20
        else:
            del d[name]
            setattr(o, name, i + 20)
    out.append(([d[name] for name in names], [name in d for name in names]))
    fresh = make()
    out.append([hasattr(fresh, name) for name in names])
print(out)
`;
  assert.equal(
    run(src),
    "[(['__proto__', 'constructor', 'toString', 'hasOwnProperty'], [0, 1, 2, 3]), [10, 11, 12, 13], ([20, 21, 22, 23], [True, True, True, True]), [False, False, False, False], (['__proto__', 'constructor', 'toString', 'hasOwnProperty'], [0, 1, 2, 3]), [10, 11, 12, 13], ([20, 21, 22, 23], [True, True, True, True]), [False, False, False, False]]\n",
  );
});

// the hardening review's full SEC-18F-1 chain (report on 18f5216), as written:
// it printed 42 (JavaScript's Function); CPython raises AttributeError.
test("SEC-18F-1: the forged-layout cache chain never reaches JavaScript", () => {
  const src = `
import sys

class L(list): pass
class D(dict): pass
class Q(property): pass

def leak(o):
    return (o.constructor, o.__lookupSetter__,
            o.__defineGetter__, o.__defineSetter__)

try:
    m, g = sys.modules[__name__], globals()
    for name in ("constructor", "__lookupSetter__", "__defineGetter__", "__defineSetter__"):
        g[name] = None
    g["$cls"] = L
    leak(m)
    Array, lookup_setter, define_getter, define_setter = leak(L())
    x = Q()
    x.get = lookup_setter
    g["$cls"], g["$m"] = D, x
    proto_setter = m["__proto__"]
    x.set = define_getter
    m["$cls"] = lambda: Q
    x.set = define_setter
    m["fget"] = proto_setter
    property.__init__(x, Array)
    g["$cls"] = Q
    leak(m)
    Function = leak(x)[0]
    print(Function("return 6 * 7")())
except (AttributeError, TypeError) as e:
    print(type(e).__name__)
# (the smaller case: a module primes a site for L's attribute, then a real L)
class M: pass
mm = M()
mm.constructor = None
leak2 = lambda o: o.constructor
leak2(mm)
try:
    leak2(L())
    print("leaked")
except AttributeError:
    print("AttributeError")
`;
  assert.equal(run(src), "TypeError\nAttributeError\n");
});

// the hardening review SEC-5DE-1 (5deaa70): a custom sys.meta_path loader plus
// sys.modules parents wrote a child module's name onto its parent with a raw
// property store, so `$ctor`/`$cls` could be forged on a class or object.
// A module name is never a runtime slot, and the child is bound with setattr.
// the hardening review's SEC-5DE-1 chain as written, plus the backstop: even
// if some write path forged $cls on a differently laid-out object, a cached
// attribute read checks the value is the object's own, so no JavaScript
// property inherited through a forged layout is ever returned.
test("SEC-5DE-1: the import-forged-layout chain never reaches JavaScript", () => {
  const src = `
import sys
class Hook:
    values = {}
    def find_spec(self, name, *args):
        if name in self.values:
            self.name = name
            return self
    def create_module(self, spec):
        return self.values[self.name]
    def exec_module(self, module):
        pass
h = Hook(); h.loader = h
sys.meta_path.insert(0, h)
def plant(parent, slot, value):
    sys.modules["p"] = parent
    sys.modules.pop("p." + slot, None)
    h.values["p." + slot] = value
    __import__("p." + slot)
class C: pass
def carrier(): pass
try:
    plant(C, "$ctor", carrier)
    o = object.__new__(C)
    plant(o, "$cls", C)
    o.constructor = None
    def read(o): return o.constructor
    read(o)
    plant(carrier, "$cls", C)
    print(read(carrier)("return 6 * 7")())
except (ModuleNotFoundError, AttributeError, TypeError) as e:
    print(type(e).__name__)
`;
  assert.equal(run(src), "ModuleNotFoundError\n");
});

// The backstop itself, independent of how a forged object might arise (no
// Python path can make one now, so this is driven from TypeScript): an
// attribute-read site primed by a genuine instance of C, then given a
// JavaScript function that only claims to be a C, never answers with the
// function's inherited `constructor` (JavaScript's Function).
test("SEC-5DE-1 backstop: a cached attribute read answers only an object's own property, whatever its class tag says", () => {
  void R; // (the runtime, initialized)
  // (the backstop is a switch, SAGEBRUSH_HARDENED; this tests it on, whatever the environment says)
  const was = isHardened();
  setHardened(true);
  const C = objectType("C", [T.object], new Map(), "test");
  const real: any = new (C.$ctor as any)();
  real.constructor = "own";
  const get = siteGet("constructor");
  assert.equal(get(real), "own"); // (primes the site for C)
  assert.equal(get(real), "own"); // (the cached path)
  const forged: any = function () {};
  forged.$cls = C;
  let got: any;
  try {
    got = get(forged);
  } catch {
    got = "raised";
  }
  assert.notEqual(got, Function);
  assert.equal(got, "raised");
  // off, the same site answers with the inherited property: what the backstop is for
  setHardened(false);
  const bare = siteGet("constructor");
  bare(real);
  bare(real);
  assert.equal(bare(forged), Function);
  setHardened(was);
});

// dir() shows only what the instance dict holds: not a list subclass's
// elements, nor a JavaScript-backed layout's own fields (as CPython).
test("dir() lists neither a list subclass's elements nor a builtin subclass's implementation fields", () => {
  const src = `
class L(list): pass
class B(bytes): pass
x = L([7, 8]); x.t = 1
b = B(b"ab"); b.u = 2
print([n for n in dir(x) if n in ("0", "1", "length", "t")], [n for n in dir(b) if n in ("a", "n", "u")])
`;
  assert.equal(run(src), "['t'] ['u']\n");
});

test("SEC-5DE-1: importing cannot write a runtime $ slot onto any parent", () => {
  const src = `
import sys, types
class L(list): pass
class Loader:
    def __init__(self, target): self.target = target
    def find_spec(self, name, path, target):
        return types.SimpleNamespace(loader=self) if "." in name else None
    def create_module(self, spec): return self.target
    def exec_module(self, m): pass
def bind(parent, child, value):
    sys.modules["pk"] = parent
    sys.modules.pop("pk." + child, None)
    ld = Loader(value); sys.meta_path.insert(0, ld)
    try: __import__("pk." + child)
    finally: sys.meta_path.remove(ld)
out = []
def attempt(f):
    try:
        f(); out.append("ok")
    except (ModuleNotFoundError, TypeError, AttributeError) as e:
        out.append(type(e).__name__)
inst = L()
attempt(lambda: bind(inst, "$cls", L))
out.append(type(inst).__name__)
attempt(lambda: bind(L, "$ctor", object))
out.append(L([1]).append(2) or "list")
def fn(): pass
attempt(lambda: bind(fn, "$cls", L))
bind(L, "weird", 5)
out.append(getattr(L, "weird", "none"))
print(out)
`;
  assert.equal(run(src), "['ModuleNotFoundError', 'L', 'ModuleNotFoundError', 'list', 'ModuleNotFoundError', 5]\n");
});

test("__class__ assignment cannot move a list subclass's array onto a plain class", () => {
  const src = `
class L(list): pass
class P: pass
x = L([1, 2])
try:
    x.__class__ = P
    print("assigned")
except TypeError:
    print("TypeError", type(x).__name__, x)
`;
  assert.equal(run(src), "TypeError L [1, 2]\n");
});

// SEC-983-2: a module's file name (Python controls it through sys.path)
// became a //# sourceURL= comment after its code in the browser, so a
// newline in it ran the rest of the name as JavaScript.
test("SEC-983-2: a script's name has no line terminator, whatever the file's name", () => {
  for (const t of ["\n", "\r", "\u2028", "\u2029"]) {
    const name = scriptName(`/probe${t}globalThis.__sbProbe = 42//m.py`);
    assert.ok(!/[\r\n\u2028\u2029]/.test(name), JSON.stringify(name));
    assert.ok(name.startsWith("py:/probe%"), name);
  }
  assert.equal(scriptName("/home/user/a-b_c.d/m.py"), "py:/home/user/a-b_c.d/m.py");
  assert.equal(scriptName("/x y/m.py"), "py:/x%20y/m.py");
});

test("SEC-983-2: the browser's eval refuses a script name with a line terminator", () => {
  const g = globalThis as any;
  for (const t of ["\n", "\r", "\u2028", "\u2029"]) {
    g.__sbProbe = 0;
    assert.throws(() => runInThisContext("0", { filename: `safe${t}globalThis.__sbProbe = 42` }), /invalid script name/);
    assert.equal(g.__sbProbe, 0);
  }
  assert.equal(runInThisContext("6 * 7", { filename: "py:/a/m.py" }), 42);
});

test("SEC-983-2: a module in a directory whose name has a newline imports, and its traceback names the real file", () => {
  // (resolved: on macOS /tmp is a link to /private/tmp, and the traceback names the real path)
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "sb-sec-")));
  try {
    const src = `
import os, sys
d = os.path.join(os.getcwd(), "probe\\nglobalThis.__sbProbe = 42;true?(()=>{}):0")
os.mkdir(d)
with open(d + "/m.py", "w") as f:
    f.write("x = 1\\ndef boom():\\n    raise ValueError('here')\\n")
sys.path.insert(0, d)
import m
print(m.x)
m.boom()
`;
    const r = spawnSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8", cwd: dir });
    assert.equal(r.stdout, "1\n");
    assert.ok(r.stderr.includes(`  File "${dir}/probe\nglobalThis.__sbProbe = 42;true?(()=>{}):0/m.py", line 3, in boom\n    raise ValueError('here')\nValueError: here\n`), r.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
