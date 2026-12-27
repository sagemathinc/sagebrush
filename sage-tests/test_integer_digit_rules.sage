# Integer(digits, base): which values are digits and bases, in what order things are read, and who takes a base.
import numpy as np
from decimal import Decimal
from fractions import Fraction
def show(label, f):
    try:
        print(label, "->", f(), flush=True)
    except Exception as e:
        print(label, "->", type(e).__name__, flush=True)
class ByInt:
    def __int__(self): return int(5)
class ByIndex:
    def __index__(self): return int(5)
class ByRing:
    def _integer_(self, R): return R(3)
class BadRing:
    def _integer_(self, R): return "x"
class Raises:
    def _integer_(self, R): raise ValueError("no")
class SubInt(int):
    def __int__(self): return int(9)
class SubStr(str): pass
class Low:
    def _integer_(self, *a): return ZZ(4)
    def __gt__(self, x): return False
class High:
    def _integer_(self, *a): return ZZ(4)
    def __gt__(self, x): return True
class One:
    def _integer_(self, *a): return ZZ(1)
    def __gt__(self, x): return True
class Unread:
    def __gt__(self, x): return True
values = [("Decimal", Decimal("3.5")), ("whole Decimal", Decimal(int(3))), ("Fraction", Fraction(int(3), int(1))), ("float32", np.float32(3)),
    ("float64", np.float64(3)), ("float64 3.5", np.float64(3.5)), ("int8", np.int8(3)), ("uint64", np.uint64(3)), ("numpy bool", np.bool_(True)),
    ("array", np.array(3)), ("ByInt", ByInt()), ("ByIndex", ByIndex()), ("ByRing", ByRing()), ("BadRing", BadRing()), ("Raises", Raises()),
    ("SubInt", SubInt(3)), ("SubStr", SubStr("3")), ("Low", Low()), ("High", High()), ("One", One()), ("Unread", Unread()),
    ("float", float(3)), ("inf", float("inf")), ("-inf", float("-inf")), ("nan", float("nan")), ("complex", complex(3)), ("True", True), ("None", None),
    ("QQ", QQ(3)), ("1/2", 1/2), ("RDF", RDF(3)), ("CDF", CDF(3)), ("SR", SR(3)), ("SR 1/2", SR(1/2)), ("GF", GF(7)(3)), ("Mod", Mod(3, 10)),
    ("padic", Qp(5)(3)), ("QQbar", QQbar(3)), ("poly", QQ["x"](3)), ("nf", QuadraticField(2, "w")(3)), ("nf gen", QuadraticField(2, "w").gen()),
    ("list", [3]), ("tuple", (3,)), ("range", range(3)), ("dict", {1: 2}), ("vector", vector([1, 2])), ("type", int)]
for name, v in values:
    show(name + " digit", lambda: ZZ([v, 2], 10))
    show(name + " base", lambda: ZZ([1, 2], v))
    show(name + " keyword base", lambda: Integer([1, 2], base=v))
    show(name + " no digits", lambda: ZZ([], v))
class Rev(list):
    def __getitem__(self, i): return list.__getitem__(self, -i - 1)
class RevT(tuple):
    def __getitem__(self, i): return tuple.__getitem__(self, -i - 1)
class Iter(list):
    def __iter__(self): return iter([9, 8])
class Short(list):
    def __len__(self): return 1
class Long(list):
    def __len__(self): return 5
class Itself(list):
    def _integer_(self, *a): return ZZ(7)
class Named(list): __module__ = "sage_tools"
class NamedT(tuple): __module__ = "_sage_x"
class Prints(list):
    def __getitem__(self, i): print("item", i); return list.__getitem__(self, i)
for C in (Rev, RevT, Iter, Short, Long, Itself, Named, NamedT):
    show(C.__name__, lambda: (ZZ(C([1, 2]), 10), Integer(C([1, 2]), 10)))
    show(C.__name__ + " base 1", lambda: ZZ(C([1, 2]), 1))
show("items and digits in turn", lambda: ZZ(Prints([1, "q", 3]), 10))
show("the base first", lambda: ZZ(Prints([1, "q", 3]), 1))
g = PermutationGroupElement("(1,2,3)(4,5)")
p = g.cycle_type()
show("cycle type", lambda: ZZ(p, 10))
show("cycle type", lambda: (p, p == [3, 2], p[0], p + [5], p.index(2), p < Partition([4, 1]), p >= [3, 2], max(p), len(p), tuple(p)))
show("cycle types", lambda: sorted(set(h.cycle_type() for h in SymmetricGroup(4))))
show("no fixed points", lambda: SymmetricGroup(3)("(1,2)").cycle_type(singletons=False))
show("two bases", lambda: ZZ(SR(3), 2, base=5))
show("two bases", lambda: ZZ([1, 2], 2, base=5))
show("base only", lambda: ZZ(base=10))
show("base only", lambda: Integer(base=10))
for name, v in [("4/2", 4/2), ("GF", GF(7)(3)), ("Mod", Mod(3, 10)), ("padic", Qp(5)(3)), ("poly", QQ["x"](3)), ("5", 5), ("2.0", 2.0),
                ("True", True), ("None", None), ("SR", SR(3)), ("ByRing", ByRing()), ("'11'", "11"), ("QQbar", QQbar(3))]:
    show(name + ", 2", lambda: ZZ(v, 2))
    show(name + ", base=2", lambda: ZZ(v, base=2))
    if name != "poly": show(name + ", Integer", lambda: Integer(v, 2))
