// The program of an agent outside on a computer with no host (docs/outside.md, Its program): put in place by the site's
// install.sh (`--outside`), which has checked it, and brought up to date by itself as a host is: the release's signed manifest,
// this program's own keys, its channel (release/upgrade.ts). No service and nothing as root: the agent's commands start it.
//   ~/.sagebrush-outside/.program/   versions/VERSION/sagebrush-host, bin/current, program.json (where its releases come from)
//   ~/.local/bin/sagebrush-outside   the command: a few lines of sh that run bin/current
// A new version is run once (`outside version`) before anything goes over to it; then each agent's program starts anew as that.
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { shellWord } from "../release/advice.ts";
import { builtInKeys, type Channel, isChannel } from "../release/key.ts";
import { compareVersions, defaultDir, exeOf, layout, linkVersion, switchTo, Updater } from "../release/upgrade.ts";
import { VERSION } from "../release/version.ts";
import { readState, type StateFormat, writeState } from "../state-file.ts";
import { agentsHere, askProgram, HOME, socketOf } from "./where.ts";

type Config = { url: string; channel: Channel };
const CONFIG: StateFormat<Config> = { name: "where the program's releases come from", version: 1, initial: () => { throw new Error("it wasn't installed here"); }, check: (d: any) => { if (typeof d?.url !== "string" || !isChannel(d.channel)) throw new Error("a release folder and its channel"); return d; } };
const configOf = (dir: string) => readState(join(dir, "program.json"), CONFIG);
const URL_RE = /^(https:\/\/\S+|http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/\S*)?)$/;
export const programDir = (home = HOME()) => join(home, ".program");
const MARK = "# sagebrush-outside: the program of agents outside (made by its installer)";

/** `outside install [--update-url B --channel C] [--allow-downgrade] [a command and its arguments]`. Its exit code. With no
 *  release folder it isn't brought up to date by itself: the line that installed it, run again, does that. */
export async function install(argv: string[], packaged: boolean): Promise<number> {
  let url = "", channel = "", down = false, i = 0;
  for (; i < argv.length; i++) { if (argv[i] === "--update-url") url = (argv[++i] ?? "").replace(/\/+$/, ""); else if (argv[i] === "--channel") channel = argv[++i] ?? ""; else if (argv[i] === "--allow-downgrade") down = true; else break; }
  if (!packaged) throw new Error("run install from the released program: it copies itself into its folder");
  if ((url || channel) && (!URL_RE.test(url) || !isChannel(channel))) throw new Error("install --update-url URL --channel dev|stable (install.sh gives both)");
  const dir = programDir(), was = linkVersion(layout(dir).current), exe = exeOf(dir, VERSION);
  if (was && compareVersions(VERSION, was) < 0 && !down) console.log(`${was} is here already, newer than this ${VERSION}: kept`);
  else {
    let other = false;
    mkdirSync(dirname(exe), { recursive: true, mode: 0o700 });
    chmodSync(HOME(), 0o700);
    if (!existsSync(exe) || !readFileSync(exe).equals(readFileSync(process.execPath))) { const tmp = `${exe}.tmp-${process.pid}`; other = existsSync(exe); copyFileSync(process.execPath, tmp); chmodSync(tmp, 0o755); renameSync(tmp, exe); }
    switchTo(dir, VERSION);
    // (another build of the version that's here: what runs of it would stay, as only a newer one takes its place. The next
    //  command starts it, one that waits too)
    if (other) for (const name of agentsHere()) await askProgram(socketOf(join(HOME(), name)), { cmd: "stop", v: VERSION });
  }
  if (url) writeState(join(dir, "program.json"), CONFIG, { url, channel: channel as Channel }); else rmSync(join(dir, "program.json"), { force: true });
  const now = linkVersion(layout(dir).current)!, bin = join(homedir(), ".local", "bin"), cmd = join(bin, "sagebrush-outside"), current = layout(dir).current;
  let said = `Run it as ${cmd}`;
  if (existsSync(cmd) && !readFileSync(cmd, "utf8").includes(MARK)) said = `${cmd} is another program, so it's left alone. Run this one as ${shellWord(current)} outside`;
  else {
    mkdirSync(bin, { recursive: true });
    writeFileSync(`${cmd}.tmp`, `#!/bin/sh\n${MARK}\nexec ${shellWord(current)} outside "$@"\n`, { mode: 0o755 }); renameSync(`${cmd}.tmp`, cmd);
    if ((process.env.PATH ?? "").split(delimiter).includes(bin)) said = "Run it as sagebrush-outside";
  }
  console.log(`sagebrush-outside ${now} is installed. ${said}.\n`);
  return i < argv.length ? spawnSync(current, ["outside", ...argv.slice(i)], { stdio: "inherit" }).status ?? 1 : 0;
}

/** What brings it up to date, where this program is the one installed so; null: a host's own, or run from source. */
export function updaterHere(log: (s: string) => void): { updater: Updater; /** the newer one that's ready is what runs from now on; or null */ take(): string | null; /** how that stands, for doctor */ status(): string } | null {
  const dir = programDir();
  if (defaultDir() !== dir || !existsSync(join(dir, "program.json"))) return null;
  const conf = (): Config | null => { try { return configOf(dir); } catch (e) { log((e as Error).message); return null; } }, bad: string[] = [];
  const updater = new Updater({ dir, version: VERSION, url: () => conf()?.url, keys: builtInKeys(), channel: () => conf()?.channel ?? null, failed: () => bad, log });
  return {
    updater,
    // (installed again meanwhile, from a site with no releases)
    status: () => (existsSync(join(dir, "program.json")) ? updater.status : "it isn't told where they come from any more"),
    take() {
      // (another agent's program here may have gone over to it already)
      const v = updater.ready, now = linkVersion(layout(dir).current);
      if (now && compareVersions(now, VERSION) > 0 && (!v || compareVersions(now, v) >= 0)) return now;
      if (!v) return null;
      const r = spawnSync(exeOf(dir, v), ["outside", "version"], { encoding: "utf8", timeout: 30_000 });
      if (r.status !== 0 || r.stdout.trim() !== v) { bad.push(v); log(`${v} doesn't run here: it isn't used`); return null; }
      switchTo(dir, v);
      return v;
    },
  };
}
/** `agent update`: now, and what came of it. */
export async function updateNow(): Promise<string> {
  const u = updaterHere(() => {});
  if (!u) return defaultDir() === programDir() ? "It wasn't told where newer versions come from. Run the line that installed it again." : "This program is a host's, or runs from its source: it's brought up to date with that.";
  await u.updater.check();
  const got = u.updater.ready, v = u.take();
  return v ? `${v} is here: it's what runs from the next command on.` : got ? `${got} came, but it doesn't run on this computer: this stays ${VERSION}.` : `This is ${VERSION}: ${u.updater.status}.`;
}
