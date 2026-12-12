# M1b: user-level loops with a Python-level Integer (int subclass, closed under + - * //, / to a fraction)
# against today's native ints, and the cost of a boundary check on a call's result.
import time
from fractions import Fraction

def t(label, f, reps=3):
    best = None
    for _ in range(reps):
        s = time.time(); f(); d = time.time() - s
        best = d if best is None else min(best, d)
    return best

class Integer(int):
    __slots__ = ()
def _w(r):
    return Integer(r) if type(r) is int else r
def _add(a, b): return _w(int.__add__(a, b)) if isinstance(b, int) else NotImplemented
def _mul(a, b): return _w(int.__mul__(a, b)) if isinstance(b, int) else NotImplemented
def _sub(a, b): return _w(int.__sub__(a, b)) if isinstance(b, int) else NotImplemented
def _rsub(a, b): return _w(int.__rsub__(a, b)) if isinstance(b, int) else NotImplemented
def _pow(a, b, m=None): return _w(int.__pow__(a, b)) if isinstance(b, int) and b >= 0 else NotImplemented
def _div(a, b): return Fraction(int(a), int(b)) if isinstance(b, int) else NotImplemented
def _mod(a, b): return _w(int.__mod__(a, b)) if isinstance(b, int) else NotImplemented
def _fdiv(a, b): return _w(int.__floordiv__(a, b)) if isinstance(b, int) else NotImplemented
Integer.__add__ = Integer.__radd__ = _add
Integer.__mul__ = Integer.__rmul__ = _mul
Integer.__sub__ = _sub; Integer.__rsub__ = _rsub
Integer.__pow__ = _pow; Integer.__truediv__ = _div; Integer.__mod__ = _mod; Integer.__floordiv__ = _fdiv

def loops(Z):
    def sq():  # sum of squares
        s = Z(0)
        for i in range(10**5):
            s += Z(i) ** 2
        return s
    def fib():  # big Fibonacci
        a, b = Z(0), Z(1)
        for _ in range(20000):
            a, b = b, a + b
        return a
    def collatz():  # small-int branching loop
        n, c = Z(27), 0
        for _ in range(2000):
            n = Z(27); 
            while n != 1:
                n = n // 2 if n % 2 == 0 else 3 * n + 1
                c += 1
        return c
    def fact():
        p = Z(1)
        for i in range(1, 3000):
            p *= Z(i)
        return p
    return [("sum of squares, 10^5", sq), ("Fibonacci to F(20000)", fib), ("Collatz 27, 2000 runs", collatz), ("3000! by a loop", fact)]

native = dict((k, t(k, f)) for k, f in loops(int))
integ = dict((k, t(k, f)) for k, f in loops(Integer))
for k in native:
    print("%-28s native %.3f s  Integer %.3f s  (x%.1f)" % (k, native[k], integ[k], integ[k] / native[k]))
def lib_fn(n):   # a library function returning an int
    return n + 1
print("boundary: 10^5 calls, raw %.3f s, with _w on the result %.3f s" % (
    t("", lambda: [lib_fn(7) for _ in range(10**5)]), t("", lambda: [_w(lib_fn(7)) for _ in range(10**5)])))
