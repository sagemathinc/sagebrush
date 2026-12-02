# Every operator, constant and truth test the emitter writes, for
# test/native-integer.test.ts: Python mode's generated code for this file is
# pinned by its SHA-256, and Sage mode's calls Integer's operators.
import numpy as np

a, b = 7, 2
c = 1267650600228229401496703205376
d = -5
e = (1, 2, 3)
f = 1.5
g = 2.0
x = a + b - a * b / b // b % b ** b << b >> b & b | b ^ b
y = -a + +b + ~a
z = a @ np.eye(2) if 0 else None
a += 1
a -= 1
a *= 2
a /= 2
a //= 2
a %= 3
a **= 2
a <<= 1
a >>= 1
a &= 7
a |= 8
a ^= 1
l = [1, 2]
l[0] += 1
class O:
    v = 1
O.v += 1
if a < b <= c > d >= 0 == 0 != 1:
    pass
if a and b or not c:
    pass
while a:
    a -= 1
t = (np.ones(2) * 2 + 1) - 3
u = [i * 2 for i in range(3) if i % 2]
v = {i: i ** 2 for i in range(3)}
w = 3 in l and 4 not in l and a is not None
s = f"{a:05d} {b!r}" + "%d" % a
match a:
    case 1:
        pass
    case -2:
        pass
def h(p=3, *q, r=4, **k):
    return p + r
lam = lambda n: n * 10
