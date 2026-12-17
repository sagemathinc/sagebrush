# Sage scoreboard

Sagebrush's Sage mode (`sagebrush --sage`) against SageMath 10.10, one row at a time. Rows and the runner: see README.md. Regenerate with `python3 bench/sage-scoreboard/run.py`.

Scored 2026-12-17 at commit 429973bd05.

**Overall: 708 / 914 rows pass (77.5%).**

| area | rows | pass | wrong value | error | other | pass rate |
|---|---:|---:|---:|---:|---:|---:|
| rings | 104 | 86 | 1 | 17 | 0 | 82.7% |
| coercion | 144 | 108 | 3 | 33 | 0 | 75.0% |
| polynomials | 134 | 117 | 0 | 17 | 0 | 87.3% |
| linalg | 137 | 109 | 5 | 23 | 0 | 79.6% |
| numtheory | 114 | 86 | 2 | 26 | 0 | 75.4% |
| ellcurves | 112 | 58 | 2 | 52 | 0 | 51.8% |
| symbolic | 69 | 56 | 8 | 5 | 0 | 81.2% |
| calculus | 59 | 51 | 3 | 4 | 1 | 86.4% |
| plotting | 41 | 37 | 1 | 3 | 0 | 90.2% |

## Failures by kind, across areas

A missing global gives NameError and a missing method AttributeError.

| rows | kind | areas |
|---:|---|---|
| 96 | error AttributeError | ellcurves 22, linalg 20, polynomials 16, rings 15, coercion 15, numtheory 5, symbolic 1, calculus 1, plotting 1 |
| 32 | error NotImplementedError | ellcurves 25, coercion 4, linalg 2, numtheory 1 |
| 28 | error NameError | numtheory 18, coercion 3, symbolic 3, rings 1, linalg 1, calculus 1, plotting 1 |
| 25 | wrong | symbolic 8, linalg 5, coercion 3, calculus 3, numtheory 2, ellcurves 2, rings 1, plotting 1 |
| 19 | error TypeError | coercion 9, ellcurves 5, rings 1, polynomials 1, numtheory 1, symbolic 1, calculus 1 |
| 1 | error AttributeError for ValueError | coercion 1 |
| 1 | error ImportError | coercion 1 |
| 1 | error KeyError | plotting 1 |
| 1 | error NameError for ValueError | numtheory 1 |
| 1 | error ValueError | calculus 1 |
| 1 | no error | calculus 1 |

## Failure clusters, largest first

| rows | area | topic | kind | row ids |
|---:|---|---|---|---|
| 20 | ellcurves | number-field | error NotImplementedError | ecnf-repr, ecnf-invariants, ecnf-conductor, ecnf-conductor-norm, ecnf-local-data-kodaira, ecnf-tamagawa, ... |
| 9 | polynomials | misc | error AttributeError | poly-reverse, poly-truncate, poly-shift, poly-valuation, poly-padded-list, poly-number-of-terms, ... |
| 6 | ellcurves | maps | error AttributeError | ec-isogeny, ec-division-polynomial, ec-change-weierstrass, ec-division-polynomial-2, ec-isogeny-degree, ec-two-torsion-poly |
| 6 | rings | properties | error AttributeError | ring-properties, ring-zero-one, ring-cardinality, ring-category, ring-is-integral-domain, ring-gens |
| 5 | coercion | m4-aa-into-reals | error AttributeError | aa-into-rr, aa-into-realfield-100, aa-into-realfield-20, aa-into-realfield-53-rndd, aa-into-rdf |
| 5 | ellcurves | rational | error AttributeError | ec-integral-points, ec-isogeny-class, ec-isogeny-class-37, ec-reduction-good, ec-points-search |
| 5 | linalg | properties | error AttributeError | mat-is-symmetric, mat-is-zero, mat-is-diagonal-triangular, mat-is-one-is-scalar, mat-is-skew-symmetric |
| 5 | numtheory | arithmetic-functions | error NameError | carmichael-lambda, squarefree, lucas, falling-factorial, multinomial |
| 4 | coercion | coercion-maps | error AttributeError | has-coerce-map, has-coerce-map-poly, has-coerce-map-algebraic, convert-map-from |
| 4 | ellcurves | construct | error TypeError | ec-from-j, ec-from-coeffs-qq, ec-from-j-zero, ec-from-j-rational |
| 4 | ellcurves | finite-field | error AttributeError | ec-ff-abelian-group, ec-ff-is-supersingular, ec-ff-gens-orders, ec-ff-is-ordinary |
| 4 | ellcurves | invariants | error AttributeError | ec-short-weierstrass-model, ec-isomorphic, ec-local-data, ec-local-data-all |
| 4 | linalg | arithmetic | error AttributeError | mat-hadamard-elementwise, mat-kronecker, mat-apply-map, vec-pairwise-product |
| 4 | linalg | eigen | wrong | mat-eigenvalues-complex, mat-eigenvectors-right, mat-eigenspaces-right, mat-eigenvectors-left |
| 4 | numtheory | modular | error NameError | crt-list, quadratic-residues, solve-mod, crt-two |
| 3 | coercion | arith-parent | error TypeError | zmod-plus-zmod-other, qqbar-plus-rr, qqbar-plus-sr |
| 3 | coercion | poly-parent | error TypeError | poly-tower, poly-zz-plus-gf, poly-gf-plus-poly-zz |
| 3 | coercion | structure | error AttributeError | ring-hom, ring-hom-nf, ring-hom-gf |
| 3 | coercion | structure | error NameError | cartesian-product, sequences, sequences-mixed |
| 3 | coercion | structure | error NotImplementedError | free-module, free-module-span, hom-ring |
| 3 | linalg | kernel | error AttributeError | mat-right-kernel-matrix, mat-image-column-space, mat-image-dimension |
| 3 | numtheory | diophantine | error NameError | two-squares, rational-reconstruction, three-squares |
| 3 | polynomials | roots | error AttributeError | poly-roots-rdf, poly-real-roots, poly-complex-roots |
| 3 | symbolic | solve | wrong | solve-quadratic, solve-trig, roots-ring |
| 2 | coercion | conversion | error TypeError | conv-sr-to-poly, conv-qqbar-to-nf |
| 2 | coercion | m3-rounding-modes | error AttributeError | realfield-rndd-into-rr, realfield-rndd-into-rdf |
| 2 | coercion | parents | wrong | parent-of-i, element-in-gf |
| 2 | ellcurves | construct | error NotImplementedError | ec-over-rr, ec-over-nf |
| 2 | ellcurves | real | error AttributeError | ec-rr-period, ec-rr-real-period |
| 2 | ellcurves | real | error NotImplementedError | ec-rr-points, ec-rr-add |
| 2 | linalg | decomposition | error AttributeError | mat-lu-qq, mat-cholesky-qq |
| 2 | linalg | det | error AttributeError | mat-adjugate, mat-minors |
| 2 | numtheory | diophantine | error AttributeError | pell, xgcd-poly |
| 2 | numtheory | factor | error NameError | trial-division, radical |
| 2 | numtheory | primes | error NameError | is-prime-big, next-probable-prime |
| 2 | rings | algebraic | error AttributeError | aa-sign, qqbar-radical-expr |
| 2 | rings | number-fields | error AttributeError | nf-units, nf-embeddings |
| 2 | symbolic | equations | wrong | equation-ops, equation-solve-for |
| 2 | symbolic | functions | error NameError | piecewise, product-symbolic |
| 1 | calculus | integrate | no error | integrate-assume-needed |
| 1 | calculus | integrate | wrong | integrate-numerical |
| 1 | calculus | limit | error ValueError | limit-oscillating |
| 1 | calculus | ode | wrong | desolve-ivp |
| 1 | calculus | optimize | error NameError | minimize-scalar |
| 1 | calculus | series | error TypeError | taylor-multivar |
| 1 | calculus | vectors | error AttributeError | curl-divergence |
| 1 | calculus | vectors | wrong | arc-length |
| 1 | coercion | arith-parent | error NotImplementedError | nf-plus-rr |
| 1 | coercion | coercion-maps | error ImportError | coerce-model-common-parent |
| 1 | coercion | parents | error AttributeError | base-ring |
| 1 | coercion | structure | error AttributeError for ValueError | ring-hom-bad |
| 1 | coercion | structure | error TypeError | vector-space-quotient-dim |
| 1 | coercion | structure | wrong | vector-space-subspace |
| 1 | ellcurves | finite-field | error NotImplementedError | ec-ff-extension |
| 1 | ellcurves | invariants | error TypeError | ec-has-cm |
| 1 | ellcurves | points | error AttributeError | ec-division-points |
| 1 | ellcurves | points | wrong | ec-point-height |
| 1 | ellcurves | rational | wrong | ec-torsion-points |
| 1 | linalg | charpoly | error AttributeError | mat-minpoly |
| 1 | linalg | charpoly | error NameError | mat-charpoly-companion |
| 1 | linalg | det | error NotImplementedError | mat-det-symbolic-free-poly |
| 1 | linalg | eigen | error AttributeError | mat-jordan-form |
| 1 | linalg | eigen | error NotImplementedError | mat-eigenvalues-qqbar |
| 1 | linalg | inverse | error AttributeError | mat-is-invertible |
| 1 | linalg | kernel | wrong | mat-kernel-gf |
| 1 | linalg | norms | error AttributeError | mat-norm-frobenius |
| 1 | numtheory | diophantine | error NameError for ValueError | sum-of-squares-fail |
| 1 | numtheory | diophantine | wrong | convergents |
| 1 | numtheory | factor | error NotImplementedError | factor-gaussian |
| 1 | numtheory | integers | error AttributeError | integer-divides |
| 1 | numtheory | integers | error TypeError | integer-is-square |
| 1 | numtheory | number-fields-nt | error NameError | hilbert-symbol |
| 1 | numtheory | p-adics | wrong | padic-expansion |
| 1 | numtheory | primes | error AttributeError | is-prime-power |
| 1 | numtheory | quadratic-forms | error NameError | qf-is-positive-definite |
| 1 | numtheory | rationals | error AttributeError | rational-height |
| 1 | plotting | arrays | error AttributeError | graphics-array-shape |
| 1 | plotting | curves | wrong | contour-plot |
| 1 | plotting | objects | error NameError | complex-plot |
| 1 | plotting | plot2d | error KeyError | plot-options |
| 1 | polynomials | change-ring | error AttributeError | poly-variable-name-change |
| 1 | polynomials | construct | error AttributeError | poly-random-free-lagrange |
| 1 | polynomials | gcd | error AttributeError | poly-xgcd |
| 1 | polynomials | gf-poly | error AttributeError | poly-gf-irreducible-count |
| 1 | polynomials | misc | error TypeError | poly-sorting |
| 1 | rings | finite-fields | error AttributeError | gf-ext-frobenius |
| 1 | rings | fraction-fields | error NameError | frac-zz |
| 1 | rings | ideals | error AttributeError | ideal-zz |
| 1 | rings | integers | error AttributeError | zz-is-field |
| 1 | rings | number-fields | wrong | nf-factor-ideal |
| 1 | rings | quotient-rings | error TypeError | quo-zz |
| 1 | rings | rationals | error AttributeError | qq-height |
| 1 | rings | reals | error AttributeError | rr-elt-ops |
| 1 | symbolic | build | error NameError | sr-constants |
| 1 | symbolic | build | wrong | sr-infinity |
| 1 | symbolic | compare | wrong | assume-positive |
| 1 | symbolic | inspect | error TypeError | coefficient |
| 1 | symbolic | simplify | wrong | simplify-trig |
| 1 | symbolic | substitute | error AttributeError | substitute-function |
