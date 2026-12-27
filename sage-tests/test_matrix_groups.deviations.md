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
| `SL(2,4).one() in MatrixGroup(matrix(GF(4,"a"),[[1,1],[0,1]]))` | False | True | Every group contains the identity. In characteristic 2, Sage 10.10 often doesn't find elements of other groups in a `MatrixGroup` or a subgroup, for GF(2), GF(4), GF(8) and GF(16) alike, though it converts them. |
| `GL(1,L)(x) in MatrixGroup(matrix(K,1,1,[K.gen()^10202]))`, with `K = GF(101^4,"a")`, `L = GF(101^2,"b")` and `x = matrix(L,1,1,[L.gen()])` | False | True | K.gen()^10202 generates all nonzero elements of the subfield with 101^2 elements, so any embedding of L takes x into the group. For 3 in place of 101 (and exponent 10) both say True. |
| `S(SymmetricGroup(3).one())`, `S("1")`, `S(1,2)`, `S({(0,0):1, (1,1):1})`, with S a matrix group; `GL(2,4)("a")` | an element, or ValueError | TypeError | Texts, dictionaries and second arguments are not read as matrices. |

## Order and choices, where Sage has more than one answer

- **GL(n,q), SL(n,q), Sp(2,q) lists.** Sage's order depends on earlier calls: `list(SL(2,3))` changes after `SL(2,3).center()`, and `list(GL(2,2))` after `GL(2,2).center()`. Sagebrush always lists in the order Sage uses before any other call on the group.
- **What was compared.** The whole list, in order, is the same in Sage 10.10 and Sagebrush for these groups, and no claim is made for others: GL(1,q) for q = 2, 3, 4, 5, 7, 8, 9; GL(2,q) for q = 2, 3, 4, 5, 7; SL(2,q) for q = 2, 3, 4, 5, 7, 8, 9; Sp(2,q) for q = 3, 4, 5; GL(3,2), SL(3,2) and SL(3,3); and `MatrixGroup(matrix(GF(7),[[1,1],[0,1]]))`.
- **Degree 4, and MatrixGroup.** For `Sp(4,2)`, `SL(4,2)` and `MatrixGroup(matrix(GF(7),[[1,2],[3,4]]))` the elements are the same as Sage's, but the order first differs at index 30, 1260 and 1.
- **Generators of the center of GL(n,q).** Sagebrush gives one generator, a power of the field's generator. Sage's choice varies: two generators for GL(2,5) and GL(2,9), and `a + 1` for GL(2,4) but `a` for GL(3,4).

- **An element and a matrix group with equal generators.** `MatrixGroup(g) == SL(2,3).subgroup([g])` in both. In Sage `MatrixGroup(g).gen(0) == g` is False in a new session, but True when that subgroup was made before. Here it is always False, while the generator of the subgroup and that of `MatrixGroup(g)` are equal. `g * MatrixGroup(g).gen(0)` is a TypeError.
- **Generators over a field with a modulus that isn't primitive.** `GL(2,GF(9,'b',modulus=[1,0,1])).gen(0)` starts with `b + 1`, and with `2*b + 2` in Sage. Both have order 8. It is the field's `multiplicative_generator()`, for which each program has a choice of its own.
- **`<=` between groups.** Sage's answers are not containment: `Sp(4,3) <= SL(4,3)` is False, `SL(4,3) <= Sp(4,3)` and `GL(2,4) <= SL(2,4)` are True, and with a `MatrixGroup` it ends in a RecursionError. Here `<`, `<=`, `>` and `>=` of groups are TypeErrors. `is_subgroup` is not available, and a TypeError in Sage for every pair tried.

## Not here

- `v*g` and `M*g`, for a vector or matrix over ZZ and an element g of a group over GF(3), are TypeErrors. Sage reduces v and M modulo 3. Over GF(3), Z/3 and Z/9 both work; `g*v`, `g*M` and `M/g` work over ZZ too.
- `c*g` and `g*c`, for c in GF(8) and g over GF(4), both fields without a name, are TypeErrors. Sage gives a matrix over GF(64), but refuses c in GF(4).
- Groups over ZZ, QQ and other infinite rings are refused.
- `GL(2,Zmod(4))`, `GL(2,Zmod(6))` and `MatrixGroup(matrix(Zmod(9),[[1,1],[0,1]]))` are refused. Beside a matrix over GF(3), one over Z/6 or Z/9 is reduced, as in Sage.
- `is_nilpotent`, `centralizer`, `intersection`, `structure_description`, `as_permutation_group`, `as_matrix_group`, `word_problem`, `gap`, `category` and `hom`; the keywords `check=`, `sparse=` and `invariant_form=`; `+g` and `pow(g, 2, 3)`.
- `G.is_isomorphic(X)` wants a matrix or permutation group X, else it is a TypeError; Sage's is an AttributeError.
- `g < h` is refused for prime fields with p > 2^31, where Sage has another order than the residues', and for a row of more than 64 bits in characteristic 2, where Sage's order was not compared. For more than 2^16 elements over a proper extension it is a TypeError in Sage and a NotImplementedError here.
- `x in G` for x from a group over GF(q) and a `MatrixGroup` G over another extension is refused if x has entries outside the prime field and one of the two fields isn't given by its Conway polynomial.

## Limits

- `is_solvable`, `is_perfect`, `is_simple` and `exponent` of GL, SL and Sp come from n and q, for every size; also of a `MatrixGroup` or subgroup that is all of GL or SL, which its order shows: 4 s for `MatrixGroup(GL(8,2).gens())`, 20 s for GL(7,3), 2 minutes for GL(8,3). For other groups they are computed, with no limit on the size: `exponent` goes through all elements, about 0.1 ms each, `is_solvable` and `is_perfect` use commutators. `is_simple` of a perfect group without a center uses the permutations of the rows that the group moves, and `is_isomorphic` keeps every element: for a very large group these can end in an error that the memory is not enough, and a search for an isomorphism can take very long.
- `SL(2,3) is SL(2,3)`, and the same for GL and Sp, holds for recently used groups: at least the last 2000. A group made again after more than that is equal to the first one but not identical to it.
- Keeping every element of a group that is too large stops with a MemoryError when three quarters of the memory is in use.
- `list(SL(2,503))`, with 127 million elements, did not end in 25 minutes. The center of `MatrixGroup(GL(2,101).gens())` runs through all 103 million elements and takes minutes; `GL(2,101).center()` is immediate.
