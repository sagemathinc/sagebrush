# Complex matmul timings (audit B2084's complexMatmul against the four real products it replaced):
#   node dist/src/cli.js bench/complex-matmul/bench.py
# Prints the median of a few runs per case, in milliseconds. Not a test: nothing here asserts a time.
import time
import numpy as np

CASES = [((64, 64), (64, 64)), ((256, 256), (256, 256)), ((512, 512), (512, 512)),
         ((1000, 1000), (1000, 10)), ((100, 8, 8), (100, 8, 8))]


def operand(shape, dt, seed):
    n = 1
    for d in shape:
        n *= d
    k = np.arange(n, dtype=np.float64)
    re = np.sin(k * 0.37 + seed)
    im = np.cos(k * 0.91 + seed)
    return (re + 1j * im).reshape(shape).astype(dt)


for dt in (np.complex128, np.complex64):
    for sa, sb in CASES:
        a, b = operand(sa, dt, 1.0), operand(sb, dt, 2.0)
        a @ b
        reps = 3 if sa[0] >= 512 or sa[-1] >= 1000 else 7
        ts = []
        for _ in range(reps):
            t0 = time.perf_counter()
            a @ b
            ts.append((time.perf_counter() - t0) * 1000)
        ts.sort()
        print("%-10s %-14s @ %-14s %9.1f ms" % (np.dtype(dt).name, sa, sb, ts[len(ts) // 2]))
