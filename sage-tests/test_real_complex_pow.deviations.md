# test_real_complex_pow: deviations from Sage 10.10

Lines of `test_real_complex_pow.out` that are Sagebrush's; every other line is Sage's.

Each part of a value is here the exact value rounded once to the field's precision (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). Sage rounds inside the computation too, so its last digits, or a part that should be 0, can be off.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 46 | `RR(-2)^C30(-1) -> -0.50000000 + 8.7055157e-10*I Complex Field with 30 bits of precision` | `RR(-2)^C30(-1) -> -0.50000000 Complex Field with 30 bits of precision` |
| 47 | `RR(-2)^C30(2) -> 4.0000000 + 1.3928825e-8*I Complex Field with 30 bits of precision` | `RR(-2)^C30(2) -> 4.0000000 Complex Field with 30 bits of precision` |
| 119 | `F30(-2)^complex(3,0) -> -8.0000000 - 7.1588798e-8*I Complex Field with 30 bits of precision` | `F30(-2)^complex(3,0) -> -8.0000000 Complex Field with 30 bits of precision` |
| 120 | `F30(-2)^complex(-1,0) -> -0.50000000 + 8.7055157e-10*I Complex Field with 30 bits of precision` | `F30(-2)^complex(-1,0) -> -0.50000000 Complex Field with 30 bits of precision` |
| 122 | `F30(-2)^complex(0.5,0) -> -1.2311458e-9 + 1.4142136*I Complex Field with 30 bits of precision` | `F30(-2)^complex(0.5,0) -> 1.4142136*I Complex Field with 30 bits of precision` |
| 124 | `F30(-2)^CC(-1) -> -0.50000000 + 8.7055157e-10*I Complex Field with 30 bits of precision` | `F30(-2)^CC(-1) -> -0.50000000 Complex Field with 30 bits of precision` |
| 126 | `F30(-2)^CC(1) -> -2.0000000 - 3.4822063e-9*I Complex Field with 30 bits of precision` | `F30(-2)^CC(1) -> -2.0000000 Complex Field with 30 bits of precision` |
| 128 | `F30(-2)^C30(-1) -> -0.50000000 + 8.7055157e-10*I Complex Field with 30 bits of precision` | `F30(-2)^C30(-1) -> -0.50000000 Complex Field with 30 bits of precision` |
| 129 | `F30(-2)^C30(2) -> 4.0000000 + 1.3928825e-8*I Complex Field with 30 bits of precision` | `F30(-2)^C30(2) -> 4.0000000 Complex Field with 30 bits of precision` |
| 130 | `F30(-2)^C100(2) -> 4.0000000 + 1.3928825e-8*I Complex Field with 30 bits of precision` | `F30(-2)^C100(2) -> 4.0000000 Complex Field with 30 bits of precision` |
| 216 | `F100(-2)^C30(-1) -> -0.50000000 + 8.7055157e-10*I Complex Field with 30 bits of precision` | `F100(-2)^C30(-1) -> -0.50000000 Complex Field with 30 bits of precision` |
| 217 | `F100(-2)^C30(2) -> 4.0000000 + 1.3928825e-8*I Complex Field with 30 bits of precision` | `F100(-2)^C30(2) -> 4.0000000 Complex Field with 30 bits of precision` |
| 295 | `RDF(-2)^C30(-1) -> -0.50000000 + 8.7055157e-10*I Complex Field with 30 bits of precision` | `RDF(-2)^C30(-1) -> -0.50000000 Complex Field with 30 bits of precision` |
| 296 | `RDF(-2)^C30(2) -> 4.0000000 + 1.3928825e-8*I Complex Field with 30 bits of precision` | `RDF(-2)^C30(2) -> 4.0000000 Complex Field with 30 bits of precision` |
| 351 | `complex(-2,0)**F30(2) -> 4.0000000 + 1.3928825e-8*I Complex Field with 30 bits of precision` | `complex(-2,0)**F30(2) -> 4.0000000 Complex Field with 30 bits of precision` |
| 352 | `F30(2).__rpow__(complex(-2,0)) -> 4.0000000 + 1.3928825e-8*I Complex Field with 30 bits of precision` | `F30(2).__rpow__(complex(-2,0)) -> 4.0000000 Complex Field with 30 bits of precision` |
| 363 | `complex(-2,0)**F30(-2) -> 0.25000000 - 8.7055157e-10*I Complex Field with 30 bits of precision` | `complex(-2,0)**F30(-2) -> 0.25000000 Complex Field with 30 bits of precision` |
| 364 | `F30(-2).__rpow__(complex(-2,0)) -> 0.25000000 - 8.7055157e-10*I Complex Field with 30 bits of precision` | `F30(-2).__rpow__(complex(-2,0)) -> 0.25000000 Complex Field with 30 bits of precision` |
