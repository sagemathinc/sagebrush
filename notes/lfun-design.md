# General L-functions (Dokchitser's method): design

## Contract

- **Inputs:** an elliptic curve $E/\mathbb{Q}$ of conductor $N$, its coefficients $a_n$, and its root number $\varepsilon$.
- **Outputs:** $\Lambda(s)$, $L(E,s)$ and $L^{(k)}(E,s)$ at any complex $s$, for $0 \le k \le K$, as complex balls:
  - each ball **encloses** the true value;
  - the working precision and the truncation are chosen so that the radius is below $2^{-p}$ relative to the result's scale, for the requested $p$.
- **Analytic rank:** the first $r$, of the parity of $\varepsilon$, whose ball $L^{(r)}(E,1)$ excludes 0, reported with the balls of $L^{(k)}(E,1)$ for $k<r$. Those balls contain 0, which is evidence, not proof, that they vanish.
  - "Proved" stays where it is today: ranks 0 and 1 (`lcert.rs`; Kolyvagin, Gross–Zagier), plus whatever the separate rank-equals-order route certifies.
  - The evaluator itself never claims that a value vanishes.
- **Speed:** within $3\times$ PARI `lfun` at conductor $\le 10^5$, at 53-bit and 128-bit output, measured on a quiet VM. The first version may be slower; later rounds close the gap.
- **Later steps (separate PRs):**
  - zeros to height 60, with counts checked by Turing's method;
  - Dirichlet and modular-form L-functions on the same core;
  - Heegner points.

## Mathematics

Let $A = \sqrt{N}/(2\pi)$ and $\Lambda(s) = A^s\,\Gamma(s)\,L(E,s)$, so that $\Lambda(s) = \varepsilon\Lambda(2-s)$.

With $\theta(y) = \sum_n a_n e^{-ny/A}$ we have:
- $\Lambda(s) = \int_0^\infty \theta(y)\,y^{s-1}\,dy$;
- $\theta(1/y) = \varepsilon\, y^2\, \theta(y)$.

Splitting the integral at any $t>0$ gives, for every $t$,

$$\Lambda(s) = \sum_{n\ge1} a_n\left[\left(\tfrac{A}{n}\right)^{s}\Gamma\!\left(s,\tfrac{nt}{A}\right) + \varepsilon\left(\tfrac{A}{n}\right)^{2-s}\Gamma\!\left(2-s,\tfrac{n}{tA}\right)\right].$$

This is Dokchitser's method for one gamma factor; the inverse Mellin transform of $\Gamma(s)$ is $e^{-x}$.

**Checks** that come free with this formula:
1. **Independence of $t$:** at two values of $t$ (say $t=1$ and $t=11/10$), the enclosures must overlap. This is Dokchitser's `checkfeq`.
2. **The root number:** solve the two-$t$ system for $\varepsilon$ and compare with the exact local root number.
3. **The functional equation:** $\Lambda(s) - \varepsilon\Lambda(2-s)$ at random $s$ must contain 0.

**Derivatives:** compute everything as truncated power series (jets) in $\epsilon$, where $s = s_0 + \epsilon$. Then $L^{(k)}(s_0) = k!\,[\epsilon^k]\bigl(\Lambda / (A^s\Gamma(s))\bigr)$.

**Pieces, on complex-ball jets:**
- $x^{s} = \exp(s\log x)$, a jet, and similarly $(A/n)^s$.
- $\Gamma(s)$ jets: Stirling's series for $\log\Gamma(s+m)$ after shifting by $m$. Use the remainder bound of DLMF 5.11(ii), and Cauchy's estimate on a circle of radius $\rho$ for the jet coefficients of the remainder. Then the recurrence back down, then exp.
- $\Gamma(s,x)$ for real $x>0$, as $\Gamma(s) - \gamma(s,x)$, with Kummer's series $\gamma(s,x) = x^s e^{-x}\sum_{k\ge0} x^k/(s)_{k+1}$. The tail is bounded by a geometric series once $k > 2x$. The cancellation for large $x$ (about $x/\ln 2$ bits) is paid in working precision, which the balls track automatically.
  - First version: one routine, correct for all $x$.
  - Later round: the continued fraction or asymptotics for large $x$, and Taylor in $x$ on a grid (Dokchitser's own speed trick).
- **Truncation of the $n$ sum:** with $\sigma = \operatorname{Re} s$ we have $|\Gamma(s,x)| \le \Gamma(\sigma,x)$. Jet coefficients are bounded by Cauchy on the circle $|\epsilon|=\rho$: $|\Gamma(\sigma+\rho,x)|/\rho^k$.
  - For $x \ge 2\max(\sigma+\rho-1,1)$: $\Gamma(\sigma',x) \le 2x^{\sigma'-1}e^{-x}$.
  - With $|a_n| \le d(n)\sqrt n \le 2n$, the tail $n>M$ is bounded by a geometric series.

## Where it goes

- **`engine/ball/src/complex.rs`:** add `exp`, `log` and `pow` of a real positive ball (enclosures).
- **`engine/ball/src/jet.rs` (new):** complex-ball jets: `+ - * /`, `exp`, `log`, composition with scalar shifts.
- **`engine/ap/src/lfun.rs` (new):**
  - `lambda_jet(an, N, eps, s0, K, t, prec)`;
  - `l_jet(...)`;
  - `check_feq(...)`;
  - `analytic_rank(...)`.
- **`engine/web` call `ec_lfun`, plus `sagebrush.ap.lfun`:**
  - `lib/_sage_ec.py`: `L(E,s)` for any `s`, `derivative(s, k)`, and `analytic_rank` moved onto the balls;
  - the Sage-facing API in `lib/_sage_modular.py` (`lseries()(s)`, `lseries().dokchitser()`-style checks);
  - existing doctests unchanged.

## Tests

1. **Identities, no oracle:**
   - independence of $t$;
   - the functional equation at random complex $s$;
   - two methods at $s=1$: the jets against `lcert.rs`'s $L(E,1)$ and $L'(E,1)$, and against the $G_r$ series for $k \le 4$;
   - $\Gamma$ jets against $\Gamma(s+1) = s\Gamma(s)$ and the reflection formula;
   - $\Gamma(s,x)$ against $\Gamma(s+1,x) = s\Gamma(s,x) + x^s e^{-x}$.
2. **Held-out oracle (PARI `lfun` / Sage):** a TESTS lane generates expected values on a VM and keeps them. I see only pass or fail per id and the timings.
3. **Mutants:** a wrong $\varepsilon$, a dropped tail bound and an off-by-one in the Kummer series must each fail a check.
4. **wasm:** the built engine through `sb_call` (`test/*-wasm.test.ts`); no `Instant` on the production path.
5. **Resources:** the $n$ sum is metered (work debit, interrupt check); the jets are $O(K)$ memory per term.

## Risks

- Speed: a BigInt-mantissa ball per term is slow. Plan: a correct ball version first, then an f64 or double-double fast path whose result is certified a posteriori by one ball evaluation at the end, and Dokchitser's grid trick for $\Gamma(s,x)$.
- Large $|\operatorname{Im} s|$ (zeros to height 60): $\Gamma(s)$ decays like $e^{-\pi|t|/2}$, and so does $\Lambda$, so relative precision needs about $\pi|t|/(2\ln 2)$ extra bits. Shifting the $t$ parameter onto a complex ray is Dokchitser's remedy. It's needed for the zeros step, not the first PR.

## Sources

- T. Dokchitser, *Computing special values of motivic L-functions*, Experiment. Math. 13 (2004): the method and checkfeq.
- J. Cremona, *Algorithms for Modular Elliptic Curves*, §2.13: $L^{(r)}(E,1)$ via $G_r$.
- DLMF 5.11 (Stirling remainder), 8.7 and 8.11 (incomplete gamma series and bounds).
- A. Booker, *Artin's conjecture, Turing's method and the Riemann hypothesis*, Experiment. Math. 15 (2006): Turing's method (zeros step).

No PARI, Sage or lcalc source has been read.

## As built (first PR)

**Engine:** `engine/ap/src/lfun.rs`.
- **Jets:** complex-ball truncated power series in $\epsilon$, with `+ - *`, exp and the reciprocal.
- **$\Gamma(s)$ and $1/\Gamma(s)$:** Stirling's series after a shift. The remainder uses DLMF 5.11(ii) times $2^K$ for $\operatorname{Re} z > 0$, and Cauchy's estimate on $|\epsilon| = 1/2$ for the jet coefficients. At a pole the regular part is used.
- **$\Gamma(s,x)$:** the alternating series of DLMF 8.7.1 for the first four $n$. After that, stepping $\Gamma(s,(n+1)b) = \Gamma(s,nb) - \int_{nb}^{(n+1)b}$, where the integral comes from the recurrence $c_{m+1} = ((s-1-x-m)c_m - c_{m-1})/(x(m+1))$, bounded by Cauchy on $|\delta| = x/2$.
- **Tables:** $n^s$ and $\log n$ are built multiplicatively from the primes.
- **Tail of the $n$ sum:** bounded by an integral, with $|a_n| \le 2n$.
- **`l_values`:**
  - evaluates $\Lambda$ with $t = 1$ and $t = 9/8$; the two must overlap for the root number used (Dokchitser's check);
  - with no root number given, it is the one of $\pm 1$ that passes;
  - the precision rises in rungs until the target is met.
- **Web call:** `ec_lfun`.

**Python:**
- `sagebrush.ap.lfun`;
- `_sage_ec.lseries_values` (asks for more $a_n$ when needed);
- `E.lseries()(s)` at any $s$ (the old $s = 1$ path unchanged);
- `E.lseries().dokchitser()` with `derivative(s, k)` and `check_functional_equation()`.

`analytic_rank` was unchanged in the first PR (still the $G_r$ series); the next one decides it on the balls where the doubles rest on a threshold (see `analytic_rank_balls` in `lib/_sage_ec.py`).

**Tests:**
- $\Gamma$ jets against the recurrence, reflection and special values, and the regular part at the poles 0 and $-1$;
- $\Gamma(s,x)$ against $\Gamma(s+1,x) = s\Gamma(s,x) + x^s e^{-x}$ at complex $s$, and $\Gamma(0,x) = E_1(x)$;
- $L(11a1,1)$ and $L'(37a1,1)$ against `lcert.rs`;
- two-$t$ agreement at a complex $s$, and a wrong root number failing the check;
- $L''(389a1,1)$ against Sage's documented value, with $L$ and $L'$ containing 0;
- 5077a1's $L'''(1)$ nonzero, with the lower derivatives containing 0;
- a wrong conductor failing the check;
- the stepping against the direct series (two methods) at $s = 1, 2, 1/4 + 9i, -1$ with jets to order 3;
- doctests on the wasm build, including the functional equation at $s = 0.3 + 4i$.

**Timings,** single runs on a spot VM (n2-standard-16), native, 53-bit target. PARI 2.15.4 `lfun` on the same VM, as a black box, timings only:

| curve | $L(1)$ | $L^{(0..3)}(1)$ | $L(1+5i)$ | PARI `lfun(E,1)` | PARI `lfun(E,1,3)` |
|---|---|---|---|---|---|
| 11a1 | 26 ms | 193 ms | 42 ms | 2.1 ms | 1.8 ms |
| 37a1 | 29 ms | 72 ms | 65 ms | 2.2 ms | 1.8 ms |
| 389a1 | 71 ms | 164 ms | 152 ms | 1.1 ms | 1.5 ms |
| 5077a1 | 260 ms | 491 ms | 414 ms | 2.0 ms | 2.1 ms |

That is 13–250× PARI, and each value includes the second evaluation for the check.

**On the user path (wasm, CLI):**
- $L(2)$: 0.14–1.0 s;
- $L''(1)$: 0.13–1.2 s.

The first version, with a series for each $n$, was 3.5–8× slower than this.

**Next rounds:**
1. Fixed-width (two- or three-limb) balls in place of BigInt balls: the arithmetic is the cost now.
2. The check only once per curve, with later calls passing the root number.
3. Fewer terms with complex $t$ for large $|\operatorname{Im} s|$.
4. `analytic_rank` on the balls.
5. Zeros to height 60, with Turing's method.

### Performance round 2 (fixed-width balls)

`engine/ap/src/fball.rs` is a ball with an `i128` midpoint (120 significant bits) and an `f64` radius.
- The midpoints are exact up to truncation, and the truncation is added to the radius.
- The radii are rounded to nearest, then moved up by `next_up`.
- Tests: random operations against 1000-bit BigInt balls, magnitude bounds, and conversions.

`part_sum_fast` runs the whole inner loop on these balls whenever 120 bits cover the target, the $M$ terms' rounding and the cancellation (otherwise the BigInt path stays).
- **One table** of $\log n$, $n^{s}$ and $n^{-s}$ per $s$ is shared by both halves ($n^{2-s} = n^2 n^{-s}$) and both splitting points.
- **Reciprocals** replace divisions in the stepping.
- **Real $s$** drops the imaginary enclosures, since the true values are real.
- **Check once per curve:** later calls pass the root number and skip the second splitting point (`l_values_checked(..., false)`; `_sage_ec.lseries_values` does this after a curve's first evaluation).

**Native timings, 53-bit target.** "Unchecked" reuses the table, like a repeated PARI call:

| curve | $L(1)$ checked / unchecked | $L^{(0..3)}(1)$ | $L(1+5i)$ | PARI `lfun(E,1)` |
|---|---|---|---|---|
| 11a1 | 11.7 / 2.3 ms | 13.0 / 5.8 ms | 28.0 / 4.9 ms | 2.1 ms |
| 37a1 | 6.6 / 2.5 ms | 15.2 / 7.3 ms | 14.9 / 5.8 ms | 2.2 ms |
| 389a1 | 11.8 / 4.0 ms | 28.4 / 12.0 ms | 28.0 / 9.6 ms | 1.1 ms |
| 5077a1 | 29.4 / 8.7 ms | 72.2 / 29.0 ms | 69.0 / 19.2 ms | 2.0 ms |

Unchecked, this is 1.1–14× PARI. At 128 bits the BigInt path is still used: 25–290 ms.

**On the user path (wasm),** after a curve's first evaluation:
- $L(1.5)$: 11–39 ms;
- $L''(1)$: 18–70 ms.

**Next:**
1. A three-limb fixed-width ball for 128-bit targets.
2. The power table's per-prime exponentials (the first call's cost).
3. Fewer stepping terms, with a larger Cauchy radius.

### Performance round 3 (three limbs)

The fixed-width path is generic over the number type (`FNum`). Alongside the `i128` ball there is now a three-limb ball, `FBall3`: three 64-bit limbs with 184 significant bits, used for working precisions up to 176 bits. 128-bit targets now leave the BigInt path. Its tests are the same as the two-limb ball's: random operations against 2000-bit balls, plus the limb helpers at their boundaries. A three-limb run also has to agree with the two-limb one.

**128-bit target, native, checked / unchecked:**

| curve | round 2 | round 3 | PARI at 38 digits |
|---|---|---|---|
| 37a1 | 78 / 38 ms | 14 / 5.7 ms | 1.5 ms |
| 389a1 | 198 / 100 ms | 28 / 10 ms | 1.3 ms |
| 5077a1 | 599 / 286 ms | 72 / 25 ms | 3.8 ms |

11a1 still needs more than 176 bits at this target (its tiny conductor makes the first series cancel more), so it stays on the BigInt path: 52 / 25 ms.

**On the user path (wasm),** after a curve's first evaluation:
- $L(1.5)$ at 53 bits: 9–30 ms;
- $L''(1)$: 14–51 ms;
- $L(1.5)$ at 128 bits: 22–94 ms.

**Size:** the engine grows by 117 KB in all (the generic path is instantiated for two widths), and the CLI by 159 KB.

### Round 4: what the check costs, and a cheaper certificate with the same guarantee

**Profile.** A first ("cold") evaluation had three costs: the main pass at $t = 1$; the check, a second full pass at $t = 9/8$ on every jet coefficient; and the power table. The check was about as expensive as the main pass.

**What the check certifies.** It certifies the data: the conductor, the root number, and the $a_n$ the sums use. None of these depends on $s$ or on $k$. So:
- **On $\Lambda(s_0)$ only.** The check compares the $\epsilon^0$ coefficient, at full precision. Comparing the derivatives adds nothing about the data.
- **Once per data.** A thread keeps up to 64 records of (conductor, $M$, a fingerprint of $a_1..a_M$, root number) for data that passed. A later evaluation reuses a record only if it needs no more than those $M$ coefficients and they match the fingerprint. Otherwise the check runs again: a larger $|\operatorname{Re} s|$ or a higher precision needs more $a_n$.
- **Modes.** `Check::Once` is the default; `Check::Always` repeats the check, and `check_functional_equation()` uses it; `Check::Skip` (with the root number given) has the caller vouch for the data.

**Rejected:** a low-precision check (48 bits). It is cheap, but it certifies only the coefficients that matter above about $2^{-48}$, while the value claims 128 bits. That is a weaker guarantee, so I dropped it.

**Native timings:** first evaluation of a curve (checked) / later evaluations (checked, reused) / unchecked.

| curve | $L(1)$, 53 bits | $L(1)$, 128 bits | $L^{(0..3)}(1)$, 53 bits |
|---|---|---|---|
| 37a1 | 6.4 / 2.6 / 2.5 ms | 14.1 / 5.7 / 5.8 ms | 11.5 / 6.9 / 6.9 ms |
| 389a1 | 11.2 / 4.0 / 4.0 ms | 27.3 / 10.2 / 10.1 ms | 20.2 / 12.1 / 12.0 ms |
| 5077a1 | 27.7 / 8.7 / 9.3 ms | 71.1 / 24.9 / 24.7 ms | 50.1 / 29.1 / 29.1 ms |

A checked evaluation after the first now costs the same as an unchecked one. The first still pays the check and the table, about 2.5–3× more.

**Size:** engine +123 KB, CLI +167 KB (re-measured).
