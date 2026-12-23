# test_nf_mpoly_refused: recorded deviations from Sage 10.10

For a rational element of a number field K beside a polynomial in QQ[u, v] or ZZ[p, q], the result is over K, and these lines agree with Sage: `factor(u^2 + K(-2))` is `(u + (-a)) * (u + a)` for K = QuadraticField(2, 'a'). (`is_irreducible` is not a method of these polynomials in Sage.)

Beside a power or Laurent series over QQ the result is over K in Sage too. Sagebrush does not make those over K yet and refuses them with a TypeError; over QQ the value would be equal, but its factorisation could be a different one. The last line agrees with Sage: rational functions stay over QQ.
