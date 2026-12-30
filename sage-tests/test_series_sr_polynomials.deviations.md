# test_series_sr_polynomials: recorded deviations from Sage 10.10

21 of the 864 lines, all of them `s + p/h`: a series over `SR` plus an element of the fraction field of `k[x][y]`, `k[z][y]` or `k[x][x]`.

- Where Sage puts the fraction into the symbolic coefficient (`(x*y + 1)/x + x`), Sagebrush refuses with `TypeError` or `ValueError`.
- Over `GF(5)['x']['x']` both refuse: Sage with `TypeError`, Sagebrush with `ValueError`.

The other lines are Sage's output (an error is recorded by its type).
