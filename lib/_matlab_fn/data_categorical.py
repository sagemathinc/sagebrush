"""Categorical arrays (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

A Categorical holds the names of its categories, in their order, and each element's category as a number: 1 for the first
one, NaN for an undefined element.  So sort, unique, max and the functions that only move elements work on the numbers.
The rules are those of MathWorks' pages of these functions; where the pages leave something open, this file refuses."""

import numpy as np

import _matlab as _m
from _matlab import Cell, Char, Missing, Str, StrArr, ValueObj, _box, _err, _istext, _numel, _stored, _text
from _matlab_fn import bs, overload

NAN = float("nan")
_SYMBOLS = {"eq": "==", "ne": "~=", "lt": "<", "le": "<=", "gt": ">", "ge": ">=", "plus": "+", "minus": "-", "times": ".*",
            "mtimes": "*", "rdivide": "./", "mrdivide": "/", "power": ".^", "mpower": "^", "uminus": "-", "colon": ":"}


class Categorical(ValueObj):
    """a categorical array"""
    __slots__ = ("a", "shape", "cats", "ordinal", "protected")
    mclass = "categorical"
    fill = NAN
    methods = ("addcats", "categories", "countcats", "iscategory", "isordinal", "isprotected", "isundefined", "mergecats",
               "removecats", "renamecats", "reordercats", "setcats")

    def __init__(self, a, shape, cats, ordinal=False, protected=False):
        self.a = np.array(a, dtype=np.float64).reshape(-1)
        self.shape = _m._canon_dims(shape)
        self.cats = list(cats)
        self.ordinal = ordinal
        self.protected = protected or ordinal

    def _like(self, items, shape):
        return Categorical(items, shape, self.cats, self.ordinal, self.protected)

    def _with(self, new, cats):
        """the same elements where category k becomes number new[k - 1] (NaN: undefined) of cats"""
        return Categorical(_mapped(self.a, new), self.shape, cats, self.ordinal, self.protected)

    def copy(self):
        return self._like(self.a, self.shape)

    def codes(self):
        """the elements' numbers as a MATLAB array of doubles"""
        return _box(self.a.reshape(_stored(self.shape)).copy())

    def texts(self, fmt=None):
        if fmt is not None:
            raise _err("A categorical array has no format to convert it with.")
        names = ["<undefined>"] + self.cats
        return [names[k] for k in np.nan_to_num(self.a).astype(np.int64).tolist()]

    def elem_text(self):
        return self.texts()[0]

    def missing(self):
        return np.isnan(self.a)

    def blocks(self):
        d = self.shape
        if not len(self.a):
            return [], ["  %s empty categorical array" % _m._dimstr(d)], True
        if len(d) > 2:
            raise _err("Display of an N-D categorical array is not supported in Sagebrush yet.")
        doc = _m._doc_layout()
        head = "  categorical" if len(self.a) == 1 else "  %s categorical%s" % (_m._dimstr(d), "" if doc else " array")
        return [head], _columns(self.texts(), d, doc), True

    def getprop(self, name):
        raise _err("Unrecognized method, property, or field '%s' for class 'categorical'." % name, "MATLAB:noSuchMethodOrField")

    def setprop(self, name, v):
        self.getprop(name)

    # ---- assignment and joining

    def empty(self):
        return self._like([], (0, 0))

    def set_paren(self, args, v):
        cats = list(self.cats)
        try:
            return self._put(args, v)
        except BaseException:
            # (an assignment that fails adds no categories)
            self.cats = cats
            raise

    def _put(self, args, v):
        a = self._taken(v)
        if len(args) == 1 and type(args[0]) is float and a.size == 1 and 1 <= args[0] <= len(self.a) and args[0] == int(args[0]):
            self.a[int(args[0]) - 1] = a[0]
            return self
        # (as numbers with 0 for undefined, so that the gaps an array grows by are undefined)
        shape = (1, 1) if _istext(v) else _m._dims(v)
        r = _m._assign_paren_any(_box(np.nan_to_num(self.a).reshape(_stored(self.shape))), args,
                                 _box(np.nan_to_num(a).reshape(_stored(shape))))
        flat = _m._farr(r).reshape(-1).copy()
        flat[flat == 0] = NAN
        self.a, self.shape = flat, _m._dims(r)
        return self

    def _taken(self, v):
        """v's elements as numbers of this array's categories, which grow by v's new ones unless they are protected"""
        if type(v) is Missing:
            return np.full(_numel(v), NAN)
        if type(v) is not Categorical:
            if not _is_text(v):
                raise _err("Unable to assign a value of class %s into a categorical array: assign a categorical value, a "
                           "string, or a cell array of character vectors." % _m.class_(v), "MATLAB:invalidConversion")
            v = _of_text(v)
        elif v.ordinal != self.ordinal or v.ordinal and v.cats != self.cats:
            raise _err("Unable to assign between an ordinal categorical array and one that isn't ordinal, or that has other "
                       "categories or another order of them.")
        new = _absent(v.cats, self.cats)
        if new:
            used = set(v.texts())
            if self.protected:
                bad = [n for n in new if n in used]
                if bad:
                    raise _err("Cannot add the new category '%s': the categories of this array are protected. Use addcats "
                               "to add it first." % bad[0])
                new = []
            elif not all(n in used for n in new):
                raise _err("Assigning a categorical value that has new categories without elements is not supported in "
                           "Sagebrush: use removecats on it first.")
            self.cats += new
        return _mapped(v.a, _numbers(v.cats, self.cats))

    def join(self, vals, dim):
        parts, cats, ordinal, protected, late = [], None, None, False, None
        for v in vals:
            if type(v) is Missing:
                parts.append((v, None))
                continue
            if _numel(v) == 0 and type(v) is np.ndarray:
                continue
            text = type(v) is not Categorical
            if text:
                if not _is_text(v) or type(v) is Char and not v.a.size:
                    raise _err("Unable to concatenate a categorical array with an array of class %s." % _m.class_(v))
                parts.append((v, _of_text(v)))
                continue
            if cats is None:
                cats, ordinal = list(v.cats), v.ordinal
                if not ordinal:
                    late = [p for _, p in parts if p is not None]
            elif ordinal != v.ordinal or ordinal and cats != v.cats:
                raise _err("Ordinal categorical arrays can be concatenated only with ordinal ones that have the same "
                           "categories in the same order.")
            protected = protected or v.protected
            parts.append((v, v))
        if late and any(_absent(p.cats, cats) for p in late):
            raise _err("Concatenation of text that is not a category with a categorical array after it is not supported in "
                       "Sagebrush: convert the text with categorical first.")
        first = set(cats)
        for v, p in parts:
            if p is None:
                continue
            new = _absent(p.cats, cats)
            if protected and (new or p is v and set(p.cats) != first):
                raise _err("Categorical arrays with protected categories can be concatenated only if they have the same "
                           "categories%s." % (": '%s' is not one of them" % new[0] if new else ""))
            cats += new
        codes = []
        for v, p in parts:
            if p is None:
                codes.append(_box(np.full(_stored(_m._dims(v)), NAN)))
            else:
                codes.append(p._with(_numbers(p.cats, cats), cats).codes())
        r = _m._cat(codes, dim)
        return Categorical(_m._farr(r), _m._dims(r), cats, ordinal, protected)

    # ---- operators

    def equal(self, other, nan_equal):
        if type(other) is not Categorical:
            if _is_text(other):
                raise _err("isequal of a categorical array and text is not supported in Sagebrush: convert the text with "
                           "categorical first.")
            return False
        if self.shape != other.shape or self.ordinal != other.ordinal or self.ordinal and self.cats != other.cats:
            return False
        a, b, _ = _common(self, other)
        return bool(np.all((a == b) | (np.isnan(a) & np.isnan(b) if nan_equal else False)))

    def operator(self, name, a, b):
        # (missing is an undefined element)
        a, b = (_m._missing_as(x, self) if type(x) is _m.Missing else x for x in (a, b))
        if name == "times" and type(a) is Categorical and type(b) is Categorical:
            return _product(a, b)
        if name not in ("eq", "ne", "lt", "le", "gt", "ge"):
            other = [_m.class_(x) for x in (a if type(a) is tuple else (a, b)) if x is not None and type(x) is not Categorical]
            raise _err("Operator '%s' is not supported for operands of type 'categorical'%s."
                       % (_SYMBOLS.get(name, name), " and '%s'" % other[0] if other and name != "colon" else ""), "MATLAB:UndefinedFunction")
        order = name not in ("eq", "ne")
        if order and not all(x.ordinal for x in (a, b) if type(x) is Categorical):
            raise _err("The operator %s is only for ordinal categorical arrays: compare others with == and ~=." % _SYMBOLS[name])
        sizes = [(1, 1) if _istext(x) else _m._dims(x) for x in (a, b)]
        a, b = _operand(a, order, self), _operand(b, order, self)
        x, y, _ = _common(a, b)
        # (NaN, an undefined element, is unequal to everything, itself too, and neither less nor greater)
        call = {"eq": _m.eq, "ne": _m.ne, "lt": _m.lt, "le": _m.le, "gt": _m.gt, "ge": _m.ge}[name]
        return call(_box(x.reshape(_stored(sizes[0]))), _box(y.reshape(_stored(sizes[1]))))


_m._DATE_CLASSES.append("categorical")


# ---------------------------------------------------------------- helpers

def _columns(texts, d, doc):
    """the display's blocks: each column as wide as its longest text, five spaces before and one after it, and the array
    split where it is wider than the window (where exactly is Sagebrush's rule)"""
    rows, cols = d[0], d[1]
    col = [texts[j * rows:(j + 1) * rows] for j in range(cols)]
    w = [max(len(t) for t in c) if cols > 1 else 0 for c in col]
    out, j0 = [], 0
    while j0 < cols:
        j1, tot = j0, 0
        while j1 < cols and (j1 == j0 or doc or tot + w[j1] + 6 <= _m._WIDTH - 1):
            tot += w[j1] + 6
            j1 += 1
        if j1 - j0 < cols:
            out.append("  Column %d" % (j0 + 1) if j1 - j0 == 1 else "  Columns %d through %d" % (j0 + 1, j1))
        out.append("\n".join("".join("     %s " % col[j][i].ljust(w[j]) for j in range(j0, j1)) for i in range(rows)))
        j0 = j1
    return out


def _mapped(a, new):
    """the numbers a with k replaced by new[k - 1]"""
    return np.array([NAN] + list(new), dtype=np.float64)[np.nan_to_num(a).astype(np.int64)]


def _numbers(names, cats):
    """each name's place among cats, NaN for one that is not there"""
    at = {n: float(k + 1) for k, n in enumerate(cats)}
    return [at.get(n, NAN) for n in names]


def _absent(names, cats):
    have = set(cats)
    return [n for n in names if n not in have]


def _common(a, b):
    """the numbers of two categorical arrays by one list of names, a's and then b's others, and that list"""
    cats = a.cats + _absent(b.cats, a.cats)
    return a.a, _mapped(b.a, _numbers(b.cats, cats)), cats


def _is_text(v):
    t = type(v)
    return t is Str or t is StrArr or t is Char and _m._dims(v)[0] <= 1 and len(_m._dims(v)) == 2 or \
        t is Cell and all(_istext(e) and (type(e) is Str or _m._dims(e)[0] <= 1) for e in v.a)


def _raw(v):
    """the texts of v, an element each (None: a missing string), without the spaces around them, as categorical's page says"""
    if type(v) is Cell:
        s = [_text(e) for e in v.a]
    elif type(v) is Char:
        s = [v.text()]
    else:
        s = _m._strings_of(v)
    return [None if x is None else x.strip(" ") for x in s]


def _of_text(v):
    """text as categorical converts it: sorted categories; a missing or empty text is undefined"""
    s = _raw(v)
    cats = sorted(set(x for x in s if x))
    return Categorical(_numbers(s, cats), (1, 1) if type(v) is Char else _m._dims(v), cats)


def _names(v, f, unique=True):
    """category names given to the function f"""
    if not _is_text(v):
        raise _err("%s: category names must be a string array or a cell array of character vectors." % f)
    out = [_text(e) for e in v.a] if type(v) is Cell else [v.text()] if type(v) is Char else _m._strings_of(v)
    for n in out:
        if not n:
            raise _err("%s: a category name cannot be empty or missing." % f)
        if n != n.strip():
            raise _err("%s: a category name with space around it ('%s') is not supported in Sagebrush." % (f, n))
    if unique and len(set(out)) != len(out):
        raise _err("%s: category names must be unique." % f)
    return out


def _known(names, A, f):
    bad = _absent(names, A.cats)
    if bad:
        raise _err("%s: '%s' is not a category of the array." % (f, bad[0]))
    return names


def _need(A, f):
    if type(A) is not Categorical:
        raise _err("%s: the first input must be a categorical array, not %s." % (f, _m.class_(A)), "MATLAB:UndefinedFunction")
    return A


def _operand(x, order, me):
    """an operand of a comparison as a categorical array"""
    c = x
    if type(x) is not Categorical:
        if not _is_text(x):
            raise _err("A categorical array can be compared only with a categorical array, a string array, a character vector "
                       "or a cell array of character vectors, not with %s." % _m.class_(x))
        c = _of_text(x)
        if order:
            _known(c.cats, me, "comparison of an ordinal categorical array")
        c.a, c.cats = _mapped(c.a, _numbers(c.cats, me.cats + _absent(c.cats, me.cats))), me.cats + _absent(c.cats, me.cats)
    elif c.ordinal != me.ordinal or c.ordinal and c.cats != me.cats:
        raise _err("Ordinal categorical arrays can be compared only with ordinal ones that have the same categories in the "
                   "same order.")
    return c


def _product(a, b):
    """a.*b: the pairs of categories, the first array's varying slowest; ordinal only if both are"""
    cats = ["%s %s" % (p, q) for p in a.cats for q in b.cats]
    if len(set(cats)) != len(cats):
        raise _err("The names of the combined categories are not unique: rename the categories first.")
    r = _m.plus(_m.times(_m.minus(a.codes(), 1.0), float(len(b.cats))), b.codes())
    return Categorical(_m._farr(r), _m._dims(r), cats, a.ordinal and b.ordinal)


# ---------------------------------------------------------------- categorical

def _flag(v, name):
    if not (type(v) is bool or type(v) is float and v in (0.0, 1.0)):
        raise _err("categorical: %s must be true or false." % name)
    return bool(v)


def _number_name(v, kind):
    """a number's category name.  The page fixes five significant digits by its examples, but not the format of numbers
    where %.5g and num2str differ: those need names given"""
    if kind == "b":
        return "true" if v else "false"  # (as string names them; categorical's page doesn't show it)
    if kind in "iu":
        return str(int(v))
    five, full = "%.5g" % v, _text(_m.num2str_(float(v)))
    if v in (float("inf"), float("-inf")):
        return full
    if five != full:
        raise _err("categorical: the default category name of %s is not supported in Sagebrush: give the names, "
                   "categorical(A, valueset, catnames)." % full)
    return full


def _kind(A):
    """what kind of values A has for categorical, and these in column order"""
    t = type(A)
    if t is Categorical:
        return "text", [None if g else s for s, g in zip(A.texts(), A.missing().tolist())]
    if t is Missing:
        return "missing", [None] * _numel(A)
    if t is Char:
        raise _err("categorical: a character array is not supported in Sagebrush: give a string array or a cell array of "
                   "character vectors.")
    if t in (Str, StrArr, Cell):
        if not _is_text(A):
            raise _err("categorical: a cell array must hold character vectors only.")
        return "text", _raw(A)
    if isinstance(A, ValueObj) and A.mclass in ("datetime", "duration"):
        return A.mclass, A.a
    if _m._isnumlike(A):
        a = _m._arr(A)
        if a.dtype.kind == "c":
            raise _err("categorical: complex values are not supported.")
        return "number", a.reshape(-1)
    raise _err("categorical: values of class %s are not supported in Sagebrush." % _m.class_(A))


def _with_names(values, kind, vals, names, f="categorical"):
    """(numbers, categories): each element's place by the value set vals, whose values have the names; values of one name
    are one category"""
    cats = list(dict.fromkeys(names))
    to = _numbers(names, cats)
    if kind == "text":
        at = dict(zip(vals, to))
        return [at.get(v, NAN) for v in values], cats
    x, s = np.asarray(values, dtype=np.float64), np.asarray(vals, dtype=np.float64)
    out = np.full(x.size, NAN)
    if s.size and x.size:
        gone = np.isnan(s)
        if gone.any():
            out[np.isnan(x)] = to[int(np.nonzero(gone)[0][0])]
        order = np.argsort(s)
        s, t = s[order], np.array(to)[order]
        s, t = s[~np.isnan(s)], t[~np.isnan(s)]
        if s.size:
            k = np.minimum(np.searchsorted(s, x), s.size - 1)
            hit = s[k] == x
            out[hit] = t[k[hit]]
    return out, cats


@bs("categorical")
def categorical_(A, *args):
    """categorical(A), categorical(A, valueset), categorical(A, valueset, catnames), with Ordinal and Protected"""
    pos, opts = list(args), {}
    k = 0
    while k < len(pos):
        if _istext(pos[k]) and _text(pos[k]) and _text(pos[k]).lower() in ("ordinal", "protected") and (len(pos) - k) % 2 == 0:
            for i in range(k, len(pos), 2):
                name = _text(pos[i]).lower() if _istext(pos[i]) else ""
                if name not in ("ordinal", "protected"):
                    raise _err("categorical: the options are Ordinal and Protected.")
                opts[name] = _flag(pos[i + 1], "Ordinal" if name == "ordinal" else "Protected")
            del pos[k:]
        k += 1
    if len(pos) > 2:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    was = A if type(A) is Categorical else None
    ordinal = opts.get("ordinal", was.ordinal if was else False)
    protected = opts.get("protected", True if ordinal else was.protected if was else False)
    if ordinal and not protected:
        raise _err("categorical: the categories of an ordinal categorical array are always protected.")
    shape = _m._dims(A)
    if was and not pos:
        # (its categories stay, those without elements too)
        return Categorical(A.a, shape, A.cats, ordinal, protected)
    kind, values = _kind(A)
    if not pos:
        if kind == "missing":
            return Categorical(values and [NAN] * len(values), shape, [], ordinal, protected)
        if kind == "text":
            vals = sorted(set(v for v in values if v))
            names = vals
        else:
            vals = np.unique(values[~np.isnan(values)]) if values.dtype.kind == "f" else np.unique(values)
            names = _default_names(vals, kind)
    else:
        vkind, vals = _kind(pos[0])
        if len(values) and kind != vkind and kind != "missing" and vkind != "missing":
            raise _err("categorical: the value set must have the class of the input array.")
        if kind == vkind == "datetime":
            A.convert(pos[0])  # (it refuses a zone beside none, and another time standard)
        if kind == "missing" or not len(values):
            kind = vkind if vkind != "missing" else "text"
            values = [None] * len(values) if kind == "text" else np.full(len(values), NAN)
        if vkind == "missing" and kind != "text":
            vals = np.full(len(vals), NAN)
        if kind == "text":
            twice = len(set(vals)) != len(vals)
        else:
            f = np.asarray(vals, dtype=np.float64)
            twice = np.unique(f[~np.isnan(f)]).size + int(np.isnan(f).sum() > 0) != f.size
        if twice:
            raise _err("categorical: the values of the value set must be unique.")
        if len(pos) > 1:
            names = _names(pos[1], "categorical", False)
            if len(names) != len(vals):
                raise _err("categorical: the number of category names must equal the number of values in the value set.")
        elif kind == "text":
            if not all(vals):
                raise _err("categorical: a missing or empty value in the value set needs a category name.")
            names = vals
        else:
            if vals.dtype.kind == "f" and np.isnan(vals).any():
                raise _err("categorical: a missing value in the value set needs a category name.")
            names = _default_names(vals, kind)
    a, cats = _with_names(values, kind, vals, names)
    return Categorical(a, shape, cats, ordinal, protected)


def _default_names(vals, kind):
    if kind != "number":
        if len(vals):
            raise _err("categorical: default category names of %s values are not supported in Sagebrush: give the names, "
                       "categorical(A, valueset, catnames)." % kind)
        return []
    names = [_number_name(v, vals.dtype.kind) for v in vals.tolist()]
    if len(set(names)) != len(names):
        raise _err("Unable to create default category names: some values are too close together. Give the names, "
                   "categorical(A, valueset, catnames).")
    return names


# ---------------------------------------------------------------- questions

@bs("iscategorical")
def iscategorical_(A):
    """whether A is a categorical array"""
    return type(A) is Categorical


@bs("isordinal")
def isordinal_(A):
    """whether A is an ordinal categorical array"""
    return type(A) is Categorical and A.ordinal


@bs("isprotected")
def isprotected_(A):
    """whether the categories of the categorical array A are protected"""
    return _need(A, "isprotected").protected


@bs("isundefined")
def isundefined_(A):
    """where the categorical array A has no category"""
    return _box(_need(A, "isundefined").missing().reshape(_stored(A.shape)))


@bs("iscategory")
def iscategory_(A, names):
    """for each name whether it is a category of A"""
    _need(A, "iscategory")
    if not _is_text(names):
        raise _err("iscategory: the names must be a string array, a character vector or a cell array of character vectors.")
    have = set(A.cats)
    shape = (1, 1) if type(names) is Char else _m._dims(names)
    return _box(np.array([n in have for n in _raw(names)], dtype=bool).reshape(_stored(shape)))


@bs("categories")
def categories_(A, *opt):
    """the names of A's categories, in their order, as a column"""
    _need(A, "categories")
    kind = "cellstr"
    if opt:
        if len(opt) != 2 or not all(_istext(x) for x in opt) or _text(opt[0]).lower() != "outputtype":
            raise _err("categories: the only option is OutputType.")
        kind = _text(opt[1]).lower()
    n = len(A.cats)
    shape = (n, 1) if n else (0, 0)
    if kind == "cellstr":
        return Cell([Char(s) for s in A.cats], shape)
    if kind == "string":
        return _m._strarr(list(A.cats), shape)
    if kind == "categorical":
        return A._like(np.arange(1.0, n + 1), shape)
    raise _err('categories: OutputType is "cellstr", "string" or "categorical".')


@bs("countcats")
def countcats_(A, dim=None):
    """the number of elements in each category, along a dimension"""
    _need(A, "countcats")
    d = list(A.shape)
    k = _m._dim_of(dim, "countcats") if dim is not None else _m._default_dim(d)
    d += [1] * (k - len(d))
    n = len(A.cats)
    a = np.moveaxis(np.nan_to_num(A.a).astype(np.int64).reshape(tuple(reversed(d))), len(d) - k, -1)
    rest = a.shape[:-1]
    # (each of the other places has n + 1 counters, the first for its undefined elements)
    m = _m._prod(rest)
    flat = (a.reshape((m, a.shape[-1])) + (n + 1) * np.arange(m).reshape((m, 1))).reshape(-1)
    c = np.bincount(flat, minlength=m * (n + 1)) if flat.size else np.zeros(m * (n + 1))
    c = c.astype(np.float64).reshape((m, n + 1))[:, 1:].reshape(rest + (n,))
    return _box(_m._canon(_m._contig(np.moveaxis(c, -1, len(d) - k))))


# ---------------------------------------------------------------- changing the categories

@bs("addcats")
def addcats_(A, names, *where):
    """A with more categories, at the end, or Before or After one"""
    _need(A, "addcats")
    new = _names(names, "addcats")
    there = [n for n in new if n in set(A.cats)]
    if there:
        raise _err("addcats: '%s' is a category already." % there[0])
    at = len(A.cats)
    if where:
        side = _text(where[0]).lower() if len(where) == 2 and _istext(where[0]) else ""
        if side not in ("before", "after"):
            raise _err("addcats: the options are Before or After, one of them, with a category.")
        name = _names(where[1], "addcats")
        if len(name) != 1:
            raise _err("addcats: Before and After take one category.")
        at = A.cats.index(_known(name, A, "addcats")[0]) + (side == "after")
    elif A.ordinal:
        raise _err("addcats: for an ordinal categorical array, give the place of the new categories with Before or After.")
    cats = A.cats[:at] + new + A.cats[at:]
    return A._with(_numbers(A.cats, cats), cats)


@bs("removecats")
def removecats_(A, *old):
    """A without some categories, or without those that have no elements; elements of a removed one are undefined"""
    _need(A, "removecats")
    if len(old) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if old:
        gone = set(_known(_names(old[0], "removecats"), A, "removecats"))
        cats = [n for n in A.cats if n not in gone]
    else:
        used = set(A.a[~np.isnan(A.a)].tolist())
        cats = [n for k, n in enumerate(A.cats) if k + 1.0 in used]
    return A._with(_numbers(A.cats, cats), cats)


@bs("mergecats")
def mergecats_(A, old, *new):
    """A with several categories made one, called as the first of them or as given"""
    _need(A, "mergecats")
    if len(new) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    old = _known(_names(old, "mergecats"), A, "mergecats")
    if not old:
        return A.copy()
    name = _names(new[0], "mergecats") if new else old[:1]
    if len(name) != 1:
        raise _err("mergecats: the new category must be one name.")
    if name[0] in A.cats and name[0] not in old:
        raise _err("mergecats: '%s' is a category that is not merged; list it with those to merge." % name[0])
    places = sorted(A.cats.index(n) for n in old)
    if A.ordinal and places[-1] - places[0] != len(places) - 1:
        raise _err("mergecats: the categories to merge must be consecutive in an ordinal categorical array.")
    # (the page doesn't say whether the merged one stands where the first listed or the lowest of them was: refused where
    # that makes a difference)
    kept = [n for n in A.cats if n not in old]
    low = sum(1 for n in A.cats[:places[0]] if n not in old)
    listed = sum(1 for n in A.cats[:A.cats.index(old[0])] if n not in old)
    if low != listed:
        raise _err("mergecats: the place of the merged category is not supported in Sagebrush for this order of names: list "
                   "'%s' first, and use reordercats for another place." % A.cats[places[0]])
    cats = kept[:low] + name + kept[low:]
    return A._with(_numbers([name[0] if n in old else n for n in A.cats], cats), cats)


@bs("renamecats")
def renamecats_(A, *names):
    """A with all its categories renamed, or some: renamecats(A, newnames), renamecats(A, oldnames, newnames)"""
    _need(A, "renamecats")
    if not 1 <= len(names) <= 2:
        raise _err("Too many input arguments." if names else "Not enough input arguments.",
                   "MATLAB:TooManyInputs" if names else "MATLAB:minrhs")
    new = _names(names[-1], "renamecats")
    old = _known(_names(names[0], "renamecats"), A, "renamecats") if len(names) == 2 else A.cats
    if len(new) != len(old):
        raise _err("renamecats: the number of new names must equal the number of categories to rename.")
    if len(names) == 2 and any(n in A.cats and n != o for o, n in zip(old, new)):
        raise _err("renamecats: a new name must not be one of the array's categories.")
    to = dict(zip(old, new))
    return A._like(A.a, A.shape)._with(range(1, len(A.cats) + 1), [to.get(n, n) for n in A.cats])


@bs("reordercats")
def reordercats_(A, *order):
    """A with its categories in alphabetical order, or in that of the names or of the permutation given"""
    _need(A, "reordercats")
    if len(order) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if not order:
        cats = sorted(A.cats)
    elif _is_text(order[0]):
        cats = _names(order[0], "reordercats")
        if sorted(cats) != sorted(A.cats):
            raise _err("reordercats: the new order must have each category of the array once.")
    else:
        p = _m._farr(order[0]).reshape(-1).tolist() if _m._isnumlike(order[0]) else []
        if sorted(p, key=abs) != [float(k) for k in range(1, len(A.cats) + 1)]:
            raise _err("reordercats: the new order must be the names of all categories, or a permutation of their numbers.")
        cats = [A.cats[int(k) - 1] for k in p]
    return A._with(_numbers(A.cats, cats), cats)


@bs("setcats")
def setcats_(A, names):
    """A with exactly the categories named; elements of others are undefined"""
    _need(A, "setcats")
    cats = _names(names, "setcats")
    if A.ordinal:
        kept = [k for k in _numbers(A.cats, cats) if k == k]
        if kept != sorted(kept):
            raise _err("setcats: another order of the categories of an ordinal array is not supported in Sagebrush: use "
                       "reordercats first.")
    return A._with(_numbers(A.cats, cats), cats)


# ---------------------------------------------------------------- the class's versions of built-ins

def _by_codes(name, wrap):
    """the built-in on the elements' numbers, its first result an array of the same categories again if wrap: NaN has the
    place among numbers that an undefined element has among categories"""
    def f(nargout, A, *args):
        if type(A) is not Categorical or any(type(x) is Categorical for x in args):
            raise _err("%s: these inputs with a categorical array are not supported in Sagebrush." % name)
        r = _m._B[name].call(nargout, [A.codes()] + list(args))
        if not wrap:
            return r
        out = list(r) if type(r) is list else [r]
        out[0] = A._like(_m._farr(out[0]), _m._dims(out[0]))
        return out if type(r) is list else out[0]
    f.__doc__ = "%s of a categorical array, by the order of its categories" % name
    return f


for _n in ("sort", "sortrows", "unique", "repmat", "flip", "fliplr", "flipud", "rot90", "circshift"):
    overload(Categorical, _n)(_by_codes(_n, True))
overload(Categorical, "issorted")(_by_codes("issorted", False))


def _extreme(name):
    def f(nargout, A, *args):
        if type(A) is Categorical and not A.ordinal:
            raise _err("%s: the categorical array must be ordinal." % name)
        if args and not _istext(args[0]) and _numel(args[0]):
            raise _err("%s of a categorical array and another value is not supported in Sagebrush." % name)
        return _by_codes(name, True)(nargout, A, *args)
    f.__doc__ = "%s of an ordinal categorical array" % name
    return f


for _n in ("max", "min"):
    overload(Categorical, _n)(_extreme(_n))


@overload(Categorical, "ismember")
def _ismember(nargout, A, B, *opts):
    """ismember by the names of the categories; an undefined element is a member of nothing"""
    me = A if type(A) is Categorical else B
    if type(me) is not Categorical:
        raise _err("ismember: the options are 'rows' and 'legacy'.")
    sizes = [(1, 1) if _istext(x) else _m._dims(x) for x in (A, B)]
    a, b, _ = _common(_operand(A, False, me), _operand(B, False, me))
    return _m._B["ismember"].call(nargout, [_box(a.reshape(_stored(sizes[0]))), _box(b.reshape(_stored(sizes[1])))] + list(opts))


# ---------------------------------------------------------------- counts and charts

def _chosen(C, args, f):
    """(names, counts, rest of the arguments): the categories to count, all or those of a first argument"""
    names, args = C.cats, list(args)
    if args and (type(args[0]) in (StrArr, Cell, Categorical) or _istext(args[0]) and len(args) % 2):
        names = _known(_names(_m.cellstr_(args[0]) if type(args[0]) is Categorical else args[0], f), C, f)
        args = args[1:]
    counts = np.bincount(np.nan_to_num(C.a).astype(np.int64), minlength=len(C.cats) + 1).tolist() if len(C.a) else [0] * (len(C.cats) + 1)
    return names, [float(counts[int(k)]) for k in _numbers(names, C.cats)], args


def _normalized(C, counts, norm, names, f):
    """the counts as Normalization asks: a category has width 1, and the undefined elements count in the total"""
    if norm in ("count", "countdensity"):
        return counts
    if norm in ("cumcount", "cdf"):
        counts = np.cumsum(counts).tolist() if counts else []
        if norm == "cumcount":
            return counts
    if norm not in ("probability", "pdf", "cdf", "percentage"):
        raise _err("%s: the normalization '%s' is not supported." % (f, norm))
    if len(names) != len(C.cats):
        raise _err("%s: the normalization '%s' of some of the categories is not supported in Sagebrush." % (f, norm))
    n = float(len(C.a)) or 1.0
    return [100.0 * c / n if norm == "percentage" else c / n for c in counts]


@overload(Categorical, "histcounts")
def _histcounts(nargout, C, *args):
    """[N, Categories] = histcounts(C, Categories, Normalization=...)"""
    if type(C) is not Categorical:
        raise _err("histcounts: the data must be the categorical array.")
    names, counts, args = _chosen(C, args, "histcounts")
    if args and (len(args) != 2 or not all(_istext(x) for x in args) or _text(args[0]).lower() != "normalization"):
        raise _err("histcounts: the only option for a categorical array is Normalization.")
    v = _normalized(C, counts, _text(args[1]).lower() if args else "count", names, "histcounts")
    n = _box(np.array(v, dtype=np.float64).reshape((len(v), 1)))
    return n if nargout <= 1 else [n, Cell([Char(s) for s in names], (1, len(names)))]


def _cellstr(names):
    """names, a list or a MATLAB value of texts, as a row of a cell array"""
    return Cell([Char(s) for s in names], (1, len(names))) if type(names) is list else names


def _ruler(ax, axis, names):
    import _matlab_plot as p
    ax.set_prop(axis + "Tick", p._colvec([float(k + 1) for k in range(len(names))]))
    ax.set_prop(axis + "TickLabel", Cell([Char(s) for s in names], (len(names), 1)))


def _split_axes(args):
    import _matlab_plot as p
    args = list(args)
    return (args[:1], args[1:]) if args and isinstance(args[0], p.Axes) else ([], args)


def _bars(name, axis):
    def f(nargout, *args):
        ax, args = _split_axes(args)
        X = args[0]
        if type(X) is not Categorical or len(args) < 2 or _istext(args[1]) or any(type(a) is Categorical for a in args[1:]):
            raise _err("%s: a categorical array gives the places of the bars, %s(X, Y)." % (name, name))
        n = len(X.a)
        if sum(1 for k in X.shape if k != 1) > 1 or np.isnan(X.a).any() or sorted(X.a.tolist()) != [k + 1.0 for k in range(len(X.cats))]:
            raise _err("%s: X must be a vector that has each of its categories once in Sagebrush (removecats removes those "
                       "without elements)." % name)
        Y = args[1]
        d = _m._dims(Y)
        if not _m._isnumlike(Y) or len(d) > 2 or n not in d:
            raise _err("%s: Y must have as many rows as X has elements." % name)
        # (the bars in the order of the categories, and with each its values)
        M = _m._mat(Y)
        order = np.argsort(X.a)
        M = M[order, :] if d[0] == n else M[:, order]
        where = _box(np.arange(1.0, n + 1).reshape((n, 1)))
        h = _m._B[name].call(1, ax + [where, _m._unmat(M)] + args[2:])
        one = h if not isinstance(h, _m.HandleArr) else h.a[0]
        _ruler(one.parent, axis, X.cats)
        return h if nargout else _m.NOVAL
    f.__doc__ = "%s with a categorical X: a bar at each category, in their order" % name
    return f


overload(Categorical, "bar")(_bars("bar", "X"))
overload(Categorical, "barh")(_bars("barh", "Y"))


@overload(Categorical, "histogram")
def _histogram(nargout, *args):
    """histogram(C), histogram(C, Categories), with Normalization, BarWidth and a bar's properties"""
    import _matlab_plot as p
    ax, args = _split_axes(args)
    C = args[0]
    if type(C) is not Categorical:
        raise _err("histogram: the data must be the categorical array.")
    names, counts, rest = _chosen(C, args[1:], "histogram")
    if len(rest) % 2 or not all(_istext(x) for x in rest[::2]):
        raise _err("histogram: options are given as names and values.")
    props = {_text(rest[i]): rest[i + 1] for i in range(0, len(rest), 2)}
    for k in props:
        if k.lower() not in ("normalization", "barwidth", "facecolor", "edgecolor", "facealpha", "displayname", "tag"):
            raise _err("histogram: the option %s is not supported in Sagebrush for a categorical array." % k)
    norm = next((_text(v).lower() for k, v in props.items() if k.lower() == "normalization"), "count")
    v = _normalized(C, counts, norm, names, "histogram")
    ax = ax[0] if ax else p.gca()
    ax.newplot()
    h = _chart_class()(ax, Data=C.copy(), Categories=Cell([Char(s) for s in names], (1, len(names))), Values=p._colvec(v),
                       XData=p._colvec([float(k + 1) for k in range(len(v))]), YData=p._colvec(v), BarWidth=0.9,
                       NumDisplayBins=float(len(v)), Normalization=Char(norm), FaceColor=p._rgb_value(ax.next_color()))
    h.chosen = names is not C.cats
    _ruler(ax, "X", names)
    p._make(h, props)
    return h if nargout else _m.NOVAL


_CHART = []


def _chart_class():
    """a histogram of categories: a bar at each, BarWidth of the space between them wide (made when first drawn: the
    graphics are a file of their own)"""
    if not _CHART:
        import _matlab_plot as p

        class CategoryHistogram(p.Bar):
            _mclass = "matlab.graphics.chart.primitive.Histogram"
            TYPE = "histogram"
            sets_parts = True

            def defaults(self):
                d = p.Bar.defaults(self)
                d.update({"Data": np.zeros((0, 1)), "Categories": Cell([], (0, 0)), "Values": np.zeros((0, 1)),
                          "NumDisplayBins": 0.0, "Normalization": Char("count"), "FaceAlpha": 0.6})
                return d

            def set_prop(self, k, value):
                if k in ("Values", "XData", "YData"):
                    raise _err("Unable to set the '%s' property of class 'Histogram' because it is read-only." % k, "MATLAB:class:SetProhibited")
                if k == "NumDisplayBins":
                    raise _err("Setting NumDisplayBins of a histogram of categories is not supported in Sagebrush: set Categories.")
                if k not in ("Data", "Categories", "Normalization"):
                    p.Bar.set_prop(self, k, value)
                    return
                # (the heights are those of the data as they are now)
                C, chosen = self.props["Data"], self.chosen
                names, norm = [_text(s) for s in self.props["Categories"].a], _text(self.props["Normalization"])
                if k == "Data":
                    if type(value) is not Categorical:
                        raise _err("histogram: the Data of a histogram of categories must be a categorical array.")
                    C = value.copy()
                    names = names if chosen else C.cats
                elif k == "Categories":
                    if type(value) not in (StrArr, Cell, Categorical) and not _istext(value):
                        raise _err("histogram: Categories must be a categorical array, a cell array of character vectors, or a string array.")
                    names, chosen = value, True
                elif not _istext(value):
                    raise _err("histogram: Normalization must be a character vector or a string scalar.")
                else:
                    norm = _text(value).lower()
                names, counts, _ = _chosen(C, [_cellstr(names)] if chosen else [], "histogram")
                v = _normalized(C, counts, norm, names, "histogram")
                self.chosen = chosen
                self.props.update({"Data": C, "Categories": _cellstr(names), "Normalization": Char(norm), "Values": p._colvec(v),
                                   "XData": p._colvec([float(j + 1) for j in range(len(v))]), "YData": p._colvec(v),
                                   "NumDisplayBins": float(len(v))})
                if k != "Normalization":
                    _ruler(self.parent, "X", names)

        _CHART.append(CategoryHistogram)
    return _CHART[0]


@overload(Categorical, "pie")
def _pie(nargout, *args):
    """refused: how pie labels and separates the slices of categories"""
    raise _err("pie of a categorical array is not supported in Sagebrush: use pie(countcats(X)), or bar.")


@overload(Categorical, "ismissing")
def _ismissing(nargout, A, *indicator):
    """ismissing(C): its undefined elements"""
    if indicator:
        raise _err("ismissing with an indicator is not supported in Sagebrush for a categorical array: use == or isundefined.")
    return isundefined_(A)


def _refused(name, instead):
    def f(nargout, *args):
        raise _err("%s of a categorical array is not supported in Sagebrush: %s." % (name, instead))
    f.__doc__ = "%s of a categorical array: refused" % name
    return f


# (these take any class and would answer something for an array they don't know)
for _n in ("strcmp", "strcmpi", "strncmp", "strncmpi"):
    overload(Categorical, _n)(_refused(_n, "use == or ~="))
for _n in ("upper", "lower", "str2double", "isspace", "sprintf", "fprintf"):
    overload(Categorical, _n)(_refused(_n, "convert it with string first"))
overload(Categorical, "standardizeMissing")(_refused("standardizeMissing", "use setcats or removecats"))
