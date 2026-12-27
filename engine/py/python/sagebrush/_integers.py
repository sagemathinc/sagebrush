"""Where Sage gives an Integer, the library gives the user one too.

The Sage layer's modules (_sagelib/, the browser runtime's lib/ files) count
in Python ints: in JavaScript int and Integer are one type, and CPython's
arithmetic is fastest on its own.  Under CPython a user then met an int where
Sage has an Integer, and gcd(4, 6)/lcm(4, 6) was the float 0.1666... for 1/6.

So a value is converted at the door, where it leaves the library:

* sagebrush.sage exports the functions of FUNCTIONS wrapped (function()).  The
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
import sys as _sys
from types import FunctionType as _Function, GeneratorType as _Generator

# in the globals of every module of the library
LIBRARY = "_sagebrush_library"

_PADIC = ("absolute_degree absolute_e absolute_f characteristic degree e f inertia_degree precision_cap prime"
          " ramification_index relative_degree relative_e relative_f residue_characteristic")
_SPACE = "degree dimension level weight"

METHODS = {
    "_parents": {
        "FactorizationOrder": "__call__:*0 expand gcd:*0 lcm:*0 prod radical:*0 subs:*0 unit value",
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
        "Graph": "eccentricity:*",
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
        "CartanType_": "__getitem__ rank",
        "Family": "cardinality",
    },
    "_sage_matrix": {
        "Matrix": "__getitem__ det determinant diagonal:* dict:v eigenvectors_left:*2 eigenvectors_right:*2 elementary_divisors:*"
                  " left_eigenvectors:*2 kernel_dimension list:* right_eigenvectors:*2 trace",
        "Vector": "__getitem__ __iter__:* __mul__ dict:v dot_product list:*",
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
        "Integer": "__round__ as_integer_ratio:0,1 conjugate divisors:* factor:*0,*1 nth_root:,0 xgcd:0,1,2",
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

# where Sage's answer depends on the object: an Integer only if this is true
WHERE = {
    ("FFMatrix", "nullity"): lambda M: _nullity(M), ("FFMatrix", "left_nullity"): lambda M: _nullity(M),
    ("FFMatrix", "right_nullity"): lambda M: _nullity(M),
    ("NumberField_absolute", "number_of_roots_of_unity"): lambda K: K.degree() != 2,
    ("CartanType_", "rank"): lambda C: _classical(C), ("CartanType_", "__getitem__"): lambda C: _classical(C),
}
for _name in ("eigenvectors_left", "eigenvectors_right", "left_eigenvectors", "right_eigenvectors"):
    WHERE["Matrix", _name] = lambda M: str(M.base_ring()) == "Symbolic Ring"  # (over ZZ and QQ the multiplicity is an int)

# In place of a place: @ is that of the argument's own method of the same name (or of the one after it); + is a function
# that reads an iterable, whose elements decide; # converts only for an integer as first argument; ! not for Python's own
# numbers there
FUNCTIONS = ("add:+ ceil ceiling conjugate:! derivative diff dim:@dimension divisors:* euler_phi factor:*0 falling_factorial fibonacci floor"
             " gcd imag:! imag_part:! isqrt lcm ln log moebius:# mul:+ norm:@ number_of_divisors prime_pi:! prod:+"
             " rank:@ real:! real_part:! rising_factorial sigma sqrt:,* squarefree_part sum:+ valuation:@ xgcd:*")

_ITERATORS = (type(iter([])), type(iter(())))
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
    return (f(x) for x in r) if hasattr(t, "__next__") else r


def _numbers(r):
    """_each(_integer, r), with a short way for ints only."""
    t = type(r)
    if t is list or t is tuple or t in _ITERATORS:
        values = r if t is list else list(r)
        kinds = set(map(type, values))
        if int in kinds:
            if len(kinds) > 1:
                values = [_integer(x) for x in values]
            else:
                try:
                    values = list(map(_SMALL.__getitem__, values))
                except KeyError:
                    values = [_new(Integer, x) for x in values]
        return values if t is list else tuple(values) if t is tuple else iter(values)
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


def _converter(places):
    fs = [_at(p) for p in places.split(",")]
    if len(fs) == 1:
        return fs[0]

    def convert(r):
        for f in fs:
            r = f(r)
        return r
    return convert


def _classical(C):
    """Whether the rank of the Cartan type C is one that its maker chose: that of F4 and G2 is an int."""
    for c in getattr(C, "_components", None) or (C,):
        if getattr(c, "_letter", None) not in (None, "F", "G"):
            return True
    return False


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
            return convert(r) if where(self) else r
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
        elif getattr(f, "__name__", "") in ("__getitem__", "__mul__"):
            def w(self, i, /):
                r = f(self, i)
                if type(r) is int:
                    try:
                        if LIBRARY in _frame(1).f_globals:
                            return r
                    except ValueError:
                        pass
                    return _SMALL[r] if r in _SMALL else _new(Integer, r)
                return r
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
    for cls, text in METHODS.get(module.__name__, {}).items():
        for name, places in _table(text):
            f = getattr(g.get(cls), name, None)
            if f is not None:  # (engine/py/test_integers.py says when the table names what isn't there)
                setattr(g[cls], name, method(f, places, WHERE.get((cls, name))))


def _marked(x, name):
    """The places of x's own method of that name, or None."""
    return getattr(getattr(type(x), name, None), "_sagebrush_integers", None)


def _read(x, seen):
    """The elements of the iterator x, read here: outside the library, so that a map over a wrapped method gives Integers."""
    for e in x:
        seen[0] = True
        yield e


def _reader(f, name):
    """sum, prod: of the ints of a range Sage has an int, of the entries of a vector an Integer, and an empty product is one."""
    product = name in ("prod", "mul")

    @_functools.wraps(f)
    def w(*args, **kwds):
        x = args[0] if args else None
        t, seen = type(x), [False]
        read = t.__module__ in ("builtins", "itertools") and hasattr(t, "__next__") and (product or t is not _Generator)
        if read:
            args = (_read(x, seen),) + args[1:]
        r = f(*args, **kwds)
        if type(r) is int:
            if product and (not seen[0] if read else t in (list, tuple, set, dict) and not x):
                return _integer(r)
            if any(_marked(x, n) is not None for n in ("__iter__", "__getitem__", "list")):
                return _integer(r)
        return r
    return w


def _exported(f, name, places):
    if places == "+":
        return _reader(f, name)
    if places in ("#", "!"):
        plain = places == "!"

        @_functools.wraps(f)
        def w(*args, **kwds):
            r = f(*args, **kwds)
            if type(r) is int and args and (type(args[0]) not in (int, bool, float) if plain else isinstance(args[0], int)):
                return _integer(r)
            return r
    elif places[:1] == "@":
        own = places[1:] or name

        @_functools.wraps(f)
        def w(*args, **kwds):
            r = f(*args, **kwds)
            if type(r) is int and args and _marked(args[0], own) == "":
                where = getattr(type(args[0]), own)._sagebrush_where
                return _integer(r) if where is None or where(args[0]) else r
            return r
    elif name == "factor":
        rational, integer = _converter(places), _converter("*0,*1")

        @_functools.wraps(f)
        def w(*args, **kwds):
            r = f(*args, **kwds)
            return (integer if args and isinstance(args[0], int) else rational)(r)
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


def functions(names):
    """The dictionary names, of the exported names, with the functions of the table wrapped."""
    table = dict(_table(FUNCTIONS))
    for name, f in names.items():
        if name in table and type(f) is _Function:
            w = _exported(f, name, table[name])
            w.__module__ = "sagebrush.sage"  # (where pickle finds it)
            w._sagebrush_integers = table[name]
            if name == "moebius":
                own, each = f.range, _converter("*")
                w.range = _functools.wraps(own)(lambda *args, **kwds: each(own(*args, **kwds)))
            names[name] = w
    return names
