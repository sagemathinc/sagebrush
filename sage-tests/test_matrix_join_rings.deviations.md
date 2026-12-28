# test_matrix_join_rings: recorded deviations from Sage 10.10

Every line of the .out file is Sage 10.10's output. The test skips the pairs below (its `skip` list names each one).

The names are the test's: `Z1`, `Q3`, `G4u`, ... for 1 x 1 matrices, `X_1`, `K_1`, ... for matrices with two columns.

| Pairs | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `Z1 augment ...`, `Z_1 augment ...`, the other ring of characteristic 0 | converts the other entries to `ZZ`, else an error | over the ring where the two meet, as `stack` |
| `Z1 augment ...`, `Z_1 augment ...`, residues or GF(4), GF(25) | lifts the residues to `ZZ`, else `TypeError` | over the ring of the residues, as `stack` |
| GF(2) or Zmod(2) `augment` any other ring | converts the other entries to the binary ring (1/3 to 1, 2.0 to 0), else an error of varying kind | over the common ring, as `stack`; `TypeError` where there is none (rationals, reals, GF(5), algebraic numbers) |
| GF(4) `augment` ZZ, GF(2), Zmod(2) or `ZZ['t']` | `TypeError` | over the common ring, as `stack` |
| `RR` or `CC` with `AA(2).sqrt()` | `1.41421356237309` | `1.41421356237310`: rounded correctly |
| `AA_1 stack AA_1` | determinant `0.?e-18` | `0`, exact |
| a symbolic matrix with polynomials or with itself, then the determinant or the square | the terms of a sum in another order | the same expression |
| `QuadraticField(2)` with `RR`, `CC`, `AA`, `QQbar` or `SR` | by the field's embedding | `NotImplementedError` |
| polynomials with a relative number field | polynomials over that field | `NotImplementedError` |
| `AA(2).sqrt()` with a matrix of `pi` or a variable, then the determinant | the determinant | `TypeError`; the joined matrix is the same |

`base_ring()` of a matrix of polynomials is `Symbolic Ring` in Sagebrush: it stands for a ring that isn't recorded. The entries are in the common ring, which the test prints.

## test_matrix_join_symbolic

Its .out file is Sage 10.10's output too. `s2` is `AA(2).sqrt()`; `y`, `w` generate `QQ['y,w']`. These differ, so they are not in it:

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| an integer matrix `augment` any of the others | an error where an entry is not an integer | over the common ring, as `stack` |
| polynomials in `y`, `w` with `RR`, `RDF`, `CC`, `AA`, `QQbar`, a number field or GF(5); rational functions with `RR`, `RDF`, `CC` or a number field | polynomials or fractions over that ring, `TypeError` where there is none | `NotImplementedError` |
| `matrix(SR,[[s2]])*matrix(SR,[[pi]])` | `[1.414213562373095?*pi]` | `TypeError` |

## test_matrix_symbolic_arith

Its .out file is Sage 10.10's output too: arithmetic and comparison of matrices, vectors and scalars over `SR` with ones over `AA`, `QQbar` and the numerical fields. `s` is `AA(3).sqrt()`. These differ, so they are not in it:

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
