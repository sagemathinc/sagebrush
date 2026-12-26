"""The colors of 3D plots: sage_plot3d._rgb and the table of names.

fixtures/sage_colors.json holds the 148 names Sage 10.10 prints, with their bytes and numbers; the program
that made it is kept beside it (sage_colors.sage). The other expected values are Sage's printed answers, or
marked as ours in the comments.

    python engine/py/test_sage_colors.py
    node dist/src/cli.js engine/py/test_sage_colors.py   (the same cases in pyjs)
"""
import json
import os
import time
from fractions import Fraction

HERE = os.path.dirname(os.path.abspath(__file__))
THREE = "' must have 3 entries, one for each RGB, HSV, HLS, or HSL channel"
KIND = "' must be a Color, list, tuple, or string"
FLOAT = "float() argument must be a string or a real number, not '"
SEAGREEN = (0.1803921568627451, 0.5450980392156862, 0.3411764705882353)


class Color:
    def __init__(self, *t):
        self.t = t

    def rgb(self):
        return self.t


class Changing:
    """Another color at each call, and a count of the calls."""
    calls = 0

    def rgb(self):
        self.calls += 1
        return (self.calls / 4, 0, 0)


class Raising:
    def __init__(self, error):
        self.error = error

    def rgb(self):
        raise self.error


class NoMethod:
    """An attribute rgb that is no method, and numbers to iterate over: no color."""
    rgb = (1, 0, 0)

    def __iter__(self):
        return iter(self.rgb)

    def __repr__(self):
        return "NoMethod"


class OnlyHere(NoMethod):
    """A function rgb on the object alone, not in its class: no color."""

    def __init__(self):
        self.rgb = lambda: (1, 0, 0)


class TupleWithRgb(tuple):
    def rgb(self):
        raise RuntimeError("a tuple is read as a tuple")


class Symbol:
    def __float__(self):
        raise TypeError("unable to simplify to float approximation")

    def __repr__(self):
        return "x"


class Vector:
    def __init__(self, *t):
        self.t = t

    def __len__(self):
        return len(self.t)

    def __iter__(self):
        return iter(self.t)

    def __repr__(self):
        return str(self.t)


class Wordy:
    """A number type whose own error text is long."""

    def __init__(self, kind):
        self.kind = kind

    def __float__(self):
        raise self.kind("w" * 1000)


class Unprintable:
    def __repr__(self):
        raise RuntimeError("no")


def check(rgb, css, default):
    count = [0]

    def ok(condition, *what):
        count[0] += 1
        assert condition, what

    def same(given, want, label=None):
        got = rgb(given)
        ok(type(got) is tuple and len(got) == 3 and all(type(t) is float for t in got), label or given, got)
        ok(repr(got) == repr(tuple(float(t) for t in want)), label or given, got, want)  # repr: -0.0 too

    def fails(given, kind, text, label=None):
        try:
            got = rgb(given)
        except Exception as e:
            ok(type(e) is kind and str(e) == text, label or given, type(e), str(e)[:300], kind, text)
        else:
            ok(False, label or given, "no error", got)

    # The table: Sage's names, bytes and numbers; CSS has one more name, Sage one more, no other difference.
    with open(os.path.join(HERE, "fixtures", "sage_colors.json"), encoding="utf-8") as f:
        fixture = json.load(f)
    sage, numbers = fixture["colors"], fixture["rgb"]
    ok(len(sage) == 148 and set(numbers) == set(sage), "fixture")
    ok(len(css) == 148, "CSS names", len(css))
    ok(set(css) - set(sage) == {"rebeccapurple"}, "only in CSS", set(css) - set(sage))
    ok(set(sage) - set(css) == {"automatic"}, "only in Sage", set(sage) - set(css))
    for name in sorted(sage):
        same(name, numbers[name])
        same(sage[name], numbers[name])
        ok("#%02x%02x%02x" % tuple(round(255 * t) for t in rgb(name)) == sage[name], name, "bytes")
        if name != "automatic":
            ok(css[name].lower() == sage[name], name, css[name], sage[name])
    same("rebeccapurple", (102 / 255, 51 / 255, 153 / 255))
    same("automatic", rgb("lightblue"))

    # Accepted forms
    same(None, default)  # ours: Sage has (0.4, 0.4, 1.0) for a cube, an error for other shapes
    same("seagreen", SEAGREEN)
    same("#fa0", (1.0, 0.6666666666666666, 0.0))
    same("#ABCDEF", (0.6705882352941176, 0.803921568627451, 0.9372549019607843))
    same("#AbCdEf", rgb("#abcdef"))
    same("#123", rgb("#112233"))
    for n in range(256):
        same("#%02x%02X%02x" % (n, 255 - n, n), (n / 255, (255 - n) / 255, n / 255))
    same((1, 0, 0), (1, 0, 0))
    same([1, 0, 0], (1, 0, 0))
    same((1, Fraction(1, 2), Fraction(1, 3)), (1.0, 0.5, 0.3333333333333333))
    same((0.2, 0.4, 0.6), (0.2, 0.4, 0.6))
    same((True, False, True), (1, 0, 1))
    same(("0.5", "0", "0"), (0.5, 0, 0))
    same((1, 0, 0, 0.5), (1, 0, 0))
    same([0.25, 0.5, 0.75, 7], (0.25, 0.5, 0.75))
    same(Color(*SEAGREEN), SEAGREEN)
    same(Color(-0.0, 1, 2), (0, 1, 0))
    same((0.20000000000000018, 1, 0.0), (0.20000000000000018, 1, 0))  # hue(0.3)

    # Objects with a method rgb()
    same(Color(0.25, 0.5, 0.75, 7), (0.25, 0.5, 0.75))
    same(Color("0.5", True, -0.25), (0.5, 1, 0.75))
    same(TupleWithRgb((1, 0, 0)), (1, 0, 0))
    c = Changing()
    for n in (1, 2, 3):  # one call each time, and each time the new color
        got = rgb(c)
        ok(got == (n / 4, 0.0, 0.0) and c.calls == n, "Changing", got, c.calls)
    for error in [RuntimeError("mine"), TypeError("mine"), ValueError("w" * 1000), AttributeError("rgb"), KeyError(1)]:
        try:
            got = rgb(Raising(error))
        except Exception as e:
            ok(e is error and e.__cause__ is None and e.__context__ is None, "Raising", repr(e)[:100])
        else:
            ok(False, "Raising", got)
    fails(Color(1, 0), ValueError, "color list or tuple '(1, 0)" + THREE)
    fails(Color(), ValueError, "color list or tuple '()" + THREE)
    fails(Color("a", 0, 0), ValueError, "could not convert string to float: 'a'")
    for back in ["red", "#ff0000", "abc", None, 1, {1, 2, 3}, Color(1, 0, 0)]:  # not looked up, not called again
        c = Color()
        c.t = back
        fails(c, TypeError, "rgb() of a color must return a tuple of three numbers, not '" + str(back) + "'")

    # Numbers outside [0, 1]
    for given, want in [
            ((2, 0, 0), (0, 0, 0)), ((255, 0, 0), (0, 0, 0)), ((1, 2, 255), (1, 0, 0)),
            ((1.5, -0.5, 0.25), (0.5, 0.5, 0.25)), ((-0.25, 0, 0), (0.75, 0, 0)),
            ((-1, 0, 0), (0, 0, 0)), ((-0.0, 0.0, -3), (0, 0, 0)), ((-1e-20, 0, 0), (1, 0, 0)),
            ((1.0000001, 0, 0), (1.0000000005838672e-07, 0, 0)), ((1e308, -1e308, 1), (0, 0, 1))]:
        same(given, want)

    # Names are exact
    for s in ["nosuch", "Red", "RED", "SeaGreen", "Automatic", " red", "red ", "red\n", "sea green", "", "  ",
              "fff", "ffffff", " #fff", "b", "0.5", "C0", "tab:blue", "rgb(255,0,0)", "transparent",
              "currentcolor", "none", "RebeccaPurple", "0xff0000", "it's"]:
        fails(s, ValueError, "unknown color '" + s + "'")

    # Hexadecimal strings
    for s in ["", "ff", "abcd", "12345", "1234567", "ff000080", "fff ", " fff", "#ffff"]:
        fails("#" + s, ValueError, "color hex string (= '" + s + "') must have length 3 or 6")
    for s in ["#ggg", "#12345g", "#123xyz", "#+1+2+3", "#-1-2-3", "# 1 2 3", "#1 2 3 ", "#1_1", "#1_1_1_",
              "#\u00b2\u00b2\u00b2", "#ff\n"]:
        fails(s, ValueError, "color hex string '" + s + "' may contain only the digits 0-9 and a-f")

    # (decimal digits of any script: Sage's answers)
    for s, want in [("#\u0661\u0662\u0663", "#112233"), ("#\uff11\uff12\uff13", "#112233"), ("#1\uff12f", "#1122ff"),
                    ("#\u0661\u0662\u0663\u0664\u0665\u0666", "#123456")]:
        same(s, rgb(want), ascii(s))

    # Tuples and lists: length, then entries from left to right
    for c in [(), [], (1,), (1, 0), [1, 0], (1, 0, 0, 0, 0), ("a", 0), ["red"], (None, 0), ([1], {}), ({1: "a"}, {2})]:
        fails(c, ValueError, "color list or tuple '" + str(c) + THREE)
    fails(("a", 0, 0), ValueError, "could not convert string to float: 'a'")
    fails(("red", "green", "blue"), ValueError, "could not convert string to float: 'red'")
    fails((None, 0, 0), TypeError, FLOAT + "NoneType'")
    fails((0, [1], 0), TypeError, FLOAT + "list'")
    fails((1j, 0, 0), TypeError, FLOAT + "complex'")
    fails((Symbol(), 0, 0), TypeError, "unable to simplify to float approximation")
    fails((2, "a", None), ValueError, "could not convert string to float: 'a'")
    fails(("a", None, 0), ValueError, "could not convert string to float: 'a'")
    fails((None, "a", 0), TypeError, FLOAT + "NoneType'")
    fails((1, 0, 0, "a"), ValueError, "could not convert string to float: 'a'")
    fails((1, 0, 0, None), TypeError, FLOAT + "NoneType'")
    for x in [float("nan"), float("inf"), float("-inf")]:
        text = "a color needs finite numbers, not '" + str(x) + "'"
        for c in [(x, 0, 0), [0, x, 0], (0, 0, x), (1, 0, 0, x), Color(0, x, 0)]:
            fails(c, ValueError, text)
    fails(("nan", 0, 0), ValueError, "a color needs finite numbers, not 'nan'")

    # Everything else is no color
    for x in [0, 1, 2, 0.5, Fraction(1, 2), True, False, 1j, {}, {1, 2, 3}, {"red": 1}, set(), frozenset(), range(3),
              b"red", Symbol(), Vector(1, 0, 0), Color, NoMethod(), OnlyHere()]:
        fails(x, TypeError, "'" + str(x) + KIND)
    fails(Unprintable(), TypeError, "'<Unprintable object>" + KIND)

    # Big inputs: at most 100 characters of the input in the text, and no long work
    h = "a" * 100
    fails(h, ValueError, "unknown color '" + h + "'")
    fails(h + "b", ValueError, "unknown color '" + h + "...'")
    for kind in (TypeError, ValueError):
        fails((Wordy(kind), 0, 0), kind, "w" * 100 + "...")
    fails(Vector(*range(100)), TypeError, "'" + str(tuple(range(100)))[:100] + "..." + KIND)
    fails(Vector(*range(101)), TypeError, "'<Vector object>" + KIND)  # long: not printed at all
    fails(Fraction(1, 10 ** 200), TypeError, "'<Fraction object>" + KIND)
    loop = []
    loop.append(loop)
    deep = []
    for _ in range(100000):
        deep = [deep]
    many = 1000000
    big = [("name", "a" * many, ValueError), ("hex", "#" + "a" * many, ValueError),
           ("list", [0] * many, ValueError), ("tuple", (0.5,) * many, ValueError),
           ("list of a list", [[0] * many], ValueError), ("list of a string", ["a" * many], ValueError),
           ("list in itself", loop, ValueError), ("deep list", deep, ValueError),
           ("list of an integer", [10 ** 1000000], ValueError),
           ("entry string", ("a" * many, 0, 0), ValueError), ("entry list", ([0] * many, 0, 0), TypeError),
           ("entry integer", (10 ** 1000000, 0, 0), ValueError), ("entry 10^400", (10 ** 400, 0, 0), ValueError),
           ("integer", 10 ** 1000000, TypeError), ("fraction", Fraction(1, 10 ** 100000), TypeError),
           ("range", range(10 ** 12), TypeError), ("bytes", b"a" * many, TypeError),
           ("dictionary", dict.fromkeys(range(many // 10)), TypeError), ("set", set(range(many // 10)), TypeError),
           ("dictionary of a list", {1: [0] * many}, TypeError),
           ("vector", Vector(*range(many // 10)), TypeError), ("long rgb()", Color(*range(many // 10)), ValueError)]
    for label, x, kind in big:
        start = time.perf_counter()
        try:
            got = rgb(x)
        except Exception as e:
            spent = time.perf_counter() - start
            ok(type(e) is kind, label, type(e))
            ok(len(str(e)) <= 220, label, len(str(e)))
            ok(e.__cause__ is None and (e.__context__ is None or e.__suppress_context__), label, "second error shown")
            ok(spent < 5, label, spent)  # (well under a millisecond; printing it whole takes minutes)
        else:
            ok(False, label, "no error", got)
    return count[0]


def check_plots(p3):
    """The same colors through the plot functions: a color's name is never taken for a colormap."""
    count = 0
    want = (0.5019607843137255, 0.5019607843137255, 0.5019607843137255)
    square = [(0, 0, 0), (1, 0, 0), (1, 1, 1), (0, 1, 1)]
    for name in ("gray", "grey"):
        for key in ("color", "rgbcolor"):
            for draw in (lambda **o: p3.sphere(**o), lambda **o: p3.polygon3d(square, **o),
                         lambda **o: p3.plot3d(lambda x, y: x + y, (0, 1), (0, 1), plot_points=5, **o)):
                shape = draw(**{key: name}).all()[0]
                assert shape.color() == want and shape.colors is None, (name, key, shape.color())
                count += 1
    for name in ("viridis", "rainbow", "gray", "hot", "coolwarm", "jet"):
        assert p3.sphere(cmap=name).all()[0].colors is not None, name
        count += 1
    for bad in ("", (), "nosuch"):
        try:
            p3.text3d("a", (0, 0, 0), color=bad)
        except ValueError:
            count += 1
        else:
            raise AssertionError("text3d took %r" % (bad,))
    for key in ("color", "rgbcolor"):
        assert p3.text3d("a", (0, 0, 0), **{key: "gray"}).all()[0].color() == want, key
    return count + 2


def main():
    try:
        import sagebrush.sage  # the native wheel: it puts the library on the path  # noqa: F401
    except ImportError:
        import sage_all  # pyjs, through the CLI  # noqa: F401
    import sage_plot3d
    from _graphics import CSS_COLORS

    count = check(sage_plot3d._rgb, CSS_COLORS, sage_plot3d._DEFAULT) + check_plots(sage_plot3d)
    print("test_sage_colors: %d checks passed" % count)


if __name__ == "__main__":
    main()
