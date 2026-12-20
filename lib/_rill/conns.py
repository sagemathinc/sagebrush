"""Connections, without touching the file system (R-80 family #9, files & connections, its second slice): read-mode
text connections, the console's stdout() and stderr(), readLines(), writeLines(), close() and scan(), as R 4.5.3
gives them.

A connection is R's value, an integer with class c("textConnection", "connection") (or "terminal" for the console),
and the session's table holds what it reads. A text connection holds only its lines and a position: no file, no host
handle. Files (readLines("f"), scan("f"), writeLines(con = file)), write-mode text connections and the console's input
are refused here; they come with the slices that go through the page's file gate (design/rill.md §9, RILL-SEC-1).

A first-use module: it adds nothing to Rill's start."""
import re

from . import mem
from .eval import NotSupported, RError
from .values import MISSING, NULL, RVector

# (the console's connections, as R numbers them; a text connection is numbered from 3, in the session)
STDIN, STDOUT, STDERR = 0, 1, 2


class _TextIn:
    """A read-mode text connection: its lines, and how many have been read."""
    __slots__ = ("lines", "pos")

    def __init__(self, lines):
        self.lines = lines
        self.pos = 0


def _arg(args, formal, default=MISSING):
    for name, v in args:
        if name == formal:
            return v
    return default


def _table(sess):
    t = getattr(sess, "r_connections", None)
    if t is None:
        t = sess.r_connections = {STDOUT: "terminal", STDERR: "terminal"}
        sess.r_connection_next = 3
    return t


def _value(number, kind):
    return RVector("integer", [number], {"class": RVector("character", [kind, "connection"])})


def _number(v):
    """The connection a value is (its number), or None if it isn't a connection."""
    if not isinstance(v, RVector) or v.type != "integer" or len(v.data) != 1 or not v.attrs:
        return None
    cls = v.attrs.get("class")
    if not isinstance(cls, RVector) or "connection" not in cls.data:
        return None
    return v.data[0]


def _connection(sess, v, call):
    """A connection argument's number and its state, or R's error (not a connection; closed)."""
    k = _number(v)
    if k is None:
        raise RError("'con' is not a connection", call)
    t = _table(sess)
    if k not in t:
        raise RError("invalid connection", call)
    return k, t[k]


_BREAK = re.compile(r"\r\n|\r|\n")


def _lines(strings):
    """A character vector as the lines it reads as: each element split at its line ends (\\n, \\r\\n or \\r, as
    R reads them), NA the line "NA", and a byte-order mark at the very start dropped (R 4.5.3:
    readLines(textConnection("\\ufeffa\\r\\nb\\rc")) is "a" "b" "c")."""
    out = []
    for s in strings:
        out.extend(["NA"] if s is None else _BREAK.split(s))
    if out and out[0].startswith("\ufeff"):
        out[0] = out[0][1:]
    return out


def _text_lines(v, call):
    """text='s or a connection's object's lines, reserved before they are split: a line per line end, at most."""
    if not isinstance(v, RVector) or v.type != "character":
        raise RError("invalid 'text' argument", call)
    count = sum(1 if s is None else s.count("\n") + s.count("\r") + 1 for s in v.data)
    with mem.reserve(count, "character", extra_bytes=sum(len(s) for s in v.data if s is not None)):
        return _lines(v.data)


def stdout(sess, call, args):
    _table(sess)
    return _value(STDOUT, "terminal")


def stderr(sess, call, args):
    _table(sess)
    return _value(STDERR, "terminal")


def textConnection(sess, call, args):
    """textConnection(object, open = "r"): reads object's lines (an element's newlines split it; NA is "NA")."""
    opn = _arg(args, "open")
    if opn is not MISSING and not (isinstance(opn, RVector) and opn.type == "character" and opn.data in (["r"], [""])):
        # gate: write-mode text connections refused (they bind a variable: a later slice)
        raise NotSupported('textConnection(open =) other than "r"')
    for formal in ("local", "name", "encoding"):
        if _arg(args, formal) is not MISSING:
            raise NotSupported("textConnection(%s =)" % formal)
    lines = _text_lines(_arg(args, "object"), call)
    t = _table(sess)
    k = sess.r_connection_next
    sess.r_connection_next = k + 1
    t[k] = _TextIn(lines)
    return _value(k, "textConnection")


def readLines(sess, call, args):
    """readLines(con, n = -1L): the next n lines of a text connection (all of them for a negative n)."""
    con = _arg(args, "con")
    if con is MISSING:
        raise NotSupported("readLines() from the console")
    if isinstance(con, RVector) and con.type == "character":
        # gate: readLines() of a file refused (a file route, until the file slices go through the file gate: §9)
        raise NotSupported("readLines() of a file")
    k, state = _connection(sess, con, call)
    if not isinstance(state, _TextIn):
        raise NotSupported("readLines() from the console")
    n = _arg(args, "n")
    if n is MISSING:
        count = -1
    elif isinstance(n, RVector) and n.type in ("integer", "double", "logical") and len(n.data) == 1:
        x = n.data[0]
        if x is None or x != x:
            raise RError("invalid 'n' argument", call)
        if x in (float("inf"), float("-inf")):
            raise RError("vector size cannot be infinite", call)
        count = int(x)
    else:
        raise NotSupported("readLines(n =) of this kind")
    for formal in ("ok", "warn", "encoding", "skipNul"):
        if _arg(args, formal) is not MISSING:
            raise NotSupported("readLines(%s =)" % formal)
    end = len(state.lines) if count < 0 else min(len(state.lines), state.pos + count)
    # (the lines are reserved before any is taken, and consumed only once that is admitted: a refusal leaves them
    # to be read again)
    with mem.reserve(end - state.pos, "character", extra_bytes=sum(len(state.lines[i]) for i in range(state.pos, end))):
        rest = state.lines[state.pos:end]
        state.pos = end
        return RVector("character", rest)


def writeLines(sess, call, args):
    """writeLines(text, con = stdout(), sep = "\\n"): each string then sep, NA as "NA", to the console."""
    text = _arg(args, "text")
    if not isinstance(text, RVector) or text.type != "character":
        raise RError("can only write character objects", call)
    con, sep = _arg(args, "con"), _arg(args, "sep")
    k = STDOUT
    if con is not MISSING:
        k, state = _connection(sess, con, call)
        if state != "terminal":
            # gate: writeLines() to a file or text connection refused (a file route: the file slices, §9)
            raise NotSupported("writeLines() to this connection")
    if sep is MISSING:
        sep = "\n"
    elif isinstance(sep, RVector) and sep.type == "character" and len(sep.data) == 1 and sep.data[0] is not None:
        sep = sep.data[0]
    else:
        raise NotSupported("writeLines(sep =) of this kind")
    if _arg(args, "useBytes") is not MISSING:
        raise NotSupported("writeLines(useBytes =)")
    # (the pieces joined and the joined text, reserved before either is built)
    with mem.reserve(len(text.data), "character", extra_bytes=sum(len(s) for s in text.data if s is not None) +
                     len(text.data) * (len(sep) + 2)):
        out = "".join(("NA" if s is None else s) + sep for s in text.data)
    (sess.write_err if k == STDERR else sess.write_out)(out)
    sess.visible = False
    return NULL


def close(sess, call, args):
    """close(con): a text connection is closed (reading it again is an invalid connection); the console's aren't."""
    k, state = _connection(sess, _arg(args, "con"), call)
    if k in (STDIN, STDOUT, STDERR):
        raise RError("cannot close standard connections", call)
    del _table(sess)[k]
    sess.visible = False
    return NULL


# ---------------------------------------------------------------- scan

# (what scan() reads each field as, by what's type: R's word for it in "expected ..., got ...")
_EXPECTED = {"double": "a real", "integer": "an integer", "logical": "a logical"}
_LOGICAL = {"T": True, "TRUE": True, "true": True, "True": True, "F": False, "FALSE": False, "false": False,
            "False": False}


def _fields(line, sep, quotes, strip):
    """A line's fields: split at runs of white space (sep "") or at each sep, a quoted field kept whole (quotes
    only for character input: a number's quotes are part of its field, R 4.5.3); with sep, a field's surrounding
    blanks are removed only for numbers (strip)."""
    out, cur, i, n = [], [], 0, len(line)
    if sep == "":
        while i < n:
            while i < n and line[i] in " \t":
                i += 1
            if i >= n:
                break
            if line[i] in quotes:
                q = line[i]
                j = line.find(q, i + 1)
                j = n if j < 0 else j
                out.append(line[i + 1:j])
                i = j + 1
                continue
            j = i
            while j < n and line[j] not in " \t":
                j += 1
            out.append(line[i:j])
            i = j
        return out
    quoted = False
    while i < n:
        c = line[i]
        if c in quotes and not cur:
            j = line.find(c, i + 1)
            j = n if j < 0 else j
            cur.append(line[i + 1:j])
            quoted = True
            i = j + 1
            continue
        if c == sep:
            f = "".join(cur)
            out.append(f.strip(" \t") if strip and not quoted else f)
            cur, quoted = [], False
        else:
            cur.append(c)
        i += 1
    f = "".join(cur)
    out.append(f.strip(" \t") if strip and not quoted else f)
    return out


_INTEGER = re.compile(r"[+-]?0*([0-9]{1,10})\Z")


def _convert(f, kind, call):
    """One field as what's type, or R's "scan() expected ..., got ..." error."""
    if kind == "character":
        return None if f == "NA" else f
    if f == "NA" or f == "":
        return None
    if kind == "double":
        from .access import _parse_number
        x = _parse_number(f)
        if x is not False and x is not None:
            return x
    elif kind == "integer":
        m = _INTEGER.match(f) if f.isascii() else None
        if m is not None and int(m.group(1)) <= 2147483647:
            return -int(m.group(1)) if f.startswith("-") else int(m.group(1))
    elif f in _LOGICAL:
        return _LOGICAL[f]
    raise RError("scan() expected '%s', got '%s'" % (_EXPECTED[kind], f), call)


def scan(sess, call, args):
    """scan(file, what = double(), sep = "", quiet = FALSE, text): the fields of a text connection (file, which wins
    over text as in R) or of text =, read as what's type, with R 4.5.3's "Read n items" (unless quiet) and its
    errors. Blank lines are skipped; a failed read consumes a connection's lines up to the line it failed on."""
    file, text, what = _arg(args, "file"), _arg(args, "text"), _arg(args, "what")
    state = None
    if file is not MISSING and not (isinstance(file, RVector) and file.type == "character" and file.data == [""]):
        if isinstance(file, RVector) and file.type == "character":
            # gate: scan() of a file refused (a file route, until the file slices go through the file gate: §9)
            raise NotSupported("scan() of a file")
        k, state = _connection(sess, file, call)
        if not isinstance(state, _TextIn):
            raise NotSupported("scan() from the console")
        lines = state.lines[state.pos:]
    elif text is not MISSING:
        lines = _text_lines(text, call)
    else:
        raise NotSupported("scan() from the console")
    if what is MISSING:
        kind = "double"
    elif isinstance(what, RVector) and what.type in ("double", "integer", "character", "logical"):
        kind = what.type
    elif getattr(what, "type", None) == "list" and not what.data:
        raise RError("empty 'what' specified", call)
    else:
        raise NotSupported("scan(what =) of this kind")
    sep = _arg(args, "sep")
    if sep is MISSING:
        sep = ""
    elif isinstance(sep, RVector) and sep.type == "character" and len(sep.data) == 1 and sep.data[0] is not None \
            and len(sep.data[0]) <= 1:
        sep = sep.data[0]
        if len(sep.encode("utf-8")) > 1:
            raise RError("invalid 'sep' value: must be one byte", call)
    else:
        raise NotSupported("scan(sep =) of this kind")
    quiet = _arg(args, "quiet")
    if quiet is MISSING:
        quiet = False
    elif isinstance(quiet, RVector) and quiet.type in ("logical", "integer", "double") and len(quiet.data) == 1 and \
            quiet.data[0] is not None and quiet.data[0] == quiet.data[0]:
        quiet = bool(quiet.data[0])
    else:
        raise NotSupported("scan(quiet =) of this kind")
    character = kind == "character"
    quotes = "\"'" if character else ""
    # (at most a field per separator, or per two characters with white space; each field's text and its value,
    # reserved before any is built)
    bound = sum((line.count(sep) + 1) if sep else (len(line) + 1) // 2 for line in lines)
    with mem.reserve(bound, kind, (bound, "character"), extra_bytes=sum(map(len, lines))):
        out = []
        for i, line in enumerate(lines):
            # (a blank line is skipped: an empty one, or for numbers one of blanks only, R 4.5.3)
            if line == "" or (not character and not line.strip(" \t")):
                continue
            try:
                out.extend(_convert(f, kind, call) for f in _fields(line, sep, quotes, not character))
            except RError:
                if state is not None:
                    state.pos += i + 1
                raise
        if state is not None:
            state.pos = len(state.lines)
    if not quiet:
        sess.write_err("Read %d item%s\n" % (len(out), "" if len(out) == 1 else "s"))
    return RVector(kind, out)


# (the arguments scan() takes here; any other is refused before an argument is evaluated: base.PREFLIGHT)
SCAN_FORMALS = frozenset(("file", "what", "sep", "quiet", "text"))

ENTRIES = {"textConnection": textConnection, "readLines": readLines, "writeLines": writeLines, "close": close,
           "stdout": stdout, "stderr": stderr, "scan": scan}
