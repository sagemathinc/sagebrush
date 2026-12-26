# test_series_common_parent2: recorded deviations from Sage 10.10

Series over two cyclotomic fields of which neither holds the other (`C3 C4`, `C3 C5`, ..., `C15 C24`): Sage raises a TypeError and calls the two series unequal. Sagebrush computes over the smallest cyclotomic field that holds both, as Sage itself does for the numbers: `CyclotomicField(3).gen() + CyclotomicField(4).gen()` is in the field of order 12, and there the values are the same complex numbers. Each coefficient was checked in QQbar against the sums and products of the two generators' images.

Compositions over a residue ring (12 lines among the first 29, `5*y`, `5*y + y^2`, `5*y + 5*y^2`, `2*y + 5*y^2 + O(y^4)`): the argument is over ZZ and the outer series over GF(5), and Sagebrush takes the argument to GF(5) first (design/sage-deviations.md, "A series at a series over a ring that maps to its coefficients", with the proof). `1 + x + x^2 + O(x^3)` at `5*y + y^2` is its value at `y^2`, `1 + y^2 + O(y^6)`; Sage, which looks at the argument over ZZ, gives `1 + y^2 + O(y^3)`. `x^-1` there is `y^-2`, and at `5*y`, which is 0 in GF(5), a division by zero; Sage raises a ValueError for both.

Series over a fraction field beside other rings (design/sage-deviations.md, "Series over fraction fields beside other rings", with the reason):

- `LZZ PFa`, `LQQ PFa`, `LRR PFa`, `LFa PRR`, `LFa PQab`, `LQab PFa`, `x in QQ[a,x]` beside a series over `Frac(QQ['a'])`, and Laurent series over `QQ['a']` and `ZZ['a']` beside `1/(1 + x)`: Sage raises a TypeError and calls the operands unequal. Sagebrush answers in the smallest ring that holds both by the names of their variables. Sage finds this ring for most of these pairs when both series are power series.
- Power series over `GF(5)['a']` beside `1/(1 + x)` of `Frac(QQ['x'])`: Sage answers over GF(5), but refuses the same for the Laurent series and for `GF(5)[['x']]`. There is no ring map from QQ to GF(5); Sagebrush refuses all of them.
