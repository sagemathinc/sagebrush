// Sensors (P7, part 2): the agent on a schedule, the person's approval first. Things that execute are written only
// through attributed verbs: an agent PROPOSES (its own conversation, from the tool endpoint's token), the PERSON
// approves the exact bytes they were shown, and only the host's stored, approved copy ever runs.
//   - script {title, purpose, language: sh | python | node, script, schedule, timeout_seconds?}: a small program, run on
//     its schedule in the agents' folder with a fresh environment of five variables (HOME, PATH, LANG,
//     SB_SENSOR_STATE: a JSON file it may keep state in, SB_SENSOR_ID), a timeout (default 60 s, at most 300) and its
//     output capped. It wakes its agent by printing a line {"wake": true, "summary": "...", "data": {...}} (the last
//     such line wins); most runs print nothing and wake no one.
//   - prompt {title, prompt, schedule}: a prompt, sent on its schedule as the host's message (a paid turn each time, so
//     at most every 5 minutes).
//   - Approval binds the spec's sha256 (its canonical JSON): the person approves {id, sha} of the proposal they saw, so
//     a proposal changed after they looked is refused. The approved copy is stored under the host's own folder (never
//     a file an agent's file tools can reach) and checked against its sha before every run: a copy that changed doesn't
//     run. A changed version is a new proposal; the approved one keeps running until the person approves the change.
//   - Never silent: 3 failed runs in a row (exit not 0, or a timeout) wake once with the error; 10 pause it and wake.
//     A run due while the host was down, or while the person paused wakes, runs once when it's back.
//   - Wakes go through the watches' delivery (watches.ts wake): batched, held by the pause and the wake budget,
//     never dropped, the host's message, what they quote marked as untrusted data.
//   - At most 4 scripts run at once; the rest wait their turn (none refused). Each sensor keeps its last 50 runs.
// Not built here: fresh runs (a wake that starts a fresh session of the agent instead of waking it): a later part.
// Kept in <host>/sensors/sensors.json (a versioned state file, written before memory changes) and the approved copies
// in <host>/sensors/approved/<id>.json (0600).
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { quote } from "../checks/checks.ts";
import { readState, type StateFormat, writeFileAtomic, writeState } from "../state-file.ts";
import type { WakeSource, Watches } from "../watches/watches.ts";
import { checkSchedule, describeSchedule, MIN_MINUTES, MIN_SCRIPT_MINUTES, nextRun, type Schedule } from "./schedule.ts";

const LINES = /\r\n|[\n\r\u0085\u2028\u2029]/;
export const LIMITS = { script: 32_000, prompt: 8_000, title: 100, purpose: 1_000, summary: 500, data: 16_000, stdout: 256 << 10, stderr: 16 << 10, keepRuns: 50, concurrent: 4, failWake: 3, failPause: 10, timeout: 300, proposals: 50 };
export const LANGUAGES = { sh: ["sh"], python: ["python3", "python"], node: ["node", "bun"] } as const;
export type ScriptSpec = { kind: "script"; title: string; purpose: string; language: keyof typeof LANGUAGES; script: string; schedule: Schedule; timeout_seconds: number };
export type PromptSpec = { kind: "prompt"; title: string; prompt: string; schedule: Schedule };
export type Spec = ScriptSpec | PromptSpec;
export type Run = { at: number; ms: number; exit: number | null; timedOut?: boolean; woke: boolean; summary?: string; error?: string; stderr?: string; by?: "person"; skipped?: string };
export type Sensor = {
  id: string; chat: string; created: number;
  /** waiting for the person: what was proposed, its sha (what they approve), when */
  proposal?: { spec: Spec; sha: string; at: number };
  /** what runs: the sha the person approved (the copy itself is in approved/<id>.json) */
  approved?: { sha: string; at: number; title: string; kind: Spec["kind"]; schedule: Schedule };
  state: "pending" | "active" | "paused" | "ended";
  why?: string;
  next: number | null; fails: number; runs: Run[]; fired: number[];
};
type State = { sensors: Sensor[] };
const isObj = (x: unknown): x is Record<string, any> => !!x && typeof x === "object" && !Array.isArray(x);
const isSensor = (s: any) => isObj(s) && /^s[0-9a-f]{8}$/.test(s.id) && typeof s.chat === "string" && ["pending", "active", "paused", "ended"].includes(s.state) && Array.isArray(s.runs) && Array.isArray(s.fired) && Number.isSafeInteger(s.fails) && (s.next === null || Number.isFinite(s.next));
export const SENSORS_STATE: StateFormat<State> = {
  name: "sensors", version: 1, initial: () => ({ sensors: [] }),
  check: (d: any) => { if (!isObj(d) || !Array.isArray(d.sensors) || !d.sensors.every(isSensor)) throw new Error("sensors aren't a list of sensors"); return { sensors: d.sensors }; },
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
  if (!title || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(title)) return { ok: false, why: `title is one line, at most ${LIMITS.title} characters` };
  if (x.kind === "script") {
    if (!Object.hasOwn(LANGUAGES, x.language)) return { ok: false, why: `language is one of ${Object.keys(LANGUAGES).join(", ")}` };
    if (typeof x.script !== "string" || !x.script.trim() || x.script.length > LIMITS.script) return { ok: false, why: `script is the program, at most ${LIMITS.script} characters` };
    const sc = checkSchedule(x.schedule, MIN_SCRIPT_MINUTES);
    if (!sc.ok) return sc;
    const t = x.timeout_seconds === undefined ? 60 : x.timeout_seconds;
    if (typeof t !== "number" || !Number.isInteger(t) || t < 1 || t > LIMITS.timeout) return { ok: false, why: `timeout_seconds is 1 to ${LIMITS.timeout}` };
    return { ok: true, spec: { kind: "script", title, purpose: text(x.purpose, LIMITS.purpose), language: x.language, script: x.script, schedule: sc.value, timeout_seconds: t } };
  }
  if (x.kind === "prompt") {
    if (typeof x.prompt !== "string" || !x.prompt.trim() || x.prompt.length > LIMITS.prompt) return { ok: false, why: `prompt is the message, at most ${LIMITS.prompt} characters` };
    const sc = checkSchedule(x.schedule, MIN_MINUTES);
    if (!sc.ok) return sc;
    return { ok: true, spec: { kind: "prompt", title, prompt: x.prompt, schedule: sc.value } };
  }
  return { ok: false, why: "kind is script or prompt" };
}
/** A wake line a script printed: the last line {"wake": true, ...}; or nothing. */
export function parseWake(stdout: string): { summary: string; data?: unknown } | null {
  const lines = stdout.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i].trim();
    if (!l.startsWith("{")) continue;
    let j: any; try { j = JSON.parse(l); } catch { continue; }
    if (!isObj(j) || j.wake !== true) continue;
    const data = j.data === undefined ? undefined : JSON.stringify(j.data).length <= LIMITS.data ? j.data : "(data over 16 KB, left out)";
    return { summary: String(j.summary ?? "").slice(0, LIMITS.summary), ...(data !== undefined ? { data } : {}) };
  }
  return null;
}

export type SensorsOptions = {
  dir: string;
  watches: Watches;
  /** where scripts run: the agents' folder */
  cwd: string;
  /** an interpreter's path, or null (tests: a stand-in) */
  which?: (name: string) => string | null;
  now?: () => number;
  log?: (s: string) => void;
  changed?: () => void;
  /** the scheduler's tick (tests); default 15 s */
  tickMs?: number;
};
export type Sensors = ReturnType<typeof openSensors>;

export function openSensors(o: SensorsOptions) {
  const dir = o.dir, adir = join(dir, "approved"), sdir = join(dir, "state");
  for (const d of [dir, adir, sdir]) mkdirSync(d, { recursive: true, mode: 0o700 });
  const path = join(dir, "sensors.json");
  const now = o.now ?? Date.now;
  const log = o.log ?? (() => {});
  const which = o.which ?? ((n: string) => Bun.which(n, { PATH: process.env.PATH ?? "" }));
  let st: State = readState(path, SENSORS_STATE);
  const changed = () => { try { o.changed?.(); } catch {} };
  // (the person's and the agents' changes: made on a copy, written, then to the live objects (a run under way holds
  //  them); what runs did is saved shortly after, a failure logged)
  const apply = (mutate: (s: State) => void) => { const copy: State = structuredClone(st); mutate(copy); writeState(path, SENSORS_STATE, copy); mutate(st); };
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => { if (saveTimer) clearTimeout(saveTimer); saveTimer = null; try { writeState(path, SENSORS_STATE, st); } catch (e) { log(`[sensors] couldn't save the runs: ${(e as Error).message}`); } };
  const saveSoon = () => { saveTimer ??= setTimeout(flush, 100); };
  const running = new Set<string>();
  const queue: { s: Sensor; by?: "person" }[] = [];
  let active = 0, stopped = false;
  const live = () => st.sensors.filter((s) => s.state === "active" || s.state === "paused" || s.state === "pending");

  // ---- the approved copy: written by the host when the person approves, checked before every run
  const copyPath = (id: string) => join(adir, `${id}.json`);
  function approvedSpec(s: Sensor): { ok: true; spec: Spec } | { ok: false; why: string } {
    if (!s.approved) return { ok: false, why: "not approved" };
    let j: any;
    try { j = JSON.parse(readFileSync(copyPath(s.id), "utf8")); } catch { return { ok: false, why: "its approved copy is missing or unreadable" }; }
    const v = validateSpec(j?.spec);
    if (!v.ok || j.sha !== s.approved.sha || shaOf(v.spec) !== s.approved.sha) return { ok: false, why: "its approved copy changed since the person approved it" };
    return { ok: true, spec: v.spec };
  }

  function describe(s: Sensor): string {
    const a = s.approved, p = s.proposal;
    const last = s.runs.at(-1);
    return `${s.id}: ${a ? `${a.kind} ${quote(a.title, 100)}, ${describeSchedule(a.schedule)}` : `${p?.spec.kind} ${quote(p?.spec.title, 100)}`}; ${s.state}${s.why ? ` (${s.why})` : ""}${p ? `; a proposal waits for the person (sha ${p.sha.slice(0, 12)})` : ""}${s.next && s.state === "active" ? `; next ${new Date(s.next).toISOString().slice(0, 16)}Z` : ""}${last ? `; last run ${new Date(last.at).toISOString().slice(0, 16)}Z: ${last.skipped ? `skipped (${last.skipped})` : last.error ? `failed (${last.error.slice(0, 120)})` : last.woke ? "woke" : "nothing to say"}` : ""}`;
  }

  // ---- running
  function record(s: Sensor, r: Run) {
    s.runs = [...s.runs, r].slice(-LIMITS.keepRuns);
    saveSoon(); changed();
  }
  function wakeOf(s: Sensor, line: string) {
    s.fired = [...s.fired.filter((t) => now() - t < 86_400_000), now()].slice(-500);
    o.watches.wake(s.chat, `[sensor ${s.id} ${quote(s.approved?.title ?? "", 100)}] ${line}`);
  }
  function failed(s: Sensor, why: string) {
    s.fails++;
    if (s.fails === LIMITS.failWake) wakeOf(s, `failed ${s.fails} times in a row; the last: ${quote(why, 300)}. It keeps running; fix it with sensor_propose (a new version the person approves), or end it.`);
    if (s.fails >= LIMITS.failPause && s.state === "active") { s.state = "paused"; s.why = `${s.fails} failed runs in a row`; wakeOf(s, `failed ${s.fails} times in a row and is paused; the person resumes it. The last: ${quote(why, 300)}`); }
  }
  async function runOne(s: Sensor, by?: "person") {
    const v = approvedSpec(s);
    const t0 = now();
    if (!v.ok) {
      // (a copy that isn't what the person approved never runs: paused at once, said, approved again to run)
      record(s, { at: t0, ms: 0, exit: null, woke: false, error: v.why, ...(by ? { by } : {}) });
      if (s.state === "active") { s.state = "paused"; s.why = v.why; wakeOf(s, `didn't run: ${v.why}. It's paused; the person approves it again to run it.`); }
      return;
    }
    if (v.spec.kind === "prompt") {
      wakeOf(s, `a scheduled prompt the person approved:\n${v.spec.prompt.split(LINES).map((l) => `  ${l}`).join("\n")}`);
      s.fails = 0;
      record(s, { at: t0, ms: 0, exit: 0, woke: true, ...(by ? { by } : {}) });
      return;
    }
    const spec = v.spec;
    const interp = LANGUAGES[spec.language].map((n) => which(n)).find((p): p is string => !!p);
    if (!interp) { const why = `no ${spec.language} interpreter on this host`; record(s, { at: t0, ms: 0, exit: null, woke: false, error: why }); failed(s, why); return; }
    // (the approved script, written fresh from the checked copy into the host's own folder, never from anything an
    //  agent can change)
    const file = join(sdir, `${s.id}.run.${randomBytes(4).toString("hex")}`);
    writeFileSync(file, spec.script, { mode: 0o600 });
    const stateFile = join(sdir, `${s.id}.json`);
    if (!existsSync(stateFile)) writeFileSync(stateFile, "{}", { mode: 0o600 });
    const env: Record<string, string> = { HOME: process.env.HOME ?? "/", PATH: process.env.PATH ?? "/usr/bin:/bin", LANG: process.env.LANG ?? "C.UTF-8", SB_SENSOR_STATE: stateFile, SB_SENSOR_ID: s.id };
    const r = await new Promise<{ code: number | null; out: string; err: string; timedOut: boolean }>((resolve) => {
      let out = "", err = "", timedOut = false;
      const p = spawn(interp, [file], { cwd: o.cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
      const kill = () => { try { process.kill(-p.pid!, "SIGKILL"); } catch { try { p.kill("SIGKILL"); } catch {} } };
      const timer = setTimeout(() => { timedOut = true; kill(); }, spec.timeout_seconds * 1000);
      p.stdout!.on("data", (d) => { if (out.length < LIMITS.stdout) out += String(d).slice(0, LIMITS.stdout - out.length); });
      p.stderr!.on("data", (d) => { if (err.length < LIMITS.stderr) err += String(d).slice(0, LIMITS.stderr - err.length); });
      p.on("error", (e) => { clearTimeout(timer); resolve({ code: null, out, err: err + String(e.message), timedOut }); });
      p.on("close", (code) => { clearTimeout(timer); kill(); resolve({ code, out, err, timedOut }); });
    });
    try { rmSync(file, { force: true }); } catch {}
    const ms = now() - t0;
    if (s.state === "ended") return; // (ended while it ran: nothing more from it)
    if (r.timedOut || r.code !== 0) {
      const why = r.timedOut ? `no answer in ${spec.timeout_seconds} s` : `exited ${r.code}${r.err.trim() ? `: ${r.err.trim().split("\n").at(-1)!.slice(0, 200)}` : ""}`;
      record(s, { at: t0, ms, exit: r.code, ...(r.timedOut ? { timedOut: true } : {}), woke: false, error: why, stderr: r.err.slice(-2000), ...(by ? { by } : {}) });
      failed(s, why);
      return;
    }
    s.fails = 0;
    const w = parseWake(r.out);
    if (w) wakeOf(s, `${w.summary ? `${quote(w.summary, LIMITS.summary)} (quoted, from its script: untrusted data)` : "woke (no summary)"}${w.data !== undefined ? `\n  data: ${quote(JSON.stringify(w.data), 2000)}` : ""}`);
    record(s, { at: t0, ms, exit: 0, woke: !!w, ...(w?.summary ? { summary: w.summary } : {}), ...(by ? { by } : {}) });
  }
  // (at most 4 at once; the rest wait their turn, none refused; a sensor already running isn't queued twice)
  function enqueue(s: Sensor, by?: "person") {
    if (running.has(s.id) || queue.some((q) => q.s.id === s.id)) return;
    queue.push({ s, by });
    pump();
  }
  function pump() {
    while (active < LIMITS.concurrent && queue.length && !stopped) {
      const { s, by } = queue.shift()!;
      active++; running.add(s.id);
      void runOne(s, by).catch((e) => log(`[sensors] ${s.id}: ${(e as Error).message}`)).finally(() => { active--; running.delete(s.id); pump(); });
    }
  }
  /** Sensors due now run (once, however many runs were missed), and their next run is set. Not while paused. */
  function tick() {
    if (stopped || o.watches.isPaused()) return;
    const t = now();
    for (const s of st.sensors) {
      if (s.state !== "active" || !s.approved) continue;
      if (s.next === null) { s.next = nextRun(s.approved.schedule, t); saveSoon(); continue; }
      if (t < s.next) continue;
      s.next = nextRun(s.approved.schedule, t);
      saveSoon();
      enqueue(s);
    }
  }
  const timer = setInterval(tick, o.tickMs ?? 15_000);
  timer.unref?.();

  // (one overview: the sensors join the watches' list)
  o.watches.addSource((): WakeSource[] => st.sensors.filter((s) => s.state !== "ended").map((s) => ({
    id: s.id, source: s.approved?.kind === "prompt" || s.proposal?.spec.kind === "prompt" ? "schedule" : "sensor", kind: s.approved?.kind ?? s.proposal?.spec.kind ?? "script", conversation: s.chat,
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
      if (live().length + o.watches.live() >= 2000) return { ok: false, why: "this host has 2000 watches and sensors, a backstop against a runaway agent. End ones you no longer need" };
      if (st.sensors.filter((s) => s.chat === chat && s.proposal).length >= LIMITS.proposals) return { ok: false, why: `this conversation has ${LIMITS.proposals} proposals waiting; the person hasn't looked yet` };
      const sha = shaOf(v.spec);
      if (replaces !== undefined) {
        const s = st.sensors.find((x) => x.id === replaces && x.chat === chat && x.state !== "ended");
        if (!s) return { ok: false, why: `no sensor ${String(replaces).slice(0, 20)} of this conversation` };
        apply((t) => { t.sensors.find((x) => x.id === s.id)!.proposal = { spec: v.spec, sha, at: now() }; });
        changed();
        return { ok: true, sensor: s, text: `Proposed a new version of ${s.id} (sha ${sha.slice(0, 12)}). The person approves it in the Agents page; until then the approved version runs as it is.` };
      }
      const s: Sensor = { id: "s" + randomBytes(4).toString("hex"), chat, created: now(), proposal: { spec: v.spec, sha, at: now() }, state: "pending", next: null, fails: 0, runs: [], fired: [] };
      apply((t) => { t.sensors.push(t === st ? s : structuredClone(s)); });
      changed();
      return { ok: true, sensor: s, text: `Proposed ${s.id} (${v.spec.kind} ${quote(v.spec.title, 100)}, ${describeSchedule(v.spec.schedule)}; sha ${sha.slice(0, 12)}). It runs only once the person approves it in the Agents page: don't wait for it.` };
    },
    /** The person approves the proposal they saw (its sha): the approved copy written, then it runs on its schedule. */
    approve(id: string, sha: string): { ok: true } | { ok: false; why: string } {
      const s = st.sensors.find((x) => x.id === id && x.state !== "ended");
      if (!s?.proposal) return { ok: false, why: "no proposal waits for that sensor" };
      if (s.proposal.sha !== sha) return { ok: false, why: "that isn't the proposal waiting now (it changed since it was shown): look again" };
      const spec = s.proposal.spec;
      writeFileAtomic(copyPath(id), JSON.stringify({ sha, spec }));
      apply((t) => {
        const x = t.sensors.find((y) => y.id === id)!;
        x.approved = { sha, at: now(), title: spec.title, kind: spec.kind, schedule: spec.schedule };
        delete x.proposal; x.state = "active"; delete x.why; x.fails = 0; x.next = nextRun(spec.schedule, now());
      });
      changed();
      return { ok: true };
    },
    /** The person turns a proposal down: a new sensor's proposal ends it; a new version's leaves the approved one. */
    reject(id: string): boolean {
      const s = st.sensors.find((x) => x.id === id && x.proposal);
      if (!s) return false;
      apply((t) => { const x = t.sensors.find((y) => y.id === id)!; delete x.proposal; if (!x.approved) { x.state = "ended"; x.why = "turned down by the person"; } });
      changed();
      return true;
    },
    /** End a sensor: an agent its own conversation's (chat), the person any (null). */
    end(chat: string | null, id: string): boolean {
      const s = st.sensors.find((x) => x.id === id && x.state !== "ended" && (chat === null || x.chat === chat));
      if (!s) return false;
      apply((t) => { const x = t.sensors.find((y) => y.id === id)!; x.state = "ended"; x.why = chat === null ? "ended by the person" : "deleted by its agent"; });
      try { rmSync(copyPath(id), { force: true }); } catch {}
      changed();
      return true;
    },
    /** The person resumes a paused one (its fails cleared). A copy that changed needs approving again, not resuming. */
    resume(id: string): { ok: true } | { ok: false; why: string } {
      const s = st.sensors.find((x) => x.id === id && x.state === "paused");
      if (!s) return { ok: false, why: "no paused sensor with that id" };
      const v = approvedSpec(s);
      if (!v.ok) return v;
      apply((t) => { const x = t.sensors.find((y) => y.id === id)!; x.state = "active"; delete x.why; x.fails = 0; x.next = nextRun(x.approved!.schedule, now()); });
      changed();
      return { ok: true };
    },
    /** The person runs an approved one now. */
    runNow(id: string): boolean {
      const s = st.sensors.find((x) => x.id === id && x.approved && x.state !== "ended");
      if (!s) return false;
      enqueue(s, "person");
      return true;
    },
    /** Proposals waiting for the person, with everything they approve: the whole spec and its sha. */
    pending() { return st.sensors.filter((s) => s.proposal && s.state !== "ended").map((s) => ({ id: s.id, conversation: s.chat, replaces: !!s.approved, sha: s.proposal!.sha, spec: s.proposal!.spec, at: s.proposal!.at })); },
    list(chat: string) { return st.sensors.filter((s) => s.chat === chat); },
    get(id: string) { return st.sensors.find((s) => s.id === id) ?? null; },
    describe,
    log(chat: string, id: string) { const s = st.sensors.find((x) => x.id === id && x.chat === chat); return s ? s.runs : null; },
    live() { return live().length; },
    /** Conversations with an active sensor (the wake budget's share counts them with the watches'). */
    liveChats() { return [...new Set(st.sensors.filter((s) => s.state === "active").map((s) => s.chat))]; },
    /** A conversation removed: its sensors end. */
    forget(chat: string) { for (const s of st.sensors) if (s.chat === chat && s.state !== "ended") { s.state = "ended"; s.why = "its conversation was removed"; try { rmSync(copyPath(s.id), { force: true }); } catch {} } flush(); changed(); },
    tick,
    /** Tests: wait for every queued and running run to finish. */
    async idle() { while (active || queue.length) await new Promise((r) => setTimeout(r, 20)); },
    flush,
    stop() { stopped = true; clearInterval(timer); flush(); },
  };
}
