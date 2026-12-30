# test_matrix_entries_constants: recorded deviations from Sage 10.10

The rows named in `SKIP` are not run. Names: `U`, `UZ` = `QQ[['t']]`, `ZZ[['t']]`; `L` = Laurent series over `QQ`; `W`, `I` = `QQ[s]` modulo `s^2` and `s^2 + 1`; `J` = `ZZ[s]/(s^2 + 1)`; `K`, `Zp` = `Qp(5, 6)`, `Zp(5, 6)`. The digit after it is the matrix: 2 has the integers 2, -3, 0, 1 and 3 the fractions 1/3, 2/7.

1. **Fractions into `RR`, `RealField(100)`, `CC`, `RIF` and `SR['x']` (`U3 RR`, ...).** Sage takes the constant 2 of these rings there and refuses the constant 1/3. Here both go.
2. **`SR` (`U2 SR`).** The constant -3 out of a ring of power series is `(-3)` in Sage's print, `-3` here.
3. **p-adic numbers in `SR` (`K2 SR`, ...).** Sage keeps them as p-adic numbers in the symbolic ring; ours has none: refused in words.
4. **Classes over characteristic 0 into `GF(7)` (`W2 GF7`, ...).** Sage refuses; here 2 is 2.
5. **Spaces over intervals.** `M.row_space() == M.row_space()` is False in Sage when the basis has an interval that isn't one point; here the same basis is the same space. `b row off`: `(2, 1, 0)` is a sum of the two rows of the basis, so it is in the space spanned by `(1, 2, 3)` and `(4, 5, 6)`. Sage says False. The intervals can't decide it: refused in words.

Not in the test: a vector of intervals whose rest, after the basis is taken off, may be 0 or not (`b/3`) is refused. Sage's answer depends on the way the vector was computed.
