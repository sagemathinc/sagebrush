# apx.poly-roots: all roots of a polynomial with floating-point coefficients

Crate `polyroots`: std only, no `unsafe`. `check/` (`polyroots-check`) shares no code with `src/`.

## 1. What is computed

Input: `a[0], ..., a[N]`, binary64 or complex binary64, highest power first (`roots_real`, `roots_complex`), or lowest
power first in the front ends that need it (§6). The polynomial is the one with **exactly** these coefficients; they
are not treated as approximations of something else.

Output (`Roots`), after removing leading zeros (degree n) and splitting off the z trailing zeros (z exact roots at 0):

| field | meaning |
|---|---|
| `roots[i]` | the n roots, with multiplicity, binary64 components |
| `radius[i]` | **proved**: see §2. The discs D_i = {\|x - roots[i]\| <= radius[i]} together contain every root |
| `cluster[i]`, `multiplicity[i]` | the connected component of the union of the discs that D_i is in, and its number of discs. **Proved**: a component of m discs contains exactly m roots, counted with multiplicity |
| `backward_error[i]` | eta_i = \|p(r_i)\| / sum_k \|a_k\| \|r_i\|^k: the least eps for which r_i is an exact root of a polynomial with coefficients a_k(1+e_k), \|e_k\| <= eps, e_k complex |
| `condition[i]` | kappa_i = sum_k \|a_k\| \|r_i\|^k / (\|r_i\| \|p'(r_i)\|): to first order, relative changes eps in the coefficients move the root by at most kappa_i eps \|r_i\| |
| `set_backward_error` | beta, **proved**: with q = a_n prod (x - r_i), for every sigma > 0 and every k, \|q_k - a_k\| sigma^k <= beta sum_j \|a_j\| sigma^j |
| `method`, `polished` | which eigenvalue method gave the starting values; whether they were refined |
| `converged` | every backward_error[i] is at the rounding level (<= 8(n+1)u, §4), or the root is below the normal numbers. With `polish: false`: always true (the QR iteration ended). If false, some values are not good roots, but every proved field still holds |

How to read them: `backward_error` near 1e-16 and `condition` 1e12 is a badly conditioned root (the data does not
determine it to better than about 1e-4 relative), not a bug. A large `backward_error` would be a bug or a failure;
with `polish` on it is returned only with `converged` false (§4), or for a root below the normal numbers (subnormal
values have fewer bits; 1 for a root that underflowed to 0).

kappa is 0 for a root split off at 0 (relative changes keep a zero coefficient zero), and infinity when p' is 0 there: at
a proved multiple root, or as computed. (The proof is radius 0 with multiplicity >= 2, not kappa.) The factor x^z is removed before kappa is computed. p' is evaluated in binary64, and again in
double-word arithmetic when kappa exceeds 1e9 (not on the slow path for extreme exponents, §3), so kappa is good to about
1e-3 up to 1e25 or so; it is a first-order quantity in any case. eta and kappa are computed values, not proved bounds.

## 2. What is proved

Notation: P is p without its proved exact roots (those at 0, and the groups of §3 step 5), of degree N;
r_1..r_N are distinct nodes; w_i = P(r_i) / (a_n prod_{j != i} (r_i - r_j)).

**T1 (inclusion; Smith 1970, quoted as Theorem 2.5 in arXiv:1110.3463).** All roots of P lie in the union of
|x - r_i| <= N |w_i|, and a component of m discs contains exactly m of them.
Proof. P/a_n - prod(x - r_j) has degree < N, so by Lagrange interpolation it is sum_i w_i prod_{j != i}(x - r_j).
So P/a_n = prod(x - r_j) (1 + sum_i w_i/(x - r_i)) = det(xI - (D - w 1^T)) with D = diag(r). Row i of D - w 1^T has
the Gershgorin disc |x - r_i + w_i| <= (N-1)|w_i|, which is inside |x - r_i| <= N|w_i|. The count follows by continuity
in t for D - t w 1^T, 0 <= t <= 1. Adding the exact roots with radius 0 adds as many discs as roots. QED

**T2 (tightening).** If D_i is a component of one disc, its root z_i satisfies
|r_i - z_i| = |P(r_i)| / (|a_n| prod_{j != i} |r_i - z_j|), and each |r_i - z_j| is at least
min over the discs k in the component of j of |r_i - r_k| - rho_k > 0. This removes the factor N for isolated roots.
In detail: |r_i - z_i| = |w_i| prod_{j != i} |r_i - s_j| / |r_i - z_j|, where s_j is the node used in w_i. If
|r_i - z_j| >= (1 - t_j) |r_i - s_j| with t_j >= 0 and sum t_j < 1, the product is at most 1/(1 - sum t_j). For an
isolated j, t_j = rho_j/|r_i - r_j|. In a component with least distance L, t_j = max(0, 1 - L/|r_i - s_j|): the distance to
the **node**, which differs from the reported value when coinciding values were moved apart (see T3). r_i itself is
its own node, because coinciding values are never isolated.
The new disc is inside the old one and holds the same root, so T1's statement still holds.

**T3 (the set as a whole).** Lemma: if q = (x - r) s with r != 0 then |r| |s_k| sigma^k <= sum_j |q_j| sigma^j for all k
and all sigma > 0. Proof: s_k = sum_{j>k} q_j r^{j-k-1} = - sum_{j<=k} q_j r^{j-k-1}; use the first form if |r| <= sigma
and the second otherwise. With theta = sum |w_i|/|r_i| and T1's identity,
|a_k - q_k| sigma^k <= theta ||q||_sigma, so ||q||_sigma <= ||p||_sigma/(1 - n theta), and beta = theta/(1 - n theta)
(infinity if n theta >= 1). When reported roots coincide without a proof that they are multiple, distinct nodes near
them are used in T1, the radius is enlarged by the distance moved, and the same lemma bounds the effect on beta
(each move by eps_i |r_i| changes the coefficients by at most eps_i ||q||).

T1 to T3 assume nothing about how good the values are, so they also hold for values that did not converge.

**Rounding.** P(r_i) is evaluated in double-word arithmetic with an explicit exponent where needed. With the bounds of
Joldes, Muller and Popescu (double-word times number 3u^2, sum 3u^2, plus number 2u^2; u = 2^-53) one complex Horner
step h z + a has relative errors at most (3 sqrt 2 + 3)u^2 on h z and 2u^2 on the sum, so the error is at most
10(n+1)u^2 sum|a_k||r|^k; the code uses 12(n+4)u^2, which covers underflow. This bound is added to |P(r_i)|. The products and quotients carry
relative errors O(nu), covered by an explicit inflation; distances whose squares are below 1e-150 are computed without squaring, so
that underflow does not add to this. When r^n leaves the range, p, p' and S share a power of 2^e that is changed on the way, or each value has its own exponent.
On the shared path each coefficient is scaled by one `ldexp`, so a_k 2^-e is rounded once; what that loses to underflow is
below 2^-1075 per component, so below sqrt(2) 2^-1075 for a complex coefficient, against a running S > 2^-500: at most
(n+1) 2^-574.5 S in all. (Round 2 multiplied by the factor 2^-e, which is itself 0 once e > 1074: coefficients that still
mattered, up to 2^-52 S, were dropped, and radii could be false.) When S is brought back into [2^-300, 2^300], p is
multiplied by 2^-k too, and its low word (and p itself, if |p| is far below S) can underflow: that loses below 2^-1075 per
component against S >= 1/2 after the rescaling, (n+1) sqrt(2) 2^-1076 S in all, again far inside the margin between 10(n+1)u^2
and 12(n+4)u^2.

*The exact product.* Each double-word times number step uses one error-free product, `two_product` of the shared
double-word module (`src/shared/dd.rs`, PROVENANCE.md): Ogita, Rump and Oishi's TwoProduct with Split (2005, Algorithms
3.3 and 3.2), or with a fused multiply-add (Algorithm 3.5) when the build has one; the module scales large operands
first. It is exact, as Joldes, Muller and Popescu's bound needs, when ab is finite and e_a + e_b >= -970
(e = floor(log2 |.|)), the module's condition. The factors here are a component of z (in the path's units) and the high word
of the running p. Outside that condition |ab| < 2^-969. The splitting of a and b is exact there too (its first product (2^27+1)a need not be
small, but its rounding does not matter). The high word, the four partial products and the partial sums of the low word are all
below 2^-966, so each of their 8 roundings is below 2^-1019; the pair is then off by less than 2^-1016 (the FMA form by 2^-1075).
Algorithm 8 has one more product, the low word of p times the factor, rounded once: if it underflows, that adds at most 2^-1075,
which the 2^-1016 covers with room to spare. That error is carried
on like S's terms: on the fast path |z|^j <= 2^lg and S >= 2^(-800 + lg), on the shared path S >= 2^-500 at every step, and on
the path with own exponents the larger component of p and of z is scaled into [1/2, 1) before the product, so the error is
below 2^-1014 |p| <= 2^-1014 S there. So it is below 2^-210 S per product, which the margin above covers. The split and FMA forms give the same pair inside the condition, so the results depend on the build only
where a product leaves it. The three proved fields hold for the numbers returned.

**A forward-accurate set is backward stable**: by T3's lemma, relative errors eps in the roots change
coefficient k by at most n eps ||p||_sigma sigma^-k to first order. So polishing the roots one by one does not lose the
joint backward stability of the QR algorithm; beta reports it after the fact in every case.

**Real input**: complex roots come in exactly conjugate pairs (equal real parts, opposite imaginary parts). A real
returned root alone in its component is proved to be a real root of p (the disc is symmetric and holds one root).

**Multiple roots**: a group with radius 0 and multiplicity m >= 2 is proved: p, p', ..., p^(m-1) are
exactly 0 at that binary64 number. Test: the values are dyadic rationals N/2^E with |N| < 2^B; they vanish modulo
enough primes near 2^62 that the product exceeds 2^B.

Not proved: convergence of the QR iterations or of the Ehrlich-Aberth sweeps (both are bounded in count, §4 and §5).

## 3. Method

1. Strip zeros; scale by a power of 2.
2. **Starting values.**
   - *Dense* (default for n <= 75): the companion matrix of numpy.roots (first row -a[1:]/a[0], ones below the diagonal),
     balanced by powers of 2 and reduced by the double-shift (real) or single-shift (complex) Hessenberg QR of LAPACK
     3.12's small-matrix path (dgebal's scaling, dlahqr/zlahqr, dlanv2). No Householder reduction is needed: the matrix
     is Hessenberg. dgebal's permutation never applies, since a_0 a_n != 0. The order is therefore NumPy's.
   - *Structured* (default above 75): A = Q D C*(B + e_1 y^T), each factor a sequence of rotators, O(n) storage and
     O(n) per sweep (Aurentz, Mach, Vandebril, Watkins 2015; turnover that conserves s1 s2 as in Part II, 2018,
     (5.3)). Single shift for complex, double shift for real input. It runs on the monic polynomial as it is; if that is
     out of range (max |a_k/a_n| >= 1e18, where the shifts carry no information) or stalls, on x = |a_0/a_n|^(1/n) y.
   - *Polygon*: if the companion entries leave the range, or QR stalls: points on the circles given by the upper
     convex hull of (k, log|a_k|) (Bini 1996, as described in Bini and Robol 2014, §6 and Theorem 13). Successive edges are
     turned by the golden angle: when every edge has one root, as for (x+1)^n, any stretch of moduli then has all
     directions. (Turned by 2 pi/n they form one turn of a spiral, and the sweeps needed grew like n/5.)
3. **Refinement** by Ehrlich-Aberth sweeps with p in double-word arithmetic: each root moves by N/(1 - N A), N = p/p',
   A = sum 1/(r_i - r_j). Real roots stay real and pairs stay pairs. A root stops when
   its step is below 2^-52 |r|, or when |p| is down to the rounding level. The sweeps end when all roots have stopped, or
   when in 12 sweeps no root has halved its smallest |p|/S (S = sum |a_k||r|^k) so far. Limits: 14 or 40 sweeps from good
   values, min(60 + n, 1000) from disturbed or polygon values; at most 10 rounds of 3 and 4. Two iterates much closer to each other
   than to a root take tiny steps: that does not count as stopping, and they are pushed apart. When a root's exponents are extreme, p is evaluated with explicit exponents (the slow path).
4. Discs of T1. Components of two or more discs are treated as clusters: the centre c is the root of p^(m-1) near the
   mean; the Taylor coefficients at c are computed in double-word arithmetic; the m roots of the local polynomial of
   degree m (m <= 100; larger components are left as they are) replace the cluster (this turns two near-equal reals into a pair, or the reverse, when the data says so);
   back to 3.
5. If the Taylor coefficients 0..m-1 at c vanish to working accuracy, the exact test of §2 is run, unless it would take
   more than 6 10^7 modular steps (about n m times the bits of c^n; then the root is not proved: (x-1)^2 (x^8000+3)); if it
   succeeds all m roots are c. Newton's method in step 4 may carry c out of the component, to a root that is already proved, or to a
   real one from the upper of two conjugate components (whose mirror image then lists c too). So the multiplicity that is tested
   is the number of times c would be listed in all, not m alone: no root is listed more often than was proved.
6. If some root is not accepted (§4), or a radius exceeds 1e-9 |r|, the sweeps are repeated without the real
   structure from disturbed values, and if that answer fails the same test, from the polygon (always; there is no
   shortcut); the acceptable answer with the smallest largest relative radius is kept. If none is acceptable, the one
   with the smallest is returned with `converged` false.
7. T1, T2, T3, eta, kappa on the values returned.

`Options { method, polish }`: `polish: false` returns the eigenvalues themselves (what numpy.roots gives, to rounding),
with the same diagnostics, or an error where the companion matrix is out of range (§4, §7.7).

## 4. Errors and edge cases (values, never panics)

| input | result |
|---|---|
| empty, or all zeros | `Ok`, no roots, `degree: None` (numpy.roots returns an empty array) |
| nonzero constant | `Ok`, no roots, `degree: Some(0)` |
| leading zeros | dropped |
| trailing zeros | as many exact roots 0, radius 0 |
| NaN or infinity anywhere | `Err(NonFinite)` (NumPy: LinAlgError, except where it ignores the value) |
| any degree | accepted: memory and `cancel` are the caller's business |
| `Method::Dense` above degree `MAX_DENSE` (the n x n complex matrix is larger than an address space: 11,585 with 32-bit addresses) | `Err(TooLarge)`, before allocating |
| a root larger than binary64, and some roots within a factor 5n of the largest binary64 number (the row on 8(n+1)u) | `Err(RootOverflow)`, for the whole call |
| a root below the subnormals | returned as 0 with radius 2^-1074 or more, eta = 1 |
| QR over its limit (30 max(10, n) sweeps) | `polish: false`: `Err(NoConvergence)`; otherwise the polygon start |
| `Method::Dense`: an entry a_k/a_0 above 1e270, or the last one below 1e-270 | the same. NumPy answers some of these: [1, 2, 1e-280], [1, 1e280, 1] |
| `Method::Structured`: out of range even after x = sigma y (step 2) | the same |
| every start ends with some eta_i > 8(n+1)u | `Ok` with `converged: false`, all n values, and their discs. (`Err(RootOverflow)` instead if the polygon puts a root within a factor 5n of the largest binary64 number, so x + 1.797e308 gives it although its root fits; `Err(NoConvergence)` if no start gave finite values.) No input is known that ends here; a unit test forces it by cutting the sweeps short |
| `cancel` returned true | `Err(Cancelled)`; it is polled at least once per root and sweep of the refinement, once per QR sweep, and inside long QR sweeps and balancing passes. The longest work between two polls is a few ms at the largest degrees (RESULTS.md) |

## 5. Cost

Dense O(n^3) (n <= 75 by default), structured O(n^2) time and O(n) storage; refinement O(n^2) per sweep, usually two;
discs O(n^2). A cluster of m roots costs O(n m + m^3); above m = 100 the cluster step is skipped.

Bound on the refinement: at most 3 sets of starting values, 414 sweeps each in the rounds, and 2 runs of min(60+n, 1000)
sweeps before them: never more than 3,242 sweeps of n root updates, each O(n). That is a guard, not an estimate: the hard
inputs of RESULTS.md take some tens. The cluster steps add at most 30 rounds of O(n m + m^3) per cluster, m <= 100.
Memory is O(n), plus m^2 numbers for the largest cluster step, except for `Method::Dense` and n <= 75: n^2 numbers (67 MB for
complex n = 2048). An answer that the first two starts leave coarse costs the third start too: (x^500-1)^4 takes about
twice the time of round 2 (RESULTS.md), with the same answer. `cancel` is polled before every root update.

## 6. Calls served

| call | here | convention |
|---|---|---|
| `numpy.roots(p)` | `numpy_roots` | highest power first; order of LAPACK's eigenvalues as far as §7.5 says; roots at 0 last |
| MATLAB `roots(p)` | `matlab_roots` | as above. MathWorks documents no order, and nothing about zero or empty input; the two outputs on its page are reproduced |
| `numpy.polynomial.polynomial.polyroots(c)` | `numpy_polyroots` | lowest power first; sorted by real, then imaginary part; zeros sorted in place |
| R `polyroot(z)` | `r_polyroot` | lowest power first; increasing modulus. R documents no order |
| `numpy.poly`, MATLAB `poly` (of roots) | `poly_from_roots` | highest power first, monic, products in double-word arithmetic; real if the roots are closed under conjugation. O(n^2). Coefficients beyond binary64 are returned as infinities (or 0), in an `Ok`. Accuracy (tests, not proved): the error of a coefficient of prod(x - r) is about 1.1e-16 times that of prod(x + \|r\|) |

NumPy returns a real array when every imaginary part is 0: `Roots::all_real`.

## 7. Differences from the references, with reasons

1. **Values.** numpy.roots returns eigenvalues of the rounded companion matrix, with a backward error of up to about
   u |a|^2 (Edelman and Murakami; Part II) and small roots lost when moduli differ widely. Here every root carries a proved
   radius, normally below 1.2e-16 |r|. `polish: false` keeps NumPy's losses: for x^75 - 2^75 the raw values are off by 0.39 (NumPy's by 0.48), and their radii say so. Example: [1, -1e200, 1e200, -1] has the roots 1e200, 1, 1e-200 to rounding (T1
   gives the discs); NumPy returns 0 for the last. `polish: false` gives the eigenvalues, as NumPy does.
2. **Multiple roots.** (x-1)^3 gives 1, 1, 1, proved exact by §2; NumPy gives 1.0000066 and 0.9999967 +- 5.7e-6i.
   There is a limit: (x-1)^8 (x-2)^8 (x-3)^8, all coefficients exact, stays one component of 24 with radius 5.1 |r|.
   Exact integer products with several multiple roots close together depend on the starting values: of the review's
   inputs, three integer products are worse than in round 1: degree 20 (round 1 proved it exact; now components of up to
   15 discs, radius 0.19 |r|), degree 15 (round 1: radius 3.1e-13 |r| with exact groups; now 0.035 |r|) and degree 24
   (one component of 24 in both, radius 2.3 |r| then, 1.7e4 |r| now). The cause is the polygon start of round 2
   (edges turned by the golden angle, needed for (x+1)^n): with round 1's points the cluster steps happened to separate
   the groups; no start of the present ones does. The radii are true. Two smaller examples, exact and not resolved: ((x-1)(x-2))^10,
   one component of 20 with radius 0.5 |r|, and (x-1)^13 (x-3), one of 14 with radius 7.9 |r|.
   (`lib/_packs/roots_poly_roots.py` finds the multiple roots that are whole numbers in such answers by exact division, so numpy.roots and MATLAB's roots
   give all of these exactly; for other multiple roots the limit stands.)
   Multiple roots that are **not binary64 numbers** can't be proved by §2's test at all. Each comes back as one component with its
   multiplicity, and a radius that grows with it: for (x^2-2)^m it is 1.0e-14 |r| for m = 2, 2.1e-9 for 3, 3.0e-7 for 4, 1.9e-5 for 5
   and 9.6e-4 for 6. Over (x^k-a)^m, a = 2 and 3, k = 2 to 7, m = 2 to 6, the largest is 4.5e-3 |r|, for (x^5-3)^6.
3. **Coefficient ratios that overflow**, as in [1e-300, 1, 1e300]: answered; NumPy raises LinAlgError.
   If a root itself overflows, an error value.
4. **NaN and infinity** always give an error; numpy.roots([nan]) returns an empty array.
5. **Order.**
   - Degree <= 75: the algorithm is NumPy's (LAPACK's dlahqr/zlahqr), but **the order is reproducible only when rounding
     does not decide it**. For random real or complex coefficients no difference was seen. It differs for
     ill-conditioned roots: in a check review of round 1, 111 of 600 polynomials with normally distributed real roots and
     444 of 600 with exact multiple roots; in all of the first and 440 of the second, NumPy's own order also changes when
     the coefficients change by one ulp.
     Reason: rounding inside the QR iteration. When shifts are nearly tied, or eigenvalues are ill-conditioned, a
     perturbation of the balanced matrix by 1e-16 of its norm (the algorithm's own backward error) decides which eigenvalue
     is deflated first. A typical case is one huge root and the rest near x^3 = c. Of 137 differences among 9,900
     polynomials, 113 change in NumPy under one-ulp changes of the coefficients, 6 more have a double root, and of the other
     18 the reviewer saw 17 change under that perturbation of the matrix. One, of degree 74, did not in 300 trials, and is unexplained.
     One LAPACK compiled two ways need not agree there either.
   - Degree > 75: **not NumPy's**. LAPACK switches to dlaqr0 (aggressive deflation), whose order is not reproduced.
     NumPy documents no order. `Method::Dense` keeps the small-matrix order at any degree, also not NumPy's.
   - If the eigenvalues were useless and the polygon start was used, the order is by decreasing modulus of the circles.
     `method` says so.
   - MATLAB: only the two outputs on MathWorks' page (roots of [3 -2 -4] and [1 0 0 0 -1]) are known to agree.
   - R: increasing modulus. `polyroot` itself mostly does not: for random polynomials of degree 8 the moduli
     increased in 55 of 1000 in my probe (to 1e-9), and in 18 of 1000 in the check review.
6. **Real roots.** A pair of close real roots, or a close conjugate pair, is told apart by the exact coefficients **when the discs
   are isolated** (x^2 - 2x + 1 + 2^-50 gives 1 +- 2^-25 i); eigenvalues can give either kind. In a component of two or more discs the
   values can be of the wrong kind too: x^10 - 2(1000x-1)^2 has two real roots 6.5 ulps apart near 0.001, and the pair
   0.001 +- 1.4e-18 i is returned, with multiplicity 2.
7. **`polish: false` out of range.** numpy.roots answers [1, 1e-300], [1, -1e300] and [1, -3e-160, 2e-320]; `polish: false` with `Dense`
   or `Auto` gives `NoConvergence` (cutoffs in §4). The default answers all three.
8. **Roots near the largest binary64 number** may be refused (§4); NumPy answers [1, 1.797e308].

What is not offered: roots of polynomials in the Chebyshev and other bases (numpy.polynomial.chebyshev.chebroots and
its relatives need the colleague matrix); more than double-word precision, so exact multiple roots of high multiplicity
next to others can come back as one cluster with a large radius (the examples in 2; for those of degree 15 to 24 the
starting values decide, not the precision). Clustered inputs that double-word precision does resolve need the third
start of §3 step 6 at times: degree 12 with double to quadruple one-decimal roots, or x^2 + 1.66e-130 x + 6.93e-261.
