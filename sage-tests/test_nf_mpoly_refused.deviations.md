# test_nf_mpoly_refused: recorded deviations from Sage 10.10

A rational element of a number field K beside a polynomial in QQ[u, v] or ZZ[p, q] gives a polynomial over K, as in Sage: `factor(u^2 + K(-2))` is `(u + (-a)) * (u + a)` for K = QuadraticField(2, 'a').

- **Series.** Sage has every sum, product and quotient of K(2) with a power or Laurent series over QQ, over K. Sagebrush does not make these results over K yet and refuses them with a TypeError. A result over QQ would be equal in value, but in another ring.
- **`is_irreducible`** is not a method of these polynomials in Sage. Over QuadraticField(2) the polynomial u^2 - 2 = (u - a)*(u + a) is reducible; over Q(zeta3) and Q(2^(1/3)), which do not hold a square root of 2, it is irreducible.
- **Fractions of several variables** (the last three lines). `K(2) + u/v` and `u^2/v^2 + K(-2)` are over K, where the numerator u^2 - 2*v^2 factors. Sage has no common parent for Frac(QQ[u, v]) and K: it converts the rational K(-2) to QQ, so the ring of the result there depends on the value of the number, and refuses `u/v + a`, which is (u + a*v)/v here. Both fields embed in Frac(K[u, v]), so every one of these sums has its value there. `K(2) + 1/x`, in one variable, is over QQ as in Sage.
