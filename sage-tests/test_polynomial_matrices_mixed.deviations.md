# test_polynomial_matrices_mixed: recorded deviation from Sage 10.10

Every line of the .out file is Sage 10.10's output; pairs that differ print `-`.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `matrix(ZZ, [[7]]).augment(M)` for a matrix or vector `M` over GF(5), GF(5)[x], GF(7)[x], QQ[x, y] or GF(5)[x, y] | over `ZZ` when every entry of `M` converts to an integer, else `TypeError` | over the ring where the two meet, as `stack` |

The reason is in test_matrix_join_basic.deviations.md; polynomials follow the same rule. A doctest of `_joined` in lib/_sage_ffmat.py has the value for GF(5)[x].
