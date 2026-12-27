"""dictionary, a map from keys to values that keeps its entries in the order they came, and its functions (after the
documentation pages of each function; what the pages leave open is refused).

An entry is held under a hashable form of its key (_canon), so a look-up takes the same time whatever the number of
entries.  Elements are single MATLAB values and are never changed in place: they are copied on the way out."""

import numpy as np

import _matlab as m
from _matlab import Cell, Char, Str, StrArr, Struct, _err
from _matlab_fn import bi, bs, overload

ARROW = "\u27fc"
_NUMERIC = ("double", "single", "logical") + tuple(m._INTS)
_BY_ELEMENT = ("datetime", "duration", "calendarDuration")
_TYPES = _NUMERIC + ("string", "cell", "struct", "function_handle", "dictionary") + _BY_ELEMENT
_NAN = ("nan",)


def _refuse(what):
    return _err(what + " is not supported in Sagebrush.")


class Dictionary(m.ValueObj):
    """kt and vt: the types of the keys and of the values (None: not configured); d: _canon(key) -> (key, value)"""
    __slots__ = ("kt", "vt", "d")
    mclass = "dictionary"
    shape = (1, 1)
    methods = ("entries", "insert", "isConfigured", "isKey", "keys", "lookup", "numEntries", "remove", "types", "values")

    def __init__(self, kt=None, vt=None, d=None):
        self.kt, self.vt, self.d = kt, vt, {} if d is None else d

    def copy(self):
        return Dictionary(self.kt, self.vt, dict(self.d))

    def configured(self, what):
        if self.kt is None:
            raise _err("%s needs a dictionary whose key and value types are set; this one has none yet." % what)

    def blocks(self):
        # (all of it in the body: disp shows the first line too)
        if self.kt is None:
            return [], ["  dictionary with unset key and value types."], False
        n = len(self.d)
        head = "  dictionary (%s %s %s) with " % (self.kt, ARROW, self.vt)
        if not n:
            return [], [head + "no entries."], False
        ks = [_shown(k) for k, _ in self.d.values()]
        w = max(len(k) for k in ks)
        lines = ["    %s %s %s" % (k.ljust(w), ARROW, _shown(e[1])) for k, e in zip(ks, self.d.values())]
        return [], [head + ("1 entry:" if n == 1 else "%d entries:" % n), "\n".join(lines)], False

    def brief(self, in_cell):
        return "1×1 dictionary" if in_cell else "[1×1 dictionary]"

    def getprop(self, name):
        raise _err("Unrecognized method, property, or field '%s' for class 'dictionary'." % name, "MATLAB:noSuchMethodOrField")

    def setprop(self, name, v):
        raise _err("Unrecognized property '%s' for class 'dictionary'." % name, "MATLAB:noPublicFieldForClass")

    # ---- d(keys), d{keys}

    def paren(self, args):
        return self.look(_one(args))

    def braces(self, args):
        k = _one(args)
        self.configured("A look-up")
        self.cells()
        return [m.cp(v.a[0]) for v in self.found(k)[0]]

    def set_paren(self, args, v):
        return self.put(_one(args), v)

    def set_braces(self, args, v):
        k = _one(args)
        self.configured("An assignment with braces")
        self.cells()
        if len(_elements(k, "key")[0]) != 1:
            raise _refuse("Assigning with braces to several keys of a dictionary at once")
        return self.put(k, Cell([v], (1, 1)))

    def delete(self, args):
        return self.drop(_one(args))

    def empty(self):
        raise _refuse("An array of dictionaries")

    def join(self, vals, dim):
        if any(type(v) is Cell for v in vals):
            return m._cat([Cell([v], (1, 1)) if type(v) is Dictionary else v for v in vals], dim)
        if len(vals) == 1:
            return self.copy()
        raise _refuse("Joining dictionaries into an array (to merge d2 into d1: d1(keys(d2)) = values(d2))")

    def operator(self, name, a, b):
        raise _err("The operation '%s' is not defined for a dictionary." % name, "MATLAB:UndefinedFunction")

    def equal(self, other, nan_equal):
        if type(other) is not Dictionary:
            return False
        if self.kt is None or other.kt is None:
            return self.kt is other.kt
        if (self.kt, self.vt) != (other.kt, other.vt):
            raise _refuse("isequal for dictionaries of different key or value types")
        if self.d.keys() != other.d.keys() or not all(m._isequal2(v, other.d[c][1], nan_equal) for c, (_, v) in self.d.items()):
            return False
        if list(self.d) != list(other.d):
            raise _refuse("isequal for dictionaries with the same entries in a different order")
        return True

    # ---- the work

    def cells(self):
        if self.vt != "cell":
            raise _err("Braces need a dictionary whose values are cells; this one's are of type %s." % self.vt)

    def keyed(self, keys):
        """the keys given, as this dictionary's key type: their hashable forms, themselves, and their size"""
        ks, dims = _elements(_as(keys, self.kt, "key"), "key")
        return [_canon(k) for k in ks], ks, dims

    def found(self, keys, fallback=None):
        cs, _, dims = self.keyed(keys)
        out, other = [], None
        for c in cs:
            e = self.d.get(c)
            if e is not None:
                out.append(e[1])
                continue
            if fallback is None:
                raise _err("Key not found: the dictionary has no entry for %s." % ("this key" if len(cs) == 1 else "one of these keys"))
            if other is None:
                other = _elements(_as(fallback, self.vt, "value"), "value")[0]
                if len(other) != 1:
                    raise _err("FallbackValue must be a scalar.")
            out.append(other[0])
        return out, dims

    def look(self, keys, fallback=None):
        self.configured("A look-up")
        vals, dims = self.found(keys, fallback)
        return _joined(vals, dims, self.vt)

    def put(self, keys, values, overwrite=True):
        """self with the entries added or changed; as it was if there is an error"""
        kt, vt = self.kt, self.vt
        if kt is None:
            keys, values = _text(keys), _text(values)
            kt, vt = _type(keys, "key"), _type(values, "value")
        ks, kd = _elements(_as(keys, kt, "key"), "key")
        vs, vd = _elements(_as(values, vt, "value"), "value")
        if len(vs) == 1:
            vs = vs * len(ks)
        elif tuple(kd) != tuple(vd):
            raise _err("The keys (%s) and the values (%s) must have the same size, unless there is one value for all." % (m._dimstr(kd), m._dimstr(vd)))
        cs = [_canon(k) for k in ks]
        d = self.d
        if not overwrite:
            new = [c for c in cs if c not in d]
            if len(set(new)) != len(new):
                raise _refuse("Inserting a new key twice with Overwrite=false")
            for c, k, v in zip(cs, ks, vs):
                d.setdefault(c, (k, v))
        else:
            for c, k, v in zip(cs, ks, vs):
                e = d.get(c)
                d[c] = (k if e is None else e[0], v)
        self.kt, self.vt = kt, vt
        return self

    def drop(self, keys):
        self.configured("Removing an entry")
        cs = self.keyed(keys)[0]
        if any(c not in self.d for c in cs):
            raise _refuse("Removing a key that the dictionary does not have")
        for c in cs:
            self.d.pop(c, None)
        return self


# ------------------------------------------------------------------ elements


def _one(args):
    if len(args) != 1:
        raise _err("A dictionary takes one array of keys between its parentheses or braces.")
    if args[0] is m.COLON:
        raise _refuse("A colon as the key of a dictionary")
    return args[0]


def _text(v):
    """character vectors are strings in a dictionary"""
    return m.string_(v) if type(v) is Char else v


def _type(v, what):
    """the type of the array v as keys or values"""
    c = "string" if type(v) is Char else m.class_(v)
    if c in _TYPES or type(v) in (m.Obj, m.ObjArr) or isinstance(v, (m.HandleObj, m.HandleArr)):
        return c
    raise _refuse("A dictionary %s of type %s" % (what, c))


def _as(v, cls, what):
    """v converted to a dictionary's key or value type"""
    v = _text(v)
    if type(v) is m.Missing:
        if cls in ("string", "double", "single"):
            return m._missing_as(v, Str("") if cls == "string" else m._convert(0.0, cls))
    else:
        c = _type(v, what)
        if c == cls:
            return v
        if cls == "string" and (c in _NUMERIC or c in _BY_ELEMENT):
            return m.string_(v)
        if cls in _NUMERIC and (c in _NUMERIC or c == "string"):
            return m._convert(v, cls)
    raise _err("Conversion to %s from %s is not possible: the dictionary's %ss are of type %s." % (cls, m.class_(v), what, cls), "MATLAB:invalidConversion")


def _elements(v, what):
    """the elements of v, in column-major order, and its size"""
    t = type(v)
    if t is m.Sparse:
        raise _refuse("A sparse matrix as the %ss of a dictionary" % what)
    v = _text(v)
    t, dims = type(v), m._dims(v)
    if t is StrArr:
        return [Str(s) for s in v.a], dims
    if t is Cell:
        return [Cell([m.cp(e)], (1, 1)) for e in v.a], dims
    if t is np.ndarray:
        if v.dtype == np.float64:
            return v.reshape(-1).tolist(), dims
        return [m._box1(x, v) for x in v.reshape(-1)], dims
    if m._numel(v) == 1 and tuple(dims) == (1, 1):
        return [m.cp(v)], (1, 1)
    return [m.index(v, [float(k + 1)]) for k in range(m._numel(v))], dims


def _joined(vals, dims, cls):
    """the array of type cls and of size dims with the elements vals"""
    if len(vals) == 1:
        return m.cp(vals[0])
    if cls in _NUMERIC:
        if cls == "double":
            a = np.array(vals, dtype=np.complex128 if any(type(x) is complex for x in vals) else np.float64)
        elif not vals:
            a = np.zeros(0, dtype=m._arr(m._convert(0.0, cls)).dtype)
        else:
            a = np.concatenate([m._arr(x).reshape(-1) for x in vals])
        a = a.reshape(m._stored(dims))
        return m._box(a) if cls in ("double", "logical") else m._canon(a)
    if cls == "string":
        return m._strarr([x.s for x in vals], dims)
    if cls == "cell":
        return Cell([m.cp(x.a[0]) for x in vals], dims)
    if not vals:
        raise _refuse("An empty array of type %s out of a dictionary" % cls)
    if cls in ("function_handle", "dictionary"):
        raise _err("Values of type %s cannot be joined into an array: look them up one by one, or use values(d, \"cell\")." % cls)
    return m._B["reshape"].call(1, [m._cat(vals, 1), m._box(np.array([dims], dtype=np.float64).reshape(-1, 1))])


def _shown(v):
    """a key or a value as a line of the display has it"""
    return "{%s}" % m._brief(v.a[0], True) if type(v) is Cell else m._brief(v, False)


def _canon(v):
    """a hashable form of v, equal for two values just when keyMatch says that they match: the same class, size and
    values, any NaN, NaT or missing value matching another"""
    t = type(v)
    if t is float:
        return v if v == v else _NAN
    if t is Str:
        return ("string", v.s)
    if t is Char or m._isnumlike(v):
        if t is m.Sparse:
            raise _refuse("A sparse matrix as a key")
        a = m._arr(v)
        dims = tuple(m._dims(v))
        xs = a.reshape(-1).tolist()
        c = m.class_(v)
        if a.dtype.kind == "c":
            # (one without an imaginary part is the real number)
            xs = [x if x == x else _part(x.real) if x.imag == 0 else (_part(x.real), _part(x.imag)) for x in xs]
        else:
            xs = [_part(x) for x in xs]
        return xs[0] if c == "double" and dims == (1, 1) else (c, dims, tuple(xs))
    if t is StrArr:
        return ("strings", tuple(v.shape), tuple(v.a))
    if t is Cell:
        return ("cell", tuple(v.shape), tuple(_canon(x) for x in v.a))
    if t is Struct:
        fields = sorted(v.fields)
        return ("struct", tuple(v.shape), tuple(fields), tuple(_canon(e[f]) for e in v.a for f in fields))
    if t is m.Missing:
        return ("missing", tuple(v.shape))
    if isinstance(v, m.ValueObj) and v.mclass in ("datetime", "duration") and v.fmt is None and getattr(v, "std", "none") not in ("TAI", "TT"):
        # (an instant, of a datetime with a time zone, isn't the clock time of one without)
        return (v.mclass, tuple(v.shape), tuple(_part(x) for x in v.a.tolist()), getattr(v, "tz", None) is None)
    if isinstance(v, m.HandleObj):
        return _Same(v)
    raise _refuse("A key of type %s%s" % (m.class_(v), " with a format or a time standard of its own" if isinstance(v, m.ValueObj) and v.mclass in ("datetime", "duration") else ""))


def _part(x):
    return x if x == x else _NAN


class _Same:
    """a handle object as a key: it matches itself only, and is kept alive"""
    __slots__ = ("v",)

    def __init__(self, v):
        self.v = v

    def __eq__(self, other):
        return type(other) is _Same and other.v is self.v

    def __hash__(self):
        return id(self.v)

# ------------------------------------------------------------------ functions


def _dict(d, what):
    if type(d) is not Dictionary:
        raise _err("Undefined function '%s' for input arguments of type '%s'." % (what, m.class_(d)), "MATLAB:UndefinedFunction")
    return d


def _option(rest, name, what):
    """the value of the one name-value argument name=value in rest, or None"""
    if not rest:
        return None
    if len(rest) != 2 or not m._istext(rest[0]) or m._text(rest[0]).lower() != name.lower():
        raise _err("%s: the arguments after the first ones must be %s=value." % (what, name))
    return rest[1]


def _format(f, what, known):
    s = m._text(f) if m._istext(f) else None
    if s not in known:
        raise _err("%s: the format must be %s." % (what, " or ".join('"%s"' % k for k in known)))
    return s


@bs("dictionary")
def dictionary_(*args):
    """dictionary(keys, values), dictionary(k1, v1, ..., kN, vN), dictionary: the dictionary of these entries"""
    if not args:
        return Dictionary()
    if len(args) % 2:
        raise _err("dictionary: the keys and the values come in pairs; one is missing.", "MATLAB:minrhs")
    if len(args) == 2:
        return Dictionary().put(args[0], args[1])
    d = Dictionary()
    ks, vs = [_text(a) for a in args[::2]], [_text(a) for a in args[1::2]]
    for what, xs in (("key", ks), ("value", vs)):
        if len({_type(x, what) for x in xs}) > 1:
            raise _refuse("dictionary(k1, v1, k2, v2, ...) with %ss of different types" % what)
        if any(m._numel(x) != 1 for x in xs):
            raise _refuse("dictionary(k1, v1, k2, v2, ...) with a %s that is not a scalar" % what)
    for k, v in zip(ks, vs):
        d.put(k, v)
    return d


@bs("configureDictionary")
def configure_dictionary(keytype, valuetype):
    """configureDictionary(keyType, valueType): a dictionary without entries, its types set"""
    out = []
    for t, what in ((keytype, "key"), (valuetype, "value")):
        if not m._istext(t) or type(t) is Str and t.s is None:
            raise _err("configureDictionary: the %s type must be a string scalar or a character vector." % what)
        c = m._text(t)
        c = "string" if c == "char" else c
        if c not in _TYPES or what == "key" and c in ("function_handle", "dictionary", "calendarDuration"):
            raise _refuse("configureDictionary with the %s type '%s'" % (what, c))
        out.append(c)
    return Dictionary(*out)


@bs("isConfigured")
def is_configured(d):
    """isConfigured(d): whether the types of the keys and of the values are set"""
    return _dict(d, "isConfigured").kt is not None


@bs("numEntries")
def num_entries(d):
    """numEntries(d): the number of entries"""
    return float(len(_dict(d, "numEntries").d))


@bi("types")
def types_(nargout, d):
    """[keyType, valueType] = types(d): the names of the types; missing strings when they are not set"""
    _dict(d, "types")
    r = [Str(d.kt), Str(d.vt)]
    return r if nargout > 1 else r[0]


@bs("lookup", sparse=True)
def lookup_(d, key, *rest):
    """lookup(d, key, FallbackValue=v): the values of the keys, v for those that have none"""
    return _dict(d, "lookup").look(key, _option(rest, "FallbackValue", "lookup"))


@bs("insert", sparse=True)
def insert_(d, key, value, *rest):
    """insert(d, key, value, Overwrite=tf): d with the entries added; those it has are kept when tf is false"""
    _dict(d, "insert")
    tf = _option(rest, "Overwrite", "insert")
    if tf is None:
        tf = True
    elif m._istext(tf) or not m._isnumlike(tf) or m._numel(tf) != 1 or m._scalar(tf) not in (0, 1):
        raise _err("insert: Overwrite must be true or false.")
    else:
        tf = m._scalar(tf) == 1
    return d.copy().put(key, value, tf)


@bs("entries")
def entries_(d, fmt=None):
    """entries(d, format): the entries as a "table", a "struct" array or a "cell" array, a row for each"""
    _dict(d, "entries").configured("entries")
    f = "table" if fmt is None else _format(fmt, "entries", ("table", "struct", "cell"))
    es, n = list(d.d.values()), len(d.d)
    if f == "table":
        if "table" not in m._B:
            raise _refuse("entries(d) as a table (use entries(d, \"struct\") or entries(d, \"cell\"))")
        return m._B["table"].call(1, [_joined([e[k] for e in es], (n, 1), t) for k, t in enumerate((d.kt, d.vt))]
                                  + [Str("VariableNames"), StrArr(["Key", "Value"], (1, 2))])
    if "cell" in (d.kt, d.vt):
        raise _refuse("entries(d, \"%s\") of a dictionary whose keys or values are cells" % f)
    if f == "cell":
        return Cell([m.cp(e[k]) for k in (0, 1) for e in es], (n, 2))
    return Struct([{"Key": m.cp(k), "Value": m.cp(v)} for k, v in es], (n, 1), ["Key", "Value"])


def _listed(d, what, k, cls, rest):
    _dict(d, what).configured(what)
    if len(rest) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    xs = [e[k] for e in d.d.values()]
    if rest:
        _format(rest[0], what, ("cell",))
        if cls == "cell":
            raise _refuse("%s(d, \"cell\") where they are cells already (use %s(d))" % (what, what))
        return Cell([m.cp(x) for x in xs], (len(xs), 1))
    return _joined(xs, (len(xs), 1), cls)


@overload(Dictionary, "keys")
def _keys(nargout, d, *rest):
    return _listed(d, "keys", 0, getattr(d, "kt", None), rest)


@overload(Dictionary, "values")
def _values(nargout, d, *rest):
    return _listed(d, "values", 1, getattr(d, "vt", None), rest)


@overload(Dictionary, "isKey")
def _is_key(nargout, d, *rest):
    _dict(d, "isKey").configured("isKey")
    if len(rest) != 1:
        raise m.missing_arg() if not rest else _err("Too many input arguments.", "MATLAB:TooManyInputs")
    cs, _, dims = d.keyed(rest[0])
    return m._box(np.array([c in d.d for c in cs], dtype=bool).reshape(m._stored(dims)))


@overload(Dictionary, "remove")
def _remove(nargout, d, *rest):
    _dict(d, "remove")
    if len(rest) != 1:
        raise m.missing_arg() if not rest else _err("Too many input arguments.", "MATLAB:TooManyInputs")
    return d.copy().drop(rest[0])


@bs("keyMatch")
def key_match(a, b):
    """keyMatch(A, B): whether A and B have the same class, size and values, NaN matching NaN"""
    return m.class_(a) == m.class_(b) and _canon(a) == _canon(b)


@bs("keyHash")
def key_hash(a):
    """keyHash(A): a uint64 number, the same for values that match; MATLAB's own changes with each session"""
    # (53 bits: Sagebrush's 64-bit integers are exact so far)
    return m._finish(np.array([[float(hash(_canon(a)) & (2 ** 53 - 1))]]), "uint64")
