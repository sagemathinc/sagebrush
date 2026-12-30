# test_sweep50: deviations from Sage 10.10

All lines but these are Sage's.

Constant factors of elementary divisors: a divisor is determined up to a unit only. Sagebrush gives every nonzero one the leading coefficient 1 (so over a field it is 1), Sage prints the constant that its elimination leaves. Each line below differs by such a factor and nothing else.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 34 | `QQ 1x1 [5] elementary_divisors -> [5]` | `QQ 1x1 [5] elementary_divisors -> [1]` |
