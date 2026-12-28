# Polynomials with rounded coefficients beside series: differences from Sage 10.10

**Wrong in Sage, right here**
- Variables in another order: with `X` the x of `RR['x,y']` and `V = RR['y,x'][['t']]`, Sage takes the variables by their place, so that `V(X)` is `y` and `X*V.gen()` is `y*t`. Here x stays x: `V(X)` is `x` and `X*V.gen()` is `x*t`. With the x of `QQ['x,y']`, `V(x)` is `x` and `x*V.gen()` a TypeError.

**Refused here, answered in Sage**
- A series in x beside polynomials in several variables with an x among them, over rounded or algebraic numbers (`RR[['x']].gen()` times the y of `RR['x,y']`): NotImplementedError. Sage reads the two x as one.
- Polynomials in several variables over `Qp` or `Zp`, and p-adic polynomials beside `QQ['x,y']` or `QQ['y']['x']`.
- The x of `RR['y']['x']` beside series over `k['x']` for a ring k of rounded numbers; fractions over `RR['y']['x']`; polynomials over `RIF`.
- The y of `Frac(QQ['x'])['y']` in sums and products beside series over `RR['x,y']` (its conversion is as in Sage).
- The x of `Frac(GF(7)['x'])` as an element of `QQ['x,y'][['t']]`: a TypeError. Sage gives x there, and a TypeError itself over most other rings.

**Answered here, refused in Sage**
- An element of `QQ['z']['x']` converted into `RR['x,y,z'][['t']]`, and one of `RR['z']['x']` beside a series over `RR['x,z']`: Sage has a TypeError.
- $(1+t)/x$ with the x of `Frac(QQ['y'])['x']` over the sparse `RR['x']` is `1/x + 1/x*t`; Sage stops with a RuntimeError.

**Printing**
- The sum of p-adic polynomials with different precisions can leave out a term `O(5^n)` that Sage prints.

**The ring's name**
- Sagebrush has no sparse polynomials over `QQbar` and `AA`: `PolynomialRing(QQbar, 'x', sparse=True)` is `QQbar['x']`. Beside series over a sparse `RR['x']` or `CC['x']` its elements therefore meet them in a dense ring, where Sage has a sparse one. The values are the same.

## Right on master before, to be repaired after this change (#26374)

- Membership among nested fraction fields, with `F = Frac(QQ['x'])`, `Z = Frac(ZZ['x'])`. Sage True, here False: elements of `F['z,y']` in series over `F['y,z']`, of `Frac(QQ['x']['y'])` in Laurent series over `F['y,z']`. Sage False, here True: elements of `F['y']` in power series over `Z['y']`, of `Frac(QQ['x,y'])` in power series over `Frac(QQ['x']['y'])`, some constants in Laurent series over `Frac(RR['x'])`.
- Membership with no field of fractions: `z` of `QQ['z']['x']` in `RR['z'][['t']]` is True here, False in Sage.
- Conversion: with `F = Frac(RDF['x'])['z']` and `V = PowerSeriesRing(Frac(RR['x,z']), 't')`, `V(F.gen())` is `z` here and `1.00000000000000*t` in Sage, and `V(F.gen()/F.base_ring().gen())` is a TypeError here. The same for `CDF` with `CC` and `RR` with `RDF`.
