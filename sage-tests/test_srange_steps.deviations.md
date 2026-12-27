# test_srange_steps: the last number before the end of a range, and steps in the complex numbers

| Rows | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 130, 132, 133 | `[0.000000000000000]` | `[0.000000000000000, 1.00000000000000]` |
| 131 | `[0.0]` | `[0.0, 1.0]` |
| 190, 191 | `TypeError` | the 5 and the 3 numbers |

The end is just as far past 1 as the tolerance is wide, for example in `srange(0, 1.00001)`; 1 lies before it. See
[the list of deviations](../design/sage-deviations.md), "Ranges".

In 190 and 191 the end is the start and a whole number of steps, in decimals; their rounding gives the quotient a tiny
imaginary part. Sage refuses those where its own rounding leaves one, and counts 180 to 184, which are no different.
