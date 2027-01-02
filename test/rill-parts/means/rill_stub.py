"""The names the tests of parts/means import, from Rill itself: its values, its errors, and the part's functions as
joined.py hands them out.  The author wrote the tests against a stand-in with these names; here they run on Rill."""
from _rill import adapt, base
from _rill.adapt import NULL, Closure, NotSupported, RError, has_class, is_df, is_factor
from _rill.parts.means import joined, results
from _rill.values import Lang, sym


class _Shape(type):
    """isinstance() holds for Rill's own values too."""
    def __instancecheck__(cls, value):
        return isinstance(value, cls.__bases__[0])


class RVector(adapt.RVector, metaclass=_Shape):
    """Rill's vector, its data a list whatever it is given."""
    __slots__ = ()

    def __init__(self, type, data, attrs=None):
        adapt.RVector.__init__(self, type, list(data), attrs)


class RList(adapt.RList, metaclass=_Shape):
    __slots__ = ()

    def __init__(self, data, attrs=None):
        adapt.RList.__init__(self, list(data), attrs)


def lgl(data): return RVector("logical", data)
def int_(data): return RVector("integer", data)
def dbl(data): return RVector("double", data)
def chr_(data): return RVector("character", data)


class SummaryValue:
    def __init__(self, names, values, nas):
        self.names, self.values, self.nas = names, values, nas


class SummaryCounts:
    def __init__(self, names, counts):
        self.names, self.counts = names, counts


def _summary(sess, call, args):
    """The value of summary() taken apart as the tests look at it."""
    out = joined.summary_of_numbers(sess, call, args)
    names, data = out.attrs["names"].data, out.data
    assert out.attrs["class"].data == ["summaryDefault", "table"]
    if out.type == "character":
        assert (names[0], data[0]) == ("Mode", "logical")
        return SummaryCounts(names[1:], [int(n) for n in data[1:]])
    assert len(data) == 6 or names[6:] == ["NA's"]
    return SummaryValue(names[:6], data[:6], int(data[6]) if data[6:] else 0)


CALL = Lang(sym("f"), [])
FORMALS = {name: f.signature for name, f in joined.JOINED.items()}
FORMALS["summary"] = Closure("object", "...", "digits", "quantile.type")
BUILTINS = {name: joined.load(name) for name in joined.JOINED}
# (an argument w that its caller left out is the evaluator's matter: test/rill-part-means.test.ts)
from _rill.parts.means.rill_means import r_weighted_mean  # noqa: E402
BUILTINS["weighted.mean"] = r_weighted_mean
BUILTINS["summary"] = _summary


class Session:
    options, builtins = {"scipen": 0}, base.BUILTINS

    def __init__(self):
        self.warnings, self.stacks, self.visible = [], [], True

    def warn(self, message, call=None):
        self.warnings.append(message)


def signif(values, digits):
    """signif(values, digits) of Rill."""
    return results.signif(Session(), values, digits, CALL)


def match(name, given):
    """Three-pass matching of the R Language Definition, 4.3.2. given: list of (name or None, value)."""
    formals = FORMALS[name].formals
    dots = formals.index("...") if "..." in formals else len(formals)
    bound, rest = {}, []
    for tag, value in given:
        if tag in formals and tag != "...":
            if tag in bound:
                raise RError("argument given twice")
            bound[tag] = value
        else:
            rest.append((tag, value))
    later = []
    for tag, value in rest:
        hits = [f for f in formals[:dots] if tag and f not in bound and f.startswith(tag)]
        if len(hits) > 1:
            raise RError("argument matches several")
        if hits:
            bound[hits[0]] = value
        else:
            later.append((tag, value))
    free = [f for f in formals[:dots] if f not in bound]
    extra = []
    for tag, value in later:
        if tag is None and free:
            bound[free.pop(0)] = value
        elif "..." in formals:
            extra.append((tag, value))
        else:
            raise RError("unused argument")
    out = []
    for f in formals:
        if f == "...":
            out += extra
        elif f in bound:
            out.append((f, bound[f]))
    return out


def call(name, *given, sess=None, **named):
    sess = sess or Session()
    pairs = [g if isinstance(g, tuple) else (None, g) for g in given]
    pairs += [(k.replace("_", "."), v) for k, v in named.items()]
    return BUILTINS[name](sess, CALL, match(name, pairs))
