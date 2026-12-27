"""matlab.metadata.abstractDetails: a class's abstract methods and properties, as metaclass objects or as a list.

From MathWorks' pages of the function and of matlab.metadata.Method, and its page on abstract classes. They state no
order. Methods come before properties there, and in each of the outputs they print the method declared last is first; so
it is here, which is not confirmed for more than two methods, or for inherited ones beside the class's own.
"""

import _matlab as _m
import _matlab_classdef as _c
from _matlab import _err, Char, NOVAL
from _matlab_fn import bi


def _method(cd, name):
    """the matlab.metadata.Method of an abstract method that class cd declares"""
    _k = _c._more()
    attrs = cd.abs_methods[name]

    def make(_o):
        out = {"Name": Char(name), "Access": _k._access(attrs, "Access"), "DefiningClass": _c.Lazy(lambda: _k.class_object(cd))}
        for a in ("Static", "Abstract", "Sealed", "Hidden"):
            out[a] = _c._true(attrs, a)
        return out
    return _k._meta(cd, "matlab.metadata.Method", name, make)


def _listed(cd, attrs, name, *keys):
    """whether the member is public or protected"""
    level = _c._attr(attrs, *keys) or "public"
    if level[0] in "?{":
        raise _err("matlab.metadata.abstractDetails: '%s' of class '%s' has a list of classes with access, which is not "
                   "supported in Sagebrush yet." % (name, cd.name))
    return level != "private"


def _section(cd, kind, found):
    """the lines of one kind of member"""
    if len({len(n) for n, _d in found}) > 1:
        # (how names of several lengths are lined up isn't documented)
        raise _err("Sagebrush does not display abstract %s with names of different lengths yet: ask for an output." % kind)
    return "Abstract %s for class %s:\n%s" % (kind, cd.name, "".join("    %s   %% defined in %s\n" % (n, d.name) for n, d in found))


@bi("matlab.metadata.abstractDetails")
def abstract_details_(nargout, x):
    """abstractDetails(ClassName or its metaclass object): the abstract methods, then the abstract properties, that the
    class leaves undefined, in a column; without an output, lists them"""
    _k = _c._more()
    if type(x) is _m.Obj and x.cls is _k.BUILTIN["matlab.metadata.Class"]:
        cd = _k._of(x)
    elif _m._istext(x):
        cd = _k._of(_k.metaclass_of_(x))
    else:
        raise _err("matlab.metadata.abstractDetails: the input must be a class's name or a matlab.metadata.Class object.")
    if cd.builtin:
        raise _err("matlab.metadata.abstractDetails of MATLAB's own class '%s' is not supported in Sagebrush yet." % cd.name)
    methods = [(n, _k._defining(cd, n, "abs_methods")) for n, a in reversed(list(cd.abs_methods.items())) if _listed(cd, a, n, "Access")]
    props = [(n, _k._defining(cd, n, "abs_props")) for n, a in cd.abs_props.items() if _listed(cd, a, n, "GetAccess", "Access")]
    if nargout < 1:
        if not methods and not props:
            raise _err("Sagebrush does not print an empty list of abstract members: ask for an output.")
        _m._write("\n".join(_section(cd, k, v) for k, v in (("methods", methods), ("properties", props)) if v))
        return NOVAL
    return _k._column("matlab.metadata.MetaData", [_method(d, n) for n, d in methods] + [_k._property(d, n) for n, d in props])
