# test_enclosure_composed: deviations from Sage 10.10

133 of the 550 lines differ. Both programs take every number of the expression, as Sage keeps it, at its middle.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| last digits, as in `(F*pi)^-1` | the middle of an enclosure rounded at each step: `0.1616812122` | rounded once: `0.1616812120` |
| `cos(pi/RIF(1/2, 1))`, `cos(A*pi)`, `sqrt(K*pi)`, `exp(J*pi)` | the rounding of $\pi$ is seen: `-7.690032455e-12`, `7.147383262e-12 + 2.788304199*I` | the value at the same point: `0.0000000000`, as $\cos(3\pi/2) = 0$, and `2.788304199*I` |
| `(pi^A)*3/4`, `pi*(l^A)`, `(l^A) - q`, `cos(pi^A)/pi` | `TypeError`, while `N((pi^A)/pi)` is the enclosure | the enclosure |
| `B^pi` and expressions with it | `SignError` | `0`, Sage's value for `B^sqrt(2)` |
| `cos(pi/B)`, `cos(e/B)` | `NaN` | `0`, the middle of the enclosure $[-1, 1]$ |
| `(B*pi)^-1`, `(B^q)^-1` | `+infinity`, in $[1/\pi, \infty]$ | `NaN`, the middle of $[-\infty, \infty]$: the reciprocal of an interval with an end at 0 |
| `exp(K^pi)` | `0.00001525878906 + 0.00001525878906*I` | `1.797474436e-7 - 2.247695001e-7*I`; Sage's own `n()` with 53 bits is near it |
| `(F*q)^2`, `(F^q)^q`, `(e^F)^2`, `(l/F)^2` for a ball `F` | the square of the middle | the middle of the square's ball: `8.125` for the values $[6.125, 10.125]$ |
| `(K^l)^-1` | the reciprocal of a complex interval | another valid enclosure, so another middle |
| `cos(K^q)`, `cos(K^l)`, `cos(J*pi)` | a value | `NotImplementedError`: the cosine of a complex interval has no enclosure yet |
| enclosures of powers, as `A^pi`, `D^pi` | `D^pi` is $[-3.80, 4.91]$ for $D = [1/2, 1]$ | $[0.1133, 1]$, the values |
| enclosures with `pi^F` and `l^F` for a ball `F` | `pi^F` is $[9.8696, 9.8696]$ for $F = [7/4, 9/4]$: the radius of the exponent is lost | $[7.41, 13.14]$, the values |
| `(F^q)/(F^q)` | `1` in $[1, 1]$: cancelled | the approximation is `1`; the enclosure is that of the quotient |
| the print of a ball or an interval | `[0.9 +/- 0.0355]`, `2.?` | `[9e-1 +/- 0.0355]`, `1.?`, the same enclosure |
| the last two lines, a pickled `S(A)^q` and `A^q` | another value than before the round trip | the same value |
