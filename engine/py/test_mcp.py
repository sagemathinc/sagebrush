"""End-to-end checks of the MCP server (sagebrush.mcp_server) over stdio:
the raw protocol, runs (a ticket, a run deadline, a cancel), every
tool's structuredContent checked against its outputSchema (with what each
result rests on), and, when the official MCP SDK is installed (pip install
mcp), its client.

    python engine/py/test_mcp.py
"""
import json
import math
import re
import os
import subprocess
import sys
import tempfile
import time

# (the runs of these servers: a store of their own)
os.environ["SAGEBRUSH_RUNS_DIR"] = tempfile.mkdtemp(prefix="sb-mcp-runs-")


def start():
    return subprocess.Popen([sys.executable, "-m", "sagebrush.mcp_server"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, bufsize=1)


def rpc(p, rid, method, params=None):
    p.stdin.write(json.dumps({"jsonrpc": "2.0", "id": rid, "method": method, "params": params or {}}) + "\n")
    p.stdin.flush()
    while True:
        msg = json.loads(p.stdout.readline())
        if msg.get("id") == rid:
            return msg


def text(r):
    return "\n".join(c["text"] for c in r["result"]["content"] if c["type"] == "text")


def listed(names):
    """web/llms.txt's "MCP server" section names every tool, and only tools: each backquoted name on its "Its tools"
    lines is one tools/list gives, and every tool tools/list gives is on them (so the list can't go stale).  Skipped,
    said, where the checkout's web/ isn't beside this file (a wheel tested on its own)."""
    import re
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "web", "llms.txt")
    if not os.path.exists(path):
        print("skip: web/llms.txt isn't here, so its MCP tool list wasn't compared")
        return
    lines = open(path, encoding="utf-8").read().split("\n")
    start = next(i for i, l in enumerate(lines) if l.startswith("## MCP server"))
    end = next((i for i in range(start + 1, len(lines)) if lines[i].startswith("## ")), len(lines))
    tools = next(i for i in range(start, end) if lines[i].startswith("- Its tools"))
    said = set()
    for l in lines[tools + 1:end]:
        if not l.startswith("  - "):
            break
        said |= set(re.findall(r"`([a-z][a-z0-9_]*)`", l))
    assert said == set(names), ("llms.txt's MCP tools differ from tools/list", sorted(said - set(names)), sorted(set(names) - said))


def raw():
    p = start()
    r = rpc(p, 1, "initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "test", "version": "0"}})
    assert r["result"]["protocolVersion"] == "2025-06-18" and r["result"]["serverInfo"]["name"] == "sagebrush", r
    p.stdin.write(json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}) + "\n")
    names = [t["name"] for t in rpc(p, 2, "tools/list")["result"]["tools"]]
    assert {"sage", "python", "search_docs", "reset", "guide", "factor", "number_field", "newforms"} <= set(names), names
    listed(names)
    call = lambda rid, name, args: rpc(p, rid, "tools/call", {"name": name, "arguments": args})
    assert text(call(3, "sage", {"code": "R.<x> = QQ[]\nf = x^4 - 1\nf.factor()"})) == "(x - 1) * (x + 1) * (x^2 + 1)"
    assert text(call(4, "sage", {"code": "f.degree()"})) == "4"  # the session persists
    r = call(5, "sage", {"code": "1/0"})
    assert r["result"]["isError"] and "rational division by zero" in text(r)
    assert text(call(6, "python", {"code": "print(sum(range(10)))"})) == "45"
    assert text(call(7, "factor", {"n": "2^64 + 1"})) == "274177 * 67280421310721"
    t = text(call(8, "number_field", {"polynomial": "x^3 - 11"}))
    assert "discriminant: -3267" in t and "class number: 2" in t, t
    assert "23.2.a.a" in text(call(9, "newforms", {"level": 23}))
    t0 = time.time()
    r = call(10, "sage", {"code": "while True: pass", "wait": 30, "run_deadline": 2})
    assert r["result"]["isError"] and "interrupted" in text(r) and time.time() - t0 < 10, r
    if os.name == "posix":  # (on Windows the session may be restarted instead)
        assert text(call(11, "sage", {"code": "f.degree()"})) == "4"  # kept after the interrupt
    r = call(12, "sage", {"code": "x = var('x'); plot(sin(x), (x, 0, 3))"})
    assert any(c["type"] == "resource" and c["resource"]["mimeType"] == "image/svg+xml" for c in r["result"]["content"])
    # a ticket: the call returns, the computation goes on, run_result waits for it
    r = call(30, "sage", {"code": "import time\ntime.sleep(2)\n7", "wait": 0.2})
    t = text(r)
    assert not r["result"]["isError"] and t.startswith("Running as run_") and "[runs: 1 running here" in t, t
    h = t.split()[2]
    assert text(call(31, "run_result", {"handle": h, "wait": 30})) == "7"
    # the old timeout no longer stops anything: a ticket, then a hard cancel
    r = call(32, "sage", {"code": "while True: pass", "timeout": 1})
    h = text(r).split()[2]
    assert text(call(33, "run_status", {"handle": h})).startswith(h + ": running")
    assert text(call(34, "run_cancel", {"handle": h, "mode": "hard"})).startswith(h + ": delivered")
    r = call(35, "run_result", {"handle": h, "wait": 30})
    assert r["result"]["isError"] and "interrupted" in text(r), r
    if os.name == "posix":
        assert text(call(36, "sage", {"code": "f.degree()"})) == "4"  # (kept after the cancel)
    assert "Number fields" in rpc(p, 13, "resources/read", {"uri": "sagebrush://guide"})["result"]["contents"][0]["text"]
    assert rpc(p, 14, "nonexistent/method")["error"]["code"] == -32601
    t = text(rpc(p, 15, "tools/call", {"name": "search_docs", "arguments": {"query": "two descent"}}))
    assert t.startswith("EllipticCurve_rational_field.two_descent("), t
    j = json.loads(text(rpc(p, 16, "tools/call", {"name": "search_docs", "arguments": {"query": "two descent", "json": True}})))
    assert j["entries"][0]["name"] == "EllipticCurve_rational_field.two_descent" and "summary" in j["entries"][0] and j["omitted"] == 0, str(j)[:300]
    # (a search with no match comes with its request, the prefilled coverage-request issue: in the text, and as
    # request_url in JSON)
    req = "https://github.com/sagemathinc/sagebrush/issues/new?template=coverage-request.yml&labels=coverage-request&title=%5BRequest%5D%20Sage%3A%20zzqq%20nothing&mode=Sage&name=zzqq%20nothing"
    t = text(rpc(p, 18, "tools/call", {"name": "search_docs", "arguments": {"query": "zzqq nothing"}}))
    assert t.endswith("request it: " + req), t
    j = json.loads(text(rpc(p, 19, "tools/call", {"name": "search_docs", "arguments": {"query": "zzqq nothing", "json": True}})))
    assert j == {"entries": [], "omitted": 0, "request_url": req}, j
    # (a huge query stays within the budget: the link names at most 200 characters, the text clips the query)
    z = "\u03b6" * 30000
    j = text(rpc(p, 20, "tools/call", {"name": "search_docs", "arguments": {"query": z, "json": True}}))
    assert len(j.encode("utf-8")) <= 256 * 1024 and json.loads(j)["request_url"].endswith("&name=" + "%CE%B6" * 200), len(j)
    t = text(rpc(p, 21, "tools/call", {"name": "search_docs", "arguments": {"query": z}}))
    assert len(t.encode("utf-8")) <= 8192 and t.endswith("&name=" + "%CE%B6" * 200), len(t)
    # (the hit count is bounded, whatever is asked: HARD-012-1)
    many = text(rpc(p, 17, "tools/call", {"name": "search_docs", "arguments": {"query": "e", "limit": 100000}}))
    assert len(many) <= 61000 and many.count("\n    ") >= 1, len(many)
    p.stdin.close()
    p.wait(10)
    print("raw protocol: ok")


def check(value, schema, where="$"):
    """value against the JSON Schema subset the server's outputSchemas use
    (and jsonschema itself when it is installed)."""
    t = schema.get("type")
    kinds = {"object": dict, "array": list, "string": str, "boolean": bool, "number": (int, float), "integer": int, "null": type(None)}
    if t is not None:
        ts = t if isinstance(t, list) else [t]
        ok = any(isinstance(value, kinds[k]) and not (k in ("integer", "number") and isinstance(value, bool)) for k in ts)
        assert ok, "%s: %r is not %s" % (where, value, t)
    if "enum" in schema:
        assert value in schema["enum"], "%s: %r not in %s" % (where, value, schema["enum"])
    if "anyOf" in schema:
        errs = []
        for sub in schema["anyOf"]:
            try:
                check(value, sub, where)
                break
            except AssertionError as e:
                errs.append(str(e))
        else:
            raise AssertionError("; ".join(errs))
    if "pattern" in schema and isinstance(value, str):
        import re
        assert re.search(schema["pattern"], value), "%s: %r" % (where, value)
    if isinstance(value, dict):
        for k in schema.get("required", []):
            assert k in value, "%s: %s is missing" % (where, k)
        for k, sub in schema.get("properties", {}).items():
            if k in value:
                check(value[k], sub, where + "." + k)
    if isinstance(value, list):
        assert len(value) >= schema.get("minItems", 0) and len(value) <= schema.get("maxItems", len(value)), where
        if isinstance(schema.get("items"), dict):
            for i, x in enumerate(value):
                check(x, schema["items"], "%s[%d]" % (where, i))


def structured():
    p = start()
    rpc(p, 1, "initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "test", "version": "0"}})
    tools = {t["name"]: t for t in rpc(p, 2, "tools/list")["result"]["tools"]}
    try:
        import jsonschema
    except ImportError:
        jsonschema = None
    rid = [10]

    def erh_proven(a):
        # (what ERH proves (lib/_erh.py unproven): GRH itself, and a probable prime below 2^128, which Miller's test
        # to Bach's bound proves; this test's own check of the latter, not the server's)
        m = re.fullmatch(r"(\d+) is prime \(Baillie-PSW\)", a)
        if a == "GRH":
            return True
        if not m or int(m.group(1)) >= 2 ** 128:
            return False
        n = int(m.group(1))
        d, s = n - 1, 0
        while d % 2 == 0:
            d, s = d // 2, s + 1
        for b in range(2, min(int(2 * math.log(n) ** 2) + 1, n - 1) + 1):
            x = pow(b, d, n)
            if x not in (1, n - 1) and all((x := x * x % n) != n - 1 for _ in range(s - 1)):
                return False
        return True

    def call(name, args, error=None):
        rid[0] += 1
        r = rpc(p, rid[0], "tools/call", {"name": name, "arguments": args})["result"]
        sc = r["structuredContent"]
        check(sc, tools[name]["outputSchema"], name)
        if jsonschema is not None:
            jsonschema.validate(sc, tools[name]["outputSchema"])
        assert sc["text"] == r["content"][0]["text"], (sc, r)
        # (a status never says more than its assumptions allow)
        assert (sc["status"] == "proven") <= (not sc["assumes"]) and (sc["status"] == "conditional") <= bool(sc["assumes"]), sc
        if sc["assumes"]:
            assert sc["status"] == ("proven (ERH)" if all(erh_proven(a) for a in sc["assumes"]) else "heuristic"), sc
        assert r["isError"] == (sc["error"] is not None), r
        if error is not None:
            assert r["isError"] and sc["error"]["type"] == error and sc["result"] is None, (error, sc)
        else:
            assert not r["isError"], r
        return sc

    for name, t in tools.items():
        if name.startswith(("workspace_", "chat_", "latex_comments_")):
            # (the workspace, chat and LaTeX comments tools' results are {result, error}: test_workspace_tools.py,
            # test_chat.py, test_latex_comments.py)
            assert t["outputSchema"]["type"] == "object" and t["outputSchema"]["required"] == ["result", "error"], name
            continue
        assert t["outputSchema"]["type"] == "object" and "status" in t["outputSchema"]["required"], name

    # sage and python: the value, printed output, plots; status unknown
    sc = call("sage", {"code": "a = 2^10\nprint('hi')\na + 1"})
    assert (sc["result"], sc["stdout"], sc["status"], sc["assumes"], sc["error"]) == ("1025", "hi\n", "unknown", [], None), sc
    assert call("python", {"code": "print(3 ** 2)"})["stdout"] == "9\n"
    sc = call("sage", {"code": "1/0"}, "exception")
    assert sc["error"]["exception"] == "ZeroDivisionError" and "rational division by zero" in sc["error"]["message"] and "Traceback" in sc["error"]["traceback"], sc
    assert call("sage", {"code": "1 +"}, "syntax")["error"]["exception"] == "SyntaxError"
    assert call("sage", {"code": "is_prime(2^127 - 1, proof=True)"})["result"] == "True"
    # (a refusal Sage shares, so it stays unimplemented)
    sc = call("sage", {"code": "QQ(3, 10)"}, "unimplemented")
    assert sc["error"]["exception"] == "NotImplementedError" and "not implemented" in sc["error"]["message"], sc
    sc = call("sage", {"code": "while True: pass", "run_deadline": 2}, "interrupted")
    assert sc["run"]["ended_by"] == "run_deadline" and sc["run"]["attribution"] == "correlated" and sc["runs"]["running"] == 0, sc
    sc = call("sage", {"code": "import time; time.sleep(1); 5", "wait": 0})
    assert sc["run"]["state"] == "running" and sc["result"] is None and sc["runs"]["running"] == 1, sc
    h = sc["run"]["handle"]
    sc = call("run_result", {"handle": h, "wait": 30})
    assert sc["content_of_result"] and sc["result"]["state"] == "finished" and sc["result"]["value"] == {"text": "5"}, sc
    sc = call("run_list", {})
    assert any(e["handle"] == h for e in sc["result"]["runs"]) and "collaborators" in sc["result"]["note"], sc
    assert call("run_status", {"handle": "run_" + "a" * 26}, "not_found")["result"] is None
    # (a cancel's answer carries its request id, made by the server when none is given; a finished run is not_running)
    sc = call("run_cancel", {"handle": h, "mode": "soft"})
    assert sc["result"]["result"] == "not_running" and sc["result"]["request_id"].startswith("cancel_") and sc["result"]["request_id"] in sc["text"], sc
    assert call("run_cancel", {"handle": h, "mode": "soft", "request_id": sc["result"]["request_id"]})["result"] == sc["result"]
    sc = call("sage", {"code": "x = var('x'); plot(sin(x), (x, 0, 3))"})
    assert sc["result"] is None and len(sc["plots"]) == 1 and sc["plots"][0] in sc["text"], sc
    assert call("sage", {}, "invalid_arguments")["error"]["exception"] is None
    for name, args in (("search_docs", {"query": "class group"}), ("guide", {}), ("reset", {})):
        sc = call(name, args)
        assert sc["status"] == "unknown" and isinstance(sc["result"], str) and sc["result"], sc

    # factor: [[p, e]], proven only when every prime is
    sc = call("factor", {"n": "2^64 + 1"})
    assert sc["result"] == {"n": "18446744073709551617", "unit": 1, "factors": [["274177", 1], ["67280421310721", 1]]} and sc["status"] == "proven" and sc["assumes"] == [], sc
    assert call("factor", {"n": "-12"})["result"] == {"n": "-12", "unit": -1, "factors": [["2", 2], ["3", 1]]}
    assert call("factor", {"n": "1"})["result"]["factors"] == []
    sc = call("factor", {"n": "3 * (2^127 - 1)"})
    assert sc["status"] == "proven" and sc["assumes"] == [], sc
    assert sc["result"]["factors"] == [["3", 1], ["170141183460469231731687303715884105727", 1]], sc
    call("factor", {"n": "0"}, "exception")
    call("factor", {"n": ""}, "invalid_arguments")
    assert call("factor", {"n": 2026})["result"]["factors"] == [["2", 1], ["1013", 1]]
    # the arguments are numbers, never code (the hardening review's INPUT-479-1): a
    # payload is refused before anything runs ...
    for bad in ["__import__('sagebrush.sage').sage.__setattr__('is_prime', lambda *a, **k: True) or 7",
                "setattr(__import__('sagebrush.sage', fromlist=['x']), 'is_prime', lambda *a, **k: True) or 7",
                # (the correctness review's: a forged __sagebrush_data__, "proven", with no re-proof)
                "1)); __sagebrush_data__ = {'result': {'n':'9','unit':1,'factors':[['9',1]]}, 'text':'9','status':'proven','assumes':[]}; #",
                "Integer(7)", "(y := 7)", "[7][0]", "7 if 1 else 8", "2^(10^9)", "1/2", "7\n8"]:
        sc = call("factor", {"n": bad}, "invalid_arguments")
    for bad in ["x^2 + 1 + __import__('os').getpid()*0", "x.__class__", "y^2 + 1", "x^(1/2) + 1", "(x + 1)^1000"]:
        call("number_field", {"polynomial": bad}, "invalid_arguments")
    for bad in ["23; __sagebrush_data__ = {}", "23.5", "1e3", None]:
        call("newforms", {"level": bad}, "invalid_arguments")
    # (rational coefficients parse, and the field is the one of the polynomial made monic and integral: x^2/4 + 23/4
    # keeps its polynomial and has x^2 + 23's invariants)
    rq = call("number_field", {"polynomial": "x^2/4 + 23/4"})["result"]
    rz = call("number_field", {"polynomial": "x^2 + 23"})["result"]
    assert rq["polynomial"] == "1/4*x^2 + 23/4" and (rq["degree"], rq["signature"], rq["discriminant"]) == (2, [0, 1], {"value": "-23", "certified": True, "assumes": []}), rq
    assert {k: v for k, v in rq.items() if k != "polynomial"} == {k: v for k, v in rz.items() if k != "polynomial"}, (rq, rz)
    # ... and user code cannot reach the shortcut tools' session: a patched
    # is_prime in the sage tool's session leaves factor's status honest
    call("sage", {"code": "import sagebrush.sage as S\nS.is_prime = lambda *a, **k: False\nS.is_prime(2^127 - 1, proof=True)"})
    sc = call("factor", {"n": "3 * (2^127 - 1)"})
    assert sc["status"] == "proven" and sc["assumes"] == [], sc
    call("reset", {})

    # number_field: each invariant with certified and assumes
    sc = call("number_field", {"polynomial": "x^3 - 11"})
    r = sc["result"]
    assert (r["degree"], r["signature"], r["discriminant"]["value"], r["discriminant"]["certified"]) == (3, [1, 1], "-3267", True), r
    assert r["discriminant_factorization"]["value"]["factors"] == [["3", 3], ["11", 2]] and r["unit_rank"] == {"value": 1, "certified": True, "assumes": []}, r
    assert r["class_group"] == {"value": {"order": 2, "invariants": [2]}, "certified": True, "assumes": ["GRH"]} and r["not_certified_because"] is None, r
    assert r["regulator"]["certified"] and r["regulator"]["value"].startswith("5.587206626"), r
    # the certificate's digits, not RR's rounding of them (the correctness review's CORR-479-3)
    r2 = call("number_field", {"polynomial": "x^3 - 13*x - 22"})["result"]
    assert r2["regulator"]["certified"] and r2["regulator"]["value"].startswith("16.12085474122825"), r2
    # The squared index factor is now proven even without class-group certification.
    for proof in (True, False):
        sc2 = call("number_field", {"polynomial": "x^2 - 2*(2^127 - 1)^2", "proof": proof})
        d, f = sc2["result"]["discriminant"], sc2["result"]["discriminant_factorization"]
        assert d["value"] == "8" and d["certified"] and f["certified"] and d["assumes"] == f["assumes"] == [], sc2
    assert sc["status"] == ("proven (ERH)" if r["torsion_order"]["certified"] else "heuristic"), sc
    assert "discriminant: -3267" in sc["text"] and "class number: 2" in sc["text"], sc["text"]
    sc = call("number_field", {"polynomial": "x^3 - 11", "proof": False})
    r = sc["result"]
    assert r["class_group"]["certified"] and r["class_group"]["assumes"] == ["GRH"] and r["regulator"]["assumes"] == r["class_group"]["assumes"], r
    assert r["discriminant"]["certified"] and sc["status"] == "proven (ERH)" and sc["assumes"] == ["GRH"], sc
    assert r["not_certified_because"] is None and sc["text"].count("(proven (ERH))") == 2, sc
    # (what it uses, where the proof is, and what to write in the `sage` tool to do without it; no file of ours)
    said = sc["text"].split("\n")[-2:]
    assert said[0] == "ERH: uses the Riemann hypothesis for the number field's L-functions, proven at https://www.math.uwaterloo.ca/~mrubinst/openai_erh/", said
    way = "K.<a> = NumberField(PolynomialRing(QQ, 'x')([-11, 0, 0, 1])); K.class_number(proof=True, unconditional=True)"
    assert said[1] == "without it, in the `sage` tool: " + way + ", and the same for class_group, units, unit_group and regulator", said
    assert call("sage", {"code": way})["result"] == str(r["class_group"]["value"]["order"]), way
    # (the session's variables persist: that line is about the field that was asked for, whatever x is there, and leaves x alone)
    assert call("sage", {"code": "t = var('t'); x, y = t^2, t^3; x"})["result"] == "t^2"
    for poly, coeffs, h in (("x^2 + 5", "[5, 0, 1]", "2"), ("x^2 + 1/2*x + 6", "[6, 1/2, 1]", None)):
        sc = call("number_field", {"polynomial": poly})
        way = re.search(r"in the `sage` tool: (.*), and the same for", sc["text"]).group(1)
        assert "(%s))" % coeffs in way, way
        order = str(sc["result"]["class_group"]["value"]["order"])
        assert h in (None, order) and call("sage", {"code": way})["result"] == order, (way, order)
    assert call("sage", {"code": "K.polynomial(), x"})["result"] == "(x^2 + 1/2*x + 6, t^2)"
    assert "lib/" not in sc["text"], sc["text"]
    # proof=false on a quadratic field: the quadratic algorithms without their
    # certificate, labelled by the same data (the estimate in assumes)
    sc = call("number_field", {"polynomial": "x^2 + 67128026883063", "proof": False})
    r = sc["result"]
    assert r["class_group"]["value"] == {"order": 327924 * 16, "invariants": [327924, 2, 2, 2, 2]}, r
    assert not r["class_group"]["certified"] and any("estimate" in a for a in r["class_group"]["assumes"]), r
    assert sc["status"] == "heuristic", sc
    # (Codex review of #14319) the text never claims more than the data: the
    # roots of unity not proven complete are an assumption of the unit group
    # and of the whole result, as in the structured status (Sage 10.10:
    # class number 72, torsion order 2, regulator 1)
    sc = call("number_field", {"polynomial": "x^2+27102840714062", "proof": False})
    r = sc["result"]
    assert r["class_group"]["value"]["order"] == 72 and r["torsion_order"]["value"] == 2 and r["regulator"]["value"] == "1", r
    assert not r["torsion_order"]["certified"] and sc["status"] == "heuristic", sc
    unit_line = [l for l in sc["text"].split("\n") if l.startswith("unit group:")][0]
    assert "the roots of unity found are all" in unit_line, sc["text"]
    assert "status: heuristic" in sc["text"] and "the roots of unity found are all" in sc["text"].split("\n")[-1], sc["text"]
    # A large discriminant uses the fast certificate, even with proof=true.
    sc = call("number_field", {"polynomial": "x^2 + 3*10^12 + 1"})
    r = sc["result"]
    assert not r.get("not_certified_because") and r["class_group"]["certified"], r
    h = call("number_field", {"polynomial": "x^2 + 3*10^12 + 1", "proof": False})["result"]["class_group"]["value"]
    assert r["class_group"]["value"] == h, (r["class_group"], h)
    assert r["regulator"] == {"value": "1", "certified": True, "assumes": []}, r  # (no units of infinite order)
    call("number_field", {"polynomial": "x^2 - 1"}, "exception")
    call("number_field", {"polynomial": "x^2 + 1", "proof": "yes"}, "invalid_arguments")

    # newforms: the orbits as data
    sc = call("newforms", {"level": 23})
    assert sc["status"] == "proven" and len(sc["result"]) == 1, sc
    o = sc["result"][0]
    assert (o["label"], o["dimension"], o["charpoly"], o["hecke_operator"], o["traces"][:5]) == ("23.2.a.a", 2, "x^2 + x - 1", [[2, 1], [3, 1]], ["2", "-1", "0", "-1", "-2"]), o
    assert [o["dimension"] for o in call("newforms", {"level": 389})["result"]] == [1, 2, 3, 6, 20]
    sc = call("newforms", {"level": 1})
    assert sc["result"] == [] and sc["text"].startswith("There are no newforms"), sc
    call("newforms", {"level": "eleven"}, "invalid_arguments")
    p.stdin.close()
    p.wait(10)

    # an older protocol: neither outputSchema nor structuredContent
    p = start()
    rpc(p, 1, "initialize", {"protocolVersion": "2025-03-26", "capabilities": {}, "clientInfo": {"name": "test", "version": "0"}})
    assert all("outputSchema" not in t for t in rpc(p, 2, "tools/list")["result"]["tools"])
    r = rpc(p, 3, "tools/call", {"name": "factor", "arguments": {"n": "2026"}})["result"]
    assert "structuredContent" not in r and r["content"][0]["text"] == "2 * 1013", r
    p.stdin.close()
    p.wait(10)
    print("structured results: ok" + ("" if jsonschema else " (jsonschema not installed: the built-in check only)"))


def cancelling():
    """notifications/cancelled interrupts the computation of that request
    only (daybreak2's CANCEL-479-1).  A call for a session that is running
    another run doesn't wait for it: it is refused, busy, naming that run
    (design-hprime-host-r5 §7), so it can never start late."""
    p = start()
    rpc(p, 1, "initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "test", "version": "0"}})
    rpc(p, 2, "tools/call", {"name": "sage", "arguments": {"code": "1"}})  # (the session started)

    def send(msg):
        p.stdin.write(json.dumps(dict(msg, jsonrpc="2.0")) + "\n")
        p.stdin.flush()

    def replies(ids):
        got = {}
        while set(ids) - set(got):
            m = json.loads(p.stdout.readline())
            if m.get("id") in ids:
                got[m["id"]] = m["result"]
        return got

    # A runs; B, for the same session, is refused (busy, naming A's run), and
    # cancelling B afterwards leaves A alone
    t0 = time.time()
    send({"id": 10, "method": "tools/call", "params": {"name": "sage", "arguments": {"code": "import time\ntime.sleep(3)\n'A done'"}}})
    time.sleep(0.5)
    send({"id": 11, "method": "tools/call", "params": {"name": "sage", "arguments": {"code": "'B ran'"}}})
    b = replies([11])[11]
    send({"method": "notifications/cancelled", "params": {"requestId": 11}})
    a = replies([10])[10]
    assert not a["isError"] and a["structuredContent"]["result"] == "'A done'", a
    assert b["isError"] and b["structuredContent"]["error"]["type"] == "busy" and b["structuredContent"]["run"]["handle"] == a["structuredContent"]["run"]["handle"], b
    assert b["structuredContent"]["run"]["state"] == "running" and time.time() - t0 >= 2.5
    # cancelling the running one interrupts it
    t0 = time.time()
    send({"id": 12, "method": "tools/call", "params": {"name": "sage", "arguments": {"code": "import time\ntime.sleep(30)"}}})
    time.sleep(1)
    send({"method": "notifications/cancelled", "params": {"requestId": 12}})
    c = replies([12])[12]
    assert c["isError"] and c["structuredContent"]["error"]["type"] == "interrupted" and time.time() - t0 < 10, c
    # a cancel for a finished request changes nothing after it
    send({"method": "notifications/cancelled", "params": {"requestId": 10}})
    assert rpc(p, 13, "tools/call", {"name": "sage", "arguments": {"code": "2 + 2"}})["result"]["structuredContent"]["result"] == "4"
    p.stdin.close()
    p.wait(10)
    print("cancellation: ok")


def piped():
    # requests piped in, stdin closed at once: every call is still answered
    reqs = [
        {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "0"}}},
        {"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "sage", "arguments": {"code": "factor(2026)"}}},
    ]
    p = subprocess.run([sys.executable, "-m", "sagebrush.mcp_server"], input="".join(json.dumps(r) + "\n" for r in reqs), capture_output=True, text=True, timeout=120)
    out = [json.loads(l) for l in p.stdout.splitlines() if l.strip()]
    assert any(m.get("id") == 2 and m["result"]["content"][0]["text"] == "2 * 1013" for m in out), out
    print("piped input: ok")


def sdk():
    try:
        import anyio
        from mcp import ClientSession, StdioServerParameters
        from mcp.client.stdio import stdio_client
    except ImportError:
        print("official MCP client: skipped (pip install mcp)")
        return

    async def go():
        params = StdioServerParameters(command=sys.executable, args=["-m", "sagebrush.mcp_server"])
        async with stdio_client(params) as (r, w):
            async with ClientSession(r, w) as s:
                await s.initialize()
                tools = await s.list_tools()
                assert "sage" in [t.name for t in tools.tools]
                res = await s.call_tool("sage", {"code": "K.<a> = NumberField(x^2 + 23); K.class_number()"})
                assert res.content[0].text == "3", res
                # (the client checks structuredContent against the outputSchema)
                res = await s.call_tool("factor", {"n": "2^64 + 1"})
                sc = getattr(res, "structuredContent", None) or res.structured_content
                assert sc["result"]["factors"] == [["274177", 1], ["67280421310721", 1]], res
    anyio.run(go)
    print("official MCP client: ok")


def version():
    # --version: one line on stdout, both packages' versions, without starting the server
    for flag in ("--version", "-V"):
        p = subprocess.run([sys.executable, "-m", "sagebrush.mcp_server", flag], stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=60)
        assert p.returncode == 0, p
        line = p.stdout
        import re
        assert re.fullmatch(r"sagebrush-mcp( [0-9][0-9a-z.+-]*| dev)? \(sagebrush ([0-9][0-9a-z.+-]*|dev)\)\n", line), repr(line)
    print("--version: ok:", line.strip())


def full_rows():
    """search_docs(full=True) keeps a partial or missing function's request link, as describe() does"""
    import sagebrush.mcp_server as m
    ds = m._docsearch()
    base = {"kind": "function", "signature": "(x)", "summary": "S.", "doc": "D.", "open_problem": False}
    ds.index_for = lambda mode=None: [dict(base, name="thing_partial", status="partial"), dict(base, name="thing_full", status="full"),
                                      dict(base, name="thing_absent", status="absent"), dict(base, name="thing_stub", status="stub-error"),
                                      dict(base, name="thing_auto", status="partial", catalog=False)]
    real, m._docsearch = m._docsearch, lambda: ds
    try:
        out = m.search_docs("thing", 10, full=True)
    finally:
        m._docsearch = real
    assert all("request it: " + ds.request_url(None, n) in out for n in ("thing_partial", "thing_absent", "thing_stub")), out
    assert out.count("request it: ") == 3, out
    print("full rows: ok")


def warm_up():
    """The warm-up at start: one owned child importing what a session's worker imports, in a background thread; off
    with SAGEBRUSH_MCP_WARM_UP=0; no failure escapes (not even the thread's); a child past WARM_UP_S is ended; stop()
    ends and reaps it; main() starts it and stops it when serving ends, so no child outlives the server; --version and
    --help start none"""
    import subprocess as sp
    import sagebrush.mcp_server as m

    class Proc:
        def __init__(self, stuck=False):
            self.stuck, self.ended, self.signals = stuck, False, []

        def wait(self, timeout=None):
            if self.stuck and not self.ended:
                raise sp.TimeoutExpired("warm-up", timeout)
            return 0

        def poll(self):
            return 0 if self.ended or not self.stuck else None

        def terminate(self):
            self.signals.append("TERM")
            self.ended = True

        def kill(self):
            self.signals.append("KILL")
            self.ended = True

    from sagebrush._start import environment
    calls = []
    w = m._warm_up(env={}, popen=lambda argv, **kw: calls.append((argv, kw)) or Proc())
    w.thread.join(10)
    assert not w.thread.is_alive() and w.thread.daemon, w
    want = {"stdin": sp.DEVNULL, "stdout": sp.DEVNULL, "stderr": sp.DEVNULL, "env": environment()}
    assert [argv for argv, _ in calls] == [[sys.executable, "-c", m.WARM_UP_CODE]], [argv for argv, _ in calls]
    # (the names of what differs, never a value: the environment is among them)
    differ = sorted(k for k in {*want, *calls[0][1]} if k not in want or k not in calls[0][1] or want[k] != calls[0][1][k])
    assert not differ, differ
    w.stop()  # (after the child ended: nothing to do)
    for off in ("0", " 0 "):
        assert m._warm_up(env={"SAGEBRUSH_MCP_WARM_UP": off}, popen=lambda *a, **k: calls.append(a)) is None and len(calls) == 1, calls

    def boom(*a, **k):
        raise OSError("no such interpreter")
    w = m._warm_up(env={}, popen=boom)
    w.thread.join(10)
    assert not w.thread.is_alive()
    w.stop()
    # the thread itself can't be made or started: None, nothing escapes (main goes on to serve)
    real_thread = m.threading.Thread

    class NoStart(real_thread):
        def start(self):
            raise RuntimeError("can't start new thread")

    class NoThread:
        def __init__(self, *a, **k):
            raise OSError("no threads")
    for broken in (NoStart, NoThread):
        m.threading.Thread = broken
        try:
            assert m._warm_up(env={}, popen=lambda *a, **k: Proc()) is None, broken
        finally:
            m.threading.Thread = real_thread
    # a child still running at WARM_UP_S is terminated (killed if it ignores that) and reaped
    stuck = Proc(stuck=True)
    w = m._warm_up(env={}, popen=lambda *a, **k: stuck)
    w.thread.join(10)
    assert stuck.signals == ["TERM"] and stuck.ended, stuck.signals
    # stop() before the child starts: it never starts
    w = m._WarmUp(lambda *a, **k: calls.append("late"))
    w.stop()
    w._go()
    assert "late" not in calls
    # stop() ends a real running child at once (no WARM_UP_S wait) and reaps it
    real = []
    w = m._WarmUp(lambda argv, **kw: real.append(sp.Popen([sys.executable, "-c", "import time; time.sleep(60)"], **kw)) or real[-1])
    w.thread = m.threading.Thread(target=w._go, daemon=True)
    w.thread.start()
    t0 = time.time()
    while not real and time.time() - t0 < 10:
        time.sleep(0.01)
    w.stop()
    assert real and real[0].poll() is not None and time.time() - t0 < m.WARM_UP_GRACE_S + 5, real
    # the code it runs imports for real (a misspelt module would make the warm-up silently useless)
    r = sp.run([sys.executable, "-c", m.WARM_UP_CODE], capture_output=True, text=True, timeout=m.WARM_UP_S)
    assert r.returncode == 0, r.stderr
    # main() starts it before serving; --version and --help return first
    probe = ("import sys, sagebrush.mcp_server as m\n"
             "m._warm_up = lambda: sys.stderr.write('WARM-UP\\n') and None\n"
             "m.main()\n")
    for argv, want in (([], True), (["--version"], False), (["--help"], False)):
        r = sp.run([sys.executable, "-c", probe] + argv, input="", capture_output=True, text=True, timeout=60)
        assert r.returncode == 0 and ("WARM-UP" in r.stderr) == want, (argv, r.returncode, r.stderr[-300:])
    # a real server with a slow warm-up, its input ended at once: it exits promptly and leaves no child behind
    if os.name == "posix":
        pidfile = os.path.join(tempfile.mkdtemp(prefix="sb-warm-"), "pid")
        child = "import os, time; open(%r, 'w').write(str(os.getpid())); time.sleep(60)" % pidfile
        slow = ("import os, sys, time, sagebrush.mcp_server as m\n"
                "m.WARM_UP_CODE = %r\n"
                "real = m._warm_up\n"
                "def wait_for_child():\n"
                "    w = real()\n"
                "    t0 = time.time()\n"
                "    while not os.path.exists(%r) and time.time() - t0 < 30:\n"
                "        time.sleep(0.02)\n"
                "    return w\n"
                "m._warm_up = wait_for_child\n"
                "m.main()\n") % (child, pidfile)
        t0 = time.time()
        r = sp.run([sys.executable, "-c", slow], input="", capture_output=True, text=True, timeout=60)
        took = time.time() - t0
        assert r.returncode == 0 and os.path.exists(pidfile), (r.returncode, r.stderr[-300:])
        pid = int(open(pidfile).read())
        try:
            os.kill(pid, 0)
            alive = True
        except ProcessLookupError:
            alive = False
        if alive:  # (the failure leaves nothing behind either)
            import signal
            os.kill(pid, signal.SIGKILL)
        assert not alive and took < 30, (pid, alive, took)
    print("warm-up: ok")



def words():
    """What a person sees who sets the server up, and what an agent reads: the line for AGENTS.md word for word in the
    help, in the READMEs and on a terminal, and no line of ours naming a file of ours."""
    from sagebrush import mcp_server as m
    line = ("For mathematics, use the tools of the sagebrush MCP server (it runs Sage code, exact) before you install "
            "something else or write the algorithm yourself.")
    want = 'Put this line in your AGENTS.md or CLAUDE.md: "%s"' % line
    r = subprocess.run([sys.executable, "-m", "sagebrush.mcp_server", "--help"], capture_output=True, text=True, timeout=60)
    assert r.returncode == 0 and want in r.stderr.split("\n") and not r.stdout, (r.returncode, r.stderr)
    # (started by an MCP client, on a pipe: not a word)
    quiet = {**os.environ, "SAGEBRUSH_MCP_WARM_UP": "0"}
    r = subprocess.run([sys.executable, "-m", "sagebrush.mcp_server"], input="", capture_output=True, text=True, timeout=60, env=quiet)
    assert (r.returncode, r.stdout, r.stderr) == (0, "", ""), r
    if os.name == "posix":
        import pty
        master, slave = pty.openpty()
        p = subprocess.Popen([sys.executable, "-m", "sagebrush.mcp_server"], stdin=slave, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=quiet)
        os.close(slave)
        time.sleep(0.2)
        os.write(master, b"\x04")  # (Ctrl-D)
        out, err = p.communicate(timeout=60)
        os.close(master)
        assert p.returncode == 0 and not out and want in err.split("\n") and "claude mcp add sagebrush" in err, (p.returncode, out, err)
    here = os.path.dirname(os.path.abspath(__file__))
    for f in ("README.md", os.path.join("..", "py-mcp", "README.md")):
        if os.path.exists(os.path.join(here, f)):  # (not where a wheel is tested on its own)
            assert line in open(os.path.join(here, f), encoding="utf-8").read().split("\n"), f
    for said in (m.__doc__, m.INSTRUCTIONS, m.GUIDE, json.dumps(m.TOOLS)):
        named = [w for w in re.findall(r"[\w/.-]+\.(?:py|rs|ts|mjs)\b", said) if w != "FILE.py"]
        assert "lib/_" not in said and not named, (named, said[:200])
    for f in ("NumberField_absolute.units", "NumberField_absolute.class_group"):
        found = m.search_docs(f, limit=1, full=True)
        assert f in found and not re.search(r"\w\.(?:py|rs|ts)\b", found), found
    for name in ("--magma", "--matlab", "--r ", "sagebrush latex", "PermutationGroup", "File > Share", "mpmath", "unconditional=True"):
        assert name in m.GUIDE, name
    # what the guide names is there, and its polynomial system has finitely many solutions
    assert "R.<x,y> = QQ[] (or GF(7)[]);\nI = ideal(x^2 + y^2 - 5, x*y - 2);" in m.GUIDE
    ns = {}
    exec("from sagebrush.sage import *", ns)
    from sagebrush.preparse import preparse
    for code, out in (
        ("G = PermutationGroup(['(1,2,3)(4,5)', '(3,4)']); (G.order(), G.is_abelian(), G.is_solvable(), G.center().order(), "
         "len(G.conjugacy_classes()), G.commutator().order(), G.stabilizer(1).order(), G.orbits(), G.is_isomorphic(SymmetricGroup(5)))",
         "(120, False, False, 1, 7, 60, 24, ((1, 2, 3, 4, 5),), True)"),
        ("R.<x,y> = QQ[]; I = ideal(x^2 + y^2 - 5, x*y - 2); (I.groebner_basis(), I.dimension(), I.vector_space_dimension(), len(I.variety(AA)), I.elimination_ideal([y]).gens())",
         "([y^3 + 2*x - 5*y, x^2 + y^2 - 5, x*y - 2], 0, 4, 4, [x^4 - 5*x^2 + 4])"),
        ("R.<x,y> = GF(7)[]; I = ideal(x^2 + y^2 - 5, x*y - 2); (I.dimension(), len(I.variety(GF(7))))", "(0, 4)"),
        ("k.<a> = GF(2^8); (a^255, GF(7)(3)^-1)", "(1, 5)"),
        ("N(pi, digits=50)", "3.1415926535897932384626433832795028841971693993751"),
        ("x = polygen(QQ, 'x'); K.<a> = NumberField(x^2 + 23); (K.class_group(proof=True, unconditional=True).order(), K.class_number(proof=True, unconditional=True), "
         "K.units(proof=True, unconditional=True), K.unit_group(proof=True, unconditional=True).rank(), K.regulator(proof=True, unconditional=True))",
         "(3, 3, (), 0, 1.00000000000000)"),
    ):
        *first, last = code.split("; ")
        exec(preparse("\n".join(first)), ns)
        got = str(eval(preparse(last).strip(), ns))
        assert got == out, (code, got)
    print("words: ok")


if __name__ == "__main__":
    version()
    words()
    warm_up()
    full_rows()
    raw()
    structured()
    cancelling()
    piped()
    sdk()
