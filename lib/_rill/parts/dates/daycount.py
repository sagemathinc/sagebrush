"""Whole-number calendar. A day is an int: days since 1970-01-01. Steps K1-K6 of BASIS.md."""
import bisect

from ...adapt import NotSupported


def is_leap(y):
    return y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)


def _new_year(y):
    """Days from 0000-01-01 to 1 January of y: 365 for each year and one for each leap year in [0, y)."""
    return 365 * y - (-y // 4) + (-y // 100) - (-y // 400)


_SHIFT = _new_year(1970)


def _totals(feb):
    out = [0]
    for n in (31, feb, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31):
        out.append(out[-1] + n)
    return out


_BEFORE = {False: _totals(28), True: _totals(29)}


def month_length(y, m):
    t = _BEFORE[is_leap(y)]
    return t[m] - t[m - 1]


def day_number(y, m, d):
    """Day of y-m-d; m in 1..12; a d past the end of the month counts on into the next one."""
    return _new_year(y) - _SHIFT + _BEFORE[is_leap(y)][m - 1] + d - 1


def year_of(day):
    """(year, day of the year from 0)."""
    n = day + _SHIFT
    y = n * 400 // 146097
    start = _new_year(y)
    while n < start:
        y -= 1
        start = _new_year(y)
    while n - start >= 365 + is_leap(y):
        start += 365 + is_leap(y)
        y += 1
    return y, n - start


def civil(day):
    """(year, month, day of the month, day of the year from 0)."""
    y, k = year_of(day)
    if y > 2**31 - 1:  # J8
        raise NotSupported("a date after the year 2147483647")
    t = _BEFORE[is_leap(y)]
    m = bisect.bisect_right(t, k)
    return y, m, k - t[m - 1] + 1, k


def weekday(day):
    """0 for Sunday to 6 for Saturday; day 0 was a Thursday."""
    return (day + 4) % 7


def week_from(day, yday, first):
    """Week of the year, weeks starting on weekday `first`; days before the first such day are week 0."""
    return (yday + 7 - (weekday(day) - first) % 7) // 7


def iso_week(day):
    """(year, week) of ISO 8601: a week belongs to the year that holds its Thursday."""
    y, k = year_of(day - (day + 3) % 7 + 3)
    return y, k // 7 + 1


# Years are kept as 32-bit counts from 1900; the lowest such number stands for a missing one.
LOW_YEAR = 1900 - 2**31
HIGH_YEAR = 1900 + 2**31 - 1
FIRST_DAY = day_number(LOW_YEAR, 1, 1)
LAST_DAY = day_number(HIGH_YEAR, 12, 31)
