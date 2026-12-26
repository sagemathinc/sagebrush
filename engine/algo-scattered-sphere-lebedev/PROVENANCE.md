# Provenance
## Papers
- V. I. Lebedev, "O kvadraturakh na sfere" (Quadratures on a sphere), Zh. Vychisl. Mat. Mat. Fiz. 16:2 (1976), 293-306 (Russian original, mathnet.ru, zvmmf6092): section 1: form (1.2) of the rules, the six kinds of orbits, Sobolev's theorem, the lemma
  that invariant polynomials are polynomials in G2 and G3; section 2: as many unknowns as equations; its remark that some of the families triangulate the sphere regularly gave the start in tools/from_scratch.py.
- V. I. Lebedev, D. N. Laikov, Doklady Math. 59 (1999), 477-481: named by the entry, **not opened** (no free copy found). Its rules reached us through the table below.
- R. H. Hardin, N. J. A. Sloane, "McLaren's improved snub cube and other new spherical designs in three dimensions", Discrete Comput. Geom. 15 (1996), arXiv math/0207211: section 1 (definition), section 6 (orbits of [3,3]+, Molien's series (8), e_t). No coordinates were taken. Our designs t = 8 and t = 10 turned out to be those of its Table III (all 9 and 15 printed numbers agree to 5e-9, up to order and signs): tools/design_search.py finds them from random starts. The other five designs printed there (t = 11, 13, 14, 16, 21) differ from ours.
- R. S. Womersley, "Efficient spherical designs with good geometric properties", arXiv 1709.01624: section 1 read for definitions; nothing adapted.
- S. M. Rump, "Inversion of extremely ill-conditioned matrices in floating-point", Japan J. Indust. Appl. Math. 26 (2009), 249-277: section 3, Algorithm 3.1: replace an approximate inverse R of A by (R A)^-1 R, with R A computed in higher precision and inverted in doubles.
- W. Gautschi, C. Giordano, "Luigi Gatteschi's work on asymptotics of special functions and their zeros", Numer. Algorithms (2008), DOI 10.1007/s11075-008-9208-5: section 2.1.1, formula (3) for the zeros of ultraspherical polynomials, obtained by a method of Tricomi. With lambda = 1/2 (Legendre) the r-th zero is about
  cos((r - 1/4) pi/(n + 1/2)) (1 - 1/(8 (n + 1/2)(n + 3/2))).
- Wikipedia, "Lebedev quadrature", read for orientation.
- Double-double arithmetic: the papers named at the top of src/shared/dd.rs. The file is copied unchanged from the pack spf.legendre (sha256 5e4d09cb24f2b1413cad7e137ac49283cdad7803c09d1256157fece5e9a38b18). Its lines there:
  - error-free transformations: Ogita, Rump, Oishi, "Accurate sum and dot product", 2005, doi 10.1137/030601818 (Algorithms 1.1, 3.1, 3.2, 3.3, 3.5);
  - addition, multiplication, division: Joldes, Muller, Popescu, "Tight and rigorous error bounds for basic building blocks of double-word arithmetic", 2017, doi 10.1145/3121432 (Algorithms 4, 6, 7, 10, 15, 18), with bounds as proved
    there and in Muller, Rideau, "Formalization of double-word arithmetic, and comments on [that paper]", 2022, doi 10.1145/3484514;
  - square root: Lefevre, Louvet, Muller, Picot, Rideau, "Accurate calculation of Euclidean norms using double-word arithmetic", 2023, doi 10.1145/3568672 (Algorithm 8);
  - added by its author, with derivations: scaling near the ends of the range, division and square root without a fused multiply-add, an integer square root for builds without the feature `std`.
  - No library source was read for it. Joldes, Muller and Popescu note that the QD library also has the algorithms numbered 4, 6 and 10 in their paper.

## Adapted, permissively licensed
**scipy/integrate/_lebedev.py, SciPy 1.18.1** (BSD; by Robert Parrish, 2010, after C. van Wuellen and D. Laikov): `LICENSE-PARRISH-LEBEDEV.txt`, `LICENSE-SCIPY.txt`.
| Ours | Taken |
|---|---|
| `LEBEDEV` in src/tables.rs, via `scipy_seeds` in tools/make_tables.py | the kinds of the orbits, their order, and the 16-digit nodes and weights as starting values of Newton's method; all digits in the table are recomputed |
| `octahedral` and the sign tables `S...` in src/orbit.rs | the order of the points in an orbit (from the output of `get_lebedev_recurrence_points`) |
The source asks that papers using the code cite Lebedev and Laikov 1999.

## Our own derivations
| Where | What |
|---|---|
| check/certify.py | contraction argument, error bounds of the recurrences, bounds of second derivatives by Bernstein's inequality along circles and |Y| <= (2l+1)^(1/2) from the addition theorem |
| `left_inverse`, `approximate_inverse` | A <- (A J)^-1 A for an ill-conditioned J: Rump 2009, Algorithm 3.1, here with integers for the products and a rectangular J in `left_inverse`; nothing rests on it, because the result is checked afterwards |
| `DESIGN`, tools/design_search.py | found here from random starts |
| `small_design` | closed forms, SPEC.md "Proved" 3 |
| src/gauss.rs | Legendre's recurrence, differential equation and the weight formula (Abramowitz and Stegun 25.4.29, as cited in spf.legendre); starting value: Gautschi and Giordano, formula (3); the same cosine, without the factor, starts `gauss` in check/certify.py |

## Software only run
SciPy 1.18.1 `lebedev_rule` (also the starting values of check/pins.py; the integral of exp(x) in its documentation, 14.7680137457653, is a test), NumPy 2.5.1 (`leggauss`, linear algebra in tools/ and check/), mpmath (cosines and closed forms in check/pins.py).
