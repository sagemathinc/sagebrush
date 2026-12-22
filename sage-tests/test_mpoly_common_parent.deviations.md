# test_mpoly_common_parent: recorded deviations from Sage 10.10

Every line of test_mpoly_common_parent.out is Sage 10.10's output. The cases below are left out of the file because Sagebrush answers them differently. `test/mpoly-deviations.test.ts` pins Sagebrush's answers.

**Divisibility over Z/n when a leading coefficient is a zero divisor (Sage's answer is wrong).** `f.divides(g)` in Sage 10.10 is `False` for these pairs, and in Sagebrush it is `True`:

| Ring | f | g | Proof that f divides g |
|---|---|---|---|
| `Zmod(4)['x,y']` | `2*x + 1` | `1` | `(2*x + 1)^2 = 4*x^2 + 4*x + 1 = 1`, so f is a unit |
| `Zmod(4)['x,y']` | `2*x + 1` | `2*x` | f is a unit |
| `Zmod(36)['x,y']` | `2*x + 3*y` | `(2*x + 3*y)*(5*x - 6*y + 1)` | g is written as a multiple of f |
| `Zmod(36)['x,y']` | `4*x + 6*y` | `(4*x + 6*y)*(x - y + 3)` | g is written as a multiple of f |

Sagebrush decides it modulo each prime power p^k of n. There f = p^j f1 with f1 nonzero modulo p. If p^j does not divide g, f does not either. Otherwise f1 is no zero divisor modulo p, so the p-adic digits of the quotient of g/p^j by f1 are unique, and each is found by an exact division over GF(p).

**Number field polynomials with RR, CC, AA or QQbar (refused).** `QuadraticField(2,'s')['x,z']` with `RR['x,z']`, `AA['x,z']` or an element of `RR` or `AA` has a common parent in Sage, through the field's embedding: `N.0 + RR(2)` is over `RR`. Sagebrush raises a `TypeError`, because number field elements do not convert to those fields yet. (It gave a polynomial over the number field before.) `==` works when the number field's coefficients are rational, and is a `NotImplementedError` when one is irrational.

**Remainders in the tails of a Groebner basis over ZZ.** Sagebrush reduces every tail coefficient into `(-c/2, c/2]`, `c` the leading coefficient that divides the monomial, so the basis is unique and equal ideals have equal bases. Sage leaves some unreduced: `ZZ['x,y'].ideal(x+2, x+5)` has the basis `[x + 2, 3]` in Sage and `[x - 1, 3]` in Sagebrush, and `(x + 2) - (x - 1) = 3`. The leading terms agree.

**Dimension, elimination, radical and the like for an ideal over ZZ (refused).** They raise a `NotImplementedError`, as before.

**A truncated Groebner basis (refused).** `groebner_basis(deg_bound=...)` and `mult_bound=...` raise a `NotImplementedError`. (They were ignored.)

**Division by a unit scalar over Z/n, n composite.** `x/Mod(3, 14)` over `Zmod(14)['x,z']` is `5*x` in Sagebrush (`3*5 = 15 = 1`); Sage raises `TypeError: self must be an integral domain`.

**Variables in another order over RR (Sage's answer is wrong).** For `x` in `RR['x,z']` and `z` in `ZZ['z,x']`, Sage's `x + 2*z` is `3.00000000000000*x`, and `x == z` is `True`: it matches the variables by position. Over QQ it matches them by name (`x + 2*z`), as Sagebrush does over every ring.

**Permuted variables over different coefficient rings.** `QQ['a,b']` with `ZZ['b,a,c']` is a `TypeError` in Sage, and Sagebrush computes in `QQ['b,a,c']`. Sage does the same when the larger ring also has the larger coefficients.
