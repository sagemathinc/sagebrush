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
