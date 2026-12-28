# test_dense_matrix_methods: deviations from Sage 10.10

Three things differ; all other lines are Sage's.

- The transformation matrices of `smith_form` (from line 90 on): they aren't unique, and ours come from another elimination. The program checks `U*A*V == D` for them, and the normal forms `D` are Sage's up to the constants below.
- Line 168, `maxspin` of an integer vector and a matrix over `QQ(sqrt(2))`: Sage raises TypeError (`('TypeError', True)`); ours takes the vector over that field and answers, so no error is reported (`None`).

## Constant factors

Constant factors of elementary divisors: a divisor is determined up to a unit only. Sagebrush gives every nonzero one the leading coefficient 1 (so over a field it is 1), Sage prints the constant that its elimination leaves. Each line below differs by such a factor and nothing else.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 162 | `[2*t] [z]` | `[t] [z]` |
| 163 | `[1, 4*t] [1, 2*t, 12*t^2 + 3*t]` | `[1, t] [1, t, t^2 + 1/4*t]` |
| 178 | `[1, 2*t]` | `[1, t]` |
| 181 | `[1, -1/2*t^2]` | `[1, t^2]` |
