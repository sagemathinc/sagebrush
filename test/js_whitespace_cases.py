# Whitespace as CPython's rule for each reader has it, never JavaScript's \s and trim() (#22251): re's verbose mode,
# bytes.fromhex, struct formats and binascii take ASCII's (or none); str's methods, \s, int(), float() and complex()
# Unicode's.
# test/js-whitespace.test.ts runs this; js_whitespace_cases.out is `python3 -I test/js_whitespace_cases.py < IN` with
# CPython 3.14.10, IN the test's own input.
import binascii
import re
import struct
import traceback

# (every character Python or JavaScript counts as whitespace, and some neither does)
CHARS = [*range(9, 14), *range(0x1c, 0x21), 0x5f, 0x7f, 0x85, 0xa0, 0xad, 0x1680, 0x180e, *range(0x2000, 0x200e), 0x2028,
         0x2029, 0x202f, 0x205f, 0x2060, 0x3000, 0xfeff]


def show(label, f, chars=CHARS):
    # the characters of each result together, the character itself (or its escape) written as @
    seen = {}
    for n in chars:
        c = chr(n)
        try:
            r = repr(f(c))
        except Exception as e:
            r = type(e).__name__ + " " + str(e)
        if n not in (0x20, 0x5f):
            for t in (c, repr(c)[1:-1], ascii(c)[1:-1], "\\udc%02x" % n):
                r = r.replace(t, "@")
        seen.setdefault(ascii(r), []).append("%04X" % n)
    for r, ns in seen.items():
        print(label, "->", r, ":", " ".join(ns))


BYTES = [n for n in CHARS if n < 256]

# re's verbose mode: " \t\n\r\v\f" only
show("verbose", lambda c: re.sub("(?x) a%sb" % c, "X", "ab a%sb" % c))
show("verbose flag", lambda c: re.compile("a%s{2}" % c, re.X).findall("aa a%s%s" % (c, c)))
show("verbose bytes", lambda c: re.findall(b"(?x)a" + c.encode("latin1") + b"b", b"ab a" + c.encode("latin1") + b"b"), BYTES)
show("verbose split", lambda c: re.compile("1%s|%s2" % (c, c), re.X).split("a1b2c1%sd" % c))
show("verbose class", lambda c: re.findall("(?x)[%s]" % c, "a%s" % c))
show("verbose escaped", lambda c: re.findall("(?x)a\\%sb" % c, "ab a%sb" % c), [9, 32, 0xa0, 0xfeff])
show("verbose group", lambda c: re.findall("(?x)(%s?:a)" % c, "aa a%s" % c))
show("not verbose", lambda c: re.findall("a%sb" % c, "ab a%sb" % c))
# (a repeat's ? or + is the character right after it)
show("verbose lazy", lambda c: re.findall("(?x)a+%s?" % c, "aa a%s" % c))
show("verbose lazy brace", lambda c: re.findall("(?x)a{1,2}%s?" % c, "aa a%s" % c))
show("verbose possessive", lambda c: re.findall("(?x)a+%s+" % c, "aa a%s" % c))
for p in ["a+?", "a+(?#c)?", "a*(?#c)+", "a{1,2}?", "a{1,2}(?#c)?", "a+??", "a??", "a???", "a??(?#c)*", "a+(?#c)b?", "(a+)?", "(?x)a+ #?\n?",
          "(?x)a+ #c\n b ?"]:
    show("lazy %r" % p, lambda c: re.findall(p, "aabab"), [32])
show("re \\s", lambda c: [bool(re.match(p, c)) for p in (r"\s", r"\S", r"[\s]", r"(?a)\s")])

# numbers: Unicode's whitespace around, then ASCII's rule (so not U+001C-U+001F)
for f in (int, float, complex):
    show(f.__name__, lambda c: f("%s12%s" % (c, c)))
show("int bytes", lambda c: int(b"%b12" % c.encode("latin1")), BYTES)
show("float.fromhex", lambda c: float.fromhex("%s0x1p4%s" % (c, c)))

# bytes.fromhex, struct and binascii
show("bytes.fromhex", lambda c: bytes.fromhex("%s00%sff%s" % (c, c, c)))
show("bytes.fromhex odd", lambda c: bytes.fromhex("00%s0" % c))
show("bytes.fromhex bytes", lambda c: bytes.fromhex(b"00%bff" % c.encode("latin1")), BYTES)
show("bytearray.fromhex", lambda c: bytearray.fromhex("ab%s" % c))
show("struct.calcsize", lambda c: struct.calcsize("%si%sh" % (c, c)))
show("struct.calcsize bytes", lambda c: struct.calcsize(b"i%b" % c.encode("latin1")), BYTES)
show("struct.pack", lambda c: struct.pack("<h%sh" % c, 1, 2))
show("struct.unpack", lambda c: struct.unpack("<%shh" % c, b"\1\0\2\0"))
show("struct.Struct", lambda c: struct.Struct("<h%s" % c).size)
show("struct count", lambda c: struct.calcsize("2%si" % c))
show("unhexlify", lambda c: binascii.unhexlify("4%s" % c))
show("unhexlify first", lambda c: binascii.unhexlify("%s4" % c))
show("unhexlify bytes", lambda c: binascii.unhexlify(b"%b4" % c.encode("latin1")), BYTES)
show("a2b_base64", lambda c: binascii.a2b_base64("QU%sJD" % c), [n for n in CHARS if n != 0x5f])
for s in ["00fFAb9C", "zz", "4z", "0x", "-1", "+1", "1.", "123", b"6a6B", b"g0", bytearray(b"41")]:
    show("unhexlify %r" % s, lambda c: binascii.unhexlify(s), [32])

# str's and bytes' own methods
show("str.strip", lambda c: ("%sa%s" % (c, c)).strip() == "a")
show("str.split", lambda c: len(("a%sb" % c).split()))
show("str.splitlines", lambda c: len(("a%sb" % c).splitlines()))
show("str.isspace", str.isspace)
show("bytes.strip", lambda c: (b"%ba" % c.encode("latin1")).strip() == b"a", BYTES)
show("bytes.split", lambda c: len((b"a%bb" % c.encode("latin1")).split()), BYTES)
show("bytes.isspace", lambda c: c.encode("latin1").isspace(), BYTES)
show("format fill", lambda c: format(3, c + ">3") == c + c + "3")
show("format end", lambda c: format(3, "3" + c), [9, 32, 0xa0, 0xfeff])


# a traceback's source line, stripped as str.strip() does
def fails_feff():
    1/0  # a﻿


def fails_1f():
    1/0  # b


for f in (fails_feff, fails_1f):
    try:
        f()
    except ZeroDivisionError:
        print(ascii([line for line in traceback.format_exc().split("\n") if "1/0" in line][-1]))

# input(): the line as it is, its end only removed
while True:
    try:
        print(ascii(input()))
    except EOFError as e:
        print("EOFError", e)
        break

# a digit after a backreference isn't part of its number, however it is written; a group name is defined once (#22455)
for p in [r"(?x)(a)\1 2", r"(a)\1(?#c)2", r"(a)\1\x32", r"(a)\1[2]", "(?x)(a)\\1#c\n2", r"(a)\1*(?#)2", r"(a)(?=\1)a", r"(a)\12",
          r"(?P<n>a)|(?P<n>b)", r"(?P<n>a)(?P<n>b)", r"(?P<n>a)|b(?P<m>c)|(?P<n>d)", r"(?P<n>a)|(?P<m>b)"]:
    try:
        r = re.findall(p, "aa2 aaa2 a2 ab")
    except re.error as e:
        r = str(e)
    print(p.encode(), r)

# a verbose comment ends at a newline, not at an escaped one; an escaped ) doesn't end (?#...)
for p in ["a+#\\\n?", "a#b\\\nc\nb", "a#\\\\\nb", "a#b\\", r"(?#a\)b)ab", r"a(?#\\)b", r"(?#a\)", "a(?#b", "a(?#b\\"]:
    for flags in (re.X, 0):
        try:
            r = re.findall(p, "aaab ab", flags)
        except re.error as e:
            r = str(e)
        print(ascii(p), int(flags), r)


# bytes.fromhex names a str's first character past ASCII, whatever comes before it; a str subclass is a str
class S(str):
    pass


for s in ["zz\xa0", "0\u2028", "00 1\xe9 zz", S("41 42"), S("4\xa0"), "zz", b"zz\xa0"]:
    for f in (bytes.fromhex, bytearray.fromhex, binascii.unhexlify, binascii.a2b_hex, binascii.a2b_base64):
        try:
            r = f(s)
        except Exception as e:
            r = "%s: %s" % (type(e).__name__, e)
        print(f.__name__, ascii(s), r)
