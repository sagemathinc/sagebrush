"""eval, evalc, evalin, assignin and input: MATLAB text run in a workspace, and variables named by text.

The translator (src/matlab.ts evalFn) gives each call of them the workspace of the code it is in:
- None: the calling code's namespace, the workspace's globals or that of text already running;
- a function's _cw: _cw() gives its variables, those only text has made and its arguments; _cw(values, made) sets them
  (but a persistent one's value, which the runtime keeps: _m.persistent_set);
- a dict, an anonymous function's parameters and captured values;
and a context, a tuple of strings (Emitter.evalContext).  The text is translated (the host's matlab_eval) and run with that
workspace as its namespace; a function's is a dict made for the run, whose values go back to the function afterwards, also
after an error."""

import builtins as _builtins
import io as _io
import sys as _sys

import _matlab as _m
from _matlab import Char, NOVAL, Str, Undef, _err, _istext, _text
from _matlab_fn import bi

# the positions in a context
_KIND, _GLOBALS, _PERSISTENTS, _FNS, _IMPORTS, _PV, _MFILE, _FILE, _INFN, _FOLDER = range(10)
# names a function's own text always reads as the function: text can't make a variable of one there
_RESERVED = frozenset(("clear", "clearvars", "exist", "who", "whos", "load", "save", "which", "run", "import", "nargin", "nargout",
                       "narginchk", "nargoutchk", "mfilename", "eval", "evalc", "evalin", "assignin", "input", "int64", "uint64"))

# (_PERSISTENTS: for each such variable its name and the function whose it is, _m.persistent_get's, with "\0" between)

_code = {}  # (text, outputs, prefix, context) -> its compiled Python
_depth = [0]  # texts running now, one inside another
_capturing = [0]  # evalc calls running now
_running = []  # (namespace, context) of the texts running now
_callers = []  # for each running function of a file that names evalin or assignin: its place, workspace and context


def _py(name):
    return "_k_" + name if name in _m._PYKW else name


def _name(py):
    return py[3:] if py.startswith("_k_") else py


def _isvar(py, v):
    return (py[:1] != "_" or py.startswith("_k_")) and type(v) is not Undef and _m.wsvar(v) and v is not _m.NOVAR


def _scalar_text(x, what):
    """a character vector or a string scalar, as Python text"""
    if not _istext(x) or type(x) is Str and x.s is None or type(x) is Char and _m._numel(x) and _m._dims(x)[0] != 1:
        raise _err("%s must be a character vector or a string scalar." % what)
    return _text(x)


def _count(args, lo, hi):
    if len(args) < lo:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if len(args) > hi:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")


# ---- workspaces


class _Space:
    """a workspace open for reading and writing: ns, its variables by their Python names"""

    def __init__(self, ws, ctx, g):
        if ctx[_KIND].startswith("refuse"):
            raise _err("eval, evalc, evalin, assignin and input in %s are not supported in Sagebrush yet." % ctx[_KIND][7:])
        self.ctx = ctx
        self.ws = ws
        self.known = ()
        if ws is None:
            self.ns = g
            fns = ctx[_FNS]
        else:
            if type(ws) is dict:
                own, made = ws, {}
            else:
                own, made, (a, n) = ws()
                self.known = own
                made = dict(made, _a=a, _nargout=n)
            self.ns = {k: v for d in (own, made) for k, v in d.items() if type(v) is not Undef and v is not _m.NOVAR}
            # (a path file's local functions, which its lookups name directly; a variable of the name comes first)
            fns = [f for f in ctx[_FNS].split() if _py(f) not in self.ns]
            for f in fns:
                self.ns[_py(f)] = g[_py(f)]
            fns = " ".join(fns)
        # (the globals the code has declared by now)
        gl = _m._base_globals if ctx[_KIND] in ("base", "script") else ctx[_GLOBALS].split()
        self.globals = sorted(n for n in gl if _py(n) in self.ns)
        self.tctx = (ctx[_KIND], " ".join(self.globals), ctx[_PERSISTENTS], fns) + ctx[4:9]

    def close(self):
        """a function's variables, from the namespace the text ran in"""
        if self.ws is None or type(self.ws) is dict:
            return
        made = {k: v for k, v in self.ns.items() if k not in self.known and _isvar(k, v)}
        bad = [n for n in map(_name, made) if n in _RESERVED]
        static = self.ctx[_KIND] == "static"
        if static:
            bad = [_name(k) for k in made if k != "ans"]
            made = {}
        for n in bad:
            made.pop(_py(n), None)
        self.ws({k: v for k, v in self.ns.items() if k in self.known and type(v) is not _m.Function}, made)
        if bad and static:
            raise _err("Text cannot make the variable '%s' in a function that contains a nested function: assign it in the "
                       "function itself first." % bad[0])
        if bad:
            raise _err("Making a variable named '%s' from text in a function is not supported in Sagebrush: the function's own "
                       "code reads that name as the function." % bad[0])


def _translated(text, nout, pre, ctx):
    key = (text, nout, pre, ctx)
    c = _code.get(key)
    if c is None:
        host = getattr(_builtins, "__pyjs_host__", None)
        py = host("matlab_eval", text, str(nout), pre, *ctx) if host is not None else None
        if py is None:
            raise _err("Running MATLAB text is not supported in Sagebrush here: it needs the MATLAB translator.")
        if py.startswith("#error\n"):
            raise _err(py[7:], "MATLAB:syntax")
        c = compile(py, "<eval>", "exec")
        if len(_code) >= 1000:
            # (only what was translated: made again when needed)
            _code.clear()
        _code[key] = c
    return c


_NONE = object()


def _run(space, text, nout):
    """text run in the workspace: its nout values, a list"""
    ns = space.ns
    c = _translated(text, nout, "_e%d" % _depth[0], space.tctx)
    line = ns.get("_L", _NONE)
    _depth[0] += 1
    _running.append((ns, space.ctx))
    try:
        exec(c, ns)
        return [ns.pop("_ev%d" % (k + 1)) for k in range(nout)]
    finally:
        _running.pop()
        _depth[0] -= 1
        if line is _NONE:
            ns.pop("_L", None)
        else:
            ns["_L"] = line
        space.close()


def _base(g):
    """the base workspace: the namespace of the program's own code, when g, the calling code's, is that"""
    ns = g if g is not None and g.get("__name__") == "__main__" else _m._workspace()
    host = _m._path_files()
    pv = _m._prog_pv[0] if _m._prog_pv[0] and host is not None and host.has_private(_m._program_file()) else None
    return _Space(None, ("base", "", "", "", "", "_m._prog_pv[0]" if pv else "", "_m._program_file()", "", "", pv), ns)


# the runtime's own frames between a function and the code that calls it by name
_CALL_FRAMES = frozenset(("call", "paren", "paren_r", "paren_n", "bare", "val", "_call", "called"))


def _frames():
    """the frames of MATLAB code running now, innermost first, each with whether it was called by name from the next"""
    f = _sys._getframe(1)
    plain = True
    while f is not None:
        c = f.f_code
        if not c.co_filename.endswith(".py"):
            yield f, plain
            plain = True
        elif c.co_name not in _CALL_FRAMES:
            plain = False
        f = f.f_back


def _caller(ctx, g, name):
    """the workspace of the function that called the one naming evalin or assignin"""
    def no(why):
        return _err("%s: 'caller' is not supported in Sagebrush %s." % (name, why))
    if ctx[_KIND] in ("base", "script"):
        # (called from the command line: the same as 'base')
        return _base(g)
    if ctx[_KIND] not in ("fn", "static"):
        raise no("in an anonymous function" if ctx[_KIND] == "anon" else "here")
    it = _frames()
    me = next(it)[0]
    if me.f_code.co_name in ("<module>", "<lambda>"):
        raise no("in text that eval runs")
    f, plain = next(it, (None, False))
    if f is None or not plain:
        raise no("where a built-in function made the call")
    if f.f_code.co_name == "<module>":
        if f.f_globals.get("__name__") == "__main__":
            return _base(f.f_globals)
        for ns, c in reversed(_running):
            if ns is f.f_globals:
                return _Space(None, c, ns)
        raise no("here")
    if len(_callers) > 1:
        # (a file's functions, but for nested ones, have names of their own)
        place, ws, c, g = _callers[-2] or (None, None, None, None)
        if g is f.f_globals and place == f.f_code.co_name:
            return _Space(ws, c, g)
    raise no("where the calling function is an anonymous or nested function or a method, or is in a file that does not name evalin "
             "or assignin itself")


def _space(where, ctx, g, name):
    w = _scalar_text(where, "%s: the workspace" % name)
    if w == "base":
        return _base(g)
    if w == "caller":
        return _caller(ctx, g, name)
    raise _err("%s: the workspace must be 'base' or 'caller', not '%s'." % (name, w))


def caller(fun):
    """a function that evalin and assignin can reach as the caller: its place is noted while it runs (enter)"""
    def called(nargout, *args):
        _callers.append(None)
        try:
            return fun(nargout, *args)
        finally:
            _callers.pop()
    # (whose code and file it is: functions, profile)
    called.__wrapped__ = fun
    return called


def enter(ws, ctx, g):
    """at the start of such a function: its workspace"""
    _callers[-1] = (_sys._getframe(1).f_code.co_name, ws, ctx, g)


# ---- what the translated code asks


def bound(name, ws, ctx, g):
    """the function name, for the code with this workspace, context and Python globals"""
    def f(nargout, *args):
        own = _m.ws_own(name, ctx[_FOLDER])
        if own is not None:
            # (a program's own eval.m or input.m)
            return own.call(nargout, list(args))
        return _FUNCTIONS[name](ws, ctx, g, nargout, args)
    return _m.Builtin(f, name, (0, None))


def pick(name, v, function):
    """the value v that text gave name in a function whose own text never assigns it: refused where name is a function
    too, as which of the two MATLAB takes was settled before the text ran"""
    try:
        function()
    except _m.MatlabError as e:
        if e.identifier != "MATLAB:UndefinedFunction":
            raise
        return v
    raise _err("'%s' is a variable made by text (eval, evalin or assignin) and also a function: reading it in a function is not "
               "supported in Sagebrush. Assign %s in the function itself first, or use another name." % (name, name))


def names(ws):
    """a function's variables by their Python names, for exist, who and the like"""
    own, made, _ = ws()
    return dict(own, **made)


def clear(name, ws, g, args, nargout, protected, pv=None):
    """clear and clearvars in a function whose workspace text may change, or in its text"""
    for a in args:
        _m.given(a)
    own = _m.ws_own(name, pv)
    if own is not None:
        return own.call(nargout, args)
    if nargout:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    if ws is None:
        ns, made = g, {}
    else:
        ns, made, _ = ws()
        made = dict(made)
    have = [_name(k) for d in (ns, made) for k, v in d.items() if _isvar(k, v)]
    for n in _m.clear_select(name, args, have, protected, fns=True, pv=pv):
        (ns if _py(n) in ns else made).pop(_py(n), None)
    if ws is not None:
        ws(ns, made)
    return NOVAL


# ---- the functions


def _values(out):
    return NOVAL if not out else out[0] if len(out) == 1 else out


def _expression(args, k, name):
    if len(args) > k + 1:
        raise _err("%s with text to run after an error is not supported in Sagebrush: use try and catch." % name)
    return _scalar_text(args[k], "%s: the expression" % name)


def _eval(ws, ctx, g, nargout, args):
    _count(args, 1, 2)
    text = _expression(args, 0, "eval")
    return _values(_run(_Space(ws, ctx, g), text, nargout))


def _evalc(ws, ctx, g, nargout, args):
    _count(args, 1, 2)
    text = _expression(args, 0, "evalc")
    space = _Space(ws, ctx, g)
    buf = _io.StringIO()
    old = _sys.stdout, _sys.stderr
    # (what the Command Window would show: warnings too, which otherwise go to stderr)
    _sys.stdout = _sys.stderr = buf
    _capturing[0] += 1
    try:
        out = _run(space, text, max(nargout - 1, 0))
    finally:
        _capturing[0] -= 1
        _sys.stdout, _sys.stderr = old
    return _values([Char(buf.getvalue())] + out)


def _evalin(ws, ctx, g, nargout, args):
    _count(args, 2, 3)
    text = _expression(args, 1, "evalin")
    space = _space(args[0], ctx, g, "evalin")
    if _text(args[0]) == "caller":
        # (the caller's variables only, never the functions of its file; and no evalin('caller', ...) inside it)
        t = list(space.tctx)
        t[_FNS], t[_FILE] = "", "1"
        space.tctx = tuple(t)
    return _values(_run(space, text, nargout))


def _assignin(ws, ctx, g, nargout, args):
    _count(args, 3, 3)
    if nargout:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    n = _scalar_text(args[1], "assignin: the variable's name")
    if not _m.isvarname_(Str(n)):
        raise _err("assignin: '%s' is not a valid variable name (use evalin to assign to elements of a variable)." % n)
    space = _space(args[0], ctx, g, "assignin")
    key = _py(n)
    if type(space.ns.get(key)) is _m.Function and space.ws is None:
        raise _err("assignin: '%s' is a function of this program: use another name." % n)
    space.ns[key] = v = _m.cp(args[2])
    kept = space.ctx[_PERSISTENTS].split("\0")
    if n in space.globals:
        _m.global_set(n, v)
    elif n in kept[::2]:
        _m.persistent_set(kept[kept.index(n) + 1], n, v)
    space.close()
    return NOVAL


def _input(ws, ctx, g, nargout, args):
    _count(args, 1, 2)
    prompt = _scalar_text(args[0], "input: the prompt")
    as_text = len(args) == 2
    if as_text and _scalar_text(args[1], "input: the second argument") != "s":
        raise _err("input: the second argument must be 's'.")
    if nargout > 1:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    if _capturing[0]:
        raise _err("input is disabled while evalc runs.")
    # (\n and \\ in the prompt)
    prompt = "\\".join(p.replace("\\n", "\n") for p in prompt.split("\\\\"))
    if not as_text and ctx[_KIND] == "none":
        raise _unbound("input")
    while True:
        try:
            line = _builtins.input(prompt)
        except EOFError:
            raise _err("input: there is no line to read, and Sagebrush has no other way to ask here: give the program its answers "
                       "on standard input, or set the value in the code.")
        if as_text:
            return Char(line)
        if not line.strip():
            return _m._empty_double()
        try:
            return _run(_Space(ws, ctx, g), line, 1)[0]
        except _m.Catchable as e:
            # (the error is shown, then the prompt again)
            _sys.stdout.flush()
            _m._write_err(_m._message(e) + "\n")


_FUNCTIONS = {"eval": _eval, "evalc": _evalc, "evalin": _evalin, "assignin": _assignin, "input": _input}


def _unbound(name):
    return _err("%s through a function handle or feval is not supported in Sagebrush: call %s by its name." % (name, name))


# (a call through a handle or by feval, which does not say whose workspace)
_NO_SPACE = ("none", "", "", "", "", "", '""', "", "", None)


@bi("eval")
def eval_(nargout, *args):
    """eval(expression) runs MATLAB code given as text in the current workspace; [a, b] = eval(expression) gives its values"""
    raise _unbound("eval")


@bi("evalc")
def evalc_(nargout, *args):
    """results = evalc(expression) runs text as eval does and gives what it would print, as a character vector"""
    raise _unbound("evalc")


@bi("evalin")
def evalin_(nargout, *args):
    """evalin(workspace, expression) runs text in the workspace 'base' or 'caller'"""
    return _evalin(None, _NO_SPACE, None, nargout, args)


@bi("assignin")
def assignin_(nargout, *args):
    """assignin(workspace, name, value) sets a variable of the workspace 'base' or 'caller'"""
    return _assignin(None, _NO_SPACE, None, nargout, args)


@bi("input")
def input_(nargout, *args):
    """x = input(prompt) asks for a line and gives its value; input(prompt, 's') gives the text itself"""
    return _input(None, _NO_SPACE, None, nargout, args)
