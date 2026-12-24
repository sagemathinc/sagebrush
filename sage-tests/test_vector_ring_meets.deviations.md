# test_vector_ring_meets: deviations from Sage 10.10

The values are equal unless noted.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `vector(GF(5), [1, 2]).outer_product(vector(GF(5)['t'], [t, 4]))` | base ring `GF(5)['t']` | the same entries; the matrix reports the Symbolic Ring, as every matrix of polynomials does here |
| `matrix(GF(5), ...).solve_right(vector(GF(5)['t'], [1, 2]))` | over the fraction field of `GF(5)['t']` | constant right-hand sides are solved over GF(5) |
| `vector(K, [a, 1]).pairwise_product(vector(Frac(QQ['t']), [1/t, 2]))` | `TypeError` | `(a/t, 2)` over Frac(K['t']), where `a*(1/t)` is too |
| `vector(QQ['t'], ...)` with `vector(RIF, ...)` | over `RIF['t']` | `RIF['t']` isn't available: an interval of one rational number is taken as that number, any other is a `TypeError` |
| `vector(GF(5)['t'], [t, 2*t])/vector(GF(5), [1, 2])`, `vector([x, 2*x])/vector([1, 2])` | `TypeError` | the quotient, `t` and `x`; a number is in the divisor's field as in Sage |
| `vector(GF(25, 'c'), [1, 2])/ZZ['u,v'](1)` | `TypeError`, though it divides by `u` | the vector |
| `vector(SR['s'], ...)` with `vector(RR['t'], [t, 1])` | `t` | `1.00000000000000*t`, as `SR(RR['t'].gen())` prints here |
| `vector(QQ['t'], [t, 2]).row()` (and `column()`) | base ring `QQ['t']` | the same entries; the matrix reports the Symbolic Ring, as every matrix of polynomials does here |
| `vector(QQ['u,v'], [u, 2])(t=3)`, a variable the ring doesn't have | `KeyError` | the vector unchanged, as for one variable |
| `s < 2*s` for polynomials over SR | the relation `1 < 2` | its truth, `True`; `max` and `sorted` are the same |
| `vector(SR, [SR['s'].gen(), 1])` | `TypeError` | `(s, 1)`, with the variable `s` |
| `vector(QQ['u,v'], [t, 1])` | `(0, 1)` | `TypeError`: `t` isn't 0 |
| `vector(ZZ['t'], [z, 1])`, `z` the variable of `QQ['t']['z']` | `(t, 1)` | `TypeError`: `z` isn't `t` |
