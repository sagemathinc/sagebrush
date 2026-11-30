# numpy.fft against NumPy 2 (B86): repeated axes, inf and nan, float32 and complex64 transforms, out=, s and axes,
# input types, helpers and warnings
import warnings
import numpy as np


def show(name, x, digits=9):
    x = np.asarray(x)
    print(name, x.shape, x.dtype, (np.round(np.real(x), digits) + 0.0).tolist(), (np.round(np.imag(x), digits) + 0.0).tolist() if x.dtype.kind == "c" else "")


def exact(name, x):
    # (single-precision transforms are pocketfft's arithmetic, bit for bit)
    x = np.asarray(x)
    print(name, x.shape, x.dtype, x.tolist())


def t(name, f):
    try:
        r = f()
    except Exception as e:
        print(name, type(e).__name__, e)
    else:
        show(name, r)


# repeated axes: NumPy transforms the last listed first
t("fftn s=(1,2) axes=(0,0)", lambda: np.fft.fftn([1, 2], s=(1, 2), axes=(0, 0)))
t("fftn s=(2,1) axes=(0,0)", lambda: np.fft.fftn([1, 2], s=(2, 1), axes=(0, 0)))
t("ifftn s=(3,2) axes=(0,0)", lambda: np.fft.ifftn([1, 2, 3], s=(3, 2), axes=(0, 0)))
m = np.arange(12.0).reshape(3, 4)
t("fftn axes=(1,0,1)", lambda: np.fft.fftn(m, s=(2, 3, 5), axes=(1, 0, 1)))
t("rfftn axes=(0,1,0)", lambda: np.fft.rfftn(m, s=(2, 4, 3), axes=(0, 1, 0)))
t("irfftn axes=(1,1)", lambda: np.fft.irfftn(m, s=(3, 6), axes=(1, 1)))
t("fft2 axes=(0,0)", lambda: np.fft.fft2(m, s=(4, 2), axes=(0, 0)))

# inf and nan: pocketfft's arithmetic, which adds where a twiddle is 1
specials = [np.inf, -np.inf, np.nan]
with np.errstate(all="ignore"):
    for n in [1, 2, 3, 4, 5, 6, 7, 8, 16]:
        for v in specials:
            for pos in sorted({0, 1 % n, n // 2, n - 1}):
                x = np.zeros(n)
                x[pos] = v
                x[(pos + 1) % n] += 1.5 if n > 1 else 0
                tag = "%s n=%d at %d" % (v, n, pos)
                show("fft " + tag, np.fft.fft(x))
                show("rfft " + tag, np.fft.rfft(x))
                show("ifft " + tag, np.fft.ifft(x))
                show("irfft " + tag, np.fft.irfft(x[: n // 2 + 1] + 0j, n))
                show("hfft " + tag, np.fft.hfft(x[: n // 2 + 1], n))
                z = np.zeros(n, complex)
                z[pos] = complex(0, v) if pos % 2 else complex(v, 1)
                show("fft c " + tag, np.fft.fft(z))
                show("ifft c ortho " + tag, np.fft.ifft(z, norm="ortho"))
        x = np.ones(n)
        x[0], x[-1] = np.inf, -np.inf
        show("fft inf,-inf n=%d" % n, np.fft.fft(x))
        show("rfft inf,-inf n=%d" % n, np.fft.rfft(x, norm="forward"))
    # (lengths past the WebAssembly kernels' threshold, and a Bluestein length)
    for n in [64, 100, 128, 1009]:
        x = np.cos(np.arange(n) * 0.37)
        x[5] = np.inf
        r = np.fft.fft(x)
        print("fft one inf n=%d" % n, int(np.isinf(r.real).sum()), int(np.isnan(r.real).sum()), int(np.isnan(r.imag).sum()))
        r = np.fft.rfft(x)
        print("rfft one inf n=%d" % n, int(np.isinf(r.real).sum()), int(np.isnan(r.real).sum()), int(np.isnan(r.imag).sum()))
        x[5] = np.nan
        r = np.fft.ifft(x)
        print("ifft one nan n=%d" % n, int(np.isnan(r.real).sum()), int(np.isnan(r.imag).sum()))

# float32 and complex64: single precision where NumPy's float32 loop runs, complex64 (float32) results
exact("fft f32 overflow", np.fft.fft(np.array([3e38, 3e38], np.float32)))
exact("ifft c64 overflow", np.fft.ifft(np.array([3e38, 3e38], np.complex64)))
exact("ifft c64 overflow forward", np.fft.ifft(np.array([3e38, 3e38], np.complex64), norm="forward"))
exact("rfft f32 overflow ortho", np.fft.rfft(np.array([3e38, 3e38], np.float32), norm="ortho"))
rng = np.random.default_rng(86)
for n in [1, 2, 3, 5, 6, 7, 8, 11, 12, 13, 16, 30, 49, 64, 97, 100]:
    x = rng.standard_normal((2, n)).astype(np.float32)
    z = (rng.standard_normal((2, n)) + 1j * rng.standard_normal((2, n))).astype(np.complex64)
    for norm in [None, "ortho", "forward"]:
        tag = "n=%d %s" % (n, norm)
        exact("fft c64 " + tag, np.fft.fft(z, norm=norm))
        exact("ifft c64 " + tag, np.fft.ifft(z, norm=norm))
        exact("fft f32 " + tag, np.fft.fft(x, norm=norm))
        exact("rfft f32 " + tag, np.fft.rfft(x, norm=norm))
        exact("irfft c64 " + tag, np.fft.irfft(z, n, norm=norm))
        exact("hfft c64 " + tag, np.fft.hfft(z, n, norm=norm))
        exact("ihfft f32 " + tag, np.fft.ihfft(x, norm=norm))
exact("fft2 f32", np.fft.fft2(rng.standard_normal((3, 4)).astype(np.float32), norm="ortho"))
exact("irfftn c64", np.fft.irfftn(rng.standard_normal((3, 3)).astype(np.complex64), axes=(0, 1)))
for dt in [np.int8, np.int64, np.uint16, bool, np.float64, np.complex128]:
    show("fft %s" % np.dtype(dt), np.fft.fft(np.array([1, 0, 1, 1], dt)))
    show("irfft %s" % np.dtype(dt), np.fft.irfft(np.array([1, 0, 1], dt)))

# out=: its shape, then its dtype, checked before the transform
t("fft out float64", lambda: np.fft.fft([0, 1, 0, 0], out=np.zeros(4)))
t("ifft out float64", lambda: np.fft.ifft([0, 1, 0, 0], out=np.zeros(4)))
t("rfft out float64", lambda: np.fft.rfft([0, 1, 0, 0], out=np.zeros(3)))
t("rfft odd out float64", lambda: np.fft.rfft([0, 1, 0], out=np.zeros(2)))
t("irfft out int64", lambda: np.fft.irfft([0, 1, 0], out=np.zeros(4, np.int64)))
t("irfft out complex", lambda: np.fft.irfft([0, 1, 0], out=np.zeros(4, complex)))
t("fft out complex64", lambda: np.fft.fft([0, 1, 0, 0], out=np.zeros(4, np.complex64)))
t("fft out wrong length", lambda: np.fft.fft([0, 1, 0, 0], out=np.zeros(3, complex)))
t("fft out wrong ndim", lambda: np.fft.fft([0, 1, 0, 0], out=np.zeros((1, 4), complex)))
t("fft out list", lambda: np.fft.fft([0, 1, 0, 0], out=[0, 0, 0, 0]))
t("fft out rows mismatch", lambda: np.fft.fft(np.ones((2, 4)), out=np.zeros((3, 4), complex)))
t("fft out rows short", lambda: np.fft.fft(np.ones((2, 4)), out=np.zeros((1, 4), complex)))
t("fft out axis 0 short", lambda: np.fft.fft(np.ones((2, 4)), axis=0, out=np.zeros((2, 1), complex)))
t("fft out broadcast input", lambda: np.fft.fft(np.ones((1, 4)), out=np.zeros((3, 4), complex)))
t("hfft out", lambda: np.fft.hfft([1], n=1, out=np.zeros(1)))
t("hfft out complex", lambda: np.fft.hfft([1, 2], out=np.zeros(2, complex)))
t("ihfft out", lambda: np.fft.ihfft([1.0, 2, 3, 4], out=np.zeros(3, complex)))
o = np.zeros((2, 2), complex)
r = np.fft.fftn(np.arange(4.0).reshape(2, 2), out=o)
print("fftn out is out", r is o)
show("fftn out", o)
t("rfftn out", lambda: np.fft.rfftn(np.ones((2, 4)), out=np.zeros((2, 3), complex)))
t("irfftn out", lambda: np.fft.irfftn(np.ones((2, 3)), out=np.zeros((2, 4))))

# out=: a wider out gets the loop's own values; a 1-tuple; an object array; read-only; a float length equal to out's
o = np.empty(2, complex)
exact("fft f32 into c128", np.fft.fft(np.array([3e38, 3e38], np.float32), out=np.empty(2, np.complex128)))
exact("fft c64 ortho into c128", np.fft.fft(np.array([3e38, 3e38], np.complex64), norm="ortho", out=np.empty(2, np.complex128)))
exact("rfft f32 into c128", np.fft.rfft(np.arange(5, dtype=np.float32) / 3, out=np.empty(3, np.complex128)))
exact("irfft c64 forward into f64", np.fft.irfft(np.arange(3, dtype=np.complex64) / 3, norm="forward", out=np.empty(4)))
t("fft out tuple", lambda: np.fft.fft([1, 2], out=(o,)))
print("fft out tuple is o", np.fft.fft([1, 2], out=(o,)) is o)
t("fft out tuple, longer", lambda: np.fft.fft([1, 2], out=(np.empty(3, complex),)))
t("rfft out tuple, longer", lambda: np.fft.rfft([1.0, 2, 3, 4], out=(np.empty(4, complex),)))
t("fft out tuple of two", lambda: np.fft.fft([1, 2], out=(o, o)))
t("fft out empty tuple", lambda: np.fft.fft([1, 2], out=()))
t("fft out (None,)", lambda: np.fft.fft([1, 2], out=(None,)))
t("fft out object", lambda: np.fft.fft([1, 2], out=np.empty(2, object)).astype(complex))
t("irfft out object", lambda: np.fft.irfft([1, 2], out=np.empty(2, object)).astype(float))
t("fft out read-only", lambda: np.fft.fft([1, 2], out=np.broadcast_to(np.array(0.), (2,))))
t("fft out read-only complex", lambda: np.fft.fft([1, 2], out=np.broadcast_to(np.array(0j), (2,))))
t("fftn s float, out", lambda: np.fft.fftn([1, 2], s=(2.0,), axes=(0,), out=np.empty(2, complex)))
t("fftn s float", lambda: np.fft.fftn([1, 2], s=(2.0,), axes=(0,)))
t("rfft n float, out", lambda: np.fft.rfft([1, 2, 3, 4], n=4.0, out=np.empty(3, complex)))
t("irfft n float, out", lambda: np.fft.irfft([1, 2, 3], n=4.0, out=np.empty(4)))
t("fft n 2.5, out", lambda: np.fft.fft([1, 2], n=2.5, out=np.empty(2, complex)))
# (rfft's length from out and n's parity, the normalization from n itself)
t("rfft n 2.5, out", lambda: np.fft.rfft([1., 2., 3.], n=2.5, out=np.empty(2, complex)))
t("rfft n 3.5, out", lambda: np.fft.rfft([1., 2., 3.], n=3.5, out=np.empty(2, complex)))
t("rfft n 2.5 ortho, out", lambda: np.fft.rfft([1., 2., 3.], n=2.5, norm="ortho", out=np.empty(2, complex)))
t("ihfft n 2.5, out", lambda: np.fft.ihfft([1., 2., 3.], n=2.5, out=np.empty(2, complex)))
exact("rfft f32 n 2.5 forward, out", np.fft.rfft(np.array([1., 2., 3.], np.float32), n=2.5, norm="forward", out=np.empty(2, np.complex64)))
t("irfft n 2.5, out", lambda: np.fft.irfft([1., 2., 3.], n=2.5, out=np.empty(2)))
# (read-only refused before the loop is chosen, and before out's dtype and dimensions are)
t("rfft complex, out read-only", lambda: np.fft.rfft([1j, 2j], out=np.broadcast_to(np.array(0j), (2,))))
t("fft object, out read-only", lambda: np.fft.fft(np.array([1, 2], object), out=np.broadcast_to(np.array(0j), (2,))))
t("fft object, out (read-only,)", lambda: np.fft.fft(np.array([1, 2], object), out=(np.broadcast_to(np.array(0j), (2,)),)))
t("fft out (read-only int,)", lambda: np.fft.fft(np.ones((2, 2)), axis=1, out=(np.broadcast_to(np.array(0), (3,)),)))
# (object and str outs: ihfft conjugates each object; NumPy's conjugate has no str loop, after rfft has written out)
t("ihfft out object", lambda: np.fft.ihfft([1., 2.], out=np.empty(2, object)).astype(complex))
t("ihfft out object column", lambda: np.fft.ihfft([1., 2., 3.], out=np.zeros((2, 2), object)[:, 0]).astype(complex))
t("ihfft f32 out object", lambda: np.fft.ihfft(np.ones(2, np.float32), norm="forward", out=np.empty(2, object)).astype(complex))
t("ihfft out (object 2-d,)", lambda: np.fft.ihfft(np.ones(3), out=(np.empty((2, 2), object),)).astype(complex))
def p(name, f):
    try:
        r = f()
    except Exception as e:
        print(name, type(e).__name__, e)
    else:
        print(name, r.dtype, r.tolist())
p("fft out U16", lambda: np.fft.fft([1., 2.], out=np.empty(2, dtype="U16")))
p("fft out U2", lambda: np.fft.fft([1., 2.], out=np.empty(2, dtype="U2")))
p("irfft out U16", lambda: np.fft.irfft([1., 2.], out=np.empty(2, dtype="U16")))
p("fft c64 ortho out U20", lambda: np.fft.fft(np.ones(2, np.complex64), norm="ortho", out=np.empty(2, "U20")))
p("irfft f32 forward out U20", lambda: np.fft.irfft(np.ones(2, np.float32), norm="forward", out=np.empty(2, "U20")))
p("fft f32 out U20", lambda: np.fft.fft(np.array([1, 2], np.float32) / 3, out=np.empty(2, "U20")))
o = np.zeros(2, "U20")
p("ihfft out U20", lambda: np.fft.ihfft([1., 2.], out=o))
print("ihfft out U20 written", o.tolist())
# (out=(o,), a gufunc's out: its dimensions other than axis taken as the loop's, the input broadcast to them)
t("fft out (3,2) tuple", lambda: np.fft.fft([1., 2.], out=(np.empty((3, 2), complex),)))
t("fft axis 0 out (2,3) tuple", lambda: np.fft.fft([1., 2.], axis=0, out=(np.empty((2, 3), complex),)))
t("fft out (4,3,2) tuple", lambda: np.fft.fft([1., 2.], out=(np.empty((4, 3, 2), complex),)))
t("fft 2-d axis 0 out (3,5,2) tuple", lambda: np.fft.fft([[1., 2.], [3, 4]], axis=0, out=(np.empty((3, 5, 2), complex),)))
t("fft (2,1) axis 0 out (3,4) tuple", lambda: np.fft.fft(np.ones((2, 1)), axis=0, out=(np.empty((3, 4), complex),)))
t("rfft out (3,2) tuple", lambda: np.fft.rfft([1., 2., 3.], out=(np.empty((3, 2), complex),)))
t("irfft out (3,4) tuple", lambda: np.fft.irfft([1., 2.], out=(np.empty((3, 4)),)))
t("fftn out (3,2) tuple", lambda: np.fft.fftn(np.ones(2), out=(np.empty((3, 2), complex),)))
t("ifft c64 forward out (2,2) tuple", lambda: np.fft.ifft(np.ones(2, np.complex64), norm="forward", out=(np.empty((2, 2), np.complex64),)))
t("fft out (0,3) tuple", lambda: np.fft.fft(np.ones(2), out=(np.empty((0, 3), complex),)))
t("fft out (3,0) tuple", lambda: np.fft.fft(np.ones(2), out=(np.empty((3, 0), complex),)))
t("irfft out (0,3) tuple", lambda: np.fft.irfft([1., 2.], out=(np.empty((0, 3)),)))
t("fft out (5,2,3) tuple", lambda: np.fft.fft([[1., 2.], [3, 4]], axis=1, out=(np.empty((5, 2, 3), complex),)))
t("fft out (2,1,3) tuple", lambda: np.fft.fft([[1., 2.], [3, 4]], axis=1, out=(np.empty((2, 1, 3), complex),)))
t("fft out (1,3) tuple", lambda: np.fft.fft([[1., 2.], [3, 4]], axis=1, out=(np.empty((1, 3), complex),)))
t("fft axis 0 out (3,) tuple", lambda: np.fft.fft([[1., 2.], [3, 4]], axis=0, out=(np.empty(3, complex),)))
t("fft (2,3,4) axis 1 out (4,5) tuple", lambda: np.fft.fft(np.ones((2, 3, 4)), axis=1, out=(np.empty((4, 5), complex),)))
t("fft axis 1 out (3,) tuple", lambda: np.fft.fft([[1., 2.], [3, 4]], axis=1, out=(np.empty(3, complex),)))
t("fft axis 1 out (0-d,) tuple", lambda: np.fft.fft([[1., 2.], [3, 4]], axis=1, out=(np.empty((), complex),)))
# (a transform of length 0, from out's: NumPy's error for a single row; o as it is for no rows or, in double
# precision, 2 rows or more)
t("fft out (empty,)", lambda: np.fft.fft([1., 2.], out=(np.empty(0, complex),)))
t("ifft out (empty,)", lambda: np.fft.ifft([1., 2.], out=(np.empty(0, complex),)))
t("irfft out (empty,)", lambda: np.fft.irfft([1., 2.], out=(np.empty(0),)))
t("hfft out (empty,)", lambda: np.fft.hfft([1., 2.], out=(np.empty(0),)))
t("rfft out (1 bin,)", lambda: np.fft.rfft([1., 2.], out=(np.zeros(1, complex),)))
t("ihfft out (1 bin,)", lambda: np.fft.ihfft([1., 2.], out=(np.zeros(1, complex),)))
t("rfft odd out (1 bin,)", lambda: np.fft.rfft([1., 2., 3.], out=(np.zeros(1, complex),)))
t("fft out (1 x 0,)", lambda: np.fft.fft(np.ones((1, 2)), out=(np.empty((1, 0), complex),)))
t("fft out (3 x 0,)", lambda: np.fft.fft(np.ones((3, 2)), out=(np.empty((3, 0), complex),)))
t("irfft out (2 x 0,)", lambda: np.fft.irfft(np.ones((2, 2)), out=(np.empty((2, 0)),)))
t("rfft out (2 x 1 bin,)", lambda: np.fft.rfft(np.ones((2, 2)), out=(np.zeros((2, 1), complex),)))
t("fft axis 0 out (0 x 1,)", lambda: np.fft.fft([1., 2.], out=(np.empty((0, 1), complex),)))
t("fft out (1 x 1 x 0,)", lambda: np.fft.fft([1., 2.], out=(np.empty((1, 1, 0), complex),)))
# (a float32 factor of 1.0, n = 1 with "forward" or "ortho", still takes the single-precision loop)
exact("fft c64 n=1 forward into (c128,)", np.fft.fft(np.array([3e38, 3e38], np.complex64), n=1, norm="forward", out=(np.empty(2, np.complex128),)))
exact("fft c64 n=1 ortho into c128 rows", np.fft.fft(np.array([3e38, 3e38], np.complex64), n=1, norm="ortho", out=(np.empty((3, 2), np.complex128),)))
exact("ifft c64 n=1 into (c128,)", np.fft.ifft(np.array([3e38, 3e38], np.complex64), n=1, out=(np.empty(2, np.complex128),)))
exact("rfft f32 n=1 forward into (c128,)", np.fft.rfft(np.array([3e38, 3e38], np.float32), n=1, norm="forward", out=(np.empty(3, np.complex128),)))
exact("irfft c64 n=1 backward into f64", np.fft.irfft(np.array([3e38, 3e38], np.complex64), n=1, norm="backward", out=np.empty(1)))
exact("fft c64 n=1 forward", np.fft.fft(np.array([3e38, 1e-45], np.complex64), n=1, norm="forward"))
t("fft axis 1 out (int 3,) tuple", lambda: np.fft.fft([[1., 2.], [3, 4]], axis=1, out=(np.empty(3, int),)))

# values near overflow: pocketfft's order of operations says which overflow, each row by its own values
with np.errstate(all="ignore"):
    exact("rfft 1e308", np.fft.rfft([1e308, 0.0]))
    exact("rfft 1e308 beside nan", np.fft.rfft([[1e308, 0.0], [np.nan, 0.0]]))
    exact("rfft 1e308 beside 1", np.fft.rfft([[1e308, 0.0], [1.0, 0.0]]))
    exact("fft 1e308", np.fft.fft([1e308, 1e308, 0, 0]))
    exact("ifft 1e308", np.fft.ifft([1e308, -1e308, 1e308]))
    exact("irfft 1e308", np.fft.irfft([1e308, 1e308, 0]))
    exact("irfft 1e308 odd", np.fft.irfft([1e308, 1e308, 0], 5))
    exact("rfft 1e307 x 32", np.fft.rfft(np.full(32, 1e307)))
    # (prime lengths, which the faster transforms take through Bluestein's algorithm and pocketfft does not)
    exact("rfft 4e305 x 17", np.fft.rfft(np.full(17, 4e305)))
    exact("fft 4e305 x 17", np.fft.fft(np.full(17, 4e305)))
    exact("irfft 4e305 x 9 -> 17", np.fft.irfft(np.full(9, 4e305), 17))
    exact("rfft 4e305 x 34", np.fft.rfft(np.full(34, 2e305)))

# s and axes
t("fftn s=(-1,)", lambda: np.fft.fftn([1], s=(-1,), axes=(0,)))
t("fftn s=(1,1) axes=(0,)", lambda: np.fft.fftn([1], s=(1, 1), axes=(0,)))
t("fftn axes=(0,5)", lambda: np.fft.fftn(np.ones((2, 2)), axes=(0, 5)))
t("fftn axes=()", lambda: np.fft.fftn(np.ones((2, 2)), axes=()))
t("rfftn axes=()", lambda: np.fft.rfftn(np.ones((2, 2)), axes=()))
t("irfftn s=(-1,-1)", lambda: np.fft.irfftn(np.ones((2, 3)), s=(-1, -1), axes=(0, 1)))
t("fft2 of 1-d", lambda: np.fft.fft2(np.ones(3)))
t("fft n=0", lambda: np.fft.fft([1, 2], n=0))
t("fft empty", lambda: np.fft.fft(np.ones(0)))
t("fft empty rows", lambda: np.fft.fft(np.ones((0, 4))))
t("fft axis 1 of 1-d", lambda: np.fft.fft(np.ones(4), n=4, axis=1))
# (an invalid norm: NumPy's message lost a space in _raw_fft at 2.5.1 and has it back after; the type and its start)
for name, f in [("fft", np.fft.fft), ("ifft", np.fft.ifft), ("rfft", np.fft.rfft), ("hfft", np.fft.hfft)]:
    try:
        f(np.ones(4), norm="bad")
    except ValueError as e:
        print(name, "norm bad", str(e).startswith("Invalid norm value bad; should be \"backward\","))
# (lengths given as NumPy scalars and arrays: the norm's factor from n as it is; the output length as empty_like
# takes a shape, so no bool, nor an array of one or more dimensions, except where out= gives it)
t("ifft n=array(2)", lambda: np.fft.ifft([1., 2.], n=np.array(2)))
t("fftn s=(array(2),) forward", lambda: np.fft.fftn([1., 2.], s=(np.array(2),), axes=(0,), norm="forward"))
t("fft n=float32(2) forward out", lambda: np.fft.fft([1., 2.], n=np.float32(2), norm="forward", out=np.empty(2, complex)))
t("ifft n=array(2.0) out", lambda: np.fft.ifft([1., 2.], n=np.array(2.0), out=np.empty(2, complex)))
t("fft n=array([2]) forward out", lambda: np.fft.fft([1., 2.], n=np.array([2]), norm="forward", out=np.empty(2, complex)))
t("rfft n=array(3) ortho", lambda: np.fft.rfft([1., 2., 3.], n=np.array(3), norm="ortho"))
t("irfft n=array(4) forward", lambda: np.fft.irfft([1., 2., 3.], n=np.array(4), norm="forward"))
t("hfft n=int16(4)", lambda: np.fft.hfft([1., 2., 3.], n=np.int16(4)))
t("rfft f32 n=uint8(3) forward", lambda: np.fft.rfft(np.array([1., 2., 3.], np.float32), n=np.uint8(3), norm="forward"))
t("rfft n=bool_(True)", lambda: np.fft.rfft([1, 2], n=np.bool_(True)))
t("rfft n=True", lambda: np.fft.rfft([1., 2.], n=True))
t("ihfft n=bool_(True)", lambda: np.fft.ihfft([1., 2.], n=np.bool_(True)))
t("fft n=bool_(True)", lambda: np.fft.fft([1., 2.], n=np.bool_(True)))
t("fft n=True", lambda: np.fft.fft([1., 2.], n=True))
t("irfft n=bool_(True)", lambda: np.fft.irfft([1., 2.], n=np.bool_(True)))
t("ifft n=array([2])", lambda: np.fft.ifft([1., 2.], n=np.array([2])))
t("rfft n=array([3])", lambda: np.fft.rfft([1., 2., 3.], n=np.array([3])))
t("ifftn s=array([[2]])", lambda: np.fft.ifftn([1., 2.], s=np.array([[2]]), axes=(0,)))
# (out=(None,), or a 0-d out: the gufunc's signature, (m),()->(n) for the inverse transforms)
for name in ["fft", "ifft", "rfft", "irfft", "hfft", "ihfft"]:
    t(name + " out (None,)", lambda: getattr(np.fft, name)([1., 2.], out=(None,)))
    t(name + " out (0-d,)", lambda: getattr(np.fft, name)([1., 2.], out=(np.empty((), complex),)))

# input types
t("rfft complex", lambda: np.fft.rfft([1j]))
t("rfft complex even", lambda: np.fft.rfft(np.array([1, 2], np.complex64)))
t("ihfft complex", lambda: np.fft.ihfft([1j, 2]))
t("fft object", lambda: np.fft.fft(np.array([1, 2], dtype=object)))
t("irfft object", lambda: np.fft.irfft(np.array([1, 2], dtype=object)))
t("hfft object", lambda: np.fft.hfft(np.array([1, 2], dtype=object)))
t("hfft object complex", lambda: np.fft.hfft(np.array([1j, 2], dtype=object), n=3))
t("hfft object n=0", lambda: np.fft.hfft(np.array([1, 2], dtype=object), n=0))


class Conj:
    # (hfft conjugates first, each object by its own conjugate())
    def __init__(self, fail):
        self.fail = fail

    def conjugate(self):
        if self.fail:
            raise RuntimeError("called conjugate")
        return 1 + 2j


t("hfft object conjugate raises", lambda: np.fft.hfft(np.array([Conj(True), Conj(True)], object)))
t("hfft object conjugate", lambda: np.fft.hfft(np.array([Conj(False), Conj(False)], object)))


class ConjList:
    # (a list from conjugate() is one object element: irfft's TypeError, no reshape)
    def conjugate(self):
        return [1, 2]


class ConjAt:
    # (records the order NumPy's conjugate ufunc visits the elements in, which decides the error raised)
    def __init__(self, k, seen):
        self.k, self.seen = k, seen

    def conjugate(self):
        self.seen.append(self.k)
        if self.k in (1, 2):
            raise RuntimeError(f"conjugate({self.k})")
        return 0


class NoConj:
    conjugate = 5


def conj_order(view):
    seen = []
    a = np.array([[ConjAt(0, seen), ConjAt(1, seen)], [ConjAt(2, seen), ConjAt(3, seen)]], object)
    t("hfft object order", lambda: np.fft.hfft(view(a)))
    print("seen", seen)


t("hfft object str", lambda: np.fft.hfft(np.array(["1", "2"], object)))
t("hfft object conjugate not callable", lambda: np.fft.hfft(np.array([NoConj(), NoConj()], object)))
t("hfft object conjugate list", lambda: np.fft.hfft(np.array([ConjList(), ConjList()], object)))
conj_order(lambda a: a)
conj_order(lambda a: a.T)
conj_order(lambda a: a[:, ::-1])
conj_order(lambda a: a[::-1].T)


class IntOne(int):
    # (NumPy converts an int subclass by its __int__: the norm's factor here; rfft's length from n_out, by n's parity)
    def __int__(self):
        return 1


class FloatOne(float):
    def __float__(self):
        return 1.0


t("rfft n=IntOne(4)", lambda: np.fft.rfft([1., 2., 3., 4.], n=IntOne(4)))
t("rfft n=IntOne(5)", lambda: np.fft.rfft([1., 2., 3., 4., 5.], n=IntOne(5)))
t("rfft n=IntOne(4) forward", lambda: np.fft.rfft([1., 2., 3., 4.], n=IntOne(4), norm="forward"))
t("irfft n=IntOne(4)", lambda: np.fft.irfft([1., 2., 3., 4.], n=IntOne(4)))
t("fft f32 n=IntOne(4) ortho", lambda: np.fft.fft(np.array([1., 2., 3., 4.], np.float32), n=IntOne(4), norm="ortho"))
t("fft n=FloatOne(4.0) forward out", lambda: np.fft.fft([1., 2., 3., 4.], n=FloatOne(4.0), norm="forward", out=np.empty(4, complex)))
# (a float32 length: the factor in the array's precision, double here, whatever n's type; 2.00000006 if not)
for n3 in [np.float32(3), np.array(3, np.float32), np.array([3], np.float32)]:
    for nm in ["forward", "ortho"]:
        show("fft n=float32 3 " + nm + " out", np.fft.fft([1., 2., 3.], n=n3, norm=nm, out=np.empty(3, complex)))
show("fft f32 n=float64(3) forward out", np.fft.fft(np.array([1., 2., 3.], np.float32), n=np.float64(3), norm="forward", out=np.empty(3, complex)))


def int_as(v, n=2):
    # (an int subclass whose __int__ gives v: past int64, NumPy's OverflowError for the factor; 0, an infinite one)
    class N(int):
        def __int__(self):
            return v
    return N(n)


for v in [2**63, -2**63 - 1, 2**63 - 1]:
    for nm in ["forward", "ortho"]:
        t(f"fft n=int_as({v}) {nm}", lambda: np.fft.fft([1., 2.], n=int_as(v), norm=nm))
# (an infinite or negative factor: rfft's zero and Nyquist frequencies keep an imaginary part of +0, as pocketfft's; not nan or -0)
for v in [0, -1]:
    for dt in ["f8", "f4"]:
        exact(f"rfft {dt} n=int_as({v}) forward", np.fft.rfft(np.array([1., 2.], dt), n=int_as(v), norm="forward"))
        t(f"rfft {dt} n=int_as({v}, 3) forward", lambda: np.fft.rfft(np.array([1., 2., 3., 4.], dt), n=int_as(v, 3), norm="forward"))

# helpers
t("fftfreq device gpu", lambda: np.fft.fftfreq(1, device="gpu"))
t("rfftfreq device gpu", lambda: np.fft.rfftfreq(4, device="gpu"))
t("fftfreq device cpu", lambda: np.fft.fftfreq(4, device="cpu"))
t("fftfreq float n", lambda: np.fft.fftfreq(4.0))
t("rfftfreq float n", lambda: np.fft.rfftfreq(4.0))
t("fftfreq int64 n", lambda: np.fft.fftfreq(np.int64(5), d=0.5))

# warnings
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    np.fft.fftn([1], s=(1,))
    np.fft.rfftn([1.0, 2.0], s=(2,))
    np.fft.fftn(np.ones((2, 2)), s=(2, None), axes=(0, 1))
    np.fft.fft2(np.ones((2, 2)), s=(2, 2))
    for x in w:
        print(x.category.__name__, x.message)
