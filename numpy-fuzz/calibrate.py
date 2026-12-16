"""Measure the maximum observed dispatch distance, including matching fields."""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from compare import flatten, tolerance_op, ulps
from fz_cases import valid
from fz_common import (BASELINE, ORACLE, Batch, engine_args, expired, generate, generator_args,
                       load_gen, provenance, write)


def measure(info, a, b, maxima):
    left, right = flatten(a), flatten(b)
    for p, dtype in left[1].items():
        op = tolerance_op(info, p)
        if not op or right[1].get(p) != dtype:
            continue
        value = ulps(left[0][p], right[0][p], dtype, p)
        row = maxima.setdefault(op, {}).setdefault(dtype, {"max_ulps": 0, "class_changes": 0})
        if value is None:
            row["class_changes"] += 1
        else:
            row["max_ulps"] = max(value, row["max_ulps"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    generator_args(parser)
    engine_args(parser)
    args = parser.parse_args()
    pins = [provenance(args, env) for env in (ORACLE, BASELINE)]
    gen = load_gen(args.gen_module)
    paths, _ = generate(args)
    batch = Batch(args, {"numpy": [args.numpy_python]})
    maxima = {}
    for i in range(0, len(paths), 64):
        chunk = paths[i:i + 64]
        if expired(args):
            raise SystemExit("calibration deadline exceeded")
        runs = []
        for env in (ORACLE, BASELINE):
            states, canaries = batch.execute("numpy", chunk, env)
            if None in canaries or canaries[0] != canaries[1]:
                raise SystemExit("invalid calibration canaries")
            runs.append(states)
        for path in chunk:
            a, b = [states[path.stem] for states in runs]
            if not valid(a) or not valid(b):
                raise SystemExit(f"invalid calibration observation for {path.stem}")
            ast = gen.load_ast(path.with_suffix(".ast.json").read_text())
            measure(gen.stmt_info(ast), a["observation"], b["observation"], maxima)
    write(args.out / "calibration-provenance.json", pins)
    write(args.out / "calibration.json", maxima)
    print(json.dumps(maxima, sort_keys=True, indent=2))


if __name__ == "__main__":
    main()
