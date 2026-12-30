# Provenance
K-C: C. A. Kennedy, M. H. Carpenter, Diagonally implicit Runge-Kutta methods for ordinary differential equations. A review, NASA/TM-2016-219173 (work of the US government), opened from ntrs.nasa.gov.

| Part | Place | Origin |
|---|---|---|
| Coefficients of 4(3) and 5(4) | src/tableau.rs, tools/tableau.py; typed a second time in check/src/tableau.rs from the same text | K-C Table 16 (p. 90) and Table 25 (p. 100): the numbers are the method itself; the order conditions are tested in check/ |
| Dense output of 4(3) and 5(4) | src/tableau.rs, tools/tableau.py (not typed again in check/, which tests the doubles of src/) | K-C Appendix B |
| TR-BDF2 | the same | K-C section 4.1.1, eq. (219); weights b^ of order 3 from the queue's entry; they are the only solution of sum b^ c^m = 1/(m+1), m = 0, 1, 2, and checked exactly |
| Term x^5 of the 5(4) interpolant; second d of 4(3) | src/tableau.rs, tools/companion.py | Own, SPEC.md; needed because K-C eq. (59), b*(1) = b, is not true of K-C's table for 5(4) |
| Stage equations, k from them, iteration matrix | src/step.rs `attempt`, `iterate` | K-C section 2.15, eqs. (81)-(84); reuse of k_s: section 2.15 (Olsson, Soederlind); treatment of M: own |
| Convergence test by the rate, at least two iterations, slow convergence | src/step.rs `iterate` | K-C eqs. (85)-(87), (110) and the text on Shampine; tests 2 and 3, the remembered rate, the measured rounding (`settled`, `residual`, `rounding`): own, SPEC.md, "Newton" |
| First guess from the dense output, limit x <= 3 | src/step.rs `predict` | K-C section 2.18, eqs. (115), (116) |
| Difference quotients | src/step.rs `jacobian`, `increment` | the definition, K-C eq. (91); increment and retries own |
| Ratios error/estimate, \|d A^-1\|_1 | tools/estimates.py | Own |
| Fixed numbers | tests/common/numbers.rs, written by tools/fixed.py | Own: the text of SPEC.md in 40 digits, mpmath |
| Error estimate without the filter | src/step.rs `attempt` | K-C eq. (104); the filter (107) was tried and left out, SPEC.md |
| Step size | src/drive.rs `go` | K-C eq. (93) with alpha = 0.7/p, beta = 0.4/p, own choice, roots by eq. (94); limits after K-C section 2.16 |
| Cubic Hermite polynomial | src/step.rs `accept` | textbook; follows from its four conditions |
| First step, slope at the start | src/start.rs | Own, SPEC.md, "The start" |
| Null spaces, index test, correction | src/index.rs | Own derivation, SPEC.md, "Singular M"; elimination with complete pivoting is textbook |
| LU | src/lu.rs | Own: textbook elimination by rows, row scaling |
| Trees, order conditions | check/src/tableau.rs, tools/tableau.py | the definition (E. Hairer, S. P. Norsett, G. Wanner, Solving ODEs I, II.2, not opened; recalled); K-C section 2.2 states the same conditions |
| Positivity by Descartes' rule on parts of the interval | check/src/tableau.rs `positive` | known method (Vincent, Collins-Akritas), recalled; own code |
| Radau IIA | check/src/path.rs | collocation at the zeros of the Radau polynomial, coefficients computed from that definition; Hairer-Wanner II, IV.5 recalled, not opened |
| Random numbers | tests/common/mod.rs | copied from the pack nu.implicit-dae-bdf; xorshift64* (S. Vigna 2016); tests only |
| Test problems | examples/problems, tools/reference.py | Robertson's reactions (H. H. Robertson, "The solution of a set of reaction rate equations", in Numerical Analysis: An Introduction, 1966, and E. Hairer, G. Wanner, Solving ODEs II), van der Pol, Oregonator, HIRES, Prothero-Robinson, Brusselator: published in the last book too, not opened, constants recalled; tests/traps.rs `relaxation`: ours; both sides use the same constants |
| Diode circuits, transistor amplifier, titration | tests/circuits.rs | circuits: Kirchhoff's laws, values from this pack's review; amplifier: the standard test problem, Hairer-Wanner II, recalled, not opened; end values from SciPy's Radau, called only |

Not opened: Hosea and Shampine 1996; Kennedy and Carpenter 2019; Hairer and Wanner II. No solver's source was opened, SciPy's neither. SciPy 1.18.1 `solve_ivp` was called only. MATLAB: the public documentation pages of ode23tb and odeset (R2026b) were read for the front end; no source of MATLAB's was opened. Read in the sibling packs: the documents and the head of src/lu.rs of nu.implicit-dae-bdf (row scaling, the interrupt call); no code of theirs is here but tests/common/mod.rs.
