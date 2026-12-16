# p(n) by the Hardy-Ramanujan-Rademacher formula: design

## Contract

- **What:** `number_of_partitions(n)` (Sage layer) answers from an engine
  routine computing p(n) by the Hardy-Ramanujan-Rademacher (HRR) formula,
  from a fixed crossover in n (by benchmark against the Euler-product route).
- **Exact and proven:** every term is a ball (a midpoint and a proven
  radius). The terms are summed exactly in fixed point, and Rademacher's
  remainder bound $M(n,N)$ is added as a proven upper bound. The answer is
  the integer $q$ with $|S - q| + \rho < 1/2$, where $S$ is the sum and
  $\rho$ the total radius. A sum that doesn't certify is recomputed with
  more guard bits, never accepted.
- **Fast:** the target is within 2x of FLINT's `arith_number_of_partitions`
  (black box, through python-flint) for $n = 10^6$ to $10^{10}$, native and
  wasm, with the timings recorded.
- **Deterministic:** the route is chosen from n alone. Stop is polled
  between terms, and memory admission is the engine's.

## Sources

- F. Johansson, "Efficient implementation of the Hardy-Ramanujan-Rademacher
  formula", LMS J. Comput. Math. 15 (2012), arXiv:1205.5991. Read; the only
  source of the method.
- Whiteman (1956), the paper's [Wh56], for formulas (2.2)-(2.9). Not read;
  used through the paper.
- FLINT/arb: black box only (timings and values through python-flint 0.9.0).
  Their source is not read; nor is Sage's.

## Pieces

1. **$A_k(n)$ factored** (Algorithm 2): the prime factors of k come from a
   smallest-prime-factor sieve up to N. Each prime power gives a sign, a
   power of 2, $\sqrt{num/den}$ and one cosine, from a modular square root of
   $v = 1 - 24n$ (Tonelli-Shanks plus a Hensel lift; a bitwise lift for
   $2^e$).
   - One correction to the printed formula (2.8): for $k = 4k_2$ the product
     is $-A_4(n_1)A_{k_2}(n_2)$.
   - It is checked against Selberg's sum (2.1) for all $n$ with $k < 300$,
     and for 2000 sampled $(k, n)$ with $300 \le k < 6000$.
2. **The term**, simplified to
   $t_k = \pm 2^{w+2}\sqrt{3\,num/(den\,k)}\prod_i\cos(\pi p_i/q_i)\,U(C/k)/(24n-1)$.
3. **The sum** runs from $k = N$ down to 1, so the running sum stays about
   the size of the term being added. It is exact, in fixed point with $g + 8$
   fractional bits.
4. **The certificate:** the sum's distance to the nearest integer, plus all
   radii, plus $M(n,N)$, must be below 1/2.

## Rounds

1. All terms in ball arithmetic, using the existing ball `exp`, `cos` and
   $\pi$ (Taylor and Machin series). Correct first.
2. Speed:
   - binary-splitting `exp` and $\pi$ for the high-precision terms;
   - a fixed-point path with explicit error bounds for the many
     low-precision terms.
3. The engine op, the Sage-layer route and its crossover, wasm timings, and
   the tests.

## Limits

- The ball radius stays within $2^{20}$ bits of its midpoint, which caps
  this route at about $n = 7.6 \cdot 10^{10}$. `N_MAX` is $5 \cdot 10^{10}$.
  Above it, a fixed-point implementation can lift the cap later.

## As built

(updated each round)
