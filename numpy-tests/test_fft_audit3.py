import warnings
import numpy as np

f = np.fft


def bits(x):
    # (each component's exact value, signed zeros and all; NaN as nan)
    x = np.asarray(x)
    parts = [x.real, x.imag] if x.dtype.kind == "c" else [x]
    return [[float(v).hex() for v in np.asarray(p, np.float64).ravel().tolist()] for p in parts]


def show(label, fn):
    try:
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            r = fn()
        if isinstance(r, np.ndarray):
            r = (r.dtype.name, r.shape, bits(r))
        print(label, r, sorted(set(str(m.message) for m in w)))
    except Exception as e:
        print(label, type(e).__name__, e)


# Overflow through an odd-length Hermitian inverse: the infinity reaches every sample as NumPy's passes carry it
with np.errstate(over="ignore"):
    show("hfft overflow", lambda: f.hfft([1e308, 1e308], n=3))
    show("irfft overflow", lambda: f.irfft([1e308, 1e308, 1e308], n=5))
show("hfft overflow warns", lambda: f.hfft([1e308, 1e308], n=3))
show("hfft finite", lambda: f.hfft([1., 2.], n=3))

# float32 transforms with a norm factor compute in float32, each operation rounded
x32 = np.array([16777216., 1., -16777216.], np.float32)
show("float32 forward", lambda: f.rfft(x32, n=5, norm="forward"))
show("float32 ortho", lambda: f.rfft(x32, n=5, norm="ortho"))
show("float32 backward (double loop)", lambda: f.rfft(x32, n=5))
show("float32 four", lambda: f.rfft(np.array([2**24, 2**24, 1, -2**25], np.float32), norm="forward"))
show("complex64 ifft", lambda: f.ifft(x32.astype(np.complex64), n=5))
show("complex64 ifft forward (double loop)", lambda: f.ifft(x32.astype(np.complex64), n=5, norm="forward"))
o = np.zeros(1, "U12")
show("float32 into a string out", lambda: (f.rfft(np.array([0.3], np.float32), norm="forward", out=o), o.tolist())[1])

# prime lengths and Bluestein's algorithm, as pocketfft runs them
show("prime subnormal", lambda: f.rfft([5e-324], n=17))
show("prime 13", lambda: f.fft(np.arange(13.) - 6.5))
show("prime 31 real", lambda: f.rfft(np.cos(np.arange(31.))))
show("hermitian imaginary", lambda: f.hfft([1., 1e20j], n=17)[:3])
show("radix 7 and 11", lambda: f.ifft(np.arange(77.) % 5 - 2j))
show("radix 8", lambda: f.fft(np.arange(16.) / 3))

# one-shot axis iterators: iterated once for the shifts, as NumPy's
show("fftshift iterator", lambda: f.fftshift([1, 2], axes=iter([0])))
show("ifftshift iterator", lambda: f.ifftshift([1, 2, 3], axes=iter([0])))
show("fftshift list", lambda: f.fftshift([1, 2, 3], axes=[0]))
show("fftshift array axes", lambda: f.fftshift([[1, 2], [3, 4]], axes=np.array([0, 1])))
show("fftn s iterator", lambda: f.fftn([2.], s=iter([1])))
show("fftn axes iterator", lambda: f.fftn([2.], axes=iter([0])))

# out=: an empty batch, read-only, tuples, casts and broadcasting
with np.errstate(over="raise"):
    show("empty out batch", lambda: f.rfft([[1e308, 1e308]], out=np.empty((0, 2), complex)).shape)
ro = np.array([23.])
ro.flags.writeable = False
show("read-only out", lambda: f.fft([1.], out=ro))
o1 = np.full(1, 123, dtype=complex)
show("out tuple", lambda: (f.rfft([2.], out=(o1,)) is o1, o1.tolist()))
show("out tuple of two", lambda: f.fft([2.], out=(o1, o1)))
show("input refused before the out cast", lambda: f.rfft([1j], out=np.zeros(1)))
show("out cast", lambda: f.fft([1.], out=np.zeros(1)))
show("broadcast out", lambda: f.fft([[1., 2.], [3., 4.]], out=np.empty((1, 2), complex)))
show("broadcast out 3-d", lambda: f.fft(np.ones((2, 2, 4)), out=np.empty((2, 1, 4), complex)))
show("incompatible out", lambda: f.fft(np.ones((2, 4)), out=np.empty((3, 4), complex)))
show("broadcast input", lambda: f.fft(np.ones((1, 4)), out=np.empty((3, 4), complex)))

# the norm factor from the requested length, as NumPy takes it
o2 = np.zeros(1, complex)
show("fractional length", lambda: (f.rfft([6.], n=1.5, norm="forward", out=o2), o2.tolist())[1])

# floating-point status
with np.errstate(under="raise"):
    show("underflow ortho", lambda: f.rfft([0., 5e-324], norm="ortho"))
    show("underflow forward", lambda: f.rfft([5e-324], n=2, norm="forward"))
    show("no underflow", lambda: f.rfft([5e-324, 0.]))
show("underflow ignored", lambda: f.rfft([0., 5e-324], norm="ortho"))
show("invalid", lambda: f.fft([np.inf, -np.inf, 1.]))
show("invalid real", lambda: f.rfft([np.inf, np.inf]))
show("nan passes", lambda: f.fft([np.nan, 1., 2.]))
with np.errstate(all="raise"):
    show("invalid raises", lambda: f.rfft([np.inf, np.inf]))

# dispatch, buffers, frequency helpers and norms
class Override:
    def __array_function__(self, func, types, args, kwargs):
        return np.ndarray in types, len(types)


show("object input types", lambda: f.fft(np.array([1.], dtype=object), out=Override()))
show("float input types", lambda: f.fft(np.array([1.]), out=Override()))
show("memoryview fftn", lambda: f.fftn(memoryview(bytearray([1, 2]))))
show("memoryview fft", lambda: f.fft(memoryview(bytearray([1, 2, 3]))))
show("rfftfreq float", lambda: f.rfftfreq(2.0))
show("fftfreq float", lambda: f.fftfreq(3.0))
show("rfftfreq int64", lambda: f.rfftfreq(np.int64(4)).tolist())
def raised(fn):
    try:
        fn()
    except Exception as e:
        return type(e).__name__
    return None


show("ifft array norm", lambda: raised(lambda: f.ifft([2.], norm=np.array("ortho"))))
show("fft array norm", lambda: f.fft([2.], norm=np.array("ortho")))
show("ifft bad norm", lambda: f.ifft([2.], norm="x"))


# A signaling NaN (B1403): NumPy's cast of a float32 or complex64 input to the double loop raises invalid as it quiets
# it, the whole input cast, read or not; in the loop's own type, invalid where an operation reads it. A quiet NaN
# raises nothing. (Results compared with each NaN's sign cleared: the sign a NaN leaves the passes with is the
# compiler's.)
def nan_bits(x):
    x = np.asarray(x)
    parts = [x.real, x.imag] if x.dtype.kind == "c" else [x]
    out = []
    for p in parts:
        b = np.frombuffer(np.ascontiguousarray(p).tobytes(), np.uint8).reshape(p.size, -1).copy()
        b[:, -1] &= 0x7f  # (the sign bit, little-endian)
        out.append(b.tobytes().hex())
    return out


SNAN = {"float32": ("0100807f", "0100c07f"), "float64": ("010000000000f07f", "010000000000f87f")}


def with_nan(dt, shape, pos, imag=False, signaling=True):
    a = np.zeros(shape, dt)
    a.flat[1::3] = 1.5
    w = 4 if dt in ("float32", "complex64") else 8
    b = bytearray(a.tobytes())
    at = pos * np.dtype(dt).itemsize + (w if imag else 0)
    b[at:at + w] = bytes.fromhex(SNAN["float32" if w == 4 else "float64"][0 if signaling else 1])
    return np.frombuffer(bytes(b), dt).reshape(shape).copy()


def snan_case(label, fn, a, **kw):
    try:
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            r = getattr(f, fn)(a.copy(), **kw)
        msgs = [str(m.message) for m in w]
        res = (r.dtype.name, r.shape, nan_bits(r))
    except Exception as e:
        msgs, res = [], type(e).__name__
    with np.errstate(invalid="raise"):
        try:
            getattr(f, fn)(a.copy(), **kw)
            raised = None
        except FloatingPointError as e:
            raised = str(e)
        except Exception as e:
            raised = type(e).__name__
    print(label, res, msgs, raised)


x = np.frombuffer(bytes.fromhex("0100807f"), dtype=np.float32)
with np.errstate(invalid="raise"):
    show("audit sNaN rfft raise", lambda: f.rfft(x))
show("audit sNaN rfft warns", lambda: f.rfft(x))
show("audit qNaN rfft", lambda: f.rfft(np.frombuffer(bytes.fromhex("0100c07f"), dtype=np.float32)))
show("audit sNaN rfft bits", lambda: f.rfft(x).tobytes().hex())
show("audit sNaN float64 rfft bits", lambda: f.rfft(np.frombuffer(bytes.fromhex("010000000000f07f"), np.float64)).tobytes().hex())
for fn in ["fft", "ifft", "rfft", "irfft", "hfft", "ihfft"]:
    for dt in ["float32", "float64", "complex64", "complex128"]:
        if fn in ("rfft", "ihfft") and dt.startswith("complex"):
            continue
        for norm in [None, "ortho", "forward"]:
            for L, n, pos in [(1, None, 0), (5, None, 0), (6, None, 5), (8, 3, 1), (8, 3, 5), (7, 12, 6)]:
                for imag in ([False, True] if dt.startswith("complex") else [False]):
                    for sig in [True, False]:
                        snan_case("snan %s %s %s L=%d n=%s pos=%d imag=%s sig=%s" % (fn, dt, norm, L, n, pos, imag, sig),
                                  fn, with_nan(dt, (L,), pos, imag, sig), norm=norm, **({} if n is None else {"n": n}))
# an irfft's unread imaginary parts: the DC bin's and an even length's Nyquist bin's (cast, or not read at all)
for dt in ["complex64", "complex128"]:
    for norm in [None, "forward"]:
        for pos in [0, 2, 3]:
            snan_case("snan irfft unread %s %s pos=%d" % (dt, norm, pos), "irfft", with_nan(dt, (4,), pos, True), norm=norm, n=4)
            snan_case("snan hfft unread %s %s pos=%d" % (dt, norm, pos), "hfft", with_nan(dt, (4,), pos, True), norm=norm, n=6)
for fn in ["fft2", "ifft2", "rfft2", "irfft2", "fftn", "irfftn"]:
    for dt in ["float32", "float64", "complex64", "complex128"]:
        if fn.startswith("rfft") and dt.startswith("complex"):
            continue
        for norm in [None, "ortho"]:
            for pos in [0, 5]:
                snan_case("snan %s %s %s (3,4) pos=%d" % (fn, dt, norm, pos), fn, with_nan(dt, (3, 4), pos), norm=norm)
for dt in ["float32", "float64", "complex64"]:
    snan_case("snan axis 0 %s" % dt, "fft", with_nan(dt, (3, 4), 5), axis=0)
    snan_case("snan axis 0 n=1 %s" % dt, "fft", with_nan(dt, (3, 4), 5), axis=0, n=1)
    snan_case("snan rows %s" % dt, "fft", with_nan(dt, (64, 8), 300), norm="ortho")

# A new result owns its data (B1403; #7517 for empty results): every transform, norm and layout
own_inputs = {
    "f64": np.array([1., 2.]), "f32": np.array([1., 2., 3.], np.float32), "c64": np.array([1 + 2j, 3 - 1j], np.complex64),
    "list": [1., 2.], "2d": np.arange(6.).reshape(2, 3), "2dT": np.arange(6.).reshape(2, 3).T,
    "2dc": (np.arange(6.) * 1j).reshape(3, 2), "empty rows": np.zeros((0, 4)), "empty batch": np.zeros((2, 0, 4)),
    "strided": np.arange(12.)[::3],
}
show("hfft owns", lambda: (lambda y: (y.tolist(), y.flags.owndata, y.base is None))(f.hfft([1., 2.])))
for fn in ["fft", "ifft", "rfft", "irfft", "hfft", "ihfft", "fft2", "ifft2", "rfft2", "irfft2", "fftn", "ifftn", "rfftn",
           "irfftn"]:
    for name, a in own_inputs.items():
        for norm in [None, "backward", "ortho", "forward"]:
            for n in [None, 4]:
                kw = {"norm": norm}
                if n is not None:
                    if fn.endswith("n") or fn.endswith("2"):
                        k = 2 if fn.endswith("2") else np.ndim(a)
                        if np.ndim(a) < k:
                            continue
                        kw["s"], kw["axes"] = (n,) * k, list(range(-k, 0))
                    else:
                        kw["n"] = n
                try:
                    y = getattr(f, fn)(a, **kw)
                    r = (y.dtype.name, y.shape, y.flags.owndata, y.base is None, y.flags.c_contiguous, y.flags.f_contiguous)
                except Exception as e:
                    r = type(e).__name__
                print("owns", fn, name, norm, n, r)

# Review round (Codex 1): axes as take() reads them, reusable axes, out= after the axis, signed buffers, underflow at
# the smallest normal and in the result's cast, overlapping out=, a NumPy bool as a length
for ax in [(True,), (False,), (0.0,), (np.bool_(True),), (np.int64(0),), (True, False), [True], (None,), ("0",), {0},
           {0: 0}, np.array([0.0]), np.array([True]), np.array([1]), [2 ** 70], [5], [-1], [[0]], (1.5,),
           [np.float64(0)], [1j], (None, 1), [0, 0.0]]:
    for fn in ["fftn", "fft2", "rfftn", "irfftn"]:
        # (irfftn reads a.shape[axes[-1]]: a tuple indexed by a NumPy bool or float, in the runtime's own words)
        if fn == "irfftn" and repr(ax) in ("(np.True_,)", "array([ True])", "[np.float64(0.0)]"):
            continue
        show("%s axes %r" % (fn, ax), lambda: getattr(f, fn)([[1, 2], [3, 4]], axes=ax))
for ax in [(True,), (False,), (0.0,), (np.int64(0),), (True, False), [True], (None,), ("0",)]:
    show("fftshift axes %r" % (ax,), lambda: f.fftshift([[1, 2], [3, 4]], axes=ax))


class Axes(list):
    def __next__(self):
        raise StopIteration


class AxesIter:
    def __iter__(self):
        return iter([0])


class AxesSeq:
    def __len__(self):
        return 1

    def __getitem__(self, i):
        if i:
            raise IndexError
        return 0


for name, mk in [("list subclass", lambda: Axes([0])), ("iterable", AxesIter), ("sequence", AxesSeq),
                 ("range", lambda: range(1)), ("generator", lambda: (i for i in [0]))]:
    for fn in ["fftshift", "ifftshift", "fftn", "rfftn", "irfftn"]:
        show("%s axes %s" % (fn, name), lambda: getattr(f, fn)([1, 2, 3], axes=mk()))
show("fftn s list subclass", lambda: f.fftn([1, 2, 3], s=Axes([4])))
for fn in ["fft", "ifft", "rfft", "irfft", "hfft", "ihfft"]:
    for out in [(None, None), (), [None], 5]:
        show("%s axis 2 out %r" % (fn, out), lambda: getattr(f, fn)([1.], axis=2, out=out))
    show("%s out (None,)" % fn, lambda: getattr(f, fn)([1., 2.], out=(None,)))
show("fft axis 0 out 2-tuple", lambda: f.fft([1], axis=0, out=(None, None)))
show("fft n 0 out 2-tuple", lambda: f.fft([1], n=0, out=(None, None)))
show("fft bad norm out 2-tuple", lambda: f.fft([1], norm="x", out=(None, None)))
show("fft object out (None,)", lambda: f.fft(np.array([object()]), out=(None,)))
show("rfft complex out (None,)", lambda: f.rfft([1j, 2], out=(None,)))
show("fft empty out (None,)", lambda: f.fft(np.zeros((0, 2)), out=(None,)))
show("fftn out (None,)", lambda: f.fftn([[1., 2.]], out=(None,)))
show("fft out (array,)", lambda: f.fft([1., 2.], out=(np.zeros(2, complex),)))
from array import array as _pyarray
for code, raw in [("b", b"\xff\x02"), ("h", b"\xff\xff\x02\x00"), ("i", b"\xff\xff\xff\xff\x02\x00\x00\x00"),
                  ("q", b"\xff" * 8 + b"\x02" + b"\0" * 7), ("H", b"\xff\xff\x02\x00"), ("B", b"\xff\x02"),
                  ("f", np.array([1, 2], np.float32).tobytes()), ("d", np.array([1, 2.]).tobytes()), ("?", b"\x01\x00")]:
    for fn in ["fft", "rfft", "fftshift"]:
        show("memoryview %s %s" % (code, fn), lambda: getattr(f, fn)(memoryview(raw).cast(code)))
# (a bool buffer whose bytes are neither 0 nor 1: each nonzero byte is True, not its raw value)
for raw in [b"\x02", b"\x02\x00", b"\x02\x00\x01", b"\x00\x05\x02\x01", b"\x02\x00\xff"]:
    for fn in ["fft", "ifft", "rfft", "fftshift", "ifftshift"]:
        show("memoryview ? %r %s" % (raw, fn), lambda: getattr(f, fn)(memoryview(raw).cast("?")))
show("memoryview ? fft of fftshift", lambda: f.fft(f.fftshift(memoryview(b"\x02\x00").cast("?"))))
show("memoryview ? fftshift tolist", lambda: f.fftshift(memoryview(b"\x02\x00\xff").cast("?")).tolist())
show("fftshift bytearray", lambda: f.fftshift(bytearray([1, 2])))
show("fft array d", lambda: f.fft(_pyarray("d", [1., 2.])))
show("fft array b", lambda: f.fft(_pyarray("b", [-1, 2])))
show("fftshift array i", lambda: f.fftshift(_pyarray("i", [1, 2, 3])))


def under(mode, fn):
    def g():
        with np.errstate(under=mode):
            return fn()
    return g


for v in ["0x1.fffffffffffffp-1022", "0x1.ffffffffffffep-1022", "0x1.0p-1022", "0x1.0000000000001p-1022", "0x1.0p-1021",
          "0x1.fffffffffffffp-1021"]:
    x = float.fromhex(v)
    for norm in ["forward", "ortho", None]:
        show("underflow rfft %s %s" % (v, norm), under("raise", lambda: f.rfft([x, 0.], norm=norm)))
        show("underflow fft %s %s" % (v, norm), under("raise", lambda: f.fft([x, 0.], norm=norm)))
        show("underflow warn rfft %s %s" % (v, norm), under("warn", lambda: f.rfft([x, 0.], norm=norm)))
    show("underflow ifft %s" % v, under("raise", lambda: f.ifft([x, 0.])))
    show("underflow irfft %s" % v, under("raise", lambda: f.irfft([x, 0.])))
    show("underflow fft 3 %s" % v, under("raise", lambda: f.fft([x, 0., 0.], norm="forward")))
    show("underflow fft 4 %s" % v, under("raise", lambda: f.fft([2 * x, 0., 0., 0.], norm="forward")))
x32u = np.array([np.nextafter(np.float32(2.0 ** -125), np.float32(0)), 0], np.float32)
for norm in ["forward", "ortho", None]:
    show("underflow rfft float32 %s" % norm, under("raise", lambda: f.rfft(x32u, norm=norm)))
    show("underflow fft complex64 %s" % norm, under("raise", lambda: f.fft(x32u.astype(np.complex64), norm=norm)))
show("underflow irfft complex64", under("raise", lambda: f.irfft(x32u.astype(np.complex64))))


def into(out, inp, mode="raise", **kw):
    def g():
        try:
            with np.errstate(under=mode, over=mode):
                f.fft(inp, out=out, **kw)
        except Exception as e:
            return ("raised", type(e).__name__, str(e), bits(out))
        return out
    return g


show("cast underflow out complex64", into(np.empty(1, np.complex64), [1e-46]))
show("cast underflow out complex64 two", into(np.empty(2, np.complex64), [1e-46, 0.]))
show("cast normal out complex64", into(np.empty(1, np.complex64), [1e-30]))
show("cast subnormal out complex64", into(np.empty(1, np.complex64), [1e-40]))
show("cast underflow warn out complex64", into(np.empty(1, np.complex64), [1e-46], "warn"))
show("cast overflow out complex64", into(np.empty(1, np.complex64), [1e300]))
show("cast float32 exact subnormal", under("raise", lambda: f.fft(np.array([1e-40], np.float32))))
show("cast float32 forward", under("raise", lambda: f.fft(np.array([1e-30, 0], np.float32), norm="forward")))
show("cast float32 n3", under("raise", lambda: f.fft(np.array([0, 1e-40, 0], np.float32))))
show("cast float32 n3 rfft", under("raise", lambda: f.rfft(np.array([0, 1e-40, 0], np.float32))))
show("cast complex64 n3 fft", under("raise", lambda: f.fft(np.array([0, 1e-38, 0], np.complex64))))
show("cast complex64 n3 ifft", under("raise", lambda: f.ifft(np.array([0, 1e-38, 0], np.complex64))))
show("cast complex64 irfft", under("raise", lambda: f.irfft(np.array([0, 1e-38, 0], np.complex64))))
show("cast complex64 hfft", under("raise", lambda: f.hfft(np.array([0, 1e-38, 0], np.complex64))))


def irfft32():
    o = np.empty(2, np.float32)
    try:
        with np.errstate(under="raise"):
            f.irfft([1e-46, 0], out=o)
    except Exception as e:
        return ("raised", type(e).__name__, str(e), bits(o))
    return o


show("cast underflow irfft out float32", irfft32)


def overlapping(vals, err, call):
    def g():
        a = np.array(vals, dtype=complex)
        try:
            with np.errstate(**{err: "raise"}):
                call(a)
        except Exception as e:
            return ("raised", type(e).__name__, str(e), bits(a))
        return ("ok", bits(a))
    return g


show("overlap reversed invalid", overlapping([np.inf, -np.inf], "invalid", lambda a: f.fft(a, out=a[::-1])))
show("overlap reversed invalid 3", overlapping([np.inf, -np.inf, 1], "invalid", lambda a: f.fft(a, out=a[::-1])))
show("overlap same array", overlapping([np.inf, -np.inf], "invalid", lambda a: f.fft(a, out=a)))
show("overlap reversed overflow", overlapping([1e308, 1e308], "over", lambda a: f.fft(a, out=a[::-1])))
show("overlap reversed ifft", overlapping([np.inf, -np.inf], "invalid", lambda a: f.ifft(a, out=a[::-1])))
q = [np.inf, -np.inf, 1, 2]
show("overlap shifted", overlapping(q, "invalid", lambda a: f.fft(a[:2], out=a[1:3])))
show("overlap disjoint", overlapping(q, "invalid", lambda a: f.fft(a[:2], out=a[2:])))
show("overlap same view", overlapping(q, "invalid", lambda a: f.fft(a[:2], out=a[:2])))
show("overlap ihfft another buffer", overlapping([np.inf, -np.inf], "invalid", lambda a: f.ihfft(a.real.copy(), out=a[::-1])))
# Views of one buffer that share no element (interleaved, either one reversed): NumPy's exact overlap check finds no
# overlap, so out is written before the error is raised; views that do share elements are computed into a copy
for vals, err in [([np.inf, 7, -np.inf, 9], "invalid"), ([1e308, 7, 1e308, 9], "over")]:
    show("interleaved " + err, overlapping(vals, err, lambda a: f.fft(a[::2], out=a[1::2])))
    show("interleaved reversed in " + err, overlapping(vals, err, lambda a: f.fft(a[-2::-2], out=a[1::2])))
    show("interleaved reversed out " + err, overlapping(vals, err, lambda a: f.fft(a[::2], out=a[::-2])))
    show("interleaved reversed both " + err, overlapping(vals, err, lambda a: f.fft(a[-2::-2], out=a[::-2])))
    show("interleaved ifft " + err, overlapping(vals, err, lambda a: f.ifft(a[::2], out=a[1::2])))
    show("interleaved fftn " + err, overlapping(vals, err, lambda a: f.fftn(a[::2], out=a[1::2])))
    show("interleaved same view " + err, overlapping(vals, err, lambda a: f.fft(a[::2], out=a[::2])))
    show("interleaved n cut " + err, overlapping(vals, err, lambda a: f.fft(a[::2], n=1, out=a[1:2])))
for vals, err in [([np.inf, 7, -np.inf, 9, 1, 2, 3, 4], "invalid"), ([1e308, 7, 1e308, 9, 1, 2, 3, 4], "over")]:
    show("2-D interleaved columns " + err,
         overlapping(vals, err, lambda a: f.fft(a.reshape(2, 4)[:, ::2], axis=0, out=a.reshape(2, 4)[:, 1::2])))
    show("2-D interleaved fft2 " + err,
         overlapping(vals, err, lambda a: f.fft2(a.reshape(2, 4)[:, ::2], out=a.reshape(2, 4)[:, 1::2])))
    show("2-D transposed overlap " + err,
         overlapping(vals, err, lambda a: f.fft(a.reshape(2, 4)[:2, :2], out=a.reshape(2, 4)[:2, :2].T)))
for vals, err in [([np.inf, -np.inf, 7, 9, 1, 2], "invalid"), ([1e308, 1e308, 7, 9, 1, 2], "over")]:
    show("rfft real in, interleaved out " + err, overlapping(vals, err, lambda a: f.rfft(a.real[:4:2], out=a[1::2][1:3])))
    show("irfft into the imaginary parts " + err, overlapping(vals, err, lambda a: f.irfft(a[:2], n=2, out=a.imag[:2])))
    show("irfft into the real parts " + err, overlapping(vals, err, lambda a: f.irfft(a[:2], n=2, out=a.real[:2])))
    show("irfft interleaved " + err, overlapping(vals, err, lambda a: f.irfft(a[::2][:2], n=2, out=a.real[1::2][:2])))
for n in [np.bool_(True), np.bool_(False), True, False, np.int8(3), 3.0, np.float64(3)]:
    show("rfftfreq %r" % (n,), lambda: f.rfftfreq(n))
    show("fftfreq %r" % (n,), lambda: f.fftfreq(n))
