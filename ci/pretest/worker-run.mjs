#!/usr/bin/env node
// The pretest worker's run (design: the pretest service, §1 "On the worker").  It runs on a fresh worker VM as the
// unprivileged PR uid, started by the controller over SSH:
//
//   sudo -n -u pr -- /usr/bin/node /opt/pretest/worker-run.mjs --repo URL --master SHA --head SHA --tree TREE
//       --jobs a,b,c [--jobs d,e] --out /var/lib/pretest/result.json [--dir /var/lib/pretest/repo] [--long]
//       [--ci-local FILE] [--tmp DIR] [--wasm-dir DIR] [--engine-build]
//
// (--ci-local lays a trusted ci-local.py over M's, for merges whose own one predates --list-json and --report-json.
// --tmp is the TMPDIR of every step: an argument, since glibc drops TMPDIR from the environment of a node with file
// capabilities.
// --wasm-dir: the modules the run built once from M's engine (oneshot.mjs), laid into wasm/ instead of the pinned ones.
// --engine-build: this shard builds M's modules itself, before its jobs (the controller's split engine group: each shard
// holding an ENGINE_USERS job), and the result carries the build's digest, which the controller holds equal across the
// run's shards.  A failed build runs none of the shard's ENGINE_USERS jobs, so they're missing (red).
// A job may be a unit, name.i or name.i+: ci-local's name#i (that matrix combination) or name#i+ (it and every one after).
// --jobs may repeat: each argv word is at most 200 characters.  sudo resets the environment, so the toolchains'
// variables come from the image's /opt/pretest/env.json, and are given to git and to ci-local.py's steps.)
//
// 1. fetches master and the PR head anonymously into the image's warm clone (--dir);
// 2. builds M, the merge of head into master, with `git merge-tree --write-tree`, and checks its tree is the
//    controller's --tree (a consistency check that catches mistakes, not the binding: the controller posts only what
//    it chose and merged);
// 3. checks out M as a commit, fetches the WebAssembly modules M's pins name (the image's are master's at its bake),
//    and runs M's scripts/ci-local.py over the --jobs that M's own workflow still has (one shard of the run; a job
//    M removed isn't run, so the controller sees it missing);
// 4. writes the result, strict JSON of at most 1 MB, through a temporary file and a rename, so a half-written file
//    is never read:
//      {v: 1, tree, commit, failed, interrupted, unresolved, error, absent, jobs: [{name, ok, seconds}], engine, started_ms, finished_ms}
//    (engine, with --engine-build: {ok, digest, seconds}; digest the sha256 of "name sha256" lines of the built modules.
//     beyond: the units past M's own combinations of a job, the PR having shrunk its matrix: nothing of them to run)
//    `error` is null, or one of ERRORS: a run that didn't get as far as its jobs.  Nothing here is trusted by the
//    controller beyond its own run: it takes job names only from its own list, and the SHAs only from itself.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, closeSync, copyFileSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

export const ERRORS = ["bad_args", "env", "fetch", "merge", "conflict", "tree_mismatch", "checkout", "wasm_fetch", "no_plan", "no_report"];
export const MAX_RESULT = 1024 * 1024;
// (a failed run's `detail`: the last line of its failing step's message, PR-controlled text (file and ref names come
//  from the PR), so redacted and bounded here and again by the controller, kept in result.json and runs.jsonl only,
//  never posted: the security review's D2, Dec 7)
export const DETAIL_MAX = 2048;
// (one line, redacted: terminal escapes and controls out, then credentials in URLs, key=value secrets, auth headers and
//  long opaque runs; the one rule set for a detail's last line and for every line of a failing job's tail: the security review's T1)
// (the unquoted key: value rule; a key follows any character that can't be part of one ([api_key: x], "password: x"),
//  and runs to its colon through any header-token character (X-Api-Key+V2: x); a quoted key with an unquoted value too
//  ("password": x).  Its keyword ends a word (api_key, apiKey, monkey, passwords), so keyboard: or tokenizer: is no key
//  (Codex on #6379); an exception's identifier (KeyError, no hyphen) keeps its message, the rule applied to it; key://
//  is a URL only when the key is a valid scheme (db_password://x is not one))
const KV = /(^|[^A-Za-z0-9_.-])([A-Za-z0-9_.-]*(?:token|key|secret|passw(?:or)?d|credential)[^\s:="']*)(["']?)\s*:\s*(?!["'\s])(.+)$/gi;
// (an exception's name: an identifier, no hyphen (KeyError, TokenExpiredError; X-Api-KeyError is a header))
const EXCEPTION = /^[A-Za-z_][A-Za-z0-9_.]*(?:Error|Exception|Warning)$/;
// (whether a key's keyword ends a word: at its end, before a non-letter, or before a capital after a small letter
//  (apiKeyValue); a plural s allowed)
function keywordEnds(k) {
  const re = /token|key|secret|passw(?:or)?d|credential/gi;
  for (let m = re.exec(k); m; m = re.exec(k)) {
    let e = m.index + m[0].length;
    if (k[e] === "s" || k[e] === "S") e++;
    const next = k[e];
    if (next === undefined || !/[A-Za-z]/.test(next) || (/[a-z]/.test(k[e - 1]) && /[A-Z]/.test(next))) return true;
  }
  return false;
}
const kvValue = (m, pre, k, q, rest, at, line) => {
  const head = m.slice(0, m.length - rest.length);
  // (a URL's path segment and port (https://h/keys:443/path) is no key: only a segment right after a "/", in a line
  //  with "://" before it, and the colon followed by digits and "/"; anything else, password:1234/x included, is a
  //  value: Codex's final round, the coordinator's check on #6379)
  if (pre === "/" && !q && line.slice(0, at).includes("://") && /^:\d{1,5}\//.test(m.slice(pre.length + k.length))) return head + rest.replace(KV, kvValue);
  // (a URL's scheme isn't a key, but what follows it is still read: token://x password: y)
  if (/^[A-Za-z][A-Za-z0-9+.-]*$/.test(k) && rest.startsWith("//")) return head + rest.replace(KV, kvValue);
  if (EXCEPTION.test(k) || !keywordEnds(k)) return head + rest.replace(KV, kvValue);
  return `${pre}${k}${q}: [redacted]`;
};
// (quoted keys as in JSON ("api_key": "...", 'secret': '...'): the value redacted.  After an exception's name the scan
//  goes on from its message, so KeyError: 'monkey' stays and KeyError: "password": "x" is still redacted (TESTS on
//  #6379); a loop, not recursion, so no line's length reaches the stack)
// (the key's start anchored and its two runs bounded: unanchored, a long run of "token" backtracked cubically, 17.8 s for
//  4 KB: TESTS on #6379)
const QUOTED = /(["']?)((?<![A-Za-z0-9_.-])[A-Za-z0-9_.-]{0,64}?(?:token|key|secret|passw(?:or)?d|authorization|credential)[A-Za-z0-9_.-]{0,64})\1\s*:\s*("(?:[^"\\]|\\.)*(?:"|$)|'(?:[^'\\]|\\.)*(?:'|$))/gi;
function quoted(s) {
  let out = "", last = 0;
  QUOTED.lastIndex = 0;
  for (let m = QUOTED.exec(s); m; m = QUOTED.exec(s)) {
    const [all, q, k, v] = m;
    if (!q && EXCEPTION.test(k)) { QUOTED.lastIndex = m.index + all.length - v.length; continue; }
    out += s.slice(last, m.index) + `${q}${k}${q}: "[redacted]"`;
    last = m.index + all.length;
  }
  return out + s.slice(last);
}
// (terminal escapes and controls out, a control as a space)
const plain = (s) => s.replace(/\x1b\[[0-?]*[ -\/]*[@-~]/g, "").replace(/\x1b[@-_]/g, "").replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g, " ");
export function redactLine(text) {
  // (the input clipped first: the key: value rule recurses once per key, and the output is at most 2 KB anyway, so a
  //  long line of keys can't overflow the stack: the security review on #6379)
  const s = plain(typeof text === "string" ? text.trim().slice(0, 4096) : "");
  // (an Authorization header's whole value, whatever its scheme (Basic, Bearer, Digest's comma-separated fields), and
  //  quoted keys as in JSON ("api_key": "...", "authorization": "..."), as well as key=value: Codex on #6334)
  return quoted(s.replace(/:\/\/[^\/\s@]*@/g, "://[redacted]@"))
    .replace(/([A-Za-z0-9_.-]*(?:token|key|secret|passw(?:or)?d|authorization|credential))\s*=\s*\S*/gi, "$1=[redacted]")
    .replace(/\b(Proxy-Authorization|Authorization)\s*:\s*.*$/gi, "$1: [redacted]")
    // (unquoted key: value, as YAML and headers have it (password: x, X-Api-Key: x): the rest of the line; an exception's
    //  name keeps its message, which the same rule is applied to (KeyError: password: x): #6356, the security review)
    .replace(KV, kvValue)
    // (a private key named bare, PEM armour or not: everything after it: #6356)
    .replace(/\bPRIVATE KEY\b.*$/gi, "PRIVATE KEY [redacted]")
    .replace(/[A-Za-z0-9+\/=_-]{40,}/g, "[redacted]").trim();
}
const clip = (s, max) => { const b = Buffer.from(s, "utf8"); return b.length > max ? b.subarray(0, max).toString("utf8").replace(/\uFFFD+$/, "") : s; };
// (every line of a text redacted, empty ones dropped: a failed step's message as the worker logs it (#5655).  A line past
//  redactLine's 4 KB isn't cut short there (its ending is often what says what went wrong: Codex on #10209) but redacted
//  in pieces of at most LOG_PIECE cut at whitespace, so no URL, key=value or opaque run is split.  A piece is redacted
//  once alone and once with the next words after it (up to PROBE characters): if they differ, a rule reaches across the cut (a key: value's or an
//  Authorization header's value runs to the line's end, PRIVATE KEY is two words), so the rest of the line isn't logged,
//  only its length; likewise a piece with no whitespace to cut at.  (Not any keyword: KeyError: ... is no key, and its
//  message is what the log is for: Codex's final round on #10209)
const PROBE = 256;
export const LOG_PIECE = 4096 - PROBE - 1;
function redactLogLine(line) {
  const s = plain(line).trim(), out = [];
  let at = 0;
  while (s.length - at > LOG_PIECE) {
    const ws = s.slice(at, at + LOG_PIECE + 1).search(/\s\S*$/);
    const piece = s.slice(at, at + (ws > 0 ? ws : LOG_PIECE));
    const alone = redactLine(piece);
    out.push(alone);
    at += piece.length;
    // (the next words, up to PROBE characters cut at whitespace, not only the next one: password | : LEAK1, a spaced
    //  colon, reaches two words across the cut: Codex's narrow check on #10209)
    const rest = s.slice(at).trimStart(), cut = rest.length > PROBE ? rest.slice(0, PROBE + 1).search(/\s\S*$/) : -1;
    const next = rest.length <= PROBE ? rest : rest.slice(0, cut > 0 ? cut : PROBE);
    if (ws <= 0 || redactLine(`${piece} ${next}`) !== [alone, redactLine(next)].filter(Boolean).join(" ")) return [...out, `[${s.slice(at).trim().length} more characters not logged]`].filter(Boolean).join(" ");
  }
  out.push(redactLine(s.slice(at)));
  return out.filter(Boolean).join(" ");
}
export const redactLines = (text) => (typeof text === "string" ? text : "").split("\n").map(redactLogLine).filter(Boolean).join("\n");
export function redact(text, max = DETAIL_MAX) {
  const last = (typeof text === "string" ? text : "").split("\n").map((l) => l.trim()).filter(Boolean).pop() ?? "";
  return clip(redactLine(last), max);
}
// ---- a failing job's tail (the security review's D2 terms, T1-T3): the last TAIL_LINES lines of its own ci-local output, every line
// redacted, at most TAIL_JOB_MAX bytes per job (oldest lines dropped first), TAIL_JOBS jobs and TAIL_ALL_MAX bytes in all;
// kept in result.json for runs.jsonl only, never posted
export const TAIL_LINES = 40, TAIL_JOB_MAX = 2048, TAIL_JOBS = 8, TAIL_ALL_MAX = 16384;
// (node-tests' units only: up to TAIL_WIDE_LINES lines and TAIL_WIDE_MAX bytes, as their failure comes well before the
//  job's own diagnostics at its end (the security review, Dec 8). Chosen by the UNIT, which comes from the controller's plan (unitOf
//  over the --jobs it gave), never from a name the job's output supplies; the total stays TAIL_ALL_MAX)
export const TAIL_WIDE_LINES = 200, TAIL_WIDE_MAX = 8192;
const WIDE_UNIT = /^node-tests(?:\.\d{1,4}\+?)?$/;
// (every kept line at most TAIL_LINE_MAX bytes, by bytes not characters: a line of wide characters too (Codex on #6514))
export const TAIL_LINE_MAX = 4096;
export const tailBounds = (unit) => (typeof unit === "string" && WIDE_UNIT.test(unit) ? { lines: TAIL_WIDE_LINES, max: TAIL_WIDE_MAX } : { lines: TAIL_LINES, max: TAIL_JOB_MAX });
// ---- a failing job's result lines from anywhere in it (the engine-rust flake, Dec 11): a test
// runner's own per-test result line (nextest's FAIL [ 1.234s] crate path::test, SIGSEGV [...], TIMEOUT [...]) can come
// long before the job's end, and the if: always() steps after it push it out of the tail. TAILER keeps, per failing job
// run, up to MARK_KEEP such lines from the whole run; they go first in that unit's tail, redacted as every line is, within
// the unit's SAME bounds (lines and bytes: the controller's readTails is unchanged), at most MARK_MAX bytes of them, the
// tail's oldest lines giving way. Only lines that start (after spaces) with one of these words and " [" count
export const MARK_RE = /^\s*(?:FAIL|SIG[A-Z]{2,8}|TIMEOUT|LEAK|LEAK-FAIL) \[/;
export const MARK_KEEP = 8, MARK_MAX = 1024, MARK_LINE_MAX = 512;
// (a line as it will stay: redacted and cut until another redaction leaves it byte for byte (never mid-redaction, such as
//  a cut "[re" that a second redaction would grow back), so the controller's own redaction of what it reads (readTails)
//  never lengthens a kept line and evicts another; "" when no such cut exists (Codex on #12752))
function settled(line, lim) {
  let l = clip(redactLine(line), lim);
  for (let i = 0; i < 64 && l && redactLine(l) !== l; i++) l = clip(redactLine(l), Math.max(0, Math.min(lim, Buffer.byteLength(l) - 8)));
  return l && redactLine(l) === l ? l : "";
}
// (the last n bytes of s, on a character boundary)
const clipEnd = (s, n) => { const b = Buffer.from(s, "utf8"); return b.length > n ? b.subarray(b.length - n).toString("utf8").replace(/^\uFFFD+/, "") : s; };
// (a result line as a mark: redacted; a long one cut in the MIDDLE, so its "FAIL [ 1.2s]" head and its test name at the
//  end both survive and two failures sharing a long prefix stay distinct; then settled as above. "" when it can't be
//  kept whole and stable (Codex and TESTS on #12752))
export const MARK_HEAD = 160;
export function markOf(raw, lim = MARK_LINE_MAX) {
  let r = redactLine(raw);
  if (Buffer.byteLength(r) > lim) {
    // (each side cut back until it's a fixpoint of redaction itself: the head from its end, the name's side from its
    //  start, so neither cut lands inside a redaction and the test name at the end is never the part given up)
    let head = clip(r, Math.min(MARK_HEAD, lim));
    for (let i = 0; i < 64 && head && redactLine(head) !== head; i++) head = clip(head, Math.max(0, Buffer.byteLength(head) - 8));
    let tail = clipEnd(r, Math.max(0, lim - Buffer.byteLength(head) - 5));
    for (let i = 0; i < 64 && tail && redactLine(tail) !== tail; i++) tail = clipEnd(tail, Math.max(0, Buffer.byteLength(tail) - 8));
    r = head + " ... " + tail;
  }
  r = clip(r, lim);
  return redactLine(r) === r ? r : settled(r, lim);
}
// (cap: a tighter byte bound for this tail, as addTails gives a wide tail so it never crowds out another job's; marks: the
//  run's result lines (MARK_RE, judged on the line with escapes stripped) from anywhere in it, kept first and never
//  trimmed before the tail's other lines: a tail line whose own mark form is a kept mark is dropped from the tail)
export function boundTail(lines, unit = null, cap = Infinity, marks = []) {
  const b = tailBounds(unit);
  const max = Math.max(0, Math.min(b.max, cap));
  let out = lines.slice(-b.lines).map((l) => settled(l, Math.min(TAIL_LINE_MAX, max))).filter(Boolean);
  // (each at most MARK_LINE_MAX bytes, at most MARK_KEEP of them and MARK_MAX bytes in all, the run's first ones)
  const lim = Math.min(MARK_LINE_MAX, max);
  let m = [];
  for (const raw of Array.isArray(marks) ? marks : []) {
    if (typeof raw !== "string" || !MARK_RE.test(redactLine(raw))) continue;
    const l = markOf(raw, lim);
    if (!l || m.includes(l)) continue;
    if (m.length >= MARK_KEEP || Buffer.byteLength([...m, l].join("\n")) > Math.min(MARK_MAX, max)) break;
    m.push(l);
  }
  // (a tail line is dropped only when it IS a kept mark, or its own mark form is one: never on a shared prefix)
  if (m.length) out = out.filter((l) => !m.includes(l) && !(MARK_RE.test(l) && m.includes(markOf(l, lim))));
  // (the tail gives way: at most b.lines lines and max bytes with the marks in front)
  out = out.slice(Math.max(0, out.length - (b.lines - m.length)));
  while (out.length && Buffer.byteLength([...m, ...out].join("\n")) > max) out = out.slice(1);
  return m.length && !out.length && Buffer.byteLength(m.join("\n")) > max ? [] : [...m, ...out];
}
// (the window TAILER keeps per failing run: the widest unit's, trimmed per unit afterwards)
export const TAILER_KEEP = TAIL_WIDE_LINES;
// The failing job runs' kept lines (TAILER's file: [{name, index, lines}], in the order they failed) into acc (unit ->
// lines), each under its own unit (unitOf: the job whole, or its combination's), within the job and total bounds
// (a wide tail never crowds out another failure's: each tail's bound leaves TAIL_JOB_MAX for every failing run still to
//  come (up to TAIL_JOBS), so the narrow ones keep what they had before wide tails existed (Codex on #6514))
export function addTails(acc, kept, units) {
  const todo = [];
  for (const k of Array.isArray(kept) ? kept : []) {
    const unit = unitOf(units, String(k?.name), Number.isInteger(k?.index) ? k.index : null);
    if (unit == null || Object.hasOwn(acc, unit) || todo.some((x) => x.unit === unit) || !Array.isArray(k.lines)) continue;
    // (a run whose tail has no text left after redaction doesn't take its unit: a later run of the same unit can (Codex
    //  on #6514: three failing combinations under node-tests.0+, the first all blank lines))
    const lines = k.lines.map(String);
    const marks = Array.isArray(k.marks) ? k.marks.map(String) : [];
    if (!boundTail(lines, unit, Infinity, marks).length) continue;
    todo.push({ unit, lines, marks });
  }
  const room = Math.max(0, TAIL_JOBS - Object.keys(acc).length);
  const list = todo.slice(0, room);
  for (const [i, { unit, lines, marks }] of list.entries()) {
    const used = Object.values(acc).reduce((n, l) => n + Buffer.byteLength(l.join("\n")), 0);
    const reserve = (list.length - i - 1) * TAIL_JOB_MAX;
    const t = boundTail(lines, unit, TAIL_ALL_MAX - used - reserve, marks);
    if (t.length && used + Buffer.byteLength(t.join("\n")) <= TAIL_ALL_MAX) acc[unit] = t;
  }
  return acc;
}
// Runs a command with its output passed straight through, and keeps, by ci-local's job markers, each failing job run's
// last lines (at most `keep` lines each, `jobs` job runs), written as JSON to path when the command ends; its exit code
// is the command's.  Nothing but the marked runs' own lines is kept: the summary after the last job isn't
export const TAILER = `import collections, json, os, re, signal, subprocess, sys
path, keep, jobs = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
# (a test runner's per-test result line from anywhere in the run (worker-run's MARK_RE, the same words), the last 8 kept)
MARK = re.compile(r"^\\s*(?:FAIL|SIG[A-Z]{2,8}|TIMEOUT|LEAK|LEAK-FAIL) \\[")
# (escapes stripped before the test, as nextest --color always writes them (Codex on #12752))
ESC = re.compile(r"\\x1b\\[[0-9;?]*[ -/]*[@-~]|\\x1b[@-_]")
def is_mark(text):
    return bool(MARK.match(ESC.sub("", text)))
p = subprocess.Popen(sys.argv[4:], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
for s in (signal.SIGTERM, signal.SIGHUP):
    signal.signal(s, lambda n, f: p.send_signal(n))
out, cur, buf, marks = [], None, collections.deque(maxlen=keep), collections.deque(maxlen=8)
# (whether this piece starts a physical line: a piece after a 64 KB one without its newline is a continuation, never a
#  mark, so a long line's tail can't pass for a result (Codex on #12752))
at_start = True
# (read in pieces of at most 64 KB, so one huge line never has to fit in memory: each piece passes through and is
#  kept, if at all, cut to 4 KB)
for raw in iter(lambda: p.stdout.readline(65536), b""):
    sys.stdout.buffer.write(raw)
    sys.stdout.buffer.flush()
    starts, at_start = at_start, raw.endswith(b"\\n")
    line = raw.decode("utf-8", "replace").rstrip("\\n")
    # (a marker after output with no newline of its own: the output part is the job's, the rest is the marker)
    at = line.find("::ci-local-job:: ")
    if at > 0:
        if cur is not None and line[:at].strip():
            buf.append(line[:at][:4096])
            # (a result line with the job's end marker right after it is still a mark (Codex on #12752))
            if starts and is_mark(line[:at]):
                marks.append(line[:at][:4096])
        line = line[at:]
    if line.startswith("::ci-local-job:: "):
        w = line.split()
        if len(w) == 4 and w[1] == "start" and w[3].isdigit():
            cur, buf, marks = (w[2], int(w[3])), collections.deque(maxlen=keep), collections.deque(maxlen=8)
        elif len(w) == 5 and w[1] == "end" and cur == (w[2], int(w[3]) if w[3].isdigit() else None):
            if w[4] == "fail" and len(out) < jobs:
                out.append({"name": cur[0], "index": cur[1], "lines": list(buf), "marks": list(marks)})
            cur = None
        continue
    # (a blank line takes no place in the window: the tail drops blank lines anyway, so they never push out a line that
    #  says something (ci-local's own line starts with one): Codex's final round on #7925)
    if cur is not None and line.strip():
        buf.append(line[:4096])
        if starts and is_mark(line):
            marks.append(line[:4096])
code = p.wait()
# (0600, and removed by worker-run as soon as it's read: the lines in it aren't redacted yet)
fd = os.open(path + ".tmp", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, "w") as f:
    json.dump(out, f)
os.replace(path + ".tmp", path)
sys.exit(code if code >= 0 else 128 - code)`;
// ---- the heartbeat (the security review's closed form): a detached sampler writes heartbeat.json beside the result every HEARTBEAT_MS,
// integers only (unix seconds, MemAvailable and MemTotal kB, load x100, uptime s), the last HEARTBEAT_KEEP samples and the
// lowest MemAvailable seen; it stops when worker-run is gone.  The controller fetches it when an exec dies.
export const HEARTBEAT_MS = 60_000, HEARTBEAT_KEEP = 10;
export const HEARTBEAT_SAMPLER = `const fs = require("fs");
const [path, ppid, every, keep] = process.argv.slice(1);
let samples = [], minAvail = null;
const n = (v) => (Number.isFinite(v) ? Math.round(v) : 0);
function tick() {
  try { process.kill(Number(ppid), 0); } catch { process.exit(0); }
  try {
    const mem = fs.readFileSync("/proc/meminfo", "utf8");
    const kb = (re) => n(Number((re.exec(mem) || [])[1]));
    const s = { t: n(Date.now() / 1000), avail_kb: kb(/^MemAvailable:\\s+(\\d+)/m), total_kb: kb(/^MemTotal:\\s+(\\d+)/m), load100: n(Number(fs.readFileSync("/proc/loadavg", "utf8").split(" ")[0]) * 100), up_s: n(Number(fs.readFileSync("/proc/uptime", "utf8").split(" ")[0])) };
    minAvail = minAvail == null ? s.avail_kb : Math.min(minAvail, s.avail_kb);
    samples = [...samples, s].slice(-Number(keep));
    fs.writeFileSync(path + ".tmp", JSON.stringify({ v: 1, min_avail_kb: minAvail, samples }), { mode: 0o644 });
    fs.renameSync(path + ".tmp", path);
  } catch {}
}
tick();
setInterval(tick, Number(every));`;
export function startHeartbeat(path, { every = HEARTBEAT_MS, keep = HEARTBEAT_KEEP, spawn: sp = spawn } = {}) {
  try {
    const c = sp(process.execPath, ["-e", HEARTBEAT_SAMPLER, path, String(process.pid), String(every), String(keep)], { detached: true, stdio: "ignore" });
    c.unref?.();
    return { stop: () => { try { c.kill("SIGTERM"); } catch { /* (gone) */ } } };
  } catch {
    return { stop: () => {} };
  }
}
export const ENV_FILE = "/opt/pretest/env.json";

// (git-ignored build output removed by the worker itself, after the checkout, whatever the tree's own ci-local.py does:
//  what the image's bake built (a stale dist/test above all) never reaches a job, as on a fresh runner (#6600's replay:
//  a tree whose ci-local.py predates CI_LOCAL_CLEAN_IGNORED tested the bake's dist/test). The cleaner is ci-local's own
//  (KEEP_IGNORED .. clean_ignored, the text below, held equal to scripts/ci-local.py's by scripts/test-pretest.mjs), so it
//  keeps exactly what ci-local keeps: node_modules at any depth (a symlink too, or under an ignored directory), wasm/'s
//  contents, engine/target, and any nested repository; a path it can't remove fails the run as infra (checkout).
//  Between jobs, a tree's own ci-local.py with CI_LOCAL_CLEAN_IGNORED cleans as before; one older than #7931 doesn't, a
//  residual left as it was (only replays of trees from before Dec 9 run such a ci-local; Codex on #11548 found splitting
//  their runs per job worse: the engine pass, matrix units and errors))
export const CLEANER_BLOCK = String.raw`KEEP_IGNORED = re.compile(r"(?:^|/)node_modules(?:/|\Z)|^wasm/.|^engine/target(?:/|\Z)", re.S)
# (paths are git's own, never pathspecs: a directory named :cache or :(cache) is a name; and every path is matched whole
#  (\Z, re.S), so a name with a newline in it is judged as itself: Codex on #7931)


def _git(*args, data=None):
    r = subprocess.run(["git", "--literal-pathspecs", *args], cwd=ROOT, input=data, capture_output=True)
    return r


def _ignored(paths):
    """The subset of paths (relative, a directory with its trailing /) that git ignores. Raises if git can't say."""
    if not paths:
        return set()
    # (check-ignore takes no --literal-pathspecs: each path is asked as ./path, which git never reads as pathspec magic,
    #  and answered as asked)
    r = subprocess.run(["git", "check-ignore", "--stdin", "-z"], cwd=ROOT, capture_output=True,
                       input="\0".join("./" + p for p in paths).encode("utf-8", "surrogateescape") + b"\0")
    if r.returncode not in (0, 1):
        raise RuntimeError(f"git check-ignore exited {r.returncode}")
    return {x[2:] for x in r.stdout.decode("utf-8", "surrogateescape").split("\0") if x.startswith("./")}


def _nested_repo(full):
    """Whether the directory full is another git repository's work tree (its own .git, a directory or a file)."""
    return os.path.lexists(os.path.join(full, ".git"))


def _holds_kept(rel):
    """Whether anything under the directory rel (trailing /) is a kept path or another repository, which is never
    removed (git clean -X keeps it too: Codex's final round on #7931) (symlinks not followed)."""
    for dirpath, dirnames, filenames in os.walk(os.path.join(ROOT, rel.rstrip("/"))):
        base = os.path.relpath(dirpath, ROOT)
        if ".git" in dirnames or ".git" in filenames:
            return True
        for name in dirnames + filenames:
            if KEEP_IGNORED.search(name if base == "." else f"{base}/{name}"):
                return True
    return False


def ignored_to_clean():
    """The git-ignored paths under ROOT not kept (KEEP_IGNORED), a directory once with its trailing /. git lists an
    untracked directory whole even when only part of it is ignored, and an ignored directory may hold a kept path
    (a node_modules inside an ignored cache/): such a directory is walked instead, and only what is ignored and not kept
    is taken, so nothing that isn't ignored is removed and nothing kept is. Raises if git can't say."""
    r = _git("ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory")
    if r.returncode != 0:
        raise RuntimeError(f"git ls-files exited {r.returncode}")
    # (each with whether git already said it's ignored: everything inside an ignored directory is)
    listed = [p for p in r.stdout.decode("utf-8", "surrogateescape").split("\0") if p]
    todo = [(p, None) for p in listed]
    out = []
    while todo:
        p, ign = todo.pop()
        if KEEP_IGNORED.search(p):
            continue
        full = os.path.join(ROOT, p.rstrip("/"))
        isdir = p.endswith("/") and os.path.isdir(full) and not os.path.islink(full)
        # (another repository inside this one, ignored or not: left whole, its own commits and all)
        if isdir and _nested_repo(full):
            continue
        if ign is None:
            ign = p in _ignored([p])
        if isdir and (not ign or _holds_kept(p)):
            kids = []
            for e in sorted(os.listdir(full)):
                q = os.path.join(full, e)
                kids.append(p + e + ("/" if os.path.isdir(q) and not os.path.islink(q) else ""))
            hits = set(kids) if ign else _ignored(kids)
            for q in kids:
                # (an ignored entry is taken or walked; a directory that isn't is walked for what in it is)
                if q in hits:
                    todo.append((q, True))
                elif q.endswith("/"):
                    todo.append((q, False))
        elif ign:
            out.append(p)
    # (once each, and nothing inside a directory that is itself removed)
    out = sorted(set(out))
    return [p for p in out if not any(d.endswith("/") and d != p and p.startswith(d) for d in out)]


def clean_ignored():
    """Removes ignored_to_clean()'s paths: a file or a symlink is unlinked (never followed), a directory removed whole.
    Each is checked gone afterwards; one that couldn't be removed raises, so no job runs beside stale output (Codex on
    #7931: a read-only directory)."""
    root = os.path.realpath(ROOT)
    for p in ignored_to_clean():
        full = os.path.join(root, p.rstrip("/"))
        if os.path.commonpath([root, os.path.realpath(os.path.dirname(full))]) != root:
            continue
        try:
            if os.path.islink(full) or not os.path.isdir(full):
                os.unlink(full)
            else:
                shutil.rmtree(full)
        except FileNotFoundError:
            pass
        except OSError as e:
            raise RuntimeError(f"ci-local: couldn't remove the ignored {p!r} before the job: {e.strerror}") from None
        if os.path.lexists(full):
            raise RuntimeError(f"ci-local: the ignored {p!r} is still there after its removal")
`;
export const CLEANER = `import os, re, shutil, subprocess, sys
ROOT = os.getcwd()
${CLEANER_BLOCK}
try:
    clean_ignored()
except RuntimeError:
    print("removing git-ignored build output failed", file=sys.stderr)
    sys.exit(1)
`;
export function cleanIgnored(dir, env = process.env) {
  return spawnSync("python3", ["-I", "-c", CLEANER], { cwd: dir, env, encoding: "utf8" });
}
// (the stop's detail: the cleaner's stderr, or why it couldn't start; never a throw on a missing stream)
export function cleanFailDetail(r) {
  const why = String(r?.stderr ?? "").trim() || String(r?.error?.message ?? "").trim() || `exit ${r?.status ?? r?.signal ?? "unknown"}`;
  return `removing ignored build output failed: ${why}`;
}

// The image's toolchain environment: an object of strings (PATH, RUSTUP_HOME, CARGO_HOME, ...), or none
export function imageEnv(file) {
  if (!file || !existsSync(file)) return {};
  const e = JSON.parse(readFileSync(file, "utf8"));
  if (!e || typeof e !== "object" || Array.isArray(e) || !Object.entries(e).every(([k, v]) => /^[A-Z_][A-Z0-9_]*$/.test(k) && typeof v === "string")) {
    throw new Error(`${file} isn't an object of NAME: string`);
  }
  return e;
}
const SHA = /^[0-9a-f]{40}$/;
// (a job, or a unit of one: name.i or name.i+, one matrix combination, or it and every one after)
const JOB = /^[a-z0-9][a-z0-9-]*(\.[0-9]{1,4}\+?)?$/;
export const unitJob = (u) => String(u).split(".")[0];
// (the jobs that test the engine engine-wasm builds: the controller's planShards gives a shard holding any of them
//  --engine-build)
export const ENGINE_USERS = ["node-tests", "language-node", "engine-modes", "engine-cpython"];
// (M's modules, built in the checkout as CI's engine-wasm job builds them, then held to their sources; within
//  engine-wasm's own bound)
export const BUILD_STEPS = [["scripts/build-engine.mjs"], ["scripts/check-fresh-wasm.mjs"]];
export const BUILD_MINUTES = 60;
// (PRETEST_BUILD_MS: a test's shorter bound; sudo resets the environment, so on a worker it's always BUILD_MINUTES)
const buildMs = () => Number(process.env.PRETEST_BUILD_MS) > 0 ? Number(process.env.PRETEST_BUILD_MS) : BUILD_MINUTES * 60_000;
// The units' ci-local --only items (name.i -> name#i)
export const onlyItems = (units) => units.map((u) => u.replace(".", "#"));
// A report entry's unit: the job named whole, else the unit whose combination it is (i, or the last i+ at or below it)
export function unitOf(units, name, index) {
  if (units.includes(name)) return name;
  let best = null;
  for (const u of units) {
    if (unitJob(u) !== name || !u.includes(".")) continue;
    const t = u.split(".")[1], i = Number(t.replace("+", ""));
    if (index === i || (t.endsWith("+") && Number.isInteger(index) && index >= i && (best == null || i > best.i))) {
      if (index === i) return u;
      best = { u, i };
    }
  }
  return best?.u ?? null;
}
// The build's steps, one after another, under a Python that is the subreaper of everything they start (as
// oneshot.mjs's, and ci-local.py is for a job's steps): at the end, or on SIGTERM (spawnSync's bound), every process
// left under it, by ancestry, is killed and reaped, so nothing of the build outlives it
export const STEPS_RUNNER = `import ctypes, json, os, signal, subprocess, sys, time
if ctypes.CDLL(None, use_errno=True).prctl(36, 1, 0, 0, 0) != 0:
    sys.exit("can't become the subreaper of the build's processes")
def descendants():
    kids = {}
    for p in os.listdir("/proc"):
        if p.isdigit():
            try:
                with open(f"/proc/{p}/stat") as f:
                    ppid = int(f.read().rsplit(")", 1)[1].split()[1])
            except (OSError, ValueError, IndexError):
                continue
            kids.setdefault(ppid, []).append(int(p))
    out, todo = [], [os.getpid()]
    while todo:
        for c in kids.get(todo.pop(), []):
            out.append(c)
            todo.append(c)
    return out
def sweep():
    for _ in range(20):
        left = descendants()
        if not left:
            return
        for p in left:
            try:
                os.kill(p, signal.SIGKILL)
            except ProcessLookupError:
                pass
        while True:
            try:
                if os.waitpid(-1, os.WNOHANG) == (0, 0):
                    break
            except ChildProcessError:
                break
        time.sleep(0.05)
def term(*_):
    sweep()
    os._exit(124)
signal.signal(signal.SIGTERM, term)
code = 0
for step in json.loads(sys.argv[1]):
    p = subprocess.Popen(step)
    while True:
        pid, status = os.waitpid(-1, 0)
        if pid == p.pid:
            code = os.waitstatus_to_exitcode(status)
            break
    if code != 0:
        code = code if code > 0 else 128 - code
        break
sweep()
sys.exit(code)`;
// A directory's own regular files (its top level only), name -> {bytes, mode}, and putting them back as they were: a
// file the build added there is removed, one it changed or removed is written back with its mode.  Its directories
// (a tracked fixture's, an ignored cache's) and anything in them are never touched (none: dir absent, null)
export function snapshotDir(dir) {
  if (!existsSync(dir)) return null;
  return new Map(readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => [e.name, { bytes: readFileSync(join(dir, e.name)), mode: statSync(join(dir, e.name)).mode & 0o7777 }]));
}
export function restoreDir(dir, snap) {
  if (!existsSync(dir)) { if (snap == null) return; mkdirSync(dir, { recursive: true }); }
  const keep = snap ?? new Map();
  for (const e of readdirSync(dir, { withFileTypes: true })) if (e.isFile() && !keep.has(e.name)) rmSync(join(dir, e.name), { force: true });
  for (const [n, { bytes, mode }] of keep) { rmSync(join(dir, n), { force: true }); writeFileSync(join(dir, n), bytes, { mode }); chmodSync(join(dir, n), mode); }
}
// The digest of the modules in dir: sha256 over their "name sha256" lines, by name
export function modulesDigest(dir) {
  const names = readdirSync(dir).filter((n) => MODULE.test(n)).sort();
  if (!names.length) throw new Error(`no modules in ${dir}`);
  const lines = names.map((n) => `${n} ${createHash("sha256").update(readFileSync(join(dir, n))).digest("hex")}\n`).join("");
  return createHash("sha256").update(lines).digest("hex");
}
const GIT_ENV = { GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "/bin/false", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };

export function parseArgs(argv) {
  const a = { dir: "/var/lib/pretest/repo", env: ENV_FILE, long: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--long") a.long = true;
    else if (k === "--jobs" && i + 1 < argv.length) a.jobs = a.jobs ? `${a.jobs},${argv[++i]}` : argv[++i];
    else if (k === "--ci-local" && i + 1 < argv.length) a.ciLocal = argv[++i];
    else if (k === "--tmp" && i + 1 < argv.length) a.tmp = argv[++i];
    else if (k === "--wasm-dir" && i + 1 < argv.length) a.wasmDir = argv[++i];
    else if (k === "--engine-build") a.engineBuild = true;
    else if (["--repo", "--master", "--head", "--tree", "--out", "--dir", "--env"].includes(k) && i + 1 < argv.length) a[k.slice(2)] = argv[++i];
    else throw new Error(`unknown argument ${JSON.stringify(k)}`);
  }
  for (const k of ["repo", "master", "head", "tree", "jobs", "out"]) if (!a[k]) throw new Error(`--${k} is required`);
  for (const k of ["master", "head", "tree"]) if (!SHA.test(a[k])) throw new Error(`--${k} isn't a full sha`);
  a.jobs = a.jobs.split(",");
  if (!a.jobs.every((j) => JOB.test(j))) throw new Error("--jobs isn't a list of job names");
  return a;
}

// The built modules (every sagebrush-*.wasm in from) copied into the checkout's wasm/; none is an error
export const MODULE = /^sagebrush-[a-z0-9-]+\.wasm$/;
export function layModules(from, to) {
  const names = readdirSync(from).filter((n) => MODULE.test(n));
  if (!names.length) throw new Error(`no modules in ${from}`);
  mkdirSync(to, { recursive: true });
  for (const n of names) copyFileSync(join(from, n), join(to, n));
  return names;
}

let ENV = process.env;
// (git that couldn't be started, none on PATH (ENOENT), has no output, only an error: its message is the last line of
//  the step's stderr, so the step stops with its own error and that detail, never a TypeError and no result (#5656))
const git = (dir, args, opts = {}) => {
  const r = spawnSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "credential.helper=", ...args], {
    cwd: dir, encoding: "utf8", env: { ...ENV, ...GIT_ENV }, maxBuffer: 64 << 20, ...opts,
  });
  return { ...r, stdout: r.stdout ?? "", stderr: [r.stderr, r.error?.message].filter(Boolean).join("\n") };
};

export function writeResult(out, result) {
  let text = JSON.stringify(result);
  if (Buffer.byteLength(text) > MAX_RESULT) {
    text = JSON.stringify({ ...result, jobs: [], error: result.error ?? "no_report", truncated: true });
  }
  const tmp = out + ".tmp";
  writeFileSync(tmp, text + "\n", { mode: 0o644 });
  chmodSync(tmp, 0o644);
  renameSync(tmp, out);
}

export function run(a, log = (s) => process.stderr.write(s + "\n")) {
  const result = { v: 1, tree: null, commit: null, failed: true, interrupted: null, unresolved: null, error: null, detail: null, jobs: [], started_ms: Date.now(), finished_ms: null };
  const done = (error) => ((result.error = error), (result.finished_ms = Date.now()), result);
  // (a step that failed: its message logged, every line redacted (it's PR-controlled text, as the detail is: #5655), and
  //  its last line, redacted, kept as the result's detail)
  const fail = (error, message) => (log(redactLines(message)), (result.detail = redact(message) || null), done(error));
  try {
    ENV = { ...process.env, ...imageEnv(a.env), ...(a.tmp ? { TMPDIR: a.tmp } : {}) };
  } catch (e) {
    return fail("env", e.message);
  }
  // 1. both commits, anonymously (the head by its sha: the controller chose it)
  const f = git(a.dir, ["fetch", "--quiet", "--no-tags", "--no-recurse-submodules", a.repo, a.master, a.head]);
  if (f.status !== 0) return fail("fetch", `fetch failed: ${f.stderr.trim()}`);
  // 2. M's tree, as the controller computed it
  const m = git(a.dir, ["merge-tree", "--write-tree", "--no-messages", a.master, a.head]);
  if (m.status === 1) return done("conflict");
  const tree = m.stdout.split("\n")[0].trim();
  if (m.status !== 0 || !SHA.test(tree)) return fail("merge", `merge-tree failed: ${m.stderr.trim()}`);
  result.tree = tree;
  if (tree !== a.tree) return fail("tree_mismatch", `M's tree is ${tree}, the controller's is ${a.tree}`);
  // 3. M as a commit (its parents master and head, as a merge group's), checked out over the warm clone: ignored
  // caches (node_modules, target, wasm) stay, anything else untracked goes
  const c = git(a.dir, ["-c", "user.name=pretest", "-c", "user.email=pretest@invalid", "commit-tree", tree, "-p", a.master, "-p", a.head, "-m", "pretest"], {
    env: { ...ENV, ...GIT_ENV, GIT_AUTHOR_DATE: "@0 +0000", GIT_COMMITTER_DATE: "@0 +0000" },
  });
  const commit = c.stdout.trim();
  if (c.status !== 0 || !SHA.test(commit)) return fail("checkout", `commit-tree failed: ${c.stderr.trim()}`);
  result.commit = commit;
  const co = git(a.dir, ["checkout", "--quiet", "--force", "--detach", commit]);
  const cl = co.status === 0 ? git(a.dir, ["clean", "-ffdq"]) : co;
  if (cl.status !== 0) return fail("checkout", `checkout failed: ${cl.stderr.trim()}`);
  // (with the worker's own toolchain environment, whose PATH has the image's python3 (Codex on #11548); a cleaner that
  //  couldn't even start (no python3) is a failure too, with whatever reason there is)
  const ci = cleanIgnored(a.dir, ENV);
  if (ci.status !== 0) return fail("checkout", cleanFailDetail(ci));
  if (a.ciLocal) {
    try { copyFileSync(a.ciLocal, join(a.dir, "scripts", "ci-local.py")); } catch { return fail("checkout", `no ${a.ciLocal}`); }
  }
  // 4. M's own pins and plan, then M's own ci-local.py over this shard's jobs (a PR that changes ci.yml or
  // ci-local.py is tested with its own)
  // (--wasm-dir: the modules the run built once from M's own engine source, laid in instead of the pinned ones, so
  //  every job tests M's engine, as CI's do when its wasm-modules job builds them)
  if (a.wasmDir) {
    try { layModules(a.wasmDir, join(a.dir, "wasm")); } catch (e) { return fail("wasm_fetch", `the built modules: ${e.message}`); }
  } else {
    const wf = spawnSync("node", ["scripts/wasm-fetch.mjs", "--force"], { cwd: a.dir, env: ENV, stdio: ["ignore", "inherit", "inherit"] });
    if (wf.status !== 0) return fail("wasm_fetch", `wasm-fetch exited ${wf.status ?? wf.signal}`);
  }
  // (--engine-build: M's modules built over the pinned ones just fetched, and their digest.  The build runs under
  //  STEPS_RUNNER, which kills everything it started when a step ends or its bound passes, so nothing of it runs on into
  //  the jobs.  wasm/ is kept as it was before the build and put back exactly if the build fails, so a partial build is
  //  never what the shard's other jobs see; then none of its engine jobs runs (missing: red).  After a good build,
  //  ci-local is told (CI_LOCAL_ENGINE_BUILT) that its engine jobs test a fresh engine, as when its own engine-wasm ran:
  //  ENGINE_FULL and the time scale 3, as CI's engine pass)
  let skipUsers = false, builtSnap = null;
  if (a.engineBuild) {
    const t0 = Date.now();
    const wasm = join(a.dir, "wasm");
    const before = snapshotDir(wasm);
    const b = spawnSync("python3", ["-I", "-c", STEPS_RUNNER, JSON.stringify(BUILD_STEPS.map((st) => ["node", ...st]))], {
      cwd: a.dir, env: { ...ENV, SAGEBRUSH_CPUS: String(cpus().length) }, stdio: ["ignore", "inherit", "inherit"], timeout: buildMs(), killSignal: "SIGTERM",
    });
    let ok = b.status === 0;
    if (!ok) log(`engine build: exited ${b.status ?? b.signal}${b.error?.code === "ETIMEDOUT" ? `, past its bound (${Math.round(buildMs() / 60_000)} min)` : ""}`);
    let digest = null;
    if (ok) { try { digest = modulesDigest(wasm); } catch (e) { ok = false; log(`engine build: ${e.message}`); } }
    // (the built modules kept aside, and the pinned ones put back: the shard's other jobs test what GitHub's do, the
    //  pins; only its engine jobs get M's build)
    builtSnap = ok ? snapshotDir(wasm) : null;
    restoreDir(wasm, before);
    result.engine = { ok, digest, seconds: Math.round((Date.now() - t0) / 1000) };
    skipUsers = !ok;
  }
  const pl = spawnSync("python3", ["scripts/ci-local.py", "--list-json", ...(a.long ? ["--long"] : [])], { cwd: a.dir, env: ENV, encoding: "utf8" });
  let have;
  try { have = new Map(JSON.parse(pl.stdout).jobs.map((j) => [j.name, Number(j.runs)])); } catch { return fail("no_plan", `ci-local.py --list-json failed: ${[pl.stderr, pl.error?.message].filter(Boolean).join("\n").trim().split("\n").pop()}`); }
  // (a unit past M's own combinations, name.i or name.i+ with i at least M's count, of a job M still has: the PR shrank
  //  the matrix, so there's nothing of it to run (beyond); the job's other units ran its combinations)
  const past = (u) => u.includes(".") && have.get(unitJob(u)) >= 1 && Number(u.split(".")[1].replace("+", "")) >= have.get(unitJob(u));
  result.beyond = a.jobs.filter((j) => have.has(unitJob(j)) && past(j));
  const jobs = a.jobs.filter((j) => have.has(unitJob(j)) && !past(j) && !(skipUsers && ENGINE_USERS.includes(unitJob(j))));
  result.absent = a.jobs.filter((j) => !have.has(unitJob(j)));
  if (!jobs.length) return (result.failed = false), done(null);
  // (with a build: first the shard's other jobs on the pinned engine, then M's built modules laid in and its engine
  //  jobs on them, ci-local told the engine is fresh (CI_LOCAL_ENGINE_BUILT: ENGINE_FULL and the time scale 3, as CI's
  //  engine pass); without one, all of them in one run, as before)
  const engineJobs = builtSnap ? jobs.filter((j) => ENGINE_USERS.includes(unitJob(j))) : [];
  const groups = [[jobs.filter((j) => !engineJobs.includes(j)), {}], [engineJobs, { CI_LOCAL_ENGINE_BUILT: "1" }]].filter(([g]) => g.length);
  result.failed = false;
  result.jobs = [];
  for (const [group, extra] of groups) {
    if (Object.keys(extra).length) restoreDir(join(a.dir, "wasm"), builtSnap);
    // (beside the clone, named for it: several runs, each with its own clone, may share one parent directory)
    const report = join(a.dir, "..", `${basename(a.dir)}.ci-local-report.json`);
    rmSync(report, { force: true });
    const args = ["scripts/ci-local.py", "--only", onlyItems(group).join(","), "--keep-going", "--report-json", report, ...(a.long ? ["--long"] : [])];
    // (CI_LOCAL_CLEAN_IGNORED: this checkout is reused (the image's bake built in it, and one job follows another), so
    //  ci-local removes every git-ignored path but installed packages and the engine before each job, as a fresh runner
    //  starts (#7922))
    // (run under TAILER: ci-local's output passes straight through, as before, and only the failing jobs' last lines are
    //  kept, in memory, by its job markers; no log file)
    const tailsPath = join(a.dir, "..", `${basename(a.dir)}.ci-local-tails.json`);
    rmSync(tailsPath, { force: true });
    const r = spawnSync("python3", ["-I", "-c", TAILER, tailsPath, String(TAILER_KEEP), String(TAIL_JOBS), "python3", ...args], { cwd: a.dir, env: { ...ENV, ...extra, CI_LOCAL_JOB_MARKERS: "1", CI_LOCAL_CLEAN_IGNORED: "1" }, stdio: ["ignore", "inherit", "inherit"] });
    log(`ci-local.py exited ${r.status ?? r.signal}`);
    let rep;
    try { rep = JSON.parse(readFileSync(report, "utf8")); } catch { return done("no_report"); }
    if (rep?.v !== 1 || !Array.isArray(rep.jobs)) return done("no_report");
    result.failed = result.failed || rep.failed !== false || r.status !== 0;
    if (typeof rep.interrupted === "string") result.interrupted = rep.interrupted;
    if (rep.unresolved != null) result.unresolved = String(rep.unresolved);
    // (each report entry under its unit: the job named whole, or its combination's unit; one no unit asked for is dropped)
    const entries = rep.jobs.map((j) => ({ unit: unitOf(group, String(j.name), Number.isInteger(j.index) ? j.index : null), ok: j.ok === true, seconds: Number(j.seconds) || 0 }));
    result.jobs.push(...entries.filter((e) => e.unit != null).map((e) => ({ name: e.unit, ok: e.ok, seconds: e.seconds })));
    if (entries.some((e) => !e.ok)) {
      try { result.job_tails = addTails(result.job_tails ?? {}, JSON.parse(readFileSync(tailsPath, "utf8")), group); } catch { /* (none kept: no tails) */ }
    }
    // (the tailer's file holds lines not yet redacted: gone at once, so nothing can fetch it)
    rmSync(tailsPath, { force: true });
    // (a run that ended with a process it couldn't reap, or interrupted, stops the shard there, as one ci-local run
    //  does: the engine jobs' run isn't started on a machine in that state; its jobs are missing)
    if (result.unresolved != null || result.interrupted != null || r.status == null) break;
  }
  return done(null);
}

// (whether node was started with this file: node's own import.meta.main where it has one (24.2+); ctl-1 runs ci/pretest
//  through /opt/pretest-ctl/current, a link that a deploy may swap while it starts)
const isMain = () => {
  if (typeof import.meta.main === "boolean") return import.meta.main;
  // (an older node: its entry's URL is argv[1] as given under --preserve-symlinks-main, else argv[1]'s real path; only
  //  that one is compared, so the entry and a copy of it imported by its other path are never both main)
  const keep = [...process.execArgv, ...(process.env.NODE_OPTIONS ?? "").split(/\s+/)].includes("--preserve-symlinks-main");
  try { return import.meta.url === pathToFileURL(keep ? process.argv[1] : realpathSync(process.argv[1])).href; } catch { return false; }
};
if (isMain()) {
  let a;
  try {
    a = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`worker-run: ${e.message}`);
    const out = process.argv[process.argv.indexOf("--out") + 1];
    if (process.argv.includes("--out") && out && existsSync(join(out, ".."))) {
      writeResult(out, { v: 1, tree: null, commit: null, failed: true, interrupted: null, unresolved: null, error: "bad_args", jobs: [], started_ms: Date.now(), finished_ms: Date.now() });
    }
    process.exit(2);
  }
  rmSync(a.out, { force: true });
  const hb = startHeartbeat(join(dirname(a.out), "heartbeat.json"));
  const result = run(a);
  hb.stop();
  writeResult(a.out, result);
  process.exit(result.error || result.failed ? 1 : 0);
}
