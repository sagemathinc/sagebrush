# test_rr_rational: deviations from Sage 10.10

Lines of `test_rr_rational.out` that are Sagebrush's; every other line is Sage's.

Each part of a value is here the exact value rounded once to the field's precision (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). Sage rounds inside the computation too, so its last digits, or a part that should be 0, can be off.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 243 | `R100 ^ 1/2 -> 1.5861685741823899444274166416e-31 + 1.8708286933869706927918743662*I Complex Field with 100 bits of precision` | `R100 ^ 1/2 -> 1.8708286933869706927918743662*I Complex Field with 100 bits of precision` |
| 255 | `RR ^ RDF.5 -> 1.14555218555469e-16 + 1.87082869338697*I Complex Field with 53 bits of precision` | `RR ^ RDF.5 -> 1.87082869338697*I Complex Field with 53 bits of precision` |
| 256 | `RR ^ 1/2 -> 1.14555218555469e-16 + 1.87082869338697*I Complex Field with 53 bits of precision` | `RR ^ 1/2 -> 1.87082869338697*I Complex Field with 53 bits of precision` |
| 321 | `-7/2 ^ R100 .5 -> 1.5861685741823899444274166416e-31 + 1.8708286933869706927918743662*I Complex Field with 100 bits of precision` | `-7/2 ^ R100 .5 -> 1.8708286933869706927918743662*I Complex Field with 100 bits of precision` |
| 326 | `-2 ^ R100 .5 -> 1.1990307384892887181210289151e-31 + 1.4142135623730950488016887242*I Complex Field with 100 bits of precision` | `-2 ^ R100 .5 -> 1.4142135623730950488016887242*I Complex Field with 100 bits of precision` |
| 428 | `R100(-3.5) ^ R100 .5 -> 1.5861685741823899444274166416e-31 + 1.8708286933869706927918743662*I Complex Field with 100 bits of precision` | `R100(-3.5) ^ R100 .5 -> 1.8708286933869706927918743662*I Complex Field with 100 bits of precision` |
| 430 | `R100(-3.5) ^ RR .5 -> 1.14555218555469e-16 + 1.87082869338697*I Complex Field with 53 bits of precision` | `R100(-3.5) ^ RR .5 -> 1.87082869338697*I Complex Field with 53 bits of precision` |
| 445 | `RR(-3.5) ^ float.5 -> 1.14555218555469e-16 + 1.87082869338697*I Complex Field with 53 bits of precision` | `RR(-3.5) ^ float.5 -> 1.87082869338697*I Complex Field with 53 bits of precision` |
| 447 | `RR(-3.5) ^ RDF.5 -> 1.14555218555469e-16 + 1.87082869338697*I Complex Field with 53 bits of precision` | `RR(-3.5) ^ RDF.5 -> 1.87082869338697*I Complex Field with 53 bits of precision` |
| 449 | `RR(-3.5) ^ R100 .5 -> 1.14555218555469e-16 + 1.87082869338697*I Complex Field with 53 bits of precision` | `RR(-3.5) ^ R100 .5 -> 1.87082869338697*I Complex Field with 53 bits of precision` |
| 451 | `RR(-3.5) ^ RR .5 -> 1.14555218555469e-16 + 1.87082869338697*I Complex Field with 53 bits of precision` | `RR(-3.5) ^ RR .5 -> 1.87082869338697*I Complex Field with 53 bits of precision` |
