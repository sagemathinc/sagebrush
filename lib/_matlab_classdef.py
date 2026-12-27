"""MATLAB's classdef classes, value and handle, for lib/_matlab.py: a class file's definition (src/matlab.ts emits it, with
its methods and its properties' defaults as Python functions), its objects (_m.Obj), their construction, their
properties' and methods' access, method dispatch, display, and the built-ins on objects.  Loaded with the first class
file, or the first call of a built-in only objects have (properties, methods, isobject, isprop).

What a class file uses that Sagebrush doesn't do yet is refused when the class loads, with a clear error, never
ignored: property validation, Dependent members, property get and set methods, a handle class's own delete method,
superclasses built into MATLAB other than handle and event.EventData, and overloaded indexing: a class with a method
subsindex when it is loaded, one with subsref or subsasgn where MATLAB would call the method (guard).

Events and listeners, enumerations' functions, and metaclass objects are in lib/_matlab_fn/language_classes.py.
"""

import os as _os

import _matlab as _m
from _matlab import _err, Obj, ObjArr, Char, Cell, Builtin, NOVAL


class ClassDef:
    """a class: its name, its properties in order with their attributes, their defaults (evaluated once, when the
    class is first used), its constants, its methods by name (with their attributes), and its constructor"""
    __slots__ = ("name", "file", "props", "attrs", "defaults", "dvals", "consts", "cvals", "methods", "ctor_fn",
                 "ctor", "folder_methods", "indexing", "supers", "supercalls", "mro", "handle", "owner", "cattrs", "abstract",
                 "abs_methods", "abs_props", "events", "enums", "members", "meta", "builtin")

    def __init__(self, name, file):
        self.name = name
        self.file = file
        self.props = []          # names of the instance properties, in order
        self.attrs = {}          # property name -> its block's attributes
        self.defaults = {}       # property name -> function giving its default
        self.dvals = None        # property name -> its default, once evaluated
        self.consts = []         # names of the Constant properties
        self.cvals = None
        self.methods = {}        # name -> (Function, attributes, static)
        self.ctor_fn = None
        self.ctor = None
        self.folder_methods = set()
        self.indexing = set()    # which of subsref and subsasgn it has
        self.supers = []         # its direct superclasses, ClassDefs (handle itself too)
        self.supercalls = ()     # the superclasses whose constructors its own calls
        self.mro = [self]        # itself, then every superclass
        self.handle = False      # a handle class: an assignment shares the object
        self.owner = {}          # an inherited property, method or event -> the class that defines it
        self.cattrs = {}
        self.abstract = False
        self.abs_methods = {}    # the abstract methods left without a definition -> attributes
        self.abs_props = {}
        self.events = {}         # event -> attributes, inherited ones after its own
        self.enums = []          # (member, function giving its constructor's arguments, attributes)
        self.members = None      # member -> its object, once made
        self.meta = {}           # its metaclass objects (language_classes.py)
        self.builtin = False     # one of MATLAB's own


_CLASSES = {}
_STACK = []   # objects being constructed, innermost last (_m.cd_self)


def not_one(vals, kind):
    """the error of _m.cs_one: no value, or a list of several, which is MATLAB's error, as its comma-separated-lists page
    words it for a brace list, not the list's first value"""
    if not vals:
        raise _err("Expected one output from a curly brace or dot indexing expression, but there were 0 results.")
    raise _err("A %s indexing expression produced a comma-separated list with %d values where only a single "
               "value is allowed." % ("brace '{}'" if kind == "brace" else "dot '.'", len(vals)))


def field_one(obj, name, ctx):
    """obj.name where only one value is allowed: a field of a struct array, or a property of an object array, is a
    comma-separated list, one value an element; a method of an object array is called once, with the array (ctx: the class
    whose method asks, with that class's access)"""
    if type(obj) is _m.Struct or type(obj) is _m.HandleArr:
        return _m.cs_one(_m.field_cs(obj, name), "dot")
    if type(obj) is ObjArr and (name in obj.cls.props or name in obj.cls.consts):
        return _m.cs_one(_m.field_cs(obj, name, ctx), "dot")
    return _m.cfield(obj, name, ctx)


def _attr(attrs, *names):
    """an attribute's value (names case-insensitive, the first given that is set), lowercased, or None"""
    low = {k.lower(): v for k, v in attrs.items()}
    for n in names:
        v = low.get(n.lower())
        if v is not None:
            return v.strip().strip("'\"").lower()
    return None


def _true(attrs, name):
    v = _attr(attrs, name)
    return v is not None and v != "false"


def _refuse(cls, what):
    raise _err("%s: %s %s not supported in Sagebrush yet." % (cls, what, "are" if what.endswith("s") else "is"))


def _superclass(name, sup):
    """the ClassDef of the superclass sup of class name"""
    if sup == "handle" or sup == "event.EventData":
        return _more().builtin_class(sup)
    cd = find_class(sup)
    if cd is None:
        if sup in _m._B or "." in sup:
            _refuse(name, "the superclass %s" % sup)
        raise _err("Class '%s': no class file on the path defines its superclass '%s'." % (name, sup), "MATLAB:class:InvalidSuperClass")
    if _true(cd.cattrs, "Sealed") or cd.enums or cd.builtin:
        raise _err("Class '%s' is sealed: '%s' can't be derived from it." % (sup, name), "MATLAB:class:sealed")
    return cd


def find_class(name):
    """the class called name, loaded if a file defines it, or None"""
    f = _m._from_path(name)
    return _m._CD_CTORS.get(f) if type(f) is Builtin else None


def _more():
    import _matlab_fn.language_classes as more
    return more


def define(meta, methods, defaults, enums=()):
    """the class a class file defines (src/matlab.ts's classFile): checked, then built"""
    name = meta["name"]
    for u in meta["later"]:
        _refuse(name, u["what"])
    for a in ("InferiorClasses", "AllowedSubclasses"):
        if _attr(meta["attrs"], a) is not None:
            _refuse(name, "the class attribute %s" % a)
    cd = ClassDef(name, meta["file"])
    cd.cattrs = meta["attrs"]
    cd.supers = [_superclass(name, x) for x in meta["supers"]]
    cd.handle = any(x.handle for x in cd.supers)
    if cd.handle and not all(x.handle for x in cd.supers):
        _refuse(name, "deriving from a handle class and a value class together")
    cd.supercalls = meta["supercalls"]
    for x in cd.supercalls:
        if x not in meta["supers"]:
            raise _err("'%s' is not a direct superclass of class '%s', so its constructor can't be called there." % (x, name))
    for e in meta["events"]:
        if not cd.handle:
            raise _err("%s: events can be defined only by a handle class (classdef %s < handle)." % (name, name))
        if e["name"] in cd.events:
            raise _err("Event '%s' is defined more than once in class '%s'." % (e["name"], name))
        cd.events[e["name"]] = e["attrs"]
    for m in enums:
        if m[0] in [x[0] for x in cd.enums]:
            raise _err("Enumeration member '%s' is defined more than once in class '%s'." % (m[0], name))
        cd.enums.append(m)
    for p in meta["props"]:
        if p["validated"]:
            _refuse(name, "property validation (the size, class or validators of '%s')" % p["name"])
        if _true(p["attrs"], "Dependent"):
            _refuse(name, "Dependent properties")
        if p["name"] in cd.attrs or p["name"] in cd.abs_props:
            raise _err("Property '%s' is defined more than once in class '%s'." % (p["name"], name))
        if _true(p["attrs"], "Abstract"):
            if p["name"] in defaults:
                raise _err("The abstract property '%s' of class '%s' can't have a default value." % (p["name"], name))
            cd.abs_props[p["name"]] = p["attrs"]
            continue
        cd.attrs[p["name"]] = p["attrs"]
        if _true(p["attrs"], "Constant"):
            cd.consts.append(p["name"])
        else:
            cd.props.append(p["name"])
        if p["name"] in defaults:
            cd.defaults[p["name"]] = defaults[p["name"]]
    # (a method the class file declares, with a body or as a signature, with a property's name: MATLAB's class
    # definition error, when the class is first used; a method file of the @-folder alone may share it)
    declared = [m[0] for m in methods] + [s["name"] for s in meta["sigs"]]
    for m in declared:
        if m in cd.attrs or m in cd.abs_props:
            raise _err("'%s' is already defined as a property in the '%s' class." % (m, name), "MATLAB:class:PropertyInUse")
    for mname, fn, attrs, _line, _col in methods:
        if _true(attrs, "Abstract"):
            raise _err("The abstract method '%s' of class '%s' can't have a body." % (mname, name))
        if mname == name:
            cd.ctor_fn = fn
            continue
        _note_indexing(cd, mname)
        cd.methods[mname] = (fn, attrs, _true(attrs, "Static"))
    sig_attrs = {s["name"]: s["attrs"] for s in meta["sigs"]}
    for s in meta["sigs"]:
        if _true(s["attrs"], "Abstract"):
            cd.abs_methods[s["name"]] = s["attrs"]
        _note_indexing(cd, s["name"])
    _PENDING.append((cd, sig_attrs))
    return cd


_PENDING = []


def _same_access(cd, sup, what, name, a, b, *keys):
    if any((_attr(a, k, "Access") or "public") != (_attr(b, k, "Access") or "public") for k in keys):
        raise _err("Class '%s' must define the %s '%s' with the access it has in the superclass '%s'."
                   % (cd.name, what, name, sup.name))


def _inherit(cd):
    """what class cd has from its superclasses, after its own: properties, constants, methods and events. Where MATLAB has
    two members of one name (a private one of a superclass beside another), it is refused"""
    def owner(c, n):
        return c.owner.get(n, c)

    own_methods, own_attrs, own_abs = dict(cd.methods), dict(cd.attrs), dict(cd.abs_methods)
    for s in cd.supers:
        for c in s.mro:
            if c not in cd.mro:
                cd.mro.append(c)
            elif not c.builtin:
                _refuse(cd.name, "inheriting class %s by two ways" % c.name)
        for p in s.props + s.consts + list(s.abs_props):
            a = s.attrs.get(p, s.abs_props.get(p))
            if p in own_methods:
                _refuse(cd.name, "a method with the name of a superclass's property ('%s')" % p)
            if p in cd.attrs:
                if p not in s.abs_props:
                    if _get_access(s, p) == "private" and _set_access(s, p) == "private":
                        _refuse(cd.name, "a property with the name of a superclass's private one ('%s')" % p)
                    raise _err("Cannot define property '%s' in class '%s' because the property has already been defined in the "
                               "superclass '%s'." % (p, cd.name, owner(s, p).name), "MATLAB:class:PropertyRedefined")
                _same_access(cd, s, "property", p, cd.attrs[p], a, "GetAccess", "SetAccess")
                continue
            if p in s.abs_props:
                cd.abs_props.setdefault(p, a)
                continue
            cd.attrs[p] = a
            cd.owner[p] = owner(s, p)
            (cd.consts if p in s.consts else cd.props).append(p)
        for m, entry in s.methods.items():
            level = _attr(entry[1], "Access") or "public"
            if m in own_attrs:
                _refuse(cd.name, "a property with the name of a superclass's method ('%s')" % m)
            if m in cd.methods:
                if cd.methods[m][0] is entry[0]:
                    continue
                if level == "private":
                    _refuse(cd.name, "a method with the name of a superclass's private one ('%s')" % m)
                if m not in own_methods:
                    raise _err("Class '%s' must define the method '%s', which two of its superclasses define." % (cd.name, m))
                if s.owner.get(m, s).builtin and not s.owner.get(m, s).name == "handle":
                    _refuse(cd.name, "redefining the method %s" % m)
                if _true(entry[1], "Sealed"):
                    raise _err("Method '%s' in class '%s' conflicts with the superclass definition, which is Sealed."
                               % (m, cd.name), "MATLAB:class:sealed")
                _same_access(cd, s, "method", m, cd.methods[m][1], entry[1], "Access")
                continue
            cd.methods[m] = entry
            cd.owner[m] = owner(s, m)
        for m, a in s.abs_methods.items():
            if m in own_methods:
                _same_access(cd, s, "method", m, own_methods[m][1], a, "Access")
            cd.abs_methods.setdefault(m, a)
        for e, a in s.events.items():
            if e in cd.events and cd.owner.get(e, cd) is not owner(s, e):
                raise _err("Event '%s' of class '%s' is already defined in the superclass '%s'." % (e, cd.name, s.name))
            cd.events[e] = a
            cd.owner[e] = owner(s, e)
        cd.indexing |= s.indexing
    for m in list(cd.abs_methods):
        if m in cd.methods:
            if m in own_abs:
                _refuse(cd.name, "an abstract method '%s' beside a definition of it" % m)
            del cd.abs_methods[m]
    for p in list(cd.abs_props):
        if p in cd.attrs:
            del cd.abs_props[p]
    cd.abstract = _true(cd.cattrs, "Abstract") or bool(cd.abs_methods or cd.abs_props)
    if cd.handle and "delete" in own_methods and not cd.builtin:
        # (MATLAB also calls it when the last variable holding the object goes away, which Sagebrush can't tell)
        _refuse(cd.name, "a handle class's own delete method (its destructor)")
    for m, _f, _a in cd.enums:
        if m in cd.methods or m in cd.attrs:
            raise _err("Enumeration member '%s' of class '%s' has the name of a property or method." % (m, cd.name))
    if cd.enums:
        for m, f in _more().ENUM_METHODS.items():
            cd.methods.setdefault(m, (f, {"Hidden": "true"}, False))


def _note_indexing(cd, mname):
    """a method called mname: one that would change what obj(k), obj{k} and obj.name mean is noted, for guard; one that
    would change what x(obj) means is refused"""
    if mname == "subsindex":
        _refuse(cd.name, "overloaded indexing (the method subsindex)")
    if mname == "subsref" or mname == "subsasgn":
        cd.indexing.add(mname)


def guard(cd, mname, ctx=None):
    """refuses indexing an object of class cd where MATLAB would call the class's own subsref or subsasgn (mname). In
    the class's own methods (ctx, the class whose method the code is in) indexing is the built-in one; a helper
    function in a method's file (ctx "Name>", src/matlab.ts) is no method"""
    if mname in cd.indexing and ctx != cd.name:
        _refuse(cd.name, "overloaded indexing (the method %s)" % mname)


# (built-ins that pick an object array's elements one by one; whether MATLAB's do it with the class's subsref isn't known,
# so they are refused for such a class; repelem too, by itself. reshape, permute, transposes and concatenation index nothing)
_PICKING = ("repmat", "flip", "fliplr", "flipud", "rot90", "circshift", "num2cell")
_WATCHED = set()


def _watch(b):
    """makes the built-in b refuse an object whose class has its own subsref; done when the first such class is loaded"""
    if b in _WATCHED:
        return
    _WATCHED.add(b)
    f = b.f

    def checked(nargout, *args):
        for a in args:
            if type(a) is Obj or type(a) is ObjArr:
                guard(a.cls, "subsref")
        return f(nargout, *args)
    b.f = checked


def _outside(ctx, cd):
    """whether code of context ctx is outside class cd, without its access: neither a method nor a helper in its file"""
    return ctx != cd.name and ctx != cd.name + ">"


def may(ctx, cd, name, attrs, *keys):
    """whether code of context ctx has the access that attrs, of class cd's member name (an inherited one's defining class
    counts), gives for the first of keys: public; protected, the class and its subclasses; private and immutable, the
    class; a list of classes, ?A or {?A, ?B}, the class, those and their subclasses"""
    level = _attr(attrs, *keys) or "public"
    if level == "public":
        return True
    owner = cd.owner.get(name, cd)
    if not _outside(ctx, owner):
        return True
    if ctx is None or level == "private" or level == "immutable" or level == "{}":
        return False
    asks = _CLASSES.get(ctx.rstrip(">"))
    if asks is None:
        return False
    if level == "protected":
        return owner in asks.mro
    if level[0] in "?{":
        listed = [x.strip() for x in level.strip("{}").replace("?", "").split(",")]
        return any(c.name.lower() in listed for c in asks.mro)
    raise _err("Sagebrush does not know the access '%s' of '%s' in class '%s'." % (level, name, cd.name))


def one_base(arr, ctx=None):
    """refuses arr.name as the base of a further index, for an array of other than one object"""
    guard(arr.cls, "subsref", ctx)
    _m._one_base(len(arr.a), "f")


def paren(obj, args, nargout, ctx):
    """obj(args) in a method of class ctx, which has indexing methods of its own"""
    if (type(obj) is Obj or type(obj) is ObjArr) and obj.cls.name == ctx:
        r = _m.index(obj, args, True)
        return [r] + [NOVAL] * (nargout - 1) if nargout > 1 else r
    return _m.paren(obj, args, nargout)


def overload(name, vals, ctx):
    """the method name (horzcat, ctranspose, disp, ...) of the class of the first object among vals, or None; a private
    one only in the class's own methods (ctx), as when it is called by name"""
    for v in vals:
        if type(v) is Obj or type(v) is ObjArr:
            m = v.cls.methods.get(name)
            if m is None or m[2]:
                return None
            _check_method(v.cls, name, m[1], ctx)
            return m[0]
    return None


def load(name, path, body, function_file):
    """the class in the classdef file at path (its Python, body): defined, with the method files of its @-folder,
    and registered; its constructor, a built-in"""
    del _PENDING[:]
    ns = {"__name__": "_matlab_class_" + name, "_mpath": path}
    exec(body, ns)
    if not _PENDING:
        raise _err("%s: the file defines no class." % name)
    cd, sig_attrs = _PENDING.pop()
    del _PENDING[:]
    folder = _os.path.dirname(path)
    if _os.path.basename(folder) == "@" + cd.name.split(".")[-1]:
        try:
            entries = sorted(_os.listdir(folder))
        except OSError:
            entries = []
        for e in entries:
            if not e.endswith(".m") or e[:-2] == cd.name.split(".")[-1]:
                continue
            mname = e[:-2]
            fn = function_file(_os.path.join(folder, e))
            if fn is None:
                continue
            attrs = sig_attrs.get(mname, {})
            _note_indexing(cd, mname)
            if mname not in cd.methods:
                cd.methods[mname] = (fn, attrs, _true(attrs, "Static"))
                cd.folder_methods.add(mname)
    qual = name
    cd.name = cd.name if "." not in qual else qual
    _inherit(cd)
    _CLASSES[cd.name] = cd

    def construct(nargout, *args):
        return _construct(cd, args)
    cd.ctor = Builtin(construct, cd.name, (0, None))
    _m._CD_CTORS[cd.ctor] = cd
    for mname, (fn, attrs, static) in cd.methods.items():
        if not static:
            _m._CDM[mname] = True
    _m._CD_GEN[0] += 1
    if "subsref" in cd.indexing:
        for n in _PICKING:
            _watch(_m._B[n])
    return cd.ctor


def _defaults(cd):
    """the class's property defaults, evaluated once, when the class is first used"""
    if cd.dvals is None:
        vals = {}
        for p in cd.props + cd.consts:
            f = cd.defaults.get(p)
            o = cd.owner.get(p)
            if o is not None:
                # (an inherited one's: the superclass's own value, so that a default that is a handle is one object)
                d = _defaults(o)
                vals[p] = d[p] if p in d else o.cvals[p]
                continue
            vals[p] = f() if f is not None else _m._empty_double()
        cd.cvals = {p: vals[p] for p in cd.consts}
        cd.dvals = {p: vals[p] for p in cd.props}
    return cd.dvals


def new(cd):
    """an object of class cd with its properties' defaults, no constructor run"""
    return Obj(cd, {k: _m.cp(v) for k, v in _defaults(cd).items()})


def _construct(cd, args):
    """Name(args): an object with the defaults, then the constructor run with it as its output"""
    if cd.enums:
        return _more().to_member(cd, args)
    if cd.abstract:
        what = [n for n in list(cd.abs_methods) + list(cd.abs_props)]
        raise _err("Class '%s' is abstract%s: it can't be instantiated." % (
            cd.name, " (it leaves %s undefined)" % ", ".join("'%s'" % n for n in what) if what else ""), "MATLAB:class:abstract")
    return _init(cd, new(cd), args)


def _init(cd, obj, args):
    """class cd's constructor, run on obj, an object of cd or of a subclass; before it, those of the superclasses it
    doesn't call itself, with no arguments. Without a constructor, the arguments are the first superclass's"""
    ups = [s for s in cd.supers if not s.builtin]
    if cd.ctor_fn is None:
        if args and not ups:
            raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
        for k, s in enumerate(ups):
            obj = _init(s, obj, args if k == 0 else ())
        return obj
    for s in ups:
        if s.name not in cd.supercalls:
            obj = _init(s, obj, ())
    _STACK.append(obj)
    try:
        r = cd.ctor_fn.call(1, list(args))
    finally:
        _STACK.pop()
    if type(r) is not Obj or r.cls is not obj.cls or cd.handle and r is not obj:
        raise _err("The constructor of class '%s' must return an object of the class." % cd.name)
    return r


def super_(ctx, word, sup, obj):
    """obj@Super (obj: the object the constructor of class ctx is making) or method@Super, in a method of class ctx, as
    a callable"""
    cd = _CLASSES.get(ctx)
    if cd is None:
        raise _err("%s@%s: a superclass is called only in a class's methods." % (word, sup))
    s = next((c for c in cd.mro[1:] if c.name == sup), None)
    if s is None:
        raise _err("'%s' is not a superclass of class '%s'." % (sup, ctx))
    if obj is not None:
        def init(nargout, *args):
            if s.builtin:
                if args:
                    raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
                return obj if nargout else NOVAL
            r = _init(s, obj, args)
            if r is not obj:
                # (a value object the constructor returned as another copy: its values are obj's)
                obj.props.update(r.props)
            return obj if nargout else NOVAL
        return Builtin(init, "%s@%s" % (word, sup), (0, None))
    m = s.methods.get(word)
    if m is None or s.owner.get(word, s).builtin:
        if word in s.abs_methods:
            raise _err("The method '%s' of class '%s' is abstract: it can't be called." % (word, sup))
        raise _err("Sagebrush does not support %s@%s: class '%s' defines no method '%s'." % (word, sup, sup, word))
    _check_method(s, word, m[1], ctx)
    return m[0]


def constructing():
    if not _STACK:
        raise _err("An object can only be constructed by its class's constructor.")
    return _STACK[-1]


def _get_access(cd, name):
    return _attr(cd.attrs.get(name, {}), "GetAccess", "Access") or "public"


def _set_access(cd, name):
    return _attr(cd.attrs.get(name, {}), "SetAccess", "Access") or "public"


def _bound(fn, obj, name):
    """obj.name, a method, as a callable: called with obj first"""
    return Builtin(lambda nargout, *a: fn.call(nargout, [obj] + list(a)), name, (0, None))


def method_handle(obj, name, ctx):
    """@obj.method: what @(varargin) obj.method(varargin{:}) is, obj being the object the variable holds now"""
    if type(obj) is not Obj or name.count(".") != 1:
        return _m.handle(name)
    obj, m = _m.cp(obj), name.split(".")[1]
    return _m.Anon(lambda nargout, *a: _m.mfield(obj, m, ctx).call(nargout, list(a)), "@(varargin)%s(varargin{:})" % name, 1 << 30)


def _check_get(cd, name, ctx):
    if not may(ctx, cd, name, cd.attrs.get(name, {}), "GetAccess", "Access"):
        raise _err("No public property '%s' for class '%s'." % (name, cd.name), "MATLAB:class:GetProhibited")


def _check_method(cd, name, attrs, ctx):
    if not may(ctx, cd, name, attrs, "Access"):
        raise _err("Cannot access method '%s' in class '%s'." % (name, cd.name), "MATLAB:class:MethodRestricted")


class Lazy:
    """a property's value found when it is read: a metaclass object's (language_classes.py)"""
    __slots__ = ("f",)

    def __init__(self, f):
        self.f = f

    def get(self, obj, name):
        v = obj.props[name] = self.f()
        return v


# (the class whose code called a method last, for those that are MATLAB's own: notify and addlistener check an event's
# access with it)
CALLER = [None]


def get(obj, name, ctx, call):
    """obj.name: a property's value, or a method, called (call) or as a callable, with the access of class ctx"""
    cd = obj.cls
    guard(cd, "subsref", ctx)
    if name in obj.props:
        if obj.aux is not None and "deleted" in obj.aux:
            raise _err("Invalid or deleted object.", "MATLAB:class:InvalidHandle")
        _check_get(cd, name, ctx)
        v = obj.props[name]
        return v.get(obj, name) if type(v) is Lazy else v
    if name in cd.consts:
        _check_get(cd, name, ctx)
        _defaults(cd)
        return cd.cvals[name]
    m = cd.methods.get(name)
    if m is not None:
        fn, attrs, static = m
        _check_method(cd, name, attrs, ctx)
        CALLER[0] = ctx
        if static:
            return fn.call(1, []) if call else fn
        return fn.call(1, [obj]) if call else _bound(fn, obj, name)
    raise _err("Unrecognized method, property, or field '%s' for class '%s'." % (name, cd.name), "MATLAB:noSuchMethodOrField")


def default_object(cd):
    """an object the class's constructor makes with no arguments: a grown array's gap, as MATLAB fills it. What it
    runs is not in the class whose method assigns"""
    old = _m._CD_CTX[:]
    _m._CD_CTX[:] = [None, False]
    try:
        if cd.enums:
            # (an enumeration's default member, its first)
            return _m.cp(_more().members(cd)[cd.enums[0][0]])
        return _construct(cd, ())
    finally:
        _m._CD_CTX[:] = old


def get_array(arr, name, ctx, call):
    """arr.name for an array of objects: a property's values, the first as one value (all of them as arr.name in a
    comma-separated list, _m.field_cs); a method called with the array"""
    cd = arr.cls
    guard(cd, "subsref", ctx)
    if name in cd.props or name in cd.consts:
        if not arr.a:
            raise _err("Expected one output from a curly brace or dot indexing expression, but there were 0 results.")
        return get(arr.a[0], name, ctx, True)
    m = cd.methods.get(name)
    if m is not None:
        fn, attrs, static_ = m
        _check_method(cd, name, attrs, ctx)
        if static_:
            return fn.call(1, []) if call else fn
        return fn.call(1, [arr]) if call else Builtin(lambda nargout, *a: fn.call(nargout, [arr] + list(a)), name, (0, None))
    raise _err("Unrecognized method, property, or field '%s' for class '%s'." % (name, cd.name), "MATLAB:noSuchMethodOrField")


def static(cd, name, call, ctx=None):
    """Name.name: a static method (called, or as a callable) or a Constant property, with the access of class ctx;
    Name.empty, an empty array of the class (Name.empty(m, n, ...): of that size, one of whose dimensions is 0)"""
    if name == "empty" and name not in cd.methods:
        def empty(nargout, *dims):
            # (sizes as zeros takes them: real integers, a negative one taken as 0, as MATLAB's empty page says)
            shape, cls = _m._dimsarg(dims, "empty") if dims else ((0, 0), None)
            if cls is not None:
                raise _err("empty: the size inputs must be numeric.")
            if 0 not in shape:
                raise _err("At least one dimension must be zero.", "MATLAB:class:emptyMustBeZero")
            return ObjArr(cd, [], shape)
        b = Builtin(empty, "empty", (0, None))
        return b.call(1, []) if call else b
    if name in cd.consts:
        _check_get(cd, name, ctx)
        _defaults(cd)
        return cd.cvals[name]
    if any(m[0] == name for m in cd.enums):
        return _more().members(cd)[name]
    m = cd.methods.get(name)
    if m is not None and m[2]:
        _check_method(cd, name, m[1], ctx)
        return m[0].call(1, []) if call else m[0]
    raise _err("The class %s has no Constant property or Static method named '%s'." % (cd.name, name),
               "MATLAB:subscripting:classHasNoPropertyOrMethod")


def set_member(obj, name, path, i, v, ctx, making=False):
    """obj.name = v (or deeper: obj.name.x = v, obj.name(k) = v), with the access of class ctx (making: written in its
    constructor)"""
    cd = obj.cls
    guard(cd, "subsasgn", ctx)
    if name not in obj.props:
        if name in cd.consts:
            raise _err("Unable to set the '%s' property of class '%s' because it is read-only." % (name, cd.name),
                       "MATLAB:class:SetProhibited")
        raise _err("Unrecognized property '%s' for class '%s'." % (name, cd.name), "MATLAB:noPublicFieldForClass")
    aux = obj.aux
    if aux is not None:
        if "deleted" in aux:
            raise _err("Invalid or deleted object.", "MATLAB:class:InvalidHandle")
        if "enum" in aux and not cd.handle:
            raise _err("You cannot set the read-only property '%s' of %s." % (name, cd.name), "MATLAB:class:SetProhibited")
    if i < len(path) - 1 and _through(obj, name, path, i, v, ctx):
        return obj
    acc = _set_access(cd, name)
    # (SetAccess = immutable: set by the constructor's own statements alone, not by a method it calls)
    if acc == "immutable" and making and name in cd.owner and _outside(ctx, cd.owner[name]):
        # (the page says "in the constructor", not whether a subclass's counts)
        _refuse(cd.name, "setting a superclass's immutable property ('%s') in the constructor" % name)
    if acc != "public" and not may(ctx, cd, name, cd.attrs.get(name, {}), "SetAccess", "Access") or acc == "immutable" and not making:
        raise _err("Unable to set the '%s' property of class '%s' because it is read-only." % (name, cd.name),
                   "MATLAB:class:SetProhibited")
    if i < len(path) - 1:
        cur = obj.props[name]
        if aux is not None and "listeners" in aux:
            # (a PreSet listener sees the value before the change)
            cur = _m.cp(cur)
        v = _m._asg(cur, path, i + 1, v)
    if aux is not None and "listeners" in aux:
        _more().set_observed(obj, name, v)
    else:
        obj.props[name] = v
    return obj


def _through(obj, name, path, i, v, ctx):
    """obj.name.x = v and obj.name(k).x = v where obj.name holds handles: the object they refer to changes, not obj,
    whose property only has to be readable. False when it is not that"""
    cur = obj.props[name]
    if type(cur) is Obj and cur.cls.handle and path[i + 1][0] == "f":
        _check_get(obj.cls, name, ctx)
        _m._asg(cur, path, i + 1, v)
        return True
    if type(cur) is ObjArr and cur.cls.handle and i + 2 < len(path) and path[i + 1][0] == "p" and path[i + 2][0] == "f":
        _check_get(obj.cls, name, ctx)
        try:
            one = _m.index(cur, path[i + 1][1])
        except _m.MatlabError:
            return False
        if type(one) is Obj:
            _m._asg(one, path, i + 2, v)
            return True
    return False


# ------------------------------------------------------------------ dispatch

_DISPATCH = {}


def dispatcher(name, top, imports, cls=None):
    """the callee a method's name resolves to: the method of the dominant argument's class (the leftmost object, as
    MATLAB picks it among classes of equal precedence), the arguments in their order; without one, what the name is
    otherwise"""
    key = (name, top, tuple(imports) if imports else None, cls)
    d = _DISPATCH.get(key)
    if d is None:
        def call(nargout, *args):
            for a in args:
                if type(a) is Obj or type(a) is ObjArr:
                    m = a.cls.methods.get(name)
                    if m is not None and not m[2]:
                        # (a private method: only in its class's own methods, cls)
                        _check_method(a.cls, name, m[1], cls)
                        CALLER[0] = cls
                        return m[0].call(nargout, list(args))
                    break
            return _m._fn_tail(name, top, imports).call(nargout, list(args))
        d = _DISPATCH[key] = Builtin(call, name, (0, None))
    return d


def builtin_after(f, name):
    """what the dispatcher f calls for arguments that are no object with a method called name (None: f is none)"""
    for key, d in _DISPATCH.items():
        if d is f and key[0] == name:
            return _m._fn_tail(name, key[1], list(key[2]) if key[2] else None)
    return None


# ------------------------------------------------------------------ display and the built-ins on objects

def _public(cd):
    """the properties code outside the class can read, in order"""
    return [p for p in cd.props if _get_access(cd, p) == "public" and not _true(cd.attrs.get(p, {}), "Hidden")]


def blocks(obj):
    cd = obj.cls
    names = _public(cd)
    short = cd.name.split(".")[-1]
    if type(obj) is Obj and obj.aux is not None and "deleted" in obj.aux:
        return ["  handle to deleted %s" % short], []
    if cd.enums or cd.builtin:
        r = _more().blocks(obj)
        if r is not None:
            return r
    if type(obj) is ObjArr:
        # (an array: its size and class, then its properties' names, as MATLAB shows it)
        head = "  %s %s array with %s" % (_m._dimstr(obj.shape), short, "properties:" if names else "no properties.")
        return [head], ["\n".join("    " + n for n in names)] if names else []
    if not names:
        return ["  %s with no properties." % short], []
    return ["  %s with properties:" % short], [_m._struct_fields_text(obj.props, names)]


def isa(obj, n):
    return any(c.name == n for c in obj.cls.mro)


def brief(obj, in_cell):
    """an enumeration's member as a field's value in a display: its name"""
    if in_cell:
        raise _err("Sagebrush does not display an enumeration member in a cell array yet.")
    return obj.aux["enum"]


def equal(a, b):
    """a == b where one is an object of a handle class or an enumeration's member (or an array of them): the elements'
    comparison; None when neither is, or a class has its own eq or ne"""
    for v in (a, b):
        if type(v) is Obj or type(v) is ObjArr:
            if not (v.cls.handle or v.cls.enums) or "eq" in v.cls.methods or "ne" in v.cls.methods:
                return None
    return _more().equal(a, b)


def _class_of(x, fname):
    if type(x) is Obj:
        return x.cls
    if type(x) is ObjArr:
        return x.cls
    if _m._istext(x):
        n = _m._text(x)
        cd = _more().BUILTIN.get(n) or find_class(n)
        if cd is not None:
            return cd
        raise _err("%s: '%s' is not a class." % (fname, n))
    return None


def properties_(nargout, x):
    cd = _class_of(x, "properties")
    names = _public(cd) + [c for c in cd.consts if _get_access(cd, c) == "public"] if cd is not None else []
    if nargout >= 1:
        return Cell([Char(n) for n in names], (len(names), 1))
    if cd is None:
        return NOVAL
    short = cd.name.split(".")[-1]
    _m._write("\nProperties for class %s:\n\n%s\n\n" % (short, "\n".join("    " + n for n in names)))
    return NOVAL


def _method_names(cd):
    """(the instance methods with the constructor, the static methods), each sorted, public ones"""
    pub = [(n, s) for n, (f, a, s) in cd.methods.items() if (_attr(a, "Access") or "public") == "public"
           and f not in _more().ENUM_METHODS.values()]
    inst = sorted([n for n, s in pub if not s] + [cd.name.split(".")[-1]])
    stat = sorted([n for n, s in pub if s])
    return inst, stat


def methods_(nargout, x, *opts):
    if opts:
        if len(opts) > 1 or not _m._istext(opts[0]) or _m._text(opts[0]).lower() != "-full":
            raise _m._err("methods: the only option is '-full'.")
        # (its page shows signatures, but not the rule for the names and classes in them)
        raise _m._err("methods: '-full' (the methods' signatures and attributes) is not supported in Sagebrush; methods without it gives their names.")
    cd = _class_of(x, "methods")
    if cd is None:
        if nargout >= 1:
            return Cell([], (0, 1))
        return NOVAL
    inst, stat = _method_names(cd)
    if cd.handle and nargout < 1:
        raise _err("Sagebrush does not print the methods of a handle class yet: use m = methods('%s')." % cd.name)
    if nargout >= 1:
        names = sorted(set(inst + stat) | (_more().HANDLE_METHODS if cd.handle else set()))
        return Cell([Char(n) for n in names], (len(names), 1))
    w = max(len(n) for n in inst + stat) + 2
    out = "\nMethods for class %s:\n\n%s\n\n" % (cd.name.split(".")[-1], "".join(n.ljust(w) for n in inst))
    if stat:
        out += "Static methods:\n\n%s\n\n" % "".join(n.ljust(w) for n in stat)
    _m._write(out)
    return NOVAL


def isprop_(x, name):
    """whether the class has the property, whatever its access"""
    if type(x) is not Obj:
        return False
    n = _m._text(name) if _m._istext(name) else None
    return n is not None and (n in x.props or n in x.cls.consts)


def _ones(args):
    """whether subscripts all address the one element of a 1-by-1 value (1, 1, or :)"""
    for a in args:
        if _m._istext(a) and _m._text(a) == ":":
            continue
        if _m._isnumlike(a) and _m._numel(a) == 1 and float(_m._scalar(a)) == 1.0:
            continue
        return False
    return True


def fieldnames(obj):
    names = _public(obj.cls)
    return Cell([Char(n) for n in names], (len(names), 1))


def to_struct(obj):
    """struct(obj): every property, with MATLAB's warning"""
    _m.warning_("Calling STRUCT on an object prevents the object from hiding its implementation details and should "
                "thus be avoided. Use DISP or DISPLAY to see the visible public details of an object. See 'help "
                "struct' for more information.", "MATLAB:structOnObject")
    return _m.Struct([{k: _m.cp(v) for k, v in obj.props.items()}], (1, 1), list(obj.props))


def isequal(a, b, eq):
    """two objects are equal when of the same class with equal properties (eq: the elements' comparison); two arrays
    of them, when of one size with equal elements"""
    for x, y in ((a, b), (b, a)):
        if type(x) in (Obj, ObjArr) and x.cls.enums and type(y) not in (Obj, ObjArr):
            return _more().equal_text(x, y)
    if type(a) is ObjArr or type(b) is ObjArr:
        if type(a) is not ObjArr or type(b) is not ObjArr or a.cls is not b.cls or tuple(a.shape) != tuple(b.shape):
            return False
        return all(isequal(x, y, eq) for x, y in zip(a.a, b.a))
    if type(a) is not Obj or type(b) is not Obj or a.cls is not b.cls:
        return False
    if not a.cls.handle:
        return a.aux == b.aux and all(eq(a.props[k], b.props[k]) for k in a.props)
    # (handles: one object, or two whose properties are equal; objects that refer to each other, compared once)
    if a is b:
        return True
    if (id(a), id(b)) in _COMPARING:
        return True
    _COMPARING.append((id(a), id(b)))
    try:
        return all(eq(a.props[k], b.props[k]) for k in a.props)
    finally:
        _COMPARING.pop()


_COMPARING = []


# ---------------------------------------------------------------- arrays of objects (_m.ObjArr), loaded with classes


def objs(cls, a, shape):
    """objects of class cls as one MATLAB value: an Obj when there is one, 1-by-1"""
    if len(a) == 1 and tuple(_m._canon_dims(shape)) == (1, 1):
        return a[0]
    if a and cls.name == "matlab.metadata.MetaData" and all(x.cls is a[0].cls for x in a):
        cls = a[0].cls   # (metaclass objects of one kind, picked from an array of several)
    return ObjArr(cls, a, shape)


# the bytes Sagebrush spends on one object of an array beyond its properties' values: the Obj, its dict and its place
# in the list (measured on node: about 230 bytes an object for a class of one scalar property, its value included, and
# about 1450 for three properties, 1, [] and 'x'; each property's value is charged as a cell's element holding it)
_OBJ_ELEMENT_BYTES = 256


def _object_bytes(obj):
    """an object's estimated memory here: its shell, and each property's value as a cell element holding it"""
    n = _OBJ_ELEMENT_BYTES
    if obj.cls.handle:
        # (a copy is the handle alone)
        return n
    for v in obj.props.values():
        t = type(v)
        n += _value_bytes(v) if t is Obj or t is ObjArr else _m._CELL_ELEMENT_BYTES + _value_bytes(v)
    return n


def _value_bytes(v):
    """a value's estimated memory here, a copy of it being a copy of everything it holds: objects at their own cost,
    through cells and structs at any depth; other values as _matlab's byte count has them"""
    t = type(v)
    if t is Obj:
        return _object_bytes(v)
    if t is ObjArr:
        return sum(_object_bytes(o) for o in v.a)
    if t is Cell:
        return sum(112 + _value_bytes(e) for e in v.a)
    if t is _m.Struct:
        return sum(112 + _value_bytes(x) for d in v.a for x in d.values()) + 64 * len(v.fields)
    return _m._bytes(v)


def _admit_objects(need, n, cls):
    """n objects of class cls, need bytes, admitted before any is made (_matlab's _admit_bytes)"""
    _m._admit_bytes(need, "An array of %d %s objects" % (n, cls.name))


def admit_copies(arr, pos):
    """copies of an object array's elements at pos (an index, repelem, repmat) admitted before any is made: each
    selected element at its own cost, however many times it is selected (only the selected elements are measured)"""
    if not pos.size:
        return
    ks, counts = _m.np.unique(pos.reshape(-1), return_counts=True)
    _admit_objects(sum(_object_bytes(arr.a[int(k)]) * int(c) for k, c in zip(ks, counts)), pos.size, arr.cls)


def resize_array(cur, o, nw, total, filled=None):
    """an object array grown to nw (from o): the gap's elements one object the class's constructor makes with no
    arguments, copied into each, as MATLAB's object arrays page says it fills them; the gap's copies admitted at their
    measured cost before any is made. filled: the positions the assignment that grows the array sets, which are no part
    of the gap (x(1,1) = obj on a new x calls no constructor for a default)"""
    np = _m.np
    gap = total - len(cur.a)
    sets = None
    if filled is not None and gap:
        # (the assigned positions outside the old elements' block are no part of the gap)
        f = np.unique(np.asarray(filled, dtype=np.int64).reshape(-1))
        old = np.ones(f.size, dtype=bool)
        stride = 1
        for d, n in zip(o, nw):
            old &= (f // stride) % n < d
            stride *= n
        sets = f[~old]
        gap -= int(sets.size)
    if gap and cur.cls.handle and not cur.cls.enums and any(c.ctor_fn is not None for c in cur.cls.mro):
        # (each place gets an object of its own; how often the constructor runs for them isn't known)
        _refuse(cur.cls.name, "growing an array of handles by more than the elements assigned")
    dflt = default_object(cur.cls) if gap else None
    if gap:
        # (the gap's copies, and what the growth makes for the whole array: its new list of total slots and
        # _combine's positions of the old elements, an int64 array and its temporary, 24 bytes an element at most)
        _admit_objects(gap * _object_bytes(dflt) + 24 * total, total, cur.cls)
    items = [None] * total
    if cur.a:
        vecs = [np.arange(x, dtype=np.int64) for x in o]
        pos = _m._combine(vecs, nw).reshape(-1)
        for k, p in enumerate(pos):
            items[int(p)] = cur.a[k]
    if gap:
        # (a gap slot gets its own copy of the default; a slot the assignment sets is left for it)
        skip = set(sets.tolist()) if sets is not None else ()
        own = cur.cls.handle and not cur.cls.enums
        items = [(new(cur.cls) if own else _m.cp(dflt)) if x is None and k not in skip else x for k, x in enumerate(items)]
    return ObjArr(cur.cls, items, tuple(nw))


def assign_array(cur, pos, v, nv):
    """arr(...) = v: objects of the array's class, each element its own copy"""
    tv = type(v)
    if (tv is not Obj and tv is not ObjArr) or v.cls is not cur.cls:
        raise _err("Unable to perform assignment because value of type '%s' is not convertible to '%s'."
                   % (_m.class_(v), cur.cls.name), "MATLAB:UnableToConvert")
    items = [v] if tv is Obj else v.a
    # (each target gets its own copy, a broadcast one included: the copies admitted before any is made)
    _admit_objects(len(pos) * _object_bytes(items[0]) if nv == 1 else sum(_object_bytes(o) for o in items),
                   len(pos), cur.cls)
    for k, p in enumerate(pos):
        cur.a[int(p)] = _m.cp(items[0 if nv == 1 else k])
    return objs(cur.cls, cur.a, cur.shape)


def cat_class(vals):
    """a concatenation with objects in it: objects, of the leftmost object's class"""
    return "objects"


def _converted(oc, v):
    """v as an object of class oc for a concatenation: the class's constructor called with it, as MATLAB converts to
    the dominant (leftmost) object's class; its error, if it fails, after MATLAB's line naming the conversion"""
    try:
        return _construct(oc, [v])
    except _m.MatlabError as e:
        raise _err("The following error occurred converting from %s to %s:\n%s" % (_m.class_(v), oc.name, e.message),
                   "MATLAB:UnableToConvert")


def cat_objects(vals, parts, dim):
    """[a b] or [a; b] with objects: each value of another class converted to the leftmost object's class (an empty
    double, [], is left out)"""
    oc = next(v.cls for v in vals if type(v) is Obj or type(v) is ObjArr)
    items = []
    for v in parts:
        if (type(v) is Obj or type(v) is ObjArr) and v.cls is oc:
            items.append(ObjArr(oc, [v], (1, 1)) if type(v) is Obj else v)
        elif not _m._isempty_double(v):
            c = _converted(oc, v)
            items.append(ObjArr(oc, [c], (1, 1)) if type(c) is Obj else c)
    if not items:
        return ObjArr(oc, [], (0, 0))
    r = _m._cat_containers(items, dim, Cell)
    return objs(oc, r.a, r.shape)


def isprop_array(x, name):
    """isprop of an object array: the class's answer, for each element"""
    return _m._box(_m.np.full(tuple(reversed(x.shape)), bool(len(x.a)) and isprop_(x.a[0], name), dtype=bool))
