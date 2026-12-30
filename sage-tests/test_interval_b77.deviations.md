# test_interval_b77: deviations from Sage 10.10

## Lines of `test_interval_b77.out` that are Sagebrush's; every other line is Sage's

The relative diameter is rounded once here (`design/sage-deviations.md`, "Real intervals").

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 17 | `RIF(1/3).diameter() \| 1.66533453693774e-16 \| Real Field with 53 bits of precision` | `RIF(1/3).diameter() \| 1.66533453693773e-16 \| Real Field with 53 bits of precision` |
| 19 | `RIF(1/3).relative_diameter() \| 1.66533453693774e-16 \| Real Field with 53 bits of precision` | `RIF(1/3).relative_diameter() \| 1.66533453693773e-16 \| Real Field with 53 bits of precision` |
