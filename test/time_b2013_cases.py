"""time: the B2013 audit's correctness findings under TZ=UTC, compared with
CPython 3.14 on glibc (stdlib-time-datetime.test.ts runs both)."""
import time as T

B = (1970, 1, 1, 0, 0, 0, 3, 1, 0)


def show(label, f):
    try:
        r = repr(f())
    except Exception as e:
        r = "raises %s" % type(e).__name__
    print(label, r)


# 1. a 0 flag on %s pads with zeros before the sign
for s in (-1, -12345, 0, 7):
    for fmt in ("%s", "%3s", "%03s", "%05s", "%08s", "%_5s", "%-5s", "%0s", "%01s"):
        show("1 %d %s" % (s, fmt), lambda: T.strftime(fmt, T.gmtime(s)))


# 5. struct_time reads its dict's stored entries, not a subclass's methods
class D(dict):
    def __getitem__(self, k): return "override"
    def __contains__(self, k): return False
    def __len__(self): return 0


show("5 zone", lambda: T.struct_time(B, D(tm_zone="original")).tm_zone)
show("5 gmtoff", lambda: T.struct_time(B, D(tm_gmtoff=3600)).tm_gmtoff)
show("5 both", lambda: (lambda st: (st.tm_zone, st.tm_gmtoff))(T.struct_time(B, D(tm_zone="Z", tm_gmtoff=60))))

# 6. mktime: tm_mon and tm_yday are C ints (month -2**31 wraps)
for mon in (-2**31, -2**31 + 1, 2**31 - 1, -2**31 + 12, 0, 13):
    show("6 mon %d" % mon, lambda: T.mktime((1970, mon, 1, 0, 0, 0, 3, 1, 0)))
for yday in (-2**31, 2**31 - 1, 0):
    show("6 yday %d" % yday, lambda: T.mktime((1970, 1, 1, 0, 0, 0, 3, yday, 0)))

# 7. %z reads tm_gmtoff as a C int
for off in (2**32, 2**32 + 3600, 2**31, 2**31 - 1, -2**31, -2**31 - 1, -(2**32), 99 * 3600 + 59 * 60, -3600, 2**40 + 60):
    show("7 %d" % off, lambda: T.strftime("%z|%5z|%_7z|%-z", T.struct_time(B + ("UTC", off))))

# 8. the ISO year after 2**31 - 1 wraps
for wday, yday, mday in ((0, 365, 31), (1, 365, 31), (2, 365, 31), (3, 365, 31), (0, 364, 30), (1, 363, 29)):
    tm = (2**31 - 1, 12, mday, 0, 0, 0, wday, yday, 0)
    show("8 wday=%d yday=%d" % (wday, yday), lambda: T.strftime("%G|%g|%V|%Y|%y", tm))
show("8 gmtime", lambda: T.strftime("%G|%g|%V", T.gmtime(67767976233446400)))
