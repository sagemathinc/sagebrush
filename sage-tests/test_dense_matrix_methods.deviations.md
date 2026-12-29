# test_dense_matrix_methods: deviations from Sage 10.10

Four things differ; all other lines are Sage's.

- The transformation matrices of `smith_form` (from line 89 on): they aren't unique, and ours come from another elimination. The program checks `U*A*V == D` for them, and the normal forms `D` are Sage's up to the constants below.
- Line 167, `maxspin` of an integer vector and a matrix over `QQ(sqrt(2))`: Sage raises TypeError (`('TypeError', True)`); ours takes the vector over that field and answers, so no error is reported (`None`).

## Constant factors

Constant factors of elementary divisors: a divisor is determined up to a unit only. Sagebrush gives every nonzero one the leading coefficient 1 (so over a field it is 1), Sage prints the constant that its elimination leaves. Each line below differs by such a factor and nothing else.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 161 | `[2*t] [z]` | `[t] [z]` |
| 162 | `[1, 4*t] [1, 2*t, 12*t^2 + 3*t]` | `[1, t] [1, t, t^2 + 1/4*t]` |
| 177 | `[1, 2*t]` | `[1, t]` |
| 180 | `[1, -1/2*t^2]` | `[1, t^2]` |

## `maxspin` over finite fields

Independence over a finite field for a vector of integers: `maxspin` lists v, v A, v A^2, ... as long as they are independent. v A lies over the matrix's field, so Sagebrush asks for independence there; Sage compares the integers that stand for the residues, and refuses some vectors over an extension.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 7 | `[(1, -1), (1, 2)]` | `[(1, -1)]`: over GF(3) both are the same vector |
| 8 | `[(3, 0)]` | `[]`: (3, 0) is 0 over GF(3) |
| 9 | three vectors `(1, 2, 0), (0, 1, 2), (2, 0, 1)` | the first two; the third is 2 times their sum |
| after 11 | a line `TypeError` for a vector over ZZ and a matrix over GF(4) | no line, as no error is raised |
| 166, first part | `('TypeError', True)` for a vector over ZZ and a matrix over an extension field | `None`: no error is raised |

The line numbers on this page are those of our output, one less than Sage's from line 12 on.
