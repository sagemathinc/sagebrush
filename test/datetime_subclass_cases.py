# datetime's own fields and conversions, as CPython's C _datetime, whatever a subclass overrides: timestamp() with a
# subclass's __sub__, replace() and zoneinfo's fold with a subclass's field attributes, fromtimestamp() with a
# subclass's _fromtimestamp, the tzinfo check by type, and an int timestamp kept an int.
# test/datetime-subclass.test.ts; the .out is CPython 3.14.10's.
import time
from datetime import datetime as D, time as T, timedelta, timezone
from zoneinfo import ZoneInfo

z = ZoneInfo("America/New_York")


class Sub(D):
    def __sub__(self, o):
        return timedelta(0)


print("sub timestamp", Sub(2024, 11, 3, 1, 30, tzinfo=z, fold=1).timestamp(), Sub(2024, 1, 1, tzinfo=timezone.utc).timestamp())


class Display(D):
    microsecond = 0
    hour = 7


print("fold", Display.fromtimestamp(1730615400.25, z).isoformat(), Display.fromtimestamp(1730615400.25, z).fold)
d = Display(2024, 3, 4, 5, 6, 7, 250000, tzinfo=z)
print("replace", d.replace(day=9).isoformat(), d.replace(fold=1).isoformat(), d.timestamp())
print("naive timestamp", Display(2024, 3, 4, 5, 6, 7, 250000).timestamp() - D(2024, 3, 4, 5, 6, 7).timestamp())


class TDisplay(T):
    microsecond = 0
    tzinfo = None


print("time replace", TDisplay(1, 2, 3, 400000, tzinfo=timezone.utc).replace(hour=5).isoformat())


class OwnHelper(D):
    @classmethod
    def _fromtimestamp(cls, *a):
        return 0


r = OwnHelper.fromtimestamp(1730615400, z)
print("helper", type(r).__name__, r.isoformat(), r.fold)
u = OwnHelper.utcfromtimestamp(0) if hasattr(OwnHelper, "utcfromtimestamp") else None
print("helper utc", type(u).__name__, u)


class NotAZone:
    __class__ = ZoneInfo

    def fromutc(self, dt):
        return 42


try:
    print(D.fromtimestamp(1730615400, NotAZone()))
except TypeError as e:
    print("TypeError", e)
for v in (2**63 - 1, 2**63, -(2**63)):
    try:
        print(D.fromtimestamp(v, z))
    except (OSError, OverflowError, ValueError) as e:
        print(type(e).__name__, e)
print("int", D.fromtimestamp(1730615400, z).isoformat(), D.fromtimestamp(1730615400.5, z).isoformat())


# (round 2: only microsecond overridden, so zoneinfo's fold keeps the stored fraction; stored fields read past a
# subclass's __getattribute__; a subclass given fold only when it is 1; now() through datetime's own conversion)
class MicroOnly(D):
    microsecond = 0


m = MicroOnly.fromtimestamp(1730615400.25, z)
print("fold micro", m.isoformat(), m.fold)


class GT(T):
    microsecond = 250000

    def __getattribute__(self, n):
        return 0 if n == "_microsecond" else super().__getattribute__(n)


class GD(D):
    microsecond = 250000

    def __getattribute__(self, n):
        return 0 if n == "_microsecond" else super().__getattribute__(n)


print("getattribute", GT(1, 2, 3, 250000).replace(hour=5).isoformat(), GD(1970, 1, 1, 0, 0, 0, 250000).replace(day=2).isoformat(),
      GD(2024, 1, 1, 0, 0, 0, 250000, tzinfo=timezone.utc).timestamp())


class Pos(D):
    def __new__(cls, *a):
        return super().__new__(cls, *a)


class PosT(T):
    def __new__(cls, *a):
        return super().__new__(cls, *a)


print("positional", Pos(2024, 1, 2).replace(day=5), PosT(1).replace(hour=5))


class N(D):
    @classmethod
    def fromtimestamp(cls, *a):
        return 42


print("now", type(N.now(timezone.utc)).__name__)


# (round 2: aware timestamp() asks the tzinfo about the datetime itself; fold an index, 0 or 1, before a subclass is
# made)
class Stamp(D):
    pass


class StampZone(timezone.__base__):
    def utcoffset(self, dt):
        return timedelta(hours=1 if isinstance(dt, Stamp) else 0)


print("stamp zone", Stamp(1970, 1, 1, tzinfo=StampZone()).timestamp(), D(1970, 1, 1, tzinfo=StampZone()).timestamp())


class IndexZero:
    def __index__(self):
        return 0


class TSub(T):
    pass


for fold in (IndexZero(), True, 2, 1.0):
    for obj in (Pos(2024, 1, 2), TSub(1)):
        try:
            r = obj.replace(fold=fold)
            print("fold arg", type(fold).__name__, type(r).__name__, r.fold)
        except (TypeError, ValueError) as e:
            print("fold arg", type(fold).__name__, type(e).__name__, e)


# time.replace() reads time's own fields, not a subclass's properties.
class Minute(T):
    @property
    def minute(self): return 59
    @property
    def hour(self): return 23
    @property
    def second(self): return 58
    @property
    def microsecond(self): return 7


t = Minute(1, 2, 3, 4)
print("time replace", t.replace().isoformat(), t.replace(hour=5).isoformat(), t.replace(minute=9).isoformat(),
      type(t.replace()).__name__)


# fromtimestamp() builds the subclass once; its probes are plain datetimes (zoneinfo's fromutc and the fixed
# offset add their own, as CPython's).
class Count(D):
    calls = 0

    def __new__(cls, *a, **k):
        Count.calls += 1
        return super().__new__(cls, *a, **k)


for ts in (1730615400, 1730615400.25, 1730611800, 0):
    Count.calls = 0
    r = Count.fromtimestamp(ts, z)
    print("count zone", ts, r.isoformat(), r.fold, Count.calls)
    Count.calls = 0
    Count.fromtimestamp(ts, timezone.utc)
    print("count utc", ts, Count.calls)
