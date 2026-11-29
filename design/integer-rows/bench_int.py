# Integer designs in pyjs (M1b): native int ops vs an int subclass with Python-level operators.
import time

def t(label, f, reps=3):
    best = None
    for _ in range(reps):
        s = time.time(); r = f(); d = time.time() - s
        best = d if best is None else min(best, d)
    print("%-52s %.3f s" % (label, best))

class Integer(int):
    __slots__ = ()
    def __add__(self, o):
        r = int.__add__(self, o)
        return Integer(r) if r is not NotImplemented else r
    __radd__ = __add__
    def __mul__(self, o):
        r = int.__mul__(self, o)
        return Integer(r) if r is not NotImplemented else r
    __rmul__ = __mul__
    def __sub__(self, o):
        r = int.__sub__(self, o)
        return Integer(r) if r is not NotImplemented else r
    def __truediv__(self, o):
        return ("rational", int(self), int(o))
    def __lt__(self, o):
        return int.__lt__(self, o)

class Bare(int):
    __slots__ = ()

N = 10**5
a, b = 12345, 678
A, B = Integer(12345), Integer(678)
C, D = Bare(12345), Bare(678)
t("native int: a + b, 10^5", lambda: [a + b for _ in range(N)])
t("Integer(int) with Python __add__: A + B, 10^5", lambda: [A + B for _ in range(N)])
t("Integer + int: A + b, 10^5", lambda: [A + b for _ in range(N)])
t("bare int subclass (no overrides): C + D, 10^5", lambda: [C + D for _ in range(N)])
t("native int: a * b, 10^5", lambda: [a * b for _ in range(N)])
t("Integer: A * B, 10^5", lambda: [A * B for _ in range(N)])
t("native: sum(range(10^5))", lambda: sum(range(N)))
t("Integer: sum(Integer(i) for i in range(10^5))", lambda: sum(Integer(i) for i in range(N)))
t("native: loop s = s*3 % 1000003, 10^5", lambda: [None for s in [1] for _ in range(N) for s in [s * 3 % 1000003]])
t("native: i < b compare, 10^5", lambda: [i < b for i in range(N)])
t("Integer: A < B compare, 10^5", lambda: [A < B for _ in range(N)])
t("native: list index l[a % 10], 10^5", lambda: (lambda l: [l[a % 10] for _ in range(N)])(list(range(10))))
t("Integer: list index l[A % 10] (int's %), 10^5", lambda: (lambda l: [l[A % 10] for _ in range(N)])(list(range(10))))
big, BIG = 3**200, Integer(3**200)
t("native bigint: big * big, 10^4", lambda: [big * big for _ in range(10**4)])
t("Integer bigint: BIG * BIG, 10^4", lambda: [BIG * BIG for _ in range(10**4)])
