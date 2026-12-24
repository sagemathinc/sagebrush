"""Tibbles in Rill (design/rill.md §5.8, phase D): the tbl_df class, tibble(), as_tibble() and their printing.

Ported from pillar 1.11.1, MIT, Copyright (c) 2020 pillar authors: the decimal and scientific number layout
(pillar's R/sigfig.R, R/scientific.R, R/shaft-.R), the columns' widths and how they shrink to fit (R/ctl_colonnade.R,
R/ctl_new_pillar_list.R, R/title.R, R/type.R, R/shaft-simple.R, R/utils.R's str_trunc) and the header, body and
footer, without colour: Rill prints plain text, as pillar does when the terminal has no colours.  NOTICE.md carries
the licence.  tibble's behaviour (tibble(), as_tibble(), `[`) is implemented from its documentation and observed
output; no tibble source is ported.

Checked against R 4.5.3 with tibble 3.3.1 and pillar 1.11.1 as a black box (rill-tests/dplyr/).
"""

# Portions ported from pillar 1.11.1, Copyright (c) 2020 pillar authors, under the MIT License:
#
# Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
# documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
# rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
# persons to whom the Software is furnished to do so, subject to the following conditions:
#
# The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
# Software.
#
# THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
# WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
# COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
# OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

import math

from .stats import round_digits, signif_digits


def _signif(x, d):
    """R's signif(x, d) (its own rounding, not round()'s: signif(3.215, 3) is 3.22)."""
    from .mathfn import _signif1
    from .eval import NotSupported
    try:
        return _signif1(x, d)
    except NotSupported:
        return signif_digits(x, d)

SIGFIG = 3            # pillar.sigfig
MAX_DEC_WIDTH = 13    # pillar.max_dec_width
EPS_2 = 2 * 2.220446049250313e-16


# ---------------------------------------------------------------- numbers (pillar's R/sigfig.R)

def _finite(x):
    return x is not None and x == x and not math.isinf(x)


def _within_tolerance(x, y):
    """x and y equal up to two units in the last place (pillar's within_tolerance)."""
    if not (_finite(x) and _finite(y)) or x <= 0 or y <= 0:
        return x == y
    l2x, l2y = round(math.log2(x)), round(math.log2(y))
    if l2x != l2y:
        return False
    if x == y:
        return True
    if -l2x > 1023:
        # (R's 2^-l2x is Inf for a subnormal x, so a nonzero difference is Inf, never within)
        return False
    return abs((x - y) * 2.0 ** -l2x) <= EPS_2


def _exp_of(x):
    return math.floor(math.log10(x)) if _finite(x) and x != 0 else None


def _rhs_digits(xs, sigfig, offsets=None, is_int=False):
    """Digits after the point for each value (pillar's compute_rhs_digits)."""
    out = [0] * len(xs)
    if is_int or all(not _finite(x) or x == math.trunc(x) for x in xs):
        return out
    for i, x in enumerate(xs):
        e = _exp_of(x)
        if e is None:
            e = math.inf
        if e <= sigfig:
            out[i] = sigfig - 1 - e
    off = offsets or [0.0] * len(xs)
    for i, x in enumerate(xs):
        while out[i] > 0:
            # (R's 10^k is Inf past the doubles, which ends the search as a non-finite value does: 1e-320's)
            if out[i] - 1 > 308:
                break
            val = (x + off[i]) * 10.0 ** (out[i] - 1)
            if _finite(val) and _within_tolerance(val, float(round_digits(val, 0))):
                out[i] -= 1
            else:
                break
    return [max(int(d), 0) if d != math.inf else 0 for d in out]


def _min_sigfig(x):
    return math.floor(math.log10(x)) + 1 if _finite(x) and x != 0 else None


def _exp_display(x, sigfig):
    """The decimal exponent shown in scientific notation (pillar's compute_exp_display)."""
    if not _finite(x) or x == 0:
        return None
    offset = math.log1p(-5 * 10.0 ** (-sigfig - 1)) / math.log(10)
    return math.floor(math.log10(x) - offset)


def _fmt_whole(v):
    """format(lhs, scientific = FALSE) of a whole number: its digits."""
    return "%.0f" % v


class Split:
    """One column's numbers split for display (pillar's split_decimal)."""

    def __init__(self, xs, sigfig, sci=False, is_int=False):
        self.n = len(xs)
        self.num = [_finite(x) for x in xs]
        self.neg = [x is not None and x == x and x < 0 for x in xs]
        mnt = [abs(x) if x is not None and x == x else x for x in xs]
        if sci:
            self.exp = [(_exp_display(m, sigfig) if self.num[i] else None) for i, m in enumerate(mnt)]
            mnt = [(10.0 ** (math.log10(m) - self.exp[i]) if self.num[i] and m != 0 and self.exp[i] is not None else m)
                   for i, m in enumerate(mnt)]
        else:
            self.exp = [None] * self.n
        self.sci = sci
        mins = [_min_sigfig(m) for m in mnt]
        round_mnt = []
        for i, m in enumerate(mnt):
            if not self.num[i]:
                round_mnt.append(m)
            else:
                d = max(sigfig, mins[i]) if mins[i] is not None else sigfig
                round_mnt.append(_signif(m, d))
        self.rhs_digits = _rhs_digits(mnt, sigfig, is_int=is_int)
        self.lhs_num = [math.trunc(r) if self.num[i] else None for i, r in enumerate(round_mnt)]
        self.rhs = [(round_mnt[i] - self.lhs_num[i]) if self.num[i] else None for i in range(self.n)]
        self.dec = list(self.num)
        for i in range(self.n):
            if not self.num[i]:
                continue
            whole = self.lhs_num[i] * 10.0 ** (self.exp[i] or 0)
            if mnt[i] == 0 or (self.rhs[i] == 0 and _within_tolerance(whole, abs(xs[i]))):
                self.dec[i] = False
        self.lhs = []
        for i, x in enumerate(xs):
            if self.num[i]:
                self.lhs.append(_fmt_whole(self.lhs_num[i]))
            elif x is None:
                self.lhs.append("NA")
            elif x != x:
                self.lhs.append("NaN")
            else:
                self.lhs.append("Inf")
        self.lhs_zero = [self.num[i] and self.lhs_num[i] == 0 for i in range(self.n)]

    def width(self):
        exps = [e for e in self.exp if e is not None]
        exp_digits = 0
        if exps:
            exp_digits = (1 if any(e < 0 for e in exps) else 0) + max(2 + math.trunc(math.log10(max(abs(e) for e in exps) + 0.5)), 0)
        lhs_w = max([(1 if self.neg[i] else 0) + len(self.lhs[i]) for i in range(self.n)] or [0])
        return lhs_w + (1 if any(self.dec) else 0) + max(self.rhs_digits + [0]) + exp_digits

    def strings(self):
        """Each value's text, right-aligned to the column's width (pillar's assemble_decimal, no colour)."""
        any_dec = any(self.dec)
        rhs_w = max(self.rhs_digits + [0])
        out = []
        for i in range(self.n):
            s = ("-" if self.neg[i] else "") + self.lhs[i]
            if any_dec:
                s += "." if self.dec[i] else " "
            if self.dec[i]:
                d = self.rhs_digits[i]
                v = self.rhs[i] * 10.0 ** d
                r = "%.0f" % abs(round_digits(v, 0))
                if r == "0":
                    r = ""
                r = "0" * max(0, d - len(r)) + r
                s += r.ljust(rhs_w)
            else:
                # (the digits' place kept blank even when no value has a point: 1e-320's "1   e-320")
                s += " " * rhs_w
            out.append(s)
        if self.sci:
            exps = [e for e in self.exp if e is not None]
            if exps:
                neg = any(e < 0 for e in exps)
                digits = [str(abs(e)) if e is not None else "" for e in self.exp]
                dw = max(len(d) for d in digits)
                for i, e in enumerate(self.exp):
                    if e is None:
                        out[i] += " " * (1 + (1 if neg else 0) + dw)
                    else:
                        sign = ("-" if e < 0 else "+") if neg else ""
                        out[i] += "e" + sign + digits[i].rjust(dw)
        w = max([len(s) for s in out] or [0])
        return [s.rjust(w) for s in out]


def format_numbers(xs, is_int=False, sigfig=SIGFIG):
    """A numeric column's cells: decimal notation, or scientific when decimal would be wider than 13 characters
    (pillar_shaft_number's notation "fit")."""
    dec = Split(xs, sigfig, is_int=is_int)
    if dec.width() <= MAX_DEC_WIDTH:
        return dec.strings()
    return Split(xs, sigfig, sci=True, is_int=is_int).strings()


# ---------------------------------------------------------------- columns (pillar's R/shaft-.R, R/title.R, R/type.R)

MIN_PILLAR_WIDTH = 5      # pillar's MIN_PILLAR_WIDTH: the type line's minimum
MIN_TITLE_CHARS = 20      # pillar.min_title_chars
MIN_CHARS = 3             # pillar.min_chars
ELLIPSIS = "…"
PRINT_MAX = 20            # pillar.print_max: more rows than this show only PRINT_MIN
PRINT_MIN = 10
INFO = "ℹ"


def _extent(s):
    from .fmt import width
    return width(s)


def _trunc(s, w):
    """str_trunc(s, w) at the back: s, or its first w - 1 characters and an ellipsis."""
    if _extent(s) <= w:
        return s
    out, used = [], 0
    for ch in s:
        cw = _extent(ch)
        if used + cw > w - 1:
            break
        out.append(ch)
        used += cw
    return "".join(out) + ELLIPSIS


def tick(name):
    """A column name as pillar shows it: backquoted unless syntactic (tick_if_needed)."""
    from .fmt import syntactic
    return name if syntactic(name) else "`" + name.replace("`", "\\`") + "`"


class Pillar:
    """One column: its title, its type and its cells, with its preferred and minimum widths."""

    def __init__(self, title, type_, cells=None, align="left", shaft_width=None, shaft_min=None, numbers=None):
        self.title = title
        self.type = type_
        self.cells = cells
        self.align = align
        self.numbers = numbers          # (dec Split or None, sci Split) for a numeric column
        tw = _extent(title) if title else 0
        self.title_min = min(tw, MIN_TITLE_CHARS)
        self.type_w = max(_extent("<%s>" % type_), MIN_PILLAR_WIDTH) if type_ is not None else 0
        self.shaft_w = shaft_width
        self.shaft_min = shaft_min
        self.width = max(tw, self.type_w, shaft_width)
        self.min_width = max(self.title_min, MIN_PILLAR_WIDTH if type_ is not None else 0, shaft_min)
        self.title_w = tw
        self.na = "NA"

    def format(self, w):
        """Its lines (title, type, cells) at width w, aligned to their common extent."""
        lines = []
        if self.title is not None:
            lines.append(_trunc(self.title, w))
        if self.type is not None:
            t = self.type
            if w - 2 < _extent(t):
                t = t[:max(w - 2, 0)]
            lines.append("<%s>" % t)
        sw = min(w, self.shaft_w)
        if self.numbers is not None:
            dec, sci = self.numbers
            cells = dec.strings() if dec is not None and sw >= dec.width() else sci.strings()
        else:
            # (NA is filled in after shortening: "<NA>" is never cut, pillar's format.pillar_shaft_simple)
            cells = [_trunc(c, sw) if c is not None else self.na for c in self.cells]
        ext = max([_extent(s) for s in lines + cells] or [0])
        ext = min(ext, w)
        if self.align == "right":
            head = [" " * (ext - _extent(s)) + s for s in lines]
            body = [" " * (ext - _extent(s)) + s for s in cells]
        else:
            head = [s + " " * (ext - _extent(s)) for s in lines]
            body = [s + " " * (ext - _extent(s)) for s in cells]
        return ext, head, body


def _ambiguous(s):
    import re
    return re.search(r'^$|^ | $|\\|"', s) is not None


def string_pillar(title, type_, vals):
    """A character (or factor) column: its strings, quoted where ambiguous; NA as <NA>."""
    quote = any(v is not None and _ambiguous(v) for v in vals)
    cells = []
    for v in vals:
        if v is None:
            cells.append(None)
        elif quote:
            cells.append('"' + v.replace('"', '\\"') + '"')
        else:
            cells.append(v)
    shown = [c for c in cells if c is not None]
    width = max([_extent(c) for c in shown] or [0])
    if any(c is None for c in cells):
        width = max(width, 2)
    p = Pillar(title, type_, cells, "left", width, min(width, MIN_CHARS))
    p.na = " " * (1 if quote and width > 4 else 0) + "<NA>"
    return p


def simple_pillar(title, type_, cells, width, align="left"):
    return Pillar(title, type_, cells, align, width, width)


def number_pillar(title, type_, vals, is_int=False):
    dec = Split(vals, SIGFIG, is_int=is_int)
    sci = Split(vals, SIGFIG, sci=True, is_int=is_int)
    if dec.width() > MAX_DEC_WIDTH:
        dec = None
    w = dec.width() if dec is not None else sci.width()
    mins = [sci.width()] + ([dec.width()] if dec is not None else [])
    return Pillar(title, type_, None, "right", w, min(mins), numbers=(dec, sci))


# ---------------------------------------------------------------- the table (pillar's R/ctl_colonnade.R, R/tbl-format-*.R)

def colonnade(pillars, width, rowid_width):
    """The columns that fit in one tier of `width` and the width each gets: (shown [(pillar, w)], extra pillars).
    Columns are taken while their minimum widths fit; each then gets its preferred width, less what the columns
    after it need at their minimum (pillar's new_data_frame_pillar_list, distribute_pillars_rev)."""
    tier = width - rowid_width - 1
    shown = []
    remaining = tier
    for p in pillars:
        need = p.min_width + (1 if shown else 0)
        if need > remaining:
            break
        shown.append(p)
        remaining -= need
    extra = pillars[len(shown):]
    out, x = [], 0
    for i, p in enumerate(shown):
        later = sum(q.min_width + 1 for q in shown[i + 1:])
        allowance = tier - later - (x + 1 if x > 0 else 0)
        w = min(p.width, allowance)
        out.append((p, w))
        x = (x + 1 if x > 0 else 0) + w
    return out, extra


def wrap_footer(first, items, width):
    """The footer's list wrapped at width: the first line starts "# ℹ ...", the others "#   "."""
    # (word by word, the heading's words too, each item ("name <type>,") one unit: at width 20,
    # "# ℹ 2 more" / "#   variables:" / "#   klmnopqrst <int>,"; the last column stays free)
    words = first[2:].split(" ") + [item + ("," if k < len(items) - 1 else "") for k, item in enumerate(items)]
    lines, cur = [], "# " + words[0]
    for piece in words[1:]:
        if _extent(cur) + 1 + _extent(piece) >= width:
            lines.append(cur)
            cur = "#   " + piece
        else:
            cur = cur + " " + piece
    lines.append(cur)
    return lines


def format_table(pillars, nrow, width=80, header=None, extra_types=None):
    """A tibble's printed lines.  `pillars` hold only the rows to show (the first PRINT_MIN of more than PRINT_MAX);
    `nrow` is the table's row count; `header` the line(s) above the body (default "# A tibble: n × m")."""
    ncol = len(pillars)
    lines = list(header) if header is not None else ["# A tibble: %d × %d" % (nrow, ncol)]
    shown_rows = len(pillars[0].cells if pillars and pillars[0].cells is not None else
                     (pillars[0].numbers[1].lhs if pillars else []))
    if nrow == 0 or ncol == 0:
        if ncol:
            items = ["%s <%s>" % (p.title, p.type) for p in pillars]
            lines += wrap_footer("# %s %d variable%s:" % (INFO, ncol, "" if ncol == 1 else "s"), items, width)
        return lines
    rowid = [str(i + 1) for i in range(shown_rows)]
    rw = max(len(s) for s in rowid)
    shown, extra = colonnade(pillars, width, rw)
    parts = [p.format(w) for p, w in shown]
    head_n = len(parts[0][1]) if parts else 0
    for k in range(head_n):
        lines.append(" " * rw + " " + " ".join(part[1][k] for part in parts))
    for r in range(shown_rows):
        lines.append(rowid[r].rjust(rw) + " " + " ".join(part[2][r] for part in parts))
    hidden = nrow - shown_rows
    if hidden > 0:
        lines.append("# %s %d more row%s" % (INFO, hidden, "" if hidden == 1 else "s"))
    if extra:
        items = ["%s <%s>" % (p.title, p.type) for p in extra]
        n = len(extra)
        lines += wrap_footer("# %s %d more variable%s:" % (INFO, n, "" if n == 1 else "s"), items, width)
    return lines


# ---------------------------------------------------------------- Rill's values

TBL_CLASS = ("tbl_df", "tbl", "data.frame")


def is_tibble(v):
    from .values import RList
    c = v.attrs.get("class") if isinstance(v, RList) and v.attrs else None
    return c is not None and "tbl_df" in c.data


def _date_text(days):
    from .dates import _parts
    if days is None or days != days:
        return None
    d, year = _parts(days)
    return "%04d-%02d-%02d" % (year, d.month, d.day) if 0 <= year <= 9999 else "%d-%02d-%02d" % (year, d.month, d.day)


def type_sum(col):
    """pillar's type abbreviation of a column: dbl, int, chr, lgl, fct, ord, date, cpl, list."""
    from .values import RList, has_class
    from .factors import is_factor
    if isinstance(col, RList):
        return "list"
    if is_factor(col):
        return "ord" if has_class(col, "ordered") else "fct"
    if has_class(col, "Date"):
        return "date"
    if has_class(col, "difftime"):
        # (pillar's drtn column, its unit in each cell: not fitted)
        from .eval import NotSupported
        raise NotSupported("showing a time difference in a tibble or glimpse()")
    return {"double": "dbl", "integer": "int", "character": "chr", "logical": "lgl", "complex": "cpl"}.get(col.type)


def _list_cell(v):
    """A list column's cell: <type [length]>, pillar's obj_sum."""
    from .values import RList, RNull
    if isinstance(v, RNull) or v is None:
        return "<NULL>"
    t = type_sum(v) or "???"
    return "<%s [%d]>" % (t, len(v.data))


def pillar_for(name, col, rows):
    """The pillar of column `col` (its first `rows` values) titled `name`."""
    from .values import RList
    from .factors import labels_of
    title = tick(name)
    t = type_sum(col)
    if t is None:
        from .eval import NotSupported
        raise NotSupported("printing a tibble column of this type")
    if t == "list":
        cells = [_list_cell(v) for v in col.data[:rows]]
        return simple_pillar(title, t, cells, max([_extent(c) for c in cells] or [0]))
    vals = col.data[:rows]
    if t in ("dbl", "int"):
        return number_pillar(title, t, [None if v is None else float(v) for v in vals], is_int=(t == "int"))
    if t in ("fct", "ord"):
        return string_pillar(title, t, labels_of(col)[:rows])
    if t == "chr":
        return string_pillar(title, t, list(vals))
    if t == "lgl":
        return simple_pillar(title, t, ["NA" if v is None else ("TRUE" if v else "FALSE") for v in vals], 5)
    if t == "date":
        return simple_pillar(title, t, [_date_text(v) or "NA" for v in vals], 10)
    from .eval import NotSupported
    raise NotSupported("printing a tibble column of type " + t)


def tbl_lines(sess, df, header=None, width=None):
    from .frames import nrow_of
    n = nrow_of(df)
    names = df.attrs["names"].data
    rows = n if n <= PRINT_MAX else PRINT_MIN
    pillars = [pillar_for(nm, col, rows) for nm, col in zip(names, df.data)]
    if n == 0:
        # (without rows the names are listed as they are, not in backticks: "1 variable: a b <int>", pillar 1.11.1)
        for p, name in zip(pillars, names):
            p.title = name
    return format_table(pillars, n, sess.options["width"] if width is None else width, header)


def print_tbl_df(sess, call, args):
    """print.tbl_df(x, width = NULL, ...): the table, invisibly x; width, a whole number, in place of
    getOption("width")."""
    from .eval import NotSupported
    from .values import NULL, RVector
    df = next((a for name, a in args if name == "x"), None)
    if df is None:
        df = next(a for name, a in args if name is None)
    width = None
    for name, a in args:
        if name in (None, "x") and a is df:
            continue
        if name == "digits":
            # (print.tbl_df passes digits on through ..., where pillar doesn't read it: ignored, R 4.5.3)
            continue
        if name != "width":
            raise NotSupported("print() of a tibble with arguments other than width")
        if a is NULL:
            continue
        if not (isinstance(a, RVector) and a.type in ("double", "integer") and len(a.data) == 1 and a.data[0] is not None
                and 1 <= a.data[0] <= 10000 and a.data[0] == math.trunc(a.data[0])):
            raise NotSupported("print(width =) of a tibble other than one whole number")
        width = int(a.data[0])
    for line in tbl_lines(sess, df, header=tbl_header(df), width=width):
        sess.write_out(line + "\n")
    sess.visible = False
    return df


def big_mark(n):
    """A count as pillar writes it: 1,234,567."""
    return "{:,}".format(n)


def group_summary(df):
    """A grouped tibble's "g, h [k]" (its grouping variables and how many groups), or None."""
    cls = (df.attrs or {}).get("class")
    g = (df.attrs or {}).get("groups")
    if cls is None or "grouped_df" not in cls.data or g is None:
        return None
    names = [k for k in g.attrs["names"].data if k != ".rows"]
    return "%s [%s]" % (", ".join(names), big_mark(len(g.data[-1].data)))


def tbl_header(df):
    """A tibble's lines above its body: "# A tibble: n × m", and a grouped tibble's "# Groups:   g [k]"."""
    from .frames import nrow_of
    lines = ["# A tibble: %s \u00d7 %s" % (big_mark(nrow_of(df)), big_mark(len(df.data)))]
    groups = group_summary(df)
    if groups is not None:
        lines.append("# Groups:   " + groups)
    return lines


def head_tbl_df(sess, call, args):
    """head.tbl_df: the rows a data frame's head() keeps, still a tibble with automatic row names, its columns'
    classes kept (a Date stays a Date) and a grouped tibble grouped again by its variables that are still columns,
    as tibble 3.3.1 and dplyr 1.2.1 give it.  x is named x or the first unnamed argument, n named n or the next."""
    return _kept_tibble(sess, call, args, False)


def tail_tbl_df(sess, call, args):
    """tail.tbl_df: as head.tbl_df, the last rows; numbered from 1, never by their place in x."""
    return _kept_tibble(sess, call, args, True)


def _kept_tibble(sess, call, args, tail):
    from .eval import NotSupported
    from . import frames
    from .values import RList, RVector
    named = [(n, v) for n, v in args if n is not None]
    unnamed = [v for n, v in args if n is None]
    if any(n not in ("x", "n") for n, _ in named):
        raise NotSupported("head()/tail() of a tibble with arguments other than x and n")
    d = dict(named)
    x = d["x"] if "x" in d else unnamed.pop(0)
    if "n" in d:
        n_arg = [d["n"]]
    else:
        n_arg = unnamed[:1]
    cols = list(zip(x.attrs["names"].data, x.data))
    # (a list or complex column: the data frame's head() as before, which Rill can print; a tibble of one it can't)
    cls = x.attrs.get("class")
    grouped = cls is not None and "grouped_df" in cls.data
    if any(isinstance(c, RList) or (isinstance(c, RVector) and c.type == "complex") for _, c in cols):
        out = (frames.tail if tail else frames.head)(sess, call, [(None, x)] + [(None, v) for v in n_arg])
        # (a grouped tibble stays grouped even here: its groups decide what summarise() gives)
        return _regrouped(x, out) if grouped else out
    n = frames._head_n([(None, x)] + [(None, v) for v in n_arg], call)[0]
    total = frames.nrow_of(x)
    k = frames._head_count(n, total, tail)
    from .dplyr.frame import take, tibble_of
    with frames._pick_reservation(x, k, len(x.data), (k, "integer"), (k, "integer")):
        rows = list(range(total - k, total)) if tail else list(range(k))
        out = tibble_of([(name, take(c, rows)) for name, c in cols], k)
    return _regrouped(x, out) if grouped else out


def _regrouped(x, out):
    """out grouped again by x's grouping variables that are still columns (g$a <- NULL leaves a's grouping behind)."""
    from .dplyr.groups import group_vars_of, regroup
    return regroup(out, [g for g in group_vars_of(x) if g in out.attrs["names"].data])


def _picked_names(sess, call, x, args):
    """The names of the columns x[...] takes, a column taken twice by its own name both times (tibble 3.3.1: names
    g and g for x[c("g", "g")], where a data frame makes g.1), or None where no name can repeat."""
    from .base import index
    from .eval import MISSING, NotSupported
    from .values import NULL, RVector
    old = x.attrs["names"].data
    by = [v for n, v in args[1:] if n != "drop"]
    if any(isinstance(v, RVector) and v.type == "double" and any(e is not None and e % 1 for e in v.data) for v in by):
        # (tibble's error: it takes whole numbers only)
        raise NotSupported("[ on a tibble with a subscript that isn't a whole number")
    j = by[min(len(by), 2) - 1] if by else MISSING
    if j is MISSING:
        return list(old) if len(set(old)) < len(old) else None
    if not isinstance(j, RVector) or j is NULL:
        return None
    if len(set(old)) == len(old) and (j.type == "logical" or len(set(j.data)) == len(j.data)):
        return None
    where = index(sess, call, [(None, RVector("integer", list(range(len(old))), {"names": x.attrs["names"]})), (None, j)])
    return [old[k] for k in where.data]


def index_tbl_df(sess, call, args):
    """`[.tbl_df`: a data frame's `[`, its result kept a tibble.  x[i, j] keeps even one column a tibble, as tibble
    3.3.1 does (a data frame's drop = TRUE default doesn't apply), unless drop = TRUE is given: then one column is
    given itself, and more stay a tibble, even of one row.  A grouped tibble's result is grouped again by its variables
    that are still columns, except with drop = TRUE (dplyr 1.2.1)."""
    from .base import index
    from .eval import RError
    from .frames import _auto_rows, is_df
    from .values import RList, RVector, lgl
    x, drop = args[0][1], False
    if sum(n == "drop" for n, _ in args[1:]) > 1:
        raise RError('formal argument "drop" matched by multiple actual arguments')  # (drop-tibble)
    if len([n for n, _ in args[1:] if n != "drop"]) >= 2:
        given = dict(args).get("drop")
        drop = isinstance(given, RVector) and given.type == "logical" and list(given.data) == [True]
        if given is None or drop:
            args = [(n, v) for n, v in args if n != "drop"] + [("drop", lgl([False]))]
    out = index(sess, call, args)
    if not is_df(out):
        return out
    if drop and len(out.data) == 1:
        return out.data[0]
    # (an own copy: x[] can be x itself)
    attrs = {k: v for k, v in out.attrs.items() if k != "groups"}
    names = _picked_names(sess, call, x, args)
    if names is not None:
        attrs["names"] = RVector("character", names)
    attrs["class"] = RVector("character", list(TBL_CLASS))
    attrs["row.names"] = _auto_rows(len(attrs["row.names"].data))
    grouped = not drop and "grouped_df" in x.attrs["class"].data
    out = RList(out.data, attrs)
    return _regrouped(x, out) if grouped else out
