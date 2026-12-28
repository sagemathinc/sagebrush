# Polynomials with rounded coefficients beside series: differences from Sage 10.10

**Wrong in Sage, right here**
- Variables in another order: with `X` the x of `RR['x,y']` and `V = RR['y,x'][['t']]`, Sage takes the variables by their place, so that `V(X)` is `y` and `X*V.gen()` is `y*t`. Here x stays x: `V(X)` is `x` and `X*V.gen()` is `x*t`. With the x of `QQ['x,y']`, `V(x)` is `x` and `x*V.gen()` a TypeError.

**Refused here, answered in Sage**
- A series in x beside polynomials in several variables with an x among them, over rounded or algebraic numbers (`RR[['x']].gen()` times the y of `RR['x,y']`): NotImplementedError. Sage reads the two x as one.
- Polynomials in several variables over `Qp` or `Zp`, and p-adic polynomials beside `QQ['x,y']` or `QQ['y']['x']`.
- The x of `RR['y']['x']` beside series over `k['x']` for a ring k of rounded numbers; fractions over `RR['y']['x']`; polynomials over `RIF`.

**Answered here, refused in Sage**
- An element of `QQ['z']['x']` converted into `RR['x,y,z'][['t']]`, and one of `RR['z']['x']` beside a series over `RR['x,z']`: Sage has a TypeError.

**Printing**
- The sum of p-adic polynomials with different precisions can leave out a term `O(5^n)` that Sage prints.
