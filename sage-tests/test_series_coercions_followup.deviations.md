# Series, quotients, MILP bounds and options: deviations from Sage 10.10

With `Z, Q, F = [PowerSeriesRing(k, 'x') for k in (ZZ, QQ, GF(7))]`,
`LQ = LaurentSeriesRing(QQ, 'x')`, `ZA = PowerSeriesRing(ZZ['a'], 'x')`, `K = QuadraticField(2, 'a')`,
`A = matrix(ZZ, [[1,2,3],[4,5,6],[7,8,10]])` and
`q(k) = k['x,y'].quotient([k['x,y'].gen(0)^2])`.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `v` integer, `p.set_min(v[0], -3); p.set_real(v)`, objective `-v[0]`: `p.get_min(v[0]), p.solve()` | `(0.0, 0.0)` | `(-3.0, 3.0)` |
| `F(1) == GF(7)['x'].fraction_field()(1)`, and with `Z(1)` | `False` | `True` |
| `F(1) + GF(7)['x'].fraction_field()(1)`, `Z([2,1])*(1/GF(7)['x'].gen())` | `NotImplementedError` | `2`, `2*x^-1 + 1` over GF(7) |
| `LQ(1) == ZA(1)` | `False` | `True` |
| `LQ(1) + ZA(1)`, `LQ(1)*ZA(1)`, `PowerSeriesRing(QQ['a'],'x')([1,1])(LQ.gen())` | `TypeError` | `2`, `1`, `1 + x` over `QQ['a']` |
| `F(0)*Zp(3)(1)` | `0` over the quotient of Zp(3) by the unit ideal | `TypeError` |
| `PowerSeriesRing(K, 'x')(K.gen()) + RR(2)` | `3.41421356237309` | `NotImplementedError` |
| `PowerSeriesRing(K, 'x')(K.gen()) == RR(2).sqrt()` | `False` | `NotImplementedError` |
| `PowerSeriesRing(GF(9,'g'), 'x')(1) + GF(9,'g')['x,y'].gen(1)` | `y + 1` over the power series | `NotImplementedError` |
| `PowerSeriesRing(RR,'x')([1,1]) - 1` | `0.000000000000000 + 1.00000000000000*x` | `1.00000000000000*x` |
| `q(RR).gen(0) + K.gen()` | `xbar + 1.41400000000000` | `NotImplementedError` |
| `q(GF(2)).gen(0) + GF(2)['x,y,z'].gen(0)` | `0` in polynomials in z over the quotient | `0` in the quotient |
| `q(Zmod(6)).gen(0) + GF(2)['y,x'].gen(0)` | `TypeError` | `xbar + ybar` over GF(2) |
| `A.LLL(prec=100)`, `A.LLL(delta=1)` | `RuntimeError`, `ReductionError` | a reduced basis |
| `K.gen() + 1/x`, `1/x*K.gen()` for x in the fraction field of `QQ['x']` | `TypeError` | `(a*x + 1)/x`, `a/x` over K |
| `Z([1,7])(F([0,1],3))`, `Z([1,7],4)(F([0,1],3))`, `Z([1,0,7])(F([0,1],3))` | `1 + O(x^3)`, `1 + O(x^3)`, `1 + O(x^4)` | `1`, `1 + O(x^4)`, `1` over GF(7) |
| `A.LLL(eta=e)` for `e` = 0.995, 1, 1.1; `A.LLL(delta=0.75, eta=0.9)` | `RuntimeError`; a basis with `algorithm='pari'` | `TypeError` |
| `A.LLL(delta=0.251)` | `RuntimeError` | `TypeError` |
| `A.LLL(delta=0.36, eta=0.6)` | `RuntimeError` | a reduced basis |
| `groebner_basis('ginv')`, `'giac'`, `'macaulay2'`, `'msolve'` | an error: not installed, or needs `proof=False` | the reduced basis |

`set_real` changes the type of a variable, not its bounds, so the bound set
before it stays; Sage raises a free or negative lower bound to 0, which changes the
optimum.

The fraction $1$ of GF(7)(x) and the series 1 over GF(7) are the same number.
Sage has no map from its special class of fractions over GF(p) into a
series ring, and none between a Laurent series over QQ and a power series over
ZZ[a], so it compares objects of different classes. Sagebrush meets in the
common ring (GF(7), QQ[a]) for `==` and for the arithmetic.

A product in the zero ring says nothing: 7 is a unit in Zp(3).

An irrational number of a number field enters RR only through its embedding,
rounded. Sage's rounding is not the nearest one (`1.41421356237309` for the root of 2,
`1.414` in a quotient ring), so Sagebrush refuses rather than give other digits.
Where the two sides of `==` are clearly apart it answers False.

Zero terms of a floating-point series are not shown.

A polynomial in x, y and further variables stays in the quotient when it is one in
x and y; the others need polynomials over the quotient, which Sagebrush does not have
yet (`TypeError`). The variables of
`GF(2)['y,x']` match by name.

LLL and Groebner bases come from Sagebrush's own algorithms, for which `prec`
and the name of a system choose nothing; the names and values that Sage does not
know are refused as Sage refuses them.

The coefficient 7 is 0 over GF(7), so it loses no precision: `1 + 7*y` is 1
for every y, and `1 + 7*y + O(y^4)` is known as far as y^4.

An LLL-reduced basis needs `eta < sqrt(delta)`; other values are refused with
one error, whatever the algorithm. The double 0.6 is below 3/5 and the double
0.36 is above its square, so this pair is allowed.
