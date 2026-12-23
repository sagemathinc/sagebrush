# test_dirichlet_embedded: recorded deviations from Sage 10.10

Every line of test_dirichlet_embedded.out is Sage 10.10's output. The inputs below are not in that file. The first three are as on master.

- `DirichletGroup(5, QuadraticField(-4))` and `DirichletGroup(5, QuadraticField(-9))` are refused: the root of unity Sage takes in a field whose generator is a multiple of i is not known here. Modulo 7, where only -1 is needed, they work.
- Spaces with a character of order 4 over `NumberField(x^4 + 1, 'u', embedding=CC(0.7, 0.7))` have that field as base ring, and are not equal to those over `CyclotomicField(4)`. Sage takes Q(zeta_4), the smallest field that holds the values.
- Characters over a field with an embedding in `QQbar`, such as `NumberField(x^2 + 1, 'j', embedding=QQbar(-1).sqrt())`, are converted to other fields only if these are embedded in `QQbar` or `AA` too, when their order is above 2. Sage also converts them to cyclotomic fields and to fields embedded in `CC`, but like here has no coercion there.
- Equal characters over fields of different degree have equal hashes here, not in Sage.
