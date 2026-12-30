# test_b77_complex: deviations from Sage 10.10

Lines of `test_b77_complex.out` that are Sagebrush's; every other line is Sage's.

Each part of a value is here the exact value rounded once to the field's precision (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). Sage rounds inside the computation too, so its last digits, or a part that should be 0, can be off.

With a zero base or divisor the size of the value is known and its direction isn't: `+infinity + NaN*I`, and $0^0 = 1$, $0^w = 0$ for a $w$ with a positive real part (same section). Sage gives `NaN + NaN*I`; for a power of CDF's 0 to an element of RDF or CDF its C library's value.

At an infinite point the value is the limit where there is one, as in C99's Annex G (same section).

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 1 | `9 complex zero exponent 53 NaN NaN` | `9 complex zero exponent 53 1 +0` |
| 2 | `9 complex positive exponent at zero 53 NaN NaN` | `9 complex positive exponent at zero 53 +0 +0` |
| 4 | `9 rational zero exponent 53 NaN NaN` | `9 rational zero exponent 53 1 +0` |
| 5 | `9 negative integer at zero 53 NaN NaN` | `9 negative integer at zero 53 +inf NaN` |
| 6 | `9 finite complex exponent 53 -3 2251799813685249/562949953421312` | `9 finite complex exponent 53 -3 4` |
| 8 | `9 finite negative integer exponent 53 -4323455642275677/36028797018963968 -1441151880758559/9007199254740992` | `9 finite negative integer exponent 53 -1080863910568919/9007199254740992 -5764607523034235/36028797018963968` |
| 9 | `9 coarse real exponent 5 -25/8 31/8` | `9 coarse real exponent 5 -3 4` |
| 11 | `9 integer exponent seven 7 -99/512 31/64` | `9 integer exponent seven 7 -97/512 123/256` |
| 12 | `10 both NaN 53 NaN NaN` | `10 both NaN 53 -inf +inf` |
| 16 | `14 rounded products 7 +0 2` | `14 rounded products 7 -1/1024 2` |
| 19 | `15 2-bit sin 2 1 1/2` | `15 2-bit sin 2 3/2 3/4` |
| 20 | `15 2-bit cos 2 3/4 -3/4` | `15 2-bit cos 2 3/4 -1` |
| 21 | `15 2-bit exp 2 -1 3` | `15 2-bit exp 2 -1 2` |
| 22 | `15 7-bit log 7 45/128 101/128` | `15 7-bit log 7 89/256 101/128` |
| 24 | `15 rounded hyperbolic factor 24 6472149/4194304 -0` | `15 rounded hyperbolic factor 24 12944299/8388608 -0` |
| 31 | `15 exp of infinite real 53 +inf NaN` | `15 exp of infinite real 53 +inf +0` |
| 32 | `15 sin of infinite imaginary 53 NaN +inf` | `15 sin of infinite imaginary 53 +0 +inf` |
| 33 | `16 decimal divisor 53 9007199254740991/9007199254740992 9007199254740991/4503599627370496` | `16 decimal divisor 53 1 2` |
| 34 | `16 coarse divisor 5 7/16 11/128` | `16 coarse divisor 5 7/16 5/64` |
| 36 | `16 zero divisor 53 NaN NaN` | `16 zero divisor 53 +inf NaN` |
| 37 | `16 infinite divisor 53 NaN NaN` | `16 infinite divisor 53 +0 +0` |

## B77 complex arithmetic deviations from Sage 10.10

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `log(RealField(7)(-2), -2)` | `(0.70 + 3.2*I)/(I*pi + log(2))` | `NotImplementedError` |
| `log(RR(-2), -2)` | `(0.693147180559945 + 3.14159265358979*I)/(I*pi + log(2))` | `(0.693147180559945 + 3.14159265358979*I)/(log(2) + I*pi)` |

The symbolic ring cannot store an
arbitrary-precision complex coefficient with its precision. Its canonical
term order places the logarithm first in the 53-bit symbolic result above.
