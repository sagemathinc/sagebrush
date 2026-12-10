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
