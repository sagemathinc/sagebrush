"""Stand-ins for as.POSIXct() and as.POSIXlt(), which Rill doesn't have yet, UTC only, for test_median.py."""
import datetime

from _rill.base import BUILTINS
from rill_stub import RList, RVector, chr_, lgl

EPOCH = datetime.datetime(1970, 1, 1)
PARTS = ("sec", "min", "hour", "mday", "mon", "year", "wday", "yday", "isdst", "zone", "gmtoff")
TYPES = ("double",) + ("integer",) * 8 + ("character", "integer")


def lt(seconds, parsed=False, balanced=True, cls=("POSIXlt", "POSIXt")):
    """A POSIXlt in UTC; parsed: as from strptime() or as.POSIXlt() of text, gmtoff unknown."""
    rows = []
    for s in seconds:
        if s is None:
            rows.append((None,) * 11)
            continue
        whole = int(s // 1)
        t = EPOCH + datetime.timedelta(seconds=whole)
        rows.append((t.second + (s - whole), t.minute, t.hour, t.day, t.month - 1, t.year - 1900,
                     t.isoweekday() % 7, t.timetuple().tm_yday - 1, 0, "UTC", None if parsed else 0))
    return RList([RVector(type, [r[i] for r in rows]) for i, type in enumerate(TYPES)],
                 {"names": chr_(list(PARTS)), "class": chr_(list(cls)), "tzone": chr_(["UTC"]),
                  "balanced": lgl([balanced])})


def as_ct(sess, call, args):
    seconds = []
    for sec, min_, hour, mday, mon, year in zip(*(p.data for p in args[0][1].data[:6])):
        day = None if sec is None else datetime.datetime(year + 1900, mon + 1, 1) + datetime.timedelta(days=mday - 1) - EPOCH
        seconds.append(None if day is None else day.days * 86400.0 + hour * 3600 + min_ * 60 + sec)
    return RVector("double", seconds, {"class": chr_(["POSIXct", "POSIXt"]), "tzone": chr_(["UTC"])})


def register():
    BUILTINS["as.POSIXct"] = as_ct
    BUILTINS["as.POSIXlt"] = lambda sess, call, args: lt(args[0][1].data)
