# test_mat_smith_public: deviations from Sage 10.10

All lines but these are Sage's.

Constant factors of elementary divisors: a divisor is determined up to a unit only. Sagebrush gives every nonzero one the leading coefficient 1 (so over a field it is 1), Sage prints the constant that its elimination leaves. Each line below differs by such a factor and nothing else.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 13 | `[1, 0] [3]` | `[1, 0] [1]` |
| 14 | `[1, 0] [3]` | `[1, 0] [1]` |
| 19 | `[2*t, 3*t^2]` | `[t, t^2]` |
| 24 | `[2*t, 3*t^2]` | `[t, t^2]` |
| 28 | `[1, -t]` | `[1, t]` |
| 31 | `[1, -t]` | `[1, t]` |
| 32 | `[1, 4*t]` | `[1, t]` |
| 35 | `[1, 4*t]` | `[1, t]` |
