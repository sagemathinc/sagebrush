# np.isclose, np.allclose and np.testing.assert_allclose: |a - b| <= atol + rtol*|b| where b is finite, else a == b;
# infinities and NaN on either side, every number type, scalars, lists and arrays that broadcast, the tolerances.
import random
import warnings

import numpy as np

inf, nan = float("inf"), float("nan")


def t(f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
            r = "%s %s" % (type(r).__name__, np.asarray(r).tolist())
        except Exception as e:
            # (the kind of error only: a string's or an object's words are not the subject)
            r = "TypeError" if isinstance(e, TypeError) else type(e).__name__
    # (the warning of a tolerance that isn't finite; a cast's that overflows is not the subject)
    return r + "".join(" W: %s" % x.message for x in w if "rtol" in str(x.message))


def ok(a, b, **k):
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            np.testing.assert_allclose(a, b, **k)
        return "passes"
    except AssertionError:
        return "fails"
    except TypeError:
        return "TypeError"


V = [1, 1.0, -1.0, 0.0, inf, -inf, nan, True, 1e308, 1j, complex(inf, 1), complex(1, inf), complex(nan, 0), 10 ** 30,
     np.float64(inf), np.float32(inf), np.float32(1), np.int8(-128), np.uint8(255), np.bool_(True), np.array(1.0), np.array(inf)]
for a in V:
    for b in V:
        print(repr(a), repr(b), t(lambda: np.isclose(a, b)), t(lambda: np.isclose(a, b, equal_nan=True)), t(lambda: np.allclose(a, b)))
        if type(a) is not int and type(b) is not int:
            print("   assert_allclose", ok(a, b), ok(a, b, equal_nan=False))

x = [1.0, inf, -inf, nan, 0.0, 1 + 5e-6]
A = {"f8": np.array(x), "f4": np.array(x, dtype="f4"), "c16": np.array([1, inf, -inf, nan, 0, 1j]), "c8": np.array([1, inf, -inf, nan, 0, 1j], dtype="c8"),
     "list": x, "i8": np.array([1, 2, 3, -1, 0, 1]), "i1": np.array([1, 127, -128, -1, 0, 1], dtype="i1"), "u1": np.array([1, 255, 0, 3, 0, 1], dtype="u1"),
     "?": np.array([True, False, True, False, False, True]), "ones": np.ones(6), "near": np.array([1 + 1e-5, 1 - 1e-5, 1 + 1.1e-5, 1 - 1.1e-5, 1e-8, 1.1e-8]),
     "reversed": np.array(x[::-1]), "column": np.array(x).reshape(6, 1), "one": np.array([inf]), "finite": 1.0, "inf": inf, "-inf": -inf, "nan": nan, "2": 2,
     "empty": np.array([]), "0 rows": np.zeros((0, 6)), "three": np.arange(3.0)}
for m, a in A.items():
    for n, b in A.items():
        print(m, n, t(lambda: np.isclose(a, b)), t(lambda: np.isclose(a, b, equal_nan=True)), t(lambda: np.allclose(a, b)), t(lambda: np.allclose(a, b, equal_nan=True)))

for k in ({"rtol": 0}, {"rtol": 0.0}, {"atol": 0}, {"atol": 0.0}, {"rtol": 0, "atol": 0}, {"rtol": 0.0, "atol": 0.0}, {"rtol": 0.0, "atol": inf}, {"rtol": inf},
          {"rtol": inf, "atol": 0.0}, {"atol": inf}, {"rtol": 1e300}, {"atol": 1e300}, {"rtol": 1e308, "atol": 1e308}, {"rtol": 10 ** 20},
          {"rtol": nan}, {"atol": nan}, {"rtol": -1.0}, {"atol": -1.0}, {"rtol": 1}, {"atol": 1.0}, {"rtol": np.float32(0.5)},
          {"atol": np.float64(0.5)}, {"atol": np.array([0.0, 1, 2, 0, 0, 0])}, {"rtol": [0.0, 1, 2, 0, 0, 0]}):
    for m, n in (("f8", "ones"), ("ones", "f8"), ("f8", "reversed"), ("i8", "f8"), ("f8", "i8"), ("f4", "f8"), ("f8", "f4"), ("list", "finite"), ("finite", "list"), ("f8", "inf"), ("c16", "f8")):
        print(k, m, n, t(lambda: np.isclose(A[m], A[n], **k)), t(lambda: np.allclose(A[m], A[n], equal_nan=True, **k)))
    for a, b in ((1.0, 2.0), (1.0, inf), (inf, 1.0), (inf, inf), (inf, -inf), (nan, 1.0), (1, 2)):
        if not (isinstance(k.get("atol", k.get("rtol")), (list, np.ndarray))):
            print(k, a, b, t(lambda: np.isclose(a, b, **k)), t(lambda: np.allclose(a, b, **k)))

# small integers: the difference isn't taken in their own type, where it wraps round
for k, u, v in (("i1", [127, -127, -128], [-127, 127, 127]), ("u1", [1, 0, 255], [2, 255, 0]), ("?", [True, True, False], [True, False, True])):
    u, v = np.array(u, dtype=k), np.array(v, dtype=k)
    print(k, t(lambda: np.isclose(u, v, atol=5)), t(lambda: np.allclose(u, v, atol=300)), [t(lambda: np.isclose(p, q, atol=5)) for p, q in zip(u, v)])

# objects: b must be a number isfinite takes
o = np.array([1, 2.0], dtype=object)
for a, b in ((o, o), ([1.0, 2.0], o), (o, [1.0, 2.0]), (o, [inf, 2.0]), (None, 1.0), (1.0, None)):
    print("object", t(lambda: np.isclose(a, b)), t(lambda: np.allclose(a, b)))
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    m, n = np.matrix([[1, inf]]), np.matrix([[inf, 2]])
print(t(lambda: np.isclose(m, [[1.0, inf]])), t(lambda: np.isclose([[1.0, 2.0]], n)))

# under np.errstate, and pairs at random, as many near the bound as far from it
with np.errstate(all="raise"):
    print(t(lambda: np.isclose([1.0, inf, nan], [inf, inf, nan])), t(lambda: np.isclose(inf, -inf)), t(lambda: np.isclose(1.0, inf)))
R = random.Random(11)


def number():
    return R.choice((0.0, 1.0, -1.0, 1 + 9.9e-6, 1 + 1.01e-5, 1e-8, 1e300, -1e300, inf, -inf, nan, R.uniform(-2, 2)))


for i in range(300):
    n = R.choice((1, 3))
    a, b = [np.array([number() for _ in range(n)]) for _ in range(2)]
    a, b = [R.choice((v, v, v.tolist(), v[0], float(v[0]), v.reshape(n, 1))) for v in (a, b)]
    print(i, t(lambda: np.isclose(a, b)), t(lambda: np.isclose(a, b, equal_nan=True)), t(lambda: np.allclose(a, b)),
          ok(a, b, rtol=1e-5, atol=1e-8) if np.shape(a) == np.shape(b) else "")
