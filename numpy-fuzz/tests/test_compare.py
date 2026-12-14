import copy
import math
import struct
import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import compare as c
from calibrate import measure
from fz_cases import power_case
from fz_common import read
from fz_oracle import eligible, theta
from shrink import fixpoint, predicate
from triage import spikes


def info(op="sin", target="a", writes=()):
    return {"op": op, "target": target, "writes": writes, "tolerance_op": op}


def ok(result):
    return {"status": "ok", "result": result, "warnings": []}


def error(name, msg="bad", parents=()):
    return {"status": "error", "exc": {"type": name, "msg": msg,
            "mro": [name, *parents, "Exception"]}, "warnings": []}


def array(*bits, dtype="float64"):
    return {"t": "ndarray", "bits": list(bits), "dtype": dtype, "shape": [len(bits)],
            "strides": [8], "flags": {"W": True}}


def obs(result):
    return {"stmts": {"0": ok(result)}, "final": {"vars": {}, "alias": {}}}


def hex64(x):
    return struct.pack("<d", x).hex()


def compare(a, b, op="sin", tags=(), known=None, noise=None, absent=()):
    details = op if isinstance(op, dict) else {0: info(op)}
    diffs, gaps = c.differences(details, a, b, absent)
    return c.classify(details, [s["op"] for s in details.values()], tags,
                      diffs, gaps, known or {}, noise or {}, b)


class Numeric(unittest.TestCase):
    def test_classes(self):
        for x, y in [("nan", hex64(1.)), (hex64(-0.), hex64(0.)),
                     (hex64(0.), hex64(5e-324)), (hex64(-math.inf), hex64(-sys.float_info.max)),
                     (hex64(math.inf), hex64(sys.float_info.max))]:
            with self.subTest(x=x):
                self.assertEqual(compare(obs(array(x)), obs(array(y)))["class"], "silent wrong")
        self.assertEqual(compare(obs(array("nan")), obs(array("nan")))["class"], "match")
        self.assertFalse(c.exact(True, 1))

    def test_exact(self):
        x, y = obs(array(hex64(1.))), obs(array(hex64(math.nextafter(1., 2.))))
        self.assertEqual(compare(x, y)["class"], "match")
        for op in ("add", "sqrt", "sum", "sin.reduce"):
            d = info(op)
            if op in ("sum", "sin.reduce"):
                d["tolerance_op"] = "sin"
            self.assertEqual(compare(x, y, {0: d})["class"], "silent wrong")
        for k, value, expected in [("shape", [2], "silent wrong"), ("dtype", "float32", "silent wrong"),
                                   ("flags", {"W": False}, "metadata"), ("strides", [9], "metadata")]:
            z = copy.deepcopy(x)
            z["stmts"]["0"]["result"][k] = value
            self.assertEqual(compare(x, z)["class"], expected)

    def test_precision_and_parts(self):
        for steps in (1, 2, 3):
            x = obs({"t": "numpy.float32", "v": float.hex(1.)})
            y = obs({"t": "numpy.float32", "v": float.hex(1. + steps * 2**-23)})
            expected = "match" if steps <= 2 else "silent wrong"
            self.assertEqual(compare(x, y)["class"], expected)
            u, v = "0000803f", f"0{steps}00803f"
            x, y = [obs(array([u, part], dtype="complex64")) for part in (u, v)]
            result = compare(x, y, "power")
            self.assertEqual(result["class"], expected)
            if steps > 2:
                self.assertEqual(result["first"]["path"], "s0.result.bits[0][1]")
                rule = read(c.ROOT / "noise.json")["sagebrush-more-accurate"]
                case = power_case({0: info("power")}, x, y, result["first"], rule)
                self.assertEqual(case["bits"], u + u)
                x["stmts"]["0"]["result"]["bits"][0][0] = "00000000"
                self.assertIsNone(power_case({0: info("power")}, x, y, result["first"], rule))
            maxima = {}
            measure({0: info("power")}, x if steps < 3 else y, y, maxima)
            self.assertEqual(maxima["power"]["complex64"]["max_ulps"], steps if steps < 3 else 0)

    def test_unrounded_scalar(self):
        # A float32 scalar holding exp(0.7) never rounded to float32 is within 2 ulps
        # once packed to float32, so the tolerance used to pass it.
        n, s = "0x1.01c2a60000000p+1", "0x1.01c2a61268987p+1"
        x, y = obs({"t": "numpy.float32", "v": n}), obs({"t": "numpy.float32", "v": s})
        self.assertEqual(compare(x, y, "exp")["class"], "silent wrong")
        self.assertIsNone(c.ulps(n, s, "float32", "s0.result.v"))
        x, y = [obs({"t": "numpy.complex64", "v": [v, n]}) for v in (n, s)]
        self.assertEqual(compare(x, y, "exp")["class"], "silent wrong")
        # A rounded float32 one ulp away is still within the tolerance.
        self.assertEqual(c.ulps(n, "0x1.01c2a80000000p+1", "float32", "s0.result.v"), 1)

    def test_scalar_nan_sign(self):
        for t in ("float", "numpy.float64"):
            x, y = obs({"t": t, "v": "nan"}), obs({"t": t, "v": "-nan"})
            self.assertEqual(compare(x, y)["class"], "silent wrong")
            self.assertEqual(compare(y, y)["class"], "match")
        self.assertEqual(math.copysign(1., c.decode("-nan", "float64", "s0.result.v")), -1.)
        x, y = obs(array("nan")), obs(array("-nan"))
        self.assertEqual(compare(x, y)["class"], "silent wrong")
        self.assertEqual(compare(y, y)["class"], "match")
        self.assertEqual(math.copysign(1., c.decode("-nan", "float64", "s0.result.bits[0]")), -1.)
        self.assertIsNone(c.ulps("-nan", hex64(1.), "float64", "s0.result.bits[0]"))

    def test_last_writer(self):
        x, y = [obs(None) for _ in range(2)]
        x["final"]["vars"]["a"] = array(hex64(1.))
        y["final"]["vars"]["a"] = array(hex64(1. + 2**-52))
        d = {0: info("add"), 8: info("sin", None, ["a"])}
        self.assertEqual(compare(x, y, d)["class"], "match")
        d[9] = info("add", None, ["a"])
        self.assertEqual(compare(x, y, d)["class"], "silent wrong")

    def test_gate(self):
        n = obs({"t": "tuple", "items": [array(-3, -1, 1, 3, 5, dtype="int64"),
                                        {"t": "numpy.float64", "v": float.hex(2.)}]})
        n["final"]["vars"]["a"] = array(2, 9, dtype="int64")
        m = copy.deepcopy(n)
        m["stmts"]["0"]["result"]["items"][1]["t"] = "float"
        h = copy.deepcopy(m)
        h["final"]["vars"]["a"]["bits"][1] = 3
        d = {0: info("linspace", "x"), 1: info("add", None, ["a"])}
        self.assertEqual(c.gate(d, n, m, h), {"fail": ["final.a.bits[1]"], "changed": [], "fix": []})
        self.assertEqual(c.gate(d, n, h, n)["fix"], ["s0.result.items[1].t", "final.a.bits[1]"])
        h["final"]["alias"]["a,x"] = False
        m["final"]["vars"]["a"]["bits"][1] = 1
        self.assertEqual(c.gate(d, n, m, h)["changed"], ["final.a.bits[1]"])
        self.assertEqual(c.gate(d, n, m, h)["fail"], ["final.alias[a,x]"])


class Classes(unittest.TestCase):
    def test_exceptions(self):
        value = obs(None)
        for name, expected in [("ValueError", "error vs value"), ("RuntimeError", "crash"),
                               ("AttributeError", "crash"), ("NotImplementedError", "error vs value")]:
            e = {"stmts": {"0": error(name)}}
            self.assertEqual(compare(value, e)["class"], expected)
            self.assertEqual(compare(e, value)["class"], "error vs value")
            self.assertEqual(compare(e, e)["class"], "match")
            other = {"stmts": {"0": error(name, "other")}}
            self.assertEqual(compare(e, other)["class"], "exception/warning")
        custom = {"stmts": {"0": error("Custom", parents=["IndexError"])}}
        self.assertEqual(compare(value, custom)["class"], "error vs value")
        self.assertEqual(compare(e, custom)["class"], "exception/warning")
        for extra in [{"observer_errors": ["restore"]}, {"fatal": error("IndexError")["exc"]}]:
            self.assertEqual(compare(value, dict(value, **extra))["class"], "crash")
        w = copy.deepcopy(value)
        w["stmts"]["0"]["warnings"] = [{"cat": "RuntimeWarning", "msg": "overflow"}]
        self.assertEqual(compare(value, w)["class"], "exception/warning")

    def test_first_field_of_class(self):
        # s0 differs only in its message (exception/warning); s1 is silently wrong. The case is
        # filed as silent wrong, so its signature and op must come from s1, not from s0.
        n = {"stmts": {"0": error("ValueError", "a"), "1": ok(array(hex64(1.)))}}
        s = {"stmts": {"0": error("ValueError", "b"), "1": ok(array(hex64(2.)))}}
        d = {0: info("add"), 1: info("multiply", "b")}
        r = compare(n, s, d)
        self.assertEqual((r["class"], r["op"], r["first"]["path"]),
                         ("silent wrong", "multiply", "s1.result.bits[0]"))
        self.assertEqual(r["priority"], "blocker")

    def test_refusal(self):
        absent = c.absent_names({"op": {"catalog": {"via": {"absent": "numpy.fmod"}}}})
        for name in ("fmod", "notfmod", "add"):
            for msg in (f"module 'numpy' has no attribute '{name}'",
                        f"numpy.{name} is not in Sagebrush yet"):
                self.assertEqual(c.refusal(error("AttributeError", msg)["exc"], absent), name == "fmod")
        for msg in ("not supported", "feature not in Sagebrush yet"):
            self.assertTrue(c.refusal(error("NotImplementedError", msg)["exc"], absent))
        for msg in ("not implemented", "unsupported", "not supported"):
            self.assertFalse(c.refusal(error("AttributeError", msg)["exc"], absent))
        n = obs(array(2, dtype="int64"))
        n["stmts"]["3"] = ok(array(3))
        n["final"]["vars"]["b"] = array(3)
        n["final"]["alias"]["a,b"] = True
        s = {"stmts": {"0": error("AttributeError", "module 'numpy' has no attribute 'fmod'"),
                       "3": {"status": "skipped", "skipped_by": 0}}}
        d = {0: info("fmod"), 3: info("add", "b")}
        r = compare(n, s, d, absent=absent)
        self.assertEqual(r["class"], "refusal")
        self.assertEqual(r["refusals"][0]["dtype"], "int64")
        self.assertEqual(compare(s, n, d, absent=absent)["class"], "error vs value")
        n["stmts"]["4"], s["stmts"]["4"] = ok(array(2)), ok(array(3))
        self.assertEqual(compare(n, s, d, absent=absent)["class"], "silent wrong")

    def test_data_loss(self):
        x, y = obs(None), obs(None)
        x["final"]["vars"]["a"], y["final"]["vars"]["a"] = array(2, 9), array(2, 3)
        self.assertEqual(compare(x, y)["class"], "silent wrong")
        d = {0: info("add", None, ["a"])}
        r = compare(x, y, d)
        self.assertEqual((r["class"], r["priority"]), ("data loss", "blocker"))
        self.assertEqual(compare(x, y, d, ["object"])["priority"], "backlog")
        self.assertEqual(compare(obs("a"), obs("b"), "repr")["class"], "printing")

    def test_explained_operation(self):
        n, s = obs(array(1)), obs(array(2))
        n["stmts"]["7"], s["stmts"]["7"] = ok(array(3)), ok(array(4))
        d = {0: info("linspace"), 7: info("add", "b")}
        sig = compare(n, s, d)["signature"]
        r = compare(n, s, d, known={sig: {"observed": {"s0.result.bits[0]": 2}}})
        self.assertEqual(predicate(r), ("silent wrong", "add"))
        self.assertEqual(r["first"]["path"], "s7.result.bits[0]")

    def test_observation_drift(self):
        x, y = obs(array(1, 2, dtype="int64")), obs(array(4, 5, dtype="int64"))
        key = compare(x, y)["signature"]
        known = {key: {"observed": copy.deepcopy(y)}}
        self.assertEqual(compare(x, y, known=known)["class"], "known")
        y["stmts"]["0"]["result"]["bits"][1] = 6
        changed = compare(x, y, known=known)
        self.assertEqual(changed["drift"], [key])
        self.assertEqual(changed["first"]["path"], "s0.result.bits[1]")

    def test_explanations(self):
        x, y = obs(array(1, 2, dtype="int64")), obs(array(4, 2, dtype="int64"))
        r = compare(x, y)
        p = r["first"]["path"]
        known = {r["signature"]: {"observed": {p: 4}}}
        self.assertEqual(compare(x, y, known=known)["class"], "known")
        self.assertEqual(compare(x, y, noise={p: "rule"})["class"], "noise")
        y["stmts"]["0"]["result"]["bits"][1] = 7
        for options in ({"known": known}, {"noise": {p: "rule"}}):
            result = compare(x, y, **options)
            self.assertEqual(result["class"], "silent wrong")
            self.assertEqual(result["first"]["path"], "s0.result.bits[1]")
        y["stmts"]["0"]["result"]["bits"][0] = 6
        changed = compare(x, y, known=known)
        self.assertEqual(changed["signature"], r["signature"])
        self.assertEqual(changed["drift"], [r["signature"]])
        self.assertEqual(c.signature("crash", ["b", "a", "b"], ["x", "y"], r["first"]),
                         c.signature("crash", ["a", "b"], ["y", "x"], changed["first"]))


class Algorithms(unittest.TestCase):
    def test_branches(self):
        branches = {"negative_real_axis": "copysign(pi, imag)"}
        for zero, sign in [(-0., -1), (+0., 1)]:
            z = complex(-2., zero)
            self.assertEqual(theta(math, z, branches), sign * math.pi)
            self.assertTrue(eligible(z, 1+1j, branches))
        self.assertAlmostEqual(theta(math, 1+1j, branches), math.pi/4)
        for z, w in [(0, 1j), (1, 2+1j), (complex(math.inf, 2.), 1j), (1+1j, 0)]:
            self.assertFalse(eligible(complex(z), complex(w), branches))
        self.assertEqual(spikes([{"a": 2}]*7, {"a": 7}), ["a"])

    def test_shrink(self):
        def candidates(n, step):
            if step == 1:
                yield from range(max(n-4, 0), n)

        calls = []

        def evaluate(group, remaining):
            calls.extend(group)
            return next((i for i, v in enumerate(group) if v >= 3), None), len(group)

        self.assertEqual(fixpoint(16, candidates, evaluate, 100)[0], 3)
        calls.clear()
        self.assertEqual(fixpoint(16, candidates, evaluate, 5), (8, 5))
        self.assertEqual(len(calls), 5)
        self.assertNotEqual(predicate({"class": "crash", "op": "sin"}),
                            predicate({"class": "crash", "op": "cos"}))


if __name__ == "__main__":
    unittest.main()
