# Symbolic equalities of logarithms

Sagebrush proves zero for constant linear forms in principal logarithms
using Baker's theorem. Sage 10.10 sometimes returns `False` for both
`x.is_zero()` and `bool(x == 0)` on these zeros. The symbolic equation
itself stays an equation. The tests pin the following differences.

* For positive algebraic `a,b`, `log(a*b)-log(a)-log(b)` vanishes. This
  includes `a=2,b=3`, larger coprime factors, and multiplication by
  algebraic coefficients, whether distributed or factored. The quadratic
  examples use the inverse pair `(1+sqrt(5))/2,(sqrt(5)-1)/2` and the
  square `(1+sqrt(2))^2=3+2*sqrt(2)`. For the positive cube root `u` of
  2, `(1+u)*(1-u+u^2)=3`.
* For positive `a`, `log(a^n)=n*log(a)` for integral `n`, including
  `a=2,n=1024`. Sage 10.10 raised a floating-point overflow (TypeError)
  for the zero test at `n=4096` and for the nonzero
  `log(2^1024+1)-log(2^1024)`. The latter is positive by monotonicity.
* At `z=-1+I/10^310`, the argument is strictly between pi/2 and pi.
  Hence `log(z^2)-2*log(z)+2*I*pi` is zero. Conjugating the input
  reverses the correction. Exactly on the negative axis the principal
  argument is +pi.

A seeded differential check (seed 1215) used 100 forms each over the
rationals and quadratic and cubic fields. The dependent inputs used
`a=p/q,b=r` with distinct primes or `a=p+u,b=q+u` with distinct positive
integers and `u` a positive square or cube root of a prime. The product
was expanded before taking its log. All 150 differences were instances
of the first identity with a nonzero algebraic coefficient. Both systems
returned `False` on the other 150 inputs, including independent sums
and perturbations by a nonzero multiple of a positive real logarithm.

The implementation uses the algebraic constants representable in the
symbolic ring. It does not add a way to embed arbitrary QQbar objects
in that ring. The reduced form depends on the power basis chosen for
the coefficients. Its zero criterion is independent of this choice.
Expressions outside the recognized syntax or beyond the available
number-field memory budget retain the prior symbolic behavior.
