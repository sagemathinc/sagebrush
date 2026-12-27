# test_matrix_groups: recorded deviations from Sage 10.10

Every line of test_matrix_groups.out is Sage 10.10's output and Sagebrush's. The inputs below are not in that file, because Sagebrush answers them differently. test/matrix-groups.test.ts pins Sagebrush's answers.

## Mathematics

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `D in MatrixGroup(D, w)`, with `D = diagonal_matrix(GF(11),[1,2])` and `w = matrix(GF(11),[[0,1],[1,0]])` | False | True | D is a generator. Sage's `diagonal_matrix` is sparse, and Sage finds no sparse matrix in a matrix group. The dense matrix with the same entries is found by both. |
| `matrix(GF(3),[[1,1],[0,1]],sparse=True) in SL(2,3)` | False | True | Its determinant is 1. Sage says the matrix is equal to its dense copy, which it finds in the group. |
| `diagonal_matrix(GF(3),[1,2,2,1]) in Sp(4,3)` | False | True | diag(a,b,c,d) preserves the form e1∧e4 + e2∧e3 exactly when ad = bc = 1. Here 1·1 = 1 and 2·2 = 1 modulo 3. |
| `AbelianGroup([6]).is_isomorphic(GL(1,7))` | False | True | GL(1,7) is the multiplicative group of a field with 7 elements, which is cyclic of order 6. The same holds for `AbelianGroup([10^9+6])` and GL(1,10^9+7). |
| `MatrixGroup(SL(2,3).gens()[0])` | TypeError | the group of order 3 it generates | One group element is accepted like one matrix. |

## Order and choices, where Sage has more than one answer

- **GL(n,q), SL(n,q), Sp(2,q) lists.** Sage's order depends on earlier calls: `list(SL(2,3))` changes after `SL(2,3).center()`, and `list(GL(2,2))` after `GL(2,2).center()`. Sagebrush always lists in the order Sage uses before any other call on the group.
- **What was compared.** The whole list, in order, is the same in Sage 10.10 and Sagebrush for these groups, and no claim is made for others: GL(1,q) for q = 2, 3, 4, 5, 7, 8, 9; GL(2,q) for q = 2, 3, 4, 5, 7; SL(2,q) for q = 2, 3, 4, 5, 7, 8, 9; Sp(2,q) for q = 3, 4, 5; GL(3,2), SL(3,2) and SL(3,3); and `MatrixGroup(matrix(GF(7),[[1,1],[0,1]]))`.
- **Degree 4, and MatrixGroup.** For `Sp(4,2)`, `SL(4,2)` and `MatrixGroup(matrix(GF(7),[[1,2],[3,4]]))` the elements are the same as Sage's, but the order first differs at index 30, 1260 and 1.
- **Generators of the center of GL(n,q).** Sagebrush gives one generator, a power of the field's generator. Sage's choice varies: two generators for GL(2,5) and GL(2,9), and `a + 1` for GL(2,4) but `a` for GL(3,4).

## Not here

- `v*g` and `M*g`, for a vector or matrix over ZZ and an element g of a group over GF(3), are TypeErrors. Sage reduces v and M modulo 3. Over GF(3) both work, and so do `g*v` and `g*M`.
- `g+M` for M over ZZ is a matrix over GF(3), and a TypeError in Sage. Over GF(3) both give the sum.
- Groups over ZZ, QQ and other infinite rings are refused.
- `SL(2,3).conjugacy_classes_representatives()` is not available. The method of MatrixGroup is.

## Limits

- `SL(2,3) is SL(2,3)`, and the same for GL and Sp, holds for recently used groups: at least the last 2000. A group made again after more than that is equal to the first one but not identical to it.
- Keeping every element of a group that is too large stops with a MemoryError when three quarters of the memory is in use.
- `list(SL(2,503))`, with 127 million elements, did not end in 25 minutes. The center of `MatrixGroup(GL(2,101).gens())` runs through all 103 million elements and takes minutes; `GL(2,101).center()` is immediate.
