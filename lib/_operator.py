"""The parts of CPython's C module _operator that Sagebrush has: lib/operator.py
(copied unchanged from CPython) takes them in place of its pure-Python ones.

Its functions are CPython's C functions there: builtin_function_or_method, named
_operator's, binding to nothing as a class attribute (glob's _StringGlobber has
concat_path = operator.add, which is not a method). Here each is operator.py's own
pure-Python function, the same code, made one (_pyjs_types.as_builtin); the
classes (attrgetter, itemgetter, methodcaller) stay operator.py's."""
_names = ["index"]

import sys as _sys

import _pyjs_types


def index(a):
    "Same as a.__index__()"
    # CPython's PyNumber_Index: an int (or int subclass) is its exact int value,
    # without calling an override; otherwise __index__, whose result must be an
    # int (a strict subclass is deprecated, and becomes its exact int value)
    # (Sagebrush's numpy.bool is an int subclass that NumPy's is not, and
    # marks itself as no index, with its C type's name)
    # (the real type, never an advertised __class__; the marker and the module read from the type's own dict, as
    # numpy.bool's class body sets them: never through a metaclass, and whatever numpy.bool is rebound to)
    t = type(a)
    own = type.__dict__["__dict__"].__get__(t)
    not_index = own.get("_pyjs_not_an_index") if own.get("__module__") == "numpy" else None
    if issubclass(t, int) and not not_index:
        return int.__pos__(a)
    # (the special method as CPython's _PyObject_LookupSpecial: the raw
    # attribute of the type's MRO, bound by its own type's raw __get__, so
    # staticmethod, classmethod, property and other descriptors work)
    found, m = _pyjs_types.lookup(type(a), "__index__")
    if not found or not_index:
        raise TypeError("'%s' object cannot be interpreted as an integer" % (not_index or type(a).__name__))
    has_get, get = _pyjs_types.lookup(type(m), "__get__")
    r = (get(m, a, type(a)) if has_get else m)()
    if type(r) is int:
        return r
    # (checked as every other __index__ result: numpy's scalar shims refused
    # as CPython refuses NumPy's, a strict subclass with a DeprecationWarning)
    return _pyjs_types.int_result("__index__", r)



# (_compare_digest, which only hmac uses, lives in lib/_pyjs_digest.py and is
# imported on first use, so it isn't part of every start: this module is)
def __getattr__(name):
    if name == "_compare_digest":
        from _pyjs_digest import _compare_digest
        return _compare_digest
    # (imported before operator: complete once a missing public name or __all__, for a star import, is asked for,
    # as CPython's _operator always is; operator, imported then, takes its builtins with its own star import, below,
    # so its dunder aliases are those builtins too)
    if "__all__" not in globals() and (name == "__all__" or not name.startswith("__")):
        if "operator" in _sys.modules:
            _complete()
        else:
            import operator  # noqa: F401
        if name in globals():
            return globals()[name]
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")


def _builtins_of_operator():
    # (operator.py imports this module last, its own functions defined: those it would take from CPython's
    # _operator, every plain function of __all__, made builtins; index is this module's own, above)
    import sys
    op = sys.modules.get("operator")
    if op is None:
        return
    function = type(_builtins_of_operator)
    for name in op.__all__:
        f = getattr(op, name, None)
        if type(f) is function and name != "index":
            globals()[name] = _pyjs_types.as_builtin(f, "_operator")
            _names.append(name)


index = _pyjs_types.as_builtin(index, "_operator")


def _getters_of_operator():
    # (CPython's _operator has the getter classes too: operator.py's, the same objects)
    import sys
    op = sys.modules.get("operator")
    if op is not None:
        for name in ("attrgetter", "itemgetter", "methodcaller"):
            globals()[name] = getattr(op, name)
            _names.append(name)


def _complete():
    # (operator imports this module last, its functions and getter classes defined: they are taken then, and
    # __all__, which operator's star import reads, set; imported before operator, __all__ is left unset until then)
    _builtins_of_operator()
    _getters_of_operator()
    globals()["__all__"] = _names


if "operator" in _sys.modules:
    _complete()
