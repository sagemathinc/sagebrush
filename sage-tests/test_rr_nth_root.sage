# RR's nth_root correctly rounded, as MPFR's root, and RealField(p)'s edge cases (n <= 0, even roots of negatives, +-0, +-inf, NaN).

# exact roots exact, others correctly rounded (were abs(x)^(1/n) on doubles)
print(RR(125/2^30).nth_root(3).exact_rational(), RR(125/2^30).nth_root(5).exact_rational(), RR(125/2^30).nth_root(10).exact_rational())
print(RR(-7346640384).nth_root(5).exact_rational(), RR(7^10).nth_root(3).exact_rational(), RR(32).nth_root(3).exact_rational())
print(RR(8).nth_root(3), RR(-8).nth_root(3), RR(2).nth_root(1), RR(1e-320).nth_root(3), RR(1e308).nth_root(2))

# past the doubles
print(RR(2^2000).nth_root(2), RR(-2^2001).nth_root(3))

# signed zeros, infinities, NaN
print(RR(0).nth_root(3), RR('-0').nth_root(3), RR('-0').nth_root(2), RR('inf').nth_root(3), RR('-inf').nth_root(3), RR('nan').nth_root(3))
R = RealField(60)
print(R('-0').nth_root(2), R('-inf').nth_root(3), R('inf').nth_root(4), R('nan').nth_root(2))

# errors
for x, n in ((RR(-8), 2), (RR('-inf'), 2), (RR(-2^2000), 2), (RR(8), 0), (RR(8), -3), (R(-8), 2), (R('-inf'), 2), (R(8), 0)):
    try:
        print(x.nth_root(n))
    except ValueError as e:
        print("ValueError:", e)
