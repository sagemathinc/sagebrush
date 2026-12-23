# random.sample around the population size where CPython changes its way of drawing (21 for k up to 5, else
# 21 + 4 ** ceil(log(3k, 4))), and the generator's next number after each call.
import random

def limit(k):
    m = 1
    while m < 3 * k:
        m *= 4
    return 21 + (m if k > 5 else 0)

for k in (0, 1, 2, 4, 5, 6, 7, 21, 22, 60, 85, 86, 100):
    for n in sorted({k, k + 1, 20, 21, 22, 23, limit(k) - 1, limit(k), limit(k) + 1, 2 * limit(k), 1000}):
        if n < k:
            continue
        for seed in (5, "a"):
            r = random.Random(seed)
            print(k, n, seed, r.sample(range(n), k), r.random())

random.seed(3)
print(random.sample([str(i) for i in range(50)], 5), random.sample("abcdefghijklmnopqrstuvwxyz", 5), random.random())
population = list(range(40))
for k in (3, 30):
    random.sample(population, k)
print(population == list(range(40)))
print(random.sample([7] * 30, 4), random.sample([[1], [2]] * 20, 3))
for k in (-1, 31):
    try:
        random.sample(range(30), k)
    except ValueError as e:
        print(e)

# the population is read by its own __getitem__, and copied (by its __iter__) only when it is small
import collections
from collections.abc import Sequence

class Scaled(list):
    def __getitem__(self, i):
        return 10 * super().__getitem__(i)

class Lazy(Sequence):
    def __init__(self, n):
        self.n, self.read = n, []

    def __len__(self):
        return self.n

    def __getitem__(self, i):
        self.read.append(i)
        return range(self.n)[i]

for n in (21, 22, 60):
    print(n, random.Random(5).sample(Scaled(range(n)), 4), random.Random(5).sample(Scaled(range(n)), 20))
for n in (3, 22, 2**32, 10**15):
    lazy = Lazy(n)
    print(n, random.Random(5).sample(lazy, 3), len(lazy.read))
print(random.Random(5).sample(range(10**15), 40)[-1])
for p in (collections.deque(range(30)), collections.UserList(range(30)), b"a" * 30, bytearray(30), memoryview(bytes(range(30)))):
    print(type(p).__name__, random.Random(5).sample(p, 3))
for p in ({1, 2}, frozenset({1}), {1: 2}, {1: 2}.keys(), iter(range(22)), (i for i in range(3)), map(str, [1]), 5, None):
    try:
        print(random.Random(5).sample(p, 1))
    except TypeError as e:
        print(type(p).__name__, e)

# a subclass's own getrandbits is what the draws use
class Ones(random.Random):
    def getrandbits(self, k):
        return 1

r = Ones(5)
print(r.sample(range(22), 1), r.randrange(9), r.choice("abc"), r.randint(3, 9), r.randbytes(3))
