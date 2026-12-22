# test_padic_qq_moduli: recorded deviations from Sage 10.10

Every line of test_padic_qq_moduli.out is Sage 10.10's output for this exact file. The inputs below are not in it, because Sagebrush answers them differently on purpose.

| # | Input | Sage 10.10 | Sagebrush |
| --- | --- | --- | --- |
| M1 | `Qq(25, 4, modulus=y^3 + y + 1, names='w')` | the extension of degree 3 | ValueError |
| M2 | `Qq(25, 4, modulus=y^2 + 1/5, names='w')` | ZeroDivisionError | ValueError |
| M3 | `Qq(1000003^2, 3, names='c')`, `Qq(3^40, 3, names='c')` | an extension by a modulus of Sage's choice | NotImplementedError at once, asking for `modulus=` |

M1: `Qq(25)` is the unramified extension with residue field of 25 elements. The given modulus defines one with 125, so the arguments contradict each other, and Sage's result does not have the residue field that was asked for. Pinned as a doctest of `_modulus_list`.

M2: a modulus that is not 5-integral is a bad value, not a division by zero. Sage itself raises ValueError for the same modulus in `Zq` and in `Qp(5, 4).extension`.

M3: for q past the range of the Conway search the default modulus is not determined by a definition, so Sagebrush does not guess one. With `modulus=` given, such q work, and the test pins cases for p = 100000000003 and q = 3^40.
