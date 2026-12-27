# test_mpoly_equal_rings: deviations from Sage 10.10

Lines of `test_mpoly_equal_rings.out` that are Sagebrush's; every other line is Sage's:

- `5*w/w == P(5)` for `w` of `QQ['y,w']['z']` and `P = QQ['y']['z,w']` (45, 46): both are the number 5, and their difference is 0 in Sage too, where `==` is `False`.
- The same variables in another order (`QQ['x,z']` and `QQ['z,x']`), or a number field beside a real one (59 to 63): the difference isn't available here, so `==` is refused, not `False`.
- `y/(5 + 3*x^2)` over `AA` and over `RDF` (81): the difference is 0 here.
- `2*y/w` for `w` of `QQ['x,y,z']['w']` and of `QQ['w']['y,x']` (92, 93): Sage has no common ring; here a variable is the one of its name.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 45 | `False False True True False False` | `True True False False True True` |
| 46 | `False False True True False False` | `True True False False True True` |
| 59 | `True True False True` | `refused refused refused refused` |
| 60 | `True True False True` | `refused refused refused refused` |
| 61 | `True True False True` | `refused refused refused refused` |
| 62 | `True True False True` | `refused refused refused refused` |
| 63 | `True True False True` | `refused refused refused refused` |
| 81 | `False False True False` | `True True False True` |
| 92 | `False False True False` | `True True False True` |
| 93 | `False False True False` | `True True False True` |
