"""Formulas (design/rill.md §4): `~`, terms(), formula() and as.formula(), all.vars(), and the accessors a formula
needs, class(), inherits(), attr() and environment().  Every rule is R 4.5.3's output (rill-tests/formula/), not its
source.

A formula is the call `~` itself, a Lang, with attributes: class "formula" and .Environment, the environment it was
written in (Rill has one, the global environment).  A terms object is the same call with terms()'s attributes.

terms() reads the formula in two walks, each on its own stack, never by host recursion:

- the variables, left to right: every operand that isn't one of the formula operators (`+`, `-`, `:`, `*`, `/`,
  `%in%`, `^`, parentheses) is a variable, the response first, each once.  A number other than 0 and 1 is "invalid
  model formula in ExtractVars", a formula inside the right side "invalid model formula", and a power that isn't a
  number of at least 2 "invalid power in formula", each where the walk meets it (the power before its operand); a
  `.` is "'.' in formula and no 'data' argument" after the walk.
- the terms, each a set of variables: `a + b` both sides' terms, the left's first, each once; `a:b` every left term
  with every right term; `a * b` is `a + b + a:b`; `a / b` is `a` and every right term with all of `a`'s variables;
  `a %in% b` every left term with all of `b`'s variables; `(a)^n` `a`'s interactions up to order n; `a - b` the
  left's terms but the right's.  1 and 0 set the intercept, or clear it, and the other way round on the right of a
  minus (`y ~ x - 0` keeps it, `y ~ x + 0 + 1` too: the last one read wins); a unary minus has no terms.

The terms are then ordered by their number of variables (stably), unless keep.order; a term with an offset() variable
is dropped, and the offset attribute lists those variables.  A term's label is its variables in the variables' order,
joined by ":".  In the factors matrix a variable of a term is 1 if the term is a main effect or the term without it
came before, otherwise 2 (`y ~ a + a:b` codes a:b's a 2, its b 1).
"""

from . import fmt, mem
from .eval import PLAIN, NotSupported, RError, pipes_only
from .values import GLOBAL_ENV, MISSING, NULL, Formals, Lang, RBuiltin, RClosure, REnv, RExpr, RList, RVector, Sym, sym

FORMULA_OPS = frozenset(("+", "-", ":", "*", "/", "%in%", "^", "("))
# a variable's deparse while it is built: its pieces (each a string and a list slot, about three a part) and their
# markers, per part of the formula (measured 302 bytes a part for a call of 20,000 arguments, beyond the slot and
# string terms() charges each part)
DEPARSE_PIECE_BYTES = 256
# the characters one character may take escaped in a deparse ("\U0001fffe"): print()'s bound (base.ESCAPE_BOUND)
ESCAPE_BOUND = 10
# a call's class by its function (R 4.5.3: class(quote((x))) is "("), "call" for the others
CALL_CLASSES = frozenset(("(", "{", "<-", "=", "if", "for", "while"))


def _chr(s):
    return RVector("character", [s])


# the environment of a formula made inside with(): R's is with()'s own, which Rill's formulas don't capture (a
# model frame of one is refused)
WITH_ENV = REnv()
LEXICAL_ENV = REnv()


def mark_with(sess, f):
    """f, made inside with() with data of its own: with with()'s environment, not the global one (R 4.5.3).  One made
    in a pipe has the pipe's, but for one among data there."""
    if is_formula(f) and sess.frame is not None:
        if pipes_only(sess.frame) and not sess._own_scopes():
            return Lang(f.fn, f.args, {**f.attrs, ".Environment": REnv(sess.frame)})
        # Keep non-global provenance until lexical formula environments are
        # implemented; model evaluation must not silently fall back to globals.
        return Lang(f.fn, f.args, {**f.attrs, ".Environment": LEXICAL_ENV})
    if sess.scopes and is_formula(f):
        if sess._own_scopes():
            return Lang(f.fn, f.args, {**f.attrs, ".Environment": WITH_ENV})
    return f


def _made_here(sess, x, f):
    """formula(x)'s result: made from text or a call here, it has the caller's environment (with()'s inside it);
    from a formula or a terms object, that one's (R 4.5.3: with(list(x = 7:9), formula(terms(y ~ x))) prints y ~ x)."""
    if isinstance(x, Lang) and x.attrs is not None:
        return f
    return mark_with(sess, f)


def _formula_attrs():
    return {"class": _chr("formula"), ".Environment": GLOBAL_ENV}


def is_formula(v):
    return isinstance(v, Lang) and v.attrs is not None and "formula" in _class_attr(v)


def _class_attr(v):
    c = v.attrs.get("class") if v.attrs else None
    return c.data if c is not None else ()


# ---------------------------------------------------------------- ~

def tilde(e):
    """`y ~ x` evaluated: the call itself, with its class and environment (R 4.5.3: `~`(a, b) is a ~ b)."""
    if len(e.args) not in (1, 2) or any(name is not None for name, _ in e.args):
        raise NotSupported("`~` with these arguments")
    return Lang(e.fn, e.args, _formula_attrs())


# ---------------------------------------------------------------- printing

def print_formula(sess, v):
    """A formula prints as its call; a terms object as its call, then each attribute but its class."""
    from .base import print_value
    cls = list(_class_attr(v))
    if cls == ["formula"] and set(v.attrs) == {"class", ".Environment"} and v.attrs[".Environment"] is GLOBAL_ENV:
        sess.write_out(fmt.deparse(v, sess.options["scipen"]) + "\n")
        return
    if cls != ["terms", "formula"] or v.attrs.get(".Environment", GLOBAL_ENV) is not GLOBAL_ENV:
        # (with()'s environment among them: R prints its address, which differs from run to run; refused before
        # anything is written)
        raise NotSupported("printing a call with these attributes")
    sess.write_out(fmt.deparse(v, sess.options["scipen"]) + "\n")
    for name, a in v.attrs.items():
        if name == "class":
            continue
        sess.write_out('attr(,"%s")\n' % name)
        print_value(sess, a)


# ---------------------------------------------------------------- class, inherits, attr, environment

def class_of(v):
    """class(v)'s strings: its class attribute, else its implicit class."""
    if v is NULL:
        return ["NULL"]
    if isinstance(v, (RVector, RList, Lang)) and v.attrs and "class" in v.attrs:
        return list(v.attrs["class"].data)
    if isinstance(v, Lang):
        name = v.fn.name if isinstance(v.fn, Sym) else None
        return [name if name in CALL_CLASSES else "call"]
    if isinstance(v, Sym):
        return ["name"]
    if isinstance(v, REnv):
        return ["environment"]
    if isinstance(v, (RClosure, RBuiltin)):
        return ["function"]
    if isinstance(v, (RList, RExpr)) and not (v.attrs and "dim" in v.attrs):
        return [v.type]
    if v is MISSING:
        return ["name"]
    if isinstance(v, (RVector, RList)):
        dim = v.attrs.get("dim") if v.attrs else None
        if dim is not None:
            return ["matrix", "array"] if len(dim.data) == 2 else ["array"]
        return ["numeric" if v.type == "double" else v.type]
    raise NotSupported("class() of this kind of value")


def class_(sess, call, args):
    x = args[0][1]
    cls = class_of(x)
    with mem.reserve(len(cls), "character"):
        own = x.attrs.get("class") if getattr(x, "attrs", None) else None
        # (the class attribute's names are its value's too: class(noquote("a", right = TRUE)), R 4.5.3)
        return RVector("character", cls, {"names": own.attrs["names"]} if own is not None and own.attrs else None)


def inherits(sess, call, args):
    x, what, which = MISSING, MISSING, MISSING
    for name, v in args:
        if name == "x":
            x = v
        elif name == "what":
            what = v
        elif name == "which":
            which = v
    if not isinstance(what, RVector) or what.type != "character":
        if isinstance(what, RVector) or what is NULL:
            raise RError("'what' must be a character vector or an object with a nameOfClass() method", call)
        raise NotSupported("inherits() with this 'what'")
    if which is MISSING:
        flag = False
    elif isinstance(which, RVector) and which.type == "logical" and len(which.data) == 1:
        if which.data[0] is None:
            raise NotSupported("inherits() with which = NA")
        flag = which.data[0]
    elif isinstance(which, RVector) or which is NULL:
        raise RError("'which' must be a length 1 logical vector", call)
    else:
        raise NotSupported("inherits() with this 'which'")
    own = x.attrs.get("class") if isinstance(x, RList) and x.attrs else None
    # (a missing argument's error: conditions.SomeClasses)
    cls = own.data if own is not None and not flag and hasattr(own.data, "known") else class_of(x)
    if flag:
        with mem.reserve(len(what.data), "integer"):
            return RVector("integer", [cls.index(w) + 1 if w in cls else 0 for w in what.data])
    return RVector("logical", [any(w in cls for w in what.data)])


ATTR_FORMALS = ("x", "which", "exact")


def attr_check(e, plan):
    """attr()'s shape, before its arguments run: two or three (R's own message), named only by its formals."""
    if len(e.args) not in (2, 3):
        raise RError("either 2 or 3 arguments are required", e)
    names = [n for n, _ in e.args if n is not None]
    if any(n not in ATTR_FORMALS for n in names) or len(set(names)) != len(names) or (
            len(e.args) == 2 and "exact" in names):
        raise NotSupported("attr() with these argument names")


def _attr_args(args):
    """attr()'s arguments by formal: the named ones, then the others in order (R 4.5.3: attr(which = "class",
    y ~ x))."""
    got = {name: v for name, v in args if name is not None}
    rest = iter(v for name, v in args if name is None)
    for f in ATTR_FORMALS:
        if f not in got:
            v = next(rest, None)
            if v is not None:
                got[f] = v
    return got


def attr(sess, call, args):
    """attr(x, which, exact = FALSE): one attribute, by its name or a unique partial name."""
    got = _attr_args(args)
    x, which = got["x"], got["which"]
    exact = False
    if "exact" in got:
        v = got["exact"]
        if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None):
            raise NotSupported("attr() with this exact =")
        exact = v.data[0]
    if not isinstance(which, RVector) or which.type != "character":
        if isinstance(which, RVector) or which is NULL:
            raise RError("'which' must be of mode character", call)
        raise NotSupported("attr() with this 'which'")
    if len(which.data) != 1:
        raise RError("exactly one attribute 'which' must be given", call)
    w = which.data[0]
    if isinstance(x, (Sym, RClosure, RBuiltin)) or x is NULL or x is MISSING or w is None:
        return NULL
    if isinstance(x, REnv):
        from .envs import attributes
        attrs = attributes(x)
    elif isinstance(x, (RVector, RList, Lang)):
        attrs = x.attrs or {}
    else:
        raise NotSupported("attr() of this kind of value")
    if w not in attrs and not exact:
        hits = [k for k in attrs if k.startswith(w)]
        w = hits[0] if len(hits) == 1 else None
    if w not in attrs:
        return NULL
    a = attrs[w]
    if a is None:
        raise NotSupported("the \"%s\" attribute of a package's environment" % w)
    if w == "row.names" and isinstance(a, RVector) and a.attrs:
        # (a data frame's row names as R gives them: frames.py's mark of automatic ones is Rill's own)
        with mem.reserve(len(a.data), a.type):
            return RVector(a.type, list(a.data))
    return a


def environment(sess, call, args):
    """The current environment, a closure's or formula's own, or NULL for a vector."""
    fun = args[0][1] if args else NULL
    if fun is NULL:
        from .envs import _env
        if sess.data_columns is not None or sess._own_scopes():
            # (the data's own, R 4.5.3: environmentName(with(list(a = 1), environment())) is "")
            raise NotSupported("environment() among with()'s data")
        return _env(sess.frame)
    if isinstance(fun, RClosure):
        from .base import BASE_CODE
        if fun.enclosing is BASE_CODE:
            raise NotSupported("environment() of one of R's own functions")
        return GLOBAL_ENV if fun.enclosing is None else REnv(fun.enclosing)
    if isinstance(fun, Lang) and fun.attrs is not None:
        return fun.attrs.get(".Environment", NULL)
    if isinstance(fun, RVector):
        return NULL
    raise NotSupported("environment() of this kind of value")


# ---------------------------------------------------------------- all.vars

def _logical_flag(v, what):
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None:
        return v.data[0]
    raise NotSupported("all.vars() with this %s" % what)


def all_vars(sess, call, args):
    """all.vars(expr, functions = FALSE, max.names = -1L, unique = TRUE): the symbols, left to right; a function's
    position is skipped, with whatever it holds (all.vars(quote(f(x)(y))) is "y"), unless functions."""
    expr, functions, limit, unique = MISSING, False, -1, True
    for name, v in args:
        if name == "expr":
            expr = v
        elif name == "functions":
            functions = _logical_flag(v, "functions =")
        elif name == "unique":
            unique = _logical_flag(v, "unique =")
        elif name == "max.names":
            # (taken as an integer: NA, or a number out of the integer range with R's warning, gives no names;
            # -1 every name, any other negative none, R 4.5.3)
            if not (isinstance(v, RVector) and len(v.data) == 1 and (
                    v.type in ("integer", "double") or (v.type == "logical" and v.data[0] is None))):
                raise NotSupported("all.vars() with this max.names =")
            m = v.data[0]
            if m is None or m != m:
                limit = 0
            elif abs(m) >= 2147483648:
                sess.warn("NAs introduced by coercion to integer range", call)
                limit = 0
            else:
                limit = int(m)
                limit = -1 if limit == -1 else max(limit, 0)
        else:
            raise NotSupported("all.vars() with these arguments")
    if isinstance(expr, (RVector, RList)) or expr is NULL:
        return RVector("character", [])
    if not isinstance(expr, (Lang, Sym)):
        raise NotSupported("all.vars() of this kind of value")
    nodes = _bound(expr)[0]
    # (the walk's stack, the names and the set of those seen: a slot and a string's share each, per part)
    with mem.reserve(nodes, "character", (2 * nodes, "list")):
        return _all_vars(expr, functions, limit, unique)


def _all_vars(expr, functions, limit, unique):
    names, seen = [], set()
    stack = [expr]
    while stack:
        e = stack.pop()
        if isinstance(e, Sym):
            if e.name and (not unique or e.name not in seen):
                seen.add(e.name)
                names.append(e.name)
        elif isinstance(e, Lang):
            stack.extend(v for _, v in reversed(e.args))
            if functions:
                stack.append(e.fn)
        elif e is MISSING or isinstance(e, RVector) or e is NULL or isinstance(e, Formals):
            # (a function literal's formals, defaults included, give no names: R 4.5.3,
            # all.vars(quote(function(x = a) b)) is "b")
            continue
        else:
            raise NotSupported("all.vars() of this kind of call")
    return RVector("character", names[:int(limit)] if limit >= 0 else names)


# ---------------------------------------------------------------- formula() and as.formula()

def _method_error(message, call, frames):
    err = RError(message, call)
    err.frames = frames
    return err


def _from_text(sess, x, call, frames):
    """formula.character: the text's one expression, a formula call."""
    from .parse import ParseError, parse
    if len(x.data) != 1:
        raise NotSupported("formula() of %d strings" % len(x.data))
    s = x.data[0]
    if s is None:
        raise _method_error("invalid formula NA_character_: not a call", call, frames)
    with mem.reserve(0, "character", extra_bytes=mem.PARSE_BYTES_PER_CHAR * len(s)):
        try:
            exprs = parse(s)
        except ParseError:
            raise NotSupported("formula() of text that doesn't parse")
    if len(exprs) != 1:
        raise _method_error("parsing result not of length one, but %d" % len(exprs),
                            PLAIN, frames + ["str2lang"])
    e = exprs[0]
    if not isinstance(e, Lang):
        raise _method_error("invalid formula %s: not a call" % fmt.deparse(x), call, frames)
    if not (isinstance(e.fn, Sym) and e.fn.name == "~"):
        raise NotSupported("formula() of a call other than ~")
    return tilde(e)


def _formula(sess, x, call, frames, method_call):
    if is_formula(x):
        if "terms" in _class_attr(x):
            return Lang(x.fn, x.args, {"class": _chr("formula"), ".Environment": x.attrs.get(".Environment", NULL)})
        return x
    if isinstance(x, Lang) and x.attrs is None and isinstance(x.fn, Sym) and x.fn.name == "~":
        return tilde(x)
    if isinstance(x, RVector) and x.type == "character":
        return _from_text(sess, x, method_call("formula.character"), frames + ["formula.character"])
    if isinstance(x, (RVector, RList)) and x is not NULL:
        # (formula.default's error)
        head = PLAIN
        raise _method_error("invalid formula", head, frames + ["formula.default", "%||%"])
    raise NotSupported("formula() of this kind of value")


def formula(sess, call, args):
    if len(args) != 1:
        raise NotSupported("formula() with these arguments")
    x = args[0][1]
    f = _formula(sess, x, call, ["formula"], lambda m: Lang(sym(m), call.args))
    return _made_here(sess, x, f)


def as_formula(sess, call, args):
    if len(args) != 1:
        raise NotSupported("as.formula() with these arguments")
    x = args[0][1]
    if is_formula(x):
        return x
    method = lambda m: PLAIN
    f = _formula(sess, x, call, ["as.formula", "formula"], method)
    return _made_here(sess, x, f)


# ---------------------------------------------------------------- terms()

def _number(e):
    return isinstance(e, RVector) and e.type in ("integer", "double") and not e.attrs and len(e.data) == 1


def _is_op(e, ops=FORMULA_OPS):
    return isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name in ops and 1 <= len(e.args) <= 2


def _power(e, call, warn=None):
    """`^`'s power: a number taken as an integer (out of its range NA, with R's warning), of at least 2."""
    p = e.args[1][1] if len(e.args) == 2 else None
    if p is None or not _number(p) or p.data[0] is None or p.data[0] != p.data[0]:
        raise RError("invalid power in formula", call)
    if abs(p.data[0]) >= 2147483648:
        if warn is not None:
            warn("NAs introduced by coercion to integer range", call)
        raise RError("invalid power in formula", call)
    n = int(p.data[0])
    if n < 2:
        raise RError("invalid power in formula", call)
    return n


def _bound(x):
    """(nodes, characters): the formula's parts, and a bound on the characters of their deparse (a name or a string
    ten characters for each of its own, as escapes may take, and its quotes; a number 30; a call its parentheses,
    and each argument its separator, spacing and name), counted on a stack before anything is built."""
    nodes = chars = 0
    stack = [x]
    while stack:
        e = stack.pop()
        nodes += 1
        if isinstance(e, Sym):
            chars += ESCAPE_BOUND * len(e.name) + 2
        elif isinstance(e, Lang):
            chars += 4 + sum(6 + (2 * len(name) + 3 if name else 0) for name, _ in e.args)
            stack.append(e.fn)
            stack.extend(v for _, v in e.args)
        elif isinstance(e, RVector) and e.type == "character":
            # (a string's deparse escapes each character, up to ten for one: "\U0001fffe", as print()'s bound)
            chars += sum(ESCAPE_BOUND * len(s) + 2 if s is not None else 13 for s in e.data)
        elif isinstance(e, Formals):
            # (a function literal's formals: each name as a symbol's, and its default walked)
            chars += sum(ESCAPE_BOUND * len(name) + 6 for name, _ in e.items)
            stack.extend(v for _, v in e.items)
        else:
            chars += 30
    return nodes, chars


class _Arg:
    __slots__ = ("name",)

    def __init__(self, name):
        self.name = name


def _key(e):
    """A variable's identity as R matches variables: its structure, a number or logical by its value (f(1) is
    f(1L) and f(TRUE), but not f("1")), flattened on a stack."""
    out = []
    stack = [e]
    while stack:
        x = stack.pop()
        if isinstance(x, _Arg):
            out.append(("a", x.name))
        elif isinstance(x, Sym):
            out.append(("s", x.name))
        elif isinstance(x, Lang):
            out.append(("L", len(x.args)))
            for name, v in reversed(x.args):
                stack.append(v)
                stack.append(_Arg(name))
            stack.append(x.fn)
        elif isinstance(x, RVector) and not x.attrs and len(x.data) == 1 and x.type in ("logical", "integer", "double"):
            v = x.data[0]
            # (a missing value by its type: f(NA) and f(NA_real_) are two variables, R 4.5.3)
            out.append(("n", x.type if v is None else repr(float(v) + 0.0)))
        elif isinstance(x, RVector) and not x.attrs:
            out.append(("v", x.type, tuple(x.data)))
        elif x is MISSING or x is NULL:
            out.append(("m" if x is MISSING else "z",))
        elif isinstance(x, Formals):
            # (a function literal's formals, f(function(x) x): their names, then their defaults)
            out.append(("F", tuple(name for name, _ in x.items)))
            stack.extend(v for _, v in reversed(x.items))
        else:
            raise NotSupported("terms() of a formula with this operand")
    return tuple(out)


def _label(e):
    """A variable's label: its deparse at a 500-character width, its lines joined by newlines (R 4.5.3:
    f({x; z}) is "f({\n    x\n    z\n})")."""
    return "\n".join(fmt.deparse_lines(e, cutoff=500))


def _variables(lhs, rhs, call, warn=None, data=False):
    """The variables, left to right, each once (by _key): [(expr, label)] and each key's index."""
    out, at = [], {}

    def add(e):
        k = _key(e)
        if k not in at:
            at[k] = len(out)
            out.append((e, _label(e)))

    if lhs is not None:
        add(lhs)
    dot = False
    stack = [rhs]
    while stack:
        e = stack.pop()
        if isinstance(e, Sym):
            if e.name == ".":
                dot = True
            else:
                add(e)
        elif _number(e):
            if e.data[0] not in (0, 1):
                raise RError("invalid model formula in ExtractVars", call)
        elif _is_op(e):
            if e.fn.name == "^":
                _power(e, call, warn)
                stack.append(e.args[0][1])
            else:
                stack.extend(v for _, v in reversed(e.args))
        elif isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name == "~":
            raise RError("invalid model formula", call)
        elif isinstance(e, Lang):
            add(e)
        elif isinstance(e, RVector) and e.type == "character" and len(e.data) == 1:
            raise RError("invalid model formula in ExtractVars", call)
        else:
            raise NotSupported("terms() of a formula with this operand")
    if dot and not data:
        raise RError("'.' in formula and no 'data' argument", call)
    return out, at


class _Charge:
    """terms()'s reservations, one per list of terms it builds, held until it returns (§8.5): an upper bound of its
    peak, as every list it makes is counted.  A term costs its list slot and its set of variables, a Python int of
    a byte per eight variables beyond an integer's."""

    def __init__(self, nvars):
        self.extra = nvars // 8 + 1
        self.held = []

    def __call__(self, n):
        self.hold(mem.reserve(n, "list", (n, "integer"), extra_bytes=n * self.extra))

    def hold(self, r):
        r.__enter__()
        self.held.append(r)

    def release(self):
        while self.held:
            self.held.pop().__exit__(None, None, None)


def _plus(a, b):
    seen = set(a)
    return a + [t for t in b if not (t in seen or seen.add(t))]


def _unique(ts):
    seen = set()
    return [t for t in ts if not (t in seen or seen.add(t))]


def _union(ts):
    u = 0
    for t in ts:
        u |= t
    return u


def _encode(rhs, at, charge, call):
    """The right side's terms, as sets of variable indices (bit masks), and the intercept."""
    intercept = [True]
    # (each frame: expression, parity, its operands' results so far)
    stack = [[rhs, True, []]]
    result = None
    while stack:
        frame = stack[-1]
        e, parity, done = frame
        if _is_op(e) and e.fn.name != "^" and len(done) < len(e.args):
            k = len(done)
            flip = e.fn.name == "-" and (len(e.args) == 1 or k == 1)
            stack.append([e.args[k][1], parity != flip, []])
            continue
        if _is_op(e) and e.fn.name == "^" and not done:
            stack.append([e.args[0][1], parity, []])
            continue
        stack.pop()
        if isinstance(e, Sym) and e.name == ".":
            # (a `.` left after expansion, with data of no other columns: no terms, R 4.5.3)
            r = []
        elif isinstance(e, Sym) or (isinstance(e, Lang) and not _is_op(e)):
            r = [1 << at[_key(e)]]
        elif _number(e):
            intercept[0] = parity if e.data[0] == 1 else not parity
            r = []
        else:
            op = e.fn.name
            if op == "(" or (len(done) == 1 and op in ("+", "*", "/", "%in%")):
                # (a unary +, *, / or %in% is its operand; a unary : or - has no terms, R 4.5.3)
                r = done[0]
            elif len(done) == 1 and op in ("-", ":"):
                r = []
            elif op == "+":
                r = _plus(done[0], done[1])
            elif op == "-":
                drop = set(done[1])
                r = [t for t in done[0] if t not in drop]
            elif op == ":" or op == "*":
                a, b = done
                charge(len(a) * len(b))
                cross = _unique([x | y for x in a for y in b])
                r = cross if op == ":" else _plus(_plus(a, b), cross)
            elif op == "/":
                # (nothing when the left side has no terms: y ~ 1 / a has none, R 4.5.3)
                a, b = done
                u = _union(a)
                r = _plus(a, _unique([u | y for y in b])) if a else []
            elif op == "%in%":
                a, b = done
                u = _union(b)
                r = _unique([x | u for x in a])
            else:  # "^"
                # (each step every term so far with every term of the operand, in that order: (a + b + c)^3 is
                # a, a:b, a:c, a:b:c, b, b:c, c before ordering, R 4.5.3)
                a = done[0]
                r = list(a)
                for _ in range(_power(e, call) - 1):
                    charge(len(r) * len(a))
                    nxt = _unique([x | y for x in r for y in a])
                    if nxt == r:
                        break
                    r = nxt
        charge(len(r))
        if stack:
            stack[-1][2].append(r)
        else:
            result = r
    return result, intercept[0]


def _popcount(t):
    return bin(t).count("1")


def _plus_chain(names):
    e = sym(names[0])
    for n in names[1:]:
        e = Lang(sym("+"), [(None, e), (None, sym(n))])
    return e


def expand_dot(x, names, call):
    """The formula with each `.` of its right side, outside any other call, standing for data's columns but those
    on the left side (R 4.5.3: y ~ . is y ~ x + g; elsewhere they are parenthesized, y ~ a - (x + g), but as the
    whole right side or a `+`'s left operand; one column is its name; none leaves the `.`).  A variable not in
    the data after a `.` makes R warn that its variable list changed: refused."""
    lhs = x.args[0][1] if len(x.args) == 2 else None
    on_left = set(_all_vars(lhs, False, -1, True).data) if lhs is not None else set()
    cols = [n for n in names if n not in on_left]
    rhs = x.args[-1][1]
    if not cols:
        return x
    bare = _plus_chain(cols)
    wrapped = bare if len(cols) == 1 else Lang(sym("("), [(None, bare)])
    # (rebuilt bottom-up on a stack: each frame an operator call and its rebuilt operands so far)
    seen_dot, found = [False], [False]

    def leaf(e, left_of_plus):
        if isinstance(e, Sym) and e.name == ".":
            seen_dot[0] = found[0] = True
            return bare if left_of_plus else wrapped
        if seen_dot[0] and isinstance(e, Sym) and e.name not in names:
            # (a name not in the data after a `.`: R warns that its variable list changed; a call is a variable
            # of its own, y ~ . + I(x^2) and y ~ . + log(w) are fine, R 4.5.3)
            raise NotSupported("a formula's '.' with other variables after it")
        return e

    if not _is_op(rhs):
        new = leaf(rhs, True)
    else:
        stack = [[rhs, False, []]]
        new = None
        while stack:
            frame = stack[-1]
            e, left_of_plus, done = frame
            if len(done) < len(e.args):
                k = len(done)
                a = e.args[k][1]
                lp = (e.fn.name == "+" and len(e.args) == 2 and k == 0) or e.fn.name == "("
                if _is_op(a) and not (e.fn.name == "^" and k == 1):
                    stack.append([a, lp, []])
                else:
                    done.append(a if e.fn.name == "^" and k == 1 else leaf(a, lp))
                continue
            stack.pop()
            r = Lang(e.fn, [(name, v) for (name, _), v in zip(e.args, done)])
            if stack:
                stack[-1][2].append(r)
            else:
                new = r
    if not found[0]:
        # (no `.`: data's names aren't read, so a repeated one is no error: terms(y ~ x, data = d) with two
        # columns x is fine, R 4.5.3)
        return x
    dup = [n for k, n in enumerate(names) if n in names[:k]]
    if dup:
        raise RError("duplicated name '%s' in data frame using '.'" % dup[0], call)
    args = list(x.args[:-1]) + [(x.args[-1][0], new)]
    return Lang(x.fn, args, x.attrs)


def terms_formula(x, keep_order, call, warn=None, data_names=None):
    """terms(x) of a formula: the terms object (see the module's docstring); with data's column names, its `.`
    expanded first (expand_dot)."""
    if data_names is not None and len(x.args) in (1, 2):
        x = expand_dot(x, data_names, call)
    if len(x.args) == 2:
        lhs, rhs = x.args[0][1], x.args[1][1]
    elif len(x.args) == 1:
        lhs, rhs = None, x.args[0][1]
    else:
        raise NotSupported("terms() of this formula")
    # (the walks: their stacks, the variables and their index, a label per variable, and the deparses, one
    # variable's built at a time beyond the labels kept)
    nodes, chars = _bound(x)
    charge = _Charge(0)
    try:
        charge.hold(mem.reserve(nodes, "list", (nodes, "character"), extra_bytes=2 * chars + DEPARSE_PIECE_BYTES * nodes))
        vars_, at = _variables(lhs, rhs, call, warn, data_names is not None)
        nv = len(vars_)
        charge.extra = nv // 8 + 1
        ts, intercept = _encode(rhs, at, charge, call)
        first = 1 if lhs is not None else 0
        offsets = [i for i in range(first, nv)
                   if isinstance(vars_[i][0], Lang) and isinstance(vars_[i][0].fn, Sym) and vars_[i][0].fn.name == "offset"]
        if offsets:
            mask = _union(1 << i for i in offsets)
            charge(len(ts))
            ts = [t for t in ts if not t & mask]
        if not keep_order:
            charge(len(ts))
            ts = sorted(ts, key=_popcount)
        nt = len(ts)
        chars = sum(sum(len(vars_[i][1]) + 1 for i in range(nv) if t >> i & 1) for t in ts)
        entries = sum(_popcount(t) for t in ts)
        # (the factors matrix, the labels twice (term.labels and the matrix's column names), the order, the terms
        # already coded (a list per variable, an entry per variable of each term), and the attributes' lists)
        with mem.reserve(nv * nt, "integer", (2 * nt, "character"), (2 * nt, "integer"),
                         (entries + 2 * nv + 8, "list"), extra_bytes=2 * chars):
            labels = [":".join(vars_[i][1] for i in range(nv) if t >> i & 1) for t in ts]
            attrs = {"variables": Lang(sym("list"), [(None, e) for e, _ in vars_])}
            if offsets:
                attrs["offset"] = RVector("integer", [i + 1 for i in offsets])
            if nt:
                # (a variable of a term is coded by contrasts (1) when the term without it is within an earlier
                # term, else by a column per level (2), R 4.5.3: in ~ y:x + x:h, h is 1, as x is within y:x; in
                # ~ a + a:b, a is 2 in a:b.  The response counts as any variable: g ~ g:h + k:h codes k:h's k by
                # contrasts.  The earlier terms are listed by variable, and the rest's rarest variable's list read)
                before = [[] for _ in range(nv)]
                codes = [0] * (nv * nt)
                for j, t in enumerate(ts):
                    for i in range(nv):
                        if t >> i & 1:
                            rest = t & ~(1 << i)
                            within = not rest or any(not rest & ~u for u in min(
                                (before[k] for k in range(nv) if rest >> k & 1), key=len))
                            codes[j * nv + i] = 1 if within else 2
                    for i in range(nv):
                        if t >> i & 1:
                            before[i].append(t)
                attrs["factors"] = RVector("integer", codes, {
                    "dim": RVector("integer", [nv, nt]),
                    "dimnames": RList([RVector("character", [label for _, label in vars_]),
                                       RVector("character", labels)])})
            else:
                attrs["factors"] = RVector("integer", [])
            attrs["term.labels"] = RVector("character", labels)
            attrs["order"] = RVector("integer", [_popcount(t) for t in ts])
            attrs["intercept"] = RVector("integer", [1 if intercept else 0])
            attrs["response"] = RVector("integer", [1 if lhs is not None else 0])
            attrs["class"] = RVector("character", ["terms", "formula"])
            attrs[".Environment"] = x.attrs.get(".Environment", NULL)
            return Lang(x.fn, x.args, attrs)
    finally:
        charge.release()


def terms(sess, call, args):
    """terms(x, keep.order = FALSE): a formula's terms; a terms object as it is."""
    x = [v for name, v in args if name == "x"][0]
    if is_formula(x) and "terms" in _class_attr(x):
        # (a terms object is returned as it is, whatever else is given: R 4.5.3, keep.order twice included)
        return x
    if sum(1 for name, _ in args if name == "keep.order") > 1:
        raise NotSupported("terms() with keep.order given twice")
    keep = False
    data_names = None
    for name, v in args:
        if name == "x":
            continue
        if name == "data":
            from .frames import is_df
            if v is NULL:
                continue
            if not is_df(v):
                raise NotSupported("terms() with this data =")
            data_names = list(v.attrs["names"].data)
            continue
        if name != "keep.order":
            raise NotSupported("terms() with these arguments")
        if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None):
            raise NotSupported("terms() with this keep.order =")
        keep = v.data[0]
    if is_formula(x):
        if "terms" in _class_attr(x):
            return x
        # (its errors name terms.formula: base.METHODS)
        return terms_formula(x, keep, call, sess.warn, data_names)
    if isinstance(x, RVector):
        # (terms.default's error for an atomic vector, R 4.5.3)
        err = RError("$ operator is invalid for atomic vectors", PLAIN)
        err.frames = ["terms", "terms.default", "%||%", "%||%"]
        raise err
    raise NotSupported("terms() of this kind of value")


def labels(sess, call, args):
    """labels() of a terms object: its term labels."""
    x = args[0][1]
    if len(args) != 1 or not (is_formula(x) and "terms" in _class_attr(x)):
        raise NotSupported("labels() of this kind of value")
    return x.attrs["term.labels"]


ENTRIES = {"labels": labels, "class": class_, "inherits": inherits, "attr": attr, "environment": environment, "all.vars": all_vars,
           "formula": formula, "as.formula": as_formula, "terms": terms}
