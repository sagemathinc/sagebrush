# Sources

No code was adapted from anywhere; no source of any program was read, except the programs printed in Kassam and Trefethen's paper (see there). Papers read (sections used):

- S. M. Cox, P. C. Matthews, Exponential time differencing for stiff systems, J. Comput. Phys. 176 (2002) 430-455: **not at hand**; ETDRK4 taken
  from Kassam-Trefethen section 2 and Hochbruck-Ostermann 2005 (5.15), ETD2RK from (5.3) there with c_2 = 1.
- A.-K. Kassam, L. N. Trefethen, Fourth-order time-stepping for stiff PDEs, SIAM J. Sci. Comput. 26 (2005) 1214-1233: section 2 (formulas,
  contour means, used only in check/), section 3 (KdV, Burgers, KS problems), section 5 ((5.2), Allen-Cahn). The paper prints MATLAB programs;
  src/ doesn't follow them. Until round 1 the NumPy reference in check/bench.py followed the program of Fig. 7 step by step; it was thrown away and
  written anew from the table (5.15) of Hochbruck and Ostermann, with phi_k by Gauss-Legendre quadrature of the defining integral.
- M. Hochbruck, A. Ostermann, Explicit exponential Runge-Kutta methods for semilinear parabolic problems, SIAM J. Numer. Anal. 43 (2005) 1069-1090:
  (5.3), (5.15), (5.16) Krogstad, (5.19) the 5-stage method, section 6 (examples (6.1), (6.2) and their orders).
- M. Hochbruck, A. Ostermann, Exponential integrators, Acta Numerica 19 (2010) 209-286: section 2.7 (Lawson's method), section 4.2 (Krylov spaces).
- M. Hochbruck, A. Ostermann, J. Schweitzer, Exponential Rosenbrock-type methods, SIAM J. Numer. Anal. 47 (2009) 786-803: section 5 (exprb32,
  exprb43), section 6 (non-autonomous problems, (6.4), (6.5)).
- A. H. Al-Mohy, X. Liu, A scaling and recovering algorithm for the matrix phi-functions, arXiv 2506.01193: the recurrence (13) and the double-argument
  formula (14) (numbers of the web version); (13) is stated for the Pade approximants. For phi_j itself the recurrence is the
  definition in SPEC.md, section 1. Their Pade approximants and parameter choice are not used.
- J. Niesen, W. M. Wright, A Krylov subspace algorithm for evaluating the phi-functions appearing in exponential integrators, arXiv 0907.4631:
  Lemma 2.1 (the linear initial value problem), section 3.2 (error series, estimate and corrected scheme (8)-(10)).
- C. A. Kennedy, M. H. Carpenter, Additive Runge-Kutta schemes for convection-diffusion-reaction equations, NASA/TM-2001-211038 (Appl. Numer. Math.
  44 (2003) 139-181): appendix D, the tables ARK4(3)6L[2]SA - ERK (p. 47 of the report) and - ESDIRK (p. 48). They are the method itself. The fractions were read from the page image; check/imex.py verifies their order conditions to 1e-23, and tests/order_conditions.rs those of orders 1 to 4 for the doubles in src/.
- U. M. Ascher, S. J. Ruuth, R. J. Spiteri, Implicit-explicit Runge-Kutta methods for time-dependent partial differential equations, Appl. Numer. Math. 25 (1997)
  151-167: not at hand; the table of ARS(4,4,3) from S. Boscarino, L. Pareschi, G. Russo, arXiv 1110.4375, appendix 8.3 (p. 23); order 3 verified in fractions, and by tests/order_conditions.rs.
- U. M. Ascher, S. J. Ruuth, B. T. R. Wetton, SIAM J. Numer. Anal. 32 (1995) 797-823: not at hand; SBDF2-4 from K. Chow, S. J. Ruuth, Linearly stabilized
  schemes for the time integration of stiff nonlinear PDEs, arXiv 2104.12340, (16)-(18); orders verified in fractions.
- H. Ranocha, L. Dalcin, M. Parsani, D. I. Ketcheson, Optimized Runge-Kutta methods with automatic step size control for compressible computational fluid dynamics,
  arXiv 2104.06836, sections 2 and 4: the controller PI34 (0.7, -0.4). The limits (1/5, 5, 1.2, 0.9) are ours, the factor 5 is the entry's.
- M. Baudin, R. L. Smith, A robust complex division in Scilab, arXiv 1210.4539, section 2.4: Smith's method (R. L. Smith, Algorithm 116: Complex division,
  Commun. ACM 5 (1962) 435, not at hand), the division by the larger part in `C64::div`. The paper prints the method as a program (Fig. 3); it was looked up in round 4,
  after our code was written, and the code wasn't changed. The quartering of huge operands is ours.
- Y. Saad, Numerical methods for large eigenvalue problems, 2nd edition, section 4.1.1: the power method. `Matrix::norm2_estimate` applies it to A^T A, whose largest eigenvalue is |A|_2^2.
- D. Seibel, K. H. Mood, S. Nassyr, P. Chawla, J. Badwaik, A. Herten, Accelerating fast Fourier transforms with the RISC-V vector extension, arXiv 2612.15532, section II-B:
  Stockham's self-sorting kernel of radix p (decimation in frequency). `Fft::pass` is the variant with decimation in time, derived in its comment; looked up in round 4.

Ours, with the argument in SPEC.md: the evaluation of phi_1 without cancellation, the split at |z| = 2.5 (check/phi.py), the choice of degree 15,
Simpson's rule, the growth factors and the rounding allowance in the Krylov estimate (its constants fitted to measurements), the one-sided parabola for df/dt and its step, the heuristics `step_limit` and first step, the reduction of the angles in the FFT, all constants of `real_limit` (computed by check/limits.py).

The Brusselator in examples/bench.rs and the Oregonator in examples/probe.rs are common test problems, stated in full there.

Black boxes run, not read: SciPy 1.18.1 (`expm`, `solve_ivp`), NumPy 2.5.1, mpmath.
The engine crate `sagebrush-nd` (ours) is used as frozen.
