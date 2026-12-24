# Provenance of sagebrush-primes

`sagebrush-primes` is written from published mathematics only. No code from PARI/GP, FLINT, Sage, mpmath,
Boost, GSL, Cephes, primecount or any other library is copied, translated or shared.

**The logarithmic integral (`src/li.rs`).** It uses these formulas:

- the series for $\mathrm{Ei}$: Abramowitz and Stegun, *Handbook of Mathematical Functions*, 5.1.10;
- the continued fraction for $E_1$: A&S 5.1.22, the even part of DLMF 6.9.1,
  $e^t E_1(t) = 1/(b_0 - c_1/(b_1 - c_2/(b_2 - \cdots)))$ with $b_n = t + 2n + 1$, $c_n = n^2$, cut off after $b_N$ and
  evaluated backward by the recurrence $Q_{n-1} = b_{n-1} Q_n - c_n Q_{n+1}$. The number of terms $N$ is known
  beforehand: the convergents' denominators are $B_n = (n+1)!\,L_{n+1}(-t)$ with the Laguerre polynomials $L_n$, so by the
  determinant formula (DLMF 1.12(ii)) the $n$-th difference of the convergents is $1/((n+1) L_n L_{n+1})$, all positive;
  with $(n+1)(L_{n+1} - L_n) = t S_n$, $S_n = L_0 + \cdots + L_n$ (all at $-t$), those from $n = M = N + 1$ on add up to at
  most $1/(t S_M L_M)$, and $e^t E_1(t) \ge 1/(t + 1)$ makes the relative error at most $(t + 1)/(t S_M L_M)$. That
  decreases in $t$, and is at most $2^{-57}$ at the least $t$ of each $N$ the code uses;
- the asymptotic expansion of $\mathrm{li}$: A&S 5.1.51.

The Chebyshev coefficients in `src/li_cheb.rs` are fitted by `gen/li_cheb.py`. It interpolates
$f(L) = L e^{-L}\mathrm{Ei}(L)$ at Chebyshev nodes, with values from mpmath 1.3.0 at 60 digits, and anyone can
run it again.

**The prime sieve (`src/sieve.rs`).** A segmented sieve of Eratosthenes over the odd numbers, as in
Bays and Hudson, "The segmented sieve of Eratosthenes and primes in arithmetic progressions to $10^{12}$",
*BIT* 17 (1977).

**The prime counting function (`src/prime_pi.rs`).** It uses the combinatorial method of Lagarias, Miller and
Odlyzko, "Computing $\pi(x)$: the Meissel-Lehmer method", *Math. Comp.* 44 (1985), with
$\pi(x) = \varphi(x, a) + a - 1 - P_2(x, a)$ and the special leaves found with a segmented sieve and a binary
indexed tree, as in Deléglise and Rivat, "Computing $\pi(x)$: the Meissel, Lehmer, Lagarias, Miller, Odlyzko
method", *Math. Comp.* 65 (1996). The tree over 64-bit words follows Oliveira e Silva, "Computing $\pi(x)$:
the combinatorial method", *Revista do DETUA* 4 (2006). The tuning ($y = \alpha x^{1/3}$ with
$\alpha = (\log_{10} x)^2 / 24$) is ours, set by timing.

**Testing.** `tests/prime_pi.rs` checks $\pi(10^k)$ against OEIS A006880: through $10^{11}$ in debug builds and $10^{13}$ in release builds, with $10^{14}$ through $10^{16}$ in an ignored test enabled by `--ignored`. It also checks $\pi(x)$ at other $x$ against a direct count of the sieve's primes.

mpmath was run as an oracle: `tests/li_reference.txt` holds its values of $\mathrm{li}(x)$ at about
850 exact doubles, to 30 digits.
