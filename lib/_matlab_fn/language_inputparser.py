"""inputParser and its functions (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

The rules are those of MathWorks' pages for inputParser, addRequired, addOptional, addParameter, addParamValue and parse
and of its guide to parsing a function's inputs.  Where those say nothing, the comments here say what was chosen; where
two readings would give different results, parse refuses.
"""

import _matlab as _m
from _matlab import Cell, Char, HandleObj, MatlabError, NOVAL, Struct, ValueObj, _brief, _err, _istext, _numel, _text, class_, cp
from _matlab_fn import bi, bs

_FLAGS = ("CaseSensitive", "KeepUnmatched", "PartialMatching", "StructExpand")
_READ_ONLY = ("Parameters", "Results", "Unmatched", "UsingDefaults")


class _Arg:
    """one input of the scheme; kind: "required", "optional" or "parameter" """
    __slots__ = ("name", "kind", "default", "check", "priority")

    def __init__(self, name, kind, default=None, check=None, priority=1.0):
        self.name, self.kind, self.default, self.check, self.priority = name, kind, default, check, priority


def _names(names):
    return Cell([Char(n) for n in names], (1, len(names)))


class InputParser(HandleObj, ValueObj):
    """the object: a handle (every variable that holds it shares it), indexed and shown through ValueObj's hooks"""
    _value_class = False
    _mclass = mclass = "inputParser"
    shape = (1, 1)
    methods = ("addOptional", "addParamValue", "addParameter", "addRequired", "parse")

    def __init__(self):
        HandleObj.__init__(self)
        self.scheme = []
        self.props = {"FunctionName": Char(""), "CaseSensitive": False, "KeepUnmatched": False, "PartialMatching": True,
                      "StructExpand": True}
        self.clear()

    def clear(self):
        """no results: before the first parse, and after one that failed"""
        self.results, self.unmatched, self.defaults = {}, {}, []

    def live(self):
        if not self.valid:
            raise _err("Invalid or deleted object.", "MATLAB:class:InvalidHandle")
        return self

    def copy(self):
        return self

    def delete(self):
        self.valid = False

    def getprop(self, name):
        self.live()
        if name in self.props:
            return self.props[name]
        if name == "Parameters":
            return _names([a.name for a in self.scheme])
        if name == "UsingDefaults":
            return _names(self.defaults)
        if name in ("Results", "Unmatched"):
            d = self.results if name == "Results" else self.unmatched
            # (a dict of its own: an assignment to p.Results.x, refused below, must not have changed it)
            return Struct([dict(d)], (1, 1), list(d))
        raise _err("Unrecognized method, property, or field '%s' for class 'inputParser'." % name, "MATLAB:noSuchMethodOrField")

    def setprop(self, name, v):
        self.live()
        if name in _READ_ONLY:
            raise _err("Unable to set the '%s' property of class 'inputParser' because it is read-only." % name, "MATLAB:class:SetProhibited")
        if name == "FunctionName":
            if not _istext(v):
                raise _err("inputParser: FunctionName must be a character vector or string scalar.")
            self.props[name] = Char(_text(v))
        elif name in _FLAGS:
            if _istext(v) or not _m._isnumlike(v) or _numel(v) != 1:
                raise _err("inputParser: %s must be true or false." % name)
            self.props[name] = _m.cond(v)
        else:
            raise _err("Unrecognized property '%s' for class 'inputParser'." % name, "MATLAB:noPublicFieldForClass")
        return self

    mget, mset = getprop, setprop

    def paren(self, args):
        pos, out = _m._positions((1, 1), args)
        return self if pos.size == 1 else _m.HandleArr([self] * pos.size, out)

    def join(self, vals, dim):
        if any(type(v) is not InputParser and type(v) is not _m.HandleArr for v in vals):
            raise _err("inputParser: only handle objects are joined with an inputParser.")
        items = [x for v in vals for x in _m._handles(v)]
        return _m.HandleArr(items, (len(items), 1) if dim == 1 else (1, len(items)))

    def equal(self, other, nan_equal):
        return self is other

    def brief(self, in_cell):
        return "1×1 inputParser" if in_cell else "[1×1 inputParser]"

    def blocks(self):
        # (MATLAB's usual layout for an object; the pages show no inputParser, so the order of the lines is a choice)
        if not self.valid:
            return ["  handle to deleted inputParser"], [], True
        keys = list(self.props) + list(_READ_ONLY)
        w = max(len(k) for k in keys)
        return ["  inputParser with properties:"], ["\n".join("    %s: %s" % (k.rjust(w), _brief(self.getprop(k), False)) for k in keys)], True


@bs("inputParser")
def inputParser_():
    """p = inputParser: an object that checks a function's inputs against a scheme and gives them by name"""
    return InputParser()


# ------------------------------------------------------------------ the scheme


def _parser(p, fname):
    if type(p) is not InputParser:
        raise _err("Undefined function '%s' for input arguments of type '%s'." % (fname, class_(p)), "MATLAB:UndefinedFunction")
    return p.live()


def _add(p, fname, arg):
    n = arg.name
    if not _istext(n) or not _m.isvarname_(n):
        raise _err("%s: the name must be text that is a valid variable name." % fname)
    arg.name = n = _text(n)
    if arg.check is not None and not _m._iscallable(arg.check):
        raise _err("%s: the validation function must be a function handle." % fname)
    for a in p.scheme:
        if a.name == n or not p.props["CaseSensitive"] and a.name.lower() == n.lower():
            raise _err("%s: the input parser already has an input named '%s'." % (fname, a.name))
    arg.default = cp(arg.default) if arg.default is not None else None
    p.scheme.append(arg)
    return NOVAL


@bi("addRequired", sparse=True)
def addRequired_(nargout, p, argName, validationFcn=None):
    """addRequired(p, argName, validationFcn): adds a required positional input"""
    return _add(_parser(p, "addRequired"), "addRequired", _Arg(argName, "required", None, validationFcn))


@bi("addOptional", sparse=True)
def addOptional_(nargout, p, argName, defaultVal, validationFcn=None):
    """addOptional(p, argName, defaultVal, validationFcn): adds an optional positional input"""
    return _add(_parser(p, "addOptional"), "addOptional", _Arg(argName, "optional", defaultVal, validationFcn))


@bi("addParameter", sparse=True)
def addParameter_(nargout, p, paramName, defaultVal, *rest):
    """addParameter(p, paramName, defaultVal, validationFcn, 'PartialMatchPriority', n): adds an optional name-value input"""
    _parser(p, "addParameter")
    rest, check, priority = list(rest), None, 1.0
    if len(rest) % 2:
        check = rest.pop(0)
    if rest:
        if len(rest) != 2 or not _istext(rest[0]) or _text(rest[0]).lower() != "partialmatchpriority":
            raise _err("addParameter: after the default value come a validation function and 'PartialMatchPriority' with its value.")
        v = rest[1]
        priority = float(_m._scalar(v)) if _m._isnumlike(v) and not _istext(v) and _numel(v) == 1 and _m._arr(v).dtype.kind != "c" else 0.0
        if not 1 <= priority < float("inf") or priority != int(priority):
            raise _err("addParameter: PartialMatchPriority must be a positive integer.")
    return _add(p, "addParameter", _Arg(paramName, "parameter", defaultVal, check, priority))


@bi("addParamValue", sparse=True)
def addParamValue_(nargout, p, paramName, defaultVal, validationFcn=None):
    """addParamValue(p, paramName, defaultVal, validationFcn): addParameter's older name"""
    return _add(_parser(p, "addParamValue"), "addParamValue", _Arg(paramName, "parameter", defaultVal, validationFcn))


# ------------------------------------------------------------------ parse


def _fail(msg, ident=""):
    e = _err(msg, ident)
    # (the report names the function that called parse, "Error using f", as for error())
    e._using = True
    return e


def _invalid(a, v):
    """None when v passes a's validation function, else the error.  The function returns true or false, or returns nothing
    and stops with an error for a value it doesn't accept"""
    if a.check is None:
        return None
    try:
        r = a.check.call(0, [cp(v)])
    except Exception as e:
        # (what Sagebrush itself refuses, or has no memory for, says nothing about the value)
        if not isinstance(e, (MatlabError, NameError)) or "Sagebrush" in _m._message(e) or _m._identifier(e).startswith("Sagebrush:"):
            raise
        return _fail("The value of '%s' is invalid. %s" % (a.name, _m._message(e)))
    if r is NOVAL or r is None:
        return None
    if _istext(r) or not _m._isnumlike(r) or _numel(r) != 1:
        # (the page asks for a logical scalar and doesn't say what else means; validatestring's text is the usual case)
        raise _err("inputParser: the validation function of '%s' returned a value of class %s and size %s. In Sagebrush it must return one true or false, "
                   "or nothing (for example @(x) any(validatestring(x, list)))." % (a.name, class_(r), "×".join("%d" % k for k in _m._dims(r))))
    if _m.cond(r):
        return None
    return _fail("The value of '%s' is invalid. It must satisfy the function: %s." % (a.name, _m.func2str_text2(a.check)))


_AMBIGUOUS = object()


def _find(p, name, partial):
    """(the input called name, whether to warn of the choice): an optional one or a parameter, by its whole name or, for
    parameters, by how it begins; the input is None without a match, _AMBIGUOUS for several"""
    fold = (lambda s: s) if p.props["CaseSensitive"] else str.lower
    named = [a for a in p.scheme if a.kind != "required"]
    key = fold(name)
    hits = [a for a in named if a.name == name] or [a for a in named if fold(a.name) == key]
    if hits:
        return (hits[0] if len(hits) == 1 else _AMBIGUOUS), False
    if not partial or not p.props["PartialMatching"] or not name:
        return None, False
    hits = [a for a in named if a.kind == "parameter" and fold(a.name).startswith(key)]
    if len(hits) < 2:
        return (hits[0] if hits else None), False
    low = min(a.priority for a in hits)
    best = [a for a in hits if a.priority == low]
    if len(best) > 1:
        return _AMBIGUOUS, False
    if p.props["KeepUnmatched"]:
        # (one page puts an ambiguous name in Unmatched, the other chooses by priority)
        raise _err("inputParser: the name '%s' begins several parameters of different PartialMatchPriority; with KeepUnmatched true "
                   "that is not supported in Sagebrush: give the whole name." % name)
    return best[0], True


def _take_named(p, name, v, partial, got, unmatched):
    a, warn = _find(p, name, partial)
    if a is None or a is _AMBIGUOUS:
        if p.props["KeepUnmatched"]:
            unmatched[_m._new_field(name)] = cp(v)
            return
        if a is None:
            raise _fail("'%s' is not a recognized parameter. For a list of valid name-value pair arguments, see the documentation "
                        "for this function." % name)
        raise _fail("'%s' is ambiguous: it matches more than one parameter name. Give more of the name." % name)
    if warn:
        _m.warning_("'%s' matches more than one parameter name; '%s' is used, by its priority." % (name, a.name))
    e = _invalid(a, v)
    if e is not None:
        raise e
    # (given twice, or by position and then by name: the last one holds)
    got[a.name] = v


@bi("parse", sparse=True)
def parse_(nargout, p, *args):
    """parse(p, argList): checks the inputs against the scheme and sets p.Results, p.Unmatched and p.UsingDefaults"""
    _parser(p, "parse").clear()
    n, i, got, unmatched = len(args), 0, {}, {}
    for a in p.scheme:
        if a.kind != "required":
            continue
        if i == n:
            raise _fail("Not enough input arguments.", "MATLAB:minrhs")
        e = _invalid(a, args[i])
        if e is not None:
            raise e
        got[a.name] = args[i]
        i += 1
    for a in p.scheme:
        if a.kind != "optional":
            continue
        if i == n:
            break
        v = args[i]
        if _istext(v) and a.check is None:
            # (text without a validation function is a name: addOptional's page)
            break
        if type(v) is Struct and p.props["StructExpand"] and a.check is None:
            raise _err("inputParser: a structure for the optional input '%s', which has no validation function, can be its value or a set of "
                       "name-value pairs. That is not supported in Sagebrush: set StructExpand to false, or give the input a validation "
                       "function." % a.name)
        e = _invalid(a, v)
        if e is not None:
            # (text it doesn't accept can be the name of a pair: one of the scheme, or, with KeepUnmatched, any with a value after it)
            if _istext(v) and (_find(p, _text(v), True)[0] is not None or p.props["KeepUnmatched"] and i + 1 < n):
                break
            raise e
        got[a.name] = v
        i += 1
    while i < n:
        v = args[i]
        if type(v) is Struct and p.props["StructExpand"]:
            if len(v.a) != 1:
                raise _err("inputParser: only a 1-by-1 structure is expanded into name-value pairs.")
            for f in v.fields:
                _take_named(p, f, v.a[0][f], False, got, unmatched)
            i += 1
            continue
        if not _istext(v):
            if not p.props["KeepUnmatched"] and all(a.kind != "parameter" for a in p.scheme):
                raise _fail("Too many input arguments.", "MATLAB:TooManyInputs")
            raise _fail("Expected the name of a parameter, not a value of class %s." % class_(v))
        name = _text(v)
        if i + 1 == n:
            if not p.props["KeepUnmatched"] and _find(p, name, True)[0] is None:
                _take_named(p, name, v, True, got, unmatched)
            raise _fail("The name '%s' has no value after it: name-value arguments come in pairs." % name)
        _take_named(p, name, args[i + 1], True, got, unmatched)
        i += 2
    # (the fields of Results are sorted, as the published displays show them; capitals first, as orderfields sorts)
    by = {a.name: a for a in p.scheme}
    p.results = {k: cp(got[k] if k in got else by[k].default) for k in sorted(by)}
    p.unmatched = unmatched
    p.defaults = [a.name for a in p.scheme if a.name not in got]
    return NOVAL
