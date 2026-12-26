# Sources

No code was copied or adapted from any program. Our functions follow these papers and public documents:

| Used for | Source |
|---|---|
| definitions, normalised recursion over the degree, rescaling, exactness of the Gauss-Legendre analysis, use of the mirror symmetry | N. Schaeffer, Efficient spherical harmonic transforms aimed at pseudospectral numerical simulations, G3 14 (2013) 751-758; read as arXiv:1202.6522v5, sections 2 and 3 (rescaling: section 3.5) |
| weights of both Fejer rules and of Clenshaw-Curtis | J. Waldvogel, Fast construction of the Fejer and Clenshaw-Curtis quadrature rules, BIT 46 (2006) 195-202, equations 2.3 to 2.5 (author's copy at ETH) |
| the shifted equiangular sampling theorem, Wigner d recursion over the degree, its start values and symmetries | P. J. Kostelec, D. N. Rockmore, FFTs on the rotation group, as restated in D.-M. Lux, C. Wuelker, G. S. Chirikjian, Parallelization of the FFT on SO(3), arXiv:1808.00896, section 2 (equations for D, d, the three term recurrence, the symmetries, the weights w_B) |
| q-derivative through the orders m-1 and m+1 | D. Tayli, M. Capek, L. Akrou, V. Losenicky, L. Jelinek, M. Gustafsson, Accurate and efficient evaluation of characteristic modes, arXiv:1709.09976, equation 43 |
| Legendre relations, default convention | NIST DLMF 14.10 and 14.30 |
| normalisations, relation of real and complex coefficients, power and cross power | public documentation of SHTOOLS, pages "Real spherical harmonics" and "Complex spherical harmonics" (documentation only; no source was opened) |
| penalty, influence matrix, cross-validation function, use of a singular value decomposition for a finite basis | G. Wahba, Surface fitting with scattered noisy data on Euclidean d-space and on the sphere, Rocky Mountain J. Math. 14 (1984) 281-300, section 1, equations 1.5 to 1.7 |
| Gauss nodes and weights: Newton's method on Legendre polynomials (we iterate in q, where the weight is 2/(dP_n/dq)^2) | F. Johansson, M. Mezzarobba, Fast and rigorous arbitrary-precision computation of Gauss-Legendre quadrature nodes and weights, arXiv:1802.03948, section 1 |
| start value of Newton's method for the nodes: the zero of the first term (m = 0) of the asymptotic expansion of P_n(cos q) | NIST DLMF 18.15.12 and the definition of alpha_(n,m) below it |
| Driscoll and Healy's grid pi t/(2L) and weights | J. D. McEwen et al., Sampling theorems and compressive sensing on the sphere, arXiv:1110.6297, equations 6 to 8 |
| FFT without a separate reordering (Stockham), twiddle factors before the butterfly; Bluestein's algorithm for large prime factors. `Smooth::run` was written from the derivation in SPEC.md, section 4 | N. K. Govindaraju, B. Lloyd, Y. Dotsenko, B. Smith, J. Manferdelli, High performance discrete Fourier transforms on graphics processors, SC 2008, section III with figure 2, and section IV.E |
| one-sided Jacobi SVD after a QR factorisation, rotation angle | Z. Drmac, K. Veselic, New fast and accurate Jacobi SVD algorithm I, LAPACK Working Note 169, section 1 |
| Gaussian factor exp(-l(l+1) sigma^2/2) | A. Challinor et al., All-sky convolution for polarimetry experiments, arXiv:astro-ph/0008228, section V, equation 54 |
| invariant distance and its bound | M. Kazhdan, T. Funkhouser, S. Rusinkiewicz, Rotation invariant spherical harmonic representation of 3D shape descriptors, SGP 2003, sections 3 and 4 |

Derived here, with the proof in SPEC.md: the step of the FFT (section 4), the difference form of the Legendre recursion (section 2) and of the Wigner recursion (section 6), the relation for m p_lm/sin q (checked
against numerical 60 digit values), the reduction of the penalised fit, the rule that ends the Jacobi iteration (section 5; by experiment, not proved), gamma from alpha in `from_matrix` (section 6), exactness of the vector analysis.
Neumaier's compensated sum, golden section search and Householder's reflection are textbook formulas written out from their definitions; the tests compare the results with independent values.

**Could not be read** (closed access or refused download): Driscoll and Healy 1994, Holmes and Featherstone 2002, Wieczorek and Meschede 2018, Wahba 1981, Varshalovich et al. 1988.
Where SPEC.md names Driscoll and Healy or Varshalovich, it relies on the restatements above; the sign convention of d is fixed by the tests (rotated values at rotated points).

Black boxes: SciPy 1.18.1 `sph_harm_y`, `eval_legendre`, `sph_legendre_p_all`, `roots_legendre` and NumPy 2.5.1 (called from check/, source not read).
For the comparison in MERGE.md also SciPy 1.18.1 `sph_legendre_p`, `assoc_legendre_p` and `spatial.transform.Rotation` (numerically), the documentation strings of `make_smoothing_spline` and
`SmoothSphereBivariateSpline`, and MATLAB's public documentation page of `legendre` (mathworks.com/help/matlab/ref/legendre.html); nothing is copied from them.
The round 1 version of `Smooth::run` had the twiddle factors after the butterfly, which the paper named here doesn't contain; it is replaced and nothing of it is left.
Fixed numbers in tests/common/data.rs come from check/reference.py (mpmath, 60 digits). There are no other tables of constants.
