"""Write or check lib/_integer_boundary.py, Sage mode's int/Integer boundary table (design/integer.md section 3).

    python3 scripts/integer_boundary.py --write    # regenerate lib/_integer_boundary.py
    python3 scripts/integer_boundary.py --check    # fail if it is stale, or a mixed entry has no rule

The input is design/integer-rows/census.json: for each Sagebrush callable and result position ("result", the
"item"s of a returned list or tuple, a dict's "key"s and "value"s), how often Sage 10.10 gave a Python int or an
Integer at the same call sites.  A position where Sage gave only ints goes into INT; one where it gave only
Integers needs no entry (Integer is the default).  A position where Sage gave both (E2) needs a rule below,
saying which input gives which as Sage decides it; --check fails until it has one, and fails on a rule for a
position the census doesn't see as mixed.
"""
import json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CENSUS = os.path.join(ROOT, "design", "integer-rows", "census.json")
OUT = os.path.join(ROOT, "lib", "_integer_boundary.py")

# (callable, position) -> (rule, what Sage does).  The rule names a predicate in lib/_integer_boundary_rules.py.
RULES = {
    ("_sage_ffmat:FFMatrix.rank", "result"): ("int_unless_odd_prime_field", "int over GF(2) and GF(p^k), k > 1; Integer over GF(p), p odd"),
    ("_sage_ffmat:FFMatrix.nullity", "result"): ("int_unless_odd_prime_field", "as rank"),
    ("_sage_matrix:Matrix.rank", "result"): ("int", "Sage: int up to 4x4, by shape at 5 and 6, Integer from 7x7 (its algorithm's choice); always int here, as nrows/ncols (ruling Dec 2 2026; sage-tests/test_integer_rank_type.deviations.md)"),
    ("_sage_modsym:_ModularSymbolsSubspace.dimension", "result"): ("int_if_whole_ambient", "Integer on a proper subspace; int where Sage returns the ambient space itself (a new or cuspidal submodule that is all of it)"),
    ("_sage_nf:NumberField_absolute.number_of_roots_of_unity", "result"): ("int_if_quadratic", "int for a quadratic field, Integer otherwise"),
    ("_sage_series:Series.valuation", "result"): ("int_if_laurent", "int for a Laurent series, Integer for a power series"),
    ("_sage_matrix:Matrix.left_nullity", "result"): ("int", "as rank (ruling Dec 2 2026)"),
    ("_sage_lie:CartanType_.rank", "result"): ("int_if_F_or_G", "int for types F and G (also affine) and a product of them, Integer for every other type (Sage's reducible types depend on the session's earlier types; a fresh session's answer)"),
    ("_sage_polyhedra:PolyhedronFace.ambient_H_indices", "item"): ("int_if_empty_face", "int for the empty face (dimension -1), Integer otherwise"),
    ("_sage_coding:LinearCode.dimension", "result"): ("int_unless_odd_prime_field", "as an FF matrix's rank: int over GF(2) and GF(p^k), Integer over GF(p), p odd (the dual code's too)"),
    ("_sage_sandpile:Sandpile.dict", "key"): ("as_given", "the vertices as given: a built-in family's are ints, a user's graph's its own labels"),
    ("_sage_sandpile:SandpileConfig.fire_vertex", "key"): ("as_given", "the configuration's vertices as it was given them (a dict's own keys: Integers for literals), kept by firing"),
    ("_sage_sandpile:SandpileConfig.deg", "result"): ("as_given", "the sum of the values, as given (a built-in configuration's are ints)"),
    ("_sage_sandpile:SandpileDivisor.deg", "result"): ("as_given", "the sum of the values, as given"),
    ("sage.graphs.graph:Graph.get_pos", "key"): ("as_given", "the graph's vertices, as given (a built-in graph's are ints)"),
    ("sage.graphs.graph:Graph.shortest_path", "item"): ("path_ends_given", "the two ends are the arguments as given; the vertices between them are the graph's own (ints for an integer-labelled graph)"),
    ("sage_all:sage_eval", "result"): ("as_given", "what the evaluated code gives (preparse=False: Python's ints)"),
    ("sage_all:prod", "result"): ("follow_elements", "int when every factor is a Python int, Integer otherwise (and for the empty product)"),
    ("sage_all:sum", "result"): ("follow_elements_empty_int", "int when every term is a Python int (the empty sum too: Python's 0), Integer otherwise"),
    ("_graphics:options", "value"): ("as_given", "built-in defaults are int; values the user passed are kept as given"),
    ("_sage_coding:LinearCodeInformationSetDecoder.decoding_interval", "item"): ("interval_by_form", "a number of errors w: (0, w), 0 an int and w as given; an interval: both Integers (a pair of Python ints too, in a fresh Sage 10.10 session)"),
    ("_sage_ff:RingExtension_ff.degree", "result"): ("int_unless_over_itself", "int over its base; Integer for degree(L) over L itself"),
}


def build():
    census = json.load(open(CENSUS))["callables"]
    ints, rules, errors = {}, {}, []
    for name in sorted(census):
        for pos, kinds in sorted(census[name]["positions"].items()):
            key = (name, pos)
            if set(kinds) == {"int"}:
                ints.setdefault(name, []).append(pos)
            elif len(kinds) > 1:
                if key not in RULES:
                    errors.append("mixed int/Integer with no rule: %s %s %s" % (name, pos, kinds))
                else:
                    rules.setdefault(name, []).append((pos, RULES[key][0]))
    for key in RULES:
        if key[0] not in census or len(census[key[0]]["positions"].get(key[1], {})) < 2:
            errors.append("rule for a position the census doesn't see as mixed: %s %s" % key)
    lines = [
        '"""Sage mode\'s int/Integer boundary (design/integer.md section 3): for each Sage-layer callable, the result',
        'positions where Sage 10.10 gives a Python int; every other int a Sage-layer callable returns becomes an Integer.',
        'Pure data, no imports.  Written by `python3 scripts/integer_boundary.py --write` from',
        'design/integer-rows/census.json; CI runs --check.',
        '"""',
        "",
        "# callable -> positions (result, item, key, value) where Sage gives a Python int",
        "INT = {",
    ]
    lines += ["    %r: %r," % (n, tuple(p)) for n, p in sorted(ints.items())]
    lines += ["}", "", "# callable -> ((position, rule), ...) where Sage's type depends on the input", "RULES = {"]
    lines += ["    %r: %r," % (n, tuple(r)) for n, r in sorted(rules.items())]
    lines += ["}", ""]
    return "\n".join(lines), errors


def main():
    text, errors = build()
    for e in errors:
        print(e, file=sys.stderr)
    if "--write" in sys.argv:
        open(OUT, "w").write(text)
        print("wrote %s" % os.path.relpath(OUT, ROOT))
    elif "--check" in sys.argv:
        if not os.path.exists(OUT) or open(OUT).read() != text:
            errors.append("%s is stale: run python3 scripts/integer_boundary.py --write" % os.path.relpath(OUT, ROOT))
            print(errors[-1], file=sys.stderr)
    else:
        sys.exit(__doc__)
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
