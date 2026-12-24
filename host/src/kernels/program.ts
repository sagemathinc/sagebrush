// The sagebrush program notebooks need, installed by the host once the person says yes in the page (kernel.install), so
// nobody needs a terminal for it. One version, tested with this host, is named in program.json with each platform's file,
// size and SHA-256: this source is in the host's own signed executable, so its signature covers them too.
//   - The file comes from Sagebrush's release address. Its size and hash are checked while it's downloaded and at its end
//     (release/upgrade.ts downloadVerified) before anything reads it.
//   - It's unpacked with xz, or Python's lzma where there's no xz (macOS has none by default), run once as `--version`,
//     which must say the pinned version, and then moved into place whole: <host folder>/agents/sagebrush-<version>/.
//     Never system-wide, never over a sagebrush of the person's own, nor over anything else that has that name.
import { spawn } from "node:child_process";
import { accessSync, closeSync, constants, existsSync, lstatSync, mkdirSync, openSync, readdirSync, renameSync, rmdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { agentEnv } from "../agents/turn.ts";
import { compareVersions, downloadVerified, platformKey, type FileEntry } from "../release/upgrade.ts";
import PINNED from "./program.json";

export type Pinned = { version: string; files: Record<string, FileEntry> };
export const RELEASES = "https://get.sagebrush.space/releases";
const DIR_RE = /^sagebrush-(\d+\.\d+\.\d+)$/, EXE = "sagebrush";

/** A folder being unpacked: one left when the host ended meanwhile is removed at its next start. */
const TMP_RE = /^\.install-sagebrush-\d+-\d+$/, TMP_FILES = ["sagebrush.xz", "sagebrush.xz.part", EXE];
/** A program this user can run. */
const runs = (p: string) => { try { accessSync(p, constants.X_OK); return lstatSync(p).isFile(); } catch { return false; } };
/** `p` removed if it's a real folder with these files in it and nothing else; whether it's gone. */
function removeOnly(p: string, names: string[]): boolean {
  try {
    if (!lstatSync(p).isDirectory()) return false;
    if (readdirSync(p).some((n) => !names.includes(n) || !lstatSync(join(p, n)).isFile())) return false;
    for (const n of names) rmSync(join(p, n), { force: true });
    rmdirSync(p);
    return true;
  } catch (e) { return (e as NodeJS.ErrnoException).code === "ENOENT"; }
}
/** The host's own copy of the program, the newest if there are several; null: none. */
export function ownCopy(dir: string): string | null {
  let names: string[] = [];
  try { names = readdirSync(join(dir, "agents")); } catch {}
  const vs = names.map((n) => DIR_RE.exec(n)?.[1]).filter((v): v is string => !!v && runs(join(dir, "agents", `sagebrush-${v}`, EXE)));
  const v = vs.sort((a, b) => compareVersions(b, a))[0];
  return v ? join(dir, "agents", `sagebrush-${v}`, EXE) : null;
}

export type Install = { version: string; /** bytes to download, and here so far */ size: number; got: number; state: "none" | "installing" | "installed" | "failed"; error?: string };
export type ProgramOptions = {
  dir: string; log: (s: string) => void;
  /** for tests: another pin, address, platform */
  pinned?: Pinned; url?: string; platform?: string;
};

function run(argv: string[], ms: number, out: number | "pipe" = "pipe"): Promise<{ code: number | null; text: string; out: string }> {
  return new Promise((resolve) => {
    const p = spawn(argv[0], argv.slice(1), { stdio: ["ignore", out, "pipe"], env: agentEnv() as NodeJS.ProcessEnv });
    let text = "", said = "";
    const add = (b: Buffer) => { text = (text + b.toString()).slice(-2000); };
    p.stdout?.on("data", (b: Buffer) => { if (said.length < 2000) said += b.toString(); });
    const timer = setTimeout(() => p.kill("SIGKILL"), ms);
    p.stdout?.on("data", add); p.stderr?.on("data", add);
    // (null: there's no such program)
    p.on("error", (e) => { clearTimeout(timer); resolve({ code: null, text: e.message, out: "" }); });
    p.on("close", (code) => { clearTimeout(timer); resolve({ code: code ?? -1, text: text.trim(), out: said.trim() }); });
  });
}
const UNLZMA = "import lzma, shutil, sys\nwith lzma.open(sys.argv[1]) as i: shutil.copyfileobj(i, sys.stdout.buffer)";

export function notebookProgram(o: ProgramOptions) {
  const pinned = o.pinned ?? (PINNED as Pinned), file = pinned.files[o.platform ?? platformKey()] as FileEntry | undefined;
  const root = join(o.dir, "agents"), home = join(root, `sagebrush-${pinned.version}`), exe = join(home, EXE);
  let running: Promise<void> | null = null, tmp = "", error: string | undefined;
  // (one host runs on a folder, so none of these is being filled now)
  try { for (const n of readdirSync(root)) if (TMP_RE.test(n)) removeOnly(join(root, n), TMP_FILES); } catch {}
  /** Room for it: its folder is there only with an earlier copy of the program in it (one that can't be run), which goes. */
  const clear = () => { if (!removeOnly(home, [EXE])) throw new Error(`there's something else at ${home}: move it away, then try again`); };

  async function install(f: FileEntry) {
    // (said before the download, not after it)
    if (existsSync(home) && (!lstatSync(home).isDirectory() || readdirSync(home).some((n) => n !== EXE))) clear();
    tmp = join(root, `.install-sagebrush-${process.pid}-${Date.now()}`);
    try {
      mkdirSync(tmp, { recursive: true, mode: 0o700 });
      const xz = join(tmp, "sagebrush.xz"), next = join(tmp, EXE);
      await downloadVerified(`${o.url ?? RELEASES}/v${pinned.version}/${f.name}`, f, xz);
      const unpack = async (argv: string[]) => { const fd = openSync(next, "w", 0o700); try { return await run(argv, 300_000, fd); } finally { closeSync(fd); } };
      let r = await unpack(["xz", "-dc", xz]);
      if (r.code === null) r = await unpack(["python3", "-I", "-c", UNLZMA, xz]);
      if (r.code === null) throw new Error("unpacking it needs xz or python3 on this computer (Debian and Ubuntu: apt install xz-utils; macOS: brew install xz)");
      if (r.code !== 0) throw new Error(`it couldn't be unpacked: ${r.text.slice(-300)}`);
      rmSync(xz);
      const v = await run([next, "--version"], 60_000);
      if (v.code !== 0 || /^sagebrush v?(\S+)(\s|$)/.exec(v.out)?.[1] !== pinned.version) throw new Error(`the new program doesn't run here: ${v.text.slice(-300) || `status ${v.code}`}`);
      clear();
      renameSync(tmp, home);
      o.log(`[notebooks] installed sagebrush ${pinned.version} in ${home}`);
    } finally { rmSync(tmp, { recursive: true, force: true }); tmp = ""; }
  }
  const got = (size: number) => { if (!running || !tmp) return 0; try { return statSync(join(tmp, "sagebrush.xz.part")).size; } catch { return existsSync(join(tmp, EXE)) ? size : 0; } };

  return {
    /** What there is to install on this computer; null: no build for it. */
    offer: () => (file ? { version: pinned.version, size: file.size } : null),
    /** How the installing goes; with `start`, it's begun (one at a time, and not again once it's there). */
    install(start: boolean): Install | null {
      if (!file) return null;
      if (start && !running && !runs(exe)) {
        error = undefined;
        running = install(file).catch((e) => { error = (e as Error).message; o.log(`[notebooks] sagebrush ${pinned.version} wasn't installed: ${error}`); }).finally(() => { running = null; });
      }
      const state = running ? "installing" : runs(exe) ? "installed" : error ? "failed" : "none";
      return { version: pinned.version, size: file.size, got: state === "installed" ? file.size : got(file.size), state, ...(state === "failed" ? { error } : {}) };
    },
  };
}
