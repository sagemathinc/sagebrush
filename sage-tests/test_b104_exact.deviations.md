# test_b104_exact: where Sagebrush is exact and Sage 10.10 is not

`test_b104_exact.out` is Sagebrush's output, not Sage's; each row checks itself, against integer arithmetic or the
definition. The Sage column was recorded from Sage 10.10.

**Rounding** (rows 1-6). An algebraic number converts to float, complex, RR, RealField(p), RDF, CC and CDF correctly
rounded. The conversion refines a certified interval until both of its ends round to the same number. An irrational
number is never a midpoint, so this ends; a rational value reached through irrationals is found exactly, so a true tie
goes to the even neighbour. Sage 10.10 rounds the midpoint of an interval of the target's precision, so a positive number
can come out as 0.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `RR(AA(2).sqrt() - q)`, q the truncation of sqrt(2) to 19 decimals | `0.000000000000000` | `1.68872420969808e-21` |
| `float(AA(1 + 2^-53) + AA(q) - AA(2).sqrt()).hex()`, q the truncation of sqrt(2) to 34 decimals: 7.9e-35 below the midpoint of 1 and 1 + 2^-52 | `0x1.0000000000000p+0` | `0x1.0000000000000p+0` |
| the same with q + 10^-34: 2.1e-35 above the midpoint | `0x1.0000000000000p+0` | `0x1.0000000000001p+0` |
| `float(AA(2).sqrt()).hex()` | `0x1.6a09e667f3bccp+0` | `0x1.6a09e667f3bcdp+0` |

**Comparison with inexact numbers** (rows 7, 8). Exact values are compared (`test_b104_p1.deviations.md`):
`AA(2^-1075) == RDF(0)` and `QQbar(2^1024) == CDF(RDF('inf'), 0)` are False (True in Sage, after rounding): neither pair
is equal.

**Order of `f.roots(QQbar)`** (row 9). The real roots, then the others by real part and then imaginary part, decided on the
exact numbers. For `((x-1)^2+1)*((x-1-2^-60)^2+1)` Sage 10.10 lists the roots by imaginary part first, because it takes
real parts this close as equal.

**`nearby_rational(max_error=e)`** (row 10) is within e. `RealField(3)(5/8).nearby_rational(max_error=1/13)` is `1/2` in
Sage 10.10, which is 1/8 away; Sagebrush gives `2/3`, 1/24 away, and no rational of smaller denominator is within 1/13.

**`polynomial_root`** (row 11). When the interval holds no single root of the given multiplicity, ValueError. Sage 10.10
returns a wrong number for two of them: `AA.polynomial_root((x-1)^2*(x-2), RIF(3/2,3), multiplicity=2)` is
`1.666666666666667?`, which is not a root, and `AA.polynomial_root((x-1)^2*(x-2)^2, RIF(0,3), multiplicity=2)` is
`2.000000000000000?`, though 1 is a root in the interval too.

**Periodic against symbolic continued fractions** (row 12). `continued_fraction(([1],[2])) == continued_fraction(sqrt(2))`
is True; Sage 10.10 doesn't finish.

**`0^(-1/3)`** (row 13): `test_b104_p2.deviations.md`.
