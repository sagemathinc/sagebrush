# test_dirichlet_embedded: recorded deviations from Sage 10.10

99 of the 300 lines of test_dirichlet_embedded.out differ from Sage 10.10's output, all for one reason: fields with an embedding in `QQbar`. For Sage these have coercions only with fields embedded in `QQbar` or `AA`, so equal characters over `NumberField(x^2 + 1, 'j', embedding=QQbar(-1).sqrt())` and `CyclotomicField(4)` are unequal, and their product is a `TypeError`. Here only the chosen root counts, as for the elements of these fields (test_nf_embeddings.deviations.md), so the characters are equal and have a product. With the same roots given in `CC` or `RR` instead, Sage prints all 300 lines as they are here.

The inputs below are not in that file.

- `DirichletGroup(5, QuadraticField(-4))` and `DirichletGroup(5, QuadraticField(-9))` are refused: the root of unity Sage takes in a field whose generator is a multiple of i is not known here. Modulo 7, where only -1 is needed, they work.
- Spaces with a character of order 4 over `NumberField(x^4 + 1, 'u', embedding=CC(0.7, 0.7))` have that field as base ring, and are not equal to those over `CyclotomicField(4)`. Sage takes Q(zeta_4), the smallest field that holds the values.
- Equal characters over fields of different degree have equal hashes here, not in Sage.
