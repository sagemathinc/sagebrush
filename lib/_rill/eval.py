"""Rill's evaluator, A1.1's part (design/rill.md §4, §8).

A1.1 evaluates what its builtins need: constants, symbols, assignment,
`(`, `{`, `&&`, `||`, `quote` and calls of builtins.  It walks the tree with
an explicit continuation stack, never host recursion, and counts nested
calls against `options(expressions)` (5000), as R does (rill-tests/parse/
test_4.R, test_5.R).  A1.3 replaces it with the full trampoline (closures,
promises, control flow), which keeps this shape.

Errors are RError (R's message and, if R names one, the call); a
construct A1.1 doesn't evaluate yet is NotSupported, Rill's own message.
Nothing here catches Stop (KeyboardInterrupt) or any exception it doesn't
name (design §8.1).
"""

from .values import MISSING, NULL, Formals, Lang, Placeholder, Sym, RVector, chr_, sym

NESTED_TOO_DEEPLY = "evaluation nested too deeply: infinite recursion / options(expressions=)?"
# A1.3 evaluates these (closures and control flow); A1.1 says so
LATER = {"function": "A1.3", "if": "A1.3", "for": "A1.3", "while": "A1.3", "repeat": "A1.3",
         "break": "A1.3", "next": "A1.3"}
# builtins written in R as closures, whose arguments R evaluates as their body asks for them, in their formals'
# order (R 4.5.3: outer(Y = {cat("Y"); 2}, X = {cat("X"); 1}) prints XY), and which take an empty argument as
# missing (outer(1, 2, ) multiplies)
_T_F_DISTRIBUTIONS = {"dt", "pt", "qt", "df", "pf", "qf"}
FORMAL_ORDER = {"outer"} | _T_F_DISTRIBUTIONS
EMPTY_ARGS = {"[", "outer"} | _T_F_DISTRIBUTIONS
# builtins (closures in R) whose `...` R forces only when the body passes them on: they reach the builtin
# unevaluated, as LazyArg, and it evaluates each when R would (outer(1, 1, "nosuch", bad = unknownExtra) is the
# lookup's error)
LAZY_DOTS = {"outer"}


class LazyArg:
    """An argument passed to a builtin unevaluated (LAZY_DOTS): its expression, evaluated by the builtin."""
    __slots__ = ("expr",)

    def __init__(self, expr):
        self.expr = expr


class RError(Exception):
    """An R error: its message and the call R names in "Error in <call> :", or None."""

    def __init__(self, message, call=None):
        Exception.__init__(self, message)
        self.message = message
        self.call = call
        # (the R functions on the stack when it was raised, outermost first: R's "Calls:" line)
        self.frames = None


class NotSupported(Exception):
    """Something Rill doesn't evaluate yet; its message is Rill's, not R's."""

    def __init__(self, what):
        Exception.__init__(self, what)
        self.what = what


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
        self.options = {"expressions": 5000, "digits": 7, "scipen": 0, "width": 80, "OutDec": ".",
                        "show.signif.stars": True, "show.coef.Pvalues": True, "useFancyQuotes": True}
        self.warnings = []      # (call or None, message), printed after the statement
        self.write_out = write_out
        self.write_err = write_err
        self.visible = True
        self.depth = 0

    def warn(self, message, call=None):
        self.warnings.append((call, message))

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

    def lookup(self, name):
        """A variable's value: R's global environment, then the builtins and datasets."""
        v = self.globals.get(name)
        if v is not None:
            return v
        if name in self.values:
            return self.values[name]
        if name in self.builtins:
            raise NotSupported("a function as a value")
        if name in DATASETS:
            # #2516 registers data.frame when its representation is available.
            if name in FRAME_DATASETS and "data.frame" in self.builtins:
                from . import datasets, frames
                return datasets.make_dataset(name, frames.make_df, frames._auto_rows)
            raise NotSupported("dataset '%s'" % name)
        raise RError("object '%s' not found" % name + _later(name))

    def function(self, name, call):
        if name in LATER:
            raise NotSupported("'%s'" % name)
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
        try:
            while True:
                if mode == "eval":
                    e = expr
                    if isinstance(e, RVector) or e is NULL:
                        val, self.visible, mode = e, True, "return"
                    elif isinstance(e, Sym):
                        val, self.visible, mode = self.lookup(e.name), True, "return"
                    elif isinstance(e, Lang):
                        mode, expr, val = self._enter(e, konts)
                    elif e is MISSING:
                        # (an empty index, as in x[]: `[` reads it as all of x)
                        val, self.visible, mode = e, True, "return"
                    else:
                        raise NotSupported("evaluating this kind of value")
                    continue
                if not konts:
                    return val
                k = konts.pop()
                kind = k[0]
                if kind == "args":
                    _, e, f, done, i, plan, order = k
                    if val is MISSING and f is self.builtins.get(":"):
                        raise RError("argument %d is empty" % i, e)
                    done.append((e.args[order[i - 1]][0], val))
                    if i < len(order):
                        konts.append(("args", e, f, done, i + 1, plan, order))
                        expr, mode = self._arg(e, order[i]), "eval"
                        continue
                    if order != list(range(len(e.args))):
                        done = _in_call_order(e, order, done)
                    val = self._apply(f, e, _named(done, plan))
                elif kind == "dollar":
                    # (x$name: only x is evaluated; the name is the field's, never a variable)
                    _, e, f = k
                    val = self._apply(f, e, [(None, val)])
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
                    if superassign:
                        self._superassign_check(name)
                    self.globals[name] = val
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
        finally:
            self.depth = depth0

    def _arg(self, e, i):
        return e.args[i][1]

    # ---------------------------------------------------------------- replacement

    def _replace(self, e, st, val, konts):
        """One step of `f(x, ...) <- value` (R's *tmp* rewrite, design §8.3): st is None when the value has just
        been evaluated.  Then the getters run outward from x (every level but the outermost), and the "f<-"
        builtins from the outermost level back to x; each step evaluates its own arguments afresh just before it
        runs, as R does (R 4.5.3: x[a][b][c] <- v evaluates v, a, b, c, b, a).  The variable is assigned only at
        the end, so a failure leaves it as it was.  Returns (the next expression or None, st)."""
        if st is None:
            levels, t = [], e.args[0][1]
            while isinstance(t, Lang):
                if not isinstance(t.fn, Sym) or not t.args:
                    raise NotSupported("this replacement target")
                levels.append(t)
                t = t.args[0][1]
            if isinstance(t, Sym):
                var = t.name
            elif isinstance(t, RVector) and t.type == "character" and len(t.data) == 1:
                var = t.data[0]
            else:
                raise RError("invalid (do_set) left-hand side to assignment", e)
            setters = []
            for k, lv in enumerate(levels):
                if lv.fn.name == "$" and (k or len(lv.args) != 2 or _dollar_name(lv.args[1][1]) is None):
                    # (x$name <- value, outermost only: `$` as a getter inside a target reads its name from the
                    # call it is part of)
                    raise NotSupported("this replacement target")
                f = self.builtins.get(lv.fn.name + "<-")
                if f is None:
                    # (R's message, with the note for a replacement function R has and Rill doesn't yet)
                    raise RError('could not find function "%s<-"' % lv.fn.name + _later(lv.fn.name + "<-"), e)
                setters.append(f)
            n = len(levels)
            # levels[0] is the outermost call, levels[-1] the one on x itself; objs[k] is what level k works on
            objs = [None] * n
            objs[-1] = self.lookup(var)
            steps = [("get", k) for k in range(n - 1, 0, -1)] + [("set", k) for k in range(n)]
            st = {"value": val, "new": val, "levels": levels, "setters": setters, "var": var, "objs": objs,
                  "steps": steps, "cur": None, "pending": [], "args": [], "at": None}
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
                lv, objs = st["levels"][k], st["objs"]
                if what == "get":
                    objs[k - 1] = self._apply(self.function(lv.fn.name, e), e, [(None, objs[k])] + st["args"])
                else:
                    st["new"] = self._apply(st["setters"][k], e, [(None, objs[k])] + st["args"] + [("value", st["new"])])
                st["cur"] = None
            if not st["steps"]:
                self.globals[st["var"]] = st["new"]
                return None, st
            st["cur"] = st["steps"].pop(0)
            k = st["cur"][1]
            st["pending"] = list(range(1, len(st["levels"][k].args)))
            st["args"] = []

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

    def _enter(self, e, konts):
        """Start evaluating call e: (mode, expr, val) for the loop."""
        self.depth += 1
        if self.depth > self.options["expressions"]:
            raise RError(NESTED_TOO_DEEPLY)
        fn = e.fn
        if not isinstance(fn, Sym):
            if isinstance(fn, RVector) or fn is NULL:
                raise RError("attempt to apply non-function")
            raise NotSupported("calling a function value")
        name = fn.name
        args = e.args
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
            return "return", None, tilde(e)
        if name in ("<-", "=", "<<-"):
            target = args[0][1]
            if isinstance(target, Sym):
                tname = target.name
            elif isinstance(target, RVector) and target.type == "character" and len(target.data) == 1:
                tname = target.data[0]
            elif isinstance(target, Lang):
                if name == "<<-":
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
        except RError as err:
            _as_method(e, err)
            raise
        if not args:
            return "return", None, self._apply_now(f, e, [], konts)
        order = list(range(len(args)))
        if name in FORMAL_ORDER and plan is not None:
            fs = list(getattr(sig, "formals", ()))
            at = lambda j: fs.index(plan[j]) if plan[j] in fs else (fs.index("...") if "..." in fs else len(fs))
            order.sort(key=lambda j: (at(j), j))
        if name in LAZY_DOTS and plan is not None:
            order = [j for j in order if plan[j] is not None]
            if not order:
                return "return", None, self._apply_now(f, e, _named(_in_call_order(e, [], []), plan), konts)
        konts.append(("args", e, f, [], 1, plan, order))
        return "eval", self._arg(e, order[0]), None

    def _apply_now(self, f, e, done, konts):
        v = self._apply(f, e, done)
        self.depth -= 1
        return v

    def _apply(self, f, e, args):
        self.visible = True
        before = len(self.warnings)
        try:
            return f(self, e, args)
        except RError as err:
            _as_method(e, err)
            raise
        finally:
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


def _method_of(e):
    """The method R's function dispatches to for this builtin call (base.METHODS), or None."""
    from .base import METHODS
    fn = getattr(e, "fn", None)
    frames = METHODS.get(getattr(fn, "name", None))
    return frames[-1] if frames else None


def _method_call(e, method):
    return Lang(sym(method), e.args)


def _as_method(e, err):
    """An error in a builtin R writes as a dispatching function: its header names the method, and its frames
    are the function's and the method's (R's "Calls: seq -> seq.default")."""
    from .base import METHODS
    frames = METHODS.get(getattr(getattr(e, "fn", None), "name", None))
    if frames is None or getattr(err, "frames", None) is not None:
        return
    if err.call is e:
        err.call = _method_call(e, frames[-1])
    err.frames = frames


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


def _dollar_name(a):
    """The name in x$name: a symbol's, or a string's (x$"name")."""
    if isinstance(a, Sym):
        return a.name
    if isinstance(a, RVector) and a.type == "character" and len(a.data) == 1 and a.data[0] is not None:
        return a.data[0]
    return None
