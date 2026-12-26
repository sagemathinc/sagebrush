# Curves, graphics arrays and matrix_plot: differences from Sage 10.10

**Curves** (`plot`, `parametric_plot`, `polar_plot`)
- The samples are evenly spaced unless `randomize=True` is given, so the same call gives the same picture. Sage moves them at random by default.
- Where a function fails or isn't finite, only that sample is left out. Sage leaves out its neighbours too: `plot(1/x, (x, -1, 1), plot_points=3, adaptive_recursion=0, randomize=False)` is empty there.
- With `exclude=`, the curve is drawn up to a thousandth of the range on both sides of an excluded point, and never outside the range.
- `detect_poles`: a steep straight line has no pole; the curve is split at a pole of even order too. Finding poles and very thin peaks is a matter of sampling, in both programs.
- Refinement also looks beside the middle of an interval, so a curve isn't taken for flat because its middle lies on the chord. It measures distances in the plane, for circles too.
- The fill of a `plot()` has the curve's colour at half opacity; in Sage it is gray, as the fill of parametric and polar curves is in both.

**Graphics arrays**
- The panels are equal cells; `position()` gives them without margins.
- `graphics_array(..., figsize=...)` is accepted as an addition.

**matrix_plot**
- Unknown colour maps, unsupported norms and limits that contradict each other are errors at once, in Sage when the picture is drawn.
- `origin` is ignored. Of `colorbar_options` only `orientation` and `format` change the picture.
- Entries that aren't finite are transparent.
- `sparse=True` of a matrix made by `matrix()` isn't always kept, and then its zeros are drawn as a dense matrix's.
