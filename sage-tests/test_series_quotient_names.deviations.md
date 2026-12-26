# test_series_quotient_names: recorded deviations from Sage 10.10

3 of the 165 lines: `S(p, 4)` for `p` one of `t^2/t`, `a*t/t` and `t/t` over the symbolic ring, `S = SR[['t']]`. Sage 10.10 gives the value with the error term $O(t^3)$, Sagebrush with $O(t^4)$.

- The precision asked for is 4, and the value is known to it: `S(t, 4)` is `t + O(t^4)` in Sage as well. Sage loses one order when it divides the two series.

The other lines are Sage's output.
