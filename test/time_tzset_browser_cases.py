# time.tzset() as a browser (lib/_pytime.py): a TZ set in os.environ read as
# glibc reads it with the pinned zone data as its zone files, compared by
# test/stdlib-time-datetime.test.ts with CPython reading the same files
# (TZDIR); TZ unset again is the zone Intl names, as at import.
import os
import time

start = (time.timezone, time.altzone, time.tzname, tuple(time.localtime(0)))


def show(label, f):
    try:
        print(label, "->", f())
    except Exception as e:
        print(label, "raises", type(e).__name__, str(e)[:90])


for tz in ["GMT+5", "America/New_York", ":Europe/Berlin", "Australia/Lord_Howe", "Asia/Kolkata", "EST5EDT,M3.2.0,M11.1.0",
           "", "Universal", "Nowhere/Zone", "/usr/share/zoneinfo/Asia/Tokyo", "Europe/../Asia/./Tokyo", "/usr/share/zoneinfo/../zoneinfo/Asia/Tokyo", "Asia//Tokyo", "Etc/GMT-3"]:
    os.environ["TZ"] = tz
    show(repr(tz), lambda: (time.tzset(), tuple(time.localtime(0)), time.localtime(1593604800).tm_zone, time.timezone, time.altzone,
                            time.daylight, time.tzname, time.strftime("%Z", (2020, 1, 1, 0, 0, 0, 0, 1, 0))))
del os.environ["TZ"]
time.tzset()
print("TZ unset: the zone at import:", (time.timezone, time.altzone, time.tzname, tuple(time.localtime(0))) == start)
