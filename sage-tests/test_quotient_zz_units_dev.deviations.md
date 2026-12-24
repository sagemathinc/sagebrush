# test_quotient_zz_units_dev: recorded deviations from Sage 10.10
The first three rows test that `a/b*b == a` in a quotient of ZZ[x, y]. Sage 10.10 prints False in all of them, though the two sides differ by an element of the ideal: it compares remainders that aren't unique over ZZ. Here every residue class has one remainder, so equal elements are equal.
- (-6*x*y): Sage's `a*b/b*b` is -3*x^2*y + 3*x^2 + 3*x*y - 3*x, and a*b is 3*x^2*y + 3*x^2 + 3*x*y - 3*x. The difference is 6*x^2*y, x times the generator.
- (-2*x - 3*x*y, -6 - 4*x*y): `a*b/b*b == a*b` likewise.
- (2*x, 4*y): Sage's a/b is -xbar + ybar, ours xbar + ybar. They are the same element, as 2*x is in the ideal, and (x + y)*(3 - 2*x) - (-5*y - x) = 4*x + 8*y - 2*x^2 - 2*x*y is in it too.
- Local term orders, modulo (x^2, y^2): Sage's `~(1 + a)` is 1 and `a/(1 + b)` is xbar, right only up to a unit factor. 1*(1 + a) is 1 + a, and that is not 1: x is not in the ideal, not in the localization either. (1 - x)*(1 + x) = 1 - x^2 is 1 there, so the inverse is 1 - xbar.
- Modulo (2*x): 1 + a is a unit (`is_unit()` is True in both), as the constant term of 1 + x is 1. Its inverse is 1/(1 + x). That is no polynomial modulo 2*x: over GF(2), (1 + x)*c = 1 has none. Sage gives 1; here it is a NotImplementedError.
- Local term order, modulo (x^2*(1 + x)): that is the ideal (x^2) of the localization. Sage's `~Q(1 + x)` is 1, which holds only up to a unit factor again. Here it is 1 - xbar, and (1 - x)*(1 + x) = 1 - x^2.
