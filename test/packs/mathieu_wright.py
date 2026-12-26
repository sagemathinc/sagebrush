# scipy.special's wrightomega, wright_bessel and log_wright_bessel (engine/algo-mathieu-wright).  The first part prints
# what SciPy 1.18.1 prints; the second the values of the pack's check/reference.py (mpmath, 26 digits), where SciPy has nan,
# another branch or fewer digits; the third a count that only Sagebrush has.
import warnings
import numpy as np
from scipy.special import wrightomega, wright_bessel, log_wright_bessel

_print = print


def print(*what):  # (no blanks at the ends of lines)
    _print("\n".join(line.rstrip() for line in " ".join(map(str, what)).split("\n")))


warnings.simplefilter("ignore")
inf, nan, pi = float("inf"), float("nan"), np.pi


def text(v):
    if isinstance(v, complex):
        return "%.10g%+.10gj" % (v.real + 0.0, v.imag + 0.0)
    return "%.10g" % (v + 0.0)


def show(tag, f):
    try:
        v = f()
    except Exception as e:
        print(tag, type(e).__name__, e)
        return
    a = np.asarray(v)
    print(tag, type(v).__name__, a.dtype, a.shape, *[text(x) for x in a.ravel().tolist()])


# values, and the conventions at nan, at infinities and outside the domain
show("omega real", lambda: wrightomega([-800, -745.0, -50, -5, -1, -0.0, 0.5, 1, 3, 100, 1e300, inf, -inf, nan]))
show("omega complex", lambda: wrightomega([0j, 1 + 1j, -3 + 2j, -3 - 2j, -3 + 4j, -1 + 3j, -40 + 3.1j, 2 - 1e-300j, 1e20 + 1e20j, 1 + 1e300j, -1e300 + 5j]))
for z in (complex(inf, 2), complex(-inf, 1), complex(-inf, 3), complex(inf, inf), complex(nan, 0), complex(1, nan)):
    show("omega %r" % z, lambda: wrightomega(z))
# (from the series about the branch point and from the balls)
show("omega balls", lambda: wrightomega(-0.5 + 1j * np.linspace(3.15, 4.1, 12)))
A = [0.0, 0.5, 1.0, 2.5, 6.0, 0.0, 1.0, nan, 1.0, 1.0, -1.0, 1.0, 1.0, inf, 1.0, 1.0, 1.0]
B = [1.5, 1.5, 0.0, 3.25, 2.0, 0.0, 0.0, 1.0, nan, 1.0, 1.0, -1.0, 1.0, 1.0, inf, 1.0, 1.0]
X = [3.0, 3.0, 7.0, 1e4, 1e3, 5.0, 0.0, 1.0, 1.0, nan, 1.0, 1.0, -1.0, 1.0, 1.0, inf, 1e300]
show("bessel", lambda: wright_bessel(A, B, X))
show("log", lambda: log_wright_bessel(A, B, X))

# types, shapes, inputs of every kind
M = np.arange(12.0).reshape(3, 4)
R = np.array([1.0, 2.0])
R.flags.writeable = False
for i, f in enumerate((
        lambda: wrightomega(1.5), lambda: wrightomega(True), lambda: wrightomega(3), lambda: wrightomega(np.int8(3)),
        lambda: wrightomega(np.float32(1.5)), lambda: wrightomega(np.complex64(1j)), lambda: wrightomega([]),
        lambda: wrightomega(np.zeros((0, 3), "F")), lambda: wrightomega(M.T), lambda: wrightomega(M[::2, ::-1]),
        lambda: wrightomega(R), lambda: wrightomega((1, 2j)), lambda: wrightomega(np.array(1.0)),
        lambda: wright_bessel(1, 1, 1), lambda: wright_bessel(np.float32(1), 1.0, 1), lambda: wright_bessel(np.array([1, 2], "i1"), 1, 1),
        lambda: wright_bessel(np.array([True]), 1, 1), lambda: wright_bessel(True, True, True),
        lambda: wright_bessel([[1], [2]], [1, 2, 3], 1), lambda: wright_bessel([], 1, 1), lambda: wright_bessel(1, [[1.0]], [1]),
        lambda: log_wright_bessel(M[:, 1:3], R, M.T[1:3].T), lambda: log_wright_bessel(np.array([1.5, 2], "f"), np.float32(1), 1))):
    show("type %d" % i, f)

# out=, where=
for i, f in enumerate((
        lambda: wrightomega([1, 2], np.zeros(2)), lambda: wrightomega([1.0, 2], out=np.zeros(2, "f")),
        lambda: wrightomega([1.0, 2], out=np.zeros((3, 2))), lambda: wrightomega([1.0, 2], out=(np.zeros(2),)),
        lambda: wrightomega([1.0, 2], out=np.full(2, 9.0), where=[True, False]), lambda: wrightomega(1.0, out=np.full(2, 9.0), where=[True, False]),
        lambda: wrightomega([1.0, 2], out=None, where=True), lambda: wright_bessel(1, 1, [1, 2], out=np.zeros(2, "D")))):
    show("out %d" % i, f)

r = wrightomega([1.0, 2.0])
r[0] = 5  # (an array of the caller's own)
print("writeable", r.flags.writeable, text(r[0].item()))

# errors
for i, f in enumerate((
        lambda: wrightomega(), lambda: wrightomega(1, 2, 3), lambda: wrightomega("a"), lambda: wrightomega(None), lambda: wrightomega(10**30),
        lambda: wrightomega([1, "a"]), lambda: wrightomega(1, foo=2), lambda: wrightomega([1, 2], out=np.zeros(3)),
        lambda: wrightomega([1, 2], out=np.zeros(2, int)), lambda: wrightomega([1j], out=np.zeros(1)), lambda: wrightomega([1.0, 2], out=R),
        lambda: wrightomega([1.0, 2], out=[1, 2]), lambda: wrightomega([1.0, 2], np.zeros(2), out=np.zeros(2)), lambda: wrightomega(1.0, subok=1),
        lambda: wright_bessel(1, 2), lambda: wright_bessel(1, 2, 3, 4), lambda: wright_bessel(1, 2, 1j), lambda: wright_bessel(a=1, b=1, x=1),
        lambda: wright_bessel([1, 2], [1, 2, 3], 1), lambda: wright_bessel([], [1, 2], 1), lambda: wright_bessel(10**400, 1, 1))):
    show("error %d" % i, f)

print("-- where SciPy is off")
for tag, got, right in (
        ("the double nearest -pi is above the cut", wrightomega(-3 - 3.141592653589793j), -0.05246909745771486 - 2.713e-17j),
        ("beside the branch point", wrightomega(-1 + 3.141592653589793j), -0.9999999889336239 + 1.1066376015107583e-08j),
        ("-inf beyond the cut", wrightomega(complex(-inf, 4)).imag, 4 - pi),
        ("omega(1 + inf j)", wrightomega(complex(1, inf)).real, -inf),
        ("Phi(0, 0; inf)", wright_bessel(0, 0, inf), 0.0),
        ("a from 200 on", wright_bessel(1e30, 1, 1), 1.0),
        ("large b", log_wright_bessel(1, 1000.5, 1e6), -5153.9797872653604),
        ("log Phi, P large", log_wright_bessel(0.49647150293393183, 107.96400162618995, 359434.11680978467), 8866.63631932560281),
        ("log Phi, P about 40", log_wright_bessel(0.9395730490323976, 96.23982132069689, 41374.33359847371), -53.0582464262367001),
        ("log Phi next to 0", log_wright_bessel(0.00026844900269688534, 1272.721503043195, 7838.227060879211), -2.2022021997680155e-13),
        ("b tiny, x large", log_wright_bessel(1e-30, 1e-320, 1e19), 1e19)):
    print(tag, bool(got == right or abs(got - right) <= 1e-15 * abs(right) < inf))

try:
    import _algos
    import _skltree
except ImportError:  # (SciPy)
    raise SystemExit
print("-- memory")
# (each call larger than the one before, whose memory it takes over: it is refused at the start, or runs.  A bound of about
# 3.4 times the array has room for the array and the results outside, not for a new array beside the memory left)
ran = before = late = 0
n = 60000
for k, share in enumerate((9, 3.4, 3.5, 4, 5, 3.3, 3.4, 3.6, 6, 3.4, 3.5, 7)):
    n = n * 13 // 10
    x = np.full(n, nan)
    x[-1] = 9966.23755841217  # (the balls', which leave constants behind)
    omega = k % 3 == 2
    arrays = [x, None] if omega else [np.array([0.25]), np.array([400.0]), x]
    call = ("mathieu", "wright-omega" if omega else "wright-bessel")
    numbers = () if omega else (1,)
    _skltree._test_bound(int(1.3e6 + share * 8 * n))
    try:
        _algos.room(*call, [0 if a is None else a.size for a in arrays], numbers)
        try:
            _algos.call(*call, arrays, numbers)
            ran += 1
        except MemoryError:
            late += 1
    except MemoryError:
        before += 1
    finally:
        _skltree._test_bound(None)
print("ran %d, refused before the start %d, after it %d" % (ran, before, late))
