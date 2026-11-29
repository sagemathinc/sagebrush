# format() and str.format() as CPython 3.14's (issue #2520 and two audits' format items): '=' alignment with a written
# '0' fill groups the padding zeros as the 0 flag does; zero padding with grouping found by count, not by regrouping
# once per added zero; a written sign, '-' too, refused for str and for 'c'; 'z' refused for str and leaving an
# infinity's sign; Unicode decimal digits as width, precision and field index; the builtin format() keeping a str
# subclass's instance where CPython keeps it; str.format's field name ending outside brackets, its conversion checked
# after the lookup, '!a' as ascii(), its recursion limit, and format_map refusing positional fields.  Values and
# exception types compared with CPython line for line by format-fidelity.test.ts
def show(label, f):
    try:
        r = f()
        r = f"{type(r).__name__} {r!r}"
    except Exception as e:
        r = "!! " + type(e).__name__
    print(f"{label} | {r}")
def fm(v, s):
    show(f"format({v!r}, {s!r})", lambda: format(v, s))
# '=' alignment with a written '0' fill, the 0 flag, and neither: the zeros grouped exactly when the fill is '0' and
# the alignment '='
for v in (0, 7, -7, 1234567, -1234567, 0.0, -0.0, 1234.56789, -1234.56789, 1e20, float("inf"), float("nan")):
    for s in ("0=10_", "0=10,", "0=10_.1f", "0=+24,.6f", "0=4,", "010,", "010_", "x=10,", "0>10,", "0<10_", "0^10,",
              "0=1,", "0=2,", "0=3,", "0=5,", "0=6,", "0=9_x" if isinstance(v, int) else "0=9_.2e", "0= 12,", "0=-12_",
              "0=z12,.2f" if isinstance(v, float) else "0=12,d", "=010,", "0=010,", "0=#12_", "0=12_%" if isinstance(v, float) else "0=12_b"):
        fm(v, s)
for v in (0, 1, -1, 12, 123, 1234, 12345, 10 ** 30):
    for w in range(1, 14):
        fm(v, f"0{w},")
        fm(v, f"0={w}_x")
        fm(v, f"0{w}_o")
for v in (0.5, 12.5, -123.25):
    for w in range(1, 13):
        fm(v, f"0{w},.1f")
        fm(v, f"0={w}_.0f")
# a wide zero padding with grouping: linear time
for s in ("065536,d", "0=65536_", "0200001,", "0=99999_x"):
    show(f"len(format(0, {s!r}))", lambda: len(format(0, s)))
    show(f"format(0, {s!r})[:12]", lambda: format(0, s)[:12])
show("len(format(-1.5, '0=200000,.3f'))", lambda: len(format(-1.5, '0=200000,.3f')))
# a written sign: refused for str and 'c', '-' too
for v, ss in (("abc", ("-", "+", " ", "-1", "-5s", "z", "z5", "zs", "-z", ">-5", "<5", "5", "s", "-10.2")),
              (65, ("-c", "+c", " c", "c", "#c", "-#c", "5c", "<5c", "z c", "zc", "-5c")),
              (True, ("-c", "c", "-", "+"))):
    for s in ss:
        fm(v, s)
show("f-string sign with str", lambda: f"{'a':-}")
show("f-string z with str", lambda: f"{'a':z}")
# 'z' and an infinity or nan: its sign kept
for v in (-1e308, -float("inf"), float("-nan"), -1e-300, -0.0, -0.4, -0.5, -1.0, -1e308 * 10):
    for s in ("z%", "z.0%", "zf", "z.0f", "ze", "zg", "z", "z.1", "zE", "zF", "zG", "z10.2f", "z,.0f", "z_.0e", "+z.0f", " z.0%"):
        fm(v, s)
for v in (complex(-0.0, -0.0), complex(-1e-9, -float("inf")), complex(float("-inf"), -1e-9)):
    for s in ("z.1f", "z", "z.0e", "z%" if False else "z.2g"):
        fm(v, s)
# Unicode decimal digits as width and precision
for s in ("٢", "٢٠", "٠٢", "۵", "०", "०३", "𝟓", "𝟗𝟗", "𝟬𝟭", "\U0001fbf7", ".٢f", "٥.٢f", ">٤", "٣,", "0٤", "_^٦", "²", "½", "Ⅴ", "٢x"):
    for v in (1, 1.5, "ab", -3):
        fm(v, s)
fm(1, "9" * 19 + "d")
fm(1, "9" * 25)
fm(1.0, "." + "9" * 25 + "f")
# the builtin format(): a str subclass's instance kept where CPython keeps it
class PlainText(str):
    pass
class Fmt(str):
    def __format__(self, spec):
        return PlainText("<" + spec + ">")
class Other:
    def __format__(self, spec):
        return PlainText(spec * 2)
class Bad:
    def __format__(self, spec):
        return 5
class Sub(str):
    def __format__(self, spec):
        return str.__format__(self, spec)
p = PlainText("abc")
for s in ("", "s", "<", "^", ">", ">3", "<3", "5", ">5", ".2", ".3", ".9", "x<", "x^1", "1", "0", "=", "_", ",", "#", "-", "z", "d"):
    show(f"format(PlainText, {s!r}) is p", lambda: format(p, s) is p)
    show(f"format(PlainText, {s!r})", lambda: format(p, s))
    show(f"format(PlainText(''), {s!r})", lambda: format(PlainText(""), s))
    show(f"format('abc', PlainText({s!r}))", lambda: format("abc", PlainText(s)))
    show(f"format(Sub('ab'), {s!r})", lambda: format(Sub("ab"), s))
show("format(Fmt('a'), 'q')", lambda: format(Fmt("a"), "q"))
show("format(Other(), 'q')", lambda: format(Other(), "q"))
show("format(Other(), '')", lambda: format(Other(), ""))
show("format(Bad(), '')", lambda: format(Bad(), ""))
show("'{}'.format(Other())", lambda: "{:x}".format(Other()))
show("f'{Other():y}'", lambda: f"{Other():y}")
show("f'{p}'", lambda: f"{p}")
show("f'{p:>2}'", lambda: f"{p:>2}")
for spec in (1, None, b"", 1.5, ["s"]):
    show(f"format(0, {spec!r})", lambda: format(0, spec))
    show(f"format('a', {spec!r})", lambda: format("a", spec))
show("format(0)", lambda: format(0))
show("format(p)", lambda: format(p))
# str.format: the field name, the conversion, '!a', digits, recursion, format_map
d = {":": 1, "!": 2, "a!r": 3, "x:y": 4, "]": 5, "{": 6, "0": 7, 0: 8, "٢": 9, 2: 10}
class A:
    x = "attr"
    def __repr__(self):
        return "A()"
    def __getitem__(self, k):
        return f"item {k!r}"
for f, args, kw in (("{0[:]}", (d,), {}), ("{0[!]}", (d,), {}), ("{0[a!r]}", (d,), {}), ("{0[x:y]}", (d,), {}),
                    ("{0[:]!r:>5}", (d,), {}), ("{0[0]}", (d,), {}), ("{0[٢]}", (d,), {}), ("{0[2]}", (d,), {}),
                    ("{0[{]}", (d,), {}), ("{0!q}", (), {}), ("{0!q}", (1,), {}), ("{0!}", (1,), {}), ("{0!r}", ("é",), {}),
                    ("{0!a}", ("é€\U0001f600",), {}), ("{0!a:>20}", ("é",), {}), ("{!a}", (["ü"],), {}), ("{0!s:^7}", (1.5,), {}),
                    ("{0!rr}", (1,), {}), ("{0!r:}", (1,), {}), ("{0!r", (1,), {}), ("{0!", (1,), {}), ("{!}", (1,), {}),
                    ("{0:{1:{2}}}", (1, 2, 3), {}), ("{0:{1}}", ("a", 5), {}), ("{0:{1}{2}}", ("a", ">", 5), {}),
                    ("{0:{{}}}", (1,), {}), ("{٠}", ("x",), {}), ("{٠[٣]}", ([0, 1, 2, 3],), {}), ("{𝟏}", ("a", "b"), {}),
                    ("{0.x}", (A(),), {}), ("{0[a.b]}", (A(),), {}), ("{0[a]b}", (A(),), {}), ("{0[a}", (A(),), {}),
                    ("{0[]}", (A(),), {}), ("{0.}", (A(),), {}), ("{0.x[1]}", (A(),), {}), ("{a[:]}", (), {"a": d}),
                    ("{" + "9" * 30 + "}", (), {}), ("{0[" + "9" * 30 + "]}", (A(),), {}), ("{0[" + "9" * 18 + "]}", (A(),), {}),
                    ("{}{0}", (1, 2), {}), ("{0}{}", (1, 2), {}), ("{x!r}", (), {"x": "q"}), ("{x!a:>8}", (), {"x": "ñ"})):
    show(f"{f!r}.format(*{args!r}, **{kw!r})", lambda: f.format(*args, **kw))
for f, m in (("{}", {}), ("{0}", {}), ("{0}", {0: 1}), ("{٠}", {}), ("{x}", {"x": 1}), ("{x[:]}", {"x": d}), ("{x}{}", {"x": 1}),
             ("{x!a}", {"x": "ä"}), ("{x:{y}}", {"x": "a", "y": 4}), ("{x:{y:{z}}}", {"x": 1, "y": 2, "z": 3}), ("{x}", {}),
             ("{0[0]}", {}), ("{x[0]}", {"x": [5]})):
    show(f"{f!r}.format_map({m!r})", lambda: f.format_map(m))
# '#' with neither type nor precision: a decimal point always
for v in (1e20, 1e16, 5e-324, 1.0, -2e300, 1234.0, 0.1, float("inf"), float("nan"), -0.0):
    for s in ("#", "#_", "0=#14,", "#>12", "#12_", "+#", "z#", "#.0", "#%"):
        fm(v, s)
# a field name's brackets skipped whole when matching braces
d2 = {"{": 1, "}": 2, "a{b": 3, "{}": 4, "a}": 5, ":{": 6}
for f in ("{0[{]}", "{0[}]}", "{0[a{b]}", "{0[{}]}", "{0[a}]}", "{0[{]:>{1}}", "{0[:{]}", "{0:}}", "{0[}", "{0[", "{0{}"):
    show(f"{f!r}.format(d2, 5)", lambda: f.format(d2, 5))
# one field alone, and with more text: a str subclass's instance kept only alone
for f in ("{}", "{:}", "{:s}", "{:>3}", "{:>4}", "{!s}", "{!r}", "x{}", "{}{}", "{0}", "{0:.3}"):
    show(f"{f!r}.format(p, p)", lambda: f.format(p, p))
# a nested field inside a nested field: CPython's recursion limit, even where the result would be a valid spec
for f, args in (("{0:{1:{2}}}", ("a", 5, "")), ("{0:{1:{2}}}", ("a", 5, "d")), ("{0:>{1:{2}}}", ("a", 5, "")), ("{0:{1}}", ("a", "{2}")),
                ("{0:{1:}}", ("a", 5)), ("{:{}}", ("a", 4)), ("{0:{1!s}}", ("a", 6))):
    show(f"{f!r}.format(*{args!r})", lambda: f.format(*args))
show("'{x:{y:{z}}}'.format_map(valid)", lambda: "{x:{y:{z}}}".format_map({"x": "a", "y": 5, "z": ""}))
show("'{x}'.format_map({'x': p})", lambda: "{x}".format_map({"x": p}))
show("f'{p:s}{p}'", lambda: f"{p:s}{p}")
show("f'{p!s:}'", lambda: f"{p!s:}")
show("f'{p:}'", lambda: f"{p:}")
show("f'{p:.3}'", lambda: f"{p:.3}")
show("f'{Other():}'", lambda: f"{Other():}")
show("f'-{Other():y}'", lambda: f"-{Other():y}")
show("str.__format__(p, 's') is p", lambda: str.__format__(p, "s") is p)
show("p.__format__('') is p", lambda: p.__format__("") is p)
show("p.__format__('.1')", lambda: p.__format__(".1"))
show("str.__format__('a', 1)", lambda: str.__format__("a", 1))
# an empty spec on an int or float subclass's instance: str(self), its own __str__ too
class TagI(int):
    def __str__(self):
        return "tag"
class TagF(float):
    def __str__(self):
        return "ftag"
class PlainI(int):
    pass
for v in (TagI(1), TagF(1.5), PlainI(3)):
    for s in ("", "d" if isinstance(v, int) else "f", ">4", "s"):
        fm(v, s)
    show(f"f'{{{type(v).__name__}}}'", lambda: f"{v}")
    show(f"'{{}}'.format({type(v).__name__})", lambda: "{}".format(v))
    show(f"'x{{}}'.format({type(v).__name__})", lambda: "x{}".format(v))
import string
show("Formatter {:#}", lambda: string.Formatter().format("{:#}", 1e20))
show("Formatter {:0=5,}", lambda: string.Formatter().format("{:0=5,}", 42))
show("Formatter TagI", lambda: string.Formatter().format("{}", TagI(1)))
