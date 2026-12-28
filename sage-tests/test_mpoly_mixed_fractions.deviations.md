# test_mpoly_mixed_fractions: deviations from Sage 10.10

Lines of `test_mpoly_mixed_fractions.out` that are Sagebrush's; every other line is Sage's. The reasons are in `design/sage-deviations/real-nested-fractions.md`.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 148 | `1.00000000000000/y` | `TypeError` |
| 149 | `True` | `TypeError` |
| 150 | `1.0/y` | `TypeError` |
| 151 | `True` | `TypeError` |
| 152 | `1.0000000000000000000000000000/y` | `TypeError` |
| 153 | `True` | `TypeError` |
| 154 | `1.00000000000000/y` | `TypeError` |
| 155 | `True` | `TypeError` |
| 156 | `1.0/y` | `TypeError` |
| 157 | `True` | `TypeError` |
| 158 | `0.500000000000000*X/(0.500000000000000*X)` | `TypeError` |
| 159 | `(0.500000000000000*X + 1.00000000000000)/(0.500000000000000*X + 2.00000000000000)` | `TypeError` |
| 160 | `0.500000000000000*X/(0.250000000000000*X^2)` | `TypeError` |
| 197 | `False` | `True` |
