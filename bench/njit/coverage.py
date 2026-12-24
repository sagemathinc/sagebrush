# What does @njit compile? 63 ordinary functions in the style people write for numba, each run unmarked and marked.
# For each: whether the result is the same (value and type), compiled or refused with the reason, and the time of a call.
# node dist/src/cli.js bench/njit/coverage.py [--check] [name ...]
# The table is coverage.md. With --check: short timings, one plain line each (test/njit-coverage.test.ts).
import sys, time, math
import numpy as np
import _njit
try:
    from numba import njit
except ImportError:
    njit = _njit.dispatcher  # (the CLI without its optional packages: what numba.njit calls)

CASES = []


def case(group, *args):
    """args: a function giving fresh arguments"""
    def add(f):
        CASES.append((group, f, args[0]))
        return f
    return add


rng = np.random.RandomState(7)
V = rng.rand(20000)
W = rng.rand(20000)
I = rng.randint(0, 100, 20000)
M = rng.rand(120, 120)
N = rng.rand(120, 120)
S = rng.rand(300)
X = rng.rand(120, 3)


# ---- loops over one array

@case("1-D loop", lambda: (V,))
def total(a):
    s = 0.0
    for i in range(len(a)):
        s += a[i]
    return s


@case("1-D loop", lambda: (V,))
def total_direct(a):
    s = 0.0
    for x in a:
        s += x
    return s


@case("1-D loop", lambda: (V,))
def total_enumerate(a):
    s = 0.0
    for i, x in enumerate(a):
        s += i * x
    return s


@case("1-D loop", lambda: (V, W))
def dot_zip(a, b):
    s = 0.0
    for x, y in zip(a, b):
        s += x * y
    return s


@case("1-D loop", lambda: (V, W))
def dot(a, b):
    s = 0.0
    for i in range(a.shape[0]):
        s += a[i] * b[i]
    return s


@case("1-D loop", lambda: (V,))
def variance(a):
    n = a.size
    m = 0.0
    for i in range(n):
        m += a[i]
    m /= n
    v = 0.0
    for i in range(n):
        d = a[i] - m
        v += d * d
    return v / (n - 1)


@case("1-D loop", lambda: (V,))
def argmax(a):
    best, where = a[0], 0
    for i in range(1, len(a)):
        if a[i] > best:
            best, where = a[i], i
    return where


@case("1-D loop", lambda: (V,))
def min_max(a):
    lo = hi = a[0]
    for x in a:
        if x < lo:
            lo = x
        elif x > hi:
            hi = x
    return lo, hi


@case("1-D loop", lambda: (V,))
def cumsum(a):
    out = np.empty(len(a))
    s = 0.0
    for i in range(len(a)):
        s += a[i]
        out[i] = s
    return out


@case("1-D loop", lambda: (V,))
def cumsum_like(a):
    out = np.zeros_like(a)
    out[0] = a[0]
    for i in range(1, a.shape[0]):
        out[i] = out[i - 1] + a[i]
    return out


@case("1-D loop", lambda: (V, 25))
def moving_average(a, w):
    n = len(a) - w + 1
    out = np.empty(n)
    s = 0.0
    for i in range(w):
        s += a[i]
    out[0] = s / w
    for i in range(1, n):
        s += a[i + w - 1] - a[i - 1]
        out[i] = s / w
    return out


@case("1-D loop", lambda: (V.copy(), 0.5))
def clip_inplace(a, hi):
    for i in range(len(a)):
        if a[i] > hi:
            a[i] = hi


@case("1-D loop", lambda: (I, 100))
def histogram(a, bins):
    h = np.zeros(bins, dtype=np.int64)
    for v in a:
        h[v] += 1
    return h


@case("1-D loop", lambda: (V, 0.5))
def count_above(a, t):
    n = 0
    for i in range(len(a)):
        if a[i] > t and a[i] < 0.9:
            n += 1
    return n


@case("1-D loop", lambda: (np.sort(V), 0.7))
def bisect(a, x):
    lo, hi = 0, len(a)
    while lo < hi:
        mid = (lo + hi) // 2
        if a[mid] < x:
            lo = mid + 1
        else:
            hi = mid
    return lo


@case("1-D loop", lambda: (V, 2.0))
def find_first(a, x):
    for i in range(len(a)):
        if a[i] == x:
            return i
    return -1


@case("1-D loop", lambda: (V[::-1], V))
def reversed_dot(a, b):
    s = 0.0
    for i in range(len(a) - 1, -1, -1):
        s += a[i] * b[-1 - i]
    return s


# ---- two-dimensional arrays

@case("2-D", lambda: (M,))
def sum2d(a):
    s = 0.0
    for i in range(a.shape[0]):
        for j in range(a.shape[1]):
            s += a[i, j]
    return s


@case("2-D", lambda: (M,))
def sum2d_unpack(a):
    m, n = a.shape
    s = 0.0
    for i in range(m):
        for j in range(n):
            s += a[i, j]
    return s


@case("2-D", lambda: (M[:60, :60], N[:60, :60]))
def matmul(a, b):
    n, m, p = a.shape[0], a.shape[1], b.shape[1]
    c = np.zeros((n, p))
    for i in range(n):
        for j in range(p):
            s = 0.0
            for k in range(m):
                s += a[i, k] * b[k, j]
            c[i, j] = s
    return c


@case("2-D", lambda: (M,))
def row_sums(a):
    out = np.zeros(a.shape[0])
    for i in range(a.shape[0]):
        for x in a[i]:
            out[i] += x
    return out


@case("2-D", lambda: (M,))
def row_iter(a):
    s = 0.0
    for row in a:
        for x in row:
            s += x
    return s


@case("2-D", lambda: (M, 10))
def heat(u, steps):
    m, n = u.shape
    u = u.copy()
    for _ in range(steps):
        v = u.copy()
        for i in range(1, m - 1):
            for j in range(1, n - 1):
                v[i, j] = u[i, j] + 0.1 * (u[i + 1, j] + u[i - 1, j] + u[i, j + 1] + u[i, j - 1] - 4 * u[i, j])
        u = v
    return u


@case("2-D", lambda: ((M > 0.6).astype(np.int64),))
def life(g):
    m, n = g.shape
    new = np.zeros((m, n), dtype=np.int64)
    for i in range(m):
        for j in range(n):
            c = 0
            for di in (-1, 0, 1):
                for dj in (-1, 0, 1):
                    if di != 0 or dj != 0:
                        c += g[(i + di) % m, (j + dj) % n]
            if c == 3 or (c == 2 and g[i, j] == 1):
                new[i, j] = 1
    return new


@case("2-D", lambda: (X,))
def pairwise(x):
    n, d = x.shape
    out = np.empty((n, n))
    for i in range(n):
        for j in range(n):
            s = 0.0
            for k in range(d):
                t = x[i, k] - x[j, k]
                s += t * t
            out[i, j] = np.sqrt(s)
    return out


@case("2-D", lambda: (M[:40, :40] + 40 * np.eye(40), S[:40]))
def gauss(a, b):
    a, b = a.copy(), b.copy()
    n = len(b)
    for k in range(n):
        for i in range(k + 1, n):
            f = a[i, k] / a[k, k]
            for j in range(k, n):
                a[i, j] -= f * a[k, j]
            b[i] -= f * b[k]
    x = np.zeros(n)
    for i in range(n - 1, -1, -1):
        s = b[i]
        for j in range(i + 1, n):
            s -= a[i, j] * x[j]
        x[i] = s / a[i, i]
    return x


@case("2-D", lambda: (M,))
def trace_flat(a):
    s = 0.0
    for x in a.flat:
        s += x
    return s


@case("2-D", lambda: (M,))
def index_chain(a):
    s = 0.0
    for i in range(a.shape[0]):
        for j in range(a.shape[1]):
            s += a[i][j]
    return s


# ---- slices

@case("slices", lambda: (V, 50))
def window_max(a, w):
    out = np.empty(len(a) - w)
    for i in range(len(a) - w):
        out[i] = np.max(a[i:i + w])
    return out


@case("slices", lambda: (V, 50))
def window_sum(a, w):
    out = np.empty(len(a) - w)
    for i in range(len(a) - w):
        out[i] = a[i:i + w].sum()
    return out


@case("slices", lambda: (S, 400))
def smooth(a, steps):
    a = a.copy()
    for _ in range(steps):
        a[1:-1] = (a[:-2] + a[1:-1] + a[2:]) / 3
    return a


@case("slices", lambda: (M,))
def normalize_rows(a):
    a = a.copy()
    for i in range(a.shape[0]):
        a[i, :] /= a[i, :].sum()
    return a


@case("slices", lambda: (M,))
def column_means(a):
    out = np.empty(a.shape[1])
    for j in range(a.shape[1]):
        out[j] = np.mean(a[:, j])
    return out


@case("slices", lambda: (S[:200],))
def insertion_sort(a):
    a = a.copy()
    for i in range(1, len(a)):
        x = a[i]
        j = i - 1
        while j >= 0 and a[j] > x:
            a[j + 1] = a[j]
            j -= 1
        a[j + 1] = x
    return a


# ---- scalars, math and while

@case("scalar", lambda: (27, 3000))
def collatz(n0, count):
    longest = 0
    for n in range(n0, n0 + count):
        k = 0
        while n != 1:
            n = n // 2 if n % 2 == 0 else 3 * n + 1
            k += 1
        longest = max(longest, k)
    return longest


@case("scalar", lambda: (200000,))
def primes(n):
    sieve = np.ones(n + 1, dtype=np.bool_)
    sieve[0] = sieve[1] = False
    i = 2
    while i * i <= n:
        if sieve[i]:
            for j in range(i * i, n + 1, i):
                sieve[j] = False
        i += 1
    return sieve.sum()


@case("scalar", lambda: (20000,))
def leibniz(n):
    s = 0.0
    for k in range(n):
        s += (-1) ** k / (2 * k + 1)
    return 4 * s


@case("scalar", lambda: (-0.7, 0.27, 60, 200))
def julia(cr, ci, size, limit):
    out = np.zeros((size, size), dtype=np.int64)
    for i in range(size):
        for j in range(size):
            x, y = 3.0 * i / size - 1.5, 3.0 * j / size - 1.5
            k = 0
            while x * x + y * y < 4 and k < limit:
                x, y = x * x - y * y + cr, 2 * x * y + ci
                k += 1
            out[i, j] = k
    return out


@case("scalar", lambda: (-0.5 + 0.3j, 20000))
def mandel_complex(c, limit):
    z = 0j
    for k in range(limit):
        z = z * z + c
        if abs(z) > 2:
            return k
    return limit


@case("scalar", lambda: (0.0, 10.0, 20000))
def simpson(a, b, n):
    h = (b - a) / n
    s = math.exp(-a) * math.sin(a) + math.exp(-b) * math.sin(b)
    for i in range(1, n):
        x = a + i * h
        s += (4 if i % 2 else 2) * math.exp(-x) * math.sin(x)
    return s * h / 3


@case("scalar", lambda: (100.0, 105.0, 0.05, 0.2, 1.0))
def black_scholes(s, k, r, v, t):
    total = 0.0
    for i in range(5000):
        d1 = (math.log(s / k) + (r + v * v / 2) * t) / (v * math.sqrt(t))
        d2 = d1 - v * math.sqrt(t)
        total += s * 0.5 * (1 + math.erf(d1 / math.sqrt(2))) - k * math.exp(-r * t) * 0.5 * (1 + math.erf(d2 / math.sqrt(2)))
    return total


@case("scalar", lambda: (5000,))
def gcd_sum(n):
    s = 0
    for i in range(1, n):
        a, b = i, n
        while b:
            a, b = b, a % b
        s += a
    return s


@case("scalar", lambda: (0.01, 10000))
def lorenz(dt, n):
    x, y, z = 1.0, 1.0, 1.0
    out = np.empty((n, 3))
    for i in range(n):
        dx, dy, dz = 10 * (y - x), x * (28 - z) - y, x * y - 8 / 3 * z
        x += dt * dx
        y += dt * dy
        z += dt * dz
        out[i, 0], out[i, 1], out[i, 2] = x, y, z
    return out


@case("scalar", lambda: (1, 3000))
def lcg(seed, n):
    s = seed
    t = 0
    for _ in range(n):
        s = (1103515245 * s + 12345) & 0x7fffffff
        t ^= s >> 3
    return t


# ---- calls between marked functions, whole-array numpy, lists, strings, defaults

@njit
def _f(x):
    return x * x * math.cos(x)


@case("calls", lambda: (0.0, 1.0, 20000))
def trapezoid(a, b, n):
    h = (b - a) / n
    s = (_f(a) + _f(b)) / 2
    for i in range(1, n):
        s += _f(a + i * h)
    return s * h


def _plain(x):
    return x * x + 1


@case("calls", lambda: (20000,))
def calls_unmarked(n):
    s = 0
    for i in range(n):
        s += _plain(i)
    return s


@case("calls", lambda: (18,))
def fib(n):
    if n < 2:
        return n
    return fib(n - 1) + fib(n - 2)


@case("calls", lambda: (V, W))
def rmse(a, b):
    return np.sqrt(np.mean((a - b) ** 2))


@case("calls", lambda: (np.linspace(-4, 4, 20000),))
def gaussian(x):
    return np.exp(-x ** 2 / 2) / np.sqrt(2 * np.pi)


@case("calls", lambda: (M, S[:120]))
def power_iteration(a, v):
    for _ in range(50):
        w = a @ v
        v = w / np.linalg.norm(w)
    return v


@case("calls", lambda: (V,))
def where_mask(a):
    b = np.where(a > 0.5, a, 0.0)
    return b[b > 0.7].sum()


@case("calls", lambda: (3000,))
def list_append(n):
    out = []
    for i in range(n):
        if i % 3 == 0:
            out.append(i * i)
    return out


@case("calls", lambda: (3000,))
def comprehension(n):
    return sum([i * i for i in range(n) if i % 3 == 0])


@case("calls", lambda: (V,))
def default_argument(a, power=2):
    s = 0.0
    for i in range(len(a)):
        s += a[i] ** power
    return s


@case("calls", lambda: (500, 200))
def random_walk(steps, walks):
    np.random.seed(3)
    end = np.zeros(walks)
    for w in range(walks):
        x = 0
        for _ in range(steps):
            if np.random.random() < 0.5:
                x += 1
            else:
                x -= 1
        end[w] = x
    return end


@case("calls", lambda: (V.astype(np.float32),))
def total_f32(a):
    s = 0.0
    for i in range(len(a)):
        s += a[i]
    return s


@case("calls", lambda: (np.arange(20000, dtype=np.int32),))
def total_i32(a):
    s = 0
    for i in range(len(a)):
        s += a[i]
    return s


@case("calls", lambda: (V[:2000],))
def checked(a):
    if len(a) == 0:
        raise ValueError("empty")
    assert a.ndim == 1
    s = 0.0
    for x in a:
        s += x
    return s


# ---- integers past 2**53: compiled code is no faster on them, and must not be slower; array reads beside them gain

@case("wide ints", lambda: (2000,))
def fnv(n):
    h = 14695981039346656037
    for i in range(n):
        h = h ^ (i & 255)
        h = (h * 1099511628211) & 0xffffffffffffffff
    return h


@case("wide ints", lambda: (2000,))
def lcg64(n):
    s = 1
    for i in range(n):
        s = (s * 6364136223846793005 + 1442695040888963407) & 0xffffffffffffffff
    return s


@case("wide ints", lambda: (400,))
def fibonacci(n):
    a, b = 0, 1
    for i in range(n):
        a, b = b, a + b
    return a


@case("wide ints", lambda: (I[:2000] + 10**6,))
def sum_of_cubes(a):
    s = 0
    for i in range(len(a)):
        s += int(a[i])**3
    return s


@case("wide ints", lambda: (V[:2000],))
def rolling_hash(a):
    h = 7
    for i in range(len(a)):
        h = (h * 31 + int(a[i] * 1000)) % 2**61
    return h


def same(x, y):
    if isinstance(x, tuple):
        return type(x) is type(y) and len(x) == len(y) and all(same(a, b) for a, b in zip(x, y))
    if isinstance(x, np.ndarray):
        return type(x) is type(y) and x.dtype == y.dtype and x.shape == y.shape and x.tobytes() == y.tobytes()
    return type(x) is type(y) and repr(x) == repr(y)


def once(f, make):
    args = make()
    t0 = time.perf_counter()
    f(*args)
    return time.perf_counter() - t0


def best(f, g, make, budget):
    """The shortest call of each, the two in turn: at least 3 calls of each, and about budget seconds"""
    tf = tg = 1e9
    used, k = 0.0, 0
    while k < 3 or used < budget and k < 400:
        # (a recursive function calls itself by its global name: the one being timed)
        globals()[f.__name__] = f
        a = once(f, make)
        globals()[f.__name__] = g
        b = once(g, make)
        tf, tg, used, k = min(tf, a), min(tg, b), used + a + b, k + 1
    globals()[f.__name__] = f
    return tf, tg


# (loops of array reads and integers past 2**53, about twice as fast compiled: test/njit-coverage.test.ts wants 1.25)
GAINS = ("sum_of_cubes", "rolling_hash")


def main(names, check):
    rows = []
    for group, f, make in CASES:
        name = f.__name__
        if names and name not in names:
            continue
        a0, a1 = make(), make()
        plain = f(*a0)
        g = njit(f)
        globals()[name] = g
        got = g(*a1)
        ok = same(plain, got) and all(same(x, y) for x, y in zip(a0, a1))
        jit, python, deopts = _njit.stats(g)
        sigs = _njit.signatures(g)
        what = "compiled" if jit and not python else "rolled back" if deopts else "refused"
        why = "" if what == "compiled" else "; ".join(str(s[2]) for s in sigs if not s[1]) or \
            (_njit.report().split(name + ":")[-1].split("as ordinary Python: ")[1].split("\n")[0] if deopts else
             _njit.report().split(name + ":")[-1].split(" where ")[1].split("\n")[0])
        tp, tm = best(f, g, make, 0.04 if check else 0.5)
        # A busy machine can make either one look slow: a marked function is slower, or without its gain, only if it
        # always is. (With one free processor the first 0.04 s can end before V8 has optimized the compiled loop.)
        for budget in (0.1, 0.3, 1.0) if check else ():
            if tm <= 1.25 * tp and (name not in GAINS or tp > 1.25 * tm):
                break
            tp, tm = best(f, g, make, budget)
        rows.append((what, tp / tm, ok))
        if check:
            print(name, what.replace(" ", "-"), "same" if ok else "DIFFERENT", "slower" if tm > 1.25 * tp else "fine", "%.2f" % (tp / tm), flush=True)
        else:
            print("| %s | `%s` | %s | %s | %.3g | %.3g | %.1f |%s" % (
                group, name, what, why.split("\n")[0].replace("|", "or"), tp * 1e3, tm * 1e3, tp / tm, "" if ok else " DIFFERENT RESULT"), flush=True)
    if not check:
        count = [sum(r[0] == w for r in rows) for w in ("compiled", "rolled back", "refused")]
        print("\n%d functions: %d compiled, %d rolled back, %d refused. %d different results." % (len(rows), *count, sum(not r[2] for r in rows)))


options = sys.argv[1:]
if "--check" not in options:
    print("| group | function | outcome | reason | unmarked, ms | marked, ms | times faster |\n| --- | --- | --- | --- | ---: | ---: | ---: |")
main([a for a in options if not a.startswith("-")], "--check" in options)
