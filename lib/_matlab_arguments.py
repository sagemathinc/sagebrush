"""MATLAB function declarations and checks on the number of arguments in a call."""

import math as _math
import re as _re

import numpy as np

import _matlab as _m
from _matlab import (Anon, Char, Function, Handle, NOVAL, Struct, _bs, _call_counts, _err, _fn_arg,
    _handle_target, _numel, _real_scalar, _scalar, _struct1, _text)


def _current(output, name):
    if _call_counts[0] is None:
        raise _err("%s must be called from within a function." % name)
    return float(_call_counts[0][output])


def _arg_count(fun, output):
    name = "nargout" if output else "nargin"
    if fun is None:
        # (in a function the compiler reads the count itself: src/matlab.ts)
        return _current(output, name)
    f = _fn_arg(fun)
    if type(f) is Handle:
        f = f.target or _handle_target(f.name, f.file)
    if type(f) is Anon:
        if output:
            raise _err("nargout of an anonymous function is not supported in Sagebrush yet.")
        varargin = _re.match(r"@\((?:[^)]*,)?varargin\)", f.text.replace(" ", ""))
        # (varargin: minus the number of parameters, as for a function; f.n is the most it takes, any number)
        return float(-(varargin.group().count(",") + 1) if varargin else f.n)
    if type(f) is not Function:
        raise _err("%s for this function is not supported in Sagebrush yet." % name)
    if f.npos is not None and (f.varargout if output else f.varargin):
        # (the pages: never negative with an arguments block, but not whether varargin is then counted)
        raise _err("%s of a function with both an arguments block and %s is not supported in Sagebrush yet."
                   % (name, "varargout" if output else "varargin"))
    if output:
        return float(-f.nout if f.varargout else f.nout)
    return float(f.npos if f.npos is not None else -f.nin if f.varargin else f.nin)


@_bs("nargin")
def nargin_(fun=None):
    return _arg_count(fun, False)


@_bs("nargout")
def nargout_(fun=None):
    return _arg_count(fun, True)


def _check_count(lo, hi, output, num=None, form=None):
    name = "nargoutchk" if output else "narginchk"
    kind = "output" if output else "input"
    if form is not None and _text(form).lower() != "struct":
        raise _err("nargoutchk: expected 'struct'.")
    count = _current(output, name) if num is None else _real_scalar(num)
    low = _real_scalar(lo)
    high = _math.inf if _numel(hi) == 1 and _scalar(hi) == _math.inf else _real_scalar(hi)
    if low <= count <= high:
        if num is None:
            return NOVAL
        return Struct([], (0, 0), ["message", "identifier"]) if form is not None else np.zeros((0, 0))
    msg = ("Not enough" if count < low else "Too many") + " %s arguments." % kind
    reason = "notEnough" if count < low else "tooMany"
    ident = "MATLAB:%s:%s%s" % (name, reason, "Outputs" if output else "Inputs")
    if num is None:
        raise _err(msg, ident)
    if form is not None:
        return _struct1({"message": Char(msg), "identifier": Char(ident)})
    return Char(msg)


@_bs("narginchk")
def narginchk_(lo, hi):
    return _check_count(lo, hi, False)


@_bs("nargoutchk")
def nargoutchk_(lo, hi, num=None, form=None):
    return _check_count(lo, hi, True, num, form)


_m._lazy_loaded("_matlab_arguments")
