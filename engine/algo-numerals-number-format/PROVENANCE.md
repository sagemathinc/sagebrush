# Sources of tb.number-format

Read, and used for definitions (no text or code copied):
* G. L. Steele Jr., J. L. White, How to print floating-point numbers accurately, PLDI 1990, 112-126: free-format (shortest) and fixed-format output.
* D. M. Gay, Correctly rounded binary-decimal and decimal-binary conversions, AT&T Bell Laboratories Numerical Analysis Manuscript 90-10 (1990), section 1: correct
  rounding, exact ties. `src/dec.rs` does not use its algorithm: it writes out all digits of m*5^k or m*2^k.
* R. L. Workman et al. (Particle Data Group), Review of Particle Physics, PTEP 2022, 083C01, Introduction, section 5.3 "Rounding" (pdg.lbl.gov, file of 11 August 2022): the
  354/949 rule, both examples, asymmetric errors. Used in `round_error`, `format_uncertainty_asymmetric`.
* JCGM 100:2008, Guide to the Expression of Uncertainty in Measurement, 7.2.2 and 7.2.6: the notations and test values.
* BIPM, The International System of Units (SI Brochure), 9th edition, version 4.01 (so the title in the English PDF of bipm.org, a file of 2 June 2026): section 3, table 7 (prefixes q to Q, the binary prefixes with their powers of 2, quoted there from IEC 80000-13),
  5.4.4 (decimal marker, groups of three, four digits), 5.4.5 (parentheses). The tables `SI` and `BINARY` in `src/eng.rs` and the example values come from there.
* R documentation (search.r-project.org, package base 4.6.2): the pages print.default, format, options (digits, scipen), Round, format.pval. For `r_style` and the comparisons in MERGE.md. R itself was neither run nor read.
* MathWorks documentation (R2026b): the page of `format`, and "Display Format for Numeric Values". For `matlab_short`; the test values are our own. The limits 10^3 and 10^-3 of the common scale factor:
  the sentence of the older `format` page as quoted on MATLAB Answers (question 296466, "Format short - how does it work?"), seen as a search result. For the comparisons in MERGE.md only: the pages of `round`, `num2str` and `str2double`.

Permissively licensed code:
* adapted from pandas/io/formats/format.py, pandas 3.1.2 (BSD-3-Clause, `LICENSE-pandas.txt`): the rule of `FloatArrayFormatter.get_result_as_array` (scientific if something is
  below 10^-digits, or cells are longer than digits+6 and something is above 1e6) and of `_trim_zeros_float` (common zeros trimmed down to one) is in our `layout`
  (`Notation::Range`, `Decimals::Places{trim}`) and `ColumnOptions::pandas_style` in `src/column.rs`. Written anew in Rust on exact digits.

Our own code read: `lib/_rill/fmt.py`, `lib/_matlab.py` (`_NumFmt`, `_eng`): that MATLAB shows integers below 1e9 without decimals, zeros as 0 and a single number outside the
limits in scientific form is taken from there. `sagebrush-interrupt` is used.

Black boxes run: CPython 3.14.10 (`decimal`, `fractions`, `repr`), pandas 3.1.2, NumPy 2.5.1.

Named in the entry but not used: U. Adams, Ryu (PLDI 2018) and ISO 80000-1 could not be read here; the shortest digits come from Rust's standard library.
