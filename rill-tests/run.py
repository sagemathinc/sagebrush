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
# as R writes a condition that has none ("Error: <message>"), and so is Rill's (design/rill.md, "Condition calls").  A
# header stays whole only where its call is found, token for token, in the program (own_call).
PRINTED = ("<bytecode", "<environment: namespace:", ".Internal(", ".External", ".Call(")
# (a header's call ends at the first " :" outside its strings, or at the first one where R cut a string short)
CALL = r"""((?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`[^`\n]*`|[^"'`\n])*?|.*?)"""
ERROR_HEADER = re.compile(r"Error(?:(?: in " + CALL + r")? : (?:\n  )?|: )")
WARNING_REPORT = re.compile(r"(?:In addition: )?Warning message(s?):\n")
WARNING_HEADER = re.compile(r"In " + CALL + r" :(?: |\n  )")
# (options(warn = 1), or warning(immediate. = TRUE); one without a call is "Warning: <message>")
WARNING_NOW = re.compile(r"(?m)^Warning in " + CALL + r" :(?: |\n  )")
# (the same two for the last check, foreign_warnings: wherever they stand)
WARNING_ANYWHERE = re.compile(r"Warning in " + CALL + r" :(?: |\n  )")
WARNING_LINE = re.compile(r"(?m)^(?: *\d+: )?In " + CALL + r" :(?: |\n  )")
# (rlang's error header, the lines of its message, and its backtrace, which lists calls inside packages)
BACKTRACE = re.compile(r"(?m)^(Error(?: in [^\n]*)?:\n(?:(?!Error\b|Backtrace:$)[^\n]*\n)+?)Backtrace:\n(?: [^\n]*\n)*")
REPORT_END = re.compile(r"(?m)^(?:Error\b|In addition: |Warning message|Execution halted$)")
CONDITION = re.compile(r"<simple\w+ in (.*?): ")
CALL_START = re.compile(r"(?<![\w.`$@])(?:`[^`\n]+`|[^\W\d][\w.]*|\.[A-Za-z][\w.]*)\(")
TOKEN = re.compile(r""""(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'"""
                   r"""|`[^`]+`|%[^%\s]*%|(?P<number>(?:0[xX][\da-fA-F]+(?:\.[\da-fA-F]*)?(?:[pP][+-]?\d+)?|\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)[Li]?)"""
                   r"""|[^\W\d][\w.]*|\.[\w.]*|<<-|<-|->>|->|\|\||&&|[<>=!]=|:=|\|>|\\(?=\()|\n|\S""")
# (what a value is written with: do.call()'s arguments and those of a group's method stand in a header as values)
VALUE_WORDS = {"c", "list", "NULL", "TRUE", "FALSE", "NA", "NA_integer_", "NA_real_", "NA_character_", "NA_complex_", "NaN", "Inf",
               "logical", "integer", "numeric", "character", "-", "+", ":", "=", "(", ")", ",", "structure"}
ASSIGNMENTS = {"<-", "<<-", "=", "->", "->>"}
# (calls that a case's printed output may hold without the program's writing them, each read and judged: print()'s and
# str()'s notation, an lm summary's Pr(>|t|), the note at max.print)
NOTATION = ("attr", "Pr", "getOption", "factor", "num", "chr", "cplx", "int", "logi")
VECTORS = ("raw", "logical", "integer", "numeric", "character", "complex", "c")
HELP_PAGE = re.compile(r"(?m)^(\S+) +package:([\w.]+) +R Documentation$|^(?:Help files|Vignettes|Demos) with [^\u2018\u2019]{1,200}\u2018([^\u2018\u2019]*)\u2019")
# (demo(echo = FALSE) and example(echo = FALSE) print nothing of their own)
HELP_CALLS = ("?", "help", "help.search", "example", "demo")
LOOPS = ("for", "if", "while", "repeat")
OPERATORS = {"+", "-", "*", "/", "^", "%%", "%/%", "==", "!=", "<", ">", "<=", ">=", "&", "|", "!"}
CLOSING = {")": "(", "]": "["}


def _text(literal):
    """The text of a string literal, its escapes read as R reads them (?Quotes)."""
    def char(m):
        digits = m.group(1) or m.group(2) or m.group(3) or m.group(4) or m.group(5)
        if digits or m.group(6):
            n = int(digits, 16) if digits else int(m.group(6), 8)
            return chr(n) if n < 0x110000 else m.group(0)
        return {"n": "\n", "t": "\t", "r": "\r", "a": "\a", "b": "\b", "f": "\f", "v": "\v"}.get(m.group(7), m.group(7))
    return re.sub(r"\\(?:u\{([\da-fA-F]{1,4})\}|u([\da-fA-F]{1,4})|U\{([\da-fA-F]{1,8})\}|U([\da-fA-F]{1,8})|x([\da-fA-F]{1,2})"
                  r"|([0-7]{1,3})|(.))", char, literal[1:-1], flags=re.S)


def _tokens(text):
    """The tokens of R code as a header writes them, without comments, line ends, semicolons and braces: a number by its
    value, a string by its text, a name without its backticks."""
    out, called = [], set()
    # (R writes 2i as 0+2i)
    for m in TOKEN.finditer(re.sub(r"(?<![\w.])0(?:e\+00)?\+([\d.]+(?:e[+-]?\d+)?i)", r"\1", _code_of(text))):
        t = m.group(0)
        if m.group("number"):
            digits, unit = t.rstrip("Li"), "i" if t[-1] == "i" else ""
            # (to the 15 digits a header shows)
            v = float.fromhex(digits) if digits[:2] in ("0x", "0X") else float(digits)
            t = ("Inf" if v == float("inf") else "%.15g" % v) + unit
        elif len(t) > 1 and t[0] in "'\"":
            t = '"' + _text(t)
        elif t[0] == "`" and len(t) > 1:
            t = t[1:-1]
            called.add(len(out))
        elif t in ("\n", ";", "{", "}"):
            t = ";"
        elif t == "_":
            t = '"_'
        out.append({"\\": "function", "T": "TRUE", "F": "FALSE"}.get(t, t))
    # (a tag or a $ name may be quoted in the program, or by R)
    for k, t in enumerate(out):
        if t[0] == '"' and len(t) > 1 and (k + 1 < len(out) and out[k + 1] == "=" and k and out[k - 1] in "(," or k and out[k - 1] in ("$", "@")):
            out[k] = t[1:]
    # (R brackets a complex number, (0+2i) < 1: a number or a name alone in brackets loses them)
    k = 1
    while k < len(out) - 1:
        if out[k - 1] == "(" and out[k + 1] == ")" and out[k] not in "()[],=;" and (
                k < 2 or k - 2 not in called and not re.match(r"[\w.\"]|[)\]]", out[k - 2])):
            out[k - 1:k + 2] = [out[k]]
            called = {i - 2 if i > k else i for i in called}
        k += 1
    return [t for t in out if t != ";"]


def _strings(code):
    """The program's strings, as it prints them."""
    return [_text(m.group(0))
            for m in TOKEN.finditer(_code_of(code)) if len(m.group(0)) > 1 and m.group(0)[0] in "'\""]


def _own_header(code, m):
    """Whether m, a header found in a program's output, may stay as it is: its call is the program's, or the program has
    the header's text in a string, which it prints itself."""
    return m.group(1) is None or own_call(code, m.group(1)) or any(m.group(0).rstrip() in s for s in _strings(code))


def _writes_header(code, words):
    """Whether the program has words in a string: a header in its output may be its own text, put together from parts.
    One that _own_header doesn't find stays then, and the case is refused (shows_r_source), as nothing tells whose it is."""
    return any(words in s for s in _strings(code))


def _within(theirs, mine):
    """Whether theirs stands in mine, token for token."""
    n = len(theirs)
    return any(mine[i:i + n] == theirs for i in range(len(mine) - n + 1))


def _is_value(tokens):
    return all(t in VALUE_WORDS or t[0] in '"0123456789' or t in ("inf", "nan") or k + 1 < len(tokens) and tokens[k + 1] == "="
               for k, t in enumerate(tokens))


def _arguments(tokens):
    """The arguments in tokens, those after a call's opening parenthesis: each as its tokens; the last may be cut short."""
    out, cur, depth = [], [], 0
    for t in tokens:
        if depth == 0 and t in (",", ")"):
            out.append(cur)
            cur = []
            if t == ")":
                return out, True
            continue
        depth += (t in "([") - (t in ")]")
        cur.append(t)
    return [*out, cur], False


def _targets(mine):
    """The tokens of each assignment's target in the program."""
    for k, t in enumerate(mine):
        if t in ("->", "->>"):
            # (value -> x[i]: the name after the arrow, with the brackets and $ names that follow it)
            i = k + 2
            while i < len(mine):
                if mine[i] in ("$", "@", "::"):
                    i += 2
                    continue
                if mine[i] not in ("(", "["):
                    break
                depth = 0
                while i < len(mine):
                    depth += (mine[i] in ("(", "[")) - (mine[i] in CLOSING)
                    i += 1
                    if depth == 0:
                        break
            yield mine[k + 1:i]
            continue
        if t not in ASSIGNMENTS or not k:
            continue
        i = k
        while i > 0:
            if mine[i - 1] in CLOSING:
                depth = 0
                while i > 0:
                    i -= 1
                    depth += (mine[i] in CLOSING) - (mine[i] in ("(", "["))
                    if depth == 0:
                        break
                # (what is before the bracket: a function's name, or the value subset)
                if i > 0 and (re.match(r"[\w.\"]", mine[i - 1]) or mine[i - 1] in CLOSING or mine[i] == "["):
                    if mine[i - 1] in CLOSING:
                        continue
                    i -= 1
            else:
                i -= 1
            if i > 1 and mine[i - 1] in ("$", "@", "::"):
                i -= 1
                continue
            break
        if i < k:
            yield mine[i:k]


def own_call(code, call, header=True):
    """Whether a header's call (header false: one in printed output) is the program's own: written in it, token for
    token, or made by R's documented rules from a call in it.  Those are: a method R chose, with the arguments as written or as values (print.foo(x),
    Summary.Date(c(1, 2), na.rm = FALSE)); do.call()'s call of a named function with values; `f<-`(`*tmp*`, ...) and
    `*tmp*`[[i]] for an assignment to f(x) or x[[i]] (R Language Definition 3.4.4); FUN(X[[i]], ...) (?lapply); and
    rlang's `verb()`.  Any other call is a line of one of R's functions."""
    call = call.strip()
    if not call or call == "FUN(X[[i]], ...)":
        return True
    mine, theirs = _tokens(code), _tokens(call)
    if _is_value(theirs) or _within(theirs, mine):
        return True
    for arrow, written in (("<-", "->"), ("<<-", "->>")):
        # (R keeps value -> x[1] as x[1] <- value)
        if arrow in theirs and written in mine:
            k = theirs.index(arrow)
            if _within([*theirs[k + 1:], written, *theirs[:k]], mine):
                return True
    words = set(mine) | {t[1:] for t in mine if t[0] == '"'} | {w for t in mine if t[0] == '"' for w in re.findall(r"[^\W\d][\w.]*", t)}
    verb = re.fullmatch(r"`([\w.]+)\(\)`:?", call)
    if verb:
        return verb.group(1) in words
    if theirs[0] == "*tmp*":
        rest = theirs[1:] or [""]
        return any(_within(rest, t) or rest[0] in t and _is_value(rest[1:]) for t in _targets(mine))
    if theirs[0] == "(" and theirs[1:2] == ["function"]:
        # (do.call() of a function without a name: the function as written, and its arguments)
        depth = 0
        for k, t in enumerate(theirs):
            depth += (t == "(") - (t == ")")
            if depth == 0:
                return _within(theirs[1:k], mine) and _own_arguments(theirs[k + 2:], mine, False)
        return _within(theirs[1:], mine)
    if theirs[1:2] != ["("] or theirs[0] in LOOPS or not re.match(r"`|[^\W\d]|\.", call):
        # (an operator the program calls by its name: `for`(i, 1:3), do.call("+", list(1, "a")))
        named = [t for t in theirs if t in LOOPS or not re.match(r"[\w.\"]", t)]
        return any('"' + t in mine or "`%s`" % t in code for t in named) and _is_value(
            [t for t in theirs if t not in words and t != "in"])
    f, assigned = theirs[0], theirs[2:3] == ["*tmp*"]
    if assigned:
        name = f[:f.index("<-")] if "<-" in f else f
        name = ["[", "["] if name == "[[" else [name]
        return any(_within(name, t) for t in _targets(mine)) and _own_arguments(theirs[3:], mine, False)
    group = f.split(".")[0] in ("Math", "Summary") or f.startswith("Ops.") and any(t in OPERATORS for t in mine)
    method = f in words or f == "NA" and "NA_character_" in words or group or any(f.startswith(w + ".") for w in words)
    dispatched = any(f.startswith(w + ".") and _within([w, "("], mine) for w in words)
    if header and _within([f, "("], mine) and not (group or dispatched or "do.call" in mine or _within(["|>", f, "("], mine)):
        # (a call to a function the program calls itself, with other arguments than it writes: not the program's call)
        return False
    return method and _own_arguments(theirs[2:], mine, method)


def _own_arguments(tokens, mine, method):
    if method and tokens == ["X", "[", "[", "i", "]", "]", ",", "...", ")"]:
        return True
    arguments, whole = _arguments(tokens)
    for a in arguments:
        if len(a) > 1 and a[1] == "=":
            a = a[2:]
        if not (_is_value(a) or _within(a, mine)):
            return False
    return True


def plain_headers(code, text, failed=True):
    """text, a program's stderr, with the call taken out of every header that names one that isn't the program's;
    failed: the program ended in an error, the last one of text (try() wrote the others)."""
    out, at, marks = [], 0, []
    # (a header's message is no header, so the rest of its line is passed over)
    m = ERROR_HEADER.search(text)
    while m:
        marks.append(m)
        end = text.find("\n", m.end())
        m = ERROR_HEADER.search(text, len(text) if end < 0 else end)
    for m in marks:
        if _own_header(code, m) or _writes_header(code, "Error in"):
            continue
        out.append(text[at:m.start()])
        at = m.end()
        if not failed or m is not marks[-1]:
            # (try()'s text for an error without a call)
            out.append("Error : ")
            continue
        out.append("Error: ")
        # (the line R adds after the message; a message may have such a line of its own)
        end = REPORT_END.search(text, m.end())
        body = text[at:end.start() if end else len(text)]
        lines = body.splitlines(True)
        if len(lines) > 1 and lines[-1].startswith("Calls: "):
            out.append("".join(lines[:-1]))
            at += len(body)
    text = "".join(out) + text[at:]
    if not _writes_header(code, "Backtrace"):
        text = BACKTRACE.sub(r"\1", text)
    if not _writes_header(code, "Warning in"):
        text = WARNING_NOW.sub(lambda m: m.group(0) if _own_header(code, m) else "Warning: ", text)
    return _plain_warnings(code, text)


def _message_end(code, entry):
    """Where the message of a report's last warning ends, in a program that writes to stderr itself: its first line, the
    lines after it that are indented, and those that a string of the program's has in the same place."""
    n = re.match(r"[^\n]*(?:\n  [^\n]*)*", entry).end()
    strings = _strings(code)
    while n + 1 < len(entry):
        start, end = entry.rfind("\n", 0, n) + 1, entry.find("\n", n + 1)
        end = len(entry) if end < 0 else end
        # (R indents the first line by two when it stands on its own)
        if not any(entry[start:end].lstrip() in s for s in strings):
            break
        n = end
    return n


def _plain_warnings(code, text):
    out, at = [], 0
    m = WARNING_REPORT.search(text)
    while m:
        end = REPORT_END.search(text, m.end())
        end = end.start() if end else len(text)
        body = text[m.end():end]
        starts = [0]
        if m.group(1):
            starts = []
            while True:
                k = re.compile(r"(?m)^ ?%d: " % (len(starts) + 1)).search(body, starts[-1] if starts else 0)
                if k is None:
                    break
                starts.append(k.end())
        # (without numbered entries it is no report: a message of the program's, kept whole)
        out.append(text[at:m.end()] + (body[:starts[0]] if starts else body))
        for i, s in enumerate(starts):
            last = i + 1 == len(starts)
            e = len(body) if last else body.rindex("\n", 0, starts[i + 1]) + 1
            entry = body[s:e]
            h = WARNING_HEADER.match(entry)
            if h and not _own_header(code, h) and not _writes_header(code, "Warning message"):
                entry = entry[h.end():]
                # (R ends a warning that has no call with a space.  A message's further lines run to the report's end,
                # or, where the program writes to stderr itself, as far as they are indented)
                n = entry.rfind("\n") if not last or not re.search(r"\bmessage\b|\bstderr\b|\bwarnings\b", code) else _message_end(
                    code, entry)
                n = len(entry) if n < 0 else n
                entry = entry[:n] + " " + entry[n:]
            out.append(entry)
            if not last:
                out.append(body[e:starts[i + 1]])
        at = end
        m = WARNING_REPORT.search(text, max(end, m.end()))
    return "".join(out) + text[at:]


# a statement that does nothing but ask for help, without its spaces, so that the page is all it prints: ?topic, ??topic,
# or help() of names and values (no call among them but c()'s); print() of it is taken off first
_ATOM = r"""[^()\[\]{}"'`]|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`[^`]*`"""
ASKS_HELP = re.compile(r"""(?:[\w.]+)?\?{1,2}(?:[\w.]+:::?)?(?:[\w.]+|"[^"]*"|'[^']*'|`[^`]*`)"""
                       r"|(?:utils::)?(?:help|help\.search|example|demo)\((?:%s|(?<=[(,=])c\((?:%s)*\))*\)" % (_ATOM, _ATOM))


def _asks_help(tokens):
    if tokens[:2] == ["print", "("] and tokens[-1] == ")":
        tokens = tokens[2:-1]
    return ASKS_HELP.fullmatch("".join(tokens)) is not None


def _help_last(code):
    """Whether nothing the program prints can stand after or between its help pages: from the first statement that names a
    help function on, each does nothing but ask for help."""
    depth, statements = 0, [[]]
    for m in TOKEN.finditer(_code_of(code)):
        t = m.group(0)
        depth += (t in ("(", "[", "{")) - (t in (")", "]", "}"))
        if depth == 0 and t in ("\n", ";"):
            statements.append([])
        elif t.strip():
            statements[-1].append(t)
    statements = [x for x in statements if x]
    first = next((k for k, x in enumerate(statements) if any(t in HELP_CALLS for t in x)), None)
    return first is not None and all(_asks_help(x) for x in statements[first:])


def plain_pages(output):
    """output with each help page it shows as one line, its topic and package, and the list ??topic finds as one line
    too.  Their end can't be told from what the program prints next, so each runs to the next one or to the end: nothing
    but help may be asked for after the first in a case (_help_last).  A search finds vignettes, demos and pages: one line for all."""
    heads = list(HELP_PAGE.finditer(output))
    if not heads:
        return output
    lines = ["[help page: %s, package %s]\n" % m.groups()[:2] if m.group(1) else "[help search: %s]\n" % " ".join(m.group(3).split()) for m in heads]
    return output[:heads[0].start()] + "".join(x for k, x in enumerate(lines) if not k or x != lines[k - 1])


def shows_page(output):
    """Whether output still shows R's documentation: overstruck headings, a page's title line, a package's
    information page, or a list of vignettes, demos or data sets."""
    return "_\b" in output or re.search(r"R Documentation *$|^\s*Information on package |^(?:Vignettes|Demos|Data sets) in package ", output, re.M) is not None


def shown_calls(output):
    """The calls that stand in output: name(...), with its brackets closed."""
    output = output.replace("\\n", "\n").replace('\\"', '"')
    for m in CALL_START.finditer(output):
        depth, quote = 0, None
        for k in range(m.end() - 1, min(len(output), m.end() + 2000)):
            ch = output[k]
            if quote:
                quote = None if ch == quote else quote
            elif ch in "\"'`":
                quote = ch
            elif ch in "([{":
                depth += 1
            elif ch in ")]}":
                depth -= 1
                if depth == 0:
                    yield output[m.start():k + 1]
                    break


def _notation(code, call):
    """Whether call, in a program's output, is how R writes a value: NOTATION;
    c() or list() of the program's own expressions; the end of a word before integer(0) and the like; or part of a
    string of the program's."""
    f, rest = call.split("(", 1)
    mine = _tokens(code)
    if f in NOTATION or any(t[0] == '"' and f + "(" in t for t in mine):
        return True
    arguments = _tokens(rest)
    if arguments == ["...", ")"] and f.strip("`") in mine:
        return True
    return f.endswith(VECTORS) and _is_value(arguments) or f in ("c", "list") and _own_arguments(arguments, mine, False)


def foreign_warnings(code, text):
    """The headers of text's warnings that name a call that isn't the program's.  It looks at the text as it is to be
    recorded and doesn't rely on how plain_headers() took it apart: each header of a report, numbered or not, and each
    immediate one, also after an unfinished line or word.  Where a report ends isn't asked, as a message may have a
    line that looks like its end: every header after the first report's start counts."""
    found = list(WARNING_ANYWHERE.finditer(text))
    report = WARNING_REPORT.search(text)
    if report:
        found += WARNING_LINE.finditer(text, report.end())
    return [m for m in found if not _own_header(code, m)]


# what a program writes to stderr with, by name
WRITES = re.compile(r"\b(?:message|packageStartupMessage|warning|stop|stderr|sink|simpleError|simpleWarning|simpleCondition|signalCondition"
                    r"|errorCondition|warningCondition)\b")


def _foreign_stderr(code, text):
    """Whether text, the stderr to be recorded of a program that writes there itself, has a call that isn't the
    program's.  (R's own messages name functions too: without such writing the headers are all there is to look at.)  Of
    a program that takes a condition's call as a value every line has to be the program's, or a header with its text."""
    if not WRITES.search(code):
        return False
    if any(not own_call(code, c, False) and not _notation(code, c) for c in shown_calls(text)):
        return True
    if not re.search(r"\bconditionCall\b|\blast\.warning\b", code):
        return False
    strings = _strings(code)
    for line in text.split("\n"):
        line = re.sub(r"^(?:Error|Warning)(?: in .*?)? ?: |^ ?\d+: ", "", line).strip()
        if line and not re.match(r"Calls: |Execution halted$|In addition: |Warning messages?:$|In .* :", line) and not own_call(
                code, line) and not any(line in s for s in strings):
            return True
    return False


def shows_r_source(code, stdout, stderr=""):
    """Whether a recorded case still may show source of one of R's own functions: a printed function's marks, a header or
    a printed condition with a call that isn't the program's, or such a call anywhere in its printed output or in what
    it writes to stderr."""
    both = stdout + "\n" + stderr
    if re.search(r"\bconditionCall\(|\blast\.warning\b|(?<!names\()\bwarnings\(", code) and not all(
            own_call(code, x) for x in stdout.split("\n") if not re.match(r"\s*$|NULL$|\[\[|\$|Warning message", x)):
        # (a warning's or an error's call as a value, which prints as any expression)
        return True
    return any(m in both and m not in code for m in PRINTED) or \
        any(not own_call(code, c) for c in CONDITION.findall(both)) or \
        any(not _own_header(code, m) for h in (ERROR_HEADER, WARNING_NOW) for m in h.finditer(both)) or \
        re.search(r"(?m)^Backtrace:$", both) is not None and not any(re.search(r"(?m)^Backtrace:$", x) for x in _strings(code)) or \
        _writes_header(code, "Backtrace") and BACKTRACE.search(stderr) is not None or \
        bool(foreign_warnings(code, stdout) or foreign_warnings(code, stderr)) or \
        any(not own_call(code, c, False) and not _notation(code, c) for c in shown_calls(stdout)) or _foreign_stderr(code, stderr)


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
        by_file.setdefault(r["file"], []).append({"id": r["id"], "stdout": plain_pages(r["stdout"]), "stderr": plain_headers(
            codes[r["file"]].get(r["id"], ""), r["stderr"], r["status"] != 0), "status": r["status"]})
    # (the message names the cases only, never the text)
    shown = ["%s#%s" % (f, c["id"]) for f, cs in by_file.items() for c in cs
             if shows_page(c["stdout"]) or re.search(r"(?m)^\[help (?:page|search): ", c["stdout"]) and not _help_last(codes[f].get(c["id"], "")) or shows_r_source(codes[f].get(c["id"], ""), c["stdout"], c["stderr"])]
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
        if uses_packages(f, p):
            # (a case file that attaches packages: their versions, the C library and the locale it was recorded
            # with, oracle.py's extra record)
            more = results[0].get("extra") or {}
            need = [k for k in PACKAGE_NEEDS if not more.get("packages", {}).get(k)]
            if need:
                raise SystemExit("%s needs %s installed in the oracle" % (f, ", ".join(need)))
            prov["files"][f].update({"packages": more["packages"], "glibc": more["glibc"], "locale": more["locale"]})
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
