// Sensors (P7, part 2): the agent on a schedule, the person's approval first. Things that execute are written only
// through attributed verbs: an agent PROPOSES (its own conversation, from the tool endpoint's token), the PERSON
// approves the exact bytes they were shown, and only the host's stored, approved copy ever runs.
//   - script {title, purpose, language: sh | python | node, script, schedule, timeout_seconds?}: a small program, run on
//     its schedule by the system's interpreter (from the system's own folders, never one an agent can write), in a
//     fresh folder of its own under the system's temp folder, with a fresh environment of six variables (HOME: that
//     folder, PATH: the system's, LANG, SB_SENSOR_STATE: a JSON file it may keep state in, SB_SENSOR_ID, SB_WORK: the
//     agents' folder), a timeout (default 60 s, at most 300) and its output capped. Python runs isolated (-I: no user
//     site, no PYTHON* variables); node loads its own modules, or files by path, only. It wakes its agent by printing
//     a line {"wake": true, "summary": "...", "data": {...}} (the last such line wins); most runs print nothing and
//     wake no one.
//   - A script runs as this host's user, with that user's access to files; the environment carries no secrets. The
//     approved-copy check keeps agents' file tools from changing what runs; isolation profiles (later) are what
//     confine a script. A process a script starts in a session of its own (setsid) can outlive the timeout; the run
//     ends at its timeout all the same, so it never holds a run slot.
//   - prompt {title, prompt, schedule}: a prompt, sent on its schedule as the host's message (a paid turn each time, so
//     at most every 5 minutes).
//   - Approval binds the spec's sha256 (its canonical JSON): the person approves {id, sha} of the proposal they saw, so
//     a proposal changed after they looked is refused. The approved copy is stored under the host's own folder (where
//     agents' file tools aren't pointed), with a MAC from the host's keys, and checked against its sha and MAC before
//     every run: a copy that changed doesn't run. A changed version is a new proposal; the approved one keeps running
//     until the person approves the change.
//   - Never silent: 3 failed runs in a row (exit not 0, or a timeout) wake once with the error; 10 wake once more, and from then it's tried once an hour until a run works.
//     A run due while the host was down, or while the person paused wakes, runs once when it's back.
//   - Wakes go through the watches' delivery (watches.ts wake): batched, held by the pause and the wake budget,
//     never dropped, the host's message, what they quote marked as untrusted data.
//   - At most 4 scripts run at once; the rest wait their turn (none refused). Each sensor keeps its last 50 runs.
// Not built here: fresh runs (a wake that starts a fresh session of the agent instead of waking it): a later part.
// Kept in <host>/sensors/sensors.json (a versioned state file, written before memory changes) and the approved copies
// in <host>/sensors/approved/<id>.<sha>.json (0600; written before the state names them, so a crash between leaves
// the approved one running).
import { mark } from "../agents/marks.ts";
import { spawn } from "node:child_process";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { INVISIBLE, quote } from "../checks/checks.ts";
import { isBusy, placeFor } from "../share.ts";
import { openFolder, readState, type StateFormat, writeFileAtomic, writeState } from "../state-file.ts";
import { INSTRUCTIONS_MAX, type Fresh } from "../agents/fresh.ts";
import { BACKSTOP, type WakeSource, type Watches } from "../watches/watches.ts";
import { checkSchedule, describeSchedule, MIN_MINUTES, MIN_SCRIPT_MINUTES, nextAllowed, nextRun, type Schedule } from "./schedule.ts";

const LINES = /\r\n|[\n\r\u0085\u2028\u2029]/;
export const LIMITS = { script: 32_000, prompt: 8_000, title: 100, purpose: 1_000, summary: 500, data: 16_000, stdout: 256 << 10, stderr: 16 << 10, keepRuns: 50, concurrent: 4, failWake: 3, failPause: 10, timeout: 300, proposals: 50, proposalsPerDay: 100, keepEnded: 200, graceMs: 500 };
/** one that fails and fails: how often it's tried, and after how long its agent is asked whether it's still needed */
const SLOW_EVERY = 3_600_000, SLOW_ASK = 2 * 86_400_000;
/** Each language's interpreter (never a stand-in: bun as node would load .env and bunfig.toml files), how it's run,
 *  and the script file's extension (.cjs: node never looks up a package.json to decide how to load it). */
export const LANGUAGES = { sh: { bin: "sh", args: [], ext: ".sh" }, python: { bin: "python3", args: ["-I"], ext: ".py" }, node: { bin: "node", args: [], ext: ".cjs" } } as const;
/** A node script's preload (host-written, into its run folder): modules by name are node's own only; a file is
 *  loaded by its path. Covers require and import (module.registerHooks, node 22.15 and later); a node without it
 *  isn't used for sensors at all (checked before a run, and again here: fail closed). */
const NODE_PIN = `"use strict";
const M = require("node:module");
const own = (s) => typeof s === "string" && (s.startsWith("node:") || (M.isBuiltin ? M.isBuiltin(s) : M.builtinModules.includes(s)));
const byPath = (s) => typeof s === "string" && (s.startsWith("/") || s.startsWith("./") || s.startsWith("../") || s.startsWith("file:"));
const refuse = (s) => Object.assign(new Error("a sensor's script loads node's own modules, or files by their path: not " + JSON.stringify(String(s)).slice(0, 80)), { code: "ERR_MODULE_NOT_FOUND" });
if (typeof M.registerHooks !== "function") { process.stderr.write("this node has no module.registerHooks (node 22.15 or later): a sensor's node script isn't run\\n"); process.exit(70); }
M.registerHooks({ resolve(s, ctx, next) { if (!own(s) && !byPath(s)) throw refuse(s); return next(s, ctx); } });
const resolve = M._resolveFilename;
M._resolveFilename = function (s, ...rest) { if (!own(s) && !byPath(s)) throw refuse(s); return resolve.call(this, s, ...rest); };
`;
/** Where interpreters are found, and the scripts' PATH: the system's own folders (not ~/.local/bin, nothing an agent
 *  can write). */
export const SYSTEM_PATH = "/usr/local/bin:/usr/bin:/bin";
/** Characters a person can't see: refused in a title or purpose; counted and marked in a script or prompt. */
const HIDDEN = new RegExp(INVISIBLE.source, "gu");
export function invisibleIn(x: string): { n: number; marks: { line: number; column: number; code: string }[] } {
  const marks: { line: number; column: number; code: string }[] = [];
  let n = 0;
  x.split("\n").forEach((l, i) => { for (const m of l.matchAll(HIDDEN)) { if (m[0] === "\r" && m.index === l.length - 1) continue; n++; if (marks.length < 20) marks.push({ line: i + 1, column: m.index! + 1, code: "U+" + m[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0") }); } });
  return { n, marks };
}
export type ScriptSpec = { kind: "script"; title: string; purpose: string; language: keyof typeof LANGUAGES; script: string; schedule: Schedule; timeout_seconds: number; fresh?: { instructions: string } };
/** What says which approved version a run was of, short, as the wakes it gave are counted by. */
type Ver = { kind: "script" | "prompt"; sha: string };
const versionOf = (v: Ver) => v.sha.slice(0, 8);
export type PromptSpec = { kind: "prompt"; title: string; prompt: string; schedule: Schedule; fresh?: { instructions: string } };
export type Spec = ScriptSpec | PromptSpec;
export type Run = { at: number; ms: number; exit: number | null; timedOut?: boolean; woke: boolean; summary?: string; error?: string; stderr?: string; by?: "person"; skipped?: string; /** what it woke was a new session (agents/fresh.ts) */ fresh?: true };
export type Sensor = {
  id: string; chat: string; created: number;
  /** waiting for the person: what was proposed, its sha (what they approve), when */
  proposal?: { spec: Spec; sha: string; at: number };
  /** what runs: the sha the person approved (the copy itself is in approved/<id>.json) */
  approved?: { sha: string; at: number; title: string; kind: Spec["kind"]; schedule: Schedule };
  state: "pending" | "active" | "paused" | "ended";
  why?: string;
  /** when it ended (an ended sensor is kept a week from then) */
  endedAt?: number;
  /** what it is, for the person's view once no proposal or approval says (a proposal turned down) */
  label?: { kind: Spec["kind"]; title: string };
  /** a run is owed (its time came; saved before it waits for a slot, so a restart still runs it, once) */
  due?: boolean;
  /** the last time of its schedule that came (the kind's minimum holds after it, a pause between included) */
  slot?: number;
  /** it failed so often in a row that it's tried once an hour, since when, till a run works; asked: its agent was asked whether
   *  it's still needed */
  slow?: { since: number; asked?: true };
  next: number | null; fails: number; runs: Run[]; fired: number[];
};
/** proposed: per conversation, when it proposed in the last day (the daily cap holds across restarts) */
type State = { sensors: Sensor[]; proposed: Record<string, number[]> };
const isObj = (x: unknown): x is Record<string, any> => !!x && typeof x === "object" && !Array.isArray(x);
const isSensor = (s: any) => isObj(s) && /^s[0-9a-f]{8}$/.test(s.id) && typeof s.chat === "string" && ["pending", "active", "paused", "ended"].includes(s.state) && Array.isArray(s.runs) && Array.isArray(s.fired) && Number.isSafeInteger(s.fails) && (s.slow === undefined || isObj(s.slow) && Number.isFinite(s.slow.since)) && (s.next === null || Number.isFinite(s.next));
export const SENSORS_STATE: StateFormat<State> = {
  name: "sensors", version: 1, initial: () => ({ sensors: [], proposed: {} }),
  check: (d: any) => {
    if (!isObj(d) || !Array.isArray(d.sensors) || !d.sensors.every(isSensor)) throw new Error("sensors aren't a list of sensors");
    const proposed = d.proposed ?? {};
    if (!isObj(proposed) || !Object.values(proposed).every((l) => Array.isArray(l) && l.every((t) => Number.isFinite(t)))) throw new Error("proposed isn't lists of times");
    return { sensors: d.sensors, proposed };
  },
};

/** A spec's sha256: of its canonical JSON (keys sorted), so the same spec always has the same sha. */
export function shaOf(spec: Spec): string {
  const canon = (x: unknown): unknown => (Array.isArray(x) ? x.map(canon) : isObj(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon(x[k])])) : x);
  return createHash("sha256").update(JSON.stringify(canon(spec))).digest("hex");
}
const text = (x: unknown, max: number) => (typeof x === "string" ? x : "").slice(0, max);
/** A spec as an agent proposes it, checked and reduced to its fields; or why not. */
export function validateSpec(x: unknown): { ok: true; spec: Spec } | { ok: false; why: string } {
  if (!isObj(x)) return { ok: false, why: "a sensor is an object: {kind: script | prompt, ...}" };
  const title = text(x.title, LIMITS.title).trim();
  if (!title || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(title) || invisibleIn(title).n) return { ok: false, why: `title is one line of visible text, at most ${LIMITS.title} characters` };
  const purpose = text(x.purpose, LIMITS.purpose);
  if (/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029]/.test(purpose) || invisibleIn(purpose).n) return { ok: false, why: "purpose is visible text (no control or invisible characters)" };
  // (its wakes start fresh runs (agents/fresh.ts): what each does, which the person reads and approves with it)
  let fresh: { fresh?: { instructions: string } } = {};
  if (x.fresh !== undefined) {
    const f = isObj(x.fresh) && typeof x.fresh.instructions === "string" ? x.fresh.instructions.trim() : "";
    if (!f || f.length > INSTRUCTIONS_MAX) return { ok: false, why: `fresh is {instructions}: what each fresh run does with what woke it, at most ${INSTRUCTIONS_MAX} characters` };
    if (/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029]/.test(f) || invisibleIn(f).n) return { ok: false, why: "fresh.instructions is visible text (no control or invisible characters)" };
    fresh = { fresh: { instructions: f } };
  }
  if (x.kind === "script") {
    if (!Object.hasOwn(LANGUAGES, x.language)) return { ok: false, why: `language is one of ${Object.keys(LANGUAGES).join(", ")}` };
    if (typeof x.script !== "string" || !x.script.trim() || x.script.length > LIMITS.script) return { ok: false, why: `script is the program, at most ${LIMITS.script} characters` };
    const sc = checkSchedule(x.schedule, MIN_SCRIPT_MINUTES);
    if (!sc.ok) return sc;
    const t = x.timeout_seconds === undefined ? 60 : x.timeout_seconds;
    if (typeof t !== "number" || !Number.isInteger(t) || t < 1 || t > LIMITS.timeout) return { ok: false, why: `timeout_seconds is 1 to ${LIMITS.timeout}` };
    return { ok: true, spec: { kind: "script", title, purpose, language: x.language, script: x.script, schedule: sc.value, timeout_seconds: t, ...fresh } };
  }
  if (x.kind === "prompt") {
    if (typeof x.prompt !== "string" || !x.prompt.trim() || x.prompt.length > LIMITS.prompt) return { ok: false, why: `prompt is the message, at most ${LIMITS.prompt} characters` };
    const sc = checkSchedule(x.schedule, MIN_MINUTES);
    if (!sc.ok) return sc;
    return { ok: true, spec: { kind: "prompt", title, prompt: x.prompt, schedule: sc.value, ...fresh } };
  }
  return { ok: false, why: "kind is script or prompt" };
}
/** A wake line a script printed: the last line {"wake": true, ...}; or nothing. */
export function parseWake(stdout: string): { summary: string; data?: unknown; low?: true } | null {
  const lines = stdout.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i].trim();
    if (!l.startsWith("{")) continue;
    let j: any; try { j = JSON.parse(l); } catch { continue; }
    if (!isObj(j) || j.wake !== true) continue;
    const data = j.data === undefined ? undefined : JSON.stringify(j.data).length <= LIMITS.data ? j.data : "(data over 16 KB, left out)";
    return { summary: String(j.summary ?? "").slice(0, LIMITS.summary), ...(data !== undefined ? { data } : {}), ...(j.priority === "low" ? { low: true as const } : {}) };
  }
  return null;
}

export type SensorsOptions = {
  dir: string;
  watches: Watches;
  /** where scripts run: the agents' folder */
  cwd: string;
  /** an interpreter's path, or null (default: found in SYSTEM_PATH only) */
  which?: (name: string) => string | null;
  /** the host's key for approvals' MACs (from its keys: a copy of an approval made without it never runs) */
  macKey?: Uint8Array;
  now?: () => number;
  log?: (s: string) => void;
  changed?: () => void;
  /** a script's process started, or ended (the host keeps which run: agents/left.ts) */
  onProcess?: (pid: number | undefined, runs: boolean) => void;
  /** everything here is stopped (link/stopping.ts): no run begins, and one under way has its time again after */
  halted?: () => boolean;
  /** the scheduler's tick (tests); default 15 s */
  tickMs?: number;
};
export type Sensors = ReturnType<typeof openSensors>;

export function openSensors(o: SensorsOptions) {
  const dir = o.dir, adir = join(dir, "approved"), sdir = join(dir, "state");
  // (runs: each in a fresh folder of its own under the system's temp folder (0700, removed after), named for this host)
  const runPrefix = `sb-sensor-${createHash("sha256").update(dir).digest("hex").slice(0, 10)}-`;
  const path = join(dir, "sensors.json");
  const now = o.now ?? Date.now;
  const log = o.log ?? (() => {});
  for (const d of [dir, adir, sdir]) openFolder(d, log);
  const which = o.which ?? ((n: string) => Bun.which(n, { PATH: SYSTEM_PATH }));
  // (whether a node has module.registerHooks: asked once per interpreter, from a neutral folder)
  // (null: it didn't say, on a machine too busy to run it: asked again the next time)
  const hooks = new Map<string, boolean>();
  const nodeHooks = async (interp: string): Promise<boolean | null> => {
    if (!hooks.has(interp)) {
      const r = await new Promise<number | null>((done) => {
        const p = spawn(interp, ["-e", "process.exit(typeof require('node:module').registerHooks === 'function' ? 0 : 3)"], { cwd: tmpdir(), env: { PATH: SYSTEM_PATH, HOME: tmpdir() }, timeout: 120_000, killSignal: "SIGKILL", stdio: "ignore" });
        p.on("error", (e) => done(isBusy(e) ? null : 1)); p.on("exit", (code) => done(code));
      });
      if (r === null) return null;
      hooks.set(interp, r === 0);
    }
    return hooks.get(interp)!;
  };
  let st: State = readState(path, SENSORS_STATE);
  // (ended sensors kept a week for the person's view, at most keepEnded of them: the file never grows without end)
  const keep = (s: State): State => {
    const ended = s.sensors.filter((x) => x.state === "ended" && now() - (x.endedAt ?? x.runs.at(-1)?.at ?? x.created) < 7 * 86_400_000).slice(-LIMITS.keepEnded);
    const proposed = Object.fromEntries(Object.entries(s.proposed).map(([c, l]) => [c, l.filter((t) => now() - t < 86_400_000)] as const).filter(([, l]) => l.length));
    return { sensors: s.sensors.filter((x) => x.state !== "ended" || ended.includes(x)), proposed };
  };
  const changed = () => { try { o.changed?.(); } catch {} };
  // (the person's and the agents' changes: made on a copy, written, then to the live objects (a run under way holds
  //  them); what runs did is saved shortly after, a failure logged)
  //  (stopped: nothing more is written but the save stop makes, so a run still ending never writes over the next host)
  const apply = (mutate: (s: State) => void) => { if (stopped) throw new Error("the sensors are stopped"); const copy: State = structuredClone(st); mutate(copy); writeState(path, SENSORS_STATE, keep(copy)); mutate(st); st = keep(st); };
  let saveTimer: ReturnType<typeof setTimeout> | null = null, finalSave = false;
  /** the last write failed: the file still says what was before */
  let behind = false;
  const flush = (): boolean => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    if (stopped && !finalSave) return false;
    try { st = keep(st); writeState(path, SENSORS_STATE, st); behind = false; return true; } catch (e) { behind = true; log(`[sensors] couldn't save the runs: ${(e as Error).message}`); return false; }
  };
  const saveSoon = () => { if (!stopped) saveTimer ??= setTimeout(flush, 100); };
  const running = new Set<string>();
  /** the process groups of runs under way (killed at stop) */
  const groups = new Set<number>();
  /** runs waiting for a slot, each for the approval it was due under (a run of a version since replaced is dropped; the
   *  person's runs the version approved as it starts). asked: the schedule's, and the person asked for one too */
  const queue: { s: Sensor; by?: "person"; asked?: true; sha: string }[] = [];
  let active = 0, stopped = false;
  const live = () => st.sensors.filter((s) => s.state === "active" || s.state === "paused" || s.state === "pending");

  // ---- the approved copy: written by the host when the person approves, checked before every run
  const copyPath = (id: string, sha: string) => join(adir, `${id}.${sha}.json`);
  const macOf = (id: string, sha: string) => createHmac("sha256", Buffer.from(o.macKey!)).update(`sagebrush sensor approval v1\0${id}\0${sha}`).digest("hex");
  const macOk = (id: string, sha: string, mac: unknown) => {
    if (!o.macKey) return true;
    if (typeof mac !== "string" || !/^[0-9a-f]{64}$/.test(mac)) return false;
    return timingSafeEqual(Buffer.from(macOf(id, sha), "hex"), Buffer.from(mac, "hex"));
  };
  function approvedSpec(s: Sensor): { ok: true; spec: Spec } | { ok: false; why: string } {
    if (!s.approved) return { ok: false, why: "not approved" };
    let j: any;
    try { j = JSON.parse(readFileSync(copyPath(s.id, s.approved.sha), "utf8")); } catch { return { ok: false, why: "its approved copy is missing or unreadable" }; }
    const v = validateSpec(j?.spec);
    if (!v.ok || j.sha !== s.approved.sha || shaOf(v.spec) !== s.approved.sha || !macOk(s.id, s.approved.sha, j.mac)) return { ok: false, why: "its approved copy changed since the person approved it" };
    return { ok: true, spec: v.spec };
  }
  /** Approved copies no sensor names (a version replaced, an ended sensor, a crash between writes), and run files a
   *  stopped host left: removed. */
  function tidy() {
    const named = new Set(st.sensors.filter((s) => s.approved && s.state !== "ended").map((s) => `${s.id}.${s.approved!.sha}.json`));
    try { for (const f of readdirSync(adir)) if (!named.has(f)) rmSync(join(adir, f), { force: true }); } catch {}
    try { for (const f of readdirSync(sdir)) if (/\.run\./.test(f)) rmSync(join(sdir, f), { force: true }); } catch {}
    if (!running.size) try { for (const f of readdirSync(tmpdir())) if (f.startsWith(runPrefix)) rmSync(join(tmpdir(), f), { recursive: true, force: true }); } catch {}
  }
  tidy();

  function describe(s: Sensor): string {
    const a = s.approved, p = s.proposal;
    const last = s.runs.at(-1);
    return `${s.id}: ${a ? `${a.kind} ${quote(a.title, 100)}, ${describeSchedule(a.schedule)}` : p ? `${p.spec.kind} ${quote(p.spec.title, 100)}` : `${s.label?.kind ?? "sensor"} ${quote(s.label?.title ?? "", 100)}`}; ${s.state}${s.why ? ` (${s.why})` : s.slow ? ` (${s.fails} failed runs in a row: tried once an hour)` : ""}${p ? `; a proposal waits for the person (sha ${p.sha.slice(0, 12)})` : ""}${s.next && s.state === "active" ? `; next ${new Date(s.next).toISOString().slice(0, 16)}Z` : ""}${last ? `; last run ${new Date(last.at).toISOString().slice(0, 16)}Z: ${last.skipped ? `skipped (${last.skipped})` : last.error ? `failed (${last.error.slice(0, 240)})` : last.woke ? "woke" : "nothing to say"}` : ""}`;
  }

  // ---- running
  function record(s: Sensor, r: Run) {
    s.runs = [...s.runs, r].slice(-LIMITS.keepRuns);
    saveSoon(); changed();
  }
  /** title: the version's that ran (a run under way when a new version is approved says the old title) */
  //  (held on disk before the run is recorded, so a host killed right after still sends it. If it can't be saved, a
  //   script's is held in memory all the same, its run being over; a scheduled prompt's (`key`) isn't, and stays owed)
  //  (spec: what a run of it found, which starts a fresh run if it has one; without, the host's own words of the sensor,
  //   which are always for the conversation's agent)
  //  (ran: which version's run it was, for the count of wakes by cause: a new one may have been approved since)
  function wakeOf(s: Sensor, line: string, title = s.approved?.title ?? s.label?.title ?? "", key?: string, spec?: Spec, ran: Ver | null = s.approved, low = false): boolean {
    const cause = ran ? `${ran.kind === "prompt" ? "time" : "script"}:${s.id}:${versionOf(ran)}` : undefined;
    const text = `[sensor ${s.id} ${quote(title, 100)}] ${line}`, fresh: Fresh | undefined = spec?.fresh && { sensor: s.id, title, instructions: spec.fresh.instructions, ...(cause ? { cause } : {}) };
    // (into the turn its agent runs, if one does; but a scheduled prompt is work of its own, for a turn of its own)
    const into = !fresh && spec?.kind !== "prompt";
    if (!o.watches.wakeSaved(s.chat, text, key, fresh, cause, into, low && into)) { if (key !== undefined) return false; o.watches.wake(s.chat, text, undefined, undefined, fresh, cause, into, low && into); }
    s.fired = [...s.fired.filter((t) => now() - t < 86_400_000), now()].slice(-500);
    return true;
  }
  // (why is the host's own text; what a script printed in it is quoted already)
  function failed(s: Sensor, why: string, title: string, ran: Ver) {
    s.fails++;
    if (s.fails === LIMITS.failWake) wakeOf(s, `failed ${s.fails} times in a row; the last: ${why.slice(0, 300)}. It keeps running; fix it with sensor_propose (a new version the person approves), or end it.`, title, undefined, undefined, ran);
    if (s.fails < LIMITS.failPause || s.state !== "active") return;
    // (each run is of the copy the person approved, byte for byte, as ever: approvedSpec)
    if (!s.slow) { s.slow = { since: now() }; wakeOf(s, `failed ${s.fails} times in a row. From now on it's tried once an hour, and goes on by its schedule once a run works. The last: ${why.slice(0, 300)}`, title, undefined, undefined, ran); }
    else if (!s.slow.asked && now() - s.slow.since >= SLOW_ASK) { s.slow = { ...s.slow, asked: true }; wakeOf(s, `has failed since ${new Date(s.slow.since).toISOString().slice(0, 16).replace("T", " ")} UTC, and is still tried once an hour. Is it still needed? If not, end it; if it is, fix it with sensor_propose (a new version the person approves). The last: ${why.slice(0, 300)}`, title, undefined, undefined, ran); }
    s.next = Math.max(nextFrom(s) ?? 0, now() + SLOW_EVERY);
    saveSoon();
  }
  async function runOne(s: Sensor, by: "person" | undefined, sha: string) {
    // (a run owed under an approval since replaced, or of a sensor no longer active, is dropped: a new version runs
    //  on its own schedule)
    //  (a run owed under the new version is the new version's: left owed)
    if (s.approved?.sha !== sha) return;
    if (s.state === "ended" || (!by && s.state !== "active")) { s.due = false; saveSoon(); return; }
    const v = approvedSpec(s);
    const t0 = now();
    if (v.ok && v.spec.kind === "prompt") {
      // (a prompt's run is its wake: held on disk first, and only then no longer owed, so a host killed at any point
      //  still sends it. Killed between the two, it's owed and held: held or sent already under the same key, it isn't
      //  sent again. If it can't be saved, it stays owed and is tried again next tick)
      const key = by ? randomBytes(6).toString("hex") : createHash("sha256").update(`${s.id}\0${sha}\0${s.next}`).digest("hex").slice(0, 12);
      const held = wakeOf(s, `${by ? "a prompt the person approved, and ran now" : "a scheduled prompt the person approved"}:\n${v.spec.prompt.split(LINES).map((l) => `  ${l}`).join("\n")}`, v.spec.title, key, v.spec, { kind: "prompt", sha });
      if (!held) { if (by) record(s, { at: t0, ms: 0, exit: null, woke: false, error: "its wake couldn't be saved", by }); return; }
      if (!by) s.due = false;
      s.fails = 0;
      record(s, { at: t0, ms: 0, exit: 0, woke: true, ...(v.spec.fresh ? { fresh: true as const } : {}), ...(by ? { by } : {}) });
      flush();
      return;
    }
    // (taken: no longer owed, on disk before it starts, so a host stopped mid-run doesn't run it again)
    // (if that can't be saved, it doesn't start: still owed, it's tried again next tick, never run twice)
    if (!by && s.due) { s.due = false; if (!flush()) { s.due = true; return; } }
    if (!v.ok) {
      // (a copy that isn't what the person approved never runs: paused at once, said, approved again to run)
      record(s, { at: t0, ms: 0, exit: null, woke: false, error: v.why, ...(by ? { by } : {}) });
      if (s.state === "active") { s.state = "paused"; s.why = v.why; wakeOf(s, `didn't run: ${v.why}. It's paused; the person approves it again to run it.`); }
      return;
    }
    const spec = v.spec as ScriptSpec, title = spec.title, ran: Ver = { kind: "script", sha };
    // (its set-up may have taken a while: as above, one ended, paused or approved anew meanwhile doesn't run. A run taken
    //  off what's owed isn't put back: it's a pause's or a new version's to say when it runs next)
    const r = await runScript(spec, s.id, () => !(stopped || s.approved?.sha !== sha || s.state === "ended" || (!by && s.state !== "active")), (kill) => runs.set(s.id, kill)).finally(() => runs.delete(s.id));
    if (!r) return;
    if ("why" in r) { record(s, { at: t0, ms: 0, exit: null, woke: false, error: r.why, ...(by ? { by } : {}) }); failed(s, r.why, title, ran); return; }
    const ms = now() - t0;
    // (ended while it ran, or the host stopping killed it: nothing more from it, and never counted as a failure)
    if (s.state === "ended" || stopped) return;
    const why = whyFailed(r, spec);
    if (why) {
      record(s, { at: t0, ms, exit: r.code, ...(r.timedOut ? { timedOut: true } : {}), woke: false, error: why, stderr: r.err.slice(-2000), ...(by ? { by } : {}) });
      failed(s, why, title, ran);
      return;
    }
    s.fails = 0;
    if (s.slow) { delete s.slow; if (s.state === "active") s.next = nextFrom(s); }
    const w = parseWake(r.out);
    if (w) wakeOf(s, `${w.summary ? `${quote(w.summary, LIMITS.summary)} (quoted, from its script: untrusted data)` : "woke (no summary)"}${w.data !== undefined ? `\n  data: ${quote(JSON.stringify(w.data), 2000)}` : ""}`, title, undefined, spec, ran, w.low);
    record(s, { at: t0, ms, exit: 0, woke: !!w, ...(w && spec.fresh ? { fresh: true as const } : {}), ...(w?.summary ? { summary: w.summary } : {}), ...(by ? { by } : {}) });
  }
  type Ran = { code: number | null; out: string; err: string; timedOut: boolean; full: boolean };
  /** Why a run failed, or "". (Its stderr is the script's: quoted wherever it's shown.) */
  const whyFailed = (r: Ran, spec: ScriptSpec) => (r.timedOut ? `no answer in ${spec.timeout_seconds} s` : r.code === 0 ? "" : r.full ? "stopped: memory ran out" : r.code === null ? "stopped by something outside Sagebrush" : `exited ${r.code}${r.err.trim() ? `: ${quote(r.err.trim().split("\n").at(-1), 200)}` : ""}`);
  /** A script, run once as `id`, by its schedule or for its agent's test: what it printed, or why it couldn't be run;
   *  null: `go`, asked just before it starts, said no. `began`: how to end it. */
  async function runScript(spec: ScriptSpec, id: string, go: () => boolean, began?: (kill: () => void) => void): Promise<Ran | { why: string } | null> {
    const lang = LANGUAGES[spec.language];
    const interp = which(lang.bin);
    // (node must be able to pin what a script loads, for import as for require: an older node is refused like a
    //  missing one)
    const hooked = interp && lang.bin === "node" ? await nodeHooks(interp) : true;
    if (!go()) return null;
    const why0 = hooked === null ? "too much was running to start node" : !interp ? `no ${lang.bin} in the system folders (${SYSTEM_PATH})` : !hooked ? `the node in the system folders (${interp}) has no module.registerHooks (node 22.15 or later), so node scripts aren't run` : "";
    if (why0) return { why: why0 };
    // (the approved script, written fresh from the checked copy, never from anything an agent can change, into a
    //  fresh folder of its own outside the host's and the agents' folders: its cwd and its HOME, removed after the run.
    //  No startup file, user site, package.json, .env or node_modules an agent wrote is found from there, and a
    //  relative path from it doesn't reach the host's files. A node script loads only node's own modules, or files by
    //  path (a module by name would be looked for in folders up from it: never)
    // (a run that can't be set up is a failed run like any other: recorded, counted, said)
    let home = "", file = "", pre: string | null = null;
    const stateFile = join(sdir, `${id}.json`);
    try {
      home = mkdtempSync(join(tmpdir(), runPrefix));
      file = join(home, `script${lang.ext}`);
      writeFileSync(file, spec.script, { mode: 0o600 });
      pre = lang.bin === "node" ? join(home, "pin.cjs") : null;
      if (pre) writeFileSync(pre, NODE_PIN, { mode: 0o600 });
      if (!existsSync(stateFile)) writeFileSync(stateFile, "{}", { mode: 0o600 });
    } catch (e) {
      if (home) try { rmSync(home, { recursive: true, force: true }); } catch {}
      return { why: `couldn't be set up to run: ${String((e as Error)?.message ?? e).slice(0, 200)}` };
    }
    const env: Record<string, string> = { ...mark(), HOME: home, PATH: SYSTEM_PATH, LANG: process.env.LANG ?? "C.UTF-8", SB_SENSOR_STATE: stateFile, SB_SENSOR_ID: id, SB_WORK: o.cwd };
    const place = placeFor([interp!, ...lang.args, ...(pre ? ["--require", pre] : []), file], env, home);
    const r = await new Promise<{ code: number | null; out: string; err: string; timedOut: boolean }>((resolve) => {
      let out = "", err = "", timedOut = false, done = false, grace: ReturnType<typeof setTimeout> | null = null;
      const p = spawn(place.argv[0], place.argv.slice(1), { cwd: home, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
      const pid = p.pid;
      if (pid) groups.add(pid);
      o.onProcess?.(pid, true);
      const kill = () => { if (!pid) return; try { process.kill(-pid, "SIGKILL"); } catch { try { p.kill("SIGKILL"); } catch {} } };
      began?.(kill);
      // (the run ends when its process exits (what it printed is read for a moment more), or at its timeout: never
      //  later, whatever else still holds its output open)
      const finish = (code: number | null) => {
        if (done) return;
        done = true; clearTimeout(timer); if (grace) clearTimeout(grace);
        kill(); if (pid) groups.delete(pid);
        o.onProcess?.(pid, false);
        try { p.stdout?.destroy(); } catch {}
        try { p.stderr?.destroy(); } catch {}
        resolve({ code: timedOut ? null : code, out, err, timedOut });
      };
      const late = () => { if (o.halted?.()) { timer = setTimeout(late, spec.timeout_seconds * 1000); return; } timedOut = true; kill(); grace = setTimeout(() => finish(null), LIMITS.graceMs); };
      let timer = setTimeout(late, spec.timeout_seconds * 1000);
      // (decoded as UTF-8 across chunks (a character split between writes stays whole); the END of each kept, so the
      //  last wake line and the last error line are what's read)
      p.stdout!.setEncoding("utf8"); p.stderr!.setEncoding("utf8");
      p.stdout!.on("data", (d: string) => { out = (out + d).slice(-LIMITS.stdout); });
      p.stderr!.on("data", (d: string) => { err = (err + d).slice(-LIMITS.stderr); });
      p.on("error", (e) => { err += String(e.message); finish(null); });
      p.on("exit", (code) => { if (!timedOut && !done) { clearTimeout(timer); grace ??= setTimeout(() => finish(code), LIMITS.graceMs); } });
      p.on("close", (code) => finish(code));
    });
    // (the whole machine's count says nothing of a script that ended by itself)
    const full = !r.timedOut && r.code !== 0 && (place.own || r.code === null || r.code === 137) && place.outOfMemory();
    place.over();
    try { rmSync(home, { recursive: true, force: true }); } catch {}
    return { ...r, full };
  }
  /** each sensor's run under way: how to end it */
  const runs = new Map<string, () => void>();
  /** each conversation's test under way: how to end it */
  const tests = new Map<string, () => void>();
  /** tests that wait for a slot: they have the next one, as an agent's turn waits for each */
  const tries: (() => void)[] = [];
  const TRY_MS = 60_000;
  // (at most 4 at once; the rest wait their turn, none refused. A sensor already running isn't queued by its schedule (a
  //  run due meanwhile stays owed); the person's "run it now" waits for that run to end, then runs what's approved now)
  function enqueue(s: Sensor, by?: "person") {
    if (!s.approved || (!by && running.has(s.id))) return;
    // (one waiting run per sensor; one waiting under an approval since replaced gives way to this one)
    const i = queue.findIndex((q) => q.s.id === s.id);
    if (i >= 0) {
      const q = queue[i];
      if (q.by) return;
      if (q.sha === s.approved.sha) { if (by) q.asked = true; return; }
      if (q.asked) { q.by = "person"; return; }
      queue.splice(i, 1);
    }
    queue.push({ s, by, sha: s.approved.sha });
    pump();
  }
  // (nothing starts while the person pauses: queued runs wait for the resume)
  function pump() {
    while (active < LIMITS.concurrent && tries.length) tries.shift()!();
    while (active < LIMITS.concurrent && !stopped && !o.watches.isPaused() && !o.halted?.()) {
      // (never two runs of one sensor at once: the next whose sensor isn't running)
      const i = queue.findIndex((q) => !running.has(q.s.id));
      if (i < 0) break;
      const [q] = queue.splice(i, 1), s = q.s;
      // (the schedule's own waiting run is dropped if the sensor is paused, or has a new version, by then: one the person
      //  asked for isn't, and runs what's approved now)
      const by = q.by ?? (q.asked && (s.state !== "active" || s.approved?.sha !== q.sha) ? "person" as const : undefined);
      const sha = by ? s.approved?.sha ?? q.sha : q.sha;
      // (a run waiting under an approval since replaced is dropped here, before it takes a slot)
      if (s.approved?.sha !== sha) continue;
      active++; running.add(s.id);
      void runOne(s, by, sha).catch((e) => log(`[sensors] ${s.id}: ${(e as Error).message}`)).finally(() => { active--; running.delete(s.id); pump(); });
    }
  }
  /** The next run from now on, for one that starts again (resumed, or a new version approved): as far from the last one
   *  as any other. */
  const nextFrom = (s: Sensor) => nextAllowed(s.approved!, s.slot, now());
  /** Sensors due now are owed a run (once, however many were missed), their next set, both saved before they wait for
   *  a slot (if that can't be saved, the run waits for the next tick: never run twice). Not while paused. */
  function tick() {
    if (stopped || o.watches.isPaused() || o.halted?.()) return;
    const t = now();
    for (const s of st.sensors) {
      if (s.state !== "active" || !s.approved) continue;
      if (s.next === null) { s.next = nextRun(s.approved.schedule, t); saveSoon(); continue; }
      if (t < s.next) continue;
      const slot = s.next, next = nextAllowed(s.approved, slot, t);
      try { apply((x) => { const y = x.sensors.find((z) => z.id === s.id)!; y.next = next; y.slot = slot; y.due = true; }); }
      catch (e) { log(`[sensors] ${s.id}: its run waits: its next time couldn't be saved: ${(e as Error).message}`); }
    }
    for (const s of st.sensors) if (s.due && s.state === "active") enqueue(s);
    pump();
  }
  const timer = setInterval(tick, o.tickMs ?? 15_000);
  timer.unref?.();

  // (one overview: the sensors join the watches' list)
  o.watches.addSource((): WakeSource[] => st.sensors.filter((s) => s.state !== "ended").map((s) => ({
    ...(s.approved ? { version: versionOf(s.approved) } : {}),
    id: s.id, source: (s.approved?.kind ?? s.proposal?.spec.kind) === "prompt" ? "schedule" : "sensor", kind: s.approved?.kind ?? s.proposal?.spec.kind ?? "script", conversation: s.chat,
    what: `${quote(s.approved?.title ?? s.proposal?.spec.title ?? "", 100)}, ${describeSchedule((s.approved?.schedule ?? s.proposal?.spec.schedule)!)}`,
    state: s.state === "pending" ? "waiting for the person's approval" : s.state === "paused" ? `paused${s.why ? `: ${s.why}` : ""}` : o.watches.isPaused() ? "paused" : "active",
    created: s.created, until: null, next: s.state === "active" ? s.next : null,
    last: s.runs.at(-1) ? { at: s.runs.at(-1)!.at, what: s.runs.at(-1)!.error ?? (s.runs.at(-1)!.woke ? "woke" : "nothing to say") } : null,
    wakes24h: s.fired.filter((t) => now() - t < 86_400_000).length, checked: s.runs.at(-1) ? { at: s.runs.at(-1)!.at, ok: !s.runs.at(-1)!.error, ...(s.runs.at(-1)!.error ? { error: s.runs.at(-1)!.error } : {}) } : null,
  })));

  return {
    /** An agent's proposal, for its own conversation; `replaces`: a new version of one of its sensors (the approved
     *  one keeps running until the person approves the change). Waits for the person. */
    propose(chat: string, x: unknown, replaces?: string): { ok: true; sensor: Sensor; text: string } | { ok: false; why: string } {
      const v = validateSpec(x);
      if (!v.ok) return v;
      if (live().length + o.watches.live() >= BACKSTOP) return { ok: false, why: `this computer has ${BACKSTOP} watches and sensors, a backstop against a runaway agent. End ones you no longer need` };
      if (st.sensors.filter((s) => s.chat === chat && s.proposal && s.state !== "ended").length >= LIMITS.proposals) return { ok: false, why: `this conversation has ${LIMITS.proposals} proposals waiting; the person hasn't looked yet` };
      // (proposals per conversation in the last day, turned-down and ended ones too, kept with the sensors: proposing
      //  and deleting can't go on without end, a restart included)
      const recent = (st.proposed[chat] ?? []).filter((t) => now() - t < 86_400_000);
      if (recent.length >= LIMITS.proposalsPerDay) return { ok: false, why: `this conversation proposed ${LIMITS.proposalsPerDay} sensors in the last day; wait for the person` };
      apply((t) => { t.proposed = { ...t.proposed, [chat]: [...recent, now()] }; });
      const sha = shaOf(v.spec);
      const hidden = invisibleIn(v.spec.kind === "script" ? v.spec.script : v.spec.prompt);
      const note = hidden.n ? ` It has ${hidden.n} invisible character${hidden.n === 1 ? "" : "s"} (bidi controls, zero-width characters and the like), marked for the person: they may turn it down for that.` : "";
      if (replaces !== undefined) {
        const s = st.sensors.find((x) => x.id === replaces && x.chat === chat && x.state !== "ended");
        if (!s) return { ok: false, why: `no sensor ${String(replaces).slice(0, 20)} of this conversation` };
        apply((t) => { t.sensors.find((x) => x.id === s.id)!.proposal = { spec: v.spec, sha, at: now() }; });
        changed();
        return { ok: true, sensor: s, text: `Proposed a new version of ${s.id} (sha ${sha.slice(0, 12)}). The person approves it in the Agents page; until then the approved version runs as it is.${note}` };
      }
      let id = "s" + randomBytes(4).toString("hex");
      while (st.sensors.some((x) => x.id === id)) id = "s" + randomBytes(4).toString("hex");
      const s: Sensor = { id, chat, created: now(), proposal: { spec: v.spec, sha, at: now() }, label: { kind: v.spec.kind, title: v.spec.title }, state: "pending", next: null, fails: 0, runs: [], fired: [] };
      apply((t) => { t.sensors.push(t === st ? s : structuredClone(s)); });
      changed();
      return { ok: true, sensor: s, text: `Proposed ${s.id} (${v.spec.kind} ${quote(v.spec.title, 100)}, ${describeSchedule(v.spec.schedule)}; sha ${sha.slice(0, 12)}). It runs only once the person approves it in the Agents page: don't wait for it.${note}` };
    },
    /** The person approves the proposal they saw (its sha): the approved copy written, then it runs on its schedule (a
     *  new version of one that is paused by them, too: approving it starts it). */
    approve(id: string, sha: string): { ok: true } | { ok: false; why: string } {
      const s = st.sensors.find((x) => x.id === id && x.state !== "ended");
      if (!s?.proposal) return { ok: false, why: "no proposal waits for that sensor" };
      if (s.proposal.sha !== sha) return { ok: false, why: "that isn't the proposal waiting now (it changed since it was shown): look again" };
      const spec = s.proposal.spec;
      // (the copy first, under a name of its own; then the state names it; then the copy it replaced goes)
      writeFileAtomic(copyPath(id, sha), JSON.stringify({ sha, spec, ...(o.macKey ? { mac: macOf(id, sha) } : {}) }));
      apply((t) => {
        const x = t.sensors.find((y) => y.id === id)!;
        x.approved = { sha, at: now(), title: spec.title, kind: spec.kind, schedule: spec.schedule };
        // (a new version runs on its own schedule: a run owed under the old one is dropped)
        x.label = { kind: spec.kind, title: spec.title }; x.due = false;
        delete x.proposal; x.state = "active"; delete x.why; delete x.slow; x.fails = 0; x.next = nextFrom(x);
      });
      tidy();
      changed();
      return { ok: true };
    },
    /** The person turns a proposal down: a new sensor's proposal ends it; a new version's leaves the approved one. */
    reject(id: string): boolean {
      const s = st.sensors.find((x) => x.id === id && x.proposal);
      if (!s) return false;
      apply((t) => { const x = t.sensors.find((y) => y.id === id)!; delete x.proposal; if (!x.approved) { x.state = "ended"; x.endedAt = now(); x.why = "turned down by the person"; } });
      changed();
      return true;
    },
    /** End a sensor: an agent its own conversation's (chat), the person any (null). */
    end(chat: string | null, id: string): boolean {
      const s = st.sensors.find((x) => x.id === id && x.state !== "ended" && (chat === null || x.chat === chat));
      if (!s) return false;
      apply((t) => { const x = t.sensors.find((y) => y.id === id)!; x.state = "ended"; x.endedAt = now(); delete x.proposal; x.due = false; x.why = chat === null ? "ended by the person" : "deleted by its agent"; });
      tidy();
      changed();
      return true;
    },
    /** The person pauses one that runs, or its agent one of its own conversation's (chat): its schedule stops until the
     *  person resumes it or approves a new version of it, and a run
     *  owed is let go, one waiting for a slot too (one under way ends as it would; one they asked for themselves still
     *  runs). They may still run it by hand. */
    suspend(id: string, chat: string | null = null): boolean {
      if (!st.sensors.some((x) => x.id === id && x.state === "active" && (chat === null || x.chat === chat))) return false;
      apply((t) => { const x = t.sensors.find((y) => y.id === id)!; x.state = "paused"; x.why = chat === null ? "by the person" : "by its agent"; x.next = null; x.due = false; });
      const i = queue.findIndex((q) => q.s.id === id);
      if (i >= 0 && !queue[i].by) { if (queue[i].asked) queue[i].by = "person"; else queue.splice(i, 1); }
      changed();
      return true;
    },
    /** An agent's own test of a script it means to propose: run once now, just as its schedule would run it, and what came
     *  of it. Nothing is kept but its state file, for the conversation's next test, and nothing wakes anyone. One at a time
     *  in a conversation, in one of the same slots as the sensors' runs, waiting for one if none is free; ended with the turn it's of (testOver). */
    async test(chat: string, x: Record<string, unknown>): Promise<{ ok: true; text: string } | { ok: false; why: string }> {
      const v = validateSpec({ ...x, kind: "script", title: "test", purpose: "", schedule: { kind: "interval", minutes: 60 } });
      if (!v.ok) return v;
      if (tests.has(chat)) return { ok: false, why: "another test of yours is still running: wait for it" };
      if (stopped) return { ok: false, why: "stopped: Sagebrush is ending here" };
      let over = false, kill = () => {}, slot = false;
      tests.set(chat, () => { over = true; kill(); });
      try {
        // (they take turns: it waits for one of the others to end, a minute at most)
        if (active < LIMITS.concurrent) { active++; slot = true; }
        else slot = await new Promise<boolean>((done) => {
          const go = () => { clearTimeout(tm); active++; done(true); }, off = () => { clearTimeout(tm); const i = tries.indexOf(go); if (i >= 0) { tries.splice(i, 1); done(false); } }, tm = setTimeout(off, TRY_MS);
          kill = off; tries.push(go);
        });
        if (over || stopped) return { ok: false, why: "stopped: the turn it was for ended" };
        if (!slot) return { ok: false, why: `${LIMITS.concurrent} scripts have been running for a minute: try again in a while` };
        const spec = v.spec as ScriptSpec, t0 = now();
        const r = await runScript(spec, `test-${createHash("sha256").update(chat).digest("hex").slice(0, 12)}`, () => !stopped && !over, (k) => { kill = k; });
        if (!r || over || stopped) return { ok: false, why: "stopped: the turn it was for ended" };
        if ("why" in r) return { ok: false, why: r.why };
        const why = whyFailed(r, spec), w = why ? null : parseWake(r.out), end = (s: string) => (s.trim() ? s.trim().slice(-2000) : "(nothing)");
        return { ok: true, text: `${why ? `A failed run (${why}): it would wake no one; ${LIMITS.failWake} in a row wake you with the error, after ${LIMITS.failPause} it's tried once an hour, until one works.` : w ? `It would wake you: ${quote(w.summary, LIMITS.summary)}${w.data !== undefined ? `, with data ${quote(JSON.stringify(w.data), 2000)}` : ""}.` : "It wouldn't wake you (no wake line)."}\n${now() - t0} ms, exit ${r.code ?? "none"}. Its SB_SENSOR_STATE file is kept for your next test.\nstdout:\n${end(r.out)}\nstderr:\n${end(r.err)}` };
      } finally { if (slot) active--; tests.delete(chat); pump(); }
    },
    testOver(chat: string) { tests.get(chat)?.(); },
    /** Its runs kept, the last first; null: no such sensor. */
    runs(id: string): Run[] | null { const s = st.sensors.find((x) => x.id === id); return s ? s.runs.toReversed() : null; },
    /** What the person approved, read from the approved copy, checked as it is before each run: a copy that changed since
     *  is never shown as theirs. */
    approved(id: string): { ok: true; sha: string; at: number; spec: Spec } | { ok: false; why: string } {
      const s = st.sensors.find((x) => x.id === id && x.state !== "ended");
      if (!s?.approved) return { ok: false, why: "no approved sensor with that id" };
      const v = approvedSpec(s);
      return v.ok ? { ok: true, sha: s.approved.sha, at: s.approved.at, spec: v.spec } : v;
    },
    /** The person resumes a paused one (its fails cleared). A copy that changed needs approving again, not resuming. */
    resume(id: string): { ok: true } | { ok: false; why: string } {
      const s = st.sensors.find((x) => x.id === id && x.state === "paused");
      if (!s) return { ok: false, why: "no paused sensor with that id" };
      const v = approvedSpec(s);
      if (!v.ok) return v;
      apply((t) => { const x = t.sensors.find((y) => y.id === id)!; x.state = "active"; delete x.why; delete x.slow; x.fails = 0; x.next = nextFrom(x); });
      changed();
      return { ok: true };
    },
    /** The person runs an approved one now: "started", or "queued" (it runs once this sensor's run under way ends, a
     *  slot is free, or wake-ups are resumed); null: no such sensor. */
    runNow(id: string): "started" | "queued" | null {
      const s = st.sensors.find((x) => x.id === id && x.approved && x.state !== "ended");
      if (!s || stopped) return null;
      enqueue(s, "person");
      return queue.some((q) => q.s.id === id) ? "queued" : "started";
    },
    /** Proposals waiting for the person, with everything they approve: the whole spec and its sha; and the last time of
     *  the one it replaces, which its first run keeps its distance from. */
    pending() { return st.sensors.filter((s) => s.proposal && s.state !== "ended").map((s) => { const sp = s.proposal!.spec; return { id: s.id, conversation: s.chat, replaces: !!s.approved, sha: s.proposal!.sha, spec: sp, at: s.proposal!.at, invisible: invisibleIn(sp.kind === "script" ? sp.script : sp.prompt), ...(Number.isFinite(s.slot) ? { slot: s.slot } : {}) }; }); },
    list(chat: string) { return st.sensors.filter((s) => s.chat === chat); },
    get(id: string) { return st.sensors.find((s) => s.id === id) ?? null; },
    /** What a conversation's sensors run, ended ones aside: each approved spec, checked as before a run, or else the one
     *  proposed (a clone proposes them again: clones/clones.ts). */
    specs(chat: string): Spec[] { return st.sensors.filter((s) => s.chat === chat && s.state !== "ended").flatMap((s) => { const a = approvedSpec(s); return a.ok ? [a.spec] : s.proposal ? [s.proposal.spec] : []; }); },
    describe,
    log(chat: string, id: string) { const s = st.sensors.find((x) => x.id === id && x.chat === chat); return s ? s.runs : null; },
    live() { return live().length; },
    /** Conversations with an active sensor (the wake budget's share counts them with the watches'). */
    liveChats() { return [...new Set(st.sensors.filter((s) => s.state === "active").map((s) => s.chat))]; },
    /** …by their ids, each with what's approved and what's proposed of it. */
    running: (chat: string) => st.sensors.filter((s) => s.chat === chat && s.state !== "ended").map((s) => `${s.id}:${(s.approved?.sha ?? "").slice(0, 64)}:${(s.proposal?.sha ?? "").slice(0, 64)}`),
    /** What archiving a conversation would stop, by title. */
    stops: (chat: string) => st.sensors.filter((s) => s.chat === chat && s.state !== "ended").map((s) => s.approved?.title ?? s.label?.title ?? s.id),
    /** A conversation removed or archived: its sensors end, and a run of theirs under way with them. */
    forget(chat: string, why = "its conversation was removed") { const its = st.sensors.filter((s) => s.chat === chat && s.state !== "ended"); for (const s of its) { s.state = "ended"; s.endedAt = now(); delete s.proposal; s.due = false; s.why = why; runs.get(s.id)?.(); } tests.get(chat)?.(); rmSync(join(sdir, `test-${createHash("sha256").update(chat).digest("hex").slice(0, 12)}.json`), { force: true }); if (its.length || behind) { flush(); tidy(); changed(); } },
    tick,
    /** Tests: wait for every queued and running run to finish. */
    /** Everything here goes on after a stop: what is due now runs. */
    goOn: tick,
    async idle() { while (active || queue.length) await new Promise((r) => setTimeout(r, 20)); },
    flush,
    /** Stop: no more runs, and the runs under way killed (their process groups). */
    stop() { if (stopped) return; stopped = true; clearInterval(timer); for (const go of tries.slice()) go(); for (const g of groups) { try { process.kill(-g, "SIGKILL"); } catch {} } groups.clear(); finalSave = true; flush(); finalSave = false; },
  };
}
