"""time under the zones of the B2013 audit: a POSIX rule whose 1970 start
falls before 1970, and TZif files (written by this file under CPython with
--write DIR: the times before a file's first transition, and a file with no
transitions but a footer). stdlib-time-datetime.test.ts runs it on both
sides under each TZ."""
import struct
import sys
import time as T


def tzif(version, times, idx, types, footer=""):
    abbrs, ai = b"", []
    for _, _, a in types:
        a = a.encode() + b"\0"
        p = abbrs.find(a)
        if p < 0:
            p, abbrs = len(abbrs), abbrs + a
        ai.append(p)

    def block(tsize):
        h = b"TZif" + (b"\0" if version == 1 else str(version).encode()) + b"\0" * 15
        h += struct.pack(">6l", 0, 0, 0, len(times), len(types), len(abbrs))
        body = struct.pack(">%d%s" % (len(times), "q" if tsize == 8 else "l"), *times) + bytes(idx)
        for (u, d, _), p in zip(types, ai):
            body += struct.pack(">lBB", u, d, p)
        return h + body + abbrs
    data = block(4)
    if version >= 2:
        data += block(8) + b"\n" + footer.encode() + b"\n"
    return data


FILES = {
    # (the audit's: XDT is type 0, the first transition is to XST)
    "before-first": tzif(1, [86400], [1], [(3600, 1, "XDT"), (0, 0, "XST")]),
    # (the first standard type is not type 0 nor the first transition's)
    "before-first-order": tzif(2, [86400, 200000], [0, 1], [(3600, 1, "XDT"), (5400, 1, "YDT"), (1800, 0, "YST"), (0, 0, "XST")]),
    "all-dst": tzif(1, [86400], [1], [(5400, 1, "YDT"), (3600, 1, "XDT")]),
    # (no transitions: the footer is not used)
    "footer-only": tzif(2, [], [], [(0, 0, "XST")], footer="XST0XDT,M3.2.0,M11.1.0"),
    "footer-only-order": tzif(2, [], [], [(3600, 1, "XDT"), (1800, 0, "YST")], footer="XST0XDT,M3.2.0,M11.1.0"),
    # (and %Z of a bare tuple names the file's type, not the footer's)
    "footer-only-name": tzif(2, [], [], [(1800, 0, "YST")], footer="XST0"),
}

if sys.argv[1:2] == ["--write"]:
    for name, data in FILES.items():
        with open(sys.argv[2] + "/" + name, "wb") as f:
            f.write(data)
    sys.exit()

for t in (-86400 * 4000, -86400 * 400, -522001, -522000, -90001, -90000, -18001, -18000, -7200, -3601, -3600, -1, 0, 1,
          18000, 86399, 86400, 199999, 200000, 15638400, 10**9):
    lt = T.localtime(t)
    print(t, tuple(lt), lt.tm_zone, lt.tm_gmtoff)
for tup in ((1970, 1, 1, 0, 0, 0, 3, 1, -1), (1969, 12, 31, 23, 30, 0, 2, 365, -1), (1970, 7, 1, 12, 0, 0, 2, 182, -1),
            (1970, 1, 1, 12, 0, 0, 3, 1, 0), (1970, 1, 1, 12, 0, 0, 3, 1, 1)):
    try:
        print(tup, T.mktime(tup))
    except OverflowError as e:
        print(tup, "raises OverflowError")
print(T.strftime("%Z|%z", T.localtime(0)), T.strftime("%Z|%z", T.localtime(15638400)))
for t in (-7200, 0, 15638400):
    bare = tuple(T.localtime(t))
    print("bare %Z", t, T.strftime("%Z", bare), T.strftime("%Z", bare[:8] + (0,)), T.strftime("%Z", bare[:8] + (1,)))
