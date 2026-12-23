# test_nf_solve_meet: recorded deviations from Sage 10.10

Every line of the `.out` file is Sage 10.10's output. The rows below differ, so they are not in it.

`M.solve_right(b)` and `M.solve_left(b)` are computed over the ring where `M` and `b` meet, as in Sage.

| Input | Sage 10.10 | Sagebrush | Why |
| --- | --- | --- | --- |
| `matrix(K, [[1, 2], [3, a], [4, 2+a]]).solve_right(vector(RDF, [1, 1.5, 1]))`, with no solution | a vector, unchecked | `ValueError` | the numbers of `b` are rational, so the system is solved exactly over `K` and the solution is rounded into RDF: a system with a solution has it whatever rounding would do, and one without is refused (as over RDF alone, test_realfield_matrix.deviations.md) |
| `matrix(K, ...).solve_right(vector(RDF, ...))` | the last digits of a computation in floating point | those of the exact solution, rounded once | the exact solution is the closer one. The tests hold the ring, or round |
| `matrix(K, ...).solve_right(vector(L, [2, 4]))` for number fields `K` and `L` that do not meet: a `b` of rational numbers over a field that does not meet the matrix's, one of the two a number field or the matrix over a finite field | `TypeError` | the solution over the field of the matrix | rational numbers lie in every field of characteristic 0 and reduce to a finite one, so the system has one meaning (a float is read as its simplest rational number, as `QQ(x)` does). One entry that is not rational, and it is Sage's `TypeError` |
| `matrix(AA, [[1, 2], [3, sqrt(2)]]).solve_right(vector(SR, [1, sqrt(2)]))` | `0.4361302095513586?*sqrt(2) - 0.3083906286540756?` first | `0.3083906286540756?` first | the same number: an algebraic number times `sqrt(2)` is evaluated. The tests hold the ring only |
| a matrix with more columns than rows over RDF, `W.solve_right(b)` | the solution of least norm | the solution with its free variables zero | both solve the system, as for RDF alone. The tests hold the ring only |
| `M.solve_right(b)` where `M` is over CDF or ComplexField(p) and `b` over a number field, AA or QQbar; or `M` is over a non-real field and `b` has an infinity or a NaN | a vector, or `ValueError` | `NotImplementedError` | complex floating-point systems with a complex matrix are not available yet; an exact matrix beside finite complex numbers is solved exactly |
| `matrix(ZZ, [[2, 3]]).solve_right(vector(ZZ['z'], [z]), extend=False)`: an integral system with more than one pivot or column to choose from | `ArithmeticError` or `NotImplementedError`: the ideal (2, 3) of `ZZ['z']` is not principal | `(2*z, -z)` over `ZZ['z']` | the system is solved over ZZ for each coefficient of `b`, which finds a solution in `ZZ['z']` whenever there is one, and is a `ValueError` when there is none. Pinned in `Matrix.solve_right`'s doctests |
