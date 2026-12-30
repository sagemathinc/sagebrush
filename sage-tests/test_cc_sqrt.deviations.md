# test_cc_sqrt: deviations from Sage 10.10

Lines of `test_cc_sqrt.out` that are Sagebrush's; every other line is Sage's.

The line that counts: how many of the field's own values differ from the exact ones rounded once. All other lines print the exact ones, to several hundred bits, rounded once, and are Sage's output.

The square root of a complex zero is `0` for a complex zero, whose sign carries no side of the cut; next to an infinite part both parts are infinite, and a NaN part makes both parts NaN, as in C99's Annex G.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 51 | `values that differ from the exact one rounded once: 12 of 50` | `values that differ from the exact one rounded once: 0 of 50` |
| 63 | `-0x0.0p+0 0x0.0p+0 \| -0.000000000000000` | `0x0.0p+0 0x0.0p+0 \| 0.000000000000000` |
| 76 | `inf nan \| +infinity + NaN*I` | `inf inf \| +infinity + +infinity*I` |
| 81 | `nan 0x0.0p+0 \| NaN` | `nan nan \| NaN + NaN*I` |
| 82 | `nan 0x0.0p+0 \| NaN` | `nan nan \| NaN + NaN*I` |
| 85 | `-0x0.0p+0,0x0.0p+0 \| ['-0x0.0p+0,0x0.0p+0'] \| [-0.000000000000000]` | `0x0.0p+0,0x0.0p+0 \| ['0x0.0p+0,0x0.0p+0'] \| [0.000000000000000]` |
| 88 | `nan,0x0.0p+0 \| ['nan,0x0.0p+0', 'nan,-0x0.0p+0'] \| [NaN, NaN]` | `nan,nan \| ['nan,nan', 'nan,nan'] \| [NaN + NaN*I, NaN + NaN*I]` |
| 89 | `nan,0x0.0p+0 \| ['nan,0x0.0p+0', 'nan,-0x0.0p+0'] \| [NaN, NaN]` | `nan,nan \| ['nan,nan', 'nan,nan'] \| [NaN + NaN*I, NaN + NaN*I]` |
