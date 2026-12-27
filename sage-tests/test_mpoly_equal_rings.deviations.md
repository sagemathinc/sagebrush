# test_mpoly_equal_rings: deviations from Sage 10.10

Lines of `test_mpoly_equal_rings.out` that are Sagebrush's; every other line is Sage's:

- `5*w/w == P(5)` for `w` of `QQ['y,w']['z']` and `P = QQ['y']['z,w']`: both are the number 5, and their difference is 0 in Sage too, where `==` is `False`.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 45 | `False False True True False False` | `True True False False True True` |
| 46 | `False False True True False False` | `True True False False True True` |
