// The host as a service of this user (systemd --user on Linux, a LaunchAgent on macOS), and its upgrades from the
// command line. Nothing here needs root: everything goes in the user's own folders.
//   sagebrush-host install [--dir D] [--name N] [--update-url URL] [--channel dev|stable] [--no-start]
//                          [--now] [--wait SECONDS] [--allow-downgrade] [--new-path]
//                          [host options: --relay URL, --site URL, --origin O..., --port P, --work W, --name-host N, --direct on|local|off]
//       This executable copied to <dir>/versions/<version>/sagebrush-host, <dir>/bin/current pointing at it, <dir>/bin/start
//       (what the service runs: starter.ts, which starts bin/current and goes back from a new one that fails), the update
//       URL, the release channel (install.sh gives the one its signed manifest names; only an install changes it) and the
//       service's options kept in <dir>/config.json, a relay sign-in token (SB_RELAY_TOKEN, if set) kept in
//       <dir>/state/relay-token (0600; never in the unit, which other processes can read), the unit (or plist) written,
//       and the service started: it says so only once the host itself answers, and then prints a pairing link.
//       Again over an installed host: the options it had stay unless given again (an empty one, --relay=, drops it), and
//       the running host restarts as for an upgrade (admin.ts): its turns end first (--now stops them), it takes the new
//       version and options, and a version that doesn't come up is rolled back. Nothing changed: not restarted.
//       Everything that can be is checked before anything changes: the folder, the final options (by the host's own
//       parser), the port (listened on for a moment), the work folder, an older version (refused without
//       --allow-downgrade). If the host then doesn't come up as asked, the unit, the config, the token and the version
//       from before are put back, and started. One install at a time on a folder (state/install.lock).
//   sagebrush-host pair [--dir D]                      a new pairing link from the running host (the one before it dies);
//       a host whose service is just starting is waited for, for up to 20 seconds
//   sagebrush-host uninstall [--dir D] [--name N]     the service stopped and removed (it names the files that stay)
//   sagebrush-host upgrade [--now] [--cancel] [--status] [--check] [--dir D]
//       The running host (through its admin endpoint: admin.ts) installs the version it downloaded: it drains, switches
//       bin/current, and exits for the service to start the new one.
//   sagebrush-host rollback [--now] [--dir D]          the same, to bin/previous (with no host running: the links only)
//   sagebrush-host adopt [--dir D] [--if-newer]
//       This executable copied in and made current, with no service: for a supervisor of its own (the Docker image's
//       entrypoint, which runs bin/start again whenever it exits with RESTART_CODE).
// The unit and plist are made by pure functions (systemdUnit, launchdPlist), tested on their own.
import { sizes, sizeWords } from "../agents/older-copies.ts";
import { createHash, randomBytes } from "node:crypto";
import { accessSync, chmodSync, constants, copyFileSync, existsSync, linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { keptPort, portFile, portHelp, portTaken, portWhy } from "../link/port.ts";
import { channelOf, originOf, runOptions, siteNotAllowed } from "../options.ts";
import { OWN_FOLDER } from "../agents/folder.ts";
import { readState, writeFileAtomic, writeState, type StateFormat } from "../state-file.ts";
import { DELEGATED_ENV } from "../share.ts";
import { SERVICE_ENV } from "./admin.ts";
import { awayFrom, command, inContainer, lines, lingerText, lingering, linkText, noBusText, relayOffText, noUserBus, shellWord, userName } from "./advice.ts";
import { adminCall, beforeBoot, oldHost, plain, type HostStatus } from "./ask.ts";
import { folderProblem, isHostFolder, LOCK_TEXT, lockText, ownEntries } from "./own.ts";
import { DEFAULT_CHANNEL, isChannel, type Channel } from "./key.ts";
import { STARTER_ENV, placeStarter, startIsTheirs } from "./starter.ts";
import { askToken } from "./token.ts";
import { beginTrial, compareVersions, defaultDir, DOWNLOAD_MS, exeOf, forgetStarts, isInstalled, layout, linkVersion, restoreOlder, switchTo } from "./upgrade.ts";
import { VERSION } from "./version.ts";

export const DEFAULT_NAME = "sagebrush-host";
export const NAME_RE = /^[A-Za-z0-9_.@-]{1,60}$/;
/** What the installing shell had that the host needs under the service too (its PATH, for claude, codex, gh). Never a
 *  secret: a unit file is readable by other processes of the user, and is often backed up. */
export const PASS_ENV = ["PATH", "SB_CLAUDE", "SB_CODEX", "LANG"];
export const launchdLabel = (name: string) => (name === DEFAULT_NAME ? "space.sagebrush.host" : `space.sagebrush.host.${name}`);
/** The system this runs on: a test's stand-in (pretend) for a Mac's launchd on another system. */
let platform: string = process.platform;
export const pretend = (p: string) => { platform = p; };
export const relayTokenFile = (dir: string) => join(dir, "state", "relay-token");

// ---- systemd: a word of ExecStart= in double quotes when it needs them (\ and " escaped), % as %% (specifiers) always,
//      and $ as $$ (variables) in an argument; the executable's own path isn't expanded, so its $ stays as it is (a $$
//      there would name another file). A line break can't be in one.
export function systemdQuote(s: string, executable = false): string {
  if (/[\n\r\0]/.test(s)) throw new Error(`a line break in ${JSON.stringify(s)}`);
  const t = executable ? s.replace(/%/g, "%%") : s.replace(/%/g, "%%").replace(/\$/g, "$$$$");
  return /^[A-Za-z0-9_\/.:,=@+-]+$/.test(t) ? t : `"${t.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}
const envLine = (k: string, v: string) => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) || /[\n\r\0]/.test(v)) throw new Error(`can't put ${k} in a unit`);
  return `Environment="${`${k}=${v}`.replace(/%/g, "%%").replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
};
export type ServiceSpec = { exec: string; args: string[]; env: Record<string, string>; dir: string; name: string; log?: string };
// (each unit and plist this installer writes names the host folder it's for, in a comment: a service it didn't write,
//  or another host's, is never overwritten or removed)
const markOf = (dir: string) => `sagebrush-host dir=${encodeURIComponent(dir).replace(/-/g, "%2D")}`;
/** The host folder a unit or plist was written for, or null: not one this installer wrote. */
export function serviceOwner(text: string): string | null {
  const m = /(?:^# |<!-- )sagebrush-host dir=([A-Za-z0-9%._~!*'()]+)(?: -->)?$/m.exec(text);
  try { return m ? decodeURIComponent(m[1]) : null; } catch { return null; }
}
/** The systemd user unit: the host by <dir>/bin/start, restarted whenever it ends (an upgrade's exit too), with no limit
 *  on restarts (a version that won't start is gone back from at its third: starter.ts). */
export function systemdUnit(s: ServiceSpec): string {
  const env = { ...s.env, [SERVICE_ENV]: "1" };
  return [
    `# ${markOf(s.dir)}`,
    "[Unit]",
    `Description=Sagebrush on ${s.dir.replace(/%/g, "%%")}`,
    "StartLimitIntervalSec=0",
    "",
    "[Service]",
    "Type=simple",
    `ExecStart=${[systemdQuote(s.exec, true), ...s.args.map((a) => systemdQuote(a))].join(" ")}`,
    "Restart=always",
    "RestartSec=2",
    "UMask=0077",
    // (its cgroup is the host's to divide, so its agents' programs can't starve it: share.ts. One of them ended because the
    //  memory was full isn't the host's end, as it is by default)
    "Delegate=yes",
    "OOMPolicy=continue",
    `Environment=${DELEGATED_ENV}=1`,
    ...Object.entries(env).map(([k, v]) => envLine(k, v)),
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ].join("\n");
}
/** The variables a unit or plist of this installer's gives its host (envLine's, or launchdPlist's, quoting undone). */
export function serviceEnv(text: string): Record<string, string> {
  const got: Record<string, string> = {};
  for (const m of text.matchAll(/^Environment="([A-Za-z_][A-Za-z0-9_]*)=((?:[^"\\]|\\.)*)"$/gm)) got[m[1]] = m[2].replace(/\\(.)/g, "$1").replace(/%%/g, "%");
  const un = (s: string) => s.replace(/&quot;/g, '"').replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&");
  const dict = /<key>EnvironmentVariables<\/key>\s*<dict>([\s\S]*?)<\/dict>/.exec(text)?.[1] ?? "";
  for (const m of dict.matchAll(/<key>([^<]*)<\/key>\s*<string>([^<]*)<\/string>/g)) got[un(m[1])] = un(m[2]);
  return got;
}
const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** The LaunchAgent: started at login and kept alive (an upgrade's exit too), its output in `log`. */
export function launchdPlist(s: ServiceSpec): string {
  const env = { ...s.env, [SERVICE_ENV]: "1" };
  const str = (v: string) => `<string>${xml(v)}</string>`;
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">`,
    `<!-- ${markOf(s.dir)} -->`,
    `<plist version="1.0">`,
    `<dict>`,
    `  <key>Label</key>${str(launchdLabel(s.name))}`,
    `  <key>ProgramArguments</key>`,
    `  <array>`,
    ...[s.exec, ...s.args].map((a) => `    ${str(a)}`),
    `  </array>`,
    `  <key>EnvironmentVariables</key>`,
    `  <dict>`,
    ...Object.entries(env).map(([k, v]) => `    <key>${xml(k)}</key>${str(v)}`),
    `  </dict>`,
    `  <key>RunAtLoad</key><true/>`,
    `  <key>KeepAlive</key><true/>`,
    `  <key>ThrottleInterval</key><integer>2</integer>`,
    `  <key>Umask</key><integer>63</integer>`,
    ...(s.log ? [`  <key>StandardOutPath</key>${str(s.log)}`, `  <key>StandardErrorPath</key>${str(s.log)}`] : []),
    `</dict>`,
    `</plist>`,
    ``,
  ].join("\n");
}
export const unitPath = (name: string, home = homedir()) => join(home, ".config", "systemd", "user", `${name}.service`);
export const plistPath = (name: string, home = homedir()) => join(home, "Library", "LaunchAgents", `${launchdLabel(name)}.plist`);

// ---- the command line
export function takeOpts(argv: string[], withValue: string[], flags: string[]) {
  const got: Record<string, string | true> = {}, multi: Record<string, string[]> = {}, rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], k = a.includes("=") ? a.slice(0, a.indexOf("=")) : a;
    if (withValue.includes(k)) {
      const v = a.includes("=") ? a.slice(k.length + 1) : argv[++i];
      if (v === undefined) throw new Error(`${k} needs a value`);
      got[k] = v;
      (multi[k] ??= []).push(v);
    } else if (flags.includes(a)) got[a] = true;
    else rest.push(a);
  }
  return { got, multi, rest };
}
/** A path the person gave, absolute: ~ is their home, and a relative one is from the folder they ran the command in
 *  (SB_CALLER_CWD, which install.sh sets: it runs this from a temporary folder of its own). */
export const expand = (p: string) => {
  const base = process.env.SB_CALLER_CWD && isAbsolute(process.env.SB_CALLER_CWD) ? process.env.SB_CALLER_CWD : process.cwd();
  return resolve(base, p.replace(/^~(?=$|\/)/, homedir()));
};
/** A folder as the file system knows it: its real path (each symlink followed), or, for one that isn't there yet, its
 *  nearest existing parent's real path with the rest as given. */
export function realFolder(p: string): string {
  const rest: string[] = [];
  for (let head = resolve(p); ; head = dirname(head)) {
    try { return join(realpathSync(head), ...rest); } catch {}
    if (dirname(head) === head) return resolve(p);
    rest.unshift(basename(head));
  }
}
/** Are a and b the same folder, however each is spelled (a symlink, a .., another case where the file system ignores
 *  case)? Both there: the same device and inode; otherwise their real paths (realFolder) the same. */
export function sameFolder(a: string, b: string): boolean {
  if (a === b) return true;
  try {
    const x = statSync(a, { bigint: true }), y = statSync(b, { bigint: true });
    return x.dev === y.dev && x.ino === y.ino;
  } catch {}
  return realFolder(a) === realFolder(b);
}
const run = (cmd: string[]) => {
  try { const r = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "pipe", env: process.env }); return { ok: r.exitCode === 0, out: (r.stdout.toString() + r.stderr.toString()).trim() }; }
  catch (e: any) { return { ok: false, out: e?.code === "ENOENT" ? `${cmd[0]} isn't installed here` : String(e?.message ?? e) }; }
};
// (config.json is a host state file (state-file.ts): one that isn't, or one a newer host wrote, is refused and left as
//  it is, never overwritten)
export type HostConfig = { update_url?: string; /** the release channel it follows; none: DEFAULT_CHANNEL */ channel?: Channel; service?: {
  name: string; args: string[]; installed: string; version: string;
  /** PASS_ENV's variables as they were given (never a secret), for an install again without them */
  env?: Record<string, string>;
  /** when what the service runs last changed (ms): a host started before it needs a restart */
  changed?: number;
  /** macOS: the sha256 of the plist launchd last loaded. It starts the host with that one, whatever the file says now */
  loaded?: string;
} };
const isMap = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
export const CONFIG: StateFormat<HostConfig> = {
  name: "host config", version: 1, initial: () => ({}),
  migrations: { 0: (d) => { if (!isMap(d)) throw new Error("not an object"); return d; } },
  check: (d) => {
    if (!isMap(d)) throw new Error("not an object");
    if (d.update_url !== undefined && typeof d.update_url !== "string") throw new Error("update_url isn't a string");
    if (d.channel !== undefined && !isChannel(d.channel)) throw new Error("channel isn't a release channel");
    if (d.service !== undefined && (!isMap(d.service) || typeof d.service.name !== "string" || !Array.isArray(d.service.args))) throw new Error("service isn't one");
    return d as HostConfig;
  },
};
export const configFile = (dir: string) => join(dir, "config.json");
/** The host's config.json; throws (a StateFileError) if it isn't one this host can read. */
export const readConfig = (dir: string): HostConfig => readState(configFile(dir), CONFIG);
const writeConfig = (dir: string, c: HostConfig) => writeState(configFile(dir), CONFIG, c);
/** Is this the compiled sagebrush-host (a file that can be copied), not bun running the sources? */
export const compiled = () => Bun.main.startsWith("/$bunfs/") || /^[A-Za-z]:\\~BUN\\/.test(Bun.main);
const sha256Of = (f: string) => createHash("sha256").update(readFileSync(f)).digest("hex");
/** The executable an install replaces (another build of the same version), kept beside it until the install is done. */
type Replaced = { dest?: string; keep?: string };
const putExeBack = (o: Replaced) => { if (o.keep) renameSync(o.keep, o.dest!); o.keep = undefined; };
/** This executable, as this version, in <dir>/versions/<version>/sagebrush-host (copied under a temporary name, then
 *  renamed; nothing of a copy that fails, on a full disk say, is left); not copied again when the same bytes are there.
 *  Whether it was copied. (`old`: the one it replaces is kept, for putExeBack) */
function placeSelf(dir: string, old?: Replaced): boolean {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const dest = exeOf(dir, VERSION), self = resolve(process.execPath), tmp = `${dest}.part-${randomBytes(4).toString("hex")}`;
  if (self === dest) return false;
  if (existsSync(dest) && statSync(dest).size === statSync(self).size && sha256Of(dest) === sha256Of(self)) return false;
  mkdirSync(join(dest, ".."), { recursive: true, mode: 0o700 });
  let keep: string | undefined;
  try {
    copyFileSync(self, tmp); chmodSync(tmp, 0o755);
    // (a copy can carry its source's time; this one says when it was put here)
    const now = new Date();
    utimesSync(tmp, now, now);
    if (old && existsSync(dest)) {
      keep = `${dest}.part-${randomBytes(4).toString("hex")}`;
      // (its time stays: a host started since then runs it)
      try { linkSync(dest, keep); } catch { const t = statSync(dest); copyFileSync(dest, keep); chmodSync(keep, 0o755); utimesSync(keep, t.atime, t.mtime); }
      Object.assign(old, { dest, keep });
    }
    renameSync(tmp, dest);
  } catch (e) { rmSync(tmp, { force: true }); if (keep) { rmSync(keep, { force: true }); old!.keep = undefined; } try { rmdirSync(dirname(dest)); } catch {} throw e; }
  return true;
}
const HOST_VALUE_OPTS = ["--relay", "--site", "--origin", "--port", "--work", "--name-host", "--direct"];
const runName = (k: string) => (k === "--name-host" ? "--name" : k);
/** The host's options under the service, each one word (--name=VALUE: a value may start with a dash): its folder, then
 *  each option as given now (an empty value drops it; a --work path made absolute from where this was run), or as it was
 *  in `before`, the last install's. `kept` is the latter. */
export function serviceArgs(dir: string, given: Record<string, string[]>, before: string[]): { args: string[]; kept: string[] } {
  const had = takeOpts(before, ["--dir", ...HOST_VALUE_OPTS.map(runName)], []).multi;
  const args = [`--dir=${dir}`], kept: string[] = [];
  for (const k of HOST_VALUE_OPTS) {
    const now = given[k], all = now ? now.filter((v) => v !== "").map((v) => (k === "--work" ? expand(v) : v)) : had[runName(k)] ?? [];
    for (let v of k === "--origin" ? all : all.slice(-1)) {
      if (k === "--site") v = originOf(v) ?? (now ? bad(`--site: the site's address with nothing after the host, like https://sage.example.edu (not ${JSON.stringify(v)})`) : v);
      if (k === "--origin") v = originOf(v) ?? bad(`--origin: a page's address with nothing after the host, like https://sage.example.edu (not ${JSON.stringify(v)})`);
      const w = `${runName(k)}=${v}`;
      if (args.includes(w)) continue;
      args.push(w);
      if (!now) kept.push(`${k}=${v}`);
    }
  }
  return { args, kept };
}
const bad = (text: string): never => { throw new Error(text); };
/** The service's last lines, for a host that didn't come up (never a pairing link: it would be in the terminal's scroll). */
export function lastLines(text: string): string {
  // (a service that keeps trying says the same each time: once is enough, without systemd's own lines between)
  const own = text.split("\n").map((l) => plain(l)).filter((l) => l && !l.includes("#pair=") && !l.startsWith("[open models]") && !/^\S+\.service: |^(Started|Stopped|Stopping) /.test(l));
  return [...new Set(own.reverse())].reverse().slice(-12).map((l) => `  | ${l}`).join("\n");
}
const say = (text: string) => console.log(text);
const fail = (text: string) => { console.log(text); process.exitCode = 1; };

/** Why `dir` can't become a host's folder, or null (own.ts folderProblem). It's asked before there's a lock, as a lock would
 *  go in the folder; so another install may be writing in it, and what it has half done isn't a host's yet. A no counts
 *  once no install is at work there: while one is, it's waited for; and it's asked again twice, as one may just be
 *  starting, or have ended meanwhile. (Exported for its test.) */
export async function folderRefusal(dir: string, waitMs = 30_000, pauseMs = 100): Promise<string | null> {
  const file = join(dir, "state", "install.lock");
  const running = () => { try { const pid = lstatSync(file).isFile() ? Number(LOCK_TEXT.exec(readFileSync(file, "utf8"))?.[1] ?? NaN) : NaN; return alive(pid) && !beforeBoot(file) ? pid : null; } catch { return null; } };
  for (let quiet = 0, said = false, from = Date.now(); ; ) {
    const no = folderProblem(dir, realFolder(dir));
    if (no === null) return null;
    const pid = running();
    if (pid === null) { if (++quiet === 3) return no; }
    else {
      quiet = 0;
      if (Date.now() - from > waitMs) return `another install is running on ${dir} (process ${pid}), and what's there now isn't a sagebrush-host's folder: ${no}`;
      if (!said && Date.now() - from > 1000) { said = true; say(`Waiting for another install on ${dir} to end (process ${pid}).`); }
    }
    await sleep(pauseMs);
  }
}

/** One install or uninstall at a time on a folder: `f` run with <dir>/state/install.lock held (it names this process; one
 *  whose process is gone is taken over). A folder made only for the lock goes with it. `there`: asked while another holds
 *  it; true: there's nothing to wait for, and `f` isn't run. (Exported for its test.) */
export async function locked<T>(dir: string, f: () => Promise<T>, waitMs = 30_000, there?: () => Promise<boolean>): Promise<T | undefined> {
  const state = join(dir, "state"), file = join(state, "install.lock"), claimed = `${file}.over`, made = [state, dir].filter((d) => !existsSync(d));
  let said = false;
  let pid = NaN;
  for (const until = Date.now() + waitMs; ; ) {
    if (Date.now() > until) bad(`another install or uninstall is running on ${dir}${Number.isNaN(pid) ? "" : ` (process ${pid})`}: nothing was changed. If it's waiting for running turns to end, this stops them:${lines(command(dir, "upgrade", "--now"))}\nIf none is running, delete ${existsSync(claimed) ? `${file} and ${claimed}` : file}`);
    // (each time: the one that had the lock may have removed a folder it made)
    mkdirSync(state, { recursive: true, mode: 0o700 });
    try { if (claim(file)) break; } catch (e: any) {
      if (e?.code === "ENOENT") { await sleep(20); continue; }
      throw new Error(`can't change anything in ${dir}: ${e?.message ?? e}`);
    }
    let over = false;
    pid = NaN;
    const look = () => {
      if (!lstatSync(file).isFile()) bad("it isn't a file: something else put it there");
      const m = LOCK_TEXT.exec(readFileSync(file, "utf8"));
      if (!m) bad("sagebrush-host didn't write it");
      pid = Number(m?.[1] ?? NaN);
      // (an empty one: an older version's, killed before it wrote its number)
      return Number.isSafeInteger(pid) ? !alive(pid) || beforeBoot(file) : statSync(file).mtimeMs < Date.now() - 10_000;
    };
    try { over = look(); } catch (e: any) {
      // (gone between the two: try again)
      if (e?.code === "ENOENT") { await sleep(20); continue; }
      throw new Error(`can't use the install lock ${file}: ${e?.message ?? e}. Nothing was changed. If no install is running, delete it`);
    }
    if (over) {
      // (only the one holding the claim removes a lock left over, and looks again first: of two that found it so, the
      //  second then sees the first one's new lock, and leaves it)
      let mine = false;
      try { mine = claim(claimed); if (mine && look()) unlinkSync(file); } catch {} finally { if (mine) rmSync(claimed, { force: true }); }
      await sleep(20);
      continue;
    }
    if (await there?.()) return undefined;
    if (!said) { said = true; say(`Waiting for another install on ${dir} to end${Number.isNaN(pid) ? "" : ` (process ${pid})`}.`); }
    await sleep(300);
  }
  try { return await f(); }
  finally {
    try { if (readFileSync(file, "utf8") === lockText(process.pid)) unlinkSync(file); } catch {}
    for (const d of made) try { rmdirSync(d); } catch {}
  }
}
/** Make lock file `f`, naming this process: false if it's there. Written under a name of its own and linked into place, so
 *  it's never there without its text. */
function claim(f: string): boolean {
  if (existsSync(f)) return false;
  const tmp = `${f.replace(/\.over$/, "")}.tmp-${randomBytes(4).toString("hex")}`;
  try { writeFileSync(tmp, lockText(process.pid), { flag: "wx", mode: 0o600 }); linkSync(tmp, f); return true; }
  catch (e: any) { if (e?.code === "EEXIST") return false; throw e; }
  finally { rmSync(tmp, { force: true }); }
}
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const textOf = (f: string) => { try { return readFileSync(f, "utf8"); } catch (e: any) { if (e?.code === "ENOENT") return null; throw e; } };
/** `text` written beside f (through a symlink, beside the file it names), to be renamed over it by commit: once every
 *  file is staged, a full disk can't leave some of them new and some old. */
function stage(f: string, text: string) {
  let to = f;
  try { to = realpathSync(f); } catch {}
  mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
  const tmp = join(dirname(to), `.${basename(to)}.${randomBytes(6).toString("hex")}.tmp`);
  writeFileAtomic(tmp, text);
  return { commit: () => renameSync(tmp, to), drop: () => rmSync(tmp, { force: true }) };
}
/** f as it was: with `text`, or not there for null. */
const put = (f: string, text: string | null) => {
  if (text === null) rmSync(f, { force: true }); else if (textOf(f) !== text) stage(f, text).commit();
};
const configText = (c: HostConfig) => JSON.stringify({ v: CONFIG.version, data: c });

// ---- the service manager
type Service = { name: string; file: string; log: string; dir: string };
const uidOf = () => process.getuid?.() ?? 0;
const target = (name: string) => `gui/${uidOf()}/${launchdLabel(name)}`;
const logCommand = (s: Service, follow = false) => (platform === "linux" ? `journalctl --user -u ${s.name}${follow ? " -f" : ""}` : `tail ${follow ? "-f" : "-n 50"} ${shellWord(s.log)}`);
const logTail = (s: Service) => {
  const t = lastLines(platform === "linux" ? run(["journalctl", "--user", "-u", s.name, "-n", "40", "-o", "cat", "--no-pager"]).out : (textOf(s.log) ?? "").slice(-20_000));
  return `The end of its log:\n${t || "  | (nothing)"}\nAll of it:${lines(logCommand(s))}`;
};
/** Is the service running (or being started again), as its manager says? null: it can't be asked. */
export function serviceState(s: Pick<Service, "name" | "file">): boolean | null {
  if (!existsSync(s.file)) return false;
  if (platform !== "linux") { const r = run(["launchctl", "print", target(s.name)]); return r.ok ? /\bpid = \d+|state = (running|spawn)/.test(r.out) : false; }
  const r = run(["systemctl", "--user", "is-active", `${s.name}.service`]);
  return r.ok || /^(activating|reloading|deactivating)$/m.test(r.out) ? true : /^(inactive|failed|unknown)$/m.test(r.out) ? false : null;
}
// (each returns why it failed, or null)
const first = (cmds: string[][]) => { for (const c of cmds) { const r = run(c); if (!r.ok) return `${c.join(" ")} failed: ${plain(r.out)}`; } return null; };
const hashOf = (text: string) => createHash("sha256").update(text).digest("hex");
/** The service (re)started with its unit or plist as it is now: launchd has to load a plist again to see its changes, so
 *  what it loaded is kept in config.json. */
function load(s: Service): string | null {
  if (platform === "linux") return first([["systemctl", "--user", "restart", `${s.name}.service`]]);
  run(["launchctl", "bootout", target(s.name)]);
  const why = run(["launchctl", "bootstrap", `gui/${uidOf()}`, s.file]).ok ? null : first([["launchctl", "load", "-w", s.file]]);
  if (!why) try { const c = readConfig(s.dir); if (c.service) { c.service.loaded = hashOf(readFileSync(s.file, "utf8")); writeConfig(s.dir, c); } } catch {}
  return why;
}

export async function install(argv: string[]) {
  const { got, multi, rest } = takeOpts(argv, ["--dir", "--name", "--update-url", "--channel", "--wait", ...HOST_VALUE_OPTS], ["--no-start", "--now", "--allow-downgrade", "--new-path", "--relay-token"]);
  if (rest.length) throw new Error(`install doesn't know ${rest.join(" ")}`);
  if (platform !== "linux" && platform !== "darwin") throw new Error("install is for Linux (systemd) and macOS (launchd)");
  if (!compiled()) throw new Error("run install from the sagebrush-host executable: it copies itself into Sagebrush's folder");
  const dir = expand(String(got["--dir"] ?? defaultDir()));
  // (first of all: a control character, a line break say, can't go in a unit, and never belongs in one of these)
  for (const [k, v] of [["--dir", dir], ...Object.entries(multi).flatMap(([k, vs]) => vs.map((v) => [k, v])), ...PASS_ENV.map((k) => [k, process.env[k] ?? ""])]) if (/\p{Cc}/u.test(v)) throw new Error(`${k} has a line break or another control character in it: nothing was changed`);
  const no = await folderRefusal(dir);
  if (no) throw new Error(`${no}. Nothing was changed`);
  if (got["--wait"] !== undefined && !/^\d{1,7}$/.test(String(got["--wait"]))) throw new Error("--wait: a number of seconds");
  // (asked for before anything is locked or changed; from here on it's as if it had been in the environment)
  if (got["--relay-token"]) process.env.SB_RELAY_TOKEN = await askToken();
  await locked(dir, async () => {
    const old: Replaced = {};
    try { await installLocked(dir, got, multi, old); } finally { if (old.keep) rmSync(old.keep, { force: true }); }
  }, undefined, () => waitsAlready(dir, got, multi));
}
/** Another install is at work on `dir`, and its host waits to restart into what that one put there: said, with what this
 *  one can still do. False: it doesn't (yet), or no longer. */
async function waitsAlready(dir: string, got: Record<string, string | true>, multi: Record<string, string[]>): Promise<boolean> {
  const s = await adminCall(dir, "status"), d = s?.draining;
  if (!s || !d) return false;
  // (the same program, options and choices as that one put there: else this one has more to do)
  let same = d.to === VERSION && !got["--no-start"];
  try {
    const c = readConfig(dir), args = c.service?.args ?? [], token = process.env.SB_RELAY_TOKEN?.trim();
    same &&= readFileSync(exeOf(dir, VERSION)).equals(readFileSync(process.execPath)) && (!token || textOf(relayTokenFile(dir))?.trim() === token) && PASS_ENV.every((k) => /^(PATH|LANG)$/.test(k) && !got["--new-path"] || !process.env[k] || process.env[k] === c.service?.env?.[k]);
    same &&= JSON.stringify(serviceArgs(dir, multi, args).args) === JSON.stringify(args) && (got["--name"] === undefined || got["--name"] === c.service?.name)
      && (got["--update-url"] === undefined || (String(got["--update-url"]).replace(/\/+$/, "") || undefined) === c.update_url) && (got["--channel"] === undefined || got["--channel"] === (c.channel ?? DEFAULT_CHANNEL));
  } catch { same = false; }
  const what = d.to === s.version ? `restart sagebrush-host ${s.version}` : `go over from sagebrush-host ${s.version} to ${d.to}`;
  if (!same) {
    say(`Another install is at work on ${dir}: Sagebrush there waits for ${waitsFor(s)} to ${what}. This one asks for something else, so it changed nothing: run it again once that's done, or cancel that first:${lines(command(dir, "upgrade", "--cancel"))}`);
    process.exitCode = 1;
    return true;
  }
  if (got["--now"] && d.when !== "now") {
    const r = await adminCall(dir, "restart", { to: VERSION, when: "now" });
    if (!r) return false;
    if (!r.ok) { fail(`NOT RESTARTED: ${r.error}. The install before this one still waits for ${waitsFor(s)}.`); return true; }
    say(`sagebrush-host ${VERSION} was in place already, and waited for ${waitsFor(s)}. It doesn't wait any more: Sagebrush restarts now. The install that's still running says how it went.`);
    return true;
  }
  say([
    d.when === "now" ? `sagebrush-host ${VERSION} is in place already, and Sagebrush is restarting. There's nothing more to do.`
      : `sagebrush-host ${VERSION} is in place already. Sagebrush is waiting for ${waitsFor(s)}, and then restarts by itself: there's nothing more to do.${s.keeps ? " What's sent to it meanwhile is kept, and goes after that." : ""}`,
    ...(d.when === "now" ? [] : [`To restart it now${s.keeps && d.waiting ? " (the turns are stopped, and go on after)" : ""}:${lines(command(dir, "upgrade", "--now"))}`, `To leave it as it is:${lines(command(dir, "upgrade", "--cancel"))}`]),
  ].join("\n"));
  return true;
}

async function installLocked(dir: string, got: Record<string, string | true>, multi: Record<string, string[]>, old1: Replaced) {
  const linux = platform === "linux", L = layout(dir);
  // ---- everything checked before anything changes: the options, the config, and the unit or plist, if there, this host's
  const given = multi["--port"]?.at(-1), relay = multi["--relay"]?.at(-1);
  if (given && !(/^\d{1,5}$/.test(given) && Number(given) >= 1 && Number(given) <= 65535)) throw new Error(`--port: 1 to 65535 (not ${given}); without it Sagebrush picks a free one at its first start, and keeps it`);
  if (relay && !/^wss?:\/\//.test(relay)) throw new Error(`--relay: a ws:// or wss:// URL (not ${relay})`);
  const url = got["--update-url"] === undefined ? undefined : String(got["--update-url"]).replace(/\/+$/, "");
  if (url && !/^https:\/\/[^\s]+$/.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(url)) throw new Error(`the update URL must be https (or http on this computer): ${url}`);
  const channel = got["--channel"] === undefined ? undefined : channelOf(String(got["--channel"]));
  const cfg = readConfig(dir), was = cfg.service?.name;
  const chosen = cfg.channel, follows = chosen ?? DEFAULT_CHANNEL, channelChanged = channel !== undefined && channel !== follows;
  const name = String(got["--name"] ?? was ?? DEFAULT_NAME);
  if (!NAME_RE.test(name)) throw new Error(`a service name of letters, digits, _ . @ - (not ${name})`);
  const f = linux ? unitPath(name) : plistPath(name), svc: Service = { name, file: f, log: join(dir, "logs", "host.log"), dir };
  if (existsSync(f)) {
    const owner = serviceOwner(readFileSync(f, "utf8"));
    if (owner === null || !sameFolder(owner, dir)) throw new Error(owner ? `the service ${name} is Sagebrush in ${owner}, not ${dir}: choose another --name, or uninstall that one first:${lines(command(owner, "uninstall"))}` : `${f} wasn't written by sagebrush-host: left as it is (choose another --name)`);
  }
  // (one service per host folder: installing it again under another name while the first is still installed would leave
  //  that one running with no record to manage it by; the same folder however it's spelled: a symlink to it, a .., the
  //  folder it's run from)
  if (was && was !== name && NAME_RE.test(was)) {
    const wf = linux ? unitPath(was) : plistPath(was);
    const wo = existsSync(wf) ? serviceOwner(readFileSync(wf, "utf8")) : null;
    if (wo !== null && sameFolder(wo, dir)) throw new Error(`Sagebrush in ${dir} is already installed as the service ${was}: install again with --name ${was}, or uninstall it first:${lines(command(dir, "uninstall"))}`);
  }
  // (the options as the host will read them, read by its own parser)
  const { args, kept } = serviceArgs(dir, multi, cfg.service?.args ?? []);
  const opts = (() => { try { return runOptions(args); } catch (e: any) { throw new Error(`Sagebrush couldn't start with these options: ${e?.message ?? e}. Nothing was changed`); } })();
  // (an install from before config.json kept them: the unit or plist it wrote has them)
  const env: Record<string, string> = {}, had = cfg.service?.env ?? (cfg.service ? serviceEnv(textOf(f) ?? "") : {});
  // (the PATH and LANG of the first install stay, whatever shell this one is run from; a program named in the environment
  //  now is a choice made now)
  for (const k of PASS_ENV) { const v = /^(PATH|LANG)$/.test(k) && cfg.service && Object.keys(had).length && !got["--new-path"] ? had[k] : process.env[k] || had[k]; if (v) env[k] = v; }
  const theirs = startIsTheirs(dir);
  const spec: ServiceSpec = { exec: theirs ? L.current : L.start, args, env, dir, name, log: svc.log }, text = linux ? systemdUnit(spec) : launchdPlist(spec);

  // (the host running on this folder now, if any: one that can't be asked to restart is never restarted unasked, since
  //  nobody could say whether a turn is running)
  const start = !got["--no-start"], when = got["--now"] ? "now" : "idle", seconds = Number(got["--wait"] ?? 3600);
  let s0 = await adminCall(dir, "status"), old = s0 ? null : oldHost(dir), active: boolean | null = false;
  if (start && !s0) {
    active = serviceState(svc);
    for (let i = 0; !s0 && !old && i < 10 && active; i++) { await sleep(1000); s0 = await adminCall(dir, "status"); old = s0 ? null : oldHost(dir); active = serviceState(svc); }
  }
  if (start) {
    if (s0 && !s0.service) throw new Error(`a sagebrush-host is running on ${dir} by itself, not as its service (process ${s0.pid}): stop that one first, then install again. Nothing was changed`);
    if (old && active === false) throw new Error(`a sagebrush-host from before this version seems to be running on ${dir} by itself, not as its service (process ${old.pid}, says ${L.admin}): stop that one first, then install again. If that process is something else, delete that file. Nothing was changed`);
    if (when === "idle" && !s0 && (old || active)) throw new Error(`${old ? `the sagebrush-host running now (${old.version ?? "an unknown version"}) is too old to be asked to restart` : `the service ${name} is running, but Sagebrush doesn't answer`}, so whether a turn is running can't be told. Nothing was changed. To install anyway, stopping any running turn, run the same command again with --now at its end${old && cfg.update_url ? `. To let its turns end first, use its own upgrade:${lines(`${command(dir, "upgrade", "--check")} && ${command(dir, "upgrade", "--no-wait")}`)}` : ""}`);
  }
  const canAsk = start && !!s0;
  // (an older version, a release folder served again as it was, say, is never gone back to without saying so)
  // (older than what runs, or than what's in place for the next start: --no-start leaves the two different)
  const here = [s0?.version, linkVersion(L.current)].filter((v): v is string => !!v).sort(compareVersions).at(-1);
  if (here && compareVersions(VERSION, here) < 0 && !got["--allow-downgrade"]) throw new Error(`this is sagebrush-host ${VERSION}, older than the ${here} installed in ${dir}. Nothing was changed${channelChanged ? `: Sagebrush still follows the ${follows} channel. Run the same command again once ${channel} has ${here} or newer. To go back to ${VERSION} now anyway, add --allow-downgrade at its end` : ". To go back to it anyway, run the same command again with --allow-downgrade at its end"}`);
  // (the port: listened on for a moment, unless this folder's own host has it now)
  let keptNow: number | null = null;
  try { keptNow = keptPort(dir); } catch (e: any) { if (opts.port === null) throw new Error(`the port Sagebrush keeps can't be read: ${e?.message ?? e}. Nothing was changed\n${portHelp(dir, 0, "")}`); }
  const port = opts.port ?? keptNow, portWas = (() => { try { return runOptions(cfg.service?.args ?? []).port ?? keptNow; } catch { return keptNow; } })();
  if (start && port && !(s0 ? s0.port === port : (old || active) && port === portWas)) {
    const code = portTaken(port);
    if (code) throw new Error(`${portWhy(dir, port, code, port === portWas)}: Sagebrush couldn't start. Nothing was changed\n${portHelp(dir, port, code, platform, port !== portWas)}`);
  }
  try {
    mkdirSync(opts.work, { recursive: true });
    if (!statSync(opts.work).isDirectory()) bad("it isn't a folder");
    accessSync(opts.work, constants.R_OK | constants.X_OK);
  } catch (e: any) { throw new Error(`the agents can't work in ${opts.work} (--work): ${e?.message ?? e}. Nothing was changed`); }

  // (whether this relay asks for one is known once the host is up: pairCli says)
  if (opts.relay && !process.env.SB_RELAY_TOKEN?.trim() && !existsSync(relayTokenFile(dir))) say("No relay token was given (install --relay-token asks for it): a relay that asks for one will refuse this computer.");

  // ---- the files, with what was there kept, to be put back if the host doesn't come up
  const tokenFile = relayTokenFile(dir), token = process.env.SB_RELAY_TOKEN?.trim() ? process.env.SB_RELAY_TOKEN.trim() + "\n" : null;
  const prev = { unit: textOf(f), config: textOf(configFile(dir)), token: textOf(tokenFile), port: textOf(portFile(dir)), current: linkVersion(L.current), previous: linkVersion(L.previous) };
  const urlChanged = url !== undefined && (url || undefined) !== cfg.update_url;
  const putBack = (links = false) => {
    put(f, prev.unit); put(configFile(dir), prev.config); put(tokenFile, prev.token);
    if (prev.port !== null) put(portFile(dir), prev.port);
    putExeBack(old1);
    if (links && prev.current && prev.current !== linkVersion(L.current)) {
      // (what this version brought up to its own formats, as the one before can read it)
      restoreOlder(dir, prev.current, say);
      for (const x of [L.pending, L.starts, L.back]) rmSync(x, { force: true });
      if (prev.previous) try { switchTo(dir, prev.previous); } catch {}
      switchTo(dir, prev.current);
    }
    if (linux) run(["systemctl", "--user", "daemon-reload"]);
  };
  const newUnit = prev.unit !== text, staged: ReturnType<typeof stage>[] = [];
  try {
    const placed = placeSelf(dir, old1);
    placeStarter(dir, true);
    const newToken = token !== null && token !== prev.token;
    if (newToken) staged.push(stage(tokenFile, token));
    if (url !== undefined) { if (url) cfg.update_url = url; else delete cfg.update_url; }
    if (channel) cfg.channel = channel;
    cfg.service = { name, args, installed: new Date().toISOString(), version: VERSION, env, changed: placed || newToken || newUnit ? Date.now() : cfg.service?.changed ?? 0, ...(cfg.service?.loaded ? { loaded: cfg.service.loaded } : {}) };
    staged.push(stage(configFile(dir), configText(cfg)));
    if (newUnit) staged.push(stage(f, text));
    if (!linux) mkdirSync(join(dir, "logs"), { recursive: true, mode: 0o700 });
    for (const x of staged) x.commit();
    // (config.json names this version from here on, so the running host's checks leave it; one just before may not have)
    if (!existsSync(exeOf(dir, VERSION))) placeSelf(dir);
    // (under a host that restarts itself, bin/current is switched by it, once its turns ended: admin.ts. Otherwise here,
    //  the version before recorded, as an upgrade records it, so one that doesn't come up is rolled back)
    if (!canAsk) {
      if (start && prev.current && prev.current !== VERSION && prev.unit) beginTrial(dir, prev.current, VERSION);
      switchTo(dir, VERSION);
    }
  } catch (e: any) {
    for (const x of staged) x.drop();
    let left = "What was there is as it was";
    try { putBack(true); } catch (e2: any) { left = `What was there couldn't all be put back: ${e2?.message ?? e2}`; }
    throw new Error(`couldn't put Sagebrush in place: ${e?.message ?? e}. ${left}`);
  }
  say(`sagebrush-host ${VERSION} is in ${dir}, its service in ${f}`);
  if (theirs) say(`${L.start} isn't sagebrush-host's, so it was left as it is, and the service runs ${L.current} itself.`);
  if (kept.length) say(`Options kept from the last install: ${kept.map(shellWord).join(" ")} (give one again to change it; an empty one, like --relay=, drops it)`);
  if (!got["--new-path"] && process.env.PATH && had.PATH && had.PATH !== process.env.PATH) say(`Sagebrush keeps the PATH of its first install, which isn't this shell's. To give it this shell's:${lines(command(dir, "install", "--new-path"))}`);
  if (cfg.update_url) say(`New versions download from ${cfg.update_url} (the ${cfg.channel ?? DEFAULT_CHANNEL} channel, checked hourly; each signature checked against the key built in). To install one:${lines(command(dir, "upgrade"))}`);
  else say("No update URL: nothing downloads by itself (install again with --update-url URL).");
  // (a first install follows it from the start: there's none it was on before)
  if (channelChanged && (here || chosen)) say(`Sagebrush follows the ${channel} channel from now on (it was ${follows}).`);
  if ((urlChanged || channelChanged) && s0) say(`The running Sagebrush uses that ${urlChanged ? "address" : "channel"} from its next check on, with no restart.`);
  const noOrigin = siteNotAllowed(opts);
  if (noOrigin) say(`WARNING: ${noOrigin} (--site) isn't one of the pages that may connect to Sagebrush over loopback (${opts.origins.join(" ")}), so its page is refused there. To allow it:${lines(command(dir, "install", `--origin=${noOrigin}`))}`);

  const user = userName(), linger = () => { if (linux) say(lingerText(user, lingering(user, run))); };
  if (!start) {
    say(`To start it:${linux ? lines("systemctl --user daemon-reload", `systemctl --user enable --now ${name}.service`) : lines(`launchctl bootstrap gui/${uidOf()} ${shellWord(f)}`)}`);
    if (s0) say(`The sagebrush-host running now (${s0.version}) goes on as it is until it restarts.`);
    linger();
    return;
  }
  if (linux) {
    const why = first([["systemctl", "--user", "daemon-reload"], ["systemctl", "--user", "enable", `${name}.service`]]);
    if (why && s0) {
      putBack();
      return fail(`NOT INSTALLED: ${why}\nThe sagebrush-host running now (${s0.version}) goes on as it was, and its options are as they were.\n${noUserBus(why) ? noBusText(user, uidOf(), []).replace(" and run:", " and run the same install command again.").replace("and then here:", "and then here, before the same install command again:") : "Once systemctl --user works here, run the same install command again."}`);
    }
    if (why) {
      const then = ["systemctl --user daemon-reload", `systemctl --user enable --now ${name}.service`, command(dir, "pair")];
      return fail(`NOT STARTED: ${why}\nEverything is in place.\n${noUserBus(why) ? noBusText(user, uidOf(), then) : `Once systemctl --user works here:${lines(...then)}`}`);
    }
  }

  // ---- started, or restarted
  const upMs = 30_000, since = Date.now();
  /** The host that was there before put back and started, after one that didn't come up. */
  const undo = async (why: string) => {
    fail(`${why}\n${logTail(svc)}`);
    if (!prev.unit) return;
    const not = (await adminCall(dir, "status"))?.pid ?? oldHost(dir)?.pid;
    // (stopped first: one that keeps trying to start would write its new port over the one put back)
    if (linux) run(["systemctl", "--user", "stop", `${svc.name}.service`]); else run(["launchctl", "bootout", target(svc.name)]);
    try { putBack(true); } catch (e: any) { return fail(`What was there before couldn't be put back: ${e?.message ?? e}`); }
    const bad = load(svc), b = bad ? null : await waitUp(dir, not, upMs, svc);
    const v = linkVersion(L.current);
    if (b?.is === "up" || b?.is === "old") say(`Its version and options from before are put back, and it runs again: sagebrush-host ${v}.`);
    else say(`Its version (${v}) and options from before are put back, but it isn't up: ${bad ?? (b ? b.s.waiting?.why : "it doesn't answer")}.`);
  };
  let up: HostStatus | null = null;
  // (when the executable in place was put there: a host started before that runs another build of this version)
  const exeAt = (() => { const t = statSync(exeOf(dir, VERSION)).mtimeMs; return t > Date.now() ? 0 : t; })();
  const loadedNow = linux || cfg.service!.loaded === hashOf(text);
  if (canAsk && s0!.version === VERSION && s0!.started >= Math.max(cfg.service!.changed!, exeAt) && !s0!.draining && !s0!.waiting && loadedNow) {
    switchTo(dir, VERSION);
    say(`Already running: sagebrush-host ${VERSION}, with these options (process ${s0!.pid}): not restarted.`);
    up = s0;
  } else {
    let b: Back | null;
    if (canAsk) {
      if (s0!.version !== VERSION) try { forgetStarts(dir, VERSION); } catch {}
      const r = await adminCall(dir, "restart", { to: VERSION, when });
      if (!r?.ok) { putBack(); return fail(`NOT RESTARTED: ${r?.error ?? "the running Sagebrush didn't answer"}. It's still sagebrush-host ${s0!.version}, and its options are as they were.`); }
      say(`Restarting the running Sagebrush${s0!.version === VERSION ? "" : `, ${s0!.version} → ${VERSION}`}.`);
      if (when === "now") { const ends = [r.waiting ? `stopping ${r.waiting} running turn(s)` : "", r.notebooks ? `ending ${r.notebooks} notebook(s) with their variables` : ""].filter(Boolean).join(" and "); if (ends) say(`${ends[0].toUpperCase()}${ends.slice(1)} first.`); }
      else if (r.stopped) say([
        "Everything on this computer is stopped now, and a restart would end the programs that stand still. So it waits until all goes on:",
        `  ${command(dir, "resume")}`,
        "From another terminal, this restarts now, and those programs end:",
        `  ${command(dir, "upgrade", "--now")}`,
        "and this leaves Sagebrush as it is, with the options it had:",
        `  ${command(dir, "upgrade", "--cancel")}`,
      ].join("\n"));
      else if (r.notebooks) say([
        `It's waiting for ${r.notebooks} notebook(s) on this computer that hold variables a restart would lose: until they're closed, at most a day, and turns still begin meanwhile. From another terminal, this restarts now, and those variables are lost:`,
        `  ${command(dir, "upgrade", "--now")}`,
        `and this leaves Sagebrush as it is, with the options it had:`,
        `  ${command(dir, "upgrade", "--cancel")}`,
      ].join("\n"));
      else if (r.waiting) say([
        s0!.keeps ? `It's waiting for ${r.waiting} running turn(s) to end. What's sent to it meanwhile is kept, and goes after that. From another terminal, this restarts now (the turns are stopped, and go on after):`
          : `It's waiting for ${r.waiting} running turn(s) to end, and takes no new messages until then. From another terminal, this stops the turn(s) and restarts now:`,
        `  ${command(dir, "upgrade", "--now")}`,
        `and this leaves Sagebrush as it is, with the options it had:`,
        `  ${command(dir, "upgrade", "--cancel")}`,
        `(After Ctrl-C here Sagebrush still restarts by itself when they end${linux ? "" : ", but new options then need this install again"}.)`,
      ].join("\n"));
      b = await waitRestart(dir, s0!.pid, VERSION, seconds, "restart");
      if (b.is === "later") {
        if (!loadedNow) say("The new options need this same install again after that: until then launchd starts Sagebrush with the ones it had.");
        process.exitCode = 1;
        return;
      }
      if (b.is === "cancelled") { putBack(); return fail("Its options are as they were."); }
      // (launchd starts it again with the options it was loaded with: others need it loaded again, also when the host only
      //  waits for its port, which may be what's changing)
      if ((b.is === "up" || b.is === "waiting") && !loadedNow) { const why = load(svc); if (why) return undo(`NOT STARTED: launchctl couldn't load it again: ${why}`); b = await waitUp(dir, b.s.pid, upMs, svc); }
    } else {
      const why = load(svc);
      if (why) return undo(`NOT STARTED: ${why}`);
      b = await waitUp(dir, old?.pid, upMs, svc);
    }
    // (the port may be free since: then what comes next counts, a start or an end)
    if (b?.is === "waiting" && b.s.waiting!.port === portWas && (!(await adminCall(dir, "status"))?.waiting || !portWas || !portTaken(portWas))) b = await waitUp(dir, undefined, upMs, svc);
    if (!b || b.is === "gone") return undo(`NOT STARTED: Sagebrush didn't come up${canAsk ? "" : ` within ${Math.round((Date.now() - since) / 1000)} seconds`}.`);
    if (b.is === "waiting") {
      const w = b.s.waiting!;
      if (w.port !== portWas) return undo(`NOT STARTED: ${w.why}.`);
      return fail(`NOT STARTED: ${w.why}. Sagebrush tries again every few seconds, and starts by itself once it can.\n${portHelp(dir, w.port ?? 0, "EADDRINUSE")}`);
    }
    if (b.is === "old" || (b.is === "up" && b.s.version !== VERSION)) {
      const v = b.is === "old" ? b.version : b.s.version;
      fail(`NOT INSTALLED: ${VERSION} didn't come up, and Sagebrush is back on ${v}${b.is === "up" && b.s.note ? ` (${b.s.note.text})` : ""}.\n${logTail(svc)}`);
      if (!prev.unit) return;
      putBack();
      if (!newUnit) return;
      // (it came back with the options that were new: asked to take its own again)
      const r = b.is === "up" ? await adminCall(dir, "restart", { to: b.s.version, when: "idle" }) : null;
      const z = r?.ok ? await waitRestart(dir, (b as any).s.pid, b.is === "up" ? b.s.version : "", 60, "restart") : null;
      return say(z?.is === "up" ? "Its options are as they were." : "Its options from before are put back, and apply at its next start.");
    }
    if (b.is === "up") up = b.s;
    say(`Started: sagebrush-host ${up!.version} (process ${up!.pid}).`);
  }
  say(`Its log:${lines(logCommand(svc, true))}`);
  linger();
  say("");
  await pairCli(["--dir", dir]);
}

/** A service from before bin/start, which runs bin/current itself, made to run bin/start from its next start on (launchd:
 *  once it has loaded the plist again, at the next login): so the next upgrade can be gone back from whatever is wrong
 *  with it. Only the unit or plist this installer wrote for `dir`, and nothing else in it. */
export function useStarter(dir: string): boolean {
  if (process.env[STARTER_ENV] || !isInstalled(dir)) return false;
  const name = readConfig(dir).service?.name, L = layout(dir);
  if (!name || !NAME_RE.test(name) || startIsTheirs(dir)) return false;
  const linux = platform === "linux", f = linux ? unitPath(name) : plistPath(name), had = textOf(f), owner = had === null ? null : serviceOwner(had);
  if (had === null || owner === null || !sameFolder(owner, dir)) return false;
  // (by the folder's name as it's written there)
  const at = (l: typeof L, k: "current" | "start") => (linux ? `\nExecStart=${systemdQuote(l[k], true)} ` : `<array>\n    <string>${xml(l[k])}</string>`);
  const l = [L, layout(owner)].find((l) => had.includes(at(l, "current")));
  if (!l) return false;
  placeStarter(dir, false);
  put(f, had.replace(at(l, "current"), () => at(l, "start")));
  if (linux) run(["systemctl", "--user", "daemon-reload"]);
  return true;
}

/** The folders of this user's hosts, as their units (or plists) name them. */
function hostFolders(home = homedir()): string[] {
  const d = dirname(platform === "linux" ? unitPath("x", home) : plistPath("x", home));
  const found = (() => { try { return readdirSync(d); } catch { return []; } })().map((n) => { try { return serviceOwner(readFileSync(join(d, n), "utf8")); } catch { return null; } });
  const usual = join(home, ".sagebrush-host");
  return [...found.filter((x): x is string => x !== null), ...(isHostFolder(usual) ? [usual] : [])];
}
/** What uninstall leaves, each with what's in it, and how to remove it: only what's the host's own is ever in a command. */
export function leftText(dir: string, home = homedir()): string {
  const priv = join(home, ".sagebrush-host-private"), open = join(home, "sagebrush-open-models"), rm: string[] = [];
  const out = ["These files are still there; nothing of yours was deleted:"];
  if (existsSync(dir)) {
    const { own, other } = ownEntries(dir);
    out.push(`- ${dir}: conversations, messages between agents, memory, the devices paired, Sagebrush's keys${existsSync(relayTokenFile(dir)) ? ", its relay sign-in token (state/relay-token)" : ""}, and the programs it installed${existsSync(join(dir, "drive", "drive.json")) ? ". Its key to the folder saved in Cloud is there too (drive/drive.json): without it, only a browser paired with this computer can open that copy" : ""}`);
    if (other.length) out.push(`It also holds what isn't Sagebrush's (${other.slice(0, 3).map((p) => p.slice(dir.length + 1) || "files that can't be read").join(", ")}${other.length > 3 ? ", …" : ""}), which the command below leaves alone.`);
    rm.push(...(other.length ? own : [dir]));
  }
  if (existsSync(priv)) {
    const others = hostFolders(home).filter((d) => !sameFolder(d, dir));
    out.push(`- ${priv}: each conversation's private settings, for every Sagebrush of yours on this computer${others.length ? ` (the one in ${others[0]} still uses it, so keep it)` : ""}`);
    if (!others.length) rm.push(priv);
  }
  if (existsSync(open)) out.push(`- ${open}: files open models worked on. Look through it: they may be yours to keep`);
  const held = join(home, OWN_FOLDER);
  if (existsSync(held)) out.push(`- ${held}: files agents made in chats where you limited what they may do. Look through it: they may be yours to keep`);
  if (out.length === 1) return "No files of Sagebrush's are left.";
  return [...out, ...(rm.length ? [`To delete Sagebrush's own for good:${lines(`rm -rf ${rm.map(shellWord).join(" ")}`)}`] : [])].join("\n");
}

/** sagebrush-host adopt [--dir D]: this executable made the host's current version, as install lays it out, and nothing
 *  else (no service written or started, config.json untouched). Idempotent. */
export async function adopt(argv: string[]) {
  const { got, rest } = takeOpts(argv, ["--dir"], ["--if-newer"]);
  if (rest.length) throw new Error(`adopt doesn't know ${rest.join(" ")}`);
  if (platform === "win32") throw new Error("adopt is for Linux and macOS");
  if (!compiled()) throw new Error("run adopt from the sagebrush-host executable: it copies itself into Sagebrush's folder");
  const dir = expand(String(got["--dir"] ?? defaultDir()));
  const before = linkVersion(layout(dir).current);
  // (--if-newer: a supervisor's start (the Docker entrypoint): never back over a version the host upgraded itself to)
  if (got["--if-newer"] && before && !(compareVersions(VERSION, before) > 0)) { console.log(`sagebrush-host ${before} is current in ${dir}; this one (${VERSION}) isn't newer`); placeStarter(dir, false); return; }
  placeSelf(dir);
  const was = before;
  if (was === VERSION) { placeStarter(dir, true); console.log(`sagebrush-host ${VERSION} is already current in ${dir}`); return; }
  switchTo(dir, VERSION);
  placeStarter(dir, true);
  console.log(`sagebrush-host ${VERSION} is now current in ${dir}${was ? ` (it was ${was}, now bin/previous)` : ""}`);
}

/** sagebrush-host uninstall [--dir D] [--name N] [--force]: the service of the host in D stopped and removed. Only a
 *  unit or plist written for D is touched; if the service won't stop, nothing is removed (--force removes it anyway). */
export async function uninstall(argv: string[]) {
  const { got, rest } = takeOpts(argv, ["--dir", "--name"], ["--force"]);
  if (rest.length) throw new Error(`uninstall doesn't know ${rest.join(" ")}`);
  if (platform !== "linux" && platform !== "darwin") throw new Error("uninstall is for Linux and macOS");
  const dir = expand(String(got["--dir"] ?? defaultDir()));
  const cfg = readConfig(dir);
  if (!cfg.service) throw new Error(`no Sagebrush service is installed from ${dir} (its config.json names none): nothing removed`);
  await locked(dir, () => uninstallLocked(dir, got));
}
async function uninstallLocked(dir: string, got: Record<string, string | true>) {
  const cfg = readConfig(dir);
  if (!cfg.service) throw new Error(`no Sagebrush service is installed from ${dir} any more: nothing removed`);
  const name = String(got["--name"] ?? cfg.service.name ?? DEFAULT_NAME);
  if (!NAME_RE.test(name)) throw new Error(`not a service name: ${name}`);
  // (only the service this folder's record names: another name (a typo, say) changes nothing, so the installed one stays
  //  manageable)
  if (name !== cfg.service.name) throw new Error(`Sagebrush in ${dir} is installed as the service ${cfg.service.name}, not ${name}: nothing removed. To uninstall it:${lines(command(dir, "uninstall", "--name", cfg.service.name))}`);
  const f = platform === "linux" ? unitPath(name) : plistPath(name);
  if (existsSync(f)) {
    const owner = serviceOwner(readFileSync(f, "utf8"));
    if (owner === null || !sameFolder(owner, dir)) throw new Error(owner ? `the service ${name} is Sagebrush in ${owner}, not ${dir}: left as it is` : `${f} wasn't written by sagebrush-host: left as it is`);
    // (stopped first: one that won't stop is left installed, so it can still be managed)
    const r = platform === "linux"
      ? run(["systemctl", "--user", "disable", "--now", `${name}.service`])
      : run(["launchctl", "bootout", `gui/${process.getuid?.() ?? 0}/${launchdLabel(name)}`]);
    const notLoaded = platform === "darwin" && /No such process|Could not find|not find service|Boot-out failed: (3|36|113)\b/i.test(r.out);
    if (!r.ok && !notLoaded && !got["--force"]) {
      process.exitCode = 1;
      console.error(`The service ${name} didn't stop (${r.out || "no reason given"}): nothing removed. Stop it yourself (${platform === "linux" ? `systemctl --user disable --now ${name}` : `launchctl bootout gui/$(id -u)/${launchdLabel(name)}`}), then run uninstall again, or run it with --force.`);
      return;
    }
    rmSync(f);
    console.log(`Removed ${f}`);
    if (platform === "linux") run(["systemctl", "--user", "daemon-reload"]);
  } else console.log(`No ${f}`);
  delete cfg.service;
  writeConfig(dir, cfg);
  if (oldHost(dir) || (await adminCall(dir, "status"))) console.log(`Sagebrush is still running on ${dir}, not as this service: stop it before deleting its files.`);
  console.log(leftText(dir));
}

// ---- upgrade and rollback, through the running host's admin endpoint (ask.ts)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** What a restart waits for: first notebooks with variables (while turns still begin), then running turns. */
const waitsFor = (s: HostStatus): string => (s.draining?.when === "idle" && s.draining.stopped ? "everything here to go on, as it's stopped now" : s.draining?.when === "idle" && !s.draining.paused && s.notebooks ? `${s.notebooks} notebook(s) that hold variables` : `${s.draining?.waiting ?? 0} turn(s)`);
const showStatus = (s: HostStatus) => `sagebrush-host ${s.version} on ${s.dir}: ${s.waiting ? `not up yet: ${s.waiting.why}` : s.status}${s.service ? ", under its service" : ", not under a service"}${s.draining ? `; restarting for ${s.draining.to} (${s.draining.when}, waiting for ${waitsFor(s)})` : ""}${s.note ? `\n${s.note.text}` : ""}`;

export const notRunning = (dir: string) => `no sagebrush-host is running on ${dir}${inContainer() ? "" : isInstalled(dir) ? `. To start its service, or see why it isn't up:${lines(command(dir, "install"))}` : ""}`;
export const isOld = (dir: string, o: { pid: number; version: string | null }) => `the sagebrush-host running on ${dir} (process ${o.pid}${o.version ? `, ${o.version}` : ""}) is from before this command could reach it. Installing a newer version over it, with install.sh and --now, makes it one this command reaches`;

/** How long `pair` waits for a host that's just being started. */
const PAIR_WAIT_MS = 60_000;
/** Is a host on `dir` about to come up: in a container, or with a service that isn't known to be stopped? */
function startsBySelf(dir: string): boolean {
  if (inContainer()) return true;
  try {
    const name = readConfig(dir).service?.name;
    return !!name && NAME_RE.test(name) && serviceState({ name, file: platform === "linux" ? unitPath(name) : plistPath(name) }) !== false;
  } catch { return false; }
}
/** sagebrush-host pair [--dir D]: a new pairing link from the running host. */
export async function pairCli(argv: string[]) {
  const { got, rest } = takeOpts(argv, ["--dir"], []);
  if (rest.length) throw new Error(`pair doesn't know ${rest.join(" ")}`);
  const dir = expand(String(got["--dir"] ?? defaultDir()));
  let p = await adminCall(dir, "pair"), s: HostStatus | null = null, told = false;
  for (const until = Date.now() + PAIR_WAIT_MS; !p; await sleep(500), p = await adminCall(dir, "pair")) {
    s = await adminCall(dir, "status");
    const old = s ? null : oldHost(dir);
    if (old) throw new Error(isOld(dir, old));
    if (s?.waiting) throw new Error(`Sagebrush on ${dir} isn't up yet: ${s.waiting.why}. It starts by itself once it can`);
    if (Date.now() > until || (!s && !startsBySelf(dir))) throw new Error(s ? `Sagebrush running on ${dir} (${s.version}) didn't make a link: try again in a moment` : notRunning(dir));
    if (!told) console.error("Waiting for Sagebrush to start.");
    told = true;
  }
  // (refused by its relay, and with no port of its own: there's no way in, so no link that couldn't work)
  if (p.off && !p.off.down && !p.port) throw new Error(`no pairing link: nobody could reach this computer with it. ${relayOffText(p, dir)}`);
  say(linkText(p, { dir, away: awayFrom(), user: userName() }));
  say(`For another link (each new one ends the one before):${lines(command(dir, "pair"))}`);
}

/** What came of a start or a restart. */
type Back = { is: "up" | "waiting" | "cancelled"; s: HostStatus } | { is: "old"; version: string | null; s: { waiting?: undefined } } | { is: "later" | "gone"; s: { waiting?: undefined } };
/** How long a host may wait for its port after a start before that's what's said of it (the port is often free again in a
 *  moment). */
const PORT_MS = 8000;
/** The process the service manager has for a host now (0: none, or it can't say). */
const pidNow = (s: Service): number => Number((platform === "linux"
  ? run(["systemctl", "--user", "show", `${s.name}.service`, "-p", "MainPID", "--value"]).out.trim()
  : /\bpid = (\d+)/.exec(run(["launchctl", "print", target(s.name)]).out)?.[1]) || 0);
/** The host answering as another process than `not`, or null after `ms`; or later, while it's one process that goes on
 *  starting (a busy machine): one that ends, and is started again, isn't up by then. */
export async function waitUp(dir: string, not: number | undefined, ms: number, svc: Service): Promise<Back | null> {
  let since = 0, pid = 0, same = 0;
  const at = Date.now(), slow = () => { const p = pidNow(svc); if (p !== pid) { pid = p; same = Date.now(); } return !!p && Date.now() - same > ms / 3; };
  for (let next = at + ms / 2; ; await sleep(250)) {
    const now = Date.now(), look = now >= next;
    if (look) next = now + 2000;
    const going = look && slow();
    if (now - at >= BACK_MS || (now - at >= ms && look && !going)) break;
    const s = await adminCall(dir, "status", {}, 2000), old = s ? null : oldHost(dir);
    if (old && old.pid !== not) return { is: "old", version: old.version, s: {} };
    if (!s || s.pid === not) continue;
    if (!s.waiting) return { is: "up", s };
    if (Date.now() - (since ||= Date.now()) > PORT_MS) return { is: "waiting", s };
  }
  return null;
}
/** How long a host that ended may take to be back: a version that won't start, or hangs (starter.ts TRIAL_SECONDS, each
 *  time), has its starts counted and is gone back from within it. */
const BACK_MS = 330_000;
/** What comes of the restart into `to` asked of the host that's process `pid` (said here, but for one that came up as
 *  asked or never did). */
async function waitRestart(dir: string, pid: number, to: string, seconds: number, what: "upgrade" | "rollback" | "restart"): Promise<Back> {
  const until = Date.now() + seconds * 1000;
  let last = "", gone = 0, since = 0, blocked: HostStatus | null = null, holding = 0;
  while (Date.now() < until && !(gone && Date.now() - gone > BACK_MS)) {
    await sleep(1000);
    const s = await adminCall(dir, "status"), old = s ? null : oldHost(dir);
    if (old && old.pid !== pid) return { is: "old", version: old.version, s: {} };
    // (one that waited for its port, and then ended: it got the port, and couldn't start)
    if (!s) { blocked = null; since = 0; }
    if (s && s.pid !== pid) {
      gone = 0;
      if (!s.waiting) return { is: "up", s };
      if (Date.now() - (since ||= Date.now()) > PORT_MS) return { is: "waiting", s };
      blocked = s;
      continue;
    }
    // (the same host, no longer draining: the upgrade was cancelled, or didn't go ahead)
    if (s && !s.draining) {
      say(`The ${what} to ${to} didn't go ahead (cancelled, or it no longer checked out): still sagebrush-host ${s.version}.`);
      return { is: "cancelled", s };
    }
    if (s) { gone = 0; holding = s.draining!.paused ? 0 : s.notebooks ?? 0; } else gone ||= Date.now();
    const line = s ? `waiting for ${waitsFor(s)}` : "restarting…";
    if (line !== last) { say(line); last = line; }
  }
  // (restarted already, and waiting for its port: nothing more comes of its turns)
  if (blocked) return { is: "waiting", s: blocked };
  if (gone) return { is: "gone", s: {} };
  say(`Not restarted yet: it still will, once ${holding ? `${holding} notebook(s) that hold variables are closed (at most a day), and its turns end` : "its turns end"}. To see:${lines(command(dir, "upgrade", "--status"))}`);
  return { is: "later", s: {} };
}

export async function upgradeCli(argv: string[], rollback = false) {
  const { got, rest } = takeOpts(argv, ["--dir", "--wait"], ["--now", "--cancel", "--status", "--check", "--no-wait"]);
  if (rest.length) throw new Error(`${rollback ? "rollback" : "upgrade"} doesn't know ${rest.join(" ")}`);
  const dir = expand(String(got["--dir"] ?? defaultDir()));
  const s0 = await adminCall(dir, "status");
  if (!s0) {
    const old = oldHost(dir);
    if (old) throw new Error(isOld(dir, old));
    // (no host running: --status says so, read only; --check and --cancel need one; a plain rollback switches the links)
    if (got["--status"]) {
      const L = layout(dir);
      say(isInstalled(dir) ? `No sagebrush-host is running on ${dir}. bin/current is ${linkVersion(L.current)}${linkVersion(L.previous) ? `, bin/previous ${linkVersion(L.previous)}` : ""}.` : `No sagebrush-host is installed or running on ${dir}.`);
      process.exitCode = 1;
      return;
    }
    if (got["--check"] || got["--cancel"]) throw new Error(notRunning(dir));
    if (rollback && isInstalled(dir)) {
      // (no host running: the links switched, for its next start)
      const prev = linkVersion(layout(dir).previous);
      if (!prev) throw new Error(`there's no previous version in ${dir}/bin`);
      const r = switchTo(dir, prev);
      say(`Sagebrush isn't running on ${dir}. bin/current is now ${prev} (it was ${r.from}); it runs when Sagebrush next starts.`);
      return;
    }
    throw new Error(notRunning(dir));
  }
  if (got["--status"]) { say(showStatus(s0)); say(sizeWords(sizes(dir))); return; }
  if (got["--check"]) {
    const s = await adminCall(dir, "check", {}, DOWNLOAD_MS + 600_000);
    say(s ? showStatus(s) : "the check failed");
    if (!s || /^error\b/.test(s.status)) process.exitCode = 1;
    return;
  }
  const r = await adminCall(dir, "upgrade", { when: got["--now"] ? "now" : "idle", ...(rollback ? { rollback: true } : {}), ...(got["--cancel"] ? { cancel: true } : {}) });
  if (!r) throw new Error("Sagebrush didn't answer");
  if (!r.ok) { console.error(r.error); process.exitCode = 1; return; }
  if (got["--cancel"]) { say("Upgrade cancelled: what waited for it goes on."); return; }
  const what = rollback ? "rollback" : "upgrade", to = r.to ?? "";
  // (when idle, it waits first for the notebooks that hold variables, then for the turns)
  const waits = got["--now"] ? "" : r.stopped ? "waiting until everything here goes on, as it's stopped now. To restart now, and end the programs that stand still" : r.notebooks ? `waiting, at most a day, for ${r.notebooks} notebook(s) that hold variables to be closed. To restart now, and lose those variables` : r.waiting ? `waiting for ${r.waiting} running turn(s) to end. To stop them` : "";
  say(`${rollback ? "Rolling back" : "Upgrading"} ${s0.version} → ${to}${waits ? `: ${waits}:${lines(command(dir, what, "--now"))}` : got["--now"] && r.notebooks ? `. ${r.notebooks} notebook(s) lose their variables.` : "."}`);
  if (got["--no-wait"]) return;
  const b = await waitRestart(dir, s0.pid, to, Number(got["--wait"] ?? 3600), what);
  const v = b.is === "up" ? b.s.version : b.is === "old" ? b.version : null;
  if (v === to) return say(`Restarted: sagebrush-host ${to}.`);
  if (v !== null) say(`Restarted as ${v}, not ${to}${b.is === "up" && b.s.note ? ` (${b.s.note.text})` : ""}.`);
  if (b.is === "waiting") say(`Restarted, but it isn't up yet: ${b.s.waiting!.why}. It starts by itself once it can.`);
  if (b.is === "gone") say("Sagebrush ended, and hasn't come back.");
  process.exitCode = 1;
}
