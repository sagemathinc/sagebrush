# test_matrix_entries: recorded deviations from Sage 10.10

The rows named in `SKIP` are not run. They are, by reason:

1. **Refused here, answered by Sage: an element of a finite ring lifted into characteristic 0.** `matrix(QQ[['t']], [[GF(7)(3)]])` holds 3 in Sage; likewise over `QQ['x', 'y']`, Laurent series, a quotient ring, `RIF` and a number field. Into `ZZ` and `QQ` themselves it is taken, as in Sage. A generator of `GF(25)` put into a ring of series or polynomials over `QQ` or `GF(5)` is refused too.
2. **Refused here: a ring we don't have.** Polynomials and fractions over `RIF`, decimals beside elements of a number field, a tower beside a quotient ring, a fraction in x beside a polynomial in x and y, vectors over `Qp(5)`.
3. **Refused here: conversions that the ring itself doesn't make yet.** `None`, constant polynomials into `RR`, `RDF`, `AA`, `RIF` and `Qp(5)`; a string in a vector of series; series, intervals and matrices into `SR`; `I` into `QQ['z'].quotient(z^2 + 1)`; fractions and polynomials mod 5 into a number field.
4. **Answered here, refused by Sage.** A fraction `1/x` beside an element of a number field K: in `Frac(K['x'])`. `AA(2).sqrt()` in a tower over `QuadraticField(2, 's')`, which is embedded in the real numbers: `s`.
5. **Rounding.** `sqrt(2)` from `AA` or a number field into `RR` is `1.41421356237310` here, `1.41421356237309` in Sage; into `RDF` `1.4142135623730951`, in Sage `1.414213562373095`. Ours is the nearest.
6. **Printing.** `t` in a ring of series over `RR` has a leading `0.000000000000000 + ` in Sage; `SR(float(0.1))` is `0.1` there and `0.100000000000000` here. A matrix over `GF(5)` made by `change_ring` from one over `QQ` says `Ring of integers modulo 5` in Sage.
7. **An interval beside a symbolic entry** is an interval still, not an element of `SR`: our expressions hold no intervals.
