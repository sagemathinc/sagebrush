# Sources

Bibliographic data checked at Crossref on 23 December 2026, except for the arXiv papers. No source code of any library was adapted.

| Source | read | used for |
|---|---|---|
| L. Condat, A direct algorithm for 1-D total variation denoising, IEEE Signal Process. Lett. 20 (2013) 1054-1057, doi:10.1109/LSP.2013.2278339 (author's PDF) | all | `condat` in line.rs: the box "1D TV Denoising Algorithm", steps 1 to 7; (6), (7); the ramp of Section II.A in the tests. The C code he offers was not opened |
| A. Barbero, S. Sra, Modular proximal optimization for multidimensional total-variation regularization, arXiv:1411.0589v3 | Sections 2.1 to 2.4 | `string` in line.rs (Algorithm 1), the last sample as a wall of width 0 (Algorithm 2), a penalty for each edge (2.4). Their library was not opened |
| J. Friedman, T. Hastie, H. Hoefling, R. Tibshirani, Pathwise coordinate optimization, Ann. Appl. Stat. 1 (2007) 302-332, doi:10.1214/07-AOAS131 (arXiv:0708.1485) | Proposition 2 and its proof | pieces don't split |
| A. Chambolle, J. Darbon, On total variation minimization and surface evolution using parametric maximum flows, Int. J. Comput. Vis. 84 (2009) 288-307, doi:10.1007/s11263-009-0238-9 | Section 3 (Propositions 3.3, 3.5), 4.1 to 4.3.2 | cut.rs: level sets as minimum cuts, division by levels |
| A. V. Goldberg, R. E. Tarjan, A new approach to the maximum-flow problem, J. ACM 35 (1988) 921-940, doi:10.1145/48014.61051 | Sections 2 to 4, and the remarks on heuristics at the end of Section 7 | `distances` and `balance` in cut.rs: push, relabel, the first-in first-out order, the form for minimum cuts, labels anew after n relabelings |
| A. Chambolle, An algorithm for total variation minimization and applications, J. Math. Imaging Vision 20 (2004) 89-97, doi:10.1023/B:JMIV.0000011325.36760.1e | Section 3 | the dual problem of iso.rs, the norm 8 of the squared divergence |
| A. Beck, M. Teboulle, Fast gradient-based algorithms for constrained total variation image denoising and deblurring problems, IEEE Trans. Image Process. 18 (2009) 2419-2434, doi:10.1109/TIP.2009.2028250 (author's manuscript) | Section 4 | `run` in iso.rs: FGP, (4.9) to (4.11) |
| B. O'Donoghue, E. Candes, Adaptive restart for accelerated gradient schemes, Found. Comput. Math. 15 (2015) 715-732, doi:10.1007/s10208-013-9150-3 (arXiv:1204.3982) | Section 3.2 | the restart in `run` |
| G. Marsaglia, Xorshift RNGs, J. Stat. Softw. 8 (2003), no. 14, doi:10.18637/jss.v008.i14 | Section 3 | random numbers of the tests and examples: the 64-bit generator with shifts 13, 7, 17 and its start value |

Not read, so not used: P. L. Davies, A. Kovac, Ann. Statist. 29 (2001) 1-65 (the download was refused; the taut string is taken from the two papers above); L. I. Rudin, S. Osher, E. Fatemi, Physica D 60 (1992) 259-268, where this objective comes from, as the papers above say.

Derived here, with the proof in SPEC.md: the bound `moved`; the proof for both methods of `line` with ties; `path` (values of the pieces from the signs alone, no splitting, joins of several pieces at once); the division at the mean in `grid` with its proof; the identity for the gap with a rounding residual, the bound for the distance and all rounding constants; the simple flow of `flat`. Derived in the comments: `quotient`, `whole`, the comparison in 192 bits. For the push-relabel method with several sources and lacks: add a source joined to each sample with an excess and a sink joined to each with a lack; the start is then the preflow with all edges from the source full, and our labels are theirs minus one.

BSD source read, not adapted: scikit-image 0.26.0, `skimage/restoration/_denoise.py`, the functions `_denoise_tv_chambolle_nd` and `denoise_tv_chambolle`; taken from it: the stopping rule and the energy in it, for the list of differences in SPEC.md. Of `denoise_tv_bregman` only the documentation was read, and it was run.

Programs run for comparison: scikit-image 0.26.0, CVXPY 1.10.0 with Clarabel 0.11.1, NumPy 2.5.1, SciPy 1.18.1.

Fixed numbers of the tests (tests/numbers/mod.rs): made by tools/fixed.py with Python's fractions and mpmath; its method for the exact problems is Section 3 of Chambolle, Darbon 2009, tried on all sets of samples, and for `isotropic` the papers above.
