# test_complex_mixed: deviations from Sage 10.10

## Lines of `test_complex_mixed.out` that are Sagebrush's; every other line is Sage's

Each part of a value is the exact value rounded once (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"), so last digits differ from Sage's, which rounds inside the computation too. `z.log(b)` takes negative and complex bases, where Sage has a `TypeError`; a base `-CC(2)` has the imaginary part -0 and lies below the cut. The other lines: words of errors, exact values that Sage gives as symbolic numbers, and what Sagebrush doesn't have yet (`log_gamma` in `ComplexField(p)`, `arcsec` of a number of RR between -1 and 1).

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 1 | `srange(ComplexField(3)(0),ComplexField(3)(2,3),ComplexField(3)(1,1)) => TypeError: unable to convert 2.5 + 0.50*I to float; use abs() or real_part() as desired` | `TypeError: a range in the complex numbers needs a real number of steps` |
| 2 | `srange(CC(0),CC(2,2+2^-51),CC(1,1)) => TypeError: unable to convert 1.99999000000000 + 2.22044604925031e-16*I to float; use abs() or real_part() as desired` | `[0.000000000000000, 1.00000000000000 + 1.00000000000000*I]` |
| 3 | `srange(CDF(0),CDF(2,3),CDF(1,1)) => TypeError: unable to convert 2.4999899999999995 + 0.4999999999999999*I to float; use abs() or real_part() as desired` | `TypeError: a range in the complex numbers needs a real number of steps` |
| 7 | `srange(CDF(0),CDF(3,1/2),CDF(1,1/6)) => TypeError: unable to convert 2.999989999999999 + 5.475586227943994e-17*I to float; use abs() or real_part() as desired` | `TypeError: a range in the complex numbers needs a real number of steps` |
| 13 | `srange(CC(0),CC(1,1),CC(1)) => TypeError: unable to convert 0.999990000000000 + 1.00000000000000*I to float; use abs() or real_part() as desired` | `TypeError: a range in the complex numbers needs a real number of steps` |
| 14 | `srange(CC(0),CC(3,3),CC(0,1)) => TypeError: unable to convert 2.99999000000000 - 3.00000000000000*I to float; use abs() or real_part() as desired` | `TypeError: a range in the complex numbers needs a real number of steps` |
| 16 | `srange(CC(0),CC(0.7,2.1),CC(0.1,0.3)) => TypeError: unable to convert 6.99999000000000 + 4.44089209850063e-16*I to float; use abs() or real_part() as desired` | `[0.000000000000000, 0.100000000000000 + 0.300000000000000*I, 0.200000000000000 + 0.600000000000000*I, 0.300000000000000 + 0.900000000000000*I, 0.400000000000000 + 1.20000000000000*I, 0.500000000000000 + 1.50000000000000*I, 0.600000000000000 + 1.80000000000000*I]` |
| 17 | `srange(CDF(0),CDF(0.7,2.1),CDF(0.1,0.3)) => TypeError: unable to convert 6.999989999999999 + 3.5108334685767007e-16*I to float; use abs() or real_part() as desired` | `TypeError: a range in the complex numbers needs a real number of steps` |
| 32 | `CC(2^1200)^I => -0.734791877751236 + 0.678292633301301*I` | `CC(2^1200)^I => -0.734791877751261 + 0.678292633301274*I` |
| 42 | `(CC(2,3)^1200).n() => -7.20907499941046e667 - 2.20809452955769e668*I` | `-7.20907499941043e667 - 2.20809452955768e668*I` |
| 46 | `log(CC(125),5).real().exact_rational() => 6755399441055745/2251799813685248` | `3` |
| 55 | `log(CC(1,2),-2) => (0.804718956217050 + 1.10714871779409*I)/(I*pi + log(2))` | `(0.804718956217050 + 1.10714871779409*I)/log(-2)` |
| 62 | `log(CC(1,2),0) => -0.000000000000000` | `0` |
| 68 | `log(ComplexField(100)(1,2),-2) => (0.80471895621705018730037966661 + 1.1071487177940905030170654602*I)/(I*pi + log(2))` | `(0.80471895621705018730037966661 + 1.1071487177940905030170654602*I)/log(-2)` |
| 72 | `log(RR(125),5).exact_rational() => 6755399441055745/2251799813685248` | `3` |
| 74 | `log(CDF(125),5) => 3.0000000000000004` | `3.0` |
| 75 | `log(CDF(1,2),3) => 0.7324867603589634 + 1.0077701926457874*I` | `0.7324867603589635 + 1.0077701926457876*I` |
| 79 | `CC(-1).log(-CC(1)) => TypeError: unable to coerce to a ComplexNumber: <class 'sage.rings.complex_mpfr.ComplexNumber'>` | `-1.00000000000000` |
| 80 | `(-CC(2)).log(-2) => TypeError: unable to coerce to a ComplexNumber: <class 'sage.rings.complex_mpfr.ComplexNumber'>` | `-0.907159352909184 - 0.420787248415860*I` |
| 81 | `CC(1,2).log(-CC(2)) => TypeError: unable to coerce to a ComplexNumber: <class 'sage.rings.complex_mpfr.ComplexNumber'>` | `-0.282164773151275 + 0.318405593429556*I` |
| 82 | `CC(1,2).log(CC(-2)) => TypeError: unable to coerce to a ComplexNumber: <class 'sage.rings.complex_mpfr.ComplexNumber'>` | `0.389949426565120 - 0.170113273604011*I` |
| 83 | `CC(1,2).log(-2) => TypeError: unable to coerce to a ComplexNumber: <class 'sage.rings.complex_mpfr.ComplexNumber'>` | `0.389949426565120 - 0.170113273604011*I` |
| 84 | `RR(3).log(-CC(2)) => 0.0735744720908153 - 0.333466004760388*I` | `0.0735744720908152 - 0.333466004760388*I` |
| 85 | `ComplexField(100)(1,2).log(-ComplexField(100)(2)) => TypeError: unable to coerce to a ComplexNumber: <class 'sage.rings.complex_mpfr.ComplexNumber'>` | `-0.28216477315127534784644360757 + 0.31840559342955650309736614210*I` |
| 92 | `ComplexField(100)(1,2).arccot() => AttributeError: 'sage.rings.complex_mpfr.ComplexNumber' object has no attribute 'arccot'` | `AttributeError: 'ComplexNumberMP' object has no attribute 'arccot'` |
| 100 | `arccot(ComplexField(100)(0)) => 1/2*pi` | `1.5707963267948966192313216916` |
| 101 | `arcsec(ComplexField(100)(0)) => NaN` | `+infinity*I` |
| 106 | `exp(ComplexField(100)(1,2)) => -1.1312043837568136384312552555 + 2.4717266720048189276169308935*I` | `-1.1312043837568136384312552555 + 2.4717266720048189276169308936*I` |
| 108 | `ComplexField(100)(0)^SR(0) => 1` | `1.0000000000000000000000000000` |
| 112 | `ComplexField(100)(0)^SR(1) => 0.000000000000000` | `0.00000000000000000000000000000` |
| 113 | `ComplexField(100)(0)^SR(2) => 0.000000000000000` | `0.00000000000000000000000000000` |
| 114 | `ComplexField(100)(0)^SR(-1) => Infinity` | `+infinity + NaN*I` |
| 117 | `ComplexField(100)(1,2)^pi => e^((0.80471895621705018730037966661 + 1.1071487177940905030170654602*I)*pi)` | `-11.826467250438051840544162190 - 4.1385042809186670679760475681*I` |
| 140 | `log_gamma(ComplexField(100)(1,2)) => -1.8760787864309293412299955784 + 0.12964631630978831138370745638*I` | `NotImplementedError: log_gamma of a complex number of ComplexField(100) in a symbolic expression is not available in sagebrush yet` |
| 141 | `log_gamma(CC(1,2)) => -1.87607878643093 + 0.129646316309788*I` | `-1.87607878643092 + 0.129646316309790*I` |
| 144 | `RR(2)^CC(1100,1) => 1.04485606821025e331 + 8.67900161736332e330*I` | `1.04485606821025e331 + 8.67900161736328e330*I` |
| 151 | `CC(I,I) => TypeError: unable to coerce to a ComplexNumber: <class 'sage.rings.number_field.number_field_element_quadratic.NumberFieldElement_gaussian'>` | `-1.00000000000000 + 1.00000000000000*I` |
| 152 | `CC(1,I) => TypeError: unable to coerce to a ComplexNumber: <class 'sage.rings.integer.Integer'>` | `0.000000000000000` |
| 163 | `I^CC(1,2) => 2.64608933401720e-18 + 0.0432139182637723*I` | `0.0432139182637723*I` |
| 182 | `I*complex(1,2) => (-2+1j)` | `-2.00000000000000 + 1.00000000000000*I` |
| 187 | `CC(1,2).N() => AttributeError: 'sage.rings.complex_mpfr.ComplexNumber' object has no attribute 'N'` | `AttributeError: 'ComplexNumber' object has no attribute 'N'` |
| 193 | `arcsec(RealField(100)(0)) => NaN` | `+infinity*I` |
| 198 | `arcsec(RealField(100)(1)) => 0` | `0.00000000000000000000000000000` |
| 200 | `arcsec(RR(1/2)) => 1.31695789692482*I` | `NotImplementedError: arcsec(0.500000000000000): the value in CC, past the double range, is not available in sagebrush yet` |
| 204 | `vector([I,CC(1,2)]) => (1.00000000000000*I, 1.00000000000000 + 2.00000000000000*I)` | `(I, 1.00000000000000 + 2.00000000000000*I)` |
| 205 | `matrix([[I,CC(1)]]) => [1.00000000000000*I   1.00000000000000]` | `[               I 1.00000000000000]` |
