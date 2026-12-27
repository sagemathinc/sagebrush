# Hashes above 2**53 that follow each other: distinct keys are told apart by their 64-bit hash, so __eq__ is never called.
count = 0


class Key:
    def __init__(self, h, i):
        self.h = h
        self.i = i

    def __hash__(self):
        return self.h

    def __eq__(self, other):
        global count
        count += 1
        return self.i == other.i


for base in (1 << 53, 1 << 60, -(1 << 60), (1 << 61) - 2000, (1 << 63) - 2000):
    keys = [Key(base + i, i) for i in range(1500)]
    count = 0
    table = {k: k.i for k in keys}
    members = set(keys)
    print(base, len(table), len(members), all(table[k] == k.i and k in members for k in keys), count)
    count = 0
    print(Key(base + 7, 7) in members, Key(base + 7, -1) in members, table.get(Key(base + 1499, 1499)), count)

big = [(1 << 60) + 256 * i for i in range(1000)]
print(len(set(big) | set(float(b) for b in big)), {b: i for i, b in enumerate(big)}[float(big[999])])
print(len({(b,) for b in big} | {(float(b),) for b in big}), {(1 << 70): "x"}[2.0 ** 70])
