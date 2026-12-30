# Classical modular polynomials (engine/algo-numbers-modpoly): the textbooks' level 2, curves with complex multiplication, whose j is a
# rational number, and the bits of the largest coefficients in Table 1 of Broeker and Sutherland (arXiv 0909.3442).
from _packs.numbers_modpoly import coefficients


def value(phi, x, y):
    return sum(c * (x**a * y**b + (x**b * y**a if a != b else 0)) for (a, b), c in phi.items())


print(coefficients(2))
P = {l: coefficients(l) for l in (2, 3, 5, 7, 11, 13, 17, 19, 23)}
print([max(abs(c).bit_length() for c in phi.values()) for phi in P.values()])
# Phi_l(j, j) = 0 just when 4 l = x^2 + |D| y^2
J = {3: 0, 4: 1728, 7: -3375, 8: 8000, 11: -32768, 19: -884736, 43: -884736000, 67: -147197952000, 163: -262537412640768000}
for l, phi in P.items():
    print(l, [d for d, j in J.items() if value(phi, j, j) == 0])
print(value(P[2], 1728, 287496), value(P[3], 0, -12288000), value(P[2], -3375, 16581375), value(P[2], 0, 54000))
# level 61: 3213 bits in Table 1; 4 * 61 = 12^2 + 4 * 5^2, so the curve with j = 1728 has an endomorphism of norm 61
phi = coefficients(61)
print(phi[62, 0], phi[61, 61], max(abs(c).bit_length() for c in phi.values()), value(phi, 1728, 1728), value(phi, 0, 0) == 0)
for l in (1, 0, -3, 4, 91, 2.0, 10**9 + 7, 1009 * 1013, 10**400, 2**1279 - 1):
    try:
        print(len(coefficients(l)))
    except Exception as e:
        print(type(e).__name__) if isinstance(e, MemoryError) else print(type(e).__name__, e)
