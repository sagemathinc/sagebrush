"""Rill's argument matcher (design/rill.md §4): how a call's arguments meet a
function's formals, as R does, checked before any argument is evaluated.

One path for every function: A1.2's builtins declare their formals as data
here, and A1.3's closures use the same matcher.  Two kinds, as R has them:

- a closure's formals, matched in R's three passes: exact names, then unique
  partial names (only formals before `...`, and only those still unmatched),
  then position; what is left goes to `...`, or is R's "unused argument"
  error.  Names after `...` match exactly or not at all.
- a primitive's fixed arity, with R's own count and name messages.

The texts are R 4.5.3's (rill-tests/args/).  match() returns, for each actual
argument in call order, the formal it matched, or None where it went to `...`;
the evaluator evaluates nothing until it has that plan.

A named empty argument, f(x = , 2), is matched by name like any other, but its
formal stays open to position: 2 is x there (R 4.5.3).  An unnamed one, f(, 2),
takes its place.  callfns.supplied() leaves out the empty ones another argument replaced.
"""

from .eval import EMPTY_DOT, RError
from .values import MISSING

DOTS = "..."


class Closure:
    """A closure-like signature: formal names in order (DOTS among them), and the ones with no default, which a
    call must supply: R reads them first, so a call without one is an error before any argument runs."""
    __slots__ = ("formals", "required")

    def __init__(self, *formals, required=()):
        assert all(f in formals and f != DOTS for f in required)
        self.formals = formals
        self.required = required


class Primitive:
    """A primitive's signature: it takes exactly len(names) arguments (or, with
    dots, at least `least` and any more after them, ignored by the caller)."""
    __slots__ = ("names", "dots", "least", "any_name")

    def __init__(self, *names, dots=False, least=None, any_name=False):
        self.names = names
        self.dots = dots
        self.least = len(names) if least is None else least
        # (a primitive that takes its argument by position whatever its name, R 4.5.3: cumsum(z = 1) is 1)
        self.any_name = any_name


def match(call, sig, name, multiline=False):
    """For each actual argument of `call`, the formal it matches (None: `...`).
    Raises R's error for an argument that matches no formal, a formal matched
    twice, or a partial name matching several formals."""
    if isinstance(sig, Primitive):
        return _match_primitive(call, sig, name)
    formals = sig.formals
    if formals and formals[0] == DOTS and all(an is None for an, _ in call.args):
        # (nothing named, and `...` first: all of it is `...`)
        return [None] * len(call.args)
    dots_at = formals.index(DOTS) if DOTS in formals else len(formals)
    actuals = call.args
    plan = [None] * len(actuals)
    taken = {}
    # 1: exact names (any formal but ...)
    for i, (an, _) in enumerate(actuals):
        if an is None:
            continue
        if an in formals and an != DOTS:
            if an in taken:
                raise RError('formal argument "%s" matched by multiple actual arguments' % an, call)
            taken[an] = i
            plan[i] = an
    # 2: unique partial names, among the formals before ... that no exact name
    # took; a formal two partial names reach is matched twice (R 4.5.3:
    # numeric(len = 2, le = 3)), while one an exact name took is no candidate
    # (numeric(length = 1, len = 2): len is unused)
    exact = set(taken)
    for i, (an, _) in enumerate(actuals):
        if an is None or plan[i] is not None or an == "":
            continue
        hits = [f for f in formals[:dots_at] if f != DOTS and f not in exact and f.startswith(an)]
        if len(hits) > 1:
            raise RError("argument %d matches multiple formal arguments" % (i + 1), call)
        if hits:
            if hits[0] in taken:
                raise RError('formal argument "%s" matched by multiple actual arguments' % hits[0], call)
            taken[hits[0]] = i
            plan[i] = hits[0]
    # 3: position: unnamed actuals fill the formals before ... that are unmatched, or matched by an empty argument
    free = [f for f in formals[:dots_at] if f not in taken or actuals[taken[f]][1] is MISSING or actuals[taken[f]][1] is EMPTY_DOT]
    unused = []
    for i, (an, v) in enumerate(actuals):
        if plan[i] is not None:
            continue
        if an is None and free:
            plan[i] = free.pop(0)
            taken[plan[i]] = i
        elif dots_at < len(formals):
            plan[i] = None          # (into ...)
        else:
            unused.append(i)
    if unused:
        from .callfns import Unused
        raise Unused(call, unused, multiline)
    return plan


def _match_primitive(call, sig, name):
    actuals = call.args
    n = len(actuals)
    if (n > len(sig.names) and not sig.dots) or n < sig.least:
        word = "argument" if n == 1 else "arguments"
        need = len(sig.names)
        raise RError("%d %s passed to '%s' which requires %d" % (n, word, name, need), call)
    plan = []
    for i, (an, _) in enumerate(actuals):
        formal = sig.names[i] if i < len(sig.names) else None
        if an is not None and formal is not None and an != formal and not sig.any_name:
            raise RError("supplied argument name '%s' does not match '%s'" % (an, formal), call)
        plan.append(formal)
    return plan


# (R 4.5.3: where the closure first uses the missing argument, the frames of its "Calls:" line, and the method its
# header names, if any)
MISSING_FRAMES = {"quantile": (("quantile", "quantile.default", "is.factor"), "quantile.default"),
                  "pretty": (("pretty", "pretty.default"), "pretty.default"),
                  "median": (("median", "median.default", "is.factor"), "median.default"),
                  "summary": (("summary", "summary.default", "is.factor"), "summary.default"),
                  "var": (("var", "is.data.frame"), None), "sd": (("sd", "var", "is.data.frame"), None),
                  "IQR": (("IQR", "diff", "quantile"), None), "with": (("with", "with.default", "eval"), "with.default"),
                  "cut": (("cut", "cut.default"), "cut.default")}
# (the text functions, textfns.py, list themselves; the ones that test their text for a factor first list that too, R
# 4.5.3: f <- function() grepl("a"); f() is "Calls: f -> grepl -> is.factor", with the pattern missing "f -> grepl")
TEXT_FORMAL = {"grepl": "x", "grep": "x", "sub": "x", "gsub": "x", "regexpr": "text", "gregexpr": "text", "regexec": "text", "strrep": None,
               "chartr": None, "strtoi": None, "regmatches": None, "regmatches<-": None, "strsplit": None}


def _no_formula(call):
    """Refuse points(formula = y ~ x), which has no x: R draws it (?plot.formula)."""
    from .eval import FORMULA_DRAWN, NotSupported, argument_expr
    from .values import Lang, Sym
    name = getattr(call.fn, "name", None)
    if name in FORMULA_DRAWN and call.args and call.args[0][0] and "formula".startswith(call.args[0][0]):
        e = argument_expr(call.args[0][1])
        if isinstance(e, Sym) or isinstance(e, Lang) and getattr(e.fn, "name", None) == "~":
            raise NotSupported("%s() of a formula" % name)


def check_required(call, sig, plan):
    """R's error for a formal with no default that no argument matched, before any argument is evaluated
    (astra's and daybreak3's #999 MISSING-2 / FORMALS-1; rill-tests/access/#is-vector-missing-x-first)."""
    from .eval import SPREAD_ORDER
    if plan and getattr(call.fn, "name", None) in SPREAD_ORDER:
        return  # (R evaluates and checks others first; stats.py calls missing_formals then)
    missing_formals(call, sig, plan)


def missing_formals(call, sig, plan):
    for formal in getattr(sig, "required", ()):
        if formal not in plan:
            if getattr(call.fn, "name", None) in TEXT_FORMAL and formal != sig.required[0]:
                return  # (R evaluates the ones before it first; textfns._framed raises the error then)
            _no_formula(call)
            err = RError('argument "%s" is missing, with no default' % formal, call)
            name = getattr(call.fn, "name", None)
            frames = MISSING_FRAMES.get(name)
            if name in TEXT_FORMAL:
                err.frames = (name, "is.factor") if TEXT_FORMAL[name] == formal else (name,)
            if frames is not None:
                err.frames = frames[0]
                if frames[1] is not None:
                    # (the method's header takes the call's arguments as written: a closure's forwarded `...`
                    # stays `...`, R 4.5.3: f <- function(...) median(...); f() is "Error in median.default(...)")
                    from .eval import method_call
                    err.call = method_call(call, frames[1])
            raise err


def is_missing(v):
    return v is MISSING
