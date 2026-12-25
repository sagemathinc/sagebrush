import numpy as np
import math

# @njit against the same functions run as plain Python: each function called through its dispatcher and
# through its py_func, from the same seed, must give the same value (repr and dtype) and leave np.random's state the
# same. Under Sagebrush the dispatcher is its compiler's (_njit, what the numba package's njit returns; this runner
# has no package set); under CPython a no-op shim makes both plain calls (never numba itself, whose np.random in
# compiled code is a stream of its own), and the values printed are NumPy's: the comparison with NumPy itself
# (numpy-tests/run.py) holds the compiled code to NumPy's numbers too.
try:
    import _njit
    _njit.always(True)  # (also what gains nothing by it)

    def njit(*args, **kwargs):
        if len(args) == 1 and callable(args[0]) and not kwargs:
            return _njit.dispatcher(args[0])
        return _njit.dispatcher
except ImportError:
    def njit(*args, **kwargs):
        if len(args) == 1 and callable(args[0]) and not kwargs:
            return args[0]
        return lambda f: f


@njit
def median_np(x):
    return np.median(x)


@njit(cache=True, fastmath=False)
def median_sort(x):
    y = x.copy()
    n = len(y)
    for i in range(1, n):
        v = y[i]
        j = i - 1
        while j >= 0 and y[j] > v:
            y[j + 1] = y[j]
            j -= 1
        y[j + 1] = v
    h = n // 2
    if n % 2 == 1:
        return y[h]
    return (y[h - 1] + y[h]) / 2


@njit
def boot(pooled, n1, n2, reps):
    out = np.empty(reps)
    m = len(pooled)
    for i in range(reps):
        a = pooled[np.random.randint(0, m, n1)]
        b = pooled[np.random.randint(0, m, n2)]
        out[i] = np.median(a) - np.median(b)
    return out


@njit
def boot_sort(pooled, n1, n2, reps):
    out = np.empty(reps)
    m = len(pooled)
    for i in range(reps):
        idx = np.random.randint(0, m, n1)
        a = pooled[idx]
        b = pooled[np.random.randint(m, size=n2)]
        out[i] = median_sort(a) - median_sort(b)
    return out


@njit
def total(x):
    s = 0
    for i in range(x.shape[0]):
        s += x[i]
    return s


@njit
def stats(x):
    n = len(x)
    m = np.mean(x)
    v = 0.0
    for i in range(n):
        d = x[i] - m
        v += d * d
    return m, math.sqrt(v / (n - 1)), np.sum(x)


@njit
def count_above(x, t):
    c = 0
    for i in range(len(x)):
        if x[i] > t:
            c += 1
    return c


@njit
def matvec(a, v):
    n, m = a.shape
    out = np.zeros(n)
    for i in range(n):
        s = 0.0
        for j in range(m):
            s += a[i, j] * v[j]
        out[i] = s
    return out


@njit
def collatz(n):
    steps = 0
    while n != 1:
        if n % 2 == 0:
            n = n // 2
        else:
            n = 3 * n + 1
        steps += 1
    return steps


@njit
def ints(a, b):
    return a // b, a % b, -a // b, -a % b, a * b - 7, abs(a - 100), min(a, b), max(a, b, 3)


@njit
def floats(x, y):
    return x / y, x * y + 1.5, -x, abs(x - y), float(int(x)), x ** 2, math.floor(x), math.exp(-x), x // y, x % y


@njit
def draws(n):
    s = 0
    for i in range(n):
        s += np.random.randint(1, 7)
    u = np.random.random()
    return s, u, np.random.rand(3), np.random.randint(5, size=4)


@njit
def fill_inplace(a, v):
    for i in range(len(a)):
        a[i] = a[i] * v + i
    return a.sum()


@njit
def regather(x, idx, k):
    # (a gather from the array the same variable held: the compiled code may not fill it in place)
    a = x[idx]
    s = 0.0
    for r in range(k):
        a = a[idx]
        s += np.median(a) + a[1]
    return s


@njit
def varsize(x, reps):
    t = 0.0
    for r in range(1, reps):
        a = x[np.random.randint(0, len(x), r % 7 + 1)]
        t += np.median(a) + a.sum() + a[0] + a.mean() + len(a)
    return t


@njit
def keeps(x, reps):
    # (a gathered array kept past its pass: a new array each time)
    out = np.zeros(reps)
    prev = x[np.random.randint(0, len(x), 3)]
    for r in range(reps):
        a = x[np.random.randint(0, len(x), 3)]
        out[r] = prev[0] - a[0]
        prev = a
    return out


@njit
def mixed(flag, x):
    r = 1 if flag else 2.5
    return r * x, (x if flag else 0)


def run(f, args):
    # (the value, or the exception's type and message; the arrays passed afterwards too, for stores into them)
    args = [x.copy() if isinstance(x, np.ndarray) else x for x in args]
    np.random.seed(7)
    try:
        r = f(*args)
    except Exception as e:
        r = "%s: %s" % (type(e).__name__, e)
    st = np.random.get_state()
    return repr(r).replace("\n", ""), type(r), repr(args).replace("\n", ""), st[1].tolist(), st[2]


def same(f, *args):
    a = run(f, args)
    b = run(getattr(f, "py_func", f), args)
    print(f.__name__, "same" if a == b else "DIFFERENT", a[0][:300], a[2][:120] if a[2] != repr(list(args)).replace("\n", "") else "")
    if a != b:
        print("  plain:", b[0][:300], b[2][:120])


np.random.seed(12345)
pooled = np.concatenate([np.random.normal(10.0, 2.0, 40), np.random.normal(11.0, 2.5, 60)])
for n in (1, 2, 3, 7, 8, 9, 40, 129, 300):
    x = np.random.normal(0.0, 1.0, n)
    same(median_np, x)
    same(median_sort, x)
    same(median_np, np.random.randint(-50, 50, n))
same(median_np, pooled[::3])
same(median_np, np.arange(12.0).reshape(3, 4))
same(boot, pooled, 40, 60, 300)
same(boot, pooled, 1, 2, 50)
same(boot_sort, pooled, 40, 60, 100)
same(boot, pooled[::2], 5, 5, 20)
same(total, pooled)
same(total, np.arange(10))
same(total, np.array([], dtype=float))
same(total, np.array([True, False, True]))
for n in (2, 5, 8, 31, 130, 1000):
    same(stats, np.random.normal(3.0, 2.0, n))
same(count_above, pooled, 10.5)
same(count_above, pooled, 10)
same(count_above, np.arange(20), np.int64(7))
same(matvec, np.arange(12.0).reshape(3, 4), np.array([1.0, -2.0, 0.5, 3.0]))
same(matvec, np.arange(12.0).reshape(4, 3).T, np.array([1.0, 2.0, 3.0, 4.0]))
same(collatz, 27)
same(collatz, 97)
for a, b in ((17, 5), (-17, 5), (17, -5), (0, 3), (2**40, 3)):
    same(ints, a, b)
for x, y in ((7.5, 2.0), (-7.5, 2.0), (1e300, 1e10), (0.1, 0.3), (-0.0, 1.0)):
    same(floats, x, y)
same(draws, 10)
same(draws, 1000)
same(fill_inplace, np.arange(5.0), 2.0)
same(fill_inplace, np.arange(5), 3)
same(regather, np.arange(10.0) * 1.5, np.array([3, 1, 4, 1, 5, 7, 2, 6]), 4)
same(varsize, pooled, 50)
same(keeps, pooled, 20)
same(mixed, True, 2.0)
same(mixed, False, 2)
