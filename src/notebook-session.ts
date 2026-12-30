// A notebook session: the pyjs runtime answering the notebook page's
// messages.  The browser runs it in a Web Worker (web/worker.ts); `sagebrush
// notebook` runs it in a Node worker thread behind a local server
// (src/notebook.ts).  The protocol:
//
// In:  {id, code, sage?, magma?, matlab?, repl?, clock?, forget?}  run code (`sage`: Sage
//                                 mode, with sage_all imported; `magma`: Magma,
//                                 translated to Python; `matlab`: MATLAB, the
//                                 same (src/matlab.ts); `repl`: display every
//                                 expression statement, as at a prompt, not just
//                                 the last; `forget`: global names to delete
//                                 first, the reactive notebook's invalidation;
//                                 `mangle`: the cell's id (alphanumeric): its `_`
//                                 names are its own, as in marimo, and are
//                                 deleted before it runs; `scoped`: {name: name
//                                 as written}, page-order scoping's names in
//                                 its code, shown as written in errors; `seed`: 64 hex digits,
//                                 the run's entropy (RunHooks), and Python's
//                                 random and numpy.random are reseeded from it;
//                                 `stopGroup`: a string naming the page's Run
//                                 all it is part of: once a run of that group
//                                 fails, the group's later runs are skipped)
//      {id, interact, values}     an @interact control changed: rerun it
//      {id, evaluate: {code, answer}, sage?, magma?, matlab?, seed?}  a board
//                                 question's check, or a computed hint
//                                 (lib/_sb_check.py): `code` run seeing the
//                                 board's names, with `answer` (JSON) bound;
//                                 `done` then has `evaluated`, its verdict as
//                                 JSON {ok, value | error}; the caller runs
//                                 the board's code again after it
//      {id, check, sage?, magma?, matlab?}  -> {id, more}: is this input incomplete?
//      {id, complete, sage?, magma?, matlab?}  -> {id, matches, prefix}: Tab completion
//      {id, warm, sage?, magma?, matlab?}  -> {id, warmed: mode | null, ms?}: load the
//                                 language's environment now (X1), exactly one message
//      {id, warm, ahead: true, magma} -> {id, warmed, ahead: n, ms}: the page is idle after a run:
//                                 import the next module of READ_AHEAD; n more are left
// check, complete and warm each load their language's environment first (the
// one a first run would), and each answer is their one message: with
// {interrupted: true} if a Stop cancelled them (before or during that load), or
// {error} if the load failed.  Every answer and every run's `done` has `mode`
// and `modeReady`: whether that language's environment is loaded.
// Out: {id, start}, then any of
//      {id, target, stream: "stdout" | "stderr", text, exception?, result?, mark?}
//                                 (`exception`: {ename, evalue}, the text is the
//                                 run's error's traceback; `result`: the text is
//                                 the run's value; `mark`: which one, the same in
//                                 each message of one, so two values are two)
//      {id, target, display: {mime: data}, metadata?, result?}   rich output (Jupyter
//                                 MIME bundle; `result`: the run's value)
//      {id, target, interact: spec}           controls to draw
//      {id, target, clear: true}              clear_output()
//      {id, target, input: {prompt, max}, buffer}  input() waits for a line (the
//                                 browser worker, web/worker.ts: `buffer` is the
//                                 SharedArrayBuffer the page answers in)
//      then {id, done, ms, error?} (or {id, skipped} for a run queued before an
//      interrupt); `error`: the code raised (a traceback was written); `names`:
//      global names whose widgets changed (an interact update: the reactive
//      notebook reruns the cells reading them); `exited`: a `repl` run left its
//      prompt (exit() or quit(), Magma's quit;, MATLAB's exit): the page's
//      Console then ends this session and starts a new one.
// With RunHooks (the browser worker, for TimeTravel replay): a run's `clock`
// is the clock values to replay, and `done` also has the run's clock record
// (web/replay-env.ts ClockRecord).
// `target` is null for the cell's own output, or the id of the @interact
// whose function is running, whose output area should receive it.
import { initParser, R, libDir, packageModuleNames, optionalModuleNames, optionalPackageHint, type CompileOptions } from "./compile";
import { typeName } from "./runtime/object";
import { cpCount, onBoundaries } from "./runtime/strpos";
import { needsMore, completeIn, ipythonSyntax, ipythonCleanup } from "./interactive";
import { dropLeadingLines, leadingLines } from "./leading-lines";
import { MAGIC_PRE, MAGIC_POST, GET_IPYTHON, magicTransform, QUITTERS, matlabQuit, outputHistory, cellMagicBodyStart } from "./magic-syntax";
import { magmaToPython, MagmaSyntaxError, MagmaSession } from "./magma";
import { magmaSessionRan } from "./magma-session";
import { installMagmaCompile } from "./magma-builtin";
import { matlabToPython, MatlabSyntaxError, matlabSyntaxMessage, matlabHostOps, matlabIsIncomplete, pyName } from "./matlab";
import { mangleLocals, localPrefix } from "./dataflow";
import { restoreDefNames, RENAME_HELPER, takeInitLines } from "./rename";
import { unbox, sageLayer } from "./runtime/object";
import { bundleMetadata } from "./runtime/index";
import { checkParams, type LiveAnswer, type LiveOp, type LiveParams } from "./live-data";
import { consumeCtrlC, INTR_GRADING, rearmCtrlC } from "./runtime/interrupt";
import { listingEpoch } from "./runtime/listing-epoch";
import { DISPLAY_ENVELOPE, displayCost, UPDATE_MAX_BYTES } from "./output-cost";
import { startLimits, type LimitsText } from "./limits";
import { modeOfFlags } from "./modes";
import { rillCellSource, rillIsIncomplete, rillQuit } from "./rill";

// (a widget's redraw, lib/ipywidgets' update: at most this large (a control's description, not output), and each
//  widget's sent at most this often while a run goes on, its latest at the run's end)
const UPDATE_EVERY_MS = 30;

// __pyjs_compile_magma__: Magma for one Python driver, the LaTeX editor's Run (src/magma-builtin.ts)
installMagmaCompile(R);

// The modules a language's first use of something else imports, which its start leaves out: imported one a request
// ({warm, ahead}), while the page is idle after a run in that language, so that use doesn't wait for them. Each entry
// is one step (at most about a quarter of a second, nothing else running meanwhile): a module, and the library files
// it needs that no start has fetched, which the browser's worker fetches first (web/worker.ts).
export const READ_AHEAD: Record<string, [module: string, ...files: string[]][]> = {
  // (the intrinsics' argument types, which most first calls need, finite fields, then what a first number field and a
  // first elliptic curve import: lib/_magma.py's _OnUse)
  magma: [
    ["_magma_types", "_magma_types.py"],
    ["_sage_ff", "_sage_ff.py"],
    ["_sage_ffsub", "_sage_ffsub.py"],
    ["_sage_nf", "_sage_nf.py", "_erh.py"],
    ["_magma_nf", "_magma_nf.py"],
    ["_sage_modular", "_sage_modular.py"],
    ["_sage_ec", "_sage_ec.py", "_sage_ec_local.py"],
    ["_sage_ec_qq", "_sage_ec_qq.py"],
  ],
};

export interface Session {
  // text Python wrote to a file descriptor (1 or 2), when the host captures it
  write(fd: number, text: string): void;
  handle(m: any): Promise<void>;
  // the library files the next {warm, ahead} of `mode` imports ([] when nothing is left)
  aheadFiles(mode: string): string[];
  // the interpreter is initialized
  ready: Promise<unknown>;
  // (tests) the language environments loaded so far, and the loads attempted
  stats(): { loaded: string[]; loads: number };
}

// Tests only: called between the admission's steps (1: after the first
// cutoff check, 2: after the stale bit's clear) and just before a language's
// load, so a test can land a Stop exactly there.
export interface SessionHooks {
  admit?(step: 1 | 2, id: number): void;
  beforeLoad?(mode: string, id: number): void;
}

// Around each run (TimeTravel replay, web/replay-env.ts): begin(m) as it
// starts, and end()'s fields are added to its {id, done} message.
export interface RunHooks {
  begin(m: any): void;
  end(): Record<string, unknown>;
}

// (a reactive cell's `above`: the keys of at most this many cells above it are looked at for _, __ and ___)
const MAX_ABOVE = 4096;
/** A SystemExit's status as text (a cell exiting with a message): at most
 * STATUS_MAX characters, the rest said not written (HARD-8E4-1); a fixed
 * text if it can't be made text, its __str__ raising (CORR-8E4-2).  Also
 * the Jupyter kernel's (src/kernel.ts). */
export const STATUS_MAX = 4096;
export function exitText(code: unknown): string {
  let t: string;
  try {
    t = String(R.str(code));
  } catch {
    return "(an exit status that could not be written as text)";
  }
  if (t.length <= STATUS_MAX) return t;
  const n = cpCount(t);
  if (n <= STATUS_MAX) return t;
  return `${prefix(t, STATUS_MAX)}… (${n - STATUS_MAX} more characters)`;
}

// First n code points, without making a copy or an index of the whole string.
function prefix(s: string, n: number): string {
  if (s.length <= n) return s;
  let i = 0;
  while (n-- > 0 && i < s.length) i += s.codePointAt(i)! > 0xffff ? 2 : 1;
  return s.slice(0, i);
}

// add_note appends strings to the exception's list. Share the status budget
// across the value and all note lines, even for a list of empty strings.
function exitNotes(exc: any, value: string): string {
  if (!Array.isArray(exc.__notes__)) return "";
  let left = STATUS_MAX - cpCount(value), text = "";
  for (const item of exc.__notes__) {
    if (left <= 0) break;
    const note = unbox(item);
    if (typeof note !== "string") continue;
    const part = prefix(note, left - 1);
    text += "\n" + part;
    if (part.length < note.length) return text + "…";
    left -= 1 + cpCount(part);
  }
  return text;
}

/** A SystemExit's code as CPython reads it (Python/pythonrun.c, #12672): when a class before SystemExit in the
 * exception's MRO defines code or __getattribute__, that is asked (a property, a class attribute, an override);
 * otherwise SystemExit's own member, which is never missing (deleted or never set, it is None: a __getattr__ isn't
 * asked), the status this runtime keeps (exc.$code).  If the lookup raises, the
 * status is the exception itself, written as text, as CPython's; but where a class has its own __getattribute__, that
 * kept status: the runtime doesn't model every descriptor-bound one (#16428's review).  src/cli.ts, src/exit-status.ts and
 * src/notebook-session.ts (the cell's and the kernel's) each have this rule. */
export function systemExitCode(exc: any): any {
  let asked = false, custom = false;
  for (const c of R.typeOf(exc).$mro) {
    if (c === R.T.SystemExit) break;
    if (c.$dict.get("code") !== undefined) asked = true;
    if (c.$dict.get("__getattribute__") !== undefined) asked = custom = true;
  }
  if (!asked) return exc.$code ?? null;
  try {
    return R.getattr(exc, "code");
  } catch {
    return custom ? (exc.$code ?? null) : exc;
  }
}

/** A SystemExit status's text for a report (the kernel's error value): its
 * str(), or an integer's value when its __str__ raises, never an exception
 * (an int subclass whose __str__ raises once crashed the kernel's worker,
 * #16428's review). */
export function statusText(code: any): string {
  try {
    return String(R.str(code));
  } catch {}
  try {
    if (R.typeOf(code).$mro.includes(R.T.int)) return BigInt(unbox(code)).toString();
  } catch {}
  return "(an exit status that could not be written as text)";
}

/** Whether a program's tree (lists of statements, in functions and branches too) imports sage or one of its modules. */
function importsSage(t: any): boolean {
  if (Array.isArray(t)) return t.some(importsSage);
  if (t?._type === "Import") return t.names.some((a: any) => /^sage(\.|$)/.test(a.name));
  if (t?._type === "ImportFrom") return !t.level && /^sage(\.|$)/.test(t.module ?? "");
  return ["body", "orelse", "handlers", "finalbody", "cases"].some((k) => Array.isArray(t?.[k]) && importsSage(t[k]));
}

/** How a SystemExit's status ends a cell, by Python's rule (its type, not
 * how this runtime holds it, CORR-588-1): None, or an integer (bool and int
 * subclasses too, their integer as stored) that is 0, ends it well; another integer fails it, saying
 * nothing; anything else fails it, its text written (exitText). */
export function exitStatus(code: unknown): { ok: boolean; text: string | null } {
  if (code === null || code === undefined) return { ok: true, text: null };
  try {
    // (its integer as stored, as CPython reads it: an int subclass's __bool__ is not asked, CORR-AD9-1)
    if (R.typeOf(code).$mro.includes(R.T.int)) return { ok: BigInt(unbox(code)) === 0n, text: null };
  } catch {}
  return { ok: false, text: exitText(code) };
}

// post: sends a message to the page.  captureStreams: replace sys.stdout and
// sys.stderr's writers (the browser's fs shim captures them instead).
//
// limit (with captureStreams): at most item characters of streams and
// displays a run, run in all (a clear_output() gives its run's back), cut
// where they are written, so that no message is bigger; past either, the
// rest is dropped and {id, cut: "item" | "run" | "displays"} said once a run (board run's
// command line: a print of 40 MB is not copied to the main thread, HARD-BBE-1).
// A display costs its envelope too (output-cost.ts displayCost), and at most `displays` of
// them are posted a run: a million empty displays are not a million messages
// kept for free (HARD-58F-1).
// limits: the engine limits (src/limits.ts), or a promise of them (the
// browser worker's init message); the session's runtime is given them before
// anything else runs, and is never ready if they are invalid (ready rejects
// with a LimitsError).  None: the defaults.
// stdin: how input() asks the person for a line, synchronously (the browser
// worker waits on shared memory the page fills, web/worker.ts): the line
// typed, null for end of input, or {interrupted: true} if a Stop came while
// it waited.  None: input() reads end of input, as CPython with no stdin.
export type StdinRequest = { id: number; target: number | null; prompt: string };
// liveData: how lib/_sbdata_live.py asks the page for data fetched live
// (src/live-data.ts), synchronously as stdin: the page's checked answer.
// None: every request is unavailable, as on the command line.
export type LiveRequest = { id: number; target: number | null; op: LiveOp; params: LiveParams };
export type StdinAnswer = string | null | { interrupted: true };
export class LimitsError extends Error {}
export function notebookSession(post: (m: any) => void, opts: { captureStreams?: boolean; init?: (R: any) => void; runs?: RunHooks; limit?: { item: number; run: number; displays: number }; limits?: LimitsText | Promise<LimitsText>; hooks?: SessionHooks; stdin?: (req: StdinRequest) => StdinAnswer; liveData?: (req: LiveRequest) => LiveAnswer | null } = {}): Session {
  let current: number | null = null;
  // (the Run all groups (`stopGroup`) one of whose runs failed: the last few, a group's runs being queued together)
  let failedGroups: string[] = [];
  // (the interact whose area the output goes to, else null; one run inside another's (a widget set in its function)
  // goes back to the outer one's when it ends)
  let target: number | null = null;
  let targets: number[] = [];
  const untarget = () => { target = null; targets = []; };
  // (what the text being written is, when it is a run's error or its value: said with each of its stream messages, so
  //  a page can keep it as Jupyter's error or execute_result, and one that doesn't still shows the text: tagged)
  // (`mark`: which error or value, one number per tagged write in a session, so two values in a row are two outputs)
  let tag: ({ exception: { ename: string; evalue: string } } | { result: true }) & { mark?: number } | null = null;
  let marks = 0;
  // (`joins`, per stream: the cut before this stream's next message was only tagged()'s own flush, not one the run made
  //  (a flush, a display, the 100 ms rule); said with that message, so the old replay hash (outOld,
  //  web/notebook/worker-kernel.js) can run the text on as it was cut before tagged() existed)
  const joins = [false, false, false], posts = [0, 0, 0];
  const write = (fd: number, text: string) => {
    if (current !== null && text) {
      post({ id: current, target, stream: fd === 2 ? "stderr" : "stdout", text, ...(tag ?? {}), ...(joins[fd] ? { joins: true } : {}) });
      posts[fd]++;
    }
    joins[fd] = false;
  };
  // (tagged()'s flush: what it posted ends at a cut the run didn't make; a stream it posted nothing on is as it was)
  const cutFlush = () => {
    const before = [...posts], was = [...joins];
    flush();
    for (const fd of [1, 2]) joins[fd] = posts[fd] > before[fd] || was[fd];
  };
  // (`f`'s writes alone in their messages, each with `t`)
  const tagged = (t: NonNullable<typeof tag>, f: () => void) => {
    cutFlush();
    tag = { ...t, mark: ++marks };
    try {
      f();
      cutFlush();
    } finally {
      tag = null;
    }
  };
  const used = { item: 0, run: 0, cut: false, displays: 0 };
  // (widgets' redraws: when each was last sent, and the latest held back since: the update host op)
  const updatesAt = new Map<string, number>();
  const updatesHeld = new Map<string, unknown>();
  const room = () => (opts.limit ? Math.min(opts.limit.item - used.item, opts.limit.run - used.run) : Infinity);
  const cut = (why?: "displays") => {
    if (!used.cut && current !== null) post({ id: current, cut: why ?? (opts.limit!.item - used.item <= opts.limit!.run - used.run ? "item" : "run") });
    used.cut = true;
  };
  if (opts.captureStreams) {
    // at least every 100 ms during a run, as the Jupyter kernel does
    let last = 0;
    for (const [stream, fd] of [[R.stdout, 1], [R.stderr, 2]] as [any, number][]) {
      stream.write = function (s: string) {
        if (opts.limit && current !== null) {
          if (used.cut) return;
          const n = room();
          if (s.length > n) {
            if (n > 0) {
              // The stream budget counts UTF-16 units. Leave a pair that cannot fit for the cut.
              this.buf.push(s.slice(0, onBoundaries(s, 0, n) ? n : n - 1));
              used.item += n;
              used.run += n;
            }
            this.flush();
            cut();
            return;
          }
          used.item += s.length;
          used.run += s.length;
        }
        this.buf.push(s);
        this.size += s.length;
        const now = Date.now();
        if (this.size > 1 << 14 || now - last > 100) {
          last = now;
          this.flush();
        }
      };
      stream.flush = function () {
        // (a flush with nothing held is still a cut the run made: the next message doesn't join)
        if (!this.buf.length) joins[fd] = false;
        if (this.buf.length) {
          const text = this.buf.join("");
          this.buf = [];
          this.size = 0;
          write(fd, text);
        }
      };
    }
  }
  const flush = () => {
    R.stdout.flush();
    R.stderr.flush();
  };
  let ipythonDisplay = true;
  // (how the notebook's figures are shown, its page's choice (Figures in its ⋯ menu, kept in the notebook): given
  // with each run; the notebook's code may still say otherwise, lib/_graphics.py figures)
  let pageFigures: string | null = null;
  R.host = {
    figures: () => pageFigures,
    // (a Python cell's value shown as IPython shows it, src/runtime/index.ts
    // displayText; a Sage, Magma or MATLAB cell's keeps the repr, as
    // SageMath's shell shows <class 'int'>; set by each run)
    get ipython() {
      return ipythonDisplay;
    },
    // (MATLAB: a function file, name.m, found on the path, as Python)
    ...matlabHostOps(),
    // (`result`: the run's value, shown by the displayhook: said, as Jupyter's execute_result)
    display(bundle: Record<string, string>, result = false) {
      if (current === null) return false;
      flush();
      const metadata = bundleMetadata(bundle);
      if (opts.limit) {
        if (used.cut) return true;
        const n = displayCost(bundle, metadata);
        if (n > room() || used.displays >= opts.limit.displays) {
          cut(n > room() ? undefined : "displays");
          return true;
        }
        used.item += n;
        used.run += n;
        used.displays++;
      }
      // (its metadata too, when it has any: a PNG's size to show it at, src/runtime/index.ts bundleMetadata;
      // charged with the bundle above)
      post({ id: current, target, display: bundle, ...(metadata ? { metadata } : {}), ...(result ? { result: true } : {}) });
      return true;
    },
    // (the run's value as text, written by `f`: said, as Jupyter's execute_result)
    result(f: () => void) {
      tagged({ result: true }, f);
    },
    interact(spec: string) {
      if (current === null) return false;
      flush();
      if (opts.limit) {
        if (used.cut) return true;
        const n = DISPLAY_ENVELOPE + spec.length;
        if (n > room() || used.displays >= opts.limit.displays) {
          cut(n > room() ? undefined : "displays");
          return true;
        }
        used.item += n;
        used.run += n;
        used.displays++;
      }
      post({ id: current, target, interact: JSON.parse(spec) });
      return true;
    },
    // a widget changed from Python (lib/ipywidgets): its controls redrawn where they are shown. A redraw isn't output
    // (no part of the run's output limit, nor of its replay); each widget's is sent at most every UPDATE_EVERY_MS, the
    // latest one held until then or the run's end, so a loop setting a progress bar a million times animates it and
    // ends on its last value without flooding the page
    update(spec: string) {
      if (current === null) return false;
      if (spec.length > UPDATE_MAX_BYTES) return true;
      let u: any;
      try {
        u = JSON.parse(spec);
      } catch {
        return true;
      }
      if (!u || typeof u !== "object" || u.controls == null || typeof u.controls !== "object") return true;
      const now = performance.now();
      for (const [name, control] of Object.entries(u.controls)) {
        const key = `${u.id}\u0000${name}`;
        const one = { id: u.id, controls: { [name]: control } };
        if (now - (updatesAt.get(key) ?? -Infinity) >= UPDATE_EVERY_MS) {
          updatesAt.set(key, now);
          updatesHeld.delete(key);
          flush();
          post({ id: current, update: one });
        } else updatesHeld.set(key, one);
      }
      return true;
    },
    target(t: number | null) {
      flush();
      if (t == null) targets.pop();
      else targets.push(t);
      target = targets.at(-1) ?? null;
    },
    clear_output() {
      flush();
      used.run -= used.item;
      used.item = 0;
      used.cut = false;
      used.displays = 0;
      if (current !== null) post({ id: current, target, clear: true });
    },
    // global names whose widgets changed (lib/ipywidgets: the reactive notebook)
    changed_names(spec: string) {
      if (current === null) return false;
      for (const n of JSON.parse(spec)) changedNames.add(String(n));
      return true;
    },
    // input(): a line the page asks the person for (opts.stdin), when the
    // host gives a way to ask; otherwise input() reads end of input
    ...(opts.stdin
      ? {
          input(prompt: string) {
            if (current === null) return null;
            flush();
            return opts.stdin!({ id: current, target, prompt });
          },
        }
      : {}),
    // lib/_sbdata_live.py's one operation (src/live-data.ts): its parameters
    // checked here before anything is asked, and never in a graded run
    ...(opts.liveData
      ? {
          live_data(op: string, params: string) {
            const no = JSON.stringify({ error: "unavailable" });
            if (current === null || typeof op !== "string" || typeof params !== "string" || params.length > 4096) return no;
            if ((Atomics.load(R.INTR as Int32Array, 0) & INTR_GRADING) !== 0) return no;
            let p: unknown;
            try {
              p = JSON.parse(params);
            } catch {
              return no;
            }
            const c = checkParams(op, p);
            if ("refused" in c) return no;
            flush();
            const a = opts.liveData!({ id: current, target, op: op as LiveOp, params: c.params });
            // (a Stop came while it waited: it is this KeyboardInterrupt, not another one at the next check)
            if (a && "error" in a && a.error === "interrupted") consumeCtrlC(R.INTR);
            return a ? JSON.stringify(a) : no;
          },
        }
      : {}),
  };
  let changedNames = new Set<string>();
  let seededBefore = false;
  // page-order scoping's names in the running cell, and as written (xʹ2 -> x)
  let scopedNames: [string, string][] = [];
  let renameHelper = false;

  // (Magma: the names the session's cells have bound, for the next cell's translation, #3496)
  const magmaSession = new MagmaSession();
  const ready = (async () => {
    await initParser();
    const sys = R.importModule("sys");
    sys.path.push(libDir());
    const bad = startLimits(R, (await opts.limits) ?? null);
    if (bad !== null) throw new LimitsError(bad);
    sys.argv.push("");
    opts.init?.(R);
    const main = R.newModule("__main__");
    main.__builtins__ = R.builtins;
    R.dictSet(R.sysModules, "__main__", main);
    // A namespace for the session's own Python (interact updates, figure flushing).
    const host = R.newModule("__sagebrush_host__");
    host.__builtins__ = R.builtins;
    // display(), a builtin in a notebook, as IPython makes it (display(widget)
    // without an import is common): IPython.display's, imported when first used
    R.loader.exec("import builtins as _b\ndef display(*objs, **kw):\n    from IPython.display import display as _d\n    return _d(*objs, **kw)\n_b.display = display\ndel _b, display\n", host, "exec", "<init>");
    // get_ipython(), also a builtin in a notebook (Jupyter's exports call
    // get_ipython().run_line_magic): lib/_pyjs_magic.py's shell
    R.loader.exec(GET_IPYTHON, host, "exec", "<init>");
    // IPython's output history (_, __, ___), as in a Jupyter notebook; no execution count here: the page counts
    R.loader.exec(outputHistory(false), host, "exec", "<init>");
    return { main, host };
  })();

  // A language's environment, loaded once (X1): Sage's names in __main__,
  // Magma's and MATLAB's runtime modules.  Recorded only when the load
  // succeeded: an interrupted or failed one is tried again by the next
  // request in that language.
  const loaded = new Set<string>();
  let loads = 0;
  let toldSage = false; // (whether a Python cell that imports sage after a Sage cell has had its note)
  const LOAD: Record<string, [string, "main" | "host"]> = {
    sage: ["import _sage_lazy as _sage_lazy_; _sage_lazy_.session(globals()); del _sage_lazy_\n", "main"],
    magma: ["import _magma\n", "host"],
    matlab: ["import _matlab\n", "host"],
    r: ["import _rill\n", "host"],
  };
  const modeOf = (m: any) => modeOfFlags(m) ?? "python";
  /** The language's environment: "ready", "interrupted" (a Stop during the
   * load) or {error, text} (it raised; text its traceback).  Synchronous:
   * the interpreter runs one thing at a time, so loads never overlap. */
  function ensureMode(mode: string, main: any, host: any, id: number): "ready" | "interrupted" | { error: string; text: string } {
    const what = LOAD[mode];
    if (!what || loaded.has(mode)) return "ready";
    opts.hooks?.beforeLoad?.(mode, id);
    loads++;
    try {
      R.loader.exec(what[0], what[1] === "main" ? main : host, "exec", "<" + mode + ">");
    } catch (e) {
      const exc = R.toPyExc(e);
      if (R.typeOf(exc).$mro.includes(R.T.KeyboardInterrupt)) return "interrupted";
      const text = String(R.formatException(exc));
      const lines = text.trim().split("\n");
      return { error: `the ${mode} environment didn't load: ${lines[lines.length - 1] || "an exception"}`, text };
    }
    loaded.add(mode);
    return "ready";
  }
  const aheadAt: Record<string, number> = {};
  const aheadLeft = (mode: string) => (READ_AHEAD[mode] ?? []).slice(aheadAt[mode] ?? 0);
  /** Import `mode`'s next module of READ_AHEAD; how many are left (none after a failure: its first use then says why),
   * or "interrupted" (a Stop: the module is as never imported). */
  function readAhead(mode: string): number | "interrupted" {
    const left = aheadLeft(mode);
    if (!loaded.has(mode) || !left.length) return 0;
    try {
      R.importModule(left[0][0]);
    } catch (e) {
      if (R.typeOf(R.toPyExc(e)).$mro.includes(R.T.KeyboardInterrupt)) return "interrupted";
      aheadAt[mode] = READ_AHEAD[mode].length;
      return 0;
    }
    aheadAt[mode] = (aheadAt[mode] ?? 0) + 1;
    return left.length - 1;
  }
  /** Whether request `id` may run (X1-R2-STOP): not cancelled by a Stop
   * (the page writes the cutoff INTR[1], then sets bit 0).  The cutoff is
   * read, a stale Ctrl-C (bit 0, from a Stop for earlier requests) cleared,
   * and the cutoff read again; Python follows at once, with no await.  A
   * Stop landing between the reads cancels this request (the bit, kept or
   * cleared, could only have interrupted it: nothing runs at an admission;
   * a kept one is the next admitted request's to clear); one after them
   * interrupts the Python it then runs. */
  function admit(id: number): boolean {
    if (id <= Atomics.load(R.INTR, 1)) return false;
    opts.hooks?.admit?.(1, id);
    Atomics.and(R.INTR, 0, ~1);
    opts.hooks?.admit?.(2, id);
    return id > Atomics.load(R.INTR, 1);
  }
  const moduleNames = () => [
    ...R.builtinModuleNames(),
    ...Object.keys((globalThis as any).__PYJS_LIB__ ?? {}).map((k) => k.split("/")[0].replace(/\.py$/, "")),
    ...packageModuleNames(),
  ];

  // (a SystemExit in this run: whether its status was a success; null if none)
  let exitSeen: boolean | null = null;
  // (the Console's exit() and quit(), installed at its first run)
  let quitters = false;
  // Run Python, reporting an exception as a traceback on stderr; false if it raised.
  // (`count`: a cell's execution count, its own syntax error said as IPython says it, cellSyntaxError)
  function run(src: string, ns: any, mode: string, filename: string, o: CompileOptions = {}, count: number | null = null, reactive = false): boolean {
    try {
      R.loader.exec(src, ns, mode, filename, o);
      return true;
    } catch (e) {
      const exc = R.toPyExc(e);
      flush();
      untarget();
      if (R.typeOf(exc).$mro.includes(R.T.SystemExit)) {
        // Python and Sage cells: ipykernel reports even a zero or absent status as
        // an error. Use the exception's bounded text, with no stack frames.
        if (mode === "cell") {
          const ename = typeName(exc), evalue = exitText(exc);
          const line = evalue ? `${ename}: ${evalue}` : ename;
          tagged({ exception: { ename, evalue } }, () => R.stderr.write(line + exitNotes(exc, evalue) + "\n"));
          return false;
        }
        // Keep process status semantics for the Console and translated code.
        // Magma (exec) has already printed its own error before SystemExit(1).
        const s = exitStatus(systemExitCode(exc));
        exitSeen = s.ok;
        if (s.ok) return true;
        if (s.text !== null) R.stderr.write(s.text + "\n");
        return false;
      }
      // A magic Sagebrush does not have, or used wrongly (lib/_pyjs_magic.py's
      // UsageError): its one line, as IPython prints a UsageError, without the
      // frames of the magic's machinery.
      const ty = R.typeOf(exc);
      if (ty.$qualname === "UsageError" && ty.$module === "_pyjs_magic") {
        const lines = String(R.formatException(exc)).trimEnd().split("\n");
        R.stderr.write(lines[lines.length - 1].replace(/^_pyjs_magic\.UsageError\b/, "UsageError") + "\n");
        return false;
      }
      // (a cell's renamed `_` names are shown as written)
      // (and page-order scoping's names, as written: the run's `scoped`)
      let text = cellSyntaxError(exc, R.formatException(exc), count).replace(/\b_cell_[A-Za-z0-9]+(?=_\w)/g, "");
      // A module Sagebrush does not include: the traceback, then why, in one sentence.
      // (one of an optional package: which, and to load it in the notebook's package set)
      const optionalHint = ty.$mro.includes(R.T.ModuleNotFoundError) ? optionalPackageHint(exc.name, "load it in this notebook's package set") : null;
      if (optionalHint !== null) text += optionalHint;
      else if (ty.$mro.includes(R.T.ModuleNotFoundError) && typeof exc.name === "string" && exc.name !== "" && !moduleNames().includes(exc.name)) {
        text += `Sagebrush runs a Python of its own, compiled to JavaScript: it includes numpy, parts of scipy, a subset of matplotlib.pyplot, ipywidgets and a subset of the standard library, and packages cannot be installed. '${exc.name}' is not included (yet).\n`;
      }
      // (input() where nobody can be asked for a line, as on a host or where no memory is shared: said, since the end of the input
      // is no news of it. By the error it raised, however the code calls it; never of a program's own EOFError)
      if ((mode === "cell" || mode === "single") && R.nobodyToAsk.has(exc)) text += `input() can't ask for a line here: give the value in the ${mode === "cell" ? "cell" : "code"} instead.\n`;
      // (whole names only: xʹ2 is not the start of xʹ20)
      for (const [n, w] of scopedNames) text = text.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}\\p{Mn}_])`, "gu"), w);
      // (said as the run's error: its type's name, as ipykernel's ename, and its str(), its evalue; the traceback is
      //  the text)
      let evalue = "";
      try {
        evalue = String(R.str(exc));
      } catch {}
      // Only a reactive notebook sends the list of cells above (even the first sends []). A private
      // name such as _i2 may have had its cell prefix added by mangleLocals.
      const missing = reactive && ty === R.T.NameError ? R.getattr(exc, "name") : null;
      if (typeof missing === "string" && /^(?:Out|In|(?:_cell_[A-Za-z0-9]+)?_i?\d+)$/.test(missing)) {
        const name = missing.replace(/^_cell_[A-Za-z0-9]+(?=_)/, "");
        // A private _1 in a different cell is a scope error, not a request for output history.
        const privateName = name.startsWith("_") && Object.keys(ns).some(k => k.endsWith(name) && /^_cell_[A-Za-z0-9]+_i?\d+$/.test(k));
        const hint = "a reactive notebook has no Out[]/_N: give the value a name (x = ...) and use x";
        evalue = evalue.replace(/\b_cell_[A-Za-z0-9]+(?=_\w)/g, "");
        if (!privateName) {
          text += hint + "\n";
          evalue += "\n" + hint;
        }
      }
      tagged({ exception: { ename: typeName(exc), evalue } }, () => R.stderr.write(text));
      return false;
    }
  }

  /** What the session itself runs before a cell's own code. A Stop taken there is the cell's: the step is done again
   * (each may be), so the next cells find it done, and the Stop is set again for the cell, which ends as one stopped in
   * its first line does. Nothing of the step is shown. */
  function prepare(host: any, src: string, filename: string): boolean {
    let stopped = false;
    for (let i = 0; i < 5; i++) {
      try {
        R.loader.exec(src, host, "exec", filename);
        break;
      } catch (e) {
        // (any other error: shown, as a run's is)
        if (!R.typeOf(R.toPyExc(e)).$mro.includes(R.T.KeyboardInterrupt)) return run(src, host, "exec", filename);
        stopped = true;
      }
    }
    if (stopped) rearmCtrlC();
    return true;
  }

  // Figures a cell made with matplotlib.pyplot and did not show: show them now, as Jupyter does.
  // And files the cell wrote without closing them: write them now.
  // (and %autoreload's record of the modules the cell imported)
  const FLUSH_FIGURES = "import sys as _s\n_p = _s.modules.get('matplotlib.pyplot')\nif _p is not None: _p._flush_figures()\n_o = _s.modules.get('_pyjs_open')\nif _o is not None: _o._flush_all()\n" + MAGIC_POST;

  // A board question's check, or a computed hint (lib/_sb_check.py): its
  // code, in the board's language, run in a copy of the board's names with
  // `answer` bound; its last expression's value kept (as `__sb_value__`):
  // the verdict, as JSON.  Python and Sage boards (Magma's and MATLAB's
  // come later: said so).
  function evaluate(m: any, host: any): string {
    const e = m.evaluate ?? {}, finish = (error: string | null) => {
      // (by expressions only: no name bound or deleted where the board's names are, a board's _j or _sb_check its own, the correctness review's CORR-AE0-1)
      run(`__import__("_sb_check").finish(__import__("json").loads(${JSON.stringify(JSON.stringify(error))}))\n`, host, "exec", "<check>");
      return String(R.getattr(R.importModule("_sb_check"), "out"));
    };
    if (m.magma || m.matlab) return finish("a question's check runs in Python and Sage boards (Magma and MATLAB come later)");
    if (typeof e.code !== "string") return finish("no code");
    let answer: string;
    try { answer = JSON.stringify(e.answer ?? null); } catch { return finish("its answer is not JSON data"); }
    if (!run(`__import__("_sb_check").prepare(${JSON.stringify(answer)})\n`, host, "exec", "<check>")) return finish("its answer could not be given to it");
    // (the value of its last expression kept: an expression statement at its end assigned to __sb_value__)
    const keep = (t: any) => {
      const last = t.body?.[t.body.length - 1];
      if (last?._type !== "Expr") return;
      const pos = { lineno: last.lineno, col_offset: last.col_offset, end_lineno: last.end_lineno, end_col_offset: last.end_col_offset };
      t.body[t.body.length - 1] = { _type: "Assign", targets: [{ _type: "Name", id: "__sb_value__", ctx: { _type: "Store" }, ...pos }], value: last.value, type_comment: null, ...pos };
    };
    try {
      R.loader.exec(e.code + "\n", R.getattr(R.importModule("_sb_check"), "ns"), "exec", "<check>", { sage: !!m.sage, transform: keep });
    } catch (x) {
      const exc = R.toPyExc(x);
      const lines = String(R.formatException(exc)).trim().split("\n"), last = lines[lines.length - 1] || "an exception";
      return finish(/^KeyboardInterrupt\b/.test(last) ? "it was stopped (out of time)" : last);
    }
    return finish(null);
  }

  async function handle(m: any) {
    const { id } = m;
    const { main, host } = await ready;
    // (each request's own order of the import search, src/compile.ts searched: Python's only for a Python cell or check;
    // a request runs to its end with no await, so none sees another's)
    R.loader.plain = m.interact === undefined && (m.code !== undefined || m.evaluate !== undefined) && modeOf(m) === "python";
    // (each asked question's one answer: cancelled, failed, or its own)
    const ask = m.check !== undefined ? "check" : m.complete !== undefined ? "complete" : m.warm !== undefined ? "warm" : null;
    if (ask !== null) {
      const mode = modeOf(m);
      const none = ask === "check" ? { more: false } : ask === "complete" ? { matches: [], prefix: "" } : { warmed: null };
      if (!admit(id)) return post({ id, ...none, interrupted: true, mode, modeReady: loaded.has(mode) || !LOAD[mode] });
      const t = performance.now();
      const r = ensureMode(mode, main, host, id);
      if (r === "interrupted") return post({ id, ...none, interrupted: true, mode, modeReady: false });
      if (typeof r === "object") return post({ id, ...none, error: r.error, mode, modeReady: false });
      if (ask === "warm" && m.ahead === true) {
        const n = readAhead(mode);
        return n === "interrupted" ? post({ id, ...none, interrupted: true, mode, modeReady: true }) : post({ id, warmed: mode, ahead: n, ms: performance.now() - t, mode, modeReady: true });
      }
      if (ask === "warm") return post({ id, warmed: mode, ms: performance.now() - t, mode, modeReady: true });
      if (ask === "check") {
        // Magma's console runs each line as it is entered; MATLAB's waits for the end of an open block
        return post({ id, more: m.magma ? false : m.matlab ? matlabIsIncomplete(m.check) : m.r ? rillIsIncomplete(m.check) : needsMore(m.check, { sage: !!m.sage }), mode, modeReady: true });
      }
      const [matches, prefix] = completeIn(mode, main, m.complete, () => [...new Set(moduleNames())]);
      return post({ id, matches, prefix, mode, modeReady: true });
    }
    if (m.importInfo !== undefined) {
      // Where imports resolve here, for the Share dialog's pre-selection
      // (web/share-client/file-deps.ts, share-ux-plan r2 §2.3): the cwd,
      // sys.path in order, the native modules (which always win: every one,
      // the runtime's own too, and the ones it seeds in sys.modules; never
      // the library's), the library's
      // top-level modules (found under its sys.path entry), and the packages'
      // (the registry's and the optional set's, found after sys.path).
      const sys = R.importModule("sys");
      const path = (R.toArray(sys.path) as unknown[]).filter((d): d is string => typeof d === "string");
      // (unknown is null, never a guess: the dialog then resolves no name in the code, CORR-172, item 1)
      let cwd: string | null = null;
      try {
        cwd = String(R.importModule("os").getcwd());
      } catch {}
      const lib = [...new Set(Object.keys((globalThis as any).__PYJS_LIB__ ?? {}).map((k) => k.split("/")[0].replace(/\.py$/, "")))];
      post({ id, cwd, path, builtins: R.resolvedModuleNames(), lib, packages: [...new Set([...packageModuleNames(), ...optionalModuleNames()])] });
      return;
    }
    // Interrupt (the page wrote INTR[1]): runs queued before it are skipped
    // (admit: the cutoff, a stale Ctrl-C cleared, the cutoff again)
    if ((m.code !== undefined || m.interact !== undefined) && !admit(id)) {
      post({ id, skipped: true });
      return;
    }
    // (a Run all's later run, after one of its runs failed: skipped, as Jupyter's Run all stops at an error)
    const stopGroup = typeof m.stopGroup === "string" ? m.stopGroup : null;
    if (m.code !== undefined && stopGroup !== null && failedGroups.includes(stopGroup)) {
      post({ id, skipped: true });
      return;
    }
    if (m.code === undefined && m.interact === undefined) Atomics.and(R.INTR, 0, ~1); // (anything else: as before)
    current = id;
    // (a new run: the import search lists its folders again, as the page may have changed them meanwhile)
    listingEpoch.n++;
    untarget();
    used.item = 0;
    used.cut = false;
    used.displays = 0;
    exitSeen = null;
    post({ id, start: true });
    // (the run's time, for the reactive notebook's budget: from here, but not
    // counting Sage's one-time load below, which is the interpreter's, not the cell's)
    let t0 = performance.now();
    opts.runs?.begin(m);
    let ok = true, evaluated: string | null = null, modeReady: boolean | null = null, shown: boolean | null = null;
    changedNames = new Set();
    scopedNames = m.scoped && typeof m.scoped === "object" ? Object.entries(m.scoped).filter((e): e is [string, string] => typeof e[1] === "string") : [];
    // A seeded run (the reactive notebook's per-cell seeds): Python's random
    // and numpy.random start from seeds derived from the cell's, whether they
    // are imported already or in the cell (lib/random.py, lib/numpy/random.py
    // read builtins.__pyjs_seed__ when they are), so the numbers do not depend
    // on what ran before.  os.urandom and secrets stay truly random.
    if ("figures" in m) pageFigures = typeof m.figures === "string" && ["auto", "svg", "png", "both"].includes(m.figures) ? m.figures : null;
    const seed = typeof m.seed === "string" && /^[0-9a-f]{64}$/i.test(m.seed) ? m.seed : null;
    if (seed || seededBefore) {
      const words = seed ? Array.from({ length: 8 }, (_, i) => parseInt(seed.slice(8 * i, 8 * i + 8), 16)) : [];
      prepare(host, seed
        ? `import builtins as _b, sys as _s\n_b.__pyjs_seed__ = (0x${seed}, ${JSON.stringify(words)}, [0])\n_g = _s.modules.get('random')\nif _g is not None: _g.seed(0x${seed})\n_g = _s.modules.get('numpy.random')\nif _g is not None: _g.seed(${JSON.stringify(words)})\ndel _b, _s, _g\n`
        : `import builtins as _b\n_b.__pyjs_seed__ = None\ndel _b\n`, "<seed>");
      seededBefore = !!seed;
    }
    if (Array.isArray(m.forget) && m.forget.length) {
      // (names of any script: α, and page-order scoping's xʹ2)
      // (and, for a MATLAB cell's names, a variable named like a Python keyword, lambda, as its translation spells it,
      // _k_lambda (audit B1299); a Python cell's type is not MATLAB's _k_type)
      const names = m.forget.filter((n: unknown) => typeof n === "string" && /^[\p{L}\p{Nl}_][\p{L}\p{Nl}\p{Mn}\p{Mc}\p{Nd}\p{Pc}]*$/u.test(n))
        .flatMap((n: string) => (m.matlab && pyName(n) !== n ? [n, pyName(n)] : [n]));
      // (comprehensions: no name is left bound, even when there is nothing to delete)
      // (and from a Magma session's own names, lib/_magma.py _session, so that a name the library binds too is the
      // library's again in the next cell)
      prepare(host, `import __main__ as _m\n[_m.__dict__.pop(_k, None) for _k in ${JSON.stringify(names)}]\n_s = _m.__dict__.get("_magma_session")\nif isinstance(_s, dict): [_s.pop(_k, None) for _k in ${JSON.stringify(names)}]\ndel _m, _s\n`, "<forget>");
    }
    if (m.interact === undefined && (m.code !== undefined || m.evaluate !== undefined)) ipythonDisplay = !(m.sage || m.magma || m.matlab);
    if (m.interact !== undefined) {
      ok = run(`import _interact\n_interact._update(${Number(m.interact)}, ${JSON.stringify(JSON.stringify(m.values))})\n`, host, "exec", "<interact>");
    } else {
      // (the language's environment first: a failed or stopped load ends the
      // run there, its code not run, the correctness review's WARM-1; the load's time is the
      // interpreter's, not the cell's)
      const mode = modeOf(m), wasLoaded = loaded.has(mode) || !LOAD[mode];
      const r = ensureMode(mode, main, host, id);
      modeReady = r === "ready";
      if (!wasLoaded) t0 = performance.now();
      if (r !== "ready") {
        R.stderr.write(r === "interrupted" ? "KeyboardInterrupt\n" : r.text);
        ok = false;
      } else
      if (m.evaluate !== undefined) {
        evaluated = evaluate(m, host);
      } else
      if (m.magma) {
        // Magma: translated to Python (src/magma.ts); Magma prints its own values
        let py: string | null = null;
        try {
          py = magmaToPython(m.code, m.repl ? "<stdin>" : "<cell>", { session: magmaSession });
        } catch (e) {
          if (!(e instanceof MagmaSyntaxError)) throw e;
          const line = m.code.split("\n")[e.line - 1] ?? "";
          R.stderr.write(`\n>> ${line}\n${" ".repeat(e.col + 2)}^\nUser error: bad syntax: ${e.message} (line ${e.line})\n`);
        }
        if (py !== null) {
          try {
            ok = run(py, main, "exec", "<cell>");
          } finally {
            magmaSessionRan(magmaSession, main);
          }
        } else ok = false;
      } else if (m.r && m.repl && rillQuit(m.code) !== null) {
        // (R's q() at the Console: the session ends, below)
        exitSeen = true;
      } else if (m.r) {
        // R: run on lib/_rill in the session's one R session: variables stay for the next cells; R prints its own
        // values, and an error is R's message on stderr; a figure a cell draws is shown once, at the end of the cell
        R.callObj(R.getattr(R.importModule("_rill"), "host_shows_figures"), []);
        ok = run(rillCellSource(m.code), main, "exec", "<cell>");
        if (ok && R.callObj(R.getattr(R.importModule("_rill"), "cell_failed"), []) === true) ok = false;
      } else if (m.matlab && m.repl && matlabQuit(m.code) !== null) {
        // (MATLAB's exit or quit at the Console: the session ends, below)
        exitSeen = true;
      } else if (m.matlab) {
        // MATLAB: translated to Python (src/matlab.ts) in cell mode: variables and
        // functions stay for the next cells; MATLAB prints its own values, and an
        // error is MATLAB's message on stderr (lib/_matlab.py report_cell)
        let py: string | null = null;
        try {
          py = matlabToPython(m.code, m.repl ? "<stdin>" : "<cell>", { cell: true });
        } catch (e) {
          if (!(e instanceof MatlabSyntaxError)) throw e;
          R.stderr.write(matlabSyntaxMessage(e, m.code, "<cell>"));
        }
        if (py !== null) {
          ok = run(py, main, "exec", "<cell>");
          if (ok && R.callObj(R.getattr(R.importModule("_matlab"), "cell_failed"), []) === true) ok = false;
        } else ok = false;
      } else {
        // "cell" mode: the value of a final expression is displayed, as in Jupyter.
        const mangle = typeof m.mangle === "string" && /^[A-Za-z0-9]+$/.test(m.mangle) ? m.mangle : null;
        if (mangle) prepare(host, `import __main__ as _m\n[_m.__dict__.pop(_k, None) for _k in [k for k in _m.__dict__ if k.startswith(${JSON.stringify(localPrefix(mangle))})]]\ndel _m\n`, "<forget>");
        // (page-order scoping's renamed definitions get their names back: restoreDefNames)
        const scoped = Object.fromEntries(scopedNames);
        if (scopedNames.length && !renameHelper) { prepare(host, RENAME_HELPER, "<rename>"); renameHelper = true; }
        // (page-order scoping's initialization lines, `xʹ2 = x  # page-order
        // scoping`: taken out of the text and run as the first statements, on
        // the first statement's line, so the cell's line numbers are as written)
        const { code, inits } = takeInitLines(m.code);
        // (a cell as IPython cleans it, leading blank lines dropped and whitespace-only lines made empty; the prompt's
        // input as given.  The initialization lines' places, the magics' marks and a cell magic's body line are read
        // from the same text)
        const cellSrc = m.repl ? code : ipythonCleanup(code);
        const dropped = m.repl ? 0 : leadingLines(code);
        // (and of the first line kept, what was dropped with them: a form feed ends a line for IPython, not here)
        const cut = m.repl ? "" : code.slice(0, code.length - dropLeadingLines(code).length);
        const cutBytes = new TextEncoder().encode(cut.slice(cut.lastIndexOf("\n") + 1)).length;
        const initialize = (t: any) => {
          // (each before the first statement after the lines that came before
          // it, or, in a line split for it, from its column on)
          for (const [n, w, at, column] of [...inits].reverse()) {
            const before = Math.max(0, at - dropped), col = column !== undefined && at === dropped + 1 ? column - cutBytes : column;
            let i = t.body.findIndex((st: any) => (col === undefined ? st.lineno > before : st.lineno > before || (st.lineno === before && st.col_offset >= col)));
            if (i < 0) i = t.body.length;
            const ln = t.body[i]?.lineno ?? before + 1, pos = { lineno: ln, col_offset: 0, end_lineno: ln, end_col_offset: 0 };
            const nm = (id: string, store = false) => ({ _type: "Name", id, ctx: { _type: store ? "Store" : "Load" }, ...pos });
            const str = (v: string) => ({ _type: "Constant", value: v, kind: null, ...pos });
            const noArgs = { _type: "arguments", posonlyargs: [], args: [], vararg: null, kwonlyargs: [], kw_defaults: [], kwarg: null, defaults: [] };
            const of = (attr: string) => ({ _type: "Attribute", value: { _type: "Lambda", args: noArgs, body: { _type: "Constant", value: 0, kind: null, ...pos }, ...pos }, attr, ctx: { _type: "Load" }, ...pos });
            // if 'x' in (lambda: 0).__globals__ or 'x' in (lambda: 0).__builtins__: xʹ2 = (lambda: x)()
            t.body.splice(i, 0, {
              _type: "If",
              test: { _type: "BoolOp", op: { _type: "Or" }, values: [
                { _type: "Compare", left: str(w), ops: [{ _type: "In" }], comparators: [of("__globals__")], ...pos },
                { _type: "Compare", left: str(w), ops: [{ _type: "In" }], comparators: [of("__builtins__")], ...pos },
              ], ...pos },
              body: [{ _type: "Assign", targets: [nm(n, true)], value: { _type: "Call", func: { _type: "Lambda", args: noArgs, body: nm(w), ...pos }, args: [], keywords: [], ...pos }, type_comment: null, ...pos }],
              orelse: [], ...pos,
            });
          }
        };
        // (the code of %time and %timeit in the cell's tree first, so the rest applies to it too)
        const magics = magicTransform(!!m.sage, cellSrc);
        let importing = false;
        const transform = (t: any) => { magics(t); importing = importsSage(t); if (inits.length) initialize(t); if (mangle) mangleLocals(t, mangle, { sage: !!m.sage }); if (scopedNames.length) restoreDefNames(t, scoped); };
        prepare(host, MAGIC_PRE, "<autoreload>");
        if (m.repl && !quitters) quitters = prepare(host, QUITTERS, "<site>");
        // (a reactive notebook's cell: _, __ and ___ are the values shown by the nearest cells above it that showed
        // one, `above` the keys of the cells above, nearest first; and what this cell shows is kept by its key)
        if (mangle) prepare(host, `try: __import__('builtins').__pyjs_record_output__.begin(${JSON.stringify(aboveOf(m))})\nexcept Exception: pass\n`, "<outputs>");
        ok = run(ipythonSyntax(cellSrc, !!m.sage) + "\n", main, m.repl ? "single" : "cell", m.repl ? "<stdin>" : "<cell>", { sage: !!m.sage, transform, cellMagicBody: cellMagicBodyStart(cellSrc) ?? undefined }, m.repl ? null : cellCount(m), !m.repl && Array.isArray(m.above));
        // (after a Sage cell the library is loaded in its form for Sage mode, whose integers are Python's: said once)
        if (ok && !m.sage && !toldSage && loaded.has("sage") && !sageLayer.python && importing) {
          toldSage = true;
          R.stderr.write("Whole numbers in this session are Python's, also those that Sage's functions give: 1/2 is 0.5. Write QQ(a)/b, or use a Sage cell.\n");
        }
        if (mangle) shown = ranShown(mangle);
      }
      if (modeReady) run(FLUSH_FIGURES, host, "exec", "<figures>");
    }
    flush();
    // (the widgets' latest redraws held back: sent before the run's end)
    for (const one of updatesHeld.values()) post({ id, update: one });
    updatesHeld.clear();
    updatesAt.clear();
    untarget();
    const more = opts.runs?.end() ?? {};
    // (the Console's session ends: any exit at a Python or Sage prompt, as CPython's; Magma's quit; and MATLAB's exit,
    // not Magma's errors, which end their cell with a failing status)
    const exited = !!m.repl && exitSeen !== null && (exitSeen || !(m.magma || m.matlab));
    if (!ok && stopGroup !== null) {
      if (!failedGroups.includes(stopGroup)) failedGroups = [...failedGroups.slice(-15), stopGroup];
    }
    post({ id, done: true, ms: performance.now() - t0, ...(ok ? {} : { error: true }), ...(exited ? { exited: true } : {}), ...(changedNames.size ? { names: [...changedNames] } : {}), ...(evaluated !== null ? { evaluated } : {}), ...(modeReady !== null ? { mode: modeOf(m), modeReady } : {}), ...(shown !== null ? { shown } : {}), ...more });
    current = null;
  }

  // (the keys of the cells above a reactive cell, nearest first: the page's `above`, each a cell key as `mangle` is,
  // at most MAX_ABOVE; null when the page sends none, so _, __ and ___ stay the interpreter's)
  // (the cell's execution count, the page's `count`: the number its run will show, In[N]; null when it sends none)
  function cellCount(m: any): number | null {
    return Number.isSafeInteger(m.count) && m.count >= 0 ? m.count : null;
  }
  function aboveOf(m: any): string[] | null {
    if (!Array.isArray(m.above)) return null;
    return m.above.filter((k: unknown): k is string => typeof k === "string" && /^[A-Za-z0-9]{1,128}$/.test(k)).slice(0, MAX_ABOVE);
  }
  // (whether the cell just run showed a value, its own being kept by its key for the cells below)
  function ranShown(key: string): boolean {
    try {
      const rec = R.getattr(R.importModule("builtins"), "__pyjs_record_output__");
      return R.callObj(R.getattr(rec, "end"), [key]) === true;
    } catch {
      return false;
    }
  }

  return { write, handle, ready, aheadFiles: (mode) => aheadLeft(mode)[0]?.slice(1) ?? [], stats: () => ({ loaded: [...loaded], loads }) };
}

// (Python's str.isspace, one code point)
const PY_SPACE = /^[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]$/u;
/** A cell's own syntax error, IPython's way: a SyntaxError (IndentationError, _IncompleteInputError) raised compiling
 * the cell, `text` its traceback as CPython formats it (`  File "<cell>", line L` and no frames), shown as IPython 9's
 * ListTB shows one: `  Cell In[N], line L` with the cell's execution count N, the line stripped of the whitespace at
 * both ends, and one caret under the offset counted from the line's indentation on, the whitespace before it kept
 * (tabs too).  Checked against IPython 9.19 on CPython 3.14.  Anything else, or no count, keeps `text`.  Also the
 * Jupyter kernel's (src/kernel.ts). */
export function cellSyntaxError(exc: any, text: string, count: number | null): string {
  if (count === null || !text.startsWith('  File "<cell>", line ') || !R.typeOf(exc).$mro.includes(R.T.SyntaxError)) return text;
  const lines = text.split("\n");
  // (CPython's line and carets, each indented four spaces, then the exception's own line(s))
  let k = 1;
  while (k < lines.length && lines[k].startsWith("    ")) k++;
  const out = [`  Cell In[${count}], line ${String(R.str(exc.lineno))}`];
  if (typeof exc.text === "string") {
    const t: string[] = Array.from(exc.text as string);
    let i = 0, j = t.length;
    while (i < j && PY_SPACE.test(t[i])) i++;
    while (j > i && PY_SPACE.test(t[j - 1])) j--;
    out.push("    " + t.slice(i, j).join(""));
    const off = exc.offset === null || exc.offset === undefined ? NaN : Number(exc.offset);
    if (Number.isInteger(off)) {
      // (text[i:offset - 1], as Python slices: a negative end counted from the end)
      const end = off - 1 < 0 ? Math.max(0, t.length + off - 1) : off - 1;
      out.push("    " + t.slice(i, end).map((c) => (PY_SPACE.test(c) ? c : " ")).join("") + "^");
    }
  }
  return [...out, ...lines.slice(k)].join("\n");
}
