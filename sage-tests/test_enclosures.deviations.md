# test_enclosures: deviations from Sage 10.10

1 of the lines differs.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `RIF(0, 2)^SR(3)` | `[-infinity .. +infinity]` | `1.?e1`, the interval $[0, 8]$: the powers of an interval from 0 with a positive exponent run from 0 to that of its upper end |
