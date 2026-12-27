# test_matrix_sr_units: recorded deviations from Sage 10.10

- `matrix([[f]])` with the constant interval `f` from 0 to 1 over `RIF[['t']]`: Sage says invertible, not singular, rank 1. The entry may be 0, so none of these is known; ours raises NotImplementedError, as it does for the bare interval.
- `O(5^3)` in `LaurentSeriesRing(Qp(5), 'u')`: Sage says that the matrix isn't invertible, as its series has the coefficient 0. Here the coefficient keeps its precision, and may be 0 or 125, a unit: NotImplementedError.
- `1 + O(q^2)*y` over `QQ[['q']]['y']`: invertible in Sage. It is a unit only if the unknown coefficient of y is 0: NotImplementedError.
- `1.00000000000000*u` in the labels is printed with a leading `0.000000000000000 + ` in Sage.
