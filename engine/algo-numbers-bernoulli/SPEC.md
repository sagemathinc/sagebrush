# One Bernoulli number, exactly

`bernoulli(n, max_bytes) -> (numerator, denominator)`, lowest terms, denominator > 0. B_1 = -1/2; B_n = 0 for odd n > 1.

Sources, by the short names used below. All were read; PROVENANCE.md says which versions.
**[DLMF x]** NIST Digital Library of Mathematical Functions, equation x. **[H]** Harvey, arXiv:0807.1347v2.
**[BH]** Brent and Harvey, arXiv:1108.0286v3. **[M]** Milla, arXiv:1809.00533v6.

## Steps (n >= 2 even)

| | Step | Place, or own choice |
|---|---|---|
| 1 | Refuse if `need_bytes(n)` is more than the caller has | own choice, because only memory may end a computation; no other limit |
| 2 | D = product of the primes p with (p-1) \| n | [DLMF 24.10.1] and the sentence after it; [H] section 3 |
| 3 | The divisors of n, and whether d+1 is prime, by trial division | own choice, because it is plainly right and costs O(sqrt n) for each divisor |
| 4 | \|B_n\| = 2 n! zeta(n) / (2 pi)^n; sign + when n = 2 mod 4, - when n = 0 mod 4 | [H] section 1, (1); [BH] section 2, (5); [DLMF 25.6.2] |
| 5 | A = \|B_n\| D is a positive integer: approximate it and round | [H] section 1 (the "zeta-function algorithm") |
| 6 | zeta(n) by the Euler product over the primes p <= M | [DLMF 25.2.11]; [H] section 1 |
| 7 | How large M must be, and the error of stopping there | own choice, because the sources read give no bound: proof A |
| 8 | Each quantity as two integers, a bound below and one above | own choice, because then no estimate of precision has to be trusted |
| 9 | p^-n with only the bits that count, about W - n log2 p | own choice, because p^-n has that many significant bits above 2^-W |
| 10 | pi = 426880 sqrt(10005) / S | [M] introduction, the displayed formula; 640320^(3/2) / 12 = 426880 sqrt(10005) |
| 11 | S by binary splitting; how many terms | own choice, because the term ratio is rational: proof B |
| 12 | One integer between the bounds: that is A. Two or more: again with more bits. None: refuse | own choice, because A is an integer (step 5) and lies between the bounds |
| 13 | Check: D B_n = -D/p mod p for each p \| D | from [DLMF 24.10.1], multiplied by D: every other term is 0 mod p |

## Proof A: the Euler product's tail
R = prod_(p>M) (1 - p^-n)^-1 is the sum of m^-n over m = 1 and the m whose prime factors are all > M; those m are > M. So
0 <= R - 1 <= sum_(m>M) m^-n <= (M+1)^-n + (M+1)^(1-n)/(n-1) <= 2 (M+1)^(1-n), as n >= 2 and M >= 1.
With l = floor(16 log2(M+1)), found exactly as the bit length of (M+1)^16 less one, R - 1 <= 2^-r, r = floor((n-1) l / 16) - 1.

## Proof B: pi
S = sum_k t_k, t_k = a_k (A + Bk), A = 13591409, B = 545140134, C = 640320, a_0 = 1,
a_k / a_(k-1) = -24 (6k-5)(2k-1)(6k-1) / (k^3 C^3) (from the factorials in [M]).
- |a_(k+1) / a_k| <= 24 * 72 / C^3 and (A + B(k+1)) / (A + Bk) <= (A + B)/A, so |t_(k+1) / t_k| <= 2^-41
  (the test `chudnovsky_ratio_bound`, in integers).
- So stopping before k = K leaves at most 2 |t_K| <= 2 A 2^(-41K) < 2^(25-41K), less than one unit of 2^-s when 41K >= s + 26.
- With P, Q the products of numerators and denominators of the ratios over a range, and T its sum over the common
  denominator, two neighbouring ranges join as P1 P2, Q1 Q2, T1 Q2 + P1 T2.

## The answer can't be wrong through too little precision
Each bound is rounded outward, so A lies between the two bounds whatever the precision was. If they hold a single integer, it is A.

## The loop ends
(2 pi)^n >= 2^(53n/20), as 6.28^20 > 2^53 and pi > 3.14; zeta(n) < 2. So A < 2^t with t = bits(2 n! D) + 1 - floor(53n/20).
M is chosen with r >= t + 9, so the tail widens the enclosure by less than 2^-8. All other widths go to 0 as the guard bits
grow (they double each time). So after finitely many rounds the enclosure is narrower than 1/2 and holds one integer.

## Stop and memory
The caller's `stop` is asked between primes, squarings and joins; one multiplication or division of the largest
size isn't broken off by this crate. `need_bytes` is an estimate, compared with measured peaks by examples/measure.rs.

## Checks
tests/values.rs: the recurrence [DLMF 24.5.3] to 400; the engine's tangent numbers (another method) to 3000; Kummer's
congruence [DLMF 24.10.3] (m = n, not 0, mod p-1) at 20000 and 50000; the denominators by brute force; pi, proof B's
bound and the splitting by themselves. examples/measure.rs: Kummer at larger n. Ten errors put in on purpose, one at a time, each turned the tests red (the script is not in the repository).
