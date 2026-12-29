# test_poly_constant_numbers_dev: recorded deviations from Sage 10.10

A constant polynomial converts as its number does, and only where the program asks for the number.

- **Lines 1 to 5, a constant over GF(9).** Sage gives 2 for the element 2 of the prime field, and for the constant polynomial 2. Sagebrush converts no element of an extension field into a number, constant or not: a TypeError.
- **Line 6, matrices of intervals.** Sagebrush has no matrices over `RIF`, whatever the entries are.
- **Lines 7 and 8, an interval and the element 2 of a field with an embedding in the complex numbers.** Sage's sum is a complex interval, 3 of `CIF`. Sagebrush has no complex intervals: a real element of such a field meets an interval in `RIF`, with the same number (as in test_nf_strings_places_rounding), and one that isn't real is refused. (Line 9 is Sage's answer.)
- **Line 10, `QQ['x'](2)` where a function wants an integer.** `random_prime`, `default_prec`, `fibonacci` and an exponent over `AA` take it in Sage (2, 2, 1 and 9). Sagebrush refuses it, 2 as well as 5/2: the library reads such an argument with `int()`, which would cut 5/2 to 2. `ZZ(c)` is the integer. (`randint` and `random_vector` refuse it in Sage too.)
- **Line 11, more digits.** `RealField(100)` of the number `CC(0.1)` is the value of the double, 0.10000000000000000555, here; Sage gives 0.1 with zeros, and 0.333333333333333 with zeros for `CC(1/3)`: the 15 printed digits. The constant follows the number.
- **Line 12, residues.** `QQ` and `RIF` refuse a residue here, constant or not; Sage gives 2.
- **Line 13, a ring in another variable.** Sage finds no map from these constants; Sagebrush gives the constant of the other ring, the same number.
