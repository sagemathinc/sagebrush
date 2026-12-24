"""Rill's evaluator (design/rill.md §4, §8).

It evaluates constants, symbols, assignment, special forms and calls
of builtins and closures.  It walks the tree with
an explicit continuation stack, never host recursion, and counts nested
calls against `options(expressions)` (5000), as R does (rill-tests/parse/
test_4.R, test_5.R).

Errors are RError (R's message and, if R names one, the call); a
construct A1.1 doesn't evaluate yet is NotSupported, Rill's own message.
Nothing here ends Stop (KeyboardInterrupt) or any exception it doesn't
name (design §8.1): where one passes, the steps begun are closed, and it goes on.
"""

import collections

from .values import MISSING, NULL, UNKNOWN_FIELD, ExitFunction, Formals, Lang, Placeholder, RBuiltin, RClosure, REnv, RExpr, RList, RPairlist, ShownCall, Sym, RVector, SpecialFrame, chr_, has_class, sym, user_marked, written_args

NESTED_TOO_DEEPLY = "evaluation nested too deeply: infinite recursion / options(expressions=)?"
LOOP_FRAMES = ("for_body", "while_body", "while_condition", "repeat_body")
# the calls a model frame's variable may not make: R evaluates it in an environment of data's columns, so its
# assignments, loop variables and workspace calls stay there (R 4.5.3: y ~ I({ for (i in 1:2) x; x + i }) leaves a
# global i alone, and exists("x") sees data's x); Rill evaluates it over the global environment
DATA_LOCAL_CALLS = frozenset(("<-", "=", "<<-", "for", "while", "repeat", "assign", "rm", "exists", "ls", "get",
                              "get0", "mget", "environment", "local", "eval", "evalq"))
CONTROL_ARITY = {"(": 1, "for": 3, "while": 2, "repeat": 1, "break": 0, "next": 0}
# the calls _enter evaluates as syntax, which R looks up like any other function: a user's function of one of these
# names is called instead (R 4.5.3: f <- function() { return <- function(x) 42; return(1); 2 }; f() is 2), and a
# binding that isn't a function is skipped (return <- 5 leaves return(1) alone).  Session.shadowed holds the ones
# bound anywhere but base, so a call of one bound nowhere stays on the fast path after one set test.
SYNTAX_CALLS = frozenset(("function", "return", "if", "for", "while", "repeat", "break", "next", "switch", "quote",
                          "~", "<-", "=", "<<-", "(", "{", "&&", "||"))
# R's function kinds where FORMALS describes argument matching without describing the call context.
PRIMITIVES_WITH_CLOSURE_MATCHING = {"Exec", "Tailcall", "all", "any", "crossprod", "list", "log", "max", "min", "prod", "range", "substitute",
                                    "rep", "round", "signif", "sum", "tcrossprod"}
# (the primitives that match as closures do and leave out an empty argument, R 4.5.3: f <- function(...) round(...);
# f(1.23, digits = , 1) is 1.2)
MATCH_EMPTY = frozenset(("log", "rep", "round", "signif"))
CLOSURES_WITHOUT_CLOSURE_MATCHING = {"%in%", "%o%", "levels", "raw"}
# the calls through which a break or next in a for loop's sequence still reaches an enclosing loop (R 4.5.3:
# for (i in 1:3) for (j in sqrt(break)) 0 leaves i at 1, and for (j in c(break)) 0 finds no loop), with unary
# -, + and ! and log of one unnamed x; and the calls whose "no loop" error then has no call (Error: ...)
SEQUENCE_JUMP_CALLS = frozenset(("sqrt", "exp", "expm1", "log1p", "floor", "ceiling", "sign", "sin", "cos", "tan",
                                 "asin", "acos", "atan", "sinh", "cosh", "tanh", "asinh", "acosh", "atanh",
                                 "cospi", "sinpi", "tanpi", "gamma", "lgamma", "digamma", "trigamma", "seq_len",
                                 "seq_along"))
UNCALLED_JUMP_CALLS = frozenset(("round", "signif", "rep"))
# builtins written in R as closures, whose arguments R evaluates as their body asks for them, in their formals'
# order (R 4.5.3: outer(Y = {cat("Y"); 2}, X = {cat("X"); 1}) prints XY), and which take an empty argument as
# missing (outer(1, 2, ) multiplies)
_T_F_DISTRIBUTIONS = {"dt", "pt", "qt", "df", "pf", "qf"}
# (array() and matrix() force data first, then their other formals in order, whatever order the call names them:
# x <- 1; array(dim = {x <- 2; 2}, data = x) is 1 1)
# (runif and rnorm force n, then the parameters, in their formals' order whatever the call's: R 4.5.3, #16132)
FORMAL_ORDER = {"warning", "stop", "outer", "%o%", "array", "matrix", "runif", "rnorm", "gl",
                "lengths", "file.path", "make.unique", "intToUtf8", "dbinom", "pbinom", "qbinom", "dnorm",
                "pnorm", "substr"} | _T_F_DISTRIBUTIONS
# (the text functions force their arguments in one order however the call is written, R 4.5.3: x before pattern, but
# for grep: textfns.py)
TEXT_ORDER = {"grep": ("pattern", "x", "ignore.case", "value", "perl", "fixed", "useBytes", "invert"),
              "strsplit": ("x", "split", "fixed", "perl", "useBytes"), "chartr": ("x", "old", "new"),
              "strrep": ("x", "times"), "strtoi": ("x", "base"), "regmatches": ("x", "m", "invert"),
              "regmatches<-": ("x", "m", "invert", "value"), "regexec": ("text", "perl", "pattern", "ignore.case", "fixed", "useBytes")}
for _name in ("grepl", "sub", "gsub", "regexpr", "gregexpr"):
    TEXT_ORDER[_name] = ("x", "text", "pattern", "replacement", "ignore.case", "perl", "fixed", "useBytes")
# (the file functions' orders, R 4.5.3, None for `...`; what a value changes in them is conns.next_arguments's)
FILE_ORDER = {"writeLines": ("text", "con", "sep"), "readLines": ("con", "n", "ok", "warn", "encoding"),
              "cat": ("file", None, "sep", "append"), "file": ("description", "open", "encoding"),
              "unlink": ("x", "recursive"), "textConnection": ("object", "open"),
              "scan": ("na.strings", "n", "file", "text", "fileEncoding", "what", "nmax", "sep", "skip", "nlines", "quiet",
                       "encoding")}
# (help, ?, example, demo, help.start, help.search: soft refusals, helpstub.py; each reads its arguments unevaluated and
# takes an empty one, help(, package = "stats") or help(mean, ), as R 4.5.3 does, and the session goes on. `??` is
# not one: R has no function of that name, ??x is ? of ?x)
HELP_FORMS = {"help", "?", "example", "demo", "help.start", "help.search"}
# (array(, 2) is array(NA, 2), setNames(, x) is setNames(x, x), and subset(d, , b) leaves the condition out: R 4.5.3)
EMPTY_ARGS = {"[", "[[", "outer", "%o%", "list", "library", "require", "array", "setNames", "subset", "expression",
              "alist", "write.table", "write.csv", "write.csv2", "sample",
              "sample.int"} | _T_F_DISTRIBUTIONS | HELP_FORMS
# builtins (closures in R) whose `...` R forces only when the body passes them on: they reach the builtin
# unevaluated, as LazyArg, and it evaluates each when R would (outer(1, 1, "nosuch", bad = unknownExtra) is the
# lookup's error)
# (sample and sample.int force their arguments in R's order, which depends on the population: rng.py; pretty and
# .pretty force x first, and with no finite value nothing else: .pretty(NA, n = stop("x")) is NULL, pretty.py)
# builtins (closures in R) that call a function on each part of a value: an empty argument for a formal is one left out, one
# for `...` reaches the function (apply/test_43.R empty-*)
APPLY_FAMILY = frozenset(("lapply", "sapply", "vapply", "eapply", "apply", "Reduce", "Filter", "do.call"))
CALLBACK_DOTS = {"apply", "lapply", "sapply", "vapply", "eapply", "assign", "get", "get0", "exists", "ls", "sample", "sample.int",
                 "pretty", ".pretty",
                 # (grouping, group.py)
                 "split", "unsplit", "tapply", "by", "ave", "rowsum", "interaction", "relevel", "addNA"}
# (cor, cov, var and sd: each value is checked before the next argument is evaluated, and var reads na.rm only without
# use; R 4.5.3, rill-tests/stats/test_23.R; stats.next_arguments)
SPREAD_ORDER = {"cor": ("use", "method", "y", "x"), "cov": ("use", "method", "y", "x"), "var": ("na.rm", "use", "x", "y"),
                "sd": ("na.rm", "x")}
LAZY_DOTS = {"outer", "rm", "stack", "with", "within", "transform", "subset", "det", "as.table", "aggregate", "plot", "boxplot",
             "seq", "merge", "weighted.mean"} | CALLBACK_DOTS
# builtins (closures in R) with formals R forces only where the body reads them, or never: those reach the builtin
# unevaluated too (eigen(Inf, symmetric = absent) is the matrix's error; eigen's EISPACK is never read)
# (as.difftime of numbers never reads format and tz, and units only once tim is known to be numbers, R 4.5.3)
LAZY_FORMALS = {"eigen": {"symmetric", "only.values", "EISPACK"}, "as.difftime": {"format", "units", "tz"},
                "xtabs": {"subset", "na.action"}, "ftable": {"subset"},
                # (x, w, na.rm, however the call is written: stats/test_41 weighted-argument-order)
                "weighted.mean": {"w", "na.rm"},
                # (read in an order of its own, or never: df/test_89.R merge-reads-*)
                "merge": {"y", "by", "by.x", "by.y", "all", "all.x", "all.y", "sort", "suffixes", "no.dups", "incomparables"},
                # (what is only drawn is never read with plot = FALSE, R 4.5.3: plots.py, graphics.py;
                # graphics/test_15 unused-barplot, unused-hist, unused-boxplot)
                "barplot": {"width", "space", "names.arg", "beside", "horiz", "density", "angle", "col", "border", "main",
                            "sub", "xlab", "ylab", "xlim", "ylim", "xpd", "axes", "axisnames", "cex.axis", "cex.names",
                            "plot", "axis.lty", "add", "ann", "args.legend"},
                "hist": {"breaks", "freq", "probability", "include.lowest", "right", "col", "border", "main", "xlim",
                         "ylim", "xlab", "ylab", "plot"},
                "boxplot": {"range", "width", "varwidth", "notch", "outline", "names", "plot", "border", "col", "log",
                            "pars", "ann", "horizontal", "add", "at", "data"}}
# builtins (closures in R) that get every argument as a promise and force it when R would: match.fun looks the
# callback up before the other arguments are forced (R 4.5.3: f <- 1; Map(f, { f <- sum; 2 }) is "object 'f' of
# mode 'function' was not found", and Map(3, stop("x")) is the non-function error, not x)
# (the set functions and noquote read their second argument after the first, or never: onneed.py)
PROMISED_ARGS = {"mapply", "Map", "Filter", "Reduce", "do.call", "combn", "row", "col", "upper.tri", "lower.tri",
                 "modifyList", "make.names", "inverse.rle", "union", "setdiff", "intersect", "is.element", "noquote",
                 "casefold", "strtrim", "arrayInd", "kronecker", "%x%", "embed", "max.col", "rapply", "system.time",
                 "write.table", "write.csv", "write.csv2"}
# builtins that read every argument unevaluated, as LazyArg, under the formal it matched (library(pkg) names its
# package by its symbol; packages.py)
UNEVALUATED = {"attach", "detach", "library", "require", "suppressPackageStartupMessages", "suppressWarnings", "warnings",
               "curve", "data", "local", "eval", "evalq", "eval.parent", "delayedAssign", "Tailcall", "Exec", "identity",
               "callCC", "substitute", "bquote", "expression", "alist",
               # (colSums and the rest force x, then dims, then na.rm, as R's closures do: rowcol.py)
               "colSums", "colMeans", "rowSums", "rowMeans", "stopifnot", "message", "try", "tryCatch", "identical",
               "capture.output", "withCallingHandlers", "withRestarts", "invokeRestart",
               # (conditions.py: message first, whatever the call's order)
               "simpleCondition", "simpleError", "simpleWarning", "simpleMessage", "errorCondition", "warningCondition",
               "conditionMessage", "conditionCall", "signalCondition"} | HELP_FORMS
# (builtins that take an empty argument for their `...` themselves: tryCatch(1, ), dplyr's verbs, subset(d, , b), and those
# that pass it on to a function: apply/test_44.R own-function-empty-passed-on)
READ_EMPTY = UNEVALUATED | {"outer", "subset", "Map", "mapply", "tapply", "by", "aggregate", "ave", "sweep", "combn"}
# (the same for the plots that leave some arguments unread, plots.py: legend(plot = FALSE) never reads bg)
# (the drawing functions with a method for formulas, ?plot.formula, that Rill hasn't: refused as soon as the formula is
# seen, before an argument that would be looked up in its data)
FORMULA_DRAWN = {"points", "lines", "text"}
DRAW_ARGS = {"legend", "matplot", "matlines", "matpoints", "ppoints", "qqnorm", "qqplot"}
UNFORCED = object()
DOTS_SYM = sym("...")
EMPTY_DOT = object()
# (the calls whose empty argument, a `...`'s too, is a subscript that takes everything)
SUBSCRIPTS = ("[", "[[")
_FORCES_SUBSCRIPT = frozenset(("Date", "factor", "difftime"))
# (a context that is a call inside R's own code: the message is given without a call)
INSIDE_R = object()


class _Frame:
    """A closure invocation. The lexical parent can outlive its invocation.  unformal: the formals rm() took out,
    which, bound again, are new bindings in R's order of the frame's names (envs.order).  left: a tail call has
    taken the invocation's place (sysframes.invocation), so an error in a promise of it names no call of its own."""
    __slots__ = ("parent", "bindings", "missing", "dots", "exits", "closure", "call", "via_recall", "unformal", "left",
                 "actuals", "plan", "s3")

    def __init__(self, closure, call, via_recall):
        self.parent = closure.enclosing
        self.bindings = {}
        self.missing = set()
        self.dots = None
        self.exits = []
        self.closure = closure
        self.call = call
        self.via_recall = via_recall
        self.unformal = None
        # (its arguments as given and the formal each went to, and the _Method it was entered by: s3.py)
        self.actuals, self.plan, self.s3 = (), (), None
        self.left = False


class EnvFrame:
    """An environment new.env(), local(), list2env() or as.environment() made (envs.py), in _Frame's shape: its
    bindings and parent (a frame, None for the global environment, or a SpecialFrame).  hashed is new.env(hash =)'s
    answer: it decides only the order of its names (envs.order)."""
    __slots__ = ("parent", "bindings", "missing", "dots", "exits", "closure", "call", "via_recall", "hashed")
    left = False
    # (whether it is an environment of a dplyr verb's columns: missing())
    masked = False
    # (home()'s answer past an attached object's environment, envs._PastFrame)
    past = None

    def __init__(self, parent, hashed):
        self.parent = parent
        self.bindings = {}
        self.missing = set()
        self.dots = None
        self.exits = []
        self.closure = None
        self.call = None
        self.via_recall = False
        self.hashed = hashed


# (the search for a function, resumed past the global environment: packages and base are left)
_PAST_GLOBAL = object()


# (a forced promise's environment, let go)
_RELEASED = object()


class _Promise:
    """An expression in its original environment, forced at most once successfully.  Once it is, env is released
    where only missing() could still ask for it, whose answer absent keeps (Session._release)."""
    __slots__ = ("expr", "env", "value", "forcing", "interrupted", "absent")
    # (_ScopedPromise's: the data it sees)
    data = None

    def __init__(self, expr, env):
        self.expr = expr
        self.env = env
        self.value = UNFORCED
        self.forcing = self.interrupted = False


class _ScopedPromise(_Promise):
    """An argument written inside with()'s data, of a function that is called there: it sees data (Session.scopes and
    Session.data_columns) wherever it is forced, the function's body doesn't."""
    __slots__ = ("data",)

    def __init__(self, expr, env, data):
        _Promise.__init__(self, expr, env)
        self.data = data


def _own_entry(scopes):
    """The innermost entry of scopes (Session.scopes) with an environment of its own, or None."""
    for entry in reversed(scopes):
        if type(entry[0]) is not NullScope:
            return entry
    return None


class NullScope(dict):
    """with(NULL, ...)'s scope: no variables, and R evaluates in the enclosing (global) environment itself, so a
    formula made there keeps the global environment (R 4.5.3: with(NULL, y ~ x) prints y ~ x), and
    what is assigned there is assigned in it (Session._own_scopes()).  It stays empty."""


class MaskScope(dict):
    """A dplyr verb's scope: its columns, and above them what its expression has assigned (made), which alone is the
    environment's own (dplyr 1.2.1: mutate(d, z = missing(x)) is an error for a column x, FALSE after x <- 1)."""
    __slots__ = ("columns", "made")

    def __init__(self, columns):
        dict.__init__(self, columns)
        self.columns = columns
        self.made = {".data"} if ".env" in columns and not isinstance(columns[".env"], _Promise) else {".data", ".env"}

    def __setitem__(self, name, value):
        self.made.add(name)
        dict.__setitem__(self, name, value)


def ended(entry, columns=False):
    """entry (of Session.scopes) is left by its evaluation: a promise that kept it is forced under whatever runs then.
    columns: a dplyr verb's, which R's own changes from one evaluation to the next."""
    entry[1] = -1 if columns else 0


def still_there(data):
    """Refuse data (Session._data()) with the columns of a dplyr verb's evaluation that has ended: the variables would
    be those of the group being computed now, or R's error that the mask is obsolete (dplyr 1.2.1)."""
    for entry in data[0]:
        if entry[1] < 0:
            raise NotSupported("an argument written in a dplyr verb and evaluated after its expression")


class _DataPromise(_ScopedPromise):
    """An argument of a builtin called inside with()'s data, which the builtin forces there, or passes on: any other
    promise is forced without the data's names (R 4.5.3: k <- 1; delayedAssign("z", k + 1); with(list(k = 5), z) is 2)."""
    __slots__ = ()


class _Entry:
    """A function to enter with its arguments given, in place of an expression: a method (methcall._Method)."""
    __slots__ = ()


# (s3.SHOWN, which isn't loaded at the start)
_SHOWN = frozenset(("print", "format", "summary"))


class _DefaultCall(ShownCall):
    """A call of a builtin as a generic's default method: it doesn't look for a method of the user's again."""
    __slots__ = ()


class _Exits(collections.deque):
    """The exit expressions still to run of a function that is ending, its frame's own list while one runs: what that
    one registers goes to a copy (callfns.on_exit)."""


class _ReturnJump(Exception):
    # the data (an entry of Session.scopes) in whose environment the return() is written, whose with() alone it ends
    written = None

    def __init__(self, frame, value, visible):
        self.frame = frame
        self.value = value
        self.visible = visible


class _Literal:
    """A value in an evaluator-generated call, including values that are also syntax.  written: the expression R's
    own code has in its place, where that is known (argument_expr)."""
    __slots__ = ("value", "written")

    def __init__(self, value, written=None):
        self.value = value
        self.written = written


def argument_expr(e):
    """The expression a builtin's argument e was written as, which R labels it by, or None where Rill doesn't know it:
    a forwarded `...`'s own (f <- function(...) cbind(...); f(a, 2) has a column "a"), and for a value a builtin
    passed, what R's code has there (Reduce(rbind, list(1:2, 3:4)) calls f(init, x[[i]]): the rows are "init" and "",
    R 4.5.3)."""
    while isinstance(e, _Promise):
        e = e.expr
    return e.written if isinstance(e, _Literal) else e


class ValuesCall(Lang):
    """A call a builtin makes whose values R shows as they are: do.call()'s (R 4.5.3: f <- function(x)
    match.call(); do.call(f, list(1)) is (function(x) match.call())(x = 1)); other builtins' calls show R's own
    code's expressions (lapply's FUN(x = X[[i]])), which Rill doesn't make."""
    __slots__ = ()


class PlainCall(Lang):
    """The call of an error or warning that R names by a call its own code makes, which Rill doesn't show: the
    message comes without a call ("Error: ..."), rather than under an enclosing function's."""
    __slots__ = ()


PLAIN = PlainCall(Sym("<internal>"), [])


def plain_call(name):
    """The same for a function or an operator that is still read by name: on a "Calls:" line, or by arith(), logic()
    and compare()."""
    return PlainCall(Sym(name), [])


def is_plain(call):
    """Whether an error's or a warning's call is one Rill doesn't show."""
    return isinstance(call, PlainCall) or isinstance(getattr(call, "shown", None), PlainCall)


# (the first argument of the calls an apply function or aggregate() makes: FUN(X[[i]], ...))
X_I = Lang(sym("[["), [(None, sym("X")), (None, sym("i"))])


def user_call(call):
    """The call an error's or a warning's header names in place of one R's own code makes (a method's, a group's):
    the program's own call of the function as written, or none where another function made it, of X[[i]] (sapply's) or
    of values (do.call's, Map's)."""
    shown = getattr(call, "shown", None) or call
    return PLAIN if any(a is X_I or isinstance(a, _Literal) for _, a in shown.args) else call


def method_call(call, method):
    """The method's call R names, with the arguments as the call was written (R 4.5.3: f <- function(...) mean(...);
    f("a") warns in mean.default(...), lapply(list("a"), mean) in mean.default(X[[i]], ...)); none for a call Rill
    doesn't show."""
    return PLAIN if is_plain(call) else Lang(sym(method), written_args(call))


class QuotedCode(_Promise):
    """Quoted code R evaluates in a frame of its own closure's when the function uses it (an element of mapply's
    MoreArgs): its expression is there for substitute() and missing(); using its value is refused."""
    __slots__ = ("what",)

    def __init__(self, expr, what):
        self.what = what
        _Promise.__init__(self, expr, None)

    @property
    def forcing(self):
        raise NotSupported(self.what)

    @forcing.setter
    def forcing(self, value):
        pass


class _InEnvironment:
    """expr evaluated in frame.  returns: whether a return() from frame ends it, or callCC()'s ExitFunction, whose
    call does.  context: eval()'s (evalenv.EvalContext)."""
    __slots__ = ("expr", "frame", "returns", "context")

    def __init__(self, expr, frame, returns=False, context=None):
        self.expr = expr
        self.frame = frame
        self.returns = returns
        self.context = context


class Catching:
    """expr evaluated where an Exit with this token, or an RError whose target has it, ends: its value is then the
    Exit's, or a Caught.  call: the one a warning() directly in expr names, None for the frame around it."""
    __slots__ = ("expr", "token", "call")

    def __init__(self, expr, token, call=None):
        self.expr = expr
        self.token = token
        self.call = call


class Caught:
    """A condition a handler takes, as the value of the Catching expression that established it: the handler
    (conditions.Handler), the condition, and an error's RError."""
    __slots__ = ("handler", "condition", "error")

    def __init__(self, handler, condition, error=None):
        self.handler = handler
        self.condition = condition
        self.error = error


# (a jump leaving a builtin's own evaluation of an argument: _transfer unwinds this level, then raises it for the one
# below)
_ONWARD = object()
_LANGUAGE = (Lang, Sym, RExpr, RPairlist)
# (builtins with a use of their own for an empty argument, m[1, ], or for a formula: language.py isn't loaded for them)
_TAKES_EMPTY = frozenset(("[", "[[", "[<-", "[[<-", "<-", "=", "<<-", "setNames"))
_TAKES_CALLS = frozenset(("terms", "all.vars", "all.names", "aggregate", "boxplot", "lm", "plot", "t.test", "xtabs"))


class Exit(Exception):
    """A jump to the Catching expression with this token, whose value is then value: a condition's to its handler,
    or a restart's."""

    def __init__(self, token, value):
        self.token = token
        self.value = value


class Running:
    """A Callback run as an expression."""
    __slots__ = ("callback",)

    def __init__(self, callback):
        self.callback = callback


class Finally:
    """body evaluated, then final, however body ends (tryCatch(finally =)); body's value."""
    __slots__ = ("body", "final")

    def __init__(self, body, final):
        self.body = body
        self.final = final


class Callback:
    """A builtin's suspended work, yielding calls to the evaluator's trampoline.  frame_call: for a builtin that is a
    closure in R (library, require), the call of the innermost frame what its yields evaluate run under: a stop() or
    a call-less warning in them names it; frame_names, its frames on an error's "Calls:" line (frame_call's own
    function's name by default, an empty tuple for hidden frames).  depth: the number of R's frames what it yields
    runs under, where frame_names doesn't tell (sysframes.py).  jump_call: the builtin's call where it isn't
    frame_call, which a break or next in what its yields evaluate crosses.  inline: whether what it evaluates is
    compiled with the code around it (local() without envir, jumps._compiled)."""
    __slots__ = ("steps", "preserve_visibility", "frame_call", "frame_names", "depth", "jump_call", "inline")

    def __init__(self, steps, preserve_visibility=False, frame_call=None, frame_names=None, depth=None, jump_call=None,
                 inline=False):
        self.steps = steps
        self.preserve_visibility = preserve_visibility
        self.frame_call = frame_call
        self.frame_names = frame_names
        self.depth = depth
        self.jump_call = jump_call
        self.inline = inline

    @staticmethod
    def call(target, args, shown=None, values=False, written=()):
        """target applied to args; shown, the call R's own code makes instead, which names it (ShownCall); values,
        a call R shows with its values (ValuesCall, do.call's); written, the expressions that code has for the first
        of args (argument_expr), else shown's."""
        if not written and shown is not None:
            written = [None if e is DOTS_SYM else e for _, e in shown.args]
        args = [(tag, value if isinstance(value, (_Promise, _Literal)) or value is MISSING else
                 _Literal(value, written[i] if i < len(written) else None)) for i, (tag, value) in enumerate(args)]
        if values:
            return ValuesCall(target, args)
        return Lang(target, args) if shown is None else ShownCall(target, args, shown)

    @staticmethod
    def in_environment(expr, env, returns=False, context=None):
        """expr evaluated in env.  With returns, a return() evaluated in env itself ends it with its value, as R's
        eval() and local() catch one (R 4.5.3: local({return(2); 3}) is 2).  context: the EvalContext of eval(), which
        evaluates an expression vector's elements in turn."""
        f = env.frame
        while f is not None:
            if isinstance(f, SpecialFrame):
                # (Rill's lookup ends at the global environment and what is attached to it)
                raise NotSupported("evaluating in an environment whose parents end at base or the empty environment")
            f = f.parent
        return _InEnvironment(expr, env.frame, returns, context)


def settled(v):
    """A builtin's result where the caller has no trampoline: a Callback whose arguments are values already (pretty()'s
    in outer() and aggregate()) run to its end; one that calls a function is refused by the caller, which gets it
    back."""
    if isinstance(v, Callback):
        try:
            next(v.steps)
        except StopIteration as end:
            return end.value
        finally:
            v.steps.close()
    return v


class Forcing:
    """A builtin's call while the builtin forces one of its own unevaluated formals (LAZY_FORMALS): inside with(), a
    frame among the calls whose arguments are being evaluated (withdata.py), at its place in their order."""
    __slots__ = ("call",)

    def __init__(self, call):
        self.call = call


def pending_calls(konts):
    """The calls of konts whose arguments are being evaluated, outermost first, a Forcing for a builtin's own."""
    return [k[1] if k[0] == "args" else Forcing(k[1].frame_call) for k in konts if k[0] == "args" or _is_forcing(k)]


def _is_forcing(k):
    return (k[0] == "callback" and k[1].frame_call is not None
            and getattr(k[1].frame_call.fn, "name", None) in LAZY_FORMALS)


class LazyArg:
    """An argument passed to a builtin unevaluated (LAZY_DOTS): its expression, evaluated by the builtin."""
    __slots__ = ("expr",)

    def __init__(self, expr):
        self.expr = expr


def force_arg(sess, arg):
    return sess.evaluate(arg.expr) if isinstance(arg, LazyArg) else arg


class RError(Exception):
    """An R error: its message and the call R names in "Error in <call> :", or None."""

    def __init__(self, message, call=None):
        Exception.__init__(self, message)
        self.message = message
        self.call = call
        # (the R functions on the stack when it was raised, outermost first: R's "Calls:" line)
        self.frames = None
        # (True: shown with no call inside a function too, where R names a call in its own code: dates.py)
        self.bare = False
        self.contextualized = self.outside = False
        # (options(scipen) when the evaluator first saw it: R writes "Error in <call> :" before on.exit runs)
        self.scipen = None
        # (stop(call. = FALSE): no call, and none to be filled in from the function running)
        self.callless = False

        # (Rill's own lack of something R has, which no handler catches: _lacking)
        self.lacking = False
        # (it names no call, stop(call. = FALSE)'s, rather than one the evaluator finds)
        self.no_call = False
        # (its condition's classes, where its message alone doesn't tell them: stop()'s is a simpleError whatever it says)
        self.kind = None
        # (conditions.py: the call is the one a builtin was called by; the condition; the handler that takes it; its
        # handlers have been looked for; its text has been written)
        self.own = False
        self.condition = self.target = None
        self.signaled = self.reported = False
        # (the frames of R's between the program's and a calling handler of it, where known)
        self.depth = None


def plain_error(message):
    """An error printed as "Error: <message>": where R's header names a call inside R's own code, which Rill doesn't
    reproduce."""
    err = RError(message)
    err.callless = True
    return err


class NotSupported(Exception):
    """Something Rill doesn't evaluate yet; its message is Rill's, not R's."""

    def __init__(self, what):
        Exception.__init__(self, what)
        self.what = what


# (_loop_jump's state at the start: closure, sequence, opaque, uncalled, crossed)
NO_JUMP = (None, False, False, False, False)


class _LoopJump(Exception):
    """A break or next crossing a builtin's nested evaluation of a lazy argument."""

    def __init__(self, call, scope, state=None):
        self.call = call
        self.scope = scope
        self.state = state


# (the datasets package's names, also on R 4.5.3's search path and locked, recorded from R as a black box:
# ls("package:datasets"); r_names.NAMES has the other attached packages')
FRAME_DATASETS = frozenset("mtcars iris cars women faithful ToothGrowth PlantGrowth airquality".split())
DATASETS = FRAME_DATASETS | frozenset("""AirPassengers BJsales BJsales.lead BOD CO2 ChickWeight DNase EuStockMarkets Formaldehyde
HairEyeColor Harman23.cor Harman74.cor Indometh InsectSprays JohnsonJohnson LakeHuron LifeCycleSavings Loblolly Nile
Orange OrchardSprays Puromycin Seatbelts Theoph Titanic UCBAdmissions UKDriverDeaths UKgas
USAccDeaths USArrests USJudgeRatings USPersonalExpenditure UScitiesD VADeaths WWWusage WorldPhones ability.cov airmiles
anscombe attenu attitude austres beaver1 beaver2 chickwts co2 crimtab discoveries esoph euro euro.cross
eurodist fdeaths freeny freeny.x freeny.y gait infert iris3 islands ldeaths lh longley lynx mdeaths
morley nhtemp nottem npk occupationalStatus penguins penguins_raw precip presidents pressure quakes randu rivers
rock sleep stack.loss stack.x stackloss state.abb state.area state.center state.division state.name state.region
state.x77 sunspot.m2014 sunspot.month sunspot.year sunspots swiss treering trees uspop volcano warpbreaks""".split())


class Session:
    """One Rill session: its global variables, options and pending warnings."""
    data_left = False       # (whether a function has been called among data: s3._target_among)
    eval_used = False       # (whether an eval() has run: _in_eval)
    digits_set = False      # (whether digits or scipen has been other than 7 and 0 anywhere: language.as_name)

    def __init__(self, write_out, write_err):
        from . import args, base
        self.globals = {}
        self.builtins = base.BUILTINS
        self.values = base.VALUES
        self.preflight = base.PREFLIGHT
        self.formals = base.FORMALS
        self.closure_formals = args.Closure
        # (packages.py: the packages library() attached, newest first; the loaded ones' exports; their S3 methods)
        self.attached = []
        self.namespaces = {}
        self.s3_methods = {}
        self.suppress_startup = 0       # (suppressPackageStartupMessages() running: packages.py)
        self.options = {"expressions": 5000, "digits": 7, "scipen": 0, "width": 80, "max.print": 99999, "OutDec": ".",
                        "show.signif.stars": True, "show.coef.Pvalues": True, "useFancyQuotes": True}
        # (the digits and scipen that may be the last value printed's, as pairs: summary._num_str)
        self.printed_options = {(7, 0)}
        # (the condition handlers established, innermost first, as (conditions.Handler, the rest) or None, and the
        # restarts likewise; the last error's text, geterrmessage())
        self.handlers = self.restarts = None
        self.error_message = ""
        # (the call whose builtin is running)
        self.applying = None
        # (the top level's: writes an error nothing catches, before the exit expressions it runs)
        self.report = None
        self.last_warnings = []
        self.warnings = []      # (call or None, message), printed after the statement
        self.on_warning = None  # called for each warning first (envs.py _force_quiet)
        self.write_out = write_out
        self.write_err = write_err
        # (its own two, which top_level() gives back where Stop left another's, capture.output()'s)
        self.writers = write_out, write_err
        self.visible = True
        # (the error a builtin's steps are being closed for, when no handler of this evaluate() takes it: timing.py)
        self.uncaught = None
        self.depth = 0
        self.data_columns = None
        self._eval_level = 0
        self.frame = None
        # (with()'s data environments, innermost last: each a dict of the data's variables and the depth of
        # `stacks` where it began; withdata.py)
        self.scopes = []
        # (each running evaluate()'s continuation stack, outermost first: the calls whose arguments are being
        # evaluated, which with() reads for R's frames)
        self.stacks = []
        self.tail_calls = 0
        # (for a builtin's own evaluation of an argument, the depth of its stack in stacks and the frames of R's the
        # argument runs under there, where the builtin tells: errors.call_context; and none for a handler of a
        # builtin's own warning)
        self.nested = {}
        # (the evaluator depth, len(stacks), at which each closure-in-R builtin's body began, innermost last)
        self._bodies = []
        # (the SYNTAX_CALLS names ever bound outside base, in any frame, with() environment or the global one)
        self.shadowed = set()
        # (this run's mark on the promises it is forcing: one of a run that Stop ended isn't under evaluation)
        self.run = object()

    def top_level(self):
        """The state between two statements, whatever an evaluation Stop ended has left of its own.  Returns the state
        there was, for put_back().  (No loop in either: the compiled engine looks for a Stop in each turn of one, so one
        that comes in the clean-up can't end them half-way.)"""
        was = (self.stacks, self.frame, self.depth, self._eval_level, self.scopes, self.data_columns, self.handlers,
               self.restarts, self.applying, self.nested, self._bodies, self.suppress_startup, self.warnings, self.run,
               self.write_out, self.write_err)
        self.put_back(([], None, 0, 0, [], None, None, None, None, {}, [], 0, [], object(), *self.writers))
        return was

    def put_back(self, state):
        self.stacks, self.frame, self.depth, self._eval_level, self.scopes, self.data_columns, self.handlers, \
            self.restarts, self.applying, self.nested, self._bodies, self.suppress_startup, self.warnings, \
            self.run, self.write_out, self.write_err = state

    def note_bindings(self, names):
        """Record that names were bound outside base (SYNTAX_CALLS)."""
        if not SYNTAX_CALLS.isdisjoint(names):
            self.shadowed.update(SYNTAX_CALLS.intersection(names))

    def warn(self, message, call=None, *, caller=None):
        """caller is warning()'s call. flag, or None for a builtin's own diagnostic."""
        if self.on_warning is not None:
            self.on_warning()
        if self.handlers is not None and self.handlers[0].suppresses():
            return
        from .errors import warn
        warn(self, message, call, caller)

    def queue_warning(self, message, call):
        """A warning no handler muffled, reported after the statement."""
        self.warnings.append((call, message))

    def write_message(self, text):
        """The text of a message() R's own code makes, which a handler for messages would see: refused there."""
        if self.handlers is not None:
            from .conditions import refuse_message
            refuse_message(self)
        self.write_err(text)

    def _bind_scoped(self, name, val, superassign=False):
        """Assign name: in the innermost with() environment if there is one, else the global environment.  <<-
        searches from the parent of the current one (with()'s enclosing data, then the global environment), and
        past those the search path (_past_global)."""
        if name in SYNTAX_CALLS:
            self.shadowed.add(name)
        own = self._own_scopes()
        if not superassign:
            (own[-1] if own else self.globals)[name] = val
            return
        for i in range(len(own) - 1, -1, -1):
            scope = own[i]
            if type(scope) is MaskScope and name in scope.columns and (i == len(own) - 1 or name not in scope.made):
                # (dplyr 1.2.1: mutate(d, v = { v <<- 1; v }) is an error, "unused argument")
                raise NotSupported("<<- to a column of a dplyr verb's data")
            if i < len(own) - 1 and name in scope:
                scope[name] = val
                return
        if self.frame is not None:
            # (a dplyr verb's in a function: h <- function(k) { mutate(d, z = { k <<- 8; 1 }); k }; h(3) is 8)
            home = self.home(name, self.frame)
            if home is not None:
                home.missing.discard(name)
        else:
            home = None if own and name in self.globals else self._past_global(name)
        (self.globals if home is None else home.bindings)[name] = val

    def _own_scopes(self):
        """The data around that is an environment of its own, not with(NULL, ...)'s."""
        return [scope for scope, _ in self.scopes if type(scope) is not NullScope]

    def _past_global(self, name, start=0):
        """The frame x <<- v binds x in past the global environment (searchpath.past_global)."""
        from .searchpath import past_global
        return past_global(self, name, start)

    def home(self, name, frame):
        """The frame <<- and assign(inherits = TRUE) bind name in, from frame up: the first that has it, else the
        global environment (None)."""
        while frame is not None and not isinstance(frame, SpecialFrame):
            if isinstance(frame, EnvFrame) and frame.past is not None:
                return frame.past(name)
            if name in frame.bindings:
                return frame
            frame = frame.parent
        return frame if frame is not None or name in self.globals else self._past_global(name)

    # ---------------------------------------------------------------- lookup

    def _bindings(self, frame):
        return self.globals if frame is None else frame.bindings

    def _assignment_frame(self, name, superassign):
        if not superassign:
            return self.frame
        return self._past_global(name) if self.frame is None else self.home(name, self.frame.parent)

    def _store(self, name, value, superassign=False):
        if self.scopes:
            self._bind_scoped(name, value, superassign)
            return
        self._bind(self._assignment_frame(name, superassign), name, value)

    def _bind(self, frame, name, value):
        if name in SYNTAX_CALLS:
            self.shadowed.add(name)
        if self.scopes:
            # (x[i] <- v among data, whose variable it becomes: in a dplyr verb called in a function too)
            self._bind_scoped(name, value)
            return
        self._bindings(frame)[name] = value
        if frame is not None:
            frame.missing.discard(name)

    def _binding(self, name, frame):
        while frame is not None and name not in frame.bindings:
            frame = frame.parent
        return self._bindings(frame).get(name), frame

    def _lookup(self, name):
        """A variable's binding, which may still need to be forced."""
        index = _dot_index(name)
        if index is not None:
            return self._dot(name, index, self.frame)
        if name == "...":
            raise RError("'...' used in an incorrect context")
        for scope, _ in reversed(self.scopes):
            if name in scope:
                return scope[name]
        if self.data_columns is not None and name in self.data_columns:
            return self.data_columns[name]
        v, _ = self._binding(name, self.frame)
        if v is not None:
            return v
        if name in self.values:
            return self.values[name]
        if name in self.builtins or name == "ifelse":
            return RBuiltin(name)
        if name in DATASETS:
            # #2516 registers data.frame when its representation is available.
            if "data.frame" in self.builtins:
                from . import datasets
                v = datasets.value(name)
                if v is not None:
                    return v
            raise NotSupported("dataset '%s'" % name)
        if name in (".Generic", ".Class"):
            from .s3 import method_variable
            v = method_variable(self.frame, name)
            if v is not None:
                return v
        if name in (".Group", ".Method"):
            from .s3 import method_variable
            if method_variable(self.frame, ".Generic") is not None:
                raise NotSupported("%s in a method" % name)
        from .errors import _lacking
        raise _lacking("object '%s' not found" % name, name)

    def lookup(self, name):
        """A value for builtin operations that evaluate outside the continuation loop."""
        value = self._lookup(name)
        if value is MISSING:
            raise _missing_error(name)
        return self.evaluate(value) if isinstance(value, _Promise) else value

    def function(self, name, call):
        f = self.builtins.get(name)
        if f is None:
            if name == ExitFunction.NAME:
                raise NotSupported("%s called by this builtin" % name)
            from .errors import _lacking
            raise _lacking('could not find function "%s"' % name, name, call)
        return f

    # ---------------------------------------------------------------- evaluation

    def evaluate(self, expr):
        """expr's value; self.visible says whether the top level prints it."""
        # (each local variable here is host stack in every nested evaluation: the compiled engine charges for it)
        if len(self.stacks) > 32:
            from .jumps import Nested, headroom
            headroom()
            konts = Nested(self)
        else:
            konts = []
        mode, val, k = "eval", None, None
        depth0 = self.depth
        frame0 = self.frame
        self.stacks.append(konts)
        self._eval_level = len(self.stacks)
        try:
            while True:
                self.depth = depth0 + len(konts)
                try:
                    if mode == "eval":
                        e = expr
                        if isinstance(e, Lang):
                            mode, expr, val = self._enter(e, konts, False)
                        elif isinstance(e, Sym):
                            val = self._lookup(e.name)
                            if val is MISSING:
                                raise _missing_error(e.name)
                            if isinstance(val, _Promise):
                                expr = val
                            else:
                                self.visible, mode = True, "return"
                        elif isinstance(e, (RVector, RList, RClosure, RBuiltin, REnv)) or e is NULL:
                            val, self.visible, mode = e, True, "return"
                        elif isinstance(e, _Promise):
                            if e.value is not UNFORCED:
                                val, self.visible, mode = e.value, True, "return"
                            else:
                                if self.depth >= self.options["expressions"]:
                                    raise RError(NESTED_TOO_DEEPLY)
                                if e.forcing is self.run:
                                    raise RError("promise already under evaluation: recursive default argument reference or earlier problems?")
                                if e.interrupted or e.forcing:
                                    self.warn("restarting interrupted promise evaluation")
                                e.forcing = self.run
                                if (e.data is not None or self.scopes or self.data_columns is not None) and not (
                                        type(e) is _DataPromise and self._sees(e.data)):
                                    self._leave_data(konts, e.data)
                                konts.append(("promise", e, self.frame))
                                self.depth += 1
                                self.frame, expr = e.env, e.expr
                        elif isinstance(e, _Literal):
                            val, self.visible, mode = e.value, True, "return"
                        elif isinstance(e, Catching):
                            konts.append(("catching", e.token, e.call))
                            self.depth += 1
                            expr = e.expr
                        elif isinstance(e, Running):
                            mode, expr, val = self._resume(e.callback, None, konts)
                        elif isinstance(e, Finally):
                            konts.append(("finally", e.final))
                            self.depth += 1
                            expr = e.body
                        elif isinstance(e, _InEnvironment):
                            konts.append(("environment", self.frame, self.scopes, self.data_columns,
                                          e.returns if isinstance(e.returns, ExitFunction) else
                                          e.frame if e.returns else UNFORCED, e.context))
                            self.scopes, self.data_columns = [], None
                            self.frame, expr = e.frame, e.expr
                            if e.context is not None and isinstance(expr, RExpr):
                                # (as the statements of { }, whatever { is bound to)
                                konts.append(("brace", Lang(sym("{"), [(None, x) for x in expr.data]), 1))
                                expr = expr.data[0]
                        elif isinstance(e, _Entry):
                            mode, expr, val = e.enter(self, konts)
                        elif e is MISSING:
                            # (an empty index, as in x[]: `[` reads it as all of x)
                            val, self.visible, mode = e, True, "return"
                        elif e is EMPTY_DOT:
                            raise RError("argument is missing, with no default")
                        elif isinstance(e, Formals):
                            # (a user's `function` forcing its first argument, _function_call: R's pairlist, NULL
                            # when there are no formals)
                            from .language import pairlist
                            val, self.visible, mode = pairlist(e), True, "return"
                        else:
                            # (Tailcall()'s and Exec()'s call, or nothing Rill evaluates)
                            from .sysframes import invocation
                            mode, expr, val = invocation(self, e, konts)
                        continue
                    if not konts:
                        k = None
                        return val
                    # (not konts.pop(): Stop can come as a call ends, before k is bound)
                    k = konts[-1]
                    del konts[-1]
                    kind = k[0]
                    if kind == "promise":
                        _, promise, self.frame = k
                        promise.value, promise.forcing = val, False
                        self._release(promise)
                    elif kind == "environment":
                        if k[5] is not None and k[5].exits:
                            from .evalenv import next_exit
                            exits, k[5].exits = _Exits(k[5].exits), []
                            mode, expr, val = next_exit(self, k, val, self.visible, exits, None, konts)
                            continue
                        self.frame, self.scopes, self.data_columns = k[1:4]
                    elif kind == "eval_exit":
                        from .evalenv import next_exit
                        mode, expr, val = next_exit(self, *k[1:], konts)
                        continue
                    elif kind == "closure":
                        _, frame, caller = k
                        if not frame.exits:
                            # (as _next_exit ends)
                            self.frame, mode = caller, "return"
                            self.depth -= 1
                            continue
                        exits, frame.exits = _Exits(frame.exits), []
                        mode, expr, val = self._next_exit(frame, caller, val, self.visible, exits, None, konts)
                        continue
                    elif kind == "closure_exit":
                        _, frame, caller, result, visible, exits, transfer = k
                        mode, expr, val = self._next_exit(frame, caller, result, visible, exits, transfer, konts)
                        continue
                    elif kind == "callback":
                        _, callback = k
                        mode, expr, val = self._resume(callback, val, konts)
                        continue
                    elif kind == "call_head":
                        _, e = k
                        mode, expr, val = self._invoke(val, e, konts)
                        continue
                    elif kind == "find_function":
                        _, e, frame, syntax = k
                        mode, expr, val = self._find_function(e, frame, konts, val, syntax)
                        continue
                    elif kind == "return_value":
                        self.depth -= 1
                        frame = self.frame
                        if frame is None or frame.left or self._landing(konts, frame) is None:
                            from .jumps import returned
                            mode, expr, val = returned(self, k[1], val, konts)
                            continue
                        raise _ReturnJump(frame, val, self.visible)
                    elif kind == "catching":
                        self.depth -= 1
                    elif kind == "finally":
                        konts.append(("finally_exit", val, self.visible, None))
                        expr, mode = k[1], "eval"
                        continue
                    elif kind == "finally_exit":
                        _, val, self.visible, transfer = k
                        if transfer is not None:
                            mode, expr, val = self._transfer(*transfer, konts)
                            continue
                    elif kind == "if":
                        _, e = k
                        index = 1 if _condition(val, e) else 2
                        if index >= len(e.args):
                            val, self.visible = NULL, index == 1
                        else:
                            konts.append(("if_branch",))
                            expr, mode = _control_arg(e, index), "eval"
                            continue
                    elif kind == "switch":
                        _, e = k
                        branch = self._switch(e, val)
                        if branch is not MISSING:
                            konts.append(("branch",))
                            expr, mode = branch, "eval"
                            continue
                        val, self.visible = NULL, False
                    elif kind in ("branch", "if_branch", "recall"):
                        pass  # The selected expression determines the result's visibility.
                    elif kind == "for_sequence":
                        _, e = k
                        name = e.args[0][1].name
                        items = _for_items(val, e)
                        self._store(name, NULL)
                        mode, expr, val = self._loop_step(("for_body", e, name, items), konts)
                        if mode == "eval":
                            continue
                    elif kind == "while_condition":
                        _, e = k
                        if _condition(val, e):
                            konts.append(("while_body", e))
                            expr, mode = _control_arg(e, 1), "eval"
                            continue
                        val, self.visible = NULL, False
                    elif kind in ("for_body", "while_body", "repeat_body"):
                        mode, expr, val = self._loop_step(k, konts)
                        if mode == "eval":
                            continue
                    elif kind == "args":
                        _, e, f, done, i, plan, order = k
                        if val is MISSING and e.fn.name in (":", "list"):
                            if e.args[order[i - 1]][1] is not MISSING and not isinstance(e.args[order[i - 1]][1], Sym):
                                raise NotSupported("list() of the empty symbol")
                            raise RError("argument %d is empty" % i, e)
                        done.append((e.args[order[i - 1]][0], val))
                        if i == 1 and type(val) is Lang and val.attrs and getattr(e.fn, "name", None) in FORMULA_DRAWN:
                            raise NotSupported("%s() of a formula" % e.fn.name)
                        if i == 1 and (getattr(val, "attrs", None) and user_marked(val) or
                                       e.fn.name in _SHOWN and self.has_shown(e.fn.name)):
                            # (a user's own method of [, mean, print, ... is called before the other arguments are
                            # evaluated, R 4.5.3: mean(f, stop("e")) with mean.foo <- function(x, ...) 1 is 1)
                            from .s3 import first_method
                            method = first_method(self, e, f, order[0], val)
                            if method is not None:
                                mode, expr, val = "eval", method, None
                                continue
                        if i == 1 and len(e.args) > 2 and e.fn.name == "[" and type(e) is not _DefaultCall and \
                                getattr(val, "attrs", None) and "class" in val.attrs:
                            from .access import drop_twice
                            drop_twice(e, val)
                        if type(order) is _FileOrder:
                            if e.fn.name in ("regmatches", "regmatches<-"):
                                from .textfns import next_arguments
                            elif e.fn.name in SPREAD_ORDER:
                                from .stats import next_arguments
                            else:
                                from .conns import next_arguments
                            order = next_arguments(self, e.fn.name, plan, order, done)
                        if i < len(order):
                            konts.append(("args", e, f, done, i + 1, plan, order))
                            expr, mode = self._arg(e, order[i]), "eval"
                            if type(expr) is Sym and e.fn.name in SUBSCRIPTS and self._no_subscript(expr, done[0][1]):
                                expr = MISSING
                            continue
                        if order != list(range(len(e.args))):
                            done = _in_call_order(e, order, done)
                        try:
                            val = self._apply(f, e, self._call_values(e.fn.name, done, plan))
                        except _LoopJump as jump:
                            closure, sequence, _, uncalled, crossed = jump.state or NO_JUMP
                            state = (closure or e, sequence, True, uncalled, crossed)
                            mode, expr, val = self._loop_jump(jump.call, konts, jump.scope, state)
                            continue
                        if isinstance(val, Callback):
                            mode, expr, val = self._resume(val, None, konts)
                            continue
                    elif kind == "method_or":
                        from .s3 import method_or
                        mode, expr, val = "eval", method_or(self, k, val), None
                        continue
                    elif kind == "dollar":
                        # (x$name: only x is evaluated; the name is the field's, never a variable)
                        _, e, f = k
                        mode, expr, val = self._apply_now(f, e, [(None, val)], konts)
                        continue
                    elif kind == "repl":
                        _, e, st = k
                        step, st = self._replace(e, st, val, konts)
                        if step is not None:
                            expr, mode = step, "eval"
                            continue
                        val = st["value"]
                        self.visible = False
                    elif kind == "assign":
                        _, e, name, superassign = k
                        self._store(name, val, superassign)
                        self.visible = False
                    elif kind == "paren":
                        self.visible = True
                    elif kind == "brace":
                        _, e, i = k
                        if i < len(e.args):
                            konts.append(("brace", e, i + 1))
                            expr, mode = e.args[i][1], "eval"
                            if expr is MISSING:
                                raise RError("argument is missing, with no default")
                            continue
                    elif kind == "andand":
                        _, e, stage, left = k
                        op = e.fn.name
                        if stage == 1:
                            x = self._flag(val, "x", op, e)
                            if (op == "&&" and x is False) or (op == "||" and x is True):
                                val = RVector("logical", [x])
                            else:
                                konts.append(("andand", e, 2, x))
                                expr, mode = e.args[1][1], "eval"
                                continue
                        else:
                            y = self._flag(val, "y", op, e)
                            if op == "&&":
                                r = False if (left is False or y is False) else (None if (left is None or y is None) else True)
                            else:
                                r = True if (left is True or y is True) else (None if (left is None or y is None) else False)
                            val = RVector("logical", [r])
                        self.visible = True
                    self.depth -= 1
                except _ReturnJump as jump:
                    i = self._landing(konts, jump.frame) if jump.written is None else None
                    if i is not None:
                        mode, expr, val = self._transfer(jump, i, None, konts)
                    elif self._eval_level == 1:
                        raise RError("no function to return from, jumping to top level")
                    else:
                        # (to an evaluation outside this one, or to with())
                        mode, expr, val = self._transfer(jump, 0, _ONWARD, konts)
                except (RError, RecursionError, SystemError) as err:
                    if not isinstance(err, RError):
                        if isinstance(err, SystemError) and "Stack overflow" not in str(err):
                            # (the compiled engine can report the end of the host's stack as this one)
                            raise
                        # (a builtin evaluates an argument by a nested evaluate(), and enough of them, each in the
                        # last one's argument, reach the end of the host's stack: R's error for too deep a nesting,
                        # which R code can catch)
                        if self.stacks[-1] is not konts:
                            from .jumps import abandon
                            abandon(self, konts)
                        self._close_popped(k, konts)
                        err = RError(NESTED_TOO_DEEPLY)
                    if self._masked(konts):
                        err.pending = tuple(pending_calls(konts)) + (getattr(err, "pending", None) or ())
                    if not err.contextualized:
                        from .errors import call_context
                        call_context(self, err, konts)
                    if err.lacking:
                        # (nor do exit expressions run, whose own error or return() would hide it)
                        raise
                    if self.handlers is None:
                        # (offered once, where it is raised: not to handlers a handler's own evaluation is outside of)
                        err.signaled = True
                    elif not err.signaled:
                        from .conditions import signal_error
                        expr = signal_error(self, err)
                        if expr is not None:
                            mode = "eval"
                            continue
                    at = None if err.target is None else self._catching(konts, err.target.token)
                    mode, expr, val = self._transfer(err, at or 0, None, konts)
                except Exit as jump:
                    at = self._catching(konts, jump.token)
                    mode, expr, val = self._transfer(jump, at or 0, _ONWARD if at is None else None, konts)
        finally:
            try:
                if k is not None or konts:
                    self._end(k, konts)
            finally:
                if k is not None or konts:
                    # (where another Stop came as that began; what is ended stays as it is)
                    self._end(k, konts)
            self.frame = frame0
            self.depth = depth0
            self.stacks.pop()
            self._eval_level = len(self.stacks)

    @staticmethod
    def _landing(konts, frame):
        """Where in konts a return() from frame lands, or None."""
        for i in range(len(konts) - 1, -1, -1):
            k = konts[i]
            if (k[0] in ("closure", "closure_exit") and k[1] is frame
                    or k[0] == "environment" and k[4] is frame or k[0] == "eval_exit" and k[1][4] is frame):
                return i
        return None

    @staticmethod
    def _catching(konts, token):
        """The length of konts up to the Catching expression with token, or None."""
        for i in range(len(konts) - 1, -1, -1):
            if konts[i][0] == "catching" and konts[i][1] is token:
                return i + 1
        return None

    def _no_subscript(self, symbol, x):
        """Whether x[symbol] is x[]: symbol is a formal of the function running that got no argument, or got one that
        is such a formal of its caller (R 4.5.3: f <- function(x, i) x[i]; f(1:3) is 1 2 3).  Where x's class has a
        method, a data frame's apart, the method forces it, an error."""
        if getattr(x, "attrs", None) and "class" in x.attrs and _FORCES_SUBSCRIPT.intersection(x.attrs["class"].data):
            return False
        name, frame, seen = symbol.name, self.frame, set()
        if self.scopes or self.data_columns is not None:
            # (among data a variable there, or an error: dplyr 1.2.1, h <- function(i) mutate(d, z = v[i]); h())
            return False
        while frame is not None and (frame, name) not in seen:
            seen.add((frame, name))
            value, k = frame.bindings.get(name), _dot_index(name)
            if k:
                # (..2 past the last argument is missing too)
                dots = self._dots(frame)
                value = None if dots is None else dots[k - 1][1] if k <= len(dots) else MISSING
            if value is MISSING:
                return True
            if not isinstance(value, _Promise) or not isinstance(value.expr, Sym):
                return False
            if value.data is not None:
                return False
            name, frame = value.expr.name, value.env
        return False

    def _arg(self, e, i):
        return e.args[i][1]

    def _find_function(self, call, frame, konts, candidate=None, syntax=False):
        """Call call's function as R finds it: the innermost binding of its name that is a function (a promise forced
        on the way, eval's "find_function" continuation resuming past its frame), an attached package's, then base's.
        syntax: its name is one of SYNTAX_CALLS, base's being the syntax _enter runs."""
        name = call.fn.name
        # (a user's `function` gets R's three arguments: function(a, b, c) missing(c) is FALSE, _function_call)
        called = _function_call(call) if syntax and name == "function" else call
        if isinstance(candidate, (RClosure, RBuiltin)):
            return self._invoke(candidate, called, konts)
        scoped = self._data_function(name)
        if scoped is not None:
            return self._invoke(scoped, called, konts)
        while frame is not _PAST_GLOBAL:
            candidate, owner = self._binding(name, frame)
            if isinstance(candidate, (RClosure, RBuiltin)):
                return self._invoke(candidate, called, konts)
            if isinstance(candidate, _Promise):
                if syntax and self._base_syntax(candidate, name):
                    # (a formal whose argument is base's own function of the name, R 4.5.3: f <- function(quote)
                    # quote(a); f(quote) is a: calling it is the syntax, whose value Rill doesn't represent)
                    if name in ("break", "next"):
                        # (R 4.5.3 runs a loop as compiled code, which a called break or next doesn't see:
                        # f <- function(`break`) for (i in 1) break; f(`break`) is "Error in f(`break`) :")
                        raise RError("no loop for break/next, jumping to top level")
                    self.depth -= 1
                    return self._enter(call, konts, True)
                # (a promise is forced and its value tried, the global environment's too: delayedAssign("f",
                # function(x) x * 2); f(3) is 6, R 4.5.3; a value that isn't a function goes on past its frame)
                konts.append(("find_function", call, _PAST_GLOBAL if owner is None else owner.parent, syntax))
                return "eval", candidate, None
            if owner is None or candidate is None:
                # (None from a frame: an attached object's environment, whose parents skip the global one, envs._Past)
                break
            frame = owner.parent
            if candidate is MISSING:
                err = _missing_error(name, True)
                from .errors import context_call
                from .jumps import names_caller
                err.call = context_call(self) if names_caller(self, name) else call
                raise err
        # (an attached package's function comes before base's, and before base's special forms: packages.py)
        target = self.attached_function(name)
        if isinstance(target, _Promise):
            konts.append(("find_function", call, _PAST_GLOBAL, syntax))
            return "eval", target, None
        if target is not None:
            return self._invoke(target, called, konts)
        if name in ("missing", "on.exit", "Recall", "ifelse", "match.arg", "match.call"):
            from .callfns import closure_special
            return closure_special(self, name, call, konts)
        if name in ("UseMethod", "NextMethod"):
            from .s3 import enter
            return enter(self, name, call, konts)
        if syntax:
            # (no user function of this name: base's, the syntax _enter evaluates)
            self.depth -= 1
            return self._enter(call, konts, True)
        return self._enter_builtin(name, call, konts)

    def _base_syntax(self, promise, name):
        """Whether unforced promise is a symbol, through promises of symbols, that ends at name bound nowhere but base:
        its value is base's function of that name (a SYNTAX_CALLS one), as in f(quote) for f <- function(quote)."""
        if self.scopes or self.data_columns is not None or self.attached_function(name) is not None:
            return False
        seen = set()
        while True:
            if (promise.value is not UNFORCED or id(promise) in seen or not isinstance(promise.expr, Sym)
                    or _dot_index(promise.expr.name) is not None):
                return False
            seen.add(id(promise))
            symbol = promise.expr.name
            if promise.data is not None and any(symbol in d for d in (
                    *(scope for scope, _ in promise.data[0]), promise.data[1] or ())):
                return False
            promise, _ = self._binding(symbol, promise.env)
            if not isinstance(promise, _Promise):
                return promise is None and symbol == name

    def _invoke(self, target, call, konts):
        if isinstance(target, RClosure):
            return self._enter_closure(target, call, konts)
        if isinstance(target, ExitFunction):
            from .sysframes import leave
            return self._resume(leave(self, target, call, self._expand_dots(call.args)), None, konts)
        if isinstance(target, RBuiltin):
            if target.name == "ifelse":
                from .callfns import closure_special
                return closure_special(self, target.name, _named_call(target.name, call), konts)
            return self._enter_builtin(target.name, _named_call(target.name, call), konts)
        raise RError("attempt to apply non-function")

    def _enter_closure(self, closure, call, konts, recall=None, method=None):
        from .args import match
        from .mem import reserve
        actuals = self._expand_dots((recall or call).args) if method is None else method.actuals
        definition = closure.definition.args
        formals = definition[0][1].items
        with reserve(len(formals) + len(actuals), "list", extra_bytes=160 * (len(formals) + len(actuals))):
            matching_call = Lang(call.fn, [(tag, a.expr if isinstance(a, _Promise) else a) for tag, a in actuals])
            try:
                plan = match(matching_call, closure.signature, None, multiline=True)
            except RError as err:
                err.call = call
                if method is not None:
                    err.frames = list(method.via) or None
                if hasattr(err, "unused"):
                    try:
                        from .callfns import show_unused
                        show_unused(self, err, actuals if method is None else method.written(actuals))
                    except _LoopJump as jump:
                        return self._loop_jump(jump.call, konts, jump.scope, jump.state)
                raise err
            actuals = [(tag, self._promise(arg)) for tag, arg in actuals]
            frame = _Frame(closure, call, recall is not None)
            frame.actuals, frame.plan, frame.s3 = actuals, plan, method
            for name, default in formals:
                if name == "...":
                    frame.dots = []
                    continue
                if name in frame.missing:
                    # (a call built with a name twice: the first is what the name finds, R 4.5.3)
                    continue
                frame.missing.add(name)
                frame.bindings[name] = MISSING if default is MISSING else _Promise(default, frame)
            for (tag, arg), name in zip(actuals, plan):
                if name is None:
                    frame.dots.append((tag, arg))
                elif arg is not MISSING and arg.expr is not EMPTY_DOT:
                    # (EMPTY_DOT: an empty argument a builtin passes on, sapply(x, f, ...))
                    if name in frame.missing:
                        frame.missing.remove(name)
                        frame.bindings[name] = arg
            if self.options.get("warnPartialMatchArgs"):
                for (tag, _), name in zip(actuals, plan):
                    if tag is not None and name is not None and tag != name:
                        self.warn("partial argument match of '%s' to '%s'" % (tag, name), call)
        if self.scopes or self.data_columns is not None:
            # (the body sees the variables of where the function was made, not data's)
            self._leave_data(konts)
        konts.append(("closure", frame, self.frame))
        self.frame = frame
        return "eval", definition[1][1], None

    def _data(self):
        """with()'s data around, for a promise to keep: each entry of scopes is the data's own, the list a copy.  An
        entry is [variables, depth of Session.stacks where its evaluation begins], and is told when that has ended
        (ended())."""
        return list(self.scopes), self.data_columns

    def _sees(self, data):
        """Whether data (_data()) is the data around."""
        scopes, columns = data
        return columns is self.data_columns and len(scopes) == len(self.scopes) and (
            not scopes or scopes[-1] is self.scopes[-1])

    def _leave_data(self, konts, data=None):
        """Until the continuation this adds ends, with()'s data around is out of sight, and data's in its place."""
        if data is not None:
            still_there(data)
        konts.append(("environment", self.frame, self.scopes, self.data_columns, UNFORCED, None))
        self.data_left = True
        self.scopes, self.data_columns = data or ([], None)
        self.depth += 1

    def _release(self, promise):
        """Let go of a forced promise's environment, which would keep every frame of a loop of tail calls: each one's
        arguments are promises of the one before.  A symbol's is kept while its function may still run, missing()
        following it there; that of a frame a tail call has replaced, or of no function, has its answer recorded."""
        env = promise.env
        if isinstance(promise.expr, Sym):
            if env is None or not (env.left or isinstance(env, EnvFrame)):
                return
            promise.absent = promise.data is None and self._leads_to_missing(promise.expr.name, env)
        promise.env = _RELEASED

    def _promise(self, arg):
        if isinstance(arg, _Promise) or arg is MISSING:
            return arg
        if self.scopes or self.data_columns is not None:
            return _ScopedPromise(arg, self.frame, self._data())
        return _Promise(arg, self.frame)

    def _argument(self, arg):
        """The promise of a builtin's argument, forced by the builtin: with()'s data is there for it."""
        if (self.scopes or self.data_columns is not None) and not isinstance(arg, _Promise) and arg is not MISSING:
            return _DataPromise(arg, self.frame, self._data())
        return self._promise(arg)

    def _dots(self, frame):
        while frame is not None:
            if frame.dots is not None:
                return frame.dots
            frame = frame.parent
        return None

    def _dot(self, name, index, frame):
        dots = self._dots(frame)
        if dots is None:
            raise RError("%s used in an incorrect context, no ... to look in" % name)
        if not 0 < index <= len(dots):
            raise RError("the ... list contains fewer than %d element%s" % (index, "" if index == 1 else "s"))
        value = dots[index - 1][1]
        if type(value) is _Promise and value.expr is EMPTY_DOT:
            # (an empty argument a builtin passed on: apply/test_44.R empty-dot-by-number)
            raise _missing_error(name)
        return value

    def _expand_dots(self, args, builtin=False):
        occurrences = 0
        for _, arg in args:
            if isinstance(arg, Sym) and arg.name == "...":
                occurrences += 1
        if not occurrences:
            return args
        from .mem import reserve
        dots = self._dots(self.frame)
        if dots is None:
            raise RError("'...' used in an incorrect context")
        with reserve(len(args) + occurrences * (len(dots) - 1), "list", (len(dots), "list")):
            if builtin:
                dots = [(tag, EMPTY_DOT if arg is MISSING else arg) for tag, arg in dots]
            expanded = []
            for tag, arg in args:
                if isinstance(arg, Sym) and arg.name == "...":
                    expanded.extend(dots)
                else:
                    expanded.append((tag, arg))
            return expanded

    def _var_plan(self, args, plan):
        """var's plan without a use = that only passes on an argument no call gave: it isn't evaluated, and na.rm is read
        as without use (R 4.5.3: rill-tests/stats/test_27.R, use-forwarded-missing; a default counts as given,
        use-forwarded-given)."""
        from .conditions import _left_out
        # (in with()'s data, use is looked up there first)
        data = self.scopes or self.data_columns is not None
        return [None if formal == "use" and not data and _left_out(self, arg) else formal
                for (_, arg), formal in zip(args, plan)]

    def _is_missing(self, name, frame):
        return name in frame.missing or self._leads_to_missing(name, frame)

    def _leads_to_missing(self, name, frame):
        """Whether name in frame is, through promises of symbols, an argument no call gave (missing())."""
        seen = set()
        while frame is not None and (frame, name) not in seen:
            seen.add((frame, name))
            if name == "...":
                return not frame.dots
            index = _dot_index(name)
            if index is not None:
                if frame.dots is None:
                    # (R 4.5.3: ..1 in a function without ... is an error when it is read, no missing argument)
                    return False
                if index > len(frame.dots):
                    return True
                value = frame.dots[index - 1][1]
            else:
                value = frame.bindings.get(name)
            if value is MISSING or type(value) is _Promise and value.expr is EMPTY_DOT:
                # (the second an empty argument a builtin passes on)
                return True
            # (a default that is only a symbol is followed too: R 4.5.3, f <- function(x, y = x) g(y))
            if not isinstance(value, _Promise) or not isinstance(value.expr, Sym):
                return False
            if value.env is _RELEASED:
                return value.absent
            if value.data is not None:
                # (written among data: a variable there, or none, and no argument of a call, dplyr 1.2.1: m <-
                # function(x) missing(x); h <- function(d, y) mutate(d, z = m(y)); h(data.frame(y = 1)) is FALSE)
                return False
            name, frame = value.expr.name, value.env
        return frame is not None

    def _in_eval(self):
        """Whether what runs in the current environment is an eval() (evalenv.py)."""
        if not self.eval_used:
            return False
        from .evalenv import own_context
        return own_context(self) is not None

    @staticmethod
    def _pop_exit(owner, target, exits, signal):
        """The next exit expression of owner, a function's frame or an eval()'s context, to run, or MISSING.  While it
        runs, owner.exits, which sys.on.exit() gives, is the ones after it.  What the last one registers there runs too
        when signal, an error or a jump, goes on past target, where a return() to owner lands, and not when that ends
        with a value (R 4.5.3)."""
        if not exits and signal is not None and not (isinstance(signal, _ReturnJump) and signal.frame is target):
            exits.extend(owner.exits)
        if not exits:
            return MISSING
        expr = exits.popleft()
        owner.exits = exits
        return expr

    def _next_exit(self, frame, caller, result, visible, exits, transfer, konts):
        expr = self._pop_exit(frame, frame, exits, transfer and transfer[0])
        if expr is not MISSING:
            self.frame = frame
            konts.append(("closure_exit", frame, caller, result, visible, exits, transfer))
            return "eval", expr, None
        self.frame, self.visible = caller, visible
        self.depth -= 1
        if transfer is None:
            return "return", None, result
        return self._transfer(*transfer, konts)

    def _transfer(self, signal, stop, handler, konts):
        """Unwind to a return or handler, running exit expressions on the same stack.  An error whose target isn't
        found above stop goes on out of this evaluation."""
        uncaught = isinstance(signal, RError) and signal.target is None
        while len(konts) > stop:
            k = konts[-1]
            if k[0] != "callback":
                konts.pop()
            if k[0] == "closure":
                _, frame, caller = k
                exits, frame.exits = _Exits(frame.exits), []
            elif k[0] == "closure_exit":
                _, frame, caller, _, _, exits, transfer = k
                if transfer is not None and transfer[0] is not signal:
                    from .errors import abandoned
                    abandoned(transfer[0])
            elif k[0] == "finally":
                if uncaught:
                    from .errors import report_first
                    report_first(self, signal)
                konts.append(("finally_exit", NULL, False, (signal, stop, handler)))
                return "eval", k[1], None
            elif k[0] == "eval_exit" or k[0] == "environment" and k[5] is not None and k[5].exits:
                from .evalenv import unwind
                step = unwind(self, k, (signal, stop, handler), uncaught, konts)
                if step is not None:
                    return step
                continue
            else:
                if k[0] == "finally_exit" and k[3] is not None:
                    from .errors import abandoned
                    abandoned(k[3][0])
                self.uncaught = signal if uncaught else None
                try:
                    self._discard_one(k, konts)
                finally:
                    # (an error kept would keep its frames' variables)
                    self.uncaught = None
                continue
            expr = self._pop_exit(frame, frame, exits, signal)
            if expr is not MISSING:
                if uncaught:
                    from .errors import report_first
                    report_first(self, signal)
                self.frame = frame
                konts.append(("closure_exit", frame, caller, NULL, False, exits, (signal, stop, handler)))
                return "eval", expr, None
            self.frame = caller
            self.depth -= 1
        if handler is _ONWARD:
            raise signal
        if isinstance(signal, _ReturnJump):
            self.visible = signal.visible
            return "return", None, signal.value
        if isinstance(signal, _LoopJump):
            if signal.call.fn.name == "next":
                return self._loop_step(handler, konts)
            self.visible = False
            return "return", None, NULL
        if stop:
            v = signal.value if isinstance(signal, Exit) else signal.target.caught
            # (the handler gets the last condition that was on its way to it: one raised by a clean-up expression that
            # then left by a jump of its own replaces the first, R 4.5.3)
            return "return", None, v.handler.caught if isinstance(v, Caught) else v
        raise signal

    def _end(self, k, konts):
        """End what an exception leaves of an evaluate(): k, the last it took off konts, and konts."""
        try:
            self._close_popped(k, konts)
        finally:
            self._discard(konts, 0)

    def _discard(self, konts, stop):
        """End konts down to stop, the innermost first, whatever comes in the clean-up of one of them (Stop, an error of
        its own): that goes on when all are ended."""
        try:
            while len(konts) > stop:
                k = konts[-1]
                if k[0] != "callback":
                    konts.pop()
                self._discard_one(k, konts)
        finally:
            if len(konts) > stop:
                self._discard(konts, stop)

    def _discard_one(self, k, konts):
        """End k, taken off konts; a callback is still its last (_close_last)."""
        if k[0] == "promise":
            _, promise, self.frame = k
            promise.forcing, promise.interrupted = False, True
        elif k[0] in ("environment", "eval_exit"):
            self.frame, self.scopes, self.data_columns = (k if k[0] == "environment" else k[1])[1:4]
        elif k[0] == "callback":
            self._close_last(konts)
        self.depth -= 1

    # Steps begun belong to konts, or to the code that takes them off it to go on with them or to end them.  Whichever
    # has them closes them when an exception passes: left to Python's collector they would put back at any later time
    # what they hold (handlers, reservations, the session's writers), and an exception then, Stop itself, would be lost.

    @staticmethod
    def _close_last(konts):
        """Take the callback that konts ends with off it, then close its steps, which can write with konts as it is then
        (timing.py)."""
        steps = konts[-1][1].steps
        try:
            konts.pop()
            steps.close()
        finally:
            # (where Stop came before the first close(); closed steps stay as they are)
            steps.close()

    @staticmethod
    def _close_popped(k, konts):
        """Close the steps of k, the last that evaluate() took off konts, when an exception came before _resume() had
        them: not those that went on and are in konts again, whose turn comes there."""
        if k is not None and k[0] == "callback" and not any(c[0] == "callback" and c[1] is k[1] for c in konts):
            k[1].steps.close()

    def _masked(self, konts):
        """Whether konts run inside with()'s data, in a promise forced there too, which doesn't see it."""
        return bool(self.scopes) or any(k[0] == "environment" and k[2] for k in konts)

    def _resume(self, callback, value, konts):
        going_on = False
        try:
            expr = callback.steps.send(value)
            konts.append(("callback", callback))
            going_on = True
            return "eval", expr, None
        except StopIteration as end:
            self.depth -= 1
            if not callback.preserve_visibility:
                self.visible = True
            return "return", None, end.value
        except _LoopJump as jump:
            # (one the function evaluated itself, as in _apply_now: h <- function(x) mutate(d, z = x); for (i in 1:3)
            # h(break) ends the loop, dplyr 1.2.1)
            closure, sequence, _, uncalled, crossed = jump.state or NO_JUMP
            state = closure or callback.frame_call, sequence, True, uncalled, crossed
            return self._loop_jump(jump.call, konts, jump.scope, state)
        finally:
            # (steps that ended or raised are closed already; not where Stop came as they were put on konts)
            if not going_on:
                callback.steps.close()

    def _call_values(self, name, args, plan):
        if name in CALLBACK_DOTS:
            args = [(tag, self._argument(value.expr) if isinstance(value, LazyArg) else value) for tag, value in args]
        return _named(args, plan)

    def callback_function(self, value, call):
        if isinstance(value, (RClosure, RBuiltin)):
            return value
        if isinstance(value, RVector) and value.type == "character" and len(value) == 1 and value.data[0] is not None:
            name = value.data[0]
            scoped = self._data_function(name)
            if scoped is not None:
                return scoped
            frame = self.frame
            while True:
                target, owner = self._binding(name, frame)
                if isinstance(target, _Promise):
                    target = self.evaluate(target)
                if isinstance(target, (RClosure, RBuiltin)):
                    return target
                if owner is None or target is None:
                    break
                frame = owner.parent
            target = self.attached_function(name)
            while isinstance(target, _Promise):
                self.evaluate(target)
                target = self.attached_function(name)
            if target is not None:
                return target
            self.function(name, PLAIN)
            return RBuiltin(name)
        raise NotSupported("a callback specified by this kind of value")

    def _data_function(self, name):
        """Callable data bindings take priority just as data's value bindings do."""
        for scope, _ in reversed(self.scopes):
            candidate = scope.get(name)
            if isinstance(candidate, (RClosure, RBuiltin)):
                return candidate
        if self.data_columns is not None:
            candidate = self.data_columns.get(name)
            if isinstance(candidate, (RClosure, RBuiltin)):
                return candidate
        return None

    def attached_function(self, name):
        """The newest attached package's or object's function `name` (packages.py, searchpath.py), then base's own one
        written in R (base.FORCE), or None.  An
        unforced promise on the way is the result: the caller forces it and asks again, as R's lookup of a function
        goes on past one of another value (R 4.5.3: delayedAssign("f", sqrt, assign.env = e); f(16) is 4)."""
        if self.attached:
            for m in self.values.maps[:-1]:
                v = m.get(name)
                if isinstance(v, _Promise):
                    if v.value is UNFORCED:
                        return v
                    v = v.value
                if isinstance(v, (RClosure, RBuiltin)):
                    return v
        # (then base's functions that Rill holds as functions written in R: force)
        v = (self.values.maps[-1] if self.attached else self.values).get(name)
        return v if type(v) is RClosure else None

    # ---------------------------------------------------------------- replacement

    def _replace(self, e, st, val, konts):
        """One step of `f(x, ...) <- value` (R's *tmp* rewrite, design §8.3): st is None when the value has just
        been evaluated.  Then the getters run outward from x (every level but the outermost), and the "f<-"
        builtins from the outermost level back to x; each step evaluates its own arguments afresh just before it
        runs, as R does (R 4.5.3: x[a][b][c] <- v evaluates v, a, b, c, b, a).  The variable is assigned only at
        the end, so a failure leaves it as it was.  Returns (the next expression or None, st).  A target with a
        function or a class of the user's own, or `$` or `...` in it, is replace.py's."""
        if st is None:
            levels, t = [], e.args[0][1]
            while isinstance(t, Lang):
                if not isinstance(t.fn, Sym) or not t.args:
                    raise NotSupported("this replacement target")
                levels.append(t)
                t = t.args[0][1]
            setters = self._setters(levels) if isinstance(t, Sym) else None
            if setters is None:
                from .replace import replace
                return replace(self, e, None, val, konts)
            var = t.name
            n = len(levels)
            # levels[0] is the outermost call, levels[-1] the one on x itself; objs[k] is what level k works on
            objs = [None] * n
            frame, objs[-1] = self._replaced(e, var, levels[-1].fn.name)
            if isinstance(objs[-1], _Promise):
                objs[-1] = self.evaluate(objs[-1])
            steps = [("get", k) for k in range(n - 1, 0, -1)] + [("set", k) for k in range(n)]
            st = {"value": val, "new": val, "levels": levels, "setters": setters, "var": var, "objs": objs, "frame": frame,
                  "steps": steps, "cur": None, "pending": [], "args": [], "at": None}
        elif "full" in st:
            from .replace import replace
            return replace(self, e, st, val, konts)
        else:
            k, j = st["at"]
            st["args"].append((st["levels"][k].args[j][0], val))
        while True:
            nxt = self._repl_next(st)
            if nxt is not None:
                konts.append(("repl", e, st))
                return nxt, st
            if st["cur"] is not None:
                what, k = st["cur"]
                lv, args = st["levels"][k], [(None, st["objs"][k])] + st["args"]
                if what == "get":
                    # (under the getter's own call, on R's *tmp*: "Error in `*tmp*`[[3]] : subscript out of bounds")
                    val = st["objs"][k - 1] = self._apply(
                        self.builtins[lv.fn.name], Lang(lv.fn, [(None, sym("*tmp*"))] + lv.args[1:]), args)
                else:
                    val = st["new"] = self._apply(st["setters"][k], e, args + [("value", st["new"])])
                if isinstance(val, Callback):
                    raise NotSupported("this replacement target")
                st["cur"] = None
            if not st["steps"]:
                self._bind(st["frame"], st["var"], st["new"])
                return None, st
            # (an index can define a function of the user's for a later step)
            x = st["objs"][st["steps"][0][1]]
            if getattr(x, "attrs", None) and user_marked(x) or st["args"] and self._setters(st["levels"]) is None:
                from .replace import RESUMED, replace
                st["full"], st["at"] = True, RESUMED
                return replace(self, e, st, None, konts)
            st["cur"] = st["steps"].pop(0)
            k = st["cur"][1]
            if st["cur"][0] == "set" and st["levels"][k].fn.name == "[" and has_class(st["objs"][k], "Date") and \
                    (st["new"] is NULL or (isinstance(st["new"], (RVector, RList)) and not st["new"].data)) and \
                    not any(name in ("x", "value") for name, _ in st["levels"][k].args[1:]):
                # (`[<-.Date` returns x for a value of length zero before its subscripts are forced, R 4.5.3:
                # d[stop("e")] <- numeric(0) and d[2] <- list() leave d)
                st["new"], st["cur"] = st["objs"][k], None
                continue
            st["pending"] = _pending(self, st)
            st["args"] = []

    def _setters(self, levels):
        """The replacement builtins of a target's levels, or None when one of its functions may not be R's own."""
        if self.scopes or self.data_columns is not None or self.attached:
            return None
        out = []
        for k, lv in enumerate(levels):
            name = lv.fn.name
            setter = name + "<-"
            f = self.builtins.get(setter)
            if (f is None or setter in self.globals or k and (name not in self.builtins or name in self.globals)
                    or name == "$" and (k or len(lv.args) != 2 or _dollar_name(lv.args[1][1]) is None)):
                return None
            for _, a in lv.args:
                if type(a) is Sym and a.name == "...":
                    return None
            out.append(f)
            frame = self.frame
            while frame is not None:
                if setter in frame.bindings or k and name in frame.bindings:
                    return None
                frame = frame.parent
        return out

    def _replaced(self, e, var, getter):
        """The frame that f(var, ...) <- value (e) binds var in, and var's value there, or its
        promise (the caller forces it: a nested evaluation takes the fewest of the host's frames); getter is the
        innermost f."""
        superassign = e.fn.name == "<<-"
        try:
            frame = self._assignment_frame(var, superassign)
        except RError as err:
            # (R 4.5.3: f <- function() letters[1] <<- "z"; f() is "Error in letters[1] <<- "z" :")
            from .callfns import locked
            raise locked(self, err, e, var, getter)
        if superassign:
            # (at top level the global environment's own x isn't looked at: R 4.5.3, x <- 1; x[2] <<- 3)
            # (nor from an attached object's environment, whose parents skip it: attach(list(k = 1)); x <- 5;
            # local(x[1] <<- 9, pos.to.env(2)) is an error, where x <<- 9 binds the global x)
            skipped = False
            if frame is None:
                f = self.frame
                while f is not None and getattr(f, "past", None) is None:
                    f = f.parent
                skipped = f is not None or self.frame is None
            binding = None if skipped else self._binding(var, frame)[0]
            if binding is None:
                from .callfns import unbound
                raise unbound(self, var)
            if binding is MISSING:
                raise _missing_error(var)
            return frame, binding
        value = self._lookup(var)
        if value is MISSING:
            raise _missing_error(var)
        return frame, value

    def _repl_next(self, st):
        """The current step's next argument to evaluate (an empty one, as in x[] <- v, is taken as it is)."""
        if st["cur"] is None:
            return None
        k = st["cur"][1]
        if st["pending"] and st["args"] and _regmatches(self, st):
            from .textfns import other_lengths
            m = st["args"][0][1]  # (it comes first)
            if (st["cur"][0] == "get" or isinstance(m, RList)) and other_lengths(st["objs"][k], m):
                # (the error comes before invert is evaluated: R 4.5.3)
                st["pending"] = []
        while st["pending"]:
            j = st["pending"].pop(0)
            a = st["levels"][k].args[j][1]
            if st["levels"][k].fn.name == "$":
                # ($'s name is taken as written, never evaluated: x$y <- v names the column y)
                st["args"].append((None, chr_([_dollar_name(a)])))
                continue
            if a is MISSING or st["levels"][k].fn.name in SUBSCRIPTS and (
                    a is EMPTY_DOT or type(a) is Sym and self._no_subscript(a, st["objs"][k])):
                st["args"].append((st["levels"][k].args[j][0], MISSING))
                continue
            st["at"] = (k, j)
            return a
        st["at"] = None
        return None

    def _enter(self, e, konts, resolved):
        """Start evaluating call e: (mode, expr, val) for the loop.  resolved: e's function is known to be base's
        (_find_function found no user function of a SYNTAX_CALLS name)."""
        self.depth += 1
        if self.depth > self.options["expressions"]:
            raise RError(NESTED_TOO_DEEPLY)
        fn = e.fn
        if not isinstance(fn, Sym):
            if isinstance(fn, Lang) and isinstance(fn.fn, Sym) and fn.fn.name in ("::", ":::"):
                raise NotSupported("namespace-qualified calls")
            konts.append(("call_head", e))
            return "eval", fn, None
        name = fn.name
        args = e.args
        if self.data_columns is not None and name in DATA_LOCAL_CALLS:
            # (a model frame's variable runs over the global environment here, where R gives it one of data's
            # columns: what it would assign or look up there is refused when it runs, see DATA_LOCAL_CALLS)
            raise NotSupported("a model formula's variable that calls %s" % name)
        if self.shadowed and not resolved and name in self.shadowed:
            # (a user binding of the name: R calls it if it is a function, else base's, _find_function)
            return self._find_function(e, self.frame, konts, None, True)
        if name == "function":
            if self.data_columns is not None or self.scopes and self._own_scopes():
                raise NotSupported("a closure created inside a data environment")
            if len(args) < 2 or not isinstance(args[0][1], Formals):
                if len(args) > 1 and isinstance(args[0][1], RPairlist):
                    raise RError('invalid formal argument list for "function"')
                raise NotSupported("this function definition")
            from .args import Closure
            self.visible = True
            self.depth -= 1
            names = tuple(nm for nm, _ in args[0][1].items)
            # (its formals are bindings in each call's frame)
            self.note_bindings(names)
            return "return", None, RClosure(e, Closure(*names), self.frame)
        if name == "return":
            if len(args) > 1:
                raise RError("multi-argument returns are not permitted", e)
            konts.append(("return_value", e))
            return "eval", _control_arg(e, 0) if args else NULL, None
        if name in CONTROL_ARITY and len(args) != CONTROL_ARITY[name]:
            n = len(args)
            raise RError("%d argument%s passed to '%s' which requires %d" %
                         (n, "" if n == 1 else "s", name, CONTROL_ARITY[name]), e)
        if name in ("if", "for", "while", "repeat"):
            if name == "for":
                if not isinstance(args[0][1], Sym):
                    raise RError("non-symbol loop variable", e)
                konts.append(("for_sequence", e))
                return "eval", _control_arg(e, 1), None
            if name == "repeat":
                return self._loop_step(("repeat_body", e), konts)
            konts.append((name if name == "if" else "while_condition", e))
            return "eval", _control_arg(e, 0) if args else NULL, None
        if name in ("break", "next"):
            return self._loop_jump(e, konts)
        if name == "switch":
            if not args:
                raise RError("'EXPR' is missing", e)
            tag, selector = args[0]
            if tag is not None and not "EXPR".startswith(tag):
                raise RError("supplied argument name '%s' does not match 'EXPR'" % tag, e)
            if selector is MISSING:
                raise RError("argument is missing, with no default")
            konts.append(("switch", e))
            return "eval", selector, None
        if name == "quote":
            if len(args) != 1:
                raise RError("%d arguments passed to 'quote' which requires 1" % len(args), e)
            if args[0][0] is not None and not "expr".startswith(args[0][0]):
                raise RError("supplied argument name '%s' does not match 'expr'" % args[0][0], e)
            self.visible = True
            self.depth -= 1
            return "return", None, args[0][1]
        if name == "~":
            from .formula import tilde
            self.visible = True
            self.depth -= 1
            f = tilde(e)
            if self.scopes or self.frame is not None:
                # (made inside with(): its environment is with()'s, not the global one, R 4.5.3; NULL data's
                # is the global one)
                from .formula import mark_with
                f = mark_with(self, f)
            return "return", None, f
        if name in ("<-", "=", "<<-"):
            if len(args) != 2:
                raise RError('incorrect number of arguments to "%s"' % name, e)
            target = args[0][1]
            if isinstance(target, Sym):
                tname = target.name
            elif isinstance(target, RVector) and target.type == "character" and len(target.data) == 1:
                tname = target.data[0]
            elif isinstance(target, Lang):
                if name == "<<-" and self.scopes:
                    raise NotSupported("replacement with <<- inside with()")
                # (the value first, then each level's arguments, then the replacement: _replace)
                konts.append(("repl", e, None))
                return "eval", args[1][1], None
            else:
                raise RError("invalid (do_set) left-hand side to assignment", e)
            konts.append(("assign", e, tname, name == "<<-"))
            return "eval", args[1][1], None
        if name == "(":
            konts.append(("paren", e))
            return "eval", args[0][1], None
        if name == "{":
            if not args:
                self.visible = True
                self.depth -= 1
                return "return", None, NULL
            konts.append(("brace", e, 1))
            return "eval", _control_arg(e, 0), None
        if name in ("&&", "||"):
            if len(args) != 2:
                raise RError("'%s' operator requires 2 arguments" % name, e)
            konts.append(("andand", e, 1, None))
            return "eval", _control_arg(e, 0), None
        return self._find_function(e, self.frame, konts, None, False)

    def _enter_builtin(self, name, e, konts):
        # Check the resolved builtin, not the source spelling: aliases and
        # do.call must not bypass the guard, nor local functions named with hit it.
        if name in ("with", "within", "transform", "subset") and self.frame is not None:
            raise NotSupported("%s() called inside a user closure" % name)
        written = e
        f = self.function(name, e)
        args = e.args if name == "expression" else self._expand_dots(e.args, builtin=name not in SUBSCRIPTS)
        if name == "alist":
            # (it and expression() keep ... as it is written, whatever is in it, but alist() stops where there is no
            # ... to look in: R 4.5.3, rill-tests/lang/test_15.R)
            args = e.args
        if args != e.args:
            # (still named as its caller wrote it: l <- lapply; f <- function(...) l(...) is "Calls: f -> l -> FUN";
            # and the expanded call keeps the call as written, which an error raised while its arguments run names:
            # f <- function(...) mean(...); f(stop("x")) is "Error in mean(...) : x", never the expanded promises,
            # R 4.5.3)
            if isinstance(e, _AliasCall):
                e = _AliasCall(name, args, e.alias, e.shown)
            elif name == "warning":
                e = _AliasCall(name, args, name, written)
            else:
                e = ShownCall(e.fn, args, e.shown if isinstance(e, ShownCall) and e.shown is not None else written)
        if name == "$":
            if len(args) != 2:
                raise NotSupported("$ with these arguments")
            if type(args[1][1]) is RVector and args[1][1].type != "character":
                # (before x is evaluated, R 4.5.3)
                raise RError("invalid subscript type '%s'" % args[1][1].type, e)
            konts.append(("dollar", e, f))
            return "eval", args[0][1], None
        # (a call's shape is checked before any argument is evaluated, so neither R's matching error nor a
        # refusal follows an argument's effect: design §9, rill-tests/args/)
        # (`:` evaluates its arguments in order and stops at an empty one, then checks their count: R 4.5.3,
        # `:`(cat("A"), , 3) prints A and is "argument 2 is empty"; the builtin and the "args" step do both)
        colon = name == ":" and f is self.builtins.get(":")
        empty, own = False, name in READ_EMPTY or getattr(f, "unevaluated", False)
        if name in MATCH_EMPTY and self.frame is not None:
            from .callfns import absent_as_empty
            args = absent_as_empty(self, name, args)
        for _, v in args:
            if v is EMPTY_DOT or type(v) is _Promise and v.expr is EMPTY_DOT:
                empty = True
            elif v is MISSING and name not in EMPTY_ARGS and name not in APPLY_FAMILY and not colon:
                raise NotSupported("an empty argument")
        if empty:
            from .callfns import passed_empty
            e, args, evaluated = passed_empty(self, name, e, args, own)
            if evaluated:
                konts.append(("args", e, f, [], 1, None, list(range(len(args)))))
                return "eval", self._arg(e, 0), None
        sig = self.formals.get(name)
        if name == "%in%" and (empty or len(args) != 2):
            from .args import Closure
            sig = Closure("x", "table")
        plan = None
        try:
            if sig is not None:
                from .args import match
                plan = match(e, sig, name)
                if name in APPLY_FAMILY and any(v is MISSING or v is EMPTY_DOT for _, v in args):
                    from .callfns import left_out
                    e, args, plan = left_out(name, e, args, plan)
                elif empty or any(tag is not None and v is MISSING for tag, v in args):
                    from .callfns import empty_left_out
                    e, args, plan = empty_left_out(self, name, e, sig, args, plan, own)
            check = self.preflight.get(name)
            if check is not None:
                if getattr(check, "with_session", False):
                    check(e, plan, self)
                else:
                    check(e, plan)
            if sig is not None:
                from .args import check_required
                if not e.args and name in _SHOWN and self.has_shown(name):
                    from .s3 import find_method
                    if find_method(self, name + ".default", self.frame) is not None:
                        raise NotSupported("%s() of nothing with the program's own %s.default()" % (name, name))
                check_required(e, sig, plan)
        except (RError, NotSupported) as err:
            if args:
                from .methcall import unmatched
                arg = unmatched(self, name, e, err, konts)
                if arg is not None:
                    return "eval", arg, None
            if isinstance(err, NotSupported):
                raise
            if hasattr(err, "unused"):
                try:
                    from .callfns import show_unused
                    show_unused(self, err, args)
                except _LoopJump as jump:
                    return self._loop_jump(jump.call, konts, jump.scope, jump.state)
            from .errors import _alias_frames, _as_method
            _as_method(e, err)
            _alias_frames(e, err)
            raise err
        if not args:
            return self._apply_now(f, e, [], konts)
        # (a package builtin marked unevaluated reads its arguments the same way: dplyr's verbs mask them)
        if name in UNEVALUATED or getattr(f, "unevaluated", False):
            # (named as written: library(...) forwarding `...` is "library(...)" in R's messages)
            return self._apply_now(f, written, _named([(tag, LazyArg(value)) for tag, value in args], plan), konts)
        if name in DRAW_ARGS:
            return self._apply_now(f, e, _named([(tag, LazyArg(value)) for tag, value in args], plan), konts)
        if name in CALLBACK_DOTS or name in PROMISED_ARGS:
            # The callback generator forces these promises in the function's
            # order, not the syntactic order of its actual arguments.
            return self._apply_now(f, e, _named([(tag, self._argument(value)) for tag, value in args], plan), konts)
        order = _argument_order(name, sig, self._var_plan(args, plan) if name == "var" else plan, len(args))
        if name == "%o%" and ("X" not in plan or args[order[0]][1] is MISSING):
            return self._apply_now(f, e, [], konts)
        if name in LAZY_DOTS and plan is not None or not order:
            order = order if plan is None else [j for j in order if plan[j] is not None or not j and name == "seq"]
            if not order:
                return self._apply_now(f, e, self._call_values(name, _in_call_order(e, [], []), plan), konts)
        if plan is not None and _first_later(sig, plan[order[0]]):
            from .methcall import reordered
            order = reordered(self, name, e, order)
        konts.append(("args", e, f, [], 1, plan, order))
        return "eval", self._arg(e, order[0]), None

    def _loop_step(self, frame, konts):
        kind, e = frame[:2]
        if kind == "for_body":
            _, _, name, items = frame
            # (an element can be the empty symbol: formals(f)$x)
            item = next(items, None)
            if item is None:
                self.visible = False
                return "return", None, NULL
            self._store(name, item)
            konts.append(frame)
            return "eval", _control_arg(e, 2), None
        if kind in ("while_body", "while_condition"):
            konts.append(("while_condition", e))
        else:
            konts.append(frame)
        return "eval", _control_arg(e, 0), None

    def _loop_jump(self, call, konts, scope=UNFORCED, state=None):
        # Preserve the lexical loop owner while carrying the sequence/call barriers across lazy builtins.
        # crossed: whether the jump has left the code it is written in (a promise, a function or an eval()): only a
        # loop with a context of its own catches it then (_has_context).
        closure, sequence, opaque, uncalled, crossed = state or NO_JUMP
        current, scopes, columns = self.frame, self.scopes, self.data_columns
        if scope is UNFORCED:
            # (the environment the jump is written in, the data around it too)
            scope = current, _own_entry(scopes), columns
        jump, (scope, variables, variable_columns) = scope, scope
        for i in range(len(konts) - 1, -1, -1):
            frame = konts[i]
            if frame[0] in LOOP_FRAMES and current is scope and columns is variable_columns and (
                    _own_entry(scopes) is variables) and (
                    not crossed and not (sequence and opaque) or variables is not None or columns is not None
                    or self._has_context(frame[1], scope, i)):
                return self._transfer(_LoopJump(call, jump), i, frame, konts)
            if frame[0] in ("closure", "closure_exit", "promise"):
                current, crossed = frame[2], True
                if frame[0] != "promise":
                    opaque = opaque or current is scope
                    if closure is None:
                        # (the innermost function's call: g <- function(x) f(x); g(break) is an error in f(x), R 4.5.3)
                        closure = frame[1].call
            elif frame[0] in ("environment", "eval_exit"):
                kont = frame if frame[0] == "environment" else frame[1]
                if kont[5] is not None and closure is None:
                    closure = kont[5].call
                current, scopes, columns, crossed = kont[1], kont[2], kont[3], True
            # A promise can run in its caller's environment while its callee's for sequence remains on
            # the continuation stack. Only the loop owner's environment contributes sequence barriers.
            if current is not scope:
                if closure is None and crossed and frame[0] == "args" and self._jump_kind(frame) == "closure":
                    closure = frame[1]
                continue
            if frame[0] == "for_sequence":
                sequence = True
            elif frame[0] == "callback" and (frame[1].frame_call or frame[1].jump_call) is not None:
                # (a closure of R's: R 4.5.3, for (i in 1:3) for (j in eval(quote(break))) 0 finds no loop)
                opaque = True
                closure = closure or frame[1].frame_call or frame[1].jump_call
            elif frame[0] in ("andand", "dollar") or frame[0] == "repl" and frame[2] is not None:
                # (a replacement's value runs as the assignment's, transparent: x[1] <- break; its index
                # arguments, which run after it, are a call's: x[break] <- 1 finds no loop)
                opaque = True
            elif frame[0] == "args":
                kind = self._jump_kind(frame)
                if kind != "transparent":
                    opaque = True
                if kind == "closure" and closure is None:
                    closure = frame[1]
                elif kind == "uncalled" and not sequence:
                    uncalled = True
        if closure is not None and not uncalled and scopes and scopes[-1][1] == len(self.stacks) - 1:
            from .withdata import no_jump_through
            if no_jump_through(self, scopes[-1], variables):
                raise RError("no loop for break/next, jumping to top level", closure)
        if self._eval_level > 1:
            return self._transfer(_LoopJump(call, jump, (closure, sequence, opaque, uncalled, crossed)), 0, _ONWARD, konts)
        from .errors import callback_call
        error_call = closure or (call if sequence and not uncalled else callback_call(self))
        raise RError("no loop for break/next, jumping to top level", error_call)

    def _has_context(self, loop, scope, i):
        """Whether loop catches a break or next from outside its own code (jumps.py)."""
        from .jumps import has_context
        return has_context(self, loop, scope, i)

    def _r_closure(self, fn):
        """Whether builtin fn is a closure in R (its arguments run in its own context), not a primitive."""
        return (fn in CLOSURES_WITHOUT_CLOSURE_MATCHING or
                isinstance(self.formals.get(fn), self.closure_formals) and fn not in PRIMITIVES_WITH_CLOSURE_MATCHING)

    def _jump_kind(self, frame):
        _, e, _, _, i, _, order = frame
        fn = e.fn.name
        if self._r_closure(fn):
            return "closure"
        if fn in UNCALLED_JUMP_CALLS:
            return "uncalled"
        if fn == "log" and any(name for name, _ in e.args):
            return "uncalled"
        if (fn in SEQUENCE_JUMP_CALLS or fn in ("-", "+", "!") and len(e.args) == 1 or
                fn == "log" and order[i - 1] == 0):
            return "transparent"
        return "builtin"

    def _switch(self, e, v):
        if not isinstance(v, (RVector, RList)) or len(v) != 1:
            raise RError("EXPR must be a length 1 vector", e)
        args = e.args
        from .factors import is_factor
        if is_factor(v):
            self.warn('EXPR is a "factor", treated as integer.\n'
                      " Consider using 'switch(as.character( * ), ...)' instead.", e)
        if len(args) == 1:
            self.warn("'switch' with no alternatives", e)
            return MISSING
        if v.type == "character":
            key = "NA" if v.data[0] is None else v.data[0]
            match = default = None
            for i in range(1, len(args)):
                tag, arg = args[i]
                if tag is None:
                    if default is not None:
                        from .deparse import deparse_call_line
                        raise RError("duplicate 'switch' defaults: '%s' and '%s'" %
                                     (deparse_call_line(args[default][1]), deparse_call_line(arg)))
                    default = i
                elif match is None and tag == key:
                    match = i
            if match is not None:
                for i in range(match, len(args)):
                    if args[i][1] is not MISSING:
                        return args[i][1]
            elif default is not None:
                if args[default][1] is MISSING:
                    raise RError("argument is missing, with no default")
                return args[default][1]
            return MISSING
        from .base import _integer_scalar
        index, warning = _integer_scalar(v)
        if warning is not None:
            self.warn(warning)
        if index is None or not 1 <= index < len(args):
            return MISSING
        branch = args[index][1]
        if branch is MISSING:
            raise RError("empty alternative in numeric switch")
        return branch

    def has_shown(self, generic):
        """Whether the program has bound a name that a method of generic would have, print.numeric, where it is seen."""
        prefix, frame = generic + ".", self.frame
        while frame is not None:
            if any(name.startswith(prefix) for name in frame.bindings):
                return True
            frame = frame.parent
        return any(name.startswith(prefix) for scope in (self.globals, *(s for s, _ in self.scopes)) for name in scope)

    def _apply_now(self, f, e, done, konts):
        try:
            v = self._apply(f, e, done)
        except _LoopJump as jump:
            # (a builtin given no argument to force first, list2env(x) forcing x itself: a break or next in x
            # goes on to the loop as one from an argument would, R 4.5.3)
            closure, sequence, _, uncalled, crossed = jump.state or NO_JUMP
            return self._loop_jump(jump.call, konts, jump.scope, (closure or e, sequence, True, uncalled, crossed))
        if isinstance(v, Callback):
            return self._resume(v, None, konts)
        self.depth -= 1
        return "return", None, v

    def _apply(self, f, e, args):
        self.visible = True
        name = f.name if isinstance(f, RBuiltin) else e.fn.name if isinstance(e.fn, Sym) else None
        if self.s3_methods:
            # (a loaded package's method for [, [[, $ or an operator on a value of its class first: dispatch.py)
            from .dispatch import apply_method
            v = apply_method(self, name, e, args)
            if v is not None:
                return v
        if len(args) != 2 and name in _COUNTED and not (len(args) == 1 and name in ("+", "-")):
            from .language import wrong_count
            v = wrong_count(self, f, name, e, args)
            if v is not None:
                return v
        # (plain: whether every argument is a vector without attributes, which none of the checks below is about)
        plain = True
        if name in _SHOWN and type(e) is not _DefaultCall and self.has_shown(name):
            # (a basic value or one of R's classes: a method of the program's for it, s3.shown_method)
            from .s3 import builtin_method, once, position, refuse_basic
            method = builtin_method(self, name, e, args) if args else None
            if method is not None:
                return Callback(once(method), preserve_visibility=True)
            if name == "format" and args:
                refuse_basic(self, name, args[position(name, e) if len(e.args) == len(args) else 0][1])
        for _, v in args:
            if type(v) is RVector and not v.attrs:
                continue
            plain = False
            if getattr(v, "attrs", None) and user_marked(v):
                from .s3 import checked
                args = checked(self, f, name, args, e)
                if not isinstance(args, list):
                    # (a method of the user's to enter, or the value itself)
                    return args
                break
            if isinstance(v, _LANGUAGE) and not (name in _TAKES_CALLS and type(v) is not RExpr) or v is UNKNOWN_FIELD or \
                    v is MISSING and (name not in _TAKES_EMPTY or v is args[0][1]):
                # (a symbol, a call, an expression vector or a pairlist: language.py)
                from .language import adapt
                v = adapt(self, f, name, e, args)
                if v is not None:
                    return v
                break
        if not plain and len(args) > 1 and name in _ARRAY_GUARDED and any(_is_plain_array(v) for _, v in args):
            if name in _ARRAY_OPS:
                if any(type(v) is RVector and v.attrs and "class" in v.attrs for _, v in args) and \
                        any(_is_plain_array(v) and v.type == "complex" for _, v in args):
                    # (an operator on a classed value and a complex array gives a complex Date, which the Date
                    # functions don't take yet; refused, never a host error)
                    raise NotSupported("%s() of a classed value and an array" % name)
            elif any(k != "na.rm" and (has_class(v, "Date") or has_class(v, "difftime")) for k, v in args):
                # (max() and min() of a Date and an array give the day numbers, not a Date; refused.  A Date given
                # as na.rm is its control, not a value: max(d == d, na.rm = as.Date(1)) is 1)
                raise NotSupported("%s() of a Date and an array" % name)
        for _, v in () if plain else args:
            if type(v) is RVector and v.attrs and "class" in v.attrs and "table" in v.attrs["class"].data:
                if name != "print" and ("dim" in v.attrs or "summaryDefault" not in v.attrs["class"].data):
                    # (print() takes every table; a summary, or one of a data frame, prints without tables.py)
                    from .tables import check_builtin
                    if check_builtin(self, f, e, args, v):
                        from .tablefns import call_of
                        f, args = call_of(self, f, e, args, True)
                        break
            elif type(v) is RVector and v.type == "character" and v.attrs and has_class(v, "Date"):
                # (summary(as.Date(0) + 1i): a Date's summary made of text, "cx1-date-complex")
                check_date_text(name, args)
            elif type(v) is RVector and v.attrs and ("scaled:center" in v.attrs or "scaled:scale" in v.attrs):
                from .tablefns import scaled_call
                f, args = scaled_call(self, f, args)
                break
            elif type(v) is RVector and v.attrs and "row.vars" in v.attrs:
                from .tablefns import flat_call
                f, args = flat_call(self, f, e, args)
                break
            elif type(v) is RVector and v.attrs and "dim" in v.attrs and len(v.attrs["dim"].data) != 2 \
                    and "class" not in v.attrs:
                # (every argument is checked: a table first doesn't let a later array through.  A classed value
                # with a dim, such as Dates made from a one-way table, keeps its own class's handling)
                from .arrays import check_builtin
                if check_builtin(self, f, e, v, args):
                    if len(v.attrs["dim"].data) > 2 or "dimnames" not in v.attrs:
                        from .tablefns import call_of
                        f, args = call_of(self, f, e, args, False)
                        break
                    from .group import one_extent_call
                    f, args = one_extent_call(self, f, e, args)
                    break
            elif (type(v) is RVector or type(v) is RList) and v.attrs and (
                    "dim" in v.attrs and ("call" in v.attrs or type(v) is RList and len(v.attrs["dim"].data) == 1) or
                    "levels" in v.attrs and v.attrs["levels"].data[-1:] == [None]):
                # (by()'s value, a list of one dimension, a factor with an NA level: group.py)
                from .group import one_extent_call
                f, args = one_extent_call(self, f, e, args)
                break
        before = len(self.warnings)
        applying, self.applying = self.applying, e
        # (a builtin that is a closure in R names its own call-less warnings, outer()'s FUN among them:
        # while its body runs, errors.context_call leaves them call-less for it)
        # (stop() names the function it is called from)
        body = name is not None and name != "stop" and self._r_closure(name)
        if body:
            self._bodies.append(len(self.stacks))
        try:
            # (f itself stays what the table of builtins has: listops.operand() looks it up there)
            load = getattr(f, "load", None)
            return (f if load is None else load())(self, e, args)
        except RError as err:
            own = body and err.call is e and err.frames is None
            if err.call is e:
                err.own = True
            from .errors import _alias_frames, _as_method
            _as_method(e, err)
            _alias_frames(e, err)
            if own and err.call is e and err.frames is None:
                # (a closure of R's is a frame of its own error's: f <- function() data.frame(1:2, 1:3) is under
                # "Calls: f -> data.frame", lapply(list(1:2), data.frame, 1:3) under "Calls: lapply -> FUN", R 4.5.3)
                shown = getattr(e, "alias", None) or getattr((getattr(e, "shown", None) or e).fn, "name", None)
                err.frames = [shown] if shown is not None else None
            raise
        except NotSupported as refusal:
            # (a builtin that takes vectors, given a list: R's result or error for one, listops.py)
            if not any(isinstance(v, RList) for _, v in args):
                raise
            from .listops import operand
            return operand(self, name, f, e, args, before, refusal)
        finally:
            self.applying = applying
            if body:
                self._bodies.pop()
            method = _method_of(e) if len(self.warnings) > before else None
            if method is not None:
                # (a method's warnings name the method: "In mean.default("a") :")
                self.warnings[before:] = [(method_call(e, method) if c is e else c, m) for c, m in self.warnings[before:]]

    def _flag(self, v, which, op, call):
        """&&'s and ||'s operand as True, False or None (NA), with R's errors."""
        if isinstance(v, RVector) and v.type in ("logical", "integer", "double"):
            if len(v.data) > 1:
                raise RError("'length = %d' in coercion to 'logical(1)'" % len(v.data), call)
            if len(v.data) == 0:
                raise NotSupported("a zero-length operand of %s" % op)
            x = v.data[0]
            if x is None or x != x:
                return None
            return bool(x)
        if which == "x":
            raise RError("invalid 'x' type in 'x %s y'" % op, call)
        raise NotSupported("this type as the second operand of %s" % op)


def _control_arg(call, index):
    arg = call.args[index][1]
    if arg is MISSING:
        raise RError("argument is missing, with no default")
    return arg


def _function_call(call):
    """call, function(formals) body, with the arguments R gives a user's function bound to `function`: the formals
    (R's pairlist, NULL if there are none: the evaluator's Formals case), the body, and its srcref, which Rscript leaves
    NULL (R 4.5.3: with `function` <- function(a, b) 42, function(x) x is "Error in function(x) x : unused argument
    (NULL)").  It deparses as call does (fmt)."""
    if len(call.args) != 2 or type(call.args[0][1]) is not Formals:
        return call
    return Lang(call.fn, call.args + [(None, NULL)])


def _missing_error(name, got=False):
    """The error of a missing argument; got: looked up as a function or by get() (R 4.5.3, lang-get-missing)."""
    err = RError('argument "%s" is missing, with no default' % name)
    if got:
        err.kind = ("getMissingError", "missingArgError", "error", "condition")
    return err


def _dot_index(name):
    if name.startswith("..") and name[2:].isascii() and name[2:].isdigit():
        # Dots indices beyond the integer range are ordinary symbols.
        digits = name[2:].lstrip("0")
        if len(digits) < 10 or len(digits) == 10 and digits <= "2147483647":
            return int(digits or "0")
    return None


def _condition(v, call):
    if v is NULL or isinstance(v, (RVector, RList, RExpr)) and len(v) == 0:
        raise RError("argument is of length zero", call)
    if (isinstance(v, (RVector, RList, RExpr)) and len(v) > 1) or (isinstance(v, Lang) and v.args):
        raise RError("the condition has length > 1", call)
    if isinstance(v, RVector):
        value = v.data[0]
        if v.type == "logical" and value is None:
            raise RError("missing value where TRUE/FALSE needed", call)
        if value is not None and value == value:
            if v.type != "character":
                return bool(value)
            if value in ("TRUE", "T", "true", "True"):
                return True
            if value in ("FALSE", "F", "false", "False"):
                return False
    raise RError("argument is not interpretable as logical", call)


def _for_items(v, call):
    from .factors import is_factor, levels_of
    if v is NULL:
        return iter(())
    if isinstance(v, (RList, RExpr)):
        return iter(v.data)
    if isinstance(v, RVector):
        if is_factor(v):
            levels = levels_of(v)
            return (_for_factor_item(code, levels) for code in v.data)
        return (RVector(v.type, [item]) for item in v.data)
    raise RError("invalid for() loop sequence", call)


def _for_factor_item(code, levels):
    if code is None:
        return chr_([None])
    if not isinstance(code, int) or not 1 <= code <= len(levels):
        raise NotSupported("for over a malformed factor")
    return chr_([levels[code - 1]])


def _method_of(e):
    """The method R's function dispatches to for this builtin call (base.METHODS), or None."""
    from .base import METHODS
    fn = getattr(e, "fn", None)
    frames = METHODS.get(getattr(fn, "name", None))
    return frames[-1] if frames else None


class Shortened(str):
    """A frame of a "Calls:" line that the code raising the error has already shortened as R does,
    "outermost ... inner", standing for the frames between them, which it knew (_calls_line).  A function's own
    name may hold " ... " too (`a ... b`), and is a single frame."""
    __slots__ = ()


class _AliasCall(ShownCall):
    """A builtin's call whose caller named it otherwise, as R's sys.call() names it: through another name (r <-
    read.csv; r(text = "")), as an apply's FUN (lapply(1, lapply, f)), or by a function value rather than a name
    (do.call(lapply, ...), Map's and mapply's f).  The builtin's own call, with alias, the name R writes for the
    builtin's frame on the "Calls:" line ("r", "FUN", "<Anonymous>"), and shown, the call its caller made, which
    an error's header names (r(text = ""), FUN(X[[i]], ...)), or None for the builtin's own call (R 4.5.3, a
    black box: "Calls: r -> read.table", "Calls: lapply -> FUN -> FUN", "Calls: do.call -> <Anonymous> -> FUN",
    d <- do.call; d("g", 1) is "Error in d("g", 1) : second argument must be a list")."""
    __slots__ = ("alias", "values")

    def __init__(self, name, args, alias, shown=None, values=False):
        ShownCall.__init__(self, sym(name), args, shown)
        # (values: do.call()'s, a ValuesCall)
        self.alias, self.values = alias, values

    @property
    def written(self):
        """the call as written, which R names in a warning (R 4.5.3: g <- mean; g(as.integer("a")) warns in
        g(as.integer("a"))), or the builtin's own call when its caller made none (frame_call, _warning_call)"""
        return self if self.shown is None else self.shown


def _named_call(name, call):
    """call, which reached builtin `name`, as the builtin's own call named as its caller named it (_AliasCall)."""
    if isinstance(call, ShownCall):
        alias, shown = call.shown.fn.name, call.shown
    elif isinstance(call.fn, Sym):
        alias, shown = call.fn.name, call
    else:
        # (a call do.call() makes with the function itself shows its code, which Rill has not: errors._error_text)
        alias, shown = "<Anonymous>", call if isinstance(call, ValuesCall) else None
    if alias == name and shown is call:
        return Lang(sym(name), call.args)
    return _AliasCall(name, call.args, alias, shown, isinstance(call, ValuesCall))


def _aliased(e, names):
    """names, a builtin's frames, with the builtin's own first one named as its call was (_AliasCall)."""
    alias = getattr(e, "alias", None)
    if alias is None or not names or names[0] != e.fn.name:
        return names
    return type(names)([alias, *names[1:]]) if isinstance(names, (list, tuple)) else names


def _regmatches(sess, st):
    """Whether a replacement's current step calls regmatches or `regmatches<-`, under whatever name (replace.py's _enter
    has looked it up; Session._replace takes only functions under their own)."""
    what, k = st["cur"]
    if "written" not in st:
        return st["levels"][k].fn.name == "regmatches"
    return st["getter"] == "regmatches" if what == "get" else st["setter"] is sess.builtins["regmatches<-"]


def _pending(sess, st):
    """The arguments of a replacement's current step (Session._replace, replace.py) in the order they are evaluated."""
    what, k = st["cur"]
    lv = st["levels"][k]
    if _regmatches(sess, st):
        from .textfns import target_order
        written = st["written"][k] if "written" in st else lv.args
        return target_order(sess, lv.args, written, st["objs"][k], st["new"] if what == "set" else None,
                            lv.fn.name)
    return list(range(1, len(lv.args)))


class _FileOrder(list):
    """The order of the arguments of a file function, regmatches or `regmatches<-`, looked at again after each
    (next_arguments in conns.py and textfns.py)."""
    __slots__ = ()


def _argument_order(name, sig, plan, count):
    """The actuals to force, in evaluation order, for both direct and forwarded calls."""
    order = list(range(count))
    if plan is not None:
        if name in LAZY_DOTS:
            # (seq forces its first argument, whichever that is, to choose its method: R 4.5.3)
            order = [j for j in order if plan[j] is not None or not j and name == "seq"]
        if name in LAZY_FORMALS:
            order = [j for j in order if plan[j] not in LAZY_FORMALS[name]]
        if name in FORMAL_ORDER and count > 1:
            fs = sig.formals
            # stop and warning check a lone argument for a condition before forcing their
            # flags. With several arguments they force the flags before the dots.
            if name in ("stop", "warning") and plan.count(None) > 1:
                # (stop forces its domain last: R 4.5.3)
                fs = ("call.", "...", "domain") if name == "stop" else (*fs[1:], "...")
            order.sort(key=lambda j: fs.index(plan[j] or "..."))
        if name in FILE_ORDER:
            fs = FILE_ORDER[name]
            if name == "scan":
                # (R 4.5.3: n and nmax together are an error before any argument runs; text and the encodings run only
                # where they are used; what comes before the input where n is counted in it)
                if "n" in plan and "nmax" in plan:
                    return []
                unused = ("text",) if "file" in plan else ("fileEncoding", "encoding")
                order = [j for j in order if plan[j] not in unused]
                if "n" in plan:
                    fs = ("na.strings", "n", "what") + tuple(f for f in fs[2:] if f != "what")
            order = _FileOrder(sorted(order, key=lambda j: fs.index(plan[j]) if plan[j] in fs else len(fs)))
        if name in SPREAD_ORDER:
            fs = SPREAD_ORDER[name]
            order = [j for j in order if plan[j] is not None and not (plan[j] == "na.rm" and "use" in plan) and not (
                # (y isn't read when x, which var reads first, is missing)
                name == "var" and "x" not in plan and plan[j] == "y")]
            order = _FileOrder(sorted(order, key=lambda j: fs.index(plan[j])))
        if name in TEXT_ORDER:
            order.sort(key=lambda j: TEXT_ORDER[name].index(plan[j]))
            for formal in sig.required:
                if formal not in plan:
                    # (those after a missing one never run: strsplit(fixed = {cat("f"); TRUE}, "a") prints nothing)
                    at = TEXT_ORDER[name].index(formal)
                    order = [j for j in order if TEXT_ORDER[name].index(plan[j]) < at]
            if name in ("regmatches", "regmatches<-"):
                order = _FileOrder(order)
        if name in FORMULA_DRAWN:
            # (x comes first, whatever its place in the call: graphics/test_12 points-x-first)
            order.sort(key=lambda j: plan[j] != "x")
        if name == "setNames":
            # (R 4.5.3's setNames forces nm before object, its default: set.seed(42); setNames(runif(1), runif(1))
            # names the second draw with the first)
            order.sort(key=lambda j: plan[j] != "nm")
        if name == "list2env":
            # (R 4.5.3's list2env forces envir first, then hash, parent and size only for new.env() when envir is
            # NULL, then x: the evaluator forces envir, and the builtin the others, #16133, #16642)
            order = [j for j in order if plan[j] == "envir"]
        if name == "rm" and "envir" in plan:
            # (R 4.5.3's rm forces pos only through envir's default: rm(z, pos = {x <- 1; 1}, envir = e) leaves x
            # alone, #16133)
            order = [j for j in order if plan[j] != "pos"]
        if name == "cut" and "breaks" not in plan:
            # (R 4.5.3's cut.default forces only x before its missing breaks is an error:
            # cut(1:3, labels = print("L")) prints nothing)
            order = [j for j in order if plan[j] == "x"]
    return order


def _first_later(sig, formal):
    """Whether the argument to be evaluated first, matched to formal (None: `...`), isn't a closure's first formal."""
    formals = getattr(sig, "formals", None)
    return bool(formals) and formal != (None if formals[0] == "..." else formals[0])


def _in_call_order(e, order, done):
    """The arguments evaluated in `order`, back in the call's order, those not evaluated as LazyArg."""
    at = {j: n for n, j in enumerate(order)}
    return [done[at[j]] if j in at else (e.args[j][0], LazyArg(e.args[j][1])) for j in range(len(e.args))]


def _named(done, plan):
    """The evaluated arguments, each under the formal it matched (args.match), or its own name where it went to
    `...`: what a builtin reads."""
    if plan is None:
        return done
    return [(plan[j] if plan[j] is not None else name, v) for j, (name, v) in enumerate(done)]


def is_language(v):
    return v is MISSING or isinstance(v, (Lang, Sym, Formals, Placeholder, RExpr))


def as_name(v):
    return chr_([v.name]) if isinstance(v, Sym) else v


_ARRAY_OPS = frozenset(("+", "-", "*", "/", "^", "%%", "%/%", "==", "!=", "<", ">", "<=", ">=", "&", "|"))
_ARRAY_GUARDED = _ARRAY_OPS
# (the operators whose number of arguments language.wrong_count() checks)
# (what takes a Date's summary made of text, checked beside R with some 2,000 calls: as any argument, or as the first
# only; the functions of patterns have it as their text: "s5-date-text-uses")
_TAKES_DATE_TEXT = frozenset((
    "+ - * / ^ %% == != < > <= >= paste paste0 cat list c max sum prod identical message sprintf [ attr inherits "
    "print length names class typeof is.na as.numeric as.double as.integer is.numeric format invisible is.null "
    "dim seq_along").split())
_TAKES_DATE_TEXT_FIRST = frozenset((
    "round unlist rev nchar is.character is.list is.vector mode storage.mode unique anyNA setNames months "
    "weekdays as.Date rep rep_len writeLines startsWith endsWith as.logical is.factor duplicated $ identity mean "
    "is.logical is.double is.integer is.complex is.function is.data.frame is.matrix is.array nrow ncol NROW NCOL "
    "nlevels levels is.nan is.finite as.complex oldClass isTRUE unname order strsplit is.environment <- unclass "
    "switch rownames colnames dimnames do.call formatC").split())
_DATE_TEXT_PLACE = {"gsub": 2, "sub": 2, "grepl": 1, "grep": 1, "chartr": 2}


def check_date_text(name, args):
    """Refuses a function not checked with a Date's summary made of text: never a host error."""
    at = [i for i, (_, u) in enumerate(args) if type(u) is RVector and u.type == "character" and has_class(u, "Date")]
    if name in _TAKES_DATE_TEXT:
        # (c() of Dates is of numbers, and a factor comes before the Date in an operator's error)
        fine = not (name == "c" and has_class(args[0][1], "Date") or len(args) == 2 and
                    any(isinstance(u, RVector) and u.attrs and "levels" in u.attrs for _, u in args) and
                    name in ("+", "-", "*", "/", "^", "%%"))
    else:
        fine = at == [_DATE_TEXT_PLACE.get(name, 0)] and (name in _TAKES_DATE_TEXT_FIRST or name in _DATE_TEXT_PLACE)
        if fine and name in ("round", "rep_len") and len(args) > 1:
            fine = isinstance(args[1][1], RVector) and len(args[1][1].data) > 0
    if not fine:
        raise NotSupported("%s() of this summary of a Date" % (name or "this call"))
    if name == "-" and len(args) == 2 and all(has_class(u, "Date") for _, u in args):
        raise RError("non-numeric argument to binary operator", PLAIN)


_COUNTED = frozenset(("+", "-", "*", "/", "^", "%%", "%/%", "==", "!=", "<", ">", "<=", ">=", "&", "|", "%*%", "%in%"))


def _is_plain_array(v):
    """An array of one dimension or of three and more without a class."""
    return (type(v) is RVector and bool(v.attrs) and "dim" in v.attrs and len(v.attrs["dim"].data) != 2
            and "class" not in v.attrs)


def _dollar_name(a):
    """The name in x$name: a symbol's, or a string's (x$"name")."""
    if isinstance(a, Sym):
        return a.name
    if isinstance(a, RVector) and a.type == "character" and len(a.data) == 1 and a.data[0] is not None:
        return a.data[0]
    return None
