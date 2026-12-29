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

`change_weierstrass_model` and `short_weierstrass_model` over `RR` take the exact values of the coefficients, change the variables over $\mathbb{Q}$ and round each new coefficient once. Sage rounds in every step. Below, `S` is `EllipticCurve(RR, [1, 1])`.

| Input | Sage | Sagebrush | Why |
|---|---|---|---|
| `EllipticCurve(RR, [0, -r^3]).change_weierstrass_model(1, r, 0, 0)` for `r = RR('1.1')`, the last coefficient | `0.000000000000000` | `-8.26005930321116e-17` | `r^3` is rounded, and this is the difference from the exact cube. Other last digits can differ in the same way |
| `S.change_weierstrass_model(1, 10^20, 0, 0)` | `ArithmeticError` | the curve | The new curve isn't singular; only the discriminant computed from its rounded coefficients is 0 |
| `S.change_weierstrass_model(2, 2^53 + 1, 0, 0)`, its `discriminant()` and `j_invariant()` | `-5.92855496895059e79`, `-0.000000000000000` | `-0.121093750000000`, `222.967741935484` | $-496/2^{12}$ and $6912/31$ are the exact values. Where the discriminant computed from the rounded coefficients is 0, both are taken from the exact curve |
| `S.change_weierstrass_model(1, r, 0, 0)` for `r` in another real field, in `CC`, `AA` or symbolic | a curve over the common ring | `TypeError` | Curves over those rings aren't available |

# `elliptic_exponential` and `height_pairing_matrix()`

`elliptic_exponential(z)` takes the number `z` as it is stored and rounds each coordinate once from a longer computation. `E` is $y^2 = x^3 - 13x + 37$, `H` is `11a`, `L` the period lattice of `E`.

| Input | Sage | Sagebrush | Why |
|---|---|---|---|
| `E.elliptic_exponential(100.3)` | `(8.34115560070174 : 22.5588087031422 : 1.00000000000000)` | `(8.34115560070070 : 22.5588087031377 : 1.00000000000000)` | The value for the stored `z`; Sage gives the same digits at 500 bits. Its 53-bit computation loses digits as `z` grows, and now and then the last one for a small `z` |
| `H.elliptic_exponential(1e20)` | the point at infinity | `(4.55714584225110 : 2.42435396681566 : 1.00000000000000)` | The same; $10^{20}$ is no lattice point |
| `E.elliptic_exponential(1e-20)` | the point at infinity | `(1.00000000000000e40 : -1.00000000000000e60 : 1.00000000000000)` | The same. A nonzero lattice point up to its last bits, as `L.basis()[0]`, gives infinity in both |
| `E.elliptic_exponential(z)` for `z` in `CC` or `RealField(100)` | a point over that field | `NotImplementedError` | Curves over those fields aren't available. `L.elliptic_exponential(z, to_curve=False)` gives the numbers. A `z` in `CC` with imaginary part 0 is taken as a real number |
| `E.height_pairing_matrix()` | for the basis `(-4 : 5 : 1), (-3 : 7 : 1)` | for the basis `E.gens()` gives here | Another basis of the same group; the determinant is the same |
| `L.elliptic_exponential(CC(2.4, 1e-12), to_curve=False)`, `L` of $y^2 = x^3 + 1$ | the first number has imaginary part `1.50444191609686e-12` | `1.50444199249107e-12` | A small part beside a large one has all its digits here: it is $\wp'(2.4) \cdot 10^{-12}$ |
| `z` with real part 0, `to_curve=False` | for $y^2 = x^3 + 15x + 30$ and $z = 1.3i$: `8.23993651088983e-18` | `0.000000000000000` | It is 0 by the symmetry of the curve |
