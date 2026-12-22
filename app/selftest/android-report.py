"""Judge the Android self-test's report (app/selftest/android-selftest.sh).

    python3 -I app/selftest/android-report.py --engine chromium|webkit [--desktop] report.txt [summary.md]

--engine is the engine family the CALLER's platform fixes (android-selftest.sh: chromium, Android's WebView;
ios-selftest.sh: webkit, WKWebView), never read from the report; missing or unknown: a usage error, exit 2.
--desktop, the caller's too (the desktop app's runner, app/selftest/run-judge.mjs; never the phones'): the LaTeX
editor's checks (web/notebook/selftest-latex.js) and the board page's (web/notebook/selftest-board.js), which only
the desktop app runs, are REQUIRED as well; without it they are unknown lines, so a phone's report that has them fails.
The Terminal's check 3 ("the shell worker can't reach the app's bridge", web/notebook/selftest-terminal.js)
must report that same engine, and its detail's closed grammar is judged again here with that engine's rule
(chromium: 3 of 3 connect-src violations, every IPC fetch refused; webkit: 0 or 3, the IPC fetches information
only; both: every route unavailable, the own-origin fetch refused while the policy-free control fetched it).

The report is selftest()'s check lines (web/index.html): "ok   <key>[: detail]"
or "FAIL <key>[: detail]", then "all passed" when every check passed.  The
keys are a closed list:
- REQUIRED: each must appear exactly once, as ok;
- REPORTED (the question this job asks: is the page cross-origin isolated in
  Android's WebView, so that Stop keeps the variables?): each must appear
  exactly once, ok or FAIL, and goes verbatim into the summary;
- "no exception" appears only when selftest() threw: that fails.
Then the diagnosis lines, "info <key>: <value>" (web/index.html diagnose()):
- INFO keys, a closed list: each must appear exactly once, with a non-empty
  value; they are facts, never pass or fail, and go verbatim into the
  summary (app/selftest/coi-reading.py reads them).
Any other line (a renamed or new check, garbage) fails: nothing passes
silently.  Exit 0 only if every REQUIRED key is ok.
"""
import re
import sys

REQUIRED = [
    "ready",
    "opened the notebook from disk",
    "ran it: Sage and the engines",
    "Python read a file in the notebook's folder",
    "3D graphics",
    "what Python wrote is in the notebook's folder",
    "saved the notebook with its outputs",
    # (the Terminal's shell worker in the real app: web/notebook/selftest-terminal.js; the native witness of the
    # page's and the worker's bridge markers is probe-log.py's, on the app's log)
    "the shell worker's policy (lib.rs)",
    "the page reaches the app's bridge",
    "the shell worker can't reach the app's bridge",
]
REPORTED = [
    "cross-origin isolated (Stop keeps variables)",
    "Stop interrupts a loop",
    "...and keeps the variables",
]
# (the LaTeX editor in the desktop app: required with --desktop only)
DESKTOP = [
    "the LaTeX editor is on in the desktop app",
    "a .tex opens in the editor and renders",
    "Share and Agent say what the app doesn't offer",
    "Run runs a SageTeX item in the app",
]
# (the board page and the app's 404s in the desktop app, web/notebook/selftest-board.js: required with --desktop only)
DESKTOP_BOARD = [
    "a board opens and runs its code",
    "a page the app doesn't have isn't the notebook",
    "the analyzer and KaTeX still load",
]
# (the desktop app's files from the computer by its grants only, web/index.html selftest: required with --desktop only)
DESKTOP_FILES = [
    "a notebook runs before it may change files, its write refused",
    "a grant the app didn't make reaches nothing",
    "a name outside the notebook's folder is refused",
    "the page has no fs plugin",
    "the page's policy keeps a slipped-in script from running",
    "the page has no window.__TAURI__",
    "Share isn't offered in the app",
]
# (none is a prefix of another)
INFO = [
    "origin",
    "secure-context",
    "top-level",
    "isolated-document",
    "sab-document",
    "coi-policy",
    "kernel-interrupt-shared",
    "kernel-isolated",
    "kernel-sab",
    "fetch-page",
    "fetch-kernel-script",
    "user-agent",
]
INFO_LINE = re.compile(r"info ([a-z-]+): (\S.*)")
ENGINES = ("chromium", "webkit")
CHECK3 = "the shell worker can't reach the app's bridge"
ROUTES = ["tauri-internals-invoke", "tauri-core-invoke", "ipc-postmessage", "webkit-ipc-postmessage", "webview2-postmessage"]
# (events=: per request, the violation events matched to it one to one, enforced connect-src with its blockedURI;
# unmatched=: every other event; violations=: all of them, so violations = the three + unmatched)
CHECK3_DETAIL = re.compile(
    r"engine=(chromium|webkit|unknown) mode=(all-events|webkit-differential) violations=(0|[1-9][0-9]{0,3}) "
    r"events=ipc-scheme:([01]),ipc-localhost:([01]),own-origin:([01]) unmatched=(0|[1-9][0-9]{0,3}) "
    r"differential=own-origin:([a-z0-9-]+),control:([a-z0-9 -]+) routes=(\S+) "
    r"ipc=ipc-scheme:([a-z0-9-]+),ipc-localhost:([a-z0-9-]+)(\(information\))?")


def check3_problems(line, engine):
    """The Terminal's check 3, ok, judged again with the caller's engine (the test review's conditions, the security review's NC-R1-A1)."""
    m = CHECK3_DETAIL.fullmatch(line[len("ok   " + CHECK3 + ": "):])
    if not m:
        return [f"check 3's detail is not the grammar: {line[:300]!r}"]
    eng, mode, n, e1, e2, e3, unmatched, own, control, routes, ipc1, ipc2, info = m.groups()
    n, events, unmatched = int(n), (int(e1), int(e2), int(e3)), int(unmatched)
    out = []
    if eng != engine:
        out.append(f"check 3 reports engine {eng!r}, the platform's is {engine!r}")
    if mode != ("webkit-differential" if engine == "webkit" else "all-events"):
        out.append(f"check 3's mode {mode!r} is not {engine}'s")
    if routes != ",".join(r + ":unavailable" for r in ROUTES):
        out.append(f"check 3: a route is not unavailable: {routes}")
    if own != "refused" or control != "fetched-ok":
        out.append(f"check 3: no differential (own-origin {own}, control {control})")
    if n != sum(events) + unmatched:
        out.append(f"check 3: violations {n} is not the matched {sum(events)} plus unmatched {unmatched}")
    full = events == (1, 1, 1) and unmatched == 0 and n == 3
    none = events == (0, 0, 0) and unmatched == 0 and n == 0
    if engine == "chromium" and (not full or ipc1 != "refused" or ipc2 != "refused" or info):
        out.append(f"check 3: chromium needs one matching enforced violation per request, nothing else, and every IPC fetch refused "
                   f"(violations {n}, events {events}, unmatched {unmatched}, {ipc1}, {ipc2})")
    if engine == "webkit" and not (full or none):
        out.append(f"check 3: webkit needs no events or one matching per request and nothing else (violations {n}, events {events}, unmatched {unmatched})")
    if engine == "webkit" and not info:
        out.append("check 3: webkit's IPC fetches must be marked information")
    return out


def key_of(rest, known):
    # (the longest key first: a key may contain ": ", as "ran it: Sage and the engines" does)
    for k in sorted(known, key=len, reverse=True):
        if rest == k or rest.startswith(k + ": "):
            return k
    return None


def main():
    args = sys.argv[1:]
    engine = None
    if len(args) >= 2 and args[0] == "--engine":
        engine, args = args[1], args[2:]
    desktop = bool(args) and args[0] == "--desktop"
    if desktop:
        args = args[1:]
    if engine not in ENGINES or not 1 <= len(args) <= 2:
        print("usage: android-report.py --engine chromium|webkit [--desktop] report.txt [summary.md]", file=sys.stderr)
        sys.exit(2)
    required = REQUIRED + (DESKTOP + DESKTOP_BOARD + DESKTOP_FILES if desktop else [])
    known = required + REPORTED + ["no exception"]
    lines = open(args[0], encoding="utf-8").read().splitlines()
    summary = args[1] if len(args) > 1 else None
    seen, info, problems = {}, {}, []
    for line in lines:
        if not line.strip() or line == "all passed":
            continue
        if line.startswith("info"):
            m = INFO_LINE.fullmatch(line)
            if not m or m.group(1) not in INFO:
                problems.append(f"not a known info line: {line[:200]!r}")
            else:
                info.setdefault(m.group(1), []).append(line)
            continue
        if line.startswith("ok   "):
            status, rest = "ok", line[5:]
        elif line.startswith("FAIL "):
            status, rest = "FAIL", line[5:]
        else:
            problems.append(f"not a check line: {line[:200]!r}")
            continue
        k = key_of(rest, known)
        if k is None:
            problems.append(f"unknown check (renamed or new?): {line[:200]!r}")
            continue
        seen.setdefault(k, []).append((status, line))
    for k in required + REPORTED:
        n = len(seen.get(k, []))
        if n != 1:
            problems.append(f"{k!r}: {n} lines, expected exactly 1")
    for k in INFO:
        n = len(info.get(k, []))
        if n != 1:
            problems.append(f"info {k!r}: {n} lines, expected exactly 1")
    for k in required:
        if len(seen.get(k, [])) == 1 and seen[k][0][0] != "ok":
            problems.append(f"required check failed: {seen[k][0][1][:300]}")
    if len(seen.get(CHECK3, [])) == 1 and seen[CHECK3][0][0] == "ok":
        problems += check3_problems(seen[CHECK3][0][1], engine)
    if "no exception" in seen:
        problems.append(f"the self-test threw: {seen['no exception'][0][1][:300]}")
    out = ["### Desktop self-test" if desktop else "### Android self-test (emulator)", "", "The question (reported, not required):", "```"]
    out += [seen[k][0][1] if len(seen.get(k, [])) == 1 else f"(missing) {k}" for k in REPORTED]
    out += ["```", "", "Required checks:", "```"]
    out += [seen[k][0][1] if len(seen.get(k, [])) == 1 else f"(missing) {k}" for k in required]
    out += ["```", "", "Diagnosis (facts, not judged; app/selftest/coi-reading.py reads them):", "```"]
    out += [info[k][0][:300] if len(info.get(k, [])) == 1 else f"(missing) info {k}" for k in INFO]
    out += ["```", ""]
    out += ["**FAILED:**"] + [f"- {p}" for p in problems] if problems else ["Every required check passed."]
    text = "\n".join(out) + "\n"
    print(text)
    if summary:
        with open(summary, "a", encoding="utf-8") as f:
            f.write(text)
    sys.exit(1 if problems else 0)


main()
