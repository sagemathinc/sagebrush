# Axes.get_xlabel, Axes.get_ylabel and Axes.get_title as Matplotlib's: the text set (str() of a non-string, '' for
# None or none set), the title per location (loc='left', 'center', 'right'; rcParams['axes.titlelocation'] the
# default), the pyplot forms, Axes.set and the ValueError for an unknown loc.
# test/mpl-label-getters.test.ts compares the output with Matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt


def case(label, f):
    fig, ax = plt.subplots()
    try:
        out = f(ax)
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, repr(out))
    plt.close(fig)


def labels(ax):
    return (ax.get_xlabel(), ax.get_ylabel(), ax.get_title(), ax.get_title("left"), ax.get_title("right"))


case("none set", labels)
case("set", lambda ax: (ax.set_xlabel("x"), ax.set_ylabel("y"), ax.set_title("t"), labels(ax))[-1])
case("non-string", lambda ax: (ax.set_xlabel(5), ax.set_ylabel(2.5), ax.set_title(("a", 1)), labels(ax))[-1])
case("None", lambda ax: (ax.set_xlabel("x"), ax.set_xlabel(None), ax.set_title("t"), ax.set_title(None), labels(ax))[-1])
case("newline", lambda ax: (ax.set_xlabel("a\nb"), ax.get_xlabel())[-1])
case("three titles", lambda ax: (ax.set_title("L", loc="left"), ax.set_title("C"), ax.set_title("R", loc="right"),
                                 labels(ax))[-1])
case("title replaced", lambda ax: (ax.set_title("a"), ax.set_title("b", loc="center"), ax.get_title())[-1])
case("left only", lambda ax: (ax.set_title("L", loc="left"), labels(ax))[-1])
case("bad get_title loc", lambda ax: ax.get_title("middle"))
case("bad set_title loc", lambda ax: (ax.set_title("t", loc="middle"), labels(ax))[-1])
case("Axes.set", lambda ax: (ax.set(xlabel="X", ylabel="Y", title="T"), labels(ax))[-1])


def rc_left(ax):
    with matplotlib.rc_context({"axes.titlelocation": "left"}):
        ax.set_title("Z")
    return labels(ax)


case("rc titlelocation", rc_left)
plt.figure()
plt.xlabel("px")
plt.ylabel("py")
plt.title("pt")
ax = plt.gca()
print("pyplot", repr(labels(ax)))
plt.close("all")
fig, (a, b) = plt.subplots(1, 2)
a.set_xlabel("first")
b.set_title("second")
print("two axes", repr((labels(a), labels(b))))
# a location read as matplotlib reads it: case-insensitive, a numpy string, None or a number its AttributeError
import numpy as np
case("loc uppercase", lambda ax: (ax.set_title("T", loc="LEFT"), ax.get_title("left"), ax.get_title("LEFT"))[1:])
case("loc numpy str", lambda ax: (ax.set_title("T", loc=np.str_("right")), ax.get_title(np.str_("Right")))[-1])
case("bad loc case", lambda ax: ax.get_title("MIDDLE"))
case("get_title None", lambda ax: ax.get_title(None))
case("set_title loc 3", lambda ax: ax.set_title("t", loc=3))


# clearing the Axes clears its titles and labels
def cleared(ax, how):
    ax.set_title("L", loc="left")
    ax.set_title("C")
    ax.set_title("R", loc="right")
    ax.set_xlabel("x")
    how(ax)
    return labels(ax)


case("clear", lambda ax: cleared(ax, lambda a: a.clear()))
case("cla", lambda ax: cleared(ax, lambda a: a.cla()))
case("plt.cla", lambda ax: cleared(ax, lambda a: plt.cla()))


# an invalid rcParams['axes.titlelocation'] is refused when set, and titles still work after
def bad_rc(ax):
    out = []
    for v in ("middle", "LEFT"):
        try:
            matplotlib.rcParams["axes.titlelocation"] = v
        except ValueError as e:
            out.append(str(e))
    ax.set_title("T")
    out.append((matplotlib.rcParams["axes.titlelocation"], ax.get_title()))
    return out


case("bad rc titlelocation", bad_rc)


# a string-like rc value equal to a location is accepted, kept as a str
def rc_userstring(ax):
    import collections
    with matplotlib.rc_context():
        matplotlib.rcParams["axes.titlelocation"] = collections.UserString("right")
        kept = type(matplotlib.rcParams["axes.titlelocation"]).__name__
        matplotlib.rcParams["axes.titlelocation"] = np.str_("left")
        kept2 = type(matplotlib.rcParams["axes.titlelocation"]).__name__
        ax.set_title("T")
        return (kept, kept2, labels(ax))


case("rc string-like", rc_userstring)


# a str subclass whose __str__ says otherwise: the location it equals is stored
class Location(str):
    def __str__(self):
        return "left"


def rc_str_subclass(ax):
    with matplotlib.rc_context():
        matplotlib.rcParams["axes.titlelocation"] = Location("right")
        stored = matplotlib.rcParams["axes.titlelocation"]
        ax.set_title("T")
        return (type(stored).__name__, str.__str__(stored), labels(ax))


case("rc str subclass", rc_str_subclass)


# an unhashable rc value (a list, a bytearray, an array of the location) is refused at assignment with
# Matplotlib's TypeError from its dict lookup, nothing set; for the arrays, only the exception type is checked here
def rc_unhashable(ax):
    out = []
    with matplotlib.rc_context():
        for v in (["right"], bytearray(b"right"), np.array(["right"]), np.array(["right", "left"]), np.array("right")):
            try:
                matplotlib.rcParams["axes.titlelocation"] = v
                out.append("stored")
            except TypeError as e:
                out.append(str(e) if not isinstance(v, np.ndarray) else "TypeError")
        out.append(matplotlib.rcParams["axes.titlelocation"])
    return out


case("rc unhashable", rc_unhashable)


# a value whose hash fails: an unhashable slice or read-only view of a bytearray is the TypeError of the dict lookup;
# a writable or released memoryview's ValueError is the key's, as any of the validator's; nothing set
def rc_hash_errors(ax):
    out = []
    released = memoryview(b"right")
    released.release()
    with matplotlib.rc_context():
        for v in (slice([], 2), memoryview(bytearray(b"right")).toreadonly(), memoryview(bytearray(b"right")), released):
            try:
                matplotlib.rcParams["axes.titlelocation"] = v
                out.append("stored")
            except (TypeError, ValueError) as e:
                out.append("%s: %s" % (type(e).__name__, e))
        out.append(matplotlib.rcParams["axes.titlelocation"])
    return out


case("rc hash errors", rc_hash_errors)


# the text by its documented keyword: set_title(label=), set_xlabel(xlabel=), set_ylabel(ylabel=)
case("keyword text", lambda ax: (ax.set_xlabel(xlabel="X"), ax.set_ylabel(ylabel="Y"), ax.set_title(label="T"),
                                 labels(ax))[-1])


# s= beside the text: not a second value for it but a Text property matplotlib refuses, after the text is set
def with_s(call):
    def f(ax):
        try:
            call(ax)
            out = "no error"
        except Exception as e:
            out = "%s: %s" % (type(e).__name__, e)
        return out, labels(ax)
    return f


case("set_title s=", with_s(lambda ax: ax.set_title("T", s="other")))
case("set_xlabel s=", with_s(lambda ax: ax.set_xlabel("X", s="other")))
case("set_ylabel s=", with_s(lambda ax: ax.set_ylabel("Y", s="other")))
case("plt.title s=", with_s(lambda ax: plt.title("T", s="other")))
case("plt.xlabel s=", with_s(lambda ax: plt.xlabel("X", s="other")))
case("plt.ylabel s=", with_s(lambda ax: plt.ylabel("Y", s="other")))
case("set_title label= s=", with_s(lambda ax: ax.set_title(label="T", s="other")))
