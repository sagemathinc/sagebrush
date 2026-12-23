# test_matrix_symbolic_arith: recorded deviations from Sage 10.10

The .out file is Sage 10.10's output: arithmetic and comparison of matrices, vectors and scalars over `SR` with ones over `AA`, `QQbar` and the numerical fields. `s` is `AA(3).sqrt()`. These differ, so they are not in it:

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `s`, or a matrix or vector with it, with an expression in `pi` or a variable: `+`, `-`, `*`, `/` | over `SR`, e.g. `[1.732050807568878?*pi]` | `TypeError`: SR doesn't take an irrational algebraic number yet |
| `s/matrix(SR,[[s]])`, `s/matrix([[pi]])`, `QQbar(I)/matrix(SR,[[2]])` | the quotient over `SR` | `TypeError` |
| `matrix(SR,[[s]]).eigenvalues()`, `.charpoly()` | with `sqrt(3)` | `NotImplementedError` |
| `matrix(SR,[[AA(2).sqrt(),1.0],[2,AA(2).sqrt()]]).solve_right(vector(SR,[1,2]))` | `(0.7071067811865475?, 0)`, which doesn't solve it | `ValueError`: there is no solution |
| `matrix(SR,2,2,s)` | `s` times the identity | `TypeError` |
| `matrix([[pi]])/RR(0)`, `vector(SR,[2,4])/RDF(0)` | entries `+infinity` | `ZeroDivisionError` |
| `matrix(SR,[[1,2]]) + QQ(0)` | `TypeError` | the matrix |
| `s*matrix([[s]])`, `matrix([[s]])/s` | `[3]`, `[1]` | `[3.000000000000000?]`, `[1.000000000000000?]`: the same numbers |
