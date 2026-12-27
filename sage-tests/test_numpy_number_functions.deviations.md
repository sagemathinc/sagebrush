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
