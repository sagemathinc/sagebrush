// The host as a service of this user (systemd --user on Linux, a LaunchAgent on macOS), and its upgrades from the
// command line. Nothing here needs root: everything goes in the user's own folders.
//   sagebrush-host install [--dir D] [--name N] [--update-url URL] [--no-start] [host options: --relay URL, --site URL,
//                          --origin O..., --port P, --work W]
//       This executable copied to <dir>/versions/<version>/sagebrush-host, <dir>/bin/current pointing at it, the update
//       URL and the service's options kept in <dir>/config.json, a relay sign-in token (SB_RELAY_TOKEN, if set) kept in
//       <dir>/state/relay-token (0600; never in the unit, which other processes can read), the unit (or plist) written,
//       and the service started.
//   sagebrush-host uninstall [--dir D] [--name N]     the service stopped and removed (the host's folder stays)
//   sagebrush-host upgrade [--now] [--cancel] [--status] [--check] [--dir D]
//       The running host (through its admin endpoint: admin.ts) installs the version it downloaded: it drains, switches
//       bin/current, and exits for the service to start the new one.
//   sagebrush-host rollback [--now] [--dir D]          the same, to bin/previous (with no host running: the links only)
//   sagebrush-host adopt [--dir D] [--if-newer]
//       This executable copied in and made current, with no service: for a supervisor of its own (the Docker image's
//       entrypoint, which starts bin/current again whenever it exits with RESTART_CODE).
// The unit and plist are made by pure functions (systemdUnit, launchdPlist), tested on their own.
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { readState, writeState, type StateFormat } from "../state-file.ts";
import { SERVICE_ENV } from "./admin.ts";
import { compareVersions, exeOf, isInstalled, layout, linkVersion, switchTo } from "./upgrade.ts";
import { VERSION } from "./version.ts";

export const DEFAULT_NAME = "sagebrush-host";
export const NAME_RE = /^[A-Za-z0-9_.@-]{1,60}$/;
/** What the installing shell had that the host needs under the service too (its PATH, for claude, codex, gh). Never a
 *  secret: a unit file is readable by other processes of the user, and is often backed up. */
export const PASS_ENV = ["PATH", "SB_CLAUDE", "SB_CODEX", "LANG"];
export const launchdLabel = (name: string) => (name === DEFAULT_NAME ? "space.sagebrush.host" : `space.sagebrush.host.${name}`);
export const defaultDir = () => process.env.SB_HOST_DIR || join(homedir(), ".sagebrush-host");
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
/** The systemd user unit: the host at <dir>/bin/current, restarted whenever it ends (an upgrade's exit too), with no
 *  limit on restarts (a version that won't start is rolled back by its own third start). */
export function systemdUnit(s: ServiceSpec): string {
  const env = { ...s.env, [SERVICE_ENV]: "1" };
  return [
    `# ${markOf(s.dir)}`,
    "[Unit]",
    `Description=Sagebrush agent host on ${s.dir.replace(/%/g, "%%")}`,
    "StartLimitIntervalSec=0",
    "",
    "[Service]",
    "Type=simple",
    `ExecStart=${[systemdQuote(s.exec, true), ...s.args.map((a) => systemdQuote(a))].join(" ")}`,
    "Restart=always",
    "RestartSec=2",
    "UMask=0077",
    ...Object.entries(env).map(([k, v]) => envLine(k, v)),
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ].join("\n");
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
const run = (cmd: string[]) => { const r = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "pipe" }); return { ok: r.exitCode === 0, out: (r.stdout.toString() + r.stderr.toString()).trim() }; };
// (config.json is a host state file (state-file.ts): one that isn't, or one a newer host wrote, is refused and left as
//  it is, never overwritten)
export type HostConfig = { update_url?: string; service?: { name: string; args: string[]; installed: string; version: string } };
const isMap = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
export const CONFIG: StateFormat<HostConfig> = {
  name: "host config", version: 1, initial: () => ({}),
  migrations: { 0: (d) => { if (!isMap(d)) throw new Error("not an object"); return d; } },
  check: (d) => {
    if (!isMap(d)) throw new Error("not an object");
    if (d.update_url !== undefined && typeof d.update_url !== "string") throw new Error("update_url isn't a string");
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
/** This executable, as this version, in <dir>/versions/<version>/sagebrush-host (copied under a temporary name, then
 *  renamed); not copied again when the same bytes are there. */
function placeSelf(dir: string): string {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const dest = exeOf(dir, VERSION), self = resolve(process.execPath);
  if (self === dest) return dest;
  if (existsSync(dest) && statSync(dest).size === statSync(self).size && sha256Of(dest) === sha256Of(self)) return dest;
  mkdirSync(join(dest, ".."), { recursive: true, mode: 0o700 });
  copyFileSync(self, `${dest}.part`); chmodSync(`${dest}.part`, 0o755); renameSync(`${dest}.part`, dest);
  return dest;
}
const HOST_VALUE_OPTS = ["--relay", "--site", "--origin", "--port", "--work", "--name-host"];

export async function install(argv: string[]) {
  const { got, multi, rest } = takeOpts(argv, ["--dir", "--name", "--update-url", ...HOST_VALUE_OPTS], ["--no-start"]);
  if (rest.length) throw new Error(`install doesn't know ${rest.join(" ")}`);
  if (process.platform !== "linux" && process.platform !== "darwin") throw new Error("install is for Linux (systemd) and macOS (launchd)");
  if (!compiled()) throw new Error("run install from the sagebrush-host executable: it copies itself into the host's folder");
  const dir = expand(String(got["--dir"] ?? defaultDir()));
  const name = String(got["--name"] ?? DEFAULT_NAME);
  if (!NAME_RE.test(name)) throw new Error(`a service name of letters, digits, _ . @ - (not ${name})`);
  const url = got["--update-url"] ? String(got["--update-url"]).replace(/\/+$/, "") : undefined;
  if (url && !/^https:\/\/[^\s]+$/.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(url)) throw new Error(`the update URL must be https (or http on this computer): ${url}`);
  // (everything checked before anything changes: the config readable, and the unit or plist, if there, this host's own)
  const cfg = readConfig(dir);
  const f = process.platform === "linux" ? unitPath(name) : plistPath(name);
  if (existsSync(f)) {
    const owner = serviceOwner(readFileSync(f, "utf8"));
    if (owner === null || !sameFolder(owner, dir)) throw new Error(owner ? `the service ${name} is the host in ${owner}, not ${dir}: choose another --name, or uninstall that one first (sagebrush-host uninstall --dir ${owner})` : `${f} wasn't written by sagebrush-host: left as it is (choose another --name)`);
  }
  // (one service per host folder: installing it again under another name while the first is still installed would leave
  //  that one running with no record to manage it by; the same folder however it's spelled: a symlink to it, a .., the
  //  folder it's run from)
  const was = cfg.service?.name;
  if (was && was !== name && NAME_RE.test(was)) {
    const wf = process.platform === "linux" ? unitPath(was) : plistPath(was);
    const wo = existsSync(wf) ? serviceOwner(readFileSync(wf, "utf8")) : null;
    if (wo !== null && sameFolder(wo, dir)) throw new Error(`the host in ${dir} is already installed as the service ${was}: uninstall it first (sagebrush-host uninstall --dir ${dir}), or install again with --name ${was}`);
  }
  placeSelf(dir);
  switchTo(dir, VERSION);
  const L = layout(dir);
  if (url) cfg.update_url = url;
  // (the host's options under the service: its folder, and what was given here; a folder given as a path made absolute
  //  from where this was run, as the person meant it)
  const args = ["--dir", dir];
  for (const k of HOST_VALUE_OPTS) for (const v of multi[k] ?? []) args.push(k === "--name-host" ? "--name" : k, k === "--work" ? expand(v) : v);
  const env: Record<string, string> = {};
  for (const k of PASS_ENV) if (process.env[k]) env[k] = process.env[k]!;
  if (process.env.SB_RELAY_TOKEN) {
    const f = relayTokenFile(dir);
    mkdirSync(join(f, ".."), { recursive: true, mode: 0o700 });
    writeFileSync(`${f}.tmp`, process.env.SB_RELAY_TOKEN.trim() + "\n", { mode: 0o600 });
    renameSync(`${f}.tmp`, f);
  }
  cfg.service = { name, args, installed: new Date().toISOString(), version: VERSION };
  writeConfig(dir, cfg);
  const log = join(dir, "logs", "host.log");
  const spec: ServiceSpec = { exec: L.current, args, env, dir, name, log };
  const start = !got["--no-start"];
  console.log(`Installed sagebrush-host ${VERSION} in ${dir}: ${L.current} -> versions/${VERSION}/sagebrush-host`);
  console.log(cfg.update_url ? `New versions download from ${cfg.update_url} (checked hourly; each signature checked against the key built in); \`sagebrush-host upgrade\` installs one.` : "No update URL: nothing downloads by itself (install again with --update-url URL).");
  if (process.platform === "linux") {
    mkdirSync(join(f, ".."), { recursive: true });
    writeFileSync(f, systemdUnit(spec));
    console.log(`Wrote ${f}`);
    const cmds = [["systemctl", "--user", "daemon-reload"], ["systemctl", "--user", "enable", "--now", `${name}.service`]];
    if (start) for (const c of cmds) { const r = run(c); if (!r.ok) { console.log(`${c.join(" ")} failed: ${r.out}\nThe unit is written; start it once systemd --user works here: ${cmds.map((x) => x.join(" ")).join(" && ")}`); process.exitCode = 1; return; } }
    else console.log(`To start it: ${cmds.map((x) => x.join(" ")).join(" && ")}`);
    console.log(`${start ? "Started. " : ""}Its pairing link and log: journalctl --user -u ${name} -f`);
    console.log(`To keep it running while you're logged out (and start at boot): loginctl enable-linger ${process.env.USER ?? "$USER"}`);
  } else {
    const label = launchdLabel(name), uid = process.getuid?.() ?? 0;
    mkdirSync(join(f, ".."), { recursive: true }); mkdirSync(join(dir, "logs"), { recursive: true, mode: 0o700 });
    writeFileSync(f, launchdPlist(spec));
    console.log(`Wrote ${f}`);
    if (start) {
      run(["launchctl", "bootout", `gui/${uid}/${label}`]);
      let r = run(["launchctl", "bootstrap", `gui/${uid}`, f]);
      if (!r.ok) r = run(["launchctl", "load", "-w", f]);
      if (!r.ok) { console.log(`launchctl couldn't load it: ${r.out}\nTry: launchctl bootstrap gui/${uid} ${f}`); process.exitCode = 1; return; }
    } else console.log(`To start it: launchctl bootstrap gui/${uid} ${f}`);
    console.log(`${start ? "Started. " : ""}Its pairing link and log: ${log} (tail -f it)`);
  }
}

/** sagebrush-host adopt [--dir D]: this executable made the host's current version, as install lays it out, and nothing
 *  else (no service written or started, config.json untouched). Idempotent. */
export async function adopt(argv: string[]) {
  const { got, rest } = takeOpts(argv, ["--dir"], ["--if-newer"]);
  if (rest.length) throw new Error(`adopt doesn't know ${rest.join(" ")}`);
  if (process.platform === "win32") throw new Error("adopt is for Linux and macOS");
  if (!compiled()) throw new Error("run adopt from the sagebrush-host executable: it copies itself into the host's folder");
  const dir = expand(String(got["--dir"] ?? defaultDir()));
  const before = linkVersion(layout(dir).current);
  // (--if-newer: a supervisor's start (the Docker entrypoint): never back over a version the host upgraded itself to)
  if (got["--if-newer"] && before && !(compareVersions(VERSION, before) > 0)) { console.log(`sagebrush-host ${before} is current in ${dir}; this one (${VERSION}) isn't newer`); return; }
  placeSelf(dir);
  const was = before;
  if (was === VERSION) { console.log(`sagebrush-host ${VERSION} is already current in ${dir}`); return; }
  switchTo(dir, VERSION);
  console.log(`sagebrush-host ${VERSION} is now current in ${dir}${was ? ` (it was ${was}, now bin/previous)` : ""}`);
}

/** sagebrush-host uninstall [--dir D] [--name N] [--force]: the service of the host in D stopped and removed. Only a
 *  unit or plist written for D is touched; if the service won't stop, nothing is removed (--force removes it anyway). */
export async function uninstall(argv: string[]) {
  const { got, rest } = takeOpts(argv, ["--dir", "--name"], ["--force"]);
  if (rest.length) throw new Error(`uninstall doesn't know ${rest.join(" ")}`);
  if (process.platform !== "linux" && process.platform !== "darwin") throw new Error("uninstall is for Linux and macOS");
  const dir = expand(String(got["--dir"] ?? defaultDir()));
  const cfg = readConfig(dir);
  if (!cfg.service) throw new Error(`no host service is installed from ${dir} (its config.json names none): nothing removed`);
  const name = String(got["--name"] ?? cfg.service.name ?? DEFAULT_NAME);
  if (!NAME_RE.test(name)) throw new Error(`not a service name: ${name}`);
  // (only the service this folder's record names: another name (a typo, say) changes nothing, so the installed one stays
  //  manageable)
  if (name !== cfg.service.name) throw new Error(`the host in ${dir} is installed as the service ${cfg.service.name}, not ${name}: nothing removed (sagebrush-host uninstall --name ${cfg.service.name})`);
  const f = process.platform === "linux" ? unitPath(name) : plistPath(name);
  if (existsSync(f)) {
    const owner = serviceOwner(readFileSync(f, "utf8"));
    if (owner === null || !sameFolder(owner, dir)) throw new Error(owner ? `the service ${name} is the host in ${owner}, not ${dir}: left as it is` : `${f} wasn't written by sagebrush-host: left as it is`);
    // (stopped first: one that won't stop is left installed, so it can still be managed)
    const r = process.platform === "linux"
      ? run(["systemctl", "--user", "disable", "--now", `${name}.service`])
      : run(["launchctl", "bootout", `gui/${process.getuid?.() ?? 0}/${launchdLabel(name)}`]);
    const notLoaded = process.platform === "darwin" && /No such process|Could not find|not find service|Boot-out failed: (3|36|113)\b/i.test(r.out);
    if (!r.ok && !notLoaded && !got["--force"]) {
      process.exitCode = 1;
      console.error(`The service ${name} didn't stop (${r.out || "no reason given"}): nothing removed. Stop it yourself (${process.platform === "linux" ? `systemctl --user disable --now ${name}` : `launchctl bootout gui/$(id -u)/${launchdLabel(name)}`}), then run uninstall again, or run it with --force.`);
      return;
    }
    rmSync(f);
    console.log(`Removed ${f}`);
    if (process.platform === "linux") run(["systemctl", "--user", "daemon-reload"]);
  } else console.log(`No ${f}`);
  delete cfg.service;
  writeConfig(dir, cfg);
  console.log(`The host's folder ${dir} is still there (its conversations, versions/ and bin/).`);
}

// ---- upgrade and rollback, through the running host's admin endpoint
export async function adminCall(dir: string, path: string, body: unknown = {}, timeoutMs = 10_000): Promise<any> {
  let a: any;
  try { a = JSON.parse(readFileSync(layout(dir).admin, "utf8")); } catch { return null; }
  if (!Number.isInteger(a?.port) || typeof a?.token !== "string") return null;
  try {
    const res = await fetch(`http://127.0.0.1:${a.port}/admin/${path}`, { method: "POST", headers: { authorization: `Bearer ${a.token}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    return res.ok ? await res.json() : null;
  } catch { return null; }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const showStatus = (s: any) => `sagebrush-host ${s.version} on ${s.dir}: ${s.status}${s.service ? ", under its service" : ", not under a service"}${s.draining ? `; restarting for ${s.draining.to} (${s.draining.when}, waiting for ${s.draining.waiting} turn(s))` : ""}${s.note ? `\n  ${s.note.text}` : ""}`;

export async function upgradeCli(argv: string[], rollback = false) {
  const { got, rest } = takeOpts(argv, ["--dir", "--wait"], ["--now", "--cancel", "--status", "--check", "--no-wait"]);
  if (rest.length) throw new Error(`${rollback ? "rollback" : "upgrade"} doesn't know ${rest.join(" ")}`);
  const dir = expand(String(got["--dir"] ?? defaultDir()));
  const s0 = await adminCall(dir, "status");
  if (!s0) {
    // (no host running: --status says so, read only; --check and --cancel need one; a plain rollback switches the links)
    if (got["--status"]) {
      const L = layout(dir);
      console.log(isInstalled(dir) ? `No sagebrush-host is running on ${dir}. bin/current is ${linkVersion(L.current)}${linkVersion(L.previous) ? `, bin/previous ${linkVersion(L.previous)}` : ""}.` : `No sagebrush-host is installed or running on ${dir}.`);
      process.exitCode = 1;
      return;
    }
    if (got["--check"] || got["--cancel"]) throw new Error(`no sagebrush-host is running on ${dir}`);
    if (rollback && isInstalled(dir)) {
      // (no host running: the links switched, for its next start)
      const prev = linkVersion(layout(dir).previous);
      if (!prev) throw new Error(`there's no previous version in ${dir}/bin`);
      const r = switchTo(dir, prev);
      console.log(`No host running on ${dir}. bin/current is now ${prev} (it was ${r.from}); it runs when the host next starts.`);
      return;
    }
    throw new Error(`no sagebrush-host is running on ${dir}`);
  }
  if (got["--status"]) { console.log(showStatus(s0)); return; }
  if (got["--check"]) {
    const s = await adminCall(dir, "check", {}, 30 * 60_000);
    console.log(s ? showStatus(s) : "the check failed");
    if (!s || /^error\b/.test(String(s.status))) process.exitCode = 1;
    return;
  }
  const r = await adminCall(dir, "upgrade", { when: got["--now"] ? "now" : "idle", ...(rollback ? { rollback: true } : {}), ...(got["--cancel"] ? { cancel: true } : {}) });
  if (!r) throw new Error("the host didn't answer");
  if (!r.ok) { console.error(r.error); process.exitCode = 1; return; }
  if (got["--cancel"]) { console.log("Upgrade cancelled: messages are taken again."); return; }
  console.log(`${rollback ? "Rolling back" : "Upgrading"} ${s0.version} → ${r.to}${r.waiting ? `: waiting for ${r.waiting} running turn(s) to end (upgrade --now stops them)` : ""}.`);
  if (got["--no-wait"]) return;
  // (until the new version answers: its own admin endpoint, with its new token)
  const until = Date.now() + Number(got["--wait"] ?? 3600) * 1000;
  let last = "";
  while (Date.now() < until) {
    await sleep(1000);
    const s = await adminCall(dir, "status");
    if (s && s.pid !== s0.pid) {
      console.log(s.version === r.to ? `Restarted: sagebrush-host ${s.version}.` : `Restarted as ${s.version}, not ${r.to}${s.note ? ` (${s.note.text})` : ""}.`);
      if (s.version !== r.to) process.exitCode = 1;
      return;
    }
    // (the same host, no longer draining: the upgrade was cancelled, or didn't go ahead)
    if (s && s.pid === s0.pid && !s.draining) {
      console.log(`The ${rollback ? "rollback" : "upgrade"} to ${r.to} didn't go ahead (cancelled, or it no longer checked out): still sagebrush-host ${s.version}.`);
      process.exitCode = 1;
      return;
    }
    const line = s ? (s.draining ? `waiting for ${s.draining.waiting} turn(s)` : "") : "restarting…";
    if (line && line !== last) { console.log(line); last = line; }
  }
  console.log("Still not restarted; `sagebrush-host upgrade --status` to see.");
}
