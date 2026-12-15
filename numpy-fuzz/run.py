"""Generate, batch and classify the seeded NumPy differential corpus."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import os
import random
import sys
import time
from collections import Counter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fz_common import (Batch, commands, engine_args, expired, generate, generator_args,
                       load_gen, provenance, write)
from fz_cases import Cases, mark_order


def shuffle(batch, paths, original, shuffled):
    """Reproduce order changes in fresh processes with both neighbour sequences."""
    changed = {}
    replay = batch.collect(shuffled)
    if not replay:
        return changed
    for name in batch.commands:
        keys = [p.stem for p in paths if original[name][p.stem] != replay[name][p.stem]]
        if not keys:
            continue
        if name == "numpy":
            changed.update(dict.fromkeys(keys, "NumPy order dependence"))
            continue
        before = batch.execute(name, paths)
        after = batch.execute(name, shuffled)
        if not before or not after:
            break
        for key in keys:
            a, b = original[name][key], replay[name][key]
            if a == before[0][key] and b == after[0][key]:
                mark_order(a, b, [p.stem for p in paths], [p.stem for p in shuffled])
    return changed


def run_batch(args, cmds, cases, paths, shuffled):
    batch = Batch(args, cmds)
    records = []
    states = batch.collect(paths)
    if states is None:
        return batch, records, False
    excluded = shuffle(batch, paths, states, shuffled) if shuffled else {}
    for p in paths:
        ast = cases.gen.load_ast(p.with_suffix(".ast.json").read_text())
        record = cases.evaluate(batch, p, ast, {k: v[p.stem] for k, v in states.items()},
                                excluded.get(p.stem))
        if record:
            records.append(record)
    return batch, records, bool(shuffled)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    generator_args(parser)
    engine_args(parser)
    parser.add_argument("--sagebrush", action="append", required=True)
    parser.add_argument("--sagebrush-commit", action="append", default=[])
    parser.add_argument("--batch-size", type=int, default=64)
    parser.add_argument("--shuffle-frac", type=float, default=.05)
    parser.add_argument("--no-provenance-check", action="store_true")
    args = parser.parse_args()
    if args.batch_size < 1 or not 0 <= args.shuffle_frac <= 1 or args.count < 0:
        parser.error("invalid batch size, shuffle fraction or count")
    start = time.monotonic()
    cmds = commands(args)
    prov = provenance(args)
    args.out.mkdir(parents=True, exist_ok=True)
    write(args.out / "provenance.json", prov)
    paths, registry = generate(args)
    write(args.out / "registry.json", registry)
    cases = Cases(load_gen(args.gen_module), registry, prov)
    chunks = [paths[i:i + args.batch_size] for i in range(0, len(paths), args.batch_size)]
    rng = random.Random(f"npfuzz-shuffle:{args.seed}")
    chosen = rng.sample(range(len(chunks)), round(args.shuffle_frac * len(chunks)))
    orders = {}
    for i in chosen:
        if len(chunks[i]) > 1:
            order = chunks[i].copy()
            rng.shuffle(order)
            if order == chunks[i]:
                order.reverse()
            orders[i] = order
    stats = dict(programs=0, batches=0, isolated_reruns=0, batch_confirmations=0, shuffle_batches=0,
                 canary_leaks=[], generator_bugs=[], truncated=False)
    seconds = Counter(dict.fromkeys(cmds, 0.))
    mismatch = set()
    # Bound pending observations as well as workers and preserve generation order.
    with (ThreadPoolExecutor(args.j) as pool, (args.out / "results.jsonl").open("w") as f):
        pending = {}
        for i in range(len(chunks)):
            while len(pending) < args.j and i + len(pending) < len(chunks):
                k = i + len(pending)
                if expired(args):
                    stats["truncated"] = True
                    break
                pending[k] = pool.submit(run_batch, args, cmds, cases, chunks[k], orders.get(k))
            if i not in pending:
                break
            batch, records, shuffled = pending.pop(i).result()
            seconds.update(batch.seconds)
            stats["batches"] += 1
            stats["shuffle_batches"] += int(shuffled)
            stats["isolated_reruns"] += batch.isolated
            stats["batch_confirmations"] += batch.confirmations
            stats["canary_leaks"].extend(batch.leaks)
            mismatch.update(batch.canary_mismatch)
            stats["truncated"] |= batch.truncated
            for record in records:
                if "excluded" in record:
                    stats["generator_bugs"].append({"id": record["id"], "reason": record["excluded"]})
                stats["programs"] += 1
                f.write(json.dumps(record, separators=(",", ":")) + "\n")
            f.flush()
    stats.update(seconds=time.monotonic() - start, per_engine_seconds=dict(seconds),
                 canary_differs_from_numpy=sorted(mismatch))
    write(args.out / "run-stats.json", stats)


if __name__ == "__main__":
    main()
