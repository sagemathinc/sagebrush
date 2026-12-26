# Integers past int64 in NumPy: where Sagebrush answers otherwise than Sage 10.10

Names as in `test_numpy_large_integers.sage`: `A = 2^63`, `C = 2^65`, `E = -2^63-1`, `G = 10^400`; `P = int(2)^64`, `U = int(2)^63`.

**1. Functions that Sage's Integer has no method for: Sage refuses, we give the number.** For Sage the array is one of objects, and `np.sin`, `np.log2`, `np.isnan` and the like find no such method in an Integer. A double holds these numbers, or rounds them as any float64 array does, so we compute. The same holds for a list with a large integer and other numbers, whose `np.exp`, `np.log` and `np.sqrt` Sage refuses too. Refused with Sage's TypeError where the float64 number would be wrong: any integer past the doubles, and the sine, cosine and tangent of one that a double doesn't hold exactly.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.sin(A)` | TypeError | 0.9999303766734422, float64 |
| `np.log2(C)` | TypeError | 65.0, float64 |
| `np.isfinite(A)` | TypeError | True |
| `np.log([A, 1])` | TypeError | [43.66827237527655, 0.0], float64 |
| `np.isclose(A, A)`, `np.histogram([A, 1])` | TypeError | computed in float64 |
| `np.sin(E)`, `np.log10(G)` | TypeError | TypeError |

**2. Rounding (by choice).** `np.floor` and `np.ceil` of an integer are that integer. Sage rounds it to a double first.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.floor(E)` | -9223372036854775808 | -9223372036854775809 |
| `np.floor(G)` | OverflowError | G |
| `np.trunc(A)` | TypeError | 9223372036854775808 |

**3. The logarithm and the root of a negative integer: written otherwise.**

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.log(E)` | I*pi + log(9223372036854775809) | log(-9223372036854775809) |
| `np.sqrt(E)` | 3*sqrt(-1024819115206086201) | 3*I*sqrt(1024819115206086201) |

**4. Beside floats: the same numbers, in a float64 array.** Sage's array is one of objects, each a float.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.array([1., 2.]) * A` | [9.223372036854776e+18, 1.8446744073709552e+19], object | the same, float64 |
| `np.add(A, np.array([1.5, 2.5]))` | [9.223372036854776e+18, 9.223372036854776e+18], object | the same, float64 |
| `np.array([1., 2.]) * 10^400` | [inf, inf], object | OverflowError: the product is not infinite |
| `x = np.array([1., 2.]); x += A` | TypeError: no cast from objects to float64 | [9.223372036854776e+18, 9.223372036854776e+18] |
| `np.linspace(0, A, 3)` | [0, 4611686018427387904, 9223372036854775808], object | the same as floats, float64 |
| `np.median([A, 1])` | 9223372036854775809/2 | 4.611686018427388e+18 |
| `np.linalg.norm([A, 1])` | sqrt(85070591730234615865843651857942052865) | 9.223372036854776e+18 |

**5. Python's int in a Sage session.** Here Python's `int` and Sage's Integer are one type, so `int(2)^63` follows Integer's rule. In a Python program NumPy's own rule holds: uint64 up to $2^{64} - 1$, an object past it.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.array([U])` | uint64 | object |
| `np.square(U)`, `np.sum([U, U])` | 0, uint64 | 85070591730234615865843651857942052864 and 18446744073709551616 |
| `np.exp(P)`, `np.log(P)` | TypeError | e^18446744073709551616, log(18446744073709551616) |
| `np.array([P, 3], dtype=object) / int(2)` | [9.223372036854776e+18, 1.5], object | [9223372036854775808, 3/2], exact |
| `np.reciprocal(P)` | 5.421010862427522e-20 | 1/18446744073709551616 |

**6. `np.invert(A)`.** NumPy's `invert` flips the bits: -9223372036854775809. Sage's is 1/9223372036854775808, since `~` of an Integer is its inverse.
