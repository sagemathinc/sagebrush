"""A3's str() (design/rill.md §4): the compact display of a vector, factor, list or data frame, as R 4.5.3 prints
it (rill-tests/str/).  The layout was observed from the oracle, and these counts fitted to it:

- a number vector shows its first 10 values when each of them that isn't NA is 0 or between 1e-10 and 1e10 and
  equal to itself at 3 significant digits, else its first 5, written together to 3 significant digits with
  trailing zeros dropped ((1:10) + 0.25 shows 5: 10.25 needs 4); an integer vector its first 10; a logical vector
  its first 6;
- a character vector at the top shows its values while their widths (quoted, plus one space each) total at most
  the line's width (options("width")) less 5 and less its words before them ("chr [1:26] ", "Named chr [1:26] "):
  64 for 10 to 99 values at the default width of 80, 58 when named; and always the first.  Inside a list or data
  frame, and as an attribute (its names), it shows its first 4;
- a factor shows its next level while the levels before it, each its width plus 3, total less than 14, and its
  first 10 codes.

A list or data frame is walked with an explicit stack: nesting can be as deep as the evaluator allows (§8.4).
"""

import math

from . import fmt, mem
from .eval import NotSupported, RError
from .values import MISSING, NULL, PLAIN_MATCH, Lang, RList, RVector, has_class

TYPE = {"integer": "int", "double": "num", "character": "chr", "logical": "logi", "complex": "cplx"}
SHOWN = {"integer": 10, "double": 10, "logical": 6, "complex": 3}
# (a number vector shows SHOWN's 10 only when its first 10 values are short at 3 significant digits, else this many)
SHOWN_LONG = 5
# (the default line width, as options("width") has it)
WIDTH = 80
LEVEL_BUDGET = 14
# a character vector inside a list or data frame shows this many values, whatever their widths; a list shows this
# many elements, then a line saying the rest are left out
NESTED_STRINGS = 4
LIST_SHOWN = 99
# bounds the reservation uses before any line is built: a number, integer or logical shown is at most VALUE_WIDTH
# characters, a line's words around its values (type, extent, "Named", the names attribute's lead) at most
# LINE_WORDS, and an escaped character at most ESCAPED (\U0010ffff)
VALUE_WIDTH = 24
LINE_WORDS = 64
ESCAPED = 10


def _factors():
    from . import factors
    return factors


def _frames():
    from . import frames
    return frames


def _drop0(s):
    """R's drop0trailing: trailing zeros after a decimal point go, and the point with them ("1.50" 1.5, "2.00" 2)."""
    if "." not in s:
        return s
    mant, e, exp = s.partition("e")
    mant = mant.rstrip("0").rstrip(".")
    return mant + (e + exp if e else "")


def _numbers(vals, scipen, digits=3):
    """Numbers as str writes them (R 4.5.3): formatted together at 3 significant digits (digits), then each trimmed; in
    fixed notation their trailing zeros dropped, in scientific notation kept, and a value whose exponent is 0
    written without it when it has decimals ("1.00e+00" 1.00, "2e+00" as it is)."""
    strs = [s.strip() for s in fmt.format_real(vals, digits, scipen)]
    if not any("e" in s for s in strs if s not in ("Inf", "-Inf", "NaN", "NA")):
        return [_drop0(s) for s in strs]
    return [s[:-4] if s.endswith("e+00") and "." in s else s for s in strs]


def _complexes(vals, scipen, digits=3):
    """Complex numbers as str writes them (R 4.5.3): their real parts written together as _numbers writes numbers,
    and their imaginary parts' magnitudes likewise, each value the two joined with its imaginary part's sign and "i"
    ("1.23e-03+1i 1.00e+02+0.5i 0.00+3i"); NA for one with a missing part, as R prints it."""
    from .values import cplx_parts
    parts = [cplx_parts(z) for z in vals]
    present = [(a, b) for a, b in parts if a is not None and b is not None]
    re = iter(_numbers([a for a, _ in present], scipen, digits))
    # (the imaginary parts written by their magnitudes, each sign apart: R 4.5.3 chooses fixed or scientific notation
    # for them unsigned, str(c(-6+89031.2749i, -6511-2.1144i)) writing 8.90e+04i and 2.11e+00i)
    im = iter(_numbers([abs(b) for _, b in present], scipen, digits))
    out = []
    for a, b in parts:
        if a is None or b is None:
            out.append("NA")
            continue
        r, i = next(re), next(im)
        out.append(r + ("-" if b < 0 or (b == 0 and math.copysign(1, b) < 0) else "+") + i + "i")
    return out


def _short(vals, digits=3):
    """Whether each of these numbers that isn't NA is 0, or between 1e-10 and 1e10 and the same at 3 significant
    digits (R 4.5.3's str shows 10 of a vector whose first 10 are, else 5).  The same: up to 9e-16 of the number.  str()
    took a difference of 8.998e-16 of the number, and not one of 9.001e-16 (rill-tests/str/test_21.R, near-*)."""
    for e in vals:
        if e is None or e != e:
            continue
        a = abs(e)
        if a == 0:
            continue
        if not (1e-10 < a < 1e10) or abs(a - float("%.*g" % (digits, a))) > 9e-16 * a:
            return False
    return True


# a string whose quoted form is longer than this shows its first STRING_KEPT characters, quoted, then
# "| __truncated__": 128 characters in all, as R 4.5.3's str() shows it (its nchar.max)
STRING_MAX = 128
STRING_KEPT = 111
# (the fewest columns a truncated string takes: its kept characters are 1 or 2 columns each, so they take at least
# STRING_KEPT - 1, and the quotes and "| __truncated__" take 17 more)
TRUNCATED_MIN = STRING_KEPT - 1 + 17


def _quoted(e):
    """A string quoted as str() shows it; wider than STRING_MAX (display width, so zero-width marks count none), its
    first characters up to STRING_KEPT wide, then '"| __truncated__'."""
    if e is None:
        return "NA"
    body = fmt.escape_string(e)
    if fmt.width(body) + 2 <= STRING_MAX:
        return '"' + body + '"'
    kept, w = [], 0
    for ch in body:
        cw = fmt.width(ch)
        if w + cw > STRING_KEPT:
            break
        kept.append(ch)
        w += cw
    return '"' + "".join(kept) + '"| __truncated__'


def _clipped(text):
    """Numbers' text joined by spaces, as str() shows it: past STRING_MAX characters (a large scipen's fixed notation),
    its first ones and "| __truncated__", STRING_MAX in all (R 4.5.3)."""
    cut = "| __truncated__"
    return text if len(text) <= STRING_MAX else text[:STRING_MAX - len(cut)] + cut


def _chr_budget(n, named, width):
    """The widths a top-level character vector's values may take: the line's width less 5 and less the words before
    them ("chr [1:n] ", with "Named " before those when it has names), as R 4.5.3 fits them (rill-tests/str/)."""
    words = ("Named " if named else "") + ("chr [1:%d] " % n if n > 1 else "chr ")
    return width - 5 - len(words)


def _values(v, nested, scipen, budget=None, digits=3):
    """The values str shows of an atomic vector, as one string, " ..." after it when some are left out.  Inside a
    list or data frame, or as an attribute, a character vector shows its first 4; at the top, its values while they
    fit the budget (_chr_budget; a value too long for what is left isn't escaped at all).  Numbers are written together, each then trimmed."""
    n = len(v.data)
    t = v.type
    if t == "character":
        if nested:
            out = [_quoted(e) for e in v.data[:NESTED_STRINGS]]
        else:
            out, used = [], 0
            for e in v.data:
                # (its escaped width is at least its own display width, combining marks counting none, and the
                # quotes, or TRUNCATED_MIN when it is cut: past the budget, it isn't shown, and isn't escaped)
                if out and e is not None and used + min(fmt.width(e) + 2, TRUNCATED_MIN) + 1 > budget:
                    break
                s = _quoted(e)
                w = fmt.width(s) + 1
                if out and used + w > budget:
                    break
                out.append(s)
                used += w
        return " ".join(out) + (" ..." if len(out) < n else "")
    k = min(n, SHOWN[t])
    if t == "complex":
        return _clipped(" ".join(_complexes(v.data[:k], scipen, digits))) + (" ..." if k < n else "")
    if t == "double" and not _short(v.data[:k], digits):
        k = min(n, SHOWN_LONG)
    head = RVector(t, v.data[:k])
    if t == "double":
        strs = _numbers(head.data, scipen, digits)
    else:
        strs = [s.strip() for s in fmt.format_elements(head, False)]
    return _clipped(" ".join(strs)) + (" ..." if k < n else "")


def _date_line(v, in_df, depth, width):
    """A Date vector's line and its names line.  At the top it shows the dates whose widths, a space each, total at
    most the line's width less 10 (16 with names); inside a list or data frame one more for each 19 columns, of at
    most 4: none below 54 columns at the first level, 2 from 73, 3 from 92, 4 from 111, 3 columns later a level (fitted
    to R 4.5.3 over widths 15 to 260, rill-tests/str/); at the top always the first."""
    from .dates import as_character
    n = len(v.data)
    if v.type != "double" or set(v.attrs) - {"names", "class"} or list(v.attrs["class"].data) != ["Date"]:
        raise NotSupported("str() of a Date of this kind")
    names = v.attrs.get("names")
    if not n:
        if names is not None:
            raise NotSupported("str() of an empty Date with names")
        return "'Date' num" + (" " if in_df else "(0) "), []
    if depth:
        k = max(0, min(NESTED_STRINGS, (width - 32 - 3 * depth) // 19))
        shown = as_character(RVector("double", v.data[:k], {"class": v.attrs["class"]})).data
    else:
        shown, used = [], 0
        for s in as_character(RVector("double", v.data[:width], {"class": v.attrs["class"]})).data:
            used += 3 if s is None else len(s) + 3
            if shown and used > width - (10 if names is None else 16):
                break
            shown.append(s)
    line = "Date%s, format: %s%s" % ("" if in_df else "[1:%d]" % n, " ".join("NA" if s is None else '"%s"' % s for s in shown),
                                     " ..." if len(shown) < n else "")
    if names is None:
        return line, []
    return line, [_names_lead(depth) + '(*, "names")=' + _values(RVector("character", names.data), True, 0)]


def _dim_line(v, depth, scipen, width):
    """The line of a matrix, an array or a table, its extents where a vector's length goes, and its dimnames' lines."""
    if set(v.attrs) - {"dim", "dimnames", "class"} or "class" in v.attrs and list(v.attrs["class"].data) != ["table"]:
        raise NotSupported("str() of an array with other attributes")
    dim = v.attrs["dim"].data
    if 0 in dim or dim == [1] or v.type not in TYPE:
        raise NotSupported("str() of an array of this shape or kind")
    size = "[1:%d(1d)] " % dim[0] if len(dim) == 1 else "[%s] " % ", ".join("1" if d == 1 else "1:%d" % d for d in dim)
    lead = ("'table' " if "class" in v.attrs else "") + TYPE[v.type] + " " + size
    line = lead + _values(RVector(v.type, v.data), depth > 0, scipen, width - 5 - len(lead))
    dn = v.attrs.get("dimnames")
    if dn is None:
        return line, []
    tags = list(dn.attrs["names"].data) if dn.attrs and "names" in dn.attrs else [""] * len(dn.data)
    if None in tags:
        raise NotSupported("str() of an array whose dimnames' names are missing")
    wide = max(_name_width(t) for t in tags)
    after = [_names_lead(depth) + '(*, "dimnames")=List of %d' % len(dn.data)]
    for t, part in zip(tags, dn.data):
        text = "NULL" if part is NULL else _vector_line(part, False, 1, scipen, width)[0]
        after.append("  " + ".. " * depth + "..$ " + t + " " * (wide - _name_width(t)) + ": " + text)
    return line, after


def _names_lead(depth):
    """The lead of a value's names line: at the top " - attr", nested "  ..- attr", "  .. ..- attr", ..."""
    return " - attr" if depth == 0 else "  " + ".. " * (depth - 1) + "..- attr"


def _vector_line(v, in_df, depth, scipen, width=WIDTH, attribute=False, digits=3):
    """The line of an atomic vector without its leading space ("num [1:3] 1.5 2 3"), and the lines after it.  An
    attribute's values (its names) are shown as a nested vector's are, whatever the depth."""
    t = TYPE.get(v.type)
    if t is None:
        raise NotSupported("str() of a %s vector" % v.type)
    n = len(v.data)
    names = v.attrs.get("names") if v.attrs else None
    if v.attrs and set(v.attrs) == {"class", "units"} and list(v.attrs["class"].data) == ["difftime"]:
        # (its first 4 numbers as as.character() writes them, then its unit, R 4.5.3)
        from .base import coerce
        if v.type != "double" or not n:
            raise NotSupported("str() of an empty time difference")
        text = " ".join("NA" if s is None else s for s in coerce(RVector("double", v.data[:4]), "character"))
        size = "" if n == 1 else " " if in_df else " [1:%d]" % n
        text = _clipped(text)
        unit, _ = _vector_line(RVector("character", v.attrs["units"].data), False, depth, scipen, attribute=True)
        return "'difftime' num%s %s%s" % (size, text, " ..." if n > 4 else ""), \
            [_names_lead(depth) + '(*, "units")= ' + unit]
    if v.attrs and "dim" in v.attrs:
        return _dim_line(v, depth, scipen, width)
    if v.attrs and has_class(v, "Date"):
        return _date_line(v, in_df, depth, width)
    matched = bool(v.attrs) and set(v.attrs) == PLAIN_MATCH and not in_df
    if v.attrs and set(v.attrs) != {"names"} and not matched:
        raise NotSupported("str() of a vector with attributes other than names")
    nested = depth > 0 or attribute or in_df
    budget = _chr_budget(n, names is not None, width)
    if in_df:
        line = t + (" " if n > 1 else "") + " " + (_values(v, nested, scipen, budget, digits) if n else "")
    elif n == 0:
        line = t + "(0) "
    elif n == 1:
        line = t + " " + _values(v, nested, scipen, budget, digits)
    else:
        line = t + " [1:%d] " % n + _values(v, nested, scipen, budget, digits)
    after = []
    if names is not None:
        line = "Named " + line
        after.append(_names_line(names, depth, scipen))
    if matched:
        # (regexpr()'s and gregexpr()'s value: a line for each of its attributes, R 4.5.3, rill-tests/attr/)
        after.extend(_attribute_line(k, a, depth, scipen) for k, a in v.attrs.items())
    return line, after


def _names_line(names, depth, scipen):
    """The names attribute's line: its first 4 names, at any depth, as R shows an attribute's strings."""
    return _attribute_line("names", names, depth, scipen)


def _attribute_line(name, value, depth, scipen):
    line, _ = _vector_line(RVector(value.type, value.data), False, depth, scipen, attribute=True)
    return _names_lead(depth) + '(*, "%s")= ' % name + line


def _factor_line(f):
    fa = _factors()
    lev = fa.levels_of(f)
    ordered = "ordered" in f.attrs["class"].data
    sep = "<" if ordered else ","
    shown, used = [], 0
    for l in lev:
        if shown and used >= LEVEL_BUDGET:
            break
        q = _quoted(l)
        shown.append(q)
        # (each level counts its escaped width and its quotes and separator)
        used += fmt.width(q) + 1
    levels = sep.join(shown) + (sep + ".." if len(shown) < len(lev) else "")
    k = len(lev)
    codes = f.data[:10]
    cs = " ".join("NA" if c is None else str(c) for c in codes) + (" ..." if len(f.data) > 10 else "")
    head = "%s w/ %d level%s" % ("Ord.factor" if ordered else "Factor", k, "" if k == 1 else "s")
    return head + (" " + levels if k else "") + ": " + cs


def _df_header(df):
    k = len(df.data)
    n = _frames().nrow_of(df)
    return "'data.frame':\t%d obs. of  %d variable%s%s" % (n, k, "" if k == 1 else "s", ":" if k else "")


def str_lines(x, scipen=0, width=WIDTH):
    """str(x)'s lines."""
    fa, fr = _factors(), _frames()
    out = []
    # each frame: (value, prefix of its own line, its depth, whether it is a data frame's column)
    stack = [(x, " ", 0, False, True)]
    while stack:
        v, prefix, depth, in_df, top = stack.pop()
        if v is _TRUNCATED:
            out.append(prefix)
            continue
        if v is NULL:
            out.append(prefix + "NULL")
        elif fr.is_df(v):
            # (at the top a header of its own; nested, right after its tag, its columns then shown as a list's elements
            # are: "int [1:2] 1 2", not "int  1 2", R 4.5.3)
            kind = list(v.attrs["class"].data)
            if kind == ["tbl_df", "tbl", "data.frame"]:
                # (a tibble, its columns shown as a list's elements are, R 4.5.3 with tibble 3.3)
                out.append("%stibble [%d \u00d7 %d] (S3: tbl_df/tbl/data.frame)" %
                           ("" if top else prefix + " ", fr.nrow_of(v), len(v.data)))
                if not v.data:
                    out.append(" Named list()")
                _push_children(stack, v, depth + 1, False)
                continue
            if kind != ["data.frame"]:
                raise NotSupported("str() of a data frame of class %s" % kind[0])
            out.append(("" if top else prefix) + _df_header(v))
            extra = [k for k in v.attrs if k not in ("names", "class", "row.names")]
            if extra:
                # (the attributes follow the columns: na.omit()'s, R 4.5.3)
                if set(extra) - {"na.action", "out.attrs"} or not top or len(extra) > 1:
                    raise NotSupported("str() of a data frame with other attributes")
                own = v.attrs[extra[0]]
                if extra == ["out.attrs"]:
                    # (expand.grid()'s, a list, each line one level in)
                    first, *rest = str_lines(own, scipen, width)
                    after = ["  .." + line[1:] for line in rest]
                    first = " - attr(*, \"out.attrs\")=" + first
                elif has_class(own, "omit"):
                    bare = RVector(own.type, own.data, {k: a for k, a in own.attrs.items() if k != "class"} or None)
                    first, after = _vector_line(bare, False, 1, scipen, width)
                    first = " - attr(*, \"na.action\")= 'omit' " + first
                else:
                    raise NotSupported("str() of a data frame with this na.action")
                stack.append((_TRUNCATED, "\n".join([first] + after), depth, in_df, False))
            _push_children(stack, v, depth + 1, top)
        elif isinstance(v, RList):
            if v.attrs and set(v.attrs) != {"names"}:
                raise NotSupported("str() of a list with attributes other than names")
            if not v.data:
                # (an empty list with a names attribute, even a zero-length one, is "Named list()", R 4.5.3:
                # str(Filter(is.numeric, list(a = "x"))), at the top or nested)
                word = " Named list()" if v.attrs and "names" in v.attrs else " list()"
                out.append(word if top else prefix + word)
                continue
            out.append(("" if top else prefix) + "List of %d" % len(v.data))
            _push_children(stack, v, depth + 1, False)
        elif fa.is_factor(v):
            out.append(prefix + _factor_line(v))
            names = v.attrs.get("names")
            if names is not None:
                out.append(_names_line(names, depth, scipen))
        elif isinstance(v, RVector):
            line, after = _vector_line(v, in_df, depth, scipen, width)
            out.append(prefix + line)
            out.extend(after)
        elif isinstance(v, Lang) and not v.attrs and len(fmt.deparse(v, scipen)) <= 50:
            # (a longer call is cut to the width in a way not checked here)
            out.append(prefix + "language " + fmt.deparse(v, scipen))
        else:
            raise NotSupported("str() of this kind of value")
    return out


# (the line after a list's 99th element when it has more)
_TRUNCATED = object()


def _name_width(nm):
    return 2 if nm is None else fmt.width(nm) if nm.isalnum() and nm.isascii() else fmt.width(fmt.escape_string(nm, ""))


def _push_children(stack, lst, depth, in_df):
    names = lst.attrs.get("names").data if lst.attrs and lst.attrs.get("names") is not None else [""] * len(lst.data)
    # (padded to the widest of all the names, those past LIST_SHOWN too, each as wide as its escapes, "a\\n" 3, though it
    # is written raw, R 4.5.3)
    w = max((_name_width(nm) for nm in names), default=0)
    names = ["NA" if nm is None else nm for nm in names[:LIST_SHOWN]]
    lead = " " + " .." * (depth - 1) + "$ "
    if len(lst.data) > LIST_SHOWN:
        stack.append((_TRUNCATED, "  " + ".. " * (depth - 1) + "[list output truncated]", depth, in_df, False))
    for nm, e in reversed(list(zip(names, lst.data[:LIST_SHOWN]))):
        tag = lead + nm + " " * (w - _name_width(nm)) + ":"
        # (a vector's or factor's line begins with a space after the colon; a list's or data frame's doesn't)
        nested = isinstance(e, RList)
        stack.append((e, tag if nested else tag + " ", depth, in_df, False))


def _string_bound(v, nested, budget=WIDTH):
    """The characters a character vector's shown values take at most: nested, its first 4, escaped; at the top, the
    budget and each value the budget may admit (the first always), escaped."""
    if nested:
        return sum(1 + (_shown_bound(e) if e is not None else 2) for e in v.data[:NESTED_STRINGS]) + 4
    # (at the top, every value the budget's loop may escape: it runs as _values does, but on each value's own display
    # width, never more than its escaped width, so it stops no sooner and its values include all those escaped; each
    # counts its whole escaped length, which a zero-width string's marks can make far longer than its width)
    chars, used = max(budget, 0) + 4, 0
    for k, e in enumerate(v.data):
        w = 3 if e is None else min(fmt.width(e) + 2, TRUNCATED_MIN) + 1
        if k and used + w > budget:
            break
        chars += 2 if e is None else _shown_bound(e)
        used += w
    return chars


def _shown_bound(e):
    """The characters a string's shown form takes at most: its quotes and escapes, and the "| __truncated__" a
    string that may be wider than STRING_MAX gets (never escaped first: a bound is taken before anything is built)."""
    n = 2 + ESCAPED * len(e)
    return n + 15 if n > STRING_MAX else n


def _names_bound(v, depth):
    """A names line at most (its lead is indented by depth), or 0 without names."""
    names = v.attrs.get("names") if v.attrs else None
    # (an attribute's strings: its first 4, at any depth)
    return 0 if names is None else 3 * depth + LINE_WORDS + _string_bound(names, True)


def _vector_bound(v, depth, scipen, width=WIDTH):
    """A vector's line and its names line, at most (lines, characters).  A number's width grows with scipen, which
    writes large and small ones in full."""
    if v.type == "character":
        # (at the top, its own budget: the width less the words before its values, as _values uses it)
        names = v.attrs.get("names") if v.attrs else None
        chars = LINE_WORDS + _string_bound(v, depth > 0, _chr_budget(len(v.data), names is not None, width))
    else:
        chars = LINE_WORDS + SHOWN.get(v.type, 0) * (VALUE_WIDTH + min(max(scipen, 0), 400) + 1)
    extra = _names_bound(v, depth)
    dn = v.attrs.get("dimnames") if v.attrs else None
    if dn is not None:
        # (its dimnames' lines, each its first 4 names)
        titles = dn.attrs["names"].data if dn.attrs and "names" in dn.attrs else ()
        extra += (3 * depth + 2 * LINE_WORDS) * (len(dn.data) + 1) + sum(
            _string_bound(p, True) for p in dn.data if p is not NULL) + len(dn.data) * ESCAPED * max(
                (len(t) for t in titles if t is not None), default=0)
        return 2 + len(dn.data), chars + extra
    if v.attrs and "class" in v.attrs:
        # (a Date's: at the top as many as fit the line)
        chars += width + VALUE_WIDTH
    if v.attrs and "match.length" in v.attrs:
        # (the lines of regexpr()'s attributes)
        for a in v.attrs.values():
            chars += 3 * depth + _vector_bound(RVector(a.type, a.data), 1, scipen, width)[1]
        return 1 + len(v.attrs), chars + extra
    return (2 if extra else 1), chars + extra


def _factor_bound(f, depth):
    """A factor's line at most: the levels shown (while the ones before total under the budget, so at most the
    budget and the last one shown) and its first 10 codes; and its names line (lines, characters)."""
    lev = _factors().levels_of(f)
    chars, used = LINE_WORDS, 0
    for l in lev:
        if chars > LINE_WORDS and used >= LEVEL_BUDGET:
            break
        chars += 3 + ESCAPED * len(l or "NA")
        used += fmt.width(l) + 3 if l is not None else 3
    extra = _names_bound(f, depth)
    return (2 if extra else 1), chars + 10 * (VALUE_WIDTH + 1) + extra


def str_need(x, scipen=0, width=WIDTH):
    """str(x)'s lines and characters at most, in running scalars, walking x as str_lines does but holding only a
    (list, next element) pair per level of nesting."""
    fa, fr = _factors(), _frames()
    lines, chars = 0, 0
    # (each entry: a value, or a (list, next element) pair, with its depth)
    walk = [(x, 0)]
    while walk:
        v, depth = walk.pop()
        if isinstance(v, tuple):
            lst, k = v
            if k >= len(lst.data) or k >= LIST_SHOWN:
                if k == LIST_SHOWN and len(lst.data) > LIST_SHOWN:
                    # (the line saying the rest are left out)
                    lines, chars = lines + 1, chars + 3 * depth + LINE_WORDS
                continue
            walk.append(((lst, k + 1), depth))
            names = lst.attrs.get("names").data if lst.attrs and lst.attrs.get("names") is not None else None
            tag = 3 * depth + 4 + (fmt.width(names[k]) if names and names[k] is not None else 0)
            chars += tag
            walk.append((lst.data[k], depth))
            continue
        if v is NULL:
            lines, chars = lines + 1, chars + 8
        elif fr.is_df(v) or isinstance(v, RList):
            lines, chars = lines + 1, chars + LINE_WORDS
            names = v.attrs.get("names").data if v.attrs and v.attrs.get("names") is not None else None
            # (the tags are padded to the widest name at this level)
            shown = min(len(v.data), LIST_SHOWN)
            chars += shown * max((ESCAPED * len(nm) for nm in names if nm is not None), default=0) if names else 0
            walk.append(((v, 0), depth + 1))
        elif fa.is_factor(v):
            n, c = _factor_bound(v, depth)
            lines, chars = lines + n, chars + c
        elif isinstance(v, RVector):
            n, c = _vector_bound(v, depth, scipen, width)
            lines, chars = lines + n, chars + c
        else:
            lines, chars = lines + 1, chars + LINE_WORDS
    return lines, chars


def str_(sess, call, args):
    """str(object): its lines, then invisible NULL.  The object is the argument named so or else the first one;
    without one it is R's error, named for str.default."""
    sess.digits_set = True
    x = next((v for name, v in args if name == "object"), MISSING)
    if x is MISSING:
        raise RError('argument "object" is missing, with no default', call)
    if len(args) != 1:
        raise NotSupported("str() with arguments other than its object")
    scipen = sess.options["scipen"]
    # (max() then compares a number at str()'s 3 digits: vec/test_84 text-after-str)
    sess.printed_options.add((3, scipen))
    width = sess.options["width"]
    lines_most, chars_most = str_need(x, scipen, width)
    # (every line, bounded before any is built)
    with mem.reserve(lines_most, "character", extra_bytes=2 * chars_most):
        lines = str_lines(x, scipen, width)
        for s in lines:
            sess.write_out(s + "\n")
    sess.visible = False
    return NULL


ENTRIES = {"str": str_}
