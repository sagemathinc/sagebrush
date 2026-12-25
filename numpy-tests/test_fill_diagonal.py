# numpy.fill_diagonal: shapes, wrap, dtypes, casts, overlapping values, views, refusals
import numpy as np, warnings, array
def t(name, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try: r = repr(f())
        except Exception as e: r = type(e).__name__ + ": " + str(e)
    print(name, r, [x.category.__name__ + ": " + str(x.message) for x in w])
def fill(a, v, **k):
    def f():
        try: r = np.fill_diagonal(a, v, **k)
        except Exception as e: r = type(e).__name__ + ": " + str(e)
        return r, a, a.base
    return f
vals = {"1": 1, "l": [7, 9], "e": [], "2d": [[2, 4], [6, 8]], "a": np.array([1.5, 2.5, 3.5]), "0d": np.array(4)}
for sh in ((3, 3), (5, 3), (3, 5), (1, 4), (4, 1), (0, 3), (3, 0), (0, 0), (1, 1), (7, 2), (2, 2, 2), (3, 3, 3, 3), (1, 1, 1), (0, 0, 0), (2, 3, 2), (0, 1, 0), (3,), ()):
    for wrap in (False, True):
        for k, v in vals.items():
            for dt in (int, float):
                t("%s %s %s %s" % (sh, wrap, k, dt.__name__), fill(np.zeros(sh, dt), v, wrap=wrap))
for dt in ("?", "i1", "u1", "i2", "u2", "i4", "u4", "i8", "u8", "f4", "f8", "c8", "c16", "U3", "O"):
    for n, v in {"mix": [0, "3"], "fs": [2.75, "3"], "i8": np.int64(259), "py": 259, "c": 1 + 2j, "c128": np.complex128(1 + 2j), "neg": -1, "nan": np.nan, "inf": [np.inf, 1.], "s": "abc", "bad": ["bad"], "none": None, "b": True, "obj": [None, "item"]}.items():
        t("%s %s" % (dt, n), fill(np.zeros((2, 2), dt), v))
a = np.array([[1, 2], [3, 4]]); t("overlap", fill(a, a[::-1, 0]))
a = np.arange(16).reshape(4, 4); t("alias", fill(a, a[0])); t("alias T", fill(a, a.T[1:, 2]))
b = np.arange(30).reshape(5, 6)
for n, v in {"T": b.T, "step": b[1::2, ::2], "neg": b[::-1], "negc": b[:, ::-1]}.items():
    for w in (False, True): t(n, fill(v.copy(), [40, 50], wrap=w)); t(n, fill(v, [40, 50], wrap=w))
c = np.arange(64).reshape(4, 4, 4); t("nd view", fill(c[::2, ::2, ::2], [70, 80]))
for v in (memoryview(b"12"), bytearray(b"34"), array.array("i", [5, 6])):
    t("buffer", fill(np.zeros((2, 2), object), v)); t("buffer", fill(np.zeros((2, 2)), v))
t("wrap array", fill(np.zeros((1, 1)), [], wrap=np.array([True, False])))
t("33", lambda: (lambda x: (np.fill_diagonal(x, 7), x.item()))(np.zeros((1,) * 33, int)))
a = np.zeros((2, 2)); a.flags.writeable = False; t("ro", fill(a, 1)); t("ro e", fill(a, []))
t("list", lambda: np.fill_diagonal([[0, 0], [0, 0]], 1))
a = np.zeros((3, 3), int); np.fill_diagonal(np.fliplr(a), [1, 2, 3]); print(a); np.fill_diagonal(np.flipud(a), [1, 2, 3]); print(a)
a = np.zeros((1024, 1), "i1"); print(np.fill_diagonal(a, 1, wrap=True), a.sum())
a = np.random.RandomState(0).rand(300, 300); np.fill_diagonal(a, np.nan); print(np.nansum(a), np.isnan(a).sum())
t("kw", lambda: np.fill_diagonal(np.zeros((2, 2)))); t("kw2", lambda: np.fill_diagonal(np.zeros((2, 2)), 1, True, 2))
