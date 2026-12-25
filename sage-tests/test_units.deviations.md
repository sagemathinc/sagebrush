# test_units: which fundamental units are printed

A basis of the units modulo torsion is determined only up to a change of basis
of determinant +-1 (and a root of unity per unit). Sage prints PARI's choice;
Sagebrush prints the basis it proves (its regulator, enclosed by interval
arithmetic, is less than twice the certified regulator, so its index is 1),
reduced by LLL in log space, each unit replaced by its inverse when that has
smaller coordinates in the integral basis, and its sign chosen to make the
leading power-basis coefficient positive. No normalisation reproduces PARI's
choice (its signs, for one, are not fixed: Sage prints -a for x^3 - x^2 - 2x + 1),
so the test compares the groups: Sage's units have exponents of determinant
+-1 in Sagebrush's basis, and the printed rows are equal.

| field | Sage 10.10 `K.units()` | Sagebrush `K.units()` |
|---|---|---|
| x^4 - x^3 - 3x^2 + x + 1 | (a^3 - a^2 - 2*a, a, a - 1) | (a^3 - a^2 - 2*a, a, a^3 - a^2 - 3*a) |
| x^3 - 3x + 1 | (a^2 - 2, a^2 + a - 2) | (a, a^2 - 2) |
| x^4 - 10x^2 + 1 | (-1/4*a^3 + 1/4*a^2 + 9/4*a - 5/4, -1/2*a^3 + 9/2*a - 1, -a^3 + 10*a) | (1/4*a^3 - 1/4*a^2 - 9/4*a + 5/4, 1/2*a^3 - 9/2*a + 1, a) |
| x^5 - x - 1 | (-a, a^2 + 1) | (a, a^2 + 1) |
| x^6 - x - 1 | (-a^5 + 1, -a^5 + a^4 + a + 1, a^5 + a^3 - 1) | (a, a^4 - a, a^5 + a^3 - 1) |
| x^4 + x + 1 | (-a^3 - 1,) | (a,) |
| x^3 - 7x - 5 | (a^2 - a - 6, -a - 2) | (a + 1, a + 2) |
| x^4 - 2 | (a^2 - 1, a + 1) | (a^2 - 1, a + 1) |
| x^6 - 3x^3 + 3 | (-a^4 + a^3 + 2*a - 2, -a^4 + 2*a + 1) | (a - 1, a^4 - 2*a - 1) |
| x^5 - 5x^3 + 4x - 1 | (a^4 - 4*a^2 - a + 2, -a^4 + 4*a^2 + a - 1, a, a^4 - 5*a^2 + 3) | (a, a^4 - 4*a^2 - a + 1, a^4 - 4*a^2 + 1, a^4 - 5*a^2 + 3) |
| x^6 - 6x^4 + 9x^2 + x - 1 | (a, -a^3 + 3*a + 1, a^4 + a^3 - 4*a^2 - 3*a + 2, a^2 - 2) | (a, a^3 - 3*a - 1, a^2 - a - 1, a^2 - 2) |
| (x-1)(x-2)(x+1)(x+2)x(x-3) + 1 | (-a + 1, a, -a - 1, a - 2, -a^3 + 4*a) | (a, a - 1, a + 1, a - 2, a^3 - 4*a) |

(Sage column: Sage 10.9 on the same inputs; the pinned .out is Sage 10.10's. In the
sweep of 537 random fields of degree 3 to 6, Sagebrush's set equals Sage's up to
signs, inverses and order for 522.)

## Class group generators and S-unit generators

Outside the quadratic groups of order 2, 3 and 2 x 2 (which keep their prime
representatives), Sagebrush's class group generators come from the Smith form
of its own relations among the prime ideals up to Minkowski's bound (or Bach's,
under ERH, when smaller); the relations are accepted only when their
determinant equals the certified class number. Sage prints PARI's generators.
Both are bases of the same group, and `ideal_class_log` is relative to each
system's own generators, so the test prints only what does not depend on the
basis: the order of each prime's class, principality, which pairs of primes
have equal or inverse classes, `prod(g^e) == C(P)` for e = `P.ideal_class_log()`,
and `C(g.ideal()) == g` for the generators.

S-unit groups whose primes the special cases don't cover (split primes of real
quadratic fields, several primes above one p, higher degree) take, for a basis
e of the exponent vectors with prod P^e principal (the kernel of Z^S -> Cl,
from the class logs), a generator of each prod P^e. Sage's generators differ,
e.g. for x^2 - 79 and S the primes above 3:

| | S-units |
|---|---|
| Sage 10.10 | [2*a + 17, 3, -1, 9*a + 80] |
| Sagebrush | [3, -2*a + 17, -1, 9*a + 80] |

The test checks that Sage's S-units have exponents of determinant +-1 in
Sagebrush's generators and that exp(log(u)) == u.

## Generators of principal prime ideals

A principal prime ideal prints one generator when the cheap search finds one
(NumberFieldIdeal._generator: the Gauss or LLL-reduced basis, then up to 40
LLL bases under random weights in quadratic fields and 12 in degree 3 and 4,
at log scales up to log |d|, without the regulator or the class group). The
generator may differ from Sage's by a unit (for x^2 - 6 the primes above 3 and
5 print (a + 3) and (a + 1), Sage (-a + 3) and (-a - 1)), so the test compares
the ideals they generate. In real quadratic fields with large regulators some
principal primes still print two generators: of the 10,270 degree-one primes
below 60 in Q(sqrt(d)), d < 1000 squarefree, 4,581 of the 5,764 principal ones
print one generator (each checked equal to the prime in Sage).
