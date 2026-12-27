# Sage's Rational in NumPy's arrays: where Sagebrush answers otherwise than Sage 10.10

Names as in `test_numpy_rational.sage`: `h = 1/2`, `z = QQ(4)`, `big = QQ(2^100)`; `i` is the int64 array [1, 2, 3], `f` the float64 array [0.5, 1.5], `c` the complex128 array [1j, 2]. Errors by class.

Counted over a larger grid of 1353 rows: 66 differ (groups 1 to 6). Groups 7 to 10 are from later runs; there `b = QQ(2^63)`.

**1. `s % a`, `s ^ a`, `divmod(s, a)`: Sage refuses, we treat both sides alike (47 rows, by choice).** `a % s`, `a ^ s` and `divmod(a, s)` have an answer, and the same rule gives one for the other side: `%` 15 rows, `divmod` 14, `^` 18. In 13 of the `^` rows both refuse, with another class of error; one of those, `i ^ big`, has the array on the left.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `h % i` | TypeError | [0.5, 0.5, 0.5], float64 |
| `divmod(z, i)` | TypeError | [4, 2, 1] and [0, 0, 1], int64 |
| `z ^ i` | RuntimeError | [5, 6, 7], int64 |
| `h ^ i` | RuntimeError | TypeError |

**2. int64 values that Sagebrush's arrays do not hold yet (6 rows, not supported yet).** An int64 array here holds integers past 2^53 only where a double is exact. A value or a result that is not is refused, never rounded; also beside a float array.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.array(QQ(2^63-1))` | 9223372036854775807, int64 | NotImplementedError |
| `i + QQ(2^62)` | [4611686018427387905, ...], int64 | NotImplementedError |
| `f + QQ(2^63-1)` | [9.223372036854776e+18, ...], float64 | NotImplementedError |

**3. `np.divmod` (6 rows, not there yet).** The builtin `divmod` works.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.divmod(i, h)` | [2.0, 4.0, 6.0] and [0.0, 0.0, 0.0], float64 | AttributeError |

**4. `np.full` with a text dtype (2 rows, not right yet).** The value is written by `str` and cut, not taken as NumPy's array of it. `np.array(1/2, dtype='U3')` is right.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.full(2, 1/2, dtype='U3')` | ['0.5', '0.5'] | ['1/2', '1/2'] |
| `np.full(2, big, dtype='U3')` | ValueError | ['126', '126'] |

**5. Integers past int64, element by element as Python objects (4 rows).** The elements are what our Rational's and Python's own operators give.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `i % big` | [1, 2, 3], elements Integer | [1, 2, 3], elements int |
| `i >> big` | OverflowError | [0, 0, 0], object |
| `i << big` | OverflowError | MemoryError |
| `f * QQ(10^400)` | [inf, inf], object | OverflowError |

**6. The last digit of a complex power (1 row).** The square root of 2 is 1.41421356237309504880...; the nearest double prints as 1.4142135623730951, which is ours.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `c ** h`, second element | 1.414213562373095+0j | 1.4142135623730951+0j |

**7. `np.log` of whole numbers past int64: the same value as a float.** Sage's object loop gives the symbolic logarithm. Our Rational has no `log` method, so we give the float64 logarithm of the exact number, also where the number itself is past the doubles; a list with such a number gives a float64 array. Of a negative number it is nan, with NumPy's warning, as for any float64; Sage's is complex.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.log(b)` | log(9223372036854775808), symbolic | 43.66827237527655, float64 |
| `np.log(factorial(25)/2)` | log(7755605021665492992000000), symbolic | 57.31045804242058, float64 |
| `np.log([1/2, b])` | [log(1/2), log(9223372036854775808)], object | [-0.6931471805599453, 43.66827237527655], float64 |
| `np.log(-b)` | I*pi + log(9223372036854775808), symbolic | nan, float64 |

**8. `np.invert` and `np.float_power` of whole numbers past int64.** For Sage `~b` is the inverse of `b`; NumPy's `invert` flips bits, which a Rational has none of. `np.float_power` has no loop of objects; both refuse with a TypeError.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.invert(b)` | 1/9223372036854775808 | TypeError |

**9. Rounding whole numbers past int64 (by choice).** `np.floor` of a whole number is that number. Sage's answer for `factorial(25)/2` is another one, 35651584 too large. `np.trunc` is the same rule; Sage's Rational has no `__trunc__`.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.floor(factorial(25)/2)` | 7755605021665493027651584 | 7755605021665492992000000 |
| `np.trunc(b)` | TypeError | 9223372036854775808 |

**10. `np.exp` of a whole number past int64 (by choice).** It is the exact power of e, as Sage gives for the integer `2^63` and for `exp(b)`; Sage's Rational has no `exp` method, so its `np.exp` refuses.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.exp(b)` | TypeError | e^9223372036854775808 |
