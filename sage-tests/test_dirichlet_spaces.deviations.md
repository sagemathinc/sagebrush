# test_dirichlet_spaces: recorded deviations from Sage 10.10

Every line of test_dirichlet_spaces.out is Sage 10.10's output. The inputs below are not in that file.

- `NumberField(x^2 + 1, 'j', embedding=CC(0, 1))` is the field without an embedding here (`NumberField` ignores the argument), so its characters are not equal to those over `CyclotomicField(4)`. In Sage they are equal, as those over `QuadraticField(-1, 'i')` are in both. Without an embedding they are not equal in either. Spaces with one quadratic character are equal in both.
- Equal characters over `CyclotomicField(12)` and `CyclotomicField(4)` have equal hashes here, and a set holds one of them. In Sage their hashes differ.
