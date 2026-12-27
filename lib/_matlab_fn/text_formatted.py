"""formattedDisplayText (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call)."""

import io
import sys

import _matlab as _m
from _matlab import _err, _istext, _text, Str
from _matlab_fn import bs

_OPTIONS = {k.lower(): k for k in ("NumericFormat", "LineSpacing", "SuppressMarkup", "UseTrueFalseForLogical")}


class _Words(_m.ValueObj):
    """a structure's logical field, as the words it is displayed with"""
    __slots__ = ("shape", "text")
    mclass = "logical"

    def __init__(self, shape, text):
        self.shape, self.text = shape, text

    def brief(self, in_cell):
        return self.text


def _is_logical(v):
    return _m.class_(v) == "logical" and _m._numel(v) > 0


def _undocumented(what):
    return _err("formattedDisplayText: UseTrueFalseForLogical for %s is not supported in Sagebrush: its documentation "
                "doesn't show the layout." % what)


def _with_words(x):
    """x with its logical values as true and false, where the page shows how: a structure's fields"""
    t = type(x)
    if _is_logical(x):
        raise _undocumented("a logical array")
    if t is _m.Cell:
        if any(_is_logical(e) for e in x.a):
            raise _undocumented("a cell array with logical elements")
        return x
    if t is not _m.Struct:
        if isinstance(x, (_m.Obj, _m.ObjArr, _m.HandleObj, _m.HandleArr, _m.ValueObj)):
            raise _undocumented("a value of class %s" % _m.class_(x))
        return x
    if len(x.a) != 1:
        return x  # (only the names of the fields are displayed)
    fields = {}
    for f in x.fields:
        v = fields[f] = x.a[0][f]
        if type(v) is _m.Cell and len(v.a) == 1 and _is_logical(v.a[0]):
            raise _undocumented("a cell array with logical elements")
        d = _m._dims(v)
        if _is_logical(v) and len(d) == 2 and d[0] == 1 and type(v) is not _m.Sparse:
            words = ["true" if e else "false" for e in _m._arr(v).reshape(-1).tolist()]
            s = words[0] if len(words) == 1 else "[%s]" % " ".join(words)
            if len(s) > _m._WIDTH - 12 and not _m._doc_layout():
                raise _undocumented("a row too long for one line")
            fields[f] = _Words(d, s)
    return _m.Struct([fields], x.shape, x.fields)


def _flag(name, v):
    if not _istext(v) and _m._isnumlike(v) and _m._numel(v) == 1:
        e = _m._arr(v).reshape(-1)[0]
        if e == 0 or e == 1:
            return bool(e)
    raise _err("formattedDisplayText: %s must be true or false." % name)


def _word(name, v, words):
    s = words.get(_text(v).lower()) if _istext(v) else None
    if s is None:
        raise _err("formattedDisplayText: %s must be one of %s." % (name, ", ".join("'%s'" % w for w in words.values())))
    return s


def _displayed(x):
    """what disp(x) prints; the links in x's own text stay, as the page says"""
    own = type(x) in (_m.Obj, _m.ObjArr) and _m._cd().overload("disp", (x,), None)
    if not own and type(x) is not _m.MapObj:
        return _m._disp_text(x)
    out, sys.stdout = sys.stdout, io.StringIO()
    try:
        if own:
            _m._call(own, [x], 0)
        else:
            _m._B["disp"].call(0, [x])
        return sys.stdout.getvalue()
    finally:
        sys.stdout = out


@bs("formattedDisplayText", sparse=True)
def formattedDisplayText_(X, *options):
    """the text disp(X) prints, as a string; NumericFormat and LineSpacing hold for this call only"""
    if len(options) % 2:
        raise _err("formattedDisplayText: each option needs a name and a value.")
    fmt, words = dict(_m._format), False
    for name, v in zip(options[::2], options[1::2]):
        key = _OPTIONS.get(_text(name).lower()) if _istext(name) else None
        if key is None:
            raise _err("formattedDisplayText: the options are %s." % ", ".join(_OPTIONS.values()))
        if key == "NumericFormat":
            fmt["num"] = _word(key, v, {k: n for k, n in _m._FORMAT_NAMES.items() if k != "rat"})
        elif key == "LineSpacing":
            fmt["spacing"] = _word(key, v, {"loose": "loose", "compact": "compact"})
        elif key == "UseTrueFalseForLogical":
            words = _flag(key, v)
        else:
            # (Sagebrush's displays have no markup of their own)
            _flag(key, v)
    if words:
        X = _with_words(X)
    before = dict(_m._format)
    _m._format.update(fmt)
    try:
        return Str(_displayed(X))
    finally:
        _m._format.update(before)
