# test_order_quotient_merge: deviations from Sage 10.10

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `w - u`, `u - w`, `w + u`, `w*u` for `w` the generator of `QQ['x'].quotient(x^2 - 2, 'w')` and `u` an element of the maximal order of `QuadraticField(2, 'a')` (line 2) | `0`, `0`, `2*a`, `2` | `TypeError`: refused, never a value that disagrees with `w == u` |
