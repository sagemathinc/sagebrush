"""isdst, tzoffset, posixtime and juliandate: datetimes and the time zones they are in (lib/_matlab_fn/_zones.py)."""

import numpy as np

import _matlab as _m
from _matlab import _err
from _matlab_datetime import Datetime, Duration, _own_clock
from _matlab_fn import bi, _zones


def _dates(name, args, most=1):
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if len(args) > most:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if type(args[0]) is not Datetime:
        raise _err("%s: the input must be a datetime array." % name)
    return args[0]


def _one(nargout, most=1):
    if nargout > most:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")


def _box(t, a):
    return _m._box(a.reshape(_m._stored(t.shape)))


@bi("isdst")
def isdst_(nargout, *args):
    """tf = isdst(t): whether each time is in daylight saving time; false without a time zone"""
    t = _dates("isdst", args)
    _one(nargout)
    if t.tz is None or _zones.standard(t.tz):
        return _box(t, np.zeros(len(t.a), dtype=bool))
    # (NaT is in no daylight saving time)
    return _box(t, np.nan_to_num(_zones.savings(t.a, t.tz)) != 0)


@bi("tzoffset")
def tzoffset_(nargout, *args):
    """[dt, dst] = tzoffset(t): each time's offset from UTC, daylight saving included, and the daylight saving in it"""
    t = _dates("tzoffset", args)
    _one(nargout, 2)
    _own_clock(t, "tzoffset of")
    if t.tz is None:
        raise _err("tzoffset: datetimes without a time zone have no offset; set their TimeZone.")
    dt = Duration(_zones.offsets(t.a, t.tz) * 1000.0, t.shape, "hh:mm")
    return dt if nargout <= 1 else [dt, Duration(_zones.savings(t.a, t.tz) * 1000.0, t.shape, "hh:mm")]


@bi("posixtime")
def posixtime_(nargout, *args):
    """p = posixtime(t): seconds since 1970-01-01 00:00:00 UTC, without leap seconds; no time zone counts as UTC"""
    t = _dates("posixtime", args)
    _own_clock(t, "posixtime of")  # (it needs leap seconds, as juliandate does)
    _one(nargout)
    return _box(t, t.a / 1000.0)


@bi("juliandate")
def juliandate_(nargout, *args):
    """jd = juliandate(t, 'juliandate' or 'modifiedjuliandate'): days since noon, 24 November 4714 BCE, or since midnight,
    17 November 1858, in UTC; no time zone counts as UTC"""
    t = _dates("juliandate", args, 2)
    _own_clock(t, "juliandate of")
    _one(nargout)
    kind = "juliandate"
    if len(args) > 1:
        kind = _m._text(args[1]).lower() if _m._istext(args[1]) else ""
    if kind not in ("juliandate", "modifiedjuliandate"):
        raise _err("juliandate: the kind must be 'juliandate' or 'modifiedjuliandate'.")
    # (day 0 of 1970 is 2440587.5 and 40587)
    return _box(t, t.a / 86400000.0 + (2440587.5 if kind == "juliandate" else 40587.0))
