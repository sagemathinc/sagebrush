# test_zero_left_of_several: deviations from Sage 10.10

Lines of `test_zero_left_of_several.out` that are Sagebrush's; every other line is Sage's.

The 24th entry differs: `Frac(QQ['y,z'])(0) == RR['s']['y,z'](0)` is `True` in Sage, which has a common ring for the two. Sagebrush has none for fractions over `QQ` and polynomials over `RR['s']`, and gives `False`.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 40 | `1001 1001 1010 1001 1001 1001 1010 1001 1001 1001 1010 1010 1001 1001 1001 1010 1001 1001 1001 1001 1001 1001 1001 1010 1001 1001 1001` | `1001 1001 1010 1001 1001 1001 1010 1001 1001 1001 1010 1010 1001 1001 1001 1010 1001 1001 1001 1001 1001 1001 1001 1001 1001 1001 1001` |
