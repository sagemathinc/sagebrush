# test_real_mp: deviations from Sage 10.10

Lines of `test_real_mp.out` that are Sagebrush's; every other line is Sage's.

Each part of a value is here the exact value rounded once to the field's precision (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). Sage rounds inside the computation too, so its last digits, or a part that should be 0, can be off.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 427 | `log10 -1/3 -> -0.47712125471966243729502790326 + 1.3643763538418413474857836254*I` | `log10 -1/3 -> -0.47712125471966243729502790325 + 1.3643763538418413474857836254*I` |
