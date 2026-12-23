"""str2num for lib/_matlab.py, loaded at its first use.
"""

import re as _re

import numpy as np

import _matlab as _m
from _matlab import _bi, _box, _err, _text, _unmat, Char, Str


def _str2num_eval(text, nargout):
    """str2num of text that isn't only numbers: MATLAB evaluates [text] in str2num's own workspace,
    so functions and constants are seen but not the caller's variables, and an error gives [] and false
    (real MATLAB R2026b, /scratch/matlab-tmp/o19). Here the text is translated as the body of a function
    of its own and run in an empty namespace. A name Sagebrush refuses or lacks (catalog/matlab
    absent.json, which the undefined-name message then names) is refused loudly, never given as []:
    MATLAB would evaluate it. A MATLAB function Sagebrush neither has nor lists gives [], quietly."""
    import builtins
    host = getattr(builtins, "__pyjs_host__", None)
    if host is None:
        raise _err("str2num of '%s' is not supported in Sagebrush here: its text needs the MATLAB translator." % text[:40])
    py = host("matlab_path_file", "function sbq__ = sbq__str2num()\nsbq__ = [" + text + "];\nend\n", "<str2num>")
    if py is not None:
        # (after its first line, "#function": the file's Python, lib/_matlab_files.py)
        py = py.partition("\n")[2]
    fail = np.zeros((0, 0))
    fail = fail if nargout <= 1 else [fail, False]
    if py is None:
        raise _err("str2num of '%s' is not supported in Sagebrush here: its text needs the MATLAB translator." % text[:40])
    if "\ndef sbq__str2num(" not in py:
        # (a syntax error: the translation only raises it)
        if '"MATLAB:syntax"' in py:
            return fail
        raise _err("str2num of '%s' is not supported in Sagebrush." % text[:40])
    # (one expression only: text that closes the brackets to run statements of its own is refused, as is
    # text that defines functions; each statement is one `_L = ` line of the body)
    body = [ln for ln in py.splitlines() if ln.startswith("        _L = ")]
    if len(body) != 1 or py.count("\ndef ") != 1:
        raise _err("str2num of '%s' is not supported in Sagebrush: only one expression is evaluated." % text[:40])
    ns = {"__name__": "_matlab_str2num"}
    try:
        exec(py, ns)
        out = _m.paren(ns["sbq__str2num"], [], 1)
    except _m.MatlabError as e:
        # (what Sagebrush refuses, or a MATLAB function it lacks, says so: MATLAB would give a value;
        # anything that isn't a MATLAB error, an internal one or out of memory, is raised as well)
        if "Sagebrush" in e.message:
            raise
        return fail
    return out if nargout <= 1 else [out, True]


@_bi("str2num")
def str2num_(nargout, s):
    """str2num: numbers and matrices of numbers read directly; other text evaluated as MATLAB does"""
    # MATLAB rejects separately bracketed rows, but accepts brackets spanning rows.
    if type(s) is Str and s.s is None:
        raise _err("str2num of a missing string is not supported in Sagebrush.")
    lines = s.rows() if type(s) is Char else [_text(s)]
    if len(lines) > 1 and all(r.strip().startswith("[") and r.strip().endswith("]") for r in lines):
        out = np.zeros((0, 0))
        return out if nargout <= 1 else [out, False]
    t = "\n".join(lines).strip()
    full = t
    if t.startswith("[") and t.endswith("]"):
        t = t[1:-1]
    rows = [r for r in _re.split(r"[;\n]", t) if r.strip()]
    vals = []
    logical = True
    for r in rows:
        parts = [p for p in _re.split(r"[,\s]+", r.strip()) if p]
        row = []
        for p in parts:
            v = _m._parse_number(p)
            if v is None:
                if p.lower() in ("true", "false"):
                    v = 1.0 if p.lower() == "true" else 0.0
                else:
                    # (str2num evaluates its text: an expression, 2+3, is 5 in MATLAB)
                    return _str2num_eval(full, nargout)
            else:
                logical = False
            row.append(v)
        vals.append(row)
    if not vals:
        out = np.zeros((0, 0))
    else:
        w = len(vals[0])
        if any(len(r) != w for r in vals):
            out = np.zeros((0, 0))
            return out if nargout <= 1 else [out, False]
        out = _unmat(np.array(vals))
        if logical:
            # (true and false only: a logical array, as MATLAB's evaluation gives)
            out = _box(_m._arr(out).astype(bool)) if type(out) is not float else bool(out)
    return out if nargout <= 1 else [out, True]


# (loaded lazily: wrapped for sparse arguments as the start's built-ins are, if sparse matrices are already active)
_m._lazy_loaded(__name__)
