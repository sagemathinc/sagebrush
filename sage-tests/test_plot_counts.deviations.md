# test_plot_counts: a range whose end is 1/100000 step past a number

The row `open ranges` ends with `[len(srange(0, b, 1)) for b in (3.00001, 3.000011, 3000001/1000000)]`: `[3, 4, 4]` in Sage 10.10,
`[4, 4, 4]` here, as 3 lies before each of the ends. See [the list of deviations](../design/sage-deviations.md), "Ranges".
