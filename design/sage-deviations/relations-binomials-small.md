# Relations, binomials and small functions: differences from Sage 10.10

**Arithmetic on inequalities**
- A negative factor or divisor turns an inequality round, and so does `c - (a < b)`: `(x<3)*(-2)` is `-2*x > -6` (Sage: `-2*x < -6`).
- Where the direction isn't known, a ValueError says so: a factor `y` of unknown sign, a zero factor, a power, `oo` or `I`, the product of two inequalities. Sage prints a relation that can be false.
- `!=` is kept by addition of a number, by a nonzero factor and by a positive odd power. The sum of two `!=`, an even power, a factor `y` or 0 are ValueErrors: `(x!=3)+(x!=1)` would say `2*x != 4`, false at x = 2, and `(x!=3)^2` would say `x^2 != 9`, false at x = -3.

**Binomials**
- A lower argument that is a whole number counts as one in every ring: `binomial(x, SR(2.0))` is the falling product (Sage: TypeError). A lower argument of `AA` or `QQbar` that isn't a whole number is a ValueError (Sage leaves the call).
- `binomial(CDF(3,1), 3)` is rounded once from the exact 5/3*I: 1.6666666666666667*I (Sage: 1.6666666666666665*I).
- `binomial(oo, k)` is `+Infinity` in the symbolic ring for whole k > 0 (Sage: the infinity ring); for k = 0, k < 0 and fractions it is refused.
- `binomial(RR('NaN'), 3/2)` is NaN (Sage leaves the call).

**Dirichlet characters**
- The order of a power `z^Mod(1,2)` follows from its value at the generator: with z the generator of `DirichletGroup(7)` it is 6 (Sage: 2).

**Newton polygons**
- `newton_slopes(p)` lists +Infinity once for each root 0, the valuation of 0 (Sage: TypeError).

**Polygons and polars**
- `polytopes.regular_polygon` over RDF chooses its own order of the vertices, and prints all digits. `bounding_box()` gives its bounds as floats, (-1.0, -1.0), where Sage gives whole numbers for the square.
- `volume(measure=...)` of a regular polygon refuses every measure but the ambient one in words (a `NotImplementedError`; Sage needs an optional program for 'induced_lattice' and has a `TypeError` for an unknown name).
- For an irrational polygon over `ZZ` or `QQ` the TypeError doesn't name a coordinate.

**Tables**
- `table(..., align='center')` puts the odd space on the other side, and a frame around a single header row ends in a single line.
- `t.options(frame=True, header_row=1)`, a call that ends in a `TypeError`, changes no option. Sage has set `frame` by then.

**Expressions**
- `SR(4/2).pyobject()` is an Integer (Sage: a Rational); `pi.pyobject()` is a TypeError (Sage: the constant).
