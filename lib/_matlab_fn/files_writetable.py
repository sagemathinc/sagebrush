"""writetable (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

Rules: MathWorks' page of it.  Numbers are written as writematrix writes them (format long g)."""

import re

import numpy as np

import _matlab as _m
import _matlab_datetime as _dt
from _matlab import Cell, Char, Str, StrArr, _err
from _matlab_data import _DELIMS, _wm_number
from _matlab_fn import bs
from _matlab_fn.files_readtable import _OTHER, choice, codec, pairs, text_of, truth


def height(v):
    return _m._dims(v)[0]


def width(v):
    """the columns of a variable, all its dimensions but the first together"""
    return _m._prod(_m._dims(v)[1:])


def writable(name):
    if _m._latex[0]:
        raise _err("%s writes a file, and code in a LaTeX document can't write files. It works in a .m file or a notebook." % name)


def save(name, path, text, append, enc):
    try:
        data = text.encode(enc or "utf-8")
    except UnicodeEncodeError:
        raise _err("%s: the text has characters that the encoding doesn't have: use UTF-8." % name)
    try:
        with open(path, "ab" if append else "wb") as fh:
            fh.write(data)
    except OSError as e:
        raise _err("%s: cannot write the file '%s' (%s)." % (name, path, e.strerror or e))


def target(name, args, known, what):
    """(the file's path, "text" or "xml", the name-value arguments)"""
    import os
    writable(name)
    if not args or not _m._istext(args[0]) or len(args) % 2 == 0:
        raise _err("%s: name the file, %s(%s, filename): taking its name from the variable's is not supported in Sagebrush." % (name, name, what))
    f = text_of(args[0], "%s: the file name" % name)
    opts = pairs(name, args[1:], known)
    if re.match(r"[A-Za-z][A-Za-z0-9+.-]+://", f):
        raise _err("%s: writing to an internet address is not supported in Sagebrush." % name)
    ext = os.path.splitext(f)[1].lower()
    if "FileType" in opts:
        kind = text_of(opts["FileType"], "FileType").lower()
        if kind == "delimitedtext":
            kind = "text"
        if kind != "text" and (kind != "xml" or "RowNodeName" not in known):
            raise _err("%s: the file type '%s' is not supported in Sagebrush." % (name, kind))
        return (f if ext else f + (".txt" if kind == "text" else ".xml")), kind, opts
    if ext == ".xml" and "RowNodeName" in known:
        return f, "xml", opts
    if ext in _OTHER:
        raise _err("%s: %s files are not supported in Sagebrush yet: write a .csv file." % (name, _OTHER[ext]))
    if ext not in ("", ".txt", ".dat", ".csv"):
        raise _err("%s: the extension '%s' doesn't say what kind of file to write: add FileType=\"text\"." % (name, ext))
    return f if ext else f + ".txt", "text", opts

# ------------------------------------------------------------------ values as text


# (the full names of months and days, from Sunday, in the languages below)
_NAMES = {k[:2]: _dt._LOCALES[k] for k in ("de_DE", "es_ES", "fr_FR", "it_IT", "nl_NL")}


def language(v):
    s = text_of(v, "DateLocale")
    if s == "system" or re.fullmatch(r"en_[A-Z]{2}", s):
        return None
    if s[:2] in _NAMES and re.fullmatch(r"[a-z]{2}_[A-Z]{2}", s):
        return s[:2]
    raise _err("Writing dates in the locale '%s' is not supported in Sagebrush: en, de, es, fr, it and nl are." % s)


def date_texts(t, lang):
    """datetimes in their format, the names of months and days in a language"""
    fmt = t.format_()
    named = [(c, n) for c, n in _dt._tokens(fmt) if c is not None and (c in "MLeEc" and n >= 3 or c in "aGQ" and (c != "Q" or n > 2))]
    if lang is None or not named:
        return t.texts()
    if any(c in "aGQ" or n != 4 for c, n in named):
        raise _err("Writing dates in the format '%s' in another language than English is not supported in Sagebrush: only full names of months and days are." % fmt)
    months, days = (x.split() for x in _NAMES[lang])
    out = []
    for x, w in zip(t.a.tolist(), _dt._wall(t).tolist()):
        if not np.isfinite(x):
            out.append(_dt.Datetime(np.array([x]), (1, 1), fmt).texts()[0])
            continue
        f = [y.tolist()[0] for y in _dt._fields(np.array([w]))]
        zone = _dt._zones.letters(np.array([x]), t.tz)[0] if t.tz is not None and any(c is not None and c in "zZxXOVv" for c, _ in _dt._tokens(fmt)) else None
        out.append("".join(n if c is None else months[f[1] - 1] if c in "ML" and n == 4 else days[f[6] - 1] if c in "eEc" and n == 4 else
                           _dt._render(c * n, *f, zone, t.std) for c, n in _dt._tokens(fmt)))
    return out


def flat(name, v, lang):
    """(an array's elements as text, column by column, whether they are text that QuoteStrings quotes)"""
    if type(v) is Str or type(v) is StrArr:
        s = [v.s] if type(v) is Str else list(v.a)
        if None in s:
            raise _err("%s: writing missing strings to a text file is not supported in Sagebrush yet: replace them first, with fillmissing." % name)
        return s, True
    if type(v) is _dt.Datetime:
        return date_texts(v, lang), True
    if type(v) in (_dt.Duration, _dt.CalDuration):
        return v.texts(), True
    if type(v) is _m.Sparse or not _m._isnumlike(v):
        raise _err("%s: writing a %s is not supported in Sagebrush yet." % (name, _m.class_(v)))
    a = _m._arr(v)
    if a.dtype.kind == "c":
        raise _err("%s: complex numbers are not supported in Sagebrush yet." % name)
    fmt = "%d" if a.dtype.kind in "biu" else "%.7g" if a.dtype.itemsize == 4 else "%.15g"
    return [_wm_number(x, fmt) for x in a.reshape(-1).tolist()], False


def element(name, x, lang, table):
    """a cell's contents as one row of fields: [(text, whether it is text)]"""
    if type(x) is _m.Missing or type(x) is not Char and _m._numel(x) == 0:
        # (an empty cell is an empty field)
        if type(x) is _m.Missing or type(x) in (Cell, StrArr):
            raise _err("%s: writing a %s in a cell is not supported in Sagebrush yet." % (name, "missing value" if type(x) is _m.Missing else "empty " + _m.class_(x)))
        return [("", False)]
    if type(x) is Char:
        if len(_m._dims(x)) > 2 or _m._dims(x)[0] > 1:
            raise _err("%s: a cell with several rows of characters is not supported in Sagebrush yet." % name)
        return [(x.text(), True)]
    if table and not _m._isnumlike(x):
        if type(x) in (Str, StrArr) or isinstance(x, _m.ValueObj):
            # (writetable's page has such contents as an empty field, written before strings and datetimes existed)
            raise _err("%s: a %s in a cell of a table is not supported in Sagebrush yet: make the variable an array of that class." % (name, _m.class_(x)))
        return [("", False)]
    s, quoted = flat(name, x, lang)
    if len(s) > 1 and _m._dims(x)[0] != 1:
        raise _err("%s: an array of several rows in a cell is not supported in Sagebrush yet." % name)
    return [(y, quoted) for y in s]


def columns(name, v, lang, table=True):
    """a variable's columns of fields, its dimensions after the first collapsed into one"""
    n = height(v)
    if _m.class_(v) == "table":
        raise _err("%s: a table within a table can't be written: use splitvars first." % name)
    if type(v) is Char:
        if len(_m._dims(v)) > 2:
            raise _err("%s: a character array with more than two dimensions is not supported in Sagebrush yet." % name)
        return [[(s, True) for s in v.rows()]]
    if type(v) is Cell:
        out = []
        for j in range(width(v)):
            col = [element(name, x, lang, table) for x in v.a[j * n:(j + 1) * n]]
            w = max([len(r) for r in col] + [1])
            if any(len(r) != w and r != [("", False)] for r in col):
                raise _err("%s: cells of one column with different numbers of elements are not supported in Sagebrush yet." % name)
            out += [[r[k] if k < len(r) else ("", False) for r in col] for k in range(w)]
        return out
    s, quoted = flat(name, v, lang)
    return [[(x, quoted) for x in s[j * n:(j + 1) * n]] for j in range(width(v))]


TEXT_ARGS = ("FileType", "WriteMode", "Delimiter", "QuoteStrings", "DateLocale", "Encoding", "LineEnding")


class Style:
    """how the fields of a text file are written"""

    def __init__(self, opts):
        d = text_of(opts["Delimiter"], "Delimiter") if "Delimiter" in opts else ","
        if d.lower() not in _DELIMS:
            raise _err("Delimiter must be ',', ' ', '\\t', ';' or '|', or its name.")
        self.delim = _DELIMS[d.lower()]
        q = opts.get("QuoteStrings", Char("minimal"))
        self.quote = choice(q, "QuoteStrings", ("minimal", "all", "none")) if _m._istext(q) else "all" if truth(q, "QuoteStrings") else "none"
        self.append = choice(opts.get("WriteMode", Char("overwrite")), "WriteMode", ("overwrite", "append")) == "append"
        self.lang = language(opts["DateLocale"]) if "DateLocale" in opts else None
        self.enc = codec(opts["Encoding"]) if "Encoding" in opts else None
        self.end = _m._escapes(text_of(opts["LineEnding"], "LineEnding")) if "LineEnding" in opts else "\n"

    def field(self, s, quoted):
        # ("minimal" quotes the fields that need it, not the whole variable: not confirmed where only some do)
        if quoted and self.quote == "all" or self.quote != "none" and (self.delim in s or '"' in s or "\n" in s or "\r" in s):
            return '"%s"' % s.replace('"', '""')
        return s

    def text(self, cols, n, head=None):
        body = [[self.field(*x) for x in c] for c in cols]
        rows = [self.delim.join(r) for r in zip(*body)] if body else []
        if head is not None:
            rows.insert(0, self.delim.join(self.field(s, False) for s in head))
        return "".join(r + self.end for r in rows)


@bs("writetable")
def writetable_(t, *args):
    """writetable(T, filename, Name=Value): a table as a delimited text file, or as an XML file"""
    name = "writetable"
    if _m.class_(t) != "table":
        raise _err("writetable: the first input must be a table, not %s." % _m.class_(t))
    path, kind, opts = target(name, args, TEXT_ARGS + ("WriteVariableNames", "WriteRowNames", "TableNodeName", "RowNodeName", "AttributeSuffix"), "T")
    side = truth(opts["WriteRowNames"], "WriteRowNames") if "WriteRowNames" in opts else False
    side = side and t.rows is not None
    if kind == "xml":
        for k in opts:
            if k in TEXT_ARGS[1:4] or k in ("LineEnding", "WriteVariableNames"):
                raise _err("writetable: %s is not supported for XML files." % k)
        return save_xml(t, path, side, opts)
    for k in ("TableNodeName", "RowNodeName", "AttributeSuffix"):
        if k in opts:
            raise _err("writetable: %s is only for XML files." % k)
    style = Style(opts)
    if style.append and "WriteVariableNames" not in opts:
        raise _err("writetable: say with WriteVariableNames=false or true whether to append the variables' names too.")
    head = truth(opts["WriteVariableNames"], "WriteVariableNames") if "WriteVariableNames" in opts else True
    cols, names = [], []
    if side:
        cols.append([(s, True) for s in t.rows])
        names.append(t.dims[0])
    for v, x in zip(t.vars, t.names):
        c = columns(name, v, style.lang)
        cols += c
        names += [x] if len(c) == 1 else ["%s_%d" % (x, k + 1) for k in range(len(c))]
    save(name, path, style.text(cols, t.n, names if head and names else None), style.append, style.enc)
    return None


def escape(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


_XML_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_.-]*")


def save_xml(t, path, side, opts):
    """a node for each row and in it one for each variable (writetable's page); attributes for the names with the suffix"""
    if "Encoding" in opts and codec(opts["Encoding"]) not in (None, "utf-8"):
        raise _err("writetable: XML files are written in UTF-8 only in Sagebrush.")
    lang = language(opts["DateLocale"]) if "DateLocale" in opts else None
    root = text_of(opts["TableNodeName"], "TableNodeName") if "TableNodeName" in opts else "table"
    row = text_of(opts["RowNodeName"], "RowNodeName") if "RowNodeName" in opts else "row"
    suffix = text_of(opts["AttributeSuffix"], "AttributeSuffix") if "AttributeSuffix" in opts else "Attribute"
    attrs, nodes = [(t.dims[0], [(s, True) for s in t.rows])] if side else [], []
    for v, name in zip(t.vars, t.names):
        if width(v) != 1 and type(v) is not Char:
            raise _err("writetable: a variable of several columns in an XML file is not supported in Sagebrush yet: use splitvars first.")
        if _m._isnumlike(v) and type(v) is not Char and _m._arr(v).dtype.kind == "b":
            col = [("true" if x else "false", False) for x in _m._arr(v).reshape(-1).tolist()]
        else:
            c = columns("writetable", v, lang)
            col = c[0]
            if len(c) != 1:
                raise _err("writetable: arrays in cells in an XML file are not supported in Sagebrush yet.")
        if suffix and name.endswith(suffix) and name != suffix:
            attrs.append((name[:-len(suffix)], col))
        else:
            nodes.append((name, col))
    for s in [root, row] + [k for k, _ in attrs + nodes]:
        if not _XML_NAME.fullmatch(s) or s.lower().startswith("xml"):
            raise _err("writetable: '%s' can't be the name of an XML node: that is not supported in Sagebrush." % s)
    if len({k for k, _ in attrs}) < len(attrs):
        raise _err("writetable: the names of the rows and a variable would both be the attribute '%s': choose another AttributeSuffix, or "
                   "rename the variable." % t.dims[0])
    if not t.n or not nodes:
        raise _err("writetable: a table without rows or without variables that are nodes, in an XML file, is not supported in Sagebrush yet.")
    out = ['<?xml version="1.0" encoding="UTF-8"?>', "<%s>" % root]
    for i in range(t.n):
        for k, col in attrs + nodes:
            s = col[i][0]
            if s == "" or s in ("NaN", "NaT") or re.search("[\x00-\x1f]", s):
                raise _err("writetable: an empty or missing value, or a control character, of the variable '%s' in an XML file is not supported in Sagebrush yet." % k)
        out.append("    <%s%s>" % (row, "".join(' %s="%s"' % (k, escape(col[i][0]).replace('"', "&quot;")) for k, col in attrs)))
        out += ["        <%s>%s</%s>" % (k, escape(col[i][0]), k) for k, col in nodes]
        out.append("    </%s>" % row)
    save("writetable", path, "\n".join(out + ["</%s>" % root]) + "\n", False, None)
