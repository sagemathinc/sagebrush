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

# high prime powers: the powers of a few numbers, their roots checked and counted, and listed when they are few
for p in [2, 3, 5, 7, 13]:
    for e in range(4, 41 if p < 5 else 21):
        n, row = p^e, []
        for k in [3, 4, 6, 9, 10, 14, 27, 32, 50, -3, -4]:
            for t in [2, 3, 5, 6, 7, 10, 11, n - 2, 1 + p, 1 + p^(e // 2)]:
                if k < 0 and t % p == 0:
                    continue
                x = Mod(t, n)^k
                r = x.nth_root(k)
                assert r^k == x, (n, k, t, r)
                if t % p:
                    R = sorted(x.nth_root(k, all=True))
                    assert Mod(t, n) in R and all(r^k == x for r in R) and len(set(R)) == len(R), (n, k, t)
                    row.append(repr(R))
        print(p, e, zlib.crc32(" ".join(row).encode()))

# no root: an empty list, whatever the number of roots others have; an unknown algorithm is an error only where one is used
for g in [lambda: Mod(2, 1000003).nth_root(1000002, all=True), lambda: Mod(2, 998244353).nth_root(998244352, all=True),
          lambda: Mod(2, 3^40).nth_root(3^30, all=True), lambda: Mod(14, 15).nth_root(6, algorithm="bad"),
          lambda: Mod(9, 15).nth_root(-6, all=True, algorithm="bad"), lambda: Mod(4, 15).nth_root(4, algorithm="bad")]:
    print(f(g))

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
