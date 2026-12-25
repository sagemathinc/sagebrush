# test_quadrature_gamma: recorded deviations from Sage 10.10
The values in `test_quadrature_gamma.sage` are mpmath's (20 digits, the interval cut into short parts). `.n()` of the held integral in Sage 10.10 has only lines 10, 12, 19 and 20 right, because its integrand is 0 or NaN where a gamma value is past the doubles:
- Lines 1, 2: 0.0 and 0.0460300 for 0.000133458638 and 0.0580975.
- Line 3: no answer within 60 s.
- Lines 4, 5: 0.6196025 for 1.9883720, 44.1134723 for 79.2963069.
- Line 6: 0.7837456 for 0.7896409.
- Line 7: NaN for 8.1429644.
- Lines 8, 9: 12.4101706 for 30.9753815, 0.5362024 for 0.5389097.
- Line 11: 169.6243758 for 299 (the integrand is 1).
- Line 13 tests a function of sagebrush's own.
- Lines 14 to 16: 0.0 for 5.2983174, 5.2983174 and 0.3194583.
- Line 17: 0.0 for 4.6415881, which sagebrush refuses.
- Line 18: 0.0 for 0.5804225, which sagebrush refuses.
