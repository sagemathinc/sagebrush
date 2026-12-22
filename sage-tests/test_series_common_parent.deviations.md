# test_series_common_parent: recorded deviations from Sage 10.10

Every line of test_series_common_parent.out is Sage 10.10's output. The cases below are left out of the file because Sagebrush answers them differently. `test/series-deviations.test.ts` pins Sagebrush's answers.

**The square root over ZZ of a series whose constant term is a square other than 1 (Sagebrush answers, Sage refuses).** `(4 + x + O(x^4)).sqrt()` over ZZ is `2 + 1/4*x - 1/64*x^2 + 1/512*x^3 + O(x^4)` over QQ; Sage raises `ValueError: constant term 2 is not a unit`, and gives this same series when the input is over QQ. Proof: its square is `4 + x + O(x^4)` (the test checks it).

**Composition with a series over a polynomial ring outside (Sagebrush answers, Sage refuses).** For `f` over `QQ['a']` and `z` a series over `QQ`, `f(z)` is over `QQ['a']`, the ring where the two add and multiply in both systems; Sage raises a `TypeError`. Proof: `f(z)` is the finite sum of `c*z^i` over the terms `c*x^i` of `f`, and each `c*z^i` is in that ring.

**A power series over QQ plus a Laurent series over `ZZ['a']`.** Sagebrush computes over `QQ['a']`, as both systems do for two power series; Sage raises a `TypeError`.

**Composition of a series over RDF or CDF with one over another real or complex field.** Sagebrush's ring is that of the sum and product of two such series; Sage's `f(z)` is over `RR` or `CC` in some of these cases. Both have 53 bits.

**Refused, with an error (Sage has a common parent through an embedding or a larger ring).** Series over a number field with ones over `RR`, `RDF`, `CC`, `CDF`, `AA` or `QQbar`; over `AA` or `QQbar` with `RR`, `RDF`, `CC`, `CDF`; over a fraction field of polynomials with real, p-adic or number field coefficients; over a polynomial ring with coefficients modulo a composite n. Series over `Qp` or `Zp` with ones over a polynomial ring add and multiply as in Sage, but their division and `==` raise a `TypeError`. Before, many of these gave a series over the first operand's ring.
