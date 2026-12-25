# Deviations of test_symbolic_decimals_better.sage

Sage 10.10 eliminates in rounded arithmetic, so a pivot that is zero can come out as noise:

- `B = matrix(SR, [[0.1, 0.3], [0.2, 0.6]])`: the second row is twice the first, also as binary numbers. Sage gives
  rank 2, an empty right kernel but a left kernel of dimension 1, and an inverse with entries near $10^{16}$. Here the
  rank is 1, both kernels have dimension 1 and `B.inverse()` is a ZeroDivisionError.
- `A = matrix(SR, [[0.1, 0.3], [0.3, 0.9]])` is nonsingular as binary numbers, in Sage too. The entries of Sage's inverse
  have no correct digit (8.106e16 for 6.485e16); here they are the exact inverse's, rounded.

The decimals are read exactly (`RR(0.1).exact_rational()`), the elimination is over QQ, and the results are rounded to the
precision of the least precise decimal they depend on. Checked against the same matrices over QQ in the test itself.
