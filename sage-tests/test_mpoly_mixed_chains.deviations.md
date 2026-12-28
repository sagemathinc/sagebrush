# test_mpoly_mixed_chains: deviations from Sage 10.10

Lines of `test_mpoly_mixed_chains.out` that are Sagebrush's; every other line is Sage's.

For `Y/Z` in the fraction field of `QQ[s, x][y, z]` and `1/x` in that of `QQ[s][x, y]` Sage reads the second field's `x`, `y` as the first one's `y`, `z`, by their places: `Y/Z - 1/x` is there `(y^2 - z)/(y*z)`. Here a variable keeps its name: `(x*y - z)/(x*z)`.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 29 | `NM \| Y/Z - 1/x \| False` | `NM \| Y/Z - 1/x \| True` |
| 61 | `NM \| Y/Z - 1/x \| False` | `NM \| Y/Z - 1/x \| True` |
