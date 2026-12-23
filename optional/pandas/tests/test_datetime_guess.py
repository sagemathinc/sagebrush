# to_datetime's strings as pandas 3.1 reads them: the format guessed from a list's first value present, whitespace,
# day-first dates, NaT's texts, a format's whitespace and case, a unit's fractions, and the arguments' checks.
import datetime as dt
import warnings
import numpy as np
import pandas as pd
from _cases import case as _case


def case(name, f):
    # (a frame as its lines: an index's name leaves spaces at the end of its own)
    def lines():
        try:
            r = f()
        except ValueError as e:
            if not str(e).endswith(" "):
                raise
            return type(e).__name__, str(e)
        return [line.rstrip() for line in repr(r).split("\n")] if isinstance(r, (pd.Series, pd.DataFrame)) else r
    _case(name, lines)


def told(fn):
    # (the result with the warnings' classes and messages)
    with warnings.catch_warnings(record=True) as seen:
        warnings.simplefilter("always")
        r = fn()
    return r, sorted(set("%s: %s" % (w.category.__name__, w.message) for w in seen))


T = pd.to_datetime
LISTS = {
    "unpadded": ["2020-01-01", "2020-1-2"], "unpadded-first": ["2020-1-2", "2020-01-01"],
    "day-first": ["13/2/2020", "1/2/2020"], "month-first": ["1/2/2020", "13/2/2020"],
    "space-first": [" 2020-01-01", "2020-01-02"], "space-later": ["2020-01-01", " 2020-01-02"],
    "time-later": ["2020-01-01", "2020-01-01 10:00"], "time-first": ["2020-01-01 10:00", "2020-01-01"],
    "no-such-day": ["2020-02-30", "2020-02-29T00:00:00"], "bad-first": ["bad", "2020-01-01"],
    "date-first": [dt.date(2020, 1, 1), "2020-01-01", "2020-01-01 01:00"], "none-first": [None, "2020-01-01", "2020-1-3"],
    "nan-text": ["", "2020-01-01", "nan"], "months": ["2020-01", "2020-12"], "years": ["2020", "2021"], "one-digit-hour": ["2020-01-01 1:02", "2020-01-01 11:02"],
}
for name, values in LISTS.items():
    case("list.%s" % name, lambda: told(lambda: T(values, errors="coerce")))
    case("list.%s.raise" % name, lambda: told(lambda: T(values)))
for s in ["2020-1-2", "13/2/2020", "13/13/2020", "0/1/2020", " 2020-01-02 ", "nan", " ", "NaT ", "2020-1-2 3:04:05"]:
    case("scalar.%r" % s, lambda: told(lambda: T(s)))
    case("scalar.%r.coerce" % s, lambda: told(lambda: T(s, errors="coerce")))
for s, f in [("2020-01-01 ", "%Y-%m-%d"), ("2020  01 01", "%Y %m %d"), ("2020\t1", "%Y %m"), ("2020T01", "%Yt%m"),
             ("2020-01-01 00:00:00.1234560", "%Y-%m-%d %H:%M:%S.%f"), ("nan", "%Y"), ("2020 ", "%Y ")]:
    case("format.%r.%r" % (s, f), lambda: T(s, format=f))
    case("format.%r.%s.coerce" % (s, f), lambda: T([s], format=f, errors="coerce").tolist())
case("unit.fraction", lambda: [T(x, unit=u) for x, u in [(1.5, "D"), (1.000001, "s"), (-1.5, "s"), (2.25, "ms")]])
case("unit.list", lambda: T([1, 2], unit="s", errors="coerce"))
case("unit.inf.scalar", lambda: T(np.inf, unit="s", errors="coerce"))
case("unit.format", lambda: T("2020-01-01", format="%Y-%m-%d", unit="s"))
case("origin.str", lambda: T(["2020-01-01"], unit="s", origin="1980-01-01"))
case("origin.none", lambda: T([None, 0], unit="s", origin="2000-01-01"))
case("name", lambda: T(pd.Index(["2020-01-01"], name="t")))
