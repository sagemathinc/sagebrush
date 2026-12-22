# Square roots modulo prime powers, p = 2 included (issue #2858). Each row prints is_square(), whether sqrt()
# squares back to a, and the sorted list sqrt(all=True) (its length and ends when long); Sage 10.10 prints the
# same lines for this file. sqrt()'s own value is printed below only where Sage's choice is known: modulo an
# odd prime power, and modulo any n < 12167 (the least root); elsewhere it differs (design/sage-deviations.md).
def row(a, n):
    x = Mod(a, n)
    s = x.is_square()
    out = "Mod(%s, %s): %s" % (a, n, s)
    if s:
        r = x.sqrt()
        out += " sq=%s" % (r * r == x)
        if n < 10**7:
            L = [ZZ(t) for t in x.sqrt(all=True)]
            out += " all=%s" % (L if len(L) <= 8 else "%d %s..%s" % (len(L), L[:3], L[-3:]))
    print(out)
for a, n in [(9, 3**7), (4, 2**25), (4, 15), (17, 2**30), (0, 2**40), (18, 3**7), (63, 3**9), (63, 3**8),
             (1, 8), (68, 2**20), (25, 5**3 * 2**10), (3**4 * 7, 3**10 * 11**3), (2, 7**5), (7, 3**9),
             (50, 5**6), (12, 2**10), (16, 2**10), (3, 2**10), (5, 2**10), (2**8 * 17, 2**21), (0, 3**7),
             (18, 7**4 * 9), (63, 3**9 * 5), (63, 2 * 3**9), (9, 2**64 + 2), (4, 10**30), (1, 2**200), (2**100, 2**201)]:
    row(a, n)
for a, n in [(63, 3**9), (7, 3**9), (9, 3**7), (1053, 3**7), (2268, 3**8), (2, 7**5), (19, 5**6), (11, 5**3),
             (65255706, 3**17), (3855373337214, 3**27), (9697734, 3**15), (1941860823478336271, 7**22),
             (68337104550196859884, 13**18), (33430065174761393348645903, 13**23), (68, 2**13), (63, 2 * 3**7),
             (4, 15), (0, 5**9)]:
    print("Mod(%s, %s).sqrt() = %s" % (a, n, Mod(a, n).sqrt()))
# Independent checks: for every n < 160 and every a, the roots listed are exactly those found by trying all
# residues; and for random squares x^2 modulo prime powers (unit and non-unit x, p = 2 included),
# is_square() holds and sqrt() squares back.
bad = 0
for n in range(1, 160):
    R = Integers(n)
    roots = {}
    for t in range(n):
        roots.setdefault(t * t % n, []).append(t)
    for a in range(n):
        L = sorted(ZZ(t) for t in R(a).sqrt(all=True)) if R(a).is_square() else []
        if L != roots.get(a, []):
            bad += 1
print("exhaustive n < 160: %d mismatches" % bad)
import random
random.seed(int(2858))
bad = 0
for _ in range(400):
    p = random.choice([2, 3, 5, 7, 1009, 65537])
    n = p**random.randint(1, 40) * random.choice([1, 3, 11, 13])
    x = random.randrange(n) * random.choice([1, p, p**2, p**5]) % n
    y = Mod(x, n)**2
    if not y.is_square() or y.sqrt()**2 != y:
        bad += 1
print("random squares: %d failures" % bad)
