# test_element_order_deviations: recorded deviations from Sage 10.10
Every line is Sagebrush's output. In each comparison the six numbers are `==`, `!=`, `<`, `<=`, `>`, `>=`, first one way round, then the other; the three words after them say whether the left one comes first in `sorted()`, `min()` and `max()`.
- Comparisons with a NaN in either part of a complex number, also as a coefficient of a polynomial: only `!=` is true, as IEEE 754 (clause 5.11) says. Sage 10.10 gives both `CC(0) < a` and `a < CC(0)` for `a = CC(RR("NaN"))`, and calls some of them equal.
- A rational number of AA or QQbar beside a float is compared exactly with the float's own value, however small the difference: `AA(1) + 2^-80 > RR(1)` and `AA(2^-2000) > RDF(0)`. Sage 10.10 does the same for `AA(1/3)` and `RR(1/3)`, but calls these equal.
- `r` beside `r + 2^-n` for an exact algebraic `r`: the smaller number always comes first. Sage 10.10 can call both the larger one, or neither.
- Elements of a number field of degree above two without a chosen embedding: one order, by the images under one root. Sage 10.10 answers `>` both ways round.
- The factors `x - sqrt(7)`, `x + sqrt(7)` over RDF and CDF: each root is rounded correctly, so the last digit of one differs.
- Comparisons with an object of the user's own class, are the reflected method's answer, as Python's data model says.
- Two real numbers of different number fields, or one of them in AA, are compared by their exact values: `QuadraticField(3).gen() < QuadraticField(5).gen()` is true. Sage 10.10 raises a TypeError where neither field holds the other.
- `I`, `2*I + 1` and `SR(I)` are the same objects in Sagebrush, and compare as numbers: `SR(I) == I` is true. In Sage 10.10 `SR(I) == I` is a relation.
