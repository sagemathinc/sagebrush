# itertools under a 128 MiB heap (itertools-fidelity.test.ts): product makes one result at a time, so its first
# comes at once from a result space of 2**20 or 2048**2 tuples; tee makes a wide fan-out of a small source
from itertools import tee, product

print(len(next(product(range(2), repeat=20))))
p = product(range(2048), repeat=2)
print(next(p), next(p))
t = tee(range(6), 300000)
print(len(t), next(t[0]), next(t[-1]), list(t[1]))
