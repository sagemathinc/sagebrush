"""casefold(), strtrim(), make.unique(), utf8ToInt(), intToUtf8() and capture.output(), as R 4.5.3 gives them
(rill-tests/everyday/test_5.R, R as a black box; the manual's pages of those names).  Loaded at the first call of one.

- casefold(x, upper = FALSE) is tolower(x), or toupper(x); upper is read first.
- strtrim(x, width) is each string's longest start of at most width columns (nchar(type = "width")'s: 2 for a wide
  character, 0 for a combining mark or a control character), width recycled along x; x's names and dim are kept.
- make.unique(names, sep) puts sep and 1, 2, ... after a repeated string, passing over the strings that are there.  The
  first NA stays NA, the next are "NA" with a number.
- utf8ToInt(x) is the code points of one string; intToUtf8(x) the string of them, zeros left out, NA when one is NA, a
  surrogate or past U+10FFFF; multiple = TRUE gives a string for each.
- capture.output(...) evaluates its arguments in turn where they were written, prints the ones that are visible, by a
  print method the global environment finds, and is the lines of what was written meanwhile, to stdout or, with type =
  "message", to stderr.  An error, a return() or a break in an argument ends the capture, and what was captured is
  dropped.  The end of a capture of stderr ends those around it too.
Refused: capture.output(file =) other than NULL, intToUtf8() of a negative number (R makes a string of bytes that aren't
UTF-8), values of a class or with attributes of their own, and capture.output() of a value where the program has a print
method that R would use there and not at the prompt, or the other way round (_check_method).
Not as R yet: a warning or an error raised in an argument of capture.output() itself, outside any function of the
user's, is shown without a call.

Memory (design §8.5): each reserves its result before it builds it; what capture.output() holds is checked as it grows.
"""

from . import mem
from .access import _to
from .eval import PLAIN, Callback, Formals, Lang, LazyArg, NotSupported, RError, _condition
from .frames import is_df, make_unique, unique_bytes
from .onneed import flag, needed, on_need
from .strings import CHAR_BYTES, _arg, _as_chars, _chars_bytes, _keep_names, _trim_value
from .values import MISSING, NULL, RBuiltin, RClosure, RList, RVector, Sym, chr_, has_class, lgl

# (what capture.output() holds is checked in steps of at least this many characters)
STEP = 1 << 16
# (how many of its calls can be at work inside each other, R 4.5.3: those for stdout, and all: the next is an error)
NESTED, CONNECTIONS = 19, 125
# (what shows a print method who called it, or with what: these, and sys.call() and the rest of its kind)
_CALLER = frozenset(("substitute", "match.call", "parent.frame", "eval.parent", "dynGet"))
_SYS = frozenset(("call", "calls", "frame", "frames", "function", "nframe", "on.exit", "parent", "parents", "status"))
# (classes whose print method is R's own in capture.output(), whatever the program has: rill-tests/everyday/test_13.R)
_RS_PRINT = frozenset(("noquote", "rle", "proc_time", "factor", "Date", "difftime", "data.frame", "table", "lm",
                       "formula", "summaryDefault", "condition"))
# (the classes of a value without a class attribute, and the default)
_BASIC = ("default", "numeric", "integer", "double", "character", "logical", "complex", "list", "matrix", "array",
          "function", "NULL", "name", "call", "environment", "expression")
# (its formals after the dots, matched by their whole names)
_AFTER_DOTS = frozenset(("file", "append", "type", "split"))


def _refuse_type(sess, v, to, call):
    from .listops import function_type
    raise RError("cannot coerce type '%s' to vector of type '%s'" % (function_type(sess, v), to), call)


def _text(sess, v, what):
    """v as strings, as as.character() gives them: v itself when it is of strings.  what: the function, for a refusal.
    (R converts inside the function: its error names a call of R's own, so ours names none)"""
    if isinstance(v, (RBuiltin, RClosure)):
        _refuse_type(sess, v, "character", PLAIN)
    if isinstance(v, Sym):
        return chr_([v.name])
    if isinstance(v, RList) and not is_df(v) and (not v.attrs or v.attrs.keys() == {"names"}):
        from .listops import _Keep, text_of
        try:
            return text_of(v)
        except _Keep:
            raise NotSupported("%s of a list with this in it" % what) from None
    return v


def _integers(sess, v, what, call):
    """v's elements as R's integer coercion gives them, with its warnings."""
    if isinstance(v, (RBuiltin, RClosure)):
        _refuse_type(sess, v, "integer", call)
    if v is NULL:
        return []
    if isinstance(v, RList) and not is_df(v):
        from .listops import _Keep, numbers_of
        try:
            return numbers_of(sess, v, "integer", call).data
        except _Keep:
            raise NotSupported("%s of a list with this in it" % what) from None
    if not isinstance(v, RVector) or isinstance(v, RList):
        raise NotSupported("%s of this kind of value" % what)
    return _to(v, "integer", call, sess, call)


def _casefold(sess, call, args):
    given = dict(args)
    upper = yield from flag(PLAIN, given, "upper", "casefold", False)
    x = _text(sess, (yield from needed(given, "x", "casefold", call, own=True)), "casefold()")
    # (with what is checked of toupper()'s own argument: a table, a value of class "noquote")
    return sess._apply(sess.builtins["toupper" if upper else "tolower"], call, [("x", x)])


def _columns(c):
    from .uchar import klass
    o = ord(c)
    if o < 32 or 127 <= o < 160:
        return 0
    k = klass(o) if o > 126 else 1
    # (a character without a glyph of its own is one column wide, or two in the blocks of ideographs)
    return k if k < 3 else 2 if 0xF900 <= o < 0xFB00 or 0x20000 <= o < 0x40000 else 1


def _cut(s, width):
    """How many characters of s its first width columns hold."""
    if s.isascii() and s.isprintable():
        return min(len(s), width)
    for i, c in enumerate(s):
        width -= _columns(c)
        if width < 0:
            return i
    return len(s)


def strtrim(sess, call, args):
    x = _text(sess, _arg(args, "x"), "strtrim()")
    n = len(x.data) if isinstance(x, RVector) else 0
    with mem.reserve(n, "character", (n, "character"),
                     extra_bytes=mem.text_extra(x) if n and x.type != "character" else 0):
        data = _as_chars(x, "strtrim()")
        if not data:
            return _keep_names("character", [], x, coerced=True) if x is not NULL else chr_([])
        width = _integers(sess, _arg(args, "width"), "strtrim(width =)", call)
        k = len(width)
        if not k or k < n and n % k or any(w is None or w < 0 for w in width):
            raise RError("invalid 'width' argument", call)
        with mem.reserve(0, "character", extra_bytes=_chars_bytes(data)):
            cut = [None if s is None else s[:_cut(s, width[i % k])] for i, s in enumerate(data)]
            return _keep_names("character", cut, x, coerced=True)


def _strtrim(sess, call, args):
    given = dict(args)
    x = yield from needed(given, "x", "strtrim", call, own=True)
    # (as.character(x) comes before width is read: strtrim(sum, stop("w")) is the coercion's error)
    _text(sess, x, "strtrim()")
    width = yield from needed(given, "width", "strtrim", call, own=True)
    return sess._apply(strtrim, call, [("x", x), ("width", width)])


def make_unique_(sess, call, args):
    names, sep = _arg(args, "names"), _arg(args, "sep")
    if not isinstance(names, RVector) or names.type != "character":
        raise RError("'names' must be a character vector", call)
    if sep is MISSING:
        sep = "."
    elif not isinstance(sep, RVector) or sep.type != "character" or len(sep.data) != 1:
        raise RError("'sep' must be a character string", call)
    else:
        sep = "NA" if sep.data[0] is None else sep.data[0]
    data = names.data
    longest = max((2 if s is None else len(s) for s in data), default=0) + len(sep)
    with mem.reserve(len(data), "character", extra_bytes=unique_bytes(len(data), longest)):
        return chr_(make_unique(data, sep))


def utf8_to_int(sess, call, args):
    x = _arg(args, "x")
    if not isinstance(x, RVector) or x.type != "character" or not x.data:
        raise RError("argument must be a character vector of length 1", call)
    if len(x.data) > 1:
        sess.warn("argument should be a character vector of length 1\nall but the first element will be ignored", call)
    s = x.data[0]
    if s is None:
        return RVector("integer", [None])
    with mem.reserve(len(s), "integer"):
        return RVector("integer", list(map(ord, s)))


def _switch(call, args, formal):
    v = _arg(args, formal)
    if v is MISSING:
        return False
    on = _trim_value(v)
    if on is None:
        raise RError("argument '%s' must be TRUE or FALSE" % formal, call)
    return on


def int_to_utf8(sess, call, args):
    x = _arg(args, "x")
    n = len(x.data) if isinstance(x, RVector) else 0
    with mem.reserve(n, "integer"):
        if has_class(x, "factor"):
            raise RError("argument 'x' must be an integer vector", call)
        points = _integers(sess, x, "intToUtf8()", call)
        multiple = _switch(call, args, "multiple")
        pairs = _switch(call, args, "allow_surrogate_pairs")
        if any(p is not None and p < 0 for p in points):
            raise NotSupported("intToUtf8() of a negative number")
        if multiple:
            if pairs:
                sess.warn("allow_surrogate_pairs = TRUE is incompatible with multiple = TRUE and will be ignored", call)
            with mem.reserve(n, "character", extra_bytes=CHAR_BYTES * n):
                return chr_([None if p is None or 0xD800 <= p < 0xE000 or p > 0x10FFFF else chr(p) if p else ""
                             for p in points])
        with mem.reserve(1, "character", extra_bytes=(CHAR_BYTES + 8) * n):
            out, high = [], None
            for p in points:
                if high is not None:
                    if p is None or not 0xDC00 <= p < 0xE000:
                        return chr_([None])
                    p, high = 0x10000 + (high - 0xD800 << 10) + p - 0xDC00, None
                elif p is not None and pairs and 0xD800 <= p < 0xDC00:
                    high = p
                    continue
                if p is None or 0xD800 <= p < 0xE000 or p > 0x10FFFF:
                    return chr_([None])
                if p:
                    out.append(chr(p))
            return chr_([None if high is not None else "".join(out)])


def _stream(v):
    """capture.output(type =)'s choice: "output" or "message"."""
    choices = ("output", "message")
    if v is NULL:
        return "output"
    if not isinstance(v, RVector) or v.type != "character":
        raise RError("'arg' must be NULL or a character vector", PLAIN)
    if tuple(v.data) == choices and not v.attrs:
        return "output"
    if len(v.data) != 1:
        raise RError("'arg' must be of length 1", PLAIN)
    for name in choices:
        if v.data[0] and name.startswith(v.data[0]):
            return name
    raise RError("'arg' should be one of \u201coutput\u201d, \u201cmessage\u201d", PLAIN)


def _used_by(sess, f):
    """The names that f, a function of the program's, uses in its defaults and its body, and those that the program's
    own functions among them use: as a call, a value (lapply(x, print)) or a string (do.call("print", ...))."""
    names, seen, todo = set(), set(), [(f.definition, f.enclosing)]

    def used(name, frame):
        if name in names:
            return
        names.add(name)
        while frame is not None and name not in frame.bindings:
            frame = frame.parent
        g = (sess.globals if frame is None else frame.bindings).get(name)
        if isinstance(g, RBuiltin):
            names.add(g.name)  # (p <- parent.frame)
        if isinstance(g, RClosure) and id(g) not in seen:
            seen.add(id(g))
            todo.append((g.definition, g.enclosing))
    while todo:
        e, frame = todo.pop()
        if isinstance(e, Sym):
            used(e.name, frame)
        elif isinstance(e, Formals):
            todo += [(v, frame) for _, v in e.items]
        elif isinstance(e, Lang):
            parts = [v for _, v in e.args]
            if isinstance(e.fn, Sym) and e.fn.name in ("$", "@"):
                parts = parts[:1]  # (the other is a field's name)
            todo += [(v, frame) for v in [e.fn] + parts]
        elif isinstance(e, RVector) and e.type == "character" and len(e.data) == 1 and e.data[0]:
            used(e.data[0], frame)
    return names


def _check_method(sess, v):
    """Refuse v where R 4.5.3 prints it, or an element of it, by another method than Rill does (rill-tests/everyday/
    test_13.R): a method of the program's for a basic type is used, R's own is where it has one, whatever the program
    has, and what a method sees of its caller differs."""
    own = {name[6:]: f for name, f in sess.globals.items()
           if name.startswith("print.") and isinstance(f, (RClosure, RBuiltin))}
    if not own:
        return
    from .formula import class_of
    from .values import user_marked

    def refuse(c):
        raise NotSupported("capture.output() of a value the program's own print.%s() is for" % c)
    todo, outer = [v], True
    while todo:
        v = todo.pop()
        classes = list(class_of(v))
        if "class" not in (getattr(v, "attrs", None) or ()):
            kind = getattr(v, "type", None)
            # (an element of a list is printed by its class attribute alone)
            for c in classes + ([kind, "numeric"] if kind in ("integer", "double") else [kind]) if outer else ():
                if c in own:
                    refuse(c)
            if isinstance(v, RList):
                todo += v.data
        else:
            found = next((c for c in classes if c in own or c in _RS_PRINT), "default")
            if found in _RS_PRINT:
                if user_marked(v) and (found in own or "default" in own):
                    refuse(found if found in own else "default")
            elif found in own:
                if found == "default" or not user_marked(v):
                    refuse(found)
                _check_calls(sess, own, found)
            elif isinstance(v, RList):
                todo += v.data
        outer = False


def _check_calls(sess, own, c):
    """Refuse the program's own print method for class c where what it calls gives something else in R."""
    f = own[c]
    if not isinstance(f, RClosure):
        return
    if not f.definition.args[0][1].items:
        raise NotSupported("capture.output() of a value whose print method takes no arguments")
    names = _used_by(sess, f)
    for name in sorted(names):
        if name in _CALLER or name.startswith("sys.") and name[4:] in _SYS:
            raise NotSupported("capture.output() of a value whose print method uses %s()" % name)
    from .marks import INTERNAL_CLASSES, R_METHOD_CLASSES
    basic = next((b for b in own if b in _BASIC or b in _RS_PRINT or b in INTERNAL_CLASSES or b in R_METHOD_CLASSES), None)
    if basic and not names.isdisjoint(("print", "NextMethod")):
        raise NotSupported("capture.output() of a value whose print method may call the program's own print.%s()"
                           % basic)


def _print(sess, v):
    """Print v by a method the global environment finds, whatever function is running."""
    from .base import print_value
    saved = sess.frame, sess.scopes, sess.data_columns
    sess.frame, sess.scopes, sess.data_columns = None, [], None
    try:
        _check_method(sess, v)
        # (R's own method for its class comes before the program's: everyday/test_13.R captured-own-method-factor)
        print_value(sess, v, inside=True)
    finally:
        sess.frame, sess.scopes, sess.data_columns = saved


def _captured(sess, args):
    given = {tag: v.expr if isinstance(v, LazyArg) else v for tag, v in args if tag in _AFTER_DOTS}
    stream = _stream((yield given["type"])) if "type" in given else "output"
    if "file" in given and (yield given["file"]) is not NULL:
        raise NotSupported("capture.output(file =) other than NULL")
    split = (yield given["split"]) if "split" in given else lgl([False])
    if stream == "message":
        if _condition(split, PLAIN):
            raise RError("cannot split the message connection", PLAIN)
        split = False
    else:
        split = _trim_value(split)
        if split is None:
            raise RError("invalid 'split' argument", PLAIN)
    text, waiting = [], 0
    write = sess.write_out if stream == "output" else sess.write_err
    out, err = getattr(sess.write_out, "level", 0), getattr(sess.write_err, "level", 0)
    if out + err >= CONNECTIONS:
        raise RError("all %d connections are in use" % (CONNECTIONS + 3), PLAIN)
    if stream == "output" and out >= NESTED:
        raise RError("sink stack is full", PLAIN)
    if stream == "message":
        # (its end gives stderr back, not the capture around it: R 4.5.3)
        write = getattr(write, "real", write)

    size = 0

    def keep(s):
        nonlocal size, waiting
        # (and the string's own size, for many short ones)
        k = len(s) + 16
        size += k
        waiting += k
        if waiting >= STEP:
            waiting = 0
            # (what is held already is in the measured use: room for as much again joined, and in lines)
            with mem.reserve(0, "character", extra_bytes=2 * CHAR_BYTES * size):
                pass
        text.append(s)
        if split:
            write(s)

    def to(writer):
        if stream == "output":
            sess.write_out = writer
        else:
            sess.write_err = writer

    keep.level = 1 + (out if stream == "output" else err)
    keep.real = write
    to(keep)
    try:
        for tag, v in args:
            if tag not in _AFTER_DOTS:
                # (the evaluator closes this on an error, a return() or a break in it)
                value = yield v.expr if isinstance(v, LazyArg) else v
                if sess.visible:
                    _print(sess, value)
    finally:
        to(write)
    with mem.reserve(0, "character", extra_bytes=2 * CHAR_BYTES * size):
        text = "".join(text)
        with mem.reserve(text.count("\n") + 1, "character"):
            lines = text.split("\n")
            if not lines[-1]:
                lines.pop()
            return chr_(lines)


def capture_output(sess, call, args):
    # (its frames on an error's "Calls:" line, as R 4.5.3 shows them: capture.output -> withVisible -> f; a function
    # called in an argument at the prompt is the fourth, though)
    return Callback(_captured(sess, args), frame_call=PLAIN, frame_names=("capture.output", "withVisible"), depth=2)


ENTRIES = {"casefold": on_need("casefold", _casefold), "strtrim": on_need("strtrim", _strtrim), "make.unique": make_unique_,
           "utf8ToInt": utf8_to_int, "intToUtf8": int_to_utf8, "capture.output": capture_output}
