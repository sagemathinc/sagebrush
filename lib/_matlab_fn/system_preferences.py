"""addpref, getpref, ispref, rmpref and setpref (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

Written from the functions' public pages.  The preferences are this session's: nothing is written to a disk.  What the
pages leave open is refused, or said in catalog/matlab/preferences.json."""

import re as _re

import _matlab as _m
from _matlab import Cell, Char, HandleArr, HandleObj, Str, StrArr, Struct, _dims, _err, _struct1
from _matlab_fn import bi, bs

_GROUPS = {}  # group -> {setting: value}, both in the order they were made


def _word(fname, what, v):
    """a name given as a character vector or a string scalar"""
    if type(v) is Str and v.s is not None:
        return v.s
    if type(v) is Char:
        d = _dims(v)
        if len(d) == 2 and (d[0] == 1 or d == (0, 0)):
            return v.text()
    raise _err("%s: the %s must be a character vector or a string scalar." % (fname, what))


def _words(fname, v):
    """the settings' names, and the size of the array that holds them (None: one name, not in an array)"""
    if type(v) is Cell:
        names = [_word(fname, "name of each setting", x) for x in v.a]
    elif type(v) is StrArr:
        names = [_word(fname, "name of each setting", Str(s)) for s in v.a]
    else:
        return [_word(fname, "name of the setting", v)], None
    if not names:
        raise _err("%s: the array of names is empty." % fname)
    return names, v.shape


def _row(fname, shape):
    # (the pages show rows of names only, and don't give the result's size for others)
    if shape is not None and (len(shape) != 2 or shape[0] != 1):
        raise _err("%s: several names must be in a row here: the size of the result for a column or a matrix of names "
                   "is not documented." % fname)


def _distinct(fname, names):
    if len(set(names)) < len(names):
        raise _err("%s: the same setting is named more than once." % fname)


def _valid(fname, *names):
    """new names: valid variable names (a letter, then letters, digits and underscores; no keyword)"""
    for n in names:
        if not _re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{0,2047}", n) or n in _m._MKW:
            raise _err('%s: "%s" is not a valid variable name, as the name of a group or a setting must be.' % (fname, n))


def _check(fname, v, inside=False):
    """refuses the values whose stored form is not documented"""
    t = type(v)
    if t is StrArr or inside and t is Str or t is Str and v.s is None:
        raise _err("%s: a string array, a missing string, or a string inside a cell array or a structure is not "
                   "supported as a value in Sagebrush; use character vectors." % fname)
    if t is HandleArr or isinstance(v, HandleObj) and not getattr(v, "_value_class", False):
        raise _err("%s: a handle object is not supported as a value in Sagebrush." % fname)
    if t is Cell:
        for x in v.a:
            _check(fname, x, True)
    elif t is Struct:
        for d in v.a:
            for x in d.values():
                _check(fname, x, True)


def _stored(fname, v):
    """a value as it is kept: a string scalar as a character vector, as getpref's page shows it"""
    _check(fname, v)
    return Char(v.s) if type(v) is Str else _m.cp(v)


def _values(fname, names, shape, value):
    """the value of each setting: value itself for one name, a cell array's elements for an array of names"""
    if shape is None:
        return [_stored(fname, value)]
    if type(value) is not Cell:
        raise _err("%s: for an array of settings, the values must be in a cell array." % fname)
    if len(value.a) != len(names):
        raise _err("%s: %d setting(s) named, but %d value(s) in the cell array." % (fname, len(names), len(value.a)))
    return [_stored(fname, x) for x in value.a]


def _no_output(nargout):
    # (before anything is changed)
    if nargout > 0:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")


def _missing(fname, group, name):
    return _err('%s: the group "%s" has no setting "%s".' % (fname, group, name))


def _assignment(fname, group, pref, value):
    group = _word(fname, "name of the group", group)
    names, shape = _words(fname, pref)
    _valid(fname, group, *names)
    _distinct(fname, names)
    return group, names, _values(fname, names, shape, value)


@bi("addpref", sparse=True)
def addpref_(nargout, group, pref, value):
    """makes new settings in a group; an error, and no change, if one of them exists"""
    _no_output(nargout)
    group, names, values = _assignment("addpref", group, pref, value)
    for n in names:
        if n in _GROUPS.get(group, ()):
            raise _err('addpref: the group "%s" already has a setting "%s"; setpref changes it.' % (group, n))
    _GROUPS.setdefault(group, {}).update(zip(names, values))
    return _m.NOVAL


@bi("setpref", sparse=True)
def setpref_(nargout, group, pref, value):
    """sets the values of settings, and makes the group and the settings that don't exist"""
    _no_output(nargout)
    group, names, values = _assignment("setpref", group, pref, value)
    _GROUPS.setdefault(group, {}).update(zip(names, values))
    return _m.NOVAL


@bs("getpref", sparse=True)
def getpref_(group=None, pref=None, default=None):
    """the values of settings, made with the default given if they don't exist; without arguments, all as a structure"""
    if group is None:
        return _struct1({g: _struct1({n: _m.cp(v) for n, v in d.items()}) for g, d in _GROUPS.items()})
    if pref is None:
        raise _err("getpref: name a setting too; getpref of a group alone is not documented. getpref without arguments "
                   "gives every group.")
    group = _word("getpref", "name of the group", group)
    names, shape = _words("getpref", pref)
    _row("getpref", shape)
    if len(names) == 1 and shape is not None:
        raise _err("getpref: give one name as text, not in a cell array: whether its value then comes in a cell array "
                   "is not documented.")
    have = _GROUPS.get(group, {})
    new = [n for n in names if n not in have]
    if default is not None:
        _distinct("getpref", names)
        values = dict(zip(names, _values("getpref", names, shape, default)))
        if new:
            _valid("getpref", group, *new)
            have = _GROUPS.setdefault(group, {})
            have.update((n, values[n]) for n in new)
    elif new:
        raise _missing("getpref", group, new[0])
    out = [_m.cp(have[n]) for n in names]
    return out[0] if shape is None else Cell(out, shape)


@bs("ispref")
def ispref_(group, pref=None):
    """whether a group exists, or each of the settings named exists in it"""
    group = _word("ispref", "name of the group", group)
    if pref is None:
        return group in _GROUPS
    names, shape = _words("ispref", pref)
    _row("ispref", shape)
    out = [n in _GROUPS.get(group, ()) for n in names]
    return out[0] if len(out) == 1 else _m._box(_m.np.array(out, dtype=bool).reshape(_m._stored(shape)))


@bi("rmpref")
def rmpref_(nargout, group, pref=None):
    """removes settings, or a group with all of its settings; an error, and no change, if one doesn't exist"""
    _no_output(nargout)
    group = _word("rmpref", "name of the group", group)
    if pref is None:
        if group not in _GROUPS:
            raise _err('rmpref: there is no group "%s".' % group)
        del _GROUPS[group]
        return _m.NOVAL
    names, _ = _words("rmpref", pref)
    _distinct("rmpref", names)
    for n in names:
        if n not in _GROUPS.get(group, ()):
            raise _missing("rmpref", group, n)
    for n in names:
        del _GROUPS[group][n]
    return _m.NOVAL
