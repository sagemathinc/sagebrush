# test_ff_prefix_subfields: deviations from Sage 10.10

Lines of `test_ff_prefix_subfields.out` that are Sagebrush's; every other line is Sage's.

A nonzero complex number divided by 0 has a known size and no direction (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). A `range` gives rows of a matrix over `QQ`, as the list of its numbers does.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 271 | `TypeError` | `[1 2]` |
| 290 | `[NaN + NaN*I]` | `[+infinity + NaN*I]` |
