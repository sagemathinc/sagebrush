# Provenance

## Papers and books read
- J. Waldvogel, "Fast Construction of the Fejer and Clenshaw-Curtis Quadrature Rules", BIT 46 (2006) 195-202, author's version of January 11, 2006 (sam.math.ethz.ch): sections 1 to 4; (2.1) to (2.6) the nodes and explicit weights. `src/cheb.rs` writes these sums as Fourier transforms (SPEC.md). Its sequence for Fejer 1 is half his (4.4), the one for Fejer 2 half his (3.10); the one for Clenshaw-Curtis is (2.4) term by term, not his v + g of (3.10) and (4.2). His Matlab code was not used.
- K. V. Cartwright, "Simpson's Rule Cumulative Integration with MS Excel and Irregularly-spaced Data", J. Math. Sci. Math. Educ. 12(2) (2017) 1-9: equations (6) to (19). (8), (10): one interval of a parabola. The paper's appendix prints a short symbolic Matlab program; it came with the text, and nothing was taken from it.
- N. Hu, "Newton-Cotes quadrature" (lecture notes, 2026): definition of interpolatory rules, "Error of closed Newton-Cotes formulas" with proof, the four classical rules. It stands in for P. J. Davis and P. Rabinowitz, Methods of Numerical Integration, 2nd ed. (1984), chapter 2, which entry.json names: the book could not be had here and was not read; Waldvogel cites its pages 85 and 86 for the weights.
- NIST Digital Library of Mathematical Functions, 3.5(i), 3.5(ii) (trapezoid, Simpson, Romberg: 3.5.1 to 3.5.12) and 4.19 (series of sine and cosine).
- M. Joldes, J.-M. Muller, V. Popescu, "Tight and rigorous error bounds for basic building blocks of double-word arithmetic", ACM TOMS 44(2) (2017), article 15res (HAL hal-01351529v3): algorithms 1, 2, 6, 7, 10, 15, 17 with theorems 3.1, 4.1, 5.1, 6.2, 7.1. All of `src/dd.rs`'s arithmetic; `Wide` there applies the same algorithms to numbers brought between 1 and 2, with an exponent beside them (our own). The product without fused multiply-add is Dekker's with Veltkamp's splitting, as described in the header of the pack spf.gauss-rules' `src/dd.rs`, which was read (its first 150 lines; not copied).
- J. O. Smith, "Mathematics of the Discrete Fourier Transform", appendix, "Bluestein's FFT Algorithm" (ccrma.stanford.edu/~jos/dft): the transform for any length by a convolution. The paper by Rabiner, Schafer and Rader (1969) could not be had.

## Documentation
- MathWorks, `trapz` and `cumtrapz`, R2026b: the arguments' meaning, dimensions, and the numbers of the examples (tests/rules.rs, `matlab_documentation`). No .m file was opened.
- SciPy 1.18.1's docstring of `fixed_quad` (two values in tests/rules.rs).

## Permissively licensed source
- scipy/integrate/_quadrature.py, SciPy 1.18.1 (BSD-3-Clause, `LICENSE-SCIPY.txt`), read.
  - `sampled::plain_simpson`: adapted from its `_basic_simpson` and `simpson` (the weights and the rule that a quotient with divisor 0 counts as 0).
  - `sampled::plain_trapezoid`: the form of the line in its `trapezoid`.
  - The last part of `sampled::cumulative_simpson` (`plain`): adapted from `_cumulative_simpson_unequal_intervals` and `_cumulative_simpson_equal_intervals`.
  - `sampled::scipy_both`, `sampled::scipy_last`: our own closed forms of what that rule gives.
  - `newton_cotes`' table of fractions: some of its numbers are in tests/rules.rs (`newton_cotes_published`), none in src/.
  - The rest was read, not adapted: which errors there are, the shapes, which interval gets which parabola.
  - `lib/_packs/quadrature_fixed_rules.py`: the checks, shapes, messages and result types of its `cumulative_simpson`, `romb` (the printed table too), `newton_cotes` and `fixed_quad`.

## Constants
pi in three doubles: tools/constants.py (mpmath). tests/fixed.txt: tools/gen_fixed.py.

(The scripts in tools/ and check/ were not brought into this tree.)

## Asked as black boxes
NumPy 2.5.1 (`trapezoid`, `fft`) and SciPy 1.18.1 (`scipy.integrate`) by check/check.py and tools/speed.py.

## Our own code
Read: lib/scipy/integrate.py, lib/numpy/__init__.py (trapezoid), lib/_matlab_poly.py (trapz), lib/_matlab_numeric_more.py (cumtrapz) of Sagebrush. Used: engine/bigint.
