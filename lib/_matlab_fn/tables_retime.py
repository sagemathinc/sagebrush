"""retime, synchronize, lag and isregular (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

The code is in _timetable_retime.py.  It needs the table's file, which registers its own functions, so the first call imports it."""

from _matlab_fn import bi, bs


@bs("retime")
def retime_(tt, *args):
    """retime(TT, newTimeStep or newTimes, method, Name=Value): the data at new row times, filled, interpolated or taken
    together in bins of time"""
    from _matlab_fn import _timetable_retime
    return _timetable_retime.retime_(tt, *args)


@bs("synchronize")
def synchronize_(*args):
    """synchronize(TT1, ..., TTN, newTimeBasis, newTimeStep or newTimes, method, Name=Value): all their variables, at the
    same row times"""
    from _matlab_fn import _timetable_retime
    return _timetable_retime.synchronize_(*args)


@bi("isregular")
def isregular_(nargout, a, unit=None):
    """[tf, dt] = isregular(TT or times, unit): whether the times go by one step, of time or of a calendar unit"""
    from _matlab_fn import _timetable_retime
    return _timetable_retime.isregular_(nargout, a, unit)


@bs("lag")
def lag_(tt, by=1.0):
    """lag(TT, n or dt): the data moved n rows, or the time dt, down over the same row times, which must be regular"""
    from _matlab_fn import _timetable_retime
    return _timetable_retime.lag_(tt, by)
