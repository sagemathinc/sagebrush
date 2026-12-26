# Provenance

**Method.** D. E. Amos, *A Subroutine Package for Bessel Functions of a Complex Argument and Nonnegative Order*, Sandia report SAND85-1018, May 1985, read (text layer of the scan, web.archive.org copy of infoserve.sandia.gov/sand_doc/1985/851018.pdf) for the plan: which functions are computed in which half-plane, power series, Miller's algorithm, forward recurrence of K, uniform expansions, continuation, and what accuracy means for a small part. From its section 11 are the three published values in tests/values.rs (`published`). The journal paper, Algorithm 644, ACM TOMS 12 (1986) 265-273, was not available and not read. **Amos's Fortran code was not opened**, nor SciPy's translation of it.

**Formulas.** NIST Digital Library of Mathematical Functions, pages opened in December 2026: 10.2, 10.4, 10.5, 10.6, 10.11, 10.17 (10.17.5-6 and the error bounds 10.17.13-15), 10.19, 10.20 (10.20.2-6, 10.20.10-11, the constants A_1(0), B_0(0), B_1(0) that tools/gen_tables.py checks, and 10.20(ii), Figure 10.20.2, for the singularities), 10.25, 10.27, 10.28, 10.29, 10.34, 10.40 (10.40.10-12), 10.41 (10.41.3-11), 9.2, 9.7, 13.3, 13.4. The derivations in SPEC.md are ours, from these.

**Code of our own project, taken along**
- `src/dd.rs`: unchanged from the pack `spf.bessel-int` (sha256 5e4d09cb..., MIT OR Apache-2.0, notice in the file). That pack's PROVENANCE.md says of it: written from Ogita, Rump, Oishi, "Accurate sum and dot product", 2005; Joldes, Muller, Popescu, "Tight and rigorous error bounds for basic building blocks of double-word arithmetic", 2017; Muller, Rideau, "Formalization of double-word arithmetic", 2022; Lefevre, Louvet, Muller, Picot, Rideau, "Accurate calculation of Euclidean norms using double-word arithmetic", 2023; no library source was read. These papers were not read again for this pack.
- `src/elem.rs`: from the same pack; left out: `t_minus_atan`; added: `sincos_full`, `sincos_n`. Its derivations are in that pack's SPEC.md (3, 4, 7). The comments about them and about equal bits are ours.
- `src/kernel.rs`: `series`, `series_pair`, `middle`, `gammas`, `debye`, `hankel_sums` are that pack's `series`, `small_x_pair`, `k_middle`, `gammas`, `debye`, `hankel` rewritten for complex numbers; its Derivations 1 and 2 are restated in SPEC.md. The rest (the regions, `large`, `airy`, the tagged powers of i, continuation) is new.
- `check/src/lib.rs`: the integer orders of Y and K follow that pack's check, for complex z.

**Tables.** All of `src/tables.rs` is computed by `tools/gen_tables.py` (mpmath, exact rationals) from definitions; none is copied. The generator's part up to DEBYE is that pack's; the tables for Ai at Gaussian integers and the Taylor coefficients of A_k, B_k are new.

`splitmix64` in check/examples/measure.rs: G. Steele, D. Lea, C. Flood, "Fast splittable pseudorandom number generators", OOPSLA 2014 (the well-known constants, not looked up). `xorshift` in tests/values.rs, check/examples/overflow_scan.rs and range.rs: G. Marsaglia, "Xorshift RNGs", J. Stat. Software 8 (2003), triple (13, 7, 17), not looked up. Both only make test points.

**Black boxes run**: mpmath 1.3.0 (besselj, bessely, besseli, besselk, hankel1, hankel2, airyai) as a reference, also for the fixed values in tests/values.rs (`names_of_the_systems`, `ends_of_the_range`, `the_worst_corner`, `edge_with_fma`) and in the unit tests of src/complex.rs (there exp, log, sin, cos, atan, sqrt); SciPy 1.18.1 for special values and times. No other system.

**Documentation read** (December 2026, for MERGE.md): MathWorks' pages besselj, bessely, besseli, besselk, besselh; the page Bessel of R's base package (R itself was not run). **Third-party source code read: none**, so there is no licence file.
