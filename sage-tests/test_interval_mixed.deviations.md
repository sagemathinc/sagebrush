# test_interval_mixed: deviations from Sage 10.10

Lines of `test_interval_mixed.out` that are Sagebrush's; every other line is Sage's.

An interval differs from a number, symbolic or not, when the number lies outside it (`design/sage-deviations.md`, "Real intervals").

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 136 | `bool(RIF(1,2)!=SR(1)) => True` | `False`, as for `RIF(1,2) != 1` |
