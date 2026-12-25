# node build/cli/pyjs.cjs --sage engine/arith/examples/subresultants_bench.sage
import time


def bench(base, n):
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
            return R([QQ(word() % 2^31) / 6 for i in range(n + 1)])
        if base is ZZ:
            return R([word() - 2^63 for i in range(n + 1)])
        return R([word() for i in range(n + 1)])

    a, b = poly(), poly()
    start = time.perf_counter()
    rows = a.subresultants(b)
    elapsed = time.perf_counter() - start
    print(base, n, elapsed, len(rows), ZZ(rows[0][0].numerator() if base is QQ else rows[0][0]) % 1000003)


for base in [GF(2^61 - 1), GF(998244353), ZZ, QQ]:
    for n in [16, 64, 256]:
        bench(base, n)
