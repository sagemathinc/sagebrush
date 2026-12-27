# The steps after a ufunc of Sage's exact numbers: where Sagebrush answers otherwise than Sage 10.10

Beside `test_numpy_number_functions.deviations.md`, which holds too. Here `n = np.array([1, 2, 3])`, `t = np.array([0.0r, 0.5r, 1.0r])` and `b = 2^63`. Symbolic answers are compared by value: `sqrt(sqrt(2))` here is `2^(1/4)` in Sage, `abs(pi + 1)` is `pi + 1`.

**1. exp, log and sqrt of a Rational among other numbers are exact (by choice).** Sage's Rational has no method `exp`.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.exp(np.true_divide(1, [pi, 2]))` | TypeError | [e^(1/pi), sqrt(e)], object |

**2. Sage's `infinity` is symbolic here**, an element of its own ring in Sage, without these methods.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.arctan(np.add(n, infinity))` | TypeError | [1/2*pi, 1/2*pi, 1/2*pi], object |
| `np.floor_divide(np.true_divide(n, infinity), 2)` | [0, 0, 0], object | TypeError |

**3. Intervals.** The logarithm of an interval below 0 is one of complex numbers in Sage, and 1 over an interval that contains 0 an infinite one: neither is there yet. The ends of `log(b)` are the nearest ones here, a unit or two further out in Sage; `RIF(1, 1).log()` prints its upper end 0 without the minus sign.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.log(np.subtract(RIF(1, 2), n))` | the third is 1.? + 3.141592653589794?*I | NotImplementedError |
| `np.true_divide(1, np.subtract(RIF(1, 2), n))` | the first is [1.0000000000000000 .. +infinity] | ZeroDivisionError |

**4. The imaginary part of complex numbers in an array of objects is their imaginary part.** The NumPy in Sage 10.10 (2.4) gives zeros for every array of objects, and the array itself as its real part; NumPy 2.5.1 gives the parts, as we do.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.imag(np.array([CC(1, 2), pi], dtype=object))` | [0, 0] | [2.00000000000000, 0] |

**5. A sample of `linspace` past 2^53 for uint64** is computed in doubles, as NumPy does for its own numbers.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.linspace(b, b - 1, 3, dtype=np.uint64)[2]` | 9223372036854775807 | 9223372036854775808 |

**6. A Python float to the power of an element of a quadratic field** is an element of RDF here, a Python float in Sage. The numbers are the same; `%` has no meaning in RDF, in Sage neither.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.mod(np.power(t, QuadraticField(2, "a").gen()), 2)[1]` | 0.3752142272464818 | TypeError |
