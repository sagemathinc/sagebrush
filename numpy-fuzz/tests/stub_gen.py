"""Small C1-C3 fixture. No engine dependencies."""
import argparse
import json
from pathlib import Path

OPS = ["order", "write", "add", "fmod", "crash", "sin", "matmul", "fatal", "timeout"]


def generate(seed, index):
    op = OPS[index % len(OPS)]
    stmts = [{"id": 0, "op": op, "deps": [], "target": "a",
              "writes": ["a"] if op == "write" else [], "tags": [], "node": {"n": 2}}]
    return {"version": 1, "id": f"{seed}-{index}", "seed": seed, "index": index,
            "stmts": stmts, "final": ["a"]}


def render(ast, standalone=False):
    if standalone:
        return "print('NPFUZZ-OBS " + ast["id"] + " ' + " + repr(dump_ast(observation(ast))) + ")\n"
    return "# " + dump_ast(ast) + "\n"


def dump_ast(ast):
    return json.dumps(ast, sort_keys=True, separators=(",", ":"))


load_ast = json.loads


def ast_ops(ast):
    return sorted({s["op"] for s in ast["stmts"]})


def ast_tags(ast):
    return sorted({tag for s in ast["stmts"] for tag in s["tags"]})


def stmt_info(ast):
    return {s["id"]: dict(op=s["op"], target=s["target"], writes=s["writes"],
                          tolerance_op=s["op"] if s["op"] in ("sin", "power") else None)
            for s in ast["stmts"]}


def shrink_candidates(ast, step):
    if step == 5:
        for i in range(ast["stmts"][0]["node"]["n"]):
            smaller = load_ast(dump_ast(ast))
            smaller["stmts"][0]["node"]["n"] = i
            yield smaller


def observation(ast):
    enc = {"t": "ndarray", "dtype": "int64", "shape": [2], "bits": [2, 9]}
    if ast_ops(ast) == ["sin"]:
        enc = {"t": "numpy.float64", "v": "0x1.0000000000000p+0"}
    return {"id": ast["id"], "stmts": {"0": {"status": "ok", "result": enc, "warnings": []}},
            "final": {"vars": {"a": dict(enc)}, "alias": {}}, "observer_errors": []}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--registry", action="store_true")
    parser.add_argument("--seed", type=int)
    parser.add_argument("--count", type=int)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    if args.registry:
        entries = {op: {"name": op} for op in OPS}
        entries["fmod"]["catalog"] = {"absent": "numpy.fmod"}
        print(dump_ast(entries))
    else:
        for i in range(args.count):
            a = generate(args.seed, i)
            prefix = args.out / a["id"]
            prefix.with_suffix(".py").write_text(render(a))
            prefix.with_suffix(".ast.json").write_text(dump_ast(a))
            prefix.with_suffix(".ops.json").write_text(dump_ast(
                {"id": a["id"], "ops": ast_ops(a), "tags": ast_tags(a)}))
