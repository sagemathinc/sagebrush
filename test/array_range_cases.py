# array.array: numbers past a typecode's range, at every place one is stored. The expected output is CPython 3.14's.
from array import array


def attempt(f, *a):
    try:
        return f(*a)
    except Exception as e:
        return f"{type(e).__name__}: {e}"


class Index:
    def __init__(self, n):
        self.n = n

    def __index__(self):
        return self.n


class Int(int):
    pass


def assign(a, k, v):
    a[k] = v
    return a


RANGES = {"b": (-(2**7), 2**7 - 1), "B": (0, 2**8 - 1), "h": (-(2**15), 2**15 - 1), "H": (0, 2**16 - 1), "i": (-(2**31), 2**31 - 1), "I": (0, 2**32 - 1),
          "l": (-(2**63), 2**63 - 1), "L": (0, 2**64 - 1), "q": (-(2**63), 2**63 - 1), "Q": (0, 2**64 - 1)}
for tc, (lo, hi) in RANGES.items():
    print("==", tc, array(tc, [lo, hi]))
    for v in (lo - 1, hi + 1, -1, 2**15, 2**16, 2**31 - 1, 2**31, 2**32, -(2**31) - 1, 2**63 - 1, 2**63, -(2**63) - 1, 2**64, -(2**64), 10**30, -(10**30)):
        a = array(tc, [1, 2])
        print(v, attempt(a.append, v), a, sep=" | ")
    for v in (lo - 1, hi + 1):
        a = array(tc, [1, 2])
        for f in (lambda: a.append(v), lambda: a.extend([3, v]), lambda: a.extend(iter([v])), lambda: a.insert(0, v), lambda: a.fromlist([3, v]), lambda: assign(a, 0, v), lambda: assign(a, -1, v),
                  lambda: array(tc, [v]), lambda: array(tc, (1, v)), lambda: array(tc, iter([v])), lambda: a.append(Index(v)), lambda: a.append(Int(v)), lambda: assign(a, 1, Index(v)),
                  lambda: array(tc, array("q" if abs(v) < 2**63 else "Q", [v]))):
            print(attempt(f))
        print(a)
        print(attempt(assign, a, 9, v), attempt(a.count, v), attempt(a.index, v), attempt(a.remove, v), v in a)
    for v in (1.0, 1.5, "1", None, b"1", [1], 1j):
        print(repr(v), attempt(array(tc).append, v), attempt(array, tc, [v]), attempt(assign, array(tc, [1]), 0, v), sep=" | ")
    print(attempt(array(tc).append, True), array(tc, [True, Int(5), Index(6)]))
print("== memoryview, whose words are its own")
for tc, (lo, hi) in RANGES.items():
    m = memoryview(array(tc, [1, 2]))
    print(tc, attempt(assign, m, 0, lo - 1), attempt(assign, m, 0, hi + 1), attempt(assign, m, 0, 1.5), m.tolist())
print("== floats")
for tc in "fd":
    print(array(tc, [1e40, -1e40, True, 3]), attempt(array(tc).append, 10**400), attempt(array(tc).append, "1"), attempt(array, tc, [None]))
