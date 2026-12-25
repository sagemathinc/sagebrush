# node build/cli/pyjs.cjs --sage engine/arith/examples/resultant_bench.sage
# Times include transport, reconstruction and normalization. Construct the
# inputs outside the timer. Reset the generator for each row so that rows
# can be run independently. Print a small fingerprint after timing.
import time


def bench(base, n, disc=False):
    R = PolynomialRing(base, "x")
    state = 123456789
    mask = 2^64 - 1

    def word():
        nonlocal state
        state = state ^^ ((state << 13) & mask)
        state = state ^^ (state >> 7)
        state = state ^^ ((state << 17) & mask)
        return state

    def poly():
        if base is QQ:
            return R([QQ(word() % 2^31) / (1 + word() % 65535) for i in range(n + 1)])
        if base is ZZ:
            return R([word() - 2^63 for i in range(n + 1)])
        return R([word() for i in range(n + 1)])

    a, b = poly(), poly()
    start = time.perf_counter()
    r = a.discriminant() if disc else a.resultant(b)
    elapsed = time.perf_counter() - start
    if base is QQ:
        check = (r.numerator() % 1000003, r.denominator() % 1000003)
    else:
        check = ZZ(r) % 1000003
    print(base, n, "disc" if disc else "res", elapsed, check)


for p in [2^61 - 1, 998244353]:
    for n in [256, 4096, 16384]:
        bench(GF(p), n)
    bench(GF(p), 1024, True)
for n in [256, 1024]:
    bench(ZZ, n)
for n in [64, 256]:
    bench(QQ, n)
