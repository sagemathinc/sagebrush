# numpy.random as NumPy draws it (B86): every case seeds its own generator and
# prints the result (repr, with dtype) or the exception, then the next draw, so
# a call that consumes the wrong number of words shows in the next line.
import math
import numpy as np

G = np.random.default_rng
R = np.random.RandomState


def show(x):
    if isinstance(x, np.ndarray):
        return "%s%s %r" % (x.dtype, x.shape, x.tolist())
    if isinstance(x, bytes):
        return "bytes " + x.hex()
    if isinstance(x, tuple):
        return "(" + ", ".join(show(v) for v in x) + ")"
    return "%s %r" % (type(x).__name__, x)


def plain(name, f):
    try:
        out = show(f())
    except Exception as e:
        out = "!! %s: %s" % (type(e).__name__, e)
    print(name, out)


def case(name, mk, f):
    rng = mk()
    try:
        out = show(f(rng))
    except Exception as e:
        out = "!! %s: %s" % (type(e).__name__, e)
    print(name, out, "| next", repr(rng.random()))


g0 = lambda: G(0)
r0 = lambda: R(0)

# 1. wide integer draws: exact, a Python int or a NumPy scalar of the dtype
for lo, hi in [(2**53 + 1, 2**53 + 2), (0, 2**63), (-2**63, 2**63), (-2**63, -2**63 + 3), (2**62, 2**63), (0, 2**53 + 7),
               (2**32, 2**32 + 5), (0, 2**32), (0, 2**32 + 1), (-5, 2**40)]:
    case("g.integers %d %d" % (lo, hi), g0, lambda g: g.integers(lo, hi))
    case("r.randint %d %d" % (lo, hi), r0, lambda r: r.randint(lo, hi))
    case("r.randint int64 %d %d" % (lo, hi), r0, lambda r: r.randint(lo, hi, dtype=np.int64))
case("g.integers uint64 full", g0, lambda g: g.integers(0, 2**64, dtype=np.uint64))
case("g.integers uint64 endpoint", g0, lambda g: g.integers(0, 2**64 - 1, dtype=np.uint64, endpoint=True))
case("g.integers uint64 high", g0, lambda g: g.integers(2**63, 2**64 - 3, dtype=np.uint64))
case("r.randint uint64 full", r0, lambda r: r.randint(0, 2**64, dtype=np.uint64))
case("g.integers endpoint max", g0, lambda g: g.integers(2**63 - 3, 2**63 - 1, endpoint=True))
case("g.integers int", g0, lambda g: g.integers(2**60, 2**62, dtype=int))
case("g.integers wide range small offset", g0, lambda g: g.integers(-2**52, 2**52, size=3))
case("r.randint wide range small offset", r0, lambda r: r.randint(-2**52, 2**52, size=3))

# 2. narrow integer draws: buffered 8/16-bit words, bools one bit at a time
for dt in [np.uint8, np.int8, np.uint16, np.int16, np.uint32, np.int32, bool, np.bool_]:
    name = np.dtype(dt).name
    lo, hi = (0, 2) if np.dtype(dt) == np.bool_ else (int(np.iinfo(dt).min), int(np.iinfo(dt).max) + 1)
    case("g.integers %s full" % name, g0, lambda g: g.integers(lo, hi, size=9, dtype=dt))
    case("r.randint %s full" % name, r0, lambda r: r.randint(lo, hi, size=9, dtype=dt))
    case("g.integers %s scalar" % name, g0, lambda g: g.integers(lo, hi, dtype=dt))
    case("r.randint %s scalar" % name, r0, lambda r: r.randint(lo, hi, dtype=dt))
    case("g.integers %s 1" % name, g0, lambda g: g.integers(lo, lo + 1, size=3, dtype=dt))
    case("r.randint %s 1" % name, r0, lambda r: r.randint(lo, lo + 1, size=3, dtype=dt))
for dt in [np.uint8, np.int8, np.uint16, np.int16]:
    name = np.dtype(dt).name
    for hi in [3, 5, 100, 127]:
        case("g.integers %s %d" % (name, hi), g0, lambda g: g.integers(hi, size=11, dtype=dt))
        case("r.randint %s %d" % (name, hi), r0, lambda r: r.randint(hi, size=11, dtype=dt))
    case("g.integers %s endpoint" % name, g0, lambda g: g.integers(1, 6, size=7, dtype=dt, endpoint=True))
case("g.integers uint8 4", g0, lambda g: g.integers(256, size=4, dtype=np.uint8))
case("g.integers uint16 big", g0, lambda g: g.integers(1000, 60000, size=6, dtype=np.uint16))
case("r.randint uint16 big", r0, lambda r: r.randint(1000, 60000, size=6, dtype=np.uint16))
case("g.integers bool 4", g0, lambda g: g.integers(2, size=4, dtype=bool))
case("g.integers bool 40", g0, lambda g: g.integers(2, size=40, dtype=bool))
case("r.randint bool 40", r0, lambda r: r.randint(2, size=40, dtype=bool))
case("g.integers bool endpoint", g0, lambda g: g.integers(0, 1, size=5, dtype=bool, endpoint=True))
case("g.integers bool const", g0, lambda g: g.integers(1, 2, size=5, dtype=bool))
case("r.randint int8 neg", r0, lambda r: r.randint(-100, 100, size=6, dtype=np.int8))
case("g.integers int8 neg", g0, lambda g: g.integers(-100, 100, size=6, dtype=np.int8))

# 3. byte streams
for n in [0, 1, 3, 4, 5, 9]:
    case("g.bytes %d" % n, g0, lambda g: g.bytes(n))
    case("r.bytes %d" % n, r0, lambda r: r.bytes(n))

# 4. a 0-d seed is the integer
case("R(array(3))", lambda: R(np.array(3)), lambda r: r.random())
case("R(array(3)) uint32", lambda: R(np.array(3, dtype=np.uint32)), lambda r: r.random())
case("R(array([3]))", lambda: R(np.array([3])), lambda r: r.random())
case("R(int64(3))", lambda: R(np.int64(3)), lambda r: r.random())
case("seed(array(3))", r0, lambda r: (r.seed(np.array(3)), r.random())[1])

# 5. choice without replacement: the algorithm's cutoff, shuffle=False order
for n, k in [(10001, 201), (10001, 200), (10000, 10), (20000, 400), (20000, 401), (20000, 5), (100, 10), (5, 5)]:
    for sh in [True, False]:
        case("g.choice %d %d %s" % (n, k, sh), g0, lambda g: g.choice(n, k, replace=False, shuffle=sh)[:6])

# 6. output buffers: filled in memory order, validated before drawing
case("g.random out F", g0, lambda g: g.random(out=np.asfortranarray(np.zeros((2, 2)))))
case("g.random out F 2x3", g0, lambda g: g.random(out=np.asfortranarray(np.zeros((2, 3)))))
case("g.standard_normal out F", g0, lambda g: g.standard_normal(out=np.asfortranarray(np.zeros((2, 2)))))
case("g.standard_exponential out F", g0, lambda g: g.standard_exponential(out=np.asfortranarray(np.zeros((2, 2)))))
case("g.random out C", g0, lambda g: g.random(out=np.zeros((2, 2))))
case("g.random out int32", g0, lambda g: g.random(out=np.zeros(1, dtype=np.int32)))
case("g.random out int32 2", g0, lambda g: g.random(size=2, out=np.zeros(2, dtype=np.int32)))
case("g.standard_normal out int32", g0, lambda g: g.standard_normal(out=np.zeros(1, dtype=np.int32)))
case("g.random out readonly", g0, lambda g: g.random(out=np.broadcast_to(np.zeros(1), (1,))))
case("g.random out reversed", g0, lambda g: g.random(out=np.zeros(2)[::-1]))
case("g.random out strided", g0, lambda g: g.random(out=np.zeros(4)[::2]))
case("g.random out size mismatch", g0, lambda g: g.random(size=3, out=np.zeros(2)))
case("g.random out size", g0, lambda g: g.random(size=2, out=np.zeros(2)))
case("g.random dtype int8", g0, lambda g: g.random(dtype=np.int8))

# 7. shuffles: empty and read-only input draw nothing
case("r.shuffle (2,0)", r0, lambda r: r.shuffle(np.zeros((2, 0))))
case("r.shuffle (3,0)", r0, lambda r: r.shuffle(np.zeros((3, 0))))
case("r.shuffle (0,)", r0, lambda r: r.shuffle(np.zeros(0)))
case("r.shuffle (1,)", r0, lambda r: r.shuffle(np.zeros(1)))
case("g.shuffle (2,0)", g0, lambda g: g.shuffle(np.zeros((2, 0))))
case("r.shuffle readonly", r0, lambda r: r.shuffle(np.broadcast_to([1], (2,))))
case("g.shuffle readonly", g0, lambda g: g.shuffle(np.broadcast_to([1], (2,))))
case("r.shuffle readonly 2d", r0, lambda r: r.shuffle(np.broadcast_to([1, 2], (3, 2))))
case("g.shuffle readonly 2d", g0, lambda g: g.shuffle(np.broadcast_to([1, 2], (3, 2))))
case("r.shuffle list", r0, lambda r: (lambda x: (r.shuffle(x), x)[1])([1, 2, 3, 4, 5]))
case("r.shuffle 2d", r0, lambda r: (lambda x: (r.shuffle(x), x)[1])(np.arange(8).reshape(4, 2)))
case("g.shuffle 2d", g0, lambda g: (lambda x: (g.shuffle(x), x)[1])(np.arange(8).reshape(4, 2)))
case("g.shuffle empty axis 2", g0, lambda g: g.shuffle(np.zeros((0, 1)), axis=2))
case("g.shuffle empty axis 1", g0, lambda g: g.shuffle(np.zeros((0, 1)), axis=1))

# 8. uniform computes in float64
case("g.uniform f32", g0, lambda g: g.uniform(np.float32(.1), np.float32(1.5)))
case("r.uniform f32", r0, lambda r: r.uniform(np.float32(.1), np.float32(1.5)))
case("g.uniform f32 size", g0, lambda g: g.uniform(np.float32(.1), np.float32(1.5), 2))
case("r.uniform f32 array", r0, lambda r: r.uniform(np.array([.1], np.float32), np.float32(1.5)))
case("g.uniform int", g0, lambda g: g.uniform(1, 3))
case("r.uniform int", r0, lambda r: r.uniform(1, 3))
case("r.uniform bool", r0, lambda r: r.uniform([True], [False]))
case("g.uniform bool", g0, lambda g: g.uniform(True, False))
case("r.uniform reversed", r0, lambda r: r.uniform(2, 1))
case("r.uniform nan", r0, lambda r: r.uniform(0, math.nan))
case("r.uniform overflow", r0, lambda r: r.uniform(-1e308, 1e308))
case("g.uniform nan", g0, lambda g: g.uniform(0, math.nan))
case("g.uniform reversed", g0, lambda g: g.uniform(2, 1))

# 9. the legacy exponential is -log(1 - u) with glibc's log
case("r.standard_exponential at 568247", lambda: R(42), lambda r: (r.random(568247), r.standard_exponential())[1])
case("r.exponential at 568247", lambda: R(42), lambda r: (r.random(568247), r.exponential(2.0))[1])

# P2: seeds, state, bounds, sizes, distributions
for s in [1.5, [1.5], [[1]], np.array([1, 2]), np.array(3), -1, [-1], [2**32], [], [1, 2**32 - 1], 2**100, [2**64]]:
    plain("G(%r)" % (s,), lambda: G(s).random())
for s in [1.5, [1.5], [], [2**32], [-1], -1, 2**32, np.array([1, 2]), [1, 2], np.uint32(7), np.float64(3.0), [[1]]]:
    plain("R(%r)" % (s,), lambda: R(s).random())
case("r.get_state legacy=False", r0, lambda r: sorted(r.get_state(legacy=False)))
case("r.get_state legacy=False state", r0, lambda r: (lambda d: (d["bit_generator"], d["state"]["pos"], d["state"]["key"][:3].tolist(), d["has_gauss"], d["gauss"]))(r.get_state(legacy=False)))
case("r.get_state cache type", r0, lambda r: type(r.get_state()[-1]).__name__)
case("r.set_state dict", r0, lambda r: (r.set_state(R(5).get_state(legacy=False)), r.random())[1])
case("r.set_state 3-tuple", r0, lambda r: (r.random(), r.set_state(R(5).get_state()[:3]), r.random())[2])
case("r.set_state bad tag", r0, lambda r: r.set_state(("BAD",) + r.get_state()[1:]))
case("r.set_state gauss", r0, lambda r: (r.standard_normal(), r.set_state(R(1).get_state()), r.standard_normal())[2])
case("r.randint uint8 -1", r0, lambda r: r.randint(-1, 0, 1, dtype=np.uint8))
case("r.randint uint8 257", r0, lambda r: r.randint(0, 257, 1, dtype=np.uint8))
case("r.randint float dtype", r0, lambda r: r.randint(8, dtype=float))
case("r.randint low>=high", r0, lambda r: r.randint(3, 3))
case("r.randint high<=0", r0, lambda r: r.randint(0))
case("g.integers low>=high", g0, lambda g: g.integers(3, 3))
case("g.integers high<=0", g0, lambda g: g.integers(0))
case("g.integers high<0 endpoint", g0, lambda g: g.integers(-1, endpoint=True))
case("g.integers low>high endpoint", g0, lambda g: g.integers(3, 2, endpoint=True))
case("g.integers >i8", g0, lambda g: g.integers(8, dtype=">i8"))
case("g.integers float dtype", g0, lambda g: g.integers(8, dtype=float))
case("g.integers array bounds", g0, lambda g: g.integers([1, 3], [3, 6]))
case("r.randint array bounds", r0, lambda r: r.randint([1, 3], [3, 6]))
case("g.integers array high", g0, lambda g: g.integers([3, 6, 100]))
case("g.integers array size", g0, lambda g: g.integers(0, [3, 6], size=(2, 2)))
case("r.randint array size", r0, lambda r: r.randint(0, [3, 6], size=(2, 2)))
case("g.integers array uint8", g0, lambda g: g.integers(0, [3, 200, 256], dtype=np.uint8))
case("r.randint array uint8", r0, lambda r: r.randint(0, [3, 200, 256], dtype=np.uint8))
case("g.integers array bool", g0, lambda g: g.integers(0, [1, 2, 2], dtype=bool))
case("g.integers array endpoint", g0, lambda g: g.integers([1, 3], 5, endpoint=True))
case("g.integers array bad", g0, lambda g: g.integers([1, 3], [3, 3]))
case("r.randint array bad", r0, lambda r: r.randint([1, 3], [3, 3]))
case("g.integers array low oob", g0, lambda g: g.integers([-1, 3], [3, 4], dtype=np.uint8))
case("g.integers array high oob", g0, lambda g: g.integers(0, [3, 257], dtype=np.uint8))
case("g.integers array wide", g0, lambda g: g.integers(0, [2**33, 2**40]))
case("g.integers empty size", g0, lambda g: g.integers(5, 3, size=0))
case("g.random array size", g0, lambda g: g.random(np.array([1, 1])))
case("r.random array size", r0, lambda r: r.random(np.array([2])))
case("g.random huge empty", g0, lambda g: g.random((0, 2**63)))
case("g.poisson nan", g0, lambda g: g.poisson(math.nan))
case("r.poisson nan", r0, lambda r: r.poisson(math.nan))
case("g.poisson huge", g0, lambda g: g.poisson(1e19, 0))
case("r.poisson huge", r0, lambda r: r.poisson(2**63, 0))
case("g.poisson array nan", g0, lambda g: g.poisson([1.0, math.nan]))
case("g.normal scale -0.0", g0, lambda g: g.normal(scale=-0.0))
case("r.exponential -0.0", r0, lambda r: r.exponential(-0.0))
case("r.normal -0.0", r0, lambda r: r.normal(0, -0.0))
case("g.normal scale 0.0", g0, lambda g: g.normal(scale=0.0))
case("g.binomial -0.5", g0, lambda g: g.binomial([-.5], 1))
case("r.binomial -0.5", r0, lambda r: r.binomial([-.5], 1))
case("g.binomial uint64", g0, lambda g: g.binomial(np.array([1], dtype=np.uint64), 0.5))
case("r.binomial uint64", r0, lambda r: r.binomial(np.array([1], dtype=np.uint64), 0.5))
case("g.binomial float array", g0, lambda g: g.binomial([3.7, 2.2], 0.5))
case("g.binomial int32", g0, lambda g: g.binomial(np.array([5], dtype=np.int32), 0.5))
case("g.choice f32 p", g0, lambda g: g.choice(1, p=np.array([.99999994], np.float32)))
case("g.choice f32 p far", g0, lambda g: g.choice(2, p=np.array([.5, .49], np.float32)))
case("g.choice f64 p", g0, lambda g: g.choice(2, p=[.5, .5 - 1e-9]))
case("r.choice f32 p", r0, lambda r: r.choice(1, p=np.array([.99999994], np.float32)))
case("r.choice [] 0", r0, lambda r: r.choice([], 0))
case("r.choice [[7]]", r0, lambda r: r.choice([[7]]))
case("r.choice -1 0", r0, lambda r: r.choice(-1, 0))
case("r.choice 0", r0, lambda r: r.choice(0))
case("r.choice 5 0", r0, lambda r: r.choice(5, 0))
case("r.choice 5 0 noreplace", r0, lambda r: r.choice(5, 0, replace=False))

# more: the log behind the legacy exponential, cached Gaussians through set_state, float32 and inversion draws,
# weighted choice without replacement, sizes, seeds
x = float.fromhex("0x1.56b3b63a0ef03p-1")
print("log", math.log(x).hex(), np.log(np.float64(x)).hex(), np.log(np.array([x]))[0].hex())
case("r.set_state cached gauss draw", r0, lambda r: (lambda st, q: (q.set_state(st), q.standard_normal(), q.random())[1:])(
    (r.standard_normal(), r.get_state())[1], R(9)))
case("r.get_state cached", r0, lambda r: (r.standard_normal(), r.get_state()[3:])[1])
case("g.random f32", g0, lambda g: g.random(dtype=np.float32))
case("g.random f32 size", g0, lambda g: g.random(3, dtype=np.float32))
case("g.random f32 then double", g0, lambda g: (g.random(dtype=np.float32), g.random(dtype=np.float32), g.random()))
case("g.random f32 out", g0, lambda g: g.random(out=np.zeros((2, 2), np.float32), dtype=np.float32))
case("g.random f32 out wrong", g0, lambda g: g.random(out=np.zeros((2, 2)), dtype=np.float32))
case("g.random out 0-d", g0, lambda g: g.random(out=np.zeros(())))
case("g.random out empty", g0, lambda g: g.random(out=np.zeros(0)))
case("g.random out T", g0, lambda g: g.random(out=np.zeros((2, 3)).T))
case("g.random out list", g0, lambda g: g.random(out=[0.0]))
case("g.standard_exponential inv", g0, lambda g: g.standard_exponential(method="inv"))
case("g.standard_exponential inv size", g0, lambda g: g.standard_exponential(3, method="inv"))
case("g.standard_exponential other", g0, lambda g: g.standard_exponential(method="foo"))
case("g.standard_exponential inv out F", g0, lambda g: g.standard_exponential(method="inv", out=np.asfortranarray(np.zeros((2, 2)))))
case("g.standard_normal int8", g0, lambda g: g.standard_normal(dtype=np.int8))
case("g.standard_exponential int8", g0, lambda g: g.standard_exponential(dtype=np.int8))
p6 = [.1, .2, .3, .15, .05, .2]
for s in range(3):
    case("g.choice weighted noreplace %d" % s, lambda: G(s), lambda g: g.choice(6, 4, replace=False, p=p6))
    case("r.choice weighted noreplace %d" % s, lambda: R(s), lambda r: r.choice(6, 4, replace=False, p=p6))
case("g.choice weighted noreplace shape", g0, lambda g: g.choice(6, (2, 2), replace=False, p=p6))
case("g.choice weighted noreplace 0", g0, lambda g: g.choice(6, 0, replace=False, p=p6))
case("g.choice weighted noreplace scalar", g0, lambda g: g.choice(6, replace=False, p=p6))
case("g.choice weighted noreplace few", g0, lambda g: g.choice(6, 5, replace=False, p=[.5, .5, 0, 0, 0, 0]))
case("g.choice weighted noreplace array", g0, lambda g: g.choice(np.array([10, 20, 30]), 2, replace=False, p=[.2, .3, .5]))
case("g.choice weighted 2", g0, lambda g: g.choice(2, 1, replace=False, p=[.5, .5]))
for name, p in [("short", [.2] * 4), ("2d", [[.2] * 5]), ("nan", [math.nan, 1, 0, 0, 0]), ("inf", [math.inf, 1, 0, 0, 0]),
                ("neg", [-.5, 1.5, 0, 0, 0]), ("sum", [.3] * 5)]:
    case("g.choice p %s" % name, g0, lambda g: g.choice(5, p=p))
    case("r.choice p %s" % name, r0, lambda r: r.choice(5, p=p))
case("r.choice 2.5", r0, lambda r: r.choice(2.5))
case("r.choice size ()", r0, lambda r: r.choice(np.array([1, 2, 3]), size=()))
case("r.choice list", r0, lambda r: r.choice([4, 5, 6], 2))
case("r.choice p list", r0, lambda r: r.choice([4, 5, 6], p=[.2, .3, .5]))
case("r.choice noreplace", r0, lambda r: r.choice(7, 3, replace=False))
for size in ["3", np.array([2.0]), np.array([[1]]), np.array(2), 2.0, [2.0], (2, -1), True]:
    case("g.random size %r" % (size,), g0, lambda g: g.random(size))
case("g.integers broadcast mismatch", g0, lambda g: g.integers(0, [3, 6], size=3))
case("r.randint broadcast mismatch", r0, lambda r: r.randint(0, [3, 6], size=3))
case("g.integers float bounds array", g0, lambda g: g.integers([1.5, 2.7], 5))
case("g.integers float bound", g0, lambda g: g.integers(1.5, 5))
case("r.randint float bounds", r0, lambda r: r.randint(1.5, 4.5))
case("r.randint dtype int64 object", r0, lambda r: r.randint(5, dtype=np.dtype("int64")))
case("r.randint dtype l", r0, lambda r: r.randint(5, dtype="l"))
case("g.integers array int32", g0, lambda g: g.integers(0, [5, 2**31 - 1], dtype=np.int32))
case("r.randint array uint16", r0, lambda r: r.randint(0, [5, 60000, 65536], dtype=np.uint16))
case("g.integers array int16 masked buffer", g0, lambda g: g.integers(-5, [5, 6, 7, 8, 9], dtype=np.int16))
case("g.integers large uint8", g0, lambda g: g.integers(7, 200, size=2000, dtype=np.uint8)[-5:])
case("g.integers large int64", g0, lambda g: g.integers(-7, 200, size=2000)[-5:])
case("r.randint large int64", r0, lambda r: r.randint(-7, 200, size=2000)[-5:])
case("g.integers large int32", g0, lambda g: g.integers(-7, 200, size=2000, dtype=np.int32)[-5:])
case("g.integers large wide", g0, lambda g: g.integers(-2**52, 2**52, size=2000)[-3:])
for s in [["5"], range(3), np.uint32(5), True, np.int64(-5), "5", np.array([], dtype=np.int64)]:
    plain("G(%r)" % (s,), lambda: G(s).random())
for s in [True, "5", [True, 2], np.array([[3]]), np.int64(3)]:
    plain("R(%r)" % (s,), lambda: R(s).random())

# wide arrays: exact where every value of the range is a double's, never rounded
case("g.integers wide array exact", g0, lambda g: g.integers(1 - 2**53, 2**53, size=8))
case("r.randint wide array exact", r0, lambda r: r.randint(1 - 2**53, 2**53, size=8))
case("g.integers wide array endpoint", g0, lambda g: g.integers(-2**53, 2**53, size=3, endpoint=True))
case("g.integers one value 2**62", g0, lambda g: g.integers(2**62, 2**62 + 1, size=1))
case("r.randint one value -2**63", r0, lambda r: r.randint(-2**63, -2**63 + 1, size=2))
case("g.integers array one value 2**62", g0, lambda g: g.integers([2**62], 2**62 + 1))
# fractional array bounds: cast after the checks, the range wrapping
for dt in [np.uint8, np.int8, np.uint16, np.int16, np.int32, np.uint32, np.int64, np.uint64, bool]:
    case("g.integers fractional %s" % np.dtype(dt).name, g0, lambda g: g.integers([1.5], 1.6, dtype=dt))
    case("r.randint fractional %s" % np.dtype(dt).name, r0, lambda r: r.randint([1.5], 1.6, dtype=dt))
case("g.integers fractional int8 negative", g0, lambda g: g.integers([-1.5], -1.4, dtype=np.int8))
case("g.integers fractional uint16 pair", g0, lambda g: g.integers([1.5, 2.5], [1.6, 2.6], dtype=np.uint16))
case("g.integers fractional endpoint", g0, lambda g: g.integers([1.5], 1.6, endpoint=True, dtype=np.uint8))
case("g.integers fractional int64 wide", g0, lambda g: g.integers([1.5], 2.6))
case("g.integers fractional bool zero", g0, lambda g: g.integers([0.5], 0.6, dtype=bool))
# an unaligned out buffer, negative byte lengths, choice's checks, seed strings and arrays, set_state's key and
# position, shapes
def unaligned():
    o = np.zeros(1)
    o.setflags(align=False)
    return o
case("g.random out unaligned", g0, lambda g: g.random(out=unaligned()))
case("g.standard_normal out unaligned", g0, lambda g: g.standard_normal(out=unaligned()))
case("g.standard_exponential out unaligned", g0, lambda g: g.standard_exponential(out=unaligned()))
for n in [-1, -2, -3, -4, -5, -8, -9]:
    case("g.bytes %d" % n, g0, lambda g: g.bytes(n))
    case("r.bytes %d" % n, r0, lambda r: r.bytes(n))
case("g.choice p empty", g0, lambda g: g.choice(0, size=0, p=[]))
case("r.choice p empty", r0, lambda r: r.choice(0, size=0, p=[]))
case("g.choice size -1 noreplace", g0, lambda g: g.choice(5, size=-1, replace=False))
case("g.choice size -1", g0, lambda g: g.choice(5, size=-1))
case("r.choice size -1 noreplace", r0, lambda r: r.choice(5, size=-1, replace=False))
for s in [["010"], ["0x10"], ["00"], ["a"], ["5", 1], [1, "5"], np.array([True]), [np.True_], [True], np.array([1.0])]:
    plain("G(%r)" % (s,), lambda: G(s).random())
def state_after(st):
    r = R(0)
    try:
        r.set_state(st)
        out = "ok"
    except Exception as e:
        out = "!! %s: %s" % (type(e).__name__, e)
    s = r.get_state()
    return out, s[1][:3].tolist(), s[2:], r.random()
for name, st in [("key -1", ("MT19937", [-1] * 624, 624, 1, 5.0)), ("key 2**32", ("MT19937", [2**32] * 624, 624, 0, 0.0)),
                 ("key late", ("MT19937", [7] * 3 + [-1] * 621, 624, 0, 0.0)), ("key float", ("MT19937", [1.5] * 624, 624, 0, 0.0)),
                 ("key float array", ("MT19937", np.arange(624.0), 624, 0, 0.0)), ("pos str", ("MT19937", np.arange(624), "3", 0, 0.0)),
                 ("pos float", ("MT19937", np.arange(624), 1.5, 0, 0.0)), ("key str", ("MT19937", [7] * 8 + ["1"] + [7] * 615, 624, 0, 0.0)),
                 ("key None", ("MT19937", [7] * 8 + [None] + [7] * 615, 624, 0, 0.0)), ("gauss None", ("MT19937", np.arange(624), 3, 1, None)),
                 ("key np float", ("MT19937", [np.float64(2.5)] * 624, 624, 0, 0.0)), ("gauss f32", ("MT19937", np.arange(624), 3, 1, np.float32(1.5))),
                 ("gauss str", ("MT19937", np.arange(624), 3, 0, "x")), ("pos 3", ("MT19937", np.arange(624), 3, 1, 0.5))]:
    print("set_state", name, state_after(st))
case("g.random range size", g0, lambda g: g.random(range(2, 4)).shape)
case("g.integers array one value list", g0, lambda g: g.integers([2**62], [2**62 + 1]))
case("r.randint array one value list", r0, lambda r: r.randint([2**62], [2**62 + 1]))
plain("G(array(['10']))", lambda: G(np.array(["10"])).random())
plain("G(array(['0x10', '5']))", lambda: G(np.array(["0x10", "5"])).random())
case("g.random empty 2**53+2", g0, lambda g: g.random((0, 2**53 + 2)).shape)
case("g.choice range size noreplace", g0, lambda g: g.choice(8, range(2, 4), replace=False))
case("g.choice range size", g0, lambda g: g.choice(8, range(2, 4)))
case("r.choice range size noreplace", r0, lambda r: r.choice(8, range(2, 4), replace=False))
case("g.choice range size weighted", g0, lambda g: g.choice(8, range(1, 3), replace=False, p=[.125] * 8))
# (review 3: the position as a C int; array bounds or parameters with a size smaller than their broadcast take its
# first elements; text scalars refused; NaN narrow bounds as NumPy's cast makes them; big-endian dtype strings refused;
# exact binomial draws for an n past 2**53)
for name, pos in [("2**31", 2**31), ("-2**31-1", -2**31 - 1), ("2**64", 2**64), ("1e10", 1e10), ("np.uint64(2**63)", np.uint64(2**63)),
                  ("5.9", 5.9), ("np.int64(3)", np.int64(3))]:
    print("set_state pos", name, state_after(("MT19937", R(0).get_state()[1], pos, 0, 0.0)))
for dt in [np.int64, np.uint8, np.int32, np.uint64, np.int16, bool]:
    case("g.integers bounds first of broadcast %s" % np.dtype(dt), g0, lambda g: g.integers([1, 0], [2, 1], size=(1,), dtype=dt))
case("g.integers size (1,)", g0, lambda g: g.integers([1, 2], 5, size=(1,)))
case("g.integers size (2, 1)", g0, lambda g: g.integers([1, 2], 5, size=(2, 1)))
case("g.integers size (1, 3)", g0, lambda g: g.integers([[1], [2]], [5, 6, 7], size=(1, 3)))
case("g.integers size ()", g0, lambda g: g.integers([1, 2], 5, size=()))
case("g.integers late low >= high", g0, lambda g: g.integers([1, 9], 5, size=(1,)))
case("g.integers bounds mismatch", g0, lambda g: g.integers([1, 2], [3, 4, 5], size=(1,)))
case("g.integers bounds mismatch int8", g0, lambda g: g.integers([1, 2], [3, 4, 5], size=(1,), dtype=np.int8))
case("g.integers size mismatch", g0, lambda g: g.integers([1, 2], 5, size=(3,)))
case("g.integers (3,1) (2,) size (4,)", g0, lambda g: g.integers([[1], [2], [3]], [10, 20], size=(4,)))
case("r.randint size (1,)", r0, lambda r: r.randint([1, 2], 5, size=(1,)))
case("r.randint int16 size (3, 2)", r0, lambda r: r.randint([1, 2], [3, 40], size=(3, 2), dtype=np.int16))
case("g.integers fractional int8", g0, lambda g: g.integers([-1.5, 2.7], [3.2, 4.9], dtype=np.int8))
import warnings
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    for dt in [np.uint8, np.int16, np.int32, np.uint16, bool]:
        case("g.integers NaN high %s" % np.dtype(dt), g0, lambda g: g.integers([0.0, 1.5], [np.nan, 2.0], dtype=dt))
    case("g.integers NaN low uint8", g0, lambda g: g.integers([np.nan, 1.5], [3.0, 2.0], dtype=np.uint8))
    case("g.integers NaN high endpoint", g0, lambda g: g.integers([0.0, 1.5], [np.nan, 2.0], dtype=np.uint8, endpoint=True))
    case("r.randint NaN high uint8", r0, lambda r: r.randint([0.0, 1.5], [np.nan, 2.0], dtype=np.uint8))
for dt in [">f8", ">f4", ">i8", "<f8", "=f8"]:
    case("g.random dtype %s" % dt, g0, lambda g: g.random(2, dtype=dt))
case("g.standard_normal dtype >f8", g0, lambda g: g.standard_normal(2, dtype=">f8"))
case("g.standard_exponential dtype >f8 inv", g0, lambda g: g.standard_exponential(2, dtype=">f8", method="inv"))
for name, f in [("normal('3', '2')", lambda g: g.normal("3", "2")), ("normal('3')", lambda g: g.normal("3")),
                ("normal(0, '2')", lambda g: g.normal(0, "2")), ("uniform('0', '2')", lambda g: g.uniform("0", "2")),
                ("exponential('2')", lambda g: g.exponential("2")), ("normal(['3'], 2)", lambda g: g.normal(["3"], 2)),
                ("poisson('3')", lambda g: g.poisson("3")), ("binomial(3, '0.5')", lambda g: g.binomial(3, "0.5")),
                ("normal(b'3', 2)", lambda g: g.normal(b"3", 2)), ("normal(np.str_('3'), 2)", lambda g: g.normal(np.str_("3"), 2)),
                ("normal(None, 2)", lambda g: g.normal(None, 2)), ("binomial('3', 0.5)", lambda g: g.binomial("3", 0.5)),
                ("binomial(None, 0.5)", lambda g: g.binomial(None, 0.5)), ("normal([1.0, 2.0], '2')", lambda g: g.normal([1.0, 2.0], "2")),
                ("binomial([5, 6], '0.5')", lambda g: g.binomial([5, 6], "0.5")), ("exponential(None)", lambda g: g.exponential(None))]:
    case("g." + name, g0, f)
for name, f in [("normal('3', '2')", lambda r: r.normal("3", "2")), ("uniform('0', 2)", lambda r: r.uniform("0", 2)),
                ("exponential('2')", lambda r: r.exponential("2")), ("gamma('3')", lambda r: r.gamma("3")),
                ("gamma([1.0, 2.0], '2')", lambda r: r.gamma([1.0, 2.0], "2")), ("uniform(['1', '2'], 3)", lambda r: r.uniform(["1", "2"], 3))]:
    case("r." + name, r0, f)
case("g.binomial wide n p 0", g0, lambda g: g.binomial(2**53 + 1, [0.0, 0.0]))
case("r.binomial wide n p 0", r0, lambda r: r.binomial(2**53 + 1, [0.0, 0.0]))
case("g.binomial wide n p 0.5", g0, lambda g: g.binomial(2**53 + 1, [0.5, 0.25]))
case("g.binomial wide n size", g0, lambda g: g.binomial(2**53 + 1, 0.5, size=2))
case("g.binomial wide n 2**53+2", g0, lambda g: g.binomial(2**53 + 2, [1.0]))
case("g.binomial wide list n", g0, lambda g: g.binomial([2**53 + 1, 3], [0.0, 0.5]))
case("g.binomial n 2**63", g0, lambda g: g.binomial([2**63], 0.3))
case("g.binomial p NaN array", g0, lambda g: g.binomial([5, 6], [0.3, np.nan]))
case("g.binomial (2,1) (2,)", g0, lambda g: g.binomial([[3], [4]], [0.5, 0.2]))
case("g.binomial size larger", g0, lambda g: g.binomial([5, 6], 0.3, size=(3,)))

# review 4: a refused call leaves the stream as it was; set_state's has_gauss a C int; wide choice; bytes
case("g.binomial 65 dims", g0, lambda g: g.binomial(5, .5, size=(1,) * 65))
case("r.binomial 65 dims", r0, lambda r: r.binomial(5, .5, size=(1,) * 65))
case("g.binomial 33 dims", g0, lambda g: g.binomial(5, .5, size=(1,) * 33))
case("g.integers array 65 dims", g0, lambda g: g.integers([1, 2], 5, size=(1,) * 65))
case("g.choice noreplace 65 dims", g0, lambda g: g.choice(2**54, size=(1,) * 65, replace=False))
_st = R(0)
_st.standard_normal()
_st = _st.get_state()
for hg, ga, pos in [(2**31, 17.0, _st[2]), (2**64, 17.0, _st[2]), (-1, 17.0, _st[2]), (1.5, 17.0, _st[2]), ("1", 17.0, _st[2]),
                    (np.int64(2), 17.0, _st[2]), (1 + 0j, 17.0, _st[2]), (b"1", 17.0, _st[2]), (None, 17.0, _st[2]),
                    (float("nan"), 17.0, _st[2]), (2**31 - 1, 17.0, _st[2]), (-2**31 - 1, 17.0, _st[2]), ("y", "x", _st[2]),
                    (0, 2**2000, _st[2]), (0, 17.0, 2**31), (0, 17.0, "3"), (0, 17.0, 3.7), (0, 17.0, None), (0, 17.0, 2**63)]:
    r = R(0)
    r.set_state(_st)
    plain("r.set_state has_gauss %r gauss %r pos %r" % (hg, ga, pos), lambda: r.set_state(("MT19937", _st[1], pos, hg, ga)))
    print("  state", r.get_state()[2:], "| normal", repr(r.standard_normal()), "| next", repr(r.random()))
for n, size in [(2**54, None), (2**53 + 5, None), (2**63 - 1, None), (2**64, None), (np.int64(2**53 + 5), None),
                (np.array(2**54), None), (2**53, 3), (2**54, 0), (2**40, 2), (10, (2, 2)), (2.5, None), ("abc", None), (True, None)]:
    case("g.choice %r size %r noreplace" % (n, size), g0, lambda g: g.choice(n, size=size, replace=False))
case("g.choice axis 1 noreplace", g0, lambda g: g.choice(np.arange(6).reshape(2, 3), size=2, replace=False, axis=1))
for L in [-1, -2, -3, -5, -6, -7, -9, 0, 3, 5, 3.0, 3.7, -3.5, True, np.int8(3), np.float32(2.5), np.array(3), 2**63,
          -2**63 - 1, float("nan"), float("inf"), 1 + 0j, b"3", "3", None, 1e300]:
    case("g.bytes %r" % (L,), g0, lambda g: g.bytes(L))
    case("r.bytes %r" % (L,), r0, lambda r: r.bytes(L))

# review 5: choice draws before it refuses a shape, as NumPy reshapes its draws; a tuple shuffled refuses at the first
# swap; text scalar bounds; 0-d real parameters give Python floats; 33-D broadcast draws refused
for s in [(-1, -1), (-1, -1, 2), (-2, -1), 2.0, [2.0], (2, 0.5), (1,) * 65, (1,) * 33]:
    case("g.choice noreplace size %r" % (s,), g0, lambda g: g.choice(5, s, replace=False))
    case("g.choice noreplace big size %r" % (s,), g0, lambda g: g.choice(20000, s, replace=False))
    case("g.choice noreplace p size %r" % (s,), g0, lambda g: g.choice(5, s, replace=False, p=[.2] * 5))
    case("r.choice noreplace size %r" % (s,), r0, lambda r: r.choice(5, s, replace=False))
for t in [(1, 2), (1,), (), "ab", [1, 2, 3]]:
    case("g.shuffle %r" % (t,), g0, lambda g: g.shuffle(t))
    case("r.shuffle %r" % (t,), r0, lambda r: r.shuffle(t))
for dt in [np.uint8, np.int16, np.int32, np.int64, np.uint64, bool]:
    case("g.integers text %s" % np.dtype(dt).name, g0, lambda g: g.integers("2", "3", dtype=dt))
    case("g.integers bytes %s" % np.dtype(dt).name, g0, lambda g: g.integers(b"0", "1", dtype=dt))
    case("r.randint text %s" % np.dtype(dt).name, r0, lambda r: r.randint("2", "3", dtype=dt))
    case("g.integers 33 dims %s" % np.dtype(dt).name, g0, lambda g: g.integers(0, [5], size=(1,) * 33, dtype=dt))
    case("g.integers 32 dims %s" % np.dtype(dt).name, g0, lambda g: g.integers(0, [5], size=(1,) * 32, dtype=dt))
    case("r.randint 33 dims %s" % np.dtype(dt).name, r0, lambda r: r.randint(np.zeros((1,) * 33, int), 5, dtype=dt))
case("g.binomial 33 dims array", g0, lambda g: g.binomial([5], [.5], size=(1,) * 33))
case("r.binomial 33 dims array", r0, lambda r: r.binomial(5, np.full((1,) * 33, .5)))


class Half:
    def __float__(self):
        return 0.5

    def __mul__(self, y):
        return 0.5 * y

    __rmul__ = __mul__


for name in ["normal", "exponential"]:
    case("g.%s scale object" % name, g0, lambda g: getattr(g, name)(scale=Half()))
    case("r.%s scale object" % name, r0, lambda r: getattr(r, name)(scale=Half()))
    case("g.%s scale object size" % name, g0, lambda g: getattr(g, name)(scale=Half(), size=2))
case("g.uniform low object", g0, lambda g: g.uniform(Half(), 1))
case("r.gamma object", r0, lambda r: r.gamma(Half(), Half()))


# review 6: a 0-d array provider read as NumPy's np.array(a) reads it (its __index__ ignored), as a population and as
# a bound; a shape array with two unknown lengths; each length of a shape read twice, as NumPy reads it; the bounds of
# 33-D integer draws checked first (int64) or in the 32-D walk (uint64)
class Arr5:
    def __array__(self, dtype=None, copy=None):
        return np.array(5)


class Arr5Index2(Arr5):
    def __index__(self):
        return 2


class Index3:
    def __index__(self):
        return 3


class Counter:
    def __init__(self):
        self.n = 0

    def __index__(self):
        self.n += 1
        return self.n


for a in [Arr5(), Arr5Index2(), Index3()]:
    name = type(a).__name__
    case("g.choice %s noreplace" % name, g0, lambda g: g.choice(a, 2, replace=False))
    case("g.choice %s" % name, g0, lambda g: g.choice(a, 2))
    case("g.choice %s one" % name, g0, lambda g: g.choice(a))
    for dt in [np.uint8, np.int16, np.int64, np.uint64, bool]:
        case("g.integers %s %s" % (name, np.dtype(dt).name), g0, lambda g: g.integers(0, a, dtype=dt))
        case("r.randint %s %s" % (name, np.dtype(dt).name), r0, lambda r: r.randint(0, a, dtype=dt))
for s in [np.array([-1, -1]), np.array([-1, 2]), np.array([2, 2]), np.array(2), [[2]], np.array([[1, 2]])]:
    case("g.choice noreplace size array %r" % (s.tolist() if isinstance(s, np.ndarray) else s,), g0,
         lambda g: g.choice(8, s, replace=False))
for mk, rs in [(lambda c: (c,), [False, True]), (lambda c: c, [False, True]), (lambda c: (2, c), [False]),
               (lambda c: (c, c), [False])]:
    for replace in rs:
        c = Counter()
        case("g.choice counted size %r %s" % (mk("c"), replace), g0, lambda g: g.choice(8, mk(c), replace=replace))
        print("  __index__ calls", c.n)
for dt in [np.int64, np.uint64, np.uint8, np.int32]:
    for lo, hi in [(5, 3), (5, 9), (np.full((1,) * 33, 5), 3)]:
        b = np.full((1,) * 33, hi) if np.ndim(lo) == 0 else hi
        name = "%s %s %s" % (np.dtype(dt).name, np.ndim(lo), hi)
        case("g.integers 33-D bounds %s" % name, g0, lambda g: g.integers(lo, b, dtype=dt))
        case("g.integers 33-D bounds endpoint %s" % name, g0, lambda g: g.integers(lo, b, dtype=dt, endpoint=True))
    case("r.randint 33-D bounds %s" % np.dtype(dt).name, r0, lambda r: r.randint(5, np.full((1,) * 33, 3), dtype=dt))


# review 7: a size whose __array__ and __index__ disagree, counted by __array__ and shaped by __index__, as NumPy's
# np.prod and a.shape = size; a 33-D 64-bit bound not safely cast to the dtype refused at its .flat, as NumPy's
class Arr3Index2:
    def __array__(self, dtype=None, copy=None):
        return np.array(3, dtype=dtype)

    def __index__(self):
        return 2


for replace in [False, True]:
    case("g.choice size Arr3Index2 %s" % replace, g0, lambda g: g.choice(8, Arr3Index2(), replace=replace))
    case("g.choice size (Arr3Index2,) %s" % replace, g0, lambda g: g.choice(8, (Arr3Index2(),), replace=replace))
for dt in [np.int64, np.uint64]:
    for lo, hi in [(5, "O"), ("O", 5), (5, "f"), (5, "u"), (1, "O"), ("O", "i"), (-1, "O"), (np.array(5, object), "i")]:
        mk = lambda v: np.full((1,) * 33, 3, dtype={"O": object, "f": float, "u": np.uint64, "i": np.int64}[v]) \
            if isinstance(v, str) else v
        name = "%s %r %r" % (np.dtype(dt).name, lo, hi)
        case("g.integers 33-D bound %s" % name, g0, lambda g: g.integers(mk(lo), mk(hi), dtype=dt))
        case("r.randint 33-D bound %s" % name, r0, lambda r: r.randint(mk(lo), mk(hi), dtype=dt))


# review 8: a list or tuple subclass size with __array__, counted through __array__ (as NumPy's np.prod)
class List3(list):
    def __array__(self, dtype=None, copy=None):
        return np.array([3], dtype=dtype)


class Tuple3(tuple):
    def __array__(self, dtype=None, copy=None):
        return np.array([3], dtype=dtype)


for s in [List3([2]), Tuple3((2,))]:
    case("g.choice size %s(2) replace=False" % type(s).__name__, g0, lambda g: g.choice(8, s, replace=False))
