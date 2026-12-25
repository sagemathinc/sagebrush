"""How R's error for arguments no formal takes spells them (args.match, adapt.py)."""

from .args import DOTS
from .eval import NotSupported, _Literal, _Promise
from .fmt import deparse_lines
from .values import Formals, Lang, RBuiltin, REnv, RList, RVector, chr_, dbl, sym

# (a line of it breaks after so many characters: fitted to R 4.5.3)
LINE = 495


def spelled(value):
    """An expression for a value in a message: a vector's or a list's elements without attributes, the first 200.  (R
    writes all of a long one, and a function of its own that is a closure with its code: Rill its name.)"""
    if isinstance(value, REnv):
        return "<environment>"
    if isinstance(value, RBuiltin):
        from .adapt import _function_kind
        try:
            primitive = _function_kind(value.name) != "closure"
        except NotSupported:
            primitive = False
        return Lang(sym(".Primitive"), [(None, chr_([value.name]))]) if primitive else sym(value.name)
    if not isinstance(value, (RVector, RList)):
        return value
    n, kind = len(value.data), "list" if isinstance(value, RList) else value.type
    if kind == "list":
        parts = [spelled(v) for v in value.data[:200]]
    elif not n:
        return Lang(sym("numeric" if kind == "double" else kind), [(None, dbl([0.0]))])
    elif kind == "integer" and n > 1 and None not in (first := value.data[0], value.data[1]) and \
            abs(step := value.data[1] - first) == 1 and all(v == first + i * step for i, v in enumerate(value.data)):
        return Lang(sym(":"), [(None, dbl([float(value.data[i])])) for i in (0, n - 1)])
    else:
        # (a missing value beside others takes their type, and is written NA)
        some = any(v is not None for v in value.data[:200])
        parts = [RVector("logical" if v is None and some else kind, [v]) for v in value.data[:200]]
        if n == 1:
            return parts[0]
    return Lang(sym("list" if kind == "list" else "c"), [(None, v) for v in parts] + [(None, sym(DOTS))] * (n > 200))


def unused_args(args):
    """R's "(foo = 1, 5)" for these pairs: a constant without its type (5 for 5L, NA for NA_character_), whether it was
    written or stands for a value, and all the lines, the later ones of a long vector not indented (R 4.5.3)."""
    args = list(args)
    todo = [args]           # (not recursive: a call's tree can be thousands deep)
    while todo:
        part = todo.pop()
        for i, (tag, v) in enumerate(part):
            while isinstance(v, _Promise):
                v = v.expr
            if isinstance(v, _Literal):
                v = spelled(v.value)
            if isinstance(v, RVector) and len(v.data) == 1 and not v.attrs:
                x = v.data[0]
                v = "NA" if x is None else "%d" % x if v.type == "integer" else v
            elif type(v) is Lang:
                inner = list(v.args)
                todo.append(inner)
                v = Lang(v.fn, inner)
            elif isinstance(v, Formals):
                inner = list(v.items)
                todo.append(inner)
                v = Formals(inner)
            part[i] = tag, v
    return "\n".join(deparse_lines(Lang(sym("f"), args), LINE))[1:].replace(", \n    ", ", \n")
