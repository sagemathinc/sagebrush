"""matplotlib.table for sagebrush: Axes.table's Table of Cells, laid out
and drawn as matplotlib 3.11's (the cell positions to the last bit; the
automatic font size and row-label width from estimated text widths).

    import matplotlib.pyplot as plt
    fig, ax = plt.subplots()
    t = ax.table(cellText=[['1', '2'], ['3', '4']], colLabels=['a', 'b'], loc='center')
    t[1, 0].get_text().get_text()   # '1'
"""

from matplotlib.patches import Patch, Rectangle
from matplotlib.text import Text
from _graphics import Primitive, Text as _TextPrim, to_color, _fmt, _esc

_EDGES = {"open": "", "closed": "BRTL", "horizontal": "BT", "vertical": "RL"}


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


class Table:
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
            raise TypeError("Table cells must be Cell instances, not %s" % type(cell).__name__)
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

    def get_zorder(self):
        return 0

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
        p = self._axes.get_position()
        x0, y0 = float(p.x0) * fw, float(p.y0) * fh
        w, h = float(p.x1) * fw - x0, float(p.y1) * fh - y0
        iw, ih = 1 / w, 1 / h
        return w, h, x0, y0, iw, ih, -(x0 * iw), -(y0 * ih)

    def _approx_text_height(self):
        import numpy as np
        f = self._axes.figure
        return np.float64(self.FONTSIZE / 72.0 * f.dpi / self._trans()[1] * 1.2)

    def _text_px(self, cell):
        # (the text's width in pixels at the figure's dpi: 0.6 em a character, Sagebrush's estimate)
        s = cell.get_text().get_text()
        return 0.6 * cell.get_fontsize() / 72.0 * self._axes.figure.dpi * max((len(t) for t in s.split("\n")), default=0)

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
        w_px = T[0]
        for col in self._autoColumns:
            cells = [c for (r, k), c in self._cells.items() if k == col]
            need = max([self._text_px(c) / w_px / (1 - 2 * c.PAD) for c in cells], default=0.0)
            for c in cells:
                c.set_width(need)
        if self._autoFontsize:
            # (the smallest size at which every text fits its cell (columns sized to their texts aside), given to all)
            size = min(c.get_fontsize() for c in self._cells.values())
            for (r, k), c in self._cells.items():
                room = float(c.get_width()) * w_px * (1 - 2 * c.PAD)
                while k not in self._autoColumns and size > 1 and self._text_px(c) * size / c.get_fontsize() > room:
                    size -= 1
            self.set_fontsize(size)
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

    def __repr__(self):
        return "<matplotlib.table.Table object at 0x%x>" % (id(self) & 0xffffffffffff)


class _TablePrim(Primitive):
    """the table as the Axes draws it: in axes coordinates, not clipped, no data limits"""
    kind = "table"

    def __init__(self, table):
        super().__init__(clip=False)
        self.table = table

    def legend(self):
        return None

    def svg(self, P):
        t = self.table
        if not t._visible:
            return ""
        t._update_positions()
        out = []
        for c in t._cells.values():
            x, y, w, h = (float(v) for v in (c.get_x(), c.get_y(), c.get_width(), c.get_height()))
            X, Y, W, H = P.left + x * P.w, P.top + (1 - y - h) * P.h, w * P.w, h * P.h
            face = c.get_facecolor()
            if c.get_fill() and face[3] > 0:
                out.append('<rect x="%s" y="%s" width="%s" height="%s" fill="%s"%s/>' % (
                    _fmt(X), _fmt(Y), _fmt(W), _fmt(H), _esc(to_color(face[:3])),
                    ' fill-opacity="%s"' % _fmt(face[3]) if face[3] < 1 else ""))
            edge = c.get_edgecolor()
            corners = {"B": ((X, Y + H), (X + W, Y + H)), "R": ((X + W, Y + H), (X + W, Y)),
                       "T": ((X + W, Y), (X, Y)), "L": ((X, Y), (X, Y + H))}
            d = "".join("M%s %sL%s %s" % (_fmt(a[0]), _fmt(a[1]), _fmt(b[0]), _fmt(b[1]))
                        for e, (a, b) in corners.items() if e in c.visible_edges)
            if d and edge[3] > 0 and c.get_linewidth() > 0:
                out.append('<path d="%s" fill="none" stroke="%s" stroke-width="%s"%s/>' % (
                    d, _esc(to_color(edge[:3])), _fmt(c.get_linewidth()),
                    ' stroke-opacity="%s"' % _fmt(edge[3]) if edge[3] < 1 else ""))
            tx = c.get_text()
            if tx.get_visible() and tx.get_text():
                ha = tx.get_horizontalalignment()
                px = {"left": X + c.PAD * W, "right": X + W * (1 - c.PAD)}.get(ha, X + W / 2)
                va = tx.get_verticalalignment()
                py = {"top": Y + H * c.PAD, "bottom": Y + H * (1 - c.PAD)}.get(va, Y + H / 2)
                prim = _TextPrim(tx.get_text(), 0, 0, fontsize=tx.get_fontsize() * 100 / 72, color=to_color(tx.get_color()),
                                 horizontal_alignment=ha, vertical_alignment="center" if va == "center_baseline" else va)
                out.append(prim._svg_at(P, (px, py)))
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
    if type(cellText).__name__ == "DataFrame" and hasattr(cellText, "columns") and hasattr(cellText, "index"):
        # (a pandas DataFrame: its values, its columns the column labels and its index the row labels)
        if colLabels is not None:
            raise ValueError("colLabels cannot be used alongside Pandas DataFrame")
        if rowLabels is not None:
            raise ValueError("rowLabels cannot be used alongside Pandas DataFrame")
        colLabels, rowLabels, cellText = list(cellText.columns), list(cellText.index), cellText.values
    if cellText is None:
        cellText = [[""] * len(cellColours[0])] * len(cellColours)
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
    ax.add_table(t)
    return t
