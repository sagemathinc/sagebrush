"""A small, pure-Python taste of Sage, imported into Sage mode.

Sage mode (``sagebrush --sage``, ``.sage`` files, the Sage toggle on
sagebrush.space) changes the syntax: ``^`` is exponentiation, ``^^`` is
xor and ``/`` on two integers gives an exact :class:`Rational`.  This
module supplies Rational and a handful of Sage's number theory functions.
"""

import math as _math
import operator as _operator
import _parents
from _parents import _is_expression
import sys as _sys_limit

# (as Sage: not CPython's 4300-digit limit on an int's decimal conversions;
# Magma mode, through this module, the same.  The only other bound is the
# session's memory, admitted before any copy: src/runtime/format.ts)
_sys_limit.set_int_max_str_digits(0)
from fractions import Fraction as _Fraction
from copy import copy, deepcopy  # (globals in Sage)

# (Python's pow, for this module: the name pow is the session's, below)
_pow = pow

__all__ = [
    "AbelianGroup", "AdditiveAbelianGroup", "GL", "MatrixGroup", "SL", "Sp",
    "flatten", "Sequence", "add", "mul", "reduce", "compose", "exists", "basis", "charpoly",
    "gen", "objgen", "is_odd", "odd_part", "prime_to_m_part", "log2",
    # permutation groups (Sagebrush's engine)
    "GroupAlgebra",
    "PermutationGroup",
    "PermutationGroupElement",
    "SymmetricGroup",
    "AlternatingGroup",
    "CyclicPermutationGroup",
    "DihedralGroup",
    "MathieuGroup",
    "PSL",
    "PGL",
    "ClassFunction",
    "QuaternionGroup",
    "DiCyclicGroup",
    "KleinFourGroup",
    "TransitiveGroup",
    "TransitiveGroups",
    "AffineSpace",
    "Curve",
    "ModularSymbols",
    "ModularForms",
    "CuspForms",
    "Gamma0",
    "Gamma1",
    "Cusp",
    "Cusps",
    "DirichletGroup",
    "EllipticCurve",
    "EllipticCurve_from_j",
    "Newforms",
    "newform_orbits",
    "EtaGroup",
    "EtaProduct",
    "EisensteinForms",
    "delta_qexp",
    "eisenstein_series_qexp",
    "victor_miller_basis",
    "HilbertModularForms",
    "NumberField",
    "QuadraticField",
    "CyclotomicField",
    "QQbar",
    "AA",
    "RealField",
    "Reals",
    "ComplexField",
    "RealIntervalField",
    "RIF",
    "RDF",
    "CDF",
    "ComplexDoubleElement",
    "PowerSeriesRing",
    "LaurentSeriesRing",
    "O",
    "Zp",
    "Qp",
    "ZpCR",
    "QpCR",
    "Qq",
    "Zq",
    "Graph",
    "DiGraph",
    "graphs",
    "digraphs",
    "true",
    "false",
    "Sandpile",
    "SandpileConfig",
    "SandpileDivisor",
    "sandpiles",
    "firing_graph",
    "parallel_firing_graph",
    "numerical_approx",
    "CartanType",
    "RootSystem",
    "DynkinDiagram",
    "WeylGroup",
    "WeylCharacterRing",
    "WeightRing",
    "branching_rule",
    "branching_rule_from_plethysm",
    "BranchingRule",
    "crystals",
    "Tableau",
    "Word",
    "CartanMatrix",
    "Polyhedron",
    "polytopes",
    "EuclideanSpace",
    "FiniteRankFreeModule",
    "rank",
    "dim",
    "MixedIntegerLinearProgram",
    "codes",
    "channels",
    "LinearCode",
    "lfsr_sequence",
    "lfsr_autocorrelation",
    "lfsr_connection_polynomial",
    "IndexedSequence",
    "AlphabeticStrings",
    "SubstitutionCryptosystem",
    "TranspositionCryptosystem",
    "random_vector",
    "ideal",
    "Ideal",
    "TermOrder",
    "InfinitePolynomialRing",
    "GF",
    "FiniteField",
    "IntegerModRing",
    "Integers",
    "Zmod",
    "Mod",
    "mod",
    "primitive_root",
    "conway_polynomial",
    "Hom",
    "VectorSpace",
    "FreeModule",
    "CombinatorialFreeModule",
    "random_matrix",
    "jacobian",
    "RationalField",
    "IntegerRing",
    "randint",
    "random",
    "bernoulli",
    "zeta",
    "symbolic_sum",
    "sum",
    "assume",
    "forget",
    "assumptions",
    "assuming",
    "hue",
    "norm",
    "timeit",
    "set_random_seed",
    "initial_seed",
    "matrix",
    "Matrix",
    "MatrixSpace",
    "identity_matrix",
    "zero_matrix",
    "diagonal_matrix",
    "CC",
    "ComplexNumber",
    "vector",
    "block_matrix",
    "block_diagonal_matrix",
    "column_matrix",
    "kernel",
    "transpose",
    "Rational",
    "Integer",
    "ZZ",
    "QQ",
    "RR",
    "factor",
    "Factorization",
    "PolynomialRing",
    "Frac",
    "FractionField",
    "polygen",
    "parent",
    "copy",
    "deepcopy",
    "is_pseudoprime",
    "next_probable_prime",
    "trial_division",
    "carmichael_lambda",
    "squarefree_part",
    "fundamental_discriminant",
    "radical",
    "CRT",
    "CRT_list",
    "cyclotomic_polynomial",
    "quadratic_residues",
    "solve_mod",
    "rational_reconstruction",
    "hilbert_symbol",
    "two_squares",
    "three_squares",
    "four_squares",
    "sum_of_k_squares",
    "lucas_number1",
    "lucas_number2",
    "falling_factorial",
    "rising_factorial",
    "multinomial",
    "QuadraticForm",
    "is_prime",
    "is_prime_power",
    "is_square",
    "is_squarefree",
    "next_prime",
    "previous_prime",
    "nth_prime",
    "prime_range",
    "prime_powers",
    "primes",
    "primes_first_n",
    "prime_pi",
    "divisors",
    "number_of_divisors",
    "sigma",
    "euler_phi",
    "moebius",
    "gcd",
    "lcm",
    "xgcd",
    "inverse_mod",
    "power_mod",
    "pow",
    "crt",
    "prime_divisors",
    "prime_factors",
    "random_prime",
    "Primes",
    "randrange",
    "choice",
    "sample",
    "kronecker_character",
    "kronecker_character_upside_down",
    "kronecker_symbol",
    "kronecker",
    "legendre_symbol",
    "jacobi_symbol",
    "binomial",
    "factorial",
    "fibonacci",
    "catalan_number",
    "BinaryTree",
    "BinaryTrees",
    "SetPartitions",
    "OrderedSetPartitions",
    "IntegerListsLex",
    "IntegerVectors",
    "WeightedIntegerVectors",
    "StandardTableaux",
    "SymmetricFunctions",
    "AlternatingSignMatrices",
    "oeis",
    "view",
    "attrcall",
    "Arrangements",
    "cartesian_product",
    "FiniteEnumeratedSet",
    "Family",
    "IntegerRange",
    "NonNegativeIntegers",
    "Partition",
    "Partitions",
    "Composition",
    "Compositions",
    "DisjointUnionEnumeratedSets",
    "Set",
    "Subsets",
    "Combinations",
    "Permutation",
    "Permutations",
    "Poset",
    "Posets",
    "number_of_partitions",
    "stirling_number1",
    "stirling_number2",
    "bell_number",
    "tmp_filename",
    "tmp_dir",
    "isqrt",
    "sqrt",
    "srange",
    "sxrange",
    "xsrange",
    "prod", "product", "det",
    "continued_fraction",
    "numerator",
    "denominator",
    "valuation",
    "digits",
    "n",
    "N",
    "pi",
    "e",
    # the language: [a..b], 1.5, f(x) = ...
    "ellipsis_range",
    "ellipsis_iter",
    "RealNumber",
    "symbolic_expression",
    # units of measurement (lib/_sage_units.py)
    "units",
    # symbolic expressions (the Rust engine, engine/sym)
    "var",
    "x",
    "SR",
    "I",
    "i",
    "oo",
    "infinity",
    "Infinity",
    "euler_gamma",
    "function",
    "sin",
    "cos",
    "tan",
    "cot",
    "sec",
    "csc",
    "asin",
    "acos",
    "atan",
    "arcsin",
    "arccos",
    "arctan",
    "arccot",
    "arcsec",
    "arccsc",
    "atan2",
    "arctan2",
    "sinh",
    "cosh",
    "tanh",
    "coth",
    "sech",
    "csch",
    "arcsinh",
    "arccosh",
    "arctanh",
    "asinh",
    "acosh",
    "atanh",
    "exp",
    "log",
    "ln",
    "floor",
    "ceil",
    "ceiling",
    "gamma",
    "erf",
    "sgn",
    "sign",
    "heaviside",
    "dirac_delta",
    "laplace",
    "inverse_laplace",
    "real",
    "imag",
    "real_part",
    "imag_part",
    "conjugate",
    "arg",
    "psi",
    "log_gamma",
    "zetaderiv",
    "hurwitz_zeta",
    "beta",
    "erfc",
    "erfi",
    "erfinv",
    "exp_integral_e1",
    "Ei",
    "exp_integral_ei",
    "dilog",
    "polylog",
    "lambert_w",
    "elliptic_kc",
    "elliptic_ec",
    "legendre_P",
    "gen_legendre_P",
    "bessel_I",
    "chebyshev_T",
    "chebyshev_U",
    "diff",
    "derivative",
    "integrate",
    "integral",
    "integrate_steps",
    "numerical_integral",
    "integral_numerical",
    "max_symbolic",
    "desolve",
    "desolve_rk4",
    "piecewise",
    "taylor",
    "limit",
    "lim",
    "solve",
    "expand",
    "simplify",
    "fast_callable",
    "find_root",
    "find_local_minimum",
    "find_local_maximum",
    "latex",
    # tables (sage.misc.table)
    "table",
    "cached_function",
    "cached_method",
    # graphics
    "Graphics",
    "plot",
    "parametric_plot",
    "polar_plot",
    "list_plot",
    "line",
    "line2d",
    "point",
    "points",
    "point2d",
    "text",
    "polygon",
    "polygon2d",
    "circle",
    "disk",
    "arrow",
    "arrow2d",
    "ellipse",
    "arc",
    "histogram",
    "scatter_plot",
    "plot_step_function",
    "list_plot_loglog",
    "list_plot_semilogx",
    "list_plot_semilogy",
    "plot_loglog",
    "plot_semilogx",
    "plot_semilogy",
    "bar_chart",
    "show",
    "graphics_array",
    "multi_graphics",
    "animate",
    "Animation",
    "Graphics3d",
    "plot3d",
    "parametric_plot3d",
    "implicit_plot3d",
    "spherical_plot3d",
    "cylindrical_plot3d",
    "revolution_plot3d",
    "sphere",
    "point3d",
    "line3d",
    "text3d",
    "arrow3d",
    "polygon3d",
    "plot_vector_field3d",
    "tetrahedron",
    "cube",
    "octahedron",
    "dodecahedron",
    "icosahedron",
    "complex_plot",
    "contour_plot",
    "density_plot",
    "implicit_plot",
    "region_plot",
    "plot_vector_field",
    "plot_slope_field",
    "colormaps",
    "matrix_plot",
    # interact
    "search_doc",
    "interact",
    "slider",
    "range_slider",
    "selector",
    "checkbox",
    "input_box",
    "color_selector",
    "text_control",
]

# (an attribute loaded on first use: prime_pi.plot, moebius.range; a module-level name is the index's, __getattr__)
from _sage_lazy import lazy_import as _lazy_import, LazyImport as _LazyImport
# (Sage's table(), cached_function and cached_method: stubs, as the Core API records them, each its module loaded at
# its first call; a session binds the stub and is rebound to what it resolves to then, _sage_lazy.bind)
_lazy_import("_sage_table", "table", globals())
_lazy_import("_sage_cached", ["cached_function", "cached_method"], globals())


# The symbolic ring's names (var, SR, sin, I, oo, ...) are the index's, __getattr__ below: a Sage session's start loads
# them (_load_symbolic), and Magma mode's and Python's `import sage_all` leaves _sage_expr, some MB of heap, to their
# first use.  Whether a value is symbolic is asked with _is_expression, which doesn't load it.
def _ex():
    import _sage_expr
    return _sage_expr


def _load_symbolic():
    """Binds every name of _sage_expr that this module has: a Sage session's start (_sage_lazy.session)."""
    import _sage_names as _N
    g, E = globals(), _ex()
    for name, module in _N.NAMES.items():
        if module == "_sage_expr" and name not in g:
            g[name] = getattr(E, name)
    for name, target in _N.ALIASES.items():
        if name not in g and target in g:
            g[name] = g[target]


_PRIVATE_SYMBOLIC = {"_Expr": "Expression", "_expr": "_expr", "_any_number": "_any_number", "_py_number": "_py_number"}



def show(obj, *more, **options):
    """Show a picture (2D or 3D), or typeset anything else with LaTeX (in
    the notebook and Jupyter; its text form elsewhere): one display, of
    every argument (separated by spaces, as Sage's show(a, b) prints them).

    EXAMPLES::

        sage: show(x^2 + 1)  # random
        sage: show(EllipticCurve([1, -1, 0, -79, 289]))
        Elliptic Curve defined by y^2 + x*y = x^3 - x^2 - 79*x + 289 over Rational Field
        sage: show(1, 2/3)
        1 2/3
    """
    if not more:
        # (a picture is an instance of a plot module's class only once that
        # module is loaded: show(1) doesn't load them)
        p3, p2 = _sys0.modules.get("sage_plot3d"), _sys0.modules.get("sage_plot")
        graphs_module = _sys0.modules.get("_sage_graph")
        if graphs_module is not None and isinstance(obj, graphs_module.GenericGraph):
            return obj.show(**options)
        if p3 is not None and isinstance(obj, p3.Graphics3d):
            return obj.show(**options)
        if p2 is not None and isinstance(obj, (p2.Graphics, p2.MultiGraphics, p2.Animation)):
            return p2.show(obj, **options)
        # (a picture-like object without a LaTeX form, a graph or a
        # polyhedron: its own rich display)
        if not hasattr(obj, "_latex_") and any(hasattr(obj, m) for m in _RICH_DISPLAY):
            from sage_plot import show as _show2d
            return _show2d(obj, **options)
    from _sage_expr import show_typeset
    return show_typeset(obj, *more)


_RICH_DISPLAY = ("_repr_svg_", "_repr_png_", "_repr_html_", "_repr_mimebundle_", "_ipython_display_")
from _sage_poly import ZZ, QQ, PolynomialRing, Frac, polygen, Polynomial as _Polynomial
from _parents import FactorizationOrder as _FactorizationOrder
from _sage_real import RealField, ComplexField, ComplexNumber, RealIntervalField, RIF
Reals = RealField
FractionField = Frac
true, false = True, False


def RationalField():
    """The field of rationals, QQ.

    EXAMPLES::

        sage: RationalField(), RationalField() is QQ
        (Rational Field, True)
    """
    return QQ


def IntegerRing():
    """The ring of integers, ZZ.

    EXAMPLES::

        sage: IntegerRing()
        Integer Ring
    """
    return ZZ


_SEED = [None]


def set_random_seed(seed=None):
    """Seed the random number generators (Python's random); None: from the
    system.  The streams differ from Sage's.

    EXAMPLES::

        sage: set_random_seed(5); a = randint(1, 10**9); set_random_seed(5); a == randint(1, 10**9)
        True
    """
    import random as _r
    if seed is None:
        import os as _os
        seed = int.from_bytes(_os.urandom(8), "little")
    _SEED[0] = int(seed)
    _r.seed(int(seed))


def random():
    """A random float in [0, 1) (Python's random.random, seeded by
    set_random_seed).

    EXAMPLES::

        sage: 0 <= random() < 1
        True
    """
    import random as _r
    return _r.random()


def initial_seed():
    """The last seed given to set_random_seed.

    EXAMPLES::

        sage: set_random_seed(17); initial_seed()
        17
    """
    return _SEED[0]


def randint(a, b):
    """A random integer in [a, b] (Python's random.randint, as in Sage).

    EXAMPLES::

        sage: 1 <= randint(1, 10) <= 10
        True
    """
    import random as _r
    return _r.randint(int(a), int(b))


def randrange(*args, **kwds):
    """A random integer from range(*args) (Python's random.randrange, as in Sage).

    EXAMPLES::

        sage: all(2 <= randrange(2, 20) < 20 for _ in range(50))
        True
    """
    import random as _r
    return _r.randrange(*[int(a) for a in args], **kwds)


def choice(seq):
    """A random element of seq (Python's random.choice, as in Sage).

    EXAMPLES::

        sage: choice([1, 10, 11]) in [1, 10, 11]
        True
    """
    import random as _r
    return _r.choice(seq)


def sample(population, k=None, **kwds):
    """k distinct random elements of population (Python's random.sample, as in Sage).

    EXAMPLES::

        sage: v = sample(list(range(20)), k=3); len(v), len(set(v)), all(0 <= a < 20 for a in v)
        (3, 3, True)
    """
    import random as _r
    return _r.sample(population, int(k), **kwds)


def random_prime(n, proof=None, lbound=2):
    """A random prime p with lbound <= p <= n, as Sage's.

    EXAMPLES::

        sage: p = random_prime(100, lbound=50); is_prime(p) and 50 <= p <= 100
        True
        sage: random_prime(2)
        2
        sage: random_prime(1)
        Traceback (most recent call last):
        ...
        ValueError: n must be greater than or equal to 2
    """
    import random as _r
    n, lbound = int(n), max(int(lbound), 2)
    if n < 2:
        raise ValueError("n must be greater than or equal to 2")
    if n < lbound:
        raise ValueError("n must be at least lbound: %s" % lbound)
    if next_prime(lbound - 1) > n:
        raise ValueError("there are no primes between %s and %s (inclusive)" % (lbound, n))
    while True:
        # a random point, then the next prime at or above it (wrapping to lbound)
        p = next_prime(_r.randint(lbound, n) - 1)
        if p <= n:
            return Integer(p)


def hue(h, s=1, v=1):
    """The RGB color (floats in [0, 1]) of hue h (taken modulo 1),
    saturation s and value v.

    EXAMPLES::

        sage: hue(0.3), hue(0), hue(0.5, 0.5, 0.8)
        ((0.20000000000000018, 1.0, 0.0), (1.0, 0.0, 0.0), (0.4, 0.8, 0.8))
    """
    import colorsys
    h = float(h)
    h -= _math.floor(h)
    return tuple(float(c) for c in colorsys.hsv_to_rgb(h, float(s), float(v)))


def norm(x):
    """x.norm(): the Euclidean norm of a vector, the 2-norm of a matrix, the
    algebraic norm of a number (|z|^2 for a complex number); an error for
    anything that has none, such as an integer or a polynomial.

    EXAMPLES::

        sage: norm(vector([3, 4])), norm(3 + 4*I), norm(matrix([[3, 4]])), norm(-3/4)
        (5, 25, 5.0, -3/4)
        sage: norm(5)
        Traceback (most recent call last):
        ...
        AttributeError: 'Integer' object has no attribute 'norm'
    """
    if hasattr(x, "norm"):
        return x.norm()
    try:
        if _is_expression(x):
            if x.is_constant() and x.is_real():
                return (x * x).expand()
            return (x * x.conjugate()).expand().simplify()
    except ImportError:
        pass
    if type(x) is Rational:
        return x
    kind = type(x).__name__
    if type(x).__module__.startswith("_sage_") and kind in ("Polynomial", "PolynomialInexact", "Polynomial_ff", "Polynomial_nf",
                                                            "Polynomial_padic", "_TowerPolynomial"):
        raise TypeError("a polynomial has no norm of its own: p.norm(k) is not available in sagebrush yet")
    raise AttributeError("'%s' object has no attribute 'norm'" % ("Integer" if kind == "int" else kind))


def timeit(stmt, number=0, repeat=3, globals=None, **kwds):
    """Time a statement and print Sage's summary line (the timings vary).

    EXAMPLES::

        sage: timeit("2 + 2")  # random
        625 loops, best of 3: 41.3 ns per loop

    The statement is Sage code, as in Sage::

        sage: L = []
        sage: timeit("L.append(2^3); L.append(1/2)", number=1, repeat=1, globals=globals())  # random
        1 loop, best of 1: 26.9 μs per loop
        sage: L
        [8, 1/2]
    """
    import time as _t
    import sys as _s
    g = globals if globals is not None else _s.modules["__main__"].__dict__
    stmt = str(stmt)
    import builtins as _b
    if not kwds.get("preparse", True):
        code = compile(stmt, "<timeit>", "exec")
    elif hasattr(_b, "__pyjs_compile_sage__"):
        # as Sage: the statement is Sage code, so 2^3 is 8 and 1/2 exact
        code = _b.__pyjs_compile_sage__(stmt, "<timeit>", "exec")
    else:
        from _sagebrush_lib.preparse import preparse as _preparse
        code = compile(_preparse(stmt), "<timeit>", "exec")
    n = int(number) or 1
    if not number:
        while True:
            t0 = _t.perf_counter()
            for _ in range(n):
                exec(code, g)
            if _t.perf_counter() - t0 > 0.2 or n >= 10 ** 6:
                break
            n *= 5
    best = None
    for _ in range(int(repeat)):
        t0 = _t.perf_counter()
        for _ in range(n):
            exec(code, g)
        d = (_t.perf_counter() - t0) / n
        best = d if best is None or d < best else best
    for unit, scale in (("s", 1), ("ms", 1e-3), ("\u03bcs", 1e-6), ("ns", 1e-9)):
        if best >= scale or unit == "ns":
            print("%d loop%s, best of %d: %.3g %s per loop"
                  % (n, "" if n == 1 else "s", int(repeat), best / scale, unit))
            break


def sage_eval(source, locals=None, cmds="", preparse=True):
    """The value of the Sage expression source (a string), with the names
    in locals; cmds (statements) run first, and their assignments update
    locals.  A tuple source is (cmds, expression) or (cmds, expression,
    locals).

    EXAMPLES::

        sage: sage_eval('2^10'), sage_eval('1/3 + 1/6'), sage_eval('[1..5]')
        (1024, 1/2, [1, 2, 3, 4, 5])
        sage: sage_eval('x^2 + 1', locals={'x': 3}), sage_eval('t^2', locals={'t': x + 1})
        (10, (x + 1)^2)
        sage: sage_eval(('y = 3', 'y^2')), sage_eval(('a = 2', 'a + b', {'b': 3}), locals={'b': 7})
        (9, 5)
        sage: d = {'x': 2}; sage_eval('x', locals=d, cmds='x = 3'), d['x']
        (3, 3)
    """
    return _sage_eval(source, locals, cmds, preparse)


def _sage_eval(source, locals, cmds, preparse, cell=False):
    """sage_eval, called by a Sage cell's code or not."""
    import builtins as _b
    if isinstance(source, (tuple, list)):
        if len(source) == 3:
            # (a copy of the tuple's locals, as Sage)
            cmds, source, locals = source[0], source[1], dict(source[2])
        elif len(source) == 2:
            cmds, source = source
        else:
            raise ValueError("a tuple source is (cmds, expression) or (cmds, expression, locals)")
    source, cmds = str(source), str(cmds)

    def comp(code, mode):
        if not preparse:
            return compile(code, "<sage_eval>", mode)
        if hasattr(_b, "__pyjs_compile_sage__"):
            import _sbengine
            if cell or not _sbengine.python_layer():
                return _b.__pyjs_compile_sage__(code, "<sage_eval>", mode)
        # (in a program or a cell in Python: its own ints stay Python's, and the expression's numbers are Sage's)
        from _sagebrush_lib.preparse import preparse as _preparse
        return compile(_preparse(code).strip(), "<sage_eval>", mode)

    # as Sage: the commands and the assignment of the expression's value
    # run as one block (so a global statement in cmds governs the
    # expression too), with the globals and the caller's locals as separate
    # namespaces: assignments, del and := act on locals itself (also when
    # a command raises), and the value is locals['_sage_eval_returnval_']
    # (without cmds, the expression alone, leaving locals as it is)
    g = dict(globals())
    # (the copy keeps Sage mode's names this module hasn't loaded yet: they load on first use there too)
    import _sage_lazy
    _sage_lazy.session(g, person=False)
    import sys as _s
    package = _s.modules.get("sagebrush._integers")
    if package is not None:  # (CPython: the expression is the user's, and so are the names in it)
        package.session(g)
    if locals is None:
        locals = {}
    if not cmds.strip():
        return eval(comp(source, "eval"), g, locals)
    exec(comp(cmds + "\n_sage_eval_returnval_ = " + source, "exec"), g, locals)
    return locals["_sage_eval_returnval_"]


__all__.append("sage_eval")
__all__.append("LatexExpr")


def random_matrix(base, nrows, ncols=None, **kwds):
    """A random matrix (over a finite field, ZZ or QQ).

    EXAMPLES::

        sage: random_matrix(GF(2), 3, 4).parent()
        Full MatrixSpace of 3 by 4 dense matrices over Finite Field of size 2
        sage: random_matrix(ZZ, 2).parent()
        Full MatrixSpace of 2 by 2 dense matrices over Integer Ring
    """
    import _sage_ffmat
    if _sage_ffmat._is_ff(base):
        return _sage_ffmat.random_matrix(base, nrows, ncols)
    import _sage_matrix
    return _sage_matrix.random_matrix(base, nrows, ncols, **kwds)
from _sage_matrix import (matrix, MatrixSpace, identity_matrix, zero_matrix, diagonal_matrix, CC, vector,
                          block_matrix, block_diagonal_matrix, column_matrix, kernel)
Matrix = matrix


def jacobian(functions, variables):
    """The Jacobian matrix of functions (one function or a list) in the
    variables, over SR.

    EXAMPLES::

        sage: var('y')
        y
        sage: jacobian([x*y, x + y], [x, y])
        [y x]
        [1 1]
        sage: jacobian(x^2*y, [x, y])
        [2*x*y   x^2]
    """
    import _sage_matrix_sr
    return _sage_matrix_sr.jacobian(functions, variables)


def parent(x):
    """The parent structure of x: ZZ, QQ, a polynomial ring, ...

    EXAMPLES::

        sage: parent(2), parent(2/3), parent(1.5)
        (Integer Ring, Rational Field, Real Field with 53 bits of precision)
        sage: parent(True), parent([1, 2]), parent(float(1)), parent(complex(1))
        (<class 'bool'>, <class 'list'>, <class 'float'>, <class 'complex'>)
        sage: import numpy
        sage: parent(numpy.int64(2)), parent(numpy.float64(1))
        (<class 'numpy.int64'>, <class 'numpy.float64'>)
    """
    T = type(x)
    if T is bool or T is float or T.__module__ == "numpy":
        # (a bool, a float and NumPy's scalars are their own parents, as in
        # Sage; before .parent(): bools and NumPy's integers are ints here,
        # which carry Integer's methods)
        return T
    if hasattr(x, "parent"):
        return x.parent()
    if isinstance(x, int):
        return ZZ
    if isinstance(x, _Fraction):
        return QQ
    # anything else (a list, a str, ...): its Python type, as Sage's parent() gives
    return T


# (search_doc and the interact controls, _pyjs_docsearch and _interact: loaded at their first use, through the index
# (__getattr__ below), so neither mode's start holds them)

# `from sage.x.y import name` for code written for Sage (pyjs only: under
# CPython a real Sage may be installed)
import sys as _sys0
if _sys0.implementation.name == "pyjs":
    import _sage_shim
    _sage_shim.install()
# the name sage, as in a Sage session (sage.rings.ideal.Katsura(R), ...),
# when the shim serves it
if "_sage_shim" in _sys0.modules and _sys0.modules["_sage_shim"]._INSTALLED:
    import sage
    __all__.append("sage")


# ------------------------------------------------------------------ Rational

def _q(x):
    # A Fraction result as a Rational, also when it is integral: as in Sage,
    # QQ(1/3)*3 is 1 in QQ (an int there made (q*3)/3 a float in ordinary
    # Python under pyjs: the systematic review's API-F7).
    if type(x) is _Fraction:
        n, d = x._numerator, x._denominator
        if type(n) is not int or type(d) is not int:
            # (plain ints: Python's fractions keep a numbers.Rational's own numerator, so QQ of a NumPy uint64
            # held one, and adding QQ(np.int64(1)) promoted it to float64, 2^53 + 1 read as 2^53; audit B1404)
            n, d = int(n), int(d)
        return Rational._from_coprime_ints(n, d)
    return x


def _lift(name):
    # Do the arithmetic on a plain Fraction: with a Rational operand, Python
    # would try Rational's reflected method first and recurse.
    op = getattr(_Fraction, name)
    reflected = name.startswith("__r")
    base = name.strip("_")[1:] if reflected else name.strip("_")
    # (the four operators the coercion model answers for a Python object;
    # a power keeps Python's error, as Sage's)
    binop = getattr(_operator, base) if base in ("add", "sub", "mul", "truediv") else None

    def f(a, b):
        if _real_kind(b) in ("rr", "rdf"):
            # (RR and RDF convert the rational: Fraction would use a float)
            return NotImplemented
        try:
            r = _q(op(_Fraction._from_coprime_ints(a._numerator, a._denominator), b))
        except ZeroDivisionError:
            raise ZeroDivisionError("rational division by zero") from None
        if r is NotImplemented and binop is not None and _plain(b):
            # (a Python object that isn't a number, a str, a list, None, a
            # NumPy array: the coercion model, which gives Sage's answer or
            # its TypeError; another family's element keeps its own code)
            return _parents.coercion_model.bin_op(b, a, binop, reflected=True) if reflected \
                else _parents.coercion_model.bin_op(a, b, binop)
        return r
    f.__name__ = name
    return f


def _plain(b):
    """Whether b is a Python object the coercion model decides for (its parent
    is its type: no parent(), or a NumPy scalar), not another family's
    element, which keeps its own code (cheap: no parent() call)."""
    return getattr(b, "parent", None) is None or type(b).__module__ == "numpy"


def _q_double(q):
    """The double nearest the rational q (past the doubles: an infinity), as
    Sage's RDF(q)."""
    try:
        return float(q)
    except OverflowError:
        return float("inf") if q > 0 else float("-inf")


def _rational_cmp(name):
    # Rational's comparisons: exact with an integer or a rational; with a
    # float in RDF, the pushout of QQ and float (QQ(1/3) == float(1/3) is
    # True, as in Sage), with a complex in CDF; a Python object that isn't a
    # number through the coercion model (None is below everything; any other
    # order is Sage's TypeError)
    cmp = getattr(_operator, name.strip("_"))
    negate = cmp is _operator.ne
    equality = negate or cmp is _operator.eq
    fop = getattr(_Fraction, "__eq__" if negate else name)

    def f(a, b):
        t = type(b)
        if equality and type(a) is Rational:
            if t is int or t is bool:
                return (a._denominator == 1 and a._numerator == b) != negate
            if t is Rational:
                return (a._numerator == b._numerator and a._denominator == b._denominator) != negate
        if t is Rational or t is int or t is bool:
            r = fop(a, b)
            return not r if negate else r
        # (a float or complex, or a subclass as the value it stores, never its own __float__ or
        # __complex__: its reflected method never sees a converted operand, as both are compared in RDF
        # or CDF in Sage; an object that only reports float or complex as its __class__ takes the exact
        # comparison below, as on master, never a rounded rational)
        if issubclass(t, float):
            kind = _real_kind(b)
            q = _q_double(a) if kind is not None else 0.0
            # (in RR, whose exponents are not a double's, by doubles only where the nearest one is the 53-bit value; an
            # element of RR past the doubles is on the same side as its float)
            if kind == "float" or kind == "rdf" or kind == "rr" and 1e-300 < abs(q) < 1e300:
                return cmp(q, b if t is float else float.__float__(b))
            if kind == "rr":
                import _sage_real
                c = _sage_real._to_real(_sage_real._rr53(), b)._cmp_coerced(a)
                return negate if c == "nan" else cmp(0, c)
        if issubclass(t, complex):
            if t is not complex and (cmp not in (_operator.eq, _operator.ne) or t.__name__ == "ComplexNumber"):
                return NotImplemented  # CC can represent exponents beyond a double
            return cmp(complex(_q_double(a)), b if t is complex else complex(complex.real.__get__(b), complex.imag.__get__(b)))
        r = fop(a, b)
        if r is not NotImplemented:
            return not r if negate else r
        if _plain(b):
            return _parents.coercion_model.richcmp(a, b, cmp)
        return r
    f.__name__ = name
    return f


def _rational_power(b, e):
    """b^e for rationals b and e = p/q: exact when b is a q-th power (as
    (4/9)^(1/2) = 2/3), else symbolic (2^(1/3))."""
    p, q = e.numerator, e.denominator
    b = _Fraction(b)
    if b >= 0:  # (Sage: (-8)^(1/3) = 2*(-1)^(1/3))
        def root(n):
            neg = n < 0
            n = abs(n)
            r = round(n ** (1.0 / q)) if n < 2 ** 1000 else int(_math.isqrt(n)) if q == 2 else None
            if r is None:
                return None
            for c in (r - 1, r, r + 1):
                if c >= 0 and c ** q == n:
                    return -c if neg else c
            return None
        a, d = root(b.numerator), root(b.denominator)
        if a is not None and d is not None:
            r = _Fraction(a, d) ** p
            return Rational._from_coprime_ints(r.numerator, r.denominator)
    SR = _ex().SR
    return SR(Integer(b.numerator) if b.denominator == 1 else Rational._from_coprime_ints(b.numerator, b.denominator)) ** SR(Rational._from_coprime_ints(p, q))


def _poly_var_name(var):
    """A polynomial variable's name as Sage takes it for a number's charpoly
    or minpoly: str(var), one name, a letter then letters, digits or _."""
    name = str(var)
    if "," in name:
        # (several names: a multivariate ring, which x - a doesn't map into)
        raise TypeError("Could not find a mapping of the passed element to this ring.")
    if not name:
        raise ValueError("variable name must be nonempty")
    if not name[0].isalpha():
        raise ValueError("variable name '%s' does not start with a letter" % name)
    if not all(c.isalnum() or c == "_" for c in name):
        raise ValueError("variable name '%s' is not alphanumeric" % name)
    return name


_C_SPACE = {9: None, 10: None, 11: None, 12: None, 13: None, 32: None}


def _str_preview(s, quote=True):
    """A string (or bytes) for an error message: s itself (repr'd if quote)
    up to 100 characters, as Sage prints it; past that its first 60
    characters and its length, so a refusal of a megabyte string stays
    short."""
    if len(s) <= 100:
        return repr(s) if quote else s
    # (the preview's own text is capped: a byte or an escape is up to 10
    # characters of repr)
    head = (repr(s[:60]) if quote else str(s[:60]))[:100]
    return "%s... (a string of %d characters)" % (head, len(s))


def _gmp_part_ok(part):
    """Whether a part of a rational's string keeps GMP's shape before its
    spaces are dropped: no space between the minus and the number, nor
    inside a 0x or 0b prefix ('- 3' and '-0 x10' are refused, as in Sage)."""
    p = part.lstrip(" \t\n\v\f\r")
    if p.startswith("-"):
        p = p[1:]
        if not p or p[0] in " \t\n\v\f\r":
            return False
    if p[:1] == "0":
        q = p[1:].lstrip(" \t\n\v\f\r")
        if q[:1] in ("x", "X", "b", "B") and p[1:2] not in ("x", "X", "b", "B"):
            return False
    return True


def _rational_from_str(s, base):
    """(numerator, denominator) of a string as Sage reads a rational (GMP's
    rule; s a string or bytes): 'a' or 'a/b', ASCII spaces anywhere ignored,
    each part with an optional '-'; in base 0 each part's 0x or 0b prefix
    (or a leading 0: octal) sets its base, else decimal; an explicit base from 2 to 62 (to 36 either case,
    beyond it A-Z are 10-35 and a-z 36-61).  Anything else, a zero
    denominator included, is a TypeError."""
    if base is None or isinstance(base, (str, bytes)):
        raise TypeError("an integer is required")
    b = _int_value(base)
    # (the base is a C unsigned int, as in Sage)
    if b < 0:
        raise OverflowError("can't convert negative value to unsigned int")
    if b >= 2 ** 64:
        raise OverflowError("Python int too large to convert to C unsigned long")
    if b >= 2 ** 32:
        raise OverflowError("value too large to convert to unsigned int")
    # (a subclass by its characters, as Sage reads it: its own translate,
    # split or decode are not called; QQ(S('1/2')) was 2/3 for an S whose
    # translate gives '2/3', audit B1910)
    t = str.__str__(s) if isinstance(s, str) else s
    if isinstance(s, bytes):
        try:
            t = bytes.decode(s)
        except UnicodeDecodeError:
            raise TypeError("unable to convert %s to a rational" % _str_preview(s)) from None
    # (only C's whitespace is ignored: a no-break space is refused)
    raw = t.split("/")
    parts = t.translate(_C_SPACE).split("/")
    vals = []
    if (b == 0 or 2 <= b <= 62) and len(parts) <= 2 and all(_gmp_part_ok(r) for r in raw):
        for part in parts:
            v = _gmp_int(part, b)
            if v is None:
                break
            vals.append(v)
    if len(vals) != len(parts) or (len(vals) == 2 and vals[1] == 0):
        raise TypeError("unable to convert %s to a rational" % _str_preview(s))
    return vals[0], (vals[1] if len(vals) == 2 else 1)


def _gmp_int(t, base):
    """An integer as GMP reads one (no spaces left in t): an optional '-',
    then digits; in base 0 a 0x/0X or 0b/0B prefix, or a leading 0 for
    octal.  None if t is not one."""
    neg = t.startswith("-")
    if neg:
        t = t[1:]
    prefixed = False
    if base == 0:
        if t[:2] in ("0x", "0X"):
            t, base, prefixed = t[2:], 16, True
        elif t[:2] in ("0b", "0B"):
            t, base, prefixed = t[2:], 2, True
        elif t[:1] == "0" and len(t) > 1:
            t, base = t[1:], 8
        else:
            base = 10
    if not t:
        # (a prefix's 0 is a digit: '0x' alone is 0, as GMP reads it)
        return 0 if prefixed else None
    if base <= 36:
        # (int() reads the digits in C: digit by digit, a long string was
        # quadratic; it takes the same letters and digits, either case)
        if not (t.isascii() and t.isalnum()):
            return None
        if t[:1] == "0" and t[1:2].lower() == {16: "x", 2: "b", 8: "o"}.get(base):
            # (int() would read Python's prefix in its own base; GMP reads
            # no prefix in an explicit base: QQ('0x10', 16) is refused)
            return None
        try:
            v = int(t, base)
        except ValueError:
            return None
        return -v if neg else v
    v = 0
    for ch in t:
        o = ord(ch)
        if 48 <= o <= 57:
            k = o - 48
        elif 65 <= o <= 90:
            k = o - 55
        elif 97 <= o <= 122:
            k = o - 87 if base <= 36 else o - 61
        else:
            return None
        if k >= base:
            return None
        v = v * base + k
    return -v if neg else v


def _rational_from_pair(numerator, denominator):
    """The Rational numerator/denominator of a coprime pair (unpickling)."""
    return Rational._from_coprime_ints(numerator, denominator)


class Rational(_Fraction):
    """An exact rational number, such as ``2/3`` in Sage mode.

    EXAMPLES::

        sage: a = 2/3; a
        2/3
        sage: type(a).__name__  # sagebrush only
        'Rational'
        sage: a + 1/3, a * 3/4, a^2, a.numerator(), a.denominator()
        (1, 1/2, 4/9, 2, 3)

    As in Sage, Rational(x, base) reads a string in that base, and a
    numerator and a denominator are a tuple::

        sage: Rational('1/ff', 16), Rational('-0x1f'), Rational((6, -4)), Rational(1, 3)
        (1/255, -31, -3/2, 1)

    Python's math.floor and math.ceil of a rational are its exact floor and
    ceiling, as its floor() and ceil() methods are. Known difference from
    Sage, by ruling (correctness over bug-compatibility, #9814): Sage's go
    through float(q), so for q = 2^53 + 1 it gives 2^53 for both::

        sage: import math; q = QQ(2^53 + 1)
        sage: math.floor(q) == math.ceil(q) == q.floor() == 2^53 + 1
        True

    Python's format() of a rational formats its exact value, as Python's
    Fraction does. Known difference from Sage, by ruling (agents expect
    Python's format to work on a rational): Sage 10.10 raises TypeError::

        sage: format(3/7, '.3f'), f"{-2/3:.2%}"  # sagebrush only
        ('0.429', '-66.67%')

    The exact value rounds half to even, as Python's Fraction does (1/40 is
    exactly 0.025)::

        sage: format(1/40, '.2f'), format(3/40, '.2f')  # sagebrush only
        ('0.02', '0.08')

    Beside a 53-bit number it is compared as one, as Sage does::

        sage: 1/3 == RR(1)/3, RR(1)/3 == 1/3, RDF(1)/3 < 1/3, 1/3 + 1/2^60 > RR(1)/3, 1/3 + 1/2^50 > RR(1)/3
        (True, True, False, False, True)
        sage: 1/3 in [RR(1)/3], RR(1)/10 != 1/10, 10^400/3 > RR(1), 1/10^400 == RR(0)
        (True, False, True, False)
        sage: q = 1/10^300; RR(q) == q, q == RR(q), q < RR(q), 10^400/3 == RR(10^400/3)
        (True, True, False, True)
    """

    __slots__ = ()
    __module__ = "sage.rings.rational"
    _defined_in = "sage_all"

    def __new__(cls, x=0, base=0):
        # (as Sage: the second argument is a base, for a string only:
        # Rational(1, 3) is 1, Rational('12', 3) is 5; a numerator and a
        # denominator are a tuple, Rational((1, 3)); a real number as QQ
        # converts it, the simplest rational that rounds to it: Rational(0.1)
        # is 1/10, not the double's exact value)
        if isinstance(x, (bytes, str)):
            n, d = _rational_from_str(x, base)
            return _Fraction.__new__(cls, n, d)
        if x is None:
            return _Fraction.__new__(cls, 0)
        if isinstance(x, tuple) and len(x) == 2:
            n, d = _int_value(x[0]), _int_value(x[1])
            if d == 0:
                raise ValueError("denominator must not be 0")
            return _Fraction.__new__(cls, n, d)
        if not isinstance(x, (int, _Fraction)) and _real_kind(x) is not None:
            return _simplest_rational(x, "Rational of a real number", literal=True)
        if isinstance(x, (tuple, list, complex)):
            raise TypeError("unable to convert %r to a rational" % (x,))
        if not isinstance(x, (int, _Fraction)):
            import numbers
            if isinstance(x, numbers.Rational):
                # (plain ints: Python's fractions keep a numbers.Rational's own numerator, so QQ of a NumPy
                # uint64 held one, and adding QQ(np.int64(1)) promoted it to float64, 2^53 + 1 read as 2^53;
                # audit B1404)
                return _Fraction.__new__(cls, int(x.numerator), int(x.denominator))
            if hasattr(x, "_rational_"):
                # (a rational element of a number field: vector([sqrt2, 3])[1])
                return _Fraction.__new__(cls, x._rational_())
        return _Fraction.__new__(cls, x)

    def __repr__(self):
        if self._denominator == 1:
            return str(self._numerator)
        return f"{self._numerator}/{self._denominator}"

    __str__ = __repr__

    def _repr_latex_(self):
        if self._denominator == 1:
            return f"${self._numerator}$"
        return f"$\\frac{{{self._numerator}}}{{{self._denominator}}}$"

    __add__ = _lift("__add__")
    __radd__ = _lift("__radd__")
    __sub__ = _lift("__sub__")
    __rsub__ = _lift("__rsub__")
    __mul__ = _lift("__mul__")
    __rmul__ = _lift("__rmul__")
    __truediv__ = _lift("__truediv__")
    __rtruediv__ = _lift("__rtruediv__")
    __eq__ = _rational_cmp("__eq__")
    __ne__ = _rational_cmp("__ne__")
    __lt__ = _rational_cmp("__lt__")
    __le__ = _rational_cmp("__le__")
    __gt__ = _rational_cmp("__gt__")
    __ge__ = _rational_cmp("__ge__")

    def __hash__(self):
        # Sage 10.10: successive unit fractions have a constant hash
        # difference modulo 2^64. Keep this on the element so tuples
        # and Python sets see the same hash as a Sage Set.
        n, d = int(self._numerator), int(self._denominator)
        if d == 1:
            return hash(n)
        h = (hash(abs(n)) * (-1 if n < 0 else 1) + (hash(d) - 1) * 0x678dde6e5fd29f05) % (1 << 64)
        return h - (1 << 64) if h >= 1 << 63 else h

    _pow = _lift("__pow__")
    _rpow = _lift("__rpow__")

    def __pow__(self, e, mod=None):
        if mod is not None:
            # (the modulus was ignored: pow(2/1, 3, 7) was 8), as Sage
            raise TypeError("the 3-argument version of pow() is not supported")
        if isinstance(e, _Fraction) and e.denominator != 1:
            return _rational_power(self, e)
        # Fraction may otherwise dispatch to the reflected power with a
        # float base. Preserve the exact rational for modular exponents.
        # (to a symbolic power too: before Python 3.14 Fraction calls it with float(self))
        if _real_kind(e) in ("rr", "rdf") or isinstance(e, (SymbolicFunction, _sage_ff_mod().IntegerMod)) or _is_expression(e):
            return NotImplemented
        return Rational._pow(self, e)

    def __rpow__(self, b, mod=None):
        if mod is not None and isinstance(b, int):
            return _power_of_index(b, self, mod)
        if isinstance(b, (int, _Fraction)) and not isinstance(b, bool) and self._denominator != 1:
            return _rational_power(_Fraction(b), self)
        if isinstance(b, int) and not isinstance(b, bool):
            return Rational._pow(QQ(b), self)  # (3^(4/2) is in QQ, as the exponent)
        return Rational._rpow(self, b)

    def __round__(self, ndigits=None):
        """round(q), an integer, a half to the even one; round(q, n), the double nearest q rounded to n digits, in RDF,
        as Sage.

        EXAMPLES::

            sage: round(5/2), round(1/3, 2), round(1/200, 2), round(1/3, 2).parent()
            (2, 0.33, 0.01, Real Double Field)
        """
        if ndigits is None or _operator.index(ndigits) == 0:
            return Integer(_Fraction.__round__(self))
        from _sage_qqbar import _double
        from _sage_rdf import RDF
        return RDF(round(_double(self), ndigits))

    # (copy, deepcopy and pickle as Fraction does them call the class with
    # (numerator, denominator); Rational(a, b) is Sage's, b a base: these
    # build the value explicitly)
    def __copy__(self):
        return self

    def __deepcopy__(self, memo):
        return self

    def __reduce__(self):
        return (_rational_from_pair, (self._numerator, self._denominator))

    def __neg__(self):
        return Rational._from_coprime_ints(-self._numerator, self._denominator)

    def __pos__(self):
        return self

    def __invert__(self):
        # (Sage's ~q is the inverse 1/q)
        if not self._numerator:
            raise ZeroDivisionError("rational division by zero")
        n, d = self._numerator, self._denominator
        return Rational._from_coprime_ints(d, n) if n > 0 else Rational._from_coprime_ints(-d, -n)

    def __abs__(self):
        return Rational._from_coprime_ints(abs(self._numerator), self._denominator)

    @property
    def numerator(self):
        """The numerator.

        EXAMPLES::

            sage: (6/4).numerator()
            3
        """
        return _CallableInt(self._numerator)

    def prime_to_S_part(self, S=()):
        """Remove the factors in S from numerator and denominator."""
        a, b = self._numerator, self._denominator
        if a:
            for p in S:
                # Only Sage integers are factors (plain ints in Sage mode).
                if p is not None and type(p) is not _Integer and (type(p) is not int or _ints_apart()):
                    name = type(p).__name__
                    if isinstance(p, Rational):
                        name = "sage.rings.rational.Rational"
                    elif _real_kind(p) == "rr":
                        name = "sage.rings.real_mpfr." + ("RealLiteral" if "Literal" in name else "RealNumber")
                    raise TypeError("Cannot convert %s to sage.rings.integer.Integer" % name)
                p = _int_value(p)
                if p < 2:
                    raise ValueError("p must be at least 2.")
                while a % p == 0:
                    a //= p
                while b % p == 0:
                    b //= p
        return Rational((a, b))

    def additive_order(self):
        """The additive order, infinite except at zero."""
        return _ex().Infinity if self._numerator else Integer(1)

    def mod_ui(self, n):
        """The nonnegative residue modulo an unsigned long."""
        if not hasattr(n, "__int__"):
            raise TypeError("an integer is required")
        n = int(n)
        if n < 0:
            raise OverflowError("can't convert negative value to unsigned long")
        if n.bit_length() > 64:
            raise OverflowError("Python int too large to convert to C unsigned long")
        # The unsigned argument is narrowed to a signed C int.
        if n.bit_length() > 63:
            raise OverflowError("Python int too large to convert to C long")
        if n.bit_length() > 31:
            raise OverflowError("value too large to convert to int")
        if not n:
            raise RuntimeError("Aborted")
        try:
            return int(self % n)
        except ZeroDivisionError:
            raise ArithmeticError("The inverse of %d modulo %d is not defined." % (self._denominator % n, n))

    def continued_fraction(self):
        """The finite continued fraction of this rational."""
        return continued_fraction(self)

    def valuation(self, p):
        """The valuation at an integer p >= 2, prime or not: the numerator's
        less the denominator's.

        EXAMPLES::

            sage: (50/27).valuation(5), (50/27).valuation(3), (5/48).valuation(4)
            (2, -3, -2)
        """
        from _sage_integer import _valuation, _valuation_base
        p = _valuation_base(p)
        if not self._numerator:
            return _ex().oo
        # (in lowest terms p divides at most one of the two)
        return Integer(_valuation(self._numerator, p) or -_valuation(self._denominator, p))

    @property
    def denominator(self):
        """The denominator.

        EXAMPLES::

            sage: (6/4).denominator()
            2
        """
        return _CallableInt(self._denominator)

    def n(self, prec=None, digits=None):
        """A floating-point approximation (prec bits or digits decimal
        digits).

        EXAMPLES::

            sage: (1/3).n()
            0.333333333333333
            sage: (1/3).n(digits=30), (1/3).n(20)
            (0.333333333333333333333333333333, 0.33333)
        """
        if digits is not None or prec is not None:
            import _sage_real
            return _sage_real.N(self, prec, digits)
        # (RR: past the doubles, 1/3^700, as Sage)
        return RR(self)

    numerical_approx = N = n

    def floor(self):
        """The floor.

        EXAMPLES::

            sage: (7/2).floor(), (-7/2).floor()
            (3, -4)
        """
        return _math.floor(self)

    def ceil(self):
        """The ceiling.

        EXAMPLES::

            sage: (7/2).ceil(), (-7/2).ceil()
            (4, -3)
        """
        return _math.ceil(self)

    def is_integer(self):
        """Whether the rational number is an integer.

        EXAMPLES::

            sage: (4/2).is_integer(), (3/2).is_integer()
            (True, False)
        """
        return self._denominator == 1

    # Sage's Rational methods (an integral rational, 4/2, is a Rational:
    # these are what Integer offers that a Rational has too, with QQ's
    # meaning: a field has no primes, every nonzero element is a unit)

    def parent(self):
        """The Rational Field.

        EXAMPLES::

            sage: (4/2).parent(), (2/3).parent()
            (Rational Field, Rational Field)
        """
        return QQ

    def abs(self):
        """The absolute value.

        EXAMPLES::

            sage: (-3/4).abs()
            3/4
        """
        return abs(self)

    def str(self):
        """The string form.

        EXAMPLES::

            sage: (3/4).str(), (4/2).str()
            ('3/4', '2')
        """
        return repr(self)

    def is_integral(self):
        """Whether the denominator is 1.

        EXAMPLES::

            sage: (4/2).is_integral(), (3/4).is_integral()
            (True, False)
        """
        return self._denominator == 1

    def __index__(self):
        """An integral rational as an index or a count, as in Sage (range(6/3)
        and L[4/2] failed once 4/2 was a Rational); TypeError otherwise.

        EXAMPLES::

            sage: list(range(6/3)), [10, 20, 30][4/2], bin(6/3), factorial(6/3)
            ([0, 1], 30, '0b10', 2)
            sage: range(5/2)
            Traceback (most recent call last):
            ...
            TypeError: unable to convert rational 5/2 to an integer
        """
        if self._denominator != 1:
            raise TypeError("unable to convert rational %s to an integer" % self)
        return int(self._numerator)

    def __int__(self):
        """int() truncates toward zero, as Fraction.__int__ of Python 3.11+
        (defined here so that 3.10, whose Fraction has no __int__ and whose
        int() would take __index__, which refuses a non-integer, agrees).

        EXAMPLES::

            sage: int(7/3), int(-7/3), int(1/3), int(6/3)
            (2, -2, 0, 2)
        """
        n, d = self._numerator, self._denominator
        if n < 0:
            return int(-(-n // d))
        return int(n // d)

    @staticmethod
    def _shift_count(n):
        """A shift count as Sage takes it: an integer, or an integral
        rational (ValueError otherwise); None for anything else (a residue
        or an object with only __index__ is not one: TypeError)."""
        if isinstance(n, Rational):
            if n._denominator != 1:
                raise ValueError("denominator must be 1")
            return int(n._numerator)
        if isinstance(n, int):
            return int(n)
        return None

    def __lshift__(self, n):
        """self * 2^n, a Rational, as in Sage (and >>, self / 2^n); an
        integer (Integer) or bool on the left of a rational count.

        EXAMPLES::

            sage: (6/3) << 1, (5/2) << 1, (8/2) >> 1, (5/2) >> 1, 1 << (4/2), 16 >> (4/2), True >> (2/1)
            (4, 5, 2, 5/4, 4, 4, 1/4)
            sage: (3/2) << GF(5)(2)
            Traceback (most recent call last):
            ...
            TypeError: unsupported operand type(s) for <<: 'Rational' and 'IntegerMod'
        """
        n = Rational._shift_count(n)
        if n is None:
            return NotImplemented
        return self * Integer(2) ** n if n >= 0 else self / Integer(2) ** -n

    def __rshift__(self, n):
        n = Rational._shift_count(n)
        if n is None:
            return NotImplemented
        return self / Integer(2) ** n if n >= 0 else self * Integer(2) ** -n

    def __rlshift__(self, a):
        if isinstance(a, bool):
            # (a bool is not an Integer: True >> (2/1) is 1/4 in Sage)
            return Rational._from_coprime_ints(int(a), 1) << self
        if isinstance(a, int):
            # (a negative count shifts the other way, as Sage's Integer)
            n = self.__index__()
            return Integer(a << n if n >= 0 else a >> -n)
        return NotImplemented

    def __rrshift__(self, a):
        if isinstance(a, bool):
            return Rational._from_coprime_ints(int(a), 1) >> self
        if isinstance(a, int):
            n = self.__index__()
            return Integer(a >> n if n >= 0 else a << -n)
        return NotImplemented

    def is_zero(self):
        """Whether it is 0.

        EXAMPLES::

            sage: (0/2).is_zero(), (1/2).is_zero()
            (True, False)
        """
        return self._numerator == 0

    def is_one(self):
        """Whether it is 1.

        EXAMPLES::

            sage: (2/2).is_one(), (1/2).is_one()
            (True, False)
        """
        return self._numerator == 1 and self._denominator == 1

    def charpoly(self, var="x"):
        """The characteristic polynomial over QQ: var - self.

        EXAMPLES::

            sage: QQ(3/2).charpoly()
            x - 3/2
            sage: (2/3).charpoly('z')
            z - 2/3
            sage: QQ(0).charpoly()
            x
        """
        return polygen(QQ, _poly_var_name(var)) - self

    def minpoly(self, var="x"):
        """The minimal polynomial over QQ: var - self, in QQ[var].

        EXAMPLES::

            sage: QQ(3/2).minpoly()
            x - 3/2
            sage: QQ(3/2).minpoly().parent()
            Univariate Polynomial Ring in x over Rational Field
            sage: QQ(-7).minpoly(var='y')
            y + 7
        """
        return self.charpoly(var)

    def __mod__(self, n):
        """self % n for an integral n: the residue of numerator *
        denominator^-1 modulo n, an integer with the sign of n (as Python's %
        on integers), as in Sage; a ZeroDivisionError when the denominator
        is not invertible modulo n.

        EXAMPLES::

            sage: (1/5) % 7, (-1/5) % 7, (1/5) % -7, (4/6) % 5, (7/2) % 1
            (3, 4, -4, 4, 0)
            sage: (3/5) % 10
            Traceback (most recent call last):
            ...
            ZeroDivisionError: inverse of Mod(5, 10) does not exist
            sage: (1/2) % (1/3)
            Traceback (most recent call last):
            ...
            TypeError: no conversion of this rational to integer
        """
        m = _integral_modulus(n)
        if m is NotImplemented:
            return NotImplemented
        if m == 0:
            raise ZeroDivisionError("Rational modulo by zero")
        a, d = self._numerator, self._denominator
        if d == 1:
            return a % m
        am = abs(m)
        if _math.gcd(d, am) != 1:
            raise ZeroDivisionError("inverse of Mod(%d, %d) does not exist" % (d % am, am))
        return (a * _pow(d, -1, am)) % am % m

    def __rmod__(self, a):
        """a % self: a is converted to QQ first, then self must be an
        integer, as in Sage.

        EXAMPLES::

            sage: True % (2/1), float(-3) % (2/1), 5 % (4/2)
            (1, 1, 1)
            sage: float(2) % (7/2)
            Traceback (most recent call last):
            ...
            TypeError: no conversion of this rational to integer
            sage: RR(2) % (7/2), RR(7) % (2/1)
            (-1.50000000000000, -1.00000000000000)
        """
        kind = _real_kind(a)
        if kind == "rr":
            return _rr_remainder(a, self)
        if kind == "rdf":
            P = str(a.parent())
            raise TypeError("unsupported operand parent(s) for %%: '%s' and '%s'" % (P, P))
        if isinstance(a, (int, _Fraction)) or kind == "float":
            # (a float as Sage takes it: the simplest rational rounding to
            # it, so float(0.1) % 3 is (1/10) % 3)
            A = _simplest_rational(a) if kind == "float" else QQ(a)
            if self._denominator != 1:
                raise TypeError("no conversion of this rational to integer")
            if self._numerator == 0:
                raise ZeroDivisionError("Rational modulo by zero")
            return A % self._numerator
        return NotImplemented

    def __floordiv__(self, other):
        """self // other: in QQ, a field, the exact quotient, as in Sage;
        with a Python float, the float floor quotient; with RDF, RDF's
        quotient; RR has no floor division.

        EXAMPLES::

            sage: (7/2) // 1, (6/3) // 4, (7/2) // -2, 7 // (2/3), (7/2) // True
            (7/2, 1/2, -7/4, 21/2, 7/2)
            sage: (7/2) // float(2), float(2) // (7/2), (7/2) // RDF(2)
            (1.0, 0.0, 1.75)
            sage: divmod(7/2, 1), divmod(7, 1/2), divmod(7/2, 1/3), divmod(7/2, 1.5)
            ((7/2, 0), (14, 0), (21/2, 0), (7/3, 0))
            sage: (7/2) // RR(2)
            Traceback (most recent call last):
            ...
            TypeError: unsupported operand parent(s) for //: 'Real Field with 53 bits of precision' and 'Real Field with 53 bits of precision'
        """
        if isinstance(other, (int, _Fraction)):
            return self / (int(other) if isinstance(other, bool) else other)
        kind = _real_kind(other)
        if kind == "float":
            return float(self) // other
        if kind == "rdf":
            return other.parent()(self) / other
        if kind == "rr":
            P = str(other.parent())
            raise TypeError("unsupported operand parent(s) for //: '%s' and '%s'" % (P, P))
        return NotImplemented

    def __rfloordiv__(self, other):
        if isinstance(other, int):
            return Rational._from_coprime_ints(int(other), 1) / self
        if isinstance(other, _Fraction):
            raise TypeError("unsupported operand type(s) for //: 'Fraction' and 'Rational'")
        kind = _real_kind(other)
        if kind == "float":
            return other // float(self)
        if kind == "rdf":
            return other / other.parent()(self)
        if kind == "rr":
            P = str(other.parent())
            raise TypeError("unsupported operand parent(s) for //: '%s' and '%s'" % (P, P))
        return NotImplemented

    def __divmod__(self, other):
        # (self / other, 0) with other converted exactly to QQ, as Sage (the
        # remainder is a Python int there)
        x = _to_qq(other)
        if x is NotImplemented:
            return NotImplemented
        return self / x, 0

    def __rdivmod__(self, other):
        kind = _real_kind(other)
        if kind == "rdf":
            return other / other.parent()(self), 0
        if kind == "rr":
            P = other.parent()
            if self._numerator == 0:
                raise ZeroDivisionError()
            return other / P(self), P(0)
        if isinstance(other, _Fraction) and not isinstance(other, Rational):
            raise TypeError("unsupported operand type(s) for //: 'Fraction' and 'Rational'")
        if isinstance(other, int) and not isinstance(other, bool):
            # an Integer is coerced into QQ: (other / self, 0), as Sage
            return Rational._from_coprime_ints(int(other), 1) / self, 0
        if isinstance(other, bool) or kind == "float":
            # (other // self, other % self), in that order, as Sage
            return self.__rfloordiv__(other), self.__rmod__(other)
        return NotImplemented

    def ord(self, p):
        """The valuation at p (as valuation).

        EXAMPLES::

            sage: (12/1).ord(2), (3/8).ord(2)
            (2, -3)
        """
        return self.valuation(p)

    def is_perfect_power(self):
        """Whether self is r^k for a rational r and an integer k >= 2 (0, 1
        and -1 are).

        EXAMPLES::

            sage: [q.is_perfect_power() for q in [4/9, -8/27, 1/4, 1/1, -1/1, 0/1]]
            [True, True, True, True, True, True]
            sage: [q.is_perfect_power() for q in [2/1, 8/3, -4/9]]
            [False, False, False]
        """
        a, b = abs(self._numerator), self._denominator
        if a == 0 or (a == 1 and b == 1):
            return True
        bits = max(a, b).bit_length()
        if bits > 4096:
            raise NotImplementedError("is_perfect_power of a rational of more than 4096 bits is not available in sagebrush yet")
        # r^k for a composite k is also a power with each prime factor of k
        for k in range(2, bits + 1):
            if any(k % q == 0 for q in range(2, int(k ** 0.5) + 1)):
                continue
            if self._numerator < 0 and k == 2:
                continue
            ra = _iroot(a, k)
            if ra ** k == a:
                rb = _iroot(b, k)
                if rb ** k == b:
                    return True
        return False

    def is_unit(self):
        """Whether it is a unit of QQ: nonzero.

        EXAMPLES::

            sage: (1/2).is_unit(), (0/1).is_unit()
            (True, False)
        """
        return self._numerator != 0

    def is_prime(self):
        """False: QQ is a field, with no primes (also for 10/2).

        EXAMPLES::

            sage: (10/2).is_prime()
            False
        """
        return False

    def height(self):
        """Maximum of the absolute numerator and the positive denominator.

        EXAMPLES::

            sage: (-5/7).height(), (-11/2).height()
            (7, 11)
        """
        return Integer(max(abs(self._numerator), self._denominator))

    def is_square(self):
        """Whether it is the square of a rational.

        EXAMPLES::

            sage: (9/4).is_square(), (3/4).is_square(), (-4/1).is_square()
            (True, False, False)
        """
        n, d = self._numerator, self._denominator
        return n >= 0 and _math.isqrt(n) ** 2 == n and _math.isqrt(d) ** 2 == d


    def nth_root(self, n):
        """The n-th root in QQ, for n < 0 that of 1/self.

        EXAMPLES::

            sage: (49/9).nth_root(2), (-1/32).nth_root(-5)
            (7/3, -2)
            sage: (5/9).nth_root(2)
            Traceback (most recent call last):
            ...
            ValueError: not a perfect 2nd power
        """
        import _sage_nthroot
        return _sage_nthroot.rational_root(self, n)

    def sqrt(self, prec=None, extend=True, all=False):
        """The square root: a Rational for a square (also 4/1 and 0: it
        escaped to ZZ), else symbolic, or numerical with prec bits; all, the
        list of roots; extend=False, a ValueError when no root is rational.

        EXAMPLES::

            sage: (9/4).sqrt(), (4/1).sqrt(), (3/4).sqrt(), (-4/1).sqrt()
            (3/2, 2, 1/2*sqrt(3), 2*I)
            sage: parent((4/1).sqrt()), (4/1).sqrt().quo_rem(3)
            (Rational Field, (2/3, 0))
            sage: (2/1).sqrt(prec=30), (4/1).sqrt(all=True), (2/1).sqrt(all=True, extend=False)
            (1.4142136, [2, -2], [])
            sage: (2^-1200).sqrt(prec=53), (-4/1).sqrt(prec=53), (-4/1).sqrt(prec=53).parent()
            (2.40991986510288e-181, 2.00000000000000*I, Complex Field with 53 bits of precision)
        """
        n, d = self._numerator, self._denominator
        if prec is not None:
            return self._sqrt_prec(prec, all)
        if n >= 0 and _math.isqrt(n) ** 2 == n and _math.isqrt(d) ** 2 == d:
            r = Rational._from_coprime_ints(_math.isqrt(n), _math.isqrt(d))
        elif not extend:
            if all:
                return []
            raise ValueError("square root of negative number not rational" if n < 0 else "square root of %s not a rational number" % self)
        else:
            r = _ex()._expr(self) ** _Fraction(1, 2)
        return ([r, -r] if n else [r]) if all else r

    def _sqrt_prec(self, prec, all=False):
        """The square root with prec bits, correctly rounded from the exact
        rational (converting first lost 2^-1200 to 0 in the double-backed
        RR), in ComplexField(prec) for a negative rational (it was a Python
        complex); refused where the 53-bit field cannot hold the root."""
        R = RealField(prec)
        prec = int(R.prec())  # (the field's: prec=float(53) broke the shifts)
        if prec > _SQRT_MAX_PREC:
            # admitted before the integer square root (prec=10^8 ran for
            # minutes in 480 MB: the review's HARD-862-1)
            raise NotImplementedError("the square root of a rational at %d bits is past sagebrush's limit of %d bits" % (prec, _SQRT_MAX_PREC))
        n, d = self._numerator, self._denominator
        if n == 0:
            r = R(0)
            return [r] if all else r
        a = abs(n)
        # sqrt(a/d) = s / 2^k to prec + 20 bits, with a sticky bit
        k = max(0, prec + 21 - (a.bit_length() - d.bit_length()) // 2)
        N, rem = divmod(a << (2 * k), d)
        s = _math.isqrt(N)
        m = 2 * s + (0 if s * s == N and rem == 0 else 1)
        e = m.bit_length() - (k + 1)
        if type(R).__name__ == "_RealField" and not -1021 <= e <= 1023:
            raise NotImplementedError("the square root of %s is outside the range of %s in sagebrush yet" % (self, R))
        r = R(_intdiv(m, 1 << (k + 1)))
        if n < 0:
            r = ComplexField(prec)(0, r)
        return [r, -r] if all else r

    def squarefree_part(self):
        """The squarefree part of numerator times denominator (the same
        square class).

        EXAMPLES::

            sage: (3/4).squarefree_part(), (9/4).squarefree_part(), (-8/2).squarefree_part()
            (3, 1, -1)
        """
        return Integer(self._numerator * self._denominator).squarefree_part()

    def factor(self):
        """The factorization, with negative exponents for the denominator.

        EXAMPLES::

            sage: (3/4).factor(), (-8/2).factor(), (10/2).factor()
            (2^-2 * 3, -1 * 2^2, 5)
        """
        if self._numerator == 0:
            raise ArithmeticError("factorization of 0 is not defined")
        pairs = [(p, e) for p, e in factor(abs(self._numerator))] + [(p, -e) for p, e in factor(self._denominator)]
        return Factorization(sorted(pairs), -1 if self._numerator < 0 else 1)

    def gcd(self, other):
        """gcd(a, c)/lcm(b, d) for a/b and c/d, as in Sage.

        EXAMPLES::

            sage: (3/4).gcd(6), (9/4).gcd(6), (-8/2).gcd(6)
            (3/4, 3/4, 2)
        """
        if type(other).__name__ == "MPolynomial":
            return other.gcd(self)
        _no_other_ring((other,))
        o = QQ(other)
        return _intdiv(_math.gcd(self._numerator, o._numerator), _math.lcm(self._denominator, o._denominator))

    def lcm(self, other):
        """lcm(a, c)/gcd(b, d) for a/b and c/d, as in Sage.

        EXAMPLES::

            sage: (3/4).lcm(6), (9/4).lcm(6), (-8/2).lcm(6)
            (6, 18, 12)
        """
        if type(other).__name__ == "MPolynomial":
            return other.lcm(self)
        _no_other_ring((other,))
        o = QQ(other)
        return _intdiv(_math.lcm(self._numerator, o._numerator), _math.gcd(self._denominator, o._denominator))

    def xgcd(self, other):
        """(g, s, t) with g = self.gcd(other) = s self + t other: from the
        integers' xgcd of the numerators, scaled by b/L and d/L (L = lcm(b, d)).

        EXAMPLES::

            sage: (9/4).xgcd(6), (3/4).xgcd(6), (-8/2).xgcd(6)
            ((3/4, 1, -1/4), (3/4, 1, 0), (2, 1, 1))
        """
        _no_other_ring((other,))
        o = QQ(other)
        a, b, c, d = self._numerator, self._denominator, o._numerator, o._denominator
        L = _math.lcm(b, d)
        g, s, t = Integer(a).xgcd(c)
        return (_intdiv(int(g), L), _intdiv(int(s) * b, L), _intdiv(int(t) * d, L))

    def quo_rem(self, other):
        """(self/other, 0): QQ is a field (the remainder a Python 0, as in
        Sage).

        EXAMPLES::

            sage: (10/2).quo_rem(3)
            (5/3, 0)
        """
        return (self / QQ(other), 0)

    def mod(self, n):
        """self modulo the ideal (n): self for n = 0, else 0 (n generates the
        whole field; a Python 0, as in Sage).

        EXAMPLES::

            sage: (3/4).mod(7), (3/4).mod(0)
            (0, 3/4)
            sage: (3/4).mod('a')
            Traceback (most recent call last):
            ...
            TypeError: unable to convert 'a' to a rational
        """
        try:
            n = QQ(n)
        except (TypeError, ValueError):
            raise TypeError("unable to convert %r to a rational" % (n,))
        return self if n == 0 else 0

    def round(self, mode="even"):
        """The nearest integer; a half goes by mode: 'even' (the default),
        'odd', 'toward' or 'away' from zero, 'up' or 'down'.

        EXAMPLES::

            sage: [q.round() for q in [1/2, 5/2, -1/2, -5/2, 9/4]]
            [0, 2, 0, -2, 2]
            sage: [(5/2).round(m) for m in ['toward', 'away', 'up', 'down', 'even', 'odd']]
            [2, 3, 3, 2, 2, 3]
        """
        if mode not in ("toward", "away", "up", "down", "even", "odd"):
            raise ValueError("rounding mode must be one of 'toward', 'away', 'up', 'down', 'even', or 'odd'")
        n, d = self._numerator, self._denominator
        f, r = divmod(n, d)
        if 2 * r != d:
            return Integer(f + 1 if 2 * r > d else f)
        up = {"up": True, "down": False, "toward": n < 0, "away": n > 0,
              "even": f % 2 == 1, "odd": f % 2 == 0}[mode]
        return Integer(f + 1 if up else f)

    def inverse_mod(self, m):
        """Refused, as in Sage (a TypeError).

        EXAMPLES::

            sage: (3/4).inverse_mod(7)  # sagebrush only
            Traceback (most recent call last):
            ...
            TypeError: inverse_mod of a rational is not defined: use Mod(numerator, m)/denominator
        """
        raise TypeError("inverse_mod of a rational is not defined: use Mod(numerator, m)/denominator")


# The highest precision of Rational.sqrt(prec=...) (2^16 bits takes about a
# second; 2^18 bits, 17 s).
_SQRT_MAX_PREC = 1 << 16


def _iroot(n, k):
    """The integer k-th root of n >= 0, rounded down (Newton's method)."""
    if n < 2:
        return n
    x = 1 << -(-n.bit_length() // k)
    while True:
        y = ((k - 1) * x + n // x ** (k - 1)) // k
        if y >= x:
            return x
        x = y


def _real_kind(x):
    """'rr' for an element of RR or RealField(p), 'rdf' for RDF, 'float' for
    a Python float, None otherwise (the classes are float subclasses, so
    the order of the tests matters)."""
    name = type(x).__name__
    if name in ("RealNumber", "_RealLiteral", "RealNumberMP", "_RealLiteralMP"):
        return "rr"
    if name == "RealDoubleElement":
        return "rdf"
    if isinstance(x, float):
        return "float"
    return None


def _inexact_number(x):
    """Whether x is an element of RR, RealField(p), RDF, CC, ComplexField(p)
    or CDF, or a Python or NumPy float or complex: an element of a field, where every
    nonzero number is a unit, however integral its value."""
    return isinstance(x, (float, complex)) or type(x).__name__ in (
        "RealNumberMP", "_RealLiteralMP", "ComplexNumberMP", "_WideComplex", "ComplexDoubleElement") or (
            _parents._numpy_kind(type(x)) in ("float", "complex"))


def _unit_factorization(x):
    """The factorization of x, an element of a real or complex field, as a
    unit and no primes.  0, NaN and the infinities aren't units (u * ~u is
    not 1), so they have none (Sage 10.10 returns NaN and the infinities as
    units: design/sage-deviations.md)."""
    if x == 0 or x.is_NaN() or x.is_infinity():
        raise ArithmeticError("factorization of %s is not defined" % x)
    from _sage_poly import PolyFactorization
    return PolyFactorization([], x, field=True)


def _real_qq(x):
    """The exact rational value of a real number x (its binary value, as
    x.exact_rational(); QQ(x) is the simplest rational rounding to x)."""
    import math
    mp = getattr(x, "_mp", None)
    if mp is not None:
        # (an RR element past the doubles: its exact value, not its float)
        return QQ(mp.exact_rational())
    if _real_kind(x) in ("float", "rdf"):
        # (the double itself, whatever a subclass's __float__ or
        # as_integer_ratio say: the correctness review's CORR-28E-1)
        f = float.__float__(x)
        if not math.isfinite(f):
            raise ValueError("cannot convert NaN or infinity to rational number")
        return _QQ_exact(f)
    if isinstance(x, float) and not math.isfinite(x):
        raise ValueError("cannot convert NaN or infinity to rational number")
    try:
        return _QQ_exact(x)
    except (OverflowError, ValueError):
        raise ValueError("cannot convert NaN or infinity to rational number") from None


def _integral_modulus(n):
    """n as an integer modulus for Rational % n, as Sage converts it: an
    integer, or an integral rational or real number; TypeError for a
    non-integral one; NotImplemented for other types."""
    if isinstance(n, bool):
        return int(n)
    if isinstance(n, int):
        return n
    if isinstance(n, _Fraction):
        if not isinstance(n, Rational):
            raise TypeError("unable to coerce <class 'fractions.Fraction'> to an integer")
        if n.denominator != 1:
            raise TypeError("no conversion of this rational to integer")
        return int(n.numerator)
    kind = _real_kind(n)
    if kind is None:
        names = [c.__name__ for c in type(n).__mro__]
        if "IntegerMod" in names:
            # an integer mod m by its lift, as Sage: (7/2) % GF(5)(2) is mod 2
            return int(n.lift())
        if "Expression" in names:
            try:
                r = QQ(n)
            except (TypeError, ValueError):
                return NotImplemented
            if r.denominator == 1:
                return int(r.numerator)
        return NotImplemented
    if kind == "rr":
        r = _real_qq(n)
        if r.denominator != 1:
            raise TypeError("Attempt to coerce non-integral RealNumber to Integer")
        return int(r.numerator)
    f = float(n)
    # (int() of an infinity or a NaN raises Python's own error, as in Sage)
    if f != int(f):
        raise TypeError("cannot convert non-integral float to integer")
    return int(f)


def _simplest_in(lo, hi, lo_closed, hi_closed):
    """The simplest rational (smallest denominator, then numerator) in the
    interval from lo to hi, 0 < lo <= hi (hi None for infinity), each end
    included or not: by continued fractions, iteratively (at most about
    1.5 terms per bit of the ends)."""
    terms = []
    while True:
        f = lo.numerator // lo.denominator
        if f == lo and lo_closed:
            terms.append(f)
            break
        if hi is None or f + 1 < hi or (f + 1 == hi and hi_closed):
            terms.append(f + 1)
            break
        # lo and hi lie in [f, f + 1]: x = f + 1/y with y between
        # 1/(hi - f) and 1/(lo - f) (infinity when lo = f), ends exchanged
        terms.append(f)
        lo, hi, lo_closed, hi_closed = 1 / (hi - f), (None if lo == f else 1 / (lo - f)), hi_closed, lo_closed
    r = QQ(terms[-1])
    for t in reversed(terms[:-1]):
        r = t + 1 / r
    return r


_SIMPLEST_MAX_PREC = 1 << 14


def _literal_digits(lit):
    """The significant digits of a decimal literal as Sage counts them for
    its precision: the digits before any exponent, without the point and
    the leading zeros (trailing zeros count): 1.000000000000000 has 16."""
    s = lit.strip().lstrip("+-").replace("_", "")
    for c in "eE":
        s = s.split(c)[0]
    return len(s.replace(".", "").lstrip("0"))


def _round_to_bits(q, bits):
    """q > 0 rounded to `bits` significant bits, to nearest, ties to even
    (an exact rational)."""
    e = q.numerator.bit_length() - q.denominator.bit_length() - bits
    while True:
        m = q / QQ(2) ** e
        if m < 2 ** (bits - 1):
            e -= 1
        elif m >= 2 ** bits:
            e += 1
        else:
            break
    n, r = divmod(m.numerator, m.denominator)
    if 2 * r > m.denominator or (2 * r == m.denominator and n % 2):
        n += 1
    return QQ(n) * QQ(2) ** e


def _simplest_rational(x, what="divmod with a real number", literal=False, admit=None):
    """The simplest rational that rounds to x in x's field (RR,
    RealField(p) in any rounding mode, RDF, or a float's 53 bits), as Sage
    converts such a number to QQ (QQ(x), and in divmod and x % q): QQ(RR(0.1))
    is 1/10. The interval is the field's own: to nearest, half an ulp each side
    (a quarter below a power of 2), the ends included when the significand
    is even; toward zero in magnitude (RNDZ, RNDD above 0, RNDU below), from
    |x| up to the next value, |x| included; away from zero (RNDA, RNDU above
    0, RNDD below), from the previous value up to |x|, |x| included. An
    integral value is itself. The precision is checked first, before x is
    converted or any value returned (daybreak2's HARD-F2B-1).

    EXAMPLES::

        sage: divmod(1/1, RR(0.1)), divmod(1/1, RealField(3, rnd='RNDU')(5/12))
        ((10, 0), (5/2, 0))
    """
    if _real_kind(x) == "rr":
        P = x.parent()
        p, rnd = int(P.prec()), str(getattr(P, "_rnd", "RNDN"))
    else:
        p, rnd = 53, "RNDN"
    if p > _SIMPLEST_MAX_PREC:
        # (the continued fraction's work grows as the square of the bits: the
        # precision is bounded on every path, the admitted p-adic one too)
        raise NotImplementedError("%s of more than %d bits of precision is not implemented" % (what, _SIMPLEST_MAX_PREC))
    lit = None
    if literal and rnd == "RNDN":
        # (checked first: an integral value must not slip past them,
        # the correctness review's CORR-28E-3a)
        if getattr(x, "_lit_ambiguous", None) is not None:
            raise NotImplementedError("QQ of x + 0 or x * 1 for a decimal literal x is not implemented: Sage keeps x a literal "
                                      "when 0 or 1 is a Python int and not when it is an Integer, which are one type here; "
                                      "use QQ(x) itself, QQ(float(x)), or QQ('decimal string')")
        lit = getattr(x, "_lit", None)
        if lit is not None and _literal_digits(lit) > 15 and p != (10 ** _literal_digits(lit)).bit_length():
            raise NotImplementedError("QQ of a decimal literal of %d significant digits held at %d bits is not implemented "
                                      "(Sage gives it %d): use QQ('%s') for its exact value, or QQ(float(x)) for its double"
                                      % (_literal_digits(lit), p, (10 ** _literal_digits(lit)).bit_length(), lit.lstrip("+")))
    mp = getattr(x, "_mp", x)
    if admit is not None and hasattr(mp, "_m") and hasattr(mp, "_e"):
        if mp._special:
            raise ValueError("cannot convert NaN or infinity to rational number")
        # Include the exact numerator/denominator and the continued
        # fraction workspace before materializing the real's exponent.
        m, e = mp._m, mp._e
        bits = max(p, abs(m).bit_length() + abs(e))
        admit(what, 48 * ((bits + 7) // 8))
        X = QQ(m << e) if e >= 0 else QQ((m, 1 << -e))
    else:
        X = _real_qq(x)
    if X.denominator == 1:
        # an integral value is itself, as in Sage (1e300 is that integer)
        return X
    neg = X < 0
    A = -X if neg else X
    # A = m * 2^e with 2^(p-1) <= m < 2^p
    e = A.numerator.bit_length() - A.denominator.bit_length() - p
    while True:
        m = A / QQ(2) ** e
        if m < 2 ** (p - 1):
            e -= 1
        elif m >= 2 ** p:
            e += 1
        else:
            break
    return _simplest_dyadic(int(-m if neg else m), e, p, rnd, lit, conversion=True)


def _short_rational(x):
    """_simplest_rational(x, literal=True) for a double as (numerator, denominator) in integers, some ten times faster;
    None where that has to decide.

    EXAMPLES::

        sage: from sage_all import _short_rational
        sage: [_short_rational(a) for a in (0.5, 0.1, -0.1, RR(1)/3, RDF(2.5), 1e300 == 0)]
        [(1, 2), (1, 10), (-1, 10), (1, 3), (5, 2), None]
    """
    if type(x).__name__ not in ("RealNumber", "_RealLiteral", "RealDoubleElement", "float") or getattr(x, "_mp", None) is not None:
        return None
    lit = getattr(x, "_lit", None)
    if getattr(x, "_lit_ambiguous", None) is not None or lit is not None and len(lit) > 15:
        return None
    f = float.__float__(x)
    if not _math.isfinite(f):
        return None
    n, d = f.as_integer_ratio()
    if d == 1 or d <= 1024 and abs(f) < 1000:
        return n, d  # (another rational with so small a denominator is further than an ulp away)
    if lit is not None:
        # (the decimal itself, if its denominator is as small)
        try:
            q = _Fraction(lit)
        except (ValueError, ZeroDivisionError):
            return None
        k = q.denominator
        return (abs(q.numerator) if f > 0 else -abs(q.numerator), k) if k < 1 << 60 and k * k * _math.ulp(f) < 1 else None
    m, e = _math.frexp(abs(f))
    m = int(_math.ldexp(m, 53))
    if m == 1 << 52 or e < -900:
        return None
    # the simplest number from (2*m - 1)/b to (2*m + 1)/b, as _simplest_in finds it
    closed, b = m % 2 == 0, 1 << (54 - e)
    a, c, d = 2 * m - 1, 2 * m + 1, b
    p0, q0, p, q = 0, 1, 1, 0
    while True:
        t = a // b
        if not (closed and t * b == a):
            t += 1
            if d and not (t * d < c or closed and t * d == c):
                t -= 1
                p0, p, q0, q = p, t * p + p0, q, t * q + q0
                a, b, c, d = d, c - t * d, b, a - t * b
                continue
        n = t * p + p0
        return n if f > 0 else -n, t * q + q0


def _simplest_dyadic(m, e, p, rnd, lit, conversion=False):
    """Search the rounding interval of m * 2^e, m a nonzero p-bit significand."""
    neg = m < 0
    m = abs(m)
    ulp = QQ(2) ** e
    A = m * ulp
    below = ulp / 2 if m == 2 ** (p - 1) else ulp  # the gap under A
    # Sage 10.10 includes the ends when the lower signed midpoint
    # rounds back to x. At one bit this holds only for positive x.
    # (closed when the p-bit mantissa is even. Some literals of 16 to 18
    # digits differ from Sage under this rule, QQ(5000000000000000.1)
    # among them; a half-open variant fixed those and broke ordinary
    # ones, QQ(89.99999999999999) (Codex's final round on #12814), so
    # those stay a backlog item)
    closed = m % 2 == 0 if p > 1 else not neg
    if lit is not None:
        # A decimal literal not yet used in arithmetic (QQ(1e-20)), as Sage
        # converts one (found by experiment, not from its source): the
        # interval is centred on the literal's decimal value rounded to
        # p + 1 bits, rather than on its p-bit value: QQ(1e-20) is
        # 1/99999999999999990439 (QQ(float(1e-20)), 1/99999999999999997962).
        # (p is the literal's own precision: more than 53 bits for one of
        # more than 15 digits, as in Sage; a literal held at another
        # precision was refused above)
        try:
            D = abs(_Fraction(lit.replace("_", "")))
        except (ValueError, ZeroDivisionError):
            D = None
        if D:
            centre = _round_to_bits(D, p + 1)
            if centre != A:
                # A shift upward in signed order puts the lower endpoint
                # at x itself, a shift downward at its neighbour.
                closed = (centre > A) != neg
                if not conversion:
                    # The shifted centre is halfway to one neighbour.
                    # Use that side's spacing at both ends, even at a
                    # power of two. Leave QQ conversion unchanged.
                    below = ulp = below if centre < A else ulp
            A = centre
    if rnd == "RNDN":
        r = _simplest_in(A - below / 2, A + ulp / 2, closed, closed)
    elif rnd == "RNDZ" or (rnd == "RNDD" and not neg) or (rnd == "RNDU" and neg):
        # toward zero in magnitude: [A, A + ulp)
        r = _simplest_in(A, A + ulp, True, False)
    else:
        # away from zero in magnitude: (A - below, A]
        r = _simplest_in(A - below, A, False, True)
    return -r if neg else r


def _to_qq(x):
    """x as a rational for divmod(q, x), as Sage converts it: an integer or
    a rational exactly, a real number as the simplest rational rounding to
    it, an integer mod n by its lift, or a symbolic constant;
    NotImplemented for other types."""
    if isinstance(x, (bool, int)):
        return Rational._from_coprime_ints(int(x), 1)
    if isinstance(x, _Fraction):
        return QQ(x)
    if _real_kind(x) is not None:
        return _simplest_rational(x, literal=True)
    names = [c.__name__ for c in type(x).__mro__]
    if "IntegerMod" in names:
        return Rational._from_coprime_ints(int(x.lift()), 1)
    if "Expression" in names:
        return QQ(x)
    if "ComplexNumber" in names:
        raise TypeError("unable to convert %s to a rational" % x)
    return NotImplemented


def _rr_remainder(x, q):
    """x % q for x in RR or RealField(p) and a rational q, as Sage: q is
    rounded to x's field, then x - n*q exactly for the nearest integer n
    (ties to even), rounded to the field; NaN when q is 0 or x is not
    finite."""
    P = x.parent()
    Q = _real_qq(P(q))
    try:
        X = _real_qq(x)
    except (OverflowError, ValueError):
        X = None
    if X is None or Q == 0:
        return P(float("nan"))
    t = X / Q
    n, r = divmod(t.numerator, t.denominator)
    if 2 * r > t.denominator or (2 * r == t.denominator and n % 2):
        n += 1
    return P(X - n * Q)


def _intdiv(a, b):
    # The runtime's `/` on two ints in Sage mode: a Rational, also when it
    # is integral (parent(4/2) is the Rational Field, as in Sage).
    if not b:
        raise ZeroDivisionError("rational division by zero")
    return _q(_Fraction(int(a), int(b)))


def Integer(x=0, base=0):
    """The integer x, converted as Sage converts it.  A real number must be
    integral and a rational a whole number (Integer(3.5) and Integer(1/2)
    are TypeErrors: int() would truncate them); a string (or bytes) is read
    as Sage reads it, underscores and spaces ignored, in base 0 (a 0x, 0o or
    0b prefix, else decimal) or a base from 2 to 36; None is 0.  A list or
    tuple is read as digits, lowest first, in any base above 1.

    EXAMPLES::

        sage: Integer(7), Integer('123456789012345678901234567890'), Integer(2.0^70)
        (7, 123456789012345678901234567890, 1180591620717411303424)
        sage: Integer('-0x1f'), Integer('ff', 16), Integer('1_000'), Integer(4/2), Integer(None)
        (-31, 255, 1000, 2, 0)
        sage: Integer([1, 2, 3], 10), ZZ((1, 0, 1), 2)  # digits, lowest first
        (321, 5)
        sage: Integer(3.5)
        Traceback (most recent call last):
        ...
        TypeError: Attempt to coerce non-integral RealNumber to Integer
        sage: Integer(1/2)
        Traceback (most recent call last):
        ...
        TypeError: no conversion of this rational to integer
    """
    return _int_value(x, base)


def _own_class(T):
    """Whether T is a class of this library: defined in one of its modules, not a user's
    class whose __module__ only looks like one."""
    import sys as _sys
    # (a class with Sage's module name, as Rational, says in _defined_in where it is defined)
    where = T.__dict__.get("_defined_in", T.__module__)
    m = _sys.modules.get(where) if isinstance(where, str) else None
    if m is None or not hasattr(m, T.__qualname__.split(".")[0]):
        return False
    def folder(f):
        return str(f).replace("\\", "/").rpartition("/")[0]
    here = _sys.modules[_own_class.__module__]
    return (where.rpartition(".")[2].startswith(("_sage", "sage_"))
            and folder(getattr(m, "__file__", "")) == folder(getattr(here, "__file__", "")))


def _own_sequence(T):
    """Whether T is, or extends, one of this library's list and tuple classes that aren't lists in Sage (vectors,
    factorizations, continued fractions, ...)."""
    return any(issubclass(C, (list, tuple)) and C.__name__ not in ("_Sequence", "Sequence_generic") and _own_class(C)
               for C in T.__mro__ if C is not list and C is not tuple)


def _digit(d):
    """A digit, or a base, as Sage's ZZ(d) converts it.  Stricter than ZZ(d) here, which also takes what int() reads:
    a Decimal, a Fraction, NumPy's other floats and arrays, and an object with only __int__ or __index__ are refused."""
    T = type(d)
    if T is int:
        return d
    if any(C.__module__ == "numpy" and C.__name__ in ("ndarray", "bool", "bool_", "float16", "float32", "longdouble", "complexfloating")
           for C in T.__mro__) or not (d is None or hasattr(d, "_integer_")
                                       or isinstance(d, (int, float, str, bytes, _sage_ff_mod().IntegerMod)) or _own_class(T)):
        raise TypeError("unable to coerce %s to an integer" % T)
    try:
        n = ZZ(d)
        if isinstance(n, int):
            return n
    except OverflowError:
        if isinstance(d, float):
            raise
    raise TypeError("unable to coerce %s to an integer" % T)


def _digit_base(base, T):
    """The base of a list of digits: compared with 1 as it is, then converted, as Sage does."""
    try:
        above = bool(base > 1)
    except TypeError:
        # (a number of this library without an order, as Sage's p-adic numbers have)
        if base is None or not _own_class(type(base)):
            raise
        above = _digit(base) > 1
    if not above:
        raise TypeError("unable to coerce %s to an integer" % T)
    return _digit(base)


def _from_digits(v, b):
    """sum v[i] b^i (neighbours joined in pairs, so a long list isn't quadratic)."""
    while len(v) > 1:
        v = [v[i] + v[i + 1]*b if i + 1 < len(v) else v[i] for i in range(0, len(v), 2)]
        if len(v) > 1:
            b *= b
    return v[0] if v else 0


def _int_value(x=0, base=0):
    """Integer(x, base) as a Python int (also CPython's Integer class's)."""
    if type(x) is int:
        return x
    if isinstance(x, bytes):
        x = x.decode()
    if isinstance(x, str):
        return _integer_from_str(x, _int_base(base))
    if type(x) in (list, tuple) or isinstance(x, (list, tuple)) and not hasattr(x, "_integer_") and not _own_sequence(type(x)):
        # (the digits, lowest first, read by index, as Sage does)
        b = base if type(base) is int and base > 1 else _digit_base(base, type(x))
        items = x if type(x) in (list, tuple) else (x[i] for i in range(len(x)))
        return _from_digits([d if type(d) is int else _digit(d) for d in items], b)
    if x is None:
        return 0
    if isinstance(x, bool):
        return int(x)
    if type(x).__module__ == "numpy" and _parents._numpy_kind(type(x)) == "bool":
        # (Sage refuses NumPy's bool, which doesn't coerce into ZZ either)
        raise TypeError("unable to coerce %s to an integer" % type(x))
    if isinstance(x, int):
        # (an int subclass, NumPy's integers: its value, in ZZ; the value
        # itself, as Sage reads it, not what an overriding __int__ says:
        # QQ((I(2), 1)) was 3 for an I whose __int__ gives 3, audit B1910)
        return x if type(x) is int else int.__int__(x)
    if _real_kind(x) is not None:
        return _integral_real(x)
    if isinstance(x, _Fraction):
        if x.denominator != 1:
            raise TypeError("no conversion of this rational to integer")
        return int(x.numerator)
    if _is_expression(x):
        # (the number the expression is, converted by its own rule: int()
        # truncates its float, so Integer(pi) was 3.  A float in it is refused:
        # it can be the floor of a rounded part, imag_part(tanh(log(SR(-5)))))
        from _sage_expr import _py_number
        v = _py_number(x._s)
        if v is None:
            from _sage_constants import _exact_integer, _from_double
            v = _exact_integer(x)
            v = _from_double(x, strict=True) if v is None else v
        if v is None or isinstance(v, (float, complex)):
            raise TypeError("unable to convert %s to an integer" % x)
        return _int_value(v)
    if hasattr(x, "_integer_"):
        n = x._integer_(ZZ)
        if not isinstance(n, int):
            raise TypeError("Cannot convert %s to sage.rings.integer.Integer" % type(n).__name__)
        return n
    if __import__("_sage_real")._is_algebraic(x):
        # (an algebraic integer that is rational, or Sage's ValueError: int() truncated AA(3/2) to 1, audit B1876)
        if x._is_rational() and x._q().denominator == 1:
            return int(x._q().numerator)
        raise ValueError("Cannot coerce algebraic number with non-zero fractional part to Integer")
    if isinstance(x, complex):
        # (Sage's own names for the classes it refuses)
        cls = "<class 'complex'>" if type(x) is complex else "<class 'sage.rings.complex_mpfr.ComplexNumber'>"
        raise TypeError("unable to coerce %s to an integer" % cls)
    if type(x).__name__ == "Expression" and hasattr(x, "_integer_"):
        # (int(SR(1/2)) truncates to 0, as Python's int; Sage's conversion
        # refuses it)
        return x._integer_()
    if hasattr(x, "_is_rational"):
        # (an element of a number field: K(1/2) is refused, where int() truncates it)
        return int(x._integer_())
    # (int() reads bytearrays, and truncates a Decimal; Sage refuses them)
    if not isinstance(x, (bytearray, memoryview)) and not any(c.__module__ == "decimal" for c in type(x).__mro__):
        try:
            v = int(x)
        except (TypeError, OverflowError):
            v = None
        except ValueError:  # (an mpmath NaN)
            if hasattr(x, "parent"):
                raise
            v = None
        # (a number of another library's, such as mpmath's: only one that equals the integer, never truncated, #19420)
        if v is not None and (hasattr(x, "parent") or _equals_int(x, v)):
            return v
    raise TypeError("unable to coerce %s to an integer" % type(x))


def _index_value(n):
    """_int_value(n) for the argument of a discrete function, which may be a
    symbolic float that is an integer, as in Sage: fibonacci(SR(2.0)) is 1."""
    if _is_expression(n) and n._op()[0] == "float":
        from _sage_expr import _py_number
        v = _py_number(n._s)
        n = n if v is None else v  # (None: a complex float, which is refused below)
    return _int_value(n)


def _equals_int(x, v):
    """Whether x == v, for a number x that has no Sage parent."""
    try:
        return bool(x == v)
    except Exception:
        return False


def _c_long(base):
    """A signed C long: a number truncated toward zero (2.5 and 7/3
    are 2, 1/2 is 0), else a TypeError (a string, None); one beyond a C
    long is an OverflowError."""
    if base is None or type(base) is complex or isinstance(base, (str, bytes, bytearray, memoryview, list, tuple, dict, set, frozenset)):
        raise TypeError("an integer is required")
    if not hasattr(type(base), "__int__"):
        # (an object int() reads only through __index__ is refused, as Sage)
        raise TypeError("an integer is required")
    try:
        b = int(base)
    except TypeError:
        if isinstance(base, complex):
            raise  # (CC's own: can't convert complex to int)
        raise TypeError("an integer is required") from None
    if not -2 ** 63 <= b < 2 ** 63:
        raise OverflowError("Python int too large to convert to C long")
    return b


def _int_base(base):
    b = _c_long(base)
    if b != 0 and not 2 <= b <= 36:
        raise ValueError("base (=%d) must be 0 or between 2 and 36" % b)
    return b


def _integer_from_str(s, base):
    """A string as Sage reads an integer: its underscores removed first, then
    spaces anywhere ignored, ASCII digits only, one sign; in base 0 a 0x, 0o
    or 0b prefix sets the base (else decimal, leading zeros included: '010'
    is 10); in an explicit base no prefix. The prefix is written without a
    space inside, and digits follow it: '0 x 4', '0x+4' and '0x0x4' are
    refused."""
    import re
    s = s.replace("_", "")
    t = "".join(s.split())
    m = re.fullmatch(r"([+-]?)0([xXoObB])(.*)", t) if base in (0, 2, 8, 16) else None
    if m is not None:
        b = {"x": 16, "o": 8, "b": 2}[m.group(2).lower()]
        if base == 0:
            written = re.match(r"\s*(?:[+-]\s*)?0[xXoObB]", s) and re.fullmatch(r"(?!0%s)[0-9a-z]+" % "xob"[(16, 8, 2).index(b)], m.group(3).lower())
            t, base = m.group(1) + m.group(3) if written else None, b
        elif base == b:
            t = None  # (Integer('0xff', 16) is refused: int() would accept it)
    if t is not None and t.isascii() and re.fullmatch(r"[+-]?[0-9A-Za-z]+", t):
        try:
            return int(t, base or 10)
        except ValueError:
            pass
    raise TypeError("unable to convert %s to an integer" % _str_preview(s))


def _integral_real(x):
    """A real number (a float, RDF or RR element) as an int, as Sage
    converts it to ZZ: exactly when it is integral, else TypeError (for an
    infinity or a NaN too in RR; a float's are Python's OverflowError and
    ValueError, as in Sage)."""
    if _real_kind(x) == "rr":
        try:
            r = _real_qq(x)
        except ValueError:
            r = None
        if r is None or r.denominator != 1:
            raise TypeError("Attempt to coerce non-integral RealNumber to Integer")
        return int(r.numerator)
    # (the double itself: a subclass's __float__ is not consulted, the correctness review's
    # CORR-28E-1)
    f = float.__float__(x)
    # __int__ is called once, as Sage does, and its answer must be the
    # double's own integral value (the correctness review's CORR-28E-1)
    n = int(x)
    if not (_math.isfinite(f) and f.is_integer()) or n != int(f):
        raise TypeError("cannot convert non-integral float to integer")
    return n


def _QQ(x, d=None):
    """_QQ(2, 3) is 2/3 (internal; the user's QQ(x, base) is _QQ_call), or
    QQ("2/3") or QQ(0.75).  A real number (a float, RDF or RR
    element) becomes the simplest rational that rounds to it, an integral
    one itself, as in Sage: QQ(0.1) is 1/10, not the double's exact value
    3602879701896397/36028797018963968 (that is x.exact_rational())."""
    if d is None and _real_kind(x) is not None:
        return _simplest_rational(x, "QQ of a real number", literal=True)
    return _QQ_exact(x, d)


def _qq_base(b):
    """A base for QQ(x, base) as Sage checks one: an integer (None or a string
    is a TypeError), a C unsigned int (negative or past 2^32 an
    OverflowError)."""
    if b is None or isinstance(b, (str, bytes)):
        raise TypeError("an integer is required")
    v = _int_value(b)
    if v < 0:
        raise OverflowError("can't convert negative value to unsigned int")
    if v >= 2 ** 64:
        raise OverflowError("Python int too large to convert to C unsigned long")
    if v >= 2 ** 32:
        raise OverflowError("value too large to convert to unsigned int")
    return v


def _QQ_call(x=0, *base):
    """QQ(x) and QQ(x, base), as Sage converts: the base reads a string
    (QQ('12', 5) is 7); after another x it is not a denominator (it was:
    QQ(QQ('1/2'), 2) was 1/4, audit B1910). A rational, None or a real
    number with base 0 converts as without it (QQ(1/2, 2) is 1/2, QQ(0.5,
    0) is 1/2); an integer with a base is not implemented in Sage either;
    a real number in a base other than 0 is read from its digits in that
    base in Sage, not implemented here.  A NumPy float other than float64
    converts from its printed value, as in Sage: QQ(np.float32('0.1')) is
    1/10, not the float32's own 13421773/134217728.

    EXAMPLES::

        sage: QQ(1/2, 2), QQ(0.5, 0), QQ('10', base=2), QQ((2, 3))
        (1/2, 1/2, 2, 2/3)
        sage: QQ(2, 3)  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: QQ(x, base) for an integer x is not implemented, as in Sage: QQ((x, d)) is x/d
        sage: QQ(0.25, 5)  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: QQ(x, base) for a real number x and a base other than 0 is not implemented: Sage reads x's digits in that base
    """
    if len(base) > 1:
        return _QQ(x, *base)  # (Python's TypeError for the count)
    tn = type(x).__name__
    if type(x).__module__ == "numpy" and tn != "float64" and (
            _parents._numpy_kind(type(x)) == "float" or "longdouble" in tn or "float128" in tn or "float96" in tn):
        # (Sage reads a float32 or a longdouble from its printed digits: the
        # double nearest them, then as a float; np.float32(1/3) prints
        # 0.33333334, np.longdouble('0.1') 0.1 (Codex's review of #12814))
        x = float(str(x))
    if not base:
        return _QQ(x)
    b = base[0]
    if not isinstance(x, (str, bytes)):
        # (the base is checked as Sage checks it, a C unsigned int, also
        # where it is then unused: QQ(1/2, '2') is a TypeError and QQ(1/2,
        # -2) an OverflowError (Codex's review of #12814))
        _qq_base(b)
    if isinstance(x, (str, bytes, tuple, list)):
        if b is None:
            raise TypeError("an integer is required")
        return _QQ_exact(x, b)
    if x is None:
        return _QQ(0)
    if type(x) is int or tn == "Integer" or (type(x).__module__ == "numpy" and _parents._numpy_kind(type(x)) == "int"):
        raise NotImplementedError("QQ(x, base) for an integer x is not implemented, as in Sage: QQ((x, d)) is x/d")
    if isinstance(x, int):
        # (a subclass of int converts by its value, as Sage: QQ(J(2), 2) is 2)
        return _QQ(int.__int__(x))
    if isinstance(x, _Fraction):
        return _QQ(x)
    if _real_kind(x) is not None:
        if _int_value(b) == 0:
            return _QQ(x)
        raise NotImplementedError("QQ(x, base) for a real number x and a base other than 0 is not implemented: Sage reads x's digits in that base")
    if isinstance(x, complex) or tn in ("ComplexNumber", "ComplexDoubleElement") or (
            type(x).__module__ == "numpy" and _parents._numpy_kind(type(x)) in ("bool", "complex")):
        # (Sage's TypeError, as without a base)
        raise TypeError("unable to convert %r to a rational" % (x,))
    raise NotImplementedError("QQ(x, base) for %s is not implemented" % type(x).__name__)


def _QQ_exact(x, d=None):
    """The exact rational x (or x/d); a real number's exact binary value
    (examples of strings in QQ's documentation)."""
    if isinstance(x, (tuple, list)):
        # (a numerator and a denominator, QQ((1, 2)), as Rational((1, 2)) and
        # as Sage's, its second argument unused; a list or another length a
        # TypeError: it was Fraction((1, 2)), a TypeError)
        return _q(Rational(x))
    if isinstance(x, (str, bytes)):
        # (QQ(s) and QQ(s, base) read a string as Rational(s, base) does, as
        # in Sage: GMP's rule; it was Fraction(s), which took '0.5' and gave
        # QQ('3', 4) as 3/4)
        n, dd = _rational_from_str(x, 0 if d is None else d)
        return _q(_Fraction(n, dd))
    if d is not None and d == 0:
        raise ZeroDivisionError("rational division by zero")
    if d is None and x is None:
        # (QQ(None) is 0, as in Sage)
        x = 0
    if d is None and type(x).__module__ == "numpy" and _parents._numpy_kind(type(x)) == "bool":
        raise TypeError("unable to convert %r to a rational" % (x,))
    if d is None and hasattr(x, "_rational_"):
        x = x._rational_()
    try:
        f = _Fraction(x) if d is None else _Fraction(x, d)
    except ValueError:
        raise TypeError("unable to convert %r to a rational" % (x,))
    if type(f) is not _Fraction:
        f = _Fraction(f._numerator, f._denominator)
    return _q(f)


from _sage_lang import (RealNumber, ellipsis_range, ellipsis_iter, symbolic_expression,
                        SymbolicFunction, _install_int_methods, _CallableInt, _ints_apart)


from _sage_lang import _RealField, _RealBig
RR = _RealField()

from _sage_lang import proof
__all__.append("proof")


def numerator(x):
    """The numerator of x.

    EXAMPLES::

        sage: numerator(6/4), numerator(5)
        (3, 5)
    """
    r = x.numerator
    return r() if callable(r) else r


def denominator(x):
    """The denominator of x.

    EXAMPLES::

        sage: denominator(6/4), denominator(5)
        (2, 1)
    """
    r = x.denominator
    return r() if callable(r) else r


def n(x, prec=None, digits=None, algorithm=None):
    """The numerical approximation of x: an element of RR, or of
    RealField(prec) / ComplexField(prec) for prec bits or digits decimal
    digits.

    For constant symbolic expressions built from supported ball operations,
    N certifies rounding in each component or raises if refinement fails.
    If any function lacks an enclosure (for example erf or zeta), N uses
    the original numerical evaluator for the entire expression. Its digits
    have no rounding guarantee.

    EXAMPLES::

        sage: n(pi)
        3.14159265358979
        sage: n(1/7, digits=20), n(10^30/7, digits=20), n(2/3, digits=3)
        (0.14285714285714285714, 1.4285714285714285714e29, 0.667)
        sage: n(pi, digits=5), N(pi, prec=100)
        (3.1416, 3.1415926535897932384626433833)
        sage: N(pi, digits=50)
        3.1415926535897932384626433832795028841971693993751
        sage: N(exp(I), 100)
        0.54030230586813971740093660744 + 0.84147098480789650665250232163*I
    """
    if prec is not None or digits is not None:
        import _sage_real
        # (the precision as given goes to N, which names it in a refusal:
        # 54.2 bits, not 54)
        q = _sage_real._asked_prec(prec, digits)
        # (converted once: an __int__ is called once, as in Sage)
        p = _sage_real._prec_int(q)
        q = _sage_real._Bits(p, q)
        if p != 53 or getattr(x, "_s", None) is None:
            if hasattr(x, "n") and not isinstance(x, (int, float, _Fraction)) and getattr(x, "_s", None) is None and not isinstance(x, (_sage_real.RealNumberMP, _sage_real.ComplexNumberMP)):
                try:
                    return x.n(prec=p)
                except TypeError:
                    pass
            return _sage_real.N(x, q)
    if hasattr(x, "n") and not isinstance(x, (int, float)):
        return x.n()
    return RR(x)


numerical_approx = n
N = n


# ------------------------------------------------------------------ primes

_SMALL = (2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97)


def _sprp(n, a):
    d, s = n - 1, 0
    while d % 2 == 0:
        d //= 2
        s += 1
    x = _pow(a, d, n)
    if x == 1 or x == n - 1:
        return True
    for _ in range(s - 1):
        x = x * x % n
        if x == n - 1:
            return True
    return False


def _lucas_prp(n):
    # Strong Lucas probable prime test with Selfridge's parameters.
    d = 5
    while True:
        j = _jacobi(d, n)
        if j == -1:
            break
        if j == 0 and abs(d) != n:
            return False
        d = -d - 2 if d > 0 else -d + 2
        if d == 13 and is_square(n):
            return False
    p, q = 1, (1 - d) // 4
    k, s = n + 1, 0
    while k % 2 == 0:
        k //= 2
        s += 1
    u, v, qk = 1, p, q
    for bit in bin(k)[3:]:
        u, v = u * v % n, (v * v - 2 * qk) % n
        qk = qk * qk % n
        if bit == "1":
            u, v = p * u + v, d * u + p * v
            if u % 2:
                u += n
            if v % 2:
                v += n
            u, v = (u // 2) % n, (v // 2) % n
            qk = qk * q % n
    if u == 0 or v == 0:
        return True
    for _ in range(s - 1):
        v = (v * v - 2 * qk) % n
        if v == 0:
            return True
        qk = qk * qk % n
    return False


def _jacobi(a, n):
    a %= n
    result = 1
    while a:
        while a % 2 == 0:
            a //= 2
            if n % 8 in (3, 5):
                result = -result
        a, n = n, a
        if a % 4 == 3 and n % 4 == 3:
            result = -result
        a %= n
    return result if n == 1 else 0


def _sage_ff_mod():
    import _sage_ff
    return _sage_ff


def _nf_element_is_prime(K, a):
    """Whether a number field element generates a prime ideal (Sage's NumberFieldElement.is_prime): 0, units and
    non-integral elements are not. A prime ideal's norm is p^f, so (a) is prime when |N(a)| is a prime p, and when
    |N(a)| = p^k only through a prime above p of residue degree k; where primes of smaller degree above p could
    also make up norm p^k, which needs the valuations of a, it is refused."""
    if a == 0 or not a.is_integral():
        return False
    K = getattr(a, "_K", K)  # (the field of an element of an order)
    N = abs(Integer(a.norm()))
    if N == 1:
        return False
    fs = list(factor(N))
    if len(fs) != 1:
        return False
    p, k = fs[0]
    if k == 1:
        return True
    degrees = [P.residue_class_degree() for P in K.primes_above(p)]
    if k not in degrees:
        return False
    # (can primes of degree below k, with repetition, make up degree k? then (a) may be their product)
    reach = {0}
    for _ in range(k):
        reach |= {r + d for r in reach for d in degrees if d < k and r + d <= k}
    if k in reach:
        raise NotImplementedError("is_prime of this number field element is not implemented in Sagebrush: its norm %s is also the norm of a product of primes above %s" % (N, p))
    return True


def _refuse_decimal(x):
    """A TypeError for a Decimal, which Sage does not take as a number."""
    if any(c.__module__ == "decimal" for c in type(x).__mro__):
        raise TypeError("unable to convert %r to an integer" % (x,))


def _integer_exactly(n):
    """n as a Python int when it is exactly an integer, else TypeError (as
    Sage's ZZ conversion): never truncated, so is_prime and factor never prove
    or factor a different number than they were given (a Decimal is a
    TypeError in Sage's is_prime and factor)."""
    if isinstance(n, int):
        return int(n)
    if hasattr(n, "parent") and not (isinstance(n, _Fraction) or _is_expression(n)):
        # (an element of another ring, a constant polynomial, a p-adic, a
        # residue class or a real or complex field's element (RR(12), a unit),
        # is never its integer representative: Sage asks the element's own
        # ring, which this path does not model)
        raise TypeError("unable to convert %r to an integer" % (n,))
    import decimal
    if isinstance(n, decimal.Decimal) or (isinstance(n, float) and not n.is_integer()):
        raise TypeError("unable to convert %r to an integer" % (n,))
    if isinstance(n, float):
        return int(n)
    if isinstance(n, _Fraction):
        # (a rational is an integer when its denominator is 1: factor(QQ(7)) is 7)
        if n.denominator != 1:
            raise TypeError("unable to convert %r to an integer" % (n,))
        return int(n.numerator)
    return int(ZZ(n))


def is_prime(n, proof=None):
    """Whether n is prime: proven below 3.3e24 (Miller-Rabin to the first 13
    prime bases is deterministic there), by BPSW above (no counterexample is
    known, but it is not a proof).  "Composite" is always proven.  With
    proof=True, a prime above 3.3e24 is proved by Pocklington's criterion
    when n - 1 factors far enough (_pocklington), and otherwise by Miller's
    test under GRH, proved (see _erh.ERH_THEOREM), which either proves it or
    raises a resource error.

    EXAMPLES::

        sage: is_prime(2), is_prime(91), is_prime(2^127 - 1)
        (True, False, True)
        sage: [p for p in range(30) if is_prime(p)]
        [2, 3, 5, 7, 11, 13, 17, 19, 23, 29]
        sage: ZZ(2^61 - 1).is_prime(proof=True), ZZ(2^127 - 3).is_prime(proof=True)
        (True, False)
        sage: ZZ(2^89 - 1).is_prime(proof=True), ZZ(2^127 - 1).is_prime(proof=True)
        (True, True)
        sage: factor(QQ(2^127 - 1)/2, proof=True)
        2^-1 * 170141183460469231731687303715884105727
        sage: ZZ(2722258935367507707706996859454145693607).is_prime(proof=True)  # 2 q + 1, q a 131-bit prime proved in turn
        True
        sage: ZZ(46111359278910368495062042946635121401).is_prime(proof=True)  # no witness needed for 2: (n - 1)/8 is enough
        True
        sage: import sage_all  # sagebrush only
        sage: n = 1296005097246682578520326409  # a Carmichael number (6k+1)(12k+1)(18k+1), k = 100000131
        sage: sage_all._pocklington(n) is None  # sagebrush only: its n - 1 factors in full, no a passes the gcd condition
        True
        sage: from decimal import Decimal
        sage: is_prime(Decimal("618970019642690137449562111.5"))
        Traceback (most recent call last):
        ...
        TypeError: unable to coerce <class 'decimal.Decimal'> to an integer
        sage: class Measurement(Decimal): pass
        sage: is_prime(Measurement("618970019642690137449562111.5"), proof=True)
        Traceback (most recent call last):
        ...
        TypeError: unable to coerce <class 'decimal.Decimal'> to an integer
        sage: n = 174 * next_prime(2^100) * next_prime(2^101) + 1; is_prime(n)
        True
        sage: is_prime(n, proof=True)  # Pocklington can't (n - 1 = 174 p q); Miller's test under GRH does
        True
    """
    if any(c.__name__ == "Decimal" and c.__module__ in ("decimal", "_decimal", "_pydecimal") for c in type(n).__mro__):
        # (Sage's: a Decimal, or an instance of a subclass, is no integer,
        # integral or not; int() would truncate one)
        raise TypeError("unable to coerce <class 'decimal.Decimal'> to an integer")
    if isinstance(n, _Fraction):
        import warnings
        warnings.warn("Testing primality in Rational Field, which is a field, hence the result will always be False. To test whether n is a prime integer, use is_prime(ZZ(n)) or ZZ(n).is_prime(). Using n.is_prime() instead will silence this warning.", UserWarning)
        return False
    if not isinstance(n, int) and hasattr(n, "parent"):
        ring = n.parent()
        if type(ring).__module__ == "_sage_nf":
            # (a number field's element is prime when its ideal in the maximal order is a prime ideal, as Sage's
            # NumberFieldElement.is_prime: 0, units and non-integral elements are not)
            return _nf_element_is_prime(ring, n)
        # (an expression is tested by the integer it is: is_prime(SR(7)) is True, though SR is a field)
        if not (_is_expression(n) and ring is _ex().SR) and (getattr(ring, "_is_generic_field", False) or getattr(ring, "is_field", lambda: False)()):
            import warnings
            warnings.warn("Testing primality in %s, which is a field, hence the result will always be False. Using n.is_prime() instead will silence this warning." % ring, UserWarning)
            return False
    n = _integer_exactly(n)
    if n < 2:
        return False
    for p in _SMALL:
        if n % p == 0:
            return n == p
    if n < 10201:
        return True
    if n < 3317044064679887385961981:
        return all(_sprp(n, a) for a in (2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41) if a < n)
    if not (_sprp(n, 2) and _lucas_prp(n)):
        return False
    if proof:
        # (Pocklington's criterion first: unconditional, and fast when n - 1 factors far enough; otherwise
        # Miller's test under GRH, the engine's, which proves the prime or raises a resource error)
        r = _pocklington(n)
        if r is not None:
            return r
        from _sagebrush_lib._engine import call
        return call("is_prime_proven", n=hex(n)[2:])
    return True


# (the cofactor of n - 1, past the primes below 2^16, that _pocklington factors in full: 192 bits take about a second)
_POCKLINGTON_FACTOR_BITS = 192


def _pocklington(n):
    """A primality proof of n (above 3.3e24, passing BPSW) by Pocklington's
    criterion (H. C. Pocklington, 1914; Brillhart, Lehmer
    and Selfridge, Math. Comp. 29 (1975) 620-647, Theorem 4): if F divides
    n - 1, F^2 > n, and for each prime q dividing F some a has a^(n-1) = 1 and
    gcd(a^((n-1)/q) - 1, n) = 1 (mod n), then n is prime.  F is n - 1's part
    over the primes below 2^16, times its cofactor's prime factors when the
    cofactor has at most _POCKLINGTON_FACTOR_BITS bits (or is a probable
    prime), each of them proved in turn; the criterion is applied to the part
    of F whose primes have a witness among the primes below 100, largest
    first.  True: proved prime; False: a witness a^(n-1) != 1 shows n
    composite; None: n - 1 did not factor far enough, or no witnesses were
    found for enough of it."""
    m = n - 1
    # (F's primes, each with its exponent in F)
    F, R, qs = 1, m, {}
    for p in prime_range(1 << 16):
        if R % p == 0:
            e = 0
            while R % p == 0:
                R //= p
                e += 1
            qs[p] = e
            F *= p ** e
    if R > 1 and F * F <= n:
        if R.bit_length() <= _POCKLINGTON_FACTOR_BITS:
            parts = [int(q) for q, _ in factor(R, proof=False)]
        else:
            parts = [R] if is_prime(R, proof=False) else []
        for q in parts:
            try:
                proved = is_prime(q, proof=True)
            except NotImplementedError:
                proved = False
            if proved:
                # (the exponent by division, not as the factorization reports it)
                e = 0
                while R % q == 0:
                    R //= q
                    e += 1
                qs[q] = e
                F *= q ** e
    if F * F <= n:
        return None
    # (a witness for each prime of F, largest first; only the primes whose
    # witnesses were found count, and enough of them for G^2 > n prove n)
    G = 1
    for q in sorted(qs, reverse=True):
        for a in _SMALL:
            if _pow(a, m, n) != 1:
                return False
            if _math.gcd(_pow(a, m // q, n) - 1, n) == 1:
                G *= q ** qs[q]
                break
        if G * G > n:
            return True
    return None


def _zz_arg(n):
    """n as an int by Sage's conversion ZZ(n), which refuses 7/2 and 7.5 (int() truncated them:
    next_prime(7/2) was next_prime(3))."""
    return int(n) if isinstance(n, int) else int(ZZ(n))


def _the_integer(n):
    """n as a Python int when n is exactly one integer, for next_prime,
    previous_prime, factorial and valuation: Integer(n)'s conversion and its
    errors, less the cases where that one guesses.

    EXAMPLES::

        sage: from sage_all import _the_integer  # sagebrush only
        sage: _the_integer(6/2), _the_integer(RIF(3)), _the_integer(Mod(12, 7))  # sagebrush only
        (3, 3, 5)
        sage: _the_integer(SR(12.0))  # sagebrush only
        12
    """
    if type(n) is int:
        return n
    kind = type(n).__name__
    if type(n).__module__ == "numpy":
        # (its integers have a fixed width: they go on as int; of the others Sage takes float64 and str_)
        # (np.integer, not the name of the type: longlong is one; timedelta64 has no __index__)
        if isinstance(n, __import__("numpy").integer) and hasattr(n, "__index__"):
            return int.__index__(n) if isinstance(n, int) else int(n)
        if kind not in ("float64", "str_"):
            raise TypeError("unable to coerce %s to an integer" % type(n))
    if kind == "pAdicCappedRelativeElement":
        # (known to finitely many digits only: no integer is singled out)
        raise TypeError("a p-adic number is not exactly an integer")
    if kind == "RealIntervalElement":
        if n._lo != n._hi or type(n._lo) is float or n._lo.denominator != 1:
            raise ValueError("unable to convert interval %s to an integer" % n)
        return int(n._lo)
    if kind == "_TowerPolynomial" and n.degree() <= 0:
        return _the_integer(n.constant_coefficient())
    if kind == "FiniteFieldElement":
        f = n.polynomial()
        if f.degree() > 0:
            raise TypeError("not in prime subfield")
        return int(f.constant_coefficient())
    if n is None or isinstance(n, (list, tuple)) or type(n).__module__ in ("decimal", "_decimal", "_pydecimal", "fractions"):
        # (Integer(None) is 0 and Integer([1, 2]) reads digits: neither is an argument that is an integer)
        raise TypeError("unable to coerce %s to an integer" % type(n))
    if _is_expression(n):
        from _sage_expr import _py_number
        v = _py_number(n._s)
        if _real_kind(v):
            # (a float given as such, SR(12.0): Integer(n) refuses it with the constants that only evaluate to one)
            return int(ZZ(v))
    return int(ZZ(n))


def next_prime(n, proof=None):
    """The least prime greater than n, as is_prime finds it: proved below
    3.3e24, by BPSW above; with proof=True, proved there too (which is slow
    from about 80 digits on).  Unlike Sage, proof.arithmetic() does not count.

    EXAMPLES::

        sage: next_prime(7), next_prime(-3), next_prime(90/3)
        (11, 2, 31)
        sage: next_prime(2^127), next_prime(10^40, proof=True) - 10^40
        (170141183460469231731687303715884105757, 121)
        sage: next_prime(7/2)
        Traceback (most recent call last):
        ...
        TypeError: no conversion of this rational to integer
    """
    n = _the_integer(n)
    return Integer(2 if n < 2 else _prime_from(n + 1 | 1, 2, proof))


def previous_prime(n, proof=None):
    """The greatest prime less than n; proof as in next_prime (Sage's function
    has no such keyword and always proves).

    EXAMPLES::

        sage: previous_prime(7), previous_prime(3), previous_prime(100.0)
        (5, 2, 97)
        sage: previous_prime(10^40, proof=True) == previous_prime(10^40)  # sagebrush only
        True
        sage: previous_prime(2)
        Traceback (most recent call last):
        ...
        ValueError: no previous prime
    """
    n = _the_integer(n)
    if n <= 2:
        raise ValueError("no previous prime")
    return Integer(2 if n == 3 else _prime_from(n - 2 | 1, -2, proof))


def _prime_from(c, step, proof):
    """The first prime among the odd numbers c, c + step, ... (c >= 3)."""
    while True:
        # (most candidates fall here, far cheaper than a call of is_prime)
        for p in (3, 5, 7, 11, 13):
            if c % p == 0:
                if c == p:
                    return c
                break
        else:
            # (the proof only for a number that passed the quick test: it is far dearer)
            if is_prime(c) and (not proof or is_prime(c, proof=True)):
                return c
        c += step


def _nearest_bound(x):
    """The integer nearest to x, a half to the even one: a bound of prime_range that needn't be an integer itself."""
    if isinstance(x, int) or isinstance(x, _Fraction) and x.denominator == 1:
        return int(x)
    if isinstance(x, str):
        return int(ZZ(x))  # (a string is an integer's: a TypeError for "7/2")
    try:
        f = float(x)
    except (TypeError, ValueError, AttributeError, NotImplementedError):
        return int(x)  # (a residue, a complex number that is real, ...; a TypeError for another)
    return round(f)


def prime_range(start, stop=None):
    """The primes p with start <= p < stop (or 2 <= p < start).

    EXAMPLES::

        sage: prime_range(20)
        [2, 3, 5, 7, 11, 13, 17, 19]
        sage: prime_range(100, 130)
        [101, 103, 107, 109, 113, 127]

    The bounds need not be integers::

        sage: prime_range(7/2, 11.5), prime_range(2, 11/2)
        ([5, 7, 11], [2, 3, 5])

    A bound that is a real number is rounded to the nearest integer first (a half to the even one): 3.1 is 3, and
    3.5 is 4::

        sage: prime_range(3.1), prime_range(3.5), prime_range(3.1, 6), prime_range(3.5, 11)
        ([2], [2, 3], [3, 5], [5, 7])
    """
    if stop is None:
        start, stop = 2, start
    start, stop = max(_nearest_bound(start), 2), _nearest_bound(stop)
    if stop <= start:
        return []
    _admit_prime_sieve(start, stop, "prime_range")
    # (segmented: the primes up to the square root of stop, then the window
    # [start, stop) alone, so that a narrow window near 10^12 is cheap)
    root = _math.isqrt(stop - 1)
    small = bytearray([1]) * (root + 1)
    small[0:2] = b"\x00\x00"
    for p in range(2, _math.isqrt(root) + 1):
        if small[p]:
            small[p * p::p] = bytes(len(range(p * p, root + 1, p)))
    keep = bytearray([1]) * (stop - start)
    for p in range(2, root + 1):
        if small[p]:
            first = max(p * p, -(-start // p) * p) - start
            if first < stop - start:
                keep[first::p] = bytes(len(range(first, stop - start, p)))
    return [Integer(start + i) for i, v in enumerate(keep) if v]


def prime_powers(start, stop=None):
    """The prime powers q = p^k (k >= 1) with start <= q < stop, or with
    q < start when there is one argument; 1 is not one.

    EXAMPLES::

        sage: prime_powers(20)
        [2, 3, 4, 5, 7, 8, 9, 11, 13, 16, 17, 19]
        sage: prime_powers(8, 30)
        [8, 9, 11, 13, 16, 17, 19, 23, 25, 27, 29]
    """
    if stop is None:
        start, stop = None, start
    if stop is None:
        return []
    # (both bounds as Sage reads them: integers, by ZZ, with its errors)
    start = 0 if start is None else int(ZZ(start))
    stop = int(ZZ(stop))
    lo = max(start, 2)
    if stop <= lo:
        return []
    # the primes in the window (prime_range's segmented sieve and its
    # admission), then the higher powers of the primes up to the square root
    out = prime_range(lo, stop)
    for p in prime_range(_math.isqrt(stop - 1) + 1):
        q = p * p
        while q < stop:
            if q >= lo:
                out.append(q)
            q *= p
    out.sort()
    return [ZZ(q) for q in out]

# A prime sieve takes at most this share of the heap: its cells (the window
# and the primes up to the square root of its end, a byte each) and its
# result together are admitted before anything is made (HARD-3BE-1)
_PRIME_HEAP_SHARE = 16


def _prime_cells():
    # (pyjs: its heap limit; CPython: the machine's total; _capacity, D0)
    import _capacity
    return _capacity.heap_figure() // _PRIME_HEAP_SHARE


def _prime_sieve_admits(start, stop):
    """Whether a sieve of the integers in [start, stop) is admitted."""
    return (stop - start) + _math.isqrt(max(stop - 1, 0)) <= _prime_cells()


def _admit_prime_sieve(start, stop, name):
    if not _prime_sieve_admits(start, stop):
        import _capacity
        cap = _prime_cells()
        e = MemoryError("%s over [%d, %d) is not supported in Sagebrush: at most %d integers, with the square root "
                        "of the end, fit its heap" % (name, start, stop, cap))
        # (the enforced cap, a byte a cell, and the need; the memory
        # observed free, which decided nothing: D0)
        e.need_bytes, e.limit_bytes, e.capacity = (stop - start) + _math.isqrt(max(stop - 1, 0)), cap, _capacity.capacity()
        raise e


def _nth_prime_bound(k):
    """An upper bound for the k-th prime (Rosser: k (log k + log log k)
    for k >= 6)."""
    if k < 6:
        return 13
    return int(k * (_math.log(k) + _math.log(_math.log(k)))) + 1


def primes(*args, **kwds):
    """Iterate over the primes in [start, stop).

    ``primes()`` is empty. Both ``primes(n)`` and ``primes(n, None)`` give
    the primes below n. The third argument is step: the primes among
    start, start + step, ... before stop (a negative step counts down; a
    bool there is read as proof, as Sage does).
    Only a keyword ``start`` with ``stop`` omitted (even an explicit None
    counts as supplied) requests an endless iterator, starting at start.
    (Sage 10.10 reads ``primes(start=25)`` as the primes below 25 and so
    yields 2, 3, 5, ...; sagebrush gives 29, 31, ....)

    EXAMPLES::

        sage: list(primes(10, 40))
        [11, 13, 17, 19, 23, 29, 31, 37]
        sage: list(primes(10)), list(primes(stop=10)), list(primes(start=5, stop=10))
        ([2, 3, 5, 7], [2, 3, 5, 7], [5, 7])
        sage: list(primes(5, 25, 3)), list(primes(17, 2, -3)), list(primes(2, 11, False))
        ([5, 11, 17, 23], [17, 11, 5], [2, 3, 5, 7])
        sage: it = primes(start=25)  # sagebrush only
        sage: [next(it) for _ in range(5)]  # sagebrush only
        [29, 31, 37, 41, 43]
        sage: next(primes(start=5))  # sagebrush only
        5
    """
    # Preserve the distinction between an omitted stop and explicit None.
    # Let ordinary argument binding reject duplicate and unknown arguments.
    if "start" in kwds and "stop" not in kwds:
        kwds["stop"] = _ex().infinity
    return _prime_iterator(*args, **kwds)


def _prime_iterator(start=2, stop=None, step=None, *, proof=None):
    if isinstance(step, bool):
        # (a bool in step's place is a proof flag, as Sage reads it)
        proof, step = step, None
    if stop is None:
        start, stop = 2, ZZ(start)
    elif _is_expression(stop) and stop is _ex().infinity:
        stop = None
    else:
        stop = ZZ(stop)
    start = ZZ(start)
    if step is None or isinstance(step, bool):
        step = 1
    if not isinstance(step, int):
        raise TypeError("step must be an integer or None")
    if step == 0:
        raise ValueError("step must not be zero")
    if step < 0:
        stop = 1 if stop is None else max(1, stop)
        for p in range(start, stop, step):
            if is_prime(p, proof=proof):
                yield Integer(p)
        return
    if start < 2:
        start += ((2-start + step-1) // step) * step
    # With a common factor only that factor itself could be prime.
    g = _math.gcd(start, step)
    if g > 1:
        if start == g and (stop is None or start < stop) and is_prime(g, proof=proof):
            yield Integer(g)
        return
    if start == 2 and (stop is None or stop > 2):
        yield Integer(2)
        start += step
    if step % 2:
        if start % 2 == 0:
            start += step
        step *= 2
    while stop is None or start < stop:
        if is_prime(start, proof=proof):
            yield Integer(start)
        start += step


def primes_first_n(k):
    """The first k primes.

    EXAMPLES::

        sage: primes_first_n(10)
        [2, 3, 5, 7, 11, 13, 17, 19, 23, 29]
    """
    k = int(k)
    if k < 1:
        return []
    bound = _nth_prime_bound(k)
    _admit_prime_sieve(2, bound + 1, "primes_first_n")
    return prime_range(bound + 1)[:k]


def nth_prime(k):
    """The k-th prime.

    EXAMPLES::

        sage: nth_prime(1), nth_prime(100), nth_prime(10000)
        (2, 541, 104729)
    """
    if k < 1:
        raise ValueError("n must be positive")
    bound = _nth_prime_bound(int(k))
    _admit_prime_sieve(2, bound + 1, "nth_prime")
    return prime_range(bound + 1)[int(k) - 1]


def prime_divisors(n):
    """The primes dividing n, in increasing order (Sage's prime_divisors; prime_factors is the same).

    EXAMPLES::

        sage: prime_divisors(360), prime_factors(-12), prime_factors(1)
        ([2, 3, 5], [2, 3], [])
    """
    if _residue(n):
        return list(_residues().residue_factor(n))
    if _inexact_number(n):
        return [q for q, _ in factor(n)]  # (a unit's: none)
    if type(n).__name__ == "NumberFieldElement":
        return _element_order([p for p, _ in n._prime_powers()])
    if type(n).__name__ in ("AlgebraicReal", "AlgebraicNumber") and n:
        return []  # (a unit of its field)
    n = abs(Integer(n))
    return [] if n == 1 else [Integer(q) for q, _ in factor(n)]


prime_factors = prime_divisors


def _element_order(xs):
    """Elements of a number field in the order of a quadratic field or of a field in RR; those of another field, which
    have none, as they stand."""
    import _sage_nf
    if len(xs) < 2 or not (xs[0].parent().degree() == 2 or _sage_nf._more()._nf_real(xs[0].parent())):
        return xs
    return sorted(xs, key=_cmp_to_key(lambda x, y: -1 if x < y else int(x != y)))


def _scalar_cmp_left(a, b):
    """Compare a scalar on the left of a number field or p-adic element.
    Return None for ordinary reflected dispatch."""
    nf = _sys_limit.modules.get("_sage_nf")
    if nf is not None and isinstance(b, nf.NumberFieldElement):
        return b._cmp_scalar_left(a)
    m = _sys_limit.modules.get("_sage_padic")
    if m is not None and type(b) is m.pAdicCappedRelativeElement:
        return b._cmp_scalar_left(a)
    return None


def _scalar_rational_cmp(name, op):
    # a rational on the left of a p-adic comparison: Sage answers by the
    # operand order at unequal precisions, so the p-adic is asked with the
    # rational first (in pyjs an Integer is Python's int, and stays
    # reflected until it is a type of its own: design/integer.md, M1b;
    # CPython's Integer asks the same way, _sage_lang)
    base = getattr(Rational, name)

    def f(self, b):
        if type(self) is Rational:
            if type(b) is Rational:
                return op(self._numerator * b._denominator, self._denominator * b._numerator)
            if type(b) is int or type(b) is bool:
                return op(self._numerator, self._denominator * b)
        if isinstance(b, _FactorizationOrder):
            return NotImplemented
        if (type(b).__name__.startswith("IntegerMod") or type(b).__name__ in ("FiniteFieldElement", "Polynomial_ff")) and _parents._characteristic(b):
            from _sage_order import incompatible
            return incompatible(self, b, op)
        c = _scalar_cmp_left(self, b)
        if c is not None:
            return op(c, 0)
        return base(self, b)
    f.__name__ = name
    return f


import operator as _op_cmp
for _n, _o in (("__lt__", _op_cmp.lt), ("__le__", _op_cmp.le), ("__gt__", _op_cmp.gt), ("__ge__", _op_cmp.ge)):
    setattr(Rational, _n, _scalar_rational_cmp(_n, _o))
del _n, _o

class Primes:
    """The set of all prime numbers, in order (Sage's Primes()): sliceable, iterable, `in`.

    EXAMPLES::

        sage: P = Primes(); P
        Set of all prime numbers: 2, 3, 5, 7, ...
        sage: P[0:10], P[3], 7 in P, 8 in P, P.next(10), P.unrank(0)
        ([2, 3, 5, 7, 11, 13, 17, 19, 23, 29], 7, True, False, 11, 2)
    """

    def __init__(self, proof=True):
        pass

    def __repr__(self):
        return "Set of all prime numbers: 2, 3, 5, 7, ..."

    def __contains__(self, n):
        """Whether n equals a prime number, of whatever kind n is.

        EXAMPLES::

            sage: 6/3 in Primes(), 7.0 in Primes(), 7.5 in Primes(), -7 in Primes()
            (True, True, False, False)
        """
        try:
            k = Integer(n)
            return bool(k == n) and is_prime(k)
        except (TypeError, ValueError, OverflowError):
            return False

    def __iter__(self):
        p = Integer(2)
        while True:
            yield p
            p = next_prime(p)

    def is_finite(self):
        return False

    def cardinality(self):
        return _ex().Infinity

    def __getitem__(self, i):
        if isinstance(i, slice):
            start, stop = i.start or 0, i.stop
            if stop is None or start < 0 or stop < 0:
                raise NotImplementedError("cannot list an infinite set")
            indices = range(start, stop, 1 if i.step is None else i.step)
            if not indices:
                return []
            primes = primes_first_n(max(indices[0], indices[-1]) + 1)
            return [Integer(primes[j]) for j in indices]
        i = ZZ(i)
        if i < 0:
            raise ValueError("infinite list")
        return Integer(nth_prime(int(i) + 1))

    def unrank(self, i):
        return self[i]

    def next(self, n):
        return Integer(next_prime(n))

    def first(self):
        return Integer(2)

    def an_element(self):
        return Integer(43)

    def is_empty(self):
        return False

    def _set_operation(name):
        def f(self, other):
            import _sage_combinat as c
            return c._infinite_op(getattr(c, name), self, other)
        return f

    union = __or__ = __add__ = _set_operation("_SetUnion")
    intersection = __and__ = _set_operation("_SetIntersection")
    difference = __sub__ = _set_operation("_SetDifference")
    symmetric_difference = __xor__ = _set_operation("_SetSymmetricDifference")
    del _set_operation

    def __eq__(self, other):
        return isinstance(other, Primes)

    def __hash__(self):
        return hash("Primes")


def prime_pi(x):
    """The number of primes <= x.

    EXAMPLES::

        sage: prime_pi(100), prime_pi(10^6)
        (25, 78498)
        sage: prime_pi(10^12)
        37607912018
        sage: [prime_pi(n) for n in (0, 1, 2, 999, 1000, 1001, 7919, 7920, 1000.5)]
        [0, 0, 1, 168, 168, 168, 1000, 1000, 168]
        sage: prime_pi(10^14)  # long time
        3204941750802
    """
    if _residue(x):
        raise TypeError("cannot coerce arguments: positive characteristic not allowed in symbolic computations")
    n = int(x)
    # (from _PRIME_PI_ENGINE_MIN to 10^16: engine/primes prime_pi.rs, the
    # Meissel-Lehmer-Lagarias-Miller-Odlyzko count, polling Stop, when its
    # sieve and tables fit the prime sieve's share of the heap; otherwise,
    # below, and past its range, the sieve, with its own admission: the
    # route never refuses what the sieve answers)
    if _PRIME_PI_ENGINE_MIN <= n <= _PRIME_PI_ENGINE_MAX and _prime_pi_engine_bytes(n) <= _prime_cells():
        from _sagebrush_lib._engine import call
        return int(call("prime_pi", x=str(n)))
    return len(prime_range(n + 1))


# (prime_pi's engine range: from 1000, where the engine is already 2.5x the
# sieve (audit engine-bypass-A #3), to the engine's 10^16)
_PRIME_PI_ENGINE_MIN, _PRIME_PI_ENGINE_MAX = 1000, 10**16


def _prime_pi_engine_bytes(n):
    """An upper bound for the memory engine/primes prime_pi(n) holds: the
    sieve (a bit per odd number) and the u32 primes up to m = max(sqrt n, y)
    (at most 1.26 m / log m of them, Rosser and Schoenfeld), the Moebius and
    least-prime-factor tables up to y (5 bytes each), and a segment, with
    y = alpha n^(1/3) as prime_pi.rs chooses it."""
    r = _math.isqrt(n)
    c = round(n ** (1 / 3))
    while c ** 3 > n:
        c -= 1
    while (c + 1) ** 3 <= n:
        c += 1
    alpha = max(_math.log10(n) ** 2 / 24, 1.0)
    y = min(max(int(alpha * c), c), r)
    m = max(r, y)
    return m // 16 + 4 * (int(1.26 * m / _math.log(m)) + 1) + 5 * (y + 1) + (1 << 21)


# (Sage's prime_pi.plot, from a lazy module)
prime_pi.plot = _LazyImport("_sage_numfun", "prime_pi_plot", {})


# ------------------------------------------------------------------ factoring

def _rho(n):
    # Pollard rho, Brent's variant: a nontrivial factor of composite odd n.
    c = 1
    while True:
        y, r, q, g = 2, 1, 1, 1
        f = lambda x: (x * x + c) % n
        while g == 1:
            x = y
            for _ in range(r):
                y = f(y)
            k = 0
            while k < r and g == 1:
                ys = y
                for _ in range(min(128, r - k)):
                    y = f(y)
                    q = q * abs(x - y) % n
                g = _math.gcd(q, n)
                k += 128
            r *= 2
        if g == n:
            g = 1
            while g == 1:
                ys = f(ys)
                g = _math.gcd(abs(x - ys), n)
        if g != n:
            return g
        c += 1


def _factor_into(n, out):
    if n == 1:
        return
    if is_prime(n):
        out[n] = out.get(n, 0) + 1
        return
    d = _rho(n)
    _factor_into(d, out)
    _factor_into(n // d, out)


def _is_real_number(p):
    """Whether p is a real number (of ZZ, QQ, RR or RDF)."""
    return isinstance(p, (int, float, _Fraction)) or type(p).__name__ == "RealNumberMP"


class Factorization(_FactorizationOrder, list):
    """Prime powers in increasing prime order, with signed exponents.

    EXAMPLES::

        sage: factor(-9/10)
        -1 * 2^-1 * 3^2 * 5^-1
        sage: factor(-9/10).value()
        -9/10
    """
    def __init__(self, pairs, unit=1, sort=True):
        pairs = list(pairs)
        scalar = all(isinstance(p, (int, _Fraction)) for p, e in pairs)
        self._set_powers(pairs, Integer(unit) if isinstance(unit, int) else unit, scalar, sort)


class IntegerFactorization(Factorization):
    """The integer case of Factorization, including the empty product."""
    _factor_type = "factorization_integer.IntegerFactorization"


def factor(n, proof=None, **kwds):
    """The prime factorization of a nonzero integer (or Rational), or of a
    polynomial.  Prime factors above 3.3e24 are primes by BPSW, not proven;
    with proof=True each must be proven (see is_prime).

    EXAMPLES::

        sage: factor(2^64 + 1)
        274177 * 67280421310721
        sage: factor(-360)
        -1 * 2^3 * 3^2 * 5
        sage: factor(2/15)
        2 * 3^-1 * 5^-1
        sage: factor(SR(15/2), proof=True)
        15/2
        sage: R.<x> = ZZ[]
        sage: factor(x^4 - 1)
        (x - 1) * (x + 1) * (x^2 + 1)

    With limit=L, only the primes up to L (and 2, 3 and 5) are divided out::

        sage: factor(-2 * 49 * 11, limit=2), factor(98, limit=7)
        (-1 * 2 * 539, 2 * 7^2)

    A nonzero element of a field, such as RR, is a unit: it has no prime
    factors, however integral its value (a Python float is taken in RDF)::

        sage: F = factor(12.0); F, list(F), F.unit()
        (12.0000000000000, [], 12.0000000000000)
        sage: factor(float(12)), factor(CC(1, 2)), factor(ZZ(12.0))
        (12.0, 1.00000000000000 + 2.00000000000000*I, 2^2 * 3)

    The agent API's call options (deadline=, work=, checkpoints) are refused
    before anything runs until this build has them
    (sagebrush.capabilities())::

        sage: factor(2^64 + 1, deadline=60)
        Traceback (most recent call last):
        ...
        TypeError: factor(): deadline= is not available in this build
    """
    limit = kwds.pop("limit", None)
    algorithm = kwds.pop("algorithm", None)
    if kwds:
        from _sagebrush_lib import records as _records
        _records.refuse_later_options("factor", kwds)
    if _residue(n) and limit is None:
        return _residues().residue_factor(n)
    if isinstance(n, int):
        if n == 0:
            raise ArithmeticError("factorization of 0 is not defined")
        if limit is not None:
            if algorithm is not None:
                raise ValueError("trial division will always be used when limit is provided")
            if isinstance(limit, str):
                raise TypeError("an integer is required")
            from _sage_nt_more import _factor_limit
            return _factor_limit(int(n), int(limit))  # (7/2 is 3, as Sage's)
        if algorithm not in (None, "pari", "flint", "kash", "magma", "qsieve", "ecm"):
            raise ValueError("algorithm is not known")
    elif limit is not None:
        raise TypeError("factor() got an unexpected keyword argument 'limit'")
    if not isinstance(n, int) and _inexact_number(n):
        if not hasattr(n, "parent"):
            from _sage_rdf import RDF, CDF
            n = CDF(complex(n)) if "complex" in type(n).__name__ else RDF(float(n))
        # (the integer algorithm's options are accepted and unused, as Sage's)
        return n.factor(**{k: v for k, v in kwds.items() if k not in ("algorithm", "int_", "verbose")})
    if (isinstance(n, _Polynomial) or _is_expression(n)) or (not isinstance(n, (int, _Fraction)) and hasattr(n, "factor")):
        F = n.factor()
        if proof and not _is_expression(F) and not isinstance(F, SymbolicFunction):
            # the integer factors (a polynomial's content, ...) proven prime
            for p, _ in F:
                if type(p) is _Polynomial and p.degree() == 0:
                    p = p[0]
                if isinstance(p, int) and not is_prime(p, proof=True):
                    raise RuntimeError("factor: %d was reported prime but is composite" % p)
        return F
    if isinstance(n, _Fraction) and n.denominator != 1:
        num, den = factor(n.numerator, proof=proof), factor(n.denominator, proof=proof)
        pairs = sorted(list(num) + [(p, -e) for p, e in den])
        return Factorization(pairs, num._unit)
    n = _integer_exactly(n)
    if n == 0:
        raise ArithmeticError("factorization of 0 is not defined")
    unit = -1 if n < 0 else 1
    n = abs(n)
    out = {}
    for p in _SMALL:
        while n % p == 0:
            out[p] = out.get(p, 0) + 1
            n //= p
    if n > 1 << 40:
        # the Rust engine (sagebrush.nf.factor_integer)
        from _sagebrush_lib import nf as _nfmod
        k = 1
        if 256 < n.bit_length() <= 1 << 13:
            # (a perfect power b^k by b: the engine looks for the root of each cofactor anew)
            from _sage_integer import perfect_power
            n, k = (int(v) for v in perfect_power(n))
        for p, e in _nfmod.factor_integer(n):
            out[p] = out.get(p, 0) + e * k
    else:
        _factor_into(n, out)
    # every factor prime (BPSW; proven with proof=True): a composite is never reported as a prime
    # factor, whatever produced it (a factor proven composite here would be
    # an engine bug: Arnault's strong pseudoprime to fixed bases)
    for p in out:
        if not is_prime(p, proof=proof):
            raise RuntimeError("factor: %d was reported prime but is composite" % p)
    return IntegerFactorization(sorted(out.items()), unit)


def divisors(n):
    """The sorted list of positive divisors of n.

    EXAMPLES::

        sage: divisors(28)
        [1, 2, 4, 7, 14, 28]
    """
    _refuse_decimal(n)
    if type(n) is _Fraction:
        # (Sage takes a Python Fraction as a rational, which has no divisors method)
        raise AttributeError("'sage.rings.rational.Rational' object has no attribute 'divisors'")
    if type(n).__name__ == "NumberFieldElement":
        # (in its own field: 2 is a square times a unit in Q(sqrt(2)). A prime of the denominator divides nothing)
        ds = [n.parent()(1)]
        for p, e in n._prime_powers():
            ds = [d * p ** k for k in range(max(e, 0) + 1) for d in ds]
        return _element_order(ds)
    if isinstance(n, _Fraction):
        if not n:
            raise ArithmeticError("factorization of 0 is not defined")
        n = n.numerator
    elif _residue(n):
        # (an element of Z/nZ isn't factored: Sage 10.10's message; a field's
        # nonzero element is a unit, whose only divisor is the field's 1)
        _residues().residue_factor(n)
        return [n.parent()(1)]
    elif _inexact_number(n):
        # (likewise a unit of RR, CC, ...; Sage takes a Python float in RDF, whose elements have no divisors method)
        if not hasattr(n, "parent"):
            raise AttributeError("%r object has no attribute 'divisors'" % type(n).__name__)
        factor(n)
        return [n.parent()(1)]
    elif type(n).__name__ in ("AlgebraicReal", "AlgebraicNumber") and n:
        return [n.parent()(1)]
    elif isinstance(n, int) and n == 0:
        raise ValueError("n must be nonzero")
    elif _other_ring(n):
        # (3 is a unit of GF(7)[x], not the integer 3)
        raise TypeError("the divisors of %s in %s are not available in sagebrush" % (n, n.parent()))
    ds = [1]
    for p, e in factor(abs(_zz_arg(n))):  # (not the divisors of 3 for sqrt(10))
        ds = [d * p ** k for d in ds for k in range(e + 1)]
    return sorted(ds)


def number_of_divisors(n):
    """The number of positive divisors of n.

    EXAMPLES::

        sage: number_of_divisors(28), number_of_divisors(2^10 * 3^5)
        (6, 66)
    """
    # (of the integer that n is or, for a residue, that represents it, as Sage; a TypeError for 1/4, which has none)
    n = ZZ(n)
    if n == 0:
        raise ValueError("input must be nonzero")
    return prod(e + 1 for _, e in factor(n))


def sigma(n, k=1):
    """The sum of the k-th powers of the divisors of n.

    EXAMPLES::

        sage: sigma(28), sigma(10, 2), sigma(10, 0)
        (56, 130, 4)
        sage: sigma(factorial(20)), sigma(factorial(20), 0), sigma(-12, 2)
        (13891399238731734720, 41040, 210)
        sage: sigma(6, -1)  # sagebrush only (Sage: AttributeError)
        2
        sage: try:  # sagebrush only (Sage: AttributeError)
        ....:     sigma(6, -10^12)
        ....: except MemoryError:
        ....:     print("refused")
        refused
        sage: sigma(2.5)
        Traceback (most recent call last):
        ...
        TypeError: Attempt to coerce non-integral RealNumber to Integer
    """
    # (n and k are integers, or numbers equal to one, as Sage: sigma(7.9) was
    # sigma(7).  For k >= 0 the product over n's prime powers p^e of
    # 1 + q + ... + q^e with q = p^k, not the sum over every divisor; sigma(20!)
    # has 41040 divisors.  Each factor is t + (t - 1)/(q - 1) with t = q^e, so
    # nothing larger than the result is formed: q^(e+1) could pass the integer
    # limit where the result doesn't, sigma(2, 2^29).  n == 0 raises as Sage
    # does)
    _refuse_decimal(n)
    # (of the integer that represents a residue, as Sage)
    m = _zz_arg(ZZ(n) if _residue(n) or _inexact_number(n) else n)
    try:
        k = _zz_arg(k)
    except (TypeError, ValueError):
        # (a rational or real exponent: the sum itself, sigma(12, 1/2), where Sage raises)
        return sum(d ** k for d in divisors(abs(m)))
    if m == 0:
        # (Sage factors n: its error, not divisors' "n must be nonzero")
        raise ArithmeticError("factorization of 0 is not defined")
    if k < 0:
        # (the sum over d of (n/d)^k: exact, where Sage raises an AttributeError)
        from _sage_nt_more import _sigma_reciprocal
        return _sigma_reciprocal(abs(m), -k)
    r = 1
    for p, e in factor(abs(m)):
        if k == 0:
            r *= e + 1
        else:
            q = p ** k
            t = q ** e
            r *= t + (t - 1) // (q - 1)
    return r


def euler_phi(n):
    """Euler's totient function.

    EXAMPLES::

        sage: euler_phi(36), [euler_phi(n) for n in range(1, 13)]
        (12, [1, 1, 2, 2, 4, 2, 6, 4, 6, 4, 10, 4])
        sage: euler_phi(7/2)  # sagebrush only (Sage: PariError)
        Traceback (most recent call last):
        ...
        TypeError: no conversion of this rational to integer
    """
    if _inexact_number(n):
        # (as Sage: 0 up to 0, 1 up to 2, and then PARI's eulerphi, which refuses a real number, 12.0 too; a Python
        # complex has no order: a TypeError).  A complex number counts as its real part where it is real; Sage orders
        # the others by their real parts, so its phi(i) is 1: design/sage-deviations.md
        from _sage_numfun import PariError
        numpy, kind = _parents._numpy_kind(type(n)), "REAL"
        double = numpy or _real_kind(n) in ("rdf", "float") or type(n).__name__ == "ComplexDoubleElement"
        if numpy:
            from _sage_rdf import RDF, CDF
            n = RDF(float(n)) if numpy == "float" else CDF(complex(n))
            kind = "REAL" if numpy == "float" else "COMPLEX"
        finite = True
        if hasattr(n, "parent") and not _real_kind(n):
            re, im = n.real(), n.imag()
            if im != 0:  # (NaN too)
                kind, finite = "COMPLEX", re - re == 0 and im - im == 0
            n = re
        if kind == "REAL" or numpy and finite and im == 0:
            if n <= 2:
                return Integer(0 if n <= 0 else 1)
            finite = n - n == 0
        if finite:
            raise PariError("incorrect type in eulerphi (t_%s)" % kind)
        if double:
            raise PariError("overflow in dbltor [NaN or Infinity]")
        raise ValueError("cannot convert NaN or infinity to Pari float")
    if _residue(n) or _other_ring(n):
        if not n:
            return Integer(0)
        from _sage_numfun import PariError
        raise PariError("incorrect type in eulerphi (%s)" % (n.parent(),))
    n = _zz_arg(n)
    if n < 1:
        return 0
    r = n
    for p, _ in factor(n):
        r = r // p * (p - 1)
    return r


def moebius(n):
    """The Moebius function.

    EXAMPLES::

        sage: [moebius(n) for n in range(1, 13)]
        [1, -1, -1, 0, -1, 1, -1, 0, 0, 1, -1, 0]
    """
    if n == 0 and not _residue(n) and not _inexact_number(n):
        return 0
    f = factor(n)
    if any(e > 1 for _, e in f):
        return 0
    return -1 if len(f) % 2 else 1


# (Sage's moebius.range, from a lazy module)
moebius.range = _LazyImport("_sage_numfun", "moebius_range", {})


def is_prime_power(n, get_data=False):
    """Whether n is a prime power p^k with k >= 1.

    EXAMPLES::

        sage: is_prime_power(8), is_prime_power(12), is_prime_power(1)
        (True, False, False)
    """
    n = ZZ(n)
    factors = list(factor(n)) if n > 1 else []
    if get_data:
        if len(factors) == 1:
            p, e = factors[0]
            return Integer(p), Integer(e)
        return n, Integer(0)
    return len(factors) == 1


def is_squarefree(n):
    """True if no square of a prime divides n (n != 0).

    EXAMPLES::

        sage: is_squarefree(30), is_squarefree(12)
        (True, False)

    A fraction in lowest terms is not squarefree, as in Sage: a prime of its
    denominator has a negative exponent::

        sage: is_squarefree(5/2), is_squarefree(-6/1)
        (False, True)
    """
    if _residue(n):
        if n.parent().is_field():
            return not n.is_zero()  # (a unit)
        return not n.is_zero() and not _residues().residue_factor(n)
    if _inexact_number(n):
        # (a unit of its field is squarefree, 12.0 too; 0, NaN and the infinities aren't units)
        try:
            return not factor(n)
        except ArithmeticError:
            return False
    if isinstance(n, _Fraction) and n.denominator != 1:
        return False
    kind = type(n).__name__
    if kind in ("AlgebraicReal", "AlgebraicNumber"):
        return bool(n)  # (a unit of its field, as an inexact number)
    if kind == "NumberFieldElement":
        # (in its own field, where a prime number may be a square)
        return bool(n) and all(e == 1 for _, e in n._prime_powers(False))
    if kind == "Expression":
        if n == 0:
            return False
        ZZ(n)  # (int() truncated sqrt(10): a TypeError)
    n = abs(int(n))
    if n == 0:
        return False
    return all(e == 1 for _, e in factor(n))


def is_square(n, root=False):
    """Whether n is a perfect square. With root=True also return a root or None.

    EXAMPLES::

        sage: is_square(144), is_square(145), is_square(9/4)
        (True, False, True)
        sage: is_square(4/9, root=True), is_square(-1, root=True)
        ((True, 2/3), (False, None))

    A polynomial or a constant is tested in its own ring::

        sage: R.<s,t> = ZZ[]; is_square(s^2 + 2*s*t + t^2, root=True), is_square(-s^2), is_square(GF(7)['x'](2))
        ((True, s + t), False, True)
        sage: is_square(SR(2), root=True), is_square(CC(-4))
        ((True, sqrt(2)), True)
        sage: is_square(I), is_square(2*I, root=True), is_square(SR(I))
        (False, (True, I + 1), True)
    """
    if n is None or isinstance(n, str):
        raise TypeError("is_square takes a number or an element of a ring, not %r" % (n,))
    if _real_kind(n):
        ok = n >= 0
        if not root:
            return ok
        return ok, (n.sqrt() if hasattr(n, "sqrt") else _math.sqrt(n)) if ok else None
    if isinstance(n, _Polynomial) or type(n).__name__ in ("Polynomial_nf", "PolynomialInexact", "MPolynomial"):
        return _residues().polynomial_is_square(n, root)
    if type(n).__name__ == "Expression" or _inexact_number(n):
        # (a constant of SR and a complex number have a square root there)
        if type(n).__name__ == "Expression" and (n.variables() or n.is_relational()):
            raise NotImplementedError("whether %s is a square in the Symbolic Ring is not decided for an expression with variables or a relation" % n)
        if type(n).__name__ == "Expression" and n._s in ("c+", "c-", "cu"):
            raise NotImplementedError("whether %s is a square is not decided" % n)
        if getattr(n, "_gaussian", False):
            # (I as typed, and what is made of it with rational numbers, is in QQ(I), as in Sage; SR(I) is not)
            r = _residues().gaussian_square_root(_QQ(n.real()), _QQ(n.imag()))
            return (r is not None, None if r is None else r[0] + r[1]*_ex().I) if root else r is not None
        if isinstance(n, complex) and not hasattr(n, "parent"):
            from _sage_rdf import CDF
            n = CDF(n)
        return (True, sqrt(n)) if root else True
    if isinstance(n, _Fraction):
        ok = is_square(n.numerator) and is_square(n.denominator)
        if not root:
            return ok
        return ok, _QQ(_math.isqrt(n.numerator), _math.isqrt(n.denominator)) if ok else None
    if not isinstance(n, int) and hasattr(n, "is_square"):
        if any(t.__name__ == "NumberFieldElement" for t in type(n).__mro__):
            return n.is_square(root)  # (sqrt() may leave the field, for a symbolic root)
        ok = n.is_square()
        return (ok, n.sqrt() if ok else None) if root else ok
    if _other_ring(n):
        # (a constant of k(x) is a square there when it is one in k: 2 = 3^2 in GF(7), no square in ZZ)
        c = _own_constant(n)
        if not root:
            return is_square(c)
        ok, r = is_square(c, True)
        return ok, n.parent()(r) if ok else None
    n = ZZ(n)
    r = _math.isqrt(n) if n >= 0 else None
    ok = r is not None and r*r == n
    return (ok, Integer(r) if ok else None) if root else ok


_NO_P = object()   # (valuation without p; None is an argument, and a wrong one)


def valuation(n, p=_NO_P):
    """The valuation of n at p: n.valuation(p) where n has that method, else
    that of the integer n is.  Without p, n.valuation(), for the types whose
    method needs none (polynomials, p-adic numbers).

    EXAMPLES::

        sage: valuation(-48, 2), valuation(9/50, 5), valuation(0, 3)
        (4, -2, +Infinity)
        sage: valuation(1000, 10), valuation(48.0, 2)  # any p >= 2 is taken
        (3, 4)
        sage: R.<t> = QQ[]; valuation(t^3 + t), valuation(t^3 + t, t^2 + 1)
        (1, 1)
        sage: valuation(Mod(2, 12), 2), valuation(Mod(8, 12), 2)  # by the ideals of Z/12Z
        (1, +Infinity)
        sage: R.<t> = RR[]; valuation(2.5*t^3 + t^2)
        2
        sage: valuation(48, 1)
        Traceback (most recent call last):
        ...
        ValueError: You can only compute the valuation with respect to a integer larger than 1.
    """
    if _residue(n):
        # (by the ideals of its own ring: 8 mod 12 at 2 is +Infinity, not the
        # representative's 3)
        if p is _NO_P:
            raise TypeError("the valuation of a residue class needs a p, valuation(n, p)")
        if p is None:
            # (ZZ(None) is 0, which would be taken as p)
            raise ValueError("the valuation of a residue class needs an integer p, not None")
        return _residues().residue_valuation(n, p)
    if type(n).__module__ == "numpy":
        n = Integer(_the_integer(n))
    if type(n).__name__.startswith(("Polynomial", "_TowerPolynomial")) and type(n).__name__ != "Polynomial_padic":
        if n and p is not _NO_P and (type(p).__module__ == "numpy" or isinstance(p, (str, list, tuple)) or type(p) is float):
            # (at a p without a parent a constant counts as its integer; a Python int is in ZZ here)
            return Integer(_the_integer(n)).valuation(p)
        if type(n).__name__ in ("PolynomialInexact", "_TowerPolynomial"):
            return _polynomial_valuation(n, None if p is _NO_P else p)
        if type(n).__name__ == "Polynomial_ff" and type(p).__name__.startswith("Polynomial") and p.parent() != n.parent() and _coerces_to(p.parent(), n.parent()):
            p = n.parent()(p)
    if not hasattr(n, "valuation"):
        n = Integer(_the_integer(n))
    return n.valuation() if p is _NO_P else n.valuation(p)


def _polynomial_valuation(f, p):
    """valuation(f, p) for f over RR, CC, SR, ..., whose types have no such
    method: the exponent of the lowest term (p None), or how often the
    polynomial p divides f.  Over the inexact fields that is decided for the
    numbers stored, without rounding: the scale of p doesn't matter.  Where
    they fill their field's precision, as 1/3 does, f is seldom an exact
    multiple; there divisions in the field with remainder 0 count too.

    EXAMPLES::

        sage: R.<t> = RR[]
        sage: valuation((t - 1)^4, 9*t - 9), valuation((t - 1/3)^2, t - 1/3), valuation(t^200, 100*t)
        (4, 2, 200)
    """
    R = f.parent()
    if not f:
        return _ex().oo
    if p is None:
        return Integer(next(i for i, c in enumerate(f.list()) if c))
    if type(p).__name__ == "Expression" and str(p) == "+Infinity":
        return Integer(-f.degree())
    if type(p) is not type(f) and not type(p).__name__.startswith(("Polynomial", "_TowerPolynomial")):
        raise TypeError("The polynomial, p, must have the same parent as self.")
    if p.parent() != R:
        if R.base_ring() is _ex().SR and type(p).__name__ not in ("_TowerPolynomial", "Polynomial_padic") and p.parent().base_ring().characteristic() == 0:
            # (SR takes every polynomial, as one number: the constants of SR[t])
            if p:
                raise ArithmeticError("The polynomial, p, must be non-constant.")
            raise ZeroDivisionError("division by zero polynomial")
        if not _coerces_to(p.parent(), R):
            raise TypeError("no canonical coercion from %s to %s" % (p.parent(), R))
        p = R(p)
    if not p:
        raise ZeroDivisionError("division by zero polynomial")
    if p.degree() == 0:
        raise ArithmeticError("The polynomial, p, must be non-constant.")
    k, most = 0, f.degree() // p.degree()
    low = next(i for i, c in enumerate(p.list()) if c)
    if low:
        # (t divides p: at most so often as f's lowest term allows)
        most = min(most, next(i for i, c in enumerate(f.list()) if c) // low)
    if type(f).__name__ == "PolynomialInexact":
        exact = _exact_multiplicity(f, p)
        if exact is None:
            # (NaN or infinity: no remainder is 0)
            return Integer(0)
        k, rounded = exact
        if not rounded or k == most:
            return Integer(k)
    m = 0
    while m < most:
        try:
            q, r = f.quo_rem(p)
        except (NotImplementedError, OverflowError):
            # (a quotient beyond the numbers of the field)
            break
        if r or q.degree() != f.degree() - p.degree():
            # (the degree is another one where the leading coefficient underflows: that division says nothing)
            break
        f, m = q, m + 1
    return Integer(max(k, m))


def _coerces_to(S, R):
    """Whether S, another ring of polynomials than R, has Sage's coercion to
    R, a ring of polynomials over RR, CC, ..., AA or QQbar: in the same
    variable, from exact real (or, to a complex field, complex) numbers and, to
    an inexact one, from fields of at least its precision."""
    from _sage_rpoly import _info, is_inexact_field
    if len(S.variable_names()) != 1 or S.variable_name() != R.variable_name():
        return False
    A, B = S.base_ring(), R.base_ring()
    if type(B).__name__ in ("_AlgebraicRealField", "_AlgebraicField"):
        return A is ZZ or A is QQ or type(A).__name__ == "_AlgebraicRealField"
    if not is_inexact_field(B):
        return False
    _, cplx, prec = _info(B)
    if A is ZZ or A is QQ or type(A).__name__ == "_AlgebraicRealField":
        return True
    if type(A).__name__ == "_AlgebraicField":
        return cplx
    if not is_inexact_field(A):
        return False
    _, c, q = _info(A)
    return q >= prec and (cplx or not c)


def _exact_multiplicity(f, p):
    """(k, rounded) for polynomials f and p != 0 over an inexact field: p^k is
    the highest power of p dividing f, taken as the exact numbers they hold;
    rounded: some of these fill more than half of the precision.  None if one
    is NaN or infinite."""
    from _sage_rpoly import _info
    double, cplx, prec = _info(f.parent().base_ring())

    def exact(t):
        return QQ((RR(float(t)) if double else t).exact_rational())
    try:
        F, P = ([(exact(c.real()), exact(c.imag())) if cplx else (exact(c), 0) for c in g.list()] for g in (f, p))
    except (ValueError, OverflowError):
        return None
    # (powers of t apart: t^a F at t^b P is the lesser of a // b and F at P)
    a, b = (next(i for i, z in enumerate(g) if z[0] or z[1]) for g in (F, P))
    F, P = F[a:], P[b:]
    if len(P) == 1:
        return a // b, False
    rounded = any((n // (n & -n)).bit_length() > prec // 2 for g in (F, P) for z in g for n in [abs(int(QQ(t).numerator())) for t in z] if n)
    if any(y for g in (F, P) for _, y in g):
        k = _multiplicity_complex(F, P)
    else:
        k = _multiplicity_rational([x for x, _ in F], [x for x, _ in P])
    return min(k, a // b) if b else k, rounded


def _multiplicity_rational(F, P):
    """How often P divides F, lists of rational numbers, P of degree >= 1."""
    # (over ZZ with P primitive: by Gauss' lemma a quotient is integral, so the numbers don't grow)
    for g in (F, P):
        d = _math.lcm(*[int(x.denominator()) for x in g])
        g[:] = [int(x * d) for x in g]
        c = _math.gcd(*g)
        g[:] = [x // c for x in g]
    k, n = 0, len(P) - 1
    while len(F) > n:
        r, q = F[:], [0] * (len(F) - n)
        for i in range(len(q) - 1, -1, -1):
            q[i], rest = divmod(r[i + n], P[n])
            if rest:
                return k
            if q[i]:
                for j in range(n):
                    r[i + j] -= q[i] * P[j]
        if any(r[:n]):
            break
        F, k = q, k + 1
    return k


def _multiplicity_complex(F, P):
    """How often P divides F, lists of the pairs (x, y) of x + iy in
    Q(i), P of degree >= 1."""
    def times(a, b):
        return a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]
    x, y = P[-1]
    norm = x * x + y * y
    monic = [times(z, (x / norm, -y / norm)) for z in P[:-1]]
    k, n = 0, len(monic)
    while len(F) > n:
        r = list(F)
        for i in range(len(F) - n - 1, -1, -1):
            # (p's leading coefficient is 1 now, so r's upper part is the quotient)
            for j in range(n):
                a, b = times(r[i + n], monic[j])
                r[i + j] = r[i + j][0] - a, r[i + j][1] - b
        if any(a or b for a, b in r[:n]):
            break
        F, k = r[n:], k + 1
    return k


def _padding_index(n):
    # Sage only requires a sequence repeat count when padding is needed.
    if isinstance(n, Rational):
        raise TypeError("unsupported operand parent(s) for *: '<class 'list'>' and 'Rational Field'")
    if _real_kind(n) == "rr":
        name = "RealLiteral" if "Literal" in type(n).__name__ else "RealNumber"
        raise TypeError("can't multiply sequence by non-int of type 'sage.rings.real_mpfr.%s'" % name)
    return n


def digits(n, base=10, digits=None, padto=0):
    """Signed digits of n in base, least significant first; digits=: the symbols to use
    for 0, 1, ... (n.digits(base=16, digits="0123456789ABCDEF")).

    EXAMPLES::

        sage: digits(1234), digits(255, 16), digits(10, 2)  # sagebrush only
        ([4, 3, 2, 1], [15, 15], [0, 1, 0, 1])
        sage: 41943.digits(base=16, digits="0123456789ABCDEF")
        ['7', 'D', '3', 'A']
    """
    n, base = int(n), _int_value(base)
    if _is_expression(padto):
        try:
            padto = padto.__index__()
        except TypeError:  # (no matter if n has that many digits, as in Sage)
            if base < 2 or not padto <= Integer(n).ndigits(base):
                raise
            padto = 0
    if not isinstance(padto, Rational) and hasattr(padto, "__index__"):
        import operator
        padto = operator.index(padto)
    if base < 2:
        raise ValueError("base must be >= 2")
    sign = -1 if n < 0 else 1
    n = abs(n)
    import _capacity
    bits = base.bit_length() - 1
    count = (n.bit_length() + bits - 1) // bits
    if isinstance(padto, int):
        count = max(padto, count)
    limit = _capacity.heap_figure() // 4
    if 40 * count > limit:
        import _memguard
        raise _memguard.memory_guard("integer digits", 40 * count, limit, "one list")
    # A custom binary alphabet maps the two bit values directly.
    # Other bases index the alphabet with the signed digit.
    if not n:
        return [Integer(0) if digits is None else digits[0]] * _padding_index(padto)
    if digits is not None:
        if base == 2:
            if digits:
                digits = (digits[0], digits[1])
                sign = 1
            else:
                digits = None
        elif not isinstance(digits, list):
            # Non-list alphabets supply the first base symbols. Use
            # their indices directly without allocating a table of size base.
            digits[base - 1]
    out = []
    while n:
        n, d = divmod(n, base)
        d *= sign
        if digits is None:
            out.append(Integer(d))
        else:
            out.append(digits[d if isinstance(digits, list) else d % base])
    if len(out) >= padto:
        return out
    out.extend([Integer(0) if digits is None else digits[0]] * (_padding_index(padto) - len(out)))
    return out


# ------------------------------------------------------------------ arithmetic

def _residue(a):
    # an element of GF(q) or Z/nZ: its own ring's gcd, factorization, ...
    # (_sage_nt_more), never its integer representative's
    return not isinstance(a, int) and type(a).__name__ in ("IntegerMod_int", "IntegerMod_int64", "IntegerMod_gmp", "IntegerMod", "FiniteFieldElement")


def _of_residues(args):
    # (a multivariate polynomial's own method takes its scalars)
    return any(_residue(a) for a in args) and not any(type(a).__name__ == "MPolynomial" for a in args)


def _other_ring(a):
    # a polynomial over another ring than ZZ and QQ or in several variables, a fraction of polynomials or a p-adic
    # number: ZZ(a) and QQ(a) may take it, but its divisors, gcd, ... are its own ring's
    t = type(a)
    return (t.__name__ in ("Polynomial_ff", "Polynomial_nf", "PolynomialInexact", "MPolynomial", "FractionFieldElement", "MFraction")
            or t.__module__ in ("_sage_padic", "_sage_padic_ext"))


def _own_constant(a):
    # the constant that a is, a polynomial or a fraction of polynomials, in its own coefficients' ring or field
    if hasattr(a, "_num"):
        n, d = _own_constant(a._num), _own_constant(a._den)
        return QQ(n) / QQ(d) if isinstance(n, (int, _Fraction)) else n / d
    if a.is_constant() if hasattr(a, "is_constant") else a.degree() <= 0:
        return a.constant_coefficient() if hasattr(a, "constant_coefficient") else a[0]
    raise TypeError("%s is not a constant" % (a,))


def _power_of_index(b, k, m):
    """Python's pow(b, k, m) for an exponent k of QQ or SR that is a whole number."""
    return Integer(pow(int(b), k.__index__(), abs(_operator.index(m))))


def _symbolic_gcd(args, least=False):
    """gcd, or lcm, of numbers one of which is symbolic, in SR, as Sage: a decimal and another number, neither of them 0,
    have the gcd 1, and the lcm of two numbers is their product divided by the gcd (0, a Python int, if one is 0).
    In the browser, where the degree of an expression is an integer, a decimal beside a symbolic number is refused."""
    def value(a):
        if not _is_expression(a):
            return a
        try:
            return a.pyobject()
        except TypeError:
            return a._integer_()  # (log(8)/log(2); a TypeError for x and sqrt(2))

    def exact(a):
        return isinstance(a, (int, _Fraction))
    args = [value(a) for a in args]
    for a in args:
        if not (exact(a) or not _PYJS and (isinstance(a, float) or _real_kind(a))):
            raise TypeError("the %s of a symbolic number and %s is not available in sagebrush yet" % ("lcm" if least else "gcd", a))
    r = args[0]
    for a in args[1:]:
        if not r or not a:
            r = 0 if least else r or a
            continue
        g = QQ(r).gcd(a) if exact(r) and exact(a) and abs(r) != 1 and abs(a) != 1 else 1
        r = QQ(r)*a/g if least and exact(r) else r*a if least else g
    return _ex().SR(abs(r)) if not least else _ex().SR(r) if r else 0


def _no_other_ring(args):
    for a in args:
        if _other_ring(a):
            raise TypeError("%s, an element of %s, beside ZZ or QQ is not available here in sagebrush" % (a, a.parent()))


def _residues():
    import _sage_nt_more
    return _sage_nt_more


def _poly_like(a):
    # polynomials over ZZ/QQ, finite fields, number fields and real and complex fields, and multivariate ones
    return isinstance(a, _Polynomial) or type(a).__name__ in ("MPolynomial", "Polynomial_ff", "Polynomial_nf", "PolynomialInexact")


def _polynomial_first(args, start):
    """args for gcd (start 0) or lcm (1), one of them a polynomial: a univariate
    one first where a rational number comes before it (gcd(3/2, R(0)) is a gcd
    of polynomials, not of numbers), and one alone with start, for its normal
    form (gcd([2*x + 2]) is x + 1 over QQ)."""
    i = next(i for i, a in enumerate(args) if _poly_like(a))
    if type(args[i]).__name__ == "MPolynomial":
        return args
    if any(isinstance(a, _Fraction) for a in args[:i]):
        args = (args[i], *args[:i], *args[i + 1:])
    return args if len(args) > 1 else (args[0], start)


def _nf_gcd(args, listed, op):
    """gcd or lcm of args when one of them is an element of a number field, else None.  A list folds
    from the integer 0 or 1, as Sage's: gcd([K(4)]) is 1, lcm([a, 2]) is 2 where lcm([2, a]) is 1,
    and lcm([2/3, K(3)]) is lcm(2, K(3)) = 6."""
    m = _sys0.modules.get("_sage_nf")
    i = next((i for i, a in enumerate(args) if isinstance(a, m._RationalValue)), None) if m is not None else None
    if i is None:
        return None
    if listed or len(args) > 2:  # (Sage takes two arguments or a list)
        r, f = ZZ(int(op == "lcm")), gcd if op == "gcd" else lcm
        for a in args:
            r = f(r, a)
        return r
    return getattr(args[i], op)(args[1 - i])


def _of_python(x):
    """Whether x is a number of Python's or NumPy's, no element of a ring of Sage's (an int can't be told from one)."""
    return _parents._numpy_kind(type(x)) is not None or type(x) is bool or type(x) is not int and not hasattr(x, "parent")


def _in_real_field(x):
    """A number as an element of ZZ, QQ, RDF, CDF, or of its own field: Python's and NumPy's numbers have none."""
    if not _of_python(x):
        return ZZ(x) if type(x) is int else x
    if not _inexact_number(x):
        return ZZ(int(x))
    from _sage_rdf import RDF, CDF
    return CDF(complex(x)) if isinstance(x, complex) or _parents._numpy_kind(type(x)) == "complex" else RDF(float(x))


def _takes_in(P, x):
    """Whether an element of P has a gcd with x, a Python or NumPy float or complex, as in Sage: QQ has none with them,
    a field of 53 bits only with Python's own, one of more bits with none."""
    if P is QQ or P is ZZ:
        return P is ZZ
    kind, own = str(P), _parents._numpy_kind(type(x))
    is_complex = isinstance(x, complex) or own == "complex"
    if "Double" in kind:
        return "Complex" in kind or not is_complex
    if "Complex" in kind and not is_complex:
        return True
    return P.precision() < 53 or P.precision() == 53 and own is None and ("Complex" in kind or not is_complex)


def _in_common_field(a, b, op):
    """(P, a, b, whole): a and b, elements of ZZ, QQ, real or complex fields, in their common field P, and whether both
    are integers in a real one. As in Sage, an error for an infinity or a NaN of RDF where an integer is asked for."""
    P = (a + b).parent()
    a, b = P(a), P(b)
    if "Complex" in str(P):
        return P, a, b, False
    for x in (a, b):
        if "Double" in str(P):
            if x.is_infinity():
                raise OverflowError("cannot convert float infinity to integer")
            if op != "gcd" and x.is_NaN():
                raise ValueError("cannot convert float NaN to integer")
        if not x.is_integer():
            return P, a, b, False
    return P, a, b, True


def _algebraic_gcd(args, listed, op):
    """gcd or lcm of numbers one of which is algebraic, beside an element of AA or of a real or complex field, else None: in
    the field where they meet, as Sage, that of two integers there, else 1."""
    names = {type(a).__name__ for a in args}
    if names.isdisjoint(_ALGEBRAIC) or "AlgebraicReal" not in names and not any(_inexact(a) for a in args) or any(_poly_like(a) for a in args):
        return None
    if any(type(a) in (float, complex) for a in (args[1:] if op == "gcd" and not listed else args)):
        return None  # (Python's float has no gcd or lcm of its own: _rounded_gcd's rules)
    from _sage_nt_more import _gcd_inexact, _inexact_field, _lcm_inexact
    K, f = _inexact_field(args), _gcd_inexact if op == "gcd" else _lcm_inexact  # (a TypeError without a common field)
    if listed:  # (as Sage folds a list, from 0 or 1: lcm([2.5, AA(6)]) is lcm(lcm(1, 2.5), AA(6)))
        r = int(op == "lcm")
        for a in args:
            r = (gcd if op == "gcd" else lcm)(r, a)
        return r
    r = K(args[0])
    for a in args[1:]:
        r = f(r, K(a))
    if "AlgebraicNumber" in names and type(r).__name__ == "AlgebraicReal":
        from _sage_qqbar import QQbar
        return QQbar(r)
    return r


def _rounded_gcd(args, listed, op):
    """gcd or lcm of numbers one of which is an element of RR, RDF, CC, ..., else None: in their common field, as Sage,
    that of two integers there; of other numbers, which are units, 1 (0 for gcd(0, 0) and for lcm(0, x)). Where Sage
    takes them to no common field (1/2 and a Python float), an AttributeError for gcd, and for lcm that of two integers."""
    if not any(_inexact_number(a) for a in args) or not all(
            isinstance(a, (int, _Fraction)) or _inexact_number(a) or _parents._numpy_kind(type(a)) for a in args):
        return None
    python = [_of_python(a) for a in args]
    if not listed and len(args) != 2:
        raise TypeError("%s takes two numbers or a list" % op)
    if listed and op == "gcd":
        # (in their common field first: RDF takes 1/2 and a float)
        args = [_in_real_field(a) for a in args]
        P = sum(args).parent()
        r = ZZ(0)
        for a in args:
            r = gcd(r, P(a))
        return r
    if listed:
        r = ZZ(1)
        for p, a in zip(python, args):
            if p and _inexact_number(a):
                # (a Python or NumPy float is only taken in by the real or complex number before it)
                P = r.parent() if hasattr(r, "parent") else ZZ
                if P in (ZZ, QQ) or not _takes_in(P, a):
                    raise AttributeError("a Python or NumPy float or complex has no lcm")
                a = P(a)
            r = lcm(r, a)
        return r
    a, b = (_in_real_field(x) for x in args)
    if python[1] and _inexact_number(args[1]) and not _takes_in(a.parent(), args[1]):
        if op == "gcd":
            raise AttributeError("%s has no gcd with the %s %s" % (args[0], type(args[1]).__name__, args[1]))
        python[0] = True
    if op == "lcm" and python[0]:
        if any(_parents._numpy_kind(type(x)) in ("float", "complex") and type(x).__name__ != "float64" for x in args):
            raise TypeError("a NumPy number is an integer of ZZ only as an np.float64")
        return ZZ(ZZ(args[0]).lcm(ZZ(args[1])))
    P, x, y, whole = _in_common_field(a, b, op)
    if whole:
        return P(gcd(ZZ(x), ZZ(y)) if op == "gcd" else lcm(ZZ(x), ZZ(y)))
    return P(0 if (not x and not y if op == "gcd" else not x or not y) else 1)


def gcd(*args):
    """The greatest common divisor.

    EXAMPLES::

        sage: gcd(12, 18), gcd([12, 18, 27]), gcd(2/3, 4/9)
        (6, 3, 2/9)
        sage: R.<x> = QQ[]; gcd([2*x + 2]), gcd(3/2, R(0)), lcm([2*x + 2])
        (x + 1, 1, x + 1)
        sage: K.<a> = QuadraticField(2); gcd([K(4)]), gcd(K(4), 2/3), lcm([a, 2]), lcm(vector([a, 2, 3]))
        (1, 1, 2, 6)

    Polynomials over a real or complex field are taken as exact::

        sage: x = RR['x'].gen(); gcd((x - 1/3)^2, x - 1/3), lcm(x - 2, polygen(QQ)^2 - 4), xgcd(x, x^2 + 1)
        (1.00000000000000, x^2 - 4.00000000000000, (1.00000000000000, -x, 1.00000000000000))

    A residue's is its own ring's, never its integer representative's::

        sage: gcd(10, Mod(10, 49)), gcd([12, 18, Mod(8, 12)])
        (1, 2)

    Beside a real number of a fixed precision it is one of that field, where only integers have a gcd other than 1::

        sage: gcd(2.0, 4), gcd(2.0, 1/2), lcm(4, 6.0)
        (2.00000000000000, 1.00000000000000, 12.0000000000000)

    Two large integers go to the engine (its half-gcd; from 2^15 bits under
    CPython, 2^11 in the browser)::

        sage: gcd(3^50000 * 2^10, 6^41300) == 2^10 * 3^41300
        True
    """
    listed = len(args) == 1
    if listed:
        if isinstance(args[0], _Fraction):
            return abs(args[0])
        args = tuple(args[0])
    if set(map(type, args)) == {int}:
        # (by far the most frequent arguments, before every other question)
        if len(args) == 2 and _engine_size(*args, _ENGINE_GCD_MIN_BITS):
            return int(_zz("zz_gcd", *args)["g"], 16)
        return _math.gcd(*args)
    if listed:
        if len(args) == 1 and _residue(args[0]):
            return _residues().residue_gcd(args[0], args[0].parent()(0))
    if len(args) == 2 and _of_residues(args):
        return _residues().residue_gcd(*args)
    if len(args) > 2 and _of_residues(args):
        # (all in their common ring first: 6 and 10 are units modulo 7)
        args = _residues().residue_universe(args)
        r = args[0]
        for a in args[1:]:
            r = gcd(r, a)
        return r
    if any(_poly_like(a) for a in args):
        if len(args) != 2 or type(args[0]) is not _Polynomial and isinstance(args[0], _Fraction):
            args = _polynomial_first(args, 0)
        r = args[0]
        for a in args[1:]:
            if isinstance(r, _Polynomial) and type(a).__name__ == "PolynomialInexact":
                r, a = a, r
            r = r.gcd(a) if hasattr(r, "gcd") and not isinstance(r, int) else a.gcd(r)
        return r
    nf = _nf_gcd(args, listed, "gcd")
    if nf is not None:
        return nf
    r = _algebraic_gcd(args, listed, "gcd")
    if r is None:
        r = _rounded_gcd(args, listed, "gcd")
    if r is not None:
        return r
    if any(isinstance(a, _Fraction) or _is_expression(a) for a in args):
        if any(_is_expression(a) for a in args):
            return _symbolic_gcd(args)
        _no_other_ring(args)
        r = _Fraction(0)
        for a in args:
            a = _Fraction(a)
            r = _Fraction(_math.gcd(r.numerator, a.numerator), _math.lcm(r.denominator, a.denominator))
        return _q(r)
    k = next((a for a in args if hasattr(a, "_is_rational")), None)
    if k is not None:
        # (elements of a number field: 1 there, or 0)
        i = next(i for i, a in enumerate(args) if a is k)
        for a in args[:i] + args[i + 1:]:
            k = k.gcd(a)
        return k
    if len(args) == 2 and _exact_int(args[0]) and _exact_int(args[1]) and _engine_size(*args, _ENGINE_GCD_MIN_BITS):
        # (the arguments' own values, as math.gcd reads them: no __int__ or
        # __abs__ of a subclass)
        return int(_zz("zz_gcd", args[0], args[1])["g"], 16)
    return _math.gcd(*args)


def lcm(*args):
    """The least common multiple.

    EXAMPLES::

        sage: lcm(4, 6), lcm([2, 3, 4, 5]), lcm(2/3, 4/9)
        (12, 60, 4/3)

    A residue's is its own field's (its integer representative's was
    returned)::

        sage: lcm(GF(7)(3), 11), lcm([12, GF(7)(3), 11])
        (1, 1)
    """
    listed = len(args) == 1
    if listed:
        args = tuple(args[0])
    if set(map(type, args)) == {int}:
        return _math.lcm(*args)
    if listed:
        if len(args) == 1 and _residue(args[0]):
            return _residues().residue_lcm(args[0].parent()(1), args[0])
    if (listed or len(args) > 2) and _of_residues(args):
        return _residues().residue_lcm_list(args)
    if len(args) == 2 and _of_residues(args):
        return _residues().residue_lcm(*args)
    if any(_poly_like(a) for a in args):
        if len(args) != 2 or type(args[0]) is not _Polynomial and isinstance(args[0], _Fraction):
            args = _polynomial_first(args, 1)
        r = args[0]
        for a in args[1:]:
            if isinstance(r, _Polynomial) and type(a).__name__ == "PolynomialInexact":
                r, a = a, r
            r = r.lcm(a) if hasattr(r, "lcm") and not isinstance(r, int) else a.lcm(r)
        return r
    nf = _nf_gcd(args, listed, "lcm")
    if nf is not None:
        return nf
    r = _algebraic_gcd(args, listed, "lcm")
    if r is None:
        r = _rounded_gcd(args, listed, "lcm")
    if r is not None:
        return r
    if any(isinstance(a, _Fraction) or _is_expression(a) for a in args):
        if any(_is_expression(a) for a in args):
            return _symbolic_gcd(args, True)
        _no_other_ring(args)
        r = QQ(1) if listed else abs(QQ(args[0]))  # (lcm([7/2]) is lcm(1, 7/2) = 7, as Sage)
        for a in args if listed else args[1:]:
            r = QQ(r).lcm(a)
        return r
    k = next((a for a in args if hasattr(a, "_is_rational")), None)
    if k is not None:
        i = next(i for i, a in enumerate(args) if a is k)
        for a in args[:i] + args[i + 1:]:
            k = k.lcm(a)
        return k
    return _math.lcm(*args)


# Integer gcd, xgcd and inverse_mod in the engine (engine/bigint: its
# half-gcd, dashu's Lehmer below it) once the smaller operand has this many
# bits: the crossovers measured through the engine's JSON call (its own cost
# included) against the pure-Python Euclid of _xgcd_int, pow(a, -1, m) and
# math.gcd.  CPython: xgcd and inverse_mod from 2^9 bits (2^9: 105 against
# 43 us, 43 against 36 us), gcd from 2^15 (CPython's math.gcd is C: 1.29
# against 1.02 ms, slower at 2^14); pyjs, whose call costs more and whose
# math.gcd is slower: xgcd and inverse_mod from 2^10, gcd from 2^11 (it ties
# at 2^10, 4 times faster at 2^12).  Python's own math.gcd and pow stay as
# they are.
_PYJS = _sys0.implementation.name == "pyjs"
_ENGINE_XGCD_MIN_BITS = 1 << (10 if _PYJS else 9)       # xgcd and inverse_mod
_ENGINE_GCD_MIN_BITS = 1 << (11 if _PYJS else 15)


def _exact_int(x):
    """Whether x is exactly an int or Sage's Integer: only those take the
    engine's route, so a subclass of int keeps the Python route, with
    every hook of its own (its __pow__, __bool__, __abs__) as before."""
    return type(x) is int or (_Integer is not None and type(x) is _Integer)


def _engine_size(a, b, bits):
    """Whether both of the ints a and b have at least `bits` bits (int's own
    bit_length, |x|'s for a negative x: never a subclass's __abs__)."""
    return min(int.bit_length(a), int.bit_length(b)) >= bits


def _zz(fn, a, b):
    """The engine's integer op fn ("zz_gcd", "zz_xgcd" or "zz_invmod") on the
    ints a and b: its reply, every integer in hexadecimal (never decimal:
    linear on both sides, whatever the size).  Its memory reservation
    refused, SagebrushMemoryError (a MemoryError)."""
    from _sagebrush_lib._engine import call
    # (int.__index__: the ints' own values, whatever a subclass overrides)
    a, b = int.__index__(a), int.__index__(b)
    return call(fn, **{"a": "%x" % a, ("m" if fn == "zz_invmod" else "b"): "%x" % b})


def _sgn(n):
    return (n > 0) - (n < 0)


def _xgcd_int(a, b):
    """(g, s, t) for integers, with the cofactors Sage's integers give: GMP's
    documented normalization (|s| < |b|/(2g) and |t| < |a|/(2g), except
    s = 0, t = sgn(b) when |a| = |b|; s = sgn(a) when b = 0 or |b| = 2g;
    t = sgn(b) when a = 0 or |a| = 2g)."""
    if a == 0 and b == 0:
        return (0, 0, 0)
    if _engine_size(a, b, _ENGINE_XGCD_MIN_BITS):
        # (the engine's half-gcd: Euclid's cofactors, normalized below as
        # the loop's are)
        r = _zz("zz_xgcd", a, b)
        g, s = int(r["g"], 16), int(r["s"], 16)
    else:
        x0, x1, y0, y1 = 1, 0, 0, 1
        u, v = a, b
        while v:
            q = u // v
            u, v = v, u - q * v
            x0, x1 = x1, x0 - q * x1
            y0, y1 = y1, y0 - q * y1
        g, s = abs(u), (x0 if u > 0 else -x0)
    if abs(a) == abs(b) or a == 0:
        return (g, 0, _sgn(b))
    if b == 0 or abs(b) == 2 * g:
        s = _sgn(a)
    elif abs(a) == 2 * g:
        t = _sgn(b)
        return (g, (g - t * b) // a, t)
    else:
        m = abs(b) // g
        s %= m
        if 2 * s > m:
            s -= m
    return (g, s, (g - s * a) // b if b else 0)


_ALGEBRAIC = ("AlgebraicReal", "AlgebraicNumber")


def _field_xgcd(a, b):
    """xgcd(a, b) in the common field of a and b, numbers of which one is in a real, a complex or an algebraic field: as
    Sage, that of two integers there, else (1, 1/a, 0) or (1, 0, 1/b)."""
    if type(a + b).__name__ in _ALGEBRAIC:
        P, whole = (a + b).parent(), True
        x, y = P(a), P(b)
        if not (x in ZZ and y in ZZ):
            raise ValueError("cannot coerce %s to an integer" % (x if x not in ZZ else y,))
    else:
        P, x, y, whole = _in_common_field(a, b, "xgcd")
    if whole:
        return tuple(P(r) for r in xgcd(ZZ(x), ZZ(y)))
    return (P(1), 1 / x, P(0)) if x else (P(1), P(0), 1 / y) if y else (P(0), P(0), P(0))


def xgcd(a, b=None):
    """(g, s, t) with g = gcd(a, b) = s*a + t*b; for a list v (b omitted), (g, c_1, ..., c_k) with
    g = gcd(v) = sum(c_i * v_i), folding the pairwise xgcd from the left, as Sage's.

    EXAMPLES::

        sage: xgcd(240, 46), xgcd(1/3, 2)
        ((2, -9, 47), (1/3, 1, 0))
        sage: xgcd([30, 42, 70]), xgcd([12, 18]), xgcd([6]), xgcd([-2]), xgcd([])
        ((2, 36, -24, -1), (6, -1, 1), (6, 1), (2, -1), (0,))

    Large integers (from 2^9 bits of the smaller one under CPython, 2^10
    in the browser) go to the engine (its half-gcd), with the same
    cofactors::

        sage: g, s, t = xgcd(3^700, 2^1200 + 1); g, s % 10^9, t % 10^9
        (1, 443480982, 105071947)
        sage: g, s, t = xgcd(-3^700 * 5^9, (2^1200 + 1) * 5^9); g, s % 10^9, t % 10^9
        (1953125, 556519018, 105071947)
    """
    if type(a) is int and type(b) is int:
        return _xgcd_int(a, b)
    if b is None:
        if _poly_like(a) or _other_ring(a):
            raise TypeError("xgcd takes a list or two elements, not only %s" % (a,))  # (its coefficients aren't a list)
        v = list(a)
        if not v:
            return (ZZ(0),)
        if len(v) == 1 and not _residue(v[0]):
            # (beside 0, so that the gcd of one element is the normal one: 2 for -2)
            x = v[0]
            if type(x).__name__ == "Expression":
                if not getattr(x, "_gaussian", False) or not x.imag():
                    raise AttributeError("an expression of the Symbolic Ring has no xgcd")
                return (ZZ(1), 1 / x)
            if _inexact_number(x) or _parents._numpy_kind(type(x)) or isinstance(x, (int, _Fraction)) or type(x).__name__ in _ALGEBRAIC:
                x, zero = _in_real_field(x), ZZ(0)
            elif not x and (_poly_like(x) or type(x).__name__ == "PolynomialInexact"):
                P = x.parent()
                return (x, P(int(P.characteristic() > 0 or P.base_ring() is ZZ)))
            elif hasattr(x, "_is_rational") or _poly_like(x):
                zero = x.parent()(0)
            else:
                return (x, ZZ(1))
            g, c, _ = xgcd(x, zero)
            return (g, c)
        if len(v) == 1:
            return _residues().residue_xgcd(v[0], v[0].parent()(0))[:2]
        if _of_residues(v):
            v = _residues().residue_universe(v)
        over_ZZ = next((x.parent() for x in v if isinstance(x, _Polynomial) and x.base_ring() is ZZ), None)
        if over_ZZ is not None and any(isinstance(x, _Fraction) and not isinstance(x, int) for x in v):
            v = [over_ZZ.change_ring(QQ)(x) if isinstance(x, (int, _Fraction)) or x.parent() == over_ZZ else x for x in v]
        g, cs = v[0], [1]
        for x in v[1:]:
            g, u, w = xgcd(g, x)
            cs = [c * u for c in cs] + [w]
        return tuple([g] + cs)
    if _of_residues((a, b)):
        return _residues().residue_xgcd(a, b)
    if type(a) is not int and isinstance(a, _Fraction) and isinstance(b, _Polynomial) and b.base_ring() is ZZ:
        b = b.change_ring(QQ)
    if isinstance(b, _Fraction) and type(b) is not int and isinstance(a, _Polynomial) and a.base_ring() is ZZ:
        a = a.change_ring(QQ)
    if any(type(x).__name__ in _ALGEBRAIC or _inexact_number(x) for x in (a, b)) and all(
            type(x).__name__ in _ALGEBRAIC or isinstance(x, (int, _Fraction)) or _inexact_number(x) or _parents._numpy_kind(type(x)) for x in (a, b)):
        return _field_xgcd(_in_real_field(a), _in_real_field(b))
    if type(a).__name__ == "PolynomialInexact":
        return a.xgcd(b)
    if type(b).__name__ == "PolynomialInexact" and not hasattr(a, "_is_rational"):
        # (what b takes as an operand, and no string or symbol)
        b, a = b._meeting(a, "xgcd")
        return a.xgcd(b)
    if hasattr(a, "_is_rational") or hasattr(b, "_is_rational"):
        return a.xgcd(b) if hasattr(a, "_is_rational") else b.parent()(a).xgcd(b)
    if _poly_like(a) or _poly_like(b):
        for c, d in ((a, b), (b, a)):
            if isinstance(c, _Polynomial) and _other_ring(d) and not (_poly_like(d) or type(d).__name__ == "FractionFieldElement" and not d.parent().characteristic()):
                # (6.0, 2 + O(5^20) and the fraction 3 over GF(7) are units of their rings, not the integers 6, 2 and 3)
                _no_other_ring((d,))
        if not _poly_like(a):
            R = b.parent()
            if isinstance(a, _Fraction):
                # (a rational, QQ(3) too, meets a polynomial over ZZ over QQ, and one over GF(7) in no ring)
                if R.characteristic():
                    raise TypeError("no common canonical parent for objects with parents: 'Rational Field' and '%r'" % (R,))
                if R.base_ring() is ZZ:
                    R = R.change_ring(QQ)
            a, b = R(a), R(b)
        return a.xgcd(b)
    if isinstance(a, _Fraction) or isinstance(b, _Fraction):
        _no_other_ring((a, b))
        # QQ is not Euclidean under // and %: Rational.xgcd scales the
        # numerators' xgcd (xgcd(1/3, 2) is (1/3, 1, 0))
        return QQ(a).xgcd(b)
    if isinstance(a, int) and isinstance(b, int):
        return _xgcd_int(int(a), int(b))
    x0, x1, y0, y1 = 1, 0, 0, 1
    while b:
        q, a, b = a // b, b, a % b
        x0, x1 = x1, x0 - q * x1
        y0, y1 = y1, y0 - q * y1
    if a < 0:
        a, x0, y0 = -a, -x0, -y0
    return (a, x0, y0)


def _complex_kind(x):
    """Whether x is an element of CC, CDF or ComplexField(p), or a Python complex."""
    return isinstance(x, complex) or type(x).__name__ in ("ComplexNumberMP", "ComplexDoubleElement")


def _inexact(x):
    return _real_kind(x) is not None or _complex_kind(x)


_DL_MUL_NAMES = ("multiplication", "times", "product", "*")
_DL_ADD_NAMES = ("addition", "plus", "sum", "+")


def _dl_inverse(x):
    if isinstance(x, (int, Rational)):
        if x == 0:
            raise ZeroDivisionError("rational division by zero")
        return QQ(1) / x
    return _operator.inv(x)


def _dl_group(x, operation, identity, inverse, op):
    """(identity, inverse, op) of the group of x, as Sage's _parse_group_def."""
    if operation in _DL_MUL_NAMES or operation in _DL_ADD_NAMES:
        if identity is not None or inverse is not None or op is not None:
            raise ValueError("in order to specify custom identity/inverse/op, operation must be 'other'")
        mul = operation in _DL_MUL_NAMES
        # CPython's plain numerics do not acquire Sage's parent methods.
        python = type(x) is int and _ints_apart() or type(x) in (float, complex) and _Integer is not None
        P = type(x) if python else parent(x)
        if P is ZZ or P is QQ:
            identity = P(1 if mul else 0)
        else:
            try:
                identity = P.one() if mul else P.zero()
            except AttributeError:
                # (a parent without them: a character group, a quotient ring)
                if isinstance(P, type):
                    raise
                identity = x ** 0 if mul else x * 0
        return identity, (_dl_inverse if mul else _operator.neg), (_operator.mul if mul else _operator.add)
    if identity is None or inverse is None or op is None:
        raise ValueError("identity, inverse and operation must all be specified "
                         "when operation is neither addition nor multiplication")
    return identity, inverse, op


def _dl_multiple(x, n, identity, inverse, op):
    """x^n (or n*x) in the group given by op, by repeated squaring."""
    n = int(n)
    if op is _operator.mul:
        return x ** n
    if op is _operator.add:
        return n * x
    if n == 0:
        return identity
    if n < 0:
        x, n = inverse(x), -n
    r = None
    while n:
        if n & 1:
            r = x if r is None else op(r, x)
        n >>= 1
        if n:
            x = op(x, x)
    return r


def bsgs(a, b, bounds, operation="*", identity=None, inverse=None, op=None):
    """The least i in bounds = (lb, ub) with a^i = b (or i*a = b), by
    baby-step giant-step; ported from Sage's sage.groups.generic.bsgs.

    EXAMPLES::

        sage: bsgs(Mod(2, 101), Mod(16, 101), (0, 100))
        4
        sage: bsgs(Mod(3, 101), Mod(21, 101), (0, 100), operation='+')
        7
        sage: bsgs(Mod(2, 101), Mod(16, 101), (10, 20))
        Traceback (most recent call last):
        ...
        ValueError: no solution in bsgs()
    """
    identity, inverse, op = _dl_group(a, operation, identity, inverse, op)
    if bounds is None:
        raise TypeError("cannot unpack non-iterable NoneType object")
    lb, ub = bounds
    lb, ub = Integer(lb), Integer(ub)
    if lb < 0 or ub < lb:
        raise ValueError("bsgs() requires 0<=lb<=ub")
    if a == identity and b != identity:
        raise ValueError("no solution in bsgs()")
    ran = 1 + ub - lb
    c = op(inverse(b), _dl_multiple(a, lb, identity, inverse, op))
    if ran < 30:
        d = c
        for i0 in range(ran):
            if identity == d:
                return lb + i0
            d = op(a, d)
        raise ValueError("no solution in bsgs()")
    m = _math.isqrt(ran) + 1
    table = {}
    d = c
    for i0 in range(m):
        if identity == d:
            return lb + i0
        table[d] = lb + i0
        d = op(d, a)
    c = op(c, inverse(d))
    d = identity
    for i in range(m):
        j = table.get(d)
        if j is not None:
            return i * m + j
        d = op(c, d)
    raise ValueError("log of %s to the base %s does not exist in %s" % (b, a, bounds))


def _dl_rho_digit(gamma, h, pi):
    """discrete_log's digit c in [0, pi) with gamma^c = h by the engine's
    index calculus or Pollard rho, for integers modulo an odd prime of at most
    1024 bits and a gamma of prime order pi from 2^28 up (_sage_ff._rho_digit).
    Return None otherwise so the caller falls back to baby-step giant-step
    (including h = 0, where bsgs raises on the missing inverse).  Raise
    ValueError when h is not a power of gamma.

    EXAMPLES::

        sage: from sage_all import _dl_rho_digit  # sagebrush only
        sage: p = 2000000000123; g = Mod(4, p)
        sage: _dl_rho_digit(g, g^987654321, 1000000000061)
        987654321
        sage: _dl_rho_digit(g, g^5, 1000000000063) is None, _dl_rho_digit(Mod(4, 23), Mod(9, 23), 11) is None
        (True, True)
        sage: _dl_rho_digit(g, Mod(0, p), 1000000000061) is None
        True
        sage: _dl_rho_digit(g, Mod(-1, p), 1000000000061)
        Traceback (most recent call last):
        ...
        ValueError: no solution in bsgs()
    """
    # (an integer modulo n exists only once _sage_ff is loaded)
    import sys
    _sage_ff = sys.modules.get("_sage_ff")
    if _sage_ff is None or not isinstance(gamma, _sage_ff.IntegerMod) or not isinstance(h, _sage_ff.IntegerMod):
        return None
    R = parent(gamma)
    if parent(h) is not R:
        return None
    n, g = int(R.order()), int(gamma)
    # (ord is the caller's: gamma has order pi only if it says so itself)
    if not (_sage_ff._rho_applies(pi, n) and R.is_field() and g != 1 and _pow(g, pi, n) == 1):
        return None
    hi = int(h)
    if hi == 0:
        return None
    c = _sage_ff._rho_digit(g, hi, pi, n)
    if c is None:
        raise ValueError("no solution in bsgs()")
    return c
def _dl_rho(target, base, prime, identity, inverse, op):
    """Pollard rho with Floyd cycle detection in a group of prime order."""
    # Pollard, Monte Carlo methods for index computation (mod p), 1978.
    steps = _math.isqrt(prime) + 1
    if target == identity:
        return 0
    if steps <= 3:
        # For tiny groups a partition need not contain all three step types.
        return bsgs(base, target, (0, prime - 1), operation="other",
                    identity=identity, inverse=inverse, op=op)
    for salt in range(8):
        def walk(state):
            x, u, v = state
            part = hash((salt, hash(x))) % 3
            if part == 0:
                return op(x, base), (u + 1) % prime, v
            if part == 1:
                return op(x, target), u, (v + 1) % prime
            return op(x, x), 2 * u % prime, 2 * v % prime

        u, v = salt + 1, 1
        start = op(_dl_multiple(base, u, identity, inverse, op), target)
        slow = fast = (start, u, v)
        for _ in range(4 * steps):
            slow, fast = walk(slow), walk(walk(fast))
            if slow[0] == fast[0]:
                delta = (fast[2] - slow[2]) % prime
                if delta:
                    k = (slow[1] - fast[1]) * _pow(delta, -1, prime) % prime
                    if _dl_multiple(base, k, identity, inverse, op) == target:
                        return k
                break
    raise ValueError("no solution in Pollard rho")


def _dl_lambda(target, base, bounds, identity, inverse, op):
    """Pollard's kangaroo method, with a tame walk starting at the upper bound."""
    # Pollard, Monte Carlo methods for index computation (mod p), 1978.
    if bounds is None:
        raise TypeError("cannot unpack non-iterable NoneType object")
    lb, ub = map(Integer, bounds)
    span = ub - lb
    if span == 0:
        raise ZeroDivisionError("division by zero")
    if span < 0:
        raise ValueError("invalid bounds")

    def power(k):
        return _dl_multiple(base, k, identity, inverse, op)

    if span <= 2:
        for k in range(lb, ub + 1):
            if power(k) == target:
                return k
        raise ValueError("no solution in Pollard lambda")
    steps = _math.isqrt(span) + 1
    for salt in range(8):
        jumps = [1] + [1 + hash((salt, i)) % (2 * steps)
                       for i in range(steps.bit_length())]
        powers = [power(k) for k in jumps]
        tame, end = power(ub), ub
        for _ in range(4 * steps):
            i = hash((salt, hash(tame))) % len(jumps)
            tame, end = op(tame, powers[i]), end + jumps[i]
        wild, distance = target, 0
        while distance <= end - lb:
            k = end - distance
            if wild == tame and k <= ub and power(k) == target:
                return k
            i = hash((salt, hash(wild))) % len(jumps)
            wild, distance = op(wild, powers[i]), distance + jumps[i]
    raise ValueError("no solution in Pollard lambda")


def discrete_log(a, base, ord=None, bounds=None, operation="*", identity=None, inverse=None, op=None,
                 algorithm="bsgs", *, verify=True):
    """An integer n with base^n = a (or n*base = a): Pohlig-Hellman over the
    factorization of ord (default: the order of base). Prime-order digits
    use baby-step giant-step, Pollard rho, or Pollard lambda, as selected.
    The result is reduced modulo ord. For integers modulo an odd prime of at
    most 1024 bits, a digit of prime order from 2^28 up that bounds do not
    narrow is found in the engine (sagebrush.nf.dlog) by index calculus or
    Pollard's rho, whatever the algorithm named: baby-step giant-step's
    table of the order's square root is not built.

    EXAMPLES::

        sage: p = 1019; g = Mod(2, p); discrete_log(Mod(5, p), g)
        10
        sage: [discrete_log(Mod(l, p), g) for l in prime_range(20)]
        [1, 958, 10, 363, 756, 289, 48, 542]
        sage: discrete_log(Mod(21, 101), Mod(3, 101), operation='+')
        7
        sage: discrete_log(Mod(16, 101), Mod(2, 101), bounds=(50, 300))
        4
        sage: discrete_log(Mod(3, 7), Mod(6, 7))
        Traceback (most recent call last):
        ...
        ValueError: no discrete log of 3 found to base 6
        sage: p = 2000000000123; g = Mod(4, p); discrete_log(g^123456789012, g)
        123456789012
        sage: discrete_log(Mod(-1, p), g)
        Traceback (most recent call last):
        ...
        ValueError: no discrete log of 2000000000122 found to base 4
        sage: discrete_log(Mod(16, 101), Mod(2, 101), bounds=(10, 20))
        Traceback (most recent call last):
        ...
        ValueError: no discrete log of 16 found to base 2 with bounds (10, 20)
    """
    identity, inverse, op = _dl_group(a, operation, identity, inverse, op)
    mult = op

    def power(x, n):
        return _dl_multiple(x, n, identity, inverse, op)

    original_a = a
    if bounds:
        lb, ub = map(Integer, bounds)
    exact_scalar = isinstance(base, Rational) or (isinstance(base, int) and
                                                (not _ints_apart() or isinstance(base, _Integer)))
    if ord is None:
        if op is _operator.add:
            ord = (_ex().Infinity if base else 1) if exact_scalar else base.additive_order()
        elif op is _operator.mul:
            if exact_scalar:
                ord = 1 if base == 1 else (2 if base == -1 else _ex().Infinity)
            else:
                ord = base.multiplicative_order()
        else:
            raise ValueError("ord must be specified when operation is neither addition nor multiplication")
    elif not (_is_expression(ord) and ord == _ex().Infinity):
        ord = Integer(ord)
    try:
        if _is_expression(ord) and ord == _ex().Infinity:
            if algorithm == "bsgs":
                return bsgs(base, a, bounds, identity=identity, inverse=inverse, op=op, operation="other")
            if algorithm == "lambda":
                return Integer(_dl_lambda(a, base, bounds, identity, inverse, op))
            if algorithm == "rho":
                raise ValueError("pollard rho algorithm does not work with infinite order elements")
            raise ValueError("unknown algorithm %s" % algorithm)
        ord = int(ord)
        if ord == 0:
            raise ArithmeticError("factorization of 0 is not defined")
        if base == power(base, 0) and a != base:
            raise ValueError
        f = list(factor(ord)) if abs(ord) > 1 else []
        l = [0] * len(f)
        mods = []
        running_mod = 1
        offset = 0
        if bounds:
            a = mult(a, power(base, -lb))
            offset = lb
            bound = ub - lb
        i = -1
        for i, (pi, ri) in enumerate(f):
            gamma = power(base, ord // pi)
            while gamma == power(gamma, 0) and ri > 0:
                ord //= pi
                ri -= 1
                gamma = power(base, ord // pi)
            if not bounds:
                bound = ord - 1
            running_bound = min(bound, pi ** ri - 1)
            j = -1
            for j in range(ri):
                temp_bound = min(running_bound, pi - 1)
                h = power(mult(a, power(base, -l[i])), ord // pi ** (j + 1))
                if algorithm not in ("bsgs", "rho", "lambda"):
                    raise ValueError("unknown algorithm %s" % algorithm)
                c = None
                if temp_bound == pi - 1 and op is _operator.mul:
                    c = _dl_rho_digit(gamma, h, pi)
                if c is not None:
                    pass
                elif algorithm == "bsgs":
                    c = bsgs(gamma, h, (0, temp_bound), identity=identity, inverse=inverse, op=op, operation="other")
                elif algorithm == "rho":
                    c = _dl_rho(h, gamma, pi, identity, inverse, op)
                else:
                    c = _dl_lambda(h, gamma, (0, temp_bound), identity, inverse, op)
                l[i] += c * pi ** j
                running_bound //= pi
                running_mod *= pi
                if running_mod > bound:
                    break
            mods.append(pi ** (j + 1))
            if running_mod > bound:
                break
        l = l[:i + 1]
        result = (crt(l, mods) + offset) % ord if l else offset % ord
        if verify and power(base, result) != original_a:
            raise ValueError
        return Integer(result)
    except ValueError:
        with_bounds = " with bounds %s" % (bounds,) if bounds else ""
        raise ValueError("no discrete log of %s found to base %s%s" % (original_a, base, with_bounds)) from None


discrete_log_generic = discrete_log
__all__ += ["bsgs", "discrete_log", "discrete_log_generic"]


def inverse_mod(a, m):
    """The inverse of a modulo m.

    EXAMPLES::

        sage: inverse_mod(3, 7), inverse_mod(17, 3120)
        (5, 2753)

    For integers, as Sage: in 0, ..., |m| - 1 for a negative modulus too,
    0 modulo +-1, ZeroDivisionError when there is none::

        sage: inverse_mod(3, -7), inverse_mod(5, -1)
        (5, 0)

    For large integers (from 2^9 bits of the smaller of a and m under
    CPython, 2^10 in the browser), the engine's::

        sage: inverse_mod(3^700, 2^1200 + 1) % 10^9
        443480982

    For a polynomial in one variable, its inverse_mod::

        sage: R.<v> = QQbar[]; inverse_mod(v, v^2 + 1)
        -v
        sage: x = polygen(QQ); inverse_mod(2*x + 1, x^2 + 1)
        -2/5*x + 1/5
    """
    if isinstance(a, int) and isinstance(m, int) and m != 0:
        if abs(m) == 1:
            return Integer(0)
        if _exact_int(a) and _exact_int(m) and _engine_size(a, m, _ENGINE_XGCD_MIN_BITS):
            x = _zz("zz_invmod", a, abs(m))["inv"]
            if x is not None:
                return Integer(int(x, 16))
        else:
            try:
                return Integer(_pow(int(a), -1, abs(int(m))))
            except ValueError:
                pass
        raise ZeroDivisionError("inverse of Mod(%s, %s) does not exist" % (a, m))
    if _is_expression(a):
        return inverse_mod(a._integer_(), m)
    if type(a).__name__ in _UNIVARIATE:
        # ([m], one polynomial in a list, is m)
        return a.inverse_mod(m[0] if isinstance(m, (list, tuple)) and len(m) == 1 and type(m[0]).__name__ in _UNIVARIATE else m)
    from _sage_nt_more import _inverse_mod_general
    return _inverse_mod_general(a, m)


def pow(base, exp, mod=None):
    """Python's pow for Sage's numbers: pow(a, b) is a^b, and pow(a, b, m) of integers is in
    0, ..., |m| - 1 (a^b itself for m = 0, as Sage's Integers).

    EXAMPLES::

        sage: pow(2, -1), pow(2, 3), pow(2, 3, 5), pow(2, 3, -5), pow(2, -1, 5)
        (1/2, 8, 3, 3, 3)
        sage: pow(2, -1, 4)
        Traceback (most recent call last):
        ...
        ZeroDivisionError: inverse of Mod(2, 4) does not exist
    """
    if isinstance(base, int) and isinstance(exp, int):
        if mod is None or (isinstance(mod, int) and mod == 0):
            return _pow(base, exp) if exp >= 0 else QQ(base) ** exp
        if isinstance(mod, int):
            if exp < 0:
                base, exp = inverse_mod(base, mod), -exp
            return _pow(base, exp, abs(mod))
    return _pow(base, exp) if mod is None else _pow(base, exp, mod)


# (polynomials in one variable over ZZ and QQ, a finite field or Z/n, a number field, AA, QQbar, a real or complex field)
_UNIVARIATE = ("Polynomial", "Polynomial_ff", "Polynomial_nf", "PolynomialInexact")


def power_mod(a, k, m):
    """a^k modulo m.

    EXAMPLES::

        sage: power_mod(2, 100, 101), power_mod(3, -1, 7)
        (1, 5)
        sage: R.<g> = GF(7)[]; power_mod(g, -3, g^2 + 2)
        2*g

    Polynomials are taken to their common ring, and the exponent is converted
    to an integer after the modulus is looked at, as Sage does::

        sage: x = polygen(QQ); power_mod(3, -1, x^2), power_mod(x, QQ(-1), 2*x + 1)
        (1/3, -2)
        sage: power_mod(x, 1/2, 0*x)
        Traceback (most recent call last):
        ...
        ZeroDivisionError: modulus must be nonzero

    A negative modulus, as Sage: exponents 0 and -1 in 0, ..., |m| - 1, others with m's sign::

        sage: power_mod(2, 0, -5), power_mod(2, -1, -5), power_mod(2, 3, -5)
        (1, 3, -2)
    """
    if (isinstance(k, _Fraction) or _is_expression(k)) and _exact_int(a) and _exact_int(m) and m:
        k = Integer(_int_value(k))
        if type(a) is int and type(m) is int:
            k = int(k)
    if _exact_int(a) and _exact_int(k) and _exact_int(m) and (k > 0 and m or k and m > 1):
        try:
            r = _pow(int(a), int(k), int(m))
            return r if type(a) is int and type(m) is int else _Integer(r)
        except ValueError:
            pass  # (not invertible: refused below)
    if type(a).__name__ in _UNIVARIATE or type(m).__name__ in _UNIVARIATE and (
            isinstance(a, int) or type(a).__name__ in ("NumberFieldElement", "AlgebraicNumber", "AlgebraicReal")
            or isinstance(a, _Fraction) and m.degree() <= 0):
        import _sage_frac_more
        r = _sage_frac_more.polynomial_power_mod(a, k, m)
        if r is not None:
            return r
    from _sage_nt_more import power_mod as _impl
    return _impl(a, k, m)


def _kronecker_int(x):
    import operator
    try:
        return operator.index(x)
    except TypeError:
        raise TypeError("unable to convert %s to an integer" % (x,)) from None


def kronecker_symbol(a, n):
    """The Kronecker symbol (a/n) for rational a and integer n: the Jacobi symbol for
    odd positive n, extended by (a/2) (0 for even a, 1 for a = +-1 mod 8, -1
    for a = +-3 mod 8), (a/-1) = sign of a and (a/0) = [a = +-1].

    EXAMPLES::

        sage: kronecker_symbol(2, 7), kronecker_symbol(3, -8), kronecker_symbol(-1, -1)
        (1, -1, -1)
        sage: [kronecker_symbol(a, 0) for a in (-1, 0, 1, 5)]
        [1, 0, 1, 0]
        sage: kronecker(5, 2), ZZ(6).kronecker(4)
        (-1, 0)
        sage: kronecker_symbol(1/2, 7), kronecker_symbol(1/2, 2)
        (1, 0)
    """
    n = int(Integer(n))
    if hasattr(a, "_rational_"):  # (an element of a number field)
        a = a._rational_()
    if isinstance(a, _Fraction):
        return _kronecker_symbol_int(int(a.numerator), n) * _kronecker_symbol_int(int(a.denominator), n)
    return _kronecker_symbol_int(_kronecker_int(a), n)


def _kronecker_symbol_int(a, n):
    if n == 0:
        return Integer(1 if abs(a) == 1 else 0)
    t = 1
    if n < 0:
        n = -n
        if a < 0:
            t = -t
    v = (n & -n).bit_length() - 1
    if v:
        if a % 2 == 0:
            return Integer(0)
        n >>= v
        if v % 2 and a % 8 in (3, 5):
            t = -t
    # the Jacobi symbol (a/n), n odd and positive, by reciprocity
    a %= n
    while a:
        while a % 2 == 0:
            a //= 2
            if n % 8 in (3, 5):
                t = -t
        a, n = n, a
        if a % 4 == 3 and n % 4 == 3:
            t = -t
        a %= n
    return Integer(t if n == 1 else 0)


kronecker = kronecker_symbol


def legendre_symbol(a, p):
    """The Legendre symbol (a/p) for an odd prime p: 0 when p divides a, 1
    when a is a nonzero square mod p, -1 otherwise.

    EXAMPLES::

        sage: legendre_symbol(2, 7), legendre_symbol(3, 7), legendre_symbol(14, 7)
        (1, -1, 0)
        sage: legendre_symbol(2, 9)
        Traceback (most recent call last):
        ...
        ValueError: p must be a prime
        sage: legendre_symbol(3, 2)
        Traceback (most recent call last):
        ...
        ValueError: p must be odd
    """
    p = Integer(p)
    if not is_prime(p):
        raise ValueError("p must be a prime")
    if p == 2:
        raise ValueError("p must be odd")
    return kronecker_symbol(a, p)


def jacobi_symbol(a, b):
    """The Jacobi symbol (a/b) for odd b: the product of the Legendre
    symbols (a/p) over the primes p dividing b, with multiplicity.

    EXAMPLES::

        sage: jacobi_symbol(5, 21), jacobi_symbol(2, 15), jacobi_symbol(0, 1)
        (1, 1, 1)
        sage: jacobi_symbol(5, 20)
        Traceback (most recent call last):
        ...
        ValueError: second input must be odd, 20 is not odd
    """
    from _sage_ff import IntegerMod
    parity = b._reduce_modulo(2) if isinstance(b, IntegerMod) else b % 2
    if parity == 0:
        raise ValueError("second input must be odd, %s is not odd" % b)
    return kronecker_symbol(a, b)


def crt(a, b, m=None, n=None):
    """crt(a, b, m, n): x with x = a mod m and x = b mod n; or crt([a...], [m...]).

    EXAMPLES::

        sage: crt(2, 3, 5, 7)
        17
        sage: crt([2, 3, 1], [5, 7, 9])
        262
    """
    from _sage_nt_more import CRT_list, _crt_pair
    if m is None:
        if not isinstance(a, list):
            raise TypeError("expected a list of residues")
        return CRT_list(a, b)
    v = (a, b, m, n)
    if any(isinstance(x, _Polynomial) for x in v) and any(_residue(x) or _other_ring(x) for x in v):
        raise TypeError("crt of polynomials over ZZ or QQ and elements of another ring is not available in sagebrush")
    return _crt_pair(a, b, m, n)[0]


def is_pseudoprime(n):
    """Whether n passes the probable prime test.

    EXAMPLES::

        sage: is_pseudoprime(2^89-1), is_pseudoprime(2047)
        (True, False)
    """
    from _sage_nt_more import is_pseudoprime as _impl
    return _impl(n)


def next_probable_prime(n):
    """Least probable prime strictly greater than n.

    EXAMPLES::

        sage: next_probable_prime(-7), next_probable_prime(13)
        (2, 17)
    """
    from _sage_nt_more import next_probable_prime as _impl
    return _impl(n)


def trial_division(n, bound=None):
    """Least prime factor up to bound, or abs(n) if none was found.

    EXAMPLES::

        sage: trial_division(-91), trial_division(91, 5)
        (7, 91)
    """
    from _sage_nt_more import trial_division as _impl
    return _impl(n, bound)


def carmichael_lambda(n):
    """Exponent of the multiplicative group of units modulo n.

    EXAMPLES::

        sage: carmichael_lambda(16), carmichael_lambda(45)
        (4, 12)
    """
    from _sage_nt_more import carmichael_lambda as _impl
    return _impl(n)


def squarefree_part(x):
    """Squarefree representative of the square class of x.

    EXAMPLES::

        sage: squarefree_part(0), squarefree_part(-12/5)
        (0, -15)
    """
    from _sage_nt_more import squarefree_part as _impl
    return _impl(x)


def fundamental_discriminant(D):
    """The discriminant of the quadratic field QQ(sqrt(D)); D itself for a square 0 and 1 for another square.

    EXAMPLES::

        sage: fundamental_discriminant(20), fundamental_discriminant(-1), [fundamental_discriminant(n) for n in (0, 9, 18, -12)]
        (5, -4, [0, 1, 8, -3])
    """
    D = squarefree_part(ZZ(D))
    return D if D % 4 == 1 or not D else 4 * D


def radical(n, *args, **kwds):
    """Product of distinct prime factors, with radical(0) = 0.

    EXAMPLES::

        sage: radical(-72), radical(1)
        (6, 1)
    """
    from _sage_nt_more import radical as _impl
    return _impl(n, *args, **kwds)


CRT = crt


def CRT_list(values, moduli=None):
    """Simultaneous congruences, given residues and moduli or modular elements.

    EXAMPLES::

        sage: CRT_list([1, 3], [4, 6]), CRT_list([Mod(1, 4), Mod(3, 6)])
        (9, 9)
    """
    from _sage_nt_more import CRT_list as _impl
    return _impl(values, moduli)


def cyclotomic_polynomial(n, var='x'):
    """The n-th cyclotomic polynomial over ZZ in the given variable.

    EXAMPLES::

        sage: cyclotomic_polynomial(12), cyclotomic_polynomial(3, 'w')
        (x^4 - x^2 + 1, w^2 + w + 1)
    """
    from _sage_nt_more import cyclotomic_polynomial as _impl
    return _impl(n, var)


def quadratic_residues(n):
    """Sorted squares modulo the absolute value of n, including zero.

    EXAMPLES::

        sage: quadratic_residues(-12)
        [0, 1, 4, 9]
    """
    from _sage_nt_more import quadratic_residues as _impl
    return _impl(n)


def solve_mod(eqns, modulus, solution_dict=False):
    """Solutions of polynomial congruences modulo a positive integer.

    Coordinates are modular integers in alphabetical variable order.
    With solution_dict=True each solution maps the variables to their values.

    EXAMPLES::

        sage: solve_mod([x^2 == 1], 8)
        [(1,), (3,), (5,), (7,)]
        sage: solve_mod([x^2 - 2], 7, solution_dict=True)
        [{x: 3}, {x: 4}]
    """
    from _sage_nt_more import solve_mod as _impl
    return _impl(eqns, modulus, solution_dict)


def rational_reconstruction(a, m, algorithm='fast'):
    """Recover a reduced fraction congruent to a modulo m with numerator
    and denominator bounded in absolute value by sqrt(abs(m)/2).

    EXAMPLES::

        sage: rational_reconstruction(26, 101)
        3/4
    """
    from _sage_nt_more import rational_reconstruction as _impl
    return _impl(a, m, algorithm)


def hilbert_symbol(a, b, p, algorithm='pari'):
    """Hilbert symbol of two rationals at a prime, or at infinity for p=-1.

    EXAMPLES::

        sage: hilbert_symbol(-3, -2, -1), hilbert_symbol(2, 3, 2)
        (-1, -1)
    """
    from _sage_nt_more import hilbert_symbol as _impl
    return _impl(a, b, p, algorithm)


def sum_of_k_squares(k, n):
    """Represent n by k nonnegative squares in increasing order, or raise ValueError.

    EXAMPLES::

        sage: sum_of_k_squares(5, 12), sum_of_k_squares(0, 0)
        ((0, 1, 1, 1, 3), ())
    """
    from _sage_nt_more import sum_of_k_squares as _impl
    return _impl(k, n)


def two_squares(n):
    """A pair (a, b) with a^2 + b^2 = n.

    EXAMPLES::

        sage: two_squares(65)
        (1, 8)
    """
    from _sage_nt_more import two_squares as _impl
    return _impl(n)


def three_squares(n):
    """Three nonnegative square roots representing n.

    EXAMPLES::

        sage: three_squares(42)
        (1, 4, 5)
    """
    from _sage_nt_more import three_squares as _impl
    return _impl(n)


def four_squares(n):
    """Four nonnegative square roots representing n.

    EXAMPLES::

        sage: four_squares(42)
        (1, 1, 2, 6)
    """
    from _sage_nt_more import four_squares as _impl
    return _impl(n)


class GAPError(ValueError):
    """Undefined rational operation in a Lucas sequence."""


def lucas_number1(n, P, Q):
    """First Lucas sequence with initial terms 0, 1 and recurrence P*u - Q*v.

    EXAMPLES::

        sage: lucas_number1(10, 1, -1), lucas_number1(-2, 3, 2)
        (55, -3/4)
    """
    from _sage_nt_more import lucas_number1 as _impl
    return _impl(n, P, Q)


def lucas_number2(n, P, Q):
    """Second Lucas sequence with initial terms 2, P.

    EXAMPLES::

        sage: lucas_number2(5, 3, 2)
        33
    """
    from _sage_nt_more import lucas_number2 as _impl
    return _impl(n, P, Q)


def falling_factorial(x, a):
    """Product of a consecutive terms starting at x and decreasing by one.

    EXAMPLES::

        sage: falling_factorial(-3, 4)
        360
    """
    from _sage_nt_more import falling_factorial as _impl
    return _impl(x, a)


def rising_factorial(x, a):
    """Product of a consecutive terms starting at x and increasing by one.

    EXAMPLES::

        sage: rising_factorial(3, 4)
        360
    """
    from _sage_nt_more import rising_factorial as _impl
    return _impl(x, a)


def multinomial(*ks):
    """Multinomial coefficient for a list of counts or separate arguments.

    EXAMPLES::

        sage: multinomial([2, 1, 3]), multinomial(2, 1, 3)
        (60, 60)
    """
    from _sage_nt_more import multinomial as _impl
    return _impl(*ks)


class _LazyQuadraticFormType(type):
    # isinstance(Q, QuadraticForm) asks the implementation class
    def __instancecheck__(cls, obj):
        from _sage_nt_more import QuadraticForm as _impl
        return isinstance(obj, _impl)

    def __subclasscheck__(cls, sub):
        from _sage_nt_more import QuadraticForm as _impl
        return issubclass(sub, _impl)


class QuadraticForm(metaclass=_LazyQuadraticFormType):
    """Sage's QuadraticForm (the implementation lives in _sage_nt_more, loaded on first use).

    EXAMPLES::

        sage: Q = QuadraticForm(ZZ, 2, [1, 0, 1]); isinstance(Q, QuadraticForm)
        True
    """

    def __new__(cls, *args, **kwds):
        from _sage_nt_more import QuadraticForm as _impl
        return _impl(*args, **kwds)


def binomial(n, k):
    if hasattr(n, "nrows") or type(n).__module__ in ("_sage_padic", "_sage_padic_ext"):
        raise TypeError("binomial requires a scalar that admits symbolic arithmetic")
    if n is None or k is None or isinstance(n, (bytes, list, tuple)) or isinstance(k, (list, tuple)) or (
            isinstance(k, bytes) and not isinstance(n, int)):
        raise TypeError("binomial requires numeric or symbolic arguments")
    if hasattr(n, "parent") and getattr(n.parent(), "characteristic", lambda: 0)():
        raise TypeError("cannot coerce arguments: positive characteristic not allowed in symbolic computations")
    if "Expression" in (type(n).__name__, type(k).__name__):
        from _sage_expr import _lifted
        r = _lifted(binomial, (n, k))
        if r is not None:
            return r
    if _residue(n) or (_residue(k) and not isinstance(n, int)):
        raise TypeError("cannot coerce arguments: positive characteristic not allowed in symbolic computations")
    if isinstance(k, str) and isinstance(n, int):
        try:
            k = int(ZZ(k))  # (a text has no type of number, the result has n's)
        except (ValueError, TypeError):
            pass
    if isinstance(n, str) or isinstance(k, str):
        raise TypeError("cannot coerce arguments: no canonical coercion from <class 'str'> to Symbolic Ring")
    if isinstance(k, bytearray):
        raise TypeError("cannot coerce arguments: no canonical coercion from <class 'bytearray'> to Symbolic Ring")
    if type(k).__name__ == "FiniteFieldElement":
        coeffs = k.list()
        if any(coeffs[1:]):
            raise TypeError("the binomial order must be in the prime subfield")
        k = coeffs[0]
    return _binom_general(n, k)


# (the types whose int() cuts a number that is not an integer)
_CONSTANTS = ("Expression", "AlgebraicReal", "AlgebraicNumber", "NumberFieldElement")


def _order_scalar(value):
    if _poly_like(value):
        try:
            return _own_constant(value)
        except TypeError:
            pass
    return value


def _binomial_order(n, k):
    from _sage_expr import _algebraic
    value = _ex()._any_number(k._s) if _is_expression(k) and k.is_numeric() else k
    try:
        order = _int_value(_order_scalar(value))
    except (TypeError, ValueError, OverflowError, NotImplementedError):  # (the last: a real too close to 0 or too large)
        if _real_kind(value) in ("rr", "float") and value != value and _real_kind(n) != "rdf":
            return None
        # A real field admits a complement with AA, but not with QQbar.
        if (_algebraic(n) and _real_kind(value)) or (_algebraic(value) and _real_kind(n)):
            from _sage_qqbar import QQbar
            if (n if _algebraic(n) else value).parent() is QQbar:
                raise TypeError("either m or x-m must be an integer") from None
        # Exact algebraic orders must themselves be integral.
        if _algebraic(n) and _is_expression(value):
            raise ValueError("unable to represent as an algebraic number") from None
        if (_algebraic(value) and not _real_kind(n)) or (_algebraic(n) and
                (isinstance(value, _Fraction) or hasattr(value, "_is_rational"))):
            if _algebraic(value) and not value._is_real():
                raise ValueError("Cannot coerce algebraic number with nonzero imaginary part to algebraic real") from None
            if not _algebraic(value) and hasattr(value, "_is_rational") and not value._is_rational():
                raise ValueError("An algebraic binomial order must be an integer.") from None
            raise ValueError("Cannot coerce non-integral Algebraic Real %s to Integer" % value) from None
        a = _ex()._any_number(n._s) if _is_expression(n) and n.is_numeric() else n
        real_pair = ((_real_kind(a) and (isinstance(value, _Fraction) or _real_kind(value)))
                     or (_real_kind(value) and isinstance(a, (int, _Fraction))))
        try:
            if real_pair:
                return _int_value(a - value)
            a = _real_qq(a) if _real_kind(a) else a
            b = _real_qq(value) if _real_kind(value) else value
            return _int_value(_order_scalar(a - b))
        except (TypeError, ValueError, OverflowError) as err:
            if real_pair and isinstance(err, (ValueError, OverflowError)):
                raise
            if (_poly_like(n) or (_poly_like(k) and _order_scalar(k) is k)
                    or (_is_expression(k) and not k.is_numeric())
                    or (_real_kind(n) and n != n)
                    or (_is_expression(n) and not n.is_numeric())):
                return None
            raise TypeError("either m or x-m must be an integer") from None
    if (order > 1 and _real_kind(k) and _is_expression(n)
            and not n.is_numeric() and n._s not in ("c+", "c-")):
        name = "RealLiteral" if "Literal" in type(k).__name__ else "RealNumber"
        raise TypeError("'sage.rings.real_mpfr.%s' object cannot be interpreted as an integer" % name)
    return order


def _int_kind(n, k=None):
    """The type of an integer result from an integer n and k: Python's own
    numbers give an int, anything of Sage's an Integer, as Sage's
    binomial(int(5), Integer(2)) is Integer(10) and binomial(int(5), 2.0r) is 10."""
    from _sage_lang import RealNumber
    from _sage_rdf import RealDoubleElement
    def python_int(x):
        return isinstance(x, int) and (_Integer is None or not isinstance(x, _Integer))
    own = python_int(k) or isinstance(k, float) and not isinstance(k, (RealNumber, RealDoubleElement))
    if not own and _real_kind(k):
        try:
            _int_value(k)
        except (TypeError, ValueError, OverflowError, NotImplementedError):
            return type(n)  # (the order was n - k, rounded: Sage gives n's own type)
    return int if own and python_int(n) else Integer


def _symbolic(a):
    """Whether a is a symbolic expression with variables."""
    return _is_expression(a) and bool(a._names())


def _symbolic_fun(name, *args):
    from _sage_expr import Expression, _expr, _call
    return Expression(_call("fun", name, *[_expr(a)._s for a in args])[0])


def _comb_bits(N, m):
    """An upper bound on the bits of binomial(N, m), 0 <= m <= N: from
    binomial(N, m) <= (e N / m)^m, and a margin."""
    if m == 0:
        return 64
    return int(m * (_math.log2(N) - _math.log2(m) + 1.4427)) + 128


def _real_of(one, v):
    # (an exact integer in n's field: a float or RDF past its range is an
    # infinity, as Sage's)
    try:
        return one * v
    except OverflowError:
        return one * (float("inf") if v > 0 else float("-inf"))


def _binom_general(n, k):
    # (k as given, for the result's type: k is made an int below)
    order = _binomial_order(n, k)
    if order is None:
        if _is_expression(n) and n._s in ("c+", "c-"):
            if _symbolic(k):
                raise RuntimeError("indeterminate expression: infinity * f(x) encountered.")
            raise NotImplementedError("nonintegral binomial order at infinity is unavailable")
        val = _ex()._any_number(k._s) if _is_expression(k) else k
        if _real_kind(val) and val != val:
            from _sage_rdf import RDF
            return _symbolic_fun("@binomial", RDF(n) if type(n) is float else n, k)
        return _symbolic_fun("binomial", _ex().SR(n) if _poly_like(n) else n, _ex().SR(k) if _poly_like(k) else k)
    if isinstance(n, int):
        return _int_kind(n, k)(_choose_integer(int(n), order))
    if isinstance(n, _Fraction):
        return _q(_choose_rational(_Fraction(n), order))
    kind = _real_kind(n)
    if kind:
        field = float if kind == "float" else n.parent()
        try:
            a = _real_qq(n)
        except ValueError:
            if n != n:
                return n if order > 0 else field(int(order == 0))
            raise ValueError("cannot convert NaN or infinity to Pari float") from None
        # rewritten from public sources: Sage 10.10 printed answers (width)
        if a.denominator == 1 and a >= 0:
            order = min(order, int(a) - order)
        if order > 0 and order.bit_length() > 64:
            raise OverflowError("m must fit in an unsigned long")
        result = _choose_rational(_Fraction(a), order)
        try:
            return field(_q(result))
        except OverflowError:
            if kind not in ("float", "rdf"):
                raise
            return field(float("inf") if result > 0 else float("-inf"))
    if isinstance(n, complex) or type(n).__name__ in ("ComplexNumberMP", "ComplexDoubleElement"):
        a, b = n.real, n.imag
        x, y = (_Fraction(_real_qq(t() if callable(t) else t)) for t in (a, b))
        cost = sum(z.numerator.bit_length() + z.denominator.bit_length() for z in (x, y))
        _choose_room(max(order, 0) * (cost + 2 * order.bit_length()))
        u, v = _Fraction(int(order >= 0)), _Fraction(0)
        for i in range(order):
            u, v = (u * (x - i) - v * y) / (i + 1), (v * (x - i) + u * y) / (i + 1)
        if type(n) is complex:
            return complex(float(u), float(v))
        return n.parent()(_q(u), _q(v))
    if _is_expression(k) and order <= 0 and k.is_numeric():
        value = _ex()._any_number(k._s)
        if _real_kind(value):
            if order < 0 and type(n).__name__ == "AlgebraicReal":
                return _ex()._expr(value.parent()(0))
            k = value
    if _is_expression(n):
        if n._s in ("c+", "c-"):
            if order <= 0:
                raise NotImplementedError("finite sign classes in the infinity ring are unavailable")
            return n if order % 2 else _ex().infinity
        if _real_kind(k) and (order < 0 or order == 0 and not n.is_numeric()):
            field = float if _real_kind(k) == "float" else k.parent()
            return _ex()._expr(field(int(order == 0)))
        value = _ex()._any_number(n._s)
        if n._s.startswith("z"):
            result = _binom_general(value, order)
            return result if n._gaussian else _ex().SR(result)
        if value is not None:
            return _ex()._expr(_binom_general(value, order))
    if order <= 1:
        return n if order == 1 else n.parent()(int(order == 0))
    sums = None
    if _poly_like(n) and n.parent().base_ring() is ZZ:
        # In a falling product of sums, print translates in descending
        # order, including the factor whose constant coefficient is zero.
        if type(n).__name__ == "MPolynomial" and sum(any(e) for e in n._d) > 1:
            sums = []
        n = _ex().SR(n)
    if order > 10**4 and _is_expression(n):
        # (so long a product stays unexpanded: the same value, and a number put in for n is quick)
        return _symbolic_fun("binomial", n, order)
    _choose_room(order * (512 + order.bit_length()))
    def product(low, high):
        # (in halves: factor by factor the time would grow with the square of their number)
        if high - low == 1:
            term = n - low if low else n
            if sums is not None:
                sums.append("(%s)" % term)
            return term
        middle = (low + high) // 2
        return product(low, middle) * product(middle, high)
    numerator = product(0, order)
    denominator = _math.factorial(order)
    result = numerator / denominator
    if sums is not None:
        result._repr = "1/%s*" % denominator + "*".join(sums)
    return result


def _choose_room(bits):
    from _capacity import heap_figure
    need = (bits + 7) // 8
    limit = heap_figure() // 4
    if need > limit:
        from _memguard import memory_guard
        raise memory_guard("Binomial coefficient", need, limit, "one computation")


def _choose_integer(n, k):
    if k < 0 or 0 <= n < k:
        return 0
    sign = -1 if n < 0 and k % 2 else 1
    top = k - n - 1 if n < 0 else n
    m = min(k, top - k)
    if not m:
        return sign
    _choose_room(m * (top.bit_length() - m.bit_length() + 3))
    return sign * _math.comb(top, m)


def _choose_rational(x, k):
    if x.denominator == 1:
        return _Fraction(_choose_integer(int(x), k))
    if k < 0:
        return _Fraction(0)
    _choose_room(k * (x.numerator.bit_length() + x.denominator.bit_length() + 2 * k.bit_length()))
    value = _Fraction(1)
    for i in range(k):
        value *= (x - i) / (i + 1)
    return value


def random_vector(ring, degree=None, *args, **kwds):
    """A random vector of the given length over a ring.

    EXAMPLES::

        sage: v = random_vector(GF(13), 5); v.parent()
        Vector space of dimension 5 over Finite Field of size 13
    """
    if degree is None:
        ring, degree = ZZ, ring
    if repr(ring) == "Integer Ring":
        import random as _r
        return vector(ZZ, [_r.randint(-2, 2) for _ in range(int(degree))])
    from _sage_free_module import VectorSpace
    return VectorSpace(ring, int(degree)).random_element()


def tmp_filename(name="tmp_", ext=""):
    """A fresh temporary file name.

    EXAMPLES::

        sage: tmp_filename(ext=".tex").endswith(".tex")
        True
    """
    import random
    try:
        import tempfile
        import os
        fd, path = tempfile.mkstemp(prefix=name, suffix=ext)
        os.close(fd)
        return path
    except Exception:
        return "/tmp/%s%08x%s" % (name, random.getrandbits(32), ext)


def tmp_dir(name="dir_", ext=""):
    """A fresh temporary directory.

    EXAMPLES::

        sage: tmp_dir().endswith("/")
        True
    """
    import random
    try:
        import tempfile
        return tempfile.mkdtemp(prefix=name, suffix=ext) + "/"
    except Exception:
        return "/tmp/%s%08x%s/" % (name, random.getrandbits(32), ext)


def catalan_number(n):
    """The n-th Catalan number binomial(2n, n)/(n + 1).

    EXAMPLES::

        sage: [catalan_number(k) for k in [1..10]]
        [1, 2, 5, 14, 42, 132, 429, 1430, 4862, 16796]
    """
    # (n converted as Integer(n) converts it: 1/2 and 0.5 are refused, not
    # truncated; binomial(2n, n)/(n + 1) is -1/2 at n = -1 and 0 below, as
    # Sage's, B71-F1/F23)
    n = _index_value(n)
    if n == -1:
        return QQ(-1) / 2
    if n < 0:
        return Integer(0)
    return Integer(_math.comb(2 * n, n) // (n + 1))


def product(x, *args, **kwds):
    """The product of the elements of x, as prod(); or product(f, k, a, b), that of the values of f for k = a, ..., b.

    EXAMPLES::

        sage: product([1, 2, 3]), product([2, 3], 7), product([])
        (6, 42, 1)
        sage: var('k'); product(1 + 1/k, k, 1, 4), product(k, k, 3, 1)
        k
        (5, 1)
    """
    if len(args) < 3 and "b" not in kwds:
        return prod(x, *args)  # (Sage: a start only by its place)
    return _symbolic_product(x, *args, **kwds)


def _symbolic_product(f, k, a, b, algorithm="maxima", hold=False):
    if algorithm not in ("maxima", "giac", "sympy", "mathematica"):
        raise ValueError("unknown algorithm: %s" % (algorithm,))
    if hold:
        raise NotImplementedError("product(hold=True), a product that stays unevaluated, is not available in Sagebrush yet")
    x, v = f, k
    try:
        a, b = _index_value(a), _index_value(b)
    except (TypeError, ValueError):
        raise NotImplementedError("a symbolic product with bounds that aren't integers is not available in Sagebrush yet") from None
    f = _ex().SR(x)
    r = _ex().SR(prod([f.subs({v: i}) for i in range(a, b + 1)]))
    return r.pyobject() if r.is_numeric() else r


def det(x):
    """The determinant of the matrix x.

    EXAMPLES::

        sage: det(matrix(QQ, [[1, 2], [3, 4]])), det(matrix(GF(7), [[1, 2], [3, 5]]))
        (-2, 6)
    """
    return x.det()


def sum(*args, **kw):
    """Python's sum of an iterable, or Sage's symbolic sum: sum(f, k, a, b).

    EXAMPLES::

        sage: sum([1, 2, 3]), sum(i^2 for i in range(4))
        (6, 14)
        sage: var('k n'); sum(k, k, 1, n)
        (k, n)
        1/2*n^2 + 1/2*n
        sage: v = vector([1, 2]); sum([v]) is v, sum([v, v])
        (True, (2, 4))
    """
    if len(args) >= 4:
        return _ex().symbolic_sum(*args, **kw)
    return add(*args, **kw)


# bernoulli(n) from the engine (engine/bigint exact.rs, the table its zeta
# values share) from this even n on: measured through the engine's JSON call
# against the Akiyama-Tanigawa loop below (TIMING in the PR); the loop is
# quadratic in n on numbers of n log n bits, the table's per-call cost is the
# reply once made.
_ENGINE_BERNOULLI_MIN = 32


def bernoulli(n):
    """The Bernoulli number B_n (B_1 = -1/2).

    EXAMPLES::

        sage: [bernoulli(n) for n in range(7)]
        [1, -1/2, 1/6, 0, -1/30, 0, 1/42]

    From n = 32 on, the engine's (its Bernoulli table, made once)::

        sage: bernoulli(100).denominator(), bernoulli(1000).denominator()
        (33330, 342999030)
    """
    n = _index_value(n)
    if n < 0:
        raise ValueError("n must be nonnegative")
    if n == 1:
        return _q(_Fraction(-1, 2))
    if n % 2:
        return Integer(0)
    if n >= _ENGINE_BERNOULLI_MIN:
        # (the engine's table: Brent and Harvey's tangent numbers, made once per
        # thread and admitted; B_n in hexadecimal, lowest terms already)
        from _sagebrush_lib._engine import call
        r = call("bernoulli", n=n)
        return _q(_Fraction(int(r["num"], 16), int(r["den"], 16)))
    # Akiyama-Tanigawa (gives B_1 = +1/2; only even n reach here)
    a = [_Fraction(1, m + 1) for m in range(n + 1)]
    for m in range(n + 1):
        for j in range(m, 0, -1):
            a[j - 1] = j * (a[j - 1] - a[j])
        if m == n:
            break
        a = a[:]
    return _q(a[0])


# (the most bits a factorial may have: an integer of the runtime has no more)
_FACTORIAL_BITS = 1 << 30


def _check_factorial_size(n):
    """OverflowError when the factorial of n >= 0 could be past the limit,
    from n! < sqrt(2 pi n) (n/e)^n e^(1/(12 n)) (DLMF 5.6.1): known before
    anything is multiplied."""
    if n > 1:
        bits = float(n) * _math.log2(float(n) / _math.e) + _math.log2(2 * _math.pi * float(n)) / 2 + 2
        if bits > _FACTORIAL_BITS:
            raise OverflowError("factorial(%s) has about %.3g bits; Sagebrush's integers have at most %d" % (n, bits, _FACTORIAL_BITS))


def _int_factorial(n, message="factorial only defined for nonnegative integers"):
    if n < 0:
        raise ValueError(message)
    _check_factorial_size(n)
    try:
        return Integer(_math.factorial(n))
    except MemoryError:
        raise OverflowError("factorial(%s) does not fit in the memory of this session" % n) from None


def _held_factorial(n):
    """factorial(n), n an integer or a constant, left unevaluated."""
    from _sage_expr import Expression
    # (the engine would evaluate it: n is put into an expression it already made)
    n = _ex().SR(n)._s
    s = _symbolic_fun("factorial", -1)._s
    if type(n) is not str:             # (an algebraic number: as a rational one, or kept with its name)
        from _sage_expr_atoms import _function_argument, _with_atoms
        atoms, n = n.atoms, _function_argument(n)
        return Expression(_with_atoms(s.replace(_ex().SR(-1)._s, n), atoms))
    return Expression(s.replace(_ex().SR(-1)._s, n))


def _factorial_rounded(x, p, out):
    """x! = Gamma(x + 1) for a rational x with p bits, not a negative integer,
    given to out (a conversion that rounds to nearest), correctly rounded:
    bounds of the value, closer and closer, until out gives one answer."""
    if abs(x) < QQ(1) / (1 << p + 4):
        # (0 < 1 - x! < x for x > 0 and 0 < x! - 1 < -2 x for x < 0: a number that close to 1 on the same side is
        # rounded alike in every direction, where x + 1 itself would need many bits)
        return out(1 - QQ((x > 0) - (x < 0)) / (1 << p + 4))
    def largest():
        # (past every exponent: +infinity or, rounding down, the largest number)
        return out(2) ** (1 << 63) if getattr(out, "_rnd", "RNDN") in ("RNDD", "RNDZ") else out(_ex().oo)
    if x >= 1 << 58:
        return largest()
    if x <= -(1 << 57):
        # (below every exponent: 0, or the number next to it where the rounding leads away from 0)
        neg = int(_math.floor(-x)) % 2 == 1
        if getattr(out, "_rnd", "RNDN") == "RNDN":
            return -out(0) if neg else out(0)
        from _sage_real import RealNumberMP, _underflow
        return RealNumberMP(out, *_underflow(neg, 1, 1, -(1 << 63), out._rnd, p))
    # (enough bits for x + 1 exactly)
    prec = 2 * p + 80
    while True:
        # (the bounds go through the nearest-rounding field of their precision:
        # out would round one of a directed field in that field's direction)
        lo, hi = (out(RealField(prec)((RealField(prec, rnd=r)(x) + 1).gamma())) for r in ("RNDD", "RNDU"))
        if lo == hi:
            return lo
        if x > 1 << 50 and hi == out(_ex().oo):
            return largest()
        prec *= 2


def _increasing_gamma(G, lo, hi):
    """Gamma on [lo, hi], lo >= 2, in the interval field G."""
    need = int(G.prec()) + (lo.denominator * hi.denominator).bit_length() + int(lo + hi).bit_length()
    a, b = (RealField(need, rnd=r)(y).gamma() for r, y in (("RNDD", lo), ("RNDU", hi)))
    return G(a.exact_rational(), b.exact_rational())


def _sine_of_pi(G, lo, hi):
    """sin(pi t) for t in [lo, hi], inside of (0, 1), in the interval field G."""
    half = QQ(1) / 2
    down, up = (RealField(int(G.prec()) + 10, rnd=r) for r in ("RNDD", "RNDU"))
    # (it increases up to 1/2 and is that of 1 - t)
    u, v = sorted((min(lo, 1 - lo), min(hi, 1 - hi)))
    low = (down.pi() * down(u)).sin()
    top = up(1) if lo <= half <= hi else (up.pi() * up(v)).sin()
    return G(low.exact_rational(), top.exact_rational())


def _interval_factorial(x):
    """An interval holding Gamma(y + 1) for each y in x."""
    x._finite()
    lo, hi = x._lo + 1, x._hi + 1
    F = x.parent()
    if min(_math.floor(hi), 0) >= lo:
        # (a pole: the whole line, which this field's intervals can't be)
        raise NotImplementedError("the factorial of the interval %s, which holds a pole, is not available in Sagebrush yet" % x)
    # (Gamma increases from 2 on; Gamma(y) = Gamma(y + k)/(y (y + 1) ... (y + k - 1)), DLMF 5.5.1)
    k = max(0, _math.ceil(2 - lo))
    if max(k, hi) > 70000:
        # (this field's ends are exact fractions of at most 2^20 bits)
        raise NotImplementedError("the factorial of the interval %s is not available in Sagebrush yet" % x)
    p = F.prec() + 30 + 2 * k.bit_length()
    if k > 200 and hi < 0:
        # (Gamma(y) = pi/(sin(pi y) Gamma(1 - y)), DLMF 5.5.3, where Gamma(1 - y) increases with -y)
        G = RealIntervalField(p + 20)
        n = _math.floor(lo)
        s = _sine_of_pi(G, lo - n, hi - n) * _increasing_gamma(G, 1 - hi, 1 - lo)
        r = G(_ex().pi) / (-s if n % 2 else s)
        return F(r.lower().exact_rational(), r.upper().exact_rational())
    G = RealIntervalField(p)
    if 0 < lo < 2:
        # (Gamma decreases up to x0 = 1.4616321449..., where it is 0.885603194410888..., and increases from there,
        # DLMF 5.4.19 and 5.4.20)
        ends = [_increasing_gamma(G, y + 2, y + 2) / G(y) / G(y + 1) for y in (lo, hi)]
        low = min(e.lower().exact_rational() for e in ends)
        if 100 * lo < 147 and 100 * hi > 146:
            low = min(low, QQ(885603194410888) / 10**15)
        return F(low, max(e.upper().exact_rational() for e in ends))
    r = _increasing_gamma(G, lo + k, hi + k)
    for i in range(k):
        r = r / G(QQ(lo + i), QQ(hi + i))
    return F(r.lower().exact_rational(), r.upper().exact_rational())


def _real_factorial(x):
    """The factorial of x in RR, RealField(p), RDF or float, there."""
    kind = _real_kind(x) or "rr"
    # (the number that x is: a field of more bits would read the digits of a
    # typed decimal again, and 4.3 isn't 43/10 in RR)
    try:
        q = (x if kind == "rr" else RR(float(x))).exact_rational()
    except ValueError:
        if x != x:
            return x if kind == "rdf" else _held_factorial(_ex().SR(float("nan")))
        if x > 0:
            return x
        if kind == "rr":
            return _ex().SR(float("nan"))
        # (0.0 in Sage; there are poles at all of -1, -2, ...: no limit)
        raise ValueError("factorial has no value at -infinity") from None
    if q < 0 and q.denominator() == 1:
        # (-1 like the others: Sage's +infinity there is the limit from the right only)
        return x.parent()(float("nan")) if kind == "rdf" else _ex().SR(float("nan"))
    if kind == "rr":
        return _factorial_rounded(q, x.parent().prec(), x.parent())
    v = _factorial_rounded(q, 53, float)
    if kind == "rdf":
        return x.parent()(v)
    if v in (float("inf"), float("-inf")):
        raise OverflowError("math range error")
    return v


def _complex_gamma(X, Y, W):
    """Gamma(X + i Y) for rational X and Y != 0 as (real part, imaginary part,
    modulus), in RealField(W + ...), each with an error below modulus/2^W;
    None where the working field's exponents don't suffice."""
    from _sage_real import _bernoulli_list
    reflect = X < QQ(1) / 2
    if reflect:
        # (Gamma(z) Gamma(1 - z) = pi/sin(pi z), DLMF 5.5.3)
        X0, Y0, X, Y = X, Y, 1 - X, -Y
    size = max(abs(X), abs(Y))
    size = max(0, int(size.numerator).bit_length() - int(size.denominator).bit_length() + 1)
    # (log Gamma(z) is about z log z: that many bits stand before its point)
    P = W + 40 + 2 * size + size.bit_length()
    R = RealField(P)
    N = int(P * 0.35) + 10
    # (z (z + 1) ... until |z| >= N, in integers: a + i b over 2^k)
    unit = 1 << P
    x, y = int(_math.floor(X * unit)), int(_math.floor(Y * unit))
    a, b, k, big = unit, 0, P, N * unit
    while x * x + y * y < big * big:
        a, b, k = a * x - b * y, a * y + b * x, k + P
        cut = max(abs(a), abs(b)).bit_length() - P - 20
        if cut > 0:
            a, b, k = a >> cut, b >> cut, k - cut
        x += unit
    # Stirling's series, DLMF 5.11.1: (z - 1/2) log z - z + log(2 pi)/2 + sum of B_2k/(2k (2k - 1) z^(2k - 1))
    # (the powers of N/z, which stay below 1, and the coefficients over those of N: B_2k alone is large)
    n = x * x + y * y
    u, v = (N * x << 2 * P) // n, -(N * y << 2 * P) // n
    u2, v2 = (u * u - v * v) >> P, (2 * u * v) >> P
    sr = si = 0
    bern = _bernoulli_list(2 * N + 2)
    for j in range(1, N):
        q = bern[2 * j]
        c, d = int(q.numerator), int(q.denominator) * 2 * j * (2 * j - 1) * N ** (2 * j - 1)
        tr, ti = u * c // d, v * c // d
        sr, si = sr + tr, si + ti
        if abs(tr) + abs(ti) < 3:
            break
        u, v = (u * u2 - v * v2) >> P, (u * v2 + v * u2) >> P
    scale = R(2) ** -P
    x, y = R(x) * scale, R(y) * scale
    lx, arg = (x * x + y * y).log() / 2, _angle(y, x)
    h = x - R(1) / 2
    lr = h * lx - y * arg - x + (2 * R.pi()).log() / 2 + R(sr) * scale
    li = h * arg + y * lx - y + R(si) * scale
    # exp(lr + i li)/((a + i b)/2^k)
    a, b = R(a) * R(2) ** -k, R(b) * R(2) ** -k
    c, d = li.cos(), li.sin()
    g, h = (c * a + d * b), (d * a - c * b)
    if not reflect:
        m = lr.exp() / (a * a + b * b)
        re, im, mod = m * g, m * h, m * (a * a + b * b).sqrt()
    else:
        # (sin(pi (n + t + i Y)) = (-1)^n (sin(pi t) cosh(pi Y) + i cos(pi t) sinh(pi Y)), t exact)
        n = int(_math.floor(X0 + QQ(1) / 2))
        t, w = R.pi() * R(X0 - n), R.pi() * R(Y0)
        p, q = t.sin() * w.cosh(), t.cos() * w.sinh()
        if n % 2:
            p, q = -p, -q
        # pi (a + i b)/((p + i q) exp(lr + i li))
        m = R.pi() / (lr.exp() * (p * p + q * q))
        g, h = c * a + d * b, c * b - d * a
        re, im = m * (g * p + h * q), m * (h * p - g * q)
        mod = m * ((a * a + b * b) * (p * p + q * q)).sqrt()
    if not (mod.is_infinity() or mod.is_NaN() or not mod or re.is_infinity() or im.is_infinity()):
        return re, im, mod


def _angle(y, x):
    """The angle of x + i y, x > 0."""
    return (y / x).arctan() if abs(y) <= x else (y.parent().pi() / 2 - (x / abs(y)).arctan()) * (1 if y > 0 else -1)


def _complex_factorial_parts(x, y, p):
    """(re, im) in RealField(p) of Gamma(x + 1 + i y) for rational x and y != 0
    with p bits, each part correctly rounded to nearest; "large" or "small"
    where its modulus is outside of every exponent."""
    F = RealField(p) if p != 53 else __import__("_sage_lang")._rr_mp()
    X = x + 1
    size = max(abs(X), abs(y))
    if size >= 1 << 50:
        # (log |Gamma(z)| = (X - 1/2) log |z| - |y| arg z - X + O(1), but next to the negative axis, where it is
        # less than the logarithm of 1/|y| more)
        R = RealField(100)
        m = R(size)
        a, b = R(X) / m, R(abs(y)) / m
        arg = _angle(b, abs(a)) if a else R.pi() / 2
        if a < 0:
            arg = R.pi() - arg
        log = a * (m.log() + (a * a + b * b).log() / 2 - 1) - b * arg
        if abs(log * m) > R(2) ** 61.55:
            return "large" if log > 0 else "small"
    near = QQ(1) / (1 << 2 * p + 60)
    sr = si = 1
    if abs(y) < near:
        # (Gamma(X + i y) is real part + i y (derivative) but for a relative y^2/2^(-2 p), and at a pole
        # c/(i y) + c' likewise: from a larger y, one part scaled)
        near = near if y > 0 else -near
        si = near / y if X <= 0 and X.denominator() == 1 else y / near
        exact, y = y, near
    small = max(0, int(y.denominator()).bit_length() - int(abs(y.numerator())).bit_length())
    W = p + 40 + 2 * small
    while True:
        g = _complex_gamma(X, y, W)
        if g is None:
            raise NotImplementedError("the factorial of a number of this size is not available in Sagebrush yet")
        parts = []
        for v, s in zip(g, (sr, si)):
            R = v.parent()
            e = g[2] * R(2) ** -W
            if si != 1:
                e = e + abs(v) * R(2) ** -(2 * p + 50)
            lo, hi = F((v - e) * R(s)), F((v + e) * R(s))
            if lo != hi or not lo and v:
                break
            parts.append(lo)
        else:
            return parts
        if si != 1 and W > 8 * p + 1000:
            # (next to a rounding boundary: at the number itself)
            y, si = exact, 1
            W = p + 40 + 2 * (int(y.denominator()).bit_length() - int(abs(y.numerator())).bit_length())
        W += W // 2


def _complex_factorial(z):
    """The factorial of z in CC, CDF, ComplexField(p) or complex, there."""
    make = z.parent() if hasattr(z, "parent") else complex
    re, im = _part(z, "real"), _part(z, "imag")
    from _sage_real import ComplexNumberMP, _cc_from_mp, _cc_mp
    double = make is complex or type(z).__name__ == "ComplexDoubleElement"
    p = 53 if double else int(make.prec())
    if im == 0:
        if type(z).__name__ == "ComplexDoubleElement" and re in (float("inf"), float("-inf")):
            raise OverflowError("cannot convert float infinity to integer")
        if not double and (re != re or re.is_infinity()):
            raise ValueError("cannot convert NaN or infinity to Pari float")
        v = _real_factorial(re if hasattr(re, "parent") else RR(re))
        if double and not _is_expression(v) and v == v and re < float("inf") and abs(float(v)) == float("inf"):
            raise _double_overflow()
        if _is_expression(v) or v.is_infinity() or v != v and re == re:
            # (a pole or past the range: the unsigned infinity)
            from _sage_expr import Expression
            return Expression("cu")
        if double or p != 53:
            return make(v)
        # (an element of RR may be past the doubles)
        parts = [_cc_mp()._R(v), _cc_mp()._R(0)]
        return _cc_from_mp(ComplexNumberMP(_cc_mp(), *parts))
    if double and not (abs(float(re)) < float("inf") and abs(float(im)) < float("inf")):
        raise ValueError("cannot convert float %s to integer" % ("NaN" if re != re or im != im else "infinity"))
    try:
        x, y = (RR(float(t)).exact_rational() if double else t.exact_rational() for t in (re, im))
    except ValueError:
        raise ValueError("cannot convert NaN or infinity to Pari float") from None
    parts = _complex_factorial_parts(x, y, p)
    if parts == "large":
        if double:
            raise _double_overflow()
        from _sage_expr import Expression
        return Expression("cu")
    if parts == "small":
        return make(0, 0)
    if double:
        a, b = (float(t) for t in parts)
        if max(abs(a), abs(b)) == float("inf"):
            raise _double_overflow()
        return make(a, b)
    return ComplexNumberMP(make, *parts) if p != 53 else _cc_from_mp(ComplexNumberMP(_cc_mp(), *parts))


def _double_overflow():
    from _sage_numfun import PariError
    return PariError("overflow in t_REAL->double conversion")


def _no_factorial(n):
    """factorial's TypeError for an n that has no place in SR, with Sage's text."""
    if _residue(n):
        return TypeError("cannot coerce arguments: positive characteristic not allowed in symbolic computations")
    # (the type where n has no parent of its own: parent() puts a Fraction in QQ)
    P = parent(n) if hasattr(n, "parent") else type(n)
    return TypeError("cannot coerce arguments: no canonical coercion from %s to Symbolic Ring" % (P,))


_TOWER = ("_TowerPolynomial", "MPolynomial", "Polynomial", "PolynomialInexact", "Polynomial_ff", "Polynomial_nf")


def _tower_constant(n):
    """The number a constant n of QQ['u']['t'], Frac(QQ['u'])['t'], ... is, in
    the ring at the bottom, or None for an n that isn't constant."""
    def value(n):
        kind = type(n).__name__
        if kind in _TOWER:
            return value(n.constant_coefficient()) if n.degree() <= 0 else None
        if kind in ("FractionFieldElement", "MFraction"):
            a, b = value(n.numerator()), value(n.denominator())
            return None if a is None or b is None else a if b == 1 else QQ(a) / QQ(b) if isinstance(a, (int, _Fraction)) else a / b
        return n
    c = value(n)
    if isinstance(c, (int, _Fraction)):
        # (an integer over ZZ, else a rational number: -1 has no factorial there, and a pole here)
        B = n.parent()
        while B is not ZZ and B is not QQ:
            B = B.base_ring()
        c = QQ(c)
        if B is ZZ and c.denominator() == 1:
            return int(c)
    return c


def _symbolic_tower(n):
    """n, a polynomial or fraction over polynomials, as an expression, or
    factorial's TypeError."""
    def expression(n):
        kind = type(n).__name__
        if kind == "_TowerPolynomial":
            t = _ex().SR.var(n.parent().variable_name())
            return sum((expression(c) * t**i for i, c in enumerate(n.list()) if c), _ex().SR(0))
        if kind == "MFraction":
            return expression(n.numerator()) / expression(n.denominator())
        return _ex().SR(n)
    try:
        return _ex().SR(n)
    except TypeError:
        pass
    try:
        return expression(n)
    except TypeError:
        raise _no_factorial(n) from None


def _symbolic_polynomial(f):
    """The polynomial f as an expression, or factorial's TypeError."""
    try:
        return _ex().SR(f)
    except TypeError:
        c = f.constant_coefficient()
        raise _no_factorial(c if _residue(c) else f) from None


def factorial(n, algorithm=None, hold=False):
    """n! = Gamma(n + 1): the exact product for an integer n >= 0, Gamma's
    value for another number, factorial(n) unevaluated for a symbolic n.
    With algorithm= ('gmp' or 'pari'; both the same product here) n must be an
    integer.  In the real and complex fields the result is correctly rounded,
    in RealField(p) in the direction of the field.

    EXAMPLES::

        sage: factorial(6), factorial(12/2), factorial(5/2)
        (720, 720, 15/8*sqrt(pi))
        sage: factorial(x + 2), factorial(5, hold=True)
        (factorial(x + 2), factorial(5))
        sage: factorial(4.0), factorial(RealField(100)(1/2))
        (24.0000000000000, 0.88622692545275801364908374167)
        sage: factorial(ComplexField(100)(200)), factorial(CC(0, 500))
        (7.8865786736479050355236321393e374, 3.80605627411819e-340 + 2.42550773402737e-340*I)
        sage: factorial(-4)
        Traceback (most recent call last):
        ...
        ValueError: factorial only defined for nonnegative integers
        sage: factorial(5/2, algorithm='pari')  # sagebrush only
        Traceback (most recent call last):
        ...
        TypeError: no conversion of this rational to integer
        sage: factorial(10^9)  # sagebrush only
        Traceback (most recent call last):
        ...
        OverflowError: factorial(1000000000) has about 2.85e+10 bits; Sagebrush's integers have at most 1073741824
    """
    if type(n).__name__ == "Expression":
        from _sage_expr import _lifted
        r = _lifted(factorial, (n,), {'algorithm': algorithm, 'hold': hold})
        if r is not None:
            return r
    if isinstance(n, (str, bytes)) or n is None:
        # (SR would read a text as an expression)
        raise _no_factorial(n) if algorithm is None else TypeError("factorial of a number, not of %s" % type(n))
    if algorithm is not None:
        if hold:
            raise TypeError("factorial() got an unexpected keyword argument 'hold'")
        if (isinstance(n, (int, _Fraction)) or _real_kind(n)) and n < 0:
            # (the sign before the rest, as Sage: -5/2 too)
            raise ValueError("factorial -- must be nonnegative")
        if algorithm not in ("gmp", "pari"):
            raise ValueError("unknown algorithm")
        n = _the_integer(n)
        if n >= 1 << 64:
            raise OverflowError("argument too large for factorial")
        return _int_factorial(n, "factorial -- must be nonnegative")
    if hold:
        if type(n).__name__ in ("_TowerPolynomial", "MFraction"):
            n = _symbolic_tower(n)
        return _held_factorial(n)
    if type(n).__module__ == "numpy":
        # (arrays too)
        raise NotImplementedError("The Function factorial does not support numpy arrays as arguments")
    kind = type(n).__name__
    if kind in ("MPolynomial", "_TowerPolynomial") and n.parent().base_ring() is _ex().SR:
        raise _no_factorial(n)
    if kind in ("_TowerPolynomial", "FractionFieldElement", "MFraction"):
        c = _tower_constant(n)
        if c is None:
            return _symbolic_fun("factorial", _symbolic_tower(n))
        return factorial(c)
    if kind in ("MPolynomial", "PolynomialInexact", "Polynomial_ff", "Polynomial_nf"):
        if n.degree() > 0:
            n = _symbolic_polynomial(n)
        elif kind == "MPolynomial" and not n:
            return Integer(1)
        else:
            c = n.constant_coefficient()
            if not isinstance(c, _Fraction):
                return factorial(c)
    if type(n).__name__ in ("Polynomial", "MPolynomial", "NumberFieldElement"):
        # (a constant is the number it is, as Sage: an integer of a number field in ZZ, of a polynomial ring in its
        # coefficients' ring)
        poly = type(n).__name__ != "NumberFieldElement"
        c = n.constant_coefficient() if poly and n.degree() <= 0 else n
        try:
            c = QQ(c)
        except (TypeError, ValueError):
            pass
        else:
            # (Sage: a negative integer is a pole of Gamma in a cyclotomic field and in Q(i) with i^2 = -1,
            # not defined in the other fields)
            if poly:
                if n.parent().base_ring() is ZZ:
                    c = int(c)
            elif c.denominator() == 1:
                K = n._K
                if c >= 0 or getattr(K, "_cyclotomic_order", None) is None and not (K.degree() == 2 and K.gen()**2 == -1):
                    c = int(c)
            n = c
    if isinstance(n, int):
        return _held_factorial(n) if n >= 1 << 64 else _int_factorial(int(n))
    if isinstance(n, _Fraction):
        if not isinstance(n, Rational):
            raise _no_factorial(n)
        if n.denominator() == 1 and n >= 0:
            return factorial(int(n))
        if n.denominator() == 2:
            _check_factorial_size(abs(n))
            # (Gamma(1/2) = sqrt(pi) and Gamma(z + 1) = z Gamma(z), DLMF 5.4.6 and 5.5.1, give
            # Gamma(m + 1/2) = (2 m)!/(4^m m!) sqrt(pi) and Gamma(1/2 - m) = (-4)^m m!/(2 m)! sqrt(pi))
            m = int(n + 1/QQ(2))
            k = abs(m)
            c = QQ(_math.factorial(2 * k) // _math.factorial(k)) / (-4 if m < 0 else 4) ** k
            return (c if m >= 0 else 1 / c) * sqrt(_ex().SR(_ex().pi))
        return _ex().gamma(n + 1)
    if type(n).__name__ == "RealIntervalElement":
        return _interval_factorial(n)
    if _real_kind(n):
        return _real_factorial(n)
    if isinstance(n, complex) or type(n).__name__ in ("ComplexDoubleElement", "ComplexNumberMP", "_WideComplex"):
        return _complex_factorial(n)
    if _is_expression(n):
        # (a number in SR: its own answer, in SR; an integral one is an integer there)
        from _sage_expr import _py_number
        v = _py_number(n._s)
        if v is not None:
            return _ex().SR(factorial(v))
        if str(n) == "NaN":
            return _held_factorial(n)
    elif __import__("_sage_real")._is_algebraic(n):
        return _held_factorial(n)
    try:
        return _symbolic_fun("factorial", n)
    except TypeError:
        raise _no_factorial(n) from None


def _part(z, name):
    from _sage_matrix import ComplexNumber
    if isinstance(z, ComplexNumber):
        # (an element of CC: its parts are RR's)
        from _sage_lang import RealNumber
        return RealNumber(getattr(complex(z), name))
    from _sage_lang import RealNumber
    if isinstance(z, RealNumber):
        # an element of RR: itself, and the exact 0
        return z if name == "real" else Integer(0)
    if _plain_float_subclass(z):
        # as Sage: the parts of float(z) (__float__ honoured), not the
        # subclass's own real/imag
        f = _float_of(z)
        return f if name == "real" else 0.0
    p = getattr(z, name)
    return p() if callable(p) else p


def _float_of(z):
    """float(z), as Sage takes a float subclass's parts: CPython's float()
    (its __float__ bound as on an instance, the result checked to be a
    float and made exact), but without float()'s DeprecationWarning for a
    strict float subclass result, which Sage does not give (only that
    warning: the hook's own warnings go to the caller's filters)."""
    import warnings
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", message=r".*The ability to return an instance of a strict subclass of float is deprecated", category=DeprecationWarning)
        return float(z)


def _plain_float_subclass(z):
    """A float subclass other than RR's and RDF's elements."""
    from _sage_rdf import RealDoubleElement
    return isinstance(z, float) and type(z) is not float and not isinstance(z, RealDoubleElement)


def real_part(z):
    """The real part of z (also called real).

    EXAMPLES::

        sage: real(3 + 4*I), real_part(SR(-2)), real(2.5), real(7)
        (3, -2, 2.50000000000000, 7)
        sage: real(RealField(100)(1/3)), real(CC(1, 2))
        (0.33333333333333333333333333333, 1.00000000000000)
    """
    return _part(z, "real")


def imag_part(z):
    """The imaginary part of z (also called imag).

    EXAMPLES::

        sage: imag(3 + 4*I), imag_part(SR(-2)), imag(7), imag(2.5), imag(CC(1, 2)), imag(CC(1, 0))
        (4, 0, 0, 0, 2.00000000000000, 0.000000000000000)
    """
    return _part(z, "imag")


real = real_part
imag = imag_part


def conjugate(z):
    """The complex conjugate of z.

    EXAMPLES::

        sage: conjugate(3 + 4*I), conjugate(7)
        (-4*I + 3, 7)
        sage: conjugate(RR(2)), conjugate(RR(2)).parent(), conjugate(RR(2)).sqrt()
        (2.00000000000000, Real Field with 53 bits of precision, 1.41421356237310)
    """
    from _sage_lang import RealNumber
    if isinstance(z, RealNumber):
        # an element of RR: itself, not float's conjugate (a plain float)
        return z
    if _plain_float_subclass(z):
        # other float subclasses: float(z), as Sage (not their conjugate)
        return _float_of(z)
    return z.conjugate()


def fibonacci(n):
    """The n-th Fibonacci number (fast doubling).

    EXAMPLES::

        sage: [fibonacci(n) for n in range(10)], fibonacci(100)
        ([0, 1, 1, 2, 3, 5, 8, 13, 21, 34], 354224848179261915075)
        sage: fibonacci(-79), fibonacci(-80), parent(fibonacci(-79))
        (14472334024676221, -23416728348467685, Integer Ring)
    """
    def fib(k):
        if k == 0:
            return (0, 1)
        a, b = fib(k >> 1)
        c = a * (2 * b - a)
        d = a * a + b * b
        return (d, c + d) if k & 1 else (c, d)
    n = _index_value(n)
    if n < 0:
        # F(-m) = (-1)^(m+1) F(m), by parity (a power of -1 with a negative
        # exponent is a float)
        f = fibonacci(-n)
        return f if n % 2 else -f
    return fib(n)[0]


def isqrt(n):
    """The integer square root (floor of sqrt(n)).

    EXAMPLES::

        sage: isqrt(10), isqrt(10^20 + 1)
        (3, 10000000000)
    """
    if isinstance(n, str):
        n = _zz_arg(n)
    if n < 0:
        # (before the truncation: the floor of the root of -1/2 was 0)
        raise ValueError("square root of negative integer not defined")
    return _math.isqrt(int(n))


def _sqrt_by_position(x, args):
    # (None, then True or False; for a residue or an element of a finite field True or False alone too)
    kind = type(x).__name__
    residue = kind.startswith(("IntegerMod", "FiniteFieldElement"))
    if len(args) == 1:
        return residue and isinstance(args[0], bool)
    return len(args) == 2 and args[0] is None and isinstance(args[1], bool) and (residue or kind.startswith("pAdic"))


def _sqrt_options(x, prec=None, extend=None, all=False):
    if prec is not None:
        from _sage_ff import FiniteFieldElement, IntegerMod, _prime_field_constant
        if isinstance(x, IntegerMod):
            x = x.lift()
        elif isinstance(x, FiniteFieldElement):
            if not x.is_in_prime_field():
                raise TypeError("unable to convert %r to a real number" % (x,))
            x = _prime_field_constant(x)
        if isinstance(x, (int, _Fraction)):
            return Rational(x).sqrt(prec=prec, all=all)
        x = RealField(prec)(x)
        if isinstance(x, float):
            r = sqrt(x)
            return ([r, -r] if r else [r]) if all else r
        return x.sqrt(all=all)
    elif isinstance(x, int) and extend is False and not is_square(x):
        if all:
            return []
        raise ArithmeticError("square root of %s is not an integer" % x)
    if all or extend is not None:
        if isinstance(x, Rational):
            return x.sqrt(extend=True if extend is None else extend, all=all)
        if hasattr(x, "sqrt") and not (isinstance(x, (int, float, complex, _Fraction)) or _is_expression(x)):
            opts = {"all": all}
            if extend is not None:
                opts["extend"] = extend
            return x.sqrt(**opts)
        r = sqrt(x)
        return ([r, -r] if r else [r]) if all else r
    return sqrt(x)


def sqrt(x, *args, **kwds):
    """Exact for perfect squares, symbolic (sqrt(2), 2*sqrt(3)) for other
    exact numbers and expressions, numerical for reals.

    EXAMPLES::

        sage: sqrt(16), sqrt(9/4), sqrt(2), sqrt(2.0)
        (4, 3/2, sqrt(2), 1.41421356237310)

    Of an element of CC each part is rounded once::

        sage: sqrt(CC(-4, 0)), sqrt(CC(-3, 4)), sqrt(CC(0, 0))
        (2.00000000000000*I, 1.00000000000000 + 2.00000000000000*I, 0.000000000000000)

    The options are prec, extend and all.  But by position a residue, an
    element of a finite field or a p-adic number takes extend and all::

        sage: sqrt(4, None, True, True), sqrt(Mod(4, 15), None, True), sqrt(Zp(3, 1)(1), None, True)
        ([2, -2], [2, 7, 8, 13], [1 + O(3), 2 + O(3)])
        sage: sqrt(GF(7)(2), True), sqrt(GF(7)(2), prec=20)
        (3, 1.4142)
    """
    if args or kwds:
        if not kwds and _sqrt_by_position(x, args):
            return x.sqrt(*args)
        return _sqrt_options(x, *args, **kwds)
    if isinstance(x, float):
        if isinstance(x, _RealBig):
            # an element of RR past the doubles
            return CC(0, (-x).sqrt()) if x < 0 else x.sqrt()
        if x < 0:
            return CC(0, _math.sqrt(-x))
        return RealNumber(_math.sqrt(x))
    if type(x).__name__ == "ComplexNumber":
        return x.sqrt()
    if isinstance(x, complex):
        return CC(x ** 0.5)
    if isinstance(x, int) and x >= 0:
        r = _math.isqrt(x)
        if r * r == x:
            return r
    if isinstance(x, Rational):
        return x.sqrt()
    if hasattr(x, "sqrt") and not (isinstance(x, (int, _Fraction)) or _is_expression(x)):
        return x.sqrt()
    # (Expression.sqrt: of a relation it stays sqrt(x == 4), as Sage)
    r = x.sqrt() if _is_expression(x) else _ex()._expr(x) ** _Fraction(1, 2)
    if not _is_expression(x) and not r._s.startswith("z"):
        v = _ex()._py_number(r._s)
        if v is not None:
            return v
    return r


def srange(start, end=None, step=1, universe=None, *, coerce=True, include_endpoint=False, endpoint_tolerance=1e-5):
    """The list start, start + step, ... of the numbers before end (with
    include_endpoint, end too if a step hits it).  They all have one type,
    that of the arguments together or universe (coerce=False: as they are,
    universe unused).
    For real numbers a step hits end if it is within endpoint_tolerance steps
    of it.

    EXAMPLES::

        sage: srange(5), srange(1, 10, 3), srange(0, 1, 1/4)
        ([0, 1, 2, 3, 4], [1, 4, 7], [0, 1/4, 1/2, 3/4])
        sage: len(srange(0, 1, 0.1)), srange(1, 3, 0.5, include_endpoint=True)
        (10, [1.00000000000000, 1.50000000000000, 2.00000000000000, 2.50000000000000, 3.00000000000000])
        sage: srange(10, 3, 0)
        Traceback (most recent call last):
        ...
        ValueError: step argument must not be zero
    """
    from _sage_lang import _Room
    return list(_progression(start, end, step, universe, coerce, include_endpoint, _Room(), endpoint_tolerance))


def _progression(start, end, step, universe, coerce, endpoint, room, tolerance):
    from _sage_lang import _common, progression
    if end is None:
        start, end = 0, start
    if coerce and universe is not None:
        start, end, step = universe(start), universe(end), universe(step)
    elif not step:
        step = 0  # (progression refuses it)
    elif coerce and not type(start) is type(end) is type(step) is int:
        from _sage_ranges import _counted
        together = _counted((start, end, step))
        if together is None:
            together = map(_common([start, end, step]), (start, end, step))
        start, end, step = together
    return progression(start, end, step, endpoint, room, tolerance)


def xsrange(start, end=None, step=1, universe=None, *, coerce=True, include_endpoint=False, endpoint_tolerance=1e-5):
    """srange as an iterator (a generator, as in Sage), for loops that shouldn't build a list.  sxrange is another name
    for it.

    EXAMPLES::

        sage: list(xsrange(10, 20)), list(xsrange(11, 31, 2)), list(xsrange(5)), list(xsrange(10, 0, -3))
        ([10, 11, 12, 13, 14, 15, 16, 17, 18, 19], [11, 13, 15, 17, 19, 21, 23, 25, 27, 29], [0, 1, 2, 3, 4], [10, 7, 4, 1])
    """
    yield from _progression(start, end, step, universe, coerce, include_endpoint, None, endpoint_tolerance)


sxrange = xsrange


def prod(x, z=None, recursion_cutoff=5):
    """The product of the elements of x, times z on the left if given.

    The factors are multiplied in order (only grouped, so products that
    don't commute, such as matrices', come out right), as a balanced tree,
    so that big integers are multiplied in like sizes: a sized x (a list,
    tuple, range...) halved until a part has at most recursion_cutoff
    factors, multiplied one after another; any other iterable read once,
    its factors merged in blocks of like sizes as they come (z, if given,
    first among them); sized means len(x) succeeds, asked before x is
    iterated. An x with its own prod() or mul() method gives that instead
    (an array's prod(), say), z unused. As Sage's.

    EXAMPLES::

        sage: prod([1, 2, 3, 4]), prod(range(1, 11)), prod([])
        (24, 3628800, 1)
        sage: prod([2, 3], 5), prod((k for k in [2, 3]), 5), prod([], 7)
        (30, 30, 7)
        sage: A = matrix([[1, 1], [0, 1]]); B = matrix([[1, 0], [1, 1]])
        sage: prod([A, B, A]) == A * B * A, prod([A, B, A]) == B * A * A
        (True, False)
        sage: prod(range(1, 20001)) == factorial(20000)
        True
    """
    cutoff = _operator.index(recursion_cutoff)
    # (a Py_ssize_t, as Sage's, before x is looked at: the correctness review's CORR-663-2)
    if not -9223372036854775808 <= cutoff <= 9223372036854775807:
        raise OverflowError("Python int too large to convert to C ssize_t")
    # (an x with its own prod(), else its own mul(), gives the product
    # itself, z unused, as Sage's; an AttributeError, also one raised in
    # the call, goes on to the next way, any other error is raised)
    try:
        return x.prod()
    except AttributeError:
        pass
    try:
        return x.mul()
    except AttributeError:
        pass
    # (sized as Sage tells it: len(x), through the type's length protocol,
    # before x is iterated; a TypeError from it streams, any other error
    # is raised; the correctness review's CORR-663-1)
    try:
        len(x)
    except TypeError:
        return _prod_stream(x, z)
    x = list(x)
    if not x:
        return 1 if z is None else z
    if cutoff < 1:
        # (only halving uses the cutoff: Sage's recursion has no end then)
        raise ValueError("recursion_cutoff must be positive")
    r = _prod_halves(x, 0, len(x), cutoff)
    return r if z is None else z * r


def add(x, /, start=None):
    """Python's sum, which Sage has as add too, separately from its symbolic sum.

    EXAMPLES::

        sage: add([1, 2, 3]), add([1, 2], 10), add([])
        (6, 13, 0)
        sage: v = vector([1, 2]); add([v]) is v, v + 0 is v
        (True, False)
    """
    from builtins import sum
    if start is not None:
        return sum(x, start)
    if isinstance(x, (list, tuple)):
        if not (x and getattr(type(x[0]), "_is_vector", False)):
            return sum(x)
    elif isinstance(x, range):
        return sum(x)
    # The sum of vectors starts from the first of them: 0 + v is a copy of v
    # here, whether 0 is Sage's integer or the int from which Python starts.
    it = iter(x)
    for first in it:
        if getattr(type(first), "_is_vector", False):
            return sum(it, first)
        from itertools import chain
        return sum(chain((first,), it))
    return 0


from functools import reduce
from functools import cmp_to_key as _cmp_to_key
mul = prod


def flatten(in_list, ltypes=(list, tuple), max_level=_sys_limit.maxsize):
    """Flatten nested containers of the given types, up to max_level deep."""
    len(in_list)  # Sage requires a sized input, even at the outer level.
    from _sage_matrix import Vector
    result = []
    stack = [(in_list, iter(in_list))]
    active = {id(in_list)}
    while stack:
        try:
            item = next(stack[-1][1])
        except StopIteration:
            active.discard(id(stack.pop()[0]))
            continue
        descend = len(stack) - 1 < max_level and isinstance(item, ltypes)
        # A list is only the storage for vectors and factorizations.
        # They may still be requested explicitly through ltypes.
        if descend and isinstance(item, (Vector, Factorization)):
            types = ltypes if isinstance(ltypes, tuple) else (ltypes,)
            descend = any(t is not list and isinstance(item, t) for t in types)
        if descend:
            if max_level == _sys_limit.maxsize and id(item) in active:
                raise ValueError("cannot flatten a recursive container")
            active.add(id(item))
            stack.append((item, iter(item)))
        else:
            result.append(item)
    return result


def compose(f, g):
    return lambda x: f(g(x))


def exists(S, P):
    """Return the first witness for P in S, stopping as soon as one is found."""
    for x in S:
        if P(x):
            return True, x
    return False, None


def basis(x):
    return x.basis()


def charpoly(x, var='x'):
    if not hasattr(x, "charpoly"):
        raise NotImplementedError("computation of charpoly of M (=%s) not implemented" % (x,))
    return x.charpoly(var)


def gen(x):
    try:
        generator = x.gen
    except AttributeError:
        from _sage_real import RealField_
        from _sage_rdf import RDF
        if x is ZZ or x is QQ or x is RR or x is RDF or isinstance(x, RealField_):
            return x(1)
        raise
    return generator()


def objgen(x):
    return x, gen(x)


def is_odd(x):
    ff = _sys0.modules.get("_sage_ff")
    if ff is not None and isinstance(x, ff.IntegerMod):
        if x.modulus() % 2:
            raise ArithmeticError("reduction modulo 2 not defined")
        x = x.lift()
    return bool(x % 2)


def odd_part(n):
    """Remove all factors of two, keeping the sign."""
    n = ZZ(n)
    return Integer(n // (n & -n)) if n else n


def prime_to_m_part(n, m):
    """Remove all prime factors shared with m, including repeated powers."""
    n, m = ZZ(n), ZZ(m)
    if not n:
        raise ArithmeticError("self must be nonzero")
    if not m:
        return Integer(1)
    d = _math.gcd(n, m)
    while d != 1:
        n //= d
        # Double the number of factors stripped on each pass for high powers.
        d = _math.gcd(n, d*d)
    return Integer(n)


def _prod_halves(x, a, b, cutoff):
    # (x[a:b]'s product: at most cutoff factors one after another, else
    # the product of its halves, the first one the larger; the depth is
    # that of halving, about log2 of the length)
    if b - a <= cutoff:
        r = x[a]
        for i in range(a + 1, b):
            r = r * x[i]
        return r
    m = a + (b - a + 1) // 2
    return _prod_halves(x, a, m, cutoff) * _prod_halves(x, m, b, cutoff)


def _prod_stream(it, z):
    # (an iterable's product as its factors come, z first if given: a
    # stack of products of 1, 2, 4, ... factors, two of a size merged, as
    # a binary counter; at the end multiplied from the right)
    values = []
    sizes = []

    def push(v):
        size = 1
        while sizes and sizes[-1] == size:
            v = values.pop() * v
            sizes.pop()
            size *= 2
        values.append(v)
        sizes.append(size)

    if z is not None:
        push(z)
    for v in it:
        push(v)
    if not values:
        return 1
    r = values.pop()
    while values:
        r = values.pop() * r
    return r


def continued_fraction(x, nterms=20):
    """The continued fraction of x: finite for a rational, and for an exact
    real number the lazy sequence of its partial quotients, each one
    certified (a float never decides a quotient: SAGE-541-1).  A quadratic
    irrational is computed exactly by its periodic (P, Q) recurrence; another
    algebraic number, pi or e, from certified enclosures refined as needed.
    Where no enclosure is precise enough, NotImplementedError.

    EXAMPLES::

        sage: continued_fraction(415/93), continued_fraction(-7/3), continued_fraction([2, 4, 1])
        ([4; 2, 6, 7], [-3; 1, 2], [2; 5])
        sage: continued_fraction(sqrt(17))
        [4; 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, ...]
        sage: c = continued_fraction(sqrt(2)/3); list(c[:6]), c.convergent(3)
        ([0, 2, 8, 4, 8, 4], 33/70)
        sage: continued_fraction(pi)[4], continued_fraction(2^(1/3))[9]
        (292, 8)

    Further quotients, certified (also checked against mpmath at 2000
    digits); a slice is the finite continued fraction of a convergent, in
    canonical form (a last quotient 1 merges into the one before), as
    Sage's::

        sage: c = continued_fraction(e); [c[k] for k in range(20, 30)]
        [14, 1, 1, 16, 1, 1, 18, 1, 1, 20]
        sage: c = continued_fraction(pi); [c[k] for k in range(20, 30)]
        [1, 84, 2, 1, 1, 15, 3, 13, 1, 4]
        sage: c = continued_fraction(2^(1/3)); [c[k] for k in range(30, 40)]
        [1, 15, 3, 1, 4, 534, 1, 1, 5, 1]
        sage: c = continued_fraction(sqrt(2) + sqrt(3)); [c[k] for k in range(35, 45)]
        [31, 2, 1, 1, 3, 1, 44, 1, 89, 1]
        sage: continued_fraction(e)[:24], continued_fraction((1 + sqrt(5))/2)[:4]
        ([2; 1, 2, 1, 1, 4, 1, 1, 6, 1, 1, 8, 1, 1, 10, 1, 1, 12, 1, 1, 14, 1, 1, 16], [1; 1, 2])
    """
    if isinstance(x, (_ContinuedFraction, _ContinuedFractionReal)):
        return x
    if isinstance(x, (list, tuple)):
        if len(x) == 2 and all(isinstance(a, (list, tuple)) for a in x):
            import _sage_cf
            return _sage_cf.periodic(*x)
        qs = [_cf_int(a, "an integer quotient") for a in x]
        if not qs:
            raise ValueError("continued fraction can not represent infinity")
        if any(a <= 0 for a in qs[1:]):
            raise ValueError("all quotient except the first must be positive")
        if len(qs) > 1 and qs[-1] == 1:
            # the canonical form, as Sage's: [..., a, 1] is [..., a + 1]
            qs[-2] += 1
            qs.pop()
        return _ContinuedFraction(qs)
    if _is_expression(x):
        import _sage_cf
        v = _sage_cf.numeric_constant(x)
        if v is not None:
            return continued_fraction(v)
    a = __import__("_sage_real")._embedded_value(x)
    if a is None:
        if type(x).__name__ in ("AlgebraicNumber", "AlgebraicReal"):
            a = x
        elif type(x).__name__ == "NumberFieldElement" and x._is_rational():
            x = _q(_Fraction(x._rational_()))
    if a is not None and not a._is_real():
        raise TypeError("the continued fraction of %r, which is not real" % (x,))
    if a is not None or _is_expression(x):
        c = _ContinuedFractionReal(x)
        q = c._rational()
        if q is None:
            return c
        x = _q(q)
    if isinstance(x, (int, _Fraction)):
        f = _Fraction(x)
        out = []
        while True:
            a = _math.floor(f)
            out.append(a)
            f -= a
            if f == 0:
                return _ContinuedFraction(out, x)
            f = 1 / f
    kind = _real_kind(x)
    if kind is not None:
        q = _simplest_rational(x, "continued fraction of a real number", literal=True)
        # A literal's conversion to QQ can use its decimal digits. Only
        # use that rational if it also rounds to the stored real number.
        make_real = x.parent() if kind == "rr" else float
        return continued_fraction(q if make_real(q) == x else _real_qq(x))
    if type(x).__name__ == "RealIntervalElement":
        import _sage_cf
        return _sage_cf.of_interval(x)
    raise TypeError("unable to compute a continued fraction for %s" % (type(x).__name__,))


# limits of an infinite continued fraction (the hardening review's HARD-1D1-1..3):
# indices of convergents and slices, and digits of
# a certified enclosure
_CF_MAX_INDEX = 100000
_CF_MAX_DIGITS = 100000
# sizes, not just counts (the hardening review's HARD-58E-1): a convergent's numerator
# or denominator, and all the convergents of a slice together
_CF_MAX_BITS = 10**6
_CF_MAX_TOTAL_BITS = 10**7
# total work: the bits of every numerator and denominator computed along
# the way (sqrt(2).convergent(n) does about 0.64 n^2 bit operations)
_CF_MAX_WORK = 10**9
# an exact expression whose engine form (its integers in decimal, already
# written when it was made) is longer than this, about 2300 bits of
# integers, is not given to AA, whose own work grows steeply with it:
# sqrt(2^2000 + 1) takes 0.9 s there, sqrt(2^6000 + 1) more than 90 s.
# The engine form is measured, never str(x): printing a huge integer is
# itself the expensive step (HARD-DB5-1)
_CF_MAX_EXPR_CHARS = 800


def _cf_bits(h, k, what):
    if max(abs(h).bit_length(), abs(k).bit_length()) > _CF_MAX_BITS:
        raise NotImplementedError("%s of more than %d bits" % (what, _CF_MAX_BITS))


def _cf_admit(n, what):
    if n > _CF_MAX_INDEX:
        raise NotImplementedError("%s %d of an infinite continued fraction: the limit is %d" % (what, n, _CF_MAX_INDEX))


def _cf_int(n, what="an integer"):
    """n as an int, refusing a non-integer instead of truncating it
    (astra's CORR-1D1-1: a quotient 3/2 or an index 2.9 was truncated)."""
    if isinstance(n, bool):
        raise TypeError("unable to convert %r to %s" % (n, what))
    if isinstance(n, int):
        return int(n)
    if isinstance(n, _Fraction):
        if n.denominator == 1:
            return int(n.numerator)
        raise TypeError("unable to convert rational %s to %s" % (n, what))
    if _is_expression(n):
        q = _py_number_expr(n)
        if isinstance(q, int):
            return q
        if isinstance(q, _Fraction) and q.denominator == 1:
            return int(q.numerator)
    raise TypeError("unable to convert %s to %s" % (n, what))


def _py_number_expr(n):
    try:
        from _sage_expr import _py_number
        return _py_number(n._s)
    except Exception:
        return None


def _cf_negative_convergent(n, part):
    # Sage's initial pairs: p_{-2}/q_{-2} = 0/1, p_{-1}/q_{-1} = 1/0
    # (CORR-1D1-2: a negative index gave an unrelated prefix)
    if n < -2:
        raise ValueError("n must be at least -2")
    num, den = (0, 1) if n == -2 else (1, 0)
    if part == "numerator":
        return num
    if part == "denominator":
        return den
    if den == 0:
        raise ZeroDivisionError("rational division by zero")
    return _q(_Fraction(num, den))


def _cf_convergent(qs, n):
    """The n-th convergent of the partial quotients qs[0..n]."""
    h0, h1, k0, k1 = 1, qs[0], 0, 1
    for i in range(1, n + 1):
        a = qs[i]
        h0, h1, k0, k1 = h1, a * h1 + h0, k1, a * k1 + k0
    return _q(_Fraction(h1, k1))


def _cf_order(test, default=NotImplemented):
    """A comparison method of continued fractions, by their values (lib/_sage_cf.py's compare)."""
    def method(self, other):
        if not isinstance(other, (_ContinuedFraction, _ContinuedFractionReal)):
            return default
        import _sage_cf
        return test(_sage_cf.compare(self, other))
    return method


class _ContinuedFraction(tuple):
    """Partial quotients, printed as Sage prints a continued fraction.
    Immutable, as Sage's (CORR-1D1-4: a list that could be changed
    disagreed with its cached value)."""
    _latex_container = True  # (latex() writes it as a tuple, as before; not yet as Sage writes it)

    def __new__(cls, qs=(), value=None):
        obj = tuple.__new__(cls, qs)
        obj._value = value
        return obj

    def __repr__(self):
        tail = tuple.__getitem__(self, slice(1, None))
        return "[%s]" % (str(self[0]) + ("; " + ", ".join(str(a) for a in tail) if tail else ""))

    __eq__, __ne__ = _cf_order(lambda c: c == 0, False), _cf_order(lambda c: c != 0, True)
    __lt__, __le__ = _cf_order(lambda c: c < 0), _cf_order(lambda c: c <= 0)
    __gt__, __ge__ = _cf_order(lambda c: c > 0), _cf_order(lambda c: c >= 0)
    __hash__ = None  # (as Sage's)

    def __getitem__(self, i):
        if isinstance(i, slice):
            return continued_fraction(tuple.__getitem__(self, i))
        i = _cf_int(i)
        if i < 0:
            raise ValueError("n (=%d) should be positive" % i)
        return tuple.__getitem__(self, i)

    def quotient(self, n):
        n = _cf_int(n)
        if n >= len(self):
            return _ex().infinity
        return self[n]

    def convergent(self, n):
        n = _cf_int(n)
        if n < 0:
            return _cf_negative_convergent(n, "convergent")
        return _cf_convergent(self, min(n, len(self) - 1))

    def preperiod(self):
        """The partial quotients before the period: all of them, for the period is empty.

        EXAMPLES::

            sage: c = continued_fraction(3/7); c.preperiod(), c.period(), c.preperiod_length(), c.period_length()
            ((0, 2, 3), (), 3, 0)
        """
        return tuple(self)

    def period(self):
        """The period of a rational number's continued fraction: empty."""
        return ()

    def preperiod_length(self):
        return Integer(len(self.preperiod()))

    def period_length(self):
        return Integer(len(self.period()))

    def convergents(self):
        return [_cf_convergent(self, n) for n in range(len(self))]

    def numerator(self, n):
        n = _cf_int(n)
        if n < 0:
            return _cf_negative_convergent(n, "numerator")
        return self.convergent(n).numerator()

    def denominator(self, n):
        n = _cf_int(n)
        if n < 0:
            return _cf_negative_convergent(n, "denominator")
        return self.convergent(n).denominator()

    def value(self):
        return self._value if self._value is not None else self.convergent(len(self) - 1)


class _ContinuedFractionReal:
    """The continued fraction of an exact irrational real number: its
    partial quotients, computed on demand and each certified.

    EXAMPLES::

        sage: c = continued_fraction(sqrt(17)); c[3], c.quotient(5), c.convergent(3), c.value()
        (8, 8, 2177/528, sqrt(17))
        sage: c[10^12], continued_fraction(-sqrt(3))[10^12 + 1]  # sagebrush only (periodic: no list to 10^12)
        (8, 2)
        sage: c.convergent(10^9)  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: convergent 1000000000 of an infinite continued fraction: the limit is 100000
        sage: c[:5], len(continued_fraction(-sqrt(3))[:4])
        ([4; 8, 8, 8, 8], 4)
    """

    __eq__, __ne__ = _ContinuedFraction.__eq__, _ContinuedFraction.__ne__
    __lt__, __le__ = _ContinuedFraction.__lt__, _ContinuedFraction.__le__
    __gt__, __ge__ = _ContinuedFraction.__gt__, _ContinuedFraction.__ge__

    def __init__(self, x):
        self._x = x
        self._qs = []
        self._periodic = None
        self._err = None
        self._gen = self._quotients()

    def value(self):
        return self._x

    def __len__(self):
        raise ValueError("the length is infinite!")

    def __iter__(self):
        i = 0
        while True:
            yield self.quotient(i)
            i += 1

    def quotient(self, n):
        n = _cf_int(n)
        if n < 0:
            raise IndexError("negative index")
        while self._periodic is None and len(self._qs) <= n:
            q = self._next()
            if self._periodic is None:
                self._qs.append(q)
        if self._periodic is not None:
            pre, per = self._periodic
            return pre[n] if n < len(pre) else per[(n - len(pre)) % len(per)]
        return self._qs[n]

    def _next(self):
        # one quotient from the generator; a failure is remembered and
        # raised again on every later request
        if self._err is not None:
            raise self._err[0](*self._err[1])
        try:
            return next(self._gen)
        except StopIteration:
            if self._periodic is not None:
                return None
            self._err = (RuntimeError, ("the continued fraction ended unexpectedly",))
            raise RuntimeError("the continued fraction ended unexpectedly")
        except Exception as err:
            self._err = (type(err), err.args)
            raise

    def __getitem__(self, i):
        if isinstance(i, slice):
            if i.stop is None or i.stop < 0 or (i.start or 0) < 0:
                raise NotImplementedError("only finite slices of an infinite continued fraction")
            stop = _cf_int(i.stop)
            _cf_admit(stop, "a slice to index")
            return continued_fraction([self.quotient(k) for k in range(*i.indices(stop))])
        i = _cf_int(i)
        if i < 0:
            raise ValueError("n (=%d) should be positive" % i)
        return self.quotient(i)

    def convergent(self, n):
        n = _cf_int(n)
        if n < 0:
            return _cf_negative_convergent(n, "convergent")
        _cf_admit(n, "convergent")
        h0, h1, k0, k1 = 1, self.quotient(0), 0, 1
        work = 0
        for i in range(1, n + 1):
            a = self.quotient(i)
            h0, h1, k0, k1 = h1, a * h1 + h0, k1, a * k1 + k0
            _cf_bits(h1, k1, "a convergent")
            work += h1.bit_length() + k1.bit_length() + a.bit_length()
            if work > _CF_MAX_WORK:
                raise NotImplementedError("convergent %d: more than %d bit operations" % (n, _CF_MAX_WORK))
        return _q(_Fraction(h1, k1))

    def convergents(self):
        """The convergents, lazily.

        EXAMPLES::

            sage: continued_fraction(sqrt(17)).convergents()
            lazy list [4, 33/8, 268/65, ...]
            sage: continued_fraction(pi).convergents()[:5]
            lazy list [3, 22/7, 333/106, ...]
        """
        return _LazyConvergents(self)

    def numerator(self, n):
        n = _cf_int(n)
        if n < 0:
            return _cf_negative_convergent(n, "numerator")
        return self.convergent(n).numerator()

    def denominator(self, n):
        n = _cf_int(n)
        if n < 0:
            return _cf_negative_convergent(n, "denominator")
        return self.convergent(n).denominator()

    def __hash__(self):
        # (of the number, not of how it was given: continued_fraction(sqrt(2)) is equal to that of
        # QuadraticField(2).gen(); a quotient that cannot be computed is a NotImplementedError)
        return hash(tuple(int(self.quotient(k)) for k in range(8)))

    def __repr__(self):
        if self._periodic is None and not self._qs:
            self.quotient(0)
        if type(self._x).__name__ == "NumberFieldElement" and self._algebraic() is not None and len(self._aa[1]) == 3:
            while self._periodic is None:
                self.quotient(len(self._qs))
            # (an element of a quadratic field, as Sage: the period in parentheses)
            pre, per = ([str(a) for a in p] for p in self._periodic)
            if pre:
                return "[%s; %s(%s)*]" % (pre[0], "".join(a + ", " for a in pre[1:]), ", ".join(per))
            return "[(%s)*]" % ", ".join(per)
        return "[%d; %s, ...]" % (self.quotient(0), ", ".join(str(self.quotient(k)) for k in range(1, 20)))


    def _algebraic(self):
        # (the number in AA, its minimal polynomial's coefficients), or None
        if not hasattr(self, "_aa"):
            if hasattr(self._x, "_s"):
                if len(self._x._s) > _CF_MAX_EXPR_CHARS:
                    raise NotImplementedError("the continued fraction of an expression of more than %d characters" % _CF_MAX_EXPR_CHARS)
            from _sage_qqbar import AA, AlgebraicNumber
            try:
                a = AA(self._x)
                self._aa = (a, [_Fraction(c) for c in a.minpoly().list()])
            except (TypeError, ValueError):
                if isinstance(self._x, AlgebraicNumber):
                    raise
                self._aa = None
        return self._aa

    def _rational(self):
        t = self._algebraic()
        return -t[1][0] / t[1][1] if t is not None and len(t[1]) == 2 else None

    def _whole_period(self):
        t = self._algebraic() if self._periodic is None else None
        if self._periodic is None and (t is None or len(t[1]) != 3):
            raise ValueError("the continued fraction of %r is not periodic, or not known to be" % (self._x,))
        while self._periodic is None:
            q = self._next()
            if self._periodic is None:
                self._qs.append(q)
        return self._periodic

    def preperiod(self):
        """The partial quotients before the period, of a quadratic irrational.

        EXAMPLES::

            sage: K.<a> = QuadraticField(7); c = continued_fraction((3 + a)/5)
            sage: c.preperiod(), c.period(), c.preperiod_length(), c.period_length()
            ((1, 7), (1, 2, 1, 8, 13, 8), 2, 6)
        """
        return tuple(self._whole_period()[0])

    def period(self):
        """The partial quotients that repeat, of a quadratic irrational; ValueError for any other number.

        EXAMPLES::

            sage: continued_fraction(QuadraticField(7).gen()).period()
            (1, 1, 1, 4)
            sage: continued_fraction(pi).period()  # sagebrush only
            Traceback (most recent call last):
            ...
            ValueError: the continued fraction of pi is not periodic, or not known to be
        """
        return tuple(self._whole_period()[1])

    preperiod_length, period_length = _ContinuedFraction.preperiod_length, _ContinuedFraction.period_length

    def _quotients(self):
        t = self._algebraic()
        if t is not None and len(t[1]) == 3:
            start = yield from _cf_quadratic(*t)
            self._periodic = self._qs[:start], self._qs[start:]
            self._qs.clear()
            return
        yield from _cf_enclosed(self._x, t[0] if t is not None else None)


class _LazyConvergents:
    """A lazy arithmetic progression of indices into an infinite continued fraction."""

    def __init__(self, cf, start=0, stop=None, step=1):
        self._cf, self._start, self._stop, self._step = cf, start, stop, step

    def __iter__(self):
        h0, h1, k0, k1 = 0, 1, 1, 0
        n, total, work = 0, 0, 0
        while self._stop is None or n < self._stop:
            a = self._cf.quotient(n)
            h0, h1, k0, k1 = h1, a * h1 + h0, k1, a * k1 + k0
            _cf_bits(h1, k1, "a convergent")
            bits = h1.bit_length() + k1.bit_length()
            work += bits
            if work > _CF_MAX_WORK:
                raise NotImplementedError("a slice of convergents: more than %d bit operations" % _CF_MAX_WORK)
            if n >= self._start and (n - self._start) % self._step == 0:
                total += bits
                if self._stop is not None and total > _CF_MAX_TOTAL_BITS:
                    raise NotImplementedError("a slice of convergents of more than %d bits in all" % _CF_MAX_TOTAL_BITS)
                yield _q(_Fraction(h1, k1))
            n += 1

    def __getitem__(self, i):
        if isinstance(i, slice):
            start = 0 if i.start is None else _cf_int(i.start)
            step = 1 if i.step is None else _cf_int(i.step)
            stop = None if i.stop is None else _cf_int(i.stop)
            if step == 0:
                raise TypeError("step may not be 0")
            if start < 0 or step < 0 or (stop is not None and stop < 0):
                raise ValueError("slice indices must be nonnegative")
            # Sage rounds a non-aligned stop up to the next step even
            # for a backwards gap of less than one step.
            if stop is not None and 0 < start - stop < step:
                stop = start + 1
            start = self._start + self._step * start
            if stop is None:
                stop = self._stop
            else:
                stop = self._start + self._step * stop
                if self._stop is not None:
                    stop = min(stop, self._stop)
                _cf_admit(stop, "a slice to index")
            return _LazyConvergents(self._cf, start, stop, step * self._step)
        i = _cf_int(i)
        if i < 0:
            raise ValueError("indices must be nonnegative")
        n = self._start + i * self._step
        if self._stop is not None and n >= self._stop:
            raise IndexError("lazy list index out of range")
        return self._cf.convergent(n)

    def __repr__(self):
        more = self._stop is None or self._start + 3*self._step < self._stop
        items = [str(x) for x in self[:3]]
        if more:
            items.append("...")
        return "lazy list [%s]" % ", ".join(items)


def _cf_quadratic(a, m):
    """Yield partial quotients and return the offset of the period of the quadratic
    irrational a, a root of
    m[2] t^2 + m[1] t + m[0]: with D = B^2 - 4AC, a = (P + sqrt(D))/Q, and
    a_k = floor((P + sqrt(D))/Q), P' = a_k Q - P, Q' = (D - P'^2)/Q, all in
    integers (Q divides D - P^2 throughout); periodic from the first
    repeated (P, Q)."""
    den = 1
    for c in m:
        den = den * c.denominator // _math.gcd(den, c.denominator)
    C, B, A = (int(c * den) for c in m)
    D = B * B - 4 * A * C
    # which root: a is above the midpoint -B/(2A) exactly when it is the
    # (-B + sqrt(D))/(2A) root with A > 0, or the other one with A < 0
    from _sage_qqbar import AA
    above = a > AA(_q(_Fraction(-B, 2 * A)))
    P, Q = (-B, 2 * A) if above == (A > 0) else (B, -2 * A)
    r = _math.isqrt(D)
    from _capacity import heap_figure
    from _memguard import memory_guard
    limit = heap_figure() // 4
    seen = {}
    held = 0
    while (P, Q) not in seen:
        held += 256 + (P.bit_length() + Q.bit_length() + 7) // 8
        if held > limit:
            raise memory_guard("Computing a continued fraction period", held, limit, "one continued fraction")
        seen[(P, Q)] = len(seen)
        k = (P + r) // Q if Q > 0 else -((P + r) // -Q + 1)
        yield k
        P = k * Q - P
        Q = (D - P * P) // Q
    return seen[(P, Q)]


def _cf_enclosed(x, a):
    """Partial quotients of x read from certified enclosures [lo, hi]: a
    quotient is emitted only when every number in the interval has it.  The
    enclosure is refined (an algebraic number's certified ball, or RIF at a
    higher precision); when it no longer narrows, NotImplementedError."""
    def enclose(digits):
        if a is not None:
            re, _, err = a._ball(digits)
            return re - err, re + err
        I = RealIntervalField(int(digits * 3.33) + 10)(x)
        return _Fraction(I._lo), _Fraction(I._hi)
    emitted, digits, width = 0, 30, None
    while True:
        if digits > _CF_MAX_DIGITS:
            raise NotImplementedError("the continued fraction of %s: precision limit (%d digits) reached at partial quotient %d" % (x, _CF_MAX_DIGITS, emitted))
        lo, hi = enclose(digits)
        w = hi - lo
        if width is not None and w * 2 > width:
            raise NotImplementedError("the continued fraction of %s: no certified enclosure precise enough for partial quotient %d" % (x, emitted))
        width = w
        k = 0
        while True:
            fa, fb = _math.floor(lo), _math.floor(hi)
            if fa != fb or lo == fa:
                break
            if k >= emitted:
                yield fa
                emitted += 1
            k += 1
            lo, hi = 1 / (hi - fa), 1 / (lo - fa)
        # double, clamped to the limit; past it the loop refuses before
        # asking for an enclosure (61440 digits doubled asked for 122880)
        digits = _CF_MAX_DIGITS + 1 if digits >= _CF_MAX_DIGITS else min(digits * 2, _CF_MAX_DIGITS)


# Sage's Integer methods on Python ints: (12).factor(), 13.is_prime(); under
# CPython instead an Integer type (sagebrush.sage)
import sys as _sys
_Integer = _install_int_methods(_sys.modules[__name__])
if _Integer is not None:
    Integer = _Integer

# (sagebrush.poly.qclear accepts Sage's own Integer and Rational by exact type,
# and the int a Rational's numerator() or denominator() returns)
import _sagebrush_lib.poly as _sb_poly
_sb_poly._QCLEAR_FRACTIONS.add(Rational)
_sb_poly._QCLEAR_INTS.add(_CallableInt)
if isinstance(Integer, type):
    _sb_poly._QCLEAR_INTS.add(Integer)


# Sage shows a tuple or list of objects printed on several lines (matrices)
# side by side, each bottom-aligned, the brackets on lines of their own:
#   (
#   [1 0 0]
#   [0 1 0]  [1 0]
#   [0 0 1], [0 1]
#   )
def _has_sequence(v, depth=0, seen=()):
    # (a Sage sequence, one that prints one item per line, inside lists,
    # tuples and dict values: lib/_sage_ffmat_more.py's _Sequence marks
    # itself; a container inside itself is looked into once)
    if type(v) in (set, frozenset) or getattr(v, "_display_as_list", False):
        return True
    if type(v) in (list, tuple, dict) and depth < 8 and id(v) not in seen:
        seen = seen + (id(v),)
        return any(_has_sequence(x, depth + 1, seen) for x in (v.values() if type(v) is dict else v))
    return False


def _pretty(v, indent, seen=()):
    # IPython's pretty printing, as Sage's display: a list, tuple or dict
    # (its keys sorted) on one line when it fits in 79 columns and its items
    # are one line each, else one item per line, indented by the nesting
    # depth; one inside itself as [...], (...) or {...}, as IPython shows it
    seq = getattr(v, "_display_as_list", False)
    if type(v) in (set, frozenset) and v:
        # Sage's prompt sorts Python sets, unlike print() and Sage Set.
        try:
            items = sorted(v)
        except (TypeError, ArithmeticError):
            items = sorted(v, key=str)
        body = "{" + ", ".join(_pretty(x, indent + 1, seen) for x in items) + "}"
        return "frozenset(" + body + ")" if type(v) is frozenset else body
    if seq or type(v) in (list, tuple, dict):
        o, c = ("(", ")") if type(v) is tuple else ("{", "}") if type(v) is dict else ("[", "]")
        if id(v) in seen:
            return o + "..." + c
        seen = seen + (id(v),)
        if type(v) is dict:
            try:
                keys = sorted(v)
            except TypeError:
                keys = list(v)
            parts = ["%r: %s" % (k, _pretty(v[k], indent + 1, seen)) for k in keys]
        else:
            parts = [_pretty(x, indent + 1, seen) for x in v]
        tail = "," if type(v) is tuple and len(v) == 1 else ""
        flat = o + ", ".join(parts) + tail + c
        if "\n" not in flat and indent + len(flat) <= 79:
            return flat
        return o + (",\n" + " " * (indent + 1)).join(parts) + tail + c
    return repr(v).replace("\n", "\n" + " " * indent)


def _pretty_sequences(v):
    """Sage's display of a value holding a Sage sequence (eigenvectors,
    eigenspaces), whose repr prints one item per line but whose display
    is IPython's pretty printing of a list; None for any other value.

    EXAMPLES::

        sage: matrix(GF(101), [[1, 2], [2, 1]]).eigenvectors_right()
        [(100, [(1, 100)], 1), (3, [(1, 1)], 1)]
        sage: matrix(GF(101), [[2, 1], [0, 3]]).eigenspaces_right()
        [(3,
          Vector space of degree 2 and dimension 1 over Finite Field of size 101
          User basis matrix:
          [1 1]),
         (2,
          Vector space of degree 2 and dimension 1 over Finite Field of size 101
          User basis matrix:
          [1 0])]
    """
    if not _has_sequence(v):
        return None
    return _pretty(v, 0)


def _side_by_side(v):
    if type(v) not in (tuple, list) or not v:
        return None
    reprs = [repr(x) for x in v]
    if not any("\n" in r for r in reprs):
        if type(v) is list and sum(map(len, reprs)) + 2 * len(v) > 79:
            return "[%s]" % ",\n ".join(reprs)
        return None
    blocks = [r.split("\n") for r in reprs]
    # Sage wraps a row of matrices before it exceeds 70 columns
    # (including two columns between adjacent items).
    widths = [max(map(len, b)) for b in blocks]
    rows = []
    start = 0
    while start < len(blocks):
        end, width = start, 0
        while end < len(blocks) and (end == start or width + widths[end] <= 70):
            width += widths[end] + 2
            end += 1
        h = max(len(b) for b in blocks[start:end])
        for i in range(h):
            parts = []
            for k in range(start, end):
                b = blocks[k]
                off = h - len(b)
                parts.append((b[i - off] if i >= off else "").ljust(widths[k]))
            rows.append((", " if i == h - 1 else "  ").join(parts))
        if end < len(blocks):
            rows[-1] += ","
            rows.append("")
        start = end
    o, c = ("(", ")") if type(v) is tuple else ("[", "]")
    return o + "\n" + "\n".join(rows) + "\n" + c


def _sorted_dict_repr(d, seen=()):
    """A dict shown with its keys sorted, as Sage's (IPython's) display does
    (one inside itself as {...}, as repr's)."""
    try:
        keys = sorted(d)
    except TypeError:
        return None
    seen = seen + (id(d),)

    def value(x):
        if type(x) is not dict:
            return repr(x)
        if id(x) in seen:
            return "{...}"
        s = _sorted_dict_repr(x, seen)
        return repr(x) if s is None else s
    return "{" + ", ".join("%r: %s" % (k, value(d[k])) for k in keys) + "}"


def view(obj, *args, **kwds):
    """Viewing a LaTeX rendering requires an external viewer."""
    raise NotImplementedError("view requires an external LaTeX installation and viewer")


class _UnavailableInterface:
    """An interface to another program (gp, maxima, singular, ...), as Sage
    has: Sagebrush runs in the browser, with no other programs to start, so
    using one is an explicit refusal (NotImplementedError), not a NameError.

    EXAMPLES::

        sage: gp  # sagebrush only
        PARI/GP interpreter (not available in Sagebrush)
        sage: maxima('2 + 2')  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: the Maxima interface is not available in Sagebrush (it runs no other programs); use Sagebrush's own functions
    """

    def __init__(self, name, system):
        self._name, self._system = name, system

    def __repr__(self):
        return "%s (not available in Sagebrush)" % self._system

    def _refuse(self, *args, **kwds):
        raise NotImplementedError("the %s interface is not available in Sagebrush (it runs no other programs); use Sagebrush's own functions" % self._name)

    def __call__(self, *args, **kwds):
        if self._name == "PARI" and len(args) == 1 and not kwds and isinstance(args[0], str):
            if args[0].strip().startswith("Mod("):
                from _sage_nf_convert import _PolynomialMod
                return _PolynomialMod(args[0])
        return self._refuse(*args, **kwds)

    def __getattr__(self, name):
        # (a method, gp.eval: a callable that refuses; the attributes tools
        # probe for, fget or keys, are absent)
        if name.startswith("_") or name in _PROBED:
            raise AttributeError(name)
        return self._refuse


_PROBED = frozenset(("fget", "fset", "fdel", "keys", "items", "values", "shape", "dtype", "tolist",
                     "read", "write", "close", "next", "send", "throw", "parent"))

_INTERFACES = {
    "gp": ("PARI/GP", "PARI/GP interpreter"), "pari": ("PARI", "Interface to the PARI C library"),
    "maxima": ("Maxima", "Maxima"), "maxima_calculus": ("Maxima", "Maxima_lib"),
    "singular": ("Singular", "Singular"), "gap": ("GAP", "Gap"), "libgap": ("GAP", "C library interface to GAP"),
    "macaulay2": ("Macaulay2", "Macaulay2"), "mathematica": ("Mathematica", "Mathematica"),
    "maple": ("Maple", "Maple"), "kash": ("KASH", "Kash"), "magma": ("Magma", "Magma"),
    "octave": ("Octave", "Octave"), "matlab": ("MATLAB", "Matlab"), "mupad": ("MuPAD", "MuPAD"),
    "axiom": ("Axiom", "Axiom"), "fricas": ("FriCAS", "FriCAS"), "giac": ("Giac", "Giac"),
    "lie": ("LiE", "LiE Interpreter"), "r": ("R", "R Interpreter"), "polymake": ("polymake", "Polymake"),
    "scilab": ("Scilab", "Scilab"), "mwrank": ("mwrank", "Mwrank"), "qepcad": ("QEPCAD", "QEPCAD"),
}
for _n, (_label, _sys) in _INTERFACES.items():
    globals()[_n] = _UnavailableInterface(_label, _sys)
    __all__.append(_n)
del _n, _label, _sys


_CODE_EXTENSIONS = (".py", ".sage", ".pyx", ".spyx")


def _load_path(filename, g):
    """The file load() or attach() reads: a relative name is in the folder of
    the script that runs (its __file__), else in the working directory (a
    notebook's own folder)."""
    import os
    name = os.path.expanduser(str(filename))
    if os.path.isabs(name):
        return name
    f = g.get("__file__")
    if isinstance(f, str) and f and not f.startswith("<"):
        d = os.path.dirname(f)
        if d:
            return os.path.join(d, name)
    return name


def _load_file(path, g):
    """Run the code file at path in namespace g: a .sage file preparsed, a .py
    file as Python."""
    import os
    import builtins
    ext = os.path.splitext(path)[1]
    if ext in (".pyx", ".spyx"):
        raise NotImplementedError("load() of a Cython file (%s) is not available in Sagebrush" % ext)
    # (UTF-8 text, a coding declaration a comment, as Sage's load() reads a file)
    with open(path) as fh:
        src = fh.read().removeprefix("\ufeff")  # (a file's byte order mark, which a str source may not have)
    if ext == ".sage":
        code = builtins.__pyjs_compile_sage__(src + "\n", path, "exec")
    else:
        code = compile(src, path, "exec")
    exec(code, g)


def load(filename, *args, **kwds):
    """Run each .sage or .py file in the session's namespace, in order, as
    Sage's load(): a .sage file is preparsed first.  A relative name is in the
    folder of the script that runs, or the notebook's.  load(..., attach=True)
    attaches the files too.

    EXAMPLES::

        sage: load("no-such-file.sage")  # sagebrush only
        Traceback (most recent call last):
        ...
        OSError: did not find file 'no-such-file.sage' to load or attach
        sage: load("setup")  # sagebrush only
        Traceback (most recent call last):
        ...
        FileNotFoundError: [Errno 2] No such file or directory: 'setup.sobj'
    """
    import sys
    g = sys._getframe(1).f_globals
    attach = bool(kwds.get("attach", False))
    for f in (filename,) + args:
        _load_one(f, g, attach)


def _load_one(filename, g, attach):
    """Load (and, if attach, attach) one file into namespace g."""
    import os
    if isinstance(filename, bytes):
        filename = filename.decode()
    if not isinstance(filename, (str, os.PathLike)):
        raise TypeError("expected str, bytes or os.PathLike object, not %s" % type(filename).__name__)
    name = os.fspath(filename)
    if name.startswith(("http://", "https://")):
        raise NotImplementedError("load() of a URL is not available in Sagebrush: download the file and load it")
    path = _load_path(name, g)
    ext = os.path.splitext(name)[1]
    if ext not in _CODE_EXTENSIONS:
        sobj = path if ext == ".sobj" else path + ".sobj"
        shown = name if ext == ".sobj" else name + ".sobj"
        if not os.path.exists(sobj):
            raise FileNotFoundError(2, "No such file or directory", shown)
        raise NotImplementedError("loading a saved object (.sobj) is not available in Sagebrush yet")
    if not os.path.exists(path):
        raise OSError("did not find file %r to load or attach" % name)
    if attach:
        _attach_one(name, path, g)
    else:
        _load_file(path, g)


# attached files: absolute path -> [modification time, namespace]
_attached = {}


def _attach_one(name, path, g):
    import os
    _load_file(path, g)
    _attached[os.path.abspath(path)] = [os.stat(path).st_mtime, g]
    import _pyjs_magic
    if _reload_attached not in _pyjs_magic.pre_run_hooks:
        _pyjs_magic.pre_run_hooks.append(_reload_attached)


def _reload_attached():
    """Before a cell or command: load again each attached file changed since
    it was last loaded."""
    import os
    import sys
    import time
    import traceback
    for path, entry in list(_attached.items()):
        try:
            mtime = os.stat(path).st_mtime
        except OSError:
            continue
        if mtime == entry[0]:
            continue
        entry[0] = mtime
        print("### reloading attached file %s modified at %s ###" % (os.path.basename(path), time.strftime("%H:%M:%S", time.localtime(mtime))))
        try:
            _load_file(path, entry[1])
        except Exception:
            traceback.print_exc(file=sys.stderr)


def attach(*filenames):
    """Load each file, as load() does, and load it again before the next cell
    or command whenever it has changed, as Sage's attach().

    EXAMPLES::

        sage: attach("no-such-file.sage")  # sagebrush only
        Traceback (most recent call last):
        ...
        OSError: did not find file 'no-such-file.sage' to load or attach
    """
    import sys
    g = sys._getframe(1).f_globals
    for f in filenames:
        _load_one(f, g, True)


def detach(*filenames):
    """Stop reloading attached files, as Sage's detach().

    EXAMPLES::

        sage: detach("no-such-file.sage")  # sagebrush only
        Traceback (most recent call last):
        ...
        ValueError: file 'no-such-file.sage' is not attached, see attached_files()
    """
    import os
    import sys
    g = sys._getframe(1).f_globals
    for f in filenames:
        key = os.path.abspath(_load_path(f, g))
        if key not in _attached:
            raise ValueError("file %r is not attached, see attached_files()" % str(f))
        del _attached[key]


def attached_files():
    """The attached files' absolute paths, sorted, as Sage's attached_files().

    EXAMPLES::

        sage: attached_files()  # sagebrush only
        []
    """
    return sorted(_attached)


_no_filename = object()


def save(obj, filename=_no_filename, *args, **kwds):
    """Save a 2D graphic or graphics array. Sage's .sobj files are not
    available in Sagebrush yet.

    EXAMPLES::

        sage: save(1, "one")  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: save() (Sage's .sobj files) is not available in Sagebrush yet
    """
    if filename is _no_filename:
        raise TypeError("save() takes at least 2 positional arguments (1 given)")
    p = _sys0.modules.get("sage_plot")
    if p is not None and isinstance(obj, (p.Graphics, p.MultiGraphics)):
        return obj.save(filename, *args, **kwds)
    raise NotImplementedError("save() (Sage's .sobj files) is not available in Sagebrush yet")


def restore(vars=None):
    """Restore Sage's default bindings, keeping user-defined names unless
    explicitly listed. Accept a list or a space- or comma-separated string.

    EXAMPLES::

        sage: i = 7
        sage: restore('i')
        sage: i is I
        True
    """
    import sys
    from _sage_lazy import _restore, _user_globals
    _restore(_user_globals(sys._getframe(1)), vars)


def reset(vars=None, attached=False):
    """Restore the given names as with restore(). Without names, also
    clear user variables and assumptions, optionally detaching files.

    EXAMPLES::

        sage: for i in range(3):
        ....:     pass
        sage: reset('i')
        sage: i
        I
    """
    import sys
    from _sage_lazy import _restore, _user_globals
    ns = _user_globals(sys._getframe(1))
    if vars is None:
        keep = {"quit", "exit", "sage_mode", "DIR", "DATA", "base64"}
        for name in list(ns):
            if not name.startswith("_") and name not in keep:
                del ns[name]
        _ex().forget()
        if attached:
            _attached.clear()
    _restore(ns, vars, every=True)


__all__ += ["load", "attach", "detach", "attached_files", "save", "restore", "reset"]


def _install_displayhook():
    import builtins
    import sys
    # pyjs: Sage code calls builtins.__pyjs_sage_displayhook__, Python code
    # __pyjs_displayhook__ (src/compile.ts), so this is Sage's display only,
    # whatever the session; CPython's REPL: sys.displayhook
    pyjs = hasattr(builtins, "__pyjs_sage_displayhook__")
    if pyjs:
        if getattr(builtins.__pyjs_sage_displayhook__, "_sagebrush", False):
            return

        def plain(v):
            # (the hook the host has now, for all code)
            return builtins.__pyjs_displayhook__(v)
    else:
        plain = sys.displayhook
        if getattr(plain, "_sagebrush", False):
            return

    def hook(v):
        s = _pretty_sequences(v)
        if s is None:
            s = _side_by_side(v)
        if s is None and type(v) is dict:
            s = _sorted_dict_repr(v)
        if s is None:
            return plain(v)
        builtins._ = v
        print(s)
    hook._sagebrush = True
    if pyjs:
        builtins.__pyjs_sage_displayhook__ = hook
    else:
        sys.displayhook = hook


_install_displayhook()


# The names this module's start doesn't load, each domain's (lib/_sage_names.py): loaded the first time one is asked
# for, as an attribute (PEP 562) or through a session namespace's lazy names (lib/_sage_lazy.py session), and then kept
# here.  `from sage_all import *` asks for every one of them, so it loads every domain, as before.
def __getattr__(name):
    if name in _PRIVATE_SYMBOLIC:
        # (used inside the library)
        value = globals()[name] = getattr(_ex(), _PRIVATE_SYMBOLIC[name])
        return value
    import _sage_names as _N
    target = _N.ALIASES.get(name, name)
    module = _N.OVERRIDES.get(target) or _N.NAMES.get(target)
    if module is None or name not in __all__:
        raise AttributeError(f"module 'sage_all' has no attribute '{name}'")
    try:
        value = getattr(__import__(module), target)
    except Exception as e:
        # (the domain's own error, whatever it is, and the name it was loading; nothing is kept, so a later use tries
        # again)
        e.add_note(f"(loading {name!r} in Sage mode, from {module})")
        raise
    globals()[name] = value
    return value


def __dir__():
    return sorted(set(globals()) | set(__all__))
