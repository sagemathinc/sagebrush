# test_order_elements: deviations from Sage 10.10

`test_order_elements.out` is Sagebrush's output: where an element of an order answers differently from the same element
of its field, then the number of comparisons and of differences. What is left are the six lines on `parent()`, which must differ, and six on
`is_unit` and `gcd`: in an order 2 is no unit, and `gcd(2, 2)` is 2 (in a field 1), as in Sage.
Sage 10.10 has 223 such differences in 4599 (its orders lack some of the operations). Two of them are

- `N lt N2` and `N2 lt ON`, the elements `b` and 2 of `NumberField(x^3-2, 'b')` and of its maximal order: `<` answers False for one parent
  and True for the other.

Sagebrush orders both alike. The rule for a field of degree above 2 without an embedding: its elements are ordered by
their images under the first embedding into the complex numbers, by real part and then by imaginary part
(`test_nf_edges.deviations.md`).
