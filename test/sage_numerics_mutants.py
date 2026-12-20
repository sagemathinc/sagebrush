"""Run the numerical Sage rows against single faults in fresh CLI processes.

    python3 test/sage_numerics_mutants.py

Require the unmodified output first. A crash, missing row or change in an
unrelated row does not count as catching a mutant.
"""
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
CLI = ROOT / "dist/src/cli.js"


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
    ])
    check("numeric_fields", [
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
    ])
