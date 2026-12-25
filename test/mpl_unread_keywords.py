"""The keywords that the public functions of lib/matplotlib, lib/mpl_toolkits and lib/seaborn take and never read: a
program giving one gets a picture without it, and no word about it.

    python3 test/mpl_unread_keywords.py --check     the gaps found are the ones test/mpl-unread-known.json lists
    python3 test/mpl_unread_keywords.py --write     takes the gaps closed out of that file (it never adds one)
    python3 test/mpl_unread_keywords.py --list      what is unread, by function
    python3 test/mpl_unread_keywords.py --self-test the analysis on small functions whose answer is known
(--only NAME,NAME: these functions alone, as Axes.plot,seaborn.kdeplot)

Each public function is run abstractly (its syntax tree, nothing imported) once per keyword: with that keyword given and
nothing known about its value, and nothing known about the other arguments.  The value is followed through assignments,
copies of the dictionary, loops over its items and the functions it is passed on to, by position, name or **kw.  The
keyword is
  read      if on some path the value reaches something: a drawing primitive, an attribute or option that some code
            loads, a test that decides more than an assignment, a call this file doesn't have the source of;
  refused   if every path raises;
  named in a warning, which counts as read: the program is told;
  unread    otherwise.
The names tried are the function's own parameters and, for one taking **kw, every keyword Matplotlib's (or seaborn's)
function of that name takes: test/mpl-keywords.json, which test/mpl_keywords_gen.py reads from the installed packages.
One more, that neither knows (zz_bogus), is tried too: a function dropping it drops every misspelt keyword.

A new unread keyword is to be read, or refused by name (NotImplementedError, or Matplotlib's own TypeError); the list of
known gaps only shrinks.  A "read" is a claim about the code, not about the picture: a keyword read and then drawn
wrong, or read for some values only, isn't found here.
"""
import ast
import builtins
import json
import multiprocessing
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
LIB = os.path.join(HERE, "..", "lib")
_DATA = frozenset("_cm.py _cmaps.py _library.py _names.py _rckeys.py _svg_advances.py _text_metrics.py "
                  "_text_metrics_bold.py".split())  # (tables: no functions that take keywords)
FILES = ["_graphics.py"] + sorted(
    os.path.relpath(os.path.join(d, f), LIB).replace(os.sep, "/")
    for top in ("matplotlib", "mpl_toolkits", "seaborn") for d, _, names in os.walk(os.path.join(LIB, top))
    for f in names if f.endswith(".py") and f not in _DATA)

# Keywords that change nothing in a picture: not reading one is right.  (Events and file structure; what a helper of
# plot returns (return_kwargs); the Figure or Axes an artist is added to, which it is in already; animated, which only
# leaves an artist to the animation that draws it.)
NO_PICTURE = frozenset("gid url urls picker pickradius mouseover rasterized animated return_kwargs figure axes navigate "
                       "navigate_mode forward_navigation_events".split())

# Functions whose answer only decides the data limits: a value that reaches nothing else is drawn as if not given.
LIMITS_ONLY = frozenset(["_off_data"])

# Keywords not read, rightly: what they choose doesn't exist here, or can't change what the function does.
_AXES_LABEL = "label"  # (a Figure's label is a name for the program: it is in no legend)
# (each refused by its Axes.set_ method; the path without it is an Axes given in place of a rectangle, whose keywords
# matplotlib ignores too, or a grid without Axes)
_REFUSED = "agg_filter axes_locator clip_box clip_path sketch_params transform"
_NO_HUE = "hue_order hue_norm legend"  # (these say how hue= is drawn, and hue= is refused there)
EXEMPT = {
    "matplotlib.use": "backend force",           # one backend, whatever is asked for
    "pyplot.show": "block",                      # figures are shown in the page: there is no window to wait for
    "Container": "kl",                           # the artists, which tuple.__new__ has read already
    "FuncAnimation": "blit cache_frame_data",    # how fast it is made, not what it shows
    "ArtistAnimation": "blit",
    "Animation": "blit",
    "Axes.set_anchor": "share",                  # it chooses the Axes the anchor is set on
    "Axes.set_clip_path": "transform",           # the path's, and a path is refused
    "Axes.set_sketch_params": "length randomness",  # the scale's, and a scale is refused
    "Figure.add_axes": _REFUSED,
    "Figure.add_subplot": _REFUSED,
    "pyplot.axes": _REFUSED,
    "PairGrid.set": _REFUSED,
    "Axes.get_figure": "root",                   # there are no subfigures
    "Legend.get_figure": "root",
    "Text.draw": "renderer",                     # there is one renderer
    "Figure.set_size_inches": "forward",         # there is no window to resize with the figure
    "Figure.set_figwidth": "forward",
    "Figure.set_figheight": "forward",
    "FigureCanvas.get_width_height": "physical", # a logical pixel is a physical one
    "NoNorm.inverse": "clip",                    # it maps every value to itself, as matplotlib's
    "AxLine2D.get_xdata": "orig",                # its coordinates are kept as given
    "AxLine2D.get_ydata": "orig",
    "Figure": _AXES_LABEL,
    "Axes.set_title": "zorder",                  # nothing else is drawn where a title is
    "seaborn.load_dataset": "data_home",         # nothing is kept on disk (its docstring says so)
    # (one variable, one color: hue=, y= of the densities, and lineplot's repeated x are refused with a message, and
    # these only say how those would be drawn; c, align, width and label are Python's "got multiple values" error)
    "seaborn.histplot": "align width " + _NO_HUE + " palette common_bins thresh pthresh pmax cbar cbar_ax cbar_kws",
    "seaborn.kdeplot": "c " + _NO_HUE + " palette common_grid common_norm levels thresh cbar cbar_ax cbar_kws",
    "seaborn.displot": _NO_HUE + " palette row_order col_order col_wrap",
    "seaborn.barplot": "label",
    "seaborn.boxplot": _NO_HUE + " dodge",
    "seaborn.violinplot": _NO_HUE + " dodge",
    "seaborn.stripplot": _NO_HUE + " dodge",
    "seaborn.swarmplot": _NO_HUE + " dodge warn_thresh",
    "seaborn.lineplot": _NO_HUE + " palette sizes size_order size_norm style_order markers "
                        "estimator errorbar n_boot seed weights err_style err_kws ci",
    "seaborn.jointplot": _NO_HUE + " palette",
    "seaborn.scatterplot": "markers sizes size_order size_norm style_order",
}

# Public functions taking **kw that the reference has no entry for, each with why nothing is dropped there.
NOT_IN_REFERENCE = {
    "matplotlib.cycler": "property names, checked when the cycle is used",
    "RcParams": "a dict's items: a key that is no rcParam is its KeyError",
    "RcParams.update": "the same",
    "Axes.set_prop_cycle": "a cycler's property names, checked by matplotlib._axes_props._prop_cycle",
    "Style": "a style's parameters, checked by matplotlib._annotations._style",
    "ConnectionStyle": "the same",
    "BarContainer": "hands them to Container, which takes label only",
    "SubplotSpec.subgridspec": "hands them to GridSpecFromSubplotSpec, which takes no **kw",
    "GridSpecFromSubplotSpec.update": "always raises: Matplotlib's has no update",
    "pyplot.GridSpec": "hands them to matplotlib.gridspec.GridSpec, which takes no **kw",
}

# Classes that draw and aren't Matplotlib's: no program calls them.
CLASS_KEYS = ("projection", "polar")  # (they choose another class of Axes: a keyword read there alone isn't read here)
DRAWERS = frozenset("Scene TablePrim ExtendTips Drawn figure_title".split())


class Raised(Exception):
    """the path being run raises"""


class Returned(Exception):
    pass


class Loop(Exception):
    """break or continue"""


class Decided(Exception):
    """the value has reached something: the rest of the run can't change the answer"""


class V:
    """an abstract value: const (known), dict, seq, obj (an instance of a class here), funcs, cls, mod or unk; taint: it
    comes from the keyword followed"""
    __slots__ = ("kind", "v", "taint", "open", "maybe")

    def __init__(self, kind, v=None, taint=False, open_=False):
        self.kind, self.v, self.taint, self.open = kind, v, taint, open_  # (open: a dict that may hold other keys too)
        self.maybe = False  # (a dict here, None or another value on another path)

    def lacks(self, k):
        """whether a dict that doesn't show the key k is known not to have it"""
        return not self.open or k in CLASS_KEYS


UNK = lambda taint=False: V("unk", None, taint)
CONST = lambda v: V("const", v)


def tainted(x, deep=True):
    if x.taint:
        return True
    if deep and x.kind == "dict":
        return any(tainted(e) for e in x.v.values())
    if deep and x.kind == "seq":
        return any(tainted(e) for e in x.v)
    return False


class Func:
    def __init__(self, mod, node, cls=None, env=None):
        self.mod, self.node, self.cls, self.env = mod, node, cls, env
        marks = [d.id for d in getattr(node, "decorator_list", ()) if isinstance(d, ast.Name)]
        self.static, self.of_class = "staticmethod" in marks, "classmethod" in marks


class Cls:
    def __init__(self, mod, node):
        self.mod, self.node, self.name = mod, node, node.name
        self.methods = {n.name: n for n in node.body if isinstance(n, ast.FunctionDef)}
        self.consts = {t.id: n.value for n in node.body if isinstance(n, ast.Assign) for t in n.targets
                       if isinstance(t, ast.Name)}
        for n in node.body:  # (get_c = get_color)
            if isinstance(n, ast.Assign) and isinstance(n.value, ast.Name) and n.value.id in self.methods:
                for t in n.targets:
                    if isinstance(t, ast.Name):
                        self.methods[t.id] = self.methods[n.value.id]


class Mod:
    def __init__(self, name, tree):
        self.name, self.tree = name, tree
        self.defs, self.consts, self.imports, self.busy, self.known = {}, {}, {}, set(), {}
        for n in tree.body:
            for m in [n] + (list(n.body) + list(getattr(n, "orelse", ())) if isinstance(n, (ast.Try, ast.If)) else []):
                if isinstance(m, (ast.Import, ast.ImportFrom)):
                    self.note_import(m, self.imports)
                elif isinstance(m, ast.FunctionDef):
                    self.defs[m.name] = Func(self, m)
                elif isinstance(m, ast.ClassDef):
                    self.defs[m.name] = Cls(self, m)
                elif isinstance(m, ast.Assign):
                    for t in m.targets:
                        if isinstance(t, ast.Name):
                            self.consts[t.id] = m.value

    @staticmethod
    def note_import(n, into):
        if isinstance(n, ast.Import):
            for a in n.names:
                into[a.asname or a.name.split(".")[0]] = (a.name if a.asname else a.name.split(".")[0], None)
        else:
            for a in n.names:
                into[a.asname or a.name] = (n.module, a.name)


class Program:
    def __init__(self, files=None):
        self.mods = {}
        self.loads, self.strings, self.stores = set(), set(), set()
        for f in files or FILES:
            src = open(os.path.join(LIB, f)).read() if isinstance(f, str) else f[1]
            name = (f if isinstance(f, str) else f[0])[:-3].replace("/", ".")
            name = name[:-9] if name.endswith(".__init__") else name
            tree = ast.parse(src)
            self.mods[name] = Mod(name, tree)
            self.mods[name].path = f if isinstance(f, str) else f[0]
            self.note_loads(tree)
        self.by_method = {}
        for m in self.mods.values():
            for c in m.defs.values():
                if isinstance(c, Cls):
                    for k in c.methods:
                        self.by_method.setdefault(k, []).append(c)

    def note_loads(self, tree):
        """the attributes loaded anywhere and the string keys looked up anywhere: a value stored under another name is
        stored for nobody"""
        for n in ast.walk(tree):
            if isinstance(n, ast.Attribute) and isinstance(n.ctx, ast.Load):
                self.loads.add(n.attr)
            elif isinstance(n, ast.Attribute):
                self.stores.add(n.attr)
            elif isinstance(n, ast.Subscript) and isinstance(n.ctx, ast.Load) and isinstance(n.slice, ast.Constant):
                self.strings.add(n.slice.value)
            elif isinstance(n, ast.Call):
                named = n.func.attr if isinstance(n.func, ast.Attribute) else getattr(n.func, "id", "")
                if named in ("get", "pop", "getattr", "hasattr"):
                    for a in n.args:
                        for key in self.axis_keys(a) if isinstance(a, ast.BinOp) else [a.value] if isinstance(a, ast.Constant) else ():
                            self.strings.add(key)
                            self.loads.add(key)
            elif isinstance(n, (ast.Tuple, ast.List, ast.Set)):  # (for k in ("a", "b"): o.get(k))
                self.strings.update(e.value for e in n.elts if isinstance(e, ast.Constant) and isinstance(e.value, str))
            elif isinstance(n, ast.Compare) and isinstance(n.left, ast.Constant):
                self.strings.add(n.left.value)

    @staticmethod
    def axis_keys(n):
        """a key made of an axis's name, "_" + a + "subs": that of x and that of y; none for another expression"""
        parts = []
        while isinstance(n, ast.BinOp) and isinstance(n.op, ast.Add):
            parts.insert(0, n.right)
            n = n.left
        parts.insert(0, n)
        if any(not (isinstance(q, ast.Name) or isinstance(q, ast.Constant) and isinstance(q.value, str)) for q in parts) \
                or sum(isinstance(q, ast.Name) for q in parts) != 1:
            return []
        return ["".join(axis if isinstance(q, ast.Name) else q.value for q in parts) for axis in "xy"]

    def mro(self, c):
        out = [c]
        for b in c.node.bases:
            name = b.id if isinstance(b, ast.Name) else b.attr if isinstance(b, ast.Attribute) else None
            d = self.lookup(c.mod, name) if name else None
            if isinstance(d, Cls):
                out += [x for x in self.mro(d) if x not in out]
        return out

    def lookup(self, mod, name):
        """the function or class a module's name means, or None"""
        if name in mod.defs:
            return mod.defs[name]
        if name in mod.imports:
            m, n = mod.imports[name]
            return self.member(m, n) if n else None
        return None

    def member(self, m, n):
        if m in self.mods and self.mods[m] is not None:
            return self.lookup(self.mods[m], n)
        return None

    def method(self, c, name):
        for k in self.mro(c):
            if name in k.methods:
                return Func(k.mod, k.methods[name], k)
        return None


PURE = set("float int str bool complex len list tuple dict set frozenset min max abs round sum isinstance issubclass sorted "
           "reversed zip enumerate range map filter any all iter next repr type id callable hasattr getattr divmod "
           "slice ord chr format builtin_range vars".split())


MUTATORS = frozenset("append add extend insert update setdefault remove discard pop clear sort".split())


class Run:
    """one abstract run of a public function"""

    def __init__(self, prog, early=False, followed=None, others=False):
        self.prog, self.followed, self.others = prog, followed, others
        self.sunk = []         # what the value reached
        self.early = early     # (a named parameter: read as soon as it reaches something, whatever raises after)
        self.tentative = 0     # (in a method of one of several classes: read only when each reads it)
        self.stack = []
        self.recursed = False
        self.steps = 0

    def sink(self, why, node=None):
        self.sunk.append((why, getattr(node, "lineno", 0)))
        if self.early and not self.tentative:
            raise Decided

    # ---- functions

    def call(self, f, args, kwargs, star=None, self_=None):
        """runs f; args: [V], kwargs: {name: V}, star: a dict V for **"""
        key = (id(f.node), tuple(sorted(k for k, v in kwargs.items() if tainted(v))),
               tuple(i for i, a in enumerate(args) if tainted(a)))
        if key in self.stack or len(self.stack) > 14:
            self.recursed = True
            return UNK(any(map(tainted, args)) or any(map(tainted, kwargs.values())))
        a = f.node.args
        env = dict(f.env or {})
        names = [p.arg for p in a.posonlyargs + a.args]
        if self_ is not None and not f.static and names:
            env[names[0]] = self_
            names = names[1:]
        elif f.cls is not None and not f.static and names and names[0] in ("self", "cls"):
            env[names[0]] = V("obj", [f.cls])
            names = names[1:]
        kwonly = [p.arg for p in a.kwonlyargs]
        dflt = dict(zip([p.arg for p in a.posonlyargs + a.args][::-1], a.defaults[::-1]))
        dflt.update({p.arg: d for p, d in zip(a.kwonlyargs, a.kw_defaults) if d is not None})
        given = dict(kwargs)
        rest = {}
        if star is not None:
            for k, v in star.v.items():
                given.setdefault(k, v)
        for n, v in zip(names, args):
            env[n] = v
        if a.vararg:
            extra = args[len(names):]
            env[a.vararg.arg] = V("seq", extra) if extra else UNK()
        for k, v in given.items():
            if k in names or k in kwonly:
                env[k] = v
            elif a.kwarg:
                rest[k] = v
            else:
                if tainted(v):
                    raise Raised("unexpected keyword")
        for n in names + kwonly:
            if n not in env or (n not in given and n not in names[:len(args)]):
                # (a parameter this call leaves out has its default; in the public function, anything)
                env[n] = self.default(f, dflt.get(n)) if self.stack and (star is None or star.lacks(n)) else UNK()
        if a.kwarg:
            # (a parameter followed in the public function: anything may be in its **kw)
            env[a.kwarg.arg] = V("dict", rest, False, star.open if star is not None else not self.stack and self.others) \
                if self.stack or rest else UNK()
        self.stack.append(key)
        try:
            frame = Frame(self, f, env)
            return frame.body(f.node.body if isinstance(f.node, ast.FunctionDef) else [ast.Return(f.node.body)])
        finally:
            self.stack.pop()

    def default(self, f, node):
        if isinstance(node, ast.Constant):
            return CONST(node.value)
        return UNK()


class Frame:
    def __init__(self, run, f, env):
        self.run, self.prog, self.f, self.mod, self.env = run, run.prog, f, f.mod, env
        self.returned = []
        self.weak = 0
        self.more = False      # (whether the last comprehension ran over an open dictionary's items)
        self.chosen = [False]  # (whether the last comprehension's conditions read the value)

    # ---- statements

    def body(self, stmts):
        try:
            self.block(stmts)
        except Returned:
            pass
        except Raised:
            if not self.returned:  # (an earlier path may have returned)
                raise
        if not self.returned:
            return CONST(None)
        out = self.returned[0]
        for r in self.returned[1:]:
            out = self.join(out, r)
        return out

    def join(self, a, b):
        if a is b:
            return a
        if a.kind == b.kind == "const" and type(a.v) is type(b.v) and a.v == b.v:
            return V("const", a.v, a.taint or b.taint)
        if a.kind == b.kind == "dict":
            return V("dict", {**a.v, **b.v}, a.taint or b.taint, a.open or b.open)
        if a.kind == b.kind == "funcs":
            return V("funcs", a.v + b.v, a.taint or b.taint)
        for x, y in ((a, b), (b, a)):
            if x.kind == "dict" and x.v and not y.taint:
                x.maybe = True
                return x
        return V("unk", "local" if self.made_here(a) and self.made_here(b) else None, tainted(a) or tainted(b))

    def block(self, stmts):
        for s in stmts:
            self.run.steps += 1
            getattr(self, "s_" + type(s).__name__, self.s_other)(s)

    def s_other(self, s):
        raise NotImplementedError("statement %s, %s:%d" % (type(s).__name__, self.mod.name, s.lineno))

    def s_Pass(self, s):
        pass

    s_Global = s_Nonlocal = s_Pass

    def s_Import(self, s):
        for a in s.names:
            name = a.name if a.asname else a.name.split(".")[0]
            self.env[a.asname or name] = V("mod", name) if name in self.prog.mods else UNK()

    def s_ImportFrom(self, s):
        for a in s.names:
            d = self.prog.member(s.module, a.name)
            m = self.prog.mods.get(s.module)
            self.env[a.asname or a.name] = V("funcs", [d]) if isinstance(d, Func) else V("cls", d) if isinstance(d, Cls) \
                else self.constant(m, a.name) if m is not None and a.name in m.consts \
                else V("mod", s.module + "." + a.name) if "%s.%s" % (s.module, a.name) in self.prog.mods else UNK()

    def s_FunctionDef(self, s):
        f = Func(self.mod, s, None, self.env)
        self.env[s.name] = self.closure(f)

    def closure(self, f):
        """a function made here: its body run once, its arguments unknown; tainted when what it returns is"""
        kept, early, self.run.early = self.run.sunk, self.run.early, False
        self.run.sunk = []
        try:
            r, sunk = self.dry(f), self.run.sunk
        finally:
            self.run.sunk, self.run.early = kept, early
        # (called here it is run with what it is given; handed on, it is the value's when it uses it)
        return V("funcs", [f], tainted(r) or bool(sunk))

    def dry(self, f):
        a = f.node.args
        env = dict(self.env)
        for p in a.posonlyargs + a.args + a.kwonlyargs + ([a.vararg] if a.vararg else []) + ([a.kwarg] if a.kwarg else []):
            env[p.arg] = UNK()
        sub = Frame(self.run, Func(self.mod, f.node, self.f.cls, env), env)
        r = UNK()
        if len(self.run.stack) < 14:
            self.run.stack.append(("closure", id(f.node)))
            try:
                r = sub.body(f.node.body if isinstance(f.node, ast.FunctionDef) else [ast.Return(f.node.body)])
            except (Raised, Loop):
                pass
            finally:
                self.run.stack.pop()
        return r

    def s_ClassDef(self, s):
        self.env[s.name] = UNK()

    def s_Return(self, s):
        self.returned.append(self.e(s.value) if s.value is not None else CONST(None))
        raise Returned

    def s_Raise(self, s):
        raise Raised

    def s_Break(self, s):
        raise Loop

    s_Continue = s_Break

    def s_Assert(self, s):
        if self.e(s.test).taint:
            self.run.sink("assert", s)

    def s_Expr(self, s):
        self.e(s.value)

    def s_Assign(self, s):
        v = self.e(s.value)
        for t in s.targets:
            self.assign(t, v)

    def s_AnnAssign(self, s):
        if s.value is not None:
            self.assign(s.target, self.e(s.value))

    def s_AugAssign(self, s):
        v = self.e(s.value)
        old = self.e(s.target) if isinstance(s.target, ast.Name) else UNK()
        self.assign(s.target, UNK(tainted(v) or tainted(old)))

    def assign(self, t, v):
        if isinstance(t, ast.Name):
            old = self.env.get(t.id)
            self.env[t.id] = self.join(old, v) if self.weak and old is not None and old is not v else v
        elif isinstance(t, (ast.Tuple, ast.List)):
            vs = v.v if v.kind == "seq" else [CONST(x) for x in v.v] if v.kind == "const" and isinstance(v.v, (tuple, list)) else None
            star = any(isinstance(x, ast.Starred) for x in t.elts)
            for i, x in enumerate(t.elts):
                got = vs[i] if vs is not None and len(vs) == len(t.elts) and not star else UNK(tainted(v))
                self.assign(x.value if isinstance(x, ast.Starred) else x, got)
        elif isinstance(t, ast.Attribute):
            self.e(t.value)
            self.store(t.attr, v, t)
        elif isinstance(t, ast.Subscript):
            base, key = self.e(t.value), self.e(t.slice)
            if tainted(key):
                self.run.sink("key", t)
            if base.kind == "dict" and key.kind == "const" and self.hashable(key.v):
                old = base.v.get(key.v)
                base.v[key.v] = v if not self.weak or old is None else self.join(old, v)
            elif tainted(v):
                self.into(t.value, base, key, v, t)
        elif isinstance(t, ast.Starred):
            self.assign(t.value, v)

    @staticmethod
    def hashable(v):
        try:
            hash(v)
            return True
        except TypeError:
            return False

    def into(self, node, base, key, v, at):
        """a tainted value stored in a container: a local one becomes tainted, another is a sink unless its key is one
        nothing looks up"""
        root = node
        while isinstance(root, (ast.Subscript, ast.Attribute)):
            root = root.value
        if isinstance(node, ast.Name) and node.id in self.env and self.made_here(self.env[node.id]) \
                and node.id not in self.params():
            self.env[node.id] = V("unk", "local", True)
        elif isinstance(key, V) and key.kind == "const" and isinstance(key.v, str) and key.v not in self.prog.strings:
            pass  # (an option nobody reads)
        else:
            self.run.sink("stored", at)

    @staticmethod
    def made_here(v):
        """a list, dict or set this function made (a display, dict(...)), not one got from an object, which others see"""
        return v.kind in ("seq", "const", "dict") or v.kind == "unk" and v.v == "local"

    def params(self):
        a = self.f.node.args
        return {p.arg for p in a.posonlyargs + a.args + a.kwonlyargs}

    def store(self, attr, v, at):
        if not tainted(v):
            return
        if v.kind == "dict" and not v.taint:
            if attr in self.prog.loads and any(tainted(x) and (not isinstance(k, str) or k in self.prog.strings)
                                               for k, x in v.v.items()):
                self.run.sink("option", at)
        elif attr in self.prog.loads or not attr.startswith("_"):  # (a public attribute: the program may read it)
            self.run.sink("attribute " + attr, at)

    def s_Delete(self, s):
        for t in s.targets:
            if isinstance(t, ast.Name):
                self.env.pop(t.id, None)
            elif isinstance(t, ast.Subscript):
                b, k = self.e(t.value), self.e(t.slice)
                if b.kind == "dict" and k.kind == "const" and not self.weak:
                    b.v.pop(k.v, None)

    def test(self, n):
        """an expression as a condition: that a dictionary or list is there, holding the value or not, isn't a use of it"""
        if isinstance(n, ast.BoolOp):
            is_and, taint, open_ = isinstance(n.op, ast.And), False, False
            for x in n.values:
                try:
                    v = self.test(x)
                except Raised:
                    if not open_:
                        raise
                    return UNK(taint)  # (it may not be reached)
                t = self.truth(v)
                if t is None or v.taint:
                    taint, open_ = taint or v.taint, True
                elif t is not is_and:
                    return UNK(True) if taint else CONST(not is_and)
            return UNK(taint) if open_ else CONST(is_and)
        if isinstance(n, ast.UnaryOp) and isinstance(n.op, ast.Not):
            v = self.test(n.operand)
            t = self.truth(v)
            return CONST(not t) if t is not None and not v.taint else UNK(v.taint)
        v = self.e(n)
        if v.kind in ("dict", "seq"):
            t = self.truth(v) if v.kind == "dict" else bool(v.v) or (None if v.open else False)
            return CONST(t) if t is not None and not v.taint else UNK(v.taint)
        return v

    def s_If(self, s):
        t = self.test(s.test)
        known = self.truth(t)
        if known is not None and not t.taint:
            return self.block(s.body if known else s.orelse)
        if tainted(t):
            # (a test of the value that only chooses between assignments decides nothing by itself)
            stmts = s.body + s.orelse
            names = [x.id for a in stmts if isinstance(a, ast.Assign) for y in a.targets for x in ast.walk(y)
                     if isinstance(x, ast.Name) and isinstance(x.ctx, ast.Store)]
            if all(isinstance(a, ast.Assign) and all(isinstance(y, (ast.Name, ast.Tuple)) for y in a.targets) for a in stmts):
                self.either(s.body, s.orelse)
                for n in names:
                    if self.env[n].kind not in ("dict",):
                        self.env[n] = UNK(True)
                return
            self.run.sink("test", s)
        self.either(s.body, s.orelse)

    def either(self, *blocks):
        """each of the blocks may run: they all raise, or what they assign may hold"""
        ends, outs, before = [], [], dict(self.env)
        for b in blocks:
            copies = {}
            self.env.clear()
            self.env.update((k, self.copied(v, copies)) for k, v in before.items())
            try:
                self.block(b)
                ends.append(None)
                outs.append((dict(self.env), copies))
            except (Raised, Returned, Loop) as e:
                ends.append(type(e))
        self.env.clear()
        self.env.update(self.merged(before, outs) if outs else before)
        if None not in ends:
            for k in (Returned, Loop, Raised):  # (a path that goes on is one that goes on)
                if k in ends:
                    raise k

    def copied(self, v, copies):
        """v for one branch: a dictionary's contents its own there (copies: by id, the copy and the dictionary)"""
        if v.kind != "dict":
            return v
        if id(v) not in copies:
            copies[id(v)] = c = V("dict", {}, v.taint, v.open), v
            c[0].v.update((k, self.copied(x, copies)) for k, x in v.v.items())
        return copies[id(v)][0]

    def merged(self, before, outs):
        """the variables after branches that all may have run: each value one of theirs"""
        back = {id(c): v for _, copies in outs for c, v in copies.values()}
        real = lambda v: back.get(id(v), v)
        for i in {i for _, copies in outs for i in copies}:
            got = [copies[i] for _, copies in outs if i in copies]
            v, new = got[0][1], {}
            for c, _ in got:
                for k, x in c.v.items():
                    x = real(x)
                    new[k] = self.join(new[k], x) if k in new and new[k] is not x else x
            v.v, v.taint = new, any(c.taint for c, _ in got)
        env = {}
        for e, _ in outs:
            for k, x in e.items():
                x = real(x)
                env[k] = self.join(env[k], x) if k in env and env[k] is not x else x
        return env

    def truth(self, t):
        if t.taint and t.kind != "const":
            return None
        if t.kind == "const":
            try:
                return bool(t.v)
            except Exception:
                return None
        if t.kind == "dict":
            return None if t.maybe else True if t.v else None if t.taint or t.open else False
        if t.kind == "funcs" or t.kind == "cls":
            return True
        return None

    def s_While(self, s):
        t = self.e(s.test)
        if tainted(t):
            self.run.sink("test", s)
        self.once(s.body)
        self.block(s.orelse)

    def once(self, stmts):
        self.weak += 1
        try:
            self.block(stmts)
            self.block(stmts)
        except Loop:
            pass
        except Raised:
            pass  # (a loop that may not run)
        except Returned:
            pass
        finally:
            self.weak -= 1

    def items(self, it):
        """the values a loop over it takes, or None when not known"""
        if it.kind == "seq":
            return it.v
        if it.kind == "dict":
            return [CONST(k) for k in list(it.v)]
        if it.kind == "const" and not it.taint:
            try:
                vs = list(it.v)
            except TypeError:
                return None
            return [CONST(x) for x in vs] if len(vs) <= 400 else None
        return None

    def s_For(self, s):
        it = self.e(s.iter)
        vs = self.items(it)
        if vs is None:
            self.weak += 1
            try:
                self.assign(s.target, UNK(tainted(it)))
            finally:
                self.weak -= 1
            self.once(s.body)
            if tainted(it):  # (at least how often the body runs)
                self.run.sink("loop", s)
        else:
            for v in vs:
                w, self.weak = self.weak, 0  # (the target is this value, whatever else may hold)
                try:
                    self.assign(s.target, v)
                finally:
                    self.weak = w
                try:
                    self.block(s.body)
                except Loop:
                    continue
        self.block(s.orelse)

    def s_With(self, s):
        for i in s.items:
            v = self.e(i.context_expr)
            if i.optional_vars is not None:
                self.assign(i.optional_vars, v)
        self.block(s.body)

    def s_Try(self, s):
        end = None
        try:
            self.block(s.body)
            self.block(s.orelse)
        except (Raised, Returned, Loop) as e:
            end = e
        # (the handlers may run: one that goes on or returns means the statement doesn't always raise)
        ends = []
        for h in s.handlers:
            if h.name:
                self.env[h.name] = UNK()
            self.weak += 1
            try:
                self.block(h.body)
                ends.append(None)
            except (Raised, Returned, Loop) as e:
                ends.append(e)
            finally:
                self.weak -= 1
        self.block(s.finalbody)
        if end is not None:
            if isinstance(end, Raised):
                for e in ends:
                    if e is None:
                        return
                    if not isinstance(e, Raised):
                        raise e
            raise end

    # ---- expressions

    def e(self, n):
        return getattr(self, "e_" + type(n).__name__, self.e_other)(n)

    def e_other(self, n):
        return UNK(any(tainted(self.e(c)) for c in ast.iter_child_nodes(n) if isinstance(c, ast.expr)))

    def e_Constant(self, n):
        return CONST(n.value)

    def e_Name(self, n):
        if n.id in self.env:
            return self.env[n.id]
        d = self.prog.lookup(self.mod, n.id)
        if isinstance(d, Func):
            return V("funcs", [d])
        if isinstance(d, Cls):
            return V("cls", d)
        if n.id in self.mod.consts:
            return self.constant(self.mod, n.id)
        if n.id in self.mod.imports:
            m, x = self.mod.imports[n.id]
            if x is None or m + "." + x in self.prog.mods:
                return V("mod", m if x is None else m + "." + x)
            if m in self.prog.mods and x in self.prog.mods[m].consts:
                return self.constant(self.prog.mods[m], x)
        return UNK()

    def constant(self, mod, name):
        got = mod.known.get(name)
        if got is not None:
            return got
        if (mod.name, name) in mod.busy:
            return UNK()
        mod.busy.add((mod.name, name))
        try:
            v = Frame(Run(self.prog), Func(mod, ast.parse("def f(): pass").body[0]), {}).e(mod.consts[name])
        except (Raised, Returned, Loop):
            v = UNK()
        finally:
            mod.busy.discard((mod.name, name))
        v = self.fix(v)
        if v.kind == "const":  # (never changed in place: mutate makes another)
            mod.known[name] = v
        return v

    def class_constant(self, classes, attr):
        """self.NAMES, given in the class and never set on an instance"""
        got = [next(((k.mod, k.consts[attr]) for k in self.prog.mro(c) if attr in k.consts), None) for c in classes]
        if len(got) != 1 or got[0] is None or attr in self.prog.stores:
            return UNK()
        try:
            return self.fix(Frame(Run(self.prog), Func(got[0][0], ast.parse("def f(): pass").body[0]), {}).e(got[0][1]))
        except (Raised, Returned, Loop):
            return UNK()

    def fix(self, v):
        """a module's dict display as a constant, when all of it is known"""
        if v.kind == "dict" and all(x.kind == "const" for x in v.v.values()):
            return CONST({k: x.v for k, x in v.v.items()})
        if v.kind == "seq" and all(x.kind == "const" for x in v.v):
            return CONST([x.v for x in v.v])
        return v

    def e_Attribute(self, n):
        b = self.e(n.value)
        if b.kind == "obj":
            fs = [f for f in (self.prog.method(c, n.attr) for c in b.v) if f]
            if fs:
                return V("funcs", [("bound", f, b) for f in fs])
            return self.class_constant(b.v, n.attr)
        if b.kind == "mod":
            d = self.prog.member(b.v, n.attr)
            if d is None and b.v == "matplotlib.pyplot":  # (pyplot's functions made in a loop: the Axes method)
                ax = self.prog.mods[b.v].defs["Axes"]
                d = self.prog.method(ax, {"title": "set_title", "xlabel": "set_xlabel", "ylabel": "set_ylabel"}.get(n.attr, n.attr))
                if d is not None:
                    return V("funcs", [("bound", d, V("obj", [ax]))])
            if isinstance(d, Func):
                return V("funcs", [d])
            if isinstance(d, Cls):
                return V("cls", d)
            m = self.prog.mods.get(b.v)
            if m is not None and n.attr in m.consts:
                return self.constant(m, n.attr)
            if b.v + "." + n.attr in self.prog.mods:
                return V("mod", b.v + "." + n.attr)
            return UNK()
        if b.kind == "cls":
            f = self.prog.method(b.v, n.attr)
            if f is None:
                return self.class_constant([b.v], n.attr)
            return V("funcs", [("bound", f, b) if f.of_class else ("unbound", f, UNK())])
        return UNK(b.taint)

    def e_Subscript(self, n):
        b, k = self.e(n.value), self.e(n.slice)
        if b.kind == "dict" and k.kind == "oneof":
            return UNK(b.taint or any(self.hashable(x.v) and x.v in b.v and tainted(b.v[x.v]) for x in k.v))
        if b.kind == "dict" and k.kind == "const" and self.hashable(k.v):
            return b.v.get(k.v) or UNK(b.taint)
        if b.kind == "const" and k.kind == "const" and not b.taint and not k.taint:
            try:
                return CONST(b.v[k.v])
            except Exception:
                return UNK()
        if b.kind == "seq" and k.kind == "const" and isinstance(k.v, int) and -len(b.v) <= k.v < len(b.v):
            return b.v[k.v]
        return UNK(tainted(b) or tainted(k))

    def e_Slice(self, n):
        return UNK(any(tainted(self.e(x)) for x in (n.lower, n.upper, n.step) if x is not None))

    def e_Tuple(self, n):
        vs = []
        for x in n.elts:
            if isinstance(x, ast.Starred):
                got = self.items(self.e(x.value))
                if got is None:
                    return UNK(any(tainted(self.e(y.value if isinstance(y, ast.Starred) else y)) for y in n.elts))
                vs += got
            else:
                vs.append(self.e(x))
        if all(v.kind == "const" and not v.taint for v in vs):
            made = [v.v for v in vs]
            if isinstance(n, ast.Set):
                return CONST(frozenset(made)) if all(map(self.hashable, made)) else UNK()
            return CONST(made if isinstance(n, ast.List) else tuple(made))
        return V("seq", vs)

    e_List = e_Set = e_Tuple

    def e_Dict(self, n):
        out = {}
        taint = more = False
        for k, v in zip(n.keys, n.values):
            x = self.e(v)
            if k is None:
                if x.kind == "dict":
                    out.update(x.v)
                    taint, more = taint or x.taint, more or x.open
                elif x.kind == "const" and isinstance(x.v, dict):
                    out.update({a: CONST(b) for a, b in x.v.items()})
                else:
                    taint = taint or tainted(x)
                continue
            key = self.e(k)
            if key.kind == "const" and self.hashable(key.v):
                out[key.v] = x
            else:
                taint = taint or tainted(x) or tainted(key)
        return V("dict", out, taint, more)

    def comp(self, n, make):
        """runs a comprehension; make() is called for each element known, or once"""
        saved, exact, chosen = dict(self.env), [True], self.chosen
        chosen[0] = self.more = False

        def gen(i):
            if i == len(n.generators):
                return make()
            g = n.generators[i]
            it = self.e(g.iter)
            vs = self.items(it)
            self.more = self.more or it.open
            if vs is None:
                exact[0] = False
                vs = [UNK(tainted(it))]
            for v in vs:
                w, self.weak = self.weak, 0
                try:
                    self.assign(g.target, v)
                finally:
                    self.weak = w
                keep = True
                for c in g.ifs:
                    t = self.test(c)
                    known = self.truth(t)
                    if known is False and not t.taint:
                        keep = False
                        break
                    if known is None or t.taint:
                        exact[0] = False
                    chosen[0] = chosen[0] or tainted(t)
                if keep:
                    gen(i + 1)
        try:
            gen(0)
        finally:
            self.env.clear()
            self.env.update(saved)
        return exact[0]

    def e_ListComp(self, n):
        out = []
        if self.comp(n, lambda: out.append(self.e(n.elt))) and not self.chosen[0]:
            if all(v.kind == "const" and not v.taint for v in out):
                return CONST([v.v for v in out])
            return V("seq", out)
        return V("unk", "local", self.chosen[0] or any(map(tainted, out)))

    e_SetComp = e_GeneratorExp = e_ListComp

    def e_DictComp(self, n):
        out, taint = {}, [False]

        def make():
            k, v = self.e(n.key), self.e(n.value)
            if k.kind == "const" and self.hashable(k.v):
                out[k.v] = v
            else:
                taint[0] = taint[0] or tainted(k) or tainted(v)
        exact = self.comp(n, make)
        taint[0] = taint[0] or self.chosen[0]
        if out or exact:
            return V("dict", out, taint[0], self.more)
        return V("unk", "local", taint[0])

    def e_IfExp(self, n):
        t = self.test(n.test)
        known = self.truth(t)
        if known is not None and not t.taint:
            return self.e(n.body if known else n.orelse)
        got = []
        for x in (n.body, n.orelse):
            try:
                got.append(self.e(x))
            except Raised:
                pass
        if not got:
            raise Raised
        if len(got) == 2 and not tainted(t) and all(v.kind == "const" and not v.taint for v in got):
            return V("oneof", got)  # ("right" if twin else "left")
        r = self.join(got[0], got[-1])
        return V(r.kind, r.v, r.taint or tainted(t)) if tainted(t) and r.kind not in ("dict",) else r

    def e_BoolOp(self, n):
        is_and = isinstance(n.op, ast.And)
        out = None
        for x in n.values:
            try:
                v = self.e(x)
            except Raised:
                if out is None:
                    raise
                return UNK(tainted(out))  # (it may not be reached)
            t = self.truth(v)
            if t is not None and not v.taint and t is not is_and:
                # (one operand decides: the whole is true or false, whatever the unknown ones before it are)
                return v if out is None else UNK(True) if tainted(out) else CONST(not is_and)
            if t is None or v.taint:
                out = v if out is None else UNK(tainted(out) or tainted(v))
            last = v
        return last if out is None else out if t is None or v.taint else UNK(tainted(out) or tainted(last))

    def e_UnaryOp(self, n):
        v = self.e(n.operand)
        if isinstance(n.op, ast.Not):
            t = self.truth(v)
            return CONST(not t) if t is not None and not v.taint else UNK(tainted(v))
        if v.kind == "const" and not v.taint:
            try:
                return CONST(-v.v if isinstance(n.op, ast.USub) else +v.v if isinstance(n.op, ast.UAdd) else ~v.v)
            except TypeError:
                return UNK()
        return UNK(tainted(v))

    def e_BinOp(self, n):
        a, b = self.fix(self.e(n.left)), self.fix(self.e(n.right))
        if a.kind == b.kind == "const" and not a.taint and not b.taint:
            try:
                code = compile(ast.Expression(ast.BinOp(ast.Name("a", ast.Load()), n.op, ast.Name("b", ast.Load()), lineno=1,
                               col_offset=0)), "", "eval") if False else None
                op = {ast.Add: lambda: a.v + b.v, ast.Sub: lambda: a.v - b.v, ast.Mult: lambda: a.v * b.v,
                      ast.Mod: lambda: a.v % b.v, ast.BitOr: lambda: a.v | b.v, ast.Div: lambda: a.v / b.v}.get(type(n.op))
                return CONST(op()) if op and code is None else UNK()
            except Exception:
                return UNK()
        return UNK(tainted(a) or tainted(b))

    def e_Compare(self, n):
        vals = [self.e(n.left)] + [self.e(c) for c in n.comparators]
        if len(n.ops) == 1:
            a, b, op = vals[0], vals[1], n.ops[0]
            if isinstance(op, (ast.Is, ast.IsNot)) and b.kind == "const" and b.v is None:
                if a.maybe:
                    return UNK(a.taint)
                # (the keyword is given: not None)
                if a.taint and a.kind != "const" or a.kind in ("dict", "seq", "funcs", "cls", "obj"):
                    return CONST(isinstance(op, ast.IsNot)) if a.taint or a.kind != "obj" else UNK()
            if isinstance(op, (ast.Is, ast.IsNot)) and a.kind == b.kind == "cls":
                return CONST((a.v is b.v) == isinstance(op, ast.Is))
            if isinstance(op, (ast.In, ast.NotIn)) and a.kind == "oneof" and b.kind == "dict":
                return UNK(b.taint)
            if isinstance(op, (ast.In, ast.NotIn)) and b.kind == "dict" and not a.taint:  # (which names are there)
                if not (a.kind == "const" and self.hashable(a.v)):
                    return UNK(b.taint)
            if isinstance(op, (ast.In, ast.NotIn)) and a.kind == "const" and not a.taint:
                if b.kind == "dict" and self.hashable(a.v):
                    if a.v in b.v:
                        return CONST(isinstance(op, ast.In))
                    return UNK(b.taint) if b.taint or not b.lacks(a.v) else CONST(isinstance(op, ast.NotIn))
            if a.kind == b.kind == "const" and not a.taint and not b.taint:
                try:
                    f = {ast.Eq: lambda: a.v == b.v, ast.NotEq: lambda: a.v != b.v, ast.In: lambda: a.v in b.v,
                         ast.NotIn: lambda: a.v not in b.v, ast.Is: lambda: a.v is b.v, ast.IsNot: lambda: a.v is not b.v,
                         ast.Lt: lambda: a.v < b.v, ast.Gt: lambda: a.v > b.v, ast.LtE: lambda: a.v <= b.v,
                         ast.GtE: lambda: a.v >= b.v}[type(op)]
                    return CONST(f())
                except Exception:
                    return UNK()
        return UNK(any(map(tainted, vals)))

    def e_JoinedStr(self, n):
        return UNK(any(tainted(self.e(v.value)) for v in n.values if isinstance(v, ast.FormattedValue)))

    def e_NamedExpr(self, n):
        v = self.e(n.value)
        self.assign(n.target, v)
        return v

    def e_Lambda(self, n):
        return self.closure(Func(self.mod, n, None, self.env))

    def e_Starred(self, n):
        return self.e(n.value)

    def e_Yield(self, n):
        if n.value is not None and tainted(self.e(n.value)):
            self.run.sink("yielded", n)
        return UNK()

    # ---- calls

    def e_Call(self, n):
        # (super().f(...))
        if isinstance(n.func, ast.Attribute) and isinstance(n.func.value, ast.Call) \
                and isinstance(n.func.value.func, ast.Name) and n.func.value.func.id == "super" and self.f.cls is not None:
            up = [Func(k.mod, k.methods[n.func.attr], k) for k in self.prog.mro(self.f.cls)[1:] if n.func.attr in k.methods]
            me = self.env.get("self", V("obj", [self.f.cls]))
            fn, base = V("funcs", [("bound", up[0], me)]) if up else UNK(), None
        elif isinstance(n.func, ast.Attribute):
            base = self.e(n.func.value)
            if n.func.attr == "__new__" and base.kind == "cls":
                return V("obj", [base.v])
            r = self.on_value(n, base)
            if r is not None:
                return r
            fn = self.e_Attribute(n.func)
            if fn.kind == "unk" and base.kind == "unk" and not base.taint:
                fn = self.by_name(n.func, fn)
        else:
            base, fn = None, self.e(n.func)
        args, kwargs, star, loose = [], {}, None, False
        for a in n.args:
            v = self.e(a)
            if isinstance(a, ast.Starred):
                got = self.items(v)
                if got is None:
                    loose = loose or tainted(v)
                    args.append(UNK(tainted(v)))
                else:
                    args += got
            else:
                args.append(v)
        for k in n.keywords:
            v = self.e(k.value)
            if k.arg is not None:
                kwargs[k.arg] = v
            elif v.kind == "dict":
                star = V("dict", {**(star.v if star else {}), **v.v}, v.taint or bool(star and star.taint), v.open or bool(star and star.open))
            elif v.kind == "const" and isinstance(v.v, dict):
                star = V("dict", {**(star.v if star else {}), **{a: CONST(b) for a, b in v.v.items()}},
                         bool(star and star.taint), bool(star and star.open))
            elif tainted(v):
                loose = True
        dirty = loose or any(map(tainted, args)) or any(map(tainted, kwargs.values())) or (star is not None and tainted(star))
        name = n.func.id if isinstance(n.func, ast.Name) else n.func.attr if isinstance(n.func, ast.Attribute) else ""
        if name in LIMITS_ONLY:
            return UNK()
        if name in ("_not_drawn", "warn") and self.run.followed and any(
                a.kind == "const" and isinstance(a.v, str) and re.search(r"\b%s\b" % re.escape(self.run.followed), a.v) for a in args):
            self.run.sink("named in a warning", n)
        if star is not None and star.taint and not (isinstance(n.func, ast.Name) and name in PURE):
            # (a dictionary of options passed on whole, line_kws=...: what it is passed to reads or checks its keys)
            self.run.sink("options of " + name, n)
        if fn.kind == "funcs" and not loose:
            return self.functions(n, fn, args, kwargs, star, dirty)
        if fn.kind == "cls" and not loose:
            f = self.prog.method(fn.v, "__init__")
            me = V("obj", [fn.v])
            if f is None:
                if dirty:
                    self.run.sink("call " + name, n)
                return me
            if dirty:
                self.run.call(f, args, kwargs, star, me)
            return me
        if isinstance(n.func, ast.Name) and name in PURE and fn.kind == "unk":
            return self.builtin(n, name, args, kwargs, star, dirty)
        if dirty:
            self.run.sink("call " + ast.unparse(n.func)[:60], n)
        return UNK(dirty or fn.taint)

    def functions(self, n, fn, args, kwargs, star, dirty):
        r = None
        if not dirty and not fn.taint and not any(isinstance(f, tuple) and f[2].taint for f in fn.v):
            return UNK()
        # (a method of more than one class: read only when each reads it)
        sunk, raised, results, recursed = [], 0, [], False
        for f in fn.v:
            me = None
            if isinstance(f, tuple):
                how, f, me = f
                if how == "unbound":  # (Base.__init__(self, ...))
                    me = args[0] if args and not f.static else None
                    if me is not None:
                        args = args[1:]
            kept, self.run.sunk = self.run.sunk, []
            self.run.tentative += len(fn.v) > 1
            was, self.run.recursed = self.run.recursed, False
            try:
                r = self.run.call(f, args, kwargs, V("dict", dict(star.v), star.taint, star.open) if star is not None else None, me)
                results.append(r)
            except Raised:
                raised += 1
            self.run.tentative -= len(fn.v) > 1
            got, self.run.sunk = self.run.sunk, kept
            if self.run.recursed and not got and len(fn.v) > 1:
                raised += 1  # (the method being run already: it says nothing of the others)
                recursed = True
            else:
                sunk.append(got)
            self.run.recursed = was
        if raised == len(fn.v) and not recursed:
            raise Raised
        live = [s for s in sunk if s]
        if live and len(live) + raised >= len(fn.v):
            self.run.sunk += live[0]
        out = results[0] if results else UNK()
        for x in results[1:]:
            out = self.join(out, x)
        return out

    def by_name(self, node, fn):
        """a method of an object not known: every class's here that has one of that name"""
        cs = self.prog.by_method.get(node.attr, [])
        if not cs or node.attr in ("get", "pop", "update", "copy", "append", "items", "index", "format", "add", "remove"):
            return fn
        text = ast.unparse(node.value)
        last = text.split(".")[-1]
        want = "Axes" if last in ("ax", "gca()", "over", "axes") or last.startswith("ax") else \
            "Figure" if last in ("fig", "gcf()", "figure", "f") else None
        pick = [c for c in cs if c.name == want] or cs
        return V("funcs", [("bound", Func(c.mod, c.methods[node.attr], c), V("obj", [c])) for c in pick])

    def on_value(self, n, b):
        """methods of dicts, strings and lists known here; None for another call"""
        m = n.func.attr
        if b.kind == "dict":
            args = [self.e(a) for a in n.args if not isinstance(a, ast.Starred)]
            if m in ("get", "pop", "setdefault") and args:
                k = args[0]
                d = args[1] if len(args) > 1 else CONST(None)
                if k.kind == "oneof":
                    return UNK(b.taint or tainted(d) or any(self.hashable(x.v) and x.v in b.v and tainted(b.v[x.v]) for x in k.v))
                if k.kind == "const" and self.hashable(k.v):
                    if k.v in b.v:
                        v = b.v[k.v]
                        if m == "pop" and not self.weak:
                            del b.v[k.v]
                        return v
                    if m == "setdefault":
                        b.v[k.v] = d
                    return UNK(True) if b.taint else d if b.lacks(k.v) else UNK(tainted(d))
                return UNK(tainted(b) or tainted(d))
            if m == "copy":
                return V("dict", dict(b.v), b.taint, b.open)
            if m == "keys":
                return CONST(tuple(b.v))
            if m == "values":
                return V("seq", list(b.v.values()))
            if m == "items":
                return V("seq", [V("seq", [CONST(k), v]) for k, v in b.v.items()], False, b.open)
            if m == "update":
                for a in args:
                    if a.kind == "dict":
                        b.v.update(a.v)
                        b.taint, b.open = b.taint or a.taint, b.open or a.open
                    elif tainted(a):
                        b.taint = True
                for k in n.keywords:
                    v = self.e(k.value)
                    if k.arg:
                        b.v[k.arg] = v
                    elif v.kind == "dict":
                        b.v.update(v.v)
                        b.open = b.open or v.open
                    elif tainted(v):
                        b.taint = True
                return CONST(None)
            return UNK(tainted(b))
        if m in MUTATORS and (b.kind in ("seq", "unk") or b.kind == "const" and isinstance(b.v, (list, set, dict))):
            return self.mutate(n, b, m)
        if b.kind == "const" and not b.taint and not isinstance(b.v, (type(None), bool)):
            args = [self.fix(self.e(a)) for a in n.args if not isinstance(a, ast.Starred)]
            if len(args) == len(n.args) and not n.keywords and all(a.kind == "const" and not a.taint for a in args):
                try:
                    v = getattr(b.v, m)(*[a.v for a in args])
                    if m in ("items", "keys", "values"):
                        v = list(v)
                    return CONST(v) if v is not None or m == "get" else UNK()
                except Exception:
                    return UNK()
            return UNK(any(tainted(a) for a in args) or any(tainted(self.e(k.value)) for k in n.keywords))
        if b.kind == "seq" and m not in ("index", "count"):
            return UNK(tainted(b))
        if b.taint:
            # (a method of the value itself: what it gives is the value's; called for its effect, it is used)
            for a in n.args:
                self.e(a)
            if m.startswith(("set", "add", "remove", "draw", "save", "update", "sharex", "sharey", "_")):
                self.run.sink("method " + m, n)
            return UNK(True)
        return None

    def mutate(self, n, b, m):
        """a list, set or constant dict changed in place: one made here is no longer the display it was"""
        vs = [self.e(a) for a in n.args] + [self.e(k.value) for k in n.keywords]
        got = any(map(tainted, vs))
        name = n.func.value.id if isinstance(n.func.value, ast.Name) else None
        if name in self.env and self.made_here(b) and name not in self.params():
            if m == "append" and not self.weak and len(vs) == 1 and b.kind != "unk":
                self.env[name] = V("seq", (b.v if b.kind == "seq" else [CONST(x) for x in b.v]) + vs)
            else:
                self.env[name] = V("unk", "local", got or tainted(b))
        elif got:
            self.into(n.func.value, b, None, UNK(True), n)
        return UNK(tainted(b))

    def builtin(self, n, name, args, kwargs, star, dirty):
        if name == "dict":
            out, taint, more = {}, False, bool(star and star.open)
            for a in args:
                if a.kind == "dict":
                    out.update(a.v)
                    taint, more = taint or a.taint, more or a.open
                elif a.kind == "const" and isinstance(a.v, dict):
                    out.update({k: CONST(v) for k, v in a.v.items()})
                else:
                    taint = taint or tainted(a)
            out.update(star.v if star else {})
            out.update(kwargs)
            return V("dict", out, taint, more)
        if name == "isinstance" and len(args) == 2 and args[0].kind in ("dict", "seq"):
            # (what holds the value, not the value)
            if args[0].maybe:
                return UNK()
            t = n.args[1]
            names = [t.id] if isinstance(t, ast.Name) else [getattr(x, "id", None) for x in getattr(t, "elts", ())]
            if args[0].kind == "dict":
                return CONST("dict" in names)
            return UNK() if set(names) & {"list", "tuple"} else CONST(False)
        if name in ("getattr", "hasattr") and len(args) >= 2:
            o, k = args[0], args[1]
            if k.kind == "const" and isinstance(k.v, str) and o.kind == "obj":
                fs = [f for f in (self.prog.method(c, k.v) for c in o.v) if f]
                if fs:
                    return CONST(True) if name == "hasattr" else V("funcs", [("bound", f, o) for f in fs])
                if k.v.startswith("set_"):  # (a setter this class doesn't have)
                    return CONST(False) if name == "hasattr" else args[2] if len(args) > 2 else UNK()
            elif k.kind == "const" and isinstance(k.v, str) and name == "getattr" and o.kind == "unk" and not o.taint:
                got = self.by_name(ast.Attribute(n.args[0], k.v, ast.Load()), UNK())
                if got.kind == "funcs":
                    return got
            elif name == "getattr" and k.kind == "unk" and not o.taint:
                # (getattr(ax, "set_%sticks" % a): the methods of that shape)
                shape = n.args[1]
                if isinstance(shape, ast.BinOp) and isinstance(shape.left, ast.Constant) and shape.left.value.count("%s") == 1:
                    a, b = shape.left.value.split("%s")
                    ax = self.prog.mods["matplotlib.pyplot"].defs["Axes"]
                    fs = [Func(ax.mod, f, ax) for m, f in ax.methods.items() if m.startswith(a) and m.endswith(b)
                          and len(m) == len(a) + len(b) + 1]
                    if fs:
                        return V("funcs", [("bound", f, V("obj", [ax])) for f in fs])
            return UNK(tainted(o) or tainted(k))
        fixed = [self.fix(a) for a in args]
        if name in ("list", "tuple", "set", "frozenset", "sorted", "reversed", "iter", "next", "len", "enumerate", "zip", "str",
                    "range", "min", "max") and not kwargs and star is None:
            its = [self.items(a) if name in ("list", "tuple", "sorted", "reversed", "iter") and a.kind in ("dict", "seq") else None
                   for a in args]
            if args and its[0] is not None and len(args) == 1 and not all(v.kind == "const" for v in its[0]):
                return V("seq", list(its[0]))
            if name == "zip" and args:
                each = [self.items(a) for a in args]
                if all(x is not None for x in each):
                    return V("seq", [V("seq", list(t)) for t in zip(*each)])
            if all(a.kind in ("const", "dict") and not a.taint for a in fixed) and args:
                try:
                    r = getattr(builtins, name)(*[list(a.v) if a.kind == "dict" else a.v for a in fixed])
                    return CONST(r if isinstance(r, (int, float, str, frozenset, tuple, list, set)) or name == "next" else list(r))
                except Exception:
                    return UNK()
        return UNK(dirty)


# ---------------------------------------------------------------- what the public functions are, and what they read

def publics(prog, ref):
    """(name, Func, the reference's entry, {} when it has none) of each public function and method"""
    out = []
    for m in prog.mods.values():
        # (a module loaded when it is needed: its classes are what public functions return, its functions no program's)
        if m.name == "_graphics":
            continue
        lazy = m.name.split(".")[-1].startswith("_")
        for name, d in m.defs.items():
            if isinstance(d, Func) and not name.startswith("_") and not lazy:
                key = m.name.split(".")[-1] + "." + name
                out.append((key, d, ref.get(key, {})))
            elif isinstance(d, Cls) and name.lstrip("_") not in DRAWERS:
                cname = name.lstrip("_")
                for meth in d.methods:
                    if meth.startswith("_") and meth != "__init__":
                        continue
                    key = cname if meth == "__init__" else cname + "." + meth
                    out.append((key, Func(m, d.methods[meth], d), ref.get(key, {})))
    return out


def takes(f):
    a = f.node.args
    names = [p.arg for p in a.posonlyargs + a.args + a.kwonlyargs]
    return names[1:] if f.cls is not None and not f.static else names, a.kwarg is not None


def study(prog, f, names):
    """{keyword: read, refused or unread} of a public function"""
    own, _ = takes(f)
    out = {}
    for n in names:
        for others in (False, True):  # (alone; if that doesn't read it, with other keywords, as capsize with yerr)
            run = Run(prog, n in own, n, others)
            try:
                if tainted(run.call(f, [], {n: UNK(True)})):
                    run.sink("returned")
                out[n] = "read" if run.sunk else "unread"
            except Decided:
                out[n] = "read"
            except Raised:
                out[n] = "read" if run.sunk and n in own else "refused"
            if out[n] != "unread":
                break
    return out


BOGUS = "zz_bogus"


def _nth(i, names):
    return study(WORK[0], WORK[1][i], names)


def studies(prog, jobs):
    """study() of each (function, names), on up to four processes"""
    global WORK
    WORK = prog, [f for f, _ in jobs]
    if len(jobs) > 20 and "fork" in multiprocessing.get_all_start_methods():
        with multiprocessing.get_context("fork").Pool(min(4, os.cpu_count() or 1)) as pool:
            return pool.starmap(_nth, [(i, names) for i, (_, names) in enumerate(jobs)], chunksize=1)
    return [study(prog, f, names) for f, names in jobs]


def survey(prog, ref, only=None):
    """({function: its unread keywords}, the problems, how many functions and keywords were tried)"""
    unread, problems, tried = {}, [], [0, 0]
    seen, jobs, places = set(), [], []
    for key, f, entry in publics(prog, ref):
        seen.add(key)
        if only is not None and key not in only:
            continue
        own, star = takes(f)
        at = "%s (lib/%s, line %d)" % (key, f.mod.path, f.node.lineno)
        if star and not entry and key not in NOT_IN_REFERENCE:
            problems.append("%s takes **kw and has no entry in test/mpl-keywords.json: add it to CALLS in "
                            "test/mpl_keywords_gen.py, or to NOT_IN_REFERENCE here with why" % at)
        # (Matplotlib's function taking any name at all: so may this one)
        names = set(own) | (set(entry.get("names", "").split()) | (set() if entry.get("any") else {BOGUS}) if star and entry else set())
        jobs.append((f, sorted(names)))
        places.append((key, at))
        tried[0] += 1
        tried[1] += len(names)
    for (key, at), got in zip(places, studies(prog, jobs)):
        quiet = set(EXEMPT.get(key, "").split())
        for n in sorted(quiet - {k for k, v in got.items() if v == "unread"}):
            problems.append("%s: EXEMPT lists %s, which is read now (or gone): take it out there" % (at, n))
        mine = [k for k, v in got.items() if v == "unread" and k not in NO_PICTURE and k not in quiet]
        if mine:
            unread[key] = sorted(set(mine) | set(unread.get(key, ())))
    for k in sorted((set(EXEMPT) | set(NOT_IN_REFERENCE)) - seen):
        problems.append("EXEMPT or NOT_IN_REFERENCE lists %s, which lib doesn't have" % k)
    return unread, problems, tried


KNOWN = os.path.join(HERE, "mpl-unread-known.json")


def text_of(gaps):
    return "{\n" + ",\n".join("%s: %s" % (json.dumps(k), json.dumps(" ".join(sorted(gaps[k])))) for k in sorted(gaps)) + "\n}\n"


# (each function of this module takes the keywords a to e: which are unread, which refused)
SELF_TEST = '''
NAMES = ("a", "b")
ALIASES = {"b": "a"}

def _paint(ax, o):
    ax.draw_it(o.get("a"))

def _give(x, y=None):
    return y

class Thing:
    def __init__(self, **options):
        self.options = options
    def set_c(self, v):
        self._c = v
    def set_d(self, v):
        self._nobody_reads_this = v
    def width(self):
        return self.options.get("a"), self._c

def dropped(ax, **kw):                     # unread: a b c d e
    ax.draw_it(1)

def direct(ax, **kw):                      # unread: c d e
    ax.draw_it(kw.get("a"), kw["b"])

def helper(ax, **kw):                      # unread: b c d e
    _paint(ax, kw)

def popped_away(ax, **kw):                 # unread: a b c d e
    kw.pop("a", None)
    b = kw.pop("b", None)

def copied(ax, **kw):                      # unread: c d e
    o = {k: v for k, v in kw.items() if k in NAMES}
    ax.draw_it(**o)

def aliased(ax, **kw):                     # unread: c d e
    o = {}
    for k, v in kw.items():
        o[ALIASES.get(k, k)] = v
    ax.draw_it(o.get("a"))

def refusing(ax, **kw):                    # unread:  refused: b c d e
    ax.draw_it(kw.pop("a", 0))
    if kw:
        raise TypeError("unexpected")

def refusing_loop(ax, **kw):               # unread: b  refused: c d e
    for k, v in kw.items():
        if k not in NAMES:
            raise TypeError(k)
    ax.draw_it(kw.get("a"))

def setters(ax, **kw):                     # unread: d  refused: a b e
    t = Thing()
    for k, v in kw.items():
        f = getattr(t, "set_" + k, None)
        if f is None:
            raise AttributeError(k)
        f(v)

# (an option some code of the module looks up counts as read, b too: whose options they are isn't followed)
def options(ax, **kw):                     # unread: c d e
    ax.add(Thing(**kw))

def through(ax, **kw):                     # unread: a c d e
    ax.draw_it(_give(kw.get("a"), kw.get("b")))

def only_tested(ax, **kw):                 # unread: a b c d e
    a = kw.get("a")
    if a is None:
        a = 1

def branch(ax, **kw):                      # unread: b c d e
    if ax.is_log():
        ax.draw_it(kw.get("a"))

def renamed(ax, **kw):                     # unread: c d e
    if "b" in kw:
        kw["a"] = kw.pop("b")
    ax.draw_it(kw.get("a"))

def named(ax, a=1, b=2, c=3, d=4, e=5):    # unread: b d e
    if c is not None:
        raise NotImplementedError("c")
    e = d
    ax.draw_it(a)

def collected(ax, **kw):                   # unread: b c d e
    rows = []
    for i in range(ax.count()):
        rows.append((i, kw.get("a")))
    ax.draw_it(rows)

def maybe_none(ax, **kw):                  # unread: b c d e
    a, p, g = kw.pop("a", None), None, None
    if ax.is_log():
        g = {"x": 1}
    if isinstance(p, dict):
        p = {**p, "w": 2}
    if g is None and p is None:
        ax.draw_it(a)

def only_limits(ax, **kw):                 # unread: a c d e
    if "a" in kw and ax._off_data(kw["a"]):
        ax.no_limits()
    ax.draw_it(kw.get("b"))

def in_closure(ax, **kw):                  # unread: b c d e
    a = kw.get("a")
    ax.on_draw(lambda: ax.draw_it(a))
'''


def self_test():
    prog = Program([("matplotlib/pyplot.py", SELF_TEST)])
    bad = n = 0
    for line in SELF_TEST.splitlines():
        if not line.startswith("def ") or "# unread:" not in line:
            continue
        name = line[4:line.index("(")]
        told, _, refused = line.split("# unread:")[1].partition("refused:")
        got = study(prog, prog.mods["matplotlib.pyplot"].defs[name], "abcde")
        # (a named parameter whose every path raises is a value refused: read)
        have = ([k for k in "abcde" if got[k] == "unread"], [k for k in "abcde" if got[k] == "refused"])
        want = (told.split(), refused.split() if name != "named" else ["c"])
        n += 1
        if have != want:
            bad += 1
            print("%s: unread, refused %r, want %r" % (name, have, want))
    for text, want in (('"_" + a + "subs"', ["_xsubs", "_ysubs"]), ('a + "scale"', ["xscale", "yscale"]),
                       ('"x" + "y"', []), ('a + b', []), ('"_" + f(a)', []), ('"_" + str(1)', []), ('a * 2', [])):
        n += 1
        have = Program.axis_keys(ast.parse(text, mode="eval").body)
        if have != want:
            bad += 1
            print("the keys of %s: %r, want %r" % (text, have, want))
    print("%d of %d right" % (n - bad, n))
    return 1 if bad else 0


def main(argv):
    if "--self-test" in argv:
        return self_test()
    with open(os.path.join(HERE, "mpl-keywords.json")) as f:
        ref = json.load(f)["functions"]
    only = set(argv[argv.index("--only") + 1].split(",")) if "--only" in argv else None
    unread, problems, tried = survey(Program(), ref, only)
    total = sum(map(len, unread.values()))
    if "--list" in argv:
        for k in sorted(unread):
            print("%s: %s" % (k, " ".join(unread[k])))
        print("%d keywords of %d functions" % (total, len(unread)))
        return 0
    with open(KNOWN) as f:
        text = f.read()
    known = {k: set(v.split()) for k, v in json.loads(text).items()}
    left = {k: v for k, v in known.items() if only is not None and k not in only}  # (not looked at)
    known = {k: v for k, v in known.items() if k not in left}
    new = ["%s: %s=" % (k, n) for k in sorted(unread) for n in unread[k] if n not in known.get(k, ())]
    gone = ["%s: %s=" % (k, n) for k in sorted(known) for n in sorted(known[k]) if n not in unread.get(k, ())]
    if "--write" in argv:
        with open(KNOWN, "w") as f:
            f.write(text_of({**left, **{k: v & set(unread.get(k, ())) for k, v in known.items() if v & set(unread.get(k, ()))}}))
        print("test/mpl-unread-known.json: %d closed gaps taken out" % len(gone))
        gone = []
    problems += ["%s is taken and never read: read it, or refuse it by name (NotImplementedError)" % n for n in new]
    problems += ["%s is read or refused now: take it out of test/mpl-unread-known.json (test/mpl_unread_keywords.py --write)"
                 % n for n in gone]
    if not problems and "--write" not in argv and text != text_of({**left, **known}):
        problems.append("test/mpl-unread-known.json isn't sorted, one function a line: test/mpl_unread_keywords.py --write")
    print("\n".join(problems) if problems else "%d public functions, %d keywords tried: %d of %d functions unread, all known"
          % (tried[0], tried[1], total, len(unread)))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
