"""Observable values and exception types from CPython's C _datetime."""
from datetime import UTC, date, datetime, time, timedelta, timezone, tzinfo
import sys


def show(label, fn):
    try:
        print(label, repr(fn()))
    except Exception as exc:
        print(label, 'raises', type(exc).__name__)


def forbidden(*args, **kwargs):
    raise AssertionError('subclass override called')


class FloatValue(float):
    __float__ = __mul__ = __rmul__ = __add__ = __radd__ = forbidden


class IntValue(int):
    def __mul__(self, factor):
        return 3 * factor


class NonIntegralProduct(int):
    def __mul__(self, factor):
        return 1.25


class DateFields(date):
    year = month = day = property(forbidden)


class TimeFields(time):
    hour = minute = second = microsecond = fold = tzinfo = property(forbidden)
    utcoffset = tzname = forbidden


class HiddenDateSlots(date):
    def __getattribute__(self, name):
        if name in ('_year', '_month', '_day'):
            forbidden()
        return object.__getattribute__(self, name)


class OrdinalDate(DateFields):
    toordinal = fromordinal = forbidden


class OrdinalDateTime(datetime):
    toordinal = combine = forbidden
    utcoffset = forbidden


class DeltaFields(timedelta):
    days = seconds = microseconds = property(forbidden)
    _to_microseconds = __neg__ = __rsub__ = __radd__ = forbidden


class HiddenDeltaSlots(DeltaFields):
    def __getattribute__(self, name):
        if name in ('_days', '_seconds', '_microseconds'):
            forbidden()
        return object.__getattribute__(self, name)


class FormatFields(datetime):
    year = month = day = hour = minute = second = microsecond = tzinfo = property(forbidden)
    utcoffset = tzname = dst = forbidden


class HiddenFormatSlots(FormatFields):
    def __getattribute__(self, name):
        if name in ('_year', '_month', '_day', '_hour', '_minute', '_second',
                    '_microsecond', '_tzinfo'):
            forbidden()
        return object.__getattribute__(self, name)


class CustomTuple(FormatFields):
    def timetuple(self):
        return (7, 2, 3, 4, 5, 6, 0, 34, -1)


class Fixed(tzinfo):
    def utcoffset(self, dt):
        return DeltaFields(seconds=-30, microseconds=-1)

    def tzname(self, dt):
        return 'fixed%name'

    def dst(self, dt):
        return DeltaFields(0)


class AlwaysEqualOffset(timedelta):
    __hash__ = timedelta.__hash__

    def __eq__(self, other):
        return True

    def __ne__(self, other):
        return False

    def __rsub__(self, other):
        return timedelta(0)


class NeverEqualOffset(timedelta):
    __hash__ = timedelta.__hash__

    def __eq__(self, other):
        return False

    def __ne__(self, other):
        return True


class ZeroNeverEqual(tzinfo):
    def utcoffset(self, dt):
        return NeverEqualOffset(0)


class MicroEast(tzinfo):
    def utcoffset(self, dt):
        return AlwaysEqualOffset(microseconds=1)


class DayOffset(tzinfo):
    def utcoffset(self, dt):
        return timedelta(days=1)


class SubtractForbidden(datetime):
    __sub__ = __rsub__ = forbidden


class OffsetOverride(datetime):
    def utcoffset(self):
        return timedelta(microseconds=3)


class ReplaceForbidden(datetime):
    replace = forbidden


class OffsetForbidden(tzinfo):
    utcoffset = forbidden


class NoOffset(tzinfo):
    def utcoffset(self, dt):
        return None


class FoldOneForbidden(tzinfo):
    def utcoffset(self, dt):
        if dt.fold:
            forbidden()
        return timedelta(microseconds=1)


class SlotYear(date):
    __slots__ = ('_year',)


class SlotFold(datetime):
    __slots__ = ('_fold',)


class SlotTzinfo(datetime):
    __slots__ = ('_tzinfo',)


class SlotDays(timedelta):
    __slots__ = ('_days',)


class SlotAll(datetime):
    __slots__ = ('_year', '_month', '_day', '_hour', '_minute', '_second',
                 '_microsecond', '_tzinfo', '_fold', '_hashcode')


class SlotClock(time):
    __slots__ = ('_hour', '_minute', '_second', '_microsecond', '_tzinfo', '_fold',
                 '_hashcode')


class StateForbidden(datetime):
    _getstate = forbidden

    def utcoffset(self):
        return timedelta(0)


class HiddenStateSlots(datetime):
    def __getattribute__(self, name):
        if name.startswith('_') and name not in ('__class__', '_hashcode'):
            forbidden()
        return object.__getattribute__(self, name)

    def _getstate(self, protocol=3):
        return datetime(2024, 1, 2).__reduce_ex__(protocol)[1]


class HiddenClockSlots(time):
    def __getattribute__(self, name):
        if name.startswith('_') and name not in ('__class__', '_hashcode'):
            forbidden()
        return object.__getattribute__(self, name)


def utc_cases():
    show('1 cancellation', lambda: timedelta(seconds=1, milliseconds=-999.9985))
    show('1 large mixed units', lambda: timedelta(seconds=1e12, minutes=1e-8))
    show('1 exact component cancellation', lambda: timedelta(microseconds=10**30, milliseconds=-10**27, seconds=1e-6))
    show('1 even tie', lambda: timedelta(microseconds=2, seconds=0.0000005))
    show('1 odd tie', lambda: timedelta(microseconds=1, seconds=0.0000005))
    show('1 negative odd tie', lambda: timedelta(microseconds=-1, seconds=-0.0000005))
    show('1 fractional carry', lambda: timedelta(seconds=0.00000025, minutes=1.25e-8))
    show('1 float subclass', lambda: timedelta(milliseconds=FloatValue(1.5)))
    show('1 int subclass multiplication', lambda: timedelta(milliseconds=IntValue(1)))
    show('1 nonintegral int subclass product', lambda: timedelta(milliseconds=NonIntegralProduct(1)))
    show('1 infinite', lambda: timedelta(weeks=float('inf')))
    show('1 nan', lambda: timedelta(days=float('nan')))
    show('1 overflow', lambda: timedelta(days=1e9))

    utc = time(tzinfo=UTC)
    east = timezone(timedelta(seconds=1))
    west = timezone(timedelta(seconds=-1))
    show('2 second inequality', lambda: time(tzinfo=east) == utc)
    show('2 second order', lambda: time(tzinfo=east) < utc < time(tzinfo=west))
    show('2 second lookup', lambda: {time(0, 0, 1, tzinfo=east): 42}.get(utc))
    show('2 no day wrap', lambda: time(tzinfo=east) < time(23, 59, 59, tzinfo=UTC))
    show('2 normalized hash below day', lambda: hash(time(tzinfo=east)) == hash(timedelta(seconds=-1)))
    show('2 normalized hash above day', lambda: hash(time(23, 59, 59, 999999, tzinfo=west)) == hash(timedelta(days=1, microseconds=999999)))
    fraction = timezone(timedelta(microseconds=1))
    show('2 fractional comparison', lambda: (time(tzinfo=fraction) == utc, time(0, 0, 0, 1, fraction) == utc))
    show('2 fractional normalized hash', lambda: hash(time(0, 0, 0, 1, fraction, fold=1)) == hash(utc))
    show('2 offset-naive order', lambda: time(tzinfo=east) < time())
    y = datetime(2024, 1, 2, tzinfo=UTC)
    x = datetime(2024, 1, 2, tzinfo=MicroEast())
    z = y - timedelta(microseconds=1)
    show('2 offset subclass datetime comparison', lambda: (x == y, x != y, x < y, x == z, x != z))
    show('2 offset subclass datetime hash', lambda: (hash(x) == hash(z), hash(x) == hash(y)))
    x = SubtractForbidden(2024, 1, 2, tzinfo=timezone(timedelta(seconds=1)))
    show('2 datetime subclass offset comparison', lambda: (x == z, x < y, y > x))
    show('2 offset subclass fold check', lambda: datetime(2024, 1, 2, tzinfo=ZeroNeverEqual()) == y)
    x = OffsetOverride(2024, 1, 2, tzinfo=fraction)
    w = datetime(2024, 1, 2, tzinfo=timezone(timedelta(microseconds=3)))
    show('2 utcoffset override comparison', lambda: (x == w, x == z, w == z, hash(x) == hash(z), {x: 'hit'}.get(z)))
    x = ReplaceForbidden(2024, 1, 2, fold=1, tzinfo=timezone(timedelta(hours=1)))
    w = datetime(2024, 1, 1, 23, tzinfo=UTC)
    show('2 fold 1 without replace', lambda: (x == w, hash(x) == hash(w)))
    x = datetime(2024, 1, 2, tzinfo=FoldOneForbidden())
    show('2 distinct instants skip the fold probe', lambda: (x == y, x != y))
    show('2 equal instants probe the other fold', lambda: x == z)

    x = datetime(2024, 1, 2, tzinfo=DayOffset())
    show('3 day offset to local', lambda: x.astimezone().isoformat())
    show('3 day offset to UTC', lambda: x.astimezone(UTC).isoformat())
    show('3 day offset to its own tzinfo', lambda: x.astimezone(x.tzinfo) is x)
    for tz in (OffsetForbidden(), NoOffset()):
        x = datetime(2024, 1, 2, tzinfo=tz)
        show('3 own tzinfo before utcoffset ' + type(tz).__name__, lambda: x.astimezone(tz) is x)

    show('4 date minus datetime', lambda: date(2024, 1, 1) - datetime(2024, 1, 1))
    show('4 subclass minus datetime subclass', lambda: DateFields(2024, 1, 1) - OrdinalDateTime(2024, 1, 1))
    show('4 datetime minus date', lambda: datetime(2024, 1, 1) - date(2024, 1, 1))
    show('4 date minus date', lambda: date(2024, 1, 2) - date(2024, 1, 1))

    d = DateFields(2024, 2, 29)
    t = TimeFields(13, 14, 15, 16, UTC, fold=1)
    show('5 date properties', lambda: datetime.combine(d, time()).isoformat())
    show('5 stored date fields', lambda: datetime.combine(HiddenDateSlots(2024, 2, 29), t).isoformat())
    show('5 time properties', lambda: datetime.combine(date(2024, 2, 29), t).isoformat())
    show('5 explicit tzinfo and fold', lambda: (datetime.combine(d, t, None).isoformat(), datetime.combine(d, t, None).fold))
    show('5 subclass result', lambda: (type(FormatFields.combine(d, t)).__name__, FormatFields.combine(d, t).isoformat()))

    d = OrdinalDate(2024, 1, 2)
    dt = OrdinalDateTime(2024, 1, 2, 0, 0, 0, 1, UTC, fold=1)
    delta = DeltaFields(days=1, microseconds=2)
    show('6 date add', lambda: (d + delta).isoformat())
    show('6 date reverse add', lambda: (delta + d).isoformat())
    show('6 date subtract delta', lambda: (d - delta).isoformat())
    show('6 date difference', lambda: d - OrdinalDate(2024, 1, 1))
    show('6 weekdays', lambda: (d.weekday(), d.isoweekday(), dt.weekday(), dt.isoweekday()))
    show('6 ctime', lambda: (d.ctime(), dt.ctime()))
    show('6 datetime add and fold', lambda: ((dt + delta).isoformat(), (dt + delta).fold))
    show('6 datetime subtract delta', lambda: (dt - delta).isoformat())
    show('6 datetime difference', lambda: dt - OrdinalDateTime(2024, 1, 1, tzinfo=timezone(timedelta(hours=1))))
    show('6 datetime overflow', lambda: datetime.min - timedelta.max)

    show('7 positive components', lambda: DeltaFields(1, 2, 300000).total_seconds())
    show('7 negative normalized components', lambda: DeltaFields(days=-1, microseconds=1).total_seconds())
    show('7 large components', lambda: DeltaFields(999999999, 86399, 999999).total_seconds())
    show('7 stored delta fields', lambda: HiddenDeltaSlots(microseconds=1).total_seconds())

    dt = HiddenFormatSlots(99, 1, 2, 3, 4, 5, 6, Fixed())
    show('8 datetime isoformat', lambda: dt.isoformat())
    show('8 datetime strftime', lambda: dt.strftime('%Y|%F|%H|%f|%z|%:z|%Z'))
    show('8 time isoformat', lambda: TimeFields(3, 4, 5, 6, Fixed()).isoformat())
    show('8 time strftime', lambda: t.strftime('%H|%f|%z|%:z|%Z'))
    show('8 date isoformat', lambda: (HiddenDateSlots(2024, 1, 2).isoformat(), str(HiddenDateSlots(2024, 1, 2))))
    show('8 date strftime', lambda: (HiddenDateSlots(2024, 1, 2).strftime('%Y-%m-%d'), format(HiddenDateSlots(2024, 1, 2), '%F')))
    show('9 date slot', lambda: (SlotYear(2024, 1, 2).isoformat(), SlotYear(2024, 1, 2).strftime('%Y-%m-%d')))
    x = SlotFold(2024, 1, 2, fold=1)
    show('9 datetime fold slot hash', lambda: hash(x) == hash(datetime(2024, 1, 2)))
    x = SlotFold(2024, 1, 2, tzinfo=timezone(timedelta(microseconds=1)))
    show('9 datetime fold slot equality', lambda: x == datetime(2024, 1, 1, 23, 59, 59, 999999, UTC))
    x = SlotTzinfo(2024, 1, 2, tzinfo=UTC)
    show('9 datetime tzinfo slot', lambda: x.astimezone(timezone.utc) is x)
    show('9 timedelta slot', lambda: (SlotDays(microseconds=1).total_seconds(), (date(2024, 1, 1) + SlotDays(1)).isoformat()))
    x = SlotAll(2024, 1, 2, 3, 4, 5, 6, timezone(timedelta(hours=1)), fold=1)
    w = datetime(2024, 1, 2, 2, 4, 5, 6, UTC)
    show('9 all datetime slots', lambda: (x.isoformat(), x.strftime('%F %f %z'), x == w, hash(x) == hash(w),
                                          (x + timedelta(1)).isoformat(), x - w, x.astimezone(UTC).isoformat(),
                                          x.ctime(), x.toordinal(), x.timetuple()[:6]))
    t = SlotClock(3, 4, 5, 6, timezone(timedelta(hours=1)), fold=1)
    show('9 all time slots', lambda: (t.isoformat(), t.strftime('%H %f %z'), t == time(2, 4, 5, 6, UTC),
                                      hash(t) == hash(time(2, 4, 5, 6, UTC)),
                                      datetime.combine(date(2024, 1, 2), t).isoformat()))
    show('9 naive hash without _getstate', lambda: hash(StateForbidden(2024, 1, 2)) == hash(datetime(2024, 1, 2)))
    show('10 naive datetime hash stored fields', lambda: hash(HiddenStateSlots(2024, 1, 2)) == hash(datetime(2024, 1, 2)))
    show('10 naive time hash stored fields', lambda: hash(HiddenClockSlots(3, 4, 5, 6)) == hash(time(3, 4, 5, 6)))
    show('8 timetuple override', lambda: CustomTuple(2024, 1, 1, microsecond=123).strftime('%Y|%F|%H|%f'))


def local_cases(gap, overlap):
    for fold in (0, 1):
        x = datetime(*gap, microsecond=123456, fold=fold)
        show('3 gap fold ' + str(fold), lambda: x.astimezone().isoformat())
        show('3 explicit UTC fold ' + str(fold), lambda: x.astimezone(UTC).isoformat())
        show('3 aware source fold ' + str(fold), lambda: x.astimezone(UTC).astimezone().isoformat())
        x = datetime(*overlap, fold=fold)
        show('3 overlap fold ' + str(fold), lambda: x.astimezone().isoformat())


zone = sys.argv[1]
if zone == 'America/New_York':
    local_cases((2024, 3, 10, 2, 30), (2024, 11, 3, 1, 30))
elif zone == 'Australia/Lord_Howe':
    local_cases((2024, 10, 6, 2, 15), (2024, 4, 7, 1, 45))
elif zone == 'Pacific/Apia':
    # Apia skipped all of 2011-12-30 and repeated the 03:00 hour in April 2011.
    local_cases((2011, 12, 30, 12, 0), (2011, 4, 2, 3, 30))
else:
    utc_cases()
