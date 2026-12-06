import time, math
import numpy as np
N = 300000
def bench(label, fn, n=N):
    fn(10); best = 1e9
    for _ in range(5):
        t0 = time.perf_counter(); fn(n); best = min(best, time.perf_counter() - t0)
    print("%-40s %8.1f ns" % (label, best / n * 1e9))
L = [1.0, 2.0, 3.0]; f = 1.25
def c_len(n):
    for _ in range(n): len(L)
def c_abs(n):
    for _ in range(n): abs(f)
def c_fabs(n):
    for _ in range(n): math.fabs(f)
def c_sqrt(n):
    for _ in range(n): math.sqrt(f)
def c_exp(n):
    for _ in range(n): math.exp(f)
def c_sin(n):
    for _ in range(n): math.sin(f)
def c_fsum(n):
    for _ in range(n): math.fsum(L)
def py_fn(x): return x
def c_py(n):
    for _ in range(n): py_fn(f)
def c_pow(n):
    for _ in range(n): f ** 2.5
def c_pow2(n):
    for _ in range(n): f ** 2
from math import exp
def c_exp2(n):
    for _ in range(n): exp(f)
bench("len(list)", c_len); bench("abs(float)", c_abs); bench("math.fabs", c_fabs); bench("math.sqrt", c_sqrt)
bench("math.exp", c_exp); bench("exp (from math import)", c_exp2); bench("math.sin", c_sin); bench("math.fsum(list3)", c_fsum)
bench("python fn call", c_py); bench("float ** 2.5", c_pow); bench("float ** 2", c_pow2)
