# test_mpoly_equal_rings: deviations from Sage 10.10

Lines of `test_mpoly_equal_rings.out` that are Sagebrush's; every other line is Sage's:

- `5*w/w == P(5)` for `w` of `QQ['y,w']['z']` and `P = QQ['y']['z,w']` (45, 46): both are the number 5, and their difference is 0 in Sage too, where `==` is `False`.
- The same variables in another order (`QQ['x,z']` and `QQ['z,x']`), or a number field beside a real one (59 to 63): the difference isn't available here, so `==` is refused, not `False`.
- `2*y/w` for `w` of `QQ['x,y,z']['w']` and of `QQ['w']['y,x']` (92, 93), and `1/x` for `x` of `QQ['x,z']['y']` and of `QQ['y']['x,t']` (103): Sage has no common ring; here a variable is the one of its name.
- The lcm over RR, RDF and CC (116, 119, 122): Sage has none. It is `f*(g/gcd(f, g))` here.
- 200 products `c*u` and `c*v` over RR, RDF and CC (125 to 127): Sage's gcd is 0 for 6 of them over RR and RDF and for 1 over CC, though neither product is 0 (`c = -x*y + 3*x - 18*y - 4`, `u = 21*x*y + 12*x + 14*y - 20`, `v = -4*x*y - 11*x + 10*y - 16`, over RR), and one more over RR and RDF isn't the common factor. The gcd here divides both, `c` divides it, and `h*(f//h) == f`, which rounding spoils in Sage.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 45 | `False False True True False False` | `True True False False True True` |
| 46 | `False False True True False False` | `True True False False True True` |
| 59 | `True True False True` | `refused refused refused refused` |
| 60 | `True True False True` | `refused refused refused refused` |
| 61 | `True True False True` | `refused refused refused refused` |
| 62 | `True True False True` | `refused refused refused refused` |
| 63 | `True True False True` | `refused refused refused refused` |
| 92 | `False False True False` | `True True False True` |
| 93 | `False False True False` | `True True False True` |
| 103 | `False False` | `True True` |
| 116 | `refused` | `True` |
| 119 | `refused` | `True` |
| 122 | `refused` | `True` |
| 125 | `193 52` | `200 200` |
| 126 | `193 52` | `200 200` |
| 127 | `199 59` | `200 200` |
