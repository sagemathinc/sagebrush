# test_vector_ring_meets: deviations from Sage 10.10

The values are equal unless noted.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `vector(GF(5), [1, 2]).outer_product(vector(GF(5)['t'], [t, 4]))` | base ring `GF(5)['t']` | the same entries; the matrix reports the Symbolic Ring, as every matrix of polynomials does here |
| `matrix(GF(5), ...).solve_right(vector(GF(5)['t'], [1, 2]))` | over the fraction field of `GF(5)['t']` | constant right-hand sides are solved over GF(5) |
| `vector(GF(5)['t'], [1, 2])/2` | `TypeError` | `(3, 1)`: 2 is a unit of GF(5) (`2*(3, 1) == (1, 2)`) |
| `vector(K, [a, 1]).pairwise_product(vector(Frac(QQ['t']), [1/t, 2]))` | `TypeError` | `(a/t, 2)` over Frac(K['t']), where `a*(1/t)` is too |
| `vector(RR, ...) + vector(RIF, ...)` | `TypeError` | over RIF, where Sage has `vector(RR, ...)*RIF(1)` |
| `vector(QQ['t'], ...)` with `vector(RIF, ...)` | over `RIF['t']` | `RIF['t']` isn't available: an interval of one rational number is taken as that number, any other is a `TypeError` |
