"""Classify Rill differences, group minimized cases and write offline drafts."""
import argparse
import hashlib
import json
import re
from collections import Counter
from itertools import zip_longest
from pathlib import Path

from gen import READ_ONLY_FILE_OPS, REGISTRY, dataflow

FILE_BUGS = ("Data loss", "file-extra")
BUGS = ("Crash", *FILE_BUGS, "Silent wrong", "Error vs value")
REFUSAL = re.compile(r"^(?:Error: )?Sagebrush's R doesn't support (.+) yet$|"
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


def file_difference(ref, out):
    if any(out.get(name) != data for name, data in ref.items()):
        return "Data loss"
    if out.keys() - ref.keys():
        return "file-extra"


def classify(ref, out):
    if ref and crashed(ref):
        return "Oracle failure"
    if crashed(out):
        return "Crash"
    if ref is None:
        return "Unchecked"
    if out["status"] and REFUSAL.search(out["stderr"]):
        return "Refusal"
    if difference := file_difference(ref["files"], out["files"]):
        return difference
    if bool(ref["status"]) != bool(out["status"]):
        return "Error vs value"
    if not ref["status"] and ref.get("value", ref["stdout"]) != out.get("value", out["stdout"]):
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


def split_stream(text):
    # A leading newline separates markers even after cat() without a newline.
    return {int(m[1]): m[2] for m in re.finditer(r"\n#(\d+) BEGIN\n(.*?)\n#\1 END\n", text, re.S)}


def statements(side):
    values = split_stream(side["stdout"])
    diagnostics = split_stream(side["stderr"])
    result = {}
    for i in values.keys() & diagnostics.keys():
        stdout, stderr = values[i], diagnostics[i]
        # Preserve condition kind and any accompanying printed value. The
        # prompt cannot supply specific classes, so keep those in raw stdout.
        value = re.sub(rf"(\n#{i} (?:WARNING|ERROR)) [^\n]*\n", r"\1\n", stdout)
        result[i] = dict(stdout=stdout, stderr=stderr, normalized=stderr,
                         status=int(f"\n#{i} ERROR " in stdout), timeout=False, files={}, value=value)
    return result


def primary(view):
    # Keep all statements, but shrink the first bug in preference to
    # earlier backlog entries and refusals.
    for kind in ("bug", "backlog", "count"):
        for stmt in view:
            if stmt["cls"] != "Match" and stmt["action"] == kind:
                return stmt


def downstream(view, flow):
    # A statement that reads a binding whose producer did not match R (refused,
    # errored, or itself downstream) differs only because its input differs:
    # count it as Dependent, never as a bug of its own operation.
    # A guarded statement whose input is unbound on one side prints nothing on
    # both, so it can match while binding its name on R's side only: taint
    # passes through any statement that reads a tainted name.
    tainted = set()
    for stmt, (binds, reads, _) in zip(view, flow):
        upstream = bool(reads & tainted)
        stmt["upstream"] = upstream
        if stmt["cls"] != "Match" and upstream:
            stmt["cls"], stmt["action"] = "Dependent", "count"
        # (an Error text producer still bound the same value on both sides: only the
        # message wording differs, so its readers are compared, not excused)
        if stmt["cls"] not in ("Match", "Error text") or upstream:
            tainted |= binds


def compare(ref, out, ops, flow=None):
    left = statements(ref) if ref else {}
    right = statements(out)
    view = []
    for i, op in enumerate(ops, 1):
        a, b = left.get(i), right.get(i)
        if b and b["status"] and (REFUSAL.search(b["stderr"]) or
                                  (op == "left_join" and b["stderr"].strip() == 'could not find function "left_join"')):
            cls = "Refusal"
        elif not b or (ref and not a):
            cls = "Incomplete"
        else:
            cls = classify(a, b)
        view.append(dict(index=i, op=op, cls=cls, action=action(cls, a)))
    if flow is not None and ref:
        downstream(view, flow)
    # Only a refused statement that writes a file can explain that file missing:
    # the paths each refused writer names (or "*" when it names none).
    # (a statement skipped on Rill because its input was refused counts as refused here)
    refused_writes = set()
    for st in view:
        if st["cls"] in ("Refusal", "Dependent") or st.get("upstream"):
            if flow is not None:
                refused_writes |= flow[st["index"] - 1][2]
            elif REGISTRY.get(st["op"], {}).get("area") == "File I/O" and st["op"] not in READ_ONLY_FILE_OPS:
                refused_writes.add("*")

    def unwritten(name):
        return "*" in refused_writes or any(name == p or name.startswith(p.rstrip("/") + "/") for p in refused_writes)
    first = next((s["index"] for s in view if s["cls"] != "Match"), None) if ref else None
    expected = set(range(1, len(ops) + 1))
    if ref and (crashed(ref) or ref["status"] or left.keys() != expected):
        cls = "Oracle failure"
    elif crashed(out) or out["status"] or right.keys() != expected:
        cls = "Crash"
    elif ref and (difference := file_difference(ref["files"], out["files"])) and not (
            # A file missing because a file-writing statement was refused is a
            # coverage gap; the statements still decide the program's class, so
            # an independent wrong result is still reported. Changed content
            # and extra files are bugs whatever else was refused.
            not (out["files"].keys() - ref["files"].keys())
            and all(name not in out["files"] and unwritten(name) for name, data in ref["files"].items()
                    if out["files"].get(name) != data)):
        cls = difference
    elif ref and first:
        cls = primary(view)["cls"]
    else:
        cls = classify(ref, out)
    return cls, first, view


def decision(row, name):
    # An intercepted error need not change the process exit status.
    cls = row["diff"][name]
    if cls == "Error vs value" and "statements" in row:
        return primary(row["statements"][name])["action"]
    return action(cls, row["reference"])


def first_difference(ref, out, cls):
    fields = ["files"] if cls in FILE_BUGS else ["stdout", "normalized", "status", "timeout"]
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


def group_signature(row, name):
    cls = row["diff"][name]
    ref, out = row["reference"], row["engines"][name]
    if "statements" in row and cls not in ("Crash", *FILE_BUGS):
        stmt = primary(row["statements"][name])
        if stmt:
            i = stmt["index"]
            return signature(cls, [stmt["op"]], statements(ref)[i], statements(out)[i])
    return signature(cls, row["ops"], ref, out)


def reportable(original, name):
    """Every reportable difference of one engine's run: (signature, class, row, action).

    Program-level classes (Crash, file bugs) give one entry; each statement that
    is a bug or backlog gives its own, so a known difference never hides an
    independent one in the same program."""
    cls = original["diff"][name]
    shrunk = original.get("shrunk", {}).get(name)
    found = []
    if "statements" not in original or cls in ("Crash", *FILE_BUGS):
        if decision(original, name) != "count":
            row = shrunk or original
            found.append((group_signature(row, name), cls, row, decision(original, name)))
        if "statements" not in original:
            return found
    left = statements(original["reference"]) if original["reference"] else {}
    right = statements(original["engines"][name])
    lead = primary(original["statements"][name])
    for stmt in original["statements"][name]:
        i = stmt["index"]
        if stmt["action"] == "count" or i not in left or i not in right:
            continue
        if shrunk and lead and i == lead["index"] and cls not in ("Crash", *FILE_BUGS):
            found.append((group_signature(shrunk, name), stmt["cls"], shrunk, stmt["action"]))
        else:
            found.append((signature(stmt["cls"], [stmt["op"]], left[i], right[i]), stmt["cls"], original, stmt["action"]))
    return found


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
            {k: side[k] for k in ("stdout", "stderr", "status", "timeout", "files")},
            indent=2, ensure_ascii=False), "```"])
    lines.extend(["", "## Commits and provenance", "", "```json",
                  json.dumps({"commits": row["commits"], "provenance": ref["provenance"],
                              "maps_checked": row["maps_checked"]}, indent=2), "```", ""])
    return "\n".join(lines)


def triage(results, dest, known, cost):
    issues = dest / "issues"
    issues.mkdir(parents=True, exist_ok=True)
    draws, counts, refusals, bugs = Counter(), Counter(), Counter(), Counter()
    timeouts, classes, totals, completed = Counter(), Counter(), Counter(), Counter()
    timings = Counter()
    groups = {}
    programs = regressions = 0
    with results.open() as records, (dest / "statements.jsonl").open("w") as details:
        for line in records:
            original = json.loads(line)
            programs += 1
            if "statements" in original and original.get("body") is not None:
                flow = dataflow(original["body"])
                for name, side in original["engines"].items():
                    (original["diff"][name], original["first_difference"][name],
                     original["statements"][name]) = compare(original["reference"], side, [
                        v["op"] for v in original["statements"][name]], flow)
                # Shrinks were made under the rules of their own run; re-shrink, don't reuse.
                original.pop("shrunk", None)
            draws.update(original["ops"])
            for name, side in [("R 4.5.3", original["reference"]), *original["engines"].items()]:
                if side and side.get("startup") is not None:
                    timings[name, "runs"] += 1
                    for key in ("startup", "execution"):
                        timings[name, key] += side[key]
            diffs = original["diff"]
            if diffs.get("master") == "Match" and diffs.get("track") not in (None, "Match"):
                regressions += 1
            for name, cls in diffs.items():
                counts[name, cls] += 1
                if original["engines"][name]["timeout"]:
                    timeouts[name] += 1
                if "statements" in original:
                    view = original["statements"][name]
                    print(json.dumps(dict(seed=original["seed"], engine=name, statements=view,
                                          first_difference=original["first_difference"][name])), file=details)
                    for stmt in view:
                        classes[name, stmt["cls"]] += 1
                        totals[name] += 1
                        if stmt["cls"] == "Refusal":
                            refusals[name, stmt["op"]] += 1
                        elif stmt["cls"] != "Incomplete":
                            completed[name] += 1
                elif cls == "Refusal":  # old, unwrapped results
                    refusals[name, refusal_op(original["ops"], original["engines"][name]["stderr"])] += 1
                for sig, kind, row, act in reportable(original, name):
                    groups.setdefault(sig, (row, name, kind, [], act))[3].append(original["seed"])
    lines = ["# Differential run", "", f"Programs {programs} · master matches and track differs {regressions}",
             "", "## Outcomes", ""]
    lines.extend(f"- {name} · {cls} · {n}" for (name, cls), n in sorted(counts.items()))
    lines.extend(f"- {name} · timeouts · {n}" for name, n in sorted(timeouts.items()))
    lines += ["", "## Statements", ""]
    for name, total in sorted(totals.items()):
        lines.append(f"- {name} · completed without refusal · {completed[name]}/{total} "
                     f"({completed[name]/total:.2%})")
    lines.extend(f"- {name} · {cls} · {n}" for (name, cls), n in sorted(classes.items()))
    lines += ["", "## Mean wall seconds per program", ""]
    for (name, key), n in sorted(timings.items()):
        if key == "runs":
            lines.append(f"- {name} · {n} runs · startup {timings[name, 'startup']/n:.4f} · "
                         f"execution {timings[name, 'execution']/n:.4f}")
    lines += ["", "## Signatures", ""]
    for sig, (row, name, cls, seeds, status) in sorted(groups.items()):
        if sig in known:
            status = "seen again"
        elif status == "bug":
            bugs[cls] += 1
            (issues / f"{sig}.md").write_text(draft(row, name, cls, sig, seeds))
        lines.append(f"- {sig} · {cls} · {status} · {len(seeds)} occurrences · seeds {sorted(set(seeds))}")
    lines += ["", "## Refusals", ""]
    lines.extend(f"- {name} · `{op}` · {n}" for (name, op), n in refusals.most_common())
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
