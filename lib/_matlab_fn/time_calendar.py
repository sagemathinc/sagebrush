"""time (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call)."""

import numpy as np
from _matlab import _err
from _matlab_datetime import CalDuration, Duration
from _matlab_fn import bs


@bs("time")
def time_(d):
    """the hours, minutes and seconds of each element of a calendarDuration array, as a duration array of its size"""
    if type(d) is not CalDuration:
        raise _err("time: the input must be a calendarDuration array.")
    if not np.isfinite(d.a).all():
        # (time's page doesn't say what a missing element gives)
        raise _err("time: calendar durations that are NaN or infinite are not supported in Sagebrush yet.")
    # (+ 0.0: the time of -caldays(1) is 0, not -0)
    return Duration(d.a[:, 2] + 0.0, d.shape)
