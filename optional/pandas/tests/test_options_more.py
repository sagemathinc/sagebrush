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
