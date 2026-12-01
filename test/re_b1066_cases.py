# Audit witnesses from CPython 3.14.10, run in the C locale (Sagebrush's
# only locale, so the LOCALE rows are the C locale's). It pins values and
# PatternError metadata.
import re
import sys

sys.tracebacklimit = 0


def show(label, run):
    try:
        result = run()
    except re.PatternError as e:
        result = (type(e).__name__, str(e), e.pattern, e.pos, e.lineno, e.colno)
    except Exception as e:
        result = (type(e).__name__, str(e))
    print(label, ascii(result))


def mutable_subject():
    subject = bytearray(b"aa")

    def replace(match):
        subject[1] = 98
        return b""

    return re.subn(b"(?=a)", replace, subject)


show("01", lambda: re.split("", "\ud800"))
show("01-sub", lambda: re.subn("", "-", "\ud800😀\udc00"))
show("02", lambda: re.split(r"(?<=(.){2})", "ab"))
show("02-ref", lambda: re.sub(r"(?<=(?P<x>.){2})(?P=x)", "X", "abb"))
show("02-order", lambda: re.search(r"(?<=(([ab])){2})", "ab").groups())
show("03-ascii", lambda: re.sub(r"(?i:(.)(\1))", "X", "aA"))
show("04", lambda: re.sub(r"(?i:ſ)", "X", "s"))
show("04-class", lambda: re.sub(r"(?i:[ſ])", "X", "s"))
show("04-scope", lambda: re.findall(r"(?i:s)(?-i:s)", "ſs ss SS"))
show("04-astral", lambda: bool(re.fullmatch(r"(?i:𐐀)", "𐐨")))
show("05", lambda: re.sub("(?x)\xa0", "X", ""))
show("05-bytes", lambda: re.sub(b"(?x)\xa0", b"X", b""))
show("06", lambda: re.sub(r"(?u)\w", "X", "\ua7ce"))
show("06-boundary", lambda: re.split(r"\b", "\ua7ceé"))
show("06-class", lambda: re.findall(r"[^\W]", "\ua7ceé𐐀"))
show("07", lambda: re.sub(rb"(?Li)\xc9", b"X", b"\xe9"))
show("07-word", lambda: re.sub(rb"(?L)\w", b"X", b"\xe9"))
show("07-independent", lambda: re.sub(rb"(?L)\d", b"X", b"9\xe9"))
show("08", mutable_subject)
show("08-callable", lambda: re.subn(b"a", lambda m: b"x", bytearray(b"aa")))
show("08-static", lambda: re.subn(b"(?=a)", b"", bytearray(b"aa")))
show("08-no-match", lambda: re.subn(b"z", lambda m: b"", bytearray(b"aa")))
show("09", lambda: re.split(r"(?<=\ud83d\ude00)", "😀"))
show("09-prefix", lambda: re.split(r"(?<=\ud83d\ude00)", "😀a"))
show("09-scalar", lambda: re.split(r"(?<=\U0001f600)", "😀"))
show("09-negative", lambda: re.findall(r"(?<!\ud83d\ude00)b", "😀b"))

show("10", lambda: re.split(" (?i)a", "A", flags=re.X))
show("10-comment", lambda: re.split(r"(?#a\)b)(?i)a", "A"))
show("10-branch", lambda: re.compile(r"a|(?i)b").flags)
show("11", lambda: re.split("a* ?", "a", flags=re.X))
show("11-comment", lambda: re.split("a*(?#c)?", "a"))
show("11-braces", lambda: re.split("a{1,2} +", "aa", flags=re.X))
show("11-lazy", lambda: re.split("a*? ", "a", flags=re.X))
show("12", lambda: re.split("(?P<é>a)(?P=é)", "aa"))
show("12-digit", lambda: re.match(r"(?P<é>a)(?P=é)1", "aa1").groups())
show("12-astral", lambda: re.match(r"(?P<𐐀>a)(?P=𐐀)", "aa").groupdict())
show("12-invalid", lambda: re.compile("(?P<9>a)").flags)
show("12-bytes", lambda: re.compile(b"(?P<\xff>a)").flags)
show("12-unclosed", lambda: re.compile("(?P=x").flags)
show("13", lambda: re.split("(?P<x>a)|(?P<x>b)", "a"))
show("13-sequence", lambda: re.compile("(?P<x>)(?P<x>)").flags)
show("14", lambda: re.compile(r"(?<=\N{LF}+)").flags)
show("14-fixed", lambda: re.split(r"(?<=\N{LF})", "\n"))
show("14-empty", lambda: re.compile(r"\N{}").flags)
show("14-name", lambda: re.findall(r"(?i)\N{latin small letter a}", "aA"))
show("14-range", lambda: re.findall(r"[\N{LATIN SMALL LETTER A}-\N{LATIN SMALL LETTER C}]", "abcd"))
show("14-unknown", lambda: re.compile(r"\N{CJK UNIFIED IDEOGRAPH-0001}").flags)
show("14-sequence", lambda: re.compile(r"\N{KEYCAP DIGIT ONE}").flags)
show("14-algorithmic", lambda: re.findall(r"\N{TANGUT IDEOGRAPH-17000}", "\U00017000"))
show("15", lambda: re.split(r"(?i)[\w-a]", "a"))
show("15-descending", lambda: re.split(r"(?i)[z-a]", "a"))
show("15-bytes", lambda: re.split(rb"(?i)[a-\d]", b"a"))
show("15-escape", lambda: re.split(r"(?i)[\x7a-\141]", "a"))
show("15-order", lambda: re.compile(r"[z-a\q]").flags)
show("15-order-unterminated", lambda: re.compile(r"[z-a").flags)
show("15-order-escape-end", lambda: re.compile(r"[a-\q]").flags)
show("15-order-later", lambda: re.compile(r"[\qz-a]").flags)
show("15-order-trailing-backslash", lambda: re.compile("[z-a" + chr(92)).flags)
show("15-order-trailing-backslash-bytes", lambda: re.compile(b"[z-a" + bytes([92])).flags)
show("15-order-trailing-backslash-later", lambda: re.compile("[z-ab" + chr(92)).flags)
show("15-trailing", lambda: re.findall(r"(?i)[a-]", "A-z"))
show("16", lambda: re.sub("", r"\g<>", ""))
show("16-negative", lambda: re.sub("", r"\g<-1>", ""))
show("17", lambda: re.sub("", r"\q", ""))
show("17-lines", lambda: re.sub("", "😀\n\\q", ""))
show("17-bytes", lambda: re.sub(b"", rb"\q", b""))
show("17-buffer", lambda: re.sub(b"", memoryview(rb"\q"), b""))
show("17-octal", lambda: re.match("", "").expand(r"\400"))
show("17-expand-buffer", lambda: re.match(b"", b"").expand(memoryview(rb"\q")))
show("17-expand-bytearray", lambda: re.match(b"(a)", b"a").expand(bytearray(rb"<\1>")))
show("17-expand-writable", lambda: re.match(b"(a)", b"a").expand(memoryview(bytearray(rb"<\1>"))))
show("17-expand-writable-plain", lambda: re.match(b"(a)", b"a").expand(memoryview(bytearray(b"<x>"))))
show("17-sub-writable", lambda: re.sub(b"(a)", memoryview(bytearray(rb"<\1>")), b"a"))
show("17-sub-writable-plain", lambda: re.sub(b"(a)", memoryview(bytearray(b"<x>")), b"a"))
show("18", lambda: re.sub("", r"\1", b""))
show("18-count", lambda: re.sub("", r"\q", b"", count=0.0))
show("18-split", lambda: re.split("", b"", maxsplit=1.0))
show("19", lambda: re.compile("", 1 << 31).flags)
show("19-negative", lambda: re.compile("", -(1 << 32)).flags)
show("19-signed", lambda: re.compile("", -(1 << 31)).flags)
show("20", lambda: re.split(re.compile(""), "", flags="0"))
show("20-float", lambda: re.split(re.compile(""), "", flags=0.0))


class FlagIndex:
    def __index__(self):
        return 2


class Flags(int):
    def __and__(self, mask):
        return int(self) & mask


class ForceVerbose(int):
    def __and__(self, mask):
        return 64 & mask


class NoVerbose(int):
    def __and__(self, mask):
        return 0


class Text(str):
    pass


def subclass_pattern():
    pattern = Text("x")
    return re.compile(pattern).pattern is pattern, re.split(Text(""), "")


show("21", lambda: re.compile("", FlagIndex()).flags)
show("21-int-subclass", lambda: re.compile("a", Flags(2)).flags)
show("21-int-subclass-bytes", lambda: re.compile(b"a", Flags(2)).flags)
show("21-verbose-by-and", lambda: (re.fullmatch("a b", "ab", ForceVerbose(0)) is not None, re.compile("a b", ForceVerbose(0)).flags))
show("21-verbose-by-and-bytes", lambda: re.fullmatch(b"a b", b"ab", ForceVerbose(0)) is not None)
show("21-not-verbose-by-and", lambda: (re.fullmatch("a b", "a b", NoVerbose(64)) is not None, re.compile("a b", NoVerbose(64)).flags))
show("21-inline-verbose", lambda: re.fullmatch("(?x)a b", "ab", NoVerbose(0)) is not None)
show("22", subclass_pattern)
show("23", lambda: re.split(bytearray(), b""))
show("24", lambda: re.split(b"", memoryview(b"abc")[::2]))
show("24-one", lambda: re.split(b"", memoryview(b"abc")[::4]))
show("24-offset", lambda: re.split(b"", memoryview(b"abc")[1:]))
