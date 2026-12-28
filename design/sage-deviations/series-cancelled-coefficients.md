# Series over Zq and Qq whose coefficients cancel: differences from Sage 10.10

With `K = Qq(9, 4, names='a')` or `Zq(9, 4, names='a')`, `z` the generator of `PowerSeriesRing(K, 'z')` (P) or
`LaurentSeriesRing(K, 'z')` (L), and

- `h = 1 + z - z`, `e = 1 + z - 1`, `m = z^2 + z - z`, `k = h + O(z^4)`
- `f = z^2 - z^2 + O(z^5)`, `r = 1/z + z - 1/z`, `q = QQ[['z']].gen()`

The coefficient of $z$ in `h` is $O(3^4)$: its first four digits are 0, the others aren't known. Sage drops such a
coefficient in some places and then answers as if it were 0. An answer in Sagebrush never claims more than is known. Where no
ring is named, a row holds for Zq and Qq, P and L.

**A coefficient that was dropped**

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `h[1]`; over L also `e[0]`, `e(0)`, `m[1]`, `(e/z)[-1]`, `e.shift(0)[0]` | `0` | `O(3^4)` | $1 + 3^4 z$ is one of the series meant. `h[1] == 0` is `True` in both |
| `(h + O(z^4)).padded_list(4)`, P | `[1 + O(3^4), 0, 0, 0]` | `[1 + O(3^4), O(3^4), 0, 0]` | the same |
| `f[2]`, `f.shift(1)[3]`, `f.derivative()[1]`, `(-f)[2]`, `f.V(2)[4]`, `f.integral().derivative()[2]`, `(q + f)[2]`, `f(q)[2]` | `0` | `O(3^4)` | the same |
| `f.integral()[3]` | `0` | `O(3^3)` | $O(3^4)/3$ |
| `e.map_coefficients(lambda c: c)[0]` | `0` | `O(3^4)` | nothing was changed. A function that changes a coefficient is called for the written ones only, as in Sage: with `lambda c: c + 1` the coefficient of $z$ in `k` is `0` in both |
| `(z^0 - z^0 + O(z^4)).sin()[0]`, P | `0` | `O(3^4)` | $\sin(O(3^4)) = O(3^4)$ |
| `(1 + (e + O(z^4))/3)[0]`, L | `1 + O(3^4)` | `1 + O(3^3)` | $O(3^4)/3 = O(3^3)$ |
| `(z - z + 243)[0]`, L | `0` | `3^5 + O(3^9)` | the constant is 243; in P Sage answers `3^5 + O(3^9)` too |

**The value at a number or at a series**

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `f(z)[-1]`, `f(z)[0]`, `f(z + z^2)[1]` for `f = (4/z + 1) - (4/z + 1)`, L over `Qq(4, 1, names='a')` | `0`, `0`, `0` | `O(2^3)`, `O(2)`, `O(2^3)` | `f` is $O(2^3) z^{-1} + O(2)$, and `f(z)` is `f` |
| `(z^2 - z^2)(z)[2]` | `0` | `O(3^4)` | the same |
| `e(3)`, L | `3 + O(3^5)` | `3 + O(3^4)` | $3^4 + z$ is one of the series meant |
| `m(3)`, L | `3^2 + O(3^6)` | `3^2 + O(3^5)` | $3^4 z + z^2$ is one of the series meant |
| `r(3)`, also at `int(3)` and `K(3)` | `3 + O(3^5)` | `3 + O(3^3)` | $O(3^4)/3 = O(3^3)$ |
| `r(9)` | `3^2 + O(3^6)` | `O(3^2)` | $O(3^4)/9 = O(3^2)$ |
| `r(3/2)` | `2*3 + 3^2 + 3^3 + 3^4 + O(3^5)` | `2*3 + 3^2 + O(3^3)` | the same as at 3 |
| `(82*z - z + O(z^8))(Qp(3, 4)(3))` | `O(3^8)` | `O(3^5)` | the coefficient $81 + O(3^4)$ is $O(3^4)$; with more digits the value is $3^5 + \dots$ |
| `h(z + O(z^2))` | `1 + O(3^4)` | `1 + O(3^4) + O(z^2)` | with $1 + 3^4 z$ the value has the unknown term of $z + O(z^2)$ |
| `k(k - 1)`, Qq | `1 + O(3^4) + O(z^16)` in P, `1 + O(3^4)` in L | `1 + O(3^4) + O(z^4)` | the terms of `k` after $z^3$ aren't known; over Zq, where they are integral, `O(z^16)` is right in P and L |
| `(z^2 - z^2)(1 + q + O(q^3))` | `0` | `O(z^3)` | the coefficient $O(3^4)$ times the unknown terms of the argument |

**A precision below 0.** With few digits and a large power of $p$ in a denominator not even the digit of $p^0$ is known. The
answer says so, and over Zq it then lies in the field, since $O(3^{-1})$ isn't in Zq. Here `K = Zq(9, 2, names='a')`, over Qq the
same, `w` is the generator of `LaurentSeriesRing(K, 'w')`, `u = 28/w + w - 1/w` and `v = 28*w^3 - w^3`. The last column has the
answer for the same call with 8 digits:

| Input | Sage 10.10 | Sagebrush | with 8 digits |
|---|---|---|---|
| `u(9)` | `3^2 + O(3^4)` | `O(3^0)` | `3 + 3^2 + O(3^6)` |
| `u(27)` | `3^3 + O(3^5)` | `O(3^-1)` | `1 + 3^3 + O(3^5)` |
| `u(27) + 1`, `u(27)^2` | `1 + O(3^2)`, `3^6 + O(3^8)` | `O(3^-1)`, `O(3^-2)` | |
| `v(1/3)` | `0` | `O(3^-1)` | `1 + O(3^5)` |
| `u(3*w + w^2)[1]` | `3 + O(3^3)` | `O(3^-1)` | `1 + 3 + O(3^5)`, over Qq |

`f.derivative()(x)` and `f.integral()(x)` differ in the same way.

**How far a series is known**

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `(e + O(z^5))^2`, Qq | ends in `O(z^6)` | ends in `O(z^5)` | the coefficient of $z^5$ holds $2 \cdot 3^4 c$ with $c$ any element of the field; over Zq, where $c$ is integral, Sagebrush answers as Sage |
| the same after `.nth_root(1)`, `/1`, `.change_ring(K)`, `*z/z` or the identity map | ends in `O(z^6)` | ends in `O(z^5)` over Qq, in `O(z^6)` over Zq | the same |
| `(e + O(z^4))^5`, Qq | `(1 + O(3^4))*z^5 + O(z^8)` (P writes the term `O(3^4)*z^4` before it) | `O(z^4)` | $(3^4)^4 c z^4$ is one of the terms |
| `((m + O(z^4))^3).nth_root(1)`, L over Qq | `(1 + O(3^4))*z^6 + O(z^8)` | TypeError | the cube is $O(z^6)$, by the same rule, and a Laurent series without a known term has no root, in Sage too |

Determinants, products of matrices and polynomials with such series in them differ in the same way.

**A coefficient known to fewer digits than in Sage**

`(1 + z + z^2 - z).nth_root(2)[3]` over Qq is `O(3^3)`; Sage prints `O(3^4)`. Both are true, Sage's says more.
For `g = z + K(0).add_bigoh(1)` in P, `g.cos(4)[0]` and `g.sin(4)[1]` are `1 + O(3^2)`; Sage prints `1 + O(3^4)`. For $p=3$ and
$d=O(3)$ all that follows is $\cos d = 1 + O(3^2)$: $\cos 3 - 1$ is $-9/2$ and smaller terms.
`e.sin(4)[2]` in P is `O(3^4)`; Sage prints `O(3^3)`. There Sagebrush says more: the coefficient of $z^2$ in
$\sin(d + z)$ is $-\sin(d)/2$, and $d = O(3^4)$.

**Conversion to Qp and Zp, and from Qq to Zq**

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `PowerSeriesRing(Zp(3, 3), 'z')(g - g + O(z^4))`, `g = 1 + z` in L over `Zq(9, 3, names='a')` | `0` | `O(z^4)` | the terms from $z^4$ on aren't known |
| `PowerSeriesRing(Zq(9, 4, names='a'), 'z')(s)[1]`, `s` over Qq with the coefficients $1$, $O(3^0)$, $O(3^{-1})$ | `0` | `O(3^0)` | nothing is known of the coefficient but that it is integral |
| `PowerSeriesRing(Zq(9, 4, names='a'), 'z')(u)`, `u = z/81 - z/81 + z^2/243 - z^2/243 + O(z^3)` in L over Qq | `0` | `O(z^2)` | the coefficient $O(3^{-1})$ of $z^2$ isn't in Zq; the one of $z$ is $O(3^0)$. In L Sage answers `O(z^3)` |
| `PowerSeriesRing(Qp(3, 4), 'z')(k)`, over Zq to `Zp(3, 4)` | `1 + O(3^4) + O(z^4)` | `1 + O(3^4) + O(3^4)*z + O(z^4)` | the coefficient of $z$ is $O(3^4)$, and a series over Qp or Zp writes it |
| `PowerSeriesRing(Qp(3, 4), 'z')(r)`, `r` in L | TypeError | `(1 + O(3^4))*z` | the coefficient $O(3^4)$ of $z^{-1}$ counts as 0, see below |
| `PowerSeriesRing(Qp(3, 4), 'z')(k, 3)`, over Zq to `Zp(3, 4)` | `1 + O(3^4) + O(z^4)` | `1 + O(3^4) + O(3^4)*z + O(z^3)` | the precision asked for is the smaller one |

**Roots and powers with a fraction over Zq** are answered only where the logarithm and the exponential they are computed with stay in
Zq, as for `(z^2)^(1/2)`, `(1 + 3*z)^(1/2)` and `(1 + z + O(z^2))^(1/2)`. Otherwise they raise a ValueError: `(1 + z)^(1/2)`,
`(1 + z).nth_root(2)`, `m^(1/2)` in P. Sage answers these; where $p$ divides the root's degree it mostly refuses as well (ArithmeticError).
Over Qq they are answered.

**The digits of a root.** Over Qp, Zp, Qq and Zq the constant of a series is known to some digits only, and a root is known to as
many digits as follow from that. If the constant is $1 + O(p^n)$ and $p^k$ is the power of $p$ that divides $d$, the constant of the
root of degree $d$ next to 1 is $1 + O(p^{n-k})$ (for a small $n$ only $1 + O(p)$): $(1 + 3^3 c)^3$ is $1 + O(3^4)$ for every
integral $c$. With `z` over `Qp(3, 4)`; over Qq the answers are the same, and over Zp and Zq the roots of `1 + 9*z + O(z^3)` are refused
in both programs:

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `(z^6)^(1/3)`, over Zp and Zq too | `(1 + O(3^4))*z^2` | `(1 + O(3^3))*z^2` |
| `(z^6)^(1/3)` over `Qp(3, 2)` | `(1 + O(3^2))*z^2` | `(1 + O(3))*z^2` |
| `(1 + 9*z + O(z^3))^(1/3)`, coefficients | `1 + O(3)`, `3 + O(3^2)`, `2*3^2 + O(3^3)` | `1 + O(3^3)`, `3 + O(3^4)`, `2*3^2 + 2*3^3 + 2*3^4 + O(3^5)` |
| `(1 + 81*z + O(z^3))^(1/9)`, the first two | ValueError | `1 + O(3^2)`, `3^2 + O(3^4)` |
| `(1 + O(3^2) + 9*z + O(z^3))^(1/3)`, the first two | ValueError | `1 + O(3)`, `3 + O(3^2)` |

In the first two rows Sage's answer claims a digit that isn't known. Where $p$ doesn't divide the degree the constant keeps its digits:
`(1 + O(3^2) + z + O(z^3))^(1/2)` begins with `1 + O(3^2)` in both. There Sage sometimes knows a later coefficient to one digit more, as in
`(1 + 4*z + O(z^3))^(1/3)` over Qp with $p = 2$; both answers are true. For $p = 2$ the square root meant is the one next to 1, not the one
next to $-1$; with few digits the two can't be told apart. A constant $O(p^0)$ has no root, in Sage too.

A root written without `O(z^n)` that has infinitely many coefficients $O(p^n)$ ends in `O(z^n)` with $n$ the default precision: `(1 + z - z)^(1/2)`
over `Qq(9, 4)` is `1 + O(3^4) + O(z^20)`. Sage writes `1 + O(3^4) + O(3^4)*z` and reads 0 for all later coefficients. With
`t = 1 + K(0).add_bigoh(2)*z^2` over `K = Qq(25, 2, names='a')` the coefficient of $z^2$ in `t^(1/3)` is `O(5^2)`; Sage reads `0`.
That holds where the root as it is written has one term only: with the default precision 4, `(z^6*(1 + K(0).add_bigoh(2)*z))^(1/2)` over
`K = Qq(9, 4, names='a')` ends in `O(z^4)` in P, as in Sage, and in `O(z^7)` in L, where Sage gives `(1 + O(3^2))*z^3` as exact.

To a precision above the default one a root is known as far as the coefficients of the series are: with
`f = 1 + z + K(0).add_bigoh(1)*z^2` and the default precision 2, the coefficient of $z^3$ in `f.nth_root(2, 4)` is $1/16 - c/4$ for a $c = O(3)$. In L over Qq
it is `1 + O(3)` in both programs; in P, and over Qp, Sagebrush answers `O(3^0)`, one digit less than is known. In L over Qp Sage
gives `1 + 3 + 2*3^2 + 2*3^3 + O(3^4)`, which holds for $c = 0$ only.

**A leading coefficient $O(p^n)$ counts as 0** in `1/f`, `f.reverse()`, `f(g)` for the `g`, `nth_root` and powers with a
fraction, as it does in `valuation()`; without that these have no answer. So `m^(1/2)` is `(1 + O(3^4))*z`, as in Sage (but a ValueError over Zq in P, see above). Such an
answer holds if that leading coefficient is 0, which its digits can't show. In the same way
a pole that cancelled, $O(3^4)/z$ in `1/z + z - 1/z`, counts as 0 at 0, at $O(3)$ and at a series without a known term such as
`O(z^4)`, where $1/x$ isn't known at all.
The constant coefficient of `h.log()` is `0`, as in Sage,
though the one of `h` is known to four digits only.

An inverse that is written as exact, such as `1/h`, has infinitely many coefficients $O(3^4)$. They are kept up to the
default precision; beyond it a coefficient still reads 0.

Pinned by the examples in `lib/_sage_series.py`, by `sage-tests/test_series_unramified_roots_own`,
`sage-tests/test_series_padic_root_digits` and
`sage-tests/test_series_cut_laurent_to_power.deviations.md`; the calls
that agree with Sage are in `sage-tests/test_series_cancelled_unramified`.
