# test_matrix_join_repairs: deviations from Sage 10.10

Four lines are ours, because Sage refuses what has a clear answer; five more differ by constant factors (below). All others are Sage's.

- `right RR` (line 7): Sage raises NotImplementedError for right eigenspaces over `RR`, though it answers for left ones. Ours are the spaces for 3 and 1: `[1,2;0,3]*(1,1) = 3*(1,1)` and `[1,2;0,3]*(1,0) = (1,0)`.
- `maxspin QQ vector` (line 55): a rational vector and a matrix over `QQ(sqrt(2))`. Sage raises TypeError; ours is the answer that it gives for the same vector over that field.
- `maxspin ZZ vector` (line 56): an integer vector and a matrix over an extension of a finite field. Sage raises TypeError; ours counts over that field.
- `maxspin ZZ in SR` (line 59): an integer vector and a symbolic matrix, the same.

## Constant factors

Constant factors of elementary divisors: a divisor is determined up to a unit only. Sagebrush gives every nonzero one the leading coefficient 1 (so over a field it is 1), Sage prints the constant that its elimination leaves. Each line below differs by such a factor and nothing else.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 39 | `QQ coprime \| [1, 2*t, 12*t^2 + 3*t]` | `QQ coprime \| [1, t, t^2 + 1/4*t]` |
| 40 | `QQ tall \| [-2*t, 0]` | `QQ tall \| [t, 0]` |
| 43 | `GF5 coprime \| [1, 2*t, 2*t^2 + 3*t]` | `GF5 coprime \| [1, t, t^2 + 4*t]` |
| 44 | `GF5 tall \| [3*t, 0]` | `GF5 tall \| [t, 0]` |
| 51 | `QQ keeps factors \| [-t, -2*t^2]` | `QQ keeps factors \| [t, t^2]` |
