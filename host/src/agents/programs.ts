// The agents' own command-line programs (Claude Code, Codex), found or installed by the host, so the person never needs
// a terminal of their own. Which program a conversation runs, in order:
//   - one given when the host starts (`given`, from SB_CLAUDE / SB_CODEX): used as it is, nothing checked;
//   - else the host's own copy, <dir>/agents/<kind>-<version>/, if it installed one;
//   - else one on the PATH, if its version is at least the oldest this host works with (`<program> --version`);
//   - else none yet: the pinned, tested version is installed on first use (install()): its platform's npm package,
//     fetched from the registry (no npm needed), its sha512 checked against the pin (pins.json) before anything is
//     unpacked, unpacked with tar into the host's own folder (never system-wide), and moved into place whole. A turn
//     that needs it waits for it, and says how far it is (prepare.ts).
// Nothing of theirs ships with Sagebrush. Then whether it's signed in (`claude auth status`, `codex login status`), for
// the account a turn uses; signing in is the person's, in a terminal on the host the page opens with the sign-in
// started (signInCommand).
import { createHash } from "node:crypto";
import { closeSync, createReadStream, existsSync, mkdirSync, openSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { BUSY_FOR_MS, busyWait, isBusy } from "../share.ts";
// (a new version of Claude Code: test-plain-words.mjs with SB_REAL_CLAUDE first, see parts.ts)
import PINS from "./pins.json";
import { agentEnv } from "./turn.ts";

export type AgentKind = "claude" | "codex";
export const AGENT_KINDS: readonly AgentKind[] = ["claude", "codex"];
const NAMES: Record<AgentKind, string> = { claude: "Claude Code", codex: "Codex" };
export const agentName = (k: AgentKind) => NAMES[k];
/** What a conversation runs on: one of the programs, or "open" (an open model on Pi's loop, in this process: openmodel/). */
export type ChatAgent = AgentKind | "open";
export const CHAT_AGENTS: readonly ChatAgent[] = [...AGENT_KINDS, "open"];
/** The oldest version on the PATH this host works with; an older one is left alone and the pinned one installed. Claude
 *  Code 2.1.354 is the first that knows the models the host offers (agents/claude-models.ts: Opus 5.6, Sonnet 5.6) and
 *  asks for their whole output budget (128000 tokens); an older one asks for 32000. */
export const MIN_VERSION: Record<AgentKind, string> = { claude: "2.1.354", codex: "0.170.0" };

/** A platform's pinned package: its tarball, the tarball's sha512 and exact size in bytes (`size`: what's downloaded, the
 *  most that's ever taken), its program's path in it, and, for information, its size once unpacked. */
type Pinned = { tarball: string; integrity: string; bin: string; path?: string; size?: number; unpacked?: number };
export type Pin = { version: string; platforms: Record<string, Pinned> };
export type Pins = Record<AgentKind, Pin>;
export type Found = { bin: string; version: string; how: "given" | "host" | "path"; /** folders its helpers are in, for its PATH */ pathDirs: string[] };
/** `unknown`: the program didn't say (it failed, or took too long): neither signed in nor out. */
export type SignInStatus = { /** known to be paid by the piece (an API key), not by a subscription */ paid?: true; signedIn: boolean; who?: string; unknown?: true; /** which account, where the program says one, as a hash: the same person's stays the same */ mark?: string; /** …and it named the organization too, which that hash is of */ whole?: true };

/** How far an install is: the bytes that came, of how many (0: not known), then unpacking them. */
export type Progress = { step: "download" | "unpack"; got: number; total: number };
type Installing = { job: Promise<void>; on: Set<(p: Progress) => void>; at: Progress };
/** Why an install failed: `message` for the log, `brief` for the person; bad: what came isn't the pinned package, so none
 *  of it is kept. */
export class InstallError extends Error { constructor(message: string, readonly brief: string, readonly bad = false) { super(message); } }
const DAMAGED = "the download was damaged", FULL = "the disk is full";
/** the disk's own errors: another connection doesn't help */
const DISK = /^E(NOSPC|DQUOT|ACCES|PERM|ROFS|IO|ISDIR)$/;
/** a download that brings nothing for this long is made again; and how long before that */
const STALL_MS = 60_000, RETRY_MS = 2000;

/** a >= b, as dotted versions (missing parts are 0) */
export function atLeast(a: string, b: string): boolean {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return true;
}

/** How long a program may take to answer: on a busy machine the same answer comes, only later, so a slow one is never
 *  taken for one that isn't there, or isn't signed in. Its version is asked again, once, before it's given up. */
const LIMITS_MS = 30_000, STATUS_MS = 180_000, VERSION_MS = [60_000, 300_000];
/** a program's output, or null if it couldn't run or took too long */
function run(argv: string[], env?: Record<string, string>, timeout = STATUS_MS): { code: number | null; out: string; err: string } | null {
  try {
    const r = Bun.spawnSync(argv, { stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env }, timeout });
    return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
  } catch { return null; }
}
/** The same, without holding up the host; late: it took too long. (a machine with no room for another process: tried again) */
async function runAsync(argv: string[], env?: Record<string, string>, timeout = STATUS_MS): Promise<{ code: number | null; out: string; err: string; late?: true } | null> {
  for (let tries = 0, t0 = Date.now(); ; tries++) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const p = Bun.spawn(argv, { stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env } });
      const late = new Promise<{ code: null; out: string; err: string; late: true }>((r) => { timer = setTimeout(() => { try { p.kill(9); } catch {} r({ code: null, out: "", err: "", late: true }); }, timeout); });
      const said = (async () => { const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]); return { code: await p.exited, out, err }; })();
      return await Promise.race([said, late]);
    } catch (e) {
      if (!isBusy(e) || Date.now() - t0 > BUSY_FOR_MS) return null;
      await new Promise((r) => setTimeout(r, busyWait(tries)));
    } finally { clearTimeout(timer); }
  }
}

/** The last lines a program needs to be told on its input, and no more. */
async function runWith(argv: string[], input: string, env: Record<string, string | undefined>, cwd: string, timeout: number): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const p = Bun.spawn(argv, { cwd, stdin: new TextEncoder().encode(input), stdout: "pipe", stderr: "ignore", env });
    timer = setTimeout(() => { try { p.kill(9); } catch {} }, timeout);
    const out = await new Response(p.stdout).text();
    return (await p.exited) === 0 ? out : null;
  } catch { return null; } finally { clearTimeout(timer); }
}

/** What a program's status command says: signed in or not, and who as, in words made here and never the program's line as
 *  it is: Claude Code's email and plan, when they look like ones; for Codex, "ChatGPT" or "an API key" (its own line for
 *  a key, "API key configured - sk-proj-***ab123", has the key's end in it). */
export function readStatus(k: AgentKind, out: string, err: string): SignInStatus {
  if (k === "claude") {
    let j: any = null;
    try { j = JSON.parse(out); } catch {}
    const signedIn = j ? j.loggedIn === true : /"loggedIn"\s*:\s*true/.test(out);
    const who = j ? [j.email ?? j.account?.email, j.subscriptionType ?? j.plan ?? j.orgName].filter((x) => typeof x === "string" && WHO_RE.test(x)).join(", ") : "";
    // (the address, and the organization the plan is of; not the plan, which changes with the person staying)
    const mark = j ? [j.email ?? j.account?.email, j.orgId ?? j.orgName].map((x) => (typeof x === "string" ? x : "")) : [];
    return { signedIn, ...(signedIn && who ? { who } : {}), ...(signedIn && byPiece(j) ? { paid: true as const } : {}), ...(signedIn && mark[0] ? { mark: createHash("sha256").update(`${k}\0${mark.join("\n")}`).digest("hex").slice(0, 32), ...(mark[1] ? { whole: true as const } : {}) } : {}) };
  }
  const all = out + err;
  const byKey = /^\s*API key configured\b/im.test(all) || /logged in using an API key/i.test(all);
  const signedIn = (byKey || /logged in/i.test(all)) && !/not logged in/i.test(all);
  return { signedIn, ...(signedIn && byKey ? { who: "an API key", paid: true as const } : signedIn && /logged in using ChatGPT/i.test(all) ? { who: "ChatGPT" } : {}) };
}
/** Whether Claude Code says that it's paid by the piece: with a key, through another company, or by a console account without a plan. */
const byPiece = (j: any) => !!j && (j.authMethod === "api_key" || (typeof j.apiKeySource === "string" && j.apiKeySource !== "" && j.apiKeySource !== "none") || (typeof j.apiProvider === "string" && j.apiProvider !== "firstParty") || (!j.subscriptionType && typeof j.email === "string" && j.authMethod !== "oauth_token"));
/** An email address, or a plan's name: short, one line, nothing that could be a key. */
const WHO_RE = /^(?!sk-)[\p{L}\p{N}][\p{L}\p{N} ._+'@-]{0,79}$/u;
/** Whether the program said, plainly, that it's signed out (an answer that can't be read doesn't). */
/** Claude Code's own ways to sign in, each an option of its `auth login`: a Claude subscription (what it does by itself), an account of
 *  Anthropic's Console, paid by use, or an organization's sign-in. Codex has one here. */
export const SIGN_IN_WAYS = ["claudeai", "console", "sso"] as const;
export type SignInWay = (typeof SIGN_IN_WAYS)[number];
const saysSignedOut = (k: AgentKind, r: { out: string; err: string }) => (k === "claude" ? /"loggedIn"\s*:\s*false/.test(r.out) : /not logged in/i.test(r.out + r.err));

export type ProgramsOptions = {
  /** the host's folder: its copies go in <dir>/agents/ */
  dir: string;
  log: (s: string) => void;
  /** programs given when the host started (SB_CLAUDE, SB_CODEX) */
  given?: Partial<Record<AgentKind, string>>;
  /** the pins (default: pins.json); tests give a stand-in registry's */
  pins?: Pins;
  /** this computer's platform, as the pins name it (default: process.platform-process.arch) */
  platform?: string;
  /** a program on the PATH (default: Bun.which) */
  which?: (name: string) => string | null;
  /** a program was installed, whoever waits for it (nobody may, any more) */
  installed?: (k: AgentKind) => void;
  /** shorter times (tests) */
  stallMs?: number; /** how long Claude Code may take to say how much is used (default: half a minute) */ limitsMs?: number; retryMs?: number; versionMs?: number[];
};

export function agentPrograms(o: ProgramsOptions) {
  const pins = o.pins ?? (PINS as Pins);
  const platform = o.platform ?? `${process.platform}-${process.arch}`;
  const which = o.which ?? ((n: string) => Bun.which(n));
  const root = join(o.dir, "agents");
  const found = new Map<AgentKind, Found>();
  const signedIn = new Map<string, { at: number; ok: boolean }>();
  const installing = new Map<AgentKind, Installing>(), finding = new Map<AgentKind, Promise<Found | null>>();
  const ending = new AbortController();
  const pinFor = (k: AgentKind) => pins[k]?.platforms?.[platform];
  const hostDir = (k: AgentKind) => join(root, `${k}-${pins[k].version}`);
  const versionIn = (out?: string) => /(\d+\.\d+\.\d+)/.exec(out ?? "")?.[1] ?? null;
  const versionOf = (bin: string) => versionIn(run([bin, "--version"], undefined, 15_000)?.out);
  const cacheKey = (k: AgentKind, env: Record<string, string>) => `${k}|${JSON.stringify(env)}`;

  /** The person's yes to `k`'s first installation here (they saw its size): kept till it's here, over a restart too. */
  const yes = new Set<AgentKind>(), yesFile = (k: AgentKind) => join(root, `${k}.yes`);
  /** What's known without running anything: the program, or one on the PATH whose version must be asked, or none. */
  function look(k: AgentKind): { f: Found } | { onPath: string } | null {
    const have = found.get(k);
    if (have && (have.how === "given" || existsSync(have.bin))) return { f: have };
    const p = pinFor(k);
    if (o.given?.[k]) return { f: { bin: o.given[k]!, version: "", how: "given", pathDirs: [] } };
    if (p && existsSync(join(hostDir(k), p.bin))) return { f: { bin: join(hostDir(k), p.bin), version: pins[k].version, how: "host", pathDirs: p.path ? [join(hostDir(k), p.path)] : [] } };
    const onPath = which(k);
    // (on Windows, only a real program: an npm .cmd or .ps1 shim can't be started without a shell)
    return onPath && !(process.platform === "win32" && !/\.exe$/i.test(onPath)) ? { onPath } : null;
  }
  const fit = (k: AgentKind, r: ReturnType<typeof look>, v: string | null): Found | null => {
    const f: Found | null = !r ? null : "f" in r ? r.f : v && atLeast(v, MIN_VERSION[k]) ? { bin: r.onPath, version: v, how: "path", pathDirs: [] } : null;
    // (here now: what the person said yes to is done, and installing it once more would need another)
    if (f) { found.set(k, f); if (yes.has(k) || existsSync(yesFile(k))) { yes.delete(k); try { rmSync(yesFile(k), { force: true }); } catch {} } }
    return f;
  };
  /** The program to run for `k`, if that's known without running anything. */
  function known(k: AgentKind): Found | null { const r = look(k); return r && "f" in r ? fit(k, r, null) : null; }
  /** The program to run for `k`, if there is one fit to use now. (One on the PATH is asked its version here and now: what
   *  the host does while it serves asks findAsync first.) */
  function find(k: AgentKind): Found | null { const r = look(k); return fit(k, r, r && "onPath" in r ? versionOf(r.onPath) : null); }
  /** The same, without holding up the host while a program on the PATH says its version (asked once at a time). */
  function findAsync(k: AgentKind): Promise<Found | null> {
    const r = look(k);
    if (!r || "f" in r) return Promise.resolve(fit(k, r, null));
    const p = finding.get(k) ?? (async () => {
      let x: Awaited<ReturnType<typeof runAsync>> = null;
      for (const ms of o.versionMs ?? VERSION_MS) {
        x = await runAsync([r.onPath, "--version"], undefined, ms);
        if (!x?.late) break;
        o.log(`[agents] ${NAMES[k]} took more than ${Math.round(ms / 1000)} s to say its version`);
      }
      return fit(k, look(k) ?? r, versionIn(x?.out));
    })().finally(() => finding.delete(k));
    finding.set(k, p);
    return p;
  }

  /** The person says yes to installing `k` (nothing to say yes to where it's here already). */
  function allow(k: AgentKind) {
    if (known(k)) return;
    yes.add(k);
    try { mkdirSync(root, { recursive: true, mode: 0o700 }); writeFileSync(yesFile(k), "", { mode: 0o600 }); } catch (e) { o.log(`[agents] that ${NAMES[k]} may be installed isn't kept: ${(e as Error).message}`); }
  }
  /** Whether `k` may be downloaded without asking: the person said so, or an older version of it is
   *  here. (A download that broke off is no yes: an older host began one by itself. None for this computer: there's nothing
   *  to ask, and install says that.) */
  function allowed(k: AgentKind): boolean {
    if (!pinFor(k) || yes.has(k) || installing.has(k)) return true;
    try { return readdirSync(root).some((n) => n === `${k}.yes` || n.startsWith(`${k}-`)); } catch { return false; }
  }
  /** How many bytes installing it downloads, if that's known. */
  const size = (k: AgentKind) => pinFor(k)?.size;

  /** Install the pinned version of `k` (one install at a time per kind). `on` hears how far it is: at once, for one that
   *  joins an install under way too, then as it goes on. What came of a download that broke off is kept, so the next try
   *  (after a restart too) asks for the rest only. */
  function install(k: AgentKind, on?: (p: Progress) => void): Promise<void> {
    const running = installing.get(k);
    if (running) { if (on) { running.on.add(on); on(running.at); } return running.job; }
    const p = pinFor(k), me: Installing = { job: null as unknown as Promise<void>, on: new Set(on ? [on] : []), at: { step: "download", got: 0, total: p?.size ?? 0 } };
    const say = (at: Progress) => { me.at = at; for (const f of me.on) try { f(at); } catch {} };
    me.job = (async () => {
      if (!p) throw new InstallError(`there's no ${NAMES[k]} for ${platform} that Sagebrush knows`, `there's none for this kind of computer (${platform})`);
      say(me.at);
      let tmp: string | null = null;
      const part = join(root, `.${k}-${pins[k].version}.tgz.part`);
      try {
        mkdirSync(root, { recursive: true, mode: 0o700 });
        // (what an install that was cut off left, of this program: never needed again, but for this version's download)
        for (const n of readdirSync(root)) if (join(root, n) !== part && (n.startsWith(`.install-${k}-`) || n.startsWith(`.${k}-`) && n.endsWith(".tgz.part"))) rmSync(join(root, n), { recursive: true, force: true });
        o.log(`[agents] installing ${NAMES[k]} ${pins[k].version}${p.size ? ` (${(p.size / 1e6).toFixed(0)} MB)` : ""}`);
        await download(p, part, (got, total) => say({ step: "download", got, total }));
        say({ step: "unpack", got: me.at.total, total: me.at.total });
        // (checked as it is on the disk, all of it, whatever parts it came in, before anything reads it)
        const hash = createHash("sha512");
        for await (const c of createReadStream(part)) hash.update(c as Uint8Array);
        if (`sha512-${hash.digest("base64")}` !== p.integrity) throw new InstallError("what was downloaded doesn't match the pinned sha512: not installed", DAMAGED, true);
        tmp = join(root, `.install-${k}-${process.pid}-${Date.now()}`);
        mkdirSync(tmp, { recursive: true, mode: 0o700 });
        const r = await runAsync(["tar", "-xzf", part, "-C", tmp], undefined, 600_000);
        if (!r || r.code !== 0) throw new InstallError(`tar couldn't unpack it: ${(r?.err ?? "").slice(0, 200)}`, /no space|quota/i.test(r?.err ?? "") ? FULL : "it couldn't be unpacked");
        if (!existsSync(join(tmp, p.bin))) throw new InstallError(`the package has no ${p.bin}`, DAMAGED, true);
        rmSync(hostDir(k), { recursive: true, force: true });
        renameSync(tmp, hostDir(k));
        rmSync(part, { force: true });
        found.delete(k);
        yes.delete(k); rmSync(yesFile(k), { force: true });
        o.log(`[agents] installed ${NAMES[k]} ${pins[k].version} in ${hostDir(k)}`);
      } catch (e) {
        if (tmp) rmSync(tmp, { recursive: true, force: true });
        if (e instanceof InstallError && e.bad) rmSync(part, { force: true });
        o.log(`[agents] ${NAMES[k]} wasn't installed: ${(e as Error).message}`);
        throw e instanceof InstallError ? e : new InstallError((e as Error).message, /^E(NOSPC|DQUOT)$/.test((e as NodeJS.ErrnoException).code ?? "") ? FULL : "Sagebrush couldn't write it");
      }
    })();
    installing.set(k, me);
    void me.job.finally(() => installing.delete(k)).then(() => o.installed?.(k)).catch(() => {});
    return me.job;
  }

  /** `p`'s tarball into `part`, going on from what's there already. A connection that breaks, or gives nothing for a while,
   *  is made again; three in a row that bring nothing end it. */
  async function download(p: Pinned, part: string, say: (got: number, total: number) => void) {
    let got = existsSync(part) ? statSync(part).size : 0, total = p.size ?? 0, best = got;
    for (let idle = 0; ;) {
      const from = got, stop = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined, fd: number | null = null;
      const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), o.stallMs ?? STALL_MS); };
      try {
        if (p.size && got === p.size) return;
        if (p.size && got > p.size) throw new InstallError("the download is bigger than the pinned package: not installed", DAMAGED, true);
        alive();
        const res = await fetch(p.tarball, { signal: AbortSignal.any([stop.signal, ending.signal]), headers: { "accept-encoding": "identity", ...(got ? { range: `bytes=${got}-` } : {}) } });
        // (416: the registry has no more than what's here, so what's here isn't right: from the start)
        if (res.status === 416) { rmSync(part, { force: true }); got = 0; throw new Error("the registry has no such range"); }
        // (busy, or broken for a moment, is worth another try; an answer about the package itself isn't)
        if (!res.ok || !res.body) { const m = `the registry answered ${res.status}`; throw res.status >= 500 || res.status === 429 ? new Error(m) : new InstallError(m, m); }
        const on = res.status === 206 && new RegExp(`^bytes ${got}-`).test(res.headers.get("content-range") ?? "");
        if (!on) got = 0;
        if (res.status === 206 && !on) throw new Error("the registry sent another part");
        if (!p.size) { const n = Number(res.headers.get("content-length") ?? 0); total = n ? got + n : 0; }
        fd = openSync(part, on ? "a" : "w", 0o600);
        say(got, total);
        for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) {
          alive();
          // (the pin's size is the tarball's exact size: a byte more is refused while it's still coming, before it fills the disk)
          if (p.size && got + c.length > p.size) throw new InstallError("the download is bigger than the pinned package: not installed", DAMAGED, true);
          for (let at = 0; at < c.length;) at += writeSync(fd, c, at);
          got += c.length;
          say(got, total);
        }
        if (p.size && got !== p.size) {
          // (all of its answer came, and it's short: not the package; else the connection ended before its answer did)
          if (got - (on ? from : 0) < Number(res.headers.get("content-length") ?? 0)) throw new Error("the connection ended early");
          throw new InstallError("the download isn't the pinned package's size: not installed", DAMAGED, true);
        }
        return;
      } catch (e) {
        if (ending.signal.aborted) throw new InstallError("Sagebrush stopped", "Sagebrush stopped");
        if (e instanceof InstallError || DISK.test((e as NodeJS.ErrnoException).code ?? "")) throw e;
        idle = got > best ? 0 : idle + 1; best = Math.max(best, got);
        o.log(`[agents] the download broke off at ${(got / 1e6).toFixed(0)} MB: ${stop.signal.aborted ? "nothing came for a while" : (e as Error).message}`);
        if (idle >= 3) throw new InstallError(`the download broke off: ${(e as Error).message}`, got ? "the download broke off" : "Sagebrush can't reach the download");
      } finally { clearTimeout(timer); stop.abort(); if (fd !== null) try { closeSync(fd); } catch {} }
      await new Promise((r) => setTimeout(r, (o.retryMs ?? RETRY_MS) * (idle + 1)));
    }
  }

  const statusArgv = (k: AgentKind, bin: string) => (k === "claude" ? [bin, "auth", "status"] : [bin, "login", "status"]);

  /** Signed in or not for this account (its own config folder in `env`, or the default), and who as. */
  function status(k: AgentKind, env: Record<string, string> = {}): SignInStatus {
    const f = find(k);
    if (!f) return { signedIn: false };
    if (f.how === "given") return { signedIn: true };
    const r = run(statusArgv(k, f.bin), env);
    const st = r ? readStatus(k, r.out, r.err) : { signedIn: false };
    signedIn.set(cacheKey(k, env), { at: Date.now(), ok: st.signedIn });
    return st;
  }
  /** The same, without holding up the host while the program answers (for checks the host makes by itself). */
  async function statusAsync(k: AgentKind, env: Record<string, string> = {}): Promise<SignInStatus> {
    const f = await findAsync(k);
    if (!f) return { signedIn: false, unknown: true };
    if (f.how === "given") return { signedIn: true };
    const r = await runAsync(statusArgv(k, f.bin), env);
    const st: SignInStatus = r ? readStatus(k, r.out, r.err) : { signedIn: false };
    if (!st.signedIn && !(r && saysSignedOut(k, r))) return { signedIn: false, unknown: true };
    signedIn.set(cacheKey(k, env), { at: Date.now(), ok: st.signedIn });
    return st;
  }
  /** How much of this Claude subscription is used, as Claude Code says it without a turn (its answer to get_usage: the
   *  `rate_limits` of it, as they come), or null: not known. It reads no settings, hooks or tool servers for that, keeps no
   *  session, and runs in an empty folder. Anthropic's SDK has this question as an experimental one, and no page of theirs
   *  tells of it: it may change, or go. */
  async function limitsAsync(env: Record<string, string> = {}): Promise<Record<string, unknown> | null> {
    const f = await findAsync("claude");
    if (!f || f.how === "given") return null;
    // (with a key that pays for each request, another service, or one sign-in for all in the environment, the answer isn't
    //  about this subscription)
    const all = { ...agentEnv(), ...env, DISABLE_AUTOUPDATER: "1" };
    if (Object.entries(all).some(([k, v]) => v && /^(ANTHROPIC_(API_KEY|AUTH_TOKEN|BASE_URL)|CLAUDE_CODE_(USE_\w+|OAUTH_TOKEN))$/.test(k))) return null;
    const empty = join(o.dir, "state", "empty");
    try { mkdirSync(empty, { recursive: true, mode: 0o700 }); if (readdirSync(empty).length) return null; } catch { return null; }
    const out = await runWith([f.bin, "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--no-session-persistence", "--strict-mcp-config", "--setting-sources", ""],
      JSON.stringify({ type: "control_request", request_id: "limits", request: { subtype: "get_usage", skip_behaviors: true } }) + "\n", all, empty, o.limitsMs ?? LIMITS_MS);
    for (const l of out?.split("\n") ?? []) try {
      const m = JSON.parse(l);
      if (m?.type === "control_response" && m.response?.request_id === "limits") { const r = m.response.response?.rate_limits; return r && typeof r === "object" ? r : null; }
    } catch {}
    return null;
  }
  /** Whether `k` is signed in, cached: a yes for 10 minutes, a no for 5 seconds (so signing in shows at once). */
  function isSignedIn(k: AgentKind, env: Record<string, string> = {}, fresh = false): boolean {
    const f = find(k);
    if (!f) return false;
    if (f.how === "given") return true;
    const c = signedIn.get(cacheKey(k, env));
    if (!fresh && c && Date.now() - c.at < (c.ok ? 10 * 60_000 : 5_000)) return c.ok;
    return status(k, env).signedIn;
  }
  /** Sign out, for this account: the program's own sign-out. */
  function signOut(k: AgentKind, env: Record<string, string> = {}): boolean {
    const f = find(k);
    if (!f || f.how === "given") return false;
    const r = run(k === "claude" ? [f.bin, "auth", "logout"] : [f.bin, "logout"], env, 30_000);
    signedIn.delete(cacheKey(k, env));
    return r?.code === 0;
  }
  /** The same, without holding up the host. True only when the program signed out, or says it is signed out. */
  async function signOutAsync(k: AgentKind, env: Record<string, string> = {}): Promise<boolean> {
    const f = await findAsync(k);
    if (!f || f.how === "given") return false;
    const r = await runAsync(k === "claude" ? [f.bin, "auth", "logout"] : [f.bin, "logout"], env);
    signedIn.delete(cacheKey(k, env));
    if (r?.code === 0) return true;
    const st = await runAsync(statusArgv(k, f.bin), env);
    return !!st && saysSignedOut(k, st);
  }
  /** The sign-in program, as a terminal on the host runs it. */
  const signInCommand = (k: AgentKind, way?: SignInWay) => { const f = find(k); return f ? (k === "claude" ? [f.bin, "auth", "login", `--${way ?? "claudeai"}`] : [f.bin, "login", "--device-auth"]) : null; };
  const pinned = (k: AgentKind) => ({ version: pins[k].version, size: pinFor(k)?.size ?? 0 });
  /** Where the host's own copy of `k` is (or goes), or null if there's no pinned build for this platform. */
  const hostCopy = (k: AgentKind) => { const p = pinFor(k); return p ? join(hostDir(k), p.bin) : null; };
  /** Forget what was found for `k` (it was removed, or replaced). */
  const forget = (k: AgentKind) => { found.delete(k); for (const key of [...signedIn.keys()]) if (key.startsWith(k + "|")) signedIn.delete(key); };
  /** The host stops: so does a download, what came of it kept for the next start. */
  const stop = () => ending.abort();
  return { known, find, findAsync, install, allow, allowed, size, stop, status, statusAsync, limitsAsync, isSignedIn, signOut, signOutAsync, signInCommand, pinned, hostCopy, forget };
}
export type AgentPrograms = ReturnType<typeof agentPrograms>;
