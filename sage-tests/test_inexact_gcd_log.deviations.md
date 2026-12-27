# test_inexact_gcd_log: deviations from Sage 10.10

Lines of `test_inexact_gcd_log.out` that are Sagebrush's; every other line is Sage's.

The logarithm of a real number to a complex base, and of a negative one to a negative base, is $\log x/\log b$ with the principal logarithms, each part rounded once (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). Sage's method raises an error there.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 297 | `TypeError` | `1.00000000000000` |
| 359 | `TypeError` | `1.0000000000000000000000000000` |
| 363 | `TypeError` | `+infinity - +infinity*I` |
| 368 | `TypeError` | `-infinity + +infinity*I` |
| 369 | `TypeError` | `0.32596797216345983669538642732 - 0.73870212227295079460152072584*I` |
| 459 | `TypeError` | `0.516647012315201 - 1.17081516300576*I` |
