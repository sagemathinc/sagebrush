"""Run the numerical Sage rows against single faults in fresh CLI processes.

    python3 test/sage_numerics_mutants.py

Require the unmodified output first. A crash, missing row or change in an
unrelated row does not count as catching a mutant.
"""
import ast
from pathlib import Path
from textwrap import dedent
import subprocess

ROOT = Path(__file__).resolve().parents[1]
CLI = ROOT / "dist/src/cli.js"


def fault(target, old, new):
    """Install one changed function in the CLI process, leaving the tree untouched."""
    module, *path = target.split(".")
    if module != "sympy":
        module = "_sage_" + module
    source = (ROOT / "lib" / ("sympy/__init__.py" if module == "sympy" else module + ".py")).read_text()
    node = ast.parse(source)
    for name in path:
        node, = [n for n in node.body if getattr(n, "name", None) == name]
    body = dedent("".join(source.splitlines(True)[node.lineno - 1:node.end_lineno]))
    assert body.count(old) == 1, target
    code = body.replace(old, new)
    if len(path) == 2:
        code += "\n%s.%s = %s" % (path[0], name, name)
    prefix = "import %s as mod\nexec(%r, mod.__dict__)" % (module, code)
    if len(path) == 1 and not name.startswith("_"):
        prefix += "\n%s = mod.%s" % (name, name)
    return prefix


def check(topic, mutants):
    stem = ROOT / "sage-tests" / ("test_" + topic)
    source = stem.with_suffix(".sage").read_text()
    expected = stem.with_suffix(".out").read_text().splitlines()

    def run(prefix):
        return subprocess.check_output(["node", CLI, "--sage", "-c", prefix + "\n" + source],
                                       cwd=ROOT, text=True).splitlines()

    assert run("") == expected, topic
    for label, prefix in mutants:
        actual = run(prefix)
        assert len(actual) == len(expected), label
        assert any(a.startswith(label + " ") and b.startswith(label + " ") and a != b
                   for a, b in zip(expected, actual)), label
        print("caught", topic, label)


if __name__ == "__main__":
    check("quadrature", [
        ("moment machine", fault("expr._log_gaussian", "right - left", "left - right")),
        ("moment bits", fault("expr._integral_value", "bits > 53", "bits > 100")),
        ("moment digits", fault("expr._integral_value", "a, b, bits))", "a, b, 53))")),
        ("moment bounds", fault("expr._integral_value", "if bits is not None", "if float(a) != float(b) and bits is not None")),
        ("gamma moment", fault("expr._moment_primitive", 'kernel = "exponential"', "return False")),
        ("erfc tail", fault("expr._moment_primitive", '("fun:erf", "fun:erfc")', '("fun:erf",)')),
        ("oscillatory tail", fault("expr._moment_primitive", 'kernel = "oscillation"', "return False")),
        ("tail cancellation", fault("expr._integral_value", "bits > 53", "False")),
        ("held Gaussian tail", fault("expr._moment_primitive", 'and b._s == "c+"', "and False")),
        ("Fresnel", fault("expr.integrate", "8 * rate", "4 * rate")),
        ("argument order", fault("expr._integrand", "[str(v) for v in f.arguments()]", "f.expression()._names()")),
        ("unused argument", fault("expr._integrand", "[str(v) for v in f.arguments()]", "f.expression()._names()")),
        ("interior", fault("quadrature._adaptive", "wider_error -= old_err", "wider_error = 0")),
        ("two ends", fault("expr.nintegral", 'fast = _compose_fast(f, [_var_name(x)], "P{")',
                            'fast = f._fast_callable([_var_name(x)])')),
        ("limited qags", fault("quadrature._adaptive", "for j in order[:stop]:", "for j in order[:1]:")),
        ("infinite singular", fault("quadrature._integrate", "limit, _GK15, True", "limit, _GK15, False")),
        ("held precision", fault("expr.Expression.n", 'if "F9:integrate4{" in self._s:', 'if False:')),
        ("nested maximum", fault("expr.Expression._fast_callable", 'if "F4:@max" in self._s:', 'if False:')),
        ("text", fault("expr._integrand", "if isinstance(f, (str, bytes)):", "if False:")),
        ("rational tolerance", fault("expr.nintegral", "and \"/\" in desired_relative_error:", "and False:")),
        ("float infinity", fault("expr.numerical_integral", "float_infinite or ", "")),
        ("floor", "integral_numerical = lambda *args: (0, 0)"),
        ("split", "import _sage_quadrature as q\nq._error = lambda delta, *args: abs(delta)"),
        ("floor", "import _sage_quadrature as q\noriginal = q._error\n"
                  "q._error = lambda delta, absolute, deviation, *args: original(delta, 0, deviation, *args)"),
        ("adaptive", "import _sage_quadrature as q\nq._RULES = (q._GK15,)*6"),
        # Reuse the 43-point weights without adding the last 44 samples.
        ("150", "import _sage_quadrature as q\nq._QNG87 = ((), q._QNG43[1])"),
        ("smooth", "import _sage_quadrature as q\nq._GK21 = q._GK15"),
        ("held", "import _sage_expr as e\ne._integral_value = lambda *args: 0"),
        ("oscillation", "import _sage_expr as e\ne._quadratic_tail = lambda *args: 0j"),
        ("moment", "import _sage_expr as e\ne._log_gaussian = lambda *args: 0"),
        ("unmet tolerance", fault("quadrature._integrate", "return result[:2]",
                                  "if result[3]:\n        import warnings\n        warnings.warn('tolerance was not met')\n    return result[:2]")),
        ("parameters", fault("expr._integrand", "f(t, params)", "f(t, *params)")),
        ("positional", fault("expr.numerical_integral", "_quadrature_integer(max_points)", "87")),
        ("keyword", fault("expr.numerical_integral", "b is None or isinstance(a, (tuple, list))", "b is None")),
        ("integral f", "original = numerical_integral\ndef numerical_integral(f, *args, **kw): return original(f, *args, **kw)"),
        ("algorithm", fault("expr.numerical_integral", "if algorithm not in", "if False and algorithm not in")),
        ("trivial", fault("expr.numerical_integral", "if a == b:", "if False:")),
        ("points", fault("expr._quadrature_integer", "if value is None or", "if value is None: return 87\n    if")),
        ("unsigned", fault("expr.numerical_integral", "if limit < 0:", "if False:")),
        ("rule type", fault("expr.numerical_integral", "_quadrature_integer(rule)", "int(rule)")),
        ("rule range", fault("expr.numerical_integral", "if not -(1 << 31)", "if False and not -(1 << 31)")),
        ("tolerance type", fault("expr.numerical_integral", "if isinstance(tol", "if False and isinstance(tol")),
        ("missing params", fault("expr._integrand", "if code and", "if False and")),
        ("builtin", fault("expr._integrand", "if _functions.get(name) is f:", "if False:")),
        ("qags", fault("quadrature._integrate", 'algorithm != "qag"', 'algorithm == "qng"')),
        ("workspace", fault("quadrature._integrate", "limit -= 1", "limit -= 0")),
        ("backwards", fault("expr.numerical_integral", "a == _INF", "a == -_INF")),
        ("midpoint", fault("quadrature._adaptive", "and math.isinf(area)", "and False")),
        ("domain", fault("expr._integrand", "except ValueError as err:", "except TypeError as err:")),
        ("maximum", fault("expr.Expression._fast_callable", "return lambda *args: max(", "return lambda *args: min(")),
        ("fractional count", fault("expr.nintegral", "if not isinstance(maximum_num_subintervals, (int, str)) or", "if")),
        ("threshold", fault("expr.nintegral", "rel < 50 * _NINTEGRAL_EPS", "rel < 50 * 2.220446049250313e-16")),
        ("last split", fault("quadrature._adaptive", "1 if extrapolate and len(parts) == limit else 0", "0")),
        ("inverse root", fault("expr._NIntegralPoint.__pow__", "return 1 / _m.sqrt(self)", "return float(self) ** n")),
        ("fourth root", fault("expr._NIntegralPoint.__pow__", "return _m.exp(n * _m.log(self))", "return float(self) ** n")),
        ("interior pole", fault("expr.nintegral", "ZeroDivisionError, ", "")),
        ("variable", fault("expr.nintegral", "isinstance(x, str) or ", "")),
    ])
    check("numeric_fields", [
        ("pole bracket", fault("expr._find_root", "if not abs(g(root)) <= 1e-6:", "if False:")),
        ("jump", fault("expr._find_root", "if not abs(g(root)) <= 1e-6:", "if False:")),
        ("boundary", fault("expr._find_root", "abs(v.imag) >= imaginary_tolerance", "abs(v.imag) > imaginary_tolerance")),
        ("text tolerance", fault("expr._find_root", "if xtol <= 0:", "if float(xtol) <= 0:")),
        ("iteration overflow", fault("expr._find_root", "if not -(1 << 31)", "if False and not -(1 << 31)")),
        ("log endpoint", fault("expr._compose_fast", "return -_INF if value == 0 else _m.log(value)", "return _m.log(value)")),
        ("tiny scale", fault("expr._find_root", "-fb * (b - a) / (fb - fa)", "2 * m * (fb / fa) / (1 - fb / fa)")),
        ("iterable", fault("expr.max_symbolic", "        return _symbolic_max(", "        return max(args) or _symbolic_max(")),
        ("column keyword", fault("matrix.Matrix.set_column", "col, v):", "col, values):")),
        ("solver", "import _sage_expr as e\ne.Expression.find_root = lambda *args, **kw: 1"),
        ("double", "import _sage_rdf as d\nd.RealDoubleElement.prec = lambda self: 52"),
        ("complex", "ComplexDoubleElement = lambda a, b: CDF(b, a)"),
        ("member", "type(CC).__contains__ = lambda self, v: False"),
        ("literal", "import _sage_lang as lang\nlang.RealNumber.zeta = lambda self: 0"),
        ("zeta", "import _sage_real as r\nr.RealNumberMP.zeta = lambda self: 1.0"),
        ("norm", "import _sage_ffmat as m\nm._inf_sign = lambda p: 0"),
        ("column", "import _sage_ffmat as m\nm.FFMatrix.set_column = lambda *args: None"),
        ("wide exponent", "import _sage_lang as lang\nlang._RealBig._mpf_ = property(lambda v: (0, 0, 0, 0))"),
        ("exact", "import _sage_real as r, mpmath as mp\nr.RealNumberMP._mpf_ = property(lambda v: mp.mpf(float(v))._mpf_)"),
        ("piecewise", "max_symbolic = lambda a, b: a"),
        ("root options", fault("expr.find_root", "a, b, xtol, rtol, maxiter, full_output, 1e-8",
                               "a, b, 1e-12, rtol, maxiter, full_output, 1e-8")),
        ("root var", fault("expr.find_root", "full_output=False):", "full_output=False, var=None):")),
        ("reverse", fault("expr._find_root", "sorted((float(a), float(b)))", "float(a), float(b)")),
        ("xtol", fault("expr._find_root", "xtol <= 0", "xtol < 0")),
        ("rtol", fault("expr._find_root", "rtol < 4 *", "rtol < 0 *")),
        ("iterations", fault("expr._find_root", "if maxiter < 0:", "if False:")),
        ("coincident", fault("expr._find_root", "if a == b and", "if False and")),
        ("nan bounds", fault("expr._find_root", "if not fa <= 0 <= fb:", "if False:")),
        ("nan inside", fault("expr._find_root", "if _m.isnan(fb):", "if False:")),
        ("tiny signs", fault("expr._find_root", "fa > 0 and fb > 0 or fa < 0 and fb < 0", "fa * fb > 0")),
        ("constant root", fault("expr._find_root", "if f == 0:", "if False:")),
        ("constant miss", fault("expr._find_root", "if f == 0:", "if True:")),
        ("relation", fault("expr._find_root", 'if f._op()[0] != "rel:Eq":', 'if False:')),
        ("dimension", fault("expr._find_root", "if len(names) > 1:", "if False:")),
        ("imaginary", fault("expr._find_root", "abs(v.imag) >= imaginary_tolerance", "v.imag != 0")),
        ("complex miss", fault("expr._find_root", "abs(v.imag) >= imaginary_tolerance", "False")),
        ("arity", fault("rdf.ComplexDoubleElement.__init__", "re, im):", "re, im=0):")),
        ("membership", fault("real._complex_contains", "(str, bytes, RealIntervalElement)", "(bytes, RealIntervalElement)")),
        ("zeta rounding", fault("real.RealNumberMP.zeta", "self > p + 3", "False")),
        ("zeta dispatch", "import _sage_expr as e\ne._is_mp_real = lambda v: False"),
        ("constants", fault("expr.Expression._mpmath_", "evaluate(self, prec)", "evaluate(self, 53)")),
        ("empty max", fault("expr.max_symbolic", "if not args:\n        raise ValueError", "if False:\n        raise ValueError")),
        ("singleton", fault("expr.max_symbolic", "if isinstance(args[0], Expression):", "if False:")),
        ("reduce", fault("expr._symbolic_max", "terms = symbolic + [best]", "terms = terms")),
        ("nested max", fault("expr._reduce_calls", "args[i] = _reduce_calls(t, marker, handlers)", "args[i] = t")),
        ("complex max", fault("expr._symbolic_max", 'if t._op()[0] == "complex":', "if False:")),
        ("symbolic max", fault("expr._symbolic_max", "if not symbolic:", "if best is not None:")),
        ("operator", "import _sage_expr as e\ne._OPERATORS.pop('max', None)"),
        ("negative", fault("matrix._set_column", "0 <= j", "-M.ncols() <= j")),
        ("empty column", fault("matrix._set_column", "j < M.ncols()", "j <= M.ncols()")),
        ("exact columns", "import _sage_matrix as m\nm.Matrix.set_column = lambda *args: None"),
        ("incompatible", fault("matrix._set_column", "except TypeError:", "except ValueError:")),
    ])
