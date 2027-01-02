"""Magma's values, printing and intrinsics, for programs translated by
src/magma.ts.  Arithmetic and number theory reuse sage_all and the
Sagebrush engines; what differs is Magma's semantics (1-based sequences
with value semantics, sets, tuples, multiple return values, reference
arguments) and its printing, checked against Magma by magma-tests/.
"""

import collections as _collections
import itertools as _itertools
import math as _math
import re as _re
import sys as _sys
from fractions import Fraction as _Fraction

import sage_all as _sa
from sage_all import Rational as _Rational, _intdiv
import _memguard
import _sage_poly as _sp
import _sage_frac as _sfrac

__all__ = []  # filled at the end: every intrinsic


class _OnUse:
    """A module imported at the first read of one of its names, which binds
    the global `alias` to it: Magma mode starts without finite fields,
    number fields, elliptic curves and modular forms."""

    def __init__(self, name, alias):
        self._name, self._alias = name, alias

    def __getattr__(self, attr):
        m = globals()[self._alias] = __import__(self._name)
        return getattr(m, attr)


_sff = _OnUse("_sage_ff", "_sff")
_ffsub = _OnUse("_sage_ffsub", "_ffsub")
_sffmat = _OnUse("_sage_ffmat", "_sffmat")
_smod = _OnUse("_sage_modular", "_smod")
_snf = _OnUse("_sage_nf", "_snf")


class _ClassOnUse(type):
    """isinstance with a class of a module not imported yet is False: no such
    object exists.  Once anything has imported the module, the first check
    binds the global of its name to the class itself."""

    def __instancecheck__(cls, x):
        real = getattr(_sys.modules.get(cls._module), cls._attr, None)
        if real is None:
            return False
        globals()[cls.__name__] = real
        return isinstance(x, real)


class _FFElt(metaclass=_ClassOnUse):
    _module, _attr = "_sage_ff", "FiniteFieldElement"


class _FFMod(metaclass=_ClassOnUse):
    _module, _attr = "_sage_ff", "IntegerMod"


class _NFElt(metaclass=_ClassOnUse):
    _module, _attr = "_sage_nf", "NumberFieldElement"


class _NFField(metaclass=_ClassOnUse):
    _module, _attr = "_sage_nf", "NumberField_absolute"


class _ECurveQ(metaclass=_ClassOnUse):
    _module, _attr = "_sage_modular", "EllipticCurve_rational_field"


class _ECPointQ(metaclass=_ClassOnUse):
    _module, _attr = "_sage_modular", "EllipticCurvePoint"

WIDTH = 80


def _memory_error(e):
    """A memory guard's refusal (a SagebrushMemoryError) as Magma's runtime
    error: its text, and its fields on the MagmaError (the same objects)."""
    m = MagmaError(str(e))
    m._memory_refusal = True  # _cmpeq and _meets must propagate this plain MagmaError.
    for k in ("what", "need_bytes", "limit_bytes", "allowance_for", "record", "partial", "checkpoint", "fixed"):
        setattr(m, k, getattr(e, k))
    return m


def _refuses(e):
    """Whether e is a refusal of Sagebrush's (not supported yet, or the
    memory guards'), never to be read as Magma's error for the value."""
    return getattr(e, "_memory_refusal", False) or not isinstance(e, _Fault) and "not supported yet" in str(e)


def _engine_full(e, what=None):
    """The memory error for an engine call's ValueError that says its
    computation doesn't fit the engine's memory, or None for another error:
    never to be read as an answer about the values.  what names the
    computation in place of the engine's name for it."""
    m = _re.match(r"(.*?): (\d+) more bytes do not fit\b(?:.*?: (\d+) in use(?:, (\d+) held by [a-z ]+)? and (\d+) reserved, against (\d+)| in the (\d+) )",
                  str(e), _re.S) if type(e) is ValueError else None
    if m is None:
        return None
    said, need, live, held, reserved, allowed, room = m.groups()
    held = 0 if room else int(live) + int(held or 0) + int(reserved)
    return _memory_error(_memguard.memory_guard(what or said[:1].upper() + said[1:], int(need) + held, int(room or allowed), "the engine's computations"))


class MagmaError(Exception):
    """A Magma runtime error; `where` names what failed, as in Magma's
    "Runtime error in assert: ...".  Magma follows most runtime errors with
    an empty line, but not those of assert, coercion (!) or a call with the
    wrong number of arguments (`blank`)."""

    def __init__(self, msg="", where=None, blank=True, pos=None):
        # (pyjs: exceptions take positional arguments only)
        super().__init__(msg)
        self.where = where
        self.blank = blank
        self.pos = pos  # (line, col) of the failing operation, if known

    no_return = 0  # (_no_return's: 2, 1 once it has left its function, 0 when its call has taken it)


class _Refusal(MagmaError):
    """An unmodelled value prevented a decision. Propagate
    through nested comparisons, where incompatible elements compare false."""


class _Fault(MagmaError):
    """An error of the program's own, which Magma's recorded answers show it gives too, said in our words: catch
    takes it, whatever the words are.  (_Refusal is the other kind: what Sagebrush doesn't have, or what no record
    settles; its words say "not supported yet", and catch never takes it.  Of a plain MagmaError the words decide,
    lib/_magma_try.py: for the sentences that were there before the kinds.  test/magma_errors.py checks it.)"""


class _MMRefusal(_Refusal):
    """A multivariate refusal must survive comparison inside a collection."""


class _FFRefusal(_Refusal):
    """A missing field comparison or embedding cannot establish inequality."""


class _UserError(MagmaError):
    """Raised by Magma's `error` statement: reported without the source line, unless it raises an error object
    that has one (at: the statement's place)."""

    def __init__(self, msg, obj, at=None, kind="Err"):
        super().__init__(msg)
        self.obj, self.at, self.kind = obj, at, kind


class _UserErrorAt(MagmaError):
    """A runtime error Magma reports as "User error: ..." (not "Runtime
    error"), at its source line, as a collection literal with no valid
    universe is: a file stops there, as at a runtime error."""


_pos = [0, 0]


_LOST = set()  # the top-level variables that had a value in the running statement and lost it (_forget): a read of one is
# Magma's runtime error, which catch takes, not that of an undeclared name


def _here(line, col):
    global _cat_credit, _cat_free, _cat_grew
    _pos[0], _pos[1] = line, col
    del _pos[2:]  # (the time statements that an error ended)
    # (each top-level statement starts outside any permutation group's context: one an interrupt (Ctrl-C, not an
    # Exception, so not _report's) left during the last statement doesn't make a later bare (1, 2) a cycle)
    del _CYCLE_CTX[:]
    del _UNIVS[:]
    _LOST.clear()
    _cat_credit = None
    if _cat_grew < 2:
        _cat_free, _cat_grew = None, 0  # (what one statement keeps doesn't tell of the next one)


_src = ["<magma>", [], None]  # name, lines, mode


def _source(name, text, mode=None):
    """How errors behave (src/magma.ts Recover), checked against Magma 2.18:
    "session" (input from stdin, as Magma's interactive session reads it):
    every error is reported and the input goes on; "file": a runtime or
    syntax error stops it, an undeclared identifier does not; None (no
    recovery: notebook and kernel cells): every error stops it."""
    if mode not in (None, "file", "session"):
        raise ValueError("unknown mode %r" % (mode,))
    _src[0], _src[1], _src[2] = name, text.split("\n"), mode


def _where(line, col, frames="", lines=None):
    """The source line with a caret under column `col`, after Magma's
    'In file' header (which a session leaves out), and before both the
    frames of the user calls an error ended (_frames_text).  lines: the
    source the line is in (a function's body, defined at an earlier
    prompt), else the current one."""
    lines = _src[1] if lines is None else lines
    text = lines[line - 1] if 0 < line <= len(lines) else ""
    head = "" if _src[2] == "session" else 'In file "%s", line %d, column %d:\n' % (_src[0], line, col)
    return "\n%s%s>> %s\n%s^\n" % (frames, head, text, " " * (col + 2))


# ------------------------------------------------------------------ call frames

# Magma 2.18-5 lists the user calls a runtime error ends before its source line, outermost first: each as name(,
# a line "    p: value" per parameter (comma-separated; its value then, printed at Magma's Minimal level on one line,
# at most 60 characters and then "..."), and ")"; the source line is then the one in the innermost body where the
# error happened.  An error statement's (error "...") lists none.  A function's name is the variable an
# assignment of it named (h := function ...), or the name it was defined with; one never named is [file:line],
# the line its definition starts on (in a session, <main> and that line counted without the empty ones).

def _names(names):
    """a function's parameters, given as one string "a,~b,c=c_" (the translator's form: ~ a reference parameter,
    =py its Python name where it differs), as (Magma name, Python name, reference) each"""
    out = []
    for n in names.split(",") if names else ():
        ref = n.startswith("~")
        m, _, py = n[ref:].partition("=")
        out.append((m, py or m, ref))
    return tuple(out)


def _fninfo(f, label, line, names, procedure, opts=None):
    """A user function made (a function or procedure's def, or _func's wrapper of a func< >): what its frame shows
    (its label, the line its definition starts on, the source that line is in, its parameters) and how it prints,
    as Magma's Minimal level does (function(x) ... end function)."""
    params = _names(names)
    f._mframe = (label, line, _src[1], params)
    f._mparams = tuple(("~" if r else "") + m for m, _, r in params)
    f._mproc = procedure
    f._mcount = -2 if procedure else len(params)  # (what _call compares with a call's: -2, always looked at)
    if opts is not None:
        # (the parameters it declares, Python names: a call's others are refused before it starts, _kw_check)
        f._mopts = frozenset(opts.split(",")) if opts else frozenset()
    return f


def _program_of(f):
    """The function a call reaches through f: past bound parameters (_KwBound) and a filled forward cell."""
    if isinstance(f, _KwBound):
        f = f.f
    if isinstance(f, _CellCall):
        f = f.cell
    if isinstance(f, _Cell) and f.value is not None:
        f = f.value
    return f


def _opts_ok(f, names, pos, nargs):
    """f, about to be called directly (a program's function by its name) with `nargs` arguments and the parameters
    `names` (Python's), inside an expression: _kw_check's checks, at the call's "(", before anything of the call is
    evaluated.  (A direct call, not through _call: a recursion takes no more stack than before.)"""
    if getattr(f, "_mproc", False):
        raise MagmaError("Attempt to call user procedure as a function", None, True, pos)
    _kw_check(f, nargs, dict.fromkeys(names), pos, False)
    return f


def _opts_ok_stmt(f, names, pos, nargs):
    """_opts_ok, the call being a whole statement (a procedure call): Magma says "in procedure call"."""
    _kw_check(f, nargs, dict.fromkeys(names), pos)
    return f


def _kw_refuse(f, kw):
    """A user program called with parameters it doesn't declare (its signature gathered them, so none was bound to
    an argument or a captured name): Magma 2.18-5's refusal before the program runs (#7438)."""
    opts = getattr(f, "_mopts", None) or frozenset()
    k = next(iter(kw))
    if not opts:
        raise MagmaError("No parameters are possible", "procedure call", False)
    name = _spelled(k)
    raise MagmaError("Parameter '%s' is not defined for this function" % name, "procedure call", False)


def _kw_check(f, nargs, kw, pos=None, stmt=True):
    """A call of a user program with parameters, checked as Magma 2.18-5 checks it before the program starts: its
    arguments' count first, then each parameter one it declares ("No parameters are possible" when it declares
    none).  A parameter it doesn't declare is never bound to an argument or a name it captured (#7438).  A call
    that is a whole statement (stmt) says "in procedure call", and no empty line follows a parameter's error; one
    inside an expression (_call; _call_bare makes its own a statement's) says neither."""
    target = _program_of(f)
    params = getattr(target, "_mparams", None)
    opts = getattr(target, "_mopts", None)
    if params is None or opts is None or not kw:
        return
    where = "procedure call" if stmt else None
    if nargs != len(params):
        raise MagmaError("Number of arguments (%d) does not equal expected number of arguments (%d)" % (nargs, len(params)),
                         where, False, pos)
    for k in kw:
        if k not in opts:
            if not opts:
                raise MagmaError("No parameters are possible", where, not stmt, pos)
            raise MagmaError("Parameter '%s' is not defined for this function" % _spelled(k), where, not stmt, pos)


_UNASSIGNED = object()  # (a variable without a value: passed by reference, or deleted in the body: <unassigned> in Magma's frame)


def _frame(e, f, loc, pos):
    """e leaving a call of the user function f (its body's handler): its frame put first among those e has met
    (the innermost met first, so outermost first in the end), its parameters' values those of the body's locals
    then (loc); the innermost also gives where in its body the error happened (pos: the statement's start, for an
    error without a place of its own).  An error statement's (error "...") lists none, as Magma's."""
    info = getattr(f, "_mframe", None)
    if info is None:
        return
    label, line, lines, params = info
    loc = _refs_back(e, params, loc)
    if isinstance(e, _UserError) and e.at is None:
        return
    if getattr(e, "no_return", 0):
        e.no_return -= 1
        if e.no_return:
            return  # (the function it left: Magma lists the call no more)
    values = [(m, loc.get(py, _UNASSIGNED)) for m, py, _ in params]
    _frame_put(e, label, line, lines, [(m, _UNASSIGNED if v is _NOVAL else v) for m, v in values], pos)


def _refs_back(e, params, loc):
    """e leaving a call whose references are among params: their values then, by position (_refcall gives them to the
    variables passed, which keep what was done before the error, as Magma's do); a deleted one gives _NOVAL.  loc,
    with what a call inside it left in the variables passed to it."""
    pend = getattr(e, "_mpend", None)
    if pend:
        loc = {**loc, **pend}
        mal = loc.get("_mal")
        if mal is not None:  # (references that are one variable: each has what the call did to one)
            refs = [py for _, py, ref in params if ref]
            for j, py in enumerate(refs):
                if py in pend:
                    loc.update((q, pend[py]) for i, q in enumerate(refs) if mal[i] == mal[j])
    # (one without a value now: the caller's variable has none either)
    back = {k: loc.get(py, _NOVAL) for k, (_, py, ref) in enumerate(params) if ref}
    if back or pend or hasattr(e, "_mback"):
        try:
            e._mback, e._mpend = back, {}
        except AttributeError:
            pass  # (an exception that takes no attributes)
    return loc


def _ref_delete(name):
    """delete a, for a reference a of the procedure: Magma's error, and the variable keeps its value."""
    raise MagmaError('Variable "%s" has already been deleted' % name, "delete", False)


def _refs_given(e, refs, to):
    """After an error in a procedure called with references: the variables they are, to = (the top level's globals or
    None, the call's place, a name or None for each), given what the call left in them (_refs_back)."""
    back, g = getattr(e, "_mback", None), to[0]
    if not back:
        return
    got = {py: back[i] for i, py in zip(refs, to[2:]) if py is not None and i in back}
    e._mback = {}
    if g is None:
        e._mpend = got  # (the function's that called: its handler or its try takes them)
        return
    s = g.get("_magma_session")
    for n, v in got.items():
        if v is _NOVAL:  # (a quantifier that found no witness: the variable has no value now)
            if n in g:
                del g[n]
            _forget(g, n)
            continue
        g[n] = v
        if isinstance(s, dict):
            s[n] = v


def _frame_put(e, label, line, lines, values, pos):
    frames = getattr(e, "_mframes", None)
    if frames is None:
        frames = []
        try:
            e._mframes = frames
            e._mbody = (pos, lines)
        except AttributeError:
            return  # (an exception that takes no attributes: no frames)
    frames.insert(0, (label, line, lines, values))


def _func(f, label, line, names, body_line, body_col, opts):
    """func< params | body >: the lambda, its calls' frames given as a function's are; an error in its body with
    no place of its own is said at the body's start.  A call with other arguments than its parameters, or a
    keyword that isn't one of its optional parameters, never starts (no frame)."""
    params = _names(names)
    n, keys = len(params), frozenset(opts.split(",")) if opts else frozenset()

    def call(*args, **kw):
        if kw and not keys.issuperset(kw):
            # (a parameter it doesn't declare: refused before the lambda binds it to an argument or a captured
            # name, its arguments' count first, as Magma's, #7438)
            _kw_check(call, len(args), kw)
        if len(args) != n or not keys.issuperset(kw):
            return f(*args, **kw)
        try:
            return f(*args, **kw)
        except Exception as e:
            _func_frame(call, e, args)
            raise
    # (what _call needs to call the lambda itself, its frame put by _call's handler: a call through _call, as $$'s,
    # adds no frame of the wrapper's to the stack, so recursion goes as deep as before frames)
    call._mfunc = (f, n, keys, params, (body_line, body_col))
    call._mfunc_raw = f
    return _fninfo(call, label, line, names, False, opts or "")


def _call_frame(f, e, args, kw):
    """e leaving _call's call of f: if f is a func< > whose call started (its arguments its parameters), its frame."""
    if type(f) is _FUNCTION:
        inner = f.__dict__.get("_mfunc")
        if inner is not None and len(args) == inner[1] and inner[2].issuperset(kw):
            _func_frame(f, e, args)


def _func_frame(call, e, args):
    """e leaving a call of the func< > call (_func's wrapper) with arguments args: its frame (_frame_put)."""
    if not isinstance(e, _UserError) or e.at is not None:
        _, _, _, params, at = call._mfunc
        label, line, lines, _ = call._mframe
        _frame_put(e, label, line, lines, [(m, v) for (m, _, _), v in zip(params, args)], at)


def _frames(e):
    """The calls of user functions an error ended (_frame), outermost first: each (label, line, source lines,
    [(name, value)]); and where in the innermost body it happened, (line, col) or None, with that body's source
    lines."""
    frames = getattr(e, "_mframes", None)
    if not frames:
        return [], None, None
    pos, lines = e._mbody
    return frames, pos, lines


def _frame_part(v):
    """v with each long sequence, list or tuple of scalars and finite field elements only cut to its first members, which
    print as the beginning of its text and fill what a frame shows (at least two characters each).  One with any other
    member is kept whole: a matrix or a sequence in it, wherever it is, changes how all of it is laid out."""
    if type(v) not in (MSeq, MTuple, MList) or not len(v):
        return v
    if all(t in _SCALARS or _is_ff(x) for t, x in {type(x): x for x in v}.items()):
        if len(v) <= _FRAME_VALUE:
            return v
        xs = v[:_FRAME_VALUE]
    else:
        xs = [x if type(x) in _SCALARS else _frame_part(x) for x in v]
    return MSeq(xs, v.universe, getattr(v, "sample", None)) if type(v) is MSeq else type(v)(xs)


_FRAME_VALUE = 60


def _frame_value(v):
    """v as a frame shows it: Magma's Minimal printing, its lines joined, cut at 60 characters."""
    if v is _UNASSIGNED:
        return "<unassigned>"
    try:
        if isinstance(v, _MFinField):
            q = int(v.K.order())
            p = int(v.K.characteristic())
            k = 0
            while p ** k < q:
                k += 1
            s = "GF(%d)" % q if k == 1 else "GF(%d^%d)" % (p, k)
        elif callable(v) and getattr(v, "__wrapped__", None) is not None and globals().get(getattr(v, "__name__", None)) is v:
            s = "Intrinsic '%s'\n" % v.__name__
        elif isinstance(v, str):
            s = v
        else:
            # (a value printed over several lines is one line here: [ [ 1, 2 ], [ 3, 4 ] ])
            s = _re.sub(r"\n\s*", " ", _str(_frame_part(v)))
    except Exception:
        s = "<value>"
    s = s.replace("\n", " ")
    return s if len(s) <= _FRAME_VALUE else s[:_FRAME_VALUE] + "..."


def _frames_text(frames):
    """The frames an error ended (_frames), as Magma prints them before its source line, or ""."""
    out = []
    for label, line, lines, params in frames:
        if label is None:
            if _src[2] == "session":
                label = "[<main>:%d]" % sum(1 for t in lines[:line] if t.strip())
            else:
                label = "[%s:%d]" % (_src[0], line)
        text = ",\n".join("    %s: %s" % (n, _frame_value(v)) for n, v in params)
        out.append("%s(\n%s%s)\n" % (label, text, "\n" if text else ""))
    return "".join(out)


def _undeclared(name, line, col):
    """Where `name` is first used at or after (line, col), as Magma points at
    an undeclared identifier."""
    # (or written as a literal identifier, 'name': Magma points at its quote)
    rx = _re.compile(r"(?<![A-Za-z0-9_'])%s(?![A-Za-z0-9_])|'%s'" % (_re.escape(name), _re.escape(name)))
    for k in range(line - 1, len(_src[1])):
        start = col - 1 if k == line - 1 else 0
        m = rx.search(_src[1][k], start)
        if m:
            return k + 1, m.start() + 1
    return line, col


_ARITY = _re.compile(r"([A-Za-z_][A-Za-z0-9_]*)\(\) (takes|missing|got an unexpected keyword argument '([A-Za-z_][A-Za-z0-9_]*)'|got multiple values)")


def _unsupported_call(e):
    """A Python exception that says Sagebrush lacks something, in those
    words, or None.  An intrinsic called with arguments or a parameter
    its Python function doesn't take (Random(1, 4), Newforms(I, S),
    Order(G : Strategy := "Easy")) is a form Sagebrush doesn't have yet,
    not a Python TypeError; so is a NotImplementedError, and the
    curve-table LookupError.  (Python's message names the function: this
    runtime has no traceback to tell a call's boundary.)"""
    if isinstance(e, _memguard.SagebrushMemoryError):
        return str(e)  # a memory guard's refusal is not a missing feature (item D)
    if isinstance(e, NotImplementedError):
        return "not supported yet: %s" % e if str(e) else "not supported yet"
    if type(e) is LookupError:
        return "not supported yet: %s" % e
    if isinstance(e, (TypeError, AttributeError)) and _MADE and _re.search(
            r"\b(_AbGroup|_AbElt|_MPolyQuotient|_MPrincipalIdeal|QuotientElement)\b", str(e)):
        return "this function is not supported yet for quotient rings, abelian groups, ideals and their elements"
    if isinstance(e, TypeError):
        m = _ARITY.match(str(e))
        if m and not m.group(1).startswith("_") and callable(globals().get(m.group(1))):
            if m.group(3):
                return "%s with the parameter %s is not supported yet" % (m.group(1), m.group(3))
            return "%s with these arguments is not supported yet" % m.group(1)
    return None


_ABSENT = []  # [name -> alternative], from the catalog, once


def _absent_alternative(name):
    """The alternative the Magma catalog gives for an intrinsic Sagebrush
    doesn't have (an entry of status absent), or None.  (Read once; no
    catalog, no alternatives: the message is as before.)"""
    if not _ABSENT:
        table = {}
        try:
            import _catalog
            for _, e in _catalog.load("magma"):
                if e.get("status") == "absent" and e.get("alternative") and e["name"] not in table:
                    table[e["name"]] = e["alternative"]
        except Exception:
            table = {}
        _ABSENT.append(table)
    return _ABSENT[0].get(name)


# Magma's file, process, environment and socket intrinsics: refused by name (Sagebrush has no file or process
# route from Magma code), and, unlike another intrinsic Sagebrush lacks, they don't stop a file (_report)
_FILE_PROCESS_NAMES = frozenset((
    "Attach AttachSpec ChangeDirectory Detach DetachSpec Flush GetCurrentDirectory GetEnv Getc Getpid Gets Getuid "
    "Open POpen Pipe PrintFile PrintFileMagma Puts Read ReadBinary ReadBytes Rewind Seek SetLogFile SetOutputFile "
    "Socket System Tell UnsetLogFile UnsetOutputFile WaitForConnection Write WriteBinary WriteBytes").split())


def _report(e, line, col):
    """A runtime error, reported as Magma does; then a file stops and a
    session goes on."""
    if isinstance(e, SystemExit):
        raise e
    if isinstance(e, _Rejected):
        _compile_error(e.line, e.col, e.msg)
        return
    # (no permutation group's context outlives the statement an error ends: _ctx_enter's, and _univ_enter's
    # universes)
    del _CYCLE_CTX[:]
    del _UNIVS[:]
    m = _re.match(r"name '([A-Za-z_][A-Za-z0-9_]*)' is not defined", str(e)) if isinstance(e, NameError) else None
    if m and m.group(1) in _LOST:
        line, col = getattr(e, "_mpos", None) or _undeclared(_spelled(m.group(1)), line, col)
        _sys.stdout.write("%sRuntime error: Variable '%s' has not been initialized\n\n" % (_where(line, col), _spelled(m.group(1))))
        if _src[2] != "session":
            raise SystemExit(1)
        return
    if m:
        # Magma rejects a statement that uses an undeclared identifier
        # (before running it) and goes on, in a file too
        name = m.group(1)
        # (the Magma name: _spelled, so GrpPC__ is Magma's GrpPC_, never GrpPC)
        name = _spelled(name)
        line, col = getattr(e, "_mpos", None) or _undeclared(name, line, col)
        if name in ("SetSeed", "GetSeed"):
            _SEEDED.append(True)
        if _is_intrinsic_name(name):
            # one of Magma's intrinsics that Sagebrush doesn't have: said so,
            # not as an undeclared name (Magma has it)
            # (Sagebrush's own message, which Magma doesn't print: one line,
            # with the catalog's alternative where it has one, as agents
            # read refusals)
            alt = _absent_alternative(name)
            _sys.stdout.write("%sUser error: '%s' is a Magma intrinsic not implemented in Sagebrush%s\n"
                              % (_where(line, col), name, "; instead: " + alt if alt else ""))
            # (and a file stops, with exit status 1, as at a runtime error:
            # Magma has the intrinsic, so what follows would run on what it
            # didn't compute; a session goes on.  A file, process,
            # environment or socket intrinsic, which Sagebrush refuses by
            # name on purpose, is reported and the file goes on, as before)
            if _src[2] != "session" and name not in _FILE_PROCESS_NAMES:
                raise SystemExit(1)
        elif _is_type_name(name):
            # (one of Magma's type names, GrpPC: said so, and a file stops, as for an intrinsic)
            _sys.stdout.write("%sUser error: the Magma type '%s' is not supported yet\n" % (_where(line, col), name))
            if _src[2] != "session":
                raise SystemExit(1)
        else:
            # (wrapped at 80 columns, as Magma wraps it)
            _sys.stdout.write("%s%s\n" % (_where(line, col), _wrap("User error: Identifier '%s' has not been declared or assigned" % name, 0, 0)))
        if _src[2] is None:
            raise SystemExit(1)  # no recovery: a cell stops, as before
        return
    if isinstance(e, _UserError):
        at = ""
        if e.at is not None:
            frames, _, lines = _frames(e)
            at = _frames_text(frames) + _where(*e.at, "", lines if frames else None)[1:]
        _sys.stdout.write("%s%s\n" % (at, _wrap("Runtime error: %s" % e, 0, 0)))
    else:
        um = _re.search(r"local variable '([A-Za-z_][A-Za-z0-9_]*)'", str(e)) if isinstance(e, UnboundLocalError) else None
        if um is None and isinstance(e, NameError):
            # (the same read from a lambda the code made, a long operator chain's operand: Python's free variable)
            um = _re.search(r"free variable '([A-Za-z_][A-Za-z0-9_]*)'", str(e))
        if um:
            # a function's local read before it is assigned: Magma's words
            v = um.group(1)
            msg = "Variable '%s' has not been initialized" % _spelled(v)
        else:
            msg = str(e) if isinstance(e, MagmaError) else _unsupported_call(e) or "%s: %s" % (type(e).__name__, e)
            full = _engine_full(e)
            if full is not None:
                msg = str(full)
        where = getattr(e, "where", None)
        blank = "\n" if getattr(e, "blank", True) else ""
        # (an error inside a user function: the calls it ended, and where in the innermost body, the error's own
        # place or its statement's, in the source that body is in)
        frames, body, lines = _frames(e)
        line, col = getattr(e, "pos", None) or body or (line, col)
        # Magma wraps the message at 80 columns, as it prints values
        text = ("User error: %s" % msg if isinstance(e, _UserErrorAt)
                else "Runtime error%s: %s" % (" in " + where if where else "", msg))
        _sys.stdout.write("%s%s\n%s" % (_where(line, col, _frames_text(frames), lines if frames else None), _wrap(text, 0, 0), blank))
    if _src[2] != "session":
        raise SystemExit(1)


def _compile_error(line, col, msg):
    """A statement Magma rejects before running it ("User error: ..."):
    reported, and the next statement runs (in a file too); a cell (no
    recovery) stops."""
    _sys.stdout.write("%s%s\n" % (_where(line, col), _wrap("User error: " + msg, 0, 0)))
    if _src[2] is None:
        raise SystemExit(1)


def _syntax_error(line, col, detail, unsupported=False):
    """A syntax error at (line, col) (line 0: at the end of the input), in
    Magma's words on stdout; the parser's reason goes to stderr.  A
    construct of Magma's that Sagebrush doesn't have yet (unsupported) is
    said so on stdout, not called bad syntax."""
    if line and unsupported:
        _sys.stdout.write("%sUser error: %s\n" % (_where(line, col), detail))
    elif line:
        _sys.stdout.write("%sUser error: bad syntax\n" % _where(line, col))
    else:
        _sys.stdout.write("\nUser error: syntax error at end of input\n")
    _sys.stderr.write("sagebrush: bad syntax: %s (%s, line %d)\n" % (detail, _src[0], line or len(_src[1])))
    if _src[2] != "session" or not line:
        raise SystemExit(1)


def _quit():
    raise SystemExit(0)


def _error(args, pos=None):
    if len(args) == 1 and _is_err(args[0]):
        # (an error object raised (again): its words, at this statement unless it came from an error statement)
        x = args[0]
        raise _UserError(_str(x.obj), x.obj, None if x.position == "" else pos, x.type)
    text = " ".join(_str(a) for a in args)
    raise _UserError(text, text)


def _is_err(x):
    """Whether x is an error object (_magma_try.py)."""
    return type(x).__name__ == "MErr"


def Error(*args):
    import _magma_try
    return _magma_try.error_object([_own(x) for x in args])


def _try():
    """At a try: what its statements may leave half done, for _caught."""
    return len(_CYCLE_CTX), len(_UNIVS), len(_LOOPS), len(_pos), len(_CALLPOS)


def _caught(e, marks, iters, pos, f=None, values=None):
    """At a try's catch: the error object for e, and the values that references passed in it have now; e goes on if
    it is no error of the program's (_magma_try.py).  What the statements left half done is undone: the contexts of
    permutation groups, the loops at the top level (their variables get their values back) and the iterators."""
    global _cat_credit
    import _magma_try
    pend = getattr(e, "_mpend", None) or {}
    err = _magma_try.caught(e, pos, f, values)
    if err is None:
        raise e
    a, b, c, d, k = marks
    del _CYCLE_CTX[a:], _UNIVS[b:], _pos[d:], _CALLPOS[k:]
    while len(_LOOPS) > c:
        _loop_restore(*_LOOPS[-1])
    if iters is not None:
        while len(iters[0]) > iters[1]:
            iters[0].pop().close()
    _cat_credit = None
    return err, pend


def _assert(c):
    if not _bool(c):
        raise MagmaError("Assertion failed", "assert", False)


# ------------------------------------------------------------------ return values

class Multi(tuple):
    """Several return values: the first in an expression, all when printed."""

    show = None  # how many to print (Factorization prints one)


def _multi(vals, show=None):
    m = Multi(vals)
    m.show = show
    return m


class _Default:
    """An optional parameter not given: the function reads its default itself, when called (src/magma.ts
    optionalDefaults)."""

    __slots__ = ()

    def __repr__(self):
        return "<default>"


_DFLT = _Default()


class Ref1:
    __slots__ = ("v",)

    def __init__(self, v):
        self.v = v


class _Kept:
    """A variable's own value v, written into in place by Append(~S, x) or S cat:= T: nothing else holds it (_mine), so
    that putting it back in the variable copies nothing (_own).  more: what is still to
    be put at the end of v, a part of the variable (_append_part, _cat_part): only when everything that holds the part has
    taken the assignment (_assign_path), so that a refused one changes nothing, and the part's index, S[#S[1]], is
    evaluated before."""

    __slots__ = ("v", "more")

    def __init__(self, v, more=None):
        self.v = v
        self.more = more

    def grown(self):
        """v with all that belongs to it."""
        v, more = self.v, self.more
        if more is not None:
            self.more = None
            if type(v) is MSeq:
                was = _rows_level(v)
                v.extend(more)
                _settle(v)
                _row_written(v, -1, was)
            else:
                v.extend(more)
        return v

    def apart(self):
        """The same as a new sequence, v left as it is."""
        t = _apart(self.v)
        t.extend(self.more or ())
        return t


class RefK:
    __slots__ = ("vs",)

    def __init__(self, vs):
        self.vs = vs


def _first(v):
    if v is None or type(v) in _REFS:
        # (a procedure called through a name that wasn't known to be one: _call says it before the call)
        raise MagmaError("Attempt to call user procedure as a function")
    return v[0] if isinstance(v, Multi) else v


_REFS = (Ref1, RefK)


class _NoValue:
    """A missing return value (return x, _;): a variable assigned it by a
    multiple assignment becomes unassigned, and printing leaves it out."""

    def __repr__(self):
        return "_"


_NOVAL = _NoValue()
_HIDDEN = object()  # unprinted results of a call such as Factorization, in a previous print


def _present(v):
    """A value assigned to an element or a field: not a missing one."""
    if v is _NOVAL:
        raise MagmaError("assigning a missing return value (_) to an element or field is not supported yet")
    return v


def _values(v, n, pos=None, skip=()):
    """a, b := e: e's first n values (Magma's words, at the :=, when it has
    fewer); a value assigned to _ (its index in skip) is never refused."""
    # IsIsomorphic returns no map on failure. Magma accepts b, _, _ in
    # that case without supplying a third value to a named target.
    if v is _NO_ISOMORPHISM and n == 3 and skip == (1, 2):
        n = 1
    m = len(v) if isinstance(v, Multi) else 1
    if isinstance(v, Multi) and any(x is _HIDDEN and k not in skip for k, x in enumerate(v[:n])):
        raise MagmaError("assigning hidden results from a previous print is not supported yet", ":=", False, pos)
    if m < n:
        raise MagmaError("Expected to assign %d value(s) but only computed %d value(s)" % (n, m), ":=", False, pos)
    if isinstance(v, Multi):
        for k, x in enumerate(v[:n]):
            # (a value Sagebrush doesn't model: refused at the :=, unless assigned to _ (a further value
            # _ValueNotModelled holds is refused where it is printed or used instead, so that a, _ := f()
            # discards it))
            if isinstance(x, _IsoNotModelled) and (not isinstance(x, _ValueNotModelled) or x.at_assign) and k not in skip:
                x._refuse()
        return list(v[:n])
    return [v]


def _where_values(v, n, pos, skip=()):
    """The n values of x, y where x, y is v (those of _ at the indices skip)."""
    m = len(v) if isinstance(v, Multi) else 1
    if m < n:
        raise MagmaError("Expected %d values for 'where' identifiers but only computed %d value(s)" % (n, m), None, True, pos)
    return _values(v, n, pos, skip)


def _where_value(values, k, second):
    """What binds a where's name k in the first round of its loop (src/magma.ts where): nothing if the call didn't
    return that value.  The second has run the code already."""
    return () if values[k] is _NOVAL and not second else (values[k],)


class _Rejected(Exception):
    """A definition Magma rejects before running it, found where it is made: reported as Magma's "User error" at
    (line, col) (_report)."""

    def __init__(self, line, col, msg):
        super().__init__(msg)
        self.line, self.col, self.msg = line, col, msg


def _redeclared(read, name, at, decl):
    """A default that reads an optional parameter declared after it (src/magma.ts readCheck): the name undeclared
    where the function is defined is Magma's error at the read; declared, the parameter is its redeclaration."""
    try:
        read()
    except NameError:
        e = NameError("name '%s' is not defined" % name)
        e._mpos = at
        raise e
    raise _Rejected(decl[0], decl[1], "Illegal redeclaration of variable '%s'" % _spelled(name))


def _fill(given, defaults):
    """func< >'s optional parameters: each one given, or its default (defaults[k], called with those before it,
    already filled), in order."""
    out = []
    for v, d in zip(given, defaults):
        out.append(d(*out) if v is _DFLT else v)
    return out


def _ref_groups(keys):
    """A call's reference arguments as variables (src/magma.ts: a name, or a procedure's own reference parameter's
    variable): each one's first position among them, or None when all are different."""
    ids = tuple(keys.index(k) for k in keys)
    return ids if len(set(ids)) < len(ids) else None


def _aliased(mal, k, refs):
    """A procedure's reference parameters after a write to the k-th (src/magma.ts syncAliases): those the call
    passed the same variable at (mal: each one's first position) take its value; the others keep theirs (every one
    but the k-th, in order)."""
    return [refs[k] if mal[j] == mal[k] else v for j, v in enumerate(refs) if j != k]


def _ref_value(names, name, session=None):
    """The variable `name` of names (locals()), passed by reference: its value, or _UNASSIGNED when it has none, as
    Magma's P(~x) before x := ... (at the top level: as `assigned x` has it, _assigned_name)."""
    v = names.get(name, _UNASSIGNED)
    if v is _NOVAL:
        return _UNASSIGNED
    if session is None or name in session or v is _UNASSIGNED or _assigned_name(lambda: v, name, session):
        return v
    return _UNASSIGNED


def _ref1(r):
    # a user procedure returns Ref1; an intrinsic procedure, the new value
    return r.v if isinstance(r, Ref1) else r


def _refk(r, k):
    return r.vs[k]


def _named(f, name):
    f.__name__ = name
    return f


class _Undeclared:
    """What a function, func< > or map rule captures for a free name that is
    one of Magma's intrinsics Sagebrush doesn't have (Magma accepts the
    definition).  It never acts as a value: every read of the name in the
    body checks for it and is the error "'X' is a Magma intrinsic not
    implemented in Sagebrush" (src/magma.ts, `x if x is not _mU else
    _m._missing(...)`; map rules: _val); a nested definition's capture
    passes it on.  Its own operations fail too, should it be reached any
    other way (CORR-55A-1)."""

    __slots__ = ()

    def _fail(self, *args, **kw):
        raise MagmaError("a Magma intrinsic not implemented in Sagebrush was used")

    __call__ = __getitem__ = __iter__ = __len__ = __bool__ = __eq__ = __ne__ = __hash__ = _fail
    __repr__ = __str__ = __neg__ = __pos__ = __lt__ = __le__ = __gt__ = __ge__ = _fail
    __add__ = __radd__ = __sub__ = __rsub__ = __mul__ = __rmul__ = __truediv__ = __rtruediv__ = _fail
    __pow__ = __rpow__ = __mod__ = __rmod__ = __floordiv__ = __rfloordiv__ = _fail

    def __getattr__(self, attr):
        self._fail()


_UNDECLARED = _Undeclared()


def _missing(name, pos=None):
    """A read of a captured name that is an intrinsic Sagebrush doesn't
    have: the error, where it is read (_report says what it is)."""
    e = NameError("name '%s' is not defined" % name)
    e._mpos = pos
    raise e


_INTRINSIC_NAMES = None


_TYPE_NAMES = None


def _is_type_name(name):
    """Whether name is one of Magma's type names (categories) Sagebrush
    doesn't have (lib/_magma_names.py TYPES)."""
    global _TYPE_NAMES
    if _TYPE_NAMES is None:
        import _magma_names
        _TYPE_NAMES = frozenset(_magma_names.TYPES.split())
    return name in _TYPE_NAMES


def _is_intrinsic_name(name):
    """Whether name is one of Magma's intrinsics (the names its Handbook
    documents; lib/_magma_names.py, loaded the first time it is needed)."""
    global _INTRINSIC_NAMES
    if _INTRINSIC_NAMES is None:
        import _magma_names
        _INTRINSIC_NAMES = frozenset(_magma_names.NAMES.split() + _magma_names.EXTRA.split())
    return name in _INTRINSIC_NAMES


def _uninitialized(name, pos=None):
    """A comprehension's set reading its own loop variable: Magma's error at
    that read, when it is evaluated (src/magma.ts comprehension)."""
    raise MagmaError("Variable '%s' has not been initialized" % name, None, True, pos)


def _read_at(f, pos):
    """f(), the outermost set of a comprehension reading a name of an inner
    clause from outside it: an undeclared one is said at this read, as
    Magma says it (src/magma.ts comprehension)."""
    try:
        return f()
    except NameError as e:
        if getattr(e, "_mpos", None) is None:
            e._mpos = pos
        raise


def _declared_at(f, pos):
    """The check that a name read in an arm of a select is declared, whichever arm runs (src/magma.ts selectArms).  One
    a where around it leaves without a value (_where_value) is: Python's error for it speaks of a free variable."""
    try:
        _read_at(f, pos)
    except NameError as e:
        if "free variable" not in str(e):
            raise


def _capture(read, name, pos=None):
    """A function's, func< >'s or map rule's capture of a free name, when
    it is made: its value (copied).  A name not bound then is
    - one of Magma's intrinsics that Sagebrush doesn't have yet:
      _UNDECLARED, an error where it is read (Magma accepts the
      definition);
    - anything else: Magma rejects the definition (the undeclared-identifier
      error, at the name's first read), so it is not made.
    This is decided when the definition runs, so an assignment that was
    skipped or failed, or a delete in another cell, counts as Magma counts
    it."""
    try:
        v = read()
        # (an enclosing definition's capture of it: passed on)
        if v is _UNDECLARED:
            return v
        v = _own(v)
    except NameError:
        if _is_intrinsic_name(_spelled(name)) or _is_type_name(name):
            return _UNDECLARED
        e = NameError("name '%s' is not defined" % name)
        e._mpos = pos
        raise e
    # an unresolved forward (declared in another input): called from the
    # body, as a call from a body is in Magma
    return _CellCall(v) if isinstance(v, _Cell) else v


class _CellCall:
    """A function's capture of an unresolved forward cell."""

    __slots__ = ("cell",)

    def __init__(self, cell):
        self.cell = cell

    def __call__(self, *args, **kw):
        return self.cell.get()(*args, **kw)

    def __repr__(self):
        return repr(self.cell)


_UNRESOLVED = "Illegal call of unresolved forward declared user program"


class _Cell:
    """forward f: the cell a function made before f's definition reads f
    from when it is called.  Each execution of the forward statement makes
    a new one; the next definition of f fills it (later ones don't)."""

    __slots__ = ("name", "value")

    def __init__(self, name):
        self.name, self.value = name, None

    def get(self):
        """The function, from inside a function's body."""
        if self.value is None:
            raise MagmaError(_UNRESOLVED)
        return self.value

    def set(self, f):
        self.value = f

    def fill(self, v, pos=None):
        """The value v of an assignment to the name, in the forward's scope: a program resolves it, anything else is
        Magma's error, and the name stays unresolved."""
        if self.value is None:
            v = _program_of(v)  # (another forward, resolved since it was captured)
            if not _user_fn(v):
                raise MagmaError("Forward declared variable must be resolved to a user program", ":=", False, pos)
            self.value = v
        return v

    def __call__(self, *args, **kw):
        # called through the name (also from a function made in a later
        # input, which captured the cell as the name's value)
        if self.value is None:
            raise MagmaError(_UNRESOLVED, "procedure call")
        return self.value(*args, **kw)

    def __repr__(self):
        return "Unresolved user program"


def _define_in(names, name, f):
    """A function definition of name in a scope, whose variables are names (globals() or locals()): fills the cell the
    name holds, an unresolved forward's (in this input or an earlier one), so that functions made before the
    definition call f."""
    c = names.get(name)
    if type(c) is _Cell and c.value is None:
        c.value = f


def _fill_in(names, name, v, pos=None):
    """The value v of an assignment to name, declared by forward in that scope: _Cell.fill where it is unresolved."""
    c = names.get(name)
    return c.fill(v, pos) if type(c) is _Cell else v


# ------------------------------------------------------------------ collections

class MSeq(list):
    """A Magma sequence: 1-based, printed [ 1, 2, 3 ]."""

    __slots__ = ("universe", "sample", "_inf", "_wit", "_null", "_usig", "_mine", "_held", "_kinds")

    def __init__(self, it=(), universe=None, sample=None):
        list.__init__(self, it)
        self.universe = universe
        # (_inf, the universe Magma infers for it, and _wit, its first
        # defined element, are set only once known: unset, they cost a
        # sequence nothing, as a large copy needs, HARD-756-1)
        # an element that stands for the universe when none is declared, kept
        # when the sequence is emptied (Magma's sequence keeps its universe)
        # (a hole stands for none: _remember, _first_defined)
        self.sample = sample if sample is not None or not len(self) or self[0] is _UNDEF else self[0]

    def __repr__(self):
        return _str(self)


def _is_poly(x):
    return isinstance(x, (_sp.Polynomial, _MFFPoly)) or _MMPoly is not None and isinstance(x, _MMPoly)


def _product_ring(R, S, pos):
    # A common parent is stricter than coercion by value: 1/2 can be
    # reduced mod 7, but Q and GF(7) have no common universe.
    if R is S or isinstance(R, _MModSpace) and R == S:
        return R
    if isinstance(R, _MModSpace) or isinstance(S, _MModSpace):
        return None
    if isinstance(R, (_MOrder, _MOrderField)) or isinstance(S, (_MOrder, _MOrderField)):
        # (an order goes into its field of fractions, both into the number field; an order and the rationals meet in the
        # field of fractions)
        K = (R if isinstance(R, (_MOrder, _MOrderField)) else S).K
        if R is _QQ or S is _QQ:
            return K._fractions
        if R is _ZZ or S is _ZZ:
            return S if R is _ZZ else R
        if any(getattr(U, "K", U) is not K for U in (R, S)):
            return None
        return next(U for T in (_NFField, _MOrderField) for U in (R, S) if isinstance(U, T))
    if isinstance(R, RealField_) and isinstance(S, RealField_):
        return R if R.prec <= S.prec else S  # (reals meet at the lower precision, in either order)
    if isinstance(R, _MComplexField) or isinstance(S, _MComplexField):
        # (complex numbers too, a real field with them)
        own = [U for U in (R, S) if isinstance(U, RealField_) or isinstance(U, _MComplexField)]
        return ComplexField(min(U.prec for U in own)) if all(U in own or U is _ZZ or U is _QQ for U in (R, S)) else None
    if isinstance(R, _MFinField) and isinstance(S, _MFinField):
        return _cat_field(MSeq([], R), MSeq([], S), pos)
    d, e = _udesc(R), _udesc(S)
    if d and e:
        # In particular a scalar only goes into a square matrix space.
        if _common(d, e) is not None:
            return None
        if d == e:
            return R
        for u, v in ((d, e), (e, d)):
            if u[0] == "Mat" and u[1] == u[2] and (v == ("Q",) or v[0] == "Mat"):  # (of a module over one ring only)
                return _smat.MatrixSpace(_sa.QQ, u[1], u[2])
    for u, v in ((R, S), (S, R)):
        if v is _ZZ:
            return u
        if v is _QQ and isinstance(u, (RealField_, _NFField)):
            return u
        if _udesc(u) == ("QX",) and _udesc(v) in (("Q",), ("ZX",)):
            return u
        if isinstance(u, _MMRing) and u.base is v:
            return u
        if isinstance(u, _MFFPolyRing) and u.F is v:
            return u
    return None


class _MPairUniverse:
    """A tuple's product of parents, including R x Z for roots and factors."""

    _magma_nowrap = True

    def __init__(self, rings):
        self.rings = rings

    def __repr__(self):
        return "Cartesian Product<%s>" % ", ".join(repr(R) for R in self.rings)

    def __eq__(self, other):
        return (isinstance(other, _MPairUniverse) and len(self.rings) == len(other.rings)
                and all(R is S or _cmpeq(R, S) for R, S in zip(self.rings, other.rings)))

    def __hash__(self):
        # Match parent equality even for separately made matrix spaces,
        # polynomial rings and quadratic fields.
        def key(R):
            if isinstance(R, _NFField) and getattr(R, "_quadratic", False):
                return tuple(R._f)
            if isinstance(R, RealField_):
                return R.prec
            return _udesc(R) or R

        return hash(tuple(key(R) for R in self.rings))

    def coerce(self, x, budget=None):
        if not isinstance(x, MTuple) or len(x) != len(self.rings):
            return _NOCOERCE
        if budget is None:
            budget = []
        out = []
        for R, v in zip(self.rings, x):
            if isinstance(v, (MSeq, MRange, MSet, MTuple)):
                return _NOCOERCE
            if isinstance(R, _MModSpace) or not _num(v) and (_is_poly(v) or isinstance(v, _MResElt)):
                v = _more().part_into(R, v)
            y = v if v is _NOCOERCE else _ff_into(R, v, budget) if isinstance(R, _MFinField) else v if isinstance(R, _MModSpace) else _coerce_struct(v, R)
            if isinstance(y, _smat.Matrix) and not isinstance(R, _MModSpace) and y.base_ring() != R.base_ring():
                y = y.change_ring(R.base_ring())
            if y is None or y is _NOCOERCE:
                return _NOCOERCE
            out.append(y)
        return MTuple(out)

    def _magma_contains(self, x):
        return _more().in_product(x, self)

    def _magma_coerce(self, x, budget=None):
        y = self.coerce(x, budget)
        if y is _NOCOERCE:
            raise MagmaError("Illegal coercion", "'!'", True)
        return y

    def common(self, other, pos):
        if len(self.rings) != len(other.rings):
            return None
        rings = []
        for R, S in zip(self.rings, other.rings):
            u = _product_ring(R, S, pos)
            if u is None:
                return None
            rings.append(u)
        return _MPairUniverse(tuple(rings))

    def admit_polynomials(self, *sequences):
        for i, R in enumerate(self.rings):
            if isinstance(R, _MMRing):
                R.admit_length(sum(len(s) for s in sequences))
                R.admit_items(x[i] for s in sequences for x in s
                              if isinstance(x, MTuple) and len(x) == len(self.rings))

    def cat(self, a, b, pos):
        # Scalar promotion can create a dense matrix for every row.
        entries = 0
        for i, R in enumerate(self.rings):
            if isinstance(R, _smat.MatrixSpace_):
                made = sum(1 for s in (a, b) for x in s if x is not _UNDEF and _desc(x[i]) != _udesc(R))
                entries += made * R.nrows() * R.ncols()
                if entries > _COLLECT_MAX:
                    raise _collect_refusal()
        self.admit_polynomials(a, b)
        budget = []

        def pair(x):
            y = x if x is _UNDEF else self.coerce(x, budget)
            if y is _NOCOERCE:
                raise MagmaError("Incompatible sequences", "'cat'", True, pos)
            return y

        # Nested assignment can replace a coordinate without changing
        # the declared product. Check every defined row, even our own.
        return MSeq(_collect(pair(x) for x in _itertools.chain(a, b)), self)


class _MIntFact(MSeq):
    """An integer's factorization, Magma's RngIntEltFact: the sequence of
    <prime, exponent> pairs, printed and indexed as that sequence."""

    __slots__ = ()

    @staticmethod
    def _table_copy(v, t):
        # (an assigned copy, F := Factorization(n), is a factorization too)
        return _MIntFact(t, v.universe)


def _fact_like(old, new):
    """new, the component of a tuple in old's place: an integer's factorization when old is one, as Magma's."""
    if isinstance(old, _MIntFact) and type(new) is MSeq:
        t = _MIntFact(new, new.universe)
        t._inf = getattr(new, "_inf", None)
        return t
    return new


def _fact_ok(F):
    """Whether F, an integer's factorization that Append or Insert made, is
    still one, as Magma has it (checked against Magma 2.18): pairs <p, e>,
    the p primes in increasing order, each e at least 1.  Else it is a
    sequence (SeqEnum): Append(F, <3, 1>) of [<2, 2>, <3, 1>], Append(F,
    <4, 1>), Insert(~F, 1, <5, 1>).  (F[i] := x within it keeps it a
    factorization whatever x is, F[1] := <4, 1> too; past its end makes it
    a sequence: _assign_path.)"""
    last = 1
    for t in F:
        if not (isinstance(t, MTuple) and len(t) == 2 and _int(t[0]) and _int(t[1])) or t[0] <= last or t[1] < 1 or not _sa.is_prime(t[0]):
            return False
        last = t[0]
    return True


def _fact_settle(s):
    """s, made by Append or Insert from a factorization: a factorization
    only if it is still one (_fact_ok), else a sequence."""
    return _plain_seq(s) if isinstance(s, _MIntFact) and not _fact_ok(s) else s


def _plain_seq(s):
    """The factorization s as a sequence (SeqEnum) of its pairs."""
    t = MSeq(s, s.universe, s.sample)
    _settle(t)
    return t


class MRange:
    """[a..b by c]: an arithmetic progression, printed [ a .. b by c ]."""

    __slots__ = ("a", "b", "c")

    def __init__(self, a, b, c=1):
        if c == 0:
            raise MagmaError("the step of a range must be nonzero")
        n = (b - a) // c + 1 if (b - a) * c >= 0 else 0
        self.a, self.c = a, c
        self.b = a + (n - 1) * c if n > 0 else a - c

    def _before(self, o):
        """Whether the range comes before o, a sequence or a range, term by term, as Python's lists do."""
        if isinstance(o, MRange) and (self.a, self.c) == (o.a, o.c):
            return self.size() < o.size()
        # (two other ranges differ within two terms)
        return next((x < y for x, y in zip(self, o) if x != y), self.size() < (o.size() if isinstance(o, MRange) else len(o)))

    # (for Max, Min and Sort of ranges among sequences)
    def __lt__(self, o):
        return self._before(o) if isinstance(o, (MRange, MSeq)) else NotImplemented

    def __gt__(self, o):
        return not self._before(o) and self != o if isinstance(o, (MRange, MSeq)) else NotImplemented

    def __len__(self):
        return self.size()

    def size(self):
        # (len() of a range of more than 2^63 elements overflows: this doesn't)
        return max(0, (self.b - self.a) // self.c + 1)

    def __iter__(self):
        return iter(range(self.a, self.b + (1 if self.c > 0 else -1), self.c))

    def __getitem__(self, i):
        return self.a + i * self.c

    def __eq__(self, other):
        if isinstance(other, MRange):
            n = self.size()
            return n == other.size() and (not n or self.a == other.a and (n == 1 or self.c == other.c))
        return self.size() == len(other) and list(self) == list(other) if isinstance(other, (MSeq, MRange, list)) else NotImplemented

    def __hash__(self):
        return hash(tuple(self))

    def __repr__(self):
        return _str(self)


class _Gone:
    """The place of an element taken out of a set, in its list _items."""


_GONE = _Gone()


class MSet:
    """A Magma set (also indexed sets {@ @} and multisets {* *}).

    items is the list of its elements, in the order they were put in, and keys has their _item_key.  An element taken out
    leaves its place in _items empty (_GONE) until items is read or half the places are empty, so that a loop taking out
    one after the other doesn't go through them all each time: _dead counts those places, no element is before _head, and
    _at has the place of each key, once a second element is taken out (None before the first, False before the second)."""

    __slots__ = ("_items", "_at", "_dead", "_head", "_plain", "keys", "kind", "universe", "range", "_inf", "_null", "_wit", "_mine", "_held")

    @property
    def items(self):
        if self._dead:
            plain = self._plain == len(self._items)
            self.items = [x for x in self._items if x is not _GONE]
            if plain:
                self._plain = len(self._items)
        return self._items

    @items.setter
    def items(self, items):
        self._items, self._at, self._dead, self._head, self._plain = items, None, 0, 0, 0

    def first(self):
        """The first element, or _UNDEF."""
        items, k = self._items, self._head
        while k < len(items) and items[k] is _GONE:
            k += 1
        self._head = k
        return items[k] if k < len(items) else _UNDEF

    def plain(self):
        """Whether all the elements are _by_value: only those put in since the last question are looked at (_plain: how many
        of _items were)."""
        items, n = self._items, self._plain
        if n < len(items):
            if not all(_by_value(x) or x is _GONE for x in (items[n:] if n else items)):
                return False
            self._plain = len(items)
        return True

    def __init__(self, it=(), kind="set", universe=None):
        self.items, self.keys, self.kind, self.universe, self.range = [], {}, kind, universe, None
        for x in it:
            self.add(x)

    def _item_key(self, x):
        return _key(x)

    def add(self, x):
        k = self._item_key(x)
        if self.kind == "multi":
            if k in self.keys:
                self.keys[k][1] += 1
                return
            x_ = [x, 1]
        elif k in self.keys:
            return
        else:
            x_ = x
        if self._at:
            self._at[k] = len(self._items)
        self.keys[k] = x_
        self._items.append(x)

    def remove(self, x):
        k = self._item_key(x)
        if k in self.keys:
            if self.kind == "multi" and self.keys[k][1] > 1:
                self.keys[k][1] -= 1
                return
            at = self._at
            if at is not None and (not at or len(at) != len(self._items) - self._dead):
                at = {self._item_key(y): i for i, y in enumerate(self.items)}
            i = next((i for i, y in enumerate(self._items) if y is not _GONE and self._item_key(y) == k), None) if at is None else at.pop(k, None)
            del self.keys[k]
            if i is not None:
                self._items[i] = _GONE
                self._dead += 1
            self._at = at or False
            if self._dead > 16 and 2 * self._dead > len(self._items):
                self.items  # (the empty places closed)

    def __contains__(self, x):
        return self._item_key(x) in self.keys

    def __len__(self):
        if self.kind == "multi":
            return sum(v[1] for v in self.keys.values())
        return len(self._items) - self._dead

    def __iter__(self):
        if self.kind == "multi":
            # (a multiset hands out its items in order too, the correctness review CORR-7E2-2)
            for x in self.ordered():
                for _ in range(self.keys[self._item_key(x)][1]):
                    yield x
            return
        yield from self.ordered()

    def ordered(self):
        if self.kind == "indexed":
            return list(self.items)
        self._check_order()
        try:
            return sorted(self.items, key=_sortkey)
        except TypeError:
            return list(self.items)

    def _check_order(self):
        """Refused where Magma's order of the elements is its own and not
        modelled: two or more groups, or vectors (their printing and
        enumeration both come here)."""
        if len(self.keys) > 1 and any(isinstance(x, (_MSymGroup, _MDihedralGroup)) for x in self.items):
            # (Magma's order of the groups in a set is its own: not modelled)
            raise MagmaError("the order of a set of permutation groups is not supported yet")
        if len(self.keys) > 1 and self.kind != "indexed" and any(
                isinstance(x, _MFFMat) or isinstance(x, (MSeq, MSet, MTuple)) and _ff_lin_in(x) for x in self.items):
            raise MagmaError("the order of a set of matrices over a finite field is not supported yet")
        if len(self.keys) > 1 and any(isinstance(x, _MVector) for x in self.items):
            # (nor of vectors: {(1 0), (0 1)} prints (0 1) first)
            raise MagmaError("the order of a set of vectors is not supported yet")

    def __eq__(self, other):
        if not isinstance(other, MSet):
            return False
        if self.kind == "multi" or other.kind == "multi":
            # a multiset counts its elements
            return self.kind == other.kind and {k: v[1] for k, v in self.keys.items()} == {k: v[1] for k, v in other.keys.items()}
        return set(self.keys) == set(other.keys)

    def __hash__(self):
        return hash(_key(self))

    def __repr__(self):
        return _str(self)


class MTuple(tuple):
    """A Magma tuple <a, b>: 1-based."""

    def __repr__(self):
        return _str(self)


class _MCycle(MTuple):
    """A cycle (a, b, ...), made in a permutation group's context (_cycle)."""

    def __call__(self, *args):
        # (1, 2)(3, 4): a product of cycles, for G!(1, 2)(3, 4) (the
        # translator reads the next one as a call)
        out = _MCycles([self, _next_cycle(args)])
        out._grp, out._pos = getattr(self, "_grp", None), getattr(self, "_pos", None)
        return out


def _next_cycle(args):
    """The next cycle of a product, (1, 5) in (1, 2)(1, 5): made as a cycle is (_cycle), at its own "(" (the call
    being made, _call's), where Magma 2.18-5 says its errors: G!(1, 2)(1, 5) in Sym(4), G!(1, 2)(1, "two")."""
    if not args or (_CYCLE_CTX and _CYCLE_CTX[-1][1] is None):
        # (in a context whose degree isn't checked here, PermutationGroup< n | ... >'s and sub< G | ... >'s
        # generators, it is left to the group, as before: its first bad cycle, and its degree, are said there)
        return _MCycle(args)
    return _cycle(list(args), _CALLPOS[-1][0] if _CALLPOS else None)


# The permutation groups whose contexts the running code is in, innermost last, each as (group, degree): G!x
# evaluates x in G's (_coerce_ctx), so that a cycle written there, or in a function it calls, can be made (G :=
# Sym(3); f := func<| (1, 2)>; G!f(); is (1, 2)), checked there against the degree, as Magma's is (_cycle; the degree
# None where the group says it, PermutationGroup< n | ... >'s and sub< G | ... >'s generators), and an element of G
# when arithmetic meets it (_cyc_value)
_CYCLE_CTX = []


def _ctx_degree(R):
    # (a quotient's too: nothing but a cycle shows it, and _cycle refuses one there)
    n = getattr(R, "_n", None)
    return n if isinstance(n, int) and not isinstance(n, bool) else None


def _cyc_value(x):
    """x, or the permutation it is when x is a cycle (or a product of cycles)
    made in a group's context: an element of Sym(n), n that group's degree,
    as Magma makes it, so that the arithmetic is in Sym(n) and only G!x's
    result is coerced into G (D!((1, 2)*(3, 4)) in DihedralGroup(4) is
    (1, 2)(3, 4), D!((1, 2)*(1, 3)) Illegal coercion at the !); a point past
    n is Magma's error at the cycle's "(" (G!((1, 4)^2) in Sym(3))."""
    if isinstance(x, (_MCycle, _MCycles)) and getattr(x, "_grp", None) is not None:
        # (in a symmetric group's own context, that group: G!((1, 2)^2) is Id(G))
        S = x._grp if isinstance(x._grp, _MSymGroup) else _MSymGroup(x._grp.n)
        return _coerce(S, x, getattr(x, "_pos", None))
    return x


def _coerce_ctx(R, x, pos=None):
    """R!x, x (a function of no arguments) evaluated in R's context when R
    is a permutation group."""
    if _is_perm_group(R):
        _CYCLE_CTX.append((R, _ctx_degree(R)))
        try:
            x = x()
        finally:
            _CYCLE_CTX.pop()
    else:
        x = x()
    return _coerce(R, x, pos)


# [ U | ... ]'s universes being evaluated, innermost last, with where each collection is and its kind (one left by
# an error is never read: an element's _in_ctx always follows its own collection's _univ_enter; _report and each
# statement's start clear them)
_UNIVS = []


def _univ_enter(U, pos=None, kind="seq"):
    """[ U | a, b ]: U, its context entered when it is a permutation group (a cycle written in the collection is
    made, as Magma's), before the elements are evaluated."""
    _UNIVS.append((U, pos, kind))
    if _is_perm_group(U):
        _CYCLE_CTX.append((U, _ctx_degree(U)))
    return U


def _univ_leave(U):
    _UNIVS.pop()
    if _is_perm_group(U):
        _CYCLE_CTX.pop()


def _universe_ctx(U, make, pos=None, kind="seq"):
    """[ U | ... ]: make(U), the elements evaluated in U's context, which is left however make ends."""
    _univ_enter(U, pos, kind)
    try:
        return make(U)
    finally:
        _univ_leave(U)


# Magma's words for an element of [ U | ... ] that isn't in U, by the kind of collection: (message, where, blank)
_UNIVERSE_ERRORS = {
    "seq": ("Coerce failed for sequence element", "[ ... ]", True),
    "set": ("Cannot coerce argument %d into the universe", "{ ... }", True),
    "iset": ("Cannot coerce argument %d into the universe", "{@ ... @}", True),
    "mset": ("Cannot coerce argument %d into the universe", "sub< ... >", True),
    "seq-comp": ("Cannot coerce element into the universe", "sequence construction", False),
    "set-comp": ("Cannot coerce element into the universe", "set construction", False),
    "iset-comp": ("Cannot coerce element into the universe", "indexed set construction", False),
    "mset-comp": ("Cannot coerce element into the universe", "multiset construction", False),
}


def _in_ctx(x, k=None):
    """The k-th element written in [ U | ... ] (k None in a comprehension): a cycle made in U's context, or a
    permutation (what arithmetic on cycles there makes, (1, 2, 3)^2), is coerced into U (a permutation group), in
    Magma's words for the collection when it isn't in U (a malformed cycle keeps its own). Check polynomials
    going into a rational sequence here too, while the opening bracket's position is available."""
    U, pos, kind = _UNIVS[-1]
    if kind in ("seq", "seq-comp") and U is _QQ and isinstance(x, _MMPoly) and x.R.base is _QQ:
        if not x.p.is_constant():
            raise MagmaError(*_UNIVERSE_ERRORS[kind], pos)
        return _qelt(x.p.constant_coefficient())
    if kind == "seq" and _MSeries and (
            (isinstance(x, _MSeries) and (U is _ZZ or isinstance(U, _MComplexField))) or
            (isinstance(U, _MSeriesRing) and isinstance(U.base, _MFinField)
             and isinstance(x, _Fraction) and x.denominator % U.base.p == 0)):
        raise MagmaError(*_UNIVERSE_ERRORS[kind], pos)
    if (isinstance(x, (_MCycle, _MCycles)) or (isinstance(x, _MPerm) and x.G is not U)) and _is_perm_group(U):
        try:
            return _coerce(U, x)
        except MagmaError as e:
            if "Illegal coercion" not in str(e) and "covering group" not in str(e):
                raise
            msg, where, blank = _UNIVERSE_ERRORS.get(kind, ("Cannot coerce element into the universe", "set construction", False))
            raise MagmaError(msg % k if "%d" in msg else msg, where, blank, pos)
    return x


def _ctx_enter(R):
    """R, its context entered when it is a permutation group: _coerce_ctx's
    form for an operand evaluated in place (one that binds names, as
    exists(w){ ... } does), which _coerce_after leaves; an error in the
    operand ends the statement, where _report clears the context.

    This relies on an invariant: no code here catches a MagmaError raised
    while user code is evaluated and goes on within the statement (the
    catches that don't re-raise are equality helpers), so every error ends
    its statement.  Code that catches one and continues mid-statement must
    restore _CYCLE_CTX itself, as try ... catch does (_caught)."""
    if _is_perm_group(R):
        _CYCLE_CTX.append((R, _ctx_degree(R)))
    return R


def _coerce_after(R, x, pos=None):
    """R!x, x evaluated in R's context (_ctx_enter), which is left now."""
    if _is_perm_group(R):
        _CYCLE_CTX.pop()
    return _coerce(R, x, pos)


def _cycle(items, pos=None):
    """The commutator (x, y) of permutations; the cycle (a, b, ...): Magma makes one only in a permutation group's
    context; elsewhere its error depends on the last item's type, as Magma
    2.18-5's does (checked against it: an integer is "No permutation group
    context", an element of a ring or a tuple "Bad arguments", a string,
    boolean, collection or structure "No constructor")."""
    if len(items) > 1 and all(isinstance(g, _MPerm) for g in items) and all(_same_degree(g, items[0]) for g in items):
        # ((y) alone is no commutator: G!(1, 2)(y) is Magma's error, below)
        # (x, y): the commutator x^-1 y^-1 x y, and (x, y, z) is ((x, y), z), as Magma's
        c = items[0]
        for g in items[1:]:
            # (in x's group when y's is it or was made in it, else Sym(n)'s, as Magma's: (h, g) too, h in sub< G | ... >)
            G = c.G if g.G is c.G else _groups().gather(c.G, g.G)
            c = _MPerm(G, (c._inverse() * g._inverse() * c * g).images)
        return c
    if len(items) > 1 and all(hasattr(type(g), "_magma_commutator") for g in items):
        c = items[0]
        for g in items[1:]:
            c = c._magma_commutator(g, pos)
        return c
    _cycle_check(items, pos)
    if not _CYCLE_CTX:
        raise MagmaError("No permutation group context in which to create cycle", "elt< ... >", True, pos)
    G, n = _CYCLE_CTX[-1]
    if _is_perm_group(G):
        _groups().show_points(G)
    if n is not None and (len(set(items)) != len(items) or any(isinstance(a, bool) or not isinstance(a, int) or not 1 <= a <= n for a in items)):
        # (its points checked against the context's degree as it is made, before what follows it is evaluated:
        # G!(1, 5)(1, "two") in Sym(4) is said at (1, 5), [ G | (1, 5), f() ] doesn't call f, as Magma's)
        raise MagmaError("Bad arguments to cycle or commutator construction", "elt< ... >", True, pos)
    c = _MCycle(items)
    c._grp = G
    c._pos = pos  # (said at its "(" when the group finds it bad: G!(1, 4) in Sym(3))
    return c


def _cycle_check(items, pos=None):
    """A cycle's items, by the last one's type, in Magma 2.18-5's words (_cycle)."""
    t = _type_name(items[-1]) or _type(items[-1])
    if t == "GrpPermElt":
        raise MagmaError("Bad arguments to cycle or commutator construction", "elt< ... >", True, pos)
    if t in ("BoolElt", "MonStgElt") or not (t.endswith("Elt") or t == "Tup"):
        raise MagmaError("No constructor provided for this type of object", None, True, pos)
    if t != "RngIntElt":
        raise MagmaError("Bad arguments", "elt< ... >", True, pos)


class _MCycles(list):
    """A product of cycles written (a, b)(c, d): only a permutation group's
    coercion takes one."""

    def __call__(self, *args):
        out = _MCycles(list(self) + [_next_cycle(args)])
        out._grp, out._pos = getattr(self, "_grp", None), getattr(self, "_pos", None)
        return out

    def __repr__(self):
        raise MagmaError("a product of cycles outside G!( ... ) is not supported yet")


def _key(x):
    if type(x) is int:
        return x
    if type(x) is _sa.Rational:
        # (an integral one by its integer, which it equals and hashes as, so that most of a set over the rationals is
        # looked up without Python's fractions)
        return x._numerator if x._denominator == 1 else x
    if isinstance(x, _MAnalytic):
        raise MagmaError("a set of series or complex elements is not supported yet")
    if isinstance(x, _Fraction):
        # (one key for a rational number, whatever class it came in: a Rational and Python's fraction are equal and
        # hash differently)
        return x.numerator if x.denominator == 1 else _sa.Rational(x)
    if isinstance(x, (MSeq, MRange, list)):
        return ("seq",) + tuple(_key(y) for y in x)
    if isinstance(x, MTuple):
        return ("tup",) + tuple(_key(y) for y in x)
    if isinstance(x, MSet):
        if x.kind == "multi":
            return ("multi", frozenset((k, v[1]) for k, v in x.keys.items()))
        return ("set", frozenset(x.keys))
    if isinstance(x, bool):
        return ("bool", x)
    if _is_rational_point(x):
        return ("PtEll", _key(x[0]), _key(x[1]), _key(x[2]))  # (by the coordinates, as _eq)
    if isinstance(x, _AbGroup):
        import _magma_constructors
        return _magma_constructors._AbGroupKey(x)
    if isinstance(x, _sfrac.QuotientElement):
        # The recursive key of a tuple or sequence must agree with its
        # scalar entries even when only one side has a quotient parent.
        p = x.lift()
        if p.degree() <= 0:
            return p.constant_coefficient()
    if isinstance(x, _smat.Matrix):
        return ("mat", x.nrows(), x.ncols(), tuple(_m_num(v) for v in x.list()))
    if isinstance(x, (_MFFPoly, _MFFPolyRing)):
        # (Magma lists a set of them in an order of its own, not modelled)
        raise MagmaError("a set of polynomials over a finite field (or of their rings) is not supported yet")
    if isinstance(x, (_MMPoly, _MMRing, _MMIdeal)):
        raise MagmaError("a set of multivariate polynomials, rings or ideals is not supported yet")
    if isinstance(x, (_MCoeffPoly, _MCoeffPolyRing)):
        # (no key for these coefficients: a set of them is refused, as above, never Python's unhashable error)
        raise MagmaError("a set of polynomials over a number field or a polynomial ring (or of their rings) is not supported yet")
    if isinstance(x, _MFFMat):
        # (matrices of one collection are over one field: _ff_norm)
        prime = x.F.n == 1
        return ("ffmat", x.F.p, x.nrows(), x.ncols(), tuple(int(v) if prime else v for row in x.M._rows for v in row))
    if isinstance(x, _FFLINALL):
        raise MagmaError("a set of matrices or vectors over a finite field is not supported yet")
    if getattr(type(x), "_lazy_magma_type", None) == "GrpPerm" or isinstance(x, (_MSymGroup, _MDihedralGroup)):
        # (equal groups are one element: lib/_magma_groups.py)
        import _magma_groups
        return _magma_groups.GroupKey(x)
    if isinstance(x, _MFunRatElt):
        return _fun_key(x)
    return x


_RATFUN = None
_FUN_FIELDS = False  # (whether the session has made a field of rational functions)


def _ratfun():
    """lib/_magma_ratfun.py: rational functions, loaded with the first one."""
    global _RATFUN
    if _RATFUN is None:
        import _magma_ratfun as _RATFUN
    return _RATFUN


def _polyparts():
    """lib/_magma_polyparts.py: Evaluate, the parts of a polynomial, the polynomials of a matrix."""
    import _magma_polyparts
    return _magma_polyparts


def _families():
    """lib/_magma_polyfamilies.py: Chebyshev's, Hermite's and the other families of polynomials."""
    import _magma_polyfamilies
    return _magma_polyfamilies


def _fun_matrix(M):
    """Whether M is a matrix of rational functions."""
    return isinstance(M, _smat.Matrix) and _smat._is_sr(M._base) and any(isinstance(x, _MFunRatElt) for r in M._rows for x in r)


def _fun_matrices(a, b):
    """Whether one of the operands a and b is a matrix and rational functions are in one of them."""
    x, y = isinstance(a, (_smat.Matrix, _MFFMat)), isinstance(b, (_smat.Matrix, _MFFMat))
    return (x or y) and (isinstance(a, _MFunRatElt) or isinstance(b, _MFunRatElt) or x and _fun_matrix(a) or y and _fun_matrix(b))


def _fun_key(x):
    """The key under which a set or a multiset keeps the rational function x."""
    return _ratfun().key(x)


def _fun_whole(x):
    """The rational function x over Q or Z as the number, or the polynomial of its field's ring, that it equals; None
    when it is neither."""
    return _ratfun().whole(x)


def _takes_numbers(w):
    """Whether w is, or a tuple or collection w holds, an element of a finite field or a residue ring or a square matrix
    over the integers or the rationals: beside one a number is that ring's element, equal to others than itself."""
    if isinstance(w, MTuple):
        return any(_takes_numbers(v) for v in w)
    if isinstance(w, (MSeq, MRange, MSet)):
        return _takes_numbers(_witness_elt(w))
    return _is_ff(w) or isinstance(w, _MResElt) or (
        isinstance(w, _smat.Matrix) and w.is_square() and not isinstance(w, _MModMat) and w.base_ring() in (_sa.ZZ, _sa.QQ))


def _coeff_poly_in(w):
    """Whether w is, or holds, a polynomial over a number field or a polynomial ring."""
    if isinstance(w, MTuple):
        return any(_coeff_poly_in(v) for v in w)
    return isinstance(w, _MCoeffPoly) or isinstance(w, (MSeq, MRange, MSet)) and (
        isinstance(getattr(w, "universe", None), _MCoeffPolyRing) or _coeff_poly_in(_witness_elt(w)))


def _fun_constant(x):
    """The rational function x over GF(p) as the element of GF(p) that it equals, or None."""
    return _ratfun().constant(x)


def _sortkey(x):
    # sets of numbers print sorted; others in the order they were built
    if isinstance(x, (int, _Fraction)) and not isinstance(x, bool):
        return (0, x._numerator if type(x) is _sa.Rational and x._denominator == 1 else x)
    raise TypeError


def _ff_other_char(items):
    """The first item with a finite field, in some slot (_ff_nest_scan), of another characteristic than those before it."""
    intern, first = {}, {}
    for k, x in enumerate(items):
        for slot, fields in _ff_nest_scan([x], intern)[1].items():
            for F in fields.values():
                if first.setdefault(slot, F.p) != F.p:
                    return k
    return None


def _ff_universe(items, where, kind="seq", pos=None):
    """Finite fields' elements in one collection (CORR-581-4), at any depth:
    each slot's elements (a tuple coordinate's, or the collection's own) go
    into the smallest field containing them, before the items are keyed,
    as Magma does ([a, c] = [ d^21, d^9 ] for a in GF(4), c in GF(8) and
    GF(64)<d>; {P!1, F!1} is over GF(4); #{{a}, {b^5}} = 1): _ff_norm,
    under one budget.  Another characteristic in one slot has no common
    universe, as Magma says."""
    try:
        r = _ff_norm(items, "a collection", where, pos, "No valid universe containing all elements")
    except MagmaError as e:
        k = None if kind == "seq" or "No valid universe" not in str(e) else _ff_other_char(items)
        if k is None:
            raise
        raise MagmaError("Cannot coerce argument %d into the universe" % (k + 1), _UNIVERSE_FAIL[kind], True, pos)
    return items if r is None else r


def _ff_into(U, x, budget=None, where="'!'"):
    """x coerced into the finite field U (a declared universe), or None
    where Magma's coercion fails: an integer, a rational with a denominator
    prime to p, an element of U, of a subfield of U, or of a field over U
    lying in U (checked against Magma: [F | E!1] fails for fields neither
    in the other)."""
    if isinstance(x, bool):
        return None
    if isinstance(x, int):
        return U.K(x)
    if isinstance(x, _Fraction):
        if x.denominator % U.p == 0:
            return None
        return U.K(x.numerator) / U.K(x.denominator)
    if _is_ff(x):
        if x.parent() is U.K:
            return x
        Kx = _ffwrap(x.parent())
        if Kx.p != U.p or _ff_unrelated(Kx, U):
            return None
        if Kx.n == 1:
            return U.K(int(x))
        # (as U!x: up from a subfield, down by value, else none, even an
        # element of the prime field from a field neither in the other)
        refuse = _ff_refuse("coercion", Kx, U, where)
        if budget is None:
            budget = []
        if not budget:
            # (a collection's one budget, passed empty until an element needs it)
            budget.append(_ffsub.WORK)
        if U.n % Kx.n == 0:
            return _ff_up(x, U, budget, refuse)
        if U.n == 1:
            v = _ffsub.prime_value(x)
            return None if v is None else U.K(v)
        if Kx.n % U.n == 0:
            return _ff_down(x, U, budget, refuse)
        return None
    if isinstance(x, (MSeq, MSet, MTuple, MRange, list, tuple)):
        raise MagmaError("a collection in a collection over a finite field is not supported yet")
    return None


def _ff_into_cost(U, x, seen, where, hits=None):
    """The cops _ff_into(U, x) takes (_ffsub.into_cost), for the aggregate
    admission of a collection before its first element goes in; refused
    here for fields past F1's bounds, as _ff_into would be."""
    if not _is_ff(x) or x.parent() is U.K:
        return 0
    W = _ffwrap(x.parent())
    if W.explicit or U.explicit:
        return _ff_into_cost_n(U, W, 1, seen, hits, where)
    return _ffsub.into_cost(U.K, x, seen, hits, _ff_refuse("coercion", W, U, where))


def _ff_into_cost_n(U, W, k, seen, hits, where):
    """An upper bound on the cops of _ff_into(U, x) for k elements x of the
    field W (_ffsub.into_cost_n), for admission from counts alone."""
    if _ff_unrelated(W, U):
        return 0  # _ff_into rejects these before doing any work
    if W is not U and W.p == U.p and min(W.n, U.n) > 1:
        if W.explicit:
            return k * W.n * (_ffsub.m(U.K) + U.n)
        if U.explicit:
            return k * _ffsub.coordinates_cost(W.K, U.K)
    return _ffsub.into_cost_n(U.K, W.K, k, seen, hits, _ff_refuse("coercion", W, U, where))


# where Magma reports a failed coercion into a declared universe, by kind
_UNIVERSE_FAIL = {"seq": "[ ... ]", "set": "{ ... }", "indexed": "{@ ... @}", "multi": "sub< ... >"}


def _ff_collection_budget(U, items, where):
    """Admit every embedding and descent before converting the first item.
    A polynomial's coefficients share this reservation, including inner lists."""
    seen, hits, first, total = set(), set(), None, 0
    for x in items:
        total += _ff_into_cost(U, x, seen, where, hits)
        if first is None and _is_ff(x):
            first = _ffwrap(x.parent())
    _ffsub.charge([_ffsub.WORK], total, _ff_refuse("a collection", first or U, U, where))
    _ffsub.keep(hits)
    return [total]


def _into_universe(items, universe, kind, pos=None):
    """A collection's items with a declared universe: coerced into a finite
    field; a finite field's elements into the integers (those of the prime
    field) or the rationals (none), as Magma does (CORR-A6D-1).  Other
    universes keep their items as before."""
    if isinstance(universe, _ECurveQ):
        universe = _points_of(universe)
    if _MMPoly and not isinstance(universe, _MMRing) and any(isinstance(x, (_MMPoly, _MMRing, _MMIdeal)) for x in items):
        raise MagmaError("multivariate values in this universe are not supported yet", _UNIVERSE_FAIL[kind])
    if isinstance(universe, _MAnalyticRing):
        return [x if x is _UNDEF else universe._magma_coerce(x) for x in items]
    if universe is not None and _MSeries and any(isinstance(x, _MAnalytic) for x in items):
        raise MagmaError("this universe for series or complex elements is not supported yet", _UNIVERSE_FAIL[kind])
    if isinstance(universe, _MResRing) or (universe is None and any(isinstance(x, _MResElt) for x in items)):
        return _res_items(items, universe, kind)
    if isinstance(universe, (_MFFMatSpace, _MFFVecSpace)):
        raise MagmaError("a collection over a matrix or vector space over a finite field is not supported yet", _UNIVERSE_FAIL[kind])
    if isinstance(universe, _NFField) and any(_num(x) or isinstance(x, _MNFElt) for x in items):
        # (each item coerced as Magma's: [K | w] of another field's w is
        # its error, or w in K where its field is in K; the correctness review CORR-E65-1)
        return _nf_items(items, universe, kind)
    if isinstance(universe, (_MFFPolyRing, _MMRing, _MVectorSpace, _MSubspace, _MPairUniverse, _MPolyQuotient, _AbGroup, _MOrder, _MOrderField)) or _is_perm_group(universe) or getattr(universe, "_collects", False):
        # (a polynomial ring, a full vector space, a product or a permutation group:
        # each item coerced, as R!x; Sagebrush's refusals stay refusals; an order
        # accepts integral elements even though explicit coercion O!x is not modelled)
        # An explicit A!0 or K!x need not be an implicit collection coercion.
        if isinstance(universe, _AbGroup):
            count = sum(x is not _UNDEF and not (isinstance(x, _AbElt) and x.A is universe) for x in items)
            if count:
                _heap_admit(count * (64 + 16 * len(universe.invs)), "An abelian group collection")
        if isinstance(universe, (_MVectorSpace, _MSubspace)):
            _vspace_admit(universe, len(items), _UNIVERSE_FAIL[kind])
        elif isinstance(universe, _MMRing):
            universe.admit_items(items)
        coerce = universe._collection_element if isinstance(universe, _MOrder) else universe._magma_coerce
        if isinstance(universe, _MPairUniverse):
            universe.admit_polynomials(items)
            budget = []
            coerce = lambda x: universe._magma_coerce(x, budget)
        out = []
        for k, x in enumerate(items):
            ab_integer = isinstance(universe, _AbGroup) and _int(x)
            if ab_integer and kind == "seq":
                raise MagmaError("integers in abelian group sequences are not supported yet", "[ ... ]")
            if ab_integer or (kind == "set" and isinstance(universe, _MPolyQuotient) and isinstance(x, _sp.Polynomial)):
                raise MagmaError("Cannot coerce argument %d into the universe" % (k + 1), _UNIVERSE_FAIL[kind], True, pos)
            if isinstance(universe, _MFFPolyRing) and isinstance(x, _MFFPoly) and _ff_clash(universe.F, x.R.F):
                raise _ff_refuse("coercion", x.R.F, universe.F, _UNIVERSE_FAIL[kind])()
            try:
                out.append(x if x is _UNDEF else coerce(x))
            except MagmaError as e:
                if _refuses(e):
                    raise
                raise MagmaError("Coerce failed for sequence element" if kind == "seq" else "Cannot coerce argument %d into the universe" % (k + 1), _UNIVERSE_FAIL[kind])
        return out
    if isinstance(universe, _MCoeffPolyRing):
        out = [x if x is _UNDEF else _more().coeff_poly_into(universe, x) for x in items]
        k = next((k for k, y in enumerate(out) if y is _NOCOERCE), None)
        if k is not None:
            raise MagmaError("Coerce failed for sequence element" if kind == "seq" else "Cannot coerce argument %d into the universe" % (k + 1), _UNIVERSE_FAIL[kind])
        return out
    fail = lambda k: MagmaError("Coerce failed for sequence element" if kind == "seq" else "Cannot coerce argument %d into the universe" % (k + 1), _UNIVERSE_FAIL[kind])
    if (universe is _ZZ or universe is _QQ) and all(type(x) is int for x in items):
        return items if universe is _ZZ else [_qelt(x) for x in items]
    if universe is _ZZ or universe is _QQ or isinstance(
            universe, (MSet, MSeq, MRange, _sp.PolynomialRing_, RealField_, _NFField, _smat.MatrixSpace_, _MFunRat)) or isinstance(universe, _MModSpace) and universe._magma_ring:
        return _more().into_universe(items, universe, fail)
    if not isinstance(universe, _MFinField):
        return items
    # (the whole collection's embeddings and descents admitted under one
    # budget before the first element goes in, then paid from it)
    paid = _ff_collection_budget(universe, items, _UNIVERSE_FAIL[kind])
    out = []
    for k, x in enumerate(items):
        y = _ff_into(universe, x, paid)
        if y is None:
            raise fail(k)
        out.append(y)
    return out


_MORE = None


def _more():
    """lib/_magma_universe.py: what a collection of one kind of number never needs, loaded when first used."""
    global _MORE
    if _MORE is None:
        import _magma_universe as _MORE
    return _MORE


def _ring_into(R, x):
    """x as an element of the ring R, as R!x makes it, or _NOCOERCE."""
    return x if R is _ZZ and type(x) is int else _more().ring_into(R, x)


def _member_of(S, x):
    """x as the element of the set or sequence S it is (in S's universe), or _NOCOERCE."""
    return _more().member_of(S, x)


def _res_items(items, R, kind):
    """A collection's items in Integers(m): its declared universe R, or,
    with none, the ring of the residues among them, into which integers
    (and rationals with a unit denominator) are coerced, as Magma does
    ({R!1, 7} is one element, CORR-DFC-1).  Residues of different moduli,
    or other values among residues, are refused in words."""
    where = _UNIVERSE_FAIL[kind]
    if R is None:
        rings = {x.R for x in items if isinstance(x, _MResElt)}
        if len(rings) > 1:
            raise MagmaError("a collection of residues modulo different integers is not supported yet", where)
        R = rings.pop()
    out = []
    for k, x in enumerate(items):
        if x is _UNDEF:
            out.append(x)
            continue
        if not (isinstance(x, (_MResElt, _Fraction)) or (isinstance(x, int) and not isinstance(x, bool))):
            raise MagmaError("a collection of residues and other values is not supported yet", where)
        try:
            out.append(R._magma_coerce(x))
        except MagmaError:
            raise MagmaError("Coerce failed for sequence element" if kind == "seq" else "Cannot coerce argument %d into the universe" % (k + 1), where)
    return out


def _nf_universe(P, R):
    """Combine a number field, order or order fraction field P with R.
    Sharing an engine field does not imply sharing a coordinate basis."""
    if R is None or R is P or R is _ZZ:
        return P
    if R is _QQ:
        return P.K._fractions if isinstance(P, _MOrder) else P
    K = P if isinstance(P, _MNumberField) else P.K
    if R is K:
        return K
    if isinstance(R, (_MOrder, _MOrderField)) and R.K is K:
        return K if P is K else K._fractions
    return None


def _cyc_items(items, where):
    """A literal with a cyclotomic field's elements: with integers,
    rationals and elements of that field only; Magma's error with another
    number field's or a polynomial in a sequence (as seen in Magma
    2.18); else refused (another cyclotomic field's: Magma makes a larger
    one)."""
    # (a cyclotomic element first, even a zero one, which is falsy: the correctness review
    # on e3d3d0e1)
    c = next((x for x in items if _cyc_elt(x)), None)
    if c is None:
        c = next((x for x in items if isinstance(x, _MNFElt)), None)
    if c is None:
        return items
    # Even a cyclotomic order element has the field as its engine parent.
    # Combine the Magma parents as for cat, keeping the order until a lift.
    P = Parent(c)
    for x in items:
        if x is _UNDEF:
            continue
        if _num(x) or isinstance(x, _MNFElt):
            P = _nf_universe(P, Parent(x))
            if P is not None:
                continue
        if not _cyc_elt(c):
            return items
        if where == "[ ... ]" and ((isinstance(x, _MNFElt) and not _cyc_elt(x)) or isinstance(x, _sp.Polynomial)):
            raise MagmaError("No valid universe containing all elements", "[ ... ]")
        what = "another cyclotomic field's element" if _cyc_elt(x) else "a %s" % _type_of(x)
        raise MagmaError("a collection of a cyclotomic field's elements and %s is not supported yet" % what, where)
    return _into_universe(items, P, "seq")


def _is_rational_point(x):
    """A point of an elliptic curve over the rationals, or of the projective plane, where those of several curves meet
    (MPlanePoint, lib/_magma_curves.py)."""
    return isinstance(x, _ECPointQ) or getattr(type(x), "_plane", False) is True


def _is_point(x):
    """A point of an elliptic curve or of the plane."""
    return isinstance(x, _POINTS) or _is_rational_point(x)


_POINT_ERRORS = {"sequence": ("No valid universe containing all elements", "[ ... ]"), "set": ("Cannot coerce argument %d into the universe", "{ ... }"),
                 "indexed set": ("Cannot coerce argument %d into the universe", "{@ ... @}"), "multiset": ("Cannot coerce argument %d into the universe", "{* ... *}")}


def _points_alone(items, kind, pos):
    """Magma's error for points of curves beside anything else, or beside points over another field, in a collection
    written without a universe."""
    if not any(getattr(t, "_lazy_magma_type", None) in ("PtEll", "Pt") or t.__name__ == "EllipticCurvePoint" for t in set(map(type, items))):
        return
    field = lambda x: None if not _is_point(x) else _QQ if _is_rational_point(x) else x.E.F
    first = None
    for k, x in enumerate(items):
        if x is _UNDEF:
            continue
        if first is None:
            first = [field(x)]
        elif field(x) is not first[0]:
            text, where = _POINT_ERRORS[kind]
            if pos is None:  # (a comprehension)
                raise MagmaError(_POINT_ERRORS["sequence"][0], "%s construction" % kind, False)
            raise MagmaError(text % (k + 1) if "%" in text else text, where, True, pos)


def _no_common_universe(items, kind, pos=None):
    """Magma refuses a collection literal (or comprehension) written without
    a universe whose elements have none in common (#2961): strings,
    categories, booleans and sequences (ranges among them) coerce into
    nothing else, so one of them beside an element of another kind has no
    universe ([3, "4"], [3, true], [3, [4]], [3, [4..5]], ["a", Type(3)])."""
    _points_alone(items, kind, pos)
    seen = None
    for x in items:
        if x is _UNDEF:
            continue
        # (a range is a sequence of integers, SeqEnum[RngIntElt] as Magma has it; a category, Type(3), is no
        # string, though Sagebrush keeps its name as one)
        f = ("str" if type(x) is str else "cat" if isinstance(x, _Cat) else "bool" if isinstance(x, bool)
             else "seq" if isinstance(x, (MSeq, MRange)) else "other")
        if seen is None:
            seen = f
        elif f != seen:
            raise _UserErrorAt("Could not find a valid universe for the %s" % kind)


def _unified(items, kind):
    """The items of a literal or comprehension with no declared universe, in the one Magma finds for them all
    ({1, 1.5} holds two reals, {GF(2)!1, 3} one element), or its error (lib/_magma_universe.py)."""
    t = type(items[0]) if items else None
    if t in (str, bool, _Cat) and all(type(x) is t for x in items):
        return items
    if t is MSeq and all(type(x) is t and x.universe is None and getattr(x, "_inf", None) is _ZZ for x in items):
        return items  # (rows of integers)
    if any(isinstance(x, _smat.Matrix) and _smat._is_sr(x._base) for x in items):
        items = _matalg().residue_literal(items, kind)
    return _more().unified(items, kind)


_DEEP = ("deep",)


class _NoUniverse(Exception):
    pass


def _usig(x, depth=1):
    """What the universe of the value x is, as far as a sequence of sequences needs it: ("n", R)
    for an integer, rational, finite-field element or multivariate polynomial with parent R, ("bool",),
    ("str",), ("cat",), ("o",) for any other element or value, ("seq", e)
    for a sequence whose elements' is e (None while it has none: empty, no universe yet); _DEEP past
    the nesting bound (then nothing is decided).  A sequence's elements share one universe already, so a
    sequence of scalars is read from its fixed universe and first element, never scanned; a sequence of
    sequences is merged once over its elements and kept (Magma fixes the universe as it is made)."""
    if x is _UNDEF:
        return None
    if isinstance(x, bool):
        return ("bool",)
    if type(x) is str:
        return ("str",)
    if isinstance(x, _Cat):
        return ("cat",)
    if isinstance(x, int):
        return ("n", _ZZ)
    if isinstance(x, _Fraction):
        return ("n", _QQ)
    if _is_ff(x):
        return ("n", _ffwrap(x.parent()))
    if isinstance(x, _MMPoly):
        return ("n", x.R)
    if isinstance(x, MRange):
        return ("seq", ("n", _ZZ))  # (a range is a sequence of integers, empty or not; never its length)
    if not isinstance(x, MSeq):
        return ("o",)
    if depth > _NEST_MAX:
        return _DEEP
    u = getattr(x, "universe", None)
    if u is not None:
        return ("seq", ("n", u) if u is _ZZ or u is _QQ or isinstance(u, (_MFinField, _MMRing)) else ("o",))
    kept = getattr(x, "_usig", None)
    if kept is not None:
        return kept
    inf = getattr(x, "_inf", None)
    if inf is None and len(x):
        # _inferred returns None for both an undecided row and a mixed row such as [0, 1.5].
        # Read its cached distinction even on the first visit to a copied row.
        _inferred(x, x)
        inf = getattr(x, "_inf", None)
    if inf is _ZZ or inf is _QQ:
        return ("seq", ("n", inf))
    y = _first_defined(x) if len(x) else None
    if y is None:
        y = getattr(x, "sample", None)
        if y is None:
            y = getattr(x, "_wit", None)
    if not isinstance(y, (MSeq, MRange)):
        if inf is _NOINF and isinstance(y, (int, _Fraction)) and not isinstance(y, bool):
            # (numbers that aren't all integers or rationals, [0, 1.5]: their universe is another ring, whatever
            # the first one is)
            return ("seq", ("o",))
        return ("seq", None if y is None else _usig(y, depth + 1))
    e, gs, seen = None, [], set()
    for y in x if len(x) else (y,):  # (emptied, [[1/2]] after Remove: the row kept for its universe)
        if id(y) in seen:
            continue  # (a row shared many times read once)
        seen.add(id(y))
        g = _usig(y, depth + 1)
        e = _usig_meet(e, g)
        if e is _DEEP:
            return _DEEP
        if y is not _UNDEF:
            gs.append(g)
    r = ("seq", e)
    # (kept only once decided and uniform, every row's universe the one they meet in: A := [[1]] cat [[1/2]]
    # meets in the rationals with an integer row, which a literal holding A still makes rational)
    if _usig_known(r) and all(g == e for g in gs):
        x._usig = r
    return r


def _usig_known(g):
    """Whether g decides its universe all the way down (no empty sequence of no universe in it)."""
    while g is not None and g[0] == "seq":
        g = g[1]
    return g is not None and g is not _DEEP


def _usig_meet(a, b):
    """Meet sequences element-wise, ignoring unknown universes. Integers lift into any numeric
    parent, and coefficients into their polynomial ring. _ff_universe has joined finite fields."""
    if a is None or b is _DEEP:
        return b
    if b is None or a is _DEEP:
        return a
    if a[0] != b[0]:
        if {a[0], b[0]} <= {"n", "o"}:
            return ("o",)  # (numbers beside other elements: their coercions decide, as before)
        raise _NoUniverse()
    if a[0] == "seq":
        e = _usig_meet(a[1], b[1])
        return a if e is a[1] else b if e is b[1] else ("seq", e)
    if a[0] == "n":
        for p, q in ((a, b), (b, a)):
            if q[1] is p[1] or q[1] is _ZZ or (isinstance(p[1], _MMRing) and q[1] is p[1].base):
                return p
        P, Q = a[1], b[1]
        if isinstance(P, _MFinField) and isinstance(Q, _MFinField) and P.p == Q.p:
            # (an emptied row's field, whose elements _ff_universe didn't see: they meet in the compositum)
            n = P.n * Q.n // _math.gcd(P.n, Q.n)
            return a if P.n == n else b if Q.n == n else ("n", GF(P.p, n))
        raise _NoUniverse()
    return a


def _usig_needs_lift(g):
    """Whether the rows need lifting into a common rational, finite-field or polynomial ring."""
    while g is not None and g[0] == "seq":
        g = g[1]
    return g is not None and g[0] == "n" and g[1] is not _ZZ


def _usig_into(x, g, made, strict=False):
    """Lift rows into their common rational, finite-field or polynomial universe, including ranges and empty rows.
    Count the elements made across all rows against one collection allowance."""
    if x is _UNDEF:
        return x
    if g[0] == "seq" and g[1] is not None and g[1][0] == "n":
        R = g[1][1]
        if _usig(x) == g:
            return x  # (a sequence of numbers: its fixed universe is all its elements')
        made[0] += x.size() if isinstance(x, MRange) else len(x)
        if isinstance(R, _MMRing):
            R.admit_constants(made[0])
            return MSeq(_into_universe(x, R, "seq"), R)
        if made[0] > _COLLECT_MAX:
            raise _collect_refusal("A sequence of more than %d elements")
        # Keep the rationals inferred, as for a literal containing a fraction.
        target = MSeq([], None if R is _QQ else R)
        if R is _QQ:
            target._inf = _QQ
        try:
            return _like(target, x, _Refused)
        except _Refused:
            if strict:
                raise  # (Append's: refused in its words)
            raise _UserErrorAt("Could not find a valid universe for the sequence")
    if g[0] == "seq" and g[1] is not None and g[1][0] == "seq" and isinstance(x, MSeq):
        if getattr(x, "_usig", None) == g:
            return x  # (kept only when every row is over g already)
        made[0] += len(x)
        if made[0] > _COLLECT_MAX:
            raise _collect_refusal("A sequence of more than %d elements")
        memo = {}
        if not len(x):
            y = _stands_for(x)
            z = None if y is None else _usig_into(y, g[1], made, strict)
            return x if z is y else MSeq([], None, z)
        out = [_usig_into_once(y, g[1], made, memo, strict) for y in x]
        if all(a is b for a, b in zip(x, out)):
            return x
        # (not the old first element's witness, kept for later writes: the new one stands for it)
        t = MSeq(out, None, next((y for y in out if y is not _UNDEF), None))
        t._inf = getattr(x, "_inf", None)
        return t
    return x


def _usig_into_once(x, g, made, memo, strict=False):
    """_usig_into, once for each value: a row shared many times made once (and the same made row shared)."""
    k = id(x)
    if k not in memo:
        memo[k] = (x, _usig_into(x, g, made, strict))
    return memo[k][1]


def _stands_for(x):
    """The element that stands for the universe of the sequence x: its first defined one, or the one kept when it was
    emptied; None when x has none."""
    y = _UNDEF
    if len(x):
        y = x[0] if x[0] is not _UNDEF else _first_defined(x)
    if y is _UNDEF or y is None:
        y = x.sample
    return getattr(x, "_wit", None) if y is _UNDEF or y is None else y


_KNOWN = 1 << 30


def _row_depth(x):
    """What the value x, an element of a sequence, tells of the universe of its rows: _KNOWN when it has one all the way
    down, else how many levels of sequences are known below it ([] 0, [[], []] 1).  The rows of a sequence have one
    universe (_share_universe), so its first row tells."""
    n = 0
    while isinstance(x, MSeq):
        if x.universe is not None or getattr(x, "_inf", None) not in (None, _NOINF):
            return _KNOWN
        x = _stands_for(x)
        if x is None:
            return n
        n += 1
    return _KNOWN


def _share_universe(items):
    """The rows of a sequence of sequences, those that know less of their universe given the others' as Magma's have
    it: S[1] in [[], [1/2]] is an empty sequence over the rationals, in [[], [[]]] one of sequences.  The items as they
    are when all know the same."""
    if not any(isinstance(x, MSeq) for x in items):
        return items
    seen = {}
    for x in items:
        if x is not _UNDEF and id(x) not in seen:
            seen[id(x)] = _row_depth(x)
    return items if len(set(seen.values())) < 2 else _more().filled(items)


def _row_written(s, k, was):
    """s[k] was written, was: the level (_row_depth) of the rows of s before (their first one's, or that of s[k] itself, when
    written into): if it knows more now, the others get it too."""
    if s.universe is not None or not isinstance(s[k], (MSeq, MRange)) or _row_depth(s[k]) <= was:
        return
    s[:] = _share_universe(list(s))
    s.sample = s._wit = s[k]


def _rows_level(s):
    """_row_written's was, before a row is put in s."""
    c = _first_defined(s) if isinstance(s, MSeq) and s.universe is None else None
    return _KNOWN if c is None else _row_depth(c)


def _nested_universe(items, kind):
    """A sequence literal's sequences given their common universe (#17046): refused, as Magma's, when their
    elements have none ([[true], [1]], one level down or more). Decide the common parent across all
    rows before lifting any of them, so a coefficient row can precede or follow a polynomial row."""
    seqs = [x for x in items if x is not _UNDEF]
    if len(seqs) < 2 or not all(isinstance(x, (MSeq, MRange)) for x in seqs):
        return items
    g, seen = None, set()
    try:
        for x in seqs:
            if id(x) in seen:
                continue  # (one value given many times read once)
            seen.add(id(x))
            g = _usig_meet(g, _usig(x))
            if g is _DEEP:
                return items
    except _NoUniverse:
        raise _UserErrorAt("Could not find a valid universe for the %s" % kind)
    if not _usig_needs_lift(g):
        return items
    made, memo = [0], {}
    return [_usig_into_once(x, g, made, memo) for x in items]


def _collection_items(items, where, pos=None):
    # Normalize before hashing: a residue and an integer constant can
    # compare equal even though their original hashes differ.
    sample = next((x for x in items if isinstance(x, (_sfrac.QuotientElement, _AbElt))), None)
    if sample is None:
        return _zq_items(items, where)
    R = sample.parent()
    if where == "[ ... ]" and isinstance(sample, _sfrac.QuotientElement) and any(
            isinstance(x, _sp.Polynomial) or isinstance(x, _sfrac.QuotientElement) and x.parent() is not R for x in items):
        raise MagmaError("No valid universe containing all elements", "[ ... ]", True, pos)
    if isinstance(sample, _AbElt):
        for x in items:
            if isinstance(x, _AbElt) and x.A is not R:
                common, _ = R._common_ambient(x.A)
                if common is None:
                    raise MagmaError("a collection of unrelated abelian groups' elements is not supported yet", where)
                R = common
    return _into_universe(items, R, "seq" if where == "[ ... ]" else "set", pos)


def _tuple_product(items, pos=None, cat=False):
    """The common product for tuple rows and whether any need coercion."""
    target, mixed = None, False
    for x in items:
        if x is _UNDEF:
            continue
        if not isinstance(x, MTuple) or not all(
                _num(v) or _is_ff(v) or isinstance(v, (_MFFPoly, _MMPoly, _sp.Polynomial)) or
                cat and (isinstance(v, (MReal, _NFElt, _smat.Matrix)) or isinstance(v, _MComplex)) for v in x):
            return None, False
        row = _MPairUniverse(tuple(Parent(v) for v in x))
        if target is None:
            target = row
        # Comparing a polynomial ring with a scalar parent is unsupported.
        # Let the product join decide whether that scalar can be lifted.
        elif (_MMRing and any(R is not S and (isinstance(R, _MMRing) or isinstance(S, _MMRing))
                              for R, S in zip(target.rings, row.rings))) or target != row:
            target = target.common(row, pos)
            if target is None:
                return None, False
            mixed = True
    return target, mixed


def _matalg():
    """Collections over a matrix algebra, loaded with the first one."""
    import _magma_matalg
    return _magma_matalg


def _literal_parent(items, kind, pos):
    """The items of a literal and the universe inferred for them: a matrix
    algebra before the collection is built, wherever the first matrix is.
    (The ordinary scalars' path stays fast.)"""
    inf = _infer_from(items)
    if inf is _NOINF:
        if any(isinstance(x, _FFLIN) for x in items) or any(isinstance(x, _smat.Matrix) for x in items) and any(map(_is_ff, items)):
            items = _matalg().ff_literal(items, kind)  # (matrices and vectors over finite fields, and what goes in with them)
        if any(isinstance(x, (_smat.Matrix, _MFFMat)) for x in items):
            return items, _matalg().literal_parent(items, kind, pos)
    return items, inf


_POINTS = ()  # the point classes for finite and quadratic fields, once lib/_magma_curves.py is loaded


def _points_space(s):
    """The points E(F) that the elements of the sequence or set s are in, also when s is emptied or its universe is the
    curve itself ({E | P}); None for elements of another kind."""
    if not isinstance(s, (MSeq, MSet)):
        return None
    u = s.universe
    if u is not None:
        if isinstance(u, MSet):
            return _points_space(u)  # ({Points(E) | P})
        return _points_of(u) if isinstance(u, _ECurveQ) else u if getattr(u, "_points", False) else u._point_set() if hasattr(u, "_point_set") else None
    x = _stands_for(s) if isinstance(s, MSeq) else s.first()
    if x is None or x is _UNDEF:
        x = getattr(s, "_wit", None)
    return _points_of(x.curve()) if isinstance(x, _ECPointQ) else x._magma_parent() if _is_point(x) else None


def _in_plane(a, b):
    """The sequences or sets a and b, both of points of the plane when they have points of different curves over the
    rationals (or the plane's own) and neither has a curve itself for its universe; else as they are."""
    P, Q = _points_space(a), _points_space(b)
    if P is None or Q is None or P.F is not _QQ or Q.F is not _QQ or P == Q or isinstance(a.universe, _ECurveQ) or isinstance(b.universe, _ECurveQ):
        return a, b
    import _magma_curves
    return _magma_curves.in_plane(a), _magma_curves.in_plane(b)


def _points_pair(a, b, op, pos):
    """The universe in which the points of curves in the sequences or sets a and b meet, Magma's error
    when there is none; None for elements of another kind (together, lib/_magma_curves.py)."""
    if _points_space(a) is None and _points_space(b) is None:
        return None
    import _magma_curves
    return _magma_curves.together(a, b, op, pos)


def _perm_items(items, kind, made, pos=None):
    """The items of a collection written without a universe (made, as the constructor was given them) and the
    permutation group they are all in, whose elements they become (lib/_magma_groups.py collected); as they
    are, and None, with no permutation among them."""
    if _POINTS and any(isinstance(x, _POINTS) for x in items):
        P = next(x for x in items if isinstance(x, _POINTS))
        if any(x is not _UNDEF and not (isinstance(x, _POINTS) and x.E == P.E) for x in items):
            Q = next((x for x in items if isinstance(x, _POINTS) and x.E != P.E), None)
            if Q is not None and Q.E.F is P.E.F:
                raise MagmaError("points of different curves in one sequence or set are not supported yet", "[ ... ]" if kind == "seq" else "{ ... }", True, pos)
            if Q is not None and kind != "seq":
                raise MagmaError("Cannot coerce argument %d into the universe" % (next(k for k, x in enumerate(items) if x is Q) + 1), "{ ... }", True, pos)
            raise MagmaError("No valid universe containing all elements", "[ ... ]" if kind == "seq" else "{ ... }", True, pos)
        return items, P._magma_parent()
    if items and _is_rational_point(items[0]):
        if any(x is not _UNDEF and not _is_rational_point(x) for x in items):
            raise MagmaError("No valid universe containing all elements", "[ ... ]" if kind == "seq" else "{ ... }", True, pos)
        E = items[0].curve() if isinstance(items[0], _ECPointQ) else None
        if E is None or any(x is not _UNDEF and not (isinstance(x, _ECPointQ) and x.curve() == E) for x in items):
            # (points of several curves: of the plane, equal when their coordinates are, as Magma's)
            import _magma_curves
            U = _magma_curves.PLANE
            return [x if x is _UNDEF else U._magma_coerce(x) for x in items], U
        return items, _points_of(E)
    if _MADE and any(hasattr(type(x), "_magma_desc") for x in items):
        # (elements of matrix groups: all of one size over one field)
        kinds = [None if x is _UNDEF else _desc(x) or () for x in items]
        first = next(d for d in kinds if d is not None)
        k = next((k for k, d in enumerate(kinds) if d is not None and d != first), None)
        if k is not None and kind == "seq":
            raise MagmaError("No valid universe containing all elements", "[ ... ]", True, pos)
        if k is not None:
            raise MagmaError("Cannot coerce argument %d into the universe" % (k + 1), "{ ... }", True, pos)
    if not any(isinstance(x, _MPerm) for x in items):
        return items, None
    return _groups().collected(items, kind, type(made) is _PermComp, pos)


def _seq(items, universe=None, pos=None):
    made, items = items, list(items)
    if universe is not None:
        _hold(universe)
    if universe is None and _MSeries:
        # Fix the parent before a scalar can survive as an integer in
        # positive characteristic, including when the scalar comes first.
        universe = next((x.R for x in items if isinstance(x, _MAnalytic)), None)
        if isinstance(universe, _MComplexField):
            universe = ComplexField(min(x.R.prec if isinstance(x, _MComplex) else x.prec for x in items if isinstance(x, MReal) or isinstance(x, _MComplex)))
    if universe is None:
        _no_common_universe(items, "sequence", pos)
        items = _cyc_items(items, "[ ... ]")
    if universe is None and _MMPoly:
        universe = next((x.R for x in items if isinstance(x, _MMPoly)), None)
    if universe is None and any(isinstance(x, _MResElt) for x in items):
        items = _res_items(items, None, "seq")
    if universe is None:
        items = _collection_items(items, "[ ... ]")
        items = _ff_universe(items, "[ ... ]")
        items = _nested_universe(items, "sequence")
        if _infer_from(items) is _NOINF and not any(isinstance(x, _MPerm) for x in items):
            items = _unified(items, "seq")  # (permutations: _perm_items, below)
        if any(isinstance(x, _MFFPoly) for x in items):
            items = _ffp_items(items)
            universe = next((x.R if isinstance(x, _MFFPoly) else x.F for x in items if isinstance(x, (_MFFPoly, _MFunRatElt))), None)
        elif items and isinstance(items[0], MTuple):
            # _ff_universe has promoted fields within each coordinate.
            # Integers may still need to enter those fields or the rationals.
            universe, mixed = _tuple_product(items)
            if mixed:
                items = _into_universe(items, universe, "seq")
    else:
        items = _into_universe(items, universe, "seq")
    items, inf = _literal_parent(items, "seq", pos) if universe is None else (items, None)
    if inf is _NOINF:
        # Fix a common coefficient ring before Remove can leave just
        # integers (or nothing). Keep it inferred: membership and mixed
        # concatenation compare elements unless a structure was declared.
        c = next((x for x in items if x is not _UNDEF and not _num(x)), None)
        items, universe = _perm_items(items, "seq", made, pos)
        if isinstance(c, _sp.Polynomial) and isinstance(c.parent(), _MPolyRingZQ):
            P = c.parent()
            if all(x is _UNDEF or _num(x) or (isinstance(x, _sp.Polynomial) and x.parent() is P) for x in items):
                items, inf = _into_universe(items, P, "seq"), P
        elif _is_ff(c) and any(isinstance(x, _Fraction) for x in items):
            # A declared field can coerce a fraction by value, but the two parents have no common
            # universe. Never let the first element of such a row decide a nested sequence's parent.
            raise MagmaError("a sequence mixing rational and finite-field elements is not supported yet", "[ ... ]")
        elif _is_ff(c) and any(_int(x) for x in items) and all(_int(x) or _is_ff(x) for x in items):
            universe = _ffwrap(c.parent())  # _ff_universe already found the common field
            items = _into_universe(items, universe, "seq")
        items = _share_universe(items)
    t = MSeq(_as_inferred(items, inf), universe)
    if universe is None:
        t._inf = inf  # (Magma fixes it as the sequence is made)
        if not items:
            t._null = True  # (written empty, [] or an empty comprehension: no universe)
    return t


def _is_matrix_algebra(u):
    if not isinstance(u, (_smat.MatrixSpace_, _MFFMatSpace)) or getattr(u, "mod", False):
        return False
    _, m, n = _matrix_space_data(u)
    return m == n


def _matrix_algebra(c):
    """The algebra of square matrices the collection c is over, or None."""
    inf = getattr(c, "_inf", None)
    if inf is _ZZ or inf is _QQ:
        return None
    u = _fixed_universe(c)
    if u is None and isinstance(c, (MSeq, MSet)) and inf is None and len(c):
        # (made elsewhere: read from its first element)
        x = c.items[0] if isinstance(c, MSet) else _first_defined(c)
        if isinstance(x, (_smat.Matrix, _MFFMat)) and x.is_square() and not isinstance(x, _MModMat):
            u = Parent(x)
    return u if _is_matrix_algebra(u) else None


def _common_algebra(a, b):
    """The matrix algebra the collections a and b meet in, or None."""
    u, v = _matrix_algebra(a), _matrix_algebra(b)
    return None if u is None and v is None else _matalg().common_algebra(a, b, u, v)


def _admit_matrix_lifts(count, rows, cols):
    # One integer can expand to a whole dense matrix.
    if count * rows * cols > _COLLECT_MAX:
        raise _collect_refusal()


def _as_inferred(items, inf):
    """The items of a collection whose universe Magma infers as inf: in
    the rationals, its integers are rationals (CORR-765-1)."""
    if inf is _QQ:
        return [x if x is _UNDEF else _qelt(x) for x in items]
    if isinstance(inf, (_smat.MatrixSpace_, _MFFMatSpace)):
        return _matalg().inferred(items, inf)
    return items


def _set_universe(items, pos=None):
    """Magma refuses a set of values with no hashing algorithm (records,
    Rationals(), real fields, polynomial rings)."""
    items = _ff_universe(items, "{ ... }", pos=pos)
    for x in items:
        if isinstance(x, (MRec, _RationalField, RealField_, _sp.PolynomialRing_, _SubgroupData)) or isinstance(
                x, _sfrac.PrincipalIdeal) and x.ring() is not _sp.ZZ or _is_err(x) or (
                isinstance(x, MTuple) and any(isinstance(y, MRec) for y in x)):
            raise MagmaError("Invalid set universe (no hashing algorithm)", "{ ... }", True, pos)
    return items


def _set(items, universe=None, derived=False, pos=None):
    made, items = items, list(items)
    if universe is not None:
        _hold(universe)
    if universe is None:
        _no_common_universe(items, "set", pos)
        if items and _is_struct(items[0]):
            category = _struct_cat(items[0])
            for k, x in enumerate(items, 1):
                if _is_struct(x) and _struct_cat(x) != category:
                    msg, where, blank = _UNIVERSE_ERRORS["set"]
                    raise MagmaError(msg % k, where, blank, pos)
        items = _collection_items(_cyc_items(items, "{ ... }"), "{ ... }", pos)
    items = _into_universe(list(items), universe, "set")
    items, inf = _literal_parent(items, "set", pos) if universe is None else (items, None)
    if inf is _NOINF:
        items, universe = _perm_items(items, "set", made, pos)
        if universe is None:
            items = _share_universe(_unified(_ff_universe(items, "{ ... }", "set", pos), "set"))
    m = MSet(_set_universe(_as_inferred(items, inf), pos), "set", universe)
    if universe is None:
        m._inf = inf
        if not items and not derived:
            m._null = True  # (written empty, {} or an empty comprehension: no universe)
    return m


def _iset(items, universe=None, derived=False, pos=None):
    made, items = items, list(items)
    if universe is not None:
        _hold(universe)
    if universe is None:
        _no_common_universe(items, "indexed set", pos)
        items = _collection_items(_cyc_items(items, "{@ ... @}"), "{@ ... @}")
    items = _into_universe(list(items), universe, "indexed")
    items, inf = _literal_parent(items, "indexed", pos) if universe is None else (items, None)
    if inf is _NOINF:
        items, universe = _perm_items(items, "indexed", made, pos)
        if universe is None:
            items = _share_universe(_unified(_ff_universe(items, "{ ... }", "indexed"), "indexed"))
    m = MSet(_set_universe(_as_inferred(items, inf)), "indexed", universe)
    if universe is None:
        m._inf = inf
        if not items and not derived:
            m._null = True  # (written empty, {} or an empty comprehension: no universe)
    return m


def _mset(items, universe=None, derived=False, pos=None):
    made, items = items, list(items)
    if universe is not None:
        _hold(universe)
    if universe is None:
        _no_common_universe(items, "multiset", pos)
        items = _collection_items(_cyc_items(items, "{* ... *}"), "{* ... *}")
    items = _into_universe(list(items), universe, "multi")
    given = items
    items, inf = _literal_parent(items, "multi", pos) if universe is None else (items, None)
    if inf is _NOINF:
        items, universe = _perm_items(items, "multi", made, pos)
        if universe is None:
            items = _share_universe(_unified(_ff_universe(items, "{ ... }", "multi"), "multi"))
    items = _as_inferred(items, inf)
    if isinstance(inf, (_smat.MatrixSpace_, _MFFMatSpace)):
        items = _matalg().multiset_items(given, items, inf, pos)
    m = MSet(_set_universe(items), "multi", universe)
    if universe is None:
        m._inf = inf
        if not items and not derived:
            m._null = True  # (written empty, {} or an empty comprehension: no universe)
    return m


def _still_range(v):
    """Whether a set made by a range still has exactly the range's elements
    (Include, Exclude and the like change its elements, not its range)."""
    lo, hi, step = v.range
    n = (hi - lo) // step + 1
    return len(v.items) == n and all(isinstance(x, int) and not isinstance(x, bool) and lo <= x <= hi and (x - lo) % step == 0 for x in v.items)


# a comprehension ([ e : x in S ], { ... }, {@ ... @}, {* ... *}), a
# selection S[I], a set of a range or a sequence made from one builds at
# most _COLLECT_MAX elements (HARD-FCC-1, HARD-A57-1), as many as the heap
# has room for.  The heap a script has is the limit less what is already in
# use when Magma mode has loaded (its compiled modules: about 68 MB of a
# 96 MiB heap on Node 24 in late October 2026, under the ceiling that
# heap-budget.json sets and scripts/heap-budget.mjs checks in CI), so the
# bound is free // _COLLECT_COST, free = limit - used: no number of our own
# is in it, and a larger heap raises it.
# used is sys._sagebrush_heap_used() (V8's used heap, Node only), rounded
# up to a whole MiB so that the bound moves in steps of 1024 (a heap that
# lies near a MiB boundary can give either of two neighbouring steps from
# one run to the next), and taken once, when this module has finished
# importing (the end of the file): the bound never changes within a
# session.  _COLLECT_USED keeps the heap it was taken from.  Where the host has no
# heap statistics (the browser, Bun, Deno; CPython), used is the fixed
# _COLLECT_RESERVE instead.  (Measured in a 96 MiB heap on Node 24 and 26:
# 49152 triples <x, [x, x+1], x/3>, the costliest element of the tests,
# need a heap of 84 to 88 MiB, about 540 bytes each above the loaded
# 59 MB; at _COLLECT_COST each, the bound there is about 37000, which peaks
# near 80 MB, under 90% of the heap.)
_COLLECT_COST = 1024
_COLLECT_RESERVE = 64 << 20


def _collect_max():
    """The bound, and the heap in use it was taken from, in bytes (None
    where the host can't say), which scripts/heap-budget.mjs checks."""
    # (pyjs: its heap limit; CPython: the machine's total; _capacity, D0)
    import _capacity
    limit = _capacity.heap_figure()
    raw = None
    f = getattr(_sys, "_sagebrush_heap_used", None)
    if callable(f):
        try:
            raw = f()
        except Exception:
            raw = None
    mib = 1 << 20
    used = _COLLECT_RESERVE if raw is None else -(-int(raw) // mib) * mib
    return max(0, limit - used) // _COLLECT_COST, (None if raw is None else int(raw))


_HEAP_CHECK_BYTES = 1 << 20


def _heap_refusal(what, need, free):
    import _capacity
    e = _memory_error(_memguard.memory_guard(what, need, free, "one collection"))
    e.capacity = _capacity.capacity()
    return e


def _heap_admit(need, what, live=False):
    """Admit need against the heap free now and return the measured free
    bytes. Where the host can't say, return None: the collection allowance
    alone decides. A refusal in words rather than the host's abort.
    live: collect also when the heap is nearly full, where a reading
    otherwise counts garbage too."""
    global _cat_credit
    _cat_credit = None  # a new reading, including one for cyclic classes, supersedes the old one
    import _capacity
    f = getattr(_sys, "_sagebrush_heap_live" if live else "_sagebrush_heap_used", None)
    try:
        used = f() if callable(f) else None
    except Exception:
        used = None
    if used is None:
        return
    free = max(0, _capacity.heap_figure() - int(used))
    if need > free:
        raise _heap_refusal(what, need, free)
    return free


def _collect_refusal(what="A collection of more than %d elements", pos=None):
    """The bound's refusal (item D): the memory guards' message, the
    allowance _COLLECT_COST bytes for each of _COLLECT_MAX elements; what
    names what is too large ("A matrix of more than %d entries"), pos where
    it is made.  With D0's record: the memory observed free (capacity),
    which decided nothing."""
    import _capacity
    e = _memory_error(_memguard.memory_guard(what % _COLLECT_MAX, (_COLLECT_MAX + 1) * _COLLECT_COST,
                                             _COLLECT_MAX * _COLLECT_COST, "one collection"))
    e.pos = pos
    e.capacity = _capacity.capacity()
    return e


class _PermComp(list):
    """The permutations a comprehension collected (_collect), told from those written out: Magma finds the universe
    of [ e : x in S ] in another order than [ a, b ]'s (_perm_items)."""


def _collect(gen):
    """A comprehension's elements, refused once there are more than
    _COLLECT_MAX of them, before the collection is built (HARD-FCC-1)."""
    v = []
    exponents = 0
    for x in gen:
        if _MMPoly and isinstance(x, _MMPoly):
            # Expanded results such as R.i + 1 retain dense tuples even
            # though a generator alone needs only its index.
            exponents += x.exponent_bytes()
            if exponents >= _HEAP_CHECK_BYTES:
                _poly_admit(exponents, "A multivariate polynomial computation")
        if len(v) == _COLLECT_MAX:
            # (the elements let go first: the refusal reads the capacity,
            # D0, in what is left of the heap, never on top of them)
            del v[:]
            raise _collect_refusal()
        v.append(x)
    if v and isinstance(v[0], _MPerm):
        return _PermComp(v)
    return v


def _admit_power(s, k):
    """x1, ..., xk in S in a comprehension without a condition: #S^k
    elements, refused before any is built when there are too many (S of a
    known size; otherwise _collect bounds it) (HARD-FCC-1)."""
    if isinstance(s, MRange):
        n = s.size()
    elif isinstance(s, (MSeq, MSet, MTuple, list, tuple)):
        n = len(s)
    elif isinstance(s, _MFinField):
        n = s.q
    else:
        return s
    if n > 1 and (n > _COLLECT_MAX or n ** k > _COLLECT_MAX):
        raise _collect_refusal()
    return s


def _witness(gen):
    """The first of a generator (exists(t){ ... }'s witness, in a 1-tuple), or None."""
    return next(iter(gen), None)


def _rep_test(v, pos):
    """rep{ ... | P }'s condition: a boolean, or Magma's error at rep."""
    if isinstance(v, bool):
        return v
    raise MagmaError("Logical expected", "random/rep construction", False, pos)


def _rep(gen, pos):
    """rep{ e : x in S | P }: the first e for which P holds, or Magma's error."""
    for x in gen:
        return x
    raise MagmaError("Could not find a representative", "{ ... }", True, pos)


# A range's endpoint from a real has at most this many digits (HARD-1CD-1)
_RANGE_DIGITS = 10 ** 5


def _range_int(v, open_, pos):
    """A range's endpoint or step as the integer it is (2/1 or 3.0 too, as
    Magma takes it), or Magma's refusal of one that is not."""
    if type(v) is int:
        return v
    if _is_ff(v):
        F = _ffwrap(v.parent())
        v = int(v) if F.n == 1 else _ff_into(GF(F.p), v)
    elif isinstance(v, _MResElt):
        v = v.v
    elif not isinstance(v, MReal):
        v = _scalar(v)
    if v is None:
        # (Magma takes the constants above; not even a scalar matrix, which
        # the literal [2, A] makes of 2)
        raise _range_refusal(open_, pos)
    if isinstance(v, MReal):
        # (decided from its bits m and exponent e, value m * 2^e, before
        # any expansion: a huge exponent is never made into a huge integer,
        # HARD-1CD-1)
        m, e = v.m, v.e
        if m and e >= 0:
            # (10^_RANGE_DIGITS has fewer bits than this; past it, refused
            # unexpanded; nearer, by its digits)
            if abs(m).bit_length() + e > 4 * _RANGE_DIGITS or len(str(abs(m) << e)) > _RANGE_DIGITS:
                raise MagmaError("a range endpoint of more than %d digits is not supported yet" % _RANGE_DIGITS)
            return m << e
        if not m:
            return 0
        # (|m| < 2^-e: not an integer; else one when 2^-e divides m)
        f = _Fraction(m >> -e) if -e < abs(m).bit_length() and not abs(m) & ((1 << -e) - 1) else _Fraction(1, 2)
    else:
        f = _Fraction(v)
    if f.denominator != 1:
        raise _range_refusal(open_, pos)
    return int(f.numerator)


def _range_refusal(open_, pos):
    what = "Sequence" if open_ == "[" else "Set"
    where = "[ ... ]" if open_ == "[" else "%s ... %s" % (open_, {"{": "}", "{@": "@}", "{*": "*}"}[open_])
    return MagmaError("%s range does not consist of integers" % what, where, True, pos)


def _range(a, b, c, open_, universe=None, pos=None):
    if universe is not None and universe is not _ZZ:
        # (a range's elements are integers: Magma refuses another universe)
        if open_ == "[":
            raise MagmaError("Invalid sequence universe", "[ ... ]", True, pos)
        if open_ == "{":
            raise MagmaError("Invalid set universe (no hashing algorithm)", "{ ... }", True, pos)
        raise MagmaError("a range with a universe in %s ... is not supported yet" % open_)
    # (the universe first, as Magma checks it, CORR-1CD-1)
    a, b, c = (_range_int(v, open_, pos) for v in (a, b, c))
    if isinstance(c, int) and c == 0 and isinstance(a, int) and isinstance(b, int):
        raise MagmaError("Set/Sequence constructor: step must be non-zero", "[ ... ]" if open_ == "[" else "{ ... }", True, pos)
    if open_ != "[" and all(isinstance(v, int) and not isinstance(v, bool) for v in (a, b, c)) \
            and MRange(a, b, c).size() > _COLLECT_MAX:
        # (a set of a range is made element by element: bounded first, as a
        # sequence's range, which stays lazy, needn't be; HARD-1CD-1)
        raise _collect_refusal("A set of more than %d elements")
    if open_ == "[":
        if isinstance(a, int) and isinstance(b, int) and isinstance(c, int):
            return MRange(a, b, c)
        return MSeq(_sa.srange(a, b + c if c > 0 else b - c, c) if False else _frange(a, b, c))
    s = MSet(MRange(a, b, c) if isinstance(a, int) and isinstance(b, int) else _frange(a, b, c), {"{": "set", "{@": "indexed", "{*": "multi"}[open_])
    if isinstance(a, int) and isinstance(b, int) and isinstance(c, int):
        s._inf = _ZZ
    if open_ == "{" and all(isinstance(v, int) and not isinstance(v, bool) for v in (a, b, c)) and c != 0:
        # printed as Magma prints a range set, { 2 .. 6 by 2 } (lowest to
        # highest), while its elements are still that range (_str checks)
        n = len(range(a, b + (1 if c > 0 else -1), c))
        if n >= 2:
            lo, hi = (a, a + (n - 1) * c) if c > 0 else (a + (n - 1) * c, a)
            s.range = (lo, hi, abs(c))
    return s


def _frange(a, b, c):
    out, x = [], a
    while (x <= b) if c > 0 else (x >= b):
        out.append(x)
        x = x + c
    return out


# a container nested deeper than this is refused when it is copied (value
# semantics), below the host's recursion limit (HARD-133-1)
_NEST_MAX = 100
# and a copy that would make more containers than this (a value sharing
# its parts, x := [x, x], copies to a tree of them) is refused before it
# starts, by the collection memory guard: each container the copy makes
# counts as one collection element (_COLLECT_COST bytes; measured on node
# 24.21.0 at about 220 bytes live and 500 at the copy's peak, with the
# count's memo about 40 bytes a part), so the bound is the collection
# bound, from the heap (set at the end of this module, with _COLLECT_MAX;
# HARD-756-1)
_OWN_CONTAINERS_MAX = 0
_OWN_RECORD_WEIGHT = 8


def _own_refusal():
    """The collection memory guard's refusal of a copy of more than
    _OWN_CONTAINERS_MAX containers (each one collection element)."""
    import _capacity
    e = _memory_error(_memguard.memory_guard(
        "A copy of a value of more than %d sequences, sets, tuples and records (a record counting as %d)" % (_OWN_CONTAINERS_MAX, _OWN_RECORD_WEIGHT),
        (_OWN_CONTAINERS_MAX + 1) * _COLLECT_COST, _OWN_CONTAINERS_MAX * _COLLECT_COST, "one collection"))
    e.capacity = _capacity.capacity()
    return e


class _AssocBase:
    """An associative array (lib/_magma_assoc.py), known here before that is loaded."""

    __slots__ = ()


def _is_copied(x):
    """Whether _own copies x part by part (records too: HARD-319-1)."""
    return isinstance(x, (MSeq, MSet, MTuple, MRec, MList, _AssocBase))


def _holds_none(v):
    """Whether _own takes all that the container v holds as it is.  (By the
    types met: a sequence's thousands of elements have one or two.)"""
    return not any(issubclass(t, (MSeq, MSet, MTuple, MRec, MList, _AssocBase, _Undeclared)) for t in set(map(type, _copied_parts(v))))


def _copied_parts(v):
    return v.items if isinstance(v, MSet) else v.vals.values() if isinstance(v, (MRec, _AssocBase)) else v


# The types of values without parts, and the test for a value that no write ever changes, one of them or a tuple of them (a
# tuple written into is a new one, _assign_path): a copy shares it.
_SCALARS = frozenset()
# (the collections that Append(~S, x), Include(~S, x) and the like write into in place: set below)
_GROWN = ()


def _never_written(x):
    return type(x) in _SCALARS or type(x) is MTuple and _SCALARS.issuperset(map(type, x))


# Integers, rationals and strings, and the test for a value whose equality with another of them is Python's: one of these, or
# a tuple or a sequence of them (not an empty one, whose universe counts too).
_VALUES = frozenset()


def _by_value(x):
    t = type(x)
    return t in _VALUES or (t is MTuple or t is MSeq and len(x) > 0) and _VALUES.issuperset(map(type, x))


# The number of the input being run (_session), and the sequence, list or set that S cat:= T, Append(~S, x), Include(~S, x)
# and the others like them (src/magma.ts's IN_OWN) write into in place: one they made for the variable S in this input, and
# that nothing has read as a value since, so that S alone holds
# it.  The translator puts every read of such a variable that could keep the value (T := S, f(S), {S}, for x in S) in
# _read, which ends that: the next Append copies S first.  (S[i], #S and x in S keep nothing of S itself;
# an element or a field of one that may be kept, r`a := S[i], is a copy, _elt.)
_INPUT = [0]
# The same for a part of a variable, Append(~S[1], x), S[1] cat:= T: written into in place when _part made it and since then
# no new input has begun and no value with parts was read where it may be kept (_read): a universe or the domain of a map
# keeps the very part, [S[1] | ], map<S -> ...>.  Its _mine is -_GIVEN[0], which both change.
_GIVEN = [1]
_PARTED = [0]  # (whether _part has marked a part since _GIVEN last changed: _read looks through a value only then)


def _read(v):
    """v, a variable's value, read where it may be kept."""
    t = type(v)
    if t in _GROWN and getattr(v, "_mine", None):
        v._mine = 0
    if not _PARTED[0]:
        return v
    if t is MRec or isinstance(v, _AssocBase) or t is MSeq and len(v) and (v[0] is _UNDEF or type(v[0]) not in _SCALARS) \
            or (t is MList or t is MTuple) and not _SCALARS.issuperset(map(type, v)):
        _GIVEN[0] += 1
        _PARTED[0] = 0
    return v


# What is the universe of a collection, the domain or codomain of a map or in the pairs of its graph is kept there as it is, not
# copied: it and every sequence, list, record and set in it are marked, and the next write into one of them copies that one
# first (_cow).
_HELD = [0]  # (whether any was marked yet)


def _hold(v):
    """v, about to be kept so."""
    if _is_copied(v) and not getattr(v, "_held", 0) and not _never_written(v):
        parts = _copied_parts(v)
        if not _SCALARS.issuperset(map(type, parts)):
            for x in parts:
                if type(x) not in _SCALARS:
                    _hold(x)
        if not isinstance(v, MTuple):
            v._held = _HELD[0] = 1  # (never written into again, so nor are its parts: they are looked through once)
            if isinstance(v, _GROWN):
                v._mine = 0
    return v


def _elt(v):
    """v, an element of such a sequence or list, or a field of one, read where it may be kept: a copy, as the next Append
    leaves the elements where they are."""
    return v if type(v) in _SCALARS else _own(v)


def _mine(s):
    """The sequence, list or set s of a variable to write into: s itself when only the variable holds it, or a copy."""
    if getattr(s, "_mine", 0) != _INPUT[0]:
        s = _fresh(_own(s))
        s._mine = _INPUT[0]
    return s


def _part(s):
    """The part s of a variable, a sequence or list, to write into: s itself when only the variable holds it and no running
    loop goes through it (_cow), or a copy."""
    t = _cow(s)
    if t is s and getattr(s, "_mine", 0) != -_GIVEN[0]:
        t = _fresh(_apart(s))
    t._mine = -_GIVEN[0]
    _PARTED[0] = 1
    return t


def _target(f, s, adds=False, x=None):
    """What the intrinsic f(s, ...) writes into: S's own collection (_mine) when the call is f(~S, ...) for a variable S, or a
    copy of s.  A copy too when putting x in (adds) can still be refused once it is in, as the first element, or a row that
    tells the universe of the others: after an error S is as it was."""
    rc = _REFCALL[0]
    if rc is None or rc[1] is not _VAR or rc[0] is not f or type(s) not in _GROWN:
        return _own(s) if isinstance(s, (MSeq, MSet, MList)) else _as_seq(s)
    if type(s) is not MList:
        if adds:
            if not (s.keys if type(s) is MSet else len(s)) or isinstance(x, (MSeq, MRange)) and _rows_level(s) != _KNOWN:
                return _own(s)
            _settle(s)
        s = _mine(s)
        if type(s) is MSeq:
            s._kinds = s._usig = None
            if s.sample is None and len(s) and s[0] is not _UNDEF:
                s.sample = s[0]  # (as a copy has it)
        return s
    return _mine(s)


def _done(s):
    """s, written into: marked as the variable's own (_Kept) if it is, and it knows of its universe what a copy of it would
    (_keep_inf)."""
    if not getattr(s, "_mine", 0):
        return s
    if getattr(s, "_inf", None) is _NOINF:
        s._inf = None
    return _Kept(s)


def _put(x):
    """x to put in a sequence, set or list: a copy, refused if it is nested too deep for a value with x in it."""
    return x if type(x) in _SCALARS or not _is_copied(x) else _own(MList((x,)))[0]


def _plain_place(items, x):
    """The first position (from 0) of x in the sequence or list items, or -1, when x and the elements before that place are
    all _by_value; else None.  By growing stretches: one found at the start isn't looked for further on."""
    if not _by_value(x):
        return None
    k, n = 0, 16
    while k < len(items):
        part = items[k:k + n]
        if not _VALUES.issuperset(map(type, part)) and not all(map(_by_value, part)):
            return None
        if list.__contains__(part, x):
            return k + list.index(part, x)
        k, n = k + n, 2 * n
    return -1


def _finder(s):
    """The test whether a value, of the universe of the set or sequence s, is in it."""
    items = s.items if isinstance(s, MSet) else s
    if not (s.plain() if isinstance(s, MSet) else all(map(_by_value, items))):
        return lambda x: isinstance(s, MSet) and x in s or any(_cmpeq(x, y) for y in items)
    return lambda x: (x in s if isinstance(s, MSet) else list.__contains__(s, x)) if _by_value(x) else any(_cmpeq(x, y) for y in items)


def _own_size(v, memo, depth=0):
    """How many containers a copy of v makes, counted once per shared
    part (memo, by identity), capped just past _OWN_CONTAINERS_MAX; one
    nested past _NEST_MAX counts as too many."""
    if not _is_copied(v):
        return 0
    if depth >= _NEST_MAX:
        return 1  # (_own refuses it for its depth)
    got = memo.get(id(v))
    if got is not None:
        return got if type(got) is int else got[1]
    memo[id(v)] = (v, _OWN_CONTAINERS_MAX + 1)  # (in progress: a cycle is too many)
    # (a record, with its fields' dictionary, costs several times a small
    # sequence: it counts as _OWN_RECORD_WEIGHT, so that a refused copy
    # still fits a 96 MB heap)
    n = _OWN_RECORD_WEIGHT if isinstance(v, (MRec, _AssocBase)) else 1
    for x in _copied_parts(v):
        if _is_copied(x):
            n += _own_size(x, memo, depth + 1)
            if n > _OWN_CONTAINERS_MAX:
                break
    n = min(n, _OWN_CONTAINERS_MAX + 1)
    # (once counted, a part keeps only its count: every part is reachable from
    # the value being copied while it is counted, so no id is reused, and a
    # refused copy's count fits a 96 MB heap with the library loaded)
    memo[id(v)] = n
    return n


def _own(v, name=None, depth=0, cat=False):
    """Value semantics: an assigned (or passed) container is a copy.  The
    name of the variable assigned lets some structures print it (2*C.1 = 0)."""
    global _cat_credit
    if v is _UNDECLARED:
        v._fail()
    if name is not None and hasattr(v, "_magma_assigned"):
        v._magma_assigned(name)
    if _is_copied(v) and depth >= _NEST_MAX:
        raise MagmaError("a value nested more than %d deep is not supported yet" % _NEST_MAX)
    field_seq = type(v) is MSeq and isinstance(v.universe, _MFinField)
    if field_seq:
        # A name's cat:= already has fresh slots from _cat, and the
        # declared field's elements and holes are immutable.
        if cat:
            return v
        _saved_field_seq(len(v), name)
    elif type(v) is MSeq and v.universe is None and _is_ff(_stands_for(v)):
        _saved_field_seq(len(v), name)
    if _cat_credit is not None and type(v) is MSeq and (field_seq or v.universe is None and _is_ff(_stands_for(v))):
        # (a field that is only inferred, [F.1], counts as a declared one)
        twice, left, last, saved = _cat_credit
        # Each history[i] keeps its slots. A repeated T := S at
        # top level replaces the previous copy in that same name.
        # Never reuse a name across calls or for a nested copy.
        dest = name if last == len(v) and not _CALLPOS else None
        old = saved[1] if dest and saved and dest == saved[0] else 0
        left -= (len(v) - old) * _FIELD_REF_BYTES
        _cat_credit = twice, left, last, (dest, len(v)) if dest else None
    if type(v) is MTuple and _never_written(v):
        return v
    if not _is_copied(v):
        return v.grown() if type(v) is _Kept else v
    # (a field's sequence is scanned one by one still, though it holds none: with copies of it that nearly fill the
    # heap, a loop that makes them faster leaves V8's collector behind, and the process ends out of memory)
    flat = not any(_is_copied(x) for x in v) if field_seq else _holds_none(v)
    if depth == 0 and not flat and any(type(x) not in _SCALARS and _is_copied(x) and not _never_written(x) for x in _copied_parts(v)):
        # (a value with containers in it: the size of its copy first)
        if _own_size(v, {}) > _OWN_CONTAINERS_MAX:
            raise _own_refusal()
    if isinstance(v, MSeq):
        items = v if field_seq else list(v) if flat else [x if type(x) in _SCALARS or _never_written(x) else _own(x, None, depth + 1) for x in v]
        t = MSeq(items, v.universe, getattr(v, "sample", None))
        _keep_inf(t, v, v[0] if len(v) else _UNDEF)
        # (a copy of ConjugacyClasses' sequence prints as its table too)
        copy = getattr(type(v), "_table_copy", None)
        return copy(v, t) if copy is not None else t
    if isinstance(v, MSet):
        # (of its own class: an assigned orbit is still a GSet, printed GSet{@ ... @}, as Magma's)
        s = type(v)((), v.kind, v.universe)
        _keep_inf(s, v, v.items[0] if v.items else _UNDEF)
        s.items = list(v.items) if flat else [x if type(x) in _SCALARS or _never_written(x) else _own(x, None, depth + 1) for x in v.items]
        s.keys = {k: (list(val) if v.kind == "multi" else val) for k, val in v.keys.items()}
        s.range = v.range
        return s
    if isinstance(v, MTuple):
        return MTuple(list(v) if flat else [_own(x, None, depth + 1) for x in v])
    if isinstance(v, MList):
        return MList(list(v) if flat else [_own(x, None, depth + 1) for x in v])
    if isinstance(v, (MRec, _AssocBase)):
        return v._copy(depth)
    return v.grown() if type(v) is _Kept else v


def _keep_inf(t, v, first):
    """The copy t keeps what v knows of its universe: its first defined
    element (_wit) whenever it was looked for, since it stands for the
    universe fixed for the elements when the present ones may not (a
    rational part of a tuple replaced by an integer, CORR-47D-1); its
    inferred universe (_inf) where finding it again would cost more than
    a look at its first element: the integers or rationals (a scan), and
    anything after leading holes.  (_wit is set only by a write, so a
    large copy of a value made by literals keeps no attributes and fits
    its heap, HARD-756-1.)"""
    inf = getattr(v, "_inf", None)
    if inf is not None and (inf is not _NOINF or first is _UNDEF):
        t._inf = inf
    wit = getattr(v, "_wit", None)
    if wit is not None:
        t._wit = wit
    if getattr(v, "_null", False):
        t._null = v._null  # (written empty with no universe, or a field's: the copy is too)


def _remember(s):
    """s is about to lose elements: one of them is kept (_wit) when it is
    an element of a structure the collection's universe isn't otherwise
    known by (a number field, a real field, a polynomial ring, a matrix
    space, a finite field, Integers(m)), so that s emptied keeps its
    universe, as Magma's: S := [a]; Remove(~S, 1); Append(~S, 2) puts in
    a number field element (astra2 on de17ca12)."""
    if getattr(s, "universe", None) is not None or getattr(s, "_wit", None) is not None:
        return
    for y in ((s.first(),) if isinstance(s, MSet) else s):
        if y is _UNDEF:
            continue
        if isinstance(s, MSeq) and s.sample is None:
            s.sample = y  # (a sequence made from a hole on: S := []; S[3] := [1])
        if (isinstance(y, (_NFElt, MReal, _sp.Polynomial, _MFFPoly, _smat.Matrix, _MResElt, _ECPointQ) + _FFLIN + _POINTS) or _is_ff(y)
                or isinstance(s, MSet) and isinstance(y, (MSeq, MRange))):
            s._wit = y
        return


def _carry(t, *srcs, mode="any"):
    """t, a collection made from srcs (a conversion, a sort, a selection, a
    cat or a set operation), keeping what they know of an empty one's
    universe, as Magma's (checked against Magma 2.18): by default the
    integers' if any has it (a range, a declared or fixed universe), else
    written empty with no universe (_null) if all were ({} join
    {Integers() | } has the integers, {} join {} none); "meet": none if
    any had none ({Integers() | } meet {} has none); "first": none if the
    first had none (diff: {} diff {1} has none, {1} diff {1} the
    integers).  Only when every source is known (the integers' or written
    empty): with another or an unknown universe among them t stays
    unknown.  Gcd and Lcm read them (_null_int_collection)."""
    # A conversion keeps the matrix algebra even when there is no element
    # left to witness it. Keep it inferred, just as on the source.
    if len(srcs) == 1 and t.universe is None:
        u = _fixed_universe(srcs[0])
        if u is _ZZ or isinstance(u, (_smat.MatrixSpace_, _MFFMatSpace)):
            t._inf = u
    if not len(t) and getattr(t, "_wit", None) is None:
        # (an emptied source's element, which stands for its universe,
        # goes with the empty result: Sort, Setseq, Seqset of it, _remember;
        # but not past a written empty {} with no universe, in a meet or
        # first in a diff: S meet {}, {} meet S, {} diff S have none, as
        # Magma's; {Integers() | } diff S, S meet {1} keep it, the correctness review on
        # 0118f5a5)
        blank = lambda x: getattr(x, "_wit", None) is None and _provenance(x) == "null"
        if not ((mode == "meet" and any(blank(x) for x in srcs)) or (mode == "first" and srcs and blank(srcs[0]))):
            for x in srcs:
                if getattr(x, "_wit", None) is not None:
                    t._wit = x._wit
                    break
    if len(t) or getattr(t, "universe", None) is not None or getattr(t, "_inf", None) is not None:
        return t
    # (every source must be known, the integers' or written empty: one
    # of unknown or another universe, {Rationals() | } join
    # {Integers() | }, leaves t unknown, refused by Gcd and Lcm, never
    # taken as the integers', the correctness review on 76f3cb21)
    ks = [_provenance(x) for x in srcs]
    if not ks or any(k is None for k in ks):
        return t
    if mode == "meet" and "null" in ks:
        t._null = True
    elif mode == "first" and ks[0] == "null":
        t._null = True
    elif "field" in ks:
        # (the field itself, as Magma's result has it: what is put in later
        # goes into it, and it stays a field's, the correctness review on 0f235472; two
        # different fields, or one not known, only the mark: refused)
        f = _one_field([x for x, k in zip(srcs, ks) if k == "field"])
        if f is _QQ and all(getattr(x, "universe", None) is None for x in srcs):
            t._inf = _QQ
        elif f is not None:
            t.universe = f
        else:
            t._null = "field"  # (a field's elements: Magma's "GCD not defined for field")
    elif "int" in ks:
        t._inf = _ZZ
    else:
        t._null = True
    return t


def _provenance(s):
    """What is known of the universe of the (empty) collection s: "int",
    "field", "null" (written empty, no universe), or None."""
    if isinstance(s, MRange):
        return "int"
    u, inf = getattr(s, "universe", None), getattr(s, "_inf", None)
    mark = getattr(s, "_null", False)
    if mark == "field":
        return "field"  # (before what its integers inferred: a field's still)
    if u is _ZZ or (u is None and inf is _ZZ):
        return "int"
    if u is _QQ or isinstance(u, _MFinField) or (u is None and inf is _QQ):
        return "field"
    if u is None and inf is None and mark is True:
        return "null"
    return None


def _one_field(srcs):
    """The field (the rationals or a finite field) of the collections srcs,
    each of a field's provenance, if they have one and it is known, else
    None."""
    f = None
    for s in srcs:
        u = getattr(s, "universe", None)
        g = u if u is _QQ or isinstance(u, _MFinField) else _QQ if u is None and getattr(s, "_inf", None) is _QQ else None
        if g is None:
            return None
        if f is not None and g is not f:
            return None
        f = g
    return f


def _keep_wit(t, s):
    """t, a selection from s, keeping the element that stands for s's
    universe (CORR-765-2: S[1..1] after S[1] := <4,"r"> in a sequence of
    <rational, string> tuples still takes <1/3,"s">)."""
    wit = getattr(s, "_wit", None)
    if wit is None and not len(t) and isinstance(s, MSeq):
        y = _stands_for(s)
        wit = None if _fixed_universe(s) is not None else y  # (nothing selected: its elements' universe kept)
    if wit is not None:
        t._wit = wit
    return t


# The collections running for statements iterate over, innermost last: [the collection, the ids of the
# writable containers in it, found at the first write any loop body makes, else None, and where those aren't all of
# them the ids of the copies made since, else None]. _assign_path copies such a container before writing into it
# (_cow), so the loop goes on seeing the value it started with.
_ACTIVE = []
# Universes whose elements are never containers: their sequences' elements need no look.
_PLAIN_UNIVERSES = ()
_WRITABLE = ()  # (MSeq, MList, MRec): the containers _assign_path writes into in place


# How many containers a loop's collection lists for _cow, at most: the levels of the collection are listed whole,
# outermost first, while they fit. Where a deeper level doesn't, any container is copied before the first write
# into it that isn't a copy made since (_cow).
_WRITABLE_BUDGET = 1 << 14
_LISTED_ALL = [1]  # (whether _writable_in listed every level, the last time)


def _parts_to_look_at(x):
    """The containers directly in x that _writable_in looks into: none in a sequence over a ring of numbers or a
    finite field, and no pair of plain values (checked in place: not even a temporary record for each)."""
    if isinstance(x, MSeq) and _PLAIN_UNIVERSES and isinstance(x.universe, _PLAIN_UNIVERSES):
        return
    for y in _copied_parts(x):
        if not _is_copied(y):
            continue
        if isinstance(y, MTuple) and len(y) == 2 and not _is_copied(y[0]) and not _is_copied(y[1]):
            continue
        yield y


def _writable_in(v):
    """The ids of the sequences, lists and records in v (v too), each shared one looked into once, level by level
    from v while a whole level fits _WRITABLE_BUDGET (its containers counted first, none recorded past the
    budget; at most one more is held while counting). Tuples and sets are looked through but not listed: no write
    goes into them in place."""
    # Use the visited set itself for the result. On a large level, a separate result and another set
    # for the next level can exhaust a small heap while the previous collection's listing is still cached.
    seen, skip, level = {id(v)}, [], [v]
    _LISTED_ALL[0] = 1
    while level:
        room = _WRITABLE_BUDGET - len(seen)
        nxt = []
        for x in level:
            if not isinstance(x, _WRITABLE):
                skip.append(id(x))
        for x in level:
            for y in _parts_to_look_at(x):
                key = id(y)
                if key not in seen:
                    if len(nxt) == room:
                        # This level does not fit. Undo just its additions, leaving all earlier levels intact.
                        seen.difference_update(skip, (id(z) for z in nxt))
                        _LISTED_ALL[0] = 0
                        return seen
                    seen.add(key)
                    nxt.append(y)
        level = nxt
    seen.difference_update(skip)
    return seen


def _loop_iter(s, line=None, col=None):
    """A for statement sees the collection's value at loop entry: the collection is held until the loop ends (by
    its end, a break or an error), and a write into a container in it copies that container first (_cow). Nothing
    is looked at or copied until a write."""
    if not _is_copied(s):
        yield from _iter(s, line, col)
        return
    entry = [s, None, None]
    _ACTIVE.append(entry)
    try:
        yield from _iter(s, line, col)
    finally:
        for k in range(len(_ACTIVE) - 1, -1, -1):
            if _ACTIVE[k] is entry:
                del _ACTIVE[k]
                break


# The last collection listed by _writable_in, as [its id, its writable ids, whether they are all], or nothing. A loop entered again over
# the same collection (an inner loop, each pass of an outer one) reuses its list. It goes when a write lands in
# place in one of its listed containers (_listed_write), the only way what it lists can change, and before another
# collection is listed: no more than one listing is ever held, the one being made included.
_LISTED = []


def _listing(v):
    """_writable_in(v), from _LISTED when v was the last collection listed and nothing listed in it has been written
    into since (_LISTED_ALL as it was then)."""
    # The runtime gives objects monotonically increasing ids (src/runtime/ops.ts). Holding v itself here
    # would keep whole temporary collections alive after their loops. Elsewhere ids may be reused.
    if _sys.implementation.name != "pyjs":
        return _writable_in(v)
    key = id(v)
    if _LISTED and _LISTED[0][0] == key:
        _LISTED_ALL[0] = _LISTED[0][2]
        return _LISTED[0][1]
    _LISTED.clear()  # (before the new listing is made: one at a time)
    ids = _writable_in(v)
    _LISTED.append([key, ids, _LISTED_ALL[0]])
    return ids


def _listed_write(obj):
    """obj is about to be written into in place: forget the listings that list it."""
    if _LISTED:
        k = id(obj)
        _LISTED[:] = [e for e in _LISTED if k not in e[1]]


def _cow(obj):
    """obj, or a copy of it to write into when a running loop's collection holds it (_loop_iter): a sequence or
    list part by part, sharing its elements (each copied in turn if written into); a record whole. (The ids stay
    valid: the collection, never written into itself, keeps every container in it alive.)"""
    if not isinstance(obj, _WRITABLE):
        return obj
    if _HELD[0] and getattr(obj, "_held", 0):
        return _fresh(_apart(obj))
    if not _ACTIVE:
        _listed_write(obj)
        return obj
    for entry in _ACTIVE:
        if entry[1] is None:
            entry[1] = _listing(entry[0])
            entry[2] = None if _LISTED_ALL[0] else set()
        if id(obj) in entry[1] or entry[2] is not None and id(obj) not in entry[2]:
            break
    else:
        _listed_write(obj)
        return obj
    return _fresh(_apart(obj))


def _fresh(t):
    """t, a copy just made for the variable: the running loops know that it is none of theirs."""
    for entry in _ACTIVE:
        if entry[2] is not None:
            entry[2].add(id(t))
    return t


def _apart(obj):
    """_cow's copy of obj, its parts shared."""
    if isinstance(obj, MList):
        return MList(list(obj))
    if isinstance(obj, MSeq):
        t = MSeq(list(obj), obj.universe, getattr(obj, "sample", None))
        _keep_inf(t, obj, obj[0] if len(obj) else _UNDEF)
        copy = getattr(type(obj), "_table_copy", None)
        return copy(obj, t) if copy is not None else t
    return _own(obj)


def _defined(s):
    """The defined elements of the sequence s, in order: Magma's loops and comprehensions pass over its holes."""
    return (x for x in s if x is not _UNDEF)


def _no_poly_seq(name, *args):
    """Magma's error for a polynomial where a sequence goes: it is not the sequence of its coefficients."""
    if isinstance(args[0], _sp.Polynomial):
        raise _bad_types(name, args, _located(name))


def _complete(s, name, message="All of the sequence elements must be defined", more=()):
    """Magma's error for a sequence with holes, for what reads them all (Sort, Reverse, &+)."""
    _no_poly_seq(name, s, *more)
    if isinstance(s, MSeq) and any(x is _UNDEF for x in s):
        raise MagmaError(message, "'%s'" % name, True, _located(name))


def _iter(s, line=None, col=None):
    # A source loop supplies its binder's position, as two arguments: a tuple would take one more of the bracket
    # levels the generated Python is allowed. Magma 2.18-5 adds no trailing blank line to this error there. Keep
    # the usual spacing for internal calls without a binder.
    if isinstance(s, MSeq):
        return _defined(s)
    if isinstance(s, (MSeq, MRange, MTuple, list, tuple)):
        return iter(s)
    if isinstance(s, MSet):
        return iter(list(s))
    if isinstance(s, str):
        raise MagmaError("Iteration is not possible over this object", "for", line is None, None if line is None else (line, col))
    t = _type_name(s)
    if (isinstance(s, (int, _Fraction, MReal, _sp.Polynomial, _sp.PolynomialRing_, _MFFPolyRing, _IntegerRing, _RationalField,
                       RealField_, _NFField, _MFunRat))
            or (t and t.endswith("Elt")) or t in _NO_ITERATION or isinstance(s, MMap) or _program_type(s)):
        # (an element (a number, a polynomial, a finite field's or a residue ring's), an infinite structure, a map or a
        # function: Magma's words, as Magma 2.18-5 says them)
        raise MagmaError("Iteration is not possible over this object", "for", line is None, None if line is None else (line, col))
    if hasattr(s, "__iter__"):
        return iter(s)
    # (a group and other structures Magma enumerates, in an order not modelled)
    raise MagmaError("iteration over %s is not supported yet" % ("a " + t if t else "this object"), "for")


def _iter_set(s, line=None, col=None):
    """_iter for a set, or a question about all elements: a matrix group's order of its elements doesn't show."""
    f = getattr(type(s), "unordered", None)
    return _iter(s, line, col) if f is None else f(s)


_COLLECTIONS = (MSeq, MRange, MSet, MTuple, list, tuple)


def _is_collection(s):
    """Whether s is a sequence, a set, a list or a tuple, or a value such as a sequence of subgroup records that says
    itself what isn't supported."""
    return isinstance(s, (_COLLECTIONS, _IsoNotModelled))


def _kept_elements(s):
    """The elements of s for a caller that keeps them all: those of a
    structure, which are made one at a time however many there are, refused
    past what one collection may hold."""
    if isinstance(s, (MSeq, MSet, MTuple, list, tuple)):
        return _iter(s)
    if isinstance(s, (MRange, _MResRing)) and (s.size() if isinstance(s, MRange) else s.m) > _COLLECT_MAX:
        raise _collect_refusal()
    return _counted(_iter(s))


def _counted(xs):
    for n, x in enumerate(xs):
        if n == _COLLECT_MAX:
            raise _collect_refusal()
        yield x


# Infinite structures, which Magma doesn't iterate over
_NO_ITERATION = frozenset("RngInt FldRat FldRe FldCom RngUPol RngMPol FldNum FldQuad FldCyc FldFunRat Assoc".split())


def _to(a, b, c):
    if c == 0:
        raise MagmaError("the step must be nonzero")
    return iter(range(a, b + 1, c)) if c > 0 else iter(range(a, b - 1, c))


def _check_index(n, i):
    if not isinstance(i, int) or isinstance(i, bool):
        raise MagmaError("Bad argument types\nArgument types given: %s" % _type_of(i))
    if i < 1 or i > n:
        raise MagmaError("Index %d (%d) should be in the range [1 .. %d]" % (abs(i), i, n) if i < 1 else "Sequence element %d not defined" % i)


def _integers_only(i, words, pos):
    """The indices i of a selection S[i], all integers, else Magma's words."""
    if isinstance(i, MSeq) and not all(_int_index(j) for j in i):
        raise MagmaError(words, "'[]'", True, pos)


def _read_index(n, i, pos, seq):
    """s[i]'s checks, in Magma's words at the "[" (checked against Magma):
    an index outside [1 .. n] is "Index 1 (i) should be in the range
    [1 .. n]", but any index of an empty sequence is "Sequence element i
    not defined"."""
    if not isinstance(i, int) or isinstance(i, bool):
        raise MagmaError("Bad argument types", "'[]'", True, pos)
    if i < 1 or i > n:
        if seq and n == 0:
            raise MagmaError("Sequence element %d not defined" % i, "'[]'", True, pos)
        raise MagmaError("Index 1 (%d) should be in the range [1 .. %d]" % (i, n), "'[]'", True, pos)


def _int_index(j):
    return isinstance(j, int) and not isinstance(j, bool)


def _first_outside(r, n):
    """The first place k (1-based) and member j of the range r outside
    [1 .. n], from its ends without walking it (HARD-A57-1), or None."""
    size = r.size()
    if size == 0:
        return None
    if not 1 <= r.a <= n:
        return 1, r.a
    last = r.a + (size - 1) * r.c
    if 1 <= last <= n:
        return None
    # the first member past n (going up) or below 1 (going down)
    k = (n - r.a) // r.c + 2 if r.c > 0 else (r.a - 1) // (-r.c) + 2
    return k, r.a + (k - 1) * r.c


def _admit_selection(i, n, pos, outside):
    """An index list's checks before any element is taken: a range's
    members outside [1 .. n] from its ends (outside(k, j) says it), then
    the result's size against _COLLECT_MAX (HARD-A57-1)."""
    if isinstance(i, MRange):
        bad = _first_outside(i, n)
        if bad is not None:
            raise outside(*bad)
        if i.size() > _COLLECT_MAX:
            raise _collect_refusal("A selection of more than %d elements", pos)


_NOINF = object()  # (no recognized common numeric universe)


def _infer_from(items):
    """Infer a numeric universe for both literals and the first write to
    an empty collection. Undefined elements don't count."""
    u, frac = None, False
    for x in items:
        if x is _UNDEF:
            continue
        if u is None and isinstance(x, _MNFElt):
            # _cyc_items already lifted the constants in a literal.
            parent = x._magma_parent()
            if all(y is _UNDEF or (isinstance(y, _MNFElt) and y._magma_parent() is parent) for y in items):
                return parent
            return _NOINF
        if isinstance(x, bool) or not isinstance(x, (int, _Fraction)):
            return _NOINF
        u = _ZZ
        frac = frac or isinstance(x, _Fraction)
    return _QQ if frac else u


def _settle(s):
    """s has no known universe yet (it was empty, or only undefined): its
    universe is fixed from its first defined elements, as Magma fixes it,
    even after holes (CORR-BCFD-2).  Once known it never changes: Magma
    doesn't widen it, it refuses what doesn't go in (CORR-D689-1).  (Found
    once: while nothing is defined a scan finds only holes.)"""
    if getattr(s, "_inf", None) is None:
        s._inf = _infer_from(s.items if isinstance(s, MSet) else s)
        if _MMPoly and s._inf is _NOINF and isinstance(s, MSeq) and s.universe is None:
            first = _first_defined(s)
            if isinstance(first, _MMPoly):
                s.universe = first.R
    if s._inf is not None and getattr(s, "_null", False) is True:
        # Fix the product at the first defined tuple, just as for a
        # literal. A nested write can later replace any coordinate.
        if isinstance(s, MSeq) and s._inf is _NOINF and s.universe is None:
            first = next((x for x in s if x is not _UNDEF), None)
            if isinstance(first, _MAnalytic):
                s.universe = first.R
            elif isinstance(first, MTuple):
                s.universe, _ = _tuple_product([first], cat=True)
            elif isinstance(first, _MPerm):
                s.universe = first.G
        elif isinstance(s, MSet) and s._inf is _NOINF and s.universe is None and s.items and isinstance(s.items[0], _MPerm):
            s.universe = s.items[0].G
        s._null = False  # (its elements fixed a universe: no longer null)
    # (a field's mark stays: an integer put in doesn't make it the
    # integers', the correctness review on 0f235472; Gcd and Lcm refuse it)


def _admit_element(obj, val, pos):
    """val as an element of the sequence obj, coerced into obj's fixed
    universe, or refused before anything is written ("Sequence mutation
    failed", CORR-D689-1).  A sequence of sequences: its element universe
    is a sequence universe with its own universe, so a whole new element
    must be a sequence whose elements go into the other elements' universe,
    and it takes that universe (CORR-BCFD-3)."""
    refuse = lambda: MagmaError("Sequence mutation failed", ":=", False, pos)
    _settle(obj)  # (one made elsewhere: its universe fixed from what it holds)
    if _groups_in(obj):
        _groups().universe(obj)
    w = _universe(obj, True)
    # (the universe fixed for it: declared, a finite field too, or inferred)
    u = w[1] if w is not None and w[0] == "struct" else obj.universe
    if u is not None:
        y = _coerce_struct(val, u)
        if y is _NOCOERCE:
            raise refuse()
        if y is not None:
            return y
    # (its first defined element says what its elements are: Magma fixed
    # them all in one universe)
    c = _first_defined(obj)
    if c is None and u is None:
        c = _stands_for(obj)  # (none now: the one kept for the universe of an emptied sequence, or of an empty row)
    if c is None and u is not None:
        raise MagmaError("an element of a sequence over %s is not supported yet" % _str(u))
    return val if c is None else _like(_telling(obj, c, val), val, refuse)


def _telling(s, y, x):
    """y, an element of the collection s, or where y is a set, a tuple or a sequence of them that doesn't say what
    its elements are, {} in [{}, {1}], one like the elements of s that does, for x to be made like it."""
    z = y
    while isinstance(z, MSeq) and len(z):
        z = z[0]
    return _more().telling(s, y, x) if isinstance(z, (MSet, MTuple)) else y


def _coerce_struct(x, u):
    """x coerced into the structure u, as Magma coerces into a fixed
    universe: _NOCOERCE where it can't, None where Sagebrush doesn't know
    u's elements (the caller then refuses, CORR-9348-1).  A finite field
    takes integers, rationals prime to p and its subfields' elements
    (_ff_into); the integers take a prime field's elements, the rationals
    none (as Magma does, CORR-A6D-1)."""
    if isinstance(u, _MSeriesRing):
        return u.sequence_element(x)
    if isinstance(u, _MAnalyticRing):
        return u._magma_coerce(x)
    if isinstance(u, _MPairUniverse):
        return u.coerce(x)
    if isinstance(u, (MSet, MSeq, MRange)):
        return _member_of(u, x)
    if isinstance(u, _smat.MatrixSpace_) and _smat._is_sr(u.base_ring()) or isinstance(u, _MModSpace) and u._magma_ring:
        y = _matalg().into_space(u, x)
        if y is not None:
            return y
    if isinstance(u, _MFunRat):
        return _more().fun_elt_into(u, x)
    if isinstance(u, _MCoeffPolyRing):
        return _more().coeff_poly_into(u, x)
    if isinstance(u, _MFinField):
        y = _ff_into(u, x)
        return _NOCOERCE if y is None else y
    if isinstance(u, _ECurveQ):
        u = _points_of(u)
    if hasattr(u, "_map_element"):
        y = u._map_element(x)
        return _NOCOERCE if y is None else y
    if isinstance(u, (_MResRing, _MFFPolyRing, _MMRing, _MVectorSpace, _MSubspace, _MPolyQuotient, _AbGroup, _MOrder, _MOrderField)) or _is_perm_group(u):
        try:
            return u._collection_element(x) if isinstance(u, _MOrder) else u._magma_coerce(x)
        except MagmaError as e:
            if _refuses(e) if not isinstance(u, (_MResRing, _MFFPolyRing)) else getattr(e, "_memory_refusal", False):
                raise  # (a refusal of Sagebrush's, not Magma's error)
            return _NOCOERCE
    if (u is _ZZ or u is _QQ) and _is_ff(x):
        W = _ffwrap(x.parent())
        if u is _ZZ and W.n == 1:
            return int(x)
        if u is _ZZ and _ffsub.prime_value(x) is not None:
            return _ffsub.prime_value(x)
        return _NOCOERCE
    d = _udesc(u)
    return None if d is None else _into(x, d, u)


def _elt_ring(c):
    """The structure the element c belongs to, for _into: a polynomial's
    or a number field element's parent, a real's field (its precision);
    None for others."""
    if isinstance(c, (_sp.Polynomial, _NFElt)):
        return c.parent()
    if isinstance(c, MReal):
        return RealField_(c.prec)
    return None


def _space_takes(S, x):
    """S!x for a vector space or a subspace S, or _NOCOERCE."""
    try:
        return S._magma_coerce(x)
    except MagmaError as e:
        if _refuses(e):
            raise
        return _NOCOERCE


def _elt_into(x, c):
    """x as an element of the parent of the element c, or _NOCOERCE; None
    where Sagebrush doesn't know how Magma coerces into it."""
    if isinstance(c, (_MOrderElt, _MOrderFraction)):
        return _coerce_struct(x, c._magma_parent())
    if _is_ff(c):
        return _coerce_struct(x, _ffwrap(c.parent()))
    if isinstance(c, (_sfrac.QuotientElement, _AbElt)):
        return _coerce_struct(x, c.parent())
    if isinstance(c, (_MFFPoly, _MMPoly)):
        return _coerce_struct(x, c.R)
    if isinstance(c, _MResElt):
        return _NOCOERCE if isinstance(x, (bool, str)) else _coerce_struct(x, c.R)
    if isinstance(c, _MFunRatElt):
        return _more().fun_elt_into(c.F, x)
    if isinstance(c, _MFFVec) and not (isinstance(x, _MFFVec) and x.F is c.F):
        return _space_takes(Parent(c), x)  # (0, coordinates, a vector over another field)
    if isinstance(c, _FFLIN):
        y = _ffm_like(c, x)
        return _NOCOERCE if y is None else y
    if isinstance(c, _MCoeffPoly):
        return _more().coeff_poly_into(c.R, x)
    if isinstance(c, _MAnalytic):
        return x if getattr(x, "R", None) is c.R else _coerce_struct(x, c.R)
    if isinstance(c, _MVector):
        # (in c's subspace, or of the full space; a vector over another ring in neither)
        if isinstance(x, _MVector) and (x._base is not c._base or _space_of(x) is _space_of(c) and len(x) == len(c)):
            return x if x._base is c._base else _NOCOERCE
        return _coerce_struct(x, Parent(c))
    d = _desc(c)
    if d is not None and d[0] != "elt":
        if (d[0] == "Z" or d[0] == "Q") and _is_ff(x):
            return _coerce_struct(x, _ZZ if d[0] == "Z" else _QQ)
        return _into(x, d, _elt_ring(c))
    if type(x) is type(c) and (not hasattr(c, "parent") or x.parent() is c.parent()):
        return x
    return None


def _first_defined(s):
    """The first defined element of the sequence s, which stands for the
    universe Magma fixed for its elements; found once and kept, since that
    universe never changes (HARD-400-1: a write after many holes doesn't
    scan them each time).  None while s has none."""
    w = getattr(s, "_wit", None)
    if w is None:
        w = next((x for x in s if x is not _UNDEF), None)
        s._wit = w
    return w


def _fixed_universe(c):
    """The universe fixed for the collection c, declared or inferred, or None."""
    if isinstance(c, MRange):
        return _ZZ
    if getattr(c, "universe", None) is not None:
        return c.universe
    inf = getattr(c, "_inf", None)
    return None if inf is _NOINF else inf


def _maps_alike(f, g):
    """Whether the value g is a map of f's domain and codomain, as one put in f's place has to be."""
    return isinstance(g, MMap) and (g is f or _cmpeq(g.dom, f.dom) and _cmpeq(g.cod, f.cod))


_LIKE_DEPTH_MAX = 100


def _like(c, val, refuse, depth=2, spent=None):
    """val made an element of the same universe as c (the first defined
    element of the collection val goes into), all the way down, or
    refused: Magma fixed one universe for the collection's elements
    (CORR-BCFD-3, CORR-400-1, CORR-400-2).
    - c a sequence or a set of any kind: val a collection of c's kind (a
      set becomes c's kind of set), its elements coerced into c's fixed
      universe or, when that isn't a known structure, each made like c's
      first defined element; it keeps c's declared and fixed universe;
    - c a tuple: val a tuple of its length, each part made like c's;
    - c a scalar: val coerced into c's parent when Sagebrush knows it, else
      of c's own type; anything else is refused as not supported (Magma
      may convert it), never written unchecked.
    depth is val's level in the value it goes into (an element of a
    sequence is at level 2): past 100 it is refused in words, before the
    host's recursion limit, whatever bounds the caller has (HARD-934-1)."""
    # (spent: the entries of the matrices that the scalars in the whole of val become)
    if type(val) is int and type(c) is int:
        return val
    spent = [0] if spent is None else spent
    if depth > _LIKE_DEPTH_MAX and isinstance(val, (MSeq, MSet, MTuple, MRange)):
        raise MagmaError("a value nested more than %d deep is not supported yet" % _LIKE_DEPTH_MAX)
    if isinstance(c, MRange):
        # (a range is a sequence of integers: what goes in beside it is made an integer sequence, as
        # Append(~S, [3, 4]) after S := [[1..2]], #17046)
        c = MSeq([])
        c._inf = _ZZ
    if isinstance(c, (MSeq, MSet)):
        if not isinstance(val, (MSeq, MRange) if isinstance(c, MSeq) else MSet):
            raise refuse()
        if isinstance(c, MSet) and val.kind == "multi" and c.kind != "multi":
            raise refuse()  # (a multiset doesn't go into a set's universe)
        if isinstance(val, MRange) and val.size() > _COLLECT_MAX:
            # (a range becomes a sequence of its elements: bounded first)
            raise _collect_refusal("A sequence of more than %d elements")
        u = _fixed_universe(c)
        if isinstance(u, _MMRing) and isinstance(c, MSeq):
            return MSeq(_into_universe(val, u, "seq"), u)
        known = u is not None and (_udesc(u) is not None or isinstance(u, (_MFinField, _MPairUniverse, _MResRing, _MFFPolyRing, _MCoeffPolyRing, _MVectorSpace, _MSubspace, _MAnalyticRing, _MOrder, _MOrderField))
                                   or _is_perm_group(u) or u is c.universe and isinstance(u, (MSet, MSeq, MRange)))
        if isinstance(u, (_MVectorSpace, _MSubspace)):
            _vspace_admit(u, len(val), ":=")
        elif isinstance(u, _MPairUniverse):
            _more().admit_product(u, val, spent)
        budget = [] if isinstance(u, _MPairUniverse) else None
        # (else the elements are made like c's first defined element; an
        # emptied c keeps its sample, CORR-9348-FU1)
        inner = None
        if not known:
            inner = _first_defined(c) if isinstance(c, MSeq) else next(iter(c.items), None)
            if inner is None and isinstance(c, MSet):
                inner = getattr(c, "_wit", None)
            if inner is None and isinstance(c, MSeq):
                inner = c.sample
                if inner is None and u is None:
                    return _as_seq(val)  # (c empty, with no universe: anything goes in, and keeps its own)
            if inner is not None and u is None and isinstance(val, MSeq) and not len(val) and _row_depth(inner) < _KNOWN:
                x = _stands_for(val)
                if isinstance(x, MSeq):  # ([[1/2]] emptied, put beside [[]]: its rows' universe stays)
                    t = MSeq([], c.universe, _like(inner, x, refuse, depth + 1, spent))
                    t._inf = getattr(c, "_inf", None)
                    return t
        out = []
        for x in list(val):  # (a multiset's elements as often as they occur)
            if x is _UNDEF:
                out.append(x)
            elif known:
                y = u.coerce(x, budget) if budget is not None else _more().part_into(u, x, spent)
                if y is _NOCOERCE:
                    raise refuse()
                out.append(y)
            elif inner is not None:
                out.append(_like(inner, x, refuse, depth + 1, spent))
            elif u is not None:
                raise MagmaError("an element of a collection over %s is not supported yet" % _str(u))
            else:
                out.append(x)  # (c empty, with no universe: anything goes in)
        if isinstance(c, MSeq):
            # (an empty val beside [GF(5)!2]: a row over GF(5), c's first element stands for it)
            # (nor c's kept row, [[]]'s, when val's rows know more of their universe: emptied, t is over theirs)
            y = c.sample if out or inner is None else inner
            if out and isinstance(y, MSeq) and _row_depth(y) < _KNOWN:
                y = None
            t = MSeq(out, c.universe, y)
        else:
            # (of val's own class when c is of it: an orbit put in a sequence of orbits stays a GSet, in one of
            # indexed sets it is an indexed set, as Magma's)
            t = (type(val) if isinstance(val, MSet) and type(c) is type(val) and val.kind == c.kind else MSet)(out, c.kind, c.universe)
            if not out and inner is not None:
                t._wit = inner
        inf = getattr(c, "_inf", None)
        if inf is not None:
            t._inf = inf
        return t
    if isinstance(c, MTuple):
        if not isinstance(val, MTuple) or len(val) != len(c):
            raise refuse()
        return MTuple([_fact_like(p, _like(p, q, refuse, depth + 1, spent)) for p, q in zip(c, val)])
    if _is_point(c):
        try:
            return Parent(c)._magma_coerce(val)  # (also from its coordinates, [4, 1])
        except MagmaError as e:
            if "supported" in str(e):
                raise
            raise refuse()
    if isinstance(c, MMap):
        if not _maps_alike(c, val):
            raise refuse()
        return val
    if isinstance(val, (MSet, MTuple)) or isinstance(val, (MSeq, MRange)) and not isinstance(c, (_MVector, _MFFVec, _MPerm)):
        raise refuse()
    y = _matalg().beside_element(c, val)
    if y is None:
        y = _more().element_like(c, val, spent)
    if y is _NOCOERCE:
        raise refuse()
    if y is not None:
        return y
    raise MagmaError("putting a %s among elements of type %s is not supported yet" % (_ext_type(val), _ext_type(c)))


def _as_seq(s):
    """A sequence copy of s, keeping its declared universe, sample and fixed
    universe (a range's being the integers), for the intrinsics that make a
    new sequence from an old one (CORR-D689-2)."""
    t = MSeq(s, getattr(s, "universe", None), getattr(s, "sample", None))
    inf = _ZZ if isinstance(s, MRange) else getattr(s, "_inf", None)
    if inf is not None:
        t._inf = inf
    wit = getattr(s, "_wit", None)
    if wit is not None:
        t._wit = wit  # (CORR-47D-1)
    mark = getattr(s, "_null", False)
    if mark == "field" or (mark and inf is None):
        t._null = mark  # (a field's mark even once integers are in it)
    return t


def _inferred(s, items):
    """s's inferred universe: kept on s from when it was made (Magma fixes
    it then, widening only), or found once from its elements and kept
    (HARD-927-1: a selection doesn't scan s each time)."""
    u = getattr(s, "_inf", None)
    if u is None:
        u = _infer_from(items)
        if u is None:
            return None
        s._inf = u
    return None if u is _NOINF else u


def _collection_universe(s):
    """The universe a selection from s keeps: s's declared one, or the one
    Magma infers for s, the integers, or the rationals with a rational among
    them (CORR-451-1, CORR-927-1; Universe of {@ 2, 5/2 @}[[1]] is the
    Rational Field, of {@ 2, 5 @}[[]] the Integer Ring)."""
    u = _fixed_universe(s)
    if u is not None:
        return u
    return _inferred(s, s.items if isinstance(s, MSet) else s)


def _index(s, i, pos=None):
    """s[i], with Magma's rules and words for each kind of s (checked
    against Magma): an integer index; a sequence of them (a range too)
    for a sequence, a string or an indexed set; never a tuple (s[i, j] is
    _index_multi's)."""
    bad = lambda: MagmaError("Bad argument types", "'[]'", True, pos)
    if isinstance(i, (MSeq, MRange)) and isinstance(s, (_smat.Matrix, _MFFMat, _MVector, _MFFVec)):
        # (a sequence of rows; a vector is a matrix of one row here: v[[1, 1]] is [v, v])
        row = (lambda j: s) if isinstance(s, (_MVector, _MFFVec)) else (lambda j: _index(s, j, pos))
        n = 1 if isinstance(s, (_MVector, _MFFVec)) else s.nrows()
        out = lambda k, j: MagmaError("Index %d (%d) should be in the range [1 .. %d]" % (k, j, n), "'[]'", True, pos)
        _admit_selection(i, n, pos, out)
        _integers_only(i, "Indexing sequence must consist of integers", pos)
        rows, made = [], {}
        for k, j in enumerate(i):
            if not 1 <= j <= n:
                raise out(k + 1, j)
            if j not in made:
                made[j] = row(j)  # (each row once, however often it is asked for: a vector never changes in place)
            rows.append(made[j])
        return MSeq(rows)
    if isinstance(s, (_MVector, _MFFVec)):
        _read_index(len(s) if isinstance(s, _MVector) else len(s.v), i, pos, False)
        return s._magma_index(i)
    if isinstance(s, MList) and isinstance(i, (MSeq, MRange)):
        # (a list again)
        out = lambda k=0, j=0: MagmaError("Indices are not in the range [1 .. %d]" % len(s), "'[]'", True, pos)
        _admit_selection(i, len(s), pos, out)
        _integers_only(i, "Indexing sequence must consist of integers", pos)
        if any(not 1 <= j <= len(s) for j in i):
            raise out()
        return MList([_own(s[j - 1]) for j in i])
    if isinstance(s, (MSeq, MRange, MTuple, list)):
        if isinstance(i, (MSeq, MRange)):
            # S[[i, j, ...]], S[a..b]: a sequence (not of a tuple); an
            # index outside S, or an undefined element, is said without it,
            # but S[a..b] (step 1) keeps undefined elements, except at the
            # end (a sequence ends at its last one)
            if isinstance(s, MTuple):
                raise bad()
            n = s.size() if isinstance(s, MRange) else len(s)
            universe = _collection_universe(s) if isinstance(s, (MSeq, MRange)) else None
            if n == 0:
                if (i.size() if isinstance(i, MRange) else len(i)) == 0:
                    return _carry(_keep_wit(MSeq([], universe), s), s)
                if getattr(s, "universe", None) is None and isinstance(s, MSeq):
                    # (only an untyped empty sequence: for an empty range or
                    # an empty sequence with a universe, the selection is
                    # outside it, CORR-451-2)
                    raise MagmaError("Illegal null sequence", "'[]'", True, pos)
            _admit_selection(i, n, pos, lambda k, j: MagmaError("Sequence element not defined", "'[]'", True, pos))
            _integers_only(i, "Index sequence must be over integers", pos)
            holes = isinstance(i, MRange) and i.c == 1
            out = []
            for j in i:
                if not 1 <= j <= n or (s[j - 1] is _UNDEF and not holes):
                    raise MagmaError("Sequence element not defined", "'[]'", True, pos)
                out.append(s[j - 1])
            while out and out[-1] is _UNDEF:
                out.pop()
            return _carry(_keep_wit(MSeq(out, universe), s), s)
        # (any index of an untyped empty sequence is "not defined"; a typed
        # one's is out of its range)
        # (an empty factorization's index is out of its range, as Magma's:
        # Factorization(1)[1])
        _read_index(s.size() if isinstance(s, MRange) else len(s), i, pos,
                    isinstance(s, (MSeq, list)) and getattr(s, "universe", None) is None and not isinstance(s, _MIntFact))
        v = s[i - 1]
        if v is _UNDEF:
            raise MagmaError("Sequence element %d not defined" % i, "'[]'", True, pos)
        return v
    if isinstance(s, str) and not isinstance(s, _Cat):
        if isinstance(i, (MSeq, MRange)):
            # (an index outside the string is named by its place in the list)
            _admit_selection(i, len(s), pos, lambda k, j: MagmaError("Index %d (%d) should be in the range [1 .. %d]" % (k, j, len(s)), "'[]'", True, pos))
            _integers_only(i, "Indexing sequence must consist of integers", pos)
            out = []
            for k, j in enumerate(i):
                if not 1 <= j <= len(s):
                    raise MagmaError("Index %d (%d) should be in the range [1 .. %d]" % (k + 1, j, len(s)), "'[]'", True, pos)
                out.append(s[j - 1])
            return "".join(out)
        _read_index(len(s), i, pos, False)
        return s[i - 1]
    if isinstance(s, MSet) and s.kind == "indexed":
        if isinstance(i, (MSeq, MRange)):
            if not s.items and s.universe is None and (i.size() if isinstance(i, MRange) else len(i)):
                raise MagmaError("Illegal null indexed set", "'[]'", True, pos)
            _admit_selection(i, len(s.items), pos, lambda k, j: MagmaError("Sequence element not defined", "'[]'", True, pos))
            _integers_only(i, "Index sequence must be over integers", pos)
            out = []
            for j in i:
                if not 1 <= j <= len(s.items):
                    raise MagmaError("Sequence element not defined", "'[]'", True, pos)
                out.append(s.items[j - 1])
            return MSet(out, "indexed", _collection_universe(s))
        if not _int_index(i):
            raise bad()
        if not s.items and s.universe is None:
            raise MagmaError("Illegal null indexed set", "'[]'", True, pos)
        _read_index(len(s.items), i, pos, False)
        return s.items[i - 1]
    if isinstance(s, _smat.Matrix):
        # A[i]: the i-th row, for every matrix (one that arithmetic made
        # too, which isn't the _MMatrix wrapper); A[<i, j>] is Magma's Bad
        # argument types
        if not _int_index(i):
            raise bad()
        return _MMatrix._magma_index(s if isinstance(s, _MMatrix) else _mmat(s), i)
    if isinstance(s, _AssocBase):
        return s._magma_index(i, pos)
    if hasattr(s, "_magma_index"):
        try:
            return s._magma_index(i)
        except MagmaError as e:
            if e.pos is None and _is_point(s):
                e.pos = pos
            raise
    if isinstance(s, _ECPointQ):
        if not _int_index(i):
            raise bad()
        if not 1 <= i <= 3:
            raise MagmaError("Index 1 (%d) should be in the range [1 .. 3]" % i, "'[]'", True, pos)
        return _qelt(s[i - 1])  # (a rational number, 1 too, as Eltseq(P)'s)
    if isinstance(s, _sp.Polynomial):
        raise bad()  # (f[1] is no coefficient, Coefficient(f, 1), and no value, Evaluate(f, 1), in Magma 2.18-5)
    if isinstance(s, _ValueNotModelled):
        s._refuse()
    if isinstance(s, (_NFElt, _MOrderElt, _MOrderFraction)):
        # (its i-th coefficient, a rational number, of an order's element too)
        s = [_qelt(_Fraction(c)) for c in Eltseq(s)]
        _read_index(len(s), i, pos, False)
        return s[i - 1]
    if isinstance(s, _MPairUniverse):
        _read_index(len(s.rings), i, pos, False)
        return s.rings[i - 1]
    if _type_of(s) in ("RngUPol", "RngUPolRes"):
        # (R[1] is R, a ring in one variable, its ideal or quotient, and R[0] what it is over)
        if not _int_index(i):
            raise bad()
        if not 0 <= i <= 1:
            raise MagmaError("Index 1 (%d) should be in the range [0 .. 1]" % i, "'[]'", True, pos)
        return s if i else BaseRing(s.ring() if isinstance(s, _sfrac.PrincipalIdeal) else s)
    # (nothing else has an index in Magma: a number, a set, a map, another structure)
    raise bad()


def _matrix_entry(M, idx, pos):
    """A[i, j]: the entry in row i, column j, with Magma's errors (checked
    against Magma: "Index 2 (3) should be in the range [1 .. 2]")."""
    if len(idx) != 2 or not all(_int_index(k) for k in idx):
        raise MagmaError("Bad argument types", "'[]'", True, pos)
    for k, (v, n) in enumerate(zip(idx, (M.nrows(), M.ncols())), 1):
        if not 1 <= v <= n:
            raise MagmaError("Index %d (%d) should be in the range [1 .. %d]" % (k, v, n), "'[]'", True, pos)
    return M._rows[idx[0] - 1][idx[1] - 1]


def _index_multi(s, idx, pos=None):
    """S[i, j, ...] as written: for a sequence, string, tuple or indexed set
    S[i][j]..., whatever S[i] is.  Anything else (a matrix) takes the
    indices together."""
    if isinstance(s, _smat.Matrix):
        # (A[i, j]: an entry, in A's ring: a rational one integral too)
        return _in_ring(s.base_ring(), _matrix_entry(s, idx, pos))
    if isinstance(s, _MFFMat):
        return _matrix_entry(s.M, idx, pos)
    if not isinstance(s, (MSeq, MRange, MTuple, list, str, MSet, _AssocBase)):
        return _index(s, MTuple(idx), pos)
    for j in idx:
        s = _index(s, j, pos)
    return s


_UNDEF = object()
_DELETE = object()  # assigned along a path by `delete r`a`


def _assign_path(obj, path, val):
    """x[i][j] := v (sequences: also one past the end, filling undefined)."""
    if not path:
        return val if val is _DELETE else _own(val)
    kind, i = path[0][:2]
    pos = path[0][2] if len(path[0]) > 2 else None
    if kind == "midx" and not isinstance(obj, (_smat.Matrix, _MFFMat)):
        # S[i, j] := v is S[i][j] := v (a matrix takes the indices together)
        return _assign_path(obj, [("idx", j, pos) for j in i] + list(path[1:]), val)
    obj = _cow(obj)
    if type(obj) is MSeq:
        obj._kinds = None
    if kind == "attr":
        if isinstance(obj, MRec) or _is_err(obj):
            if len(path) == 1:
                obj._set(i, val if val is _DELETE else _own(val), pos)  # (the field's own copy, as an element's)
            else:
                obj._set(i, _assign_path(obj._get(i, pos), path[1:], val), pos)
            return obj
        raise _no_attributes(i, pos)
    if isinstance(obj, _AssocBase):
        return obj._assign(i, path, val, pos)
    if isinstance(obj, MList):
        # (L[i] := v for i in 1 .. #L + 1, as Magma's; else its words)
        if isinstance(i, bool) or not isinstance(i, int):
            raise MagmaError("Bad list index type", ":=", False, pos)
        if not 1 <= i <= len(obj) + 1:
            raise MagmaError("List index out of range", ":=", False, pos)
        if len(path) == 1:
            new = val if val is _DELETE else _own(val)
        else:
            if i == len(obj) + 1:
                raise MagmaError("Illegal indexing of non-existent component", ":=", False, pos)
            try:
                new = _assign_path(obj[i - 1], path[1:], val)
            except MagmaError as e:
                if e.where == ":=" and pos is not None:
                    e.pos = pos  # (said at the first "[", as Magma says it)
                raise
        if new is _DELETE:
            raise MagmaError("deleting a list's element is not supported yet", ":=", True, pos)
        if i == len(obj) + 1:
            obj.append(new)
        else:
            obj[i - 1] = new
        return obj
    if isinstance(obj, MRange):
        obj = _as_seq(obj)
    if obj is None:
        obj = MSeq()
    if isinstance(obj, MSeq):
        if not _int_index(i) or not 1 <= i < 1 << 63:
            # (Magma's words: of the last index, and of one before it)
            last, num = len(path) == 1, _int_index(i)
            raise MagmaError("Sequence mutation failed" if not (num if last else len(obj) or obj.universe is not None) else
                             "Bad sequence index" if last else "Bad indexed assign" if num else "Bad sequence index type", ":=", False, pos)
        # (everything is checked, and the deeper parts assigned, before obj
        # grows or changes: a refused write leaves the whole path as it
        # was, CORR-BCFD-1)
        if type(val) is _Kept and len(path) == 1 and obj.universe is not None:
            val = val.apart()  # (it must be in the universe that obj was given, [{[1], [1,2]} | [1]])
        if type(val) is _Kept and len(path) == 1:
            # (the element itself, grown in place, its universe as it was: _append_part, _cat_part)
            was = _row_depth(val.v)
            new = val.grown()
        elif len(path) == 1:
            if i > len(obj):
                if isinstance(obj.universe, _MMRing):
                    obj.universe.admit_length(i)
                elif isinstance(val, _MMPoly):
                    val.R.admit_length(i)
            if val is not _DELETE and isinstance(obj.universe, (_MVectorSpace, _MSubspace)):
                _vspace_admit(obj.universe, max(len(obj), i), ":=")  # (its length after the write)
            new = val if val is _DELETE else _own(_admit_element(obj, val, pos))
            was = _rows_level(obj)
        else:
            child = obj[i - 1] if i <= len(obj) else _UNDEF
            was = _row_depth(child)
            if child is _UNDEF and path[1][0] != "attr":
                # (an index into an element that isn't there: Magma's words)
                empty = not len(obj) and obj.universe is None
                raise MagmaError("Sequence mutation failed" if empty else "Bad indexed assign", ":=", False, pos)
            try:
                new = _assign_path(None if child is _UNDEF else child, path[1:], val)
            except MagmaError as e:
                if e.where == ":=" and pos is not None:
                    e.pos = pos  # (said at the first "[", as Magma says it)
                raise
            if isinstance(child, (_MVector, _MFFVec)):
                new = _admit_element(obj, new, pos)  # (still in the sequence's universe, perhaps a subspace)
        while len(obj) < i:
            obj.append(_UNDEF)
        obj[i - 1] = new
        _settle(obj)
        _row_written(obj, i - 1, was)
        return obj
    if isinstance(obj, MTuple):
        l = list(obj)
        if not _int_index(i):
            raise MagmaError("Bad tuple index type", ":=", False, pos)
        if not 1 <= i <= len(l):
            raise MagmaError("Tuple index out of range", ":=", False, pos)
        if len(path) == 1 and val is not _DELETE and type(val) is not _Kept and not type(l[i - 1]) is type(val) is int:
            val = _more().tuple_component(l[i - 1], val, pos)
        new = _assign_path(l[i - 1], path[1:], val)
        if len(path) > 1 and isinstance(new, (_MVector, _MFFVec)):
            new = _more().tuple_component(l[i - 1], new, pos)
        l[i - 1] = new
        return MTuple(l)
    if isinstance(obj, _smat.Matrix):
        return _matrix_assign(obj, path, val, pos)
    if isinstance(obj, _MFFMat):
        return _ffmat_assign(obj, path, val, pos)
    if isinstance(obj, (_MVector, _MFFVec)):
        return _vector_assign(obj, path, val, pos)
    if isinstance(obj, _ValueNotModelled):
        obj._refuse()
    if isinstance(obj, MRec):
        # (r["a"] := v is r`a := v, with words of its own)
        if not isinstance(i, str):
            raise MagmaError("Bad record field type", ":=", False, pos)
        if i not in obj.fmt.names:
            raise MagmaError("Field '%s' is not in the record" % i, ":=", False, pos)
        if len(path) > 1:
            if i not in obj.vals:
                raise MagmaError("Field '%s' not defined" % i, ":=", False, pos)
            try:
                val = _assign_path(obj.vals[i], path[1:], val)
            except MagmaError as e:
                if e.where == ":=" and pos is not None:
                    e.pos = pos  # (said at the first "[", as Magma says it)
                raise
        elif val is not _DELETE:
            val = _own(val)
        obj._set(i, val, pos)
        return obj
    if isinstance(i, str):
        raise _no_attributes(i, pos)
    raise MagmaError("Bad attribute type", ":=", False, pos)


def _vector_assign(v, path, val, pos):
    """v[i] := x: a new vector of the full space, with x coerced into v's
    ring, as Magma's."""
    i = path[0][1]
    if len(path) != 1:
        raise MagmaError("Illegal number of indices", ":=", False, pos)
    if not _int_index(i):
        raise MagmaError("Bad vector index type", ":=", False, pos)
    if val is _DELETE:
        raise MagmaError("deleting a vector's entry is not supported", ":=", True, pos)
    entries = list(v.v if isinstance(v, _MFFVec) else v)
    if not 1 <= i <= len(entries):
        raise MagmaError("Vector index is not in the range [1 .. %d]" % len(entries), ":=", False, pos)
    if isinstance(v, _MFFVec):
        x = _ff_into(v.F, val.v if isinstance(val, _MResElt) and val.R.m % v.F.p == 0 else val, None, ":=")
    elif v._base is not _sa.ZZ and v._base is not _sa.QQ:
        raise MagmaError("assigning an entry of a vector over this ring is not supported yet", ":=", True, pos)
    else:
        x = val.v if isinstance(val, _MResElt) and v._base is _sa.ZZ else _coerce_struct(val, _QQ if v._base is _sa.QQ else _ZZ)
        x = None if x is _NOCOERCE else x
    if x is None or isinstance(val, (bool, str)):
        raise MagmaError("RHS cannot be coerced into the coefficient ring", ":=", False, pos)
    entries[i - 1] = x
    return _MFFVec(v.F, entries) if isinstance(v, _MFFVec) else _MVector(entries, v._base)


def _matrix_assign(M, path, val, pos):
    """A[i, j] := v and A[i][j] := v: a new matrix (value semantics) with v
    coerced into A's ring, as Magma's ("RHS cannot be coerced into the
    coefficient ring" otherwise).  Checked before anything changes, in
    Magma's words (checked against Magma): A[<1, 2>] := v is "Bad matrix
    row index type", A[3, 1] := v "Matrix row index is not in the range
    [1 .. 2]", A[1, 2, 3] := v "Illegal number of indices"."""
    kind, i = path[0][:2]
    if kind == "midx" and len(path) == 1:
        idx = list(i)
        if len(idx) != 2:
            raise MagmaError("Illegal number of indices", ":=", False, pos)
    elif kind == "idx" and len(path) == 2 and path[1][0] == "idx":
        idx = [i, path[1][1]]
    elif kind == "idx" and len(path) == 1 and _int_index(i):
        raise MagmaError("assigning a row of a matrix is not supported yet", ":=", False, pos)
    elif kind == "idx" and not _int_index(i):
        raise MagmaError("Bad matrix row index type", ":=", False, pos)
    else:
        raise MagmaError("assigning a row or a block of a matrix is not supported yet", ":=", False, pos)
    for v, n, what in zip(idx, (M.nrows(), M.ncols()), ("row", "column")):
        if not _int_index(v):
            raise MagmaError("Bad matrix %s index type" % what, ":=", False, pos)
        if not 1 <= v <= n:
            raise MagmaError("Matrix %s index is not in the range [1 .. %d]" % (what, n), ":=", False, pos)
    if _smat._is_sr(M._base) or isinstance(M._base, _NFField):
        val = _matalg().entry_into(M, val, pos)
    elif isinstance(val, bool) or not isinstance(val, (int, _Fraction)) or \
            (M._base is _sa.ZZ and _Fraction(val).denominator != 1):
        raise MagmaError("RHS cannot be coerced into the coefficient ring", ":=", False, pos)
    rows = [list(r) for r in M._rows]
    rows[idx[0] - 1][idx[1] - 1] = val if _smat._is_sr(M._base) or isinstance(M._base, _NFField) else M._base(val)
    return _MMatrix(M._base, rows)


def _getattr(x, name, pos=None):
    """x`name (and x``s, with s a string)."""
    if isinstance(x, MRec) or _is_err(x):
        return x._get(name, pos)
    if not isinstance(name, str):
        raise MagmaError("Bad argument types", "`", True, pos)
    # (never Python's attributes: x`__class__, 5`real)
    raise _no_attributes(name, pos)


def _no_attributes(name, pos=None):
    return MagmaError("the attribute %s of this object (not a record) is not supported yet" % name, "`", True, pos)


def _assigned(x, name):
    """assigned x`name."""
    if isinstance(x, MRec):
        x._field(name, None)
        return name in x.vals
    if _is_err(x):
        return x._assigned(name)
    raise _no_attributes(name)


def _spelled(py):
    """A variable's Magma name from its Python one (src/magma.ts pyName): a Python name ending in "_" is the
    Magma name with one "_" more (abs_ is abs, list__ is list_, _mx_ is _mx); a function's for loop variable
    is _ml<its name>_<number>, which no Magma name becomes."""
    m = _re.match(r"_ml(.+)_[0-9]+$", py)
    if m:
        py = m.group(1)
    return py[:-1] if py.endswith("_") else py


def _assigned_name(read, name=None, session=None):
    """assigned x, for a variable x (unassigned too when a witness search
    found none: _NOVAL).  At the top level `name` is x's Python name: one
    that still holds the library's own binding (an intrinsic or a type
    name, GrpPC, Sqrt) is not assigned, as in Magma, until the session
    assigns it (session: the names it assigned, _session; Sqrt := Sqrt
    too)."""
    try:
        v = read()
    except NameError:
        return False
    if v is _NOVAL:
        return False
    if name is None or (session is not None and name in session):
        return True
    # (only an intrinsic, a category, a type or another of the library's functions or classes counts as its own binding: a
    # session value that happens to be the same object as a library constant (a small int, an interned string:
    # WIDTH := 80) is the session's)
    lib = globals().get(name, _NOVAL)
    if v is not lib:
        return True
    return not (callable(lib) or isinstance(lib, _Cat) or _is_intrinsic_name(_spelled(name)) or _is_type_name(_spelled(name)))


def _session(g):
    """The names (Python's) the session's top-level code assigned, with their values (src/magma.ts wrote), kept in
    its globals g from one input to the next; each input's `from _magma import *` binds the library's names again
    first, so one the session assigned (GrpPC := 9) is given its value back here."""
    _INPUT[0] += 1
    _GIVEN[0] += 1
    _PARTED[0] = 0
    s = g.get("_magma_session")
    if not isinstance(s, dict):
        s = g["_magma_session"] = {}
    # Each input selects its namespace's defaults, including after a switch
    # between two sessions using the same interpreter.
    global _real_default, _complex_fields, _laurent_fields
    _laurent_fields = g.setdefault("_magma_laurent_fields", {})
    _complex_fields = g.setdefault("_magma_complex_fields", {})
    _real_default = g.setdefault("_magma_real_default", [30])
    lib = _LIB_NAMES()
    for k, v in s.items():
        if k in lib:
            g[k] = v
    return s


def _forget(g, name):
    """The top-level variable `name` (Python's) deleted or left unassigned: no longer the session's; a name the
    library binds too is the library's again (delete Sqrt; Sqrt(16))."""
    s = g.get("_magma_session")
    if isinstance(s, dict):
        s.pop(name, None)
    _LOST.add(name)
    if name in _LIB_NAMES():
        g[name] = globals()[name]


_LOOPS = []  # the top-level for loops that run, the outermost first


def _loop_save(g, name):
    """Before a top-level for loop: what its variable's name holds (its value or none, and whether it is the
    session's), given back by _loop_restore after the loop."""
    s = g.get("_magma_session")
    saved = (g.get(name, _NOVAL), isinstance(s, dict) and name in s)
    _LOOPS.append((g, name, saved))
    return saved


def _loop_restore(g, name, saved):
    """After a top-level for loop, run or not: its variable's name as before it (Magma 2.18-5: the loop's variable
    is the loop's own; Sqrt := 9; for Sqrt in [1, 2] do ... end for; leaves Sqrt 9, and a name unassigned before is
    unassigned after, the library's again if the library binds it)."""
    while _LOOPS and _LOOPS.pop()[2] is not saved:
        pass  # (loops inside this one that a jump left)
    v, own = saved
    s = g.get("_magma_session")
    if v is _NOVAL:
        g.pop(name, None)
        lost = name in _LOST
        _forget(g, name)
        if not lost:
            _LOST.discard(name)  # (undeclared again: the loop's variable was never the statement's)
        return
    g[name] = v
    if isinstance(s, dict):
        if own:
            s[name] = v
        else:
            s.pop(name, None)


def _loops_unwind():
    """After a top-level statement: the variables of the loops that an error left get their values back too, as Magma's."""
    while _LOOPS:
        _loop_restore(*_LOOPS[-1])


_LIB = []


def _LIB_NAMES():
    """The names `from _magma import *` binds."""
    if not _LIB:
        _LIB.append(frozenset(globals().get("__all__") or (k for k in globals() if not k.startswith("_"))))
    return _LIB[0]


def _unset(g, names):
    """After a top-level statement with exists(t){ } or forall(t){ }: a
    witness it left unassigned is unbound, so that a later cell, compiled
    without the witness's read checks, finds it unassigned too, as Magma
    does (CORR-39D-1)."""
    for n in names:
        if g.get(n) is _NOVAL:
            del g[n]
            _forget(g, n)
        elif n in g:
            # (a witness found: assigned by the statement, the session's, as an assignment's)
            s = g.get("_magma_session")
            if isinstance(s, dict):
                s[n] = g[n]


def _wread(v, name, pos, local):
    """A read of a name exists(t){ } or forall(t){ } may have unassigned
    (_NOVAL): Magma's error for an unassigned name, a local's in a function."""
    if v is _NOVAL:
        if local:
            raise UnboundLocalError("cannot access local variable '%s' where it is not associated with a value" % name)
        _LOST.add(name)  # (a quantifier of this statement took its value)
        e = NameError("name '%s' is not defined" % name)
        e._mpos = pos
        raise e
    return v


# ------------------------------------------------------------------ records

def _magma_str(x):
    """A structure or category as Magma prints it where it must be read
    back (the fields of a record format): IntegerRing(), RationalField()."""
    if x is _ZZ:
        return "IntegerRing()"
    if x is _QQ:
        return "RationalField()"
    return _inline(x)


class MRecFormat:
    """recformat< n : Integers(), misc, seq : SeqEnum >: field names, each
    with an optional structure (values are coerced into it) or category
    (values must have it).  Behaviour from Magma's documentation (Records)
    and checked against Magma."""

    def __init__(self, fields):
        self.fields = [(n, c) for n, c in fields]
        self.names = [n for n, _ in fields]

    def __repr__(self):
        return "recformat<%s>" % ", ".join(n if c is None else "%s: %s" % (n, _magma_str(c)) for n, c in self.fields)

    def _constraint(self, name):
        for n, c in self.fields:
            if n == name:
                return c
        raise KeyError(name)


def _recformat(fields, pos=None):
    """recformat< ... >: each restriction must be a structure or a category
    (Magma's "Expression for field a is not a category or structure")."""
    for name, c in fields:
        if c is None or isinstance(c, _Cat) or c is _ZZ or c is _QQ:
            continue
        if isinstance(c, (MSeq, MSet, MRange)) or hasattr(c, "_magma_coerce") or hasattr(c, "_magma_contains"):
            # a structure, but its use (and printing) as a restriction isn't done
            raise MagmaError("this structure as the restriction of field %s is not supported yet" % name,
                             "recformat< ... >", True, pos)
        raise MagmaError("Expression for field %s is not a category or structure" % name, "elt< ... >", True, pos)
    return MRecFormat(fields)


def _global_name(obj):
    """The first (oldest) global variable that holds obj now, or None.
    Magma names structures this way where it prints them inside others
    (checked against Magma: after `B := X; A := X; delete X;` a record of
    format X prints rec<B | ...>)."""
    # (while a value is printed no name changes: each structure's is looked for once, not for each element)
    if _print_depth[0]:
        known = _print_names.get(id(obj))
        if known is None:
            known = _print_names[id(obj)] = obj, _find_global_name(obj)
        return known[1]
    return _find_global_name(obj)


def _find_global_name(obj):
    # (inside a function Magma doesn't see the globals: none names it there, $.1 or the format's own name)
    if _in_magma_function():
        return None
    main = _sys.modules.get("__main__")
    # (one full space of each degree over a finite field, as Magma's: any variable that holds it names it)
    same = (lambda v: isinstance(v, _MFFVecSpace) and v.F is obj.F and v.n == obj.n) if isinstance(obj, _MFFVecSpace) else (lambda v: v is obj)
    # (a copy: each step of a loop over a module's own names counts them all again)
    for k, v in (dict(vars(main)).items() if main is not None else ()):
        # (a Magma name may begin with _, as _local or __ring; the translator's own names are _m..., unless a
        # user's escaped one (_mx is _mx_, __ring is __ring_), and Python's __x__; _ alone discards, _<x> := ...)
        if k != "_" and same(v) and k not in _PY_MODULE_DUNDERS and not (k.startswith("_m") and not k.endswith("_")):
            return _spelled(k)
    return None


# (a module's own names, never a Magma variable's: a user's __ring_ is stored __ring__, pyName)
_PY_MODULE_DUNDERS = frozenset(("__name__", "__doc__", "__package__", "__loader__", "__spec__", "__builtins__",
                                "__file__", "__cached__", "__annotations__", "__dict__"))

_NOT_FUNCTIONS = frozenset(("<module>", "<lambda>", "<genexpr>", "<listcomp>", "<setcomp>", "<dictcomp>"))


def _in_magma_function():
    """Whether a function of the Magma program (its def, not a lambda or a
    comprehension the translator made) is running: a frame of its script
    on the stack.  False where the frames can't be read."""
    try:
        f = _sys._getframe(1)
        name = _src[0]
        while f is not None:
            c = f.f_code
            if c.co_filename == name and c.co_name not in _NOT_FUNCTIONS:
                return True
            f = f.f_back
    except Exception:
        return False
    return False


def _format_name(fmt):
    """How a record prints its format."""
    return _global_name(fmt) or repr(fmt)


# Python keywords: a Magma name that is one gets a trailing _ (src/magma.ts pyName)
_PYKW = set(("False None True and as assert async await break class continue def del elif else except finally for from global "
             "if import in is lambda nonlocal not or pass raise return try while with yield print exec match case type").split())
# Python's builtins (CPython 3.14's), which src/magma.ts's pyName also
# renames (PY_BUILTINS): a Magma name is never Python's ord, len or list
_PYBUILTINS = set((
    "ArithmeticError AssertionError AttributeError BaseException BaseExceptionGroup "
    "BlockingIOError BrokenPipeError BufferError BytesWarning ChildProcessError "
    "ConnectionAbortedError ConnectionError ConnectionRefusedError ConnectionResetError "
    "DeprecationWarning EOFError Ellipsis EncodingWarning EnvironmentError Exception "
    "ExceptionGroup False FileExistsError FileNotFoundError FloatingPointError FutureWarning "
    "GeneratorExit IOError ImportError ImportWarning IndentationError IndexError "
    "InterruptedError IsADirectoryError KeyError KeyboardInterrupt LookupError MemoryError "
    "ModuleNotFoundError NameError None NotADirectoryError NotImplemented NotImplementedError "
    "OSError OverflowError PendingDeprecationWarning PermissionError ProcessLookupError "
    "PythonFinalizationError RecursionError ReferenceError ResourceWarning RuntimeError "
    "RuntimeWarning StopAsyncIteration StopIteration SyntaxError SyntaxWarning SystemError "
    "SystemExit TabError TimeoutError True TypeError UnboundLocalError UnicodeDecodeError "
    "UnicodeEncodeError UnicodeError UnicodeTranslateError UnicodeWarning UserWarning "
    "ValueError Warning ZeroDivisionError abs aiter all anext any ascii bin bool breakpoint "
    "bytearray bytes callable chr classmethod compile complex copyright credits delattr dict "
    "dir divmod enumerate eval exec exit filter float format frozenset getattr globals hasattr "
    "hash help hex id input int isinstance issubclass iter len license list locals map max "
    "memoryview min next object oct open ord pow print property quit range repr reversed round "
    "set setattr slice sorted staticmethod str sum super tuple type vars zip "
).split())
_PYKW |= _PYBUILTINS


# (records being printed: a maximal order in one keeps the one-line form, _MOrder._str)
_IN_REC = [0]


class MRec:
    """A record: values for some of its format's fields."""

    def __init__(self, fmt, vals=None):
        self.fmt = fmt
        self.vals = dict(vals or {})

    def _field(self, name, pos):
        if not isinstance(name, str):
            raise MagmaError("Bad argument types", "`", True, pos)
        if name not in self.fmt.names:
            raise MagmaError("Field '%s' does not exist in this record" % name, "`", True, pos)
        return name

    def _get(self, name, pos=None):
        self._field(name, pos)
        if name not in self.vals:
            raise MagmaError("Field '%s' is not assigned" % name, "`", True, pos)
        return self.vals[name]

    def _check(self, name, v):
        """v as stored in field `name`, or None if it doesn't fit."""
        c = self.fmt._constraint(name)
        if c is None:
            return v
        if isinstance(c, _Cat):
            return v if _type_of(v) == c else None
        try:
            return _coerce(c, v)
        except Exception:
            return None

    def _set(self, name, v, pos=None):
        self._field(name, pos)
        if v is _DELETE:
            self.vals.pop(name, None)
            return
        w = self._check(name, v)
        if w is None:
            raise MagmaError("RHS value invalid for field '%s'" % name, ":=", False, pos)
        self.vals[name] = w

    def _copy(self, depth=0):
        # (its fields one level deeper, for _own's depth bound: HARD-319-1)
        return MRec(self.fmt, {k: _own(v, None, depth + 1) for k, v in self.vals.items()})

    def _str(self, indent, tail=""):
        """Printed over lines at `indent`, its closing ">" added after its
        last field is laid out (_close), then `tail` (a sequence's comma).
        A maximal order in it prints on one line (_IN_REC), as a tuple's does:
        Magma's layout of these is an open issue."""
        _IN_REC[0] += 1
        try:
            return self._str1(indent, tail)
        finally:
            _IN_REC[0] -= 1

    def _str1(self, indent, tail):
        followed, _FOLLOWED[0] = _FOLLOWED[0], False
        head = "rec<%s | " % _format_name(self.fmt)
        names = [n for n in self.fmt.names if n in self.vals]
        if not names:
            return head + ">" + tail
        # (no indentation in a string Sprint or printf makes)
        step = 0 if _SPRINT[0] is not None else 4
        pad = " " * (indent + step)
        lines = []
        for n in names:
            start = "%s := " % n
            v = self.vals[n]
            # a record, a list of structures or a tuple of one nests 4
            # deeper; a value that wraps (a long sequence or string)
            # continues 8 deeper
            # (a matrix, or a tuple holding one, at the field itself)
            block = _in_block(v)
            deep = block or isinstance(v, MRec) or (isinstance(v, (MSeq, MSet, MTuple)) and _multiline(v))
            if isinstance(v, MTuple) and deep and not block:
                # (its structure 4 deeper, its continuation 8, CORR-4F1-2)
                lines.append(pad + start + _nested(v, _tuple_str, v, indent + step, indent + step + len(start), "", indent + 2 * step))
            else:
                lines.append(pad + start + _str(v, indent + (step if deep else 2 * step), indent + step + len(start)))
        # (a last field that is a sequence or a set printed on one line, with
        # nothing after the record: its bracket in column 79 takes the > in
        # column 80, as Magma's; a string ending in "]", or a record
        # followed by a comma or in a tuple, doesn't: checked against Magma)
        last = self.vals[names[-1]]
        bracket = not tail and not followed and isinstance(last, (MSeq, MSet)) and not _multiline(last)
        return _close(head + "\n" + ",\n".join(lines), ">", indent + step, bracket) + tail


def _rec(fmt, assigns, pos=None):
    """rec< F | name := value, ... >."""
    try:
        return _make_rec(fmt, assigns)
    except MagmaError as e:
        e.pos = e.pos or pos
        raise


def _make_rec(fmt, assigns):
    if not isinstance(fmt, MRecFormat):
        raise MagmaError("Bad argument types", "rec< ... >")
    r = MRec(fmt)
    seen = set()
    for name, v in assigns:
        # in order, as Magma checks them: unknown, given twice, then the value
        if name not in fmt.names:
            raise MagmaError("Field '%s' is not in the format" % name, "rec< ... >")
        if name in seen:
            raise MagmaError("Field '%s' given more than once" % name, "rec< ... >")
        seen.add(name)
        w = r._check(name, v)
        if w is None:
            c = fmt._constraint(name)
            raise MagmaError("Value for field '%s' should have category %s" % (name, c) if isinstance(c, _Cat)
                             else "Value for field '%s' not in structure given by format" % name, "rec< ... >")
        r.vals[name] = _own(w)
    return r


def Names(x):
    """The field names of a record format or of a record."""
    _not_made("Names", x, yet=(_MPolyQuotient, _AbGroup, _sfrac.PrincipalIdeal))
    if isinstance(x, MRec):
        x = x.fmt
    if isinstance(x, MRecFormat):
        return MSeq(list(x.names))
    raise MagmaError("Bad argument types", "'Names'")


def Format(r):
    """The format of a record."""
    if isinstance(r, MRec):
        return r.fmt
    raise MagmaError("Bad argument types", "'Format'")


# ------------------------------------------------------------------ maps
# Map vocabulary (stored attributes retain their existing names):
# dom/cod: domain/codomain; rule/inv: forward/inverse callables.
# graph: ordered (source, target) pairs, with at most one target per source.
# parts=(first, second): composition applies first, then second.
# inverse_of: a view delegating to the original map's preimage operation.
# universe: the structure holding a set's elements, including an empty set.
# partial: a graph need not cover its domain; application still needs a pair.

def _struct_name(S):
    """A map's domain or codomain as Magma prints it in the map: "RngInt: x"
    when a global variable x holds it, else the structure itself (a
    permutation group: its degree, and its order once Magma knows it)."""
    global_name = _global_name(S)
    if global_name is None and _is_perm_group(S):
        return _groups().map_name(S)
    if global_name is None and isinstance(S, (_MFinField, _MResRing)):
        return _gf_name(S) if isinstance(S, _MFinField) else "IntegerRing(%d)" % S.m
    return "%s: %s" % (_type_of(S), global_name) if global_name is not None else _inline(S)


def _image_universe(cod, empty):
    """Choose the universe for f(S), or None if it cannot be represented.

    A supported structural codomain is itself the universe, even for an
    empty image. A set codomain supplies its declared universe for a
    nonempty image; without one, only integer/rational inference is used.
    An empty image into a set would have that set itself as its universe
    in Magma. Sagebrush cannot represent this and refuses it. This does
    not prevent empty images into structural codomains.
    """
    supported = lambda universe: (_is_struct(universe) or isinstance(universe, (_MFinField, _MResRing, _MFFPolyRing, _MOrder)) or _is_perm_group(universe)
                                  or getattr(universe, "_collects", False))
    if supported(cod):
        return cod
    if isinstance(cod, MSet) and not empty:
        # A declared universe is authoritative: refuse unsupported ones
        # here. Inference below runs only when no universe was declared.
        if cod.universe is not None:
            return cod.universe if supported(cod.universe) else None
        inferred = getattr(cod, "_inf", None)
        inferred = _infer_from(cod.items) if inferred is None else inferred
        if inferred is _ZZ or inferred is _QQ:
            return inferred
    return None


def _map_set_image(mapping, source_set):
    """Apply first, then choose and enforce the codomain's image universe.

    Keep the stages in this order: every recursive application, in the
    set's ordered traversal, precedes universe selection and conversion.
    The payloads must match the universe: an integer image into rationals
    becomes a rational element, not an integer with a rational label.
    """
    images = [mapping._element_image(element) for element in source_set.ordered()]
    universe = _image_universe(mapping.cod, not images)
    if universe is None:
        raise MagmaError("the image of a set under a map to this codomain is not supported yet", "map application")
    converted_images = []
    for image in images:
        converted = _coerce_struct(image, universe)
        if converted is None or converted is _NOCOERCE:
            raise MagmaError("the image of a set under a map to this codomain is not supported yet", "map application")
        converted_images.append(converted)
    image_set = (_iset if source_set.kind == "indexed" else _set)(converted_images, derived=True)
    image_set.universe = universe
    return image_set


def _map_argument(x, space, role, where):
    # Matrix membership may reject an argument that coerces into the required parent.
    if isinstance(space, _MMRing):
        return space._magma_coerce(x)
    if isinstance(space, _AbGroup):
        y = space._element(x)
        if y is not None:
            return y
    if isinstance(space, _MATRIX_SPACES):
        try:
            return _matrix_coerce(space, x)
        except MagmaError as e:
            if _refuses(e):
                raise
    elif _is_perm_group(space):
        # (what the group's ! takes, 1 or an element of another group of its degree, as its element: the rule sees
        # it in the domain)
        try:
            return space._magma_coerce(x)
        except MagmaError as e:
            if _refuses(e):
                raise
        raise MagmaError("Element is not in the %s of the map" % role, where, True, _CALLPOS[-1][0] if _CALLPOS else None)
    else:
        y = _map_takes(x, space)
        if y is not _NOCOERCE:
            return y
    raise MagmaError("Element is not in the %s of the map" % role, where, True, _CALLPOS[-1][0] if _CALLPOS else None)


def _map_takes(x, space):
    """x as the element of the map's domain (or codomain) it is, or _NOCOERCE: coerced into a ring, as Magma's (a
    rule on the rationals is given 1 as a rational), in a set or sequence as its element there."""
    if isinstance(space, (MSet, MSeq, MRange)):
        return _member_of(space, x)
    if isinstance(space, _ECurveQ):
        space = _points_of(space)
    if hasattr(space, "_map_element"):
        y = space._map_element(x)
        return _NOCOERCE if y is None else y
    if isinstance(space, _AbGroup) and not isinstance(x, _AbElt):
        return _NOCOERCE  # (a sequence or set of elements: each is given to the map)
    if isinstance(space, _MATRIX_SPACES):
        return x if _in(x, space) else _NOCOERCE
    if isinstance(space, _MPairUniverse):
        return space.coerce(x)
    if _is_perm_group(space):
        return _NOCOERCE if isinstance(x, MSet) else _coerce_struct(x, space)
    if isinstance(space, (_MSubspace, _MVectorSpace, _MFFVecSpace)):
        # (its element, whose parent the rule sees: V.1 of the full space goes into a subspace, a subspace's vector
        # into the full space; a sequence of coordinates is a vector, [[1, 2]] too (_vector_row), one of vectors has an
        # image for each)
        if isinstance(x, (MSet, MTuple)) or isinstance(x, MSeq) and isinstance(_first_defined(x), (_MVector, _MFFVec, MSet, MTuple)):
            return _NOCOERCE
        return _space_takes(space, x)
    if isinstance(space, _MOrder):
        # (the order's own element: the rule sees O!2, never the integer 2 or the field's; coordinates, [1, 2] for
        # degree 2, are the element of them, as Magma's, any other sequence's elements have an image each)
        if isinstance(x, (MSeq, MRange)):
            try:
                return space._magma_coerce(x)
            except MagmaError:
                return _NOCOERCE
        return _coerce_struct(x, space)
    if _is_ring(space):
        if isinstance(space, _NFField) and isinstance(x, _MNFElt) and x.parent() is not space:
            x = _rational(x)  # (another field's 7 is this field's)
        return _ring_into(space, x)
    return x if _in(x, space) else _NOCOERCE


def _map_result(x, space, where):
    # Membership alone can leave a scalar in place of a matrix or a field element in place of an order element.
    x = _map_argument(x, space, "codomain", where)
    if isinstance(space, MSet) and _is_perm_group(space.universe):
        # (1 in a set over a permutation group is that group's identity)
        return _coerce(space.universe, x)
    return _coerce(space, x) if hasattr(space, "_magma_coerce") and not _is_ring(space) else x


class MMap:
    """A map made by map< A -> B | ... >, pmap< ... > or hom< ... > (rule
    forms), from Magma's documentation (Mappings) and checked against
    Magma: given by a rule x :-> e(x) (optionally with an inverse rule) or
    by its graph (pairs <x, y> or x -> y); also inverses and compositions."""

    def __init__(self, dom, cod, rule=None, inv=None, graph=None, partial=False, parts=None, inverse_of=None):
        self.dom, self.cod = _hold(dom), _hold(cod)
        self.rule, self.inv, self.graph, self.partial = rule, inv, graph, partial
        self._index = None            # the graph's images by the keys of its elements, when first applied (_image)
        self.parts = parts            # (f, g): the composition, f first
        self.inverse_of = inverse_of  # the map this is the inverse of

    def __repr__(self):
        head = "Mapping from: %s to %s" % (_struct_name(self.dom), _struct_name(self.cod))
        if self.parts is not None:
            first, second = self.parts
            return head + "\n" + _wrap("Composition of %r and" % first, 0, 0) + "\n" + repr(second)
        if self.graph is not None:
            return head + "".join("\n    " + _inline(MTuple([x, y])) for x, y in self.graph)
        if self.rule is not None:
            return head + " given by a rule" + ("" if self.inv is not None else " [no inverse]")
        return head

    def __call__(self, x):
        # A set that is itself in dom is one scalar argument. Otherwise
        # lift the map over its elements, including for an empty set.
        structure = _is_perm_group(x) or _is_ring(x) or _is_curve(x) or isinstance(x, (
            _AbGroup, _smat.MatrixSpace_, _MModSpace, _MFFMatSpace, _MVectorSpace, _MFFVecSpace, _MSubspace))
        if isinstance(self.inverse_of, _MCoercionMap):
            # (a coercion map's inverse: its preimage, which takes a sequence or set itself)
            return self.inverse_of._preimage(x, "map application")
        if isinstance(x, MSet) and (isinstance(self.dom, _MATRIX_SPACES) or _map_takes(x, self.dom) is _NOCOERCE):
            if x.kind == "multi":
                raise MagmaError("Element is not in the domain of the map", "map application", True, _CALLPOS[-1][0] if _CALLPOS else None)
            return _map_set_image(self, x)
        if isinstance(x, (MSeq, MRange)) and (
                isinstance(self.dom, _MATRIX_SPACES) or _map_takes(x, self.dom) is _NOCOERCE):
            return _more().seq_image(self, x)
        if self.graph is not None and isinstance(x, (MSeq, MRange)):
            # (a sequence that is an element of the domain, [1, 2] the 1/2 of a function field, but none of the
            # pairs': its elements' images)
            try:
                return self._image(x)
            except MagmaError as e:
                if not str(e).startswith("Application of map failed"):
                    raise
            return _more().seq_image(self, x)
        return self._image(x, structure)

    def _element_image(self, x):
        """The image of an element of the sequence or set the map is applied to."""
        try:
            return self._image(x)
        except MagmaError as e:
            if self.graph is not None and str(e).startswith("Application of map failed"):
                raise MagmaError("Element is not in the domain of the map", "map application", True, e.pos)
            raise

    def _looked_up(self, x):
        """Whether the keys of the graph's elements tell x's image (graph_keys), and the image, or _NOCOERCE: none."""
        if self._index is None:
            kind, keys = _more().graph_keys(source for source, _ in self.graph)
            self._index = kind, None if keys is None else {k: target for k, (_, target) in zip(keys, self.graph)}
        kind, images = self._index
        if images is None or _more().graph_kind(x) != kind:
            return False, _NOCOERCE
        return True, images.get(_key(x), _NOCOERCE)

    def _image(self, x, structure=False):
        """The image of the one element x of the domain (never of a sequence's or set's elements: f([[1, 2]]) is an
        error, as Magma's)."""
        if self.graph is not None:
            # A structure incompatible with a graph key is a miss, not a domain error.
            equal = _cmpeq if structure else _eq
            if not structure:
                target = self._looked_up(x)[1]
                if target is not _NOCOERCE:
                    return target
                # (as the pairs' first elements were, _validate_map_graph: 1/1 and 6 are the 1 of Integers(5))
                try:
                    x = _matrix_coerce(self.dom, x) if isinstance(self.dom, _MATRIX_SPACES) else _map_takes(x, self.dom)
                except MagmaError as e:
                    if _refuses(e):
                        raise
                    x = _NOCOERCE
                if x is _NOCOERCE:
                    raise MagmaError("Application of map failed", "map application", True, _CALLPOS[-1][0] if _CALLPOS else None)
                told, target = self._looked_up(x)
                if target is not _NOCOERCE:
                    return target
                if told:
                    raise MagmaError("Application of map failed", "map application", True, _CALLPOS[-1][0] if _CALLPOS else None)
            for source, target in self.graph:
                if equal(source, x):
                    return target
            at = _CALLPOS[-1][0] if _CALLPOS else None
            raise MagmaError("Application of map failed", "map application", True, at)
        if structure:
            # Only sets and explicit sequences can contain a structure.
            # Ranges hold integers and their length need not fit in an index.
            try:
                element = isinstance(self.dom, (MSet, MSeq)) and _in(x, self.dom)
            except MagmaError:
                element = False
            if not element:
                # (a subgroup of a permutation group domain: its image, h(G), which Magma computes and Sagebrush
                # doesn't yet; any other structure that isn't an element of the domain: Magma's error)
                # (at the call's "(", as Magma says it)
                at = _CALLPOS[-1][0] if _CALLPOS else None
                if _is_perm_group(x) and _is_perm_group(self.dom) and _perm_subgroup(x, self.dom):
                    raise MagmaError("the image of a GrpPerm under a map is not supported yet", "map application", True, at)
                # (an inverse map is applied to the codomain of the map it inverts: Magma names that)
                where = "codomain" if self.inverse_of is not None else "domain"
                raise MagmaError("Element is not in the %s of the map" % where, "map application", True, at)
        if self.parts is not None:
            return self.parts[1](self.parts[0](x))
        if self.inverse_of is not None:
            return self.inverse_of._preimage(x, "map application")
        x = _map_argument(x, self.dom, "domain", "map application")
        return _map_result(self.rule(x), self.cod, "map application")

    def _preimage(self, y, where):
        """The preimage of y, as Magma computes it: through the inverses of
        the parts of a composition (the last part first); by the inverse
        rule, checking that y is in the codomain and the result in the
        domain (Magma's message is the same for both), and coercing it."""
        if self.parts is not None:
            first, second = self.parts
            return first._preimage(second._preimage(y, where), where)
        if self.inverse_of is not None:
            return self.inverse_of(y)
        if self.graph is not None:
            raise MagmaError("Map has no inverse", where)
        if self.inv is None:
            raise MagmaError("There is no rule for calculating the preimage", where)
        y = _map_argument(y, self.cod, "codomain", where)
        return _map_result(self.inv(y), self.dom, where)

    def __mul__(self, g):
        """Store f * g as g(f(x)); constructing it does not run either rule."""
        if not isinstance(g, MMap):
            return NotImplemented
        if not (g.dom is self.cod or _eq(g.dom, self.cod)):
            raise MagmaError("The codomain of the first map is not the domain of the second", "'*'")
        return MMap(self.dom, g.cod, parts=(self, g))

    def _inverse(self, where):
        """Build an inverse view, without requiring an inverse rule yet.

        A missing rule fails on application. A graph, even a bijective
        one, fails here; compositions recursively build both inverses.
        Inverting a view returns the original map, with no extra layer.
        """
        if self.parts is not None:
            first, second = self.parts
            return MMap(self.cod, self.dom, parts=(second._inverse(where), first._inverse(where)))
        if self.inverse_of is not None:
            return self.inverse_of
        if self.graph is not None:
            raise MagmaError("Map has no inverse", where)
        return MMap(self.cod, self.dom, inverse_of=self)


def _bad_map_pair(k, where):
    return MagmaError("argument %d does not yield a pair or a set or sequence of pairs in the map's graph" % k, where)


def _normalize_map_graph(pairs, where):
    """The pairs of a map's graph, and for each the number of the argument it is from: an argument x -> y is a Python
    tuple, any other a pair <x, y>, or a set or sequence of pairs."""
    graph, at = [], []
    for k, item in enumerate(pairs, 1):
        if type(item) is tuple or (isinstance(item, MTuple) and len(item) == 2):
            items = [item]
        elif isinstance(item, (MSet, MSeq)):
            items = item.ordered() if isinstance(item, MSet) else list(item)
            if not all(isinstance(pair, MTuple) and len(pair) == 2 for pair in items):
                raise _bad_map_pair(k, where)
        else:
            raise _bad_map_pair(k, where)
        graph.extend(tuple(pair) for pair in items)
        at.extend([k] * len(items))
    return graph, at


def _map_graph_target(target, codomain, where):
    if isinstance(codomain, (MSet, MSeq)):
        # Coerce as for a direct codomain before testing membership.
        # Equal matrices can have different base rings, even after _lift.
        space = _fixed_universe(codomain)
        if space is None:
            w = _universe(codomain)
            if w and (hasattr(w[1], "parent") or hasattr(w[1], "_magma_parent")):
                space = Parent(w[1])
        if _is_ring(space) or isinstance(space, _MATRIX_SPACES) or hasattr(space, "_magma_coerce"):
            target = _map_graph_target(target, space, where)
            return _map_argument(target, codomain, "codomain", where)
        target = _map_argument(target, codomain, "codomain", where)
        return _lift(where, codomain, target)
    space = _ZZ if isinstance(codomain, MRange) else codomain
    # A structure can take more by coercion than by membership. Matrix
    # spaces use the same scalar and entry conversions as a rule.
    if _is_ring(space) or hasattr(space, "_magma_coerce"):
        # Explicit ! can lift a prime-field element to Z, but graph
        # targets have no implicit lift from finite fields to Z or Q.
        if isinstance(target, (bool, str)) or ((space is _ZZ or space is _QQ) and _is_ff(target)):
            raise MagmaError("Illegal coercion")
        if isinstance(target, (MSeq, MRange)):
            _admit_poly_ranges(target)
        target = _MCoercionMap._into(space, target)
        if isinstance(codomain, MRange):
            # Check the progression without walking it or taking its length.
            index, rem = divmod(target - codomain.a, codomain.c)
            if rem or not 0 <= index < codomain.size():
                raise MagmaError("not an element")
        return target
    return _map_result(target, space, where)


def _validate_map_graph(graph, at, kind, domain, codomain, where):
    """Check duplicates, admit sources and coerce targets, then check coverage.

    Even identical repeated pairs are duplicates. Partial graphs skip
    only coverage, retaining uniqueness and domain/codomain admission.
    Use the existing equality and traversal order for each check.
    """
    def distinct():
        _, keys = _more().graph_keys(source for source, _ in graph)
        if keys is not None:
            if len(set(keys)) < len(keys):
                raise MagmaError("More than one image is given for a single element of the domain", where)
            return
        for index, (source, _) in enumerate(graph):
            if any(_eq(source, earlier) for earlier, _ in graph[:index]):
                raise MagmaError("More than one image is given for a single element of the domain", where)

    distinct()
    coerced = False
    # (membership walks a set of a finite field's elements: those the sets hold as they are need no search)
    in_domain = _more().held_as_is(domain)
    in_codomain = in_domain if codomain is domain else _more().held_as_is(codomain)
    for index, (source, target) in enumerate(graph):
        given, source = source, source if in_domain(source) else _map_takes(source, domain)
        if source is _NOCOERCE:
            raise _bad_map_pair(at[index], where)
        coerced = coerced or source is not given
        try:
            target = target if in_codomain(target) else _map_graph_target(target, codomain, where)
        except (MemoryError, NotImplementedError):
            raise
        except Exception as e:
            if hasattr(e, "need_bytes") or (isinstance(e, MagmaError) and _refuses(e)):
                raise
            raise _bad_map_pair(at[index], where)
        graph[index] = (source, target)
    if coerced:
        # (1 and 6 are different integers, and one element of GF(5))
        try:
            again = len({_key(source) for source, _ in graph}) < len(graph)
        except (MagmaError, TypeError):
            again = True  # (an element with no key: compared pair by pair)
        if again:
            distinct()
    if kind != "pmap":
        if domain is _ZZ or domain is _QQ:
            raise MagmaError("Domain of map has no cardinality algorithm", where)
        if not isinstance(domain, (MSet, MSeq, MRange)):
            raise MagmaError("a map given by a graph on this domain is not supported yet", where)
        if not _more().graph_covers([source for source, _ in graph], _iter(domain)):
            raise MagmaError("Not enough images given to constructor", where)


def _map(kind, dom, cod, rule=None, inv=None, pairs=None, pos=None):
    """map< A -> B | ... > (kind "map", "pmap" or "hom").  A graph gives at
    most one image for each element, and a map's (not a pmap's) gives one
    for every element of its domain, which must then be finite (Magma's
    errors, checked against Magma)."""
    where = "%s< ... >" % kind
    try:
        graph = None
        if pairs is not None:
            graph, at = _normalize_map_graph(pairs, where)
            _validate_map_graph(graph, at, kind, dom, cod, where)
            for x, y in graph:
                _hold(x), _hold(y)
        return MMap(dom, cod, rule, inv, graph, kind == "pmap")
    except MagmaError as e:
        e.pos = e.pos or pos
        raise


def _preimage(f, y, pos=None):
    """y @@ f; an error points at the @@ (pos)."""
    try:
        if isinstance(f, MMap):
            return f._preimage(y, "'@@'")
        raise MagmaError("Bad argument types", "'@@'")
    except MagmaError as e:
        e.pos = e.pos or pos
        raise


def Domain(f):
    """The domain of a map."""
    return f.dom


def Codomain(f):
    """The codomain of a map."""
    return f.cod


class _MCoercionMap(MMap):
    """Coercion(D, C): the map x :-> C!(D!x), as Magma 2.18-5's (checked
    against it): an argument D doesn't take is "Could not coerce into
    map's domain", an image C doesn't is "Application of map failed"; a
    preimage is D!(C!y) (y @@ Coercion(Integers(), GF(2)) is 0 for y = 2):
    a y C doesn't take is "Could not lift into map's codomain", one D
    doesn't then is "Application of map failed"; a sequence, range or set
    is first one argument (GF(5)![1] is 1, Rationals()![1, 2] is 1/2),
    else mapped element by element; two with the same domain and codomain
    are equal."""

    def __init__(self, dom, cod):
        MMap.__init__(self, dom, cod, rule=lambda x: x)

    def __repr__(self):
        # (a finite field no global variable holds is GF(q) here, as Magma's, and as _MExtMap's)
        name = lambda S: _gf_name(S) if isinstance(S, _MFinField) and _global_name(S) is None else _struct_name(S)
        return "Mapping from: %s to %s" % (name(self.dom), name(self.cod))

    @staticmethod
    def _into(S, x):
        """S!x, or a MagmaError: only a coercion into S itself (an element whose parent is S), never a Python error
        (a structure, or an element S!x doesn't take, as Magma's "Illegal coercion")."""
        if _is_curve(S) or _points_space(S) is not None:
            # (a curve's points, given by coordinates or as another curve's too: S's own)
            y = _map_takes(x, S)
            if y is _NOCOERCE:
                raise MagmaError("Illegal coercion")
            return y
        if isinstance(S, (MSeq, MSet, MRange)):
            if not _in(x, S):
                raise MagmaError("not an element")
            return x
        if _is_struct(x) or _is_perm_group(x):
            raise MagmaError("not an element")
        try:
            y = _coerce(S, x)
        except (TypeError, ValueError, AttributeError):
            raise MagmaError("Illegal coercion")
        # (S!x landing in another ring, as a constant of a polynomial ring over the rationals for 1/2 into one over
        # the integers, is no coercion into S; an element whose parent Sagebrush doesn't name is taken as S!x gave it)
        try:
            P = Parent(y)
        except (MagmaError, TypeError, ValueError, AttributeError):
            P = S
        try:
            same = P is S or bool(_eq(P, S))
        except (MagmaError, TypeError, ValueError, AttributeError):
            same = False  # (two structures eq can't compare, as two polynomial rings over different rings)
        if not same:
            raise MagmaError("Illegal coercion")
        return y

    def _through(self, x, A, B, missA, missB, where):
        """B!(A!x): a map's application (A its domain, B its codomain) or a preimage (A its codomain, B its domain)."""
        if isinstance(x, MSet) and x.kind == "multi":
            # (Magma's for a multiset)
            raise MagmaError(missA, where)
        many = isinstance(x, (MSeq, MSet, MRange))
        if isinstance(x, MRange) and x.size() > _COLLECT_MAX:
            # (a range is a sequence of its elements, at either step: bounded first)
            raise _collect_refusal("A sequence of more than %d elements")
        # (a sequence or range: first one argument, as A!x takes it (a set only into a collection domain: a ring
        # takes none); else, or if B doesn't take A!x, element by element below)
        whole = not isinstance(x, MSet) or isinstance(A, (MSeq, MSet, MRange))
        try:
            if not whole:
                raise MagmaError("a set")
            y = self._into(A, x)
        except MagmaError:
            if not many:
                raise MagmaError(missA, where)
        else:
            try:
                return self._into(B, y)
            except MagmaError:
                if not many:
                    raise MagmaError(missB, where)
        # (element by element, one level deep, as Magma's: an element the map doesn't take, at either step, is
        # "Element is not in the domain of the map" there, a sequence or set in it too; a sequence, set or
        # indexed set of the images, in its order, a set's over B as f(S)'s; a range's a sequence. The elements
        # that are collections themselves (ranges, sequences, sets) are bounded together, before any is coerced)
        inner = 0
        for e in x:
            if isinstance(e, (MSeq, MSet, MRange)):
                inner += e.size() if isinstance(e, MRange) else len(e)
                if inner > _COLLECT_MAX:
                    raise _collect_refusal("A sequence of more than %d elements")
        ys = []
        for e in x:
            try:
                ys.append(self._into(B, self._into(A, e)))
            except MagmaError:
                raise MagmaError("Element is not in the domain of the map", where)
        u = _image_universe(B, not ys)
        if not isinstance(x, MSet):
            return MSeq(ys, u if not ys or _is_perm_group(B) else None)
        if u is not None:
            zs = [_coerce_struct(y, u) for y in ys]
            if all(z is not None and z is not _NOCOERCE for z in zs):
                image = _iset(zs, derived=True) if x.kind == "indexed" else _set(zs, derived=True)
                image.universe = u
                return image
        return _iset(ys) if x.kind == "indexed" else _set(ys)

    def __call__(self, x):
        return self._through(x, self.dom, self.cod, "Could not coerce into map's domain", "Application of map failed", "map application")

    def _preimage(self, y, where):
        return self._through(y, self.cod, self.dom, "Could not lift into map's codomain", "Application of map failed", where)

    def __eq__(self, o):
        return isinstance(o, _MCoercionMap) and _eq(self.dom, o.dom) and _eq(self.cod, o.cod)

    def __hash__(self):
        # (one value for the class, consistent with __eq__: {f, g} of two equal ones is one map, as Magma's)
        return hash(_MCoercionMap)


def Inverse(f):
    """The inverse of a map (applying it needs an inverse rule)."""
    if isinstance(f, MMap):
        return f._inverse("'Inverse'")
    raise MagmaError("Bad argument types", "'Inverse'")


class _MGraphImage(MSet):
    # Graph targets already share a parent. Key them by their coerced
    # entries without enabling arbitrary sets of these values.
    def _item_key(self, x):
        if isinstance(x, _MFFMat):
            return ("ffmat", x.F, x.ncols(), tuple(tuple(row) for row in x.M._rows))
        if isinstance(x, _MFFPoly):
            return ("ffpoly", x.R, tuple(x.p._c))
        return _key(x)


def Image(f):
    """The stored graph targets as a derived set; other map forms refuse.

    Unlike f(S), this does not apply a rule or select/coerce through the
    codomain's universe. The derived set infers from the stored targets.
    """
    if isinstance(f, MMap) and f.graph is not None:
        targets = [b for _, b in f.graph]
        if targets and isinstance(targets[0], (_MFFMat, _MFFPoly)):
            return _MGraphImage(targets, universe=Parent(targets[0]))
        return _set(targets, derived=True)
    raise MagmaError("Image of this map is not supported yet", "'Image'")


class _Unset:
    def __repr__(self):
        return "<unassigned>"


_UNSET = _Unset()  # a map rule's snapshot of a name not assigned then


def _snap(read, name, pos=None):
    """A map rule's snapshot of a free variable when the map is made: its
    value (copied, value semantics; a later delete doesn't reach it); for
    a name not bound then, as _capture."""
    return _capture(read, name, pos)


def _val(v, name, pos=None):
    """A captured variable read in a map rule: an error (as Magma's) only
    if it was not assigned when the map was made."""
    if v is _UNSET:
        raise MagmaError("Variable '%s' has not been initialized" % _spelled(name))
    if v is _UNDECLARED:
        _missing(name, pos)
    return v


def _enclosing_unset(name):
    """A map rule made inside another rule reads a name that is a local of
    the enclosing rule (tested there by `assigned` first), never assigned:
    Magma's error when the inner map is made."""
    raise MagmaError("Variable '%s' in enclosing environment has not been assigned to"
                     % _spelled(name))


def _short_self(make):
    """A func< > whose body has $$: made given a cell, which then holds the function itself ($$ reads it)."""
    cell = [None]
    cell[0] = make(cell)
    return cell[0]


# a call's parameters evaluated before its arguments (Parser.args): _kwc(f, "P", v, ...)(x, ...) evaluates f, then
# them, in order, then the arguments; the first of a name given twice is kept.  _call and _refcall see f itself
class _KwBound:
    __slots__ = ("f", "kw", "pos")

    def __init__(self, f, kw, pos=None):
        self.f, self.kw, self.pos = f, kw, pos

    def __call__(self, *args):
        _kw_check(self.f, len(args), self.kw, self.pos)
        return self.f(*args, **self.kw)


def _kwc(f, line, col, *flat):
    """f bound to a call's parameters (names and values in turn, the first of a name given twice kept, as Magma's),
    the call's "(" at (line, col)."""
    d = {}
    for i in range(0, len(flat), 2):
        d.setdefault(flat[i], flat[i + 1])
    return _KwBound(f, d, (line, col))


def _not_supported(what, pos=None):
    """Something the translator parses but Sagebrush doesn't do yet."""
    raise MagmaError("%s is not supported yet" % what, None, True, pos)


def _unsupported(name, pos=None):
    """A constructor name< ... > the translator parses but Sagebrush doesn't
    implement yet: an error, never a guess."""
    alt = _absent_alternative(name)
    raise MagmaError("%s< ... > is not supported yet%s" % (name, "; instead: " + alt if alt else ""), None, True, pos)


# ------------------------------------------------------------------ operators

def _bool(v):
    if isinstance(v, bool):
        return v
    if isinstance(v, Multi):
        # an intrinsic with several values (IsSquare): its first counts
        return _bool(v[0])
    raise MagmaError("Bad argument types: expected a boolean, got %s" % _type_of(v))


def _num(x):
    return isinstance(x, (int, _Fraction)) and not isinstance(x, bool)


def _qelt(x):
    """The integer or rational x as an element of the rational field: a
    Rational even when it is integral, so that its type and parent are
    FldRatElt and the Rational Field, as Magma's (it prints, compares and
    hashes as the integer; CORR-765-1)."""
    if isinstance(x, _sa.Rational):
        return x
    if isinstance(x, _Fraction):
        # (by its parts: Fraction(q) of a Rational with big parts reads its
        # numerator() method, which fails on the host, CORR-56E-1)
        return _sa.Rational._from_coprime_ints(x._numerator, x._denominator)
    return _sa.Rational._from_coprime_ints(int(x), 1)


# Values Python's operators give a meaning Magma's don't ("ab" * 3,
# [1] + [2], true + 1): arithmetic on them is Magma's error, never a value.
_NOARITH = (bool, str, list, tuple, set, frozenset, dict, MSet, MRange)


def _int(x):
    return isinstance(x, int) and not isinstance(x, bool)


def _arith(op, args, pos):
    o = op[:-2] if op.endswith(":=") else op
    if len(args) == 2:
        a, b = args
        if isinstance(a, MTuple) and isinstance(b, MTuple) and o == "+":
            raise MagmaError("arithmetic of tuples is not supported yet", "'%s'" % o, True, pos)
        if o == "*" and any(isinstance(x, _MOrder) for x in (a, b)) and any(
                _num(x) or isinstance(x, _NFElt) for x in (a, b)):
            # (an ideal of the order, Magma's n * O: not modelled)
            raise MagmaError("ideals of an order (n * O) are not supported yet", "'*'", True, pos)
        if o == "*" and isinstance(b, MSeq) and not len(b) and not isinstance(a, (bool, str, MSeq, MSet, MTuple, MRange)):
            if _value_base(a) in ("Z", "Q") and not isinstance(a, _NFElt):
                raise MagmaError("a number times the empty sequence is not supported yet", "'*'", True, pos)
            k = _ak(a)
            if k is not None and (k[0] in ("N", "P", "F") or (k[0] == "M" and k[1] == k[2])):
                raise MagmaError("Argument 1 must be an integer, rational", "'*'", True, pos)
        if getattr(type(a), "_lazy_magma_type", None) == "PtEll" and type(a) is type(b) and a.E != b.E and o in ("+", "-"):
            if isinstance(a.E.F, _MNumberField):
                raise _Refusal("%s for points of two elliptic curves over a quadratic field is not supported yet" % o, "'%s'" % o, True, pos)
            t = "Pt" if a.E.F is b.E.F else "PtEll"  # (as Magma names them)
            raise MagmaError("Arguments are not compatible\nArgument types given: %s[FldFin], %s[FldFin]" % (t, t), "'%s'" % o, True, pos)
        if o in ("/", "^", "div", "mod") and any(map(_is_point, args)):
            if o == "/" and not _int(a) and _int(b):
                raise MagmaError("dividing a point by an integer is not supported yet", "'/'", True, pos)
            raise _bad_types(op, args, pos)
    for a in args:
        if isinstance(a, (_MMRing, _MMIdeal)) or (isinstance(a, _MMPoly) and o in ("div", "mod")):
            raise MagmaError("this multivariate operation is not supported yet", "'%s'" % o, True, pos)
        if isinstance(a, (_MCoeffPoly, _MCoeffPolyRing)):
            raise MagmaError("arithmetic of polynomials over this ring is not supported yet", "'%s'" % o, True, pos)
        # (a vector is a list underneath, but has arithmetic: _MVector)
        if isinstance(a, _NOARITH) and not isinstance(a, _MVector):
            raise _bad_types(op, args, pos)
    if len(args) == 2:
        _arith_rule(op, args[0], args[1], pos)


def _ak(x):
    """An operand of arithmetic, as Magma's rules see it: ("N", base) for a
    number (base Z, Q or R; a rational element of a number field counts as
    its value), ("P", base) a polynomial over Z or Q, ("F", field) a
    number field element, ("M", rows, columns, base) a matrix, ("S", x) a
    structure, ("map",); None for anything else."""
    if isinstance(x, bool):
        return None
    if isinstance(x, int):
        return ("N", "Z")
    if isinstance(x, _Fraction):
        return ("N", "Q")
    if isinstance(x, MReal):
        return ("N", "R")
    if isinstance(x, _sp.Polynomial):
        b = _base(x.parent().base_ring())
        return ("P", b) if b else None
    if isinstance(x, _NFElt):
        return ("F", id(x.parent()))
    if isinstance(x, _smat.Matrix):
        return ("M", x.nrows(), x.ncols(), _base(x.base_ring()))
    if _is_struct(x):
        return ("S", x)
    if isinstance(x, MMap):
        return ("map",)
    return None


def _value_base(x):
    """The smallest of Z, Q a number lies in, by value (2/1 and K!1 are
    integers), or R."""
    v = _rational(x) if isinstance(x, _NFElt) else x
    if isinstance(v, MReal):
        return "R"
    if isinstance(v, (int, _Fraction)):
        return "Z" if _Fraction(v).denominator == 1 else "Q"
    return None


def _ff_operands(a, b, op=None, pos=None):
    """a and b, a finite field's element's partner coerced into its field
    (a rational, or the prime field's element into an extension), once
    _ff_check has let them meet; others as they are."""
    fa, fb = _is_ff(a), _is_ff(b)
    if not (fa or fb):
        return a, b
    if fa and fb:
        if a.parent() is b.parent():
            return a, b
        Ka, Kb = _ffwrap(a.parent()), _ffwrap(b.parent())
        if 1 in (Ka.n, Kb.n):
            return (Kb.K(int(a)), b) if Ka.n == 1 else (a, Ka.K(int(b)))  # (the prime field's element)
        a, b = _ff_promote([a, b], "arithmetic", "'%s'" % op if op else None, pos)[0]
        return a, b
    if fa and isinstance(b, _Fraction):
        return a, _ffwrap(a.parent())._magma_coerce(b)
    if fb and isinstance(a, _Fraction):
        return _ffwrap(b.parent())._magma_coerce(a), b
    return a, b


def _ff_eq(a, b, op="eq", pos=None):
    """a eq b for a finite field's element and what it meets (_ff_check):
    in the smallest field containing both (never by descent)."""
    x, y = (a, b) if _is_ff(a) else (b, a)
    if _is_ff(y) and x.parent() is not y.parent():
        Kx, Ky = _ffwrap(x.parent()), _ffwrap(y.parent())
        if 1 in (Kx.n, Ky.n):
            return (Ky.K(int(x)) == y) if Kx.n == 1 else (x == Kx.K(int(y)))
        x, y = _ff_promote([x, y], "a comparison", "'%s'" % op, pos)[0]
        return x == y
    return x == _ffwrap(x.parent())._magma_coerce(y)


def _ff_check(op, a, b, pos):
    """Magma's rules for a finite field's element with another value (an
    operation or a comparison), checked against Magma 2.18: True if they
    meet (the operation goes ahead), False if neither is such an element;
    else Magma's error, or "not supported yet" for what Magma computes but
    Sagebrush doesn't.  An integer meets any finite field, and a rational
    one whose denominator is prime to p; the same field, or the prime field
    with an extension of it, meet; another characteristic is "not
    compatible"; reals, polynomials over Z or Q and number fields don't
    meet them."""
    fa, fb = _is_ff(a), _is_ff(b)
    if not (fa or fb):
        return False
    x, y = (a, b) if fa else (b, a)
    o = op[:-2] if op.endswith(":=") else op
    # (Magma coerces the other operand into the field first, and has no div
    # or mod there, and no power but by an integer: CORR-581-2)
    ff2 = lambda: MagmaError("Bad argument types\nArgument types given: FldFinElt, FldFinElt", "'%s'" % o, True, pos)
    if o in ("div", "mod"):
        raise ff2()
    if o == "^" and not (fa and isinstance(b, int) and not isinstance(b, bool)):
        raise ff2()
    Kx = _ffwrap(x.parent())
    if _is_ff(y):
        Ky = _ffwrap(y.parent())
        if x.parent() is y.parent() or (Kx.p == Ky.p and 1 in (Kx.n, Ky.n)):
            return True
        if Kx.p != Ky.p or _ff_unrelated(Kx, Ky):
            raise _incompatible("C", o, a, b, pos)
        # (Magma computes in the smallest field containing both: admitted
        # here, made before the operation goes ahead)
        what = "a comparison" if o in ("eq", "ne") else "arithmetic"
        # (structural only: the field, its Conway search and the embeddings
        # come in the operation itself, under its one budget, _ff_promote)
        _ff_cover([Kx, Ky], _ff_refuse(what, Kx, Ky, "'%s'" % o, pos))
        return True
    if isinstance(y, int) and not isinstance(y, bool):
        return True
    if isinstance(y, _Fraction):
        if y.denominator % Kx.p == 0:
            raise _bad_types(o, (a, b), pos)
        return True
    if isinstance(y, _smat.Matrix):
        raise MagmaError("arithmetic of a finite field's element and a matrix is not supported yet", "'%s'" % o, True, pos)
    if isinstance(y, (bool, str, MReal, _sp.Polynomial, _NFElt)):
        raise _bad_types(o, (a, b), pos)
    return False


def _arith_rule(op, a, b, pos):
    """Raises Magma's error for a op b (op one of + - * / div mod ^ and
    their op-assignments), if Magma has one; checked against Magma 2.18 pair
    by pair (test/magma-compare.test.ts).  What Magma computes but Sagebrush
    doesn't model is refused ("not supported yet")."""
    o = op[:-2] if op.endswith(":=") else op
    if isinstance(a, _MFFPoly) or isinstance(b, _MFFPoly):
        return _ffpoly_check(op, a, b, pos)
    if isinstance(a, _FFLIN) or isinstance(b, _FFLIN):
        return _ffmat_check(op, a, b, pos)
    if _ff_check(op, a, b, pos):
        return
    if _cyc_elt(a) or _cyc_elt(b):
        _cyc_check(o, a, b, pos)
    A, B = _ak(a), _ak(b)
    err = lambda code: _incompatible(code, o, a, b, pos)
    unsupported = lambda what: MagmaError("%s is not supported yet" % what, "'%s'" % o, True, pos)
    if A is None or B is None:
        if isinstance(a, (MTuple, MRec)) or isinstance(b, (MTuple, MRec)):
            raise err("B")
        return  # parents these rules don't model (points, ideals, groups): the operation decides
    ka, kb = A[0], B[0]
    if ka == "map" or kb == "map":
        if o == "*" and ka == kb == "map":
            return
        if o == "^" and ka == "map" and kb == "N" and _value_base(b) == "Z":
            raise unsupported("a power of a map")
        raise err("B")
    if ka == "S" or kb == "S":
        if ka == kb == "S":
            ca, cb = _struct_cat(A[1]), _struct_cat(B[1])
            if ca == cb == "RngUPol":
                if _base(A[1].base_ring()) != _base(B[1].base_ring()):
                    if o == "/":
                        raise MagmaError("Incompatible arguments", "'/'", True, pos)
                    raise err("C" if o in ("+", "*") else "B")
                if o in ("+", "*") or (o == "/" and _base(A[1].base_ring()) == "Q"):
                    raise unsupported("arithmetic of polynomial rings")
                if o == "/":
                    raise MagmaError("Illegal coercion", "quo< ... >", True, pos)
            if ca == cb == "ModMat":
                if A[1].nrows() == B[1].nrows() and A[1].ncols() == B[1].ncols() and \
                        _base(A[1].base_ring()) != _base(B[1].base_ring()) and o in ("+", "*", "/"):
                    raise err("C")
                if _struct_eq_quiet(A[1], B[1]):
                    if o == "/" and _base(A[1].base_ring()) == "Z":
                        raise MagmaError("Coefficient ring of argument 1 is not a field", "'/'", True, pos)
                    if o in ("+", "*", "/"):
                        raise unsupported("arithmetic of matrix spaces")
            if ca == cb == "RngInt" and o in ("+", "*", "/"):
                raise unsupported("arithmetic of the ring of integers (ideals)")
        if ka == "S" and kb == "N" and o == "^" and _struct_cat(A[1]) == "RngInt" and _value_base(b) == "Z":
            raise unsupported("powers of the ring of integers (modules)")
        if ka == "N" and kb == "S" and o == "*" and _struct_cat(B[1]) == "RngInt" and _value_base(a) == "Z":
            raise unsupported("ideals of the integers")
        raise err("B")
    if o in ("+", "-"):
        _rule_add(A, B, a, b, err, unsupported)
    elif o == "*":
        _rule_mul(A, B, a, b, err, pos, unsupported)
    elif o == "/":
        _rule_div(A, B, a, b, err, pos, unsupported)
    elif o in ("div", "mod"):
        _rule_quo(o, A, B, a, b, err, pos, unsupported)
    elif o == "^":
        _rule_pow(A, B, a, b, err, pos, unsupported)


def _sq(M):
    return M[1] == M[2]


def _rule_add(A, B, a, b, err, unsupported):
    for X, Y in ((A, B), (B, A)):
        kx, ky = X[0], Y[0]
        if kx == "N" and ky == "P" and X[1] == "Q" and Y[1] == "Z":
            raise err("B")
        if kx == "N" and ky == "F" and X[1] == "R":
            raise err("B")
        if kx == "P" and ky == "F":
            raise err("B")
        if ky == "M" and kx != "M":
            if not _sq(Y):
                raise err("B")
            if kx == "P" and X[1] == "Z" and Y[3] == "Q":
                raise err("C")
    if A[0] == B[0] == "F" and A[1] != B[1]:
        raise err("C")
    if A[0] == B[0] == "M" and (A[1], A[2]) != (B[1], B[2]):
        raise err("C" if _sq(A) and _sq(B) else "B")
    _poly_rings(A, B, a, b, unsupported)


def _poly_rings(A, B, a, b, unsupported):
    """Refused: polynomials of two rings (Magma maps generator to
    generator) and polynomials with real numbers (over the reals); except
    the session's rings over the integers and the rationals, which meet in
    the latter (_zq_pair)."""
    if A[0] == B[0] == "P" and a.parent() is not b.parent() and a.parent() != b.parent() and not _zq_mixed(a, b):
        raise unsupported("arithmetic of polynomials of two rings")
    if {A[0], B[0]} == {"P", "N"} and "R" in (A[1], B[1]):
        raise unsupported("polynomials over the real numbers")


def _zq_mixed(a, b):
    """Whether a and b are polynomials of the session's rings over the
    integers and over the rationals, one each."""
    if not (isinstance(a, _sp.Polynomial) and isinstance(b, _sp.Polynomial)):
        return False
    ra, rb = a.parent(), b.parent()
    return isinstance(ra, _MPolyRingZQ) and isinstance(rb, _MPolyRingZQ) and ra._base is not rb._base


def _zq_pair(a, b):
    """a and b, a polynomial over the integers with one over the rationals
    taken into the latter's ring, generator to generator, as Magma does
    (y + x is 2*x in Q[x]); others as they are."""
    if not _zq_mixed(a, b):
        return a, b
    if a.parent()._base is _sp.ZZ:
        return b.parent()(a.list()), b
    return a, a.parent()(b.list())


def _zq_items(items, where):
    """A collection's items with no declared universe: polynomials over the
    integers go into the session's ring over the rationals when there are
    polynomials over the rationals among them, as Magma's [y, x] is [x, x];
    a rational that is not an integer with polynomials over the integers
    only has no common universe ([y, 1/2], as Magma says)."""
    polys = [x for x in items if isinstance(x, _sp.Polynomial) and isinstance(x.parent(), _MPolyRingZQ)]
    if not polys:
        return items
    Q = next((x.parent() for x in polys if x.parent()._base is _sp.QQ), None)
    if Q is None:
        if any(isinstance(x, _Fraction) for x in items):
            raise MagmaError("No valid universe containing all elements", where)
        return items
    return [Q(x.list()) if isinstance(x, _sp.Polynomial) and isinstance(x.parent(), _MPolyRingZQ) and x.parent()._base is _sp.ZZ
            else x for x in items]


def _rule_mul(A, B, a, b, err, pos, unsupported):
    for X, Y, x in ((A, B, a), (B, A, b)):
        kx, ky = X[0], Y[0]
        if kx == "N" and ky == "P" and X[1] == "Q" and Y[1] == "Z":
            raise err("B")
        if kx == "N" and ky == "F" and X[1] == "R":
            raise err("B")
        if kx == "P" and ky == "F":
            raise err("B")
        if ky == "M" and kx != "M":
            if kx == "P" and X[1] == "Z" and Y[3] == "Q":
                raise err("C")
            if not _sq(Y) or isinstance(b if X is A else a, _MModMat):
                # a scalar of the matrix's base ring (by value) only
                vb = _value_base(x)
                if vb is None or (vb == "Q" and Y[3] == "Z") or vb == "R":
                    raise err("C")
    if A[0] == B[0] == "F" and A[1] != B[1]:
        raise err("C")
    if A[0] == B[0] == "M":
        if A[2] == B[1]:
            if A[3] != B[3] and not (_sq(A) and _sq(B)):
                raise MagmaError("Arguments have incompatible coefficient rings", "'*'", True, pos)
            return
        if A[3] != B[3] and not (_sq(A) and _sq(B)):
            raise MagmaError("Arguments have incompatible coefficient rings", "'*'", True, pos)
        raise err("C" if _sq(A) and _sq(B) else "G")
    _poly_rings(A, B, a, b, unsupported)


def _rule_div(A, B, a, b, err, pos, unsupported):
    ka, kb = A[0], B[0]
    if kb == "M":
        raise err("C" if _sq(B) else "B")
    if ka == "M":
        vb = _value_base(b) if kb in ("N", "F") else None
        if vb == "Z" and A[3] == "Z" and _rational(b) not in (1, -1):
            raise MagmaError("Argument 2 is not a unit", "'/'", True, pos)
        if vb in ("Z",) or (vb == "Q" and A[3] == "Q"):
            raise unsupported("dividing a matrix by a scalar")
        raise err("C")
    if ka == "N" and kb == "N":
        return
    if "F" in (ka, kb):
        if ka == kb == "F":
            if A[1] != B[1]:
                raise err("C")
            return
        other = B if ka == "F" else A
        if other[0] == "P":
            if kb == "F" and _value_base(b) in ("Z", "Q"):
                raise unsupported("dividing a polynomial by a number field element")
            raise err("B") if kb == "P" else err("C")
        if other[0] == "N" and other[1] == "R":
            raise err("B")
        return
    # numbers and polynomials
    if "N" in (ka, kb) and "R" in (A[1], B[1]):
        raise MagmaError("Cannot create rational function field over ring with no exact polynomial GCD algorithm",
                         "'/'", True, pos)
    if ka == "N" and kb == "P" and A[1] == "Q" and B[1] == "Z":
        raise err("B")
    _poly_rings(A, B, a, b, unsupported)
    if ka == "P" and kb == "N":
        vb = _value_base(b)
        if B[1] == "Q" and A[1] == "Z" and vb == "Q":
            raise err("C")
        if A[1] == "Z" and _rational(b) not in (1, -1):
            raise MagmaError("Argument 2 is not a unit", "'/'", True, pos)


def _rule_quo(o, A, B, a, b, err, pos, unsupported):
    ka, kb = A[0], B[0]
    if o == "div" and (ka == "M" or kb == "M"):
        if kb == "M" and not _sq(B):
            raise err("B")
        if ka == "M" and A[3] == "Q" and ((kb == "F" and _value_base(b) is not None) or (kb == "N" and _value_base(b) == "Q")):
            raise MagmaError("Division failed: Runtime error in 'div': Bad argument types\n"
                             "Argument types given: FldRatElt, FldRatElt", "'div'", True, pos)
        if ka == "M" and kb in ("N", "F") and _value_base(b) == "Z":
            if A[3] == "Q":
                raise MagmaError("Coefficient ring must be Z", "'div'", True, pos)
            raise unsupported("div of a matrix")
        if ka == "M" and kb == "M":
            raise MagmaError("Scalar not in base ring of matrix", "'div'", True, pos)
        if kb == "M" and ka == "P" and B[3] == "Q" and A[1] == "Z":
            raise err("B")
        raise MagmaError("Scalar not in base ring of matrix", "'div'", True, pos)
    if ka in ("M", "F") or kb in ("M", "F"):
        raise err("B")
    if ka == kb == "N":
        if A[1] != "Z" or B[1] != "Z":
            raise err("B")
        return
    # numbers and polynomials: integers, rationals into Q[x], reals refused
    for X, Y in ((A, B), (B, A)):
        if X[0] == "N" and X[1] == "Q" and Y[0] == "P" and Y[1] == "Z":
            raise err("B")
        if X[0] == "N" and X[1] == "R":
            raise unsupported("%s with a real number and a polynomial" % o)
    _poly_rings(A, B, a, b, unsupported)
    # what is modelled: polynomials of one ring, a polynomial over Q by a number
    if ka == "N":
        raise unsupported("%s of a number by a polynomial" % o)


def _rule_pow(A, B, a, b, err, pos, unsupported):
    ka, kb = A[0], B[0]
    if ka == "N":
        if kb != "N":
            raise err("B")
        return
    if kb != "N" or B[1] != "Z":
        if ka == "P" and kb == "M":
            # Magma's errors, by the matrix's shape (checked against Magma)
            if A[1] == "Z" and B[3] == "Q" and min(B[1], B[2]) >= 2:
                raise MagmaError("Bad argument types\nArgument types given: FldRatElt, RngMPolElt", "'*'", True, pos)
            if B[2] == 1 or B[1] == 1:
                raise MagmaError("Index %d (2) should be in the range [1 .. 1]" % (2 if B[2] == 1 else 1), "'[]'", True, pos)
            raise unsupported("a polynomial to the power of a matrix")
        raise err("B")
    if ka == "M" and not _sq(A):
        raise MagmaError("Argument 1 is not square", "'^'", True, pos)



def _chain(x, *steps):
    # a long chain of operators at one precedence (src/magma.ts Parser.chain): steps are (op, operand, pos), the
    # operand a function that evaluates it, called when its step is reached, so the chain runs left to right as the
    # nested form does; op is the operator's helper, or "and", "or" or "xor", which skip their operand as Magma does
    for k in range(0, len(steps), 3):
        f, r, pos = steps[k], steps[k + 1], steps[k + 2]
        if f == "and":
            x = _bool(x) and _bool(r())
        elif f == "or":
            x = _bool(x) or _bool(r())
        elif f == "xor":
            x = _bool(x) != _bool(r())
        else:
            x = f(x, r(), pos)
    return x


def _ffmore():
    """Finite fields: rarely used parts, loaded on first use."""
    import _magma_ffmore
    return _magma_ffmore


def _made():
    """The module of what the constructors make: quotients, abelian groups and ideals (_MADE)."""
    import _magma_constructors
    return _magma_constructors


def _add(a, b, pos=None, op="+"):
    if type(a) is int and type(b) is int:
        return a + b
    if _MADE and (isinstance(a, _MADE) or isinstance(b, _MADE)):
        return _made().binary(op, a, b, pos)
    if _fun_matrices(a, b):
        return _ratfun().matrix_binary(op, a, b, pos)
    if isinstance(a, _MFunRatElt) or isinstance(b, _MFunRatElt):
        return _fun_binary(op, a, b, pos)
    if isinstance(a, _MMPoly) or isinstance(b, _MMPoly):
        return _MMPoly.binary("+", a, b, pos)
    if isinstance(a, _MATRICES) != isinstance(b, _MATRICES):
        r = _matalg().beside_scalar(op, a, b, pos)
        if r is not None:
            return r
    if isinstance(a, _MAnalytic) or isinstance(b, _MAnalytic):
        return _analytic_binary("+", a, b)
    _arith(op, (a, b), pos)
    if isinstance(a, _MFFPoly) or isinstance(b, _MFFPoly):
        return _ffpoly_op("+", a, b, pos)
    if isinstance(a, _FFLIN) or isinstance(b, _FFLIN):
        return _ffmat_op("+", a, b, pos)
    a, b = _zq_pair(a, b)
    a, b = _ff_operands(a, b, "+", pos)
    try:
        return _mod_result(a + b, "+", a, b)
    except TypeError:
        raise _bad_types(op, (a, b), pos)


def _sub(a, b, pos=None, op="-"):
    if type(a) is int and type(b) is int:
        return a - b
    if _MADE and (isinstance(a, _MADE) or isinstance(b, _MADE)):
        return _made().binary(op, a, b, pos)
    if _fun_matrices(a, b):
        return _ratfun().matrix_binary(op, a, b, pos)
    if isinstance(a, _MFunRatElt) or isinstance(b, _MFunRatElt):
        return _fun_binary(op, a, b, pos)
    if isinstance(a, _MMPoly) or isinstance(b, _MMPoly):
        return _MMPoly.binary("-", a, b, pos)
    if isinstance(a, _MATRICES) != isinstance(b, _MATRICES):
        r = _matalg().beside_scalar(op, a, b, pos)
        if r is not None:
            return r
    if isinstance(a, _MAnalytic) or isinstance(b, _MAnalytic):
        return _analytic_binary("-", a, b)
    _arith(op, (a, b), pos)
    if isinstance(a, _MFFPoly) or isinstance(b, _MFFPoly):
        return _ffpoly_op("-", a, b, pos)
    if isinstance(a, _FFLIN) or isinstance(b, _FFLIN):
        return _ffmat_op("-", a, b, pos)
    a, b = _zq_pair(a, b)
    a, b = _ff_operands(a, b, "-", pos)
    try:
        return _mod_result(a - b, "-", a, b)
    except TypeError:
        raise _bad_types(op, (a, b), pos)


def _mul(a, b, pos=None, op="*"):
    if type(a) is int and type(b) is int:
        return a * b
    if _MADE and (isinstance(a, _MADE) or isinstance(b, _MADE)):
        return _made().binary(op, a, b, pos)
    a, b = _cyc_value(a), _cyc_value(b)
    if isinstance(a, _MPerm) and isinstance(b, _MPerm) and not _same_degree(a, b):
        raise MagmaError("Arguments are not compatible\nArgument types given: GrpPermElt, GrpPermElt", "'%s'" % op, True, pos)
    if type(a) is str and type(b) is str:
        return a + b  # Magma's * joins strings
    if _fun_matrices(a, b):
        return _ratfun().matrix_binary(op, a, b, pos)
    if isinstance(a, _MFunRatElt) or isinstance(b, _MFunRatElt):
        return _fun_binary(op, a, b, pos)
    if isinstance(a, _MMPoly) or isinstance(b, _MMPoly):
        return _MMPoly.binary("*", a, b, pos)
    if isinstance(a, _MATRICES) != isinstance(b, _MATRICES):
        r = _matalg().beside_scalar(op, a, b, pos)
        if r is not None:
            return r
    if isinstance(a, _MATRIX_VALUES) != isinstance(b, _MATRIX_VALUES):
        r = _scaled(a, b, pos, op)
        if r is not None:
            return r
    if isinstance(a, _MAnalytic) or isinstance(b, _MAnalytic):
        return _analytic_binary("*", a, b)
    _arith(op, (a, b), pos)
    if isinstance(a, _MFFPoly) or isinstance(b, _MFFPoly):
        return _ffpoly_op("*", a, b, pos)
    if isinstance(a, _FFLIN) or isinstance(b, _FFLIN):
        return _ffmat_op("*", a, b, pos)
    a, b = _zq_pair(a, b)
    a, b = _ff_operands(a, b, "*", pos)
    try:
        return _mod_result(a * b, "*", a, b)
    except TypeError:
        raise _bad_types(op, (a, b), pos)


def _uplus(a, pos=None):
    """+a: numbers and the elements of structures (matrices too)."""
    if isinstance(a, _MFunRatElt):
        return a
    if _eq_kind(a) != "elt":
        raise _bad_types("+", (a,), pos)
    return a


def _neg(a, pos=None):
    if type(a) is int:
        return -a
    if isinstance(a, _MFunRatElt):
        return _fun_unary("-", a, pos)
    _arith("-", (a,), pos)
    try:
        return _mod_result(-a, "-", a)
    except TypeError:
        raise _bad_types("-", (a,), pos)


def _by_zero(e, op, pos):
    """A division by zero below an operator (a Python ZeroDivisionError, or
    a bare "Division by zero"), said as Magma 2.18-5 says it: "Runtime error
    in '/': Division by zero" at the operator."""
    if isinstance(e, ZeroDivisionError):
        return MagmaError("Division by zero", "'%s'" % op, True, pos)
    if e.where is None and str(e) == "Division by zero":
        e.where, e.pos = "'%s'" % op, e.pos or pos
    return e


def _div(a, b, pos=None, op="/"):
    if _int(a) and _int(b):
        if b == 0:
            raise MagmaError("Division by zero", "'%s'" % op, True, pos)
        return _intdiv(a, b)
    if _MADE and (isinstance(a, _MADE) or isinstance(b, _MADE)):
        return _made().binary(op, a, b, pos)
    try:
        return _div1(a, b, pos, op)
    except (ZeroDivisionError, MagmaError) as e:
        raise _by_zero(e, op, pos)


def _div1(a, b, pos, op):
    a, b = _cyc_value(a), _cyc_value(b)
    if isinstance(a, _MPerm) or isinstance(b, _MPerm):
        # (x / y is x * y^-1, as Magma's; with anything else, its Bad argument types)
        if not (isinstance(a, _MPerm) and isinstance(b, _MPerm)):
            raise _bad_types(op, (a, b), pos)
        if not _same_degree(a, b):
            raise MagmaError("Arguments are not compatible\nArgument types given: GrpPermElt, GrpPermElt", "'%s'" % op[:1], True, pos)
        return a * b._inverse()
    if _is_perm_group(a) or _is_perm_group(b):
        if _is_perm_group(a) and _is_perm_group(b):
            raise MagmaError("a quotient of permutation groups is not supported yet", "'%s'" % op, True, pos)
        raise _bad_types(op, (a, b), pos)
    if _fun_matrices(a, b):
        return _ratfun().matrix_binary(op, a, b, pos)
    if isinstance(a, _MFunRatElt) or isinstance(b, _MFunRatElt):
        return _fun_binary(op, a, b, pos)
    if isinstance(a, _MMPoly) or isinstance(b, _MMPoly):
        return _MMPoly.binary("/", a, b, pos)
    if op == "/:=" and isinstance(b, _MATRICES):
        r = _matalg().over_matrix(a, b, op, pos)
        if r is not None:
            return r
        if isinstance(a, (MReal, _MComplex)):
            raise MagmaError("a real or complex number /:= a matrix is not supported yet", "'%s'" % op, True, pos)
    if isinstance(a, _MATRICES) != isinstance(b, _MATRICES):
        r = _matalg().beside_scalar(op, a, b, pos)
        if r is not None:
            return r
    if isinstance(a, _MAnalytic) or isinstance(b, _MAnalytic):
        return _analytic_binary("/", a, b)
    if op == "/:=" and (_zq_poly(a) and type(b) is int or _zq_poly(b) and _num(a) and not isinstance(a, bool)):
        # (the quotient stays among the polynomials: only units divide)
        if type(b) is int:
            if b == 0 or b not in (1, -1) and a._ring._base is _sp.ZZ:
                raise MagmaError("Argument 1 is not invertible", "'/:='", True, pos)
        else:
            return _fun_quotient(a, b, pos, op)
    _arith(op, (a, b), pos)
    if isinstance(a, _MFFPoly) or isinstance(b, _MFFPoly):
        return _ffpoly_op(op, a, b, pos)
    if isinstance(a, _FFLIN) or isinstance(b, _FFLIN):
        return _ffmat_op("/", a, b, pos)
    if isinstance(a, _sp.Polynomial) and _num(b) and (b == 0 or b not in (1, -1) and a.parent().base_ring() == _sp.ZZ):
        # over the integers a number divides only if it is a unit, and over a field only if it isn't 0
        raise MagmaError("Argument 1 is not invertible" if op == "/:=" else "Argument 2 is not a unit", "'%s'" % op, True, pos)
    if isinstance(a, _sp.Polynomial) and _num(b) and a.parent().base_ring() == _sp.ZZ:
        # (by a unit, 1 or -1, an integer or a rational (1/1, 3/3): the polynomial in its own ring over the
        # integers, as Magma; Sage's x/1 is over QQ)
        return a if b == 1 else -a
    if isinstance(a, MReal) or isinstance(b, MReal):
        a, b = _real_pair(a, b)
        return a / b
    if _zq_poly(b):
        q = _fun_quotient(a, b, pos, op)
        if q is not None:
            return q
    a, b = _zq_pair(a, b)
    a, b = _ff_operands(a, b, "/", pos)
    return _mod_result(a / b, "/", a, b)


def _idiv(a, b, pos=None):
    if _int(a) and _int(b):
        if b == 0:
            raise MagmaError("Division by zero", "'div'", True, pos)
        return a // b
    if _MADE and (isinstance(a, _MADE) or isinstance(b, _MADE)):
        return _made().binary("div", a, b, pos)
    try:
        return _idiv1(a, b, pos)
    except (ZeroDivisionError, MagmaError) as e:
        raise _by_zero(e, "div", pos)


def _idiv1(a, b, pos):
    if isinstance(a, _MFunRatElt) or isinstance(b, _MFunRatElt):
        raise _bad_types("div", _fun_shown(a, b), pos)
    _no_rationals("div", a, b, pos)
    _arith("div", (a, b), pos)
    if isinstance(a, _MFFPoly) or isinstance(b, _MFFPoly):
        return _ffpoly_op("div", a, b, pos)
    if _zx_by_int(a, b):
        return _zx_floor("div", a, b, pos)
    a, b = _zq_pair(a, b)
    if _zx_by_zx(a, b):
        return _zx_quo_rem(a, b)[0]
    if hasattr(a, "quo_rem"):
        return a.quo_rem(b)[0]
    return a // b


def _mod(a, b, pos=None):
    if _int(a) and _int(b):
        if b == 0:
            raise MagmaError("Division by zero", "'mod'", True, pos)
        return a % b
    if _MADE and (isinstance(a, _MADE) or isinstance(b, _MADE)):
        return _made().binary("mod", a, b, pos)
    try:
        return _mod1(a, b, pos)
    except (ZeroDivisionError, MagmaError) as e:
        raise _by_zero(e, "mod", pos)


def _mod1(a, b, pos):
    if isinstance(a, _MFunRatElt) or isinstance(b, _MFunRatElt):
        raise _bad_types("mod", _fun_shown(a, b), pos)
    _no_rationals("mod", a, b, pos)
    _arith("mod", (a, b), pos)
    if isinstance(a, _MFFPoly) or isinstance(b, _MFFPoly):
        return _ffpoly_op("mod", a, b, pos)
    if _zx_by_int(a, b):
        return _zx_floor("mod", a, b, pos)
    a, b = _zq_pair(a, b)
    if _zx_by_zx(a, b):
        return _zx_quo_rem(a, b)[1]
    if hasattr(a, "quo_rem"):
        return a.quo_rem(b)[1]
    return a % b


def _zx_by_zx(a, b):
    return all(isinstance(x, _sp.Polynomial) and x.parent().base_ring() == _sp.ZZ for x in (a, b))


def _zx_quo_rem(a, b):
    """The quotient and remainder of a by b in Z[x], as Magma 2.18-5 divides
    there: from the top down, each quotient coefficient is the floor of the
    remainder's coefficient over b's leading one, a small coefficient's too
    (-x div 2*x is -1).  The engine divides as Sage, which leaves a
    coefficient smaller than b's leading one alone; where every step is
    exact there is nothing to choose, and its answer is taken."""
    q, r = a.quo_rem(b)
    if r.degree() < b.degree():
        return q, r
    c, d = [int(x) for x in a.list()], [int(x) for x in b.list()]
    n, m = len(c), len(d)
    quo = [0] * (n - m + 1)
    for k in range(n - m, -1, -1):
        t = quo[k] = c[k + m - 1] // d[-1]
        if t:
            c[k:k + m] = [x - t * y for x, y in zip(c[k:k + m], d)]
    P = a.parent()
    return P(quo), P(c)


def _zx_by_int(a, b):
    return isinstance(a, _sp.Polynomial) and _int(b) and a.parent().base_ring() == _sp.ZZ


def _zx_floor(o, a, b, pos):
    """a div b and a mod b, a a polynomial over the integers and b an
    integer: coefficient by coefficient, the quotient the floor, so that a
    remainder is 0 or has b's sign and a = b*(a div b) + (a mod b).
    (Rewritten from public sources: Magma 2.18's printed answers; the floor
    and its mod: D. E. Knuth, The Art of Computer Programming 1, 1.2.4.)"""
    b = int(b)
    if b == 0:
        raise MagmaError("Division by zero", "'%s'" % o, True, pos)
    return a.parent()([int(c) // b if o == "div" else int(c) % b for c in a.list()])


def _pow(a, b, pos=None, op="^"):
    if _MADE and (isinstance(a, _MADE) or isinstance(b, _MADE)):
        return _made().binary(op, a, b, pos)
    if _int(b) and b < 0 and _zq_poly(a):
        return _polyparts().negative_power(a, b, op, pos)
    if _int(b) and b < 0 and (_num(a) or isinstance(a, MReal) or _is_ff(a)):
        if op == "^:=" and _int(a):
            raise MagmaError("Argument 2 (%d) should be >= 0" % b, "'^:='", True, pos)
        if a == 0:
            raise MagmaError("Illegal negative power of zero element", "'%s'" % op, True, pos)
    if _int(a) and _int(b):
        if b < 0:
            return _intdiv(1, a ** -b)
        return a ** b
    a, b = _cyc_value(a), _cyc_value(b)
    if _is_perm_group(b):
        if getattr(a, "_marked", False) is True or getattr(b, "_marked", False) is True:
            raise _groups().points_refusal()
        if _int(a) or isinstance(a, (MSeq, MRange, MSet, MTuple)):
            if _int(a) and not 1 <= a <= b.n:
                raise MagmaError("Cannot apply permutation to this object", "'%s'" % op, True, pos)
            import _magma_groups_more
            return _magma_groups_more.orbit(b, a, "'%s'" % op, pos)
        raise MagmaError("a permutation group as an exponent is not supported yet (Orbit(G, x) is)", "'%s'" % op, True, pos)
    if isinstance(b, _MPerm) and (_int(a) or isinstance(a, (MSeq, MRange, MSet, MTuple, MList, str))):
        import _magma_groups_more
        return _magma_groups_more.image(a, b, pos)
    if isinstance(a, _MPerm) and (isinstance(b, bool) or not isinstance(b, (int, _MPerm))):
        raise _bad_types(op, (a, b), pos)  # (g^1.1: Magma's, never a conversion error)
    if isinstance(a, _MPerm) and isinstance(b, _MPerm) and not _same_degree(a, b):
        raise MagmaError("Arguments are not compatible\nArgument types given: GrpPermElt, GrpPermElt", "'%s'" % op, True, pos)
    if _is_perm_group(a) and not isinstance(b, _MPerm):
        raise _bad_types(op, (a, b), pos)
    if type(a) is str and type(b) is int:
        # Magma's s^n repeats a string
        if b < 0:
            raise MagmaError("Argument 2 (%d) should be >= 0" % b, "'%s'" % op, True, pos)
        return a * b
    if isinstance(a, _MFunRatElt):
        return _fun_power(a, b, pos)
    if isinstance(a, _MMPoly) or isinstance(b, _MMPoly):
        return _MMPoly.binary("^", a, b, pos)
    if isinstance(a, _MAnalytic) or isinstance(b, _MAnalytic):
        return _analytic_binary("^", a, b)
    _arith(op, (a, b), pos)
    if isinstance(a, _MFFPoly):
        return _ffpoly_op("^", a, b, pos)
    if isinstance(a, _FFLIN):
        return _ffmat_op("^", a, b, pos)
    if _num(a) and isinstance(b, _Fraction):
        return _rat_pow(a, b, op, pos)
    if isinstance(a, MReal) or isinstance(b, MReal):
        if isinstance(a, MReal) and isinstance(b, int):
            if abs(b) >= 1 << 30:
                raise MagmaError("Argument 2 (%d) is too large" % b, "'%s'" % op, True, pos)
            return a ** b  # (exactly, rounded once)
        if isinstance(b, MReal) and not isinstance(a, MReal):
            a = MReal.of(a, b.prec)  # (in the exponent's field, CORR-C682-1)
        return MReal.of(a) ** b
    if _int(b) and _fun_matrix(a):
        return _ratfun().matrix_power(a, b, op, pos)
    if isinstance(a, _smat.Matrix) and isinstance(b, int) and not isinstance(b, bool) and b < 0 and a._base in (_sa.ZZ, _sa.QQ) \
            and a.nrows() == a.ncols():
        # (a negative power exists only for a unit determinant, over the
        # integers 1 or -1, and stays over the matrix's ring, as Magma's:
        # the inverse below is over the rationals; the correctness review's CORR-CA8-1)
        a._pow_admit(b)
        d = a.det()
        if d == 0 or (a._base is _sa.ZZ and d not in (1, -1)):
            raise MagmaError("Argument 1 is not invertible", "'%s'" % op, True, pos)
        r = a ** b
        if a._base is _sa.ZZ:
            r = _MMatrix(_sa.ZZ, [[int(x) for x in row] for row in r._rows], r.ncols())
        return _mod_result(r, "^", a, b)
    if isinstance(a, _smat.Matrix) and _smat._is_sr(a._base) and _int(b) and b <= 0 and a.nrows() == a.ncols():
        R = _matalg().residues_of(a)
        if R is not None:
            c = _matalg().into_ring(Parent(a), 1) if b == 0 else _matalg().residue_inverse(a, R, op, pos)
            return _mod_result(c ** -b if b else c, "^", a, b)
    if _zq_poly(a) and _int(b) and b >= 2:
        return _zq_power(a, b, op, pos)
    if _zq_poly(a) and _int(b) and b == 1:
        return a  # (no work: f^1 of a large constant would otherwise go through the engine's scaling)
    return _mod_result(a ** b, "^", a, b)


def _poly_admit(need, what):
    """Check the polynomial workspace against both collection and free heap allowances."""
    allow = _COLLECT_MAX * _COLLECT_COST
    if need > allow:
        import _capacity
        err = _memory_error(_memguard.memory_guard(what, need, allow, "one collection"))
        err.capacity = _capacity.capacity()
        raise err
    if need >= _HEAP_CHECK_BYTES:
        _heap_admit(need, what)


def _zq_power(f, e, op, pos):
    """Admit f^e over the integers or rationals before the first square."""
    if not f._c:
        return f
    d = f.degree() * e
    if d > _COLLECT_MAX:
        raise _collect_refusal("A polynomial of degree more than %d", pos)

    # Bound the coefficients of L*f, L the lcm of the denominators, without
    # making them: n/d becomes n*(L/d), of at most bits(n) + bits(L) bits.
    # Each result numerator is a sum of at most terms**e products, and the
    # common denominator divides L**e.
    terms, nbits, L = 0, 0, 1
    for c in f._c:
        if c:
            terms += 1
            nbits = max(nbits, abs(c.numerator).bit_length())
            q = c.denominator
            if L % q:
                L = L // _math.gcd(L, q) * q
    if L > 1:  # With integral coefficients, clearing costs no extra bits.
        nbits += L.bit_length()
    bits = e * (nbits + (terms - 1).bit_length() + 1)
    if terms == 1 and f._c[-1] in (1, -1):
        bits = 1  # +/- x^k stays a signed unit times a power of x

    # The dense list and its integers live on the host heap. Allow for
    # intermediate squares, hex transfers and engine workspace too. On
    # Node 24 (256 MiB heap), (x+1)^2048 peaked 41 MiB above load for
    # 1.5 MiB of bounded coefficients (27x), ^4095 about 49 MiB for 6.
    need = 32 * (d + 1) * (8 + (bits + 7) // 8)
    _poly_admit(need, "A polynomial power of degree %d" % d)
    if terms == 1:
        # No convolution (or final unused square) even for a large constant.
        return f._make([0] * d + [f._c[-1] ** e])
    return f ** e


def _rat_pow(a, b, op, pos):
    """a^b for a rational exponent b, an integral one too: a real, as
    Magma's (2^(8/2) is 16.000..., (-8)^(1/3) is -2.000...; checked against
    Magma, CORR-765-1)."""
    p, q = int(b._numerator), int(b._denominator)
    if q == 1:
        return MReal.of(a) ** p
    if a == 0:
        if p < 0:
            raise MagmaError("Illegal negative power of zero element", "'%s'" % op, True, pos)
        return MReal.of(0)
    if a < 0 and q % 2 == 0:
        raise MagmaError("an even root of a negative number is not supported yet", "'%s'" % op, True, pos)
    # Magma rounds the base and its q-th root in the default field
    # before the integer power, including for negative p.
    _admit_real_parts(p, q)
    x = MReal.of(abs(a))
    if q == 2:
        r = _rsqrt(x)
    else:
        g = x.prec + 10
        r = MReal.of(MReal.of(x, g) ** MReal.of(_Fraction(1, q), g), x.prec)
    return (-r if a < 0 else r) ** p


def _is_struct(x):
    """A structure (a ring or field, a polynomial ring, a matrix space)."""
    return isinstance(x, (_IntegerRing, _RationalField, RealField_, _sp.PolynomialRing_, _NFField,
                          _smat.MatrixSpace_, _MFunRat, _MOrderField))


def _is_ring(x):
    """A ring Magma mode constructs: the integers, the rationals, a real field, a residue ring, a finite field,
    a number field or its order, a polynomial ring, a rational function field."""
    return isinstance(x, (_IntegerRing, _RationalField, RealField_, _MResRing, _MFinField, _NFField,
                          _MOrder, _sp.PolynomialRing_, _MFFPolyRing, _MMRing, _MFunRat))


def _struct_cat(x):
    """A structure's category: structures of one category go in one
    sequence, and compare by their defining data."""
    for cls, cat in ((_IntegerRing, "RngInt"), (_RationalField, "FldRat"), (RealField_, "FldRe"),
                     (_sp.PolynomialRing_, "RngUPol"), (_NFField, "FldNum"),
                     (_MOrderField, "FldOrd"),
                     (_smat.MatrixSpace_, "ModMat"), (_MFunRat, "FldFunRat")):
        if isinstance(x, cls):
            return cat
    return None


def _eq_kind(x):
    """What x can be compared with or coerced to: only values of the same
    kind.  "elt": numbers and the elements of structures, whose parents
    decide (_desc, _common); a value of no known kind only meets its own
    type."""
    if isinstance(x, bool):
        return "bool"
    if isinstance(x, (int, _Fraction, MReal, _MAnalytic)):
        return "elt"
    if isinstance(x, _Cat):
        return "cat"
    if isinstance(x, str):
        return "str"
    if isinstance(x, (MSeq, MRange)):
        return "seq"
    if isinstance(x, MSet):
        return "mset" if x.kind == "multi" else "set"
    if isinstance(x, MTuple):
        return "tup"
    if isinstance(x, MRec):
        return "rec"
    if isinstance(x, MMap):
        return "map"
    if _is_struct(x):
        return "struct"
    if _is_perm_group(x):
        return "grp"  # (permutation groups, lib/_magma_groups.py's too: one set or sequence holds any)
    if hasattr(x, "parent"):
        return "elt"
    if isinstance(x, _MFFVec):
        return "vector"  # (a subspace's vectors and the full space's compare)
    return "other " + type(x).__name__


# ---- parents and Magma's coercions between them (checked against Magma
# 2.18 pair by pair: magma-tests/test_stdin_compare.m)

_BASES = ("Z", "Q", "R")


def _base(b):
    return "Z" if b == _sp.ZZ else "Q" if b == _sp.QQ else None


def _desc(x):
    """The parent of an element, as the coercion rules see it: ("Z",),
    ("Q",), ("R",), ("ZX",)/("QX",) (polynomials over Z or Q), ("NF", id)
    (a number field), ("Mat", rows, columns, base), ("Str",), ("Bool",);
    None for a value that is not an element."""
    if isinstance(x, bool):
        return ("Bool",)
    if isinstance(x, _Cat):
        return None
    if isinstance(x, str):
        return ("Str",)
    if isinstance(x, int):
        return ("Z",)
    if isinstance(x, _Fraction):
        return ("Q",)
    if isinstance(x, MReal):
        return ("R",)
    if isinstance(x, _sp.Polynomial):
        b = _base(x.parent().base_ring())
        return ("ZX",) if b == "Z" else ("QX",) if b == "Q" else ("poly", id(x.parent()))
    if isinstance(x, _NFElt):
        return ("NF", id(x.parent()))
    if isinstance(x, _smat.Matrix):
        return ("Mat", x.nrows(), x.ncols(), _base(x.base_ring()))
    if isinstance(x, _MAnalytic):
        return ("analytic",)
    if _eq_kind(x) == "elt":
        # (a matrix group's element: also its size and field, lib/_magma_matgroups.py)
        return getattr(x, "_magma_desc", None) or ("elt", type(x).__name__)
    return None


def _udesc(u):
    """The parent descriptor of the elements of the structure u (a
    universe), or None."""
    if u is _ZZ:
        return ("Z",)
    if u is _QQ:
        return ("Q",)
    if isinstance(u, RealField_):
        return ("R",)
    if isinstance(u, _sp.PolynomialRing_):
        b = _base(u.base_ring())
        return ("ZX",) if b == "Z" else ("QX",) if b == "Q" else None
    if isinstance(u, _NFField):
        return ("NF", id(u))
    if isinstance(u, _smat.MatrixSpace_):
        return ("Mat", u.nrows(), u.ncols(), _base(u.base_ring()))
    return None


def _common(d, e):
    """Whether elements with parents d and e meet in a structure Magma's
    coercions reach: None if they do, else Magma's error, "B" (bad argument
    types), "C" (not compatible) or "G" (incompatible degrees)."""
    if d == e:
        return None
    if any(p[0] == "NF" and p[1] in _CYC_IDS for p in (d, e)):
        # (a cyclotomic field's elements with integers and rationals; with
        # another cyclotomic field's Magma finds a larger one, with others
        # its errors not modelled: refused)
        if d[0] in ("Z", "Q") or e[0] in ("Z", "Q"):
            return None
        raise MagmaError("a cyclotomic field's elements together with these other values are not supported yet")
    for p, q in ((d, e), (e, d)):
        a, b = p[0], q[0]
        # Let element equality perform the same parent coercion inside
        # sequences and membership tests as it does for a scalar.
        if a == "analytic" and b in ("Z", "Q", "R", "elt"):
            return None
        if a in _BASES and b in _BASES:
            return None
        if a in _BASES and b == "ZX":
            return None if a != "Q" else "B"
        if a in _BASES and b == "QX":
            return None
        if a in ("ZX", "QX") and b in ("ZX", "QX"):
            return None
        if a in ("Z", "Q") and b == "NF":
            return None
        if a == "NF" and b == "NF":
            return "C"
        if b == "Mat":
            n, m = q[1], q[2]
            if a == "Mat":
                if (p[1], p[2]) == (n, m):
                    return None
                return "C" if p[1] == p[2] and n == m else "G"
            if n != m:
                return "B"
            if a in _BASES or a in ("QX", "NF"):
                return None
            if a == "ZX":
                return None if q[3] == "Z" else "B"
    return "B"


def _scalar(x):
    """x as a number, if it is one (a constant polynomial, a rational
    element of a number field), else None."""
    if isinstance(x, (int, _Fraction, MReal)) and not isinstance(x, bool):
        return x
    if isinstance(x, _sp.Polynomial):
        c = list(x.list())
        return (_m_num(c[0]) if c else 0) if len(c) <= 1 else None
    if isinstance(x, _NFElt):
        c = list(x.list())
        return _m_num(c[0]) if all(v == 0 for v in c[1:]) else None
    return None


def _num_eq(a, b):
    if isinstance(a, MReal) or isinstance(b, MReal):
        a, b = _real_pair(a, b)
        return a == b
    return a == b


def _real_pair(a, b):
    """A real and a number: the number coerced into the real's own field,
    as Magma does (not at the default precision, CORR-C682-1)."""
    if isinstance(a, MReal) and not isinstance(b, MReal):
        return a, MReal.of(b, a.prec)
    if isinstance(b, MReal) and not isinstance(a, MReal):
        return MReal.of(a, b.prec), b
    if isinstance(a, MReal) and isinstance(b, MReal) and a.prec != b.prec:
        p = min(a.prec, b.prec)  # (two reals meet at the lower precision)
        return MReal.of(a, p), MReal.of(b, p)
    return a, b


def _elt_eq(a, b):
    """Equality of elements whose parents meet (_common)."""
    m = a if isinstance(a, _smat.Matrix) else b if isinstance(b, _smat.Matrix) else None
    if m is not None:
        o = b if m is a else a
        if isinstance(o, _smat.Matrix):
            return m == o
        # a scalar matrix equals its scalar
        s = _scalar(o)
        if s is None:
            return False
        rows = [list(r) for r in m.rows()]
        n = len(rows)
        return all(_num_eq(_m_num(rows[i][j]), s if i == j else 0) for i in range(n) for j in range(n))
    if isinstance(a, _sp.Polynomial) and isinstance(b, _sp.Polynomial):
        # one univariate ring coerces into the other, generator to generator
        return list(a.list()) == list(b.list())
    if isinstance(a, _sp.Polynomial) or isinstance(b, _sp.Polynomial):
        sa, sb = _scalar(a), _scalar(b)
        return sa is not None and sb is not None and _num_eq(sa, sb)
    if isinstance(a, MReal) or isinstance(b, MReal):
        sa, sb = _scalar(a), _scalar(b)
        return sa is not None and sb is not None and _num_eq(sa, sb)
    return a == b


def _incompatible(code, op, a, b, pos):
    if code == "C":
        return MagmaError("Arguments are not compatible\nArgument types given: %s, %s" % (_ext_type(a), _ext_type(b)),
                          "'%s'" % op, True, pos)
    if code == "G":
        return MagmaError("Arguments have incompatible degrees", "'%s'" % op, True, pos)
    return _bad_types(op, (a, b), pos)


def _struct_eq(a, b, op, pos):
    """Equality of structures: by category and defining data, as Magma."""
    if isinstance(a, _MOrderField):
        a = a.K
    if isinstance(b, _MOrderField):
        b = b.K
    ca, cb = _struct_cat(a), _struct_cat(b)
    if a is b:
        return True
    if ca == cb:
        if ca == "FldRe":
            return a.prec == b.prec
        if ca == "RngUPol":
            if _base(a.base_ring()) == _base(b.base_ring()):
                return True
            raise _incompatible("C", op, a, b, pos)
        if ca == "ModMat":
            if (a.nrows(), a.ncols(), _base(a.base_ring())) == (b.nrows(), b.ncols(), _base(b.base_ring())) and (
                    getattr(a, "_magma_ring", None) == getattr(b, "_magma_ring", None)):
                return True
            raise _incompatible("C", op, a, b, pos)
        if ca == "FldNum" and getattr(a, "_quadratic", False) and getattr(b, "_quadratic", False):
            # (QuadraticField(5) eq QuadraticField(45): Magma's quadratic
            # fields are the same field for the same squarefree part)
            return list(a._f) == list(b._f)
        return False  # number fields made apart differ
    if {ca, cb} in ({"RngInt", "FldRat"}, {"FldRat", "FldNum"}):
        return False
    raise _bad_types(op, (a, b), pos)


def _is_curve(x):
    """An elliptic curve over the rationals, or a curve ChangeRing made over a finite field (lib/_magma_classes.py)."""
    return isinstance(x, _ECurveQ) or getattr(type(x), "_lazy_magma_type", None) in ("CrvEll", "CrvPln")


def _resolved(x):
    """A forward's cell, once its definition filled it, stands for that function (G := F; after F is defined, G is F)."""
    c = x.cell if isinstance(x, _CellCall) else x
    return c.value if isinstance(c, _Cell) and c.value is not None else x


def _ff_clash(F, K):
    """Distinct presentations of the same order have no implicit identification."""
    return F is not K and F.q == K.q and (F.tower_base is not None or K.tower_base is not None)


def _ff_ancestor(F, K):
    """In an explicit tower every proper step decreases the degree."""
    while K.n > F.n and K.tower_base is not None:
        K = K.tower_base
    return F is K


def _ff_unrelated(F, K):
    """A non-prime field can meet an explicit tower only along its own chain."""
    if F.tower_base is None and K.tower_base is None:
        return False
    if F.n > K.n:
        F, K = K, F
    return F.n > 1 and F.p == K.p and not _ff_ancestor(F, K)


def _ff_conflict(fields):
    # Keep the largest parent per characteristic. Every other non-prime
    # parent must be on its chain if any presentation is explicit.
    largest = {}
    for F in fields:
        K = largest.get(F.p)
        if K is None or K.n < F.n:
            largest[F.p] = F
    for F in fields:
        K = largest[F.p]
        if _ff_unrelated(F, K):
            return K, F
    return None


def _ff_universe_clash(a, b, op, pos):
    """Check each tuple coordinate before a length or earlier value can decide
    equality. Empty inner collections can leave the field to a later row."""
    nodes, fields, _, _ = _ff_nest_scan([a, b], {}, universes=True)
    if nodes > _COLLECT_MAX:
        # Keep the set operation's existing admission error (_ff_norm).
        what = "a set operation" if isinstance(a, MSet) else "checking the universes"
        raise MagmaError("%s of collections this large is not supported yet" % what, "'%s'" % op, True, pos)
    return any(_ff_conflict(slot.values()) for slot in fields.values() if len(slot) > 1)


def _eq(a, b, pos=None, op="eq"):
    a, b = _resolved(a), _resolved(b)
    if isinstance(a, _MAnalytic) or isinstance(b, _MAnalytic):
        return _analytic_binary("eq", a, b)
    if isinstance(a, _MAnalyticRing) and isinstance(b, _MAnalyticRing):
        if a is b:
            return True
        if isinstance(a, _MSeriesRing) and isinstance(b, _MSeriesRing):
            if a.laurent != b.laurent or Characteristic(a) != Characteristic(b):
                return False
        raise _AnalyticRefusal("comparison of distinct series or complex parents is not supported yet")
    if isinstance(a, _AssocBase) or isinstance(b, _AssocBase):
        raise _bad_types(op, (a, b), pos)
    if _MADE and (isinstance(a, (MSeq, MRange)) and isinstance(b, (MSeq, MRange)) or isinstance(a, MSet) and isinstance(b, MSet)):
        a, b, _ = _made().common_operands(a, b, op, pos)
    if isinstance(a, _AbGroup) and isinstance(b, _AbGroup):
        if a is b:
            return True
        # Finite subgroups in one ambient group coincide iff one contains
        # the other's generators and their orders agree.
        common, _ = a._common_ambient(b)
        if common is None:
            raise MagmaError("Could not find a covering module", "'%s'" % op, True, pos)
        if a._magma_card() != b._magma_card():
            return False
        return common is a or common is b or all(b._magma_contains(x) for x in a.images)
    if isinstance(a, _MFinField) and isinstance(b, _MFinField) and _ff_clash(a, b):
        raise _FFRefusal("Arguments have no covering field", "'%s'" % op, True, pos)
    for x, y in ((a, b), (b, a)):
        if isinstance(x, _MMPoly):
            return x.p == x.R._magma_coerce(y).p
        if isinstance(x, (_MMRing, _MMIdeal)):
            # Matching presentations prove equality. Different generators
            # need not mean different ideals.
            if isinstance(x, _MMIdeal) and isinstance(y, _MMIdeal) and x.R is y.R and x.gens == y.gens:
                return True
            if x is y:
                return True
            raise _MMRefusal("comparison of these polynomial rings or ideals is not supported yet", "'%s'" % op, True, pos)
        if hasattr(type(x), "_magma_binary"):
            return x._magma_binary("eq", a, b, pos)
        if isinstance(x, _sfrac.QuotientElement):
            a, b = _made().quotient_operand(op, a, b, pos)
            return a == b
        if isinstance(x, _AbElt):
            if not isinstance(y, _AbElt):
                raise _bad_types(op, (a, b), pos)  # (0 too)
            if x.A is not y.A and x.A._common_ambient(y.A)[0] is None:
                raise MagmaError("Arguments are not compatible\nArgument types given: GrpAbElt, GrpAbElt", "'%s'" % op, True, pos)
            return x == y
        if isinstance(x, _MCoeffPolyRing):
            if isinstance(y, _MCoeffPolyRing):
                return x is y
            raise MagmaError("comparison with this polynomial ring is not supported yet", "'%s'" % op, True, pos)
        if isinstance(x, _MCoeffPoly):
            if x.R._accepts(y):
                return x == x.R._magma_coerce(y)
            raise MagmaError("comparison with this polynomial is not supported yet", "'%s'" % op, True, pos)
    if _fun_matrices(a, b):
        return _ratfun().matrix_equal(a, b, op, pos)
    if isinstance(a, _MFunRatElt) or isinstance(b, _MFunRatElt):
        return _fun_equal(a, b, pos, op)
    if _cyc_elt(a) or _cyc_elt(b):
        _cyc_check(op, a, b, pos)
    if isinstance(a, _MModSpace) or isinstance(b, _MModSpace):
        return _more().modules_equal(a, b, op, pos)
    if _is_rational_point(a) and _is_rational_point(b):
        return _key(a) == _key(b)  # (by the coordinates, also of points of two curves, as Magma's)
    if _POINTS and isinstance(a, _POINTS) and isinstance(b, _POINTS) and a.E.F is not b.E.F:
        if isinstance(a.E.F, _MNumberField) or isinstance(b.E.F, _MNumberField):
            raise _Refusal("%s for points over two fields is not supported yet" % op, "'%s'" % op, True, pos)
        raise MagmaError("Arguments are not compatible\nArgument types given: PtEll[FldFin], PtEll[FldFin]", "'%s'" % op, True, pos)
    if _is_curve(a) and _is_curve(b) and type(a) is not type(b):
        # (curves over two fields, or of two kinds: never equal, as Magma's, which says false, not an error)
        return False
    pg = (_MSymGroup, _MDihedralGroup)
    if isinstance(a, pg) and isinstance(b, pg):
        if getattr(a, "_marked", False) or getattr(b, "_marked", False):
            return a == b
        # (permutation groups: of two degrees Magma's error; DihedralGroup(3)
        # is Sym(3), another dihedral group not Sym(n), as Magma's)
        if a.n != b.n:
            raise MagmaError("Could not find a covering group", "'%s'" % op, True, pos)
        return type(a) is type(b) or a.n == 3
    if isinstance(a, _MSubspace) or isinstance(b, _MSubspace):
        return _subspace_eq(a, b, op, pos)
    if isinstance(a, _MVectorSpace) or isinstance(b, _MVectorSpace):
        # (full vector spaces: equal of one ring and degree; another is
        # Magma's error, which names both ModTupRng when the rings differ)
        if not (isinstance(a, _MVectorSpace) and isinstance(b, _MVectorSpace)):
            raise _bad_types(op, (a, b), pos)
        if a.base is b.base and a.n == b.n:
            return True
        names = (_ext_type(a), _ext_type(b)) if a.base is b.base else tuple("ModTupRng[%s]" % _ring_cat(x.base) for x in (a, b))
        raise MagmaError("Arguments are not compatible\nArgument types given: %s, %s" % names, "'%s'" % op, True, pos)
    if isinstance(a, (_MFFPoly, _MFFPolyRing)) or isinstance(b, (_MFFPoly, _MFFPolyRing)):
        return _ffpoly_eq(a, b, op, pos)
    if isinstance(a, _FFLINALL) or isinstance(b, _FFLINALL):
        return _ffmat_eq(a, b, op, pos)
    if _is_perm_group(a) and _is_perm_group(b):
        _groups().same_points(a, b)
        if a._n != b._n:
            raise MagmaError("Could not find a covering group", "'%s'" % op, True, pos)
        return _groups().equal(a, b)
    if isinstance(a, _MPerm) != isinstance(b, _MPerm):
        raise _bad_types(op, (a, b), pos)
    if isinstance(a, (MSeq, MSet)) and isinstance(b, (MSeq, MRange, MSet)) and (_groups_in(a) or _groups_in(b)) \
            and isinstance(a, MSet) == isinstance(b, MSet):
        # (collections over permutation groups of two degrees, or a group and something else: Magma's error, empty
        # ones too)
        _groups().pair_universe(a, b, "Incompatible sequences" if isinstance(a, MSeq) else "Arguments 1 and 2 have incompatible universal sets"
                                if a.kind == "set" else "Arguments 1 and 2 have incompatible universes", op, pos)
    for x, y in ((a, b), (b, a)):
        if isinstance(x, (_MVector, _MPerm)):
            return x._magma_eq(y, op)
    if isinstance(a, _MResElt) or isinstance(b, _MResElt):
        # (a residue meets its own ring's residues and the integers)
        x, y = (a, b) if isinstance(a, _MResElt) else (b, a)
        return x._magma_eq(y, op)
    if isinstance(a, MRecFormat) or isinstance(b, MRecFormat):
        # Magma has no equality of record formats
        raise MagmaError("Bad argument types\nArgument types given: %s, %s" % (_type_of(a), _type_of(b)), "'%s'" % op, True, pos)
    if _is_ff(a) and isinstance(b, _smat.Matrix) or _is_ff(b) and isinstance(a, _smat.Matrix):
        r = _matalg().scalar_eq(*(a, b) if _is_ff(a) else (b, a))  # (K!1 eq IdentityMatrix(Integers(), 2) is true)
        if r is not None:
            return r
    if isinstance(a, _smat.Matrix) and _smat._is_sr(a._base) or isinstance(b, _smat.Matrix) and _smat._is_sr(b._base):
        r = _matalg().residue_eq(a, b, op, pos)
        if r is not None:
            return r
    if _ff_check(op, a, b, pos):
        return _ff_eq(a, b, op, pos)
    da, db = _desc(a), _desc(b)
    if da is not None and db is not None:
        code = _common(da, db)
        if code:
            raise _incompatible(code, op, a, b, pos)
        return _elt_eq(a, b)
    ka, kb = _eq_kind(a), _eq_kind(b)
    if ka != kb:
        # 1 eq "1", [1] eq 1, {1} eq {* 1 *}, 1 eq Integers(): Magma's error
        raise _bad_types(op, (a, b), pos)
    if ka == "rec":
        # Magma has no equality of records, not even r eq r
        raise _bad_types(op, (a, b), pos)
    if ka == "struct":
        return _struct_eq(a, b, op, pos)
    if ka == "map":
        if a is b:
            return True
        if isinstance(a, _MCoercionMap) and isinstance(b, _MCoercionMap):
            # (two coercion maps are equal when their domains and codomains are, as Magma's; with another map, Magma
            # can't test it)
            return a == b
        raise MagmaError("Cannot test equality for those maps", "'%s'" % op, True, pos)
    if ka == "tup":
        # tuples of one length whose entries compare
        apart = MagmaError("Arguments are not compatible\nArgument types given: Tup, Tup", "'%s'" % op, True, pos)
        mats = [isinstance(x, _MFFMat) or isinstance(y, _MFFMat) for x, y in zip(a, b)]
        if len(a) != len(b) or any(_eq_kind(x) != _eq_kind(y) and not isinstance(x, (_MMPoly, _MFunRatElt)) and not mat
                                   and not isinstance(y, (_MMPoly, _MFunRatElt)) for x, y, mat in zip(a, b, mats)):
            raise apart
        if any(mats) and not _matalg().slots_equal(a, b, mats, apart):
            return False
        return all(_eq(x, y) for x, y, mat in zip(a, b, mats) if not mat)
    if ka == "seq" and all(isinstance(s, MRange) or len(s) for s in (a, b)) and any(
            not isinstance(s, MRange) and isinstance(s[0], (_SubgroupData, _SubgroupRecord)) for s in (a, b)):
        raise _Refusal("No equality algorithm for sequence elements", "'%s'" % op, True, pos)
    if ka in ("seq", "set", "mset"):
        a, b = _in_plane(a, b)
        _points_pair(a, b, op, pos)
    if ka in ("seq", "set", "mset") and _ff_universe_clash(a, b, op, pos):
        msg = {"seq": "Incompatible sequences", "set": "Arguments 1 and 2 have incompatible universal sets",
               "mset": "Arguments 1 and 2 have incompatible universes"}[ka]
        raise _FFRefusal(msg, "'%s'" % op, True, pos)
    if ka in ("seq", "set", "mset"):
        # Collections of integers (or of matrices over another ring) also
        # compare in the matrix algebra.
        U = _common_algebra(a, b)
        if U is not None:
            return _matalg().equal(ka, a, b, U)
        u, v = _fixed_universe(a), _fixed_universe(b)
        if (u is not v or u is None) and len(a) and len(b) if not isinstance(a, MRange) and not isinstance(b, MRange) else u is not v:
            r = _more().equal(ka, a, b, op, pos)
            if r is not None:
                return r
    if ka == "seq":
        if isinstance(a, MRange) and isinstance(b, MRange):
            return a == b  # (never walked, and of any length)
        if len(a) and len(b) and not (isinstance(a[0], _MMPoly) or isinstance(b[0], _MMPoly)):
            # (the first defined elements: [undef, 1] eq [1] is false)
            x, y = (s[0] if isinstance(s, MRange) or s[0] is not _UNDEF else _first_defined(s) for s in (a, b))
            d, e = _desc(x), _desc(y)
            if _is_ff(x) and _is_ff(y):
                # (two fields of one characteristic meet, whatever holds their elements here)
                apart = _ffwrap(x.parent()).p != _ffwrap(y.parent()).p
            else:
                apart = (d is None) != (e is None) or (d is not None and _common(d, e)) or (d is None and _eq_kind(x) != _eq_kind(y))
            if apart:
                raise MagmaError("Incompatible sequences", "'%s'" % op, True, pos)
            if isinstance(x, _sfrac.PrincipalIdeal) and x.ring() is not _sp.ZZ:
                raise MagmaError("No equality algorithm for sequence elements", "'%s'" % op, True, pos)
        return len(a) == len(b) and all(_cmpeq(x, y) for x, y in zip(a, b))
    if _is_err(a) or _is_err(b):
        raise _bad_types(op, (a, b), pos)
    if ka in ("set", "mset") and isinstance(a, MSet) and isinstance(b, MSet):
        a, b = _ff_sets(a, b, op, pos, "Arguments 1 and 2 have incompatible univers" + ("es" if a.kind == b.kind == "indexed" else "al sets"))
    return a == b


def _ne(a, b, pos=None):
    return not _eq(a, b, pos, "ne")


def _order(a, b, op, pos):
    """-1, 0 or 1: a against b, where Magma orders them (numbers with
    numbers, strings, booleans, sequences lexicographically, tuples of one
    length, Integers() with itself); Magma's error where it has none.  The
    orders Magma has on polynomials and matrices are not modelled: refused."""
    if _MADE and (isinstance(a, _MADE) or isinstance(b, _MADE)):
        return _made().order(a, b, op, pos)
    if _is_rational_point(a) and _is_rational_point(b):
        raise MagmaError("No comparison algorithm exists for given objects", "'%s'" % op, True, pos)
    if any(isinstance(x, (_MFFPoly, _MFFPolyRing, _MCoeffPoly, _MCoeffPolyRing, _MMPoly, _MMRing, _MMIdeal) + _FFLINALL) for x in (a, b)):
        raise MagmaError("ordering of polynomials and matrices is not supported yet", "'%s'" % op, True, pos)
    if _is_ff(a) and _is_ff(b) and _ff_unrelated(_ffwrap(a.parent()), _ffwrap(b.parent())):
        raise _incompatible("C", op, a, b, pos)
    if isinstance(a, _MResElt):
        return a._magma_cmp(b, op)
    if isinstance(b, _MResElt):
        return -b._magma_cmp(a, op)
    da, db = _desc(a), _desc(b)
    num = ("Z", "Q", "R")
    if da is not None and db is not None and da[0] in num and db[0] in num:
        fa, fb = _real_pair(a, b)
        return (fa > fb) - (fa < fb)
    if da == db == ("Str",) or da == db == ("Bool",):
        return (a > b) - (a < b)
    if da is not None and db is not None:
        if da[0] == db[0] == "Mat" and (da[1], da[2]) != (db[1], db[2]):
            raise MagmaError("Arguments have incompatible degrees", "'%s'" % op, True, pos)
        code = _common(da, db)
        if code:
            raise _incompatible(code, op, a, b, pos)
        if "NF" in (da[0], db[0]) and "Mat" not in (da[0], db[0]):
            raise MagmaError("No comparison algorithm exists for given objects", "'%s'" % op, True, pos)
        c = _matalg().order(a, b) if isinstance(a, _smat.Matrix) or isinstance(b, _smat.Matrix) else None
        if c is not None:
            return c
        if da[0] == db[0] == "Mat" and (da[1], da[2]) != (db[1], db[2]):
            raise MagmaError("Arguments have incompatible degrees", "'%s'" % op, True, pos)
        raise MagmaError("ordering of polynomials and matrices is not supported yet", "'%s'" % op, True, pos)
    ka, kb = _eq_kind(a), _eq_kind(b)
    if op == "ge" and ka == "tup" and type(b) is int:
        raise _UserError("", "")
    if ka == kb == "seq":
        if _ff_universe_clash(a, b, op, pos):
            raise _FFRefusal("Incompatible sequences", "'%s'" % op, True, pos)
        if len(a) and len(b):
            d, e = _desc(a[0]), _desc(b[0])
            if (d is None) != (e is None) or (d is not None and _common(d, e)):
                raise MagmaError("Incompatible sequences", "'%s'" % op, True, pos)
        for x, y in zip(a, b):
            c = _order(x, y, op, pos)
            if c:
                return c
        return (len(a) > len(b)) - (len(a) < len(b))
    if ka == kb == "tup":
        if len(a) != len(b):
            raise MagmaError("Arguments are not compatible\nArgument types given: Tup, Tup", "'%s'" % op, True, pos)
        for x, y in zip(a, b):
            c = _order(x, y, op, pos)
            if c:
                return c
        return 0
    if ka == kb == "struct" and a is _ZZ and b is _ZZ:
        return 0
    if ka == kb == "struct":
        if _struct_cat(a) == _struct_cat(b):
            if _struct_cat(a) in ("RngUPol", "ModMat") and not _struct_eq_quiet(a, b):
                raise _incompatible("C", op, a, b, pos)
            raise MagmaError("No comparison algorithm exists for given objects", "'%s'" % op, True, pos)
    if ka == kb and ka in ("set", "rec", "map"):
        raise MagmaError("No comparison algorithm exists for given objects", "'%s'" % op, True, pos)
    if _POINTS and isinstance(a, _POINTS) and isinstance(b, _POINTS):
        raise MagmaError("No comparison algorithm exists for given objects", "'%s'" % op, True, pos)
    if ka == kb == "mset":
        raise MagmaError("ordering of multisets is not supported yet", "'%s'" % op, True, pos)
    raise _bad_types(op, (a, b), pos)


def _struct_eq_quiet(a, b):
    try:
        return _struct_eq(a, b, "eq", None)
    except MagmaError:
        return False


def _lt(a, b, pos=None):
    return _order(a, b, "lt", pos) < 0


def _le(a, b, pos=None):
    return _order(a, b, "le", pos) <= 0


def _gt(a, b, pos=None):
    return _order(a, b, "gt", pos) > 0


def _ge(a, b, pos=None):
    return _order(a, b, "ge", pos) >= 0


def _cmpeq(a, b):
    if isinstance(a, _MADE) and isinstance(a, _sfrac.PrincipalIdeal) and a.ring() is not _sp.ZZ:
        return a is b  # (of polynomials, as Magma's; two of the integers by value)
    try:
        return _eq(a, b)
    except (_Refusal, _AnalyticRefusal, MemoryError):
        raise
    except Exception as e:
        if getattr(e, "_memory_refusal", False):
            raise
        full = _engine_full(e)
        if full is not None:
            raise full from None
        # (error objects and arrays have no eq)
        return a is b and _is_err(a) or isinstance(a, _AssocBase) and isinstance(b, _AssocBase) and a.tag is b.tag


def _same(a, b):
    """The operator cmpeq.  In Magma it lifts no rational matrix into a finite field, as eq and membership do: A eq Q
    can be true where A cmpeq Q is false."""
    if (isinstance(a, _MFFMat) and _over_numbers(b) and b.base_ring() is _sa.QQ
            or isinstance(b, _MFFMat) and _over_numbers(a) and a.base_ring() is _sa.QQ):
        return False
    if any(isinstance(x, _MFFPoly) and _zq_poly(y) and y._ring._base is not _sp.ZZ for x, y in ((a, b), (b, a))):
        return False  # (nor a polynomial over the rationals)
    if isinstance(a, MTuple) and isinstance(b, MTuple):
        # (two of one Cartesian product: <1, 2> cmpeq <1/1, 2> is false, though eq says true)
        from _magma_universe import same_slots
        return same_slots(a, b) and _cmpeq(a, b)
    return _cmpeq(a, b)


def _cmpne(a, b):
    return not _same(a, b)


_NOCOERCE = object()


def _universe(s, fixed=False):
    """What decides the universe of the sequence or set s: ("struct", u)
    for one made with a structure ([ Integers() | ]), ("elt", y) for a
    first element y, None when empty.  One element is looked at, not the
    whole collection."""
    # Writes use the fixed universe even when it was inferred (CORR-D689-2).
    u = _fixed_universe(s) if fixed else getattr(s, "universe", None)
    if u is not None and (_is_struct(u) or isinstance(u, (_MVectorSpace, _MSubspace, _MOrder)) or (fixed and isinstance(u, _MAnalyticRing))):
        return ("struct", u)
    if isinstance(s, MRange):
        return ("struct", _ZZ) if fixed else ("elt", s.a)  # (an empty range's a is an integer still)
    if isinstance(s, MSet):
        if len(s.keys):
            return ("elt", s.first())
        wit = getattr(s, "_wit", None)  # (an emptied set's, _remember)
        return ("elt", wit) if wit is not None else None
    if len(s):
        y = s[0] if s[0] is not _UNDEF or not isinstance(s, MSeq) else _first_defined(s)
        if y is not None:
            return ("elt", y)
    sample = getattr(s, "sample", None)
    if sample is None:
        sample = getattr(s, "_wit", None)  # (an empty selection's, CORR-765-2)
    return ("elt", sample) if sample is not None else None


def _witness_elt(s):
    """An element of the universe of the sequence or set s, or None."""
    w = _universe(s)
    if w is not None and isinstance(w[1], _MFunRat):
        return w[1]._magma_coerce(0)
    return w[1] if w is not None and w[0] == "elt" else None


def _rational(x):
    """A rational element of a number field as the number it is (Magma
    coerces such an element by value); anything else unchanged."""
    if isinstance(x, _NFElt):
        v = _scalar(x)
        if v is not None:
            return int(v) if _Fraction(v).denominator == 1 else _Fraction(v)
    return x


def _meets(x, s):
    """Whether x and the elements of the sequence or set s have a common
    universe, as `in` and Index need: None if so, "U" (no valid universe)
    or "N" (records: no equality) if not."""
    w = _universe(s)
    if w is None:
        return None
    y = _witness_elt(s) if isinstance(x, _FFLIN) and w[0] == "struct" else w[1]
    if y is not None and (isinstance(x, _FFLIN) or isinstance(y, _FFLIN)):
        return None if _matalg().ff_compares(x, y) else "U"
    dx = _desc(x)
    if w[0] == "struct":
        u = w[1]
        dy = _udesc(u.K if isinstance(u, (_MOrder, _MOrderField)) else u)
        if dx and dx[0] == "NF" and dy != dx:
            dx = _desc(_rational(x))
    else:
        y = w[1]
        if isinstance(y, MRec):
            return "N"
        dy = _desc(y)
        if dx and dx[0] == "NF" and dy != dx:
            dx = _desc(_rational(x))
        if dy is None:
            # not elements: structures of one category, sets of any kind,
            # maps; sequences whose elements compare
            if dx is not None:
                return "U"
            kx, ky = _eq_kind(x), _eq_kind(y)
            if kx == "struct" and ky == "struct":
                return None if _struct_cat(x) == _struct_cat(y) else "U"
            if {kx, ky} <= {"set", "mset"} or kx == ky == "map":
                return None
            if kx == ky == "tup":
                return None if len(x) == len(y) else "U"
            if kx == ky == "seq":
                try:
                    _eq(x, y)
                except MagmaError as e:
                    if getattr(e, "_memory_refusal", False):
                        raise
                    return "U"
                return None
            return None if kx == ky else "U"
    if dx is None or dy is None:
        return "U"
    if dy == ("Str",) and type(x) is int and x == 1:
        return None  # 1 is the empty string in a universe of strings
    return None if _common(dx, dy) is None else "U"


def _over_algebra(x):
    """Whether x is a collection over a matrix algebra, or a tuple with one, at any depth."""
    todo = [x]
    while todo:
        x = todo.pop()
        if isinstance(x, MTuple):
            todo.extend(y for y in x if isinstance(y, (MSeq, MSet, MTuple)))
        elif isinstance(x, (MSeq, MSet)):
            if _is_matrix_algebra(_fixed_universe(x)):
                return True
            y = _witness_elt(x)
            if isinstance(y, (MSeq, MSet, MTuple)):
                todo.append(y)
    return False


def _in(x, s, pos=None, op="in"):
    if isinstance(s, _AssocBase):
        raise MagmaError("Bad argument types", "'%s'" % op, True, pos)
    if isinstance(x, _sfrac.QuotientElement) and isinstance(s, _sp.PolynomialRing_):
        raise MagmaError("Bad argument types", "'%s'" % op, True, pos)
    if isinstance(x, _sfrac.QuotientElement) and isinstance(s, (MSeq, MRange, MSet)):
        x, s = _made().member_operands(x, s)
    if isinstance(s, _sfrac.PrincipalIdeal) and s.ring() is _sp.ZZ and not _int(x):
        if isinstance(x, _Fraction):
            return x._denominator == 1 and x._numerator in s
        raise MagmaError("membership of a non-integer in an integer ideal is not supported yet", "'%s'" % op, True, pos)
    if isinstance(s, _MATRIX_SPACES):
        return _matalg().in_space(x, s, pos, op)
    if _is_perm_group(s):
        x = _cyc_value(x)  # (a cycle written in a group's context is that permutation: (1, 2) in G; in [(1, 2)] it stays a cycle)
    if isinstance(s, (_MCoeffPoly, _MMPoly, _MMIdeal)):
        raise MagmaError("membership in a polynomial is not supported yet", "'in'", True, pos)
    if isinstance(s, _ECurveQ):
        s = _points_of(s)
    if hasattr(s, "_magma_contains"):
        try:
            return s._magma_contains(x)
        except MagmaError as e:
            if e.pos is None and e.where == "'in'":
                e.pos = pos  # (at the in, as Magma shows it)
                if op == "notin" and (s is _ZZ or s is _QQ or _is_perm_group(s) or isinstance(s, (_MPairUniverse, _MFunRat))):
                    e.where = "'notin'"
            raise
    if isinstance(s, str):
        if isinstance(x, (_MMPoly, _MMRing, _MMIdeal)):
            raise _bad_types(op, (x, s), pos)
        return x in s
    if type(s) is int or isinstance(s, (MTuple, MList, _sp.Polynomial)):
        raise _bad_types(op, (x, s), pos)  # (Magma has no membership in an integer, tuple, list or polynomial)
    P = _points_space(s)
    if P is not None:
        import _magma_curves
        return _magma_curves.member(x, s, P, op, pos)
    if isinstance(x, _MMPoly) and isinstance(s, (MSeq, MRange)) and _coefficient_ring(s) is _ZZ:
        # Membership goes into the sequence's universe. Never reduce its
        # integers modulo the characteristic of the query polynomial.
        p = x.p
        if not p.is_constant():
            return False
        x = p.constant_coefficient()
        if _is_ff(x):
            x = int(x)
    if isinstance(x, _MNFElt) and isinstance(s, (MSeq, MSet)):
        w = _universe(s)
        U = None if w is None else w[1].parent() if isinstance(w[1], _MNFElt) else w[1].K if isinstance(w[1], (_MOrder, _MOrderField)) else w[1]
        if isinstance(U, _NFField) and U is not x.parent():
            x = _rational(x)  # (another field's 7 is the 7 of the collection's)
    if isinstance(s, (MSeq, MRange, MSet)) and _FUN_FIELDS and (_ratfun().holds_functions(x) or _ratfun().holds_functions(s)):
        return _ratfun().member(x, s, op, pos)
    if isinstance(x, (MTuple, MSeq, MRange, MSet)) and isinstance(s, (MSeq, MSet)):
        w = _more().ring_witness(s)
        if w is not None and (_takes_numbers(w) or _takes_numbers(x) or _more().has_residue(x)
                              or _MCoeffPoly and (_coeff_poly_in(w) or _coeff_poly_in(x))):
            try:
                x = _more().number_places(x, w)
            except MagmaError as e:
                return _more().none_equal(x, s, e)
            except _more().Elsewhere:
                return False
            except _more().NoUniverse:
                raise MagmaError("No valid universe containing all elements", "'%s'" % op, True, pos)
    if isinstance(x, _MResElt) and isinstance(s, (MSeq, MSet)) and _is_ff(_more().ring_witness(s)):
        try:
            x = _more().residue_like(x, _more().ring_witness(s))
        except _more().NoUniverse:
            raise MagmaError("No valid universe containing all elements", "'%s'" % op, True, pos)
    if isinstance(s, MSeq) and isinstance(s.universe, _MMRing):
        y = s.universe._magma_coerce(x)
        return any(z is not _UNDEF and y == z for z in s)
    if _MCoeffPoly and isinstance(s, (MSeq, MSet)) and not isinstance(x, (MSeq, MRange, MSet, MTuple)):
        # (among polynomials over a number field or a polynomial ring: x in their ring, y of L[y] in [x] of K[x])
        U = s.universe if isinstance(s.universe, _MCoeffPolyRing) else getattr(_witness_elt(s), "R", None)
        if isinstance(U, _MCoeffPolyRing):
            try:
                y = _more().coeff_poly_into(U, x)
            except MagmaError as e:
                return _more().none_equal(x, s, e)
            if y is _NOCOERCE:
                raise MagmaError("No valid universe containing all elements", "'%s'" % op, True, pos)
            return any(v is not _UNDEF and y == v for v in s)
        U, v = s.universe, _witness_elt(s)
        if isinstance(x, _MCoeffPoly) and isinstance(x.R.base, _NFField) and (
                U is _ZZ or U is _QQ or U is x.R.base or isinstance(U, _sp.PolynomialRing_) or _num(v) or isinstance(v, _sp.Polynomial)
                or isinstance(v, _MNFElt) and v.parent() is x.R.base):
            # (among numbers or polynomials over the rationals: these in x's ring)
            return any(v is not _UNDEF and _more().coeff_poly_into(x.R, v) == x for v in s)
    if _MCoeffPoly and isinstance(x, _MCoeffPoly) and isinstance(x.R.base, _NFField) and isinstance(s, MRange):
        c = _rational(x.cs[0]) if len(x.cs) == 1 else None if x.cs else 0
        return _int(c) and _in_range(c, s)
    if isinstance(x, (MReal, _MComplex, MTuple, MSeq, MSet)) and isinstance(s, (MSeq, MRange, MSet)):
        x = _more().number_place(x, s)
        if x is _NOCOERCE:
            return False
        if isinstance(x, (MTuple, MSeq, MSet)) and isinstance(s, (MSeq, MSet)):
            # (among polynomials too the elements keep their fractions: looked for as it is then)
            y = _more().real_places(x, _witness_elt(s))
            if y is not x and _in(y, s, pos, op):
                return True
    if isinstance(s, (MSeq, MSet)) and (_int(x) or _is_ff(x) or isinstance(x, (_smat.Matrix, _MFFMat))):
        U = _fixed_universe(s)
        if type(x) is int and x == 0 and _matalg().not_square(U, _witness_elt(s)):
            # (0 is the zero matrix among matrices of any ring that aren't square)
            return any(z is not _UNDEF and all(_cmpeq(v, 0) for r in (z.M._rows if isinstance(z, _MFFMat) else z._rows) for v in r)
                       for z in (s.items if isinstance(s, MSet) else s))
        if U is None and not _is_ff(x):
            U = _matalg().space_of(x, s)  # (matrices that aren't square)
        if U is None:
            y = next((y for y in (s.items if isinstance(s, MSet) else s) if y is not _UNDEF), None)
            if isinstance(y, _MFFMat) or isinstance(y, _MModMat) and _smat._is_sr(y._base):
                U = Parent(y)
        if isinstance(U, (_smat.MatrixSpace_, _MFFMatSpace)) or isinstance(U, _MModSpace) and U._magma_ring and U._magma_ring[0] == "M":
            r = _matalg().contains(x, s, U, op, pos)
            if r is not None:
                return r
    if isinstance(s, (MSeq, MSet)) and (_is_perm_group(s.universe) or isinstance(x, _MPerm)):
        U = _groups().universe(s)
        if U is not None:
            return _groups().member(x, s, U, op, pos)
    if isinstance(s, (MSeq, MRange, MSet)) and isinstance(getattr(s, "universe", None), (_MVectorSpace, _MSubspace)):
        # (over a declared vector space: x coerced into it first, as V!x,
        # then compared; one that doesn't go in is Magma's error)
        # (a subspace meets the other vectors in the full space: one outside it is in none of its collections)
        y = _coerce_struct(x, s.universe.A if isinstance(s.universe, _MSubspace) and not s.universe.ff else s.universe)
        if y is _NOCOERCE and isinstance(s.universe, _MSubspace) and isinstance(x, _MFFVec) and x.F.p == s.universe.base.p and len(x.v) == s.universe.n:
            return False
        if y is _NOCOERCE:
            raise MagmaError("No valid universe containing all elements", "'%s'" % op, True, pos)
        return any(_cmpeq(y, z) for z in (s.items if isinstance(s, MSet) else s))  # (in any order)
    if (type(x) is int or isinstance(x, (MSeq, MRange))) and isinstance(s, (MSeq, MSet)) and isinstance(_witness_elt(s), (_MVector, _MFFVec)):
        # (0 and coordinates go into the space the vectors are of: [1, 0] in [V.1])
        y = _space_takes(Parent(_witness_elt(s)), x)
        if y is _NOCOERCE:
            raise MagmaError("No valid universe containing all elements", "'%s'" % op, True, pos)
        return any(z is not _UNDEF and _cmpeq(y, z) for z in (s.items if isinstance(s, MSet) else s))
    if (_is_ff(x) or isinstance(x, _MResElt)) and (isinstance(s, MRange) or isinstance(s, (MSeq, MSet)) and _fixed_universe(s) is _ZZ):
        # (a prime field's element, or a residue, is the integer it lifts to among integers: GF(5)!0 is not in [5])
        try:
            x = _ZZ(x)
        except MagmaError:
            return False
    if (_is_ff(x) or (isinstance(x, (int, _Fraction)) and not isinstance(x, bool))) and isinstance(s, (MSeq, MSet)):
        # (a finite field's element is coerced into the collection's field
        # first, as Magma does: false where it doesn't go in, even if equal
        # in a larger field (GF(4)!1 in {GF(8)!1}); the correctness review CORR-PR45-1)
        w = _universe(s)
        U = w[1] if w and w[0] == "struct" and isinstance(w[1], _MFinField) else (
            _ffwrap(w[1].parent()) if w and w[0] == "elt" and _is_ff(w[1]) else None)
        # (an integer, or a rational prime to p, goes into the field too: 1 in {E!1})
        if U is not None and not (_is_ff(x) and x.parent() is U.K):
            if (_is_ff(x) and _ffwrap(x.parent()).p != U.p) or (isinstance(x, _Fraction) and x.denominator % U.p == 0):
                raise MagmaError("No valid universe containing all elements", "'%s'" % op, True, pos)
            if _is_ff(x):
                _check_ff_presentation(_ffwrap(x.parent()), U, "in")
            x = _ff_into(U, x)
            if x is None:
                return False
    if isinstance(x, MRange) and isinstance(s, (MSeq, MSet)):
        w = _universe(s)
        if w and w[0] == "elt" and isinstance(w[1], MSeq) and _ff_lin_in(w[1]):
            x = MSeq(_matalg().range_items(x, w[1]))
    if isinstance(x, (MSet, MSeq, MTuple)) and isinstance(s, (MSeq, MSet)):
        # (a collection of finite fields' elements in a collection of them:
        # its elements coerced, slot by slot, into the field of the same
        # slot of the collection's elements, as Magma does: {a} in {{b^5}}
        # and <a,c> in {<b^5,c>} are true, {F!1} in {{E!1}} false; CORR-PR45-2.
        # The walks checked and the coercions admitted whole before anything
        # is made, LIMIT-PR45-3)
        w = _universe(s)
        y = w[1] if w and w[0] == "elt" and isinstance(w[1], (MSet, MSeq, MTuple)) else None
        lin = y is not None and (_ff_lin_in(x) or _ff_lin_in(y))
        if lin and not _matalg().ff_compares(x, y):
            raise MagmaError("No valid universe containing all elements", "'%s'" % op, True, pos)
        if y is not None and not (isinstance(s, MSet) and s.plain()):
            # (the evidence of every member, not just the first, which may
            # be empty: {a} in {{}, {b^5}}; the correctness review CORR-PR45-2;
            # integers, rationals and strings give none)
            intern = {}  # (one slot numbering for both)
            ny, fy, _, _ = _ff_nest_scan(_ff_walk(s), intern)
            nx, fx, cx, _ = _ff_nest_scan([x], intern)
            if cx:
                refuse = lambda: MagmaError("membership of collections this large is not supported yet", "'%s'" % op, True, pos)
                if nx > _COLLECT_MAX or ny > _COLLECT_MAX:
                    raise refuse()
                budget = [_ffsub.WORK]
                _ffsub.charge(budget, nx + ny, refuse)
                Us = {sl: next(iter(f.values())) for sl, f in fy.items() if len(f) == 1}
                seen, hits, total = set(), set(), 0
                for (sl, k), c in cx.items():
                    U = Us.get(sl)
                    if U is None:
                        continue
                    W = fx[sl][k]
                    if W.p != U.p:
                        raise MagmaError("No valid universe containing all elements", "'%s'" % op, True, pos)
                    _check_ff_presentation(W, U, "in")
                    total += _ff_into_cost_n(U, W, c, seen, hits, "'%s'" % op)
                _ffsub.charge(budget, total, refuse)
                _ffsub.keep(hits)
                paid, lx = [total], []
                _ff_leaves([x], lx, intern)
                conv = [v if sl not in Us else _ff_into(Us[sl], v, paid) for v, sl in lx]
                if any(c is None for c in conv):
                    return False
                x = _ff_rebuild(x, iter(conv), Us, intern)
        if lin:
            x = _matalg().ff_made_like(y, x)
            if x is None:
                return False
        elif y is not None and _over_algebra(y):
            # ([1] in {[R | A]} for a matrix algebra R: over it first, as the elements are)
            try:
                x = _like(y, x, _Refused)
            except _Refused:
                # (what doesn't go in: false, as [1/2], or Magma's error, as ["a"])
                try:
                    return any(z is not _UNDEF and _eq(x, z) for z in (s.items if isinstance(s, MSet) else s))
                except MagmaError as e:
                    if _refuses(e):
                        raise
                    raise MagmaError("No valid universe containing all elements", "'%s'" % op, True, pos)
    if isinstance(s, (MSeq, MSet)) and isinstance(_witness_elt(s), (_MFunRatElt, _MResElt)):
        y = _elt_into(x, _witness_elt(s))
        if y is _NOCOERCE:
            raise MagmaError("No valid universe containing all elements", "'%s'" % op, True, pos)
        return any(_cmpeq(y, z) for z in (s.items if isinstance(s, MSet) else s) if z is not _UNDEF)
    if isinstance(s, (MSeq, MSet)):
        w = _universe(s)
        if w and w[0] == "elt" and isinstance(w[1], _AbElt):
            A = w[1].A
            if _int(x) and (x == 0 or len(A.invs) == 1):
                x = A._magma_coerce(x)
            elif not isinstance(x, _AbElt) or x.A is not A and A._common_ambient(x.A)[0] is None:
                raise MagmaError("No valid universe containing all elements", "'%s'" % op, True, pos)
        elif w and w[0] == "elt" and isinstance(w[1], _sfrac.QuotientElement):
            x = w[1].parent()._magma_coerce(x)
    if isinstance(s, (MSeq, MRange, MSet)):
        code = _meets(x, s)
        if code == "N":
            raise MagmaError("No equality algorithm for sequence elements", "'%s'" % op, True, pos)
        if code:
            raise MagmaError("No valid universe containing all elements", "'%s'" % op, True, pos)
        if isinstance(s, MRange):
            return _in_range(x, s)
        w = _universe(s)
        if w and w[0] == "elt" and _desc(w[1]) == ("Str",) and type(x) is int and x == 1:
            x = ""
        if isinstance(x, (_smat.Matrix, _MFFMat)) and w and w[0] == "elt" and not isinstance(w[1], (_smat.Matrix, _MFFMat)):
            return False  # Magma: a matrix is never in a collection of scalars
        if isinstance(s, MSet) and _desc(x) in (("Z",), ("Str",), ("Bool",), None):
            return x in s  # a keyed lookup
        if isinstance(s, MSet) and _by_value(x):
            return x in s or not s.plain() and any(_cmpeq(x, y) for y in s)
        k = _plain_place(s, x) if type(s) is MSeq else None
        if k is not None:
            return k >= 0
        return any(_cmpeq(x, y) for y in s)
    if isinstance(s, _MPolyRingZQ):
        if isinstance(x, _MFunRatElt) and not x.F._char:
            return _more().is_polynomial(x, s, op, pos)
        # (Magma's: a polynomial of the other ring of the two is not
        # compatible, a rational not an integer is not one of Z[x]'s)
        if isinstance(x, _sp.Polynomial) and isinstance(x.parent(), _MPolyRingZQ) and x.parent()._base is not s._base:
            raise MagmaError("Arguments are not compatible", "'%s'" % op, True, pos)
        if isinstance(x, _Fraction) and x.denominator != 1 and s._base is _sp.ZZ:
            raise MagmaError("Bad argument types", "'%s'" % op, True, pos)
    return x in s


def _in_range(x, r):
    """Whether x is in the range r, by arithmetic (r is never walked)."""
    v = x if type(x) is int else _more().whole(x)
    if v is None:
        return False
    k, rem = divmod(v - r.a, r.c)
    return not rem and 0 <= k < r.size()


def _notin(x, s, pos=None):
    return not _in(x, s, pos, "notin")


def _compatible(x, y):
    """Whether values x and y can be elements of one sequence or set (a
    common universe, without the membership coercion of 1 into strings)."""
    if isinstance(x, _MPerm) and isinstance(y, _MPerm):
        return _same_degree(x, y)
    if _POINTS and isinstance(x, _POINTS) and isinstance(y, _POINTS):
        return x.E.F is y.E.F
    if isinstance(x, _FFLIN) or isinstance(y, _FFLIN):
        return _matalg().ff_meet(x, y) is not None
    dx, dy = _desc(x), _desc(y)
    if dx is not None and dy is not None:
        # (matrices of one shape that isn't square, over two rings, are in no universe)
        return _common(dx, dy) is None and not (dx != dy and dx[0] == dy[0] == "Mat" and dx[1] != dx[2])
    if (dx is None) != (dy is None):
        return False
    kx, ky = _eq_kind(x), _eq_kind(y)
    if kx != ky:
        return False
    if kx == "struct":
        return _struct_cat(x) == _struct_cat(y)
    if kx == "tup":
        return len(x) == len(y) and all(_compatible(u, v) for u, v in zip(x, y))
    if kx == "seq":
        return not (len(x) and len(y)) or _compatible(x[0], y[0])
    return True


def _set_operands(op, a, b, pos, message):
    """The operands of a set operation, checked (_set_pair) and put into one universe where Sagebrush knows it: matrices'
    algebra, so that 1 and the identity are one element, or the numbers' or fields' (_set_sides), as (a, b, A, B, w)."""
    if isinstance(a, MSet) and isinstance(b, MSet) and a.kind == b.kind and (
            a.kind == "multi" or a.kind == "indexed" and op in ("join", "subset", "notsubset")):
        message = "Arguments 1 and 2 have incompatible universes"
    if _MADE and isinstance(a, MSet) and isinstance(b, MSet):
        a, b, _ = _made().common_operands(a, b, op, pos)
    if (isinstance(a, MSet) and isinstance(b, MSet) and a.items and b.items and a.universe is b.universe is None
            and isinstance(a.items[0], (MSeq, MRange)) and "multi" not in (a.kind, b.kind)):
        rows = a.items + b.items  # ({[]} join {[1]}: [] is a row of integers in both)
        out = _share_universe(rows)
        if out is not rows:
            a, b = MSet(out[:len(a.items)], a.kind), MSet(out[len(a.items):], b.kind)
    if isinstance(a, MSet) and isinstance(b, MSet) and (a.kind == "multi") == (b.kind == "multi"):
        if _matrix_algebra(a) is not None or _matrix_algebra(b) is not None:
            r = _matalg().set_operands(op, a, b, pos, message)
            if r is not None:
                return r + r + (None,)
    _set_pair(op, a, b, pos, message)
    return _set_sides(a, b, op, pos, message)


def _set_pair(op, a, b, pos, message):
    """The operands of a set operation: two sets (a multiset only with a
    multiset) of compatible universes (Magma's errors: "Bad argument
    types", then `message`)."""
    if not isinstance(a, MSet) or not isinstance(b, MSet) or (a.kind == "multi") != (b.kind == "multi"):
        raise _bad_types(op, (a, b), pos)
    x, y = (a.items[0], b.items[0]) if a.items and b.items else (None, None)
    # (finite fields' elements of one characteristic meet in a common field:
    # _ff_sets puts them there)
    same_ff = _is_ff(x) and _is_ff(y) and _ffwrap(x.parent()).p == _ffwrap(y.parent()).p
    if _groups_in(a) or _groups_in(b):
        _groups().pair_universe(a, b, message, op, pos)
    # (integers go into a finite field, a residue ring or a function field: _set_sides)
    meets = same_ff or any(_int(u) and (_is_ff(v) or isinstance(v, (_MResElt, _MFunRatElt))) for u, v in ((x, y), (y, x)))
    if a.items and b.items and not meets and not isinstance(x, _MFunRatElt) and not isinstance(y, _MFunRatElt) and not _compatible(x, y) and not (
            isinstance(x, (MSeq, MRange, MSet, MTuple)) and _more().meet(x, y)):
        if op == "join" and _eq_kind(a.items[0]) == "set" and _eq_kind(b.items[0]) == "mset":
            raise MagmaError("joining sets of sets with sets of multisets is not supported yet", "'join'", True, pos)
        raise MagmaError(message, "'%s'" % op, True, pos)


def _ff_lin_in(x):
    """Whether the collection x is of matrices or vectors over finite fields, at any depth (by its first elements; any
    coordinate of a tuple)."""
    todo = [x]
    while todo:
        x = todo.pop()
        if isinstance(x, _FFLIN):
            return True
        if isinstance(x, MTuple):
            todo.extend(x)
        elif isinstance(x, (MSet, MSeq)):
            w = _universe(x)
            if w is not None and w[0] == "elt":
                todo.append(w[1])
    return False


def _ff_walk(x):
    """The members of x, lazily, in the order _ff_scan, _ff_leaves and
    _ff_rebuild all use: a multiset's with their multiplicities."""
    if isinstance(x, MSet):
        # Field normalization needs the counts, never Magma's display order.
        if x.kind == "multi":
            return (y for y, count in x.keys.values() for _ in range(count))
        return iter(x.items)
    if isinstance(x, MSeq) and not len(x) and x.universe is None:
        y = _stands_for(x)  # (an emptied row is still over its field, which counts as its elements' would)
        return iter(() if y is None else (y,))
    return iter(x)


_FF_SCAN_END = object()


def _ff_slot(intern, parent, i):
    """The slot of coordinate i of a tuple in the slot parent: a small
    integer, interned in intern (parent-linked, O(1) per distinct slot, so
    no path is ever copied; the top slot is 0)."""
    k = (parent, i)
    s = intern.get(k)
    if s is None:
        s = intern[k] = len(intern) + 1
    return s


# the types whose values hold nothing over a finite field, nor another collection
_FF_NONE = {int, bool, str, _sa.Integer, _sa.Rational}


def _ff_plain(x):
    """Whether every member of x, a list with some, is a number or a string (_FF_NONE), asked at once: walking a long
    one takes ten times as long, and a sequence can be in many others ([[S] : j in [1..4000]])."""
    return type(x[0]) in _FF_NONE and set(map(type, x)) <= _FF_NONE


def _ff_nest_scan(xs, intern, universes=False, polys=None):
    """The preflight of nested collections (LIMIT-PR45-3/4): an iterative
    walk (an explicit stack, never recursion) over the list xs and its sets,
    sequences and tuples, allocating nothing but O(1) per node: per-slot
    field counts and the interned slots (_ff_slot).  An element's slot is
    that of the tuple coordinate it is in (sets and sequences share their
    elements' slot: each tuple coordinate has its own universe, as in
    Magma); a set's or sequence's declared finite-field universe counts in
    its elements' slot.  A collection deeper than _NEST_MAX is never pushed:
    the walk refuses in words there and then, whatever it holds (fail
    closed), so the stack holds at most _NEST_MAX + 1 entries.  It stops
    after _COLLECT_MAX + 1 nodes.  Returns (nodes, {slot: {id: field}},
    {(slot, id): number of elements}, the tallest stack)."""
    fields, counts, nodes, tallest = {}, {}, 0, 1
    # Comparisons and cat check coefficient fields alongside scalar fields.
    # Literal construction checks them separately: promoting a scalar must
    # never change the coefficient ring of a polynomial.
    if universes:
        polys = fields
    outers = []  # (the counts of the collections around the one walked)
    seen = {}  # (with universes only the fields are asked for: a row used many times in one slot is walked once)
    # (without universes a collection of more than 8 nodes is walked once in each slot, and what it holds is counted again
    # for each other use: done has, for its (id, slot), itself, so that no other value gets its id, its nodes, its counts
    # and the levels below it)
    done = {}
    stack = [(iter(xs), 1, 0, False)]
    held = [[None, 0, 0]]  # (beside each of the stack's: the collection, the nodes before it, the levels found below)
    while stack:
        it, d, slot, tup = stack[-1]
        x = next(it, _FF_SCAN_END)
        if x is _FF_SCAN_END:
            stack.pop()
            if outers:
                x, before, below = held.pop()
                held[-1][2] = max(held[-1][2], below + 1)
                if nodes - before > 8:
                    done[id(x), slot] = x, nodes - before, counts, below
                outer = outers.pop()
                for k, n in counts.items():
                    outer[k] = outer.get(k, 0) + n
                counts = outer
            continue
        if tup:
            i, x = x
            here = _ff_slot(intern, slot, i)
        else:
            here = slot
        nodes += 1
        if nodes > _COLLECT_MAX:
            break
        if _is_ff(x):
            k = id(x.parent())
            fields.setdefault(here, {}).setdefault(k, _ffwrap(x.parent()))
            counts[(here, k)] = counts.get((here, k), 0) + 1
        elif isinstance(x, _MFFMat):
            # (its entries, all over its field)
            k, size = id(x.F.K), x.nrows() * x.ncols()
            nodes += size
            if nodes > _COLLECT_MAX:
                break
            fields.setdefault(here, {}).setdefault(k, x.F)
            counts[(here, k)] = counts.get((here, k), 0) + size
        elif isinstance(x, _MFFVec):
            k = id(x.F.K)
            nodes += len(x.v)
            if nodes > _COLLECT_MAX:
                break
            fields.setdefault(here, {}).setdefault(k, x.F)
            counts[(here, k)] = counts.get((here, k), 0) + len(x.v)
        elif polys is not None and isinstance(x, _MFFPoly):
            F = x.R.F
            polys.setdefault(here, {}).setdefault(id(F.K), F)
        elif universes and isinstance(x, _FFLINALL):
            fields.setdefault(here, {}).setdefault(id(x.F.K), x.F)
        elif isinstance(x, (MSet, MSeq, MTuple)):
            known = done.get((id(x), here))
            if known is not None and known[1] <= _COLLECT_MAX - nodes:
                d += known[3]  # (its deepest collection's)
            else:
                known = None  # (or the walk ends inside it: its members are counted, and their depth asked for, up to there)
            if d > _NEST_MAX:
                raise MagmaError("a value nested more than %d deep is not supported yet" % _NEST_MAX)
            if universes:
                if seen.get((id(x), here), (0,))[0] >= d:
                    continue
                seen[id(x), here] = d, x  # (x is kept, so that no other value gets its id)
            elif known is not None:
                nodes += known[1]
                for k, n in known[2].items():
                    counts[k] = counts.get(k, 0) + n
                held[-1][2] = max(held[-1][2], known[3] + 1)
                tallest = max(tallest, len(stack) + 1 + known[3])
                continue
            u = _fixed_universe(x) if universes else getattr(x, "universe", None)
            if universes and isinstance(u, (_MFFVecSpace, _MFFMatSpace)):
                u = u.F
            if isinstance(u, _MFinField):
                fields.setdefault(here, {}).setdefault(id(u.K), u)
            elif polys is not None and isinstance(u, _MFFPolyRing):
                polys.setdefault(here, {}).setdefault(id(u.F.K), u.F)
            elif isinstance(u, _MPairUniverse):
                for i, R in enumerate(u.rings):
                    if isinstance(R, _MFinField):
                        fields.setdefault(_ff_slot(intern, here, i), {}).setdefault(id(R.K), R)
                    elif polys is not None and isinstance(R, _MFFPolyRing):
                        polys.setdefault(_ff_slot(intern, here, i), {}).setdefault(id(R.F.K), R.F)
            if isinstance(x, MTuple):
                stack.append((iter(enumerate(x)), d + 1, here, True))
            elif not universes and isinstance(x, MSeq) and 8 < len(x) <= _COLLECT_MAX - nodes and _ff_plain(x):
                nodes += len(x)
                done[id(x), here] = x, len(x), {}, 0
                tallest = max(tallest, len(stack) + 1)
                held[-1][2] = max(held[-1][2], 1)
                continue
            else:
                members = _ff_walk(x)
                if universes:
                    # For comparisons and cat, one scalar represents its whole
                    # collection. A declared universe or a retained witness
                    # survives removal. Nested rows can be only partly typed.
                    w = _universe(x)
                    if w is None or w[0] == "struct":
                        continue
                    if not isinstance(w[1], (MSeq, MSet, MTuple)):
                        members = iter([w[1]])
                stack.append((members, d + 1, here, False))
            tallest = max(tallest, len(stack))
            if not universes:
                held.append([x, nodes, 0])
                outers.append(counts)
                counts = {}
    while outers:  # (stopped at the bound)
        for k, n in counts.items():
            outers[-1][k] = outers[-1].get(k, 0) + n
        counts = outers.pop()
    return nodes, fields, counts, tallest


def _ff_leaves(xs, out, intern, slot=0):
    """The finite fields' elements in the list xs, at any depth of sets,
    sequences and tuples, appended to out with their slots, in order (only
    after _ff_nest_scan has checked the depth: at most _NEST_MAX)."""
    for x in xs:
        if _is_ff(x):
            out.append((x, slot))
        elif isinstance(x, _MFFMat):
            out.extend((v, slot) for row in x.M._rows for v in row)
        elif isinstance(x, _MFFVec):
            out.extend((v, slot) for v in x.v)
        elif isinstance(x, MTuple):
            for i, y in enumerate(x):
                _ff_leaves([y], out, intern, _ff_slot(intern, slot, i))
        elif isinstance(x, (MSet, MSeq)):
            _ff_leaves(_ff_walk(x), out, intern, slot)


def _ff_rebuild(x, it, Us, intern, slot=0):
    """x with its finite fields' elements replaced, in _ff_leaves's order, by
    those of it; a declared finite-field universe becomes its slot's common
    field (Us[slot]) when there is one."""
    if _is_ff(x):
        return next(it)
    if isinstance(x, _MFFMat):
        F = Us.get(slot, x.F)
        rows = [[next(it) for _ in row] for row in x.M._rows]
        return x if F is x.F else _MFFMat(F, _sffmat.FFMatrix(F.K, rows), x.mod)
    if isinstance(x, _MFFVec):
        F = Us.get(slot, x.F)
        v = [next(it) for _ in x.v]
        return x if F is x.F else _MFFVec(F, v)
    if isinstance(x, (MSet, MSeq)):
        u = Us.get(slot, x.universe) if isinstance(x.universe, _MFinField) else x.universe
        if isinstance(u, _MPairUniverse):
            u = _MPairUniverse(tuple(Us.get(_ff_slot(intern, slot, i), R) if isinstance(R, _MFinField) else R
                                     for i, R in enumerate(u.rings)))
        if isinstance(x, MSet):
            return MSet([_ff_rebuild(y, it, Us, intern, slot) for y in _ff_walk(x)], x.kind, u)
        ys = [_ff_rebuild(y, it, Us, intern, slot) for y in _ff_walk(x)]
        return MSeq(ys, u) if len(x) else MSeq([], u, ys[0] if ys else None)
    if isinstance(x, MTuple):
        return MTuple(_ff_rebuild(y, it, Us, intern, _ff_slot(intern, slot, i)) for i, y in enumerate(x))
    return x


def _ff_norm(xs, what, where, pos, message):
    """The values xs (a collection's items, or a set operation's operands)
    with the finite fields' elements of each slot (_ff_nest_scan) put into the
    smallest field containing that slot's fields, as Magma does ({{a},
    {b^5}} has one element; {<a,h>} eq {<b^5,h>}; {F|a} eq {K|b^5}; astra
    CORR-PR45-2), or None when no slot holds two fields.  Under one budget
    (LIMIT-PR45-3): the walk checked first (each node one cop, at most
    _COLLECT_MAX nodes, nesting at most _NEST_MAX deep, refused in words,
    never a RecursionError), then every slot's work reserved, then their
    cold Conway searches, and only then are elements collected, promoted and
    the collections rebuilt.  A slot holding two characteristics is
    `message`.  Declared universes count even when every sequence is empty."""
    intern, polys = {}, {}
    nodes, fields, counts, _ = _ff_nest_scan(xs, intern, polys=polys)
    if not fields and not polys:
        return None
    budget = [_ffsub.WORK]
    size = lambda: MagmaError("%s of collections this large is not supported yet" % what, where, True, pos)
    if nodes > _COLLECT_MAX:
        raise size()
    for slot in polys.values():
        clash = _ff_conflict(slot.values())
        if clash:
            raise _ff_refuse(what, clash[0], clash[1], where, pos)()
    todo = {sl: list(f.values()) for sl, f in fields.items() if len(f) >= 2}
    if not todo:
        return None
    for Ws in todo.values():
        if len({W.p for W in Ws}) > 1:
            raise MagmaError(message, where, True, pos)
        clash = _ff_conflict(Ws)
        if clash:
            F, K = clash
            if F.n != K.n:
                raise MagmaError(message, where, True, pos)
            if where == "{ ... }":
                for i, x in enumerate(xs, 1):
                    if _is_ff(x) and x.parent() is K.K:
                        raise _FFRefusal("Cannot coerce argument %d into the universe" % i, where, True, pos)
            raise _ff_refuse(what, F, K, where, pos)()
    _ffsub.charge(budget, nodes, size)
    plans, total = {}, 0
    for sl, Ws in todo.items():
        refuse = _ff_refuse(what, Ws[0], Ws[1] if len(Ws) > 1 else Ws[0], where, pos)
        # Only the bottom explicit root needs a non-Conway image. Reserve
        # the other embeddings (including the prime field) as usual.
        U = max(Ws, key=lambda W: W.n)
        Ks = [W.K for W in Ws if W is U or not W.explicit]
        L, cost, hits = _ffsub.reserve({k: c for (t, k), c in counts.items() if t == sl}, Ks, refuse)
        for W in Ws:
            if W.explicit and W is not U:
                cost += _ff_into_cost_n(U, W, counts.get((sl, id(W.K)), 0), set(), hits, where)
        plans[sl] = (L, cost, hits, refuse, Ws)
        total += cost
    _ffsub.charge(budget, total, next(iter(plans.values()))[3])
    Us = {sl: _ffwrap(_ffsub.common_field([W.K for W in pl[4]], pl[0], budget, pl[3])) for sl, pl in plans.items()}
    for pl in plans.values():
        _ffsub.keep(pl[2])
    paid, leaves = [total], []
    _ff_leaves(xs, leaves, intern)
    it = iter([_ff_up(x, Us[sl], paid, plans[sl][3]) if sl in Us else x for x, sl in leaves])
    return [_ff_rebuild(x, it, Us, intern) for x in xs]


def _ff_sets(a, b, op, pos, message):
    """The sets a and b with their finite fields' elements in common fields,
    slot by slot (_ff_norm): Magma compares and combines them there.
    Normalize multisets together too, before comparing multiplicities."""
    if (a.kind == "multi") != (b.kind == "multi"):
        return a, b
    if (not a.items or not b.items) and _ff_universe_clash(a, b, op, pos):
        raise _FFRefusal(message, "'%s'" % op, True, pos)
    r = _ff_norm([a, b], "a set operation", "'%s'" % op, pos, message)
    return (a, b) if r is None else (r[0], r[1])


def _same_struct(u, v):
    return u is v or (_udesc(u) is not None and _udesc(u) == _udesc(v))


def _pair_universe(op, a, b, pos, message):
    """The universe of the result of a set operation on a and b, at least
    one made with a structure ({Rationals() | }), as Magma's (checked
    against Magma 2.18): the one structure both go into, the integers going
    into the rationals and a finite field ({Integers() | } join {GF(7) | }
    is over GF(7)), elements of one made without going into the other's
    ({GF(7) | } join {4, 11} is { 4 } over GF(7), {Integers() | } join
    {1/2} over the rationals); two fields, or rationals and a finite field,
    meet in none: Magma's error.  None where Sagebrush doesn't know it (the
    result then is as it was, its universe from its elements)."""
    da, db = (getattr(x, "universe", None) for x in (a, b))
    da, db = (d if d is not None and (_is_struct(d) or isinstance(d, _MFinField)) else None for d in (da, db))
    if da is None and db is None:
        return None
    field = lambda d: d is _QQ or isinstance(d, _MFinField)
    if da is not None and db is not None:
        if _same_struct(da, db):
            return da
        if field(da) and field(db):
            raise MagmaError(message, "'%s'" % op, True, pos)
        if da is _ZZ and field(db) or db is _ZZ and field(da):
            return db if da is _ZZ else da
        return None
    d, other = (da, b) if da is not None else (db, a)
    # (the other's universe as fixed when it was made, an emptied one's
    # too: E := {1/2}; Exclude(~E, 1/2) is still the rationals', and E join
    # {GF(7) | 2} Magma's error, CORR-148-1; with none known, empty and not
    # written empty, nothing is certified)
    w = getattr(other, "_inf", None)
    if w is None:
        if other.items:
            w = _infer_from(other.items)
        else:
            k = _provenance(other)
            if k == "int":
                w = _ZZ
            elif k != "null":
                return None
    if w is None or w is _ZZ:
        return d
    if w is _QQ:
        if d is _ZZ or d is _QQ:
            return _QQ
        if isinstance(d, _MFinField):
            raise MagmaError(message, "'%s'" % op, True, pos)
    return None


def _wit_key(x):
    """What identifies the structure of the element x, for comparing the
    witnesses of emptied sets: a polynomial ring or number field itself, a
    real field's precision, else how its parent prints."""
    if isinstance(x, (_sp.Polynomial, _NFElt)):
        return ("P", id(x.parent()))
    if isinstance(x, MReal):
        return ("R", x.prec)
    try:
        return ("S", repr(Parent(x)))
    except MagmaError:
        return None


def _wit_set_result(t, op, a, b, pos, message, mode):
    """t, the set a op b, when a or b is an emptied set keeping its
    universe by a witness element (_remember): Magma's error where the
    other operand's universe is incompatible with it; the witness's
    universe where every other operand is of it, holds integers only, is
    the integers', or is written empty {}; anything else refused, not
    guessed (checked against Magma 2.18, astra and astra2 on 0118f5a5).
    None when neither has one."""
    wa, wb = (getattr(x, "_wit", None) if not x.items else None for x in (a, b))
    if wa is None and wb is None:
        return None
    if isinstance(wa, (MSeq, MRange)) or isinstance(wb, (MSeq, MRange)):
        return _more().rows_set_result(t, a, b, [w for w in (wa, wb) if w is not None], op, pos, message, mode)
    nf = lambda x: isinstance(x, _NFElt)

    def incompatible(w, r):
        # (only what Magma was seen to reject: another number field, a
        # polynomial or real with a number field, finite fields of two
        # characteristics)
        if nf(w) and nf(r):
            return w.parent() is not r.parent()
        if nf(w) or nf(r):
            return isinstance(r if nf(w) else w, (_sp.Polynomial, MReal))
        return _is_ff(w) and _is_ff(r) and _ffwrap(w.parent()).p != _ffwrap(r.parent()).p

    def fits(w, r):
        # (an element the witness's universe certainly takes: an integer,
        # one of its own structure, a rational into a number field, a real
        # field or polynomials over the rationals)
        if isinstance(r, int) and not isinstance(r, bool):
            return True
        if isinstance(r, _Fraction) and (nf(w) or isinstance(w, MReal) or (
                isinstance(w, _sp.Polynomial) and w.parent().base_ring() == _sp.QQ)):
            return True
        k = _wit_key(w)
        return k is not None and k == _wit_key(r)

    def own(w, d):
        # (a declared universe that is the witness's own structure: {K | }
        # for an emptied set of K's elements; a real field of its precision)
        if isinstance(w, MReal):
            return isinstance(d, RealField_) and d.prec == w.prec
        try:
            p = Parent(w)
        except MagmaError:
            return False
        return p is d or _same_struct(p, d)

    unsupported = lambda: MagmaError("a set operation on an emptied set of a structure's elements and this other set is not supported yet", "'%s'" % op, True, pos)
    w = wa if wa is not None else wb
    for x, wx in ((a, wa), (b, wb)):
        r = wx
        if wx is None:
            if x.items:
                for y in x.items:
                    if incompatible(w, y):
                        raise MagmaError(message, "'%s'" % op, True, pos)
                    if not fits(w, y):
                        raise unsupported()
                continue
            d = getattr(x, "universe", None)
            if d is not None and not (d is _ZZ):
                if nf(w) and isinstance(d, _MFinField):
                    raise MagmaError(message, "'%s'" % op, True, pos)
                if own(w, d):
                    continue
                raise unsupported()
            if d is None and _provenance(x) not in ("null", "int"):
                raise unsupported()
            continue
        if incompatible(w, r):
            raise MagmaError(message, "'%s'" % op, True, pos)
        if not fits(w, r):
            raise unsupported()
    blank = lambda x: not x.items and getattr(x, "_wit", None) is None and _provenance(x) == "null"
    if (mode == "meet" and (blank(a) or blank(b))) or (mode == "first" and blank(a)):
        return None  # (S meet {}, {} diff S: no universe, as Magma's; _carry)
    if not len(t):
        t._wit = w
        return t
    if t.kind == "multi" and _multi_collides((a, b), lambda o: _elt_into(o, w)):
        raise MagmaError("a multiset operation where different elements coincide in the universe is not supported yet", "'%s'" % op, True, pos)
    items = []
    for y in (list(t) if t.kind == "multi" else t.items):
        z = _elt_into(y, w)
        if z is None or z is _NOCOERCE:
            raise unsupported()
        items.append(z)
    return MSet(items, t.kind)


def _multi_collides(srcs, coerce):
    """Whether two different elements of one of the multisets srcs become
    one element coerced (coerce, as the set operation coerces them): Magma
    then keeps a count Sagebrush doesn't model (GF(5)'s {* *} join
    {* 1, 6, 11 *} is {* 1 *}, with {* 1, 1 *} over a number field
    {* 1^^2 *}: astra2's WA-028).  One pass, by hashing."""
    for x in srcs:
        if getattr(x, "kind", None) != "multi":
            continue
        seen = {}
        for o in x.items:
            c = coerce(o)
            if c is None or c is _NOCOERCE:
                continue
            try:
                p = seen.setdefault(c, o)
            except TypeError:
                return True  # (not hashable: not certified)
            if p is not o and not (type(p) is type(o) and p == o):
                return True
    return False


def _set_result(t, op, a, b, pos, message, mode="any"):
    """t, the set a op b, over the universe Magma's has (_pair_universe),
    its elements coerced into it; an empty one keeps what is known of its
    universe as _carry has it."""
    U = _matrix_algebra(a)
    if U is not None:
        V = _matrix_algebra(b)
        if V is not None and _matrix_space_data(U) == _matrix_space_data(V):  # (_set_operands)
            return _matalg().over_algebra(t, U, a, b)
    if _groups_in(a) or _groups_in(b):
        # (a meet with {}, or {} diff S, has no universe, as _carry has it)
        blank = [not len(s) and _provenance(s) == "null" for s in (a, b)]
        if not ((mode == "meet" and any(blank)) or (mode == "first" and blank[0])):
            U = _groups().pair_universe(a, b, message, op, pos)
            return MSet(_groups().into(list(t) if t.kind == "multi" else t.items, U), t.kind, U)
    r = _wit_set_result(t, op, a, b, pos, message, mode)
    if r is not None:
        return r
    u = _pair_universe(op, a, b, pos, message)
    if not len(t) or u is None:
        return _carry(t, a, b, mode=mode)
    if t.kind == "multi" and _multi_collides((a, b), lambda o: _coerce_struct(o, u)):
        raise MagmaError("a multiset operation where different elements coincide in the universe is not supported yet", "'%s'" % op, True, pos)
    items = []
    for x in (list(t) if t.kind == "multi" else t.items):
        y = _coerce_struct(x, u)
        if y is None:
            return t  # (elements Sagebrush can't coerce into it: as they are)
        if y is _NOCOERCE:
            raise MagmaError(message, "'%s'" % op, True, pos)
        items.append(y)
    return MSet(items, t.kind, u)


def _subset(a, b, pos=None, op="subset"):
    if _MADE and (isinstance(a, _MADE) or isinstance(b, _MADE)):
        r = _made().subset(a, b, pos)
        return r if op == "subset" else not r
    if _MADE and isinstance(a, MSet) and isinstance(b, MSet):
        a, b, _ = _made().common_operands(a, b, op, pos)
    if _is_perm_group(a) and _is_perm_group(b):
        import _magma_groups
        r = _magma_groups.subset(a, b)
        return r if op == "subset" else not r
    if isinstance(a, _MFinField) and isinstance(b, _MFinField):
        return _ffmore().field_subset(a, b, op, pos)
    if isinstance(a, MSet) and a.kind == "set" and _is_ring(b) and not (a.items and isinstance(a.items[0], (str, MSet, MSeq, MRange, MTuple))):
        r = _ffmore().set_in_ring(a, b, op, pos)
        if r is not None:
            return r
    a, b = _in_plane(a, b)
    _points_pair(a, b, op, pos)
    if isinstance(a, MSet) and isinstance(b, MSet) and a.kind == "set" and b.kind == "multi":
        b = MSet(b.items)  # (a set is in a multiset that has its elements)
    larger = isinstance(a, MSet) and isinstance(b, MSet) and len(a) > len(b) and (
        _matrix_algebra(a) is not None or _matrix_algebra(b) is not None)
    _, _, a, b, _ = _set_operands(op, a, b, pos, "Arguments 1 and 2 have incompatible universal sets")
    if larger:
        # (matrices' lengths as they were, as for eq: {1, 4} subset {J} is false, though both are J modulo 3)
        r = False
    elif a.kind == "multi":
        r = all(a.keys[_key(x)][1] <= _multiplicity(x, b) for x in a.items)
    else:
        r = all(_cmpeq_in(x, b) for x in a.items)
    return r if op == "subset" else not r


def _notsubset(a, b, pos=None):
    return _subset(a, b, pos, "notsubset")


def _cmpeq_in(x, s):
    """x in the set s, both of one universe."""
    return x in s or not (_by_value(x) and s.plain()) and any(_cmpeq(x, y) for y in s.items)


def _card(s, pos=None):
    if hasattr(s, "_magma_card"):
        return s._magma_card()
    if isinstance(s, _ECurveQ):
        raise MagmaError("Algorithm does not work for this ring", "'#'", True, pos)
    if isinstance(s, (bool, int, _Fraction, _sp.Polynomial)) or not hasattr(s, "__len__"):
        # (# of a number: ##S counts #S, an integer; Magma's error at that #, never Python's)
        raise _bad_types("#", (s,), pos)
    return len(s)


# A finite-field cat keeps the field's own elements, but still copies
# references. Allow for the operand lists, their concatenation and the
# result (8 bytes a slot on Node), with room for list growth and GC.
_FIELD_REF_BYTES = 8
_CAT_SLOT_BYTES = 6 * _FIELD_REF_BYTES
# V8 ends the process some MB before its heap's limit, once collections near
# it free little (seen with 90.3 of 96 MiB live). A loop of cat:= whose
# results are saved goes on filling the heap after the reading, so it leaves
# these last megabytes free: more in a larger heap, whose collections take
# longer. Such loops were ended at 96 MiB with 4 MiB left free (13 of 96
# runs), not with 8 (480 runs); at 4288 MiB with 16 (3 of 31), not with 32 or
# 64 (59 runs).
_CAT_RESERVE = 8 << 20


def _cat_reserve():
    import _capacity
    return max(_CAT_RESERVE, _capacity.heap_figure() // 64)


# What an element that a cat converts takes, kept in the result: 280 to 490
# bytes measured in GF(4), GF(3^10) and GF(2^20), 60 in GF(p).
_CAT_MADE_BYTES = 512
_CAT_MADE_PRIME_BYTES = 64
_cat_credit = None
# What cats too small for a reading of their own, and the copies saved of their results, may still take before the heap
# is read for them all: 110 saved copies of 21000 entries, 1 MB to each cat, ended the process at 96 MiB uncounted.
# A result that is dropped counts too, as nothing tells it from one that a function returns and a list keeps: a loop that
# keeps nothing is read more often, and never refused, for its live heap doesn't grow.
_cat_small = _HEAP_CHECK_BYTES
# What such a reading found free when it last differed by more than 1 MiB, in this statement, and what is known: 1, that was
# less than before; 2, a cat was refused, so that the heap is nearly full with what the program keeps.
# _cat_reads: the readings since, each after at least 1 MiB of results.
_cat_free, _cat_grew, _cat_reads = None, 0, 0
# The length of the last small cat's result, until a copy of it is made.
_cat_fresh = None
# What a saved sequence takes beside its slots: 250 to 420 bytes measured.
_SAVED_SEQ_BYTES = 320


def _live_reserve():
    """What a reading of the live heap leaves free of a program that keeps growing. V8 counts the collections that leave
    80% of the heap live, and ends the process after four that take most of the time."""
    import _capacity
    heap = _capacity.heap_figure()
    return max(_cat_reserve(), min(heap * 11 // 100, 32 << 20))


# Between those readings: a pause now and then where the heap is nearly full, so that V8's own collections don't take most
# of the time (src/runtime/modules.ts). On a busy machine 35 of 48 runs of a loop
# that keeps nothing beside 60000 entries ended without it.
_heap_rest = getattr(_sys, "_sagebrush_heap_rest", lambda: None)


def _saved_field_seq(n, name=None):
    """Count a copy of n finite field entries, for the next small cat's reading, unless it is the copy a variable takes of
    the cat's result counted just before."""
    global _cat_small, _cat_fresh
    if name is None or _cat_fresh != n:
        _cat_small -= n * _FIELD_REF_BYTES + _SAVED_SEQ_BYTES
    _cat_fresh = None


# A cat of n entries. made: the bytes of the elements it converts. replacing: the length
# of the sequence that a cat:= grows (0 for an empty one or a range), None
# for an ordinary cat.
def _admit_field_cat(n, replacing=None, made=0):
    global _cat_credit, _cat_small, _cat_free, _cat_grew, _cat_reads, _cat_fresh
    need = n * _CAT_SLOT_BYTES
    allow = _COLLECT_MAX * _COLLECT_COST
    what = "A concatenation of %d finite field entries" % n
    if need > allow:
        import _capacity
        e = _memory_error(_memguard.memory_guard(what, need, allow, "one collection"))
        e.capacity = _capacity.capacity()
        raise e
    if need + made < _HEAP_CHECK_BYTES:
        _heap_rest()
        # (a growing cat:= replaces its slots: the copies saved of them are counted by _own)
        _cat_small -= made + (n * _FIELD_REF_BYTES + _SAVED_SEQ_BYTES if replacing is None else _FIELD_REF_BYTES)
        _cat_fresh = n if replacing is None else None
        if _cat_small < 0:
            credit = _cat_credit
            # (this reading is of what is live, without the garbage that others near the limit count: _live_reserve)
            reserve = _live_reserve()
            free = _heap_admit(need + made, what, True)
            if free is not None:
                # Beside what fits, only a program whose live heap grew twice in one statement is refused. A loop that only
                # overwrites what it saved was measured to grow it once, by 1.6 to 2.2 MiB, and one that keeps every
                # third or tenth of its results grows it little by little: that adds up, unless it took more than 32
                # readings (some heaps were measured to drift by 0.01 MiB at each).
                _cat_reads += 1
                grown = 0 if _cat_free is None else _cat_free - free
                if free < need + made + reserve and (_cat_grew > 1 or _cat_grew and grown > _HEAP_CHECK_BYTES and _cat_reads <= 32):
                    _cat_free, _cat_grew, _cat_reads = free, 2, 0
                    raise _heap_refusal(what, need + made + reserve, free)
                if _cat_free is None or abs(grown) > _HEAP_CHECK_BYTES:
                    _cat_free, _cat_grew, _cat_reads = free, max(_cat_grew, 1) if grown > 0 else 0, 0
            _cat_credit = credit  # (a larger cat's own, as it was)
            _cat_small = max(_HEAP_CHECK_BYTES, 0 if free is None else (free - need - reserve - made) // 2)
        return
    # A heap reading forces two full collections. Within one top-level
    # statement, charge each copy against the last reading, refreshing
    # when the need more than doubles or the remaining space runs out.
    # In a growing cat:= the previous result is replaced: keep its peak
    # reserved and charge the new elements, not all the old slots again.
    reserve = _cat_reserve() if made or replacing is not None else 0
    last_n = 0 if replacing is None else n
    if _cat_credit is not None:
        twice, left, last, saved = _cat_credit
        growth = replacing and replacing == last and n > last
        # (a cat:= that promotes the field makes the old entries again)
        if growth:
            charge = max((n - last) * _COLLECT_COST, made)
        else:
            charge = need + made
        if need <= twice and charge + reserve <= left:
            _cat_credit = twice, left - charge, last_n, saved if growth else None
            return
    # (the elements made are held beside the old ones until the result is there)
    free = _heap_admit(need + reserve + made, what)
    if free is not None:
        left = free - need - made
        if replacing is not None:
            # A replacing cat keeps the result itself. Its peak includes
            # one set of slots for a copy, charged by _own only if saved.
            # The elements made stay too. Only half of the space above the
            # reserve is given out: saved copies were measured to take up to
            # twice their charge, and the next reading, one for each half
            # used, sees what they took.
            left = reserve + (left - reserve) // 2 + n * _FIELD_REF_BYTES
        _cat_credit = 2 * need, left, last_n, None


def _groups_in(s):
    """Whether the collection s is over a permutation group, declared or its elements'."""
    if isinstance(s, MRange):
        return False
    if getattr(s, "universe", None) is not None:
        return _is_perm_group(s.universe)
    x = s.first() if isinstance(s, MSet) else s[0] if isinstance(s, MSeq) and len(s) else None
    return isinstance(x, _MPerm) or (x is _UNDEF and isinstance(s, MSeq) and isinstance(_first_defined(s), _MPerm))


def _cat_product(s, pos):
    # Some literals (e.g. real or matrix coordinates) leave the product implicit.
    # An emptied sequence still has its sample or inferred universe.
    if isinstance(s, MRange):
        return _ZZ
    if s.universe is not None:
        return s.universe
    w = _universe(s, fixed=True)
    if w is None:
        return None
    if w[0] == "elt" and isinstance(w[1], MTuple):
        product, _ = _tuple_product(_itertools.chain([w[1]], s), pos, cat=True)
        if product is not None:
            return product
    return _NOINF


def _cat(a, b, pos=None, replacing=False):
    if isinstance(a, str) and isinstance(b, str):
        return a + b
    if isinstance(a, (MSeq, MRange)) and isinstance(b, (MSeq, MRange)):
        if _ff_universe_clash(a, b, "cat", pos):
            raise _FFRefusal("Incompatible sequences", "'cat'", True, pos)
        a, b = _in_plane(a, b)
        U = _points_pair(a, b, "cat", pos)
        if U is not None:
            return MSeq(list(a) + list(b), U)
        U = _common_algebra(a, b)
        if U is not None:
            return _matalg().cat(a, b, U)
        if _MADE:
            a, b, U = _made().common_operands(a, b, "cat", pos)
            if U is not None:
                return _carry(MSeq(_itertools.chain(a, b), U), a, b)
        if _groups_in(a) or _groups_in(b):
            U = _groups().pair_universe(a, b, "Incompatible sequences", "cat", pos)
            # (elements of one's own universe are kept as they are, and not looked at)
            own = lambda s: s if s.universe is U else _groups().into(s, U)
            return MSeq(list(own(a)) + list(own(b)), U)
        if _MCoeffPoly and (_coeff_poly_in(a) or _coeff_poly_in(b)):
            return _more().coeff_cat(a, b, pos)
        left, right = _cat_product(a, pos), _cat_product(b, pos)
        if left is not right and (isinstance(left, _MComplexField) or isinstance(right, _MComplexField)):
            # (left or right _NOINF: numbers without a declared ring, which their first element tells)
            U = [_fixed_universe(s) or Parent(_witness_elt(s)) if u is _NOINF and _witness_elt(s) is not None else u for s, u in ((a, left), (b, right))]
            U = U[0] if U[1] is None else U[1] if U[0] is None else _product_ring(*U, pos)
            if U is None:
                raise MagmaError("Incompatible sequences", "'cat'", True, pos)
            return MSeq([x if x is _UNDEF else U._magma_coerce(x) for x in _itertools.chain(a, b)], U)
        if left is not right and (isinstance(left, _MAnalyticRing) or isinstance(right, _MAnalyticRing)):
            raise MagmaError("concatenating these series or complex sequences is not supported yet", "'cat'", True, pos)
        if isinstance(left, _MPairUniverse) or isinstance(right, _MPairUniverse):
            if left is None or right is None:
                target = right if left is None else left
            elif isinstance(left, _MPairUniverse) and isinstance(right, _MPairUniverse):
                target = left.common(right, pos)
                # Some compatible pairs (e.g. real and polynomial) have
                # no representable product here. Keep ordinary cat for
                # them, never using value compatibility for finite fields.
                if target is None and len(left.rings) == len(right.rings) and all(
                        d and e and _common(d, e) is None and (d == e or d[0] != "Mat" or d[1] == d[2])
                        for d, e in zip(map(_udesc, left.rings), map(_udesc, right.rings))):
                    return MSeq(list(a) + list(b))
            else:
                s, U = (b, left) if isinstance(left, _MPairUniverse) else (a, right)
                if _more().real_and_poly(s, len(U.rings)) and all(_udesc(R) or isinstance(R, _MComplexField) for R in U.rings):
                    return MSeq(list(a) + list(b))  # (as above: no product for these either)
                target = None
            if target is None:
                raise MagmaError("Incompatible sequences", "'cat'", True, pos)
            return target.cat(a, b, pos)
        # A typed empty side still fixes the ring. The generic path would
        # copy the other side unchanged, even across characteristics.
        if _MMRing:
            for s, other in ((a, b), (b, a)):
                u = _fixed_universe(s)
                if isinstance(u, _MMRing):
                    v = _coefficient_ring(other)
                    if isinstance(v, _MMRing) and v.base is not u.base:
                        raise MagmaError("Incompatible sequences", "'cat'", True, pos)
                    if v is not None and v is not u and v is not _ZZ and v is not u.base:
                        raise MagmaError("concatenating these polynomial sequences is not supported yet", "'cat'", True, pos)
                    u.admit_length(len(s) + (other.size() if isinstance(other, MRange) else len(other)))
                    items = other if v is u else _into_universe(other, u, "seq")
                    left, right = (s, items) if s is a else (items, s)
                    return _carry(MSeq(_itertools.chain(left, right), u), a, b)
        old = None if not replacing else len(a) if isinstance(a, MSeq) else 0
        # S cat:= [F!i] needs no coercions or scan of S: its declared
        # universe is enforced on every write. Keep the operands intact.
        if isinstance(a, MSeq) and isinstance(a.universe, _MFinField) and isinstance(b, MSeq):
            if b.universe is a.universe or (b.universe is None and len(b) == 1 and _is_ff(b[0])
                                            and b[0].parent() is a.universe.K):
                _admit_field_cat(len(a) + len(b), old)
                t = MSeq((), a.universe, a[0] if a else b[0] if b else None)
                t.extend(a)
                t.extend(b)
                return _carry(t, a, b)
        U = _cat_field(a, b, pos, old)
        if U is not None:
            # (the entries made here, integers and other fields' elements
            # going into U, refused as a comprehension's are, before any is
            # made, when there are more than _COLLECT_MAX; U's own elements
            # are kept as they are, and undefined entries stay undefined)
            made = sum(s.size() if isinstance(s, MRange) else
                       sum(1 for x in s if x is not _UNDEF and not (_is_ff(x) and x.parent() is U.K)) for s in (a, b))
            if made > _COLLECT_MAX:
                raise _collect_refusal()
            _admit_field_cat(len(a) + len(b), old, made * (_CAT_MADE_PRIME_BYTES if U.n == 1 else _CAT_MADE_BYTES))
            # (only the entries made here go through the coercion, put back
            # in place: a cat of U's own elements copies no more than before)
            items = list(a) + list(b)
            at = [k for k, x in enumerate(items) if x is not _UNDEF and not (_is_ff(x) and x.parent() is U.K)]
            if at:
                for k, y in zip(at, _into_universe([items[k] for k in at], U, "seq")):
                    items[k] = y
            return _carry(MSeq(items, U), a, b)
        # Append and Setseq can leave only the elements as evidence of
        # the ring. Conversely a typed empty has only its universe.
        P, R = _coefficient_ring(a), _coefficient_ring(b)
        # Prefer a polynomial ring, then a number field, on either side.
        nf = (_MNumberField, _MOrder, _MOrderField)
        if isinstance(R, _MPolyRingZQ) or (isinstance(R, nf) and not isinstance(P, _MPolyRingZQ)):
            P, R = R, P
        # Other pairs (e.g. reals or matrices with polynomials) need
        # the ordinary compatibility check below, not a lift into P.
        if isinstance(P, _MPolyRingZQ) and (R is None or R is _ZZ or R is _QQ or isinstance(
                R, (_MPolyRingZQ, _MFFPolyRing, _MFinField) + nf)):
            if isinstance(R, _MPolyRingZQ):
                if R._base is _sp.QQ:
                    P = R
            elif R is not None and R is not _ZZ and not (R is _QQ and P._base is _sp.QQ):
                raise MagmaError("Incompatible sequences", "'cat'", True, pos)
            element = _sp.Polynomial
        elif isinstance(P, nf) and (R is None or R is _ZZ or R is _QQ or isinstance(R, nf)):
            P = _nf_universe(P, R)
            if P is None:
                raise MagmaError("Incompatible sequences", "'cat'", True, pos)
            element = _MNFElt
        else:
            element = None
        if element is not None:
            # Count only newly constructed elements, before expanding ranges.
            keep = lambda v: v is _UNDEF or isinstance(v, element) and Parent(v) is P
            if sum(s.size() if isinstance(s, MRange) else sum(1 for v in s if not keep(v))
                   for s in (a, b)) > _COLLECT_MAX:
                raise _collect_refusal()
            # As for literals, an inferred ring fixes writes and survives
            # Remove without changing membership into a structure test.
            declared = any(getattr(s, "universe", None) is P for s in (a, b))
            t = MSeq((), P if declared else None)
            if not declared:
                t._inf = P
            for s in (a, b):
                for v in s:
                    y = v if keep(v) else _coerce_struct(v, P)
                    if y is _NOCOERCE:
                        raise MagmaError("Incompatible sequences", "'cat'", True, pos)
                    t.append(y)
            return t
        ua, ub = _universe(a), _universe(b)
        if any(w and (isinstance(w[1], (_MVectorSpace, _MSubspace, _MVector)) or isinstance(w[1], _MFFVec) and _space_of(w[1])) for w in (ua, ub)):
            return _more().cat_vectors(a, b, ua, ub, pos)
        if not (P is R and (P is _ZZ or P is _QQ)) or isinstance(getattr(a, "universe", None), (MSet, MSeq, MRange)):
            t = _more().cat(a, b, pos)
            if t is not None:
                return t
        if ua and ub:
            if ua[0] == "elt" and ub[0] == "elt":
                ok = _compatible(ua[1], ub[1])
            elif ua[0] == ub[0] == "struct":
                ok = _udesc(ua[1]) == _udesc(ub[1])
            else:
                e, u = (ua[1], ub[1]) if ua[0] == "elt" else (ub[1], ua[1])
                d, du = _desc(e), _udesc(u)
                ok = d is not None and du is not None and _common(d, du) is None
            if not ok:
                raise MagmaError("Incompatible sequences", "'cat'", True, pos)
        u = getattr(a, "universe", None) or getattr(b, "universe", None)
        items = list(a) + list(b) if u is not None else _zq_items(list(a) + list(b), "'cat'")
        sample = getattr(a, "sample", None) or getattr(b, "sample", None)
        rows = [y for y in (_stands_for(s) for s in (a, b) if isinstance(s, MSeq)) if isinstance(y, (MSeq, MRange))] if u is None else ()
        if rows:
            items, sample = _more().cat_rows(items, rows, pos)
        t = MSeq(items, u, sample)
        if u is None and all(r is None or r is _ZZ or r is _QQ for r in (P, R)):
            t._inf = _QQ if P is _QQ or R is _QQ else P or R
        return _carry(t, a, b)
    if isinstance(a, MList) and isinstance(b, MList):
        return MList(list(a) + list(b))
    raise _bad_types("cat", (a, b), pos)


def _cat_field(a, b, pos, old=None):
    """The finite field a cat b is over, as Magma 2.18-5's: the smallest
    field containing both sides' fields (a side's universe, or its
    elements'), the integers going in ([GF(4) | ] cat [1, 2] is [ 1, 0 ],
    [GF(4) | ] cat [GF(8) | ] over GF(2^6)); two characteristics, or the
    rationals, Magma's error.  None when the sides hold other values, or
    are one field's elements made without it: as before."""
    # (each field once, by its identity: the sides are walked, never copied)
    fields, rational, declared = {}, False, False
    for s in (a, b):
        # Include an inferred ring even if Remove emptied the sequence.
        u = _fixed_universe(s)
        if isinstance(u, _MFinField):
            fields[id(u.K)] = u
            declared = True
        elif u is _QQ:
            rational = True
        elif u is not None and u is not _ZZ:
            return None
        if isinstance(s, MRange):
            continue  # (integers)
        w = _universe(s, fixed=True)
        for x in _itertools.chain(s, [w[1]] if w is not None and w[0] == "elt" else []):
            if x is _UNDEF:
                continue
            if _is_ff(x):
                K = x.parent()
                if id(K) not in fields:
                    fields[id(K)] = _ffwrap(K)
            elif isinstance(x, (_Fraction, _sa.Rational)):
                rational = True
            elif not _int(x):
                return None
    if not fields:
        return None
    fields = list(fields.values())
    if rational or len({F.p for F in fields}) > 1:
        raise MagmaError("Incompatible sequences", "'cat'", True, pos)
    U = max(fields, key=lambda F: F.n)
    if _ff_conflict(fields):
        raise _FFRefusal("Incompatible sequences", "'cat'", True, pos)
    if any(U.n % F.n for F in fields):
        n = 1
        for F in fields:
            n = n * F.n // _math.gcd(n, F.n)
        try:
            U = GF(U.p, n)
        except MagmaError as e:
            raise MagmaError(str(e), "'cat'", True, pos)
    elif not declared and all(F is U for F in fields) and all(x is _UNDEF or _is_ff(x) for s in (a, b) for x in s):
        # (an inferred field takes the ordinary sequence path, with the same copies)
        _admit_field_cat(len(a) + len(b), old)
        return None
    return U


def _set_sides(a, b, op, pos, message):
    """The operands of a set operation over one universe, a and b put in one finite field first, and (last) an element
    of that universe when it is known (else None), as (a, b, A, B, w) (set_sides, lib/_magma_universe.py)."""
    if all((u is None or u is _ZZ) and (s.items or getattr(s, "_wit", None) is None) and all(type(x) is int for x in s.items)
           for s in (a, b) for u in (_fixed_universe(s),)):
        return a, b, a, b, 0 if a.items and b.items else None
    return _more().set_sides(a, b, op, pos, message)


def _over(t, op, a, b, A, w, pos, mode="any"):
    """t, the result of a set operation on a and b, over the universe they meet in: that of the element w when a was put
    into it (A is another set), else as _set_result has it, an empty t standing for w's."""
    U = _points_pair(a, b, op, pos)
    if U is not None:
        t.universe = U
        return t
    if w is not None and A is not a:
        return _more().over(t, w, a, b)
    t = _set_result(t, op, a, b, pos, "No valid universe containing all elements", mode=mode)
    return t if w is None else _more().sided(t, w)


def _join(a, b, pos=None):
    a, b = _in_plane(a, b)
    _points_pair(a, b, "join", pos)
    a, b, A, B, w = _set_operands("join", a, b, pos, "No valid universe containing all elements")
    k = _set_kind(a, b)
    return _over(MSet(_members(A, k) + _members(B, k), k), "join", a, b, A, w, pos)


def _members(s, kind):
    """The elements of the set s, for a result of that kind; matrices over a
    finite field in any order where the result has none (_check_order)."""
    if kind != "indexed" and s.items and isinstance(s.items[0], _MFFMat):
        return s.items if s.kind != "multi" else [x for x in s.items for _ in range(s.keys[_key(x)][1])]
    return list(s)


def _set_kind(a, b):
    """The kind of a join, meet, diff or sdiff of a and b, as Magma 2.18-5's: an indexed set's with an indexed or an
    enumerated set second, its own kind; any other mix, an enumerated set."""
    if a.kind == b.kind or (a.kind == "indexed" and b.kind == "set"):
        return a.kind
    return "set"


def _set_order(r):
    """An indexed set made by meet, diff or sdiff, in the order Magma 2.18-5 gives it: its elements' order as an
    enumerated set's ({@ 2, 1 @} diff {@ @} is {@ 1, 2 @}), not the operands' (join keeps them in order)."""
    if r.kind == "indexed":
        try:
            r.items = MSet(r.items, "set").ordered()
        except MagmaError:
            pass  # (elements whose set order is Magma's own, not modelled (vectors, groups): the operands' order, as before)
    return r


def _multiplicity(x, s):
    """x's multiplicity in the multiset s (equal elements of one universe)."""
    e = s.keys.get(_key(x))
    if e is None:
        e = next((s.keys[_key(y)] for y in s.items if _cmpeq(x, y)), None)
    return 0 if e is None else e[1]


def Multiplicity(s, x):
    if not isinstance(s, MSet) or s.kind != "multi":
        raise _bad_types("Multiplicity", (s, x))
    return _multiplicity(_lift("Multiplicity", s, x), s)


def _multi_counts(a, b, count):
    """The multiset of a's elements, each count(its multiplicity in a, in b)
    times (meet: the least; diff: the excess over b's)."""
    out = []
    for x in a.items:
        out.extend([x] * count(a.keys[_key(x)][1], _multiplicity(x, b)))
    return MSet(out, "multi")


def _meet(a, b, pos=None):
    if _MADE and (isinstance(a, _MADE) or isinstance(b, _MADE)):
        return _made().meet(a, b, pos)
    if _is_perm_group(a) and _is_perm_group(b):
        _groups().show_points(a)
        _groups().show_points(b)
        raise MagmaError("the intersection of permutation groups is not supported yet", "'meet'", True, pos)
    if isinstance(a, _MFinField) and isinstance(b, _MFinField):
        return _ffmore().field_meet(a, b, pos)
    a, b = _in_plane(a, b)
    _points_pair(a, b, "meet", pos)
    a, b, A, B, w = _set_operands("meet", a, b, pos, "No valid universe containing all elements")
    if a.kind == b.kind == "multi":
        r = _multi_counts(A, B, min)
    else:
        k = _set_kind(a, b)
        found = _finder(B)
        r = MSet((x for x in _members(A, k) if found(x)), k)
    return _set_order(_over(r, "meet", a, b, A, w, pos, mode="meet"))


def _diff(a, b, pos=None):
    a, b = _in_plane(a, b)
    _points_pair(a, b, "diff", pos)
    a, b, A, B, w = _set_operands("diff", a, b, pos, "No valid universe containing all elements")
    if a.kind == b.kind == "multi":
        r = _multi_counts(A, B, lambda m, n: max(m - n, 0))
    else:
        k = _set_kind(a, b)
        found = _finder(B)
        r = MSet((x for x in _members(A, k) if not found(x)), k)
    return _set_order(_over(r, "diff", a, b, A, w, pos, mode="first"))


def _sdiff(a, b, pos=None):
    a, b = _in_plane(a, b)
    _points_pair(a, b, "sdiff", pos)
    a, b, A, B, w = _set_operands("sdiff", a, b, pos, "No valid universe containing all elements")
    k = _set_kind(a, b)
    if k == "multi":
        # (each element as often as its two multiplicities differ)
        excess = lambda m, n: max(m - n, 0)
        r = MSet(_members(_multi_counts(A, B, excess), k) + _members(_multi_counts(B, A, excess), k), k)
    else:
        in_a, in_b = _finder(A), _finder(B)
        r = MSet([x for x in _members(A, k) if not in_b(x)] + [x for x in _members(B, k) if not in_a(x)], k)
    return _set_order(_over(r, "sdiff", a, b, A, w, pos))


def _plain_in(R, x):
    """Whether x is an element of the integers, the rationals or the strings R as it stands."""
    return type(x) in ((int,) if R is _ZZ else (_Fraction, _sa.Rational) if R is _QQ else (str,) if R is str or _udesc(R) == ("Str",) else ())


def _tuple_kinds(s):
    """The kinds of the coordinates of the tuples in s, one for all of them, integers, rationals, strings or booleans; or
    None."""
    if type(s[0]) is not MTuple:
        return None
    kinds = tuple(map(_KINDS.get, map(type, s[0])))
    return None if None in kinds or any(type(x) is not MTuple or tuple(map(_KINDS.get, map(type, x))) != kinds for x in s) else kinds


def _same_plain(U, V):
    """Whether two universes are the same one as they stand: one object, or products of the same rings."""
    if isinstance(U, _MPairUniverse) and isinstance(V, _MPairUniverse):
        return len(U.rings) == len(V.rings) and all(map(_same_plain, U.rings, V.rings))
    return U is V or _udesc(U) == ("Str",) == _udesc(V)


def _cat_part(a, b, pos=None):
    """S[1] cat:= b, r`a cat:= b, a the part: in place as Append(~S[1], x) (_append_part)."""
    return _cat_own(a, b, pos, _part)


def _cat_own(a, b, pos=None, own=None):
    """a cat:= b for a variable's own a (own: what gives the collection to write into, _mine).  Integers, rationals, strings
    and tuples of them that are in a's universe as they stand are put into it in place, and so is what a list b holds into a
    list a; every other pair goes through _cat."""
    if type(a) is MList and type(b) is MList:
        # (as Append(~H, x) does: a list has no universe, and what it holds isn't copied again for each cat:=)
        b = _own(b)  # (all of it at once, so that _own asks for room for all of it; and H cat:= H)
        a = (own or _mine)(a)
        if own is not None:
            return _Kept(a, b)
        a.extend(b)
        return _Kept(a)
    if type(a) is MSeq and (type(b) is MSeq or type(b) is MRange and _fixed_universe(a) is _ZZ) and len(a) and len(b):
        U = _fixed_universe(a)
        if type(b) is MRange or b.universe is None or _same_plain(a.universe, b.universe):
            if U is None and a.universe is None and type(a[0]) is str:
                U = str
            if isinstance(U, _MPairUniverse):
                n = len(U.rings)
                fits = all(type(x) is MTuple and len(x) == n and all(map(_plain_in, U.rings, x)) for x in b)
            else:
                fits = type(b) is MRange or (U is _ZZ or U is _QQ or U is str) and all(_plain_in(U, x) for x in b)
            kinds = None
            if U is None and a.universe is None:
                # (tuples with a string or a boolean, whose product isn't recorded: a's are looked through once, _kinds)
                kinds = getattr(a, "_kinds", None) or _tuple_kinds(a)
                fits = fits or kinds is not None and kinds == _tuple_kinds(b)
            if fits:
                b = list(b)  # (S cat:= S)
                a = (own or _mine)(a)
                a._kinds = kinds
                if own is not None:
                    return _Kept(a, b)
                a.extend(b)
                return _Kept(a)
    return _cat(a, b, pos, replacing=True)


def _apart_as_polynomials(a, b):
    """Whether a and b are polynomials in one variable, over the integers, the rationals or finite fields, of two rings."""
    if not all(isinstance(x, _MFFPoly) or _zq_poly(x) for x in (a, b)):
        return False
    return (a.R if isinstance(a, _MFFPoly) else a._ring._base) is not (b.R if isinstance(b, _MFFPoly) else b._ring._base)


def _opassign(f, a, b, pos, name):
    """x div:= y and the other keyword assignments (src/magma.ts): f's value,
    and an error of f's named after the assignment, at it, as Magma 2.18-5
    says it: "Runtime error in 'div:=': Division by zero"; a bad argument
    with no types listed, as for x +:= y (_bad_types)."""
    try:
        if f is _cat:
            return _cat(a, b, pos, replacing=True)
        if f is _cat_own:
            return _cat_own(a, b, pos)
        if f is _cat_part:
            return _cat_part(a, b, pos)
        if name in ("div:=", "mod:=") and _apart_as_polynomials(a, b):
            # (f div g goes to a ring that holds both; the assignment doesn't change f's ring)
            raise MagmaError("Arguments are not compatible\nArgument types given: %s ~, %s" % (_ext_type(a), _ext_type(b)), "'%s'" % name, True, pos)
        return f(a, b, pos)
    except MagmaError as e:
        if e.where == "'%s'" % name[:-2]:
            if str(e).startswith("Bad argument types"):
                raise MagmaError("Bad argument types", "'%s'" % name, True, pos)
            e.where, e.pos = "'%s'" % name, e.pos or pos
        raise


def _and(a, b, pos=None):
    return _logic("and", a, b, pos) and b


def _or(a, b, pos=None):
    return _logic("or", a, b, pos) or b


def _xor(a, b, pos=None):
    return _logic("xor", a, b, pos) != b


def _logic(op, a, b, pos):
    """a, if a and b are both booleans (b and:= c, b or:= c, b xor:= c)."""
    if not isinstance(a, bool) or not isinstance(b, bool):
        raise MagmaError("Bad argument types", "'%s'" % op, True, pos)
    return a


def _reduce(op, s, pos=None):
    global _cat_small
    if isinstance(s, MSeq) and any(x is _UNDEF for x in s):
        raise MagmaError("All of the sequence elements must be defined" if op in ("+", "*") else "Undefined sequence element", "'&%s'" % op, True, pos)
    if not _is_collection(s) or type(s) is MTuple and op != "*" or op == "cat" and isinstance(s, MList):  # (&* alone takes a tuple, as Magma's)
        raise _bad_types("&" + op, (s,), pos)  # (Integers(5): a structure, no collection)
    items = _matalg().unordered(s, op) if op in ("+", "*") and isinstance(s, MSet) and _ff_lin_in(s) else list(_kept_elements(s))
    if op in ("and", "or") and not all(isinstance(x, bool) for x in items):
        raise _bad_types("&" + op, (s,), pos)
    if op == "cat" and (isinstance(s, (MSet, MRange)) or (not isinstance(items[0], (str, MSeq, MRange, MList, _IsoNotModelled)) if items else _of_numbers(s))):
        raise _bad_types("&cat", (s,), pos)  # (&cat[7] was 7, &cat{[1,2]} was [1,2]: Magma's takes a sequence of strings or of sequences)
    if not items:
        if op in ("+", "*"):
            return _empty_identity(op, s, pos)
        if op == "and":
            return True
        if op == "or":
            return False
        if op == "cat":
            return MSeq()
        raise MagmaError("Illegal null sequence")
    r = items[0]
    grown = False  # (whether r is a sequence made here)
    for x in items[1:]:
        if isinstance(r, _FFLIN) and op in ("+", "*"):
            # (as r + x and r * x, a number of the matrices' universe as its scalar matrix)
            r = _add(r, x, pos) if op == "+" else _mul(r, x, pos)
        elif op in ("+", "*"):
            for y in (r, x):
                if isinstance(y, _NOARITH):
                    raise MagmaError("Operation not defined on elements of type %s" % _type(y), "'&%s'" % op, True, pos)
            r = _add(r, x, pos, "&+") if op == "+" else _mul(r, x, pos, "&*")
        elif op == "cat":
            if (grown and r and type(r) is MSeq and type(x) is MSeq and isinstance(r.universe, _MFinField) and x.universe is r.universe
                    and (len(r) + len(x)) * _CAT_SLOT_BYTES < _HEAP_CHECK_BYTES):
                _cat_small -= len(x) * _FIELD_REF_BYTES
                r.extend(x)  # (a copy for each of 5000 pairs was garbage enough for V8 to end the process at 96 MiB)
                continue
            r, grown = _cat(r, x), True
        elif op == "and":
            r = r and x
        elif op == "or":
            r = r or x
        elif op == "join":
            r = _join(r, x)
        elif op == "meet":
            r = _meet(r, x)
        else:
            raise MagmaError("unknown reduction &%s" % op)
    return r


def _of_numbers(s):
    """Whether the empty sequence s is one of numbers, by its universe or by what was in it."""
    u = getattr(s, "universe", None)
    if u is None:
        return _provenance(s) in ("int", "field")
    return u is _ZZ or u is _QQ or isinstance(u, (_MFinField, _MResRing, RealField_, _NFField))


def _empty_identity(op, s, pos):
    """&+ and &* of the empty collection s: the zero or the one of its
    universe, as Magma's (checked against Magma 2.18, astra2's WA-027): of
    a declared one ([RealField(15) | ] gives 0.000000000000000, [K | ] K's
    0), of the integers (a range, [Integers() | ], one emptied of its
    integers), of the rationals one emptied of its rationals, of an emptied
    one's witness (_remember); Magma's "Illegal null sequence" (set) for a
    written empty one ([], {}, an empty comprehension); else refused."""
    k = 0 if op == "+" else 1
    where = "'&%s'" % op
    unsupported = lambda: MagmaError("&%s of an empty collection of this universe is not supported yet" % op, where, True, pos)
    if isinstance(s, MRange):
        return k
    u = getattr(s, "universe", None)
    if u is None:
        u = _points_space(s)
    if u is _ZZ:
        return k
    if u is not None:
        if u is _QQ:
            return _qelt(k)
        if isinstance(u, (RealField_, _NFField, _sp.PolynomialRing_)):
            return u(k)
        if isinstance(u, (_MFinField, _MFFPolyRing, _MResRing)) or (k and _is_perm_group(u)):
            return _coerce(u, k, pos)
        if isinstance(u, (_MOrder, _MOrderField)):
            return u._magma_coerce(k)
        if getattr(u, "_collects", False) or isinstance(u, _ECurveQ):
            if k:
                raise MagmaError("Universe has no one element", where, True, pos)
            return _coerce(u, 0, pos)
        if isinstance(u, _smat.MatrixSpace_):
            m, n = u.nrows(), u.ncols()
            if k and m != n:
                raise MagmaError("Universe has no one element", where, True, pos)
            return _MMatrix(u.base_ring(), [[k if i == j else 0 for j in range(n)] for i in range(m)], n)
        raise unsupported()
    w = getattr(s, "_wit", None)
    if isinstance(w, _MModMat):
        # (a module of matrices has a zero but no one, square or not, as
        # Magma's: the correctness review's CORR-CA8-2)
        if k:
            raise MagmaError("Universe has no one element", where, True, pos)
        n = w.nrows()
        return _MModMat(w._base, [[0] * n for _ in range(n)], n)
    if w is not None:
        z = _elt_into(k, w)
        if z is None or z is _NOCOERCE:
            raise unsupported()
        return z
    p = _provenance(s)
    if p == "int":
        return k
    if p == "field" and getattr(s, "_inf", None) is _QQ:
        return _qelt(k)
    if p == "null" and getattr(s, "kind", None) != "multi":
        raise MagmaError("Illegal null set" if isinstance(s, MSet) else "Illegal null sequence", where, True, pos)
    raise unsupported()


def _gen_word(R, word, pos=None):
    """S.[i, j, ...]: the word (monomial) in S's generators, as Magma's free
    algebras and Lie algebras have it: not modelled."""
    raise MagmaError("a word in the generators, S.[i, j, ...], is not supported yet", "'.'", True, pos)


def _gen_sequence(R, name, pos):
    """R<[t]> binds t to the generators in index order, named t[1], t[2], ..."""
    if isinstance(R, _MSubspace):
        # (the generators as they were given, W.1, W.2, ..., not the echelonized basis)
        _vspace_admit(R, R._gen_count(), "'AssignNames'")
        return MSeq([R._magma_gen(i) for i in range(1, R._gen_count() + 1)], R)
    if isinstance(R, (_MVectorSpace, _MFFVecSpace)):
        return Basis(R)  # includes admission of all the entries of a full basis
    if _is_perm_group(R):
        n = _ngens(R)
        if n > _COLLECT_MAX:
            raise _collect_refusal()
        return MSeq([_gen(R, i, pos) for i in range(1, n + 1)], R)
    if isinstance(R, (_MFinField, _NFField, _sp.PolynomialRing_, _MPolyVariable, _MFunRat)):
        _assign_gen_names(R, [name + "[1]"], pos)
        return MSeq([_gen(R, 1, pos)], R)
    if isinstance(R, _MMRing):
        if R.n > _COLLECT_MAX:
            raise _collect_refusal()
        _assign_gen_names(R, ["%s[%d]" % (name, i) for i in range(1, R.n + 1)], pos)
        return MSeq([_gen(R, i, pos) for i in range(1, R.n + 1)], R)
    raise MagmaError("a generator sequence for this structure is not supported yet", "'AssignNames'", True, pos)


def _gen_name(R, k, pos):
    """The k-th name of R<x, ...> := value bound: Name(R, k) where Magma names that structure one generator at
    a time (_NAMED_ONE_BY_ONE), its refusal at the k-th name (pos), the earlier names bound; else R.k."""
    head = _ext_type(R).split("[")[0]
    if head in _NAMED_ONE_BY_ONE:
        n = (None if head in ("FldRat", "FldRe", "RngIntRes") else 1 if head == "RngInt" else
             _ngens(R) if head == "GrpPerm" else R.n if isinstance(R, _MVectorSpace) else
             R._gen_count() if isinstance(R, _MSubspace) else Dimension(R))
        if n is None:
            raise MagmaError("Bad argument types", "'Name'", True, pos)
        if k > n:
            raise MagmaError("Argument 2 (%d) should be in the range [%d .. %d]" % (k, -n if head == "GrpPerm" else 1, n),
                             "'Name'", True, pos)
        if head == "RngInt":
            return 1  # (Name(Integers(), 1), as Magma's)
    return _gen(R, k, pos)


def _gen(R, i, pos=None):
    if isinstance(R, (_MFinField, _NFField, _MFFPolyRing, _MFunRat)):
        # (one generator: an index that isn't an integer is Bad argument types, another integer Magma's own
        # words for the structure, checked against Magma 2.18)
        if isinstance(i, bool) or not isinstance(i, int):
            raise _bad_types(".", (R, i), pos)
        if abs(i) >= 1 << 30 and isinstance(R, _MFinField):
            raise MagmaError("Argument 2 (%d) is too large" % i, "'.'", True, pos)
        if i != 1 and isinstance(R, _MFinField):
            raise MagmaError("Argument 2 (%d) should be in the range [1 .. 1]" % i, "'.'", True, pos)
        if i != 1 and isinstance(R, _NFField):
            raise MagmaError("Value for name index (%d) should be in the range [1..1]" % i, "'.'", True, pos)
    if isinstance(R, _sfrac.PrincipalIdeal) and R.ring() is _sp.ZZ:
        raise _bad_types(".", (R, i), pos)
    if isinstance(R, _MSymGroup) and _int(i) and i == 0:
        return R._identity()
    if hasattr(R, "_magma_gen"):
        try:
            return R._magma_gen(i)
        except MagmaError as e:
            if e.pos is None and e.where == "'.'":
                e.pos = pos  # (at the ., as Magma shows it)
            raise
    if not callable(getattr(R, "gen", None)):
        # (not a Python AttributeError)
        raise MagmaError("generators of this structure (its .i) are not supported yet")
    if isinstance(i, bool) or not isinstance(i, int):
        raise _bad_types(".", (R, i), pos)  # (R.m of a string m: Magma's)
    n = R.ngens() if callable(getattr(R, "ngens", None)) else 1
    if not 1 <= i <= n:
        raise MagmaError("Value for name index (%d) should be in the range [1..%d]" % (i, n), "'.'", True, pos)
    return R.gen(i - 1)


def _scalar_into_zq(R, x, pos):
    """x, a scalar to go into R, polynomials or matrices over Z or Q: a
    residue or a prime field's element is the integer it lifts to over Z (a
    polynomial over the field, its coefficients), and goes nowhere over Q;
    a boolean, a string, a tuple or a vector is no scalar.  Others as they are."""
    if isinstance(x, (bool, str, MTuple, _MVector)):
        raise MagmaError("Illegal coercion", "'!'", True, pos)
    if isinstance(x, _MFunRatElt) and isinstance(R, _sp.PolynomialRing_):
        return _ratfun().into_polynomials(R, x, pos)
    if isinstance(x, (_MResElt, _MFFPoly)) or _is_ff(x):
        if R.base_ring() != _sp.ZZ:
            raise MagmaError("Illegal coercion", "'!'", True, pos)
        if not isinstance(x, _MFFPoly):
            return _coerce(_ZZ, x, pos)
        c = [_coerce(_ZZ, y, pos) for y in x.p.list()]
        if isinstance(R, _sp.PolynomialRing_):
            return c
        if len(c) > 1:
            raise MagmaError("Illegal coercion", "'!'", True, pos)
        return c[0] if c else 0
    if isinstance(R, _sp.PolynomialRing_):
        if isinstance(x, MReal):
            if R.base_ring() is _sp.ZZ:
                raise MagmaError("coercion of a real number into a polynomial ring over the integers is not supported yet", "'!'", True, pos)
            raise MagmaError("Illegal coercion", "'!'", True, pos)
        if R.base_ring() is _sp.ZZ and (isinstance(x, _Fraction) and x.denominator != 1 or _zq_poly(x) and any(c.denominator != 1 for c in x._c)):
            raise MagmaError("Illegal coercion", "'!'", True, pos)
    return x


def _points_of(E):
    """The set of points of a curve over the rationals."""
    import _magma_curves
    return _magma_curves.MPointSetQ(E)


def _over_residues(R):
    """Whether R is a space of matrices over Integers(m) or of real numbers, whose elements _magma_matalg.into_space makes."""
    return isinstance(R, (_smat.MatrixSpace_, _MModSpace)) and (getattr(R, "_magma_ring", None) or "-")[0] in ("M", "R")


def _coerce(R, x, pos=None):
    try:
        if isinstance(R, _MFFMatSpace) and not R.algebra and isinstance(x, (MSeq, MRange)):
            return _ffmore()._ffm_from_sequence(R, x, pos)
        if isinstance(R, _MFFMatSpace) and R.m == R.n and (R.algebra or x != 0) and (_int(x) or _is_ff(x)):
            return _matrix_coerce(R, x)
        if isinstance(R, _MATRIX_SPACES) and isinstance(x, (_smat.Matrix, _MFFMat)):
            return _matrix_coerce(R, x)
        if _over_residues(R) and not isinstance(x, (MSeq, MRange, MSet, MTuple)):
            y = _matalg().into_space(R, x)
            if y is _NOCOERCE:
                raise MagmaError("Illegal coercion", "'!'", True, pos)
            return y
        if isinstance(x, (MSeq, MRange)) and _over_residues(R):
            return _matalg().from_entries(R, x, pos)
        if _MADE and isinstance(x, _MADE):
            x = _made().representative(R, x, pos)
        if hasattr(R, "_magma_coerce"):
            return R._magma_coerce(x)
        if isinstance(R, _ECurveQ):
            return _points_of(R)._magma_coerce(x)
        if isinstance(R, _sp.PolynomialRing_) and isinstance(x, (MSeq, MRange)):
            # P ! [c0, c1, ...]: each coefficient coerced into the base
            # ring as ! would (Q ! [1, 2] is 1/2)
            _admit_poly_ranges(x)
            K = _ZZ if R.base_ring() is _sp.ZZ else _QQ
            cs = []
            for k, c in enumerate(x):
                try:
                    cs.append(_coerce(K, c, pos))
                except MagmaError:
                    raise MagmaError("Cannot coerce sequence element %d into the coefficient ring" % (k + 1), "'!'", True, pos)
            return R(cs)
        if isinstance(R, (_sp.PolynomialRing_, _smat.MatrixSpace_)):
            x = _scalar_into_zq(R, x, pos)
        if isinstance(R, (bool, int, str, _Fraction)):
            # (a number, a boolean or a string is no structure: Magma 2.18-5's #K!3 with #K = 7)
            raise MagmaError("Illegal coercion", "'!'", True, pos)
        if not callable(R):
            raise MagmaError("coercion (!) into this structure is not supported yet", "'!'")
        return R(x)
    except MagmaError as e:
        # (a coercion's error is at its !, as Magma shows it)
        if e.pos is None and e.where == "'!'":
            e.pos = pos
        raise


def _apply(f, x, pos=None):
    """x @ f, its "@" at pos: the application being made there (_CALLPOS),
    so that a map's error is said at the "@", as Magma's, not at an
    enclosing call's "("."""
    if not callable(f) or isinstance(f, (bool, int, _Fraction, str)):
        # (x @ n of a number: 3 @ #S @ F applies #S first; Magma's error at the @, never Python's)
        raise _bad_types("@", (x, f), pos)
    if pos is None:
        return f(x)
    _CALLPOS.append((pos, None))
    try:
        return f(x)
    finally:
        _CALLPOS.pop()


# ------------------------------------------------------------------ reals

# A rational made a real has parts of at most this many bits (about 301000
# decimal digits): decided from bit lengths, before any decimal conversion
# (HARD-C68-1)
_REAL_PART_BITS = 10 ** 6


def _admit_real_parts(n, d):
    if abs(n).bit_length() > _REAL_PART_BITS or d.bit_length() > _REAL_PART_BITS:
        raise MagmaError("a real from a rational with a numerator or denominator of more than %d bits is not supported yet" % _REAL_PART_BITS)


def _shown(prec):
    """The significant digits a real of RealField(prec) prints: prec, but
    never fewer than 2 (RealField(1)!(5/2) is 2.5, 1/3 there is 0.34, 0 is
    0.00; checked against Magma 2.18)."""
    return max(prec, 2)


# A real field's precision is at most this many digits: a higher one is
# refused before any of its numbers, or 10^prec, is made (HARD-762-1)
_REAL_PREC_MAX = 1000


def _admit_prec(prec):
    if prec > _REAL_PREC_MAX:
        raise MagmaError("a real field of precision more than %d is not supported yet" % _REAL_PREC_MAX)


_BITS = {}


def _bits(prec):
    """The bits of RealField(prec)'s numbers: the least b with 2^b >= 10^prec
    (Magma's: 100 for 30 digits, 167 for 50, 34 for 10, measured as the
    least k with 1 + 2^-k eq 1; CORR-C682-2)."""
    b = _BITS.get(prec)
    if b is None:
        _admit_prec(prec)
        b = _BITS[prec] = (10 ** prec).bit_length()
    return b


def _pow_pair(m, e, n, bits):
    """(m * 2^e)^n for m > 0 and n >= 0, as a pair (m', e'): exactly while
    it stays small, else by squaring, each step rounded to `bits` bits (64
    more than the real's, so that the one rounding to the real's own bits
    is Magma's but in a vanishing few cases); never a huge integer, so that
    a large n costs only its bits' steps."""
    if n * m.bit_length() <= 4 * bits:
        return m ** n, e * n

    def close(m, e):
        if m.bit_length() > bits:
            q, k = _round_bits(m, 1, bits)
            return q, e + k
        return m, e

    r, b = (1, 0), close(m, e)
    while n:
        if n & 1:
            r = close(r[0] * b[0], r[1] + b[1])
        n >>= 1
        if n:
            b = close(b[0] * b[0], 2 * b[1])
    return r


# A real's binary exponent is at most this (about 10^301030): past it, the
# number is refused rather than made (its digits would be huge)
_REAL_EXP_BITS = 10 ** 6


def _check_real_exponent(e):
    if abs(e) > _REAL_EXP_BITS:
        raise _real_range()


def _round_bits(n, d, bits):
    """The positive rational n/d rounded to `bits` significant bits, to
    nearest with ties to even, as (m, e): m * 2^e, 2^(bits-1) <= m < 2^bits."""
    k = bits - (n.bit_length() - d.bit_length())
    while True:
        N, D = (n << k, d) if k >= 0 else (n, d << -k)
        q, r = divmod(N, D)
        if q >> bits:
            k -= 1
        elif not q >> (bits - 1):
            k += 1
        else:
            break
    if 2 * r > D or (2 * r == D and q & 1):
        q += 1
        if q >> bits:
            q >>= 1
            k -= 1
    return q, -k


class MReal:
    """A real number of RealField(prec): a binary number of _bits(prec)
    significant bits, as Magma's, every operation rounded once to nearest
    (ties to even) from its exact result, and printed to `prec` significant
    decimal digits as Magma prints it (CORR-C682-1, CORR-C682-2)."""

    __slots__ = ("m", "e", "prec")  # value m * 2^e, |m| < 2^_bits(prec)

    def __init__(self, m, e, prec=None):
        if prec is None:
            prec = _real_default[0]
        self.prec = prec
        if m == 0:
            self.m, self.e = 0, 0
            return
        bits = _bits(prec)
        if abs(m).bit_length() > bits:
            q, k = _round_bits(abs(m), 1, bits)
            m, e = (q if m > 0 else -q), e + k
        self.m, self.e = m, e

    @staticmethod
    def of(x, prec=None):
        if isinstance(x, MReal):
            return x if prec is None or prec == x.prec else MReal(x.m, x.e, prec)
        if prec is None:
            prec = _real_default[0]
        if isinstance(x, bool):
            raise MagmaError("cannot convert a boolean to a real")
        if isinstance(x, int):
            return MReal(x, 0, prec)
        if isinstance(x, _Fraction):
            return MReal._frac(x, prec)
        if isinstance(x, float):
            return MReal._frac(_Fraction(x), prec)
        raise MagmaError("cannot convert %s to a real" % _type_of(x))

    @staticmethod
    def _frac(f, prec):
        """The rational f rounded once into RealField(prec).  (By its parts,
        in integers: a Fraction or Rational with big parts went through a JS
        number, CORR-56E-1.)"""
        n, d = int(f._numerator), int(f._denominator)
        if n == 0:
            return MReal(0, 0, prec)
        _admit_real_parts(n, d)
        q, e = _round_bits(abs(n), d, _bits(prec))
        r = MReal(0, 0, prec)
        r.m, r.e = (q if n > 0 else -q), e
        return r

    def frac(self):
        return _Fraction(self.m << self.e) if self.e >= 0 else _Fraction(self.m, 1 << -self.e)

    def __float__(self):
        return float(self.frac())

    def _p(self, o):
        return min(self.prec, o.prec) if isinstance(o, MReal) else self.prec

    def _o(self, o):
        """The other operand's value: an exact one coerced into this real's
        own field first, as Magma does (not at the default precision:
        RealField(50)!(10^40+1) - (10^40+1) is 0, CORR-C682-1); a real of
        a higher precision reduced to this one's (CORR-0C6-1)."""
        return MReal.of(o, min(self.prec, o.prec) if isinstance(o, MReal) else self.prec).frac()

    def _s(self, o):
        """This real's value, reduced to the other's precision where that
        is lower: two reals meet in the field of the lower (CORR-0C6-1)."""
        if isinstance(o, MReal) and o.prec < self.prec:
            return MReal.of(self, o.prec).frac()
        return self.frac()

    def __add__(self, o):
        return MReal._frac(self._s(o) + self._o(o), self._p(o)) if _real_ok(o) else NotImplemented

    __radd__ = __add__

    def __sub__(self, o):
        return MReal._frac(self._s(o) - self._o(o), self._p(o)) if _real_ok(o) else NotImplemented

    def __rsub__(self, o):
        return MReal._frac(self._o(o) - self._s(o), self._p(o)) if _real_ok(o) else NotImplemented

    def __mul__(self, o):
        return MReal._frac(self._s(o) * self._o(o), self._p(o)) if _real_ok(o) else NotImplemented

    __rmul__ = __mul__

    def __truediv__(self, o):
        d = self._o(o)
        if d == 0:
            raise MagmaError("Division by zero")
        return MReal._frac(self._s(o) / d, self._p(o))

    def __rtruediv__(self, o):
        return MReal.of(o, self.prec) / self

    def __pow__(self, n):
        if isinstance(n, int):
            if self.m == 0:
                if n < 0:
                    raise MagmaError("Division by zero")
                return MReal(0 if n else 1, 0, self.prec)
            bits = _bits(self.prec)
            m, e = _pow_pair(abs(self.m), self.e, abs(n), bits + 64)
            if n < 0:
                q, k = _round_bits(1, m, bits)
                m, e = q, k - e
            else:
                q, k = _round_bits(m, 1, bits)
                m, e = q, e + k
            _check_real_exponent(e)
            r = MReal(0, 0, self.prec)
            r.m, r.e = (-m if self.m < 0 and n % 2 else m), e
            return r
        return _real_pow(self, n)

    def __neg__(self):
        return MReal(-self.m, self.e, self.prec)

    def __abs__(self):
        return MReal(abs(self.m), self.e, self.prec)

    def __eq__(self, o):
        return _real_ok(o) and self._s(o) == self._o(o)

    def __hash__(self):
        return hash(self.frac())

    def __lt__(self, o):
        return self._s(o) < self._o(o)

    def __le__(self, o):
        return self._s(o) <= self._o(o)

    def __gt__(self, o):
        return self._s(o) > self._o(o)

    def __ge__(self, o):
        return self._s(o) >= self._o(o)

    def _dec(self):
        """The value to prec significant decimal digits: (m, e) with value
        about m * 10^e, 10^(prec-1) <= |m| < 10^prec (rounded to nearest)."""
        p = _shown(self.prec)
        f = abs(self.frac())
        n, d = f.numerator, f.denominator
        e = len(str(n)) - len(str(d)) - p
        while True:
            N, D = (n, d * 10 ** e) if e >= 0 else (n * 10 ** -e, d)
            q, r = divmod(N, D)
            if q >= 10 ** p:
                e += 1
            elif q < 10 ** (p - 1):
                e -= 1
            else:
                break
        if 2 * r > D or (2 * r == D and q % 2):  # (a tie to even, CORR-0C6-2)
            q += 1
            if q == 10 ** p:
                q //= 10
                e += 1
        return (q if self.m > 0 else -q), e

    def __repr__(self):
        p = _shown(self.prec)
        if self.m == 0:
            return "0." + "0" * p
        sign = "-" if self.m < 0 else ""
        dm, de = self._dec()
        d = str(abs(dm))
        e = de + len(d) - 1  # value = d[0].d[1:] * 10^e
        if 0 <= e < p:
            return sign + d[: e + 1] + "." + d[e + 1:]
        if -4 <= e <= -1:
            # (Magma: 0.0005000000000 in RealField(10), 5.000000000E-5)
            return sign + "0." + "0" * (-e - 1) + d
        return sign + d[0] + "." + d[1:] + "E" + str(e)


def _real_pow(a, n):
    """a^n for a real a and a rational or real n: rounded once, in a's field
    or, where n is a real of a lower precision, in n's, as Magma's."""
    p = min(a.prec, n.prec) if isinstance(n, MReal) else a.prec
    a, n = MReal.of(a, p), MReal.of(n, p)
    whole = n.e >= 0 or not n.m & ((1 << -n.e) - 1)
    odd = whole and n.e <= 0 and (n.m >> -n.e) & 1
    if a.m < 0 and not whole:
        # (no real number: Magma's is @NaN@)
        raise MagmaError("a power of a negative number that is not real (@NaN@ in Magma) is not supported yet")
    if n.m == 0:
        return MReal(1, 0, p)
    if a.m == 0:
        if n.m < 0:
            raise MagmaError("Division by zero")
        return a
    m, e = _pow_rounded(abs(a.m), a.e, n.m, n.e, _bits(p))
    r = MReal(0, 0, p)
    r.m, r.e = (-m if odd and a.m < 0 else m), e
    return r


def _pow_rounded(m, e, u, k, bits):
    """(m*2^e)^(u*2^k), m > 0 and u nonzero, rounded once to `bits` bits, ties
    to even: (q, l) for q*2^l, or (0, 0) below Magma's least real."""
    t = (m & -m).bit_length() - 1
    m, e = m >> t, e + t
    t = (u & -u).bit_length() - 1
    u, k = u >> t, k + t
    # An exact power first: only one can be halfway between two reals (the
    # odd part of the base is then a perfect 2^-k-th power).
    r, l, h = m, e, k
    while h < 0 and not l & 1 and (l or r > 1):
        q = _math.isqrt(r)
        if q * q != r:
            break
        r, l, h = q, l >> 1, h + 1
    if h >= 0 or r == 1 and l == 0:
        h = max(h, 0)
        if r == 1:
            l = l * u << h if not l or (l * u).bit_length() + h <= 64 else (1 if l * u > 0 else -1) << 64
            return _real_in_range(1 << bits - 1, l - bits + 1)
        if u > 0 and u.bit_length() + h <= 32 and (u << h) * (r.bit_length() - 1) <= 2 * bits + 64:
            q, c = _round_bits(r ** (u << h), 1, bits)
            return _real_in_range(q, l * (u << h) + c)
    # Else 2^q * e^x with x = n*log(a) - q*log(2), between bounds, until both
    # round to the same number.
    n = m.bit_length() - 1
    # (4*bits: with a larger exponent the power is out of range, however near 1 the base is)
    work = bits + 32 + abs(n + e).bit_length() + min(max(u.bit_length() + k, 0), 4 * bits + 64)
    while True:
        one = 1 << work
        lo, hi = (2 * b for b in _atanh_bounds(_Fraction(1, 3), one))  # log 2
        z = (0, 0) if m == 1 else _atanh_bounds(_Fraction(m - (1 << n), m + (1 << n)), one)
        c = n + e
        x = sorted((u * (min(c * lo, c * hi) + 2 * z[0]), u * (max(c * lo, c * hi) + 2 * z[1])))
        x = [v << k for v in x] if k >= 0 else [x[0] >> -k, -(-x[1] >> -k)]
        q = x[0] // hi if x[0] >= 0 else x[0] // lo
        if q > 4 * _REAL_EXP_BITS or x[1] < -(lo << 30):
            return _real_in_range(1, q)
        # (x between a and b, in units of 1/one; b - a is small)
        a, b = x[0] - q * (hi if q >= 0 else lo), x[1] - q * (lo if q >= 0 else hi)
        if a < 0 or b - a > one >> bits + 4:
            work = 2 * work
            continue
        term = total = one
        i = 0
        while term:
            i += 1
            term = term * a // (one * i)
            total += term
        # (each term is low by less than 2 units; e^b <= e^a * (1 + 2*(b - a)), e^a < 2.1)
        top = total + 2 * i + 4 + 5 * (b - a)
        v, w = _round_bits(total, 1, bits), _round_bits(top, 1, bits)
        if v == w:
            return _real_in_range(v[0], v[1] - work + q)
        work = 2 * work


def _real_in_range(m, e):
    """m*2^e as (m, e); (0, 0) below Magma's least real, about 2^-2^30."""
    if e + m.bit_length() <= -(1 << 30):
        return 0, 0
    if abs(e) > _REAL_EXP_BITS:
        raise _real_range()
    return m, e


def _real_range():
    return MagmaError("a real with a binary exponent of more than %d is not supported yet" % _REAL_EXP_BITS)


# The adapters register their types on first use, as for _magma_coeffpoly.
_MSeries = _MSeriesRing = _MComplex = _MComplexField = ()


class _AnalyticRefusal(MagmaError):
    """A missing series or complex operation cannot establish inequality."""


class _MAnalyticRing:
    def _magma_contains(self, x):
        if isinstance(x, _MAnalytic) and x.R is self:
            return True
        raise MagmaError("this membership test in a series or complex parent is not supported yet", "'in'")


class _MAnalytic:
    def _magma_parent(self):
        return self.R

    def __eq__(self, other):
        return self.R.binary("eq", self, other)

    def __neg__(self):
        return type(self)(self.R, -self.value)


def _analytic_binary(op, a, b):
    R = a.R if isinstance(a, _MAnalytic) else b.R
    return R.binary(op, a, b)


def PowerSeriesRing(R, prec=None):
    import _magma_series
    return _magma_series.SeriesRing(R, prec, False)


_laurent_fields = {}


def LaurentSeriesRing(R):
    import _magma_series
    # A quotient of rational power series uses the session's named field.
    if R is not _QQ:
        return _magma_series.SeriesRing(R, None, True)
    if R not in _laurent_fields:
        _laurent_fields[R] = _magma_series.SeriesRing(R, None, True)
    return _laurent_fields[R]


def O(x):
    if not isinstance(x, _MSeries):
        raise MagmaError("O of this argument is not supported yet", "'O'")
    return x.bigoh()


def Precision(x):
    if isinstance(x, _MSeries) and not x.R.laurent:
        raise _bad_types("Precision", (x,))
    raise MagmaError("Precision of this argument is not supported yet", "'Precision'")


_complex_fields = {}


def ComplexField(prec=None):
    import _magma_series
    if prec is None:
        prec = _real_default[0]
    if not _int(prec):
        raise _AnalyticRefusal("this complex precision is not supported yet")
    if prec not in _complex_fields:
        _complex_fields[prec] = _magma_series.ComplexField(prec)
    return _complex_fields[prec]


def Real(z):
    if not isinstance(z, _MComplex):
        raise MagmaError("Real of this argument is not supported yet", "'Real'")
    return z.part(z.value.real())


def Imaginary(z):
    if not isinstance(z, _MComplex):
        raise MagmaError("Imaginary of this argument is not supported yet", "'Imaginary'")
    return z.part(z.value.imag())


def _real_ok(o):
    return isinstance(o, (MReal, int, _Fraction, float)) and not isinstance(o, bool)


# A real literal with more significant digits, or a larger exponent once
# its leading and trailing zeros are folded in, is refused
_REAL_LITERAL_DIGITS = 10000
_REAL_LITERAL_EXP = 10000


def _real(s):
    """A real literal (1.5, 2., 3e10, 1.5e-3) as a real of the default
    field, converted exactly as Fraction(s) is: its insignificant zeros
    are folded into the exponent first, and a literal still out of
    bounds is refused, so 1e100000000 is never expanded (HARD-1CD-1)
    and no literal is rounded another way (CORR-9FA-1, CORR-54E-1)."""
    m = _re.fullmatch(r"(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?", s)
    if not m:
        return MReal._frac(_Fraction(s), _real_default[0])
    whole, frac, e = m.group(1) or "", m.group(2) or "", m.group(3) or "0"
    digits = (whole + frac).lstrip("0")
    stripped = digits.rstrip("0")
    if not stripped:
        return MReal(0, 0, _real_default[0])
    if len(stripped) > _REAL_LITERAL_DIGITS:
        raise MagmaError("a real literal of more than %d significant digits is not supported yet" % _REAL_LITERAL_DIGITS)
    big = len(e.lstrip("+-").lstrip("0")) > len(str(_REAL_LITERAL_EXP)) + 1
    exp = 0 if big else int(e) - len(frac) + len(digits) - len(stripped)
    if big or abs(exp) > _REAL_LITERAL_EXP:
        raise MagmaError("a real literal with an exponent of more than %d is not supported yet" % _REAL_LITERAL_EXP)
    return MReal._frac(_Fraction(int(stripped)) * _Fraction(10) ** exp, _real_default[0])


class RealField_:
    def __init__(self, prec=None):
        if prec is None:
            prec = _real_default[0]
        _admit_prec(prec)
        self.prec = prec

    def __repr__(self):
        return "Real field of precision %d" % self.prec

    def __call__(self, x):
        return MReal.of(x if _num(x) or isinstance(x, MReal) else _more().real_of(x), self.prec)

    _magma_coerce = __call__

    def _magma_contains(self, x):
        return _num(x) or isinstance(x, MReal) or _more().in_reals(x)

    def __eq__(self, other):
        return isinstance(other, RealField_) and other.prec == self.prec

    def __hash__(self):
        return hash(("RR", self.prec))


_real_default = [30]


def SetDefaultRealField(R):
    if not isinstance(R, RealField_):
        raise _bad_types("SetDefaultRealField", (R,))
    _real_default[0] = R.prec


def RealField(prec=None):
    if prec is None:
        prec = _real_default[0]
    # (as Magma checks it: an integer, positive; Magma's own bound is far
    # above ours, which RealField_ applies, HARD-762-1)
    if not isinstance(prec, int) or isinstance(prec, bool):
        raise _bad_types("RealField", [prec])
    if prec <= 0:
        raise MagmaError("Argument 1 is not positive", "'RealField'", True)
    return RealField_(prec)


# ------------------------------------------------------------------ printing

# Printing descends into nested values; a value nested deeper than this is
# refused before the host's recursion limit, in Magma's form (HARD-133-1)
_PRINT_DEPTH_MAX = 100
_print_depth = [0]
_print_at = [None]  # the container the depth was last charged for
_print_names = {}  # while a container is printed: {id: (structure, _global_name)}


def _nested(v, f, *args):
    """f(*args) one level deeper into the container v being printed (only
    containers come here, so a long flat sequence pays nothing).  Each
    container is charged once: _str, _inline and _atomic on the same v
    are one level (CORR-90E-1)."""
    if v is _print_at[0]:
        return f(*args)
    d, at = _print_depth[0], _print_at[0]
    if d >= _PRINT_DEPTH_MAX:
        raise MagmaError("printing a value nested more than %d deep is not supported yet" % _PRINT_DEPTH_MAX)
    _print_depth[0], _print_at[0] = d + 1, v
    try:
        return f(*args)
    finally:
        _print_depth[0], _print_at[0] = d, at
        if not d:
            _print_names.clear()


def _user_fn(v):
    return callable(v) and getattr(v, "_mparams", None) is not None


def _fn_text(f):
    """One of the program's own functions, as Magma prints one, anywhere: function(x, y) ... end function (_fninfo)."""
    kind = "procedure" if f._mproc else "function"
    return "%s(%s) ... end %s" % (kind, ", ".join(f._mparams), kind)


def _container(v):
    return isinstance(v, (MTuple, MSeq, MSet, MRec)) or type(v).__name__ == "MList"


def _atomic(v):
    if isinstance(v, (bool, int, str, _Fraction, MReal, _MResElt)) or isinstance(v, _MComplex) or _is_ff(v) or _user_fn(v) or type(v) is _Cell:
        return True
    if isinstance(v, _MNFElt) and v.parent()._quadratic and not isinstance(v, _MOrderFraction):
        # (a quadratic field's, as Magma prints them: [ 1, K.1 ]; another
        # number field's one to a line)
        return True
    if isinstance(v, MTuple):
        return _nested(v, lambda: all(_atomic(x) for x in v))
    if isinstance(v, _ECPointQ) or getattr(type(v), "_lazy_magma_type", None) in ("PtEll", "Pt"):
        # (a rational point, (x : y : 1): Magma lists them on lines of 80, as [ P, Q ], not one to a line)
        return True
    return False


def _no_set_of_sets(v):
    """Magma prints a set (or multiset) of two or more sets in an order of its own, which depends on how the set was
    made: two equal sets can print differently. Not modelled, so refused wherever it would be printed, not guessed."""
    if isinstance(v, MSet) and v.kind in ("set", "multi") and len(v.items) > 1 and any(isinstance(x, MSet) for x in v.items):
        raise MagmaError("printing a set of sets is not supported yet")


def _inline(v, in_tuple=False):
    """v on one line (as inside a tuple)."""
    return _nested(v, _inline1, v, in_tuple) if _container(v) else _inline1(v, in_tuple)


def _inline1(v, in_tuple):
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, str):
        return '"' + v + '"' if in_tuple and not isinstance(v, _Cat) else v
    if isinstance(v, MTuple):
        return "<" + ", ".join(_inline(x, True) for x in v) + ">"
    if isinstance(v, MRange):
        return _range_str(v)
    if isinstance(v, MRec):
        return v._str(0)  # (one without fields: rec<F | >)
    _no_set_of_sets(v)
    if isinstance(v, (MSeq, MSet)):
        o, c = _brackets(v)
        items = _items(v)
        if not items:
            return o.replace(" ", "") + c.replace(" ", "")
        return o + ", ".join(items) + c
    if v is None:
        return "None"
    if _is_ff(v):
        return _ff_str(v)
    if _user_fn(v):
        return _fn_text(v)
    if (isinstance(v, _smat.Matrix) or getattr(v, "_is_ffmatrix", False)) and v.ncols() and any(
            not isinstance(x, (int, _Fraction)) for r in v._rows for x in r):
        return _matalg().text(v)
    return repr(v)


def _range_str(v):
    if len(v) == 0:
        return "[]"
    if v.a == v.b:
        return "[ %d ]" % v.a  # (one element: no range, as Magma prints it)
    return "[ %d .. %d%s ]" % (v.a, v.b, "" if v.c == 1 else " by %d" % v.c)


def _brackets(v):
    if isinstance(v, MSeq):
        return "[ ", " ]"
    if getattr(type(v), "_gset", False):
        return "GSet{@ ", " @}"  # (an orbit, lib/_magma_groups.py)
    return {"set": ("{ ", " }"), "indexed": ("{@ ", " @}"), "multi": ("{* ", " *}")}[v.kind]


def _items(v):
    if isinstance(v, MSet) and v.kind == "multi":
        out = []
        for x in sorted(v.items, key=_sortkey) if all(_num(x) for x in v.items) else v.items:
            n = v.keys[_key(x)][1]
            out.append(_inline(x) + ("^^%d" % n if n > 1 else ""))
        return out
    items = v.ordered() if isinstance(v, MSet) else list(v)
    return ["undef" if x is _UNDEF else _inline(x) for x in items]


# While Sprint or Sprintf makes a string (the value it was given, in a
# tuple), not session output: Magma lays a value given that way out
# without the 80-column layout at any depth, keeping a nested value's
# line breaks, its elements a line each without indentation (checked
# against Magma 2.18, the string's characters themselves, CORR-173-1)
_SPRINT = [None]


_NOMOVE = [False]
# (set while a tuple prints a part over lines: a record there is followed
# by the tuple's ", " or ">", so its closer never takes column 80, _close)
_FOLLOWED = [False]


def _sprint_str(v, nowidth=True, col=None):
    """v as Sprint and Sprintf's %o make it a string; nowidth=False: as
    printf's %o writes it, without indentation but laid out on 80 columns
    (checked against Magma 2.18)."""
    old = _SPRINT[0]
    _SPRINT[0] = (v, nowidth)
    _NOMOVE[0] = not nowidth and bool(col)
    try:
        return _str(v, 0, col)
    finally:
        _SPRINT[0] = old
        _NOMOVE[0] = False


def _making_string():
    """Whether a string is being made: no width layout anywhere in it."""
    return _SPRINT[0] is not None and _SPRINT[0][1]


def _str(v, indent=0, col=None, tail=""):
    """Magma's printing of v (possibly over several lines), starting at
    column `col` (default: the indentation), followed by `tail` (the comma
    after an element of a sequence printed one element a line), which is
    laid out with v's last chunk, as Magma's printer does."""
    s, used = _nested(v, _str1, v, indent, col, tail) if _container(v) else _str1(v, indent, col, tail)
    return s if used else s + tail


def _str1(v, indent, col, tail):
    col = indent if col is None else col
    if _user_fn(v):
        return _fn_text(v), False
    if _is_err(v):
        return v._text(), False
    if callable(v) and getattr(v, "__wrapped__", None) is not None and globals().get(getattr(v, "__name__", None)) is v:
        # an intrinsic, as Magma prints one: its signatures, each with
        # Sagebrush's summary (not a Python function's repr)
        import _magma_docsearch
        return _magma_docsearch.intrinsic_text(v.__name__), False
    if isinstance(v, (_smat.Matrix, _MFFMat)) and (v.nrows() == 0 or v.ncols() == 0):
        m, n = v.nrows(), v.ncols()
        return "Matrix with %d row%s and %d column%s" % (m, "" if m == 1 else "s", n, "" if n == 1 else "s"), False  # (as Magma prints one)
    if indent and (isinstance(v, _smat.Matrix) or getattr(v, "_is_ffmatrix", False) or _is_perm_group(v)):
        # (inside a collection: each line at the element's indentation)
        return ("\n" + " " * indent).join(_inline(v).split("\n")) + tail, True
    if isinstance(v, _smat.MatrixSpace_):
        # (a matrix's parent: Magma's matrix algebra or R/KMatrixSpace, not
        # Sage's "Full MatrixSpace of ... dense matrices")
        R = v.base_ring()
        name = "Integer Ring" if R == _sp.ZZ else "Rational Field" if R == _sp.QQ else None
        K = getattr(v, "_magma_ring", None)
        if K is not None and v.nrows() == v.ncols() and K[0] in "RMN":
            # (Magma's own short name of Integers(m) here)
            name = {"R": "Real field of precision %s", "M": "IntegerRing(%s)"}.get(K[0], "%s") % (K[1].m if K[0] == "M" else _inline(K[1]))
        if name is None:
            raise MagmaError("printing this matrix space is not supported yet")
        if v.nrows() == v.ncols():
            return "Full Matrix Algebra of degree %d over %s" % (v.nrows(), name), False
        return "Full %sMatrixSpace of %d by %d matrices over %s" % ("R" if R == _sp.ZZ else "K", v.nrows(), v.ncols(), name), False
    if type(v).__name__ == "MList":
        if not v:
            return "[* *]", False
        if all(_atomic(x) for x in v):
            t = "[* " + ", ".join(_inline(x) for x in v) + " *]"
            return (t if _making_string() else _wrap(t, indent, indent)), False
        # (as Magma lays a list out: an atomic element (or a list) goes on the line it reaches, after a space; any
        # other on a line of its own, 4 deeper, and so does the first atomic element after it; the closing *] on a
        # line of its own after such an element, else after a space; checked against Magma 2.18)
        pad = " " * (indent + 4)
        out, struct, after = "[*", any(not _atomic(x) and type(x).__name__ != "MList" for x in v), False
        for k, x in enumerate(v):
            comma = "," if k < len(v) - 1 else ""
            if _atomic(x) or type(x).__name__ == "MList":
                # (a list beside an element on a line of its own is laid out 4 deeper)
                text = _inline(x) if _atomic(x) else _str(x, indent + 4 if struct else indent)
                out += ("\n" + pad if after else " ") + text + comma
                after = False
            else:
                # (its comma as the tail, laid out with its last chunk, as in a sequence: a record followed by one
                # never takes column 80 for its closer, _close)
                out += ("\n\n" if k and _in_block(x) else "\n") + pad + _str(x, indent + 4, None, comma)
                after = True
        return out + ("\n" + " " * indent + "*]" if struct else " *]"), False
    if isinstance(v, MRange) and len(v) == 1:
        v = MSeq([v.a], _ZZ)  # (laid out as that sequence)
    if isinstance(v, MRange):
        return _range_str(v), False
    if getattr(v, "_classes_table", False):
        # (Magma lays the table out in a sequence, a tuple or a string in
        # ways of its own, its lines indented or not: not modelled)
        raise MagmaError("printing %s inside another value or in a string is not supported yet" % getattr(v, "_table_what", "the conjugacy classes"))
    if isinstance(v, MSet) and v.range is not None and v.kind == "set" and _still_range(v):
        lo, hi, step = v.range
        return "{ %d .. %d }" % (lo, hi) if step == 1 else "{ %d .. %d by %d }" % (lo, hi, step), False
    if isinstance(v, MSet) and any(isinstance(x, (_MSymGroup, _MDihedralGroup)) for x in v.items):
        # (Magma lists a set of groups in an order of its own, and names
        # DihedralGroup(3) and Sym(3) as one group: not modelled)
        raise MagmaError("printing a set of permutation groups is not supported yet")
    _no_set_of_sets(v)
    if isinstance(v, (MSeq, MSet)):
        o, c = _brackets(v)
        raw = v.ordered() if isinstance(v, MSet) else list(v)
        if not raw:
            # [] and {}, but {@ @} and {* *}, as Magma prints them
            return o.strip() + c.strip() if isinstance(v, MSeq) or v.kind == "set" else o + c.strip(), False
        if all(_atomic(x) or x is _UNDEF for x in raw):
            items = _items(v)
            # the opening bracket, each item with its comma, and the closing
            # bracket, laid out as Magma's printer does (_flow)
            # (an item with spaces, such as a tuple or a string, breaks at
            # them too, its comma on its last word)
            chunks = [(o.strip(), True)]
            for k, it in enumerate(items):
                words = (it + ("," if k < len(items) - 1 else "")).split(" ")
                chunks += [(w, True) for w in words]
            chunks.append((c.strip() + tail, False))
            if _making_string():
                return "".join(t + (" " if sp else "") for t, sp in chunks), True
            return _flow(chunks, col, indent), True
        step = 0 if _SPRINT[0] is not None else 4
        pad = " " * (indent + step)
        # (an undefined element prints as undef, as in a one-line sequence)
        # (a multiset's element with its multiplicity after its last line,
        # before the comma, as Magma prints {* a^^2, a + 1 *} one to a line)
        mult = (lambda x: "^^%d" % v.keys[_key(x)][1] if v.keys[_key(x)][1] > 1 else "") if isinstance(v, MSet) and v.kind == "multi" else (lambda x: "")
        inner = [pad + ("undef" + ("," if k < len(raw) - 1 else "") if x is _UNDEF else _str(x, indent + step, None, mult(x) + ("," if k < len(raw) - 1 else ""))) for k, x in enumerate(raw)]
        # (a matrix, or a tuple holding one, is followed by an empty line, as
        # Magma prints a sequence of them)
        body = "".join(t + ("\n\n" if _in_block(raw[k]) else "\n") for k, t in enumerate(inner[:-1])) + inner[-1]
        return o.strip() + "\n" + body + "\n" + " " * indent + c.strip(), False
    if isinstance(v, MRec):
        return v._str(indent, tail), True
    if isinstance(v, (_MFFMat, _MPrime)) or hasattr(type(v), "_prints_rows"):
        # (its rows under one another, at the indentation it is printed at)
        return ("\n" + " " * indent).join(repr(v).split("\n")) + tail, True
    if isinstance(v, _MCrvQuadrics):
        # (its lines under one another, at the indentation it is printed at,
        # as Magma prints FourDescent's sequence)
        return ("\n" + " " * indent).join(repr(v).split("\n")) + tail, True
    if isinstance(v, _MOrder):
        return v._str(col, indent, tail), True
    if type(v) is _MNumberField and _SPRINT[0] is None:
        return _defining_poly_str(v, col, indent, tail), True
    if isinstance(v, MTuple) and not _making_string() and not _IN_REC[0] and _SPRINT[0] is None and _order_tuple(v):
        return _order_tuple_str(v, col, indent, tail), True
    if isinstance(v, _ClassGroupMap):
        return v._str(col, indent, tail), True
    if getattr(v, "_magma_nowrap", False):
        return _inline(v), False
    if isinstance(v, MTuple) and _in_block(v):
        # (a tuple holding a matrix, as Magma prints it: each part on lines of its own, an empty line between two)
        pad = " " * (indent + (0 if _SPRINT[0] is not None else 4))
        parts = [pad + _str(_inline(p, True) if isinstance(p, str) else p, len(pad), None, "," if k < len(v) - 1 else "") for k, p in enumerate(v)]
        return "<\n" + "\n\n".join(parts) + "\n" + " " * indent + ">" + tail, True
    if isinstance(v, MTuple) and any(_multiline(p) for p in v):
        return _tuple_str(v, indent, col, tail), True
    if _making_string():
        return _inline(v) + tail, True
    return _wrap(_inline(v) + tail, col, indent + _extra(v), indent), True


def _in_block(v):
    """Whether v is a matrix, or a tuple with such a part: an empty line follows it in a sequence or a tuple."""
    return isinstance(v, _MATRICES) or getattr(v, "_is_ffmatrix", False) or hasattr(type(v), "_prints_rows") or isinstance(v, MTuple) and _nested(v, lambda: any(_in_block(p) for p in v))


def _multiline(v, depth=0):
    """Whether v prints over several lines: a sequence or set of
    structures, a record with fields, a tuple holding one."""
    if depth > _PRINT_DEPTH_MAX:
        return False
    if isinstance(v, _MPrime):
        return True
    if _is_perm_group(v):
        return "\n" in repr(v)
    if isinstance(v, MRec):
        return any(n in v.vals for n in v.fmt.names)
    if isinstance(v, (MSeq, MSet)):
        raw = v.ordered() if isinstance(v, MSet) else list(v)
        return bool(raw) and not all(_atomic(x) or x is _UNDEF for x in raw)
    if isinstance(v, MTuple):
        return any(_multiline(p, depth + 1) for p in v)
    return False


def _close(text, closer, pad, bracket=False):
    """text (a record printed over lines) with its closer added as Magma's
    record printer adds it, after its last field is laid out: at the end
    of the last line if it ends before column 79 (or in it with a
    sequence's or set's bracket); else the line's last
    word moves to a new line at the record's field indentation `pad` when
    _flow would move it (as "8>>>"), or the closer goes there after a
    backslash (checked against Magma 2.18, CORR-4F1-2)."""
    if _making_string():
        return text + closer
    nl = text.rfind("\n")
    line = text[nl + 1:]
    c = len(line)
    if c < WIDTH - 1 or (c == WIDTH - 1 and bracket and line.endswith(("]", "}"))):
        # (a sequence's or set's bracket in column 79 takes the closer in
        # column 80; an integer, rational or string there doesn't: Magma 2.18)
        return text + closer
    s = line.rfind(" ") + 1
    if s > pad and (2 * (s - pad) > WIDTH - pad and s > 2 * pad or s >= WIDTH - 1):
        return text[:nl + 1] + line[:s] + "\n" + " " * pad + line[s:] + closer
    return text + "\\\n" + " " * pad + closer


def _tuple_str(v, indent, col, tail, cont=None):
    """A tuple with a part printed over several lines, as Magma prints it:
    its text, and the opening line of that part ("[", "rec<F | "), laid out
    as chunks on 80 columns (_flow: a chunk that doesn't fit moves to the
    next line, CORR-4F1-1), continued at `cont` (the indentation, or 8
    deeper as a record's field, CORR-4F1-2); the rest of that part at the
    tuple's indentation, `indent` (checked against Magma 2.18)."""
    cont = indent if cont is None else cont
    out, c, text = [], col if col is not None else indent, "<"

    def flush(text, opener, c):
        if _making_string():
            t = text + opener
        else:
            words = text.split(" ")
            chunks = [(w, k < len(words) - 1) for k, w in enumerate(words)]
            if opener:
                chunks.append((opener, False))
            t = _flow(chunks, c, cont, indent)
        out.append(t)
        return len(t) - t.rfind("\n") - 1 if "\n" in t else c + len(t)

    for k, p in enumerate(v):
        sep = ">" + tail if k == len(v) - 1 else ", "
        if _multiline(p):
            # (made before the text before it is laid out: printf's first
            # chunk flag kept for that text, _sprint_str)
            keep, _NOMOVE[0] = _NOMOVE[0], False
            _FOLLOWED[0] = isinstance(p, MRec)
            try:
                first, rest = _str(p, indent).split("\n", 1)
            finally:
                _FOLLOWED[0] = False
            _NOMOVE[0] = keep
            c = flush(text, first, c)
            out.append("\n" + rest)
            c = len(rest) - rest.rfind("\n") - 1 if "\n" in rest else len(rest)
            text = sep
        else:
            text += _inline(p, True) + sep
    flush(text, "", c)
    return "".join(out)


def _extra(v):
    """Continuation indent of a wrapped value: polynomials and permutations
    (and tuples holding one) indent 4 more, as Magma's printers do."""
    if isinstance(v, (_sp.Polynomial, _MFFPoly, _MCoeffPoly, _MMPoly, _MFunRatElt, _MPerm)):
        return 4
    if isinstance(v, MTuple):
        return max([_extra(x) for x in v] + [0])
    return 0


def _cont_words(pieces):
    """The words of pieces (text, continuation column), for _flow: each word
    with the column of the piece it starts in."""
    words, cur, at = [], "", 0
    for text, cont in pieces:
        for ch in text:
            if ch == " ":
                words.append((cur, True, at))
                cur = ""
            else:
                if not cur:
                    at = cont
                cur += ch
    words.append((cur, False, at))
    return words


def _order_tuple(v, depth=0):
    """Whether the tuple v (its tuples too) holds a maximal order, laid out by _order_tuple_str; None where it holds
    what that layout doesn't model (kept on the general path): a value printed over several lines, a polynomial or
    permutation of its own (its printer's continuation, _extra), or a string with a newline."""
    if depth >= _PRINT_DEPTH_MAX:
        return None  # (past the printing depth: the general path, which refuses it)
    found = False
    for p in v:
        if isinstance(p, MTuple):
            sub = _order_tuple(p, depth + 1)
            if sub is None:
                return None
            found = found or sub
        elif isinstance(p, _MOrder) and not p.K._quadratic:
            found = True
        elif _multiline(p) or _extra(p) or "\n" in _inline(p, True):
            return None
    return found


def _order_tuple_tokens(v, out):
    """The tuple's text as tokens (text, kind): "w" a word the output stream lays out (_flow), "p0" and "p" an
    equation order's polynomial's first and later terms, "r0" and "r" an order of index > 1's; "<", ">" and ", "
    stuck to the words they follow or precede ("<" put on the next token, after this returns). An order alone
    (not a tuple): its tokens without the brackets."""
    alone = isinstance(v, _MOrder)
    if not alone:
        out.append(["<", "<"])
    for k, p in enumerate([v] if alone else v):
        if isinstance(p, MTuple) and _order_tuple(p):
            _order_tuple_tokens(p, out)
        elif isinstance(p, _MOrder) and not p.K._quadratic:
            head, f, rest = p._parts()
            out.extend([w, "w"] for w in head.split(" "))
            if p._is_equation_order():
                terms = f.split(" ")
                out.append([terms[0], "p0"])
                out.extend([t, "p"] for t in terms[1:])
            else:
                terms = f.split(" ")
                out.append([terms[0], "r0"])
                out.extend([t, "r"] for t in terms[1:])
            out.extend([w, "w"] for w in rest.split(" "))
        else:
            out.extend([w, "w"] for w in _inline(p, True).split(" "))
        if not alone and k < len(v) - 1:
            out.append([",", ","])
    if not alone:
        out.append([">", ">"])


def _order_tuple_str(v, col, indent, tail):
    """A tuple holding maximal orders laid out as Magma 2.18-5 prints it (#1760): its words by the output stream
    (_flow: a word that would cross column WIDTH starts a new line at the tuple's indentation), an equation
    order's polynomial by its own printer, which continues a term that doesn't fit 4 further in (and starts its
    first term at the indentation when the line before it is full), and an order of index > 1's polynomial
    written where it falls, the stream's column counted again from its end (Magma's line counter restarts
    there). Measured against Magma 2.18-5 as a black box: strings, integers and orders before an order, nested
    tuples and sequences of tuples."""
    raw = []
    _order_tuple_tokens(v, raw)
    return _order_tokens_str(raw, col, indent, tail)


def _order_tokens_str(raw, col, indent, tail):
    """_order_tuple_str's layout of the tokens _order_tuple_tokens gives (words before them are "w" tokens)."""
    toks, glue = [], ""
    for text, kind in raw:
        if kind == "<":
            glue += "<"
        elif kind in (",", ">"):
            toks[-1][0] += text
        else:
            toks.append([glue + text, kind])
            glue = ""
    toks[-1][0] += tail
    out, c, off, space = [], indent if col is None else col, 0, False
    for k, (text, kind) in enumerate(toks):
        s = c - off
        last = k == len(toks) - 1
        if kind == "w":
            if space and s < WIDTH:
                out.append(" ")
                c, s = c + 1, s + 1
            t = _flow([(text, False)], s, indent, indent)
            out.append(t)
            c, off = (len(t) - t.rfind("\n") - 1, 0) if "\n" in t else (c + len(t), off)
        elif kind in ("r0", "r"):
            # (an order of index > 1's polynomial: written where it falls, counted from its first term; a term that
            # doesn't fit continues 4 further in; the stream counts from its end)
            if space:
                out.append(" ")
                c += 1
            if kind == "r0":
                off = c
            elif c - off + len(text) > WIDTH:
                out.append("\n" + " " * (indent + 4))
                c, off = indent + 4, 0
            out.append(text)
            c += len(text)
            if last or toks[k + 1][1] != "r":
                off = c
        else:
            # (a term: the space before it where the line has room, kept at the line's end when it moves)
            if space and s < WIDTH:
                out.append(" ")
                c, s = c + 1, s + 1
            if kind == "p0" and s >= WIDTH:
                out.append("\n" + " " * indent)
                c, off = indent, 0
            elif s + len(text) > WIDTH:
                out.append("\n" + " " * (indent + 4))
                c, off = indent + 4, 0
            out.append(text)
            c += len(text)
        space = not last
    return "".join(out)


def _flow(chunks, first_col, cont, indent=None):
    """Magma's layout of chunks (text, space after it) on lines of WIDTH
    columns, the first starting at first_col (its text already written),
    the others at cont.  A chunk that doesn't fit within WIDTH starts a new
    line when it would start past the middle of the line counted from the
    structure's indentation (column c with c - indent > (WIDTH - indent)/2)
    and moving it gains more than the indentation (c - indent > indent), or
    when only column 80 is left; otherwise (and on a new line) it is written
    up to column 79 and continued on the next line after a backslash in
    column 80 (thresholds measured at indentations 0 to 48).  A space is written only where
    the line has room.  Measured against Magma 2.18 as a black box
    (integers, rationals, strings, reals and polynomials of any length, in
    sequences, nested sequences, tuples and print lines)."""
    indent = cont if indent is None else indent
    out, c = [], first_col
    for chunk in chunks:
        # (a chunk may carry its own continuation column, a third element: see _defining_poly_str)
        text, space = chunk[0], chunk[1]
        cc = chunk[2] if len(chunk) > 2 else cont
        # (the first chunk of a value printf writes after its own text is
        # split where it doesn't fit, never moved: _sprint_str)
        nomove, _NOMOVE[0] = _NOMOVE[0], False
        if text:
            if not nomove and (2 * (c - indent) > WIDTH - indent and c > 2 * indent or c >= WIDTH - 1) and c > cc:
                if c + len(text) <= WIDTH:
                    out.append(text)
                    c += len(text)
                    text = ""
                else:
                    out.append("\n" + " " * cc)
                    c = cc
            # (by offsets: no copy of the rest of a long chunk for each line)
            i, n = 0, len(text)
            while i < n and c + n - i > WIDTH - 1:
                k = WIDTH - 1 - c
                if k <= 0:
                    # (just the backslash when the line is full and the
                    # next has room, as after printf's own text; else at
                    # least one character, so that deep lines progress)
                    k = 0 if c == WIDTH - 1 and cc < WIDTH - 1 else 1
                out.append(text[i:i + k] + "\\\n" + " " * cc)
                i, c = i + k, cc
            out.append(text[i:])
            c += n - i
        if space and c < WIDTH:
            out.append(" ")
            c += 1
    return "".join(out)


def _wrap(text, first_col, cont, indent=0):
    """Magma's line breaking at WIDTH columns, at spaces, a word that is too
    long split with a backslash (_flow); continuation lines start at column
    `cont`.  The first line starts at `first_col` (its indentation already
    written)."""
    if "\n" in text:
        lines = text.split("\n")
        return "\n".join(_wrap(l, first_col if k == 0 else 0, cont if k == 0 else 0) for k, l in enumerate(lines))
    if first_col + len(text) < WIDTH:
        return text
    words = text.split(" ")
    return _flow([(w, k < len(words) - 1) for k, w in enumerate(words)], first_col, cont, indent)


def _format_line(vals):
    # values on one line, but a new line after a structure (sequence,
    # set, polynomial, ...), as Magma prints them
    out = ""
    for k, v in enumerate(vals):
        if k:
            # (after a value on the line, a space where the line has room; after one that reached column 80,
            # nothing: the next value's own layout starts the new line, as Magma's (a long point, then the next
            # on the line below; a matrix or a "\n" with no blank line before it))
            if _atomic(vals[k - 1]):
                out += " " if len(out) - (out.rfind("\n") + 1) < WIDTH else ""
            else:
                out += "\n"
            if isinstance(vals[k - 1], (_smat.Matrix, _MFFMat)) and isinstance(v, _MSubspace):
                out += "\n"  # IsConsistent separates the solution and its kernel
            if getattr(v, "_magma_block", False) and _atomic(vals[k - 1]) or _in_block(v):
                out += "\n"  # a group starts on its own line, a matrix (or a tuple holding one) after an empty one
        col = len(out) - (out.rfind("\n") + 1)
        # (ConjugacyClasses' sequence, as its table: printed as a value of
        # its own only, _str1)
        if col >= WIDTH and not isinstance(v, str):
            # (after a full line, the value starts the next line, laid out from its first column, as Magma's: print P, []
            # puts [] on a line of its own, and print P, g a polynomial g at column 1, not as its own continuation)
            text = "\n" + (v._table() if getattr(v, "_classes_table", False) else _str(v, 0, 0))
        else:
            text = v._table() if getattr(v, "_classes_table", False) else _str(v, 0, col)
            if col >= WIDTH and text and text[0] != "\n":
                # (a string: on the next line, unless it starts one itself)
                text = "\n" + text
        out += text
    return out + "\n"


def _previous(history, n, pos):
    if n > len(history):
        raise MagmaError("Previous value number (%d) should be in the range [1 .. %d]" % (n, len(history)), None, True, pos)
    # A record field or optional argument can mutate a recalled value in place.
    return Multi(_own(v) for v in history[-n])


def _flat(vals):
    """a, b; prints every visible result of each. Keep missing slots for a later a, b := $1."""
    for v in vals:
        if not isinstance(v, Multi):
            yield v
        elif v.show is None:
            yield from v
        else:
            yield from v[:v.show]
            if v.show < len(v):
                yield _HIDDEN


def _print_values(vals, history=None):
    # One history entry per successful top-level print, after all its operands have been evaluated.
    # A snapshot keeps a later indexed assignment from changing what $1 means.
    values = _collect(_flat(vals))
    line = _format_line([v for v in values if v is not _NOVAL and v is not _HIDDEN])
    if history is not None:
        saved = Multi(_own(v) for v in values)
    _sys.stdout.write(line)
    if history is not None:
        history.append(saved)
        # Magma 2.18-5: even after 1; 2; 3; 4; 5; the range in $4's error is [1 .. 3].
        del history[:-3]


def _show_values(v, history=None):
    if v is None or isinstance(v, (Ref1, RefK)):
        return
    _print_values([v], history)


def _fixed(x, n):
    """x (a real) with n digits after the point, as printf's %.no prints it,
    or None where Sagebrush can't be sure of Magma's digits.  Magma's reals
    are binary: a value at a rounding tie (0.125, 0.25) rounds by its binary
    form, which Sagebrush's decimal reals don't have.  Under 1, past 10^20,
    or when rounding adds a digit (99.999 to 100.00), Magma may print
    1.E2-style; and with no digit after the point its rules differ again.
    Those are refused rather than guessed."""
    if n < 1 or n > _REAL_PREC_MAX or x.m == 0:
        return None
    v = x.frac()
    a = abs(v)
    if not (1 <= a < 10 ** 20):
        return None
    q, r = divmod(a * 10 ** n, 1)
    # (a tie, within the real's own precision: its binary value decides)
    if abs(r - _Fraction(1, 2)) * 10 ** x.prec <= a * 10 ** (n + 2):
        return None
    q = int(q) + (1 if r > _Fraction(1, 2) else 0)
    digits = str(q).rjust(n + 1, "0")
    whole, frac = digits[:-n], digits[-n:]
    if len(whole) != len(str(int(a))):
        return None
    return ("-" if v < 0 else "") + whole + "." + frac


def _sprintf(fmt, *args, where="printf", string=False):
    """printf's and Sprintf's format: %o (an object, default printing), %O
    (in the printing level the next argument names), %m (Magma's level),
    %h (an integer in hexadecimal), %%; a field width after the %, digits
    (negative: left-justified) or * (the next argument); a precision .n
    for a real (n digits after the point).  As Magma 2.18's Handbook says
    and Magma does, with its words for a bad format."""
    blank = where != "printf"  # (Magma follows Sprintf's errors with an empty line, not printf's)

    def bad(msg):
        return MagmaError(msg, where, blank)

    if not isinstance(fmt, str):
        raise bad("Argument 1 should be a format string")
    out, k, i = [], 0, 0

    def take(what="% conversions"):
        nonlocal k
        if k >= len(args):
            raise bad("Not enough arguments for %s" % what)
        k += 1
        return args[k - 1]

    col = [0]

    def put(t, literal=False):
        # (printf's own text is broken as Magma's session output breaks a
        # line: a character that would be the 80th starts a new line after
        # a backslash; Sprintf makes a string, never broken)
        if literal and not string and t != "\n" and col[0] >= WIDTH - 1:
            out.append("\\\n")
            col[0] = 0
        out.append(t)
        col[0] = len(t) - t.rfind("\n") - 1 if "\n" in t else col[0] + len(t)

    while i < len(fmt):
        c = fmt[i]
        if c != "%":
            put(c, True)
            i += 1
            continue
        i += 1
        if fmt[i:i + 1] == "%":
            put("%", True)
            i += 1
            continue
        # the field width: -digits, digits or *
        width = 0
        if fmt[i:i + 1] == "*":
            w = take()
            if not isinstance(w, int) or isinstance(w, bool) or abs(w) >= 2 ** 30:
                raise bad("Argument %d for * is not a small integer" % (k + 1))
            width, i = w, i + 1
        else:
            j = i + 1 if fmt[i:i + 1] == "-" else i
            while j < len(fmt) and fmt[j].isdigit():
                j += 1
            if j > i and fmt[i:j] != "-":
                width = int(fmt[i:j])
                i = j
        prec = None
        if fmt[i:i + 1] == "." and fmt[i + 1:i + 2].isdigit():
            j = i + 1
            while j < len(fmt) and fmt[j].isdigit():
                j += 1
            prec, i = int(fmt[i + 1:j]), j
        d = fmt[i:i + 1]
        if d not in ("o", "O", "m", "h"):
            raise bad("Bad percent character '%s' in format string" % d)
        i += 1
        x = take()
        if d == "h":
            # (a field width doesn't apply to %h)
            if not isinstance(x, int) or isinstance(x, bool):
                raise bad("Non-integer argument for %h")
            put(("-" if x < 0 else "") + "0x" + format(abs(x), "X"))
            continue
        if d == "O":
            level = take("%O conversion")
            if level not in ("Default", "Minimal", "Maximal", "Magma"):
                raise bad("Bad print level for %O conversion")
            if level != "Default":
                raise MagmaError("printing in the level %s (%%O) is not supported yet" % level, where, blank)
        elif d == "m":
            raise MagmaError("printing in the level Magma (%m) is not supported yet", where, blank)
        if prec is not None and isinstance(x, MReal):
            t = _fixed(x, prec)
            if t is None:
                raise MagmaError("printf's precision (%%.%do) for this real is not supported yet" % prec, where, blank)
        else:
            # (Sprintf makes a string: no session layout; printf writes
            # without indentation, _sprint_str)
            # (from the column printf's line has got to, CORR-4F1 follow-up)
            t = _sprint_str(x, string, None if string else col[0])
        put(t.ljust(-width) if width < 0 else t.rjust(width))
    return "".join(out)


def _printf(fmt, *args):
    _sys.stdout.write(_sprintf(fmt, *args))


def _time_start(shown=True):
    import time
    _pos.append(time.time() if shown else None)


def _time_end():
    import time
    start = _pos.pop()
    if start is not None:
        _sys.stdout.write("Time: %.3f\n" % (time.time() - start))


def _time_left(n, value):
    """The value of a return inside n time or vtime statements of its function, which end with it."""
    for _ in range(n):
        _time_end()
    return value


def _verbose(word, flag, level=1):
    """Whether vprint, vprintf or vtime (the word) prints: whether the flag's level is at least this one."""
    import _magma_verbose
    return _magma_verbose.shown(word, flag, level)


def SetVerbose(*args):
    import _magma_verbose
    return _magma_verbose.SetVerbose(*args)


def GetVerbose(*args):
    import _magma_verbose
    return _magma_verbose.GetVerbose(*args)


def IsVerbose(*args):
    import _magma_verbose
    return _magma_verbose.IsVerbose(*args)


# ------------------------------------------------------------------ structures

class _IntegerRing:
    def __repr__(self):
        return "Integer Ring"

    def __call__(self, x):
        if isinstance(x, _MResElt):
            return x.v  # (a residue's integer, 0 .. m - 1, as Magma's)
        return _coerce_int(x if _num(x) else _more().integer_of(x))

    _magma_coerce = __call__

    def _magma_contains(self, x):
        x = _rational(x)
        return _int(x) or _more().in_zq(x, True)

    def _magma_card(self):
        raise MagmaError("Cardinality of an infinite structure")


class _RationalField:
    def __repr__(self):
        return "Rational Field"

    def __call__(self, x):
        if isinstance(x, (bool, str)):
            raise MagmaError("Illegal coercion\nLHS: FldRat\nRHS: %s" % _type(x), "'!'", False)
        if isinstance(x, int):
            return _qelt(x)
        return _sa._q(x) if isinstance(x, _Fraction) else _more().rational_of(x)

    _magma_coerce = __call__

    def _magma_contains(self, x):
        x = _rational(x)
        return _num(x) or _more().in_zq(x, False)


_ZZ, _QQ = _IntegerRing(), _RationalField()


def _coerce_int(x):
    if isinstance(x, int) and not isinstance(x, bool):
        return x
    if _is_ff(x):
        # (an element lying in the prime field, whatever its parent's
        # degree, as Magma: Integers()!(GF(4)!1) is 1; the generator of
        # GF(4) is refused)
        v = _ffsub.prime_value(x)
        if v is not None:
            return v
        raise MagmaError("Element not from a prime field\nLHS: RngInt\nRHS: %s" % _ext_type(x), "'!'", False)
    if isinstance(x, _Fraction) and x.denominator == 1:
        return int(x)
    if isinstance(x, _Fraction):
        # (Magma's words for a rational that isn't an integer: Integers()!(1/2))
        raise MagmaError("Rational argument is not a whole integer\nLHS: RngInt\nRHS: FldRatElt", "'!'", False)
    if isinstance(x, (bool, str)):
        # Python would read "7" as 7 and true as 1
        raise MagmaError("Illegal coercion\nLHS: RngInt\nRHS: %s" % _type(x), "'!'", False)
    raise MagmaError("Illegal coercion")


# Order of a residue modulo m factors m and phi(m): m is bounded
_RES_ORDER_BITS = 128


class _MResRing:
    """Integers(m): the ring of integers modulo m, as Magma has it
    (RngIntRes): elements print as 0 .. m - 1."""

    def __init__(self, m):
        self.m = m

    def __repr__(self):
        return "Residue class ring of integers modulo %d" % self.m

    def __eq__(self, other):
        return isinstance(other, _MResRing) and other.m == self.m

    def __hash__(self):
        return hash(("Zmod", self.m))

    def _magma_card(self):
        return self.m

    def __iter__(self):
        return (_MResElt(v, self) for v in range(self.m))

    def _magma_contains(self, x):
        if isinstance(x, int) and not isinstance(x, bool):
            return True
        if isinstance(x, _MResElt):
            return x.R == self
        raise MagmaError("Bad argument types", "'in'", True)

    def _magma_coerce(self, x):
        if isinstance(x, _MResElt):
            # (from Z/nZ to Z/mZ when m divides n, or n divides m: the integer it lifts to, as Magma's)
            if x.R.m % self.m == 0 or self.m % x.R.m == 0:
                return _MResElt(x.v, self)
            raise MagmaError("Illegal coercion\nLHS: RngIntRes\nRHS: RngIntResElt", "'!'", True)
        if isinstance(x, bool):
            raise MagmaError("Illegal coercion\nLHS: RngIntRes\nRHS: BoolElt", "'!'", True)
        if isinstance(x, int):
            return _MResElt(x, self)
        if isinstance(x, _Fraction):
            n, d = x.numerator, x.denominator
            if _math.gcd(d, self.m) != 1:
                raise MagmaError("Denominator is not a unit\nLHS: RngIntRes\nRHS: FldRatElt", "'!'", True)
            return _MResElt(n * pow(d, -1, self.m), self)
        if _is_ff(x):
            return _more().residue_of(x, self)
        raise MagmaError("coercion of a %s into Integers(m) is not supported yet" % _type_of(x), "'!'", True)


class _MResElt:
    """An element of Integers(m) (RngIntResElt): v in 0 .. m - 1."""

    __slots__ = ("v", "R")

    def __init__(self, v, R):
        self.v, self.R = v % R.m, R

    def __repr__(self):
        return str(self.v)

    def parent(self):
        return self.R

    def _magma_parent(self):
        return self.R

    def __hash__(self):
        return hash((self.R.m, self.v))

    def _meet(self, o, op, first=False):
        """o as a residue of this ring, for a op b (an integer is one); first: o is a, which an error names first."""
        if isinstance(o, _MResElt):
            if o.R != self.R:
                raise MagmaError("Arguments are not compatible\nArgument types given: RngIntResElt, RngIntResElt", "'%s'" % op, True)
            return o.v
        if isinstance(o, int) and not isinstance(o, bool):
            return o
        raise _bad_types(op, (o, self) if first else (self, o))

    def __add__(self, o):
        return _MResElt(self.v + self._meet(o, "+"), self.R)

    def __radd__(self, o):
        return _MResElt(self._meet(o, "+") + self.v, self.R)

    def __sub__(self, o):
        return _MResElt(self.v - self._meet(o, "-"), self.R)

    def __rsub__(self, o):
        return _MResElt(self._meet(o, "-") - self.v, self.R)

    def __mul__(self, o):
        return _MResElt(self.v * self._meet(o, "*"), self.R)

    def __rmul__(self, o):
        return _MResElt(self._meet(o, "*") * self.v, self.R)

    def __neg__(self):
        return _MResElt(-self.v, self.R)

    def _inverse(self):
        if _math.gcd(self.v, self.R.m) != 1:
            return None
        return pow(self.v, -1, self.R.m)

    def __truediv__(self, o):
        d = _MResElt(self._meet(o, "/"), self.R)
        inv = d._inverse()
        if inv is None:
            raise MagmaError("Tried to divide by non-unit (%d)" % d.v, "'/'", True)
        return _MResElt(self.v * inv, self.R)

    def __rtruediv__(self, o):
        return _MResElt(self._meet(o, "/"), self.R) / self

    def __floordiv__(self, o):
        """a div b, as Magma 2.18-5 (every pair modulo ten m up to 36): with d = GCD(b, m) = x*b + y*m by Euclid's
        algorithm, the quotient of a's representative by d, times x."""
        m, b = self.R.m, self._meet(o, "div") % self.R.m
        if not b:
            raise MagmaError("Division by zero", "'div'", True)
        d, r, x, t = b, m, 1, 0
        while r:
            q = d // r
            d, r, x, t = r, d - q * r, t, x - q * t
        return _MResElt(self.v // d * x, self.R)

    def __rfloordiv__(self, o):
        return _MResElt(self._meet(o, "div", True), self.R) // self

    def __mod__(self, o):
        raise _bad_types("mod", (self, _MResElt(self._meet(o, "mod"), self.R)))

    def __rmod__(self, o):
        raise _bad_types("mod", (_MResElt(self._meet(o, "mod", True), self.R), self))

    def __pow__(self, n):
        if not isinstance(n, int) or isinstance(n, bool):
            raise _bad_types("^", (self, n))
        if n < 0:
            inv = self._inverse()
            if inv is None:
                raise MagmaError("Can not take negative power of non-unit", "'^'", True)
            return _MResElt(pow(inv, -n, self.R.m), self.R)
        return _MResElt(pow(self.v, n, self.R.m), self.R)

    def __eq__(self, o):
        return isinstance(o, _MResElt) and o.R == self.R and o.v == self.v

    def _magma_eq(self, o, op):
        return self.v == _MResElt(self._meet(o, op), self.R).v

    def _magma_cmp(self, o, op):
        w = _MResElt(self._meet(o, op), self.R).v
        return (self.v > w) - (self.v < w)

    def _magma_order(self):
        """The multiplicative order: 0 for a non-unit, as Magma's."""
        if self.v == 0:
            raise _arg_error("Order", "Can not take order of zero element")
        m = self.R.m
        if _math.gcd(self.v, m) != 1:
            return 0
        # (it divides the group's order, phi(m): each prime of phi(m) taken
        # out while the power stays 1; m is factored, so bounded)
        if m.bit_length() > _RES_ORDER_BITS:
            raise MagmaError("Order in Integers(m) for m of more than %d bits is not supported yet" % _RES_ORDER_BITS, "'Order'")
        k = int(_sa.euler_phi(m))
        for p, _ in _sa.factor(k):
            p = int(p)
            while k % p == 0 and pow(self.v, k // p, m) == 1:
                k //= p
        return k


def Integers(K=None):
    """Integers(): the ring of integers; Integers(K): K's maximal order."""
    # (Integers(m): the integers modulo m, and the map onto them)
    if K is None:
        return _ZZ
    if isinstance(K, _MFunRat):
        return K._integer_ring
    if isinstance(K, (_MNumberField, _MOrder)):
        return MaximalOrder(K)
    if isinstance(K, int) and not isinstance(K, bool):
        if K < 1:
            raise _arg_error("Integers", "Argument 1 (%d) should be >= 2" % K)
        if K == 1:
            # (Magma's prints with a map, as a ring of one element)
            raise MagmaError("Integers(1), the zero ring, is not supported yet", "'Integers'")
        R = _MResRing(K)
        return _multi([R, _MResidueMap(R)])
    if isinstance(K, _MFinField):
        raise MagmaError("Bad argument types\nArgument types given: FldFin", "'Integers'")
    raise MagmaError("Integers of a %s is not supported yet" % _type_of(K), "'Integers'")


IntegerRing = Integers


def Rationals():
    return _QQ


RationalField = Rationals


def Parent(x):
    _not_made("Parent", x, yet=(_MPolyQuotient, _AbGroup, _sfrac.PrincipalIdeal), ok=(_sfrac.QuotientElement, _AbElt))
    if hasattr(x, "_magma_parent"):
        return x._magma_parent()
    if isinstance(x, _ECPointQ):
        return _points_of(x.curve())
    if _is_ff(x):
        return _ffwrap(x.parent())
    if isinstance(x, bool):
        raise MagmaError("Parent of a boolean")
    if isinstance(x, int):
        return _ZZ
    if isinstance(x, _Fraction):
        return _QQ
    if isinstance(x, MReal):
        return RealField_(x.prec)
    if isinstance(x, _sp.Polynomial):
        return x._ring
    if isinstance(x, _smat.Matrix):
        if x.base_ring() is _sa.ZZ or x.base_ring() is _sa.QQ:
            return x.parent()
        s = _smat.MatrixSpace_(x.base_ring(), x.nrows(), x.ncols())
        s._magma_ring = _matalg().kind_of(x)  # (matrices of real numbers and of residues have one base here)
        return s
    if hasattr(x, "parent"):
        return x.parent()
    if isinstance(x, str) and not isinstance(x, _Cat):
        return Strings()
    raise MagmaError("Parent: unknown structure")


class _Cat(str):
    """A category (the type of an object, as Type returns it): prints as its
    name, without quotes."""


# Categories bound as names (RngIntElt, SeqEnum, ...), for Type(x) eq
# RngIntElt and record formats such as recformat< n : RngIntElt >.
_CATEGORIES = ("BoolElt RngIntElt FldRatElt FldReElt MonStgElt SeqEnum RngIntEltFact SetEnum SetIndx GSetIndx SetMulti Tup "
               "List Rec RecFrmt RngUPolElt RngUPol RngMPolElt RngMPol RngInt FldRat Map FldFin FldFinElt Err "
               # (and those of signatures: ISA(AlgMatElt, MtrxS))
               "GrpPermElt GrpPerm RngIntResElt RngIntRes ModTupRngElt ModTupFldElt ModTupRng ModTupFld AlgMatElt ModMatRngElt ModMatFldElt MtrxS Mtrx RngElt FldElt FldAlgElt FldNumElt FldQuadElt "
               "FldNum FldQuad FldCyc FldCycElt FldAlg FldRe RngSerPow RngSerLaur FldCom RngSerPowElt RngSerLaurElt FldComElt FldFunRat FldFunRatUElt FldFunRatElt RngOrd RngOrdIdl RngOrdElt RngQuad RngQuadElt RngCycElt Rng Fld Str Cat Any "
               "Code AlgChtrElt "
               # (group categories CyclicGroup takes, refused in words: _cyclic_group_cat)
               "GrpAb GrpAbElt GrpPC GrpFP GrpGPC RngCyc Assoc MonStg CrvEll PtEll SetPtEll CrvHyp PtHyp SetPtHyp UserProgram Intrinsic").split()
for _c in _CATEGORIES:
    globals()[_c] = _Cat(_c)


def _type_name(x):
    if _is_err(x):
        return "Err"
    if isinstance(x, (_Cell, _CellCall)):
        return "UserProgram"  # (a name declared by forward)
    if isinstance(x, (_MSeries, _MSeriesRing, _MComplex, _MComplexField)):
        return x.category
    if isinstance(x, MModSym):
        return "ModSym"
    if isinstance(x, _Cat):
        return "Cat"
    if isinstance(x, MRec):
        return "Rec"
    if isinstance(x, MRecFormat):
        return "RecFrmt"
    if isinstance(x, _AssocBase):
        return "Assoc"
    if type(x).__name__ == "_MStrings":
        return "MonStg"
    if isinstance(x, (MMap, _ClassGroupMap)):
        return "Map"
    if isinstance(x, _AbGroup):
        return "GrpAb"
    if _is_ff(x):
        return "FldFinElt"
    if isinstance(x, _MFinField):
        return "FldFin"
    if isinstance(x, _MPolyQuotient):
        return "RngUPolRes"
    if isinstance(x, _sfrac.QuotientElement):
        return "RngUPolResElt"
    if isinstance(x, _sfrac.PrincipalIdeal):
        return "RngInt" if x.ring() is _sp.ZZ else "RngUPol"
    if isinstance(x, _MFunRat):
        return "FldFunRat"
    if isinstance(x, _MFunRatElt):
        return "FldFunRatUElt"
    if x is _ZZ:
        return "RngInt"
    if x is _QQ:
        return "FldRat"
    if isinstance(x, RealField_):
        return "FldRe"
    if type(x).__name__ == "MList":
        return "List"
    # (number fields: Magma 2.18's names; a field made by QuadraticField is
    # its own type, with its own order and elements)
    if isinstance(x, _MCycField):
        return "FldCyc"
    if isinstance(x, _MNumberField):
        return "FldQuad" if x._quadratic else "FldNum"
    if isinstance(x, _MPrime):
        return "PlcNumElt" if x.place else "RngOrdIdl"
    if isinstance(x, _MOrderField):
        return "FldOrd"
    if isinstance(x, _MOrderFraction):
        return "FldOrdElt"
    if isinstance(x, _MOrderElt):
        return "RngQuadElt" if x.parent()._quadratic else "RngCycElt" if isinstance(x.parent(), _MCycField) else "RngOrdElt"
    if isinstance(x, _MOrder):
        return "RngQuad" if x.K._quadratic else "RngCyc" if isinstance(x.K, _MCycField) else "RngOrd"
    if isinstance(x, _MNFElt):
        if isinstance(x.parent(), _MCycField):
            return "FldCycElt"
        return "FldQuadElt" if getattr(x.parent(), "_quadratic", False) else "FldNumElt"
    if isinstance(x, _MVector):
        return "ModTupFldElt" if x._base is _sa.QQ else "ModTupRngElt"
    if isinstance(x, (_MVectorSpace, _MSubspace, _MFFVecSpace)):
        return x._cat()
    if isinstance(x, _MResElt):
        return "RngIntResElt"
    if isinstance(x, _MMPoly):
        return "RngMPolElt"
    if isinstance(x, (_MMRing, _MMIdeal)):
        return "RngMPol"
    if isinstance(x, (_MFFPoly, _MCoeffPoly)):
        return "RngUPolElt"
    if isinstance(x, (_MFFPolyRing, _MCoeffPolyRing)):
        return "RngUPol"
    if isinstance(x, _MFFMatSpace):
        return "AlgMat" if x.algebra else "ModMatFld"
    if isinstance(x, _MFFMat):
        return "AlgMatElt" if x.is_algebra() else "ModMatFldElt"
    if isinstance(x, _MFFVec):
        return "ModTupFldElt"
    if isinstance(x, _AbGroup):
        return "GrpAb"
    if isinstance(x, _AbElt):
        return "GrpAbElt"
    if isinstance(x, _MPerm):
        return "GrpPermElt"
    if isinstance(x, (_MSymGroup, _MDihedralGroup)):
        return "GrpPerm"
    if isinstance(x, _ECurveQ):
        return "CrvEll"
    if isinstance(x, _ECPointQ):
        return "PtEll"
    if getattr(type(x), "_lazy_magma_type", None) is not None:
        # (a curve ChangeRing made: lib/_magma_classes.py's, not imported here)
        return type(x)._lazy_magma_type
    if isinstance(x, _MResRing):
        return "RngIntRes"
    if isinstance(x, _MModMat):
        return "ModMatFldElt" if x._base is _sa.QQ else "ModMatRngElt"
    if isinstance(x, _MModSpace):
        return "ModMatFld" if x.base is _sa.QQ else "ModMatRng"
    if isinstance(x, _smat.Matrix) and (x._base is _sa.ZZ or x._base is _sa.QQ):
        # (a matrix Magma mode made, or one its arithmetic returned: A + A
        # is the underlying matrix class, CORR-803-1)
        # (Magma's: a square matrix is an element of a matrix algebra,
        # another of a module of matrices, over a field or a ring)
        if x.nrows() == x.ncols():
            return "AlgMatElt"
        return "ModMatFldElt" if x._base is _sa.QQ else "ModMatRngElt"
    return None


def _type_of(x):
    """x's type, for messages; Python's name for a type Magma mode doesn't
    name yet."""
    return _Cat(_type_name(x) or _program_type(x) or _type(x))


def Type(x):
    t = _type_name(x) or _program_type(x) or _type(x)
    if t == type(x).__name__:
        # (not a Magma type's name, but Python's: never given as a value)
        raise MagmaError("Type of this object is not supported yet", "'Type'")
    return _Cat(t)


def _type(x):
    if isinstance(x, bool):
        return "BoolElt"
    if isinstance(x, int):
        return "RngIntElt"
    if isinstance(x, _Fraction):
        return "FldRatElt"
    if isinstance(x, MReal):
        return "FldReElt"
    if isinstance(x, str):
        return "MonStgElt"
    if isinstance(x, _MIntFact):
        return "RngIntEltFact"
    if isinstance(x, (MSeq, MRange)):
        return "SeqEnum"
    if isinstance(x, MSet):
        if getattr(type(x), "_gset", False):
            return "GSetIndx"
        return {"set": "SetEnum", "indexed": "SetIndx", "multi": "SetMulti"}[x.kind]
    if isinstance(x, MTuple):
        return "Tup"
    if isinstance(x, _sp.Polynomial):
        return "RngUPolElt"
    if isinstance(x, _sp.PolynomialRing_):
        return "RngUPol"
    return type(x).__name__


def _map_name(x):
    """The map x's type name, Map[domain, codomain], a map that is its domain
    or codomain named in full too, as Magma's (Map[Map[SeqEnum[RngIntElt],
    RngInt], RngInt]).  Without recursion, each map once, a map's name kept
    only until the last map that holds it is named: a chain of 30000 maps,
    or maps of maps on both sides (map< M -> M | ... > twenty times, whose
    name would double at each level), stays linear in time, small in memory
    and within the interpreter's stack; a name past a few kB is plain Map."""
    holders, stack = {id(x): 0}, [x]
    while stack:
        m = stack.pop()
        for y in (m.dom, m.cod):
            if isinstance(y, MMap):
                if id(y) not in holders:
                    holders[id(y)] = 0
                    stack.append(y)
                holders[id(y)] += 1
    named, stack, open_ = {}, [x], set()
    while stack:
        m = stack[-1]
        if id(m) in named:
            stack.pop()
            continue
        if id(m) not in open_:
            open_.add(id(m))
            stack.extend(y for y in (m.dom, m.cod) if isinstance(y, MMap) and id(y) not in named and id(y) not in open_)
            continue
        stack.pop()

        def part(y):
            if isinstance(y, MMap):
                return named.get(id(y), "Map")
            return _ext_type(y)
        t = "Map[%s, %s]" % (part(m.dom), part(m.cod))
        named[id(m)] = t if len(t) <= 4096 else "Map"
        for y in (m.dom, m.cod):
            if isinstance(y, MMap):
                holders[id(y)] -= 1
                if not holders[id(y)]:
                    named.pop(id(y), None)
    return named[id(x)]


_TYPE_MEMO = []


def _ext_type(x):
    """x's type as Magma's "Argument types given" shows it: a sequence or
    set with the type of its elements (SeqEnum[RngIntElt], SeqEnum[Any]
    when empty), a univariate polynomial with its coefficient ring; *nothing for a variable without a value."""
    if x is _UNASSIGNED:
        return "*nothing"
    if isinstance(x, (MSeq, MRange, MSet)):
        # (while one message is made, _TYPE_MEMO: a collection held many times, at any depth and in any of its
        # arguments, is typed once, by its identity; the arguments keep every one alive meanwhile)
        memo = _TYPE_MEMO[-1] if _TYPE_MEMO else None
        if memo is not None and id(x) in memo:
            return memo[id(x)]
        t = "%s[%s]" % (_type(x), _elt_type(x))
        if memo is not None:
            memo[id(x)] = t
        return t
    if isinstance(x, _MSeries):
        return "%s[%s]" % (x.category, _type_name(x.R.base))
    if isinstance(x, _sp.Polynomial):
        return "RngUPolElt[%s]" % _ring_cat(x.parent().base_ring())
    if isinstance(x, _MOrder):
        return "%s[RngInt]" % _type_name(x)  # (RngOrd[RngInt], RngQuad[RngInt])
    if isinstance(x, _MMRing):
        return "%s[%s]" % (_type_name(x), _type_name(x.base))
    if isinstance(x, _MFFPoly):
        return "RngUPolElt[FldFin]"
    if isinstance(x, _MOrderField):
        return "FldOrd[FldRat]"
    if isinstance(x, _MFFPolyRing):
        return "RngUPol[FldFin]"
    if isinstance(x, _MFunRat):
        # (with its ground, as Magma lists it: FldFunRat[FldRat])
        g = x._ground
        return "FldFunRat[%s]" % ("FldRat" if g is _QQ else "RngInt" if g is _ZZ else "FldFin")
    if isinstance(x, _MFunRatElt):
        return "FldFunRatUElt[%s]" % ("RngInt" if x.F._ground is _ZZ else "FldRat" if x.F._ground is _QQ else "FldFin")
    if isinstance(x, (_MFFMat, _MFFVec)) or (isinstance(x, _MFFMatSpace) and x.algebra):
        return "%s[FldFin]" % _type_name(x)
    if isinstance(x, _MVector):
        return "%s[%s]" % (_type_name(x), _ring_cat(x._base))
    if isinstance(x, _MVectorSpace):
        return "%s[%s]" % (x._cat(), _ring_cat(x.base))
    if isinstance(x, _MSubspace):
        return "%s[%s]" % (x._cat(), "FldFin" if x.ff else _ring_cat(x.base))
    if isinstance(x, _MModMat) and _ring_cat(x.base_ring()) != "Any":
        return "%s[%s]" % (_type_name(x), _ring_cat(x.base_ring()))
    if isinstance(x, _smat.Matrix):
        # (a matrix that isn't square: over a field ModMatFldElt, as Magma's,
        # else ModMatRngElt)
        R = x.base_ring()
        if R is not _sp.ZZ and R is not _sp.QQ:
            K = _matalg().kind_of(x)
            if K is not None:
                v = {"R": "FldRe", "M": "RngIntRes", "PZ": "RngUPol[RngInt]", "PQ": "RngUPol[FldRat]"}.get(K[0]) or _ext_type(K[1])
                kind = "AlgMatElt" if x.is_square() and not isinstance(x, _MModMat) else "ModMatFldElt" if K[0] in "RN" else "ModMatRngElt"
                return "%s[%s]" % (kind, v)
        kind = "AlgMatElt" if x.is_square() else "ModMatFldElt" if getattr(R, "is_field", lambda: False)() else "ModMatRngElt"
        return "%s[%s]" % (kind, _ring_cat(R))
    if isinstance(x, _Cat):
        return "Cat[%s]" % x
    if isinstance(x, _MCycField):
        return "FldCyc[FldRat]"
    if isinstance(x, _MNFElt):
        return "%s[%s]" % (_type_name(x), "RngInt" if isinstance(x, _MOrderElt) else "FldRat")
    if isinstance(x, _MNumberField):
        return "FldQuad[FldRat]" if x._quadratic else "FldNum[FldRat]"
    if isinstance(x, _sp.PolynomialRing_):
        return "RngUPol[%s]" % _ring_cat(x.base_ring())
    if isinstance(x, _sfrac.PrincipalIdeal) and x.ring() is not _sp.ZZ:
        return "RngUPol[%s]" % _ring_cat(x.ring().base_ring())
    if isinstance(x, MMap):
        return _map_name(x)
    if isinstance(x, MRec):
        return "Rec"
    if getattr(type(x), "_lazy_magma_type", None) is not None:
        return getattr(type(x), "_lazy_ext_type", None) or "%s[FldFin]" % _type_name(x)
    if isinstance(x, _ECurveQ):
        return "CrvEll[FldRat]"
    if isinstance(x, _ECPointQ):
        return "PtEll[FldRat]"
    return str(_type_of(x))


def _program_type(x):
    """Magma's type of a function, None for another value: Intrinsic for one of Magma mode's own, UserProgram for the
    program's. (_m._func's wrapper of a func< > is defined here but is the program's: _fninfo marks it with _mparams)"""
    if not isinstance(x, (type(lambda: 0), type(len))):
        return None
    own = str(getattr(x, "__module__", "")).startswith("_magma") and getattr(x, "_mparams", None) is None
    return "Intrinsic" if own else "UserProgram"


def _ring_cat(b):
    return "RngInt" if b == _sp.ZZ else "FldRat" if b == _sp.QQ else "Any"


def _elt_type(s):
    u = getattr(s, "universe", None)
    if isinstance(s, MRange) or u is _ZZ:
        return "RngIntElt"
    if u is _QQ:
        return "FldRatElt"
    if isinstance(s, (MSeq, MSet)) and not len(s):
        base = _vector_universe_base(u)
        if base is not None:
            return "%sElt[%s]" % (u._cat(), "FldFin" if isinstance(base, _MFinField) else _ring_cat(base))
    types = []
    seen = set()
    # (a set's elements in no order: Magma's of vectors, groups and matrices isn't known here, and a type needs none)
    for y in s.items if isinstance(s, MSet) else _iter(s):
        # (one element held many times, a shared inner sequence, is typed once: its type is the same each time)
        if not isinstance(y, (int, str, float, bool)):
            if id(y) in seen:
                continue
            seen.add(id(y))
        # (a category in a sequence is Cat, its own type Cat[RngIntElt]:
        # SeqEnum[Cat], as Magma's)
        # (a map too, wherever the collection is: [m] is SeqEnum[Map], m itself Map[RngInt, RngInt])
        t = "Cat" if isinstance(y, _Cat) else "Map" if isinstance(y, MMap) else _ext_type(y)
        if t not in types:
            types.append(t)
    if not types:
        return "Any"
    # (beside [1], an empty [] is a SeqEnum[RngIntElt] too)
    types = [t for t in types if not t.endswith("[Any]") or not any(v != t and v.startswith(t[:-4]) for v in types)]
    if len(types) == 1:
        return types[0]
    return "FldRatElt" if set(types) <= {"RngIntElt", "FldRatElt"} else "Any"


def _no_rationals(name, a, b, pos=None):
    """Integers only, as div, mod and Gcd take them: with a rational (an
    integral one too), Magma's error names both as rationals, the common
    universe it found (checked against Magma, CORR-765-1)."""
    if _num(a) and _num(b) and (isinstance(a, _Fraction) or isinstance(b, _Fraction)):
        raise MagmaError("Bad argument types\nArgument types given: FldRatElt, FldRatElt", "'%s'" % name, True, pos)


def _bad_types(name, args, pos=None):
    """Magma's error for arguments no signature of `name` accepts."""
    if name.endswith(":="):
        # x +:= y: Magma doesn't list the types
        return MagmaError("Bad argument types", "'%s'" % name, True, pos)
    if any(getattr(a, "_marked", False) is True for a in args):
        return _groups().points_refusal()
    for a in args:
        if getattr(a, "_count_only", False):
            return _Refusal(a.msg, a.where)  # (Magma's sequence of classes would be taken: lib/_magma_classes.py)
        if hasattr(type(a), "_magma_binary"):  # (a matrix group or its element, which Magma's may take)
            return _Refusal("%s of a %s is not supported yet" % (name, _type_of(a)), "'%s'" % name)
    # (an argument given by reference, f(~x), is marked "~", as Magma's:
    # the procedure call being made is that intrinsic's, _refcall)
    rc = _REFCALL[0]
    refs = rc[1] if rc is not None and rc[0] is globals().get(name) else ()
    # (one memo for the whole message: a collection held many times is scanned once)
    _TYPE_MEMO.append({})
    try:
        types = [_ext_type(a) + (" ~" if i in refs else "") for i, a in enumerate(args)]
    finally:
        _TYPE_MEMO.pop()
    # (no arguments: "Argument types given:" ends the line, as Magma's)
    return MagmaError("Bad argument types\nArgument types given:" + "".join(
        (", " if i else " ") + t for i, t in enumerate(types)), "'%s'" % name, True, pos)


# ------------------------------------------------------------------ signatures
#
# A Magma intrinsic is one name over many signatures: Trace of a matrix,
# of a number field element and of a finite field element are different
# functions, chosen by the types of the arguments.  An intrinsic converted
# to this form registers each signature it implements (_signature) and is
# bound to a dispatcher that picks the most specific one, as Magma does;
# arguments no signature accepts get Magma's "Bad argument types".

# The types each of Magma's types is also, as Magma's ISA answers (checked
# against Magma 2.18 with ISA): only those of the values Sagebrush makes.
_ISA_UP = {t: frozenset(s.split()) for t, s in {
    "RngIntElt": "RngElt", "FldRatElt": "FldElt RngElt", "FldReElt": "FldElt RngElt",
    "FldFinElt": "FldElt RngElt", "FldNumElt": "FldAlgElt FldElt RngElt",
    "FldFunRatUElt": "FldFunRatElt FldElt RngElt", "FldFunRatElt": "FldElt RngElt",
    "FldQuadElt": "FldNumElt FldAlgElt FldElt RngElt", "RngUPolElt": "RngElt", "RngMPolElt": "RngElt",
    "AlgMatElt": "MtrxS Mtrx RngElt", "ModMatRngElt": "MtrxS Mtrx", "ModMatFldElt": "ModMatRngElt MtrxS Mtrx",
    "ModTupRngElt": "Mtrx", "ModTupFldElt": "ModTupRngElt Mtrx",
    "RngIntResElt": "RngElt", "RngIntRes": "Rng Str",
    "GrpPermElt": "", "GrpPerm": "Str",
    "CrvEll": "CrvPln Crv Sch Str", "CrvPln": "Crv Sch Str", "CrvHyp": "Crv Sch Str", "Crv": "Sch Str",
    "BoolElt": "", "MonStgElt": "", "Tup": "", "List": "", "Rec": "", "Cat": "", "RecFrmt": "",
    "Code": "Str", "AlgChtrElt": "RngElt",
    "UserProgram": "", "Intrinsic": "",
    "SeqEnum": "Str", "RngIntEltFact": "SeqEnum Str", "SetEnum": "Str", "SetIndx": "Str", "GSetIndx": "SetIndx Str", "SetMulti": "Str",
    "Map": "Str",
    "RngInt": "Rng Str", "FldRat": "Fld Rng Str", "FldRe": "Fld Rng Str", "FldFin": "Fld Rng Str",
    "FldCyc": "FldAlg Fld Rng Str",
    "FldNum": "FldAlg Fld Rng Str", "FldQuad": "FldNum FldAlg Fld Rng Str", "FldFunRat": "Fld Rng Str",
    "FldOrd": "FldAlg Fld Rng Str", "FldOrdElt": "FldAlgElt FldElt RngElt",
    "RngOrdElt": "RngElt", "RngQuadElt": "RngOrdElt RngElt", "RngCycElt": "RngOrdElt RngElt",
    "RngOrd": "Rng Str", "RngQuad": "RngOrd Rng Str", "RngCyc": "RngOrd Rng Str", "RngUPol": "Rng Str", "RngMPol": "Rng Str",
}.items()}
# (every type the table names: ISA of another is not known here)
_ISA_KNOWN = frozenset(_ISA_UP) | frozenset().union(*_ISA_UP.values()) | {"Any", "GrpAb", "Assoc", "MonStg"}


def _isa(t, s):
    return s == "Any" or t == s or s in _ISA_UP.get(t, ())


def ISA(t, s):
    """Whether the type t is also the type s (ISA(FldQuadElt, FldNumElt))."""
    if not isinstance(t, _Cat) or not isinstance(s, _Cat):
        raise _bad_types("ISA", [t, s])
    if t == s:
        return True
    if t not in _ISA_UP or s not in _ISA_KNOWN:
        raise MagmaError("ISA(%s, %s) is not supported yet" % (t, s), "'ISA'")
    return _isa(t, s)


# name -> [(types, implementation or None, result type)], in registration
# order; None: a signature Magma has that Sagebrush doesn't implement yet
_SIGNATURES = {}


def _signature(name, *types, ret="Any"):
    """Registers the decorated function as name's implementation for
    arguments of these Magma types (each type or one it ISA)."""
    for t in types:
        assert t in _ISA_KNOWN, t

    def register(f):
        _SIGNATURES.setdefault(name, []).append((types, f, ret))
        return f
    return register


def _unimplemented_signature(name, *types, ret="Any"):
    """A signature of Magma's that Sagebrush doesn't implement yet: such
    arguments are refused in words, not with Bad argument types."""
    _SIGNATURES.setdefault(name, []).append((types, None, ret))


def _dispatch_type(x):
    return _type_name(x) or _type(x)


def _dispatcher(name):
    sigs = _SIGNATURES[name]

    def intrinsic(*args):
        ts = [_dispatch_type(a) for a in args]
        fits = [s for s in sigs if len(s[0]) == len(ts) and all(_isa(t, u) for t, u in zip(ts, s[0]))]
        if not fits:
            if any(t not in _ISA_UP or isinstance(a, _sfrac.PrincipalIdeal) for t, a in zip(ts, args)):
                # (a value whose type the table doesn't know: its
                # signatures may exist in Magma, so not Bad argument types)
                raise MagmaError("%s with these arguments is not supported yet" % name, "'%s'" % name)
            # (at the call's "(", as Magma points)
            raise _bad_types(name, args, _call_pos(name))
        # (the most specific: each of its types ISA those of every other fit)
        best = [s for s in fits if all(all(_isa(a, b) for a, b in zip(s[0], o[0])) for o in fits)]
        if len(best) != 1:
            raise MagmaError("%s: more than one signature fits %s" % (name, ", ".join(ts)), "'%s'" % name)
        f = best[0][1]
        if f is None:
            raise MagmaError("%s of a %s is not supported yet" % (name, ", ".join(ts)), "'%s'" % name)
        return f(*args)

    intrinsic.__name__ = name
    intrinsic.__qualname__ = name
    intrinsic._magma_signatures = sigs
    return intrinsic


# ------------------------------------------------------------------ one-variable rational function fields

def _fun_poly_bits(p):
    """The bits of a polynomial's coefficients."""
    bits = 0
    for c in getattr(p, "_c", ()):
        if not _is_ff(c):
            c = _Fraction(c)
            bits += max(1, abs(int(c.numerator)).bit_length(), int(c.denominator).bit_length())
        else:
            bits += 1
    return max(1, bits)


def _fun_base_key(k):
    if k is _QQ:
        return ("Q",)
    if k is _ZZ:
        return ("Z",)
    if isinstance(k, _MFinField) and k.n == 1:
        return ("Fp", k.p)
    return None


# A 64-entry/4 MiB strong LRU plus weak live identity registry.  Eviction
# drops only the derived strong retention: a live alias still resolves to
# the same canonical parent and mutable generator name.
import weakref as _weakref
_FUN_LIVE = _weakref.WeakValueDictionary()
_FUN_CACHE = {}
_FUN_LRU = []
_FUN_CACHE_BYTES_MAX = 4 << 20
_FUN_CACHE_ENTRY_BYTES = 1 << 16  # reservation for one parent
_FUN_CACHE_COUNT = min(64, _FUN_CACHE_BYTES_MAX // _FUN_CACHE_ENTRY_BYTES)
_FUN_POLY_BY_BASE = _weakref.WeakValueDictionary()
_FUN_POLY_LRU = []


def _fun_remember_poly(key, ring):
    """Remember at most 64 source presentations, without retaining values."""
    _FUN_POLY_LRU[:] = [k for k in _FUN_POLY_LRU if k in _FUN_POLY_BY_BASE and k != key]
    while len(_FUN_POLY_LRU) >= _FUN_CACHE_COUNT:
        _FUN_POLY_BY_BASE.pop(_FUN_POLY_LRU.pop(0), None)
    _FUN_POLY_BY_BASE[key] = ring
    _FUN_POLY_LRU.append(key)


def _fun_cache_get(key):
    F = _FUN_LIVE.get(key)
    if F is not None:
        # A live identity may have outlived its strong-LRU slot.  Re-retain
        # it through the same bounded insertion path, including eviction.
        _fun_cache_put(key, F)
    return F


def _fun_cache_put(key, F):
    # Commit only after F is complete.  A failure before here publishes no
    # parent, cache entry or generator-name mutation.
    while key not in _FUN_CACHE and len(_FUN_CACHE) >= _FUN_CACHE_COUNT:
        old = _FUN_LRU.pop(0)
        _FUN_CACHE.pop(old, None)
    _FUN_LIVE[key] = F
    _FUN_CACHE[key] = F
    if key in _FUN_LRU:
        _FUN_LRU.remove(key)
    _FUN_LRU.append(key)


class _MFunRat:
    """Magma's FldFunRat over Q, Z, or GF(p)."""

    _named = False  # (whether its generator was given a name)

    def __init__(self, ground, source=None):
        global _FUN_FIELDS
        _FUN_FIELDS = True
        self._ground = ground
        self._char = ground.p if isinstance(ground, _MFinField) else 0
        self._name = "$.1"
        if ground is _ZZ:
            self._backend_ring = _sp.PolynomialRing_(_sp.QQ, self._name)
            # (the session's one polynomial ring over the integers, _zq_ring, as Magma has one: its names are
            # the ring's wherever it was named, PolynomialRing, IntegerRing(F) or ChangeRing)
            self._integer_ring = source or _zq_ring(_sp.ZZ)
        elif ground is _QQ:
            self._backend_ring = _sp.PolynomialRing_(_sp.QQ, self._name)
            self._integer_ring = source or _zq_ring(_sp.QQ)
        else:
            self._backend_ring = _sff.PolynomialRing_ff(ground.K, self._name)
            self._integer_ring = source or _MFFPolyRing(ground)
        self._frac = _sfrac.FractionField_(self._backend_ring)
        self._one = self._backend_ring(1)

    def __repr__(self):
        base = "Integer Ring" if self._ground is _ZZ else "Rational Field" if self._ground is _QQ else _gf_name(self._ground)
        return "Univariate rational function field over %s\nVariables: %s" % (base, self._name)

    def _magma_names(self, names):
        if len(names) != 1:
            raise _arg_error("AssignNames", "Argument 2 must have length 1")
        name = str(names[0])
        # The private arithmetic ring, never the public source ring, follows
        # the field generator.  Commit both only after validation.
        self._name = name
        self._backend_ring._name = name
        self._named = True

    def _magma_gen(self, i):
        if i != 1:
            raise MagmaError("Value for name index (%d) should be in the range [1..1]" % i, "'.'", True)
        return _MFunRatElt(self, self._frac.gen())

    def _magma_eq(self, o, op):
        if isinstance(o, _MFunRat):
            return self is o
        raise _bad_types(op, (self, o))

    def _magma_coerce(self, x):
        try:
            return _MFunRatElt(self, self._coerce_value(x))
        except ZeroDivisionError:
            raise MagmaError("Division by zero", "'!'", False)
        except MagmaError:
            raise
        except (TypeError, ValueError, ArithmeticError):
            raise MagmaError("Illegal coercion", "'!'", False)

    def _magma_contains(self, x):
        return _more().in_functions(x, self)

    def _accepts(self, x):
        """Whether x goes into the field beside one of its elements, + * eq: Magma's automatic coercion."""
        return _ratfun().accepts(self, x)

    def _coerce_poly(self, x):
        if isinstance(x, _sp.Polynomial):
            return self._backend_ring(x._c)
        if isinstance(x, _MFFPoly) and isinstance(self._ground, _MFinField) and x.R.F is self._ground:
            return self._backend_ring(x.p._c)
        if hasattr(x, "parent") and x.parent() is self._backend_ring:
            return x
        return None

    def _coerce_value(self, x):
        """The value (the v of an _MFunRatElt) of F!x, by the explicit coercion !."""
        return _ratfun().coerce_value(self, x)

    def _constant(self, x):
        if self._ground is _QQ or self._ground is _ZZ:
            if _is_ff(x) or isinstance(x, (_MFinField, MReal, str)):
                raise TypeError("not a rational constant")
            return _Rational(x)
        return self._ground._magma_coerce(x)

    def _display(self, v):
        """Print Z-ground values using Magma's integral presentation."""
        if self._ground is not _ZZ:
            return repr(v)
        n, d = self._parts(v)
        # Re-home only the presentation coefficients in the private ring so
        # the live field name is used without renaming the source Z[u].
        n = self._backend_ring(n._c)
        d = self._backend_ring(d._c)
        if d == 1:
            return repr(n)
        ns, ds = repr(n), repr(d)
        if "+" in ns[1:] or "-" in ns[1:]:
            ns = "(" + ns + ")"
        if any(c in ds[1:] for c in "+-*/"):
            ds = "(" + ds + ")"
        return ns + "/" + ds

    def _poly_out(self, p):
        if self._ground is _ZZ:
            return self._integer_ring([int(_Fraction(c)) for c in p.list()])
        if self._ground is _QQ:
            return self._integer_ring(p.list())
        return _MFFPoly(self._integer_ring, self._integer_ring.P(p.list()))

    def _parts(self, v):
        n, d = v.numerator(), v.denominator()
        if self._ground is not _ZZ:
            return self._poly_out(n), self._poly_out(d)
        qs = [_Fraction(c) for c in n.list()] + [_Fraction(c) for c in d.list()]
        L = 1
        for q in qs:
            L = L * int(q.denominator) // _math.gcd(L, int(q.denominator))
        ni = self._integer_ring([int(_Fraction(c) * L) for c in n.list()])
        di = self._integer_ring([int(_Fraction(c) * L) for c in d.list()])
        return ni, di


class _MFunRatElt:
    __slots__ = ("F", "v")

    def __init__(self, F, v):
        self.F, self.v = F, v if isinstance(v, _sfrac.FractionFieldElement) else F._frac(v)

    def __repr__(self):
        return self.F._display(self.v)

    __str__ = __repr__

    def _magma_parent(self):
        return self.F

    def __bool__(self):
        return bool(self.v)

    def __neg__(self):
        return _fun_unary("-", self)

    def __add__(self, o):
        return _fun_binary("+", self, o)

    __radd__ = __add__

    def __sub__(self, o):
        return _fun_binary("-", self, o)

    def __rsub__(self, o):
        return _fun_binary("-", o, self)

    def __mul__(self, o):
        return _fun_binary("*", self, o)

    __rmul__ = __mul__

    def __truediv__(self, o):
        return _fun_binary("/", self, o)

    def __rtruediv__(self, o):
        return _fun_binary("/", o, self)

    def __pow__(self, n):
        return _fun_power(self, n)

    def __eq__(self, o):
        return _ratfun().python_eq(self, o)

    def __hash__(self):
        return _ratfun().hash_of(self)


def _fun_parent_from(a, b=None):
    """The rational function field in which a and b meet, at least one of them its element; None if neither is a
    rational function."""
    return _ratfun().parent_from(a, b)


def _fun_shown(a, b):
    """The operands a, b of div, mod or GCD, one of them a rational function, as Magma's error names their types."""
    return _ratfun().shown(a, b)


def _fun_binary(op, a, b, pos=None):
    """a op b, one of them a rational function: op is + - * / or /:=.  None if neither is."""
    return _ratfun().binary(op, a, b, pos)


def _fun_unary(op, a, pos=None):
    return _MFunRatElt(a.F, -a.v)


def _fun_power(a, n, pos=None):
    if not isinstance(n, int) or isinstance(n, bool):
        raise _bad_types("^", (a, n), pos)
    try:
        return _MFunRatElt(a.F, a.v ** n)
    except ZeroDivisionError:
        raise MagmaError("Division by zero", "'^'", True, pos)


def _fun_equal(a, b, pos=None, op="eq"):
    """a eq b, one of them a rational function; op names the operator in the error."""
    return _ratfun().equal(a, b, pos, op)


def _fun_quotient(a, b, pos, op="/"):
    """a / b (op "/") or the value of a /:= b (op "/:="), at least one of them a univariate polynomial over the integers,
    the rationals or a finite field.  None for polynomials over another field than the rationals or a
    prime field (the callers refuse them in words)."""
    return _ratfun().quotient(a, b, pos, op)


def _fun_field(ground, source=None, name="FunctionField"):
    key = _fun_base_key(ground)
    if key is None:
        if isinstance(ground, _MFinField):
            raise MagmaError("%s over a non-prime finite field waits for R0b" % name, "'%s'" % name, True)
        raise MagmaError("%s of a %s is not supported yet" % (name, _type_of(ground)), "'%s'" % name, True)
    if source is None:
        source = _FUN_POLY_BY_BASE.get(key)
    F = _fun_cache_get(key)
    if F is None:
        F = _MFunRat(ground, source)
        _fun_cache_put(key, F)
    elif source is not None:
        # A source-ring presentation affects IntegerRing/Numerator but never
        # the private arithmetic variable or the source ring's own name.
        F._integer_ring = source
    return F


def FunctionField(k, n=None):
    if n is not None:
        raise MagmaError("FunctionField in more than one variable waits for the separate RM stage", "'FunctionField'", True)
    return _fun_field(k, name="FunctionField")


def RationalFunctionField(k, n=None):
    if n is not None:
        raise MagmaError("RationalFunctionField in more than one variable waits for the separate RM stage", "'RationalFunctionField'", True)
    return _fun_field(k, name="RationalFunctionField")


def FieldOfFractions(R):
    if isinstance(R, _sp.PolynomialRing_):
        k = _ZZ if R.base_ring() is _sp.ZZ else _QQ if R.base_ring() is _sp.QQ else None
    elif isinstance(R, _MFFPolyRing):
        k = R.F
    else:
        k = None
    if k is None:
        raise MagmaError("FieldOfFractions of a %s is not supported yet" % _type_of(R), "'FieldOfFractions'", True)
    return _fun_field(k, R, "FieldOfFractions")


FractionField = FieldOfFractions


# ------------------------------------------------------------------ polynomials

# PolynomialRing(Integers()) and PolynomialRing(Rationals()), one of each for the session, as Magma 2.18-5 has it
# (base ring name -> ring): P := PolynomialRing(Rationals()); Q<t> := PolynomialRing(Rationals()); is one ring,
# and naming it renames it everywhere, P.1 printing as t
_ZQ_RINGS = {}


def PolynomialRing(R, n=None, order=None):
    """The polynomial ring in n variables over R, lexicographic: multivariate
    whenever a rank is given, 1 too, as Magma's (its type, coefficients and
    printing are not the univariate ring's). Without a rank, the session's
    ring over the integers or rationals (_ZQ_RINGS), or the finite or number
    field's own ring."""
    if order is not None and not isinstance(n, (MSeq, MRange)) and (
            not isinstance(order, str) or isinstance(order, _Cat) or not _is_ring(R) or
            not _int(n)):
        # (an order that isn't a string, a base that isn't a ring, or a rank that isn't an integer: Magma's;
        # another ring, Integers(8), is refused in words below)
        raise _bad_types("PolynomialRing", (R, n, order), _located("PolynomialRing"))
    if isinstance(order, str) and order != "lex":
        raise _Refusal('This monomial order is not supported yet. Use PolynomialRing(R, n, "lex") '
                         'for lexicographic order.', "'PolynomialRing'")
    if n is not None and (not _int(n) or n < 1):
        raise _Refusal("PolynomialRing of a rank below 1 is not supported yet. Use PolynomialRing(R, n) for unweighted variables.", "'PolynomialRing'")
    if n is not None:
        import _magma_mpoly
        return _magma_mpoly.ring(R, n)
    if isinstance(R, _MNumberField):
        import _magma_coeffpoly
        return _magma_coeffpoly.coefficient_parent(R)
    if isinstance(R, _MFinField):
        out = _ffpoly_ring(R)
        key = _fun_base_key(R)
        if key is not None:
            _fun_remember_poly(key, out)
        return out
    base = _sp.ZZ if R is _ZZ else _sp.QQ if R is _QQ else None
    if base is None:
        raise MagmaError("PolynomialRing over a %s is not supported yet" % _type_of(R), "'PolynomialRing'")
    out = _zq_ring(base)
    _fun_remember_poly(_fun_base_key(R), out)
    return out


def _zq_ring(base):
    """The session's one polynomial ring over base (ZZ or QQ, _ZQ_RINGS)."""
    out = _ZQ_RINGS.get(base._name)
    if out is None:
        out = _ZQ_RINGS[base._name] = _MPolyRingZQ(base, "$.1")
    return out


class _MPolyRingZQ(_sp.PolynomialRing_):
    """PolynomialRing(Integers()) or PolynomialRing(Rationals()) in Magma mode.
    Until its variable is named, it prints as P.1 for the oldest global P that
    holds the ring now, and as $.1 when none does (Magma: `P := PolynomialRing(
    Rationals()); P.1 + 1;` prints P.1 + 1).  Only the printing changes: the
    ring's _name, which equality and hashing use, stays $.1, and a name given
    to it, R<x> := ..., is _shown (the ring is shared, _ZQ_RINGS: naming it
    again renames it, with its elements kept in sets and as keys)."""

    _shown = None

    def __repr__(self):
        if self._shown is not None:
            return "Univariate Polynomial Ring in %s over %r" % (self._shown, self._base)
        return _sp.PolynomialRing_.__repr__(self)

    # (the name the ring's variable was given, for what is built from it: a number field's generator, a ring
    # made in the same variable)
    def variable_name(self):
        return self._shown if self._shown is not None else self._name

    def variable_names(self):
        return (self.variable_name(),)

    def change_ring(self, R):
        # (over the integers or the rationals, the session's one ring there, as Magma's: a polynomial over the
        # integers taken to the rationals, by ChangeRing or a gcd, is in PolynomialRing(Rationals()), printed by
        # that ring's name)
        if R is _sp.ZZ or R is _sp.QQ:
            return _zq_ring(R)
        return _sp.PolynomialRing_.change_ring(self, R)

    def _repr_name(self):
        if self._shown is not None:
            return self._shown
        if self._name != "$.1":
            return self._name
        v = _global_name(self)
        return "%s.1" % v if v is not None else "$.1"


def _coefficient_ring(Q):
    """The sequence's declared or inferred coefficient ring, even when emptied."""
    R = _ZZ if isinstance(Q, MRange) else _fixed_universe(Q)
    if R is None:
        w = _universe(Q, fixed=True)
        if w is None:
            return None
        # Integers in a mixed sequence need not have been lifted yet.
        x = next((c for c in Q if c is not _UNDEF and not _num(c)), w[1])
        # A mixed cat may have left a polynomial or number field element first.
        if isinstance(x, (_sp.Polynomial, _MNFElt)) and any(
                c is not _UNDEF and not _num(c) and not isinstance(c, type(x)) for c in Q):
            return _NOINF
        if isinstance(x, (_MNFElt, _sp.Polynomial, _MFFPoly)) or _is_ff(x):
            R = Parent(x)
        elif _num(x):
            R = _infer_from(Q) if Q else Parent(x)
        else:
            return _NOINF
    return R


# Empty isinstance targets until _magma_coeffpoly registers the two classes.
_MCoeffPoly = _MCoeffPolyRing = ()
# Likewise for the multivariate rings and ideals in _magma_mpoly.
_MMPoly = _MMRing = _MMIdeal = ()


@_signature("Polynomial", "SeqEnum", ret="RngUPolElt")
def _polynomial_seq(Q):
    import _magma_coeffpoly
    return _magma_coeffpoly.polynomial_seq(Q)


@_signature("Polynomial", "Rng", "SeqEnum", ret="RngUPolElt")
def _polynomial_ring(R, Q):
    import _magma_coeffpoly
    return _magma_coeffpoly.polynomial_ring(R, Q)


def _admit_poly_ranges(Q, F=None):
    """Count nested coefficient lists and lazy ranges before expanding any.
    A range holds only integers, so no field conversion needs to visit it."""
    left, fields = _COLLECT_MAX, []
    stack = [iter((Q,))]
    while stack:
        x = next(stack[-1], _FF_SCAN_END)
        if x is _FF_SCAN_END:
            stack.pop()
        elif isinstance(x, (MSeq, MRange)):
            left -= x.size() if isinstance(x, MRange) else len(x)
            if left < 0:
                raise _collect_refusal()
            if isinstance(x, MSeq):
                stack.append(iter(x))
        elif F is not None and _is_ff(x) and x.parent() is not F.K:
            fields.append(x)
    if F is not None:
        return _ff_collection_budget(F, fields, "'!'")


class _MPolyVariable:
    def _magma_names(self, names):
        if names:
            self.name = names[0]

    def _var(self):
        if self.name is not None:
            return self.name
        v = _global_name(self)
        return "%s.1" % v if v is not None else "$.1"


# The procedure call being made with reference arguments (f(~x, y)), as the
# translator emits it: (the callee, the positions passed by reference),
# for the procedures that check them (AssignNames).
_REFCALL = [None]
_VAR = (0,)
# The same for a part, Append(~S[1], x): its sequence is written into in place, as S[1][k] := x writes into it.
_PART = tuple([0])
# (the intrinsics that check a variable without a value themselves: Sort(~S, ~p) gives p its first, and for the others
# Magma says which argument has none)
_CHECKED_REFS = frozenset(("Sort ParallelSort Prune Include Exclude ExtractRep SwapRows SwapColumns AddRow AddColumn MultiplyRow MultiplyColumn "
                           "RemoveRow RemoveColumn").split())


def _ref_check(prog, n, refs, at):
    """A procedure statement with ~ arguments (at the places refs, of n), checked as Magma checks it before the program
    starts: their count, then from the last to the first whether each is a reference where prog declares one.  (Not in
    _refcall itself, which stays on the stack in a recursion.)"""
    if n != len(prog._mparams):
        raise MagmaError("Number of arguments (%d) does not equal expected number of arguments (%d)" % (n, len(prog._mparams)),
                         "procedure call", False, at)
    for i in reversed(range(n)):
        if (i in refs) != (i in getattr(prog, "_mrefs", ())):
            raise MagmaError("Argument %d must be a %s" % (i + 1, "value (not a variable reference)" if i in refs else "variable reference (use ~)"),
                             "procedure call", False, at)


def _refcall(*args, **kw):
    """f(*args) called as a procedure statement, the arguments at refs by
    reference: _refcall(f, refs, *args, **kw), f and refs taken from args so
    that no name of this function's meets a parameter of the call's
    (P(~y : f := 10), #6793).  refs is _VAR for Append(~S, x), Include(~S, x)
    and the others that write into a variable S's own collection in place."""
    f, refs, args = args[0], args[1], args[2:]
    at = None
    if isinstance(f, _KwBound):
        f, kw, at = f.f, {**f.kw, **kw}, f.pos
    # (one variable at several reference positions: told to a program's procedure, which keeps them one
    # variable, _aliased; an intrinsic's are never one another's; never one of the call's parameters)
    mal, to = kw.pop("_mal", None), kw.pop("_mto", None)
    if kw:
        _kw_check(f, len(args), kw, at)
    if mal is not None and getattr(_program_of(f), "_mal_ok", False):
        kw["_mal"] = mal
    old = _REFCALL[0]
    _REFCALL[0] = (f, refs if refs is _VAR else tuple(refs))
    try:
        prog = _program_of(f)
        if _user_fn(prog):
            at = at or to and to[1]
            _ref_check(prog, len(args), refs, at)
        elif any(a is _UNASSIGNED for a in args) and getattr(f, "__name__", None) not in _CHECKED_REFS:
            # (an intrinsic given a variable without a value)
            raise _bad_types(getattr(f, "__name__", "procedure call"), args)
        if _user_fn(prog):
            _REFCALL[0] = None  # (the calls in a program's body are none of them this one)
            if to is not None and None in to[2:]:
                # (a part, P(~S[1]): the procedure writes into a copy, put back when it ends, so that after an error S is as it
                # was, as Magma's)
                args = [_own(x) if i in refs and to[2 + refs.index(i)] is None else x for i, x in enumerate(args)]
        if refs is _VAR and f is Append and len(args) == 2 and type(args[0]) in (MSeq, MList):
            s, x = args
            if type(s) is MSeq:
                return _done(_append(s, x, _mine))
            x = _put(x)
            s = _mine(s)
            s.append(x)
            return _done(s)
        if refs is _PART and f is Append and len(args) == 2:
            return _append_part(*args)
        return f(*args, **kw)
    except Exception as e:
        if to is not None:
            _refs_given(e, refs, to)
        raise
    finally:
        _REFCALL[0] = old


# (the elements R<x> := value takes without naming anything, as Magma 2.18-5's AssignNames: a polynomial or a
# rational function; any other element, a collection, a map or a program is its Bad argument types)
_NAMES_TAKEN = frozenset("RngUPolElt RngMPolElt FldFunRatUElt FldFunRatMElt".split())
_NOT_NAMEABLE = frozenset("SeqEnum SetEnum SetIndx SetMulti Tup List Map UserProgram Intrinsic Rec".split())
# (the structures whose names Magma gives through Name, one generator at a time, R<x> := value binding x to
# Name(R, 1) and so on: those with no AssignNames of their own)
_NAMED_ONE_BY_ONE = frozenset("FldRat FldRe RngIntRes RngInt ModTupFld ModTupRng GrpPerm".split())


def _assign_gen_names(R, names, pos=None):
    """R<x, ...> := ...: the generators' names (a list of strings), checked as Magma 2.18-5's AssignNames
    checks them before any is given, its error at the target's < (pos): a value that is no structure is Bad
    argument types; too many names for the structure, its count.  (A structure named one generator at a
    time is checked by _gen_name instead.)"""
    _TYPE_MEMO.append({})
    try:
        t = _ext_type(R)
    finally:
        _TYPE_MEMO.pop()
    # (a value without a Magma type, a rational function over Q, keeps the refusal below)
    head = t.split("[")[0]
    if (head.endswith("Elt") and head not in _NAMES_TAKEN) or head in _NOT_NAMEABLE:
        raise MagmaError("Bad argument types\nArgument types given: %s ~, SeqEnum[MonStgElt]" % t, "'AssignNames'",
                         True, pos)
    if len(names) > 1:
        count = ("must have length 1" if head in ("FldFin", "RngUPol", "FldCom") else
                 "should have length at most 1" if head == "FldFunRat" else
                 "must have length 2" if head in ("FldNum", "FldQuad", "FldCyc") else None)
        if count is not None:
            raise MagmaError("Argument 2 " + count, "'AssignNames'", True, pos)
    if isinstance(R, _MPolyRingZQ) and names:
        # (the session's shared ring: renamed for printing only, _shown)
        R._shown = names[0]
    elif isinstance(R, _sp.PolynomialRing_) and names:
        R._name = names[0]
    elif hasattr(R, "_magma_names"):
        R._magma_names(names)
    return R


def AssignNames(*args):
    """AssignNames(~R, names): a procedure, R by reference (checked as the
    call is made, whatever the procedure's name there, before any effect:
    called as a function, or with another argument by reference, it is
    Magma's Bad argument types); over a finite field one name, a string.
    Checked against Magma 2.18."""
    rc = _REFCALL[0]
    me = globals().get("AssignNames")
    refs = rc[1] if rc is not None and rc[0] is me else ()
    bad = lambda: MagmaError("Bad argument types\nArgument types given: " + ", ".join(
        _ext_type(a) + (" ~" if k in refs else "") for k, a in enumerate(args)), "'AssignNames'", True)
    if refs != (0,) or len(args) != 2:
        raise bad()
    R, names = args
    if isinstance(R, _MFFPolyRing):
        # (a sequence of strings, then of one: [1, 2] is Bad argument types,
        # ["t", "u"] and [] "must have length 1", as Magma's)
        if not isinstance(names, MSeq) or any(not isinstance(c, str) or isinstance(c, _Cat) for c in names):
            raise bad()
        if len(names) != 1:
            raise _arg_error("AssignNames", "Argument 2 must have length 1")
        return _assign_gen_names(R, [names[0]])
    return _assign_gen_names(R, names)


def _poly_parts(f):
    return f


def _mpoly_arg(name, f):
    if not isinstance(f, _MMPoly):
        raise MagmaError("%s with this argument is not supported yet" % name, "'%s'" % name)
    return f


def TotalDegree(f):
    return _mpoly_arg("TotalDegree", f)._magma_degree()


def Terms(*args):
    """The terms of a polynomial: in one variable from the constant one up, in several the leading one first."""
    return _polyparts().one("Terms", args)


def Monomials(*args):
    """The monomials: in one variable every power up to the degree, in several those of the terms."""
    return _polyparts().one("Monomials", args)


def LeadingTerm(f):
    return _mpoly_arg("LeadingTerm", f).leading_term()


def LeadingMonomial(*args):
    """The leading monomial of a polynomial in several variables."""
    return _polyparts().one("LeadingMonomial", args)


def Content(*args):
    """The content of a polynomial: over the integers the gcd of its coefficients, over a field 1 (0 for 0)."""
    return _polyparts().one("Content", args)


def PrimitivePart(*args):
    """The polynomial divided by its content."""
    return _polyparts().one("PrimitivePart", args)


def ContentAndPrimitivePart(*args):
    """Content and primitive part."""
    return _polyparts().one("ContentAndPrimitivePart", args)


def Contpp(*args):
    """Content and primitive part."""
    return _polyparts().one("Contpp", args)


def HasRoot(*args):
    """HasRoot(f) and HasRoot(f, R): whether f has a root in its coefficient ring, or in R, and one."""
    return _polyparts().has_root(args)


def IsMonic(*args):
    """Whether the leading coefficient of a polynomial in one variable is 1."""
    return _polyparts().one("IsMonic", args)


def Reductum(*args):
    """A polynomial without its leading term."""
    return _polyparts().one("Reductum", args)


def TrailingTerm(*args):
    """The last term of a polynomial."""
    return _polyparts().one("TrailingTerm", args)


def TrailingCoefficient(*args):
    """The coefficient of a polynomial's last term."""
    return _polyparts().one("TrailingCoefficient", args)


def Exponents(*args):
    """The exponents from the lowest to the degree; of a term in several variables, the exponents of the variables."""
    return _polyparts().one("Exponents", args)


def Support(*args):
    """The exponents that occur; of a term in several variables, the numbers of its variables."""
    return _polyparts().one("Support", args)


def SquarefreePart(*args):
    """A polynomial if it is squarefree, else the product of its different irreducible factors."""
    return _polyparts().one("SquarefreePart", args)


def IsDivisibleBy(*args):
    """IsDivisibleBy(a, b): whether b divides a, and the quotient."""
    if len(args) != 2:
        raise _bad_types("IsDivisibleBy", args, _located("IsDivisibleBy"))
    if _is_point(args[0]) and _int(args[1]):
        raise MagmaError("IsDivisibleBy of a point of a curve is not supported yet", "'IsDivisibleBy'")
    return _polyparts().is_divisible(*args)


def Interpolation(*args):
    """Interpolation(I, V): the polynomial of degree less than #I with the value V[i] at I[i]."""
    return _polyparts().interpolation(args)


def ChebyshevT(*args):
    """The Chebyshev polynomial of the first kind, of degree n."""
    return _families().chebyshev_t("ChebyshevT", args)


def ChebyshevFirst(*args):
    """The Chebyshev polynomial of the first kind, of degree n."""
    return _families().chebyshev_t("ChebyshevFirst", args)


def ChebyshevU(*args):
    """The Chebyshev polynomial of the second kind, of degree n - 1."""
    return _families().chebyshev_u("ChebyshevU", args)


def ChebyshevSecond(*args):
    """The Chebyshev polynomial of the second kind, of degree n - 1."""
    return _families().chebyshev_u("ChebyshevSecond", args)


def HermitePolynomial(*args):
    """The Hermite polynomial of degree n."""
    return _families().hermite("HermitePolynomial", args)


def LegendrePolynomial(*args):
    """The Legendre polynomial of degree n."""
    return _families().legendre("LegendrePolynomial", args)


def LaguerrePolynomial(*args):
    """The Laguerre polynomial of degree n, with the parameter 0 or a."""
    return _families().laguerre("LaguerrePolynomial", args)


def GegenbauerPolynomial(*args):
    """The Gegenbauer polynomial of degree n with the parameter a."""
    return _families().gegenbauer("GegenbauerPolynomial", args)


def BernoulliPolynomial(*args):
    """The Bernoulli polynomial of degree n."""
    return _families().bernoulli("BernoulliPolynomial", args)


def DicksonFirst(*args):
    """The Dickson polynomial of the first kind, of degree n, with the parameter a."""
    return _families().dickson("DicksonFirst", args, False)


def DicksonSecond(*args):
    """The Dickson polynomial of the second kind, of degree n, with the parameter a."""
    return _families().dickson("DicksonSecond", args, True)


def CyclotomicPolynomial(*args):
    """The polynomial whose roots are the primitive n-th roots of unity."""
    return _families().cyclotomic("CyclotomicPolynomial", args)


def SwinnertonDyerPolynomial(*args):
    """The polynomial of degree 2^n whose roots are the sums of square roots of the first n primes with all signs."""
    return _families().swinnerton_dyer("SwinnertonDyerPolynomial", args)


def GroebnerBasis(I):
    if not isinstance(I, _MMIdeal):
        raise MagmaError("GroebnerBasis with this argument is not supported yet", "'GroebnerBasis'")
    return I.basis()


def Degree(f, sub=None):
    if sub is not None:
        if isinstance(f, _MMPoly):
            return _polyparts().degree_in(f, sub)
        if not isinstance(f, _MFinField) or not isinstance(sub, _MFinField):
            raise _fferr("Degree with these arguments is not supported yet", "Degree")
        if not _ff_is_subfield(sub, f, "Degree"):
            raise _fferr("Argument 2 is not a subfield of argument 1", "Degree")
        return f.n // sub.n
    _not_made("Degree", f, yet=(_sfrac.QuotientElement, _MPolyQuotient, _sfrac.PrincipalIdeal))
    if isinstance(f, _MFunRatElt):
        if not f.v:
            return -1
        return max(f.v.numerator().degree(), f.v.denominator().degree())
    if isinstance(f, _sp.Polynomial):
        return f.degree()
    if hasattr(f, "_magma_degree"):
        return f._magma_degree()
    if _is_perm_group(f) or isinstance(f, _MPerm):
        _groups().show_points(f)
    if _is_perm_group(f):
        return f.n  # (a permutation group's degree: the points it acts on)
    if isinstance(f, _MPerm):
        # (a permutation's degree, as Magma 2.18-5's: the number of points it moves)
        return sum(1 for i, j in enumerate(f.images) if i + 1 != j)
    raise MagmaError("Degree: bad argument")


def _nonzero_poly(name, f):
    if isinstance(f, _sp.Polynomial) and f.is_zero():
        raise _arg_error(name, "Argument 1 is not non-zero")


def _null_coefficients(f):
    """The zero polynomial's coefficients: [] in its coefficient ring (the
    integers, the rationals, a finite field), as Magma's, so its Universe is
    that ring; a plain [] where Sagebrush names no such ring."""
    try:
        return MSeq([], CoefficientRing(f))
    except MagmaError:
        return MSeq([])


def _coefficient_list(f, where, i=None):
    # A scalar has the same coordinates in every power basis. An index
    # beyond the degree likewise gives zero regardless of the generator.
    coeffs = f.list()
    if _is_ff(f) and (i is None or i < len(coeffs)) and any(coeffs[1:]):
        F = _ffwrap(f.parent())
        F._require_basis(where)
        if F.tower_gen is not None:
            return _ffsub.coordinates(f, _sff.GF(F.p), [_ffsub.WORK], _ff_work("Eltseq", f), gen=F.tower_gen)
    return coeffs


def Coefficients(f):
    if isinstance(f, _sfrac.QuotientElement):
        return Eltseq(f)
    if isinstance(f, _MMPoly):
        return f.coefficients()
    if _is_curve(f):
        return aInvariants(f)
    if isinstance(f, _MCoeffPoly):
        return MSeq(f.cs, f.R.base)
    if isinstance(f, _MFFPoly):
        return MSeq(f.p._c) if f.p._c else _null_coefficients(f)
    if not isinstance(f, (_sp.Polynomial, _FFElt)):
        raise _bad_types("Coefficients", (f,))
    if f.is_zero():
        # (the zero polynomial's are [], in its coefficient ring, as Magma's:
        # Universe(Coefficients(P!0)) is that ring, never a null sequence)
        return _null_coefficients(f)
    coeffs = _coefficient_list(f, "'Coefficients'")
    return MSeq((_poly_coeff(f, c) for c in coeffs), CoefficientRing(f) if f.parent().base_ring() == _sp.QQ else None)


def Coefficient(f, i):
    if isinstance(f, _MSeries):
        return f.coefficient(i)
    if isinstance(f, _MFunRatElt):
        raise _bad_types("Coefficient", (f, i))
    if isinstance(f, _MCoeffPoly) and not _int(i):
        raise _bad_types("Coefficient", (f, i))
    if i < 0:
        raise _arg_error("Coefficient", "Argument 2 (%d) should be >= 0" % i)
    if isinstance(f, _MCoeffPoly):
        return f.cs[i] if i < len(f.cs) else _coerce(f.R.base, 0)
    if isinstance(f, _MFFPoly):
        return f.p._c[i] if i < len(f.p._c) else f.R.F.K(0)
    l = _coefficient_list(f, "'Coefficient'", i)
    return _poly_coeff(f, l[i] if i < len(l) else 0)


def LeadingCoefficient(f):
    _not_made("LeadingCoefficient", f, yet=_sfrac.QuotientElement)
    if isinstance(f, _MFunRatElt):
        raise _bad_types("LeadingCoefficient", (f,))
    if isinstance(f, _MCoeffPoly):
        if not f.cs:
            raise _arg_error("LeadingCoefficient", "Argument 1 is not non-zero")
        return f.cs[-1]
    if isinstance(f, _MFFPoly):
        if not f.p._c:
            raise _arg_error("LeadingCoefficient", "Argument 1 is not non-zero")
        return f.p._c[-1]
    _nonzero_poly("LeadingCoefficient", f)
    return _poly_coeff(f, f.leading_coefficient()) if isinstance(f, _sp.Polynomial) else f


def _fun_evaluate(f, x):
    """Evaluate(f, x) for a rational function f."""
    return _polyparts().evaluate_quotient(f, x)


def Evaluate(*args):
    """Evaluate(f, x), f a polynomial or a rational function in one variable; Evaluate(f, xs) and Evaluate(f, v, x) in several."""
    return _polyparts().evaluate(args)


def Derivative(f, k=None):
    """A partial derivative in a variable, or a univariate derivative of order k."""
    if isinstance(f, _MMPoly):
        return f.derivative(k)
    if not isinstance(f, (_sp.Polynomial, _MFFPoly, _MFunRatElt)):
        raise _bad_types("Derivative", [f] if k is None else [f, k])
    if k is None:
        k = 1
    if not _int(k):
        raise _bad_types("Derivative", [f, k])
    if k < 0:
        raise _arg_error("Derivative", "Argument 2 (%d) should be >= 0" % k)
    if isinstance(f, _MFunRatElt):
        v = f.v
        if k > v.numerator().degree() and v.denominator().degree() <= 0:
            v = f.F._frac(0)
            k = 0
        for _ in range(k):
            v = v.derivative()
        return _MFunRatElt(f.F, v)
    if isinstance(f, _MFFPoly):
        return _ffp_derivative(f, k)
    for _ in range(k):
        if f.is_zero():
            break  # (the rest are 0 too: a huge k costs the degree)
        f = f.derivative()
    return f


def _zq_poly(f):
    """Whether f is a polynomial over the integers or the rationals."""
    return isinstance(f, _sp.Polynomial) and f._ring._base in (_sp.ZZ, _sp.QQ)


def _zq_refuse(name, f):
    """The error for an argument of Integral, Normalize or
    SquarefreeFactorization that is not a polynomial over Z or Q: Magma's
    for those it has no signature for, else Sagebrush's."""
    if isinstance(f, (bool, int, _Fraction, MSeq, _MFunRatElt)):
        return _bad_types(name, [f], _located(name))
    return MagmaError("%s of this argument is not supported yet (only of a polynomial over the integers or the rationals)" % name,
                      "'%s'" % name, True, _located(name))


def _zq_error(name, msg):
    """Magma's refusal of an argument, pointed at the call's "(" as Magma's."""
    return MagmaError(msg, "'%s'" % name, True, _located(name))


def Integral(f):
    """The integral of a polynomial over the rationals, with constant term 0."""
    if isinstance(f, _MFFPoly):
        raise _zq_error("Integral", "Coefficient ring must have characteristic 0")
    if not _zq_poly(f):
        raise _zq_refuse("Integral", f)
    if f._ring._base is _sp.ZZ:
        raise _zq_error("Integral", "Coefficient ring of argument 1 is not a field")
    return f.integral()


def Normalize(f):
    """A polynomial over the rationals made monic, over the integers with a
    positive leading coefficient (0 stays 0)."""
    if not _zq_poly(f):
        raise _zq_refuse("Normalize", f)
    if f.is_zero():
        return f
    if f._ring._base is _sp.QQ:
        return f.monic()
    return -f if f.leading_coefficient() < 0 else f


Normalise = Normalize


def SquarefreeFactorization(f):
    """[<g_i, i>]: one square-free factor for each multiplicity i, as Magma's:
    over the rationals monic; over the integers primitive with a positive
    leading coefficient, after the content's primes of multiplicity i."""
    if _int(f):
        return _int_squarefree(int(f))
    if not _zq_poly(f):
        raise _zq_refuse("SquarefreeFactorization", f)
    if f.is_zero():
        raise _zq_error("SquarefreeFactorization", "Argument 1 is not non-zero")
    F = f.squarefree_decomposition()
    R = f._ring
    if R._base is _sp.QQ:
        return MSeq(MTuple([g.monic(), e]) for g, e in F)
    c = abs(int(F.unit()))
    primes = _sa.factor(c) if c > 1 else []
    out = []
    for e in sorted(set([e for _, e in primes] + [e for _, e in F])):
        out += [MTuple([R(p), e]) for p, k in sorted(primes) if k == e]
        out += [MTuple([g, e]) for g, k in F if k == e]
    return MSeq(out)


def _int_squarefree(n):
    """SquarefreeFactorization(n) of an integer: s, m with n = s*m^2 and s
    squarefree, the sign in s, as Magma's (12 is 3, 2; -12 is -3, 2; 1 is
    1, 1)."""
    if n == 0:
        raise _arg_error("SquarefreeFactorization", "Argument 1 is not non-zero")
    s, m = (1 if n > 0 else -1), 1
    for p, e in (_sa.factor(abs(n)) if abs(n) > 1 else []):
        p = int(p)
        m *= p ** (e // 2)
        if e % 2:
            s *= p
    return _multi([s, m])


def Discriminant(f):
    _not_made("Discriminant", f, yet=_sfrac.PrincipalIdeal)
    if hasattr(f, "_magma_discriminant"):
        return f._magma_discriminant()
    if isinstance(f, _ECurveQ):
        return _qelt(f.discriminant())  # (an element of the curve's field, a FldRatElt, integral too)
    if isinstance(f, _sp.Polynomial) and f.degree() < 1:
        raise _arg_error("Discriminant", "Degree of argument is less than 1")
    return _poly_coeff(f, f.discriminant())  # (over the rationals a FldRatElt, integral too)


def Resultant(f, g):
    if isinstance(f, _MFFPoly) or isinstance(g, _MFFPoly):
        return _ffp_resultant(f, g)
    ops = _zq_operands("Resultant", (f, g))
    if ops is not None:
        f, g = ops
    elif not (isinstance(f, _sp.Polynomial) and isinstance(g, _sp.Polynomial)):
        raise _bad_types("Resultant", (f, g))  # (Resultant(1, 2): Magma's, never a Python error)
    r = f.resultant(g)
    # (an element of the coefficient ring: over the rationals a FldRatElt,
    # integral too, as Magma's)
    return _poly_coeff(f, r) if isinstance(r, (int, _Fraction)) else r


def _zq_operands(name, args):
    """Polynomials over the integers or the rationals, with integers or
    rationals among them, in one ring, as Magma takes them: a polynomial
    over the integers among ones over the rationals is one of those (Magma's
    coercion), a constant a polynomial of the ring; a rational with
    polynomials over the integers only (an integral one too), or anything
    else, Magma's "Bad argument types".  None when no polynomial over the
    integers or the rationals is among them."""
    polys = [a for a in args if isinstance(a, _sp.Polynomial)]
    if not polys or not all(_zq_poly(a) for a in polys):
        return None
    over_q = any(a._ring._base is _sp.QQ for a in polys)
    for a in args:
        if not isinstance(a, _sp.Polynomial) and (isinstance(a, bool) or not (
                isinstance(a, int) or over_q and isinstance(a, _Fraction))):
            raise _bad_types(name, args)
    return _zq_lift(_zq_items(list(args), "'%s'" % name))


def _field_element(x):
    """Whether x is an element of a field Magma mode has numbers of: none is prime or irreducible, as Magma's."""
    return isinstance(x, (_MFunRatElt, _Fraction, MReal, _MNFElt, _MComplex)) or _is_ff(x)


def IsIrreducible(f):
    if isinstance(f, _MFFPoly):
        return _ffp_is_irreducible(f)
    if isinstance(f, int) and not isinstance(f, bool):
        return bool(_sa.is_prime(abs(f)))
    if isinstance(f, _MOrderElt):
        raise MagmaError("Algorithm not possible for this type of element", "'IsIrreducible'", True)
    if _field_element(f):
        return False
    _nonzero_poly("IsIrreducible", f)
    if isinstance(f, _sp.Polynomial) and f.degree() < 1:
        # (a constant: over the integers a prime p or -p is a prime element of Z[x], so irreducible, as Magma 2.30
        # has it (2.18-5 says false); a unit or a composite is not; over a field every nonzero constant is a unit)
        if f.parent().base_ring() == _sp.ZZ:
            return bool(_sa.is_prime(abs(int(f[0]))))
        return False
    return f.is_irreducible()


def _in_ring(R, c):
    """c, an integer or rational from a structure over the ring R, as an
    element of R: over the rationals a Rational even when integral (its
    parent the Rational Field, Magma's FldRatElt: Coefficient(2*x, 1) is a
    unit), over the integers an integer."""
    if R == _sp.QQ and isinstance(c, (int, _Fraction)) and not isinstance(c, bool):
        return _qelt(c)
    return _m_num(c)


def _poly_coeff(f, c):
    return _in_ring(f.parent().base_ring(), c) if isinstance(f, _sp.Polynomial) else _m_num(c)


def _m_num(c):
    if isinstance(c, _Fraction) and c.denominator == 1:
        return int(c)
    return c


def Roots(f, R=None, *, Max=None):
    if Max is not None and not 0 <= Max < 2 ** 30:
        raise MagmaError("Bad value for parameter 'Max': value not small non-negative", "'Roots'")
    if Max == 0 and R is None and isinstance(f, (_MFFPoly, _sp.Polynomial)) and (f.p._c if isinstance(f, _MFFPoly) else not f.is_zero()):
        return MSeq([], _MPairUniverse((CoefficientRing(f), _ZZ)))  # (none asked for: nothing factored, as Magma's)
    return _roots_upto(_roots(f, R), Max)


def _roots_upto(out, k):
    """The roots, at most k of them when k is given (Magma's parameter):
    none for k <= 0 and all when k is at least their number, as Magma's;
    a k between (which of them Magma picks) is refused."""
    if k is None or not out:
        return out
    if k == 0:
        return MSeq([], getattr(out, "universe", None))
    if k >= len(out):
        return out
    raise MagmaError("Roots with fewer roots asked for than there are is not supported yet", "'Roots'")


def _roots(f, R=None):
    if isinstance(f, _MFFPoly):
        return _ffp_roots(f, R)
    if not isinstance(f, _sp.Polynomial):
        raise MagmaError("Roots: bad argument")
    _nonzero_poly("Roots", f)
    # (in the coefficient ring, or in R: the integers or the rationals;
    # roots in another ring are refused, never the rational ones given)
    base = _ZZ if f._ring._base is _sp.ZZ else _QQ
    R = base if R is None else R
    if R is not _ZZ and R is not _QQ:
        raise MagmaError("Roots in a ring other than the integers or the rationals is not supported yet", "'Roots'")
    if R is _ZZ and base is _QQ and any(_Fraction(c).denominator != 1 for c in f.list()):
        raise _arg_error("Roots", "Argument 1 cannot be coerced to be over argument 2")
    if base is _ZZ and R is _QQ:
        f = _sp.PolynomialRing_(_sp.QQ, "$.1")(f.list())
    rs = [(r, m) for r, m in f.roots() if R is _QQ or _Fraction(r).denominator == 1]
    # (each root in R: over the rationals a FldRatElt, integral too)
    pairs = sorted((MTuple([_qelt(r) if R is _QQ else _m_num(r), m]) for r, m in rs), key=lambda t: t[0])
    return MSeq(pairs, _MPairUniverse((R, _ZZ)))


def _factorization(n):
    if isinstance(n, _MMPoly):
        return n.factorization()
    if isinstance(n, _MFFPoly):
        return _ffp_factorization(n)
    if isinstance(n, _sp.Polynomial):
        _nonzero_poly("Factorization", n)
        F = n.factor()
        R = n._ring
        consts, out = [], []
        for g, e in F:
            if not isinstance(g, _sp.Polynomial):
                if g != -1 and R._base is not _sp.QQ:
                    consts.append((abs(g), e))  # over Z: the content's primes
                continue
            if g.degree() == 0:
                if R._base is _sp.ZZ:
                    consts.append((int(g[0]), e))
                continue
            if R._base is _sp.ZZ and g.leading_coefficient() < 0:
                g = -g  # (a positive leading coefficient, as Magma's factors over Z)
            out.append(MTuple([g, e]))
        if R._base is _sp.QQ:
            # monic factors over Q, the leading coefficient apart
            out = [MTuple([g.monic(), e]) for g, e in out]
        # by degree, then the coefficients from the top (Magma's order)
        out.sort(key=lambda t: (t[0].degree(), list(reversed(t[0].list()))))
        consts = [MTuple([R(p), e]) for p, e in sorted(consts)]
        lc = n.leading_coefficient()
        if R._base is _sp.ZZ:
            # (over Z the content's primes are among the factors: the unit is
            # the sign, as Magma's: Factorization(2*x+1) is [<2*x+1, 1>], 1)
            u = 1 if lc > 0 else -1
        elif R._base is _sp.QQ:
            u = _qelt(lc)  # (the leading coefficient, a FldRatElt, as Magma's)
        else:
            u = _m_num(lc)
        return _multi([MSeq(consts + out, _MPairUniverse((R, _ZZ))), u], show=1)
    if isinstance(n, bool) or not isinstance(n, (int, _Fraction)) or not _Fraction(n).denominator == 1:
        raise _bad_types("Factorization", [n])
    if n == 0:
        raise _arg_error("Factorization", "Argument 1 is not non-zero")
    F = _sa.factor(abs(n))
    return _multi([_MIntFact((MTuple([p, e]) for p, e in F), _MPairUniverse((_ZZ, _ZZ))), 1 if n > 0 else -1], show=1)


def _poly_over(name, f, R):
    """The polynomial f over the integers, the rationals or a finite field with its coefficients in R, the integers, the
    rationals or a finite field: Factorization(f, R)."""
    if CoefficientRing(f) is R:
        return f
    if (R is _ZZ or R is _QQ) and not isinstance(f, _MFFPoly):
        cs = Eltseq(f)
        if R is _ZZ and any(_Fraction(c).denominator != 1 for c in cs):
            raise MagmaError("Polynomial is not coercible", "'ChangeRing'")
        return PolynomialRing(R)([_Fraction(c) if R is _QQ else int(c) for c in cs])
    if not isinstance(R, _MFinField):
        raise MagmaError("%s of a polynomial over this ring is not supported yet" % name, "'%s'" % name)
    P = _ffpoly_ring(R)
    cs = [_ff_into(R, c) for c in (f.p._c if isinstance(f, _MFFPoly) else Eltseq(f))]
    if any(c is None for c in cs):
        raise MagmaError("Polynomial is not coercible", "'ChangeRing'")
    return _MFFPoly(P, P.P(cs))


def _factorization_al(name, args, Al, Proof):
    # Magma's parameters, as Magma 2.18 has them: Al (the algorithm, the
    # factorization the same whichever) only for a polynomial over a finite
    # field, Proof only for an integer (the factorization here is always
    # proved); each error in the name it was called by.
    if len(args) == 2 and isinstance(args[0], (_MFFPoly, _sp.Polynomial)):
        if Al is not None or Proof is not None:
            raise MagmaError("No parameters are possible", "'%s'" % name)
        r = _factorization_al(name, (_poly_over(name, *args),), Al, Proof)
        return _multi(list(r), show=2)  # (the unit too is printed then)
    if len(args) != 1:
        raise _bad_types(name, args)
    n = args[0]
    poly = isinstance(n, (_MFFPoly, _MMPoly, _sp.Polynomial))
    if Al is not None:
        if not poly:
            raise _param_undefined(name, "Al", (n,))
        if not isinstance(n, _MFFPoly):
            raise MagmaError("Invalid parameter lhs 'Al'", "'%s'" % name)
        if Al not in ("Default", "BerlekampSmall", "BerlekampLarge", "GKS"):
            raise MagmaError("Bad value for parameter 'Al' (%s)\nArgument types given: %s" % (Al, _ext_type(n)), "'%s'" % name)
    if Proof is not None and poly:
        raise _param_undefined(name, "Proof", (n,))
    return _factorization(n)


def Factorization(*args, Al=None, Proof=None):
    if len(args) == 1:
        _not_made("Factorization", args[0], yet=_sfrac.PrincipalIdeal)
    return _factorization_al("Factorization", args, Al, Proof)


def Factorisation(*args, Al=None, Proof=None):
    if len(args) == 1:
        _not_made("Factorisation", args[0], yet=_sfrac.PrincipalIdeal)
    return _factorization_al("Factorisation", args, Al, Proof)


# ------------------------------------------------------------------ polynomials over finite fields

# The work of a computation over a finite field, in products of coefficients
# (one over an extension field counting as _FFPOLY_EXT of them), admitted
# before it starts: factorization below, matrices.
_FFPOLY_WORK = 10 ** 6
_FFPOLY_EXT = 8
# Factorization, Roots and IsIrreducible: through the engine's
# factorization (a prime field of p < 2^32) a degree of at most this; else
# (Python's Cantor-Zassenhaus and Rabin's test, powering x^q modulo f)
# degree^3 times the bits of q at most _FFPOLY_WORK.
_FFPOLY_FACTOR_DEG = 1000


def _gf_name(F):
    """A finite field as Magma names it inside a structure's name."""
    return "GF(%d)" % F.p if F.n == 1 else "GF(%d^%d)" % (F.p, F.n)


class _MFFPolyRing(_MPolyVariable):
    """PolynomialRing(GF(q)) in Magma mode: Magma's names, printing and
    coercions over the polynomials of lib/_sage_ff.py, which do the
    arithmetic.  From Magma's documentation (Univariate Polynomial Rings)
    and checked against Magma 2.18."""

    def __init__(self, F):
        self.F = F
        self.P = _sff.PolynomialRing_ff(F.K, "x")
        self.name = None

    def __repr__(self):
        if self.name is None:
            return "Univariate Polynomial Ring over %s" % _gf_name(self.F)
        return "Univariate Polynomial Ring in %s over %s" % (self.name, _gf_name(self.F))

    def _magma_gen(self, i):
        if i != 1:
            raise MagmaError("Value for name index (%d) should be in the range [1..1]" % i, "'.'", True)
        return _MFFPoly(self, self.P.gen())

    def _magma_card(self):
        raise MagmaError("Cardinality is infinite or not feasibly computable", "'#'", True)

    def _magma_eq(self, o, op):
        if isinstance(o, _MFFPolyRing):
            # (one ring for each field; those of two fields are not
            # compatible, as Magma says, GF(5)'s and GF(25)'s too)
            if o is self:
                return True
            raise MagmaError("Arguments are not compatible\nArgument types given: RngUPol[FldFin], RngUPol[FldFin]", "'%s'" % op, True)
        raise MagmaError("comparison of a polynomial ring over a finite field with this is not supported yet", "'%s'" % op, True)

    def _const(self, x):
        """x as an element of the coefficient field, or None: an integer,
        an element of the field or of its prime field, a rational whose
        denominator is prime to p."""
        F = self.F
        if isinstance(x, bool):
            return None
        if isinstance(x, int):
            return F.K(x)
        if isinstance(x, _Fraction):
            return None if x.denominator % F.p == 0 else F._magma_coerce(x)
        if _is_ff(x):
            Kx = _ffwrap(x.parent())
            if x.parent() is F.K:
                return x
            if Kx.n == 1 and Kx.p == F.p:
                return F.K(int(x))
        return None

    def _lift(self, x):
        """x as a polynomial of lib/_sage_ff.py over the field, or None."""
        if isinstance(x, _MFFPoly):
            return x.p if x.R is self else None
        c = self._const(x)
        return None if c is None else self.P([c])

    def _magma_contains(self, x):
        # (checked against Magma: an integer, the field's and its subfields' elements and the
        # ring's polynomials are in it; a rational, another field's element
        # is "Bad argument types")
        if isinstance(x, _MFFPoly):
            if x.R is self:
                return True
            raise MagmaError("membership of a polynomial of another ring is not supported yet", "'in'")
        if isinstance(x, _MFunRatElt):
            return _ratfun().in_finite_ring(self, x)
        if not isinstance(x, _Fraction) and self._const(x) is not None or _is_ff(x) and _ffp_meets(self, x):
            return True
        if isinstance(x, (bool, str, MReal, _Fraction)) or _is_ff(x):
            raise MagmaError("Bad argument types", "'in'", True)
        raise MagmaError("membership of a %s in a polynomial ring over a finite field is not supported yet" % _type_of(x), "'in'")

    def _magma_coerce(self, x, paid=None):
        if isinstance(x, (MSeq, MRange)):
            # R ! [c0, c1, ...]: each coefficient coerced into the field
            if paid is None:
                paid = _admit_poly_ranges(x, self.F)
            cs = []
            for k, c in enumerate(x):
                try:
                    cs.append(self.F._magma_coerce(c, paid))
                except MagmaError as e:
                    if _refuses(e):
                        raise
                    raise MagmaError("Cannot coerce sequence element %d into the coefficient ring" % (k + 1), "'!'", True)
            return _MFFPoly(self, self.P(cs))
        if isinstance(x, _MFFPoly) and x.R is not self and not _ffp_meets(self, x):
            raise MagmaError("coercion of a polynomial of another ring is not supported yet", "'!'")
        if isinstance(x, _MFunRatElt):
            return _ratfun().into_polynomials(self, x, None)
        if _is_ff(x):
            # (as the field takes it: from a subfield, or by value from a larger one)
            c = _ff_into(self.F, x, paid)
            p = None if c is None else self.P([c])
        else:
            p = _ffp_bring(self, x, "'!'") if isinstance(x, _MFFPoly) or _zq_poly(x) and _ffp_meets(self, x) else self._lift(x)
        if p is None:
            # (a polynomial over the integers or the rationals and an element of another field, by their values)
            y = _ratfun().into_finite_ring(self, x) if _zq_poly(x) or _is_ff(x) or isinstance(x, _MResElt) else None
            if y is None:
                raise MagmaError("Illegal coercion", "'!'", False)
            return y
        return _MFFPoly(self, p)


def _ffpoly_ring(F):
    """PolynomialRing(F): one ring for each finite field, as Magma's (two
    calls give the identical ring, and naming its variable again renames
    it everywhere; CharacteristicPolynomial's is it too)."""
    R = getattr(F, "_polyring", None)
    if R is None:
        R = F._polyring = _MFFPolyRing(F)
    return R


def _ffp_arith(R, count, what):
    """Python's arithmetic of R's polynomials (lib/_magma_ffmore.py), once
    the memory for count coefficients is admitted: only an interrupt or
    memory ends it, whatever its work.  (Measured on Node, the operands
    apart: a coefficient of a dividend and divisor, the costliest, takes
    450 bytes over GF(p^2) and 1400 over GF(p^7) with the lists and packed
    integers it goes through, one of a product 150 to 950.)"""
    _poly_admit(count * (300 + 200 * R.F.n), "%s of polynomials over %s with %d coefficients" % (what, _gf_name(R.F), count))
    import _magma_ffmore
    return _magma_ffmore.arith(R)


def _ffp_engine(f, cap, *lens):
    """Whether f's ring takes the engine's nmod_poly for polynomials of
    these lengths (lib/_sage_ff.py's routes: a prime field below 2^63, each
    length at most cap); else the arithmetic is _ffp_arith's."""
    B = f._ring._base
    return isinstance(B, _sff.IntegerModRing_) and bool(_sff._engine_prime(B)) and max(lens) <= cap


def _ff_poly_terms(c, v):
    terms = []
    for i in range(len(c) - 1, -1, -1):
        if not c[i]:
            continue
        s = _ff_str(c[i])
        mon = v if i == 1 else "%s^%d" % (v, i)
        if i == 0:
            terms.append(s)
        elif s == "1":
            terms.append(mon)
        else:
            # (a coefficient that is a sum, in a large extension field:
            # in parentheses, as Magma prints it)
            terms.append(("(%s)" % s if " + " in s else s) + "*" + mon)
    return " + ".join(terms)


class _MFFPoly:
    """An element of PolynomialRing(GF(q)): Magma's printing and rules over
    a polynomial of lib/_sage_ff.py (_ffpoly_check decides what meets it)."""

    __slots__ = ("R", "p")

    def __init__(self, R, p):
        self.R, self.p = R, p

    def _magma_parent(self):
        return self.R

    def _magma_degree(self):
        return self.p.degree()

    def _magma_card(self):
        raise _bad_types("#", [self])

    def __repr__(self):
        c = self.p._c
        if not c:
            return "0"
        return _ff_poly_terms(c, self.R._var())

    def __neg__(self):
        return _MFFPoly(self.R, -self.p)

    def __eq__(self, o):
        q = self.R._lift(o)
        return q is not None and q._c == self.p._c

    def __ne__(self, o):
        return not self == o

    __hash__ = None

    def __call__(self, x):
        # (f(x) is Magma's map application: a polynomial isn't a map, for
        # any x; Evaluate(f, x) evaluates)
        raise MagmaError("Bad argument types\nArgument types given: %s, %s" % (_ext_type(x), _ext_type(self)), "'@'", True)

    def quo_rem(self, b):
        return _ffpoly_op("div", self, b, None), _ffpoly_op("mod", self, b, None)


def _ffp_items(items):
    """The elements of a sequence holding polynomials over a finite field:
    all in their ring (integers and the field's elements coerced into it,
    as Magma's universe takes them); another ring's are refused."""
    if any(isinstance(x, _MFunRatElt) for x in items):
        return _ratfun().together(items)
    R = next(x.R for x in items if isinstance(x, _MFFPoly))
    out = []
    for x in items:
        if x is _UNDEF or (isinstance(x, _MFFPoly) and x.R is R):
            out.append(x)
            continue
        if isinstance(x, _MFFPoly) and x.R.F.p != R.F.p:
            raise MagmaError("No valid universe containing all elements", "[ ... ]")
        if isinstance(x, _Fraction):
            # (Magma's universe of polynomials takes no rationals)
            raise MagmaError("No valid universe containing all elements", "[ ... ]")
        p = None if isinstance(x, _MFFPoly) else R._lift(x)
        if p is None:
            raise MagmaError("a sequence of polynomials over a finite field and a %s is not supported yet" % _type_of(x), "[ ... ]")
        out.append(_MFFPoly(R, p))
    return out


def _ffp_ring(a, b):
    return a.R if isinstance(a, _MFFPoly) else b.R


# What meets a polynomial over a finite field, and the arithmetic: rewritten
# from public sources, Magma 2.18's printed answers (which values meet, the
# errors) and D. E. Knuth, The Art of Computer Programming 2, 4.6.1 (division)
# and 4.6.3 (powers).

def _ffp_inside(K, F):
    """Whether the finite field K lies in F (F itself, or a subfield; beside
    a field with a presentation of its own only along its tower)."""
    return K is F or (K.p == F.p and F.n % K.n == 0 and not _ff_unrelated(K, F))


def _ffp_meets(R, x):
    """Whether x goes into R by itself, as an operand: an integer, a rational
    with a denominator prime to p, an element of R's field or of a subfield,
    a polynomial whose coefficients are such."""
    if isinstance(x, _MFFPoly):
        return _ffp_inside(x.R.F, R.F)
    if _is_ff(x):
        return _ffp_inside(_ffwrap(x.parent()), R.F)
    if _zq_poly(x):
        return x.parent().base_ring() == _sp.ZZ or all(c.denominator % R.F.p for c in x._c)
    return _num(x) and (_int(x) or x.denominator % R.F.p != 0)


def _ffp_common(a, b):
    """The ring in which a op b is formed, a or b a polynomial over a finite
    field: of two such rings the one whose field contains the other's.  None
    where one of them doesn't go into the other's ring."""
    for x, y in ((a, b), (b, a)):
        if isinstance(x, _MFFPoly) and _ffp_meets(x.R, y):
            return x.R
    return None


def _ffp_bring(R, x, where):
    """x, which meets R (_ffp_meets), as a polynomial of lib/_sage_ff.py."""
    p = R._lift(x)
    if p is None:
        cs = x.p._c if isinstance(x, _MFFPoly) else x._c if isinstance(x, _sp.Polynomial) else [x]
        paid = []  # (one budget for all the coefficients' embeddings)
        p = R.P([_ff_into(R.F, c if _is_ff(c) else _Fraction(int(c.numerator), int(c.denominator)), paid, where) for c in cs])
    return p


def _ffp_divisor(R, x, where):
    """The number x as f / x takes it, an element of R's field, or None:
    here (and in no other operation) Magma coerces by value, an element of a
    larger field that lies in R's, a residue modulo a multiple of p, a
    rational element of a number field."""
    if isinstance(x, _MResElt):
        return R.F.K(int(x.v)) if x.R.m % R.F.p == 0 else None
    x = _rational(x)
    return _ff_into(R.F, x, None, where) if _is_ff(x) or _num(x) else None


def _ffpoly_check(op, a, b, pos):
    """Magma's rules for a op b, a or b a polynomial over a finite field: None
    where they meet (_ffpoly_op forms it), else Magma's error, or "not
    supported yet" for what Magma computes and Sagebrush doesn't."""
    assign = op.endswith(":=")
    o = op[:-2] if assign else op
    where = "'%s'" % op
    f, x = (a, b) if isinstance(a, _MFFPoly) else (b, a)

    def error(words):
        # (the operators that change their first argument mark it "~")
        if assign and o != "^":
            return MagmaError("%s\nArgument types given: %s ~, %s" % (words, _ext_type(a), _ext_type(b)), where, True, pos)
        return _incompatible("C" if words == "Arguments are not compatible" else "B", op, a, b, pos)
    if _ffp_common(a, b) is not None:
        if o != "^":
            return None
        if f is not a or not _int(b):
            # (both have gone into the ring when Magma finds no such power)
            raise _bad_types(op, (f, f), pos)
        if assign:
            if b < 0 and a.p.degree() != 0:
                raise MagmaError("Argument 1 is not invertible", where, True, pos)
        elif abs(b) >= 1 << 30:
            raise MagmaError("Argument 1 (%d) is too large" % b, where, True, pos)
        elif b < 0:
            raise MagmaError("Argument 2 (%d) should be >= 0" % b, where, True, pos)
        return None
    if isinstance(x, _MFFPoly) or _zq_poly(x):
        if o == "^":
            raise error("Bad argument types")
        if isinstance(x, _MFFPoly) and x.R.F.p == f.R.F.p and not _ff_unrelated(x.R.F, f.R.F):
            # (Magma goes to the smallest field containing both)
            raise MagmaError("arithmetic of polynomials over %s and %s is not supported yet" % (_gf_name(a.R.F), _gf_name(b.R.F)), where, True, pos)
        raise error("Arguments are not compatible")
    if _is_ff(x) or _num(x) or isinstance(x, (MReal, _MResElt, _NFElt)):
        if op == "/" and f is a:
            if _ffp_divisor(f.R, x, where) is not None:
                return None
            raise error("Arguments are not compatible")
        raise error("Bad argument types")
    if isinstance(x, _MPerm) or _is_perm_group(x):
        if o == "^" and f is a:
            raise MagmaError("Cannot apply permutation to this object", "'^'", True, pos)
        raise _bad_types(op, (a, b), pos)
    if isinstance(x, (_MVector, _smat.Matrix) + _FFLIN):
        raise MagmaError("arithmetic of a polynomial over a finite field and a %s is not supported yet" %
                         ("vector" if isinstance(x, (_MVector, _MFFVec)) else "matrix"), where, True, pos)
    if isinstance(x, _MFunRatElt) and x.F._ground is f.R.F and o == "^":
        raise _bad_types(op, (x, x), pos)  # (both have gone into the field of fractions)
    if (isinstance(x, _NOARITH + (MMap, MRec, MRecFormat, _MFFMatSpace, _MVectorSpace, _MSubspace, _ECurveQ)) or _is_struct(x) or
            _is_ring(x) or _program_type(x) is not None) and not isinstance(x, (_smat.MatrixSpace_, _MOrder) if o == "*" else _smat.MatrixSpace_):
        raise _bad_types(op, (a, b), pos)
    raise MagmaError("arithmetic of a polynomial over a finite field and a %s is not supported yet" %
                     ("matrix space" if isinstance(x, _smat.MatrixSpace_) else "vector space" if isinstance(x, _MFFVecSpace) else
                      "point of a curve" if isinstance(x, _ECPointQ) else _type_of(x)), where, True, pos)


def _ffpoly_op(o, a, b, pos):
    """a o b, once _ffpoly_check has let them meet (o is one of + - * / /:=
    div mod ^)."""
    where = "'%s'" % o
    if o == "^":
        return _ffp_power(a, b, pos)
    by_number = o == "/" and not isinstance(b, (_MFFPoly, _sp.Polynomial))
    R = a.R if by_number else _ffp_common(a, b)
    if R is None:
        raise _bad_types(o, (a, b), pos)
    f = _ffp_bring(R, a, where)
    if by_number:
        c = _ffp_divisor(R, b, where)
        if c is None:
            raise _incompatible("C", o, a, b, pos)
        if not c:
            raise MagmaError("Argument 2 is not a unit", where, True, pos)
        return _MFFPoly(R, _ffp_times(R, f, R.P([1 / c])))
    g = _ffp_bring(R, b, where)
    if o == "+":
        return _MFFPoly(R, f + g)
    if o == "-":
        return _MFFPoly(R, f - g)
    if o == "*":
        return _MFFPoly(R, _ffp_times(R, f, g))
    if o == "/:=":
        # (the quotient stays in the ring: g is to be a unit there)
        if g.degree() != 0:
            raise MagmaError("Argument 1 is not invertible", where, True, pos)
        return _MFFPoly(R, _ffp_times(R, f, R.P([1 / g._c[0]])))
    if g.degree() < 0:
        raise MagmaError("Division by zero", where, True, pos)
    if o == "/":
        q = _fun_quotient(_MFFPoly(R, f), _MFFPoly(R, g), pos, o)
        if q is None:
            raise MagmaError("a quotient of polynomials over %s is not supported yet" % _gf_name(R.F), where, True, pos)
        return q
    return _MFFPoly(R, _ffp_divided(R, f, g)[o == "mod"])


def _ffp_divided(R, f, g, admitted=False):
    """(q, r) with f = q*g + r and deg r < deg g.  (admitted: the memory is, once for an operation of many steps,
    since reading the free heap collects it.)"""
    m, n = _sff._flen(f), _sff._flen(g)
    if m < n or _ffp_engine(f, _sff._ENGINE_POLY_DIV_MAX, m, n):
        return f.quo_rem(g)
    A = _ffp_arith(R, 0 if admitted else m + n, "a division")
    q, r = A.divided(A.take(f), A.take(g))
    return A.give(q), A.give(r)


def _ffp_times(R, f, g, admitted=False):
    m, n = _sff._flen(f), _sff._flen(g)
    if not m or not n or _ffp_engine(f, _sff._ENGINE_POLY_MUL_MAX, m, n):
        return f * g
    A = _ffp_arith(R, 0 if admitted else m + n, "a product")
    return A.give(A.times(A.take(f), A.take(g)))


def _ffp_power(f, e, pos):
    """f^e, e an integer; a negative e only for a unit (f ^:= e)."""
    R, p = f.R, f.p
    n = _sff._flen(p)
    if e < 0 and n != 1:
        raise MagmaError("Argument 1 is not invertible", "'^'", True, pos)
    if e == 0 or n == 0:
        return _MFFPoly(R, R.P([R.F.K(1)] if e == 0 else []))
    d = (n - 1) * e
    if d > _COLLECT_MAX:
        raise _collect_refusal("A polynomial of degree more than %d", pos)
    if not any(p._c[:-1]):
        # (c^(q-1) = 1 for the leading coefficient c)
        return _MFFPoly(R, R.P([R.F.K(0)] * d + [p._c[-1] ** (e % (R.F.q - 1))]))
    # (the longest factor is the last square, f^(2^k) with 2^k the highest binary digit of e: Knuth 4.6.3)
    if _ffp_engine(p, _sff._ENGINE_POLY_MUL_MAX, ((n - 1) << (int(e).bit_length() - 1)) + 1):
        return _MFFPoly(R, p ** e)
    A = _ffp_arith(R, 2 * d, "a power")
    return _MFFPoly(R, A.give(A.power(A.take(p), int(e))))


def _ffpoly_eq(a, b, op, pos):
    """a eq b, one of them a polynomial over a finite field or its ring."""
    if isinstance(a, _MFFPolyRing) or isinstance(b, _MFFPolyRing):
        x, y = (a, b) if isinstance(a, _MFFPolyRing) else (b, a)
        return x._magma_eq(y, op)
    x, y = (a, b) if isinstance(a, _MFFPoly) else (b, a)
    R = _ffp_common(a, b)
    if R is not None:
        # (as Magma's: both go into the ring in which it adds them)
        return _ffp_bring(R, a, "'%s'" % op)._c == _ffp_bring(R, b, "'%s'" % op)._c
    if _zq_poly(y):
        raise _incompatible("C", op, a, b, pos)
    if isinstance(y, _MFFPoly):
        if y.R.F.p != x.R.F.p:
            raise _incompatible("C", op, a, b, pos)
        raise _FFRefusal("comparison of polynomials over two finite fields of one characteristic is not supported yet", "'%s'" % op, True, pos)
    if isinstance(y, (bool, str, MReal)) or isinstance(y, _Fraction) or _is_ff(y):
        raise _bad_types(op, (a, b), pos)
    raise MagmaError("comparison of a polynomial over a finite field with a %s is not supported yet" % _type_of(y), "'%s'" % op, True, pos)


def _ffp_eval(f, x, where):
    """Evaluate(f, x): x an integer, an element of f's field (or its prime
    field), a square matrix, or a polynomial of f's ring (composition)."""
    R = f.R
    if isinstance(x, _MFFMat):
        if x.mod:
            raise MagmaError("Bad argument types\nArgument types given: %s, %s" % (_ext_type(f), _ext_type(x)), where, True)
        if not x.is_square() or x.F is not R.F:
            raise MagmaError("evaluation requires a square matrix over the polynomial's coefficient field here", where, True)
        # Horner's rule in the matrix algebra: a constant is a scalar
        # matrix, including for the zero polynomial. Admit all products
        # before the first one, starting with a scalar multiplication.
        n, d = x.nrows(), f.p.degree()
        _matrix_admit(n * n + max(d - 1, 0) * n ** 3, x.F, "evaluation", where)
        cs = f.p._c
        if d < 1:
            return _ffm_like(x, cs[0] if cs else 0)
        y = x.M * cs[-1] + cs[-2]
        for c in reversed(cs[:-2]):
            y = y * x.M + c
        return _MFFMat(x.F, y)
    if isinstance(x, _MFFPoly):
        if x.R is not R:
            raise MagmaError("composition of polynomials of two polynomial rings is not supported yet", where, True)
        d = max(f.p.degree(), 0) * max(x.p.degree(), 0)
        if d > _COLLECT_MAX:
            raise _collect_refusal("A polynomial of degree more than %d")
        # (two neighbouring parts at a time, u + v*x^(2^k): as many coefficients made at each k)
        _ffp_arith(R, 2 * d, "a composition")
        parts, g = [R.P([c]) for c in f.p._c], x.p
        while len(parts) > 1:
            pairs = zip(parts[::2], parts[1::2] + [R.P([])])
            parts = [u + _ffp_times(R, v, g, True) if v else u for u, v in pairs]
            if len(parts) > 1:
                g = _ffp_times(R, g, g, True)
        return _MFFPoly(R, parts[0] if parts else f.p)
    c = None if isinstance(x, _Fraction) else R._const(x)
    if c is None:
        if _is_ff(x) and _ffwrap(x.parent()).p == R.F.p:
            # (another field of f's characteristic: f evaluated in the smallest field containing both, as Magma 2.18
            # does, a polynomial over GF(4) at an element of GF(16) in GF(16), at one of GF(8) in GF(64); the
            # coefficients and x put there under one budget, admitted first)
            # (f's field always among them, as a zero: the zero polynomial too is evaluated in the common field)
            ys = _ff_promote([R.F.K(0), x] + list(f.p._c), "evaluation", where)[0]
            r = ys[0]
            for y in reversed(ys[2:]):
                r = r * ys[1] + y
            return r
        if _is_ff(x) or isinstance(x, _Fraction):
            raise MagmaError("Incompatible rings", where, True)
        if isinstance(x, (bool, str, MReal)):
            raise _bad_types("Evaluate", (f, x))
        raise MagmaError("evaluating a polynomial over a finite field at a %s is not supported yet" % _type_of(x), where, True)
    return f.p(c)


def _ff_key(c):
    """Magma's order of a finite field's elements (as Factorization and
    Roots list them, checked against Magma 2.18): a prime field's as
    integers; an extension field's 0 first, then by the power of the
    generator.  None where not known (fields of more than 2^20 elements)."""
    F = _ffwrap(c.parent())
    if F.n == 1:
        return int(c)
    if not c:
        return -1
    if F.q > _FF_POWERS_MAX:
        return None
    F._require_conway("finite field ordering")
    return int(c.log(F.K.gen()))


def _ffp_sorted(items, key, what):
    keys = [key(t) for t in items]
    if len(items) > 1 and any(k is None for k in keys):
        raise MagmaError("%s over a finite field of more than %d elements is not supported yet" % (what, _FF_POWERS_MAX), "'%s'" % what)
    return [t for _, t in sorted(zip(keys, items), key=lambda kt: kt[0])] if len(items) > 1 else items


def _ffp_factor(f, what):
    """The factorization of the nonzero polynomial f (monic irreducibles,
    with exponents), admitted first."""
    R, n = f.R, f.p.degree()
    engine = R.F.n == 1 and R.F.p < 2 ** 32
    if engine:
        if n > _FFPOLY_FACTOR_DEG:
            raise MagmaError("%s of a polynomial over a finite field of degree more than %d is not supported yet"
                             % (what, _FFPOLY_FACTOR_DEG), "'%s'" % what)
    elif n ** 3 * R.F.q.bit_length() > _FFPOLY_WORK:
        raise MagmaError("%s of a polynomial of degree %d over this finite field is not supported yet" % (what, n), "'%s'" % what)
    return [] if n < 1 else list(f.p.factor())


def _ffp_factorization(f):
    if not f.p._c:
        raise _arg_error("Factorization", "Argument 1 is not non-zero")
    items = [(g, e) for g, e in _ffp_factor(f, "Factorization")]
    # (by degree, then the coefficients from the top, in Magma's order of
    # the field's elements)
    def key(t):
        ks = [_ff_key(c) for c in reversed(t[0]._c)]
        return None if None in ks else (t[0].degree(), ks)
    items = _ffp_sorted(items, key, "Factorization")
    factors = MSeq((MTuple([_MFFPoly(f.R, g), e]) for g, e in items), _MPairUniverse((f.R, _ZZ)))
    return _multi([factors, f.p._c[-1]], show=1)


def _ffp_roots(f, R=None):
    if R is not None and R is not f.R.F:
        if not isinstance(R, _MFinField) or R.p != f.R.F.p or R.n % f.R.F.n:
            raise MagmaError("Roots outside the coefficient field or its extensions is not supported yet", "'Roots'")
        if f.p._c and _ff_unrelated(f.R.F, R):
            raise _arg_error("Roots", "Argument 1 cannot be coerced to be over argument 2")
        # Factor over the requested field: an irreducible factor can split there.
        f = _cr_poly(f, R)
    if not f.p._c:
        raise _arg_error("Roots", "Argument 1 is not non-zero")
    rs = [(-g._c[0] / g._c[1], e) for g, e in _ffp_factor(f, "Roots") if g.degree() == 1]
    rs = _ffp_sorted(rs, lambda t: _ff_key(t[0]), "Roots")
    return MSeq((MTuple([r, e]) for r, e in rs), _MPairUniverse((f.R.F, _ZZ)))


def _ffp_is_irreducible(f):
    if not f.p._c:
        raise _arg_error("IsIrreducible", "Argument 1 is not non-zero")
    if f.p.degree() < 1:
        return False
    F = _ffp_factor(f, "IsIrreducible")
    return len(F) == 1 and F[0][1] == 1


def _ffp_gcd(args, lcm=False, name=None):
    """Gcd (or Lcm) of polynomials of one ring over a finite field (integers
    and the field's elements among them): monic, as Magma's.  name: the
    one it was called by (GCD, LeastCommonMultiple, ...)."""
    R = next(a.R for a in args if isinstance(a, _MFFPoly))
    name = name or ("Lcm" if lcm else "Gcd")
    for a in args:
        if isinstance(a, _MFFPoly) and a.R is not R:
            # (of two fields: in the field that their sum has, as Magma's; polynomials with nothing in common are its error)
            if a.R.F.p != R.F.p:
                raise _Fault("Arguments are not compatible\nArgument types given: RngUPolElt[FldFin], RngUPolElt[FldFin]", "'%s'" % name)
            R = _ffmore().common_ring(R, a.R, name)
    args = [_poly_over(name, a, R.F) if isinstance(a, _MFFPoly) else a for a in args]
    ps = []
    for a in args:
        p = R._lift(a)
        if p is None:
            raise _bad_types(name, args)
        ps.append(p)
    g = ps[0]
    for p in ps[1:]:
        if lcm:
            if not g._c or not p._c:
                g = R.P([])
                continue
            g = _ffp_times(R, _ffp_divided(R, g, _ffp_euclid(R, g, p))[0], p)
        else:
            g = _ffp_euclid(R, g, p)
    return _MFFPoly(R, _ffp_times(R, g, R.P([1 / g._c[-1]])) if g._c else g)


def _ffp_euclid(R, f, g):
    """A greatest common divisor of f and g by Euclid's algorithm, up to a
    constant (0 only of two zeros)."""
    if _ffp_engine(f, _sff._ENGINE_POLY_GCD_MAX, _sff._flen(f), _sff._flen(g)):
        return f.gcd(g)
    _ffp_arith(R, _sff._flen(f) + _sff._flen(g), "a Gcd")
    while g:
        f, g = g, _ffp_divided(R, f, g, True)[1]
    return f


def _ffp_resultant(f, g):
    """Resultant of polynomials over a common finite field (integers
    and the field's elements among them, as constants), an element of the
    field: by the Euclidean algorithm, Res(a, b) = (-1)^(deg a deg b)
    lc(b)^(deg a - deg r) Res(b, r) with r = a mod b."""
    R = next(a.R for a in (f, g) if isinstance(a, _MFFPoly))
    def lift(x):
        p = R._lift(x)
        if p is None and _is_ff(x):
            # (an element of a subfield: embedded, as Magma's; one with no
            # embedding is Magma's error)
            try:
                p = R.P([R.F._magma_coerce(x)])
            except MagmaError as e:
                if not str(e).startswith("No embedding known"):
                    raise  # (a bound's refusal, ff.embed_max or the work: said as it is)
                return None  # (no embedding: Magma's Bad argument types)
        return p
    if isinstance(f, _MFFPoly) and isinstance(g, _MFFPoly) and f.R is not g.R and f.R.F.p == g.R.F.p:
        # Promote both coefficient lists together, under one embedding
        # budget. Include both fields even for a zero polynomial.
        xs = [f.R.F.K(0), g.R.F.K(0)] + list(f.p._c) + list(g.p._c)
        cs, U = _ff_promote(xs, "a resultant", "'Resultant'")
        R = _ffpoly_ring(U)
        split = 2 + len(f.p._c)
        a, b = R.P(cs[2:split]), R.P(cs[split:])
    else:
        a, b = lift(f), lift(g)
    if a is None or b is None:
        raise _bad_types("Resultant", (f, g), _located("Resultant"))
    F = a.base_ring()
    _ffp_arith(R, _sff._flen(a) + _sff._flen(b), "a resultant")
    res = F(1)
    while True:
        if not a._c or not b._c:
            return F(0)
        da, db = a.degree(), b.degree()
        if da == 0:
            return res * a._c[-1] ** db
        if db == 0:
            return res * b._c[-1] ** da
        if da < db:
            a, b = b, a
            if da * db % 2:
                res = -res
            continue
        r = _ffp_divided(R, a, b, True)[1]
        if not r._c:
            return F(0)
        if da * db % 2:
            res = -res
        res = res * b._c[-1] ** (da - r.degree())
        a, b = b, r


def _ffp_derivative(f, k):
    if not k:
        return f
    A = _ffp_arith(f.R, _sff._flen(f.p), "a derivative")
    return _MFFPoly(f.R, A.give(A.derivative(A.take(f.p), k)))


# ------------------------------------------------------------------ integers

# (Proof is forwarded when given: true means proven or an error, as in
# Sage mode; by default a prime above 3.3e24 is a BPSW probable prime,
# not proven as Magma's default would promise: the systematic review's
# ASR-F1)
def _arg_error(name, msg, kind=MagmaError):
    """Magma's refusal of an argument by an intrinsic (its own words; kind=_Fault: in ours)."""
    return kind(msg, "'%s'" % name, True)


def IsPrime(n, *, Proof=None):
    if isinstance(n, _MIntFact):
        return [e for _, e in _pairs("IsPrime", n)] == [1]
    if isinstance(n, _sfrac.PrincipalIdeal):
        if n.ring() is not _sp.ZZ or not n.gen():
            raise MagmaError("IsPrime of this ideal is not supported yet", "'IsPrime'")
        n = n.gen()
    if isinstance(n, _Fraction):
        return False  # (a rational, an integral one too: as Magma, no warning)
    if isinstance(n, _MOrderElt):
        raise MagmaError("Algorithm not possible for this type of element", "'IsPrime'", True)
    if _field_element(n):
        return False
    if isinstance(n, (_sp.Polynomial, _MFFPoly)):
        _nonzero_poly("IsPrime", n)
        if isinstance(n, _MFFPoly) and n == 0:
            raise _arg_error("IsPrime", "Argument 1 is not non-zero")
        return IsIrreducible(n)
    if isinstance(n, _MResElt):
        raise MagmaError("Algorithm not possible for this type of element", "'IsPrime'", True)
    # (Magma's: -7 is prime, as 7 is)
    return _sa.is_prime(abs(n), proof=Proof)


def IsProbablePrime(n, *, Bases=None):
    if isinstance(n, (MSeq, MRange)):
        raise _bad_types("IsProbablePrime", (n,))
    if Bases is not None and Bases <= 0:
        raise MagmaError("Value for 'Bases' must be small and positive", "'IsProbablePrime'")
    # the exact answer: a prime passes for any bases, and Magma's bases are
    # not the first primes (strong pseudoprimes to those, such as 2047
    # with Bases := 1 or 3215031751 with Bases := 4, are composite there)
    return _sa.is_prime(abs(n))


def NextPrime(n, *, Proof=None):
    if not _int(n):
        raise _bad_types("NextPrime", (n,))
    if n < 0:
        raise _arg_error("NextPrime", "Argument 1 (%d) should be >= 0" % n)
    return _sa.next_prime(n, proof=Proof)


def PreviousPrime(n, *, Proof=None):
    if not _int(n):
        raise _bad_types("PreviousPrime", (n,))
    if n < 3:
        raise _arg_error("PreviousPrime", "Argument 1 (%d) should be >= 3" % n)
    return _sa.previous_prime(n, proof=Proof)


# Prime enumeration is the engine's sieve (engine/primes sieve.rs, the
# "primes" op) in windows of _PRIMES_WINDOW integers, with stops below
# _PRIMES_ENGINE_STOP; NthPrime counts with its prime_pi (prime_pi.rs,
# up to 10^16; NthPrime stays far below) and sieves one window.  An enumeration is admitted
# before it starts by its result, at most _PRIME_BYTES bytes a prime (an int
# and its list slot) for a bound on how many there are, within the heap's
# share _PRIME_RESULT_SHARE.  Past the engine's stop, sage_all.prime_range
# and its own admission by the sieve (HARD-3BE-1).
_PRIMES_WINDOW = 1 << 20
_PRIMES_ENGINE_STOP = 1 << 53
_PRIME_BYTES = 48
_PRIME_RESULT_SHARE = 8
# Magma 2.18's own limits: NthPrime(n) for n at most pi(10^10), and
# PrimesInInterval's upper limit below 2^49 ("Integer is too large",
# "Limits are too large")
_NTHPRIME_MAX = 455052511
_PRIMES_INTERVAL_STOP = 1 << 49


def _prime_count_bound(start, stop):
    """At least the number of primes in [start, stop): pi(x) < 1.25506 x /
    log x for x > 1 (Rosser and Schoenfeld), and at most 2 h / log h primes
    in any h > 1 consecutive integers (Montgomery and Vaughan); in integers,
    each logarithm rounded down (a larger bound), so a stop of any size has
    one (10^400 too)."""
    import math
    h = stop - start
    if h <= 16:
        return max(h, 0)
    return min(stop * 125507 // (100000 * int(math.log(stop))), 2 * h // int(math.log(h)))


def _admit_primes(name, start, stop, what=None):
    """An enumeration admitted by its result (at most _PRIME_BYTES a prime, a bound on their number, within the
    heap's share _PRIME_RESULT_SHARE), or by the shared sieve's own admission (sage_all, HARD-3BE-1), as before
    the engine's sieve took it: neither refuses what the other admits."""
    import _capacity
    if _sa._prime_sieve_admits(start, stop):
        return
    need = _PRIME_BYTES * _prime_count_bound(start, stop)
    if stop > _PRIMES_ENGINE_STOP or need > _capacity.heap_figure() // _PRIME_RESULT_SHARE:
        raise MagmaError("%s needs more memory than Sagebrush has: not supported yet" % (what or "%s up to %d" % (name, stop - 1)), "'%s'" % name)


def _primes_in(start, stop):
    """The primes p with start <= p < stop, in increasing order (admitted)."""
    start = max(start, 2)
    if stop > _PRIMES_ENGINE_STOP:
        return _sa.prime_range(start, stop)
    from _sagebrush_lib._engine import call
    out = []
    while start < stop:
        end = min(stop, start + _PRIMES_WINDOW)
        out.extend(call("primes", start=start, stop=end))
        start = end
    return out


def PrimesUpTo(n):
    if not isinstance(n, int) or isinstance(n, bool):
        raise _bad_types("PrimesUpTo", (n,))
    if n < 1:
        raise _arg_error("PrimesUpTo", "Limit must be positive")
    _admit_primes("PrimesUpTo", 2, n + 1)
    return MSeq(_primes_in(2, n + 1))


def PrimesInInterval(a, b):
    if any(not isinstance(v, int) or isinstance(v, bool) for v in (a, b)):
        raise _bad_types("PrimesInInterval", (a, b))
    if a < 1:
        raise _arg_error("PrimesInInterval", "Lower limit must be positive")
    if b < a:
        raise _arg_error("PrimesInInterval", "Upper limit < Lower Limit !")
    if b >= _PRIMES_INTERVAL_STOP:
        raise _arg_error("PrimesInInterval", "Limits are too large")
    _admit_primes("PrimesInInterval", a, b + 1)
    return MSeq(_primes_in(a, b + 1))


def NthPrime(n):
    if not isinstance(n, int) or isinstance(n, bool):
        raise _bad_types("NthPrime", (n,))
    if n < 0:
        raise _arg_error("NthPrime", "Argument 1 (%d) should be >= 0" % n)
    if n == 0:
        return 1  # (Magma's NthPrime(0) is 1)
    if n > _NTHPRIME_MAX:
        raise _arg_error("NthPrime", "Integer is too large")
    from _sagebrush_lib._engine import call
    import math
    # pi(lo) < n <= pi(hi): lo below n (log n + log log n - 1), hi above
    # n (log n + log log n) (Rosser; Dusart), narrowed by bisection on the
    # engine's pi to one window
    lo, hi = 1, _sa._nth_prime_bound(n)
    if n >= 6:
        lo = max(int(n * (math.log(n) + math.log(math.log(n)) - 1)) - 1, 1)
    c = int(call("prime_pi", x=str(lo))) if lo > 1 else 0
    while hi - lo > _PRIMES_WINDOW:
        mid = (lo + hi) // 2
        m = int(call("prime_pi", x=str(mid)))
        if m >= n:
            hi = mid
        else:
            lo, c = mid, m
    return _primes_in(lo + 1, hi + 1)[n - c - 1]


def _int_arg(name, n):
    if not isinstance(n, int) or isinstance(n, bool):
        raise MagmaError("%s of a %s is not supported yet" % (name, _type_of(n)), "'%s'" % name)
    return n


_NO_FACT = "Sequence not a factorization list (must be a sequence of ordered <prime, exponent> tuples)"


def _pairs(name, F):
    """The pairs (p, e) of an integer's factorization F, as they are: one changed by F[1] := <4, 1> is taken as it
    stands, as Magma's (Divisors too); a p below 2 or an e below 0 is refused in the words it has for a sequence."""
    if not all(isinstance(t, MTuple) and len(t) == 2 and _int(t[0]) and _int(t[1]) and t[0] > 1 and t[1] >= 0 for t in F):
        raise _arg_error(name, _NO_FACT)
    return [(int(p), int(e)) for p, e in F]


def _power_sums(pairs, k):
    """The product of the sums 1 + p^k + ... + p^(k e): the sum of the k-th powers of the divisors."""
    out = 1
    for p, e in pairs:
        out *= (p ** (k * (e + 1)) - 1) // (p ** k - 1) if k else e + 1
    return out


def PrimeDivisors(n):
    if isinstance(n, _MIntFact):
        return MSeq(p for p, _ in _pairs("PrimeDivisors", n))
    if _int_arg("PrimeDivisors", n) == 0:
        raise _arg_error("PrimeDivisors", "Argument 1 is not non-zero")
    return MSeq(p for p, _ in _sa.factor(abs(n)))


def _divisors_admit(need):
    """Divisors' storage, need bytes, admitted against the heap free now
    (_capacity's figure less what is in use): a refusal in words rather
    than the engine's abort; nothing that fits is refused."""
    import _capacity
    f = getattr(_sys, "_sagebrush_heap_used", None)
    try:
        used = f() if callable(f) else None
    except Exception:
        used = None
    if used is None:
        return
    free = max(0, _capacity.heap_figure() - int(used))
    if need > free:
        raise _memory_error(_memguard.memory_guard("The divisors of this factorization", need, free, "one operation"))


def Divisors(*args):
    if len(args) != 1:
        raise _bad_types("Divisors", args, _located("Divisors"))  # (Divisors(6, 3): Magma's)
    n = args[0]
    if isinstance(n, _MIntFact):
        # (the divisors of the number factored, from its prime powers; of
        # one changed by F[i] := <4, 1>, from its pairs as they are, as
        # Magma's: [ 1, 3, 4, 12 ] for [<4, 1>, <3, 1>])
        if not all(isinstance(t, MTuple) and len(t) == 2 and _int(t[0]) and _int(t[1]) for t in n):
            raise _bad_types("Divisors", (n,), _located("Divisors"))
        # (their number admitted before any is made, and their size: on
        # average half the bits of the number factored each, three times
        # over for the engine's headroom past the live divisors (a 96 MiB
        # heap aborted on 2^26200's at once); a power of 1, 0 or -1 adds no
        # bits: F[1] := <1, 30000> has 30001 divisors 1)
        count, bits = 1, 0
        for p, e in n:
            count *= max(e + 1, 0)
            if count > _COLLECT_MAX:
                raise _collect_refusal()
            bits += max(e, 0) * max(abs(int(p)) - 1, 0).bit_length()
        _divisors_admit(3 * count * (bits // 16 + 32))
        ds = [1]
        for p, e in n:
            ds = [d * p ** k for d in ds for k in range(e + 1)]
        # (repeated ones kept, as Magma's: [ 1, 2, 2, 4, 4, 8 ] for [<2, 2>, <2, 1>])
        return MSeq(sorted(ds))
    if isinstance(n, (MSeq, MRange, MSet, MTuple)):
        raise _bad_types("Divisors", (n,), _located("Divisors"))
    if _int_arg("Divisors", n) < 1:
        raise MagmaError("Argument 1 (%d) should be >= 1" % n, "'Divisors'", True, _located("Divisors"))
    return MSeq(_sa.divisors(n))


def NumberOfDivisors(n):
    if isinstance(n, _MIntFact):
        return _power_sums(_pairs("NumberOfDivisors", n), 0)
    if n < 1:
        raise _arg_error("NumberOfDivisors", "Argument 1 is not positive")
    return _sa.number_of_divisors(n)


def SumOfDivisors(n):
    if isinstance(n, _MIntFact):
        return _power_sums(_pairs("SumOfDivisors", n), 1)
    if n < 1:
        raise _arg_error("SumOfDivisors", "Argument 1 is not positive")
    return _sa.sigma(n)


def DivisorSigma(k, n):
    if not _int(k):
        raise _bad_types("DivisorSigma", (k, n))
    if k < 0:
        raise _arg_error("DivisorSigma", "Argument 1 (%d) should be >= 0" % k)
    if isinstance(n, _MIntFact):
        return _power_sums(_pairs("DivisorSigma", n), k)
    if n < 1:
        raise _arg_error("DivisorSigma", "Argument 2 (%d) should be >= 1" % n)
    return _sa.sigma(n, k)


def EulerPhi(n):
    if type(n) is MSeq and (isinstance(_first_defined(n), MTuple) or not len(n) and n.universe is None):
        # (a sequence of pairs, when it is a factorization)
        if not _fact_ok(n):
            raise _arg_error("EulerPhi", _NO_FACT)
        n = _MIntFact(n, n.universe)
    if isinstance(n, _MIntFact):
        return _math.prod((p - 1) * p ** max(e - 1, 0) for p, e in _pairs("EulerPhi", n))
    if isinstance(n, (MSeq, MRange)):
        raise _bad_types("EulerPhi", (n,))
    if n < 1:
        raise _arg_error("EulerPhi", "Argument 1 is not positive")
    return _sa.euler_phi(n)


def MoebiusMu(n):
    if isinstance(n, _MIntFact):
        pairs = _pairs("MoebiusMu", n)
        return 0 if any(e > 1 for _, e in pairs) else (-1) ** len(pairs)
    if n < 1:
        raise _arg_error("MoebiusMu", "Argument 1 (%d) should be >= 1" % n)
    return _sa.moebius(n)


def IsPrimePower(n):
    if isinstance(n, _MIntFact):
        return len(_pairs("IsPrimePower", n)) < 2  # (Magma's, of 1's too: IsPrimePower(1) is its error)
    if n < 2:
        raise _arg_error("IsPrimePower", "Argument 1 (%d) should be >= 2" % n)
    F = _sa.factor(n)
    if len(F) == 1:
        return _multi([True, F[0][0], F[0][1]])
    return False


def _null_int_collection(name, given):
    """An empty collection given to Gcd or Lcm, as Magma's (checked against
    Magma 2.18): of the integers (a range, a declared universe, one emptied)
    its Gcd is 0 and Lcm 1; written empty with no universe ([], {}, an
    empty comprehension) "Illegal null set/sequence"; over the rationals or
    a finite field "GCD (LCM) not defined for field"; of polynomials
    refused in words.  An empty one made otherwise (Setseq, Sort, join, ...,
    ...) keeps what its sources knew (_carry); where nothing is known it is
    refused in words, never 0 or 1."""
    s = given[0]
    if isinstance(s, MRange):
        return
    u, inf = getattr(s, "universe", None), getattr(s, "_inf", None)
    mark = getattr(s, "_null", False)
    _field_collection(name, s)
    if u is _ZZ or inf is _ZZ:
        return
    if u is None and mark is True:
        raise _arg_error(name, "Illegal null set/sequence")
    if u is _QQ or inf is _QQ or isinstance(u, _MFinField) or mark == "field":
        raise _arg_error(name, "%s not defined for field" % _gcd_word(name))
    if isinstance(u, (_sp.PolynomialRing_, _MFFPolyRing)):
        raise MagmaError("%s of an empty collection of polynomials is not supported yet" % name, "'%s'" % name)
    if u is None:
        raise MagmaError("%s of an empty collection whose universe Sagebrush doesn't know is not supported yet" % name, "'%s'" % name)
    raise _bad_types(name, given)


def _gcd_word(name):
    """GCD or LCM, as Magma's field error has it whichever name the
    intrinsic was called by (LeastCommonMultiple: "LCM not defined for
    field")."""
    return "LCM" if name in ("Lcm", "LCM", "LeastCommonMultiple") else "GCD"


def _field_collection(name, s):
    """A collection over a field (the rationals or a finite field, declared
    or carried: what is put in later stays the field's) given to Gcd or
    Lcm, empty or not: Magma's "GCD (LCM) not defined for field" (checked
    against Magma 2.18), never a fold of integers put in it."""
    u = getattr(s, "universe", None)
    if u is _QQ or isinstance(u, _MFinField) or getattr(s, "_null", False) == "field" or (
            u is None and not isinstance(s, MRange) and _infer_from(s.items if isinstance(s, MSet) else s) is _QQ):
        raise _arg_error(name, "%s not defined for field" % _gcd_word(name))  # (inferred too: Gcd([1/2, 1/3]))


def _function_only(name, args):
    """An intrinsic that is a function only, called as a procedure with an
    argument by reference (GCD(~x);): Magma's Bad argument types, that
    argument marked "~" (checked against Magma 2.18), never the function's
    value or its other errors."""
    rc = _REFCALL[0]
    if rc is not None and rc[1] and rc[0] is globals().get(name):
        raise _bad_types(name, args)


def _gcd(name, args):
    _function_only(name, args)
    given = args
    if len(args) > 2 or not args:
        raise _bad_types(name, args)  # (two arguments, or one sequence; none is Magma's error, never 0)
    if len(args) == 2:
        _no_rationals(name, *args)
    if len(args) == 1:
        if not isinstance(args[0], (MSeq, MRange, MSet)):
            raise _bad_types(name, given)
        if (args[0].size() if isinstance(args[0], MRange) else len(args[0])) == 0:
            _null_int_collection(name, given)
            return 0
        _field_collection(name, args[0])
        args = tuple(args[0])
    if any(isinstance(a, _MFFPoly) for a in args):
        return _ffp_gcd(args, name=name)
    if any(isinstance(a, _sp.Polynomial) for a in args):
        args = _zq_lift(_zq_items(list(args), "'%s'" % name))  # (Z[x]'s with Q[x]'s: in Q[x])
        g = args[0]
        for a in args[1:]:
            g = g.gcd(a)
        return _zq_normal(g)
    if any(isinstance(a, _MResElt) for a in args):
        return _residues_gcd(name, args)
    if not all(_int(a) for a in args):
        # (integers only, as Magma's: [RngIntElt] is SeqEnum[Cat], never a
        # Python error)
        raise _bad_types(name, given)
    # (a fold over the integers: one of them too, Gcd([-5]) is 5, never a
    # Python error, as Magma's)
    g = 0
    for a in args:
        g = int(_sa.gcd(g, int(a)))      # (the engine's from its crossover)
    return g


def _residues_gcd(name, args, lcm=False):
    """Gcd and Lcm of residues modulo m (integers among them are residues), as Magma 2.18-5 (every pair modulo ten m
    up to 36): each x stands for the divisor GCD(x, m) of m; m itself is 0."""
    first = next(a for a in args if isinstance(a, _MResElt))
    m, out = first.R.m, 1 if lcm else 0
    for a in args:
        d = _math.gcd(first._meet(a, name), m)
        out = _math.lcm(out, d) if lcm else _math.gcd(out, d)
    return _MResElt(out, first.R)


def _zq_lift(items):
    """Gcd's and Lcm's integer or rational operands among polynomials, put
    in the polynomials' own ring (Lcm(x+1, 2) over the integers is 2*x+2 in
    Z[x], as Magma's: never computed through a ring over the rationals)."""
    P = next(x.parent() for x in items if isinstance(x, _sp.Polynomial))
    return [x if isinstance(x, _sp.Polynomial) else P([x]) for x in items]


def _zq_normal(f):
    """A polynomial gcd or lcm over the integers or the rationals as Magma
    returns it, its unique normalized associate: monic over the rationals,
    a positive leading coefficient over the integers (Gcd(-2*x-2, 0) is
    2*x+2), 0 as is (checked against Magma 2.18). Sage-mode gcds keep
    Sage's rule."""
    if not isinstance(f, _sp.Polynomial) or f.is_zero():
        return f
    b = f.parent().base_ring()
    if b == _sp.QQ:
        return f.monic()
    if b == _sp.ZZ and f.leading_coefficient() < 0:
        return -f
    return f


def Gcd(*args):
    return _gcd("Gcd", args)


def GCD(*args):
    if len(args) == 2 and any(isinstance(x, _MFunRatElt) for x in args):
        raise _bad_types("GCD", _fun_shown(*args))
    return _gcd("GCD", args)


def GreatestCommonDivisor(*args):
    return _gcd("GreatestCommonDivisor", args)


def _lcm(name, args):
    _function_only(name, args)
    given = args
    if len(args) > 2 or not args:
        raise _bad_types(name, args)  # (none is Magma's error, never 1)
    if len(args) == 1:
        if not isinstance(args[0], (MSeq, MRange, MSet)):
            raise _bad_types(name, given)
        if (args[0].size() if isinstance(args[0], MRange) else len(args[0])) == 0:
            _null_int_collection(name, given)
            return 1
        _field_collection(name, args[0])
        args = tuple(args[0])
    if any(isinstance(a, _MFFPoly) for a in args):
        return _ffp_gcd(args, lcm=True, name=name)
    if any(isinstance(a, _MResElt) for a in args):
        return _residues_gcd(name, args, lcm=True)
    # (a rational beside a polynomial over the rationals is the ring's
    # constant: LCM(z, 1/2) is z, as Magma's, #2961)
    qx = any(isinstance(a, _sp.Polynomial) and a.parent().base_ring() == _sp.QQ for a in args)
    if not all(_int(a) or isinstance(a, _sp.Polynomial) or (qx and isinstance(a, (_Fraction, _sa.Rational))) for a in args):
        raise _bad_types(name, given)
    if any(isinstance(a, _sp.Polynomial) for a in args):
        args = _zq_lift(_zq_items(list(args), "'%s'" % name))  # (Z[x]'s with Q[x]'s: in Q[x])
        # (a fold, one of them too: Lcm([f]) is f normalized, never the lcm
        # of its coefficients; 0 with a 0 among them, never a division by
        # the zero gcd)
        l = args[0]
        for a in args[1:]:
            l = l * 0 if (l.is_zero() or a.is_zero()) else (l * a).quo_rem(l.gcd(a))[0]
        return _zq_normal(l)
    # (a fold, nonnegative, 0 with a 0 among them, as Magma's: Lcm([-5]) is 5)
    l = 1
    for a in args:
        a = abs(int(a))
        l = 0 if (l == 0 or a == 0) else l * a // _math.gcd(l, a)
    return l


def Lcm(*args):
    return _lcm("Lcm", args)


def LCM(*args):
    return _lcm("LCM", args)


def LeastCommonMultiple(*args):
    return _lcm("LeastCommonMultiple", args)


def _xgcd(name, args):
    """Xgcd(a, b) of two integers or polynomials, as Magma's: a rational
    among them (an integral one too) is Magma's Bad argument types naming
    both FldRatElt, as anything else not an integer or a polynomial
    (checked against Magma 2.18), never a value; of a sequence (Magma's
    other signature) refused in words."""
    _function_only(name, args)
    if len(args) == 1 and isinstance(args[0], (MSeq, MSet, MRange)):
        raise MagmaError("%s of a sequence is not supported yet" % name, "'%s'" % name)
    if len(args) != 2:
        raise _bad_types(name, args)
    a, b = args
    ops = _zq_operands(name, args)
    if ops is not None:
        return _poly_xgcd(name, *ops)
    _no_rationals(name, a, b)
    if not all(_int(x) or isinstance(x, _sp.Polynomial) for x in args):
        raise _bad_types(name, args)
    if any(isinstance(x, _sp.Polynomial) for x in args):
        raise MagmaError("%s of polynomials over this ring is not supported yet" % name, "'%s'" % name)
    g, s, t = _sa.xgcd(a, b)
    return _multi([g, s, t])


def _poly_xgcd(name, a, b):
    """Xgcd of two polynomials over the rationals: g, s, t with g = s*a +
    t*b and g monic (0, 0, 0 for two zeros), by the extended Euclidean
    algorithm, as Magma's (checked against Magma 2.18); over the integers
    Magma's "Coefficient ring of argument 1 is not a field"."""
    if a.parent().base_ring() != _sp.QQ:
        raise _arg_error(name, "Coefficient ring of argument 1 is not a field")
    P = a.parent()
    r0, r1, s0, s1, t0, t1 = a, b, P([1]), P([0]), P([0]), P([1])
    while not r1.is_zero():
        q, r = r0.quo_rem(r1)
        r0, r1 = r1, r
        s0, s1 = s1, s0 - q * s1
        t0, t1 = t1, t0 - q * t1
    if r0.is_zero():
        return _multi([r0, s0 * 0, t0 * 0])
    u = P([_Fraction(1) / _Fraction(r0.leading_coefficient())])
    return _multi([r0 * u, s0 * u, t0 * u])


def Xgcd(*args):
    return _xgcd("Xgcd", args)


def XGCD(*args):
    return _xgcd("XGCD", args)


def ExtendedGreatestCommonDivisor(*args):
    return _xgcd("ExtendedGreatestCommonDivisor", args)


def Quotrem(a, b):
    return _multi([_idiv(a, b), _mod(a, b)])


def Modexp(a, k, m):
    if any(isinstance(x, bool) or not isinstance(x, int) for x in (a, k, m)):
        raise _bad_types("Modexp", (a, k, m))
    if m < 2:
        raise _arg_error("Modexp", "Argument 3 (%d) should be >= 2" % m)
    if k < 0 and _math.gcd(a, m) != 1:
        raise _arg_error("Modexp", "The base %d has no inverse modulo %d" % (a, m), _Fault)
    return pow(a, k, m)


def Modinv(a, m):
    _no_rationals("Modinv", a, m)  # (before m == 1's 0: Modinv(3/2, 1) is refused, CORR-3BE-2)
    if m < 1:
        raise _arg_error("Modinv", "Argument 2 (%d) should be >= 1" % m)
    if m == 1:
        return 0
    if _sa._exact_int(a) and _sa._exact_int(m):
        # (integers: the engine's gcd and inverse from their crossovers; the
        # unit check first, so a huge non-unit is Magma's error, never a
        # message printed in decimal)
        if _sa.gcd(a, m) != 1:
            raise _arg_error("Modinv", "Argument 1 is not a unit mod argument 2")
        return _sa.inverse_mod(a, m)
    if _math.gcd(a, m) != 1:
        raise _arg_error("Modinv", "Argument 1 is not a unit mod argument 2")
    return pow(a, -1, m)


InverseMod = Modinv


def Binomial(n, k):
    return _sa.binomial(n, k)


def Factorial(n):
    if not _int(n):
        raise _bad_types("Factorial", (n,))
    if n >= 1 << 30:
        raise _arg_error("Factorial", "Argument 1 (%d) is too large" % n)
    if n < 0:
        raise _arg_error("Factorial", "Argument 1 (%d) should be >= 0" % n)
    return _sa.factorial(n)


def Fibonacci(n):
    return _sa.fibonacci(n)


def IsSquare(n):
    _not_made("IsSquare", n, yet=_sfrac.QuotientElement)
    # (false and no root: s, r := IsSquare(n) leaves r unassigned, as Magma's)
    if isinstance(n, _MIntFact):
        pairs = _pairs("IsSquare", n)
        return _no_root() if any(e % 2 for _, e in pairs) else _multi([True, _MIntFact([MTuple([p, e // 2]) for p, e in pairs], n.universe)])
    if _is_ff(n):
        return _multi([True, _ff_sqrt(n)]) if n.is_square() else _no_root()
    if isinstance(n, int) and n >= 0:
        r = _math.isqrt(n)
        if r * r == n:
            return _multi([True, r])
        return _no_root()
    if isinstance(n, _Fraction) and n >= 0:
        a, b = _math.isqrt(n.numerator), _math.isqrt(n.denominator)
        if a * a == n.numerator and b * b == n.denominator:
            return _multi([True, _sa._q(_Fraction(a, b))])
        return _no_root()
    if isinstance(n, _NFElt):
        return _nf_is_square(n)
    if isinstance(n, _MResElt):
        r = _res_sqrt(n.v, n.R.m)
        return _no_root() if r is None else _multi([True, _MResElt(r, n.R)])
    if _num(n):
        return _no_root()  # (a negative integer or rational)
    if isinstance(n, MReal):
        return _no_root() if n.m < 0 else _multi([True, _rsqrt(n)])
    if _zq_poly(n) or isinstance(n, (_MFFPoly, _MFunRatElt, _sfrac.FractionFieldElement)):
        import _magma_coeffpoly
        r = _magma_coeffpoly.square_root(n, "IsSquare")
        return _no_root() if r is None else _multi([True, r])
    if isinstance(n, _smat.Matrix) and n.nrows() == n.ncols():
        raise _arg_error("IsSquare", "Cannot take square roots for this ring")
    raise _bad_types("IsSquare", (n,))


# A residue's square root's 2-part is Magma's own past 2^5 (its choice of the four roots is not modelled)
_RES_SQRT_2_BITS = 5


def _res_sqrt(a, m):
    """A square root of a modulo m, the one Magma 2.18-5 gives, or None if a is not a square: a itself a square of
    integers, its integer root; else, for each prime power p^e of m, the residue's integer root if it has one, else
    (a = p^v u, v even) the root of u modulo p by Tonelli-Shanks with the least non-residue, lifted by Hensel to
    p^(e - v/2) and times p^(v/2); the roots put together by the Chinese remainder theorem (checked against Magma
    2.18-5 for every residue modulo 1 .. 130 and others to 65537).  m is factored, so bounded; a 2-part whose root
    must be lifted past 2^5 bits is refused (Magma's choice there is its own)."""
    s = _math.isqrt(a)
    if s * s == a:
        return s
    # (whether a is a square is decided first, at every prime power: a non-square is false, whatever root a
    # square would have had, and never refused for its root)
    if m.bit_length() > _RES_ORDER_BITS:
        # (m not factored in full: the primes of m that can be found are (_res_partial_factor); any prime power
        # found showing a non-square is false, as is a Jacobi symbol -1 at a base left unfactored; m found in full
        # is answered as a smaller one is; anything else is refused)
        parts, rest = _res_partial_factor(m)
        if not all(_res_square_pp(a % p ** e, p, e) for p, e in parts):
            return None
        if rest:
            if any(_math.gcd(a, b) == 1 and int(_sa.jacobi_symbol(a, b)) == -1 for b in rest):
                return None
            raise MagmaError("IsSquare in Integers(m) for m of more than %d bits is not supported yet" % _RES_ORDER_BITS, "'IsSquare'")
    else:
        parts = [(int(p), int(e)) for p, e in _sa.factor(m)]
        if not all(_res_square_pp(a % p ** e, p, e) for p, e in parts):
            return None
    x, M = 0, 1
    for p, e in parts:
        q = p ** e
        r = _res_sqrt_pp(a % q, p, e)
        x += M * ((r - x) * pow(M, -1, q) % q)
        M *= q
    # (past _RES_ORDER_BITS the primes found above 3.3e24 are BPSW probable primes, not proved: the root is checked,
    # and one that doesn't square to a is refused, never given)
    if m.bit_length() > _RES_ORDER_BITS and (x * x - a) % m:
        raise MagmaError("IsSquare in Integers(m) for m of more than %d bits is not supported yet" % _RES_ORDER_BITS, "'IsSquare'")
    return x % m


# (IsSquare in Integers(m) for m past _RES_ORDER_BITS: the primes of m that can be found, by the fixed limits of
# _res_partial_factor)
_RES_TRIAL_BOUND = 1 << 16
_RES_POWER_BITS = 4096
_RES_PRIME_BITS = 2048
_RES_RHO_BITS = 4096
_RES_RHO_STEPS = 1 << 16


def _iroot(n, k):
    """The integer k-th root of n >= 0 (the largest r with r^k <= n)."""
    if n < 2:
        return n
    r = 1 << -(-n.bit_length() // k)
    while True:
        s = ((k - 1) * r + n // r ** (k - 1)) // k
        if s >= r:
            break
        r = s
    while r ** k > n:
        r -= 1
    return r


def _res_partial_factor(m):
    """m's prime powers that can be found, and the bases left unfactored (b for a part b^k of m; a non-square
    modulo b is one modulo m): primes below _RES_TRIAL_BOUND by trial division; then each cofactor as a perfect
    power (while of at most _RES_POWER_BITS bits: about 0.1 s there), a prime (a BPSW probable prime while of at most
    _RES_PRIME_BITS bits: no proof above 3.3e24, milliseconds; a Jacobi symbol -1 is a proof whatever b is),
    factored in full (at most _RES_ORDER_BITS bits), or split by Brent's rho in at most _RES_RHO_STEPS steps
    (while of at most _RES_RHO_BITS bits); what none of these splits is left."""
    found, c = {}, m
    for p in _sa.primes(2, _RES_TRIAL_BOUND):
        p = int(p)
        if c % p == 0:
            e = 0
            while c % p == 0:
                c //= p
                e += 1
            found[p] = e
        if p * p > c:
            break
    rest, work = [], ([(c, 1)] if c > 1 else [])
    while work:
        b, k = work.pop()
        if b < _RES_TRIAL_BOUND ** 2:
            found[b] = found.get(b, 0) + k  # (no prime below the trial bound divides it: a prime)
            continue
        if b.bit_length() <= _RES_POWER_BITS:
            r, j = _perfect_power(b)
            b, k = r, k * j
        if b.bit_length() <= _RES_PRIME_BITS and _sa.is_prime(b):
            found[b] = found.get(b, 0) + k
            continue
        if b.bit_length() <= _RES_ORDER_BITS:
            for p, e in _sa.factor(b):
                found[int(p)] = found.get(int(p), 0) + int(e) * k
            continue
        d = _rho(b) if b.bit_length() <= _RES_RHO_BITS else None
        if d is None:
            rest.append(b)
            continue
        # (d and b / d need not be coprime: each is split in turn, the exponents of a prime summed)
        work += [(d, k), (b // d, k)]
    return sorted(found.items()), rest


def _perfect_power(b):
    """(r, j) with b = r^j and j the largest such exponent."""
    k = 1
    changed = True
    while changed:
        changed = False
        for q in _sa.primes(2, b.bit_length() + 1):
            q = int(q)
            r = _iroot(b, q)
            if r ** q == b:
                b, k, changed = r, k * q, True
                break
    return b, k


def _rho(n):
    """A proper factor of the odd composite n found by Brent's rho (x^2 + c, for c = 1, 2, 3 in turn) in at most
    _RES_RHO_STEPS steps in all, or None."""
    steps = 0
    for c in (1, 2, 3):
        y, r, q, g, x, ys = 2, 1, 1, 1, 2, 2
        while g == 1:
            x = y
            for _ in range(r):
                y = (y * y + c) % n
            k = 0
            while k < r and g == 1:
                ys = y
                for _ in range(min(128, r - k)):
                    y = (y * y + c) % n
                    q = q * abs(x - y) % n
                g = _math.gcd(q, n)
                k += 128
            steps += r
            r *= 2
            if steps > _RES_RHO_STEPS:
                break
        if g == n:
            g = 1
            while g == 1:
                ys = (ys * ys + c) % n
                g = _math.gcd(abs(x - ys), n)
        if 1 < g < n:
            return g
        if steps > _RES_RHO_STEPS:
            return None
    return None


def _res_square_pp(a, p, e):
    """Whether a (0 <= a < p^e) is a square modulo the prime power p^e."""
    if a == 0:
        return True
    v = 0
    while a % p == 0:
        a //= p
        v += 1
    if v % 2:
        return False
    k = e - v
    if p == 2:
        return not ((k >= 3 and a % 8 != 1) or (k == 2 and a % 4 != 1))
    return pow(a, (p - 1) // 2, p) == 1


def _res_sqrt_pp(a, p, e):
    """_res_sqrt's root of a (0 <= a < p^e) modulo the prime power p^e, or None."""
    if a == 0:
        return 0
    s = _math.isqrt(a)
    if s * s == a:
        return s
    v = 0
    while a % p == 0:
        a //= p
        v += 1
    if v % 2:
        return None
    k, top = e - v, e - v // 2
    if p == 2:
        if (k >= 3 and a % 8 != 1) or (k == 2 and a % 4 != 1):
            return None
        if top > _RES_SQRT_2_BITS:
            raise MagmaError("IsSquare's root in Integers(m) for m divisible by 2^%d is not supported yet" % (_RES_SQRT_2_BITS + 1), "'IsSquare'")
        # (a root modulo 2^j made one modulo 2^(j + 1), from 1 modulo 8)
        r, j = 1, 3
        while j < top:
            if (r * r - a) % 2 ** (j + 1):
                r += 2 ** (j - 1)
            j += 1
        return r * 2 ** (v // 2) % 2 ** e
    if pow(a, (p - 1) // 2, p) != 1:
        return None
    # (Tonelli-Shanks modulo p, with the least non-residue)
    t, c = p - 1, 0
    while t % 2 == 0:
        t //= 2
        c += 1
    z = 2
    while pow(z, (p - 1) // 2, p) != p - 1:
        z += 1
    mm, cc, tt, r = c, pow(z, t, p), pow(a, t, p), pow(a, (t + 1) // 2, p)
    while tt != 1:
        i, w = 0, tt
        while w != 1:
            w = w * w % p
            i += 1
        b = pow(cc, 1 << (mm - i - 1), p)
        mm, cc, tt, r = i, b * b % p, tt * b * b % p, r * b % p
    # (Hensel: a root modulo p^j made one modulo p^(j + 1))
    j = 1
    while j < top:
        r = (r + ((a - r * r) // p ** j) * pow(2 * r, -1, p) % p * p ** j) % p ** (j + 1)
        j += 1
    return r * p ** (v // 2) % p ** e


def _no_root():
    return _multi([False, _NOVAL])


def _nf_is_square(y):
    """IsSquare of a number field element: true and a root r (r^2 = y), a
    root of x^2 - y over its field, else false.  Which of r and -r is a
    documented choice: the one whose last nonzero coordinate past the
    constant one is negative (-a for a^2, -a - 1 for (a + 1)^2 in
    Q(sqrt 2)), a rational root positive if an integer, else negative (2
    for 4, -3/2 for 9/4).  Magma's sign agrees about half the time
    (measured on 7560 rows, Nov 28); its own rule depends on the field and
    the element (2 w + 2 or -2 w - 2 for (2 + 2 w)^2, 2/3 or -2/3 for 4/9)."""
    K = y.parent()
    if y == 0:
        return _multi([True, K(0)])
    # (a ring over this field object: PolynomialRing's cache answers an equal
    # field's ring, QuadraticField(2) made twice)
    import _sage_nfpoly
    rs = [r for r, _ in _sage_nfpoly.PolynomialRing_nf_(K, "x")([-y, 0, 1]).roots()]
    if not rs:
        return _no_root()
    r = rs[0]
    c = [_Fraction(v) for v in r.list()]
    tail = [v for v in c[1:] if v != 0]
    if tail:
        chosen = tail[-1] < 0
    else:
        chosen = c[0] > 0 if c[0].denominator == 1 else c[0] < 0
    return _multi([True, r if chosen else -r])


def Isqrt(n):
    """The integer part of the square root of n >= 0 (rewritten from public
    sources: Magma 2.18's printed answers)."""
    if not _int(n):
        raise _bad_types("Isqrt", (n,))
    if n < 0:
        raise _arg_error("Isqrt", "Argument 1 is not non-negative")
    return _math.isqrt(n)


def _ff_sqrt(x):
    """The square root of a square x that Magma returns (measured against
    Magma 2.18):
    - in characteristic 2 the root is unique;
    - in GF(p^n), n > 1, the root with the smaller logarithm to the
      generator (every square tested, in fields up to 3^12 elements);
    - in GF(p), p = 3 mod 4, x^((p+1)/4), the root that is itself a square
      (Lagrange's formula; every square tested for p < 1100);
    - in GF(p), p = 5 mod 8, x^((p+3)/8) where its square is x, else that
      times 2^((p-1)/4) (Legendre's formula; the squares of 1 to 40 for
      p < 110 and of 1 to 12 for a p of 101 bits);
    - in GF(p), p = 1 mod 8, Magma's choice changes from one session to the
      next, so Sagebrush returns the root whose integer representative is
      smaller: a correct root, possibly not Magma's."""
    if not x:
        return x
    F = _ffwrap(x.parent())
    if F.p == 2:
        return x.sqrt()
    if F.n > 1:
        F._require_conway("'Sqrt'")
        r = x.sqrt()
        return min((r, -r), key=lambda y: int(y.log(F.K.gen())))
    if F.p % 4 == 3:
        return x ** ((F.p + 1) // 4)
    if F.p % 8 == 5:
        r = x ** ((F.p + 3) // 8)
        return r if r * r == x else r * F.K(2) ** ((F.p - 1) // 4)
    r = int(x.sqrt())
    return F.K(min(r, F.p - r))


def Sqrt(x):
    _not_made("Sqrt", x, yet=_sfrac.QuotientElement)
    if _is_ff(x):
        if not x.is_square():
            raise MagmaError("Argument must be a square", "'Sqrt'")
        return _ff_sqrt(x)
    if isinstance(x, MReal):
        return _rsqrt(x)
    if _zq_poly(x) or isinstance(x, (_MFFPoly, _MFunRatElt, _sfrac.FractionFieldElement)):
        import _magma_coeffpoly
        r = _magma_coeffpoly.square_root(x, "Sqrt")
        if r is None:
            raise _arg_error("Sqrt", "Argument has no square root")
        return r
    return _rsqrt(MReal.of(x))


# Finite-field intrinsics of plan-finite-fields F2 (PrimeField, Generator,
# DefiningPolynomial, IsSubfield, Embed, Trace, Norm, MinimalPolynomial,
# CharacteristicPolynomial, Root, ext< >): the math, its budgets and its
# refusal points are the shared core's, lib/_sage_ffsub.py (Sage mode's
# trace, norm, minpoly, charpoly, nth_root and extension call the same);
# here only Magma's signatures, words (checked against Magma 2.18) and
# objects.

# The intrinsics whose errors Magma points at the "(" of the failing call;
# the translator emits their calls as _call(line, col, f, args) (src/
# magma.ts CALL_POS, kept equal to this by a test), and _CALLPOS holds the
# calls being made, innermost last: an argument's call has returned before
# its caller's is entered, so a nested or repeated call is told apart.
# (Intrinsics by the module that has them, its help and its parameters, loaded at the first call of one: a
# new one is a word here, the same word in src/magma.ts's PIECES, and everything else in its own module.  A line
# of comment between two pieces, so that two changes of different pieces don't touch.)
_PIECES = {
    # 1. Making matrices and taking them apart
    "_magma_mat_make": "RemoveRowColumn DiagonalJoin Rows Diagonal ElementToSequence ReverseRows RowSequence Row RowSubmatrix ColumnSubmatrix ExtractBlock KroneckerProduct TensorProduct",
    # 2. Questions about a matrix and its entries
    "_magma_mat_query": "IsDiagonal IsUpperTriangular IsLowerTriangular IsScalar IsSingular IsInvertible IsUnipotent HasFiniteOrder IsPositiveDefinite Weight DotProduct Density",
    # 3. Kernels, images and linear systems
    "_magma_mat_solve": "NullspaceMatrix",
    # 4. Integer matrices
    "_magma_mat_integral": "",
    # 5. Canonical forms over a field
    "_magma_mat_forms": "Eigenvalues FactoredCharacteristicPolynomial Eigenspace JordanForm",
    # 6. Sparse matrices and matrix algebras
    "_magma_mat_sparse": "",
    "_magma_mat_more": "RemoveZeroRows NumberOfNonZeroEntries Pfaffian",
    # 7. Sequences and sets
    "_magma_seq_sets": "Rotate Undefine IsComplete IsNull IsDisjoint ExtractRep IndexedSetToSequence Isetseq SetToIndexedSet SequenceToMultiset SetToMultiset MultisetToSet Seqlist ChangeUniverse CanChangeUniverse Partition IsSubsequence Subsequences",
    # 8. Rings, residues and symbols
    "_magma_num_rings": "Modorder Modsqrt IsCoercible RationalReconstruction PrimitiveRoot LegendreSymbol JacobiSymbol KroneckerSymbol CarmichaelLambda Modulus Category IsCommutative IsField IsEuclideanDomain IsDomain IsPID IsUFD IsZeroDivisor IsFinite ModByPowerOf2",
    # 9. Integers
    "_magma_num_integers": "ContinuedFraction Convergents FactorizationToInteger Facint IsPower Iroot IsIntegral IsSquarefree Squarefree PrimeBasis ExactQuotient BestApproximation Conjugate AbsoluteValue ShiftLeft ShiftRight BitwiseAnd BitwiseOr BitwiseXor Ilog2 Ilog IsCoprime",
    # 10. Counting numbers
    "_magma_num_counts": "Partitions NumberOfPartitions Bernoulli BernoulliNumber Multinomial StirlingFirst StirlingSecond EulerianNumber Catalan Bell HarmonicNumber",
    # F. Permutation groups
    "_magma_groups_third": "Centralizer IsSpecial IsExtraSpecial IsSharplyTransitive",
    # Strings, sets and integers
    "_magma_strings_sets": "IntegerToSequence SequenceToInteger Lucas TupleToList Tuplist Isetset",
    "_magma_curves_more": "RootNumber AnalyticRank HasComplexMultiplication IsPartition NumberOfStandardTableaux",
    # A. Real functions and complex components
    "_magma_real_fns": "Sin Cos Tan Sec Cosec Cot Arcsin Arccos Arctan Sinh Cosh Tanh Argsinh Argcosh Argtanh Erf Erfc AGM Re Im GetDefaultRealField",
    "_magma_nf_more": "AbsoluteDegree AbsoluteDiscriminant IsTotallyReal EquationOrder RamificationDegree InertiaDegree IsRamified IsUnramified IsTotallyRamified IsInert IsSplit",
    # 11. Finite fields
    "_magma_ff_names": "AbsoluteTrace AbsoluteNorm Frobenius IsPrimeField One IsIdempotent",
    # E. Linear codes
    "_magma_codes_more": "LinearCode Dual Length MinimumDistance MinimumWeight IsSelfDual IsSelfOrthogonal IsMDS",
    # Precision and series
    "_magma_padic": "AbsolutePrecision RelativePrecision Reversion Composition",
}
_CALL_POS_NAMES = frozenset((" ".join(_PIECES.values()) + " "
    "SetVerbose GetVerbose IsVerbose AssociativeArray Keys IsDefined IsEmpty Universe Remove "
    "BadPrimes CharacterTable DerivedGroup Genus HammingCode InnerProduct MinimalModel WeightDistribution Alt Append Center ChangeRing CharacteristicPolynomial Classes Coefficients Coercion ConjugacyClasses CyclicGroup DefiningPolynomial Derivative DerivedSubgroup DirectProduct Embed Exclude Random "
    "AbelianInvariants BaseChange BaseExtend bInvariants cInvariants Curve EllipticCurve Id Invariants IsIdentity EllipticCurveFromjInvariant EllipticCurveWithjInvariant IsEllipticCurve IsId IsIsogenous IsOrder IsOrdinary IsPoint IsSupersingular Points QuadraticTwist RationalPoints Scheme WeilPairing "
    "GL GeneralLinearGroup SL SpecialLinearGroup AlternatingGroup Centre CommutatorSubgroup Core CosetAction CosetImage CosetKernel Cycle CycleDecomposition CycleStructure "
    "DerivedLength DerivedSeries Fix GeneratorsSequence GSet IsAlternating IsAltsym IsCyclic IsElementaryAbelian IsNormal IsPerfect "
    "IsRegular IsSemiregular IsSimple IsSoluble IsTrivial LowerCentralSeries NilpotencyClass NormalClosure NumberOfGenerators RightTransversal "
    "ChiefSeries CompositionSeries FittingSubgroup FrattiniSubgroup MinimalNormalSubgroups pCore Radical Socle SolubleRadical SolvableRadical Sylow UpperCentralSeries "
    "SolubleResidual Transitivity Transversal WreathProduct Exponent FactoredOrder IsNilpotent Rep Representative Support "
    "aInvariants jInvariant "
    "FiniteField GF GaloisField Generator Identity Include Insert Integral IsAbelian IsSolvable IsSubfield IsTransitive IsZero MinimalPolynomial Ngens Norm "
    "NthPrime PrimesInInterval PrimesUpTo Remove "
    "Coefficient Exp Pi Precision "
    "Abs DivisorSigma Floor Gamma0 IsPrime Seqint "
    "Index Normalise Normalize Normalizer NormalSubgroups Numerator Orbit Orbits PrimeField Rank Root Roots RootsInSplittingField Solution SquarefreeFactorization "
    "Stabiliser Stabilizer Submatrix Subsets Subgroups SylowSubgroup Sym SymmetricGroup Trace Vector Resultant Xgcd XGCD ExtendedGreatestCommonDivisor Valuation Determinant Factorization Factorisation Matrix Divisors "
    "IdentityMatrix ZeroMatrix ScalarMatrix DiagonalMatrix MatrixRing MatrixAlgebra HorizontalJoin VerticalJoin "
    "DirectSum InsertBlock BlockMatrix IsSymmetric Minors Adjoint IsConsistent "
    "ModularSymbols Newforms Polynomial PolynomialRing RSpace DihedralGroup NumberOfClasses Nclasses Evaluate NumberField IsSquare IsUnit Sqrt"
    " Sort ParallelSort Prune Exclude SwapRows SwapColumns AddRow AddColumn MultiplyRow MultiplyColumn RemoveRow RemoveColumn"
    " MaximalOrder Signature IntegralBasis ClassNumber ClassGroup UnitGroup Regulator UnitRank Decomposition "
    "LeadingMonomial Content PrimitivePart ContentAndPrimitivePart Contpp HasRoot IsMonic Reductum TrailingTerm TrailingCoefficient Exponents Support SquarefreePart IsDivisibleBy "
    "Interpolation ChebyshevT ChebyshevFirst ChebyshevU ChebyshevSecond HermitePolynomial LegendrePolynomial LaguerrePolynomial GegenbauerPolynomial BernoulliPolynomial DicksonFirst DicksonSecond CyclotomicPolynomial SwinnertonDyerPolynomial BaseRing CoefficientRing Denominator Terms Monomials Degree").split())
_CALLPOS = []
_IN_BODY = object()  # (in _CALLPOS, no call: from here on the calls are made by a function an intrinsic calls, Sort's comparison)


def _call(*args, **kw):
    """f(*args, **kw), made at (line, col), the "(" of the call in the
    source (two arguments, not a tuple: the translation of nested calls
    keeps a plain call's brackets, src/magma.ts MAX_PY_NEST).  Only
    what Magma can call is called: a function or procedure (the user's or an
    intrinsic), a map, and a cycle as a product of cycles, (1, 2)(3, 4)
    (_magma_callable); anything else (an integer, a sequence, a matrix, a
    structure, a polynomial: Magma's map application isn't defined for it) is
    refused there, in Magma 2.18-5's words: with one argument "Bad argument
    types" and its types (the argument's, then the value's), else "Attempting
    to call something that is not callable"."""
    # (the position and the callee taken from args, so that no name of this
    # function's can meet a parameter of the call's, f(1 : line := 6))
    pos, f, args = (args[0], args[1]), args[2], args[3:]
    bare, _BARE[0] = _BARE[0], False
    _BARE[1] = bare
    if isinstance(f, _KwBound):
        f, kw = f.f, {**f.kw, **kw}
    if kw and (bare or not getattr(_program_of(f), "_mproc", False)):  # (a procedure where a value is needed: said first)
        _kw_check(f, len(args), kw, pos, False)
    if type(f) is _Cell and f.value is None:
        raise MagmaError(_UNRESOLVED, None, True, pos)
    if isinstance(f, _IsoNotModelled):
        f._refuse()  # (a value Sagebrush doesn't model, as TorsionSubgroup's map: refused in words where it is called)
    if not _magma_callable(f):
        if isinstance(f, _ECurveQ) and len(args) == 1 and args[0] is _QQ and not kw:
            return _points_of(f)
        if len(args) == 1 and not kw:
            raise MagmaError("Bad argument types\nArgument types given: %s, %s" % (_ext_type(args[0]), _ext_type(f)), None, True, pos)
        raise MagmaError("Attempting to call something that is not callable", None, True, pos)
    n = getattr(f, "_mcount", -1)
    if n != len(args) and (n != -1 or isinstance(f, (_Cell, _CellCall))) and _user_fn(_program_of(f)):
        _program_call(_program_of(f), len(args), pos, bare)
    _CALLPOS.append((pos, getattr(f, "__name__", None)))
    try:
        # (a func< >: its lambda called here, not through its wrapper (_func), and its frame put by this handler, so a
        # recursion through $$ takes no more stack than before frames)
        return (f.__dict__.get("_mfunc_raw", f) if type(f) is _FUNCTION else f)(*args, **kw)
    except MagmaError as e:
        if isinstance(f, (_MCoercionMap, _MInclusion)) or isinstance(getattr(f, "inverse_of", None), _MCoercionMap):
            # (a coercion map's, its inverse's and an inclusion's application error is said at the call's "(", as
            # Magma's)
            e.pos = e.pos or pos
        elif e.no_return:
            e.pos, e.no_return = pos, 0
        _call_frame(f, e, args, kw)
        raise
    except Exception as e:
        _call_frame(f, e, args, kw)
        raise
    finally:
        _CALLPOS.pop()


# (what Magma can call: functions, Python's and builtins, bound methods, classes (intrinsics made as classes),
# forward cells, maps, and cycles and their products; a tuple <a, b> isn't one)
_CALLABLE_TYPES = (type(lambda: 0), type(len), type(_Cell("f").get), type, _Cell, _CellCall, MMap, _MCycle, _MCycles)


_FUNCTION = type(lambda: 0)


def _magma_callable(f):
    # (E(F), the points of a curve over a larger field)
    return isinstance(f, _CALLABLE_TYPES) or getattr(type(f), "_applies", False)


def _call_bare(*args, **kw):
    """_call, the call being a whole expression statement, f(3);, where Magma
    2.18-5 names its errors: "Runtime error in '@': Bad argument types", and
    "Runtime error in procedure call: Attempting to call something that is
    not callable" (inside anything else, no name)."""
    pos = (args[0], args[1])
    _BARE[0] = True
    try:
        return _call(*args, **kw)
    except MagmaError as e:
        if e.pos == pos and e.where is None:
            if str(e).startswith("Bad argument types"):
                e.where = "'@'"
            elif str(e) in ("Attempting to call something that is not callable", _UNRESOLVED) or str(e).startswith(_PARAM_ERRORS):
                # (with no empty line after it, as Magma's; a parameter's or the arguments' count, _kw_check, too)
                e.where, e.blank = "procedure call", False
        raise


_PARAM_ERRORS = ("Parameter '", "No parameters are possible", "Number of arguments (", "No return statement", "Argument ")
_BARE = [False, False]  # whether the call that _call is about to make is a whole statement (_call_bare); and the last one it made


def _program_call(f, n, pos, bare):
    """A call of the program's own f with n arguments, checked as Magma checks it before the program starts: their
    count, a procedure called where a value is needed, and a value where the procedure takes a reference (bare: the
    call is a whole statement)."""
    if f._mproc and not bare:
        raise MagmaError("Attempt to call user procedure as a function", None, True, pos)
    if n != len(f._mparams):
        raise MagmaError("Number of arguments (%d) does not equal expected number of arguments (%d)" % (n, len(f._mparams)), None, True, pos)
    refs = getattr(f, "_mrefs", None)
    if refs:
        raise MagmaError("Argument %d must be a variable reference (use ~)" % (max(refs) + 1), None, True, pos)


def _no_return():
    """The end of a function reached without a return: the error of the call (its place: _call's, or the statement's),
    not of the function's body."""
    e = MagmaError("No return statement executed in user-defined function", None, True)
    e.no_return = 2
    raise e


def _located(name):
    """Where an intrinsic's own argument checks point: at the call, for one
    that says its errors there (_CALL_POS_NAMES), else the statement."""
    return _call_pos(name) if name in _CALL_POS_NAMES else None


def _call_pos(name):
    """Where Magma points at an error of the intrinsic `name`: the "(" of the
    innermost call of it being made (_call); else (a call through another
    name) the "(" of its first call at or after the current statement's
    start (line, col), outside string literals and comments (astra on
    dae43019: not a "Root(" in a string), or None (the statement's start,
    as before)."""
    for pos, n in reversed(_CALLPOS):
        if n == name:
            return pos
        if n is _IN_BODY:
            return None  # (a call in the body of a function that an intrinsic calls: not on the statement's line)
    line, col = _pos[0], _pos[1]
    text = _src[1][line - 1] if 0 < line <= len(_src[1]) else ""
    rx = _re.compile(r"%s\s*\(" % _re.escape(name))
    i, n = max(0, col - 1), len(text)
    while i < n:
        c = text[i]
        if c == '"':
            # (a string literal, its escapes skipped)
            i += 1
            while i < n and text[i] != '"':
                i += 2 if text[i] == "\\" else 1
            i += 1
            continue
        if text.startswith("//", i):
            return None
        if text.startswith("/*", i):
            k = text.find("*/", i + 2)
            if k < 0:
                return None
            i = k + 2
            continue
        if c.isalpha() or c == "_":
            k = i
            while k < n and (text[k].isalnum() or text[k] in "_'"):
                k += 1
            if text[i:k] == name:
                m = rx.match(text, i)
                if m:
                    return (line, m.end())
            i = k
            continue
        i += 1
    return None


def _fferr(msg, name):
    """Magma's error `msg` in the intrinsic `name`, at its call."""
    return MagmaError(msg, "'%s'" % name, True, _call_pos(name))


def _ff_work(what, x):
    """The refusal past the one-call budget (WORK), in words."""
    return lambda: _fferr("%s of an element of a finite field of degree %d is not supported yet (work)"
                          % (what, _ffsub.pnq(x.parent())[1]), what)


def _ff_poly(K, coeffs):
    """The polynomial with these coefficients (constant first: ints or
    elements of the field K) in PolynomialRing(K), Magma's one ring per
    field."""
    R = _ffpoly_ring(_ffwrap(K))
    return _MFFPoly(R, R.P([K(c) for c in coeffs]))


# ChangeRing (plan-finite-fields F3) of a univariate polynomial ring over
# the integers, the rationals or a finite field, or of one of its
# polynomials, to another of these rings, as Magma's (black-box against
# Magma 2.18):
#   - ChangeRing(P, R) is Magma's one univariate ring over R (the integers'
#     and the rationals' the one PolynomialRing made last, as Magma's
#     global ring; a finite field's its own) and the map from P to it;
#   - ChangeRing(f, R) is f with each coefficient coerced into R, or
#     Magma's "Polynomial is not coercible" when one isn't (a zero
#     polynomial goes anywhere): a rational with a denominator to the
#     integers, or one divisible by p to GF(p^n); an element of a finite
#     field to the integers only from its prime field, never to the
#     rationals; between finite fields by section 2B's rules (another
#     characteristic, or neither field containing the other: nothing
#     nonzero), through the shared core's change() into an overfield or a
#     subfield (F1's embedding and descent, of at most 2^20 elements);
#   - its whole work, from the number and the sizes of the coefficients,
#     is charged to one budget of _ffsub.WORK before any coefficient is
#     coerced (the core's change_cost between finite fields; its
#     rationals_cost for rationals, a coefficient of b bits reduced mod p,
#     ceil(b/30) w(p), and made an element of GF(p^n), n; a scan of n words
#     for each coefficient going to the integers), else refused in words;
#     between finite fields of more than 2^20 elements, refused first.
# Integers(m), the reals and other rings are refused in words, as are
# matrices and the other structures Magma's ChangeRing takes.

def _cr_ring(R):
    """Magma's univariate polynomial ring over R (Z, Q or a finite field)."""
    if isinstance(R, _MFinField):
        return _ffpoly_ring(R)
    # (over Z or Q the session's one ring, _zq_ring, as Magma has one: never a copy with its own names)
    S = _zq_ring(_sp.ZZ if R is _ZZ else _sp.QQ)
    _fun_remember_poly(_fun_base_key(R), S)
    return S


def _cr_base(R):
    """R when ChangeRing goes to it (Z, Q or a finite field), else the
    refusal in words."""
    if R is _ZZ or R is _QQ or isinstance(R, _MFinField):
        return R
    raise _fferr("ChangeRing to a %s is not supported yet" % _type_of(R), "ChangeRing")


def _cr_poly(f, R):
    """ChangeRing(f, R): f's coefficients coerced into R (Z, Q or a finite
    field), admitted whole first."""
    R = _cr_base(R)
    S = _cr_ring(R)
    budget = [_ffsub.WORK]
    fail = lambda x=None: _fferr("Polynomial is not coercible", "ChangeRing")
    # (the polynomial's own coefficient list: nothing is copied, converted
    # or visited before the work it needs, from its length and the rings,
    # is charged; the hardening review LIMIT-F3-2)
    xs = f.p._c if isinstance(f, _MFFPoly) else f._c
    k = len(xs)
    refuse = lambda: _fferr("ChangeRing of a polynomial of degree %d to this field is not supported yet (work)" % (k - 1), "ChangeRing")
    if isinstance(f, _MFFPoly):
        W = f.R.F
        if R is _QQ or (isinstance(R, _MFinField) and (R.p != W.p or _ff_unrelated(W, R))):
            # (a word each, the test for nonzero; between fields without an embedding Magma refuses 1 too)
            _ffsub.charge(budget, k, refuse)
            for x in xs:
                if x:
                    raise fail()
            return S([]) if R is _QQ else _MFFPoly(S, S.P([]))
        if R is _ZZ:
            _ffsub.charge(budget, k * W.n, refuse)
            vs = [_ffsub.prime_value(x) for x in xs]
            if any(v is None for v in vs):
                raise fail()
            return S(vs)
        wn, un = W.n, R.n
        if k and 1 < wn != un > 1 and (un % wn == 0 or wn % un == 0) and not (
                _ffsub.embeddable(W.K, R.K) if un % wn == 0 else _ffsub.descendable(W.K, R.K)):
            # (F1's bound on the larger field, before anything is moved)
            raise _fferr("ChangeRing between finite fields of more than %s elements is not supported yet" % _ffsub.embed_max_text(), "ChangeRing")
        return _MFFPoly(S, S.P(_ffsub.change(xs, R.K, budget, refuse, fail, W.K)))
    if R is _ZZ or R is _QQ:
        # (a word each: the denominator's test, the copy)
        _ffsub.charge(budget, k, refuse)
        if R is _QQ:
            return S(list(xs))
        if any(int(c.denominator) != 1 for c in xs):
            raise fail()
        return S([int(c) for c in xs])
    return _MFFPoly(S, S.P(_ffsub.from_rationals(xs, R.K, budget, refuse, fail)))


class _MChangeRingMap(MMap):
    """The map ChangeRing(P, R) returns with its ring: f :-> ChangeRing(f,
    R), printed as Magma's (its domain and codomain only)."""

    def __init__(self, dom, cod, base):
        MMap.__init__(self, dom, cod, rule=lambda f: _cr_poly(f, base))

    def __repr__(self):
        return "Mapping from: %s to %s" % (_struct_name(self.dom), _struct_name(self.cod))


def _cr_source_ok(X):
    """Whether X is a polynomial ring (or a polynomial) over the integers,
    the rationals or a finite field, the ones ChangeRing takes here."""
    if isinstance(X, (_MFFPolyRing, _MFFPoly)):
        return True
    ring = X if isinstance(X, _sp.PolynomialRing_) else getattr(X, "_ring", None)
    return type(ring) in (_sp.PolynomialRing_, _MPolyRingZQ) and (ring._base is _sp.ZZ or ring._base is _sp.QQ)


@_signature("Coercion", "Str", "Str", ret="Map")
def _coercion(D, C):
    """The coercion map from D to C (Magma's Coercion; it is made whether or
    not C takes D's elements, as Magma's is)."""
    return _MCoercionMap(D, C)


@_signature("ChangeRing", "RngUPol", "Rng", ret="RngUPol")
def _change_ring_ring(P, R):
    if not _cr_source_ok(P):
        raise _fferr("ChangeRing of this polynomial ring is not supported yet", "ChangeRing")
    base = _cr_base(R)
    S = _cr_ring(base)
    return _multi([S, _MChangeRingMap(P, S, base)])


@_signature("ChangeRing", "RngUPolElt", "Rng", ret="RngUPolElt")
def _change_ring_poly(f, R):
    if not _cr_source_ok(f):
        raise _fferr("ChangeRing of this polynomial is not supported yet", "ChangeRing")
    return _cr_poly(f, R)


@_signature("ChangeRing", "Mtrx", "Rng", ret="Mtrx")
def _change_ring_matrix(A, R):
    """The matrix or vector A with its entries in the ring R."""
    import _magma_matrix
    return _magma_matrix.change_ring_of(A, R)


def RootsInSplittingField(*args):
    """RootsInSplittingField(f) (plan-finite-fields F3): the roots of f, a
    nonzero polynomial over a finite field K, in its splitting field L
    (deg L = deg K times the lcm of the degrees of f's irreducible
    factors), with their multiplicities, and L, as Magma's (black-box
    against Magma 2.18): ordered by their discrete logs to L's generator,
    0 first; a constant has none (and L = K).  By the shared core, under
    one budget of _ffsub.WORK: f's factorization (its work charged first),
    then L of at most EMBED_MAX elements (ff.embed_max, unlimited by default;
    checked on the degrees), then the
    roots' whole work reserved before L is made or any root found; past
    any of these, refused in words."""
    name = "RootsInSplittingField"
    if len(args) != 1:
        raise _bad_types(name, args, _call_pos(name))
    f = args[0]
    if isinstance(f, _sp.Polynomial):
        raise _fferr("Coefficient ring of argument 1 is not a finite field", name)
    if not isinstance(f, _MFFPoly):
        raise _bad_types(name, args, _call_pos(name))
    if not f.p._c:
        raise _fferr("Argument 1 is not non-zero", name)
    K = f.R.F.K
    refuse = lambda: _fferr("RootsInSplittingField of this polynomial is not supported yet (splitting field or work)", name)
    budget = [_ffsub.WORK]
    n = f.p.degree()
    if n < 1:
        return _multi([MSeq([]), _ffwrap(K)])
    f.R.F._require_conway("'RootsInSplittingField'")
    _ffsub.charge(budget, _ffsub.factor_cost(n, K), refuse)
    factors = [(g, int(e)) for g, e in f.p.factor()]
    nl = _ffsub.split_degree([g.degree() for g, _ in factors], K, refuse)
    if nl > f.R.F.n and f.R.F.tower_base is not None:
        # (Magma's L is an extension of K itself, not the standard field of that order)
        raise _fferr("RootsInSplittingField in an extension of a field made with ext<> is not supported yet", name)
    count = sum(g.degree() for g, _ in factors)
    # (in a prime field Magma orders the roots by value; else by logs)
    by_log = count > 1 and nl > 1
    if by_log and _ffsub.pnq(K)[0] ** nl > _FF_POWERS_MAX:
        # (Magma's order of more than 2^20 elements isn't by logs)
        raise _fferr("RootsInSplittingField over a finite field of more than %d elements is not supported yet" % _FF_POWERS_MAX, name)
    cost, hits = _ffsub.split_cost(K, nl, [(g.degree(), e) for g, e in factors], by_log)
    _ffsub.charge(budget, cost, refuse)
    L = _ffsub.split_field(K, nl, budget, refuse)
    _ffsub.keep(hits)
    roots = _ffsub.split_roots([(list(g._c), e) for g, e in factors], K, L, [cost], refuse, by_log)
    if by_log:
        roots.sort(key=lambda t: -1 if t[2] is None else t[2])
    elif nl == 1:
        roots.sort(key=lambda t: int(t[0]))
    return _multi([MSeq(MTuple([r, e]) for r, e, _ in roots), _ffwrap(L)])


def _ff_absolute(what, x):
    """One-argument field invariants, over the immediate base of an
    explicit tower (as Magma's), else over the prime field."""
    U = _ffwrap(x.parent())
    if U.tower_base is not None and (what in ("Trace", "Norm") or U.tower_base.n > 1):
        return _ff_relative(what, x, U.tower_base)
    P = _sff.GF(U.p)
    refuse = _ff_work(what, x)
    if what == "Trace":
        return P(_ffsub.trace(x, [_ffsub.WORK], refuse))
    if what == "Norm":
        return P(_ffsub.norm(x, [_ffsub.WORK], refuse))
    f = (_ffsub.minpoly if what == "MinimalPolynomial" else _ffsub.charpoly)(x, [_ffsub.WORK], refuse)
    return _ff_poly(P, f)


def _ff_relative(what, x, F, name=None):
    """The same over F, a subfield of x's field (Magma's error otherwise);
    over a proper subfield bounded as F1's descent.  (name: the intrinsic
    said in a refusal, when not `what`.)"""
    name = name or what
    if not isinstance(F, _MFinField):
        raise _bad_types(name, (x, F), _call_pos(name))
    K = x.parent()
    U = _ffwrap(K)
    if not _ffsub.is_subfield(F.K, K) or _ff_unrelated(F, U):
        raise _fferr("Argument 2 is not a subfield of the parent of argument 1", name)
    refuse = _ff_refuse(name, U, F, "'%s'" % name, _call_pos(name))
    img = _ff_tower_image_for(U, F, refuse) if F is not U else None
    kind = {"Trace": "trace", "Norm": "norm", "MinimalPolynomial": "minpoly"}.get(what, "charpoly")
    r = _ffsub.relative(kind, x, F.K, [_ffsub.WORK], refuse, img)
    return _ff_poly(F.K, r) if isinstance(r, list) else r


def PrimeField(F):
    if isinstance(F, _MFinField):
        return _ffwrap(_sff.GF(F.p))
    if F is _ZZ:
        raise _bad_types("PrimeField", (F,), _call_pos("PrimeField"))
    raise _fferr("PrimeField of this argument is not supported yet", "PrimeField")


def Generator(F, sub=None):
    """F.1 (1 in a prime field, as Magma's: not the primitive element);
    with sub, a subfield of F (Magma's error otherwise), the same."""
    if isinstance(F, _sfrac.PrincipalIdeal) and sub is None:
        return F.gen()
    if not isinstance(F, _MFinField) or (sub is not None and not isinstance(sub, _MFinField)):
        raise _fferr("Generator of this argument is not supported yet", "Generator")
    if sub is not None:
        if not _ff_is_subfield(sub, F, "Generator"):
            raise _fferr("Argument 2 is not a subfield of argument 1", "Generator")
    F._require_basis("'Generator'")
    return F.K(1) if F.n == 1 else F._magma_gen(1)


def DefiningPolynomial(F, sub=None):
    """The defining polynomial of F over GF(p), with X - 1 for GF(p)
    itself ($.1 + (p - 1), as Magma's, whose generator
    there is 1); with sub, a subfield of F (Magma's error otherwise), the
    minimal polynomial of F.1 over sub.  A number field's is its defining
    polynomial in the ring it was given in (a quadratic field's in the
    session's ring over the integers).  NumberField of a linear polynomial
    gives the rational field, with defining polynomial X - 1 (Magma 2.18-5)."""
    if isinstance(F, _MNumberField) and sub is None:
        if F.degree() == 1 and not isinstance(F, _MCycField):
            return _zq_ring(_sp.QQ)([-1, 1])
        # (the ring: the session's one ring over the integers for a quadratic field (_fring "ZZ", named as it prints
        # now), else the ring the polynomial was given in; the polynomial as the field holds it, _uf)
        R = _zz_poly_ring_named() if isinstance(F._fring, str) else (F._fring if F._fring is not None else PolynomialRing(_ZZ))
        return R(list(F._uf))
    if not isinstance(F, _MFinField) or (sub is not None and not isinstance(sub, _MFinField)):
        raise _fferr("DefiningPolynomial of this argument is not supported yet", "DefiningPolynomial")
    P = _sff.GF(F.p)
    if sub is not None and (not _ffsub.is_subfield(sub.K, F.K) or _ff_unrelated(sub, F)):
        raise _fferr("Argument 2 is not a subfield of argument 1", "DefiningPolynomial")
    if F.n == 1:
        return _ff_poly(P if sub is None else sub.K, [F.p - 1, 1])
    F._require_basis("'DefiningPolynomial'")
    if sub is None or sub.n == 1:
        if F.tower_gen is not None:
            return _ff_relative("MinimalPolynomial", F.tower_gen, _ffwrap(P), "DefiningPolynomial")
        return _ff_poly(P if sub is None else sub.K, F.K._f)
    return _ff_relative("MinimalPolynomial", F._magma_gen(1), sub, "DefiningPolynomial")


def _check_ff_presentation(F, K, name):
    if _ff_clash(F, K):
        what = "membership" if name == "in" else name
        raise _ff_refuse(what, F, K, "'%s'" % name, None if name in ("in", "cat") else _call_pos(name))()


def _ff_is_subfield(F, K, name):
    _check_ff_presentation(F, K, name)
    if not _ffsub.is_subfield(F.K, K.K):
        return False
    if F.n == 1 or F is K:
        return True
    # Only Conway fields have implicit subfields of every dividing degree.
    # In an explicit tower each proper step strictly decreases the degree.
    if K.tower_base is not None or F.tower_base is not None:
        return _ff_ancestor(F, K)
    if not (_ffsub.conway_ok(F.K) and _ffsub.conway_ok(K.K)):
        raise _fferr("%s between these field presentations is not supported yet" % name, name)
    return True


def IsSubfield(F, K):
    if isinstance(F, _MFinField) and isinstance(K, _MFinField):
        return _ff_is_subfield(F, K, "IsSubfield")
    raise _fferr("IsSubfield of these arguments is not supported yet", "IsSubfield")


def Embed(F, K, x=None):
    """Embed(F, K[, x]), a procedure: every subfield of a standard finite field
    is already embedded (Conway-compatibly), so Magma's checks only; a field
    made with ext<> into a field it isn't part of is refused in words."""
    if not (isinstance(F, _MFinField) and isinstance(K, _MFinField)):
        raise _fferr("Embed of these arguments is not supported yet", "Embed")
    _check_ff_presentation(F, K, "Embed")
    if F.p != K.p:
        raise _fferr("Arguments 1 and 2 have different characteristics", "Embed")
    if K.n % F.n:
        raise _fferr("Degree of argument 1 does not divide degree of argument 2", "Embed")
    if _ff_unrelated(F, K):
        raise _ff_refuse("Embed", F, K, "'Embed'", _call_pos("Embed"))()
    if x is not None:
        raise _fferr("Argument 1 is already a subfield of argument 2", "Embed")
    return None


# Root(x, 2) takes Magma's choice of square root where it is verified
# (black-box against Magma 2.18: Root(x, 2) eq Sqrt(x) for every square of
# GF(q) for q < 1000; _ff_sqrt's rule for GF(p^n), n > 1, every square up
# to 3^12 elements; x^((p + 1)/4) in GF(p), p = 3 mod 4); elsewhere refused.
_ROOT2_MAX = 3 ** 12


def _root2_cost(x):
    """The closed-form cops of Magma's square root of x (odd p) where its
    choice is verified, or None where it isn't (refused).  In GF(p),
    p = 3 mod 4: x^((p + 1)/4).  In GF(p^n), n > 1, q <= _ROOT2_MAX:
    x.sqrt() (the generator's primitivity check, omega(q - 1) + 1 powers;
    is_square, one power; Tonelli-Shanks' three powers and at most
    S (2 S + 3) products, q - 1 = 2^S Q) and one discrete log (D(q, n),
    the trial factoring included)."""
    K = x.parent()
    p, n, q = _ffsub.pnq(K)
    if n == 1:
        return _ffsub.prime_pow_cost((p + 1) // 4, p) if p % 4 == 3 else None
    if not _ffsub.conway_ok(K):
        return None
    if q > _ROOT2_MAX:
        return None
    S = (q - 1 & -(q - 1)).bit_length() - 1
    M = _ffsub.mn(p, n)
    return ((len(_sff._factor_int(q - 1)) + 5) * _ffsub.pow_bound(q, M) + S * (2 * S + 3) * M
            + _ffsub.dlog_cost(K))


def _root2(x):
    """Magma's square root of the square x (odd p, nonzero, _root2_cost not
    None), its cost already charged with the rest of Root's (one budget)."""
    K = x.parent()
    p, n, q = _ffsub.pnq(K)
    if n == 1:
        return x ** ((p + 1) // 4)
    r = x.sqrt()
    k = _sff._dlog(r, K.gen(), None, q - 1, lambda u, v: u * v, K.one())
    # (_ff_sqrt's choice: of r and -r, the one with the smaller logarithm;
    # log(-r) = log(r) + (q - 1)/2)
    return r if k < (q - 1) // 2 else -r


def Root(x, k):
    """A k-th root of x in its finite field, Magma's: the unique one when
    gcd(k, q - 1) = 1 (or x = 0), Magma's square root for k = 2 where its
    choice is verified, "No solution exists" when there is none; other
    roots (several, Magma's choice unverified) and exponents of more than
    1024 bits (Magma takes them) are refused.  ONE budget: the shared
    root()'s cost and, for k = 2, the square root's, charged together
    before any power (astra CORR-FF2-3)."""
    if not _is_ff(x) or not isinstance(k, int) or isinstance(k, bool):
        raise _fferr("Root of these arguments is not supported yet", "Root")
    if k <= 0:
        # (Magma's own words, its argument number included)
        raise _fferr("Argument 85 is not positive", "Root")
    sq = _root2_cost(x) if k == 2 and _ffsub.pnq(x.parent())[0] != 2 else None
    st, r = _ffsub.root(x, k, [_ffsub.WORK],
                        lambda: _fferr("Root of an exponent of more than %d bits is not supported yet" % _ffsub.ROOT_BITS, "Root"),
                        _ff_work("Root", x), extra=sq or 0)
    if st == "unique":
        return r
    if st == "none":
        raise _fferr("No solution exists", "Root")
    if sq is None:
        raise _fferr("Root of degree %d in this finite field is not supported yet" % k, "Root")
    return _root2(x)


class _MExtMap(MMap):
    """The second value of ext<F | k>: the embedding of F in the extension,
    printed as Magma's (no rule shown)."""

    def __repr__(self):
        # (a field no global variable holds is GF(q) here, as Magma's)
        name = lambda F: _struct_name(F) if _global_name(F) is not None else _gf_name(F)
        return "Mapping from: %s to %s" % (name(self.dom), name(self.cod))


def _ext(F, args, pos, params=()):
    """ext<F | k>: GF(p^(m k)) (its Conway field, as Magma's), and the
    embedding of F; the construction bounded as GF's (its bit size, then the
    shared Conway budget).  ext<F | > is the polynomial ring over F, as
    Magma's (PolynomialRing(F) itself). Optimize is a hint for an extension
    of a Conway field by degree. Over a prime field ext<F | f> keeps the defining polynomial
    and its root."""
    where = "ext< ... >"
    for name, value in params:
        if name != "Optimize" or not isinstance(F, _MFinField) or len(args) != 1 or not _int(args[0]):
            raise MagmaError("ext< ... > with the parameter %s is not supported yet" % name, where, True, pos)
        if not isinstance(value, bool):
            raise MagmaError("Bad type for parameter 'Optimize'", None, True, pos)
    if not args:
        return PolynomialRing(F)
    if len(args) != 1:
        raise MagmaError("Rhs arity (%d) should be 1" % len(args), where, True, pos)
    k = args[0]
    if not isinstance(F, _MFinField):
        raise MagmaError("ext< ... > of this structure is not supported yet", where, True, pos)
    if params and F.tower_base is not None:
        # (Magma then makes a field that doesn't know F: no Degree(E, F), no E!w)
        raise MagmaError("ext< ... > of this field with the parameter Optimize is not supported yet", where, True, pos)
    if isinstance(k, _MFFPoly):
        G = _ffmore()._ext_polynomial(F, k, where, pos)
    else:
        if not _int(k):
            raise MagmaError("ext< ... > by this argument is not supported yet", where, True, pos)
        if k <= 0:
            raise MagmaError("Extension degree should be a small integer greater than 0", where, True, pos)
        try:
            G = F if k == 1 else GF(F.p, F.n * k)
            if k > 1 and F.tower_base is not None:
                # Keep the checked Conway arithmetic, but give each base its
                # own cached parent so even Parent(G.1) retains the tower.
                G = _ffwrap(_sff.GF(G.q, name="tower%d" % id(F)), tower_base=F)
        except MagmaError as e:
            raise MagmaError(str(e), where, True, pos)
    return _multi([G, _MExtMap(F, G, rule=lambda y: _coerce(G, y))])


def _rsqrt(x):
    if x.m < 0:
        # (a complex number in Magma, which Sagebrush doesn't have)
        raise MagmaError("Sqrt of a negative number (a complex number in Magma) is not supported yet", "'Sqrt'")
    if x.m == 0:
        return MReal(0, 0, x.prec)
    # sqrt(m * 2^e), scaled to its own magnitude (CORR-0C6-3): s =
    # floor(sqrt(m * 2^(2k))) with at least bits + 2 bits, and s + 1/2
    # where the root isn't exact, so that the one rounding is correct
    bits = _bits(x.prec)
    m, e = x.m, x.e
    if e % 2:
        m, e = m << 1, e - 1
    k = max(0, bits + 2 - m.bit_length() // 2)
    N = m << (2 * k)
    s = _math.isqrt(N)
    h = e // 2 - k  # value = s * 2^h
    f = _Fraction(s) if s * s == N else _Fraction(2 * s + 1, 2)
    f = f * (_Fraction(1 << h) if h >= 0 else _Fraction(1, 1 << -h))
    return MReal._frac(f, x.prec)


def Exp(x):
    if isinstance(x, _MSeries):
        return x.exp()
    x = MReal.of(x)
    bits = _bits(x.prec)
    m = abs(x.m)
    if not m or m.bit_length() + x.e <= -bits - 2:
        return MReal(1, 0, x.prec)
    # Taylor series for exp(z), z = |x| / 2^s = m/d < 1/2. Keep
    # bounds until both round to the same field element, as for Log.
    s = max(0, m.bit_length() + x.e + 1)
    d = 1 << (s - x.e)
    work = bits + 24
    while True:
        term = lo = 1 << work
        n = 0
        while term:
            n += 1
            term = term * m // (n * d)
            lo += term
        # Each term loses < 1 + 1/2 + ... = 2 units, and the tail
        # after the first zero is smaller than that last exact term.
        hi = lo + 2 * (n + 1)
        e = -work
        for _ in range(s):
            # Square [lo, hi] * 2^e, rounding outwards and moving the
            # binary point with the result to retain significant bits.
            lo, hi = lo * lo, hi * hi
            shift = lo.bit_length() - work - 1
            lo, hi = lo >> shift, -(-hi >> shift)
            e = 2 * e + shift
            _check_real_exponent(e)
        if x.m < 0:
            a, b = _round_bits(1, hi, bits), _round_bits(1, lo, bits)
            e = -e
        else:
            a, b = _round_bits(lo, 1, bits), _round_bits(hi, 1, bits)
        if a == b:
            _check_real_exponent(e + a[1])
            return MReal(a[0], e + a[1], x.prec)
        work *= 2


def Log(x, b=None):
    if any(_is_ff(v) and not _ffsub.conway_ok(v.parent()) for v in (x, b)):
        raise MagmaError("Log in this finite field is not supported yet", "'Log'")
    if _is_ff(x):
        # Log(x): to the primitive element; Log(b, x): to the base b
        base, y = (x, b) if b is not None else (PrimitiveElement(_ffwrap(x.parent())), x)
        if b is not None and not base:
            raise MagmaError("Base argument 1 must be non-zero", "'Log'")  # (CORR-581-5)
        if not y:
            raise MagmaError("Can not take log of zero element", "'Log'")
        try:
            return int(y.log(base))
        except ValueError:
            return -1  # as Magma: Log(w^2, w) is -1 in GF(9)
    if b is not None:
        # Log(b, x): different precisions meet in the default field, even
        # for the test that the base is 1.
        base, y = MReal.of(x), MReal.of(b)
        if base.prec != y.prec:
            base, y = MReal.of(base, _real_default[0]), MReal.of(y, _real_default[0])
        if base.m <= 0:
            raise _arg_error("Log", "Argument 1 is not positive")
        if y.m <= 0:
            raise _arg_error("Log", "Argument 2 is not positive")
        if base.frac() == 1:
            raise _arg_error("Log", "Base for logarithm should not be 1")
        # Magma rounds each logarithm in that field before dividing there.
        return Log(y) / Log(base)
    x = MReal.of(x)
    p = x.prec
    f = x.frac()
    if f <= 0:
        raise _arg_error("Log", "Argument 1 is not positive")
    # log f = 2 atanh((f-1)/(f+1)), after scaling f by powers of 2
    k = 0
    while f > 2:
        f /= 2
        k += 1
    while f < _Fraction(1, 2):
        f *= 2
        k -= 1
    if f == 1:
        return MReal(0, 0, p)
    # The reduced log and k*log(2) have the same sign. Near 1 the
    # result is about 2*z, so keep the field's bits *after* z's leading
    # zeros. Refine if the bounds straddle a rounding midpoint.
    z = abs(f - 1) / (f + 1)
    work = _bits(p) + 16 + z.denominator.bit_length() - z.numerator.bit_length()
    while True:
        scale = 1 << work
        lo, hi = _atanh_bounds(z, scale)
        if k:
            a, b = _atanh_bounds(_Fraction(1, 3), scale)
            lo += abs(k) * a
            hi += abs(k) * b
        r = MReal._frac(_Fraction(2 * lo, scale), p)
        if r == MReal._frac(_Fraction(2 * hi, scale), p):
            return -r if f < 1 else r
        work *= 2


def _atanh_bounds(z, scale):
    """Bound scale * atanh(z) for 0 < z <= 1/3 by its odd power series."""
    a, b = z.numerator, z.denominator
    term = scale * a // b
    a, b = a * a, b * b
    total, n = 0, 1
    while term:
        total += term // n
        term = term * a // b
        n += 2
    # Each power is low by < 1 + 1/9 + ... = 9/8 units. Including
    # division, each summand loses < 3 units and the tail < (9/8)^2.
    return total, total + 3 * (n // 2) + 2


def Pi(R=None):
    _not_made("Pi", R)
    if not isinstance(R, RealField_):
        raise _bad_types("Pi", () if R is None else (R,))
    p = R.prec
    # Machin: pi = 16 atan(1/5) - 4 atan(1/239)
    def atan_inv(x):
        eps = _Fraction(1, 10 ** (p + 10))
        term = _Fraction(1, x)
        total, n, sign = term, 1, 1
        while term > eps:
            term = term / (x * x)
            n += 2
            sign = -sign
            total += sign * term / n
        return total
    return MReal._frac(16 * atan_inv(5) - 4 * atan_inv(239), p)


def _no_perm(name, x):
    """Magma's Bad argument types for a permutation or a permutation group, which `name` doesn't take."""
    if isinstance(x, _MPerm) or _is_perm_group(x):
        raise _bad_types(name, (x,), _call_pos(name))


def IsEven(n):
    if isinstance(n, _MPerm):
        return n._sign() == 1
    if _is_perm_group(n):
        return _groups().is_even(n)
    return n % 2 == 0


def IsOdd(n):
    if isinstance(n, _MPerm):
        return n._sign() == -1
    if _is_perm_group(n):
        return not _groups().is_even(n)
    return n % 2 == 1


def IsZero(x):
    _not_made("IsZero", x, ok=_sfrac.QuotientElement)
    _no_perm("IsZero", x)
    if isinstance(x, _MCoeffPoly):
        return not x.cs
    if isinstance(x, _MResElt):
        return x.v == 0
    if isinstance(x, _MVector):
        return not any(x)
    if isinstance(x, _MFFVec):
        return not any(x.v)
    if isinstance(x, _MFFMat):
        return not any(v for row in x.M._rows for v in row)
    if isinstance(x, (MSeq, MRange)):
        # (a sequence when its elements all are, an empty one too)
        for v in x:
            if isinstance(v, (bool, str, MSet, MTuple)) or _is_struct(v) or _is_ring(v):
                raise MagmaError("Operation not defined on elements of type %s." % _type_of(v), "'IsZero'", True, _call_pos("IsZero"))
            if not IsZero(v):
                return False
        return True
    _elements_only("IsZero", x)
    if isinstance(x, _smat.Matrix) and _smat._is_sr(x._base):
        return all(_eq(v, 0) for r in x._rows for v in r)
    return x == 0


def _elements_only(name, x):
    """Magma's Bad argument types for a collection, a ring or a space, where `name` asks about an element."""
    if isinstance(x, (MSet, MTuple, MList, _MVectorSpace, _MFFMatSpace, _MFFVecSpace, _MModSpace)) or _is_struct(x) or _is_ring(x):
        raise _bad_types(name, (x,), _call_pos(name))


def _one_by_one(name, x):
    """Magma's error for a vector (a matrix of one row) or matrix that isn't square, where `name` compares with the identity."""
    m, n = (1, len(x.v if isinstance(x, _MFFVec) else x)) if isinstance(x, (_MVector, _MFFVec)) else (x.nrows(), x.ncols())
    if m != n:
        raise MagmaError("Argument 1 is not square", "'%s'" % name, True, _call_pos(name))


def IsOne(x):
    _not_made("IsOne", x, ok=_sfrac.QuotientElement)
    _no_perm("IsOne", x)
    if isinstance(x, _MCoeffPoly):
        return len(x.cs) == 1 and x.cs[0] == 1
    if isinstance(x, _MResElt):
        return x.v == 1 % x.R.m
    if isinstance(x, (_MVector, _MFFVec, _smat.Matrix, _MFFMat)):
        _one_by_one("IsOne", x)
        if isinstance(x, _MFFMat):
            return x.M == x.M ** 0
        if isinstance(x, _smat.Matrix) and _smat._is_sr(x._base) and x.nrows() == x.ncols():
            return all(_eq(v, 1 if i == j else 0) for i, r in enumerate(x._rows) for j, v in enumerate(r))
        if isinstance(x, (_MVector, _MFFVec)):
            return (x.v if isinstance(x, _MFFVec) else x)[0] == 1
    if isinstance(x, (MSeq, MRange)):
        raise _bad_types("IsOne", (x,), _call_pos("IsOne"))
    _elements_only("IsOne", x)
    return x == 1


def IsMinusOne(x):
    _no_perm("IsMinusOne", x)
    if isinstance(x, _MCoeffPoly):
        return len(x.cs) == 1 and x.cs[0] == -1
    if isinstance(x, _MResElt):
        return x.v == -1 % x.R.m
    if _num(x) or _is_ff(x) or isinstance(x, (_sp.Polynomial, _MNFElt, _MFFPoly, _MFunRatElt)):
        return x == -1
    raise MagmaError("IsMinusOne of this value is not supported yet", "'IsMinusOne'")


def IsUnit(x):
    _no_perm("IsUnit", x)
    if isinstance(x, _MComplex):
        return bool(x.value)
    if isinstance(x, _MSeries):
        return x.is_unit()
    if isinstance(x, _sfrac.QuotientElement):
        return x.lift().gcd(x.parent().modulus()).degree() == 0
    if isinstance(x, _MCoeffPoly):
        # All the supported bases are domains. Over a polynomial ring
        # the inner polynomial must itself be a constant unit.
        if len(x.cs) != 1:
            return False
        c = x.cs[0]
        return len(c.p._c) == 1 if isinstance(c, _MFFPoly) else IsUnit(c)
    if isinstance(x, _MResElt):
        return _math.gcd(x.v, x.R.m) == 1
    if _is_ff(x):
        return bool(x)  # (every nonzero element of a field)
    if isinstance(x, _Fraction):
        return x != 0  # (a rational field element, Q!2 too: its field's rule)
    if isinstance(x, _MOrderElt):
        return abs(x.norm()) == 1  # (in an order: 2 is no unit there, 1 + sqrt(2) is)
    if isinstance(x, _NFElt):
        return x != 0  # (in a number field every nonzero element is a unit)
    if isinstance(x, _sp.Polynomial):
        # (the units of a polynomial ring are its coefficient ring's: a
        # nonzero constant over the rationals, +-1 over the integers)
        if x.is_zero() or x.degree() > 0:
            return False
        c = x.leading_coefficient()
        return c in (1, -1) if x.parent().base_ring() == _sp.ZZ else c != 0
    if isinstance(x, _MFFPoly):
        return x.p.degree() == 0
    if isinstance(x, MReal):
        return x.m != 0
    if isinstance(x, (_MFunRatElt, _sfrac.FractionFieldElement)):
        return bool(x)
    if isinstance(x, (_smat.Matrix, _MFFMat)):
        if x.nrows() != x.ncols():
            raise _arg_error("IsUnit", "Argument 1 is not square")
        return IsUnit(Determinant(x))
    if not _int(x):
        raise _bad_types("IsUnit", (x,))
    return x in (1, -1)


def Abs(x):
    _no_perm("Abs", x)
    if isinstance(x, _MADE):
        raise _bad_types("Abs", (x,))
    if isinstance(x, _sp.Polynomial):
        return -x if _poly_sign("Abs", x) < 0 else x
    return abs(x)


def _poly_sign(name, f):
    """The sign of a polynomial over the integers, its leading coefficient's."""
    if f.parent().base_ring() != _sp.ZZ:
        raise MagmaError("Coefficient ring of argument must be Z", "'%s'" % name, True)
    c = f.leading_coefficient() if f else 0
    return (c > 0) - (c < 0)


def Sign(x):
    if isinstance(x, _MPerm):
        return x._sign()
    _no_perm("Sign", x)
    if isinstance(x, _sp.Polynomial):
        return _poly_sign("Sign", x)
    return (x > 0) - (x < 0)


def _constant(name, x):
    """x, a constant polynomial as its number (Magma's Floor(P!5) is 5; one with a variable is no argument)."""
    if isinstance(x, _MFunRatElt):
        raise _bad_types(name, (x,))
    if isinstance(x, _sp.Polynomial):
        if x.degree() > 0:
            raise _bad_types(name, (x,))
        return x[0]
    return x


def Floor(x):
    x = _constant("Floor", x)
    return _math.floor(x.frac() if isinstance(x, MReal) else x)


def Ceiling(x):
    x = _constant("Ceiling", x)
    return _math.ceil(x.frac() if isinstance(x, MReal) else x)


def Round(x):
    if isinstance(x, _sp.Polynomial):
        # (coefficient by coefficient, in Z[x])
        return PolynomialRing(_ZZ)([Round(c) for c in x.list()])
    f = x.frac() if isinstance(x, MReal) else _Fraction(x)
    # half away from zero
    return int(_math.floor(f + _Fraction(1, 2))) if f >= 0 else -int(_math.floor(-f + _Fraction(1, 2)))


def Truncate(x):
    f = x.frac() if isinstance(x, MReal) else _Fraction(x)
    return int(f)


def _has_unordered(x):
    """Whether x is an element of a finite field that is not a prime field, a
    vector over one, or a sequence or tuple holding one."""
    if isinstance(x, (_sff.FiniteFieldElement,) + _FFLINALL):
        return True
    return isinstance(x, (list, tuple)) and any(_has_unordered(y) for y in x)


def _unordered_meet(items):
    """Whether to order the items, two of them or more, two elements without
    an order have to be compared: rows are at the first place where they
    differ, so not for [] and [x]."""
    if not all(isinstance(x, (list, tuple)) for x in items):
        return any(_has_unordered(x) for x in items)

    def key(x):
        return tuple(map(key, x)) if isinstance(x, (list, tuple)) else x
    groups, k = [[list(x) for x in items]], 0
    while groups:
        longer = []
        for g in groups:
            parts = {}  # (the rows with each of the entries at place k)
            for r in g:
                if len(r) > k:
                    parts.setdefault(key(r[k]), []).append(r)
            if len(parts) > 1 and _unordered_meet([p[0][k] for p in parts.values()]):
                return True
            longer += [p for p in parts.values() if len(p) > 1]
        groups, k = longer, k + 1
    return False


def _require_order(items, name):
    """Refuse to sort elements of extension fields, as lt does: Python's
    order of them is the one of Sage's fields."""
    if len(items) > 1 and any(_has_unordered(x) for x in items) and _unordered_meet(items):
        raise MagmaError("ordering of polynomials and matrices is not supported yet", "'%s'" % name)


def _matrix_sort_key(items):
    """The key that sorts items by Magma's order where they are, or hold,
    matrices, which Python doesn't order; None for others."""
    x = items[0] if items else None
    if isinstance(x, MTuple):
        found = any(isinstance(y, _smat.Matrix) for z in items for y in z)
    elif isinstance(x, MSeq):
        found = any(_matrix_algebra(z) is not None for z in items)
    else:
        found = isinstance(x, (_smat.Matrix, _MFFMat))
    if not found:
        return None
    import functools
    return functools.cmp_to_key(lambda a, b: _order(a, b, "lt", None))


def _extreme(s, f, name):
    """The largest (f = max) or least element of s, with its position for a
    sequence, as Magma's Max and Maximum return them."""
    _not_made(name, s, yet=_sfrac.PrincipalIdeal if f is min else ())
    _complete(s, name)
    if isinstance(s, MRange) and s.size():
        # (an end of it: a range is never walked)
        last = s.c * f(1, -1) > 0  # (the last element of an increasing range is its largest)
        return _multi([s.b if last else s.a, s.size() if last else 1])
    _no_structure(name, s)
    items = list(_iter(s))
    if not items:
        raise _arg_error(name, "Argument 1 is not non-empty")
    _no_made(name, items, one=True)
    _require_order(items, name)
    m = f(items, key=_matrix_sort_key(items))
    # (an indexed set has positions too)
    placed = isinstance(s, (MSeq, MRange)) or isinstance(s, MSet) and s.kind == "indexed"
    return _multi([m, items.index(m) + 1]) if placed else m


def _not_made(name, x, yet=(), ok=()):
    """For an intrinsic that doesn't take what the constructors make: Magma's error, or for the classes in yet, whose
    answer in Magma Sagebrush doesn't have, a refusal (ok: the classes it takes)."""
    if _MADE and isinstance(x, _MADE + (_MPolyQuotient,)) and not isinstance(x, ok):
        if isinstance(x, yet):
            raise MagmaError("%s of this argument is not supported yet" % name, "'%s'" % name)
        raise _bad_types(name, (x,))


def _no_made(name, args, one=False):
    """Max, Min and Sort of what the constructors make: Magma's error for abelian groups' elements; quotients', which it
    orders, are refused. one: args are the elements of one set or sequence."""
    if one and _POINTS and any(isinstance(x, _POINTS) for x in args):
        raise MagmaError("No comparison algorithm for sequence elts" if name == "Sort" else "Universe has no comparison algorithm",
                         "'%s'" % name, True)
    if _MADE and any(isinstance(x, _MADE) for x in args):
        if any(isinstance(x, _AbElt) for x in args):
            if one:
                raise MagmaError("No comparison algorithm for sequence elts" if name == "Sort" else "Universe has no comparison algorithm",
                                 "'%s'" % name, True)
            raise _bad_types(name, args)
        raise MagmaError("%s of these elements is not supported yet" % name, "'%s'" % name)


def _no_matrices(name, args):
    if any(isinstance(x, (_smat.Matrix, _MFFMat)) for x in args):
        raise _bad_types(name, args)


def _in_one_field(args):
    """The numbers args, a real among them, in the field they meet in, the
    real one of the least precision: Max(2, 1.5) is 2.000..., as Magma's."""
    if any(isinstance(x, MReal) for x in args) and all(isinstance(x, MReal) or _num(x) for x in args):
        p = min(x.prec for x in args if isinstance(x, MReal))
        return [MReal.of(x, p) for x in args]
    return args


def Max(*args):
    if len(args) == 1:
        return _extreme(args[0], max, "Max")
    _no_made("Max", args)
    _require_order(args, "Max")
    _no_matrices("Max", args)
    return max(_in_one_field(args))


def Min(*args):
    if len(args) == 1:
        return _extreme(args[0], min, "Min")
    _no_made("Min", args)
    _require_order(args, "Min")
    _no_matrices("Min", args)
    return min(_in_one_field(args))


def Maximum(s, *rest):
    if rest:
        _no_made("Maximum", (s,) + rest)
        _require_order((s,) + rest, "Maximum")
        return max(_in_one_field((s,) + rest))
    return _extreme(s, max, "Maximum")


def Minimum(s, *rest):
    if rest:
        _no_made("Minimum", (s,) + rest)
        _require_order((s,) + rest, "Minimum")
        return min(_in_one_field((s,) + rest))
    return _extreme(s, min, "Minimum")


def _poly_valuation(f, g):
    """Valuation(f, g) of polynomials over the integers or the rationals:
    the largest k with g^k dividing f in f's ring, as Magma's (checked
    against Magma 2.18): by a constant over the integers that of f's
    content, by 0 over the rationals 0; of 0 refused (Magma's is Infinity),
    by a unit refused (Magma's never returns), by 0 over the integers
    refused (Magma's is an internal error).  Of polynomials of two rings
    (one over the integers, one over the rationals) refused in words:
    Magma 2.18's results there aren't valuations (0 for any f over Z by a g
    over Q; for f over Q by g over Z, 0 for (x+1)^2 by t+1, 3 for x^3+x by
    t, or no answer at all), and a correct value would differ from it."""
    if f.is_zero():
        raise MagmaError("Valuation of 0 (Infinity in Magma) is not supported yet", "'Valuation'")
    over_zz = f.parent().base_ring() == _sp.ZZ
    if over_zz != (g.parent().base_ring() == _sp.ZZ):
        raise MagmaError("Valuation of polynomials over the integers and over the rationals together is not supported yet",
                         "'Valuation'")
    if g.is_zero():
        if over_zz:
            raise MagmaError("Valuation by 0 of a polynomial over the integers is not supported yet", "'Valuation'")
        return 0
    if g.degree() < 1 and (not over_zz or g.list()[0] in (1, -1)):
        raise MagmaError("Valuation by a unit is not supported yet (Magma's never returns)", "'Valuation'")
    Q = _sp.PolynomialRing_(_sp.QQ, "$.1")
    h, d = Q(f.list()), Q(g.list())
    k = 0
    while True:
        q, r = h.quo_rem(d)
        if not r.is_zero() or (over_zz and any(_Fraction(c).denominator != 1 for c in q.list())):
            return k
        h, k = q, k + 1


def Valuation(n, p=None):
    if isinstance(n, _MSeries) and p is None:
        return n.valuation()
    if p is None or isinstance(n, _MSeries):
        raise _bad_types("Valuation", (n,) if p is None else (n, p))
    if isinstance(n, MReal) or isinstance(p, (MReal, _Fraction)):
        raise _bad_types("Valuation", (n, p))
    if isinstance(p, _MFFPoly) or isinstance(n, _MFunRatElt):
        return _ratfun().valuation(n, p)
    if isinstance(n, _sp.Polynomial) and isinstance(p, _sp.Polynomial) and _zq_poly(n) and _zq_poly(p):
        return _poly_valuation(n, p)
    if isinstance(n, _sp.Polynomial) and _zq_poly(n) and not isinstance(p, _sp.Polynomial):
        # (a polynomial by a number: Magma's Bad argument types, Z!2 is
        # the polynomial; never a Python error)
        raise _bad_types("Valuation", (n, p))
    if isinstance(p, int) and not isinstance(p, bool):
        if p < 1:
            raise _arg_error("Valuation", "Argument 2 is not positive")
        if not _sa.is_prime(p):
            raise _arg_error("Valuation", "Argument 2 (%d) should be prime" % p)
    if n == 0:
        # (Magma's is Infinity, which Sagebrush doesn't have)
        raise MagmaError("Valuation of 0 (Infinity in Magma) is not supported yet", "'Valuation'")
    if isinstance(n, _Fraction) and not isinstance(n, int):
        v = _sa.valuation(n.numerator, p) - _sa.valuation(n.denominator, p)
    else:
        v = _sa.valuation(n, p)
    if isinstance(p, int) and not isinstance(p, bool) and isinstance(n, (int, _Fraction)) and not isinstance(n, bool):
        # (and the unit part n / p^v, Magma's second value: v, u :=
        # Valuation(12, 2) is 2, 3, and of 12/5 it is 2, 3/5; printed, the
        # valuation only)
        u = _Fraction(n) / _Fraction(p) ** v
        return _multi([v, _m_num(u) if isinstance(n, int) else _qelt(u)], show=1)
    return v


def _no_denominator(x):
    return _is_ff(x) or isinstance(x, (MReal, _MResElt, MSeq, MRange, MSet))


def Numerator(x):
    if isinstance(x, (_MFunRatElt, _MFFPoly, _sp.Polynomial)):
        return _ratfun().numerator(x)
    _not_made("Numerator", x)
    if isinstance(x, _MOrderElt):
        raise _bad_types("Numerator", (x,), _located("Numerator"))  # (Magma has none)
    if isinstance(x, _MNFElt):
        return x * Denominator(x)
    if isinstance(x, (_smat.Matrix, _MVector)) or _no_denominator(x):
        raise _bad_types("Numerator", (x,), _located("Numerator"))  # (Magma has none for matrices and vectors)
    return x.numerator if isinstance(x, _Fraction) else x


def Denominator(x):
    if isinstance(x, (_MFunRatElt, _MFFPoly, _sp.Polynomial)):
        return _ratfun().denominator(x)
    _not_made("Denominator", x)
    if _no_denominator(x):
        raise _bad_types("Denominator", (x,), _located("Denominator"))
    if isinstance(x, _MOrderFraction):
        return _coords_denominator(x.coords)  # (on the order's own basis)
    if isinstance(x, _MNFElt):
        # (the least common denominator of its coordinates on 1, a, a^2, ..,
        # as Magma's: 2 for (1 + a)/2 in Q(sqrt 5) too, integral or not)
        return _coords_denominator(_Fraction(c) for c in x.parent()._to_user(x._c))
    if isinstance(x, _smat.Matrix):
        return _coords_denominator(_Fraction(c) for row in x.rows() for c in row)
    if isinstance(x, _MVector):
        return _coords_denominator(_Fraction(c) for c in x)
    return x.denominator if isinstance(x, _Fraction) else 1


def _coords_denominator(cs):
    d = 1
    for c in cs:
        d = d * c.denominator // _math.gcd(d, c.denominator)
    return d


def _fun_factor_key(item):
    g, e = item
    try:
        cs = list(reversed(g.list()))
        return (g.degree(), tuple(int(c) if _is_ff(c) else _Fraction(c) for c in cs), e)
    except Exception:
        return (g.degree(), repr(g), e)


def _fun_pf_data(f):
    """Polynomial part and primary numerators."""
    F, v = f.F, f.v
    q, r = v.numerator().quo_rem(v.denominator())
    fac = [(g, int(e)) for g, e in v.denominator().factor()
           if hasattr(g, "degree") and g.degree() > 0]
    fac.sort(key=_fun_factor_key)
    primary = []
    powers = [g ** e for g, e in fac]
    for k, ((g, e), pk) in enumerate(zip(fac, powers)):
        other = F._backend_ring(1)
        for j, pj in enumerate(powers):
            if j != k:
                other = other * pj
        inv = _sfrac._inverse_mod(other % pk, pk)
        a = (r * inv) % pk
        primary.append((g, e, a))
    return q, primary


def _fun_z_term(F, g, e, n):
    """Clear a Q[x] term n/g^e into Magma's Z[x] presentation."""
    L = 1
    for c in list(g.list()) + list(n.list()):
        q = _Fraction(c)
        L = L * int(q.denominator) // _math.gcd(L, int(q.denominator))
    G = F._integer_ring([int(_Fraction(c) * L) for c in g.list()])
    N = F._integer_ring([int(_Fraction(c) * (L ** e)) for c in n.list()])
    return G, N


def _fun_term_out(F, g, e, n):
    if F._ground is _ZZ:
        G, N = _fun_z_term(F, g, e, n)
    else:
        G, N = F._poly_out(g), F._poly_out(n)
    return MTuple([G, e, N])


def PartialFractionDecomposition(f):
    if not isinstance(f, _MFunRatElt):
        raise _bad_types("PartialFractionDecomposition", (f,))
    q, primary = _fun_pf_data(f)
    out = []
    if q:
        one = f.F._backend_ring(1)
        out.append(_fun_term_out(f.F, one, 1, q))
    for g, e, a in primary:
        # g-adic digits: a/g^e = sum_j n_j/g^j, deg(n_j)<deg(g).
        digits = []
        h = a
        for j in range(e, 0, -1):
            h, n = h.quo_rem(g)
            digits.append((j, n))
        for j, n in reversed(digits):
            if n:
                out.append(_fun_term_out(f.F, g, j, n))
    return MSeq(out)


def SquarefreePartialFractionDecomposition(f):
    if not isinstance(f, _MFunRatElt):
        raise _bad_types("SquarefreePartialFractionDecomposition", (f,))
    q, primary = _fun_pf_data(f)
    out = []
    if q:
        out.append(_fun_term_out(f.F, f.F._backend_ring(1), 1, q))
    for e in sorted(set(e for _, e, _ in primary)):
        group = [(g, a) for g, ee, a in primary if ee == e]
        G = f.F._backend_ring(1)
        for g, _ in group:
            G = G * g
        # For factors of this exact denominator multiplicity, combine equal
        # g-adic layers.  Thus an exact-multiplicity-2 group contributes both
        # <G,1,...> and <G,2,...>, as Magma's squarefree decomposition does.
        layers = [f.F._backend_ring(0) for _ in range(e + 1)]
        for g, a in group:
            h = a
            for j in range(e, 0, -1):
                h, n = h.quo_rem(g)
                if n:
                    layers[j] = layers[j] + n * ((G // g) ** j)
        # Canonical base-G digits: reduce the numerator of G^-j modulo G
        # and carry its quotient into the next lower layer.
        for j in range(e, 1, -1):
            carry, layers[j] = layers[j].quo_rem(G)
            layers[j - 1] = layers[j - 1] + carry
        for j in range(1, e + 1):
            if layers[j]:
                out.append(_fun_term_out(f.F, G, j, layers[j]))
    return MSeq(out)


# (Intseq and Seqint are rewritten from public sources:
# Magma 2.18's printed answers; the two conversions by divide and conquer,
# R. P. Brent and P. Zimmermann, Modern Computer Arithmetic, section 1.7)

def Intseq(n, b=10, s=None):
    """The digits of n >= 0 in base b >= 2 (10 if not given), the least
    first, none for 0; with s, zeros after them up to s digits at least."""
    args = (n, b) if s is None else (n, b, s)
    if not all(_int(x) for x in args):
        raise _bad_types("Intseq", args)
    if n < 0:
        raise _arg_error("Intseq", "Argument 1 (%d) should be >= 0" % n)
    if b < 2:
        raise _arg_error("Intseq", "Argument 2 (%d) should be >= 2" % b)
    if s is not None and not 0 <= s < 2 ** 30:
        raise _arg_error("Intseq", "Argument 3 (%d) is not small and non-negative" % s)
    # (admitted before any digit is made: n has at least this many)
    if max(s or 0, (n.bit_length() - 1) // b.bit_length()) > _COLLECT_MAX:
        raise _collect_refusal()
    powers, p = [], b
    while p <= n:  # b, b^2, b^4, ...
        powers.append(p)
        if 2 * p.bit_length() - 1 > n.bit_length():
            break  # (the next square is above n)
        p *= p
    digits = [n]
    while powers:
        p, half = powers.pop(), []
        for x in digits:
            if x < p:
                half += (x, 0)
            else:
                q, r = divmod(x, p)
                half += (r, q)
        digits = half
    while digits and not digits[-1]:
        digits.pop()
    if len(digits) > _COLLECT_MAX:
        raise _collect_refusal()
    if s is not None and s > len(digits):
        digits.extend([0] * (s - len(digits)))
    return MSeq(digits, _ZZ)


def Seqint(s, b=None):
    """The integer whose digits in base b >= 2 (10 if not given) are s, the
    least first: each in 0 .. b - 1, or Magma's error, for the last that
    isn't."""
    args = (s,) if b is None else (s, b)
    if not isinstance(s, (MSeq, MRange)) or b is not None and not _int(b) or _ext_type(s) not in ("SeqEnum[RngIntElt]", "SeqEnum[Any]"):
        raise _bad_types("Seqint", args)
    if b is None:
        b = 10
    if b < 2:
        raise _arg_error("Seqint", "Argument 2 (%d) should be >= 2" % b)
    if isinstance(s, MRange) and s.size() > _COLLECT_MAX:
        raise _collect_refusal()
    x = list(s)
    for i in range(len(x), 0, -1):
        d = x[i - 1]
        if d is _UNDEF:
            raise _arg_error("Seqint", "Undefined sequence element")
        if not _int(d):
            raise _bad_types("Seqint", args)
        if not 0 <= d < b:
            raise _arg_error("Seqint", "Sequence digit %d should be >= 0 and < %d" % (i, b))
    while x and not x[-1]:
        x.pop()  # (zeros above the number's digits: they add nothing to it, and no power of b is needed for them)
    # (the result, the power beside it and the products being made)
    _poly_admit(len(x) * b.bit_length() // 2, "Seqint of %d digits" % len(x))
    while len(x) > 1:
        if len(x) % 2:
            x.append(0)
        x = [x[i] + x[i + 1] * b if x[i + 1] else x[i] for i in range(0, len(x), 2)]
        if len(x) > 1:
            b *= b
    return x[0] if x else 0


def ChineseRemainderTheorem(a, m):
    """The least x >= 0 with x = a[i] mod m[i] for each i, or -1 when the
    congruences have no common solution (Magma's answer then)."""
    a, m = list(a), list(m)
    if not a:
        raise _arg_error("ChineseRemainderTheorem", "Sequence argument 1 must be non-empty")
    if len(a) != len(m):
        raise _arg_error("ChineseRemainderTheorem", "Lengths of sequence arguments should be the same")
    if any(mi == 0 for mi in m):
        raise _arg_error("ChineseRemainderTheorem", "Element of second argument (moduli M) is zero")
    x, M = 0, 1
    for ai, mi in zip(a, m):
        mi = abs(mi)
        g = _math.gcd(M, mi)
        if (ai - x) % g:
            return -1
        t = ((ai - x) // g * pow(M // g, -1, mi // g)) % (mi // g) if mi // g > 1 else 0
        x, M = x + M * t, M // g * mi
        x %= M
    return x


CRT = ChineseRemainderTheorem


def IntegerToString(n, b=10):
    _not_made("IntegerToString", n)
    if not 2 <= b <= 36:
        raise MagmaError("Argument 2 (%d) should be in the range [2 .. 36]" % b, "'IntegerToString'")
    if b == 10:
        return str(n)
    digs = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    s, m = "", abs(n)
    while m:
        s = digs[m % b] + s
        m //= b
    return ("-" if n < 0 else "") + (s or "0")


def StringToInteger(s, b=10):
    if not 2 <= b <= 36:
        raise _arg_error("StringToInteger", "Argument 2 (%d) should be in the range [2 .. 36]" % b)
    # (Magma's form: whitespace around it and after the sign, but not
    # within the digits, and not Python's underscores, CORR-3BE-3)
    m = _re.fullmatch(r"\s*([+-]?)\s*([0-9A-Za-z]+)\s*", s)
    if not m or any(int(c, 36) >= b for c in m.group(2)):
        raise _arg_error("StringToInteger", 'String "%s" does not represent an number in base %d' % (s, b))
    return int(m.group(1) + m.group(2), b)


def sagebrush_figures(mode=None):
    """sagebrush_figures(mode): how figures are shown, in every language (Python's sagebrush.figures): "auto" (the
    default: an SVG, unless it would be over 1 MiB, then a PNG drawn at twice the size, said under it), "svg", "png"
    (drawn at twice the size, sharp on a high-density screen) or "both"; "reset", the default again.  Without an
    argument, the current one."""
    import _figures
    return _figures.figures(None if mode is None else str(mode))


def Sprint(x):
    return _sprint_str(x)


def Sprintf(fmt, *args):
    return _sprintf(fmt, *args, where="'Sprintf'", string=True)


# ------------------------------------------------------------------ finite fields

def _is_ff(x):
    """An element of a finite field (lib/_sage_ff.py)."""
    if isinstance(x, _FFElt):
        return True
    return isinstance(x, _FFMod) and getattr(x.parent(), "_prime", False)


_FF = {}  # id(_sage_ff field) -> its _MFinField

# Magma prints the nonzero elements of a field with at most this many
# elements as powers of its generator, and of larger fields as polynomials
# in it (checked against Magma: GF(2^20) and GF(1021^2) by powers,
# GF(1031^2) and GF(3^13) by polynomials).
_FF_POWERS_MAX = 2 ** 20
# (a cold search for the Conway polynomial of GF(p^n) by GF(q) is bounded by
# the shared _sage_ff.CONWAY_WORK, as in Sage mode)
# GF(q) and GF(p, n) of more bits are refused before any work on q (its
# power, its prime-power test, its tables) (HARD-581-1)
_FF_BITS = 1024


class _MFinField:
    """GF(q) in Magma mode: Magma's names, printing, iteration and
    coercions over the field of lib/_sage_ff.py, which does the arithmetic.
    Like Magma's, GF(q) is one object: naming its generator (F<w> := GF(9))
    names it everywhere.  From Magma's documentation (Finite Fields) and
    checked against Magma."""

    def __init__(self, K, tower_base=None):
        self.K, self.tower_base = K, tower_base
        self.explicit = tower_base is not None and tower_base.n == 1
        self.q, self.p, self.n = int(K.order()), int(K.characteristic()), int(K.degree())
        self.name = None  # the generator's name, once assigned
        self.tower_image = self.tower_gen = None
        # (whether the generator is Magma's own choice over a field given by a polynomial: it follows no rule that
        # Magma documents, MinimalPolynomial(E.1, F) of ext< F | 3 > for F = ext< GF(3) | x^2+1 > is $.1^3 + $.1 + F.1 + 2)
        self.free = tower_base is not None and tower_base.n > 1 and (tower_base.explicit or tower_base.free)
        # (a root of the defining polynomial prints by powers where it generates the multiplicative group, as Magma's)
        self.print_powers = tower_base is None or (self.explicit and self.q <= _FF_POWERS_MAX
                                                   and int(K.gen().multiplicative_order()) == self.q - 1)
        if tower_base is not None and not self.explicit:
            work = [_ffsub.WORK]
            if self.q <= _ffsub.EMBED_MAX:
                self.tower_image = _ffmore()._ff_tower_image(tower_base, K, work)
            if tower_base.explicit:
                self.tower_gen = _ffmore()._ff_tower_generator(tower_base, K, self.tower_image, work)
                if self.tower_image is not None and _ffsub.conway_ok(tower_base.K):
                    tower_base.print_powers = True
                    self.print_powers = self.tower_gen is None

    def __repr__(self):
        return "Finite field of size %d" % self.p if self.n == 1 else "Finite field of size %d^%d" % (self.p, self.n)

    def _gen_name(self):
        if self.name is not None:
            return self.name
        v = _global_name(self)
        return "%s.1" % v if v is not None else "$.1"

    def _require_basis(self, where):
        if not self.explicit:
            self._require_conway(where)

    def _require_conway(self, where):
        # A private quadratic basis is unknown to the caller. An explicit
        # root is known, but need not generate the multiplicative group.
        # (GF(4) has one polynomial of degree 2, and either root generates it.)
        if self.q != 4 and (self.free or not _ffsub.conway_ok(self.K)):
            raise MagmaError("the choice of generator for this field is not supported yet", where)

    def _magma_names(self, names):
        if names:
            self._require_basis("'AssignNames'")
            self.name = names[0]

    def _magma_gen(self, i):
        if i != 1:
            raise MagmaError("Bad argument types", "'.'")
        self._require_basis("'.'")
        return self.K.gen() if self.tower_gen is None else self.tower_gen

    def _magma_card(self):
        return self.q

    def _magma_degree(self):
        return self.n

    def _magma_contains(self, x):
        # x in F by value, as Magma (CORR-581-3): an integer; an element of
        # F, or of its prime field; F's element lying in the prime field P
        # (x^p = x) for x in P
        if isinstance(x, bool):
            raise MagmaError("Bad argument types", "'in'")
        if isinstance(x, int):
            return True
        if _is_ff(x):
            Kx = _ffwrap(x.parent())
            if x.parent() is self.K:
                return True
            _check_ff_presentation(Kx, self, "in")
            if Kx.p != self.p or _ff_unrelated(Kx, self):
                raise MagmaError("Arguments have no covering structure", "'in'")
            if Kx.n == 1 or self.n % Kx.n == 0:
                return True  # (x's field lies in F)
            if self.n == 1:
                return _ffsub.prime_value(x) is not None
            if Kx.n % self.n == 0:
                # (F lies in x's field: by value; fields neither in the
                # other: false, even for 0 or 1, as Magma)
                return _ff_in_sub(x, self, [_ffsub.WORK], _ff_refuse("membership", Kx, self, "'in'"))
            return False
        if isinstance(x, (_Fraction, MReal)):
            raise MagmaError("Bad argument types", "'in'")
        raise MagmaError("membership of a %s in a finite field is not supported yet" % _type_of(x), "'in'")

    def _magma_coerce(self, x, paid=None):
        if isinstance(x, _MFunRatElt):
            return _ratfun().into_finite_field(self, x)
        if _zq_poly(x):
            if len(x._c) > 1:
                raise MagmaError("Illegal coercion\nLHS: FldFin\nRHS: RngUPolElt", "'!'", False)
            x = _m_num(x._c[0]) if x._c else 0
        if _is_ff(x):
            if x.parent() is self.K:
                return x
            y = _ff_into(self, x, paid)
            if y is None:
                raise MagmaError("No embedding known into LHS field\nLHS: FldFin\nRHS: FldFinElt", "'!'", False)
            return y
        if isinstance(x, bool):
            raise MagmaError("Illegal coercion\nLHS: FldFin\nRHS: BoolElt", "'!'", False)
        if isinstance(x, int):
            return self.K(x)
        if isinstance(x, _MResElt) and x.R.m % self.p == 0:
            return self.K(x.v)  # (from Z/mZ where p divides m: the representative modulo p, as Magma's)
        if isinstance(x, _Fraction):
            if x.denominator % self.p == 0:
                raise MagmaError("Illegal coercion")
            return self.K(x.numerator) / self.K(x.denominator)
        if isinstance(x, (MSeq, MRange)):
            # (CORR-581-4) the coefficients on the power basis (Eltseq):
            # integers or the prime field's elements; a sequence of F's own
            # (or other fields') elements lifts only one; Magma's words else
            v, rhs = list(x), "[%s]" % _elt_type(x)
            # (a declared universe other than the integers or a prime field
            # of p: Magma's words, not its items' (CORR-A6D-1))
            u = getattr(x, "universe", None)
            if u is not None and u is not _ZZ and not (isinstance(u, _MFinField) and (u.n == 1 and u.p == self.p or u is self)):
                raise MagmaError("Illegal coercion\nLHS: FldFin\nRHS: %s" % rhs, "'!'", False)
            coeff = lambda c: (isinstance(c, int) and not isinstance(c, bool)) or (_is_ff(c) and _ffwrap(c.parent()).n == 1 and _ffwrap(c.parent()).p == self.p)
            if v and all(coeff(c) for c in v) and (self.n > 1 or len(v) == 1):
                if len(v) == self.n or self.n == 1:
                    if self.n > 1 and not any(int(c) % self.p for c in v[1:]):
                        return self.K(int(v[0]))
                    self._require_basis("'!'")
                    return sum((self.K(int(c)) * self._magma_gen(1) ** i for i, c in enumerate(v)), self.K(0))
                raise MagmaError("coercion of a sequence of %d coefficients into a field of degree %d is not supported yet" % (len(v), self.n), "'!'", False)
            if v and any(_is_ff(c) for c in v) and all(_is_ff(c) or (isinstance(c, int) and not isinstance(c, bool)) for c in v):
                # (a sequence of finite fields' elements, integers among them:
                # its universe a finite field)
                if len(v) != 1:
                    raise MagmaError("Sequence must have length 1 to lift into this finite field\nLHS: FldFin\nRHS: [FldFinElt]", "'!'", False)
                if _is_ff(v[0]) and _ffwrap(v[0].parent()).n > self.n:
                    # (an element of a larger field goes in by itself, not from a sequence)
                    raise MagmaError("Illegal coercion\nLHS: FldFin\nRHS: %s" % rhs, "'!'", False)
                return self._magma_coerce(v[0], paid)
            raise MagmaError("Illegal coercion\nLHS: FldFin\nRHS: %s" % rhs, "'!'", False)
        if isinstance(x, _MFFPoly):
            raise MagmaError("Illegal coercion\nLHS: FldFin\nRHS: RngUPolElt", "'!'", False)
        raise MagmaError("Illegal coercion", "'!'", False)

    def __iter__(self):
        # Magma's order: 0, 1, ..., p - 1 for a prime field; else 1, w,
        # w^2, ..., w^(q-2) and then 0
        if self.n == 1:
            # (lazily: the first elements without all p (HARD-581-2))
            return (self.K(i) for i in range(self.p))
        self._require_conway("'in'")
        def powers():
            g, x = self.K.gen(), self.K(1)
            for _ in range(self.q - 1):
                yield x
                x = x * g
            yield self.K(0)
        return powers()


# (the universes whose sequences hold no containers: _writable_in doesn't look into them)
_PLAIN_UNIVERSES = (_IntegerRing, _RationalField, RealField_, _MFinField)


def _ffwrap(K, tower_base=None):
    w = _FF.get(id(K))
    if w is None:
        w = _FF[id(K)] = _MFinField(K, tower_base)
    return w


# Subfields and common fields (design/plan-finite-fields F1): the math, its
# budgets and the one image cache are shared with Sage mode in
# lib/_sage_ffsub.py (William's rule: nothing nontrivial Magma-only); here
# only Magma's words and its field objects (_MFinField, whose K is the
# shared field).


def _ff_refuse(what, A, B, where, pos=None):
    """The refusal (a function making it) for subfield work past F1's
    bounds: fields of more than EMBED_MAX elements (ff.embed_max), or the work."""
    if A is not B and (A.tower_base is not None or B.tower_base is not None) and min(A.n, B.n) > 1:
        return lambda: _FFRefusal("%s between these field presentations is not supported yet" % what, where, where != "'!'", pos)
    return lambda: _FFRefusal("%s of elements of %s and %s is not supported yet (subfields are computed here only in fields of at most %s elements%s)" % (what, _ff_desc(A), _ff_desc(B), _ffsub.embed_max_text(), _ffsub.work_clause()), where, where != "'!'", pos)


def _ff_desc(W):
    return "GF(%d)" % W.p if W.n == 1 else "GF(%d^%d)" % (W.p, W.n)


def _ff_cover(Ws, refuse):
    # _ff_check has already established that any explicit root is an ancestor.
    return _ffsub.cover([W.K for W in Ws if not W.explicit], refuse)


def _ff_tower_image_for(U, S, refuse):
    if not S.explicit:
        return None
    if U.tower_image is None:
        raise refuse()
    return U.tower_image


def _ff_up(x, U, budget, refuse):
    S = _ffwrap(x.parent())
    if S is not U and S.explicit:
        img = _ff_tower_image_for(U, S, refuse)
        return _ffsub.apply(x, U.K, img, budget, refuse)
    return _ffsub.up(x, U.K, budget, refuse)


def _ff_down(x, S, budget, refuse):
    img = _ff_tower_image_for(_ffwrap(x.parent()), S, refuse)
    return _ffsub.down(x, S.K, budget, refuse, img)


def _ff_tower_coordinates(x, S, budget, refuse):
    U = _ffwrap(x.parent())
    img = _ff_tower_image_for(U, S, refuse)
    return _ffsub.coordinates(x, S.K, budget, refuse, img, U.tower_gen)


def _ff_in_sub(x, S, budget, refuse):
    if S.explicit:
        return _ff_down(x, S, budget, refuse) is not None
    return _ffsub.in_sub(x, S.K, budget, refuse)


def _ff_promote(xs, what, where, pos=None):
    """xs with their finite fields' elements put into the smallest field
    containing them all, and that field (_ffsub.promote: one budget,
    admitted whole first), refused in Magma's words."""
    Ws = list({id(x.parent()): _ffwrap(x.parent()) for x in xs if _is_ff(x)}.values())
    refuse = _ff_refuse(what, Ws[0], Ws[1] if len(Ws) > 1 else Ws[0], where, pos)
    clash = _ff_conflict(Ws)
    if clash:
        raise _ff_refuse(what, clash[0], clash[1], where, pos)()
    U = max(Ws, key=lambda W: W.n)
    if U.tower_base is not None and any(W.explicit and W is not U for W in Ws):
        paid = _ff_collection_budget(U, xs, where)
        return [_ff_into(U, x, paid, where) if _is_ff(x) else x for x in xs], U
    out, U = _ffsub.promote(xs, refuse)
    return out, _ffwrap(U)


def _quadratic_field(p):
    """Outside the Conway search, use X^2 - d for a nonsquare d.
    Euler's criterion certifies irreducibility without factoring p^2 - 1."""
    e, d = (p - 1) // 2, 2
    budget = [_ffsub.WORK]
    cost = _ffsub.prime_pow_cost(e, p)
    refuse = lambda: MagmaError("finding a quadratic nonresidue in this field is not supported yet (work)", "'GF'")
    while True:
        _ffsub.charge(budget, cost, refuse)
        if pow(d, e, p) == p - 1:
            return _sff.GF(p * p, "z2", modulus=[-d, 0, 1])
        d += 1


def _ff_size(p, n, where):
    # Test the lower bound on the size before computing p^n.
    if n <= _FF_BITS and n * (p.bit_length() - 1) < _FF_BITS:
        q = p ** n
        if q.bit_length() <= _FF_BITS:
            return q
    raise MagmaError("GF of a field of more than %d bits is not supported yet" % _FF_BITS, where)


def GF(q, n=None):
    """GF(q) or GF(p, n): the finite field with q = p^n elements, using
    the Conway polynomial when available."""
    _gf_args("GF", q, n)
    q = _coerce_int(q)
    if n is None and q < 2:
        raise _arg_error("GF", "Argument 1 (%d) should be >= 2" % q)
    if n is not None:
        # GF(p, n): a prime, and a degree of at least 1 (CORR-581-1)
        n = _coerce_int(n)
        # (the base's size first: no primality test of a huge one (HARD-E6A-1))
        if q.bit_length() > _FF_BITS:
            raise MagmaError("GF of a field of more than %d bits is not supported yet" % _FF_BITS, "'GF'")
        if not _sa.is_prime(q):
            raise MagmaError("Argument 1 (%d) should be prime" % q, "'GF'")
        if n < 1:
            raise MagmaError("Argument 2 (%d) should be >= 1" % n, "'GF'")
        pn = (q, n)
        q = _ff_size(q, n, "'GF'")
    else:
        if q.bit_length() > _FF_BITS:
            raise MagmaError("GF of a field of more than %d bits is not supported yet" % _FF_BITS, "'GF'")
        pn = _sff._is_prime_power(q)
        if pn is None:
            raise MagmaError("Argument 1 (%d) is not a prime power" % q, "'GF'")
    try:
        if pn[1] > 1:
            # (the cold search's work bounded by CONWAY_WORK, before GF(q)
            # is made; a cache hit is free); past 10^7 no search, Magma's
            # own quadratic fields or a refusal (below)
            if q > 10 ** 7:
                raise NotImplementedError
            _sff._conway(pn[0], pn[1])
        K = _sff.GF(q)
    except _sff.ConwayBudgetExceeded:
        raise MagmaError("GF(%d): the search for its Conway polynomial is beyond the work allowed here, and is not supported yet" % q, "'GF'")
    except NotImplementedError:
        if pn[1] != 2:
            raise MagmaError("GF(%d): the defining polynomial of this field is not supported yet" % q, "'GF'")
        K = _quadratic_field(pn[0])
    return _ffwrap(K)


def _gf_args(name, q, n):
    # (a finite field's element is no size, even one of its prime field, as
    # Magma: Bad argument types, its types listed, at the call of the name
    # used)
    if _is_ff(q) or _is_ff(n):
        raise _bad_types(name, (q,) if n is None else (q, n), _located(name))


def FiniteField(q, n=None):
    """FiniteField(q) or FiniteField(p, n): GF(q), GF(p, n)."""
    _gf_args("FiniteField", q, n)
    return GF(q) if n is None else GF(q, n)


def GaloisField(q, n=None):
    """GaloisField(q) or GaloisField(p, n): GF(q), GF(p, n)."""
    _gf_args("GaloisField", q, n)
    return GF(q) if n is None else GF(q, n)




def _ff_str(x):
    """A finite field element as Magma prints it: an integer in a prime
    field; else 0, an element of the prime field as an integer, a power of
    the generator (fields of at most 2^20 elements), or a polynomial in
    it."""
    F = _ffwrap(x.parent())
    if F.n == 1:
        return str(int(x))
    c = [int(a) for a in x.list()]
    if not any(c[1:]):
        return str(c[0])
    F._require_basis("'Sprint'")
    name = F._gen_name()
    if F.tower_base is not None and not F.explicit and not F.print_powers:
        if x == F._magma_gen(1):
            return name
        c = _ff_tower_coordinates(x, F.tower_base, [_ffsub.WORK], _ff_work("Sprint", x))
        return _ff_poly_terms(c, name)
    if F.q <= _FF_POWERS_MAX and F.print_powers:
        k = int(x.log(F.K.gen()))
        return name if k == 1 else "%s^%d" % (name, k)
    terms = []
    for i in range(len(c) - 1, -1, -1):
        if c[i]:
            mon = "1" if i == 0 else name if i == 1 else "%s^%d" % (name, i)
            terms.append(mon if c[i] == 1 and i else ("%d" % c[i] if i == 0 else "%d*%s" % (c[i], mon)))
    return " + ".join(terms)


def _ff_field(x, what):
    if isinstance(x, _MFinField):
        return x
    raise MagmaError("Bad argument types", "'%s'" % what)


def Characteristic(F):
    """The characteristic of a ring."""
    if isinstance(F, _MSeriesRing):
        return Characteristic(F.base)
    if isinstance(F, _MPolyQuotient):
        return F.characteristic()
    if isinstance(F, _sfrac.PrincipalIdeal):
        return 0
    if isinstance(F, _MFunRat):
        return F._char
    if isinstance(F, _MFinField):
        return F.p
    if isinstance(F, _MResRing):
        return F.m
    if isinstance(F, _MFFPolyRing):
        return F.F.p
    if F is _ZZ or F is _QQ:
        return 0
    raise MagmaError("Bad argument types", "'Characteristic'")


def PrimitiveElement(F):
    """A generator of the multiplicative group of a finite field (for
    GF(p^n): its generator, a root of the Conway polynomial)."""
    F = _ff_field(F, "PrimitiveElement")
    F._require_conway("'PrimitiveElement'")
    return F.K.multiplicative_generator()


def Order(x):
    """The multiplicative order of a nonzero finite field element."""
    if _is_ff(x):
        if not x:
            raise _arg_error("Order", "Can not take order of zero element")
        return int(x.multiplicative_order())
    if isinstance(x, _AbGroup):
        return x._magma_card()
    if isinstance(x, _AbElt):
        return _math.lcm(*(d // _math.gcd(c, d) for c, d in zip(x.v, x.A.invs)))
    if isinstance(x, _MResElt):
        return x._magma_order()
    if isinstance(x, _MPerm):
        return x._order()
    if isinstance(x, _ECPointQ):
        # (a point of finite order over the rationals has order 12 at most: Mazur)
        return next((n for n in range(1, 13) if not n * x), 0)
    if isinstance(x, (_MSymGroup, _MDihedralGroup)) or _is_perm_group(x):
        return x._magma_card()  # (a group's order, #G)
    if getattr(type(x), "_lazy_magma_type", None) == "CrvEll":
        return x._magma_card()  # (an elliptic curve over GF(q): its order, #E)
    if isinstance(x, (MSeq, MRange, MSet, MTuple, MMap)):
        raise _bad_types("Order", (x,), _call_pos("Order"))
    raise MagmaError("Order of this argument is not supported yet", "'Order'")


def IsPrimitive(x):
    """Whether a finite field element generates the multiplicative group."""
    if _is_ff(x):
        return bool(x) and int(x.multiplicative_order()) == int(x.parent().order()) - 1
    raise MagmaError("IsPrimitive of this argument is not supported yet", "'IsPrimitive'")


# ------------------------------------------------------------------ sequences and sets

# Intrinsic procedures are functions here: Append(S, x) returns the new
# sequence, and the statement Append(~S, x) assigns it back to S.

def Append(s, x):
    if isinstance(s, MSet):
        # (not for a set, an indexed set or a multiset, Magma's Include is: it became a sequence here)
        raise _bad_types("Append", (s, x), _located("Append"))
    if isinstance(s, MList):
        # (a list has no universe: any value goes in, as Magma's)
        t = _own(s)
        t.append(_put(x))
        return t
    if type(s) is MTuple:
        # (a tuple stays a tuple, of the product with x's parent as one more factor: any value goes in, as Magma's)
        return MTuple(tuple(s) + (_put(x),))
    return _fact_settle(_append(s, x, lambda s: _own(s) if isinstance(s, MSeq) else _as_seq(s)))


def _to_append(s, x):
    """x converted into the universe of the sequence s, for Append."""
    try:
        return _put(_lift("Append", s, x, "Cannot coerce element into the universe"))
    except MagmaError as e:
        if e.pos is None and e.where == "'Append'":
            e.pos = _call_pos("Append")
        raise


def _append(s, x, copy):
    """x put at the end of copy(s), s a sequence: converted into its universe first, so that one that doesn't go in leaves s
    as it was."""
    x = _to_append(s, x)
    s = copy(s)
    if type(s) is MSeq:
        s._kinds = None
    was = _rows_level(s)
    s.append(x)
    _settle(s)
    _row_written(s, -1, was)
    return s


def _append_part(s, x):
    """Append(~S[1], x), Append(~r`a, x): s is the part.  Written into in place (_part) when s says its universe already and x, one value,
    leaves it as it is; else a new sequence, which S takes as any other value."""
    if type(s) is MSeq and len(s) and not isinstance(x, (MSeq, MRange, MSet, MTuple, MList, MRec)):
        U = _fixed_universe(s)
        if U is not None or type(x) is str and type(s[0]) is str:
            x = _to_append(s, x)
            s = _part(s)
            s._kinds = None
            return _Kept(s, [x])
    elif type(s) is MList:
        return _Kept(_part(s), [_put(x)])
    return Append(s, x)


def _into(x, d, ring):
    """x converted into the parent d (of ring, the universe or a sample
    element's parent), as Include and Exclude need: Magma's coercion, by
    value (3/4 doesn't go into the integers, 2/1 does); _NOCOERCE if not."""
    if _desc(x) != d and d != ("Str",):
        x = _rational(x)  # a rational element of a number field goes in by value
    dx = _desc(x)
    if dx is None:
        return _NOCOERCE
    t = d[0]
    num = isinstance(x, (int, _Fraction)) and not isinstance(x, bool)
    if t == "Z" and isinstance(x, MReal):
        # (the integer a real is, exactly: 1.0 and 2.0^100, not 1 + 2^-50)
        if not x.m:
            return 0
        if x.e >= 0:
            return x.m << x.e
        low = (x.m & -x.m).bit_length() - 1  # (the zero bits at the end)
        return x.m >> -x.e if low >= -x.e else _NOCOERCE
    if t == "Z":
        return int(x) if num and _Fraction(x).denominator == 1 else _NOCOERCE
    if t == "Q":
        return _qelt(x) if num else _NOCOERCE
    if t == "R":
        # (at the field's precision: [RealField(10) | 1/3] holds a real of
        # 10 digits, never the default 30, the correctness review on de17ca12)
        prec = ring.prec if isinstance(ring, RealField_) else None
        return MReal.of(x, prec) if num or isinstance(x, MReal) else _NOCOERCE
    if t in ("ZX", "QX"):
        if num:
            if t == "ZX" and _Fraction(x).denominator != 1:
                return _NOCOERCE
            # (a constant of the ring, as Magma's: 2 put in a sequence over
            # Q[x] is a polynomial, and S[1] div 3 is 2/3, never 0)
            # (without the ring to build it in: refused, never the number)
            return ring(x) if isinstance(ring, _sp.PolynomialRing_) else _NOCOERCE
        if isinstance(x, _sp.Polynomial) and dx[0] in ("ZX", "QX"):
            c = [_m_num(v) for v in x.list()]
            if t == "ZX" and any(_Fraction(v).denominator != 1 for v in c):
                return _NOCOERCE
            return ring(c) if ring is not None and hasattr(ring, "gen") else x
        return _NOCOERCE
    if t == "NF":
        if num:
            # (an element of the field, as Magma's: 2 in [K | 2] is a
            # FldNumElt, never an integer, the correctness review WA-012)
            # (without the field to build it in: refused, never the number)
            return ring(_qelt(x)) if isinstance(ring, _NFField) else _NOCOERCE
        if dx == d and isinstance(x, (_MOrderElt, _MOrderFraction)):
            return x.parent()._magma_coerce(x)
        return x if dx == d else _NOCOERCE
    if t == "Mat":
        n, m, base = d[1], d[2], d[3]
        if dx[0] == "Mat":
            if (dx[1], dx[2]) != (n, m):
                return _NOCOERCE
            if dx[3] == base:
                return x
            if dx[3] == "Z":
                return x.change_ring(_sp.QQ) if base == "Q" else x
            if _smat._is_sr(x._base):
                # (of residues: the integers 0 .. m - 1; of real numbers: refused)
                return _matalg().lifted(x) if base == "Z" and _matalg().residues_of(x) is not None else _NOCOERCE
            # rational entries go into the integers when they are integers
            rows = [[_m_num(v) for v in r] for r in x.rows()]
            if all(_Fraction(v).denominator == 1 for r in rows for v in r):
                return x.change_ring(_sp.ZZ)
            return _NOCOERCE
        if num and n == m and (base == "Q" or _Fraction(x).denominator == 1):
            return _smat.identity_matrix(_sp.QQ if base == "Q" else _sp.ZZ, n) * x
        return _NOCOERCE
    if t == "Str":
        if isinstance(x, str):
            return x
        return "" if type(x) is int and x == 1 else _NOCOERCE
    return x if dx == d else _NOCOERCE


class _Refused(Exception):
    """A value _like refused, for callers with their own error."""


def _coordinates_into(name, s, R, x, cannot):
    """The sequence x as the element of R (the integers, the rationals or a finite field) that R!x is, for Include(s, x)
    and Exclude(s, x): [3] is the integer 3, [1, 2] over GF(25) is 1 + 2*w.  Magma's error for one that is none, and
    for a set or a tuple x."""
    words, y = "Illegal coercion", _NOCOERCE
    if isinstance(x, (MSeq, MRange)):
        x = _as_seq(x) if isinstance(x, MRange) and x.size() < _COLLECT_MAX else x
        if isinstance(x, MSeq) and not x and isinstance(R, _MFinField) and (
                x.universe is _ZZ or isinstance(x.universe, _MFinField) and x.universe.p == R.p and R.n % x.universe.n == 0):
            return R.K(0)  # (no coordinates: all are 0)
        if isinstance(x, MSeq) and len(x) not in (1, 2) and R is _QQ and all(_num(c) or isinstance(c, MReal) for c in x):
            words = "Sequence must have length 2 to lift into this field"
        if isinstance(x, MSeq) and isinstance(R, _MFinField) and x and (
                all(type(c) is int for c in x) or all(_is_ff(c) and _ffwrap(c.parent()).n == 1 and _ffwrap(c.parent()).p == R.p for c in x)):
            if len(x) == 1:
                return R.K(int(x[0]))
            if len(x) > R.n:
                words, x = "Sequence must have length %d to lift into this finite field" % R.n, "a"
        try:
            y = _ring_into(R, x)
        except MagmaError as e:
            words = str(e).split("\n", 1)[0]
            if "not supported yet" in words:
                raise
    if y is not _NOCOERCE and y is not None:
        return y
    if isinstance(s, MSet):
        raise MagmaError(words, "'%s'" % name, False)
    raise MagmaError(cannot, "'%s'" % name)


def _lift(name, s, x, cannot="Cannot lift element into sequence"):
    """x converted into the universe of s, for Include, Exclude, Append and
    Insert (the declared universe, else that of an element); Magma's
    errors if not."""
    _no_poly_seq(name, s, x)
    if isinstance(x, _AssocBase) and isinstance(s, MSeq) and isinstance(_first_defined(s), _AssocBase):
        return x  # (arrays of any indexes)
    u = getattr(s, "universe", None)
    if u is None:
        u = _points_space(s)
    if isinstance(u, _ECurveQ):
        u = _points_of(u)
    if getattr(u, "_collects", False):
        try:
            return u._magma_coerce(x)
        except MagmaError as e:
            if "supported" in str(e):
                raise
            if name in ("Include", "Exclude") or isinstance(s, MSet) and name in ("Index", "Position"):
                raise MagmaError("Illegal coercion", "'%s'" % name, False, _located(name))
            raise MagmaError(cannot, "'%s'" % name)
    if isinstance(s, MSeq) and isinstance(s.universe, _MMRing) and name in ("Append", "Insert", "Include"):
        s.universe.admit_length(len(s) + 1)
    if _groups_in(s):
        _groups().universe(s)  # (declared from here on, when only its elements said it)
    if isinstance(getattr(s, "universe", None), (MSet, MSeq, MRange)):
        # ({U | 1}, U a set or a sequence: x as the element of U it is)
        U = s.universe
        y = _member_of(U, x)
        if y is not _NOCOERCE:
            return y
        if not isinstance(s, MSet):
            raise MagmaError(cannot, "'%s'" % name)
        _lift(name, _as_set(U), x)  # (the error of an x that doesn't go into U's own universe first, as Magma's)
        raise MagmaError("Object is not in the %s" % ("set" if isinstance(U, MSet) else "sequence"), "'%s'" % name, False)
    if _is_point(x) and (len(s) or _fixed_universe(s) is not None):
        # (a point beside elements of another kind)
        into_set = isinstance(s, MSet) and name in ("Include", "Exclude")
        raise MagmaError("Illegal coercion" if into_set else cannot, "'%s'" % name, not into_set)
    if getattr(x, "_lazy_magma_type", None) == "AlgChtrElt" and len(s):
        # (a character belongs beside the characters of its own group)
        y = _first_defined(s) if isinstance(s, MSeq) else s.first()
        if getattr(y, "_lazy_magma_type", None) == "AlgChtrElt" and x.chi.domain() == y.chi.domain():
            return x
        raise MagmaError(cannot, "'%s'" % name)
    w = _universe(s, True)
    if name in ("Include", "Exclude") and isinstance(x, (MSeq, MRange, MTuple, MSet)):
        R = getattr(s, "universe", None) if w is None or isinstance(getattr(s, "universe", None), _MFinField) else w[1] if w[0] == "struct" else _ZZ if type(w[1]) is int else _QQ if isinstance(w[1], _Fraction) else (
            _ffwrap(w[1].parent()) if _is_ff(w[1]) else None)
        if R is _ZZ or R is _QQ or isinstance(R, _MFinField):
            return _coordinates_into(name, s, R, x, cannot)
    if isinstance(getattr(s, "universe", None), (_MFinField, _MFFPolyRing, _MMRing, _MResRing, _MPairUniverse, _MFunRat, _AbGroup, _MPolyQuotient, _MCoeffPolyRing)) or _is_perm_group(getattr(s, "universe", None)):
        # (declared, and known to _coerce_struct: Integers(5) too, so that 7
        # appended is 2, never 7, CORR-3FA-1)
        w = ("struct", s.universe)
    if w is None:
        if _over_residues(_fixed_universe(s)):
            y = _matalg().into_space(_fixed_universe(s), x)
            if y is _NOCOERCE:
                raise MagmaError("Illegal coercion" if name in ("Include", "Exclude") else cannot, "'%s'" % name)
            return y
        # An empty selection has no sample for _ffm_like, but keeps its space.
        u = _fixed_universe(s)
        if isinstance(u, _MFFMatSpace):
            return _matrix_coerce(u, x)
        return x
    if w[0] == "struct":
        if isinstance(w[1], (_MVectorSpace, _MSubspace)) and name in ("Append", "Insert", "Include"):
            _vspace_admit(w[1], len(s) + 1, "'%s'" % name)  # (the collection it grows into)
        if isinstance(x, _MFFMat) and isinstance(w[1], _smat.MatrixSpace_):
            y = _matalg()._by_value(x, w[1])
            y = y if isinstance(y, _smat.Matrix) else _NOCOERCE
        else:
            y = _more().coeff_lift(w[1], x) if isinstance(w[1], _MCoeffPolyRing) else _coerce_struct(x, w[1])
        if y is None:
            y = _into(x, ("?",), w[1])
    else:
        e = _telling(s, w[1], x)
        if isinstance(e, MRec):
            if name in ("Append", "Insert"):
                if isinstance(x, MRec):
                    return x
                raise MagmaError(cannot, "'%s'" % name)
            raise MagmaError("No equality algorithm for sequence elements", "'%s'" % name)
        if isinstance(s, MSeq) and not len(s) and _row_depth(e) == 0:
            # the universe of a sequence emptied of [] takes anything
            if isinstance(x, MRec) and name in ("Include", "Exclude"):
                raise MagmaError("No equality algorithm for sequence elements", "'%s'" % name)
            return x
        de = _desc(e)
        if isinstance(x, _MFFMat) and isinstance(e, _smat.Matrix):
            y = _matalg()._by_value(x, Parent(e))
            y = y if isinstance(y, _smat.Matrix) else _NOCOERCE
        elif type(x) is int and not x and isinstance(e, _smat.Matrix) and (isinstance(e, _MModMat) or not e.is_square()):
            y = e * 0
        elif isinstance(e, _MFFMat) and not e.is_algebra() and (_num(x) or _is_ff(x)):
            # (the integer 0 alone goes into a module of matrices, as Magma's)
            y = _ffm_new(e.F, [[e.F.K(0)] * e.ncols() for _ in range(e.nrows())]) if type(x) is int and not x else _NOCOERCE
            y = y if y is _NOCOERCE else _ffm_like(e, y)
        elif isinstance(e, _MCoeffPoly):
            y = _more().coeff_lift(e.R, x)
        elif isinstance(e, _smat.Matrix) and (y := _matalg().beside_element(e, x)) is not None:
            pass
        elif _is_ff(e) or isinstance(e, (_MOrderElt, _MOrderFraction, _MFFPoly, _MFunRatElt, _MResElt, _AbElt, _sfrac.QuotientElement, _MVector) + _FFLIN) or (_is_ff(x) and de in (("Z",), ("Q",))):
            # Coerce to the sample element's parent, as for a declared universe.
            y = _elt_into(x, e)
            if y is None:
                y = _NOCOERCE
        elif de is not None:
            y = _into(x, de, _elt_ring(e))
        else:
            kx, ke = _eq_kind(x), _eq_kind(e)
            ok = ((kx == ke == "struct" and _struct_cat(x) == _struct_cat(e))
                  or (isinstance(e, _MPairUniverse) and e == x)
                  or (kx in ("set", "mset") and ke in ("set", "mset") and not (kx == "mset" and ke == "set"))
                  or (kx == ke == "map" and _maps_alike(e, x)) or (kx == ke == "grp")
                  or (type(x) is type(e) and isinstance(e, (_MModSpace, _MVectorSpace)) and x.base is e.base)
                  or (kx == ke == "tup" and len(x) == len(e)))
            if ke == "seq" and _row_depth(e) == 0 and name == "Index" and not (kx == "seq" and not len(x)):
                raise MagmaError(cannot, "'%s'" % name)
            if ke == "seq" and kx != "seq" and not len(e):
                raise MagmaError("Sequence mutation failed", "'%s'" % name)
            if kx == ke == "seq" and isinstance(s, MSet) and name == "Include" and _row_depth(x) > _row_depth(e):
                raise MagmaError("Illegal coercion", "'Include'", False)  # ({[]} is a set of [], of no universe)
            if ok and ke in ("set", "mset", "tup") or kx == ke == "seq":
                # a collection goes in made like the elements, all the way
                # down: into their kind of set, their universes (CORR-400-2)
                try:
                    y = _like(e, x, _Refused)
                    ok = True
                except _Refused:
                    ok = False
                if ok and kx == ke == "seq" and isinstance(s, MSeq) and not _usig_known(_usig(e)):
                    # (a first element of no universe yet, [] in [[], [1], [1/2]]: the sequence's own elements'
                    # universe decides, all of them read once, #17046)
                    g = _usig(s)
                    try:
                        if g is not _DEEP and g[1] is not _DEEP:
                            _usig_meet(g[1], _usig(y))
                            if _usig_needs_lift(g[1]):
                                y = _usig_into(y, g[1], [0], True)
                    except (_NoUniverse, _Refused):
                        ok = False
            elif not (kx in ("set", "mset") and ke in ("set", "mset")):
                y = x
            if not ok:
                y = _NOCOERCE
    if y is _NOCOERCE:
        if isinstance(s, MSet):
            u = w[1] if w[0] == "struct" else (_ffwrap(w[1].parent()) if _is_ff(w[1]) else None)
            if isinstance(x, _MPerm) and _is_perm_group(u) and (_groups().same_points(x.G, u) or x.G._n != u._n):
                raise MagmaError("Could not find a covering group", "'%s'" % name, False)
            if _is_ff(x) and isinstance(u, _MFinField):
                # (a field's element into a set over a field it doesn't go
                # into: Magma's words for K!x, Include({E!1}, a))
                raise MagmaError("No embedding known into LHS field", "'%s'" % name, False)
            if isinstance(u, _MFinField) and isinstance(x, _Fraction):
                raise MagmaError("Division by zero", "'%s'" % name, False)  # (1/5 into GF(5))
            if u is _ZZ or type(w[1]) is int:
                if isinstance(x, _Fraction):
                    raise MagmaError("Rational argument is not a whole integer", "'%s'" % name, False)
                if _is_ff(x):
                    raise MagmaError("Element not from a prime field", "'%s'" % name, False)
            if isinstance(x, (MSeq, MRange)) and isinstance(w[1], MSeq) and len(w[1]):
                raise MagmaError("Cannot lift sequence", "'%s'" % name, False)  # ([1/2] into { [ 1 ] })
            words = _matalg().ff_lift_words(x, w[1]) if isinstance(x, _MFFMat) or isinstance(w[1], _MFFMat) else "Illegal coercion"
            raise MagmaError(words, "'%s'" % name, False)
        raise MagmaError(cannot, "'%s'" % name, True, _call_pos(name) if name == "Append" else None)
    return y


def _as_set(U):
    """The set U, or a set over the sequence U's universe, for what the universe takes."""
    if isinstance(U, MSet):
        return U
    t = MSet((), universe=getattr(U, "universe", None))
    if isinstance(U, MRange):
        t._inf = _ZZ
    elif t.universe is None:
        t._wit = _first_defined(U)
    return t


def _ref_positions(name):
    """The positions given by reference in the call of the intrinsic `name` being made, () when it is a function's."""
    rc = _REFCALL[0]
    return rc[1] if rc is not None and rc[0] is globals()[name] else ()


def _member_args(name, args, kinds):
    """The collection S and the element x of Include(S, x) and Exclude(S, x), S of one of the kinds of set or a
    sequence, by value or by reference."""
    ok = len(args) == 2 and _ref_positions(name) in ((), (0,))
    s = args[0] if args else None
    if not ok or not (s is _UNASSIGNED or isinstance(s, (MSeq, MRange)) or isinstance(s, MSet) and s.kind in kinds):
        raise _bad_types(name, args)
    if s is _UNASSIGNED:
        raise _inplace()._uninitialized(name, args)
    return args


def _plain_key(x):
    """Whether two elements of one universe like x are equal just when their keys are (no scan needed)."""
    return isinstance(x, (int, str, _Fraction)) or type(x) in (MTuple, MSeq) and all(map(_plain_key, x))


def _place(s, x):
    """The position (from 0) of the first element of the sequence s equal to x, an element of its universe, or -1."""
    k = _plain_place(s, x)
    return k if k is not None else next((k for k, y in enumerate(s) if y is not _UNDEF and _cmpeq(x, y)), -1)


def Include(*args):
    """Include(S, x) and Include(~S, x): S with x in it, at its end if the elements have places; a multiset with one
    more x.  An S that has x is unchanged."""
    s, x = _member_args("Include", args, ("set", "indexed", "multi"))
    x = _put(_lift("Include", s, x))
    if isinstance(s, MRange):
        n = s.size()
        if _in_range(x, s):
            return s
        if n and x == s.a + n * s.c:
            return MRange(s.a, x, s.c)  # (its next element: a longer range, as Magma's)
        if n >= _COLLECT_MAX:
            raise _collect_refusal()
        s = _as_seq(s)
    elif isinstance(s, MSeq):
        if _place(s, x) >= 0:
            return _done(_target(Include, s))
        s = _target(Include, s, True, x)
    else:
        new = s.kind == "multi" or x not in s and (_plain_key(x) or not _cmpeq_in(x, s))
        s = _target(Include, s, new, x)
        s.range = None  # (no longer printed as a range, as Magma's, even with nothing added)
        if new:
            s.add(x)
            _settle(s)
        return _done(s)
    was = _rows_level(s)
    s.append(x)
    _settle(s)
    _row_written(s, -1, was)
    return _done(_fact_settle(s))


def _trim(s):
    """s without the holes at its end: a Magma sequence ends at its last defined element."""
    while s and s[-1] is _UNDEF:
        s.pop()
    return s


def Exclude(*args):
    """Exclude(S, x) and Exclude(~S, x): S without x, a sequence without the first one, a multiset with one fewer.
    An S without x is unchanged."""
    s, x = _member_args("Exclude", args, ("set", "multi"))
    x = _lift("Exclude", s, x)
    if isinstance(s, MRange):
        if not _in_range(x, s):
            return s
        if x == s.a:
            return MRange(s.a + s.c, s.b, s.c)
        if x == s.b:
            return MRange(s.a, s.b - s.c, s.c)
        if s.size() > _COLLECT_MAX:
            raise _collect_refusal()
        s = _as_seq(s)
        del s[(x - s[0]) // (s[1] - s[0])]
        return s
    if isinstance(s, MSeq):
        k = _place(s, x)
        s = _target(Exclude, s)
        if k >= 0:
            _remember(s)
            del s[k]
            _trim(s)
        return _done(s)
    if x not in s:
        x = _NOCOERCE if _plain_key(x) else next((y for y in s.items if _cmpeq(x, y)), _NOCOERCE)
    s = _target(Exclude, s)
    s.range = None
    if x is not _NOCOERCE:
        _remember(s)
        s.remove(x)
    return _done(s)


def Remove(s, i):
    if isinstance(s, _AssocBase):
        import _magma_assoc
        return _magma_assoc.remove(s, i)
    if not isinstance(s, (MSeq, MRange, MList)) or not _int(i):
        raise _bad_types("Remove", (s, i), _located("Remove"))
    if isinstance(s, MList):
        if not 1 <= i <= len(s):
            raise MagmaError("Value for index (%d) should be in the range [1..%d]" % (i, len(s)), "'Remove'", True, _located("Remove"))
        s = _target(Remove, s)
        del s[i - 1]
        return _done(s)
    if not 1 <= i <= (s.size() if isinstance(s, MRange) else len(s)):
        raise MagmaError("Illegal sequence position", "'Remove'", True, _located("Remove"))
    s = _target(Remove, s)
    _remember(s)
    del s[i - 1]
    return _done(_trim(s))


def Insert(s, i, x):
    if not isinstance(i, int) or isinstance(i, bool) or not isinstance(s, (MSeq, MRange, MList)):
        raise _bad_types("Insert", (s, i, x), _located("Insert"))
    if i < 1:
        raise MagmaError("Argument 2 must be positive", "'Insert'", True, _located("Insert"))
    if i >= 1 << 30:
        # (Magma's own bound on the position, said before anything is made)
        raise MagmaError("Argument 2 (%d) is too large" % i, "'Insert'", True, _located("Insert"))
    if isinstance(s, MList):
        # (a list has no universe: any value goes in, as Magma's)
        if i > len(s) + 1:
            raise MagmaError("Index out of range", "'Insert'", True, _located("Insert"))
        x = _put(x)
        t = _target(Insert, s)
        t.insert(i - 1, x)
        return _done(t)
    x = _put(_lift("Insert", s, x, "Cannot coerce element into the universe"))
    # (past the end: undefined elements up to position i, as Magma's (a
    # Python insert would put x at the end), admitted by the collection
    # bound before they are made, in one extend)
    pad = i - 1 - len(s)
    if pad > 0:
        if len(s) + pad + 1 > _COLLECT_MAX:
            raise _collect_refusal()
    s = _target(Insert, s, True, x)
    was = _rows_level(s)
    if pad > 0:
        s.extend([_UNDEF] * pad + [x])
    else:
        s.insert(i - 1, x)
    _settle(s)
    _row_written(s, i - 1, was)
    return _done(_fact_settle(s))


def Reverse(s):
    if isinstance(s, str):
        return s[::-1]
    if isinstance(s, MList):
        if _REFCALL[0] is not None:
            raise _bad_types("Reverse", (s,))  # (Reverse(~L) takes a sequence only, as Magma's)
        return MList(reversed(s))
    _complete(s, "Reverse", "Sequence 1 must be complete")
    t = _as_seq(s)
    t.reverse()
    return t


class Perm(tuple):
    """A permutation of 1..n (images), printed in cycle notation."""

    def __repr__(self):
        seen, cycles = set(), []
        for i in range(1, len(self) + 1):
            if i in seen or self[i - 1] == i:
                continue
            c, j = [], i
            while j not in seen:
                seen.add(j)
                c.append(j)
                j = self[j - 1]
            cycles.append("(" + ", ".join(map(str, c)) + ")")
        return "".join(cycles) or "Id"


def _inplace():
    """Sort, Prune and the row and column operations, loaded with the first call of one."""
    import _magma_inplace
    return _magma_inplace


def Sort(*args):
    """Sort(S), Sort(S, f), Sort(~S), Sort(~S, ~p), Sort(~S, f), Sort(~S, f, ~p): the sequence or indexed set S in
    increasing order, or in the order of the comparison function f (f(a, b) negative: a before b), and the
    permutation p with sorted[i] = S[i^p]."""
    return _inplace().sort(args, _ref_positions("Sort"))


def ParallelSort(*args):
    """ParallelSort(~S, ~T): the sequence S in increasing order, the entries of T moved as S's are."""
    return _inplace().parallel_sort(args, _ref_positions("ParallelSort"))


def Prune(*args):
    """Prune(S), Prune(~S): the sequence, list, tuple or string S without its last element."""
    return _inplace().prune(args, _ref_positions("Prune"))


def SwapRows(*args):
    """SwapRows(A, i, j), SwapRows(~A, i, j): the matrix A with rows i and j exchanged."""
    return _inplace().lines("SwapRows", args, _ref_positions("SwapRows"))


def SwapColumns(*args):
    """SwapColumns(A, i, j), SwapColumns(~A, i, j): the matrix A with columns i and j exchanged."""
    return _inplace().lines("SwapColumns", args, _ref_positions("SwapColumns"))


def AddRow(*args):
    """AddRow(A, c, i, j), AddRow(~A, c, i, j): the matrix A with c times row i added to row j."""
    return _inplace().lines("AddRow", args, _ref_positions("AddRow"))


def AddColumn(*args):
    """AddColumn(A, c, i, j), AddColumn(~A, c, i, j): the matrix A with c times column i added to column j."""
    return _inplace().lines("AddColumn", args, _ref_positions("AddColumn"))


def MultiplyRow(*args):
    """MultiplyRow(A, c, i), MultiplyRow(~A, c, i): the matrix A with row i multiplied by c."""
    return _inplace().lines("MultiplyRow", args, _ref_positions("MultiplyRow"))


def MultiplyColumn(*args):
    """MultiplyColumn(A, c, i), MultiplyColumn(~A, c, i): the matrix A with column i multiplied by c."""
    return _inplace().lines("MultiplyColumn", args, _ref_positions("MultiplyColumn"))


def RemoveRow(*args):
    """RemoveRow(A, i), RemoveRow(~A, i): the matrix A without row i."""
    return _inplace().lines("RemoveRow", args, _ref_positions("RemoveRow"))


def RemoveColumn(*args):
    """RemoveColumn(A, i), RemoveColumn(~A, i): the matrix A without column i."""
    return _inplace().lines("RemoveColumn", args, _ref_positions("RemoveColumn"))


def _holds_record(x):
    return isinstance(x, MRec) or isinstance(x, (MList, MTuple)) and any(map(_holds_record, x))


def _index_of(name, s, x):
    if isinstance(s, _MFinField):
        s._require_conway("'%s'" % name)
    if isinstance(s, str):
        # in a string: where the substring x first starts (0: nowhere)
        if not isinstance(x, str):
            raise _bad_types(name, (s, x))
        return s.find(x) + 1
    if isinstance(s, MList):
        # (a list has no universe to bring x into: x is compared with each element, as by cmpeq)
        if _holds_record(x) and any(map(_holds_record, s)):
            # (Magma finds the very record x, not another with the same fields; the list here holds a copy)
            raise MagmaError("finding a record in a list is not supported yet", "'%s'" % name)
        return next((k for k, y in enumerate(s, 1) if x is y or _same(x, y)), 0)
    if isinstance(s, (MSeq, MRange, MSet)) and _FUN_FIELDS and (_ratfun().holds_functions(x) or _ratfun().holds_functions(s)):
        return _ratfun().index(name, s, x)
    if isinstance(x, MTuple) and isinstance(s, (MSeq, MSet)) and (
            _takes_numbers(_witness_elt(s)) or _MCoeffPoly and (_coeff_poly_in(_witness_elt(s)) or _coeff_poly_in(x))):
        try:
            x = _more().number_places(x, _witness_elt(s))
        except (_more().Elsewhere, _more().NoUniverse):
            raise MagmaError("Cannot coerce element into the universe", "'%s'" % name)
    if not isinstance(s, MList):  # (a list has no universe)
        x = _lift(name, s, x, "Cannot coerce element into the universe")
    if isinstance(s, MRange):
        # (by arithmetic: a range is never walked)
        return (x - s.a) // s.c + 1 if _in_range(x, s) else 0
    items = s if type(s) is MSeq else s.items if isinstance(s, MSet) and s.kind == "indexed" else None
    k = None if items is None else _plain_place(items, x)
    if k is not None:
        return k + 1
    for k, y in enumerate(s if isinstance(s, MSeq) else _iter(s)):  # (a position counts the holes)
        if _cmpeq(x, y):
            return k + 1
    return 0


def Index(s, x):
    # (of two permutation groups: the subgroup's index, lib/_magma_groups.py)
    pg = (_MSymGroup, _MDihedralGroup)
    if (isinstance(s, pg) or _is_perm_group(s)) and (isinstance(x, pg) or _is_perm_group(x)):
        return _groups().index(s, x)
    return _index_of("Index", s, x)


def Position(s, x):
    return _index_of("Position", s, x)


def IsEmpty(s):
    return len(s) == 0


def _no_structure(name, s):
    """Magma's error for the structure s where `name` takes a sequence or a set: Setseq(Integers(5))."""
    if not _is_collection(s):
        raise _bad_types(name, (s,), _located(name))


def Seqset(s):
    _no_structure("Seqset", s)
    return _carry(MSet(_kept_elements(s), universe=_declared(s)), s)


@_signature("Subsets", "SetEnum", ret="SetEnum")
def _subsets_all(S):
    """The set of all subsets of the set S."""
    return _subsets(S, None)


@_signature("Subsets", "SetEnum", "RngIntElt", ret="SetEnum")
def _subsets_k(S, k):
    """The set of the subsets of the set S with k elements."""
    if k < 0:
        raise _arg_error("Subsets", "Argument 2 (%d) should be >= 0" % k)
    return _subsets(S, k)


def _subsets(S, k):
    """(admitted by their number before any is made)"""
    # (matrices over a finite field, whose order in a set isn't modelled, in any order: the subsets are the same)
    items = S.items if S.items and isinstance(S.items[0], _MFFMat) else S.ordered()
    n = len(items)
    count = 2 ** n if k is None else (_math.comb(n, k) if k <= n else 0)
    # (charged together with the elements copied into them: n * 2^(n-1) in
    # all subsets, k * C(n, k) in those of k elements; a subset's own set
    # counts as 4 elements, so many small subsets are bounded too, HARD-DFC-2)
    cells = (n * 2 ** (n - 1) if n else 0) if k is None else k * count
    if 4 * count + cells > _COLLECT_MAX:
        raise _collect_refusal("A set of subsets holding more than %d elements in all")
    sizes = range(n + 1) if k is None else [k]
    return MSet(MSet(c) for r in sizes for c in _itertools.combinations(items, r))


def SetToSequence(s):
    _no_structure("SetToSequence", s)
    return _carry(MSeq(s.ordered() if isinstance(s, MSet) else s, _declared(s)), s)


Setseq = SetToSequence


def SequenceToSet(s):
    _no_structure("SequenceToSet", s)
    return _carry(MSet(_kept_elements(s), universe=_declared(s)), s)


def Set(s):
    return _carry(MSet(_kept_elements(s), universe=_declared(s)), s)


def _declared(s):
    """The universe s was made with (a structure, as {R | } or an image
    under a map has it), which a conversion of it keeps, as Magma's:
    Setseq(f({})) for f into a polynomial ring over GF(7) is that ring's
    sequence, what is appended goes into it (CORR-3FA-1); None for none."""
    u = getattr(s, "universe", None)
    if u is None and isinstance(getattr(s, "_inf", None), (_MPolyRingZQ, _MNumberField, _MOrder, _MOrderField)):
        return s._inf
    return u if u is not None and (_is_struct(u) or isinstance(
        u, (_MFinField, _MResRing, _MFFPolyRing, _MMRing, _MVectorSpace, _MOrder, MSet, MSeq, MRange)) or _is_perm_group(u) or getattr(u, "_collects", False) or isinstance(u, _ECurveQ)) else None


def Explode(s):
    """The entries of a dense sequence or a list as separate return values."""
    if not isinstance(s, (MSeq, MRange, MList)):
        raise MagmaError("Explode of this object is not supported yet", "'Explode'")
    n = s.size() if isinstance(s, MRange) else len(s)
    if n > _COLLECT_MAX:
        raise _collect_refusal()
    if not n or isinstance(s, MSeq) and any(x is _UNDEF for x in s):
        raise MagmaError("Explode of an empty or incomplete sequence is not supported yet", "'Explode'")
    return _multi(s)


def Eltseq(x):
    if _is_curve(x):
        return aInvariants(x)
    if isinstance(x, _sfrac.QuotientElement):
        return MSeq([_qelt(_Fraction(c)) for c in x.lift().list()], _QQ)
    if isinstance(x, _AbElt):
        x.A.show("'Eltseq'")
        return MSeq(x.v, _ZZ)
    if _num(x):
        return MSeq([x], _QQ if isinstance(x, _Fraction) else _ZZ)
    if isinstance(x, (_sp.Polynomial, _MCoeffPoly)):
        return Coefficients(x)
    if _is_ff(x):
        # coefficients on the power basis, in the prime field
        F = _ffwrap(x.parent())
        if F.n == 1:
            return MSeq([x])
        return MSeq(_coefficient_list(x, "'Eltseq'"))
    if isinstance(x, _MOrderElt):
        return MSeq(x.coords, _ZZ)
    if isinstance(x, _MOrderFraction):
        return MSeq([_qelt(q) for q in x.coords], _QQ)
    if isinstance(x, _MNFElt):
        # (its rational coefficients on 1, a, ..., a^(d-1), in the
        # rationals as Magma's)
        c = x.parent()._to_user(x._c)
        c += [0] * (x.parent().degree() - len(c))
        return MSeq([_qelt(_Fraction(q)) for q in c], _QQ)
    if isinstance(x, MSeq) and isinstance(x.universe, _MVectorSpace):
        return _carry(MSeq(x, x.universe), x)  # (its vector space kept, the correctness review CORR-7E2-1)
    if isinstance(x, MSet):
        # (a set of vectors, of any kind, or one over a vector space: Magma's
        # error, which names the vectors' type; the correctness review CORR-5C2-1)
        u = x.universe if isinstance(x.universe, _MVectorSpace) else None
        v = next((y for y in x.items if isinstance(y, _MVector)), None)
        if u is not None or v is not None:
            et = "%sElt[%s]" % (u._cat(), _ring_cat(u.base)) if u is not None else _ext_type(v)
            raise MagmaError("Bad argument types\nArgument types given: %s[%s]" % (_type(x), et), "'Eltseq'", True)
    if isinstance(x, (MSet, _MVectorSpace)):
        raise _bad_types("Eltseq", (x,))
    if isinstance(x, _MFFMat):
        # (over a finite field: its entries row by row, the field their universe, kept when the sequence is
        # emptied, as Magma's)
        return MSeq([c for row in x.M._rows for c in row], x.F)
    if isinstance(x, _MFFVec):
        return MSeq(list(x.v), x.F)
    if isinstance(x, _smat.Matrix):
        # (its entries, row by row, in its ring, as Magma's; not its rows)
        return MSeq([c for row in x.rows() for c in row], BaseRing(x))
    if isinstance(x, _MPerm):
        _groups().show_points(x)
        # (a permutation's images of 1 .. n, as Magma's)
        return MSeq(list(x.images), _ZZ)
    if _groups_in(x):
        # (its group kept, as Magma's: what is put in afterwards goes into it or is refused)
        return MSeq(x, _groups().universe(x))
    if isinstance(x, (MTuple, MReal, _MResElt)) or not hasattr(x, "__iter__"):
        raise _bad_types("Eltseq", (x,))
    return MSeq(x)


def Universe(s):
    if isinstance(s, _AssocBase):
        return s._universe()
    if not isinstance(s, (MSet, MSeq, MRange)):
        raise _bad_types("Universe", (s,))
    u = _fixed_universe(s)
    if u is None:
        u = _points_space(s)
    if u is not None:
        return u
    w = _universe(s)
    if w is not None and w[0] == "elt" and (isinstance(w[1], _FFLIN) or isinstance(w[1], _MVector)):
        return Parent(w[1])
    if w is not None and w[0] == "elt":
        u = _more().universe_of(w[1], s)
        if u is not None:
            return u
    items = list(_kept_elements(s))
    if items and all(isinstance(x, str) and not isinstance(x, _Cat) for x in items):
        return Strings()
    if not items:
        if isinstance(s, MRange):
            return _ZZ
        if w is not None and _is_ff(w[1]):
            return _ffwrap(w[1].parent())
        if isinstance(s, MSeq) and not (w is not None and isinstance(w[1], (MSeq, MRange))):
            raise MagmaError("Illegal null sequence", "'Universe'")
        raise MagmaError("Universe of an empty %s is not supported yet" % ("sequence" if isinstance(s, MSeq) else "set"), "'Universe'")
    if all(isinstance(x, int) and not isinstance(x, bool) for x in items):
        return _ZZ
    if all(isinstance(x, (int, _Fraction)) and not isinstance(x, bool) for x in items):
        return _QQ
    # (finite fields' elements, integers among them: their one field, the
    # smallest containing them all, which a literal's items were put in)
    fields = {id(x.parent()): x.parent() for x in items if _is_ff(x)}
    if len(fields) == 1 and all(_is_ff(x) or (isinstance(x, int) and not isinstance(x, bool)) for x in items):
        return _ffwrap(fields.popitem()[1])
    if _groups_in(s):
        return _groups().universe(s)
    # (never None, which printed nothing: a set of sets is Magma's "Set of
    # subsets of Integer Ring", which Sagebrush doesn't model)
    raise MagmaError("Universe of this %s is not supported yet" % _type_of(s), "'Universe'")


# Magma's random generator can't be reproduced: a program that uses SetSeed
# or GetSeed (intrinsics Sagebrush doesn't have; _report notes them) expects
# Magma's numbers, so from then on Random refuses rather than give others
_SEEDED = []


def _random_elt(s, random):
    """Random(S): an element of S, chosen without enumerating S when its
    size is known: a finite field by its coefficients, a range by its
    index (HARD-581-2)."""
    if isinstance(s, _MFinField):
        if s.n == 1:
            return s.K(random.randrange(s.p))
        g = s.K.gen()
        return sum((s.K(random.randrange(s.p)) * g ** i for i in range(s.n)), s.K(0))
    if isinstance(s, _MResRing):
        return _MResElt(random.randrange(s.m), s)
    if isinstance(s, _MSymGroup):
        images = list(range(1, s.n + 1))
        random.shuffle(images)
        return _MPerm(s, tuple(images))
    if isinstance(s, MRange):
        n = s.size()
        if not n:
            raise MagmaError("Argument 1 is not non-empty", "'Random'")
        return s[random.randrange(n)]
    if isinstance(s, MSet) and s.kind == "multi":
        # (each element as often as its multiplicity)
        k = random.randrange(len(s))
        for x in s.items:
            k -= s.keys[_key(x)][1]
            if k < 0:
                return x
    if isinstance(s, MSet):
        v = s.items
    elif isinstance(s, (MSeq, MTuple, list, tuple)):
        v = s
    else:
        v = list(_kept_elements(s))
    v = list(v) if not isinstance(v, (list, tuple)) else v
    if not v:
        raise MagmaError("Argument 1 is not non-empty", "'Random'")
    return random.choice(v)


def Random(s, b=None):
    import random
    if _SEEDED:
        raise MagmaError("Random after SetSeed or GetSeed is not supported yet: Sagebrush can't reproduce Magma's random numbers", "'Random'")
    if b is None:
        if _int(s):
            # (Random(n): an integer from 0 to n)
            if s < 0:
                raise MagmaError("Argument 1 (%d) should be >= 0" % s, "'Random'", True, _call_pos("Random"))
            return random.randint(0, s)
        if s is _ZZ or s is _QQ or isinstance(s, (bool, _Fraction, MReal, str)):
            raise _bad_types("Random", (s,), _call_pos("Random"))
        return _random_elt(s, random)
    if s is _ZZ and _int(b):
        # (Random(Integers(), n): from -n to n)
        if b < 0:
            raise MagmaError("Random(Integers(), n) with n < 0 is not supported yet", "'Random'")
        return random.randint(-b, b)
    # Random(a, b): an integer in [a, b]
    if not all(isinstance(v, int) and not isinstance(v, bool) for v in (s, b)):
        raise MagmaError("Bad argument types\nArgument types given: %s, %s" % (_type_of(s), _type_of(b)), "'Random'")
    if s > b:
        raise MagmaError("Argument 2 (%d) should be >= argument 1 (%d)" % (b, s), "'Random'", True, _call_pos("Random"))
    return random.randint(s, b)


# ------------------------------------------------------------------ modular forms

from _sagebrush_lib import mf as _mf


_HECKE_RING = []


def _qx(name=None):
    """The polynomial ring of Magma's Hecke polynomials (one, cached): its
    variable prints as $.1 until the cuspidal machinery names it x."""
    if not _HECKE_RING:
        _HECKE_RING.append(_sp.PolynomialRing_(_sp.QQ, "$.1"))
    R = _HECKE_RING[0]
    if name and R._name == "$.1":
        R._name = name
    return R


class MGamma0:
    def __init__(self, N):
        self.N = N

    def __repr__(self):
        return "Gamma_0(%d)" % self.N


def Gamma0(N):
    if N < 1:
        raise _arg_error("Gamma0", "Argument must be a positive integer")
    return MGamma0(N)


def _level(N):
    if isinstance(N, MGamma0):
        return N.N
    if not isinstance(N, int) or isinstance(N, bool):
        raise MagmaError("a space of modular forms or symbols from a %s is not supported yet" % _type_of(N))
    return N


class MModSym:
    """A space of modular symbols for Gamma_0(N) (trivial character)."""

    def __init__(self, N, k, sign, kind="full", dim=None, poly=None):
        self.N, self.k, self.sign, self.kind = N, k, sign, kind
        self._dim, self._poly = dim, poly  # an orbit: its T-charpoly

    def _sage(self):
        return _smod.ModularSymbols(self.N, self.k, self.sign)

    def _dims(self):
        return _mf.dims(self.N, self.k)

    def _magma_dimension(self):
        if self._dim is not None:
            return self._dim
        d = self._dims()
        mult = 2 if self.sign == 0 else 1
        if self.kind == "full":
            return self._sage().dimension()
        if self.kind == "cuspidal":
            return mult * d["cusp"]
        if self.kind == "new":
            return mult * d["new"]
        raise MagmaError("dimension")

    def __repr__(self):
        head = "Full modular symbols space" if self.kind == "full" else "Modular symbols space"
        return "%s for Gamma_0(%d) of weight %d and dimension %d over Rational Field" % (head, self.N, self.k, self._magma_dimension())


def ModularSymbols(*args):
    """ModularSymbols(N), (N, k), (N, k, sign); a space named by its label,
    ModularSymbols("37B") or ("37B", sign), is refused in words (Magma's
    tables); a label with two more arguments, or a category, is Magma's Bad
    argument types (checked against Magma 2.18)."""
    if not 1 <= len(args) <= 3 or isinstance(args[0], _Cat):
        raise _bad_types("ModularSymbols", args, _located("ModularSymbols"))
    if isinstance(args[0], str):
        if len(args) <= 2:
            raise MagmaError("ModularSymbols of a label (a string) is not supported yet", "'ModularSymbols'")
        raise _bad_types("ModularSymbols", args, _located("ModularSymbols"))
    N, k, sign = (list(args) + [2, 0][len(args) - 1:])[:3]
    return MModSym(_level(N), _int_arg("ModularSymbols", k), _int_arg("ModularSymbols", sign))


def Dimension(M):
    if hasattr(M, "_magma_dimension"):
        return M._magma_dimension()
    raise MagmaError("Dimension: bad argument")


def CuspidalSubspace(M):
    if not isinstance(M, MModSym):
        raise MagmaError("CuspidalSubspace of a %s is not supported yet" % _type_of(M), "'CuspidalSubspace'")
    if M.kind not in ("full", "cuspidal"):
        return M
    return MModSym(M.N, M.k, M.sign, "cuspidal")


def NewSubspace(M):
    if not isinstance(M, MModSym):
        raise MagmaError("NewSubspace of a %s is not supported yet" % _type_of(M), "'NewSubspace'")
    if M.kind == "full":
        raise MagmaError("The given space must be contained in the cuspidal subspace")
    return MModSym(M.N, M.k, M.sign, "new")


def _cusp_poly(M, p):
    # The charpoly of T_p on the cuspidal part of the full space.  For the
    # trivial character and p not dividing N, cuspidal eigenvalues are real
    # of absolute value at most 2 p^((k-1)/2) (T_p is self-adjoint; Deligne),
    # while Eisenstein ones chi(p) + chi^-1(p) p^(k-1) are non-real or
    # +-(1 + p^(k-1)).  So the irreducible factors with only real roots, all
    # inside that bound, are exactly the cuspidal ones.
    from fractions import Fraction
    from _sage_ec import _sturm_real_roots
    if M.N % p == 0:
        raise MagmaError("HeckePolynomial: p must not divide the level for a cuspidal space")
    f = M._sage().hecke_polynomial(p)
    x = f.parent().gen()
    g = f.parent()(1)
    lam = 1 + p ** (M.k - 1)
    for h, e in f.factor():
        c = [Fraction(int(a)) for a in h.list()]
        real = _sturm_real_roots(c) == len(c) - 1
        if real and not (len(c) == 2 and abs(c[0] / c[1]) == lam):
            g *= h ** e
    d = M._dims()["cusp"] * (2 if M.sign == 0 else 1)
    if g.degree() != d:
        raise ArithmeticError("HeckePolynomial: cuspidal part of degree %d, expected %d" % (g.degree(), d))
    return g


def _msym(name, M):
    """M, a space of modular symbols: what these functions handle so far."""
    if not isinstance(M, MModSym):
        raise MagmaError("%s of a %s (not a space of modular symbols) is not supported yet" % (name, _type_of(M)), "'%s'" % name)
    return M


def HeckePolynomial(M, p):
    _msym("HeckePolynomial", M)
    R = _qx("x" if M.kind != "full" else None)
    if M.kind == "full":
        f = M._sage().hecke_polynomial(p)
    elif M.kind == "cuspidal":
        f = _cusp_poly(M, p)
    else:
        raise MagmaError("HeckePolynomial on this space is not supported yet")
    return R(f.list())


class _HeckeOp:
    """T_p on a space, for its characteristic polynomial; its matrix isn't
    computed."""

    def __init__(self, M, p):
        self.M, self.p = M, p

    def __repr__(self):
        raise MagmaError("the matrix of a Hecke operator is not supported yet (CharacteristicPolynomial works)")


def HeckeOperator(M, p):
    return _HeckeOp(_msym("HeckeOperator", M), p)


def CharacteristicPolynomial(T, sub=None):
    if _is_ff(T):
        return _ff_absolute("CharacteristicPolynomial", T) if sub is None else _ff_relative("CharacteristicPolynomial", T, sub)
    if sub is not None:
        raise MagmaError("CharacteristicPolynomial of these arguments is not supported yet", "'CharacteristicPolynomial'")
    if isinstance(T, _MFFMat):
        # (in a new polynomial ring, its variable unnamed: $.1, as Magma's)
        _ffm_square(T, "CharacteristicPolynomial")
        _ffm_elim(T, "CharacteristicPolynomial")
        R = _ffpoly_ring(T.F)
        return _MFFPoly(R, R.P(T.M.charpoly()))
    if isinstance(T, _HeckeOp):
        return HeckePolynomial(T.M, T.p)
    return _polyparts().characteristic_polynomial((T,))


def NewformDecomposition(M):
    _msym("NewformDecomposition", M)
    if M.kind not in ("cuspidal", "new"):
        M = NewSubspace(CuspidalSubspace(M))
    if M.kind == "cuspidal":
        raise MagmaError("NewformDecomposition of a cuspidal space with old forms is not supported yet; use NewSubspace")
    nf = _mf.newforms(M.N, M.k, bound=10)["newforms"]
    mult = 2 if M.sign == 0 else 1
    return MSeq(MModSym(M.N, M.k, M.sign, "orbit", mult * o["dim"], o["charpoly"]) for o in sorted(nf, key=lambda o: o["dim"]))


def DimensionCuspFormsGamma0(N, k):
    return _mf.dims(N, k)["cusp"]


def DimensionNewCuspFormsGamma0(N, k):
    return _mf.dims(N, k)["new"]


class MModForms:
    def __init__(self, N, k, cusp=True, base="Integer Ring", dim=None):
        self.N, self.k, self.cusp, self.base, self.dim = N, k, cusp, base, dim

    def _magma_dimension(self):
        if self.dim is not None:
            return self.dim
        d = _mf.dims(self.N, self.k)
        return d["cusp"] if self.cusp else d["cusp"] + d["eisenstein"]

    def __repr__(self):
        return "Space of modular forms on Gamma_0(%d) of weight %d and dimension %d over %s." % (self.N, self.k, self._magma_dimension(), self.base)


def CuspForms(N, k=2):
    return MModForms(_level(N), _int_arg("CuspForms", k))


def ModularForms(N, k=2):
    return MModForms(_level(N), _int_arg("ModularForms", k), cusp=False)


class MNewform:
    def __init__(self, N, k, traces, parent, letter="a"):
        self.N, self.k, self.traces, self._parent, self._letter = N, k, traces, parent, letter

    def _known(self, n):
        # a_1..a_n, computing more when needed (unknown coefficients are not zero)
        if n > len(self.traces):
            nf = _mf.newforms(self.N, self.k, bound=max(2 * n, 100))["newforms"]
            self.traces = [o for o in nf if o["letter"] == self._letter][0]["traces"]
        return self.traces

    def __repr__(self):
        return _qexp(self._known(11), 12)

    def _magma_parent(self):
        return self._parent


class MList(list):
    """A list [* ... *]."""

    def __repr__(self):
        return _str(self)


# (the containers _assign_path writes into in place: _cow copies one a running loop holds)
_WRITABLE = (MSeq, MList, MRec, _AssocBase)
_GROWN = (MSeq, MList, MSet)
_SCALARS = frozenset((int, bool, str, _Fraction, _sa.Rational, type(_UNDEF)))
_VALUES = frozenset((int, str, _Fraction, _sa.Rational))
_KINDS = {int: "Z", bool: "B", str: "S", _Fraction: "Q", _sa.Rational: "Q"}


def _list(items):
    """Like sequences, lists are copied when assigned, passed or used in a for statement."""
    return MList(items)


def _qexp(a, prec):
    return _smod._qexp([int(t) for t in a], prec)


def Newforms(S):
    if isinstance(S, str) and not isinstance(S, _Cat):
        raise MagmaError("Newforms of a label (a string) is not supported yet", "'Newforms'")
    if not isinstance(S, MModForms):
        raise _bad_types("Newforms", (S,), _located("Newforms"))  # (Newforms(GrpPerm): Magma's)
    nf = _mf.newforms(S.N, S.k, bound=100)["newforms"]
    out = MList()
    for o in nf:
        # a newform's parent is the space of its Galois orbit
        parent = MModForms(S.N, S.k, True, "Rational Field", o["dim"])
        if o["dim"] != 1:
            raise MagmaError("Newforms with non-rational coefficients are not supported yet (use DimensionNewCuspFormsGamma0, NewformDecomposition)")
        out.append(MList([MNewform(S.N, S.k, o["traces"], parent, o["letter"])]))
    return out


def qExpansion(f, prec=None):
    if not isinstance(f, MNewform):
        raise _no_curve("qExpansion", *((f,) if prec is None else (f, prec)))
    prec = 12 if prec is None else prec
    import _magma_modforms
    return _magma_modforms.expansion(f, prec)


# ------------------------------------------------------------------ elliptic curves

def _curve_from_polys(f, h):
    """EllipticCurve(f) and EllipticCurve(f, h): y^2 + h y = f, as Magma 2.18-5's (f monic of degree 3, h of degree at
    most 1, over the integers or the rationals). Magma checks h's type first, then h's degree, then f, then that f and
    h are in one ring; with h, its words for f name it."""
    if f.parent().base_ring() not in (_sp.ZZ, _sp.QQ):
        raise MagmaError("EllipticCurve of a polynomial over this ring is not supported yet", "'EllipticCurve'")
    if h is not None:
        if not isinstance(h, _sp.Polynomial):
            raise _bad_types("EllipticCurve", (f, h))
        if h.degree() > 1:
            raise MagmaError("h polynomial must have degree at most 1", "'EllipticCurve'")
    bad = "f polynomial must be monic of degree 3" if h is not None else "The given polynomial must be monic of degree 3"
    # (the degree first, so that a large polynomial of another degree is refused without copying its coefficients)
    if f.degree() != 3:
        raise MagmaError(bad, "'EllipticCurve'")
    c = [_m_num(_Fraction(x)) for x in f.list()]
    if c[3] != 1:
        raise MagmaError(bad, "'EllipticCurve'")
    if h is not None and h.parent() != f.parent():
        # (the rings last, as Magma 2.18-5 checks them)
        raise MagmaError("Polynomials must lie in the same ring", "'EllipticCurve'")
    g = [0, 0] if h is None else ([_m_num(_Fraction(x)) for x in h.list()] + [0, 0])[:2]
    # (a1, a2, a3, a4, a6): h = a1 x + a3, f = x^3 + a2 x^2 + a4 x + a6
    return EllipticCurve(MSeq([g[1], c[2], g[0], c[1], c[0]]))


def EllipticCurve(a, b=None):
    if isinstance(a, _MFFPoly):
        import _magma_curves
        return _magma_curves.from_polynomials(a, b)
    if isinstance(a, _sp.Polynomial):
        return _curve_from_polys(a, b)
    if b is not None and (isinstance(a, str) or _num(a) and _num(b)):
        # a label is one argument, and a curve's coefficients come in a sequence
        raise _bad_types("EllipticCurve", (a, b))
    if isinstance(a, (MSeq, MRange)):
        bad = next((c for c in a if not (isinstance(c, (int, _Fraction)) and not isinstance(c, bool))), None)
        if bad is not None:
            if b is None and isinstance(bad, _MNFElt) and bad.parent()._quadratic and Universe(a) is bad.parent():
                import _magma_curves
                return _magma_curves.MCurveQuad(bad.parent(), a)
            if b is None and isinstance(Universe(a), _MFinField):
                import _magma_curves
                return _magma_curves.from_sequence(a)
            raise MagmaError("EllipticCurve with a coefficient in a %s is not supported yet" % _type_of(bad), "'EllipticCurve'")
        if any(isinstance(c, _Fraction) and c.denominator != 1 for c in a):
            # (a curve with a non-integral coefficient: not a Python TypeError)
            raise MagmaError("EllipticCurve with a non-integral rational coefficient is not supported yet", "'EllipticCurve'")
    try:
        return _smod.EllipticCurve(list(a) if isinstance(a, (MSeq, MRange)) else a, b)
    except (ValueError, ArithmeticError) as e:
        raise MagmaError(str(e))


@_signature("ChangeRing", "CrvEll", "FldFin", ret="Crv")
def _change_ring_curve(E, F):
    """Map a curve over the rationals or a subfield into GF(q)."""
    import _magma_classes
    return _magma_classes.change_ring_curve(E, F)


_unimplemented_signature("ChangeRing", "CrvEll", "Rng", ret="Crv")


def TraceOfFrobenius(E, p):
    return E.ap(p)


def _qpoly_text(c, var):
    """A polynomial over Q (coefficients, constant term first) as Magma
    prints one: descending powers, 1 and -1 coefficients shown only as
    signs, fractions before the power (1/3*x^4)."""
    terms = []
    for k in range(len(c) - 1, -1, -1):
        a = _Fraction(c[k])
        if a == 0:
            continue
        mono = "" if k == 0 else var if k == 1 else "%s^%d" % (var, k)
        mag = abs(a)
        coef = "" if mag == 1 and mono else str(mag.numerator) if mag.denominator == 1 else "%d/%d" % (mag.numerator, mag.denominator)
        body = coef + ("*" if coef and mono else "") + mono
        terms.append((a < 0, body))
    if not terms:
        return "0"
    out = ("-" if terms[0][0] else "") + terms[0][1]
    for neg, body in terms[1:]:
        out += (" - " if neg else " + ") + body
    return out


class _MCrvHyp:
    """HyperellipticCurve(f) over the rationals: y^2 = f (Magma's printing
    names the variable x whatever the polynomial ring calls it)."""

    _lazy_magma_type = "CrvHyp"

    def __init__(self, coeffs):
        self.f = [_Fraction(x) for x in coeffs]

    def __repr__(self):
        return "Hyperelliptic Curve defined by y^2 = %s over Rational Field" % _qpoly_text(self.f, "x")


class _MCrvQuadrics:
    """A curve in P^3 defined by two quadrics (FourDescent's output), with
    integer coefficients, printed as Magma prints one: the terms of each
    quadric in lexicographic order of x1 > x2 > x3 > x4."""

    _lazy_magma_type = "Crv"

    def __init__(self, A, B):
        self.A, self.B = A, B

    @staticmethod
    def _quadric(M):
        terms = []
        for i in range(4):
            for j in range(i, 4):
                a = M[i][j] if i == j else 2 * M[i][j]
                if a == 0:
                    continue
                mono = "x%d^2" % (i + 1) if i == j else "x%d*x%d" % (i + 1, j + 1)
                mag = abs(a)
                coef = "" if mag == 1 else str(mag) if mag.denominator == 1 else "%d/%d" % (mag.numerator, mag.denominator)
                terms.append((a < 0, coef + ("*" if coef else "") + mono))
        out = ("-" if terms[0][0] else "") + terms[0][1]
        for neg, body in terms[1:]:
            out += (" - " if neg else " + ") + body
        return out

    def __repr__(self):
        return "Curve over Rational Field defined by\n%s,\n%s" % (self._quadric(self.A), self._quadric(self.B))


def HyperellipticCurve(f, h=None):
    """y^2 = f over Q or, for odd degree, a finite field of odd characteristic."""
    if h is not None:
        raise MagmaError("HyperellipticCurve with an h polynomial is not supported yet. "
                         "Use the one-polynomial form for y^2 = f(x).", "'HyperellipticCurve'")
    if isinstance(f, _MFFPoly):
        import _magma_curves
        return _magma_curves.MHyperelliptic(f)
    if not isinstance(f, _sp.Polynomial):
        raise _bad_types("HyperellipticCurve", (f,))
    if f.parent().base_ring() not in (_sp.ZZ, _sp.QQ):
        raise MagmaError("HyperellipticCurve of a polynomial over this ring is not supported yet", "'HyperellipticCurve'")
    if f.degree() < 1:
        raise MagmaError("HyperellipticCurve of a constant polynomial is not supported yet", "'HyperellipticCurve'")
    return _MCrvHyp([_Fraction(x) for x in f.list()])


@_signature("Genus", "CrvHyp", ret="RngIntElt")
def _hyperelliptic_genus(C):
    """Genus of a smooth odd-degree finite-field model."""
    import _magma_curves
    return _magma_curves.hyperelliptic_genus(C)


def FourDescent(C):
    """The everywhere locally soluble 4-coverings above the 2-covering
    y^2 = f (f a quartic with integer coefficients), as curves in P^3
    defined by two quadrics: one per class of 4-coverings of the
    Jacobian, minimised (relative to the given quartic: when f is not a
    minimal quartic, Magma's models can have a smaller discriminant) and
    reduced (Magma's own models are other, equally valid, choices).  Magma 2.18-5's messages for a polynomial of another
    degree, non-integral coefficients and a quartic with a rational root."""
    if not isinstance(C, _MCrvHyp):
        raise _bad_types("FourDescent", (C,))
    f = C.f
    while len(f) > 1 and f[-1] == 0:
        f = f[:-1]
    if len(f) != 5:
        raise MagmaError("Polynomial must have degree 4", "'FourDescent'")
    if any(x.denominator != 1 for x in f):
        raise MagmaError("Illegal coercion", "'!'")
    import _sage_ec_four
    try:
        # (one per class of the flex algebra, as Magma lists them: classes
        # related by an automorphism of the quartic are not merged)
        out = _sage_ec_four.four_descent([int(x) for x in f], merge=False)
    except ValueError as e:
        if "rational root" in str(e):
            raise MagmaError("Quartic has a root!", "'FourDescent'")
        raise MagmaError(str(e), "'FourDescent'")
    except NotImplementedError as e:
        raise MagmaError("FourDescent: %s is not supported yet" % e, "'FourDescent'")
    return MSeq([_MCrvQuadrics(A, B) for A, B in out["coverings"]])


@_signature("MinimalModel", "CrvEll", ret="CrvEll, Map, Map")
def _minimal_model(E):
    """The reduced global minimal model over Q. The two maps are unavailable."""
    import _magma_curves
    return _magma_curves.minimal_model(E)


@_signature("BadPrimes", "CrvEll", ret="SeqEnum")
def _bad_primes(E):
    """The primes of bad reduction of a rational elliptic curve."""
    import _magma_curves
    return _magma_curves.bad_primes(E)


@_signature("HammingCode", "FldFin", "RngIntElt", ret="Code")
def _hamming_code(F, r):
    """The Hamming code of order r over the finite field F."""
    import _magma_codes
    return _magma_codes.hamming_code(F, r)


@_signature("WeightDistribution", "Code", ret="SeqEnum")
def _weight_distribution(C):
    """The weights occurring in a linear code paired with their multiplicities."""
    import _magma_codes
    return _magma_codes.weight_distribution(C)


def Conductor(E):
    if isinstance(getattr(type(E), "_own_intrinsics", None), dict):
        raise _bad_types("Conductor", (E,), _call_pos("Conductor"))  # (a curve over a finite field has none)
    return E.conductor()


def _no_curve(name, *args):
    """The error of an argument that is no curve (no form for qExpansion)."""
    if isinstance(args[0], (bool, str, MSet, MTuple, MList) + (() if name == "jInvariant" else (int, _Fraction, MSeq, MRange))):
        # (jInvariant takes a number of the upper half plane, or two periods, in Magma)
        return _bad_types(name, args)
    return MagmaError("%s of this argument is not supported yet" % name, "'%s'" % name)


def aInvariants(E):
    if isinstance(getattr(type(E), "_own_intrinsics", None), dict):
        if "aInvariants" not in E._own_intrinsics:
            raise _bad_types("aInvariants", (E,), _call_pos("aInvariants"))  # (a point)
        return E._own_intrinsics["aInvariants"](E)
    if not _is_curve(E):
        raise _bad_types("aInvariants", (E,), _call_pos("aInvariants"))
    return MSeq(E.a_invariants())


def jInvariant(E):
    if isinstance(getattr(type(E), "_own_intrinsics", None), dict):
        if "jInvariant" not in E._own_intrinsics:
            raise _bad_types("jInvariant", (E,), _call_pos("jInvariant"))  # (a point)
        return E._own_intrinsics["jInvariant"](E)
    if not _is_curve(E):
        raise _bad_types("jInvariant", (E,), _call_pos("jInvariant")) if _is_point(E) or _is_perm_group(E) or _is_ring(E) else _no_curve("jInvariant", E)
    return _qelt(E.j_invariant())


def CremonaReference(E):
    if isinstance(getattr(type(E), "_own_intrinsics", None), dict):
        raise MagmaError("Curve must be defined over Q", None, True)
    return E.cremona_label()


# Empty isinstance targets until _magma_constructors registers the classes.
_AbGroup = _AbElt = _MPolyQuotient = _MADE = ()


def AbelianGroup(*args):
    """A direct sum of cyclic groups, in the order of the given generators;
    AbelianGroup(GrpAb, Q) is the same group, AbelianGroup(GrpPerm, Q) one of
    permutations, and that of GrpPC, GrpFP or GrpGPC is refused in words
    (checked against Magma 2.18)."""
    C = args[0] if len(args) == 2 and isinstance(args[0], _Cat) else None
    Q = args[-1] if args else None
    seq = isinstance(Q, (MSeq, MRange))
    if (len(args) != 1 if C is None else not seq or C not in ("GrpPerm", "GrpAb", "GrpPC", "GrpFP", "GrpGPC")) or (
            isinstance(Q, _Cat) or seq and not _of_integers(Q)):
        raise _bad_types("AbelianGroup", args, _call_pos("AbelianGroup"))
    if C == "GrpPerm":
        return _abelian_perm_group(Q)
    if isinstance(Q, MSeq) and any(d is _UNDEF for d in Q):
        raise _undefined_order()
    if C is not None and C != "GrpAb":
        raise _no_category("AbelianGroup", C)
    import _magma_constructors
    return _magma_constructors.AbelianGroup(Q)


def _of_integers(Q):
    """Whether the sequence Q is one of integers, or the null sequence []. An
    empty one is told by its universe, declared or left by the elements it
    had: [Rationals()|] and an emptied [1/2] are SeqEnum[FldRatElt] in Magma."""
    u = _fixed_universe(Q)
    if u is not None:
        return u is _ZZ
    if len(Q):
        return _elt_type(Q) == "RngIntElt"
    w = _universe(Q)
    return w is None or type(w[1]) is int


def _undefined_order():
    return MagmaError("Undefined sequence element", "'AbelianGroup'", True, _call_pos("AbelianGroup"))


def _abelian_perm_group(Q):
    """AbelianGroup(GrpPerm, Q): a cycle for each entry, on consecutive
    points. An entry 1 has a point and no generator."""
    if isinstance(Q, MRange) and Q.size() > _COLLECT_MAX:
        raise _collect_refusal()
    Q = list(Q)
    for i, d in enumerate(Q, 1):
        if d is _UNDEF:
            raise _undefined_order()
        if d < 1:
            raise MagmaError("Argument 2 index %d (%d) should be >= 1" % (i, d), "'AbelianGroup'", True, _call_pos("AbelianGroup"))
    if sum(Q) * sum(d > 1 for d in Q) > _COLLECT_MAX:
        raise _collect_refusal()  # (its generators are lists of all the points, collections)
    return _groups().abelian(Q)


def _no_category(name, C):
    """The refusal of a group of category C that Magma has and Sagebrush doesn't."""
    return MagmaError("%s of the category %s is not supported yet" % (name, C), "'%s'" % name)


def _invariant_group(invs):
    import _magma_constructors
    return _magma_constructors._AbGroup(invs)


def _two_torsion_order(E):
    # rational 2-torsion: the rational roots of 4x^3 + b2 x^2 + 2 b4 x + b6
    b2, b4, b6, _ = E.b_invariants()
    R = _sp.PolynomialRing(_sp.QQ, "x")
    x = R.gen()
    return 1 + len((4 * x ** 3 + b2 * x ** 2 + 2 * b4 * x + b6).roots())


def TwoTorsionSubgroup(E=None, *extra):
    """The abstract subgroup of rational points killed by 2. No embedding map."""
    if extra or not isinstance(E, _ECurveQ):
        raise _Refusal("TwoTorsionSubgroup outside one curve over the rationals is not supported yet", "'TwoTorsionSubgroup'")
    n = _two_torsion_order(E)
    group = _invariant_group({1: [], 2: [2], 4: [2, 2]}[n])
    return _multi([group, _ValueNotModelled("The embedding of the two-torsion subgroup is not supported yet", "'TwoTorsionSubgroup'")], show=1)


def IsMinimalModel(E=None, *extra):
    """Whether this integral rational equation has minimal discriminant at every prime."""
    if extra or not isinstance(E, _ECurveQ) or not E._integral:
        raise _Refusal("IsMinimalModel outside one integral equation over the rationals is not supported yet", "'IsMinimalModel'")
    return E._is_minimal()


def TorsionSubgroup(E):
    if not hasattr(E, "torsion_order"):
        # (of an abelian group, or another structure Magma takes: not a Python exception)
        t = _type_name(E)
        raise MagmaError("TorsionSubgroup of %s is not supported yet" % ("a " + t if t else "this argument"), "'TorsionSubgroup'")
    n = E.torsion_order()
    two = _two_torsion_order(E)
    T = _invariant_group([2, n // 2]) if two == 4 else _invariant_group([n])
    # (and the map from T to E's points, Magma's second value, which is refused where it is assigned or used)
    return _multi([T, _ValueNotModelled("the map TorsionSubgroup returns (its second value) is not supported yet", "'TorsionSubgroup'")], show=1)



# ------------------------------------------------------------------ number fields, matrices
# (engine/classgroup through _sage_nf and _sage_matrix, printed as Magma does)

import _sage_matrix as _smat

# Empty isinstance targets until _magma_nf registers its classes.
_MNFElt = _MNumberField = _MCycField = _MOrderElt = _MOrderFraction = ()


def _number_fields():
    import _magma_nf
    return _magma_nf


def _defining_poly_str(v, col, indent, tail):
    """A polynomial continues four spaces deeper, even on its first term.
    On an already full line it starts afresh at the base indentation.
    Under printf's %o all terms keep the base indentation."""
    head, f, rest = v._parts()
    prefix = _flow([(w, True) for w in head.split(" ")], col, indent)
    col = len(prefix) - prefix.rfind("\n") - 1 if "\n" in prefix else col + len(prefix)
    if col >= WIDTH:
        prefix += "\n" + " " * indent
        col = indent
    plus = 0 if _SPRINT[0] is not None else 4
    pieces = [(f, indent + plus), (" " + rest + tail, indent)]
    return prefix + _flow(_cont_words(pieces), col, indent, indent)


class _MOrderField:
    """The fraction field of an order has a distinct parent from its defining number field."""

    def __init__(self, K):
        self.K = K

    def __repr__(self):
        O = self.K._maximal_order()
        return "Field of Fractions of " + (_global_name(O) or repr(O))

    def _magma_contains(self, x):
        if _num(x) or (isinstance(x, _MNFElt) and x.parent() is self.K):
            return True
        raise MagmaError("Bad argument types", "'in'")

    def _magma_coerce(self, x):
        if _num(x):
            x = self.K(_qelt(x))
        if isinstance(x, _MNFElt) and x.parent() is self.K:
            return x if isinstance(x, _MOrderFraction) else _MOrderFraction(self.K, x._c)
        if isinstance(x, _MNFElt):
            value = _rational(x)
            if _num(value):
                return self._magma_coerce(value)
            raise MagmaError("Arguments are not compatible\nLHS: FldOrd\nRHS: %s" % _type_of(x), "'!'", False)
        if isinstance(x, bool):
            raise MagmaError("Illegal coercion\nLHS: FldOrd\nRHS: BoolElt", "'!'", False)
        raise MagmaError("coercion of a %s into the fraction field of an order is not supported yet" % _type_of(x), "'!'", False)

    def _magma_gen(self, i):
        if not _int(i):
            raise _bad_types(".", (self, i))
        if not 1 <= i <= self.K.degree():
            raise MagmaError("Value for name index (%d) should be in the range [1..%d]" % (i, self.K.degree()), "'.'", True)
        return self._magma_coerce(self.K._maximal_order()._integral_basis()[i - 1])

    def _magma_degree(self):
        return self.K.degree()

    def _magma_norm(self):
        raise _bad_types("Norm", (self,), _located("Norm"))


class _MOrder:
    def __init__(self, K):
        self.K = K
        self._basis = None

    def _collection_element(self, x):
        if isinstance(x, _MNFElt) and x.parent() is not self.K:
            x = _rational(x)  # (another field's 7 is this order's, as in O!x)
        if _num(x):
            x = self.K(x)
        if isinstance(x, _MNFElt) and x.parent() is self.K:
            if isinstance(x, _MOrderElt):
                return x
            if x.is_integral():
                return _MOrderElt(self.K, x._c)
        raise MagmaError("Illegal coercion", "'!'", False)

    def _magma_coerce(self, x):
        """self ! x, checked against Magma 2.18-5: an integral element of the field, a rational integer in whatever
        field or order it lies, or the coordinates on the integral basis."""
        def refused(words, rhs=True):
            tail = "\nLHS: %s\nRHS: %s" % (_type_of(self), rhs) if rhs else ""
            return MagmaError(words + tail, "'!'", rhs and words.startswith("Sequence"))

        outside = "Element is not in the order (not integral with respect to the basis of the order)"
        K = self.K
        if isinstance(x, (MSeq, MRange)):
            # (a number field's elements by their type alone, [FldNumElt])
            n, kind = K.degree(), "[%s]" % (_type_of(x[0]) if isinstance(x[0], _MNFElt) else _elt_type(x)) if len(x) else "[]"
            if len(x) != n:
                raise refused("Sequence must have length %d to lift into this order" % n, kind)
            values = [_rational(c) if isinstance(c, _MNFElt) else c for c in x]
            if not all(_num(c) for c in values):
                raise refused("Illegal coercion", kind)
            if any(_Fraction(c).denominator != 1 for c in values):
                raise refused(outside, kind)
            return _MOrderElt(K, sum((b * int(c) for b, c in zip(self._integral_basis(), values)), K(0))._c)
        if isinstance(x, _MNFElt) and x.parent() is not K:
            value = _rational(x)
            if not _num(value):
                if isinstance(K, _MCycField):
                    if isinstance(x.parent(), _MCycField) or x.parent()._quadratic:
                        # (Magma's has it where it lies in the field)
                        raise MagmaError("coercion of an element of another field into this order is not supported yet", "'!'", False)
                    raise refused("Illegal coercion", _type_of(x))
                raise refused("Arguments are not compatible", _type_of(x))
            x = value
        if _num(x):
            if _Fraction(x).denominator != 1:
                raise refused(outside, None)
            return _MOrderElt(K, K(int(x))._c)
        if isinstance(x, _MNFElt):
            if isinstance(x, _MOrderElt):
                return x
            if not x.is_integral():
                raise refused(outside, _type_of(x))
            return _MOrderElt(K, x._c)
        if isinstance(x, MSet):
            raise refused("Illegal coercion", "{%s}" % _elt_type(x) if len(x) else "{}")
        raise refused("Illegal coercion", "<>" if isinstance(x, MTuple) else _type_of(x))

    def _integral_basis(self):
        if self._basis is None:
            self._basis = _integers_basis(self.K)
        return self._basis

    def _magma_contains(self, x):
        if x not in self.K:
            raise MagmaError("Bad argument types", "'in'")
        # Integrality in the maximal order need not mean integral power basis coefficients.
        return x.is_integral()

    def _is_equation_order(self):
        # (a non-monic polynomial's equation order isn't the maximal order, as Magma has it)
        return self.K._zf[-1] == 1 and self.K._nfdata()["index"] == 1

    def _parts(self):
        # (the defining polynomial always in x, whatever the field's own variable is called: Magma 2.18-5 prints the
        # equation order's polynomial so, for NumberField(t^3 - 2) and NumberField(PolynomialRing(Rationals()).1^3 - 2)
        # alike)
        K = self.K
        f = _snf._repr_poly(K._zf, "x")
        head = "Maximal Equation Order" if self._is_equation_order() else "Maximal Order of Equation Order"
        return head + " with defining polynomial", f, "over its ground order"

    def __repr__(self):
        K = self.K
        if K._quadratic:
            # (a quadratic field's: by the global variable holding the field now, else the field in full, as Magma
            # 2.18-5 prints it; "Maximal Equation Order of" where it is Z[sqrt(d)], index 1)
            head = "Maximal Equation Order of " if self._is_equation_order() else "Maximal Order of "
            return head + (_global_name(K) or repr(K))
        return "%s %s %s" % self._parts()

    def _str(self, col, indent, tail):
        """Laid out as Magma prints a maximal equation order past WIDTH
        columns (_defining_poly_str); under printf's %o without the polynomial's 4."""
        if self.K._quadratic:
            # (a quadratic field's order wraps as text, as Magma's)
            return repr(self) + tail if _making_string() or _IN_REC[0] else _wrap(repr(self) + tail, col, indent, indent)
        if _making_string() or _IN_REC[0] or (not self._is_equation_order() and _SPRINT[0] is not None):
            return repr(self) + tail
        if not self._is_equation_order() and _SPRINT[0] is None:
            # (an order of index > 1: its polynomial written where it falls, _order_tuple_str)
            return _order_tuple_str(self, col, indent, tail)
        return _defining_poly_str(self, col, indent, tail)

    def _magma_degree(self):
        return self.K.degree()

    def _magma_discriminant(self):
        # (a quadratic field's maximal order: its field's, s or 4s)
        return self.K._magma_discriminant() if self.K._quadratic else self.K.discriminant()


def _field(x, name, args=None):
    """The number field of x (a number field or its maximal order) for the
    intrinsic `name`; for anything else Magma's errors (checked against
    Magma 2.18): an integer or a polynomial is Bad argument types, except
    where Magma has a signature for it (MaximalOrder(f), the equation
    order's; ClassNumber(n)), refused in words, as is the rest."""
    if isinstance(x, _MOrder):
        return x.K
    if isinstance(x, _NFField):
        return x
    args = (x,) if args is None else args
    poly = isinstance(x, (_sp.Polynomial, _MFFPoly))
    if isinstance(x, _MFFPoly) and name == "MaximalOrder":
        # (a polynomial over a finite field: Magma's own words for it)
        raise MagmaError("Argument 1 must be a monic irreducible integer polynomial", "'MaximalOrder'", True, _located("MaximalOrder"))
    if (name == "MaximalOrder" and poly) or (name == "ClassNumber" and _int(x)):
        raise MagmaError("%s of %s is not supported yet" % (name, "a polynomial" if poly else "an integer"), "'%s'" % name)
    if poly or _int(x) or isinstance(x, (bool, str)):
        raise _bad_types(name, args, _located(name))  # (ClassGroup(true), ClassGroup("five"): Magma's)
    raise MagmaError("%s of a %s is not supported yet" % (name, _type_of(x)), "'%s'" % name)


def NumberField(f, *, Check=True):
    _not_made("NumberField", f, yet=_sfrac.PrincipalIdeal)
    if isinstance(f, _MOrder) or isinstance(f, _MNumberField) or f is _ZZ:
        # (an order's field, a field itself, and Z's field of fractions, as Magma's; these take no parameters,
        # _check_params)
        return f.K if isinstance(f, _MOrder) else _QQ if f is _ZZ else f
    if isinstance(f, _MFFPoly):
        raise MagmaError("Polynomial must be over Z, Q, an order or a number field", "'NumberField'", True)
    if isinstance(f, MSeq):
        if not len(f):
            raise MagmaError("Sequence argument 1 must be non-empty", "'NumberField'", True)
        if all(isinstance(g, _sp.Polynomial) for g in f):
            raise MagmaError("NumberField of a sequence of polynomials is not supported yet", "'NumberField'")
    if not isinstance(f, _sp.Polynomial):
        raise _bad_types("NumberField", (f,))
    try:
        return _number_fields()._MNumberField(f)
    except (ValueError, NotImplementedError) as e:
        raise MagmaError("NumberField: %s" % e)


# (the squarefree part's work: trial division by the primes up to this,
# then what is left must be decided without factoring it, HARD-731-1; and
# no more than this many bits at all, checked before any of it: the
# primality test and isqrt of a 44497-bit integer took 30 s, HARD-4A9-1)
_SQUAREFREE_TRIAL = 10 ** 5
_SQUAREFREE_BITS = 1024


def _squarefree_part(d):
    """The squarefree part of the integer d, with its sign (0 for 0), by
    bounded work: trial division by the primes up to _SQUAREFREE_TRIAL,
    then the cofactor m, all of whose primes are larger, is decided when it
    is 1, a square, a prime, or below the bound cubed (then a product of two
    different primes); else refused rather than factored without a bound
    (a 78-digit semiprime would take ECM minutes; Magma 2.18 also tries to
    factor it)."""
    if d == 0:
        return 0
    if abs(d).bit_length() > _SQUAREFREE_BITS:
        raise MagmaError("QuadraticField of an integer of more than %d bits is not supported yet" % _SQUAREFREE_BITS, "'QuadraticField'")
    s, m = (-1 if d < 0 else 1), abs(d)
    for p in _sa.prime_range(2, _SQUAREFREE_TRIAL + 1):
        if p * p > m:
            break
        e = 0
        while m % p == 0:
            m //= p
            e += 1
        if e % 2:
            s *= p
    if m == 1:
        return s
    r = _math.isqrt(m)
    if r * r == m:
        return s
    if m < _SQUAREFREE_TRIAL ** 3 or _sa.is_prime(m):
        # (no prime below the bound left: m is a prime, or below the bound
        # cubed, two different primes, as it isn't a square)
        return s * m
    raise MagmaError("QuadraticField: the squarefree part of %d was not found within the limit (its prime factors above %d are not known); this is not supported yet" % (d, _SQUAREFREE_TRIAL), "'QuadraticField'")


# QuadraticField(d) for the session, by d's squarefree part (s -> field)
_QUADRATIC_FIELDS = {}


def QuadraticField(d):
    # (an integer only: int() would take 25/7 as 3)
    if isinstance(d, bool) or not isinstance(d, int):
        raise MagmaError("Bad argument types\nArgument types given: %s" % _type_of(d), "'QuadraticField'")
    # Magma's field is Q(sqrt(s)), s the squarefree part of d: x^2 - 3 for 12
    s = _squarefree_part(d)
    if s in (0, 1):
        raise MagmaError("QuadraticField of a square (Magma's rational field) is not supported yet")
    # (one field for each squarefree part, as Magma's: QuadraticField(12) is QuadraticField(3))
    K = _QUADRATIC_FIELDS.get(s)
    if K is not None:
        return K
    K = _QUADRATIC_FIELDS[s] = _number_fields()._MNumberField([-s, 0, 1], quadratic=True)
    # (its defining polynomial is in the session's polynomial ring over the integers, as Magma 2.18-5 has it: it
    # prints as $.1^2 - 5, P.1^2 - 5 for an unnamed ring a global P holds, w^2 - 5 once the ring is named w, even
    # later: the ring is found when it prints, _zz_poly_ring_named, and never remembered here; a function
    # field's IntegerRing and ChangeRing to the integers are that same ring, so naming either names it)
    K._fring = "ZZ"
    return K


def _zz_poly_ring_named():
    """The polynomial ring over the integers as it prints now: the session's one ring (_zq_ring), which a
    function field over the integers (IntegerRing) and ChangeRing to the integers share, as Magma has one."""
    return _zq_ring(_sp.ZZ)


# (the degree of a cyclotomic field built: Phi_n is made in O(2^k d) steps
# (k <= 9 primes of n, d its degree), never factored; but invariants of the
# field (its maximal order, class group) cost far more with the degree)
_CYCLO_DEGREE_MAX = 24
# (Magma's own bound: "not small", checked against Magma 2.18, 2^30 is)
_CYCLO_SMALL = 1 << 30
# (its class group and units, by the engine's search, only up to this
# degree, measured on the test VMs: of degree 12 (orders 13, 21, 28, 36)
# 7 to 8 s; of degree 16 CyclotomicField(17)'s more than 60 s, of degree
# 18 about 40 s, of degree 20 and 24 more than 60 s; Magma 2.18 took more
# than 60 s for CyclotomicField(23) and those of degree 24)
_CYCLO_CLASS_MAX = 12


_CYC = {}
_CYC_IDS = set()


def _cyc_elt(x):
    return isinstance(x, _MNFElt) and isinstance(x.parent(), _MCycField)


def _cyc_embed(x, K):
    """x, an element of Q(zeta_m), in the cyclotomic field K = Q(zeta_n)
    when Q(zeta_m) is in it, else None: with m' and n' the even ones of m,
    2m and n, 2n (Q(zeta_m) is Q(zeta_2m) for m odd), when m' divides n';
    zeta_m is zeta_n'^(n'/m'), and for n odd zeta_2n is -zeta_n^((n+1)/2).
    As Magma's ([Q(zeta_5) | zeta_10] is -z^3; checked against Magma
    2.18)."""
    m, n = x.parent()._cyclotomic_order, K._cyclotomic_order
    mp = m if m % 2 == 0 else 2 * m
    N = n if n % 2 == 0 else 2 * n
    if N % mp:
        return None
    e = (N // m) % N
    z = K._magma_gen(1)
    img = z ** e if N == n else (-1) ** e * z ** (e * (n + 1) // 2)
    r, p = K(0), K(1)
    for c in x._c:
        r = r + p * K(c)
        p = p * img
    return r


def _nf_items(items, K, kind):
    """The items of a collection whose universe is the number field K, as
    Magma coerces them: integers and rationals into K, K's own elements as
    they are, another cyclotomic field's element when its field is in K
    (_cyc_embed); else Magma's error (another number field's element, a
    cyclotomic field's not in K); else refused."""
    fail = lambda k: MagmaError("Coerce failed for sequence element" if kind == "seq" else "Cannot coerce argument %d into the universe" % (k + 1), _UNIVERSE_FAIL[kind])
    out = []
    for k, x in enumerate(items):
        if x is _UNDEF:
            out.append(x)
        elif _num(x) or (isinstance(x, _MNFElt) and x.parent() is K):
            y = _into(x, _udesc(K), K)
            if y is _NOCOERCE:
                raise fail(k)
            out.append(y)
        elif isinstance(x, _MNFElt):
            y = _cyc_embed(x, K) if _cyc_elt(x) and isinstance(K, _MCycField) else None
            if y is None and all(q == 0 for q in list(x._c)[1:]):
                # (another field's element of rational value goes in as that
                # rational, as Magma's [K | L!3]: the correctness review on e3d3d0e1)
                c0 = list(x._c)[:1]
                y = _into(_m_num(_Fraction(c0[0]) if c0 else 0), _udesc(K), K)
                y = None if y is _NOCOERCE else y
            if y is None:
                raise fail(k)
            out.append(y)
        else:
            raise MagmaError("a collection over a number field holding a %s is not supported yet" % _type_of(x), _UNIVERSE_FAIL[kind])
    return out


def _cyclotomic_poly(n, ps):
    """Phi_n, constant first, n > 2 with the distinct primes ps: the product
    of (1 - x^d)^mu(n/d) over the divisors d of n, as power series to its
    degree (each factor a pass over the coefficients)."""
    D = n
    for p in ps:
        D = D // p * (p - 1)
    c = [1] + [0] * D
    for mask in range(1 << len(ps)):
        m, k = 1, 0
        for i, p in enumerate(ps):
            if mask >> i & 1:
                m *= p
                k += 1
        d = n // m
        if d > D:
            continue
        if k % 2 == 0:
            # (times 1 - x^d)
            for i in range(D, d - 1, -1):
                c[i] -= c[i - d]
        else:
            # (divided by 1 - x^d: times 1 + x^d + x^2d + ...)
            for i in range(d, D + 1):
                c[i] += c[i - d]
    return c


def CyclotomicField(n):
    if isinstance(n, bool) or not isinstance(n, int):
        raise _bad_types("CyclotomicField", (n,))
    if n <= 0 or n >= _CYCLO_SMALL:
        raise _arg_error("CyclotomicField", "Argument 1 (%d) is not small and positive" % n)
    K = _CYC.get(n)
    if K is not None:
        return K
    ps, m, p = [], n, 2
    while p * p <= m:
        if m % p == 0:
            ps.append(p)
            while m % p == 0:
                m //= p
        p += 1
    if m > 1:
        ps.append(m)
    d = n
    for p in ps:
        d = d // p * (p - 1)
    if d > _CYCLO_DEGREE_MAX:
        raise MagmaError("CyclotomicField of degree more than %d is not supported yet" % _CYCLO_DEGREE_MAX, "'CyclotomicField'")
    f = [-1, 1] if n == 1 else [1, 1] if n == 2 else _cyclotomic_poly(n, ps)
    K = _CYC[n] = _number_fields()._MCycField(n, f)
    _CYC_IDS.add(id(K))
    return K


def _cyc_check(o, a, b, pos):
    """a o b, one of them a cyclotomic field's element (o an arithmetic
    operator, eq or ne): returns where the number field rules compute it as
    Magma does (with an integer or rational, or an element of the same
    field; a power by an integer); Magma's error where it was seen (checked
    against Magma 2.18); else refused: Magma computes with another
    cyclotomic field's elements in a larger one, with matrices, ..."""
    ca = _cyc_elt(a)
    x, y = (a, b) if ca else (b, a)
    num = lambda v: isinstance(v, (int, _Fraction)) and not isinstance(v, bool)
    own = num(y) or (_cyc_elt(y) and y.parent() is x.parent())
    both = lambda: MagmaError("Bad argument types\nArgument types given: FldCycElt[FldRat], FldCycElt[FldRat]", "'%s'" % o, True, pos)
    if o == "^":
        if ca and isinstance(b, int) and not isinstance(b, bool):
            return
        if ca and own:
            raise both()
    elif o in ("div", "mod"):
        if own:
            raise both()
    elif o in ("+", "-", "*", "/", "eq", "ne", "&+", "&*"):
        if own:
            if o == "/" and y is b and (b == 0):
                raise MagmaError("Argument 2 is not non-zero", "'/'", True, pos)
            return
        # (Magma's words for these, as seen: a polynomial added, a real
        # multiplied, a finite field's element added)
        if (o == "+" and (isinstance(y, _sp.Polynomial) or _is_ff(y))) or (o == "*" and isinstance(y, MReal)):
            raise _bad_types(o, (a, b), pos)
        if isinstance(y, _MNFElt) and not _cyc_elt(y) and o != "ne":
            ext = lambda v: ("FldQuadElt[FldRat]" if v.parent()._quadratic else "FldNumElt[FldRat]") if not _cyc_elt(v) else "FldCycElt[FldRat]"
            raise MagmaError("Bad argument types\nArgument types given: %s, %s" % (ext(a), ext(b)), "'%s'" % o, True, pos)
    raise MagmaError("'%s' of a cyclotomic field's element and %s is not supported yet" % (o, "an element of another cyclotomic field" if _cyc_elt(y) else "a %s" % _type_of(y)), "'%s'" % o, True, pos)


def _base_ring(name, x):
    """BaseRing(x) and CoefficientRing(x): the ring of a polynomial ring,
    of a matrix, vector or matrix space, of a polynomial; the rationals of
    the rationals and of a number field; the integers of its maximal order
    (BaseRing).  Magma's Bad argument types for what it has none of, as
    seen; refused for anything else.  Checked against Magma 2.18."""
    zq = lambda R: _ZZ if R == _sp.ZZ else _QQ if R == _sp.QQ else None
    if isinstance(x, _ECurveQ):
        return _QQ
    if getattr(type(x), "_lazy_magma_type", None) == "CrvEll":
        return x.F
    r = None
    if isinstance(x, _MPolyQuotient):
        r = _QQ
    elif isinstance(x, _MSeriesRing):
        r = x.base
    elif isinstance(x, _MSeries):
        r = x.R.base
    elif isinstance(x, _MFunRat):
        r = x._ground
    elif isinstance(x, (_sp.PolynomialRing_, _sp.Polynomial, _MCoeffPolyRing, _MCoeffPoly, _MMRing, _MMPoly, _MFFPolyRing, _MFFPoly)):
        r = _polyparts().base_ring(name, x)
    elif isinstance(x, (_MFFMat, _MFFMatSpace, _MFFVecSpace)):
        r = x.F
    elif x is _QQ or isinstance(x, (_NFField, _MOrderField)):
        r = _QQ
    elif isinstance(x, _MOrder):
        r = _ZZ
    elif isinstance(x, (_smat.Matrix, _smat.MatrixSpace_)):
        r = zq(x.base_ring()) or _matalg().residues_of(x)
    elif isinstance(x, _MVector):
        r = zq(x._base)
    elif isinstance(x, _MSubspace):
        r = x.base if x.ff else zq(x.base)
    if r is not None:
        return r
    if x is _ZZ or isinstance(x, (_MFinField, _MResRing, RealField_, _MResElt, _Fraction, MSeq, MRange)) or _is_ff(x) or (
            isinstance(x, int) and not isinstance(x, bool)) or isinstance(x, _MNFElt):
        if isinstance(x, _MNFElt):
            t = "FldCycElt" if _cyc_elt(x) else "FldQuadElt" if x.parent()._quadratic else "FldNumElt"
            raise MagmaError("Bad argument types\nArgument types given: %s[FldRat]" % t, "'%s'" % name, True)
        raise _bad_types(name, (x,))
    raise MagmaError("%s of a %s is not supported yet" % (name, _type_of(x)), "'%s'" % name)


def BaseRing(x):
    return _base_ring("BaseRing", x)


def CoefficientRing(x):
    return _base_ring("CoefficientRing", x)


def BaseField(x):
    if isinstance(x, _MFunRat):
        if x._ground is _ZZ:
            raise MagmaError("Rational function field is not defined over a field", "'BaseField'", True)
        return x._ground
    if isinstance(x, _MPolyQuotient):
        return _QQ
    if isinstance(x, _MFinField):
        return GF(x.p) if x.tower_base is None else x.tower_base
    if _is_curve(x):
        return BaseRing(x)
    if isinstance(x, MModSym):
        raise MagmaError("BaseField of a space of modular symbols is not supported yet", "'BaseField'")
    raise _bad_types("BaseField", (x,))


def Basis(K):
    """Basis(K), K a number field: 1, a, ..., a^(d-1) for its generator a,
    as Magma's (checked against Magma 2.18); of an integer Magma's error;
    or a normalized generator of a one-dimensional new cuspidal space."""
    if isinstance(K, MModForms):
        import _magma_modforms
        return _magma_modforms.basis(K)
    if isinstance(K, _NFField):
        g = K._magma_gen(1)
        out, y = [], K(1)
        for i in range(K.degree()):
            out.append(y)
            y = y * g
        return MSeq(out)
    if isinstance(K, _MVectorSpace):
        # (its unit vectors, in order, as Magma's)
        return MSeq(_unit_vectors("Basis", K), K)
    if isinstance(K, (_MSubspace, _MFFVecSpace)):
        # (its echelonized basis, in order, as Magma's; a full space's its
        # unit vectors)
        return MSeq(K._basis(), K)
    if isinstance(K, (int, _MSymGroup, _MDihedralGroup)) and not isinstance(K, bool):
        raise _bad_types("Basis", (K,))
    raise MagmaError("Basis of a %s is not supported yet" % _type_of(K), "'Basis'")


def MaximalOrder(K):
    if isinstance(K, _MOrder):
        return K
    return _field(K, "MaximalOrder")._maximal_order()


RingOfIntegers = IntegerRing_ = MaximalOrder


def Signature(K):
    r1, r2 = _field(K, "Signature").signature()
    return _multi([r1, r2])


def _lower_hnf(rows):
    from _sagebrush_lib import nf as _nfm
    rev = _nfm.hermite_form([list(reversed(r)) for r in rows])
    return [list(reversed(r)) for r in reversed(rev)]


def _integers_basis(F):
    """The basis of the integers of the number field F that Magma counts coordinates on."""
    # Magma's: lower triangular over 1, a, a^2, ... (the denominators at the high powers).
    d = F._nfdata()
    # The rows are on powers of the integral model generator, which
    # can be a multiple of the defining root for a non-monic polynomial.
    basis = [F._from_model([_Fraction(c, d["den"]) for c in r]) for r in _lower_hnf(d["basis"])]
    if F.degree() == 2 and basis[1]._c[0] and not F._quadratic:
        # (Magma 2.18-5's second element, found from its answers for 12,955 polynomials p*x^2 + b*x + c, all of which
        # this gives: with N the common denominator of its coordinates c0, c1 on 1 and the root a, c0 is in [0, 1),
        # but from (q - N)/N to (q - 1)/N where N is a power of a prime q, (a - 2)/4 for x^2 - 20 and (a - 4)/9 for
        # x^2 + x + 61; with no x term and N a power of 2 it is negative, (a - 1)/2 for x^2 - 5. QuadraticField(5)
        # has (a + 1)/2.)
        c0, c1 = (_Fraction(c) for c in F._to_user(basis[1]._c))
        N = c0.denominator * c1.denominator // _math.gcd(c0.denominator, c1.denominator)
        q = _sa.factor(N)
        if len(q) == 1 and (c0 * N >= q[0][0] or q[0][0] == 2 and not F._zf[1]):
            basis[1] = basis[1] - 1
    return basis


def IntegralBasis(K):
    if isinstance(K, _MOrder):
        raise _bad_types("IntegralBasis", (K,))  # (Magma has it for a field only)
    return MSeq(_integers_basis(_field(K, "IntegralBasis")))


def ClassNumber(K):
    return _field(K, "ClassNumber").class_number(proof=True)


class _ClassGroupMap:
    """ClassGroup's map to the ideals of the ring of integers, or UnitGroup's
    to the order. As Magma prints it, a structure a global variable holds
    goes by that name ("GrpAb: g", "Set of ideals of O", "RngOrd: O"); the
    rest is written out, its lines broken from where it falls."""

    def __init__(self, G, O, ideals=True):
        self.G, self.O, self.ideals = G, O, ideals

    def _target(self):
        name = _global_name(self.O)
        if name is None:
            return None
        return "Set of ideals of " + name if self.ideals else _struct_name(self.O)

    def __repr__(self):
        target = self._target() or (("Set of ideals of %r" if self.ideals else "%r") % self.O)
        return "Mapping from: %s to %s" % (_struct_name(self.G), target)

    def _str(self, col, indent, tail):
        if _making_string() or _IN_REC[0]:
            return repr(self) + tail
        # (one flow of words from where the map starts: a written-out group's lines but its last are its own; an
        # equation order's polynomial, broken inside, continues four deeper, as the order printed alone does)
        lines = ("Mapping from: %s to " % _struct_name(self.G)).split("\n")
        out = ""
        for line in lines[:-1]:
            out += _wrap(line, col, indent, indent) + "\n"
            col = 0
        text = lines[-1]
        target = self._target()
        O = self.O
        if target is not None:
            pieces = [(text + target + tail, indent)]
        else:
            text += "Set of ideals of " if self.ideals else ""
            if isinstance(O, _MOrder) and not O.K._quadratic and _SPRINT[0] is None:
                # (a written-out group's last line keeps its indentation, written before the stream's words)
                lead = len(text) - len(text.lstrip(" "))
                raw = [[w, "w"] for w in text.split(" ") if w]
                _order_tuple_tokens(O, raw)
                return out + " " * lead + _order_tokens_str(raw, col + lead, indent, tail)
            written = repr(O)
            at = written.find(" with defining polynomial ")
            end = written.rfind(" over ")
            if at >= 0 and end > at and _SPRINT[0] is None:
                at += len(" with defining polynomial ")
                pieces = [(text + written[:at], indent), (written[at:end], indent + 4), (written[end:] + tail, indent)]
            else:
                pieces = [(text + written + tail, indent)]
        return out + _flow(_cont_words(pieces), col, indent, indent)


def ClassGroup(K, *, Bound=None, Proof=None):
    F = _field(K, "ClassGroup")  # (the argument first: ClassGroup(5 : Bound := 100) is Magma's Bad argument types)
    if isinstance(Proof, str) and Proof.lower() not in ("full", "grh", "bound", "subgroup", "current"):
        raise MagmaError("Bad value for parameter 'Proof' (%s)\nArgument types given: %s" % (Proof, _ext_type(K)), "'ClassGroup'")
    if Bound is not None:
        # Magma's bound for the generators isn't modelled
        raise MagmaError("ClassGroup with the parameter Bound is not supported yet")
    # The default, true, Full and Bound all use the analytic proof
    # (see lib/_erh.py). No unconditional switch in Magma mode.
    G = _invariant_group(list(F.class_group(proof=True).invariants()))
    return _multi([G, _ClassGroupMap(G, F._maximal_order())])


def UnitGroup(K):
    F = _field(K, "UnitGroup")
    U = F.unit_group(proof=True)
    G = _invariant_group([U.torsion_generator_order()] + [0] * U.rank())
    return _multi([G, _ClassGroupMap(G, F._maximal_order(), ideals=False)])


def Regulator(K):
    # the regulator as a decimal string; printed to the digits it has, less
    # two kept back for its rounding
    F = _field(K, "Regulator")
    # (rank zero: 1 exactly, without the class group, as Sage mode's
    # regulator; the order's assumptions still refuse a proof)
    s = (F.regulator(proof=True) and "1") if F.unit_rank() == 0 else str(F._bnf_checked(True, "regulator")["regulator"])
    digits = len(_re.sub(r"[^0-9]", "", s).lstrip("0"))
    return MReal.of(_Fraction(s), max(digits - 2, 10))


def UnitRank(K):
    return _field(K, "UnitRank").unit_rank()


def _order_result(r, op, a, b):
    # The engine computes on field coordinates and generally keeps the
    # left operand's class. Choose the Magma parent from both operands.
    if any(type(x) is _MNFElt for x in (a, b)):
        return r.parent()._magma_coerce(r)
    if op == "/" or (op == "^" and b < 0 and not r.is_integral()) or any(
            isinstance(x, (_MOrderFraction, _Fraction)) for x in (a, b)):
        return _MOrderFraction(r.parent(), r._c)
    return r if isinstance(r, _MOrderElt) else _MOrderElt(r.parent(), r._c)


def _order_coords(x, basis, integral=True):
    # Back substitution in the lower triangular integral basis.
    c = list(x._c)
    for i in reversed(range(len(c))):
        b = basis[i]._c
        q = c[i] / b[i]
        if integral and q.denominator != 1:
            raise MagmaError("the element is not integral", "'Eltseq'")
        for j in range(i):
            c[j] -= q * b[j]
        c[i] = int(q) if integral else q
    return c


def _prime_generator(P):
    """Recover the monic residue factor from the ideal (p, pi), without
    assuming the engine's pi is that factor or even on the order basis."""
    basis = P._K._maximal_order()._integral_basis()
    p, n = P._p, len(basis)
    rows = [[p if i == j else 0 for j in range(n)] for i in range(n)]
    rows.extend(_order_coords(P._pi * b, basis) for b in basis)
    # The first unit pivot gives the least degree relation mod P. For
    # residue degree two this gives the entire quadratic, not just a root.
    rels = [r for i, r in enumerate(_lower_hnf(rows)) if r[i] == 1]
    if len(rels) == 2:
        # At an index prime neither row alone need separate the primes.
        rels.append([a + b for a, b in zip(*rels)])
    for r in rels:
        # In a quadratic order of index m, lift in the defining root
        # (coefficient m on w), unless p divides the index.
        if n == 2:
            m = basis[1]._c[1].denominator
            if m % p:
                # (a + c with 0 <= c < p on the powers of the root a = m*w - t, as Magma 2.18-5 has it: a itself where
                # p divides d, [-1, 2] in QuadraticField(d)'s order and [1, 2] in NumberField(x^2 - d)'s, d = 1 mod 4)
                t = int(m * basis[1]._c[0])
                r = [(r[0] * m + t) % p - t, m]
        g = sum((a * b for a, b in zip(r, basis)), P._K(0))
        # v_p(N(g)) = f iff v_P(g) = 1 and no other prime over p
        # divides g. For a simple factor at most one lift fails mod P^2.
        for shift in (0, p):
            value = g + shift
            if value.norm() % (P.norm() * p):
                return _MOrderElt(P._K, value._c)
    return None


class _MPrime:
    """The prime of the order or the corresponding place of its field."""

    def __init__(self, P, place):
        self.P, self.place = P, place
        self._second = _UNDEF

    def _second_generator(self):
        if self._second is _UNDEF:
            self._second = _prime_generator(self.P)
        return self._second

    def __eq__(self, other):
        return isinstance(other, _MPrime) and self.place == other.place and self.P == other.P

    def __hash__(self):
        return hash((self.place, self.P))

    def __repr__(self):
        if self.place:
            raise MagmaError("printing a number field place is not supported yet", "'Decomposition'")
        O = self.P._K._maximal_order()
        gens = self._generators()
        name = _global_name(O) or repr(O)
        if len(gens) == 1:
            return "Principal Prime Ideal of %s\nGenerator:\n    %r" % (name, gens[0])
        return "Prime Ideal of %s\nTwo element generators:\n    %s" % (name, "\n    ".join(map(repr, gens)))

    def _generators(self):
        K, p = self.P._K, self.P._p
        first = _MOrderElt(K, K(p)._c)
        O = first._magma_parent()
        f = self.P.residue_class_degree()
        if f == K.degree():
            return MSeq([first], O)
        if f > 1 and K.degree() > 3:
            raise MagmaError("generators for this residue degree are not supported yet", "'Decomposition'")
        second = self._second_generator()
        if second is None:
            raise MagmaError("cannot verify the second prime ideal generator", "'Decomposition'")
        return MSeq([first, second], O)

    def _magma_norm(self):
        if self.place:
            raise _bad_types("Norm", (self,), _located("Norm"))
        return self.P.norm()


def RamificationIndex(P):
    if isinstance(P, _MPrime):
        return P.P.ramification_index()
    raise _bad_types("RamificationIndex", (P,))


def Decomposition(*args):
    if len(args) != 2:
        raise _bad_types("Decomposition", args, _located("Decomposition"))  # (Decomposition(5): Magma's)
    O, p = args
    F = _field(O, "Decomposition", (O, p))
    if not _int(p):
        raise _bad_types("Decomposition", args, _located("Decomposition"))
    if p < 2 or not _sa.is_prime(p):
        text = "The second argument must be a positive prime number" if isinstance(O, _MOrder) else \
            "Argument 2 (%d) should be prime" % p
        raise MagmaError(text, "'Decomposition'", True, _located("Decomposition"))
    try:
        primes = F.primes_above(p)
    except ValueError as e:
        raise MagmaError(str(e), "'Decomposition'", True, _located("Decomposition"))
    place = not isinstance(O, _MOrder)
    ideals = [_MPrime(P, place) for P in primes]
    # Only ties need generator coordinates. Keep the numerical data
    # accessible even where printing the generators isn't modelled.
    norms = [P.norm() for P in primes]

    def key(I):
        norm = I.P.norm()
        g = I._second_generator() if norms.count(norm) > 1 else None
        # (by the generator's residues mod p, before any lift by p: Magma lists the prime of x^2 - 10 above 3 with
        # generator [4, 1], the lift of [1, 1], before the one with [2, 1])
        if g is None:
            return norm, []
        if F.degree() == 2:
            # (checked against Magma 2.18-5: above 2 the odd generator's first where the powers of a have even index;
            # above the rest a + c by c)
            w = g._magma_parent()._integral_basis()[1]
            if p == 2 and w._c[1].denominator % 2 == 0:
                return norm, [(c + 1) % p for c in g.coords]
            if w._c[0]:
                return norm, [int(g._c[0]) % p] if g._c[0].denominator == 1 else [c % p for c in g.coords]
        return norm, [c % p for c in g.coords]

    ideals.sort(key=key)
    return MSeq(MTuple([I, I.P.ramification_index()]) for I in ideals)


def Norm(x, sub=None):
    if sub is not None:
        if not _is_ff(x):
            raise MagmaError("Norm of these arguments is not supported yet", "'Norm'")
        return _ff_relative("Norm", x, sub)
    if isinstance(x, _MADE) and not isinstance(x, (_AbGroup, _AbElt)):
        if isinstance(x, _sfrac.PrincipalIdeal) and x.ring() is _sp.ZZ:
            return x.gen()
        raise MagmaError("Norm of this argument is not supported yet", "'Norm'")
    if hasattr(x, "_magma_norm"):
        return x._magma_norm()
    if _is_ff(x):
        return _ff_absolute("Norm", x)
    if isinstance(x, _NFElt):
        # (a rational: of an element of a field over the rationals, a
        # FldRatElt even when integral, as Magma's)
        return _in_ring(_sp.QQ, x.norm()) if isinstance(x.parent(), _NFField) else _m_num(x.norm())
    if isinstance(x, (int, _Fraction)) and not isinstance(x, bool):
        return x  # (the norm of an integer or rational is itself, as Magma's)
    if isinstance(x, MReal):
        return abs(x)  # (Magma's: Norm(-1.5) is 1.500...)
    if isinstance(x, _sp.Polynomial) and x.parent().base_ring() == _sp.QQ:
        return x  # (a polynomial over Q too, as Magma 2.18-5)
    if isinstance(x, _MVector):
        return sum((c * c for c in x), 0 * x._base(0))
    raise _bad_types("Norm", (x,))


@_signature("Trace", "FldRatElt", ret="FldRatElt")
@_signature("Trace", "RngIntElt", ret="RngIntElt")
def _trace_rational(x):
    return x


@_signature("Trace", "FldFinElt", ret="FldFinElt")
def _trace_ff(x):
    return _ff_absolute("Trace", x)


@_signature("Trace", "FldFinElt", "FldFin", ret="FldFinElt")
def _trace_ff_relative(x, F):
    return _ff_relative("Trace", x, F)


@_signature("Trace", "FldAlgElt", ret="RngElt")
def _trace_nf(x):
    return _in_ring(_sp.QQ, x.trace()) if isinstance(x.parent(), _NFField) else _m_num(x.trace())


@_signature("Trace", "RngOrdElt", ret="RngElt")
def _trace_order(x):
    return int(x.trace())


@_signature("Trace", "MtrxS", ret="RngElt")
def _trace_matrix(a):
    if a.nrows() != a.ncols():
        raise MagmaError("Argument 1 is not square", "'Trace'", True)
    return a.trace()


_unimplemented_signature("Trace", "RngUPolElt", ret="RngUPolElt")
_unimplemented_signature("Trace", "FldAlgElt", "Rng", ret="RngElt")
_unimplemented_signature("Trace", "RngOrdElt", "Rng", ret="RngElt")


def MinimalPolynomial(x, sub=None):
    _not_made("MinimalPolynomial", x, yet=_sfrac.QuotientElement)
    if _is_ff(x):
        return _ff_absolute("MinimalPolynomial", x) if sub is None else _ff_relative("MinimalPolynomial", x, sub)
    if sub is not None:
        raise MagmaError("MinimalPolynomial of these arguments is not supported yet", "'MinimalPolynomial'")
    if isinstance(x, _NFElt):
        f = x.minpoly()
        # (in the session's one ring over Q, as Magma's: printed in the name that ring has now, _<x> := ...)
        return _zq_ring(_sp.QQ)(f.list())
    if _num(x) and not isinstance(x, bool):
        # (X - x)
        return _zq_ring(_sp.QQ if isinstance(x, _Fraction) else _sp.ZZ)([-x, 1])
    return _polyparts().minimal_polynomial((x,))


class _MMatrix(_smat.Matrix):
    __slots__ = ()
    _magma_block = True

    def _magma_index(self, i):
        _check_index(self.nrows(), i)
        return _MVector(self._rows[i - 1], self._base)

    def _over_field(self):
        """This matrix over a number field in the class that computes there, or None for another ring."""
        return _sffmat.FFMatrix(self._base, self._rows) if isinstance(self._base, _MNumberField) and self._rows else None

    def det(self):
        M = self._over_field()
        return super().det() if M is None else M.det()

    def rank(self):
        M = self._over_field()
        return super().rank() if M is None else M.rank()

    def echelon_form(self):
        M = self._over_field()
        return super().echelon_form() if M is None else _nf_matrix(M.echelon_form(), self._base)

    def solve_left(self, B):
        M = self._over_field()
        return super().solve_left(B) if M is None else _nf_matrix(M.solve_left(_sffmat.FFMatrix(self._base, B._rows)), self._base)

    def __pow__(self, n):
        M = self._over_field() if _int(n) and n < 0 and self.is_square() else None
        if M is None:
            return super().__pow__(n)
        if M.det() == 0:
            raise MagmaError("Argument 1 is not invertible", "'^'", True, None)
        return _nf_matrix(M ** n, self._base)


def _nf_matrix(M, K):
    n, v = M.ncols(), M.list()
    return _MMatrix(K, [v[i:i + n] for i in range(0, len(v), n)], n)


class _MModMat(_MMatrix):
    """A square matrix of a module of matrices, Magma's RMatrixSpace or
    KMatrixSpace, not its matrix algebra: a product of matrices one of
    which is not square (A * Transpose(A)), and what Magma keeps there
    (checked against Magma 2.18, astra2's WA-026)."""
    __slots__ = ()

    def _magma_parent(self):
        s = _MModSpace(self._base, self.nrows())
        if _smat._is_sr(self._base):
            s._magma_ring = _matalg().kind_of(self)
        return s


class _MModSpace:
    """The parent of an _MModMat."""
    _magma_ring = None

    def __init__(self, base, n):
        self.base, self.n = base, n

    def __eq__(self, other):
        return isinstance(other, _MModSpace) and self.base is other.base and self.n == other.n and self._magma_ring == other._magma_ring

    def nrows(self):
        return self.n

    ncols = nrows

    def __hash__(self):
        return hash((_MModSpace, self.n))

    def __repr__(self):
        if self.base is _sa.QQ:
            return "Full KMatrixSpace of %d by %d matrices over Rational Field" % (self.n, self.n)
        K = self._magma_ring
        # (Magma's own short name of Integers(m) here)
        return "Full RMatrixSpace of %d by %d matrices over %s" % (self.n, self.n, "IntegerRing(%s)" % K[1].m if K and K[0] == "M" else "Integer Ring")


def _into_zq(R, x):
    """The scalar x as an element of R, the integers or the rationals, or None: by value, as Magma's coercion (4/2 and
    the polynomial 3 are integers, a residue or a prime field's element the integer it lifts to)."""
    if isinstance(x, _MResElt) or _is_ff(x):
        if R is not _sa.ZZ:
            return None
        try:
            return _ZZ(x)
        except MagmaError:
            return None
    if isinstance(x, _sp.Polynomial):
        if x.degree() > 0:
            return None
        x = x.list()[0] if x else 0
    return None if R is _sa.ZZ and _Fraction(x).denominator != 1 else R(x)


def _scaled(a, b, pos, op="*"):
    """The matrix or vector among a and b, over the integers or the rationals, times the other, a scalar, as Magma
    2.18-5: over its own ring when the scalar goes into it by value, else, of a matrix algebra, over the scalar's ring
    when its own goes into that; Magma's error if neither. An algebra's *:= goes by the scalar's ring alone (A *:= 4/2
    is over the rationals). None for what the shared product does: a Python int, an algebra's matrix
    times a polynomial that is not of its ring."""
    M, c = (b, a) if isinstance(b, _MATRIX_VALUES) else (a, b)
    R, vector = M._base, isinstance(M, _MVector)
    if R is not _sa.ZZ and R is not _sa.QQ or type(c) is int:
        return None
    if any(isinstance(x, _sp.Polynomial) for x in (M if vector else (x for row in M._rows for x in row))):
        return None  # (t*IdentityMatrix(Q, 2) says it is over Q, and has polynomials)
    square = not vector and M.is_square() and not isinstance(M, _MModMat)
    ff, poly = isinstance(c, _MResElt) or _is_ff(c), _zq_poly(c)
    if not (ff or poly or _num(c) and not isinstance(c, bool)):
        return None
    k = _into_zq(R, c)
    if poly and square and (k is None or op != "*"):
        return None
    if op == "*:=" and square and (ff or R is _sa.ZZ and not isinstance(c, int)):
        if ff and R is _sa.ZZ:
            raise MagmaError("*:= of an integer matrix by a residue (a matrix over its ring) is not supported yet", "'*:='", True, pos)
        if ff:
            raise _bad_types(op, (a, b), pos)
        k = None
    if k is None:
        if square and R is _sa.QQ and _is_ff(c):
            return None  # (over the finite field, in Magma: refused below)
        if ff or not square:
            raise _incompatible("C", op, a, b, pos)
        R = _sa.QQ
        k = R(c)
    if vector:
        return M._in_space(_MVector((k * x for x in M), R))
    return (_MModMat if isinstance(M, _MModMat) else _MMatrix)(R, [[k * R(x) for x in row] for row in M._rows], M.ncols())


def _mod_like(M, r):
    """r, made from M by Transpose, HermiteForm or EchelonForm: of M's
    module of matrices when M is (as Magma's)."""
    return _MModMat(r._base, r._rows, r.ncols()) if isinstance(M, _MModMat) and r.is_square() else r


def _mod_result(r, op, a, b=None):
    """r = a op b (b None: -a), a square matrix result kept in a module of
    matrices as Magma's (checked against Magma 2.18): a product with a
    factor not square, or with one of a module (the other a matrix or a
    scalar); a sum or difference of two of a module (with an algebra's
    matrix it is the algebra's); -B, B^n, B / c of one."""
    if isinstance(r, _MNFElt) and any(isinstance(x, (_MOrderElt, _MOrderFraction)) for x in (a, b)):
        return _order_result(r, op, a, b)
    if isinstance(a, _smat.Matrix) and not isinstance(r, _smat.Matrix) and type(r) is _sffmat.FFMatrix:
        r = _nf_matrix(r, a.base_ring())  # (a power over a number field, which that class computes)
    if not isinstance(r, _smat.Matrix) or r.nrows() != r.ncols():
        return r
    ma, mb = isinstance(a, _MModMat), isinstance(b, _MModMat)
    if op == "*" and isinstance(a, _smat.Matrix) and isinstance(b, _smat.Matrix):
        mod = ma or mb or a.nrows() != a.ncols() or b.nrows() != b.ncols()
    elif op == "*":
        mod = ma or mb
    elif op in ("+", "-") and b is not None:
        mod = ma and mb
    else:
        mod = ma
    return _MModMat(r._base, r._rows, r.ncols()) if mod else r


def _first_now(x):
    """The first defined element that the sequence x has now, None without one or for a range: its value, where
    _first_defined's only stands for the universe (Q[1] := [1, 2] doesn't change that one)."""
    return None if isinstance(x, MRange) else next((y for y in x if y is not _UNDEF), None)


def _vector_row(V, x):
    """The entries of the vector V!x, x a sequence, and Magma's words for the k-th that isn't in V's ring: x's own elements,
    or those of its one row, V![[1, 2]].  (Checked against Magma 2.18-5.)"""
    size = lambda s: s.size() if isinstance(s, MRange) else len(s)
    k, row = size(x), _first_now(x)
    if isinstance(row, (_MVector, _MFFVec)):
        raise MagmaError("Illegal coercion\nLHS: %s\nRHS: [%s]" % (V._cat(), _type_of(row)), "'!'", False)
    rows = isinstance(row, (MSeq, MRange)) and k != V.n
    if k != (1 if rows else V.n):
        raise MagmaError("Sequence argument length (%d) should be %d to be coerced into a matrix or vector" % (k, 1 if rows else V.n), "'!'", True)
    if not rows:
        return x, "Cannot coerce sequence element %d into the coefficient ring"
    if size(row) != V.n:
        raise MagmaError("All sequences in sequence must have %d elements for coercion into this matrix" % V.n, "'!'", True)
    return row, "Cannot coerce element %d of sequence 1 into the coefficient ring"


class _MVectorSpace:
    """The parent of a vector: Magma's full vector space (over the
    rationals) or RSpace (over the integers) of a degree (ModTupFld,
    ModTupRng), made by VectorSpace, KSpace and RSpace too.  V.i is its
    i-th unit vector; V!x, x in V, #V and Dimension(V) as Magma's (checked
    against Magma 2.18)."""

    _magma_block = True  # (printed on a line of its own after other values, as Magma's)

    def __init__(self, base, n):
        self.base, self.n = base, n

    def __repr__(self):
        if self.base is _sa.QQ:
            return "Full Vector space of degree %d over Rational Field" % self.n
        return "Full RSpace of degree %d over Integer Ring" % self.n

    def __eq__(self, other):
        return isinstance(other, _MVectorSpace) and (other.base, other.n) == (self.base, self.n)

    def __hash__(self):
        return hash((self.n, self.base is _sa.QQ))

    def _cat(self):
        return "ModTupFld" if self.base is _sa.QQ else "ModTupRng"

    def _vector(self, items):
        # (a vector of degree 0 prints as Magma's empty matrix: not modelled)
        if not self.n:
            raise MagmaError("a vector of degree 0 is not supported yet")
        return _MVector(items, self.base)

    def _magma_dimension(self):
        return self.n

    def _magma_degree(self):
        return self.n

    def _magma_card(self):
        raise MagmaError("Cardinality is infinite or not feasibly computable", "'#'", True)

    def _magma_gen(self, i):
        if isinstance(i, bool) or not isinstance(i, int):
            raise _bad_types(".", (self, i))
        if not 1 <= i <= self.n:
            raise MagmaError("Argument 2 (%d) should be in the range [1 .. %d]" % (i, self.n), "'.'", True)
        return self._unit(i - 1)

    def _unit(self, k):
        return self._vector([1 if j == k else 0 for j in range(self.n)])

    def _magma_contains(self, x):
        if isinstance(x, _MVector):
            if x._base is not self.base or len(x) != self.n:
                raise MagmaError("Arguments are not compatible", "'in'", True)
            return True
        if isinstance(x, (_MFFVec, _MFFMat, _smat.Matrix)):
            raise MagmaError("membership of this in a vector space is not supported yet", "'in'", True)
        raise MagmaError("Bad argument types", "'in'", True)

    def _magma_coerce(self, x):
        R = _QQ if self.base is _sa.QQ else _ZZ
        if isinstance(x, _MVector):
            if x._base is self.base and len(x) == self.n:
                # (already V's: not copied, vectors are never changed in
                # place; a subspace's vector becomes V's, as Magma's)
                return x if getattr(x, "_space", None) is None else _MVector(list(x), self.base)
            if len(x) != self.n:
                raise MagmaError("Arguments have incompatible degrees\nLHS: %s\nRHS: %s" % (self._cat(), _type_name(x)), "'!'", True)
            if self.base is _sa.ZZ and any(_Fraction(a).denominator != 1 for a in x):
                raise MagmaError("Cannot coerce element from source coefficent ring into the destination coefficient ring", "'!'", True)
            return self._vector([int(a) for a in x] if self.base is _sa.ZZ else list(x))
        if isinstance(x, (MSeq, MRange)):
            # V![a, b, ...]: a vector of the sequence's elements, each in the coefficient ring as R!a is: a sequence
            # too, [1, 2] being the rational 1/2 (a range is none)
            row, words = _vector_row(self, x)
            out = []
            for k, a in enumerate(row):
                if isinstance(a, bool):
                    y = None
                elif isinstance(a, (int, _Fraction)):
                    y = _coerce_struct(a, R)
                elif isinstance(a, MSeq):
                    try:
                        y = _coerce(R, a)
                    except MagmaError:
                        y = _NOCOERCE
                else:
                    y = _NOCOERCE if isinstance(a, (str, MRange, _MVector, _MFFVec)) else None  # (a string: Magma's words)
                if y is None:
                    raise MagmaError("coercion of a sequence of these elements into a vector space is not supported yet", "'!'", True)
                if y is _NOCOERCE:
                    raise MagmaError(words % (k + 1), "'!'", True)
                out.append(y)
            return self._vector(out)
        if isinstance(x, int) and not isinstance(x, bool) and x == 0:
            return self._vector([0] * self.n)
        if isinstance(x, (int, _Fraction, str)):
            # (a boolean, a string too: Magma's words)
            raise MagmaError("Illegal coercion\nLHS: %s\nRHS: %s" % (self._cat(), _type(x)), "'!'", True)
        raise MagmaError("coercion of a %s into a vector space is not supported yet" % _type_of(x), "'!'", True)


class _MVector(list):
    """A vector of Magma's (a row), over the integers or the rationals:
    printed (1 2 3), added, negated, scaled, and multiplied by a matrix on
    the right, v * A, as Magma does."""

    def __init__(self, items=(), base=None):
        items = list(items)
        if base is None:
            base = _sa.QQ if any(isinstance(x, _Fraction) and not isinstance(x, int) for x in items) else _sa.ZZ
        # (a rational vector's entries are rationals, the integral ones too:
        # FldRatElt, as Magma's; CORR-DFC-2)
        list.__init__(self, [_qelt(x) if base is _sa.QQ else x for x in items])
        self._base = base

    def _magma_index(self, i):
        _check_index(len(self), i)
        return self[i - 1]

    def _magma_parent(self):
        S = getattr(self, "_space", None)
        return S if S is not None else _MVectorSpace(self._base, len(self))

    def _in_space(self, v, *others):
        """v, of this vector's subspace when it and others are all of it."""
        S = _space_of(self, *others)
        if S is not None:
            v._space = S
        return v

    def _magma_card(self):
        raise _bad_types("#", [self])

    def __repr__(self):
        cells = [_inline(x) for x in self]
        w = max(len(c) for c in cells) if cells else 0
        return "(" + " ".join(c.rjust(w) for c in cells) + ")"

    def _with(self, o, op, name):
        # (vectors of one length over one ring: a Z-vector and a Q-vector
        # don't meet, as Magma's, CORR-DFC-3)
        if not isinstance(o, _MVector) or len(o) != len(self) or o._base is not self._base:
            raise _bad_types(name, [self, o])
        return self._in_space(_MVector((op(a, b) for a, b in zip(self, o)), self._base), o)

    def _magma_eq(self, o, op):
        if not isinstance(o, _MVector) or o._base is not self._base:
            raise _bad_types(op, [self, o])
        if len(o) != len(self):
            raise MagmaError("Arguments are not compatible\nArgument types given: %s, %s" % (_ext_type(self), _ext_type(o)), "'%s'" % op, True)
        return all(a == b for a, b in zip(self, o))

    def __truediv__(self, o):
        if self._base is not _sa.QQ or isinstance(o, bool) or not isinstance(o, (int, _Fraction)):
            raise MagmaError("dividing a vector over the integers, or by this, is not supported yet", "'/'", True)
        if o == 0:
            raise MagmaError("Division by zero", "'/'", True)
        return self._in_space(_MVector((a / o for a in self), self._base))

    def __add__(self, o):
        return self._with(o, lambda a, b: a + b, "+")

    def __sub__(self, o):
        return self._with(o, lambda a, b: a - b, "-")

    def __neg__(self):
        return self._in_space(_MVector((-a for a in self), self._base))

    def __mul__(self, o, left=False):
        if isinstance(o, _smat.Matrix):
            # v * A: the row vector times the matrix, over one ring (CORR-DFC-3)
            if o._base is not self._base:
                raise MagmaError("Arguments have incompatible coefficient rings", "'*'", True)
            if o.nrows() != len(self):
                raise _bad_types("*", [self, o])
            return _MVector((sum((a * r[j] for a, r in zip(self, o._rows)), 0) for j in range(o.ncols())), self._base)
        if isinstance(o, (int, _Fraction)) and not isinstance(o, bool):
            # (a rational scalar times an integral vector only when it is
            # an integer, as Magma's)
            if self._base is _sa.ZZ and _Fraction(o).denominator != 1:
                types = ("FldRatElt", _ext_type(self)) if left else (_ext_type(self), "FldRatElt")
                raise MagmaError("Arguments are not compatible\nArgument types given: %s, %s" % types, "'*'", True)
            return self._in_space(_MVector((a * (int(o) if self._base is _sa.ZZ else o) for a in self), self._base))
        raise _bad_types("*", [self, o])

    def __rmul__(self, o):
        if isinstance(o, (int, _Fraction)) and not isinstance(o, bool):
            return self.__mul__(o, left=True)  # (o on the left: its words name it first)
        raise _bad_types("*", [o, self])

    def __eq__(self, o):
        return isinstance(o, _MVector) and list.__eq__(self, o)

    def __ne__(self, o):
        return not self == o

    __hash__ = None


def _vector_items(Q):
    """Q's elements, its size admitted first: a lazy range is never
    expanded past the collection bound (HARD-DFC-1)."""
    n = Q.size() if isinstance(Q, MRange) else len(Q)
    if n > _COLLECT_MAX:
        raise _collect_refusal("A vector of more than %d entries")
    return list(Q)


def _vector_base(R):
    if R is _ZZ:
        return _sa.ZZ
    if R is _QQ:
        return _sa.QQ
    raise MagmaError("Vector over a ring other than the integers or the rationals is not supported yet", "'Vector'")


@_signature("Vector", "SeqEnum", ret="ModTupRngElt")
def _vector_seq(Q):
    """A vector of the elements of Q, over their universe (the integers, or
    the rationals with a rational among them)."""
    items = _vector_items(Q)
    if any(isinstance(x, bool) or not isinstance(x, (int, _Fraction)) for x in items):
        raise MagmaError("Vector of these elements is not supported yet: only integers and rationals", "'Vector'")
    if not items:
        raise MagmaError("Vector of an empty sequence is not supported yet", "'Vector'")
    # (over the sequence's universe: the rationals when declared, inferred,
    # or holding a rational, CORR-DFC-2)
    q = getattr(Q, "universe", None) is _QQ or getattr(Q, "_inf", None) is _QQ or \
        any(isinstance(x, _Fraction) and not isinstance(x, int) for x in items)
    return _MVector(items, _sa.QQ if q else _sa.ZZ)


def _vector_space(name, args, field):
    """VectorSpace(K, n), KSpace(K, n) (field) and RSpace(R, n): the full
    space of degree n over a finite field, the rationals or (RSpace) the integers, as
    Magma's; the degree at most _COLLECT_MAX, since V.i makes n entries."""
    if name != "RSpace" and ((len(args) == 1 and isinstance(args[0], MModSym)) or (len(args) == 2 and all(isinstance(a, _MFinField) for a in args))):
        # (a space of modular symbols' own vector space; a field as a vector space over a subfield: not modelled)
        raise MagmaError("%s of a %s is not supported yet" % (name, ", ".join(_type_of(a) for a in args)), "'%s'" % name)
    if len(args) != 2 or isinstance(args[1], bool) or not isinstance(args[1], int) or \
            not (args[0] is _ZZ or args[0] is _QQ or _is_struct(args[0]) or isinstance(args[0], (_MFinField, _MResRing))):
        raise _bad_types(name, args, _located(name))
    R, n = args
    if field and R is _ZZ:
        raise _arg_error(name, "Argument 1 is not a field")
    if R is not _ZZ and R is not _QQ and not isinstance(R, _MFinField):
        raise MagmaError("%s over a %s is not supported yet" % (name, _type_of(R)), "'%s'" % name)
    if n < 0:
        raise _arg_error(name, "Argument 2 (%d) should be >= 1" % n)
    if n > _COLLECT_MAX:
        raise _collect_refusal("A vector space of degree more than %d")
    if isinstance(R, _MFinField):
        return _MFFVecSpace(R, n)
    return _MVectorSpace(_sa.QQ if R is _QQ else _sa.ZZ, n)


def VectorSpace(*args):
    return _vector_space("VectorSpace", args, True)


def KSpace(*args):
    return _vector_space("KSpace", args, True)


def RSpace(*args):
    return _vector_space("RSpace", args, False)


def _unit_vectors(name, V):
    # (n vectors of n entries: admitted by n^2, the entries made)
    if V.n * V.n > _COLLECT_MAX:
        raise _collect_refusal("Vectors with more than %d entries in all")
    return [V._unit(k) for k in range(V.n)]


def _vspace_admit(V, count, where):
    """A collection of count vectors over the declared vector space V,
    admitted by its total entries, count * n <= _COLLECT_MAX, before any
    vector is coerced, copied or keyed (daybreak2's limits review: m items
    and the degree n are each bounded, their product was not)."""
    if count * V.n > _COLLECT_MAX:
        raise _collect_refusal("A collection of vectors with more than %d entries in all")


def Generators(V):
    """Generators of a prime ideal, or the unit vectors of a full
    vector space as a set (Magma lists them
    in an order of its own: a set of two or more is not printed)."""
    if isinstance(V, _MPrime) and not V.place:
        return V._generators()
    if isinstance(V, _MSubspace):
        if V.ff:
            # (a set of vectors over a finite field isn't modelled)
            raise MagmaError("Generators of a subspace over a finite field is not supported yet", "'Generators'")
        return MSet(V._basis(), "set", V)
    if _is_perm_group(V) and getattr(V, "computed", False):
        V.public_gens()  # Only the trivial computed subgroup has known generators.
        return MSet([], "set", V)
    if not isinstance(V, _MVectorSpace):
        raise MagmaError("Generators of a %s is not supported yet" % _type_of(V), "'Generators'")
    return MSet(_unit_vectors("Generators", V), "set", V)


def Zero(R):
    """The zero of the integers, the rationals or a full vector space."""
    if R is _ZZ:
        return 0
    if R is _QQ:
        return _qelt(0)
    if isinstance(R, _AbGroup):
        return R._magma_coerce(0)
    if isinstance(R, _MVectorSpace):
        return R._vector([0] * R.n)
    if isinstance(R, _MSubspace):
        return R._vec([R.base.K(0) if R.ff else 0] * R.n)
    if isinstance(R, _MFFVecSpace):
        return _MFFVec(R.F, [R.F.K(0)] * R.n)
    if isinstance(R, int) and not isinstance(R, bool):
        raise _bad_types("Zero", (R,))
    raise MagmaError("Zero of a %s is not supported yet" % _type_of(R), "'Zero'")


@_signature("Vector", "Rng", "SeqEnum", ret="ModTupRngElt")
def _vector_ring(R, Q):
    """A row vector with the entries of Q coerced into R."""
    if isinstance(R, _MFinField):
        items = _vector_items(Q)
        if not items:
            raise _Refusal("Vector of an empty sequence over a finite field is not supported yet", "'Vector'")
        budget = [_ffsub.WORK]
        entries = []
        for i, x in enumerate(items):
            try:
                entries.append(R._magma_coerce(x, budget))
            except _Refusal:
                raise
            except MagmaError:
                raise _Refusal("Vector with entry %d in this field is not supported yet" % (i + 1), "'Vector'") from None
        return _MFFVec(R, entries)
    base = _vector_base(R)
    items = _vector_items(Q)
    out = []
    for x in items:
        y = _coerce_struct(x, R)
        if y is _NOCOERCE or y is None:
            raise MagmaError("Vector: an element can't be coerced into the ring", "'Vector'")
        out.append(y)
    return _MVector(out, base)


# Solution's exact elimination: at most this many entry operations (about
# a 58 by 58 system; its rational entries grow as it goes)
_SOLVE_WORK = 2 * 10 ** 5


@_signature("Solution", "RngIntElt", "RngIntElt", "RngIntElt", ret="RngIntElt, RngIntElt")
def _solution_congruence(a, b, m):
    """The least x >= 0 with a*x = b modulo m and the modulus of all solutions, or -1."""
    if m < 1:
        raise _arg_error("Solution", "The modulus must be a positive integer, not %d" % m, _Fault)
    g = _math.gcd(a, m)
    if b % g:
        return -1
    n = m // g
    return _multi([b // g * pow(a // g, -1, n) % n, n])


@_signature("Solution", "SeqEnum", "SeqEnum", "SeqEnum", ret="RngIntElt")
def _solution_congruences(A, B, M):
    """The least x >= 0 with A[i]*x = B[i] modulo M[i] for every i, or -1."""
    if not all(_int(x) for Q in (A, B, M) for x in Q):
        raise _bad_types("Solution", (A, B, M))
    if not len(A):
        raise _arg_error("Solution", "Sequence argument 1 must be non-empty")
    if not len(A) == len(B) == len(M):
        raise _arg_error("Solution", "Lengths of sequence arguments should be the same")
    x, n = 0, 1
    for a, b, m in zip(A, B, M):
        r = _solution_congruence(a, b, m)
        if r == -1:
            return -1
        # x + n*t = y modulo k
        y, k = r
        s = _solution_congruence(n, y - x, k)
        if s == -1:
            return -1
        x, n = x + n * list(s)[0], n * list(s)[1]
    return x


@_signature("Solution", "MtrxS", "ModTupRngElt", ret="ModTupRngElt")
def _solution(A, w):
    """The vector v with v * A = w: the unique solution, over A's ring."""
    m, n = A.nrows(), A.ncols()
    if A._base is not w._base:
        raise MagmaError("Arguments have incompatible coefficient rings", "'Solution'", True)
    if len(w) != n:
        raise _bad_types("Solution", [A, w])
    # (exact elimination takes about m * n * min(m, n) rational operations,
    # whose entries grow: admitted before the system is copied, HARD-DFC-3)
    if m * n * min(m, n) > _SOLVE_WORK:
        raise MagmaError("Solution of a system of more than %d (rows times columns times the smaller) steps is not supported yet"
                         % _SOLVE_WORK, "'Solution'")
    # the system sum_i v_i A[i][j] = w_j: rows are the equations (one for
    # each column j), columns the unknowns v_i, then the right-hand side
    rows = [[_Fraction(A._rows[i][j]) for i in range(m)] + [_Fraction(w[j])] for j in range(n)]
    piv, r = [], 0
    for c in range(m):
        k = next((k for k in range(r, n) if rows[k][c] != 0), None)
        if k is None:
            continue
        rows[r], rows[k] = rows[k], rows[r]
        lead = rows[r][c]
        rows[r] = [x / lead for x in rows[r]]
        for k2 in range(n):
            if k2 != r and rows[k2][c] != 0:
                f = rows[k2][c]
                rows[k2] = [a - f * b for a, b in zip(rows[k2], rows[r])]
        piv.append(c)
        r += 1
    if any(row[m] != 0 for row in rows[r:]):
        raise _arg_error("Solution", "No solution exists")
    if r < m:
        # (more than one solution: Magma returns a particular one of its
        # own choosing, which Sagebrush doesn't reproduce)
        raise MagmaError("Solution of a system with more than one solution is not supported yet", "'Solution'")
    v = [rows[piv.index(c)][m] for c in range(m)]
    base = _sa.QQ if (A._base is _sa.QQ or w._base is _sa.QQ) else _sa.ZZ
    if base is _sa.ZZ and any(x.denominator != 1 for x in v):
        raise _arg_error("Solution", "No solution exists")
    return _MVector((x if base is _sa.QQ else int(x) for x in v), base)


@_signature("Submatrix", "Mtrx", "RngIntElt", "RngIntElt", "RngIntElt", "RngIntElt", ret="Mtrx")
def _submatrix(A, i, j, p, q):
    """The p by q submatrix of A whose top left entry is A[i][j]."""
    import _magma_matrix
    return _magma_matrix._submatrix(A, i, j, p, q)


def _mmat(M):
    # (its number of columns too: a matrix with no rows keeps it, WA-024)
    return _MMatrix(M._base, M._rows, M.ncols())


def _vector_universe_base(V):
    if isinstance(V, _MFFVecSpace):
        return V.F
    return V.base if isinstance(V, (_MVectorSpace, _MSubspace)) else None


def _matrix_vector_base(Q):
    """The common base of a sequence of vector rows, or None for other inputs."""
    if not isinstance(Q, MSeq):
        return None
    if not Q:
        return _vector_universe_base(Q.universe)
    if isinstance(Q[0], _MFFVec):
        F = Q[0].F
        return F if all(isinstance(r, _MFFVec) and r.F is F for r in Q) else None
    # Integral entries still have a rational base if any row does.
    base = _sa.ZZ
    for r in Q:
        if not isinstance(r, _MVector):
            return None
        if r._base is _sa.QQ:
            base = _sa.QQ
    return base


def _matrix_shape(m, n, name):
    # A matrix with no columns still has one list per row (HARD-DE1-1).
    if m * n > _COLLECT_MAX or max(m, n) > _COLLECT_MAX:
        raise _collect_refusal("A matrix of more than %d entries, rows or columns")


def _matrix_entries(m, n, ent, err, coerce=None):
    """Matrix(R, m, n, Q)'s Q in Magma's other documented forms, as a flat
    list of m*n entries: a sequence of m rows of length n ([[1, 2], [3,
    4]], a row a range too), or a sequence of triples <i, j, x> (the other
    entries 0; a later triple for the same place wins, each checked first:
    coerce(x) returns its image or None).  Anything else is returned as is:
    a flat range never listed (its length is the caller's to check), in
    Magma's words (checked against Magma 2.18)."""
    if isinstance(ent, MRange):
        return ent
    size = lambda r: r.size() if isinstance(r, MRange) else len(r)
    items = list(ent)
    # With a supplied ring (coerce), check the vector count before treating
    # the vectors as lists of entries (Magma 2.18-5).
    if coerce is not None and _matrix_vector_base(ent) is not None:
        if len(items) != m:
            raise err("Length of argument 4 is not %d" % m)
        if items and isinstance(items[0], _MFFVec):
            items = [r.v for r in items]
    if items and all(isinstance(t, MTuple) and len(t) == 3 for t in items):
        if any(isinstance(t[2], (MSeq, MRange, MSet, MTuple, list)) for t in items):
            # (a collection as an entry: the triples' universe isn't one,
            # said before any is used, a range never listed: Magma 2.18's)
            raise err("Universe of sequence must be car<Z, Z, R> for some ring R")
        x = items[0][2]
        out = [x - x if isinstance(x, _MResElt) else 0] * (m * n)  # (the others: a residue 0 among residues)
        for k, t in enumerate(items, 1):
            i, j, x = t
            for c, v, top in ((1, i, m), (2, j, n)):
                if not _int(v) or not 1 <= v <= top:
                    raise err("Component %d of sequence entry %d (%s) is not in range [1 .. %d]" % (c, k, _inline(v), top))
            if coerce is not None:
                x = coerce(x)
                if x is None:
                    raise err("Component 3 of sequence entry %d not coercible into ring" % k)
            out[(i - 1) * n + (j - 1)] = x
        return out
    if items and all(isinstance(r, (MSeq, MRange, list)) for r in items):
        if len(items) != m:
            raise err("Sequence should have length %d" % (m * n))
        for k, r in enumerate(items, 1):
            if size(r) != n:
                raise err("Element %d of sequence does not have length %d" % (k, n))
        return [x for r in items for x in r]
    return ent


def _matrix_fits(R, x):
    """Whether x goes into the integers or the rationals (R), as a matrix
    entry."""
    if isinstance(x, bool) or not isinstance(x, (int, _Fraction)):
        return False
    return R is _QQ or _Fraction(x).denominator == 1


def Matrix(*args):
    if 1 <= len(args) <= 2 and isinstance(args[-1], (_smat.Matrix, _MVector) + _FFLIN):
        import _magma_matrix
        return _magma_matrix.matrix_from(args)
    R = None
    # Vector rows need both dimensions unless all three parameters are inferred.
    if len(args) == 2 or (len(args) == 3 and _is_ring(args[0])):
        if _matrix_vector_base(args[-1]) is not None:
            raise _bad_types("Matrix", args)
    if args and isinstance(args[0], _MFinField):
        F, args = args[0], args[1:]
        if len(args) == 2 and _int(args[0]) and isinstance(args[1], (MSeq, MRange, list)):
            args = _matrix_by_columns(F, *args)
        return _ffm_matrix(F, args)
    if args and args[0] in (_ZZ, _QQ):
        R, args = args[0], args[1:]
    base = _sa.ZZ if R is _ZZ else _sa.QQ if R is _QQ else None
    # (the shape checked before any entry is used, in Magma's words, never
    # a Python error or a silently shortened matrix: checked against Magma
    # 2.18)
    err = lambda msg: MagmaError(msg, "'Matrix'", True)
    size = lambda r: r.size() if isinstance(r, MRange) else len(r)
    if len(args) == 2 and _int(args[0]) and isinstance(args[1], (MSeq, MRange, list)):
        args = _matrix_by_columns(R, *args)
    if len(args) == 3:
        m, n, ent = args
        if not (_int(m) and _int(n)) or not isinstance(ent, (MSeq, MRange, list)):
            raise _bad_types("Matrix", ((R,) if R is not None else ()) + tuple(args))
        if m < 0 or n < 0:
            raise MagmaError("a matrix with a negative number of rows or columns is not supported yet", "'Matrix'")
        _matrix_shape(m, n, "Matrix")
        if R is None:
            base = _matrix_vector_base(ent)
            # Count vectors before stripping their ring and treating them as lists.
            if base is not None and len(ent) != m:
                raise err("Length of argument 3 is not %d" % m)
            if isinstance(base, _MFinField):
                return _ffm_matrix(base, (m, n, [r.v for r in ent]))
        ent = _matrix_entries(m, n, ent, err, None if R is None else (lambda x: x if _matrix_fits(R, x) else None))
        k = size(ent)
        if k == 0:
            # An empty vector sequence supplies its ring even without rows.
            if base is None:
                raise err("Illegal null sequence")
            ent = [0] * (m * n)
        elif k != m * n:
            raise err("Sequence should have length %d" % (m * n))
        else:
            ent = list(ent)
        rows = [ent[i * n:(i + 1) * n] for i in range(m)]
        if m == 0 or n == 0:
            # (no rows or no columns: both numbers kept, as Magma's,
            # Matrix(Integers(), 0, 3, []) has 3 columns, the correctness review WA-024)
            return _MMatrix(base if base is not None else _sa.ZZ, rows, n)
    elif len(args) == 1 and isinstance(args[0], (MSeq, list)):
        Q = args[0]
        if len(Q) > _COLLECT_MAX:
            raise _collect_refusal("A matrix of more than %d entries, rows or columns")
        if R is None:
            base = _matrix_vector_base(Q)
            if isinstance(base, _MFinField):
                return _ffm_matrix(base, ([r.v for r in Q],))
            if not Q and base is not None:
                return _MMatrix(base, [], Q.universe.n)
        if any(not isinstance(r, (MSeq, MRange, list)) for r in Q):
            raise _bad_types("Matrix", ((R,) if R is not None else ()) + tuple(args))
        w = size(Q[0]) if len(Q) else 0
        for k, r in enumerate(Q):
            if size(r) != w:
                raise err("Element %d of sequence does not have length %d" % (k + 1, w))
        if len(Q) * w > _COLLECT_MAX:
            raise _collect_refusal("A matrix of more than %d entries")
        rows = [list(r) for r in Q]
    else:
        raise MagmaError("Matrix with these arguments is not supported yet", "'Matrix'")
    if any(isinstance(e, (bool, str, _MPerm)) for r in rows for e in r):
        # (a string or boolean entry: Magma's Bad argument types, never
        # read as a number)
        if R is None and len(args) == 1:
            raise err("Inner sequences do not contain ring elements")
        raise _bad_types("Matrix", (() if R is None else (R,)) + tuple(args))
    if R is _ZZ:
        for k, x in enumerate(e for r in rows for e in r):
            if not _int(x) and not (isinstance(x, _Fraction) and x.denominator == 1):
                raise err("Cannot coerce sequence element %d into the coefficient ring" % (k + 1))
    if base is None:
        F, rows = _matrix_field(rows)
        if F is not None:
            return _ffm_matrix(F, (rows,))
    M = _smat.matrix(base, rows) if base is not None else _smat.matrix(rows)
    return _mmat(M)


def _matrix_by_columns(R, n, Q):
    """The arguments m, n, Q of Matrix(n, Q) and Matrix(R, n, Q), n the number of columns."""
    k = Q.size() if isinstance(Q, MRange) else len(Q)
    if not isinstance(Q, MRange) and any(isinstance(x, (bool, str, _MPerm, MSeq, MRange, MSet, MRec, list, tuple, _MFFVec, _MVector)) or _is_struct(x) for x in Q):
        raise _bad_types("Matrix", (() if R is None else (R,)) + (n, Q))
    err = lambda msg: MagmaError(msg, "'Matrix'", True)
    if n < 0:
        raise err("Argument %d (%d) should be >= 0" % (1 if R is None else 2, n))
    if not n and k:
        raise err("Sequence should have length 0")
    if n and k % n:
        raise err("Sequence length (%d) is not a multiple of %d" % (k, n))
    if not k and R is not None:
        raise MagmaError("a matrix with no rows or no columns is not supported yet", "'Matrix'")
    return k // n if n else 0, n, Q


def _matrix_field(rows):
    """The smallest finite field with all the entries, some of them elements
    of one and the others integers, and the entries in it; None and the rows
    when no entry is in a finite field."""
    flat = [x for r in rows for x in r]
    if not any(map(_is_ff, flat)):
        return None, rows
    if not all(_is_ff(x) or _int(x) for x in flat):
        raise MagmaError("No valid universe containing all elements", "[ ... ]", True)
    it = iter(_ff_universe([x for x in flat if _is_ff(x)], "[ ... ]"))
    rows = [[next(it) if _is_ff(x) else x for x in r] for r in rows]
    return _ffwrap(next(x for r in rows for x in r if _is_ff(x)).parent()), rows


# ------------------------------------------------------------------ matrices over finite fields

# The work one matrix operation may take, in products of entries
# (one over an extension field counting as
# _FFPOLY_EXT of them), admitted before it starts: a product's m n p, an
# elimination's (Determinant, Rank, an inverse) n^3, a power's n^3 for each
# squaring and multiplication.
_MATRIX_WORK = 2 * 10 ** 6


def _matrix_admit(work, base, what, where):
    finite = isinstance(base, _MFinField)
    if finite and base.n != 1:
        work *= _FFPOLY_EXT
    if work > _MATRIX_WORK:
        if finite:
            raise MagmaError("%s of matrices over a finite field of more than %d entry products is not supported yet"
                             % (what, _MATRIX_WORK), where, True)
        raise MagmaError("%s exceeds the matrix work limit of %d entry products" % (what, _MATRIX_WORK), where, True)


def KMatrixSpace(K, m, n):
    if not isinstance(K, _MFinField) or not _int(m) or not _int(n) or m < 0 or n < 0:
        raise MagmaError("KMatrixSpace of these arguments is not supported yet", "'KMatrixSpace'")
    _matrix_shape(m, n, "KMatrixSpace")
    return _MFFMatSpace(K, m, n, True)


class _MFFMatSpace:
    """The parent of a matrix over a finite field: Magma's full matrix
    algebra (square) or KMatrixSpace."""

    def __init__(self, F, m, n, mod=False):
        # (mod: the square matrices as a module, which no scalar goes into)
        self.F, self.m, self.n, self.mod = F, m, n, mod and m == n
        self.algebra = m == n and not self.mod

    def _magma_dimension(self):
        return self.m * self.n

    def _magma_card(self):
        return self.F.q ** self._magma_dimension()

    def __repr__(self):
        if self.algebra:
            return "Full Matrix Algebra of degree %d over %s" % (self.m, _gf_name(self.F))
        return "Full KMatrixSpace of %d by %d matrices over %s" % (self.m, self.n, _gf_name(self.F))

    def _magma_eq(self, o, op):
        if isinstance(o, _MFFMatSpace):
            if o.F is self.F:
                return (o.m, o.n) == (self.m, self.n)
            if o.F.p != self.F.p and self.algebra and o.algebra:
                raise MagmaError("Arguments are not compatible\nArgument types given: AlgMat[FldFin], AlgMat[FldFin]", "'%s'" % op, True)
            raise _FFRefusal("comparison of matrix spaces over two finite fields is not supported yet", "'%s'" % op, True)
        raise MagmaError("comparison of a matrix space over a finite field with this is not supported yet", "'%s'" % op, True)


_MATRIX_VALUES = (_smat.Matrix, _MVector)
_MATRIX_SPACES = (_smat.MatrixSpace_, _MModSpace, _MFFMatSpace)


def _matrix_space_data(s):
    if isinstance(s, _MFFMatSpace):
        return s.F, s.m, s.n
    if isinstance(s, _MModSpace):
        return s.base, s.n, s.n
    return s.base_ring(), s.nrows(), s.ncols()


def _matrix_scalar(base, m, n, x, paid=None, where="'!'"):
    """The diagonal entry for a scalar in this space, or None."""
    if m != n:
        return None
    if isinstance(base, _MFinField):
        return _ff_into(base, x, paid, where) if _ff_scalar(x) else None
    return x if _matrix_fits(_QQ if base is _sa.QQ else _ZZ, x) else None


def _matrix_coerce(s, x):
    base, m, n = _matrix_space_data(s)
    if _smat._is_sr(base) and getattr(s, "_magma_ring", None):
        return _matalg().into_ring(s, x)
    if not isinstance(x, (_smat.Matrix, _MFFMat)):
        if getattr(s, "mod", False):
            raise MagmaError("Illegal coercion\nLHS: ModMatFld\nRHS: %s" % _type_of(x), "'!'")
        c = _matrix_scalar(base, m, n, x)
        if c is None:
            raise MagmaError("Illegal coercion", "'!'")
        zero = base.K(0) if isinstance(s, _MFFMatSpace) else 0
        rows = [[c if i == j else zero for j in range(n)] for i in range(m)]
        if isinstance(s, _MFFMatSpace):
            return _ffm_new(base, rows)
        cls = _MModMat if isinstance(s, _MModSpace) else _MMatrix
        return cls(base, rows, n)
    if (x.nrows(), x.ncols()) != (m, n):
        raise MagmaError("Illegal coercion", "'!'")
    if isinstance(s, _MFFMatSpace):
        if isinstance(x, _MFFMat) and x.F is base:
            return x if x.mod == s.mod else _MFFMat(base, x.M, s.mod)
        # The matrix constructor shares one finite field work allowance across all entries.
        rows = x.M._rows if isinstance(x, _MFFMat) else x._rows
        y = _ffm_matrix(base, (rows,))
        return _MFFMat(base, y.M, True) if s.mod else y
    if isinstance(x, _MFFMat):
        raise MagmaError("Illegal coercion", "'!'")
    if x.base_ring() is base and isinstance(x, _MModMat) == isinstance(s, _MModSpace):
        return x
    if base is _sa.ZZ and not all(_matrix_fits(_ZZ, c) for row in x._rows for c in row):
        raise MagmaError("Illegal coercion", "'!'")
    cls = _MModMat if isinstance(s, _MModSpace) else _MMatrix
    return cls(base, x._rows, n)


# ------------------------------------------------------------------ matrix constructors and blocks

def MatrixRing(R, n):
    import _magma_matrix
    return _magma_matrix.MatrixRing(R, n)


def MatrixAlgebra(R, n):
    import _magma_matrix
    return _magma_matrix.MatrixAlgebra(R, n)


def IdentityMatrix(R, n=None):
    import _magma_matrix
    return _magma_matrix.IdentityMatrix(R, n)


def ScalarMatrix(R, n, c=None):
    import _magma_matrix
    return _magma_matrix.ScalarMatrix(R, n, c)


def ZeroMatrix(R, m=None, n=None):
    import _magma_matrix
    return _magma_matrix.ZeroMatrix(R, m, n)


def DiagonalMatrix(R, Q=None):
    import _magma_matrix
    return _magma_matrix.DiagonalMatrix(R, Q)




def AssociativeArray(*args):
    import _magma_assoc
    return _magma_assoc.AssociativeArray(*args)


def Keys(*args):
    import _magma_assoc
    return _magma_assoc.Keys(*args)


def Strings(*args):
    import _magma_assoc
    return _magma_assoc.Strings(*args)


def IsDefined(*args):
    import _magma_assoc
    return _magma_assoc.IsDefined(*args)
def _curves_intrinsic(name):
    """The intrinsic `name` of lib/_magma_curves.py, loaded at the first call of one of them."""
    def intrinsic(*args):
        import _magma_curves
        return getattr(_magma_curves, name)(*args)
    intrinsic.__name__ = intrinsic.__qualname__ = name
    return intrinsic


_CURVES = """AbelianInvariants BaseChange BaseExtend bInvariants cInvariants Curve EllipticCurveFromjInvariant EllipticCurveWithjInvariant Id Invariants IsEllipticCurve
IsId IsIdentity IsIsogenous
IsOrder IsOrdinary IsPoint IsSupersingular Points QuadraticTwist RationalPoints Scheme WeilPairing""".split()
for _name in _CURVES:
    globals()[_name] = _curves_intrinsic(_name)


def _bounded(name):
    """Points and RationalPoints, which take Magma's parameter Bound for a curve over the rationals."""
    f = globals()[name]

    def intrinsic(*args, Bound=None):
        if Bound is None:
            return f(*args)
        if len(args) != 1 or not isinstance(args[0], _ECurveQ):
            raise MagmaError("No parameters are possible", "'%s'" % name)
        import _magma_curves
        return _magma_curves.points_up_to(args[0], Bound, name)
    intrinsic.__name__ = intrinsic.__qualname__ = name
    return intrinsic


for _name in ("Points", "RationalPoints"):
    globals()[_name] = _bounded(_name)


# what these say of an abelian group needs its invariants only
_OF_ABELIAN = frozenset("Exponent FactoredOrder IsCyclic IsElementaryAbelian IsNilpotent IsPerfect IsSimple IsSoluble IsTrivial".split())


def _groups_intrinsic(name):
    """The intrinsic `name` of lib/_magma_groups_more.py, loaded at the first call of one of them."""
    def intrinsic(*args):
        if len(args) == 1 and name in _OF_ABELIAN and isinstance(args[0], _AbGroup):
            import _magma_constructors
            return _magma_constructors.abelian_question(name, args[0])
        import _magma_groups_more
        return getattr(_magma_groups_more, name)(*args)
    intrinsic.__name__ = intrinsic.__qualname__ = name
    return intrinsic


for _name in """AlternatingGroup Centre CommutatorSubgroup Core CosetAction CosetImage CosetKernel Cycle CycleDecomposition CycleStructure DerivedLength
DerivedSeries Fix GeneratorsSequence GSet IsAlternating IsAltsym IsCyclic IsElementaryAbelian IsNormal IsPerfect IsRegular IsSemiregular IsSimple IsSoluble
IsTrivial LowerCentralSeries NilpotencyClass NormalClosure NumberOfGenerators RightTransversal SolubleResidual Transitivity Transversal WreathProduct
ChiefSeries CompositionSeries FittingSubgroup FrattiniSubgroup MinimalNormalSubgroups pCore SolubleRadical SolvableRadical Sylow UpperCentralSeries""".split():
    globals()[_name] = _groups_intrinsic(_name)


def _of_groups(name):
    """An intrinsic that Magma has for other kinds of values too: here for permutation groups and permutations."""
    f, other = _groups_intrinsic(name), globals().get(name)
    def intrinsic(*args):
        if len(args) == 1 and name == "FactoredOrder" and _is_curve(args[0]) and not isinstance(args[0], _ECurveQ):
            return Factorization(args[0]._magma_card())
        if len(args) == 1 and not (_is_perm_group(args[0]) or isinstance(args[0], _MPerm) or name in _OF_ABELIAN and isinstance(args[0], _AbGroup)):
            if other is not None:
                return other(*args)  # (Support of a polynomial)
            raise MagmaError("%s of a %s is not supported yet" % (name, _type_of(args[0])), "'%s'" % name)
        return f(*args)
    intrinsic.__name__ = intrinsic.__qualname__ = name
    return intrinsic


def Radical(n):
    import _magma_num_integers
    return _magma_num_integers._radical(n)


_group_is_normal = IsNormal


def IsNormal(*args):
    if args and _is_ff(args[0]):
        return _ffmore().is_normal(args, _call_pos("IsNormal"))
    return _group_is_normal(*args)


for _name in "Exponent FactoredOrder IsNilpotent Radical Rep Representative Socle Support".split():
    globals()[_name] = _of_groups(_name)


def BlockMatrix(m, n, Q):
    import _magma_matrix
    return _magma_matrix.BlockMatrix(m, n, Q)


def HorizontalJoin(A, B):
    import _magma_matrix
    return _magma_matrix.HorizontalJoin(A, B)


def VerticalJoin(A, B):
    import _magma_matrix
    return _magma_matrix.VerticalJoin(A, B)


def DirectSum(A, B):
    import _magma_matrix
    return _magma_matrix.DirectSum(A, B)


def InsertBlock(A, B, i, j):
    import _magma_matrix
    return _magma_matrix.InsertBlock(A, B, i, j)


class _MFFVecSpace:
    _magma_block = True  # (printed on a line of its own after other values, as Magma's)

    def __init__(self, F, n):
        self.F, self.n = F, n

    def __repr__(self):
        return "Full Vector space of degree %d over %s" % (self.n, _gf_name(self.F))

    def _cat(self):
        return "ModTupFld"

    def _magma_dimension(self):
        return self.n

    def _magma_degree(self):
        return self.n

    def _magma_card(self):
        return (self.F.p ** self.F.n) ** self.n

    def _basis(self):
        # (n vectors of n entries: admitted by n^2, as the rational space's)
        return _unit_vectors("Basis", self)

    def _unit(self, k):
        return _MFFVec(self.F, [self.F.K(1 if j == k else 0) for j in range(self.n)])

    def _magma_gen(self, i):
        if isinstance(i, bool) or not isinstance(i, int):
            raise _bad_types(".", (self, i))
        if not 1 <= i <= self.n:
            raise MagmaError("Argument 2 (%d) should be in the range [1 .. %d]" % (i, self.n), "'.'", True)
        return self._unit(i - 1)

    def _magma_contains(self, x):
        if not isinstance(x, _MFFVec):
            raise MagmaError("Bad argument types", "'in'", True)
        if x.F is not self.F or len(x.v) != self.n:
            raise MagmaError("Arguments are not compatible", "'in'", True)
        return True

    def _magma_coerce(self, x):
        return _ffvec_coerce(self, x)

    def _magma_eq(self, o, op):
        if isinstance(o, _MFFVecSpace):
            if o.F is not self.F:
                raise _FFRefusal("comparison of vector spaces over two finite fields is not supported yet", "'%s'" % op, True)
            return o.n == self.n
        raise MagmaError("comparison of a vector space over a finite field with this is not supported yet", "'%s'" % op, True)


def _cells(F, entries):
    """Entries printed in one width, as Magma's matrices and vectors over a
    finite field print them: that of the field's widest element, whatever
    the entries (checked against Magma 2.18: GF(101)'s [  1   2], p - 1
    having 3 digits; GF(9)'s [  1   w], w^7 having 3 characters)."""
    if F.explicit:
        # Power-basis polynomials are aligned to the widest entry present.
        cells = [_ff_str(c) for c in entries]
        width = max((len(c) for c in cells), default=0)
        return [c.rjust(width) for c in cells]
    w = len(str(F.p - 1))
    if F.n > 1:
        w = max(w, len("%s^%d" % (F._gen_name(), F.q - 2)))
    return [_ff_str(c).rjust(w) for c in entries]


class _MFFVec:
    """A vector over a finite field (a row of a matrix): printed (1 2),
    indexed, compared, added, scaled and multiplied by a matrix on the
    right, as Magma's."""

    __slots__ = ("F", "v")

    def __init__(self, F, v):
        self.F, self.v = F, list(v)

    def __repr__(self):
        if not self.v:
            return "Matrix with 1 row and 0 columns"
        return "(" + " ".join(_cells(self.F, self.v)) + ")"

    def _magma_index(self, i):
        if not _int_index(i):
            raise MagmaError("Bad argument types", "'[]'", True)
        _check_index(len(self.v), i)
        return self.v[i - 1]

    def __neg__(self):
        return _ffv(self.F, [-t for t in self.v], _space_of(self))

    def _magma_parent(self):
        return _MFFVecSpace(self.F, len(self.v))

    def _magma_card(self):
        raise _bad_types("#", [self])

    __hash__ = None


class _MFFSubVec(_MFFVec):
    """A vector of a subspace over a finite field (Kernel's): its parent the
    subspace, as Magma's."""

    __slots__ = ("S",)

    def __init__(self, F, v, S):
        _MFFVec.__init__(self, F, v)
        self.S = S

    def _magma_parent(self):
        return self.S


def _ffv(F, v, S=None):
    """A vector over a finite field, of the subspace S when given."""
    return _MFFSubVec(F, v, S) if S is not None else _MFFVec(F, v)


def _space_of(*vs):
    """The subspace the vectors vs are all of (a sum, a difference, a
    multiple of vectors of one subspace is of it, as Magma's), else None."""
    S = getattr(vs[0], "S", None) if isinstance(vs[0], _MFFVec) else getattr(vs[0], "_space", None)
    return S if S is not None and all((getattr(v, "S", None) if isinstance(v, _MFFVec) else getattr(v, "_space", None)) is S
                                      for v in vs[1:]) else None


class _MSubspace:
    """A subspace (over the integers, a submodule) of a full vector space,
    given by its echelonized basis: Magma's RSpace or vector space of a
    degree and dimension that Kernel returns (ModTupRng over the integers,
    ModTupFld over a field).  Printed, compared, its basis, generators and
    vectors, membership and coercion into it as Magma's (checked against
    Magma 2.18).  Its rows are the basis in Magma's echelon form: over the
    integers the Hermite form of the (saturated) kernel lattice, over a
    field the reduced row echelon form."""

    _magma_block = True  # (printed on a line of its own after other values, as Magma's)

    def __init__(self, ambient, rows, gens=None):
        self.A, self.rows = ambient, [list(r) for r in rows]
        self.gens = gens  # sub<V | ...> keeps its nonzero generators in input order
        self.n, self.d = ambient.n, len(self.rows)
        self.ff = isinstance(ambient, _MFFVecSpace)
        self.base = ambient.F if self.ff else ambient.base

    def _cat(self):
        return "ModTupRng" if not self.ff and self.base is _sa.ZZ else "ModTupFld"

    def _heading(self):
        if self.gens is not None and self._full():
            return repr(self.A)
        if self.ff:
            ring = _gf_name(self.base)
        else:
            ring = "Integer Ring" if self.base is _sa.ZZ else "Rational Field"
        kind = "RSpace" if self._cat() == "ModTupRng" else "Vector space"
        return "%s of degree %d, dimension %d over %s" % (kind, self.n, self.d, ring)

    def __repr__(self):
        head = self._heading()
        if self.gens is not None:
            head += "\nGenerators:\n" + "\n".join(repr(v) for v in self.gens)
            if self._full():
                return head
        if not self.d:
            return head
        flat = [x for r in self.rows for x in r]
        if self.ff:
            cells = _cells(self.base, flat)
        else:
            cells = [_inline(_qelt(x) if self.base is _sa.QQ else x) for x in flat]
            w = max(len(c) for c in cells)
            cells = [c.rjust(w) for c in cells]
        lines = ["(" + " ".join(cells[i * self.n:(i + 1) * self.n]) + ")" for i in range(self.d)]
        return head + "\nEchelonized basis:\n" + "\n".join(lines)

    def __eq__(self, o):
        return isinstance(o, _MSubspace) and (o.ff, o.base, o.n, o.rows) == (self.ff, self.base, self.n, self.rows)

    def __hash__(self):
        return hash((self.n, self.d, self._cat()))

    def _full(self):
        """Whether it is its whole ambient space."""
        return self.d == self.n and all(r[i] == (1 if i == k else 0) for k, r in enumerate(self.rows) for i in range(self.n))

    def _magma_dimension(self):
        return self.d

    def _magma_degree(self):
        return self.n

    def _magma_card(self):
        if self.ff:
            return (self.base.p ** self.base.n) ** self.d
        if not self.d:
            return 1
        raise MagmaError("Cardinality is infinite or not feasibly computable", "'#'", True)

    def _vec(self, entries):
        if self.ff:
            return _MFFSubVec(self.base, entries, self)
        v = _MVector(entries, self.base)
        v._space = self
        return v

    def _gen_count(self):
        return self.d if self.gens is None else len(self.gens)

    def _magma_gen(self, i):
        if isinstance(i, bool) or not isinstance(i, int):
            raise _bad_types(".", (self, i))
        n = self._gen_count()
        if not 1 <= i <= n:
            raise MagmaError("Argument 2 (%d) should be in the range [1 .. %d]" % (i, n), "'.'", True)
        return self._vec(self.rows[i - 1] if self.gens is None else self.gens[i - 1].v)

    def _basis(self):
        return [self._vec(r) for r in self.rows]

    def _reduce(self, x):
        """Whether the entries x are in it: reduced by its echelon rows, a
        pivot at a time (over the integers each pivot dividing)."""
        x = list(x)
        for r in self.rows:
            c = next(i for i, t in enumerate(r) if t != 0)
            if x[c] == 0:
                continue
            if not self.ff and self.base is _sa.ZZ:
                if x[c] % r[c]:
                    return False
                q = x[c] // r[c]
            else:
                q = x[c] / r[c]
            x = [a - q * b for a, b in zip(x, r)]
        return all(a == 0 for a in x)

    def _magma_contains(self, x):
        if self.ff:
            if not isinstance(x, _MFFVec):
                raise MagmaError("Bad argument types", "'in'", True)
            if x.F is not self.base or len(x.v) != self.n:
                raise MagmaError("Arguments are not compatible", "'in'", True)
            return self._reduce(x.v)
        self.A._magma_contains(x)  # (Magma's errors for what doesn't meet its ambient space)
        return self._reduce(list(x))

    def _magma_coerce(self, x):
        v = _ffvec_coerce(self.A, x) if self.ff else self.A._magma_coerce(x)
        if not self._reduce(v.v if self.ff else list(v)):
            row = isinstance(x, MSeq) and _first_defined(x)
            rhs = "[%s]" % ("[]" if isinstance(row, (MSeq, MRange)) else _ext_type(row)) if isinstance(x, MSeq) and len(x) else _ext_type(x)
            raise MagmaError("Result is not in the given structure\nLHS: %s\nRHS: %s" % (self._cat(), rhs), "'!'", False)
        return self._vec(v.v if self.ff else list(v))


class _MNaturalMap(MMap):
    """The second value of sub< G | ... > or quo< V | ... >: a rule of
    Sagebrush's own, printed as Magma prints the map (no rule)."""

    def __repr__(self):
        return "Mapping from: %s to %s" % (_struct_name(self.dom), _struct_name(self.cod))


class _MResidueMap(MMap):
    """The second value of Integers(m): x to its residue, and a residue to
    its representative from 0 to m - 1. Printed as Magma prints it, the
    modulus and a blank on a line of their own."""

    def __init__(self, R):
        MMap.__init__(self, _ZZ, R, rule=R._magma_coerce, inv=lambda y: y.v)

    def __repr__(self):
        return "Mapping from: %s to %s\nmodulo %d " % (_struct_name(self.dom), _struct_name(self.cod), self.cod.m)


class _MInclusion(MMap):
    """Kernel's or sub's second value: the inclusion of the subspace into its parent
    space, printed as Magma prints it (no rule)."""

    def __init__(self, S, V):
        MMap.__init__(self, S, V)

    def __repr__(self):
        dom = self.dom
        name = dom._heading() if isinstance(dom, _MSubspace) and _global_name(dom) is None else _struct_name(dom)
        return "Mapping from: %s to %s" % (name, _struct_name(self.cod))

    def __call__(self, x):
        # (a vector is in its domain or not, Magma's "Could not coerce into
        # map's domain"; anything else is coerced into its full space first
        # (0, a sequence), and then not in it "Element is not in the domain
        # of the map", as Magma's)
        parent = self.cod if isinstance(self.cod, _MSubspace) else None
        S, V = self.dom, parent.A if parent is not None else self.cod
        ff = isinstance(V, _MFFVecSpace)
        if isinstance(x, _MVector) and not ff and x._base is not V.base and len(x) == V.n:
            # (one over the integers into the rationals', or back when its
            # entries are integers, as Magma's)
            try:
                x = V._magma_coerce(x)
            except MagmaError:
                raise MagmaError("Could not coerce into map's domain", "map application")
        if isinstance(x, (_MFFVec, _MVector)):
            ok = (isinstance(x, _MFFVec) and ff and x.F is V.F and len(x.v) == V.n) or (
                isinstance(x, _MVector) and not ff and x._base is V.base and len(x) == V.n)
            if not ok or (isinstance(S, _MSubspace) and not S._reduce(x.v if ff else list(x))):
                raise MagmaError("Could not coerce into map's domain", "map application")
            v = x
        else:
            try:
                v = _ffvec_coerce(V, x) if ff else V._magma_coerce(x)
            except MagmaError:
                raise MagmaError("Could not coerce into map's domain", "map application")
            if isinstance(S, _MSubspace) and not S._reduce(v.v if ff else list(v)):
                raise MagmaError("Element is not in the domain of the map", "map application")
        return _ffv(V.F, v.v, parent) if ff else _MVector(list(v), V.base)


def _ffvec_coerce(V, x):
    """V!x for V a full vector space over a finite field: 0, a vector of V's
    field and degree, or a sequence of V's degree whose elements go into
    the field (integers, the field's elements)."""
    F = V.F
    budget = [_ffsub.WORK]
    if isinstance(x, int) and not isinstance(x, bool) and x == 0:
        return _MFFVec(F, [F.K(0)] * V.n)
    if isinstance(x, (_MFFVec, _MVector)):
        # (its degree, then each entry into V's field, as Magma's: a vector
        # over GF(25) whose entries are in GF(5), or over the rationals
        # whose denominators are prime to p, goes into GF(5)'s spaces; one
        # work budget for the whole vector, the first entry not in the field
        # said at once, before a later entry's work)
        v = x.v if isinstance(x, _MFFVec) else list(x)
        if len(v) != V.n:
            raise MagmaError("Arguments have incompatible degrees\nLHS: ModTupFld\nRHS: ModTupFldElt", "'!'", False)
        if isinstance(x, _MFFVec) and x.F is F:
            return _MFFVec(F, v)
        out = []
        for e in v:
            y = _ff_into(F, e, budget)
            if y is None:
                raise MagmaError("Cannot coerce element from source coefficent ring into the destination coefficient ring", "'!'", True)
            out.append(y)
        return _MFFVec(F, out)
    if isinstance(x, (MSeq, MRange)):
        row, words = _vector_row(V, x)
        if row is not x or isinstance(_first_now(x), MSeq):
            # (a row, or entries that are sequences: a matrix of one row, by its rules)
            return _ffmore()._ffm_from_sequence(_MFFMatSpace(F, 1, V.n), x, None)._magma_index(1)
        out = []
        for k, e in enumerate(x):
            try:
                out.append(F._magma_coerce(e, budget))
            except _FFRefusal:
                raise
            except MagmaError as err:
                if "not supported" in str(err) or "choice of generator" in str(err):
                    raise
                raise MagmaError(words % (k + 1), "'!'", True)
        return _MFFVec(F, out)
    raise MagmaError("Illegal coercion", "'!'", True)


def _subspace_eq(a, b, op, pos):
    """a eq b, one of them a subspace: of one ring and degree, equal when
    they are the same subspace (a full space: the subspace is all of it)."""
    ring = lambda x: x.base if isinstance(x, _MSubspace) else getattr(x, "base", getattr(x, "F", None))
    if not all(isinstance(x, (_MSubspace, _MVectorSpace, _MFFVecSpace)) for x in (a, b)):
        raise _bad_types(op, (a, b), pos)
    if ring(a) is not ring(b) or a.n != b.n:
        raise MagmaError("Arguments are not compatible\nArgument types given: %s, %s" % (_ext_type(a), _ext_type(b)), "'%s'" % op, True, pos)
    if isinstance(a, _MSubspace) and isinstance(b, _MSubspace):
        return a.rows == b.rows
    S = a if isinstance(a, _MSubspace) else b
    return S._full()


class _MFFMat:
    """Matrix(GF(q), ...) in Magma mode: Magma's printing, indexing and
    rules over a matrix of lib/_sage_ffmat.py, which does the linear
    algebra.  Checked against Magma 2.18."""

    # (mod: a square matrix in a module of matrices, such as the product of a
    # 2 x 3 and a 3 x 2 one: Magma's ModMatFldElt, in which no scalar lies)
    __slots__ = ("F", "M", "mod")
    _magma_block = True  # (printed on a line of its own after other values)

    def __init__(self, F, M, mod=False):
        self.F, self.M = F, M
        self.mod = mod and M.nrows() == M.ncols()

    def is_algebra(self):
        return self.M.nrows() == self.M.ncols() and not self.mod

    def nrows(self):
        return self.M.nrows()

    def ncols(self):
        return self.M.ncols()

    def is_square(self):
        return self.M.nrows() == self.M.ncols()

    def trace(self):
        return self.M.trace()

    def __repr__(self):
        m, n = self.nrows(), self.ncols()
        cells = _cells(self.F, [c for r in self.M._rows for c in r])
        return "\n".join("[" + " ".join(cells[i * n:(i + 1) * n]) + "]" for i in range(m))

    def _magma_parent(self):
        return _MFFMatSpace(self.F, self.nrows(), self.ncols(), self.mod)

    def _magma_card(self):
        raise _bad_types("#", [self])

    def _magma_index(self, i):
        if not _int_index(i):
            raise MagmaError("Bad argument types", "'[]'", True)
        _check_index(self.nrows(), i)
        return _MFFVec(self.F, self.M._rows[i - 1])

    def __neg__(self):
        return _MFFMat(self.F, -self.M, self.mod)

    __hash__ = None


def _ffm_like(c, x):
    """x as an element of the parent of c (a matrix or vector over a finite
    field), or None: one of its shape over its field; for a square
    matrix, a scalar as the scalar matrix (Magma coerces 1 into the
    identity)."""
    if isinstance(c, _MFFMat):
        if isinstance(x, _MFFMat):
            if (x.nrows(), x.ncols()) != (c.nrows(), c.ncols()) or x.F.p != c.F.p:
                return None
            if x.F is c.F:
                return x if x.mod == c.mod else _MFFMat(c.F, x.M, c.mod)
            # (over another field: by the values of its entries)
            paid = [_ffsub.WORK]
            rows = [[_ff_into(c.F, v, paid) for v in row] for row in x.M._rows]
            return None if any(v is None for row in rows for v in row) else _MFFMat(c.F, _sffmat.FFMatrix(c.F.K, rows), c.mod)
        if isinstance(x, _smat.Matrix):
            # (an integer matrix goes in, reduced modulo p, and a rational one whose denominators are prime to p)
            if x.base_ring() not in (_sa.ZZ, _sa.QQ) or (x.nrows(), x.ncols()) != (c.nrows(), c.ncols()) or any(
                    v.denominator % c.F.p == 0 for row in x._rows for v in row):
                return None
            return _MFFMat(c.F, _ffm_matrix(c.F, (x._rows,)).M, c.mod)
        k = None if isinstance(x, _FFLIN) else _ff_into(c.F, x, [_ffsub.WORK]) if _is_ff(x) else _ffm_scalar(c.F, x)
        if k is None or not c.is_algebra():
            return None
        n, z = c.nrows(), c.F.K(0)
        return _ffm_new(c.F, [[k if i == j else z for j in range(n)] for i in range(n)])
    if isinstance(x, _MFFVec) and x.F is c.F and len(x.v) == len(c.v):
        S = _space_of(c)
        if _space_of(x) is S:
            return x
        return _MFFVec(x.F, x.v) if S is None else S._vec(x.v) if S._reduce(x.v) else None
    return None


_MATRICES = (_smat.Matrix, _MFFMat)
_FFLIN = (_MFFMat, _MFFVec)
_FFLINALL = (_MFFMat, _MFFVec, _MFFMatSpace, _MFFVecSpace)


def _ffm_new(F, rows):
    return _MFFMat(F, _sffmat.FFMatrix(F.K, rows))


def _ffm_matrix(F, args):
    """Matrix(F, m, n, Q) and Matrix(F, Q) (Q a sequence of rows), F a
    finite field: each entry coerced into F, as Magma's (its words)."""
    err = lambda msg: MagmaError(msg, "'Matrix'", True)
    # All descents share one allowance, including overwritten sparse entries.
    # Keep each triple's image so flattening never pays for a descent twice.
    budget = [_ffsub.WORK]

    def entry(c):
        if _is_ff(c):
            return _ff_into(F, c, budget, "'Matrix'")
        try:
            return F._magma_coerce(c, budget)
        except _FFRefusal:
            raise
        except MagmaError:
            return None

    if F.n > 1 and F.q > _FF_POWERS_MAX:
        # (Magma prints their entries as polynomials in the generator, in
        # widths not modelled)
        raise MagmaError("Matrix over a finite field of more than %d elements, not a prime field, is not supported yet" % _FF_POWERS_MAX, "'Matrix'")
    if len(args) == 3:
        m, n, Q = args
        if not (_int(m) and _int(n)) or not isinstance(Q, (MSeq, MRange, list)):
            raise _bad_types("Matrix", (F,) + tuple(args))
        if m < 0 or n < 0:
            raise err("Argument %d (%d) should be >= 0" % ((2, m) if m < 0 else (3, n)))
        _matrix_shape(m, n, "Matrix")
        Q = _matrix_entries(m, n, Q, err, entry)
        # (its length first: a long range is never expanded)
        k = Q.size() if isinstance(Q, MRange) else len(Q)
        if k != m * n and k != 0:
            raise err("Sequence should have length %d" % (m * n))
        # (an empty sequence is the zero matrix, as Magma's)
        ent = list(Q) if k else [0] * (m * n)
        rows = [ent[i * n:(i + 1) * n] for i in range(m)]
    elif len(args) == 1 and isinstance(args[0], (MSeq, list)):
        # (the rows' lengths read, and their total admitted, before any row
        # is copied: one long row shared by many costs nothing until then,
        # HARD-53E-2)
        Q = args[0]
        if any(not isinstance(r, (MSeq, MRange, list)) for r in Q):
            raise _bad_types("Matrix", (F,) + tuple(args))
        size = lambda r: r.size() if isinstance(r, MRange) else len(r)
        if len(Q) > _COLLECT_MAX:
            raise _collect_refusal("A matrix of more than %d entries, rows or columns")
        n = size(Q[0]) if len(Q) else 0
        for k, r in enumerate(Q):
            if size(r) != n:
                raise err("Element %d of sequence does not have length %d" % (k + 1, n))
        if len(Q) * n > _COLLECT_MAX:
            raise _collect_refusal("A matrix of more than %d entries")
        rows = [list(r) for r in Q]
        m = len(rows)
    else:
        raise MagmaError("Matrix over a finite field with these arguments is not supported yet", "'Matrix'")
    if m == 0 or n == 0:
        raise MagmaError("a matrix with no rows or no columns is not supported yet", "'Matrix'")
    out = []
    for i, r in enumerate(rows):
        row = []
        for j, c in enumerate(r):
            y = entry(c)
            if y is None:
                raise err("Cannot coerce sequence element %d into the coefficient ring" % (i * n + j + 1))
            row.append(y)
        out.append(row)
    return _ffm_new(F, out)


def _ffm_scalar(F, y):
    """y as an element of F (an integer, F's or its prime field's element, a
    rational prime to p), or None."""
    if isinstance(y, bool):
        return None
    if isinstance(y, int):
        return F.K(y)
    if isinstance(y, _Fraction):
        return None if y.denominator % F.p == 0 else F._magma_coerce(y)
    if _is_ff(y):
        Ky = _ffwrap(y.parent())
        if y.parent() is F.K:
            return y
        if Ky.n == 1 and Ky.p == F.p:
            return F.K(int(y))
    return None


def _ffmat_check(op, a, b, pos):
    """Magma's rules for a matrix or vector over a finite field with another
    value (in an operation), checked against Magma 2.18: nothing if they
    meet, else Magma's error, or "not supported yet"."""
    o = op[:-2] if op.endswith(":=") else op
    mats = (_MFFMat, _MFFVec)
    left = isinstance(a, mats)
    x, y = (a, b) if left else (b, a)
    F = x.F
    unsupported = lambda what: MagmaError("%s is not supported yet" % what, "'%s'" % o, True, pos)
    if isinstance(x, _MFFVec) or isinstance(y, _MFFVec):
        # vectors: v + w, v - w, c * v, v * c, v * A, over one field
        u, w = (a, b)
        if o in ("+", "-") and isinstance(u, _MFFVec) and isinstance(w, _MFFVec):
            if u.F is not w.F:
                raise unsupported("arithmetic of vectors over two finite fields")
            if len(u.v) != len(w.v):
                raise _bad_types(op, (a, b), pos)
            return
        if o == "*" and isinstance(u, _MFFVec) and isinstance(w, _MFFMat):
            if u.F is not w.F:
                raise unsupported("arithmetic of a vector and a matrix over two finite fields")
            if len(u.v) != w.nrows():
                raise MagmaError("Arguments have incompatible degrees", "'*'", True, pos)
            return
        if o == "*" and _ffm_scalar(F, w if left else u) is not None:
            return
        raise unsupported("this arithmetic of vectors over a finite field")
    if o == "^":
        if not left:
            raise _bad_types(op, (a, b), pos)
        if not x.is_square():
            raise _bad_types(op, (a, b), pos)
        if _int(y):
            return
        if isinstance(y, _Fraction):
            raise MagmaError("Bad argument types\nArgument types given: %s, %s" % (_ext_type(x), _ext_type(x)), "'^'", True, pos)
        raise _bad_types(op, (a, b), pos)
    if isinstance(y, _MFFMat):
        if y.F is not F:
            if y.F.p != F.p:
                raise _incompatible("C", o, a, b, pos)
            if o == "*" and not (x.is_algebra() and y.is_algebra()):
                raise MagmaError("Arguments 1 and 2 have incompatible coefficient rings", "'*'", True, pos)
        if o in ("+", "-"):
            if (a.nrows(), a.ncols()) != (b.nrows(), b.ncols()):
                raise _bad_types(op, (a, b), pos)
            return
        if o == "*":
            if a.ncols() != b.nrows():
                raise MagmaError("Arguments have incompatible degrees", "'*'", True, pos)
            return
        raise unsupported("%s of matrices over a finite field" % ("division" if o == "/" else o))
    if o in ("+", "-", "*") and _over_numbers(y):
        _ffm_beside(o, a, b, pos)
        return
    c = _ffm_scalar(F, y)
    if c is None:
        if _is_ff(y) or isinstance(y, MReal):
            raise _incompatible("C", o, a, b, pos)
        if isinstance(y, _Fraction) or isinstance(y, (bool, str)):
            raise _incompatible("C" if o == "/" and left and x.is_algebra() and isinstance(y, _Fraction) else None, op, a, b, pos)
        raise unsupported("arithmetic of a matrix over a finite field and a %s" % _type_of(y))
    if o == "*":
        return
    if o == "/" and left:
        if not c:
            raise _matalg().no_unit(op, x.is_algebra(), pos)
        return
    if o in ("+", "-") and x.is_algebra():
        return  # (the scalar times the identity, as Magma's)
    if o in ("+", "-"):
        raise _bad_types(op, (a, b), pos)
    raise unsupported("this arithmetic of a matrix over a finite field and a scalar")


def _ffm_beside(o, a, b, pos):
    """The operands a and b of + - * eq ne, one of them a matrix over a finite field and the other one over the integers
    or the rationals, as two over the field, or Magma's error: square ones meet where no denominator is 0 there, for
    a product both in a matrix algebra; for the others, rational ones that aren't square with those of their space."""
    x, y = (a, b) if isinstance(a, _MFFMat) else (b, a)
    algebras = x.is_algebra() and y.is_square()
    spaces = o != "*" and not x.is_algebra() and not y.is_square() and y.base_ring() is _sa.QQ
    # (a rational one goes into a module's space for + and - alone)
    mixed = o in ("+", "-") or o != "*" and y.base_ring() is _sa.ZZ
    z = _ffm_like(x, y) if algebras or spaces or mixed and x.is_square() and y.is_square() else None
    if z is not None:
        z = _MFFMat(z.F, z.M, spaces)
        return (x, z) if x is a else (z, x)
    if algebras or spaces:
        raise _incompatible("C", o, a, b, pos)
    if o in ("+", "-") or o != "*" and not x.is_algebra() and not y.is_square():
        raise _bad_types(o, (a, b), pos)
    if o != "*" and (x.nrows(), x.ncols()) != (y.nrows(), y.ncols()):
        raise MagmaError("Arguments have incompatible degrees", "'%s'" % o, True, pos)
    both = "" if x.is_algebra() or y.is_square() else "1 and 2 "
    raise MagmaError("Arguments %shave incompatible coefficient rings" % both, "'%s'" % o, True, pos)


def _over_numbers(y):
    """Whether y is a matrix over the integers or the rationals."""
    return isinstance(y, _smat.Matrix) and not isinstance(y, _MModMat) and (y.base_ring() is _sa.ZZ or y.base_ring() is _sa.QQ)


def _ffm_meet(a, b, op, pos):
    """The matrices a and b over the smallest field that contains both of
    theirs, where Magma combines and compares them."""
    if a.F is b.F:
        return a, b
    if _ff_unrelated(a.F, b.F):
        raise _incompatible("C", op, a, b, pos)
    return _ff_norm([a, b], "this operation", "'%s'" % op, pos, "Arguments are not compatible") or (a, b)


def _ffmat_op(o, a, b, pos):
    """a o b, one of them a matrix or vector over a finite field, once
    _ffmat_check has let them meet."""
    if isinstance(a, _MFFVec) or isinstance(b, _MFFVec):
        if isinstance(a, _MFFVec) and isinstance(b, _MFFVec):
            return _ffv(a.F, [s + t if o == "+" else s - t for s, t in zip(a.v, b.v)], _space_of(a, b))
        if isinstance(a, _MFFVec) and isinstance(b, _MFFMat):
            _matrix_admit(len(a.v) * b.ncols(), a.F, "a product", "'*'")
            rows = b.M._rows
            z = a.F.K(0)
            return _MFFVec(a.F, [sum((a.v[i] * rows[i][j] for i in range(len(a.v))), z) for j in range(b.ncols())])
        u = a if isinstance(a, _MFFVec) else b
        c = _ffm_scalar(u.F, b if u is a else a)
        return _ffv(u.F, [c * t for t in u.v], _space_of(u))
    if _over_numbers(a) or _over_numbers(b):
        a, b = _ffm_beside(o, a, b, pos)
    x = a if isinstance(a, _MFFMat) else b
    F = x.F
    if o == "^":
        n, e = x.nrows(), b
        steps = 2 * max(abs(e), 1).bit_length()
        _matrix_admit(n ** 3 * (steps + (1 if e < 0 else 0)), F, "a power", "'^'")
        if e < 0:
            try:
                return _MFFMat(F, x.M.inverse() ** (-e), x.mod)
            except (ZeroDivisionError, ArithmeticError, ValueError):
                raise MagmaError("Argument 1 is not invertible", "'^'", True, pos)
        return _MFFMat(F, x.M ** e, x.mod)
    if isinstance(a, _MFFMat) and isinstance(b, _MFFMat):
        a, b = _ffm_meet(a, b, o, pos)
        F = a.F
        if o == "*":
            # (over a prime field the engine's nmod_mat_mul, under the
            # binary route's memory admission, its refusal the memory
            # guards' error; the loop's work admitted otherwise)
            if _sffmat._mul_bin(a.M._base, a.nrows(), a.ncols(), b.ncols()) is None:
                _matrix_admit(a.nrows() * a.ncols() * b.ncols(), F, "a product", "'*'")
            return _MFFMat(F, a.M * b.M, not (a.is_algebra() and b.is_algebra()))
        return _MFFMat(F, a.M + b.M if o == "+" else a.M - b.M, a.mod and b.mod)
    c = _ffm_scalar(F, b if x is a else a)
    if o == "*":
        return _MFFMat(F, x.M * c, x.mod)
    if o == "/":
        return _MFFMat(F, x.M * (1 / c), x.mod)
    # (x + c and x - c: c times the identity)
    n = x.nrows()
    I = _sffmat.FFMatrix(F.K, [[c if i == j else F.K(0) for j in range(n)] for i in range(n)])
    if o == "+":
        return _MFFMat(F, x.M + I)
    return _MFFMat(F, x.M - I if x is a else I - x.M)


def _ffmat_eq(a, b, op, pos):
    """a eq b, one of them a matrix, vector or space over a finite field."""
    spaces = (_MFFMatSpace, _MFFVecSpace)
    if isinstance(a, spaces) or isinstance(b, spaces):
        x, y = (a, b) if isinstance(a, spaces) else (b, a)
        if isinstance(a, _MFFMatSpace) and isinstance(b, _MFFMatSpace) and a.algebra != b.algebra:
            raise _bad_types(op, (a, b), pos)
        return x._magma_eq(y, op)
    if isinstance(a, _MFFVec) and isinstance(b, _MFFVec):
        if a.F is not b.F:
            raise _FFRefusal("comparison of vectors over two finite fields is not supported yet", "'%s'" % op, True, pos)
        if len(a.v) != len(b.v):
            raise MagmaError("Arguments are not compatible\nArgument types given: %s, %s" % (_ext_type(a), _ext_type(b)), "'%s'" % op, True, pos)
        return a.v == b.v
    if isinstance(a, _MFFMat) and _over_numbers(b) or isinstance(b, _MFFMat) and _over_numbers(a):
        a, b = _ffm_beside(op, a, b, pos)
    if isinstance(a, _MFFMat) and isinstance(b, _MFFMat):
        if a.F is not b.F:
            if a.F.p != b.F.p:
                raise _incompatible("C", op, a, b, pos)
            if (a.nrows(), a.ncols()) == (b.nrows(), b.ncols()):
                a, b = _ffm_meet(a, b, op, pos)
        if (a.nrows(), a.ncols()) != (b.nrows(), b.ncols()):
            raise MagmaError("Arguments have incompatible degrees", "'%s'" % op, True, pos)
        return a.M._rows == b.M._rows
    x, y = (a, b) if isinstance(a, _MFFMat) else (b, a)
    if isinstance(x, _MFFMat) and _is_ff(y):
        r = _matalg().scalar_eq(y, x)
        if r is None:
            raise _bad_types(op, (a, b), pos)
        return r
    if isinstance(x, _MFFMat):
        c = _ffm_scalar(x.F, y)
        if c is not None and not x.is_algebra():
            raise _bad_types(op, (a, b), pos)
        if c is not None:
            # (a scalar matrix equals its scalar, as Magma has it)
            z = x.F.K(0)
            return all(x.M._rows[i][j] == (c if i == j else z) for i in range(x.nrows()) for j in range(x.ncols()))
    raise MagmaError("comparison of a matrix or vector over a finite field with a %s is not supported yet" % _type_of(y), "'%s'" % op, True, pos)


def _ffmat_assign(M, path, val, pos):
    """A[i, j] := v and A[i][j] := v over a finite field: a new matrix with v
    coerced into the field (7 is 2 in GF(5)), as Magma's."""
    kind, i = path[0][:2]
    if kind == "midx" and len(path) == 1:
        idx = list(i)
        if len(idx) != 2:
            raise MagmaError("Illegal number of indices", ":=", False, pos)
    elif kind == "idx" and len(path) == 2 and path[1][0] == "idx":
        idx = [i, path[1][1]]
    elif kind == "idx" and not _int_index(i):
        raise MagmaError("Bad matrix row index type", ":=", False, pos)
    else:
        raise MagmaError("assigning a row or a block of a matrix is not supported yet", ":=", False, pos)
    for v, n, what in zip(idx, (M.nrows(), M.ncols()), ("row", "column")):
        if not _int_index(v):
            raise MagmaError("Bad matrix %s index type" % what, ":=", False, pos)
        if not 1 <= v <= n:
            raise MagmaError("Matrix %s index is not in the range [1 .. %d]" % (what, n), ":=", False, pos)
    c = _ff_into(M.F, val, None, ":=")
    if c is None:
        raise MagmaError("RHS cannot be coerced into the coefficient ring", ":=", False, pos)
    rows = [list(r) for r in M.M._rows]
    rows[idx[0] - 1][idx[1] - 1] = c
    return _MFFMat(M.F, _sffmat.FFMatrix(M.F.K, rows), M.mod)


def _ffm_square(A, name):
    if not A.is_square():
        raise _arg_error(name, "Argument 1 is not square")


def _ffm_elim(A, name):
    """The admission of an elimination of A (name its intrinsic): over a
    prime field the engine's (lib/_sage_ffmat.py: nmod_charpoly up to its
    dimension, else the binary nmod_echelon under its memory admission,
    whose refusal is the memory guards' error), so the Python loops' work
    bound _MATRIX_WORK applies to the rest."""
    n, m = A.nrows(), A.ncols()
    base = A.M._base
    if name == "CharacteristicPolynomial":
        if _sff._engine_prime(base) and 0 < n <= _sffmat._ENGINE_CHARPOLY_MAX_N:
            return
    elif _sffmat._ech_bin(base, n, m) is not None:
        return
    _matrix_admit(n * m * min(n, m), A.F, name, "'%s'" % name)


# ------------------------------------------------------------------ finite fields' structures at intrinsics

_FFALL = (_MFFPoly, _MFFPolyRing, _MFFMat, _MFFVec, _MFFMatSpace, _MFFVecSpace)


# The guard's walk through an intrinsic's arguments for these values, once
# for each call (its result serves the signatures and the refusal's words):
# at most _FF_SCAN_NODES values visited for one call, all its arguments
# together, and _FF_SCAN_RUN in a whole run (a loop calling an intrinsic on
# the same large nested collection is bounded too); at most _FF_SCAN_DEPTH
# deep.  Past a bound the call is refused in words: what the walk didn't
# see it doesn't certify absent (CORR-53E-2, HARD-F42-1).
_FF_SCAN_NODES = 10 ** 6
_FF_SCAN_RUN = [10 ** 7]
_FF_SCAN_DEPTH = 32


_SCAN_ATOMS = (int, str, _Fraction)


class _FFUnseen(Exception):
    """The guard's walk ran past a bound ("call" or "run")."""


def _ff_scan(args):
    """For each argument, the polynomial, matrix or vector over a finite
    field (or such a structure) it is or holds, or None: itself, or anywhere
    in its sequences, tuples, records and lists.  A sequence whose universe
    is the integers, the rationals or a finite field holds none and isn't
    walked. Sets can hold matrices over prime fields. _FFUnseen past the
    bounds."""
    left = [_FF_SCAN_NODES]

    def walk(x, d):
        if isinstance(x, _FFALL):
            return x
        if isinstance(x, MSet) and x.items and isinstance(x.items[0], _MFFMat):
            return x.items[0]
        rec = isinstance(x, MRec)
        if not (rec or isinstance(x, (MSeq, MTuple)) or type(x).__name__ == "MList"):
            return None
        if isinstance(x, MSeq):
            u, inf = x.universe, getattr(x, "_inf", None)
            if u is _ZZ or u is _QQ or inf is _ZZ or inf is _QQ or isinstance(u, _MFinField):
                return None
        if d >= _FF_SCAN_DEPTH:
            raise _FFUnseen("call")
        items = x.vals.values() if rec else x
        n = len(items)
        left[0] -= n
        _FF_SCAN_RUN[0] -= n
        if left[0] < 0:
            raise _FFUnseen("call")
        if _FF_SCAN_RUN[0] < 0:
            raise _FFUnseen("run")
        for y in items:
            if isinstance(y, _SCAN_ATOMS):
                continue  # (numbers and strings, without a call each)
            h = walk(y, d + 1)
            if h is not None:
                return h
        return None

    return [walk(a, 0) for a in args]


# The scan of the call being admitted (_ff_admit_args): one per argument.
_FF_CUR = [None]


def _held(k):
    h = _FF_CUR[0]
    return h[k] if h is not None and k < len(h) else None


def _ff_scalar(a):
    return _int(a) or _is_ff(a) or isinstance(a, _Fraction)


def _ff_poly_or_scalars(args):
    """Gcd, Lcm and Quotrem: polynomials and scalars, a polynomial among
    them; or (Gcd, Lcm) one sequence of polynomials."""
    if len(args) == 1 and isinstance(args[0], MSeq):
        return isinstance(_first_defined(args[0]), _MFFPoly)
    return len(args) == 2 and all(isinstance(a, _MFFPoly) or _ff_scalar(a) for a in args) and any(isinstance(a, _MFFPoly) for a in args)


def _ff_collection(args):
    return bool(args) and (isinstance(args[0], (MSeq, MSet, MRange)) or type(args[0]).__name__ == "MList")


def _ff_matrix_sig(args):
    # Magma 2.18-5 takes vector rows with both dimensions or with
    # the field and dimensions all inferred.
    if 1 <= len(args) <= 2 and isinstance(args[-1], _FFLIN):
        return True  # (Matrix(A), Matrix(R, A))
    if not args or not isinstance(_matrix_vector_base(args[-1]), _MFinField):
        return None
    if len(args) == 1:
        return True
    if len(args) == 2:
        return False
    if len(args) == 3:
        return _int(args[0]) and _int(args[1])
    if len(args) == 4 and isinstance(args[0], _MFinField) and all(_int(k) for k in args[1:-1]):
        return True
    return None


_P1 = lambda a: len(a) == 1 and isinstance(a[0], _MFFPoly)
# (a vector given where a matrix goes: Magma reads it as a matrix of one
# row, Determinant(A[1]) is "not square", not modelled: refused in words)
_factorization_sig = lambda a: _P1(a) or len(a) == 2 and isinstance(a[0], _MFFPoly) and _is_ring(a[1])
_M1 = lambda a: (len(a) == 1 and isinstance(a[0], _MFFMat)) or (None if any(isinstance(x, _MFFVec) for x in a) else False)
# Let the block and system operations diagnose different coefficient rings.
_M2 = lambda a: (len(a) == 2 and all(isinstance(x, (_smat.Matrix, _MFFMat)) for x in a)) or None
# Each intrinsic taught these structures, with what it takes: True if the
# arguments are of a signature it has, False if Magma has none for them
# ("Bad argument types"), None if Magma has one Sagebrush doesn't (refused
# in words).  An intrinsic not listed refuses them in words.
_FF_SIGS = {
    # (a polynomial over a finite field: NumberField's own message; anything else over one: Bad argument types)
    "NumberField": lambda a: len(a) == 1 and isinstance(a[0], _MFFPoly),
    "Dimension": lambda a: (len(a) == 1 and isinstance(a[0], (_MFFVecSpace, _MFFMatSpace))) or None,
    "Degree": lambda a: _P1(a) or (len(a) == 1 and isinstance(a[0], _MFFVecSpace)), "Coefficients": _P1, "LeadingCoefficient": _P1, "IsIrreducible": _P1, "IsPrime": _P1,
    "Factorization": _factorization_sig, "Factorisation": _factorization_sig,
    # (a sequence over a product universe, or over a polynomial ring over a finite field: its universe)
    "Universe": lambda a: (len(a) == 1 and (isinstance(_fixed_universe(a[0]), (_MPairUniverse, _MFFPolyRing, _MFFMatSpace, _MSubspace)) or
                                               isinstance(a[0], (MSeq, MSet)) and isinstance(_witness_elt(a[0]), _FFLIN))) or None,
    "Coefficient": lambda a: len(a) == 2 and isinstance(a[0], _MFFPoly) and _int(a[1]),
    "Derivative": lambda a: 1 <= len(a) <= 2 and isinstance(a[0], _MFFPoly) and (len(a) == 1 or _int(a[1])),
    "Integral": _P1,  # (refused in Magma's words: the characteristic is not 0)
    "Evaluate": lambda a: (_MMPoly and isinstance(a[0], _MMPoly) or len(a) == 2 and (isinstance(a[0], _MFunRatElt) or isinstance(a[0], _MFFPoly) and (isinstance(a[1], (_MFFPoly, _MFFMat)) or _held(1) is None) or
                                            _zq_poly(a[0]) and isinstance(a[1], (_MFFPoly, _MFFMat)))) or None,
    "IsSquare": lambda a: _P1(a) or None, "Sqrt": lambda a: _P1(a) or None,
    "Numerator": lambda a: _P1(a) or None, "Denominator": lambda a: _P1(a) or None,
    "Valuation": lambda a: (len(a) == 2 and isinstance(a[0], (_MFFPoly, _MFunRatElt)) and isinstance(a[1], _MFFPoly)) or None,
    "IsUnit": lambda a: _P1(a) or (len(a) == 1 and isinstance(a[0], _MFFMat)) or None,
    "Matrix": _ff_matrix_sig,
    "InnerProduct": lambda a: (len(a) == 2 and all(isinstance(v, _MFFVec) for v in a)) or None,
    "IsSymmetric": _M1, "Adjoint": _M1,
    "Submatrix": lambda a: len(a) == 5 and isinstance(a[0], _MFFMat),
    "Minors": lambda a: len(a) == 2 and isinstance(a[0], _MFFMat),
    "BlockMatrix": lambda a: len(a) == 3 and isinstance(a[2], MSeq) and isinstance(_held(2), _MFFMat),
    "HorizontalJoin": _M2, "VerticalJoin": _M2, "DirectSum": _M2, "IsConsistent": _M2,
    "InsertBlock": lambda a: len(a) == 4 and _M2(a[:2]),
    "Roots": lambda a: (1 <= len(a) <= 2 and isinstance(a[0], _MFFPoly) and (len(a) == 1 or _held(1) is None)) or None,
    "Quotrem": _ff_poly_or_scalars, "Resultant": lambda a: len(a) == 2 and _ff_poly_or_scalars(a),
    "IsMinusOne": _P1,
    "IsZero": lambda a: _P1(a) or len(a) == 1 and isinstance(a[0], _FFLIN + (MSeq,)),
    "IsOne": lambda a: _P1(a) or len(a) == 1 and isinstance(a[0], _FFLIN),
    "Characteristic": lambda a: (len(a) == 1 and isinstance(a[0], _MFFPolyRing)) or None,
    "FieldOfFractions": lambda a: len(a) == 1 and isinstance(a[0], _MFFPolyRing),
    "AssignNames": lambda a: len(a) == 2 and isinstance(a[0], _MFFPolyRing),
    # (of a matrix or vector its entries; of a polynomial over a finite field
    # Magma has one Sagebrush doesn't: refused in words)
    "Eltseq": lambda a: (len(a) == 1 and isinstance(a[0], (_MFFMat, _MFFVec))) or None,
    "Determinant": _M1, "Rank": _M1, "EchelonForm": _M1, "Kernel": _M1, "NullSpace": _M1, "Nullspace": _M1, "Transpose": _M1, "NumberOfRows": _M1, "NumberOfColumns": _M1,
    "Nrows": _M1, "Ncols": _M1, "CharacteristicPolynomial": _M1, "MinimalPolynomial": lambda a: _M1(a) or None, "Trace": lambda a: _M1(a) or None,
    # (of a polynomial or its ring, a matrix or a vector: its signatures check the rest)
    "ChangeRing": lambda a: (len(a) >= 1 and isinstance(a[0], (_MFFPoly, _MFFPolyRing) + _FFLIN)) or None,
    "RootsInSplittingField": lambda a: _P1(a) or (False if any(isinstance(x, _MFFPoly) for x in a) else None),
}
for _n in ("Gcd", "GCD", "GreatestCommonDivisor", "Lcm", "LCM", "LeastCommonMultiple"):
    # (of matrices Magma says its ring has no Gcd: refused in words)
    _FF_SIGS[_n] = lambda a: _ff_poly_or_scalars(a) or (None if any(isinstance(x, (_MFFPoly,) + _FFLIN) or
                                                                 (isinstance(x, MSeq) and _held(k) is not None) for k, x in enumerate(a)) else False)
for _n in ("Parent", "Type", "ISA", "Sprint", "Sprintf", "Polynomial"):
    _FF_SIGS[_n] = lambda a: True
# (number-field intrinsics: a polynomial over a finite field is Magma's Bad argument types; MaximalOrder's own error
# is said by _field)
for _n in ("Signature", "IntegralBasis", "ClassNumber", "ClassGroup", "UnitGroup", "Regulator", "UnitRank", "Decomposition"):
    _FF_SIGS[_n] = lambda a: False
_FF_SIGS["AssociativeArray"] = lambda a: len(a) == 1 and isinstance(a[0], (_MFinField, _MFFPolyRing, _MFFVecSpace))
_FF_SIGS["MaximalOrder"] = lambda a: len(a) == 1 and isinstance(a[0], _MFFPoly)
for _n in ("BaseRing", "CoefficientRing"):
    _FF_SIGS[_n] = lambda a: len(a) == 1 and isinstance(a[0], (_MFFPolyRing, _MFFPoly, _MFFMat, _MFFMatSpace, _MFFVecSpace))
# (those that check their arguments themselves)
for _n in ("Content PrimitivePart ContentAndPrimitivePart Contpp HasRoot IsMonic Reductum TrailingTerm TrailingCoefficient Exponents Support SquarefreePart IsDivisibleBy Interpolation Terms Monomials LeadingMonomial DicksonFirst DicksonSecond").split():
    _FF_SIGS[_n] = lambda a: True
for _n in ("Basis", "Zero"):
    _FF_SIGS[_n] = lambda a: (len(a) == 1 and isinstance(a[0], _MFFVecSpace)) or None
# (those that only move a collection's elements, or count them: any collection)
for _n in ("Seqset", "SequenceToSet", "Set", "Setseq", "SetToSequence", "IsEmpty", "Remove", "Subsets"):
    _FF_SIGS[_n] = lambda a: (_ff_collection(a) and all(map(_int, a[1:]))) or None
for _n in ("Append", "Include", "Exclude", "Insert", "Index", "Position", "Reverse", "Multiplicity", "Sort", "ParallelSort", "Prune"):
    _FF_SIGS[_n] = _ff_collection
_LINE_NAMES = "SwapRows SwapColumns AddRow AddColumn MultiplyRow MultiplyColumn RemoveRow RemoveColumn".split()
for _n in _LINE_NAMES:
    _FF_SIGS[_n] = lambda a: True  # (they check their arguments themselves)


for _n in _CURVES + ["EllipticCurve", "HyperellipticCurve"]:
    _FF_SIGS[_n] = _FF_SIGS.get(_n) or (lambda a: True)  # (lib/_magma_curves.py says what they don't take)


# Intrinsics that take any values, whatever they hold, and those that only
# move a collection's elements: the guard looks at their own arguments, not
# inside them (an Append in a loop doesn't walk the sequence each time).
_FF_PLAIN = frozenset("Parent Type ISA Sprint Sprintf Append Include Exclude Insert Remove Index Position Reverse Explode Sort ParallelSort Prune".split()
                      + _LINE_NAMES)


for _n in " ".join(_PIECES.values()).split():
    _FF_SIGS[_n] = lambda args: True  # (it checks its arguments itself; a count it doesn't take is refused as "not supported")


# the named parameters of an intrinsic over finite fields whose call the
# guard admits (its signature checked as without them)
_FF_PARAMS = {"Factorization": {"Al", "Proof"}, "Factorisation": {"Al", "Proof"}, "Roots": {"Max"}, "Determinant": {"Divisor", "Proof"},
              "Rank": {"Proof"}}


def _ff_admit_args(name, args, kw):
    """The argument guard for polynomials, matrices and vectors over finite
    fields (and their structures), wherever they are in the arguments."""
    sig = _FF_SIGS.get(name)
    ok = sig(args) if sig is not None and (set(kw) <= _FF_PARAMS.get(name, set()) or _piece(name)) else None
    if ok:
        return
    if ok is False:
        raise _bad_types(name, args, _located(name))
    held = [h for h in (_FF_CUR[0] or []) if h is not None]
    if not any(isinstance(h, _FFALL[2:]) for h in held):
        raise MagmaError("%s of a polynomial over a finite field (or its ring) is not supported yet" % name, "'%s'" % name)
    raise MagmaError("%s of a matrix or vector over a finite field is not supported yet" % name, "'%s'" % name)


def HermiteForm(M):
    return _multi([_mod_like(M, _mmat(M.hermite_form()))], show=1)


def EchelonForm(M):
    """The echelon form E (over Z the Hermite form, over a field the reduced
    row echelon form) and the transformation T with T * M = E, as Magma's
    (checked against Magma 2.18).  T is unique when M's rows are
    independent; else (which of them Magma's elimination gives is not
    pinned) assigning it is refused in words."""
    if isinstance(M, _MFFMat):
        _ffm_elim(M, "EchelonForm")
        E = M.M.echelon_form()
        T = M.M.solve_left(E) if M.M.rank() == M.nrows() else None
        return _multi([_MFFMat(M.F, E), _MFFMat(M.F, T) if T is not None else _echelon_t_refused()], show=1)
    if _fun_matrix(M):
        E, T = _ratfun().echelon(M)
        return _multi([E, _echelon_t_refused() if T is None else T], show=1)
    E = M.echelon_form()
    if M.rank() != M.nrows():
        return _multi([_mod_like(M, _mmat(E)), _echelon_t_refused()], show=1)
    T = M.solve_left(E)
    rows = [[int(x) if M.base_ring() == _sp.ZZ else x for x in r] for r in T._rows]
    return _multi([_mod_like(M, _mmat(E)), _MMatrix(M._base, rows, M.nrows())], show=1)


def Kernel(A):
    """The kernel of a matrix over Z, Q or a prime field, its rows' {v :
    v * A = 0}: the subspace (over Z the submodule, its basis the Hermite
    form of the saturated lattice) and its inclusion map into the full
    space of degree Nrows(A), as Magma's (checked against Magma 2.18)."""
    if isinstance(A, _MFFMat):
        if A.F.n != 1:
            raise MagmaError("Kernel of a matrix over a finite field not of prime order is not supported yet", "'Kernel'")
        _ffm_elim(A, "Kernel")
        B = A.M.left_kernel().basis_matrix()
        K = _MSubspace(_MFFVecSpace(A.F, A.nrows()), B._rows)
    elif isinstance(A, _smat.Matrix) and A._base in (_sa.ZZ, _sa.QQ):
        B = A.left_kernel().basis_matrix()
        K = _MSubspace(_MVectorSpace(A._base, A.nrows()), [[int(x) if A._base is _sa.ZZ else _Fraction(x) for x in r] for r in B._rows])
    else:
        raise MagmaError("Kernel of a %s is not supported yet" % _type_of(A), "'Kernel'")
    if K._full():
        K = K.A  # (all of it: the full space itself, as Magma's)
    if A.nrows() == A.ncols():
        return K  # (of a square matrix one value, Magma's)
    return _multi([K, _MInclusion(K, K.A if isinstance(K, _MSubspace) else K)], show=1)


NullSpace = Nullspace = Kernel


def IsSymmetric(A):
    import _magma_matrix
    return _magma_matrix.IsSymmetric(A)


def Minors(A, k):
    import _magma_matrix
    return _magma_matrix.Minors(A, k)


def Adjoint(A):
    import _magma_matrix
    return _magma_matrix.Adjoint(A)


def IsConsistent(A, B):
    """Solve X A = B. The third return value is the left kernel of A."""
    import _magma_matrix
    return _magma_matrix.IsConsistent(A, B)


def _echelon_t_refused():
    # (refused at the := itself, as IsOne(T) or any other use would
    # otherwise read it: E, _ := EchelonForm(A) still discards it)
    v = _ValueNotModelled("EchelonForm's transformation of a matrix whose rows are dependent is not supported yet",
                          "'EchelonForm'")
    v.at_assign = True
    return v


def _no_module(M, name):
    if isinstance(M, _MModMat):
        raise MagmaError("%s of a matrix of a module of matrices (a product of matrices not square) is not supported yet" % name, "'%s'" % name)


def SmithForm(M):
    _no_module(M, "SmithForm")
    D, U, V = M.smith_form()
    return _multi([_mmat(D), _mmat(U), _mmat(V)])


def ElementaryDivisors(M):
    _not_made("ElementaryDivisors", M, yet=_AbGroup)
    return MSeq(d for d in M.elementary_divisors() if d)


def LLL(M, *, Delta=None):
    if Delta is not None:
        # the reduced basis depends on Delta, which isn't passed on
        raise MagmaError("LLL with the parameter Delta is not supported yet")
    _no_module(M, "LLL")
    return _multi([_mmat(M.LLL())], show=1)


def Determinant(M, *, Divisor=None, Proof=None):
    """The determinant; Divisor (a known divisor of it) and Proof are
    accepted, as Magma's, and need nothing here: the computation is exact."""
    # (the argument first, then the parameter, as Magma's: a matrix not
    # square is that error whatever Divisor is; Divisor := 0 is no divisor)
    if isinstance(M, _MFFMat):
        _ffm_square(M, "Determinant")
    elif not isinstance(M, _smat.Matrix):
        raise _bad_types("Determinant", (M,))
    elif M.nrows() != M.ncols():
        raise _arg_error("Determinant", "Argument 1 is not square")
    if Divisor and not (isinstance(M, _smat.Matrix) and M.base_ring() == _sp.ZZ):
        raise MagmaError("Coefficient ring must be Z", "'Determinant'")
    if isinstance(M, _MFFMat):
        _ffm_elim(M, "Determinant")
        return M.M.det()
    return M.det()


def Transpose(M):
    if isinstance(M, _MFFMat):
        return _MFFMat(M.F, M.M.transpose(), M.mod)
    return _mod_like(M, _mmat(M.transpose()))


def NumberOfRows(M):
    return M.nrows()


def NumberOfColumns(M):
    return M.ncols()


Nrows, Ncols = NumberOfRows, NumberOfColumns


def Rank(x, *, Proof=None):
    _not_made("Rank", x, yet=_sfrac.PrincipalIdeal)
    if isinstance(x, _MMRing) and Proof is not None:
        raise _param_undefined("Rank", "Proof", (x,))
    if isinstance(x, _MFFMat):
        _ffm_elim(x, "Rank")
        return x.M.rank()
    if isinstance(x, _smat.Matrix):
        return _ratfun().rank(x) if _fun_matrix(x) else x.rank()
    if isinstance(x, _MFunRat):
        return 1
    if not hasattr(x, "rank"):
        raise _bad_types("Rank", (x,))  # (Rank(1): Magma's, never a Python error)
    return x.rank()


# ------------------------------------------------------------------ permutation groups

# Magma prints a group's order as a number only below this, and then its factorization alone
_ORDER_SHOWN = 2 ** 30


def _order_factors(n):
    """A group's order as Magma factors it: 2^3 * 3."""
    return " * ".join(str(p) if e == 1 else "%d^%d" % (p, e) for p, e in _sa.factor(n)) if n > 1 else "1"


def _order_text(n):
    """Order = 24 = 2^3 * 3, as Magma prints a group's order."""
    f = _order_factors(n)
    if n >= _ORDER_SHOWN:
        return "Order = %s" % f
    return "Order = %d" % n if f == str(n) else "Order = %d = %s" % (n, f)


def _no_covering_group():
    """Magma's error for a permutation coerced into a permutation group of
    another degree (Sym(5)!(Sym(4)!(1, 2))), with no empty line after it;
    one of the same degree that isn't in the group is an illegal
    coercion."""
    return MagmaError("Could not find a covering group\nLHS: GrpPerm\nRHS: GrpPermElt", "'!'", False)


def _not_in_group(x):
    """Magma's error for G!x, x of G's degree and not in G (with no empty line after it)."""
    return MagmaError("Illegal coercion\nLHS: GrpPerm\nRHS: %s" % ("[RngIntElt]" if isinstance(x, (MSeq, MRange)) else "GrpPermElt"), "'!'", False)


def _sym_transversal(n, k):
    """Representatives (image tuples) for the orbit of k under the pointwise
    stabilizer of 1 .. k-1 in Sym(n), in Magma's order: breadth first from k,
    each generator followed by its inverse, a new point's representative the
    previous one times that generator. The generators are (1, 2, .., n) and
    (1, 2) at k = 1, and (k, k+1), .., (n-1, n) after."""
    def perm(*cycles):
        p = list(range(1, n + 1))
        for c in cycles:
            for a, b in zip(c, c[1:] + c[:1]):
                p[a - 1] = b
        return tuple(p)
    gens = [perm(tuple(range(1, n + 1))), perm((1, 2))] if k == 1 else [perm((j, j + 1)) for j in range(k, n)]
    moves = []
    for g in gens:
        inv = [0] * n
        for i, x in enumerate(g):
            inv[x - 1] = i + 1
        moves += [g, tuple(inv)]
    reps, order = {k: tuple(range(1, n + 1))}, [k]
    for a in order:
        for g in moves:
            b = g[a - 1]
            if b not in reps:
                reps[b] = tuple(g[x - 1] for x in reps[a])  # reps[a], then g
                order.append(b)
    return [reps[b] for b in order]


def _sym_elements(n, k):
    """Sym(n)'s elements fixing 1 .. k-1, as image tuples, in Magma's order."""
    if k >= n:
        yield tuple(range(1, n + 1))
        return
    us = _sym_transversal(n, k)
    for h in _sym_elements(n, k + 1):
        for u in us:
            yield tuple(u[x - 1] for x in h)  # h, then u


def _same_degree(x, y):
    """Whether two permutations move as many points: refused for one of a quotient and one from elsewhere, since a
    quotient's points are Magma's choice (lib/_magma_groups.py show_points)."""
    if x.G is not y.G:
        _groups().same_points(x.G, y.G)
    return x.G._n == y.G._n


def _perm_member(G, x):
    """Magma's errors for x in G, G a permutation group: x no permutation, or one of another degree."""
    if not isinstance(x, _MPerm):
        raise MagmaError("Bad argument types", "'in'", True)
    _groups().same_points(G, x.G)
    if x.G._n != G._n:
        raise MagmaError("Arguments have no covering structure", "'in'", True)


class _OwnIntrinsics(dict):
    """What intrinsics that other kinds of arguments share do for a permutation group or its elements (lib/_magma_groups_more.py,
    loaded when one is called)."""

    def __init__(self, names):
        dict.__init__(self, ((name, _groups_intrinsic(name)) for name in names.split()))


class _MSymGroup:
    """Sym(n): the symmetric group on 1 .. n (GrpPerm), its elements the
    permutations, composed left to right as Magma's: i^(p*q) = (i^p)^q."""

    _own_intrinsics = _OwnIntrinsics("Degree Exponent FactoredOrder Generators IsNilpotent IsPrimitive IsSymmetric IsTransitive Orbit Rep Representative Set "
                                     "Stabiliser Stabilizer Support")

    _marked = False  # (True: on the points of a quotient, lib/_magma_groups.py _QuotientSym)

    def __init__(self, n):
        self.n = self._n = n

    def __repr__(self):
        name = _global_name(self)
        text = "Symmetric group %sacting on a set of cardinality %d\n%s" % (name + " " if name else "", self.n, _order_text(_math.factorial(self.n)))
        if self._shown:
            text = "\n".join([text, *_groups().generator_lines(self, lambda: _groups().gens_of(self))])
        return text

    _shown = False

    def _magma_gen(self, i):
        groups = _groups()
        groups._admit_points(self.n)
        g = groups.generator(self, groups.gens_of(self), i)
        if i:
            self._shown = True  # Magma prints the generators once asked for
        return g

    def __eq__(self, other):
        # (DihedralGroup(3) is Sym(3): one element of a set, as Magma's)
        if isinstance(other, _MDihedralGroup):
            return other == self
        return isinstance(other, _MSymGroup) and other.n == self.n

    def __hash__(self):
        return hash(("Sym", self.n))

    def _magma_card(self):
        return _math.factorial(self.n)

    def __iter__(self):
        # Every permutation in Magma's order: h*u, with h over the stabilizer
        # of 1 (outer, in this same order) and u over the coset
        # representatives for the image of 1 (inner).
        # (one at a time, however many: kept are only the representatives, n points each: n of them at the first
        # level, n - 1 at the next, ... and 2 at the last)
        if self.n * (self.n * (self.n + 1) // 2 - 1) > _COLLECT_MAX:
            raise _collect_refusal("The coset representatives of a symmetric group, more than %d points in all")
        self._shown = True  # (Magma prints its generators from then on)
        for images in _sym_elements(self.n, 1):
            yield _MPerm(self, images)

    def _identity(self):
        return _MPerm(self, tuple(range(1, self._n + 1)))

    def _magma_contains(self, x):
        _perm_member(self, x)
        return True

    def _magma_coerce(self, x):
        if isinstance(x, _MPerm):
            _groups().same_points(self, x.G)
            if x.G == self:
                return x  # (an equal Sym(n)'s element stays its own: K!a for a in G is in G, as Magma's)
            if x.G._n == self._n:
                return _MPerm(self, x.images)  # (a dihedral group's, of degree n)
            raise _no_covering_group()
        if type(x) is int:
            if x == 1:
                return self._identity()  # (the integer 1, and no other, is the identity)
            raise MagmaError("Illegal coercion\nLHS: GrpPerm\nRHS: RngIntElt", "'!'", False)
        if isinstance(x, (MSeq, MRange)):
            # G![images]: the permutation i -> images[i], integers only
            # (CORR-DFC-4)
            images = tuple(x)
            bad = next((y for y in images if isinstance(y, bool) or not isinstance(y, int)), None)
            if bad is not None:
                raise MagmaError("Illegal coercion\nLHS: GrpPerm\nRHS: [%s]" % _type_of(bad), "'!'", False)
            if len(images) != self.n or sorted(images) != list(range(1, self.n + 1)):
                raise MagmaError("Illegal coercion\nLHS: GrpPerm\nRHS: [%s]" % ("RngIntElt" if images else ""), "'!'", False)
            return _MPerm(self, images)
        if type(x) is MTuple:
            # (a tuple <a, b> is not a cycle: Magma's G!<1, 2> is an illegal coercion, its RHS shown as <>)
            raise MagmaError("Illegal coercion\nLHS: GrpPerm\nRHS: <>", "'!'", False)
        cycles = [x] if isinstance(x, _MCycle) else list(x) if isinstance(x, _MCycles) else None
        if cycles is None:
            # (nothing else goes in)
            raise MagmaError("Illegal coercion\nLHS: GrpPerm\nRHS: %s" % ("{%s}" % _elt_type(x) if isinstance(x, MSet) else _type_of(x)), "'!'", False)
        images = list(range(1, self.n + 1))
        p = self._identity()
        for c in cycles:
            if isinstance(c, _MPerm):
                # (a commutator in the product, (1, 2)(x, y): a permutation, multiplied in as Magma's, which says
                # a degree other than the group's at its '*')
                if c.G.n != self.n:
                    raise MagmaError("Arguments are not compatible\nArgument types given: GrpPermElt, GrpPermElt", "'*'", True)
                p = p * _MPerm(self, c.images)
                continue
            pts = list(c)
            if not pts or len(set(pts)) != len(pts) or any(isinstance(a, bool) or not isinstance(a, int) or not 1 <= a <= self.n for a in pts):
                raise MagmaError("Bad arguments to cycle or commutator construction", "elt< ... >", True, getattr(c, "_pos", None))
            img = list(range(1, self.n + 1))
            for k, a in enumerate(pts):
                img[a - 1] = pts[(k + 1) % len(pts)]
            p = p * _MPerm(self, tuple(img))
        return p


class _MPerm:
    """A permutation of 1 .. n, an element of Sym(n) (GrpPermElt)."""

    __slots__ = ("G", "images")
    _own_intrinsics = _OwnIntrinsics("IsId IsIdentity Support")

    def __init__(self, G, images):
        self.G, self.images = G, tuple(images)

    def parent(self):
        return self.G

    def _magma_parent(self):
        return self.G

    def __hash__(self):
        return hash(self.images)

    def __eq__(self, o):
        return isinstance(o, _MPerm) and o.images == self.images

    def _magma_eq(self, o, op):
        if isinstance(o, _MPerm):
            _groups().same_points(self.G, o.G)
        if not isinstance(o, _MPerm) or (o.G._n != self.G._n and o.G != self.G):
            raise MagmaError("Arguments are not compatible\nArgument types given: GrpPermElt, %s" % _ext_type(o), "'%s'" % op, True)
        return o.images == self.images

    def _cycles(self):
        _groups().show_points(self)
        seen, out = set(), []
        for i in range(1, self.G.n + 1):
            if i in seen or self.images[i - 1] == i:
                continue
            c, j = [], i
            while j not in seen:
                seen.add(j)
                c.append(j)
                j = self.images[j - 1]
            out.append(c)
        return out

    def __repr__(self):
        cs = self._cycles()
        if not cs:
            return "Id(%s)" % (_global_name(self.G) or "$")
        return "".join("(" + ", ".join(str(a) for a in c) + ")" for c in cs)

    def __mul__(self, o):
        if not isinstance(o, _MPerm):
            raise _bad_types("*", (self, o))
        G = self.G
        # (two groups, not two equal ones: DihedralGroup(4) made twice gives
        # two groups that are eq, and their elements' product is Sym(4)'s,
        # as Magma's; a group's and its subgroup's is in the group:
        # lib/_magma_groups.py cover)
        if o.G is not G:
            _groups().same_points(G, o.G)
            if o.G._n != G._n:
                raise MagmaError("Arguments are not compatible\nArgument types given: GrpPermElt, GrpPermElt", "'*'", True)
            G = _groups().cover(G, o.G)
        # (left to right: i^(p*q) = (i^p)^q)
        return _MPerm(G, tuple(o.images[self.images[i] - 1] for i in range(G._n)))

    def _inverse(self):
        inv = [0] * self.G._n
        for i, j in enumerate(self.images):
            inv[j - 1] = i + 1
        return _MPerm(self.G, tuple(inv))

    def __pow__(self, k):
        if isinstance(k, _MPerm):
            # p^q: conjugation q^-1 p q
            return k._inverse() * self * k
        if not isinstance(k, int) or isinstance(k, bool):
            raise _bad_types("^", (self, k))
        b = self if k >= 0 else self._inverse()
        r, k = self.G._identity(), abs(k) % max(self._order(), 1)
        while k:
            if k & 1:
                r = r * b
            b = b * b
            k >>= 1
        return r

    def __rpow__(self, i):
        # i^p: the image of the point i
        _groups().show_points(self)
        if isinstance(i, int) and not isinstance(i, bool) and 1 <= i <= self.G.n:
            return self.images[i - 1]
        if _is_perm_group(i):
            raise MagmaError("the conjugate of a permutation group is not supported yet", "'^'", True)
        raise MagmaError("Cannot apply permutation to this object", "'^'", True)

    def _order(self):
        o, seen = 1, [False] * self.G._n  # (not _cycles: the order needs no points shown)
        for i in range(self.G._n):
            k = 0
            while not seen[i]:
                seen[i], i, k = True, self.images[i] - 1, k + 1
            if k > 1:
                o = o * k // _math.gcd(o, k)
        return o

    def _sign(self):
        return -1 if sum(len(c) - 1 for c in self._cycles()) % 2 else 1


@_signature("SymmetricGroup", "SetEnum", ret="GrpPerm")
@_signature("SymmetricGroup", "RngIntElt", ret="GrpPerm")
def _symmetric_group(n):
    return _sym(n, "SymmetricGroup")


@_signature("SymmetricGroup", "Cat", "SetEnum", ret="Grp")
@_signature("SymmetricGroup", "Cat", "RngIntElt", ret="Grp")
def _symmetric_group_cat(C, n):
    return _sym_cat(C, n, "SymmetricGroup")


@_signature("Sym", "Cat", "SetEnum", ret="Grp")
@_signature("Sym", "Cat", "RngIntElt", ret="Grp")
def _sym_cat(C, n, name="Sym"):
    """Sym(GrpPerm, n) is Sym(n), as Magma's, and Sym(GrpFP, n) is refused in
    words; Magma has no other category, and GrpFP for an integer only
    (checked against Magma 2.18)."""
    if C != "GrpPerm" and (C != "GrpFP" or isinstance(n, MSet)):
        raise _bad_types(name, (C, n), _call_pos(name))
    if C != "GrpPerm":
        raise _no_category(name, C)
    if not isinstance(n, MSet) and n < 1:
        raise MagmaError("Argument 2 (%d) should be >= 1" % n, "'%s'" % name, True, _call_pos(name))
    return _sym(n, name)


@_signature("Sym", "SetEnum", ret="GrpPerm")
@_signature("Sym", "RngIntElt", ret="GrpPerm")
def _sym(n, name="Sym"):
    """The symmetric group on 1 .. n."""
    if isinstance(n, MSet):
        # Distinct integers in [1 .. #n] exhaust that interval.
        if not n or not all(_int(x) and 1 <= x <= len(n) for x in n.items):
            raise _arg_error(name, "%s of a SetEnum is not supported yet unless the set is {1..n}" % name)
        n = len(n)
    if n < 1:
        raise _arg_error(name, "Argument 1 (%d) should be >= 1" % n)
    if n > _SYM_MAX:
        raise MagmaError("Sym(n) for n above %d is not supported yet" % _SYM_MAX, "'Sym'")
    return _MSymGroup(n)


# the largest n of Sym(n): its permutations are tuples of n points
_SYM_MAX = 10 ** 4


class _MDihedralGroup:
    """DihedralGroup(n), n >= 3: the symmetries of an n-gon as permutations
    of 1 .. n (GrpPerm), generated by the rotation (1, 2, ..., n) and the
    reflection i -> n + 1 - i ((1, 2) for n = 3, where Magma's is Sym(3)
    and prints as one). Checked against Magma 2.18."""

    _own_intrinsics = _MSymGroup._own_intrinsics

    def __init__(self, n):
        self.n = self._n = n
        # (DihedralGroup(3) is Magma's Sym(3), printed without its
        # generators until one has been asked for, G.1 or G.2)
        self._shown = n != 3

    def _gens(self):
        n = self.n
        r = tuple(list(range(2, n + 1)) + [1])
        s = (2, 1, 3) if n == 3 else tuple(n + 1 - i for i in range(1, n + 1))
        return _MPerm(self, r), _MPerm(self, s)

    def __repr__(self):
        name = _global_name(self)
        g = list(_groups().generator_lines(self, lambda: [x.images for x in self._gens()])) if self._shown else []
        kind = "Symmetric group" if self.n == 3 else "Permutation group"
        return "%s %sacting on a set of cardinality %d\n%s%s" % (kind, name + " " if name else "", self.n, _order_text(2 * self.n),
                                                                 "".join("\n" + t for t in g))

    def __eq__(self, other):
        if isinstance(other, _MSymGroup):
            return self.n == 3 and other.n == 3
        return isinstance(other, _MDihedralGroup) and other.n == self.n

    def __hash__(self):
        return hash(("Sym", 3) if self.n == 3 else ("Dihedral", self.n))

    def _magma_card(self):
        return 2 * self.n

    def __iter__(self):
        import _magma_groups_more
        return _magma_groups_more.iterate(self)

    def _identity(self):
        return _MPerm(self, tuple(range(1, self.n + 1)))

    def _magma_gen(self, i):
        if isinstance(i, bool) or not isinstance(i, int) or not -2 <= i <= 2:
            raise MagmaError("Argument 2 (%s) should be in the range [-2 .. 2]" % i, "'.'", True)
        if i == 0:
            return self._identity()
        self._shown = True
        g = self._gens()[abs(i) - 1]
        return g if i > 0 else g._inverse()

    def _has(self, images):
        # (a rotation i -> i + a - 1 or a reflection i -> a + 1 - i, mod n)
        n = self.n
        if n == 3:
            return True
        a = images[0]
        rot = all(images[i - 1] == (i + a - 2) % n + 1 for i in range(1, n + 1))
        ref = all(images[i - 1] == (a - i) % n + 1 for i in range(1, n + 1))
        return rot or ref

    def _magma_contains(self, x):
        _perm_member(self, x)
        return self._has(x.images)

    def _magma_coerce(self, x):
        # (cycles or images made a permutation as Sym(n)'s, then admitted
        # only if it is the group's: G!(1, 2) is Magma's Illegal coercion)
        p = x if isinstance(x, _MPerm) else _MSymGroup(self.n)._magma_coerce(x)
        if p.G.n != self.n:
            raise _no_covering_group()
        if self._has(p.images):
            return _MPerm(self, p.images)
        raise _not_in_group(x)


def DihedralGroup(*args):
    """The dihedral group of order 2n as permutations of 1 .. n;
    DihedralGroup(GrpPerm, n) is the same group, as Magma's, and of GrpPC,
    GrpFP or GrpGPC refused in words; any other category is Magma's Bad
    argument types (checked against Magma 2.18)."""
    which = 1
    if len(args) == 2 and isinstance(args[0], _Cat):
        if args[0] not in ("GrpPerm", "GrpPC", "GrpFP", "GrpGPC") or isinstance(args[1], bool) or not isinstance(args[1], int):
            # (both arguments in the types given, as Magma lists them)
            raise _bad_types("DihedralGroup", args, _call_pos("DihedralGroup"))
        if args[0] != "GrpPerm":
            raise _no_category("DihedralGroup", args[0])
        args, which = args[1:], 2
    if len(args) != 1:
        raise _bad_types("DihedralGroup", args)
    n = args[0]
    if isinstance(n, bool) or not isinstance(n, int):
        raise _bad_types("DihedralGroup", (n,))
    if n < 3:
        raise MagmaError("Argument %d (%d) should be >= 3" % (which, n), "'DihedralGroup'", True, _call_pos("DihedralGroup"))
    if n > _SYM_MAX:
        raise MagmaError("DihedralGroup(n) for n above %d is not supported yet" % _SYM_MAX, "'DihedralGroup'")
    return _MDihedralGroup(n)


@_signature("ConjugacyClasses", "GrpPerm", ret="SeqEnum")
def _conjugacy_classes(G):
    """Sym(n)'s conjugacy classes, as Magma lists and prints them, and
    Alt(n)'s in an order of our own (lib/_magma_classes.py, loaded when
    first used)."""
    import _magma_classes
    return _magma_classes.conjugacy_classes(G)


@_signature("Classes", "GrpPerm", ret="SeqEnum")
def _classes(G):
    """ConjugacyClasses' other name."""
    return _conjugacy_classes(G)


@_signature("CharacterTable", "GrpPerm", ret="SeqEnum")
def _character_table(G):
    """The ordinary irreducible characters of a permutation group, by increasing degree."""
    import _magma_classes
    return _magma_classes.character_table(G)


@_signature("InnerProduct", "AlgChtrElt", "AlgChtrElt", ret="FldRatElt")
def _character_inner_product(x, y):
    """The class-size weighted inner product of two characters of the same group."""
    import _magma_classes
    return _magma_classes.inner_product(x, y)


@_signature("InnerProduct", "ModTupFldElt", "ModTupFldElt", ret="FldElt")
def _vector_inner_product(v, w):
    import _magma_mat_query
    return _magma_mat_query._inner_product(v, w)


_unimplemented_signature("InnerProduct", "ModTupRngElt", "ModTupRngElt", ret="RngElt")


@_signature("NumberOfClasses", "GrpPerm", ret="RngIntElt")
def _number_of_classes(G):
    """The number of conjugacy classes of a permutation group."""
    import _magma_classes
    return _magma_classes.number_of_classes(G)


@_signature("Nclasses", "GrpPerm", ret="RngIntElt")
def _nclasses(G):
    """NumberOfClasses' other name, as Magma has both."""
    return _number_of_classes(G)


def _perm_subgroup(H, G):
    """Whether the permutation group H is a subgroup of G (same degree, its
    generators in G); undecided (a membership test the engine refuses, as
    for a large degree) counts as a subgroup, so its image is refused in
    words, never Magma's not-in-the-domain error on a guess."""
    if H.n != G.n:
        return False
    try:
        return all(_in(_MPerm(H, tuple(g)), G) for g in _groups().gens_of(H))
    except (MagmaError, ValueError, MemoryError):
        return True


def _is_sym(G):
    """Whether the permutation group G is a Sym(n) object: Sym(n), or
    DihedralGroup(3), which is Magma's Sym(3)."""
    return isinstance(G, _MSymGroup) or (isinstance(G, _MDihedralGroup) and G.n == 3)


def _is_perm_group(x):
    """A permutation group: Sym(n), DihedralGroup(n), or one of
    lib/_magma_groups.py's (not imported here)."""
    return isinstance(x, (_MSymGroup, _MDihedralGroup)) or getattr(type(x), "_lazy_magma_type", None) == "GrpPerm"


def _groups():
    import _magma_groups
    return _magma_groups


def _ctor_base(pos):
    """The enclosing constructor's base for $.i, even inside G!x."""
    for base, degree in reversed(_CYCLE_CTX):
        if degree is None:
            return base
    raise MagmaError("Bad dollar structure", None, True, pos)


def _group_ctor(kind, first, gens, pos, params=()):
    """PermutationGroup< n | gens > and sub< G | gens > (lib/_magma_groups.py):
    gens (a function of no arguments) evaluated in a permutation group's
    context, so that a cycle written there is made (_cycle), as Magma's."""
    _CYCLE_CTX.append((_ctx_group(first, pos), None))
    try:
        gens = gens()
    finally:
        _CYCLE_CTX.pop()
    return _group_built(kind, first, gens, pos, params)


def _ctx_group(first, pos=None):
    """The group a cycle written in PermutationGroup< n | ... > or sub< G | ... >
    belongs to (its arithmetic): G, or Sym(n) for a degree, which is checked
    first, before any generator, as Magma's SymmetricGroup checks it (true,
    0 refused there; past the collection bound, its refusal)."""
    if isinstance(first, bool):
        raise MagmaError("Bad argument types\nArgument types given: BoolElt", "'SymmetricGroup'", True, pos)
    if isinstance(first, int):
        if first < 1:
            raise MagmaError("Argument 1 (%d) should be >= 1" % first, "'SymmetricGroup'", True, pos)
        # (the constructor's own admission of its points, before any are made: N := 2^128 is refused in words;
        # PermutationGroup< 10001 | > is made, as before)
        _groups()._admit_points(first)
        return _MSymGroup(first)
    return first


def _ctx_push(first, pos=None):
    """first, a permutation group's context entered for generators evaluated
    in place (ones that bind names, as exists(w){ ... } does), which
    _group_ctor_after leaves; an error in them ends the statement, where
    _report clears the context (_ctx_enter's invariant)."""
    _CYCLE_CTX.append((_ctx_group(first, pos), None))
    return first


def _group_ctor_after(kind, first, gens, pos, params=()):
    """_group_ctor for generators evaluated in place (_ctx_push)."""
    _CYCLE_CTX.pop()
    return _group_built(kind, first, gens, pos, params)


def _matrix_group(n, K, gens, pos):
    """MatrixGroup< n, K | gens >."""
    import _magma_matgroups
    return _magma_matgroups.construct(n, K, gens, pos)


def _classical_intrinsic(name):
    def intrinsic(*args):
        import _magma_matgroups
        return _magma_matgroups.classical(name, args)
    intrinsic.__name__ = intrinsic.__qualname__ = name
    return intrinsic


for _name in "GL GeneralLinearGroup SL SpecialLinearGroup".split():
    globals()[_name] = _classical_intrinsic(_name)


def _hom_images(A, B, images, pos):
    import _magma_constructors
    return _magma_constructors._hom_images(A, B, images, pos)


def _group_built(kind, first, gens, pos, params):
    import _magma_constructors
    return _magma_constructors._group_built(kind, first, gens, pos, params)


@_signature("Alt", "RngIntElt", ret="GrpPerm")
def _alt(n):
    """The alternating group on 1 .. n, with Magma's generators."""
    if n < 1:
        raise MagmaError("Argument 1 (%d) should be >= 1" % n, "'Alt'", True, _call_pos("Alt"))
    if n > _COLLECT_MAX:
        raise _collect_refusal()  # (its generators are lists of n points, collections)
    return _groups().alt(n)


@_signature("Alt", "Cat", "RngIntElt", ret="Grp")
def _alt_cat(C, n):
    """Alt(GrpPerm, n) is Alt(n), as Magma's, and Alt(GrpFP, n) is refused in
    words; Magma has no other category (checked against Magma 2.18)."""
    if C not in ("GrpPerm", "GrpFP"):
        raise _bad_types("Alt", (C, n), _call_pos("Alt"))
    if C != "GrpPerm":
        raise _no_category("Alt", C)
    if n < 1:
        raise MagmaError("Argument 2 (%d) should be >= 1" % n, "'Alt'", True, _call_pos("Alt"))
    return _alt(n)


@_signature("CyclicGroup", "RngIntElt", ret="GrpPerm")
def _cyclic_group(n):
    """The cyclic group of order n, generated by (1, 2, ..., n)."""
    if n < 1:
        raise MagmaError("Argument 1 (%d) should be >= 1" % n, "'CyclicGroup'", True, _call_pos("CyclicGroup"))
    if n > _COLLECT_MAX:
        raise _collect_refusal()  # (its generators are lists of n points, collections)
    return _groups().cyclic(n)


@_signature("CyclicGroup", "Cat", "RngIntElt", ret="Grp")
def _cyclic_group_cat(C, n):
    """CyclicGroup(GrpPerm, n) is CyclicGroup(n), as Magma's; the group of
    group category Magma also has it for (GrpAb, GrpPC, GrpFP, GrpGPC) is
    refused in words, and any other category is Magma's Bad argument types
    (checked against Magma 2.18)."""
    if C not in ("GrpPerm", "GrpAb", "GrpPC", "GrpFP", "GrpGPC"):
        raise _bad_types("CyclicGroup", (C, n), _call_pos("CyclicGroup"))  # (a category Magma has none for: GrpMat, GrpPermElt)
    if C != "GrpPerm":
        raise _no_category("CyclicGroup", C)
    if n < 1:
        raise MagmaError("Argument 2 (%d) should be >= 1" % n, "'CyclicGroup'", True, _call_pos("CyclicGroup"))
    return _cyclic_group(n)


@_signature("Orbits", "GrpPerm", ret="SeqEnum")
def _orbits(G):
    """The orbits of a permutation group, in Magma's order."""
    return _groups().orbits(G)


@_signature("Orbit", "GrpPerm", "RngIntElt", ret="GSetIndx")
def _orbit(G, x):
    """The orbit of a point, in the order Magma lists it."""
    return _groups().orbit(G, x)


@_signature("Stabilizer", "GrpPerm", "RngIntElt", ret="GrpPerm")
def _stabilizer(G, x):
    """The stabilizer of a point (its generators Sagebrush's own)."""
    return _own_gens(_groups().stabilizer(G, x))


def _own_gens(H):
    """H marked as given by generators that needn't be Magma's: its
    conjugacy classes' order would show them (lib/_magma_classes.py)."""
    H.own_gens = True
    return H


@_signature("Stabiliser", "GrpPerm", "RngIntElt", ret="GrpPerm")
def _stabiliser(G, x):
    """Stabilizer's other spelling, as Magma has both."""
    return _own_gens(_groups().stabilizer(G, x, "Stabiliser"))


@_signature("IsTransitive", "GrpPerm", ret="BoolElt")
def _is_transitive(G):
    """Whether a permutation group is transitive on 1 .. n."""
    return _groups().is_transitive(G)


@_signature("IsAbelian", "GrpPerm", ret="BoolElt")
def _is_abelian(G):
    """Whether a permutation group is abelian."""
    return _groups().is_abelian(G)


@_signature("IsSolvable", "GrpPerm", ret="BoolElt")
def _is_solvable(G):
    """Whether a permutation group is solvable."""
    return _groups().is_solvable(G)


@_signature("DerivedGroup", "GrpPerm", ret="GrpPerm")
@_signature("DerivedSubgroup", "GrpPerm", ret="GrpPerm")
def _derived_subgroup(G):
    """The commutator subgroup (its generators Sagebrush's own)."""
    return _own_gens(_groups().derived_subgroup(G))


@_signature("IsAbelian", "GrpAb", ret="BoolElt")
def _abelian_is_abelian(A):
    """Whether an abelian group is abelian."""
    return True


@_signature("Ngens", "GrpAb", ret="RngIntElt")
def _abelian_ngens(A):
    """The number of generators of an abelian group."""
    return len(A.invs)


@_signature("DirectProduct", "GrpPerm", "GrpPerm", ret="GrpPerm")
def _direct_product(G, H):
    product = _groups().direct_product(G, H)
    maps = _ValueNotModelled("DirectProduct's embeddings are not supported yet", "'DirectProduct'")
    maps.at_assign = True
    return _multi([product, maps, maps])


@_signature("Center", "GrpPerm", ret="GrpPerm")
def _center(G):
    return _groups().center(G)


@_signature("Normalizer", "GrpPerm", "GrpPerm", ret="GrpPerm")
def _normalizer(G, H):
    if G.n != H.n:
        raise _arg_error("Normalizer", "Could not find a covering group")
    return _groups().normalizer(G, H)


@_signature("SylowSubgroup", "GrpPerm", "RngIntElt", ret="GrpPerm")
def _sylow_subgroup(G, p):
    if p < 2 or not IsPrime(p):
        raise _arg_error("SylowSubgroup", "Argument 2 (%d) should be prime" % p)
    return _groups().sylow(G, p)


@_signature("NormalSubgroups", "GrpPerm", ret="SeqEnum")
def _normal_subgroups(G):
    return _groups().normal_subgroups(G)


@_signature("Subgroups", "GrpPerm", ret="SeqEnum")
def _subgroups(G):
    return _groups()._SmallGroup(G).subgroups()


@_signature("Ngens", "GrpPerm", ret="RngIntElt")
def _ngens(G):
    """The number of generators of a permutation group."""
    return _groups().ngens(G)


class _IsoNotModelled:
    """The isomorphism IsIsomorphic returns with true: Magma prints it (a
    map of fields, or of groups by their generators' images) in a form not
    modelled, so printing it, assigning it or using it is refused."""

    def _refuse(self, *args):
        raise MagmaError("the isomorphism IsIsomorphic returns (its second value, and printing a true result) is not supported yet", "'IsIsomorphic'")

    __repr__ = __str__ = __call__ = _refuse

    def __getattr__(self, name):
        # (an intrinsic reading it, as Domain(h) reads h.dom: refused in
        # words; private names stay absent, for getattr(x, "_n", None) probes)
        if name.startswith("_"):
            raise AttributeError(name)
        self._refuse()


class _ValueNotModelled(_IsoNotModelled):
    """A further return value Sagebrush doesn't model: assigning it, printing it or using it is refused, in words."""

    at_assign = False  # (True: refused at the := as well, unless assigned to _)

    def __init__(self, msg, where):
        self.msg, self.where = msg, where

    def _refuse(self, *args):
        raise _Refusal(self.msg, self.where)

    __repr__ = __str__ = __call__ = _refuse


_NO_ISOMORPHISM = _multi([False, _NOVAL])


class _SubgroupData(_ValueNotModelled):
    """A sequence of subgroup records cannot be hashed."""

    _lazy_magma_type = _lazy_ext_type = "SeqEnum"
    __hash__ = _ValueNotModelled._refuse
    _message = "using subgroup records beyond their known fields is not supported yet"


class _SubgroupRecord(MRec):
    """A read-only view of the known fields. Never show a partial format."""

    def __init__(self, order, subgroup, where):
        self.vals = {"order": order, "subgroup": subgroup}
        self.where = where

    def _refuse(self):
        raise _Refusal(_SubgroupData._message, self.where)

    @property
    def fmt(self):
        self._refuse()

    def _field(self, name, pos):
        if not isinstance(name, str) or name not in self.vals:
            self._refuse()
        return name

    def _get(self, name, pos=None):
        value = super()._get(name, pos)
        if value is None:
            raise _Refusal("choosing a subgroup representative is not supported yet")
        return value

    def _set(self, name, v, pos=None):
        self._refuse()

    def _copy(self, depth=0):
        return self


def _iso_result(b):
    # (false: no second value, as Magma's: b, f := ... leaves f unassigned;
    # true: the isomorphism, refused)
    return _multi([True, _IsoNotModelled()]) if b else _NO_ISOMORPHISM


def _quadratic_disc(K):
    """The discriminant of a degree 2 field's defining polynomial, a rational."""
    c = [_Fraction(_m_num(x)) for x in list(K._uf)[:3]]
    return c[1] * c[1] - 4 * c[0] * c[2]


def _rational_square(q):
    q = _Fraction(q)
    if q < 0:
        return False
    a, b = q.numerator, q.denominator
    return _math.isqrt(a) ** 2 == a and _math.isqrt(b) ** 2 == b


def IsIsomorphic(A, B):
    """Whether A and B are isomorphic, for what Sagebrush can decide exactly,
    as Magma's (checked against Magma 2.18):
    - number fields: of two degrees, false; of degree 2 (QuadraticField,
      NumberField of a quadratic, CyclotomicField(3), (4), (6)), whether the
      discriminants' quotient is a rational square, Q(sqrt(d1)) = Q(sqrt(d2));
      of a higher degree, whether A's defining polynomial has a root in B
      (each root checked exactly);
    - Sym(n) and DihedralGroup(n): groups of two orders, false; of one type
      and degree, true; DihedralGroup(3) and Sym(3), true; DihedralGroup(n!/2)
      and Sym(n), n >= 4, false (its rotation has order n!/2, more than any
      element of Sym(n)).
    The second value, the isomorphism, is refused; with false there is none."""
    groups = (_MSymGroup, _MDihedralGroup)
    if isinstance(A, groups) and isinstance(B, groups):
        order = lambda G: _math.factorial(G.n) if isinstance(G, _MSymGroup) else 2 * G.n
        if order(A) != order(B):
            return _iso_result(False)
        if type(A) is type(B):
            return _iso_result(A.n == B.n)
        S = A if isinstance(A, _MSymGroup) else B
        return _iso_result(S.n == 3)
    for x in (A, B):
        if isinstance(x, _MNumberField) and not isinstance(x, _MCycField) and x.degree() == 1:
            # (Magma makes NumberField of a linear polynomial the rationals,
            # FldRat, which IsIsomorphic refuses as Bad argument types; this
            # field is kept as one of degree 1: refused, whatever the other
            # argument, the correctness review CORR-530-1)
            raise MagmaError("IsIsomorphic of a number field of degree 1 (Magma's rational field) is not supported yet", "'IsIsomorphic'")
    if isinstance(A, _MNumberField) and isinstance(B, _MNumberField):
        if A.degree() != B.degree():
            return _iso_result(False)
        if A.degree() == 1:
            return _iso_result(True)  # (CyclotomicField(1) and (2): both the rationals)
        if A.degree() == 2:
            return _iso_result(_rational_square(_quadratic_disc(A) * _quadratic_disc(B)))
        # (higher degree: whether A's defining polynomial has a root in B, each root checked exactly; on plain
        # copies of the two fields, so Magma's element types stay out of the polynomial ring)
        plain = lambda K: _snf.NumberField_absolute(list(K._uf), "a", irreducible=True)
        return _iso_result(plain(A).is_isomorphic(plain(B)))
    known = (int, _Fraction, _IntegerRing, _RationalField, _MFinField, _MNumberField) + groups
    if all(isinstance(x, known) and not isinstance(x, bool) for x in (A, B)):
        raise _bad_types("IsIsomorphic", (A, B))
    raise MagmaError("IsIsomorphic of a %s and a %s is not supported yet" % (_type_of(A), _type_of(B)), "'IsIsomorphic'")


@_signature("Identity", "GrpPerm", ret="GrpPermElt")
def _identity(G):
    """The identity element of the group G."""
    return G._identity()


# ------------------------------------------------------------------ argument guard

# Python and Sage read the string "7" as 7 and true as 1, where Magma's
# intrinsics have no signature for them: every intrinsic refuses a string
# or a boolean argument with Magma's error, except in the positions listed
# here (None: any position).  Checked against Magma.
_STR_ARGS = {"IsDefined": {1}, "Remove": {1}, "Error": None, "SetVerbose": None, "GetVerbose": None, "IsVerbose": None, "Sprint": None, "Sprintf": None, "Type": None, "Parent": None, "ISA": None, "Index": None, "Position": None,
             "Append": {1}, "Include": {1}, "Exclude": {1}, "Insert": {2},
             "Reverse": {0}, "Prune": {0}, "StringToInteger": {0}, "EllipticCurve": {0},
             "ModularSymbols": {0}, "Newforms": {0}, "PolynomialRing": {2},
             "AbelianGroup": {0}, "Alt": {0}, "AlternatingGroup": {0}, "CyclicGroup": {0}, "DihedralGroup": {0}, "Sym": {0}, "SymmetricGroup": {0}}  # (a category is a string underneath: CyclicGroup(GrpPerm, n))
# Intrinsics taking integers only, at these positions: a rational there,
# an integral one too (Rationals()!4, 8/2), is Magma's "Bad argument types"
# (checked against Magma, CORR-765-1).
_INT_ARGS = {"Factorial": {0}, "Binomial": {0, 1}, "IsEven": {0}, "IsOdd": {0}, "Factorization": {0}, "Factorisation": {0},
             "Divisors": {0}, "PrimeDivisors": {0}, "NumberOfDivisors": {0}, "NextPrime": {0},
             "PreviousPrime": {0}, "IsProbablePrime": {0}, "Isqrt": {0}, "Fibonacci": {0}, "PrimesUpTo": {0}}
_BOOL_ARGS = {"IsDefined": {1}, "Remove": {1}, "SetVerbose": {1}, "Error": None, "Sprint": None, "Sprintf": None, "Type": None, "Parent": None,
              "Append": {1}, "Include": {1}, "Exclude": {1}, "Insert": {2}, "Index": {1}, "Position": {1}}


# Magma's named parameters (intrinsic(x : Param := v)): the type each
# takes, and what else is checked; as Magma 2.18 reports them.
def _param_bool(v):
    return isinstance(v, bool)


def _param_int(v):
    return isinstance(v, int) and not isinstance(v, bool)


def _param_real(v):
    return _num(v) or isinstance(v, MReal)


_PARAMS = {
    "IsPrime": {"Proof": _param_bool}, "NextPrime": {"Proof": _param_bool}, "PreviousPrime": {"Proof": _param_bool},
    "IsProbablePrime": {"Bases": _param_int}, "NumberField": {"Check": _param_bool},
    "ClassGroup": {"Proof": lambda v: v is True or isinstance(v, str), "Bound": _param_int}, "LLL": {"Delta": _param_real},
    "Roots": {"Max": _param_int}, "Determinant": {"Divisor": _param_int, "Proof": _param_bool},
    "Rank": {"Proof": _param_bool}, "Points": {"Bound": _param_real}, "RationalPoints": {"Bound": _param_real},
    "Factorization": {"Al": lambda v: isinstance(v, str), "Proof": _param_bool},
}
_PARAMS["Factorisation"] = _PARAMS["Factorization"]


# the intrinsics of which an answer of Magma's shows that it refuses a parameter it doesn't know
_PARAMS_KNOWN = frozenset(("IsPrime",))


def _param_undefined(name, p, args):
    return MagmaError("Parameter '%s' is not defined for this function\nArgument types given: %s"
                      % (p, ", ".join(_ext_type(a) for a in args)), "'%s'" % name)


def _check_params(name, f, args, kw):
    if name == "NumberField" and len(args) == 1 and (isinstance(args[0], (_MOrder, _MNumberField)) or args[0] is _ZZ):
        # (NumberField of an order, a field or Z takes no parameters, whatever they are: an order's message lists its
        # type, a field's and Z's don't, as Magma's)
        types = "\nArgument types given: %s" % _ext_type(args[0]) if isinstance(args[0], _MOrder) else ""
        raise MagmaError("No parameters are possible" + types, "'NumberField'", True)
    piece = _piece(name)
    if piece:
        f = getattr(piece, name)
    known = f.__code__.co_varnames[f.__code__.co_argcount:f.__code__.co_argcount + f.__code__.co_kwonlyargcount]
    types = ", ".join(_ext_type(a) for a in args)
    for p, v in kw.items():
        if p not in known:
            # (no list of the parameters that Magma's intrinsics take is here, so this may be one that we don't have yet:
            # a program's catch mustn't take it for Magma's answer, and go on with a wrong one)
            if name not in _PARAMS_KNOWN:
                raise _Refusal("%s with the parameter %s is not supported yet" % (_spelled(name), _spelled(p)), "'%s'" % name)
            raise _param_undefined(name, p, args)
        check = (piece.PARAMS if piece else _PARAMS).get(name, {}).get(p)
        if check is None or not check(v):
            # (the arguments first, as Magma's: Rank(1 : Proof := 0) is Bad
            # argument types, not the parameter's error)
            fits = _ARGS_FIRST.get(name)
            if fits is not None and not fits(args):
                raise _bad_types(name, args)
            raise MagmaError("Bad type for parameter '%s'\nArgument types given: %s" % (p, types), "'%s'" % name)


# Intrinsics whose argument Magma checks before its parameters: the check,
# run first when parameters are given (each raises Magma's error, or returns)
_ARGS_BEFORE_PARAMS = {
    "ClassGroup": lambda args: _field(args[0], "ClassGroup") if len(args) == 1 else None,
}


# The arguments an intrinsic with parameters takes, checked before a
# parameter's type (Magma reports a wrong argument first)
_ARGS_FIRST = {
    "Rank": lambda a: len(a) == 1 and isinstance(a[0], (_smat.Matrix, _MFFMat)),
    "Determinant": lambda a: len(a) == 1 and isinstance(a[0], (_smat.Matrix, _MFFMat)),
    "Roots": lambda a: 1 <= len(a) <= 2 and isinstance(a[0], (_sp.Polynomial, _MFFPoly)),
    "Factorization": lambda a: len(a) == 1 and (_int(a[0]) or isinstance(a[0], (_sp.Polynomial, _MFFPoly))),
    "Factorisation": lambda a: len(a) == 1 and (_int(a[0]) or isinstance(a[0], (_sp.Polynomial, _MFFPoly))),
    "NumberField": lambda a: len(a) == 1 and isinstance(a[0], (_sp.Polynomial, _MFFPoly, MSeq)),
}


# the intrinsics that take the symmetric group on a quotient's points, whose degree, and so whose order and all that
# follows from it, is Magma's choice: they tell only what kind of thing it is.  Every other one refuses it.
_MARKED_TAKEN = frozenset("Type Category ExtendedType ExtendedCategory ISA Parent".split())


# What each intrinsic takes, as Magma 2.18-5 answers (lib/_magma_types.py): the letter of each type, the line of each
# intrinsic as it is written there (read into sets, all of them take megabytes), and the answers found so far for a
# name and its types
_TYPE_LETTERS = {}
_TAKES = {}
_TAKEN = {}


def _load_takes():
    import _magma_types
    _TYPE_LETTERS.update((t, chr(k + (65 if k < 26 else 71))) for k, t in enumerate(_magma_types.TYPES.split()))
    for line in _magma_types.TAKES.strip().splitlines():
        names, _, types = line.partition("|")
        for name in names.split():
            _TAKES[name] = types


# (the classes that are one Magma type each, whatever the value)
_ONE_TYPE = frozenset((int, bool, str, MReal, type(_qelt(1)), MSeq, MTuple, MList))


# (intrinsics of two ring elements that Magma puts into one ring first, and names there)
_IN_ONE_RING = frozenset("GCD Gcd GreatestCommonDivisor LCM Lcm LeastCommonMultiple XGCD Xgcd ExtendedGreatestCommonDivisor "
                         "Modinv InverseMod Max Maximum Min Minimum Quotrem Resultant".split())
_NUMBER_KINDS = {t: k for k, ts in enumerate(("RngIntElt", "FldRatElt", "FldReElt FldComElt FldFinElt RngIntResElt RngUPolElt "
                                              "FldFunRatUElt FldQuadElt FldNumElt", "AlgMatElt")) for t in ts.split()}


def _common_kind(name, args):
    """The arguments as Magma's error names their types: Gcd(1/2, 6) is of FldRatElt, FldRatElt."""
    if len(args) == 2 and name in _IN_ONE_RING:
        i, j = (_NUMBER_KINDS.get(_dispatch_type(a)) for a in args)
        if i is not None and j is not None and i != j:
            return (args[0 if i > j else 1],) * 2
    return args


# (the intrinsics with a form that changes its first argument, Append(~S, x), beside those of _CHECKED_REFS, which check
# their references themselves; given a reference any other one, or one of these at another place, is Magma's "Bad argument
# types", its variable left as it is)
_IN_PLACE = frozenset("Append AssignNames ChangeUniverse Insert InsertBlock Remove Reverse Rotate Undefine".split())
# (what Reverse(~S) takes, by reference; Sort and those of _CHECKED_REFS check theirs, the others' aren't checked)
_BY_REF_TYPES = {"Reverse": ("SeqEnum",)}


def _takes(name, args):
    """Whether Magma's intrinsic `name` takes arguments of these types.  True as well where that isn't known: more than
    two arguments, a type the table doesn't have, a name it doesn't have."""
    if not 1 <= len(args) <= 2:
        return True
    key = (name, *["RngIntElt" if type(a) is int else _dispatch_type(a) for a in args])
    known = _TAKEN.get(key)
    if known is None:
        if not _TAKES:
            _load_takes()
        letters = [_TYPE_LETTERS.get(t) for t in key[1:]]
        line = _TAKES.get(name)
        if line is None or None in letters:
            known = True
        else:
            one, _, two = line.partition("|")
            if len(letters) == 1:
                known = one == "*" or letters[0] in one
            else:
                known = not two or any((a == "*" or letters[0] in a) and (b == "*" or letters[1] in b)
                                       for a, _, b in (p.partition(":") for p in two.split()))
        _TAKEN[key] = known
    return known


# the intrinsics that take a function or a procedure, the program's or an intrinsic (Magma 2.18-5, each one asked): the
# place of that argument, and for those with a collection first its types; to print it, name its type, put it in a
# collection, or to order by it
_PROGRAM_AT = {"Error": (0, None), "Parent": (0, None), "Sprint": (0, None), "Type": (0, None),
               "Append": (1, ("SeqEnum", "RngIntEltFact", "List", "Tup")),
               "Exclude": (1, ("SeqEnum", "RngIntEltFact", "SetEnum", "SetIndx", "SetMulti")),
               "Include": (1, ("SeqEnum", "RngIntEltFact", "SetEnum", "SetIndx", "SetMulti")),
               "Index": (1, ("SeqEnum", "RngIntEltFact", "SetIndx", "List")), "Position": (1, ("SeqEnum", "RngIntEltFact", "SetIndx", "List")),
               "Sort": (1, ("SeqEnum", "RngIntEltFact", "SetIndx")), "Insert": (2, ("SeqEnum", "RngIntEltFact", "List"))}
_PROGRAMS = (type(lambda: 0), type(len))
_PROGRAMS_HELD = _PROGRAMS + (_Cell, _CellCall)


def _program(x):
    """x, or the program that the forward cell x holds."""
    c = x.cell if type(x) is _CellCall else x
    return c.value if type(c) is _Cell and c.value is not None else x


def _program_arg(name, args, i):
    """Refuses the call name(args) whose argument i is a program, unless Magma's intrinsic takes one there: never by
    reference, and to order by only the program's own."""
    rc = _REFCALL[0]
    at, first = _PROGRAM_AT.get(name, (None, None))
    if name == "Sprintf":
        at = i
    if (at != i or first is not None and _dispatch_type(args[0]) not in first or name in ("Type", "Parent") and len(args) != 1
            or name == "Sort" and _program_type(args[i]) != "UserProgram"
            or name != "Sort" and rc is not None and i in rc[1] and rc[0] is globals().get(name)):
        raise _bad_types(name, args, _call_pos(name))


_ASSOC_TAKEN = frozenset("Keys IsDefined Remove Universe Type Parent Sprint Sprintf ExtendedType".split())
_BY_ORDER = frozenset("Max Maximum Min Minimum Sort".split())
_OF_COLLECTIONS = frozenset("Max Maximum Min Minimum Reverse Sort Set Seqset SequenceToSet Setseq SetToSequence IsEmpty Index Position Include Exclude Append Insert Remove".split())


def _guarded(name, f):
    strs, bools = _STR_ARGS.get(name, ()), _BOOL_ARGS.get(name, ())
    ints = _INT_ARGS.get(name, ())
    taken = set()  # (the classes of arguments found right before, of those in _ONE_TYPE)

    def intrinsic(*args, **kw):
        if args and isinstance(args[0], _AssocBase) and name not in _ASSOC_TAKEN:
            raise _bad_types(name, args)
        by_ref = _REFCALL[0] is not None and _REFCALL[0][0] is intrinsic
        own = getattr(type(args[0]), "_own_intrinsics", None) if args else None
        if own is not None and name in own and not kw and not by_ref and not any(type(a) in _PROGRAMS_HELD for a in args):
            for a in args:
                if getattr(a, "_marked", False) is True:
                    _groups().show_points(a)
            return own[name](*args)  # (a curve over a finite field, its points: lib/_magma_curves.py)
        for i, a in enumerate(args):
            if type(a) in _PROGRAMS_HELD:
                a = _program(a)
                if a is not args[i]:
                    args = args[:i] + (a,) + args[i + 1:]
                _program_arg(name, args, i)
            if getattr(a, "_marked", False) is True and name not in _MARKED_TAKEN:
                _groups().show_points(a)
            if (isinstance(a, _MMPoly) and name in ("Append", "Insert", "Include")
                    and isinstance(args[0], MSeq) and a is args[-1]):
                continue  # the sequence's universe checks the new element
            if isinstance(a, (_MCoeffPoly, _MCoeffPolyRing, _MMRing, _MMPoly, _MMIdeal)) and name not in a._intrinsics:
                raise MagmaError("%s of this polynomial or its ring is not supported yet" % name, "'%s'" % name)
        if by_ref:
            if name not in _CHECKED_REFS and (name not in _IN_PLACE or _REFCALL[0][1] != (0,)):
                raise _bad_types(name, args, _call_pos(name))
            if name in _BY_REF_TYPES and args and _dispatch_type(args[0]) not in _BY_REF_TYPES[name]:
                raise _bad_types(name, args, _call_pos(name))
        elif tuple(map(type, args)) not in taken:
            if not _takes(name, args):
                raise _bad_types(name, _common_kind(name, args), _call_pos(name))
            if all(type(a) in _ONE_TYPE for a in args):
                taken.add(tuple(map(type, args)))
        if name in _OF_COLLECTIONS and args and _is_point(args[0]):
            raise _bad_types(name, args, _call_pos(name))  # (a point's coordinates are no collection)
        if name in _BY_ORDER and len(args) == 1 and isinstance(args[0], (MSeq, MSet)) and len(args[0]) and _points_space(args[0]) is not None:
            words = "Universe has no comparison algorithm" if name != "Sort" else "No comparison algorithm for sequence " + (
                "elements" if by_ref or isinstance(args[0], MSet) else "elts")
            raise MagmaError(words, "'%s'" % name, True, _call_pos(name))
        pre = _ARGS_BEFORE_PARAMS.get(name)
        if pre is not None and kw:
            pre(args)  # (its argument's error first, as Magma's: ClassGroup(5 : Proof := 3))
        if name not in _FF_PLAIN:
            try:
                held = _ff_scan(args)
            except _FFUnseen as e:
                if e.args and e.args[0] == "run":
                    raise MagmaError("%s: Sagebrush's checks of arguments for polynomials and matrices over finite fields reached their "
                                     "limit for this run; this call is not supported" % name, "'%s'" % name)
                raise MagmaError("%s of a value too large or too deep for Sagebrush to check (for polynomials and matrices over finite "
                                 "fields) is not supported yet" % name, "'%s'" % name)
        else:
            held = [a if isinstance(a, _FFALL) else None for a in args]
        if any(h is not None for h in held):
            _FF_CUR[0] = held
            try:
                _ff_admit_args(name, args, kw)
            finally:
                _FF_CUR[0] = None
        for i, a in enumerate(args):
            if i in ints and isinstance(a, _Fraction):
                raise _bad_types(name, args, _located(name))
            if isinstance(a, bool):
                if bools is not None and i not in bools and not _piece_plain(name, bool, i):
                    raise _bad_types(name, args, _located(name))
            elif isinstance(a, str) and strs is not None and i not in strs and not _piece_plain(name, str, i):
                raise _bad_types(name, args, _located(name))
        if kw:
            _check_params(name, f, args, kw)
        try:
            return f(*args, **kw)
        except (AttributeError, TypeError):
            if any(_is_point(a) or getattr(a, "_points", False) is True for a in args):
                raise _bad_types(name, args, _call_pos(name)) from None  # (no intrinsic for points)
            raise

    if name in _CALL_POS_NAMES:
        located = intrinsic

        def intrinsic(*args, **kw):
            # (its own errors, wherever raised, at the "(" of its call, as
            # Magma's: an error of another intrinsic it calls keeps its place)
            try:
                return located(*args, **kw)
            except MagmaError as e:
                if e.pos is None and e.where == "'%s'" % name:
                    e.pos = _located(name)
                raise

    intrinsic.__name__ = f.__name__
    intrinsic.__doc__ = f.__doc__
    intrinsic.__wrapped__ = f  # for help: the signature and source are f's
    return intrinsic


_PIECE_OF = {n: m for m, names in _PIECES.items() for n in names.split()}


def _piece(name):
    """The module of the intrinsic `name` of _PIECES, loaded; None for another."""
    return __import__(_PIECE_OF[name]) if name in _PIECE_OF else None


def _piece_plain(name, kind, i):
    """Whether the intrinsic `name` of _PIECES takes a string or a boolean (kind) at place i, by its module's TAKES."""
    piece = _piece(name)
    return piece is not None and i in piece.TAKES.get(name, {}).get(kind, ())


def _piece_intrinsic(name):
    def intrinsic(*args, **kw):
        return getattr(_piece(name), name)(*args, **kw)

    intrinsic.__name__ = name
    return intrinsic


for _n in _PIECE_OF:
    assert _n not in globals(), _n
    globals()[_n] = _piece_intrinsic(_n)


# an intrinsic of registered signatures is its dispatcher (_signature)
for _n in _SIGNATURES:
    assert _n not in globals(), _n
    globals()[_n] = _dispatcher(_n)


for _n, _f in list(globals().items()):
    if (_n[:1].isupper() or _n in ("aInvariants", "jInvariant", "qExpansion")) and not _n.endswith("_") and type(_f) is type(_guarded) \
            and getattr(_f, "__module__", None) == __name__:
        globals()[_n] = _guarded(_n, _f)


__all__ = [n for n, v in list(globals().items())
           if not n.startswith("_") and (callable(v) or isinstance(v, type)) and getattr(v, "__module__", None) == __name__]
__all__ += _CATEGORIES


# (the comprehension bound, taken once, now that this module and all it
# imports are loaded: see _collect_max)
_COLLECT_MAX, _COLLECT_USED = _collect_max()
_OWN_CONTAINERS_MAX = _COLLECT_MAX
