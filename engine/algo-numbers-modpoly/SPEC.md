# ec.modpoly: the classical modular polynomial Phi_l(X, Y), l prime

Written before the program. What the author remembered of other programs: PROVENANCE.md. Sources, both held:
- [E] A. Enge, Computing modular polynomials in quasi-linear time, Math. Comp. 78 (2009), arXiv 0704.3177: section 2.2.
- [BS] R. Bröker, A. V. Sutherland, An explicit height bound for the classical modular polynomial, Ramanujan J. 22 (2010), arXiv 0909.3442: (1), Theorem 1.
- [DLMF x] NIST Digital Library of Mathematical Functions, equation x (dlmf.nist.gov).

Phi_l(X, j(z)) = (X - j(lz)) prod_(b mod l) (X - j((z + b)/l)) [BS (1)]; symmetric, integer coefficients, degree l + 1 in each variable [BS, section 1].

| step | what | from |
|---|---|---|
| 1 | Refuse l that isn't a prime (composite levels: a later step, not begun) | [BS] is for primes |
| 2 | H = 6 l log l + 18 l bounds log of every coefficient; primes p > l with product > 2 e^H, rounded up | [BS] abstract (corollary of Theorem 1); factor 2 for the sign |
| 3 | For each p: j = E4^3 / Delta to q^(l^2); E4 = 1 + 240 sum sigma_3(n) q^n; Delta = q prod (1 - q^n)^24, by the 8th power of Jacobi's sum (-1)^n (2n+1) q^(n(n+1)/2) = prod (1 - q^n)^3 | proof A; Jacobi's identity: [DLMF 20.2.1] differentiated at z = 0 against [DLMF 20.4.2], q^2 there being q here; the grouping: own choice, because one sparse series is enough |
| 4 | j^r for r = 1..l, exponents -r to l^2; s_r = l sum_k a_(r, lk) q^k, k from ceil(-r/l) to l | [E (2.1)] with v = -1/l |
| 5 | elementary functions c_r of the l conjugates from the s_r by Newton's relation, terms to q^l | [E (2.2)]; the precision l is [E]'s d = l + 1 terms from valuation -1; division by r <= l < p |
| 6 | times (X - j(lz)); only exponents <= 0 are kept | [E 2.2], v_infinity = -l |
| 7 | each coefficient is a polynomial in j: take off the leading term, repeat | [E 2.2] |
| 8 | Chinese remainders, symmetric range | [E, end of 2.2] |

Checks inside the program (own choice, because a wrong table is worse than none): Phi(X, Y) = Phi(Y, X) and Kronecker's congruence
Phi = (X^l - Y)(X - Y^l) mod l (proof B), before anything is returned.
Memory: l^2 numbers for each series of step 3-4, about l^2/2 coefficients of H bits for the answer. No limit on l but memory and Stop.
Time for one p: l products of series of l^2 + l terms (number-theoretic transform).
Not used: the volcano method (Bröker, Lauter, Sutherland, arXiv 1001.0402), faster for large l; a later step.

## Proof A: j = E4^3 / Delta
[DLMF 23.15.7]: j = 1728 J = 32 (a + b + c)^3 / theta_1'(0)^8, where a, b, c are the 8th powers of theta_2, theta_3, theta_4 at 0 and the
nome is e^(pi i z). By [DLMF 20.4.2], theta_1'(0)^8 = 256 q prod (1 - q^n)^24 with q = e^(2 pi i z), so j = (a + b + c)^3 / (8 Delta).
So j = E4^3 / Delta is the statement a + b + c = 2 E4. Write D = {Im z > 0}, T: z -> z + 1, S: z -> -1/z. "Weight k" means f(z + 1) = f(z)
and f(-1/z) = z^k f(z), nothing more. All functions here are holomorphic in D with series in q that converge for |q| < 1.

(1) a + b + c has weight 4 and constant term 2. At argument 0, [DLMF 20.7.27-29] give under T: a -> a (the factor e^(pi i/4) to the 8th
power is 1), b -> c, c -> b. [DLMF 20.7.31-33] with tau' = -1/tau, to the 8th power, give a(-1/z) = z^4 c(z), b(-1/z) = z^4 b(z),
c(-1/z) = z^4 a(z). The constant terms of a, b, c are 0, 1, 1.

(2) Delta has weight 12 and no zero in D. By [DLMF 20.4.6] a b c = theta_1'(0)^8 = 256 Delta, and by (1) T and S permute a, b, c, S with
the factor z^4 for each. The product q prod (1 - q^n)^24 converges and has no factor 0 for 0 < |q| < 1. Its series begins with q.

(3) E4 has weight 4 and constant term 1. Let G(z) = sum 1/(m z + n)^4 over the pairs of integers (m, n) other than (0, 0). It converges
absolutely, locally uniformly in D, and T and S permute the pairs, so G has weight 4. For its series: [DLMF 4.22.3] at pi z gives
pi cot(pi z) = 1/z + sum_(n >= 1) (1/(z + n) + 1/(z - n)), and in D also pi cot(pi z) = pi i (q + 1)/(q - 1) = -pi i - 2 pi i sum_(d >= 1) q^d.
The third derivatives are -6 sum_n 1/(z + n)^4 = -2 pi i sum_d (2 pi i d)^3 q^d, so sum_n 1/(z + n)^4 = (8 pi^4/3) sum_d d^3 q^d.
The terms with m = 0 give 2 zeta(4), those with m and -m the same, so G = 2 zeta(4) + (16 pi^4/3) sum_(n >= 1) sigma_3(n) q^n. The
coefficient of z^3 in cot z is -1/45 by the series of cos and sin, and -2 zeta(4)/pi^4 by [DLMF 4.22.3]; so 2 zeta(4) = pi^4/45 and
G = (pi^4/45)(1 + 240 sum sigma_3(n) q^n) = (pi^4/45) E4.

(4) Every z in D can be moved by T, its inverse and S to a point with |Re| <= 1/2 and Im >= sqrt(3)/2. Those moves give points
(a z + b)/(c z + d) with integers a, b, c, d, a d - b c = 1, whose imaginary part is Im z / |c z + d|^2. Only finitely many (c, d) have
|c z + d| below a given bound, so there is a w of largest imaginary part among them, and by T it can be taken with |Re w| <= 1/2.
If |w| < 1, S would raise the imaginary part to Im w / |w|^2. So |w| >= 1, and Im w >= sqrt(3)/2.

(5) f = a + b + c - 2 E4 is 0. It has weight 4 and constant term 0, so its series begins with q or later. Put h = f^3 / Delta. By (2) h is
holomorphic in D and has weight 12 - 12 = 0: T and S don't change it. Its series begins with q^2 or later, so h -> 0 as Im z -> infinity,
uniformly in Re z. If h weren't 0, then by (4) |h| would take its largest value over D in the region of (4), where it tends to 0 upwards,
hence at a point of D. By the maximum principle h would be constant, and the constant is its limit 0. So h = 0 and f = 0.

## Proof B: Kronecker's congruence
Let j = sum a_k q^k (a_k integers), t = q^(1/l), w a primitive l-th root of 1, and work with series in t over Z[w], modulo the prime
1 - w, which divides l. The conjugate f_b = j((z + b)/l) = sum a_k w^(bk) t^k is g = sum a_k t^k modulo 1 - w, for every b. So
prod_b (X - f_b) = (X - g)^l = X^l - g^l, and g^l = sum a_k^l t^(lk) = sum a_k q^k = j. In the same way j(lz) = sum a_k q^(lk) = j^l.
Together Phi_l(X, j) = (X - j^l)(X^l - j) modulo 1 - w, and modulo l, as both sides have integer coefficients. A polynomial in j with
integer coefficients whose series is 0 mod l is 0 mod l (its leading term is c q^-d, so l divides c; and so on down). Hence the
congruence holds in Z[X, Y].
