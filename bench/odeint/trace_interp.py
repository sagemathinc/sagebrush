import time, math
import numpy as np
N = 200000
def bench(label, fn, n=N):
    fn(10); best = 1e9
    for _ in range(5):
        t0 = time.perf_counter(); fn(n); best = min(best, time.perf_counter() - t0)
    print("%-52s %9.1f ns" % (label, best / n * 1e9))

# Lorenz as typed ops: regs 0..2 = y, 3 = t, 4..6 = s, r, b (inputs), then temporaries
ADD, SUB, MUL = 0, 1, 2
prog = [(SUB, 7, 1, 0), (MUL, 8, 4, 7),            # s*(y-x)
        (SUB, 9, 5, 2), (MUL, 10, 0, 9), (SUB, 11, 10, 1),  # x*(r-z)-y
        (MUL, 12, 0, 1), (MUL, 13, 6, 2), (SUB, 14, 12, 13)]  # x*y-b*z
outs = (8, 11, 14)
def run_ops(y, t, args):
    R = [0.0] * 15
    R[0], R[1], R[2] = y
    R[3] = t
    R[4], R[5], R[6] = args
    for op, d, a, b in prog:
        if op == MUL: R[d] = R[a] * R[b]
        elif op == SUB: R[d] = R[a] - R[b]
        else: R[d] = R[a] + R[b]
    return [R[i] for i in outs]
src = "def _f(y, t, a):\n    x0, x1, x2 = y\n    s, r, b = a\n    return [s*(x1-x0), x0*(r-x2)-x1, x0*x1-b*x2]\n"
ns = {}
exec(src, ns)
gen = ns["_f"]
Y = [1.0, 2.0, 3.0]; A = (10.0, 28.0, 8/3)
assert run_ops(Y, 0.0, A) == gen(Y, 0.0, A)
def b_ops(n):
    for _ in range(n): run_ops(Y, 0.0, A)
def b_gen(n):
    for _ in range(n): gen(Y, 0.0, A)
fsum = math.fsum
def b_fsum(n):
    for _ in range(n): fsum(Y)
def b_sorted(n):
    for _ in range(n): sorted(Y)
Ya = np.array(Y)
def b_tolist(n):
    for _ in range(n): Ya.tolist()
bench("list-of-ops interpreter in Python (Lorenz, 8 ops)", b_ops)
bench("generated straight-line Python via exec", b_gen)
bench("TS builtin taking a list: fsum(list3) local", b_fsum)
bench("TS builtin returning a list: sorted(list3)", b_sorted)
