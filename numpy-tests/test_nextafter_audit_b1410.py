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
