"""Rill's evaluator (design/rill.md §4, §8).

It evaluates constants, symbols, assignment, special forms and calls
of builtins and closures.  It walks the tree with
an explicit continuation stack, never host recursion, and counts nested
calls against `options(expressions)` (5000), as R does (rill-tests/parse/
test_4.R, test_5.R).

Errors are RError (R's message and, if R names one, the call); a
construct A1.1 doesn't evaluate yet is NotSupported, Rill's own message.
Nothing here catches Stop (KeyboardInterrupt) or any exception it doesn't
name (design §8.1).
"""

from .values import MISSING, NULL, Formals, Lang, Placeholder, RBuiltin, RClosure, RList, ShownCall, Sym, RVector, SpecialFrame, chr_, has_class, lgl, sym, written_args

NESTED_TOO_DEEPLY = "evaluation nested too deeply: infinite recursion / options(expressions=)?"
LOOP_FRAMES = ("for_body", "while_body", "while_condition", "repeat_body")
# the calls a model frame's variable may not make: R evaluates it in an environment of data's columns, so its
# assignments, loop variables and workspace calls stay there (R 4.5.3: y ~ I({ for (i in 1:2) x; x + i }) leaves a
# global i alone, and exists("x") sees data's x); Rill evaluates it over the global environment
DATA_LOCAL_CALLS = frozenset(("<-", "=", "<<-", "for", "while", "repeat", "assign", "rm", "exists", "ls", "get",
                              "get0", "mget", "environment", "local", "eval", "evalq"))
CONTROL_ARITY = {"for": 3, "while": 2, "repeat": 1, "break": 0, "next": 0}
# the calls _enter evaluates as syntax, which R looks up like any other function: a user's function of one of these
# names is called instead (R 4.5.3: f <- function() { return <- function(x) 42; return(1); 2 }; f() is 2), and a
# binding that isn't a function is skipped (return <- 5 leaves return(1) alone).  Session.shadowed holds the ones
# bound anywhere but base, so a call of one bound nowhere stays on the fast path after one set test.
SYNTAX_CALLS = frozenset(("function", "return", "if", "for", "while", "repeat", "break", "next", "switch", "quote",
                          "~", "<-", "=", "<<-", "(", "{", "&&", "||"))
# R's function kinds where FORMALS describes argument matching without describing the call context.
PRIMITIVES_WITH_CLOSURE_MATCHING = {"all", "any", "crossprod", "list", "log", "max", "min", "prod", "range",
                                    "rep", "round", "signif", "sum", "tcrossprod"}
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
FORMAL_ORDER = {"warning", "outer", "%o%", "array", "matrix", "runif", "rnorm", "gl"} | _T_F_DISTRIBUTIONS
# (help, ?, example, demo, help.start, help.search: soft refusals, helpstub.py; each reads its arguments unevaluated and
# takes an empty one, help(, package = "stats") or help(mean, ), as R 4.5.3 does, and the session goes on. `??` is
# not one: R has no function of that name, ??x is ? of ?x)
HELP_FORMS = {"help", "?", "example", "demo", "help.start", "help.search"}
# (array(, 2) is array(NA, 2), setNames(, x) is setNames(x, x), and subset(d, , b) leaves the condition out: R 4.5.3)
EMPTY_ARGS = {"[", "outer", "%o%", "list", "library", "require", "array", "setNames", "subset"} | _T_F_DISTRIBUTIONS | HELP_FORMS
# builtins (closures in R) whose `...` R forces only when the body passes them on: they reach the builtin
# unevaluated, as LazyArg, and it evaluates each when R would (outer(1, 1, "nosuch", bad = unknownExtra) is the
# lookup's error)
# (sample and sample.int force their arguments in R's order, which depends on the population: rng.py)
CALLBACK_DOTS = {"apply", "lapply", "sapply", "vapply", "eapply", "assign", "get", "get0", "exists", "ls", "sample", "sample.int"}
LAZY_DOTS = {"outer", "rm", "with", "transform", "subset", "det", "aggregate", "plot"} | CALLBACK_DOTS
# builtins that read every argument unevaluated, as LazyArg, under the formal it matched (library(pkg) names its
# package by its symbol; packages.py)
UNEVALUATED = {"attach", "detach", "library", "require", "suppressPackageStartupMessages", "suppressWarnings", "warnings",
               "curve", "data", "local", "delayedAssign",
               # (colSums and the rest force x, then dims, then na.rm, as R's closures do: rowcol.py)
               "colSums", "colMeans", "rowSums", "rowMeans", "stopifnot", "message", "try", "identical"} | HELP_FORMS
UNFORCED = object()
EMPTY_DOT = object()


class _Frame:
    """A closure invocation. The lexical parent can outlive its invocation.  unformal: the formals rm() took out,
    which, bound again, are new bindings in R's order of the frame's names (envs.order)."""
    __slots__ = ("parent", "bindings", "missing", "dots", "exits", "closure", "call", "via_recall", "unformal",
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


class EnvFrame:
    """An environment new.env(), local(), list2env() or as.environment() made (envs.py), in _Frame's shape: its
    bindings and parent (a frame, None for the global environment, or a SpecialFrame).  size is R's hash table
    size, None for an environment that isn't hashed; removed, whether rm() has taken a binding out (which the order
    of a hashed one's names then depends on)."""
    __slots__ = ("parent", "bindings", "missing", "dots", "exits", "closure", "call", "via_recall", "size", "removed")

    def __init__(self, parent, size):
        self.parent = parent
        self.bindings = {}
        self.missing = set()
        self.dots = None
        self.exits = []
        self.closure = None
        self.call = None
        self.via_recall = False
        self.size = size
        self.removed = False


# (the search for a function, resumed past the global environment: packages and base are left)
_PAST_GLOBAL = object()


class _Promise:
    """An expression in its original environment, forced at most once successfully."""
    __slots__ = ("expr", "env", "value", "forcing", "interrupted")

    def __init__(self, expr, env):
        self.expr = expr
        self.env = env
        self.value = UNFORCED
        self.forcing = self.interrupted = False


class _Method:
    """A method to enter as UseMethod() or NextMethod() does (s3.py): the function, the call that names it, the
    generic's arguments (promises), and what NextMethod() needs from it: the generic, the classes from this method's
    on ([] for a default) and the frame methods are looked for from.  via: the frames of a builtin generic it was
    called from, on an error's "Calls:" line; visible: its value prints even when it is invisible, as a primitive's
    does.  generic None: no method, but a user's own replacement function (Session._replace)."""
    __slots__ = ("target", "call", "actuals", "generic", "classes", "frame", "via", "visible")

    def __init__(self, target, call, actuals, generic, classes, frame, via=(), visible=False):
        self.target, self.call, self.actuals, self.generic = target, call, actuals, generic
        self.classes, self.frame, self.via, self.visible = classes, frame, via, visible


class _DefaultCall(ShownCall):
    """A call of a builtin as a generic's default method: it doesn't look for a method of the user's again."""
    __slots__ = ()


class _Unmatched:
    """In a builtin's place when its arguments aren't its own to match (err) but may be a user's method's, once all of
    them are evaluated, as a primitive's are: no method, and err is raised."""
    __slots__ = ("err",)

    def __init__(self, err):
        self.err = err

    def __call__(self, sess, call, args):
        raise self.err


class _ReturnJump(Exception):
    def __init__(self, frame, value, visible):
        self.frame = frame
        self.value = value
        self.visible = visible


class _Literal:
    """A value in an evaluator-generated call, including values that are also syntax."""
    __slots__ = ("value",)

    def __init__(self, value):
        self.value = value


class ValuesCall(Lang):
    """A call a builtin makes whose values R shows as they are: do.call()'s (R 4.5.3: f <- function(x)
    match.call(); do.call(f, list(1)) is (function(x) match.call())(x = 1)); other builtins' calls show R's own
    code's expressions (lapply's FUN(x = X[[i]])), which Rill doesn't make."""
    __slots__ = ()


class _InEnvironment:
    __slots__ = ("expr", "frame", "returns")

    def __init__(self, expr, frame, returns=False):
        self.expr = expr
        self.frame = frame
        self.returns = returns


class _Catching:
    """expr evaluated with an R error in it caught (a builtin's own handler, no R function: try()): the evaluator
    returns a Caught for the error instead of raising it (Callback.catching)."""
    __slots__ = ("expr",)

    def __init__(self, expr):
        self.expr = expr


class Caught:
    """The error a _Catching expression raised (its message and call), as its value."""
    __slots__ = ("message", "call")

    def __init__(self, message, call):
        self.message = message
        self.call = call


_CATCH = object()


class _ErrorCondition:
    """An R error as tryCatch()'s handler gets it: its message and its call (None when it has none)."""
    __slots__ = ("message", "call")

    def __init__(self, message, call=None):
        self.message = message
        self.call = call


class Callback:
    """A builtin's suspended work, yielding calls to the evaluator's trampoline.  frame_call: for a builtin that is a
    closure in R (library, require), the call of the innermost frame what its yields evaluate run under: a stop() or
    a call-less warning in them names it; frame_names, its frames on an error's "Calls:" line (frame_call's own
    function's name by default, an empty tuple for hidden frames)."""
    __slots__ = ("steps", "preserve_visibility", "frame_call", "frame_names")

    def __init__(self, steps, preserve_visibility=False, frame_call=None, frame_names=None):
        self.steps = steps
        self.preserve_visibility = preserve_visibility
        self.frame_call = frame_call
        self.frame_names = frame_names

    @staticmethod
    def call(target, args, shown=None, values=False):
        """target applied to args; shown, the call R's own code makes instead, which names it (ShownCall); values,
        a call R shows with its values (ValuesCall, do.call's)."""
        args = [(tag, value if isinstance(value, _Promise) or value is MISSING else _Literal(value))
                for tag, value in args]
        if values:
            return ValuesCall(target, args)
        return Lang(target, args) if shown is None else ShownCall(target, args, shown)

    @staticmethod
    def in_environment(expr, env, returns=False):
        """expr evaluated in env.  With returns, a return() evaluated in env itself ends it with its value, as R's
        eval() and local() catch one (R 4.5.3: local({return(2); 3}) is 2)."""
        f = env.frame
        while f is not None:
            if isinstance(f, SpecialFrame):
                # (Rill's lookup ends at the global environment and what is attached to it)
                raise NotSupported("evaluating in an environment whose parents end at base or the empty environment")
            f = f.parent
        return _InEnvironment(expr, env.frame, returns)

    @staticmethod
    def catching(expr):
        """expr evaluated with an R error in it caught: its value, or a Caught (try())."""
        return _Catching(expr)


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
        self.contextualized = False
        # (options(scipen) when the evaluator first saw it: R writes "Error in <call> :" before on.exit runs)
        self.scipen = None


class NotSupported(Exception):
    """Something Rill doesn't evaluate yet; its message is Rill's, not R's."""

    def __init__(self, what):
        Exception.__init__(self, what)
        self.what = what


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


def _later(name):
    """For a name R has and Rill doesn't implement yet, the note that says so."""
    from .r_names import NAMES
    return " (R has it: not implemented in Sagebrush yet)" if name in NAMES else ""


class Session:
    """One Rill session: its global variables, options and pending warnings."""

    def __init__(self, write_out, write_err):
        from . import base
        self.globals = {}
        self.builtins = base.BUILTINS
        self.values = base.VALUES
        self.preflight = base.PREFLIGHT
        self.formals = base.FORMALS
        # (packages.py: the packages library() attached, newest first; the loaded ones' exports; their S3 methods)
        self.attached = []
        self.namespaces = {}
        self.s3_methods = {}
        # (the value a print.default() of the user's NextMethod() shows: its print method isn't looked for again)
        self.printed_default = None
        self.suppress_startup = 0       # (suppressPackageStartupMessages() running: packages.py)
        self.options = {"expressions": 5000, "digits": 7, "scipen": 0, "width": 80, "max.print": 99999, "OutDec": ".",
                        "show.signif.stars": True, "show.coef.Pvalues": True, "useFancyQuotes": True}
        self.suppress_warnings = 0
        self.last_warnings = []
        self.warnings = []      # (call or None, message), printed after the statement
        self.write_out = write_out
        self.write_err = write_err
        self.visible = True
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
        # (the evaluator depth, len(stacks), at which each closure-in-R builtin's body began, innermost last)
        self._bodies = []
        # (the SYNTAX_CALLS names ever bound outside base, in any frame, with() environment or the global one)
        self.shadowed = set()

    def note_bindings(self, names):
        """Record that names were bound outside base (SYNTAX_CALLS)."""
        if not SYNTAX_CALLS.isdisjoint(names):
            self.shadowed.update(SYNTAX_CALLS.intersection(names))

    def warn(self, message, call=None, *, caller=None):
        """caller is warning()'s call. flag, or None for a builtin's own diagnostic."""
        if self.suppress_warnings:
            return
        if caller is not False and call is None and self.scopes:
            from .withdata import warning_call
            call = warning_call(self)
        if caller is not False and call is None:
            call = self._context_call(explicit=caller)
        # R 4.5.3 drops a split character in warning(). Builtin diagnostics
        # (e.g. sprintf) fill its remaining bytes with the start of the suffix.
        if len(message) > 250 and len(message.encode("utf-8")) > 1000:
            kept = message.encode("utf-8")[:1000].decode("utf-8", "ignore")
            cut = 1000 - len(kept.encode("utf-8")) if caller is None else 0
            message = kept + " [... truncated]"[:cut] + " [... truncated]"
        self.warnings.append((call, message))

    def _bind_scoped(self, name, val, superassign=False):
        """Assign name: in the innermost with() environment if there is one, else the global environment.  <<-
        searches from the parent of the current one (with()'s enclosing data, then the global environment), and
        past those R's locked base bindings (_superassign_check)."""
        if name in SYNTAX_CALLS:
            self.shadowed.add(name)
        if not superassign:
            (self.scopes[-1][0] if self.scopes else self.globals)[name] = val
            return
        for scope, _ in reversed(self.scopes[:-1]):
            if name in scope:
                scope[name] = val
                return
        if not (self.scopes and name in self.globals):
            self._superassign_check(name)
        self.globals[name] = val

    def _superassign_check(self, name):
        """x <<- v at top level searches the global environment's parents (the attached packages and base), never
        the global environment itself: a name bound there is locked, R 4.5.3's "cannot change value of locked
        binding for 'pi'" (sum <- 2; sum <<- 3 too); any other name is assigned in the global environment.  A
        name starting with "." may be one of base's internals, which Rill doesn't list: refused."""
        from .r_names import NAMES
        if name in NAMES or name in DATASETS or name in self.values or name in self.builtins:
            raise RError("cannot change value of locked binding for '%s'" % name)
        if name.startswith("."):
            raise NotSupported("<<- to a name starting with '.'")

    # ---------------------------------------------------------------- lookup

    def _bindings(self, frame):
        return self.globals if frame is None else frame.bindings

    def _assignment_frame(self, name, superassign):
        frame = self.frame
        if superassign:
            if frame is not None:
                frame = frame.parent
                while frame is not None and name not in frame.bindings:
                    frame = frame.parent
            if frame is None and (self.frame is None or name not in self.globals):
                self._superassign_check(name)
        return frame

    def _store(self, name, value, superassign=False):
        if self.scopes:
            self._bind_scoped(name, value, superassign)
            return
        self._bind(self._assignment_frame(name, superassign), name, value)

    def _bind(self, frame, name, value):
        if name in SYNTAX_CALLS:
            self.shadowed.add(name)
        if frame is None and self.scopes:
            self.scopes[-1][0][name] = value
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
            # (what UseMethod() leaves in its method's frame, s3.py)
            f = self.frame
            while f is not None and getattr(f, "s3", None) is None:
                f = getattr(f, "parent", None)
            if f is not None:
                if name == ".Generic":
                    return chr_([f.s3.generic])
                if not f.s3.classes:
                    raise NotSupported(".Class in a default method")
                return chr_(list(f.s3.classes))
        raise RError("object '%s' not found" % name + _later(name))

    def lookup(self, name):
        """A value for builtin operations that evaluate outside the continuation loop."""
        value = self._lookup(name)
        if value is MISSING:
            raise _missing_error(name)
        return self.evaluate(value) if isinstance(value, _Promise) else value

    def function(self, name, call):
        f = self.builtins.get(name)
        if f is None:
            raise RError('could not find function "%s"' % name + _later(name), call)
        return f

    # ---------------------------------------------------------------- evaluation

    def evaluate(self, expr):
        """expr's value; self.visible says whether the top level prints it."""
        konts = []
        mode, val = "eval", None
        depth0 = self.depth
        frame0 = self.frame
        self._eval_level += 1
        self.stacks.append(konts)
        try:
            while True:
                self.depth = depth0 + len(konts)
                try:
                    if mode == "eval":
                        e = expr
                        if isinstance(e, (RVector, RList, RClosure, RBuiltin)) or e is NULL:
                            val, self.visible, mode = e, True, "return"
                        elif isinstance(e, Sym):
                            val = self._lookup(e.name)
                            if val is MISSING:
                                raise _missing_error(e.name)
                            if isinstance(val, _Promise):
                                expr = val
                            else:
                                self.visible, mode = True, "return"
                        elif isinstance(e, _Promise):
                            if e.value is not UNFORCED:
                                val, self.visible, mode = e.value, True, "return"
                            else:
                                if self.depth >= self.options["expressions"]:
                                    raise RError(NESTED_TOO_DEEPLY)
                                if e.forcing:
                                    raise RError("promise already under evaluation: recursive default argument reference or earlier problems?")
                                if e.interrupted:
                                    self.warn("restarting interrupted promise evaluation")
                                e.forcing = True
                                konts.append(("promise", e, self.frame))
                                self.depth += 1
                                self.frame, expr = e.env, e.expr
                        elif isinstance(e, _Literal):
                            val, self.visible, mode = e.value, True, "return"
                        elif isinstance(e, _Catching):
                            konts.append(("catching",))
                            self.depth += 1
                            expr = e.expr
                        elif isinstance(e, _InEnvironment):
                            konts.append(("environment", self.frame, self.scopes, self.data_columns,
                                          e.frame if e.returns else UNFORCED))
                            self.scopes, self.data_columns = [], None
                            self.frame, expr = e.frame, e.expr
                        elif isinstance(e, Lang):
                            mode, expr, val = self._enter(e, konts, False)
                        elif isinstance(e, _Method):
                            if e.visible:
                                konts.append(("paren", None))
                                self.depth += 1
                            if isinstance(e.target, RClosure):
                                mode, expr, val = self._enter_closure(e.target, e.call, konts, method=e)
                            else:
                                # (the generic's own builtin, its default; or another the user bound to the
                                # method's name, c.foo <- rev, which is called as itself)
                                name = e.target.name
                                own = name == e.generic
                                # (R names `[`'s own error in a NextMethod() `[.default`(f, 4))
                                shown = values_call(name + ".default" if own and name in ("[", "[[") else name,
                                                    call_args(e.call))
                                mode, expr, val = self._enter_builtin(name, (_DefaultCall if own else ShownCall)(
                                    sym(name), e.actuals, shown), konts)
                        elif e is MISSING:
                            # (an empty index, as in x[]: `[` reads it as all of x)
                            val, self.visible, mode = e, True, "return"
                        elif e is EMPTY_DOT:
                            raise RError("argument is missing, with no default")
                        elif isinstance(e, Formals):
                            # (a user's `function` forcing its first argument, _function_call: R's pairlist, NULL
                            # when there are no formals)
                            if e.items:
                                raise NotSupported("a function's formal arguments as a value (a pairlist)")
                            val, self.visible, mode = NULL, True, "return"
                        else:
                            raise NotSupported("evaluating this kind of value")
                        continue
                    if not konts:
                        return val
                    k = konts.pop()
                    kind = k[0]
                    if kind == "promise":
                        _, promise, self.frame = k
                        promise.value, promise.forcing = val, False
                    elif kind == "environment":
                        self.frame, self.scopes, self.data_columns = k[1:4]
                    elif kind == "closure":
                        _, frame, caller = k
                        exits, frame.exits = iter(frame.exits), []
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
                        raise _ReturnJump(self.frame, val, self.visible)
                    elif kind == "error_handler":
                        _, expr = k
                        if not isinstance(val, (RClosure, RBuiltin)):
                            raise NotSupported("tryCatch with a non-function handler")
                        konts.append(("catch_error", val))
                        mode = "eval"
                        continue
                    elif kind == "catch_error":
                        pass
                    elif kind == "catching":
                        self.depth -= 1
                    elif kind == "if":
                        _, e = k
                        index = 1 if _condition(val, e) else 2
                        if index >= len(e.args):
                            val, self.visible = NULL, index == 1
                        else:
                            konts.append(("branch",))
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
                    elif kind == "branch":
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
                            raise RError("argument %d is empty" % i, e)
                        done.append((e.args[order[i - 1]][0], val))
                        if (i == 1 and getattr(val, "attrs", None) and type(e) is not _DefaultCall
                                and type(f) is not _Unmatched):
                            # (a user's own method of [, mean, print, ... is called before the other arguments are
                            # evaluated, R 4.5.3: mean(f, stop("e")) with mean.foo <- function(x, ...) 1 is 1)
                            from .values import user_marked
                            if user_marked(val):
                                from .s3 import lazy_method
                                method = lazy_method(self, e.fn.name, e, order[0], val)
                                if method is not None:
                                    mode, expr, val = "eval", method, None
                                    continue
                        if i < len(order):
                            konts.append(("args", e, f, done, i + 1, plan, order))
                            expr, mode = self._arg(e, order[i]), "eval"
                            continue
                        if order != list(range(len(e.args))):
                            done = _in_call_order(e, order, done)
                        try:
                            val = self._apply(f, e, self._call_values(e.fn.name, done, plan))
                        except _LoopJump as jump:
                            closure, sequence, _, uncalled = jump.state or (None, False, False, False)
                            state = (closure or e, sequence, True, uncalled)
                            mode, expr, val = self._loop_jump(jump.call, konts, jump.scope, state)
                            continue
                        if isinstance(val, Callback):
                            mode, expr, val = self._resume(val, None, konts)
                            continue
                    elif kind == "method_or":
                        _, name, e, err, at = k
                        from .s3 import lazy_method
                        method = lazy_method(self, name, e, at, val)
                        if method is None:
                            if isinstance(err, RError):
                                _as_method(e, err)
                                _alias_frames(e, err)
                            raise err
                        mode, expr, val = "eval", method, None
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
                    for i in range(len(konts) - 1, -1, -1):
                        k = konts[i]
                        if (k[0] in ("closure", "closure_exit") and k[1] is jump.frame
                                or k[0] == "environment" and k[4] is jump.frame):
                            mode, expr, val = self._transfer(jump, i, None, konts)
                            break
                    else:
                        if self._eval_level == 1:
                            raise RError("no function to return from, jumping to top level")
                        raise
                except (RError, RecursionError) as err:
                    if isinstance(err, RecursionError):
                        # (Python's stack ran out in a nested evaluation: R's own error, which tryCatch() catches)
                        err = RError(NESTED_TOO_DEEPLY)
                    if self.scopes:
                        err.pending = tuple(k[1] for k in konts if k[0] == "args") + (getattr(err, "pending", None) or ())
                    if not err.contextualized:
                        self._call_context(err, konts)
                    stop, handler = 0, None
                    for i in range(len(konts) - 1, -1, -1):
                        k = konts[i]
                        if k[0] == "catch_error":
                            stop, handler = i, k[1]
                            break
                        if k[0] == "catching":
                            stop, handler = i + 1, _CATCH
                            break
                    mode, expr, val = self._transfer(err, stop, handler, konts)
        finally:
            self._discard(konts, 0)
            self.frame = frame0
            self.depth = depth0
            self._eval_level -= 1
            self.stacks.pop()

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
                # (inside with()'s data the promise is forced in its own environment, without the data's names, which
                # come back for the call's arguments: delayedAssign("sum", prod); with(list(x = 1:4), sum(x)) is 24,
                # R 4.5.3, #16133)
                konts.append(("find_function", call, _PAST_GLOBAL if owner is None else owner.parent, syntax))
                if self.scopes or self.data_columns is not None:
                    konts.append(("environment", self.frame, self.scopes, self.data_columns, UNFORCED))
                    self.scopes, self.data_columns = [], None
                return "eval", candidate, None
            if owner is None:
                break
            frame = owner.parent
            if candidate is MISSING:
                raise _missing_error(name)
        # (an attached package's function comes before base's, and before base's special forms: packages.py)
        target = self.attached_function(name)
        if target is not None:
            return self._invoke(target, called, konts)
        if name in ("missing", "on.exit", "Recall", "ifelse", "tryCatch", "match.arg", "match.call", "UseMethod",
                    "NextMethod"):
            return self._closure_special(name, call, konts)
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
            promise, _ = self._binding(symbol, promise.env)
            if not isinstance(promise, _Promise):
                return promise is None and symbol == name

    def _invoke(self, target, call, konts):
        if isinstance(target, RClosure) and (self.scopes or self.data_columns is not None):
            raise NotSupported("a user closure called inside a data environment")
        if isinstance(target, RClosure):
            return self._enter_closure(target, call, konts)
        if isinstance(target, RBuiltin):
            if target.name == "ifelse":
                return self._closure_special(target.name, _named_call(target.name, call), konts)
            return self._enter_builtin(target.name, _named_call(target.name, call), konts)
        raise RError("attempt to apply non-function")

    def _enter_closure(self, closure, call, konts, recall=None, method=None):
        from .args import match
        from .mem import reserve
        if method is not None:
            actuals = method.actuals
        else:
            actuals = self._expand_dots(call.args if recall is None else recall.args)
        definition = closure.definition.args
        formals = definition[0][1].items
        with reserve(len(formals) + len(actuals), "list", extra_bytes=160 * (len(formals) + len(actuals))):
            matching_call = Lang(call.fn, [(tag, a.expr if isinstance(a, _Promise) else a) for tag, a in actuals])
            try:
                plan = match(matching_call, closure.signature, None, multiline=True)
            except RError as err:
                err.call = call
                if method is not None and method.via:
                    err.frames = list(method.via)
                raise
            actuals = [(tag, self._promise(arg)) for tag, arg in actuals]
            frame = _Frame(closure, call, recall is not None)
            frame.actuals, frame.plan = actuals, plan
            if method is not None and method.generic is not None:
                frame.s3 = method
            for name, default in formals:
                if name == "...":
                    frame.dots = []
                    continue
                frame.missing.add(name)
                frame.bindings[name] = MISSING if default is MISSING else _Promise(default, frame)
            for (tag, arg), name in zip(actuals, plan):
                if name is None:
                    frame.dots.append((tag, arg))
                elif arg is not MISSING:
                    frame.missing.remove(name)
                    frame.bindings[name] = arg
            if self.options.get("warnPartialMatchArgs"):
                for (tag, _), name in zip(actuals, plan):
                    if tag is not None and name is not None and tag != name:
                        self.warn("partial argument match of '%s' to '%s'" % (tag, name), call)
        konts.append(("closure", frame, self.frame))
        self.frame = frame
        return "eval", definition[1][1], None

    def _promise(self, arg):
        return arg if isinstance(arg, _Promise) or arg is MISSING else _Promise(arg, self.frame)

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
        if not dots:
            raise RError("the ... list contains fewer than %d element%s" % (index, "" if index == 1 else "s"))
        if not 0 < index <= len(dots):
            raise RError("the ... list contains fewer than %d element%s" % (index, "" if index == 1 else "s"))
        return dots[index - 1][1]

    def _expand_dots(self, args, builtin=False):
        from .mem import reserve
        occurrences = sum(isinstance(arg, Sym) and arg.name == "..." for _, arg in args)
        if not occurrences:
            return args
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

    def _is_missing(self, name, frame):
        if name in frame.missing:
            return True
        seen = set()
        while frame is not None and (frame, name) not in seen:
            seen.add((frame, name))
            if name == "...":
                return not frame.dots
            index = _dot_index(name)
            if index is not None:
                if frame.dots is None or index > len(frame.dots):
                    return True
                value = frame.dots[index - 1][1]
            else:
                value = frame.bindings.get(name)
            if value is MISSING:
                return True
            if name in frame.missing:
                return False
            if not isinstance(value, _Promise) or not isinstance(value.expr, Sym):
                return False
            name, frame = value.expr.name, value.env
        return frame is not None

    def _closure_special(self, name, call, konts):
        if name == "ifelse":
            from .apply import ifelse
            # (a closure in R: its arguments' errors and call-less warnings are under its call, R 4.5.3)
            return self._resume(Callback(ifelse(self, call), frame_call=getattr(call, "written", call),
                                         frame_names=("ifelse",)), None, konts)
        if name == "tryCatch":
            args = call.args
            vals = {tag or "expr": value for tag, value in args}
            if len(args) != 2 or set(vals) != {"expr", "error"} or vals["expr"] is MISSING:
                raise NotSupported("tryCatch outside the single error-handler form")
            konts.append(("error_handler", vals["expr"]))
            return "eval", vals["error"], None
        if name == "Recall":
            if isinstance(self.frame, EnvFrame):
                # (local()'s environment: R's error at top level, R 4.5.3, under Recall on the "Calls:" line; inside
                # a function, R's Recall finds that function, which Rill doesn't)
                if any(k[0] in ("closure", "closure_exit") for konts_ in self.stacks for k in konts_):
                    raise NotSupported("Recall() in local() inside a function")
                err = RError("'Recall' called from outside a closure", call)
                err.frames = ["Recall"]
                raise err
            if self.frame is None:
                raise RError("'Recall' called from outside a closure", call)
            frame = self.frame
            return self._enter_closure(frame.closure, frame.call, konts, recall=call)
        if name == "match.arg":
            # (a closure in R: an error or call-less warning while its arguments are forced names its call)
            return self._resume(Callback(self._match_arg(call), frame_call=call, frame_names=("match.arg",)), None,
                                konts)
        if name == "UseMethod":
            from .s3 import use_method
            # (its value is returned from the generic: nothing after it runs)
            konts.append(("return_value",))
            return self._resume(Callback(use_method(self, call), preserve_visibility=True), None, konts)
        if name == "NextMethod":
            from .s3 import next_method
            return self._resume(Callback(next_method(self, call), preserve_visibility=True, frame_call=call,
                                         frame_names=("NextMethod",)), None, konts)
        if name == "match.call":
            return self._resume(Callback(self._match_call(call)), None, konts)
        if name == "on.exit":
            if isinstance(self.frame, EnvFrame):
                # (R runs it when local()'s eval() ends; Rill keeps exit expressions for functions only)
                raise NotSupported("on.exit() in local()")
            return self._resume(Callback(self._on_exit(call), preserve_visibility=True), None, konts)
        args = call.args
        if len(args) != 1:
            raise RError("%d arguments passed to 'missing' which requires 1" % len(args), call)
        arg = args[0][1]
        if isinstance(arg, RVector) and arg.type == "character" and len(arg) == 1 and arg.data[0] is not None:
            arg = sym(arg.data[0])
        if not isinstance(arg, Sym):
            raise RError("invalid use of 'missing'", call)
        frame = self.frame
        if frame is None:
            from .fmt import deparse_call_line
            raise RError("'%s' did not find an argument" % deparse_call_line(call))
        if arg.name not in frame.bindings and not (frame.dots is not None and
                                                  (arg.name == "..." or _dot_index(arg.name) is not None)):
            raise RError("'missing' can only be used for arguments", call)
        self.depth -= 1
        self.visible = True
        return "return", None, lgl([self._is_missing(arg.name, frame)])

    def _on_exit(self, call):
        from .args import Closure, match
        plan = match(call, Closure("expr", "add", "after"), "on.exit")
        args = {name: value for (_, value), name in zip(call.args, plan)}
        if self.frame is None:
            self.visible = False
            return NULL
        expr = args.get("expr", MISSING)
        add = self._on_exit_flag((yield args["add"]), "add", call) if "add" in args else False
        after = self._on_exit_flag((yield args["after"]), "lifo", call) if "after" in args else True
        exits = self.frame.exits
        if not add:
            exits.clear()
        if expr is not MISSING and expr is not NULL:
            exits.insert(len(exits) if after else 0, expr)
        self.visible = False
        return NULL

    def _match_arg(self, call):
        """match.arg(arg, choices, several.ok = FALSE), fitted to R 4.5.3: without choices, arg names a formal of the
        function it is called in, whose default is the choices.  NULL is the first choice, and so is arg identical
        to the choices (all of them with several.ok); else each element matches a choice exactly or by a unique
        prefix."""
        from .args import Closure, match
        plan = match(call, Closure("arg", "choices", "several.ok"), "match.arg")
        args = {name: value for (_, value), name in zip(call.args, plan)}
        if "arg" not in args:
            raise NotSupported("match.arg() without arg")

        def fail(message):
            err = RError(message, call)
            err.frames = ["match.arg"]
            return err
        # (R 4.5.3's order: arg first, then the choices (not at all when arg's type is wrong), then several.ok
        # (not for a NULL arg): x <- "aa"; match.arg({x <- "ab"; "a"}, c(x, "cc")) is "ab")
        v = yield args["arg"]
        if v is not NULL and not (isinstance(v, RVector) and v.type == "character"):
            raise fail("'arg' must be NULL or a character vector")
        if "choices" in args:
            choices = yield args["choices"]
        else:
            frame = self.frame
            formal = args["arg"]
            if frame is None or isinstance(frame, EnvFrame) or not isinstance(formal, Sym):
                raise NotSupported("match.arg() without choices outside a function's own formal")
            defaults = dict(frame.closure.definition.args[0][1].items)
            default = defaults.get(formal.name, MISSING)
            if default is MISSING:
                raise NotSupported("match.arg() of a formal without a default")
            choices = yield default
        if not (isinstance(choices, RVector) and choices.type == "character"):
            raise NotSupported("match.arg() with choices that aren't strings")
        opts = choices.data
        cnames = choices.attrs.get("names") if choices.attrs else None

        def pick(idx):
            # (the matched choices, with their names, R 4.5.3: names(match.arg("b", c(a = "aa", b = "bb"))) is "b")
            out = RVector("character", [opts[i] for i in idx])
            if cnames is not None:
                out.attrs = {"names": RVector("character", [cnames.data[i] for i in idx])}
            return out
        if v is NULL:
            return pick([0][:len(opts)])
        several = False
        if "several.ok" in args:
            several = _condition((yield args["several.ok"]), call)
        vnames = v.attrs.get("names") if v.attrs else None
        same_names = (vnames is None and cnames is None) or (vnames is not None and cnames is not None
                                                            and list(vnames.data) == list(cnames.data))
        if list(v.data) == list(opts) and same_names and set(v.attrs or {}) <= {"names"}:
            return pick(list(range(len(opts))) if several else [0][:len(opts)])
        if not several and len(v.data) != 1:
            raise fail("'arg' must be of length 1")
        if several and not v.data:
            raise fail("'arg' must be of length >= 1")
        # (NA, an arg element or a choice, matches as the string "NA", R 4.5.3: match.arg("N", c("a", NA)) is NA)
        keys = ["NA" if c is None else c for c in opts]
        hits = []
        for s in v.data:
            s = "NA" if s is None else s
            if s == "":
                continue
            if s in keys:
                hits.append(keys.index(s))
                continue
            pre = [i for i, c in enumerate(keys) if c.startswith(s)]
            if len(pre) == 1:
                hits.append(pre[0])
        if not hits:
            left, right = ("\u201c", "\u201d") if self.options["useFancyQuotes"] else ('"', '"')
            raise fail("'arg' should be one of " + ", ".join(left + c + right for c in keys))
        return pick(hits)

    def _match_call(self, call):
        """match.call() in a function: its call as written, each argument named by the formal it matched, in the
        formals' order, with the ... arguments in place (R 4.5.3: h(y = 3, 1) is h(x = 1, y = 3))."""
        from .args import match
        if call.args:
            raise NotSupported("match.call() with arguments")
        frame = self.frame
        if frame is None or isinstance(frame, EnvFrame):
            raise NotSupported("match.call() outside a function")
        written = frame.call
        if not isinstance(written, ValuesCall) and any(isinstance(a, _Literal) for _, a in written.args):
            # (a builtin's call of the function: R shows its own code's expressions, lapply's FUN(x = X[[i]]),
            # Map's dots[[1L]][[1L]], and do.call(quote = TRUE)'s base::quote(1), R 4.5.3; Rill makes no such call)
            raise NotSupported("match.call() of a call a builtin made")
        if isinstance(written, ValuesCall):
            # (do.call()'s values are the call's own arguments, R 4.5.3: is.numeric(do.call("f", list(1))[[2]]) is
            # TRUE; Rill shows a single plain value as R does, not yet a vector, a list or an attributed value)
            for _, a in written.args:
                if isinstance(a, _Literal) and not (isinstance(a.value, RVector) and len(a.value) == 1
                                                    and not a.value.attrs):
                    raise NotSupported("match.call() of do.call() with an argument other than a single plain value")
            written = Lang(written.fn, [(tag, a.value if isinstance(a, _Literal) else a) for tag, a in written.args])
        if any(tag is not None and a is MISSING for tag, a in written.args):
            # (R 4.5.3: f <- function(x, y) match.call(); f(x = , 2) is f(x = 2): a named empty argument doesn't
            # keep its formal, which Rill's matching doesn't follow yet)
            raise NotSupported("match.call() of a call with an empty named argument")
        actuals = [(tag, a.expr if isinstance(a, _Promise) else a) for tag, a in written.args]
        if any(isinstance(a, Sym) and a.name == "..." for _, a in actuals) or frame.via_recall:
            raise NotSupported("match.call() of a call forwarding ...")
        plan = match(Lang(written.fn, actuals), frame.closure.signature, None, multiline=True)
        formals = [name for name, _ in frame.closure.definition.args[0][1].items]
        out = []
        for f in formals:
            if f == "...":
                out.extend((tag, a) for (tag, a), p in zip(actuals, plan) if p is None)
            else:
                # (an empty argument matched to a formal is left out, R 4.5.3: f <- function(x, y) match.call();
                # f(, 2) is f(y = 2); in ... it stays, f(1, , 3) with function(x, ...) is f(x = 1, , 3))
                out.extend((f, a) for (_, a), p in zip(actuals, plan) if p == f and a is not MISSING)
        return Lang(written.fn, out)
        yield

    def _on_exit_flag(self, value, label, call):
        try:
            return _condition(value, call)
        except RError:
            raise RError("invalid '%s' argument" % label, call)

    def _next_exit(self, frame, caller, result, visible, exits, transfer, konts):
        expr = next(exits, MISSING)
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
        """Unwind to a return or handler, running exit expressions on the same stack."""
        while len(konts) > stop:
            k = konts.pop()
            if k[0] == "closure":
                _, frame, caller = k
                exits, frame.exits = iter(frame.exits), []
            elif k[0] == "closure_exit":
                _, frame, caller, _, _, exits, _ = k
            else:
                self._discard_one(k)
                continue
            expr = next(exits, MISSING)
            if expr is not MISSING:
                self.frame = frame
                konts.append(("closure_exit", frame, caller, NULL, False, exits, (signal, stop, handler)))
                return "eval", expr, None
            self.frame = caller
            self.depth -= 1
        if isinstance(signal, _ReturnJump):
            self.visible = signal.visible
            return "return", None, signal.value
        if isinstance(signal, _LoopJump):
            if signal.call.fn.name == "next":
                return self._loop_step(handler, konts)
            self.visible = False
            return "return", None, NULL
        if handler is _CATCH:
            return "return", None, Caught(signal.message, signal.call)
        if handler is not None:
            return "eval", Callback.call(handler, [(None, _ErrorCondition(signal.message, signal.call))]), None
        raise signal

    def _discard(self, konts, stop):
        while len(konts) > stop:
            self._discard_one(konts.pop())

    def _discard_one(self, k):
        if k[0] == "promise":
            _, promise, self.frame = k
            promise.forcing, promise.interrupted = False, True
        elif k[0] == "environment":
            self.frame, self.scopes, self.data_columns = k[1:4]
        elif k[0] == "callback":
            k[1].steps.close()
        self.depth -= 1

    def _call_context(self, err, konts):
        err.contextualized = True
        err.scipen = self.options["scipen"]
        if err.message == NESTED_TOO_DEEPLY:
            return
        if err.call is None and self.frame is not None:
            err.call = self.frame.call
        frames = []
        for k in konts:
            if k[0] in ("closure", "closure_exit"):
                frame = k[1]
                if frame.via_recall:
                    frames.append("Recall")
                if frame.s3 is not None:
                    frames.extend(frame.s3.via)
                frames.append(getattr((getattr(frame.call, "shown", None) or frame.call).fn, "name", "<Anonymous>"))
            elif k[0] == "callback" and k[1].frame_call is not None:
                names = k[1].frame_names
                if names == () and getattr(k[1].frame_call.fn, "name", None) == "withCallingHandlers":
                    # suppressWarnings hides the handler and everything below it on the Calls line.
                    break
                if names is None:
                    names = (getattr(k[1].frame_call.fn, "name", "<Anonymous>"),)
                frames.extend(_aliased(k[1].frame_call, names))
        if frames:
            err.frames = frames + list(err.frames or ())

    def _resume(self, callback, value, konts):
        try:
            expr = callback.steps.send(value)
        except StopIteration as end:
            self.depth -= 1
            if not callback.preserve_visibility:
                self.visible = True
            return "return", None, end.value
        konts.append(("callback", callback))
        return "eval", expr, None

    def _call_values(self, name, args, plan):
        if name in CALLBACK_DOTS:
            args = [(tag, self._promise(value.expr) if isinstance(value, LazyArg) else value) for tag, value in args]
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
                if owner is None:
                    break
                frame = owner.parent
            target = self.attached_function(name)
            if target is not None:
                return target
            self.function(name, Lang(sym("match.fun"), [(None, sym("FUN"))]))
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

    def stop_call(self):
        """The call stop() names: as R's sys.call(-1), the innermost function running, a promise's forcing included,
        so g <- function(x) x; g(stop("boom")) is "Error in g(stop(\"boom\"))", not the frame the promise is
        evaluated in (R 4.5.3, #16776)."""
        c = self._context_call()
        if c is None:
            c = self._callback_call()
        if c is not None:
            return c
        return self.frame.call if self.frame is not None else None

    def _context_call(self, explicit=False):
        """The call a builtin's call-less warning is under, as R names it (R 4.5.3, rill-tests/errfmt/test_5.R): the
        innermost function running, a promise's forcing included (f(as.integer("a")) is under f's call), a builtin
        that is a closure in R while its arguments run (mean(as.integer("a"))), or a closure-in-R builtin's frame
        call; None at top level.  A function or builtin a builtin called (lapply()'s FUN,
        do.call("as.integer", ...)) R names by that builtin's own call, which Rill doesn't keep: None there too."""
        if not explicit and self._bodies and self._bodies[-1] == len(self.stacks):
            # (a closure-in-R builtin's body is running, with no evaluation inside it since: its warning is its own)
            return None
        for konts in reversed(self.stacks):
            for k in reversed(konts):
                if k[0] in ("closure", "closure_exit"):
                    # (the call as written: f(), (function() x)(), fs$f(), (h)(), mk()(); a call a builtin made
                    # for a callback has a function value, not an expression, and isn't named)
                    c = k[1].call
                    if explicit and not isinstance(c.fn, (Sym, Lang)):
                        # warning() in lapply's FUN names FUN(X[[i]], ...).
                        if isinstance(c, ShownCall) and c.shown is not None:
                            return c.shown
                        raise NotSupported("warning() inside a callback without a recorded call")
                    return c if isinstance(c.fn, (Sym, Lang)) else None
                if k[0] == "args" and isinstance(k[1].fn, Sym) and self._r_closure(k[1].fn.name):
                    # (an argument of a builtin that is a closure in R runs in that closure's context: R 4.5.3,
                    # f <- function() mean(as.integer("a")) warns in mean(as.integer("a")), sum(...) in f(); through
                    # another name, the call as written, g(as.integer("a")))
                    if k[1].fn.name == "warning":
                        _, _, _, _, i, plan, order = k
                        if plan[order[i - 1]] is None and plan.count(None) > 1:
                            from .messages import TEXT_CALL
                            return TEXT_CALL
                    return getattr(k[1], "written", k[1])
                # Both explicit and coercion warnings name the handler. A
                # stop() still names the enclosing call of try itself.
                if explicit is not False and k[0] in ("catching", "catch_error"):
                    from .tries import HANDLER_CALL
                    return HANDLER_CALL
                if k[0] == "callback":
                    # (a closure-in-R builtin's frame call; another builtin running callbacks, lapply() or do.call()
                    # calling as.integer, R names by its own call, which Rill doesn't keep (#11572): no call)
                    return k[1].frame_call
        return None

    def _callback_call(self):
        """The frame call of a closure-in-R builtin's callback running innermost, above any closure: or None."""
        for k in reversed(self.stacks[-1] if self.stacks else ()):
            if k[0] in ("closure", "closure_exit"):
                return None
            if k[0] == "callback" and k[1].frame_call is not None:
                return k[1].frame_call
        return None

    def attached_function(self, name):
        """The newest attached package's function `name` (packages.py), or None."""
        if self.attached:
            for m in self.values.maps[:-1]:
                v = m.get(name)
                if isinstance(v, (RClosure, RBuiltin)):
                    return v
        return None

    # ---------------------------------------------------------------- replacement

    def _replace(self, e, st, val, konts):
        """One step of `f(x, ...) <- value` (R's *tmp* rewrite, design §8.3): st is None when the value has just
        been evaluated.  Then the getters run outward from x (every level but the outermost), and the "f<-"
        builtins from the outermost level back to x; each step evaluates its own arguments afresh just before it
        runs, as R does (R 4.5.3: x[a][b][c] <- v evaluates v, a, b, c, b, a).  The variable is assigned only at
        the end, so a failure leaves it as it was.  Returns (the next expression or None, st)."""
        if st is None:
            levels, written, t = [], [], e.args[0][1]
            while isinstance(t, Lang):
                if not isinstance(t.fn, Sym) or not t.args:
                    raise NotSupported("this replacement target")
                written.append(t.args)
                levels.append(Lang(t.fn, t.args[:1] + self._expand_dots(t.args[1:])))
                t = t.args[0][1]
            if isinstance(t, Sym):
                var = t.name
            elif isinstance(t, RVector) and t.type == "character" and len(t.data) == 1:
                # (R 4.5.3: names("y") <- "a" names no variable, though "y" <- 1 does)
                raise RError("target of assignment expands to non-language object", e)
            else:
                raise RError("invalid (do_set) left-hand side to assignment", e)
            for lv in levels:
                if lv.fn.name == "$" and (len(lv.args) != 2 or _dollar_name(lv.args[1][1]) is None):
                    raise NotSupported("this replacement target")
                name = lv.fn.name + "<-"
                if name not in self.builtins and _later(name) and self._user_function(name) is None:
                    # (a replacement function R has and Rill doesn't yet: refused before anything runs)
                    raise RError('could not find function "%s"' % name + _later(name), e)
            n = len(levels)
            # levels[0] is the outermost call, levels[-1] the one on x itself; objs[k] is what level k works on
            objs = [None] * n
            superassign = e.fn.name == "<<-"
            frame = self._assignment_frame(var, superassign)
            if superassign:
                binding, _ = self._binding(var, frame)
                if binding is None:
                    raise RError("object '%s' not found" % var, e)
                if binding is MISSING:
                    raise _missing_error(var)
                objs[-1] = self.evaluate(binding) if isinstance(binding, _Promise) else binding
            else:
                objs[-1] = self.lookup(var)
            steps = [("get", k) for k in range(n - 1, 0, -1)] + [("set", k) for k in range(n)]
            st = {"value": val, "new": val, "levels": levels, "setter": None, "var": var, "objs": objs, "frame": frame,
                  "steps": steps, "cur": None, "pending": [], "args": [], "at": None, "written": written}
        elif st["at"] is None:
            # (the value of a function of the user's this step entered: _repl_enter)
            self._repl_done(st, val)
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
                if what == "set":
                    v = self._apply(st["setter"], e, args + [("value", st["new"])])
                else:
                    if getattr(args[0][1], "attrs", None):
                        from .values import user_marked
                        if user_marked(args[0][1]):
                            from .s3 import builtin_method
                            method = builtin_method(self, lv.fn.name, lv, args)
                            if method is not None:
                                konts.append(("repl", e, st))
                                return method, st
                    # (under the getter's own call, on R's *tmp*: "Error in `*tmp*`[[3]] : subscript out of bounds")
                    got = Lang(lv.fn, [(None, sym("*tmp*"))] + st["written"][k][1:])
                    v = self._apply(self.function(lv.fn.name, e), got, args)
                if isinstance(v, Callback):
                    raise NotSupported("this replacement target")
                self._repl_done(st, v)
            if not st["steps"]:
                self._bind(st["frame"], st["var"], st["new"])
                return None, st
            st["cur"] = st["steps"].pop(0)
            what, k = st["cur"]
            method = self._repl_enter(e, st, what, k)
            if method is not None:
                st["pending"], st["at"] = [], None
                konts.append(("repl", e, st))
                return method, st
            if what == "set" and st["levels"][k].fn.name == "[" and has_class(st["objs"][k], "Date") and \
                    (st["new"] is NULL or (isinstance(st["new"], (RVector, RList)) and not st["new"].data)) and \
                    not any(name in ("x", "value") for name, _ in st["levels"][k].args[1:]):
                # (`[<-.Date` returns x for a value of length zero before its subscripts are forced, R 4.5.3:
                # d[stop("e")] <- numeric(0) and d[2] <- list() leave d)
                st["new"], st["cur"] = st["objs"][k], None
                continue
            st["pending"] = list(range(1, len(st["levels"][k].args)))
            st["args"] = []

    @staticmethod
    def _repl_done(st, v):
        """The current step's value: what the next level reads, or the value the next one stores."""
        what, k = st["cur"]
        if what == "get":
            st["objs"][k - 1] = v
        else:
            st["new"] = v
        st["cur"] = None

    def _repl_enter(self, e, st, what, k):
        """The user's own function for this step, to enter in the evaluator's own loop, or None for a builtin: a
        function of the user's of that name (area(x, 2) <- 16 calls `area<-`(`*tmp*`, 2, value = 16), its arguments
        evaluated when it asks for them, R 4.5.3), or the user's method for a class of the user's."""
        lv, x = st["levels"][k], st["objs"][k]
        name = lv.fn.name + "<-" if what == "set" else lv.fn.name
        f = self._user_function(name)
        value = st["new"] if what == "set" else None
        if isinstance(f, RClosure):
            if self.scopes or self.data_columns is not None:
                raise NotSupported("a user closure called inside a data environment")
            tmp = _Promise(sym("*tmp*"), self.frame)
            tmp.value = x
            actuals = [(None, tmp)] + [(t, self._promise(a)) for t, a in lv.args[1:]]
            shown = [(None, sym("*tmp*"))] + st["written"][k][1:]
            if value is not None:
                actuals.append(("value", _Promise(value, self.frame)))
                actuals[-1][1].value = value
                shown.append(("value", _Literal(value)))
            return _Method(f, values_call(name, shown), actuals, None, (), self.frame)
        if what == "set":
            st["setter"] = self.builtins.get(f.name if isinstance(f, RBuiltin) else name)
            if st["setter"] is None:
                raise RError('could not find function "%s"' % name, e)
        elif isinstance(f, RBuiltin) and f.name != name or name in SYNTAX_CALLS:
            raise NotSupported("this replacement target")
        if getattr(x, "attrs", None):
            from .values import user_marked
            if user_marked(x):
                from .s3 import target_method
                return target_method(self, f.name if isinstance(f, RBuiltin) else name, lv, x, value, st["written"][k])
        return None

    def _user_function(self, name):
        """The function bound to name outside base, from where the evaluator is outwards; or None."""
        f = self._data_function(name)
        frame = self.frame
        while f is None:
            f, owner = self._binding(name, frame)
            if isinstance(f, _Promise):
                f = self.evaluate(f)
            if isinstance(f, (RClosure, RBuiltin)):
                return f
            if owner is None:
                return self.attached_function(name)
            f, frame = None, owner.parent
        return f

    def _repl_next(self, st):
        """The current step's next argument to evaluate (an empty one, as in x[] <- v, is taken as it is)."""
        if st["cur"] is None:
            return None
        k = st["cur"][1]
        while st["pending"]:
            j = st["pending"].pop(0)
            a = st["levels"][k].args[j][1]
            if st["levels"][k].fn.name == "$":
                # ($'s name is taken as written, never evaluated: x$y <- v names the column y)
                st["args"].append((None, chr_([_dollar_name(a)])))
                continue
            if a is MISSING:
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
            if self.scopes or self.data_columns is not None:
                raise NotSupported("a closure created inside a data environment")
            if len(args) != 2 or not isinstance(args[0][1], Formals):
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
            if self.frame is None:
                raise RError("no function to return from, jumping to top level", self._callback_call())
            konts.append(("return_value",))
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
            if len(args) != 1 or args[0][0] is not None:
                raise NotSupported("quote() with these arguments")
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
            target = args[0][1]
            if isinstance(target, Sym):
                tname = target.name
            elif isinstance(target, RVector) and target.type == "character" and len(target.data) == 1:
                tname = target.data[0]
            elif isinstance(target, Lang):
                if name == "<<-" and self.frame is None:
                    raise NotSupported("replacement with <<-")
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
            return "eval", args[0][1], None
        if name in ("&&", "||"):
            konts.append(("andand", e, 1, None))
            return "eval", args[0][1], None
        return self._find_function(e, self.frame, konts, None, False)

    def _enter_builtin(self, name, e, konts):
        # Check the resolved builtin, not the source spelling: aliases and
        # do.call must not bypass the guard, nor local functions named with hit it.
        if name in ("with", "transform", "subset") and self.frame is not None:
            raise NotSupported("%s() called inside a user closure" % name)
        written = e
        args = self._expand_dots(e.args, builtin=True)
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
        f = self.function(name, e)
        if name == "$":
            if len(args) != 2:
                raise NotSupported("$ with these arguments")
            konts.append(("dollar", e, f))
            return "eval", args[0][1], None
        # (a call's shape is checked before any argument is evaluated, so neither R's matching error nor a
        # refusal follows an argument's effect: design §9, rill-tests/args/)
        # (`:` evaluates its arguments in order and stops at an empty one, then checks their count: R 4.5.3,
        # `:`(cat("A"), , 3) prints A and is "argument 2 is empty"; the builtin and the "args" step do both)
        colon = name == ":" and f is self.builtins.get(":")
        for _, v in args:
            if v is MISSING and name not in EMPTY_ARGS and not colon:
                raise NotSupported("an empty argument")
        sig = self.formals.get(name)
        plan = None
        try:
            if sig is not None:
                from .args import match
                plan = match(e, sig, name)
            check = self.preflight.get(name)
            if check is not None:
                check(e, plan)
            if sig is not None:
                from .args import check_required
                check_required(e, sig, plan)
        except (RError, NotSupported) as err:
            if args and type(e) is not _DefaultCall and self._has_methods(name):
                # (print(f, n = 5): the arguments are the user's method's to match, if the generic itself takes them
                # and the class of the one it dispatches on has a method)
                from .s3 import LAZY, unmatched
                at = unmatched(name, e, err)
                if at is not None and args[at][1] is not MISSING:
                    if name in LAZY:
                        konts.append(("method_or", name, e, err, at))
                        return "eval", args[at][1], None
                    konts.append(("args", e, _Unmatched(err), [], 1, None, list(range(len(args)))))
                    return "eval", args[0][1], None
            if isinstance(err, NotSupported):
                raise
            _as_method(e, err)
            _alias_frames(e, err)
            raise
        if not args:
            return self._apply_now(f, e, [], konts)
        # (a package builtin marked unevaluated reads its arguments the same way: dplyr's verbs mask them)
        if name in UNEVALUATED or getattr(f, "unevaluated", False):
            # (named as written: library(...) forwarding `...` is "library(...)" in R's messages)
            return self._apply_now(f, written, _named([(tag, LazyArg(value)) for tag, value in args], plan), konts)
        if name in CALLBACK_DOTS or name == "mapply":
            # The callback generator forces these promises in the function's
            # order, not the syntactic order of its actual arguments.
            return self._apply_now(f, e, _named([(tag, self._promise(value)) for tag, value in args], plan), konts)
        order = _argument_order(name, sig, plan, len(args))
        if name == "%o%" and ("X" not in plan or args[order[0]][1] is MISSING):
            return self._apply_now(f, e, [], konts)
        if name in LAZY_DOTS and plan is not None or not order:
            order = order if plan is None else [j for j in order if plan[j] is not None]
            if not order:
                return self._apply_now(f, e, self._call_values(name, _in_call_order(e, [], []), plan), konts)
        if plan is not None and _first_later(sig, plan[order[0]]) and type(e) is not _DefaultCall and \
                self._has_methods(name):
            # (the argument a method is chosen by is evaluated first: mean(trim = stop("e"), x = f), R 4.5.3)
            from .s3 import LAZY, position
            at = position(name, e) if name in LAZY else order[0]
            if at in order:
                order = [at] + [j for j in order if j != at]
        konts.append(("args", e, f, [], 1, plan, order))
        return "eval", self._arg(e, order[0]), None

    def _loop_step(self, frame, konts):
        kind, e = frame[:2]
        if kind == "for_body":
            _, _, name, items = frame
            item = next(items, MISSING)
            if item is MISSING:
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
        closure, sequence, opaque, uncalled = state or (None, False, False, False)
        current = self.frame
        if scope is UNFORCED:
            scope = current
        for i in range(len(konts) - 1, -1, -1):
            frame = konts[i]
            if frame[0] in LOOP_FRAMES and current is scope and not (sequence and opaque):
                return self._transfer(_LoopJump(call, scope), i, frame, konts)
            if frame[0] in ("closure", "closure_exit", "promise"):
                current = frame[2]
                if frame[0] != "promise" and current is scope:
                    opaque = True
                    if closure is None:
                        closure = frame[1].call
            elif frame[0] == "environment":
                current = frame[1]
            # A promise can run in its caller's environment while its callee's for sequence remains on
            # the continuation stack. Only the loop owner's environment contributes sequence barriers.
            if current is not scope:
                continue
            if frame[0] == "for_sequence":
                sequence = True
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
        if self._eval_level > 1:
            raise _LoopJump(call, scope, (closure, sequence, opaque, uncalled))
        error_call = closure or (call if sequence and not uncalled else self._callback_call())
        raise RError("no loop for break/next, jumping to top level", error_call)

    def _r_closure(self, fn):
        """Whether builtin fn is a closure in R (its arguments run in its own context), not a primitive."""
        from .args import Closure
        return (fn in CLOSURES_WITHOUT_CLOSURE_MATCHING or
                isinstance(self.formals.get(fn), Closure) and fn not in PRIMITIVES_WITH_CLOSURE_MATCHING)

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
                        from .fmt import deparse_call_line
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

    def _apply_now(self, f, e, done, konts):
        try:
            v = self._apply(f, e, done)
        except _LoopJump as jump:
            # (a builtin given no argument to force first, list2env(x) forcing x itself: a break or next in x
            # goes on to the loop as one from an argument would, R 4.5.3)
            closure, sequence, _, uncalled = jump.state or (None, False, False, False)
            return self._loop_jump(jump.call, konts, jump.scope, (closure or e, sequence, True, uncalled))
        if isinstance(v, Callback):
            return self._resume(v, None, konts)
        self.depth -= 1
        return "return", None, v

    def _has_methods(self, name):
        """Whether the user has bound a name that could be a method of builtin name (print.foo), at top level or in
        the function being run."""
        dot, frame = name + ".", self.frame
        while frame is not None and not isinstance(frame, SpecialFrame):
            if any(k.startswith(dot) for k in frame.bindings):
                break
            frame = frame.parent
        else:
            if not any(k.startswith(dot) for k in self._bindings(None)):
                return False
        from .s3 import DISPATCHES
        return name in DISPATCHES

    def _apply(self, f, e, args):
        self.visible = True
        name = f.name if isinstance(f, RBuiltin) else e.fn.name if isinstance(e.fn, Sym) else None
        if self.s3_methods:
            # (a loaded package's method for [, [[, $ or an operator on a value of its class first: dispatch.py)
            from .dispatch import apply_method
            v = apply_method(self, name, e, args)
            if v is not None:
                return v
        if any(getattr(v, "attrs", None) for _, v in args):
            args = _user_attrs_checked(self, f, name, args, e)
            if isinstance(args, _Method):
                from .s3 import once
                return Callback(once(args), preserve_visibility=True)
        if len(args) > 1 and name in _ARRAY_GUARDED and any(_is_plain_array(v) for _, v in args):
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
        for _, v in args:
            if type(v) is RVector and v.attrs and "dim" in v.attrs and "class" in v.attrs \
                    and "table" in v.attrs["class"].data:
                _table_checked(self, f, e, v)
            elif type(v) is RVector and v.attrs and "dim" in v.attrs and len(v.attrs["dim"].data) != 2 \
                    and "class" not in v.attrs:
                # (every argument is checked: a table first doesn't let a later array through.  A classed value
                # with a dim, such as Dates made from a one-way table, keeps its own class's handling)
                _array_checked(self, f, e)
        before = len(self.warnings)
        # (a builtin that is a closure in R names its own call-less warnings, outer()'s FUN(X, Y, ...) among them:
        # while its body runs, _context_call leaves them call-less for it)
        body = name is not None and self._r_closure(name)
        if body:
            self._bodies.append(len(self.stacks))
        try:
            return f(self, e, args)
        except RError as err:
            _as_method(e, err)
            _alias_frames(e, err)
            raise
        finally:
            if body:
                self._bodies.pop()
            method = _method_of(e)
            if method is not None:
                # (a method's warnings name the method: "In mean.default("a") :")
                self.warnings[before:] = [(_method_call(e, method) if c is e else c, m) for c, m in self.warnings[before:]]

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
    if len(call.args) != 2 or not isinstance(call.args[0][1], Formals):
        return call
    return Lang(call.fn, call.args + [(None, NULL)])


def _missing_error(name):
    return RError('argument "%s" is missing, with no default' % name)


def condition_message(sess, call, args):
    value = args[0][1]
    if not isinstance(value, _ErrorCondition):
        raise NotSupported("conditionMessage on this kind of value")
    return chr_([value.message])


def stop(sess, call, args):
    parts = [value for _, value in args]
    if not all(isinstance(v, RVector) and v.type == "character" and len(v) == 1 and v.data[0] is not None for v in parts):
        raise NotSupported("stop with arguments other than character scalars")
    from .mem import reserve
    with reserve(1, "character", extra_bytes=sum(len(v.data[0]) for v in parts)):
        raise RError("".join(v.data[0] for v in parts), sess.stop_call())


def _dot_index(name):
    if name.startswith("..") and name[2:].isascii() and name[2:].isdigit():
        # Dots indices beyond the integer range are ordinary symbols.
        digits = name[2:].lstrip("0")
        if len(digits) < 10 or len(digits) == 10 and digits <= "2147483647":
            return int(digits or "0")
    return None


def _condition(v, call):
    if v is NULL or isinstance(v, (RVector, RList)) and len(v) == 0:
        raise RError("argument is of length zero", call)
    if (isinstance(v, (RVector, RList)) and len(v) > 1) or (isinstance(v, Lang) and v.args):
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
    if isinstance(v, RList):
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


class _MethodCall(ShownCall):
    """A method's call with values (_Literal) among its arguments: R shows each as its deparse, without its attributes
    but its names (print.foo(1), Summary.foo(1:2, 3, na.rm = FALSE)); written only when an error needs it, and
    match.call() refuses it."""
    __slots__ = ()

    def __init__(self, fn, args):
        Lang.__init__(self, fn, args)

    @property
    def shown(self):
        from .sumfactor import _CALL_CODES, _call_value
        out = []
        for t, a in self.args:
            v = a.value if isinstance(a, _Literal) else None
            if isinstance(v, (RVector, RList)):
                names = {"names": v.attrs["names"]} if v.attrs and "names" in v.attrs else None
                try:
                    a = _call_value(RList(v.data, names) if isinstance(v, RList) else RVector(v.type, v.data, names),
                                    [_CALL_CODES], top=True)
                except NotSupported:
                    pass
            out.append((t, a))
        return Lang(self.fn, out)


# (an argument R names by its own code's expression, Map's dots[[1L]][[1L]], which Rill doesn't make: an error that
# would show it is refused, fmt.warning_call)
_UNSHOWN = _Literal(UNFORCED)


def call_args(call):
    """call's arguments for the call of a method it goes to: as written, or do.call()'s values."""
    if isinstance(call, (_MethodCall, ValuesCall)) or getattr(call, "values", False):
        return call.args
    args = written_args(call)
    return [(None, _UNSHOWN)] if any(isinstance(a, _Literal) for _, a in args) else args


def values_call(name, args):
    """The call of function name with args, some of them values (_Literal)."""
    args = [(t, a.value) if isinstance(a, _Literal) and _plain_scalar(a.value) else (t, a) for t, a in args]
    return (_MethodCall if any(isinstance(a, _Literal) for _, a in args) else Lang)(sym(name), args)


def _plain_scalar(v):
    return v is NULL or isinstance(v, RVector) and not v.attrs and len(v.data) == 1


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
        alias, shown = "<Anonymous>", None
    if alias == name and shown is call:
        return Lang(sym(name), call.args)
    return _AliasCall(name, call.args, alias, shown, isinstance(call, ValuesCall))


def _aliased(e, names):
    """names, a builtin's frames, with the builtin's own first one named as its call was (_AliasCall)."""
    alias = getattr(e, "alias", None)
    if alias is None or not names or names[0] != e.fn.name:
        return names
    return type(names)([alias, *names[1:]]) if isinstance(names, (list, tuple)) else names


def _alias_frames(e, err):
    if err.frames:
        err.frames = _aliased(e, err.frames)


def _method_call(e, method):
    """the method's call R names, with the arguments as the call was written (R 4.5.3: f <- function(...) mean(...);
    f("a") warns in mean.default(...), lapply(list("a"), mean) in mean.default(X[[i]], ...))"""
    shown = e.shown if isinstance(e, ShownCall) and e.shown is not None else e
    return Lang(sym(method), shown.args)


def _as_method(e, err):
    """An error in a builtin R writes as a dispatching function: its header names the method, and its frames
    are the function's and the method's (R's "Calls: seq -> seq.default")."""
    from .base import METHODS
    frames = METHODS.get(getattr(getattr(e, "fn", None), "name", None))
    if frames is None or getattr(err, "frames", None) is not None:
        return
    if type(e) is _DefaultCall:
        # (called by the user's method, or by the user's own generic: only its own frame)
        frames = frames[-1:]
    if err.call is e:
        err.call = _method_call(e, frames[-1])
    err.frames = frames


def _argument_order(name, sig, plan, count):
    """The actuals to force, in evaluation order, for both direct and forwarded calls."""
    order = list(range(count))
    if plan is not None:
        if name in LAZY_DOTS:
            order = [j for j in order if plan[j] is not None]
        if name in FORMAL_ORDER:
            fs = sig.formals
            # warning checks a lone argument for a condition before forcing its
            # flags. With several arguments it forces the flags before the dots.
            if name == "warning" and plan.count(None) > 1:
                fs = (*fs[1:], "...")
            order.sort(key=lambda j: fs.index(plan[j] or "..."))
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
    return isinstance(v, (Lang, Sym, Formals, Placeholder))


def as_name(v):
    return chr_([v.name]) if isinstance(v, Sym) else v


def _table_checked(sess, f, e, v):
    """A table reaches only the builtins whose results on one have been checked against R 4.5.3's
    (base.TABLE_BUILTINS); any other is refused, never a result that drops what R keeps (its names, dim or
    class)."""
    from .base import TABLE_BUILTINS
    name = e.fn.name if isinstance(e.fn, Sym) else None
    # (summary.data.frame's character table also reaches rev and is.na, checked on it: rev(summary(df)) is its
    # cells reversed, R 4.5.3)
    if v.type == "character" and name in ("rev", "is.na") and sess.builtins.get(name) is f:
        return
    if name not in TABLE_BUILTINS or sess.builtins.get(name) is not f:
        raise NotSupported("%s of a table" % ("%s()" % name if name else "this call"))


_ARRAY_OPS = frozenset(("+", "-", "*", "/", "^", "%%", "%/%", "==", "!=", "<", ">", "<=", ">=", "&", "|"))
_ARRAY_GUARDED = _ARRAY_OPS


_BUILTIN_NAMES = {}


def _builtin_name(sess, f):
    """The name a replacement function (names<-) is registered under: a replacement call applies it as <-."""
    if not _BUILTIN_NAMES:
        _BUILTIN_NAMES.update((id(g), n) for n, g in sess.builtins.items())
    return _BUILTIN_NAMES.get(id(f))


def _user_attrs_checked(sess, f, name, args, e):
    """A value with attributes or a class of the user's own (attrs.user_marked) goes to the user's method when R would
    call one (s3.builtin_method: returned as a _Method); else it reaches only the builtins R 4.5.3 was checked to
    treat as Rill does (attrs.USER_OK).  Else the arguments, with those the builtin ignores taken off
    (attrs.stripped_args: x[i] and c(x) see only names, dim and dimnames)."""
    from .values import user_marked
    marked = [v for _, v in args if user_marked(v)]
    if not marked:
        return args
    from .attrs import USER_OK, stripped_args
    if name in ("<-", "=", "<<-") and not isinstance(f, RBuiltin):
        name = _builtin_name(sess, f) or name
    if type(e) is not _DefaultCall:
        from .s3 import builtin_method
        method = builtin_method(sess, name, e, args)
        if method is not None:
            return method
    elif name == "print":
        sess.printed_default = marked[0]
    if name not in USER_OK:
        raise NotSupported("%s() of a value with attributes or a class of its own" % name)
    return stripped_args(name, args)


def _is_plain_array(v):
    """An array of one dimension or of three and more without a class."""
    return (type(v) is RVector and bool(v.attrs) and "dim" in v.attrs and len(v.attrs["dim"].data) != 2
            and "class" not in v.attrs)


def _array_checked(sess, f, e):
    """An array of one dimension or of three and more reaches only the builtins whose results on one have been
    checked against R 4.5.3's (base.ARRAY_BUILTINS); any other is refused, never a result that drops its dim."""
    from .base import ARRAY_BUILTINS
    name = e.fn.name if isinstance(e.fn, Sym) else None
    # (by the function itself: a replacement such as dim(x) <- NULL calls `dim<-` under the call `<-`)
    if not any(sess.builtins.get(allowed) is f for allowed in ARRAY_BUILTINS):
        raise NotSupported("%s of an array" % ("%s()" % name if name else "this call"))


def _dollar_name(a):
    """The name in x$name: a symbol's, or a string's (x$"name")."""
    if isinstance(a, Sym):
        return a.name
    if isinstance(a, RVector) and a.type == "character" and len(a.data) == 1 and a.data[0] is not None:
        return a.data[0]
    return None
