# str.format's fields, re's replacement templates, a U+FEFF at the start of a source, and errors for text that isn't
# ASCII: every line is CPython 3.14's (test/text_parsing_cases.out, recorded with it).
import itertools, random, re, struct


def show(name, f):
    try:
        r = ascii(f())
    except re.PatternError as e:
        r = "PatternError " + ascii((str(e), e.pos, e.lineno, e.colno, e.pattern))
    except SyntaxError as e:
        r = "SyntaxError " + ascii((e.msg, e.filename, e.lineno, e.offset, e.text, e.end_lineno, e.end_offset))
    except Exception as e:
        r = type(e).__name__ + " " + ascii(str(e))
    print(name, "|", r)


class A:
    x = {"k": [1, 2], "!r": "bang", "}": "brace", "a:b": 3, "": 4, "0": 5, 0: 6}
    y = "why"


for t in ("{", "}", "{}", "{{}}", "{{{}}}", "{}}", "{{}", "a{0}b", "{0!r}", "{0!x}", "{0!\u00e9}", "{0!\U0001f600}", "{0! }",
          "{0!", "{0!}", "{0!r", "{0!r:", "{0!r:>9}", "{0!rr}", "{0!r }", "{0:", "{0:{", "{0:{1}", "{0:{1}}", "{0:{{}}}",
          "{0:{1:{2}}}", "{0:>{w}}", "{0:{1}{2}}", "{0{1}}", "{a", "{a:b", "{a[", "{a[}", "{a[}]}", "{a.x[k][0]}", "{a.x[!r]}",
          "{a.x[}]}", "{a.x[a:b]}", "{a.x[]}", "{a.x[0]}", "{a.x[k]y}", "{a.x.}", "{a..x}", "{a.}", "{.y}", "{[0]}", "{a.x[k}",
          "{0}{}", "{}{0}", "{}{a}{}", "{a}{0}", "{ 0}", "{0 }", "{99999999999999999999}", "{0[99999999999999999999]}", "{\u0661}",
          "{}{!r}{!s:>5}", "{!r}}", "{:}", "{!s:}", "{0:!r}", "{0:}}", "x}}y{{z", "{b}", "\ud800{}\udc00", "{0:{1}}{0:{1}}"):
    show("format " + ascii(t), lambda: t.format("s", ">4", "<", a=A, w=5))
    show("format_map " + ascii(t), lambda: t.format_map({"a": A, "w": 5, "0": "zero", "": "empty"}))

P = re.compile("(a)(?P<nm>b)?(?P<\u00e9>c)?")
B = re.compile(rb"(a)(?P<nm>b)?")
for t in ("\\", "a\\", "\\q\\", "\\q", "x\\q", "\\\u00e9", "\\g", "\\g1", "\\g<", "\\g<>", "\\g<1", "\\g<1>", "\\g<4>", "\\g<04>",
          "\\g<1 >", "\\g< 1>", "\\g<-1>", "\\g<+1>", "\\g<\u0661>", "\\g<nm>", "\\g<no>", "\\g<n m>", "\\g<\u00e9>", "\\g<\\n>",
          "\\g<1\\>", "\\g<99999999999>", "\\g<1073741823>", "\\g<1073741822>", "\\0", "\\08", "\\012", "\\0123", "\\400", "\\377",
          "\\1", "\\11", "\\111", "\\1111", "\\18", "\\181", "\\4", "\\9", "\\99", "\\n\\t\\a\\b\\f\\v\\r\\\\", "\\.", "\\ ",
          "\n\n x\\q", "\U0001f600\\q", "\U0001f600\\g<no", "\\\U0001f600", "a\\1b\\2c", "\\x41", "\\u0041", "\\_"):
    show("sub " + ascii(t), lambda: P.sub(t, "-ab-a-"))
    show("expand " + ascii(t), lambda: P.search("-abc-").expand(t))
    b = t.encode("latin-1", "replace")
    show("bytes sub " + ascii(b), lambda: B.sub(b, b"-ab-a-"))
    show("bytes expand " + ascii(b), lambda: B.search(b"-ab-").expand(b))
    show("other kind " + ascii(b), lambda: P.sub(b, "zz"))

for t in ("(?P<\u00e9>a)(?P=\u00e9)", "(?P<\u01c5x>a)(?P=\u01c5x)b", "(?P<1a>x)", "(?P<>x)", "(?P<", "(?P<a", "(?P<a b>x)", "(?P<a\\>x)",
          "(?P<a\\", "(?P", "(?P)", "(?Px)", "(?P\\", "(?P\\d)", "(?P\u00e9", "(?P\U0001f600)", "(?P=", "(?P=)", "(?P=a", "(?P=1)", "(?P=a)",
          "(?P=\u00e9)", "x\n(?P<\u0661a>x)", "\U0001f600(?P<->x)", "(?P<a>x)(?P<a>y)", "(?P<a'\u00e9>x)", "(?P=a\\)b)",
          "(?Pa\\", "(?P\\1\\", "(?\u00e9"):
    show("pattern " + ascii(t), lambda: (lambda m: m and (m.groupdict(), m.span()))(re.match(t, "aabx")))
    b = t.encode("latin-1", "replace")
    show("bytes pattern " + ascii(b), lambda: (lambda m: m and (m.groupdict(), m.span()))(re.match(b, b"aabx")))


class Text(str):
    pass


for t in (Text("\\1x\\g<nm>"), Text("q"), 5, None, 1.5, (), ["x"], len, "", b"", bytearray(b"x\\1"), memoryview(b"\\1"), memoryview(b"x\\n"), b"\\2", b"\\n", "\\n"):
    n = ascii(t) if type(t).__name__ != "memoryview" else ascii(t.tobytes())
    show("expand by " + type(t).__name__ + " " + n, lambda: P.search("-a-").expand(t))
    show("bytes expand by " + type(t).__name__ + " " + n, lambda: B.search(b"-ab-").expand(t))
    if t is not len:
        show("sub by " + type(t).__name__ + " " + n, lambda: P.sub(t, "zz"))
show("group \u00e9", lambda: P.search("-abc-")["\u00e9"] + str(P.groupindex))

F = "\ufeff"
M = b"\xef\xbb\xbf"
for s in (F + "1+1", "  " + F + "1+1", F + F + "1", F, F + "\n1", F + "1\r\n2", F + "1\0", "1" + F, "'" + F + "'", "# " + F + "\n1",
          M + b"1+1", b"  " + M + b"1+1", M + M + b"1", M, M + b"# coding: utf-8\n1", b" " + M + b"1", bytearray(M + b"3")):
    show("eval " + ascii(s), lambda: eval(s))
    show("exec " + ascii(s), lambda: exec(s))
    # (not compared: the text of an indented line, and single mode's error for no statement at all)
    for mode in () if s[:1] in (" ", b" ") else ("exec", "eval") if s == M else ("exec", "eval", "single"):
        show("compile " + mode + " " + ascii(s), lambda: compile(s, "f", mode) and mode)
for s in (Text("1+1"), Text(F + "1+1"), Text("1\0")):
    show("Text eval " + ascii(s), lambda: eval(s))
    show("Text exec " + ascii(s), lambda: exec(s))
    show("Text compile " + ascii(s), lambda: compile(s, "f", "eval") and 1)
for s in ("1\0", "\0", b"1\0", b"# coding: latin-1\n\0", bytearray(b"\0")):
    show("NUL " + ascii(s), lambda: eval(s))
    show("NUL exec " + ascii(s), lambda: exec(s))
    show("NUL compile " + ascii(s), lambda: compile(s, "f", "exec"))

for f in (" ", "+", "-", " 5", ".", ".a", ".ak", ">5.x", ".,", ".3 ", "+.", "#", "=5", "0=5", ",", "5,", "z", "->5", "z=5", "+=5d", "+x", "zd", "  5", "- 5"):
    show("spec " + ascii(f), lambda: format("s", f))
    show("float spec " + ascii(f), lambda: format(1.5, f))
    show("int spec " + ascii(f), lambda: format(7, f))
for f in ("%\u00e9", "ab%\u00e9", "\U0001f600%\U0001f600", "%y", "%\x1f", "%\x7f", "%\n", "%5.2y", "%(a)y"):
    show("percent " + ascii(f), lambda: f % ({"a": 1} if "(" in f else 1))
for f in (b"ab%y", b"%\x01"):
    show("percent " + ascii(f), lambda: f % 1)
for i in ("x", 1.5, None, (0,), 9):
    show("index " + ascii(i), lambda: "ab"[i])
    show("bytes index " + ascii(i), lambda: b"ab"[i])
    show("bytearray index " + ascii(i), lambda: bytearray(b"ab")[i])
    show("tuple index " + ascii(i), lambda: (1,)[i])
    show("list index " + ascii(i), lambda: [1][i])
for f in ("i\0i", "\0", "i\0\u00e9", b"i\0", "\u00e9\0"):
    show("struct " + ascii(f), lambda: struct.calcsize(f))
for f in ("\u00e9", "@\u00e9", "z", "\U0001f600"):
    show("cast " + ascii(f), lambda: memoryview(b"abcd").cast(f))

# every short text of a small alphabet, then longer ones, as one checksum each
import zlib


def checksum(name, texts, run):
    lines = []
    for t in texts:
        try:
            r = ascii(run(t))
        except Exception as e:
            r = type(e).__name__ + ascii((str(e), getattr(e, "pos", None)))
        lines.append(ascii(t) + r)
    print(name, len(lines), zlib.crc32("\n".join(lines).encode()))


def longer(alphabet, n, size):
    rnd = random.Random(5)
    return ("".join([alphabet[int(rnd.random() * len(alphabet))] for _ in range(5 + int(rnd.random() * size))]) for _ in range(n))


kw = {"a": A}
checksum("format, short", map("".join, itertools.product("{}![].:0ar", repeat=4)), lambda t: t.format("s", ">4", a="q"))
checksum("format, longer", longer("{{}}}!![].:01axr>4", 4000, 9), lambda t: t.format("s", ">4", a="q", x="", r=[1]))
checksum("pattern, short", map("(?P".__add__, map("".join, itertools.product("<>=)a1 \\\u00e9", repeat=4))), lambda t: dict(re.compile(t).groupindex))
checksum("template, short", map("".join, itertools.product("\\g<>10n8x", repeat=4)), lambda t: P.sub(t, "-ab-"))
checksum("template, longer", longer("\\\\\\g<<>>1012nm8x\u00e9", 4000, 9), lambda t: P.sub(t, "-ab-"))
