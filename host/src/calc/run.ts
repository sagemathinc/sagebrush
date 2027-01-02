// `run_python`, for an open model that may not run commands: its code runs in the notebook program of this computer, under the
// system's lock (start.ts, lock.ts), in a temporary folder of its own that goes afterwards. The files it needs are named in the call;
// the host opens them as `read` does and lays copies there, so the code itself reaches none of the person's. It ends with Stop, with
// the turn and with the host; no limit of ours ends it.
import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { noMemory, placeFor } from "../share.ts";
import type { ToolOut, ToolSpec } from "../agents/openmodel/pi.ts";
import type { Packages } from "./packages.ts";
import { NOT_STARTED, noLockHere } from "./start.ts";
import { wipe } from "./wipe.ts";

export const CALC_TOOL: ToolSpec = { name: "run_python", args: { code: { type: "string" }, language: { type: "string", enum: ["python", "sage"] }, files: { type: "array", items: { type: "string" } } }, required: ["code"],
  doc: "run Python code, or Sage code with language \"sage\" (2^3, R.<x> = QQ[], factor, integrate, EllipticCurve: for exact mathematics), and get what it prints (print what you want to see). It runs in an empty temporary folder that is deleted afterwards, with no network, no other programs and none of the person's files but those you name in files: copies of them lie in that folder under their own names. It has what this computer's Sagebrush notebooks have: for Python NumPy, and parts of pandas, scikit-learn and SymPy; an error says what isn't there. Nothing is kept from one call to the next: to keep something, print it and use write" };
export const MOST_FILES = 50, FILE_BYTES = 256 << 20, ALL_BYTES = 2 * 2 ** 30, CODE_MOST = 1 << 20, HEAD = 5000, TAIL = 3000;
/** the exit status of the first lines below, where the lock turns out not to hold */
const OPEN = 97;
/** What the program is given to run: it tries its own lock first, and reads the model's code only if that holds. */
const FIRST = (outside: string, sage: boolean) => `import os, sys
def _held():
    try: open(${JSON.stringify(outside)}).close(); return False
    except PermissionError: pass
    try: os.listdir(os.path.dirname(${JSON.stringify(outside)})); return False
    except PermissionError: pass
    return True
if not _held(): sys.stdout.flush(); os._exit(int(${OPEN}))
del _held
${sage ? `sys.argv = ["code.sage"]
load("code.sage")` : `sys.argv = ["code.py"]
with open("code.py", encoding="utf-8") as _f: _c = _f.read()
exec(compile(_c, "code.py", "exec"), {"__name__": "__main__", "__file__": "code.py", "__builtins__": __builtins__})`}
`;
const packaged = import.meta.path.startsWith("/$bunfs/") || /^[A-Z]:[\\/]~BUN[\\/]/i.test(import.meta.path);

export type CalcOptions = {
  /** the notebook program: one file, by its whole path; null: none here that will do, and what to say */ program: () => { path: string } | { no: string };
  /** a file that the model names, as it may be opened: its real path, or a throw in words for the model */ allowed: (raw: unknown) => string;
  onProcess?: (pid: number | undefined, runs: boolean) => void; log?: (s: string) => void; /** of all files of a call (tests) */ allBytes?: number; /** folders that the program may read besides (tests) */ reads?: () => string[];
  /** Sagebrush's own published packages, fetched when the code names one */ packages?: Packages;
};
/** One of the person's files, opened first and looked at then: the file that was let through is the one that's copied. */
function copyIn(raw: unknown, to: string, taken: Set<string>, o: CalcOptions, room: number): number {
  const real = o.allowed(raw), name = basename(real);
  if (["code.py", "code.sage", "start.py"].includes(name)) throw new Error(`${name}: a file by this name can't go along`);
  if (taken.has(name)) throw new Error(`two files named ${name}: one at a time`);
  const fd = openSync(real, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const s = fstatSync(fd); if (!s.isFile()) throw new Error(`${name} isn't a regular file`);
    if (s.size > FILE_BYTES) throw new Error(`${name} is ${s.size} bytes: too big to go along (${FILE_BYTES >> 20} MB at most)`);
    if (s.size > room) throw new Error(`${name}: these files together are more than ${ALL_BYTES / 2 ** 30} GB, too much to go along`);
    const at = realpathSync(`/proc/self/fd/${fd}`), now = statSync(at); if (o.allowed(at) !== at || now.ino !== s.ino || now.dev !== s.dev) throw new Error(`${name} changed just now: try again`);
    const b = Buffer.allocUnsafe(s.size); let n = 0; while (n < b.length) { const k = readSync(fd, b, n, b.length - n, n); if (!k) break; n += k; }
    writeFileSync(join(to, name), b.subarray(0, n), { mode: 0o600, flag: "wx" }); taken.add(name); return n;
  } finally { closeSync(fd); }
}
const NAMED = /^sagebrush-calc-(\d+)-/;
/** Folders that a host left here when it was ended outright, with copies of the person's files in them: gone. Another host's that still runs stay. */
export function sweep(where = tmpdir()) {
  for (const n of readdirSync(where)) { const pid = Number(NAMED.exec(n)?.[1] ?? 0); if (!pid || pid === process.pid) continue;
    try { process.kill(pid, 0); continue; } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ESRCH") continue; }
    try { const s = lstatSync(join(where, n)); if (s.isDirectory() && s.uid === process.getuid!()) wipe(join(where, n)); } catch {} }
}
/** …without the lines of a traceback that are ours, not the code's */
const ours = (s: string) => s.replace(/^(Traceback .*\n)  File "[^"\n]*start\.py"(?:.*\n)+?(?=  File "code\.(?:py|sage)")/m, "$1");
/** What comes, up to so much of its beginning and of its end. */
async function shown(from: ReadableStream<Uint8Array>): Promise<{ text: string; cut: number }> {
  const d = new TextDecoder(); let head = "", tail = "", cut = 0;
  const add = (s: string) => { const k = Math.max(0, HEAD - head.length); head += s.slice(0, k); tail += s.slice(k); if (tail.length > 4 * TAIL) { cut += tail.length - TAIL; tail = tail.slice(-TAIL); } };
  for await (const b of from) add(d.decode(b, { stream: true }));
  add(d.decode()); if (tail.length > TAIL) { cut += tail.length - TAIL; tail = tail.slice(-TAIL); }
  return { text: cut ? `${head}\n[… ${cut.toLocaleString("en-US")} characters not shown …]\n${tail}` : head + tail, cut };
}
/** (the notebook program's own, of its first start in a folder) */
const OWN_CACHE = /^deno-compile-[\w.-]+\.cache$/;
/** what it left there, by name: nothing of it is opened, and no link is followed */
const left = (dir: string, had: Set<string>) => { const l: string[] = []; for (const b of readdirSync(dir, { encoding: "buffer" })) { const n = b.toString(); if (had.has(n) || OWN_CACHE.test(n) || l.length >= 20) continue; const s = lstatSync(Buffer.concat([Buffer.from(`${dir}/`), b])); if (s.isFile()) l.push(`${JSON.stringify(n.slice(0, 100))} (${s.size} bytes)`); } return l; };

export function calculator(o: CalcOptions) {
  const running = new Set<string>(); let swept = false;
  return {
    /** Why it can't be had here; null: it can. */
    off(): string | null { const no = noLockHere(); if (no) return no; const p = o.program(); return "no" in p ? p.no : null; },
    async run(chat: string, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolOut> {
      const no = this.off(); if (no) return { text: `run_python can't be used here: ${no}.`, isError: true };
      if (typeof args.code !== "string" || !args.code.trim()) return { text: "code: the Python code to run", isError: true };
      if (args.code.length > CODE_MOST) return { text: "code: too long (1 MB at most)", isError: true };
      if (args.language !== undefined && args.language !== "python" && args.language !== "sage") return { text: 'language: "python" or "sage"', isError: true };
      const sage = args.language === "sage", code_ = sage ? "code.sage" : "code.py";
      const files = args.files === undefined ? [] : args.files; if (!Array.isArray(files) || files.length > MOST_FILES) return { text: `files: a list of paths, ${MOST_FILES} at most`, isError: true };
      if (running.has(chat)) return { text: "Your code from before still runs: one at a time", isError: true };
      signal.throwIfAborted();
      if (!swept) { swept = true; try { sweep(); } catch {} }
      running.add(chat);
      const base = realpathSync(mkdtempSync(join(tmpdir(), `sagebrush-calc-${process.pid}-`))), dir = join(base, "work");
      try {
        mkdirSync(dir, { mode: 0o700 });
        const outside = join(base, "outside"), names = new Set<string>();
        writeFileSync(outside, "", { mode: 0o600 });
        // (asked for by name only: what is fetched is fixed, whatever the code says)
        let packs: { dir: string; file: string } | null = null; const wants = o.packages?.named(args.code) ?? [];
        if (wants.length) try { packs = await o.packages!.ready(signal); } catch (e) {
          if (signal.aborted) return { text: "Stopped.", isError: true };
          return { text: `Your code names ${wants.join(", ")}, which Sagebrush fetches from sagebrush.space the first time, and that didn't work: ${(e as Error).message}. Nothing was run. Without ${wants.length > 1 ? "them" : "it"} your code can run now.`, isError: true };
        }
        let room = o.allBytes ?? ALL_BYTES; for (const f of files) room -= copyIn(f, dir, names, o, room);
        writeFileSync(join(dir, "start.py"), FIRST(outside, sage), { mode: 0o600, flag: "wx" }); writeFileSync(join(dir, code_), args.code, { mode: 0o600, flag: "wx" });
        const program = (o.program() as { path: string }).path, env = { PATH: "/usr/bin:/bin" };
        const place = placeFor([process.execPath, ...(packaged ? ["calc-run"] : [join(import.meta.dir, "start.ts"), "calc-run"]), String(process.pid), dir, program, ...(packs ? ["--pkgset", packs.file] : []), ...(sage ? ["--sage"] : []), "start.py"], { ...process.env, ...env });
        let p: ReturnType<typeof Bun.spawn>;
        try { p = Bun.spawn(place.argv, { cwd: "/", stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...env, SB_CALC_READS: JSON.stringify([...(o.reads?.() ?? []), ...(packs ? [packs.dir] : [])]) } }); } catch (e) { place.over(); throw e; }
        o.onProcess?.(p.pid, true);
        const stop = () => p.kill(9); signal.addEventListener("abort", stop, { once: true }); if (signal.aborted) stop();
        // (both pipes close only once the program itself has ended: nothing it could start holds them)
        const [out, err] = await Promise.all([shown(p.stdout as ReadableStream<Uint8Array>), shown(p.stderr as ReadableStream<Uint8Array>)]), code = await p.exited;
        signal.removeEventListener("abort", stop); o.onProcess?.(p.pid, false); const full = place.outOfMemory(); place.over();
        if (signal.aborted) return { text: "Stopped.", isError: true };
        if (code === NOT_STARTED) return { text: err.text.trim() || "The lock couldn't be put on, so nothing was run.", isError: true };
        if (code === OPEN) return { text: "The lock doesn't hold on this computer, so your code was not run.", isError: true };
        const had = new Set([...names, "start.py", code_]); let made: string[] = []; try { made = left(dir, had); } catch {}
        const missing = /ModuleNotFoundError: No module named '([\w.]{1,80})'/.exec(err.text)?.[1];
        const more = [ours(err.text).trim(), code ? (code === 137 && full ? noMemory("it") : code > 128 ? `It was ended by the system (signal ${code - 128}).` : `It ended with status ${code}.`) : "", missing ? `This needs ${missing}, which isn't on this computer, and this tool doesn't fetch it.` : "", made.length ? `It left ${made.join(", ")}: gone now. Print what you need of them.` : ""].filter(Boolean);
        return { text: [out.text.trimEnd() || (code ? "" : "(It printed nothing.)"), ...more].filter(Boolean).join("\n\n"), ...(code ? { isError: true } : {}) };
      } finally {
        running.delete(chat);
        // (what can't go is told of in the log, and tried again by the next host; the answer comes back all the same)
        // (stopped, the program may have a moment left in which it writes)
        for (let i = 0; i < 20 && signal.aborted; i++) { try { wipe(base); break; } catch { if (!existsSync(base)) break; await Bun.sleep(25); } }
        if (existsSync(base)) try { wipe(base); } catch (e) { o.log?.(`[calc] ${base} couldn't be removed: ${(e as Error).message}`); }
      }
    },
  };
}
export type Calculator = ReturnType<typeof calculator>;
