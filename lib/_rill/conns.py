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
    # Split strings may use four bytes per character. Removing a leading BOM
    # also copies the first line while the split still holds its original.
    text_bytes = sum(len(s) * (1 if s.isascii() else 4) for s in v.data if s is not None)
    if v.data and v.data[0] and v.data[0].startswith("\ufeff"):
        text_bytes += 4 * len(v.data[0])
    with mem.reserve(count, "character", extra_bytes=text_bytes):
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


# (the arguments each takes here; a literal file name, or any other argument, is refused before an argument is
# evaluated: base.PREFLIGHT)
_ALLOWED = {"readLines": ("con", "n"), "writeLines": ("text", "con", "sep"),
            "scan": ("file", "what", "sep", "quiet", "text")}


def preflight(call, plan):
    name = call.fn.name
    for formal, (_, value) in zip(plan, call.args):
        if formal is not None and formal not in _ALLOWED[name]:
            raise NotSupported("%s(%s =)" % (name, formal))
        if not isinstance(value, RVector):
            continue
        if formal == "n" and not (value.type in ("integer", "double", "logical") and len(value.data) == 1):
            raise NotSupported("readLines(n =) of this kind")
        if formal in ("con", "file") and value.type == "character" and value.data != [""]:
            # gate: a literal file name refused before evaluation (a file route, until the file slices: §9)
            raise NotSupported("%s() of a file" % name)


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
    elif isinstance(n, RVector) and n.type == "logical" and len(n.data) == 1:
        # (a logical n is not a count, R 4.5.3: n = TRUE and n = NA are both an invalid 'n')
        raise RError("invalid 'n' argument", call)
    elif isinstance(n, RVector) and n.type in ("integer", "double") and len(n.data) == 1:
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


def _quoted(lines, row, i, sep, eof):
    """Read a quoted field, including line breaks. Keep at most one fragment per physical line. With white space, a
    backslash before the quote character escapes it and any other backslash is kept ('"a\\b"' is 'a\\b'). A quote
    never closed takes the rest of the input, each line ended by "\\n", and eof is set so scan() warns "EOF within
    quoted string", R 4.5.3."""
    q = lines[row][i]
    escape = q + q if sep else "\\" + q
    start = i + 1
    parts = []
    while row < len(lines):
        line = lines[row]
        j = start
        while j < len(line):
            if line.startswith(escape, j):
                j += 2
            elif line[j] == q:
                parts.append(line[start:j].replace(escape, q))
                return "\n".join(parts), row, j + 1
            else:
                j += 1
        parts.append(line[start:].replace(escape, q))
        row += 1
        start = 0
    eof.append(True)
    return "\n".join(parts) + "\n", len(lines) - 1, len(lines[-1])


def _fields(lines, row, sep, character, eof):
    """One record and its final line. With sep = "\\n" quoting is off, even for character fields.

    Quotes are for character input only (a number's quotes are part of its field), R 4.5.3:
    - with sep, a quote opens anywhere in a field and its text joins the field without the quotes, a doubled quote
      inside being one quote: '"a ""b"" c"' is 'a "b" c', 'ab"cd"' is 'abcd', ' "a b" ' is ' a b ';
    - with white space, a quote opens only at a field's start and its closing quote ends the field: '"ab"cd' is
      "ab" then "cd"; a quote inside a field is a character of it ('a"b' is 'a"b').
    A quoted field may span lines (joined with "\\n")."""
    quotes = "\"'" if character and sep != "\n" else ""
    out = []
    i = 0
    line = lines[row]
    if not sep:
        while True:
            while i < len(line) and line[i] in " \t":
                i += 1
            if i == len(line):
                return out, row
            if line[i] in quotes:
                field, row, i = _quoted(lines, row, i, sep, eof)
                line = lines[row]
            else:
                start = i
                while i < len(line) and line[i] not in " \t":
                    i += 1
                field = line[start:i]
            out.append(field)
    cur = []
    while True:
        if i < len(line) and line[i] in quotes:
            field, row, i = _quoted(lines, row, i, sep, eof)
            cur.append(field)
            line = lines[row]
            continue
        j = i
        while j < len(line) and line[j] != sep and line[j] not in quotes:
            j += 1
        cur.append(line[i:j])
        i = j
        if i < len(line) and line[i] in quotes:
            continue
        field = "".join(cur)
        # (a number's blanks are dropped, inside it too: '1 000' with sep = "," is 1000, R 4.5.3)
        out.append(field.replace(" ", "").replace("\t", "") if not character else field)
        if i == len(line):
            return out, row
        cur = []
        i += 1


def _unread(state, i, k, sep):
    """After field k of line i failed to convert, leave the rest of that line to be read next, as R 4.5.3 does: with
    sep, what follows the failed field's separator ('1,x,20,30' leaves '20,30'; '1,x,' leaves ''); with white space,
    what follows the blanks after the failed field and one more character, which R has already read ('1 x 123 456'
    leaves '23 456'). Nothing is left when only blanks follow the failed field. (A field that fails is never quoted:
    only numbers and logicals fail.)"""
    line = state.lines[i]
    if sep:
        parts = line.split(sep)
        rest = sep.join(parts[k + 1:]) if k + 1 < len(parts) else None
    else:
        starts = [m.start() for m in _TOKEN.finditer(line)]
        rest = line[starts[k + 1] + 1:] if k + 1 < len(starts) else None
    if rest is None:
        state.pos = i + 1
    else:
        state.lines[i] = rest
        state.pos = i


_TOKEN = re.compile(r"[^ \t]+")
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
        lines, start = state.lines, state.pos
    elif text is not MISSING:
        lines, start = _text_lines(text, call), 0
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
    elif isinstance(sep, RVector) and sep.type == "character" and len(sep.data) == 1 and sep.data[0] is not None:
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
    # _quoted holds one fragment per physical line. With a separator, _fields also
    # retains each quoted run and the unquoted text before it until the field joins.
    # Each such pair needs two quotes. The field allowance covers its trailing text.
    bound = chars = 0
    fragments = len(lines) - start if character else 0
    mixed = character and sep not in ("", "\n")
    for i in range(start, len(lines)):
        line = lines[i]
        bound += line.count(sep) + 1 if sep else (len(line) + 1) // 2
        chars += len(line)
        if mixed:
            fragments += line.count('"') + line.count("'")
    with mem.reserve(bound, kind, (bound, "character"), (fragments, "character"), extra_bytes=12 * chars):
        out = []
        eof = []
        i = start
        while i < len(lines):
            line = lines[i]
            # (a blank line is skipped: an empty one, or for numbers one of blanks only, R 4.5.3; a blank that is the
            # separator is not blank: "\t" with sep = "\t" is two missing fields)
            if line == "" or (not character and not line.strip(" \t".replace(sep, "") if sep else " \t")):
                i += 1
                continue
            fields, end = _fields(lines, i, sep, character, eof)
            if eof:
                sess.warn("EOF within quoted string", call)
                del eof[:]
            # (a line that is only an empty quoted field, '""', is a blank line, R 4.5.3)
            if character and fields == [""] and end == i and lines[i].strip(" \t") in ('""', "''"):
                i = end + 1
                continue
            for k, f in enumerate(fields):
                try:
                    out.append(_convert(f, kind, call))
                except RError:
                    if state is not None:
                        _unread(state, i, k, sep)
                    raise
            i = end + 1
        if state is not None:
            state.pos = len(state.lines)
    if not quiet:
        sess.write_err("Read %d item%s\n" % (len(out), "" if len(out) == 1 else "s"))
    return RVector(kind, out)


ENTRIES = {"textConnection": textConnection, "readLines": readLines, "writeLines": writeLines, "close": close,
           "stdout": stdout, "stderr": stderr, "scan": scan}
