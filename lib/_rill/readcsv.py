"""Rill's read.csv(text = ...) (first-hour item fh-097), as R 4.5.3 gives it (rill-tests/df/test_9.R).

Only text = is read: a file, a connection or a URL is refused before any argument is evaluated (design section 9:
Rill reaches no file here; a file route waits for the page's read gate).

What R does, observed with the corpus oracle (R 4.5.3) as a black box:

- The text (a character vector's elements joined by newlines) is split into records at newlines and into fields at
  sep (","), a field in double quotes keeping sep and newlines, with "" inside it for one quote.  Empty lines are
  skipped.  The first record is the header (header = TRUE): the columns' names, made syntactic and unique as
  make.names(unique = TRUE) makes them ("x y" -> "x.y", "2nd" -> "X2nd", "" -> "X", "if" -> "if.", a repeated "a"
  -> "a.1", skipping a name already present).  header = FALSE names them V1, V2, ....  A shorter record is filled
  with NA; text with no records is "no lines available in input" in read.table's call.
- Each column is converted as type.convert converts it, NA standing for "NA" (quoted or not) and, outside a
  character column, for an empty or all-blank field (spaces and tabs, quoted or not) and a short record's missing
  one; a character column pads a short record with "" and keeps blank fields as written: logical if every other
  value is T, F, TRUE or FALSE; integer
  if every one is a decimal integer within R's range (leading zeros and a sign allowed); double if every one is a
  decimal number (".5", "5.", an exponent), Inf, inf, infinity or NaN in any case; otherwise character, the fields
  as written.  A column of only missing values is logical.
- A decimal number's double is the correctly rounded one, as Rill's literals and as.numeric give (design/rill.md
  section 14).  R's own reading is inexact for about one value in 10,000 (on 140,000 oracle values: 0.00000491,
  for example, is one unit in the last place above); the corpus records those as r-inexact KNOWN rows.
- Refused: other arguments than header, sep (one ASCII character) and stringsAsFactors = FALSE; a record with more
  fields than the header (R then reads row names, or wraps); a quote inside an unquoted field or text after a
  closing one; an unterminated quote; carriage returns; a line of only an empty quoted field; a column with a
  value R may read as a number that Rill doesn't (a complex number, a hexadecimal fraction or binary exponent or one
  of more than 13 digits, a number, logical value or NA with spaces around it: R reads " 1" as an integer and "1 "
  as a double) and no value that is certainly text; non-ASCII column names.
- A hexadecimal integer ("0x1A", "-0x10") is a double, as R reads it; a dangling exponent ("9E", "1e+") is text.

Memory (design section 8.5): before the text is joined or split, read.csv reserves its whole peak, measured on the
text's elements: a string and a column entry per field (the fields are at most its separators and newlines, plus
one), and the joined text, the fields' characters and a quoted field's cut and unescaped copy, four bytes per
character each, with each field's staging, and 32 bytes per cell of the columns, short records' NA fill included
(the records, at most its newlines plus one, times the columns: the most fields among the first records that
decide them, the header or the first five, counted in place outside quotes).
"""

import math
import re

from . import mem
from .eval import NotSupported, RError
from .values import Lang, RVector, sym

INT_MAX = 2147483647
LOGICAL = {"T": True, "F": False, "TRUE": True, "FALSE": False}
_INT = re.compile(r"[+-]?[0-9]+\Z")
_NUM = re.compile(r"([+-]?)([0-9]*)(?:\.([0-9]*))?(?:[eE]([+-]?[0-9]+))?\Z")
# (a hexadecimal integer, which R reads as a double: "0x1A" is 26 and "-0x10" is -16, R 4.5.3)
_HEX = re.compile(r"([+-]?)0[xX]([0-9a-fA-F]+)\Z")
_SPECIAL = {"inf": math.inf, "infinity": math.inf, "nan": math.nan}
RESERVED = frozenset("""if else repeat while function for next break TRUE FALSE NULL Inf NaN NA NA_integer_ NA_real_
NA_character_ NA_complex_ in""".split())
NO_LINES_CALL = Lang(sym("read.table"), [("file", sym("file")), ("header", sym("header")), ("sep", sym("sep")),
                                         ("quote", sym("quote")), ("dec", sym("dec")), ("fill", sym("fill")),
                                         ("comment.char", sym("comment.char")), (None, sym("..."))])


# ---------------------------------------------------------------- numbers

def _number(s):
    """R's double for field s, or None if it isn't a number."""
    # (no copy of a long field: the special values are at most nine characters)
    low = s.lower() if len(s) <= 9 else ""
    sign = low[:1] in ("+", "-")
    if low and low[sign:] in _SPECIAL:
        v = _SPECIAL[low[sign:]]
        return -v if low[0] == "-" and v == v else v
    h = _HEX.match(s) if len(s) <= 16 else None
    if h is not None:
        # (up to 13 digits, below 2 ** 53: exactly the double; a longer one isn't read here, below)
        if len(h.group(2)) > 13:
            return None
        v = float(int(h.group(2), 16))
        return -v if h.group(1) == "-" else v
    # (a dangling exponent, "9E" or "1e+", isn't a number: R keeps such a column as text, R 4.5.3)
    m = _NUM.match(s)
    if m is None or not (m.group(2) or m.group(3)):
        return None
    # (correctly rounded, as Rill's literals and as.numeric are: design/rill.md section 14; where R's own reading
    # is inexact the corpus records an r-inexact KNOWN row)
    return float(s)


# (a complete hexadecimal number, any form R reads: digits, a fraction, a binary exponent)
_HEX_FORM = re.compile(r"[+-]?0[xX][0-9a-fA-F]*(\.[0-9a-fA-F]*)?([pP][+-]?[0-9]+)?\Z")
# (what may be a complex number to R: number characters with a digit, ending in i)
_COMPLEX_FORM = re.compile(r"[0-9a-fA-FxX.eEpP+-]*[0-9][0-9a-fA-FxX.eEpP+-]*i\Z")


def _unread(v):
    """Whether R may read field v as a number (or a logical value, or NA) that Rill doesn't: a complex number, a
    hexadecimal number _number doesn't read, or a number, logical value or NA with whitespace around it."""
    t = v.strip()
    if t != v and (t in LOGICAL or t == "NA" or _number(t) is not None or _HEX_FORM.match(t)
                   or _COMPLEX_FORM.match(t)):
        return True
    # (a complex number may have spaces inside too: " 2 -3i")
    return (_HEX_FORM.match(t) is not None and _number(t) is None) or _COMPLEX_FORM.match(re.sub(r"\s", "", t)) is not None


# ---------------------------------------------------------------- the text's records

def _records(text, sep):
    """The records of text: each a list of (field, quoted)."""
    out, rec, i, n = [], [], 0, len(text)
    line_start = True
    while i <= n:
        if line_start and (i == n or text[i] == "\n"):
            # (an empty line)
            i += 1
            continue
        line_start = False
        if i < n and text[i] == '"':
            # (the closing quote found first, then the field cut once: no fragments held)
            j = i + 1
            while True:
                k = text.find('"', j)
                if k < 0:
                    raise NotSupported("read.csv() of text with an unterminated quote")
                if text.startswith('""', k):
                    j = k + 2
                    continue
                break
            field, quoted, i = text[i + 1:k].replace('""', '"'), True, k + 1
            if i < n and text[i] not in (sep, "\n"):
                raise NotSupported("read.csv() of text after a closing quote")
        else:
            j = i
            while j < n and text[j] not in (sep, "\n"):
                if text[j] == '"':
                    raise NotSupported("read.csv() of a quote inside an unquoted field")
                j += 1
            field, quoted, i = text[i:j], False, j
        rec.append((field, quoted))
        if i < n and text[i] == sep:
            i += 1
            if i == n or text[i] == "\n":
                # (a separator ending the record: an empty last field)
                rec.append(("", False))
            else:
                continue
        if len(rec) == 1 and rec[0] == ("", True):
            raise NotSupported("read.csv() of a line of only an empty quoted field")
        out.append(rec)
        rec, line_start = [], True
        i += 1
    return out


# ---------------------------------------------------------------- names

def _make_name(s):
    if any(ord(ch) > 127 for ch in s):
        raise NotSupported("read.csv() of a non-ASCII column name")
    if not s:
        return "X"
    if not (s[0].isalpha() or (s[0] == "." and not s[1:2].isdigit())):
        s = "X" + s
    s = "".join(ch if ch.isalnum() or ch in "._" else "." for ch in s)
    return s + "." if s in RESERVED else s


def _make_unique(names):
    """make.unique's: a repeated name gets the first ".1", ".2", ... not already a name (given or made)."""
    seen, first, out = set(names), set(), []
    for nm in names:
        if nm not in first:
            first.add(nm)
            out.append(nm)
            continue
        k = 1
        while "%s.%d" % (nm, k) in seen:
            k += 1
        cand = "%s.%d" % (nm, k)
        seen.add(cand)
        out.append(cand)
    return out


# ---------------------------------------------------------------- columns

def _spaced(v):
    """Whether v has a space or tab at either end (checked without a copy)."""
    return v[:1] in (" ", "\t") or v[-1:] in (" ", "\t")


def _blank(v):
    """Whether v is empty or only spaces and tabs (stripped only when it starts or ends with one)."""
    return v == "" or (_spaced(v) and not v.strip(" \t"))


def _convert(fields):
    """A column's fields ((text, quoted), or None where a record was short) as type.convert gives them."""
    def missing(f):
        return f is None or f[0] == "NA"
    # (an empty or all-blank field is missing for the conversion: NA outside a character column)
    present = [f[0] for f in fields if not missing(f) and not _blank(f[0])]
    if all(v in LOGICAL for v in present):
        kind = "logical"
    elif all(_INT.match(v) and abs(int(v)) <= INT_MAX for v in present):
        kind = "integer"
    elif all(_number(v) is not None for v in present):
        kind = "double"
    else:
        # (a value R may read as a number that Rill doesn't (a complex number, a hexadecimal fraction, exponent or
        # more than 13 digits, a number with spaces or newlines around it) is refused only when no value of the
        # column is certainly text: with one that is ("AA", "9E", "0xPHONE"), R keeps the column as text, as written)
        if any(_unread(v) for v in present) and all(_unread(v) or _number(v) is not None or v in LOGICAL
                                                    for v in present):
            raise NotSupported("read.csv() of a column of numbers Rill doesn't read (complex, a hexadecimal fraction "
                               "or more than 13 digits, or with spaces around)")
        out = []
        for f in fields:
            if f is None:
                # (a short record's missing field, in a character column: "", as R pads it)
                out.append("")
            elif missing(f):
                out.append(None)
            else:
                out.append(f[0])
        return RVector("character", out)
    for v in present:
        if _spaced(v):
            raise NotSupported("read.csv() of a value with spaces around it")
    out = []
    for f in fields:
        if missing(f) or _blank(f[0]):
            out.append(None)
        elif kind == "logical":
            out.append(LOGICAL[f[0]])
        elif kind == "integer":
            out.append(int(f[0]))
        else:
            out.append(_number(f[0]))
    return RVector(kind, out)


# ---------------------------------------------------------------- read.csv

# (Python's bytes per character, at most, and per field held while splitting: its (text, quoted) pair and its
# slots in the record and the column lists)
CHAR_BYTES = 4
FIELD_BYTES = 72
# (per cell of the columns, filled or not: its slots in the column's lists while it is converted)
CELL_BYTES = 32


def _width(elements, sep, lines):
    """The most fields any of the first `lines` records has (its separators outside quotes, plus one), read in place
    without a copy: a quoted field may hold separators and newlines, and the elements are joined by newlines.  An
    empty line is no record."""
    tokens = re.compile('["\n' + re.escape(sep) + ']')
    state = {"most": 0, "seen": 0, "fields": 1, "quoted": False, "started": False}

    def end_record():
        if state["started"]:
            state["most"] = max(state["most"], state["fields"])
            state["seen"] += 1
        state["fields"], state["started"] = 1, False
        return state["seen"] >= lines

    for at, e in enumerate(elements):
        pos = 0
        for m in tokens.finditer(e):
            t = m.group()
            if m.start() > pos:
                state["started"] = True
            pos = m.end()
            if t == '"':
                state["quoted"], state["started"] = not state["quoted"], True
            elif state["quoted"]:
                continue
            elif t == sep:
                state["fields"], state["started"] = state["fields"] + 1, True
            elif end_record():
                return state["most"]
        if len(e) > pos:
            state["started"] = True
        # (the newline joining this element to the next, or the text's end)
        if at == len(elements) - 1 or not state["quoted"]:
            if end_record():
                return state["most"]
    return state["most"]


def _staging_bytes(bound, chars):
    """What read.csv holds besides the fields' strings and the columns at its peak: the joined text, the fields'
    characters, and a quoted field's cut and its unescaped copy (each at most the text's characters), and each
    field's pair and slots."""
    return 4 * CHAR_BYTES * chars + FIELD_BYTES * bound


ALLOWED = ("text", "header", "sep", "stringsAsFactors")


def preflight(call, plan):
    """Before any argument is evaluated: only text = is read, never a file (design section 9)."""
    names = [n for n, _ in call.args]
    for formal, (name, _) in zip(plan or [None] * len(names), call.args):
        if formal == "file" or name not in ALLOWED:
            raise NotSupported("read.csv() other than of text =" if formal == "file" or name is None
                               else "read.csv() with %s =" % name)
    if "text" not in names:
        raise NotSupported("read.csv() other than of text =")


def _flag(v, what):
    # (a length-1 integer or double flag is coerced as R's as.logical does: nonzero is TRUE; NA and NaN stay refused)
    if (isinstance(v, RVector) and v.type in ("logical", "integer", "double") and len(v.data) == 1
            and v.data[0] is not None and v.data[0] == v.data[0] and not v.attrs):
        return bool(v.data[0])
    raise NotSupported("read.csv() with this %s" % what)


class _NALines:
    """The elements of a text = vector with a missing one read as "NA", in place: indexed, measured and iterated
    without a copy."""

    def __init__(self, data):
        self.data = data

    def __len__(self):
        return len(self.data)

    def __getitem__(self, i):
        e = self.data[i]
        return "NA" if e is None else e

    def __iter__(self):
        return ("NA" if e is None else e for e in self.data)


def read_csv(sess, call, args):
    from .frames import _auto_rows, make_df
    got = dict(args)
    text = got.get("text")
    if not (isinstance(text, RVector) and text.type == "character"):
        raise NotSupported("read.csv() of text = other than strings")
    # (a missing element is read as the line NA, as R's text connection writes it: read through a view, never a
    # copy made before the reservation below)
    lines = _NALines(text.data) if None in text.data else text.data
    header = True if got.get("header") is None else _flag(got["header"], "header")
    sep = ","
    if got.get("sep") is not None:
        s = got["sep"]
        if not (isinstance(s, RVector) and s.type == "character" and len(s.data) == 1 and s.data[0] is not None
                and len(s.data[0]) == 1 and s.data[0] not in ' \t"\n\r' and ord(s.data[0]) < 128):
            raise NotSupported("read.csv() with this sep")
        sep = s.data[0]
    if got.get("stringsAsFactors") is not None and _flag(got["stringsAsFactors"], "stringsAsFactors"):
        raise NotSupported("read.csv() with stringsAsFactors = TRUE")
    # (measured on the elements, before anything is built: the fields are at most the separators and newlines,
    # the joined text's newlines included, plus one)
    if any("\r" in e for e in lines):
        raise NotSupported("read.csv() of text with carriage returns")
    chars = sum(len(e) for e in lines) + max(len(lines) - 1, 0)
    bound = sum(e.count(sep) + e.count("\n") for e in lines) + max(len(lines) - 1, 0) + 1
    # (the columns' cells, short records' NA fill included: at most the records, bounded by the newlines, times the
    # columns, bounded by the first lines' separators)
    width = _width(lines, sep, 1 if header else 5)
    cells = (bound - sum(e.count(sep) for e in lines)) * width
    with mem.reserve(bound, "double", (bound, "character"),
                     extra_bytes=_staging_bytes(bound, chars) + CELL_BYTES * cells):
        src = "\n".join(lines)
        recs = _records(src, sep)
        if not recs:
            err = RError("no lines available in input", NO_LINES_CALL)
            err.frames = ("read.csv", "read.table")
            raise err
        if header:
            head, rows = recs[0], recs[1:]
            ncol = len(head)
            names = _make_unique([_make_name(f) for f, _ in head])
        else:
            rows = recs
            ncol = max(len(r) for r in rows[:5])
            names = ["V%d" % (k + 1) for k in range(ncol)]
        if any(len(r) > ncol for r in rows):
            raise NotSupported("read.csv() of a record with more fields than the header")
        if ncol > width:
            # (never, as _width counts the same records: a guard on the reservation's cell bound)
            raise NotSupported("read.csv() of records wider than their reservation")
        cols = [_convert([r[k] if k < len(r) else None for r in rows]) for k in range(ncol)]
        return make_df(cols, names, _auto_rows(len(rows)))


ENTRIES = {"read.csv": read_csv}
