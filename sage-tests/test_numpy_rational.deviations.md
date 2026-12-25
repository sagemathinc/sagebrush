# Sage's Rational in NumPy's arrays: where Sagebrush answers otherwise than Sage 10.10

Names as in `test_numpy_rational.sage`: `h = 1/2`, `z = QQ(4)`, `big = QQ(2^100)`; `i` is the int64 array [1, 2, 3], `f` the float64 array [0.5, 1.5], `c` the complex128 array [1j, 2]. Errors by class.

Counted over a larger grid of 1353 rows: 66 differ.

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
