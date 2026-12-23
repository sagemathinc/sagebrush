"""write.table(), write.csv() and write.csv2(), as R 4.5.3 gives them (rill-tests/writetab/, R as a black box; the manual's
page write.table).  Loaded at the first call of one.

- A data frame, a matrix, a vector, a factor, a Date, a table or a list of columns is written a row a line: strings in
  quotes (quote = TRUE, or the numbers of the columns to quote), a quote inside them as \\" or, with qmethod = "double", "";
  NA and NaN as na; a number at up to 15 significant digits, each by itself, whatever options(digits =) is, and at the
  session's scipen; dec for its decimal point.
- The header is the columns' names (col.names = TRUE), those given, or with col.names = NA an empty one first, for the row
  names.  write.csv() has that when it writes row names, with sep = "," (";" and dec = "," for write.csv2()) and doubled
  quotes, and ignores its own of these arguments when they are given by their full names, with a warning.
- Each argument is evaluated where R's body first reads it: na and dec after the header is written, append only where it
  matters, write.csv()'s row.names twice.
Refused: complex numbers, classes other than those above, columns that are lists, matrices or data frames, arrays of three
dimensions, lists of columns without names, write modes conns.py refuses, and fileEncoding for a file.

Memory (design section 8.5): the whole text's most characters are counted from the values, and the strings, the lines and
the text reserved, before the first is built.
"""

from . import fmt, mem
from .eval import NotSupported, RError, _condition, _Promise
from .frames import data_frame, is_df, make_df
from .onneed import needed, on_need, value
from .strings import _as_chars
from .values import NULL, Lang, RList, RVector, sym, user_marked

# (the manual's "up to 15 significant digits")
DIGITS = 15
QMETHODS = ("escape", "double")
# what write.csv() and write.csv2() set themselves, in the order R warns about them
FIXED = ("append", "col.names", "sep", "dec", "qmethod")
PLAIN_TYPES = ("logical", "integer", "double", "character")


# ---------------------------------------------------------------- the arguments

def _classes(v):
    return list(v.attrs["class"].data) if getattr(v, "attrs", None) and "class" in v.attrs else []


def _string(v, wrong):
    """The first element of v as a string, or the error wrong."""
    if not isinstance(v, RVector) or v.type != "character" or not v.data or v.data[0] is None:
        raise wrong
    return v.data[0]


def _wrong(formal, v, name):
    if isinstance(v, RVector) and v.type == "character":
        return NotSupported("%s(%s =) of this kind" % (name, formal))
    return RError("invalid '%s' argument" % formal)


def _qmethod(v):
    if v is NULL:
        return "escape"
    if not isinstance(v, RVector) or v.type != "character":
        raise RError("'arg' must be NULL or a character vector")
    if tuple(v.data) == QMETHODS:
        return "escape"
    if len(v.data) != 1:
        raise RError("'arg' must be of length 1")
    if v.data[0]:
        for m in QMETHODS:
            if m.startswith(v.data[0]):
                return m
    raise RError("'arg' should be one of \u201cescape\u201d, \u201cdouble\u201d")


def _quote(v, count):
    """(whether the names are quoted, the 0-based numbers of the columns quoted, whether those were given by number: a Date
    is quoted then only) for quote = v and count columns."""
    if isinstance(v, RVector) and v.type in ("integer", "double") and not _classes(v):
        if None in v.data or any(q != q for q in v.data):
            raise RError("missing value where TRUE/FALSE needed")
        # (compared first, then cut to whole numbers: with two columns 1.5 is the first and 2.9 an error, R 4.5.3)
        if any(not 1 <= q <= count for q in v.data):
            raise RError("invalid numbers in 'quote'")
        return True, {int(q) - 1 for q in v.data}, True
    if isinstance(v, RVector) and v.type == "logical":
        if len(v.data) != 1 or v.data[0] is None:
            raise RError("'quote' must be 'TRUE', 'FALSE' or numeric")
        return v.data[0], set(range(count)) if v.data[0] else set(), False
    raise RError("invalid 'quote' specification")


def _names_given(v, count, formal):
    """row.names or col.names = v as strings, where it isn't a logical value."""
    if v is not NULL and (not isinstance(v, RVector) or v.type not in PLAIN_TYPES):
        raise NotSupported("write.table(%s =) of this kind" % formal)
    if v is NULL or len(v.data) != count:
        raise RError("invalid '%s' specification" % formal)
    return ["NA" if s is None else s for s in _as_chars(v, "write.table(%s =)" % formal)]


# ---------------------------------------------------------------- the columns

class _Columns:
    """What is written: the columns, their names (None: a matrix of no columns has none) and the row names."""
    __slots__ = ("cols", "names", "rows", "count", "matrix")

    def __init__(self, cols, names, rows, count, matrix=False):
        self.cols = cols
        self.names = names
        self.rows = rows        # strings, or None for 1, 2, ...
        self.count = count
        self.matrix = matrix


def _dims(v):
    return v.attrs["dim"].data if v.attrs and "dim" in v.attrs else None


def _writable(v):
    """A column's (or a vector's) type and class are ones written here."""
    if not isinstance(v, RVector) or v.type not in PLAIN_TYPES:
        return False
    cl = _classes(v)
    return cl in ([], ["Date"], ["AsIs"], ["noquote"], ["difftime"], ["factor"], ["ordered", "factor"])


def _dimnames(v, k):
    dn = v.attrs.get("dimnames")
    return dn.data[k] if dn is not None and dn is not NULL and dn.data[k] is not NULL else None


def _strings(v):
    return ["NA" if s is None else s for s in v.data]


def _matrix(x):
    n, m = x.attrs["dim"].data
    if x.type not in PLAIN_TYPES or _classes(x) not in ([], ["table"]):
        raise NotSupported("write.table() of this kind of matrix")
    rows, cols = _dimnames(x, 0), _dimnames(x, 1)
    names = _strings(cols) if cols is not None else ["V%d" % (j + 1) for j in range(m)] if m else None
    return _Columns([RVector(x.type, x.data[j * n:(j + 1) * n]) for j in range(m)], names,
                    None if rows is None else _strings(rows), n, True)


def _vector(x):
    """A vector as the one column x, its names the row names when they are all different."""
    cl, dim = _classes(x), _dims(x)
    if dim is not None:
        own = _dimnames(x, 0)
        if cl == ["table"]:
            if own is None or not x.data:
                raise NotSupported("write.table() of an empty table")
            heads = x.attrs["dimnames"].attrs
            head = heads["names"].data[0] if heads and "names" in heads else ""
            return _Columns([RVector("character", own.data), RVector(x.type, x.data)], [head or "Var1", "Freq"], None, len(x.data))
    else:
        own = x.attrs.get("names") if x.attrs else None
    if not _writable(x):
        raise NotSupported("write.table() of this kind of value")
    rows = None
    if own is not None and own is not NULL:
        if None in own.data:
            raise RError("row names contain missing values")
        if len(set(own.data)) == len(own.data):
            rows = list(own.data)
    return _Columns([x], ["x"], rows, len(x.data))


def _columns(sess, call, x):
    if x is NULL:
        return _Columns([], [], None, 0)
    if isinstance(x, RVector):
        dim = _dims(x)
        if dim is not None and len(dim) > 2:
            raise NotSupported("write.table() of an array of %d dimensions" % len(dim))
        # (the columns are copies)
        with mem.reserve(len(x.data), x.type if x.type in mem.ELEMENT_BYTES else "character", (len(x.data), "character")):
            return _matrix(x) if dim is not None and len(dim) == 2 else _vector(x)
    if not isinstance(x, RList):
        raise NotSupported("write.table() of this kind of value")
    if not is_df(x):
        names = x.attrs.get("names") if x.attrs else None
        if x.data and names is None or _classes(x) or _dims(x) is not None or \
                names is not None and any(not s or s in ("row.names", "check.names", "stringsAsFactors", "check.rows",
                                                         "fix.empty.names") for s in names.data):
            raise NotSupported("write.table() of a list other than one of columns, each with a name")
        if x.data:
            items = list(zip(names.data, x.data))
            x = data_frame(sess, Lang(sym("data.frame"), items), items)
        else:
            x = make_df([], [], RVector("integer", []))
    for v in x.data:
        dim = _dims(v) if isinstance(v, RVector) else None
        if not _writable(v) or dim is not None and len(dim) > 1:
            raise NotSupported("write.table() of a column of this kind")
    rn = x.attrs["row.names"]
    count = len(rn.data)
    if any(len(v.data) != count for v in x.data):
        raise NotSupported("write.table() of a data frame with columns of different lengths")
    return _Columns(x.data, _strings(x.attrs["names"]), None if rn.type != "character" and rn.data == list(range(1, count + 1))
                    else _as_chars(rn, "write.table()"), count)


# ---------------------------------------------------------------- the text

def _escaped(s, double):
    return '"%s"' % (s.replace('"', '""' if double else '\\"') if '"' in s else s)


def _is_factor(v):
    return "factor" in _classes(v)


def _levels(v):
    return v.attrs["levels"].data


def _measure(strings):
    """(the most characters of strings in quotes, the widest character's bytes)."""
    size, wide = 0, 1
    for s in strings:
        if s is not None:
            size += len(s) + 2 + s.count('"')
            if wide < 4 and not s.isascii():
                wide = 4
    return size, wide


def _bounds(cols, scipen):
    """(the most characters of the columns' cells, na not counted, the widest character's bytes)."""
    size, wide = 0, 1
    for v in cols:
        n = len(v.data)
        if _is_factor(v):
            most = 0
            for s in _levels(v):
                k, w = _measure((s,))
                most, wide = max(most, k), max(wide, w)
            size += n * most
        elif v.type == "character":
            k, w = _measure(v.data)
            size, wide = size + k, max(wide, w)
        elif v.type == "double":
            # (a sign, 15 digits, a point and an exponent, and with scipen as many places more; a double has at most
            # 309 digits before its point and 324 + 15 after it)
            size += n * min(24 + max(0, scipen), 24 + 309 + 339)
        else:
            size += n * 11
    return size, wide


def _cells(v, quoted, na, dec, double, scipen):
    """A column's cells as they are written."""
    classes = _classes(v)
    if _is_factor(v):
        texts = [_escaped(s, double) if quoted else s for s in ["NA" if s is None else s for s in _levels(v)]]
        if any(c is not None and not 1 <= c <= len(texts) for c in v.data):
            raise RError("malformed factor")
        return [na if c is None else texts[c - 1] for c in v.data]
    if v.type == "character":
        return [na if s is None else _escaped(s, double) if quoted else s for s in v.data]
    if classes == ["Date"]:
        texts = _as_chars(v, "write.table()")
        return [na if d is None or d != d or s is None else _escaped(s, double) if quoted else s for d, s in zip(v.data, texts)]
    if v.type == "logical":
        return [na if b is None else "TRUE" if b else "FALSE" for b in v.data]
    if v.type == "integer":
        return [na if i is None else str(i) for i in v.data]
    out = []
    for x in v.data:
        if x is None or x != x:
            out.append(na)
            continue
        s = fmt.format_real1(x, fmt.real_layout([x], DIGITS, scipen))
        out.append(s if dec == "." else s.replace(".", dec))
    return out


# ---------------------------------------------------------------- the calls

def _target(sess, call, given, name):
    """Where the text goes: None for the console, the path, or the connection."""
    if "file" not in given:
        return None
    v = yield from value(given["file"], name, own=True)
    if isinstance(v, RVector) and "connection" in _classes(v) or type(v).__name__ == "_FileOut":
        return v
    if v is NULL or isinstance(v, (RVector, RList)) and not v.data:
        raise RError("argument is of length zero")
    if isinstance(v, RVector) and len(v.data) > 1:
        raise RError("the condition has length > 1")
    if isinstance(v, RVector) and v.data[0] is None:
        raise RError("missing value where TRUE/FALSE needed")
    if not isinstance(v, RVector) or v.type != "character":
        # (R looks a number up among the open connections first: 1 and 2, always open for writing, give this error, as
        # TRUE and 1.5 do, and any other number one that depends on what is open: R 4.5.3, write.table(x, 3) is
        # "invalid connection")
        if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double") or not 1 <= v.data[0] < 3:
            raise NotSupported("%s() to this kind of file =" % name)
        raise RError("'file' must be a character string or connection")
    return v if v.data[0] else None


def _write(sess, call, given, name, header_na=False, sep=" ", dec=".", qmethod="escape"):
    """write.table's steps; header_na, sep, dec and qmethod are what write.csv and write.csv2 set."""
    if "qmethod" in given:
        qmethod = _qmethod((yield from value(given["qmethod"], name)))
    double = qmethod == "double"
    quote = RVector("logical", [True])
    if "quote" in given:
        quote = yield from value(given["quote"], name)
    x = yield from needed(given, "x", name, call, own=True)
    if user_marked(x) and _classes(x) != ["noquote"]:
        raise NotSupported("%s() of a value with attributes or a class of its own" % name)
    table = _columns(sess, call, x)
    if not isinstance(quote, RVector) or quote.type not in ("logical", "integer", "double") or _classes(quote):
        raise RError("invalid 'quote' specification")
    rn = RVector("logical", [True])
    if "row.names" in given:
        rn = yield from value(given["row.names"], name)
    cn = RVector("logical", [None if header_na else True])
    if "col.names" in given:
        cn = yield from value(given["col.names"], name)
    # (numbers that name no column are an error only here, after col.names is read, before either is looked at)
    quoted_names, quoted, by_number = _quote(quote, len(table.cols))
    if not by_number:
        quoted = {j for j in quoted if _classes(table.cols[j]) != ["Date"]}
    if table.matrix and table.cols and table.cols[0].type != "character":
        quoted = set()
    named = _condition(rn, call) if isinstance(rn, RVector) and rn.type == "logical" and rn.data else None
    if named is not None:
        rows = table.rows if named else False
    else:
        rows = _names_given(rn, table.count, "row.names")
    corner = False
    if isinstance(cn, RVector) and cn.type == "logical" and cn.data:
        if len(cn.data) > 1:
            raise RError("'length = %d' in coercion to 'logical(1)'" % len(cn.data))
        corner = cn.data[0] is None
        if corner and rows is False:
            raise RError("'col.names = NA' makes no sense when 'row.names = FALSE'")
        heads = (table.names or [] if corner else table.names) if cn.data[0] is not False else None
    else:
        heads = _names_given(cn, len(table.cols), "col.names")
    if corner or heads == []:
        heads = [""] + heads

    target = yield from _target(sess, call, given, name)
    path = target is not None and isinstance(target, RVector) and target.type == "character"
    if path and "fileEncoding" in given:
        encoding = yield from value(given["fileEncoding"], name)
        if not isinstance(encoding, RVector) or encoding.type != "character" or encoding.data != [""]:
            raise NotSupported("%s(fileEncoding =)" % name)
    append = False
    if "append" in given and (path or heads is not None):
        append = _condition((yield from value(given["append"], name)), call)
    if append and heads is not None:
        sess.warn("appending column names to file", call)
    eol = "\n"
    if "sep" in given:
        v = yield from value(given["sep"], name)
        sep = _string(v, NotSupported("%s(sep =) of this kind" % name))
    if "eol" in given:
        v = yield from value(given["eol"], name)
        eol = _string(v, NotSupported("%s(eol =) of this kind" % name))

    out = _Output(sess, call, name, target, path, append)
    head = ""
    if heads is not None:
        size, wide = _measure(heads)
        wide = max(wide, *(1 if s.isascii() else 4 for s in (sep, eol)))
        with mem.reserve(len(heads), "character", extra_bytes=2 * wide * (size + len(heads) * len(sep) + len(eol))):
            head = sep.join([_escaped(s, double) for s in heads] if quoted_names else heads) + eol
    na = "NA"
    if table.count:
        if ("na" in given or "dec" in given) and heads is not None and out.parts:
            # (R has written the header when it reads these)
            out.put(head)
            head = ""
        if "na" in given:
            v = yield from value(given["na"], name)
            # (a missing string is the text "NA")
            if not (isinstance(v, RVector) and v.type == "character" and v.data and v.data[0] is None):
                na = _string(v, _wrong("na", v, name))
        if "dec" in given:
            v = yield from value(given["dec"], name)
            dec = _string(v, _wrong("dec", v, name))
            if len(dec) != 1 or not dec.isascii():
                raise RError("'dec' must be a single character")
    _put_rows(sess, out, head, table, rows, quoted_names, quoted, sep, eol, na, dec, double)
    sess.visible = False
    return NULL


def _put_rows(sess, out, head, table, rows, quoted_names, quoted, sep, eol, na, dec, double):
    n, m, scipen = table.count, len(table.cols), sess.options["scipen"]
    size, wide = _bounds(table.cols, scipen)
    if rows:
        k, w = _measure(rows)
        size, wide = size + k, max(wide, w)
    elif rows is None:
        size += n * (len(str(n)) + 2)
    for s in (sep, eol, na, head):
        if not s.isascii():
            wide = 4
    size += n * ((m + 1) * (len(sep) + len(na)) + len(eol)) + len(head)
    # the cells, a line for each row, and the text of all of them
    with mem.reserve(n * (m + 1), "character", (n + 2, "character"), extra_bytes=3 * wide * size):
        cells = [_cells(v, j in quoted, na, dec, double, scipen) for j, v in enumerate(table.cols)]
        lines = [sep.join(row) for row in zip(*cells)] if cells else [""] * n
        if rows is not False:
            names = [str(i + 1) for i in range(n)] if rows is None else rows
            if quoted_names:
                names = [_escaped(s, double) for s in names]
            lines = [r + sep + line for r, line in zip(names, lines)]
        lines.append("")
        text = head + eol.join(lines)
        out.put(text)


class _Output:
    """The destination: one or two writes in turn (parts), or a single one."""

    def __init__(self, sess, call, name, target, path, append):
        self.sess, self.call, self.target = sess, call, target
        self.parts = target is None or path
        if path:
            from . import conns
            self.target = conns.destination(sess, call, name, target, append)

    def put(self, text):
        if self.target is None:
            self.sess.write_out(text)
        else:
            from . import conns
            conns.output_once(self.sess, self.call, self.target, text)


def _table(sess, call, args):
    try:
        return (yield from _write(sess, call, dict(args), "write.table"))
    except RError as err:
        if err.call is None:
            err.call = call
        raise


def _csv(name, sep, dec):
    def steps(sess, call, args):
        given = dict(args)
        # (only an argument given by its full name is noticed: write.csv(d, row = FALSE) is the error about col.names, and
        # write.csv(d, "", TRUE) appends, R 4.5.3)
        written = {n for n, _ in call.args}
        for formal in FIXED:
            if formal in written:
                sess.warn("attempt to set '%s' ignored" % formal, call)
                given.pop(formal, None)
            elif formal in given and formal != "append":
                raise NotSupported("%s() with %s = not given by its full name" % (name, formal))
        header_na = True
        if "row.names" in written:
            p = given["row.names"]
            again = _Promise(p.expr, p.env) if isinstance(p, _Promise) else p
            v = yield from value(again, name)
            header_na = not (isinstance(v, RVector) and v.type == "logical" and not _condition(v, call))
        return (yield from _write(sess, call, given, name, header_na, sep, dec, "double"))
    return steps


ENTRIES = {"write.table": on_need("write.table", _table, True),
           "write.csv": on_need("write.csv", _csv("write.csv", ",", "."), True),
           "write.csv2": on_need("write.csv2", _csv("write.csv2", ";", ","), True)}
