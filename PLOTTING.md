# Plotting and interaction

Sagebrush draws 2D graphics with its own small renderer (`lib/_graphics.py`,
pure Python): no matplotlib, no Plotly, no browser needed to make a file.
Two APIs sit on top of it, and `@interact` makes either of them live.

## Why SVG, and why our own renderer

The design goals were set by what agents (and screen readers) need:

- **Readable as text.** Every plot is an SVG whose `aria-label`/`<title>`
  describes it in words, e.g. `Plot: "Trig"; line "sin" through 201 points,
  line "cos" through 201 points; x (t) from -0.5 to 10.5, y from -1.1 to
  1.1`. `g.description()` returns it.
- **Visible as a picture.** In the browser, the WebMCP tools return each plot
  as a PNG next to that description.
- **Deterministic.** The same code gives byte-identical SVG (sampling is not
  randomized), so plots can be diffed and tested.
- **Files without a browser.** `save('plot.svg')` works on the command line,
  in Node, Deno and Bun; `show()` there writes an SVG file and prints its path
  and description. (sagejs needed Chromium via Playwright for static images.)
- **Small and fast.** The renderer plus both APIs add about 0.1 MB to the
  browser worker, and an `@interact` update (rerun the function, resample,
  render) typically takes 10–30 ms, so dragging a slider feels immediate.
- **On white.** Axes and text use `currentColor`. The notebook and the board
  draw a 2D plot on white with dark ink in both themes, as the graph view;
  saved files render them black.
- **On a dark ground, curves and points glow.** `show(background='night')` (or
  any colour) draws the picture on that ground with ink that can be read there.
  On a dark one each curve is a thin exact line with a soft light around it, and
  a point a small pearl; `glow=0` to `2` on a curve or point says how much, on
  any ground. The light lies under every curve and word; PNG and PDF have it too.

In the notebook (sagebrush.space), plots show the data coordinates under the
mouse, with a crosshair.

## Sage's API (Sage mode)

```python
plot(sin(x^2), (x, 0, 2*pi), color='red', legend_label='sin(x^2)', title='A plot')
g = plot(x^3 - 3*x, (x, -2.2, 2.2)) + point([(-1, 2), (1, -2)], size=60, color='red')
g.show(gridlines=True, figsize=(7, 3)); g.save('cubic.svg')
```

- `plot(f, (x, a, b))`: an expression in `x`, a Python callable, or a list
  of them. It uses Sage's sampling: 200 points, then recursive refinement
  where the curve bends. Options include `fill='axis'` (or a value or another
  function), `color`, `thickness`, `linestyle`, `alpha` and `legend_label`.
- `parametric_plot`, `polar_plot`, `list_plot` (`plotjoined=True`), `line`,
  `point`/`points`, `text`, `polygon`, `circle`, `disk` (sectors), `arrow`,
  `bar_chart` and `graphics_array`.
- `Graphics` objects add with `+` and keep their primitives (`g[0].xs`).
  Picture options: `title`, `axes_labels`, `xmin/xmax/ymin/ymax`,
  `aspect_ratio`, `gridlines`, `frame`, `axes`, `figsize`,
  `scale='loglog'|'semilogx'|'semilogy'`, `ticks`, `legend_loc` and
  `show_legend`.
- Labels, titles and `text` take TeX between dollars, as in Sage:
  `axes_labels=['$x$', '$\\pi(x)$']` sets an italic x and a Greek pi
  (matplotlib's mathtext subset: symbols, sub- and superscripts, `\frac`
  and `\sqrt` inline, `\mathrm`, `\mathbf`).  Text outside dollars is
  shown as written, so `'\\pi(x)'` without them is those six characters,
  as in Sage.
- `g.save('name.svg')` writes SVG and `g.save('name.png')` PNG, drawn by the
  same module as `savefig`'s (below; in the Python package it is built into
  the extension).  The PNG is `figsize` inches at `dpi` pixels per inch,
  640 x 480 by default, on white (`transparent=True` for none).  Sage crops
  its PNG to the drawing, so Sage's are a little smaller (629 x 469 for
  the default).
- `g.save('name.pdf')` and `save(g, 'name.pdf')` write one vector page with
  searchable text. For a `graphics_array`, all panels share the page.
  The page uses the full `figsize` in inches, as in Sage with
  `fig_tight=False`. For example, `figsize=(4, 3)` gives 288 by 216 points
  at any `dpi`. Use SVG for embedded images or characters outside the PDF
  writer's Latin-1, Greek and common math symbols.
- `.eps`, `.pgf`, `.ps` and `.sobj` raise `NotImplementedError`.
  So does a name without an extension (`g.save('report')`), which Sage
  writes to `report.sobj`: a file named `report` is left as it is.
  Unknown extensions raise Sage's `ValueError`.
- Expressions come from Sagebrush's own symbolic engine (Rust,
  `engine/sym`): `var('y z')`, `x`, `pi`, `e`, `sin`, `exp`, `sqrt` and the
  rest build expressions that print like Sage (`sin(x^2)/x`), simplify,
  differentiate, expand in series, and solve. For plotting, an expression
  compiles once to a fast numerical function.

### Functions of two variables (2D)

```python
contour_plot(x^2 - y^2, (x, -2, 2), (y, -2, 2))                  # filled, gray (Sage's default)
contour_plot(sin(x)*cos(y), (x, -3, 3), (y, -3, 3), cmap='coolwarm', contours=10)
density_plot(sin(x*y), (x, -3, 3), (y, -3, 3), cmap='viridis')
implicit_plot(y^2 == x^3 - x, (x, -2, 2), (y, -2, 2))
region_plot([x^2 + y^2 < 1, y > x], (x, -1.5, 1.5), (y, -1.5, 1.5))
plot_vector_field((-y, x), (x, -2, 2), (y, -2, 2))
plot_slope_field(x - y, (x, -3, 3), (y, -3, 3))                  # for y' = x - y
```

- The grid is sampled once. Contours come from linear interpolation on
  triangles (each grid cell split in two), so filled bands and their lines
  agree exactly.
- Each superlevel set $\{f \ge c\}$ is one SVG path of rings, painted in
  order. Contour plots stay at tens of kilobytes rather than one polygon
  per cell.
- Options: `plot_points`, `contours` (a count or a list of levels),
  `fill`, `cmap` (any of matplotlib's colormaps, exactly its colors, plus
  `_r` for reversed), `incol`/`outcol`, `color`. A name matplotlib lacks is
  Sage's RuntimeError when the plot is drawn. `colormaps` is Sage's:
  `colormaps['viridis']`, `colormaps.viridis`.
- The plot area takes the shape of the ranges (`aspect_ratio=1`), framed,
  as in Sage.

## 3D graphics

```python
plot3d(sin(x*y), (x, -3, 3), (y, -3, 3))
plot3d(x^2 - y^2, (x, -2, 2), (y, -2, 2), cmap='viridis', mesh=True)
parametric_plot3d((cos(t), sin(t), t/5), (t, 0, 6*pi), color='green')           # a curve
parametric_plot3d((u*cos(v), u*sin(v), u), (u, 0, 1), (v, 0, 2*pi))              # a surface
implicit_plot3d(x^2 + y^2 + z^2 == 4, (x, -2, 2), (y, -2, 2), (z, -2, 2), color='red')
sphere((0, 0, 1), 0.5, color='orange', opacity=0.6) + point3d((1, 1, 1)) + line3d([(0, 0, 0), (1, 1, 1)])
icosahedron(color='orange', opacity=0.5).translate((0, 0, 1)) + tetrahedron()
```

Also available: `spherical_plot3d`, `cylindrical_plot3d`,
`revolution_plot3d`, `arrow3d`, `text3d`, `polygon3d` and
`plot_vector_field3d`. Graphics3d objects add with `+`.

The Platonic solids `tetrahedron`, `cube`, `octahedron`, `dodecahedron` and
`icosahedron` take `center`, `size`, `color` and `opacity`, as in Sage. Their
faces are flat-shaded. `size` is the circumradius, or the edge length for
`cube`. Any Graphics3d moves with `translate((dx, dy, dz))`,
`rotate(axis, angle)`, `rotateX`/`rotateY`/`rotateZ(angle)` and
`scale(s)` or `scale(sx, sy, sz)`. Each returns a new object.

**Familiar things** (`from sagebrush.things import *`, in Python and Sage mode) give a scene its scale and a place to
stand. They are scenery, one unit is one metre, and each is an ordinary Graphics3d that stands on z = 0:

```python
h = hills(seed=4)                                     # a function: h(x, y) is the height of the ground
ground(height=h) + house() + plant(kind="golden").translate(5, 2, h(5, 2)) + person(pose="wave").translate(1, -4, h(1, -4))
```

- `ground(size=20, height=None, color=..., kind="island")`: a low island, or `kind="disk"`; `height` is a function
  f(x, y) or a seed for gentle hills.
- `house(width=5, depth=4, height=4.5, roof=..., chimney=True, windows=2, door=True, color=...)`.
- `plant(height=5, seed=1, kind="round", color=None)`: also `"golden"`, `"fir"` and `"bare"`. The same seed gives the
  same tree everywhere.
- `stairs(steps=8, width=1, rise=0.18, run=0.28, turn=0, color=...)`: `turn=2*pi` winds once around the z-axis.
- `person(height=1.75, pose="stand", color=...)`: also `"wave"` and `"sit"`.

They ask for true proportions (`aspect_ratio=1`), and `ground` leaves out the box of axes (`frame=True` keeps it).

A Graphics3d shows two ways at once:

- **Interactive view (notebook, Jupyter, saved `.html`).** Our own WebGL
  viewer (`web/viewer3d.js`, about 90 kB, no libraries; WebGL2 where
  available, else WebGL 1). It uses smooth
  shading and thick curves drawn as tubes. Labels follow the page's light
  or dark theme. Navigation (the toolbar appears on hover, and **?** lists
  the controls):
  - **Orbit (the default).** Drag to rotate; a flick keeps it spinning.
    Right-drag or shift-drag pans. Scroll zooms toward the cursor (once the
    view has focus), and so does a pinch. Double-click a surface to glide
    in and orbit that point, or double-click empty space or press 0 to go
    home.
  - **Moving, in either mode.** W A S D move, Space or E rises, Q or C
    sinks, and Shift is faster. The arrow keys turn. All motion is smoothed.
  - **Fly (F, or the Fly button).** Like a game: click to capture the mouse
    and look around, Esc releases it, and the wheel sets the speed. A
    gamepad flies too: the sticks move and look, the triggers rise and sink.
  - **Spin** (T) is a turntable. **Full screen** fills the screen. The notebook loads the viewer on first use. Jupyter gets
  HTML with the viewer embedded, and the SVG still inside it for when
  scripts don't run.
- **SVG (files, the command line, agents, and when WebGL is missing).**
  - It is deterministic: an orthographic view (azimuth −60°, elevation 25°,
    or `azimuth=`/`elevation=`), flat shading, and depth-sorted polygons
    (the painter's algorithm).
  - It has a text description, e.g. `3D plot: surface z = sin(x*y) of 1600
    polygons; x from -3 to 3; ...`.
  - Meshes with more than 4000 polygons are simplified by vertex clustering
    for the picture only.

`save('f.svg')` or `save('f.html')` (standalone and interactive).
Proportions are true unless an axis would be shorter than a third of the
longest (`aspect_ratio=[1, 1, 1]` forces true proportions).
`plot_points`, `color`, `opacity`, `mesh`, `cmap`, `frame` and
`axes_labels` work as in Sage.

## matplotlib.pyplot (any mode)

```python
import matplotlib.pyplot as plt
fig, (a, b) = plt.subplots(1, 2, figsize=(9, 3.5))
a.hist(data, bins=40, edgecolor='white'); b.scatter(xs, ys, c=zs, s=18)
plt.show()        # or nothing: in the notebook, a cell's figures show when it ends
```

Supported:

- `figure`, `subplots` (axes arrays index like numpy: `axs[1, 0]`),
  `subplot`, `add_axes` and `GridSpec` (or `add_gridspec`).
- `contourf` and `colorbar`; `fill`, `semilogx`, `semilogy` and `loglog`.
- `plot` with format strings (`'r--o'`, `'C2'`), `scatter` (with colormaps),
  `bar`/`barh` (categorical labels), `hist` (`density`, `cumulative`,
  `histtype='step'`), `fill_between`, `errorbar`, `step`, `stem`, `pie`,
  `imshow` (any colormap, `vmin`/`vmax`), `axhline`/`axvline` (`xmin`/`xmax`,
  a label in the legend), `text` and `annotate`.
- If `array=` or `set_array()` supplies masked or non-finite values,
  `LineCollection.get_array()` raises `NotImplementedError` because Sagebrush
  lacks `numpy.ma`. Drawing, `get_colors()`, colorbars and `set_clim()` still
  work, and `set_array()` with finite, unmasked data restores live reads.
- Colormaps by name: `matplotlib.colormaps` (all of matplotlib 3.11.1's
  names), `plt.get_cmap`, `plt.colormaps()`, `cm.viridis`, and `cmap=` in
  `imshow`, `scatter`, `contourf` and `ScalarMappable`. A name matplotlib
  lacks is matplotlib's error (with its "Did you mean"). Every one of its
  91 colormaps (and each reversed, `_r`) has exactly matplotlib's colors:
  its table of N colors, looked up as matplotlib looks up (`cmap(t)`,
  `cmap(i)`, NaN, `alpha`, `bytes`). The tables load with the first
  colormapped drawing (`lib/_cmap_data.py`, generated from matplotlib 3.11.1
  by `test/cmap_data_gen.py`).
- Titles, labels, limits, `xscale`/`yscale('log')`, ticks and tick labels,
  `grid`, `legend` (`loc`; labels, handles, or the labelled artists as
  matplotlib lists them), `axis('equal'|'off')` and `suptitle`.
- `savefig`: PNG (matplotlib's default, also for a name without an
  extension or a file object) and SVG, with `dpi`, `facecolor`,
  `transparent` and `metadata`; other formats and `bbox_inches='tight'` are
  errors.  A PNG is the figure's SVG drawn by a small WebAssembly module of
  its own (`engine/raster`: tiny-skia, DejaVu Sans as outlines), fetched the
  first time a PNG is written or read (about 310 kB gzipped).  Its size
  (`int(figsize * dpi)`), color type, dpi chunk and what `imread` reads back
  are matplotlib's; the drawing is not Agg's pixel for pixel.  Text in it
  may use Latin-1, Greek and the common math symbols (a character outside
  them is an error that names it; SVG has them all).
- `imread` (and `matplotlib.image.imread`) for PNG files, as matplotlib
  returns them: float32 in [0, 1], `(h, w)`, `(h, w, 3)` or `(h, w, 4)`.
  Other formats are errors, and a file over 16384 pixels on a side or
  2**24 in all is refused before it is decoded.
- As in matplotlib: the ticks are its AutoLocator's (as many as the axes'
  size allows, in its default subplot layout), autoscaled limits have 5%
  margins, and lines (`plot`, `hist`, `errorbar`) and patches (`bar`,
  `scatter`, `fill_between`, `pie`) take colors from separate cycles.
- `plt.axes()`: a new Axes each call, a `[left, bottom, width, height]`
  rect, or an Axes made current; keywords are Axes properties.
- `rcParams` (one object for `matplotlib` and `pyplot`, with all of
  matplotlib 3.11's keys and defaults and its errors for others), `rc`,
  `rcdefaults`, `rc_context`, and `plt.style` (`use`, `context`,
  `available`).  Drawn from rcParams: the color cycle (`axes.prop_cycle`,
  and what `'C0'`..`'C9'` mean), the axes' face and edge colors and line
  width, the grid (`axes.grid`, `grid.color`/`linestyle`/`linewidth`/
  `alpha`, `axes.axisbelow`), tick, label, title and text colors,
  `lines.linewidth`, `figure.figsize` and `figure.facecolor`, and the font
  sizes; other keys are kept, and a style that sets them says so in one
  warning.  A setting at its default draws in the page's text color, so a
  plot follows a light or dark theme; one set to another value draws in
  exactly that color.  As in matplotlib, an Axes takes its settings when it
  is made: a style in a `with` block stays with the plots made in it.
- Styles (`plt.style.use`, `plt.style.context`): matplotlib 3.11's `bmh`,
  `classic`, `fivethirtyeight`, `ggplot` and the `seaborn-v0_8` family,
  from its style files.  Sagebrush draws the colors, grid and line widths
  they set; a style's other settings are kept in rcParams and named in one
  warning.  The old names `seaborn` and `seaborn-<style>` (matplotlib
  removed them in 3.8) still work, with a warning naming the new style:
  where upstream removes a name for no functional reason, Sagebrush keeps
  accepting it, with a warning, so older teaching material runs.

Pass numpy arrays or lists; numpy is built in (see [NUMPY.md](NUMPY.md)).

## Animation

Three ways, all cheap because each frame takes milliseconds to compute:

- **Sage `animate`.** It takes a list of Graphics, drawn on common axes:

  ```python
  a = animate([plot(sin(x - k), (x, 0, 4*pi)) for k in srange(0, 2*pi, 0.2)])
  a.show(delay=5)       # hundredths of a second per frame, as in Sage
  a.save('wave.svg')
  ```

  `a + b` combines two animations frame by frame, and `a * b` plays one
  after the other.
- **`matplotlib.animation`.** `FuncAnimation(fig, update, frames, interval)`
  works the way it does in matplotlib: `line.set_data(...)`,
  `ax.set_title(...)`, or `ax.clear()` and redraw. Limits you did not set are
  frozen from the first frame, as in matplotlib. `ArtistAnimation(fig,
  [[artists], ...])` is supported too.
  - The animation appears as the value of `ani`, or with `plt.show()`, or with
    `HTML(ani.to_jshtml())`.
  - `ani.save('a.svg')` and `ani.save('a.html')` work. GIF and video writers
    are not available.
- **`@interact`'s ▶ button.** Every slider has one: it steps the slider
  through its values and reruns the function live for each step, at up to
  30 frames a second. Nothing is precomputed, so this is the analogue of
  ipywidgets' `Play` widget linked to a slider.

The output of the first two is one **animated SVG**. It holds every frame
and plays by itself in any web browser through CSS, so a saved `.svg` file
is a portable animation and no GIF encoder is needed. In the notebook it
gets a player: play/pause, a frame slider and speed. It starts paused when
the reader prefers reduced motion. Agents get the first, middle and last
frames as PNG images.

## Display protocol

Objects show through Jupyter's protocol: `_repr_svg_`, `_repr_png_`,
`_repr_html_`, ..., `_repr_mimebundle_`. Use `IPython.display`'s `display`,
`SVG`, `Image`, `HTML`, `Markdown` and `Latex`. The notebook renders SVG
(sanitized) and PNG/JPEG, and shows the text form of the rest; the command
line saves SVG to a file.

## @interact

```python
@interact                                   # Sage mode
def rose(n=slider(1, 12, 1, 5), color=selector(['blue', 'green']), filled=False):
    show(polar_plot(cos(n*x), (x, 0, 2*pi), color=color))

from ipywidgets import interact             # Python mode
@interact(k=(0.0, 1.0), w=(1, 10))
def damped(k=0.2, w=4): ...
```

The two follow their own rules for abbreviations:

- **Sage:** a bool is a checkbox, `(a, b[, step])` a slider, a list a
  selector (buttons when short), a range a slider over its values, and
  anything else an input box. Controls: `slider` (also over a list of
  values), `range_slider`, `selector`, `checkbox`, `input_box`,
  `color_selector` and `text_control`.
- **ipywidgets:** a number `v` is a slider over `[-v, 3v]`, and a list is a
  Dropdown. Controls: `IntSlider`, `FloatSlider`, `IntRangeSlider`,
  `Dropdown`, `RadioButtons`, `ToggleButtons`, `Checkbox`, `Text`,
  `IntText`, `FloatText`, `ColorPicker` and `fixed`.

How updates work:

- A function's return value is displayed, and pyplot figures it makes are
  shown.
- Each change reruns the function. Only one update is in flight at a time,
  always with the latest values, and the new output replaces the old in one
  step.
- Without a notebook (the command line), the function runs once with its
  defaults, as in Sage's text mode.

Agents in the browser can drive interacts: `read_notebook` lists them with
their ids and values, and `set_interact` changes values and returns the new
output and pictures.

This is a native, light implementation of the controls. Widgets also work on
their own: a widget, or a `VBox`/`HBox` of them, shown as a cell's value or
with `display()` is drawn as controls, and moving one calls its `.observe()`
handlers (a `Button` its `on_click`) and reruns `interactive_output`.
Setting `.value` from Python moves a drawn control. `Layout` is accepted and
ignored, except a `GridBox`'s `grid_template_columns`. Full ipywidgets would run the real traitlets/ipywidgets
Python over the Jupyter comm protocol, rendered by `@cocalc/widgets`, as
sagejs does. That layer would load on demand.

## k3d notebooks (meshes and volumes, in the browser)

`import k3d` gives k3d's API, drawn by the same viewer, so notebooks
written for k3d (such as the Journal of Fluid Mechanics' published
notebooks) run unchanged in the browser:

```python
import k3d, scipy.io as sio, numpy as np
from k3d import matplotlib_color_maps

d = sio.loadmat('D-vortices-data.mat')          # MATLAB 5 files, compressed too
plot = k3d.plot(axes=['x^+', 'z^+', 'y^+'])
plot += k3d.mesh(d['vertices'].astype(np.float32), d['indices'].astype(np.uint32),
                 attribute=d['colors'], color_map=matplotlib_color_maps.seismic,
                 color_range=[-100, 100], side='double')
plot.display()
open('D-vortices.html', 'w').write(plot.get_snapshot())   # a standalone interactive page
```

- **Objects:**
  - `mesh` (a per-vertex `attribute` through `color_map` and
    `color_range`, or `colors`; `side`, `wireframe`, `flat_shading`,
    `opacity`, `model_matrix`);
  - `points` (`point_size` in world units, shaded as spheres);
  - `line` and `lines`;
  - `volume`: ray-marched in WebGL2 through a 3D texture, with
    `color_map`, `opacity_function`, `alpha_coef`, `samples` and `bounds`;
  - `marching_cubes` (an isosurface), `surface`, `vectors`, `text`, `text2d`
    and `label`.
- **Plot options:** `plot += obj`, `axes` (`x^+` shows as x⁺),
  `grid`/`grid_auto_fit`, `grid_visible`; the camera fits the scene;
  there is a colorbar for the color-mapped object.
- **Color maps:** `matplotlib_color_maps`, `basic_color_maps` and
  `paraview_color_maps` (names in any capitalization, `_r` for reversed).
- **Size.** Arrays travel in binary (float32/uint32, uint8 voxels), and
  meshes are drawn indexed with their colors per vertex. The 708,446-triangle
  vortex mesh above goes from Run to an interactive view in about 2.5 s.
- **Not yet:** volumes are drawn over the other objects (no depth
  occlusion). Also missing are `voxels`, textures,
  time series and camera settings. Snapshots are not compressed (19 MB
  where k3d's are 10 MB).
- `scipy.io.loadmat`/`savemat`, `zlib`, `base64` and `numpy.frombuffer`
  are implemented for this in the browser runtime.

A link can open a published notebook with its data in the browser, where
the reader presses Run all:
`https://sagebrush.space/?open=NOTEBOOK.ipynb&file=DATA.mat`. Both are
URLs, and `file=` can repeat. See the JFM demo at
[sagebrush.space/demo/jfm](https://sagebrush.space/demo/jfm/), which is
built by `web/demo/jfm/build.sh`.

## Not yet

- Zooming by resampling.
- LaTeX labels (KaTeX).
- Colorbars and contour labels in Sage's `contour_plot` (`colorbar=True`,
  `labels=True`), streamlines.
