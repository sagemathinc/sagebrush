# test_nf_coordinates: deviations from Sage 10.10

Line 7 of `test_nf_coordinates.out` is Sagebrush's; every other line is Sage 10.10's. With `a` the generator of
`NumberField(2*x^3 - x/2 + 5)`, without an embedding, it prints
`sorted([a, -a, a+1, 0, a^2]), a < -a, -a < a, a > -a, -a > a, a <= a`.

- Sage 10.10: `[a, -a, a + 1, 0, a^2] False False True True True`. `a > -a` and `-a > a` are both True, and the list stays as given.
- Sagebrush: `[a, a + 1, 0, -a, a^2] False True False True True` in the order of the elements' values.

The rule for a field of degree above 2 without an embedding: its elements are ordered by their images under the first
embedding into the complex numbers, by real part and then by imaginary part (`test_nf_edges.deviations.md`).
