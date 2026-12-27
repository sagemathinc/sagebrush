# `E(...)` for an elliptic curve over a finite field: where Sagebrush differs from Sage 10.10

`T` is the point $(11/49 : 617/343 : 1)$ of $y^2 = x^3 + x + 3$ over $\mathbb{Q}$. Its coordinates have no residue at 7, and it reduces to the infinite point. `E` is the curve $y^2 = x^3 + x + 3$ over `GF(7)`.

| Input | Sage | Sagebrush | Why |
|---|---|---|---|
| `EllipticCurve(GF(7), [1, 4])(T)` | the infinite point of $y^2 = x^3 + x + 3$ | the infinite point of the curve asked | A point of a curve must lie on it |
| `EllipticCurve(GF(49, 'a'), [1, 3])(T)`, and the same with `[1, 4]` | the infinite point of a curve over `GF(7)` | the infinite point of the curve asked | The same |
| The point with $x = 11/49$ of $y^2 = x^3 - 20x + 2585$, given to `E` | `ArithmeticError` | `(0 : 1 : 0)` | Only the coordinates count, and they reduce to $(0 : 1 : 0)$ |
| The point $(0 : 1/7 : 1)$ of $y^2 = x^3 + 1/49$, given to `E` | `ZeroDivisionError` | `(0 : 1 : 0)` | The same |
| $(0 : 1 : 15) = (0 : 17 : 3)$ of $y^2 = x^3 + x + 1$ over `Integers(21)`, given to the same equation over `GF(5)` | `(0 : 4 : 1)` | `TypeError` | 5 does not divide 21, so there is no reduction: as numbers, the two forms of the same point give (0 : 1 : 0) and (0 : 4 : 1) |
| `E(P, 1)`, `E(P, P)` for a point `P` | the point; what follows is ignored | `TypeError` | A point isn't a coordinate |
| `E0(None, None)` for $y^2 = x^3 + x$ | `(0 : 0 : 1)` | `TypeError` | `None` isn't a number; `E(None, 0)` is a `TypeError` in both |
| `E(infinity)` | `ValueError` | `TypeError` | As for any other number that isn't zero |
| `E(x=0)` | `IndexError` | `TypeError` | Python's error for a keyword that isn't known |
| `E(K)` for a larger field, polynomial, series, fraction or quotient ring `K` the curve's field maps into | the group of points over `K` | `NotImplementedError` | Not available yet |

# Curves over `RR` and `ZZ`, and points between rings

`R` is the curve $y^2 = x^3 + 1$ over `RR`, `Z` the same over `ZZ`, `E` over `GF(5)`, and `g` the generator of the torsion subgroup over $\mathbb{Q}$.

| Input | Sage | Sagebrush | Why |
|---|---|---|---|
| `R.point([2, 3], check=False)` | `(2/3 : 1.00000000000000)` | `(2.00000000000000 : 3.00000000000000 : 1.00000000000000)` | Points are always checked, and `[2, 3]` means the affine point, as in `R([2, 3])` |
| `E.point(g)` | `TypeError` | `(2 : 3 : 1)` | As `E(g)` in both |
| `Z.point(vector([0, 0]))` | `TypeError` | `(0 : 1 : 0)` | As `Z(vector([0, 0]))` in both |
| `(0, 0, 0) in R` | `ValueError` | `False` | (0 : 0 : 0) is no point |
| `RR in R`, `R in R` | `AttributeError` | `False` | A ring or a curve is no point |
| `EllipticCurve([RR(1), RealField(24)(1)])` | the curve over `RealField(24)` | `NotImplementedError` | Curves over a real field of another precision aren't available. It gave the curve over `RR`, with digits Sage doesn't keep |
