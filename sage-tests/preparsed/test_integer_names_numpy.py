# Generated from ../test_integer_names_numpy.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_200 = Integer(200); _sage_const_100 = Integer(100); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_255 = Integer(255); _sage_const_5 = Integer(5); _sage_const_0 = Integer(0); _sage_const_1p5 = RealNumber('1.5'); _sage_const_3 = Integer(3); _sage_const_250 = Integer(250); _sage_const_20 = Integer(20); _sage_const_10 = Integer(10); _sage_const_20000 = Integer(20000); _sage_const_30 = Integer(30)# Sage's integers in names, loops and in-place operators beside NumPy's numbers: the program's text shows which are Sage's.

import numpy as np
u = np.array([_sage_const_200 , _sage_const_100 ], dtype='uint8'); f32 = np.array([_sage_const_1 , _sage_const_2 ], dtype='float32')
def of(x): return (str(x).replace('\n', ' '), str(getattr(x, 'dtype', '')))
def row(label, f):
    try: r = str(f())
    except Exception as E: r = type(E).__name__
    print(label, '=>', r)

# a name of which every value is an Integer
def one(): k = _sage_const_2 ; return of(u*k), of(k*u), of(np.uint8(_sage_const_255 ) + k)
def sum_of(): k = _sage_const_2 ; j = k + _sage_const_1 ; return of(u*j)
def branch(q):
    if q: k = _sage_const_2
    else: k = _sage_const_5
    return of(u*k)
def pair(): a, b = _sage_const_0 , _sage_const_1 ; a, b = b, a + b; return of(u*b)
def fib():
    a, b = _sage_const_0 , _sage_const_1
    for i in range(_sage_const_5 ): a, b = b, a + b
    return of(u*a)
def real(): c = _sage_const_1p5 ; return of(f32*c), of(np.float32(_sage_const_1 )*c)
def walrus(): return of(u + (n := _sage_const_3 ))
def loops(): return [of(u*i) for i in [_sage_const_1 , _sage_const_2 ]], [of(u*i) for i in srange(_sage_const_2 )], [of(u*i) for i in (ellipsis_range(_sage_const_1 ,Ellipsis,_sage_const_2 ))]
class C:
    k = _sage_const_2
    v = of(u*k)
# Python's int: what int, len and range give, and 3r
def python_int(): k = int(_sage_const_2 ); return of(u*k)
def raw(): k = 2 ; return of(u*k), of(k*u)
def length(): k = len('ab'); return of(u*k)
def ranged(): return [of(u*i) for i in range(_sage_const_2 )]
def mixed():
    k = _sage_const_2
    for c in 'ab': k = len(c)
    return of(u*k)
def argument(k): return of(u*k)
def renamed(q): n = q; n = n; return of(u*n)
for name in ('one', 'sum_of', 'pair', 'fib', 'real', 'walrus', 'loops', 'python_int', 'raw', 'length', 'ranged', 'mixed'):
    row(name, globals()[name])
row('branch', lambda: branch(True))
row('C.v', lambda: C.v)
row('argument', lambda: argument(int(_sage_const_2 )))
row('renamed', lambda: renamed(int(_sage_const_2 )))

# sums and products of a loop (a float32's by value: an Integer with one is a float32, but in the CPython package a float64)
def total(x):
    s = _sage_const_0
    for i in range(len(x)): s += x[i]
    return s
def each(x):
    s = _sage_const_0
    for v in x: s = s + v
    return s
def product(x):
    p = _sage_const_1
    for v in x: p *= v
    return p
def down(x):
    s = _sage_const_0
    for v in x: s -= v
    return s
def twice(x):
    k = _sage_const_2 ; s = _sage_const_0
    for i in range(len(x)): s = s + k*x[i]
    return s
def python_sum(x):
    s = 0
    for v in x: s = s + v
    return of(s)
for t in ('uint8', 'int32', 'uint64', 'int64', 'float32', 'float64'):
    x = np.array([_sage_const_200 , _sage_const_100 , _sage_const_250 ], dtype=t)
    for f in (total, each, product, down, twice): row(f.__name__ + ' ' + t, lambda: float(f(x)) if t == 'float32' else f(x))
row('python_sum', lambda: python_sum(np.array([_sage_const_20 , _sage_const_10 ], dtype='uint8')))
row('total, long', lambda: total(np.array([_sage_const_200 ]*_sage_const_20000 , dtype='uint8')))
row('each, long', lambda: each(np.array([_sage_const_2 **_sage_const_30 ]*_sage_const_20000 , dtype='int32')))

# every operator in place on a name, by the rows of a matrix and by numbers
def fold(M, op):
    s = _sage_const_1
    for r in M:
        if op == '+': s += r
        elif op == '-': s -= r
        elif op == '*': s *= r
        elif op == '/': s /= r + _sage_const_1
        elif op == '//': s //= r + _sage_const_1
        elif op == '%': s %= r + _sage_const_1
        elif op == '^': s **= r
        elif op == '^^': s ^= r
        elif op == '<<': s <<= r
        elif op == '>>': s >>= r
    return of(s)
M = np.array([[_sage_const_1 , _sage_const_0 ], [_sage_const_1 , _sage_const_1 ], [_sage_const_0 , _sage_const_200 ]], dtype='uint8')
for t in ('uint8', 'int32', 'uint64', 'float32'):
    for op in ('+', '-', '*', '/', '//', '%', '^', '^^'): row(t + ' ' + op, lambda: (fold(M.astype(t), op), fold(M.astype(t)[:, _sage_const_0 ], op)[:_sage_const_1  if t == 'float32' else _sage_const_2 ]))
for op in ('<<', '>>'): row(op, lambda: fold(M[:, _sage_const_0 ], op))

# ~ by the same rule: 1/n of an Integer, -1 - n of Python's int
def inverses():
    s = _sage_const_0
    for i in range(_sage_const_3 ): s = s + i
    p = _sage_const_0
    while p < _sage_const_2 : p += _sage_const_1
    a, b = _sage_const_0 , _sage_const_1
    for i in range(_sage_const_3 ): a, b = b, a + b
    return ~s, ~p, ~a, ~5 , ~(5 ), 7  & ~1 , ~int(_sage_const_5 ), ~_sage_const_5
row('inverses', inverses)