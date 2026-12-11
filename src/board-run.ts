// sagebrush board run FILE [--json] [--timeout S] [--store-previews [-o OUT]]:
// every code item of a board run as the board runs it in a browser, here,
// without one, and each item's outputs or its error reported, so that an
// agent writing a board can fix what fails before handing it over.
//
// As the board runs it (web/board/code.ts): one interpreter for the board,
// in its language (BoardDoc.mode), its code items the cells of a reactive
// notebook in the board's reading order (doc.ts codeOrder), scheduled by the
// notebook's own scheduler (src/notebook-reactive.ts: dependencies,
// page-order scoping, a cell that raises cancelling what reads it), each
// run with the seed the board gives it (SHA-256 of "seed:id") and its `_`
// names its own.  The interpreter is src/notebook-session.ts in a worker
// thread, as `sagebrush notebook` runs it, in an empty directory of its own
// (a board's code has no files in a browser).  An item over its time is
// interrupted (KeyboardInterrupt), and if it does not stop, the interpreter
// is stopped and what was left is not run.
//
// --store-previews writes the board with the outputs of its slow items as
// their previews, as the board keeps them (web/board/preview.ts: an item
// over PREVIEW_MS from root; --preview-ms 0: every item), to OUT, else to
// NAME.previews.board.json beside FILE, never over a file that is there
// unless it is named with -o.  Pictures are kept as they are when they fit
// a preview (there is no canvas here to draw them smaller).
//
// Loaded only for `board run` (src/cli.ts), so nothing else starts slower.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname, basename } from "path";
import { createHash } from "crypto";
import { Worker, parentPort, workerData } from "worker_threads";
import { sessionLimits } from "./limits";
import { requestCtrlC } from "./runtime/interrupt";
import { boardFromText } from "../web/board/mermaid";
import { canonical, cleanDoc, codeOrder, formatError, isBoard, pageCount, pageView, type BoardDoc, type DocNode, type DocNote } from "../web/board/doc";
import { PREVIEW_MS, imageSize, makePreview, overCap, type Preview, type Raster } from "../web/board/preview";
import { Reactive, SCOPE_SEP, type Analysis, type CellState, type RunReport } from "./notebook-reactive";
import type { CellError } from "./notebook-graph";
import { analyzeCell, ImportStarError } from "./dataflow";
import { renameRedefinitions } from "./rename";
import { matlabSpellings } from "./rename-matlab";
import { oneLine, textLines } from "./terminal-text";
import { CLI_READER, pictureWarning, previewsPath } from "./board-cli";
import { DISPLAY_ENVELOPE, displayCost } from "./output-cost";
import { isTranslated, modeFlags } from "./modes";
import { nameTaken } from "./fs-write";

const USAGE = `usage: sagebrush board run FILE [--json] [--timeout S] [--figures DIR] [--store-previews [-o OUT] [--preview-ms MS]]
  run every code item of a board as the board runs it in a browser (its
  language, its reactive order and its seeds), and report each item's
  output, or its error; the exit status is 1 if an item failed, has an
  error, was not run or ran out of time
  --json            the report as JSON
  --timeout S       the seconds an item may run (default 60), from when the
                    interpreter begins it; longer is an error. The
                    interpreter has at most 60 s to start and 60 s to warm
                    up, and an item at most 60 s to be begun; what runs out
                    of time is interrupted, and the interpreter stopped 2 s
                    later if it doesn't stop. So the run takes at most
                    122 + (number of runs) x (62 + S) seconds, a run being
                    an item, or the check of an item's syntax error
  --figures DIR     save each item's figures (plots, pictures) in DIR, as
                    ITEM-1.svg and so on (never over a file that is there);
                    the report says each figure's size and what it shows
  --store-previews  write the board with its slow items' outputs as their
                    previews, so it shows them at once: to OUT, else to
                    NAME.previews.board.json beside FILE (not over a file
                    that is there); --preview-ms MS: the items over MS from
                    root (default ${PREVIEW_MS}, as the board keeps them; 0: all)
  The code runs here, as you, as \`sagebrush -c\` runs it: run boards you trust.
`;

/** The seed of a board without one of its own (web/board/code.ts BOARD_SEED). */
const BOARD_SEED = "0".repeat(64);
const hex = (s: string) => createHash("sha256").update(s).digest("hex");

type Status = "ok" | "failed" | "error" | "not run" | "timeout";
interface ItemReport {
  n: number;
  id: string;
  /** its page (from 1), on a board of pages */
  page?: number;
  title?: string;
  status: Status;
  ms?: number;
  stdout: string;
  stderr: string;
  outputs: { type: string; text?: string; bytes?: number; figure?: Figure }[];
  error?: string;
}
/** A figure an item shows (a plot's SVG, a picture): its size in pixels,
 * what it shows (an SVG plot's title), and where --figures saved it. */
export interface Figure {
  w?: number;
  h?: number;
  title?: string;
  path?: string;
}

// ---- the worker thread: the board's interpreter
// (`importable`: its directory on sys.path too, as `sagebrush notebook` has it, so the files beside a notebook import:
// `notebook run`'s, never a board's, whose directory is an empty one of its own)
// (`confine`: the roots its program may use, src/runtime/modules.ts setConfine: `notebook run --confine`'s)
export function boardRunWorker(data: { dir: string; importable?: boolean; confine?: string[] }) {
  if (Array.isArray(data.confine)) require("./runtime/modules").setConfine(data.confine);
  const { notebookSession } = require("./notebook-session");
  const port = parentPort!;
  const session = notebookSession((m: any) => port.postMessage(m), {
    captureStreams: true,
    limit: { item: ITEM_OUTPUT_MAX, run: RUN_OUTPUT_MAX, displays: ITEM_DISPLAYS_MAX },
    limits: workerData?.sagebrushLimits ?? null,
    init: (R: any) => { R.importModule("os").chdir(data.dir); if (data.importable === true) R.importModule("sys").path.push(data.dir); },
  });
  port.on("message", (m: any) => session.handle(m));
  const { R } = require("./compile");
  session.ready.then(() => port.postMessage({ ready: true, $intr: R.INTR.buffer }));
}

// (seconds: Node's timers are at most 2^31 - 1 ms, CORR-CD6-4)
const MAX_TIMEOUT = 2147483;
// (a message on stderr: a board's text, a file's name, an option, as anyone wrote them, HARD-CD6-3)
const say = (msg: string) => process.stderr.write(`sagebrush board run: ${oneLine(msg)}\n`);

/** The `board run` command; returns the exit code. */
export async function boardRun(argv: string[]): Promise<number> {
  if (argv.includes("-h") || argv.includes("--help")) { process.stdout.write(USAGE); return 0; }
  let file: string | null = null, out: string | null = null, json = false, store = false, timeout = 60, previewMs = PREVIEW_MS, figures: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") json = true;
    else if (a === "--store-previews") store = true;
    else if (a === "-o" || a === "--output") out = argv[++i] ?? null;
    else if (a === "--timeout") timeout = Number(argv[++i]);
    else if (a === "--preview-ms") previewMs = Number(argv[++i]);
    else if (a === "--figures") { figures = argv[++i] ?? null; if (figures === null) { say("--figures takes a directory"); return 2; } }
    else if (a.startsWith("-") && a !== "-") { say(`unknown option ${a}`); process.stderr.write(USAGE); return 2; }
    else if (file === null) file = a;
    else { process.stderr.write(USAGE); return 2; }
  }
  if (file === null || ((argv.includes("-o") || argv.includes("--output")) && out === null)) { process.stderr.write(USAGE); return 2; }
  if (!Number.isFinite(timeout) || timeout <= 0 || timeout > MAX_TIMEOUT) { say(`--timeout takes a number of seconds, more than 0 and at most ${MAX_TIMEOUT}`); return 2; }
  if (!Number.isFinite(previewMs) || previewMs < 0) { say("--preview-ms takes a number of milliseconds, 0 or more"); return 2; }
  if (out !== null && !store) { say("-o is for --store-previews"); return 2; }
  // (where the board with its previews goes: never over a file that is there, unless named)
  const target = !store ? null : out ?? (file === "-" ? null : previewsPath(file));
  if (store && target === null) { say("a board from standard input needs -o OUT for --store-previews"); return 2; }
  // (said early, before anything runs; and the file is made only if it is still not there, HARD-CD6-2)
  if (store && out === null && existsSync(target!)) { say(`${target} is there already: name it with -o to write over it`); return 2; }

  let doc: BoardDoc;
  try {
    const d = boardFromText(readFileSync(file === "-" ? 0 : file, "utf8"), file === "-" ? undefined : basename(file));
    // (as the board says it, in the command line's words: which sagebrush can't read it, and what to do)
    const bad = formatError(d, CLI_READER);
    if (bad) throw new Error(bad);
    if (!isBoard(d)) throw new Error("not a board: a document needs nodes (or pages of them)");
    // (pictures the board leaves out for their names: said, so they can be renamed)
    const pics = pictureWarning(d);
    if (pics) say(pics);
    doc = cleanDoc(d);
  } catch (e: any) {
    say(`${file}: ${e?.message ?? e}`);
    return 1;
  }
  // (items in another language than the board's: refused, before anything runs)
  const other = otherLanguage(doc);
  if (other) { say(`${file}: ${other}`); return 1; }
  const run = await runBoard(doc, timeout);
  const { mode, items, reports, notes, outputs } = run;
  // (the figures, if asked: in DIR)
  if (figures !== null) {
    const why = saveFigures(run, figures);
    if (why) { say(why); return 1; }
  }
  // the board with its previews, if asked
  let wrote: string | null = null;
  if (store && target) {
    const at = new Date().toISOString(), kept = new Map<string, Preview>();
    for (const { key: id, id: item } of items) {
      const r = reports.get(id)!, n = notes.get(id);
      if (!n) continue;
      // (a cell by its page keeps no preview, as the board's: its cell, and seed, change as pages come and go)
      if (id !== item) { delete n.preview; continue; }
      if (r.status !== "ok" && r.status !== "failed") continue;
      const total = run.fromRoot(id);
      const p = total > previewMs || previewMs === 0 ? await makePreview(previewable(outputs.get(id) ?? []), { at, ms: run.times.get(id) ?? 0, total }, keepRaster) : null;
      if (p) n.preview = p;
      else delete n.preview;
    }
    for (const [id, n] of notes) if (n.preview) kept.set(id, n.preview);
    for (const id of overCap(kept)) delete notes.get(id)!.preview;
    // (a file named with -o is written over; else it is made, and only if
    // it is still not there: the board's code, or anyone, may have made
    // it meanwhile, or put a link there, HARD-CD6-2)
    try {
      writeFileSync(target, canonical(doc), { flag: out !== null ? "w" : "wx" });
    } catch (e: any) {
      say(e?.code === "EEXIST" ? `${target} is there now (made while the board ran): not written over; name it with -o to write over it` : `could not write ${target}: ${e?.code ?? e?.message ?? e}`);
      return 1;
    }
    wrote = target;
  }

  // the report
  const list = run.list;
  const count = (s: Status) => list.filter((r) => r.status === s).length;
  const allOk = list.every((r) => r.status === "ok");
  if (json) {
    process.stdout.write(JSON.stringify({ file, title: doc.title ?? null, mode, ok: allOk, items: list, ...(wrote ? { wrote } : {}) }, null, 2) + "\n");
  } else {
    const w = process.stdout;
    if (!list.length) w.write(`${oneLine(file)}: no code items\n`);
    for (const r of list) {
      const head = `${String(r.n).padStart(3)}  ${r.status.toUpperCase().padEnd(8)} ${r.title ? oneLine(JSON.stringify(r.title)) + " " : ""}(${oneLine(JSON.stringify(r.id))}${r.page ? `, page ${r.page}` : ""})${r.ms !== undefined ? `  ${r.ms} ms` : ""}`;
      w.write(head + "\n");
      // (a picture as what it is and its size, not its text: a figure's text says little)
      const body = r.status === "ok" ? [r.stdout, ...r.outputs.map(outputLine)].filter(Boolean).join("\n") : r.error ?? "";
      if (body.trim()) w.write(indent(cutLines(textLines(body.replace(/\n+$/, "")), 40)) + "\n");
    }
    const parts = (["ok", "failed", "error", "timeout", "not run"] as Status[]).filter((s) => count(s)).map((s) => `${count(s)} ${s}`);
    if (list.length) w.write(`${oneLine(file)}: ${parts.join(", ")} (of ${list.length} code item${list.length === 1 ? "" : "s"}, ${mode})\n`);
    if (wrote) w.write(`wrote ${oneLine(wrote)}, with ${[...notes.values()].filter((n) => n.preview).length} preview(s)\n`);
    if (run.dead && run.workerErr.length) process.stderr.write(textLines(run.workerErr.join("")).slice(0, 4000));
  }
  return allOk ? 0 : 1;
}

/** What running a board's code items gave: each item's report, in the
 * board's reading order, and what --store-previews needs. */
export interface BoardRun {
  mode: string;
  list: ItemReport[];
  items: { key: string; id: string; code: string; page: number }[];
  reports: Map<string, ItemReport>;
  notes: Map<string, DocNote>;
  outputs: Map<string, any[]>;
  /** an item's time from the board's root (ms): its own and what it reads */
  fromRoot: (key: string) => number;
  times: Map<string, number>;
  /** why the interpreter stopped, if it did */
  dead: string | null;
  workerErr: string[];
}

const LANGUAGE: Record<string, string> = { python: "Python", sage: "Sage", magma: "Magma", matlab: "MATLAB" };
/** Why the command line doesn't run this board's code: an item in another
 * language than the board's (item 16).  The board runs each item in its own
 * language; here every item would run in the board's, so a Sage item's
 * print(2^3) would say 1, not 8: refused, saying so, rather than answered
 * wrong (astra's CORR-C5A-2).  null: one language, run as before. */
export function otherLanguage(doc: BoardDoc): string | null {
  const mode = doc.mode ?? "python";
  const order = codeOrder(doc), i = order.findIndex((c) => c.mode !== mode);
  if (i < 0) return null;
  const c = order[i], n = codeNotes(pageView(doc, c.page)).get(c.item);
  return `code item ${i + 1}${n?.title ? ` ${JSON.stringify(n.title)}` : ""} is in ${LANGUAGE[c.mode] ?? c.mode}, not the board's ${LANGUAGE[mode] ?? mode}: the command line runs a board's code in one language only, so it doesn't run this board's (the board itself runs each item in its own language)`;
}

/** Every code item of a (clean) board run as the board runs it (see the
 * top of this file); `timeout` seconds an item.  A board with items in
 * another language than its own is refused (otherLanguage). */
/** A question's check or computed hint, run in the board's interpreter
 * once its code items have run (`sagebrush board try`): its verdict
 * (lib/_sb_check.py), or why there is none. */
export type Evaluate = (code: string, answer: unknown, ms: number) => Promise<{ ok: boolean; value?: unknown; error?: string; undecided?: boolean; timedOut: boolean }>;

// (how long an item may wait for the interpreter to begin it, and the
// interpreter's warm-up at most, from posting to its end)
const START_GRACE_MS = 60_000;
// (never past the longest wait a timer can have, which --timeout may already be: past it a timer fires at once)
const clamp = (ms: number) => Math.min(ms, 2 ** 31 - 1);

export async function runBoard(doc: BoardDoc, timeout: number, after?: (evaluate: Evaluate, run: BoardRun) => Promise<void>): Promise<BoardRun> {
  const mode = doc.mode ?? "python";
  const other = otherLanguage(doc);
  if (other) throw new Error(other);
  const seed = typeof doc.seed === "string" && /^[0-9a-f]{64}$/.test(doc.seed) ? doc.seed : BOARD_SEED;
  // the code items, as the board runs them (doc.ts codeOrder): page by page,
  // each page in reading order; one cell for each, `key` (an id items on
  // several pages have is told apart by its page: its cell's id is id@pN, or
  // id@pN~2, ~3, ..., CORR-CD6-1, CORR-239-1), `id` its item's
  const pages = pageCount(doc);
  const items = codeOrder(doc).map(({ id, item, code, page }) => ({ key: id, id: item, code, page }));
  const notes = new Map<string, DocNote>();
  for (let page = 0; page < pages; page++) {
    const on = codeNotes(pageView(doc, page));
    for (const it of items) if (it.page === page && on.has(it.id)) notes.set(it.key, on.get(it.id)!);
  }
  const reports = new Map<string, ItemReport>(items.map(({ key, id, page }, i) => [key, { n: i + 1, id, ...(pages > 1 ? { page: page + 1 } : {}), title: notes.get(key)?.title, status: "not run", stdout: "", stderr: "", outputs: [] }]));
  // (each cell's seed from its id, as the board's notebook draws it: an id one item has is its cell's)
  const seedOf = (key: string) => hex(`${seed}:${key}`);
  const label = (id: string) => { const r = reports.get(id); return r ? `item ${r.n}${r.title ? ` ${JSON.stringify(r.title)}` : ""}` : "an item"; };

  // the interpreter, and what each run sends back
  const dir = mkdtempSync(join(tmpdir(), "sagebrush-board-"));
  const outputs = new Map<string, any[]>(); // (Jupyter's outputs, as the notebook saves them)
  const kept = { run: 0 }; // (the bytes of output kept in all: collect)
  let ran = 0, worker: Worker | null = null, intr: Int32Array | null = null, dead: string | null = null;
  const sinks = new Map<number, (m: any) => void>();
  let nextId = 1;
  const workerErr: string[] = [];
  try {
    if (items.length) {
      worker = new Worker(require.main?.filename ?? process.argv[1], { workerData: { sagebrushBoardRun: { dir }, sagebrushLimits: sessionLimits() }, stdout: true, stderr: true });
      // (its stdout and stderr: none under Bun, whose Worker has no `stdout: true`)
      worker.stdout?.resume();
      worker.stderr?.on("data", (b) => { if (workerErr.length < 100) workerErr.push(String(b)); });
      await new Promise<void>((resolve, reject) => {
        // (its start bounded too: one that isn't ready in START_GRACE_MS is stopped, and is dead)
        const late = setTimeout(() => { dead ??= `the interpreter did not start within ${START_GRACE_MS / 1000} s`; void worker?.terminate(); resolve(); }, START_GRACE_MS);
        worker!.on("message", (m: any) => {
          if (m.ready) { clearTimeout(late); intr = new Int32Array(m.$intr); return resolve(); }
          sinks.get(m.id)?.(m);
        });
        worker!.on("error", (e: any) => { dead = String(e?.message ?? e); reject(e); for (const f of [...sinks.values()]) f({ done: true, error: true, ms: 0, dead: true }); });
        worker!.on("exit", () => { dead ??= "the interpreter stopped"; for (const f of [...sinks.values()]) f({ done: true, error: true, ms: 0, dead: true }); });
      });
    }
    // (one run: code with its options; its messages to `on`; resolves when it is done)
    // (`limit`: its time from when the interpreter begins it, after at most
    // START_GRACE_MS waiting to be begun; `absolute`: all of it, waiting
    // included, within `limit` from when it is posted, never reset)
    const send = (msg: any, on: (m: any) => void, limit = Infinity, absolute = false) => new Promise<{ ms: number; error: boolean; timedOut: boolean; dead: boolean; evaluated?: string }>((resolve) => {
      if (dead || !worker) return resolve({ ms: 0, error: true, timedOut: false, dead: true });
      const id = nextId++;
      let timedOut = false, timer: any = null, kill: any = null, started = false;
      sinks.set(id, (m) => {
        // (its time from its start, as the interpreter says it begins: not
        // while the interpreter itself starts, which a loaded machine makes
        // slow for the first item)
        if (m.start && limit < Infinity && limit > 0 && !started && !absolute && !timedOut) { started = true; clearTimeout(timer); timer = setTimeout(over, clamp(limit)); }
        if (!m.done && !m.skipped) return on(m);
        sinks.delete(id);
        clearTimeout(timer);
        clearTimeout(kill);
        resolve({ ms: m.ms ?? 0, error: !!m.error || !!m.skipped, timedOut, dead: !!m.dead, ...(typeof m.evaluated === "string" ? { evaluated: m.evaluated } : {}) });
      });
      // over its time: interrupted (KeyboardInterrupt), and if it does not stop, the interpreter stopped
      const over = () => {
        timedOut = true;
        // (bit 0 set, and a time.sleep waiting on the word woken: requestCtrlC)
        if (intr) { Atomics.store(intr, 1, id); requestCtrlC(intr); }
        kill = setTimeout(() => { dead = `the interpreter was stopped: ${label(msg.cell)} did not stop when interrupted`; worker?.terminate(); }, 2000);
      };
      // (until it starts, START_GRACE_MS at most: an interpreter that never begins it is still stopped)
      if (limit < Infinity && limit > 0) timer = setTimeout(over, absolute ? clamp(limit) : START_GRACE_MS);
      worker.postMessage({ id, code: msg.code, ...modeFlags(mode), ...msg.opts });
    });
    // (the interpreter warmed up first, untimed but for START_GRACE_MS: its
    // parser, Sage's one-time load, its first imports; so no item's time
    // pays for them, which a loaded machine makes long)
    if (worker && !dead) await send({ cell: "warm-up", code: "", opts: {} }, () => {}, START_GRACE_MS, true);
    // (and the checks' own first run, `board try`'s: lib/_sb_check.py's
    // import and the first compile of a check, the interpreter's one-time
    // costs, which a loaded machine makes long and a fresh interpreter (one
    // for each evaluation) pays each time; so a check's checkMs is its
    // own, from its start.  Before any of the board's code, which could
    // otherwise change what it runs and move its own work into this
    // START_GRACE_MS (daybreak2's HARD-AE0-1); and its outcome checked: an
    // interpreter that can't run it is stopped, its checks not run)
    const warmChecks = async () => {
      // (Magma's and MATLAB's checks aren't run yet, each saying so: nothing to warm)
      if (!after || !worker || dead || isTranslated(mode)) return;
      // (its code: True; another only for the tests, from the command's environment, never the board's)
      const code = process.env.SAGEBRUSH_TEST_CHECK_WARMUP ?? "True";
      const r = await send({ cell: "check-warm-up", code: "", opts: { evaluate: { code, answer: null }, seed: seedOf("check") } }, () => {}, START_GRACE_MS, true);
      let v: any = null;
      try { v = r.evaluated === undefined ? null : JSON.parse(r.evaluated); } catch {}
      if (r.timedOut || r.dead || r.error || v?.ok !== true || v.value !== true) {
        dead ??= `the interpreter could not run a question's check (its warm-up ${r.timedOut ? `did not finish within ${START_GRACE_MS / 1000} s` : "failed"})`;
        await worker?.terminate();
      }
    };
    await warmChecks();
    const timedOut = new Set<string>();
    const syntax = new Map<string, string>(); // (syntax errors, as the interpreter says them)
    const states = new Map<string, CellState>(); // (each item's last state, as the scheduler says it)
    const analyses = new Map<string, Analysis>();
    const reactive = new Reactive({
      cells: () => items.map((it) => ({ id: it.key, code: it.code })),
      async analyze(code) {
        if (!analyses.has(code)) {
          let a: Analysis;
          try { a = analyzeCell(code, "c", { mode }); } catch (e: any) { a = { error: { kind: e instanceof ImportStarError ? "import-star" : "syntax", message: String(e?.message ?? e) } }; }
          analyses.set(code, a);
        }
        return analyses.get(code)!;
      },
      async execute(id, code, forget, scoped) {
        const list: any[] = [];
        outputs.set(id, list);
        const r = await send({ cell: id, code, opts: { forget, mangle: id.replace(/[^A-Za-z0-9]/g, ""), seed: seedOf(id), ...(scoped && Object.keys(scoped).length ? { scoped } : {}) } }, (m) => collect(list, m, kept), timeout * 1000);
        ran++;
        if (r.timedOut) timedOut.add(id);
        return { ok: !r.error, ms: r.ms, ...(r.timedOut ? { stopped: true, interrupted: true } : r.dead ? { stopped: true } : {}) };
      },
      forget: (names) => send({ code: "", opts: { forget: names } }, () => {}).then(() => {}),
      spellings: (code, name) => (mode === "matlab" ? matlabSpellings(code, name) : null),
      rename: async (q) => {
        try {
          const r = renameRedefinitions(q.cells, q.name, new Set(q.taken), mode, SCOPE_SEP);
          return r ? [...r] : null;
        } catch {
          return null;
        }
      },
      status: (id, st) => states.set(id, st),
    });
    const failed = new Set<string>(), cancelled = new Set<string>();
    const note = (r: RunReport) => { for (const id of r.failed) failed.add(id); for (const id of r.cancelled) cancelled.add(id); };
    if (items.length) {
      await reactive.load({ stale: true });
      note(await reactive.runAll());
      // (an item out of time stops the scheduler's run, as Stop does in a
      // notebook; the interpreter is still there: the others run, but not
      // what reads an item out of time)
      for (let round = 0; round < items.length && timedOut.size && !dead; round++) {
        const blocked = reactive.graph.closure([...timedOut]);
        const left = items.map((it) => it.key).filter((id) => !reactive.outcome.has(id) && !reactive.errors.has(id) && !blocked.has(id) && !cancelled.has(id));
        if (!left.length) break;
        const before = reactive.outcome.size;
        note(await reactive.run(left, { budget: Infinity }));
        if (reactive.outcome.size === before) break;
      }
      // (a syntax error: the interpreter says it, where, in the board's
      // language, as the notebook shows it; such code defines nothing)
      for (const { key: id, code } of items) {
        const errs = reactive.errors.get(id);
        if (!errs?.length || !errs.every((e) => e.kind === "syntax") || dead) continue;
        const list: any[] = [];
        await send({ cell: id, code, opts: { mangle: id.replace(/[^A-Za-z0-9]/g, ""), seed: seedOf(id) } }, (m) => collect(list, m, kept), timeout * 1000);
        const said = summary(list).stderr.trim();
        if (said) syntax.set(id, said);
      }
    }

    // each item: how it ended, its outputs, its error
    const late = items.length ? reactive.graph.closure([...timedOut]) : new Set<string>();
    for (const { key: id } of items) {
      const r = reports.get(id)!, list = outputs.get(id) ?? [];
      Object.assign(r, summary(list));
      const errs = reactive.errors.get(id);
      const ms = reactive.times.get(id);
      if (ms !== undefined && reactive.outcome.has(id)) r.ms = Math.round(ms);
      if (errs?.length) { r.status = "error"; r.error = syntax.get(id) ?? errs.map((e) => errorText(e, label, (n) => reactive.written(n))).join("\n"); r.stdout = r.stderr = ""; r.outputs = []; }
      else if (timedOut.has(id)) { r.status = "timeout"; r.error = `ran out of time: stopped after ${timeout} s` + (r.stderr ? "\n" + r.stderr : ""); }
      else if (reactive.outcome.get(id) === "ok" && !failed.has(id)) {
        r.status = "ok";
        // (its @interact's function raised when run with its defaults (P11a, Codex's friction): the item fails, saying so)
        const ie = interactError(list);
        if (ie !== null) { r.status = "failed"; r.error = ie; }
      }
      else if (failed.has(id) || reactive.outcome.get(id) === "exception") { r.status = "failed"; r.error = r.stderr.trim() || "raised an error"; }
      else {
        r.status = "not run";
        const st = states.get(id), by = st?.state === "cancelled" ? st : null;
        const slow = [...timedOut].find((t) => t !== id && late.has(id) && reactive.graph.closure([t]).has(id));
        r.error = slow ? `not run: ${label(slow)}, which it depends on, ran out of time` : by ? `not run: ${label(by.by)}, which it depends on, ${by.why === "exception" ? "raised an error" : by.why === "error" ? "has an error" : "was interrupted"}` : dead ? `not run: ${dead}` : cancelled.has(id) ? "not run: an item it depends on did not run" : "not run";
      }
    }

    const result: BoardRun = {
      mode, list: items.map(({ key }) => reports.get(key)!), items, reports, notes, outputs,
      fromRoot: (key) => (items.length ? reactive.fromRoot(key).ms : 0), times: reactive.times, dead, workerErr,
    };
    // (questions' checks and hints, in the interpreter the code ran in: `board try`)
    if (after) {
      if (!worker && !dead) {
        // (a board with no code items: an interpreter for its checks all the same)
        worker = new Worker(require.main?.filename ?? process.argv[1], { workerData: { sagebrushBoardRun: { dir }, sagebrushLimits: sessionLimits() }, stdout: true, stderr: true });
        worker.stdout?.resume();
        worker.stderr?.on("data", (b) => { if (workerErr.length < 100) workerErr.push(String(b)); });
        await new Promise<void>((resolve, reject) => {
        // (its start bounded too: one that isn't ready in START_GRACE_MS is stopped, and is dead)
        const late = setTimeout(() => { dead ??= `the interpreter did not start within ${START_GRACE_MS / 1000} s`; void worker?.terminate(); resolve(); }, START_GRACE_MS);
          worker!.on("message", (m: any) => { if (m.ready) { clearTimeout(late); intr = new Int32Array(m.$intr); return resolve(); } sinks.get(m.id)?.(m); });
          worker!.on("error", (e: any) => { dead = String(e?.message ?? e); reject(e); });
          worker!.on("exit", () => { dead ??= "the interpreter stopped"; for (const f of [...sinks.values()]) f({ done: true, error: true, ms: 0, dead: true }); });
        });
        // (warmed up as the board's interpreter is: its parser and first imports, and its checks', untimed but for START_GRACE_MS)
        if (worker && !dead) await send({ cell: "warm-up", code: "", opts: {} }, () => {}, START_GRACE_MS, true);
        await warmChecks();
      }
      let n = 0;
      await after(async (code, answer, ms) => {
        const r = await send({ cell: `check${++n}`, code: "", opts: { evaluate: { code, answer }, seed: seedOf("check") } }, () => {}, ms);
        if (r.timedOut) return { ok: false, error: `it ran out of time (${ms} ms)`, timedOut: true };
        if (r.dead || r.evaluated === undefined) return { ok: false, error: dead ?? "the interpreter stopped", timedOut: false };
        const v = JSON.parse(r.evaluated);
        return { ok: !!v.ok, ...(v.ok ? { value: v.value } : { error: String(v.error), ...(v.undecided === true ? { undecided: true } : {}) }), timedOut: false };
      }, result);
    }
    return result;
  } finally {
    await worker?.terminate();
    rmSync(dir, { recursive: true, force: true });
  }
}

// The output kept: an item's at most ITEM_OUTPUT_MAX bytes, the run's at
// most RUN_OUTPUT_MAX; past them the rest is dropped as it comes, never
// kept, and said once (a loop printing faster than the item's timeout
// would otherwise fill the memory of the whole command, HARD-5DF-3).
export const ITEM_OUTPUT_MAX = 4 * 2 ** 20, RUN_OUTPUT_MAX = 32 * 2 ** 20;
// (and at most this many displays an item, each charged its envelope too:
// notebook-session.ts displayCost, HARD-58F-1)
export const ITEM_DISPLAYS_MAX = 10000;
const sizes = new WeakMap<any[], { used: number; cut: boolean; displays: number }>();
// (an @interact's own output area, one per interact (its target): its function's run at its defaults, whose error
// lib/_interact.py prints there as a traceback rather than raising, as Sage's interact does. What of each is kept is
// known by identity, its target and what each entry was charged, so a clear_output() there clears that target's only
// and gives its bytes back; no copy of its text is kept beside the item's capped list (astra's INTERACT-BUFFER-1,
// daybreak3's INTERACT-COLLECT-1). That a traceback came to a target is a flag of that target's, set as each message
// passes, kept or not (past the item's caps, it still fails), and cleared with it)
const interactTarget = new WeakMap<object, unknown>(), interactBytes = new WeakMap<object, number>(), interactDisplays = new WeakSet<object>();
const interactRaised = new WeakMap<any[], Set<unknown>>(), interactRaisedUntracked = new WeakSet<any[]>();
const TRACEBACK = "Traceback (most recent call last):";
// (at most this many interacts' flags an item: past them, one mark of the item's that one raised, kept until the item's
// own clear (astra's INTERACT-META-1): its error is still said, its interact's clear just can't take it back)
const INTERACT_FLAGS_MAX = ITEM_DISPLAYS_MAX;
/** (for the tests: how many interacts' flags the item keeps) */
export const interactFlags = (list: any[]) => interactRaised.get(list)?.size ?? 0;
/** The error of an item's @interact runs at their defaults, if one raised: each one's traceback as kept (else said
 * not kept), and why, last (board check keeps an error's last lines). From each target's kept stderr, and its flag. */
export function interactError(list: any[]): string | null {
  const stderr = new Map<unknown, string>();
  for (const o of list) if (interactTarget.has(o) && o.output_type === "stream" && o.name === "stderr") stderr.set(interactTarget.get(o), (stderr.get(interactTarget.get(o)) ?? "") + o.text);
  const said: string[] = [];
  for (const t of new Set([...stderr.keys(), ...(interactRaised.get(list) ?? [])])) {
    const kept = stderr.get(t) ?? "", tb = kept.indexOf(TRACEBACK);
    if (tb >= 0) said.push(kept.slice(tb).trim());
    else if (interactRaised.get(list)?.has(t)) said.push("[its traceback was not kept: past the output limit]");
  }
  if (!said.length && interactRaisedUntracked.has(list)) said.push("[its traceback was not kept: past the output limit]");
  return said.length ? said.join("\n") + "\n(raised by the item's @interact function, run with its default values)" : null;
}

const CUT_WHY = { item: `${ITEM_OUTPUT_MAX / 2 ** 20} MB for this item`, run: `${RUN_OUTPUT_MAX / 2 ** 20} MB for the whole board`, displays: `${ITEM_DISPLAYS_MAX} displays for this item` };
const cutNote = (why: keyof typeof CUT_WHY) => ({ output_type: "stream", name: "stderr", text: `\n[output cut: past ${CUT_WHY[why]}; the rest was not kept]\n` });
// (an item's cut said once: an interact's clear can lift the cut, and its next cut must not add another note, which
// is charged to nothing (astra's INTERACT-CUT-NOTE-1); the item's own clear empties the list, and the note with it)
const cutSaid = new WeakSet<any[]>();
const sayCut = (list: any[], why: keyof typeof CUT_WHY) => { if (cutSaid.has(list)) return; cutSaid.add(list); list.push(cutNote(why)); };

// a run's messages, as the notebook keeps them (Jupyter's outputs): streams
// joined, displays as display_data, clear_output() as it says
// (jupyter: a run's value and its error kept as Jupyter keeps them, execute_result and error, as the notebook page saves
//  them (web/notebook/notebook.js saveOutputs), not as the stream text they are written as; `notebook run --write`)
const tagged = new WeakMap<object, { kind: "result" | "error"; mark: number | null; raw: string }>();
export function collect(list: any[], m: any, kept: { run: number }, jupyter = false) {
  const size = sizes.get(list) ?? { used: 0, cut: false, displays: 0 };
  sizes.set(list, size);
  // (an @interact's own output area: its run at its defaults, kept with the item, after its controls, under the item's
  // caps; a clear_output() there clears only what was kept of that interact's, its bytes given back, and its flag)
  const mine = m.target != null;
  if (mine) {
    if (m.clear) {
      let freed = false;
      for (let i = list.length - 1; i >= 0; i--) if (interactTarget.has(list[i]) && interactTarget.get(list[i]) === m.target) {
        const b = interactBytes.get(list[i]) ?? 0;
        size.used -= b; kept.run -= b;
        if (interactDisplays.has(list[i])) size.displays--;
        list.splice(i, 1);
        freed = true;
      }
      // (what it gave back can be written again: each message is checked against the caps as it comes)
      if (freed) size.cut = false;
      interactRaised.get(list)?.delete(m.target);
      return;
    }
    if (m.stream === "stderr" && String(m.text ?? "").includes(TRACEBACK)) {
      const r = interactRaised.get(list) ?? new Set();
      if (r.has(m.target) || r.size < INTERACT_FLAGS_MAX) { r.add(m.target); interactRaised.set(list, r); }
      else interactRaisedUntracked.add(list);
    }
  }
  if (m.clear) { kept.run -= size.used; size.used = 0; size.cut = false; size.displays = 0; list.length = 0; cutSaid.delete(list); interactRaised.delete(list); interactRaisedUntracked.delete(list); return; }
  // (the worker cut the rest where it was written)
  if (m.cut) {
    if (!size.cut) sayCut(list, m.cut in CUT_WHY ? m.cut : "item");
    size.cut = true;
    return;
  }
  const bytes = m.stream ? String(m.text ?? "").length : m.display ? displayCost(m.display, m.metadata) : m.interact ? DISPLAY_ENVELOPE + JSON.stringify(m.interact).length : 0;
  if ((m.display || m.interact) && !size.cut && ++size.displays > ITEM_DISPLAYS_MAX) {
    size.cut = true;
    sayCut(list, "displays");
    return;
  }
  if (size.cut) return;
  if (size.used + bytes > ITEM_OUTPUT_MAX || kept.run + bytes > RUN_OUTPUT_MAX) {
    size.cut = true;
    sayCut(list, size.used + bytes > ITEM_OUTPUT_MAX ? "item" : "run");
    return;
  }
  size.used += bytes;
  kept.run += bytes;
  const keep = (o: object) => { list.push(o); if (mine) { interactTarget.set(o, m.target); interactBytes.set(o, bytes); } };
  if (jupyter && !mine && m.stream && (m.result || m.exception)) {
    // (a value's text, or an error's traceback: one output per mark, as the page keeps them; the text without its
    //  final newline, the traceback as its lines)
    const kind = m.exception ? "error" : "result", mark = m.mark ?? null, last = list[list.length - 1];
    const t = last ? tagged.get(last) : undefined;
    let o = last;
    if (t && t.kind === kind && mark !== null && t.mark === mark) t.raw += m.text;
    else {
      o = kind === "result" ? { output_type: "execute_result", execution_count: null, data: {}, metadata: {} }
        : { output_type: "error", ename: String(m.exception.ename ?? ""), evalue: String(m.exception.evalue ?? ""), traceback: [] };
      tagged.set(o, { kind, mark, raw: String(m.text ?? "") });
      list.push(o);
    }
    const raw = tagged.get(o)!.raw.replace(/\n$/, "");
    if (kind === "result") o.data = { "text/plain": raw };
    else o.traceback = raw.split("\n");
  } else if (m.stream) {
    const last = list[list.length - 1];
    // (joined only with the same area's: the cell's own, or the same interact's)
    if (last?.output_type === "stream" && last.name === m.stream && interactTarget.has(last) === mine && (!mine || interactTarget.get(last) === m.target)) { last.text += m.text; if (mine) interactBytes.set(last, (interactBytes.get(last) ?? 0) + bytes); }
    else keep({ output_type: "stream", name: m.stream, text: m.text });
  // (its metadata kept as charged above, a plain object only: a PNG's size to show it at, saved and exported with it)
  } else if (m.display) {
    const md = m.metadata && typeof m.metadata === "object" && !Array.isArray(m.metadata) ? m.metadata : {};
    // (a run's value shown as a bundle: Jupyter's execute_result, its count the cell's, set when the file is written)
    const o = jupyter && !mine && m.result ? { output_type: "execute_result", execution_count: null, data: m.display, metadata: md } : { output_type: "display_data", data: m.display, metadata: md };
    keep(o);
    if (mine) interactDisplays.add(o);
  }
  else if (m.interact) list.push({ output_type: "display_data", data: { "text/plain": "[interactive controls]" }, metadata: {} });
}

/** An output in a report's words: a figure as its size and what it shows
 * (and where it was saved); a picture of no known size as its kind and bytes. */
export function outputLine(o: ItemReport["outputs"][number]): string {
  const f = o.figure;
  if (f) {
    const size = f.w && f.h ? ` ${f.w}×${f.h}` : "";
    const title = f.title ? `: ${f.title.length > 200 ? f.title.slice(0, 200) + "…" : f.title}` : "";
    return `figure${size}${title}${f.path ? ` (saved ${oneLine(f.path)})` : ""}`;
  }
  return o.bytes ? `[${o.type}, ${Math.max(1, Math.round(o.bytes / 1024))} kB]` : o.text ?? "";
}

// A display's picture as a figure: an SVG's size (its width and height, or
// its viewBox) and title; a raster picture's size (image-size.ts).
const unescape = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
function figureOf(type: string, data: string): Figure | null {
  if (type === "image/svg+xml") {
    const root = /<svg\b[^>]*>/.exec(data)?.[0] ?? "";
    const num = (name: string) => { const m = new RegExp(`\\b${name}="([\\d.]+)(px)?"`).exec(root); return m ? Math.round(Number(m[1])) : undefined; };
    let w = num("width"), h = num("height");
    const vb = /viewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"/.exec(root);
    if ((w === undefined || h === undefined) && vb) { w = Math.round(Number(vb[1])); h = Math.round(Number(vb[2])); }
    const t = /<title>([^<]*)<\/title>/.exec(data);
    return { ...(w && h ? { w, h } : {}), ...(t ? { title: unescape(t[1]) } : {}) };
  }
  if (/^image\/(png|jpeg|gif|webp)$/.test(type)) {
    const size = imageSize(type, data);
    return size ? { w: size.w, h: size.h } : {};
  }
  return null;
}
const EXT: Record<string, string> = { "image/svg+xml": "svg", "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };

/** Each item's figures written to dir (made if it isn't there), as
 * ITEM-1.svg and so on, never over a file that is there; each figure's
 * report then says where.  Why not, if it can't. */
export function saveFigures(run: BoardRun, dir: string): string | null {
  try {
    mkdirSync(dir, { recursive: true });
  } catch (e: any) {
    return `--figures: can't make ${oneLine(dir)}: ${oneLine(String(e?.code ?? e?.message ?? e))}`;
  }
  try {
    saveEach(run, dir);
  } catch (e: any) {
    return String(e?.message ?? e);
  }
  return null;
}
function saveEach(run: BoardRun, dir: string) {
  for (const { key } of run.items) {
    const r = run.reports.get(key)!;
    const pictures = (run.outputs.get(key) ?? []).filter((o: any) => o.output_type === "display_data").map((o: any) => Object.keys(o.data ?? {}).find((t) => t in EXT) ? o.data : null).filter(Boolean);
    const figs = r.outputs.filter((o) => o.figure);
    // (an item's id as a file's name: letters, digits, _ and -, and its page's mark)
    const base = key.replace(/[^\w-]+/g, "_").slice(0, 60) || "item";
    pictures.forEach((data: any, k: number) => {
      const type = Object.keys(data).find((t) => t in EXT)!, text = String(data[type]);
      let path: string, n = k + 1;
      for (;;) {
        // (a dangling link is taken too: lstat's, not existsSync's, and a name taken since, the next one, #5331)
        do path = join(dir, `${base}-${n++}.${EXT[type]}`); while (nameTaken(path));
        try {
          writeFileSync(path, type === "image/svg+xml" ? text : Buffer.from(text, "base64"), { flag: "wx" });
          if (figs[k]?.figure) figs[k].figure!.path = path;
          break;
        } catch (e: any) {
          if (e?.code === "EEXIST") continue;
          throw new Error(`--figures: can't write ${oneLine(path)}: ${oneLine(String(e?.code ?? e?.message ?? e))}`);
        }
      }
    });
  }
}

// stdout, stderr, and each display's text (or its kind and size)
function summary(list: any[]): Pick<ItemReport, "stdout" | "stderr" | "outputs"> {
  let stdout = "", stderr = "";
  const outputs: ItemReport["outputs"] = [];
  for (const o of list) {
    if (o.output_type === "stream") (o.name === "stderr" ? (stderr += o.text) : (stdout += o.text));
    else {
      const d = o.data ?? {}, text = d["text/plain"] ?? d["text/markdown"] ?? d["text/latex"];
      const other = Object.keys(d).find((t) => !t.startsWith("text/"));
      const figure = other ? figureOf(other, String(d[other])) : null;
      if (other && !/^text\/plain$/.test(other)) outputs.push({ type: other, bytes: String(d[other]).length, ...(typeof text === "string" ? { text } : {}), ...(figure ? { figure } : {}) });
      else if (typeof text === "string") outputs.push({ type: d["text/plain"] !== undefined ? "text/plain" : Object.keys(d)[0], text });
    }
  }
  return { stdout, stderr, outputs };
}

// (as the notebook says them, web/notebook/notebook.js errorText; items for cells)
function errorText(e: CellError, label: (id: string) => string, written: (n: string) => string): string {
  const list = (ids: string[]) => ids.map(label).join(", ").replace(/, ([^,]*)$/, " and $1");
  switch (e.kind) {
    case "multiple-definition":
      return e.reading
        ? `${written(e.name)} is defined by ${list(e.cells)}, so this item cannot tell which one it reads. Rename it in all but one of them.`
        : `${written(e.name)} is also defined by ${list(e.cells)}. A name read by other items can be defined by only one item: rename it in one of them, or start it with _ to keep it private to its item.`;
    case "cycle":
      return `${list(e.cells)} depend on each other in a cycle, so none of them can run first. Move a definition to break it.`;
    case "import-star":
      return e.message;
    case "analyzer":
      return `This item could not be analyzed (${e.message}).`;
    default:
      return /^SyntaxError\b/.test(e.message) ? e.message : `SyntaxError: ${e.message}`;
  }
}

// (a display whose picture a preview can't hold here: left out, its text
// too, which says only "<Figure ...>"; the board shows the picture once it
// runs.  An SVG plot is kept, as its text, within the bounds (preview.ts,
// P9a): a board shows it only as an image, or as the notebook's cleaned SVG)
const KEPT = /^image\/(png|jpeg|webp|svg\+xml)$/;
const previewable = (list: any[]) => list.filter((o) => o.output_type !== "display_data" || !Object.keys(o.data ?? {}).some((t) => t.startsWith("image/")) || Object.keys(o.data).some((t) => KEPT.test(t)));

// A picture kept as it is, if it fits a preview (no canvas here to draw it smaller).
const keepRaster: Raster = async (src, maxWidth) => {
  const m = /^data:(image\/(?:png|jpeg|webp));base64,(.*)$/.exec(src);
  if (!m) return null;
  const s = imageSize(m[1], m[2]);
  return s && s.w <= maxWidth ? [m[1], m[2]] : null;
};

// The board's code notes by id, every page, in groups too.
function codeNotes(d: BoardDoc): Map<string, DocNote> {
  const out = new Map<string, DocNote>();
  const walk = (ns: DocNode[] | undefined) => {
    for (const n of ns ?? []) {
      if (n.kind === "group") walk(n.children);
      else if ((n.kind === undefined || n.kind === "note") && n.code !== undefined) out.set(n.id, n);
    }
  };
  for (let i = 0; i < pageCount(d); i++) walk(pageView(d, i).nodes);
  return out;
}

const indent = (s: string) => s.split("\n").map((l) => "       " + l).join("\n");
const cutLines = (s: string, max: number) => { const ls = s.split("\n"); return ls.length <= max ? s : [...ls.slice(0, max - 5), `… ${ls.length - max + 1} more lines …`, ...ls.slice(-4)].join("\n"); };
