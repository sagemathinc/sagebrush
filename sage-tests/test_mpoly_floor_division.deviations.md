# test_mpoly_floor_division: deviations from Sage 10.10

Sage raises `NotImplementedError` for `%` and `quo_rem` here, and its `//` is 0 where the leading coefficient of the divisor isn't the dividend's. The reasons are in `design/sage-deviations/floor-division-several-variables.md`.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 1 | `0`, `NotImplementedError` | `1/(s^2)`, `-1/(s^2)` |
| 2 | `0`, `NotImplementedError` | `1/s`, `-1/s` |
| 3 | `0`, `NotImplementedError` | `1/s*x - 1/(s^2)`, `1/(s^2)` |
| 4 | `0`, `NotImplementedError` | `1`, `-y` |
| 5 | `3*x`, `NotImplementedError` | `1/s*x + (3*s - 1)/(s^2)*y`, `(-3*s + 1)/(s^2)*y^2` |
| 9 | `x` | `0` |
