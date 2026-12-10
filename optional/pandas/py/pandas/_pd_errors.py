"""The error a name outside the subset raises: a NotImplementedError (the
subset's refusal) that is also an AttributeError, so that hasattr() gives
False and getattr() with a default gives the default, as for a name pandas
lacks. It keeps the builtin's name, so the message reads the same."""

_Builtin = NotImplementedError


class NotImplementedError(_Builtin, AttributeError):
    def __reduce__(self):
        # (pickled and copied as the builtin it is named for, as the builtin's own: its args and instance dict kept
        # (a caller's name and obj there too), the AttributeError slots name and obj not: pandas has no such class to
        # unpickle as)
        state = {k: v for k, v in (_Builtin.__getstate__(self) or {}).items() if k != "args"}
        return (_Builtin, self.args, state or None)


NotImplementedError.__module__ = "pandas"
UnsupportedName = NotImplementedError


def unsupported_name(what):
    return UnsupportedName("pandas.%s is not in Sagebrush's pandas 0.x subset" % what)


_BuiltinAttributeError = AttributeError


class AttributeError(_BuiltinAttributeError):
    """Any other public name Sagebrush's pandas lacks: an AttributeError that says so, and where to search (as the
    core library's, which the runtime adds to `from pandas import name`'s ImportError too). Named as the builtin, so
    that a traceback reads as CPython's; the hint is made only when it is shown, so hasattr() costs no more."""
    __module__ = "builtins"
    # (name and obj: the builtin's slots, out of the instance dict, as CPython's)

    def __str__(self):
        # (_pd_missing_hint: missing()'s; _sagebrush_hint: the runtime's, from __sagebrush_missing__; each a Hook, so
        # that a caller's own attribute of either name is never taken for one)
        s, h = _BuiltinAttributeError.__str__(self), _hook(self, "_pd_missing_hint") or _hook(self, "_sagebrush_hint")
        return s if h is None else s + h(self.name)

    def __repr__(self):
        return "AttributeError(%r)" % (str(self),)

    def __reduce__(self):
        # (pickled and copied as the builtin it is named for, with the message as shown: a plain AttributeError, as
        # pandas'; its instance dict kept (an attribute set on it, its __notes__, a caller's own value under a hook's
        # name) and its name, the hint's hooks (by their type, never by name) and obj not, as the core library's)
        state = {k: v for k, v in _BuiltinAttributeError.__getstate__(self).items()
                 if k not in ("obj", "args") and not (k in _HOOK_NAMES and type(v) is Hook)}
        state["name"] = self.name
        return (_BuiltinAttributeError, (str(self),), state)


NotInSagebrushYet = AttributeError


def context(e, name, obj):
    """the error e of a miss, with its name and obj set after it is made, in the builtin's slots, as CPython's (pickled
    with name kept and obj not)"""
    e.name = name
    e.obj = obj
    return e


class Hook:
    """__sagebrush_missing__ for pandas' module or class `what`: called with a public name it lacks, the hint"""
    __slots__ = ("what",)

    def __init__(self, what):
        self.what = what

    def __call__(self, name):
        # (pandas' module and a name of pandas' outside the subset: the refusal, which `from pandas import name`'s
        # ImportError says, its AttributeError dropped as CPython's)
        if self.what == "pandas":
            from ._pd_names import PANDAS
            if name in PANDAS:
                return ": " + str(unsupported_name(name))
        return (": %s.%s is not in Sagebrush yet (to find what is: sagebrush --search %s --mode python,"
                " or the search box)" % (self.what, name, name))


Hook.error = NotInSagebrushYet
_HOOK_NAMES = ("_pd_missing_hint", "_sagebrush_hint")


def hint(what):
    return Hook(what)


def _hook(e, name):
    """the hook e holds under `name`, or None: only a Hook counts, a caller's own value of that name doesn't"""
    h = (_BuiltinAttributeError.__getstate__(e) or {}).get(name)
    return h if type(h) is Hook else None


def missing(message, h, name, obj=None):
    """the AttributeError for `name`, missing from `obj`: CPython's `message`, name and obj, and for a public name the
    hint that h, a hook or a class's name, gives when shown"""
    # (a private name: exactly the builtin AttributeError, the message alone, as pandas')
    if name.startswith("_"):
        return context(_BuiltinAttributeError(message), name, obj)
    e = context(NotInSagebrushYet(message), name, obj)
    e._pd_missing_hint = h
    return e
