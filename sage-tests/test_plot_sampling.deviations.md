# test_plot_sampling: recorded deviations from Sage 10.10

Most lines of test_plot_sampling.out are Sage's output (SageMath 10.10, Nov 29 2026). The rows below are Sagebrush's own, because its picture is nearer to the function:

- **A sample where the function fails or isn't finite** ("raise at", "inf at", "nan at", "raises below", "1/z", "inf midpoint", "inf at 4 rec2", "raise at 0, span 80", "parametric y raises", "x raises", "x inf", "y inf"): only that sample is left out. Sage also leaves out the good samples beside it, so `plot(1/z, (-1, 1), plot_points=3)` is empty there, and a parametric curve can stop with ZeroDivisionError or carry an infinite point. Sage tries again a little inside a failed end point; Sagebrush begins at the next sample.
- **exclude=**: the curve is drawn up to a thousandth of the range on both sides of an excluded point, inside the range only. Sage leaves out the last sample before the point, and for an excluded end point adds a sample outside the range (8.008 for `(0, 8)`). A legend's label goes with the first piece, in Sage with the second.
- **detect_poles**: a straight line, however steep, has no pole and stays in one piece ("poles slope 10001", "poles show"); `1/x` is split at 0 also where its four samples don't show a slope. A piece of tan is one sample longer.
- **parametric poles**: `detect_poles` works for parametric and polar curves too, so (t, 1/t) isn't joined across 0. Sage ignores the option there and joins the two branches by a straight line.
- **The logarithmic grid** ends at the end of the range: 100.0, in Sage 100.00000000000004.
- **parametric (t,t^2) rec1**: the middle of a curve whose two samples have the same height is looked at, so the parabola isn't a flat line.
- **polar semilogx**: the angle's samples are evenly spaced; in Sage they are spaced logarithmically.
- **end retry kept**: no infinite sample is kept.

Not tested, a known difference: Sagebrush's samples are evenly spaced unless randomize=True is given, so that the same call gives the same picture. Sage moves each interior sample by (random() - 1/2)*delta by default. With randomize=True Sagebrush does too, with its own random(), whose stream differs from Sage's. The row "randomize structure" holds for both: every sample lies within delta/2 of its grid point, the ends don't move, and the samples stay in order.

Not tested: the colour and line style that a line's options() reports. A pole's dashed segment is compared through its line style alone. The fill of a plot() has the curve's colour; in Sage it is gray, as the fill of a parametric or polar curve is in both.
