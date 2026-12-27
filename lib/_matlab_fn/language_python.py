"""MATLAB's Python interface: py.*, pyargs, pyrun, pyrunfile, pyenv, terminate (design/matlab.md, "Adding functions").

Python runs in the same process as MATLAB mode, so a Python value is held as it is (PyObj) and never copied, and there is
no second process to start or end: ExecutionMode is InProcess, and OutOfProcess is refused.

What converts: a function's float, complex, bool and datetime come back as MATLAB values, everything else as a py.* object,
as does what a class makes (py.float(2) is a py.float).  A call without parentheses calls (py.os.getcwd).
name=value in a dotted call is a keyword argument: the translator marks the name (_matlab.Kw), since elsewhere
f(x=1) is f("x", 1)."""
import builtins
import datetime
import sys

import numpy as np

import _matlab as m
from _matlab import Builtin, Cell, Char, Str, StrArr, Struct, ValueObj, _err, _istext, _text
from _matlab_fn import bi, overload

_SEQ = (list, tuple, str)
_OPS = {"plus": "+", "minus": "-", "mtimes": "*", "mrdivide": "/", "eq": "==", "ne": "~=", "lt": "<", "gt": ">", "le": "<=",
        "ge": ">=", "uminus": "-"}
_SIGNS = dict(_OPS, times=".*", rdivide="./", ldivide=".\\", mldivide="\\", power=".^", mpower="^", colon=":", **{"and": "&", "or": "|", "not": "~"})
_NUMERIC = ("double", "single") + tuple(m._INTS)
# (Python names that MATLAB can't write, as matlab.lang.makeValidName writes them, and cat, the documented example)
_RENAMED = {"x" + w[0].upper() + w[1:]: w for w in ("case", "catch", "end", "function", "otherwise", "parfor", "persistent", "spmd",
                                                    "switch", "cat")}
_env = {"loaded": False}
# pyrun's variables, kept from one call to the next
_vars = {"__name__": "__main__", "__builtins__": builtins}


def _refuse(what):
    return _err("%s is not supported in Sagebrush." % what)


def _python(f, *args, **kw):
    """f(*args), a Python exception as MATLAB's error for it (matlab.exception.PyException's message)"""
    _env["loaded"] = True
    try:
        return f(*args, **kw)
    except (m.MatlabError, MemoryError):
        raise
    except Exception as e:
        text = str(e)
        raise _err("Python Error: %s%s" % (type(e).__name__, ": " + text if text else ""), "MATLAB:Python:PyException") from e


# ------------------------------------------------------------------ values

def to_py(v):
    """a MATLAB value as Python gets it"""
    t = type(v)
    if t is float or t is bool or t is complex:
        return v
    if t is PyObj:
        return v.o
    if t is Str:
        return None if v.s is None else str(v.s)
    if t is Char:
        d = m._dims(v)
        if d == (0, 0) or len(d) == 2 and d[0] == 1:
            return v.text()
        raise _refuse("A character array of more than one row as a Python value")
    if t in (StrArr, Cell):
        if len(v.shape) != 2 or min(v.shape) > 1:
            raise _refuse("A %s array with more than one row and column as a Python value" % ("string" if t is StrArr else "cell"))
        return list(v.a) if t is StrArr else tuple([to_py(x) for x in v.a])
    if t is Struct:
        if len(v.a) != 1:
            raise _refuse("A structure array as a Python value")
        return {k: to_py(x) for k, x in v.a[0].items()}
    if t is np.ndarray:
        if v.size == 1:
            return v.reshape(-1)[0].item()
        # (stored with its axes reversed; a vector has one axis in Python)
        return v.reshape(-1).copy() if v.ndim == 2 and 1 in v.shape else np.ascontiguousarray(v.T).copy()
    if isinstance(v, ValueObj) and v.mclass in ("datetime", "duration") and tuple(v.shape) == (1, 1):
        return _time_to_py(v)
    if m._iscallable(v):
        name = getattr(v, "name", "")
        if name.startswith("py."):
            return _find(name[3:])
        raise _refuse("A handle to a MATLAB function as a Python value (@py.module.function is a Python one)")
    raise _refuse("A %s as a Python value" % ("sparse matrix" if t is m.Sparse else "value of class " + m.class_(v)))


def _time_to_py(v):
    if v.mclass == "duration":
        s = m._B["seconds"].call(1, [v])
        if s != s or s in (float("inf"), float("-inf")):
            raise _refuse("A duration that isn't finite as a Python value")
        return datetime.timedelta(seconds=s)
    if m._text(v.getprop("TimeZone")):
        raise _refuse("A datetime with a time zone as a Python value")
    c = m._farr(m._B["datevec"].call(1, [v])).reshape(-1).tolist()
    if any(x != x for x in c):
        raise _refuse("NaT as a Python value")
    return datetime.datetime(*[int(x) for x in c[:5]]) + datetime.timedelta(seconds=c[5])


def from_py(v, made=False):
    """what Python returned, as MATLAB has it (made: by a class, whose objects stay objects)"""
    if not made:
        t = type(v)
        if t is float or t is bool or t is complex:
            return v
        if t is np.float64:
            return float(v)
        if t is np.complex128:
            return complex(v)
        if t is datetime.datetime and v.tzinfo is None:
            return m._B["datetime"].call(1, [float(v.year), float(v.month), float(v.day), float(v.hour), float(v.minute),
                                             v.second + v.microsecond / 1e6])
    return PyObj(v)


def _arguments(args):
    """a call's arguments: those by position, and pyargs' or name=value's by keyword"""
    pos, kw, i = [], {}, 0
    while i < len(args):
        a = args[i]
        if type(a) is PyArgs:
            if i != len(args) - 1 or kw:
                raise _err("pyargs must be the last argument, and can't be used with name=value arguments.")
            kw.update((k, to_py(x)) for k, x in a.pairs)
        elif type(a) is Str and type(a.s) is m.Kw:
            i += 1
            kw[str(a.s)] = to_py(args[i])
        elif kw:
            raise _err("Arguments by position must come before name=value arguments.")
        else:
            pos.append(to_py(a))
        i += 1
    return pos, kw


def _invoke(f, args, nargout):
    if nargout > 1:
        raise _err("Too many output arguments. A Python function returns one value: a tuple's elements are t{1}, t{2}, ...", "MATLAB:TooManyOutputs")
    pos, kw = _arguments(args)
    r = _python(f, *pos, **kw)
    if r is None and nargout == 0:
        return m.NOVAL
    return from_py(r, isinstance(f, type))


def _function(f, name):
    return Builtin(lambda nargout, *args: _invoke(f, args, nargout), name, (0, None))


def _get(o, name, full):
    """o.name; for a module, a module inside it too"""
    try:
        return getattr(o, name)
    except AttributeError:
        pass
    if name in _RENAMED and hasattr(o, _RENAMED[name]):
        return getattr(o, _RENAMED[name])
    if type(o) is type(sys):
        found = _module(o.__name__ + "." + name)
        if found is not None:
            return found
        raise _err("Unable to resolve the name '%s'." % full, "MATLAB:undefinedVarOrClass")
    raise _err("Unrecognized method, property, or field '%s' for class '%s'." % (name, _class(o)), "MATLAB:noSuchMethodOrField")


def _module(name):
    """the module called name, or None where there is none (an error inside it is the program's to see)"""
    def load():
        try:
            __import__(name)
        except ModuleNotFoundError as e:
            missing = getattr(e, "name", None) or str(e)
            if missing == name or "'%s'" % name in missing or name.startswith(missing + "."):
                return None
            raise
        return sys.modules.get(name)
    return _python(load)


def _top(name):
    """py.name: a built-in of Python's, or a module"""
    if name in _RENAMED:
        name = _RENAMED[name]
    if hasattr(builtins, name):
        return getattr(builtins, name)
    found = _module(name)
    if found is None:
        raise _err("Unable to resolve the name 'py.%s'." % name, "MATLAB:undefinedVarOrClass")
    return found


def _find(dotted):
    """the Python object py.dotted names"""
    words = dotted.split(".")
    o = _top(words[0])
    for i, w in enumerate(words[1:]):
        o = _get(o, w, "py." + ".".join(words[:i + 2]))
    return o


def _class(o):
    t = type(o)
    mod = getattr(t, "__module__", "builtins")
    return "py." + (t.__name__ if mod in ("builtins", None) else "%s.%s" % (mod, t.__qualname__))


def _is_method(o, name, v):
    """whether o.name is a method or function, called when named, and not a value the object holds"""
    return callable(v) and (type(o) is type(sys) or isinstance(o, type) or name not in getattr(o, "__dict__", ()))


class PyRoot(ValueObj):
    """py itself"""
    __slots__ = ()
    mclass = "py"
    shape = (1, 1)

    def copy(self):
        raise _err("Unable to resolve the name 'py': name a Python function or module after it, as in py.math.sqrt(2).", "MATLAB:undefinedVarOrClass")

    blocks = copy

    def member(self, name):
        return _member(_top(name), "py." + name)

    def getprop(self, name):
        return _value(_top(name), "py." + name)

    def function(self, name):
        """py.a.b as the function @py.a.b and import name, or None where Python has no callable there"""
        try:
            f = _find(name[3:])
        except m.MatlabError as e:
            if e.identifier in ("MATLAB:undefinedVarOrClass", "MATLAB:noSuchMethodOrField"):
                return None
            raise
        if not callable(f):
            return None

        def call(nargout, *args):
            # (f("sep", x) and f(sep=x) are the same here; only py.name(...) itself tells them apart)
            tail = args[len(args) % 2:]
            k = next((k for k in range(0, len(tail), 2) if all(type(a) is Str and a.s and a.s.isidentifier() for a in tail[k::2])), None)
            if k is not None:
                raise _err("Whether \"%s\" is text or the name of a keyword argument can't be told in a call through a handle or an import, "
                           "which is not supported in Sagebrush: write %s(...), text in single quotes, or pyargs." % (tail[k].s, name))
            return _invoke(f, args, nargout)
        return Builtin(call, name, (0, None))


def _member(v, full):
    """a dotted name with more after it, (args) or .name: not called yet"""
    if callable(v) and not isinstance(v, type):
        return _function(v, full) if not hasattr(type(v), "reduce") else PyObj(v, True)
    return PyObj(v, True) if isinstance(v, type) or type(v) is type(sys) else from_py(v)


def _value(v, full):
    """a dotted name alone: a function is called, a class makes an object"""
    if type(v) is type(sys):
        raise _err("Unable to resolve the name '%s': it is a Python module, not a function or a value." % full, "MATLAB:undefinedVarOrClass")
    # (nargout isn't known here: a function that returns None is a statement of its own, arr.reverse)
    return _invoke(v, [], 0) if callable(v) else from_py(v)


class PyObj(ValueObj):
    """A Python object o, which every variable that holds it shares.  named: a class reached by its name, which (args)
    calls"""
    __slots__ = ("o", "named")

    def __init__(self, o, named=False):
        self.o, self.named = o, named

    mclass = property(lambda self: _class(self.o))
    shape = property(lambda self: (1, len(self.o)) if isinstance(self.o, _SEQ) else (1, 1))

    @property
    def a(self):
        """a for loop's elements"""
        if isinstance(self.o, _SEQ):
            return self.o
        if hasattr(self.o, "__len__"):
            raise _refuse("A loop over, or an array of, %s" % self.mclass)
        return [self.o]

    def _like(self, items, shape):
        o = self.o
        if isinstance(o, str):
            return PyObj("".join(items))
        if isinstance(o, _SEQ):
            return PyObj(list(items) if isinstance(o, list) else tuple(items))
        if len(items) == 1:
            return PyObj(items[0])
        raise _refuse("An array of %s" % self.mclass)

    def copy(self):
        return self

    def member(self, name):
        full = "%s.%s" % ("py." + self.o.__name__ if type(self.o) is type(sys) else self.mclass, name)
        v = _python(_get, self.o, name, full)
        if _is_method(self.o, name, v):
            return _member(v, full)
        return PyObj(v, True) if type(v) is type(sys) else from_py(v)

    def getprop(self, name):
        full = "%s.%s" % ("py." + self.o.__name__ if type(self.o) is type(sys) else self.mclass, name)
        v = _python(_get, self.o, name, full)
        return _value(v, full) if type(v) is type(sys) or _is_method(self.o, name, v) else from_py(v)

    def setprop(self, name, v):
        _python(setattr, self.o, _RENAMED.get(name, name), to_py(v))
        return self

    def paren(self, args):
        if self.named:
            return _invoke(self.o, args, 1)
        if not args:
            return self
        if type(self.o) not in _SEQ:
            raise _refuse("Indexing %s with parentheses" % self.mclass)
        pos, _ = m._positions(self.shape, args)
        return self._like([self.o[int(k)] for k in pos.reshape(-1)], None)

    def braces(self, args):
        if isinstance(self.o, (list, tuple)):
            pos, _ = m._positions(self.shape, args)
            return [from_py(self.o[int(k)]) for k in pos.reshape(-1)]
        if isinstance(self.o, dict) and len(args) == 1 and args[0] is not m.COLON:
            return [from_py(_python(self.o.__getitem__, to_py(args[0])))]
        raise _refuse("Indexing %s with braces" % self.mclass)

    def _no_assignment(self, args, v=None):
        raise _err("Assigning to or deleting elements of %s by index is not supported in Sagebrush: use the object's methods, or py.operator.setitem." % self.mclass)

    set_paren = set_braces = delete = _no_assignment

    def join(self, vals, dim):
        raise _refuse("Concatenating Python objects")

    def convert(self, v):
        raise _refuse("Assigning into an array of Python objects")

    def operator(self, name, a, b):
        import operator
        if name not in _OPS:
            raise _err("Operator '%s' is not supported for operands of type '%s'." % (_SIGNS.get(name, name), self.mclass), "MATLAB:UndefinedFunction")
        if name == "uminus":
            return from_py(_python(operator.neg, self.o))
        f = {"plus": operator.add, "minus": operator.sub, "mtimes": operator.mul, "mrdivide": operator.truediv}.get(name)
        return from_py(_python(f or getattr(operator, name), to_py(a), to_py(b)))

    def equal(self, other, nan_equal):
        if type(other) is PyObj and other.o is self.o:
            return True
        raise _refuse("isequal of Python objects (== asks Python)")

    def brief(self, in_cell):
        text = "%d×%d %s" % (self.shape + (self.mclass,))
        return text if in_cell else "[%s]" % text

    def blocks(self):
        o, t = self.o, type(self.o)
        if t in (list, tuple):
            return [], ["  Python %s with values:" % t.__name__, "    " + _python(repr, o),
                        "    Use string, double or cell function to convert to a MATLAB array."], True
        text = "\n".join("    " + line for line in _python(str, o).split("\n"))
        cls = _array_class(o)
        if cls is not None:
            shown = m._blocks(m._B[cls].call(1, [self]))
            return [], ["  Python %s:" % ("array" if t.__module__ == "array" else t.__name__)] + (shown[1] or [text]) + [
                "    Use details function to view the properties of the Python object.",
                "    Use %s function to convert to a MATLAB array." % cls], True
        props = _properties(o)
        if not props:
            return [], ["  Python %s with no properties." % t.__name__, text], True
        w = max(len(k) for k, _ in props)
        return [], ["  Python %s with properties:" % t.__name__, "\n".join("    %s: %s" % (k.rjust(w), v) for k, v in props), text], True


def _array_class(o):
    """the MATLAB class of the numbers of a NumPy array, an array.array or a memoryview, or None"""
    if type(o) is not np.ndarray and not (type(o) is memoryview or type(o).__module__ == "array"):
        return None
    d = np.asarray(o).dtype
    c = {"b": "logical", "c": "double"}.get(d.kind) or m._dtclass(d) if d.kind in "biufc" else None
    return c if c in _NUMERIC or c == "logical" else None


def _properties(o):
    """(name, value shown) of each public value o has: its own, and those its class computes, by name"""
    if o is None or isinstance(o, (type, type(sys), dict, str)):
        return []
    out = []
    own = getattr(o, "__dict__", ())
    for k in dir(o):
        if k.startswith("_"):
            continue
        if k not in own:
            d = next((vars(c)[k] for c in type(o).__mro__ if k in vars(c)), None)
            if callable(d) or not hasattr(d, "__get__"):
                continue
        try:
            v = getattr(o, k)
        except Exception:
            continue
        if k not in own and callable(v):
            continue
        out.append((k, m._brief(v if type(v) in (bool, float, complex) else PyObj(v), False)))
    return out


# ------------------------------------------------------------------ explicit conversions

def _no_conversion(x, cls):
    return _err("Conversion to %s from %s is not possible." % (cls, x.mclass), "MATLAB:invalidConversion")


def _numbers(x, cls):
    """x's numbers as an array stored as MATLAB's are (cls: the class wanted), or an error"""
    o = x.o
    if _array_class(o) is not None:
        a = np.asarray(o)
        # (one axis: a row)
        return a.reshape((a.size, 1)) if a.ndim <= 1 else np.ascontiguousarray(a.T)
    if isinstance(o, (bytes, bytearray)) and cls == "uint8":
        return np.array(list(o), dtype=np.uint8).reshape((len(o), 1))
    if isinstance(o, (list, tuple)):
        vals = o
    elif isinstance(o, (int, float, np.number, np.bool_)) or isinstance(o, complex):
        vals = [o]
    else:
        raise _no_conversion(x, cls)
    if cls == "logical":
        if not all(isinstance(v, (bool, np.bool_)) for v in vals):
            raise _no_conversion(x, cls)
        return np.array([bool(v) for v in vals], dtype=bool).reshape((len(vals), 1))
    if not all(isinstance(v, (int, float, complex, np.number, np.bool_)) for v in vals):
        raise _no_conversion(x, cls)
    if any(isinstance(v, (complex, np.complexfloating)) for v in vals):
        return np.array([complex(v) for v in vals], dtype=np.complex128).reshape((len(vals), 1))
    if cls in ("int64", "uint64") and any(isinstance(v, int) and abs(v) < 2 ** 64 and int(float(v)) != v for v in vals):
        raise _err("A Python int beyond 2^53 that isn't a double as %s is not supported in Sagebrush." % cls)
    out = []
    for v in vals:
        try:
            out.append(float(v))
        except OverflowError:
            out.append(float("inf") if v > 0 else float("-inf"))
    return np.array(out, dtype=np.float64).reshape((len(vals), 1))


def _converter(cls):
    def f(nargout, x, *more):
        """a Python object's numbers"""
        if more or type(x) is not PyObj:
            raise _refuse("%s of a Python object with other arguments" % cls)
        a = _numbers(x, cls)
        return m._B[cls].call(1, [m._box(a.copy())])
    return f


class PyArgs(ValueObj):
    """pyargs(name, value, ...): the keyword arguments of a call"""
    __slots__ = ("pairs",)
    mclass = "pyargs"
    shape = (1, 1)

    def __init__(self, pairs):
        self.pairs = pairs

    def copy(self):
        return self

    def getprop(self, name):
        raise _err("Dot indexing is not supported for variables of this type.")

    def blocks(self):
        return [], ["  'pyargs' with pairs:", "\n".join("    %s: %s" % (k, m._brief(v, False)) for k, v in self.pairs)], True


class PyWord(ValueObj):
    """a value of one of PythonEnvironment's enumerations, which compares equal to its name as text"""
    __slots__ = ("kind", "word")
    shape = (1, 1)

    def __init__(self, kind, word):
        self.kind, self.word = kind, word

    mclass = property(lambda self: "matlab.pyclient." + self.kind)

    def copy(self):
        return self

    def texts(self, fmt=None):
        return [self.word]

    def missing(self):
        return np.zeros(1, dtype=bool)

    def equal(self, other, nan_equal):
        return type(other) is PyWord and (other.kind, other.word) == (self.kind, self.word)

    def operator(self, name, a, b):
        if name not in ("eq", "ne"):
            raise _err("Operator '%s' is not supported for operands of type '%s'." % (_SIGNS.get(name, name), self.mclass), "MATLAB:UndefinedFunction")
        a, b = [Str(x.word) if type(x) is PyWord else x for x in (a, b)]
        if type(a) not in (Str, StrArr, Char, Cell) or type(b) not in (Str, StrArr, Char, Cell):
            raise _err("Comparison between %s and %s is not supported." % (m.class_(a), m.class_(b)))
        a, b = [Str(_text(x)) if type(x) is Char else m.string_(x) for x in (a, b)]
        return m._B[name].call(1, [a, b])

    def getprop(self, name):
        raise _err("Unrecognized method, property, or field '%s' for class '%s'." % (name, self.mclass), "MATLAB:noSuchMethodOrField")

    def blocks(self):
        return [], ["  %s enumeration" % self.kind, "    " + self.word], True


class PyEnv(ValueObj):
    """what pyenv returns: Sagebrush's own Python, which runs in this process.  There is no interpreter or library file
    to name, so those properties are empty"""
    __slots__ = ()
    mclass = "matlab.pyclient.PythonEnvironment"
    shape = (1, 1)
    methods = ("terminate",)

    def copy(self):
        return self

    def equal(self, other, nan_equal):
        return type(other) is PyEnv

    def _props(self):
        out = [("Version", Str(_version())), ("Executable", Str("")), ("Library", Str("")), ("Home", Str("")),
               ("Status", PyWord("Status", "Loaded" if _env["loaded"] else "NotLoaded")), ("ExecutionMode", PyWord("ExecutionMode", "InProcess"))]
        import os
        pid = str(os.getpid()) if _env["loaded"] and hasattr(os, "getpid") else ""
        return out + [("ProcessID", Str(pid)), ("ProcessName", Str(""))]

    def getprop(self, name):
        for k, v in self._props():
            if k == name:
                return v
        raise _err("Unrecognized method, property, or field '%s' for class '%s'." % (name, self.mclass), "MATLAB:noSuchMethodOrField")

    def setprop(self, name, v):
        self.getprop(name)
        raise _err("Unable to set the '%s' property of class 'PythonEnvironment' because it is read-only." % name, "MATLAB:class:SetProhibited")

    def blocks(self):
        rows = [("    %17s: %s" % (k, v.word if type(v) is PyWord else m._brief(v, False))) for k, v in self._props()
                if _env["loaded"] or not k.startswith("Process")]
        return [], ["  PythonEnvironment with properties:", "\n".join(rows)], True


def _version():
    return "%d.%d" % tuple(sys.version_info[:2])


# ------------------------------------------------------------------ the functions

_ROOT = PyRoot()


@bi("py")
def py_(nargout):
    """py.name: Python's built-ins and modules, as in py.math.sqrt(2) and py.list({1, 2})"""
    return _ROOT


@bi("pyargs", sparse=True)
def pyargs_(nargout, *args):
    """pyargs(name, value, ...): keyword arguments, the last argument of a call of a Python function"""
    if len(args) % 2:
        raise _err("pyargs: each name needs a value.")
    return PyArgs(_pairs("pyargs", args))


def _pairs(fn, args):
    out = {}
    for k, v in zip(args[::2], args[1::2]):
        name = _text(k) if _istext(k) else None
        if not name or not name.isidentifier():
            raise _err("%s: the names must be valid names of Python variables." % fn)
        out[name] = v
    return list(out.items())


def _run(fn, code, name, args, nargout, ns):
    """code in the namespace ns with args, [outputs,] name, value, ...; the outputs asked for"""
    outputs = []
    if len(args) % 2:
        names = args[0]
        if type(names) is StrArr:
            outputs = list(names.a)
        elif _istext(names):
            outputs = [_text(names)]
        elif type(names) is Cell and all(_istext(x) for x in names.a):
            outputs = [_text(x) for x in names.a]
        else:
            raise _err("%s: the outputs must be the names of Python variables, a string array." % fn)
        args = args[1:]
    if nargout > max(1, len(outputs)) or nargout == 1 and not outputs:
        raise _err("Too many output arguments. %s returns the Python variables its second argument names." % fn, "MATLAB:TooManyOutputs")
    values = [(k, to_py(v)) for k, v in _pairs(fn, args)]
    ns.update(values)

    def go():
        exec(compile(code, name, "exec") if isinstance(code, str) else code, ns)
    _python(go)
    out = []
    for k in outputs:
        if k not in ns:
            raise _err("%s: the Python code has no variable '%s'." % (fn, k))
        out.append(from_py(ns[k]))
    return m.NOVAL if not out else out[0] if nargout <= 1 else out[:nargout]


@bi("pyrun", sparse=True)
def pyrun_(nargout, code, *args):
    """pyrun(code), pyrun(code, outputs, name=value, ...): Python statements, whose variables stay for the next pyrun"""
    t = type(code)
    if t is PyObj and type(code.o) is type(compile("0", "", "eval")):
        return _run("pyrun", code.o, "<string>", args, nargout, _vars)
    if t is Str and code.s is not None:
        lines = [str(code.s)]
    elif t is StrArr and None not in code.a:
        lines = list(code.a)
    elif t is Char:
        lines = [s.rstrip(" ") for s in code.rows()] if code.a.shape[-1] > 1 else [code.text()]
    elif t is Cell and all(_istext(x) for x in code.a):
        lines = [_text(x) for x in code.a]
    else:
        raise _err("pyrun: the code must be text, one line an element, or a Python code object.")
    return _run("pyrun", "\n".join(lines) + "\n", "<string>", args, nargout, _vars)


def _words(text):
    """the words of a command line: separated by spaces, a part in single or double quotes kept whole"""
    out, word, quote = [], None, ""
    for c in text:
        if quote:
            if c == quote:
                quote = ""
            else:
                word += c
        elif c in "'\"":
            quote, word = c, word or ""
        elif c.isspace():
            if word is not None:
                out.append(word)
            word = None
        else:
            word = (word or "") + c
    if quote:
        raise _err("pyrunfile: a quotation mark in the arguments has no end.")
    return out + ([word] if word is not None else [])


@bi("pyrunfile", sparse=True)
def pyrunfile_(nargout, file, *args):
    """pyrunfile(file), pyrunfile("file arguments", outputs, name=value, ...): a Python file, with variables of its own"""
    import os
    if not _istext(file) or type(file) is Str and file.s is None:
        raise _err("pyrunfile: the file must be a name, a character vector or a string.")
    text = _text(file)
    argv = [text] if os.path.isfile(text) else _words(text)
    if not argv or not os.path.isfile(argv[0]):
        raise _err("pyrunfile: unable to find the file '%s'." % (argv[0] if argv else text))
    with open(argv[0], encoding="utf-8") as fh:
        code = fh.read()
    before = sys.argv
    sys.argv = argv
    try:
        return _run("pyrunfile", code, argv[0], args, nargout, {"__name__": "__main__", "__file__": argv[0], "__builtins__": builtins})
    finally:
        sys.argv = before


@bi("pyenv")
def pyenv_(nargout, *args):
    """pyenv, pyenv(Version=v, ExecutionMode=mode): the Python that py.* and pyrun use, Sagebrush's own"""
    if len(args) % 2:
        raise _err("pyenv: the arguments are Version=v and ExecutionMode=mode.")
    for k, v in zip(args[::2], args[1::2]):
        k = _text(k).lower() if _istext(k) else ""
        if k not in ("version", "executionmode") or not (_istext(v) or type(v) is PyWord):
            raise _err("pyenv: the arguments are Version=v and ExecutionMode=mode, both text.")
        v = v.word if type(v) is PyWord else _text(v)
        if k == "version":
            if v != _version():
                raise _err("Python '%s' is not available in Sagebrush: it runs its own Python, version %s." % (v, _version()))
        elif v.lower() == "outofprocess":
            raise _err("ExecutionMode \"OutOfProcess\" is not supported in Sagebrush: its Python runs in the same process.")
        elif v.lower() != "inprocess":
            raise _err("pyenv: ExecutionMode must be \"InProcess\" or \"OutOfProcess\".")
    return PyEnv()


@bi("terminate")
def terminate_(nargout, pe):
    """terminate(pe): an error here, as in MATLAB for a Python that runs in the same process"""
    if type(pe) is not PyEnv:
        raise m._optype("terminate", pe)
    raise _err("Unable to terminate Python: its ExecutionMode is InProcess, and only a separate process can be ended.")


# ------------------------------------------------------------------ built-ins of a Python object

for _c in _NUMERIC + ("logical",):
    overload(PyObj, _c)(_converter(_c))


def _one(x, more, what):
    if more or type(x) is not PyObj:
        raise _refuse("%s of a Python object with other arguments" % what)
    return x.o


@overload(PyObj, "char")
def char_(nargout, x, *more):
    """what Python's str gives"""
    return Char(_python(str, _one(x, more, "char")))


@overload(PyObj, "string")
def string_(nargout, x, *more):
    """a str, or a list or tuple of them"""
    o = _one(x, more, "string")
    if isinstance(o, str):
        return Str(str(o))
    if isinstance(o, (list, tuple)) and all(isinstance(v, str) for v in o):
        return m._strarr([str(v) for v in o], (1, len(o)))
    raise _no_conversion(x, "string")


@overload(PyObj, "cell")
def cell_(nargout, x, *more):
    """a list's or tuple's elements, a row"""
    o = _one(x, more, "cell")
    if not isinstance(o, (list, tuple)):
        raise _no_conversion(x, "cell")
    return Cell([from_py(v) for v in o], (1, len(o)))


@overload(PyObj, "struct")
def struct_(nargout, *args):
    """a dict whose keys are names; its text as strings"""
    if len(args) != 1:
        # (struct(name, value, ...) with a Python object among the values: a cell holds one value for each structure)
        if len(args) % 2 or not all(_istext(k) for k in args[::2]):
            raise _refuse("struct of a Python object with other arguments")
        s = m._B["struct"].call(1, [Cell([a], (1, 1)) if type(a) is PyObj else a for a in args])
        return s
    o = args[0].o
    if not isinstance(o, dict):
        raise _no_conversion(args[0], "struct")
    out = {}
    for k, v in o.items():
        if not isinstance(k, str) or not m._B["isvarname"].call(1, [Char(k)]):
            raise _err("Conversion to struct from py.dict is not possible: the key %r is not a valid MATLAB name." % (k,))
        out[str(k)] = Str(str(v)) if isinstance(v, str) else from_py(v)
    return Struct([out], (1, 1), list(out))


def _sized(name):
    def f(nargout, x, *args):
        """a list's, tuple's or str's size, 1-by-n; other Python containers have none that is documented"""
        if type(x) is not PyObj or type(x.o) not in _SEQ and hasattr(x.o, "__len__"):
            raise _err("%s of %s is not supported in Sagebrush: py.len gives the number of its elements." % (name, m.class_(x)))
        return m._B[name].call(nargout, [np.zeros((x.shape[1], x.shape[0]))] + list(args))
    return f


for _c in ("size", "numel", "length", "isempty", "ndims"):
    overload(PyObj, _c)(_sized(_c))
