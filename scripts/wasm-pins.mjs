// The pins of the six WebAssembly modules (wasm/pins.json; design/wasm-artifacts.md).
//   node scripts/wasm-pins.mjs --check              each module's state: pinned, local build, an earlier pin, unidentified, missing
//   node scripts/wasm-pins.mjs --verify-committed   pins.json matches the modules committed at HEAD (while they are committed)
//   node scripts/wasm-pins.mjs --from-committed     write pins.json from the modules committed at HEAD
//   node scripts/wasm-pins.mjs --from-local         write pins.json from the files in wasm/ (a build with the pinned
//                                                   toolchain and the path mapping is byte-identical to CI's), with
//                                                   HEAD's source when the tree has no uncommitted change to it
//   node scripts/wasm-pins.mjs --state              "current" when pins.json records this commit's own source, else
//                                                   "pending" (design/wasm-artifacts.md section 13)
//   node scripts/wasm-pins.mjs --pr-check           on a pull request (its merge commit checked out): wasm/pins.json is
//                                                   unchanged, or changed to pins of the merge's own source (a pins-only
//                                                   pull request; CI then checks them against its build)
//   node scripts/wasm-pins.mjs --mark-local [name]  record a module built here (wasm/<name>.local.json), for SAGEBRUSH_WASM_LOCAL=1
//   node scripts/wasm-pins.mjs --verify-published [--base URL]   every pin is in the bucket with matching length and sha256
//   node scripts/wasm-pins.mjs --pending-age [--max-hours N]   how long the pins have been pending (#16692); exits 1 past N
//                                                   hours (default 24): master's pin commit never landed
//   node scripts/wasm-pins.mjs --self-test          the planted controls: each must fail with its own message
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MODULES, ROOT, SOURCE_PATHS, SOURCE_RULES, pinsDoc, sourcePathspecs, sourceRulesOf, checkModules, committedMismatches, formatPins, loadPins, matches, moduleState, modulePath, parsePins, pinsPath, pinsState, readStamp, runMode, sha256, sourceOf, writeSidecar, readPins } from "./wasm-modules.mjs";
import { DEFAULT_BASE, LIMITS, fetchModules, requireCurrent } from "./wasm-fetch.mjs";
import { MANIFEST, install, pack, policy, readArtifact } from "./wasm-artifact.mjs";
import { BUCKET, awsPut, keyOf, publish } from "./wasm-publish.mjs";
import { masterSync } from "./core-api-stamp.mjs";

// How long this checkout's pins have been pending (#16692): since the first first-parent commit after wasm/pins.json
// last changed that makes them pending, or since that change itself when none follows it.  A commit makes them pending
// when it changes the pinning rules (PIN_RULES: MODULES and sourceOf are wasm-modules.mjs's, the pins wasm-pins.mjs's)
// or the source the pins are the build of: sourceOf at that commit, its own tree with the exclusions applied there, isn't
// sourceOf at the pins' change.  A README's change starts nothing (the Codex review of #18022), a rule's change always
// does, and an excluded file deleted or renamed doesn't (the Codex review of #18053).  The candidates are the commits
// touching SOURCE_PATHS or the rules, exclusions not applied (git log's pathspecs, so the walk stays small); a
// sourceOf that fails counts as a change (the clock older, never a false green).  Current pins: 0.  Only the
// first-parent line counts (master's own history: a merged side branch's commits can predate the pins' change).  A history that can't show the pins' last change is at least as old
// as it reaches: Infinity, past any limit.  That is a history without one, and a shallow one whose boundary commit is
// the change found (a boundary shows every file added, so it proves nothing; --shallow-since or --depth alike).
// Pins pending where they were written (no source, another source's, a module unpinned) are pending since that commit.
// `state` stands in for readPins (a test's).
export const PIN_RULES = ["scripts/wasm-modules.mjs", "scripts/wasm-pins.mjs"];
export function pendingAge({ root = ROOT, now = Date.now(), state = () => readPins(root), source = (rev, rules) => sourceOf(root, rev, rules),
  git = (args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) } = {}) {
  const { state: s, unpinned } = state();
  if (s === "current") return { state: s, unpinned: [], hours: 0, since: null };
  const unknown = { state: s, unpinned, hours: Infinity, since: null };
  const last = git(["log", "--first-parent", "-1", "--format=%H", "--", "wasm/pins.json"]).trim();
  if (!last) return unknown;
  if (git(["rev-parse", "--is-shallow-repository"]).trim() === "true") {
    const file = resolve(root, git(["rev-parse", "--git-path", "shallow"]).trim());
    const boundary = existsSync(file) ? readFileSync(file, "utf8").split("\n").map((l) => l.trim()) : [];
    if (boundary.includes(last)) return unknown;
  }
  // The rules at the pins' commit, its own scripts/wasm-modules.mjs read as data (sourceRulesOf, never run): its source
  // is hashed as they hashed it, not as today's rules would (a module and its SOURCE_PATHS added since would make
  // current pins read pending, the Codex review of #18053).  Every later candidate is hashed by the same rules: a
  // commit that changes them starts the clock itself (PIN_RULES), so none before it has other rules.  A tree without
  // the file (a test's fixture) has today's; one whose file can't be read is pending from the pins' commit.
  let rules = SOURCE_RULES;
  try {
    rules = sourceRulesOf(git(["show", `${last}:scripts/wasm-modules.mjs`]));
  } catch {}
  const pinned = rules && source(last, rules);
  // Pins already pending where they were written (no source, another source's, or a module of that commit's MODULES
  // without a pin) are pending from that commit on: the clock starts there, whatever follows (the Codex review of
  // #18053).  A pins file that can't be read counts as pending: the clock older, never a false green.
  let pendingAtLast = true;
  try {
    const doc = pinsDoc(git(["show", `${last}:wasm/pins.json`]));
    const names = doc?.modules && typeof doc.modules === "object" ? Object.keys(doc.modules) : [];
    pendingAtLast = !(rules && pinned && typeof doc?.source === "string" && doc.source === pinned && rules.modules.every((n) => names.includes(n)));
  } catch {}
  // (first-parent: a merge counts by its diff with its first parent, at the merge's own time, so a merged side branch's
  //  old source change starts the clock when it reached master)
  const paths = [...new Set([...(rules?.paths ?? []), ...SOURCE_PATHS, ...PIN_RULES])];
  const cands = pendingAtLast ? [] : git(["log", "--first-parent", "--reverse", "--format=%H %ct", `${last}..HEAD`, "--", ...paths]).trim().split("\n").filter(Boolean);
  // (the clock is the start of the CURRENT pending stretch: a later commit whose source is the pinned one again (a
  //  change reverted) makes the pins current there, and the stretch restarts at the next change, the Codex review
  //  of #18053 (#18065).  A rule change ends the walk: later commits' sources can't be compared by these rules)
  let next = null;
  for (const line of cands) {
    const [h, ct] = line.split(" ");
    const changed = git(["diff", "--name-only", `${h}^1`, h, "--", ...PIN_RULES]).trim();
    if (changed) { next ??= ct; break; }
    const src = source(h, rules);
    if (src !== null && src === pinned) next = null;
    else next ??= ct;
  }
  const since = Number(next || git(["log", "-1", "--format=%ct", last]).trim()) * 1000;
  return { state: s, unpinned, hours: (now - since) / 3_600_000, since };
}

// --pending-age's verdict: the line it prints, or throws past the limit (the CLI exits 1)
export function pendingAgeVerdict({ argv = [], age = () => pendingAge() } = {}) {
  const i = argv.indexOf("--max-hours");
  const max = i >= 0 ? Number(argv[i + 1]) : 24;
  if (!(Number.isFinite(max) && max > 0)) throw new Error("--max-hours needs a finite positive number of hours");
  const a = age();
  const what = a.state === "current" ? "current" : `pending for ${Number.isFinite(a.hours) ? `${a.hours.toFixed(1)} h` : `longer than this history reaches`}${a.unpinned.length ? `, omitting ${a.unpinned.join(", ")}` : ""}`;
  if (a.hours > max) throw new Error(`wasm/pins.json has been ${what}: over ${max} h, so master's pin commit hasn't landed (the wasm-pins job and the pins/auto pull request; design/wasm-artifacts.md section 13)`);
  return `wasm/pins.json: ${what} (limit ${max} h)`;
}

// Every pin, fetched from `base` (bounded as wasm-fetch's downloads are) and checked
// (pending pins may omit a module new in MODULES, readPins: it has no pin to be served yet, and is reported so)
export async function verifyPublished({ root = ROOT, base = DEFAULT_BASE, limits = LIMITS } = {}) {
  const { pins, unpinned } = readPins(root);
  if (unpinned.length) {
    const pinned = MODULES.filter((n) => !unpinned.includes(n));
    const scratch = mkdtempSync(join(tmpdir(), "wasm-verify-"));
    try {
      mkdirSync(join(scratch, "wasm"));
      writeFileSync(pinsPath(scratch), JSON.stringify({ v: 1, modules: Object.fromEntries(pinned.map((n) => [n, pins[n]])) }));
      await fetchModules({ root: scratch, base, cacheDir: join(scratch, "cache"), limits, log: () => {}, modules: pinned });
      return [...pinned.map((n) => `${n}: published, ${pins[n].bytes} bytes, sha256 ${pins[n].sha256}`), ...unpinned.map((n) => `${n}: no pin yet (a module new in MODULES; master's pin commit pins it)`)];
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
  const scratch = mkdtempSync(join(tmpdir(), "wasm-verify-"));
  try {
    // a fresh root and an empty cache, so only the network can satisfy it
    mkdirSync(join(scratch, "wasm"));
    writeFileSync(pinsPath(scratch), formatPins(pins));
    await fetchModules({ root: scratch, base, cacheDir: join(scratch, "cache"), limits, log: () => {} });
    return MODULES.map((n) => `${n}: published, ${pins[n].bytes} bytes, sha256 ${pins[n].sha256}`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

// A pull request never carries a pin (design/wasm-artifacts.md section 13): master's CI commits it after the merge.
// The one exception is a pull request whose pins record its merge's own source, which CI then checks against its own
// build (a pins-only pull request, while no automatic pin commit is configured), and a master sync: a merge that only
// carries master's own pins into a track, byte for byte, over pins master once had (core-api-stamp.mjs masterSync on
// wasm/pins.json, with history; rlead's #6198, Dec 8 2026).  masterRef: "origin/master" in CI; without it, no sync (fail closed).  Returns the problems.
// (and why it passes: unchanged, this source's own pins, or a master sync; Codex #6523 r1, 3)
export function prPinsVerdict({ root = ROOT, base = "HEAD^1", head = "HEAD", state = () => pinsState(root), masterRef = "origin/master" } = {}) {
  const changed = execFileSync("git", ["-C", root, "diff", "--name-only", base, head, "--", "wasm/pins.json"], { encoding: "utf8" }).trim();
  if (!changed) return { problems: [], reason: "unchanged by this pull request" };
  if (state() === "current") return { problems: [], reason: "this source's own pins" };
  const git = (args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  if (base === "HEAD^1" && head === "HEAD" && masterSync(git, masterRef, ["wasm/pins.json"], { history: true })) {
    return { problems: [], reason: "a master sync: master's own pins at this merge's merge base, over pins master held" };
  }
  return { problems: ["wasm/pins.json: a pull request doesn't change the pins (master's CI commits this source's pin after the merge). Drop the change: git checkout origin/master -- wasm/pins.json"], reason: null };
}
export const prPinsProblems = (opts) => prPinsVerdict(opts).problems;

function pinsFrom(read) {
  const modules = {};
  for (const n of MODULES) {
    const bytes = read(n);
    modules[n] = { sha256: sha256(bytes), bytes: bytes.length };
  }
  return modules;
}

// ---- the planted controls: a small fixture root, served by a local HTTP server
async function selfTest() {
  const results = [];
  const expect = async (what, fn, pattern) => {
    try {
      await fn();
      results.push(`FAIL ${what}: no error`);
    } catch (e) {
      const ok = pattern.test(e.message);
      results.push(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: wrong error: ${e.message.split("\n").join(" | ")}`}`);
    }
  };
  const pass = async (what, fn) => {
    try {
      const r = await fn();
      results.push(r === false ? `FAIL ${what}` : `ok   ${what}`);
    } catch (e) {
      results.push(`FAIL ${what}: ${e.message.split("\n").join(" | ")}`);
    }
  };
  const dir = mkdtempSync(join(tmpdir(), "wasm-pins-self-test-"));
  const mods = Object.fromEntries(MODULES.map((n, i) => [n, Buffer.from(`\0asm\x01\0\0\0 fixture ${n} ${"x".repeat(100 + i)}`)]));
  const pinsOf = (m) => Object.fromEntries(MODULES.map((n) => [n, { sha256: sha256(m[n]), bytes: m[n].length }]));
  const served = new Map(MODULES.map((n) => [`${sha256(mods[n])}.wasm`, mods[n]]));
  let requests = 0, mode = "ok", live = 0;
  const server = createServer((req, res) => {
    requests++;
    // a response counts as live until it is finished or its connection is closed
    live++;
    let counted = true;
    const done = () => counted && (counted = false, live--);
    res.on("finish", done);
    res.on("close", done);
    const key = req.url.split("?")[0].split("/").pop();
    if (mode === "500") return res.writeHead(500).end();
    if (mode === "slow") return; // never answers: the headers limit must fire
    // answers, with the right bytes, only after the header limit and before the download limit of the control below
    if (mode === "late") return void setTimeout(() => res.destroyed || res.writeHead(200, { "content-type": "application/wasm" }).end(served.get(key)), 650);
    if (mode === "stall") return res.writeHead(200, { "content-type": "application/wasm" }).write("\0asm"); // headers, then a body that never ends
    if (mode === "stream500") return res.writeHead(500).write("error page that never ends");
    if (mode === "biglen") return res.writeHead(200, { "content-length": String(1 << 30) }).write("\0asm");
    let body = served.get(key);
    if (!body) return res.writeHead(404).end();
    if (mode === "wrong") body = Buffer.from(body).fill(0x41, 8);
    if (mode === "extra") body = Buffer.concat([body, Buffer.from("!")]);
    if (mode === "huge") body = Buffer.alloc(body.length * 4, 1);
    res.writeHead(200, { "content-type": "application/wasm" }).end(body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}/wasm/sha256/`;
  // Short enough that a control's failure comes fast, and loose enough for a local server on a loaded machine
  // (a 300 ms header limit failed clean fetches there).  The controls that test a limit set it themselves.
  const fast = { ...LIMITS, headersMs: 1_000, downloadMs: 5_000, backoffMs: [10, 20], deadlineMs: 30_000 };
  const root = (name) => {
    const r = join(dir, name);
    mkdirSync(join(r, "wasm"), { recursive: true });
    writeFileSync(pinsPath(r), formatPins(pinsOf(mods)));
    return r;
  };
  const opts = (r, extra = {}) => ({ root: r, base, cacheDir: join(r, "cache"), limits: fast, log: () => {}, ...extra });
  try {
    // pins.json itself
    await expect("pins.json with an extra module", async () => parsePins(JSON.stringify({ v: 1, modules: { ...pinsOf(mods), "x.wasm": { sha256: "0".repeat(64), bytes: 1 } } })), /exactly/);
    await expect("pins.json with a short sha256", async () => parsePins(JSON.stringify({ v: 1, modules: { ...pinsOf(mods), [MODULES[0]]: { sha256: "abc", bytes: 1 } } })), /64 lowercase hex/);
    await expect("pins.json with a malformed source", async () => parsePins(JSON.stringify({ v: 1, source: "abc", modules: pinsOf(mods) })), /source needs 64 lowercase hex/);
    await expect("pins.json with an unknown key", async () => parsePins(JSON.stringify({ v: 1, built: "x", modules: pinsOf(mods) })), /unknown keys built/);
    await pass("pins.json with a source parses, and formatPins writes it back", async () => {
      const text = formatPins(pinsOf(mods), "a".repeat(64));
      return JSON.stringify(parsePins(text)) === JSON.stringify(pinsOf(mods)) && JSON.parse(text).source === "a".repeat(64) && !("source" in JSON.parse(formatPins(pinsOf(mods))));
    });
    // the fetch: a clean download, then the controls
    const r1 = root("r1");
    await pass("a cold fetch downloads all five and they check as pinned", async () => {
      await fetchModules(opts(r1));
      return checkModules({ root: r1, mode: "pinned" }).every((l) => l.endsWith("pinned"));
    });
    await pass("a second run makes no request", async () => {
      const before = requests;
      await fetchModules(opts(r1));
      return requests === before;
    });
    {
      mode = "500";
      const lim = { ...fast, parallel: 1, backoffMs: [60, 120] }, rr = root("r-retry");
      writeFileSync(pinsPath(rr), formatPins(pinsOf(mods)));
      for (const n of MODULES.slice(1)) writeFileSync(modulePath(n, rr), mods[n]); // only the first module to fetch
      const before = requests, t0 = Date.now();
      await expect("a 5xx is retried", () => fetchModules(opts(rr, { limits: lim })), /HTTP 500/);
      const n = requests - before, ms = Date.now() - t0;
      results.push(n === lim.attempts && ms >= 180 ? `ok   ...exactly ${n} attempts, with the backoff (${ms} ms)` : `FAIL ...${n} attempts in ${ms} ms (expected ${lim.attempts}, at least 180 ms)`);
      mode = "ok";
    }
    for (const [m, what, pattern] of [["wrong", "wrong bytes with the right length", /don't match the pin/], ["extra", "the right bytes plus one", /more than the pinned/], ["huge", "an oversized download", /more than the pinned/], ["500", "a 5xx on every attempt", /HTTP 500/]]) {
      const r = root(`r-${m}`);
      mode = m;
      await expect(`the fetch refuses ${what}`, () => fetchModules(opts(r)), pattern);
      mode = "ok";
      await pass(`...and leaves no module and no partial file (${m})`, async () => MODULES.every((n) => !existsSync(modulePath(n, r))) && !execFileSync("find", [r, "-name", "*.part"], { encoding: "utf8" }).trim());
    }
    mode = "slow";
    await expect("an origin that never answers fails within the limits", () => fetchModules(opts(root("r-slow"), { limits: { ...fast, headersMs: 300, downloadMs: 1_000, deadlineMs: 5_000 } })), /no response headers within 0\.3 s/);
    // the header limit is its own timer: an answer that comes after it, though well within the download limit, is
    // refused (the server's 650 ms timer starts after the fetch's 300 ms one, so this holds however loaded the machine)
    mode = "late";
    await expect("an origin that answers only after the header limit fails on it", () => fetchModules(opts(root("r-late"), { limits: { ...fast, headersMs: 300, downloadMs: 1_000 } })), /no response headers within 0\.3 s/);
    mode = "ok";
    // stopping: the whole-run deadline, a stalled body, and responses that are rejected mid-stream
    // the server sees a rejected response close a little after the fetch aborts it (later on a loaded machine):
    // wait until none is live, for at most 5 s
    const settle = async () => {
      for (const t0 = Date.now(); live > 0 && Date.now() - t0 < 5_000; ) await new Promise((r) => setTimeout(r, 20));
    };
    mode = "stall";
    {
      // (in event order, not by the clock: a busy machine fires the deadline's timer late, and a request started
      // before it fired isn't late.  The deadline is seen when it aborts a request in flight.)
      const realFetch = globalThis.fetch;
      let seq = 0, fired = Infinity;
      const calls = [];
      globalThis.fetch = (url, init) => {
        calls.push(++seq);
        init.signal.addEventListener("abort", () => /whole run took more than/.test(init.signal.reason?.message) && (fired = Math.min(fired, ++seq)), { once: true });
        return realFetch(url, init);
      };
      const t0 = Date.now(), rd = root("r-deadline");
      try {
        await expect("the whole-run deadline stops the run, queued modules included", () => fetchModules(opts(rd, { limits: { ...fast, headersMs: 1_000, downloadMs: 5_000, attempts: 1, deadlineMs: 80 } })), /whole run took more than/);
      } finally {
        globalThis.fetch = realFetch;
      }
      const elapsed = Date.now() - t0, late = calls.filter((i) => i > fired).length;
      results.push(fired < Infinity && elapsed < 2_000 && late === 0 ? `ok   ...within ${elapsed} ms, and no request starts after the deadline` : `FAIL ...took ${elapsed} ms; ${late} requests started after the deadline${fired === Infinity ? " (the deadline aborted no request)" : ""}`);
      const left = readdirSync(join(rd, "wasm")).filter((f) => f !== "pins.json");
      results.push(left.length === 0 ? "ok   ...and installs nothing in wasm/" : `FAIL ...left ${left.join(", ")} in wasm/`);
    }
    await expect("a body that stalls after its headers is stopped by the download limit", () => fetchModules(opts(root("r-stall"), { limits: { ...fast, headersMs: 1_000, downloadMs: 200, attempts: 1, deadlineMs: 5_000 } })), /not complete within/);
    for (const [m, what, pattern] of [["stream500", "a 5xx whose body never ends, on every attempt", /HTTP 500/], ["biglen", "a content-length past the pinned length", /more than the pinned/]]) {
      mode = m;
      // the fetch's own view: a request is open from the call until its signal aborts.  The server sees
      // each close a little later, so its count can briefly overlap the next request on a slow machine.
      const realFetch = globalThis.fetch;
      let open = 0, most = 0;
      globalThis.fetch = (url, init) => {
        let counted = true;
        open++;
        most = Math.max(most, open);
        init.signal.addEventListener("abort", () => counted && (counted = false, open--), { once: true });
        return realFetch(url, init);
      };
      try {
        await expect(`the fetch refuses ${what}`, () => fetchModules(opts(root(`r-${m}`))), pattern);
      } finally {
        globalThis.fetch = realFetch;
      }
      await settle();
      results.push(live === 0 && open === 0 && most <= LIMITS.parallel ? `ok   ...and closes every rejected response (none live afterwards; at most ${most} open at once)` : `FAIL ...${live} responses still live afterwards, ${open} never closed; ${most} open at once`);
    }
    mode = "ok";
    await expect("an unreachable origin fails", () => fetchModules({ ...opts(root("r-down")), base: "http://127.0.0.1:9/" }), /ECONNREFUSED|fetch failed|refused/i);
    const r404 = root("r404");
    writeFileSync(pinsPath(r404), formatPins({ ...pinsOf(mods), [MODULES[1]]: { sha256: "f".repeat(64), bytes: 10 } }));
    for (const n of MODULES) if (n !== MODULES[1]) writeFileSync(modulePath(n, r404), mods[n]);
    {
      const before = requests;
      await expect("an unpublished pin says so (404, not retried)", () => fetchModules(opts(r404)), /isn't published yet/);
      results.push(requests - before === 1 ? "ok   ...with exactly one request" : `FAIL ...${requests - before} requests for a 404`);
    }
    await expect("--offline with an empty cache fails at once", () => fetchModules({ ...opts(root("r-off")), offline: true }), /--offline makes no request/);
    // a branch switch: bytes this machine installed for an earlier pin are replaced from the cache, with no request
    const r2 = root("r2");
    await fetchModules(opts(r2));
    const newer = { ...mods, [MODULES[0]]: Buffer.concat([mods[MODULES[0]], Buffer.from(" v2")]) };
    served.set(`${sha256(newer[MODULES[0]])}.wasm`, newer[MODULES[0]]);
    writeFileSync(pinsPath(r2), formatPins(pinsOf(newer)));
    await fetchModules(opts(r2)); // to the new pin (downloads one)
    writeFileSync(pinsPath(r2), formatPins(pinsOf(mods)));
    await pass("switching back to a cached pin replaces the installed module with no request", async () => {
      const before = requests;
      await fetchModules(opts(r2));
      return requests === before && moduleState(MODULES[0], pinsOf(mods)[MODULES[0]], r2).state === "pinned";
    });
    // unidentified bytes, a local build and its sidecar
    const r3 = root("r3");
    await fetchModules(opts(r3));
    writeFileSync(modulePath(MODULES[2], r3), Buffer.from("not ours"));
    await expect("unidentified bytes in wasm/ are refused", () => fetchModules(opts(r3)), /--force/);
    await expect("...and fail the pinned check", async () => checkModules({ root: r3, mode: "pinned" }), /matches neither/);
    writeSidecar(MODULES[2], r3);
    await expect("a local build fails the pinned check", async () => checkModules({ root: r3, mode: "pinned" }), /local build/);
    await pass("...and passes in local mode, labelled", async () => checkModules({ root: r3, mode: "local" }).some((l) => /using a local build/.test(l)));
    await pass("--force replaces a local build that has its sidecar", async () => {
      const rl = root("r-local");
      await fetchModules(opts(rl));
      writeFileSync(modulePath(MODULES[0], rl), Buffer.from("built here"));
      writeSidecar(MODULES[0], rl);
      const kept = (await fetchModules(opts(rl))).find((r) => r.name === MODULES[0]).action.startsWith("kept a local build");
      await fetchModules({ ...opts(rl), force: true });
      return kept && moduleState(MODULES[0], pinsOf(mods)[MODULES[0]], rl).state === "pinned";
    });
    writeFileSync(modulePath(MODULES[2], r3), Buffer.from("not ours either"));
    await expect("a sidecar that doesn't match its module is refused", async () => checkModules({ root: r3, mode: "local" }), /matches neither/);
    await pass("--force replaces them with the pinned bytes", async () => {
      await fetchModules({ ...opts(r3), force: true });
      return checkModules({ root: r3, mode: "pinned" }).length === MODULES.length;
    });
    await expect("local mode is refused under CI", async () => runMode({ SAGEBRUSH_WASM_LOCAL: "1", CI: "true" }), /refused under CI/);
    await expect("a missing module names the fix", async () => checkModules({ root: root("r-missing"), mode: "pinned" }), /is missing: run node scripts\/wasm-fetch\.mjs/);
    await pass("an oversized file in wasm/ is unidentified without being read", async () => {
      const ro = root("r-oversized");
      execFileSync("truncate", ["-s", String(1 << 30), modulePath(MODULES[0], ro)]); // 1 GiB, sparse
      const t0 = Date.now(), st = moduleState(MODULES[0], pinsOf(mods)[MODULES[0]], ro);
      return st.state === "unidentified" && Date.now() - t0 < 200;
    });
    await pass("an oversized cache entry is dropped without being read", async () => {
      const rq = root("r-cache-oversized"), cache = join(rq, "cache");
      mkdirSync(cache, { recursive: true });
      execFileSync("truncate", ["-s", String(1 << 30), join(cache, `${sha256(mods[MODULES[0]])}.wasm`)]);
      const t0 = Date.now();
      await fetchModules(opts(rq));
      return Date.now() - t0 < 1_000 && matches(readFileSync(modulePath(MODULES[0], rq)), pinsOf(mods)[MODULES[0]]);
    });
    // two runs sharing one cache
    const shared = join(dir, "shared-cache");
    const [ra, rb] = [root("ra"), root("rb")];
    await pass("two concurrent fetches into one cache both end pinned", async () => {
      await Promise.all([fetchModules({ ...opts(ra), cacheDir: shared }), fetchModules({ ...opts(rb), cacheDir: shared })]);
      return [ra, rb].every((r) => checkModules({ root: r, mode: "pinned" }).length === MODULES.length);
    });
    await pass("a cache entry whose bytes don't match its name is dropped, not used", async () => {
      const rc = root("rc");
      const cache = join(rc, "cache");
      mkdirSync(cache, { recursive: true });
      const corrupt = Buffer.from(mods[MODULES[3]]);
      corrupt[corrupt.length - 1] ^= 1; // the pinned length, one byte different
      writeFileSync(join(cache, `${sha256(mods[MODULES[3]])}.wasm`), corrupt);
      await fetchModules(opts(rc));
      return matches(readFileSync(modulePath(MODULES[3], rc)), pinsOf(mods)[MODULES[3]]);
    });
    // the committed modules against pins.json: all five, none, or a partial set; and git failures
    const repo = join(dir, "repo");
    mkdirSync(join(repo, "wasm"), { recursive: true });
    const g = (...a) => execFileSync("git", ["-C", repo, ...a], { stdio: "ignore" });
    g("init", "-q");
    g("config", "user.email", "self-test@example.invalid");
    g("config", "user.name", "self-test");
    writeFileSync(pinsPath(repo), formatPins(pinsOf(mods)));
    for (const n of MODULES) writeFileSync(modulePath(n, repo), mods[n]);
    g("add", "-A");
    g("commit", "-qm", "all five");
    await pass("all five committed and matching their pins pass", async () => committedMismatches({ root: repo }).length === 0);
    const head = execFileSync("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    rmSync(modulePath(MODULES[2], repo));
    symlinkSync(MODULES[0], modulePath(MODULES[2], repo));
    g("add", "-A");
    g("commit", "-qm", "a symlink");
    await pass("a module committed as a symlink fails, naming it", async () => committedMismatches({ root: repo }).some((l) => l.startsWith(MODULES[2]) && /not a regular file \(120000/.test(l)));
    g("reset", "-q", "--hard", head);
    chmodSync(modulePath(MODULES[2], repo), 0o755);
    g("add", "-A");
    g("commit", "-qm", "an executable");
    await pass("a module committed as executable fails, naming it", async () => committedMismatches({ root: repo }).some((l) => l.startsWith(MODULES[2]) && /not a regular file \(100755/.test(l)));
    g("reset", "-q", "--hard", head);
    chmodSync(modulePath(MODULES[2], repo), 0o644);
    writeFileSync(modulePath(MODULES[3], repo), Buffer.from("changed"));
    g("commit", "-qam", "one changed");
    await pass("a committed module that differs from its pin fails, naming it", async () => committedMismatches({ root: repo }).some((l) => l.startsWith(MODULES[3])));
    await pass("a pin whose length differs from the committed module fails, naming it", async () => committedMismatches({ root: repo, pins: { ...pinsOf(mods), [MODULES[3]]: { sha256: sha256(Buffer.from("changed")), bytes: 8 } } }).some((l) => l.startsWith(MODULES[3])));
    g("rm", "-q", `wasm/${MODULES[1]}`);
    g("commit", "-qm", "one removed");
    await pass("a partial set fails, naming the missing module", async () => committedMismatches({ root: repo }).some((l) => new RegExp(`only ${MODULES.length - 1} of the ${MODULES.length}`).test(l) && l.includes(MODULES[1])));
    g("rm", "-q", ...MODULES.filter((n) => n !== MODULES[1]).map((n) => `wasm/${n}`));
    g("commit", "-qm", "none");
    await pass("no module committed passes (nothing to compare)", async () => committedMismatches({ root: repo }).length === 0);
    await expect("an unknown revision is an error, not a pass", async () => committedMismatches({ root: repo, rev: "no-such-rev" }), /is not a commit/);
    // Original regression coverage: https://github.com/sagemathinc/sagebrush/issues/3928
    // Finding: https://github.com/sagemathinc/sagebrush/pull/3903#issuecomment-7434932580
    // Nest inside a valid repository so enclosing-worktree discovery is exercised
    // even when TMPDIR is outside a checkout. A local invalid gitdir marker then
    // isolates just this synthetic non-repository; normal Git discovery stays on.
    const nonRepo = join(repo, "non-repository");
    mkdirSync(join(nonRepo, "wasm"), { recursive: true });
    writeFileSync(pinsPath(nonRepo), formatPins(pinsOf(mods)));
    await pass("an ordinary child discovers its valid enclosing repository", async () => committedMismatches({ root: nonRepo }).length === 0);
    writeFileSync(join(nonRepo, ".git"), "gitdir: missing-repository\n");
    await expect("a directory that isn't a repository is an error", async () => committedMismatches({ root: nonRepo }), /is not a commit/);
    await pass("the enclosing repository remains valid after isolating its child", async () => committedMismatches({ root: repo }).length === 0);
    // the CI artifact: exactly the five modules and this run's manifest, every module matching it
    const run = { GITHUB_RUN_ID: "7", GITHUB_SHA: "c".repeat(40), GITHUB_EVENT_NAME: "push" };
    const artifact = (name, env = run) => {
      const ra = root(`ra-${name}`), d = join(ra, "artifact");
      for (const n of MODULES) writeFileSync(modulePath(n, ra), mods[n]);
      pack(d, { root: ra, env });
      return { ra, d };
    };
    await pass("an artifact of this run installs all five, pinned", async () => {
      const { d } = artifact("ok"), rt = root("ra-target");
      return install(d, { root: rt, env: run }).mode === "pinned" && checkModules({ root: rt, mode: "pinned" }).length === MODULES.length;
    });
    await pass("with pending pins (another source's), an artifact that doesn't match them installs, fresh, and records nothing as pinned", async () => {
      const { d } = artifact("pending"), rt = root("ra-pending-target");
      writeFileSync(pinsPath(rt), formatPins({ ...pinsOf(mods), [MODULES[0]]: { sha256: "e".repeat(64), bytes: 9 } }, "b".repeat(64)));
      const r = install(d, { root: rt, env: run, source: "a".repeat(64) });
      return r.mode === "fresh" && Object.keys(readStamp(rt)).length === 0 && moduleState(MODULES[0], loadPins(rt)[MODULES[0]], rt).state !== "pinned";
    });
    for (const n of MODULES) {
      await expect(`an artifact missing ${n} is refused`, async () => {
        const { d } = artifact(`miss-${n}`);
        rmSync(join(d, n));
        return readArtifact(d, { env: run });
      }, new RegExp(`missing: ${n.replace(".", "\\.")}`));
    }
    await expect("an artifact with an extra file is refused", async () => {
      const { d } = artifact("extra");
      writeFileSync(join(d, "notes.txt"), "x");
      return readArtifact(d, { env: run });
    }, /unexpected files: notes\.txt/);
    await expect("an artifact with a corrupted member is refused", async () => {
      const { d } = artifact("corrupt");
      const b = readFileSync(join(d, MODULES[2]));
      b[b.length - 1] ^= 1;
      writeFileSync(join(d, MODULES[2]), b);
      return readArtifact(d, { env: run });
    }, new RegExp(`${MODULES[2].replace(".", "\\.")}: .*the manifest says`));
    await expect("an artifact from another run is refused", async () => readArtifact(artifact("other-run", { ...run, GITHUB_RUN_ID: "6" }).d, { env: run }), /from run 6 .* not this run/);
    await expect("an artifact from another commit is refused", async () => readArtifact(artifact("other-sha", { ...run, GITHUB_SHA: "d".repeat(40) }).d, { env: run }), /not this run/);
    // the pin policy (design/wasm-artifacts.md section 13): a build that doesn't match the pins
    const freshMods = { ...pinsOf(mods), [MODULES[0]]: { sha256: "e".repeat(64), bytes: 9 } };
    const src = "a".repeat(64);
    const rPending = root("r-policy-pending"), rCurrent = root("r-policy-current");
    writeFileSync(pinsPath(rPending), formatPins(pinsOf(mods), "b".repeat(64)));
    writeFileSync(pinsPath(rCurrent), formatPins(pinsOf(mods), src));
    const events = [
      { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/master" }, { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF: "refs/heads/master" },
      { GITHUB_EVENT_NAME: "schedule" }, { GITHUB_EVENT_NAME: "pull_request", GITHUB_BASE_REF: "master", GITHUB_HEAD_REF: "x" },
      { GITHUB_EVENT_NAME: "pull_request", GITHUB_BASE_REF: "master", GITHUB_HEAD_REF: "track/math" },
      { GITHUB_EVENT_NAME: "merge_group", GITHUB_REF_NAME: "gh-readonly-queue/master/pr-7-cccccccccccccccccccccccccccccccccccccccc" },
      { GITHUB_EVENT_NAME: "push", GITHUB_REF_NAME: "track/math" },
    ];
    for (const env of events) {
      const what = `${env.GITHUB_EVENT_NAME} ${env.GITHUB_REF ?? env.GITHUB_REF_NAME ?? env.GITHUB_HEAD_REF ?? ""}`.trim();
      await pass(`pending pins (another source's build), ${what}: every reader runs the fresh build, labelled`, async () => {
        const r = policy(freshMods, { root: rPending, env, source: src });
        return r.mode === "fresh" && r.lines.some((l) => l.startsWith(`${MODULES[0]}: fresh build (pin mismatch)`)) && r.lines.some((l) => /pin is pending/.test(l));
      });
      await expect(`pins of this very source that differ from the build, ${what}: an error`, async () => policy(freshMods, { root: rCurrent, env, source: src }), /records this very source .* isn't reproducible/);
    }
    await pass("pins without a source are pending", async () => policy(freshMods, { root: r1, env: { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/master" }, source: src }).mode === "fresh");
    await pass("a tree whose source is unknown (no git) has pending pins", async () => policy(freshMods, { root: rCurrent, env: { GITHUB_EVENT_NAME: "pull_request" }, source: null }).mode === "fresh");
    for (const env of [{ GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/tags/v1.2.3", GITHUB_REF_TYPE: "tag" }, { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/tags/app-v1" }]) {
      await expect(`a release (${env.GITHUB_REF}) with pending pins: refused`, async () => policy(freshMods, { root: rPending, env, source: src }), /a release builds only from a commit whose pins are its own/);
    }
    await expect("a release's fetch (wasm-fetch.mjs --release) with pending pins: refused", async () => requireCurrent({ root: rPending, state: "pending" }), /a release ships only a commit whose pins are its own/);
    await expect("...the real state of a fixture without git: pending, refused", async () => requireCurrent({ root: rCurrent }), /pin is pending/);
    await pass("...and with current pins it passes", async () => (requireCurrent({ root: rCurrent, state: "current" }), true));
    await pass("a release whose build equals its pins: pinned", async () => policy(pinsOf(mods), { root: rCurrent, env: { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/tags/v1.2.3", GITHUB_REF_TYPE: "tag" }, source: src }).mode === "pinned");
    // a pull request doesn't change the pins, unless to its merge's own source's pins (prPinsProblems)
    {
      const pr = join(dir, "pr-repo");
      mkdirSync(join(pr, "wasm"), { recursive: true });
      const gp = (...a) => execFileSync("git", ["-C", pr, ...a], { stdio: "ignore" });
      gp("init", "-q");
      gp("config", "user.email", "self-test@example.invalid");
      gp("config", "user.name", "self-test");
      writeFileSync(pinsPath(pr), formatPins(pinsOf(mods)));
      writeFileSync(join(pr, "notes.txt"), "a\n");
      gp("add", "-A");
      gp("commit", "-qm", "base");
      writeFileSync(join(pr, "notes.txt"), "b\n");
      gp("commit", "-qam", "a change without pins");
      await pass("a pull request that leaves wasm/pins.json alone passes", async () => prPinsProblems({ root: pr, state: () => "pending" }).length === 0);
      writeFileSync(pinsPath(pr), formatPins(freshMods));
      gp("commit", "-qam", "a pin change");
      await pass("a pull request that changes wasm/pins.json to pending pins fails, naming the fix", async () => prPinsProblems({ root: pr, state: () => "pending" }).some((l) => /doesn't change the pins.*git checkout origin\/master -- wasm\/pins\.json/.test(l)));
      await pass("...and passes when they are its merge's own source's pins (a pins-only pull request)", async () => prPinsProblems({ root: pr, state: () => "current" }).length === 0);
      await pass("...with the real state: pins without a source are pending", async () => prPinsProblems({ root: pr }).length === 1);
      // (a master sync: a track merges new master history, whose pins master's CI committed; the track never set its
      //  own.  It carries master's pins byte for byte: passes.  rlead's #6198, Dec 8 2026)
      gp("reset", "-q", "--hard", "HEAD~1");
      const fork = execFileSync("git", ["-C", pr, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
      gp("checkout", "-q", "-b", "mainline");
      writeFileSync(pinsPath(pr), formatPins(freshMods));
      gp("commit", "-qam", "master's CI commits a pin");
      gp("checkout", "-q", "-b", "track", fork);
      writeFileSync(join(pr, "track.txt"), "t\n");
      gp("add", "-A");
      gp("commit", "-qm", "track work");
      gp("merge", "-q", "--no-ff", "--no-edit", "mainline");
      await pass("a master sync carrying master's pins, byte for byte, passes", async () => prPinsProblems({ root: pr, state: () => "pending", masterRef: "mainline" }).length === 0);
      await pass("...and fails closed without master's ref", async () => prPinsProblems({ root: pr, state: () => "pending", masterRef: "no-such-ref" }).length === 1);
      writeFileSync(pinsPath(pr), formatPins(pinsOf(mods)) + "\n");
      gp("commit", "-q", "--amend", "--no-edit", "-a");
      await pass("...and a sync whose pins aren't master's fails", async () => prPinsProblems({ root: pr, state: () => "pending", masterRef: "mainline" }).length === 1);
      // (the track kept master's older pins through an earlier sync, master's pins moved on: stale, not its own; passes)
      gp("checkout", "-q", "mainline");
      writeFileSync(pinsPath(pr), formatPins(freshMods).replace(/\n$/, "\n\n\n"));
      gp("commit", "-qam", "master's CI commits a newer pin");
      writeFileSync(join(pr, "m.txt"), "m\n");
      gp("add", "-A");
      gp("commit", "-qm", "master moves on");
      gp("checkout", "-q", "-B", "stale", "track");
      gp("reset", "-q", "--hard", "HEAD^1");
      gp("merge", "-q", "--no-ff", "--no-edit", "mainline~2");
      gp("checkout", "-q", "HEAD^1", "--", "wasm/pins.json");
      gp("commit", "-q", "--amend", "--no-edit", "-a");
      gp("merge", "-q", "--no-ff", "--no-edit", "mainline");
      gp("checkout", "-q", "mainline", "--", "wasm/pins.json");
      gp("commit", "-q", "--amend", "--no-edit", "-a");
      await pass("a sync over pins the track kept from an older master passes", async () => prPinsProblems({ root: pr, state: () => "pending", masterRef: "mainline" }).length === 0);
      // (the track set pins of its own, then syncs: taking master's would roll them back, so no sync)
      gp("checkout", "-q", "-B", "owntrack", fork);
      writeFileSync(pinsPath(pr), formatPins(freshMods).replace(/\n$/, "\n\n"));
      gp("commit", "-qam", "the track's own pins");
      gp("merge", "-q", "--no-ff", "--no-edit", "-X", "theirs", "mainline");
      gp("checkout", "-q", "mainline", "--", "wasm/pins.json");
      gp("commit", "-q", "--amend", "--no-edit", "-a");
      await pass("...and a sync over the track's own pins fails", async () => prPinsProblems({ root: pr, state: () => "pending", masterRef: "mainline" }).length === 1);
      // (HEAD is master itself, its CI's pin commit: never a sync)
      gp("checkout", "-q", "mainline~1");
      await pass("...and master's own commit is never a sync", async () => prPinsProblems({ root: pr, state: () => "pending", masterRef: "mainline" }).length === 1);
    }
    // (Codex #6523 r1, 1 and 2: the pins master held are its first-parent snapshots, a merge's resolution included,
    //  never a topic branch's: master resolves a merge's pin conflict to 104, then 105 and 106; a track that kept 104
    //  through a sync passes its next sync; a track holding the topic's 103, which master never adopted, fails)
    {
      const h = join(dir, "history-repo");
      mkdirSync(join(h, "wasm"), { recursive: true });
      const gh = (...a) => execFileSync("git", ["-C", h, ...a], { stdio: "ignore" });
      const pin = (v) => writeFileSync(pinsPath(h), `{"pin": ${v}}\n`);
      gh("init", "-q", "-b", "mainline");
      gh("config", "user.email", "self-test@example.invalid");
      gh("config", "user.name", "self-test");
      pin(101); gh("add", "-A"); gh("commit", "-qm", "101");
      pin(102); gh("commit", "-qam", "102");
      gh("checkout", "-q", "-b", "topic");
      pin(103); gh("commit", "-qam", "the topic's 103");
      gh("checkout", "-q", "mainline");
      writeFileSync(join(h, "m.txt"), "m\n"); gh("add", "-A"); gh("commit", "-qm", "master moves");
      execFileSync("git", ["-C", h, "merge", "-q", "--no-ff", "--no-edit", "-X", "theirs", "topic"], { stdio: "ignore" });
      pin(104); gh("commit", "-q", "--amend", "--no-edit", "-a");
      const resolved = execFileSync("git", ["-C", h, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
      pin(105); gh("commit", "-qam", "105");
      const at105 = execFileSync("git", ["-C", h, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
      pin(106); gh("commit", "-qam", "106");
      // (the track: from the resolving merge, keeps 104 through its sync to 105, then syncs to 106)
      gh("checkout", "-q", "-b", "track", resolved);
      writeFileSync(join(h, "t.txt"), "t\n"); gh("add", "-A"); gh("commit", "-qm", "track work");
      gh("merge", "-q", "--no-ff", "--no-edit", "-X", "ours", at105);
      pin(104); gh("commit", "-q", "--amend", "--no-edit", "-a");
      gh("merge", "-q", "--no-ff", "--no-edit", "-X", "theirs", "mainline");
      pin(106); gh("commit", "-q", "--amend", "--no-edit", "-a");
      await pass("a sync over the pin a master merge resolved to (104, then 105 and 106) passes", async () => prPinsProblems({ root: h, state: () => "pending", masterRef: "mainline" }).length === 0);
      await pass("...and says it is a master sync", async () => /a master sync/.test(prPinsVerdict({ root: h, state: () => "pending", masterRef: "mainline" }).reason ?? ""));
      // (the track holds the topic's 103 at 105's merge base, then syncs to 106)
      gh("checkout", "-q", "-b", "track2", at105);
      pin(103); gh("commit", "-qam", "the topic's pin on the track");
      gh("merge", "-q", "--no-ff", "--no-edit", "-X", "theirs", "mainline");
      pin(106); gh("commit", "-q", "--amend", "--no-edit", "-a");
      await pass("...and a sync over the topic's 103, which master never held, fails", async () => prPinsProblems({ root: h, state: () => "pending", masterRef: "mainline" }).length === 1);
    }
    // (Codex #6523 r2: master and a track merge the same topic separately; the track's old merge base is the topic's
    //  tip, off master's first-parent line.  A track holding the topic's 103, which master never held, fails; a track
    //  holding master's 102, which master held, passes)
    {
      const h = join(dir, "shared-topic-repo");
      mkdirSync(join(h, "wasm"), { recursive: true });
      const gs = (...a) => execFileSync("git", ["-C", h, ...a], { stdio: "ignore" });
      const rev = (r) => execFileSync("git", ["-C", h, "rev-parse", r], { encoding: "utf8" }).trim();
      const pin = (v) => writeFileSync(pinsPath(h), `{"pin": ${v}}\n`);
      gs("init", "-q", "-b", "mainline");
      gs("config", "user.email", "self-test@example.invalid");
      gs("config", "user.name", "self-test");
      pin(101); gs("add", "-A"); gs("commit", "-qm", "101");
      pin(102); gs("commit", "-qam", "102");
      const at102 = rev("HEAD");
      gs("checkout", "-q", "-b", "topic");
      pin(103); gs("commit", "-qam", "the topic's 103");
      const topic = rev("HEAD");
      // (master merges the topic, keeping its own pin, then moves to 105 and 106)
      gs("checkout", "-q", "mainline");
      writeFileSync(join(h, "m.txt"), "m\n"); gs("add", "-A"); gs("commit", "-qm", "master moves");
      gs("merge", "-q", "--no-ff", "--no-edit", "-X", "ours", "topic");
      pin(102); gs("commit", "-q", "--amend", "--no-edit", "-a");
      pin(105); gs("commit", "-qam", "105");
      pin(106); gs("commit", "-qam", "106");
      // (a track from 102 merges the same topic, keeping the topic's 103, then syncs to master's 106)
      const sync = (keep) => {
        gs("checkout", "-q", "-B", "shared", at102);
        writeFileSync(join(h, "t.txt"), "t\n"); gs("add", "-A"); gs("commit", "-qm", "track work");
        gs("merge", "-q", "--no-ff", "--no-edit", "-X", "theirs", topic);
        pin(keep); gs("commit", "-q", "--amend", "--no-edit", "-a");
        gs("merge", "-q", "--no-ff", "--no-edit", "-X", "theirs", "mainline");
        pin(106); gs("commit", "-q", "--amend", "--no-edit", "-a");
      };
      sync(103);
      await pass("a shared topic: a sync over the topic's 103, which master never held, fails", async () => prPinsProblems({ root: h, state: () => "pending", masterRef: "mainline" }).length === 1);
      sync(102);
      await pass("...and a sync over master's 102 passes", async () => prPinsProblems({ root: h, state: () => "pending", masterRef: "mainline" }).length === 0);
    }
    // publishing, against this server as the bucket
    {
      const { ra, d } = artifact("publish");
      const gone = MODULES.map((n) => `${sha256(mods[n])}.wasm`);
      const stash = new Map(gone.map((k) => [k, served.get(k)]));
      const puts = [];
      const put = (key, bytes) => (puts.push(key), served.set(key.split("/").pop(), bytes), "written");
      for (const k of gone.slice(0, 2)) served.delete(k); // two not published, the rest already
      await pass("publishing uploads only the absent keys, and reads every one back", async () => {
        const res = await publish(d, { root: ra, base, put, limits: fast, env: run, log: () => {} });
        return puts.length === 2 && res.filter((r) => r.state === "uploaded and read back").length === 2 && res.filter((r) => r.state === "already published").length === MODULES.length - 2;
      });
      served.delete(gone[3]);
      const wrongPut = (key, bytes) => (served.set(key.split("/").pop(), Buffer.from(bytes).fill(0x42, 8)), "written");
      await expect("a bucket that returns other bytes after the upload fails the read-back", () => publish(d, { root: ra, base, put: wrongPut, limits: fast, env: run, log: () => {} }), /read-back .* failed: .*don't match the pin/);
      served.set(gone[3], Buffer.from(mods[MODULES[3]]).fill(0x43, 8));
      let overwrote = false;
      await expect("a key that holds other bytes fails, and is never overwritten", () => publish(d, { root: ra, base, put: () => (overwrote = true, "written"), limits: fast, env: run, log: () => {} }), /never overwritten/);
      results.push(overwrote ? "FAIL ...it was overwritten" : "ok   ...no upload was attempted");
      // a checkout whose pins.json names other bytes than the artifact: refused before any request or upload
      const rs = root("ra-stale-pins");
      writeFileSync(pinsPath(rs), formatPins(freshMods));
      const before = requests, putsBefore = puts.length;
      await expect("outside master, a build that doesn't match the pins is never published", () => publish(d, { root: rs, base, put, limits: fast, env: run, log: () => {} }), /refusing to publish a fresh build outside master/);
      results.push(requests === before && puts.length === putsBefore ? "ok   ...with no request and no upload" : `FAIL ...${requests - before} requests, ${puts.length - putsBefore} uploads`);
      await expect("on a track, a build that doesn't match the pins is never published either", () => publish(d, { root: rs, base, put, limits: fast, env: { ...run, GITHUB_REF_NAME: "track/math", GITHUB_REF: "refs/heads/track/math" }, log: () => {} }), /refusing to publish a fresh build outside master/);
      results.push(requests === before && puts.length === putsBefore ? "ok   ...with no request and no upload, on a track too" : `FAIL ...${requests - before} requests, ${puts.length - putsBefore} uploads on a track`);
      const master = { ...run, GITHUB_REF: "refs/heads/master" };
      writeFileSync(pinsPath(rs), formatPins(freshMods, "b".repeat(64)));
      await expect("on master, pins of this very source that differ from the build: never published", () => publish(d, { root: rs, base, put, limits: fast, env: master, log: () => {}, source: "b".repeat(64) }), /records this very source/);
      results.push(requests === before && puts.length === putsBefore ? "ok   ...with no request and no upload" : `FAIL ...${requests - before} requests, ${puts.length - putsBefore} uploads`);
      for (const [k, v] of stash) served.set(k, v);
      const fresh = MODULES[2], freshKey = `${sha256(mods[fresh])}.wasm`;
      served.delete(freshKey);
      await pass("on master, the build of a source whose pin is pending is published by its own bytes, each key read back", async () => {
        const n = puts.length;
        const res = await publish(d, { root: rs, base, put, limits: fast, env: master, log: () => {}, source: "a".repeat(64) });
        return puts.length === n + 1 && puts.at(-1).endsWith(freshKey) && res.find((r) => r.name === fresh)?.state === "uploaded and read back" && res.filter((r) => r.state === "already published").length === MODULES.length - 1;
      });
    }
    // the upload itself (awsPut), with a stand-in for the aws CLI
    {
      const creds = { R2_ACCOUNT_ID: "acct", AWS_ACCESS_KEY_ID: "id", AWS_SECRET_ACCESS_KEY: "secret" };
      const calls = [];
      const fake = (result) => (cmd, args, opts) => (calls.push({ cmd, args, opts }), result);
      const key = keyOf("a".repeat(64));
      await pass("the upload is a conditional write of this key to the release bucket, immutable", async () => {
        const how = awsPut(key, Buffer.from("x"), creds, fake({ status: 0, stderr: "" }));
        const a = calls.at(-1).args, at = (flag) => a[a.indexOf(flag) + 1];
        return how === "written" && calls.at(-1).cmd === "aws" && a.slice(0, 2).join(" ") === "s3api put-object" &&
          at("--if-none-match") === "*" && at("--bucket") === BUCKET && at("--key") === key &&
          at("--content-type") === "application/wasm" && at("--cache-control") === "public, max-age=31536000, immutable" &&
          at("--endpoint-url") === "https://acct.r2.cloudflarestorage.com";
      });
      for (const v of Object.keys(creds)) {
        const before = calls.length;
        const { [v]: _, ...without } = creds;
        await expect(`a missing ${v} is refused before any upload`, async () => awsPut(key, Buffer.from("x"), without, fake({ status: 0, stderr: "" })), new RegExp(`${v} is not set`));
        results.push(calls.length === before ? "ok   ...and the aws CLI never ran" : "FAIL ...the aws CLI ran anyway");
      }
      await pass("a key written meanwhile (412, PreconditionFailed) is \"exists\", for the read-back to decide", async () =>
        awsPut(key, Buffer.from("x"), creds, fake({ status: 254, stderr: "An error occurred (PreconditionFailed) when calling the PutObject operation: At least one of the pre-conditions you specified did not hold" })) === "exists");
      await expect("any other failed upload throws", async () => awsPut(key, Buffer.from("x"), creds, fake({ status: 255, stderr: "An error occurred (AccessDenied) when calling the PutObject operation" })), /exit 255: An error occurred \(AccessDenied\)/);
      // and publish then decides by the read-back alone
      const { ra, d } = artifact("publish-exists");
      const k = `${sha256(mods[MODULES[1]])}.wasm`, keep = served.get(k);
      served.delete(k);
      const meanwhile = (pkey, bytes) => (served.set(pkey.split("/").pop(), bytes), "exists");
      await pass("publishing after a 412 reads the key back and accepts it when it matches", async () =>
        (await publish(d, { root: ra, base, put: meanwhile, limits: fast, env: run, log: () => {} })).some((r) => r.state === "written meanwhile by another run; read back"));
      served.delete(k);
      const otherBytes = (pkey, bytes) => (served.set(pkey.split("/").pop(), Buffer.from(bytes).fill(0x44, 8)), "exists");
      await expect("...and fails when the key written meanwhile holds other bytes", () => publish(d, { root: ra, base, put: otherBytes, limits: fast, env: run, log: () => {} }), /read-back .* failed: .*don't match the pin/);
      served.set(k, keep);
    }
    // publication
    await pass("--verify-published passes when every pin is served", async () => (await verifyPublished({ root: r1, base, limits: fast })).length === MODULES.length);
    await expect("--verify-published fails for a missing key", () => verifyPublished({ root: r404, base, limits: fast }), /isn't published yet/);
    mode = "wrong";
    await expect("--verify-published fails for wrong bytes", () => verifyPublished({ root: r1, base, limits: fast }), /don't match the pin/);
    mode = "ok";
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
  return results;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, ...rest] = process.argv.slice(2);
  const arg = (name) => {
    const i = rest.indexOf(name);
    return i >= 0 ? rest[i + 1] : undefined;
  };
  try {
    if (cmd === "--check") {
      const { pins } = readPins();
      for (const n of MODULES) {
        const s = moduleState(n, pins[n]);
        console.log(`${n}: ${s.state}${s.sha256 && s.state !== "pinned" ? ` (sha256 ${s.sha256}, ${s.bytes} bytes)` : ""}`);
      }
    } else if (cmd === "--verify-committed") {
      const bad = committedMismatches({ rev: arg("--rev") ?? "HEAD" });
      if (bad.length) throw new Error(`wasm/pins.json doesn't match the committed modules (run node scripts/wasm-pins.mjs --from-committed):\n${bad.join("\n")}`);
      console.log("wasm/pins.json matches the committed modules");
    } else if (cmd === "--pending-age") {
      console.log(pendingAgeVerdict({ argv: rest }));
    } else if (cmd === "--state") {
      console.log(pinsState());
    } else if (cmd === "--pr-check") {
      const { problems, reason } = prPinsVerdict();
      if (problems.length) throw new Error(problems.join("\n"));
      console.log(`wasm/pins.json: ${reason}`);
    } else if (cmd === "--from-committed" || cmd === "--from-local") {
      const read = cmd === "--from-local" ? (n) => readFileSync(modulePath(n)) : (n) => execFileSync("git", ["-C", ROOT, "show", `HEAD:wasm/${n}`], { maxBuffer: 1 << 27 });
      // (HEAD's source only when the build can be its: no uncommitted change to the source paths)
      const dirty = execFileSync("git", ["-C", ROOT, "status", "--porcelain", "--", ...sourcePathspecs()], { encoding: "utf8" }).trim();
      if (dirty) console.error("the source has uncommitted changes: pins.json is written without a source (pending)");
      writeFileSync(pinsPath(), formatPins(pinsFrom(read), dirty ? null : sourceOf()));
      console.log(readFileSync(pinsPath(), "utf8").trimEnd());
    } else if (cmd === "--mark-local") {
      for (const n of rest.length ? rest : MODULES) {
        if (!MODULES.includes(n)) throw new Error(`unknown module ${n}`);
        writeSidecar(n);
        console.log(`wasm/${n}.local.json written`);
      }
    } else if (cmd === "--verify-published") {
      for (const l of await verifyPublished({ base: arg("--base") ?? DEFAULT_BASE })) console.log(l);
    } else if (cmd === "--self-test") {
      const r = await selfTest();
      for (const l of r) console.log(l);
      const failed = r.filter((l) => l.startsWith("FAIL")).length;
      console.log(failed ? `wasm-pins self-test: ${failed} of ${r.length} FAILED` : `wasm-pins self-test: all ${r.length} controls pass`);
      if (failed) process.exit(1);
    } else {
      console.error("usage: node scripts/wasm-pins.mjs --check | --state | --pr-check | --verify-committed | --from-committed | --from-local | --mark-local [name...] | --verify-published [--base URL] | --self-test");
      process.exit(2);
    }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
