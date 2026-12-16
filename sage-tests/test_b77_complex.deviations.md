# B77 complex arithmetic deviations from Sage 10.10

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `CC("1e200") * CC("1e200")` | `1.00000000000000e400` | `NotImplementedError` |
| `CC("1e-200") * CC("1e-200")` | `1.00000000000000e-400` | `NotImplementedError` |
| `log(RealField(7)(-2), -2)` | `(0.70 + 3.2*I)/(I*pi + log(2))` | `NotImplementedError` |
| `log(RR(-2), -2)` | `(0.693147180559945 + 3.14159265358979*I)/(I*pi + log(2))` | `(0.693147180559945 + 3.14159265358979*I)/(log(2) + I*pi)` |

CC stores binary64 components. Operations raise when a finite 53-bit
component cannot be stored exactly. The symbolic ring cannot store an
arbitrary-precision complex coefficient with its precision. Its canonical
term order places the logarithm first in the 53-bit symbolic result above.
