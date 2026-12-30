"""matplotlib.table for sagebrush: Axes.table's Table of Cells, laid out
and drawn as matplotlib 3.11's (the cell positions to the last bit; the
automatic font size and row-label width from estimated text widths).

The automatic font size and column width (Table._auto_set_font_size,
Cell.auto_set_font_size, Table._auto_set_column_width), the text position
(Cell._set_text_position) and table()'s DataFrame handling are ported from
Matplotlib 3.11.1 (lib/matplotlib/table.py), Matplotlib License (PSF-based);
copyright 2004 John Gill and John Hunter, and the Matplotlib Development
Team.  See NOTICE.md.

    import matplotlib.pyplot as plt
    fig, ax = plt.subplots()
    t = ax.table(cellText=[['1', '2'], ['3', '4']], colLabels=['a', 'b'], loc='center')
    t[1, 0].get_text().get_text()   # '1'
"""

import math
from matplotlib.patches import Patch, Rectangle
from matplotlib._zorder import OwnZorder
from matplotlib.text import Text
from _graphics import Primitive, Text as _TextPrim, to_color, _fmt, _esc

_EDGES = {"open": "", "closed": "BRTL", "horizontal": "BT", "vertical": "RL"}


def _check_size(size, dpi):
    # (a text matplotlib's FreeType can't size: NaN its error; past 2 ** 15 pixels refused)
    if size != size:
        raise ValueError("cannot convert float NaN to integer")
    if not size * dpi / 72.0 < 2 ** 15:
        raise NotImplementedError("table text of font size %g at %g dpi is not in Sagebrush yet" % (size, dpi))


class Cell(Rectangle):
    """A Rectangle with a Text: a table's cell, its xy, width and height in
    axes coordinates once the table is laid out (drawn)."""

    PAD = 0.1

    def __init__(self, xy, width, height, *, edgecolor="k", facecolor="w", fill=True, text="", loc="right",
                 fontproperties=None, visible_edges="closed"):
        if fontproperties is not None:
            raise NotImplementedError("Cell's fontproperties= is not in Sagebrush yet")
        Patch.__init__(self, edgecolor=edgecolor, facecolor=facecolor, fill=fill)
        # (the values as given, as matplotlib keeps them: ints stay ints until the table is laid out)
        self._x, self._y = xy
        self._width, self._height, self.angle = width, height, 0.0
        self.visible_edges = visible_edges
        self._text = Text(x=xy[0], y=xy[1], text=text, horizontalalignment=loc, verticalalignment="center")

    def set_xy(self, xy):
        self._x, self._y = xy

    def set_x(self, x):
        self._x = x

    def set_y(self, y):
        self._y = y

    def set_width(self, w):
        self._width = w

    def set_height(self, h):
        self._height = h

    def get_text(self):
        return self._text

    def set_text_props(self, **kwargs):
        for k, v in kwargs.items():
            getattr(self._text, "set_" + k)(v)

    def get_fontsize(self):
        return self._text.get_fontsize()

    def set_fontsize(self, size):
        self._text.set_fontsize(size)

    def _window(self, T):
        # (the cell's box in display pixels, as matplotlib's get_window_extent: x0, y0, width, height)
        w, h, x0, y0 = T[:4]
        x, y = float(self._x), float(self._y)
        a, e = w * ((x + float(self._width)) - x), w * x + x0
        d, g = h * ((y + float(self._height)) - y), h * y + y0
        xs, ys = (0 * a + e, a + e), (0 * d + g, d + g)
        return min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys)

    def _set_text_position(self, T):
        # (matplotlib's: centered vertically, PAD of the width in from the side it is aligned to, in display pixels)
        bx, by, bw, bh = self._window(T)
        y = by + bh / 2
        loc = self._text.get_horizontalalignment()
        if loc == "center":
            x = bx + bw / 2
        elif loc == "left":
            x = bx + bw * self.PAD
        else:
            x = bx + bw * (1 - self.PAD)
        self._text._x, self._text._y = x, y

    def _text_width(self, dpi, iw, ix=0.0):
        # (the text's width in axes units: Sagebrush's estimate, 0.6 em a character; none for no text, a pixel when
        # hidden, as matplotlib's window extents: the unit box back through transAxes' inverse (iw, ix), its rounding)
        t = self._text
        if not t.get_visible():
            return (iw + ix) - ix
        s = t.get_text()
        if s == "":
            return 0.0
        _check_size(t.get_fontsize(), dpi)
        if t._bold():
            # (a bold one's: DejaVu Sans Bold's advances as matplotlib's Agg renderer hints them at this size)
            from matplotlib._tight_layout import text_width
            return text_width(s, t.get_fontsize(), dpi, True) * iw
        return 0.6 * t.get_fontsize() / 72.0 * dpi * max(len(u) for u in s.split("\n")) * iw

    def get_required_width(self, dpi, iw, ix=0.0):
        return self._text_width(dpi, iw, ix) * (1.0 + (2.0 * self.PAD))

    _MEASURE = ("get_fontsize", "set_fontsize", "get_width", "get_required_width", "_text_width")
    _MAX_STEPS = 2 ** 24

    def _builtin_measure(self):
        # (the size steps measured by Sagebrush's own methods, none overridden on the class or the instance, and a
        # Text of its own: then fitting is monotone in the size and the steps can be binary searched)
        # (each name's first definer along the whole MRO, read from the class __dict__s, never through getattr, so a
        # descriptor that raises on class access can't raise here, and a class after Cell in the MRO is seen; it must
        # be Sagebrush's own definer of that name; anything unexpected counts as overridden: matplotlib's loop)
        try:
            own = object.__getattribute__(self, "__dict__")
            if any(n in own for n in self._MEASURE):
                return False
            mro = type(self).__mro__
            for n in self._MEASURE:
                if next((k for k in mro if n in vars(k)), None) is not _BUILTIN_DEFINER[n]:
                    return False
        except Exception:
            return False
        pad = self.PAD
        return (type(self._text) is Text and isinstance(pad, (int, float)) and not isinstance(pad, bool)
                and 1.0 + 2.0 * pad >= 0)

    def _auto_set_font_size_steps(self, dpi, iw, ix=0.0):
        # (matplotlib's loop exactly, one point at a time, for a measurement Sagebrush doesn't know is monotone;
        # refused where a step leaves the size as it was or past _MAX_STEPS steps, instead of a hang)
        fontsize = self.get_fontsize()
        required = self.get_required_width(dpi, iw, ix)
        steps = 0
        while fontsize > 1 and required > self.get_width():
            if fontsize - 1 == fontsize or steps >= self._MAX_STEPS:
                raise NotImplementedError("table text of font size %g at %g dpi is not in Sagebrush yet"
                                          % (fontsize, dpi))
            fontsize -= 1
            steps += 1
            self.set_fontsize(fontsize)
            required = self.get_required_width(dpi, iw, ix)
        return fontsize

    def auto_set_font_size(self, dpi, iw, ix=0.0):
        """Shrink the font size until the text fits the cell's width (at least 1), as matplotlib's: returns it."""
        fontsize = self.get_fontsize()
        # (a bold text's hinted widths needn't grow with the size: matplotlib's loop itself, for the sizes used)
        if not self._builtin_measure() or (fontsize <= 1000 and self._text._bold()):
            return self._auto_set_font_size_steps(dpi, iw, ix)
        width = self.get_width()
        required = self.get_required_width(dpi, iw, ix)
        if not (fontsize > 1 and required > width):
            return fontsize
        # (matplotlib's loop: fontsize -= 1 while fontsize > 1 and the text doesn't fit.  At 2 ** 53 and above a step
        # can leave the size as it was (fontsize - 1 == fontsize), where matplotlib's loop never ends: refused.  Those
        # steps are taken one at a time (a step or two at most before the size is below 2 ** 53 or refused).)
        while fontsize >= 2.0 ** 53:
            if fontsize - 1 == fontsize:
                raise NotImplementedError("table text of font size %g at %g dpi is not in Sagebrush yet"
                                          % (fontsize, dpi))
            fontsize -= 1
            self.set_fontsize(fontsize)
            if not (fontsize > 1 and self.get_required_width(dpi, iw, ix) > width):
                return fontsize
        # (below 2 ** 53 every fontsize - k, k a whole number up to fontsize, is exact, and fitting is monotone in the
        # size: binary search for the first k where matplotlib's loop stops, fontsize - k <= 1 or the text fits)
        lo, hi = 0, math.ceil(fontsize - 1)   # (the loop goes on at lo, stops at hi)
        while hi - lo > 1:
            mid = (lo + hi) // 2
            self.set_fontsize(fontsize - mid)
            if fontsize - mid > 1 and self.get_required_width(dpi, iw, ix) > width:
                lo = mid
            else:
                hi = mid
        fontsize -= hi
        self.set_fontsize(fontsize)
        return fontsize

    @property
    def visible_edges(self):
        """The edges drawn: a substring of 'BRTL' (bottom, right, top, left)."""
        return self._visible_edges

    @visible_edges.setter
    def visible_edges(self, value):
        if value is None:
            value = "BRTL"
        elif value in _EDGES:
            value = _EDGES[value]
        elif any(e not in "BRTL" for e in value):
            raise ValueError("Invalid edge param %s, must only be one of open, closed, horizontal, vertical or "
                             "string of B, R, T, L" % value)
        self._visible_edges = value

    def get_path(self):
        """The unit square, its invisible edges skipped (moved over)."""
        from matplotlib.path import Path
        e = self._visible_edges
        codes = [1] + [2 if c in e else 1 for c in "BRTL"]
        if all(c in e for c in "BRTL"):
            codes[-1] = 79
        return Path([[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0], [0.0, 0.0]], codes)

    def get_verts(self):
        x, y, w, h = (float(v) for v in (self._x, self._y, self._width, self._height))
        return [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]

    def __str__(self):
        return "Cell(xy=(%g, %g), width=%g, height=%g)" % (self._x, self._y, self._width, self._height)


# (Sagebrush's own definer of each measurement name: Cell, or the built-in Rectangle/Patch it ships)
_BUILTIN_DEFINER = {n: next(k for k in Cell.__mro__ if n in vars(k)) for n in Cell._MEASURE}

class Table(OwnZorder):
    """A table of cells, keyed (row, column), (0, 0) at the top left; row
    labels in column -1.  Use Axes.table to make one."""

    codes = {"best": 0, "upper right": 1, "upper left": 2, "lower left": 3, "lower right": 4, "center left": 5,
             "center right": 6, "lower center": 7, "upper center": 8, "center": 9, "top right": 10, "top left": 11,
             "bottom left": 12, "bottom right": 13, "right": 14, "left": 15, "top": 16, "bottom": 17}
    FONTSIZE = 10
    AXESPAD = 0.02

    def __init__(self, ax, loc=None, bbox=None, **kwargs):
        if isinstance(loc, str):
            if loc not in self.codes:
                raise ValueError("Unrecognized location %r. Valid locations are\n\t%s" % (loc, "\n\t".join(self.codes)))
            loc = self.codes[loc]
        self._axes, self._loc, self._bbox = ax, loc, bbox
        ax._unstale()  # (an autoscale asked for is made, as matplotlib's Table reads the view)
        self._cells, self._edges, self._autoColumns, self._autoFontsize = {}, None, [], True
        self._label, self._visible = "", True
        self.set(**kwargs)

    def set(self, **kwargs):
        known = {"agg_filter", "alpha", "animated", "clip_box", "clip_on", "clip_path", "figure", "gid", "in_layout",
                 "mouseover", "path_effects", "picker", "rasterized", "sketch_params", "snap", "transform", "url",
                 "zorder"}
        for k, v in kwargs.items():
            if k in ("fontsize", "label", "visible"):
                getattr(self, "set_" + k)(v)
            elif k in known:
                raise NotImplementedError("Table's %s= is not in Sagebrush yet" % k)
            else:
                raise AttributeError("Table.set() got an unexpected keyword argument %r" % k)

    @property
    def edges(self):
        """The visible_edges of cells add_cell makes from now on."""
        return self._edges

    @edges.setter
    def edges(self, value):
        self._edges = value

    def __setitem__(self, position, cell):
        if not isinstance(cell, Cell):
            # Matplotlib's wording: None as None, a builtin type by its name, any other by module and qualified
            # name, each put through format() (so a module name's own __format__ is used)
            tp = type(cell)
            name = ("None" if cell is None else tp.__qualname__ if tp.__module__ == "builtins"
                    else "{}.{}".format(tp.__module__, tp.__qualname__))
            raise TypeError("'cell' must be an instance of matplotlib.table.Cell, not a %s" % name)
        row, col = position
        self._cells[row, col] = cell

    def __getitem__(self, position):
        return self._cells[position]

    def add_cell(self, row, col, *args, **kwargs):
        """A new Cell at (row, col) (Cell's arguments, its xy (0, 0)), returned."""
        cell = Cell((0, 0), *args, visible_edges=self._edges, **kwargs)
        self[row, col] = cell
        return cell

    def get_celld(self):
        """The cells, a dict {(row, column): Cell} (the table's own)."""
        return self._cells

    def get_children(self):
        return list(self._cells.values())

    def get_label(self):
        return self._label

    def set_label(self, s):
        self._label = "" if s is None else str(s)

    def get_visible(self):
        return self._visible

    def set_visible(self, b):
        self._visible = bool(b)

    def get_alpha(self):
        return None

    def auto_set_font_size(self, value=True):
        """Shrink the font when drawn until each text fits its cell (on by default)."""
        self._autoFontsize = value

    def auto_set_column_width(self, col):
        """Columns col (an int or a sequence of them) made as wide as their texts when drawn."""
        self._autoColumns.extend(col if hasattr(col, "__iter__") and not isinstance(col, str) else [col])

    def set_fontsize(self, size):
        """The cells' font size in points (shrunk when drawn unless auto_set_font_size(False))."""
        for cell in self._cells.values():
            cell.set_fontsize(size)

    def scale(self, xscale, yscale):
        """Column widths times xscale, row heights times yscale."""
        for c in self._cells.values():
            c.set_width(c.get_width() * xscale)
            c.set_height(c.get_height() * yscale)

    # ------------------------------------------------------------ layout
    def _trans(self):
        # (transAxes and its inverse, in display pixels, as matplotlib computes them for the figure's dpi)
        f = self._axes.figure
        fw, fh = f._size[0] * f.dpi, f._size[1] * f.dpi
        p = self._axes._active_position()
        x0, y0 = float(p.x0) * fw, float(p.y0) * fh
        w, h = float(p.x1) * fw - x0, float(p.y1) * fh - y0
        iw, ih = 1 / w, 1 / h
        return w, h, x0, y0, iw, ih, -(x0 * iw), -(y0 * ih)

    def _approx_text_height(self):
        import numpy as np
        f = self._axes.figure
        return np.float64(self.FONTSIZE / 72.0 * f.dpi / self._trans()[1] * 1.2)

    def _auto_set_column_width(self, col, dpi, iw, ix=0.0):
        cells = [cell for key, cell in self._cells.items() if key[1] == col]
        max_width = max((cell.get_required_width(dpi, iw, ix) for cell in cells), default=0)
        for cell in cells:
            cell.set_width(max_width)

    def _auto_set_font_size(self, dpi, iw, ix=0.0):
        if len(self._cells) == 0:
            return
        fontsize = next(iter(self._cells.values())).get_fontsize()
        for key, cell in self._cells.items():
            if key[1] in self._autoColumns:
                continue
            fontsize = min(fontsize, cell.auto_set_font_size(dpi, iw, ix))
        for cell in self._cells.values():
            cell.set_fontsize(fontsize)

    def _grid_bbox(self, T):
        # (the cells' box (rows and columns not negative), out to pixels and back, as matplotlib's window extents)
        import numpy as np
        w, h, x0, y0, iw, ih, ix, iy = T
        xs, ys = [], []
        for (row, col), c in self._cells.items():
            if row < 0 or col < 0:
                continue
            x, y = float(c.get_x()), float(c.get_y())
            a, e = w * ((x + float(c.get_width())) - x), w * x + x0
            d, g = h * ((y + float(c.get_height())) - y), h * y + y0
            xs += [0 * a + e, a + e]
            ys += [0 * d + g, d + g]
        L, R = iw * min(xs) + ix, iw * max(xs) + ix
        B, U = ih * min(ys) + iy, ih * max(ys) + iy
        return np.float64(L), np.float64(B), np.float64(R - L), np.float64(U - B)

    def _positions(self):
        widths, heights = {}, {}
        for (row, col), c in self._cells.items():
            heights[row] = max(heights.get(row, 0.0), c.get_height())
            widths[col] = max(widths.get(col, 0.0), c.get_width())
        xpos, lefts = 0, {}
        for col in sorted(widths):
            lefts[col] = xpos
            xpos += widths[col]
        ypos, bottoms = 0, {}
        for row in sorted(heights, reverse=True):
            bottoms[row] = ypos
            ypos += heights[row]
        for (row, col), c in self._cells.items():
            c.set_x(lefts[col])
            c.set_y(bottoms[row])

    def _update_positions(self):
        if not self._cells:
            return
        T = self._trans()
        dpi, iw, ix = self._axes.figure.dpi, T[4], T[6]
        for col in self._autoColumns:
            self._auto_set_column_width(col, dpi, iw, ix)
        if self._autoFontsize:
            self._auto_set_font_size(dpi, iw, ix)
        self._positions()
        l, b, w, h = self._grid_bbox(T)
        if self._bbox is not None:
            rl, rb, rw, rh = self._bbox.bounds if hasattr(self._bbox, "bounds") else self._bbox
            self.scale(rw / w, rh / h)
            ox, oy = rl - l, rb - b
            self._positions()
        else:
            P, code = self.AXESPAD, self._loc
            cx, cy = (0.5 - w / 2) - l, (0.5 - h / 2) - b
            right, top = -w - l - P + 1, -h - b - P + 1
            ox = {0: right, 1: right, 2: P - l, 3: P - l, 4: right, 5: P - l, 6: right, 10: 1 - l, 11: -l - w,
                  12: -l - w, 13: 1 - l, 14: 1 - l, 15: -l - w}.get(code, cx)
            oy = {0: top, 1: top, 2: top, 3: P - b, 4: P - b, 7: P - b, 8: top, 10: 1 - b, 11: 1 - b, 12: -b - h,
                  13: -b - h, 16: 1 - b, 17: -b - h}.get(code, cy)
        for c in self._cells.values():
            c.set_x(c.get_x() + ox)
            c.set_y(c.get_y() + oy)
        for c in self._cells.values():
            c._set_text_position(T)  # (where it is drawn, in display pixels, as matplotlib's draw sets it)

    def __repr__(self):
        return "<matplotlib.table.Table object at 0x%x>" % (id(self) & 0xffffffffffff)


class _TablePrim(Primitive):
    """the table as the Axes draws it: in axes coordinates, not clipped, no data limits"""
    kind = "table"

    def __init__(self, table):
        # (under the Axes' other artists, matplotlib's zorder 0, unless the table's is set)
        super().__init__(clip=False, under=True, zorder=table._zorder)
        self.table, table._prim = table, self

    def legend(self):
        return None

    def svg(self, P):
        t = self.table
        if not t._visible:
            return ""
        t._update_positions()
        from matplotlib.colors import to_rgba
        dpi = t._axes.figure.dpi
        out = []
        for key in sorted(t._cells):  # (in order of their keys, as matplotlib draws them)
            c = t._cells[key]
            x, y, w, h = (float(v) for v in (c.get_x(), c.get_y(), c.get_width(), c.get_height()))
            # (the cell's path, its hidden edges moves: filled as matplotlib fills it, the pieces each closed, a
            # piece that is a line or a point nothing)
            path = c.get_path()
            d = "".join("Z" if code == 79 else "%s%s %s" % ("M" if code == 1 else "L", _fmt(P.left + (x + u * w) * P.w),
                                                            _fmt(P.top + (1 - (y + v * h)) * P.h))
                        for (u, v), code in zip(path.vertices.tolist(), path.codes.tolist()))
            face, edge = c.get_facecolor(), c.get_edgecolor()
            fill = ' fill="%s"%s' % (_esc(to_color(face[:3])), ' fill-opacity="%s"' % _fmt(face[3]) if face[3] < 1 else "") \
                if c.get_fill() and face[3] > 0 else ' fill="none"'
            stroke = ' stroke="%s" stroke-width="%s"%s' % (
                _esc(to_color(edge[:3])), _fmt(c.get_linewidth()),
                ' stroke-opacity="%s"' % _fmt(edge[3]) if edge[3] < 1 else "") \
                if c.visible_edges and edge[3] > 0 and c.get_linewidth() > 0 else ""
            if fill != ' fill="none"' or stroke:
                out.append('<path d="%s"%s%s/>' % (d, fill, stroke))
            tx = c.get_text()
            if tx.get_visible() and tx.get_text():
                _check_size(tx.get_fontsize(), dpi)
                ha = tx.get_horizontalalignment()
                X, Y, W, H = P.left + min(x, x + w) * P.w, P.top + (1 - max(y, y + h)) * P.h, abs(w) * P.w, abs(h) * P.h
                px = {"left": X + c.PAD * W, "right": X + W * (1 - c.PAD)}.get(ha, X + W / 2)
                va = tx.get_verticalalignment()
                py = {"top": Y + H * c.PAD, "bottom": Y + H * (1 - c.PAD)}.get(va, Y + H / 2)
                rgba = to_rgba(tx.get_color())
                prim = _TextPrim(tx.get_text(), 0, 0, fontsize=tx.get_fontsize() * 100 / 72, color=to_color(rgba[:3]),
                                 horizontal_alignment=ha, vertical_alignment="center" if va == "center_baseline" else va,
                                 weight="bold" if tx._bold() else None)
                svg = prim._svg_at(P, (px, py))
                out.append(svg if rgba[3] >= 1 else '<g fill-opacity="%s">%s</g>' % (_fmt(rgba[3]), svg))
        return "".join(out)

    def describe(self):
        return "table of %d cells" % len(self.table._cells)


def table(ax, cellText=None, cellColours=None, cellLoc="right", colWidths=None, rowLabels=None, rowColours=None,
          rowLoc="left", colLabels=None, colColours=None, colLoc="center", loc="bottom", bbox=None, edges="closed",
          **kwargs):
    """A table on ax (Axes.table): cellText and/or cellColours, rectangular
    lists of rows; colWidths in axes units (1 / ncols each by default); row
    and column labels, their colours and alignments; placed by loc (one of
    Table.codes) or in bbox [xmin, ymin, width, height]; edges the cells'
    visible edges.  Returns the Table."""
    if cellColours is None and cellText is None:
        raise ValueError('At least one argument from "cellColours" or "cellText" must be provided to create a table.')
    if cellText is None:
        cellText = [[""] * len(cellColours[0])] * len(cellColours)
    import sys
    pd = sys.modules.get("pandas")
    if isinstance(getattr(pd, "DataFrame", None), type) and isinstance(cellText, pd.DataFrame):
        # (a pandas DataFrame: its values, its columns the column labels and its index the row labels)
        if rowLabels is not None:
            raise ValueError("rowLabels cannot be used alongside Pandas DataFrame")
        if colLabels is not None:
            raise ValueError("colLabels cannot be used alongside Pandas DataFrame")
        df, rowLabels, colLabels = cellText, list(cellText.index), list(cellText.columns)
        try:
            cellText = df.values
        except NotImplementedError:
            # (columns of several dtypes, an object array in pandas: each value as its column has it)
            cols = [df.iloc[:, j].tolist() for j in range(df.shape[1])]
            dtypes = [df.iloc[:, j].dtype for j in range(df.shape[1])]

            def unit(dt):
                # (a column's datetime64 unit as pandas' values see it, else None: a categorical counts as its
                # categories' dtype)
                cats = getattr(dt, "categories", None)
                if cats is not None:
                    dt = cats.dtype
                return getattr(dt, "unit", None) if getattr(dt, "kind", None) == "M" else None
            units = [unit(dt) for dt in dtypes]
            if len(dtypes) > 1 and getattr(dtypes[0], "categories", None) is not None and all(dt == dtypes[0] for dt in dtypes):
                units = [None]  # (columns all of one categorical dtype: an object array of its values in pandas)
            if cols and None not in units:
                # (only datetime64 columns: pandas' values are a datetime64 array at the finest unit, each
                # cell NumPy's str of its element, '2026-01-01T00:00:00.000000' for us, 'NaT' for a missing one)
                digits = max({"s": 0, "ms": 3, "us": 6, "ns": 9}[u] for u in units)
                def iso(t):
                    if t is pd.NaT or t is None or t != t:
                        return "NaT"
                    frac = "%06d%03d" % (t.microsecond, getattr(t, "nanosecond", 0))
                    return t.strftime("%Y-%m-%dT%H:%M:%S") + ("." + frac[:digits] if digits else "")
                cols = [[iso(t) for t in c] for c in cols]
            cellText = [[c[i] for c in cols] for i in range(df.shape[0])]
    rows, cols = len(cellText), len(cellText[0])
    for row in cellText:
        if len(row) != cols:
            raise ValueError("Each row in 'cellText' must have %d columns" % cols)
    if cellColours is not None:
        if len(cellColours) != rows:
            raise ValueError("'cellColours' must have %d rows" % rows)
        for row in cellColours:
            if len(row) != cols:
                raise ValueError("Each row in 'cellColours' must have %d columns" % cols)
    else:
        cellColours = [["w"] * cols] * rows
    if colWidths is None:
        colWidths = [1.0 / cols] * cols
    rowLabelWidth = 0
    if rowLabels is None:
        if rowColours is not None:
            rowLabels, rowLabelWidth = [""] * rows, colWidths[0]
    elif rowColours is None:
        rowColours = ["w"] * rows
    if rowLabels is not None and len(rowLabels) != rows:
        raise ValueError("'rowLabels' must be of length %d" % rows)
    offset = 1
    if colLabels is None:
        if colColours is not None:
            colLabels = [""] * cols
        else:
            offset = 0
    elif colColours is None:
        colColours = ["w"] * cols
    t = Table(ax, loc, bbox, **kwargs)
    t.edges = edges
    height = t._approx_text_height()
    for row in range(rows):
        for col in range(cols):
            t.add_cell(row + offset, col, width=colWidths[col], height=height, text=cellText[row][col],
                       facecolor=cellColours[row][col], loc=cellLoc)
    if colLabels is not None:
        for col in range(cols):
            t.add_cell(0, col, width=colWidths[col], height=height, text=colLabels[col], facecolor=colColours[col],
                       loc=colLoc)
    if rowLabels is not None:
        for row in range(rows):
            t.add_cell(row + offset, -1, width=rowLabelWidth or 1e-15, height=height, text=rowLabels[row],
                       facecolor=rowColours[row], loc=rowLoc)
        if rowLabelWidth == 0:
            t.auto_set_column_width(-1)
    if "fontsize" in kwargs:
        t.set_fontsize(kwargs["fontsize"])  # (once the cells are there, as matplotlib's)
    ax.add_table(t)
    return t


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
