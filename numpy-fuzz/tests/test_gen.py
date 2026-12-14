"""The generator's static model: registry forms, aliases, writes, masks and shrinking."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import gen
from gen import flit, lit


def var(n):
    return {"k": "var", "n": n}


def build(dt, vals, b="C"):
    return {"k": "build", "b": b, "dt": dt, "sh": [len(vals)], "vals": vals}


def call(f, *args, **kw):
    return {"k": "call", "f": "np." + f, "a": list(args), "kw": [[k, v] for k, v in kw.items()]}


def program(*stmts):
    """stmts: (op, node) pairs; an assignment node is an expression, an augmented
    assignment a {"s": "aug"} node."""
    ast = {"version": 1, "id": "t-0", "seed": 0, "index": 0, "stmts": [], "final": []}
    for i, (op, node) in enumerate(stmts):
        aug = node.get("s") == "aug"
        st = {"id": i, "op": op, "target": None if aug else "v%d" % i,
              "node": node if aug else {"s": "assign", "e": node}}
        ast["stmts"].append(st)
        if not aug:
            ast["final"].append(st["target"])
    return gen.normalize(ast)


def aug(t, op, e):
    return {"s": "aug", "t": t, "op": op, "e": e}


class Registry(unittest.TestCase):
    def test_forms(self):
        # @= and asarray/asanyarray(copy=) are drawn (they were missing).
        self.assertIn("@=", gen.BY_NAME)
        self.assertIn("asanyarray", gen.BY_NAME)
        seen = set()
        for i in range(400):
            for st in gen.generate(3, i)["stmts"]:
                e = st["node"].get("e", {})
                if st["op"] == "@=":
                    seen.add("@=")
                if e.get("k") == "call" and e["f"] in ("np.asarray", "np.asanyarray") and \
                        any(k == "copy" for k, _ in e["kw"]):
                    seen.add(e["f"] + " copy")
        self.assertEqual(seen, {"@=", "np.asarray copy", "np.asanyarray copy"})

    def test_matmul_inplace_writes_aliases(self):
        a = program(("build.C", {"k": "build", "b": "C", "dt": "float64", "sh": [2, 2],
                                 "vals": [flit(x) for x in (1., 2., 3., 4.)]}),
                    ("build.transposed", {"k": "build", "b": "transposed", "src": var("v0")}),
                    ("build.C", {"k": "build", "b": "C", "dt": "float64", "sh": [2, 2],
                                 "vals": [flit(x) for x in (2., 0., 0., 2.)]}),
                    ("@=", aug("v0", "@=", var("v2"))))
        self.assertEqual(a["stmts"][3]["writes"], ["v0", "v1"])
        self.assertIn("v0 @= v2", gen.render(a))

    def test_ndmin_view_aliases(self):
        a = program(("build.C", build("int16", [lit("int", 1), lit("int", 2)])),
                    ("array", call("array", var("v0"), copy=lit("none", None), ndmin=lit("int", 2))),
                    ("+=", aug("v1", "+=", lit("int", 1))))
        self.assertEqual(a["stmts"][2]["writes"], ["v0", "v1"])
        a = program(("build.C", build("int16", [lit("int", 1), lit("int", 2)])),
                    ("asarray", call("asarray", var("v0"), copy=lit("bool", True))),
                    ("+=", aug("v1", "+=", lit("int", 1))))
        self.assertEqual(a["stmts"][2]["writes"], ["v1"])


class Model(unittest.TestCase):
    def test_scalar_where(self):
        # A scalar result is defined under where=True, undefined under where=False.
        for mask, undefined in [(True, False), (False, True)]:
            a = program(("maximum", call("maximum", {"k": "nps", "t": "float64", "v": flit(0.)},
                                         flit(-0.), where=lit("bool", mask))))
            self.assertEqual(gen.analyze(a)[0]["undefined"], undefined)
            self.assertEqual(a["final"], [] if undefined else ["v0"])

    def test_masked_writes(self):
        a = program(("build.C", build("float64", [flit(0.), flit(1. + 2 ** -52)])),
                    ("build.C", build("float32", [flit(0.), flit(0.)])),
                    ("exp", call("exp", var("v1"), out=var("v0"),
                                 where={"k": "list", "v": [lit("bool", True), lit("bool", False)]})))
        info = gen.stmt_info(a)
        self.assertEqual(len(info[2]["wrote"]), 1)
        self.assertEqual(info[2]["touched"], info[2]["wrote"])
        self.assertEqual(info[2]["wrote"], info[0]["elems"][""][:1])
        # A mask held in a variable counts when the AST fixes its values.
        a = program(("build.C", build("float64", [flit(0.), flit(1.)])),
                    ("build.C", build("bool", [lit("bool", False), lit("bool", True)])),
                    ("exp", call("exp", var("v0"), out=var("v0"), where=var("v1"))))
        self.assertEqual(gen.stmt_info(a)[2]["wrote"], gen.stmt_info(a)[0]["elems"][""][1:])

    def test_exact_powers(self):
        # numeric-review, probed on NumPy 2.5.1: only the ** and **= operators on an array take
        # the square/sqrt/reciprocal fast path; np.power(x, e) calls keep the power tolerance.
        for e, tol in [(lit("int", 2), None), (flit(0.5), None), (lit("int", -1), None),
                       (flit(2.), None), (flit(-1.), None), (lit("int", 3), "power"), (flit(2.5), "power")]:
            a = program(("build.C", build("float64", [flit(1.5)])),
                        ("**", {"k": "bin", "op": "**", "l": var("v0"), "r": e}),
                        ("power", call("power", var("v0"), e)),
                        ("**=", aug("v0", "**=", e)))
            info = gen.stmt_info(a)
            self.assertEqual([info[i]["tolerance_op"] for i in (1, 2, 3)], [tol, "power", tol], e)
        # Complex: exact only for the int exponents 2 and -1, and 0.5. A NumPy scalar or 0-d
        # base goes through pow.
        for base, e, tol in [(build("complex128", [gen.clit(1.5, 1.)]), lit("int", 2), None),
                             (build("complex128", [gen.clit(1.5, 1.)]), flit(0.5), None),
                             (build("complex128", [gen.clit(1.5, 1.)]), flit(2.), "power"),
                             (build("complex64", [gen.clit(1.5, 1.)]), flit(-1.), "power"),
                             (dict(build("float64", [flit(1.5)]), b="scalar"), lit("int", 2), "power"),
                             (dict(build("float64", [flit(1.5)]), b="0d"), lit("int", 2), "power")]:
            a = program(("build." + base["b"], base),
                        ("**", {"k": "bin", "op": "**", "l": var("v0"), "r": e}))
            self.assertEqual(gen.stmt_info(a)[1]["tolerance_op"], tol, (base, e))

    def test_augmented_snapshot(self):
        a = program(("build.C", build("float64", [flit(1.)])),
                    ("build.reversed", {"k": "build", "b": "reversed", "src": var("v0"), "axes": [0]}),
                    ("+=", aug("v0", "+=", flit(1.))))
        self.assertIn("_O.done({'v0': v0}, 1, globals(), ('v0', 'v1'))", gen.render(a))


class Shrink(unittest.TestCase):
    def test_no_stale_view_values(self):
        # b = a[::-1] after a += 1 holds [3, 2]; step 3 must not rebuild it as [2, 1].
        a = program(("build.C", build("int16", [lit("int", 1), lit("int", 2)])),
                    ("+=", aug("v0", "+=", lit("int", 1))),
                    ("build.reversed", {"k": "build", "b": "reversed", "src": var("v0"), "axes": [0]}))
        self.assertIsNone(gen._static(a, 2, a["stmts"][2]["node"]["e"]))
        self.assertEqual([s for s in gen._exotic_sites(a) if s[2] == "layout"], [])
        b = program(("build.C", build("int16", [lit("int", 1), lit("int", 2)])),
                    ("build.reversed", {"k": "build", "b": "reversed", "src": var("v0"), "axes": [0]}))
        self.assertEqual([x["v"] for x in gen._static(b, 1, b["stmts"][1]["node"]["e"])[2]], [2, 1])


if __name__ == "__main__":
    unittest.main()
