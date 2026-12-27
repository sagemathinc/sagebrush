# test_numeric_lu_solve: recorded deviations from Sage 10.10

test_numeric_lu_solve.out is Sage 10.10's output, except for the lines named in the last two points. The file leaves out four behaviours where Sagebrush deliberately differs:

- **Directed rounding with a negative right-hand side.** Over `RealField(p, rnd='RNDU')`, Sage solves `a x = b` as `b` times its upward-rounded reciprocal of `a`, so its answer lies above `b/a` when `b > 0` and below it when `b < 0`, whatever the sign of `a` (`3 x = -1` and `-3 x = -1` both land below the exact quotient). Sagebrush computes the solution in the multiprecision core and rounds it once, upward, so the answer always lies above `b/a`. This is the rule test/sage-mpmat.test.ts already pins for p > 53. The two agree when `b > 0`, and the file checks those cases. Systems whose exact solution fits in the field can also differ in the last unit, for the same reason.
- **The left eigenmatrix's D.** Sage returns a sparse matrix over CDF, even for real eigenvalues. Sagebrush returns a dense one over P's field, as its `eigenmatrix_right` already does. Sagebrush has no sparse numerical matrices.
- **The LU of a tall RDF or CDF matrix, or of one with subnormal pivots.** In Sage, the columns of L past min(m, n) hold memory that was never set. With a subnormal pivot, Sage's L is left unscaled, so `P*L*U` does not reproduce A. Sagebrush fills those columns of L from the identity and scales by the pivot.
- **No right-hand sides for a non-square RDF or CDF matrix.** Sage raises LAPACK's `ValueError: illegal value in 4-th argument`. Sagebrush returns the ncols x 0 solution, as Sage does over RR and RealField(p).

Two differences are in the file. Sagebrush computes `det`, `inverse` and `solve_right` over RealField(p) and ComplexField(p) for the numbers as stored, exactly, and rounds the result once:

- **A matrix that is singular as stored** has determinant 0, without a sign, and its inverse is `ZeroDivisionError: input matrix must be nonsingular`. Sage's elimination leaves rounding noise for some of them: `inverse RU 0`, `RU 1`, `RU 2`, `R64 1`, `RZ64 0` to `RZ64 2`, `det RU 6`, `det R64 6`, `det RZ64 6`, `range det 16` ($-1.3\cdot 10^{33}$), `range det 24`, `all-41 RU 7` (8.0). Its zeros have a minus sign in the other `det` lines that differ, and in `range det 13`.
- **A solution that the field contains** is exact: `tall2` over `RU64`, `RU` and `RD80` is 1, where Sage's is one unit off in the last place.
