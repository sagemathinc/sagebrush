"""A value as a notebook shows it (the Jupyter kernel), as IRkernel shows R's: a data frame as its table in HTML,
Markdown, LaTeX and text, and a list as its text without print()'s last blank line (and, when its items are
scalars, as HTML, Markdown and LaTeX lists).

Loaded only when a notebook cell's value is shown (lib/_rill/__init__.py _show): no other path imports it, so it
is in a lazy group, not Rill's start.  The layouts were fitted to IRkernel 1.3.2's output (repr 1.1.7, R 4.3.3) for
synthetic values, its output only (rill-tests/irdisplay).

bundle(sess, v) -> {mime: text}, or None when v isn't a kind shown this way (the caller prints it as before).
"""

from . import fmt
from .frames import is_df, nrow_of, _is_auto_rows, _factors
from .values import NULL, RList, RVector

# (the rows and columns shown before a long or wide frame is cut: the first and last half of each)
MAX_ROWS, MAX_COLS = 60, 20
VDOTS, HDOTS = "\u22ee", "\u22ef"
TIMES = "\u00d7"


class _Bundle:
    """What the host shows (_graphics.host_display): the value's MIME bundle."""

    def __init__(self, data):
        self.data = data

    def _repr_mimebundle_(self, include=None, exclude=None):
        return dict(self.data)

    def __repr__(self):
        return self.data.get("text/plain", "")


def display(sess, v):
    """Show v to the host as IRkernel would; False if v isn't a kind this shows (the caller prints it)."""
    data = bundle(sess, v)
    if data is None:
        return False
    import _graphics
    _graphics.host_display(_Bundle(data))
    return True


def bundle(sess, v):
    if is_df(v):
        return _frame_bundle(v, _opts(sess))
    if isinstance(v, RList) and _plain_list(v):
        return _list_bundle(sess, v)
    return None


def _opts(sess):
    return fmt.Options(sess.options["digits"], sess.options["scipen"], sess.options["width"])


# ------------------------------------------------------------------ data frames

def _type(col):
    """The column's type as the table's second header row names it."""
    if _factors().is_factor(col):
        return "fct"
    return {"integer": "int", "double": "dbl", "character": "chr", "logical": "lgl"}.get(col.type)


def _supported(df):
    for col in df.data:
        f = _factors()
        if f.is_factor(col):
            continue
        if not isinstance(col, RVector) or _type(col) is None or (col.attrs and set(col.attrs) - {"names"}):
            return False
    return True


def _cells(col, rows, opts):
    """The cells of these rows as (text, rich) pairs, laid out as format() lays out the column: numbers and
    logicals right-justified to their common width, strings left-justified (padded on the right), NA as NA.  The
    text form is the string escaped as print() escapes it (a backslash doubled, a tab \\t), and the width is the
    escaped one; the rich form (HTML, Markdown, LaTeX) is the string itself with the same padding."""
    f = _factors()
    if f.is_factor(col) or col.type == "character":
        raw = f.labels_of(col) if f.is_factor(col) else col.data
        cells = ["NA" if raw[r] is None else raw[r] for r in rows]
        esc = [fmt.escape_string(s, "") for s in cells]
        w = max([fmt.width(e) for e in esc], default=0)
        return [(e + " " * (w - fmt.width(e)), s + " " * (w - fmt.width(e))) for s, e in zip(cells, esc)]
    cells = fmt.format_elements(RVector(col.type, [col.data[r] for r in rows]), False, opts)
    w = max([fmt.width(s) for s in cells], default=0)
    return [(fmt._pad(s, w, False),) * 2 for s in cells]


def _cut(n, most):
    """The indices shown of n, and where the cut goes (None: all shown)."""
    if n <= most:
        return [list(range(n))], None
    half = most // 2
    return [list(range(half)), list(range(n - half, n))], half


def _frame_bundle(df, opts):
    n, k = nrow_of(df), len(df.data)
    if k == 0 and n == 0:
        return {"text/plain": "<0 x 0 matrix>", "text/html": "", "text/markdown": "", "text/latex": ""}
    if k == 0 or not _supported(df):
        return None
    names = list(df.attrs["names"].data)
    rn_all = [str(s) for s in df.attrs["row.names"].data]
    show_rn = n > 0 and not _is_auto_rows(df.attrs["row.names"])
    row_blocks, _ = _cut(n, MAX_ROWS)
    col_blocks, _ = _cut(k, MAX_COLS)
    # (the columns shown, with the cut column between the halves; each column's cells per row block, the cut row
    # between the blocks)
    cols = []  # (name, type, cells) with None for the cut column
    for bi, block in enumerate(col_blocks):
        if bi:
            cols.append(None)
        for j in block:
            col = df.data[j]
            cells = []
            for ri, rows in enumerate(row_blocks):
                if ri:
                    cells.append((VDOTS, VDOTS))
                cells += _cells(col, rows, opts)
            cols.append((names[j], _type(col), cells))
    rn = []
    for ri, rows in enumerate(row_blocks):
        if ri:
            rn.append(VDOTS)
        rn += [rn_all[r] for r in rows]
    nshown = len(rn)
    cut_cell = lambda r: VDOTS if rn[r] == VDOTS and len(row_blocks) > 1 else HDOTS
    def cell(c, r, rich=True):
        return cut_cell(r) if c is None else c[2][r][1 if rich else 0]
    def name(c):
        return HDOTS if c is None else c[0]
    def typ(c):
        return HDOTS if c is None else "<%s>" % c[1]
    caption = "A data.frame: %d %s %d" % (n, TIMES, k)
    return {
        "text/html": _html(caption, cols, rn, show_rn, nshown, cell, name, typ),
        "text/markdown": _markdown(caption, cols, rn, show_rn, nshown, cell, name, typ),
        "text/latex": _latex(caption, cols, rn, show_rn, nshown, cell, name, typ),
        "text/plain": _plain(cols, rn, nshown, cell, name),
    }


def _esc_html(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _html_cell(s):
    e = _esc_html(s)
    # (a cell the escaping changed that has a run of spaces keeps them: a pre-wrap span, as IRkernel's)
    if e != s and "  " in s:
        return "<span style=white-space:pre-wrap>%s</span>" % e
    return e


def _html(caption, cols, rn, show_rn, nshown, cell, name, typ):
    lead = "<th></th>" if show_rn else ""
    out = ['<table class="dataframe">\n<caption>%s</caption>\n<thead>\n' % caption]
    out.append("\t<tr>%s%s</tr>\n" % (lead, "".join("<th scope=col>%s</th>" % _esc_html(name(c)) for c in cols)))
    out.append("\t<tr>%s%s</tr>\n" % (lead, "".join("<th scope=col>%s</th>" % _esc_html(typ(c)) for c in cols)))
    out.append("</thead>\n<tbody>\n")
    for r in range(nshown):
        head = "<th scope=row>%s</th>" % _esc_html(rn[r]) if show_rn else ""
        out.append("\t<tr>%s%s</tr>\n" % (head, "".join("<td>%s</td>" % _html_cell(cell(c, r)) for c in cols)))
    out.append("</tbody>\n</table>\n")
    return "".join(out)


def _markdown(caption, cols, rn, show_rn, nshown, cell, name, typ):
    head = (["<!--/-->"] if show_rn else []) + ["%s %s" % (_esc_html(name(c)), _esc_html(typ(c))) for c in cols]
    out = ["\n%s\n\n" % caption, "| %s |\n" % " | ".join(head), "|%s|\n" % "|".join(["---"] * len(head))]
    for r in range(nshown):
        # (an empty cell, or only spaces, as an empty comment: Markdown would drop the cell)
        row = ([_esc_html(rn[r])] if show_rn else []) + [_esc_html(cell(c, r)) if cell(c, r).strip() else "<!---->" for c in cols]
        out.append("| %s |\n" % " | ".join(row))
    out.append("\n")
    return "".join(out)


_LATEX = {"&": "\\&", "%": "\\%", "$": "\\$", "#": "\\#", "_": "\\_", "{": "\\{", "}": "\\}",
          "|": "\\textbar{}", "~": "\\textasciitilde{}", "^": "\\textasciicircum{}", "\\": "\\textbackslash{}"}


def _esc_latex(s):
    return "".join(_LATEX.get(ch, ch) for ch in s)


def _latex(caption, cols, rn, show_rn, nshown, cell, name, typ):
    spec = ("r|" if show_rn else "") + "l" * len(cols)
    names = ([""] if show_rn else []) + [_esc_latex(name(c)) for c in cols]
    types = ([""] if show_rn else []) + [typ(c) for c in cols]
    out = ["%s\n\\begin{tabular}{%s}\n" % (caption, spec), " %s\\\\\n" % " & ".join(names), " %s\\\\\n" % " & ".join(types), "\\hline\n"]
    for r in range(nshown):
        cells = [_esc_latex(cell(c, r)) for c in cols]
        out.append("\t%s\\\\\n" % (_esc_latex(rn[r]) + " & " + " & ".join(cells) if show_rn else " " + " & ".join(cells)))
    out.append("\\end{tabular}\n")
    return "".join(out)


def _plain(cols, rn, nshown, cell, name):
    if nshown == 0:
        return "    " + "".join(" " + name(c) for c in cols)
    rw = max([fmt.width(s) for s in rn] + [0])
    ws = [max([fmt.width(name(c))] + [fmt.width(cell(c, r, False)) for r in range(nshown)]) for c in cols]
    lines = [" " * rw + "".join(" " + fmt._pad(name(c), w, True) for c, w in zip(cols, ws))]
    for r in range(nshown):
        lines.append(fmt._pad(rn[r], rw, True) + "".join(" " + fmt._pad(cell(c, r, False), w, True) for c, w in zip(cols, ws)))
    return "\n".join(lines)


# ------------------------------------------------------------------ lists

def _plain_list(v):
    """A list shown this way: a plain list (only names among its attributes), not a data frame or another class."""
    return not v.attrs or set(v.attrs) == {"names"}


_STYLE = ("<style>\n.list-inline {list-style: none; margin:0; padding: 0}\n.list-inline>li {display: inline-block}\n"
          ".list-inline>li:not(:last-child)::after {content: \"\\00b7\"; padding: 0 .5ex}\n</style>\n")


_STYLE_DL = ("<style>\n.dl-inline {width: auto; margin:0; padding: 0}\n"
             ".dl-inline>dt, .dl-inline>dd {float: none; width: auto; display: inline-block}\n"
             ".dl-inline>dt::after {content: \":\\0020\"; padding-right: .5ex}\n"
             ".dl-inline>dt:not(:first-of-type) {padding-left: .5ex}\n</style>")


def _atoms(x):
    """A plain atomic vector's elements (and names, or None) as a list shows them: a string quoted '...', a
    missing element <NA>; None if x isn't one, or if a number's own text differs from its text in the vector
    (where they'd share a layout)."""
    if not isinstance(x, RVector) or x.type not in ("integer", "double", "character", "logical"):
        return None
    if x.attrs and set(x.attrs) != {"names"}:
        return None
    names = fmt.names_of(x)
    if x.type == "character":
        return ["<NA>" if e is None else "'%s'" % e for e in x.data], names
    own = ["<NA>" if e is None else fmt.format_elements(RVector(x.type, [e]), False)[0] for e in x.data]
    if x.type == "double" and [t.strip() for t in fmt.format_elements(RVector(x.type, [e for e in x.data if e is not None]), False)] != [t for t in own if t != "<NA>"]:
        return None
    return own, names


def _item(x):
    """One item of a list in its rich forms (html, markdown, latex), or None when it isn't one shown so."""
    if x is NULL:
        return ("NULL", "NULL", "NULL")
    a = _atoms(x)
    if a is not None:
        elems, names = a
        if not elems:
            return ("", "", "")
        if names is not None:
            if not all(names.data):
                return None
            ks = names.data
            return (_STYLE_DL + "<dl class=dl-inline>%s</dl>\n" % "".join("<dt>%s</dt><dd>%s</dd>" % (_esc_html(k), _esc_html(e)) for k, e in zip(ks, elems)),
                    "%s\n\n" % "".join("%s\n:   %s" % (_esc_html(k), _esc_html(e)) for k, e in zip(ks, elems)),
                    "\\begin{description*}\n%s\\end{description*}\n" % "".join("\\item[%s] %s\n" % (_esc_latex(k), _esc_latex(e)) for k, e in zip(ks, elems)))
        if len(elems) == 1:
            return (_esc_html(elems[0]), _esc_html(elems[0]), _esc_latex(elems[0]))
        return (_STYLE + "<ol class=list-inline>%s</ol>\n" % "".join("<li>%s</li>" % _esc_html(e) for e in elems),
                "%s\n\n\n" % "\n".join("%d. %s" % (i + 1, _esc_html(e)) for i, e in enumerate(elems)),
                "\\begin{enumerate*}\n%s\\end{enumerate*}\n" % "".join("\\item %s\n" % _esc_latex(e) for e in elems))
    if isinstance(x, RList) and _plain_list(x):
        return _inline(x)
    return None


def _inline(x):
    """A list of one named item: $name = its value, inline; else None."""
    names = fmt.names_of(x)
    if len(x.data) != 1 or names is None or not names.data[0] or x.data[0] is NULL:
        return None
    inner = _item(x.data[0])
    if inner is None:
        return None
    k = "$" + names.data[0]
    return ("<strong>%s</strong> = %s" % (_esc_html(k), inner[0]), "**%s** = %s" % (_esc_html(k), inner[1]),
            "\\textbf{%s} = %s" % (_esc_latex(k), inner[2]))


def _list_bundle(sess, v):
    out = []
    from .base import print_value
    saved = sess.write_out
    sess.write_out = out.append
    try:
        print_value(sess, v)
    finally:
        sess.write_out = saved
    text = "".join(out)
    # (print()'s text without its last line break: IRkernel's text of a list has no blank line after it)
    data = {"text/plain": text[:-1] if text.endswith("\n") else text}
    names = fmt.names_of(v)
    if not v.data:
        data.update({"text/html": "<ol>\n</ol>\n", "text/markdown": "\n\n", "text/latex": "\\begin{enumerate}\n\\end{enumerate}\n"})
        return data
    # (a list of one named NULL: IRkernel's rich forms of it aren't text; shown as text only)
    if len(v.data) == 1 and v.data[0] is NULL and names is not None:
        return data
    one = _inline(v)
    if one is not None:
        data.update({"text/html": one[0], "text/markdown": one[1], "text/latex": one[2]})
        return data
    items = [_item(x) for x in v.data]
    if any(i is None for i in items):
        return data
    if names is not None:
        keys = ["$" + k if k else "[[%d]]" % (n + 1) for n, k in enumerate(names.data)]
        tex = ["\\$" + _esc_latex(k) if k else "{[[%d]]}" % (n + 1) for n, k in enumerate(names.data)]
        data["text/html"] = "<dl>\n%s</dl>\n" % "".join("\t<dt>%s</dt>\n\t\t<dd>%s</dd>\n" % (_esc_html(k), i[0]) for k, i in zip(keys, items))
        data["text/markdown"] = "%s\n\n\n" % "\n".join("%s\n:   %s" % (_esc_html(k), i[1]) for k, i in zip(keys, items))
        data["text/latex"] = "\\begin{description}\n%s\\end{description}\n" % "".join("\\item[%s] %s\n" % (k, i[2]) for k, i in zip(tex, items))
    else:
        data["text/html"] = "<ol>\n%s</ol>\n" % "".join("\t<li>%s</li>\n" % i[0] for i in items)
        data["text/markdown"] = "%s\n\n\n" % "\n".join("%d. %s" % (n + 1, i[1]) for n, i in enumerate(items))
        data["text/latex"] = "\\begin{enumerate}\n%s\\end{enumerate}\n" % "".join("\\item %s\n" % i[2] for i in items)
    return data
