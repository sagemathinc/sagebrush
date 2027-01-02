# Sources of spf.expint

Formulas (papers and handbooks; no text copied):
- NIST Digital Library of Mathematical Functions (dlmf.nist.gov): 6.2 (definitions; f and g, 6.2.17-20), 6.4 (continuation), 6.5 (connections), 6.6 (power series), 6.12(i) and 6.12(ii) (asymptotic series and their error bounds), 5.11.1 (Stirling's series), 8.7.1 (series of the incomplete gamma function), 5.5.3 (reflection), 8.19 (E_p: 8.19.1, series 8.19.8 and 8.19.10, recurrence 8.19.12, continued fraction 8.19.17, inequalities 8.19.19 and 8.19.21).
- A. Gil, J. Segura, N. M. Temme, Numerical Methods for Special Functions, SIAM 2007, ch. 6 (continued fractions, even part): named by the entry as background; no algorithm or number was taken from it.
- Pairs of doubles (src/dd.rs), each step written with the paper open and named in the code by its number:
  - [JMP] M. Joldes, J.-M. Muller, V. Popescu, Tight and rigorous error bounds for basic building blocks of double-word arithmetic, ACM TOMS 44(2), 2017 (inria.hal.science/hal-01351529v3/document): `quick` = Algorithm 1 (Fast2Sum), `add_f` = 4 (DWPlusFP, bound 2u^2), sum = 6 (AccurateDWPlusDW, 3u^2/(1-4u)), `mul_f1` = 7 (DWTimesFP1, 1.5u^2 + 4u^3; only inside the division), `mul_f` = 8 (DWTimesFP2, 3u^2), product = 10 (DWTimesDW1, 7u^2), `div_f` = 15 (DWDivFP3, 3u^2), division = 17 (DWDivDW2, 15u^2 + 56u^3).
  - [ORO] T. Ogita, S. M. Rump, S. Oishi, Accurate sum and dot product, SIAM J. Sci. Comput. 26(6), 2005, 1955-1988 (tuhh.de/ti3/paper/rump/OgRuOi05.pdf): `two_sum` = Algorithm 3.1, `split` = 3.2, `two_prod` = 3.3, with fma 3.5.
  - [LLMPR] V. Lefevre, N. Louvet, J.-M. Muller, J. Picot, L. Rideau, Accurate calculation of Euclidean norms using double-word arithmetic, ACM TOMS 49(1), 2023 (hal.science/hal-03482567/document): `sqrt` = Algorithm 8 (SQRTDWtoDW, 25/8 u^2 by Theorem 3.6); its fma step is done with [ORO]'s product, which gives the same double (comment in the code).
  - History, as it was: in the first round all of these steps (two_sum, quick, two_prod with its splitting, add_f, mul_f, the sum, the product, the division, `over` in src/real.rs = Algorithm 15 without its last Fast2Sum, sqrt) were written from memory, without a paper open, though the comments named Dekker and Knuth. An audit found that the first division had the form of the QD library's; QD's source was not opened. In the second round that division became an own derivation and the sum was written as Algorithm 6 from J.-M. Muller's slides of 2023. In the fourth round every one of them was deleted and written again from the three papers above; the earlier text was not edited, but its author had it on the screen shortly before. RESULTS.md compares old and new bit by bit.
  - [JMP] remarks that the QD library also has the algorithms it numbers 4, 6, 8 and 10; they were taken from the paper, not from QD. It also gives QD's division as its Algorithm 16 and says that 17, used here, returns exactly the same result with the useless operations removed.
  - check/ uses none of these steps: its arithmetic is the engine's ball crate.
- M. Payne, R. Hanek, Radian reduction for trigonometric functions, ACM SIGNUM Newsletter 18 (1983), 19-24: the scheme for large sin/cos arguments.
- E_p for negative p uses DLMF 8.7.1 (through 8.19.1) since the first review, which found the recurrence unstable there; the strip next to the cut far out (SPEC.md: the mean over Poisson's distribution and its moments) was worked out here from 8.19.10.
- The choice of regions by |z| + Re z, the pairing of the two singular terms of 8.19.10 for p near an integer, and the split of the fraction into f64 and pair levels were worked out here; SPEC.md gives the reasons and scripts/cf_levels.py the measurements.

Origin of each loop (all written for this pack from the formulas):
- src/dd.rs: exp, log, log1p, sin, cos, atan: Taylor series (DLMF 4.2.19, 4.6.1, 4.19.1-2, 4.24.3) after a reduction with tables of 2^(i/64), log, sin, cos and atan, own choice of tables and lengths; reduce: Payne and Hanek as above.
- src/real.rs: Horner's rule on the fitted pieces; f and g by 6.2.17-20.
- src/complex.rs: ein 6.6.2; sici_series 6.6.5-6; asym 6.12.1; fraction, fraction_real: the even part of 8.19.17, evaluated backwards with a fixed number of levels; ep_series, ep_series_real: 8.19.10, the joined term as derived in SPEC.md (Method); ep_sc's recurrence 8.19.12; ep_low: 8.19.1 with the series 8.7.1 of the incomplete gamma function, the first term taken as 1; power, gamma_power (exact quarter turns): own derivation, SPEC.md (Method), with the reflection formula 5.5.3; window: 8.19.10 divided by the series of e^w, own derivation, SPEC.md (Method); log_gamma: 5.11.1.
  moments: 1/(p-1-k) expanded in (k-w)/d, d = p-1-w, and averaged over Poisson's distribution P(k) = e^-w w^k/k!. For its central moments m_j: k P(k) = w P(k-1) gives E[(k-w)^(j+1)] = w E[(k+1-w)^j] - w E[(k-w)^j] = w sum_(i<j) binomial(j, i) m_i, a known recurrence.
- check/: the same sections of the DLMF in ball arithmetic.

Constants: all of src/tables.rs is written by scripts/gen_tables.py with mpmath 1.3.0 (BSD); nothing is typed in by hand but the first eleven rational coefficients B_2k/(2k(2k-1)) of 5.11.1 in src/complex.rs (from the Bernoulli numbers).

Expected values in tests/: fixtures.txt and parts.txt by mpmath 1.3.0 and, for E_p, by scripts/sweep.py from 8.19.10 and 8.19.17 (scripts/fixtures.py, scripts/parts.py); the signs in parts.rs by scripts/signs.py from 8.19.10; pairs.txt by scripts/pair_steps.py; in values.rs, `each_interface`, the examples of SciPy's reference pages (BSD-3-Clause) and, for the MATLAB and R interfaces, arguments of ours with mpmath's values; the rest are recorded values of SciPy 1.18.1 and special values.

Documentation read for behaviour: scipy.special docstrings of exp1, expi, expn, sici, shichi; MathWorks pages of expint, sym/expint, ei, sinint, cosint, logint; the reference manual (text only) of CRAN's `expint`.

Programs run as black boxes: SciPy 1.18.1 (values, special values, times), mpmath 1.3.0 (reference values), Octave 8.4 `expint` (special values). No source of SciPy, Cephes, Boost, GSL, Octave, PARI, FLINT/Arb or R was read, and no function here follows anyone's code, so there is no NOTICE or licence file to carry.

Engine crates: src/ uses none. check/ uses `sagebrush-ball` (base/engine/ball).
