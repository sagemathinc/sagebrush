# test_matrix_sr_units: recorded deviations from Sage 10.10

- `matrix([[f]])` with the constant interval `f` from 0 to 1 over `RIF[['t']]`: Sage says invertible, not singular, rank 1. The entry may be 0, so none of these is known; ours raises NotImplementedError, as it does for the bare interval.
- `O(5^3)` in `LaurentSeriesRing(Qp(5), 'u')`: Sage says that the matrix isn't invertible, as its series has the coefficient 0. Here the coefficient keeps its precision, and may be 0 or 125, a unit: NotImplementedError.
- `1 + O(q^2)*y` over `QQ[['q']]['y']`: invertible in Sage. It is a unit only if the unknown coefficient of y is 0: NotImplementedError.
- `1.00000000000000*u` in the labels is printed with a leading `0.000000000000000 + ` in Sage.
- Over `SR[['q']]`, `N` the inverse of `[[1 + a*q + O(q^3), 1], [0, 1]]`: entries that are exactly 1 in Sage are `1 + O(q^3)` here, in `N^-1`, `N^2`, `N*v` and `N.solve_right(v)`. The inverse is the adjugate over the determinant, whose precision every entry gets.
- `matrix([[u, a*u], [u, a*u]]).is_singular()` over Laurent series over SR is True here; Sage raises NotImplementedError, as for the other series rings.
- `vector(ZZ[['q']], [2 + q, 0])*(1 + Q)` with `Q` in `SR[['q']]`: a vector over `SR[['q']]` here, as the sum with such a vector is in both; Sage has a TypeError for the product.
- `matrix([[2 + q, RR(1)], [0, RR(1)]])` with `q` in `ZZ[['q']]` is refused here (NotImplementedError); Sage has it over `RR[['q']]`.
