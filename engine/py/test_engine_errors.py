"""The engine's error replies in the CPython package (rank-3 plan r3,
section 3.5): a failed proved invariant of the factoring engine comes back as
{"error": ..., "internal": true} and is raised as RuntimeError, never as the
ValueError of a resource limit or a user error.

- a reply flagged internal: RuntimeError, with the engine's message;
- the same message without the flag, and an ordinary error: ValueError;
- a real resource refusal (factor with work = 1): ValueError, "resource
  limit exceeded", and the reply has no "internal" field;
- the memory ledger's refusal ({"memory": ...}, no "ok" or "error"): the
  memory guards' SagebrushMemoryError, a MemoryError, from call() and from
  the GF(p) echelon transport, which read r["ok"] and raised KeyError before:
  stubbed, and for real under a stand-in total whose cgroup row is nearly
  full (factor_integer of a 1128-bit n, the CI runner's case: its parse is
  refused), the same call answering ValueError again with the real total.

    python engine/py/test_engine_errors.py
"""
import json
import os
import tempfile
import time

import sagebrush
import sagebrush.sage  # noqa: F401  (the Sage layer's names: _memguard, _sage_ffmat)
from sagebrush import _engine
import _memguard
import _sage_ffmat

INTERNAL = "factor: internal error (x divides the residual after the pre-pass in small-subset pre-pass); please report it; not factored"


def raised(reply):
    real = _engine._native.call
    _engine._native.call = lambda req: json.dumps(reply)
    try:
        _engine.call("factor", f=["-1", "0", "1"])
    except Exception as e:  # noqa: BLE001 (the type is what is tested)
        return type(e), str(e)
    finally:
        _engine._native.call = real
    return None, None


def main():
    assert raised({"error": INTERNAL, "internal": True}) == (RuntimeError, INTERNAL)
    assert raised({"error": INTERNAL}) == (ValueError, INTERNAL)
    assert raised({"error": "factor of the zero polynomial"}) == (ValueError, "factor of the zero polynomial")
    # a real refusal from the engine: a resource limit, not flagged
    r = json.loads(_engine._native.call(json.dumps({"fn": "factor", "f": ["1", "1", "0", "0", "1"], "work": 1})))
    assert "resource limit exceeded" in r["error"] and "internal" not in r, r
    try:
        _engine.call("factor", f=["1", "1", "0", "0", "1"], work=1)
        raise AssertionError("no refusal")
    except ValueError as e:
        assert "resource limit exceeded" in str(e), e
    memory_refusals()
    print("engine errors: ok")


MEMORY = {"what": "a JSON request's parsed form", "row": "native", "need": 1445, "allowance": 3758096384, "live": 1674625024,
          "outstanding": 0, "total": 15032385536, "status": "observed", "joint": True, "retired": 0}
BIG = str((2**521 - 1) * (2**607 - 1))


def memory_refusals():
    # stubbed: call() and the echelon transport (each read r["ok"]: KeyError)
    kind, text = raised({"memory": MEMORY})
    assert kind is _memguard.SagebrushMemoryError and issubclass(kind, MemoryError), (kind, text)
    real = _engine._native.call
    _engine._native.call = lambda req: json.dumps({"memory": MEMORY})
    try:
        _sage_ffmat._engine_echelon_transport([[1, 2], [3, 4]], 2, 7, False)
        raise AssertionError("no refusal")
    except _memguard.SagebrushMemoryError as e:
        assert e.need_bytes == 1445 and e.record["joint"] is True, e.record
    finally:
        _engine._native.call = real
    # for real: a 1 GiB joint total whose cgroup usage file says 900 MB is used, past phi (live + x) <= allowance
    # (21/8 of 900 MB > 256 MiB) for any x; the ledger asks again when its total is 100 ms old
    source = sagebrush._capacity_total
    with tempfile.TemporaryDirectory() as d:
        usage = os.path.join(d, "memory.current")
        with open(usage, "w") as f:
            f.write("900000000\n")
        sagebrush._capacity_total = lambda: (1 << 30, 0, True, [("cgroup", usage, 1 << 30)])
        time.sleep(0.15)
        try:
            _engine.call("factor_integer", n=BIG)
            raise AssertionError("no memory refusal under the stand-in total")
        except _memguard.SagebrushMemoryError as e:
            assert e.record["joint"] is True and e.record["total"] == 1 << 30, e.record
        finally:
            sagebrush._capacity_total = source
            time.sleep(0.15)
    try:
        _engine.call("factor_integer", n=BIG)
        raise AssertionError("factored a 1128-bit composite")
    except ValueError as e:
        assert "1024 bits" in str(e), e


if __name__ == "__main__":
    main()
