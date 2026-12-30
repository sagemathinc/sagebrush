"""Sage's module paths for code written for Sage: `from sage.modular.dims
import dimension_cusp_forms`, `import sage.all`, `from sage.rings.integer
import Integer` ...  The Sage 10.10 module paths are views of Sagebrush's
public names (sage_all, then the Sage-layer modules). A name Sagebrush lacks
is an ImportError on import, as for a missing name in Sage.

A name is looked up in the name index (_sage_names): only the module that
supplies it is imported, not every Sage-layer module.  `from sage.x import *`
still gives every public name of the Sage layer, so it imports them all (and
only then: a module's __all__ is computed when it is first asked for).

Installed in pyjs (sage_all installs it there).  Never under CPython by
default, where a real Sage may be installed: install() is explicit.
"""

import sys
import types

_SOURCES = ["sage_all", "_sage_modular", "_sage_dirichlet", "_sage_ff", "_sage_ffmat", "_sage_qqbar", "_sage_mpoly", "_sage_frac", "_sage_real", "_sage_rdf", "_sage_series", "_sage_graph", "_sage_graph_generators", "_sage_graph_plot", "_sage_sandpile", "_sage_lie", "_sage_crystals", "_sage_polyhedra", "_sage_coding", "_sage_manifolds", "_sage_milp", "_sage_exact_cover", "_sage_sdp", "_sage_poly", "_sage_nf",
            "_sage_nf_ideal", "_sage_nf_classgroup",
            "_sage_matrix", "_sage_free_module", "_sage_expr", "_sage_lang", "sage_plot", "sage_plot3d", "sage_permgroup",
            "_sage_families"]


# In these packages prefer the submodule over a same-named Sage-layer
# export (sage.rings.ideal, for example).
_PREFER_SUBMODULE = {"sage"} | {"sage." + p for p in (
    "rings", "rings.polynomial", "rings.finite_rings", "rings.number_field", "rings.padics",
    "modular", "matrix", "combinat", "groups", "schemes", "misc", "graphs", "geometry",
    "calculus", "symbolic", "functions", "plot", "structure", "categories", "arith", "libs",
    "interfaces", "manifolds", "numerical", "coding", "crypto", "sandpiles", "algebras",
    "quadratic_forms", "sets", "homology", "topology", "modules", "databases", "lfunctions",
    "dynamics", "probability", "stats", "tensor", "typeset", "repl", "parallel")}

# modules whose `import *` gives only these names (as in Sage)
_EXPLICIT = {"sage.manifolds.operators": ["grad", "div", "curl", "laplacian"]}


# Modules whose names are those of one of ours, all of them public there and few in a session (sage.symbolic.units.convert)
_IS = {"sage.symbolic.units": "_sage_units"}


# Names of an interactive session that few modules have, as in Sage: any other
# `from sage.x import *` leaves the user's own i, reset and restore alone.
_SESSION_HOMES = ("sage.all", "sage.all_cmdline", "sage.misc.benchmark", "sage.repl.ipython_kernel.all_jupyter")
_HOMES = {
    "i": _SESSION_HOMES,
    "reset": _SESSION_HOMES + ("sage.misc.all", "sage.misc.reset"),
    "restore": _SESSION_HOMES + ("sage.misc.all", "sage.misc.reset"),
}

# Modules of Sage that have an i of their own, an int.
_OWN = {"sage.structure.factory": {"i": 1}, "sage.rings.number_field.totallyreal_data": {"i": 46}}


def _gives(module, name):
    """Whether a sage.* module has this public name of the Sage layer, or a
    submodule or a value of its own in its place (_HOMES, _OWN)."""
    return (name not in _HOMES or module in _HOMES[name] or name in _OWN.get(module, ())
            or (module in _PREFER_SUBMODULE and _child_exists(module, name)))


def _source_of(name):
    """The Sage-layer module whose attribute `name` a sage.* module gives, as
    the name index records it (the session's names, then the names only Sage's
    module paths reach), or None.  The same module as the first of _SOURCES
    that has the name (engine/py/test_sage_names.py checks that)."""
    import _sage_names as N
    m = N.NAMES.get(name)
    if m is not None:
        return m
    m = N.SHIM_NAMES.get(name)
    if m is not None:
        return m
    if name in N.ALIASES or name in _all_names():
        return "sage_all"
    return None


_ALL = []


def _all_names():
    if not _ALL:
        import _sage_names as N
        _ALL.append(frozenset(N.ALL))
    return _ALL[0]


def _star_names():
    """Every public name of the Sage layer, the first module of _SOURCES that
    has a name first: what `from sage.x import *` binds."""
    names = []
    seen = set()
    for src in _SOURCES:
        try:
            m = sys.modules.get(src) or __import__(src)
        except ImportError:
            continue
        for n in getattr(m, "__all__", None) or [n for n in dir(m) if not n.startswith("_")]:
            # A source's incidental globals are not Sage-layer exports.
            if n not in seen and not n.startswith("_") and (n == "sage" or _source_of(n) is not None):
                seen.add(n)
                names.append(n)
    return names


def _child_exists(parent, name):
    from _sage_module_paths import CHILDREN
    return name in CHILDREN.get(parent, ())


# rewritten from public sources: Sage's reference manual, Sat (SAT Functions
# for Boolean Polynomials) and Propositional Calculus; the names Sage prints.
# Modules below sage.sat, sage.logic and propcalc: what `import *` takes of
# the names Sagebrush has. The session's solve, for equations, is not theirs.
_ONLY = {"sage.sat": ("all",),
         "sage.sat.boolean_polynomials": ("solve", "learn", "PolynomialSequence"),
         "sage.sat.solvers": ("satsolver", "dimacs", "cryptominisat"),
         "sage.sat.solvers.dimacs": ("Path", "sleep", "sys", "tmp_filename"),
         "sage.sat.solvers.picosat": ("solve",),
         "sage.sat.solvers.sat_lp": ("MixedIntegerLinearProgram", "MIPSolverException"),
         "sage.sat.converters": ("anf2cnf",),
         "sage.sat.converters.polybori": ("ZZ", "Permutations", "Random", "ceil", "cached_function", "cached_method"),
         "sage.logic": ("all", "booleval", "boolformula", "logic", "logicparser", "logictable", "propcalc"),
         "sage.logic.propcalc": ("boolformula", "logicparser")}
_PYTHON = {"Path": "pathlib", "sleep": "time", "sys": "sys", "Random": "random"}


def _only(module):
    """The names of a module that has few, None for any other module."""
    return _ONLY.get(module, () if module.startswith("sage.sat.") else None)


def _no_sat(name):
    def refuse(*args, **kwds):
        raise NotImplementedError("sagebrush has no SAT solver, so sage.sat's %s is not available" % name)
    refuse.__name__ = name
    return refuse


class _SageModule(types.ModuleType):
    """A sage.* module: attribute lookup in Sagebrush's Sage layer."""

    def __getattr__(self, name):
        only = _only(self.__name__)
        if name == "__all__":
            # asked for by `from sage.x import *` only: every public name of
            # the Sage layer, so the whole layer is imported then, not before
            # (the root package has no name sage, as Sage's: its star import
            # leaves it out)
            if self.__name__ in _IS:
                self.__all__ = list(__import__(_IS[self.__name__]).__all__)
                return self.__all__
            if only is not None:
                self.__all__ = list(only)
                return self.__all__
            left_out = "sage" if self.__name__ == "sage" else None
            self.__all__ = [n for n in _star_names() if n != left_out and _gives(self.__name__, n)]
            return self.__all__
        if name.startswith("__"):
            raise AttributeError(name)
        if self.__name__ in _IS:
            m = __import__(_IS[self.__name__])
            if name in m.__all__:
                return getattr(m, name)
        if name == "sage" and self.__name__ != "sage" and only is None:
            # sage_all adds this to __all__ when it starts with the shim installed;
            # every module but the root has it (from sage import sage is an
            # ImportError, as Sage's; star imports of the others take it), except
            # those of _only and one with a submodule of that name (sage.ext_data.magma.sage)
            if _child_exists(self.__name__, name):
                return self._submodule(name)
            return __import__("sage")
        if (name.islower() and name != "all" and self.__name__ in _PREFER_SUBMODULE
                and _child_exists(self.__name__, name)):
            return self._submodule(name)
        if name in _OWN.get(self.__name__, ()):
            return _OWN[self.__name__][name]
        if only is not None:
            if name in ("solve", "learn") and name in only:
                setattr(self, name, _no_sat(name))
                return self.__dict__[name]
            if _child_exists(self.__name__, name):
                return self._submodule(name)
            if name not in only:
                raise AttributeError("module %r has no attribute %r" % (self.__name__, name))
            if name in _PYTHON:
                m = __import__(_PYTHON[name])
                return getattr(m, name, m)
            home = self.__name__.rpartition(".")[0]
            if _child_exists(home, name):  # (propcalc's logicparser)
                return sys.modules[home]._submodule(name)
        if not name.startswith("_") and _gives(self.__name__, name):
            src = _source_of(name)
            if src is not None:
                value = getattr(sys.modules.get(src) or __import__(src), name)
                own = sys.modules.get("_sage_integers")
                # (a Python program's function: the one that gives Sage's Integers, where it was made from this one)
                user = None if own is None else own._USER.get(name)
                return value if user is None or user.__wrapped__ is not value else user
            # a submodule by attribute (sage.rings.ideal.Katsura without an
            # import, as in a Sage session)
            if name.islower() and _child_exists(self.__name__, name):
                return self._submodule(name)
        raise AttributeError("module %r has no attribute %r" % (self.__name__, name))

    def _submodule(self, name):
        full = self.__name__ + "." + name
        if full not in sys.modules:
            __import__(full)
        return sys.modules[full]


class _Finder:
    """A meta-path finder and loader for sage and sage.*."""

    def find_spec(self, name, path=None, target=None):
        is_package = True
        if name != "sage":
            if not name.startswith("sage."):
                return None
            parent, _, child = name.rpartition(".")
            # A from-import also asks the finder for a submodule when an
            # attribute is missing. Only real module paths can satisfy it.
            if not _child_exists(parent, child):
                return None
            from _sage_module_paths import CHILDREN
            is_package = name in CHILDREN
        try:
            import importlib.machinery
            return importlib.machinery.ModuleSpec(name, self, is_package=is_package)
        except ImportError:
            # pyjs has no importlib.machinery.
            return types.SimpleNamespace(name=name, loader=self,
                                         submodule_search_locations=[] if is_package else None)

    def create_module(self, spec):
        m = _SageModule(spec.name)
        if spec.submodule_search_locations is not None:
            m.__path__ = spec.submodule_search_locations
        return m

    def exec_module(self, module):
        # `from sage.x import *` gives every public name of the Sage layer
        # (__getattr__ computes __all__ when it is asked for)
        if module.__name__ in _EXPLICIT:
            module.__all__ = [n for n in _EXPLICIT[module.__name__] if hasattr(module, n)]
        parent, _, child = module.__name__.rpartition(".")
        if parent and parent in sys.modules:
            setattr(sys.modules[parent], child, module)


_INSTALLED = []


def install():
    """Make `import sage...` resolve to Sagebrush's names.

    EXAMPLES::

        sage: import _sage_shim; _sage_shim.install()  # sagebrush only
        sage: from sage.rings.finite_rings.finite_field_constructor import GF  # sagebrush only
        sage: GF(7)  # sagebrush only
        Finite Field of size 7
        sage: from sage.logic.propcalc import *; logicparser.__name__  # sagebrush only
        'sage.logic.logicparser'
        sage: from sage.sat.solvers.dimacs import sage  # sagebrush only
        Traceback (most recent call last):
        ...
        ImportError: cannot import name 'sage' from 'sage.sat.solvers.dimacs'
    """
    if not _INSTALLED:
        f = _Finder()
        sys.meta_path.insert(0, f)
        _INSTALLED.append(f)
