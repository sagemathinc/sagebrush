# Options, continued: a failed option_context entry restores every value it
# read, option_context as a decorator, the validators with NumPy scalars, an
# unhashable pattern, a None precision's errors, display.float_format
# callables; and the formatting the precision drives: numeric categories
# (pandas' Categorical._internal_get_values), float32 notation cutoffs, and
# to_numeric's negative zero.
import numpy as np
import pandas as pd
from _cases import case


def at(opts, fn):
    with pd.option_context(*opts):
        return "\n" + fn()


def failed_inner(pairs):
    with pd.option_context("display.precision", 2, "display.max_rows", 7):
        try:
            with pd.option_context(*pairs):
                pass
        except Exception as e:
            err = "%s: %s" % (type(e).__name__, e)
        return err, pd.get_option("display.precision"), pd.get_option("display.max_rows"), repr(pd.Series([1.234]))


case("context.fail-second", lambda: failed_inner(("display.precision", 1, "display.precision", -1)))
case("context.fail-other", lambda: failed_inner(("display.precision", 1, "display.max_rows", 5, "display.width", "x")))
case("context.fail-key", lambda: failed_inner(("display.precision", 1, "display.nosuch", 1)))
case("context.after", lambda: (pd.get_option("display.precision"), pd.get_option("display.max_rows")))


def body_raises():
    try:
        with pd.option_context("display.precision", 1):
            raise KeyError("k")
    except KeyError:
        pass
    return pd.get_option("display.precision")


case("context.body-raises", body_raises)


def decorated():
    with pd.option_context("display.precision", 3):
        @pd.option_context("display.precision", 2)
        def f(x, y=1):
            return (x, y, pd.get_option("display.precision"))
        return f(1), f(2, y=3), f.__name__, pd.get_option("display.precision")


case("context.decorator", decorated)
case("context.decorator-after", lambda: pd.get_option("display.precision"))


def decorated_bad():
    @pd.option_context("display.precision", -1)
    def f():
        return 1
    try:
        f()
    except ValueError as e:
        return str(e), pd.get_option("display.precision")


case("context.decorator-bad", decorated_bad)

for i, v in enumerate([np.int64(2), np.int32(2), np.bool_(True), np.float64(2.0), True, 2.0, -1]):
    def setp(v=v):
        try:
            pd.set_option("display.precision", v)
        except ValueError as e:
            return "ValueError: %s" % e, pd.get_option("display.precision"), repr(pd.Series([1.234]))
        r = repr(pd.get_option("display.precision")), repr(pd.Series([1.234]))
        pd.reset_option("display.precision")
        return r
    case("validate.precision.%d" % i, setp)
for k in ("display.max_rows", "display.width", "display.min_rows", "display.max_colwidth"):
    case("validate.%s" % k, lambda k=k: (pd.set_option(k, np.int64(5)), pd.get_option(k)))
case("validate.after", lambda: [pd.get_option(k) for k in ("display.max_rows", "display.width", "display.min_rows",
                                                          "display.max_colwidth", "display.precision")])

case("pattern.list", lambda: pd.get_option(["display.precision"]))
case("pattern.set-list", lambda: pd.set_option(["display.precision"], 2))
case("pattern.reset-list", lambda: pd.reset_option(["display.precision"]))
case("pattern.context-list", lambda: pd.option_context(["display.precision"], 2).__enter__())
case("pattern.dict", lambda: pd.get_option({}))

for name, fn in [("nested", lambda: repr(pd.Series([[1.0]], dtype="object"))),
                 ("object", lambda: repr(pd.Series([1.0, "a"], dtype="object"))),
                 ("float", lambda: repr(pd.Series([1.0]))),
                 ("int", lambda: repr(pd.Series([1]))),
                 ("frame-html", lambda: pd.DataFrame({"a": [1.5]})._repr_html_())]:
    case("precision-none." + name, lambda fn=fn: at(("display.precision", None), fn))

qc = pd.qcut(pd.Series([0., 1.]), 2, labels=[10.1, -100.2])
case("category.qcut-labels-0", lambda: at(("display.precision", 0), lambda: repr(qc)))
case("category.qcut-labels-0-html", lambda: at(("display.precision", 0), lambda: pd.DataFrame({"c": qc})._repr_html_()))
case("category.qcut-labels-3", lambda: at(("display.precision", 3), lambda: repr(pd.DataFrame({"c": qc}))))
case("category.small-2", lambda: at(("display.precision", 2), lambda: repr(pd.Series([0.001], dtype="category"))))
case("category.small-missing", lambda: at(("display.precision", 2), lambda: repr(pd.Series([0.001, None, 2.5], dtype="category"))))
case("category.float-6", lambda: repr(pd.Series([1.5, 2.25, 1.5], dtype="category")))
case("category.large", lambda: repr(pd.Series([1e7, 1.5], dtype="category")))
case("category.int", lambda: repr(pd.Series([3, 10, 3], dtype="category")))
case("category.int-missing", lambda: repr(pd.Series([3, 10, None], dtype="category")))
case("category.int-frame", lambda: repr(pd.DataFrame({"c": pd.Categorical([3, -10, 3]), "d": [1.5, 2.0, 3.0]})))
case("category.int-missing-categories", lambda: repr(pd.Series(pd.Categorical([1, 5], categories=[1, 2]))))
case("category.str", lambda: repr(pd.Series(["b", "a", None], dtype="category")))
case("category.bool", lambda: repr(pd.Series([True, False], dtype="category")))
case("category.intervals", lambda: at(("display.precision", 1), lambda: repr(pd.qcut(pd.Series([0.123, 1.456, 2.789]), 2))))

for p in (6, 0, 3, 10):
    case("float32.cutoff-%d" % p, lambda p=p: at(("display.precision", p), lambda: repr(pd.Series([10.0 ** -p], dtype="float32"))))
case("float32.mixed", lambda: repr(pd.Series([1e-6, 0.5], dtype="float32")))
case("float32.large", lambda: repr(pd.Series([1000000.06, 0.5, 1e6], dtype="float32")))
case("float32.frame", lambda: repr(pd.DataFrame({"a": np.array([1e-6, 2.0], dtype="float32"), "b": [1e-6, 2.0]})))
case("float64.cutoff", lambda: repr(pd.Series([1e-6])))

case("to_numeric.neg-zero", lambda: (lambda s: (repr(s), bool(np.signbit(s.iloc[0])), str(s.dtype)))(pd.to_numeric(pd.Series(["-0", ".5"]))))
case("to_numeric.neg-zero-0", lambda: at(("display.precision", 0), lambda: repr(pd.to_numeric(pd.Series(["-0", ".5"])))))
case("to_numeric.neg-zero-forms", lambda: [bool(x) for x in np.signbit(pd.to_numeric(["-0", " -00 ", "+0", "0", "-0.0", "-0e5", "1.5"]))])
case("to_numeric.neg-zero-bytes", lambda: [bool(x) for x in np.signbit(pd.to_numeric([b"-0", b"0.5"]))])
case("to_numeric.neg-zero-int", lambda: (lambda r: (r.tolist(), str(r.dtype)))(pd.to_numeric(["-0", "1"])))
case("to_numeric.neg-zero-scalar", lambda: (lambda r: (repr(r), type(r).__name__))(pd.to_numeric("-0")))
case("to_numeric.neg-zero-missing", lambda: [bool(x) for x in np.signbit(pd.to_numeric(pd.Series(["-0", None])))])
case("to_numeric.neg-zero-downcast", lambda: (lambda r: (r.tolist(), str(r.dtype)))(pd.to_numeric(pd.Series(["-0", "0.5"]), downcast="float")))

case("float_format.validate", lambda: pd.set_option("display.float_format", "%.2f"))
case("float_format.validate-int", lambda: pd.set_option("display.float_format", 1))
case("float_format.default", lambda: pd.get_option("display.float_format"))


def ff(fmt, fn):
    with pd.option_context("display.float_format", fmt):
        return "\n" + fn()


one = "{:.1f}".format
case("float_format.x", lambda: ff(lambda x: "x", lambda: repr(pd.Series([1.25]))))
case("float_format.series", lambda: ff(one, lambda: repr(pd.Series([1.25, None, 1e-9, 1e9], name=0.123456))))
case("float_format.types", lambda: ff(lambda x: type(x).__name__, lambda: repr(pd.DataFrame({"a": [1.5], "b": np.array([2.5], dtype="float32"), "c": pd.Series([3.5], dtype=object)}))))
case("float_format.object", lambda: ff(one, lambda: repr(pd.Series([1.25, "a", None, 2], dtype=object))))
case("float_format.frame", lambda: ff(one, lambda: repr(pd.DataFrame({"a": [1.25, 2.0], "b": [1, 2]}, index=[0.5, 1.75]))))
case("float_format.html", lambda: ff(one, lambda: pd.DataFrame({"a": [1.25, None]})._repr_html_()))
case("float_format.category", lambda: ff(one, lambda: repr(pd.Series([0.25, 1.5, 0.25], dtype="category"))))
case("float_format.categorical", lambda: ff(one, lambda: repr(pd.Categorical([0.25, 1.5]))))
case("float_format.index", lambda: ff(one, lambda: repr(pd.Index([0.25, 1.5]))))
case("float_format.nested", lambda: ff(one, lambda: repr(pd.Series([[1.25]], dtype=object))))
case("float_format.width", lambda: ff(lambda x: "<%s>" % ("#" * int(x)), lambda: repr(pd.Series([1.0, 3.0, 5.0]))))
case("float_format.raises", lambda: ff(lambda x: 1 / 0, lambda: repr(pd.Series([1.0]))))
case("float_format.int-column", lambda: ff(lambda x: "x", lambda: repr(pd.Series([1, 2]))))
case("float_format.after", lambda: (pd.get_option("display.float_format"), repr(pd.Series([1.25]))))


# One option_context object is a one-shot generator context (contextlib's):
# entering it again, nested or after it ended, raises and changes nothing;
# as a decorator each call gets a fresh one.
def reenter(nested):
    ctx = pd.option_context("display.precision", 2)
    seen = []
    try:
        with ctx:
            seen.append(pd.get_option("display.precision"))
            if nested:
                with ctx:
                    seen.append("inner")
    except AttributeError as e:
        seen.append("AttributeError: %s" % e)
    seen.append(pd.get_option("display.precision"))
    if not nested:
        try:
            with ctx:
                seen.append("again")
        except AttributeError as e:
            seen.append("AttributeError: %s" % e)
        seen.append(pd.get_option("display.precision"))
    return seen


case("context.reenter-nested", lambda: reenter(True))
case("context.reenter-after", lambda: reenter(False))


def reenter_failed():
    ctx = pd.option_context("display.precision", -1)
    seen = []
    for _ in range(2):
        try:
            with ctx:
                pass
        except Exception as e:
            seen.append("%s: %s" % (type(e).__name__, e))
    return seen, pd.get_option("display.precision")


case("context.reenter-failed", reenter_failed)


@pd.option_context("display.precision", 3)
def recursive(n):
    return pd.get_option("display.precision") if n == 0 else recursive(n - 1)


case("context.decorator-recursive", lambda: (recursive(2), recursive(0), pd.get_option("display.precision")))

# float32 categories format as float32 values (notation cutoffs, the callback's scalar type), in the body, the
# standalone values and the legend; object categories' floats go through the precision or the callback there too
f32cat = pd.Categorical([0.0009765625, 2.5, None], categories=pd.Index([0.0009765625, 2.5], dtype="float32"))
tname = lambda x: type(x).__name__  # noqa: E731
for p in (2, 6):
    case("category.float32-%d" % p, lambda p=p: at(("display.precision", p), lambda: repr(pd.Series(f32cat)) + "\n" + repr(f32cat)))
case("category.float32-html", lambda: at(("display.precision", 2), lambda: pd.DataFrame({"a": f32cat})._repr_html_()))
case("category.float32-types", lambda: ff(tname, lambda: repr(pd.Series(f32cat)) + "\n" + repr(f32cat)))
case("category.float32-small", lambda: at(("display.precision", 2), lambda: repr(pd.Categorical([2.0 ** -7], categories=pd.Index([2.0 ** -7], dtype="float32")))))
objcat = pd.Categorical([1.25, "x", None], categories=pd.Index([1.25, "x"], dtype=object))
case("category.object-callback", lambda: ff(lambda _: "F", lambda: repr(objcat) + "\n" + repr(pd.Series(objcat))))
case("category.object-types", lambda: ff(tname, lambda: repr(objcat)))
case("category.object-precision", lambda: at(("display.precision", 2), lambda: repr(pd.Series(pd.Categorical([0.001, "hey"], categories=pd.Index([0.001, "hey"], dtype=object))))))

# a float32 name reaches the callback as a float32 (pandas formats it as a one-value array)
case("float_format.name-float32", lambda: ff(tname, lambda: "\n".join([
    repr(pd.Series([1], name=np.float32(1.25))), repr(pd.Series([1], name=np.float64(1.25))), repr(pd.Series([1], name=1.25)),
    repr(pd.DataFrame({"a": [1]}, index=pd.Index([0], name=np.float32(1.25))))])))
case("float_format.name-float32-html", lambda: ff(tname, lambda: pd.DataFrame({"a": [1]}, index=pd.Index([0], name=np.float32(1.25)))._repr_html_()))
case("name.float32-cutoff", lambda: at(("display.precision", 2), lambda: repr(pd.Series([1], name=np.float32(0.0009765625)))))

# the standalone Categorical repr cuts each value and category to display.max_colwidth, as format_array does
for mc in (5, 8):
    case("categorical.max_colwidth-%d" % mc, lambda mc=mc: at(("display.max_colwidth", mc), lambda: "\n".join([
        repr(pd.Categorical([1.123456789, None])), repr(pd.Categorical([123456789])), repr(pd.Categorical([123456789, None])),
        repr(pd.Categorical(["abcdefghij", None, "x"])), repr(pd.Categorical([True, False, None])),
        repr(pd.Categorical([1.5, "abcdefgh", 3, None])), repr(pd.Series(pd.Categorical([1.5, "abcdefgh", 3, None]))),
        repr(pd.Categorical([1.123456789 * i for i in range(14)])),
        repr(pd.Categorical(["word%d-long" % i for i in range(14)], ordered=True))])))
case("categorical.max_colwidth-callback", lambda: at(("display.max_colwidth", 5, "display.float_format", lambda _: "abcdefgh"),
                                                    lambda: "\n".join([repr(pd.Categorical([1.0])), repr(pd.Categorical([1.0, None])),
                                                                       repr(pd.Series(pd.Categorical([1.0]))), repr(pd.Categorical([1.0, "x"]))])))
case("categorical.max_colwidth-qcut", lambda: at(("display.max_colwidth", 8), lambda: repr(pd.qcut(pd.Series([1.5, 2.5, 7.25, 9.0]), 2))))

# a None precision fails where pandas' formatter does: formatting a value, else digits + 6 (every value missing),
# else -digits (no values)
for name, fn in [("all-missing", lambda: repr(pd.Series([float("nan")]))),
                 ("all-missing-float32", lambda: repr(pd.Series([float("nan")], dtype="float32"))),
                 ("all-missing-html", lambda: pd.DataFrame({"a": [float("nan")]})._repr_html_()),
                 ("empty-categories", lambda: repr(pd.Categorical([], categories=pd.Index([], dtype="float64")))),
                 ("empty-categories-missing", lambda: repr(pd.Categorical([None], categories=pd.Index([], dtype="float64")))),
                 ("missing-value-category", lambda: repr(pd.Series(pd.Categorical([None], categories=pd.Index([1.5]))))),
                 ("name", lambda: repr(pd.Series([1], name=1.5))),
                 ("int-category-missing", lambda: repr(pd.Categorical([1, None])))]:
    case("precision-none." + name, lambda fn=fn: at(("display.precision", None), fn))
case("precision-none.after", lambda: (pd.get_option("display.precision"), repr(pd.Series([1.25]))))

# datetime categories format as datetimes (no leading space, so a value as long as display.max_colwidth is
# not cut; NaT; the dates alone when every time is midnight), in the standalone repr, its legend and a column
for mc in (None, 19, 18, 10):
    case("categorical.datetime-max_colwidth-%s" % mc, lambda mc=mc: at(("display.max_colwidth", mc), lambda: "\n".join([
        repr(pd.Categorical([pd.Timestamp("2026-02-03 01:30:00")])),
        repr(pd.Categorical([pd.Timestamp("2026-02-03 01:30:00"), pd.Timestamp("2027-02-03 01:30:00")], ordered=True)),
        repr(pd.Categorical([pd.Timestamp("2026-02-03"), None])),
        repr(pd.Series(pd.Categorical([pd.Timestamp("2026-02-03 01:30:00"), None]))),
        repr(pd.DataFrame({"a": pd.Categorical([pd.Timestamp("2026-02-03 01:30:00")])})),
        pd.DataFrame({"a": pd.Categorical([pd.Timestamp("2026-02-03")])})._repr_html_()])))
case("categorical.datetime-max_colwidth-nat", lambda: at(("display.max_colwidth", 25), lambda: "\n".join([
    repr(pd.Categorical([pd.Timestamp("2026-02-03 01:30:00.000123"), pd.Timestamp("2026-02-03"), None])),
    repr(pd.Series(pd.Categorical([None, pd.Timestamp("2026-02-03 01:30:00.000123")])))])))
