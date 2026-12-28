# test_poly_powers_decimals_b1406: deviations from Sage 10.10

With `R = K['x']` over a number field `K`:

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `R('1e23')` | 99999999999999991611392, the nearest double | $10^{23}$, the number that is written |
| `R('0.123456789*1000000000-123456789')` | -1/109890109 | 0 |

A decimal in a string is the exact rational number it writes, for elements of `K` and for polynomials over it.
