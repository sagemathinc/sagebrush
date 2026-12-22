"""Greedy, ordered AST delta debugging with a per-case oracle budget."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import heapq
from itertools import islice
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from compare import PRIORITY
from fz_cases import Cases, mark_order
from fz_common import (Batch, commands, engine_args, expired, generator, lines, load_gen, read)


def fixpoint(ast, candidates, evaluate, budget, width=8):
    """evaluate returns (first passing index or None, oracle runs charged)."""
    used = 0
    while used < budget:
        progress = False
        for step in range(1, 7):
            stream = iter(candidates(ast, step))
            while used < budget:
                group = list(islice(stream, min(width, budget - used)))
                if not group:
                    break
                index, cost = evaluate(group, budget - used)
                if not cost:
                    return ast, used
                used += cost
                if index is not None:
                    ast = group[index]
                    progress = True
                    break
        if not progress:
            break
    return ast, used


def replay_order(batch, path, key, engine, order):
    """Substitute one candidate into both original contexts, then confirm afresh."""
    def replay(names):
        paths = [path if name == key else batch.args.out / "programs" / f"{name}.py"
                 for name in names]
        result = batch.execute(engine, paths)
        if result:
            return result[0][path.stem]

    a, b = replay(order["original"]), replay(order["shuffled"])
    if not a or not b or a["status"] != "ok" or b["status"] != "ok" or a == b:
        return None
    if a == replay(order["original"]) and b == replay(order["shuffled"]):
        mark_order(a, b, order["original"], order["shuffled"])
        return a


def predicate(state):
    return state["class"], state.get("op")


def shrink(args, cases, cmds, original):
    gen = cases.gen
    key, master = original["id"], original["master"]
    target = predicate(original["engines"][master])
    pair = {name: cmds[name] for name in ("numpy", master)}
    ast = gen.load_ast((args.out / "programs" / f"{key}.ast.json").read_text())
    best = original

    def evaluate(group, remaining):
        nonlocal best
        if expired(args):
            return None, 0
        batch = Batch(args, pair, remaining)
        with TemporaryDirectory(dir=args.out) as tmp:
            paths = []
            for i, candidate in enumerate(group):
                p = Path(tmp) / f"{key}-trial{i}.py"
                p.write_text(gen.render(dict(candidate, id=p.stem)))
                paths.append(p)
            states = batch.collect(paths)
            if states is not None:
                for i, (p, candidate) in enumerate(zip(paths, group)):
                    engines = {k: v[p.stem] for k, v in states.items()}
                    if order := original["engines"][master].get("order"):
                        engines[master] = replay_order(batch, p, key, master, order)
                        if not engines[master]:
                            continue
                    for state in engines.values():
                        if "id" in state["observation"]:
                            state["observation"]["id"] = key
                    trial = cases.evaluate(batch, p, candidate, engines)
                    if trial and predicate(trial["engines"][master]) == target:
                        best = trial
                        return i, remaining - batch.remaining
        return None, remaining - batch.remaining

    ast, runs = fixpoint(ast, gen.shrink_candidates, evaluate, args.budget)
    prefix = args.out / "shrunk" / key
    prefix.with_suffix(".ast.json").write_text(gen.dump_ast(ast))
    prefix.with_suffix(".py").write_text(gen.render(ast, standalone=True))
    return dict(best, oracle_runs=runs)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    generator(parser)
    engine_args(parser)
    parser.add_argument("--sagebrush", action="append", required=True)
    parser.add_argument("--max-cases", type=int, default=200)
    parser.add_argument("--budget", type=int, default=300)
    args = parser.parse_args()
    out = args.out
    cases = Cases(load_gen(args.gen_module), read(out / "registry.json"), read(out / "provenance.json"))
    cmds = commands(args)
    directory = out / "shrunk"
    directory.mkdir(exist_ok=True)
    scores = {name: i for i, name in enumerate(PRIORITY)}

    def kind(record):
        return record["engines"][record["master"]]["class"]

    queue = heapq.nsmallest(args.max_cases,
                            (r for r in lines(out / "results.jsonl") if kind(r) in scores),
                            key=lambda r: scores[kind(r)])

    def worker(record):
        if not expired(args):
            return shrink(args, cases, cmds, record)

    with ThreadPoolExecutor(args.j) as pool, (directory / "index.jsonl").open("w") as f:
        for result in pool.map(worker, queue):
            if result:
                f.write(json.dumps(result, separators=(",", ":")) + "\n")
                f.flush()


if __name__ == "__main__":
    main()
