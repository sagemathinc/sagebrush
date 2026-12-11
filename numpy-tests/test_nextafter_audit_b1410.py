# Codex audit B1410: np.nextafter on float32 and float64, and np.spacing, bit for bit (results printed as their bits).
# The findings: an array-like converted once; a float32 subclass is float32; an int subclass is an int64 (by its
# value, not its __float__); a NaN's sign and payload kept; out='s type, casting and shape checks, out untouched where
# refused; np.errstate's under, over and invalid (a signalling NaN's); a Fraction refused; an empty result's strides.
# Controls: signed zeros, subnormals, exponent boundaries, infinities, NaN payloads and mixed widths.
import struct
import warnings
from fractions import Fraction

import numpy as np

warnings.simplefilter("always")


def f32(*bits):
    return np.frombuffer(struct.pack("<%dI" % len(bits), *bits), "f4")


def f64(*bits):
    return np.frombuffer(struct.pack("<%dQ" % len(bits), *bits), "f8")


def bits(r):
    a = np.asarray(r)
    code = {4: "I", 8: "Q"}[a.dtype.itemsize]
    return "%s %s %s" % (type(r).__name__, a.dtype, [hex(v) for v in struct.unpack("<%d%s" % (a.size, code), a.tobytes())])


def t(label, fn):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = bits(fn())
        except Exception as e:
            r = "%s %s" % ("TypeError" if type(e).__name__ in ("UFuncTypeError", "_UFuncOutputCastingError") else
                           type(e).__name__, e)
    print(label, r, [str(c.message) for c in w if c.category is RuntimeWarning])


# 1. an array-like's __array__ called once
class Flip:
    calls = 0

    def __array__(self, dtype=None, copy=None):
        Flip.calls += 1
        return np.array([1.0 if Flip.calls == 1 else -1.0], "f4")


t("array-like once", lambda: np.nextafter(Flip(), np.float32(0)))
print("calls", Flip.calls)
Flip.calls = 0
t("array-like once (second operand)", lambda: np.nextafter(np.float32(0), Flip()))
print("calls", Flip.calls)
Flip.calls = 0
t("spacing array-like once", lambda: np.spacing(Flip()))
print("calls", Flip.calls)


# 2. a float32 subclass is float32
class F(np.float32):
    pass


class D(np.float64):
    pass


t("float32 subclass", lambda: np.nextafter(F(1), 2.))
t("float32 subclass second", lambda: np.nextafter(np.float32(1), F(2)))
t("float64 subclass", lambda: np.nextafter(D(1), np.float32(2)))
t("spacing float32 subclass", lambda: np.spacing(F(1)))


# 3. an int subclass is an int64, by its value
class I(int):
    def __float__(self):
        return 2.0


class G(float):
    pass


t("int subclass", lambda: np.nextafter(np.float32(1), I(0)))
t("int subclass first", lambda: np.nextafter(I(0), np.float32(1)))
t("float subclass", lambda: np.nextafter(np.float32(1), G(2.)))
t("bool with float32", lambda: np.nextafter(np.float32(1), True))
t("weak int with float32", lambda: np.nextafter(np.float32(1), 0))
t("weak int with int16", lambda: np.nextafter(np.int16(1), 70000))
t("weak float with float32", lambda: np.nextafter(np.float32(1), 2.0))
t("weak float with int32", lambda: np.nextafter(np.int32(1), 2.0))
t("two weak", lambda: np.nextafter(1, 2.0))

# 4. NaN sign and payload, every pairing of quiet and signalling NaNs of both signs with a number
NANS32 = [0x7fc00002, 0xffc00003, 0x7f800004, 0xff800005, 0xffc00001]
for a in NANS32 + [0x3f800000]:
    for b in NANS32 + [0x3f800000]:
        t("f32 %s %s" % (hex(a), hex(b)), lambda: np.nextafter(f32(a)[0], f32(b)[0]))
t("f32 nan array", lambda: np.nextafter(f32(*NANS32), f32(0x3f800000)))
NANS64 = [0x7ff8000000000002, 0xfff8000000000003, 0x7ff0000000000004, 0xfff0000000000005, 0xfff8000000000001]
for a in NANS64 + [0x3ff0000000000000]:
    for b in NANS64 + [0x3ff0000000000000]:
        t("f64 %s %s" % (hex(a), hex(b)), lambda: np.nextafter(f64(a)[0], f64(b)[0]))
# (mixed widths: a float32 quiet NaN widened to float64, its payload shifted)
t("mixed f32 nan, f64", lambda: np.nextafter(f32(0xffc00001)[0], np.float64(1)))
t("mixed f64, f32 nan", lambda: np.nextafter(np.float64(1), f32(0xffc00001)[0]))
t("f32 nan, weak float", lambda: np.nextafter(f32(0xffc00001)[0], 1.0))
t("mixed f32 array, f64", lambda: np.nextafter(f32(0x3f800000, 0x00000001, 0x80000000), np.float64(-1)))

# controls: signed zeros, subnormals, exponent boundaries, infinities
CTRL32 = [0x0, 0x80000000, 0x1, 0x80000001, 0x2, 0x7fffff, 0x807fffff, 0x800000, 0x80800000, 0x3f800000, 0x3f7fffff,
          0xbf800000, 0x7f7fffff, 0xff7fffff, 0x7f800000, 0xff800000]
for a in CTRL32:
    t("f32 ctrl %s" % hex(a), lambda: np.nextafter(f32(a).repeat(len(CTRL32)), f32(*CTRL32)))
CTRL64 = [0x0, 0x8000000000000000, 0x1, 0x8000000000000001, 0xfffffffffffff, 0x10000000000000, 0x3ff0000000000000,
          0x3fefffffffffffff, 0xbff0000000000000, 0x7fefffffffffffff, 0xffefffffffffffff, 0x7ff0000000000000,
          0xfff0000000000000]
for a in CTRL64:
    t("f64 ctrl %s" % hex(a), lambda: np.nextafter(f64(a).repeat(len(CTRL64)), f64(*CTRL64)))
t("broadcast", lambda: np.nextafter(f32(0x0, 0x3f800000).reshape(2, 1), f32(0x80000000, 0x40000000, 0x0)))
t("0-d arrays", lambda: np.nextafter(np.array(1, "f4"), np.array(2, "f4")))

# 5. out=: its type, its tuple
t("out=0", lambda: np.nextafter(np.float32(1), np.float32(2), out=0))
t("out=[1.0]", lambda: np.nextafter(np.float32(1), np.float32(2), out=[1.0]))
t("out=None", lambda: np.nextafter(np.float32(1), np.float32(2), out=None))
t("out=(None,)", lambda: np.nextafter(np.float32(1), np.float32(2), out=(None,)))
t("out tuple of 2", lambda: np.nextafter(np.float32(1), np.float32(2), out=(np.zeros(1), np.zeros(1))))
t("spacing out=1", lambda: np.spacing(np.float32(1), out=1))

# 6. out='s cast: an int out refused, untouched
o = np.array([7], "i1")
t("int8 out", lambda: np.nextafter(np.array([1], "f4"), np.float32(2), out=o))
print("out after", o.tolist())
o = np.array([7, 7], "i8")
t("int64 out", lambda: np.nextafter([1, 2], 2.0, out=o))
print("out after", o.tolist())
o = np.zeros((), "i4")
t("spacing int32 out", lambda: np.spacing(np.float32(1), out=o))
print("out after", o.tolist())
for odt in ["f4", "f8", "c8", "c16"]:
    o = np.zeros(3, odt)
    r = np.nextafter(np.array([1, 2, 3], "f4"), np.float32(5), out=o)
    print("out", odt, r is o, bits(o.real if odt[0] == "c" else o))
o = np.zeros(3, "f4")
r = np.nextafter(np.array([1, 2, 3], "f8"), 5, out=o)
print("f8 into f4 out", r is o, bits(o))
o = np.zeros((2, 3), "f4")
r = np.nextafter(np.ones(3, "f4"), np.float32(2), out=o)
print("out broadcast", r is o, bits(o))
o = np.zeros((), "f4")
r = np.nextafter(np.float32(1), np.float32(2), out=o)
print("0-d out", type(r).__name__, r is o, bits(o))
o = np.zeros(1, "f4")
r = np.nextafter(np.float32(1), np.float32(2), out=(o,))
print("tuple out", r is o, bits(o))
t("out too small", lambda: np.nextafter(np.ones(3, "f4"), np.float32(2), out=np.zeros(1, "f4")))
t("out not broadcastable", lambda: np.nextafter(np.ones(3, "f4"), np.float32(2), out=np.zeros(2, "f4")))
t("operands not broadcastable", lambda: np.nextafter(np.ones(3, "f4"), np.ones(2, "f4")))
o = np.zeros(3, "f4")
o.flags.writeable = False
t("read-only out", lambda: np.nextafter(np.ones(3, "f4"), 2, out=o))
o = f32(0x3f800000, 0x0, 0x7f7fffff).copy()
r = np.nextafter(o, np.float32(np.inf), out=o)
print("in place", r is o, bits(o))

# 7. np.errstate: under, over, invalid (a signalling NaN's), each reported once per call, in NumPy's order
CASES = [("0 -> 1", f32(0x0)[0], np.float32(1)), ("min normal -> 0", f32(0x800000)[0], np.float32(0)),
         ("subnormal -> normal", f32(0x7fffff)[0], np.float32(1)), ("1 -> 2", np.float32(1), np.float32(2)),
         ("max -> inf", f32(0x7f7fffff)[0], np.float32(np.inf)), ("inf -> 0", np.float32(np.inf), np.float32(0)),
         ("-min sub -> 0", f32(0x80000001)[0], np.float32(0)), ("f64 0 -> 1", np.float64(0), 1.0),
         ("f64 max -> inf", f64(0x7fefffffffffffff)[0], np.inf), ("f32 snan", f32(0x7f800001)[0], np.float32(1)),
         ("f32 qnan", f32(0x7fc00001)[0], np.float32(1)), ("f64 snan", np.float64(1), f64(0x7ff0000000000001)[0]),
         ("0 -> -0", np.float32(0), np.float32(-0.)), ("-0 -> 0", np.float32(-0.), np.float32(0.))]
for mode in ["raise", "warn", "ignore"]:
    for label, a, b in CASES:
        with np.errstate(all=mode):
            t("%s %s" % (mode, label), lambda: np.nextafter(a, b))
for label, x, y in [("over before under", f32(0x7f7fffff, 0x0), f32(0x7f800000, 0x3f800000)),
                    ("under before invalid", f32(0x0, 0x7f800000), f32(0x3f800000, 0x7fc00000)),
                    ("over before invalid", f32(0x7f7fffff, 0x7f800001), f32(0x7f800000, 0x0)),
                    ("invalid", f32(0x7f800000, 0x7f800001), f32(0x7fc00000, 0x0))]:
    with np.errstate(all="raise"):
        t("raise " + label, lambda: np.nextafter(x, y))
    with np.errstate(all="warn"):
        t("warn " + label, lambda: np.nextafter(x, y))
with np.errstate(under="raise", over="warn"):
    t("under raise, over warn", lambda: np.nextafter(f32(0x7f7fffff, 0x0), f32(0x7f800000, 0x3f800000)))
t("default modes", lambda: np.nextafter(f32(0x0, 0x7f7fffff, 0x7f800001), f32(0x3f800000, 0x7f800000, 0x0)))
o = np.zeros(2, "f4")
with np.errstate(under="raise"):
    t("raise after the store", lambda: np.nextafter(f32(0x0, 0x3f800000), np.float32(2), out=o))
print("out after", bits(o))

# 8. a Fraction (an object to NumPy) refused, and other unsupported operands
t("Fraction", lambda: np.nextafter(Fraction(-1, 5), np.float32(0)))
t("Fraction second", lambda: np.nextafter(np.float32(0), Fraction(1, 5)))
t("complex", lambda: np.nextafter(np.float32(0), 1j))
t("complex64", lambda: np.nextafter(np.complex64(1), np.float32(0)))
t("object array", lambda: np.nextafter(np.array([1.0], object), 2.0))
t("spacing Fraction", lambda: np.spacing(Fraction(1, 5)))
t("spacing complex", lambda: np.spacing(1j))

# 9. np.spacing
SP32 = [0x0, 0x80000000, 0x1, 0x80000001, 0x7fffff, 0x800000, 0x1000000, 0x3f800000, 0xbf800000, 0x3fffffff,
        0x7f7ffffe, 0x7f7fffff, 0xff7fffff, 0x7f800000, 0xff800000, 0xffc00001, 0x7fc00002]
for v in SP32:
    t("spacing f32 %s" % hex(v), lambda: np.spacing(f32(v)[0]))
t("spacing f32 array", lambda: np.spacing(f32(*SP32)))
t("spacing f32 snan", lambda: np.spacing(f32(0x7f800001)[0]))
SP64 = [0x0, 0x8000000000000000, 0x1, 0x8000000000000001, 0xfffffffffffff, 0x10000000000000, 0x3ff0000000000000,
        0xbff0000000000000, 0x7fefffffffffffff, 0xffefffffffffffff, 0x7ff0000000000000, 0xfff0000000000000,
        0xfff8000000000001]
for v in SP64:
    t("spacing f64 %s" % hex(v), lambda: np.spacing(f64(v)[0]))
t("spacing f64 snan", lambda: np.spacing(f64(0x7ff0000000000001)[0]))
with np.errstate(under="raise"):
    for v in [0x1, 0xffffffffffffe, 0xfffffffffffff]:
        t("spacing f64 raise %s" % hex(v), lambda: np.spacing(f64(v)[0]))
for label, x in [("1", 1), ("1.0", 1.0), ("-0.0", -0.0), ("int16", np.int16(3)), ("uint16", np.uint16(2)),
                 ("int32", np.int32(3)), ("int64", np.int64(5)), ("1e308", 1e308), ("inf", np.inf),
                 ("list", [1., 2.]), ("empty f4", np.array([], "f4"))]:
    t("spacing " + label, lambda: np.spacing(x))
for mode in ["raise", "ignore"]:
    with np.errstate(all=mode):
        for v in [0x0, 0x80000000, 0x1, 0x80000001, 0x7ffffe, 0x7fffff, 0x807fffff, 0x800000, 0x7f7fffff, 0x7f800000,
                  0x7f800001]:
            t("spacing %s %s" % (mode, hex(v)), lambda: np.spacing(f32(v)[0]))
o = np.zeros(2)
r = np.spacing(np.array([1, 2], "f4"), out=o)
print("spacing out", r is o, bits(o))

# 10. an empty result's strides
print("strides", np.nextafter(np.empty((0, 2), "f4"), np.float32(2)).strides)
print("strides", np.nextafter(np.empty((0, 2), "f8"), 2).strides)
print("strides", np.nextafter(np.empty((3, 0), "f4"), np.empty((1, 0), "f4")).strides)
print("strides", np.spacing(np.empty((0, 3))).strides)
r = np.nextafter(np.empty((0, 2), "f4"), np.float32(2))
print("empty", r.dtype, r.shape)

# Codex review of daedaa16 (round 1)
# 1. distinct lengths, one after another (the bits read and written without struct's per-length format cache)
for n in (8192, 8193, 8200):
    r = np.nextafter(np.ones(n, "f4"), np.float32(2))
    print("length", n, r.dtype, r.shape, hex(np.frombuffer(r.tobytes(), "u4")[-1]))
# 2. object and string outs: a same-kind cast, written as NumPy writes it; datetime refused
for odt in ["O", "U32", "U3"]:
    o = np.zeros(1, odt)
    r = np.nextafter([1.0], 2.0, out=o)
    print("out", odt, r is o, repr(o.tolist()))
    o = np.zeros(2, odt)
    r = np.spacing(np.array([1.0, 2.0], "f4"), out=o)
    print("spacing out", odt, r is o, repr(o.tolist()))
o = np.zeros(1, "?")
t("bool out", lambda: np.nextafter([1.0], 2.0, out=o))


# 3. int subclasses past 2**53: an int64 or uint64 by value, refused past uint64
class J(int):
    pass


for v in [2**53 + 1, 2**63 - 1, 2**63, 2**64 - 1, 2**64, -2**63, -2**63 - 1, 2**70]:
    t("int subclass %d" % v, lambda: np.nextafter(J(v), 0.0))
    t("spacing int subclass %d" % v, lambda: np.spacing(J(v)))
t("int subclass with float32", lambda: np.nextafter(np.float32(1), J(2**53 + 1)))
t("int subclass with bool", lambda: np.nextafter(J(3), True))
t("list of int subclass", lambda: np.nextafter([J(2**63)], 0.0))
t("list of wide int subclass", lambda: np.nextafter([J(2**64)], 0.0))


# 4. numbers with __array__ are array-likes
class FA(Fraction):
    def __array__(self, dtype=None, copy=None):
        return np.array([1.0], "f4")


t("Fraction adapter", lambda: np.nextafter(FA(1, 2), np.float32(1)))
t("spacing Fraction adapter", lambda: np.spacing(FA(1, 2)))

# 5. an empty out computes nothing, so reports nothing
with np.errstate(all="raise"):
    t("empty out under", lambda: np.nextafter(0.0, 1.0, out=np.empty(0, "f4")))
    t("spacing empty out", lambda: np.spacing(np.float32(1e-45), out=np.empty(0, "f4")))
    t("empty out over", lambda: np.nextafter(f32(0x7f7fffff)[0], np.float32(np.inf), out=np.empty(0, "f4")))
    t("empty operand", lambda: np.nextafter(np.empty((0, 3)), np.zeros(3)))

# 6. a float32 signalling NaN widened to float64: invalid in the cast, before anything is stored
for b in [0xff800023, 0x7f800001, 0xffc00023]:
    for mode in ["raise", "warn", "ignore"]:
        o = np.zeros(1)
        with np.errstate(invalid=mode):
            t("widened %s %s" % (hex(b), mode), lambda: np.nextafter(f32(b), np.float64(2), out=o))
        print("out after", bits(o))
        with np.errstate(invalid=mode):
            t("widened no out %s %s" % (hex(b), mode), lambda: np.nextafter(np.float64(2), f32(b)[0]))
with np.errstate(invalid="raise"):
    t("f32 snan, f32 loop, f64 out", lambda: np.nextafter(f32(0xff800023), np.float32(2), out=np.zeros(1)))
    t("f64 snan, f32 out", lambda: np.nextafter(f64(0x7ff0000000000001), 2.0, out=np.zeros(1, "f4")))
    t("widened snan, empty out", lambda: np.nextafter(f32(0x7f800001), np.float64(2), out=np.empty(0)))


# (NumPy casts an operand of at most one dimension and 8192 elements ahead, whole: 'in cast', before the loop, even
# where nothing is iterated; any other is cast as iterated, its invalid reported with the loop's, after the store)
def snan_at_end(shape):
    a = np.ones(shape, "f4")
    a.reshape(-1)[-1] = f32(0x7f800001)[0]
    return a


for s, shp in [((1,), (5,)), ((3,), (2, 3)), ((3,), (0, 3)), ((1,), (0,)), ((1, 3), (2, 3)), ((2, 3), (2, 3)),
               ((2, 1), (2, 3)), ((2, 3), (0, 2, 3)), ((8192,), (8192,)), ((8193,), (8193,)), ((8193,), (0, 8193)),
               ((1, 8191), (2, 8191))]:
    with np.errstate(invalid="warn"):
        t("widened %s with %s" % (s, shp), lambda: np.nextafter(snan_at_end(s), np.zeros(shp)).shape)
o = np.zeros(8193)
with np.errstate(invalid="raise"):
    t("widened 8193, raise", lambda: np.nextafter(snan_at_end(8193), np.float64(2), out=o))
print("out after", bits(o[:2]), bits(o[-1:]))
o = np.zeros((2, 3))
with np.errstate(invalid="raise"):
    t("widened (2, 3), raise", lambda: np.nextafter(snan_at_end((2, 3)), np.float64(2), out=o))
print("out after", bits(o))
o = np.zeros(3)
with np.errstate(invalid="raise"):
    t("widened (3,), raise", lambda: np.nextafter(snan_at_end(3), np.float64(2), out=o))
print("out after", bits(o))

# 7. a weak operand's overflow into float32: 'in cast', before out='s checks
for mode in ["raise", "warn"]:
    with np.errstate(all=mode):
        t("weak 1e40 %s" % mode, lambda: np.nextafter(np.float32(1), 1e40))
        t("weak -1e40 %s" % mode, lambda: np.nextafter(np.float32(1), -1e40))
        t("weak 1e40 to inf %s" % mode, lambda: np.nextafter(f32(0x7f7fffff)[0], 1e40))
        t("weak 2**200 %s" % mode, lambda: np.nextafter(np.float32(0), 2**200))
        t("weak 2**200 int16 %s" % mode, lambda: np.nextafter(np.int16(0), 2**200))
        t("weak 1e40 empty out %s" % mode, lambda: np.nextafter(np.float32(1), 1e40, out=np.empty(0, "f4")))
        t("weak 1e40 int out %s" % mode, lambda: np.nextafter(np.float32(1), 1e40, out=np.empty(1, "i4")))
        t("weak 1e40 bad shape %s" % mode, lambda: np.nextafter(np.ones(3, "f4"), 1e40, out=np.zeros(2, "f4")))
        t("weak 1e-50 %s" % mode, lambda: np.nextafter(np.float32(1), 1e-50))
        t("weak 3.4028235e38 %s" % mode, lambda: np.nextafter(np.float32(1), 3.4028235e38))
        t("list 1e40 %s" % mode, lambda: np.nextafter(np.float32(1), [1e40, 1.0]))
t("weak 2**1100", lambda: np.nextafter(np.float32(1), 2**1100))

# 8. narrowing a float64 result into a float32 or complex64 out: its overflow and underflow, reported with the loop's
for mode in ["raise", "warn"]:
    with np.errstate(all=mode):
        for label, fn in [("over", lambda o: np.nextafter([1e300], np.inf, out=o)),
                          ("under", lambda o: np.nextafter([1e-100], 0.0, out=o)),
                          ("spacing over", lambda o: np.spacing([1e300], out=o)),
                          ("spacing under", lambda o: np.spacing([1e-300], out=o)),
                          ("inf", lambda o: np.nextafter([np.inf], 0.0, out=o)),
                          ("both", lambda o: np.nextafter([0.0, 1e300], [1.0, 0.0], out=o)),
                          ("exact subnormal", lambda o: np.nextafter([2.0**-140], 1.0, out=o)),
                          ("rounds to max", lambda o: np.nextafter([3.4028235677973366e+38], np.inf, out=o)),
                          ("rounds to min normal", lambda o: np.nextafter([1.1754942807573643e-38], 1.0, out=o)),
                          ("ordinary", lambda o: np.nextafter([1.0], 2.0, out=o))]:
            for odt in ["f4", "c8"]:
                o = np.zeros(2 if label == "both" else 1, odt)
                t("narrow %s %s %s" % (mode, label, odt), lambda: fn(o))
                print("out after", bits(o.real if odt == "c8" else o))


# 9. a Python float subclass is a float64 of its __float__
class G9(float):
    def __float__(self):
        return 2.0


t("float subclass __float__", lambda: np.nextafter(np.float32(1), G9(0)))
t("float subclass __float__ first", lambda: np.nextafter(G9(0), np.float32(1)))
t("spacing float subclass __float__", lambda: np.spacing(G9(-1)))
t("float subclass with weak float", lambda: np.nextafter(G9(0), 1.0))

# 10. sequences of other numbers are objects to NumPy
from decimal import Decimal  # noqa: E402

for label, x in [("Decimal list", [Decimal("1")]), ("Fraction list", [Fraction(1, 2)]),
                 ("nested Fraction", [[Fraction(1, 2)]]), ("mixed", [1.0, Fraction(1, 2)]),
                 ("Decimal tuple", (Decimal(1),)), ("wide int list", [2**64]), ("None list", [None]),
                 ("numbers list", [np.float32(1), 1.0, True])]:
    t("nextafter " + label, lambda: np.nextafter(x, 0.0))
    t("spacing " + label, lambda: np.spacing(x))

# 11. a read-only out is refused first
for odt in ["i8", "f4", "c8"]:
    o = np.zeros(1, odt)
    o.flags.writeable = False
    t("read-only %s" % odt, lambda: np.nextafter(1.0, 2.0, out=o))
    t("spacing read-only %s" % odt, lambda: np.spacing(1.0, out=o))
o = np.zeros(1, "f4")
o.flags.writeable = False
t("read-only, complex operand", lambda: np.nextafter(1j, 1.0, out=o))
t("read-only, bad shape", lambda: np.nextafter([1.0, 2.0], 1.0, out=o))
t("read-only tuple", lambda: np.nextafter(1.0, 1.0, out=(o,)))
with np.errstate(all="raise"):
    t("read-only, weak overflow", lambda: np.nextafter(np.float32(1), 1e40, out=o))

# 12. a positional out: an array or None, never a tuple
o = np.zeros(1)
for label, fn in [("tuple", lambda: np.nextafter(1.0, 2.0, (o,))), ("spacing tuple", lambda: np.spacing(1.0, (o,))),
                  ("list", lambda: np.spacing(1.0, [o])), ("int", lambda: np.spacing(1.0, 3)),
                  ("None", lambda: np.nextafter(1.0, 2.0, None)), ("spacing None", lambda: np.spacing(1.0, None)),
                  ("both", lambda: np.spacing(1.0, o, out=o)), ("None and keyword", lambda: np.nextafter(1.0, 2.0, None, out=o)),
                  ("array and keyword None", lambda: np.nextafter(1.0, 2.0, o, out=None)),
                  ("too many", lambda: np.nextafter(1.0, 2.0, o, o)), ("spacing too many", lambda: np.spacing(1.0, o, o))]:
    t("positional " + label, fn)
    print("out after", bits(o))
r = np.nextafter(1.0, 2.0, o)
print("positional array", r is o, bits(o))
r = np.spacing(np.float32(1), o)
print("spacing positional array", r is o, bits(o))

# 13. a lone Python int past uint64 (spacing's) is an object; with another operand, any int converts
for v in [2**64, 2**64 - 1, 2**63, -2**63, -2**63 - 1, 2**100]:
    t("spacing %d" % v, lambda: np.spacing(v))
    if v != 2**64 - 1:  # (Sagebrush's uint64 arrays hold 2**53 at most)
        t("spacing [%d]" % v, lambda: np.spacing([v]))
    t("nextafter %d, 0" % v, lambda: np.nextafter(v, 0))
    t("nextafter float32, %d" % v, lambda: np.nextafter(np.float32(0), v))

# 14. warnings attributed to the caller, so a module filter sees them
for label, fn in [("nextafter", lambda: np.nextafter(0.0, 1.0)), ("spacing", lambda: np.spacing(np.float64(5e-324))),
                  ("cast", lambda: np.nextafter(np.float32(1), 1e40))]:
    with warnings.catch_warnings():
        warnings.filterwarnings("error", category=RuntimeWarning, module="__main__")
        with np.errstate(all="warn"):
            try:
                print("filtered", label, fn())
            except RuntimeWarning as e:
                print("filtered", label, "RuntimeWarning", e)

# Codex review of 3736ae21, 1. a cyclic list refused (more than 64 dimensions), never walked forever
a = []
a.append(a)
b = [1.0]
b.append(b)
t("cyclic nextafter", lambda: np.nextafter(a, 0.0))
t("cyclic spacing", lambda: np.spacing(a))
t("cyclic, mixed", lambda: np.nextafter(b, 0.0))
t("cyclic tuple", lambda: np.spacing(([a],)))


# 2. a list subclass with __array__, inside a list, is an array-like, its items not looked into
class A(list):
    def __array__(self, dtype=None, copy=None):
        return np.array([1.0])


t("list subclass with __array__", lambda: np.nextafter([A([Fraction(1, 3)])], np.float32(1)))
t("spacing, list subclass with __array__", lambda: np.spacing([A([Fraction(1, 3)])]))
t("spacing, tuple of it", lambda: np.spacing((A([Fraction(1, 3)]),)))
t("list subclass without __array__", lambda: np.spacing([type("L", (list,), {})([Fraction(1, 3)])]))

# 3. float32's overflow from the halfway value 2**128 - 2**103 on (a tie, rounded up to an infinity); the float64
# just below it (a strong operand: a float64 loop) is a control
v = float.fromhex("0x1.ffffffp+127")
for x in [v, -v, np.nextafter(v, 0), v * 1.0000001]:
    for mode in ["raise", "warn"]:
        with np.errstate(over=mode):
            o = np.zeros(1, "f4")
            t("weak %s %s" % (float(x).hex(), mode), lambda: np.nextafter(np.float32(1), x, out=o))
            print("out after", bits(o))
            t("weak %s %s, no out" % (float(x).hex(), mode), lambda: np.nextafter(np.float32(1), x))
            o = np.zeros(1, "f4")
            t("narrowed %s %s" % (float(x).hex(), mode), lambda: np.nextafter([x], [x], out=o))
            print("out after", bits(o))
            o = np.zeros(1, "F")
            t("narrowed complex64 %s %s" % (float(x).hex(), mode), lambda: np.nextafter([x], [x], out=o))
            o = np.zeros(1, "f4")
            t("spacing narrowed %s %s" % (float(x).hex(), mode), lambda: np.spacing([x], out=o))
            print("out after", bits(o))
