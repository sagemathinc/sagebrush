"""Check the special-function and fraction-field boundaries with single faults."""
from sage_numerics_mutants import check, fault


if __name__ == "__main__":
    space = "import _sage_matrix as m\nm._FractionFieldSpace."
    check("specfn_constructors", [
        ("false result", fault("sympy._BooleanAtom.__bool__", "return self is true", "return True")),
        ("degree doubling", fault("expr._chebyshev_value", "2 * a * a - 1", "2 * a * a + 1")),
        ("I square", fault("sympy._reduce_i", "if base._s == _IMAGINARY_UNIT._s:", "if False:")),
        ("I rebuilt", fault("sympy._reduce_i", "b = _reduce_i(a)", "b = a")),
        ("I quotient", fault("sympy._reduce_i", 'if k == -1 and _kind(base) == "add":', "if False:")),
        ("constant keys", fault("sympy._key", 'return ("constant", e._s)', 'return ("constant",)')),
        ("parsed Bessel", fault("expr._expr", 'if "@bessel_I" in e._s:', "if False:")),
        ("mixed products", fault("matrix.Vector.__init__", "not any(isinstance(x, _sa()._Expr) for x in items)", "True")),
        ("undefined", fault("expr.function", 'return _one("fun", _n,',
                            'return _one("fun", _BESSEL_I if _n == "bessel_I" and len(args) == 2 else _n,')),
        ("substitution", fault("sympy._key", 'if e._s.startswith("D"):', "if False:")),
        ("composite", fault("expr._chebyshev", "and not x.is_symbol()", "and False")),
        ("nested derivative", fault("sympy._Printer.expr", 'if e._s.startswith("D"):',
                                    'if op.startswith(_UNDEFINED) and e._s.startswith("D"):')),
        ("Boolean", fault("sympy._function_arg", "if isinstance(x, bool):", "if False:")),
        ("Bessel parent", fault("expr.bessel_I", "type(x) is float", "False")),
        ("conversion", fault("expr.Expression.__float__", "float(self.n())", "0.0")),
        ("Sage symbol", fault("sympy.diff", "s = _wrap(s)", "s = Symbol('other')")),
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
