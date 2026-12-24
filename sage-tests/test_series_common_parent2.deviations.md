# test_series_common_parent2: recorded deviations from Sage 10.10

Series over two cyclotomic fields of which neither holds the other (`C3 C4`, `C3 C5`, ..., `C15 C24`): Sage raises a TypeError and calls the two series unequal. Sagebrush computes over the smallest cyclotomic field that holds both, as Sage itself does for the numbers: `CyclotomicField(3).gen() + CyclotomicField(4).gen()` is in the field of order 12, and there the values are the same complex numbers. Each coefficient was checked in QQbar against the sums and products of the two generators' images.
