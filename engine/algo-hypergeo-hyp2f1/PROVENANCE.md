# How this was written
Every step below is either derived here from the equation named beside it ("own, from ..."), or taken from the paper named. The author (an AI agent) wrote the first two versions before opening the DLMF and the papers; on Dec 23, 2026 the sources under "Compared" were opened and the code was compared with them, equation by equation. The plans of the elementary functions (reducing the argument, tables, squaring) are common techniques the author knew beforehand; the steps, degrees and bounds are own. For the fourth version, the same day, src/'s own double-double sums, products and quotients were replaced by the shared module below, and check/'s by integers ("check/" below).

No source code of a library or program other than the engine was opened.

# The shared module src/shared/dd.rs
Copied unchanged; its licence, MIT OR Apache-2.0, is in the file.

> `dd.rs` (sha256 5e4d09cb24f2b1413cad7e137ac49283cdad7803c09d1256157fece5e9a38b18) is written from the papers: error-free transformations
> from Ogita, Rump, Oishi, "Accurate sum and dot product", 2005, doi
> 10.1137/030601818 (Algorithms 1.1, 3.1, 3.2, 3.3, 3.5); addition,
> multiplication and division from Joldes, Muller, Popescu, "Tight and
> rigorous error bounds for basic building blocks of double-word arithmetic",
> 2017, doi 10.1145/3121432 (Algorithms 4, 6, 7, 10, 15, 18), with bounds as
> proved there and in Muller, Rideau, "Formalization of double-word arithmetic,
> and comments on [that paper]", 2022, doi 10.1145/3484514;
> square root from Lefevre, Louvet, Muller, Picot, Rideau, "Accurate
> calculation of Euclidean norms using double-word arithmetic", 2023, doi
> 10.1145/3568672 (Algorithm 8).
> Added by us, with derivations: scaling near the ends of the range, the
> division and square root without a fused multiply-add, and an integer square
> root for builds without `std`. No library source was read. Joldes, Muller and
> Popescu note that the QD library also has the algorithms numbered 4, 6 and 10
> in their paper.

This pack uses its `two_sum` (3.1), `add` (6), `mul` (10), `div` (18) and `from_sum`; not its square root. Its feature `std` is declared and off (SPEC.md, "Claimed").

# Compared (opened Dec 23, 2026)
- NIST Digital Library of Mathematical Functions, https://dlmf.nist.gov: every equation numbered in this file, in SPEC.md and in the code. All agree. One number was wrong: 4.2.12, here now 4.2.26 (`pow`) and gone from a comment in src/lib.rs.
- M. Joldes, J.-M. Muller, V. Popescu, Tight and rigorous error bounds for basic building blocks of double-word arithmetic, ACM Trans. Math. Software 44 (2017), article 15res (HAL hal-01351529v3). The bounds used here are its Theorems 3.1 (sum), 5.1 (product) and 7.2 (quotient, Algorithm 18; the third version had Algorithm 17). The code allows 32u^2.
- J.-M. Muller, L. Rideau, Formalization of double-word arithmetic, and comments on the paper above, ACM Trans. Math. Software 48 (2022) (HAL hal-02972245v2), abstract and results on these algorithms: formal proofs confirm these bounds.
- R. P. Brent, P. Zimmermann, Modern Computer Arithmetic, version 0.5.9 (2010): Algorithms 1.1, 1.2, 1.6, 3.2 and 3.3, and the text beside them. Opened after check/'s integer arithmetic was written, and compared with it ("check/" below).
- J. R. Shewchuk, Adaptive precision floating-point arithmetic and fast robust geometric predicates, Discrete Comput. Geom. 18 (1997) (the author's copy, CMU-CS-96-140R): Theorem 10, Grow-Expansion, and the remark on zero elimination after it.
- F. Johansson, Computing hypergeometric functions rigorously, arXiv:1606.06977v2 (2016), later ACM Trans. Math. Software 45 (2019): opened Dec 26, 2026. Section 7.3, "Corner case": near e^(+-i pi/3) it continues 2F1 by Taylor steps of the differential equation, two of them from the series at 0. The idea is the same here; one step, other base points, and the recurrence and bounds of SPEC.md, "The Taylor step", are own.
- G. Marsaglia, Xorshift RNGs, J. Statistical Software 8 (14) (2003): opened Dec 26, 2026. Section 3, `xor64` with the shifts 13, 7, 17.

# Named, not opened
- W. Buehring, SIAM J. Math. Anal. 18 (1987); N. Michel, M. V. Stoitsov, Comput. Phys. Comm. 178 (2008); J. W. Pearson, S. Olver, M. A. Porter, Numer. Algorithms 74 (2017): references of the catalogue entry. Nothing here follows them.

# Every loop
"Own" means derived here from the equation named; the place of the derivation is given.

## src/dd.rs
| what | origin |
|---|---|
| the midpoints of `add`, `mul`, `div` | the shared module, above |
| the bounds `e`, `LOW`, `HIGH`, `scaled`, `half` | own: SPEC.md, "Underflow in double-double"; `half`'s last correction was proposed by the hostile review of the second version |
| `exp` | own, from 4.2.19 and e^(x+y) = e^x e^y: x = k log 2 + j/32 + r with a table of exp(j/32), and the Taylor polynomial by Horner's rule. Degree and remainder bound: own, in the comment |
| `sincos` | own, from 4.19.1 and 4.19.2: subtracting multiples of pi/2, Taylor polynomials by Horner's rule. Degrees and bounds: own, in the comment |
| `ln`, `ln_from` | own, from 4.6.1: with y near log x, log x = y + log(1 + d), d = x e^-y - 1; three terms. Remainder: own, in the comment |
| `ln_first` | own, from 4.6.1: m in [sqrt(1/2), sqrt 2], log m = log(1+t) - log(1-t) with t = (m-1)/(m+1), twice the odd part of 4.6.1. 12 terms: own choice; its error is measured by `ln_from`, not assumed |
| `atan2_from` | own: turn x + iy back by t with cos t, sin t, then the tangent of the small rest and two terms of 4.24.3. Remainder in the comment |
| `atan2_first` | own, from 4.24.15 and 4.24.3: quotient at most 1, a table of atan(j/8), atan t = atan c + atan((t-c)/(1+tc)), 8 terms; its error is measured by `atan2_from` |
| `gamma_parts`, `digamma`, `shift` | Stirling's series 5.11.1, 5.11.2 with the remainder of 5.11(ii), after moving x up by 5.5.1 and 5.5.2. The same plan as `gamma_point` in engine/ball/src/special.rs, which was read first; written anew for double-double. The shift to 25 and beyond: own choice for the 17 terms used |
| `asymptotic` | Horner's rule for 5.11.1, 5.11.2; the remainder is the first term left out (5.11(ii)) |

## src/kernel.rs
| what | origin |
|---|---|
| `series`, the sum | the definition 15.2.1, by the ratio of its terms |
| `series`, the split of rounding errors (`et`, `es`) | own: t_(n+1) = t_n z k_n + e gives et_(n+1) = et_n abs(z k_n) + e, and the error of a sum is at most the sum of the errors; stated in the comments |
| `ratio` and the end of `series` and `conn_log` | own: SPEC.md, "The tail" |
| `pow` | own, from x^(2k) = (x^k)^2: repeated squaring over the binary digits of the exponent; else x^s = e^(s log x) (4.2.26) |
| `sin_pi`, the loop | the series 4.19.1, by the ratio of its terms; alternating with falling terms, so the last term bounds the rest |
| `Gam`, `psi` | the reflections 5.5.3 and 5.5.4 |
| `conn` | 15.8.4, with 15.1.2 and 5.5.3 |
| `conn_log` | 15.8.10, with 15.1.2; psi(x+1) = psi(x) + 1/x (5.5.2) moves the bracket on |
| `step` | own: the recurrence for Taylor coefficients from the differential equation 15.10.1, and the bounds: SPEC.md, "The Taylor step". The start by 15.5.1 |
| `log` | own: log abs(x) = log m + log(1 + r^2)/2, m the larger part |
| `gauss` | 15.4.20 |
| `exact_zero` | Horner's rule for the polynomial of 15.2.1 from its last term, numerator and denominator kept apart; own: S_k = 1 + z S_(k+1) (a+k)(b+k)/((c+k)(k+1)) |

## src/par.rs, src/num.rs, src/lib.rs
| what | origin |
|---|---|
| `Par::plus`, `add` | Shewchuk's Grow-Expansion with zero elimination (Theorem 10 and the remark after it), one component at a time |
| `near_int` | own: the rounded leading part is taken off, exactly, until it is 0 |
| `scale`, `ldexp_exact`, `nearest` | own: powers of 2 in steps that stay in range; an integer rounded to the bits a double has, ties to even, by comparing the rest with one half |
| `lg`, `log2` | own: exponent plus mantissa as a rough logarithm; costs only |
| `plan`, `solve`, `at_one`, `at_infinity` | own: SPEC.md, "Method"; the signs at infinity from 15.8.2 and 15.8.8's leading terms |

## check/
| what | origin |
|---|---|
| `W`, the numbers (checker only, never ships) | a sign, an integer of 192 bits, an exponent; schoolbook integer arithmetic, below. Double-double and its steps don't occur in it |
| `start` | 15.2.1 by the ratio of its terms |
| `hop` | own: the differential equation 15.10.1 at w + v with y = sum t_n, t_n = y_n v^n: the recurrence in SPEC.md, "The Taylor step", multiplied by v^(n+2), without its bounds |
| `walk` | own: straight lines round 1, steps a fixed part of the distance to the nearer of 0 and 1 (the radius of convergence); starts by `start` and 15.5.1. Not a general integrator. The second walk and the spoiled third one: own |
| `gauss` | 15.5.18 at z = 1, where the term in F(c-1) vanishes: F(c) = (c-a)(c-b)/(c(c-a-b)) F(c+1); then 15.2.1 |

The arithmetic of `W`, written as an own derivation without a text at hand, then compared with Brent and Zimmermann. No text of the book was copied. A number is m 2^e with 2^191 <= m < 2^192. `cut` keeps the 192 leading bits of an integer, so it loses less than 2^-191 of it.
- Product: the book's Algorithm 1.2 (BasecaseMultiply) with three words of 64 bits, one difference: the words are added up as they are multiplied. Then the cut, which is Algorithm 3.3 (FPmultiply) with rounding towards zero: error below 2^-191.
- Sum and difference: word by word with a carry or borrow, Algorithm 1.1 (IntegerAddition) and the remark on subtraction after it. The operands are first aligned, a the larger one, as in Algorithm 3.2 (FPadd), but with one word kept below a's last bit in place of its round and sticky bits: in units of 2^(e_a - 64) a is exact, and b, moved there, loses less than one unit. What the cut drops and this unit are together less than one last bit of the result, which is at most 2 abs(a): error below 2^-190 abs(a).
- Quotient `over`: with r = m_x, 193 times: if r >= m_y, take m_y off and note a 1, else a 0; double r. As r < 2 m_y at every start, that is the floor of 2^192 m_x/m_y, which is above 2^191; then the cut: error below 2^-191. This is long division, Algorithm 1.6 (BasecaseDivRem) in base 2; the book guesses a digit from the leading words and corrects it, here the whole divisor is compared.
- `over_int`: long division by one word, Algorithm 1.6 with n = 1 in base 2^64; two words by one is an exact division of 128-bit integers, so no digit is guessed. It gives the floor of 2^64 m_x/n for n < 2^64.

Tested against exact integers (the engine's `BigInt`, a dev-dependency).

## scripts/, tests/, examples/
| what | origin |
|---|---|
| compare.py `ode` (`ser`, `go`) | own: 15.2.1, 15.5.1 and the recurrence from 15.10.1, as in check/, in mpmath's arithmetic |
| compare.py `third` (`S`, `f`, `g`) | 15.2.1 with 15.8.1, 15.8.2 and 15.8.5, with 15.1.2 and 5.5.3 |
| reference.py | the two above and mpmath's `hyp2f1`; writes tests/reference.txt |
| tables.py | the definitions, in mpmath with 80 digits; writes src/tables.rs |
| fixed.py | mpmath's `hyp2f1` and compare.py's `ode`; writes tests/fixed.txt. The other numbers in tests/fixed.rs: by hand, or mpmath, as said there |
| the random numbers in tests/ and examples/ | Marsaglia's `xor64`; and s -> 6364136223846793005 s + 1442695040888963407 mod 2^64, the constants of Knuth's MMIX as Wikipedia's page "Linear congruential generator" lists them. They only choose points |
| tests/values.rs, formulas | closed forms and relations 15.4.14, 15.5.11, 15.8.1, compared with the DLMF; the points in `tiny_parts`, `right_values_are_not_refused` and `half_with_a_large_bound` that a comment ascribes to reviews come from this pack's review reports |

# Black boxes
SciPy 1.18.1 and mpmath 1.3.0 (both BSD) were run, not read, for values, conventions and times. No code was taken from them, and no licence file is due.
MathWorks, documentation page of `hypergeom` (Symbolic Math Toolbox): conventions, the side of the cut among them. No number of it is used.

# Engine crates
engine/ball (Ball: arithmetic, exp, log, sin, cos, atan, pi, lgamma, digamma), engine/bigint, engine/interrupt: used as dependencies; ball's source was read.
