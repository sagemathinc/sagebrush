"""timetable, table2timetable, timetable2table, istimetable, eventtable, timerange, withtol, labels, containsrange, overlapsrange
and withinrange (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

The code is in _timetable.py.  It needs the table's file, which registers its own functions, so the first call imports it."""

from _matlab_fn import bi, bs


@bs("timerange")
def timerange_(start, *args):
    """timerange(start, end, intervalType) or (start, end, unitOfTime) or (period, unitOfTime): a subscript for the rows
    whose times are in the range"""
    from _matlab_fn import _timetable
    return _timetable.timerange_(start, *args)


@bs("withtol")
def withtol_(times, tol):
    """withtol(rowTimes, tol): a subscript for the rows whose times are within the duration tol of one of rowTimes"""
    from _matlab_fn import _timetable
    return _timetable.withtol_(times, tol)


@bs("labels")
def labels_(v):
    """labels(rowTimes): a subscript for the rows of a timetable with these numbers as row times, not at these positions"""
    from _matlab_fn import _timetable
    return _timetable.labels_(v)


@bs("timetable")
def timetable_(*args):
    """timetable(rowTimes, var1, ..., varN, Name=Value), or the variables with RowTimes, SampleRate or TimeStep: a table
    whose rows have times"""
    from _matlab_fn import _timetable
    return _timetable.timetable_(*args)


@bs("table2timetable")
def table2timetable_(t, *args):
    """table2timetable(T, Name=Value): the first datetime or duration variable becomes the row times, or those that
    RowTimes, RowTimesVariable, RowTimesValues, SampleRate or TimeStep say"""
    from _matlab_fn import _timetable
    return _timetable.table2timetable_(t, *args)


@bs("timetable2table")
def timetable2table_(tt, *args):
    """timetable2table(TT, ConvertRowTimes=tf): a table whose first variable is the row times, or without them"""
    from _matlab_fn import _timetable
    return _timetable.timetable2table_(tt, *args)


@bs("istimetable")
def istimetable_(x):
    """istimetable(A): whether A is a timetable"""
    from _matlab_fn import _timetable
    return _timetable.istimetable_(x)


@bs("eventtable")
def eventtable_(times, *args):
    """eventtable(eventTimes, EventLabels=labels, EventLengths=lengths): a table of labeled events"""
    from _matlab_fn import _timetable
    return _timetable.eventtable_(times, *args)


@bi("containsrange")
def containsrange_(nargout, tt, what):
    """[tf, rows] = containsrange(TT, range): whether the range of the row times contains the range, timetable or time; and which rows are in it"""
    from _matlab_fn import _timetable
    return _timetable.containsrange_(nargout, tt, what)


@bi("overlapsrange")
def overlapsrange_(nargout, tt, what):
    """[tf, rows] = overlapsrange(TT, range): whether the range of the row times and the other have a time in common; and which rows are in it"""
    from _matlab_fn import _timetable
    return _timetable.overlapsrange_(nargout, tt, what)


@bi("withinrange")
def withinrange_(nargout, tt, what):
    """[tf, rows] = withinrange(TT, range): whether all row times are in the range, or equal to the time; and which rows are"""
    from _matlab_fn import _timetable
    return _timetable.withinrange_(nargout, tt, what)
