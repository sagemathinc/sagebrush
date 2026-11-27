"""A3's str() (design/rill.md §4): the compact display of a vector, factor, list or data frame, as R 4.5.3 prints
it (rill-tests/str/).  The layout was observed from the oracle, and these counts fitted to it:

- a number vector shows its first 10 values, written together to 3 significant digits with trailing zeros
  dropped; an integer vector its first 10; a logical vector its first 6;
- a character vector shows its values while their widths (quoted, plus one space each) total at most 64, and
  always the first;
- a factor shows its next level while the levels before it, each its width plus 3, total less than 14, and its
  first 10 codes.

A list or data frame is walked with an explicit stack: nesting can be as deep as the evaluator allows (§8.4).
"""

from . import fmt, mem
from .eval import NotSupported
from .values import NULL, RList, RVector

TYPE = {"integer": "int", "double": "num", "character": "chr", "logical": "logi"}
SHOWN = {"integer": 10, "double": 10, "logical": 6}
CHR_BUDGET = 64
LEVEL_BUDGET = 14


def _factors():
    from . import factors
    return factors


def _frames():
    from . import frames
    return frames


def _drop0(s):
    """R's drop0trailing: trailing zeros after a decimal point go, and the point with them ("1.50" 1.5, "2.00" 2,
    "1.50e+06" 1.5e+06)."""
    if "." not in s:
        return s
    mant, e, exp = s.partition("e")
    mant = mant.rstrip("0").rstrip(".")
    return mant + (e + exp if e else "")


def _values(v):
    """The values str shows of an atomic vector, as one string, " ..." after it when some are left out."""
    n = len(v.data)
    t = v.type
    if t == "character":
        out, used = [], 0
        for e in v.data:
            s = "NA" if e is None else '"' + fmt.escape_string(e) + '"'
            w = fmt.width(s) + 1
            if out and used + w > CHR_BUDGET:
                break
            out.append(s)
            used += w
        return " ".join(out) + (" ..." if len(out) < n else "")
    k = min(n, SHOWN[t])
    head = RVector(t, v.data[:k])
    if t == "double":
        strs = [_drop0(s) for s in fmt.format_real(head.data, 3, 0)]
    else:
        strs = fmt.format_elements(head, False)
    return " ".join(strs) + (" ..." if k < n else "")


def _vector_line(v, in_df):
    """The line of an atomic vector without its leading space ("num [1:3] 1.5 2 3"), and the lines after it."""
    t = TYPE.get(v.type)
    if t is None:
        raise NotSupported("str() of a %s vector" % v.type)
    n = len(v.data)
    names = v.attrs.get("names") if v.attrs else None
    if v.attrs and set(v.attrs) != {"names"}:
        raise NotSupported("str() of a vector with attributes other than names")
    if in_df:
        line = t + (" " if n > 1 else "") + " " + (_values(v) if n else "")
    elif n == 0:
        line = t + "(0) "
    elif n == 1:
        line = t + " " + _values(v)
    else:
        line = t + " [1:%d] " % n + _values(v)
    after = []
    if names is not None:
        line = "Named " + line
        nm_line, _ = _vector_line(RVector("character", names.data), False)
        after.append(' - attr(*, "names")= ' + nm_line)
    return line, after


def _factor_line(f):
    fa = _factors()
    lev = fa.levels_of(f)
    ordered = "ordered" in f.attrs["class"].data
    shown, used = [], 0
    for l in lev:
        if shown and used >= LEVEL_BUDGET:
            break
        shown.append('"' + fmt.escape_string(l) + '"')
        used += fmt.width(l) + 3
    levels = ("<" if ordered else ",").join(shown) + (",.." if len(shown) < len(lev) else "")
    k = len(lev)
    codes = f.data[:10]
    cs = " ".join("NA" if c is None else str(c) for c in codes) + (" ..." if len(f.data) > 10 else "")
    head = "%s w/ %d level%s" % ("Ord.factor" if ordered else "Factor", k, "" if k == 1 else "s")
    return head + (" " + levels if k else "") + ": " + cs


def _df_header(df):
    k = len(df.data)
    n = _frames().nrow_of(df)
    return "'data.frame':\t%d obs. of  %d variable%s%s" % (n, k, "" if k == 1 else "s", ":" if k else "")


def str_lines(x):
    """str(x)'s lines."""
    fa, fr = _factors(), _frames()
    out = []
    # each frame: (value, prefix of its own line, its depth, whether it is a data frame's column)
    stack = [(x, " ", 0, False, True)]
    while stack:
        v, prefix, depth, in_df, top = stack.pop()
        if v is NULL:
            out.append(prefix + "NULL")
        elif fr.is_df(v):
            # (at the top a header of its own; nested, right after its tag)
            out.append(("" if top else prefix) + _df_header(v))
            _push_children(stack, v, depth + 1, True)
        elif isinstance(v, RList):
            if v.attrs and set(v.attrs) != {"names"}:
                raise NotSupported("str() of a list with attributes other than names")
            if not v.data:
                out.append(" list()" if top else prefix + " list()")
                continue
            out.append(("" if top else prefix) + "List of %d" % len(v.data))
            _push_children(stack, v, depth + 1, False)
        elif fa.is_factor(v):
            out.append(prefix + _factor_line(v))
        elif isinstance(v, RVector):
            line, after = _vector_line(v, in_df)
            out.append(prefix + line)
            out.extend(after)
        else:
            raise NotSupported("str() of this kind of value")
    return out


def _push_children(stack, lst, depth, in_df):
    names = lst.attrs.get("names").data if lst.attrs and lst.attrs.get("names") is not None else [""] * len(lst.data)
    names = ["" if nm is None else nm for nm in names]
    w = max((fmt.width(nm) for nm in names), default=0)
    lead = " " + " .." * (depth - 1) + "$ "
    for nm, e in reversed(list(zip(names, lst.data))):
        tag = lead + nm + " " * (w - fmt.width(nm)) + ":"
        # (a vector's or factor's line begins with a space after the colon; a list's or data frame's doesn't)
        nested = isinstance(e, RList)
        stack.append((e, tag if nested else tag + " ", depth, in_df, False))


def str_(sess, call, args):
    """str(object): its lines, then invisible NULL."""
    x = args[0][1]
    lines = str_lines(x)
    with mem.reserve(0, "character", extra_bytes=sum(len(s) for s in lines) * 2):
        for s in lines:
            sess.write_out(s + "\n")
    sess.visible = False
    return NULL
