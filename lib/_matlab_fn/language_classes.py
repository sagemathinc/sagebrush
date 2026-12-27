"""Classes beyond their definition (lib/_matlab_classdef.py has that): the handle class's functions, events and their
listeners, enumerations' members and functions, and metaclass objects (?Name, metaclass, findprop).

From MathWorks' pages of these functions and of the classes handle, event.listener, event.EventData,
event.PropertyEvent, matlab.metadata.Class and matlab.metadata.Property, and its pages on enumerations. What they
leave open is refused, or said to be not confirmed where it is done.

MATLAB's own classes here are ClassDefs with builtin set, so that their objects are read, set, compared and shown as
any class's. An object's listeners are kept with it (Obj.aux["listeners"]).
"""

import _matlab as _m
import _matlab_classdef as _c
from _matlab import _err, Obj, ObjArr, Char, Str, StrArr, Cell, Builtin, NOVAL
from _matlab_fn import bi, bs

# ------------------------------------------------------------------ MATLAB's own classes

BUILTIN = {}
_READ = {"SetAccess": "private"}


def _class(name, supers=(), props=(), methods=(), events=()):
    """one of MATLAB's own classes: props, (name, attributes, default); methods, (name, f of nargout and arguments)"""
    cd = _c.ClassDef(name, "")
    cd.builtin = cd.handle = True
    cd.supers = [BUILTIN[s] for s in supers]
    for p, attrs, dflt in props:
        cd.props.append(p)
        cd.attrs[p] = attrs
        cd.defaults[p] = dflt
    for m, f in methods:
        cd.methods[m] = (Builtin(f, m, (0, None)), {}, False)
    for e in events:
        cd.events[e] = {}
    _c._inherit(cd)
    cd.ctor = Builtin(lambda nargout, *args: _c._construct(cd, args), name, (0, None))
    _m._CD_CTORS[cd.ctor] = cd
    BUILTIN[name] = _c._CLASSES[name] = cd
    return cd


def builtin_class(name):
    return BUILTIN[name]


# (the methods the handle class's page lists)
HANDLE_METHODS = {"addlistener", "delete", "eq", "findobj", "findprop", "ge", "gt", "isvalid", "le", "listener", "lt", "ne",
                  "notify"}


def _elements(v, fname):
    """the objects of v, one of a handle class or an array of them"""
    if type(v) is Obj and v.cls.handle:
        return [v]
    if type(v) is ObjArr and v.cls.handle:
        return list(v.a)
    if isinstance(v, _m.HandleObj) or type(v) is _m.HandleArr:
        raise _err("%s of a %s object is not supported in Sagebrush yet." % (fname, _m.class_(v)))
    raise _err("Undefined function '%s' for input arguments of type '%s'." % (fname, _m.class_(v)), "MATLAB:UndefinedFunction")


def _deleted(o):
    return o.aux is not None and "deleted" in o.aux


def _aux(o):
    if o.aux is None:
        o.aux = {}
    return o.aux


def _living(v, fname):
    objs = _elements(v, fname)
    for o in objs:
        if _deleted(o):
            raise _err("Invalid or deleted object.", "MATLAB:class:InvalidHandle")
    return objs


def _logical(v, vals):
    """a logical value for each element of v"""
    if type(v) is Obj:
        return vals[0]
    return _m._box(_m.np.array(vals, dtype=bool).reshape(_m._stored(v.shape)))


def _isvalid(nargout, h):
    return _logical(h, [not _deleted(o) for o in _elements(h, "isvalid")])


def _delete(nargout, h):
    for o in _elements(h, "delete"):
        if _deleted(o):
            continue
        aux = _aux(o)
        for src in aux.pop("sources", ()):
            ls = (src.aux or {}).get("listeners")
            if ls and o in ls:
                ls.remove(o)
        for lh in aux.pop("listeners", ()):
            # (a listener of addlistener's goes with its source; not one that several sources have, before the last)
            left = [s for s in lh.aux.get("sources", ()) if s is not o]
            lh.aux["sources"] = left
            if not left and "loose" not in lh.aux:
                lh.aux["deleted"] = True
        aux["deleted"] = True
    return NOVAL


def _unsupported(name):
    def f(nargout, *args):
        raise _err("%s is not supported for objects of a class file in Sagebrush yet." % name)
    return f


# ------------------------------------------------------------------ events

def _caller():
    c, _c.CALLER[0] = _c.CALLER[0], None
    return c


def _event_name(v, fname):
    if not _m._istext(v):
        raise _err("%s: the event's name must be a character vector or a string scalar." % fname)
    return _m._text(v)


def _event(o, name, key, ctx):
    """checks that o's class has the event, and that code of context ctx has the access key (ListenAccess, NotifyAccess)"""
    cd = o.cls
    if name not in cd.events:
        raise _err("Event '%s' is not defined for class '%s'." % (name, cd.name), "MATLAB:class:InvalidEvent")
    if key and not _c.may(ctx, cd, name, cd.events[name], key):
        raise _err("Event '%s' of class '%s': its %s does not include this code." % (name, cd.name, key))


_LISTENER_PROPS = (
    ("Source", _READ, lambda: Cell([], (0, 0))), ("EventName", _READ, lambda: Char("")),
    ("Callback", {}, lambda: _m._empty_double()), ("Enabled", {}, lambda: True), ("Recursive", {}, lambda: False))


def _listen(fname, src, name, args, loose, ctx):
    """a listener of the objects src: (callback) for an event, or (event, callback) for a property's"""
    if type(src) is Cell:
        objs = [o for v in src.a for o in _living(v, fname)]
    else:
        objs = _living(src, fname)
    if not objs:
        raise _err("%s: the source is empty." % fname)
    name = _event_name(name, fname)
    prop = None
    if len(args) == 2:
        prop, name = name, _event_name(args[0], fname)
        if name in ("PreGet", "PostGet"):
            raise _err("%s: %s listeners are not supported in Sagebrush yet." % (fname, name))
        if name not in ("PreSet", "PostSet"):
            raise _err("%s: a property's event is PreSet, PostSet, PreGet or PostGet, not '%s'." % (fname, name))
    elif len(args) != 1:
        raise _err("Not enough input arguments." if not args else "Too many input arguments.",
                   "MATLAB:minrhs" if not args else "MATLAB:TooManyInputs")
    f = args[-1]
    if type(f) not in (_m.Handle, _m.Anon):
        raise _err("%s: the callback must be a function handle." % fname)
    for o in objs:
        if o.cls.indexing:
            # (MathWorks' pages on events don't say what a listener sees of a class's own indexing)
            _c._refuse(o.cls.name, "%s for a class with overloaded indexing (its own subsref or subsasgn)" % fname)
        if prop is None:
            _event(o, name, "ListenAccess", ctx)
        elif prop not in o.cls.attrs or not _c.may(ctx, o.cls, prop, o.cls.attrs[prop], "GetAccess", "Access"):
            raise _err("%s: class '%s' has no property '%s'." % (fname, o.cls.name, prop))
        elif not _c._true(o.cls.attrs[prop], "SetObservable"):
            raise _err("%s: the property '%s' of class '%s' is not SetObservable." % (fname, prop, o.cls.name))
    if name == "ObjectBeingDestroyed":
        # (it is notified, too, when the last variable that holds the object goes away)
        raise _err("%s: ObjectBeingDestroyed listeners are not supported in Sagebrush yet." % fname)
    lh = _c.new(BUILTIN["event.proplistener" if prop is not None else "event.listener"])
    if prop is None:
        lh.props["Source"] = Cell(list(objs), (1, len(objs)))
    else:
        lh.props["Object"] = Cell(list(objs), (1, len(objs)))
        ps = [_property(o.cls, prop) for o in objs]
        lh.props["Source"] = Cell(ps, (1, len(ps)))
    lh.props["EventName"] = Char(name)
    lh.props["Callback"] = _m.cp(f)
    aux = _aux(lh)
    aux["sources"] = list(objs)
    aux["on"] = (prop, name)
    if loose:
        aux["loose"] = True
    for o in objs:
        _aux(o).setdefault("listeners", []).append(lh)
    return lh


def _addlistener(nargout, src, name, *args):
    lh = _listen("addlistener", src, name, args, False, _caller())
    return lh if nargout else NOVAL


def _listener(nargout, src, name, *args):
    return _listen("listener", src, name, args, True, _caller())


def _reachable(goal):
    """whether a variable of the workspace, a global or a persistent variable leads to the object goal, through
    properties, cells, structs, maps and what anonymous functions keep"""
    spaces = {id(_m._workspace()): _m._workspace()}
    f = _m._sys._getframe(0)
    while f is not None:
        # (the running program's own variables, where it isn't __main__: a notebook's or an example's namespace)
        if not f.f_code.co_filename.endswith(".py"):
            spaces[id(f.f_globals)] = f.f_globals
        f = f.f_back
    todo = [v for d in spaces.values() for v in list(d.values())] + list(_m._globals.values()) + list(_m._persistents.values())
    seen = set()
    while todo:
        v = todo.pop()
        if v is goal:
            return True
        t = type(v)
        if t is Obj:
            inside = v.props.values()
        elif t is ObjArr or t is Cell or t is _m.HandleArr:
            inside = v.a
        elif t is _m.Struct:
            inside = [x for d in v.a for x in d.values()]
        elif t is _m.MapObj:
            inside = v.d.values()
        elif t is dict:
            inside = v.values()
        elif t is _m.Anon:
            inside = list(getattr(v.f, "__defaults__", None) or ()) + list((getattr(v.f, "__kwdefaults__", None) or {}).values())
        elif isinstance(v, _m.HandleObj):
            inside = v.props.values()
        else:
            continue
        if id(v) not in seen:
            seen.add(id(v))
            todo.extend(inside)
    return False


def _alive(lh):
    """a listener that event.listener or listener made lives as long as something holds it. Python's frames don't show
    MATLAB functions' variables here, so one that the workspace doesn't lead to may be gone or not: refused"""
    if "loose" in lh.aux and not _reachable(lh):
        raise _err("Sagebrush cannot tell whether a variable still holds a listener that event.listener made (it ends with "
                   "its last variable). Keep it in the workspace or in an object's property, or make it with addlistener, or "
                   "delete it.")


def _run(o, on, data):
    """calls the callbacks of o's listeners on on, (property or None, event): MATLAB leaves their order open; here, as
    they were added"""
    for lh in list(o.aux.get("listeners", ())) if o.aux else ():
        aux = lh.aux
        if aux["on"] != on or "deleted" in aux or not _m.cond(lh.props["Enabled"]):
            continue
        if "running" in aux and not _m.cond(lh.props["Recursive"]):
            continue
        _alive(lh)
        first, outer = "running" not in aux, _m._CD_CTX[:]
        aux["running"] = True
        _m._CD_CTX[:] = [None, False]
        try:
            _m._call(lh.props["Callback"], [data.props["Source"], data], 0)
        except _m.MatlabError as e:
            if "Sagebrush" in e.message:
                raise
            # (the program goes on; the words of the warning are not confirmed)
            _m.warning_("Error occurred while executing the listener callback for event %s defined for class %s:\n%s"
                        % (on[1], o.cls.name, e.message), "MATLAB:callback:error")
        finally:
            _m._CD_CTX[:] = outer
            if first:
                aux.pop("running", None)


def _notify(nargout, src, name, *data):
    ctx = _caller()
    objs = _living(src, "notify")
    name = _event_name(name, "notify")
    if len(data) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if data and not (type(data[0]) is Obj and BUILTIN["event.EventData"] in data[0].cls.mro):
        raise _err("notify: the event data must be an object of a class derived from event.EventData.")
    for o in objs:
        _event(o, name, "NotifyAccess", ctx)
    if name == "ObjectBeingDestroyed":
        raise _err("notify: ObjectBeingDestroyed is not supported in Sagebrush yet.")
    for o in objs:
        d = data[0] if data else _c.new(BUILTIN["event.EventData"])
        d.props["Source"] = o
        d.props["EventName"] = Char(name)
        _run(o, (None, name), d)
    return NOVAL


def set_observed(obj, name, v):
    """obj.name = v for an object with listeners (_matlab_classdef.set_member): PreSet's before, PostSet's after"""
    on = [lh.aux["on"][1] for lh in obj.aux["listeners"] if lh.aux["on"][0] == name]
    # (AbortSet matters only where it can be seen: with a listener, as set methods are refused)
    if on and _c._true(obj.cls.attrs[name], "AbortSet") and _m._isequal2(obj.props[name], v, False):
        return
    for event in ("PreSet", "PostSet"):
        if event in on:
            d = _c.new(BUILTIN["event.PropertyEvent"])
            d.props["AffectedObject"] = obj
            d.props["Source"] = _property(obj.cls, name)
            d.props["EventName"] = Char(event)
            _run(obj, (name, event), d)
        if event == "PreSet":
            if _deleted(obj):
                raise _err("Invalid or deleted object.", "MATLAB:class:InvalidHandle")
            obj.props[name] = v


@bi("addlistener")
def addlistener_(nargout, src, name, *args):
    """addlistener(src, event, callback), addlistener(src, property, 'PostSet', callback): a listener kept with src"""
    return _addlistener(nargout, src, name, *args)


@bi("event.listener", "listener")
def event_listener_(nargout, src, name, *args):
    """event.listener(src, event, callback): a listener that lasts as long as a variable holds it"""
    return _listener(nargout, src, name, *args)


@bi("event.hasListener")
def event_haslistener_(nargout, src, name):
    """event.hasListener(src, event): for each object, whether an enabled listener waits for the event"""
    ctx = _caller()
    objs = _living(src, "event.hasListener")
    name = _event_name(name, "event.hasListener")
    out = []
    for o in objs:
        _event(o, name, None, ctx)
        found = [lh for lh in (o.aux or {}).get("listeners", ()) if lh.aux["on"] == (None, name) and _m.cond(lh.props["Enabled"])]
        if found and all("loose" in lh.aux for lh in found):
            _alive(found[0])
        out.append(bool(found))
    return _logical(src, out)


@bi("notify")
def notify_(nargout, src, name, *data):
    """notify(src, event), notify(src, event, data): the event's listeners called, each with src and the event data"""
    return _notify(nargout, src, name, *data)


@bi("event.EventData")
def event_eventdata_(nargout, *args):
    """event.EventData: the data a listener's callback gets, the base of a program's own event data classes"""
    return _c._construct(BUILTIN["event.EventData"], args)


# ------------------------------------------------------------------ enumerations

def members(cd):
    """an enumeration class's members by name, each made once, with its constructor's arguments"""
    if cd.members is None:
        if cd.abstract:
            raise _err("Class '%s' is abstract: it can't have enumeration members." % cd.name)
        made = {}
        cd.members = made
        try:
            for name, args, _attrs in cd.enums:
                o = _c.new(cd)
                o = _c._init(cd, o, args())
                _aux(o)["enum"] = name
                made[name] = o
        except BaseException:
            cd.members = None
            raise
    return cd.members


def _named(cd, name):
    m = members(cd).get(name)
    if m is None:
        raise _err("'%s' is not a member of the enumeration '%s' (Sagebrush looks for the exact name)." % (name, cd.name))
    return m


def _texts(v):
    """(names, shape) of text: a character row, a string array, or a cell array of character rows; None for others"""
    if type(v) is Str:
        r = [v.s], (1, 1)
    elif type(v) is StrArr:
        r = list(v.a), v.shape
    elif type(v) is Char and _m._dims(v)[0] == 1:
        r = [_m._text(v)], (1, 1)
    elif type(v) is Cell and all(type(e) is Char and _m._dims(e)[0] == 1 for e in v.a):
        r = [_m._text(e) for e in v.a], v.shape
    else:
        return None
    return r if None not in r[0] else None


def to_member(cd, args):
    """Name(x) of an enumeration class: the member x names, for each element of text; a member is itself"""
    if len(args) == 1:
        x = args[0]
        if type(x) in (Obj, ObjArr) and x.cls is cd:
            return x
        t = _texts(x)
        if t is not None:
            return _c.objs(cd, [_m.cp(_named(cd, n)) for n in t[0]], t[1])
    raise _err("Sagebrush does not make a member of the enumeration '%s' from this: name one, %s.%s or %s('%s')."
               % (cd.name, cd.name, cd.enums[0][0], cd.name, cd.enums[0][0]))


def _items(v):
    return ([v], (1, 1)) if type(v) is Obj else (list(v.a), v.shape)


def _names(nargout, v):
    return [o.aux["enum"] for o in _items(v)[0]], _items(v)[1]


def _enum_string(nargout, v):
    n, shape = _names(nargout, v)
    return Str(n[0]) if type(v) is Obj else StrArr(n, shape)


def _enum_char(nargout, v):
    if type(v) is not Obj:
        raise _err("char of an array of enumeration members is not supported in Sagebrush yet: use string or cellstr.")
    return Char(v.aux["enum"])


def _enum_cellstr(nargout, v):
    n, shape = _names(nargout, v)
    return Cell([Char(x) for x in n], shape)


def _enum_strcmp(name):
    def f(nargout, a, b, *rest):
        ea, eb = type(a) in (Obj, ObjArr), type(b) in (Obj, ObjArr)
        if ea and eb:
            # (two members, as their page says; for arrays it gives no size)
            if type(a) is Obj and type(b) is Obj:
                return False
            raise _err("%s of two enumeration arrays is not supported in Sagebrush yet." % name)
        a, b = [_enum_string(1, v) if e else v for v, e in ((a, ea), (b, eb))]
        return _m._fn_tail(name).call(nargout, [a, b] + list(rest))
    return f


ENUM_METHODS = {n: Builtin(f, n, (0, None)) for n, f in [("char", _enum_char), ("string", _enum_string), ("cellstr", _enum_cellstr)]
                + [(n, _enum_strcmp(n)) for n in ("strcmp", "strcmpi", "strncmp", "strncmpi")]
                + [(n, _unsupported(n + " of enumeration members")) for n in (
                    "double", "ismember", "unique", "union", "intersect", "setdiff", "setxor", "sprintf", "fprintf", "num2str")]}


def equal_text(x, y):
    """isequal of an enumeration's member or array x and a value y of no class: text of the same size, the same names"""
    t = _texts(y)
    if t is None:
        return False
    n, shape = _names(1, x)
    return tuple(shape) == tuple(t[1]) and n == t[0]


def equal(a, b):
    """a == b where an operand is of a handle class or an enumeration"""
    cds = [v.cls if type(v) in (Obj, ObjArr) else None for v in (a, b)]
    enum = next((c for c in cds if c is not None and c.enums), None)
    sides = []
    for v, c in zip((a, b), cds):
        if c is not None:
            items, shape = _items(v)
            if enum is not None and c is not enum:
                raise _err("Sagebrush does not compare members of '%s' with a value of class '%s'." % (enum.name, c.name))
            sides.append(([o.aux["enum"] for o in items] if enum is not None else [id(o) for o in items], shape))
        elif enum is not None:
            t = _texts(v)
            if t is None:
                raise _err("Sagebrush does not compare members of '%s' with a value of class '%s'." % (enum.name, _m.class_(v)))
            for n in t[0]:
                _named(enum, n)
            sides.append(t)
        else:
            # (a handle is never equal to a value that is none)
            shape = _m._dims(v)
            sides.append(([None] * _m._prod(shape), tuple(shape)))
    (x, dx), (y, dy) = sides
    if len(x) != 1 and len(y) != 1 and tuple(dx) != tuple(dy):
        raise _err("Arrays have incompatible sizes for this operation.", "MATLAB:sizeDimensionsMustMatch")
    n = max(len(x), len(y)) if x and y else 0
    same = [x[k if len(x) > 1 else 0] == y[k if len(y) > 1 else 0] for k in range(n)]
    return _m._box(_m.np.array(same, dtype=bool).reshape(_m._stored(dy if len(x) == 1 else dx)))


def _enum_class(x, fname):
    cd = _c._class_of(x, fname)
    if cd is None or not cd.enums:
        raise _err("%s: '%s' is not an enumeration class." % (fname, cd.name if cd is not None else _m.class_(x)))
    return cd


@bi("enumeration")
def enumeration_(nargout, x):
    """[m, s] = enumeration(ClassName or object): the members, a column, and their names; without outputs, prints them"""
    if not _defined(x):
        return _elsewhere("enumeration", nargout, x)
    cd = _enum_class(x, "enumeration")
    names = [n for n, _f, a in cd.enums if not _c._true(a, "Hidden")]
    if nargout < 1:
        _m._write("\nEnumeration members for class '%s':\n\n%s\n\n" % (cd.name, "\n".join("    " + n for n in names)))
        return NOVAL
    m = _c.objs(cd, [_m.cp(members(cd)[n]) for n in names], (len(names), 1))
    return m if nargout == 1 else [m, Cell([Char(n) for n in names], (len(names), 1))]


@bs("isenum")
def isenum_(x):
    """isenum(x): whether x is a member, or an array of members, of an enumeration"""
    return type(x) in (Obj, ObjArr) and bool(x.cls.enums)


# ------------------------------------------------------------------ metaclass objects

def _not_here(what):
    def f():
        raise _err("%s is not supported in Sagebrush yet." % what)
    return _c.Lazy(f)


def _column(cls, objs):
    return _c.objs(BUILTIN[cls], objs, (len(objs), 1))


def _access(attrs, *keys):
    level = _c._attr(attrs, *keys) or "public"
    if level[0] in "?{":
        return _not_here("The metaclass property for a list of classes with access")
    return Char(level)


def _meta(cd, kind, name, make):
    """cd's metaclass object for (kind, name), made once, so that == finds two of them the same"""
    o = cd.meta.get((kind, name))
    if o is None:
        _relations()
        o = cd.meta[kind, name] = _c.new(BUILTIN[kind])
        for k in o.props:
            o.props[k] = _not_here("%s's property %s" % (kind, k))
        o.props.update(make(o))
    return o


def class_object(cd):
    """?Name: its matlab.metadata.Class"""
    lazy = _c.Lazy
    return _meta(cd, "matlab.metadata.Class", "", lambda o: {
        "Name": Char(cd.name), "Hidden": _c._true(cd.cattrs, "Hidden"),
        "Sealed": _c._true(cd.cattrs, "Sealed") or bool(cd.enums), "Abstract": cd.abstract, "Enumeration": bool(cd.enums),
        "ConstructOnLoad": _c._true(cd.cattrs, "ConstructOnLoad"),
        "PropertyList": lazy(lambda: _column("matlab.metadata.Property", [_property(cd, p) for p in cd.props + cd.consts + list(cd.abs_props)])),
        "EventList": lazy(lambda: _column("matlab.metadata.Event", [_event_object(cd, e) for e in cd.events])),
        "EnumerationMemberList": lazy(lambda: _column("matlab.metadata.EnumerationMember", [_member_object(cd, m[0]) for m in cd.enums])),
        "SuperclassList": lazy(lambda: _column("matlab.metadata.Class", [class_object(s) for s in cd.supers])),
    } if not cd.builtin else _own_class(cd))


def _own_class(cd):
    """what MathWorks' pages say of one of MATLAB's own classes: its name and _DOCUMENTED"""
    out = {"Name": Char(cd.name)}
    for k, v in _DOCUMENTED.get(cd.name, {}).items():
        out[k] = v if type(v) is bool else _c.Lazy(lambda v=v: _column(*v()))
    return out


def _defining(cd, name, field):
    """the class whose definition declares cd's abstract member (field: abs_methods or abs_props): the nearest one
    that didn't get the declaration from a superclass"""
    a = getattr(cd, field)[name]
    for s in cd.supers:
        if getattr(s, field).get(name) is a:
            return _defining(s, name, field)
    return cd


def _property(cd, name):
    """the matlab.metadata.Property of class cd's property, the defining class's own for an inherited one"""
    o = cd.owner.get(name)
    if o is not None:
        return _property(o, name)
    if name in cd.abs_props:
        cd = _defining(cd, name, "abs_props")
    attrs = cd.attrs.get(name, cd.abs_props.get(name))

    def default():
        if name not in cd.defaults:
            raise _err("The property '%s' of class '%s' has no default value." % (name, cd.name))
        _c._defaults(cd)
        return _m.cp(cd.dvals[name] if name in cd.dvals else cd.cvals[name])

    def make(_o):
        out = {"Name": Char(name), "Dependent": False, "GetMethod": _m._empty_double(), "SetMethod": _m._empty_double(),
               "GetAccess": _access(attrs, "GetAccess", "Access"), "HasDefault": name in cd.defaults,
               "DefaultValue": _c.Lazy(default), "DefiningClass": _c.Lazy(lambda: class_object(cd))}
        for a in ("Constant", "Abstract", "Transient", "Hidden", "GetObservable", "SetObservable", "AbortSet", "NonCopyable", "WeakHandle"):
            out[a] = _c._true(attrs, a)
        if not out["Constant"]:
            out["SetAccess"] = _access(attrs, "SetAccess", "Access")
        return out
    if cd.builtin:
        return _meta(cd, "matlab.metadata.Property", name, lambda _o: {"Name": Char(name)})
    return _meta(cd, "matlab.metadata.Property", name, make)


def _event_object(cd, name):
    o = cd.owner.get(name)
    if o is not None:
        return _event_object(o, name)
    attrs = cd.events[name]
    return _meta(cd, "matlab.metadata.Event", name, lambda _o: {
        "Name": Char(name), "Hidden": _c._true(attrs, "Hidden"), "ListenAccess": _access(attrs, "ListenAccess"),
        "NotifyAccess": _access(attrs, "NotifyAccess"), "DefiningClass": _c.Lazy(lambda: class_object(cd))})


def _member_object(cd, name):
    return _meta(cd, "matlab.metadata.EnumerationMember", name, lambda _o: {"Name": Char(name)})


_RELATED = []


def _relations():
    """?A < ?B, whether A is derived from B, and <=, > and >=, for metaclass objects: the operators see them from the
    first one that is made"""
    if _RELATED:
        return
    kind = BUILTIN["matlab.metadata.Class"]

    def related(name, under):
        old = getattr(_m, name)

        def f(a, b):
            if type(a) is Obj and type(b) is Obj and a.cls is kind and b.cls is kind:
                return under(_of(a), _of(b))
            return old(a, b)
        _RELATED.append(name)
        setattr(_m, name, f)
        kind.methods[name] = (Builtin(lambda nargout, a, b: f(a, b), name), {}, False)
        _m._CDM[name] = True
    related("lt", lambda x, y: x is not y and y in x.mro)
    related("le", lambda x, y: y in x.mro)
    related("gt", lambda x, y: x is not y and x in y.mro)
    related("ge", lambda x, y: x in y.mro)


def _of(meta):
    """the ClassDef a matlab.metadata.Class is of"""
    n = _m._text(meta.props["Name"])
    return BUILTIN.get(n) or _ONLY_META.get(n) or next(c for c in _c._CLASSES.values() if c.meta.get(("matlab.metadata.Class", "")) is meta)


@bs("metaclass__of")
def metaclass_of_(name):
    """?Name, as src/matlab.ts writes it: the metaclass object of the class called Name"""
    n = _m._text(name)
    cd = BUILTIN.get(n) or _ONLY_META.get(n) or _c.find_class(n)
    if cd is None:
        # (a class without a class file, MException: its name alone, for the functions that ask for a class)
        return _m._B["meta.class.fromName"].call(1, [name])
    return class_object(cd)


@bs("metaclass")
def metaclass_(x):
    """metaclass(obj): the matlab.metadata.Class of an object's class"""
    if type(x) is Obj or type(x) is ObjArr:
        return class_object(x.cls)
    raise _err("metaclass of a value of class '%s' is not supported in Sagebrush yet." % _m.class_(x))


def _findprop(nargout, h, name):
    objs = _living(h, "findprop")
    if type(h) is not Obj:
        raise _err("findprop: the first argument must be one object.")
    if not _m._istext(name):
        raise _err("findprop: the property's name must be a character vector or a string scalar.")
    cd, n = objs[0].cls, _m._text(name)
    if n not in cd.attrs:
        return ObjArr(BUILTIN["matlab.metadata.Property"], [], (0, 1))
    return _property(cd, n)


def _findobj(nargout, h, *args):
    """findobj(h, name, value, ...) for metaclass objects: those whose properties isequal the values, all of them; a
    column (the page leaves the shape open). The objects their properties lead to are not searched"""
    objs = _living(h, "findobj")
    if BUILTIN["matlab.metadata.MetaData"] not in h.cls.mro:
        raise _err("findobj is not supported for objects of a class file in Sagebrush yet.")
    if not args or len(args) % 2:
        raise _err("findobj: Sagebrush finds metaclass objects by pairs of a property's name and a value only.")
    for name, value in zip(args[::2], args[1::2]):
        n = _m._text(name) if _m._istext(name) else None
        if n is None or n.startswith("-"):
            raise _err("findobj: Sagebrush finds metaclass objects by pairs of a property's name and a value only.")
        for o in objs:
            if n not in o.props:
                raise _err("findobj: a %s object has no property '%s'." % (o.cls.name, n))
        objs = [o for o in objs if _m._B["isequal"].call(1, [_c.get(o, n, None, True, True), value])]
    return _c.objs(h.cls, objs, (len(objs), 1))


@bi("findprop")
def findprop_(nargout, h, name):
    """findprop(h, name): the matlab.metadata.Property of a handle object's property, empty when it has none of the name"""
    return _findprop(nargout, h, name)


def _list(nargout, names, head):
    if nargout >= 1:
        return Cell([Char(n) for n in names], (len(names), 1))
    if not names:
        raise _err("Sagebrush does not print an empty list of %s: ask for an output." % head.split(" for ")[0].lower())
    _m._write("\n%s:\n\n%s\n\n" % (head, "\n".join("    " + n for n in names)))
    return NOVAL


def _defined(x):
    """whether x is an object of a class file's class, or names one or a class of BUILTIN"""
    return type(x) is Obj or type(x) is ObjArr or _m._istext(x) and (_m._text(x) in BUILTIN or _c.find_class(_m._text(x)) is not None)


def _elsewhere(name, nargout, x):
    """the answer for MATLAB's classes that have no definition here (containers.Map, OnOffSwitchState), or its error"""
    from _matlab_fn import language_introspect
    return getattr(language_introspect, name + "_")(nargout, x)


@bi("superclasses")
def superclasses_(nargout, x):
    """superclasses(ClassName or object): the names of the classes it is derived from"""
    if not _defined(x):
        return _elsewhere("superclasses", nargout, x)
    cd = _c._class_of(x, "superclasses")
    if cd is None:
        raise _err("superclasses of a value of class '%s' is not supported in Sagebrush yet." % _m.class_(x))
    if any(len(c.supers) > 1 for c in cd.mro):
        # (the page doesn't say in which order)
        raise _err("superclasses of a class with several direct superclasses is not supported in Sagebrush yet.")
    return _list(nargout, [c.name for c in cd.mro[1:] if not _c._true(c.cattrs, "Hidden")], "Superclasses for class %s" % cd.name)


@bi("events")
def events_(nargout, x):
    """events(ClassName or object): the names of the events that any code can listen to"""
    if not _defined(x):
        return _elsewhere("events", nargout, x)
    cd = _c._class_of(x, "events")
    if cd is None:
        raise _err("events of a value of class '%s' is not supported in Sagebrush yet." % _m.class_(x))
    names = [e for e, a in cd.events.items() if not _c._true(a, "Hidden") and (_c._attr(a, "ListenAccess") or "public") == "public"]
    return _list(nargout, names, "Events for class %s" % cd.name)


# ------------------------------------------------------------------ display

def blocks(obj):
    """the display of an enumeration's members and of MATLAB's own objects, or None for any class's"""
    cd = obj.cls
    if cd.enums:
        short = cd.name.split(".")[-1]
        if type(obj) is Obj:
            return ["  %s enumeration" % short], ["    " + obj.aux["enum"]]
        names, shape = _names(1, obj)
        if len(shape) > 2 or min(shape) != 1:
            raise _err("Sagebrush does not display an enumeration array that is empty or a matrix yet.")
        # (a column's layout is not confirmed)
        return ["  %s %s enumeration array" % (_m._dimstr(shape), short)], [("    " if shape[0] == 1 else "\n").join(
            ("    " if k == 0 or shape[0] != 1 else "") + n for k, n in enumerate(names))]
    if cd.name.startswith("matlab.metadata."):
        raise _err("Sagebrush does not display a %s object yet: name one of its properties, such as Name." % cd.name)
    return None


# ------------------------------------------------------------------

_h = _class("handle", methods=[("addlistener", _addlistener), ("listener", _listener), ("notify", _notify), ("findprop", _findprop),
                               ("delete", _delete), ("isvalid", _isvalid), ("findobj", _findobj)],
            events=["ObjectBeingDestroyed"])
_h.abstract = True
_h.events["ObjectBeingDestroyed"] = {"NotifyAccess": "private"}
_EMPTY = _m._empty_double
_class("event.EventData", ["handle"], [("Source", _READ, _EMPTY), ("EventName", _READ, lambda: Char(""))])
_class("event.PropertyEvent", ["event.EventData"], [("AffectedObject", _READ, _EMPTY)])
_class("event.listener", ["handle"], _LISTENER_PROPS)
_class("event.proplistener", ["handle"], (("Object", _READ, _EMPTY),) + _LISTENER_PROPS)
# (what every metaclass object has; abstractDetails returns an array of this class when it holds methods and properties)
_class("matlab.metadata.MetaData", ["handle"], [(_p, _READ, _EMPTY) for _p in ("Name", "Description", "DetailedDescription")])
for _n, _ps in (
        ("Class", "Hidden Sealed Abstract Enumeration ConstructOnLoad HandleCompatible "
                  "InferiorClasses Namespace Aliases RestrictsSubclassing PropertyList MethodList EventList EnumerationMemberList "
                  "SuperclassList"),
        ("Property", "GetAccess SetAccess Dependent Constant Abstract Transient Hidden "
                     "GetObservable SetObservable AbortSet NonCopyable WeakHandle PartialMatchPriority GetMethod SetMethod HasDefault "
                     "DefaultValue Validation DefiningClass"),
        ("Event", "Hidden NotifyAccess ListenAccess DefiningClass"),
        ("Method", "Access Static Abstract Sealed Hidden Signature DefiningClass"),
        ("EnumerationMember", "Hidden DefiningClass")):
    _class("matlab.metadata." + _n, ["matlab.metadata.MetaData"], [(_p, _READ, _EMPTY) for _p in _ps.split()])


def _only_meta(name, supers=(), enums=()):
    """one of MATLAB's classes that has a metaclass object here and nothing else yet"""
    cd = _ONLY_META[name] = _c.ClassDef(name, "")
    cd.builtin = True
    cd.supers = [BUILTIN[s] for s in supers]
    cd.handle = bool(supers)
    _c._inherit(cd)
    cd.enums = [(e, None, {}) for e in enums]
    return cd


_ONLY_META = {}
_only_meta("matlab.mixin.Copyable", ["handle"])
_only_meta("matlab.mixin.Heterogeneous")
_only_meta("matlab.lang.OnOffSwitchState", enums=("off", "on"))


def _known(cd, **more):
    def events():
        return "matlab.metadata.Event", [_event_object(cd, e) for e in cd.events]

    def enums():
        return "matlab.metadata.EnumerationMember", [_member_object(cd, m[0]) for m in cd.enums]
    return dict({"Enumeration": bool(cd.enums), "EventList": events, "EnumerationMemberList": enums}, **more)


def _supers(cd):
    return lambda: ("matlab.metadata.Class", [class_object(s) for s in cd.supers])


# (from the pages of the classes, their attributes and members; of Heterogeneous also from the page of
# matlab.metadata.Namespace, which shows its metaclass object. What they don't say is refused when it is read)
_HANDLES = {"Abstract": True, "HandleCompatible": True, "ConstructOnLoad": True, "Sealed": False}
_DOCUMENTED = {
    "handle": _known(_h, **_HANDLES),
    "matlab.mixin.Copyable": _known(_ONLY_META["matlab.mixin.Copyable"], SuperclassList=_supers(_ONLY_META["matlab.mixin.Copyable"]), **_HANDLES),
    "matlab.mixin.Heterogeneous": _known(
        _ONLY_META["matlab.mixin.Heterogeneous"], Abstract=True, HandleCompatible=True, ConstructOnLoad=False, Sealed=False, Hidden=False,
        RestrictsSubclassing=False, SuperclassList=lambda: ("matlab.metadata.Class", []), PropertyList=lambda: ("matlab.metadata.Property", [])),
    "matlab.lang.OnOffSwitchState": _known(_ONLY_META["matlab.lang.OnOffSwitchState"], Abstract=False),
}
for _n in _h.methods:
    _m._CDM[_n] = True
_m._CD_GEN[0] += 1
