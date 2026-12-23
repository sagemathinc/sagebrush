# test_mpoly_mixed_rules: recorded deviations from Sage 10.10

Every line of test_mpoly_mixed_rules.out is Sage 10.10's output. The cases below are left out of the file because Sagebrush answers them differently. `test/mpoly-deviations.test.ts` pins Sagebrush's answers.

**Membership of a polynomial over GF(7) in an ideal over ZZ (Sage's answer is not that of an ideal).** With `s = GF(7)['x,y'].0`, Sage lifts the coefficients to 0..6, so `k*s in ZZ['x,y'].ideal(2*x)` is `True` for k = 0, 2, 4, 6 only: `2*s` and `6*s` are in and their sum `8*s = s` is not. No ring map goes from GF(7) to ZZ. Sagebrush answers `False`, as before.

**Quotient rings of ZZ[x, y].** With `q = ZZ['x,y'].quotient([2*x])`, Sage says `q(-x) == q(x)` is `False`, although `x - (-x) = 2*x` is in the ideal. Sagebrush keeps each element in a unique normal form (coefficients in `(-c/2, c/2]`), so it is `True`, and `-q.0` is printed `xbar`. `I.reduce(f)` itself keeps `-x` modulo `2*x`, as Sage does.

**Term order of a new common ring.** `QQ[x, y]` and `ZZ[x, y, z]`, both `lex`, meet in `QQ[x, y, z]`. Sage gives it the order `degrevlex`, Sagebrush keeps `lex`, the order of both. (With different orders both raise a `TypeError`.)

**A univariate denominator.** `y/QQ['x'].0` for `y` in `QQ['x,y']` is in `Frac(QQ[x])[y]` in Sage and in `Frac(QQ[x, y])` in Sagebrush, which contains it; the value is the same. Over different characteristics (`y/GF(7)['x'].0`) Sagebrush raises a `TypeError`.

**Bases over Z/n in a local order when a leading coefficient is no unit (refused).** `PolynomialRing(Zmod(4),'x,y',order='neglex').ideal(2)` has the basis `[2]` in Sage. Sagebrush raises a `ZeroDivisionError`, as before, for its basis, `is_one` and membership.

**Bases over ZZ in a local order (partly refused).** They are computed for principal ideals and for homogeneous ones, and when a generator is a unit. For a principal ideal the generator is the basis, since the leading term of a product is the product of the leading terms. In a homogeneous ideal every reduction stays within one degree. Other ideals, and membership in an inhomogeneous one, raise a `NotImplementedError`.

**Reducing by an ideal over a smaller ring.** For `f` over QQ and `I` over ZZ, `f.reduce(I)` in Sagebrush is the normal form modulo the ideal that I generates over QQ. `QQ['x,y'].0.reduce(ZZ['x,y'].ideal(x+2, x+5))` is 0, as 3 is a unit there; Sage gives `-5`.

**Division with remainder by a real or complex constant (refused).** `x.quo_rem(RDF(2))` and `x % RDF(2)` are a `TypeError` in Sage too. Sagebrush raises it also for `divides` (a `NotImplementedError` in Sage), and `lcm` (an `AttributeError` in Sage). `x // RDF(2)` is `0.5*x` in both, and Sagebrush gives `x // RR(2)` as well.

**Normalization of a gcd over a number field.** Sagebrush's is monic. Sage's depends on the operands: over `QuadraticField(2)`, `2*x + 1` with itself gives `2*x + 1`, and with `(2*x + 1)*(y + 2)` gives `4*x + 2`. In both, gcd times lcm is the product.

**Order: a number beside a polynomial keeps the polynomial's term order.** In `PolynomialRing(ZZ,'x,y',order='neglex')`, where `1 > x`, `x < 1` is `True`, and so is `x < 1/2` in Sagebrush. Sage moves both to a `degrevlex` ring over QQ, so there `x < 1/2` is `False`. Two coefficients outside the prime field, such as those of `z*x` and `(z+1)*x` over GF(9), have no order and raise a `TypeError`; Sage says `z*x < (z+1)*x` and also `(z+1)*x < z*x`.
