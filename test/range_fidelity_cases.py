# range as CPython 3.14.10: exact lengths and items past 2**53, index/count of non-int values by equality (an exact
# int or bool by arithmetic), count as a count, hash(range) exact and equal for equal ranges, bool without len()'s
# overflow; and hash(None), CPython 3.12+'s constant. test/range-fidelity.test.ts; the .out is CPython's.
r = range(-2, 2**53 - 1)
print("wide", len(r), r[-1], r[-2], next(reversed(r)), r[-3:][0], r[::-2][0], len(r[1::3]))
w = range(0, 2**60, 2**53 + 1)
print("wide step", len(w), w[-1], w.index(w[-1]), w.count(w[5]), w[5] in w)
print("index", range(2).index(1.0), range(5).index(True), range(5).index(3 + 0j), range(5).index(2.0))
print("count", range(5).count(2.0), range(5).count(True), range(5).count(2.5), range(10, 0, -2).count(4.0))


class A:
    def __eq__(self, other):
        return True


print("eq-all", range(3).count(A()), range(3).index(A()), A() in range(3), range(0).count(A()))


class E:
    def __eq__(self, x):
        return x == 2**63


big = range(2**63, 2**63 + 1)
print("large endpoints", big.count(E()), big.index(E()), E() in big)


class I(int):
    pass


print("int subclass", range(5).count(I(2)), range(5).index(I(2)), I(7) in range(5))
try:
    range(3).index(3.5)
except ValueError as e:
    print("ValueError", e)
print("hash", hash(range(3)), hash(range(0)), hash(range(1, 2)), hash(range(0, 10, 3)), hash(range(2**63, 2**63 + 2)))
print("equal hash", hash(range(0)) == hash(range(5, 5)), hash(range(1, 2)) == hash(range(1, 2, 7)), range(1, 2) == range(1, 2, 7))
print("bool", bool(range(2**63)), bool(range(0)), bool(range(2**70, 2**70 + 1)))
print("None", hash(None), hash((None,)), hash((1, None)), sorted(map(str, {None, (None, 1), 0})))

# The iterator's type: range_iterator while start, stop, step, the length and the last step fit in a C long
# (CPython's range_iter and range_reverse), longrange_iterator past that.
L = 2**63
for c in [(-2, 2**53 - 1), (0, 10**30), (0, L - 1), (0, L), (-L, 0), (-L - 1, 0), (L - 1, 0, -1), (L - 5, L - 1, 3),
          (-L + 3, -L + 100, 3), (-L + 2, -L + 100, 3), (L - 3, L - 100, -3), (L - 2, 0, -L), (5, 0, -L), (0, 5, L - 1)]:
    r = range(*c)
    print("iter", c, type(iter(r)).__name__, type(reversed(r)).__name__)
print("rev", list(reversed(range(2**60, 2**60 + 3))), list(reversed(range(L - 1, L - 7, -2))))

# Argument counts, for the small and the wide form alike, with CPython's messages.
for r in (range(3), range(2**53 - 1, -2), range(10**30)):
    for name, args in [("count", ()), ("index", ()), ("count", (1, 2)), ("__len__", (1,)), ("__bool__", (1,)),
                       ("__iter__", (1,)), ("__reversed__", (1,)), ("__contains__", ()), ("__getitem__", ()),
                       ("__repr__", (1,)), ("__hash__", (1,))]:
        try:
            getattr(r, name)(*args)
            print("arity", name, "no error")
        except TypeError as e:
            print("arity", name, e)
