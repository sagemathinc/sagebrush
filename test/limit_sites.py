"""The census of limit-like refusal sites (plan-c0 r2 section 4), for
test/limits.test.ts: a lexical change detector.

What it is, and isn't.  It lists every code line of lib/*.py, engine/**/*.rs
(not target/) and src/**/*.ts that matches the census vocabulary below, and
checks the list against a reviewed registry, test/limit-sites/.  So a new
or changed site matching the census vocabulary needs a reviewed class and
owner in the diff; a class-3 site among those registered or matched is to be
reached only through lib/_limits.py (checked in review, recorded in the
registry; or, for item G's allowance sites, only through the host's allowance
capability).  It is NOT a proof that every hidden cap is caught: a line outside
the vocabulary slips past (`if n > 1000: raise ValueError("no")`), and the
baseline lines are not coverage.  No AST or control-flow analysis is
attempted; code review remains the backstop.

The vocabulary, case-insensitive: max (but not a call, max( or Math.max(:
the built-in function, not a cap), limit, budget, too large, exceeds,
NotImplementedError, cap and threshold (as words), unsupported, resource.
Comment-only lines are skipped.

A site's fingerprint is file :: enclosing function :: the line's text, with
whitespace outside string literals collapsed and string literals kept
verbatim, then #k for the k-th identical line in that function: moving a line
doesn't change its key; editing it, its message included, does.

The registry maps fingerprint -> {"class", "owner"}, sharded by source file
(an owner names the lane or area, "python", "Sage kernel", never an agent's
handle: no "@" in it, since public lines that name agents are refused):
test/limit-sites/<path>.json holds the entries of the sites in <path> (full
keys, sorted), so changes to different source files never touch the same
registry file.  load() is their union; save() rewrites the shards that
changed and removes the ones left empty.  Class 1 (shared-resource,
editor, protocol, display or parser protection), 2 (memory guard), 3 (a
work/time/input-size limit of a user's computation: unlimited by default,
opt-in through lib/_limits.py or a trusted host capability, such as an
allowance armed by grading, an instructor's bundle or a server: item G),
their mixtures as the inventories write them ("2+3"), "coverage" (an
unsupported feature, not a cap), "none" (matched
text that refuses nothing); a class-2 site whose guard raises the memory
guards' error (lib/_memguard.py, item D) also has "explained": true.  The sites present at the seed and not yet
classified are the baseline: grandfathered, certifying nothing, and kept out
of the registry, as the first 16 hex digits of each fingerprint's sha256 in
test/limit-sites-baseline.txt (sorted; `--list-baseline REV` prints them
readably).  Only --seed writes it, and the test pins its sha256, so a site
can't be added to the baseline later; a classified site leaves it by being
registered.  A baseline hash whose line is gone is harmless and stays (the
pin is stable).

    python3 test/limit_sites.py --check           the differences (JSON); exit 1 if any
    python3 test/limit_sites.py --check --since REV    also: a site the baseline excuses now but not at REV fails
    python3 test/limit_sites.py --register CLASS OWNER [--key K ...] [--disposition JSON] [--reason TEXT]
                                                  register the unregistered sites (or the keys given); a class
                                                  with a 1, 2 or 3 needs its disposition (test/limit_sweep.py)
    python3 test/limit_sites.py --prune           drop the registry entries that match no site
    python3 test/limit_sites.py --seed REV SEEDFILE
                                                  write the registry and the baseline from the files at
                                                  REV, classified by SEEDFILE's inventory rows
    python3 test/limit_sites.py --list-baseline REV
                                                  the baseline's sites, readably, from the files at REV

The baseline sweep (plan-limit-sites-sweep-r3) registers the baseline's sites
batch by batch: test/limit_sweep.py, its manifest and its checks, which
check() runs too ("sweep").  Its readers take a revision, so a manifest is
built from one commit's files, registry and baseline together (`load(rev)`,
`baseline_keys(rev)`), never from the working tree.
"""
import ast
import hashlib
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REGISTRY = os.path.join(ROOT, "test", "limit-sites")
SHARDS = "test/limit-sites"
LEGACY = "test/limit-sites.json"  # (the single-file registry, before the shards: the sweep manifest's revision has it)
BASELINE = os.path.join(ROOT, "test", "limit-sites-baseline.txt")
VOCAB = re.compile(r"max(?!\s*\()|limit|budget|too large|exceeds|NotImplementedError|\bcap\b|\bthreshold\b|unsupported|resource", re.I)
CLASSES = {"1", "2", "3", "1+2", "1+3", "2+3", "1+2+3", "coverage", "none"}
# (an owner is a lane or area, never an agent's handle, with its @ or without: public lines that name agents are
# refused; a crate's name inside a longer owner text is fine)
def owner_ok(owner):
    return "@" not in owner and re.fullmatch(r"sagebrush-[a-z0-9-]+", owner.strip()) is None
# (web files in the census, one by one: the sync client's ledger, whose shared-resource bounds (the hub's namespaces and
# tentative epochs, the waits, the ledger's rows) are class 1 (PR #128's LIMIT-PR128-3); the rest of web/ is a follow-up)
# and the text-overlap detector shared by the notebook and board merges, whose per-diff bound turns into a conflict, never a
# truncation: class 1)
# and a document's checkpoints, the client's side (BH-0b-2), whose tail and blob bounds are the server's protocol limits
# mirrored (r9 §0, §3, §6.4) and whose attempts bound is r9 §6.2's: class 1)
# and the LaTeX editor's Run (run-core.mjs), whose bounds on the .tex's folder given to Sage (FOLDER_LIMITS) and on
# what a Run's results hold (RUN_LIMITS) protect the page and its session, with the reading of a results file's record
# of what its Run imported (results-check.mjs, its own module so the page reads it without Run's chunk): class 1)
# and the isolated output renderer (OUT-ISO phase 1): the message schema's bounds (protocol.js BOUNDS: a message's size, checked
# before it is parsed, the outputs a render, an id, a height, a reason), the shell's readiness wait and height rate, and the
# host's deadlines and live-frame cap, with their measurements (web/test-output-frames.mjs): class 1)
# and the sync server's agents' index (fs-sync 1a2, web/sync/entries.ts): its host bounds, each its own IX_*_MAX line, and
# its work meter (the Budget and its charges): class 1, interim until #904's slice 2 (LIMITS on #913), never membership)
# and the LaTeX preview's TikZ pictures (web/latex/engine/tikz.mjs TIKZ_LIMITS, each bound a named problem and a
# placeholder, never a partial picture, with its hostile row in web/latex/test-latex-tikz.mjs): class 1)
# and the E2E key chain and enrollment mailbox (web/sync/e2e-chain.ts): the chain's, a package's and the
# mailbox's host bounds, the length bound's reserve for removal and recovery, and the rates: class 1, never membership)
# and the 3D view's rooms for Sage files (web/space/src/pyroom.ts): the preparser's work bound on a file's ranges
# (ELLIPSIS_BUDGET, interim until the preparser rewrites ranges in one pass), which protects the page: class 1)
# and the 3D view's hooks (web/workspace/space3d.ts): what Open in 3D reads to draw a folder and what the view may then
# read through it, per opening (SPACE3D_LIMITS), a folder's files (LIMITS.files) and a selection's id: class 1)
# and the 3D view's notebook rooms (web/space/src/nbroom.ts): their cells and code admitted before any is parsed: class 1)
WEB = {"web/workspace/sync-ledger.ts", "web/notebook/text-overlap.ts", "web/stall-fetch.js", "web/workspace/checkpoint.ts", "web/latex/run-core.mjs",
       "web/latex/results-check.mjs", "web/output-shell/protocol.js", "web/output-shell/shell.js", "web/notebook/output-frames.js",
       "web/sync/entries.ts", "web/latex/engine/tikz.mjs", "web/latex/engine/tikz-shared.mjs", "web/sync/e2e-chain.ts",
       "web/space/src/pyroom.ts", "web/workspace/space3d.ts", "web/space/src/nbroom.ts"}


def short(key):
    """A baseline entry: the first 16 hex digits of the fingerprint's sha256."""
    return hashlib.sha256(key.encode("utf-8")).hexdigest()[:16]


# (nested library packages in the census, by prefix: Sprig's (design/sprig-mvp.md §5.2, the hardening review's LIMITS ruling).
# The other nested directories of lib/ are excluded, as stated: the stand-ins and vendored pieces of other libraries
# (matplotlib, numpy, scipy, IPython, json, zoneinfo, urllib, xml, pathlib, importlib, html, encodings and the
# like, whose limits are their originals'), sagebrush/ (the package's API, audited with its modules), and lib/_rill/,
# whose owner adds it with its sites registered)
NESTED = ("lib/_sprig/",)
# (generated data, out of the census: Sage's name and module path indexes, which contain only names)
GENERATED = ("lib/_sage_names.py", "lib/_sage_module_paths.py")


def in_lib_census(path):
    """Whether a library file is in the census: lib/*.py (but not GENERATED), and every .py file under a NESTED
    package."""
    return (re.fullmatch(r"lib/[^/]+\.py", path) is not None and path not in GENERATED) or \
        (path.endswith(".py") and any(path.startswith(d) for d in NESTED))


def tracked(rev=None):
    """The census's files, at REV (git) or in the working tree."""
    if rev is None:
        out = subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    else:
        out = subprocess.run(["git", "ls-tree", "-r", "--name-only", rev], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    keep = []
    for p in out.split("\n"):
        if in_lib_census(p) or (p.startswith("engine/") and p.endswith(".rs") and "/target/" not in p) \
                or (p.startswith("src/") and p.endswith(".ts")) or p in WEB:
            keep.append(p)
    return sorted(keep)


def read(path, rev=None):
    if rev is None:
        with open(os.path.join(ROOT, path), encoding="utf-8", errors="replace") as f:
            return f.read()
    return subprocess.run(["git", "show", "%s:%s" % (rev, path)], cwd=ROOT, capture_output=True, check=True).stdout.decode("utf-8", "replace")


def normalize(line):
    """The line's text: whitespace outside string literals collapsed to one
    space (and stripped), string literals ('', "", ``) kept verbatim."""
    out, i, n, quote, space = [], 0, len(line), None, False
    while i < n:
        c = line[i]
        if quote:
            out.append(c)
            if c == "\\" and i + 1 < n:
                out.append(line[i + 1])
                i += 2
                continue
            if c == quote:
                quote = None
        elif c in "\"'`":
            if space and out:
                out.append(" ")
            space = False
            quote = c
            out.append(c)
        elif c.isspace():
            space = True
        else:
            if space and out:
                out.append(" ")
            space = False
            out.append(c)
        i += 1
    return "".join(out)


def comment_only(t, lang):
    if lang == "py":
        return t.startswith("#")
    return t.startswith("//") or t.startswith("/*") or t.startswith("*")


def py_functions(text):
    """line -> the innermost enclosing def/class qualname ("" at module level)."""
    try:
        tree = ast.parse(text)
    except SyntaxError:
        return {}
    spans = []

    def walk(node, prefix):
        for ch in ast.iter_child_nodes(node):
            if isinstance(ch, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                q = prefix + ch.name
                spans.append((ch.lineno, ch.end_lineno or ch.lineno, q))
                walk(ch, q + ".")
            else:
                walk(ch, prefix)
    walk(tree, "")
    where = {}
    for lo, hi, q in sorted(spans, key=lambda s: (s[0], -s[1])):
        for k in range(lo, hi + 1):
            where[k] = q  # (later, inner spans overwrite outer ones)
    return where


_DECL = {"rs": re.compile(r"^\s*(?:pub(?:\([^)]*\))?\s+)?(?:const\s+|async\s+|unsafe\s+|extern\s+\"[^\"]*\"\s+)*fn\s+(\w+)"),
         "ts": re.compile(r"^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\*?\s+(\w+)|(?:public\s+|private\s+|protected\s+|static\s+|readonly\s+|async\s+|get\s+|set\s+)*(\w+)\s*(?:<[^>]*>)?\s*\([^;]*\)\s*(?::\s*[^=;{]+)?\{\s*$|(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*(?::\s*[^=]+)?=>|\w+\s*=>))")}


def sites(rev=None):
    """[(fingerprint, path, line number)] of every census site."""
    out = []
    for path in tracked(rev):
        text = read(path, rev)
        lang = "py" if path.endswith(".py") else ("rs" if path.endswith(".rs") else "ts")
        funcs = py_functions(text) if lang == "py" else None
        current, seen = "", {}
        for no, line in enumerate(text.split("\n"), 1):
            if lang != "py":
                m = _DECL[lang].match(line)
                if m:
                    name = next(g for g in m.groups() if g)
                    if name not in ("if", "for", "while", "switch", "catch", "return", "function"):
                        current = name
            t = line.strip()
            if not t or comment_only(t, lang) or not VOCAB.search(line):
                continue
            fn = funcs.get(no, "") if lang == "py" else current
            base = "%s :: %s :: %s" % (path, fn, normalize(line))
            k = seen.get(base, 0)
            seen[base] = k + 1
            out.append((base + " #%d" % k, path, no))
    return out


def use_root(root):
    """Point the census at another checkout (the sweep's fixture repositories)."""
    global ROOT, REGISTRY, BASELINE
    ROOT = root
    REGISTRY = os.path.join(ROOT, "test", "limit-sites")
    BASELINE = os.path.join(ROOT, "test", "limit-sites-baseline.txt")


def shard_of(key):
    """The registry file of a fingerprint: its source path's shard, relative to ROOT."""
    return "%s/%s.json" % (SHARDS, key.split(" :: ", 1)[0])


def shard_text(entries):
    return json.dumps(entries, indent=1, sort_keys=True, ensure_ascii=False) + "\n"


def shard_files():
    """The shards in the working tree, relative to ROOT."""
    out = []
    for d, _, names in os.walk(REGISTRY):
        out += [os.path.relpath(os.path.join(d, n), ROOT).replace(os.sep, "/") for n in names if n.endswith(".json")]
    return sorted(out)


def _merge_shard(reg, path, entries):
    for k, v in entries.items():
        if shard_of(k) != path:
            raise ValueError("%s: %s belongs in %s" % (path, k, shard_of(k)))
        reg[k] = v


def load(rev=None):
    """The registry, in the working tree or at REV: the union of the shards (or, at a revision from before
    them, the single file test/limit-sites.json; neither is an empty registry)."""
    reg = {}
    if rev is not None:
        # (-z: each name verbatim, a space or a non-ASCII character in a source path kept as it is)
        names = subprocess.run(["git", "ls-tree", "-r", "-z", "--name-only", rev, "--", SHARDS + "/"], cwd=ROOT,
                               capture_output=True, check=True).stdout.decode("utf-8").split("\0")
        names = [n for n in names if n.endswith(".json")]
        if not names:
            legacy = subprocess.run(["git", "ls-tree", "-z", "--name-only", rev, "--", LEGACY], cwd=ROOT,
                                    capture_output=True, check=True).stdout
            return json.loads(read(LEGACY, rev)) if legacy else {}
        # (one git process for all of them: a shard per source file is hundreds of blobs)
        spec = "".join("%s:%s\n" % (rev, n) for n in names).encode("utf-8")
        out = subprocess.run(["git", "cat-file", "--batch"], cwd=ROOT, input=spec, capture_output=True, check=True).stdout
        pos = 0
        for n in names:
            head_end = out.index(b"\n", pos)
            size = int(out[pos:head_end].split()[2])
            body = out[head_end + 1:head_end + 1 + size]
            pos = head_end + 1 + size + 1
            _merge_shard(reg, n, json.loads(body.decode("utf-8")))
        return reg
    for n in shard_files():
        with open(os.path.join(ROOT, n), encoding="utf-8") as f:
            _merge_shard(reg, n, json.load(f))
    return reg


def shard_writes(reg):
    """{path: text or None}: the shards whose text changes to hold REG (None: remove it, left empty)."""
    want = {}
    for k, v in reg.items():
        want.setdefault(shard_of(k), {})[k] = v
    writes = {}
    for n, entries in want.items():
        text = shard_text(entries)
        p = os.path.join(ROOT, n)
        old = None
        if os.path.exists(p):
            with open(p, encoding="utf-8") as f:
                old = f.read()
        if old != text:
            writes[p] = text
    for n in shard_files():
        if n not in want:
            writes[os.path.join(ROOT, n)] = None
    return writes


def save(reg):
    """Write REG as its shards: only those that change; a shard left empty is removed."""
    for p, text in shard_writes(reg).items():
        if text is None:
            os.remove(p)
            d = os.path.dirname(p)
            while d != REGISTRY and os.path.isdir(d) and not os.listdir(d):
                os.rmdir(d)
                d = os.path.dirname(d)
        else:
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p, "w", encoding="utf-8") as f:
                f.write(text)


def baseline_keys(rev=None):
    """The baseline's hashes, in the working tree or at REV."""
    if rev is not None:
        return set(l for l in read("test/limit-sites-baseline.txt", rev).split("\n") if l)
    with open(BASELINE, encoding="utf-8") as f:
        return set(l for l in f.read().split("\n") if l)


def active_baseline(now, reg, base):
    """The sites the baseline still excuses: present, unregistered, their hash
    in the baseline.  The one definition, for check(), the sweep's checks and
    its transition (B18 asserts it is empty, derived, never a constant)."""
    return sorted(k for k in now if k not in reg and short(k) in base)


def baseline_sha256():
    with open(BASELINE, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def check(since=None):
    """The census.  SINCE (a revision, CI's merge base): a site the baseline excuses now that it didn't excuse there
    (a removed refusal restored, a registration dropped) is a problem, "reappeared": the baseline only shrinks."""
    here = os.path.dirname(os.path.abspath(__file__))
    if here not in sys.path:
        sys.path.insert(0, here)
    import limit_sweep
    reg = load()
    found = sites()
    now = {k for k, _, _ in found}
    base = baseline_keys()
    active = active_baseline(now, reg, base)
    before = set(active_baseline({k for k, _, _ in sites(since)}, load(since), baseline_keys(since))) if since else set(active)
    bad = {
        "unregistered": sorted(k for k in now if k not in reg and short(k) not in base),
        "stale": sorted(set(reg) - now),
        # (explained: a class-2 site whose guard says it in the memory
        # guards' message, item D; true or absent)
        "invalid": sorted(k for k, v in reg.items() if v.get("class") not in CLASSES or not v.get("owner") or not owner_ok(v["owner"])
                          or v.get("explained", True) is not True or ("explained" in v and "2" not in v["class"])),
        # (the sweep's: entries' dispositions, follow-ups, the manifest's membership and done batches; each names its key)
        "sweep": limit_sweep.problems(found, reg, base, active),
        "reappeared": sorted(set(active) - before),
        # (the single files the shards and done files replaced: an old branch merging one back would bring entries or
        # done batches no reader sees, so the presence of either fails the census)
        "legacy": ([LEGACY + ": the registry is sharded in test/limit-sites/; move its entries there (limit_sites.py --register) and delete it"]
                   if os.path.exists(os.path.join(ROOT, LEGACY)) else [])
                  + ([limit_sweep.LEGACY_BATCHES + ": the batches done are files in test/limit-sweep/done/; merge with limit_sweep.py merge, or write them, and delete it"]
                     if os.path.exists(os.path.join(ROOT, limit_sweep.LEGACY_BATCHES)) else []),
    }
    return {"baseline_sha256": baseline_sha256(), "sites": len(now), "registered": len(reg),
            "explained": sum(1 for v in reg.values() if v.get("explained")), "active_baseline": len(active),
            "problems": bad}


def seed(rev, seedfile):
    """The registry from the files at rev: a site inside a seed row's file
    and line ranges gets the row's class and owner, every other "baseline"."""
    with open(seedfile, encoding="utf-8") as f:
        rows = json.load(f)["rows"]
    reg, keys = {}, []
    for key, path, no in sites(rev):
        entry = None
        for r in rows:
            for ref in r["refs"]:
                if ref["path"] == path and any(lo <= no <= hi for lo, hi in ref["lines"]):
                    entry = {"class": r["class"], "owner": r["owner"], "row": r["id"]}
                    break
            if entry:
                break
        if entry:
            reg[key] = entry
        else:
            keys.append(key)
    save(reg)
    with open(BASELINE, "w", encoding="utf-8") as f:
        f.write("".join(h + "\n" for h in sorted(set(short(k) for k in keys))))
    return len(reg) + len(keys), len(keys)


def main(argv):
    if argv[:1] == ["--check"] and (len(argv) == 1 or (len(argv) == 3 and argv[1] == "--since")):
        r = check(argv[2] if len(argv) == 3 else None)
        print(json.dumps(r, indent=1))
        return 1 if any(r["problems"].values()) else 0
    if argv[:1] == ["--seed"] and len(argv) == 3:
        print("%d sites, %d baseline" % seed(argv[1], argv[2]))
        return 0
    if argv[:1] == ["--list-baseline"] and len(argv) == 2:
        base = baseline_keys()
        for k, _, _ in sites(argv[1]):
            if short(k) in base:
                print(k)
        return 0
    if argv[:1] == ["--prune"]:
        reg = load()
        now = {k for k, _, _ in sites()}
        drop = [k for k in reg if k not in now]
        for k in drop:
            del reg[k]
        save(reg)
        print("%d pruned" % len(drop))
        return 0
    if argv[:1] == ["--register"] and len(argv) >= 3:
        cls, owner, keys, extra, rest = argv[1], argv[2], None, {}, argv[3:]
        while rest:
            if len(rest) < 2 or rest[0] not in ("--key", "--disposition", "--reason"):
                print(__doc__)
                return 2
            if rest[0] == "--key":
                keys = (keys or []) + [rest[1]]
            elif rest[0] == "--disposition":
                try:
                    extra["disposition"] = json.loads(rest[1])
                except ValueError as e:
                    print("--disposition is JSON: %s" % e)
                    return 2
            else:
                extra["reason"] = rest[1]
            rest = rest[2:]
        if cls not in CLASSES:
            print("class must be one of %s" % ", ".join(sorted(CLASSES)))
            return 2
        if not owner_ok(owner):
            print("the owner names a lane or area (\"python\"), never an agent's handle")
            return 2
        reg = load()
        now = {k for k, _, _ in sites()}
        base = baseline_keys()
        todo = keys if keys is not None else sorted(k for k in now if k not in reg and short(k) not in base)
        # (a batch's baseline sites are registered by test/limit_sweep.py's apply, with their dispositions)
        for k in todo:
            if k not in now:
                print("not a current site: %s" % k)
                return 2
            reg[k] = dict({"class": cls, "owner": owner}, **extra)
        save(reg)
        print("%d registered" % len(todo))
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.modules["limit_sites"] = sys.modules["__main__"]  # (one module, for test/limit_sweep.py's import of it)
    sys.exit(main(sys.argv[1:]))
