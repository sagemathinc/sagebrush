# gmpy2 and python-flint: products and squares of 2^17..2^23-bit integers, same per-op timing (min of 3 runs, each
# a loop of at least 0.3 s), top bit set, random words.
import random, time, sys, platform
import gmpy2, flint
def per_op(f):
    f()
    best = float("inf")
    for _ in range(3):
        t = time.perf_counter(); n = 0
        while time.perf_counter() - t < 0.3:
            f(); n += 1
        best = min(best, (time.perf_counter() - t) / n)
    return best
print("# python", platform.python_version(), "gmpy2", gmpy2.version(), "gmp", gmpy2.mp_version(), "python-flint", flint.__version__, file=sys.stderr)
print("bits\top\tgmp_ms\tflint_ms")
rnd = random.Random(1)
sizes = [int(a) for a in sys.argv[1:]] or [(1 << k) // 4 * q for k in range(17, 23) for q in (4, 5, 6, 7)] + [1 << 23]
for bits in sizes:
    x = rnd.getrandbits(bits) | (1 << (bits - 1)); y = rnd.getrandbits(bits) | (1 << (bits - 1))
    gx, gy = gmpy2.mpz(x), gmpy2.mpz(y)
    fx, fy = flint.fmpz(x), flint.fmpz(y)
    assert int(gx * gy) == int(fx * fy) == x * y
    assert int(gmpy2.square(gx)) == int(fx * fx) == x * x
    print("%d\tmul\t%.4f\t%.4f" % (bits, per_op(lambda: gx * gy) * 1e3, per_op(lambda: fx * fy) * 1e3))
    print("%d\tsqr\t%.4f\t%.4f" % (bits, per_op(lambda: gmpy2.square(gx)) * 1e3, per_op(lambda: fx * fx) * 1e3))
