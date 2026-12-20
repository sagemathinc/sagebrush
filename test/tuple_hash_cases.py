# Tuple hashes as CPython 3.14's: the xxHash-based tuplehash value for elements whose hashes are fixed (ints, floats,
# None, bools, nested tuples), and the hash cached on the tuple after the first time (an element's __hash__ called once).
import sys

cases = [
    (), (0,), (1,), (-1,), (-2,), (1, 2, 3), (3, 2, 1), (None,), (None, None), (True, False),
    (0.5, -0.25), (1e300, -1e-300), (float("inf"), float("-inf")), (2 ** 61 - 1,), (2 ** 61,), (-(2 ** 61),),
    (2 ** 63, -(2 ** 63) - 1, 2 ** 100), (sys.maxsize, -sys.maxsize - 1), ((1, 2), (3, (4, 5))), ((),), (((),),),
    tuple(range(50)), tuple(range(-25, 25)), (10 ** 18, -10 ** 18), (1, 1.0, True), (frozenset(), frozenset({1, 2})),
]
for t in cases:
    print(hash(t))


class Counted:
    calls = 0

    def __hash__(self):
        Counted.calls += 1
        return 7

    def __eq__(self, other):
        return self is other


t = (Counted(), 1)
first = hash(t)
print(first == hash(t), Counted.calls, hash(t) == hash((Counted(), 1)), Counted.calls)
d = {t: "x"}
print(d[t], Counted.calls)


class Unhashable:
    __hash__ = None


u = (1, Unhashable())
for _ in range(2):
    try:
        hash(u)
    except TypeError as e:
        print("TypeError", e)


class Sub(tuple):
    pass


print(hash(Sub((1, 2, 3))) == hash((1, 2, 3)))
