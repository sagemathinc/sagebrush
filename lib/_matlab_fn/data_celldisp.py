"""celldisp (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

Written from the text and printed output of the documentation's pages for celldisp and mat2cell (a cell array with one
column) alone.  What they neither say nor show is an error here, before anything is printed."""

import _matlab as _m
from _matlab import Cell, Char, Sparse, Str, StrArr, _dims, _err, _isnumlike, _numel
from _matlab_fn import bi


def _refuse(what, instead=""):
    return _err("celldisp of %s is not supported in Sagebrush%s." % (what, instead and ": " + instead))


def _name(v):
    if type(v) is StrArr and len(v.a) == 1:
        v = Str(v.a[0])
    if type(v) is Str:
        s = v.s
    elif type(v) is Char and len(_dims(v)) == 2 and (_dims(v)[0] == 1 or _numel(v) == 0):
        s = v.text() if _numel(v) else ""
    else:
        raise _err("celldisp: the display name must be a character vector or a string scalar.")
    if s is None:
        raise _err("celldisp: the display name must not be a missing string.")
    if s == "":
        raise _err("celldisp with an empty display name is not supported in Sagebrush.")
    return s


def _shown(v, name):
    """an element that isn't a cell, as disp shows it; after numbers comes an empty line, after text none"""
    text = type(v) is Char
    if not text and type(v) is not Sparse and not _isnumlike(v):
        raise _refuse("an element of class %s (%s)" % (_m.class_(v), name), "show it with disp or display")
    if _numel(v) == 0:
        raise _refuse("an empty element (%s)" % name)
    if len(_dims(v)) > 2:
        raise _refuse("an element with more than two dimensions (%s)" % name, "show it with disp or display")
    s = _m._disp_text(v)
    return s if text or s.endswith("\n\n") else s + "\n"


def _walk(c, name, out):
    d = c.shape
    if not c.a:
        raise _refuse("an empty cell array (%s)" % name)
    if len(d) > 2:
        raise _refuse("a cell array with more than two dimensions (%s)" % name, "show it a page at a time")
    for k, v in enumerate(c.a):
        # (a row's or a column's elements by one index, a matrix's by two, down each column in turn)
        at = "%s{%d}" % (name, k + 1) if 1 in d else "%s{%d,%d}" % (name, k % d[0] + 1, k // d[0] + 1)
        if type(v) is Cell:
            _walk(v, at, out)
        else:
            # (the lines around the name hold one space, as the page's output has them)
            out.append(" \n%s =\n \n%s \n" % (at, _shown(v, at)))


@bi("celldisp")
def celldisp_(nargout, c, name=None):
    """prints each element of a cell array, and of the cell arrays in it, under its index; a call celldisp(C) of a
    variable has its name from _matlab.display_as"""
    if nargout:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    if type(c) is not Cell:
        raise _err("celldisp: the first argument must be a cell array, not %s." % _m.class_(c))
    name = "ans" if name is None else _name(name)
    if _m._format["spacing"] != "loose":
        raise _err("celldisp under format compact is not supported in Sagebrush: use format loose.")
    out = []
    _walk(c, name, out)
    _m._write(_m._strip_links("".join(out)))
    return _m.NOVAL
