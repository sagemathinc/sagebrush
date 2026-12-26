# test_aa_zero_pow_b1876: deviations from Sage 10.10

Lines of `test_aa_zero_pow_b1876.out` that are Sagebrush's; every other line is Sage's.

With a zero base or divisor the size of the value is known and its direction isn't: `+infinity + NaN*I`, and $0^0 = 1$, $0^w = 0$ for a $w$ with a positive real part (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). Sage gives `NaN + NaN*I`; for a power of CDF's 0 to an element of RDF or CDF its C library's value.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 3 | `QQbar(0)^RR(0) NaN + NaN*I Complex Field with 53 bits of precision` | `QQbar(0)^RR(0) 1.00000000000000 Complex Field with 53 bits of precision` |
| 6 | `QQbar(0)^RDF(-1) 0.0 Complex Double Field` | `QQbar(0)^RDF(-1) +infinity + NaN*I Complex Double Field` |
| 18 | `CDF(0)^QQ(-2) 0.0 Complex Double Field` | `CDF(0)^QQ(-2) +infinity + NaN*I Complex Double Field` |
| 19 | `CDF(0)^RDF(-2) 0.0 Complex Double Field` | `CDF(0)^RDF(-2) +infinity + NaN*I Complex Double Field` |
| 31 | `QQ -1/2 0.0 Complex Double Field` | `QQ -1/2 +infinity + NaN*I Complex Double Field` |
| 32 | `QQ -2 0.0 Complex Double Field` | `QQ -2 +infinity + NaN*I Complex Double Field` |
| 36 | `RDF -1.5 0.0 Complex Double Field` | `RDF -1.5 +infinity + NaN*I Complex Double Field` |
| 38 | `RDF -2.0 0.0 Complex Double Field` | `RDF -2.0 +infinity + NaN*I Complex Double Field` |
| 42 | `float -2.00000000000000 0.0 Complex Double Field` | `float -2.00000000000000 +infinity + NaN*I Complex Double Field` |
| 46 | `complex -1.0 + 1.0*I 0.0 Complex Double Field` | `complex -1.0 + 1.0*I +infinity + NaN*I Complex Double Field` |
| 47 | `complex 1.0*I 0.0 Complex Double Field` | `complex 1.0*I NaN + NaN*I Complex Double Field` |
| 48 | `complex -1.0 0.0 Complex Double Field` | `complex -1.0 +infinity + NaN*I Complex Double Field` |

## CDF zero-base power deviations from Sage 10.10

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
