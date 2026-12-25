import copy
import math
import struct
import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import compare as c
from calibrate import measure
from fz_cases import power_case
from fz_common import read
from fz_oracle import eligible, theta
from shrink import fixpoint, predicate
from triage import spikes
import gen
from gen import clit, flit, lit
from test_gen import aug, build, call, program, var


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
        # Codex fd7: a float32 scalar holding the unrounded double exp(0.7).
        y = obs({"t": "numpy.float32", "v": "0x1.01c2a5dedb440p+1"})
        self.assertEqual(compare(obs({"t": "numpy.float32", "v": n}), y, "exp")["class"], "silent wrong")
        # A rounded float32 one ulp away is still within the tolerance.
        self.assertEqual(c.ulps(n, "0x1.01c2a80000000p+1", "float32", "s0.result.v"), 1)

    def test_scalar_nan_sign(self):
        # A NaN written by -x of a literal has a defined sign (NaNSign below has the rule).
        neg = {0: dict(info("-x"), operands=[[]])}
        for t in ("float", "numpy.float64"):
            x, y = obs({"t": t, "v": "nan"}), obs({"t": t, "v": "-nan"})
            self.assertEqual(compare(x, y, neg)["class"], "silent wrong")
            self.assertEqual(compare(y, y, neg)["class"], "match")
        self.assertEqual(math.copysign(1., c.decode("-nan", "float64", "s0.result.v")), -1.)
        x, y = obs(array("nan")), obs(array("-nan"))
        self.assertEqual(compare(x, y, neg)["class"], "silent wrong")
        self.assertEqual(compare(y, y, neg)["class"], "match")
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
        self.assertEqual(c.gate(d, n, m, h), {"fail": ["final.a.bits[1]"], "changed": [], "fix": [],
                                                  "noise": {}})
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


def f32(x):
    return struct.pack("<f", x).hex()


def run(results, final, errors=None):
    """An observation of a whole program: statement results and final variables."""
    stmts = {str(i): ok(r) for i, r in enumerate(results)}
    stmts.update({str(i): e for i, e in (errors or {}).items()})
    return {"stmts": stmts, "final": {"vars": final, "alias": {}}}


class Elements(unittest.TestCase):
    """Tolerance and refusals follow the elements each statement writes (gen's model)."""

    def test_masked_out_elements_are_exact(self):
        # Codex fd6: exp(..., out=o, where=[True, False]) leaves o[1] = 1 + 2**-52 alone.
        info = gen.stmt_info(program(
            ("build.C", build("float64", [flit(0.), flit(1. + 2 ** -52)])),
            ("build.C", build("float32", [flit(0.), flit(0.)])),
            ("exp", call("exp", var("v1"), out=var("v0"),
                         where={"k": "list", "v": [lit("bool", True), lit("bool", False)]}))))
        o = array(hex64(0.), hex64(1. + 2 ** -52))
        z = array("00000000", "00000000", dtype="float32")
        for written, kept, expected in [(hex64(1.), hex64(1.), "silent wrong"),
                                        (hex64(1. + 2 ** -52), hex64(1. + 2 ** -52), "match")]:
            n = run([o, z, array(hex64(1.), hex64(1. + 2 ** -52))],
                    {"v0": array(hex64(1.), hex64(1. + 2 ** -52)), "v1": z})
            s = run([o, z, array(written, kept)], {"v0": array(written, kept), "v1": z})
            r = compare(n, s, info)
            self.assertEqual("match" if r["class"] == "match" else "silent wrong", expected, r)

    def test_tolerance_follows_the_writer(self):
        # Codex 68-3: a -= 0.3, then sin(a, out=a, where=False); the value is the subtraction's.
        info = gen.stmt_info(program(
            ("build.C", build("complex64", [clit(0.5, 0.)])),
            ("-=", aug("v0", "-=", flit(0.3))),
            ("sin", call("sin", var("v0"), out=var("v0"), where=lit("bool", False)))))
        a, b = f32(0.19999998807907104), f32(0.20000000298023224)
        x = array([a, "00000000"], dtype="complex64")
        y = array([b, "00000000"], dtype="complex64")
        start = array([f32(0.5), "00000000"], dtype="complex64")
        n = run([start, None, x], {"v0": x})
        s = run([start, None, y], {"v0": y})
        for o in (n, s):
            o["stmts"]["1"] = {"status": "ok", "warnings": []}
        self.assertNotEqual(compare(n, s, info)["class"], "match")

    def test_refusal_hides_only_its_writes(self):
        # Codex fd3 and 68-4: a refused no-write call must not hide the earlier lost write.
        refused = {"status": "error", "warnings": [], "exc": {
            "type": "AttributeError", "mro": ["AttributeError", "Exception"],
            "msg": "module 'numpy' has no attribute 'fmod'"}}
        for where, expected in [([["where", lit("bool", False)]], "data loss"), ([], "refusal")]:
            node = call("fmod", var("v0"), lit("int", 10), out=var("v0"))
            node["kw"] += where
            info = gen.stmt_info(program(("build.C", build("int16", [lit("int", 1), lit("int", 2)])),
                                         ("+=", aug("v0", "+=", lit("int", 1))), ("fmod", node)))
            done = {"status": "ok", "warnings": []}
            n = run([array(1, 2, dtype="int16"), None, array(2, 3, dtype="int16")],
                    {"v0": array(2, 3, dtype="int16"), "v2": array(2, 3, dtype="int16")})
            s = run([array(1, 2, dtype="int16")], {"v0": array(1, 2, dtype="int16")}, {2: refused})
            n["stmts"]["1"] = s["stmts"]["1"] = done
            self.assertEqual(compare(n, s, info, absent=("fmod",))["class"], expected, where)

    def test_refusal_is_not_blamed_for_final_metadata(self):
        # A refused out= write next to a real alias difference: metadata, not a crash.
        refused = {"status": "error", "warnings": [], "exc": {
            "type": "AttributeError", "mro": ["AttributeError", "Exception"],
            "msg": "module 'numpy' has no attribute 'fmod'"}}
        info = gen.stmt_info(program(
            ("build.C", build("float64", [flit(1.), flit(2.)])),
            ("build.reversed", {"k": "build", "b": "reversed", "src": var("v0"), "axes": [0]}),
            ("fmod", call("fmod", var("v0"), flit(2.), out=var("v1")))))
        x, y = array(hex64(1.), hex64(2.)), array(hex64(2.), hex64(1.))
        n = run([x, y, y], {"v0": x, "v1": y, "v2": y})
        s = run([x, y], {"v0": x, "v1": y}, {2: refused})
        n["final"]["alias"], s["final"]["alias"] = {"v0,v1": True, "v0,v2": True}, {"v0,v1": False}
        r = compare(n, s, info, absent=("fmod",))
        self.assertEqual((r["class"], r["first"]["path"]), ("metadata", "final.alias[v0,v1]"))

    def test_exact_powers(self):
        # numeric-review: x**2 is correctly rounded, so one ulp off is wrong; x**3 is not.
        x = hex64(2.25)
        y = hex64(struct.unpack("<d", struct.pack("<q", struct.unpack("<q", struct.pack("<d", 2.25))[0] + 1))[0])
        for e, expected in [(lit("int", 2), "silent wrong"), (lit("int", 3), "match")]:
            info = gen.stmt_info(program(("build.C", build("float64", [flit(1.5)])),
                                         ("**", {"k": "bin", "op": "**", "l": var("v0"), "r": e})))
            start = array(hex64(1.5))
            r = compare(run([start, array(x)], {}), run([start, array(y)], {}), info)
            self.assertEqual(r["class"], expected, e)

    def test_writer_is_bounded_by_the_field(self):
        # tests4 on #14608: exp(v0, out=v0) then add(v0, 1., out=v0). s1's own result is exp's
        # value: one ulp is within exp's tolerance, not filed under add's exact comparison.
        info = gen.stmt_info(program(("build.C", build("float64", [flit(.5)])),
                                     ("exp", call("exp", var("v0"), out=var("v0"))),
                                     ("add", call("add", var("v0"), flit(1.), out=var("v0")))))
        e = math.exp(.5)
        start, last = array(hex64(.5)), array(hex64(e + 1.))
        n = run([start, array(hex64(e)), last], {"v0": last, "v1": last, "v2": last})
        s = run([start, array(hex64(math.nextafter(e, 3.))), last], {"v0": last, "v1": last, "v2": last})
        self.assertEqual(compare(n, s, info)["class"], "match")
        s["stmts"]["2"]["result"] = array(hex64(math.nextafter(e + 1., 3.)))
        self.assertEqual(compare(n, s, info)["class"], "silent wrong")

    def test_power_calls_keep_the_tolerance(self):
        # numeric-review: x ** 0.5 is NumPy's sqrt, exact; np.power(x, 0.5) is pow, one ulp allowed.
        up = struct.unpack("<d", struct.pack("<q", struct.unpack("<q", struct.pack("<d", 1.5))[0] + 1))[0]
        for form, expected in [("**", "silent wrong"), ("power", "match")]:
            node = {"k": "bin", "op": "**", "l": var("v0"), "r": flit(.5)} if form == "**" else \
                call("power", var("v0"), flit(.5))
            info = gen.stmt_info(program(("build.C", build("float64", [flit(2.25)])), (form, node)))
            start = array(hex64(2.25))
            r = compare(run([start, array(hex64(1.5))], {}), run([start, array(hex64(up))], {}), info)
            self.assertEqual(r["class"], expected, form)

    def test_augmented_snapshot(self):
        # Codex 68-2: a later statement erases the difference; the snapshot keeps it.
        info = gen.stmt_info(program(("build.C", build("complex64", [clit(0.1, 0.)])),
                                     ("-=", aug("v0", "-=", flit(0.1))),
                                     ("*=", aug("v0", "*=", lit("int", 0)))))
        zero = array(["00000000", "00000000"], dtype="complex64")
        n, s = [run([array([f32(0.1), "00000000"], dtype="complex64")], {"v0": zero}) for _ in "ns"]
        for o, v in [(n, zero), (s, array([f32(1.4901161415892261e-09), "00000000"], dtype="complex64"))]:
            o["stmts"]["1"] = {"status": "ok", "warnings": [], "writes": {"v0": v}}
            o["stmts"]["2"] = {"status": "ok", "warnings": [], "writes": {"v0": zero}}
        r = compare(n, s, info)
        self.assertEqual((r["class"], r["first"]["path"]), ("silent wrong", "s1.writes.v0.bits[0][0]"))


NEG = struct.pack("<d", -1.).hex()
RULE = "nan-sign-unspecified"


class NaNSign(unittest.TestCase):
    """NaN signs count only where NumPy defines them (README.md, NaN signs)."""

    @staticmethod
    def observe(bits, final=(), dtype="float64"):
        results = [array(*b, dtype=dtype) if b is not None else None for b in bits]
        obs = run(results, {"v%d" % i: results[i] for i in final})
        for i, r in enumerate(results):
            if r is None:
                obs["stmts"][str(i)] = {"status": "ok", "warnings": []}
        return obs

    def check(self, stmts, numpy, sagebrush, final=(), dtype="float64"):
        """stmts: (op, node); numpy, sagebrush: each statement's result bits (None: no result)."""
        info = gen.stmt_info(program(*stmts))
        return compare(self.observe(numpy, final, dtype), self.observe(sagebrush, final, dtype), info)

    # log(-1.) makes a fresh NaN, so v1 is tainted; v2 is a literal NaN, untainted.
    TAINTED = [("build.C", build("float64", [flit(-1.)])), ("log", call("log", var("v0"))),
               ("build.C", build("float64", [flit(math.nan)]))]

    def flip(self, stmts, results):
        """NumPy gives results (one element per statement); Sagebrush flips the last NaN."""
        numpy = [[x] for x in results]
        sagebrush = copy.deepcopy(numpy)
        sagebrush[-1] = ["-nan" if results[-1] == "nan" else "nan"]
        r = self.check(stmts, numpy, sagebrush)
        return r["class"], r["noise"]

    def test_copysign_takes_the_sign_from_x2_only(self):
        # copysign(tainted, literal nan): the sign comes from x2 alone, so a flip is a finding.
        stmts = self.TAINTED + [("copysign", call("copysign", var("v1"), var("v2")))]
        self.assertEqual(self.flip(stmts, [NEG, "nan", "nan", "nan"]), ("silent wrong", {}))
        # copysign(literal nan, tainted): the sign is the fresh NaN's, unspecified.
        stmts = self.TAINTED + [("copysign", call("copysign", var("v2"), var("v1")))]
        self.assertEqual(self.flip(stmts, [NEG, "nan", "nan", "nan"]), ("noise", {RULE: 1}))

    def test_absolute_takes_no_taint(self):
        # absolute of a fresh NaN is +nan in NumPy 2.5.1 (always +): -nan is a finding.
        for f in ("absolute", "abs"):
            stmts = self.TAINTED[:2] + [(f, call(f, var("v1")))]
            self.assertEqual(self.flip(stmts, [NEG, "nan", "nan"]), ("silent wrong", {}), f)

    def test_sign_is_defined_on_real_dtypes_only(self):
        # sign(complex(nan, 0.)) of a literal is nan+nanj in NumPy 2.5.1: its NaN sign is
        # unspecified.
        stmts = [("build.C", build("complex128", [clit(math.nan, 0.)])),
                 ("sign", call("sign", var("v0")))]
        numpy = [[["nan", hex64(0.)]], [["nan", "nan"]]]
        sagebrush = [[["nan", hex64(0.)]], [["-nan", "nan"]]]
        r = self.check(stmts, numpy, sagebrush, dtype="complex128")
        self.assertEqual((r["class"], r["noise"]), ("noise", {RULE: 1}))

    def test_out_keeps_the_taint_of_what_it_writes_into(self):
        # negative(literal, out=v1, where=[False]): v1 keeps log's fresh NaN, and so does v3,
        # the out array; a later untainted write never clears that taint.
        mask = {"k": "list", "v": [lit("bool", False)]}
        stmts = self.TAINTED + [("negative", call("negative", var("v2"), out=var("v1"), where=mask))]
        for v in ("v1", "v3"):
            tail = [("negative", call("negative", var(v)))]
            self.assertEqual(self.flip(stmts + tail, [NEG, "nan", "nan", "nan", "-nan"]),
                             ("noise", {RULE: 1}), v)

    def test_raised_in_one_engine_keeps_the_taint(self):
        # v1 = log(-1.); v1 += 1. raises in Sagebrush only, so v1 still holds the fresh NaN:
        # its sign is unspecified (the raise itself is the finding).
        stmts = self.TAINTED[:2] + [("+=", aug("v1", "+=", flit(1.)))]
        info = gen.stmt_info(program(*stmts))
        failed = {"status": "error", "warnings": [], "exc": {"type": "TypeError", "msg": "no",
                                                             "mro": ["TypeError", "Exception"]}}
        n = run([array(NEG), array("nan"), None], {"v1": array("nan")})
        n["stmts"]["2"] = {"status": "ok", "warnings": []}
        s = run([array(NEG), array("nan"), None], {"v1": array("-nan")}, {2: failed})
        r = compare(n, s, info)
        self.assertEqual((r["class"], r["noise"]), ("error vs value", {RULE: 1}))

    def gate(self, stmts, numpy, master, head, final=()):
        info = gen.stmt_info(program(*stmts))
        return c.gate(info, *(self.observe(bits, final) for bits in (numpy, master, head)))

    # The per-PR gate, with master matching NumPy: log10(-1.) makes a fresh NaN.
    FRESH = [("build.C", build("float64", [flit(-1.)])), ("log10", call("log10", var("v0")))]

    def test_gate_fresh_nan_sign_is_noise(self):
        numpy = [[NEG], ["nan"]]
        r = self.gate(self.FRESH, numpy, numpy, [[NEG], ["-nan"]], final=[1])
        self.assertEqual(r, {"fail": [], "changed": [], "fix": [], "noise": {RULE: 2}})
        # A master that only flipped that sign already matched NumPy: no fix to claim.
        r = self.gate(self.FRESH, numpy, [[NEG], ["-nan"]], numpy, final=[1])
        self.assertEqual(r, {"fail": [], "changed": [], "fix": [], "noise": {}})

    def test_gate_defined_nan_sign_fails(self):
        # np.negative(nan) is -nan: NumPy defines that sign, so head's flip is a regression.
        literal = [("build.C", build("float64", [flit(math.nan)])),
                   ("negative", call("negative", var("v0")))]
        numpy = [["nan"], ["-nan"]]
        r = self.gate(literal, numpy, numpy, [["nan"], ["nan"]], final=[1])
        self.assertEqual(r, {"fail": ["s1.result.bits[0]", "final.v1.bits[0]"], "changed": [],
                             "fix": [], "noise": {}})

    def test_gate_value_fails(self):
        numpy = [[NEG], ["nan"]]
        r = self.gate(self.FRESH, numpy, numpy, [[NEG], [hex64(1.)]], final=[1])
        self.assertEqual(r, {"fail": ["s1.result.bits[0]", "final.v1.bits[0]"], "changed": [],
                             "fix": [], "noise": {}})

    def test_fresh_nan_sign_is_noise(self):
        # NumPy 2.5.1: log10(-1.) is nan and log1p(-3.) is -nan; the other sign is no finding,
        # but every such field is counted under the rule.
        for f, x, numpy, other in [("log10", -1., "nan", "-nan"), ("log1p", -3., "-nan", "nan")]:
            stmts = [("build.C", build("float64", [flit(x)])), (f, call(f, var("v0")))]
            r = self.check(stmts, [[hex64(x)], [numpy]], [[hex64(x)], [other]], final=[1])
            self.assertEqual((r["class"], r["noise"]), ("noise", {RULE: 2}), f)
            self.assertNotIn("first", r)
            r = self.check(stmts, [[hex64(x)], [numpy]], [[hex64(x)], [hex64(1.)]], final=[1])
            self.assertEqual(r["class"], "silent wrong", f)  # a number for a NaN still counts

    def test_sign_and_negative_define_the_sign(self):
        # np.sign(-nan) is -nan and np.negative(nan) is -nan: the other sign is silently wrong.
        # The same ops on a fresh NaN (log10(-1.)) inherit its unspecified sign: noise.
        literal = [("build.C", build("float64", [flit(math.nan)]))], [], ["nan"]
        fresh = [("build.C", build("float64", [flit(-1.)])),
                 ("log10", call("log10", var("v0")))], [[NEG]], ["nan"]
        for source, before, nan in (literal, fresh):
            v = "v%d" % (len(source) - 1)
            cases = {"sign": ([("-x", {"k": "un", "op": "-x", "x": var(v)}),
                               ("sign", call("sign", var("v%d" % len(source))))], [["-nan"], ["-nan"]]),
                     "negative": ([("negative", call("negative", var(v)))], [["-nan"]])}
            for f, (tail, results) in cases.items():
                numpy = before + [nan] + results
                sagebrush = copy.deepcopy(numpy)
                sagebrush[-1] = ["nan"]
                r = self.check(source + tail, numpy, sagebrush)
                expected = ("noise", None, {RULE: 1}) if source is fresh[0] else ("silent wrong", f, {})
                self.assertEqual((r["class"], r.get("op"), r["noise"]), expected, (f, nan, before))

    def test_propagated_nan_keeps_its_sign(self):
        # -x of a literal NaN, then maximum(., 0.) and astype: each passes that NaN through.
        stmts = [("build.C", build("float64", [flit(math.nan), flit(2.)])),
                 ("-x", {"k": "un", "op": "-x", "x": var("v0")}),
                 ("maximum", call("maximum", var("v1"), flit(0.))),
                 ("astype", {"k": "meth", "o": var("v2"), "m": "astype",
                             "a": [{"k": "dt", "d": "float64"}], "kw": []})]
        n = [["nan", hex64(2.)], ["-nan", hex64(-2.)], ["-nan", hex64(0.)], ["-nan", hex64(0.)]]
        for k in (2, 3):
            s = copy.deepcopy(n)
            s[k][0] = "nan"
            r = self.check(stmts, n, s)
            self.assertEqual((r["class"], r["first"]["path"], r["noise"]),
                             ("silent wrong", "s%d.result.bits[0]" % k, {}), k)
        # sqrt(v0, out=v1, where=[False, True]): v1[0] keeps the -nan of -x (a finding when it
        # changes sign); v1[1] is sqrt(-1.), fresh (noise).
        mask = {"k": "list", "v": [lit("bool", False), lit("bool", True)]}
        stmts = [("build.C", build("float64", [flit(math.nan), flit(-1.)])),
                 ("-x", {"k": "un", "op": "-x", "x": var("v0")}),
                 ("sqrt", call("sqrt", var("v0"), out=var("v1"), where=mask))]
        n = [["nan", NEG], ["-nan", hex64(1.)], ["-nan", "-nan"]]
        for flip, expected in [((1,), ("noise", None, {RULE: 2})),
                               ((0, 1), ("silent wrong", "s2.result.bits[0]", {RULE: 2}))]:
            s = copy.deepcopy(n)
            for i in flip:
                s[2][i] = "nan"
            r = self.check(stmts, n, s, final=[2])
            got = (r["class"], r.get("first", {}).get("path"), r["noise"])
            self.assertEqual(got, expected, flip)


    def test_failed_writer_keeps_the_taint(self):
        # Seed 20261214, program 537: v1 = log1p(...); v1 += <raises in both>; v1[::-1] shows
        # log1p's fresh NaN. The failed += is the model's last writer; it wrote nothing.
        stmts = [("build.C", build("float64", [flit(-3.)])), ("log1p", call("log1p", var("v0"))),
                 ("+=", aug("v1", "+=", lit("int", 1))),
                 ("build.reversed", {"k": "build", "b": "reversed", "src": var("v1"), "axes": [0]})]
        info = gen.stmt_info(program(*stmts))
        failed = {"status": "error", "warnings": [], "exc": {"type": "TypeError", "msg": "no",
                                                             "mro": ["TypeError", "Exception"]}}
        n, s = [run([array(hex64(-3.)), array(x), None, array(x)], {}, {2: failed}) for x in ("-nan", "nan")]
        r = compare(n, s, info)
        self.assertEqual((r["class"], r["noise"]), ("noise", {RULE: 2}))


class NaNSignWriters(unittest.TestCase):
    """Codex HOLD on #14763 (findings 1-4) and #14784 (1-5): the rule must not hide a sign NumPy
    defines. Each element takes the taint of the statement that really wrote it."""

    def run_case(self, stmts, numpy, sagebrush):
        """numpy, sagebrush: each statement's result (an array, bits or None for no result)."""
        info = gen.stmt_info(program(*stmts))
        def observe(results):
            results = [r if r is None or isinstance(r, dict) else array(*r) for r in results]
            obs = run(results, {})
            for i, r in enumerate(results):
                if r is None:
                    obs["stmts"][str(i)] = {"status": "ok", "warnings": []}
            return obs
        n, s = observe(numpy), observe(sagebrush)
        return compare(n, s, info), (info, n, s)

    def assert_found(self, stmts, numpy, sagebrush, path):
        r, (info, n, s) = self.run_case(stmts, numpy, sagebrush)
        self.assertNotEqual(r["class"], "noise")
        self.assertEqual(r["first"]["path"], path)
        # #14784: the per-PR gate, master matching NumPy, fails head on the same field.
        self.assertIn(path, c.gate(info, n, n, s)["fail"])
        return r

    def assert_noise(self, stmts, numpy, sagebrush, msg=None):
        r, (info, n, s) = self.run_case(stmts, numpy, sagebrush)
        self.assertEqual(r["class"], "noise", msg)
        self.assertEqual(c.gate(info, n, n, s)["fail"], [], msg)

    NAN = ("build.C", build("float64", [flit(math.nan)]))
    NEGATED = ("negative", call("negative", var("v0")))      # v1: a defined -nan
    SQUARED = ("square", call("square", var("v0")))         # an arithmetic, tainted nan

    def test_real_sign_into_complex_storage(self):
        # #14763-1, #14784-2: np.sign(-nan, out=np.array([0j])) is -nan+0j in NumPy.
        stmts = [self.NAN, self.NEGATED, ("build.C", build("complex128", [clit(0., 0.)])),
                 ("sign", call("sign", var("v1"), out=var("v2")))]
        z = hex64(0.)
        def out(re):
            return array([re, z], dtype="complex128")
        n = [["nan"], ["-nan"], out(z), out("-nan")]
        s = n[:3] + [out("nan")]
        self.assert_found(stmts, n, s, "s3.result.bits[0][0]")
        # complex input: sign's NaN is unspecified there
        stmts[1] = ("build.C", build("complex128", [clit(math.nan, 0.)]))
        nans = array(["nan", "nan"], dtype="complex128")
        n = [["nan"], array(["nan", z], dtype="complex128"), out(z), nans]
        self.assert_noise(stmts, n, n[:3] + [array(["-nan", "nan"], dtype="complex128")])

    def test_complete_replacement_and_no_write(self):
        # #14763-2, #14784-4: positive(-nan, out=b) replaces b's tainted NaN; a where=False
        # sqrt writes nothing. np.sign then shows the defined -nan.
        replaced = [self.NAN, self.NEGATED, self.SQUARED,
                    ("positive", call("positive", var("v1"), out=var("v2"))),
                    ("sign", call("sign", var("v2")))]
        n = [["nan"], ["-nan"], ["nan"], ["-nan"], ["-nan"]]
        self.assert_found(replaced, n, n[:4] + [["nan"]], "s4.result.bits[0]")
        unwritten = [self.NAN, self.NEGATED,
                     ("sqrt", call("sqrt", var("v1"), out=var("v1"), where=lit("bool", False))),
                     ("sign", call("sign", var("v1")))]
        n = [["nan"], ["-nan"], ["-nan"], ["-nan"]]
        self.assert_found(unwritten, n, n[:3] + [["nan"]], "s3.result.bits[0]")
        # a mask-free arithmetic write still taints: add(-nan, 0.) into b
        added = replaced[:3] + [("add", call("add", var("v1"), flit(0.), out=var("v2"))),
                                replaced[4]]
        self.assert_noise(added, n[:2] + [["nan"], ["-nan"], ["-nan"]],
                          n[:2] + [["nan"], ["-nan"], ["nan"]])

    def test_computed_mask_resolved_from_numpy(self):
        # #14763-3, #14784-5: where=isnan(b) is True, so sign(-nan) wrote b.
        stmts = [self.NAN, self.NEGATED, self.SQUARED, ("isnan", call("isnan", var("v2"))),
                 ("sign", call("sign", var("v1"), out=var("v2"), where=var("v3")))]
        true = array("01", dtype="bool")
        n = [["nan"], ["-nan"], ["nan"], true, ["-nan"]]
        self.assert_found(stmts, n, n[:4] + [["nan"]], "s4.result.bits[0]")
        # #14763-3 reverse and the #14784 backlog item: log10(-1.) under a computed mask is
        # fresh, into out= or into a fresh result.
        for out in (True, False):
            kw = {"out": var("v0")} if out else {}
            stmts = [("build.C", build("float64", [flit(-1.)])), ("less", call("less", var("v0"), flit(0.))),
                     ("log10", call("log10", var("v0"), where=var("v1"), **kw))]
            n = [[NEG], true, ["nan"]]
            self.assert_noise(stmts, n, n[:2] + [["-nan"]], out)

    def test_full_like_takes_the_fill_sign(self):
        # #14763-4, #14784-3: full_like(tainted, nan) holds the literal NaN.
        stmts = [self.NAN, self.SQUARED, ("full_like", call("full_like", var("v1"), flit(math.nan))),
                 ("negative", call("negative", var("v2"))), ("sign", call("sign", var("v3")))]
        n = [["nan"], ["nan"], ["nan"], ["-nan"], ["-nan"]]
        self.assert_found(stmts, n, n[:4] + [["nan"]], "s4.result.bits[0]")

    def test_maximum_takes_the_first_nan(self):
        # #14784-1: maximum(-nan, tainted nan) is the first NaN, -nan.
        for f in ("maximum", "minimum"):
            stmts = [self.NAN, self.NEGATED, ("add", call("add", var("v0"), flit(0.))),
                     (f, call(f, var("v1"), var("v2")))]
            n = [["nan"], ["-nan"], ["nan"], ["-nan"]]
            self.assert_found(stmts, n, n[:3] + [["nan"]], "s3.result.bits[0]")
            # a NaN-free first operand: the tainted second NaN is the result
            stmts[1] = ("build.C", build("float64", [flit(1.)]))
            n = [["nan"], [hex64(1.)], ["nan"], ["nan"]]
            self.assert_noise(stmts, n, n[:3] + [["-nan"]], f)


class NaNSignPerElement(unittest.TestCase):
    """Codex round 2 on #14763 and #14784: the NaN source and the taint are per element."""
    # #14784: assert_found and assert_noise also run the per-PR gate, master matching NumPy.
    run_case, assert_found = NaNSignWriters.run_case, NaNSignWriters.assert_found
    assert_noise = NaNSignWriters.assert_noise
    NAN, SQUARED = NaNSignWriters.NAN, NaNSignWriters.SQUARED
    NAN2 = ("build.C", build("float64", [flit(math.nan)]))

    def test_extrema_pick_the_nan_source_per_element(self):
        # maximum([nan, 1.] tainted, -[1., nan]) is [nan, -nan]: element 1's sign is -[1., nan]'s.
        for f in ("maximum", "minimum"):
            stmts = [("build.C", build("float64", [flit(math.nan), flit(1.)])),
                     ("square", call("square", var("v0"))),
                     ("build.C", build("float64", [flit(1.), flit(math.nan)])),
                     ("negative", call("negative", var("v2"))),
                     (f, call(f, var("v1"), var("v3")))]
            n = [["nan", hex64(1.)], ["nan", hex64(1.)], [hex64(1.), "nan"], [hex64(-1.), "-nan"],
                 ["nan", "-nan"]]
            self.assert_found(stmts, n, n[:4] + [["nan", "nan"]], "s4.result.bits[1]")
            # #14763 round 2: the same through out= under a computed mask
            stmts[4] = ("isfinite", call("isfinite", var("v0")))
            stmts.append((f, call(f, var("v1"), var("v3"), out=var("v0"), where=var("v4"))))
            n[4] = array("00", "01", dtype="bool")
            self.assert_found(stmts, n + [["nan", "-nan"]], n + [["nan", "nan"]], "s5.result.bits[1]")
            # mixed extrema: element 1's NaN comes from the tainted log1p (a false positive before)
            stmts = [("build.C", build("float64", [flit(math.nan), flit(1.)])),
                     ("build.C", build("float64", [flit(1.), flit(-3.)])),
                     ("log1p", call("log1p", var("v1"))), (f, call(f, var("v0"), var("v2")))]
            l2 = hex64(math.log1p(1.))
            n = [["nan", hex64(1.)], [hex64(1.), hex64(-3.)], [l2, "-nan"], ["nan", "-nan"]]
            self.assert_noise(stmts, n, n[:3] + [["nan", "nan"]], f)
            # a finite NumPy scalar first: the tainted second NaN is the result
            stmts = [stmts[1], ("log1p", call("log1p", var("v0"))),
                     (f, call(f, {"k": "nps", "t": "float64", "v": flit(1.)}, var("v1")))]
            one = hex64(1.)
            top = one if f == "maximum" else l2
            n = [[one, hex64(-3.)], [l2, "-nan"], [top, "-nan"]]
            self.assert_noise(stmts, n, n[:2] + [[top, "nan"]], f)

    def test_literal_first_nan_keeps_its_sign(self):
        # x = -maximum(nan, square(nan)) is -nan: the literal supplies the sign.
        stmts = [self.NAN, self.SQUARED,
                 ("-x", {"k": "un", "op": "-x", "x": call("maximum", flit(math.nan), var("v1"))}),
                 ("sign", call("sign", var("v2")))]
        n = [["nan"], ["nan"], ["-nan"], ["-nan"]]
        self.assert_found(stmts, n, n[:3] + [["nan"]], "s3.result.bits[0]")

    def test_partial_masked_write_keeps_other_signs(self):
        # negative([nan, 2.]) then square(out=, where=[False, True]) writes only 4.; sign shows
        # the untouched -nan, a defined sign.
        for mask in ({"k": "list", "v": [lit("bool", False), lit("bool", True)]}, var("v2")):
            stmts = [("build.C", build("float64", [flit(math.nan), flit(2.)])),
                     ("negative", call("negative", var("v0"))),
                     ("isfinite", call("isfinite", var("v1"))),
                     ("square", call("square", var("v1"), out=var("v1"), where=mask)),
                     ("sign", call("sign", var("v1")))]
            n = [["nan", hex64(2.)], ["-nan", hex64(-2.)], array("00", "01", dtype="bool"),
                 ["-nan", hex64(4.)], ["-nan", hex64(1.)]]
            self.assert_found(stmts, n, n[:4] + [["nan", hex64(1.)]], "s4.result.bits[0]")

    def test_codex_round2_masked_square_then_masked_sign(self):
        # Codex round 2 on #14763, finding 2, as written: x = -[nan, 2.];
        # square(x, out=x, where=isfinite(x)); sign(x, out=a, where=not_equal(x, 0.)) is [-nan, 1.].
        stmts = [("build.C", build("float64", [flit(math.nan), flit(2.)])),
                 ("negative", call("negative", var("v0"))),
                 ("isfinite", call("isfinite", var("v1"))),
                 ("square", call("square", var("v1"), out=var("v1"), where=var("v2"))),
                 ("not_equal", call("not_equal", var("v1"), flit(0.))),
                 ("sign", call("sign", var("v1"), out=var("v0"), where=var("v4")))]
        true2 = array("01", "01", dtype="bool")
        n = [["nan", hex64(2.)], ["-nan", hex64(-2.)], array("00", "01", dtype="bool"),
             ["-nan", hex64(4.)], true2, ["-nan", hex64(1.)]]
        self.assert_found(stmts, n, n[:5] + [["nan", hex64(1.)]], "s5.result.bits[0]")

    def test_nested_finite_op_carries_no_taint(self):
        # Codex round 3, #14763-1: maximum(square([2.]), -[nan], out=a) is -nan; #14784-2:
        # maximum(square([1.]), -[nan]) is -nan. The nested square is finite: the sign is -[nan]'s.
        for f in ("maximum", "minimum"):
            for x, out in ((2., True), (1., False)):
                kw = {"out": var("v0")} if out else {}
                stmts = [("build.C", build("float64", [flit(x)])), self.NAN2,
                         ("negative", call("negative", var("v1"))),
                         (f, call(f, call("square", var("v0")), var("v2"), **kw))]
                n = [[hex64(x)], ["nan"], ["-nan"], ["-nan"]]
                self.assert_found(stmts, n, n[:3] + [["nan"]], "s3.result.bits[0]")

    def test_nested_op_that_drops_the_nan_carries_no_taint(self):
        # Codex at a99eac1a, #14784-1: minimum(cap, maximum(fmax(scores, 0.), -x)). fmax is 0. at
        # [0,0], where scores is square's NaN, so the sign there is -x's. fmin and isnan alike.
        x = [math.nan, 1., 2., 3.]
        base = [("build.C", dict(build("float64", [flit(v) for v in x]), sh=[2, 2])),
                ("square", call("square", var("v0"))), ("build.C", build("float64", [flit(1.), flit(2.)])),
                ("negative", call("negative", var("v0")))]
        n = [["nan", *map(hex64, x[1:])], ["nan", *map(hex64, (1., 4., 9.))],
             [hex64(1.), hex64(2.)], ["-nan", *map(hex64, (-1., -2., -3.))]]
        for inner, last in ((call("fmax", var("v1"), flit(0.)), (1., 1., 2.)),
                            (call("fmax", flit(0.), var("v1")), (1., 1., 2.)),
                            (call("fmin", var("v1"), flit(0.)), (0., 0., 0.)),
                            (call("isnan", var("v1")), (0., 0., 0.))):
            stmts = base + [("minimum", call("minimum", var("v2"), call("maximum", inner, var("v3"))))]
            rest = [hex64(v) for v in last]
            with self.subTest(inner=inner):
                self.assert_found(stmts, n + [["-nan", *rest]], n + [["nan", *rest]], "s4.result.bits[0]")

    def test_nested_fmax_of_two_nans_keeps_the_taint(self):
        # fmax(square(nan), nan) is a NaN: whose sign it has is not defined, so it stays noise.
        # So does fmax under where=, which leaves out='s tainted NaN in place.
        two = call("fmax", var("v1"), var("v0"))
        masked = call("fmax", var("v1"), flit(0.), out=var("v1"), where=lit("bool", False))
        for f in ("maximum", "minimum"):
            for inner in (two, masked):
                stmts = [self.NAN, self.SQUARED, (f, call(f, inner, flit(1.)))]
                with self.subTest(f=f, inner=inner):
                    self.assert_noise(stmts, [["nan"]] * 3, [["nan"], ["nan"], ["-nan"]])

    def test_broadcast_taint_follows_the_element(self):
        # Codex round 3, #14763-2 and #14784-1: square(x, out=x, where=[True, False]) taints x[0]
        # only; maximum(a, x) over a 2x2 a takes column 1's -nan from the untouched x[1].
        for f in ("maximum", "minimum"):
            for second in (1., 2.):
                vals = [flit(math.nan), flit(1.), flit(math.nan), flit(second)]
                stmts = [("build.C", dict(build("float64", vals), sh=[2, 2])),
                         ("build.C", build("float64", [flit(math.nan), flit(math.nan)])),
                         ("negative", call("negative", var("v1"))),
                         ("square", call("square", var("v2"), out=var("v2"),
                                         where={"k": "list", "v": [lit("bool", True), lit("bool", False)]})),
                         (f, call(f, var("v0"), var("v2")))]
                a = ["nan", hex64(1.), "nan", hex64(second)]
                n = [a, ["nan", "nan"], ["-nan", "-nan"], ["nan", "-nan"], ["nan", "-nan", "nan", "-nan"]]
                self.assert_found(stmts, n, n[:4] + [["nan"] * 4], "s4.result.bits[1]")

    def test_keyword_fill_value_carries_its_taint(self):
        # full_like(x, fill_value=log10(-1.)): the fill's sign is unspecified; a -x fill's is not.
        for fill, numpy, expect in [(("log10", call("log10", var("v0"))), "nan", "noise"),
                                    (("-x", {"k": "un", "op": "-x", "x": flit(math.nan)}), "-nan", "found")]:
            stmts = [("build.C", build("float64", [flit(-1.)])), fill,
                     ("full_like", call("full_like", var("v0"), fill_value=var("v1")))]
            n = [[NEG], [numpy], [numpy]]
            other = "-nan" if numpy == "nan" else "nan"
            if expect == "noise":
                self.assert_noise(stmts, n, n[:2] + [[other]])
            else:
                self.assert_found(stmts, n, n[:2] + [[other]], "s2.result.bits[0]")


class NaNSignDifferential(unittest.TestCase):
    """Programs from the old-gate (3fc7aa3f) vs new-gate differential, seed 9 of the small-program
    sweep. The old gate caught these fields; the new one excuses them. Each is a NaN of
    unspecified sign, made by an op outside the defined table, so excusing it is right. A NaN
    whose sign comes only through defined ops is still caught."""
    run_case, assert_found = NaNSignWriters.run_case, NaNSignWriters.assert_found
    assert_noise = NaNSignPerElement.assert_noise

    def flip(self, results, at):
        """A copy of results with the NaN signs at (statement, element) pairs flipped."""
        out = copy.deepcopy(results)
        for i, k in at:
            out[i][k] = "-nan" if out[i][k] == "nan" else "nan"
        return out

    def test_keyword_fill_value_of_arithmetic_is_excused(self):
        # 9-1535: full_like(v1, fill_value=add(v0, v0)); add(nan, nan)'s sign is unspecified,
        # and so is the fill's. (#15175: the old gate ignored the keyword.)
        stmts = [("build.C", build("float64", [flit(math.nan), flit(2.)])),
                 ("build.C", build("float64", [flit(math.nan), flit(math.nan)])),
                 ("add", call("add", var("v0"), var("v0"))),
                 ("full_like", call("full_like", var("v1"), fill_value=var("v2")))]
        n = [["nan", hex64(2.)], ["nan", "nan"], ["nan", hex64(4.)], ["nan", hex64(4.)]]
        self.assert_noise(stmts, n, self.flip(n, [(2, 0), (3, 0)]))
        # 9-2117: the fill is log1p(nan), a NaN log1p carries with an unspecified sign.
        stmts = [("build.C", build("float64", [flit(math.nan), flit(math.nan)])),
                 ("log1p", call("log1p", var("v0"))),
                 ("full_like", call("full_like", var("v0"), fill_value=var("v1")))]
        n = [["nan", "nan"], ["nan", "nan"], ["nan", "nan"]]
        self.assert_noise(stmts, n, self.flip(n, [(1, 0), (1, 1), (2, 0), (2, 1)]))

    def test_computed_mask_write_of_an_unlisted_op_is_excused(self):
        # 9-543: square(v0, out=v1, where=isnan(v0)) writes square(nan) into v1[3]; square is
        # outside the table, so that sign is unspecified. (#14808: the old gate blamed the
        # literal that held v1[3] before.) v1[0..2] keep the literal NaNs: still checked.
        stmts = [("build.C", dict(build("float64", [flit(2.), flit(-1.), flit(1.), flit(math.nan)]), sh=[2, 2])),
                 ("build.C", dict(build("float64", [flit(math.nan)] * 3 + [flit(-1.)]), sh=[2, 2])),
                 ("isnan", call("isnan", var("v0"))),
                 ("square", call("square", var("v0"), out=var("v1"), where=var("v2")))]
        b = lambda *x: array(*x, dtype="bool")
        n = [[hex64(2.), hex64(-1.), hex64(1.), "nan"], ["nan", "nan", "nan", hex64(-1.)],
             b("00", "00", "00", "01"), ["nan", "nan", "nan", "nan"]]
        self.assert_noise(stmts, n, self.flip(n, [(3, 3)]))
        self.assert_found(stmts, n, self.flip(n, [(3, 0)]), "s3.result.bits[0]")
        # 9-733: log1p(log10([0., 1.]), out=v1, where=isfinite(v0)): log1p(-inf) is a fresh NaN.
        stmts = [("build.C", build("float64", [flit(0.), flit(1.)])),
                 ("build.C", build("float64", [flit(1.), flit(-1.)])),
                 ("isfinite", call("isfinite", var("v0"))),
                 ("log10", call("log10", var("v0"))),
                 ("log1p", call("log1p", var("v3"), out=var("v1"), where=var("v2")))]
        n = [[hex64(0.), hex64(1.)], [hex64(1.), hex64(-1.)], b("01", "01"),
             [hex64(-math.inf), hex64(0.)], ["nan", hex64(0.)]]
        self.assert_noise(stmts, n, self.flip(n, [(4, 0)]))
        # 9-250: add(negative(minimum(v0, v0)), v1, out=v0, where=isnan(v0)): v0[0] is
        # -nan + nan, an arithmetic NaN of unspecified sign.
        stmts = [("build.C", build("float64", [flit(math.nan), flit(2.)])),
                 ("build.C", build("float64", [flit(math.nan), flit(-1.)])),
                 ("minimum", call("minimum", var("v0"), var("v0"))),
                 ("isnan", call("isnan", var("v0"))),
                 ("add", call("add", call("negative", var("v2")), var("v1"), out=var("v0"), where=var("v3")))]
        n = [["nan", hex64(2.)], ["nan", hex64(-1.)], ["nan", hex64(2.)], b("01", "00"),
             ["-nan", hex64(2.)]]
        self.assert_noise(stmts, n, self.flip(n, [(4, 0)]))

    def test_views_carry_taint_element_by_element(self):
        # Coordinator HOLD at cb47c093: x = -[[nan, nan]]; square(x, out=x, where=[True, False]);
        # maximum(a, x.T). Row 0 reads x[0,0], square's NaN (unspecified, excused); row 1 reads
        # the untouched x[0,1], -nan of a negated literal (defined, caught). The same through
        # t = x.T, and through the nested views x.T[::-1] (rows swap) and x[:, ::-1].T.
        T = lambda src: {"k": "build", "b": "transposed", "src": src}
        R = lambda src, axes: {"k": "build", "b": "reversed", "src": src, "axes": axes}
        base = [("build.C", build("float64", [flit(1.), flit(2.)])),
                ("build.C", dict(build("float64", [flit(math.nan), flit(math.nan)]), sh=[1, 2])),
                ("negative", call("negative", var("v1"))),
                ("square", call("square", var("v2"), out=var("v2"),
                                where={"k": "list", "v": [lit("bool", True), lit("bool", False)]}))]
        before = [[hex64(1.), hex64(2.)], ["nan", "nan"], ["-nan", "-nan"], ["-nan", "-nan"]]
        for f in ("maximum", "minimum"):
            # (name, extra statements, operand, the result rows that read the untouched x[0,1])
            cases = [("x.T", [], T(var("v2")), (1,)),
                     ("t = x.T", [("build.transposed", T(var("v2")))], var("v4"), (1,)),
                     ("x.T[::-1]", [], R(T(var("v2")), [0]), (0,)),
                     ("x[:, ::-1].T", [], T(R(var("v2"), [1])), (0,))]
            for name, extra, operand, defined in cases:
                stmts = base + extra + [(f, call(f, var("v0"), operand))]
                k = len(stmts) - 1
                n = before + ([["-nan", "-nan"]] if extra else []) + [["-nan"] * 4]
                caught = [2 * r + c for r in defined for c in (0, 1)]
                excused = [i for i in range(4) if i not in caught]
                msg = (f, name)
                path = "s%d.result.bits[%d]" % (k, caught[0])
                self.assert_found(stmts, n, n[:k] + [["nan"] * 4], path)
                self.assert_noise(stmts, n, n[:k] + [["nan" if i in excused else "-nan" for i in range(4)]], msg)
                self.assert_found(stmts, n, n[:k] + [["nan" if i in caught else "-nan" for i in range(4)]], path)

    def test_defined_sign_is_still_caught(self):
        # negative of a literal NaN is -nan: a defined sign, a finding in compare and the gate.
        stmts = [("build.C", build("float64", [flit(math.nan)])), ("negative", call("negative", var("v0")))]
        n = [["nan"], ["-nan"]]
        r = self.assert_found(stmts, n, self.flip(n, [(1, 0)]), "s1.result.bits[0]")
        self.assertEqual(r["class"], "silent wrong")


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
