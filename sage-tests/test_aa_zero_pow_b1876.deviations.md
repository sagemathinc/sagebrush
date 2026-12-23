# CDF zero-base power deviations from Sage 10.10

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `CDF(-0.0)**int(-(2^1024-1))` | `OverflowError` | `+infinity` |
| `CDF(-0.0)**int(-(2^1024+1))` | `OverflowError` | `+infinity` |
| `CDF(-0.0, -0.0)**int(-(2^1024-1))` | `OverflowError` | `+infinity` |
| `CDF(-0.0, -0.0)**int(-(2^1024+1))` | `OverflowError` | `+infinity` |

Sage converts a Python `int` exponent to a double, and that conversion overflows
from $2^{1024} - 2^{970}$ on. A Sage `Integer` past a double's range gives
`+infinity`. Sagebrush's `Integer` is Python's `int`, so the two cannot be told
apart, and Sagebrush gives `+infinity`, which is Sage's `Integer` result, for
both. Every exponent that Sage-mode code writes as a literal is an `Integer`.
Sagebrush's output is pinned in `test/sage-cdf-zero-int-pow.test.ts`.
