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
