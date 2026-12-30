# Provenance

## Read
- K. Fukuda, A. Prodon, *Double description method revisited*: the authors' preprint (file dated September 1995) from Fukuda's McGill page,
  https://www.cs.mcgill.ca/~fukuda/download/paper/ddrev960315.ps.gz . Used: Lemma 3, Propositions 4, 5, 7, Lemma 8, section 3.1, the lexmin order;
  Proposition 9 (NC1), the test by counting common zeros before the adjacency scan; section 4, rules a) and b) for a cone with lines (cases 2 and 1 of SPEC.md). For `src/dd.rs`.
- K. Fukuda, *Lecture: Polyhedral Computation, Spring 2015*, ETH Zurich,
  https://people.inf.ethz.ch/fukudak/lect/pclect/notes2015/PolyComp2015.pdf . Used: section 9.1 (Lemma 9.1, orders, Bremner's result as quoted there);
  section 7 (cyclic polytopes, Gale's evenness condition, h-vectors) for `tests/classical.rs`.
- V. Kaibel, M. E. Pfetsch, *Computing the face lattice of a polytope from its vertex-facet incidences*, arXiv:math/0106043v2, section 2.
  Used: closures and minimal closed sets, for `src/faces.rs`.
- R. P. Brent, P. Zimmermann, *Modern Computer Arithmetic*, version 0.5.9, the authors' file on members.loria.fr , section 1.6.3
  (the first three paragraphs) and Exercise 1.31. Used: the recursive half gcd from the leading bits, for `Meter::half` and `Meter::gcd` in `src/meter.rs`. Our own code; the engine's
  `hgcd.rs` was not used as a model. That the result is right does not rest on the book: every step is unimodular or a division step.

## Named in the entry but not read
No free copy was found of B. Bueeler, A. Enge, K. Fukuda, *Exact volume computation for polytopes: a practical study*, nor was one looked for of J. Cohen, T. Hickey,
*Two algorithms for determining volumes of convex polyhedra*, of Motzkin, Raiffa, Thompson, Thrall, or of Avis and Fukuda 1992. The pulling triangulation and the
volume recursion are therefore derived in SPEC.md with their proof; the idea of a triangulation from an apex through the incidences is credited to Cohen and Hickey by
the manual of the program Vinci 1.0.5 (B. Bueeler, A. Enge; https://www.multiprecision.org/downloads/vinci.pdf), of which the mentions of that method were read, not its source.

## Derived here, no source
The canonical form and its uniqueness, choosing needed rows by inclusion, leaving rows out of the zero sets, the statement on deleting redundant rows together
(all proved in SPEC.md), the bound on the length of the numbers, the closure from the transposed table. In `check/check.py`: the enumeration of subsets, the volume by distance times facet area over all facets (known as Lasserre's method;
elementary: the divergence theorem for the field x) and the wall test for triangulations. Known values in the tests: Birkhoff volumes from entry.json; the face
numbers and volume of the permutohedron are standard facts, not looked up in a source, and the outputs agree with them.

## Code
No code was adapted from anywhere. Dependencies: the frozen crate `sagebrush-bigint` and the `num-traits`, `num-integer` crates it already uses (their traits are the interface of its integers).
Random numbers in tests come from std's hasher applied to a counter. There are no tables of constants.

## Fixed answers in the tests
`tests/fixed.txt` is printed by `check/fixed.py` with the second method of `check/check.py`. The floats in `tests/fixed.rs` were compared with Python's `Fraction(x)`.

## Black boxes
SciPy's `ConvexHull` (Qhull), called by `check/reference.py`; its source was not read. For MERGE.md: the docstrings of SciPy 1.18.1's `ConvexHull`, `HalfspaceIntersection` and `Delaunay`, and
search summaries of the public reference pages of MATLAB's `convhulln` and R's `grDevices::chull`.
Our own `lib/_sage_polyhedra.py` was read and is called by `check/reference.py`.
Not used: Sage, PARI, Magma, GAP, R.
