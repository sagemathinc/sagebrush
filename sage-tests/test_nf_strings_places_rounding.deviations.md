# test_nf_strings_places_rounding: recorded deviations from Sage 10.10

8 lines of 2,444: a polynomial with coefficients `[g, g/3 + 1, 2/7, 1]` over a number field at `CDF(1.1,2.3)` and `complex(1.1,2.3)`. The value is computed in the field and rounded once (`design/sage-deviations/number-fields-beside-rounded-polynomials.md`), so both parts are the doubles nearest to the exact value. Sage rounds the coefficients first. Every other line is Sage's.

| Line | Generator `g` | Sage 10.10 | Sagebrush |
| --- | --- | --- | --- |
| 1711, 1756 | `a`, the square root of 2 | -14.258955750471053 + 1.0119446835336623*I | -14.258955750471054 + 1.0119446835336618*I |
| 1809, 1866 | `j`, the square root of -5 | -17.906033068464122 + 2.9836738549640023*I | -17.906033068464122 + 2.983673854964002*I |
| 1979, 2029 | `z8`, a root of unity of order 8 | -15.767450217002354 + 1.4362087522455913*I | -15.767450217002356 + 1.4362087522455904*I |
| 2067, 2122 | `c`, the real cube root of 2 | -14.469822184191292 + 0.893653757300358*I | -14.46982218419129 + 0.8936537573003585*I |
