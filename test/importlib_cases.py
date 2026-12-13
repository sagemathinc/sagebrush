# importlib.import_module, invalidate_caches and reload's argument checks,
# importlib.metadata's not-found and error paths, and its EntryPoint,
# EntryPoints and entry_points for groups no distribution declares (lib/importlib),
# compared with CPython 3.14 by test/stdlib-html-importlib.test.ts. A found
# distribution depends on what each side has installed, so it is checked
# apart from CPython, in that test.
import importlib
import importlib.metadata as md
import sys
import types


def show(label, f):
    try:
        r = f()
        print(label, "->", r.__name__ if isinstance(r, types.ModuleType) else ascii(r))
    except Exception as e:
        print(label, "raises", type(e).__name__, e)


show("absolute", lambda: importlib.import_module("json"))
show("dotted, the submodule itself", lambda: importlib.import_module("json.decoder"))
show("relative", lambda: importlib.import_module(".decoder", "json"))
show("relative, package dotted", lambda: importlib.import_module(".encoder", "json.decoder"))
show("relative, two levels", lambda: importlib.import_module("..", "json.decoder"))
show("relative, two levels and a name", lambda: importlib.import_module("..scanner", "json.decoder"))
show("relative, one dot alone", lambda: importlib.import_module(".", "json"))
show("relative without a package", lambda: importlib.import_module(".x"))
show("relative, package ''", lambda: importlib.import_module(".x", ""))
show("relative, package not a str", lambda: importlib.import_module(".x", 5))
show("relative beyond the top", lambda: importlib.import_module("...x", "a.b"))
show("empty name", lambda: importlib.import_module(""))
show("name not a str", lambda: importlib.import_module(5))
show("name bytes", lambda: importlib.import_module(b"json"))
show("missing", lambda: importlib.import_module("no_such_module_xyz"))
show("missing submodule", lambda: importlib.import_module("json.no_such_submodule"))
show("missing parent", lambda: importlib.import_module("no_such_parent_xyz.child"))
sys.modules["blocked_xyz"] = None
show("None in sys.modules", lambda: importlib.import_module("blocked_xyz"))
show("package ignored when absolute", lambda: importlib.import_module("json", "no.such"))
show("importlib.__import__", lambda: importlib.__import__("json.decoder"))
show("invalidate_caches", lambda: importlib.invalidate_caches())
show("reload, not a module", lambda: importlib.reload(5))
show("reload, not in sys.modules", lambda: importlib.reload(types.ModuleType("loose_xyz")))
fake = types.ModuleType("json")
show("reload, another object of the name", lambda: importlib.reload(fake))
show("missing submodule of importlib", lambda: importlib.import_module("importlib.no_such_xyz"))

show("version, not found", lambda: md.version("no-such-distribution-xyz-123"))
show("version, empty", lambda: md.version(""))
show("version, None", lambda: md.version(None))
show("version, int", lambda: md.version(5))
try:
    md.version("No_Such.Dist-xyz")
except md.PackageNotFoundError as e:
    print("not found:", ascii(str(e)), ascii(e.name), e.args, isinstance(e, ModuleNotFoundError), isinstance(e, ImportError))
e = md.PackageNotFoundError("abc")
print("PackageNotFoundError", ascii(str(e)), ascii(e.name), ascii(repr(e)), type(e).__mro__[1].__name__)
show("PackageNotFoundError two args, name", lambda: md.PackageNotFoundError("a", "b").name)
show("PackageNotFoundError no args, str", lambda: str(md.PackageNotFoundError()))
print("importlib all", sorted(importlib.__all__))

# entry_points: a group (or name) nobody declares selects nothing, an
# EntryPoints (networkx's import asks for its backends' group so)
show("entry_points, a group", lambda: md.entry_points(group="sagebrush.no.such.group"))
show("entry_points, group and name", lambda: md.entry_points(group="sagebrush.no.such.group", name="x"))
show("entry_points, type", lambda: type(md.entry_points(group="sagebrush.no.such.group")).__name__)
show("entry_points, positional", lambda: md.entry_points("sagebrush.no.such.group"))
EP, EPS = md.EntryPoint, md.EntryPoints
a = EP("a", "json.decoder:JSONDecoder.decode [x, y-z]", "g1")
b = EP(name="b", value="json", group="g2")
c = EP("c", "os.path : join", "g1")
show("EntryPoint repr", lambda: (repr(a), str(b)))
show("EntryPoint parts", lambda: (a.module, a.attr, a.extras, a.dist))
show("EntryPoint parts, a module", lambda: (b.module, b.attr, b.extras))
show("EntryPoint parts, spaces", lambda: (c.module, c.attr, c.extras))
show("EntryPoint load", lambda: a.load().__qualname__)
show("EntryPoint load, a module", lambda: b.load().__name__)
show("EntryPoint load, spaces", lambda: c.load().__name__)
show("EntryPoint load, missing", lambda: EP("x", "json:no_such_xyz", "g").load())
show("EntryPoint load, unparsable", lambda: EP("x", "%%", "g").load())
show("EntryPoint module, unparsable", lambda: EP("x", "not valid!!", "g").module)
show("EntryPoint extras, empty value", lambda: EP("x", "", "g").extras)
show("EntryPoint pattern", lambda: EP.pattern.pattern)
show("EntryPoint setattr", lambda: setattr(EP("q", "r", "s"), "name", "z"))
show("EntryPoint compare", lambda: (a == EP("a", "json.decoder:JSONDecoder.decode [x, y-z]", "g1"), a == b, a != b, a < b, b > a,
                                    hash(a) == hash(EP("a", "json.decoder:JSONDecoder.decode [x, y-z]", "g1"))))
show("EntryPoint == a tuple", lambda: a == ("a",))
show("EntryPoint matches", lambda: (a.matches(name="a"), a.matches(group="g1", name="a"), a.matches(name="b"), a.matches(),
                                    a.matches(module="json.decoder"), a.matches(extras=["x", "y"]), a.matches(dist=None)))
show("EntryPoint matches, not an attribute", lambda: a.matches(foo=1))
show("EntryPoint iter", lambda: list(a))
show("EntryPoint, two arguments", lambda: EP("a", "b"))
show("EntryPoint, dist", lambda: EP("a", "b", "c", dist=None))
show("EntryPoint mro", lambda: [t.__name__ for t in EP.__mro__])
eps = EPS([a, b, c])
show("EntryPoints repr", lambda: (repr(eps), repr(EPS())))
show("EntryPoints names, groups", lambda: (sorted(eps.names), sorted(eps.groups)))
show("EntryPoints select", lambda: eps.select(group="g1"))
show("EntryPoints select, nothing", lambda: eps.select())
show("EntryPoints select, type", lambda: type(eps.select(group="zz")).__name__)
show("EntryPoints [name]", lambda: eps["c"])
show("EntryPoints [missing]", lambda: eps["zz"])
show("EntryPoints [int]", lambda: eps[0])
show("EntryPoints [slice]", lambda: eps[0:1])
show("EntryPoints len, ==", lambda: (len(eps), eps == EPS([a, b, c]), EPS() == (), eps.select(name="a") == EPS([a])))
show("EntryPoints +", lambda: type(eps + eps).__name__)
show("EntryPoints mro, __dict__", lambda: ([t.__name__ for t in EPS.__mro__], hasattr(eps, "__dict__"), hasattr(a, "__dict__")))
