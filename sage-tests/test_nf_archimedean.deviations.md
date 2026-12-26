# test_nf_archimedean: deviations from Sage 10.10

Lines 12, 14, 23 and 27 of the 28 differ, in the last digit. Values of elements of embedded fields are the nearest numbers
of the real field here.

| Value | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| $\sqrt2 = 1.41421356237309504880...$ | 1.41421356237309 | 1.41421356237310 |
| $\sqrt{1/2} = 0.70710678118654752440...$, the imaginary part of `zeta8` | 0.707106781186547 | 0.707106781186548 |
