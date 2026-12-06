import time, math, sys
import numpy as np
N = 200000
def bench(label, fn, n=N, per=1):
    fn(10)  # warm
    best = 1e9
    for _ in range(5):
        t0 = time.perf_counter(); fn(n); dt = time.perf_counter() - t0
        best = min(best, dt)
    print("%-46s %9.1f ns" % (label, best / (n * per) * 1e9))

a = np.float64(1.25); b = np.float64(0.75); f = 1.25; g = 0.75; k = 3
Y = np.array([1.0, 2.0, 3.0])
def loop_empty(n):
    for _ in range(n): pass
def f64_mul(n):
    x = a; y = b
    for _ in range(n): x * y
def f64_add(n):
    x = a; y = b
    for _ in range(n): x + y
def float_f64_mul(n):
    x = f; y = b
    for _ in range(n): x * y
def int_f64_mul(n):
    y = b
    for _ in range(n): k * y
def float_mul(n):
    x = f; y = g
    for _ in range(n): x * y
def f64_pow_int(n):
    x = a
    for _ in range(n): x ** 2
def np_exp_f64(n):
    x = a
    for _ in range(n): np.exp(x)
def math_exp_f64(n):
    x = a
    for _ in range(n): math.exp(x)
def math_exp_float(n):
    x = f
    for _ in range(n): math.exp(x)
def idx(n):
    for _ in range(n): Y[1]
def unpack(n):
    for _ in range(n):
        x, y, z = Y
def mkarray(n):
    L = [1.0, 2.0, 3.0]
    for _ in range(n): np.array(L, dtype=float)
def tolist(n):
    for _ in range(n): Y.tolist()
def ts_call(n):
    for _ in range(n): math.hypot(1.0, 2.0)
def lorenz(Y, t, s=10.0, r=28.0, b=8/3):
    x, y, z = Y
    return [s*(y-x), x*(r-z)-y, x*y-b*z]
def course_rhs(state, t, r, s=10, b=8/3):
    R, J, N = state
    return [J*N-b*R, s*(N-J), r*J-N-R*J]
def rhs_only(n):
    for _ in range(n): lorenz(Y, 0.0)
def course_only(n):
    for _ in range(n): course_rhs(Y, 0.0, 28)
def rhs_lists(n):
    L = [1.0, 2.0, 3.0]
    for _ in range(n): lorenz(L, 0.0)
def bridge(n):
    L = [1.0, 2.0, 3.0]
    for _ in range(n):
        ya = np.array(L, dtype=float)
        r = course_rhs(ya, 0.0, 28)
        [float(v) for v in r]

bench("empty loop iteration", loop_empty)
bench("float * float (Python)", float_mul)
bench("np.float64 * np.float64", f64_mul, 50000)
bench("np.float64 + np.float64", f64_add, 50000)
bench("float * np.float64", float_f64_mul, 50000)
bench("int * np.float64", int_f64_mul, 50000)
bench("np.float64 ** 2", f64_pow_int, 50000)
bench("np.exp(np.float64)", np_exp_f64, 20000)
bench("math.exp(np.float64)", math_exp_f64, 50000)
bench("math.exp(float)", math_exp_float)
bench("ndarray[i]", idx, 50000)
bench("x, y, z = ndarray", unpack, 50000)
bench("np.array(list of 3)", mkarray, 20000)
bench("ndarray.tolist() (3)", tolist, 50000)
bench("builtin TS call math.hypot(1.0, 2.0)", ts_call)
bench("Lorenz RHS, y ndarray (float args)", rhs_only, 20000)
bench("course Lorenz RHS (int r, int s), ndarray", course_only, 20000)
bench("Lorenz RHS, y a list of floats", rhs_lists)
bench("bridge: np.array + course RHS + floats", bridge, 20000)
