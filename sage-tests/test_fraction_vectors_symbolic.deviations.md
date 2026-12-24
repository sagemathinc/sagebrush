# test_fraction_vectors_symbolic: where Sagebrush differs from Sage 10.10

A vector over the fractions of GF(5)[x] divided by `SR(0)` is a TypeError here, as it is for every other element of
SR in both: the two have no common ring. Sage inverts `SR(0)` first and raises a ZeroDivisionError.
