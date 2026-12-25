# Exceptions fields and instance dicts (test/exception-fields.test.ts); the .out is CPython 3.14.10s.
import json
L = [Exception(1), KeyError("k"), OSError(2, "x", "f"), OSError(2, "x"), FileNotFoundError(2, "n", "a", None, "b"), ImportError("m", name="n", path="p"), ModuleNotFoundError("m", name="q"), StopIteration(3), SystemExit(4), SyntaxError("m", ("f", 1, 2, "t")), UnicodeDecodeError("utf-8", b"\xff", 0, 1, "r"), UnicodeEncodeError("ascii", "\xff", 0, 1, "r"), NameError("n", name="z"), AttributeError("a", name="z", obj=3), ExceptionGroup("g", [ValueError(1)]), json.JSONDecodeError("m", "doc", 1), StopAsyncIteration(5), KeyboardInterrupt(), Warning("w"), AssertionError("x"), BlockingIOError(11, "x", 4), UnicodeError("z"), IndentationError("i", ("f", 1, 2, "t"))]
for e in L: print(type(e).__name__, vars(e), e.args)
import copy, pickle
for e in L:
    if isinstance(e, ExceptionGroup): continue
    e.extra = 1
    for f in (copy.copy, lambda x: pickle.loads(pickle.dumps(x))):
        g = f(e); print(type(g).__name__, g.args, vars(g), repr(str(g)))
    print(type(e.__reduce__()).__name__, len(e.__reduce__()), e.__reduce__()[2:])
def r(f):
    try: f()
    except BaseException as e: print(type(e).__name__, vars(e), e.args)
r(lambda: open("/nonexist")); r(lambda: 1/0); r(lambda: {}["a"]); r(lambda: int("x")); r(lambda: nope); r(lambda: (1).foo); r(lambda: __import__("nonex")); r(lambda: next(iter([]))); r(lambda: b"\xff".decode()); r(lambda: compile("(", "f", "exec")); r(lambda: json.loads("{"))
class E(Exception):
    def __init__(self, a, b): super().__init__(a); self.b = b
    args_seen = 1
print(vars(E(1, 2)), E(1, 2).args, repr(E(1, 2)))
class F(Exception):
    args = 5
f = F(1); print(f.args, vars(f), repr(str(f)), repr(f))
f = Exception.__new__(F, 7); print(BaseException.args.__get__(f), vars(f))
try: raise ValueError("x") from KeyError("y")
except ValueError as e:
    print(vars(e), e.__cause__, e.__suppress_context__); e.add_note("n"); print(vars(e), dir(e) == sorted(set(dir(e))), "args" in dir(e))
class S(Exception): __slots__ = ("args",)
s = S(1)
try: print(s.args)
except AttributeError as e: print(e)
print(str(s), repr(s))
class O(OSError): pass
o = O(2, "m", "f"); print(vars(o), o.errno, o.filename); o.errno = 3; print(o.errno, str(o), vars(o))
import traceback
print(traceback.format_exception_only(KeyError("k")), vars(Exception()) is vars(Exception()))
# descriptors, deletion, wrong receivers, a state from an older pickle, shadowing, __dict__ writes, several bases
for c, ns in ((OSError, ("errno", "strerror", "filename", "filename2")), (ImportError, ("msg", "name", "path", "name_from")), (SyntaxError, ("msg", "filename", "lineno", "offset", "text", "end_lineno", "end_offset", "print_file_and_line")), (UnicodeDecodeError, ("encoding", "object", "reason"))):
    print(c.__name__, [(n, type(vars(c)[n]).__name__, getattr(c, n) is vars(c)[n]) for n in ns])
o = OSError(2, "x", "f"); del o.errno, o.strerror; print(o.errno, o.strerror, vars(o), repr(str(o)))
try: OSError.errno.__get__(ValueError())
except TypeError as x: print(x)
i = ImportError("m"); i.name = 3; i.path = [1]; del i.path; print(i.name, i.path, i.msg, vars(i), i.__reduce__(), i.__getstate__())
class I2(ImportError): name = "mine"
z = I2("m", name="given"); print(z.name, vars(z)); z.name = "set"; print(z.name, vars(z))
v = ValueError(); v.__setstate__({"args": (7, 8), "w": 1}); print(v.args, vars(v), v.__setstate__(None))
for bad in (5, {3: 1}):
    try: v.__setstate__(bad)
    except TypeError as x: print(x)
v.__dict__ = {"args": 1, "q": 2}; print(v.args, vars(v), v.q)
class A(OSError, ValueError): pass
class B(KeyError, AttributeError): pass

a = A(5, "s", "g"); b = B("k"); print(vars(a), a.errno, a.args, vars(b), b.name, b.args, str(b))
class M: tag = 1
class N(M, OSError): pass
n = N(3, "t"); print(n.errno, vars(n), str(n), n.tag)
class K(Exception):
    def __init__(self, *a): self.name = "k"; self.msg = 2; self.filename = 3; super().__init__(*a)
k = K(1); print(vars(k), k.args, copy.copy(k).name, pickle.loads(pickle.dumps(k)).__dict__)
class P(Exception):
    @property
    def args(self): return ("p",)
print(P(4).args, str(P(4)), repr(P(4)), vars(P(4)))
try:
    try: raise KeyError(1)
    except KeyError: raise ValueError(2)
except ValueError as x: print(vars(x), repr(x.__context__), x.__suppress_context__, sorted(k for k in dir(x) if not k.startswith("_")))
g = ExceptionGroup("g", [ValueError(1), OSError(2, "a")]); g.t = 1
m, r = g.split(ValueError); print(vars(m), vars(r), m.args, g.derive([KeyError()]).args, copy.copy(g).args, vars(copy.copy(g)))
print({**vars(OSError(1, "a"))}, len(vars(SyntaxError("x"))), "args" in vars(ValueError(1)), hasattr(ValueError(1), "args"))
e = Exception(1); e.__dict__["args"] = 5; print(e.args, str(e), vars(e), pickle.loads(pickle.dumps(e)).args if False else 0)
import json as j
try: j.loads("[1,")
except ValueError as x: print(sorted(vars(x)), pickle.loads(pickle.dumps(x)).pos)
try: compile("x = (", "f", "exec")
except SyntaxError as x: print(vars(x), x.lineno, x.filename, x.args[1][:2]); y = pickle.loads(pickle.dumps(x)); print(y.lineno, y.text, y.msg)
for o in (OSError(), OSError(1), OSError(None, "x"), OSError(1, "a", None), OSError(1, None), OSError(1, "a", "f", None, "g")):
    print(str(o), o.errno, o.strerror, o.filename, o.filename2, o.__reduce__())
o = OSError(1, "a"); o.filename = None; print(str(o), o.__reduce__()); o.filename2 = None; print(str(o), o.__reduce__())
x = ValueError(); x.__traceback__ = None
try: x.__traceback__ = 5
except TypeError as y: print(y)
print(type(vars(BaseException)["__traceback__"]).__name__, x.with_traceback(None) is x)

# more than one exception base, fields given as None, entries of __dict__ with a field's name, __init__ called again
def e(f):
    try: return f()
    except BaseException as x: return "%s: %s" % (type(x).__name__, x)
class MI(ValueError, OSError): pass
class MJ(ValueError, ImportError): pass
class MK(OSError, ValueError): pass

class SL(ValueError): __slots__ = ("code",)
class SA(AttributeError): __slots__ = ("code",)
class RI(Exception):
    def __setstate__(self, s): print("setstate", s); super().__setstate__(s)
print("1", (lambda x: (x.errno, x.strerror, repr(vars(x)), str(x), x.args, x))(MI(3, "x")))
x = MI(3, "x", "f"); print("1", x.filename, x.filename2, copy.copy(x).filename, x.__reduce__()[1:], str(x))
x = MJ("m", name="n"); print("1", x.name, x.msg, x.path, vars(x), copy.copy(x).name, x.__reduce__()[1:])
x = MK(3, "x"); print("1", x.errno, vars(x), type(x).__mro__[1:3])
for kw in ({}, {"name": None}, {"path": None}, {"name_from": None}, {"name": "a", "path": None}): print("2", kw, e(lambda: ImportError("m", **kw).__reduce__()[1:]))
for kw in ({}, {"name": None}, {"obj": None}, {"name": "a", "obj": 5}): print("2", kw, e(lambda: AttributeError("m", **kw).__reduce__()[1:]), e(lambda: AttributeError("m", **kw).__getstate__()))
for kw in ({}, {"name": None}, {"name": "a"}): print("2", kw, e(lambda: NameError("m", **kw).__reduce__()[1:]))
for T in (ValueError, ImportError, OSError, AttributeError, NameError, KeyError, StopIteration, SyntaxError):
    x = T(1); vars(x); print("9", T.__name__, x.__reduce__()[1:]); x = T(1); print("9", x.__reduce__()[1:])
x = RI(1); vars(x); copy.copy(x); x = RI(1); copy.copy(x)
x = ImportError("m", name="n"); vars(x)["name"] = "fake"; print("10", x.__reduce__()[2], x.name)
x = ValueError(1); vars(x)["args"] = 42; x.__init__(2); print("10", x.args, vars(x)["args"], str(x), repr(x))
x = OSError(1, "a", "f"); vars(x).update(errno=9, strerror="b", filename="g"); print("10", str(x), x.errno, vars(x), x.__reduce__())
x = SyntaxError("m", ("f", 1, 2, "t")); vars(x).update(msg="k", lineno=9); print("10", str(x), x.lineno, x.msg)
x = OSError(1, "x", "a", None, "b"); x.__init__(3, "z", "c"); print("11", x.filename2, x.filename, str(x), x.args); x.__init__(5, "q"); print("11", x.filename2, x.filename, x.errno, str(x)); x.__init__("only"); print("11", x.filename2, x.filename, x.errno, x.strerror, str(x)); x.__init__(); print("11", x.errno, x.filename, str(x))
x = OSError(1, "x"); x.__init__("only"); print("11", x.errno, x.strerror, str(x), x.args)
x = UnicodeTranslateError("x", 0, 1, "err"); print("12", x.encoding); x.encoding = "q"; print("12", x.encoding, vars(x), x.object, x.reason, x.start, x.end, str(x)); del x.encoding; print("12", e(lambda: x.encoding))
for T, a in ((UnicodeDecodeError, ("ascii", b"x", 0, 1, "r")), (UnicodeEncodeError, ("ascii", "x", 0, 1, "r"))):
    x = T(*a); print("12", x.encoding, vars(x), x.__reduce__()); del x.reason; print("12", e(lambda: x.reason), repr(str(x))); del x.object; print("12", e(lambda: x.object), repr(str(x))); del x.encoding; print("12", e(lambda: x.encoding), repr(str(x)))
print("b", e(lambda: delattr(ValueError(1), "__dict__")), e(lambda: ValueError().with_traceback(3)), repr(ValueError().with_traceback(None)))
# OSError's arguments: a class with its own __init__ has none until OSError's is called; characters_written is an exact
# BlockingIOError's, of any number
class Custom(OSError):
    def __init__(self, msg): self.message = msg
class Late(OSError):
    def __init__(self, a, b): print("before", self.args, self.errno); super().__init__(a, b)
print(Custom("abc").args, repr(str(Custom("abc"))), Late(2, "x").args)
class Blk(BlockingIOError): pass
class Count(int): pass
class Idx:
    def __index__(self): return 6
class Flt:
    def __float__(self): return 6.0
for cls in (BlockingIOError, Blk, OSError):
    for third in (4, 3.5, 2j, Count(9), Idx(), Flt(), True, "f", b"f", None, 2**70):
        try: e = cls(11, "busy", third)
        except Exception as x: print(cls.__name__, type(x).__name__, x)
        else: print(cls.__name__, type(e).__name__, getattr(e, "characters_written", "unset"), type(e.filename).__name__, len(e.args))
