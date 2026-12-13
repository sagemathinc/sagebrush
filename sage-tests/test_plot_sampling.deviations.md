# test_plot_sampling: recorded deviations from Sage 10.10

Every line of test_plot_sampling.out is Sage's output: the oracle run of this file (SageMath 10.10) on Nov 29 2026.

Not tested, a known difference: the samples of a plot with randomize=True (the default). Sage and Sagebrush both move each interior sample by (random() - 1/2)*delta. Sagebrush uses its own random(), which is Python's generator seeded by set_random_seed, and that stream differs from Sage's. So after `set_random_seed(107)`, `plot(f, (0, 1), plot_points=3, adaptive_recursion=0)` samples its middle x at 0.31979364098031554 in Sage and 0.3732409798346791 in Sagebrush. The Sagebrush value is pinned by a doctest of plot() in lib/sage_plot.py. The test compares only what holds in both: every sample lies within delta/2 of its grid point, the ends don't move, and the samples stay in order (the row "randomize structure").

Not tested: the colour and line style that a line's options() reports. A pole's dashed segment is compared through its line style alone.
