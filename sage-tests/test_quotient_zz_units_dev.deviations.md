# test_quotient_zz_units_dev: recorded deviations from Sage 10.10
Each row tests that `a/b*b == a` in a quotient of ZZ[x, y]. Sage 10.10 prints False in all three, though the two sides differ by an element of the ideal: it compares remainders that aren't unique over ZZ. Here every residue class has one remainder, so equal elements are equal.
- (-6*x*y): Sage's `a*b/b*b` is -3*x^2*y + 3*x^2 + 3*x*y - 3*x, and a*b is 3*x^2*y + 3*x^2 + 3*x*y - 3*x. The difference is 6*x^2*y, x times the generator.
- (-2*x - 3*x*y, -6 - 4*x*y): `a*b/b*b == a*b` likewise.
- (2*x, 4*y): Sage's a/b is -xbar + ybar, ours xbar + ybar. They are the same element, as 2*x is in the ideal, and (x + y)*(3 - 2*x) - (-5*y - x) = 4*x + 8*y - 2*x^2 - 2*x*y is in it too.
