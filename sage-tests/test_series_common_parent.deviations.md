# test_series_common_parent: recorded deviations from Sage 10.10

Every line of test_series_common_parent.out is Sage 10.10's output, and so is every line of test_series_common_parent2.out apart from the rows that test_series_common_parent2.deviations.md names. The cases below are left out of the files because Sagebrush answers them differently. `test/series-deviations.test.ts` pins Sagebrush's answers.

**The square root over ZZ of a series whose constant term is a square other than 1 (Sagebrush answers, Sage refuses).** `(4 + x + O(x^4)).sqrt()` over ZZ is `2 + 1/4*x - 1/64*x^2 + 1/512*x^3 + O(x^4)` over QQ; Sage raises `ValueError: constant term 2 is not a unit`, and gives this same series when the input is over QQ. Proof: its square is `4 + x + O(x^4)` (the test checks it).

**Composition with a series over a polynomial ring outside (Sagebrush answers, Sage refuses).** For `f` over `QQ['a']` and `z` a series over `QQ`, `f(z)` is over `QQ['a']`, the ring where the two add and multiply in both systems; Sage raises a `TypeError`. Proof: `f(z)` is the finite sum of `c*z^i` over the terms `c*x^i` of `f`, and each `c*z^i` is in that ring.

**The composition of a constant with a precision (Sagebrush's is in the argument's variable, Sage's in the outer series').** `(2 + O(x^3))(y)` for `y` over RR is `2.00000000000000 + O(y^3)` over RR; Sage returns `2 + O(x^3)` over QQ, a series in `x`. (An outer Laurent series is a `TypeError` in Sage.) Reason: `f -> f(y)` is a ring homomorphism into the series in `y`, and Sage's own `(2 + x + O(x^3))(y)` is `2 + y + O(y^3)` there; subtracting `y` from that gives our value, and Sage's `2 + O(x^3)` cannot be added to a series in `y`.

**The precision of a square root over Qp(2) and Zp(2).** `(1 + x + O(x^4)).sqrt()[0]` over `Zp(2, 6)` is `1 + O(2^5)`; Sage gives `1 + O(2^3)`. Proof: the constant term is `1 + O(2^6)`, and `(1 + 2^5 t)^2 = 1 + 2^6 (t + 2^4 t^2)`, so by Hensel's lemma the root that is 1 modulo 4 of every number in `1 + O(2^6)` is in `1 + O(2^5)`. The other coefficients follow by `b_n = (a_n - ...)/(2 b_0)` in p-adic arithmetic, and the test checks that the square agrees with the series. This is master's answer over `Qp(2)`.

**`x*(2/p)` for `p` in QQ['x'].** Sagebrush gives `2` (a Laurent series); Sage raises a `TypeError` for some of the base rings (ZZ['a'], QQ['a'], Zp(5)). Proof: `2/x` is the Laurent series `2*x^-1`.

**Composition of a series over RDF or CDF with one over another real or complex field.** Sagebrush's ring is that of the sum and product of two such series; Sage's `f(z)` is over `RR` or `CC` in some of these cases. Both have 53 bits.

**Refused, with an error (Sage has a common parent).** Number field elements that are not rational, in RR, RDF, CC, CDF, AA and QQbar, and in a number field other than a cyclotomic or quadratic one that contains theirs (rational coefficients do move to the common ring). Polynomials over a number field, AA or QQbar beside real or complex coefficients. A fraction field of polynomials with real, p-adic or number field coefficients; `QQ(a)['b']`. A series over a polynomial ring with coefficients modulo a composite n. A power series times or plus a polynomial in its variable and others (`x*y` for the `y` of `QQ['x,y']` is in `QQ[[x]]['y']` in Sage); `==` with such a polynomial does compare. A series over QQ times an element of GF(p) (an action in Sage, which refuses the sum). Series over `Qp` or `Zp` with ones over a polynomial ring add and multiply as in Sage, but their division raises a `TypeError`. An equality that needs a refused value raises the same error, unless the two sides have different zero coefficients (False).

**`Zmod(1)`.** For a series over AA times an element of `Zmod(6)` Sage returns a series over the zero ring; Sagebrush raises a `TypeError`.

**Precision of a composition when a coefficient vanishes in the common ring (Sage claims a digit too many).** `f = 5 + 6*x + 3*x^2 + x^3 + x^4 + O(x^6)` over ZZ at `y + y^4 + O(y^9)` over GF(2) is `1 + y^2 + y^3 + y^4 + O(y^6)`; Sage prints `... + y^6 + O(y^7)`. Proof: `f` and `f + x^6` both fit the given `f`, and their values have the `y^6` coefficients 1 and 0. The rule for the precision is Sage's otherwise, with the first exponent whose coefficient is not 0 in the common ring (test_series_common_parent3).

**Irrational scalars of a number field over `Frac(QQ['a'])` (Sagebrush answers, Sage refuses).** `s*x` for `s = sqrt(2)` is over the fraction field of `K['a']`; Sage raises a `TypeError`, and puts `x + p`, `p` the generator of `K['x']`, over `Frac(QQ['a'])`.
