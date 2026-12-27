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

**3. Intervals.** The logarithm of an interval below 0 is one of complex numbers in Sage, and 1 over an interval that contains 0 an infinite one: neither is there yet. The ends of `log(b)` are the nearest ones here, a unit or two further out in Sage, also in a logarithm to base 2 or 10. A logarithm to base 1, to an interval that contains 1, or to a base that isn't positive and finite is refused.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.log(np.subtract(RIF(1, 2), n))` | the third is 1.? + 3.141592653589794?*I | NotImplementedError |
| `np.true_divide(1, np.subtract(RIF(1, 2), n))` | the first is [1.0000000000000000 .. +infinity] | ZeroDivisionError |
| `RIF(4).log('2')` | [1.9999999999999995 .. 2.0000000000000005] | [2.0000000000000000 .. 2.0000000000000000] |
| `RIF(2).log(1)`, `RIF(2).log(RIF(1/2, 2))` | [-infinity .. +infinity] | ZeroDivisionError |
| `RIF(2).log(0)`, `RIF(2).log(infinity)` | 0 | NotImplementedError |
| `RIF(2).log(-2)` | 0.0464203235454082? - 0.210393624207931?*I | NotImplementedError |

**4. The imaginary part of complex numbers in an array of objects is their imaginary part.** The NumPy in Sage 10.10 (2.4) gives zeros for every array of objects, and the array itself as its real part; NumPy 2.5.1 gives the parts, as we do.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.imag(np.array([CC(1, 2), pi], dtype=object))` | [0, 0] | [2.00000000000000, 0] |

**5. A sample of `linspace` past 2^53 for uint64** is computed in doubles, as NumPy does for its own numbers.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.linspace(b, b - 1, 3, dtype=np.uint64)[2]` | 9223372036854775807 | 9223372036854775808 |

**6. Single numbers.** `np.real` and `np.imag` of one element are its part here; in Sage they are the element's method, not called. The sign of a complex multiple of `I` is the one of the symbolic order here, as Sage gives it for `np.sign(SR(CC(0, 2)))`. The numbers of RR and RDF count as Python floats beside a float32 here, as numbers of float64 in Sage.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.imag(ComplexField(100)(1, 2))` | a bound method | 2.0000000000000000000000000000 |
| `np.sign(np.multiply(1.5r, I))` | 1j, complex128 | 1 |
| `np.reciprocal(np.true_divide(1.5r, infinity))` | -9223372036854775808 | ZeroDivisionError |
| `np.true_divide(RR(2), np.float32(1.5))` | 1.3333333333333333, float64 | 1.3333334, float32 |
| `np.float64(2) // CDF(3)` | TypeError | 0.6666666666666666 |
| `RDF(0.5) ** QQbar(4)` | 0.0625 in CDF | 0.0625 in RDF |
| `3/4 % AA(3)` | 0 | TypeError |

**7. `+ - * / // % **` between a NumPy array of floats, integers or complex numbers and one exact or high-precision number** are refused; `np.add`, `np.subtract`, `np.multiply` and `np.true_divide` of the same operands answer.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.array([1.5r, 2.5r]) * pi` | [1.5*pi, 2.5*pi], object | TypeError |
| `np.fft.fft([1.0r, 2.0r]) + RealField(100)(2)` | [(5+0j), (1+0j)], object | TypeError |
