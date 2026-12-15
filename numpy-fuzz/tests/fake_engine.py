"""C4 engine. Use as --observer for the faithful side or pass a mode first."""
import os
from pathlib import Path
import sys
import time

from stub_gen import ast_ops, dump_ast, load_ast, observation


START = {}


def begin(key):
    START[key] = time.monotonic()
    print("NPFUZZ-BEGIN", key, flush=True)


def emit(key, obs):
    print("NPFUZZ-OBS", key, dump_ast(obs))
    print("NPFUZZ-TIME", key, "%.6f" % (time.monotonic() - START[key]))
    print("NPFUZZ-END", key, flush=True)


mode = sys.argv[1]
begin("canary-start")
emit("canary-start", {"id": "canary-start", "leak": False})
for i, line in enumerate(Path(sys.argv[-1]).read_text().splitlines()):
    path = Path(line)
    key = path.stem
    begin(key)
    ast = load_ast(path.read_text()[2:])
    obs = observation(ast)
    st = obs["stmts"]["0"]
    op = ast_ops(ast)[0]
    if mode == "batchonly" and i == 1:
        sys.exit(1)  # the second program of every batch, in any order; never alone
    if mode == "slow" and key.endswith("-1"):
        time.sleep(0.8)
    if mode == "transient" and i:
        obs["observer_errors"] = ["transient restore failure"]
    if mode == "buggy":
        if op == "crash":
            sys.exit(1)
        if op == "fatal":
            obs["fatal"] = {"type": "RuntimeError", "msg": "fatal", "mro": ["RuntimeError"]}
        if op == "timeout":
            # Simulate an incomplete batch followed by a hung isolated process.
            if len(Path(sys.argv[-1]).read_text().splitlines()) > 1:
                sys.exit(1)
            time.sleep(10)
        if op == "write":
            obs["final"]["vars"]["a"]["bits"] = [2, 3]
        if op == "add" or (op == "order" and i) or op == "matmul":
            st["result"]["bits"] = [2, 4]
        if op == "fmod":
            exc = {"type": "AttributeError", "mro": ["AttributeError", "Exception"],
                   "msg": "module 'numpy' has no attribute 'fmod'"}
            obs["stmts"]["0"] = {"status": "error", "exc": exc}
            obs["final"]["vars"] = {}
    if mode == "--batch" and os.getenv("FUZZ_TEST_UNSTABLE") and op == "order" and i:
        st["result"]["bits"] = [2, 0]
    if op == "sin" and "X86_V3" in os.getenv("NPY_DISABLE_CPU_FEATURES", ""):
        st["result"]["v"] = "0x1.0000000000003p+0"
    if op == "matmul" and os.getenv("OPENBLAS_CORETYPE") == "Sandybridge":
        st["result"]["bits"] = [2, 4]
    emit(key, obs)
begin("canary-end")
emit("canary-end", {"id": "canary-end", "leak": mode == "leak"})
