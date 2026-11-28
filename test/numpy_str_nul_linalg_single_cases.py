# NumPy strings compared with a scalar holding NULs, and numpy.linalg's result dtypes (the Codex audit Z05):
# a scalar operand is compared as an element is stored (trailing NULs dropped, embedded ones kept); float32
# inputs give float32 results (complex64 for eig), mixed and integer inputs float64, the empty cases too.
# solve over stacks with a zero gives NumPy's empty results.  Decompositions whose signs aren't unique (QR, SVD,
# eigenvectors) show their dtype and shape only, other results their values to 3 digits.  Compared with
# CPython's NumPy by numpy-str-nul-linalg-single.test.ts
import numpy as np
import warnings
warnings.simplefilter("ignore")
def fmt(x, values):
    if isinstance(x, tuple): return "(" + ", ".join(fmt(t, values) for t in x) + ")"
    if isinstance(x, (np.ndarray, np.generic)):
        a = np.asarray(x)
        if not values and a.dtype.kind in "fc": return f"{a.dtype}{list(a.shape)}"
        # (+ 0.0: a -0.0 that rounding leaves shows as 0.0)
        v = np.round(a.astype(float), 3) + 0.0 if a.dtype.kind == "f" else a
        return f"{a.dtype}{list(a.shape)}:{v.tolist()}"
    return type(x).__name__ + ":" + repr(x)
SIGNS = ("qr", "svd ", "svd thin", "eig ", "eigh ", "pinv", "lstsq")
def show(t, f):
    try: print(t, "|", fmt(f(), not t.startswith(SIGNS)))
    except Exception as e: print(t, "| !!", type(e).__name__)
# trailing and embedded NULs against a string array, either side, every comparison
for s in ["b", "b\x00", "b\x00\x00", "a\x00b", "\x00", "", "c", "a"]:
    for op in ("==", "!=", "<", "<=", ">", ">="):
        show(f"str {op} {s!r}", lambda: eval(f"np.array(['b', 'a\\x00b', '']) {op} s"))
        show(f"rstr {op} {s!r}", lambda: eval(f"s {op} np.array(['b', 'a\\x00b', ''])"))
    show(f"np.str_ == {s!r}", lambda: np.array(['b']) == np.str_(s))
    show(f"equal {s!r}", lambda: np.equal(np.array(['b', 'b\x00x']), s))
# linalg result dtypes: float32, float64 and int32 inputs; square, stacked, rectangular and empty
L = np.linalg
def sq(n, lead=()):
    m = np.arange(1, n * n + 1).reshape(n, n) % 7 + np.eye(n) * 5 if n else np.empty((0, 0))
    return np.broadcast_to(m, lead + m.shape).copy()
shapes = {"2x2": sq(2), "3x3": sq(3), "0x0": sq(0), "(2,2,2)": sq(2, (2,)), "(0,2,2)": sq(2, (0,)), "(2,0,0)": np.empty((2, 0, 0)), "(0,0,0)": np.empty((0, 0, 0))}
rect = {"3x2": np.arange(6.).reshape(3, 2) + np.eye(3, 2), "2x3": np.arange(6.).reshape(2, 3) + np.eye(2, 3), "0x2": np.empty((0, 2)), "2x0": np.empty((2, 0))}
spd = lambda a: a @ np.swapaxes(a, -1, -2) + np.eye(a.shape[-1]) if a.shape[-1] else a
for dt in ("float32", "float64", "int32"):
    for lab, m in shapes.items():
        a = m.astype(dt)
        for name, f in [("det", L.det), ("slogdet", L.slogdet), ("inv", L.inv), ("eigh", lambda x: L.eigh(spd(x).astype(dt))), ("eigvalsh", lambda x: L.eigvalsh(spd(x).astype(dt))),
                        ("cholesky", lambda x: L.cholesky(spd(x).astype(dt))), ("solve vec", lambda x: L.solve(x, np.ones(x.shape[-1], dt))), ("solve mat", lambda x: L.solve(x, np.ones(x.shape[:-1] + (2,), dt))),
                        ("solve f64 rhs", lambda x: L.solve(x, np.ones(x.shape[:-1] + (1,)))), ("eig", L.eig), ("matrix_power -1", lambda x: L.matrix_power(x, -1)), ("matrix_power 2", lambda x: L.matrix_power(x, 2))]:
            show(f"{name} {dt} {lab}", lambda: f(a))
    for lab, m in list(shapes.items()) + list(rect.items()):
        a = m.astype(dt)
        for name, f in [("qr", L.qr), ("qr r", lambda x: L.qr(x, mode="r")), ("qr complete", lambda x: L.qr(x, mode="complete")), ("svd", L.svd), ("svd thin", lambda x: L.svd(x, full_matrices=False)),
                        ("svdvals", lambda x: L.svd(x, compute_uv=False)), ("pinv", L.pinv), ("cond", L.cond), ("cond fro", lambda x: L.cond(x, "fro")), ("matrix_rank", L.matrix_rank), ("norm", L.norm)]:
            show(f"{name} {dt} {lab}", lambda: f(a))
    for lab, m in rect.items():
        a = m.astype(dt)
        show(f"lstsq {dt} {lab}", lambda: L.lstsq(a, np.ones(a.shape[0], dt)))
        show(f"lstsq f64 rhs {dt} {lab}", lambda: L.lstsq(a, np.ones(a.shape[0])))
show("tensorinv f32", lambda: L.tensorinv(np.eye(4, dtype="float32").reshape(4, 2, 2), ind=1))
show("tensorsolve f32", lambda: L.tensorsolve(np.eye(4, dtype="float32").reshape(2, 2, 2, 2), np.ones((2, 2), "float32")))
# solve over stacks with a zero: an empty stack, 0 x 0 systems, no right-hand columns; b's core dimension checked
for ash, bsh in [((2, 0, 0), (0,)), ((2, 0, 0), (0, 3)), ((0, 2, 2), (2, 0)), ((0, 2, 2), (2,)), ((0, 2, 2), (2, 3)), ((2, 2, 2), (2, 0)),
                 ((3, 0, 0), (3, 0, 0)), ((1, 0, 0), (4, 0, 2)), ((0, 3, 3), (1, 3, 1)), ((2, 1, 2, 2), (3, 2, 1)), ((0, 2, 2), (3,)),
                 ((0, 2, 2), (3, 1)), ((2, 0, 0), (1,)), ((2, 0, 0), (2, 1, 0)), ((2, 2, 2), (2,))]:
    for dt in ("float64", "float32"):
        a = (np.zeros(ash) + np.eye(ash[-1])).astype(dt)
        show(f"solve stack {ash} {bsh} {dt}", lambda: L.solve(a, np.ones(bsh, dt)))
