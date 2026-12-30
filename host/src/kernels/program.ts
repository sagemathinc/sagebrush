// The sagebrush program notebooks need, installed by the host once the person says yes in the page (kernel.install), so
// nobody needs a terminal for it. One version, tested with this host, is named in program.json with each platform's file,
// size and SHA-256: this source is in the host's own signed executable, so its signature covers them too.
//   - The file comes from Sagebrush's release address. Its size and hash are checked while it's downloaded and at its end
//     (release/upgrade.ts downloadVerified) before anything reads it.
//   - It's unpacked with xz, or Python's lzma where there's no xz (macOS has none by default), run once as `--version`,
//     which must say the pinned version, checked against the pin of what's unpacked (copy.ts), and then moved into place whole: <host folder>/agents/sagebrush-<version>/.
//     Never system-wide, never over a sagebrush of the person's own, nor over anything else that has that name.
import { spawn } from "node:child_process";
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentEnv } from "../agents/turn.ts";
import { downloadVerified, platformKey } from "../release/upgrade.ts";
import { EXE, know, placeOf, runsIn, sha256Of, TMP_FILES, TMP_RE, type Pinned } from "./copy.ts";
import PINNED from "./program.json";
import { startedAt } from "./started.ts";

export const RELEASES = "https://get.sagebrush.space/releases";

/** Is what filled the folder `p` over? Its process, by its id and its start (`by`), isn't running any more. */
function leftOver(p: string, pid: number): boolean {
  let by: string | null = null;
  try { by = readFileSync(join(p, "by"), "utf8"); } catch {}
  const now = startedAt(pid);
  if (now && by) return by !== now;
  if (by === null && pid === process.pid) return true;
  try { process.kill(pid, 0); return false; } catch (e) { return (e as NodeJS.ErrnoException).code === "ESRCH"; }
}
/** The folder `p` removed, if it's a real one with files of these names in it and nothing else. */
function removeOnly(p: string, names: string[]) {
  try {
    if (!lstatSync(p).isDirectory() || readdirSync(p).some((n) => !names.includes(n) || !lstatSync(join(p, n)).isFile())) return;
    for (const n of names) rmSync(join(p, n), { force: true });
    rmdirSync(p);
  } catch {}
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
  const platform = o.platform ?? platformKey(), pinned = o.pinned ?? (PINNED as Pinned), file = pinned.files[platform] as (typeof pinned.files)[string] | undefined;
  const root = join(o.dir, "agents"), home = join(root, `sagebrush-${pinned.version}`);
  know(pinned);
  let running: Promise<void> | null = null, tmp = "", error: string | undefined;
  // (folders being filled when their host ended; another host's download on this folder goes on)
  try { for (const n of readdirSync(root)) { const m = TMP_RE.exec(n); if (m && leftOver(join(root, n), Number(m[1]))) removeOnly(join(root, n), TMP_FILES); } } catch {}
  /** Its place is free, or has only the program itself (a copy that can't be run, or another platform's). */
  const check = () => { if (placeOf(home) === "other") throw new Error(`there's something else at ${home}: move it away, then try again`); };

  async function install(f: NonNullable<typeof file>) {
    // (said before the download, not after it)
    check();
    tmp = join(root, `.install-sagebrush-${process.pid}-${Date.now()}`);
    try {
      mkdirSync(tmp, { recursive: true, mode: 0o700 });
      writeFileSync(join(tmp, "by"), startedAt(process.pid) ?? "");
      const xz = join(tmp, "sagebrush.xz"), next = join(tmp, EXE);
      await downloadVerified(`${o.url ?? RELEASES}/v${pinned.version}/${f.name}`, f, xz);
      const unpack = async (argv: string[]) => { const fd = openSync(next, "w", 0o700); try { return await run(argv, 300_000, fd); } finally { closeSync(fd); } };
      let r = await unpack(["xz", "-dc", xz]);
      if (r.code === null) r = await unpack(["python3", "-I", "-c", UNLZMA, xz]);
      if (r.code === null) throw new Error("unpacking it needs xz or python3 on this host (Debian and Ubuntu: apt install xz-utils; macOS: brew install xz)");
      if (r.code !== 0) throw new Error(`it couldn't be unpacked: ${r.text.slice(-300)}`);
      rmSync(xz);
      const v = await run([next, "--version"], 300_000);
      if (v.code !== 0 || /^sagebrush v?(\S+)(\s|$)/.exec(v.out)?.[1] !== pinned.version) throw new Error(`the new program doesn't run here: ${v.text.slice(-300) || `status ${v.code}`}`);
      if (statSync(next).size !== f.exe.size || sha256Of(next) !== f.exe.sha256) throw new Error("what was unpacked isn't the program this host names");
      rmSync(join(tmp, "by"));
      check();
      if (placeOf(home) === "own") removeOnly(home, [EXE]);
      // (a folder only takes the place of an empty one: something put there meanwhile stays, and this fails)
      try { renameSync(tmp, home); } catch (e) { check(); throw e; }
      o.log(`[notebooks] installed sagebrush ${pinned.version} in ${home}`);
    } finally { rmSync(tmp, { recursive: true, force: true }); tmp = ""; }
  }
  const got = (size: number) => { if (!running || !tmp) return 0; try { return statSync(join(tmp, "sagebrush.xz.part")).size; } catch { return existsSync(join(tmp, EXE)) ? size : 0; } };

  return {
    /** What there is to install on this host; null: no build for it. */
    offer: () => (file ? { version: pinned.version, size: file.size } : null),
    /** How the installing goes; with `start`, it's begun (one at a time, and not again once it's there). */
    install(start: boolean): Install | null {
      if (!file) return null;
      if (start && !running && !runsIn(home, platform)) {
        error = undefined;
        running = install(file).catch((e) => { error = (e as Error).message; o.log(`[notebooks] sagebrush ${pinned.version} wasn't installed: ${error}`); }).finally(() => { running = null; });
      }
      const state = running ? "installing" : runsIn(home, platform) ? "installed" : error ? "failed" : "none";
      return { version: pinned.version, size: file.size, got: state === "installed" ? file.size : got(file.size), state, ...(state === "failed" ? { error } : {}) };
    },
  };
}
