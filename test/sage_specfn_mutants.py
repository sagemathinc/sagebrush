"""Check the special-function and fraction-field boundaries with single faults."""
from sage_numerics_mutants import check, fault


if __name__ == "__main__":
    space = "import _sage_matrix as m\nm._FractionFieldSpace."
    check("specfn_constructors", [
        ("argument", fault("expr.bessel_I", "RDF(value.n(53))", "value.n(53)")),
        ("order", fault("expr.bessel_I", "double_order and prec >= 53", "False")),
        ("rounding", fault("expr.bessel_I", "_expr(x)._s", "_expr(RDF(x) if double_order else x)._s")),
        ("Complex Double Field", fault("expr.bessel_I", "bessel_I needs", "evaluation needs")),
        ("call", space + "__call__ = lambda self, entries: vector([1,2])"),
        ("zero", space + "zero = lambda self: vector([0,0])"),
        ("gen", space + "gen = lambda self, i: vector([1,0])"),
        ("basis", space + "basis = lambda self: [[1,0],[0,1]]"),
        ("membership", space + "__contains__ = lambda self, v: True"),
        ("explicit", fault("matrix.vector", "if args and isinstance(args[0], _FractionField)",
                           "if kwds and args and isinstance(args[0], _FractionField)")),
        ("sparse dictionary", fault("matrix.vector", "isinstance(args[0], dict)", "False")),
        ("inferred", fault("matrix.Vector.__init__", "isinstance(x, FractionFieldElement)", "False")),
        ("left product", fault("frac.FractionFieldElement.__mul__", "isinstance(o, Vector)", "False")),
        ("unrelated fields", fault("frac.FractionFieldElement.__mul__", "o.base_ring() is self._num.base_ring()", "True")),
        ("empty product", fault("matrix.Vector._inexact_lift", "isinstance(other, FractionFieldElement)", "False")),
    ])
