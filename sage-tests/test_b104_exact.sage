# Where Sagebrush is exact and Sage 10.10 is not (test_b104_exact.deviations.md). Each row checks itself, against
# integer arithmetic or a definition, and prints the results of the checks.

# The double nearest v = s*(1 + m/2^53 + t*(sqrt(2) - q)), q the truncation of sqrt(2) to k decimals, m odd: v is off
# a midpoint of two doubles by t*(sqrt(2) - q), whose sign is t as q^2 < 2 (checked in integers), so v rounds to the
# neighbour on that side, however large k is.
def near_midpoint(k):
    N = isqrt(2*10^(2*k))
    q = N/10^k
    ok = N^2 < 2*10^(2*k) < (N+1)^2
    d = AA(2).sqrt() - q
    for s in (1, -1):
        for m in (1, 3, 5):
            for t in (1, -1):
                v = AA(s*(1 + m*2^-53 + t*d))
                want = s*(1 + (m + t)*2^-53)
                ok = ok and float(v).hex() == float(want).hex() and RR(v).exact_rational() == want
                ok = ok and RDF(v) == want and (k != 34 or complex(QQbar(v) + I).real == float(want))
                for R, w in (("RNDU", max), ("RNDD", min)):
                    ends = [s*(1 + (m - 1)*2^-53), s*(1 + (m + 1)*2^-53)]
                    ok = ok and RealField(53, rnd=R)(v).exact_rational() == w(ends)
    return ok
print(1, [near_midpoint(k) for k in (20, 34, 60, 200, 1000)])

# the witness of #3109: q is below sqrt(2), so 1 + 2^-53 + q - sqrt(2) is below the midpoint; q + 10^-34 is above
q = isqrt(2*10^68)/10^34
print(2, [float(AA(1 + 2^-53) + AA(a) - AA(2).sqrt()).hex() for a in (q, q + 10^-34)], q^2 < 2 < (q + 10^-34)^2)

# exactly a midpoint, reached through an irrational: the tie goes to the even neighbour (and the loop ends)
r = AA(2).sqrt()
print(3, [float((r + 1 + m*2^-53) - r) == 1 + e*2^-53 for m, e in ((1, 0), (3, 4), (5, 4), (7, 8))])
print(4, float((r + 2^-1075) - r) == 0, float((r - q)*2^-1075 + 2^-1075).hex(), float(-r*2^1023), float(AA(2)^1024 - 2^970).hex())

# a positive number is not 0, and x < y decides like the exact difference
print(5, RR(r - isqrt(2*10^38)/10^19), RR(r - isqrt(2*10^38)/10^19) > 0)

# the same with other irrationals
c = AA(2).nth_root(3)
n = ZZ(2*10^300).nth_root(3, truncate_mode=1)[0]
print(6, n^3 < 2*10^300, float(1 + 2^-53 + c - n/10^100).hex(), float(1 + 2^-53 - c + n/10^100).hex())

# == compares exact values, so it is an equivalence relation that hash follows
a = [AA(1/3), RR(1/3), RDF(1/3), RealField(3)(3/8)]
print(7, [AA(x.exact_rational()) == x for x in a[1:2]], [a[0] == x for x in a[1:]], AA(2).sqrt() == RR(2).sqrt(), AA(1/2) == RR(1/2))
print(8, AA(2^-1075) == RDF(0), RDF(0) == AA(2^-1075), QQbar(2^1024) == CDF(RDF("inf"), 0), len({QQbar(I), CC(0,1), CDF(0,1), complex(0,1), ComplexField(100)(0,1)}))

# the roots of a real polynomial, by real part and then imaginary part, however close the real parts are
x = QQ["x"].gen()
for e in (40, 53, 60, 120, 500):
    f = ((x-1)^2+1)*((x-1-2^-e)^2+1)
    print(9, e, [(s.real() > 1, s.imag() > 0) for s, m in f.roots(QQbar)])
f = ((x-1)^2+1)*((x-1)^2+4)*(x^2+2)*(x^2+3)
print(9, [(s.real(), s.imag()^2, s.imag() > 0) for s, m in f.roots(QQbar)] == [(0,3,False), (0,2,False), (0,2,True), (0,3,True), (1,4,False), (1,1,False), (1,1,True), (1,4,True)])

# within max_error of the number, and of the least denominator that is
def check(v, e):
    r = v.nearby_rational(max_error=e)
    b = v.exact_rational()
    d = r.denominator()
    return abs(r - b) <= e and all(abs(round(b*k)/k - b) > e for k in range(1, d))
print(10, RealField(3)(5/8).nearby_rational(max_error=1/13), all(check(RealField(p)(v), e) for p in (2, 3, 5, 10, 53) for v in (5/8, 3/8, -5/8, 1/3, 7, 22/7) for e in (1/13, 1/7, 1/100, 1/2)))

# polynomial_root returns a root or refuses
def pr(f, a, b, m):
    try:
        return AA.polynomial_root(f, RIF(a, b), multiplicity=m)
    except ValueError as err:
        return "ValueError"
print(11, pr((x-1)^2*(x-2), 3/2, 3, 2), pr((x-1)^2*(x-2)^2, 0, 3, 2), pr((x-1)^2*(x-2), 0, 3, 1), pr((x-1)^2*(x-2)^2, 0, 3/2, 2))
print(12, continued_fraction(([1],[2])) == continued_fraction(sqrt(2)), continued_fraction(([1],[2])) == continued_fraction(AA(2).sqrt()))
def power(z, e):
    try:
        return z^e
    except ZeroDivisionError:
        return "ZeroDivisionError"
print(13, power(AA(0), -1/3), power(QQbar(0), -1/2), power(AA(0), 1/3))
