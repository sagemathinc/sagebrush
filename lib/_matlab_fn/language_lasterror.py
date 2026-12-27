"""lasterr, lasterror, MException.last, addCause, and getReport's text (lib/_matlab_fn/__init__.py).

_matlab._lasterr holds two MExceptions (None: none yet).  The first is lasterr's and lasterror's: a catch without a name
sets it and `catch ME` leaves it, as MathWorks' Code Analyzer page says, and an error that ends a cell or a prompt's
input sets it too.  The second is MException.last's, which only an uncaught error sets.

Sagebrush's exceptions have no stack, so the messages here have no "Error using f (line n)" before them."""

import _matlab as _m
from _matlab import Cell, Char, MException, NOVAL, Struct, _err, _istext, _text
from _matlab_fn import bi, bs


def _last(k):
    return _m._lasterr[k] or MException("", "")


def _msg_text(v, what):
    if not _istext(v):
        raise _err(what + " must be text.")
    return _text(v)


@bi("lasterr")
def lasterr_(nargout, *args):
    """[msg, id] = lasterr, the last error's message and identifier; lasterr(msg) and lasterr(msg, id) set them, and
    return what they were"""
    e = _last(0)
    if len(args) > 2:
        raise _err("Too many input arguments.", "MATLAB:maxrhs")
    if args:
        msg = _msg_text(args[0], "lasterr: the message")
        _m._lasterr[0] = MException(_msg_text(args[1], "lasterr: the identifier") if len(args) > 1 else "", msg)
        if nargout < 1:
            return NOVAL
    out = [Char(e.message), Char(e.identifier)]
    return out if nargout > 1 else out[0]


def _struct_of(e):
    return Struct([{"message": Char(e.message), "identifier": Char(e.identifier), "stack": _m.cp(e.stack)}], (1, 1),
                  ["message", "identifier", "stack"])


@bs("lasterror")
def lasterror_(*args):
    """s = lasterror, the last error as a structure (message, identifier, stack); lasterror(s) sets it and returns the one
    before; lasterror('reset') empties it, and returns that"""
    e = _last(0)
    if len(args) > 1:
        raise _err("Too many input arguments.", "MATLAB:maxrhs")
    if not args:
        return _struct_of(e)
    s = args[0]
    if _istext(s):
        if _text(s) != "reset":
            raise _err("lasterror: the argument must be an error structure or 'reset'.")
        _m._lasterr[0] = None
        return _struct_of(_last(0))
    if type(s) is not Struct or len(s.a) != 1 or not any(f in s.fields for f in ("message", "identifier", "stack")):
        raise _err("lasterror: the argument must be 'reset' or one structure with at least one of the fields message, "
                   "identifier and stack.")
    d = s.a[0]
    new = MException(*(_msg_text(d[f], "lasterror: the field " + f) if f in d else "" for f in ("identifier", "message")))
    if "stack" in d:
        k = d["stack"]
        if type(k) is not Struct or not all(f in k.fields for f in ("file", "name", "line")):
            raise _err("lasterror: the field stack must be a structure array with the fields file, name and line.")
        new.stack = _m.cp(k)
    _m._lasterr[0] = new
    return _struct_of(e)


@bi("MException.last")
def mexception_last(nargout, *args):
    """MException.last, the last exception that no catch caught; MException.last('reset') forgets it"""
    if not args:
        return _last(1)
    if len(args) > 1 or not _istext(args[0]) or _text(args[0]) != "reset":
        raise _err("MException.last: the only argument is 'reset'.")
    if nargout > 0:
        raise _err("MException.last('reset') returns no value.")
    _m._lasterr[1] = None
    return NOVAL


@bs("addCause")
def addcause_(base, cause):
    """base with the exception cause added at the end of its cause property"""
    if type(base) is not MException or type(cause) is not MException:
        raise _err("addCause: both arguments must be MException objects.")
    e = MException(base.identifier, base.message)
    e.stack, e.thrown, e.site = base.stack, base.thrown, base.site
    e.cause = Cell(list(base.cause.a) + [cause], (len(base.cause.a) + 1, 1))
    return e


def report_text(e):
    """the message, then under "Caused by:" each cause's, indented by four more (a cause's own causes in the same way)"""
    out = [e.message]
    if e.cause.a:
        out.append("Caused by:")
        for c in e.cause.a:
            out += ["    " + line for line in report_text(c).split("\n")]
    return "\n".join(out)


def getreport(e, *args):
    """getReport(e, type, 'hyperlinks', value).  A link would lead to a line of the stack: there is none, so each value
    gives the same text"""
    if type(e) is not MException:
        raise _err("getReport: the first argument must be an MException object.")
    a = [_msg_text(v, "getReport: each option").lower() for v in args]
    kind = a[0] if a else "extended"
    if kind not in ("extended", "basic"):
        raise _err("getReport: the type must be 'extended' or 'basic'.")
    if len(a) > 1 and (len(a) != 3 or a[1] != "hyperlinks" or a[2] not in ("on", "off", "default")):
        raise _err("getReport: after the type comes only 'hyperlinks' with 'on', 'off' or 'default'.")
    return Char(e.message if kind == "basic" else report_text(e))
