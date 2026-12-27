# NumPy's functions of Sage's numbers: where Sagebrush answers otherwise than Sage 10.10

Beside `test_numpy_rational.deviations.md` and `test_numpy_rational_scalars.deviations.md`, which hold too. Names as in `test_numpy_number_functions.sage`: `b = QQ(2^63)`, `g = GF(5)(4)`. Errors by class.

**1. `np.linspace` with an end that is an integer past int64 is exact (by choice).** Sage computes the samples between in doubles and puts the end itself, an exact number, behind them. Ours are the Rationals. Without such an end both give float64.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.linspace(QQ(1), b, 3)` | [1.0, 4.611686018427388e+18, 9223372036854775808], object | [1, 9223372036854775809/2, 9223372036854775808], object |

**2. `np.isclose` with Sage's own `infinity` (not there yet).** Beside `float("inf")` it answers False.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.isclose([QQ(0)], infinity)` | TypeError | NotImplementedError |

**3. Functions of an element that has no such method.** Of an element of a finite ring they are refused, as in Sage: its float is no value of it. In a few of them the class of the error differs. Of a real number (a Decimal, `sqrt(2)`, `pi`) they give the float64 number, as before; Sage's is symbolic, or a TypeError for a Decimal.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.hypot(g, 1)`, `np.arctan2(g, 1)`, `np.logical_xor(g, 1)` | AttributeError | TypeError |
| `np.absolute(g)` | ArithmeticError | TypeError |
| `np.log([g, 1])` | [2, 0], the discrete logarithm and log(1) | TypeError |
| `np.exp(pi)` | e^pi, symbolic | 23.140692632779267, float64 |
| `np.sqrt(sqrt(2))` | 2^(1/4), symbolic | 1.189207115002721, float64 |
| `np.sqrt([Decimal(2)])` | TypeError | [1.4142135623730951], float64 |
| `np.maximum([1, 2], Decimal(2))` | TypeError | [Decimal('2'), 2], object |

`np.linalg.norm([b, b])` is of the same kind: 9223372036854775808*sqrt(2) in Sage, 1.3043817825332783e+19 as a float64 here.

**4. `np.reciprocal` of an integer 0 (by choice).** 0 has no reciprocal. Sage prints what NumPy's loop leaves, the least int64 or int32 (0 for int8 and int16), with a warning. In a session of Sage's we raise ZeroDivisionError, as `1/0` does. Under `np.errstate(divide="raise")` it is the FloatingPointError asked for, as in Sage. Under `np.errstate(divide="ignore")`, and where `where=` or `out=` is given, the answer is 0 for every integer type, as in Python mode, which is unchanged.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `np.reciprocal([QQ(0)])` | [-9223372036854775808], int64 | ZeroDivisionError |
| `np.reciprocal(np.array([0, 2], dtype=np.int8))` | [0, 0], int8 | ZeroDivisionError |
