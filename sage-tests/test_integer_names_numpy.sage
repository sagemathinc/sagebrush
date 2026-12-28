# Sage's integers in names, loops and in-place operators beside NumPy's numbers: the program's text shows which are Sage's.

import numpy as np
u = np.array([200, 100], dtype='uint8'); f32 = np.array([1, 2], dtype='float32')
def of(x): return (str(x).replace('\n', ' '), str(getattr(x, 'dtype', '')))
def row(label, f):
    try: r = str(f())
    except Exception as E: r = type(E).__name__
    print(label, '=>', r)

# a name of which every value is an Integer
def one(): k = 2; return of(u*k), of(k*u), of(np.uint8(255) + k)
def sum_of(): k = 2; j = k + 1; return of(u*j)
def branch(q):
    if q: k = 2
    else: k = 5
    return of(u*k)
def pair(): a, b = 0, 1; a, b = b, a + b; return of(u*b)
def fib():
    a, b = 0, 1
    for i in range(5): a, b = b, a + b
    return of(u*a)
def real(): c = 1.5; return of(f32*c), of(np.float32(1)*c)
def walrus(): return of(u + (n := 3))
def loops(): return [of(u*i) for i in [1, 2]], [of(u*i) for i in srange(2)], [of(u*i) for i in [1..2]]
class C:
    k = 2
    v = of(u*k)
# Python's int: what int, len and range give, and 3r
def python_int(): k = int(2); return of(u*k)
def raw(): k = 2r; return of(u*k), of(k*u)
def length(): k = len('ab'); return of(u*k)
def ranged(): return [of(u*i) for i in range(2)]
def mixed():
    k = 2
    for c in 'ab': k = len(c)
    return of(u*k)
def argument(k): return of(u*k)
def renamed(q): n = q; n = n; return of(u*n)
for name in ('one', 'sum_of', 'pair', 'fib', 'real', 'walrus', 'loops', 'python_int', 'raw', 'length', 'ranged', 'mixed'):
    row(name, globals()[name])
row('branch', lambda: branch(True))
row('C.v', lambda: C.v)
row('argument', lambda: argument(int(2)))
row('renamed', lambda: renamed(int(2)))

# sums and products of a loop (a float32's by value: an Integer with one is a float32, but in the CPython package a float64)
def total(x):
    s = 0
    for i in range(len(x)): s += x[i]
    return s
def each(x):
    s = 0
    for v in x: s = s + v
    return s
def product(x):
    p = 1
    for v in x: p *= v
    return p
def down(x):
    s = 0
    for v in x: s -= v
    return s
def twice(x):
    k = 2; s = 0
    for i in range(len(x)): s = s + k*x[i]
    return s
def python_sum(x):
    s = 0r
    for v in x: s = s + v
    return of(s)
for t in ('uint8', 'int32', 'uint64', 'int64', 'float32', 'float64'):
    x = np.array([200, 100, 250], dtype=t)
    for f in (total, each, product, down, twice): row(f.__name__ + ' ' + t, lambda: float(f(x)) if t == 'float32' else f(x))
row('python_sum', lambda: python_sum(np.array([20, 10], dtype='uint8')))
row('total, long', lambda: total(np.array([200]*20000, dtype='uint8')))
row('each, long', lambda: each(np.array([2^30]*20000, dtype='int32')))

# every operator in place on a name, by the rows of a matrix and by numbers
def fold(M, op):
    s = 1
    for r in M:
        if op == '+': s += r
        elif op == '-': s -= r
        elif op == '*': s *= r
        elif op == '/': s /= r + 1
        elif op == '//': s //= r + 1
        elif op == '%': s %= r + 1
        elif op == '^': s ^= r
        elif op == '^^': s ^^= r
        elif op == '<<': s <<= r
        elif op == '>>': s >>= r
    return of(s)
M = np.array([[1, 0], [1, 1], [0, 200]], dtype='uint8')
for t in ('uint8', 'int32', 'uint64', 'float32'):
    for op in ('+', '-', '*', '/', '//', '%', '^', '^^'): row(t + ' ' + op, lambda: (fold(M.astype(t), op), fold(M.astype(t)[:, 0], op)[:1 if t == 'float32' else 2]))
for op in ('<<', '>>'): row(op, lambda: fold(M[:, 0], op))

# ~ by the same rule: 1/n of an Integer, -1 - n of Python's int
def inverses():
    s = 0
    for i in range(3): s = s + i
    p = 0
    while p < 2: p += 1
    a, b = 0, 1
    for i in range(3): a, b = b, a + b
    return ~s, ~p, ~a, ~5r, ~(5r), 7r & ~1r, ~int(5), ~5
row('inverses', inverses)
