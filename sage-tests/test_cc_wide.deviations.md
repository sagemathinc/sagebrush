# test_cc_wide: deviations from Sage 10.10

Lines of `test_cc_wide.out` that are Sagebrush's; every other line is Sage's.

Each part of a value is here the exact value rounded once to the field's precision (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). Sage rounds inside the computation too, so its last digits, or a part that should be 0, can be off.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 40 | `b^(1/2): 5.22338681052970e195 + 5.97769181502098e189*I` | `b^(1/2): 5.22338681052981e195 + 5.97769181502110e189*I` |
| 41 | `b^0.5: 5.22338681052970e195 + 5.97769181502098e189*I` | `b^0.5: 5.22338681052981e195 + 5.97769181502110e189*I` |
| 42 | `b^c: 2.17986743304566e391 - 1.64077748411865e391*I` | `b^c: 2.17986743304563e391 - 1.64077748411866e391*I` |
| 43 | `2^CC(1024,0): 1.79769313486227e308` | `2^CC(1024,0): 1.79769313486232e308` |
| 44 | `2^CC(1100,1): 1.04485606821025e331 + 8.67900161736332e330*I` | `2^CC(1100,1): 1.04485606821025e331 + 8.67900161736328e330*I` |
| 45 | `c^big: +infinity - +infinity*I` | `c^big: -infinity - +infinity*I` |
| 67 | `CC(1,1000).cosh(): 0.867796262049468 + 0.971749823032847*I` | `CC(1,1000).cosh(): 0.867796262049468 + 0.971749823032848*I` |
