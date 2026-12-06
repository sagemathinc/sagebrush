"""The error a name outside the subset raises: a NotImplementedError (the
subset's refusal) that is also an AttributeError, so that hasattr() gives
False and getattr() with a default gives the default, as for a name pandas
lacks. It keeps the builtin's name, so the message reads the same."""

_Builtin = NotImplementedError


class NotImplementedError(_Builtin, AttributeError):
    pass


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
    name = _pd_hint = _hint = None

    def __str__(self):
        # (_pd_hint: missing()'s; _hint: the runtime's, from __sagebrush_missing__)
        s, h = _BuiltinAttributeError.__str__(self), self._pd_hint or self._hint
        if isinstance(h, str):
            h = hint("pandas." + h)
        return s if h is None else s + h(self.name)

    def __repr__(self):
        return "AttributeError(%r)" % (str(self),)

    def __reduce__(self):
        # (pickled as the builtin it is named for, with the message as shown: a plain AttributeError, as pandas')
        return (_BuiltinAttributeError, (str(self),), {"name": self.name})


NotInSagebrushYet = AttributeError


def hint(what):
    """__sagebrush_missing__ for pandas' module or class `what`: the hint for a public name it lacks"""
    def h(name):
        return (": %s.%s is not in Sagebrush yet (to find what is: sagebrush --search %s --mode python,"
                " or the search box)" % (what, name, name))
    h.error = NotInSagebrushYet
    return h


def missing(message, h, name, obj=None):
    """the AttributeError for `name`, missing from `obj`: CPython's `message`, name and obj, and for a public name the
    hint that h, a hook or a class's name, gives when shown"""
    if name.startswith("_"):
        return _BuiltinAttributeError(message, name=name, obj=obj)
    e = NotInSagebrushYet(message, name=name, obj=obj)
    e._pd_hint = h
    return e
