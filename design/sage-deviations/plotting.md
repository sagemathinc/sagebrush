# Curves, graphics arrays and matrix_plot: differences from Sage 10.10

**Curves** (`plot`, `parametric_plot`, `polar_plot`)
- The samples are evenly spaced unless `randomize=True` is given, so the same call gives the same picture. Sage moves them at random by default.
- Where a function fails or its value isn't a finite real number, only that sample is left out. Sage leaves out its neighbours too: `plot(1/x, (x, -1, 1), plot_points=3, adaptive_recursion=0, randomize=False)` is empty there. Sage also prints how many points it left out ("verbose 0 ... WARNING: When plotting, failed to evaluate function at 5 points."); Sagebrush doesn't.
- Next to a point without a value the curve is refined where the function stays bounded, so `sqrt(x - 1)` starts at its zero; Sage begins at the next evenly spaced sample. Where the function grows without bound both begin at that sample: `plot(1/x, (x, 0, 2))` is about 100 high.
- A sample that hits a pole but for rounding is left out, and the curve is cut there: `cot(x)` on `(0, pi)`, `1/x` and `log(abs(x))` on `(-1, 1)`, `sec(x)`. Sage keeps such a value, 8e15 for `cot(x)`, and the rest of the picture is flat. So `plot(lambda t: 1/(t-1), (-4, 4))` is two lines here also without `detect_poles`, and one in Sage, up to 1.6e14 high.
- `parametric_plot` leaves gaps by the same rule as `plot`. In Sage it stops with an error where a coordinate isn't a real number or divides by zero.
- With `exclude=`, the curve is drawn up to a thousandth of the range on both sides of an excluded point, and never outside the range.
- `detect_poles` finds the places where the values go off to infinity on both sides: poles of odd and even order, `log(abs(x))`. A hole, a jump, a steep line or a pole on one side is none. `'show'` marks a pole by a dashed line at its place, once. Sage doesn't mark poles of even order, can mark one pole twice (`1000 - 1/x`) and joins the ends of the two branches by a slightly slanted line.
- `detect_poles` works for parametric and polar curves too: the marker is a vertical or horizontal line at the coordinate the curve nears, and a curve that runs off in both coordinates is cut without a marker. Sage ignores the option there.
- Finding poles and very thin peaks is a matter of sampling, in both programs.
- Refinement also looks beside the middle of an interval, so a curve isn't taken for flat because its middle lies on the chord. It measures distances in the plane, for circles too.
- The fill of a single `plot()` has the curve's colour at half opacity; in Sage it is gray, as the fill of parametric and polar curves is in both. Several curves are filled as in Sage, each with a light shade of its own hue, or in gray when `color=` is one colour for all.
- `fill=` a list or a dictionary is for several curves; for a single one it is a TypeError. Sage fills to the axis there.
- `linewidth=` is accepted as another name of `thickness=`; in Sage it is an unknown option.

**Graphics arrays and `multi_graphics`**
- The panels of an array are equal cells, and a picture stays in its cell with its labels. `position()` gives the cells; Sage's gives the axes' places, which depend on the labels.
- `graphics_array(..., figsize=...)` is accepted as an addition.
- Only pictures can be put into an array or a `multi_graphics`: `G[0] = 1` is a TypeError at once, in Sage when it is drawn.
- `graphics_array([1], nrows=0)` complains about the size first, Sage about the entry; both raise.
- `multi_graphics`: a matrix_plot with a colorbar is drawn with its bar beside it, inside the given place; Sage 10.10 can't draw it.
- `matplotlib()` isn't there, and `save()` writes .svg, .png and .pdf, not .eps, .pgf or .sobj. A saved picture has the whole canvas; Sage cuts off the empty margins.

**matrix_plot**
- A colorbar of `SymLogNorm` or `AsinhNorm`, of a `BoundaryNorm` whose boundaries fall, or of a norm of one's own that falls or jumps is refused with NotImplementedError. So are the names `norm='symlog'`, `'asinh'`, `'logit'`, `'function'` and `'functionlog'`, with or without a bar. Without a colorbar these norm objects give Sage's cells.
- `vmin` above `vmax` is a ValueError when the picture is drawn, as in Sage; with `norm=None` and a colorbar Sage swaps the two instead, Sagebrush refuses. A `vmin` or `vmax` that isn't a number (NaN) is refused too.
- `cmap` is a name, a list of colours or a matplotlib Colormap. Anything else (a number, a function, a NumPy array) is a TypeError; Sage draws with its default map.
- Entries `None`, NaN, infinities and those masked in a NumPy masked array have the colormap's "bad" colour, by default none: they are transparent. Sage draws a masked array's hidden numbers.
- Of `colorbar_options`, `orientation`, `format`, `shrink`, `ticks` (a list of numbers), `extend`, `spacing` and `label` work. Matplotlib's others are refused by name.
- The colorbar gets room of its own: the figure becomes wider (or higher, for a horizontal bar) instead of the matrix smaller.
- An unknown option is ignored with Sage's warning. For a sparse matrix Sage stops with an AttributeError.
- `origin` is ignored.
- Without NumPy (native Python) norm objects are refused; without matplotlib the colormaps still work by name, only `colormaps[...]` needs it.
- `sparse=True` of a matrix made by `matrix()` isn't always kept, and then its zeros are drawn as a dense matrix's.
