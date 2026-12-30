# test_matrix_review_points: deviations from Sage 10.10

All lines but these are Sage's.

Constant factors of elementary divisors: a divisor is determined up to a unit only. Sagebrush gives every nonzero one the leading coefficient 1 (so over a field it is 1), Sage prints the constant that its elimination leaves. Each line below differs by such a factor and nothing else.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 113 | `[1, t, 0] [-2*t, -3*t, 0]` | `[1, t, 0] [t, t, 0]` |
