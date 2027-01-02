# time.tzset(): the zone read again from os.environ's TZ and TZDIR (lib/_pytime.py),
# run by test/stdlib-time-datetime.test.ts under several starting zones and compared
# with CPython's output there: local times, timezone, altzone, daylight and tzname
# (in time's dict, and what `from time import` took before), strftime's %Z, mktime
# (its kept offset survives tzset, as glibc's), datetime's local times, glibc's
# readings of odd TZ values, TZDIR, and TZ unset (/etc/localtime).
import datetime as D
import os
import time
from time import timezone as timezone_before


def show(label, f):
    try:
        print(label, "->", f())
    except Exception as e:
        print(label, "raises", type(e).__name__, str(e)[:90])


def state(tz):
    show(tz + " tzset", time.tzset)
    show(tz + " localtime(0)", lambda: (tuple(time.localtime(0)), time.localtime(0).tm_zone, time.localtime(0).tm_gmtoff))
    show(tz + " localtime(summer)", lambda: (tuple(time.localtime(1593604800)), time.localtime(1593604800).tm_zone))
    show(tz + " zone attributes", lambda: (time.timezone, time.altzone, time.daylight, time.tzname))
    show(tz + " in dir", lambda: "tzname" in dir(time))
    show(tz + " strftime %Z %z", lambda: time.strftime("%Z %z", time.localtime(0)))
    show(tz + " strftime %Z tuple", lambda: time.strftime("%Z", (2020, 1, 1, 0, 0, 0, 0, 1, 0)))
    show(tz + " mktime", lambda: time.mktime((2020, 1, 1, 12, 0, 0, 0, 1, -1)))
    show(tz + " mktime repeated", lambda: time.mktime((2020, 10, 25, 2, 30, 0, 0, 1, -1)))
    show(tz + " ctime", lambda: time.ctime(0))
    show(tz + " datetime fromtimestamp", lambda: D.datetime.fromtimestamp(0))
    show(tz + " datetime timestamp", lambda: D.datetime(2020, 7, 1, 12).timestamp())


# (the host's TZ, as read at import, with another TZDIR: not read again)
os.environ["TZDIR"] = "/nonexistent-zone-dir"
state("host's TZ")
del os.environ["TZDIR"]

for tz in ["GMT+5", "America/New_York", ":Europe/Berlin", "Australia/Lord_Howe", "Asia/Kolkata", "EST5EDT,M3.2.0,M11.1.0",
           "<+1030>-10:30<+11>-11,M10.1.0,M4.1.0", "", "Foo/Bar", "UTC+05", "/usr/share/zoneinfo/Europe/Dublin", "Etc/GMT-3"]:
    os.environ["TZ"] = tz
    state(repr(tz))

# (TZDIR, read again too: a zone name with no file there is read as a rule)
os.environ["TZ"] = "America/New_York"
os.environ["TZDIR"] = "/nonexistent-zone-dir"
state("TZDIR missing")
os.environ["TZDIR"] = "/usr/share/zoneinfo"
state("TZDIR given")
del os.environ["TZDIR"]

# (TZ the same as the one last read, as glibc compares them (an empty TZ is
# "Universal", a leading ":" dropped): not read again, though TZDIR changed)
def again(a, b):
    os.environ.pop("TZDIR", None)
    os.environ["TZ"] = a
    time.tzset()
    os.environ["TZDIR"] = "/nonexistent-zone-dir"
    os.environ["TZ"] = b
    time.tzset()
    show("%r then %r" % (a, b), lambda: (time.tzname, time.timezone, time.localtime(0).tm_hour))


for a, b in [("Asia/Kolkata", "Asia/Kolkata"), (":America/New_York", "America/New_York"), ("America/New_York", ":America/New_York"),
             ("Asia/Kolkata", "America/New_York"), ("", "Universal"), ("Asia/Kolkata", ""), ("Asia/Kolkata", "Universal"),
             (":", "Universal"), (":", ""), ("Universal", ":Universal"), ("Europe/Berlin", ":")]:
    again(a, b)
os.environ["TZ"] = "Asia/Kolkata"
del os.environ["TZDIR"]
show("Kolkata, TZDIR unset again", lambda: (time.tzset(), time.tzname))

# (mktime's kept offset, from the zone before tzset: glibc's survives it)
os.environ["TZ"] = "Europe/Berlin"
time.tzset()
time.mktime((2020, 7, 1, 12, 0, 0, 0, 1, -1))
os.environ["TZ"] = "UTC"
time.tzset()
os.environ["TZ"] = "Europe/Berlin"
time.tzset()
show("kept offset repeated", lambda: time.mktime((2020, 10, 25, 2, 30, 0, 0, 1, -1)))

# (TZ unset: /etc/localtime, as glibc reads it)
del os.environ["TZ"]
state("TZ unset")
print("from time import, before:", timezone_before)
