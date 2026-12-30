# Short and closest vectors and theta series of definite integer forms (engine/algo-lattices-enum).  The expected values
# are formulas (sums of divisors), or checked here against a search of a box; none is from a table or a manual.
import itertools
import random
from _packs import lattices_enum as pack


def value(G, x):
    return sum(G[i][j] * x[i] * x[j] for i in range(len(x)) for j in range(len(x)))


def raises(f, *a):
    try:
        print("no error", f(*a))
    except ValueError as e:
        print("ValueError", e)


def positive(x):
    return next((a > 0 for a in x if a), False)


# four squares (Jacobi): 8 times the sum of the divisors that 4 doesn't divide
four = [[int(i == j) for j in range(4)] for i in range(4)]
counts = pack.theta(four, 300)
print(counts[:6], all(counts[k] == 8 * sum(d for d in range(1, k + 1) if k % d == 0 and d % 4) for k in range(1, 301)))

# E8, in a basis that needs reducing: 240 sigma_3(k) vectors of value 2k
E8 = [[2 * (i == j) for j in range(8)] for i in range(8)]
for i, j in [(0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 6), (4, 7)]:
    E8[i][j] = E8[j][i] = -1
rng = random.Random(29)
for _ in range(30):
    i, j = rng.sample(range(8), 2)
    c = rng.choice([-2, -1, 1, 2])
    for k in range(8):
        E8[i][k] += c * E8[j][k]
    for k in range(8):
        E8[k][i] += c * E8[k][j]
counts = pack.theta(E8, 8)
print(counts, [240 * sum(d ** 3 for d in range(1, k + 1) if k % d == 0) for k in range(1, 5)])
least = pack.shortest_vectors(E8)
print(len(least), {q for q, _ in least}, all(value(E8, x) == q and positive(x) for q, x in least), least == sorted(least))

# against a box: G - 1 is semidefinite, so Q(x) <= 40 gives |x_i| <= 6
good = 0
for _ in range(40):
    A = [[rng.randint(-3, 3) for _ in range(3)] for _ in range(3)]
    G = [[int(i == j) + sum(r[i] * r[j] for r in A) for j in range(3)] for i in range(3)]
    low, high = rng.randint(0, 20), rng.randint(0, 40)
    box = sorted((value(G, x), list(x)) for x in itertools.product(range(-7, 8), repeat=3))
    good += pack.short_vectors(G, high, low) == [(q, x) for q, x in box if low <= q <= high and positive(x)]
    x = pack.represent(G, high)
    good += (x is None) == all(q != high for q, _ in box) and (x is None or value(G, x) == high)
print(good)

# closest to (1/2, 1/2): the four corners; far away the same, moved
print(pack.closest_vectors([[1, 0], [0, 1]], [1, 1], 2))
far = 10 ** 30
print(pack.closest_vectors([[2, 1], [1, 3]], [6 * far + 1, -2], 6))
# numbers of any size
print(pack.short_vectors([[far, 0], [0, 2 * far + 1]], 4 * far))
print(pack.shortest_vectors([[far ** 2 + 1, far], [far, 1]]))

print(pack.shortest_vectors([]), pack.theta([], 2), pack.theta([[3]], -1), pack.represent([[3]], 5), pack.represent([[3]], 0))
raises(pack.theta, [[1, 2], [2, 1]], 5)
raises(pack.theta, [[1, 1], [1, 1]], 5)
raises(pack.short_vectors, [[1, 2], [3, 9]], 5)
raises(pack.closest_vectors, [[1]], [1], 0)
