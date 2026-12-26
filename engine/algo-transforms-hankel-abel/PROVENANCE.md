# Provenance

No GPL or LGPL source was read. Papers and documentation used:

| what | source | where in src/ |
|---|---|---|
| Log grids: transform pair, `U_mu`, `u_m`, real part at the highest frequency, inverse, low-ringing condition | A. J. S. Hamilton, Uncorrelated modes of the non-linear power spectrum, MNRAS 312 (2000) 257-284, Appendix B, eqs (155)-(186); arXiv astro-ph/9905191 | `fftlog.rs`, `special.rs::hankel_multiplier` |
| Quasi-discrete transform, eqs (3)-(8) | M. Guizar-Sicairos, J. C. Gutierrez-Vega, J. Opt. Soc. Am. A 21 (2004) 53-58, section 2 | `qdht.rs` |
| Quadrature at Bessel zeros, eqs (1.1), (1.2), (5.1), (5.2) | H. Ogata, A numerical integration formula based on the Bessel functions, Publ. RIMS 41 (2005) 949-970 | `quad.rs::eval_ogata` |
| BASEX functions (14), projections (15), Tikhonov solution (8), (13) | V. Dribinski, A. Ossadtchi, V. A. Mandelshtam, H. Reisler, Rev. Sci. Instrum. 73 (2002) 2634-2642 | `abel.rs::basex`, `rho`; (15) only in `check/reference.py`; (8), (13), (14) again in `check/basex_edge.py` |
| Bessel series, recurrence, Hankel's and Neumann's expansions, zeros, Stirling's series | NIST Digital Library of Mathematical Functions, 10.2.2, 10.6.1, 10.17.3, 10.23.15, 10.21 (10.21.19, 10.22.41, 10.22.43 and 10.22.49 in `check/reference.py`; 10.22.49 also in `check/underflow_check.py`), 5.11.1 | `special.rs` |
| Pairs used as tests | the list in `entry.json`, recomputed by `check/reference.py` from the integrals | `tests/` |

**Adapted code.** `abel.rs::three_point` is adapted from PyAbel 0.9.1, `abel/dasch.py`, function `_bs_three_point` (MIT,
`LICENSE-PyAbel.txt`): the closed forms of the cell integrals I0, I1 were taken from there, because C. J. Dasch, Applied Optics 31
(1992) 1146-1152 could not be obtained; PyAbel's documentation says that eq. (7) of the paper has two misprints. The loop over cells,
the cancellation-free differences and the derivation in the comments are ours. The onion-peeling matrix W (`abel.rs::onion`, `chord`) is
the geometric chord length; the same file (`_bs_onion_peeling`) was read, too, and has the same W.
`abel/basex.py`: only the lines with the words `reg` and `correction` were seen. The idea of an intensity correction is PyAbel's;
the reference pair and the formula in `rescale` are ours.

**Known only by title**: J. D. Talman, J. Comput. Phys. 29 (1978) 35-48 (through Hamilton's appendix) and Dasch's paper. Dasch's printed
tables were therefore not compared. J. Segura's paper on zeros was not used: the argument in SPEC.md section 2 is Sturm's comparison theorem.

**Ours**: the piece rules (Gauss-Legendre 20, Gauss-Lobatto 13, nodes computed at run time from the Legendre recurrence), the test of f for smoothness below Ogata's first nodes
the estimate at a singularity and the bound for a kernel that underflows (section 3 of SPEC.md), Wynn's epsilon
algorithm (DLMF 3.9.11), Gauss's rule for thin cells of the Abel transform, the search for the highest hill, the trapezoidal rule for the BASEX projections, centre finding, the code of the FFT (radix 2 and
Bluestein's chirp) and of the golden section search in `center.rs::top_of_hill`.
The two named methods are older: L. I. Bluestein, A linear filtering approach to the computation of discrete Fourier transform, IEEE Trans. Audio Electroacoustics 18 (1970) 451-455;
J. Kiefer, Sequential minimax search for a maximum, Proc. Amer. Math. Soc. 4 (1953) 502-506 (golden section as the limit of the Fibonacci search). Both papers are known only by their citations, their full texts were not read;
the correctness of our code rests on its own tests. Constants in `special.rs` are Bernoulli quotients `B_2k/(2k(2k-1))`.

**Black boxes, output only**: SciPy 1.18.1 (`scipy.fft.fht`, `ifht`, `fhtoffset`), PyAbel 0.9.1 (operators; besides the file named above),
mpmath (reference values).

The names of SciPy, MATLAB and R functions in `MERGE.md` come from their public documentation: SciPy 1.18.1 reference; MathWorks help pages
`besselj`, `besselh`; R manual, package base, page Bessel. No code of MATLAB or R was read, and neither was run.
Where the behaviour of SciPy is stated, it was run as a black box.
