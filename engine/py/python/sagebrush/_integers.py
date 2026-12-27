"""Where Sage gives an Integer, the library gives the user one too.

The Sage layer's modules (_sagelib/, the browser runtime's lib/ files) count
in Python ints: in JavaScript int and Integer are one type, and CPython's
arithmetic is fastest on its own.  Under CPython a user then met an int where
Sage has an Integer, and gcd(4, 6)/lcm(4, 6) was the float 0.1666... for 1/6.

So a value is converted at the door, where it leaves the library:

* sagebrush.sage exports the functions of FUNCTIONS wrapped (functions()).  The
  library's own modules call the plain ones.
* the methods of METHODS are wrapped when their module is loaded (install()).
  Such a method gives an int as it is to a caller in the library, and an
  Integer to everyone else.  A caller that can't be told gets the Integer.

Sage itself returns a Python int in many places (a matrix's nrows(), most
ngens(), the exponents of a factorization), and there an int stays an int:
only what the tables name is converted, and in a container only the places
they name.  engine/py/test_integers.py holds the types that Sage 10.10 printed.

A place is written after a colon.  None is the value itself; * is each element
of a list, tuple or iterator, a digit that element of a tuple, v the values
and k the keys of a dictionary, and they go inward from left to right: *0 is
the primes of a factorization, *1 its exponents; a comma separates two places.
"""

import functools as _functools
import operator as _operator
import sys as _sys
from types import FunctionType as _Function, GeneratorType as _Generator

# in the globals of every module of the library
LIBRARY = "_sagebrush_library"

_PADIC = ("absolute_degree absolute_e absolute_f characteristic degree e f inertia_degree precision_cap prime"
          " ramification_index relative_degree relative_e relative_f residue_characteristic")
_SPACE = "degree dimension level weight"

METHODS = {
    "_parents": {
        "FactorizationOrder": "expand prod unit value",
    },
    "_sage_cf": {
        "Periodic": "period:* preperiod:*",
    },
    "_sage_coding": {
        "LinearCodeInformationSetDecoder": "decoding_interval:*",
    },
    "_sage_crystals": {
        "Tableau": "shape:*",
        "_TableauElement": "shape:*",
    },
    "_sage_dirichlet": {
        "DirichletCharacter": "conductor modulus order",
        "DirichletGroup": "modulus order zeta_order",
    },
    "_sage_ec_qq": {
        "_LocalData": "bad_reduction_type",
    },
    "_sage_expr": {
        "Expression": "coefficients:** degree nintegral:2,3 nintegrate:2,3",
    },
    "_sage_ff": {
        "FiniteField_ext": "factored_order:*0 factored_unit_order:0*0",
        "IntegerModRing_": "factored_order:*0 factored_unit_order:0*0 unit_group_order",
        "Polynomial_ff": "degree",
    },
    "_sage_ffmat": {
        "FFMatrix": "left_nullity nullity right_nullity",
    },
    "_sage_frac": {
        "_FractionField": "characteristic",
        "QuotientRing_": "characteristic",
    },
    "_sage_free_module": {
        "FreeModule_": "degree dimension rank",
        "_BasedModule": "degree dimension rank",
        "_ModuleVector": "__getitem__",
    },
    "_sage_graph": {
        "Graph": "eccentricity:*,v",
    },
    "_sage_group_algebra": {
        "_Algebra": "dimension rank",
    },
    "_sage_lang": {
        "RealNumber": "__round__ as_integer_ratio:0,1 ceil floor imag prec precision round",
        "_RealField": "characteristic prec precision",
        "_RealBig": "as_integer_ratio:0,1 imag",
    },
    "_sage_lie": {
        "AmbientSpace": "dimension rank",
        "CartanMatrixType": "det",
        "CartanType_": "rank",
        "Family": "cardinality",
    },
    "_sage_matrix": {
        "Matrix": "__getitem__ det determinant diagonal:* dict:v eigenvectors_left:*2 eigenvectors_right:*2 elementary_divisors:*"
                  " left_eigenvectors:*2 kernel_dimension list:* right_eigenvectors:*2 trace",
        "Vector": "__getitem__ __iter__:* __mul__ __reversed__:* dict:v dot_product list:*",
    },
    "_sage_modsym": {
        "_ModularSymbolsSubspace": "dimension level rank",
        "ModularSymbolsMethods": "sturm_bound",
    },
    "_sage_modular": {
        "EllipticCurveModularSymbol": "sign",
        "EllipticCurve_rational_field": "an analytic_rank:,0 anlist:* ap aplist:* bad_primes:* conductor"
                                         " rank rank_bounds:0,1 root_number selmer_rank torsion_order",
        "Gamma0": "dimension_cusp_forms dimension_eis dimension_modular_forms level",
        "ModularFormElement": "level weight",
        "ModularForms": _SPACE,
        "ModularSymbols": "level",
        "Newform": "level weight",
        "_Gamma1": "dimension_cusp_forms genus index level ncusps",
        "_QSpace": "hecke_bound ngens sturm_bound",
        "_Subspace": "dimension level weight",
    },
    "_sage_nf": {
        "NumberFieldElement": "__iter__:* absolute_norm list:* norm relative_norm trace valuation",
        "NumberField_absolute": "absolute_degree absolute_discriminant class_number degree disc discriminant number_of_roots_of_unity"
                                " relative_degree relative_discriminant signature:0,1 unit_rank zeta_order",
    },
    "_sage_nf_classgroup": {
        "ClassGroup": "cardinality elementary_divisors:* exponent gens_orders:* invariants:* order",
        "UnitGroup": "elementary_divisors:* gens_orders:* invariants:* log:* torsion_generator_order",
        "_IdealClass": "exponents:* list:* multiplicative_order order",
    },
    "_sage_nf_ideal": {
        "NumberFieldIdeal": "absolute_norm ideal_class_log:* integral_split:1 norm ramification_index relative_norm"
                             " residue_class_degree smallest_integer valuation",
        "Order": "class_number degree discriminant index_in ngens",
        "PrimeIdeal": "absolute_norm integral_split:1 norm ramification_index relative_norm residue_class_degree smallest_integer valuation",
        "_ResidueField": "cardinality characteristic degree order",
    },
    "_sage_nf_more": {
        "RationalValueMethods": "factor:*0",
    },
    "_sage_nf_relative": {
        "_TowerField": "absolute_discriminant",
        "_TowerElement": "absolute_norm norm trace",
    },
    "_sage_nfgalois": {
        "FieldGroup": "transitive_number",
    },
    "_sage_nt_more": {
        "QuadraticForm": "det",
    },
    "_sage_padic": {
        "pAdicCappedRelativeElement": "precision_absolute precision_relative valuation",
        "pAdicGeneric_": _PADIC,
    },
    "_sage_poly": {
        "Polynomial": "__call__ __getitem__ __iter__:* coefficients:* constant_coefficient content degree dict:v lc leading_coefficient list:* subs substitute",
        "PolynomialRing_": "characteristic",
        "RationalField": "absolute_degree degree ngens",
        "_Ring": "characteristic",
    },
    "_sage_polyhedra": {
        "Polyhedron_": "equations_list:** inequalities_list:**",
        "PolyhedronFace": "ambient_H_indices:* ambient_V_indices:*",
    },
    "_sage_rdf": {
        "ComplexDoubleField_": "characteristic",
        "RealDoubleElement": "__round__ as_integer_ratio:0,1",
        "RealDoubleField_": "characteristic",
    },
    "_sage_real": {
        "RealNumberMP": "__round__",
    },
    "_sage_rpoly": {
        "PolynomialInexact": "degree",
        "PolynomialRingInexact": "characteristic",
    },
    "_sage_series": {
        "SeriesRing_": "characteristic",
    },
    "sage_all": {
        "Integer": "__divmod__:0,1 __rdivmod__:0,1 __round__ __rpow__ as_integer_ratio:0,1 conjugate divisors:* factor:*0,*1 nth_root:,0"
                   " quo_rem:0,1 xgcd:0,1,2",
        "Rational": "__mod__ __rmod__ __round__ as_integer_ratio:0,1 ceil factor:*0 floor",
        "_ContinuedFraction": "__getitem__ __iter__:* quotient",
        "_ContinuedFractionReal": "__getitem__ __iter__:* quotient",
    },
    "sage_permgroup": {
        "AlternatingGroup": "cardinality order",
        "PermutationGroup": "cardinality degree group_id:* order transitivity",
        "PermutationGroupElement": "order",
        "SymmetricGroup": "cardinality order",
        "TransitiveGroup": "transitive_number",
        "TransitiveGroups": "cardinality",
        "_ConjugacyClass": "cardinality",
        "_Projective": "matrix_degree",
        "_SymmetricClass": "cardinality",
    },
}

# where Sage's answer depends on the object and the arguments: an Integer only if this is true (a text: at these places)
WHERE = {
    ("FFMatrix", "nullity"): lambda M: _nullity(M), ("FFMatrix", "left_nullity"): lambda M: _nullity(M),
    ("FFMatrix", "right_nullity"): lambda M: _nullity(M),
    ("NumberField_absolute", "number_of_roots_of_unity"): lambda K: K.degree() != 2,
    ("CartanType_", "rank"): lambda C: C._whole(),
    ("Graph", "eccentricity"): lambda G, *args, **kwds: _every_vertex(G, *args, **kwds),
    ("Integer", "factor"): lambda n, *args, **kwds: _powers(n, kwds),
    ("Integer", "__rpow__"): lambda n, b, m=None: m is not None,
}
for _name in ("eigenvectors_left", "eigenvectors_right", "left_eigenvectors", "right_eigenvectors"):
    WHERE["Matrix", _name] = lambda M, *args, **kwds: str(M.base_ring()) == "Symbolic Ring"  # (over ZZ and QQ the multiplicity is an int)

# In place of a place: @ is that of the argument's own method of the same name (or of the one after it); + is a function
# that reads an iterable, whose elements decide; # converts only for an integer as first argument; ! not for Python's own
# numbers there; ? not if all arguments are Python ints; ^ is factor
FUNCTIONS = ("add:+ ceil ceiling conjugate:! derivative diff dim:@dimension divisors:* euler_phi factor:^ falling_factorial fibonacci floor"
             " gcd imag:! imag_part:! isqrt lcm ln:? log:? moebius:# mul:+ norm:@ number_of_divisors prime_pi:! prod:+"
             " rank:@ real:! real_part:! rising_factorial sigma sqrt:,* squarefree_part sum:+ valuation:@ xgcd:*")

Integer = None  # sage_all's, once that module is loaded
_SMALL = {}     # n -> Integer(n) for small n: a lookup is cheaper than a new object
_new = int.__new__
_frame = _sys._getframe


def _integer(r):
    """The int r as an Integer; anything else as it is."""
    if type(r) is int:
        return _SMALL[r] if r in _SMALL else _new(Integer, r)
    return r


def _each(f, r):
    """f on each element of r, a list, a tuple or an iterator, in a container of the same type."""
    t = type(r)
    if hasattr(t, "__next__"):
        return map(f, r)  # (each when it is asked for: the list behind an iterator may change until then)
    if t is list:
        return [f(x) for x in r]
    if t is tuple:
        return tuple([f(x) for x in r])
    if isinstance(r, list):  # (a factorization: a new one, for the library may keep this one)
        s = t.__new__(t)
        list.extend(s, [f(x) for x in list.__iter__(r)])
        if hasattr(r, "__dict__"):
            s.__dict__.update(r.__dict__)
        return s
    return r


def _lazy(r):
    """map(_integer, r), written out."""
    small, new, cls = _SMALL, _new, Integer
    for x in r:
        yield x if type(x) is not int else small[x] if x in small else new(cls, x)


def _numbers(r):
    """_each(_integer, r), with a short way for ints only."""
    t = type(r)
    if hasattr(t, "__next__"):
        return _lazy(r)
    if t is list or t is tuple:
        values = r
        kinds = set(map(type, values))
        if int in kinds:
            if len(kinds) > 1:
                values = [_integer(x) for x in values]
            else:
                try:
                    values = list(map(_SMALL.__getitem__, values))
                except KeyError:
                    values = [_new(Integer, x) for x in values]
        return values if t is list else tuple(values)
    return _each(_integer, r)


def _at(place):
    """The function that converts what is at one place."""
    if not place:
        return _integer
    head, f = place[0], _at(place[1:])
    if head == "*":
        return _numbers if f is _integer else lambda r: _each(f, r)
    if head == "v":
        return lambda r: {k: f(x) for k, x in r.items()} if type(r) is dict else r
    if head == "k":
        return lambda r: {f(k): x for k, x in r.items()} if type(r) is dict else r
    i = int(head)
    return lambda r: r[:i] + (f(r[i]),) + r[i + 1:] if type(r) is tuple and i < len(r) else r


def _pair(r):
    """Both of a pair of ints."""
    return (_integer(r[0]), _integer(r[1])) if type(r) is tuple and len(r) == 2 else r


def _converter(places):
    if places == "0,1":
        return _pair
    if places == "*0,*1":
        return lambda r: _each(_pair, r)
    fs = [_at(p) for p in places.split(",")]
    if len(fs) == 1:
        return fs[0]

    def convert(r):
        for f in fs:
            r = f(r)
        return r
    return convert


def _every_vertex(G, v=None, by_weight=False, algorithm=None, weight_function=None, check_weight=True, dist_dict=None,
                  with_labels=False):
    """Whether G.eccentricity(...) is Sage's search from all vertices at once, which counts in Integers."""
    if by_weight or weight_function is not None or dist_dict is not None or algorithm not in (None, "BFS", "DHV"):
        return False
    return v is None or set(v if isinstance(v, list) else [v]).issuperset(G)


def _powers(n, kwds):
    """The places in factor(n), n an integer: the exponents are Integers for n of one machine word."""
    return "*0,*1" if -1 << 63 < n < 1 << 63 and kwds.get("limit") is None else "*0"


def _nullity(M):
    """Whether Sage's nullity of M is an Integer: over Z/nZ, n > 2, RDF and CDF."""
    F = M.base_ring()
    kind = type(F).__name__
    return kind in ("RealDoubleField_", "ComplexDoubleField_") or kind == "IntegerModRing_" and F.order() > 2


def method(f, places="", where=None):
    """The method f, with an Integer at the places for a caller outside the library."""
    if where is not None:
        convert = _converter(places)

        def w(self, *args, **kwds):
            r = f(self, *args, **kwds)
            try:
                if LIBRARY in _frame(1).f_globals:
                    return r
            except ValueError:
                pass
            there = where(self, *args, **kwds)
            return _CONVERTERS[there](r) if type(there) is str else convert(r) if there else r
    elif places:
        convert = _converter(places)

        def w(self, *args, **kwds):
            r = f(self, *args, **kwds)
            try:
                if LIBRARY in _frame(1).f_globals:
                    return r
            except ValueError:  # (called by C itself)
                pass
            return convert(r)
    else:
        code = getattr(f, "__code__", None)
        if code is not None and not code.co_flags & 12 and code.co_argcount == 1:
            # (written out: these are the accessors, called most and cheapest)
            def w(self):
                r = f(self)
                if type(r) is int:
                    try:
                        if LIBRARY in _frame(1).f_globals:
                            return r
                    except ValueError:
                        pass
                    return _SMALL[r] if r in _SMALL else _new(Integer, r)
                return r
        elif code is not None and f.__name__ in ("__getitem__", "__mul__") and not code.co_flags & 12 and code.co_argcount == 2:
            def w(self, other):
                r = f(self, other)
                if type(r) is int:
                    try:
                        if LIBRARY in _frame(1).f_globals:
                            return r
                    except ValueError:
                        pass
                    return _SMALL[r] if r in _SMALL else _new(Integer, r)
                return r
            # (the parameter keeps its name, for help() and for a call by keyword)
            w.__code__ = w.__code__.replace(co_varnames=tuple(code.co_varnames[:2]) + w.__code__.co_varnames[2:])
        else:
            def w(self, *args, **kwds):
                r = f(self, *args, **kwds)
                if type(r) is int:
                    try:
                        if LIBRARY in _frame(1).f_globals:
                            return r
                    except ValueError:
                        pass
                    return _SMALL[r] if r in _SMALL else _new(Integer, r)
                return r
    w = _functools.wraps(f)(w)
    w._sagebrush_integers, w._sagebrush_where = places, where
    return w


def _table(text):
    for item in text.split():
        name, _, places = item.partition(":")
        yield name, places


def install(module):
    """Wrap the methods of a module of the library that has just been loaded."""
    global Integer
    g = module.__dict__
    if module.__name__ == "sage_all":
        Integer = g["Integer"]
        _SMALL.update((n, _new(Integer, n)) for n in range(-256, 1025))
        Integer.__invert__ = _inverse
    for cls, text in METHODS.get(module.__name__, {}).items():
        C, made = g.get(cls), {}
        for name, places in _table(text):
            f = getattr(C, name, None)
            if f is not None:  # (engine/py/test_integers.py says when the table names what isn't there)
                where = WHERE.get((cls, name))
                key = id(f), places, where
                w = made.get(key)  # (two names of one function stay so: pickle finds it by the first)
                if w is None:
                    w = made[key] = method(f, places, where)
                setattr(C, name, w)
        for name, w in [(n, w) for n, w in vars(C).items() if getattr(w, "_sagebrush_integers", None) is not None] if made else ():
            if w.__module__ != module.__name__ or _operator.attrgetter(w.__qualname__)(module) is not w:
                w.__module__, w.__qualname__ = module.__name__, "%s.%s" % (cls, name)  # (inherited: pickle finds this one)


def _inverse(n):
    """~n is 1/n for the user, as in Sage; the library's own masks keep Python's."""
    try:
        if LIBRARY in _frame(1).f_globals:
            return int.__invert__(n)
    except ValueError:
        pass
    return Integer(1)/n


def _marked(x, name):
    """The places of x's own method of that name, or None."""
    return getattr(getattr(type(x), name, None), "_sagebrush_integers", None)


def _argument(f):
    """The function that finds f's first argument, given by its place or by its name."""
    name = f.__code__.co_varnames[0] if f.__code__.co_argcount else ""
    return lambda args, kwds: args[0] if args else kwds.get(name)


def _read(x, seen):
    """The elements of the iterator x, read here: outside the library, so that a map over a wrapped method gives Integers.
    seen gets the type of the first."""
    for e in x:
        if not seen:
            seen.append(type(e))
        yield e


def _first(x):
    """The type of the first element that the user sees in x, None if x is empty, int if that can't be told."""
    t = type(x)
    if t is list or t is tuple:
        return type(x[0]) if x else None
    if t.__module__ == "builtins" or any(_marked(x, n) is not None for n in ("__iter__", "__getitem__", "list")):
        for e in x:
            return type(e)
        return None
    try:
        return int if len(x) else None
    except Exception:
        return int


def _reader(f, name):
    """sum and prod. The library adds up ints also where the user sees Integers: the result is an Integer if the elements
    are, whatever the start is; of no elements it is the start as it was given, and an empty product without one is an
    Integer 1."""
    product, first = name in ("prod", "mul"), _argument(f)

    @_functools.wraps(f)
    def w(*args, **kwds):
        x = first(args, kwds) if product else args[0] if args else None
        t, seen = type(x), None
        if t.__module__ in ("builtins", "itertools") and hasattr(t, "__next__") and (product or t is not _Generator):
            seen = []
            if args:
                args = (_read(x, seen),) + args[1:]
            else:
                kwds = {k: _read(x, seen) if v is x else v for k, v in kwds.items()}
        r = f(*args, **kwds)
        if type(r) is not int or len(args) > 3:  # (sum(f, k, a, b) is symbolic)
            return r
        kind = _first(x) if seen is None else seen[0] if seen else None
        if kind is None:
            return _integer(r) if product and (args[1] if len(args) > 1 else kwds.get("z")) is None else r
        return r if kind is int or kind is bool else _integer(r)
    return w


def _exported(f, name, places):
    if places == "+":
        return _reader(f, name)
    if places == "?":
        @_functools.wraps(f)
        def w(*args, **kwds):
            r = f(*args, **kwds)
            if type(r) is int:
                for a in (*args, *kwds.values()) if kwds else args:
                    if type(a) is not int:
                        return _integer(r)
            return r
    elif places in ("#", "!"):
        plain, first = places == "!", _argument(f)

        @_functools.wraps(f)
        def w(*args, **kwds):
            r = f(*args, **kwds)
            if type(r) is int:
                x = first(args, kwds)
                if type(x) not in (int, bool, float) if plain else isinstance(x, int):
                    return _integer(r)
            return r
    elif places[:1] == "@":
        own, first = places[1:] or name, _argument(f)

        @_functools.wraps(f)
        def w(*args, **kwds):
            r = f(*args, **kwds)
            if type(r) is int:
                x = first(args, kwds)
                if _marked(x, own) == "":
                    where = getattr(type(x), own)._sagebrush_where
                    return _integer(r) if where is None or where(x) else r
            return r
    elif places == "^":
        first = _argument(f)

        @_functools.wraps(f)
        def w(*args, **kwds):
            r, n = f(*args, **kwds), first(args, kwds)
            return _CONVERTERS[_powers(n, kwds) if isinstance(n, int) else "*0"](r)
    elif places == ",*":  # (sqrt: one root, or the list of all)
        @_functools.wraps(f)
        def w(*args, **kwds):
            r = f(*args, **kwds)
            if type(r) is int:
                return _SMALL[r] if r in _SMALL else _new(Integer, r)
            return _numbers(r) if type(r) is list else r
    elif places:
        convert = _converter(places)

        @_functools.wraps(f)
        def w(*args, **kwds):
            return convert(f(*args, **kwds))
    elif f.__code__.co_flags & 12 == 4 and not f.__code__.co_kwonlyargcount:
        # (gcd and lcm, called most: no dictionary of keywords is made)
        small, new, cls = _SMALL, _new, Integer

        @_functools.wraps(f)
        def w(*args):
            r = f(*args)
            if type(r) is int:
                return small[r] if r in small else new(cls, r)
            return r
    else:
        @_functools.wraps(f)
        def w(*args, **kwds):
            r = f(*args, **kwds)
            if type(r) is int:
                return _SMALL[r] if r in _SMALL else _new(Integer, r)
            return r
    return w


_CONVERTERS = {places: _converter(places) for places in ("*0", "*0,*1")}
_USER = {}  # the wrapped functions, by name


def functions(names):
    """The dictionary names, of the exported names, with the functions of the table wrapped."""
    table, made = dict(_table(FUNCTIONS)), {}
    for name, f in names.items():
        if name in table and type(f) is _Function:
            w = made.get(id(f))  # (ln is log, mul is prod: they stay one function, and pickle finds it)
            if w is None:
                w = made[id(f)] = _exported(f, name, table[name])
                w.__module__ = "sagebrush.sage"  # (where pickle finds it)
                w._sagebrush_integers = table[name]
            if name == "moebius":
                own, each = f.range, _converter("*")
                w.range = _functools.wraps(own)(lambda *args, **kwds: each(own(*args, **kwds)))
                w.range.__module__, w.range.__qualname__ = "sagebrush.sage", "moebius.range"
            names[name] = _USER[name] = w
    return names


def session(g):
    """Make g, a copy of the library's globals, a user's: sage_eval runs the user's text in it."""
    g.pop(LIBRARY, None)
    g.update(_USER)
