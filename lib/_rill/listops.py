"""What builtins written for vectors do with a plain list (R 4.5.3, rill-tests/list/test_71.R): a loop such as
x <- NULL; for (i in 1:3) x[[i]] <- i^2 makes a list, and R lets most uses of it as a vector through.  A first-use
module: eval.Session._apply comes here only when a builtin has refused its arguments and one of them is a list, so a
vector's operations never pay for it.  operand() gives R's result, by the rule fitted here for that builtin, raises R's
error, or lets the refusal stand (_Keep).

The rules, observed:
- as text (paste, nchar, sprintf's %s, match(), ==  with a string) a list's element of one value is that value's text,
  any other its deparse: "2:3", "c(1.5, 2)", "NULL", "list(1)";
- as numbers or logicals (as.numeric, ==  with a number, cumsum, sprintf's %f) each element is at most one value,
  converted on its own with its own warning (none, or a list, is NA); else "'list' object cannot be coerced to type 'double'";
- functions that pick elements (rev, rep, head, tail) or join them (c) give a list;
- sum, max, median, arithmetic and cat refuse one, each with its own message;
- a Date or time difference beside a list is its numbers in a comparison, and an element of one its number as text.

Where R's error names a call inside its own code, the error here names none ("Error: 'x' must be atomic").
"""

from . import mem
from .eval import NotSupported, RError
from .values import GLOBAL_ENV, MISSING, NULL, Lang, RBuiltin, RClosure, RExpr, RList, RPairlist, RVector, ShownCall, Sym, cplx_parts, has_class

# (an element's text made from its parts: refused past this many, a list shared many times over deparses to more)
_PARTS = 100000


class _Keep(NotSupported):
    """The builtin's own refusal stands; where nothing was refused before (factor(), gl(), setNames() call text_of()
    themselves), a refusal in words of its own."""

    def __init__(self, what="a list holding this kind of element"):
        NotSupported.__init__(self, what)


def _plain(x):
    return not x.attrs or set(x.attrs) == {"names"}


def _bare(v):
    """An atomic vector without a class, a dim or any attribute but names."""
    return isinstance(v, RVector) and _plain(v)


def _names(x):
    return x.attrs.get("names") if x.attrs else None


# ---------------------------------------------------------------- elements as text

def _deparsed(v, budget, measure=False):
    """v as deparsed inside a list element's text: an integer range as a:b, integers without L, NA of every type as NA,
    a string quoted, attributes but names ignored.  A line of more than 500 bytes ends before the next element, or
    before a vector's ")"; a list's elements then go on one level deeper, 4 spaces each up to the fourth level, then 2,
    a vector's at the level it is in (R 4.5.3).  By an explicit stack: a list may be nested thousands deep.
    measure: nothing is kept, and the value is (the text's bytes, those of its parts and the stack until they are
    joined); an indent is counted without being made, as many of them are most of a deep list's text."""
    from . import fmt
    if measure:
        with mem.Held() as held:
            return _walk(v, budget, fmt, _Measure(held))
    return _walk(v, budget, fmt, _Parts())


# (a string's header and its place in a list that grows: 49 to 76 and 9 bytes on CPython 3.14, rounded up; a stack's
# entry: a list of three, a number and its place)
_PART_BYTES = 96
_LEVEL_BYTES = 160


class _Parts(list):
    """The parts of a text."""
    __slots__ = ()

    def indent(self, width):
        self.append("\n" + " " * width)

    def deep(self, depth):
        pass

    def done(self):
        return "".join(self)


class _Measure:
    """Takes a text's parts as _Parts does and keeps their sizes only."""
    __slots__ = ("held", "chars", "count", "parts", "wide", "depth", "room")

    def __init__(self, held):
        self.held, self.chars, self.count, self.parts, self.wide, self.depth, self.room = held, 0, 0, 0, 1, 0, 1024

    def append(self, s):
        n = len(s)
        if not s.isascii():
            from .base import _char_bytes
            b = _char_bytes(s)
            self.wide = max(self.wide, b)
            self.parts += b * n
        else:
            self.parts += n
        self.chars += n
        self.count += 1

    def indent(self, width):
        self.chars += 1 + width
        self.parts += 1 + width
        self.count += 1

    def deep(self, depth):
        if depth > self.depth:
            self.depth = depth
            if depth > self.room:
                # (the stack of this first walk, before it doubles)
                self.held.add(mem.reserve(0, "list", extra_bytes=_LEVEL_BYTES * self.room))
                self.room *= 2

    def done(self):
        return (_PART_BYTES + self.wide * self.chars,
                self.parts + _PART_BYTES * self.count + _LEVEL_BYTES * self.depth)


def _walk(v, budget, fmt, out):
    """v's text put into out part by part (_deparsed)."""
    width, level = 0, 0

    def put(s):
        nonlocal width
        out.append(s)
        width += len(s) if s.isascii() else len(s.encode("utf-8", "surrogatepass"))

    def newline():
        nonlocal width
        width = 4 * min(level, 4) + 2 * max(level - 4, 0)
        out.indent(width)

    # (each entry: a value, or [list, its next element, whether a line ended in it])
    stack = [v]
    while stack:
        out.deep(len(stack))
        v = stack.pop()
        if isinstance(v, list):
            x, i, broken = v
            if i == len(x.data):
                put(")")
                level -= broken
                continue
            if i:
                put(", ")
            if width > _LINE:
                level += not broken
                broken = True
                newline()
            nm = _tag(x, i, fmt)
            if nm:
                put(nm)
            stack += [x, i + 1, broken], x.data[i]
        elif v is NULL:
            put("NULL")
        elif isinstance(v, Sym):
            put(fmt.deparse_symbol(v.name))
        elif type(v) is RList:
            # (a data frame is its columns: fr2-frame-in-list, fr2-classed-list-in-list)
            budget[0] -= len(v.data) + 1
            if budget[0] < 0:
                raise _Keep
            put("list(")
            stack.append([v, 0, False])
        elif isinstance(v, RVector):
            n = len(v.data)
            budget[0] -= n + 1
            if budget[0] < 0:
                raise _Keep
            if not n:
                put({"double": "numeric"}.get(v.type, v.type) + "(0)")
                continue
            if v.type == "integer" and n > 1 and None not in v.data:
                step = v.data[1] - v.data[0]
                if step in (1, -1) and all(b - a == step for a, b in zip(v.data, v.data[1:])):
                    put("%d:%d" % (v.data[0], v.data[-1]))
                    continue
            if n == 1 and _tags(v) is None:
                put(_quoted(v.data[0], v.type))
                continue
            put("c(")
            for i, e in enumerate(v.data):
                if i:
                    put(", ")
                    if width > _LINE:
                        newline()
                put(_tag(v, i, fmt) + _quoted(e, v.type))
            if width > _LINE:
                newline()
            put(")")
        else:
            raise _Keep
    return out.done()


_LINE = 500


def _tags(v):
    """The names an element's text shows: with one dimension its dimnames (fr2-one-dimension-in-list)."""
    if not v.attrs:
        return None
    from .access import names_or_1d
    return names_or_1d(v)


def _tag(v, i, fmt):
    names = _tags(v)
    if names is None:
        return ""
    nm = names.data[i]
    if nm is None:
        raise _Keep
    if len(nm) > 1000:
        with mem.hold(fmt.escape_bytes(nm)):
            return fmt.deparse_symbol(nm) + " = "
    return fmt.deparse_symbol(nm) + " = " if nm else ""


def _quoted(e, t):
    from . import fmt
    if e is None:
        return "NA"
    if t == "character":
        if fmt.plain_text(e):
            return '"%s"' % e
        with mem.hold(fmt.escape_bytes(e)):
            return '"' + fmt.escape_string(e) + '"'
    return _single(e, t)


def _single(e, t):
    if t == "complex" and e is not None and (e != e or e.imag - e.imag != 0):
        # (a part missing or NaN, or an infinite imaginary one: complex(real=1, imaginary=NaN), fr2-complex-nan-text,
        # fr2-complex-na-part, fr3-complex-odd-parts)
        from .fmt import _element
        return _element(RVector(t, [e]), e)
    from .base import coerce_elt
    s = coerce_elt(e, t, "character")
    return "NA" if s is None else s


def element_text(v, budget):
    """The text of one list element: a single value's own (NA_character_ stays NA; a string's with a name too, R 4.5.3:
    as.character(list(c(a = "x"), c(a = 1))) is "x" "c(a = 1)"), a class or dim ignored."""
    from . import fmt
    if isinstance(v, RVector) and len(v.data) == 1 and (v.type == "character" or _tags(v) is None):
        e = v.data[0]
        return e if v.type == "character" else "NA" if e is None else _single(e, v.type)
    if isinstance(v, Sym):
        # (as deparse() writes it: "`+`", "`a b`", R 4.5.3)
        return fmt.deparse_symbol(v.name)
    if v is MISSING:
        return ""
    if isinstance(v, (Lang, RExpr, RPairlist)):
        from .language import part_text
        return part_text(v, "list")
    return _deparsed(v, budget)


def text_room(x):
    """What as.character() of the list, expression vector or call x takes beside an allowance for each element's
    string, as (the bytes of the longer texts, those of the most parts one of them is joined from). Found by a first
    walk through x, which keeps nothing: a list of one element may hold many (fr3-one-column-frames), and a deep one's
    text is far longer than its values."""
    call = isinstance(x, Lang)
    data = [x.fn] + [a for _, a in x.args] if call else x.data
    n = len(data)
    long = any(mem.long_text_possible(v) for v in data if isinstance(v, RVector))
    budget, nodes = [_PARTS + n], [_CALL_PARTS if call else _PARTS + 10 * n]
    texts = parts = 0
    for v in data:
        if isinstance(v, RVector) and len(v.data) == 1 and (
                call or v.type == "character" or not v.attrs or _tags(v) is None):
            # (a string is the element's own)
            texts += mem.text_extra(v) if long else 0
        elif isinstance(v, Sym):
            texts += mem.text_bytes(v.name)
        elif v is MISSING:
            pass
        elif call or isinstance(v, (Lang, RExpr, RPairlist)):
            texts += _room(v, True, nodes)
        else:
            text, made = _deparsed(v, budget, True)
            texts += text
            parts = max(parts, made)
    return texts, parts


# (the most values a call's parts are counted to: a list shared many times over would never end)
_CALL_PARTS = 10 ** 7


def text_of(x, names=False):
    """List x as a character vector, as as.character() gives it (with names, x's names kept)."""
    n = len(x.data)
    with mem.reserve(n, "character", extra_bytes=sum(text_room(x))):
        budget = [_PARTS + n]
        out = RVector("character", [element_text(v, budget) for v in x.data])
        if names and _names(x) is not None:
            out.attrs = {"names": x.attrs["names"]}
        return out


def strings_of(v):
    """as.character() of a list, an expression vector or a call as a list of strings, for functions that take one of
    these as text; what has no text here is refused in words (_Keep)."""
    if not isinstance(v, Lang):
        return text_of(v).data
    from .language import as_character
    return as_character(v)


# ---------------------------------------------------------------- elements as numbers

def numbers_of(sess, x, to, call=None, names=False):
    """List x as a vector of type `to`, each element converted on its own; its warnings and error name call (None: as a
    primitive's)."""
    from .access import _to
    for v in x.data:
        if not isinstance(v, (RVector, RList)) or len(v.data) > 1:
            raise RError("'%s' object cannot be coerced to type '%s'" % (
                "pairlist" if isinstance(x, RPairlist) else "list", to), call)
    n = len(x.data)
    with mem.reserve(n, to):
        out = []
        for v in x.data:
            if not v.data or isinstance(v, RList):
                # (an empty vector or a list of one or none is NA, without a warning)
                out.append(None)
                continue
            t, e = v.type, v.data[0]
            if t == to:
                out.append(e)
            elif t == "complex":
                re, im = cplx_parts(e)
                if re is None or im is None:
                    out.append(None)
                elif to == "logical":
                    if re != re or im != im:
                        raise _Keep
                    out.append(e != 0)
                else:
                    if im != 0:
                        sess.warn("imaginary parts discarded in coercion", call)
                    out.append(re if to == "double" else _to(RVector("double", [re]), to, None, sess, call)[0])
            else:
                out.append(_to(RVector(t, [e]), to, None, sess, call)[0])
        r = RVector(to, out)
        if names and _names(x) is not None:
            r.attrs = {"names": x.attrs["names"]}
        return r


def _own(message):
    """An error R raises under a call of its own code: no call named."""
    err = RError(message)
    err.contextualized = True
    err.frames = []
    return err


def _error(message, call, *frames):
    err = RError(message, call)
    if frames:
        err.frames = list(frames)
    return err


# (typeof() of the functions R 4.5.3 makes neither closures nor builtins, and of those the evaluator's table of closures
# leaves out, by calling typeof() on each name Rill has)
_SPECIAL = frozenset(("[", "$", "[[", "[<-", "[[<-", "$<-", "log", "round", "signif", "rep"))
_CLOSURES = frozenset(("colnames<-", "rownames<-", "row.names<-", "dimnames<-", "url", "pipe", "fifo", "gzfile", "bzfile", "xzfile", "zstdfile", "unz",
                       "gzcon", "help", "?", "example", "demo", "help.start", "help.search", "stop"))


def function_type(sess, f):
    """typeof(f) for a function f: "closure", "builtin" or "special"."""
    if isinstance(f, RClosure):
        return "closure"
    if f.name in _SPECIAL:
        return "special"
    return "closure" if f.name in _CLOSURES or f.name != "interactive" and sess._r_closure(f.name) else "builtin"


# ---------------------------------------------------------------- operators

COMPARISONS = frozenset(("==", "!=", "<", ">", "<=", ">="))
ARITHMETIC = frozenset(("+", "-", "*", "/", "^", "%%", "%/%"))


def _is_time(v):
    from .dates import is_time
    return is_time(v) and "dim" not in v.attrs


def _within(sess, e, run):
    """run()'s value, its errors and warnings those of code inside one of R's methods: given by their message alone."""
    from .errors import signalled_after
    with signalled_after(sess):
        before = len(sess.warnings)
        try:
            return run()
        except RError as err:
            err.call, err.frames, err.bare = None, None, True
            raise
        finally:
            sess.warnings[before:] = [(None if c is e else c, m) for c, m in sess.warnings[before:]]


def _compare(sess, name, f, e, args):
    if len(args) != 2:
        raise _Keep
    a, b = args[0][1], args[1][1]
    other = b if isinstance(a, RList) else a
    if _is_time(other):
        # (by its numbers, whatever its unit, and a string in the list too: list("2024-01-05") == d is NA, R 4.5.3)
        plain = RVector(other.type, other.data, {"names": _names(other)} if _names(other) is not None else None)
        return _within(sess, e, lambda: _compare(sess, name, f, e, [(k, plain if v is other else v) for k, v in args]))
    if other is NULL:
        return RVector("logical", [])
    if not isinstance(other, RList) and not (isinstance(other, RVector) and "class" not in (other.attrs or ())):
        raise _Keep
    m, n = len(a.data), len(b.data)
    if not m or not n:
        if isinstance(other, RList):
            return RVector("logical", [])
        # (no values, with the attributes a vector of the list's length would give: list(1, 2) == matrix(numeric(), 2, 0)
        # has the matrix's dim, R 4.5.3)
        x = a if other is b else b
        with mem.reserve(len(x.data), "logical"):
            v = RVector("logical", [None] * len(x.data), {"names": _names(x)} if _names(x) is not None else None)
            return f(sess, e, [(k, v if o is x else o) for k, o in args])
    uneven = max(m, n) % min(m, n)
    longer = "longer object length is not a multiple of shorter object length"
    if isinstance(other, RList):
        if uneven:
            sess.warn(longer, e)
        raise RError("comparison of these types is not implemented", e)
    from .errors import signalled_after
    with signalled_after(sess):
        x = a if other is b else b
        at = len(sess.warnings)
        try:
            v = text_of(x, True) if other.type == "character" else numbers_of(sess, x, other.type, names=True)
        except RError:
            if uneven:
                sess.warnings.insert(at, (e, longer))
            raise
        mid = len(sess.warnings)
        r = f(sess, e, [(args[0][0], v), args[1]] if x is a else [args[0], (args[1][0], v)])
        if mid > at and len(sess.warnings) > mid:
            # (R warns of the lengths first, then of each element)
            sess.warnings[at:] = sess.warnings[mid:] + sess.warnings[at:mid]
        return r


def _arithmetic(sess, name, f, e, args):
    vals = [v for _, v in args]
    if len(vals) == 2 and name in ("+", "-") and any(map(_is_time, vals)):
        from . import dates
        raise dates._bare("non-numeric argument to binary operator")
    if any(not (v is NULL or isinstance(v, RList) or isinstance(v, RVector) and "class" not in (v.attrs or ()))
           for v in vals):
        raise _Keep
    if len(vals) == 1:
        raise RError("invalid argument to unary operator", e)
    raise RError("non-numeric argument to binary operator", e)


def _not(sess, name, f, e, args):
    if not args[0][1].data:
        if _names(args[0][1]) is not None:
            raise _Keep
        return RVector("logical", [])
    raise RError("invalid argument type", e)


def _logic(sess, name, f, e, args):
    timed = next((v for _, v in args if _is_time(v)), None)
    if timed is not None:
        from . import dates
        raise dates._bare('%s not defined for "Date" objects' % name) if has_class(timed, "Date") else dates.logic_error(e, timed)
    if any(not (isinstance(v, RList) or _bare(v) and v.data) for _, v in args):
        raise _Keep
    raise RError("operations are possible only for numeric, logical or complex types", e)


# ---------------------------------------------------------------- conversions and text

def _as_number(to):
    def h(sess, name, f, e, args):
        if len(args) != 1:
            raise _Keep
        return numbers_of(sess, args[0][1], to)
    return h


def _as_character(sess, name, f, e, args):
    if len(args) != 1:
        raise _Keep
    return text_of(args[0][1])


def _as_vector(sess, name, f, e, args):
    if len(args) > 1:
        raise _Keep
    return args[0][1]


def _paste(sess, name, f, e, args):
    return f(sess, e, [(k, text_of(v) if isinstance(v, RList) and k not in ("sep", "collapse", "recycle0") else v)
                       for k, v in args])


def _text_first(formal, names=False):
    """A function of text whose argument `formal` as.character() would read."""
    def h(sess, name, f, e, args):
        if any(isinstance(v, RList) and k != formal for k, v in args):
            raise _Keep
        return f(sess, e, [(k, text_of(v, names) if isinstance(v, RList) else v) for k, v in args])
    return h


def _sprintf(sess, name, f, e, args):
    from .strings import _sprintf_parse
    fmt_v = next((v for k, v in args if k == "fmt"), None)
    vals = [v for k, v in args if k != "fmt"]
    if not (isinstance(fmt_v, RVector) and fmt_v.type == "character") or \
            not all(isinstance(v, RList) or isinstance(v, RVector) for v in vals):
        raise _Keep
    lens = [len(fmt_v.data)] + [len(v.data) for v in vals]
    if min(lens) == 0:
        return RVector("character", [])
    if any(max(lens) % k for k in lens):
        raise _error("arguments cannot be recycled to the same length", e, "sprintf")
    # (a list is converted, as a whole, where the first format uses it first; a later format can't, R 4.5.3:
    # sprintf(c("%s", "x"), list("a", "b")) is "a" "x", sprintf(c("x", "%s"), list("a", "b")) an error)
    uses = [None] * len(vals)
    for j, s in enumerate(fmt_v.data):
        if s is None:
            continue
        for p in _sprintf_parse(s, len(vals), e)[0]:
            if isinstance(p, tuple):
                spec, k, star = p
                if star is not None and uses[star] is None:
                    uses[star] = "" if j else "*"
                if uses[k] is None:
                    uses[k] = "" if j else spec.group("conv")
            elif not isinstance(p, str):
                raise _Keep
    out, i = [], 0
    for k, v in args:
        if k != "fmt":
            if isinstance(v, RList):
                if uses[i] in (None, "s"):
                    v = text_of(v)
                elif uses[i] == "*":
                    raise _error("argument for '*' conversion specification must be a number", e, "sprintf")
                elif uses[i] and uses[i] in "feEgGaA":
                    try:
                        v = numbers_of(sess, v, "double", e)
                    except RError as err:
                        err.frames = ["sprintf"]
                        raise
                else:
                    raise _error("unsupported type", e, "sprintf")
            i += 1
        out.append((k, v))
    return f(sess, e, out)


def _format(sess, name, f, e, args):
    """format() of a list: each element's values formatted together and joined by ", "."""
    x = args[0][1]
    if not isinstance(x, RList) or any(k != "digits" for k, _ in args[1:]):
        raise _Keep
    try:
        return format_list(sess, f, e, x, args[1:])
    except NotSupported:
        raise _Keep from None


def format_list(sess, f, e, x, extra):
    """format(x) of list x, f being format() for a vector, called as e with the further arguments extra."""
    out = []
    with mem.reserve(len(x.data), "character"):
        for v in x.data:
            if v is NULL or isinstance(v, RList) and not v.data:
                out.append("NULL")
            elif isinstance(v, RVector) and not v.data:
                out.append("")
            elif isinstance(v, RVector):
                s = f(sess, e, [("x", RVector(v.type, v.data))] + extra)
                # (numbers trimmed, a complex's two parts each, strings as wide as each other: "1.5, 2.0, 100.0",
                # "1+1i, 200+300i" but "a , bb")
                out.append(", ".join("NA" if t is None else t if v.type == "character" else t.replace(" ", "") for t in s.data))
            else:
                raise NotSupported("format() of a list holding this value")
        return RVector("character", out, {"names": _names(x)} if _names(x) is not None else None)


def _cat(sess, name, f, e, args):
    """cat() writes what comes before a list, then fails on it; an empty list is an empty string."""
    sep = " "
    for k, v in args:
        if k == "sep":
            if not (_bare(v) and v.type == "character" and len(v.data) == 1 and v.data[0] is not None):
                raise _Keep
            sep = v.data[0]
        elif k in ("file", "fill", "labels", "append"):
            raise _Keep
    if "\n" in sep:
        raise _Keep
    args = [(k, RVector("character", [""]) if isinstance(v, RList) and not v.data else v) for k, v in args]
    items = [v for k, v in args if k != "sep"]
    at = next((i for i, v in enumerate(items) if isinstance(v, RList)), None)
    if at is None:
        return f(sess, e, args)
    if any(not (isinstance(v, RVector) and v.data) for v in items[:at]):
        raise _Keep
    if at:
        f(sess, e, [(None, v) for v in items[:at]] + [(k, v) for k, v in args if k == "sep"])
        sess.write_out(sep)
    raise RError("argument %d (type 'list') cannot be handled by 'cat'" % (at + 1), e)


# ---------------------------------------------------------------- summaries

def _summary(sess, name, f, e, args):
    """sum, prod, min and max stop at the first argument they can't take."""
    for k, v in args:
        if k == "na.rm":
            continue
        if isinstance(v, RList):
            raise RError("invalid 'type' (list) of argument", e)
        if v is NULL:
            continue
        if not isinstance(v, RVector) or "class" in (v.attrs or ()):
            raise _Keep
        if v.type == ("character" if name in ("sum", "prod") else "complex"):
            raise RError("invalid 'type' (%s) of argument" % v.type, e)
    raise _Keep


def _any_all(sess, name, f, e, args):
    out = []
    for k, v in args:
        if isinstance(v, RList) and k != "na.rm":
            if v.data:
                sess.warn("coercing argument of type 'list' to logical", e)
            v = numbers_of(sess, v, "logical")
        out.append((k, v))
    return f(sess, e, out)


def _mean(sess, name, f, e, args):
    if any(k not in ("x", "na.rm") for k, _ in args) or not isinstance(args[0][1], RList):
        raise _Keep
    # (as mean() of a string: NA, with its warning)
    return f(sess, e, [("x", RVector("character", ["a"]))])


def _range(sess, name, f, e, args):
    data = [(k, v) for k, v in args if k not in ("na.rm", "finite")]
    from .lists import unlist_
    v = unlist_(sess, e, [("x", RList([v for _, v in data])), ("use.names", RVector("logical", [False]))])
    if v is NULL:
        v = RVector("double", [])
    if not isinstance(v, RVector) or v.type == "complex":
        raise _Keep
    return f(sess, e, [(data[0][0], v)] + [(k, a) for k, a in args if k in ("na.rm", "finite")])


def _cumulative(sess, name, f, e, args):
    if len(args) != 1:
        raise _Keep
    return f(sess, e, [(args[0][0], numbers_of(sess, args[0][1], "double", names=True))])


def _which_extreme(sess, name, f, e, args):
    if len(args) != 1:
        raise _Keep
    return f(sess, e, [(args[0][0], numbers_of(sess, args[0][1], "double", e, names=True))])


def _which(sess, name, f, e, args):
    if len(args) != 1:
        raise _Keep
    raise _error("argument to 'which' is not logical", e, "which")


def _atomic_only(sess, name, f, e, args):
    """sort(), median() and quantile() of a list."""
    x = args[0][1]
    if len(args) != 1 or name != "sort" and (not x.data or any(_is_na(v) for v in x.data)):
        raise _Keep
    raise _own("'x' must be atomic")


def _spread(sess, name, f, e, args):
    if len(args) != 1:
        raise _Keep
    if name == "var":
        raise _error("is.atomic(x) is not TRUE", e, "var", "stopifnot")
    raise _own("is.atomic(x) is not TRUE")


def _order(sess, name, f, e, args):
    x = args[0][1]
    if len(args) != 1 or name == "rank" and (any(_is_na(v) for v in x.data) or
                                             len(x.data) < 2 and (not x.data or _names(x) is not None)):
        raise _Keep
    if len(x.data) < 2:
        return RVector("double" if name == "rank" else "integer", [1] * len(x.data))
    raise _error("unimplemented type 'list' in '%s'\n" % ("greater" if name == "rank" else "orderVector1"), e, name)


def _diff(sess, name, f, e, args):
    x = args[0][1]
    if len(args) != 1:
        raise _Keep
    if len(x.data) < 2:
        return RList([], {"names": RVector("character", [])} if _names(x) is not None else None)
    raise _own("non-numeric argument to binary operator")


# ---------------------------------------------------------------- tests

def _is_na(v):
    return isinstance(v, RVector) and len(v.data) == 1 and (
        v.data[0] is None or v.data[0] != v.data[0] or v.type == "complex" and None in cplx_parts(v.data[0]))


def _is_na_of(sess, name, f, e, args):
    x = args[0][1]
    if len(args) != 1:
        raise _Keep
    with mem.reserve(len(x.data), "logical"):
        out = [_is_na(v) for v in x.data]
        return RVector("logical", out, {"names": _names(x)} if _names(x) is not None else None)


def _no_default(sess, name, f, e, args):
    raise RError("default method not implemented for type 'list'", e)


# ---------------------------------------------------------------- picking and joining

def _pick(formal, names=True):
    """A function that only picks elements: run on their positions, then the list's elements at those."""
    def h(sess, name, f, e, args):
        x = next((v for k, v in args if k == formal), None)
        if not isinstance(x, RList) or sum(isinstance(v, RList) for _, v in args) != 1:
            raise _Keep
        n = len(x.data)
        with mem.reserve(n, "integer"):
            at = f(sess, e, [(k, RVector("integer", list(range(1, n + 1))) if v is x else v) for k, v in args])
        if not _bare(at) or at.attrs:
            raise _Keep
        own = _names(x) if names else None
        with mem.reserve(len(at.data), "list", *([(len(at.data), "character")] if own is not None else [])):
            # (rep() of an empty list past its end is NULLs, as an empty vector's is NAs)
            data = [NULL if i is None else x.data[i - 1] for i in at.data]
            if own is None:
                return RList(data)
            if None in at.data:
                raise _Keep
            return RList(data, {"names": RVector("character", [own.data[i - 1] for i in at.data])})
    return h


def join(args):
    """c() of values of which one is a list: a list of every element, a vector's each a vector of one."""
    from .base import _c_names
    # (by the class of the first value, a NULL too: r <- NULL; c(r, as.Date(1), list(2)) is a list of numbers, R 4.5.3)
    first = args[0][1]
    if isinstance(first, RVector) and "class" in (first.attrs or ()):
        before = [v for _, v in args[:next(i for i, (_, v) in enumerate(args) if isinstance(v, RList))]]
        if has_class(first, "Date") and all(k not in ("recursive", "use.names") for k, _ in args) and \
                all(v is NULL or _is_time(v) or _bare(v) and v.type != "character" for v in before):
            from . import dates
            raise dates._bare("do not know how to convert 'e' to class \u201cDate\u201d")
        raise _Keep
    total = boxes = 0
    for k, v in args:
        if k in ("recursive", "use.names"):
            raise _Keep
        if isinstance(v, RVector):
            boxes += len(v.data)
        elif not (v is NULL or isinstance(v, (Lang, Sym, RClosure, RBuiltin)) or isinstance(v, RList) and _plain(v)):
            raise _Keep
        total += len(v.data) if isinstance(v, (RVector, RList)) else v is not NULL
    named = any(v is not NULL and (k is not None or isinstance(v, (RVector, RList)) and _names(v) is not None)
                and (not isinstance(v, (RVector, RList)) or v.data) for k, v in args)
    with mem.reserve(total, "list", *([(total, "character")] if named else []), extra_bytes=256 * boxes):
        data, names = [], []
        for k, v in args:
            if v is NULL:
                continue
            if isinstance(v, RVector):
                data.extend(RVector(v.type, [x]) for x in v.data)
            elif isinstance(v, RList):
                data.extend(v.data)
            else:
                data.append(v)
                names.append(k or "")
                continue
            if named:
                names.extend(_c_names(k, v if isinstance(v, RList) else RVector(
                    v.type, v.data, None if _names(v) is None else {"names": _names(v)})))
        return RList(data, {"names": RVector("character", names)} if named else None)


def _c(sess, name, f, e, args):
    return join(args)


def _nodes(v, budget):
    """v and every value in it, attributes too, in one order for values with one structure; by an explicit stack of
    iterators (a list may be nested thousands deep)."""
    stack = [iter((v,))]
    while stack:
        v = next(stack[-1], None)
        if v is None:
            stack.pop()
            continue
        budget[0] -= 1 + (len(v.data) if isinstance(v, (RVector, RList, RExpr)) else 0)
        if budget[0] < 0:
            raise _Keep
        yield v
        if isinstance(v, (RList, RExpr)):
            stack.append(iter(v.data))
        elif isinstance(v, Lang):
            stack.append(a for _, a in v.args)
            stack.append(iter((v.fn,)))
        if isinstance(v, (RVector, RList, Lang)) and v.attrs:
            stack.append(iter([v.attrs[k] for k in _attrs(v)]))


def _attrs(v):
    """v's attributes, sorted (but the mark of automatic row names, equal to 1:n, R 4.5.3)."""
    return sorted(k for k in v.attrs or () if k != "automatic")


def _room(x, text=False, budget=None):
    """Bytes for the values in list x, one by one, and (text) their strings quoted and joined."""
    room = 0
    for v in _nodes(x, budget or [_PARTS + 10 * len(x.data)]):
        room += 256
        if text and isinstance(v, (Sym, Lang)):
            names = [v.name] if isinstance(v, Sym) else [nm for nm, _ in v.args if nm]
            room += sum(8 * len(s) for s in names)
        if isinstance(v, RVector):
            room += len(v.data) * mem.ELEMENT_BYTES["character"]
            if text and v.type == "character":
                room += sum(8 * len(e) for e in v.data if e is not None)
    return room


def _key(v, budget):
    """A hashable value equal for two elements exactly when identical() is TRUE of them."""
    out = []
    for v in _nodes(v, budget):
        if v is NULL or v is MISSING or v is GLOBAL_ENV:
            out.append(id(v))
            continue
        if isinstance(v, Sym):
            out.append(("symbol", v.name))
            continue
        if type(v) is Lang:
            kind, data = "call", tuple(nm for nm, _ in v.args)
        elif isinstance(v, RList):
            kind, data = "list", len(v.data)
        elif isinstance(v, RVector):
            kind, data = v.type, v.data
            if kind == "complex":
                data = [None if z is None else cplx_parts(z) for z in data]
                data = [z and tuple("NaN" if e is not None and e != e else e for e in z) for z in data]
            data = tuple("NaN" if kind == "double" and x is not None and x != x else x for x in data)
        else:
            raise _Keep
        out.append((kind, data, tuple(_attrs(v))))
    return tuple(out)


def _seen(x, last=False):
    """Whether each of list x's elements came before (last: comes after)."""
    n = len(x.data)
    if n < 2:
        return [False] * n
    # (each element's key holds its vectors' values and a tuple for each value, sized before any is made)
    with mem.reserve(n, "logical", (2 * n, "character"), extra_bytes=_room(x)):
        budget, seen, out = [_PARTS + 10 * n], set(), [False] * n
        for i in (range(n - 1, -1, -1) if last else range(n)):
            k = _key(x.data[i], budget)
            out[i] = k in seen
            seen.add(k)
        return out


def _distinct(x):
    return RList([v for v, d in zip(x.data, _seen(x)) if not d])


def _unique(sess, name, f, e, args):
    if len(args) != 1:
        raise _Keep
    return _distinct(args[0][1])


def _duplicated(sess, name, f, e, args):
    last = dict(args[1:]).get("fromLast")
    if len(args) > 2 or len(args) == 2 and not (last is not None and _bare(last) and last.type == "logical"
                                                and len(last.data) == 1 and last.data[0] is not None):
        raise _Keep
    return RVector("logical", _seen(args[0][1], last is not None and last.data[0]))


def _matchable(sess, e, v):
    if isinstance(v, RList):
        return text_of(v)
    if v is NULL:
        return RVector("character", [])
    from .access import _coercion
    if not isinstance(v, RVector):
        raise _Keep
    return _coercion("character")(sess, e, [("x", v)])


def _match(sess, name, f, e, args):
    """match() and %in% with a list: both sides compared as text."""
    if len(args) != 2 or any(k not in (None, "x", "table") for k, _ in args):
        raise _Keep
    return f(sess, e, [(k, _matchable(sess, e, v)) for k, v in args])


def _seq(sess, name, f, e, args):
    x = args[0][1]
    if len(args) != 1:
        raise _Keep
    n = len(x.data)
    with mem.reserve(n, "integer"):
        return RVector("integer", list(range(1, n + 1)))


def _column_text(v):
    """The name data.frame() gives a list's unnamed column: its deparse, integers with their L, a class as
    structure() writes it."""
    from . import fmt
    if v.type == "complex":
        raise _Keep
    data, names, t = v.data, _names(v), v.type
    if names is not None and not any(names.data):
        raise _Keep
    budget = [_PARTS]
    if not data or t in ("double", "character", "logical") and (None not in data or t == "logical"):
        s = _deparsed(RVector(t, data, {"names": names} if names is not None else None), budget)
    else:
        whole = {"integer": "NA_integer_", "double": "NA_real_", "character": "NA_character_"}[t]
        if len(data) > 60 and (t != "integer" or None in data):
            raise _Keep
        s = _deparsed(RVector(t, data), budget) if t == "integer" and len(data) > 1 else ""
        if ":" not in s or names is not None:
            each = [(whole if set(data) == {None} else "NA") if x is None else
                    str(x) + "L" if t == "integer" else _quoted(x, t) for x in data]
            if names is not None:
                if None in names.data:
                    raise _Keep
                each = ["%s = %s" % (fmt.deparse_symbol(nm), x) if nm else x for nm, x in zip(names.data, each)]
            s = each[0] if len(each) == 1 and names is None else "c(%s)" % ", ".join(each)
    more = {k: a for k, a in (v.attrs or {}).items() if k != "names"}
    if more:
        s = "structure(%s)" % ", ".join([s] + ["%s = %s" % (k, _deparsed(more[k], budget))
                                               for k in ("levels", "class", "units") if k in more])
    if len(s) > 60:
        # (R breaks a longer one into lines)
        raise _Keep
    return s


def _data_frame(sess, name, f, e, args):
    """data.frame(v = <list>): the data frame of the list's elements, each named by its name or its text, its columns
    then v.<name>, or their own where there is one."""
    from . import fmt
    from .factors import is_factor
    from .framecol import _MARK
    from .frames import FORMALS
    strings = [(k, v) for k, v in args if k == "stringsAsFactors"]

    def framed(x, depth=0):
        items, own = [], _names(x)
        if depth > 50:
            raise _Keep
        for j, c in enumerate(x.data):
            nm = own.data[j] if own is not None else ""
            if nm is None:
                raise _Keep
            if type(c) is RList and _plain(c):
                c = framed(c, depth + 1)
            elif not nm and c is not NULL and isinstance(c, RVector):
                if not (_bare(c) or _is_time(c) or is_factor(c)):
                    raise _Keep
                nm = _column_text(c)
            # (an element named like one of data.frame()'s own arguments is a column: data.frame(list(row.names = 1:2)),
            # R 4.5.3; marked while data.frame() reads its arguments)
            items.append((_MARK + nm if nm in FORMALS else nm or None, c))
        inner = Lang(Sym(name), items)
        out = _within(sess, inner, lambda: f(sess, inner, items + [("check.names", RVector("logical", [False]))] + strings))
        return type(out)(out.data, dict(out.attrs, names=RVector("character", [
            nm.replace(_MARK, "") for nm in out.attrs["names"].data])))

    out = []
    for i, (k, v) in enumerate(args):
        if type(v) is RList and _plain(v) and k not in ("row.names", "check.names", "stringsAsFactors"):
            if leaves_of(v) > _PARTS:
                raise _Keep
            v = framed(v)
        elif k is None:
            # (named by its expression, as data.frame() itself names it)
            expr = e.args[i][1]
            k = fmt.deparse(expr) if isinstance(expr, RVector) else fmt.deparse_call_line(expr)
        out.append((k, v))
    # (the call as written names an error; its arguments are those its lists became)
    return f(sess, ShownCall(e.fn, out, e), out)


def _as_date(sess, name, f, e, args):
    """as.Date() of a list is R's error, which shows the argument as written."""
    from . import fmt
    from . import dates
    if len(args) != 1 or not isinstance(e.fn, Sym) or e.fn.name != "as.Date" or len(e.args) != 1 or \
            e.args[0][0] not in (None, "x"):
        raise _Keep
    raise dates._bare("do not know how to convert '%s' to class \u201cDate\u201d" % fmt.deparse_call_line(e.args[0][1]))


def choose(test, mask, used):
    """ifelse()'s value where a branch it takes is a list: a list, a vector's elements each a vector of one without its
    class, an NA of the first branch's type while that is a vector's (R 4.5.3); of the test's attributes only its
    names.  A NULL second branch leaves its elements out."""
    if test.attrs and not set(test.attrs) <= {"names", "dim", "dimnames"}:
        raise NotSupported("ifelse with a test of this class and a list")
    if any(isinstance(v, RList) and not _plain(v) for v in used.values()):
        raise NotSupported("ifelse with a branch of this class")
    n, yes = len(mask), used.get(True)
    na = yes.type if isinstance(yes, RVector) else "logical"
    names = _names(test)
    with mem.reserve(n, "list", (0 if names is None else n, "character"), extra_bytes=256 * n):
        out = []
        if used.get(False) is NULL:
            kept = [i for i, flag in enumerate(mask) if flag is not False]
            names = names and RVector("character", [names.data[i] for i in kept])
        for i, flag in enumerate(mask):
            v = used.get(flag)
            if v is NULL:
                continue
            if isinstance(v, RList):
                out.append(v.data[i % len(v.data)] if v.data else NULL)
            else:
                out.append(RVector(na, [None]) if v is None else
                           RVector(v.type, [v.data[i % len(v.data)] if v.data else None]))
        return RList(out, {"names": names} if names is not None else None)


def leaves_of(x):
    """How many vectors unlist() finds in list x, each counted as often as it is reached, without reaching them: a list
    held twice is counted once and doubled."""
    count, stack = {}, [(x, False)]
    while stack:
        v, done = stack.pop()
        if done:
            count[id(v)] = sum(count[id(e)] if isinstance(e, RList) else 1 for e in v.data)
        elif id(v) not in count:
            stack.append((v, True))
            stack.extend((e, False) for e in v.data if isinstance(e, RList) and id(e) not in count)
    return count[id(x)]


_HANDLERS = {
    "!": _not, "&": _logic, "|": _logic,
    "as.numeric": _as_number("double"), "as.double": _as_number("double"), "as.integer": _as_number("integer"),
    "as.logical": _as_number("logical"), "as.complex": _as_number("complex"), "as.character": _as_character,
    "as.vector": _as_vector, "paste": _paste, "paste0": _paste, "sprintf": _sprintf, "format": _format, "cat": _cat,
    "nchar": _text_first("x", True), "sum": _summary, "prod": _summary, "min": _summary, "max": _summary,
    "any": _any_all, "all": _any_all, "mean": _mean, "range": _range, "which.max": _which_extreme,
    "which.min": _which_extreme, "which": _which, "sort": _atomic_only, "median": _atomic_only, "quantile": _atomic_only,
    "sd": _spread, "var": _spread, "order": _order, "rank": _order, "diff": _diff,
    "is.na": _is_na_of, "is.nan": _no_default, "is.finite": _no_default, "is.infinite": _no_default,
    "rev": _pick("x"), "rep": _pick("x"), "head": _pick("x"), "tail": _pick("x"), "rep_len": _pick("x", False),
    "c": _c, "unique": _unique, "duplicated": _duplicated, "match": _match, "%in%": _match, "seq_along": _seq, "seq": _seq, "data.frame": _data_frame,
    "as.Date": _as_date,
}
_HANDLERS.update((k, _compare) for k in COMPARISONS)
_HANDLERS.update((k, _arithmetic) for k in ARITHMETIC)
_HANDLERS.update((k, _text_first("x")) for k in ("toupper", "tolower", "substr", "trimws"))
_HANDLERS.update((k, _cumulative) for k in ("cumsum", "cumprod", "cummax", "cummin"))

_by_function = {}


def _named(e, run):
    """run()'s value, its errors named as a builtin's are (eval.Session._apply)."""
    from .errors import _alias_frames, _as_method
    try:
        return run()
    except RError as err:
        _as_method(e, err)
        _alias_frames(e, err)
        raise


def _frame_names():
    from . import dfops
    return dfops._HANDLERS


def operand(sess, name, f, e, args, before, refusal):
    """The value of builtin f (called as name, perhaps an alias) applied to args, one of them a list, which it refused:
    the rule fitted here, else refusal again."""
    if sess.builtins.get(name) is not f:
        name = _by_function.get(id(f))
        if name is None:
            for k in (*_HANDLERS, "$", "[[", "$<-", "[[<-", "names", "nrow", "ncol", "length", "dim", "str", "print", "[", "abs", *_frame_names()):
                g = sess.builtins.get(k)
                if g is not None:
                    _by_function[id(g)] = k
            name = _by_function.get(id(f))
    if type(args[0][1]) not in (RList, RPairlist) and isinstance(args[0][1], RList):
        from .framecol import apply
        v = _named(e, lambda: apply(sess, name, f, e, args))
        if v is None:
            raise refusal
        return v
    if any(isinstance(v, RList) and v.attrs and "class" in v.attrs for _, v in args):
        # (a data frame has a class: the rule is its own)
        from .dfops import handler
        h = handler(name, args)
        if h is not None:
            warned = sess.warnings[before:]
            del sess.warnings[before:]
            v = _named(e, lambda: h(sess, name, f, e, args))
            if v is None:
                # (not one of the forms the rule is for)
                sess.warnings[before:] = warned
                raise refusal
            return v
    h = _HANDLERS.get(name)
    if h is None or not all(_plain(v) for _, v in args if isinstance(v, RList)):
        raise refusal
    warned = sess.warnings[before:]
    del sess.warnings[before:]
    try:
        return _named(e, lambda: h(sess, name, f, e, args))
    except _Keep:
        sess.warnings[before:] = warned
        raise refusal from None
