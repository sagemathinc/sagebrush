# Recorded with CPython 3.14.10 (Unicode 16.0.0); every group replays the same under it.
import sys

sys.tracebacklimit = 0
group = sys.argv[1]


def show(f, *args):
    try:
        print(ascii(f(*args)))
    except Exception as e:
        print(type(e).__name__ + ": " + str(e))


if group == "identifier":
    for s in ("\u1885", "A\xb7", "\u037a", "A\u037a", "A\u200c",
              "_", "A0", "0A", "A\n", "", "\U00010400"):
        show(str.isidentifier, s)
    class Text(str):
        pass
    show(str.isidentifier, Text("A\xb7"))
elif group == "numeric":
    for s in ("\u4e00", "\u96f6", "\u53c1", "\u4e00\u2155\U000104a0",
              "\u4e00a", "1\n", "", "\ud801", "\udca0"):
        show(str.isnumeric, s)
        show(str.isdecimal, s)
elif group == "version":
    show(str.isidentifier, "\u088f")
    show(str.isidentifier, "A\u088f")
    show(str.isnumeric, "\U00011de0")
    show(str.isdecimal, "\U00011de0")
    show(str.isdecimal, "\U00010d40")
    show(str.isidentifier, "A\U00010d40")
    show(str.isnumeric, "\U00010d40")
    show(int, "\U00010d41\U00010d42")
    show(float, "\U00010d41.\U00010d42")
elif group == "data":
    import unicodedata as u

    print(u.unidata_version)
    for c in ("A", "界", "\U00010d40", "\U00011de0", "\u088f", "\u0301",
              "\u00a1", "\uff21", "\ud800", "\U0001f642", "", "a\U0001f642", None):
        show(u.category, c)
        show(u.east_asian_width, c)
    for form, s in (
        ("NFC", "e\u0301"), ("NFD", "\u00e9"), ("NFKC", "①"), ("NFKD", "ﬃ"),
        ("NFD", "a\u0315\u0300"), ("NFD", "\u0315\u0300"),
        ("NFC", "A\u030b\u030a"), ("NFC", "A\u0327\u030a"),
        ("NFC", "\u0915\u093c"), ("NFC", "\u1100\u1161\u11a8"),
        ("NFD", "\uac01"), ("NFC", "\U00016121"), ("NFD", "\U00016121"),
        ("NFD", "\U00011b60\u0327\u0300"), ("NFD", "\ud800\u00e9"),
        ("NFC", "\u0315 \u0300"), ("NFC", "\u0b47\u0b3e"), ("NFC", "x\u0b47\u0b3ey"),
        ("NFC", "\uac00\u11a8"), ("NFKC", "\ufb03\ufb03\u0301"), ("NFD", "\u1e0b\u0323\u00e9\u0323"),
        ("NFC", "\u1100\u1161\u1100\u1161\u11a8"), ("bad", ""), ("nfc", "a"), ("NFC\0", "a"),
        (False, ""), ("NFC", 1),
        # (a boundary is judged by the decomposition's first code point: U+0F73 is class 0,
        # its decomposition starts with a class-129 mark)
        ("NFD", "a\u0f72\u0f73"), ("NFC", "a\u0f72\u0f73"), ("NFKD", "\u0f72\u0f73"),
        # (a canonical recomposition doesn't decide a compatibility one: U+1E9B stays under
        # NFC, becomes U+1E61 under NFKC)
        ("NFC", "\u1e9b"), ("NFKC", "\u1e9b"), ("NFD", "\u1e9b"), ("NFKD", "\u1e9b"),
        # (a code point that recomposes to itself, but whose decomposition starts with the
        # second of a pair, composes with what precedes it)
        ("NFC", "\U0001138b\U000113c5"), ("NFKC", "\U0001611e\U00016123"), ("NFC", "\U00016d63\U00016d68"),
    ):
        show(u.normalize, form, s)
    for form, s in (
        ("NFC", "a"), ("NFC", ""), ("bad", ""), ("bad", "a"), ("nfc", "a"), (False, ""), ("NFC", 1),
        ("NFC", "e\u0301"), ("NFD", "e\u0301"), ("NFC", "\u00e9"), ("NFD", "\u00e9"),
        ("NFC", "\u1e9b"), ("NFKC", "\u1e9b"), ("NFKD", "\u1e9b\u0323"), ("NFD", "a\u0f72\u0f73"),
        ("NFC", "\uac01"), ("NFD", "\uac01"), ("NFKC", "\uff21"), ("NFC", "\uff21"),
        ("NFC", "\U0001138b\U000113c5"), ("NFKC", "\U0001138b\U000113c5"), ("NFC", "\U0001611e\U00016123"),
        ("NFKC", "\U00016d63\U00016d68"), ("NFC", "\U000113c5"), ("NFD", "\U0001138b\U000113c5"),
    ):
        show(u.is_normalized, form, s)
elif group == "args":
    import unicodedata as u

    show(lambda: u.normalize("NFC"))
    show(lambda: u.normalize())
    show(lambda: u.normalize("NFC", "a", "b"))
    show(lambda: u.normalize(form="NFC", unistr="a"))
    show(lambda: u.normalize("NFC", unistr="a"))
    show(lambda: u.category())
    show(lambda: u.category("a", "b"))
    show(lambda: u.category(chr=" "))
    show(lambda: u.east_asian_width())
    show(lambda: u.east_asian_width("a", "b"))
    show(lambda: u.east_asian_width(chr="a"))
    show(lambda: u.is_normalized("NFC"))
    show(lambda: u.is_normalized("NFC", "a", "b"))
    show(lambda: u.is_normalized(form="NFC", unistr="a"))
elif group == "long-normalize":
    import unicodedata as u

    s = "\xe9" * 3_100_000
    r = u.normalize("NFC", s)
    show(lambda: (len(r), r == s))
    del r
    r = u.normalize("NFKC", s[:-1] + "\ufb03")
    show(lambda: (len(r), r[-4:]))
    del r
    r = u.normalize("NFD", s)
    show(lambda: (len(r), r[:4]))
    del r
    r = u.normalize("NFKD", "a" + "\u0301\u0323" * 1_000_000)
    show(lambda: (len(r), r[:5]))
    del r, s
    # (an expansion past the heap is a MemoryError the program can catch: recorded
    # with CPython under a 128 MiB address-space cap, ulimit -v 131072)
    try:
        u.normalize("NFKD", "\ufdfa" * 4_000_000)
        print("normalized")
    except MemoryError:
        print("MemoryError")
    show(lambda: u.normalize("NFKD", "\ufdfa")[:3])
    # (an unchanged text reserves nothing, however much its decomposition would take)
    s = "\uac01" * 12_000_000
    show(lambda: u.normalize("NFC", s) == s)
    show(lambda: u.normalize("NFKC", s) == s)
    del s
    # (a Hangul syllable's decomposition is two or three units: an NFD of 20M of them is
    # admitted, as 60M units, up front, a MemoryError rather than a host abort)
    s = "\uac01" * 20_000_000
    try:
        u.normalize("NFD", s)
        print("normalized")
    except MemoryError:
        print("MemoryError")
    del s
    # (is_normalized stops at the first segment that changes, building no normalized string)
    s = "\uac01" * 20_000_000
    show(u.is_normalized, "NFD", s)
    show(u.is_normalized, "NFC", s)
    del s
    show(u.is_normalized, "NFKD", "\ufdfa" * 4_000_000)
    # (marks already in order are one segment the quick check keeps: no work space; a mark
    # with no starter before it composes with nothing)
    s = "\u0301" * 7_000_000
    for form in ("NFD", "NFC", "NFKD", "NFKC"):
        show(u.is_normalized, form, s)
        show(lambda: u.normalize(form, s) is s or u.normalize(form, s) == s)
    show(u.is_normalized, "NFD", "a" + s + "\u0323")
    del s
elif group == "many-code-points":
    # (normalizing every code point of a range keeps no memory per code point:
    # recorded with CPython under an 80 MiB address-space cap, ulimit -v 81920;
    # run in an 80 MiB heap)
    import unicodedata as u

    same = 0
    for start in range(0x30000, 0x30000 + 300_000, 8192):
        block = "".join(chr(c) for c in range(start, min(start + 8192, 0x30000 + 300_000)))
        for form in ("NFD", "NFKD", "NFC", "NFKC"):
            same += u.normalize(form, block) == block
    print(same)
elif group == "long-identifier":
    s = "一" * 4_194_296
    show(str.isidentifier, s)
    show(str.isidentifier, s + "!")
elif group == "long-numeric":
    digits = "\U000104a0" * 2_703_855
    for s in ("\0" + digits, digits, digits + "\0"):
        show(str.isdecimal, s)
        show(str.isnumeric, s)
    del s, digits
    s = "\0" + "\U000104a0" * 5_000_000
    show(str.isdecimal, s)
    show(str.isnumeric, s)
elif group == "surrogate":
    for method in (str.isidentifier, str.isnumeric, str.isdecimal):
        show(method, "\U000104a0")
        try:
            show(method, chr(0xd801) + chr(0xdca0))
        except Exception as e:
            print(type(e).__name__)
