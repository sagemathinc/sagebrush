# test_set_infinite_dev: recorded deviations from Sage 10.10
Every line is Sagebrush's output; Sage's value follows. The reasons are in `design/sage-deviations.md`, "Operations with infinite sets".
- Line 1, a finite intersection with an infinite set beside the set of the same elements: Sage prints False three times.
- Line 2, the union of `Set(ZZ) & W` and W: Sage prints [1, 2, 1, 2] and 4.
- Line 3, `Set(Primes())` on the left of an operation: Sage raises TypeError three times.
- Line 4, the elements of a space of vectors, and whether there are any: Sage raises TypeError twice.
- Line 5, `issubset` of an infinite set: Sage doesn't come to an end.
- Line 6, a finite intersection of five elements: Sage lists 17, 3, 8, with 17 at position 0. The same elements here, in another order.
- Line 7, `Set(Primes())` on the left: Sage raises TypeError twice. The number of elements of `Set(ZZ) & Set(GF(2)^2)` is refused with a TypeError in both.
