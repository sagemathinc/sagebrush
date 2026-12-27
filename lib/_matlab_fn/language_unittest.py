"""matlab.unittest for interactive use (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call):
TestCase.forInteractiveUse, its verify, assert, assume and fatalAssert methods, the constraints, comparators,
tolerances and diagnostics.

The rules are those of the documentation pages of the classes; the wording and the layout of the diagnostics are
those MATLAB prints.  A constraint that passes or fails in a way whose diagnostic hasn't been seen is refused by
name (_unseen), never worded by guess.

Layout: a diagnostic is a list of lines.  A title, then conditions (each after "--> ", its further lines
indented by 4), a blank line, then the values, each a label and the value as `format long` shows it.
"""

import io as _io
import sys as _sys

import _matlab as _m
from _matlab import np, _err, Cell, Char, HandleObj, MException, NOVAL, Obj, Sparse, Str, StrArr, Struct, ValueObj
from _matlab_fn import _register, bi

_NS = "matlab.unittest.constraints."


def _unseen(what):
    """the refusal of a failure whose diagnostic is not known: the outcome is certain, its text is not"""
    return _err("%s failed, but its diagnostic is not supported in Sagebrush yet (MATLAB's wording of this case isn't known)."
                % what, "Sagebrush:unittest:diagnostic")


def _refused(what):
    return _err("%s is not supported in Sagebrush yet." % what, "Sagebrush:unittest:unsupported")

# ------------------------------------------------------------------ objects


class _Value(ValueObj):
    """an object of a value class of the framework: 1-by-1, no properties but those of `gets`"""
    __slots__ = ()
    _value_class = False   # (never changed once made: an assignment may share it)
    mclass = "?"
    shape = (1, 1)
    a = np.zeros(1)
    gets = ()
    supers = ()            # (the documented classes above its own)

    def equal(self, other, nan_equal):
        """isequal and isequaln: objects of one class whose data are equal"""
        return type(other) is type(self) and self.mclass == other.mclass and self.same(other)

    def same(self, other):
        """whether the data of two objects of this class are equal"""
        raise _refused("Comparing %s objects" % self.mclass)

    def isa(self, name):
        """isa for another name than the class's own"""
        if name in self.supers:
            return True
        if name.startswith(("matlab.", "meta.")) and name not in _INTERFACES and name not in _CLASS_NAMES:
            raise _refused("Whether a %s object is a %s" % (self.mclass, name))
        return False

    def operator(self, name, a, b):
        """&, | and ~ where the class has them (logic); no other operator"""
        if name in ("and", "or", "not"):
            return self.logic(name, a, b)
        raise _err("Operator '%s' is not supported for operands of type '%s'." % (_m._OPSYM.get(name, name), self.mclass))

    def logic(self, name, a, b):
        raise _err("Operator '%s' is not supported for operands of type '%s'." % (_m._OPSYM[name], self.mclass))

    def copy(self):
        return self

    def _like(self, items, shape):
        if len(items) == 1:
            return self
        raise _refused("An array of %s objects" % self.mclass)

    def convert(self, v):
        raise _refused("Joining %s objects with others" % self.mclass)

    def blocks(self):
        raise _refused("The display of a %s object" % self.mclass)

    def elem_text(self):
        return "1×1 " + self.mclass

    def getprop(self, name):
        if name in self.gets:
            return self.gets[name](self)
        raise _refused("The property or method '%s' of %s" % (name, self.mclass))

    def setprop(self, name, v):
        raise _refused("Setting the property '%s' of %s" % (name, self.mclass))


class _Member(_Value):
    """a member of an enumeration"""
    __slots__ = ("mclass", "name", "nbytes")

    def __init__(self, cls, name):
        self.mclass = cls
        self.name = name
        # (whos shows 0 for a Scope; a Verbosity is a double)
        self.nbytes = 8 if cls.endswith("Verbosity") else 0

    def equal(self, other, nan_equal):
        if self.nbytes and _m._isnumlike(other) or _m._istext(other) or type(other) is StrArr:
            raise _refused("Comparing a member of the enumeration %s with a number or text" % self.mclass)
        return _Value.equal(self, other, nan_equal)

    def same(self, other):
        return self.name == other.name

    def isa(self, name):
        if self.nbytes and (name in _NUMERIC or name in ("numeric", "float", "integer")):
            raise _refused("Whether a member of the enumeration %s is a number" % self.mclass)
        return _Value.isa(self, name)

    def blocks(self):
        return ["  %s enumeration" % self.mclass.split(".")[-1]], ["    " + self.name], True


class MetaClass(_Value):
    """?Name: a class's meta.class object, by its name"""
    __slots__ = ("name",)
    mclass = "matlab.metadata.Class"
    gets = {"Name": lambda self: Char(self.name)}
    supers = ("meta.class", "matlab.metadata.MetaData", "meta.MetaData", "handle")

    def __init__(self, name):
        self.name = name

    def same(self, other):
        return self.name == other.name


@bi("meta.class.fromName", "matlab.metadata.Class.fromName")
def fromname_(nargout, name):
    """meta.class.fromName(name), and ?name: the class of that name, one Sagebrush has"""
    n = _text1(name, "class name")
    from _matlab_fn import language_classes as _lc
    if n in _lc.BUILTIN or _lc._c.find_class(n) is not None:
        return _lc.metaclass_of_(Str(n))
    if not (n in _m._VALUE_CLASSES or n in _m._CLASSES or n in _CLASS_NAMES or _m._path_files().is_class(n)):
        raise _err("Sagebrush has no metaclass object for '%s': no class file defines it." % n)
    return MetaClass(n)


def _text1(v, what):
    if not _m._istext(v) and not (type(v) is StrArr and len(v.a) == 1) or type(v) is Str and v.s is None:
        raise _err("The %s must be a character vector or a string scalar." % what)
    return _m._text(v)


def _is_meta(v):
    return type(v) is MetaClass or type(v) is Obj and v.cls.name == "matlab.metadata.Class"


def _meta_name(v):
    return v.name if type(v) is MetaClass else _m._text(v.props["Name"])


def _class_arg(v):
    return _meta_name(v) if _is_meta(v) else _text1(v, "class name")


def _flag(v, what):
    # (a numeric or logical 1 or 0, of any numeric class)
    x = _m._arr(_full(v)).reshape(-1)[0] if _m._isnumlike(v) and not _m._istext(v) and _m._numel(v) == 1 and not _is_complex(v) else None
    if x is None or x != 0 and x != 1:
        raise _err("The value of '%s' must be true or false, or 1 or 0." % what)
    return bool(x)


def _positive(v, what):
    n = _count(v, what)
    if n < 1:
        raise _err("%s must be positive." % what)
    return n


def _options(args, known, what):
    """trailing name-value arguments as {name: value}; known: {name: check}"""
    out = {}
    if len(args) % 2:
        raise _err("%s: the arguments after the value come in pairs, a name and its value." % what)
    for k in range(0, len(args), 2):
        n = _text1(args[k], "option name")
        full = next((x for x in known if x.lower() == n.lower()), None)
        if full is None:
            raise _err("%s: '%s' is not an option of it." % (what, n))
        out[full] = known[full](args[k + 1], full)
    return out


def _is_complex(v):
    """whether a numeric value is of complex storage, as isreal has it: complex(2, 0) too"""
    return _m._arr(_full(v)).dtype.kind == "c"


def _count(v, what):
    if not _m._isnumlike(v) or _m._istext(v) or _m._numel(v) != 1 or _is_complex(v):
        raise _err("%s must be a real nonnegative integer scalar." % what)
    x = float(_m._arr(_full(v)).reshape(-1)[0])
    if x < 0 or x != x or x in (np.inf, -np.inf) or x != np.floor(x):
        raise _err("%s must be a real nonnegative integer scalar." % what)
    return int(x)

# ------------------------------------------------------------------ the layout of diagnostics


def _indent(lines, n=4):
    return [" " * n + s for s in lines]


def _shown(v):
    """a value as a diagnostic shows it: its display in format long, a blank line between its parts, as lines"""
    n = _m._numel(v)
    if _m._isnumlike(v) and not _m._istext(v) and n >= 50:
        # (a large array is shown by its size and class.  One of 500 elements has been seen so and one of 49 in full:
        # where between them the change is isn't known)
        if n < 500 or type(v) is Sparse:
            raise _unseen("A qualification of an array of %d elements" % n)
        return ["    %s %s" % (_m._dimstr(_m._dims(v)).replace("\u00d7", "x"), _m.class_(v))]
    old = dict(_m._format)
    _m._format["num"], _m._format["spacing"] = "long", "compact"
    try:
        if _m._is_nd(v):
            out = []
            if _m.class_(v) not in ("double", "char"):
                out.append("  %s %s array" % (_m._dimstr(_m._dims(v)), _m.class_(v)))
            for suffix, page in _m._nd_pages(v):
                out.append(suffix + " =")
                out += "\n".join(_m._blocks(page)[1]).split("\n")
            return out
        head, body, _ = _m._blocks(v)
    finally:
        _m._format.clear()
        _m._format.update(old)
    if type(v) is StrArr and head and head[0].endswith(" string"):
        head = [head[0] + " array"]
    return "\n\n".join(list(head) + list(body)).rstrip("\n").split("\n")


def _dispd(v):
    """a value without its header, as disp shows it"""
    if type(v) is Cell and v.a:
        return "\n".join(_m._cell_blocks(v)[1]).split("\n")
    return _shown(v)


def _labelled(label, v):
    """a label and a value: "Actual Value:"; for a character array the label names the class, and its text is as it is"""
    if type(v) is Char:
        if not label.endswith(" Value:"):
            raise _unseen("The qualification")
        label = label[:-len("Value:")] + "char:"
        if v.a.size:
            return [label] + _indent(v.rows())
    return [label] + _shown(v)


def _mat2str(idx):
    """1-based indices as text: 3, or [1 3]"""
    t = " ".join("%d" % i for i in idx)
    return t if len(idx) == 1 else "[%s]" % t


def _cond(first, *more):
    """a condition's lines"""
    return ["--> " + first] + _indent([s for m in more for s in m])


def _sized(label, d):
    return [label] + _shown(np.array([[float(x)] for x in d]))


def _size_text(d):
    return "[%s]" % "  ".join("%d" % x for x in d)


def _diag(title, conds, values=()):
    out = [title]
    for c in conds:
        out += c
    if values:
        if conds:
            out.append("")
        for v in values:
            out += v
    return out


def _wrong_type(v):
    """the condition of a value that is no function handle"""
    return _cond("The value must be an instance of the expected type.",
                 ["", "Actual Class:", "    " + _m.class_(v), "Expected Type:", "    function_handle"])

# ------------------------------------------------------------------ constraints


class Constraint(_Value):
    """a constraint: test(actual) gives (passed, why), why a function giving (conditions, values) of the diagnostic for
    that outcome: called only when the diagnostic is shown.  hide: what of `why` a negated constraint shows"""
    __slots__ = ("kind", "args", "f", "neg")
    supers = (_NS + "BooleanConstraint", _NS + "Constraint")

    def __init__(self, kind, f, neg=None):
        self.kind = kind
        self.args = ()     # (what it was made with, _made)
        self.f = f
        # (neg(actual): the conditions and the values where the value satisfies the constraint and must not)
        self.neg = neg

    @property
    def mclass(self):
        return _NS + self.kind

    @property
    def gets(self):
        return {"satisfiedBy": lambda self: _m.Builtin(lambda nargout, actual: self.test(actual)[0], "satisfiedBy")}

    def same(self, other):
        a, b = self.args, other.args
        if self.kind in ("IsOfClass", "IsInstanceOf"):
            return _class_arg(a[0]) == _class_arg(b[0])
        for k, (x, y) in enumerate(zip(a, b)):
            if _m._isequal2(x, y, True):
                continue
            if k or _m.class_(x) != _m.class_(y):
                break
            return False
        else:
            if len(a) == len(b):
                return True
        # (options in another order, or given with their default values, may be equal properties)
        raise _refused("Comparing %s constraints with different options, or made from values of different classes" % self.kind)

    def test(self, actual):
        return self.f(actual)

    def title(self, ok):
        return "%s %s." % (self.kind, "passed" if ok else "failed")

    def diagnose(self, actual, r=None, title=None):
        """the lines of the diagnostic of actual (r: test's result)"""
        ok, why = r if r is not None else self.test(actual)
        if why is None:
            if ok:
                raise _err("A combined constraint failed, but its diagnostic is not supported in Sagebrush yet (MATLAB's wording of "
                           "its condition %s, which was met, isn't known)." % self.kind, "Sagebrush:unittest:diagnostic")
            raise _unseen(self.title(ok)[:-8])
        conds, values = why()
        return _diag(title or self.title(ok), conds, values)

    def logic(self, op, a, b):
        if op == "not":
            return _Not(a)
        if not isinstance(a, Constraint) or not isinstance(b, Constraint):
            raise _err("A constraint can only be combined with another constraint.")
        for c in (a, b):
            if isinstance(c, _Handle):
                raise _refused("%s with ~, & or |" % c.kind)
        return _Both(op, a, b)


class _Not(Constraint):
    __slots__ = ("inner",)

    def __init__(self, inner):
        # (what a met double negation or combination prints where it must not hold isn't known: no neg)
        Constraint.__init__(self, "NotConstraint", None)
        self.inner = inner

    def same(self, other):
        return _m._isequal2(self.inner, other.inner, True)

    def test(self, actual):
        ok, _ = self.inner.test(actual)
        if ok and self.inner.neg is not None:
            return False, lambda: self.inner.neg(actual)
        return not ok, None

    def title(self, ok):
        return "Negated %s %s." % (self.inner.kind, "passed" if ok else "failed")


class _Both(Constraint):
    """c1 & c2, c1 | c2"""
    __slots__ = ("op", "x", "y")

    def __init__(self, op, x, y):
        Constraint.__init__(self, "AndConstraint" if op == "and" else "OrConstraint", None)
        self.op, self.x, self.y = op, x, y

    def same(self, other):
        return _m._isequal2(self.x, other.x, True) and _m._isequal2(self.y, other.y, True)

    def test(self, actual):
        r, s = self.x.test(actual), self.y.test(actual)
        ok = r[0] and s[0] if self.op == "and" else r[0] or s[0]
        if ok:
            return True, None

        def why():
            bar = lambda c, t: ["     |   " + n for n in c.diagnose(actual, t)]
            return [["--> + [First Condition]:"] + bar(self.x, r) + ["--> " + self.op.upper(), "    + [Second Condition]:"]
                    + bar(self.y, s) + ["    -+---------------------"]], ()
        return False, why


def _value(v, label="Actual Value:"):
    return _labelled(label, v)


def _simple(kind, test, fail, neg=None):
    """a constraint without data: test(v); fail(v) and neg(v) give (conditions, more values), None where not known"""
    def words(g, v):
        r = g(v) if g is not None else None
        if r is None:
            raise _unseen(kind)
        return r[0], [_value(v)] + list(r[1:])
    return Constraint(kind, lambda v: (True, _PASSING[kind](v) if kind in _PASSING else None) if test(v)
                      else (False, lambda: words(fail, v)), (lambda v: words(neg, v)) if neg is not None else None)


def _mask(v, f, what):
    """f of the elements of a numeric array, column-major"""
    if type(v) is Sparse:
        v = _m._sp.full(v)
    if not _m._isnumlike(v):
        raise _unseen(what)
    a = _m._arr(v)
    if a.dtype.kind not in "fc":
        return f(a.astype(np.float64)).reshape(-1)
    return (f(a.real) | f(a.imag) if a.dtype.kind == "c" else f(a)).reshape(-1)


def _where(mask):
    return [int(k) + 1 for k in np.flatnonzero(mask)]


def _missing_mask(v):
    r = _m._B["ismissing"].call(1, [v])
    return _m._arr(r).reshape(-1)


def _scalar(v):
    return _m._numel(v) == 1


def _need_scalar_words(v, one, many):
    return one if _scalar(v) else many


def _size_cond(v):
    return _cond("The value has a size of %s." % _size_text(_m._dims(v)))


def _logical_words(word):
    def fail(v):
        if type(v) is not bool and _m.class_(v) != "logical":
            return ([_cond('The value must be logical. It is of type "%s".' % _m.class_(v))],)
        if not _scalar(v):
            return ([_cond("The value must be scalar. It has a size of %s." % _size_text(_m._dims(v)))],)
        return ([_cond('The value must evaluate to "%s".' % word)],)
    return fail


def _is_logical(v, x):
    if type(v) is Sparse:
        return False if _m.class_(v) != "logical" or not _scalar(v) else bool(_m._arr(_m._sp.full(v)).reshape(-1)[0]) is x
    return type(v) is bool and v is x


def _isreal(v):
    return bool(_m._B["isreal"].call(1, [v]))


def _none_words(one, many):
    """a failure with one wording for a scalar and one for an array (None: not known)"""
    def fail(v):
        t = _need_scalar_words(v, one, many)
        return None if t is None or not _m._numel(v) else ([_cond(t)],)
    return fail


def _index_words(one, many, label, bad):
    """the same with the indices of the elements where bad"""
    def fail(v):
        if _scalar(v):
            return None if one is None else ([_cond(one)],)
        return ([_cond(many, [label, "    " + _mat2str(_where(bad(v)))])],)
    return fail


def _nanmask(v):
    return _mask(v, np.isnan, "HasNaN")


def _infmask(v):
    return _mask(v, np.isinf, "HasInf")


def _notfinite(v):
    return _mask(v, lambda a: ~np.isfinite(a), "IsFinite")


_PASSING = {
    "HasNaN": lambda v: None if _scalar(v) else lambda: (
        [_cond("Indices that have NaN values:", ["    " + _mat2str(_where(_nanmask(v)))])], [_value(v)]),
}

_PLAIN = {
    "IsTrue": (lambda v: _is_logical(v, True), _logical_words("true")),
    "IsFalse": (lambda v: _is_logical(v, False), _logical_words("false")),
    "IsReal": (_isreal, lambda v: ([_cond("The value must be real.")],), lambda v: ([_cond("The value must not be real.")],)),
    "IsSparse": (lambda v: type(v) is Sparse, lambda v: ([_cond("The value must be sparse.")],)),
    "IsScalar": (_scalar, lambda v: ([_cond("The value must be a scalar."), _size_cond(v)],)),
    "IsEmpty": (lambda v: _m._numel(v) == 0, lambda v: ([_cond("The value must be empty."), _size_cond(v)],),
                lambda v: ([_cond("The value must not be empty."), _size_cond(v)],)),
    "IsFinite": (lambda v: not _notfinite(v).any(),
                 _index_words("The value must be finite.", "All elements must be finite-valued.", "Failing indices:", _notfinite)),
    "HasNaN": (lambda v: bool(_nanmask(v).any()), _none_words("The value must be NaN.", "At least one element must be NaN."),
               _index_words(None, "All elements must be non-NaN.", "Failing indices:", _nanmask)),
    "HasInf": (lambda v: bool(_infmask(v).any()), _none_words(None, "At least one element must be Inf or -Inf."),
               _index_words(None, "All elements must be finite or NaN.", "Failing indices:", _infmask)),
    "HasMissing": (lambda v: bool(_missing_mask(v).any()), _none_words(None, "At least one element must be missing."),
                   _index_words(None, "Value must not contain any missing elements.", "Indices with missing values:", _missing_mask)),
    "IsAnything": (lambda v: True, None),
}


def _valid_mask(v):
    if isinstance(v, (MetaClass, _Handle)):
        return np.array([True])
    # (optimoptions' object is a value)
    if isinstance(v, HandleObj) and not isinstance(v, ValueObj) and not getattr(v, "_value_class", False):
        return np.array([bool(getattr(v, "valid", True))])
    if type(v) is _m.HandleArr:
        return np.array([bool(getattr(o, "valid", True)) for o in v.a], dtype=bool)
    return None


def _isvalid(v):
    """IsValid"""
    r = _valid_mask(v)
    if r is not None and r.all():
        return True, None

    def why():
        if r is None:
            raise _unseen("IsValid")
        if len(r) == 1:
            return [_cond("Value must be a valid handle.")], [_value(v)]
        return [_cond("All array elements must be valid handles.",
                      ["Indices of invalid handles:", "    " + _mat2str(_where(~r))])], [_value(v)]
    return False, why


def _is_a(v, name):
    if name in ("numeric", "float", "integer"):
        raise _refused("The class category '%s' in place of a class" % name)
    return bool(_m._B["isa"].call(1, [v, Char(name)]))


def _class_words(first, expected, name):
    return lambda v: lambda: ([_cond(first, ["", "Actual Class:", "    " + _m.class_(v), expected, "    " + name])], [_value(v)])


def _of_class(name):
    w = _class_words("The value's class is incorrect.", "Expected Class:", name)
    return Constraint("IsOfClass", lambda v: (True, None) if _m.class_(v) == name else (False, w(v)))


def _instance_of(name):
    w = _class_words("The value must be an instance of the expected type.", "Expected Type:", name)
    return Constraint("IsInstanceOf", lambda v: (True, None) if _is_a(v, name) else (False, w(v)))


def _length(v):
    d = _m._dims(v)
    return 0 if 0 in d else max(d)


def _counted(kind, get, first, label):
    """HasElementCount and HasLength"""
    def make(n):
        k = _count(n, "The %s of %s" % (label.lower(), kind))

        def test(v):
            got = get(v)
            if got == k:
                return True, None
            return False, lambda: ([_cond(first, ["", "Actual %s:" % label] + _shown(float(got)) + ["Expected %s:" % label] + _shown(float(k)))],
                                   [_value(v)])
        neg = None
        if kind == "HasLength":
            neg = lambda v: ([_cond("The array must not have the specified length.")], [_value(v), ["Prohibited Length:"] + _shown(float(k))])
        return Constraint(kind, test, neg)
    return make


_element_count = _counted("HasElementCount", _m._numel, "The value did not have the correct number of elements.", "Number of Elements")
_has_length = _counted("HasLength", _length, "The array has an incorrect length.", "Length")


def _has_field(name):
    names = _m._strings_of(name) if type(name) in (Str, StrArr, Char) else [_text1(e, "field name") for e in name.a] if type(name) is Cell else None
    if not names or None in names:
        raise _err("HasField: the field name must be text.")

    def test(v):
        have = v.fields if type(v) is Struct else None
        if have is None:
            # (the outcome is certain; its diagnostic isn't known)
            return False, None
        if all(n in have for n in names):
            return True, None

        def why():
            if len(names) > 1:
                raise _unseen("HasField")
            q = lambda fs: ["        '%s'" % f for f in fs]
            return [_cond("The value did not have the expected field.",
                          ["", "Actual Fieldnames:"] + q(have) + ["Expected Fieldname:"] + q(names))], [_value(v)]
        return False, why
    return Constraint("HasField", test)


# (kind: words, the bound's name, whether it is allowed, the operator)
_ORDER = {
    "IsGreaterThan": ("greater than", "minimum", "Exclusive", "gt"),
    "IsGreaterThanOrEqualTo": ("greater than or equal to", "minimum", "Inclusive", "ge"),
    "IsLessThan": ("less than", "maximum", "Exclusive", "lt"),
    "IsLessThanOrEqualTo": ("less than or equal to", "maximum", "Inclusive", "le"),
}


def _ordered(kind, bound):
    """IsGreaterThan and its kin: every element of the actual value, against the bound or its element there"""
    words, name, how, op = _ORDER[kind]
    if not _m._isnumlike(bound) or _m._istext(bound) or _m._arr(_full(bound)).dtype.kind == "c":
        raise _err("%s: the %s value must be real and numeric." % (kind, name))

    def test(v):
        if not _m._isnumlike(v) or _m._istext(v) or _m._arr(_full(v)).dtype.kind == "c":
            raise _unseen(kind)
        x, y = _full(v), _full(bound)
        # (sizes that don't fit each other are the operator's own error)
        r = _m._arr(getattr(_m, op)(x, y)).reshape(-1)
        if r.all():
            return True, None

        def why():
            end = "the %s value" % name
            if not _scalar(y):
                if _m._dims(x) != _m._dims(y):
                    raise _unseen(kind)
                end = "each corresponding element of the %s value array" % name
            if _scalar(x):
                c = _cond("The value must be %s %s." % (words, end))
            else:
                c = _cond("Each element must be %s %s." % (words, end),
                          ["", "Failing Indices:"] + _shown(np.array([[float(k)] for k in _where(~r)])))
            return [c], [_value(v), ["%s Value (%s):" % (name.capitalize(), how)] + _shown(bound)]
        return False, why
    return Constraint(kind, test)


def _full(v):
    return _m._sp.full(v) if type(v) is Sparse else v

# ------------------------------------------------------------------ text


def _one_text(v):
    """the text of a character vector or a string scalar, or None for another value"""
    if type(v) is Str:
        return v.s
    if type(v) is Char and len(_m._dims(v)) == 2 and _m._dims(v)[0] <= 1:
        return v.text()
    return None


def _norm(s, opts):
    if opts.get("IgnoringWhitespace"):
        s = "".join(c for c in s if c not in " \t\n\r\f\v")
    return s.lower() if opts.get("IgnoringCase") else s


_TEXTS = {
    "ContainsSubstring": ("The value does not contain the substring.", "Expected Substring:", lambda s, t: t in s),
    "StartsWithSubstring": ("The value does not start with the supplied prefix.", "Expected Prefix:", lambda s, t: s.startswith(t)),
    "EndsWithSubstring": ("The value does not end with the supplied suffix.", "Expected Suffix:", lambda s, t: s.endswith(t)),
    "IsSubstringOf": ("The value is not found within the superstring.", "Expected Superstring:", lambda s, t: s in t),
}


def _text_constraint(kind, args):
    """ContainsSubstring, StartsWithSubstring, EndsWithSubstring and IsSubstringOf"""
    first, label, f = _TEXTS[kind]
    known = {"IgnoringCase": _flag, "IgnoringWhitespace": _flag}
    if kind in ("ContainsSubstring", "IsSubstringOf"):
        known["WithCount"] = _positive
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    given = args[0]
    t = _text1(given, "text of " + kind)
    opts = _options(args[1:], known, kind)
    u = _norm(t, opts)
    if not u:
        raise _err("%s: the text must have at least one character." % kind)

    def test(v):
        s = _one_text(v)
        if s is None:
            raise _unseen(kind)
        s = _norm(s, opts)
        ok = f(s, u)
        n = opts.get("WithCount")
        if n is not None:
            # (occurrences that don't overlap, as count counts them, empty text at every place too)
            whole, part = (u, s) if kind == "IsSubstringOf" else (s, u)
            ok = whole.count(part) == n
        if ok:
            return True, None

        def why():
            if opts or type(given) is Char or type(v) is Char:
                raise _unseen(kind)
            return [_cond(first)], [_value(v), [label] + _shown(given)]
        return False, why
    return Constraint(kind, test)


def _matches(args):
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    given = args[0]
    p = _text1(given, "expression")
    opts = _options(args[1:], {"IgnoringCase": _flag, "WithCount": _positive}, "Matches")

    def test(v):
        s = _one_text(v)
        if s is None:
            raise _unseen("Matches")
        b = _m._B["regexpi" if opts.get("IgnoringCase") else "regexp"]
        n = _m._numel(b.call(1, [Char(s), Char(p)]))
        ok = n == opts["WithCount"] if "WithCount" in opts else n > 0
        if ok:
            return True, None

        def why():
            if opts or type(given) is Char or type(v) is Char:
                raise _unseen("Matches")
            return [_cond("The value does not match the regular expression.")], [_value(v), ["Regular Expression:"] + _shown(given)]
        return False, why
    return Constraint("Matches", test)

# ------------------------------------------------------------------ tolerances


def _class_values(args, what, floating):
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    out = {}
    for v in args:
        c = _m.class_(v)
        if type(v) is Sparse or not _m._isnumlike(v) or c not in (("double", "single") if floating else _NUMERIC) or _m._arr(v).dtype.kind == "c":
            raise _err("%s: the values must be real, full and %s." % (what, "of class double or single" if floating else "numeric"))
        if c in out:
            raise _err("%s: the values must be of different classes." % what)
        if _m._arr(v).dtype.kind == "f" and np.isnan(_m._arr(v)).any() or (_m._arr(v) < 0).any():
            raise _err("%s: the values must be nonnegative." % what)
        out[c] = v
    return out


_NUMERIC = ("double", "single") + tuple(_m._INTS)


class Tolerance(_Value):
    __slots__ = ()
    supers = (_NS + "Tolerance",)

    def logic(self, op, a, b):
        if op == "not" or not isinstance(a, Tolerance) or not isinstance(b, Tolerance):
            raise _err("A tolerance can only be combined with another tolerance, by & or |.")
        return _BothTolerances(op, a, b)


class _OneTolerance(Tolerance):
    """AbsoluteTolerance and RelativeTolerance: a value for each class it applies to"""
    __slots__ = ("relative", "values")

    def __init__(self, relative, values):
        self.relative = relative
        self.values = values

    def same(self, other):
        return (sorted(self.values) == sorted(other.values)
                and all(_m._isequal2(v, other.values[c], True) for c, v in self.values.items()))

    @property
    def kind(self):
        return "RelativeTolerance" if self.relative else "AbsoluteTolerance"

    @property
    def mclass(self):
        return _NS + self.kind

    def supports(self, cls):
        return cls in self.values

    def fits(self, dims, cls):
        d = _m._dims(self.values[cls])
        if any(x != 1 and x != y for x, y in zip(d, dims)) or len(d) > len(dims):
            raise _err("The size of the %s tolerance must fit the expected value's: each dimension 1 or the same."
                       % ("relative" if self.relative else "absolute"))

    def each(self, dims, cls):
        """the tolerance at each element of a value of these dimensions, column-major"""
        self.fits(dims, cls)
        return np.broadcast_to(_m._arr(self.values[cls]), _m._stored(dims)).reshape(-1)

    def within(self, act, exp, dims, cls):
        """for each element, whether its error is within the tolerance (act, exp: flat arrays of the class)"""
        t = self.each(dims, cls)
        if act.dtype.kind in "iu":
            # (exactly, in Python's integers)
            return np.array([abs(int(x) - int(y)) <= int(z) for x, y, z in zip(act.tolist(), exp.tolist(), t.tolist())], dtype=bool)
        with np.errstate(all="ignore"):
            e = np.abs(exp - act)
            return e <= (t * np.abs(exp) if self.relative else t)

    def words(self, ok):
        return "The error was %swithin %s tolerance." % ("" if ok else "not ", "relative" if self.relative else "absolute")


class _BothTolerances(Tolerance):
    """tol1 & tol2, tol1 | tol2"""
    __slots__ = ("op", "x", "y")

    def __init__(self, op, x, y):
        self.op, self.x, self.y = op, x, y

    def same(self, other):
        return _m._isequal2(self.x, other.x, True) and _m._isequal2(self.y, other.y, True)

    @property
    def kind(self):
        return "AndTolerance" if self.op == "and" else "OrTolerance"

    @property
    def mclass(self):
        return _NS + self.kind

    def supports(self, cls):
        return self.x.supports(cls) or self.y.supports(cls)

    def within(self, act, exp, dims, cls):
        if not (self.x.supports(cls) and self.y.supports(cls)):
            raise _refused("A combined tolerance of which one part has no value of class %s" % cls)
        a, b = self.x.within(act, exp, dims, cls), self.y.within(act, exp, dims, cls)
        return a & b if self.op == "and" else a | b


@bi("matlab.unittest.constraints.AbsoluteTolerance")
def absolutetolerance_(nargout, *values):
    """AbsoluteTolerance(v1, v2, ...): abs(expected - actual) <= v, v the value of the data's class"""
    return _OneTolerance(False, _class_values(values, "AbsoluteTolerance", False))


@bi("matlab.unittest.constraints.RelativeTolerance")
def relativetolerance_(nargout, *values):
    """RelativeTolerance(v1, v2, ...): abs(expected - actual) <= v .* abs(expected), v the value of the data's class"""
    return _OneTolerance(True, _class_values(values, "RelativeTolerance", True))

# ------------------------------------------------------------------ equality


class Comparator(_Value):
    """a comparator: kind "Numeric", "String", ...; inner, the comparators of the elements of a cell array or of a
    structure's fields (None: all of them)"""
    __slots__ = ("kind", "tol", "case", "blanks", "inner", "recursive", "ignored")

    def __init__(self, kind, tol=None, case=False, blanks=False, inner=(), recursive=False, ignored=()):
        self.kind, self.tol, self.case, self.blanks = kind, tol, case, blanks
        self.inner, self.recursive, self.ignored = inner, recursive, ignored

    @property
    def mclass(self):
        return _NS + self.kind + "Comparator"

    def same(self, other):
        a, b = self, other
        return ((a.case, a.blanks, a.recursive) == (b.case, b.blanks, b.recursive) and sorted(a.ignored) == sorted(b.ignored)
                and len(a.inner) == len(b.inner) and all(_m._isequal2(x, y, True) for x, y in zip(a.inner, b.inner))
                and (a.tol is None and b.tol is None or a.tol is not None and b.tol is not None and _m._isequal2(a.tol, b.tol, True)))

    def supports(self, e):
        return self.kind == _kind_of(e) or self.kind == "Object"

    def children(self):
        return self.inner + (self,) if self.recursive else self.inner


def _kind_of(e):
    c = _m.class_(e)
    return ("Numeric" if c in _NUMERIC else "Logical" if c == "logical" else "String" if c in ("char", "string")
            else "Cell" if c == "cell" else "Struct" if c == "struct" else "Object")


def _tolerance(v, what):
    if not isinstance(v, Tolerance):
        raise _err("The value of '%s' must be a tolerance." % what)
    return v


def _names(v, what):
    return tuple([_text1(e, what) for e in v.a] if type(v) is Cell else _m._strings_of(v))


def _comparators(v, what="Using"):
    if not isinstance(v, Comparator):
        raise _err("The value of '%s' must be a comparator." % what)
    return (v,)


def _nested(kind, args):
    """CellComparator and StructComparator"""
    inner = ()
    if args and isinstance(args[0], Comparator):
        inner, args = (args[0],), args[1:]
    known = {"Recursively": _flag}
    if kind == "Struct":
        known["IgnoringFields"] = _names
    o = _options(args, known, kind + "Comparator")
    return Comparator(kind, inner=inner, recursive=o.get("Recursively", False), ignored=o.get("IgnoringFields", ()))


@bi("matlab.unittest.constraints.NumericComparator")
def numericcomparator_(nargout, *args):
    """NumericComparator, NumericComparator(Within=tol)"""
    return Comparator("Numeric", tol=_options(args, {"Within": _tolerance}, "NumericComparator").get("Within"))


@bi("matlab.unittest.constraints.StringComparator")
def stringcomparator_(nargout, *args):
    """StringComparator, with the options IgnoringCase and IgnoringWhitespace"""
    o = _options(args, {"IgnoringCase": _flag, "IgnoringWhitespace": _flag}, "StringComparator")
    return Comparator("String", case=o.get("IgnoringCase", False), blanks=o.get("IgnoringWhitespace", False))


@bi("matlab.unittest.constraints.LogicalComparator")
def logicalcomparator_(nargout):
    """LogicalComparator: logical values of the same size with equal elements"""
    return Comparator("Logical")


@bi("matlab.unittest.constraints.ObjectComparator")
def objectcomparator_(nargout):
    """ObjectComparator: values isequaln finds equal"""
    return Comparator("Object")


@bi("matlab.unittest.constraints.CellComparator")
def cellcomparator_(nargout, *args):
    """CellComparator(comp, Recursively=tf): cell arrays of one size whose elements comp finds equal"""
    return _nested("Cell", args)


@bi("matlab.unittest.constraints.StructComparator")
def structcomparator_(nargout, *args):
    """StructComparator(comp, Recursively=tf, IgnoringFields=names): structures whose fields' values comp finds equal"""
    return _nested("Struct", args)


class _Unequal:
    """the first difference between two values: where (the path from the whole value), the comparator that found it,
    its conditions (a function, called when the diagnostic is shown), and the two values there"""

    def __init__(self, path, kind, conds, a, e):
        self.path, self.kind, self.conds, self.a, self.e = path, kind, conds, a, e


def _g(x, single):
    """a number in a failure table"""
    if x != x:
        return "NaN"
    if x in (np.inf, -np.inf):
        return "Inf" if x > 0 else "-Inf"
    return "%.*g" % (7 if single else 15, x)


_ROWS = 50


def _table(a, e, cls, dims, bad, tol=None):
    """the failure table's condition: a row for each element where bad, the first 50 of them"""
    at = np.flatnonzero(bad)
    if cls not in ("double", "single"):
        raise _unseen("A comparison of values of class %s" % cls)
    title = "Failure table:"
    if len(at) > _ROWS:
        title = "Failure table (First %d out of %d failed indices):" % (_ROWS, len(at))
        at = at[:_ROWS]
    single = cls == "single"
    A, E = a[at], e[at]
    if (A.dtype.kind == "c" or E.dtype.kind == "c") and (E == 0).any():
        raise _unseen("A comparison of a complex number with an expected 0")
    with np.errstate(all="ignore"):
        err = A - E
        cols = [("Actual", A), ("Expected", E), ("Error", err), ("RelativeError", err / E)]
    for t in () if tol is None else (tol,) if isinstance(tol, _OneTolerance) else (tol.x, tol.y):
        cols.append((t.kind, t.each(dims, cls)[at]))
    texts = [(h, _column(v, single)) for h, v in cols]
    if len([d for d in dims if d != 1]) > 1:
        texts.insert(0, ("Subscripts", ["(%s)" % ",".join("%d" % (i + 1) for i in _subscripts(int(k), dims)) for k in at]))
    if len(a) > 1:
        texts.insert(0, ("Index", ["%d" % (k + 1) for k in at]))
    rows = [""] * (len(at) + 3)
    for j, (h, t) in enumerate(texts):
        # (the entries, left-aligned, are one block, centred under the heading or the heading over it)
        b = max(len(x) for x in t)
        w = max(b, len(h))
        for i, x in enumerate([h, "_" * w, ""] + [x.ljust(b) for x in t]):
            pad = (w - len(x)) // 2 if x else 0
            rows[i] += ("    " if j else "") + (" " * pad + x).ljust(w)
    return _cond(title, _indent(rows))


def _column(v, single):
    """a column's numbers as text: complex ones as 1+2i when one of them has an imaginary part"""
    if v.dtype.kind == "c" and v.imag.any():
        return ["%s%s%si" % (_g(float(z.real), single), "" if _g(float(z.imag), single)[0] == "-" else "+", _g(float(z.imag), single)) for z in v]
    return [_g(float(x), single) for x in (v.real if v.dtype.kind == "c" else v)]


def _subscripts(k, dims):
    out = []
    for d in dims:
        out.append(k % d)
        k //= d
    return out


def _numeric_unequal(a, e, tol, top):
    """None where the numeric values are equal, else a function giving the conditions"""
    cls, dims = _m.class_(e), _m._dims(e)
    sparse = type(e) is Sparse
    A, E = _m._arr(_full(a)), _m._arr(_full(e))
    cplx = A.dtype.kind == "c", E.dtype.kind == "c"
    x, y = A.reshape(-1), E.reshape(-1)
    # (NaN equals NaN, in the real and in the imaginary part)
    same = lambda p, q: (p == q) | (np.isnan(p) & np.isnan(q)) if p.dtype.kind == q.dtype.kind == "f" else p == q
    bad = ~(same(x.real, y.real) & same(x.imag, y.imag)) if True in cplx else ~same(x, y)
    differ = bad
    if cplx[0] == cplx[1] and not bad.any():
        return None
    first = _cond('The numeric values are not equal using "isequaln".')
    supported = tol is not None and tol.supports(cls)
    if supported:
        bad = bad & ~tol.within(x, y, dims, cls)
        if not bad.any():
            return None

    def why():
        if cplx[0] != cplx[1] and not supported:
            raise _unseen("A comparison of a real with a complex value")
        if sparse:
            raise _unseen("A comparison of sparse matrices")
        if not supported:
            out = [first]
            if tol is not None:
                out.append(_cond("The tolerance was ignored. The tolerance as specified does not support comparisons of %s values." % cls))
            return out + [_table(x, y, cls, dims, bad)]
        if isinstance(tol, _OneTolerance):
            inner = [_cond(tol.words(False)), _table(x, y, cls, dims, bad, tol)]
            return [first] + (inner if top else [_cond(tol.kind + " failed.", *inner)])
        if tol.op == "or" or not isinstance(tol.x, _OneTolerance) or not isinstance(tol.y, _OneTolerance):
            raise _unseen("A comparison with combined tolerances")
        parts = []
        for t in (tol.x, tol.y):
            ok = bool((t.within(x, y, dims, cls) | ~differ).all())
            parts.append(_cond("%s %s." % (t.kind, "passed" if ok else "failed"), _cond(t.words(ok))))
        return [first, _cond("AndTolerance failed.", *(parts + [_table(x, y, cls, dims, bad, tol)]))]
    return why


def _same_text(a, e, c):
    """whether two texts of the same class and size are equal; c: the comparator, with what it ignores"""
    o = {"IgnoringCase": c.case, "IgnoringWhitespace": c.blanks}
    x, y = ([v.text()] if type(v) is Char else _m._strings_of(v) for v in (a, e))
    return all(s is None and t is None or s is not None and t is not None and _norm(s, o) == _norm(t, o) for s, t in zip(x, y))


def _size_words(a, e):
    return lambda: [_cond("Sizes do not match.", [""] + _sized("Actual size:", _m._dims(a)) + _sized("Expected size:", _m._dims(e)))]


def _class_mismatch(a, e):
    return lambda: [_cond("Classes do not match.", ["", "Actual Class:", "    " + _m.class_(a), "Expected Class:", "    " + _m.class_(e)])]


def _element_paths(v):
    """the path's part for each element of a cell array or a structure array: its index, in a vector"""
    d = v.shape
    if len(v.a) > 1 and len(d) == 2 and 1 in d or len(v.a) == 1:
        return ["%d" % (k + 1) for k in range(len(v.a))]
    return [None] * len(v.a)


def _unequal(a, e, comps, path, top=False):
    """the first difference between a and e by the comparators comps, or None.  top: verifyEqual's own diagnostic, whose
    tolerance has a wording of its own"""
    c = next((x for x in comps if x.supports(e)), None)
    if c is None:
        raise _refused("Comparing a value of class %s with a comparator for others" % _m.class_(e))
    out = lambda conds: _Unequal(path, c.kind + "Comparator", conds, a, e)
    same_class = _m.class_(a) == _m.class_(e)
    # (text without its spaces may have another length: only a character vector's size then differs)
    loose = c.kind == "String" and c.blanks and type(a) is Char and type(e) is Char and _one_text(a) is not None and _one_text(e) is not None
    same_size = _m._dims(a) == _m._dims(e) or loose
    if c.kind == "Object":
        if same_class and _m._isequal2(a, e, True):
            return None

        def obj():
            if not same_class or not same_size:
                raise _unseen("A comparison of objects of different classes or sizes")
            if isinstance(e, _Value) and type(e) is not _Member:
                raise _unseen("A comparison of %s objects" % e.mclass)
            return [_cond('The objects are not equal using "isequaln".')]
        return out(obj)
    if not same_class or not same_size:
        # (of different classes and sizes, the classes are what is reported)
        return out(_size_words(a, e) if same_class else _class_mismatch(a, e))
    if (type(a) is Sparse) != (type(e) is Sparse):
        return out(_sparse_mismatch)
    if c.kind == "Numeric":
        r = _numeric_unequal(a, e, c.tol, top)
        return None if r is None else out(r)
    if c.kind == "Logical":
        if bool((_m._arr(_full(a)) == _m._arr(_full(e))).all()):
            return None
        return out(lambda: [_cond("The logical values are not equal.")])
    if c.kind == "String":
        if _same_text(a, e, c):
            return None

        def text():
            if type(e) is StrArr or c.case or c.blanks:
                raise _unseen("A comparison of string arrays or with text options")
            return [_cond("The character arrays are not equal." if type(e) is Char else "The strings are not equal.")]
        return out(text)
    if c.kind == "Cell":
        kids = c.children()
        for x, y, k in zip(a.a, e.a, _element_paths(e)):
            r = _unequal(x, y, kids, path + ["{%s}" % k if k else None], top)
            if r is not None:
                # (IsEqualTo's own comparators, which hold themselves, compare a cell array of character vectors as text)
                own = any(k is c for k in c.inner) and all(type(x) is Char for x in e.a)
                return out(_text_cells) if own else r
        return None
    # a structure array
    if set(f for f in a.fields if f not in c.ignored) != set(f for f in e.fields if f not in c.ignored):
        def fields():
            less = [f for f in e.fields if f not in a.fields]
            if c.ignored or [f for f in a.fields if f not in e.fields]:
                raise _unseen("A comparison of structures with different fields")
            return [_cond("Structures contain different fields.", _cond("Missing fields in Actual:", ["    '%s'" % f for f in less]))]
        return out(fields)
    for x, y, k in zip(a.a, e.a, _element_paths(e)):
        found = [r for r in (_unequal(x[f], y[f], c.children(), path + ([] if len(e.a) == 1 else [None]) + ["." + f], top)
                             for f in e.fields if f not in c.ignored) if r is not None]
        if found:
            if len(found) > 1 and list(a.fields) != list(e.fields):
                # (which field comes first isn't known)
                found[0].path.append(None)
            return found[0]
    return None


def _sparse_mismatch():
    raise _unseen("A comparison of a sparse with a full matrix")


def _text_cells():
    raise _unseen("A comparison of cell arrays of character vectors")


def _all(o):
    """IsEqualTo's own comparators, recursive in cell arrays and structures, with its options"""
    out = [Comparator("Numeric", tol=o.get("Within")), Comparator("Logical"),
           Comparator("String", case=o.get("IgnoringCase", False), blanks=o.get("IgnoringWhitespace", False))]
    c, s = Comparator("Cell"), Comparator("Struct", ignored=o.get("IgnoringFields", ()))
    out = tuple(out + [c, s, Comparator("Object")])
    c.inner = s.inner = out
    return out


def _equal_to(args, top=False):
    """IsEqualTo(expected, options); top: as verifyEqual, whose diagnostic has the comparator's conditions as its own"""
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    expected = args[0]
    o = _options(args[1:], {"Within": _tolerance, "Using": _comparators, "IgnoringCase": _flag, "IgnoringWhitespace": _flag,
                            "IgnoringFields": _names}, "IsEqualTo")
    if "Using" in o and len(o) > 1:
        raise _refused("IsEqualTo with Using and another option")
    comps = o["Using"] if "Using" in o else _all(o)

    def test(v):
        r = _unequal(v, expected, comps, [], top)
        if r is None:
            return True, None

        def why():
            if None in r.path:
                raise _unseen("A comparison of the elements of a matrix of cells or structures, or of structures with their fields in another order,")
            conds = r.conds()
            pair = [_value(r.a), _value(r.e, "Expected Value:")]
            if top and not r.path:
                return conds, pair
            whole = [_value(v), _value(expected, "Expected Value:")]
            inner = _diag("", conds, pair)[1:]
            if not top:
                inner = _cond(r.kind + " failed.", inner)
            if not r.path:
                return [inner], ()
            return [_cond("Path to failure: <Value>" + "".join(r.path), inner)], whole
        return False, why

    def neg(v):
        if not top or _kind_of(expected) != "Numeric" or type(expected) is Sparse:
            raise _unseen("Negated IsEqualTo")
        return [_cond('The numeric values are equal using "isequaln".')], [_value(v), _value(expected, "Prohibited Value:")]
    return Constraint("IsEqualTo", test, neg)

# ------------------------------------------------------------------ sets


def _member(a, b):
    """for each element of a, column-major, whether b has it"""
    return _m._arr(_m._B["ismember"].call(1, [a, b])).reshape(-1)


def _items(v, what):
    """a set's elements, as arrays with one element"""
    if type(v) is Char and v.a.size:
        raise _unseen(what)
    if type(v) is Cell:
        return [Cell([x], (1, 1)) for x in v.a]
    return [_m.index(v, [float(k + 1)]) for k in range(_m._numel(v))]


_SETS = {"IsSameSetAs": ("set", "Expected Set:"), "IsSubsetOf": ("superset", "Expected Superset:"),
         "IsSupersetOf": ("subset", "Expected Subset:")}


def _set_constraint(kind, args):
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    expected = args[0]
    counting = _options(args[1:], {"RespectingCount": _flag} if kind == "IsSameSetAs" else {}, kind).get("RespectingCount", False)
    word, label = _SETS[kind]

    def test(v):
        same = _m.class_(v) == _m.class_(expected) or _m._B["isobject"].call(1, [v]) or _m._B["isobject"].call(1, [expected])
        extra = missing = ()
        if same:
            if kind != "IsSupersetOf":
                extra = _where(~_member(v, expected))
            if kind != "IsSubsetOf":
                missing = _where(~_member(expected, v))
        counts = None
        if same and not extra and not missing and counting:
            x, y = _items(v, kind), _items(expected, kind)
            n = lambda e, s: sum(1 for t in s if _m._isequal2(e, t, False))
            counts = [(k + 1, e, n(e, x), n(e, y)) for k, e in enumerate(x) if n(e, x) != n(e, y)]
        if same and not extra and not missing and not counts:
            return True, None

        def why():
            values = [_value(v), _labelled(label, expected)]
            if not same:
                return _class_mismatch(v, expected)(), values
            if counts:
                if len(counts) > 1:
                    # (the first is all that has been seen; whether the others follow it isn't known)
                    first = counts[0][1]
                    if any(not _m._isequal2(first, c[1], False) for c in counts[1:]) and type(v) is Cell:
                        raise _unseen(kind)
                k, e, n, m = counts[0]
                return [_cond("The actual value contains at least one element with a different count in the expected set:",
                              _cond("Actual value at index %d does not respect the element count." % k,
                                    [" Value:"] + _dispd(e) + [" Actual Count: %d" % n, " Expected Count: %d" % m]))], values
            out = []
            for idx, of, text in ((extra, v, "The actual value contains %%d element(s) not found in the expected %s:" % word),
                                  (missing, expected, "The actual value is missing %%d element(s) found in the expected %s:" % word)):
                if idx:
                    e = _items(of, kind)
                    if any(_m._isequal2(e[i - 1], e[j - 1], True) for i in idx for j in idx if i < j):
                        raise _unseen(kind + " with a repeated element")
                    out.append(_cond(text % len(idx), *[_cond("Element at index %d:" % i, _dispd(e[i - 1])) for i in idx]))
            return out, values
        return False, why
    return Constraint(kind, test)


def _unique(v):
    """HasUniqueElements: numel(unique(v)) is numel(v)"""
    if _m._numel(_m._B["unique"].call(1, [v])) == _m._numel(v):
        return True, None

    def why():
        n = _m._numel(v)
        _, _, ic = _m._B["unique"].call(3, [v])
        groups = {}
        for k, g in enumerate(_m._arr(ic).reshape(-1).tolist()):
            groups.setdefault(int(g), []).append(k + 1)
        many = [(g, at) for g, at in sorted(groups.items()) if len(at) > 1]
        parts = []
        for _, at in many:
            e = _m.index(v, [float(at[0])])
            shown = _indent([e.text()]) if type(e) is Char else _dispd(e)
            parts.append(_cond("Nonunique element found at indices %s:" % _mat2str(at), _indent(shown)))
        return [_cond("The value contains %d nonunique element(s):" % len(many), *parts)], [_value(v)]
    return False, why

# ------------------------------------------------------------------ functions as values


def _evaluated(f):
    return ["Evaluated Function:"] + _shown(f)


def _returns_true(v):
    if not _m._iscallable(v):
        return False, lambda: ([_wrong_type(v)], [_value(v)])
    r = _m._call(v, [], 1)
    if _is_logical(r, True):
        return True, None

    def why():
        back = _cond("Returned value:", _indent(_shown(r)))
        if _m.class_(r) != "logical":
            first = 'The function handle did not return a logical value. The return value was of type "%s".' % _m.class_(r)
        elif not _scalar(r):
            first = "The function handle did not return a scalar. The return value had a size of %s." % _size_text(_m._dims(r))
        else:
            first = 'The function handle did not evaluate to "true".'
        return [_cond(first), back], [_evaluated(v)]
    return False, why


class _Handle(Constraint):
    """a constraint on a function handle, which can't be negated or combined with & and |; its class is a handle class"""
    __slots__ = ("outputs",)
    supers = (_NS + "Constraint", "handle")

    def isa(self, name):
        if name == _NS + "BooleanConstraint":
            raise _refused("Whether a %s object is a %s" % (self.mclass, name))
        return Constraint.isa(self, name)

    def __init__(self, kind, f):
        Constraint.__init__(self, kind, f)
        # (what the function returned, for verifyError, verifyWarning and verifyWarningFree)
        self.outputs = []

    def logic(self, op, a, b):
        raise _refused("%s with ~, & or |" % self.kind)


def _run(f, nargout):
    """f's outputs, a list of nargout values"""
    r = _m._call(f, [], nargout)
    if nargout <= 1:
        return [] if r is NOVAL or not nargout else [r]
    return list(r)[:nargout]


def _warnings_of(f, nargout, quiet):
    """(outputs, [(identifier, message)]) of f's call; quiet(identifier): whether a warning is not displayed"""
    seen, plain = [], _m.warning_

    def note(msg, ident="", note=False):
        if note:
            return plain(msg, ident, note)
        if _m._warn_enabled(ident):
            seen.append((ident, msg))
            if quiet(ident):
                _m._lastwarn[0], _m._lastwarn[1] = msg, ident
                return
        plain(msg, ident)
    _m.warning_ = note
    try:
        return _run(f, nargout), seen
    finally:
        _m.warning_ = plain


def _no_warnings(args):
    n = _options(args, {"WhenNargoutIs": _count}, "IssuesNoWarnings").get("WhenNargoutIs", 0)

    def test(v):
        if not _m._iscallable(v):
            return False, lambda: ([_wrong_type(v)], [_value(v)])
        c.outputs, seen = _warnings_of(v, n, lambda ident: False)
        if not seen:
            return True, None

        def why():
            if len(seen) > 1 or "\n" in seen[0][1] or not seen[0][0]:
                raise _unseen("IssuesNoWarnings")
            return [_cond("The function issued warnings.",
                          ["", "Warnings Issued:"] + _indent(_cond('Identifier: "%s"' % seen[0][0], ["   Message: " + seen[0][1]])))], [_evaluated(v)]
        return False, why
    c = _Handle("IssuesNoWarnings", test)
    return c


def _trim(ids):
    return [x for k, x in enumerate(ids) if k == 0 or ids[k - 1] != x]


def _issues_warnings(args, own=False):
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    want = list(_names(args[0], "warning identifier"))
    if not want:
        raise _err("IssuesWarnings: at least one identifier is needed.")
    o = _options(args[1:], {"WhenNargoutIs": _count, "RespectingSet": _flag, "RespectingCount": _flag, "RespectingOrder": _flag,
                            "Exactly": _flag}, "IssuesWarnings")

    def profile(ids):
        return _indent([s for i in ids for s in _cond("'%s'" % i)])

    def test(v):
        if not _m._iscallable(v):
            return False, lambda: ([_wrong_type(v)], [_value(v)])
        c.outputs, seen = _warnings_of(v, o.get("WhenNargoutIs", 0), lambda ident: ident in want)
        got = [i for i, _ in seen]
        named = [i for i in got if i in want]
        ok = set(want) <= set(got)
        if o.get("RespectingSet"):
            ok = ok and set(got) == set(want)
        if o.get("RespectingCount"):
            ok = ok and all(named.count(i) == want.count(i) for i in want)
        if o.get("RespectingOrder"):
            ok = ok and _trim(named) == _trim(want)
        if o.get("Exactly"):
            ok = got == want
        if ok:
            return True, None

        def why():
            if any(x for k, x in o.items() if k != "WhenNargoutIs"):
                raise _unseen("IssuesWarnings")
            none = _cond("The function handle did not issue any warnings.")
            if own:
                # (verifyWarning and its kin have words of their own)
                want_ = ["", "Expected Warning(s):"] + profile(want)
                return [none + _indent(want_) if not got else _cond("The function handle did not issue the expected warning(s).",
                                                                    ["", "Actual Warning(s):"] + profile(got) + want_[1:])], [_evaluated(v)]
            wrong = _cond("The function handle did not issue the correct warning(s).",
                          ["", "Missing Warning(s):"] + profile([i for i in want if i not in got]))
            return [_cond("The function handle did not issue a correct warning profile.",
                          ["The expected warning profile ignores:", "  Set", "  Count", "  Order"], wrong if got else none, [""],
                          ["Actual Warning Profile:"] + profile(got) if got else [], ["Expected Warning Profile:"] + profile(want))], [_evaluated(v)]
        return False, why
    c = _Handle("IssuesWarnings", test)
    return c


def _causes(m):
    """the exceptions under m, as its cause property holds them"""
    out = []
    for x in m.cause.a:
        if type(x) is MException:
            out += [x] + _causes(x)
    return out


def _own_error(f, e):
    """whether the anonymous function f is a call of error, which made the error e"""
    return type(f) is _m.Anon and f.text.startswith("@()error(") and not getattr(e, "_mstack", None)


def _throws(args):
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")

    def matcher(x):
        if _is_meta(x):
            return lambda m: _is_a(m, _meta_name(x))
        t = _text1(x, "error identifier")
        return lambda m: m.identifier == t

    def many(v, what):
        if _is_meta(v):
            return [matcher(v)]
        return [matcher(Str(n)) for n in _names(v, what)]

    def name(x):
        return "?" + _meta_name(x) if _is_meta(x) else "'%s'" % _text1(x, "error identifier")
    want = matcher(args[0])
    o = _options(args[1:], {"WhenNargoutIs": _count, "CausedBy": many, "RespectingSet": _flag}, "Throws")
    causes = o.get("CausedBy", [])

    def test(v):
        if not _m._iscallable(v):
            return False, lambda: ([_wrong_type(v)], [_value(v)])
        n = o.get("WhenNargoutIs", 0)
        try:
            c.outputs = _run(v, n)
        except _m.Catchable as e:
            m = _m.caught(e)
            e_ = [e]
            c.outputs = [_m.Missing((1, 1)) for _ in range(n)]
        else:
            return False, lambda: ([_cond("The function did not throw any exception.",
                                          ["", "Expected Exception:", "    " + name(args[0])])], [_evaluated(v)])
        under = _causes(m)
        ok = want(m) and all(any(w(x) for x in under) for w in causes)
        if ok and o.get("RespectingSet"):
            ok = all(any(w(x) for w in causes) for x in under)
        if ok:
            return True, None

        def why():
            if not causes and not under and not _is_meta(args[0]) and m.identifier and _own_error(v, e_[0]):
                # (the report of an error the anonymous function itself makes)
                return [_cond("The function threw the wrong exception.", ["", "Actual Exception:", "    '%s'" % m.identifier,
                                                                          "Expected Exception:", "    " + name(args[0])]),
                        _cond("Actual Error Report:", _indent(["Error using " + _m.func2str_text(v)] + m.message.split("\n")))], [_evaluated(v)]
            raise _err("The qualification failed: the function threw the error '%s' (%s). The diagnostic MATLAB prints for it, with the error's "
                       "report, is not supported in Sagebrush yet." % (m.identifier, m.message), "Sagebrush:unittest:diagnostic")
        return False, why
    c = _Handle("Throws", test)
    return c

# ------------------------------------------------------------------ the constraints by name


def _bare(kind):
    test, *words = _PLAIN[kind]
    return _simple(kind, test, *words)


def _one(args, what):
    if len(args) != 1:
        raise _err("Not enough input arguments." if not args else "Too many input arguments.", "MATLAB:minrhs" if not args else "MATLAB:maxrhs")
    return args[0]


def _none(args):
    if args:
        raise _err("Too many input arguments.", "MATLAB:maxrhs")


def _has_size(args):
    d = _one(args, "size")
    if not _m._isnumlike(d) or _m._istext(d) or _m._numel(d) < 2 or tuple(_m._dims(d)) != (1, _m._numel(d)) or _is_complex(d):
        raise _err("The size of HasSize must be a row vector of real nonnegative integers.")
    want = tuple(_count(float(x), "Each element of the size") for x in _m._farr(d).reshape(-1))
    while len(want) > 2 and want[-1] == 1:
        want = want[:-1]

    def test(v):
        got = tuple(_m._dims(v))
        return (True, None) if got == want else (False, lambda: ([_cond("The value had an incorrect size.",
                                                                       [""] + _sized("Actual Size:", got) + _sized("Expected Size:", want))], [_value(v)]))
    return Constraint("HasSize", test, lambda v: ([_cond("The value must not have the size specified.")],
                                                  [_value(v), _sized("Prohibited Size:", want)]))


def _same_handle(args):
    h = _one(args, "handle")
    if not isinstance(h, HandleObj) and type(h) is not _m.HandleArr:
        raise _err("IsSameHandleAs: the expected value must be a handle object.")

    def test(v):
        if not isinstance(v, HandleObj) and type(v) is not _m.HandleArr:
            return False, None
        if _m._dims(v) != _m._dims(h):
            return False, None
        x, y = _m._handles(v), _m._handles(h)
        if all(p is q for p, q in zip(x, y)):
            return True, None
        first = "Values do not refer to the same handle." if len(x) == 1 else "Some elements in the handle array refer to the wrong handle."
        return False, lambda: ([_cond(first)], [_value(v), _labelled("Expected Handle Object:", h)])
    return Constraint("IsSameHandleAs", test, lambda v: ([_cond("The two handles must not refer to the same handle, or should have different sizes.")],
                                                         [_value(v), _labelled("Prohibited Handle Object:", h)]))


@bi("matlab.unittest.constraints.IsTrue", "matlab.unittest.constraints.IsFalse", "matlab.unittest.constraints.IsReal")
@bi("matlab.unittest.constraints.IsSparse", "matlab.unittest.constraints.IsScalar", "matlab.unittest.constraints.IsEmpty")
@bi("matlab.unittest.constraints.IsFinite", "matlab.unittest.constraints.HasNaN", "matlab.unittest.constraints.HasInf")
@bi("matlab.unittest.constraints.HasMissing", "matlab.unittest.constraints.IsAnything", "matlab.unittest.constraints.IsValid")
@bi("matlab.unittest.constraints.IsOfClass", "matlab.unittest.constraints.IsInstanceOf", "matlab.unittest.constraints.HasField")
@bi("matlab.unittest.constraints.HasElementCount", "matlab.unittest.constraints.HasLength", "matlab.unittest.constraints.HasSize")
@bi("matlab.unittest.constraints.IsGreaterThan", "matlab.unittest.constraints.IsGreaterThanOrEqualTo")
@bi("matlab.unittest.constraints.IsLessThan", "matlab.unittest.constraints.IsLessThanOrEqualTo")
@bi("matlab.unittest.constraints.ContainsSubstring", "matlab.unittest.constraints.IsSubstringOf")
@bi("matlab.unittest.constraints.StartsWithSubstring", "matlab.unittest.constraints.EndsWithSubstring")
@bi("matlab.unittest.constraints.Matches", "matlab.unittest.constraints.IsEqualTo", "matlab.unittest.constraints.HasUniqueElements")
@bi("matlab.unittest.constraints.IsSameSetAs", "matlab.unittest.constraints.IsSubsetOf", "matlab.unittest.constraints.IsSupersetOf")
@bi("matlab.unittest.constraints.ReturnsTrue", "matlab.unittest.constraints.Throws", "matlab.unittest.constraints.IsSameHandleAs")
@bi("matlab.unittest.constraints.IssuesNoWarnings", "matlab.unittest.constraints.IssuesWarnings")
def _constraint(nargout, *args):
    """a constraint of matlab.unittest.constraints, for verifyThat and its kin"""
    raise _refused("This constraint")


def _made(kind, args):
    """the constraint kind(args)"""
    c = _make(kind, args)
    c.args = tuple(args)
    return c


def _make(kind, args):
    if kind in _PLAIN:
        _none(args)
        return _bare(kind)
    if kind in _TEXTS:
        return _text_constraint(kind, args)
    if kind in _SETS:
        return _set_constraint(kind, args)
    if kind in _ORDER:
        return _ordered(kind, _one(args, "bound"))
    return _MAKE[kind](args)


def _nullary(make):
    def g(args):
        _none(args)
        return make()
    return g


_MAKE = {
    "IsValid": _nullary(lambda: Constraint("IsValid", _isvalid)),
    "HasUniqueElements": _nullary(lambda: Constraint("HasUniqueElements", _unique)),
    "ReturnsTrue": _nullary(lambda: _Handle("ReturnsTrue", _returns_true)),
    "IsOfClass": lambda args: _of_class(_class_arg(_one(args, "class"))),
    "IsInstanceOf": lambda args: _instance_of(_class_arg(_one(args, "class"))),
    "HasField": lambda args: _has_field(_one(args, "name")),
    "HasElementCount": lambda args: _element_count(_one(args, "count")),
    "HasLength": lambda args: _has_length(_one(args, "length")),
    "HasSize": _has_size,
    "Matches": _matches,
    "IsEqualTo": _equal_to,
    "IsSameHandleAs": _same_handle,
    "IssuesNoWarnings": _no_warnings,
    "IssuesWarnings": _issues_warnings,
    "Throws": _throws,
}


def _each_name(names, make):
    """registers for each name a function of its own, make(name)"""
    for n in names:
        f = make(n)
        _register((n,), f, (0, None), True)


def _maker(name):
    def g(nargout, *args):
        return _made(name[len(_NS):], args)
    g.__doc__ = "the constraint " + name[len(_NS):]
    return g


_KINDS = tuple(_PLAIN) + tuple(_TEXTS) + tuple(_SETS) + tuple(_ORDER) + tuple(_MAKE)
_each_name([_NS + k for k in _KINDS], _maker)

# ------------------------------------------------------------------ AnyCellOf and its kin


class _Proxy(_Value):
    """AnyCellOf(C), EveryCellOf(C), AnyElementOf(A), EveryElementOf(A): the constraint is applied to each element"""
    __slots__ = ("every", "cells", "value")

    def __init__(self, every, cells, value):
        self.every, self.cells, self.value = every, cells, value

    @property
    def mclass(self):
        return _NS + ("Every" if self.every else "Any") + ("Cell" if self.cells else "Element") + "Of"

    def same(self, other):
        return _m._isequal2(self.value, other.value, True)

    def check(self, c):
        """(passed, the diagnostic's lines, a function)"""
        v = self.value
        items = v.a if self.cells else [_m.index(v, [float(k + 1)]) for k in range(_m._numel(v))]
        if not items:
            raise _refused("%s of an empty array" % self.mclass)
        rs = [c.test(x) for x in items]
        bad = [k for k, r in enumerate(rs) if not r[0]]
        if not bad or not self.every and len(bad) < len(rs):
            return True, None

        def lines():
            unit = "cell" if self.cells else "element"
            k = bad[0]
            inner = c.diagnose(items[k], rs[k])
            if self.every:
                out = ["At least one %s failed." % unit, "", "Failing indices:", "    " + _mat2str([i + 1 for i in bad]),
                       "The first failing %s failed because:" % unit]
            else:
                out = ["All %ss failed. The first %s failed because:" % (unit, unit)]
            return out + _cond(inner[0], inner[1:]) + ["", "Actual Value %sArray:" % ("Cell " if self.cells else "")] + _shown(v)
        return False, lines


def _proxy(every, cells, args):
    v = _one(args, "value")
    if cells and type(v) is not Cell:
        raise _err("The value must be a cell array.")
    return _Proxy(every, cells, v)


@bi("matlab.unittest.constraints.AnyCellOf", sparse=True)
def anycellof_(nargout, *args):
    """AnyCellOf(C): verifyThat's constraint must hold for a cell's content at least"""
    return _proxy(False, True, args)


@bi("matlab.unittest.constraints.EveryCellOf", sparse=True)
def everycellof_(nargout, *args):
    """EveryCellOf(C): verifyThat's constraint must hold for every cell's content"""
    return _proxy(True, True, args)


@bi("matlab.unittest.constraints.AnyElementOf", sparse=True)
def anyelementof_(nargout, *args):
    """AnyElementOf(A): verifyThat's constraint must hold for an element at least"""
    return _proxy(False, False, args)


@bi("matlab.unittest.constraints.EveryElementOf", sparse=True)
def everyelementof_(nargout, *args):
    """EveryElementOf(A): verifyThat's constraint must hold for every element"""
    return _proxy(True, False, args)

# ------------------------------------------------------------------ diagnostics a test gives


class Diagnostic(_Value):
    """a diagnostic of matlab.automation.diagnostics: kind, and its data; several joined are a _Joined"""
    __slots__ = ("kind", "v")

    def __init__(self, kind, v):
        self.kind, self.v = kind, v

    supers = ("matlab.automation.diagnostics.Diagnostic", "matlab.unittest.diagnostics.Diagnostic")

    @property
    def mclass(self):
        return "matlab.automation.diagnostics." + self.kind

    def same(self, other):
        if self.kind == "StringDiagnostic":
            return self.v == other.v
        if self.kind == "Diagnostic":
            return len(self.v) == len(other.v) and all(_m._isequal2(x, y, True) for x, y in zip(self.v, other.v))
        return _m._isequal2(self.v, other.v, True)

    def parts(self):
        return [self]

    def lines(self):
        if self.kind == "StringDiagnostic":
            return self.v.split("\n")
        if self.kind == "DisplayDiagnostic":
            return _shown(self.v)
        # (what the function displays, and nothing it returns)
        old, buf = _sys.stdout, _io.StringIO()
        _sys.stdout = buf
        try:
            _m._call(self.v, [], 0)
        finally:
            _sys.stdout = old
        return buf.getvalue().rstrip("\n").split("\n")


class _Joined(Diagnostic):
    __slots__ = ()

    def __init__(self, parts):
        self.kind, self.v = "Diagnostic", parts

    def parts(self):
        return self.v


def _diagnostics(v, other=False):
    """a diagnostic argument as a list of diagnostics; other: another value is displayed (Diagnostic.join)"""
    if isinstance(v, Diagnostic):
        return v.parts()
    if type(v) is Char:
        return [Diagnostic("StringDiagnostic", "\n".join(v.rows()))] if v.a.size else []
    if type(v) in (Str, StrArr):
        return [Diagnostic("StringDiagnostic", "<missing>" if s is None else s) for s in _m._strings_of(v)]
    if _m._iscallable(v):
        return [Diagnostic("FunctionHandleDiagnostic", v)]
    if other:
        return [Diagnostic("DisplayDiagnostic", v)]
    raise _err("The diagnostic must be text, a function handle or a matlab.automation.diagnostics.Diagnostic.")


@bi("matlab.automation.diagnostics.StringDiagnostic", "matlab.unittest.diagnostics.StringDiagnostic")
def stringdiagnostic_(nargout, *args):
    """StringDiagnostic(text)"""
    return Diagnostic("StringDiagnostic", _text1(_one(args, "text"), "diagnostic text"))


@bi("matlab.automation.diagnostics.DisplayDiagnostic", "matlab.unittest.diagnostics.DisplayDiagnostic", sparse=True)
def displaydiagnostic_(nargout, *args):
    """DisplayDiagnostic(value): the value's display"""
    return Diagnostic("DisplayDiagnostic", _one(args, "value"))


@bi("matlab.automation.diagnostics.FunctionHandleDiagnostic", "matlab.unittest.diagnostics.FunctionHandleDiagnostic")
def functionhandlediagnostic_(nargout, *args):
    """FunctionHandleDiagnostic(f): what f displays when the qualification fails"""
    f = _one(args, "function")
    if not _m._iscallable(f):
        raise _err("The value of a FunctionHandleDiagnostic must be a function handle.")
    return Diagnostic("FunctionHandleDiagnostic", f)


@bi("matlab.automation.diagnostics.Diagnostic.join", "matlab.unittest.diagnostics.Diagnostic.join", sparse=True)
def join_(nargout, *args):
    """Diagnostic.join(d1, d2, ...): the diagnostics together; text, functions and other values are made diagnostics"""
    return _Joined([d for v in args for d in _diagnostics(v, True)])

# ------------------------------------------------------------------ the test case


class TestCase(HandleObj):
    """an interactive test case: each qualification prints its outcome"""
    _mclass = "matlab.unittest.TestCase"

    def isa(self, name):
        return name == "handle" or name in _QUALIFICATIONS

    def mget(self, name):
        if name in _METHODS:
            return _m.Builtin(lambda nargout, *a: _qualify(name, nargout, self, a), name, (0, None))
        raise _refused("The property or method '%s' of matlab.unittest.TestCase" % name)

    def mset(self, name, value):
        raise _refused("Setting the property '%s' of matlab.unittest.TestCase" % name)


@bi("matlab.unittest.TestCase.forInteractiveUse")
def forinteractiveuse_(nargout, *args):
    """matlab.unittest.TestCase.forInteractiveUse: a test case whose qualifications print their outcome"""
    if args:
        raise _refused("forInteractiveUse with a test class")
    return TestCase()


@bi("matlab.unittest.TestCase")
def testcase_(nargout, *args):
    """matlab.unittest.TestCase is the superclass of test classes: only its forInteractiveUse makes an object here"""
    raise _refused("Making a matlab.unittest.TestCase object except by matlab.unittest.TestCase.forInteractiveUse")


def _stack():
    """the lines of the Stack Information: the program file's line of a qualification written at its top level.  Typed
    at the prompt (a notebook's cell, the documentation's layout) it has none, and in a function it is left out: the
    line a function is at isn't known until an error leaves it"""
    path = _m._program_file()
    if not path or _m._doc_layout():
        return []
    f = _sys._getframe(1)
    while f is not None:
        c = f.f_code
        if not c.co_filename.endswith(".py"):
            if c.co_name != "<module>" or _m._os.path.abspath(c.co_filename) != path:
                return []
            line = _m._workspace().get("_L")
            return ["In %s (%s) at %d" % (path, _m._scriptname(), line)] if type(line) is int and line > 0 else []
        f = f.f_back
    return []


def _box(title, lines):
    rule = "-" * len(title)
    return [rule, title, rule] + lines


# (the kinds of qualification: what each prints where it passes and first where it fails, and the message of the error
# with which a failure of all but a verification then stops the program; None: not known, and refused)
_LEVELS = {"verify": ("Verification passed.", "Verification failed.", None),
           "assume": (None, "An assumption was not met.", "Assumption failed."),
           "assert": ("Assertion passed.", "Assertion failed.", "Assertion failed."),
           "fatalAssert": (None, None, None)}


def _report(level, ok, lines, given):
    """prints a qualification's outcome; one that failed with its diagnostics, and all but a verification then stop"""
    passed, failed, stop = _LEVELS[level]
    if (passed if ok else failed) is None:
        raise _err("The %s %s, but what MATLAB prints for that isn't known, so it is not supported in Sagebrush yet." % (
            "assumption" if level == "assume" else "fatal assertion", "holds" if ok else "does not hold"), "Sagebrush:unittest:diagnostic")
    if ok:
        _m._write(passed + "\n")
        return
    out = []
    for d in given:
        out += _box("Test Diagnostic:", d.lines())
    if lines is not None:
        out += _box("Framework Diagnostic:", lines)
    st = _stack()
    if st:
        out += _box("Stack Information:", st)
    _m._write("\n".join([failed] + _indent(out)) + "\n")
    if stop is not None:
        raise _err(stop)


def _split_method(name):
    level = next(k for k in _LEVELS if name.startswith(k))
    return level, name[len(level):]


def _constraint_of(name, args):
    """a method's constraint: (constraint, whether negated, the diagnostics), from the arguments after the actual value"""
    kind, count = _BY[name]
    neg = kind.startswith("~")
    kind = kind.lstrip("~")
    if len(args) < count:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    data, rest = list(args[:count]), list(args[count:])
    if kind == "IsEqualTo" and not neg:
        # (a diagnostic, before or after the options AbsTol and RelTol)
        tol, k, more = {}, 0, []
        while k < len(rest):
            n = _m._text(rest[k]).lower() if _m._istext(rest[k]) and type(rest[k]) is not StrArr and len(rest) > k + 1 else ""
            if n in ("abstol", "reltol"):
                tol[n] = rest[k + 1]
                k += 2
            else:
                more.append(rest[k])
                k += 1
        rest = more
        ts = [_OneTolerance(r, _class_values([tol[n]], t, r)) for n, t, r in (("abstol", "AbsTol", False), ("reltol", "RelTol", True)) if n in tol]
        if ts:
            data += [Str("Within"), ts[0] if len(ts) == 1 else _BothTolerances("or", *ts)]
        c = _equal_to(data, True)
    elif kind == "IsEqualTo":
        c = _equal_to(data, True)
    else:
        c = _made(kind, data)
    if len(rest) > 1:
        raise _err("Too many input arguments.", "MATLAB:maxrhs")
    return c, neg, _diagnostics(rest[0]) if rest else []


# (a method's name without verify, assume, assert or fatalAssert: its constraint, ~ where it must not hold, and how
# many arguments follow the actual value)
_BY = {
    "Class": ("IsOfClass", 1), "Empty": ("IsEmpty", 0), "Equal": ("IsEqualTo", 1), "Error": ("Throws", 1), "False": ("IsFalse", 0),
    "GreaterThan": ("IsGreaterThan", 1), "GreaterThanOrEqual": ("IsGreaterThanOrEqualTo", 1), "InstanceOf": ("IsInstanceOf", 1),
    "Length": ("HasLength", 1), "LessThan": ("IsLessThan", 1), "LessThanOrEqual": ("IsLessThanOrEqualTo", 1),
    "Matches": ("Matches", 1), "NotEmpty": ("~IsEmpty", 0), "NotEqual": ("~IsEqualTo", 1), "NotSameHandle": ("~IsSameHandleAs", 1),
    "NumElements": ("HasElementCount", 1), "ReturnsTrue": ("ReturnsTrue", 0), "SameHandle": ("IsSameHandleAs", 1),
    "Size": ("HasSize", 1), "Substring": ("ContainsSubstring", 1), "True": ("IsTrue", 0), "Warning": ("IssuesWarnings", 1),
    "WarningFree": ("IssuesNoWarnings", 0),
}


def _qualify(name, nargout, case, args):
    """verifyEqual(case, ...) and the other methods"""
    level, which = _split_method(name)
    args = list(args)
    if which == "Fail":
        if len(args) > 1:
            raise _err("Too many input arguments.", "MATLAB:maxrhs")
        _no_outputs(name, nargout)
        _report(level, False, None, _diagnostics(args[0]) if args else [])
        return NOVAL
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    actual = args[0]
    if which == "That":
        _no_outputs(name, nargout)
        if len(args) < 2:
            raise _err("Not enough input arguments.", "MATLAB:minrhs")
        c = args[1]
        if not isinstance(c, Constraint):
            raise _err("%s: the second argument must be a constraint of matlab.unittest.constraints." % name)
        if len(args) > 3:
            raise _err("Too many input arguments.", "MATLAB:maxrhs")
        given = _diagnostics(args[2]) if len(args) == 3 else []
        if isinstance(actual, _Proxy):
            ok, lines = actual.check(c)
            _report(level, ok, None if ok else lines(), given)
            return NOVAL
        r = c.test(actual)
        _report(level, r[0], None if r[0] else c.diagnose(actual, r), given)
        return NOVAL
    if isinstance(actual, _Proxy):
        raise _refused("%s of an actual value for %sThat" % (name, level))
    c, neg, given = _constraint_of(which, args[1:])
    if which in ("Error", "Warning", "WarningFree"):
        # (the function is called for as many outputs as are asked for)
        data = args[1:1 + _BY[which][1]] + [Str("WhenNargoutIs"), float(nargout)]
        c = _issues_warnings(data, True) if which == "Warning" else _made(_BY[which][0], data)
    else:
        _no_outputs(name, nargout)
    r = c.test(actual)
    if neg:
        r = (not r[0], (lambda: c.neg(actual)) if r[0] and c.neg is not None else None)
    if r[0]:
        _report(level, True, None, given)
    else:
        if r[1] is None:
            raise _unseen(name)
        _report(level, False, c.diagnose(actual, r, name + " failed."), given)
    if not nargout:
        return NOVAL
    out = list(c.outputs) + [_m.Missing((1, 1))] * (nargout - len(c.outputs))
    return out[0] if nargout == 1 else out[:nargout]


def _no_outputs(name, nargout):
    if nargout:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")


@bi("verifyThat", "verifyFail", "verifyClass", "verifyEmpty", "verifyEqual", "verifyError", "verifyFalse", "verifyGreaterThan")
@bi("verifyGreaterThanOrEqual", "verifyInstanceOf", "verifyLength", "verifyLessThan", "verifyLessThanOrEqual", "verifyMatches")
@bi("verifyNotEmpty", "verifyNotEqual", "verifyNotSameHandle", "verifyNumElements", "verifyReturnsTrue", "verifySameHandle")
@bi("verifySize", "verifySubstring", "verifyTrue", "verifyWarning", "verifyWarningFree")
@bi("assertThat", "assertFail", "assertClass", "assertEmpty", "assertEqual", "assertError", "assertFalse", "assertGreaterThan")
@bi("assertGreaterThanOrEqual", "assertInstanceOf", "assertLength", "assertLessThan", "assertLessThanOrEqual", "assertMatches")
@bi("assertNotEmpty", "assertNotEqual", "assertNotSameHandle", "assertNumElements", "assertReturnsTrue", "assertSameHandle")
@bi("assertSize", "assertSubstring", "assertTrue", "assertWarning", "assertWarningFree")
@bi("assumeThat", "assumeFail", "assumeClass", "assumeEmpty", "assumeEqual", "assumeError", "assumeFalse", "assumeGreaterThan")
@bi("assumeGreaterThanOrEqual", "assumeInstanceOf", "assumeLength", "assumeLessThan", "assumeLessThanOrEqual", "assumeMatches")
@bi("assumeNotEmpty", "assumeNotEqual", "assumeNotSameHandle", "assumeNumElements", "assumeReturnsTrue", "assumeSameHandle")
@bi("assumeSize", "assumeSubstring", "assumeTrue", "assumeWarning", "assumeWarningFree")
@bi("fatalAssertThat", "fatalAssertFail", "fatalAssertClass", "fatalAssertEmpty", "fatalAssertEqual", "fatalAssertError")
@bi("fatalAssertFalse", "fatalAssertGreaterThan", "fatalAssertGreaterThanOrEqual", "fatalAssertInstanceOf", "fatalAssertLength")
@bi("fatalAssertLessThan", "fatalAssertLessThanOrEqual", "fatalAssertMatches", "fatalAssertNotEmpty", "fatalAssertNotEqual")
@bi("fatalAssertNotSameHandle", "fatalAssertNumElements", "fatalAssertReturnsTrue", "fatalAssertSameHandle", "fatalAssertSize")
@bi("fatalAssertSubstring", "fatalAssertTrue", "fatalAssertWarning", "fatalAssertWarningFree")
def _method(nargout, *args):
    """a qualification method of a test case"""
    raise _refused("This method")


_METHODS = tuple(k + w for k in _LEVELS for w in ("That", "Fail") + tuple(_BY))


def _method_of(name):
    def g(nargout, *args):
        if not args:
            raise _err("Not enough input arguments.", "MATLAB:minrhs")
        if type(args[0]) is not TestCase:
            raise _err("Undefined function '%s' for input arguments of type '%s'." % (name, _m.class_(args[0])), "MATLAB:UndefinedFunction")
        return _qualify(name, nargout, args[0], args[1:])
    g.__doc__ = name + "(testCase, ...), a qualification that prints its outcome"
    return g


_each_name(_METHODS, _method_of)

# ------------------------------------------------------------------ enumerations


@bi("matlab.unittest.Scope", "matlab.automation.Verbosity", "matlab.automation.diagnostics.Diagnostic")
def _class_name(nargout, *args):
    """an enumeration, or the superclass of the diagnostics: named for its members and its static method join"""
    raise _refused("Making an object of this class by its name")


@bi("matlab.unittest.Scope.TestMethod", "matlab.unittest.Scope.TestClass", "matlab.unittest.Scope.SharedTestFixture")
@bi("matlab.automation.Verbosity.None", "matlab.automation.Verbosity.Terse", "matlab.automation.Verbosity.Concise")
@bi("matlab.automation.Verbosity.Detailed", "matlab.automation.Verbosity.Verbose")
def _enumeration(nargout):
    """a member of an enumeration"""
    raise _refused("This enumeration")


def _member_of(name):
    cls, _, member = name.rpartition(".")

    def g(nargout):
        return _Member(cls, member)
    g.__doc__ = "the member %s of the enumeration %s" % (member, cls)
    return g


_each_name(["matlab.unittest.Scope." + n for n in ("TestMethod", "TestClass", "SharedTestFixture")]
           + ["matlab.automation.Verbosity." + n for n in ("None", "Terse", "Concise", "Detailed", "Verbose")], _member_of)

_QUALIFICATIONS = tuple("matlab.unittest.qualifications." + n for n in ("Verifiable", "Assumable", "Assertable", "FatalAssertable"))
# (the documented classes that others are derived from)
_INTERFACES = tuple(_NS + n for n in ("Constraint", "BooleanConstraint", "Tolerance")) + _QUALIFICATIONS + (
    "matlab.automation.diagnostics.Diagnostic", "matlab.unittest.diagnostics.Diagnostic", "meta.class", "matlab.metadata.Class",
    "matlab.metadata.MetaData", "meta.MetaData")
_CLASS_NAMES = _INTERFACES + tuple(_NS + k for k in _KINDS) + ("handle", "matlab.unittest.TestCase", "matlab.unittest.Scope", "matlab.automation.Verbosity")
