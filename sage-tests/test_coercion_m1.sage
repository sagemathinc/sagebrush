# The coercion model's first parents (design/coercion.md, M1): ZZ, QQ and the Python and NumPy scalar types.
# The coercion API (has_coerce_map_from, coerce_map_from and its maps, coerce, construction), pushout, the
# operations of QQ with Python objects (Sage's texts), comparisons (a float in RDF, None below everything), and
# parent() of the Python and NumPy scalars.
#
# Left out, as known differences (design section 12.5 and the M1 pull request):
#   - an int is ZZ's element in Sagebrush (X6, known wrong until M1b's Integer type): parent(int(2)), int + numpy,
#     ZZ(2) + 'a' and ZZ's maps' value types;
#   - NumPy's own answers with a NumPy scalar on the left, or a NumPy bool or float on the right (numpy's scalars);
#   - Python's text for **, //, % and & with a str (Sage's names its own classes);
#   - (1, 2) * QQ(2), which CPython's slots refuse in Sage and Python's tuple takes here;
#   - pushouts with RDF, CDF, RR, polynomial rings and finite fields (their migrations, M2 to M5);
#   - categories (a functor's domain, a map's category_for and parent);
#   - QQ(1/2) - complex(1) and QQ(1/2) / complex(1): pyjs's complex arithmetic signs a zero imaginary part -0j;
#   - QQ(1/2) * np.array(...): Sagebrush's NumPy arrays don't take Sage's rationals (NumPy's side).
import numpy as np
from sage.categories.pushout import pushout
from sage.structure.coerce_exceptions import CoercionException

def show(label, f):
    try:
        v = f()
        print(label, "|", repr(v).replace("\n", "\\n"))
    except Exception as e:
        print(label, "| ERR", type(e).__name__, "|", str(e).replace("\n", "\\n"))

srcs = [("ZZ", ZZ), ("QQ", QQ), ("int", int), ("bool", bool), ("float", float), ("complex", complex), ("str", str),
        ("np.int8", np.int8), ("np.int16", np.int16), ("np.int32", np.int32), ("np.int64", np.int64),
        ("np.uint8", np.uint8), ("np.uint16", np.uint16), ("np.uint32", np.uint32), ("np.uint64", np.uint64),
        ("np.bool_", np.bool_), ("np.float32", np.float32), ("np.float64", np.float64), ("np.complex128", np.complex128)]
for tn, T in [("ZZ", ZZ), ("QQ", QQ)]:
    for sn, S in srcs:
        show("%s.has_coerce_map_from(%s)" % (tn, sn), lambda: T.has_coerce_map_from(S))
        show("%s.coerce_map_from(%s)" % (tn, sn), lambda: T.coerce_map_from(S))
show("QQ.has_coerce_map_from(RR)", lambda: QQ.has_coerce_map_from(RR))
show("QQ.has_coerce_map_from(QQ['x'])", lambda: QQ.has_coerce_map_from(QQ['x']))
show("QQ.has_coerce_map_from(GF(5))", lambda: QQ.has_coerce_map_from(GF(5)))
show("ZZ.has_coerce_map_from(1)", lambda: ZZ.has_coerce_map_from(1))
show("ZZ.coerce_map_from(None)", lambda: ZZ.coerce_map_from(None))
show("QQ._coerce_map_from_(ZZ)", lambda: QQ._coerce_map_from_(ZZ))

# maps
f = QQ.coerce_map_from(ZZ)
show("f(3), f(3).parent()", lambda: (f(3), f(3).parent()))
show("f.domain(), f.codomain()", lambda: (f.domain(), f.codomain()))
show("f(1/2)", lambda: f(1/2))
show("f.is_injective(), f.is_surjective()", lambda: (f.is_injective(), f.is_surjective()))
show("f == QQ.coerce_map_from(ZZ)", lambda: f == QQ.coerce_map_from(ZZ))
show("str(f)", lambda: str(f))
show("QQ.coerce_map_from(int)(5)", lambda: QQ.coerce_map_from(int)(5))
show("QQ.coerce_map_from(int)(5).parent()", lambda: QQ.coerce_map_from(int)(5).parent())
show("QQ.coerce_map_from(int)('a')", lambda: QQ.coerce_map_from(int)('a'))
show("ZZ.coerce_map_from(int)(5).parent()", lambda: ZZ.coerce_map_from(int)(5).parent())
show("ZZ.coerce_map_from(int)(1/2)", lambda: ZZ.coerce_map_from(int)(1/2))
show("QQ.coerce_map_from(bool).domain()", lambda: QQ.coerce_map_from(bool).domain())
show("QQ.coerce_map_from(bool)(True)", lambda: QQ.coerce_map_from(bool)(True))
show("QQ.coerce_map_from(bool)(True).parent()", lambda: QQ.coerce_map_from(bool)(True).parent())
show("QQ.coerce_map_from(np.int64)(np.int64(-7))", lambda: QQ.coerce_map_from(np.int64)(np.int64(-7)))
show("ZZ.coerce_map_from(np.uint8)(np.uint8(200)).parent()", lambda: ZZ.coerce_map_from(np.uint8)(np.uint8(200)).parent())

# coerce, and conversion against it: R(x) == R.coerce(x) wherever the coercion exists
for v in ["2", "int(2)", "True", "np.int64(3)", "np.uint8(3)", "4/2", "1/2", "0.5", "float(0.5)", "float(2)",
          "complex(1)", "'3'", "np.bool_(True)", "np.float64(2)", "None", "QQ['x'](3)"]:
    for tn, T in [("ZZ", ZZ), ("QQ", QQ)]:
        show("%s.coerce(%s)" % (tn, v), lambda: (T.coerce(eval(v)), T.coerce(eval(v)).parent()))
        show("%s(%s) == %s.coerce(%s)" % (tn, v, tn, v), lambda: T(eval(v)) == T.coerce(eval(v)) if T.has_coerce_map_from(parent(eval(v))) else "no coercion")
show("ZZ(np.bool_(True))", lambda: ZZ(np.bool_(True)))
show("QQ(np.bool_(True))", lambda: QQ(np.bool_(True)))
show("ZZ(np.int64(3)).parent()", lambda: ZZ(np.int64(3)).parent())
show("ZZ(np.uint64(2^63)).parent()", lambda: ZZ(np.uint64(2^63)).parent())
show("QQ.coerce(1/2) is", lambda: (lambda q: QQ.coerce(q) is q)(1/2))

# construction functors, pushout, CoercionException
F = QQ.construction()[0]
show("QQ.construction(), ZZ.construction()", lambda: (QQ.construction(), ZZ.construction()))
show("F.rank, F(ZZ), F.merge(F), str(F)", lambda: (F.rank, F(ZZ), F.merge(F), str(F)))
show("F(ZZ['x'])", lambda: F(ZZ['x']))
for a, b in [("ZZ", "QQ"), ("QQ", "ZZ"), ("ZZ", "ZZ"), ("QQ", "QQ"), ("QQ", "int"), ("int", "QQ"), ("ZZ", "int"),
             ("int", "int"), ("ZZ", "np.int64"), ("np.int8", "QQ"), ("bool", "ZZ"), ("QQ", "str"), ("str", "QQ")]:
    show("pushout(%s, %s)" % (a, b), lambda: pushout(eval(a), eval(b)))
show("issubclass(CoercionException, TypeError)", lambda: issubclass(CoercionException, TypeError))

# QQ with Python objects: Sage's answer or its text
for a, b in [("QQ(1/2)", "'a'"), ("QQ(1/2)", "[1]"), ("QQ(1/2)", "(1,)"), ("QQ(1/2)", "None"), ("QQ(1/2)", "{}"),
             ("QQ(1/2)", "set()"), ("QQ(3)", "'a'"), ("QQ(3)", "[1]"), ("QQ(2)", "(1, 2)"), ("QQ(2)", "b'a'"),
             ("QQ(1/2)", "b'a'"), ("'a'", "QQ(1/2)"), ("[1]", "QQ(1/2)"), ("None", "QQ(1/2)"), ("{}", "QQ(1/2)"),
             ("QQ(1/2)", "True"), ("QQ(1/2)", "float(1)"), ("float(1)", "QQ(1/2)"), ("QQ(1/2)", "complex(1)"),
             ("complex(1)", "QQ(1/2)"), ("QQ(1/2)", "np.int64(3)"), ("QQ(1/2)", "np.uint8(3)"), ("QQ(1/2)", "np.float64(1)")]:
    for o in ["+", "-", "*", "/"]:
        e = "%s %s %s" % (a, o, b)
        if e in ("QQ(1/2) - complex(1)", "QQ(1/2) / complex(1)"):
            continue
        show(e, lambda: (eval(e), parent(eval(e))))
show("QQ(1/2) + object() raises", lambda: QQ(1/2) + object())

# comparisons: in RDF with a float, CDF with a complex; with no common parent == is False; None is below everything
for a, b in [("QQ(1/3)", "float(1/3)"), ("QQ(1/10)", "float(0.1)"), ("QQ(2/3)", "float(2/3)"), ("QQ(1/2)", "float(0.5)"),
             ("QQ(10^400)", "float('inf')"), ("QQ(-10^400)", "float('-inf')"), ("QQ(1/3)", "complex(1/3)"),
             ("QQ(1/2)", "None"), ("None", "QQ(1/2)"), ("QQ(1/2)", "'a'"), ("'a'", "QQ(1/2)"), ("QQ(1/2)", "[1]"),
             ("QQ(1/2)", "complex(1)"), ("QQ(0)", "None")]:
    for o in ["==", "!=", "<", "<=", ">", ">="]:
        e = "%s %s %s" % (a, o, b)
        show(e, lambda: eval(e))
show("hash(QQ(2)) == hash(2), hash(QQ(1/2)) == hash(1/2)", lambda: (hash(QQ(2)) == hash(2), hash(QQ(1/2)) == hash(1/2)))
show("{QQ(2): 1}[2]", lambda: {QQ(2): 1}[2])

# parent() of the Python and NumPy scalars
for v in ["float(1)", "complex(1)", "True", "np.float64(1)", "np.float32(1)", "np.int8(1)", "np.int32(1)", "np.int64(1)",
          "np.uint64(1)", "np.bool_(True)", "np.complex128(1)", "1.5", "ZZ(2)", "1/2", "'a'", "[1]", "None"]:
    show("parent(%s)" % v, lambda: parent(eval(v)))

# Public observations alongside the model's guard and eviction tests.
class Legacy:
    def __radd__(self, n):
        return (parent(n), str(n))

show("QQ(2) + Legacy()", lambda: QQ(2) + Legacy())
show("QQ and ZZ integer maps share their domain", lambda: QQ.coerce_map_from(int).domain() is ZZ.coerce_map_from(int).domain())

class L(list):
    def __rmul__(self, n):
        return (parent(n), str(n))

class Inherited(L):
    pass

class Plain(list):
    pass

class Refuses(list):
    def __rmul__(self, n):
        return NotImplemented

show("QQ(2) * L()", lambda: QQ(2) * L())
show("QQ(1/2) * L()", lambda: QQ(1/2) * L())
show("QQ(1/2) * Inherited()", lambda: QQ(1/2) * Inherited())
show("QQ(2) * Plain([1])", lambda: QQ(2) * Plain([1]))
show("QQ(1/2) * Plain([1])", lambda: QQ(1/2) * Plain([1]))
show("QQ(1/2) * Refuses()", lambda: QQ(1/2) * Refuses())

class Both:
    def __eq__(self, other): return True
    def __ne__(self, other): return True

class EqOnly:
    def __eq__(self, other): return True

class NeOnly:
    def __ne__(self, other): return "custom"

show("QQ(2) == Both()", lambda: QQ(2) == Both())
show("QQ(2) != Both()", lambda: QQ(2) != Both())
show("QQ(2) != EqOnly()", lambda: QQ(2) != EqOnly())
show("QQ(2) != NeOnly()", lambda: QQ(2) != NeOnly())
# a hook's cleanup that fails leaves later arithmetic working
class _HM(type):
    def __hash__(cls):
        if cls.__dict__.get('_bad', False):
            raise ValueError('unhashable now')
        return type.__hash__(cls)
def _make():
    class T(metaclass=_HM):
        def __radd__(self, o):
            if type(self).__dict__.get('_warm', False):
                type(self)._bad = True
            return 'r'
    return T
_ts = [_make() for _ in range(64)]
for T in _ts:
    QQ(2) + T()
    T._warm = True
for T in _ts:
    try:
        QQ(2) + T()
    except Exception:
        pass
class Ordinary:
    def __radd__(self, o):
        return 'ordinary result'
print(QQ(2) + Ordinary())
# a reflected != gets an operand of its own type's value, never a converted float of another type
class TaggedFloat(float):
    def __ne__(self, other):
        if type(other) is not type(self) and type(other) in (float, complex):
            return True
        return float.__ne__(self, other)
class TaggedComplex(complex):
    def __ne__(self, other):
        if type(other) is not type(self) and type(other) in (float, complex):
            return True
        return complex.__ne__(self, other)
print(QQ(1)/2 != TaggedFloat(0.5), QQ(1)/2 != TaggedComplex(0.5))
# a sequence's reflected method assigned after a product was cached receives the original rational
class L(list):
    pass
print(QQ(2) * L([1]))
L.__rmul__ = lambda self, n: (parent(n), str(n))
print(QQ(2) * L([1]), QQ(1)/2 * L([1]))
# a float or complex subclass compares as its stored value, not its __float__ or __complex__
class F(float):
    def __float__(self):
        return 0.25
class C(complex):
    def __complex__(self):
        return 0.25j
q = QQ(1)/2
print(q == F(0.5), q == C(0.5), q != F(0.5), q != C(0.5))
# a sequence type's later __rmul__ may be a staticmethod or a classmethod
class L2(list):
    pass
print(QQ(2) * L2([1]))
L2.__rmul__ = staticmethod(lambda n: 0)
print(QQ(2) * L2([1]))
L2.__rmul__ = classmethod(lambda cls, n: 1)
print(QQ(2) * L2([1]))
# a hook whose type's hash failed once works again when the hash recovers
class _HM2(type):
    def __hash__(cls):
        if cls.__dict__.get('_bad', False):
            raise ValueError('unhashable now')
        return type.__hash__(cls)
class T2(metaclass=_HM2):
    _arm = False
    def __radd__(self, o):
        if T2._arm:
            T2._bad = True
        return 'ok'
print(QQ(2) + T2())
T2._arm = True
try:
    QQ(2) + T2()
except ValueError:
    pass
T2._arm = False
T2._bad = False
print(QQ(2) + T2())
# a proxy that reports a float or complex as its __class__ compares through its own methods
class Proxy:
    def __init__(self, value):
        self.value = value
    __class__ = property(lambda self: type(self.value))
    def __getattr__(self, name):
        return getattr(self.value, name)
    def __float__(self):
        return float(self.value)
    def __complex__(self):
        return complex(self.value)
    def __eq__(self, other):
        return self.value == other
    def __ne__(self, other):
        return self.value != other
for _v in (float("0.5"), complex("0.5")):
    _p = Proxy(_v)
    print(QQ(1)/2 == _p, QQ(1)/2 != _p)
# a proxy reporting complex with an exact rational value compares through its own method, never a rounded rational
_q3 = QQ(1)/3
class ExactComplex:
    __class__ = property(lambda self: complex)
    real, imag = _q3, 0
    def __eq__(self, other):
        if type(other) is complex:
            if other.imag:
                return False
            n, d = other.real.as_integer_ratio()
            other = QQ(n)/d
        return self.real == other
    def __ne__(self, other):
        return not self == other
_p3 = ExactComplex()
print(_q3 == _p3, _p3 == _q3, _q3 != _p3, _p3 != _q3)
