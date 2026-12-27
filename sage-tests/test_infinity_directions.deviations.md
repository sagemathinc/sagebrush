# test_infinity_directions: deviations from Sage 10.10

Lines of `test_infinity_directions.out` that are Sagebrush's; every other line is Sage's.

At an infinite point the value is the limit where there is one, as in C99's Annex G (`design/sage-deviations.md`, "Complex numbers: each part is rounded once").

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 45 | `arctanh(CC(oo)): NaN + NaN*I` | `arctanh(CC(oo)): -1.57079632679490*I` |
| 46 | `arctanh(CC(-oo)): NaN + NaN*I` | `arctanh(CC(-oo)): 1.57079632679490*I` |
| 47 | `arccosh(CC(-oo)): NaN + NaN*I` | `arccosh(CC(-oo)): +infinity + 3.14159265358979*I` |
| 48 | `arccosh(CC(oo)): NaN + NaN*I` | `arccosh(CC(oo)): +infinity` |
| 191 | `arctanh(CC(oo,1)): NaN + NaN*I` | `arctanh(CC(oo,1)): 1.57079632679490*I` |
| 193 | `arccosh(CC(0,oo)): NaN + NaN*I` | `arccosh(CC(0,oo)): +infinity + 1.57079632679490*I` |
| 194 | `arccosh(CC(1,oo)): NaN + NaN*I` | `arccosh(CC(1,oo)): +infinity + 1.57079632679490*I` |
