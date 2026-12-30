# test_realfield_edges: deviations from Sage 10.10

Lines of `test_realfield_edges.out` that are Sagebrush's; every other line is Sage's.

Each part of a value is here the exact value rounded once to the field's precision (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). Sage rounds inside the computation too, so its last digits, or a part that should be 0, can be off.

A base may be any number the field holds, also a negative or complex one; Sage's method raises TypeError.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 255 | `R3(-8).log(2): 2.5 + 4.0*I` | `R3(-8).log(2): 3.0 + 5.0*I` |
| 302 | `CC(2).log(-1): ERR TypeError unable to coerce to a ComplexNumber: <class 'sage.rings.complex_mpfr.ComplexNumb` | `CC(2).log(-1): -0.220635600152652*I` |
| 303 | `CC(2).log(I): ERR TypeError unable to convert 'I' to a real number` | `CC(2).log(I): -0.441271200305303*I` |
| 304 | `CC(2).log(CC(1,1)): ERR TypeError unable to convert '1.00000000000000+1.00000000000000*I' to a real number` | `CC(2).log(CC(1,1)): 0.325967972163460 - 0.738702122272951*I` |
