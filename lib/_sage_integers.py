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

This file serves CPython (the sagebrush package, where it is _integers.py) and
Sagebrush's own runtime, in a Python program that imports sage (lib/sage.py; in
Sage mode an int is an Integer, and nothing here is loaded).  CPython's methods
look at their caller.  The runtime's don't: its library calls the plain method
by itself (set_plain; src/runtime/object.ts sageLayer).

Sage itself returns a Python int in many places (a matrix's nrows(), most
ngens(), the exponents of a factorization), and there an int stays an int:
only what the tables name is converted, and in a container only the places
they name.  engine/py/test_integers.py holds the types that Sage 10.10 printed.

A place is written after a colon.  None is the value itself; * is each element
of a list, tuple or iterator, a digit that element of a tuple, v the values
and k the keys of a dictionary, and they go inward from left to right: *0 is
the primes of a factorization, *1 its exponents; a comma separates two places. A
q at the end makes a Rational and an s an element of SR, where the parent is QQ
or SR and the library holds a whole value as an int; an i makes a plain int,
where Sage has one and the library counts in Integers.
"""

import functools as _functools
import operator as _operator
import sys as _sys
try:
    import _sbengine
except ImportError:  # (CPython)
    _sbengine = None
_HOME = "sagebrush.sage" if _sbengine is None else "sage.all"  # (the module of the exported functions)
from copy import copy as _copy
from types import FunctionType as _Function, GeneratorType as _Generator

# in the globals of every module of the library
LIBRARY = "_sagebrush_library"

_PADIC = ("absolute_degree absolute_e absolute_f characteristic degree e f inertia_degree precision_cap prime"
          " ramification_index relative_degree relative_e relative_f residue_characteristic")
_SPACE = "degree dimension level weight"

METHODS = {
    "_parents": {
        "FactorizationOrder": "expand prod unit value",
        "ParentMethods": "characteristic",
    },
    "_sage_cf": {
        "Periodic": "period:* period_length preperiod:* preperiod_length",
    },
    "_sage_coding": {
        "AbstractLinearCode": "minimum_distance:i weight_distribution:*i",
        "HammingCode": "minimum_distance:i",
        "LinearCodeInformationSetDecoder": "decoding_interval:*",
    },
    "_sage_combinat": {
        "Partition": "cells:**i corners:*1i frobenius_coordinates:1*i length:i sign:i",
        "Permutation": "descents:*i inversions:**i",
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
        "Expression": "coefficients:**s degree:s nintegral:2,3 nintegrate:2,3",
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
        "DiGraph": "in_degree:i,*i,vi out_degree:i,*i,vi",
        "GenericGraph": "degree:i,*i,vi num_edges:i num_verts:i order:i size:i",
        "Graph": "chromatic_number:i clique_number:i degree_sequence:*i eccentricity:*,v edge_connectivity:i girth:i"
                 " vertex_connectivity:i wiener_index:i",
    },
    "_sage_groups": {
        "AbelianGroup": "ngens:i",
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
        "WeylGroupElement": "length:i",
    },
    "_sage_matrix": {
        "Matrix": "__getitem__ det determinant diagonal:* dict:v eigenvectors_left:*2 eigenvectors_right:*2 elementary_divisors:*"
                  " left_eigenvectors:*2 kernel_dimension list:* right_eigenvectors:*2 trace",
        "Vector": "__getitem__ __iter__:* __mul__ __reversed__:* degree:i dict:v dot_product list:*",
    },
    "_sage_modsym": {
        "_ModularSymbolsSubspace": "dimension level rank sturm_bound",
        "ModularSymbolsMethods": "sturm_bound",
    },
    "_sage_mpoly": {
        "MPolynomial": "factor:*0 number_of_terms:i nvariables:i",
        "MPolynomialRing_": "krull_dimension:i ngens:i",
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
        "NumberFieldElement": "__getitem__:q __iter__:*q absolute_norm list:*q norm relative_norm trace valuation",
        "NumberField_absolute": "absolute_degree absolute_discriminant class_number degree disc discriminant number_of_roots_of_unity"
                                " relative_degree relative_discriminant signature:0,1 unit_rank zeta_order",
    },
    "_sage_nf_classgroup": {
        "ClassGroup": "cardinality elementary_divisors:* exponent gens_orders:* invariants:* order",
        "UnitGroup": "elementary_divisors:* gens_orders:* invariants:* log:* torsion_generator_order",
        "_IdealClass": "exponents:* list:* multiplicative_order order",
    },
    "_sage_nf_ideal": {
        "NumberFieldIdeal": "absolute_norm:q ideal_class_log:* integral_split:1 norm:q ramification_index relative_norm:q"
                             " residue_class_degree smallest_integer valuation",
        "Order": "class_number degree discriminant index_in:q ngens",
        "PrimeIdeal": "absolute_norm:q integral_split:1 norm:q ramification_index relative_norm:q residue_class_degree smallest_integer valuation",
        "_ResidueField": "cardinality characteristic degree order",
    },
    "_sage_nf_more": {
        "RationalValueMethods": "factor:*0",
    },
    "_sage_nf_relative": {
        "_TowerField": "absolute_discriminant",
        "_TowerElement": "absolute_norm:q norm:q trace:q",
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
        "IntegerRing_class": "coerce",
        "Polynomial": "__call__ __getitem__ __iter__:* coefficients:* constant_coefficient content degree dict:v factor:*0 lc leading_coefficient list:* subs substitute",
        "PolynomialRing_": "characteristic",
        "RationalField": "absolute_degree degree ngens",
        "_Ring": "characteristic",
    },
    "_sage_polyhedra": {
        "Polyhedron_": "ambient_dim:i dim:i dimension:i equations_list:** inequalities_list:** integral_points_count:i n_Hrepresentation:i"
                       " n_Vrepresentation:i n_equations:i n_facets:i n_inequalities:i n_lines:i n_rays:i n_vertices:i",
        "PolyhedronFace": "ambient_H_indices:* ambient_V_indices:* dim:i",
        "_HRep": "index:i",
        "_VRep": "index:i",
    },
    "_sage_rdf": {
        "ComplexDoubleField_": "characteristic",
        "RealDoubleElement": "__round__ as_integer_ratio:0,1",
        "RealDoubleField_": "characteristic",
    },
    "_sage_real": {
        "RealIntervalField_": "prec:i precision:i",
        "RealNumberMP": "__round__",
    },
    "_sage_rpoly": {
        "PolynomialInexact": "degree",
        "PolynomialRingInexact": "characteristic",
    },
    "_sage_series": {
        "Series": "valuation:i",
        "SeriesRing_": "characteristic",
    },
    "sage_all": {
        "Integer": "__divmod__:0,1 __rdivmod__:0,1 __round__ __rpow__ as_integer_ratio:0,1 conjugate divisors:* factor:*0,*1 kronecker:i nbits:i nth_root:,0"
                   " quo_rem:0,1 xgcd:0,1,2",
        "Rational": "__mod__ __rmod__ __round__ as_integer_ratio:0,1 ceil factor:*0 floor",
        "_ContinuedFraction": "__getitem__ __iter__:* preperiod:* preperiod_length quotient",
        "_ContinuedFractionReal": "__getitem__ __iter__:* period:* period_length preperiod:* preperiod_length quotient",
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

# where Sage's answer depends on the object and the arguments: an Integer only if this is true (a text: at these places; or
# the function that converts)
WHERE = {
    ("FFMatrix", "nullity"): lambda M: _nullity(M), ("FFMatrix", "left_nullity"): lambda M: _nullity(M),
    ("FFMatrix", "right_nullity"): lambda M: _nullity(M),
    ("NumberField_absolute", "number_of_roots_of_unity"): lambda K: K.degree() != 2,
    ("CartanType_", "rank"): lambda C: C._whole(),
    ("Graph", "eccentricity"): lambda G, *args, **kwds: _every_vertex(G, *args, **kwds),
    ("Integer", "factor"): lambda n, *args, **kwds: _powers(n, kwds),
    ("Integer", "__rpow__"): lambda n, b, m=None: m is not None,
    ("RationalValueMethods", "factor"): lambda a: _primes(a),
    ("Graph", "wiener_index"): lambda G, by_weight=False, *args, **kwds: not by_weight,
    ("MPolynomial", "factor"): lambda f, *args, **kwds: _constant_powers(f),
    ("MPolynomialRing_", "krull_dimension"): lambda R: "i" if R.base_ring().characteristic() == 0 else "",
    ("Series", "valuation"): lambda f: "i" if f.parent()._laurent else "",
    ("Vector", "__iter__"): lambda v: _entries(v), ("Vector", "__reversed__"): lambda v: _entries(v),
    ("Polynomial", "__iter__"): lambda p: "*t" if p.base_ring() is _ZZ else True,
    ("Matrix", "list"): lambda M, *args: "*s" if str(M.base_ring()) == "Symbolic Ring" else True,
}
for _name in ("absolute_norm", "norm", "relative_norm", "trace"):
    WHERE["NumberFieldElement", _name] = lambda a, *args, **kwds: "" if hasattr(a, "_ring") else "q"  # (_ring: the order it is in)
for _name in ("eigenvectors_left", "eigenvectors_right", "left_eigenvectors", "right_eigenvectors"):
    WHERE["Matrix", _name] = lambda M, *args, **kwds: str(M.base_ring()) == "Symbolic Ring"  # (over ZZ and QQ the multiplicity is an int)

# In place of a place: @ is that of the argument's own method of the same name (or of the one after it); + is a function
# that reads an iterable, whose elements decide; # converts only for an integer as first argument; ! not for Python's own
# numbers there; ? not if all arguments are Python ints; % is pow; ^ is factor; = and != convert into the ring of
# the first argument
FUNCTIONS = ("add:+ ceil ceiling conjugate:!= derivative:s det:@ diff:s dim:@dimension divisors:=* euler_phi factor:^ factorial:~ falling_factorial"
             " fibonacci floor fundamental_discriminant gcd imag:!= imag_part:!= isqrt lcm legendre_symbol:i ln:? log:? moebius:# mul:+ norm:@"
             " number_of_divisors parent:& pow:% prime_pi:! prod:+ product:+"
             " rank:@ real:!= real_part:!= rising_factorial sigma sqrt:,* squarefree_part sum:+ valuation:@ xgcd:=*")

Integer = Rational = _ZZ = _QQ = None  # sage_all's, once that module is loaded
_new = int.__new__
_frame = _sys._getframe


class _Table(dict):
    """n -> Integer(n), kept for small n only: a lookup is cheaper than a new object."""

    __slots__ = ()

    def __missing__(self, n):
        return _new(Integer, n)

    def __reduce__(self):
        return "_SMALL"


_SMALL = _Table()


_FORWARD, _BACKWARD = type(iter([])), type(reversed([]))


class _Map(map):
    """A map over an iterator of the library: a copy goes on by itself, and the length is known where the iterator's is."""

    __slots__ = ()

    def __reduce__(self):
        f, r = map.__reduce__(self)[1]
        if type(r) is _FORWARD or type(r) is _BACKWARD:
            # (the iterator's own way asks the class of its list for a new one, which is a _Map for a vector)
            return _resumed, (f, type(r) is _BACKWARD, *r.__reduce__()[1:])
        return _Map, (f, r)

    def __copy__(self):
        make, args = self.__reduce__()
        return make(*args) if make is _resumed else _Map(args[0], _copy(args[1]))

    def __length_hint__(self):
        return _operator.length_hint(map.__reduce__(self)[1][1])


def _resumed(f, backward, values, place=None):
    """The _Map of f over the iterator of the list values[0], forward or backward, at its place."""
    x = values[0]
    if isinstance(x, list):
        r = list.__reversed__(x) if backward else list.__iter__(x)
        if place is not None:
            r.__setstate__(place)
        return _Map(f, r)
    return _Map(f, iter(x))  # (at its end: it is over nothing)


def _integer(r):
    """The int r as an Integer; anything else as it is."""
    if type(r) is int:
        return _SMALL[r] if r in _SMALL else _new(Integer, r)
    return r


def _rational(r):
    """The int r as a Rational, where the parent is QQ."""
    return Rational._from_coprime_ints(r, 1) if type(r) is int else r


def _int(r):
    """The Integer r as Python's int."""
    return int(r) if type(r) is Integer else r


def _plain(x):
    """Whether x is an int of Python's, not one of Sage's."""
    return type(x) in (int, bool)


def _symbolic(r):
    """The int r as an element of SR."""
    return _sys.modules["sage_all"].SR(r) if type(r) is int else r


def _own(x):
    """The function that converts an int into x's ring: an Integer beside an int, a Rational beside a Rational."""
    if isinstance(x, (int, float)):
        return _integer
    if type(x) is Rational:
        return _rational
    parent = getattr(x, "parent", None)
    return _integer if parent is None else lambda r: parent()(r) if type(r) is int else r


def _each(f, r):
    """f on each element of r, a list, a tuple or an iterator, in a container of the same type."""
    t = type(r)
    if hasattr(t, "__next__"):
        return _Map(f, r)  # (each when it is asked for: the list behind an iterator may change until then)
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


def _numbers(r):
    """_each(_integer, r), with a short way for ints only."""
    t = type(r)
    if hasattr(t, "__next__"):
        return _Map(_integer, r)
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


def _at(place, last=None):
    """The function that converts what is at one place: into an Integer, or into a Rational (q), an element of SR (s)."""
    if not place:
        return last or _integer
    if place in "qsi":
        return _rational if place == "q" else _symbolic if place == "s" else _int
    if place == "*t":  # (an iterator over ints only)
        return lambda r: _Map(_SMALL.__getitem__, r)
    head, f = place[0], _at(place[1:], last)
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


def _constant_powers(f):
    """The places in f.factor(), f in several variables: of a constant over ZZ it is the factorization of the integer."""
    if f.base_ring() is _ZZ and f.is_constant():
        return _powers(int(f.constant_coefficient()), {})
    return "*0"


def _entries(v):
    """The places in iter(v): the entries of a vector over ZZ are ints, those over QQ are Rationals already."""
    if v._ring is _QQ:
        # (the library's own map; the runtime's maps have no parts to take)
        return (lambda r: r) if _sbengine is not None else lambda r: _Map(*r.__reduce__()[1])
    return "*t" if v._ring is _ZZ else True


def _primes(n):
    """The function that converts factor(n), n no integer: the primes are elements of n's number field, else Integers."""
    K = getattr(n, "_K", None)
    return _CONVERTERS["*0"] if K is None else lambda r: _each(_at("0", lambda p: K(p) if type(p) is int else p), r)


def _nullity(M):
    """Whether Sage's nullity of M is an Integer: over Z/nZ, n > 2, RDF and CDF."""
    F = M.base_ring()
    kind = type(F).__name__
    return kind in ("RealDoubleField_", "ComplexDoubleField_") or kind == "IntegerModRing_" and F.order() > 2


def method(f, places="", where=None):
    """The method f, with an Integer at the places for a caller outside the library."""
    if _sbengine is not None:
        return _for_the_user(f, places, where)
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
            if type(there) is str:
                return _CONVERTERS[there](r)
            return there(r) if callable(there) else convert(r) if there else r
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


def _for_the_user(f, places, where):
    """method() in Sagebrush's runtime, where the library's own code never comes here."""
    convert = _converter(places)
    if where is not None:
        def w(self, *args, **kwds):
            r = f(self, *args, **kwds)
            there = where(self, *args, **kwds)
            if type(there) is str:
                return _CONVERTERS[there](r)
            return there(r) if callable(there) else convert(r) if there else r
    else:
        def w(self, *args, **kwds):
            return convert(f(self, *args, **kwds))
    w = _functools.wraps(f)(w)
    w._sagebrush_integers, w._sagebrush_where = places, where
    return w


def _table(text):
    for item in text.split():
        name, _, places = item.partition(":")
        yield name, places


def install(module):
    """Wrap the methods of a module of the library that has just been loaded."""
    global Integer, Rational, _ZZ, _QQ
    g = module.__dict__
    if module.__name__ == "sage_all":
        Integer, Rational, _ZZ, _QQ = g["Integer"], g["Rational"], g["ZZ"], g["QQ"]
        _SMALL.update((n, _new(Integer, n)) for n in range(-256, 1025))
        Integer.__invert__ = _inverse
        if _sbengine is not None:
            _sbengine.set_integer(Integer)
            _sbengine.set_plain("__invert__", _inverse, int.__invert__)
            if _sbengine.python_layer():  # (a string that a Sage cell evaluates is read as the cell is)
                own, evaluated = g["sage_eval"], g["_sage_eval"]
                _sbengine.set_sage(own, _form(_functools.wraps(own)(lambda source, locals=None, cmds="", preparse=True: evaluated(source, locals, cmds, preparse, True))))
        Rational.__array_interface__ = property(_array_interface)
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
                if _sbengine is not None:
                    _sbengine.set_plain(name, w, f)
        for name, w in [(n, w) for n, w in vars(C).items() if getattr(w, "_sagebrush_integers", None) is not None] if made else ():
            if w.__module__ != module.__name__ or _operator.attrgetter(w.__qualname__)(module) is not w:
                w.__module__, w.__qualname__ = module.__name__, "%s.%s" % (cls, name)  # (inherited: pickle finds this one)


def _inverse(n):
    """~n is 1/n for the user, as in Sage; the library's own masks keep Python's."""
    try:
        if _sbengine is None and LIBRARY in _frame(1).f_globals:
            return int.__invert__(n)
    except ValueError:
        pass
    return Integer(1)/n


def _array_interface(q):
    """NumPy's array protocol: a rational is a float64 to NumPy, and an int64 if it is whole. One that is past them stays an
    object, exact."""
    import struct
    n, d = q._numerator, q._denominator
    if d == 1:
        if not -1 << 63 <= n < 1 << 63:
            raise AttributeError("the integer is too large for int64")
        kind, data = "i", struct.pack("=q", n)
    else:
        try:
            kind, data = "f", struct.pack("=d", n/d)
        except OverflowError:
            raise AttributeError("the number is too large for float64")
    return {"version": 3, "shape": (), "typestr": ("<" if _sys.byteorder == "little" else ">") + kind + "8", "data": bytearray(data)}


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
    product, first = name in ("prod", "mul", "product"), _argument(f)

    @_functools.wraps(f)
    def w(*args, **kwds):
        x = first(args, kwds) if product else args[0] if args else None
        t, seen = type(x), None
        if (t is _Map or t.__module__ in ("builtins", "itertools")) and hasattr(t, "__next__") and (product or t is not _Generator):
            seen = []
            if args:
                args = (_read(x, seen),) + args[1:]
            else:
                kwds = {k: _read(x, seen) if v is x else v for k, v in kwds.items()}
        r = f(*args, **kwds)
        if type(r) is not int:
            return r
        if name == "product" and (len(args) > 3 or "b" in kwds):
            return _integer(r)
        if len(args) > 3:  # (sum(f, k, a, b) is symbolic)
            return r
        kind = _first(x) if seen is None else seen[0] if seen else None
        if kind is None:
            return _integer(r) if product and (args[1] if len(args) > 1 else kwds.get("z")) is None else r
        return r if kind is int or kind is bool else _rational(r) if kind is Rational else _integer(r)
    return w


_FORMS = {}  # the functions' forms for code written in Sage, by name


def __getattr__(name):
    """A function's form for code written in Sage: pickle finds it here, also in a session that has no such forms."""
    if name in ("factorial", "sage_eval", "sqrt"):
        return _FORMS[name] if name in _FORMS else getattr(__import__("sage_all"), name)
    raise AttributeError("module %r has no attribute %r" % (__name__, name))


def _in_sage(f):
    """What a function that tells Python's ints from Sage's is in code written in Sage, a notebook's Sage cell, whose
    whole numbers are plain ints here: each is an Integer there.  The code's own language counts, not that of the cell
    that calls it (src/frontend.ts SAGE_FORMS)."""
    @_functools.wraps(f)
    def s(*args, **kwds):
        r = f(*args, **kwds)
        return _integer(r) if type(r) is int else _numbers(r) if type(r) is list else r
    return _form(s)


def _form(s):
    s.__module__, s.__qualname__ = __name__, s.__name__
    _FORMS[s.__name__] = s
    return s


def _exported(f, name, places):
    if places == "+":
        return _reader(f, name)
    if places == "?":
        @_functools.wraps(f)
        def w(*args, **kwds):
            r = f(*args, **kwds)
            if type(r) is int:
                for a in (*args, *kwds.values()) if kwds else args:
                    if type(a) is not int and a is not None:
                        return _integer(r)
            return r
    elif places == "%":
        # (Sage exports no pow, so it is Python's: pow(2, -1) is 0.5.  Beside a modulus one Integer is enough)
        python = __import__("builtins").pow

        @_functools.wraps(python)
        def w(base, exp, mod=None):
            if mod is None or Integer not in (type(base), type(exp), type(mod)):
                return python(base, exp, mod)
            if isinstance(base, int) and isinstance(exp, int) and isinstance(mod, int):
                return _integer(Integer(base).__pow__(exp, mod))
            return _integer(python(base, exp, mod))
        w.__wrapped__ = f  # (_sage_shim finds the user's function by it)
    elif places == "&":
        @_functools.wraps(f)
        def w(x):
            return int if type(x) is int and _plain(x) else f(x)
    elif places == "~":
        first = _argument(f)

        @_functools.wraps(f)
        def w(*args, **kwds):
            r = f(*args, **kwds)
            return (int(r) if _plain(first(args, kwds)) else _integer(r)) if isinstance(r, int) else r
    elif places in ("#", "!", "!="):
        plain, first, own = places != "#", _argument(f), places == "!="

        @_functools.wraps(f)
        def w(*args, **kwds):
            r = f(*args, **kwds)
            if type(r) is int:
                x = first(args, kwds)
                if type(x) not in (int, bool, float) if plain else isinstance(x, int):
                    return _own(x)(r) if own else _integer(r)
            return r
    elif places[:1] == "@":
        own, first = places[1:] or name, _argument(f)

        @_functools.wraps(f)
        def w(*args, **kwds):
            r = f(*args, **kwds)
            if type(r) is int:
                x = first(args, kwds)
                kind = _marked(x, own)
                if kind == "" or kind == "q":
                    where = getattr(type(x), own)._sagebrush_where
                    there = kind if where is None else where(x)
                    return _CONVERTERS[there if type(there) is str else kind](r) if there or there == "" else r
            return r
    elif places == "^":
        first = _argument(f)

        @_functools.wraps(f)
        def w(*args, **kwds):
            r, n = f(*args, **kwds), first(args, kwds)
            if isinstance(n, int):
                return _CONVERTERS[_powers(n, kwds)](r)
            where = getattr(getattr(type(n), "factor", None), "_sagebrush_where", None)
            there = where(n) if where is not None else None
            return _CONVERTERS[there](r) if type(there) is str else _primes(n)(r)
    elif places[:1] == "=":
        first = _argument(f)

        @_functools.wraps(f)
        def w(*args, **kwds):
            r, x = f(*args, **kwds), first(args, kwds)
            # (xgcd of one list or vector: of its elements)
            return _numbers(r) if isinstance(x, int) or name == "xgcd" and len(args) + len(kwds) < 2 else _each(_own(x), r)
    elif places == ",*":  # (sqrt: one root, or the list of all; of an int the user typed in they are in SR)
        first = _argument(f)

        @_functools.wraps(f)
        def w(*args, **kwds):
            if _plain(first(args, kwds)):
                r = f(*args, **{k: v for k, v in kwds.items() if k != "extend"})
                return _symbolic(r) if type(r) is int else _each(_symbolic, r) if type(r) is list else r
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


_CONVERTERS = {places: _converter(places) for places in ("", "i", "q", "*0", "*0,*1", "*t", "*s")}
_USER = {}  # the wrapped functions, by name


def functions(names):
    """The dictionary names, of the exported names, with the functions of the table wrapped."""
    table, made = dict(_table(FUNCTIONS)), {}
    for name, f in names.items():
        if name in table and type(f) is _Function:
            w = made.get(id(f))  # (ln is log, mul is prod: they stay one function, and pickle finds it)
            if w is None:
                w = made[id(f)] = _exported(f, name, table[name])
                w.__module__ = _HOME  # (where pickle finds it)
                w._sagebrush_integers = table[name]
                if _sbengine is not None and table[name] in ("%", "&", "~", ",*"):
                    s = f if name in ("parent", "pow") else _in_sage(f)  # (a power is as i**2 is there: called most)
                    _sbengine.set_sage(w, s)
                    if name == "pow":
                        _sbengine.set_sage(__import__("builtins").pow, s)  # (Python's own: after `del pow`)
            if name == "moebius":
                own, each = f.range, _converter("*")
                w.range = _functools.wraps(own)(lambda *args, **kwds: each(own(*args, **kwds)))
                w.range.__module__, w.range.__qualname__ = _HOME, "moebius.range"
            names[name] = _USER[name] = w
    return names


def session(g):
    """Make g, a copy of the library's globals, a user's: sage_eval runs the user's text in it."""
    g.pop(LIBRARY, None)
    g.update(_USER)


for _f in (_Map, _Table, _integer, _rational, _resumed, _symbolic) if _sbengine is None else ():
    _f.__module__ = _HOME  # (pickle finds them where the library is loaded)
