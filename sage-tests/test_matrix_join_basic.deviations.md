# test_matrix_join_basic: recorded deviation from Sage 10.10

Every line of the .out file is Sage 10.10's output; pairs that differ print `-`.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `matrix(ZZ, [[1]]).augment(matrix(QQ, [[1/2]]))` | `TypeError` | `[1 1/2]` over `QQ` |
| `matrix(ZZ, [[1, 2]]).augment(matrix(S, [[3, 4]]))` for the other rings `S` of characteristic 0 | over `ZZ` when every entry converts to an integer, else `TypeError` | over the ring where `ZZ` and `S` meet |
| the same for residues, `S` one of `GF(5)`, `Zmod(6)`, `GF(9)`; `S` GF(4) or GF(9) with an entry outside the prime field | over `ZZ`, the residues lifted; `TypeError` | over `S` |

**Augmenting an integer matrix.** Sage's integer matrices convert the right-hand entries to `ZZ`, so whether `augment` works, and over which ring, depends on the entries' values. Everywhere else in Sage (`stack`, `block_matrix`, sums, products, `augment` of nearly every other matrix) the result is over the ring where the two base rings meet, which is also the manual's rule for `augment`. Sagebrush does the same here. For residues this changes numbers: with `A = matrix(ZZ, 2, 1, [2, 3])`, `A.augment(vector(GF(5), [3, 2])).det()` is `-5` in Sage and `0` in GF(5) here, as `block_matrix([[A, B]]).det()` is in both. The values are pinned in test/sage-deviations.test.ts.
