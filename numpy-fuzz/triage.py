"""Replay field explanations and prepare local, deduplicated issue drafts."""
import argparse
from collections import Counter
import json
import os
from pathlib import Path
import statistics
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import compare
from fz_common import generator, lines, load_gen, read, write


def block(lang, content):
    if not isinstance(content, str):
        content = json.dumps(content, sort_keys=True, indent=2)
    fence = chr(96) * 3
    while fence in content:
        fence += chr(96)
    return f"{fence}{lang}\n{content.rstrip()}\n{fence}\n"


def issue(record, state, source, provenance):
    title = f"[fuzz-numpy] {state['class']} in {state['op']} ({state['first']['path']})"
    text = [f"# {title}", f"Labels `fuzz-numpy` and `{state['priority']}`",
            f"Class **{state['class']}** · seed {record['seed']} · program {record['id']}",
            "## First difference", block("json", state["first"]),
            "## Standalone program", block("python", source)]
    if state.get("order"):
        text.extend(["## Reproduction requires the recorded batch orders", block("json", state["order"])])
    batch_only = record["engines"][record["master"]].get("batch_only")
    if batch_only:
        text.extend(["## Fails only after these programs in one process (confirmed by a re-run)",
                     block("json", batch_only)])
    for name in ("numpy", record["master"]):
        engine = record["engines"][name]
        text.extend([f"## {name} ({engine['status']})", block("json", engine["observation"])])
    text.extend(["## Sagebrush commits", block("json", provenance["sagebrush_commits"]),
                 "## Provenance", block("json", provenance)])
    return "\n\n".join(text)


def reclassify(gen, ast, record, known, rules, absent, defaults, explained=()):
    """explained: (class, operation) pairs a known reduced reproducer accounts for.

    The filter drops every difference of an explained (class, operation) pair, not only the
    one the reproducer was shrunk for: two independent bugs of the same class in the same
    operation in one program are counted once.
    """
    state = record["engines"][record["master"]]
    n = record["engines"]["numpy"]["observation"]
    s = compare.evidence(state["observation"], state)
    info = gen.stmt_info(ast)
    diffs, gaps = compare.differences(info, n, s, absent)
    diffs = [d for d in diffs if (d["class"], compare.operation(info, d["path"])) not in explained]
    # Only reuse evidence obtained on the oracle side under the same rule.
    noise = {p: k for p, k in state["noise_fields"].items()
             if k in rules and rules[k] == defaults.get(k)}
    return dict(status=state["status"], order=state.get("order"),
                **compare.classify(info, gen.ast_ops(ast), gen.ast_tags(ast),
                                   diffs, gaps, known, noise, s))


def spikes(history, counts):
    if len(history) < 7:
        return []
    return [rule for rule, count in counts.items()
            if count > 3 * statistics.median(h.get(rule, 0) for h in history[-7:])]


def report(args):
    out = args.out
    gen = load_gen(args.gen_module)
    known, rules = read(args.known), read(args.noise)
    provenance = read(out / "provenance.json")
    defaults = provenance["noise_rules"]
    registry = read(out / "registry.json")
    absent = compare.absent_names(registry)
    index = out / "shrunk" / "index.jsonl"
    shrunk = {r["id"]: r for r in lines(index)} if index.exists() else {}
    issues = out / "issues"
    issues.mkdir(exist_ok=True)
    signatures, seen, drift, drawn = {}, Counter(), set(), set()
    counts, refusals = Counter(dict.fromkeys(rules, 0)), Counter()
    programs = blockers = 0
    classes = Counter()
    waiting = Counter()
    gate = []
    for original in lines(out / "results.jsonl"):
        programs += 1
        key = original["id"]
        drawn.update(original["ops"])
        for kind, paths in original.get("gate", {}).items():
            if paths:
                items = [f"{k} {v}" for k, v in paths.items()] if kind == "noise" else paths
                gate.append(f"- {key} {kind} " + ", ".join(items))
        if "excluded" in original:
            continue
        raw = gen.load_ast((out / "programs" / f"{key}.ast.json").read_text())
        state = reclassify(gen, raw, original, known, rules, absent, defaults)
        refusals.update(f"{gap['op']}/{gap['dtype']}" for gap in state["refusals"])
        seen.update(state["known"])
        drift.update(state["drift"])
        counts.update(state["noise"])
        if state["class"] not in compare.PRIORITY:
            continue
        record, ast = original, raw
        if key not in shrunk:
            # Not shrunk tonight: an un-shrunk signature carries the whole program's op set, so it
            # would be unique per program. Group by class and first operation; it waits (§5).
            waiting[(state["class"], state["op"])] += 1
            continue
        if key in shrunk:
            candidate = shrunk[key]
            small = gen.load_ast((out / "shrunk" / f"{key}.ast.json").read_text())
            after = reclassify(gen, small, candidate, known, rules, absent, defaults)
            drift.update(after["drift"])
            if after["class"] in ("known", "noise"):
                seen.update(after["known"])
                counts.update(after["noise"])
                # The reduced reproducer accounts only for the difference it was shrunk for
                # (its class and operation). Independent differences stay, unshrunk.
                rest = reclassify(gen, raw, original, known, rules, absent, defaults,
                                  explained={(state["class"], state["op"])})
                if rest["class"] in compare.PRIORITY:
                    waiting[(rest["class"], rest["op"])] += 1
                continue
            if (after["class"], after.get("op")) == (state["class"], state["op"]):
                record, ast, state = candidate, small, after
        sig = state["signature"]
        if sig in signatures:
            signatures[sig]["programs"].append(key)
            continue
        signatures[sig] = {"class": state["class"], "priority": state["priority"],
                           "first": state["first"], "programs": [key], "shrunk": record is not original}
        blockers += int(state["priority"] == "blocker")
        classes[state["class"]] += 1
        source = gen.render(ast, standalone=True)
        (issues / f"{sig}.md").write_text(issue(record, state, source, provenance))
    for path in issues.glob("*.md"):
        if len(path.stem) == 40 and path.stem not in signatures:
            path.unlink()
    write(out / "signatures.json", signatures)
    write(out / "noise-counts.json", counts)
    history = [read(path) for path in args.history]
    jumps = spikes(history, counts)
    never = ", ".join(sorted(set(registry) - drawn)) or "none"
    top = ", ".join(f"{gap} {n}" for gap, n in refusals.most_common(3)) or "none"
    kinds = ", ".join(f"{k} {classes[k]}" for k in compare.PRIORITY)
    noise = ", ".join(f"{k} {v}" for k, v in counts.items())
    summary = (f"{programs} programs | {blockers} blockers | new {kinds} "
               f"| unshrunk {waiting.total()} | known {seen.total()} "
               f"| noise {counts.total()} ({noise}) | never drawn {never} "
               f"| top refusals {top} | ${args.cost:.4f}")
    (out / "summary.txt").write_text(summary + "\n")
    body = ["# NumPy differential run", summary, "", "## New signatures"]
    for sig, item in signatures.items():
        body.append(f"- [{sig}](issues/{sig}.md) {item['priority']} {item['class']} "
                    f"({len(item['programs'])} programs, {'shrunk' if item['shrunk'] else 'unshrunk'})")
    body.extend(["", "## Not shrunk tonight (class, first operation)",
                 *[f"- {k} {op} {v}" for (k, op), v in waiting.most_common()],
                 "", "## Field gate", *(gate or ["No changes recorded."]), "",
                 "## Known observations", *[f"- {k} seen again {v}" for k, v in seen.items()],
                 "", "## Drift", *[f"- {k} changed" for k in sorted(drift)],
                 *[f"- {k} unseen" for k in sorted(known.keys() - seen.keys() - drift)],
                 "", "## Noise by rule", *[f"- {k} {v}" for k, v in counts.items()],
                 *[f"- {k} exceeds three times its seven-night median" for k in jumps],
                 "", "## Refusals", *[f"- {k} {v}" for k, v in refusals.most_common()],
                 "", "## Run statistics", block("json", read(out / "run-stats.json"))])
    (out / "report.md").write_text("\n".join(body))
    print(summary)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    generator(parser)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--known", type=Path, default=compare.ROOT / "KNOWN.json")
    parser.add_argument("--noise", type=Path, default=compare.ROOT / "noise.json")
    parser.add_argument("--cost", type=float, default=0)
    parser.add_argument("--history", type=Path, action="append", default=[],
                        help="Earlier noise-counts.json, oldest first (repeat for seven nights)")
    report(parser.parse_args())


if __name__ == "__main__":
    main()
