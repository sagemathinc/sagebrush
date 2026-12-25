# Mod(a, n).nth_root(k) through the prime powers of n: large moduli, where trying every residue does not end (Mod(5,
# 2^61 - 1).nth_root(3)), and all=True's roots in Sage's order for every a modulo small n.
import zlib

def f(g):
    try:
        return repr(g())
    except Exception as e:
        return type(e).__name__ + ": " + str(e)

p = 2^61 - 1
for n, a, k in [(p, 5, 3), (p, 8, 3), (p, 8, 5), (p, 5, 4), (p, 1, 7), (p, 0, 3), (p^2, 8, 3), (p^2, 5, 3), (p^2, p, 3), ((10^9 + 7)*(10^9 + 9), 1, 3),
                (7^30, 1, 3), (7^30, 7^3, 3), (2^70, 3^4, 4), (2^70, 3, 5), (3^50, 1, 3), (3^50, 2^5, 5), (10^30, 10^6 + 1, 7), (10^30, 10^6, 5),
                (2^100*3^40, 5^9, 9), (p, 8, -3), (p^2, 2^-4 % p^2, -4), (6*p, 3, -4), (6*p, 5, -4)]:
    x = Mod(a, n)
    R = f(lambda: sorted(x.nth_root(k, all=True)))
    # (of several roots Sage's own choice changes from run to run: this one is checked, not printed)
    one = f(lambda: x.nth_root(k)) if "," not in R else x.nth_root(k)^k == x
    print(n, a, k, one, R[:300])
for n, a, k in [(p^2, 1, 6), ((10^9 + 7)*(10^9 + 9), 8, 3), (7^30, 8, 3), (3^50, 3^6, 3), (2^70, 0, 40)]:
    x = Mod(a, n)
    r = x.nth_root(k)
    print(n, a, k, r^k == x, r.parent() is x.parent())
print(Mod(0, 10^18).nth_root(3))

# every residue: the roots are all of them, and in this order
for n in list(range(1, 65)) + [81, 100, 121, 125, 128, 144, 180, 243, 256, 343]:
    row = []
    for k in [3, 4, 5, 6, 7, 8, 9, 12, 16, 27, -3, -4, -6]:
        text = []
        for a in range(n):
            x = Mod(a, n)
            # (one root first: the first call modulo a prime can take another generator in Sage, and so another order)
            one = f(lambda: x.nth_root(k))
            R = x.nth_root(k, all=True)
            text.append(repr(R))
            assert all(r^k == x for r in R) and len(set(R)) == len(R)
            if k > 0:
                assert len(R) == sum(1 for v in range(n) if pow(v, k, n) == a) if n < 40 else True
            if R:
                assert one in map(repr, R)
            else:
                text.append(one)
        row.append(zlib.crc32(" ".join(text).encode()))
    print(n, row)
