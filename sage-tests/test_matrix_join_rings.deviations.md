# test_matrix_join_rings: recorded deviation from Sage 10.10

Every line of the .out file is Sage 10.10's output; pairs that differ print `-`.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `matrix(ZZ, [[1]]).augment(matrix(QQ, [[1/2]]))` | `TypeError` | `[1 1/2]` over `QQ` |
| `matrix(ZZ, [[1, 2]]).augment(matrix(S, [[3, 4]]))` for the other rings `S` | over `ZZ` when every entry converts to an integer, else `TypeError` | over the ring where `ZZ` and `S` meet |

**Augmenting an integer matrix.** Sage's integer matrices convert the right-hand entries to `ZZ`, so whether `augment` works, and over which ring, depends on the entries' values. Everywhere else in Sage (`stack`, sums, products, `augment` of every other matrix) the result is over the ring where the two base rings meet. Sagebrush does the same here. The value 1/2 is pinned as a doctest of `_joined` in lib/_sage_ffmat.py.
