# itertools' product, permutations and combinations make their tuples as they are asked for: only the inputs are kept, as
# CPython's documentation says. So the first tuples of an iterator far too long to be held come at once.
from itertools import combinations, combinations_with_replacement, islice, permutations, product

for name, make in [
    ("product repeat", lambda: product(range(10), repeat=30)),
    ("product of pools", lambda: product("ab", range(100000), range(100000), "xyz")),
    ("product, long last pool", lambda: product(range(50000), range(50000))),
    ("permutations", lambda: permutations(range(40))),
    ("permutations r", lambda: permutations(range(2000), 6)),
    ("combinations", lambda: combinations(range(300), 150)),
    ("combinations_with_replacement", lambda: combinations_with_replacement(range(300), 150)),
]:
    it = make()
    first = list(islice(it, 5))
    print(name, [t[:3] + t[-3:] for t in first], len(first[0]), len(next(it)))

# a loop with an early end
for t in product(range(1, 1000), repeat=9):
    if sum(t) == 12:
        print("found", t)
        break

# The same tuples in the same order as before, with no pool, an empty one, and pools of one.
for pools, repeat in [
    ((), 1), ((), 3), (("ab",), 0), (("",), 1), (("ab", ""), 1), (("", "ab"), 1), (("ab", "", "cd"), 1), (("a",), 1),
    (("a", "b", "c"), 1), (("ab",), 1), (("ab", "c"), 1), (("a", "bc"), 1), (("ab", "cde"), 1), (("ab", "c", "de"), 1),
    (("ab",), 3), (("ab", "cd"), 2),
]:
    it = product(*pools, repeat=repeat)
    print(pools, repeat, ["".join(t) for t in it], next(it, "end"), next(it, "end"))

# What was handed out doesn't change later, and the pools are read when product is called.
source = iter("ab")
it = product(source, [1, 2])
print(list(source))
a = next(it)
print(a, list(it), a)
pool = [1, 2]
it = product(pool, repeat=2)
pool.append(3)
print(list(it))
print(sum(1 for _ in product(range(7), repeat=5)), hash(tuple(product(range(5), repeat=4))) == hash(tuple(
    (a, b, c, d) for a in range(5) for b in range(5) for c in range(5) for d in range(5))))
