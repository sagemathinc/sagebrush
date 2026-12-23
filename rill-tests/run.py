"""Rill's corpus of recorded R outputs (design/rill.md §7).

    python3 rill-tests/run.py --verify              # provenance complete, every output's hash recorded
    python3 rill-tests/run.py --regen [FILE ...]    # re-record from the oracle, files given or all
    python3 rill-tests/run.py --regen --all         # an oracle bump: re-record everything

A case file is rill-tests/<area>/test_<n>.R or rill-tests/intro/ch<n>.R. Cases
are separated by lines "#-- <id>" (lines before the first are comments). Its
outputs are in the adjoining .out.json, written only by --regen from the
oracle: each case's stdout, stderr and exit
status from a fresh `Rscript --vanilla -` with the pinned environment
(oracle.py). rill-tests/PROVENANCE.json records the oracle's environment, as
recorded from inside the runs, and the sha256 of every case file and output.

Held-out files (rill-tests/heldout/<phase>/) are frozen by their SHA256SUMS
once committed: --regen refuses to touch a frozen held-out file (a needed fix
becomes a new visible case, design/rill.md §7.4).

The oracle is R 4.5.3: with RILL_ORACLE_RSCRIPT set to an Rscript on this
machine, that R run locally, in a minimal environment (the same oracle.py
and pinned settings; its environment record must match PROVENANCE.json's);
else over ssh on RILL_ORACLE_HOST.  With neither, --regen refuses.

An oracle bump (a new R or package version) re-records everything with
--all, in one PR that shows the diff and updates KNOWN.json; --regen of some
files refuses if the oracle's environment record no longer matches the one in
PROVENANCE.json.
"""
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
PROV = os.path.join(HERE, "PROVENANCE.json")
HOST = os.environ.get("RILL_ORACLE_HOST")
# (phase D's case files attach dplyr, tidyr and tibble: recorded only with an oracle that has them; so is a fuzzer's
# kept row that attaches one, by library() or require(), the name quoted or not, while a base-R row records with any
# oracle; a comment attaches nothing)
PACKAGE_AREA = "rill-tests/dplyr/"
PACKAGE_ATTACH = re.compile(r"""\b(?:library|require|requireNamespace|loadNamespace)\(\s*(?:package\s*=\s*)?["']?(?:dplyr|tidyr|tibble|tidyverse)\b""")
PACKAGE_NEEDS = ("dplyr", "tidyr", "tibble", "pillar", "tidyverse")


def _code_of(text):
    """R source without its comments: a # outside a string starts one."""
    out = []
    for line in text.split("\n"):
        quote, kept = None, []
        for i, ch in enumerate(line):
            if quote:
                if ch == quote and line[i - 1] != "\\":
                    quote = None
            elif ch in "\"'`":
                quote = ch
            elif ch == "#":
                break
            kept.append(ch)
        out.append("".join(kept))
    return "\n".join(out)


def uses_packages(f, path):
    return f.startswith(PACKAGE_AREA) or (f.startswith("rill-tests/fuzz/") and bool(PACKAGE_ATTACH.search(_code_of(open(path).read()))))


# (a local oracle: an Rscript on this machine, run without ssh)
LOCAL = os.environ.get("RILL_ORACLE_RSCRIPT")
RSCRIPT = LOCAL or "~/sbm-r/env/bin/Rscript"
REMOTE = "~/sbm-r/rill-oracle"
RECORD_KEYS = ["R.version.string", "platform", "locale", "timezone", "options", "namespaces"]


def sha256(path):
    return hashlib.sha256(open(path, "rb").read()).hexdigest()


def rel(path):
    return os.path.relpath(os.path.abspath(path), ROOT).replace(os.sep, "/")


def case_files():
    out = []
    intro = os.path.join(HERE, "intro")
    for d, _, fs in os.walk(HERE):
        for f in fs:
            if ((f.startswith("test_") and f.endswith(".R"))
                    or (d == intro and re.fullmatch(r"ch[0-9]+\.R", f))):
                out.append(os.path.join(d, f))
    return sorted(out)


def parse_cases(path):
    """[(id, code)] of a case file; ids are unique in the file."""
    cases, cur, cid = [], [], None
    for line in open(path, encoding="utf-8"):
        if line.startswith("#--"):
            if cid is not None:
                cases.append((cid, "".join(cur)))
            cid, cur = line[3:].strip(), []
            if not cid:
                raise SystemExit("%s: a case separator without an id" % rel(path))
        elif cid is not None:
            cur.append(line)
    if cid is not None:
        cases.append((cid, "".join(cur)))
    ids = [c[0] for c in cases]
    if len(set(ids)) != len(ids):
        raise SystemExit("%s: repeated case ids" % rel(path))
    if not cases:
        raise SystemExit("%s: no cases" % rel(path))
    return cases


def out_path(path):
    return path[:-2] + ".out.json"


def heldout_dir(path):
    r = rel(path).split("/")
    return os.path.join(ROOT, *r[:3]) if len(r) > 3 and r[1] == "heldout" else None


def frozen(path):
    """Whether a held-out file is frozen (its directory's SHA256SUMS exists and lists it)."""
    d = heldout_dir(path)
    if d is None or not os.path.exists(os.path.join(d, "SHA256SUMS")):
        return False
    names = [l.split()[-1] for l in open(os.path.join(d, "SHA256SUMS"), encoding="utf-8") if l.strip()]
    return os.path.basename(path) in names


def load_prov():
    if os.path.exists(PROV):
        return json.load(open(PROV, encoding="utf-8"))
    return {"format": "rill-provenance", "v": 1, "oracle": None, "files": {}}


def write_json(path, obj):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1, sort_keys=True)
        f.write("\n")


def ssh(cmd):
    p = subprocess.run(["ssh", "-o", "BatchMode=yes", HOST, cmd], capture_output=True, text=True)
    if p.returncode:
        raise SystemExit("oracle host: %s\n%s" % (cmd, p.stderr[-2000:]))
    return p.stdout


def regen(paths, everything):
    prov = load_prov()
    if everything:
        paths = case_files()
    elif not paths:
        paths = case_files()
    paths = [os.path.abspath(p) for p in paths]
    for p in paths:
        if frozen(p):
            raise SystemExit("%s is a frozen held-out file: add a new visible case instead (design/rill.md §7.4)" % rel(p))
    cases = [{"file": rel(p), "id": cid, "code": code} for p in paths for cid, code in parse_cases(p)]
    with tempfile.TemporaryDirectory() as d:
        cj = os.path.join(d, "cases.json")
        write_json(cj, cases)
        rj = os.path.join(d, "results.json")
        if LOCAL:
            tmp = os.path.join(d, "tmp")
            os.mkdir(tmp)
            # (a minimal environment: nothing of the caller's, such as R_LIBS, reaches R; oracle.py adds the pinned
            # LC_ALL and TZ)
            env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "HOME": os.environ.get("HOME", d), "TMPDIR": tmp}
            with open(rj, "w", encoding="utf-8") as out:
                subprocess.run([sys.executable, os.path.join(HERE, "oracle.py"), LOCAL, cj], stdout=out, check=True, env=env)
            results = json.load(open(rj, encoding="utf-8"))
        elif HOST:
            results = remote(cj, rj)
        else:
            raise SystemExit("no oracle: set RILL_ORACLE_RSCRIPT to a local R 4.5.3 Rscript, or RILL_ORACLE_HOST to a host with one")
    return record_results(prov, paths, cases, results, everything)


def remote(cj, rj):
    """The cases in cj run on the oracle host over ssh; the results read back from rj."""
    ssh("mkdir -p %s && rm -f %s/cases.json %s/results.json" % (REMOTE, REMOTE, REMOTE))
    for f in (os.path.join(HERE, "oracle.py"), cj):
        subprocess.run(["scp", "-q", f, "%s:%s/" % (HOST, REMOTE.replace("~/", ""))], check=True)
    ssh("cd %s && TMPDIR=$HOME/sbm-r/tmp python3 oracle.py %s cases.json > results.json" % (REMOTE, RSCRIPT))
    subprocess.run(["scp", "-q", "%s:%s/results.json" % (HOST, REMOTE.replace("~/", "")), rj], check=True)
    return json.load(open(rj, encoding="utf-8"))


# R's own source must not reach a recorded file (rill-tests/README.md, "Clean room").  An error or warning header names
# the call that failed, and that can be a line inside one of R's functions.  Such a header is recorded without its call,
# as R writes a condition that has none ("Error: <message>"), and so is Rill's (design/rill.md, "Condition calls").
PRINTED = ("<bytecode", "<environment: namespace:", ".Internal(", ".External", ".Call(")
# (a header's call ends at the first " :" outside its strings, or at the first one where R cut a string short)
CALL = r"""((?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`[^`\n]*`|[^"'`\n])*?|.*?)"""
ERROR_HEADER = re.compile(r"(?m)^Error in " + CALL + r" : (?:\n  )?")
# (a message's further lines are indented)
WARNING_HEADER = re.compile(r"(?m)^((?:\d+: | {0,2}))In (?!addition: )" + CALL + r" :(?: |\n  )(.*(?:\n  (?!In ).*)*)$")
CONDITION = re.compile(r"<simple\w+ in (.*?): ")
TOKEN = re.compile(r""""(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'"""
                   r"""|`[^`]*`|%[^%\s]*%|(?:0x[\da-fA-F]+|\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)[Li]?(?P<number>)"""
                   r"""|[^\W\d][\w.]*|\.[\w.]*|<<-|<-|\|\||&&|[<>=!]=|:=|\|>|\S""")
# (words any call may show for a value: R writes the values of a method's or do.call()'s arguments with them)
VALUE_WORDS = {"c", "list", "NULL", "TRUE", "FALSE", "NA", "NA_integer_", "NA_real_", "NA_character_", "NA_complex_", "NaN", "Inf",
               "logical", "integer", "numeric", "character", "in", "-", "+", ":"}
OPERATORS = {"+", "-", "*", "/", "^", "%%", "%/%", "==", "!=", "<", ">", "<=", ">=", "&", "|", "!"}


def _tokens(text):
    """The names, strings and operators of R code, without its comments, numbers and brackets."""
    out = []
    # (R writes 2i as 0+2i)
    for m in TOKEN.finditer(re.sub(r"(?<![\w.])0\+([\d.]+(?:e[+-]?\d+)?i)", r"\1", _code_of(text))):
        t = m.group(0)
        if m.group("number") is None and t not in "()[]{},;":
            out.append('"_"' if t == "_" else t.strip("`") if t[0] == "`" else '"' + t[1:-1].replace("\\", "") + '"' if t[0] in "'\"" and len(t) > 1 else t)
    return out


def own_call(code, call):
    """Whether a header's call is the program's own.  R writes such a call with its own spacing and numbers, with the
    values of its arguments (do.call(), a method of a group), or for the method it chose (print.foo(x)); every name in
    it is then one the program has.  Any other call is a line of one of R's functions."""
    call = call.strip()
    # (rlang's headers name the verb only, `mutate()`; ?lapply documents FUN(X[[i]], ...); the evaluator makes
    # `f<-`(`*tmp*`, ...) and `*tmp*`[[i]] from the program's own assignment, R Language Definition 3.4.4)
    if not call or re.match(r"`[\w.]+\(\)`:?$|FUN\(X\[\[i\]\], \.\.\.\)$|`[^`]*<-[^`]*`\(`\*tmp\*`,|`\*tmp\*`(?:\$|@|\[)", call):
        return True
    mine, theirs = _tokens(code), _tokens(call)
    words = set(mine) | {w for t in mine if t[0] == '"' for w in re.findall(r"[^\W\d][\w.]*|\.[\w.]+", t)} | {
        t[1:-1] for t in mine if t[0] == '"'} | VALUE_WORDS | ({"["} if "[" in code else set())
    n = len(theirs)
    head = re.match(r"(`[^`]*`|[^\W\d][\w.]*|\.[\w.]+)\(", call)
    if head is None:
        # (an operator's call: the same names and operators in the same order; `if`(), `%o%`(, y): written as calls)
        return any(mine[i:i + n] == theirs for i in range(len(mine) - n + 1)) or \
            all(t in words for t in theirs) and any("`%s`" % t in code for t in theirs) or \
            call.startswith("(function") and all(t in words for t in theirs)
    f = head.group(1).strip("`")
    # (a group's method: Ops's only where the program has an operator)
    method = any(f.startswith(w + ".") for w in words) or f.startswith(("Math.", "Summary.")) or \
        f.startswith("Ops.") and any(t in OPERATORS for t in mine)
    if f not in words and not method:
        return False
    # (a tag, name =, may be the method's own)
    return re.search(r"\(X\[\[i\]\], \.\.\.\)$", call) is not None or all(
        t in words or k + 1 < n and theirs[k + 1] == "=" or t == "=" or t[0] == '"' and re.search(r"\\[ux]", code)
        for k, t in enumerate(theirs) if k)


def plain_headers(code, text, failed=True):
    """text, a program's stderr, with the call taken out of every header that names one that isn't the program's;
    failed: the program ended in an error, the last one of text (try() wrote the others)."""
    last = max((m.start() for m in ERROR_HEADER.finditer(text)), default=None) if failed else None
    ended = []

    def error(m):
        if own_call(code, m.group(1)):
            return m.group(0)
        if m.start() != last:
            # (try()'s text for an error without a call)
            return "Error : "
        ended.append(1)
        return "Error: "

    # (R ends a warning that has no call with a space)
    def warning(m):
        return m.group(0) if own_call(code, m.group(2)) else m.group(1) + m.group(3) + " "

    text = ERROR_HEADER.sub(error, text)
    if ended:
        # (the line after the message; a message may have such a line of its own)
        i = max(text.rfind("\nCalls: "), -1)
        if i >= 0:
            text = text[:i + 1] + text[text.find("\n", i + 1) + 1:]
    return WARNING_HEADER.sub(warning, text)


def shows_r_source(code, output):
    """Whether output still may show source of one of R's own functions: a printed function's marks, or a call in a
    printed condition."""
    return any(m in output and m not in code for m in PRINTED) or \
        any(not own_call(code, c) for c in CONDITION.findall(output) + ERROR_HEADER.findall(output))


def record_results(prov, paths, cases, results, everything):
    if len(results) != len(cases):
        raise SystemExit("oracle returned %d results for %d cases" % (len(results), len(cases)))
    records = set(r["provenance"] for r in results)
    if None in records or len(records) != 1:
        raise SystemExit("the oracle's environment record is missing or differs between runs: %d distinct" % len(records))
    record = json.loads(records.pop())
    missing = [k for k in RECORD_KEYS if k not in record]
    if missing:
        raise SystemExit("the oracle's environment record lacks %s" % missing)
    if prov["oracle"] and prov["oracle"]["record"] != record and not everything:
        raise SystemExit("the oracle's environment changed (an oracle bump): re-record everything with --regen --all")
    by_file, codes = {}, {rel(p): dict(parse_cases(p)) for p in paths}
    for r in results:
        by_file.setdefault(r["file"], []).append({"id": r["id"], "stdout": r["stdout"], "stderr": plain_headers(
            codes[r["file"]].get(r["id"], ""), r["stderr"], r["status"] != 0), "status": r["status"]})
    # (every selected file is checked before any output is written: a rejected regeneration leaves every output and
    # PROVENANCE.json as they were, #16065)
    more = results[0].get("extra") or {}
    packaged = {}
    for p in paths:
        f = rel(p)
        if not by_file.get(f):
            raise SystemExit("the oracle returned no results for %s" % f)
        if uses_packages(f, p):
            # (a case file that attaches packages: their versions, the C library and the locale it was recorded
            # with, oracle.py's extra record)
            need = [k for k in PACKAGE_NEEDS if not more.get("packages", {}).get(k)]
            if need:
                raise SystemExit("%s needs %s installed in the oracle" % (f, ", ".join(need)))
            packaged[f] = {"packages": more["packages"], "glibc": more["glibc"], "locale": more["locale"]}
    # (the message names the cases only, never the text)
    shown = ["%s#%s" % (f, c["id"]) for f, cs in by_file.items() for c in cs
             if shows_r_source(codes[f].get(c["id"], ""), c["stdout"] + "\n" + c["stderr"])]
    if shown:
        raise SystemExit("nothing recorded: R's output may show source of its own functions; use conditionMessage(e) in: %s" % ", ".join(shown))
    if everything:
        prov["files"] = {}
    # (entries for case files that no longer exist are dropped: a renamed or removed file)
    prov["files"] = {f: e for f, e in prov["files"].items() if os.path.exists(os.path.join(ROOT, f))}
    for p in paths:
        f = rel(p)
        write_json(out_path(p), {"format": "rill-out", "v": 1, "file": f, "cases": by_file[f]})
        prov["files"][f] = {"r_sha256": sha256(p), "out_sha256": sha256(out_path(p)), "cases": len(by_file[f])}
        if f in packaged:
            prov["files"][f].update(packaged[f])
    prov["oracle"] = {"host": "local" if LOCAL else HOST, "rscript": "Rscript (local)" if LOCAL else RSCRIPT, "env": {"LC_ALL": "C.UTF-8", "TZ": "UTC"},
                      "record": record, "oracle_py_sha256": sha256(os.path.join(HERE, "oracle.py")),
                      "run_py_sha256": sha256(os.path.abspath(__file__))}
    write_json(PROV, prov)
    print("recorded %d cases in %d files" % (len(results), len(paths)))


def verify():
    """The same checks as test/rill-provenance.test.ts, for local use."""
    prov = load_prov()
    problems = []
    if not prov.get("oracle") or any(k not in prov["oracle"].get("record", {}) for k in RECORD_KEYS):
        problems.append("PROVENANCE.json: the oracle's environment record is missing or incomplete")
    files = {rel(p) for p in case_files()}
    for f in sorted(files | set(prov["files"])):
        p = os.path.join(ROOT, f)
        e = prov["files"].get(f)
        if e is None:
            problems.append("%s: not in PROVENANCE.json (record it with --regen)" % f)
            continue
        if f not in files:
            problems.append("%s: in PROVENANCE.json but missing" % f)
            continue
        if not os.path.exists(out_path(p)):
            problems.append("%s: no recorded output" % f)
            continue
        if sha256(p) != e["r_sha256"]:
            problems.append("%s: changed since it was recorded (re-record it with --regen)" % f)
        if sha256(out_path(p)) != e["out_sha256"]:
            problems.append("%s: its output differs from the recorded hash (outputs come only from --regen)" % rel(out_path(p)))
        ids = [c[0] for c in parse_cases(p)]
        got = [c["id"] for c in json.load(open(out_path(p), encoding="utf-8"))["cases"]]
        if ids != got:
            problems.append("%s: case ids differ from its output's" % f)
    ignored = subprocess.run(["git", "-C", ROOT, "check-ignore", "--stdin"], input="\n".join(rel(p) for p in case_files()),
                             capture_output=True, text=True).stdout.split()
    for f in ignored:
        problems.append("%s: ignored by .gitignore, so it would not be committed (rename its directory)" % f)
    # (every file PROVENANCE.json names, and its output, must be tracked by git: an untracked or ignored area
    # passes here but is missing from the commit, as rill-tests/dist/ was under .gitignore's "dist/")
    named = [f for f in prov["files"]] + [f[:-2] + ".out.json" for f in prov["files"]]
    tracked = set(subprocess.run(["git", "-C", ROOT, "ls-files", "--", "rill-tests"], capture_output=True, text=True).stdout.split())
    for f in named:
        if f not in tracked:
            problems.append("%s: not tracked by git (git add it; check .gitignore)" % f)
    for p in case_files():
        d = heldout_dir(p)
        if d and os.path.exists(os.path.join(d, "SHA256SUMS")):
            for line in open(os.path.join(d, "SHA256SUMS"), encoding="utf-8"):
                if line.strip():
                    h, name = line.split()
                    q = os.path.join(d, name)
                    if not os.path.exists(q) or sha256(q) != h:
                        problems.append("%s: does not match its frozen SHA256SUMS" % rel(q))
    for x in sorted(set(problems)):
        print(x)
    print("%d case files, %d problems" % (len(files), len(set(problems))))
    return 1 if problems else 0


def freeze(phase):
    """Write heldout/<phase>/SHA256SUMS over its case files and outputs (once, before the phase's code)."""
    d = os.path.join(HERE, "heldout", phase)
    names = sorted(f for f in os.listdir(d) if f.startswith("test_") and (f.endswith(".R") or f.endswith(".out.json")))
    if os.path.exists(os.path.join(d, "SHA256SUMS")):
        raise SystemExit("heldout/%s is already frozen" % phase)
    with open(os.path.join(d, "SHA256SUMS"), "w", encoding="utf-8") as f:
        for n in names:
            f.write("%s  %s\n" % (sha256(os.path.join(d, n)), n))
    print("froze heldout/%s: %d files" % (phase, len(names)))


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[:1] == ["--verify"]:
        sys.exit(verify())
    if a[:1] == ["--regen"]:
        regen([x for x in a[1:] if x != "--all"], "--all" in a)
        sys.exit(0)
    if a[:1] == ["--freeze"] and len(a) == 2:
        freeze(a[1])
        sys.exit(0)
    sys.exit(__doc__)
