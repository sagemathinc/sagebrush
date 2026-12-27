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
