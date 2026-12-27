"""Copies of exceptions whose class has its own __init__ or __slots__: CPython 3.14.10 raises TypeError, runs __init__
again or loses the slots; here the copy has what the original has (design/python-deviations.md)."""
import copy, pickle
WAYS = (copy.copy, copy.deepcopy, *(lambda x, p=p: pickle.loads(pickle.dumps(x, p)) for p in range(6)))
def same(e, f):
    for w in WAYS:
        g = w(e); assert type(g) is type(e) and repr(f(g)) == repr(f(e)), (f(g), f(e))
    print(type(e).__name__, f(e))
class N1(ImportError):
    def __init__(self, x): super().__init__(x, name="guess")
class N2(AttributeError):
    def __init__(self, x): super().__init__(x, name="guess")
for T in (N1, N2):
    e = T("m"); e.name = None; same(e, lambda e: (e.name, e.args, vars(e)))
class L(SyntaxError):
    def __init__(self, x, y): self.args = (x,); self.lineno = y
same(L("msg", 23), lambda e: (e.lineno, e.args, vars(e)))
class Sh(Exception):
    args = 5
    def __init__(self, a, b): super().__init__(a)
same(Sh(7, 8), lambda e: (str(e), e.args, vars(e)))
class Ro(Exception):
    @property
    def args(self): return "p"
    def __init__(self, a, b): super().__init__(a)
same(Ro(7, 8), lambda e: (str(e), e.args, vars(e)))
class Fn(OSError):
    filename = "mine"
    def __init__(self, a): super().__init__(1, a, "f")
same(Fn("x"), lambda e: (str(e), e.filename, e.args, vars(e)))
class H(Exception):
    def __init__(self, n): super().__init__(hex(n))
same(H(15), lambda e: (e.args, vars(e)))
class Dbl(Exception):
    def __init__(self, n): super().__init__(n * 2)
same(Dbl(3), lambda e: (e.args, vars(e)))
class Sd(Exception): __slots__ = ("code",)
e = Sd("v"); e.code = 7; vars(e)["code"] = 42; same(e, lambda e: (e.code, vars(e), e.args))
class Se(OSError): __slots__ = ("code",)
e = Se(1, "x"); e.code = 7; vars(e).update(errno=9, args=3); same(e, lambda e: (e.code, e.errno, vars(e), e.args, str(e)))
class On(OSError):
    def __init__(self, n): super().__init__(n, None)
same(On(7), lambda e: (str(e), e.errno, e.strerror, e.args, vars(e)))
class Nn(NameError):
    def __init__(self, n, msg): super().__init__(msg, name=n)
same(Nn("q", "m"), lambda e: (e.name, e.args, vars(e)))
class St(StopIteration):
    def __init__(self, a, b): super().__init__(a); self.value = b
same(St(1, 2), lambda e: (e.value, e.args, vars(e)))
class Mi(ValueError, OSError):
    def __init__(self, a): super().__init__(a, "s", "f")
same(Mi(2), lambda e: (e.errno, e.filename, str(e), vars(e)))
class Gr(ExceptionGroup):
    def __init__(self, a, b): self.extra = 3
same(Gr("g", [ValueError(1)]), lambda e: (e.message, e.exceptions, e.args, vars(e)))
class Nw(Exception):
    def __new__(cls, a, b): return super().__new__(cls, a, b)
    def __init__(self, a, b): super().__init__(a, b); self.b = b
same(Nw(1, 2), lambda e: (e.args, vars(e)))
class Rs(Exception):
    def __init__(self, a, b): super().__init__(a); self.b = b
    def __setstate__(self, s): self.got = sorted(s); super().__setstate__(s)
e = Rs(1, 2); print(copy.copy(e).got)
class Aa(OSError):
    args = 5
    def __init__(self, a): super().__init__(a)
same(Aa(7), lambda e: (str(e), e.args, vars(e)))
class Ns(NameError):
    name = "unknown"
    def __init__(self, m): super().__init__(m, name=m)
class As(AttributeError):
    name = "unknown"
    def __init__(self, m): super().__init__(m, name=m)
same(Ns("x"), lambda e: (e.name, NameError.name.__get__(e), vars(e)))
same(As("x"), lambda e: (e.name, AttributeError.name.__get__(e), vars(e)))
class Vs(StopIteration):
    value = "mine"
    def __init__(self, m): super().__init__(m)
same(Vs("x"), lambda e: (e.value, StopIteration.value.__get__(e), vars(e)))
for bad in (3, (1, 2), ({}, {}, {}, {}), [], [None, {"x": 42}]):
    try: ValueError().__setstate__(bad); print("no error")
    except TypeError as x: print(x)
for k in ("$f_args", "$f_zz"):
    try: ValueError(1).__setstate__({k: 1}); print("no error")
    except AttributeError as x: print("refused", k)
# pickles written before __reduce__ was CPython's: a pair of dicts, the first with the fields too
class E(ValueError): __slots__ = ("code",)
class A(AttributeError): __slots__ = ("code",)
class C(ValueError): __slots__ = ("code",)
g = pickle.loads(b'\x80\x04\x95>\x00\x00\x00\x00\x00\x00\x00\x8c\x08__main__\x94\x8c\x01E\x94\x93\x94)\x81\x94}\x94(\x8c\x04args\x94\x8c\x01q\x94\x85\x94\x8c\x04note\x94K\x01u}\x94\x8c\x04code\x94K*s\x86\x94b.'); print(g.args, g.code, vars(g))
g = pickle.loads(b'\x80\x04\x95@\x00\x00\x00\x00\x00\x00\x00\x8c\x08__main__\x94\x8c\x01A\x94\x93\x94)\x81\x94}\x94(\x8c\x04args\x94\x8c\x01q\x94\x85\x94\x8c\x04name\x94\x8c\x01n\x94u}\x94\x8c\x04code\x94K*s\x86\x94b.'); print(g.args, g.code, g.name, vars(g))
g = pickle.loads(b'\x80\x04\x959\x00\x00\x00\x00\x00\x00\x00\x8c\x08__main__\x94\x8c\x01C\x94\x93\x94)\x81\x94}\x94(\x8c\x04args\x94\x8c\x01q\x94\x85\x94\x8c\x04code\x94K*u}\x94h\x08K\x07s\x86\x94b.'); print(g.args, g.code, vars(g))
