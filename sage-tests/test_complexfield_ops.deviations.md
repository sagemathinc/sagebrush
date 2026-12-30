# test_complexfield_ops: deviations from Sage 10.10

Lines of `test_complexfield_ops.out` that are Sagebrush's; every other line is Sage's.

The line that counts: how many of the field's own values differ from the exact ones rounded once. All other lines print the exact ones, to several hundred bits, rounded once, and are Sage's output.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 301 | `values that differ from the exact one rounded once: 3922 of 7800` | `values that differ from the exact one rounded once: 0 of 7800` |
