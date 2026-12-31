// The tools with which an agent looks at its own work, and shows it: latex_build (a .tex built as the LaTeX editor shows
// it: its problems by file and line, and a page as a picture), notebook_check (a notebook's cells run, each error) and
// open (a file beside the chat, for the person). By address, as the file tools (file-tools.ts), with their rule for what
// may be reached.
//   - Built and run by the sagebrush program here, as the person, with their folder as its folder. The .tex or .ipynb
//     isn't changed; the build's HTML and pictures go in a temporary folder that's removed.
//   - What runs ends with the turn it's of, with the host, and in time: before Codex gives a tool up (agent-config.ts).
//   - A notebook's code runs outside whatever holds the agent's own commands back, so in a conversation that isn't on the
//     default mode it isn't run here: the agent runs the same command itself, by its program's own rules.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { shownFile, SHOWN_MAX } from "../agents/shown.ts";
import { agentEnv } from "../agents/turn.ts";
import { FsError, type Place } from "../files/place.ts";
import { OLDEST } from "../kernels/copy.ts";
import { regularBytes } from "../files/regular.ts";
import type { registerFileTools } from "./file-tools.ts";
import type { ToolImage, ToolTable } from "./table.ts";

/** A build's time, a check's at most, and what a program may print (its report is JSON) and a picture weigh. */
const LIMITS = { buildMs: 240_000, checkMs: 540_000, out: 16 << 20, picture: 3_750_000, atOnce: 3 };
const CELL_S = 60;

export type CheckToolsOptions = {
  place: Place;
  files: ReturnType<typeof registerFileTools>;
  placeName: () => string;
  /** the host's working folder */
  work: string;
  /** the sagebrush command, or why it isn't run (kernels.ts commandHere); both null: none here */
  command: () => { cmd: string[] | null; refused: string | null };
  /** whether the conversation's agent is held back (any mode but the default) */
  held: (chat: string) => boolean;
  /** a file shown in the conversation's running turn; false: none runs */
  show: (chat: string, event: Record<string, unknown>) => boolean;
  onProcess?: (pid: number | undefined, runs: boolean) => void;
  limits?: Partial<typeof LIMITS>;
};
type Ran = { out: string; err: string; late: boolean };

export function registerCheckTools(t: ToolTable, o: CheckToolsOptions) {
  const L = { ...LIMITS, ...o.limits }, { resolve, fmt, answer } = o.files;
  const running = new Map<string, () => void>();
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const last = (r: Ran) => (r.err || r.out).trim().split("\n").slice(-3).join(" ").slice(0, 400);

  /** The program, run once for `chat`: what it printed. It leads a group of its own, all of which ends with it. */
  function sagebrush(chat: string, args: string[], cwd: string, ms: number, /** its own folder for what's made on the way, removed after */ tmp?: string): Promise<Ran> {
    const { cmd, refused } = o.command();
    if (refused) throw new FsError(`this can't be done here, and the person has to change it: ${refused}`);
    if (!cmd) throw new FsError(`the sagebrush program isn't on this computer${OLDEST ? `, or only one older than ${OLDEST}` : ""}, so this can't be done here (the person installs it: curl -fsSL https://get.sagebrush.space/install.sh | sh)`);
    if (running.has(chat)) throw new FsError("another build or check of yours is still running: wait for it");
    if (running.size >= L.atOnce) throw new FsError(`${running.size} builds and checks are running on this computer now: try again in a while`);
    return new Promise((done, fail) => {
      const p = spawn(cmd[0], [...cmd.slice(1), ...args], { cwd, stdio: ["ignore", "pipe", "pipe"], detached: true, env: { ...agentEnv(), ...(tmp ? { TMPDIR: tmp } : {}) } as NodeJS.ProcessEnv });
      const out: Buffer[] = [];
      let size = 0, err = "", late = false, over = false;
      const kill = () => { if (p.pid) try { process.kill(-p.pid, "SIGKILL"); } catch {} };
      const end = (f: () => void) => { if (over) return; over = true; clearTimeout(timer); kill(); running.delete(chat); o.onProcess?.(p.pid, false); f(); };
      const stop = (said: string) => end(() => fail(new FsError(said)));
      const timer = setTimeout(() => { late = true; kill(); }, ms);
      running.set(chat, () => stop("stopped: the turn it was for ended"));
      o.onProcess?.(p.pid, true);
      p.stdout!.on("data", (b: Buffer) => { size += b.length; if (size > L.out) return stop("it printed more than Sagebrush reads"); out.push(b); });
      p.stderr!.on("data", (b: Buffer) => { err = (err + b.toString()).slice(-8000); });
      p.on("error", (e) => stop(`${cmd[0]} couldn't be run (${(e as NodeJS.ErrnoException).code ?? "error"})`));
      p.on("close", () => end(() => done({ out: Buffer.concat(out).toString("utf8"), err, late })));
      // (what it left running may hold its output open: a moment after it ended, that's ended too)
      p.on("exit", () => setTimeout(kill, 200));
    });
  }
  const report = (r: Ran): any => { try { return JSON.parse(r.out); } catch { return null; } };
  /** A file argument of one kind, reachable and a file. */
  function fileOf(arg: unknown, ext: RegExp, not: string) {
    const r = resolve(arg);
    if (!ext.test(r.abs)) throw new FsError(`${r.addr} ${not}`);
    const st = o.place.stat(r.abs);
    if ((st.target ?? st.kind) !== "file" || !statSync(r.abs).isFile()) throw new FsError(`${r.addr} isn't a file`);
    return r;
  }
  const ADDR = { type: "string", description: "an address: <host>:~/path (under the home folder) or <host>:/path" };

  t.register({
    name: "latex_build",
    description: "Build a .tex file and see it, as the person's LaTeX editor shows it: whether it built, each error and warning with its file and line, how many pages (or beamer frames), and one of them as a picture (page: which; the first if you don't say). Nothing is written beside the document. After you change a .tex, build it, look at the page, and tell the person what the build said.",
    inputSchema: { type: "object", properties: { path: ADDR, page: { type: "integer" } }, required: ["path"], additionalProperties: false },
    handler: answer(async (a, chat) => {
      const r = fileOf(a.path, /\.tex$/i, "isn't a .tex file: latex_build builds LaTeX documents (notebook_check checks a notebook)"), dir = dirname(r.abs);
      const tmp = mkdtempSync(join(tmpdir(), "sb-latex-build-"));
      try {
        mkdirSync(join(tmp, "out"));
        const run = await sagebrush(chat, ["latex", "render", r.abs, "-o", join(tmp, "out", "doc.html"), "--png", join(tmp, "png"), "--json"], dir, L.buildMs), j = report(run);
        if (!j?.check) throw new FsError(`the build didn't finish${run.late ? " in time" : ""}: ${last(run)}`);
        const probs: any[] = Array.isArray(j.check.problems) ? j.check.problems : [], shots: any[] = Array.isArray(j.png?.pages) ? j.png.pages : [];
        const errors = probs.filter((p) => p.severity === "error").length, unit = j.check.class === "beamer" ? "frame" : "page";
        const where = (f: unknown) => (typeof f === "string" && f ? fmt({ place: o.placeName(), path: join(dir, f) }) : r.addr);
        const want = Math.min(Math.max(1, Number(a.page) || 1), Math.max(1, shots.length)), shot = shots[want - 1]?.file, images: ToolImage[] = [];
        // (only a picture this build made)
        if (typeof shot === "string" && shot.startsWith(join(tmp, "png") + sep) && existsSync(shot)) { const b = regularBytes(shot, L.picture); if (b) images.push({ data: b.toString("base64"), mimeType: "image/png" }); }
        return {
          text: [
            `${errors ? "Built with errors" : "Built"}: ${r.addr}: ${plural(errors, "error")}, ${plural(probs.length - errors, "warning")}; ${shots.length ? plural(shots.length, unit) : `${unit}s not drawn${j.png?.error ? ` (${String(j.png.error).slice(0, 200)})` : ""}`}.`,
            ...probs.slice(0, 60).map((p) => `${where(p.file)}:${p.line ?? "-"}: ${p.severity}: ${p.message}`), ...(probs.length > 60 ? [`… and ${probs.length - 60} more`] : []),
            ...(images.length ? [`(${unit} ${want} of ${shots.length} is the picture here: look at it)`] : []),
          ].join("\n"),
          images,
        };
      } finally { rmSync(tmp, { recursive: true, force: true }); }
    }),
  });

  t.register({
    name: "notebook_check",
    description: "Run the code cells of a notebook (.ipynb) as its Run does, in its folder, and hear which failed and why. The file isn't changed: no outputs are written into it. timeout_s: how long one cell may take (60 if you don't say). After you change a notebook, check it and tell the person what it said.",
    inputSchema: { type: "object", properties: { path: ADDR, timeout_s: { type: "integer" } }, required: ["path"], additionalProperties: false },
    handler: answer(async (a, chat) => {
      const r = fileOf(a.path, /\.ipynb$/i, "isn't a notebook (.ipynb): latex_build builds a .tex, and a script runs with sagebrush");
      const secs = Math.min(Math.max(1, Number(a.timeout_s) || CELL_S), 500);
      if (o.held(chat)) throw new FsError(`the person holds back what you may do here, so run it yourself: sagebrush notebook run '${r.abs.replaceAll("'", "'\\''")}' --json --timeout ${secs}`);
      const run = await sagebrush(chat, ["notebook", "run", r.abs, "--json", "--timeout", String(secs)], dirname(r.abs), L.checkMs), j = report(run);
      if (!Array.isArray(j?.cells)) throw new FsError(`the check didn't finish${run.late ? " in time" : ""}: ${last(run)}`);
      const bad = j.cells.filter((x: any) => x?.status !== "ok");
      return [
        `${bad.length ? "Checked, with problems" : "Checked"}: ${r.addr}: ${plural(j.cells.length, "code cell")} (${String(j.mode ?? "python")}), ${bad.length ? `${bad.length} not fine` : "none failed"}.`,
        ...bad.slice(0, 20).map((x: any) => `cell ${x.n}: ${x.status}${x.error ? `: ${String(x.error).trim().split("\n").at(-1)!.slice(0, 300)}` : ""}`), ...(bad.length > 20 ? [`… and ${bad.length - 20} more`] : []),
      ].join("\n");
    }),
  });

  t.register({
    name: "open",
    description: "Show the person a file, beside this chat. Then name it by its address in your message.",
    inputSchema: { type: "object", properties: { path: ADDR }, required: ["path"], additionalProperties: false },
    handler: answer((a, chat) => {
      const r = resolve(a.path), st = o.place.stat(r.abs);
      // (a pipe or a device is none, though it's listed as one)
      if ((st.target ?? st.kind) !== "file" || !statSync(r.abs).isFile()) throw new FsError(`${r.addr} isn't a file: only a file is shown beside the chat`);
      // (as the page finds it: by its real path where that's in the home folder too, or in the working folder)
      const real = realpathSync(r.abs), root = realpathSync(o.work), under = (p: string, d: string) => { const x = relative(d, p); return !!x && x !== ".." && !x.startsWith(`..${sep}`); };
      const shared = [real, r.abs].find((p) => under(p, o.place.home)), abs = shared ?? real;
      // (in the home folder the page reads the file itself; elsewhere it can't, and has the text that goes with this)
      const text = !shared && st.size <= SHOWN_MAX && regularBytes(real, SHOWN_MAX)?.includes(0) === false, ev = shownFile(abs, root, text);
      if (!ev) throw new FsError(`${r.addr} can't be shown`);
      if (!o.show(chat, { ...ev, open: true })) throw new FsError("it can only be shown while your turn runs");
      return `${r.addr} is shown to the person, beside this chat.`;
    }),
  });

  return {
    /** the program run once for a conversation, by the same limits (whiteboard-tools.ts) */
    run: (chat: string, args: string[], cwd: string, tmp: string) => sagebrush(chat, args, cwd, L.checkMs, tmp),
    /** the conversation's turn ended, or it's gone */
    ended(chat: string) { running.get(chat)?.(); },
    stop() { for (const end of [...running.values()]) end(); },
  };
}
export type CheckTools = ReturnType<typeof registerCheckTools>;
