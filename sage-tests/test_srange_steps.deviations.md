# test_srange_steps: the last number before the end of a range

| Rows | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 130, 132, 133 | `[0.000000000000000]` | `[0.000000000000000, 1.00000000000000]` |
| 131 | `[0.0]` | `[0.0, 1.0]` |

The end is just as far past 1 as the tolerance is wide, for example in `srange(0, 1.00001)`; 1 lies before it. See
[the list of deviations](../design/sage-deviations.md), "Ranges".
