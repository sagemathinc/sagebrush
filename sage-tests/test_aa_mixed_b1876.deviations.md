# test_aa_mixed_b1876: deviations from Sage 10.10

Lines of `test_aa_mixed_b1876.out` that are Sagebrush's; every other line is Sage's.

Each part of a value is here the exact value rounded once to the field's precision (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). Sage rounds inside the computation too, so its last digits, or a part that should be 0, can be off.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 9 | `4 AA^RDF: 7.999999999999998` | `4 AA^RDF: 8.0` |
| 15 | `C1 AA(-2)^float(0.5): (8.659560562354934e-17+1.4142135623730951j)` | `C1 AA(-2)^float(0.5): 1.4142135623730951j` |
| 18 | `C2 QQbar.gen()^RDF(3): -1.8369701987210297e-16 - 1.0*I` | `C2 QQbar.gen()^RDF(3): -1.0*I` |
| 19 | `C2 QQbar(2)^RDF(3): 7.999999999999998` | `C2 QQbar(2)^RDF(3): 8.0` |
| 21 | `C2 QQbar(2)^float(3): 7.999999999999998` | `C2 QQbar(2)^float(3): 8.0` |
