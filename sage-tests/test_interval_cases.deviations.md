# test_interval_cases: deviations from Sage 10.10

## Lines of `test_interval_cases.out` that are Sagebrush's; every other line is Sage's

The relative diameter is rounded once here, so it is the smallest number of the real field that is not below the exact value; Sage's is an upper bound too, a few units in the last place larger (`design/sage-deviations.md`, "Real intervals"). The other lines: words of errors, and conversions that Sagebrush does not make.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 80 | `RIF(sqrt(2), pi).diameter().exact_rational() => 1707584445596727/2251799813685248` | `6830337782386907/9007199254740992` |
| 82 | `RIF(sqrt(2), pi).relative_diameter().exact_rational() => 1707584445596727/2251799813685248` | `6830337782386907/9007199254740992` |
| 104 | `SR(RIF(1)) in RIF(0, 2) => True` | `TypeError: cannot convert 1 to a symbolic expression` |
| 112 | `bool(RIF(3, 4) != pi) => TypeError: ` | `False`: it lies in the interval |
| 113 | `bool(RIF(pi) != pi) => TypeError: ` | `False`: it lies in the interval |
| 148 | `(RIF(QQbar(I))).endpoints() => TypeError: unable to convert I to real interval` | `TypeError: unable to convert I to a real interval` |
| 220 | `RIF(1/3).diameter() => 1.66533453693774e-16` | `1.66533453693773e-16` |
| 222 | `RIF(1/3).relative_diameter() => 1.66533453693774e-16` | `1.66533453693773e-16` |
| 223 | `RIF(-1/3).diameter() => 1.66533453693774e-16` | `1.66533453693773e-16` |
| 225 | `RIF(-1/3).relative_diameter() => 1.66533453693774e-16` | `1.66533453693773e-16` |
| 302 | `RIF(1/3).diameter().exact_rational() => 6755399441055745/40564819207303340847894502572032` | `3/18014398509481984` |
| 304 | `RIF(1/3).relative_diameter().exact_rational() => 6755399441055745/40564819207303340847894502572032` | `3/18014398509481984` |
| 305 | `RIF(-1/3).diameter().exact_rational() => 6755399441055745/40564819207303340847894502572032` | `3/18014398509481984` |
| 307 | `RIF(-1/3).relative_diameter().exact_rational() => 6755399441055745/40564819207303340847894502572032` | `3/18014398509481984` |
| 480 | `I in RIF(0, 2) => ValueError: unable to convert complex algebraic number I to real interval` | `False` |
| 481 | `None in RIF(0, 2) => True` | `False` |
| 483 | `GF(7)(1) in RIF(0, 2) => True` | `False` |
| 486 | `bool(RIF(3, 4) != log(8)/log(2)) => True` | `False`: 3 is in the interval |
