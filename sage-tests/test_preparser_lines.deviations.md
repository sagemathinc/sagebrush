# test_preparser_lines: deviations from Sage 10.10

Lines of `test_preparser_lines.out` that are Sagebrush's; every other line is Sage's.

Each part of a value is here the exact value rounded once to the field's precision (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). Sage rounds inside the computation too, so its last digits, or a part that should be 0, can be off.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 136 | `[7205759403792795/144115188075855872, 2026619832316723/4503599627370496, 3692951694443807/4503599627370496, 2202541692760883/70368744177664]` | `[3602879701896397/72057594037927936, 2026619832316723/4503599627370496, 3692951694443807/4503599627370496, 2202541692760883/70368744177664]` |
| 138 | `[(95415, 1), (182120, 801468), (803772, 1), (636889, 1), (942864, 1), (145697, 823452), (449340, 801468)]` | `[(95415, 1), (182120, 801468), (803772, 1), (633157, 1), (913008, 1), (291395, 646901), (449340, 801468)]` |
