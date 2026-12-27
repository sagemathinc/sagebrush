# test_rr_coercion_special: deviations from Sage 10.10

Lines of `test_rr_coercion_special.out` that are Sagebrush's; every other line is Sage's.

Each part of a value is here the exact value rounded once to the field's precision (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). Sage rounds inside the computation too, so its last digits, or a part that should be 0, can be off.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 1925 | `('pow', 30, '-2', 'float', '0.5') -> -1.2311458e-9 + 1.4142136*I Complex Field with 30 bits of precision` | `('pow', 30, '-2', 'float', '0.5') -> 1.4142136*I Complex Field with 30 bits of precision` |
| 1927 | `('pow', 30, '-2', 'RDF', '0.5') -> -1.2311458e-9 + 1.4142136*I Complex Field with 30 bits of precision` | `('pow', 30, '-2', 'RDF', '0.5') -> 1.4142136*I Complex Field with 30 bits of precision` |
| 2093 | `('pow', 52, '-2', 'float', '0.5') -> 8.65956056235493e-17 + 1.41421356237309*I Complex Field with 52 bits of precision` | `('pow', 52, '-2', 'float', '0.5') -> 1.41421356237309*I Complex Field with 52 bits of precision` |
| 2095 | `('pow', 52, '-2', 'RDF', '0.5') -> 8.65956056235493e-17 + 1.41421356237309*I Complex Field with 52 bits of precision` | `('pow', 52, '-2', 'RDF', '0.5') -> 1.41421356237309*I Complex Field with 52 bits of precision` |
