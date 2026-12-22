# test_nf_cyclo_better: recorded deviations from Sage 10.10

Every line of test_nf_cyclo_better.out is Sagebrush's; Sage 10.10 (Dec 22 2026) gives a TypeError for D1-D6 and D9-D11, `(3, 2)` for D7 and `(False, False)` for D8. The rows where Sage and Sagebrush agree are in test_nf_cyclo_b1356 and test_nf_vector_b1356.

- D1-D6, a vector or matrix over ZZ or QQ with a scalar of `CyclotomicField(5, 'z')`: Sage has these products for the default generator name only (`CyclotomicField(5).gen()` gives `(zeta5, 2*zeta5)`) and refuses the same field under another name. The name of the generator has no part in the product: QQ is in Q(zeta_5), so a vector over QQ is one over Q(zeta_5), and the coordinates are the products of its entries with z.
- D7, D8, hashes: Sage has `z9^3 == z3` and gives the two different hashes, so a set holds both. Python requires equal hashes of equal objects. Here an element is hashed by its coordinates in the smallest cyclotomic field that holds it (`_cyclo_lowest`), which do not depend on the field it was made in.
- D9, D10, conversion of an element that lies in the target field: `z12^4` is e^(2 pi i/3) = `z9^3`, in Q(zeta_9), and `z18^3` is e^(2 pi i/6) = `z12^2`, in Q(zeta_12). Sage converts only when one field contains the other (`CyclotomicField(3)(z9^3)`, which agrees). An element outside the target field is refused by both.
- D11, a rational element of Q(zeta_7) in Q(zeta_5): the rational number, as `CyclotomicField(5)(3)`. Sage's error is an internal one ("unsupported operand parent(s) for %: 'The Infinity Ring' and 'The Infinity Ring'").
