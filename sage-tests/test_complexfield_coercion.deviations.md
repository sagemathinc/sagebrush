# test_complexfield_coercion: deviations from Sage 10.10

Lines of `test_complexfield_coercion.out` that are Sagebrush's; every other line is Sage's.

Each part of a value is here the exact value rounded once to the field's precision (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). Sage rounds inside the computation too, so its last digits, or a part that should be 0, can be off.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 21 | `C20 zo / CC: 0.86486 + 1.1892*I` | `C20 zo / CC: 0.86487 + 1.1892*I` |
| 29 | `C20 zo / CDF: 0.86486 + 1.1892*I` | `C20 zo / CDF: 0.86487 + 1.1892*I` |
| 45 | `C20 zo / complex: 0.86486 + 1.1892*I` | `C20 zo / complex: 0.86487 + 1.1892*I` |
| 61 | `C20 zo / C53: 0.86486 + 1.1892*I` | `C20 zo / C53: 0.86487 + 1.1892*I` |
