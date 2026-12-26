"""How R's error for arguments no formal takes spells them (args.match), and the call it names (adapt.py)."""

from .args import DOTS
from .eval import NotSupported, _Literal, _Promise
from .fmt import BREAK, DEDENT, INDENT, NEWLINE, VectorCall, _expand, deparse_constant, deparse_symbol
from .mem import UNCOUNTED_BYTES, Held, reserve
from .values import Lang, RBuiltin, REnv, RList, RVector, chr_, sym

# (R 4.5.3 keeps so many bytes of the whole message; nothing past them is looked at)
LIMIT = 8190
# (a line of it breaks where it is longer than this many bytes, the first one FIRST earlier: fitted to R 4.5.3)
LINE, FIRST = 500, 9
# (elements a header's values show in all: its first line is what is printed)
HEADER = 1000
_END = object()


def _whole(v, ranges):
    """The expression or text for a value that isn't written element by element, else the value.  ranges: which data
    were seen to be a range, by id."""
    if isinstance(v, REnv):
        return "<environment>"
    if isinstance(v, RBuiltin):
        from .adapt import _function_kind
        try:
            primitive = _function_kind(v.name) != "closure"
        except NotSupported:
            primitive = False
        return Lang(sym(".Primitive"), [(None, chr_([v.name]))]) if primitive else sym(v.name)
    if isinstance(v, RVector):
        data = v.data
        if not len(data):
            return ("numeric" if v.type == "double" else v.type) + "(0)"
        if v.type == "integer" and len(data) > 1:
            if id(data) not in ranges:
                ranges[id(data)] = _is_range(data)
            if ranges[id(data)]:
                return "%d:%d" % (data[0], data[-1])
    return v


def _is_range(data):
    first, second = data[0], data[1]
    if first is None or second is None or abs(second - first) != 1:
        return False
    step = second - first
    return all(list(data[i:i + 4096]) == list(range(first + i * step, first + min(i + 4096, len(data)) * step, step))
               for i in range(0, len(data), 4096))


def spelled(args):
    """These pairs for the call in an error's header, each value as an expression: a vector's or a list's elements
    without attributes, HEADER of them in all.  (R writes a function of its own that is a closure with its code: Rill
    its name.)"""
    top, ranges, left = [], {}, HEADER
    todo = [(top, iter(args))]          # (not recursive: a list can be nested thousands deep)
    while todo:
        out, pairs = todo[-1]
        tag, v = next(pairs, (None, _END))
        if v is _END or not left:
            if v is not _END:
                out.append((None, sym(DOTS)))
            todo.pop()
            continue
        left -= 1
        v = _whole(v, ranges)
        if isinstance(v, RList):
            inner = []
            todo.append((inner, ((None, x) for x in v.data)))
            v = Lang(sym("list"), inner)
        elif isinstance(v, RVector):
            # (a missing value beside others takes their type, and is written NA)
            some = any(x is not None for x in v.data[:HEADER])
            parts = [(None, RVector("logical" if x is None and some else v.type, [x])) for x in v.data[:left + 1]]
            left = max(0, left - len(parts))
            v = parts[0][1] if len(v.data) == 1 else Lang(sym("c"), parts)
        out.append((tag, v))
    return top


def _constant(kind, x, scipen):
    """A vector's element without its type: 5 for 5L, NA for NA_character_."""
    if x is None:
        return "NA"
    if kind == "integer":
        return "%d" % x
    return deparse_constant(RVector(kind, [x[:LIMIT] if kind == "character" else x]), scipen)


def _elements(v, scipen):
    """A vector's or a list's parts, as fmt._expand gives a call's, one at a time."""
    listed = isinstance(v, RList)
    yield "list(" if listed else "c("
    for i, x in enumerate(v.data):
        if i:
            yield ", "
        if i or listed:
            yield BREAK
        yield x if listed else _constant(v.type, x, scipen)
    if not listed:
        yield BREAK
    yield ")"


def _bare(v):
    while isinstance(v, (_Promise, _Literal)):
        v = v.expr if isinstance(v, _Promise) else v.value
    return v


def unused_args(args, options=None):
    """R's "argument (5)" or "arguments (foo = 1, 5)" for these pairs, as far as its message goes: a constant without
    its type, whether it was written or stands for a value, and all the lines.  options: the session's."""
    scipen = options and options["scipen"]
    word = "arguments (" if len(args) > 1 else "argument ("
    limit = LIMIT - len("unused ")
    out, size, width, level, ranges, unheld = [word], len(word), FIRST, 0, {}, 0
    # (what is being written, from the outside in: its parts still to come; whether its lines after a break are one
    # level deeper, up to its end, as a call's and a list's are and a vector's aren't; whether they are now.  Not
    # recursive: a call's tree, or a list, can be thousands deep)
    todo = [[_top(args), False, False]]
    with Held() as held:
        while todo and size < limit:
            part = todo[-1]
            x = next(part[0], _END)
            if x is _END:
                level -= todo.pop()[2]
                continue
            if x is INDENT or x is DEDENT:
                level += 1 if x is INDENT else -1
                continue
            if x is BREAK or x is NEWLINE:
                if x is BREAK:
                    if width <= LINE:
                        continue
                    if part[1] and not part[2]:
                        part[2] = True
                        level += 1
                elif part[2]:
                    part[2] = False     # (a function's body, after formals that needed more lines)
                    level -= 1
                # (four spaces a level, two from the fifth on)
                x, width = "\n" + "  " * (level + min(level, 4)), -1
            elif not isinstance(x, str):
                x = _whole(_bare(x), ranges)
            if isinstance(x, RVector) and len(x.data) == 1:
                x = _constant(x.type, x.data[0], scipen)
            if isinstance(x, str):
                out.append(x)
                size += len(x)
                width += len(x) if x.isascii() else len(x.encode("utf-8", "replace"))
                continue
            if isinstance(x, (RVector, RList)):
                todo.append([_elements(x, scipen), isinstance(x, RList), False])
                unheld += 800
            else:
                deeper = not isinstance(x, VectorCall)
                if type(x) is Lang:
                    x = Lang(x.fn, [(tag, _bare(v)) for tag, v in x.args[:LIMIT]])
                    unheld += 200 * min(len(x.args), LIMIT)
                parts = _expand(x, scipen)
                todo.append([iter([parts] if isinstance(parts, str) else parts), deeper, False])
                unheld += 800
            if unheld > UNCOUNTED_BYTES:
                held.add(reserve(0, "list", extra_bytes=unheld))
                unheld = 0
    text = "".join(out)
    cut = text.encode("utf-8", "replace")
    return text if len(cut) <= limit else cut[:limit].decode("utf-8", "ignore")


def _top(args):
    # (no line breaks between two arguments)
    for i, (tag, v) in enumerate(args):
        if i:
            yield ", "
        if tag is not None:
            yield "%s = " % deparse_symbol(tag)
        yield v
    yield ")"
