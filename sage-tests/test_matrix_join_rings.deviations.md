# test_matrix_join_rings: recorded deviations from Sage 10.10

Every line of the .out file is Sage 10.10's output. The test skips the pairs below (its `skip` list names each one).

The names are the test's: `Z1`, `Q3`, `G4u`, ... for 1 x 1 matrices, `X_1`, `K_1`, ... for matrices with two columns.

| Pairs | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `Z1 augment ...`, `Z_1 augment ...` | converts the other entries to `ZZ`, else an error | over the ring where the two meet, as `stack` |
| GF(2) or Zmod(2) `augment` GF(2), GF(4) or `ZZ['t']` | converts the other entries to the binary ring, else an error | over the common ring, as `stack`; where there is none (rationals), converted as in Sage |
| GF(4) `augment` ZZ, GF(2), Zmod(2) or `ZZ['t']` | `TypeError` | over the common ring, as `stack` |
| `RR` or `CC` with `AA(2).sqrt()` | `1.41421356237309` | `1.41421356237310`: rounded correctly |
| `AA_1 stack AA_1` | determinant `0.?e-18` | `0`, exact |
| a symbolic matrix with polynomials or with itself, then the determinant or the square | the terms of a sum in another order | the same expression |
| `QuadraticField(2)` with `RR`, `CC`, `AA`, `QQbar` or `SR` | by the field's embedding | `NotImplementedError` |
| polynomials with a relative number field | polynomials over that field | `NotImplementedError` |
| `AA(2).sqrt()` with a symbolic matrix, then the determinant | the determinant | `TypeError`; the joined matrix is the same |

`base_ring()` of a matrix of polynomials is `Symbolic Ring` in Sagebrush: it stands for a ring that isn't recorded. The entries are in the common ring, which the test prints.
