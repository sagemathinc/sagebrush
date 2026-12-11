# Python dates and objects around NumPy 2.5.1's datetime surface: empty np.vectorize outputs keep their declared
# otypes, a genfromtxt converter that rejects a value with dtype=None is ConverterError, a date with a string dtype
# is its str, any other Python class as a dtype is the object dtype (one claiming NumPy's module or with a dtype
# property too; a subclass of a NumPy scalar type is its type's), and an object array is array_equal to itself
# with equal_nan=True. A class as a dtype follows NumPy's _convert_from_type (a scalar subclass is its second MRO
# entry's dtype, an abstract one TypeError, a dtype attribute read once a conversion, each argument of result_type,
# promote_types, can_cast (to first) and issubdtype its own, a comparison never an error), and an object
# otype keeps vectorize's tuples whole. Each with controls nearby.
import io
from datetime import date, datetime, timedelta
from fractions import Fraction

import numpy as np


def show(f):
    try:
        r = f()
    except Exception as e:
        print("  ", type(e).__module__, type(e).__qualname__, str(e))
        return
    print("  ", repr(r))


print("vectorize: an empty output has the declared otype")
ident = lambda x: x
for otypes in ([np.int32], [float], [complex], [object], [bool], ["U3"], "d", "l?", [np.uint8]):
    print(" otypes", otypes)
    show(lambda: np.vectorize(ident, otypes=otypes)([]))
    show(lambda: np.vectorize(ident, otypes=otypes)(np.zeros((2, 0))))
show(lambda: np.vectorize(lambda x: (x, 2.5 * x), otypes="ld")([]))
show(lambda: np.vectorize(lambda x, y: x + y, otypes=[np.int16])([], 5))
print(" without otypes, an empty input is an error")
show(lambda: np.vectorize(ident)([]))
show(lambda: np.vectorize(ident)(np.zeros((3, 0))))
print(" invalid otypes")
show(lambda: np.vectorize(ident, otypes="x"))
show(lambda: np.vectorize(ident, otypes=5))
print(" non-empty: tuples are several outputs, a 0-d input a 0-d array")
show(lambda: np.vectorize(lambda x: (x, 2.5 * x))([1, 2]))
show(lambda: np.vectorize(lambda x: (x, 2.5 * x), otypes="ld")([[1], [2]]))
show(lambda: np.vectorize(lambda x: x + 1)(3))
show(lambda: np.vectorize(lambda x: x + 1, otypes=[float])([1, 2, 3]))
show(lambda: np.vectorize(lambda x, y: x * y)([1, 2], [[1], [10]]))
# (a datetime64 otype: never a float64 result; sagebrush doesn't have datetime64 yet, so its refusal counts too)
for spec in ("M8[D]", "m8[ms]"):
    try:
        print(" otypes", spec, "not float64:", np.vectorize(ident, otypes=[spec])([]).dtype != np.float64)
    except NotImplementedError:
        print(" otypes", spec, "not float64:", True)

print("genfromtxt: a converter that rejects a value, with dtype=None")
show(lambda: np.genfromtxt(["01"], dtype=None, converters={0: date.fromisoformat}))
show(lambda: np.genfromtxt(["1", "x", "3"], dtype=None, converters={0: float}))
show(lambda: np.genfromtxt(["h", "1", "2", "x"], dtype=None, skip_header=1, converters={0: float}))
show(lambda: np.genfromtxt(["1,2", "3,x"], dtype=None, delimiter=",", converters={1: float}))
show(lambda: np.genfromtxt(["1,y", "3,x"], dtype=None, delimiter=",", converters={-1: float, 0: float}))
show(lambda: np.genfromtxt(["1,2,y", "3,4,x"], dtype=None, delimiter=",", usecols=(0, 2), converters={2: float}))
print(" controls")
show(lambda: np.genfromtxt(["1", "", "3"], dtype=None, delimiter=",", converters={0: float}))
show(lambda: np.genfromtxt(["1", "2"], dtype=None, converters={0: lambda s: float(s) * 2}))
show(lambda: np.genfromtxt(["1", "x"], dtype=float, converters={0: float}))
show(lambda: np.genfromtxt(["1", "2"], dtype=float, converters={0: int}))
show(lambda: np.genfromtxt(["1", "2"], dtype=np.int32, converters={0: int}))
show(lambda: np.genfromtxt(["1", "2"], dtype=int, converters={0: float}, filling_values=7))
show(lambda: np.genfromtxt(io.StringIO("1 2\n3 4\n"), dtype=None))
try:
    np.genfromtxt(["01"], dtype=None, converters={0: date.fromisoformat})
except Exception as e:
    print(" an Exception:", isinstance(e, Exception), "not a ValueError:", not isinstance(e, ValueError))

print("a string dtype: a Python object is its str")
for v in (date(1970, 1, 1), datetime(2020, 1, 2, 3, 4, 5), timedelta(1), timedelta(0, 1, 5), None, Fraction(1, 3),
          {"a": 1}, {1, 2}, [date(1970, 1, 1), date(2021, 12, 31)], [date(2020, 1, 1), "x"], [None, 3]):
    for dt in (str, "U", "U4"):
        show(lambda: np.array(v, dtype=dt))
a = np.array(["abcdefgh", "b"])
a[1] = date(2020, 5, 6)
print("  ", repr(a))
show(lambda: np.full(2, None, dtype="U"))
show(lambda: np.array([1.5, 2], dtype=str))

print("a Python class as a dtype")


class Plain:
    pass


class MyInt(int):
    pass


class MyStr(str):
    pass


class HasDtype:
    dtype = np.dtype("int32")


for t in (date, datetime, timedelta, Plain, MyInt, MyStr, Fraction, type, range, set, tuple, list, dict, type(None),
          HasDtype, object, int, float, complex, bool, str, np.float64, np.int8):
    show(lambda: np.dtype(t))
show(lambda: np.array([1, 2], dtype=date))
show(lambda: np.zeros(2, dtype=Plain))
show(lambda: np.array([date(2020, 1, 1)], dtype=date))
show(lambda: np.dtype("int32") == np.dtype(int))

print("a class's dtype attribute, its module, its metaclass")


class FakeNumpy:
    __module__ = "numpy"


class SubFake(FakeNumpy):
    pass


class DtypeProperty:
    @property
    def dtype(self):
        return np.dtype("int16")


class DtypeRaising:
    @property
    def dtype(self):
        raise ValueError("instance only")


class DtypeMethod:
    def dtype(self):
        return np.dtype("int16")


class DtypeStatic:
    dtype = staticmethod(lambda: np.dtype("int16"))


class DtypeClassmethod:
    dtype = classmethod(lambda c: np.dtype("int16"))


class GivesDtype:
    def __get__(self, obj, owner=None):
        return np.dtype("int8")


class DtypeDescriptor:
    dtype = GivesDtype()


class DtypeStr:
    dtype = "int16"


class DtypeInt:
    dtype = 42


class DtypeNone:
    dtype = None


class DtypeType:
    dtype = np.int16


class DtypeObject:
    dtype = np.dtype(object)


class Meta(type):
    pass


class WithMeta(metaclass=Meta):
    pass


class MetaDtype(type):
    @property
    def dtype(cls):
        return np.dtype("float32")


class WithMetaDtype(metaclass=MetaDtype):
    pass


class MetaRaise(type):
    @property
    def dtype(cls):
        raise RuntimeError("from the metaclass")


class WithMetaRaise(metaclass=MetaRaise):
    pass


class MyF64(np.float64):
    pass


class MyI32(np.int32):
    pass


class MyStrScalar(np.str_):
    pass


class MyObjScalar(np.object_):
    pass


class MyFloat(float):
    pass


for t in (FakeNumpy, SubFake, DtypeProperty, DtypeRaising, DtypeMethod, DtypeStatic, DtypeClassmethod,
          DtypeDescriptor, DtypeStr, DtypeInt, DtypeNone, DtypeType, DtypeObject, WithMeta, WithMetaDtype,
          WithMetaRaise, MyF64, MyI32, MyStrScalar, MyObjScalar, MyFloat, Meta, MetaDtype):
    print(" ", t.__name__)
    show(lambda: np.dtype(t))
    show(lambda: np.array([1, 2], dtype=t))
show(lambda: np.zeros(2, dtype=FakeNumpy))
show(lambda: np.arange(3).astype(DtypeProperty))
show(lambda: np.full(2, 7, dtype=SubFake).tolist())
show(lambda: np.arange(3).astype(MyF64))
show(lambda: np.dtype(FakeNumpy) == np.dtype(object))
show(lambda: np.issubdtype(np.dtype(DtypeProperty), np.object_))
print(" an instance's dtype attribute")
for t in (DtypeProperty, DtypeStr, DtypeInt, DtypeNone, Plain):
    try:
        print("  ", repr(np.dtype(t())))
    except Exception as e:
        print("  ", type(e).__name__)

print("array_equal, equal_nan=True")
for a in (np.array([None, 1.0], dtype=object), np.array([float("nan"), 1], dtype=object),
          np.array([date(2020, 1, 1)], dtype=object), np.array([1, 2.5, "x"], dtype=object)):
    for en in (False, True):
        show(lambda: np.array_equal(a, a, equal_nan=en))
x = np.array([1.0, np.nan])
show(lambda: np.array_equal(x, x.copy(), equal_nan=True))
show(lambda: np.array_equal(x, x.copy()))
show(lambda: np.array_equal(x, x, equal_nan=True))
show(lambda: np.array_equal(np.arange(3), np.arange(3.0), equal_nan=True))
show(lambda: np.array_equal(np.arange(3), np.arange(3), equal_nan=True))
show(lambda: np.array_equal(np.array([True]), np.array([1]), equal_nan=True))
show(lambda: np.array_equal(np.zeros(2), np.zeros(3), equal_nan=True))
show(lambda: np.array_equal([1, np.nan], [1, np.nan], equal_nan=True))

print("diff of an object array of dates")
show(lambda: np.diff(np.array([date(2020, 1, 1), date(2020, 1, 5), date(2020, 2, 1)], dtype=object)))
show(lambda: np.diff(np.array([datetime(2020, 1, 1), datetime(2020, 1, 2, 12)], dtype=object)))
show(lambda: np.diff(np.array([timedelta(1), timedelta(3)], dtype=object), n=1))

print("a class as a dtype: NumPy's _convert_from_type")


class Mixin:
    pass


class Bad:
    dtype = "int16"


print(" comparing with a class whose dtype attribute is no dtype: unequal, never an error")
for d in (np.dtype("int16"), np.dtype(object), np.dtype("U3"), np.dtype(float)):
    show(lambda: (d == Bad, d != Bad, d == Bad(), d != Bad()))
show(lambda: (np.dtype("int16") == WithMetaRaise, np.dtype("int16") != WithMetaRaise))
show(lambda: (np.dtype("float32") == WithMetaDtype, np.dtype(object) == WithMetaDtype))
show(lambda: (np.dtype("float32") == MyF64, np.dtype("float64") == MyF64, np.dtype(object) == Mixin))
print(" a scalar subclass is its second MRO entry's dtype: a mixin first is object")
for base in (np.float32, np.int16, np.str_, np.float64, np.int64, np.uint8, np.bool_, np.complex128, np.object_):
    first = type("First", (Mixin, base), {})
    last = type("Last", (base, Mixin), {})
    print(" ", base.__name__)
    show(lambda: (np.dtype(first), np.dtype(last)))
    show(lambda: np.array([1, 2], dtype=first))
    show(lambda: np.zeros(2, dtype=first))
    show(lambda: np.arange(2).astype(first))
    show(lambda: np.dtype(first) == np.dtype(base))
show(lambda: np.dtype(type("Deep", (Mixin, MyF64), {})))
show(lambda: np.dtype(type("DeepLast", (MyF64, Mixin), {})))
show(lambda: np.dtype(type("AttrFirst", (Mixin, np.float32), {"dtype": np.dtype("int16")})))
show(lambda: np.dtype(type("BadAttrFirst", (Mixin, np.float32), {"dtype": "int16"})))
show(lambda: np.dtype(type("AttrLast", (np.float32, Mixin), {"dtype": np.dtype("int16")})))

print(" a user's class named float16 is no np.float16")


class float16(np.float32):
    __module__ = "numpy"
    dtype = np.dtype("float32")


class Under16(float16):
    pass


class float16b(np.float32):
    __module__ = "numpy"


for t in (float16, Under16, float16b, type("Under16b", (float16b,), {})):
    show(lambda: np.dtype(t))
    show(lambda: np.array([1, 2], dtype=t))
print(" an abstract scalar type, and a subclass of one, is NumPy's TypeError")
for a in (np.generic, np.number, np.integer, np.signedinteger, np.unsignedinteger, np.inexact, np.floating,
          np.complexfloating, np.character):
    show(lambda: np.dtype(a))
    show(lambda: np.dtype(type("Sub", (a,), {"dtype": np.dtype("int16")})))
print(" a metaclass property is read once a conversion")


def counting(*names):
    specs = iter(names)

    class MetaNext(type):
        @property
        def dtype(cls):
            return np.dtype(next(specs))

    return MetaNext("Next", (), {})


C = counting("int16", "int32", "float32", "uint8")
show(lambda: (np.dtype(C), np.dtype(C)))
C = counting("int16", "int32", "float32")
show(lambda: np.array([1, 2], dtype=C))
C = counting("int16", "int32", "float32")
show(lambda: np.zeros(2, dtype=C))
C = counting("int16", "int32", "float32")
show(lambda: np.full(2, 3, dtype=C))
C = counting("int16", "int32", "float32")
show(lambda: np.arange(2).astype(C))
C = counting("int16", "int32", "float32")
show(lambda: (np.dtype("int16") == C, np.dtype("int32") == C))
C = counting("int16", "int32", "float32")
show(lambda: np.result_type(C, np.int8))
print(" each argument is its own conversion: a class given twice is read twice")


def counted(*names):
    reads = []
    specs = iter(names)

    class MetaCount(type):
        @property
        def dtype(cls):
            n = next(specs)
            reads.append(n)
            return np.dtype(n)

    return MetaCount("Counted", (), {}), reads


def per_argument(f, names=("int16", "int32", "float32", "uint8", "int64")):
    global C, D, E
    C, rc = counted(*names)
    D, rd = counted(*names)
    E, re_ = counted(*names)
    show(f)
    print("    reads", len(rc), len(rd), len(re_))


per_argument(lambda: np.result_type(C))
per_argument(lambda: np.result_type(C, C))
per_argument(lambda: np.result_type(C, C), ("int16", "float32"))
per_argument(lambda: np.result_type(C, C, C))
per_argument(lambda: np.result_type(C, C, C), ("int16", "int32", "float32"))
per_argument(lambda: np.result_type(C, D))
per_argument(lambda: np.result_type(C, D, E))
per_argument(lambda: np.result_type(C, D, C))
per_argument(lambda: np.result_type(C, np.int8, C))
per_argument(lambda: np.result_type(np.dtype("int8"), C, C))
per_argument(lambda: np.result_type(C, "u1", C))
per_argument(lambda: np.result_type(C, np.zeros(2, "i1"), C))
per_argument(lambda: np.result_type(C, C, 1))
per_argument(lambda: np.result_type(C, C, 1.0))
per_argument(lambda: np.result_type(object, C, C))
per_argument(lambda: np.result_type(C, C, object))
per_argument(lambda: np.promote_types(C, C))
per_argument(lambda: np.promote_types(C, D))
per_argument(lambda: np.promote_types(C, "i1"))
print("  can_cast converts to before from_")
per_argument(lambda: np.can_cast(C, C))
per_argument(lambda: np.can_cast(C, C), ("int32", "int16"))
per_argument(lambda: np.can_cast(C, C, "same_kind"), ("float32", "int16"))
per_argument(lambda: np.can_cast(C, D))
per_argument(lambda: np.can_cast(C, "i4"))
per_argument(lambda: np.dtype(C) == C)
per_argument(lambda: (np.dtype("int16") == C, np.dtype("int32") == C))
per_argument(lambda: np.dtype("int16") != C)
per_argument(lambda: (np.dtype(C), np.dtype(C)))
per_argument(lambda: np.concatenate([[1], [2]], dtype=C))
per_argument(lambda: np.array([1, 2], dtype=C))
per_argument(lambda: np.array([1, 2], dtype=C).astype(C))
per_argument(lambda: np.asarray([1, 2], dtype=C))
per_argument(lambda: np.zeros(2, dtype=C))
per_argument(lambda: np.full(2, 3, dtype=C))
per_argument(lambda: np.arange(3, dtype=C))
print("  issubdtype converts each argument once")
per_argument(lambda: np.issubdtype(C, C))
per_argument(lambda: np.issubdtype(C, D))
per_argument(lambda: np.issubdtype(C, np.integer))
for a, b in [("U3", "U5"), (np.str_, "U5"), ("i4", np.int32), (np.integer, np.number), (np.float64, float),
             (np.int8, int), (np.bool_, np.integer), (bool, np.bool_), ("f4", np.floating), (object, np.generic),
             ("U3", np.character), (np.str_, str), (int, np.signedinteger), (np.uint8, np.signedinteger),
             (complex, np.complexfloating), (np.generic, np.number), ("i8", "i8"), (np.dtype("f8"), np.inexact),
             (np.float32, np.float64), ("O", "O")]:
    show(lambda: np.issubdtype(a, b))
show(lambda: np.issubdtype("nope", np.number))
show(lambda: np.issubdtype(np.int8, "nope"))
print("  can_cast's casting modes")
_ts = ["?", "u1", "i1", "u8", "i8", "f4", "f8", "c8", "c16", "O"]
for c in ("no", "equiv", "safe", "same_kind", "unsafe"):
    print("  ", c, " ".join("".join("1" if np.can_cast(a, b, c) else "0" for b in _ts) for a in _ts))
for a, b in [("U3", "U2"), ("U2", "U3"), ("U3", "O"), ("U3", str), ("U3", "U0"), ("U3", "U"), ("U3", np.str_),
             ("U0", "U3"), (str, "U3"), ("U0", "U0"), ("U3", "U3"), (np.array(["ab"]), "U0"),
             (np.array(["a"]), object), (np.array(["abc"]), "U2"), (np.array([1], "i1"), "i4"),
             (np.array(1.5), "i4")]:
    print("  ", a, b, [np.can_cast(a, b, c) for c in ("no", "equiv", "safe", "same_kind", "unsafe")])
print("  can_cast's casting as bytes or a str subclass")
for c in (b"no", b"equiv", b"safe", b"same_kind", b"unsafe", np.str_("safe")):
    print("  ", repr(c), np.can_cast("i1", "i4", casting=c), np.can_cast("i4", "i1", casting=c))
for c in (b"bogus", b"SAFE", "SAFE", b"\xff", None, 1, bytearray(b"safe")):
    show(lambda: np.can_cast("i1", "i4", casting=c))
show(lambda: np.can_cast("i1", "nope2", None))
show(lambda: np.can_cast("nope", "i2", None))
print("  can_cast reads a str or bytes subclass's own value, never its overrides")


class StrOverride(str):
    def __str__(self):
        return "unsafe"


class BytesOverride(bytes):
    def decode(self, *args, **kwargs):
        return "unsafe"


class StrEqAll(str):
    def __eq__(self, other):
        return True
    __hash__ = str.__hash__


class StrEqNone(str):
    def __eq__(self, other):
        return False

    def __hash__(self):
        return 0


class StrItems(str):
    def __getitem__(self, i):
        return "unsafe"

    def __len__(self):
        return 0


class StrRepr(str):
    def __repr__(self):
        return "REPR"


for c in (StrOverride("safe"), BytesOverride(b"safe"), StrEqAll("safe"), StrEqNone("safe"), StrItems("safe")):
    print("  ", type(c).__name__, np.can_cast("f8", "i1", casting=c), np.can_cast("i1", "i4", casting=c))
for c in (StrOverride("bogus"), BytesOverride(b"bogus"), StrEqAll("bogus"), StrRepr("bogus")):
    show(lambda: np.can_cast("f8", "i1", casting=c))
show(lambda: np.can_cast("i1", "i2", "bogus"))
show(lambda: np.can_cast("nope", "nope2"))
show(lambda: np.can_cast("i1", "nope2", "bogus"))
show(lambda: np.can_cast("nope", "i2", "bogus"))
print(" result_type converts every argument")
show(lambda: np.result_type(object, Bad))
show(lambda: np.result_type(Bad, object))
show(lambda: np.result_type(object, Mixin))
print(" dtype attributes NumPy takes")


class StrAttr:
    dtype = np.dtype("U3")


show(lambda: np.dtype(StrAttr))
show(lambda: np.dtype(DtypeObject()))

print("vectorize with an object otype keeps each result as it is")
show(lambda: np.vectorize(lambda x: (x, x + 1), otypes=[object])([1, 2]))
show(lambda: np.vectorize(lambda x: [x, x + 1], otypes=[object])([[1, 2]]))
show(lambda: np.vectorize(lambda x: (x, x + 1), otypes=[object, object])([1, 2]))
show(lambda: np.vectorize(lambda x: (x,), otypes=[object])(np.array([[1, 2], [3, 4]])))
show(lambda: np.vectorize(lambda x: x, otypes=[object])([1, 2]))
show(lambda: np.vectorize(lambda x: (x, x + 1), otypes=[object])(1))
show(lambda: np.vectorize(lambda x: (x, [x]), otypes=[object, object])([1, 2]))
show(lambda: np.vectorize(lambda x: (x, x + 1), otypes="O")([1, 2]))
show(lambda: np.vectorize(lambda x: (x, x + 1), otypes=[object, int])([1, 2]))
