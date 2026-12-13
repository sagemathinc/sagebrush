"""Classify Rill differences, group minimized cases and write offline drafts."""
import argparse
import hashlib
import json
import re
from collections import Counter
from itertools import zip_longest
from pathlib import Path

from gen import REGISTRY

BUGS = ("Crash", "Data loss", "Silent wrong", "Error vs value")
REFUSAL = re.compile(r"^Error: Sagebrush's R doesn't support (.+) yet$|"
                     r'could not find function "([^"]+)" \(R has it: not implemented in Sagebrush yet\)$|'
                     r"object '([^']+)' not found \(R has it: not implemented in Sagebrush yet\)$", re.M)
INTERNAL = re.compile(r"Traceback \(most recent call last\)|internal error|internalerror|fatal error", re.I)


def normalize(text):
    # Rscript's wrapper and deparsed call stack are not condition text.
    text = re.sub(r"^(?:Execution halted|Calls: .*)\n?", "", text, flags=re.M)
    text = re.sub(r"^(Error|Warning) in .*?\s+: *(?:\n  )?", r"\1: ", text, flags=re.M)
    text = re.sub(r"^(\d+: )?In .*?\s+: *(?:\n  )?", r"\1Warning: ", text, flags=re.M)
    return text


def crashed(out):
    return (out["timeout"] or out["status"] not in (0, 1)
            or INTERNAL.search(out["stderr"] + "\n" + out["stdout"]))


def classify(ref, out):
    if ref and crashed(ref):
        return "Oracle failure"
    if crashed(out):
        return "Crash"
    if ref is None:
        return "Unchecked"
    if out["status"] and REFUSAL.search(out["stderr"]):
        return "Refusal"
    if ref["files"] != out["files"] or (ref["listing"] != out["listing"] and ref["status"] == out["status"]):
        return "Data loss"
    if bool(ref["status"]) != bool(out["status"]):
        return "Error vs value"
    if not ref["status"] and ref["stdout"] != out["stdout"]:
        return "Silent wrong"
    if (ref["normalized"] != out["normalized"] or ref["status"] != out["status"]
            or ref["stdout"] != out["stdout"]):
        return "Error text"
    return "Match"


def action(cls, ref):
    if ref is None:
        return "count"
    if cls == "Error text" or (cls == "Error vs value" and ref["status"]):
        return "backlog"
    return "bug" if cls in BUGS else "count"


def first_difference(ref, out, cls):
    fields = ["files", "listing"] if cls == "Data loss" else ["stdout", "normalized", "status", "timeout"]
    for field in fields:
        def lines(side):
            value = side[field]
            if isinstance(value, dict):
                return [f"{k} {v}" for k, v in sorted(value.items())]
            return str(value).splitlines(keepends=True)
        for left, right in zip_longest(lines(ref), lines(out)):
            if left != right:
                return re.sub(r"\d+", "#", f"{field} {left!r} -> {right!r}")
    return ""


def signature(cls, ops, ref, out):
    key = [cls, sorted(set(ops)), first_difference(ref, out, cls)]
    return hashlib.sha1(json.dumps(key, ensure_ascii=False).encode()).hexdigest()


def refusal_op(ops, text):
    # Attribute only named capabilities. Don't count every unrelated operation
    # that happened to occur before (or after) a refusal.
    match = REFUSAL.search(text)
    if match[2] or match[3]:
        return match[2] or match[3]
    reason = match[1]
    for name in sorted(set(ops), key=lambda s: (-len(s), s)):
        if name[0].isalpha() and re.search(r"(?<![\w.])" + re.escape(name) + r"(?![\w.])", reason):
            return name
    return "unattributed"


def draft(row, engine, cls, sig, seeds):
    ref, out = row["reference"], row["engines"][engine]
    names = ", ".join(sorted(set(row["ops"])))
    lines = [f"# Rill {cls} in {names or 'empty program'}", "",
             f"Labels `fuzz-r`, `{cls}`", "", f"Signature `{sig}` · {engine} · seed {row['seed']}",
             f"Seen {len(seeds)} time(s) across seeds {', '.join(map(str, sorted(set(seeds))))}",
             "", "## Program", "", "```r", row["source"].rstrip(), "```"]
    for name, side in [("R 4.5.3", ref), ("Rill " + engine, out)]:
        lines.extend(["", "## " + name, "", "```json", json.dumps(
            {k: side[k] for k in ("stdout", "stderr", "status", "timeout", "listing", "files")},
            indent=2, ensure_ascii=False), "```"])
    lines.extend(["", "## Commits and provenance", "", "```json",
                  json.dumps({"commits": row["commits"], "provenance": ref["provenance"],
                              "maps_checked": row["maps_checked"]}, indent=2), "```", ""])
    return "\n".join(lines)


def triage(results, dest, known, cost):
    issues = dest / "issues"
    issues.mkdir(parents=True, exist_ok=True)
    draws, counts, refusals, bugs = Counter(), Counter(), Counter(), Counter()
    timeouts = Counter()
    groups = {}
    programs = regressions = 0
    with results.open() as records:
        for line in records:
            original = json.loads(line)
            programs += 1
            draws.update(original["ops"])
            diffs = original["diff"]
            if diffs.get("master") == "Match" and diffs.get("track") not in (None, "Match"):
                regressions += 1
            for name, cls in diffs.items():
                counts[name, cls] += 1
                if original["engines"][name]["timeout"]:
                    timeouts[name] += 1
                if cls == "Refusal":
                    refusals[name, refusal_op(original["ops"], original["engines"][name]["stderr"])] += 1
                if action(cls, original["reference"]) == "count":
                    continue
                row = original.get("shrunk", {}).get(name, original)
                ref, out = row["reference"], row["engines"][name]
                sig = signature(cls, row["ops"], ref, out)
                groups.setdefault(sig, (row, name, cls, []))[3].append(row["seed"])
    lines = ["# Differential run", "", f"Programs {programs} · master matches and track differs {regressions}",
             "", "## Outcomes", ""]
    lines.extend(f"- {name} · {cls} · {n}" for (name, cls), n in sorted(counts.items()))
    lines.extend(f"- {name} · timeouts · {n}" for name, n in sorted(timeouts.items()))
    lines += ["", "## Signatures", ""]
    for sig, (row, name, cls, seeds) in sorted(groups.items()):
        status = action(cls, row["reference"])
        if sig in known:
            status = "seen again"
        elif status == "bug":
            bugs[cls] += 1
            (issues / f"{sig}.md").write_text(draft(row, name, cls, sig, seeds))
        lines.append(f"- {sig} · {cls} · {status} · {len(seeds)} occurrences · seeds {sorted(set(seeds))}")
    lines += ["", "## Refusals", ""]
    lines.extend(f"- {name} · `{op}` · {n}" for (name, op), n in sorted(refusals.items()))
    lines += ["", "## Draw counts", ""]
    lines.extend(f"- {op['area']} · `{name}` · {draws[name]}" for name, op in REGISTRY.items())
    missing = ", ".join(sorted(set(REGISTRY) - draws.keys())) or "none"
    summary = f"{programs} programs · new bugs " + ", ".join(f"{k} {bugs[k]}" for k in BUGS)
    summary += " · never drawn " + missing
    if cost is not None:
        summary += f" · ${cost:.2f}"
    (dest / "summary.txt").write_text(summary + "\n")
    (dest / "report.md").write_text("\n".join(lines) + "\n")
    print(summary)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("results", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--known", type=Path)
    parser.add_argument("--cost", type=float)
    args = parser.parse_args()
    triage(args.results, args.out, set(json.loads(args.known.read_text())) if args.known else set(), args.cost)
