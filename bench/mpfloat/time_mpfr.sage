# The same operations as profile_sage_real.py, timed in native Sage (MPFR,
# run as a black box): per operation in microseconds, median of 5 runs.
#   sage bench/mpfloat/time_mpfr.sage
import time, statistics
PRECS = [53, 64, 113, 128, 256, 10000]
N = 2000

def ops(R):
    x = R(2).sqrt(); y = R(3).log()
    return {"add": lambda: x + y, "mul": lambda: x * y, "div": lambda: x / y,
            "sqrt": lambda: y.sqrt(), "exp": lambda: y.exp(), "log": lambda: x.log(),
            "sin": lambda: x.sin(), "atan": lambda: x.arctan(), "pow": lambda: x ** y,
            "str": lambda: str(x)}

def per_op_us(f):
    runs = []
    for _ in range(5):
        t = time.perf_counter()
        for _ in range(N):
            f()
        runs.append((time.perf_counter() - t) / N * 1e6)
    return statistics.median(runs)

table = {}
for p in PRECS:
    for name, f in ops(RealField(p)).items():
        table.setdefault(name, []).append(per_op_us(f))
print("| op | " + " | ".join("%d bits" % p for p in PRECS) + " |")
print("|---|" + "---|" * len(PRECS))
for name, row in table.items():
    print("| %s | %s |" % (name, " | ".join("%.2f us" % v for v in row)))
