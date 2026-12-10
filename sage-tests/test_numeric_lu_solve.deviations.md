# test_numeric_lu_solve: recorded deviations from Sage 10.10

Every line of test_numeric_lu_solve.out is Sage 10.10's output. The file leaves out four behaviours where Sagebrush deliberately differs:

- **Directed rounding of a negative quotient.** Over `RealField(p, rnd='RNDU')`, Sage solves `3 x = -1` as `-1` times its upward-rounded `1/3`, so the answer lies below `-1/3`. Sagebrush computes the solution in the multiprecision core and rounds it once, upward, so the answer lies above `-1/3`. This is the rule test/sage-mpmat.test.ts already pins for p > 53. Positive quotients agree with Sage, and the file checks them. Systems whose exact solution fits in the field can also differ in the last unit, for the same reason.
- **The left eigenmatrix's D.** Sage returns a sparse matrix over CDF, even for real eigenvalues. Sagebrush returns a dense one over P's field, as its `eigenmatrix_right` already does. Sagebrush has no sparse numerical matrices.
- **The LU of a tall RDF or CDF matrix, or of one with subnormal pivots.** In Sage, the columns of L past min(m, n) hold memory that was never set. With a subnormal pivot, Sage's L is left unscaled, so `P*L*U` does not reproduce A. Sagebrush fills those columns of L from the identity and scales by the pivot.
- **No right-hand sides for a non-square RDF or CDF matrix.** Sage raises LAPACK's `ValueError: illegal value in 4-th argument`. Sagebrush returns the ncols x 0 solution, as Sage does over RR and RealField(p).
