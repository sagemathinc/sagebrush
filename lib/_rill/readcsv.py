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
- Each column is converted as type.convert converts it, NA standing for "NA" (quoted or not), for a missing field
  and, outside a character column, for an empty one: logical if every other value is T, F, TRUE or FALSE; integer
  if every one is a decimal integer within R's range (leading zeros and a sign allowed); double if every one is a
  decimal number (".5", "5.", an exponent), Inf, inf, infinity or NaN in any case; otherwise character, the fields
  as written.  A column of only missing values is logical.
- A decimal number's double is the correctly rounded one, as Rill's literals and as.numeric give (design/rill.md
  section 14).  R's own reading is inexact for about one value in 10,000 (on 140,000 oracle values: 0.00000491,
  for example, is one unit in the last place above); the corpus records those as r-inexact KNOWN rows.
- Refused: other arguments than header, sep and stringsAsFactors = FALSE; a record with more fields than the
  header (R then reads row names, or wraps); a quote inside an unquoted field or text after a closing one; an
  unterminated quote; carriage returns; a line of only an empty quoted field; hexadecimal numbers and a dangling
  exponent ("1e"); a number, logical value or NA with spaces around it (R reads " 1" as an integer and "1 " as a
  double); non-ASCII column names.

Memory (design section 8.5): the fields' strings and the columns are reserved before the text is split, bounded by
its count of separators and newlines.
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
_SPECIAL = {"inf": math.inf, "infinity": math.inf, "nan": math.nan}
RESERVED = frozenset("""if else repeat while function for next break TRUE FALSE NULL Inf NaN NA NA_integer_ NA_real_
NA_character_ NA_complex_ in""".split())
NO_LINES_CALL = Lang(sym("read.table"), [("file", sym("file")), ("header", sym("header")), ("sep", sym("sep")),
                                         ("quote", sym("quote")), ("dec", sym("dec")), ("fill", sym("fill")),
                                         ("comment.char", sym("comment.char")), (None, sym("..."))])


# ---------------------------------------------------------------- numbers

def _number(s):
    """R's double for field s, or None if it isn't a number."""
    low = s.lower()
    sign = low[:1] in ("+", "-")
    if low[sign:] in _SPECIAL:
        v = _SPECIAL[low[sign:]]
        return -v if low[0] == "-" and v == v else v
    m = _NUM.match(s)
    if m is None or not (m.group(2) or m.group(3)):
        return None
    # (correctly rounded, as Rill's literals and as.numeric are: design/rill.md section 14; where R's own reading
    # is inexact the corpus records an r-inexact KNOWN row)
    return float(s)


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
            j, buf = i + 1, []
            while True:
                k = text.find('"', j)
                if k < 0:
                    raise NotSupported("read.csv() of text with an unterminated quote")
                buf.append(text[j:k])
                if text[k + 1:k + 2] == '"':
                    buf.append('"')
                    j = k + 2
                    continue
                i = k + 1
                break
            field, quoted = "".join(buf), True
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

def _convert(fields):
    """A column's fields ((text, quoted), or None where a record was short) as type.convert gives them."""
    def missing(f):
        return f is None or f[0] == "NA"
    present = [f[0] for f in fields if not missing(f) and f[0] != ""]
    if all(v in LOGICAL for v in present):
        kind = "logical"
    elif all(_INT.match(v) and abs(int(v)) <= INT_MAX for v in present):
        kind = "integer"
    elif all(_number(v) is not None for v in present):
        kind = "double"
    else:
        for v in present:
            if v.lower().startswith(("0x", "+0x", "-0x")) or re.match(r"[+-]?([0-9]+\.?[0-9]*|\.[0-9]+)[eE][+-]?\Z", v):
                raise NotSupported("read.csv() of a hexadecimal number or a dangling exponent")
        out = []
        for f in fields:
            if missing(f):
                out.append(None)
            else:
                v = f[0]
                if v != v.strip(" \t") and (v.strip(" \t") in LOGICAL or v.strip(" \t") == "NA"
                                            or _number(v.strip(" \t")) is not None):
                    raise NotSupported("read.csv() of a value with spaces around it")
                out.append(v)
        return RVector("character", out)
    for v in present:
        if v != v.strip(" \t"):
            raise NotSupported("read.csv() of a value with spaces around it")
    out = []
    for f in fields:
        if missing(f) or f[0] == "":
            out.append(None)
        elif kind == "logical":
            out.append(LOGICAL[f[0]])
        elif kind == "integer":
            out.append(int(f[0]))
        else:
            out.append(_number(f[0]))
    return RVector(kind, out)


# ---------------------------------------------------------------- read.csv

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
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None and not v.attrs:
        return v.data[0]
    raise NotSupported("read.csv() with this %s" % what)


def read_csv(sess, call, args):
    from .frames import _auto_rows, make_df
    got = dict(args)
    text = got.get("text")
    if not (isinstance(text, RVector) and text.type == "character" and None not in text.data):
        raise NotSupported("read.csv() of text = other than strings")
    header = True if got.get("header") is None else _flag(got["header"], "header")
    sep = ","
    if got.get("sep") is not None:
        s = got["sep"]
        if not (isinstance(s, RVector) and s.type == "character" and len(s.data) == 1 and s.data[0] is not None
                and len(s.data[0]) == 1 and s.data[0] not in ' \t"\n\r'):
            raise NotSupported("read.csv() with this sep")
        sep = s.data[0]
    if got.get("stringsAsFactors") is not None and _flag(got["stringsAsFactors"], "stringsAsFactors"):
        raise NotSupported("read.csv() with stringsAsFactors = TRUE")
    src = "\n".join(text.data)
    if "\r" in src:
        raise NotSupported("read.csv() of text with carriage returns")
    bound = src.count(sep) + src.count("\n") + 1
    with mem.reserve(bound, "double", (bound, "character")):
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
        cols = [_convert([r[k] if k < len(r) else None for r in rows]) for k in range(ncol)]
        return make_df(cols, names, _auto_rows(len(rows)))


ENTRIES = {"read.csv": read_csv}
