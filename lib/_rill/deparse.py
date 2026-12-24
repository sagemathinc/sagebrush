"""R's deparse: an expression or a value as source text, in lines broken as R breaks them (R 4.5.3, fitted black-box).
fmt.py hands out its names and keeps the text of a symbol, a string and a number."""

import itertools

from . import mem
from .fmt import EMPTY, UNSHOWN, _element, deparse_symbol, escape_string, syntactic, width
from .values import (MISSING, NULL, ExitFunction, Formals, HiddenCall, Lang, Missing, Placeholder, RClosure, REnv,
                     RExpr, RList, ShownCall, Sym, RVector)

# (R's operators, how tightly each binds, how equals group ("left", "right" or neither), and how a call of it is
# written: spaced, breaking a line after the operator, or tight.  Fitted to R 4.5.3's deparse of calls made with
# call(), rill-tests/lang/test_1.R)
_OPS = {"=": (10, "right"), "<-": (20, "right"), "<<-": (20, "right"), "~": (30, "left"), "||": (40, "left"),
        "|": (40, "left"), "&&": (50, "left"), "&": (50, "left"), "==": (70, None), "!=": (70, None), "<": (70, None),
        ">": (70, None), "<=": (70, None), ">=": (70, None), "+": (80, "left"), "-": (80, "left"), "*": (90, "left"),
        "/": (90, "left"), "%": (100, "left"), ":": (110, "left"), "^": (130, "right"), "$": (140, "left"),
        "@": (140, "left"), "::": (150, "left"), ":::": (150, "left")}
_UNARY = {"~": 30, "!": 60, "-": 120, "+": 120}
# (operators written before a lone operand though R has no such unary: quote(`<`(a)) is <a, R 4.5.3)
_PREFIXED = {"*", "%*%", "<", ">", "<=", ">=", "==", "!=", "&", "|", "&&", "||"}
# (syntax whose missing parts deparse as NULL, extra ones left out: quote(`if`()) is if (NULL) NULL, R 4.5.3)
_PARTS = {"<-": 2, "<<-": 2, "=": 2, "!": 1, "(": 1, "if": 2, "for": 3, "while": 2, "repeat": 1}
_ADD, _EXTRACT = _OPS["+"], _OPS["$"]
_UNBROKEN = {"=", "<-", "<<-"}
_TIGHT = {"/", "%%", "%/%", "^", ":", "::", ":::"}
# (R's own operators between percent signs; any other, %in% and %o% too, is written as a user's is)
_OWN_PERCENT = ("%%", "%/%", "%*%")
_OPEN_ENDED = {"if", "for", "while", "repeat"}


def _operator(e):
    """How tightly a two-operand call binds, or None for anything else (a complex constant as the sum it reads as)."""
    if isinstance(e, Lang) and isinstance(e.fn, Sym) and (len(e.args) == 2 or e.fn.name in _UNBROKEN):
        f = e.fn.name
        if len(f) > 1 and f[0] == f[-1] == "%" and f not in _OWN_PERCENT:
            # (`%o%`(1, y = 2) keeps its names, as a call, and `+`(1, y = 2) is 1 + 2, R 4.5.3)
            return _OPS["%"] if e.args[0][0] is e.args[1][0] is None else None
        # (`%` alone is a name like another: `%`(1, 2), R 4.5.3)
        return _OPS["%"] if f in _OWN_PERCENT else _OPS.get(f) if f != "%" else None
    if isinstance(e, RVector) and e.type == "complex" and len(e.data) == 1 and not e.attrs:
        return _ADD
    return None


def _unary(e):
    if isinstance(e, Lang) and isinstance(e.fn, Sym) and (len(e.args) == 1 or e.fn.name == "!"):
        return _UNARY.get(e.fn.name)
    return None


def _open_ended(e):
    return isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name in _OPEN_ENDED


class _Tail:
    """A node that ends an operator's left operand: what follows it binds as rank."""
    __slots__ = ("node", "rank")

    def __init__(self, node, rank):
        self.node = node
        self.rank = rank


class _Within:
    """What follows is inside a call of the function name; None, that call's end."""
    __slots__ = ("name",)

    def __init__(self, name):
        self.name = name


_OUT = _Within(None)


class _Bare:
    """What follows is inside an expression vector (by = 1) or past its end (-1)."""
    __slots__ = ("by",)

    def __init__(self, by):
        self.by = by


_BARE, _BARE_END = _Bare(1), _Bare(-1)


def _one_line(names):
    """Whether an if inside calls of these functions, written as calls, stays on its line in a brace block: list(if (a) b
    else c) and `%o%`(if (a) b else c), but not g(if (a) b else c) (R 4.5.3)."""
    from .language import ONE_LINE
    return any(f in ONE_LINE or len(f) > 1 and f[0] == f[-1] == "%" for f in names)


def _lone(e):
    """How tightly an operator with one operand that R has no unary of binds: call("*", b).  `%o%` and the like do so
    with any operands they are written before: `%o%`() and `%o%`(1, y = 2) (R 4.5.3: 2^(`%o%`(1, y = 2)))."""
    if isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name not in _UNARY:
        f = e.fn.name
        if f[:1] == "%":
            return _OPS["%"] if len(f) > 1 and f[-1] == "%" and (
                len(e.args) == 1 or f not in _OWN_PERCENT and _operator(e) is None) else None
        return _OPS.get(f) if len(e.args) == 1 else None
    return None


def _left(e, op):
    """An operator's left operand, in parentheses where R writes them."""
    inner, unary = _operator(e), _unary(e)
    lone = _lone(e)
    if lone is not None and lone[0] < op[0]:
        # (R 4.5.3: (*b)^2, (`/`(b))[2], but *b + 2 and `/`(b) + 2)
        return ["(", e, ")"]
    if (_open_ended(e) or inner is not None and (inner[0] < op[0] or inner[0] == op[0] and op[1] != "left")
            or unary is not None and unary < op[0]):
        return ["(", e, ")"]
    return [_Tail(e, op[0])]


def _right(e, op, follow):
    """An operator's right (or only) operand; follow, what binds after the whole call, if anything (R 4.5.3: a +
    if (b) c, but a + (if (b) c) + z)."""
    inner, unary = _operator(e), _unary(e)
    if inner is not None and (inner[0] < op[0] or inner[0] == op[0] and op[1] != "right"):
        return ["(", e, ")"]
    lone = _lone(e)
    if lone is not None and (follow is not None and lone[0] < follow or
                             op[0] >= lone[0] == _OPS["%"][0] and e.fn.name not in _OWN_PERCENT):
        # (R 4.5.3: 1 * (<b) + 2, -(*b)%%2; 2^(`%o%`(b)) and -(`%o%`(b)), but 2^`%%`(b))
        return ["(", e, ")"]
    if follow is None:
        return [e]
    if _open_ended(e) or unary is not None and unary < follow:
        return ["(", e, ")"]
    return [_Tail(e, follow)]


# deparse breaks a line after an operator or a comma once it is longer than this (R 4.5.3: an error's call is the
# first line of its deparse, rill-tests/core/test_2.R)
DEPARSE_CUTOFF = 60
# a part's own place in a line, and the line's
PIECE_BYTES = 16
# an argument's pieces (its separator, a place to break, its name, " = " and its value), a slot each, in the four lists
# they pass through
ARGUMENT_BYTES = 5 * 4 * mem.ELEMENT_BYTES["list"]
BREAK = object()       # a place deparse may break a line


class RunEnd(RVector):
    """An end of an integer run that a vector's dput writes as from:to (1:2, 100000:100001): deparsed as its
    digits alone. Made only by the code that writes a value into an error's call (sumfactor), never by the
    parser, whose 1L stays 1L."""
    __slots__ = ()


class VectorCall(Lang):
    """A vector shown as the call c(...) that makes it, deparsed as R deparses the vector itself: its line may also
    break after its last element, before its ")" (R 4.5.3: a warning's `value = c("aaaaaaaaaa", "bbbbbbbbbb" :`)."""
    __slots__ = ()
NEWLINE = object()  # (a line break deparse always makes: inside braces)
INDENT, DEDENT = object(), object()  # (a brace block's lines one level deeper)
GROUP, END = object(), object()  # (an argument list or operator call: its first BREAK taken indents its later lines)
ELEMENT = object()  # (a place a vector's elements may break: no deeper)
_MARKS = (BREAK, NEWLINE, INDENT, DEDENT, GROUP, END, ELEMENT)
# (elements beyond these never reach a first line: each takes three columns at least)
FIRST_LINE_ELEMENTS = 200


class _Style:
    """backtick: names that aren't syntactic in backticks, not bare (a symbol) or in double quotes (a vector's
    names); attributes: a value's attributes in structure(), which print() and an error's header leave out (R 4.5.3);
    limit: the elements of a vector to write; text: as as.character() writes a part of a call ("call") or an element of a
    list ("list"), integers without their L and any NA as NA, and in a call values without their names (R 4.5.3)."""
    __slots__ = ("scipen", "backtick", "attributes", "limit", "text")

    def __init__(self, scipen=None, backtick=True, attributes=False, limit=None, text=None):
        self.text = text
        self.scipen = scipen
        self.backtick = backtick
        self.attributes = attributes
        self.limit = limit

    def symbol(self, name):
        return deparse_symbol(name) if self.backtick else name

    def tag(self, name):
        return deparse_symbol(name) if self.backtick or syntactic(name) else '"' + escape_string(name) + '"'


def warning_call(e):
    """Reject internal fallback tokens, never user strings (which deparse with quotes)."""
    from .eval import is_plain
    # (a header shows the first line: only so much of a huge call is read)
    if is_plain(e) or e is not None and unshown(itertools.islice(_pieces(e, _Style(limit=FIRST_LINE_ELEMENTS)), 100000)):
        return None
    return e


def unshown(pieces):
    return any(p is UNSHOWN for p in pieces)


def pieces(e, attributes=False):
    return _pieces(e, _Style(attributes=attributes))


def _pieces(e, style):
    """e's deparse as text pieces and marks, one by one, from an explicit stack (a call's tree can be thousands
    deep, and a small one that shares its parts can deparse to more than any memory holds)."""
    stack = [e]
    level = bare = 0
    within = []
    whole = style
    while stack:
        x = stack.pop()
        if isinstance(x, str) or any(x is m for m in _MARKS):
            yield x
            if x is INDENT or x is DEDENT:
                level += 1 if x is INDENT else -1
            continue
        if type(x) is _Bare:
            bare += x.by
            style = _Style(whole.scipen, whole.backtick, False, whole.limit, whole.text) if bare else whole
            continue
        follow = None
        if isinstance(x, _Within):
            if x.name is None:
                within.pop()
            else:
                within.append(x.name)
            continue
        if isinstance(x, _Tail):
            x, follow = x.node, x.rank
        many = len(x.args) if isinstance(x, Lang) else 0
        with mem.hold(ARGUMENT_BYTES * many) if many > 1000 else mem.NOTHING:
            parts = _expand(x, style, level > 0 and not (within and _open_ended(x) and _one_line(within)), follow)
        if isinstance(parts, str):
            yield parts
        else:
            stack.extend(reversed(parts))


def _expand(e, style, braces=False, follow=None):
    """One node: its text, or its parts (text, marks and child nodes) in order.  braces: inside a brace block, where
    an if's branches are on their own lines."""
    if isinstance(e, ShownCall) and e.shown is not None:
        # (a call named as its caller made it: R's own code's FUN(X[[i]], ...), or an alias's d("g", 1))
        return [e.shown]
    if isinstance(e, HiddenCall):
        from .eval import NotSupported
        raise NotSupported("an error or a warning that R reports under a call of its own code")
    from .eval import Piped, _Literal, _Promise
    if isinstance(e, _Literal) and isinstance(e.value, ExitFunction):
        from .eval import NotSupported
        raise NotSupported("showing the argument callCC() passes")
    if isinstance(e, _Literal):
        # (a value a builtin passed, deparsed as itself: R 4.5.3, do.call("g", list(1:3)) is "Error in g(1:3)")
        return [e.value if e.written is None else e.written]
    if isinstance(e, _Promise):
        return [e.expr]
    if isinstance(e, Piped):
        return "."
    if isinstance(e, Sym):
        return style.symbol(e.name)
    if isinstance(e, Placeholder):
        return '"_"'
    if isinstance(e, Missing):
        return ""
    if isinstance(e, RClosure):
        if len(e.definition.args) > 2:
            # (z <- quote(function(x) x); z[[4]] <- 1; eval(z) works as a function, and R 4.5.3 shows the 1 in its place)
            from .eval import NotSupported
            raise NotSupported("showing a function made from a call with a fourth part")
        from .base import BASE_CODE
        if e.enclosing is BASE_CODE:
            from .eval import NotSupported
            raise NotSupported("showing one of R's own functions")
        formals, body = (value for _, value in e.definition.args)
        return ["function (", GROUP] + _formal_parts(formals.items, style) + [END, ") ", NEWLINE, body]
    if isinstance(e, REnv):
        return "<environment>"
    if e is NULL:
        return "NULL"
    if isinstance(e, (RVector, RList, RExpr)):
        return _vector_parts(e, style)
    if isinstance(e, Formals):
        return _pairlist_parts(e.items, style)
    if not isinstance(e, Lang):
        return UNSHOWN
    fn, args = e.fn, e.args
    if isinstance(fn, Sym):
        f = fn.name
        if f in _PARTS and (len(args) < _PARTS[f] or f != "if" and len(args) > _PARTS[f]):
            args = args[:_PARTS[f]] + [(None, NULL)] * (_PARTS[f] - len(args))
        elif f in ("[", "[[") and not args:
            args = [(None, NULL)]
        n = len(args)
        op = _operator(e)
        if op is not None:
            a, b = args[0][1], args[1][1]
            if f in ("$", "@"):
                name = _extracted(b, style)
                if name is not None:
                    return _left(a, op) + [f, name]
                if _strings(b):
                    # (R 4.5.3, dollar-of-strings: y$c("a b", "c"))
                    return _left(a, op) + [f, b]
            elif f == ":" and isinstance(a, RunEnd) and isinstance(b, RunEnd):
                # (a vector's integer run as dput writes it in an error's call, its ends without L: R 4.5.3,
                # 100000:100001. Only RunEnd, which the parser never makes: 1L:3L written by a user keeps its L,
                # names(data.frame(1L:3L)) is "X1L.3L"; #16668)
                return ["%d" % a.data[0], f, "%d" % b.data[0]]
            elif f in _TIGHT:
                return _left(a, op) + [f] + _right(b, op, follow)
            elif f in _UNBROKEN:
                return _left(a, op) + [" %s " % f] + _right(b, op, follow)
            else:
                return [GROUP] + _left(a, op) + [" %s " % f, BREAK] + _right(b, op, follow) + [END]
        if n == 1 and f in _UNARY:
            return [f] + _right(args[0][1], (_UNARY[f], None), follow)
        if n == 1 and f in _PREFIXED:
            return [f] + _right(args[0][1], (_OPS["%" if f == "%*%" else f][0], None), follow)
        if f == "(":
            return ["(", args[0][1], ")"]
        if f in ("[", "[["):
            if isinstance(args[0][1], RVector) and args[0][1].type == "complex" and len(args[0][1].data) == 1 and \
                    args[0][1].data != [None]:
                # (a complex constant is bracketed before a subscript, R 4.5.3: (0+1i)[[2]])
                return ["(", args[0][1], ")", f, GROUP] + _arg_parts(args[1:], style) + [END, "]" if f == "[" else "]]"]
            return _left(args[0][1], _EXTRACT) + [f, GROUP] + _arg_parts(args[1:], style) + [END, "]" if f == "[" else "]]"]
        if f == "{":
            # (a brace block on its own lines, R 4.5.3: the error header of if (c) { ... } is "if (c) {")
            parts = ["{", INDENT]
            for _, v in args:
                parts += [NEWLINE, v]
            return parts + [DEDENT, NEWLINE, "}"]
        if f == "if":
            body = args[1][1]
            parts = ["if (", args[0][1], ") "]
            if not braces:
                return parts + [body] + ([" else ", args[2][1]] if n > 2 else [])
            if isinstance(body, Lang) and isinstance(body.fn, Sym) and body.fn.name == "{":
                parts.append(body)
            else:
                parts += [INDENT, NEWLINE, body, DEDENT]
            return parts + ([NEWLINE, "else ", args[2][1]] if n > 2 else [])
        if f == "for":
            return ["for (", args[0][1], " in ", args[1][1], ") ", args[2][1]]
        if f == "while":
            return ["while (", args[0][1], ") ", args[1][1]]
        if f == "repeat":
            return ["repeat ", args[0][1]]
        if f in ("break", "next"):
            return f
        if f == "function" and n >= 2 and isinstance(args[0][1], Formals):
            return ["function(", GROUP] + _formal_parts(args[0][1].items, style) + [END, ") ", args[1][1]]
        if f == "function":
            # (without formals of its own R gives "badly formed function expression")
            return UNSHOWN
        # (an operator written as a function, `+`(1, 2, 3), is "+"(1, 2, 3) in deparse() of a list; other names keep their
        # backticks: R 4.5.3, rill-tests/lang/test_22.R operators-in-lists)
        head = [deparse_symbol(f) if style.backtick or f not in _OPS and not f[:1] == f[-1:] == "%" or f == "%"
                else '"' + escape_string(f) + '"']
    elif isinstance(fn, RClosure) or isinstance(fn, Lang) and (
            not isinstance(fn.fn, Sym) or fn.fn.name in ("function", "break", "next")):
        # (a function value called, R 4.5.3: do.call(function() stop("x"), list()) is "Error in (function () "; quote(f(x)(y)(z)) is (f(x)(y))(z))
        head = ["(", fn, ")"]
    else:
        head = _left(fn, _EXTRACT) if isinstance(fn, Lang) else [fn]
    parts = _arg_parts(args, style) + ([ELEMENT] if isinstance(e, VectorCall) else [])
    if isinstance(fn, Sym) and not (fn.name == "%*%" and len(args) == 1):
        # (`%*%`(if (a) b else c) breaks its lines, with more arguments not, R 4.5.3)
        parts = [_Within(fn.name)] + parts + [_OUT]
    return head + ["(", GROUP] + parts + [END, ")"]


def _pairlist_parts(items, style):
    """A pairlist, the formals a user's `function` gets too (R 4.5.3: pairlist(x = 1) when each has a value, else
    as.pairlist(alist(x = , y = 2)), never broken between them; none is NULL)."""
    if not items:
        return "NULL"
    complete = all(d is not MISSING for _, d in items)
    parts = ["pairlist(" if complete else "as.pairlist(alist(", _Within("list")]
    for i, (name, d) in enumerate(items):
        parts += [", "] if i else []
        parts += ([style.symbol(name), " = "] if name else []) + ([] if d is MISSING else [d])
    return parts + [_OUT, ")" if complete else "))"]


def _extracted(b, style):
    """The name after $ or @: a symbol, or the first of strings, bare when it is a name (R 4.5.3: x$"ab" is x$ab, x$"a b"
    keeps its quotes); None for anything else."""
    if b is MISSING:
        return ""
    if isinstance(b, Sym):
        return style.symbol(b.name)
    if _strings(b) and syntactic(b.data[0]):
        return b.data[0]
    return None


def _strings(b):
    """Whether b is strings with one that isn't NA first, which R writes after $ or @: the first alone where it is a
    name (y$a for c("a", "b"), whatever its attributes), else all of them (R 4.5.3, rill-tests/lang/test_21.R)."""
    return isinstance(b, RVector) and b.type == "character" and len(b.data) > 0 and b.data[0] is not None


def _formal_parts(items, style):
    parts = []
    for i, (name, default) in enumerate(items):
        if i:
            parts += [", ", BREAK]
        parts.append(style.symbol(name))
        if default is not MISSING:
            parts += [" = "] + _argument(default)
    return parts


def _argument(v):
    """An argument's value: an assignment by `=` in parentheses, as a name would otherwise read, one of fewer or more
    than two parts too (R 4.5.3: f((NULL = NULL)))."""
    if isinstance(v, Lang) and isinstance(v.fn, Sym) and v.fn.name == "=":
        return ["(", v, ")"]
    return [v]


def _arg_parts(args, style):
    parts = []
    for i, (name, v) in enumerate(args):
        if i:
            parts += [", ", BREAK]
        if name is not None:
            parts += [style.tag(name), " = "]
        parts += _argument(v)
    return parts


def _vector_parts(v, style):
    """A vector, list or expression as the call that makes it: 1:3, c(a = 1, b = 2), list(x, y), structure(...)."""
    attrs = dict(v.attrs) if v.attrs else {}
    names = attrs.pop("names", None)
    if style.text == "call" and v.type != "pairlist":
        names = None
    data = v.data
    if v.type == "pairlist":
        return _pairlist_parts(list(zip(names.data if names is not None else [""] * len(data), data)), style)
    with mem.reserve(len(data) if style.limit is None else 0, "list", (len(data) if style.limit is None else 0, "character")):
        return _data_parts(v, data, attrs, names, style)


def _data_parts(v, data, attrs, names, style):
    span = (isinstance(v, RVector) and v.type == "integer" and len(data) > 1 and data[0] is not None
            and None not in data and data[1] is not None and abs(data[1] - data[0]) == 1
            and all(data[i + 1] - data[i] == data[1] - data[0] for i in range(1, len(data) - 1)))
    if span and names is None:
        parts = ["%d:%d" % (data[0], data[-1])]
        tags = None
    else:
        # (names that are all empty, or of a run of integers, aren't written as tags; one that is NA is `NA` where a call
        # or an expression is shown, and deparse() has structure() for it: R 4.5.3, rill-tests/lang/test_21.R na-names-*)
        tags = names.data if names is not None and data and not span and (
            any(names.data) if None not in names.data else not style.attributes) else None
        if tags is not None and None in tags:
            tags = ["NA" if n is None else n for n in tags]
        shown = data if style.limit is None else data[:style.limit]
        if span:
            parts = ["%d:%d" % (data[0], data[-1])]
        elif isinstance(v, RVector):
            if not data:
                parts = [EMPTY[v.type]]
            else:
                # (NA is NA_integer_ and the like only where no other element gives the type)
                bare = v.type != "logical" and any(x is not None for x in data)
                parts = []
                for i, x in enumerate(shown):
                    if i:
                        parts += [", ", ELEMENT]
                    if tags is not None and tags[i]:
                        parts += [style.tag(tags[i]), " = "]
                    # (an integer NA beside others is NA, a real one too)
                    if x is None and (style.text or bare and v.type != "complex"):
                        parts.append("NA")
                    else:
                        x = _element(v, x, style.scipen)
                        parts.append(x[:-1] if style.text and v.type == "integer" else x)
                if len(data) > 1 or tags is not None:
                    # (R 4.5.3 may break before the ")" too, but c(a = 1) is one piece)
                    parts = ["c("] + parts + ([ELEMENT, ")"] if len(data) > 1 else [")"])
        else:
            parts = ["expression(" if isinstance(v, RExpr) else "list(", GROUP]
            for i, x in enumerate(shown):
                # (a list's line may break before its first element too, R 4.5.3)
                parts += [", ", BREAK] if i else [BREAK]
                if tags is not None and tags[i]:
                    parts += [style.tag(tags[i]), " = "]
                parts.append(x)
            parts += [END, ")"]
    if isinstance(v, RExpr) and style.attributes:
        # (its elements lose their attributes, at any depth: expression(a, 1L) with a factor there, R 4.5.3,
        # rill-tests/lang/test_22.R expression-elements-deparsed)
        parts = [_BARE] + parts + [_BARE_END]
    if names is not None and tags is None:
        attrs = {"names": names, **attrs}
    if not style.attributes or not attrs:
        return parts
    if "row.names" in attrs:
        # (a data frame's attributes come in the order it was made in, R 4.5.3, which Rill doesn't keep)
        return UNSHOWN
    parts = ["structure("] + parts
    for k, a in attrs.items():
        parts += [", ", style.tag(k), " = ", a]
    return parts + [")"]


def deparse_lines(e, cutoff=DEPARSE_CUTOFF, first_only=False, scipen=None, backtick=True, attributes=False,
                  most=None, text=None):
    """e's deparse as lines, broken as R breaks them; most, the number of lines wanted (widths are counted in
    bytes, R 4.5.3)."""
    if first_only:
        most = 1
    # (at least three columns an element: the lines wanted never need more)
    limit = None if most is None else min(most, 1 << 20) * FIRST_LINE_ELEMENTS
    lines, cur = [], []
    # (what the lines hold, each part's place and text, and how much of it has been checked)
    held = checked = 0
    width = 0
    level = 0
    broken = []
    for p in _pieces(e, _Style(scipen, backtick, attributes, limit, text)):
        if held > checked:
            # (the text so far, and as much again to join it, within the memory there is: braces in braces indent their
            # lines by more than their code)
            with mem.reserve(0, "character", extra_bytes=held):
                checked = held + (held >> 3) + mem.SMALL_BYTES
        if isinstance(p, str):
            cur.append(p)
            held += PIECE_BYTES + 2 * len(p)
            width += len(p) if p.isascii() else len(p.encode("utf-8", "surrogatepass"))
            continue
        if p is INDENT or p is DEDENT:
            level += 1 if p is INDENT else -1
            continue
        if p is GROUP:
            broken.append(False)
            continue
        if p is END:
            level -= broken.pop()
            continue
        if p is not NEWLINE:
            if width <= cutoff:
                continue
            if p is BREAK and not broken[-1]:
                broken[-1] = True
                level += 1
        lines.append("".join(cur))
        if len(lines) == most:
            return lines
        held += PIECE_BYTES + 4 * level
        # (four spaces a level, two past the fourth)
        cur, width = ["    " * min(level, 4) + "  " * max(level - 4, 0)], 4 * min(level, 4) + 2 * max(level - 4, 0)
    with mem.hold(held if held > checked else 0):
        lines.append("".join(cur))
    return lines


def deparse(e, scipen=None):
    """R source for a language object, its lines joined (numbers under options(scipen), as R 4.5.3 deparses them)."""
    return "\n".join(deparse_lines(e, scipen=scipen))


def deparse_call_line(e, scipen=None):
    """The first line of a call's deparse: what R prints in "Error in <call> :" and "In <call> :"."""
    return deparse_lines(e, first_only=True, scipen=scipen)[0]
