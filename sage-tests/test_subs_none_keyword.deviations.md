# test_subs_none_keyword: deviations from Sage 10.10

Lines of `test_subs_none_keyword.out` that are Sagebrush's; every other line is Sage's. They are all of dense polynomials over GF(4), where Sage refuses a value or an unknown name beside `x=None`; over its other rings, and for sparse polynomials over GF(4), it takes the value.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 101 | `TypeError` | `1` |
| 104 | `TypeError` | `1` |
| 105 | `TypeError` | `1` |
| 107 | `TypeError` | `x^2 + x + 1` |
| 110 | `TypeError` | `x^2 + x + 1` |
