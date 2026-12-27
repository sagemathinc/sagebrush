# Integers past int64 in NumPy: where Sagebrush answers otherwise than Sage 10.10

Names as in `test_numpy_large_integers.sage`: `A = 2^63`, `C = 2^65`, `E = -2^63-1`, `G = 10^400`; `P = int(2)^64`, `U = int(2)^63`.

**1. Functions that Sage's Integer has no method for: Sage refuses, we give the number.** For Sage the array is one of objects, and `np.sin`, `np.log2`, `np.isnan` and the like find no such method in an Integer. A double holds these numbers, or rounds them as any float64 array does, so we compute. (`np.exp`, `np.log` and `np.sqrt` are different: an Integer has these methods, so an array of objects, also one of large and small integers together, gives each element's own exact answer in both. An element whose type has no such method, for which Sage refuses the whole array, gives its float64 value here, and a Rational its exact `exp`.) Refused with Sage's TypeError where the float64 number would be wrong: any integer past the doubles, and the sine, cosine and tangent of one that a double doesn't hold exactly.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.sin(A)` | TypeError | 0.9999303766734422, float64 |
| `np.log2(C)` | TypeError | 65.0, float64 |
| `np.isfinite(A)` | TypeError | True |
| `np.isclose(A, A)`, `np.histogram([A, 1])` | TypeError | computed in float64 |
| `np.sin(E)`, `np.log10(G)` | TypeError | TypeError |
| `np.exp([A, 1/2])` | TypeError | [e^9223372036854775808, sqrt(e)], object |
| `np.log([A, float(1.5)])` | TypeError | [log(9223372036854775808), 0.4054651081081644], object |

**2. Rounding (by choice).** `np.floor` and `np.ceil` of an integer are that integer. Sage rounds it to a double first.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.floor(E)` | -9223372036854775808 | -9223372036854775809 |
| `np.floor(G)` | OverflowError | G |
| `np.trunc(A)` | TypeError | 9223372036854775808 |

**3. Logarithms, roots and powers of e: the same number, written otherwise.**

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.log(E)` | I*pi + log(9223372036854775809) | log(-9223372036854775809) |
| `np.sqrt(E)` | 3*sqrt(-1024819115206086201) | 3*I*sqrt(1024819115206086201) |
| `np.log([A, 4])` | [log(9223372036854775808), 2*log(2)] | [log(9223372036854775808), log(4)] |
| `np.exp([A, -1])` | [e^9223372036854775808, e^(-1)] | [e^9223372036854775808, 1/e] |

**4. Beside floats: the same numbers, in a float64 array.** Sage's array is one of objects, each a float.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.array([1., 2.]) * A` | [9.223372036854776e+18, 1.8446744073709552e+19], object | the same, float64 |
| `np.add(A, np.array([1.5, 2.5]))` | [9.223372036854776e+18, 9.223372036854776e+18], object | the same, float64 |
| `np.array([1., 2.]) * 10^400` | [inf, inf], object | OverflowError: the product is not infinite |
| `x = np.array([1., 2.]); x += A` | TypeError: no cast from objects to float64 | [9.223372036854776e+18, 9.223372036854776e+18] |
| `np.linspace(A, A + 1, 4)` | the inner points rounded: [9.223372036854776e+18, 9.223372036854776e+18, 9.223372036854776e+18, 9223372036854775809], object | exact: [9223372036854775808, 27670116110564327425/3, 27670116110564327426/3, 9223372036854775809], object |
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

**7. `np.average(..., returned=True)` of objects: Sage refuses, we give the tuple.** NumPy asks the sum of the weights for its shape, which a Python number or an Integer doesn't have; so NumPy 2.5.1 refuses object arrays in a Python program too. The average and the sum of the weights are both right numbers. The same holds without `weights=`: there the second is the count of the elements averaged (`np.average(np.array([[1, 2], [3, 4]], dtype=object), axis=1, returned=True)` gives [1.5, 3.5] and [2.0, 2.0]; NumPy: AttributeError).

Two more right numbers that NumPy 2.5.1 refuses in a Python program: `np.std` of Fractions (NumPy: TypeError, a Fraction has no `sqrt`; here the float64 root), and `np.ptp` of object arrays with integers past int64 (NumPy: OverflowError; here the exact difference).

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.average([A, 1], weights=[1, 2], returned=True)` | AttributeError | (9223372036854775810/3, 3) |
