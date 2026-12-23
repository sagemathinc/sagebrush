# test_mpoly_from_text: deviations from Sage 10.10

A text with a quotient is read in the ring itself, exactly: each quotient of numbers is a rational number that is then mapped to the
base ring.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `GF(5)['x, y']('1/3*x^2')` and other texts with a quotient of two numbers | `TypeError` | `2*x^2`, the value: 1/3 is 2 in GF(5), and Sage itself reads `'x^2/3'` as `2*x^2` |
| `ZZ['x, y']('6/3*x')`, `'2^3/4*x'` | `TypeError` | `2*x`: the quotient is an integer |
| A denominator that is no unit in GF(9) or Z/6: `'1/3*x^2'`, `'x/2'` | `TypeError` for some texts, `ZeroDivisionError` for others | `ZeroDivisionError` |
| `GF(5)['x, y'](1/5)` | `ZeroDivisionError` | `ValueError` |
