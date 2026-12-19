"""Run the extracted issue cases through Sage 10.10 and through Sagebrush, and sort them into lists and rows.

    python3 run_issues.py sage [--fresh]       # Sage 10.10, two passes (cache/sage.json, cache/sage-b.json)
    python3 run_issues.py sagebrush [--fresh]  # `node dist/src/cli.js --sage` -> cache/sagebrush.json
    python3 run_issues.py lists                # lists.json and lists.md here (after owners' triage)
    python3 run_issues.py rows                 # rows.sage (reviewed) and candidates.sage (unreviewed), validated
    python3 run_issues.py score                # scores.md

How cases run:
- Each case is a row of one program, run in chunks (a crash or hang costs only its own case). Rows are ISOLATED:
  after each row, the globals it created or changed (var(), ...) are restored and assumptions are forgotten, so no
  row sees another's state and chunk composition can't change a result.
- Setup runs inside a try: a setup that raises gives the sentinel "?setup:<Type>", never an "!<Type>" that would look
  like the tested line's result. Runner sentinels all start with "?" ("?crash", "?timeout", "?setup:...",
  "?no-output"); every other string is a real result, including "<class 'list'>" and HTML reprs.
- Results are cached by case content and stamped with the RUNTIME they came from: for Sagebrush, a content hash of
  its build (dist/ and lib/) and of its configuration (the command line with any --limits file, and every
  SAGEBRUSH_* variable with any file it names, so a changed limit such as ff.work counts); for Sage, its version
  and path; plus this harness's version. SAGE_ISSUES_SAGEBRUSH_ARGS adds arguments (e.g. --limits FILE); a relative --limits path
  (or SAGEBRUSH_LIMITS) is resolved against the caller's directory, since cases run in temporary directories. A different runtime
  discards the cache (a regression can't hide behind a cached pass). --fresh discards it explicitly.
- Sage runs twice, the second pass in reverse order with different chunks. A case whose two results differ is
  nondeterministic (random draws, state leaks the isolation missed) and is excluded from lists and rows.

The lists compare what the issue reported (the behaviour it calls wrong) with what each system prints now:
- still_wrong_in_sage: Sage 10.10 still prints the reported output. Sagebrush must NOT copy it.
- fixed_in_sage: Sage 10.10 prints something else now. NOT necessarily right: Sage's new output may be a different
  bug, so these are candidates only.
- sagebrush_also_wrong: Sagebrush prints the reported output.
- sage_cannot_run / nondeterministic: listed apart.
Owners' verdicts (triage.json, keyed by case content) annotate the lists and drop not_wrong cases from them.

Rows: an owner-reviewed case (triage verdict row_ok) becomes a row in rows.sage, expected = Sage 10.10. Unreviewed
fixed-in-Sage cases with a plain value go to candidates.sage: NOT rows. Their scores measure agreement with Sage,
which may itself be wrong (row_reject marks those). Both files are re-parsed with the scoreboard's own parser and must
round-trip exactly.
"""
import concurrent.futures as cf, hashlib, importlib.util, json, os, re, shlex, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.environ.get("SAGE_ISSUES_CACHE", os.path.expanduser("~/.cache/sagebrush-sage-issues"))
spec = importlib.util.spec_from_file_location("scoreboard_run", os.path.join(os.path.dirname(HERE), "run.py"))
run = importlib.util.module_from_spec(spec)
spec.loader.exec_module(run)
CHUNK = 40
HARNESS = "2"  # bump when the program's semantics change: it's part of every runtime identity

PRELUDE = '''import sys as _sb_sys
class _SbSetupError(object):
    def __init__(self, t):
        self.t = t
def _sb_emit(i, f):
    _sb_snap = dict(globals())
    try:
        v = f()
        s = ("?setup:" + v.t) if isinstance(v, _SbSetupError) else repr(v)
    except Exception as e:
        s = "!" + type(e).__name__
    # (isolation: what the row put in or changed in the globals, and its assumptions, never reach the next row)
    for _sb_k in [k for k in globals() if k not in _sb_snap]:
        del globals()[_sb_k]
    for _sb_k, _sb_v in _sb_snap.items():
        if globals().get(_sb_k) is not _sb_v:
            globals()[_sb_k] = _sb_v
    try:
        forget()
    except Exception:
        pass
    _sb_sys.stdout.write("@@" + i + "\\t" + s.replace("\\\\", "\\\\\\\\").replace("\\n", "\\\\n") + "\\n")
    _sb_sys.stdout.flush()
'''


def isolated_program(rows):
    """One program printing an @@ line per row; setup errors are told apart from the tested line's result."""
    parts = [PRELUDE]
    for k, (topic, rid, setup, expr) in enumerate(rows):
        body = ["        " + s for s in setup] or ["        pass"]
        parts.append("def _sb_r%d():\n    try:\n%s\n    except Exception as e:\n        return _SbSetupError(type(e)"
                     ".__name__)\n    return (%s)\n_sb_emit(%r, _sb_r%d)\n" % (k, "\n".join(body), expr, rid, k))
    return "\n".join(parts)


run.program = isolated_program  # (run_area -> run_program -> program: the scoreboard's runner, our program)


def canonical_setup(setup):
    """What the scoreboard's parser keeps of a setup: no blank or comment-only lines."""
    return [l for l in setup if l.strip() and not l.lstrip().startswith("#")]


def key(c):
    """A case's identity is its content: results and triage verdicts follow the code, never a renumbered id."""
    return hashlib.sha1(("\n".join(canonical_setup(c["setup"])) + "\n>" + c["final"]).encode()).hexdigest()[:16]


def rows(cases):
    return [(c["area"], key(c), canonical_setup(c["setup"]), c["final"]) for c in cases]


def tree_digest(paths):
    """A content hash of every file under the given paths (sorted)."""
    h = hashlib.sha256()
    for top in paths:
        for d, dirs, files in os.walk(top):
            dirs[:] = sorted(x for x in dirs if x not in ("node_modules", "__pycache__", ".git"))
            for name in sorted(files):
                p = os.path.join(d, name)
                h.update(os.path.relpath(p, top).encode() + b"\0")
                with open(p, "rb") as f:
                    for block in iter(lambda: f.read(1 << 20), b""):
                        h.update(block)
    return h.hexdigest()[:20]


def config_digest(cmd):
    """A hash of everything besides the build that configures Sagebrush's results: the command line (with the
    contents of a --limits FILE), and every SAGEBRUSH_* environment variable (with the contents of a file it names,
    e.g. SAGEBRUSH_LIMITS=FILE). Lowering a limit such as ff.work changes it."""
    h = hashlib.sha256()

    def add_file(p):
        if os.path.isfile(p):
            with open(p, "rb") as f:
                h.update(b"\0file\0" + f.read())

    for i, a in enumerate(cmd):
        h.update(b"\0arg\0" + a.encode())
        if a == "--limits" and i + 1 < len(cmd):
            add_file(cmd[i + 1])
        elif a.startswith("--limits="):
            add_file(a.split("=", 1)[1])
    for k, v in sorted(os.environ.items()):
        if k.startswith("SAGEBRUSH_"):
            h.update(b"\0env\0" + k.encode() + b"=" + v.encode())
            add_file(v)
    return h.hexdigest()[:20]


def absolute(path, cwd=None):
    """path made absolute against cwd as the kernel would resolve it: a relative path is joined to cwd, and only
    normalized when it has no ".." component (lexically dropping "dir/.." is wrong when dir is a symlink)."""
    if not os.path.isabs(path):
        path = os.path.join(cwd or os.getcwd(), path)
    parts = path.split(os.sep)
    if ".." in parts or parts[-1] in ("", "."):
        # (".." after a symlink, or a trailing "/" or "/.", must reach the kernel as written: "file/" and "file/."
        # fail there, and lexical normalization would hide that)
        return path
    return os.path.normpath(path)


def resolve_args(args, cwd=None):
    """Arguments with every --limits path made absolute against the caller's directory: each case program runs in its
    own temporary directory, where a relative path would name nothing (Codex #11). --limits=FILE becomes the
    two-argument form --limits FILE, the only spelling the CLI accepts."""
    out, it = [], iter(args)
    for a in it:
        if a == "--limits":
            out += [a, absolute(next(it, ""), cwd)]
        elif a.startswith("--limits="):
            out += ["--limits", absolute(a.split("=", 1)[1], cwd)]
        else:
            out.append(a)
    return out


def resolve_env(cwd=None):
    """SAGEBRUSH_LIMITS made absolute in this process's environment (the children inherit it)."""
    v = os.environ.get("SAGEBRUSH_LIMITS")
    if v and not os.path.isabs(v):
        os.environ["SAGEBRUSH_LIMITS"] = absolute(v, cwd)


def sagebrush_cmd():
    resolve_env()
    return ["node", run.CLI, "--sage"] + resolve_args(shlex.split(os.environ.get("SAGE_ISSUES_SAGEBRUSH_ARGS", "")))


def runtime_id(system, cmd=None):
    """What produced a result: Sage's version and path (Sage reads no Sagebrush configuration), or Sagebrush's
    build (a content hash of dist/ and lib/) AND its configuration (config_digest); plus the harness version."""
    if system == "sage":
        v = subprocess.run([run.SAGE, "--version"], capture_output=True, text=True).stdout.strip()
        return "sage %s at %s; harness %s" % (v, run.SAGE, HARNESS)
    return "sagebrush build %s; config %s; harness %s" % (
        tree_digest([os.path.join(run.ROOT, "dist"), os.path.join(run.ROOT, "lib")]),
        config_digest(cmd or sagebrush_cmd()), HARNESS)


def load(name):
    p = os.path.join(CACHE, name)
    if not os.path.exists(p):
        return {"runtime": None, "results": {}}
    d = json.load(open(p))
    return d if "results" in d else {"runtime": None, "results": d}


def collect(cmd, out_name, runtime, jobs, timeout, row_timeout, fresh, order=1, chunk=CHUNK, *,
            _credential_check=True):
    """Run every case not yet in out_name. Cases are code from public issue text: this refuses to start on a machine
    with credentials (refuse_credentials). Only the pipeline's own tests, whose cases are fixed, pass
    _credential_check=False."""
    if _credential_check:
        refuse_credentials()
    cases = json.load(open(os.path.join(CACHE, "cases.json")))
    stored = load(out_name)
    if fresh or stored["runtime"] != runtime:
        if stored["results"]:
            print("discarding %d cached results: runtime %s, now %s" % (len(stored["results"]), stored["runtime"],
                                                                         runtime), flush=True)
        stored = {"runtime": runtime, "results": {}}
    done = stored["results"]
    todo = [c for c in cases[::order] if key(c) not in done]
    chunks = [todo[i:i + chunk] for i in range(0, len(todo), chunk)]
    print("%d cases, %d done, %d chunks to run (%s)" % (len(cases), len(done), len(chunks), runtime), flush=True)
    with cf.ThreadPoolExecutor(jobs) as ex:
        futs = {ex.submit(run.run_area, cmd, "issues", rows(ch), timeout, row_timeout): ch for ch in chunks}
        for k, f in enumerate(cf.as_completed(futs), 1):
            got = f.result()
            for c in futs[f]:
                done[key(c)] = got.get(key(c), "?no-output")
            json.dump(stored, open(os.path.join(CACHE, out_name), "w"))
            print("chunk %d/%d" % (k, len(chunks)), flush=True)


def unescape(v):
    return re.sub(r"\\(.)", lambda m: {"n": "\n", "\\": "\\"}.get(m.group(1), m.group(0)), v)


def norm(s):
    """The REPL's display and repr() differ only in wrapping and spacing around punctuation: collapse whitespace,
    drop it next to punctuation, but KEEP it between two word characters, so [1 2] and [12] stay different."""
    s = re.sub(r"\s+", " ", s).strip()
    return re.sub(r" ?([^\w ]) ?", r"\1", s)


def sentinel(v):
    return v is None or v.startswith("?")


def load_triage():
    p = os.path.join(HERE, "triage.json")
    if not os.path.exists(p):
        return {}
    return {k: v for k, v in json.load(open(p)).items() if not k.startswith("_")}


def classify():
    """(cases by key, sage, sage-b, sagebrush results, lists before triage)."""
    cases = json.load(open(os.path.join(CACHE, "cases.json")))
    sage, sage_b, sb = (load(n)["results"] for n in ("sage.json", "sage-b.json", "sagebrush.json"))
    out = {k: [] for k in ("still_wrong_in_sage", "fixed_in_sage", "sagebrush_also_wrong", "sage_cannot_run",
                           "nondeterministic", "not_yet_run")}
    for c in cases:
        k = key(c)
        s, s2 = sage.get(k), sage_b.get(k)
        entry = {"issue": c["number"], "id": c["id"], "key": k, "area": c["area"]}
        if s is None:
            # (extracted since the last Sage pass: listed, never silently skipped)
            out["not_yet_run"].append(entry)
            continue
        if s2 is not None and s2 != s:
            out["nondeterministic"].append(entry)
            continue
        if sentinel(s) or s in ("!SyntaxError", "!NameError", "!ImportError", "!ModuleNotFoundError"):
            out["sage_cannot_run"].append(dict(entry, sage=s[:40]))
            continue
        rep = c["reported"]
        same = norm(unescape(s)) == norm(rep)
        out["still_wrong_in_sage" if same else "fixed_in_sage"].append(entry)
        b = sb.get(k)
        if not sentinel(b) and norm(unescape(b)) == norm(rep):
            out["sagebrush_also_wrong"].append(dict(entry, sage_still_wrong=same, error=rep.startswith("!")))
    return {c["id"]: c for c in cases}, sage, sb, out


def lists():
    cases, _, _, out = classify()
    triage = load_triage()

    def verdict(e):
        return triage.get(e["key"], {}).get("verdict", "untriaged")

    out["triaged_not_wrong"] = [e for e in out["sagebrush_also_wrong"] if verdict(e) == "not_wrong"]
    out["sagebrush_also_wrong"] = [dict(e, triage=verdict(e)) for e in out["sagebrush_also_wrong"]
                                   if verdict(e) != "not_wrong"]
    json.dump(out, open(os.path.join(HERE, "lists.json"), "w"), indent=0)
    aw = out["sagebrush_also_wrong"]
    split = [("Sagebrush prints the same WRONG VALUE that Sage 10.10 still prints (copied bugs: fix in Sagebrush, "
              "document the divergence)", [e for e in aw if e["sage_still_wrong"] and not e["error"]]),
             ("Sagebrush raises the same error Sage 10.10 still raises (often a missing feature, not a copy)",
              [e for e in aw if e["sage_still_wrong"] and e["error"]]),
             ("Sagebrush still has a bug Sage 10.10 has fixed", [e for e in aw if not e["sage_still_wrong"]])]

    def by_area(v, f):
        by = {}
        for e in v:
            by.setdefault(e["area"], []).append(e)
        for area in sorted(by):
            f.write("- %s: %s\n" % (area, ", ".join(
                "%s%s" % (e["id"], "" if verdict(e) == "untriaged" else " (%s)" % verdict(e))
                for e in sorted(by[area], key=lambda e: (e["issue"], e["id"])))))
        f.write("\n")

    with open(os.path.join(HERE, "lists.md"), "w") as f:
        f.write("# sagemath/sage open bug issues, run against Sage 10.10 and Sagebrush\n\n")
        f.write("Generated by `run_issues.py lists` from %d extracted cases (see README.md). Counts are AFTER the "
                "owners' triage (`triage.json`): cases an owner found not wrong are listed apart. Every list is a "
                "list of candidates.\n\n" % len(cases))
        for k in ("still_wrong_in_sage", "fixed_in_sage", "sage_cannot_run", "nondeterministic", "not_yet_run",
                  "triaged_not_wrong"):
            v = out[k]
            f.write("## %s: %d cases from %d issues\n\n" % (k, len(v), len({e["issue"] for e in v})))
            by_area(v, f)
        f.write("## sagebrush_also_wrong (after triage), split\n\n")
        for title, v in split:
            f.write("### %s: %d cases from %d issues\n\n" % (title, len(v), len({e["issue"] for e in v})))
            by_area(v, f)
        if triage:
            f.write("## Owner triage (triage.json, by case content)\n\n")
            for k, t in sorted(triage.items(), key=lambda kv: (kv[1].get("issue", 0), kv[1].get("id", ""))):
                f.write("- %s (#%s): %s (%s)%s\n" % (t.get("id", k), t.get("issue", "?"), t["verdict"], t.get("owner", "area owner"),
                                                     ": " + t["note"] if t.get("note") else ""))
            f.write("\n")
    for k, v in out.items():
        print("%s: %d cases, %d issues" % (k, len(v), len({e["issue"] for e in v})))
    for title, v in split:
        print("  %s: %d cases, %d issues" % (title.split(" (")[0], len(v), len({e["issue"] for e in v})))


def write_rows(name, picked, header):
    """<name>.sage and <name>.out, re-parsed with the scoreboard's parser: every row must round-trip exactly."""
    with open(os.path.join(HERE, name + ".sage"), "w") as f:
        f.write(header + "\n")
        for c, _ in picked:
            f.write("#@ %s %s\n" % (c["area"], c["id"]))
            for l in canonical_setup(c["setup"]):
                f.write(l + "\n")
            f.write(c["final"] + "\n\n")
    with open(os.path.join(HERE, name + ".out"), "w") as f:
        for c, v in picked:
            f.write("%s\t%s\n" % (c["id"], v))
    saved_rows, run.ROWS = run.ROWS, HERE
    try:
        parsed = {rid: (setup, expr) for _, rid, setup, expr in run.parse(name)} if picked else {}
    finally:
        run.ROWS = saved_rows
    bad = [c["id"] for c, _ in picked if parsed.get(c["id"]) != (canonical_setup(c["setup"]), c["final"])]
    if bad:
        sys.exit("%s.sage: %d rows don't round-trip through the scoreboard parser: %s" % (name, len(bad), bad[:10]))


def make_rows():
    cases, sage, _, out = classify()
    triage = load_triage()
    plain = lambda v: not (v[:1] in "!?" or v == "None" or " at 0x" in v or len(v) > 400)
    reviewed, candidates = [], []
    for e in out["fixed_in_sage"] + out["still_wrong_in_sage"]:
        c, v, t = cases[e["id"]], sage[e["key"]], triage.get(e["key"], {}).get("verdict")
        if t == "row_ok" and plain(v):
            reviewed.append((c, v))
        elif e in out["fixed_in_sage"] and t != "row_reject" and plain(v):
            candidates.append((c, v))
    for p in (reviewed, candidates):
        p.sort(key=lambda cv: (cv[0]["area"], cv[0]["number"], cv[0]["id"]))
    write_rows("rows", reviewed,
               "# REVIEWED rows from sagemath/sage open bug issues: an area owner checked each one (triage.json\n"
               "# verdict row_ok). Expected outputs are Sage 10.10's (rows.out). Ids cite the issue: i<issue>_<n>.\n")
    write_rows("candidates", candidates,
               "# UNREVIEWED candidates, NOT rows: fixed-in-Sage-10.10 cases whose expected output is Sage 10.10's,\n"
               "# which may itself be wrong. An owner reviews each (triage.json: row_ok promotes it to rows.sage,\n"
               "# row_reject drops it). Scores against these measure agreement with Sage, not correctness.\n")
    for old in ("expected.out",):
        if os.path.exists(os.path.join(HERE, old)):
            os.remove(os.path.join(HERE, old))
    print("rows: %d reviewed (rows.sage); candidates: %d unreviewed (candidates.sage)" % (len(reviewed),
                                                                                         len(candidates)))


def score_rows():
    cases = json.load(open(os.path.join(CACHE, "cases.json")))
    by_id = {c["id"]: c for c in cases}
    sb = load("sagebrush.json")["results"]
    with open(os.path.join(HERE, "scores.md"), "w") as f:
        f.write("# Sagebrush on the sage-issues rows\n\n")
        for name, what in (("rows", "REVIEWED rows (expected: Sage 10.10, checked by an owner)"),
                           ("candidates", "UNREVIEWED candidates: agreement with Sage 10.10, which may be wrong")):
            p = os.path.join(HERE, name + ".out")
            exp = dict(l.rstrip("\n").split("\t", 1) for l in open(p)) if os.path.exists(p) else {}
            per, fails = {}, {}
            for rid, want in exp.items():
                c = by_id[rid]
                got = sb.get(key(c))
                k = "?no-output" if got is None else run.kind(want, got)
                a = per.setdefault(c["area"], [0, 0])
                a[1] += 1
                if k is None:
                    a[0] += 1
                else:
                    fails.setdefault((c["area"], k), []).append(rid)
            t = sum(v[0] for v in per.values()), sum(v[1] for v in per.values())
            f.write("## %s\n\n%d / %d agree.\n\n" % (what, t[0], t[1]))
            if per:
                f.write("| area | agree | total |\n|---|---|---|\n")
                for area in sorted(per):
                    f.write("| %s | %d | %d |\n" % (area, per[area][0], per[area][1]))
                f.write("\nDifferences by area and kind:\n\n")
                for (area, k), ids in sorted(fails.items(), key=lambda kv: -len(kv[1])):
                    f.write("- %s, %s (%d): %s\n" % (area, k, len(ids), ", ".join(sorted(ids))))
            f.write("\n")
            print("%s: %d / %d agree" % (name, t[0], t[1]))


CREDENTIAL_ENV = re.compile(r"^(GH_|GITHUB_|AWS_|GOOGLE_|GCLOUD|CLOUDSDK_|CLOUDFLARE_|CF_API|AZURE_|SBCLOUD_)|"
                            r"TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|(^|_)KEYS?(_|$)|CREDENTIAL|PRIVATE_KEY", re.I)
SSH_OK = {"authorized_keys", "known_hosts", "known_hosts.old", "config", "environment"}
CREDENTIAL_PATHS = (".config/gh", ".config/gcloud", ".aws", ".azure", ".docker/config.json", ".netrc",
                    ".git-credentials", ".config/rclone", ".kube")


def credential_findings(env=None, home=None, metadata=True):
    """Names (never values) of the credentials this machine exposes to a case program.

    The cases are code taken from public issue text: they run only on an isolated machine with no credentials. A
    variable whose name looks like a credential, a private key in ~/.ssh, a CLI credential store in the home
    directory, or a cloud metadata service that hands out an account token are all refused."""
    env = os.environ if env is None else env
    home = os.path.expanduser("~") if home is None else home
    found = ["$" + k for k in sorted(env) if CREDENTIAL_ENV.search(k)]
    ssh = os.path.join(home, ".ssh")
    if os.path.isdir(ssh):
        found += ["~/.ssh/" + n for n in sorted(os.listdir(ssh)) if n not in SSH_OK and not n.endswith(".pub")]
    found += ["~/" + p for p in CREDENTIAL_PATHS if os.path.exists(os.path.join(home, p))]
    if metadata and cloud_account():
        found.append("cloud metadata service account")
    return found


def cloud_account():
    """Whether a GCE-style metadata server offers a service account (whose token any local program could fetch)."""
    import urllib.request
    req = urllib.request.Request("http://169.254.169.254/computeMetadata/v1/instance/service-accounts/",
                                 headers={"Metadata-Flavor": "Google"})
    try:
        with urllib.request.urlopen(req, timeout=1) as r:
            return bool(r.read().strip())
    except Exception:
        return False


def refuse_credentials():
    found = credential_findings()
    if found:
        sys.exit("refusing to run cases on a machine with credentials (run on an isolated machine with none): "
                 + ", ".join(found))


def main():
    what = sys.argv[1] if len(sys.argv) > 1 else ""
    fresh = "--fresh" in sys.argv
    # (collect refuses a machine with credentials before any case runs)
    if what == "sage":
        rt = runtime_id("sage")
        jobs = int(os.environ.get("SAGE_ISSUES_JOBS", "2"))
        collect([run.SAGE], "sage.json", rt, jobs=jobs, timeout=1200, row_timeout=60, fresh=fresh)
        # (second pass: reverse order, different chunks: catches nondeterminism and leaks)
        collect([run.SAGE], "sage-b.json", rt, jobs=jobs, timeout=1200, row_timeout=60, fresh=fresh, order=-1,
                chunk=CHUNK - 7)
    elif what == "sagebrush":
        cmd = sagebrush_cmd()
        collect(cmd, "sagebrush.json", runtime_id("sagebrush", cmd), jobs=int(
            os.environ.get("SAGE_ISSUES_JOBS", "2")), timeout=900, row_timeout=60, fresh=fresh)
    elif what == "lists":
        lists()
    elif what == "rows":
        make_rows()
    elif what == "score":
        score_rows()
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
