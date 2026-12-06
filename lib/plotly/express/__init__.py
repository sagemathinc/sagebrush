"""plotly.express for Sagebrush: line_3d, drawn by the notebook's lazy Plotly.js renderer (see the plotly package's docstring).

    px.line_3d(x=t, y=y, z=z, labels=dict(x="t", y="y", z="z")).show()
    px.line_3d(data, x="R", y="J", z="T", color="group").show()   # data: a dict of columns or a DataFrame
"""

from plotly.colors import qualitative as _qualitative

__all__ = ["line_3d", "Figure"]

# Plotly's line width in CSS pixels.
_WIDTH = 2.0


class _Trace:
    """One line of a figure: its points, name and color (plotly's scatter3d trace, in brief)."""
    type = "scatter3d"
    mode = "lines"

    def __setattr__(self, name, value):
        # Public coordinate assignments must override the construction-time
        # encoding, without losing the untouched axes' original dtype metadata.
        if name in ("x", "y", "z"):
            cached = getattr(self, "_json_coords", None)
            if cached is not None:
                cached[("x", "y", "z").index(name)] = None
        object.__setattr__(self, name, value)

    def __init__(self, x, y, z, name, color, json_coords=None):
        self.x, self.y, self.z = x, y, z
        self.name = name
        self.line = _Line(color)
        self.showlegend = bool(name)
        self._json_coords = list(json_coords) if json_coords is not None else [None, None, None]
        self._json_snapshot = tuple(repr(v) for v in (x, y, z))

    def __repr__(self):
        return "Scatter3d(name=%r, %d points)" % (self.name, len(self.x))


class _Line:
    def __init__(self, color):
        self.color = color


class Figure:
    """A plotly figure of 3D lines: .data (its traces), titles for the axes and the legend, and show(), which
    draws it with Plotly.js in the notebook."""

    def __init__(self, data, axis_titles, title=None, legend_title=None):
        self.data = tuple(data)
        self._axis_titles = list(axis_titles)
        self._title = title
        self._legend_title = legend_title

    @property
    def layout(self):
        return _Layout(self._axis_titles, self._title, self._legend_title)

    def _figure(self):
        """The documented Plotly.js data/layout contract; no plotting package is shipped in Python."""
        import math
        def coords(values):
            if hasattr(values, "tolist"):
                values = values.tolist()
            return [v if v is None or math.isfinite(v) else None for v in values]
        data = []
        for t in self.data:
            encoded = []
            for i, values in enumerate((t.x, t.y, t.z)):
                # In-place edits to the facade's public lists count too. repr
                # distinguishes signed zero and integer/float substitutions.
                if t._json_coords[i] is not None and repr(values) != t._json_snapshot[i]:
                    t._json_coords[i] = None
                encoded.append(t._json_coords[i] if t._json_coords[i] is not None else
                               _json_column(values) if hasattr(values, "dtype") else coords(values))
            x, y, z = encoded
            hover = ["%s=%%{%s}" % (name, key) for name, key in zip(self._axis_titles, ("x", "y", "z"))]
            if self._legend_title is not None:
                hover.insert(0, "%s=%s" % (self._legend_title, t.name))
            data.append(dict(type=t.type, mode=t.mode, x=x, y=y, z=z,
                             name=t.name, showlegend=t.showlegend, legendgroup=t.name,
                             scene="scene", hovertemplate="<br>".join(hover) + "<extra></extra>",
                             line=dict(color=t.line.color, dash="solid")))
        scene = {key: dict(title=dict(text=text)) for key, text in
                 zip(("xaxis", "yaxis", "zaxis"), self._axis_titles)}
        layout = dict(scene=scene)
        if self._title is not None:
            layout["title"] = dict(text=self._title)
        if self._legend_title is not None:
            layout["legend"] = dict(title=dict(text=self._legend_title))
        return dict(data=data, layout=layout, config=dict(responsive=True))

    def show(self, renderer=None, **kwargs):
        """Display the figure through the notebook's Plotly JSON renderer."""
        import builtins
        display = getattr(builtins, "__pyjs_display__", None)
        if display is not None:
            if display(self) is False:
                self._scene().show()
            return
        from _graphics import host_display
        if not host_display(self):
            self._scene().show()

    def _scene(self):
        """The existing SVG fallback for a host that cannot display Plotly JSON."""
        import math
        from sage_plot3d import Graphics3d, Lines, Text3
        prims, every = [], []
        for t in self.data:
            pts = [p if all(v is not None and math.isfinite(v) for v in p) else None
                   for p in zip(t.x, t.y, t.z)]
            prims.append(Lines(pts, color=t.line.color, thickness=_WIDTH, legend_label=t.name or None))
            every.extend(p for p in pts if p is not None)
        if not every:
            return Graphics3d(prims, axes_labels=self._axis_titles, title=self._title)
        lo = [min(p[k] for p in every) for k in range(3)]
        hi = [max(p[k] for p in every) for k in range(3)]
        span = [(b - a) or 1.0 for a, b in zip(lo, hi)]
        named = [t for t in self.data if t.name]
        if len(self.data) > 1 and named:
            for i, t in enumerate(named):
                prims.append(Text3(t.name, (lo[0], hi[1], hi[2] - i * 0.08 * span[2]), color=t.line.color))
        m = max(span)
        return Graphics3d(prims, axes_labels=self._axis_titles, title=self._title,
                          aspect_ratio=[m / span[0], m / span[1], m / span[2]])

    def _repr_mimebundle_(self, include=None, exclude=None):
        import json
        out = {"application/vnd.plotly.v1+json": json.dumps(self._figure(), allow_nan=False), "text/plain": repr(self)}
        return {k: v for k, v in out.items()
                if (include is None or k in include) and (exclude is None or k not in exclude)}

    def __repr__(self):
        return "Figure(%d trace%s: %s)" % (len(self.data), "" if len(self.data) == 1 else "s",
                                          ", ".join(repr(t) for t in self.data))


class _Title:
    def __init__(self, text):
        self.text = text


class _Axis:
    def __init__(self, title):
        self.title = _Title(title)


class _Layout:
    def __init__(self, axis_titles, title, legend_title):
        self.scene = _Scene(axis_titles)
        self.title = _Title(title)
        self.legend = _Legend(legend_title)


class _Scene:
    def __init__(self, t):
        self.xaxis, self.yaxis, self.zaxis = _Axis(t[0]), _Axis(t[1]), _Axis(t[2])


class _Legend:
    def __init__(self, title):
        self.title = _Title(title)


def _values(v):
    """a column or an array as a list of plain numbers (None for a missing value)"""
    if hasattr(v, "tolist"):
        v = v.tolist()
    out = []
    for a in v:
        if a is None:
            out.append(None)
            continue
        f = float(a)
        out.append(f if f == f else None)
    return out


def _json_column(values, dtype=None):
    """Plotly's public typed-array JSON representation, observed through to_dict().

    Keep the existing facade's float-list trace attributes unchanged. Capture
    input types before that conversion, so integer/float dtype metadata survives
    the renderer migration. Unsupported binary dtypes use ordinary JSON arrays.
    """
    import base64
    import math
    import struct
    dtype = str(dtype if dtype is not None else getattr(values, "dtype", ""))
    values = values.tolist() if hasattr(values, "tolist") else list(values)
    # JSON has no NaN or infinity literals. Missing values remain explicit gaps,
    # including a column that mixes None with a non-finite floating-point value.
    values = [None if isinstance(v, float) and not math.isfinite(v) else v for v in values]
    if not values or any(v is None or isinstance(v, bool) for v in values):
        return values
    if dtype in ("float32", "float64"):
        code = "f4" if dtype == "float32" else "f8"
    elif all(isinstance(v, int) for v in values):
        lo, hi = min(values), max(values)
        code = next((c for c, low, high in (("i1", -128, 127), ("i2", -32768, 32767),
                    ("i4", -2147483648, 2147483647), ("u4", 0, 4294967295)) if low <= lo and hi <= high), None)
        if code is None:
            return values
    elif all(isinstance(v, (int, float)) for v in values):
        code = "f8"
    else:
        return values
    fmt = {"f4": "f", "f8": "d", "i1": "b", "i2": "h", "i4": "i", "u4": "I"}[code]
    return dict(dtype=code, bdata=base64.b64encode(struct.pack("<" + fmt * len(values), *values)).decode("ascii"))


def _column(data, key, what):
    if data is None:
        raise ValueError("Value of '%s' is not the name of a column in 'data_frame'. Expected one of [] but received: %s"
                         % (what, key))
    try:
        return data[key]
    except (KeyError, IndexError, TypeError):
        cols = list(data.columns) if hasattr(data, "columns") else list(data)
        raise ValueError("Value of '%s' is not the name of a column in 'data_frame'. Expected one of %s but received: %s"
                         % (what, cols, key))


def line_3d(data_frame=None, x=None, y=None, z=None, color=None, labels=None, title=None,
            color_discrete_sequence=None, line_group=None, **kwargs):
    """plotly.express.line_3d: one 3D line through the points (x, y, z), or one per value of the color column,
    each in the next color of plotly's palette. x, y and z are arrays, or names of columns of data_frame (a
    dict of columns or a DataFrame). labels renames the axes: by x/y/z, or by column name. Returns a Figure;
    its show() displays Plotly figure JSON in the notebook.

    Arguments of plotly's line_3d that change how the lines look or behave on hover (text, hover_name,
    markers, symbol, line_dash, the axis ranges and log scales, width, height, template, ...) are accepted and
    change nothing; line_group and facets (facet_row, facet_col, facet_col_wrap) raise
    NotImplementedError."""
    if line_group is not None:
        raise NotImplementedError("line_3d(line_group=...) is not in Sagebrush's plotly")
    # (facets would draw one panel per value: refused by name, never a single panel drawn instead)
    for name in ("facet_row", "facet_col", "facet_col_wrap", "facet_row_spacing", "facet_col_spacing"):
        if kwargs.get(name) is not None:
            raise NotImplementedError("line_3d(%s=...): facets are not in Sagebrush's plotly" % name)
    labels = dict(labels or {})
    names, cols, originals = [], [], []
    for key, v in (("x", x), ("y", y), ("z", z)):
        if v is None:
            raise ValueError("line_3d needs x, y and z (%s is missing)" % key)
        if isinstance(v, str):
            names.append(labels.get(v, v))
            original = _column(data_frame, v, key)
            original = original if hasattr(original, "tolist") else list(original)
            dtype = str(getattr(original, "dtype", ""))
            # Series integer keys are labels; groups below contain positions.
            # tolist also converts NumPy scalars to JSON-serializable Python values.
            values = original.tolist() if hasattr(original, "tolist") else original
            originals.append((values, dtype))
            cols.append(_values(values))
        else:
            names.append(labels.get(key, key))
            v = v if hasattr(v, "tolist") else list(v)
            dtype = str(getattr(v, "dtype", ""))
            values = v.tolist() if hasattr(v, "tolist") else v
            originals.append((values, dtype))
            cols.append(_values(values))
    n = len(cols[0])
    for k, (key, before) in enumerate((("y", "['x']"), ("z", "['x', 'y']")), 1):
        if len(cols[k]) != n:
            raise ValueError("All arguments should have the same length. The length of argument `%s` is %d, whereas "
                             "the length of previously-processed arguments %s is %d" % (key, len(cols[k]), before, n))
    palette = list(color_discrete_sequence or _qualitative.Plotly)
    if color_discrete_sequence is None:
        # The default public Plotly template spells its first color this way.
        palette[0] = "#636efa"
    if color is None:
        traces = [_Trace(cols[0], cols[1], cols[2], "", palette[0], [_json_column(v, dtype) for v, dtype in originals])]
        legend_title = None
    else:
        keys = _column(data_frame, color, "color") if isinstance(color, str) else color
        keys = keys.tolist() if hasattr(keys, "tolist") else list(keys)
        if len(keys) != n:
            raise ValueError("All arguments should have the same length. The length of argument `color` is %d, "
                             "whereas the length of previously-processed arguments ['x', 'y', 'z'] is %d" % (len(keys), n))
        order = []
        for k in keys:
            if k not in order:
                order.append(k)
        traces = []
        for i, k in enumerate(order):
            idx = [j for j in range(n) if keys[j] == k]
            traces.append(_Trace([cols[0][j] for j in idx], [cols[1][j] for j in idx], [cols[2][j] for j in idx],
                                 str(k), palette[i % len(palette)],
                                 [_json_column([v[j] for j in idx], dtype) for v, dtype in originals]))
        legend_title = labels.get(color, color) if isinstance(color, str) else "color"
    return Figure(traces, names, title, legend_title)


try:
    from _not_yet import missing as _missing
except ImportError:  # (this file under CPython, loaded by path: the plain AttributeError)
    def _missing(msg, name, mod):
        return AttributeError(msg)


def __getattr__(name):
    # (the module's own __getattr__, as before: plotly's message, a public name saying it is not in Sagebrush yet)
    raise _missing("module 'plotly.express' has no attribute %r" % (name,), name, __name__)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
