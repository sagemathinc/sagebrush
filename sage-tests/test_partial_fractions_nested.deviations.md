# test_partial_fractions_nested: deviations from Sage 10.10

Lines of `test_partial_fractions_nested.out` that are Sagebrush's; every other line is Sage's. Only the parentheses differ, `-1/y` for `(-1)/y` (`design/sage-deviations/real-nested-fractions.md`).


| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 89 | `0 ; (-1)/y` | `0 ; -1/y` |
| 90 | `1/2 ; (-1/2)/(y + 2)` | `1/2 ; -1/2/(y + 2)` |
