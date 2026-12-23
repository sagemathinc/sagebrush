# test_nf_solve_meet: recorded deviations from Sage 10.10

Every line of the `.out` file is Sage 10.10's output. The rows below differ, so they are not in it.

`M.solve_right(b)` and `M.solve_left(b)` are computed over the ring where `M` and `b` meet, as in Sage.

| Input | Sage 10.10 | Sagebrush | Why |
| --- | --- | --- | --- |
| `matrix(K, [[1, 2], [3, a], [4, 2+a]]).solve_right(vector(RDF, [1, 1.5, 1]))`, with no solution | a vector, unchecked | `ValueError` | a system over RDF or RealField(p) whose entries have no common solution is refused (test_realfield_matrix.deviations.md); one that was consistent before its entries were rounded is refused too |
| `matrix(AA, [[1, 2], [3, sqrt(2)]]).solve_right(vector(SR, [1, sqrt(2)]))` | `0.4361302095513586?*sqrt(2) - 0.3083906286540756?` first | `0.3083906286540756?` first | the same number: an algebraic number times `sqrt(2)` is evaluated. The tests hold the ring only |
| a matrix with more columns than rows over RDF, `W.solve_right(b)` | the solution of least norm | the solution with its free variables zero | both solve the system, as for RDF alone. The tests hold the ring only |
| `matrix(C, ...).solve_right(b)` where the two meet in CDF or ComplexField(p), `C` a field embedded in `CC` or `QQbar` | a vector over it | `NotImplementedError` | complex floating-point systems with a complex matrix are not available yet |
