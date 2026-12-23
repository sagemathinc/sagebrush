# Provenance of sagebrush-lfun

`sagebrush-lfun` is written from published mathematics only. No code from PARI/GP, lcalc, Sage, mpmath,
FLINT/Arb, Boost, GSL, Cephes or any other library is copied, translated or shared. PARI/GP, Sage and
mpmath were only ever run, as oracles, to produce the reference values in `tests/`.

**Gamma (`src/gamma.rs`).** These are the formulas it uses:

- $\ln\Gamma(z)$: Stirling's series with ten terms, Abramowitz and Stegun, *Handbook of Mathematical
  Functions*, 6.1.40, after shifting $\operatorname{Re} z$ up with $\Gamma(z+1) = z\Gamma(z)$ (6.1.15).
- $\Gamma(a, z)$ for small $|z|$: $\Gamma(a) - \gamma(a, z)$, with
  $\gamma(a, z) = z^a e^{-z} \sum_k z^k / (a)_{k+1}$ (A&S 6.5.4 and 6.5.29).
- Near a pole $a = -m$ of $\Gamma(a)$, the pole and the $k = m$ term of
  $\gamma(a, z) = z^a \sum_k (-z)^k / (k!\,(a+k))$ cancel. The closed form for what is left is derived in
  the module. It uses $\Gamma(-m+\varepsilon) = \Gamma(1+\varepsilon) / (\varepsilon \prod_{j=1}^m (\varepsilon - j))$
  and the series for $\ln\Gamma(1+\varepsilon)$ in $\zeta(k)$ (A&S 6.1.33). The values of $\zeta(2), \dots, \zeta(12)$
  are the standard ones (A&S table 23.3).
- $\Gamma(a, z)$ otherwise: Legendre's continued fraction (A&S 6.5.31, DLMF 8.9.2), $\Gamma(a, z) = z^a e^{-z} F$,
  $F = 1/(b_0 - c_1/(b_1 - c_2/(b_2 - \cdots)))$ with $b_n = z + 2n + 1 - a$, $c_n = n(n - a)$, in two passes. The forward
  one, $A_n = b_n A_{n-1} - c_n A_{n-2}$ (DLMF 3.10.5), finds the number of terms: by the determinant formula (DLMF
  1.12(ii)) step $n$ changes $1/F$ by $-P_n/(A_{n-1}A_n)$, $P_n = c_1 \cdots c_n$, and what follows it is estimated by
  $P_n c_{n+1}/(b_{n+1} - 2y)$, $y = c_{n+1}A_{n-1}/A_n$, for $A_n = 1$. The backward one, $Q_{n-1} = b_{n-1}Q_n -
  c_n Q_{n+1}$, gives the value.
- Late convergence, found in testing: the fixed points of $r = b_n - c_n/r$ are $(B \pm s)/2$ with $B = z - a + 2n$ and
  $s^2 = (z - a)^2 + 4nz$. The convergents start along $s = z - a$, and $F$ belongs to $s \sim 2\sqrt{nz}$. Where
  $\mathrm{Re}((z - a)\overline{\sqrt z}) < 0$, their differences fall, rise again and only then fall for good. In between the convergents
  are near $F - \Gamma(a)z^{-a}e^z$ (seen numerically, not proved). Both passes are then run in double-double
  arithmetic (sums and products of pairs by the steps of Algorithms 6 and 10 of Joldes, Muller and Popescu, ACM TOMS
  44(2), 2017; written without the paper open, compared with it afterwards, and checked against exact rational
  arithmetic on 150,000 random pairs, near-cancelling sums among them); where the first fall goes below a double's rounding, $\Gamma(a)z^{-a}e^z$ is added by Stirling's series
  (DLMF 5.11.1), its exponent for small $d = (z - a)/a$ as $a(d - \ln(1 + d))$ by the power series.
- Where the series hands over to the continued fraction ($|z| = |a|$) was measured against mpmath on
  the rays the L-series uses. The measurements are recorded in the module.

**The coefficients (`src/an.rs`).** $a_n$ comes from $a_p$ by multiplicativity and the Hecke
recursion at good primes, with $a_{p^k} = a_p^k$ at bad ones (Silverman, *The Arithmetic of Elliptic
Curves*, 2nd ed., V.2 and C.16). The $a_p$ come from `sagebrush-ap`.

**The L-series (`src/lseries.rs`).** It uses the approximate functional equation for $\Lambda(s) = Q^s
\Gamma(s) L(E, s)$, with the path of the Mellin integral turned onto a ray, an idea from M. Rubinstein,
"Computational methods and experiments in analytic number theory" (2005), section 3.2. The formula
is derived in the module from $\Lambda(s) = \int_0^\infty \phi(x) x^{s-1}\,dx$ and
$\phi(1/x) = \varepsilon x^2 \phi(x)$. The root number is found by requiring the result not to depend on the
ray.

**Testing.**

- `tests/gamma_reference.txt` holds mpmath 1.3.0's $\ln\Gamma$ and $\Gamma(a, z)$ at 40 digits, from
  `gen/gamma_reference.py`.
- `tests/lfun_reference.txt` holds PARI/GP's `lfun` at 38 digits, run through Sage 10.10 by
  `gen/lfun_reference.sage`. It covers fourteen curves: ranks 0 to 5, with and without CM, conductors 11
  to 22,329,098, at $|\operatorname{Im} s|$ up to 1000.
- `tests/an_reference.txt` holds Sage 10.10's `anlist`, from `gen/an_reference.sage`.

Anyone can run all three scripts again.
