# NumPy's functions of Sage's numbers: differences from Sage 10.9

Sage's answers here are those of Sage 10.9 with NumPy 2.5.4. An older NumPy answers `np.isreal` otherwise: with 2.4.4 it's True for every element of an array of objects, so also for both in `np.isreal([1.0, pi])`.

## `np.isreal` and `np.iscomplex`

They answer by the number's value, the same alone, in a list and in an array of objects. In Sage the answer for one number can differ between the three:

| Numbers | Sage 10.9: alone, in a list, in an array of objects | Sagebrush, all three |
|---|---|---|
| `np.isreal` of `2`, `1/2`, `1.0`, `RDF(1.5)`, `CC(1, 0)`, `CDF(1, 0)` | False, True, False | True |
| `np.isreal` of `RealField(100)(2)`, `ComplexField(100)(1, 0)` | False, False, False | True |
| `np.iscomplex` of `CC(0, 1)`, `CDF(0, 1)` | True, True, False | True |
| `np.iscomplex` of `ComplexField(100)(1, 1)` | False, False, False | True |
| both of `pi`, `sqrt(2)`, `I` | False, False, False | refused, a NotImplementedError |
| `np.isreal(oo)`; `np.iscomplex(oo)` | True; False | refused, a NotImplementedError |

In a list with `pi`, `I` or `oo`, which NumPy makes an array of objects, Sage's answers are those of the last column: `np.isreal([1.0, pi])` is `[False, False]` there. Sagebrush refuses the whole list.

Other numbers that aren't integers, rationals or floating-point numbers are refused as `pi` is. In Sage `np.isreal(GF(5)(2))` is True and `np.iscomplex(GF(5)(2))` False; of `QQbar(2).sqrt()`, `RIF(1)` and `1.0 + 0*I` both are False.

## `np.emath`

The functions of `np.emath` answer integers, rationals and the numbers of `RR`, `RDF`, `CC` and `CDF`. Every other number of Sage's is refused with a NotImplementedError, alone, in a list and in an array. Sage answers many of these:

| | Sage 10.9 |
|---|---|
| `np.emath.sqrt` of `pi`, `sqrt(2)`, `I`, `oo`, `-oo` | `sqrt(pi)`, `2^(1/4)`, `sqrt(I)`, `+Infinity`, `infj` |
| `np.emath.log` of `pi`, `sqrt(2)`, `I`, `-oo` | `log(pi)`, `log(sqrt(2))`, `1/2*I*pi`, `(inf+3.141592653589793j)` |
| `np.emath.log(oo)`; `np.emath.arcsin` of `pi`, `sqrt(2)`, `I` | a TypeError |
| `np.emath.arcsin` of `oo`, `-oo` | `(1.5707963267948966+infj)`, `(-1.5707963267948966+infj)` |
| `sqrt`, `log`, `arcsin` of `RealField(100)(1)` | the answer with 100 bits |
| `np.emath.sqrt(1.0 + 0*I)`, `np.emath.log(1.0 + 0*I)` | `(1+0j)`, `0j` |
| `sqrt`, `log` of `[pi, 3, 4]` | `[sqrt(pi), sqrt(3), 2]`, `[log(pi), log(3), 2*log(2)]` |

The other functions of `np.emath` haven't been compared with Sage for these numbers.

## `np.asarray_chkfinite`

It raises its ValueError for each infinity or NaN among Sage's numbers, in the real and in the imaginary part. Sage does so for `CC(1, oo)`, but gives back `oo`, `[1.0, oo]`, `ComplexField(100)(1, oo)` and `[CC(1, float('inf')), pi]` as arrays of objects. Only these five have been compared with Sage.

Pinned by `test/numpy-isreal-sage.test.ts`.
