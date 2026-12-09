#!/usr/bin/env python3
"""Where lib/_sage_real.py spends its time at the precisions people use most.

    python bench/mpfloat/profile_sage_real.py [--top N]

Needs Sagebrush's Python package in the running Python (the results are for
pip install sagebrush==0.10.8).
For each operation and precision, times a loop of the operation (median of 5
runs of 2000 operations, 10 at 10,000 bits; per operation in microseconds),
then profiles one loop with cProfile and prints the functions that take the
most own time.
"""
import cProfile, pstats, statistics, sys, time

from sagebrush.sage import RealField

PRECS = [53, 64, 113, 128, 256, 10000]
N = 2000


def ops(R):
    x = R(2).sqrt()
    y = R(3).log()
    return {
        "add": lambda: x + y,
        "mul": lambda: x * y,
        "div": lambda: x / y,
        "sqrt": lambda: y.sqrt(),
        "exp": lambda: y.exp(),
        "log": lambda: x.log(),
        "sin": lambda: x.sin(),
        "atan": lambda: x.arctan(),
        "pow": lambda: x ** y,
        "str": lambda: str(x),
    }


def per_op_us(f, p):
    n = N if p <= 1000 else 10
    runs = []
    for _ in range(5):
        t = time.perf_counter()
        for _ in range(n):
            f()
        runs.append((time.perf_counter() - t) / n * 1e6)
    return statistics.median(runs)


def main():
    top = int(sys.argv[sys.argv.index("--top") + 1]) if "--top" in sys.argv else 6
    print("| op | " + " | ".join("%d bits" % p for p in PRECS) + " |")
    print("|---|" + "---|" * len(PRECS))
    table = {}
    for p in PRECS:
        for name, f in ops(RealField(p)).items():
            table.setdefault(name, []).append(per_op_us(f, p))
    for name, row in table.items():
        print("| %s | %s |" % (name, " | ".join("%.1f us" % v for v in row)))
    for p in (53, 256):
        for name, f in ops(RealField(p)).items():
            pr = cProfile.Profile()
            pr.enable()
            for _ in range(N):
                f()
            pr.disable()
            st = pstats.Stats(pr)
            rows = sorted(st.stats.items(), key=lambda kv: -kv[1][2])[:top]
            total = sum(v[2] for v in st.stats.values())
            print("\n%s at %d bits: own time, top %d" % (name, p, top))
            for (fn, line, func), (cc, nc, tt, ct, _) in rows:
                print("  %5.1f%%  %8d calls  %s:%d %s" % (100 * tt / total, nc, fn.rsplit("/", 1)[-1], line, func))


if __name__ == "__main__":
    main()
