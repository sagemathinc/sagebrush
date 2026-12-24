// The agents' own command-line programs (Claude Code, Codex), found or installed by the host, so the person never needs
// a terminal of their own. Which program a conversation runs, in order:
//   - one given when the host starts (`given`, from SB_CLAUDE / SB_CODEX): used as it is, nothing checked;
//   - else the host's own copy, <dir>/agents/<kind>-<version>/, if it installed one;
//   - else one on the PATH, if its version is at least the oldest this host works with (`<program> --version`);
//   - else none yet: the pinned, tested version is installed on first use (install()): its platform's npm package,
//     fetched from the registry (no npm needed), its sha512 checked against the pin (pins.json) before anything is
//     unpacked, unpacked with tar into the host's own folder (never system-wide), and moved into place whole.
// Nothing of theirs ships with Sagebrush. Then whether it's signed in (`claude auth status`, `codex login status`), for
// the account a turn uses; signing in is the person's, in a terminal on the host the page opens with the sign-in
// started (signInCommand).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import PINS from "./pins.json";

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
export type Pin = { version: string; platforms: Record<string, { tarball: string; integrity: string; bin: string; path?: string; size?: number; unpacked?: number }> };
export type Pins = Record<AgentKind, Pin>;
export type Found = { bin: string; version: string; how: "given" | "host" | "path"; /** folders its helpers are in, for its PATH */ pathDirs: string[] };
/** `unknown`: the program didn't say (it failed, or took too long): neither signed in nor out. */
export type SignInStatus = { signedIn: boolean; who?: string; unknown?: true };

/** a >= b, as dotted versions (missing parts are 0) */
export function atLeast(a: string, b: string): boolean {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return true;
}

const STATUS_MS = 20_000;
/** a program's output, or null if it couldn't run or took too long */
function run(argv: string[], env?: Record<string, string>, timeout = STATUS_MS): { code: number | null; out: string; err: string } | null {
  try {
    const r = Bun.spawnSync(argv, { stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env }, timeout });
    return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
  } catch { return null; }
}
async function runAsync(argv: string[], env?: Record<string, string>, timeout = STATUS_MS) {
  try {
    const p = Bun.spawn(argv, { stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env } });
    const timer = setTimeout(() => { try { p.kill(9); } catch {} }, timeout);
    const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
    clearTimeout(timer);
    return { code: await p.exited, out, err };
  } catch { return null; }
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
    return { signedIn, ...(signedIn && who ? { who } : {}) };
  }
  const all = out + err;
  const byKey = /^\s*API key configured\b/im.test(all) || /logged in using an API key/i.test(all);
  const signedIn = (byKey || /logged in/i.test(all)) && !/not logged in/i.test(all);
  return { signedIn, ...(signedIn && byKey ? { who: "an API key" } : signedIn && /logged in using ChatGPT/i.test(all) ? { who: "ChatGPT" } : {}) };
}
/** An email address, or a plan's name: short, one line, nothing that could be a key. */
const WHO_RE = /^(?!sk-)[\p{L}\p{N}][\p{L}\p{N} ._+'@-]{0,79}$/u;
/** Whether the program said, plainly, that it's signed out (an answer that can't be read doesn't). */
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
};

export function agentPrograms(o: ProgramsOptions) {
  const pins = o.pins ?? (PINS as Pins);
  const platform = o.platform ?? `${process.platform}-${process.arch}`;
  const which = o.which ?? ((n: string) => Bun.which(n));
  const root = join(o.dir, "agents");
  const found = new Map<AgentKind, Found>();
  const signedIn = new Map<string, { at: number; ok: boolean }>();
  const installing = new Map<AgentKind, Promise<void>>(), finding = new Map<AgentKind, Promise<Found | null>>();
  const pinFor = (k: AgentKind) => pins[k]?.platforms?.[platform];
  const hostDir = (k: AgentKind) => join(root, `${k}-${pins[k].version}`);
  const versionIn = (out?: string) => /(\d+\.\d+\.\d+)/.exec(out ?? "")?.[1] ?? null;
  const versionOf = (bin: string) => versionIn(run([bin, "--version"], undefined, 15_000)?.out);
  const cacheKey = (k: AgentKind, env: Record<string, string>) => `${k}|${JSON.stringify(env)}`;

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
    if (f) found.set(k, f);
    return f;
  };
  /** The program to run for `k`, if there is one fit to use now. */
  function find(k: AgentKind): Found | null { const r = look(k); return fit(k, r, r && "onPath" in r ? versionOf(r.onPath) : null); }
  /** The same, without holding up the host while a program on the PATH says its version (asked once at a time). */
  function findAsync(k: AgentKind): Promise<Found | null> {
    const r = look(k);
    if (!r || "f" in r) return Promise.resolve(fit(k, r, null));
    const p = finding.get(k) ?? runAsync([r.onPath, "--version"], undefined, 15_000).then((x) => fit(k, look(k) ?? r, versionIn(x?.out))).finally(() => finding.delete(k));
    finding.set(k, p);
    return p;
  }

  /** Install the pinned version of `k` (one install at a time per kind); `progress` gets a line now and then. */
  function install(k: AgentKind, progress: (line: string) => void = () => {}): Promise<void> {
    const running = installing.get(k);
    if (running) return running;
    const job = (async () => {
      const p = pinFor(k);
      if (!p) throw new Error(`there's no ${NAMES[k]} for ${platform} that this host knows`);
      mkdirSync(root, { recursive: true, mode: 0o700 });
      const tmp = join(root, `.install-${k}-${process.pid}-${Date.now()}`);
      mkdirSync(tmp, { recursive: true, mode: 0o700 });
      try {
        const res = await fetch(p.tarball);
        if (!res.ok || !res.body) throw new Error(`the registry answered ${res.status}`);
        const total = Number(res.headers.get("content-length") ?? 0);
        const hash = createHash("sha512"), parts: Uint8Array[] = [];
        let got = 0, said = 0;
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          parts.push(chunk); hash.update(chunk); got += chunk.length;
          // (the pin's size is the tarball's exact size: a byte more is refused while it's still coming, before it fills the disk)
          if (p.size && got > p.size) throw new Error("the download is bigger than the pinned package: not installed");
          if (total && got / total >= said + 0.25) { said = Math.floor((got / total) * 4) / 4; progress(`${Math.round(said * 100)}% of ${(total / 1e6).toFixed(0)} MB`); }
        }
        if (p.size && got !== p.size) throw new Error("the download isn't the pinned package's size: not installed");
        if (`sha512-${hash.digest("base64")}` !== p.integrity) throw new Error("what was downloaded doesn't match the pinned sha512: not installed");
        const tgz = join(tmp, "package.tgz");
        writeFileSync(tgz, Buffer.concat(parts), { mode: 0o600 });
        const r = run(["tar", "-xzf", tgz, "-C", tmp], undefined, 300_000);
        if (!r || r.code !== 0) throw new Error(`tar couldn't unpack it: ${(r?.err ?? "").slice(0, 200)}`);
        rmSync(tgz);
        if (!existsSync(join(tmp, p.bin))) throw new Error(`the package has no ${p.bin}`);
        rmSync(hostDir(k), { recursive: true, force: true });
        renameSync(tmp, hostDir(k));
        found.delete(k);
        o.log(`[agents] installed ${NAMES[k]} ${pins[k].version} in ${hostDir(k)}`);
      } catch (e) { rmSync(tmp, { recursive: true, force: true }); throw e; }
    })();
    installing.set(k, job);
    void job.finally(() => installing.delete(k)).catch(() => {});
    return job;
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
    const r = await runAsync(k === "claude" ? [f.bin, "auth", "logout"] : [f.bin, "logout"], env, 30_000);
    signedIn.delete(cacheKey(k, env));
    if (r?.code === 0) return true;
    const st = await runAsync(statusArgv(k, f.bin), env);
    return !!st && saysSignedOut(k, st);
  }
  /** The sign-in program, as a terminal on the host runs it. */
  const signInCommand = (k: AgentKind) => { const f = find(k); return f ? (k === "claude" ? [f.bin, "auth", "login", "--claudeai"] : [f.bin, "login", "--device-auth"]) : null; };
  const pinned = (k: AgentKind) => ({ version: pins[k].version, size: pinFor(k)?.size ?? 0 });
  /** Where the host's own copy of `k` is (or goes), or null if there's no pinned build for this platform. */
  const hostCopy = (k: AgentKind) => { const p = pinFor(k); return p ? join(hostDir(k), p.bin) : null; };
  /** Forget what was found for `k` (it was removed, or replaced). */
  const forget = (k: AgentKind) => { found.delete(k); for (const key of [...signedIn.keys()]) if (key.startsWith(k + "|")) signedIn.delete(key); };
  return { find, findAsync, install, status, statusAsync, isSignedIn, signOut, signOutAsync, signInCommand, pinned, hostCopy, forget };
}
export type AgentPrograms = ReturnType<typeof agentPrograms>;
