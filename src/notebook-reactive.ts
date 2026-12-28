// The reactive notebook's scheduler (design/reactive-notebook.md): what runs
// when a cell is run, edited, added or deleted, in which order, and what is
// stale.  Pure logic behind a small host interface, so that it is tested
// without a browser (test/notebook-reactive.test.ts); web/notebook/notebook.js
// is its host in the page.
//
// marimo's semantics (marimo/_runtime/runtime.py mutate_graph and
// runner/cell_runner.py, Apache-2.0, see NOTICE.md):
//
//   - The graph holds each cell's code as last submitted (run), not as being
//     edited.  Running cells registers their code; cells that were children
//     of a changed cell, and cells whose errors went away, must run too.
//   - Errors (multiple definitions, cycles, syntax) are reported on the
//     cells just submitted, and on previously valid cells only if they are
//     downstream of one: a new cell redefining `x` does not break the cell
//     that defined it first ("no action at a distance").
//   - Running a cell first runs its stale ancestors; then its descendants,
//     in topological order with ties in page order.
//   - Before a cell runs, the names it defined are deleted from the
//     interpreter, so a definition removed from the code really disappears.
//   - A cell that raises cancels its descendants in the run; they wait for it.
//
// Ours besides (each in design/reactive-notebook.md):
//
//   - The budget: cells run automatically (descendants, not the cells asked
//     for) only while their time fits in it: in graph order, a cell runs if
//     its last run time fits in what is left, and otherwise waits, stale,
//     with the cells below it.  Infinity is marimo's autorun, 0 its lazy mode.
//   - Manual cells never run automatically.
//   - #1477: a name several cells define, while no cell reads it, is not an
//     error (src/notebook-graph.ts); when its definers drop to one, that
//     cell reruns, so the value is its own.
//   - A run can mutate several cells at once (an agent's batch of edits) and
//     then runs once.
//   - Mutation tracking: a cell mutating another's object runs with its
//     family (the definer, then the updaters in page order), and the readers
//     after them (src/notebook-graph.ts).
//   - Files: the files each run read and wrote give writer-to-reader edges;
//     readers of a file just written, or changed outside (filesChanged), rerun.
//     One that then writes that file again, itself or through the cells below
//     it, goes stale instead: open twice (two tabs, two devices), each copy
//     would rerun for what the other's rerun wrote, for ever.
//   - Output names: a cell reading `_`, `__` or `___` follows the 1st, 2nd or
//     3rd nearest cell above it that showed a value in its last run (the
//     graph's setShown); when a cell starts or stops showing one, every
//     reader below whose names now come from other cells reruns, unless it
//     ran after it (a deleted or moved cell, too).
//   - Page-order scoping (with host.rename): a name defined by several cells
//     and read is, for each cell, its nearest definition above it, as when a
//     Jupyter notebook is read from the top.  The code that runs is renamed
//     (x, xʹ2, xʹ3, ...: SCOPE_SEP), so each definition is its own variable
//     and the graph stays exact; the page shows the code as written.
import { NotebookGraph, MapView, analysisView, frozenError, type AnalysisView, type CellError, type GraphCell } from "./notebook-graph";
import { affectedRoots, type CachedModule } from "./notebook-modules";
import type { CellAnalysis } from "./dataflow";
import type { WaveDecision, WaveEntryPolicy, WavePolicy, WaveParent } from "./wave-policy";

export type Analysis = CellAnalysis | { error: CellError };

export interface CellInfo {
  id: string;
  /** the code now in the editor */
  code: string;
  /** the editor text's version (remote approval): a frozen object, replaced whenever the text is; `code` is its text */
  version?: object;
  /** never run automatically */
  manual?: boolean;
}

// (`left`: the action that left this cell alone (RunReport's notRun), the same object each time it says so: the note is
// news once in each action)
export type CellState =
  | { state: "queued" }
  | { state: "running" }
  | { state: "done"; ok: boolean; ms: number }
  | { state: "stale"; why: "module" | "budget" | "manual" | "ancestor" | "raised" | "loaded" | "restart" | "interrupted" | "approval" | "changed" | "unstarted"; note?: string; left?: object }
  | { state: "cancelled"; by: string; why: "exception" | "error" | "interrupted" }
  // (submitted: the cell was just run, so a syntax error can be shown by running it)
  | { state: "error"; errors: CellError[]; submitted?: boolean; source?: string };

export interface ReactiveHost {
  /** the code cells, in page order */
  cells(): CellInfo[];
  /** a cell's code analyzed (the host may cache by code) */
  analyze(code: string): Promise<Analysis>;
  /**
   * Run a cell's code after deleting the global names `forget`; `ok` false
   * if it raised, `stopped` if it was interrupted or the interpreter
   * restarted.  `run.explicit`: the person (or an agent) asked for this run (a
   * root of their action, a stale cell it needs, Run all); without it the run is
   * automatic, and the kernel refuses to run a workspace module that no explicit
   * run loaded (web/worker.ts's import rule). If the host waits before sending
   * code, call `stillPlanned` after that wait and skip the run if it says no.
   */
  execute(id: string, code: string, forget: string[], scoped?: Record<string, string>, run?: { explicit: true; evict?: string[] }, stillPlanned?: () => boolean): Promise<ExecResult>;
  /**
   * Delete global names now (a cell edited, deleted or broken); `cells`: the cells that defined them. `stopped`: a Stop
   * came while it was under way, for the whole action: the cells still to run in it are not started. `kept`: it wasn't
   * done (not sent, say). Either way the names may still be there: they are deleted before the next action's cells.
   */
  forget(names: string[], cells?: string[]): Promise<{ stopped?: boolean; kept?: boolean } | void>;
  /** The interpreter the cells run in now, if the host has several (a notebook's language changed): names are deleted in their own. */
  runtime?(): string;
  /** a cell's state changed */
  status(id: string, s: CellState): void;
  /**
   * Whether a text version was written by another program, not by the person here (optional; a notebook whose code has
   * a host's files): one that came after a Run was pressed isn't run by it (Seen). (One the person typed isn't either, in
   * a cell the Run was pressed for: that needs no word of the host's.)
   */
  elsewhere?(version: object): boolean;
  /** …and whether another program took this cell away: one that needed it, whose Run was pressed before, isn't run */
  deleted?(id: string): boolean;
  /** true where nothing can run in the notebook's language here: an action registers its cells, and what it would run is stale */
  refused?(): boolean;
  /** when the person last asked for a run, as the host counts; an action has the count of when it was asked for (one that
   * nobody asked for, a file's change say, the last one's) */
  asked?(): number | undefined;
  /** why nothing asked for at that count is to begin any more, or null: its interpreter's start was refused, or failed, since */
  refusedSince?(asked: number | undefined): string | null;
  /**
   * Page-order scoping (optional): the new sources giving `name` one
   * defining cell, each later definition renamed (src/rename.ts
   * renameRedefinitions, with SCOPE_SEP), or null if it cannot be done.
   */
  rename?(request: { name: string; cells: { id: string; code: string; defines: boolean; soft?: boolean; reads: boolean }[]; taken: string[] }): Promise<[string, string][] | null>;
  /**
   * How many spellings of `name` (x, xʹ2, ...) the code has (optional: a language's own count; else a count of
   * whole words). MATLAB's leaves out a name-value argument's label, struct(x=3), which renaming keeps.
   */
  spellings?(code: string, name: string): number | null;
  /**
   * Remote approval (optional; web/notebook/remote-gate.js): a person's run
   * carries their consent (opaque here), checked before registration
   * ("beforeRegistration") and after it ("registered"); the host keeps
   * whether it still holds.
   */
  consent?(stage: "beforeRegistration" | "registered", consent: unknown): void;
  /**
   * Remote approval (optional): before cells run, the action's plan (in run
   * order; `consent`: the person's, as above, once per action).  `refuse`: none of them is
   * sent (each stale "approval", with the note); `skip`: these are not sent.
   */
  prepare?(p: { order: string[]; consent?: unknown; followUp: boolean }): Promise<{ refuse?: string; skip?: Map<string, string> } | undefined>;
  /** An action (one serial step) begins and ends (remote approval's budget is per action). */
  beginAction?(): void;
  endAction?(): void;
  /**
   * Remote approval (optional): may `units` (UTF-16 code units) of a run
   * output's forget and scoped be compared now?  Charged if so; if not, the
   * output is made anew instead (runOutput).
   */
  rekey?(units: number): boolean;
  /**
   * One wave (optional; a remote kernel's: web/notebook/remote-gate.js): the
   * whole action sent at once, its in-run decisions made by the gateway with
   * src/wave-policy.ts.  Resolves to null if the wave isn't formed (then
   * nothing was built, sent or charged for it, and the action runs cell by
   * cell); to {refused} if it was checked and not sent (nothing ran); else to
   * each entry's decision and, for a run, its result, in order.
   */
  executeWave?(w: WavePlan): Promise<WaveResult | null>;
}

/** One wave, as the scheduler hands it to the host: its entries in run order. */
export interface WavePlan {
  entries: WaveEntry[];
  policy: WavePolicy;
  /** the names deleted before the first entry (a changed or removed cell's old names), and the cells that defined them */
  forget: { names: string[]; cells: string[] } | null;
}
/** One entry: its cell, what the policy reads, and (unless a placeholder) the code it runs. */
export interface WaveEntry extends WaveEntryPolicy {
  cell: string;
  run?: { code: string; forget: string[]; scoped: Record<string, string> };
  /** its names, deleted after the wave if it is cancelled */
  defs: string[];
}
/** (`kept`: stopped, or not all of it done: the names it was to delete may still be there, as forget's) */
export type WaveResult = { refused: string } | { decisions: WaveDecision[]; results: (ExecResult | undefined)[]; kept?: boolean };

/** One cell's run output: what execute passes the host, frozen (runOutput). */
export type RunOutput = Readonly<{ code: string; forget: readonly string[]; scoped: Readonly<Record<string, string>> }>;

/** A cell's registration: frozen, made anew whenever its code, its source as written, its text version or its analysis changes. */
export interface Registration {
  /** the code as written and submitted */
  readonly source: string;
  /** the code that runs: the source with page-order scoping's renames */
  readonly code: string;
  /** the text version it was registered from (remote approval) */
  readonly version?: object;
  /** its analysis: a private, read-only copy */
  readonly analysis?: AnalysisView;
  readonly error?: CellError;
}

/**
 * Test-only faults: each makes one owner miss a replacement, so a test can
 * show what catches it.  Never
 * set outside tests (a census test checks that).
 */
export interface ReactiveTestHooks {
  /** runOutput takes a new registration for the old one */
  sameRegistration?: (id: string) => boolean;
  /** runOutput keeps a cell's output whatever changed */
  skipRederive?: (id: string) => boolean;
  /** page-order scoping's new names written into the old map (the hook does it, and returns the map kept) */
  scopedInPlace?: (old: Map<string, string>, fresh: Map<string, string>) => Map<string, string>;
  /** the errors written into the old map (likewise) */
  errorsInPlace?: (old: Map<string, CellError[]>, fresh: Map<string, CellError[]>) => Map<string, CellError[]>;
}
let testHooks: ReactiveTestHooks | null = null;
/** Tests only: set (or clear, with null) the faults above. */
export function setTestHooks(h: ReactiveTestHooks | null): void {
  testHooks = h;
}

/** How a run ended.  `notRun`: it was not sent at all (remote approval): "skip", or "wait" for an ancestor; or its
 * interpreter didn't start ("unstarted"), which ends the action. */
export interface ExecResult {
  ok: boolean;
  ms: number;
  stopped?: boolean;
  interrupted?: boolean;
  // (refused: the workspace module files an automatic run was refused, web/worker.ts's import rule)
  // (sets: the packages whose module state (attributes) the run set, web/worker.ts noteSets)
  files?: { reads: string[]; writes: string[]; imports?: string[]; roots?: string[]; moduleCache?: CachedModule[]; refused?: string[]; mods?: string[]; loaded?: [string, string[]][]; evicted?: string[] };
  /** whether it showed a value (its last expression's): undefined when the kernel doesn't say (a remote one) */
  shown?: boolean;
  notRun?: "skip" | "wait" | "unstarted";
  note?: string;
}

/**
 * What the renamer (src/rename.ts, renameRedefinitions) is told of a cell for a name: one rule for the scheduler and
 * the page's fix of a name (#5629 3).  `defines`: it binds the name, `except E as x` included (it binds x and deletes
 * it: a definition, after which x is gone, as in plain Python); `soft`: only Sage's var() or function() binds it
 * (`f(x) = ...`, #5436's injects), a definition the renamer does not start renaming at; `reads`: it reads the name.
 */
export function renameFlags(a: CellAnalysis, name: string): { defines: boolean; soft: boolean; reads: boolean } {
  return { defines: a.defs.has(name) || !!a.unbinds?.has(name), soft: !!a.injects?.has(name) && !a.unbinds?.has(name), reads: a.refs.has(name) };
}

/**
 * The names a fix of a name must not make (the renamer's `taken`): every name the cells' analyses define, unbind or
 * read, and every name written anywhere in them, in any scope (a parameter or an `except` alias named xʹ2 must not
 * capture the new name).  One rule for the scheduler and the page's fix of a name (Codex review of #6394).
 */
export function renameTaken(cells: { code: string; analysis?: CellAnalysis }[]): Set<string> {
  const taken = new Set<string>();
  for (const { code, analysis: a } of cells) {
    if (a) for (const n of [...a.defs, ...(a.unbinds ?? []), ...a.refs]) taken.add(n);
    // (as written and as Python reads it, NFKC: a fullwidth ｘ_3 is the name x_3, Codex round 2 of #6394)
    // (Python's identifier classes, ID_Start and ID_Continue, which hold every connector punctuation: a fullwidth low
    // line in \uff58\uff3f\uff13 is part of the name, coordinator check of #6394)
    for (const m of code.matchAll(/[\p{ID_Start}_][\p{ID_Continue}\u02b9]*/gu)) { taken.add(m[0]); taken.add(m[0].normalize("NFKC")); }
  }
  return taken;
}

/** The separator of page-order scoping's names: `xʹ2` (U+02B9, a letter Python allows in names). */
export const SCOPE_SEP = "\u02b9";
/** A name as written (without page-order scoping's suffix). */
export const written = (name: string) => name.replace(/\u02b9\d+$/, "");
// How many spellings of `name` (x, xʹ2, xʹ3, ...) appear in code as whole
// words (strings and attributes too: an overcount only keeps a rename).
function spellings(code: string, name: string): number {
  const re = new RegExp(`(?<![\\p{L}\\p{N}_\u02b9])${name}(\u02b9\\d+)?(?![\\p{L}\\p{N}_\u02b9])`, "gu");
  return new Set([...code.matchAll(re)].map((m) => m[0])).size;
}

/** The cells' texts and their versions when a Run was pressed, by id. */
export type Seen = ReadonlyMap<string, { code: string; version?: object }>;
/** Cells whose runs an earlier page began, and which the interpreter goes on with: nothing they need runs again (it ran
 *  before them there). `readers`: what depends on them runs after them, as after any Run; else it's left stale. */
export type GoesOn = { readers: boolean };

export interface RunReport {
  /** the cells that ran, in order */
  ran: string[];
  /** cells left stale (budget, manual, interrupted) */
  stale: string[];
  /** cells that raised */
  failed: string[];
  /** cells that did not run because an ancestor raised or has an error */
  cancelled: string[];
  /** cells with errors that keep them out of the graph's runs */
  errors: Record<string, CellError[]>;
  /** cells the Run left alone, with why: a text another program wrote after it was pressed (Seen), and what needs it */
  notRun?: string[];
  /** why the action ended before its cells ran: its interpreter's start was refused, or failed */
  unstarted?: string;
}

type Registered = Registration;

export class Reactive {
  /** the cells' code as last submitted (the graph's) */
  private registered = new Map<string, Registered>();
  graph = new NotebookGraph();
  // the cells whose errors are shown (and keep them from running): replaced, never written (setErrors)
  private errorMap = new Map<string, CellError[]>();
  private errorsView = new MapView<string, CellError[]>([], this.errorMap);
  stale = new Set<string>();
  /** the cells last seen manual, until submitted unmarked: code registered for one was only to be run by hand (byHand) */
  waitsForRun = new Set<string>();
  /** each cell's last run time (ms), for the budget's prediction */
  times = new Map<string, number>();
  /** Outcomes belong to this session only. Restart clears them and late results cannot repopulate them. */
  outcome = new Map<string, "ok" | "exception" | "stopped" | "cancelled">();
  /** why each cancelled cell did not run: the cell it waits for (inherited by its descendants) */
  private cancelledBy = new Map<string, { by: string; why: "exception" | "error" | "interrupted" }>();
  /** page-order scoping's names in the code that runs, and the names as written (xʹ2 -> x): replaced, never written */
  private scoped = new Map<string, string>();
  /** the files each cell read and wrote in its last run */
  files = new Map<string, NonNullable<ExecResult["files"]>>();
  private moduleCache: CachedModule[] = [];
  private moduleStale = new Map<string, Set<string>>();
  // Module freshness (THE RULE, moduleVerdict): a run sequence, each package's generation, each workspace module's
  // current loading (the run it was loaded in, its generation), for each cell the module loadings its last run used,
  // and the execution log: every run that used a workspace module, in run order, with the code it ran.
  private seq = 0;
  private loadIds = 0;
  private gens = new Map<string, number>();
  private loads = new Map<string, { id: number; seq: number; gen: number }>();
  private views = new Map<string, { seq: number; mods: Map<string, number> }>();
  private runLog: { seq: number; cell: string; key: string; mods: Set<string> }[] = [];
  // (Run stale's action in progress: the only cells it may run (mutateAndRun's plan); null otherwise)
  private refreshOnly: Set<string> | null = null;
  /** the cells that showed a value in their last run (the output names' edges) */
  shown = new Set<string>();
  /** ms of automatic runs allowed after an action; Infinity = autorun, 0 = lazy */
  budget = 10000;
  /** cells run because a widget moved, and what depends on them: their
   * outputs are for the widgets' values now, which their keys don't say, so
   * they are not cached (design/outputs.md) until the interpreter restarts */
  widgetDriven = new Set<string>();
  private queue: Promise<unknown> = Promise.resolve();
  // An action belongs to the interpreter session in which it was queued.
  session = 0;
  private actionSession = 0;
  private inFlight = 0;
  // (a Stop reached the running action while names were being forgotten, between its cells: none of them starts any more)
  private halted = false;
  // (when the action in flight was asked for, as its host counts: ReactiveHost.asked; and why its interpreter didn't start)
  private asked: number | undefined;
  private unstarted: string | null = null;
  // (names to delete that may still be there, their deletion stopped or never run in `action`: deleted before the cells
  // of the next one there, unless a cell has defined them since; gone with the interpreter. By the host's runtime)
  private owed = new Map<string, { names: Set<string>; cells: Set<string>; session: number; action: number }>();
  /** the running action's consent (remote approval), while it still holds */
  private consent: unknown = undefined;
  // each cell's run output, with the epoch it was derived in (its registration, the graph's version,
  // the scoping map and the errors map: each owner-private, frozen or never written, replaced on change)
  // (bounded: `action` is the serial step that last used it; when the map is full, entries no action
  // in progress uses are dropped, and if none is, an output is not kept: its identity then isn't
  // stable, so remote approval's checks skip it: fail-closed)
  private outputs = new Map<string, { reg: Registered; graph: object; scoped: Map<string, string>; errors: Map<string, CellError[]>; output: RunOutput; action: number }>();
  /** the most run outputs kept */
  outputsMax = 5000;
  // (the serial step running now)
  private action = 0;
  /** in the running action: run outputs derived again (a new epoch), and of those, kept (remote approval's controls) */
  readonly counts = { rederives: 0, outputsKept: 0 };

  constructor(readonly host: ReactiveHost) {}

  /** The cells whose errors are shown (and keep them from running): a read-only view. */
  get errors(): MapView<string, CellError[]> {
    return this.errorsView;
  }
  // (the only writer of the errors: a new map each time)
  private setErrors(m: Map<string, CellError[]>): void {
    this.errorMap = m;
    this.errorsView = new MapView<string, CellError[]>([], m);
  }

  /** The code the graph has for a cell, as written (undefined: never submitted). */
  submitted(id: string): string | undefined {
    return this.registered.get(id)?.source;
  }
  /** The code that runs for a cell (page-order scoping's renames applied). */
  effective(id: string): string | undefined {
    return this.registered.get(id)?.code;
  }

  /**
   * A cell's registration: a frozen object, made anew whenever its code,
   * its source, its text version or its analysis changes (the same object
   * while none does).  Remote approval keys its run specs by it.
   */
  registration(id: string): Registration | undefined {
    return this.registered.get(id);
  }

  /**
   * A cell's run output: runSpec, frozen, and the same object while the
   * cell's own output is unchanged, whatever happens elsewhere (remote
   * approval's adapter; execute computes its own, fresh, and the two are
   * compared once before it is sent).  In a new epoch (its registration, the
   * graph's version, the scoping or the errors replaced) it is derived again,
   * once: with the same registration the code is the same, and its forget
   * and scoped are compared (charged: host.rekey); equal, the object is kept.
   * Otherwise, or if the comparison doesn't fit, a new object.
   */
  runOutput(id: string): RunOutput | undefined {
    const reg = this.registered.get(id);
    if (!reg) return undefined;
    const prev = this.outputs.get(id);
    const graph = this.graph.version, scoped = this.scoped, errors = this.errorMap;
    const sameReg = !!prev && (prev.reg === reg || !!testHooks?.sameRegistration?.(id));
    if (prev && sameReg && prev.graph === graph && prev.scoped === scoped && prev.errors === errors) {
      prev.action = this.action;
      return prev.output;
    }
    if (prev && testHooks?.skipRederive?.(id)) return prev.output;
    this.counts.rederives++;
    const r = this.runSpec(id)!;
    let output: RunOutput | undefined;
    if (prev && sameReg && this.sameOptions(prev.output, r)) {
      output = prev.output;
      this.counts.outputsKept++;
    } else output = Object.freeze({ code: r.code, forget: Object.freeze(r.forget), scoped: Object.freeze(r.scoped) });
    if (!prev && this.outputs.size >= this.outputsMax) {
      for (const [k, e] of this.outputs) if (e.action !== this.action) this.outputs.delete(k);
      if (this.outputs.size >= this.outputsMax) return output; // (not kept: fail-closed)
    }
    this.outputs.set(id, { reg, graph, scoped, errors, output, action: this.action });
    return output;
  }

  /** How many run outputs are kept (remote approval's controls: the bound). */
  outputsSize(): number {
    return this.outputs.size;
  }

  // A kept output's forget and scoped against a fresh derivation's, by value: the lengths summed first
  // (unequal counts differ without comparing), and compared only if the host lets that many units be.
  private sameOptions(o: RunOutput, r: { forget: string[]; scoped: Record<string, string> }): boolean {
    if (o.forget.length !== r.forget.length) return false;
    const ok = Object.keys(o.scoped), rk = Object.keys(r.scoped);
    if (ok.length !== rk.length) return false;
    let units = 0;
    for (const f of o.forget) units += f.length;
    for (const k of ok) units += k.length + o.scoped[k].length;
    if (units && this.host.rekey && !this.host.rekey(units)) return false;
    for (let i = 0; i < o.forget.length; i++) if (o.forget[i] !== r.forget[i]) return false;
    for (const k of ok) if (!Object.prototype.hasOwnProperty.call(r.scoped, k) || r.scoped[k] !== o.scoped[k]) return false;
    return true;
  }

  /**
   * Exactly what `execute` passes to the host for a cell, now: its code, the
   * names deleted first, and page-order scoping's names in its code
   * (undefined if the cell isn't registered).
   */
  runSpec(id: string): { code: string; forget: string[]; scoped: Record<string, string> } | undefined {
    const reg = this.registered.get(id);
    if (!reg) return undefined;
    const names = [...this.scoped].filter(([n]) => reg.code.includes(n));
    // (its names are deleted first, but not those another cell defines too,
    // unrenamed (#1477): their value is that cell's until this one sets it)
    const forget = this.defsOf(id).filter((n) => !(this.graph.definers.get(n) ?? []).some((d) => d !== id && !this.errors.has(d)));
    return { code: reg.code, forget, scoped: Object.fromEntries(names) };
  }

  /**
   * Take the notebook as it is, as when it is opened: every cell's code is
   * registered and, if `stale`, marked stale (its outputs, if any, are from
   * another session).  Nothing runs.
   */
  load(opts: { stale?: boolean; fresh?: Pick<Set<string>, "has"> } = {}): Promise<RunReport> {
    return this.serial(() => this.loadNow(opts));
  }
  private async loadNow(opts: { stale?: boolean; fresh?: Pick<Set<string>, "has"> }): Promise<RunReport> {
    {
      const cells = this.host.cells();
      this.waitsForRun = new Set(cells.filter((c) => c.manual).map((c) => c.id));
      await this.registerAll(new Map(cells.map((c) => [c.id, c.code])), cells, undefined, new Map(cells.map((c) => [c.id, c.version])));
      this.setErrors(new Map(this.graph.errors));
      for (const [id, errors] of this.errors) this.host.status(id, { state: "error", errors });
      if (opts.stale ?? true) {
        // A match with the last run covers only this cell's own text. On
        // every reload, follow the inputs that no longer match to their readers.
        const missing = cells.filter((c) => !this.errors.has(c.id) && !opts.fresh?.has(c.id)).map((c) => c.id);
        for (const id of missing) this.markStale(id, "loaded");
        if (missing.length && missing.length < cells.length) {
          for (const id of this.graph.closure(missing, { inclusive: false })) if (!this.errors.has(id)) this.markStale(id, "ancestor");
        }
      }
      return this.report([], [], [], []);
    }
  }

  /**
   * The notebook's language changed: every cell is analyzed again (in it)
   * and stale.
   */
  reset(): Promise<RunReport> {
    // (after what is running: a run in progress keeps its registrations)
    return this.serial(async () => {
      this.registered.clear();
      this.setErrors(new Map());
      this.stale.clear();
      this.outcome.clear();
      this.files.clear();
      this.moduleCache = [];
      this.moduleStale.clear();
      this.views.clear();
      this.loads.clear();
      this.runLog = [];
      this.shown.clear();
      this.widgetDriven.clear();
      this.graph = new NotebookGraph();
      this.scoped = new Map();
      this.outputs.clear();
      return this.loadNow({ stale: true });
    });
  }

  /** A name as written (page-order scoping's xʹ2 is x; anything else as it is). */
  written(name: string): string {
    return this.scoped.get(name) ?? name;
  }

  /** A cell's output came from elsewhere (another tab): it is stale here. */
  staleFromElsewhere(id: string): void {
    if (this.registered.has(id) && !this.errors.has(id)) this.markStale(id, "loaded");
  }

  /** The interpreter restarted: every cell is stale. */
  restarted(): void {
    this.session++;
    this.moduleCache = [];
    this.views.clear();
    this.loads.clear();
    this.runLog = [];
    this.outcome.clear();
    this.widgetDriven.clear();
    this.cancelledBy.clear();
    // A removal can already be registered while the old graph is still visible.
    for (const id of this.graph.ids) if (this.registered.has(id) && !this.errors.has(id)) this.markStale(id, "restart");
  }

  /**
   * Run cells (their code as now in the editor) and delete others, as one
   * action: then their stale ancestors, and their descendants within the
   * budget.  `budget` overrides the notebook's for this action (an agent
   * wanting everything up to date: Infinity).
   */
  run(ids: string[], opts: { remove?: string[]; budget?: number; all?: boolean; consent?: unknown; pending?: string[]; seen?: Seen; stale?: boolean; goesOn?: GoesOn; first?: (ids: string[]) => void } = {}): Promise<RunReport> {
    // Collect the output of a run already on the host against the notebook that opened.
    // A file update queued behind it can even introduce a cycle in the new notebook.
    const back = opts.goesOn ? { ids: new Set(ids), opened: this.host.cells().map((c) => ({ ...c })), ...opts.goesOn } : null;
    const seen = back ? undefined : opts.seen ?? this.seenNow();
    return this.serial(async () => {
      if (back) this.reconnected = true;
      this.goesOn = back;
      this.first = opts.first ? { asked: ids, tell: opts.first } : null;
      try {
        return await this.mutateAndRun(ids, opts.remove ?? [], opts.budget ?? this.budget, !!opts.all, opts.consent, opts.pending ?? [], { seen, refresh: !!opts.stale });
      } finally {
        this.goesOn = this.first = null;
      }
    });
  }
  // (`run`'s `first`: told, as the action starts, the cells it runs before the first one asked for, because that one
  // needs them)
  private first: { asked: string[]; tell: (ids: string[]) => void } | null = null;

  // (the action in progress only shows runs that were begun by an earlier page: run's `goesOn`)
  private goesOn: ({ ids: Set<string>; opened: CellInfo[] } & GoesOn) | null = null;

  /** What the person sees as they press Run, which waits its turn: for `run`'s `seen` (taken at the call, without it). */
  seenNow(): Seen {
    return new Map(this.host.cells().map((c) => [c.id, { code: c.code, version: c.version }]));
  }

  // What a Run that waited leaves alone, decided once, as it starts: of the cells it covers, each whose text another
  // program wrote since it was pressed, or, of those it was pressed for, whose text is another now, whoever typed it
  // (`changed`), and those that need one (all of them: `blocked`).  It covers `ids` and
  // what it would run before them: the stale or `pending` cells they need, by the texts as they were at the press or as
  // they are now, and the cells changing an object one of these changes.  (One that ran and is up to date isn't covered:
  // its value is what the person saw, and is used as it is.)  The rest of what an action would run: leaveTheirs.
  // (`gone`: the cells another program took away since. All that needed one, by the notebook as it was: `orphans`)
  private async unseen(ids: string[], pending: string[], theirs: string[], gone: string[], cells: CellInfo[], seen: Seen): Promise<{ changed: Set<string>; blocked: Set<string>; orphans: Set<string>; inFile: Set<string> }> {
    const edited = [...ids, ...pending], now = new Map(cells.map((c) => [c.id, c]));
    const was = !gone.length ? cells : [...[...seen.keys()].filter((id) => now.has(id) || gone.includes(id)).map((id) => now.get(id) ?? { id, code: "" }), ...cells.filter((c) => !seen.has(c.id))];
    const then = await this.graphNow([...edited, ...gone], was.map((c) => ({ ...c, code: seen.get(c.id)?.code ?? c.code })));
    const graphs = [then, await this.graphNow(edited, cells)];
    const covered = new Set(ids);
    for (let size = -1; size !== covered.size;) {
      size = covered.size;
      for (const g of graphs) {
        for (const id of g.closure([...covered], { children: false })) if (this.stale.has(id) || pending.includes(id)) covered.add(id);
        for (const id of [...covered]) for (const n of g.analysis(id)?.mutations ?? []) for (const f of [...(g.definers.get(n) ?? []), ...(g.updatersOf.get(n) ?? [])]) covered.add(f);
      }
    }
    const changed = new Set(theirs.filter((id) => covered.has(id)));
    const blocked = new Set<string>(), inFile = new Set<string>();
    if (changed.size) {
      graphs.push(await this.graphNow([...edited, ...changed], cells));
      for (const g of graphs) for (const id of g.closure([...changed].filter((id) => !this.typed.has(id)))) inFile.add(id);
      const needs = new Set([...changed, ...graphs.flatMap((g) => [...g.closure(changed)])]);
      for (const id of covered) if (needs.has(id)) blocked.add(id);
    }
    const orphans = new Set([...then.closure(gone)].filter((id) => now.has(id)));
    for (const id of covered) if (orphans.has(id)) blocked.add(id);
    for (const id of orphans) inFile.add(id);
    return { changed, blocked, orphans, inFile };
  }
  // (each cell whose text another program wrote, or that was pressed and typed in, since the Run in progress was pressed:
  // none of them runs in it)
  private theirs = new Set<string>();
  // (…of these, the ones only typed in here)
  private typed = new Set<string>();
  // (…and each that needed one another program has taken away since)
  private orphans = new Set<string>();
  // (…of all it leaves alone, those with another program's doing among the reasons; each other one waits only for what was
  // typed here)
  private inFile = new Set<string>();
  // (…and those that may show a value, by the text pressed or the one there now: a `_` below one isn't known)
  private mayShow = new Set<string>();
  private leaving: object = {};
  // A cell the action leaves alone (`written`: its own text is another; else that of one it needs), and why, said of it.
  private leaveAlone(id: string, written: boolean, now: string | undefined): string {
    const here = written ? this.typed.has(id) : !this.inFile.has(id);
    const note = `not run: ${written ? "" : "a cell it needs "}changed ${here ? "" : "in the file "}after you pressed Run`;
    this.leave.set(id, note);
    // (its Run was asked for with a text it isn't registered with: a Run that needs it later runs that text first, not
    // the older one; with the text it has run, its value is still good)
    if (this.registered.get(id)?.source !== now) this.waitsForRun.add(id);
    return note;
  }
  // The same of the cells an action is about to run, whatever brought each of them in (what a cell brought along makes
  // rerun, an edit not run yet, what was typed since): those written elsewhere, all that needs one left alone, by the code
  // registered now (a cell left alone keeps its older one, which may be what a reader gets), and the cells changing one
  // object with one of these.
  private leaveTheirs(running: string[]) {
    const all = new Set(running), first = running.filter((id) => (this.theirs.has(id) || this.orphans.has(id)) && !this.leave.has(id));
    if (!first.length && !this.leave.size) return;
    const needing = (from: Iterable<string>): Set<string> => {
      const out = new Set(from);
      for (let size = -1; size !== out.size;) {
        size = out.size;
        for (const id of this.graph.closure([...out].filter((x) => this.registered.has(x)))) if (all.has(id)) out.add(id);
        for (const id of all) if (!out.has(id) && ([...this.familyOf(id)].some((f) => out.has(f)) || this.outputFrom(id, out))) out.add(id);
      }
      return out;
    };
    const texts = new Map(this.host.cells().map((c) => [c.id, c.code]));
    const out = needing([...this.leave.keys(), ...first]);
    for (const id of needing([...out].filter((x) => this.inFile.has(x) || this.orphans.has(x) || (this.theirs.has(x) && !this.typed.has(x))))) this.inFile.add(id);
    for (const id of out) if (!this.leave.has(id)) this.leaveRegistered(id, this.theirs.has(id), texts.get(id));
  }
  // (leaveAlone of a cell registered with the text it was to run)
  private leaveRegistered(id: string, written: boolean, now: string | undefined): string {
    if (this.wouldShow(id)) this.mayShow.add(id);
    return this.leaveAlone(id, written, now);
  }
  private wouldShow(id: string): boolean {
    const reg = this.registered.get(id);
    return !!reg?.analysis?.mayShow && !this.prints(reg.source);
  }
  // Whether a cell's last line is only print(...): it shows no value, though the analysis can't say so.
  private prints(code: string, graph = this.graph): boolean {
    return !graph.definers.has("print") && /(^|\n)print\([^()\n]*\)\s*$/.test(code);
  }
  // Whether an output name (`_`, `__`, `___`) that a cell reads may be from one of `left`: going up the page from it, one of
  // them that showed a value or may, before as many that showed one as the name counts.
  private outputFrom(id: string, left: ReadonlySet<string>): boolean {
    const outs = this.registered.get(id)?.analysis?.outputs;
    if (!outs?.size) return false;
    const cells = this.host.cells();
    let more = outs.has("___") ? 3 : outs.has("__") ? 2 : 1;
    for (let k = cells.findIndex((c) => c.id === id) - 1; k >= 0 && more; k--) {
      const c = cells[k].id;
      if (left.has(c) && (this.shown.has(c) || this.mayShow.has(c) || (!this.leave.has(c) && this.wouldShow(c)))) return true;
      if (this.shown.has(c)) more--;
    }
    return false;
  }

  /**
   * What running `ids` needs run first, in page order, nothing run: the cells above it that it depends on,
   * transitively, by the code as now in the editor, that are stale (registered) or never run (`pending`: never run in this interpreter,
   * their text not yet submitted).  For the page's word on it and its ask before a slow run.
   */
  plan(ids: string[], pending: string[] = []): Promise<string[]> {
    return this.serial(async () => {
      const { pending: p, stale } = await this.upstream(ids, pending, this.host.cells());
      const want = new Set([...p, ...stale]);
      return this.host.cells().map((c) => c.id).filter((id) => want.has(id) && !ids.includes(id));
    });
  }

  // The cells `ids` depend on, transitively, as a run from the top would have it: each name a cell reads resolves to
  // its nearest definition above it in page order (none below: a run from the top hasn't reached it), by the code as written: the
  // registered cells' as registered (the stale ones collected), the `pending` cells' as now in the editor (collected).
  // Cells with errors are left out.
  private async upstream(ids: string[], pending: string[], cells: CellInfo[]): Promise<{ pending: string[]; stale: string[] }> {
    const pend = new Set(pending.filter((id) => !ids.includes(id) && !this.errors.has(id)));
    const order = cells.map((c) => c.id), at = new Map(order.map((id, k) => [id, k]));
    const text = new Map<string, string>();
    for (const c of cells) {
      if (ids.includes(c.id) || pend.has(c.id)) text.set(c.id, c.code);
      else if (this.registered.has(c.id) && !this.errors.has(c.id)) text.set(c.id, this.registered.get(c.id)!.source);
    }
    const an = new Map<string, CellAnalysis | null>();
    for (const [id, src] of text) { const a = await this.host.analyze(src); an.set(id, "error" in a ? null : a); }
    // (each name's definers, by position in the page: made once; the cell a name read at `pos` resolves to is the
    //  nearest definer above it)
    const definedAt = new Map<string, number[]>();
    for (const [id, a] of an) for (const n of a?.defs ?? []) (definedAt.get(n) ?? definedAt.set(n, []).get(n)!).push(at.get(id)!);
    const resolve = (n: string, pos: number): string | undefined => {
      let above: number | undefined;
      for (const k of definedAt.get(n) ?? []) if (k < pos && (above === undefined || k > above)) above = k;
      return above === undefined ? undefined : order[above];
    };
    const outPending = new Set<string>(), outStale = new Set<string>(), seen = new Set<string>(ids);
    const queue = [...ids];
    while (queue.length) {
      const id = queue.shift()!;
      const names = [...(an.get(id)?.refs ?? [])].map((n) => resolve(n, at.get(id)!));
      for (const d of names) {
        if (d === undefined || seen.has(d)) continue;
        seen.add(d);
        if (pend.has(d)) outPending.add(d);
        else if (this.stale.has(d)) outStale.add(d);
        queue.push(d);
      }
    }
    return { pending: [...outPending], stale: [...outStale] };
  }

  /**
   * The cells of `now` whose output would be another if the page were `then` (each in page order), nothing run or
   * registered here: those with other code, those that would read from other cells than they do (by the graph of each,
   * page-order scoping done as for a run), and all that depends on either.  For a page showing code not approved yet.
   */
  async otherwise(now: { id: string; code: string }[], then: { id: string; code: string }[]): Promise<Set<string>> {
    const code = new Map(now.map((c) => [c.id, c.code])), next = new Map(then.map((c) => [c.id, c.code]));
    const same = (id: string) => code.get(id) === next.get(id);
    const was = await this.sourcesIn(now), will = await this.sourcesIn(then), before = was.from(new Set());
    // (one that changes may show a value now, or none any more, which moves what `_` below it is: again until no more do)
    for (let all = new Set<string>(); ;) {
      const from = will.from(all);
      const changed = now.map((c) => c.id).filter((id) => next.has(id) && (all.has(id) || !same(id) || before.get(id) !== from.get(id)));
      const more = new Set([...changed, ...was.graph.closure(changed), ...will.graph.closure(changed)]);
      if (more.size === all.size) return new Set(now.map((c) => c.id).filter((id) => all.has(id)));
      all = more;
    }
  }
  // The graph of these cells, and what each reads directly: for each name, output name and file, the cells it is from
  // (`doubt`: cells that may show another value than in their last run, or none).
  private async sourcesIn(cells: { id: string; code: string }[]): Promise<{ graph: NotebookGraph; from: (doubt: Set<string>) => Map<string, string> }> {
    const h = this.host;
    const r = new Reactive({ analyze: (c) => h.analyze(c), ...(h.rename ? { rename: (q) => h.rename!(q) } : {}), ...(h.spellings ? { spellings: (c, n) => h.spellings!(c, n) } : {}) } as ReactiveHost);
    await r.registerAll(new Map(cells.map((c) => [c.id, c.code])), cells);
    const g = r.graph, ids = g.ids, code = new Map(cells.map((c) => [c.id, c.code]));
    // (the analyzer failed, not the code: no answer, rather than a wrong one)
    if (ids.some((id) => g.errors.get(id)?.some((e) => e.kind === "analyzer"))) throw new Error("the code could not be analyzed");
    // (what a cell showed and its files: known if its last run here was of this code)
    const ran = new Set(cells.filter((c) => this.outcome.get(c.id) === "ok" && this.submitted(c.id) === c.code).map((c) => c.id));
    const files = new Map([...this.files].filter(([id]) => ran.has(id)));
    g.setFiles(files);
    // (another's aren't: it may write a file it names, if it writes any)
    const mayWrite = (id: string, f: string) => !ran.has(id) && code.get(id)!.includes(f.slice(f.lastIndexOf("/") + 1)) && /write|save|dump|\bto_\w+\(|["'][rbt]*[wax+][bt+]*["']/.test(code.get(id)!);
    // (print(x) shows none)
    const prints = (id: string) => this.prints(code.get(id)!, g);
    const from = (doubt: Set<string>) => {
      const may = (id: string) => (doubt.has(id) || !ran.has(id)) && !!g.analysis(id)?.mayShow && !prints(id);
      const shows = (id: string) => ran.has(id) && !doubt.has(id) && this.shown.has(id);
      g.setShown(ids.filter((id) => shows(id) || may(id)));
      // (the cells an output name can be from: up to the 1st, 2nd or 3rd above that does show one)
      const outputs = (at: number, k: number) => {
        const l: string[] = [];
        while (k && --at >= 0) if (shows(ids[at])) l.push(ids[at]), k--; else if (may(ids[at])) l.push("?" + ids[at]);
        return l;
      };
      return new Map(ids.map((id, at) => {
        const a = g.analysis(id), names: string[] = [];
        for (const n of new Set([...(a?.refs ?? []), ...(a?.mutations ?? [])])) {
          // (of several var() cells, the one the graph has it from)
          const ds = (g.definers.get(n) ?? []).filter((d) => d !== id && g.parents(id).has(d));
          // (the updaters of a cell that is one itself: those above it)
          let us = g.updatersOf.get(n) ?? [];
          if (us.includes(id)) us = us.slice(0, us.indexOf(id));
          // (the same import in several cells: the same thing from any of them)
          const what = ds.length && !us.length ? g.analysis(ds[0])?.imports?.get(n) : undefined;
          const one = what !== undefined && ds.every((d) => g.analysis(d)?.imports?.get(n) === what);
          if (ds.length || us.length) names.push(JSON.stringify([written(n), one ? { import: what } : [ds, us]]));
        }
        const read = (files.get(id)?.reads ?? []).map((f) => JSON.stringify([f, ids.filter((w) => w !== id && (files.get(w)?.writes.includes(f) || mayWrite(w, f)))]));
        return [id, JSON.stringify([names.sort(), ["_", "__", "___"].map((n, k) => (a?.outputs?.has(n) ? outputs(at, k + 1) : 0)), read.sort(), [...g.invalidatedBy(id)].sort()])] as const;
      }));
    };
    return { graph: g, from };
  }

  /** Delete cells (already gone from the page): their names go, and the cells reading them rerun. */
  remove(ids: string[]): Promise<RunReport> {
    return this.run([], { remove: ids });
  }

  /** Run every cell, in graph order, whatever the budget.  `stopAtFailure`: a person's Run all, which stops below an
   *  opaque (R) cell that raises, as Jupyter's does (execute); verify() recomputes every cell, so it doesn't. */
  runAll(opts: { consent?: unknown; stopAtFailure?: boolean; seen?: Seen } = {}): Promise<RunReport> {
    const seen = opts.seen ?? this.seenNow();
    return this.serial(async () => {
      this.stopAtFailure = !!opts.stopAtFailure;
      try {
        return await this.mutateAndRun(this.host.cells().map((c) => c.id), [], Infinity, true, opts.consent, [], { seen });
      } finally {
        this.stopAtFailure = false;
      }
    });
  }
  // (the action in progress is a Run all that stops at a failed opaque cell: runAll)
  private stopAtFailure = false;

  /**
   * Cells moved (or deleted elsewhere): the order of ties changes, and with
   * page-order scoping, which definition a cell reads: those rerun.  With
   * `hold` (a change nobody made here, of a notebook whose code has a
   * host's files), nothing runs: they are stale, till a person's Run.
   */
  reordered(opts: { hold?: boolean } = {}): Promise<RunReport> {
    return this.serial(() => this.mutateAndRun([], [], this.budget, false, undefined, [], { hold: opts.hold }));
  }

  // A module appearing, changing or disappearing must never run a cell. Hold
  // its importers for an explicit run, even if the same change also touched
  // data they read. Their descendants keep their last output, marked stale.
  private modulesChanged(changed: Set<string>): string[] {
    const roots = affectedRoots(this.moduleCache, changed);
    // (a new generation for every package the change reaches, across packages: affectedRoots follows their users)
    for (const r of roots) this.gens.set(r, (this.gens.get(r) ?? 0) + 1);
    const hold = (id: string, affected: Iterable<string>) => {
      const pending = this.moduleStale.get(id) ?? new Set<string>();
      for (const root of affected) pending.add(root);
      this.moduleStale.set(id, pending);
    };
    const importers: string[] = [];
    for (const [id, io] of this.files) {
      const affected = io.roots?.filter((r) => roots.has(r)) ?? [];
      if (!affected.length && !io.imports?.some((p) => changed.has(p))) continue;
      hold(id, affected);
      importers.push(id);
    }
    if (!importers.length) {
      const more = new Set<string>();
      this.recheckModules(more);
      return [...more];
    }
    const stale = [...this.graph.closure(importers)].filter((id) => !this.errors.has(id));
    // A separate cell can configure the module, even through an alias.
    // Follow bindings to their updaters. Ordinary readers stay downstream.
    const bindings = new Map<string, Set<string>>();
    for (const id of this.graph.order(stale)) {
      const a = this.registered.get(id)?.analysis;
      const used = new Set(this.moduleStale.get(id));
      for (const n of a?.refs ?? []) for (const d of this.graph.definers.get(n) ?? []) {
        const from = bindings.get(d);
        if (!from) continue;
        for (const root of from) used.add(root);
        if (a?.mutations?.has(n)) hold(id, from);
      }
      if (used.size) bindings.set(id, used);
    }
    for (const id of stale) {
      const changedRoots = [...(this.moduleStale.get(id) ?? [])];
      this.markStale(id, "module", changedRoots.length ? `${changedRoots.join(", ")} changed since this cell ran` : undefined);
    }
    const all = new Set(stale);
    this.recheckModules(all);
    return [...all];
  }

  // THE RULE (rounds 15-16, the coordinator's ruling): a cell is FRESH only if the package state it ran against is exactly
  // the state Run all would have built at it:
  //   (a) every workspace module it used (by name, with the ones their loading used, and those of the cells whose
  //       names it reads) is still the loading it saw, of the current generation: a module that changes gives its
  //       package, and every package that imports it, a new generation (modulesChanged);
  //   (b) for each of those modules, the execution log of its current loading (every run that used it since it was
  //       loaded, in run order, each with its identity: the code it ran and the runs of the cells it read names
  //       from), up to and including this cell's run, is exactly: every cell
  //       before it in Run all's order (page order; a name's definer and the cells changing its object in place before
  //       the cells reading it) that uses the module (as last run), in that order, each as it would run now (its code
  //       now, the last runs of the cells it reads from), then this cell. A cell below run before one above, a cell run
  //       twice, edited, or fed a new value by name (`s.rate = rate`, rate defined again) and run again, deleted or
  //       moved: each breaks it, and only loading the module afresh (Run all) mends it;
  //   (c) each run before it in those logs that is still its cell's last run is of a cell that is fresh.
  // Recomputed for every cell after every run, deletion, move and module change (recheckModules), in that order.
  // Nothing here runs a cell. Run all loads every workspace module afresh and runs every cell (execute). A Run on a
  // cell runs it, and its name dependencies as always, never another cell for package state. Run stale may only
  // APPEND to the logs: it runs stale cells that aren't manual, and only those whose runs, in the order they run,
  // leave each of them fresh by (b) and (c) (refreshPlan); never a current or a manual cell, whatever adds it
  // (execute enforces the plan on the final set).
  private moduleVerdict(id: string, fresh: Map<string, boolean>, order: string[], cells: CellInfo[]): string | null {
    const v = this.views.get(id);
    if (!v?.mods.size) return null;
    for (const [n, l] of v.mods) {
      const cur = this.loads.get(n);
      if (!cur || cur.id !== l) return `${n} was loaded afresh since this cell ran`;
      if (cur.gen !== this.genOf(n)) return `${n} changed since this cell ran`;
    }
    // ((b), then (c))
    for (const n of v.mods.keys()) {
      const why = this.prefixMismatch(n, id, this.logOf(n).filter((e) => e.seq <= v.seq), order, cells, false);
      if (why) return why;
    }
    for (const n of v.mods.keys()) for (const e of this.logOf(n)) {
      if (e.seq >= v.seq) break;
      if (this.views.get(e.cell)?.seq === e.seq && fresh.get(e.cell) === false) return this.mustRunFirst(e.cell, cells);
    }
    return null;
  }
  // (the execution log of module n's current loading: the runs that used it since it was loaded, in run order)
  private logOf(n: string): { seq: number; cell: string; key: string }[] {
    const l = this.loads.get(n);
    return l ? this.runLog.filter((e) => e.seq >= l.seq && e.mods.has(n)) : [];
  }
  // A run's identity: everything that decides what it did, its code and the values it read by name (each cell it reads
  // from, by that cell's last run); the cell's identity now is what a run of it now would be.
  private keyOf(id: string): string {
    const inputs = [...this.graph.parents(id)].sort().map((p) => `${p}:${this.views.get(p)?.seq ?? "-"}`);
    return `${this.registered.get(id)?.source ?? ""}\u0000${inputs.join(",")}`;
  }
  // (b) for module n and cell id: why `log` (the runs up to and including id's) isn't exactly Run all's (every cell before
  // id in Run all's order `order` that uses n, in that order, with the code it has now, then id), or null. (planning: Run stale's
  // plan, id not yet run: a stale cell above that doesn't run now must run first)
  private prefixMismatch(n: string, id: string, log: { cell: string; key: string }[], order: string[], cells: CellInfo[], planning: boolean): string | null {
    const want = [...order.slice(0, order.indexOf(id)).filter((u) => this.views.get(u)?.mods.has(n)), id];
    const no = (u: string) => cells.findIndex((c) => c.id === u) + 1;
    const name = (u: string) => (u === id ? "this cell" : no(u) ? `cell ${no(u)}` : "a deleted cell");
    for (let i = 0; i < Math.max(log.length, want.length); i++) {
      const e = log[i], u = want[i];
      if (e && e.cell === u && e.key === this.keyOf(u)) continue;
      let what: string;
      if (u !== undefined && !log.some((x) => x.cell === u)) {
        if (planning && this.stale.has(u)) return this.mustRunFirst(u, cells);
        what = `${name(u)} hadn't run with ${n} before it`;
      } else if (e && e.cell === u) what = e.key.split("\u0000")[0] !== (this.registered.get(u)?.source ?? "") ? `${name(u)} was edited since it ran with ${n}` : `what ${name(u)} reads changed since it ran with ${n}`;
      else if (e && !want.includes(e.cell)) what = `${name(e.cell)} ran with ${n} before it${no(e.cell) && !this.views.get(e.cell)?.mods.has(n) ? " (and no longer uses it)" : ""}`;
      else what = `${name(e!.cell)} ran with ${n} out of order`;
      return `${what}; package state must be rebuilt: use Run all`;
    }
    return null;
  }
  private mustRunFirst(u: string, cells: CellInfo[]): string {
    const c = cells.findIndex((x) => x.id === u);
    return `cell ${c + 1} ${cells[c]?.manual ? "runs only by hand and " : ""}must run first (run it yourself, or Run all)`;
  }
  private genOf(name: string): number {
    return this.gens.get(name.split(".")[0]) ?? 0;
  }
  // (after every action: every cell's verdict, in Run all's order; a cell found not fresh is marked stale, saying why; a
  // cell reading its names shares its modules (noteModules), and so its verdict)
  // (later: cells still to run in this action, left to it; planned: Run stale's reasons for the cells it left, kept)
  private planned = new Map<string, string>();
  private recheckModules(stale: Set<string>, later: Set<string> = new Set()) {
    const cells = this.host.cells(), order = this.graph.order(this.graph.ids), fresh = new Map<string, boolean>();
    for (const id of order) {
      const why = this.errors.has(id) ? null : this.moduleVerdict(id, fresh, order, cells);
      fresh.set(id, why === null && !this.stale.has(id));
      if (why === null || later.has(id) || this.planned.has(id) || (this.stale.has(id) && !this.moduleStale.has(id))) continue;
      stale.add(id);
      this.moduleStale.set(id, new Set([...(this.moduleStale.get(id) ?? []), ...[...this.views.get(id)!.mods.keys()].map((n) => n.split(".")[0])]));
      this.markStale(id, "module", why);
    }
  }
  // What a run used, after it: the modules it loaded and evicted, the loadings it saw; logged if it used any.
  private noteModules(id: string, io: ExecResult["files"]) {
    const at = ++this.seq, key = this.keyOf(id);
    this.planned.delete(id);
    for (const n of io?.evicted ?? []) this.loads.delete(n);
    for (const [n] of io?.loaded ?? []) this.loads.set(n, { id: ++this.loadIds, seq: at, gen: this.genOf(n) });
    const mods = new Map<string, number>();
    for (const n of io?.mods ?? []) mods.set(n, this.loads.get(n)?.id ?? -1);
    // (and what the cells whose names it reads ran against)
    for (const p of this.graph.parents(id)) for (const [n, l] of this.views.get(p)?.mods ?? []) if (!mods.has(n)) mods.set(n, l);
    this.views.set(id, { seq: at, mods });
    if (mods.size) this.runLog.push({ seq: at, cell: id, key, mods: new Set(mods.keys()) });
    // (runs before every current loading are in no module's log)
    let first = Infinity;
    for (const l of this.loads.values()) first = Math.min(first, l.seq);
    if (this.runLog.length && this.runLog[0].seq < first) this.runLog = this.runLog.filter((e) => e.seq >= first);
  }
  // A cell's mutation family (withFamilies): the definer and every updater of each name it changes in place or whose
  // deletion it reads, that must run with it.
  private familyOf(id: string): Set<string> {
    const out = new Set<string>();
    const a = this.registered.get(id)?.analysis;
    const deleted = [...(a?.refs ?? []), ...(a?.deleted ?? []), ...(a?.unbinds ?? [])].filter((n) => (this.graph.deletersOf.get(n) ?? []).some((x) => !this.errors.has(x)));
    for (const n of [...(a?.mutations ?? []), ...deleted]) {
      const ds = (this.graph.definers.get(n) ?? []).filter((d) => !this.errors.has(d));
      if (ds.length !== 1) continue;
      for (const f of [ds[0], ...(this.graph.updatersOf.get(n) ?? [])]) if (!this.errors.has(f)) out.add(f);
    }
    return out;
  }
  // Run stale's plan (THE RULE): of `want` (stale cells that aren't manual), the ones that run. A cell runs only with
  // everything it needs by name (its mutation family, its stale parents) running too, and only if appending its run, in
  // the order the cells run, to each of its modules' logs leaves it fresh by (b) and (c): a module of an older
  // generation is loaded afresh by the action's first run, its log empty. The others stay stale, saying why.
  private refreshPlan(want: Set<string>, cells: CellInfo[]): { run: Set<string>; why: Map<string, string> } {
    const run = new Set(want), why = new Map<string, string>();
    const order = this.graph.order(this.graph.ids);
    const manual = new Set(cells.filter((c) => c.manual).map((c) => c.id)), no = (u: string) => cells.findIndex((c) => c.id === u) + 1;
    for (let changed = true; changed; ) {
      changed = false;
      const drop = (id: string, w: string) => { run.delete(id); why.set(id, w); changed = true; };
      for (const id of [...run]) {
        const b = [...this.familyOf(id), ...[...this.graph.parents(id)].filter((p) => this.stale.has(p))].find((u) => u !== id && !run.has(u) && !this.errors.has(u));
        if (b === undefined) continue;
        drop(id, this.stale.has(b) || manual.has(b) ? this.mustRunFirst(b, cells) : `cell ${no(b)} must run again first, and Run stale never reruns a current cell (run it yourself, or Run all)`);
      }
      if (changed) continue;
      const appended = new Map<string, { cell: string; key: string }[]>();
      for (const id of this.graph.order([...run])) {
        let w: string | null = null;
        const mods = [...(this.views.get(id)?.mods.keys() ?? [])];
        for (const n of mods) {
          const cur = this.loads.get(n);
          const base = cur && cur.gen === this.genOf(n) ? this.logOf(n) : [];
          if (base.some((e) => e.cell === id)) w = `this cell already ran with ${n} as now loaded; package state must be rebuilt: use Run all`;
          else w = this.prefixMismatch(n, id, [...base, ...(appended.get(n) ?? []), { cell: id, key: this.keyOf(id) }], order, cells, true);
          for (const e of base) if (!w && this.views.get(e.cell)?.seq === e.seq && this.stale.has(e.cell) && !run.has(e.cell)) w = this.mustRunFirst(e.cell, cells);
          if (w) break;
        }
        if (w) {
          drop(id, w);
          break;
        }
        for (const n of mods) (appended.get(n) ?? appended.set(n, []).get(n)!).push({ cell: id, key: this.keyOf(id) });
      }
    }
    return { run, why };
  }

  // The cells that wait for the person since their own rerun would change, again, a file they or what reruns with them
  // read (filesChanged): no change from elsewhere runs one, whatever adds it, till it has run.
  private loops = new Set<string>();
  private fromElsewhere = false;
  /** Whether the automatic rerun of `id`, as execute() plans it (what is below it, mutation families with all of it, but
   *  not a cell of `cut`, which doesn't run by itself, nor what is below that), would write `path`, by what each cell
   *  wrote in its last run. */
  private rewrites(id: string, path: string, cut: Set<string>): boolean {
    const plan = this.withFamilies(new Set(), [...this.graph.closure([id])]), not = this.graph.closure(plan.filter((x) => cut.has(x)));
    return plan.some((x) => !not.has(x) && !!this.files.get(x)?.writes.includes(path));
  }

  /** External file changes rerun data readers within budget, unless the notebook is parked. A reader whose rerun would
   *  write that same file again, itself or through what reruns with it, waits for the person, with what is below it. */
  filesChanged(paths: string[], parked = false): Promise<RunReport> {
    return this.serial(async () => {
      const stale = this.modulesChanged(new Set(paths));
      const readers = new Set(paths.flatMap((p) => this.graph.readersOf(p)).filter((id) => !this.errors.has(id)));
      const all = [...this.graph.closure(readers)].filter((id) => !this.errors.has(id));
      for (const id of this.loops) if (!this.stale.has(id)) this.loops.delete(id); // (it has run since)
      const hand = this.byHand(), cut = new Set([...hand.keys(), ...this.moduleStale.keys(), ...this.loops, ...this.graph.ids.filter((id) => this.budget <= 0 || (this.times.get(id) ?? 0) > this.budget)]);
      if (!parked) for (const p of paths) for (const id of this.graph.readersOf(p)) if (!this.errors.has(id) && this.rewrites(id, p, cut)) this.loops.add(id);
      const waits = parked ? new Set(all) : this.graph.closure([...this.loops].filter((id) => all.includes(id)));
      const optional = all.filter((id) => !waits.has(id));
      for (const id of all) if (waits.has(id)) { if (parked) this.staleFromElsewhere(id); else this.markStale(id, hand.get(id) ?? "changed"); stale.push(id); }
      if (!optional.length) return this.report([], [...new Set(stale)], [], []);
      this.fromElsewhere = true;
      try {
        const r = await this.execute(new Set(), optional, this.budget, false);
        return { ...r, stale: [...new Set([...stale, ...r.stale])] };
      } finally { this.fromElsewhere = false; }
    });
  }

  /**
   * Values changed outside the cells (widgets moved: their global names):
   * the cells reading them rerun, within the budget, except `exclude` (the
   * cell showing the widgets).
   */
  namesChanged(names: string[], exclude: string[] = []): Promise<RunReport> {
    return this.serial(async () => {
      const readers = this.graph.ids.filter((id) => !exclude.includes(id) && !this.errors.has(id) && names.some((n) => this.registered.get(id)?.analysis?.refs.has(n)));
      if (!readers.length) return this.report([], [], [], []);
      const optional = [...this.graph.closure(readers)].filter((id) => !exclude.includes(id) && !this.errors.has(id));
      for (const id of optional) this.widgetDriven.add(id);
      return this.execute(new Set(), optional, this.budget, false);
    });
  }

  /**
   * A cell's time from root (design/outputs.md): its last run time and that
   * of every cell it depends on, directly or not, each counted once; what a
   * fresh interpreter takes to show it.  `untimed`: how many of them have
   * never run here (counted as 0).
   */
  fromRoot(id: string): { ms: number; untimed: number } {
    let ms = 0, untimed = 0;
    for (const c of this.graph.closure([id], { children: false })) {
      const t = this.times.get(c);
      if (t === undefined) untimed++;
      else ms += t;
    }
    return { ms, untimed };
  }

  /**
   * Each cell's output key (design/outputs.md): the hash of the language,
   * the code that runs, the cell's seed and the keys of the cells it reads
   * from, so a key changes exactly when the cell or anything upstream does.
   * null for a cell that has an error, or reads from one.
   */
  async keys(opts: { mode: string; seed: (id: string) => string; hash: (text: string) => string | Promise<string> }): Promise<Map<string, string | null>> {
    const out = new Map<string, string | null>();
    for (const id of this.graph.order(this.graph.ids)) {
      const code = this.registered.get(id)?.code;
      const parents = [...this.graph.parents(id)].map((p) => out.get(p));
      if (code === undefined || this.errors.has(id) || parents.some((k) => !k)) {
        out.set(id, null);
        continue;
      }
      out.set(id, await opts.hash(JSON.stringify(["sagebrush-output-key/1", opts.mode, code, opts.seed(id), (parents as string[]).sort()])));
    }
    // (cells on a cycle are not in the order)
    for (const id of this.graph.ids) if (!out.has(id)) out.set(id, null);
    return out;
  }

  /** The stale cells, in run order, and their predicted time. */
  staleSummary(): { cells: string[]; ms: number; untimed: number } {
    const cells = this.graph.order(this.stale);
    // (`untimed`: cells never timed, not counted in ms)
    return { cells, ms: cells.reduce((s, id) => s + (this.times.get(id) ?? 0), 0), untimed: cells.filter((id) => !this.times.has(id)).length };
  }

  // ---------------------------------------------------------------------

  /** an action is queued or running (a new one waits behind it) */
  get busy(): boolean {
    return this.inFlight > 0;
  }

  private serial<T>(f: () => Promise<T>): Promise<T> {
    const session = this.session, asked = this.host.asked?.();
    // (each serial step is one action: remote approval's budget is per action)
    const g = async () => {
      this.actionSession = session;
      this.asked = asked;
      this.unstarted = null;
      this.counts.rederives = this.counts.outputsKept = 0;
      this.action++;
      this.halted = false;
      this.leave = new Map();
      this.theirs = new Set();
      this.typed = new Set();
      this.orphans = new Set();
      this.inFile = new Set();
      this.mayShow = new Set();
      this.leaving = {};
      this.host.beginAction?.();
      try {
        return await f();
      } finally {
        // Restart saw the graph as it was then. Analysis can finish registering
        // new cells or clearing errors afterwards. Before the next action can
        // run, include those cells in Run stale too.
        if (session !== this.session) {
          for (const id of this.graph.ids) if (!this.errors.has(id) && !this.stale.has(id)) this.markStale(id, "restart");
        }
        this.consent = undefined;
        this.host.endAction?.();
      }
    };
    this.inFlight++;
    const p = this.queue.then(g, g);
    this.queue = p.catch(() => {});
    void this.queue.then(() => this.inFlight--);
    return p;
  }

  private graphCell(id: string): GraphCell {
    const r = this.registered.get(id)!;
    return { id, code: r.code, analysis: r.analysis, error: r.error };
  }
  /** A cell's analysis of its code as written (for display and export: no scoping renames). */
  async writtenAnalysis(id: string): Promise<CellAnalysis | null> {
    const r = this.registered.get(id);
    if (!r) return null;
    const a = await this.host.analyze(r.source);
    return "error" in a ? null : a;
  }

  // Register these sources (id -> code as written, in page order), with
  // their effective code and their text versions; the graph is rebuilt.
  // A registration is never written: a new frozen one replaces it.
  private async registerAll(sources: Map<string, string>, cells: CellInfo[], eff?: Map<string, string>, versions?: Map<string, object | undefined>): Promise<void> {
    eff ??= await this.effectiveCodes(sources);
    for (const [id, source] of sources) {
      const code = eff.get(id) ?? source;
      const prev = this.registered.get(id);
      const version = versions?.has(id) ? versions.get(id) : prev?.version;
      if (prev && prev.code === code && prev.error?.kind !== "analyzer") {
        // (the same code, not analyzed again: a new registration only if what it was registered from changed)
        if (prev.source !== source || prev.version !== version) this.registered.set(id, Object.freeze({ ...prev, source, version }));
        continue;
      }
      const a = await this.host.analyze(code);
      // (a cell whose code changed, on a run or a load: whether it shows a value is unknown again until it runs, and the
      // output names' order waits for it, #5587)
      if (prev && prev.code !== code) this.graph.forgetRan(id);
      this.registered.set(id, Object.freeze("error" in a ? { source, code, version, error: frozenError(a.error) } : { source, code, version, analysis: analysisView(a) }));
    }
    this.graph.set(cells.filter((c) => this.registered.has(c.id)).map((c) => this.graphCell(c.id)));
    for (const id of [...this.outputs.keys()]) if (!this.registered.has(id)) this.outputs.delete(id);
  }

  // Page-order scoping: the code each cell runs.  A name defined by several
  // cells (not all the same import) and read by one is renamed in the later
  // definitions and the cells reading them; names that cannot be renamed
  // keep their multiple-definition error.  (`use` false: only asked, the
  // names of the code that runs stay as they are.)
  private async effectiveCodes(sources: Map<string, string>, use = true): Promise<Map<string, string>> {
    const eff = new Map(sources);
    if (!this.host.rename || sources.size < 2) {
      if (use) this.scoped = testHooks?.scopedInPlace ? testHooks.scopedInPlace(this.scoped, new Map()) : new Map();
      return eff;
    }
    const an = new Map<string, CellAnalysis>();
    for (const [id, code] of sources) {
      const a = await this.host.analyze(code);
      if (!("error" in a)) an.set(id, a);
    }
    const definers = new Map<string, string[]>(), readers = new Set<string>();
    const definesName = (a: CellAnalysis, n: string) => renameFlags(a, n).defines;
    for (const [id, a] of an) {
      for (const n of new Set([...a.defs, ...(a.unbinds ?? [])])) (definers.get(n) ?? definers.set(n, []).get(n)!).push(id);
      for (const n of a.refs) readers.add(n);
    }
    const taken = renameTaken([...sources].map(([id, code]) => ({ code, analysis: an.get(id) })));
    // (`unread`: defined by several cells but read by none, as the analysis
    // says; still renamed if a later definition reads the one before it,
    // as `x += 1` does, which marimo's analysis does not count as a read)
    const unread = new Set<string>();
    const conflicts = [...definers].filter(([n, ds]) => {
      if (ds.length < 2) return false;
      const what = ds.map((d) => an.get(d)!.imports?.get(n));
      if (what[0] !== undefined && what.every((w) => w === what[0])) return false;
      if (!readers.has(n)) unread.add(n);
      return true;
    }).map(([n]) => n).sort();
    const scoped = new Map<string, string>();
    for (const name of conflicts) {
      const cells = [...sources.keys()].map((id) => ({ id, code: eff.get(id)!, ...(an.get(id) ? renameFlags(an.get(id)!, name) : { defines: false, soft: false, reads: false }) }));
      const r = await this.host.rename({ name, cells, taken: [...taken] });
      if (!r) continue;
      // (kept only if a renamed definition reads an earlier one: its code
      // has two of the name's spellings, x and xʹ2, or xʹ2 and xʹ3)
      if (unread.has(name) && !r.some(([, code]) => (this.host.spellings?.(code, name) ?? spellings(code, name)) > 1)) continue;
      for (const [id, code] of r) {
        eff.set(id, code);
      }
      // (the names it can have made: none is a name of the notebook's, `taken`)
      for (let k = 2; k <= cells.length + 1; k++) {
        if (!taken.has(name + SCOPE_SEP + k)) scoped.set(name + SCOPE_SEP + k, name);
        taken.add(name + SCOPE_SEP + k);
      }
    }
    if (use) this.scoped = testHooks?.scopedInPlace ? testHooks.scopedInPlace(this.scoped, scoped) : scoped;
    return eff;
  }

  private defsOf(id: string): string[] {
    return [...(this.registered.get(id)?.analysis?.defs ?? [])];
  }

  private markStale(id: string, why: Extract<CellState, { state: "stale" }>["why"], note?: string): void {
    this.stale.add(id);
    this.host.status(id, { state: "stale", why, ...(note ? { note } : {}), ...(note && this.leave.get(id) === note ? { left: this.leaving } : {}) });
  }

  private report(ran: string[], stale: string[], failed: string[], cancelled: string[]): RunReport {
    return { ran, stale, failed, cancelled, errors: Object.fromEntries(this.errors), ...(this.unstarted === null ? {} : { unstarted: this.unstarted }) };
  }

  // A file edit can put a cell whose output we just recovered in a cycle.
  // Show that problem beside the output without submitting the edit or
  // changing what the kernel knows. An undo needn't leave any edits pending.
  private cycleNotes = new Set<string>();
  private async showFileCycles(cells: CellInfo[], waiting: string[]) {
    for (const id of this.cycleNotes) if (this.stale.has(id) && !this.errors.has(id)) this.markStale(id, "changed");
    this.cycleNotes.clear();
    if (!waiting.length) return;
    const next = await this.graphNow(waiting, cells);
    for (const [id, errors] of next.errors) {
      if (!this.stale.has(id) || this.errors.has(id)) continue;
      if (!errors.some((e) => e.kind === "cycle" && e.cells.some((c) => waiting.includes(c)))) continue;
      this.cycleNotes.add(id);
      this.host.status(id, { state: "error", errors, source: cells.find((c) => c.id === id)?.code });
    }
  }

  // After taking over a running notebook, check the source itself even on
  // later Runs. Typing over a file edit replaces the file's version marker
  // before we necessarily get to see it.
  private reconnected = false;
  private replaced(c: CellInfo): boolean {
    const source = this.submitted(c.id);
    return this.reconnected && source !== undefined && source !== c.code;
  }

  // Another cell can wait on the host while the notebook changes. Check again
  // at dispatch. Only fetching the output of an existing run needs no check.
  private stillPlanned(id: string, automatic: boolean): boolean {
    const back = this.goesOn;
    const now = this.host.cells();
    if (back && (now.length !== back.opened.length || back.opened.some((c, i) =>
      c.id !== now[i].id || c.version !== now[i].version || c.code !== now[i].code || !!c.manual !== !!now[i].manual))) return false;
    const c = now.find((c) => c.id === id);
    return !!c && !(automatic && c.manual) && !this.replaced(c);
  }

  // The cells no automatic run may include: the manual ones, and ("changed") each whose manual mark went while the code
  // registered for it isn't the page's any more (an agent's write replaced it): that code waits for ever, the new for a run.
  private byHand(cells = this.host.cells()): Map<string, "manual" | "changed"> {
    const out = new Map<string, "manual" | "changed">();
    for (const c of cells) {
      if (c.manual) { this.waitsForRun.add(c.id); out.set(c.id, "manual"); }
      else if (this.replaced(c)) out.set(c.id, "changed");
      else if (!this.waitsForRun.has(c.id)) continue;
      else if (this.registered.get(c.id)?.source === c.code) this.waitsForRun.delete(c.id);
      else out.set(c.id, "changed");
    }
    return out;
  }

  // The graph as it would be with these cells' code as now in the editor (the other cells' as registered); nothing changes.
  private async graphNow(edited: string[], cells: CellInfo[]): Promise<NotebookGraph> {
    const sources = new Map<string, string>();
    for (const c of cells) {
      const source = edited.includes(c.id) ? c.code : this.registered.get(c.id)?.source;
      if (source !== undefined) sources.set(c.id, source);
    }
    const list: GraphCell[] = [];
    for (const [id, code] of await this.effectiveCodes(sources, false)) {
      const a = await this.host.analyze(code);
      list.push("error" in a ? { id, code, error: a.error } : { id, code, analysis: a });
    }
    const graph = new NotebookGraph(list);
    graph.setFiles(this.files);
    graph.setShown(this.shown);
    return graph;
  }
  // (graphNow for the action in progress, when it runs cells while others wait "changed"; else null)
  private asNow: NotebookGraph | null = null;
  // Whether a cell asked for runs without `p`, a "changed" one above it: only where that one's new code gives it nothing
  // and its old code never ran here, so left nothing; else it waits, stale.
  private runsWithout(p: string, id: string): boolean {
    return !!this.asNow && !this.asNow.parents(id).has(p) && !this.outcome.has(p);
  }

  // (refresh: Run stale's action, the person's "run everything stale")
  private async mutateAndRun(ids: string[], remove: string[], budget: number, all: boolean, consent?: unknown, pending: string[] = [], { hold = false, seen, refresh = false }: { hold?: boolean; seen?: Seen; refresh?: boolean } = {}): Promise<RunReport> {
    if (this.actionSession !== this.session) return this.report([], [], [], []);
    // (a person's consent: checked first, before anything is registered; the host keeps its state)
    this.consent = consent;
    if (consent !== undefined) this.host.consent?.("beforeRegistration", consent);
    const cells = this.goesOn?.opened ?? this.host.cells();
    const present = new Set(cells.map((c) => c.id));
    ids = ids.filter((id) => present.has(id));
    // (never-run cells the cells run need, by their text now: submitted with them, so that they run first; so is a
    // "changed" one, whatever way they need it: a name it defines or changes in place, a file, an output)
    let waiting = [...this.byHand(cells)].filter(([, why]) => why === "changed").map(([id]) => id);
    const written = seen && ids.length && this.host.elsewhere ? cells.filter((c) => c.version && this.host.elsewhere!(c.version) && seen.get(c.id)?.version !== c.version).map((c) => c.id) : [];
    // (typed here since: only a cell the Run was pressed for, and only if its text is another. One it brings along runs as
    // it is now)
    const asked = new Set(ids), typed = seen ? cells.filter((c) => asked.has(c.id) && seen.has(c.id) && seen.get(c.id)!.code !== c.code && !written.includes(c.id)).map((c) => c.id) : [];
    const theirs = [...written, ...typed];
    const gone = seen && ids.length ? [...seen.keys()].filter((id) => !present.has(id) && this.host.deleted?.(id)) : [];
    if (theirs.length || gone.length) {
      this.theirs = new Set(theirs);
      this.typed = new Set(typed);
      const { changed, blocked, orphans, inFile } = await this.unseen(ids, pending.filter((id) => present.has(id)), theirs, gone, cells, seen!);
      this.orphans = orphans;
      this.inFile = inFile;
      for (const c of cells) if (blocked.has(c.id) || this.theirs.has(c.id)) for (const text of new Set([c.code, seen!.get(c.id)?.code ?? c.code])) {
        const a = await this.host.analyze(text);
        if (!("error" in a) && a.mayShow && !this.prints(text)) this.mayShow.add(c.id);
      }
      // (only said: nothing ran, so one that was up to date still is, and its value can be used)
      for (const id of blocked) this.host.status(id, { state: "stale", why: "changed", note: this.leaveAlone(id, changed.has(id), cells.find((c) => c.id === id)!.code), left: this.leaving });
      ids = ids.filter((id) => !blocked.has(id));
      // (nor is a text not seen submitted for a cell that needs none of it)
      const drop = new Set([...theirs, ...blocked]);
      pending = pending.filter((id) => !drop.has(id));
      waiting = waiting.filter((id) => !drop.has(id));
      if (!ids.length) {
        if (!remove.length) return this.withLeft(this.report([], [], [], []));
        hold = true;
      }
    }
    pending = [...pending, ...waiting];
    this.asNow = waiting.length && ids.length ? await this.graphNow([...ids, ...pending], cells) : null;
    if (this.asNow) {
      const above = this.asNow.closure(ids, { children: false, inclusive: false });
      ids = [...ids, ...waiting.filter((id) => !ids.includes(id) && above.has(id))];
    }
    if (pending.length && ids.length) ids = [...ids, ...(await this.upstream(ids, pending, cells)).pending];
    // (Run stale runs only stale cells: one brought in here isn't current, since its new code is registered below and its
    // old names go; so it runs with those that need it, or stays stale)
    if (refresh) for (const id of waiting) if (ids.includes(id) && !this.stale.has(id)) this.markStale(id, "changed");
    const before = new Set(this.graph.ids);
    const errorsBefore = new Set(this.errors.keys());
    const definersBefore = new Map([...this.graph.definers].map(([n, ds]) => [n, ds.length]));
    // (where each reader's `_`, `__`, `___` come from: a deleted or moved cell that showed a value moves them)
    const providersBefore = this.graph.outputProviders();
    // (each name's updaters in page order: a move that changes it reruns the family, in its new order)
    const updatersBefore = new Map([...this.graph.updatersOf].map(([n, us]) => [n, us.join()]));
    // children of the cells whose registration changes, before it does
    const oldChildren = new Set<string>();
    const forgetNow = new Set<string>();
    // (the cells whose names go: remote approval forgets what was computed with them)
    const forgetCells = new Set<string>();
    const changed = new Set<string>();
    // the names whose objects changed or deleted cells mutated, or deleted
    const oldMutations = new Set<string>();
    // cells deleted elsewhere (no longer on the page) go as removed ones do
    for (const id of this.registered.keys()) if (!present.has(id) && !remove.includes(id)) remove = [...remove, id];
    // the sources after this action, in page order (with their text versions), and the code each runs
    const sources = new Map<string, string>();
    const versions = new Map<string, object | undefined>();
    for (const c of cells) {
      if (remove.includes(c.id)) continue;
      if (ids.includes(c.id)) {
        sources.set(c.id, c.code);
        versions.set(c.id, c.version);
        if (!c.manual) this.waitsForRun.delete(c.id);
      } else if (this.registered.has(c.id)) sources.set(c.id, this.registered.get(c.id)!.source);
    }
    const eff = await this.effectiveCodes(sources);
    // (cells whose code to run changed though they were not run: page-order scoping)
    const rescoped = new Set<string>();
    for (const [id, prev] of this.registered) {
      if (!sources.has(id) || ids.includes(id) || prev.code === eff.get(id)) continue;
      rescoped.add(id);
    }
    for (const id of [...ids, ...rescoped]) {
      const prev = this.registered.get(id);
      if (!prev || prev.code === eff.get(id)) continue;
      changed.add(id);
      for (const c of this.graph.children(id)) oldChildren.add(c);
      for (const n of [...(prev.analysis?.mutations ?? []), ...(prev.analysis?.deleted ?? []), ...(prev.analysis?.unbinds ?? [])]) oldMutations.add(n);
      // its old names go (unless it had an error, and so never ran this code)
      if (!this.errors.has(id)) for (const n of this.defsOf(id)) { forgetNow.add(n); forgetCells.add(id); }
    }
    for (const id of remove) {
      if (!this.registered.has(id)) continue;
      changed.add(id);
      for (const c of this.graph.children(id)) oldChildren.add(c);
      for (const n of [...(this.registered.get(id)!.analysis?.mutations ?? []), ...(this.registered.get(id)!.analysis?.deleted ?? []), ...(this.registered.get(id)!.analysis?.unbinds ?? [])]) oldMutations.add(n);
      if (!this.errors.has(id)) for (const n of this.defsOf(id)) { forgetNow.add(n); forgetCells.add(id); }
      this.registered.delete(id);
      this.waitsForRun.delete(id);
      this.stale.delete(id);
      this.times.delete(id);
      this.outcome.delete(id);
      this.files.delete(id);
      this.moduleStale.delete(id);
      this.views.delete(id);
      this.shown.delete(id);
      // (and its run record: put back with the same ID, whether it shows a value is unknown until it runs again, #5603)
      this.graph.forgetRan(id);
    }
    this.graph.setShown(this.shown);
    for (const id of ids) if (!this.registered.has(id)) changed.add(id);
    await this.registerAll(sources, cells.filter((c) => present.has(c.id)), eff, versions);
    // (and again once registered: what runs is what the person ran)
    if (this.consent !== undefined) this.host.consent?.("registered", this.consent);
    const inGraph = new Set(this.graph.ids);

    // errors: kept on previously valid cells only downstream of a submitted
    // one, or of one whose code to run changed (page-order scoping: it no
    // longer is the cell that worked)
    const submitted = new Set(ids);
    const downstream = this.graph.closure([...submitted, ...rescoped]);
    const errors = new Map<string, CellError[]>();
    const keepAlive = new Set<string>();
    for (let [id, es] of this.graph.errors) {
      // reading a name another cell made ambiguous is an error only for a cell just run
      // (a filtered list is a new array: frozen like the graph's own, before it is published)
      if (!submitted.has(id) && !errorsBefore.has(id)) es = Object.freeze(es.filter((e) => !(e.kind === "multiple-definition" && e.reading))) as CellError[];
      if (!es.length) continue;
      const previouslyValid = before.has(id) && !submitted.has(id) && !rescoped.has(id) && !errorsBefore.has(id);
      if (previouslyValid && !downstream.has(id)) {
        for (const n of this.defsOf(id)) keepAlive.add(n);
        continue;
      }
      errors.set(id, es);
    }
    for (const id of errorsBefore) if (!inGraph.has(id)) errorsBefore.delete(id);
    this.setErrors(testHooks?.errorsInPlace ? testHooks.errorsInPlace(this.errorMap, errors) : errors);
    // a cell with an error has no state: its names go, except those a valid cell defines
    for (const id of errors.keys()) {
      if (!errorsBefore.has(id) && before.has(id) && !changed.has(id)) for (const n of this.defsOf(id)) if (!keepAlive.has(n)) { forgetNow.add(n); forgetCells.add(id); }
      this.stale.delete(id);
      // (nor does it show a value: `_` below it comes from the cells that do, and its readers move: movedReaders)
      this.shown.delete(id);
      const problems = errors.get(id)!;
      // A cycle already present on opening prevents any new execution.
      // Collect the earlier run nonetheless. For these ids the host can
      // only deliver its buffered result, never start a replacement run.
      const recovering = this.goesOn?.ids.has(id) && problems.some((e) => e.kind === "cycle");
      if (recovering && this.actionSession === this.session && !this.halted) {
        const spec = this.runSpec(id)!;
        await this.host.execute(id, spec.code, spec.forget, spec.scoped, { explicit: true });
      }
      this.host.status(id, { state: "error", errors: problems, ...(submitted.has(id) && !recovering ? { submitted: true } : {}) });
    }
    this.graph.setShown(this.shown);
    // names another valid cell still defines, as it last ran (#1477's write-only names), stay
    for (const n of [...forgetNow]) if ((this.graph.definers.get(n) ?? []).some((d) => !changed.has(d) && !errors.has(d))) forgetNow.delete(n);
    // (with a host that sends waves, they go in the wave, before its first entry: execute)
    const initialForget = this.withOwed(forgetNow.size ? { names: [...forgetNow], cells: [...forgetCells] } : null);
    if (initialForget && !this.host.executeWave && this.actionSession === this.session) await this.forgetNames(initialForget.names, initialForget.cells);

    for (const [n, us] of this.graph.updatersOf) if ((updatersBefore.get(n) ?? us.join()) !== us.join()) oldMutations.add(n);
    const noLongerErrors = [...errorsBefore].filter((id) => !errors.has(id) && inGraph.has(id));
    const transitioned = [...errors.keys()].filter((id) => !errorsBefore.has(id) && before.has(id));
    // (a cell now with an error is out of the computation: what it changed
    // in place or deleted when it last ran is undone, as for a removed one)
    for (const id of transitioned) {
      const a = this.registered.get(id)?.analysis;
      for (const n of [...(a?.mutations ?? []), ...(a?.deleted ?? []), ...(a?.unbinds ?? [])]) oldMutations.add(n);
    }
    const roots = new Set(ids.filter((id) => !errors.has(id)));
    const auto = new Set<string>([...oldChildren, ...noLongerErrors, ...rescoped]);
    for (const id of transitioned) for (const c of this.graph.children(id)) if (!errors.has(c)) auto.add(c);
    for (const c of this.movedReaders(providersBefore)) auto.add(c);
    // #1477: a name whose definers dropped to one: that one reruns
    for (const [n, k] of definersBefore) {
      const ds = this.graph.definers.get(n);
      if (k > 1 && ds?.length === 1 && !errors.has(ds[0])) auto.add(ds[0]);
    }
    for (const id of [...auto]) if (!inGraph.has(id) || roots.has(id) || errors.has(id)) auto.delete(id);

    // mutation tracking: an updater (a cell mutating another's object) runs
    // with its family: the definer first, then every updater, in page order,
    // so that a mutation is never applied twice.  Also when an updater's
    // code changed or it was deleted (its old mutations are undone).
    const families = (names: Iterable<string>, into: Set<string>) => {
      for (const n of names) {
        const ds = (this.graph.definers.get(n) ?? []).filter((d) => !errors.has(d));
        if (ds.length !== 1) continue;
        into.add(ds[0]);
        for (const u of this.graph.updatersOf.get(n) ?? []) if (!errors.has(u)) into.add(u);
      }
    };
    families([...roots].flatMap((id) => [...(this.registered.get(id)?.analysis?.mutations ?? [])]), roots);
    families(oldMutations, roots.size ? roots : auto);
    // (Run stale: an object still changed in place by code now replaced or gone isn't current, nor what was computed with it)
    if (refresh) {
      const undone = new Set<string>();
      families(oldMutations, undone);
      for (const id of this.graph.closure(undone)) if (!errors.has(id) && !this.stale.has(id)) this.markStale(id, "ancestor");
    }
    for (const id of [...auto]) if (roots.has(id)) auto.delete(id);

    // what runs: the roots and their stale ancestors; then, automatically,
    // everything downstream of them and of `auto`
    const required = new Set(roots), ancestors = new Set(roots);
    for (const id of ancestors) {
      for (const p of this.graph.parents(id)) ancestors.add(p);
      if (this.stale.has(id) && !errors.has(id)) required.add(id);
    }
    if (this.goesOn) for (const id of required) if (!this.goesOn.ids.has(id)) required.delete(id);
    // THE RULE for Run stale (refresh): it runs only STALE cells that aren't manual, NEVER a current or a manual cell,
    // and of those only the ones refreshPlan finds it may (each one fresh once run, by appending to the logs); the
    // others stay stale, saying why. execute holds the final set to the plan, whatever adds to it.
    this.planned = new Map();
    if (refresh) {
      const byHand = this.byHand(cells), want = new Set<string>();
      // (as execute has it: one this action leaves alone waits, and so does what needs it)
      for (const id of this.leave.keys()) byHand.set(id, "changed");
      for (const id of required) {
        if (!byHand.has(id) && this.stale.has(id)) want.add(id);
        // (a manual one, or one whose new code nobody has run (byHand), stays stale, said again: the page shows it queued
        // until a cell's state comes back)
        else if (this.stale.has(id)) this.markStale(id, byHand.get(id)!, this.leave.get(id));
      }
      const plan = this.refreshPlan(want, cells);
      for (const [id, w] of plan.why) this.markStale(id, "module", w);
      this.planned = plan.why;
      required.clear();
      for (const id of plan.run) required.add(id);
      this.refreshOnly = plan.run;
    }
    // A file edit may leave the old registration in place. Its readers now need a
    // fresh value, even with Auto off and the old output still on the page.
    if (hold && this.reconnected) for (const id of waiting) if (inGraph.has(id)) auto.add(id);
    const downstreamAll = this.graph.closure([...required, ...auto]);
    const optional = [...downstreamAll].filter((id) => !required.has(id) && !errors.has(id));
    if (hold) {
      if (initialForget && this.host.executeWave && this.actionSession === this.session) await this.forgetNames(initialForget.names, initialForget.cells);
      for (const id of optional) this.markStale(id, "changed");
      if (this.reconnected) await this.showFileCycles(cells, waiting);
      return this.withLeft(this.report([], optional, [], []));
    }
    try {
      return this.withLeft(await this.execute(required, optional, budget, all, false, this.host.executeWave ? initialForget : null));
    } finally {
      this.refreshOnly = null;
    }
  }

  // Whether the action's interpreter didn't start, its own start or one refused since it was asked for: nothing more of
  // it runs, only what the person asks for after that.
  private notStarted(): boolean {
    this.unstarted ??= this.host.refusedSince?.(this.asked) ?? null;
    return this.unstarted !== null;
  }
  private async forgetNames(names: string[], cells: string[]): Promise<void> {
    const where = this.host.runtime?.() ?? "";
    // (nothing is asked of an interpreter that didn't start: it has none of them, and one that has is told later)
    if (this.notStarted()) return this.owe({ names, cells }, where);
    const r = await this.host.forget(names, cells);
    if (r?.stopped) this.halted = true;
    if (r?.stopped || r?.kept) this.owe({ names, cells }, where);
  }
  private owe(f: { names: string[]; cells: string[] }, where = this.host.runtime?.() ?? ""): void {
    if (this.actionSession !== this.session || !f.names.length) return;
    const had = this.owed.get(where), o = had?.session === this.session ? had : null;
    this.owed.set(where, { names: new Set([...(o?.names ?? []), ...f.names]), cells: new Set([...(o?.cells ?? []), ...f.cells]), session: this.session, action: this.action });
  }
  // (`f`, with what an earlier action left)
  private withOwed(f: { names: string[]; cells: string[] } | null): { names: string[]; cells: string[] } | null {
    const where = this.host.runtime?.() ?? "", o = this.owed.get(where);
    if (!o || o.action === this.action) return f;
    this.owed.delete(where);
    if (o.session !== this.session || !o.names.size) return f;
    return { names: [...new Set([...o.names, ...(f?.names ?? [])])], cells: [...new Set([...o.cells, ...(f?.cells ?? [])])] };
  }
  // (a cell that ran: the names it defines are its own now)
  private redefined(id: string, r: ExecResult): void {
    const o = this.owed.get(this.host.runtime?.() ?? "");
    if (o && !(r.stopped && !r.interrupted)) for (const n of this.defsOf(id)) o.names.delete(n);
  }

  // (the cells this action leaves alone (unseen), with what is said of each: no round of it runs one)
  private leave = new Map<string, string>();
  private withLeft(report: RunReport): RunReport {
    const notRun = [...this.leave.keys()];
    return notRun.length ? { ...report, stale: [...new Set([...report.stale, ...notRun.filter((id) => this.stale.has(id))])], notRun } : report;
  }

  // `initialForget` (a host that sends waves only): the names to delete before anything runs, deferred to here so
  // that a wave can carry them; whatever happens, they are deleted before any cell runs.
  private async execute(required: Set<string>, optional: string[], budget: number, all: boolean, followAgain = false, initialForget: { names: string[]; cells: string[] } | null = null): Promise<RunReport> {
    // A restart can also arrive while analyzing cells or waiting for a forget.
    if (this.actionSession !== this.session) return this.report([], [], [], []);
    if (this.host.refused?.()) {
      const waits = [...required, ...optional];
      for (const id of waits) this.markStale(id, "loaded");
      if (initialForget) this.owe(initialForget);
      return this.report([], waits, [], []);
    }
    initialForget = this.withOwed(initialForget);
    const forgetFirst = async () => {
      if (!initialForget) return;
      const f = initialForget;
      initialForget = null;
      await this.forgetNames(f.names, f.cells);
    };
    if (!followAgain) this.actionRan = new Set();
    // (the cells the action asked for: those withFamilies adds to them are brought in, and wait as automatic ones do)
    const own = new Set(required), follow = new Set(optional);
    optional = this.withFamilies(required, optional);
    // (Run stale: only the cells its plan allows run, never a current or a manual cell, whatever added it here (a
    // mutation family, a name dependency, a reader downstream); a cell whose family can't all run doesn't either; the
    // cells left out that it would have run are stale)
    const left: string[] = [];
    if (this.refreshOnly && !followAgain) {
      const only = this.refreshOnly, out = new Set([...required, ...optional].filter((id) => !only.has(id)));
      for (let grew = true; grew; ) {
        grew = false;
        for (const id of required) if (!out.has(id) && [...this.familyOf(id)].some((f) => out.has(f))) { out.add(id); grew = true; }
      }
      for (const id of out) {
        required.delete(id);
        if (!this.errors.has(id)) left.push(id);
      }
      optional = optional.filter((id) => !out.has(id));
    }
    // (runs that go on (goesOn): none that they need runs again, nor does what would need one of those to; what depends
    // on them and doesn't run is stale)
    if (this.goesOn) {
      const { ids, readers } = this.goesOn, out = new Set([...required, ...optional].filter((id) => !ids.has(id) && !(readers && follow.has(id))));
      for (let grew = true; grew; ) {
        grew = false;
        for (const id of optional) if (!out.has(id) && !ids.has(id) && [...this.familyOf(id)].some((f) => out.has(f))) { out.add(id); grew = true; }
      }
      for (const id of out) {
        required.delete(id);
        if (follow.has(id) && !this.errors.has(id)) left.push(id);
      }
      optional = optional.filter((id) => !out.has(id) && !ids.has(id));
    }
    // (a later follow-up (after the action's first one, as followUps has it: a reader that ran before a writer reruns in
    // the first): the families it brings in run no cell already run in the action either; those are left stale, with
    // what depends on them and doesn't run now)
    // (the cells it leaves stale: in this round's report too)
    const dropped: string[] = [];
    const later = followAgain && this.laterRound;
    if (later) {
      const again = optional.filter((id) => this.actionRan.has(id));
      if (again.length) {
        optional = optional.filter((id) => !this.actionRan.has(id));
        const run = new Set([...required, ...optional]);
        for (const id of this.graph.closure(again)) if (!run.has(id) && !this.errors.has(id)) { this.markStale(id, "ancestor"); dropped.push(id); }
      }
    }
    this.leaveTheirs([...required, ...optional]);
    const byHand = this.byHand(this.goesOn?.opened);
    for (const id of this.leave.keys()) byHand.set(id, "changed");
    if (this.fromElsewhere) for (const id of this.loops) if (!byHand.has(id)) byHand.set(id, "changed");
    // optional cells not run: manual ones, and everything downstream of them (a "changed" one not even where a cell
    // asked for reads it: runsWithout)
    const held = new Set<string>();
    const off = optional.filter((id) => (byHand.has(id) || this.moduleStale.has(id)) && (!all || byHand.get(id) === "changed"));
    for (const [id, why] of byHand) if (why === "changed" && required.delete(id)) off.push(id);
    for (const id of off) for (const d of this.graph.closure([id])) if (!required.has(d)) held.add(d);
    // and those downstream of a stale cell not run now (a manual one left stale before, one over the budget): run, they
    // would use its old values, and look current
    const running = new Set([...required, ...optional.filter((id) => !held.has(id))]);
    const waiting = [...this.stale].filter((id) => !running.has(id) && this.graph.ids.includes(id));
    if (waiting.length) for (const d of this.graph.closure(waiting)) if (!own.has(d) && running.has(d)) held.add(d);
    for (const id of held) required.delete(id);
    const auto = optional.filter((id) => !held.has(id));
    const order = this.graph.order([...required, ...auto]);
    const ran: string[] = [], failed: string[] = [], cancelled: string[] = [];
    const stale = new Set<string>(dropped);
    for (const id of left) {
      stale.add(id);
      if (!this.stale.has(id)) this.markStale(id, byHand.get(id) ?? "ancestor", this.leave.get(id));
    }
    for (const id of held) {
      stale.add(id);
      this.markStale(id, byHand.get(id) === "changed" ? "changed" : this.moduleStale.has(id) ? "module" : byHand.get(id) ?? "ancestor", this.leave.get(id));
    }
    for (const id of order) this.host.status(id, { state: "queued" });
    if (this.first) {
      const { asked, tell } = this.first, at = order.findIndex((id) => asked.includes(id));
      this.first = null;
      tell(order.slice(0, Math.max(0, at)).filter((id) => required.has(id)));
    }
    // remote approval: the action's plan, before anything runs (the precount; the person's consent)
    let notSent = new Map<string, string>();
    if (this.host.prepare && order.length && !this.halted) {
      const p = await this.host.prepare({ order, consent: this.consent, followUp: followAgain });
      if (this.actionSession !== this.session) return this.report([], [], [], []);
      this.consent = undefined; // (used once)
      if (p?.refuse) {
        await forgetFirst();
        for (const id of order) {
          stale.add(id);
          this.markStale(id, "approval", p.refuse);
        }
        return this.report([], [...stale], [], []);
      }
      if (p?.skip) notSent = p.skip;
    }
    // one wave: the whole action in one request (a remote kernel); the decisions the loop below makes as it goes
    // are the gateway's (src/wave-policy.ts), applied here in the same order and at the same points
    if (this.host.executeWave && !this.halted && (order.length || initialForget)) {
      const w = await this.wave(order, required, stale, notSent, budget, all, initialForget);
      if (this.actionSession !== this.session) return this.report([], [], [], []);
      if (w && "refused" in w) {
        // (checked and not sent, all of it: nothing ran; the names still go, as they would have)
        await forgetFirst();
        for (const id of order) {
          stale.add(id);
          this.markStale(id, "approval", w.refused);
        }
        return this.report([], [...stale], [], []);
      }
      // (stopped, or not sent, before any cell ran: so may the names' deletion have been)
      if (w && initialForget && !w.results.some((r) => r && !(r.stopped && !r.interrupted)) &&
        (w.kept || order.some((_, k) => w.results[k]?.stopped || (w.decisions[k]?.kind ?? "stale") === "stale" && ((w.decisions[k] as { why?: string })?.why ?? "interrupted") === "interrupted"))) this.owe(initialForget);
      if (w) return this.afterWave(w, order, required, stale, budget, all, followAgain);
      // (not formed: nothing was built, sent or charged for it; cell by cell, below)
    }
    await forgetFirst();
    if (this.actionSession !== this.session) return this.report([], [], [], []);
    const blockedBy = new Map<string, { by: string; why: "exception" | "error" | "interrupted" }>();
    // (cells run in this action on input from a stale opaque cell above: a requested cell runs, as asked, but what it
    // invalidates must not rerun automatically on that partial input, so the staleness carries on through it)
    const tainted = new Set<string>();
    // (a person's Run all (stopAtFailure): an opaque cell (R) that raised in it: the cells it makes rerun aren't run on
    // after it, as Jupyter's Run all stops at a cell that fails; they wait, stale, their outputs and counts kept, and so
    // do the cells they make rerun. Any other action (verify()'s recompute included) runs them all the same: a failure
    // above doesn't stop them)
    const raisedOpaque = new Set<string>();
    // the budget: in graph order, each automatic cell runs if its last time
    // still fits in what is left (a cell never run counts as 0); one that does
    // not waits, stale, with the cells below it (budget 0, lazy: none run)
    let autoMs = 0;
    let stopped = this.halted;
    let reload = all && !followAgain;
    const forgetLater: string[] = [];
    const forgetLaterCells: string[] = [];
    const followUp = new Set<string>();
    // (readers of `_`, `__`, `___` whose sources moved: noteShown)
    const outFollow = new Set<string>();
    for (const id of order) {
      const isAuto = !required.has(id);
      if (stopped || this.notStarted()) {
        stopped = true;
        stale.add(id);
        if (this.unstarted !== null) this.markStale(id, "unstarted", this.unstarted);
        else this.markStale(id, "interrupted");
        continue;
      }
      // (what it reads may be from another cell than when the action was planned: one above it shows no value any more, so
      // `_` is from one left alone; and what reads that)
      const from = [...this.leave.keys()].filter((p) => this.graph.parents(id).has(p) || this.outputFrom(id, new Set([p])));
      if (from.length) {
        if (from.some((p) => this.inFile.has(p))) this.inFile.add(id);
        stale.add(id);
        this.markStale(id, "changed", this.leaveRegistered(id, false, this.host.cells().find((c) => c.id === id)?.code));
        continue;
      }
      if ([...this.graph.invalidatedBy(id)].some((p) => raisedOpaque.has(p))) {
        raisedOpaque.add(id);
        stale.add(id);
        this.markStale(id, "raised");
        continue;
      }
      // (an opaque cell above it, left stale in this action: it waits, stale, as for a parent)
      // (only an automatic rerun waits so: a cell the person asked to run (a runCells target, the edited cell) runs, and
      // the staleness carries on through it to the cells it invalidates)
      const upstreamStale = [...this.graph.invalidatedBy(id)].some((p) => stale.has(p) || tainted.has(p));
      const staleInvalidator = isAuto && upstreamStale;
      if (!isAuto && upstreamStale) tainted.add(id);
      if (isAuto && !all && (budget <= 0 || autoMs + (this.times.get(id) ?? 0) > budget) && !staleInvalidator && ![...this.graph.parents(id)].some((p) => stale.has(p))) {
        stale.add(id);
        this.markStale(id, "budget");
        continue;
      }
      // waiting for an ancestor: one that raised in this run (or before, and not rerun), or has an error
      let block = blockedBy.get(id);
      if (!block) {
        for (const p of this.graph.parents(id)) {
          if (this.errors.has(p) && this.suppliesOnly(p, id)) block = { by: p, why: "error" };
          else if (!order.includes(p) && this.outcome.get(p) === "exception") block = { by: p, why: "exception" };
          else if (!order.includes(p) && this.outcome.get(p) === "stopped") block = { by: p, why: "interrupted" };
          // (a parent that did not run because of another: that one)
          else if (!order.includes(p) && this.outcome.get(p) === "cancelled" && this.cancelledBy.has(p)) block = this.cancelledBy.get(p);
          else if (stale.has(p) && !(own.has(id) && byHand.get(p) === "changed" && this.runsWithout(p, id))) {
            stale.add(id);
            this.markStale(id, "ancestor");
            block = undefined;
            break;
          }
          if (block) break;
        }
        if (!block && !stale.has(id) && staleInvalidator) {
          stale.add(id);
          this.markStale(id, "ancestor");
        }
        if (stale.has(id)) continue;
      }
      if (block) {
        cancelled.push(id);
        this.cancelDescendants(id, block, blockedBy, order);
        this.outcome.set(id, "cancelled");
        this.cancelledBy.set(id, block);
        forgetLater.push(...this.defsOf(id));
        forgetLaterCells.push(id);
        this.host.status(id, { state: "cancelled", ...block });
        continue;
      }
      const reg = this.registered.get(id);
      if (!reg) continue; // (gone meanwhile)
      // (not to be sent: remote approval said so for this action)
      if (notSent.has(id)) {
        stale.add(id);
        this.markStale(id, "approval", notSent.get(id));
        continue;
      }
      const check = this.reconnected && !this.goesOn?.ids.has(id) ? () => this.stillPlanned(id, isAuto && !all) : undefined;
      if (check && !check()) {
        stale.add(id);
        this.markStale(id, "changed");
        continue;
      }
      this.host.status(id, { state: "running" });
      const spec = this.runSpec(id)!;
      // (Run all: its first run loads every workspace module afresh, so that what it builds is Run all's from nothing)
      const explicit = !isAuto || all, evict = explicit && reload ? ["*"] : null;
      reload = false;
      const r = await this.host.execute(id, spec.code, spec.forget, spec.scoped,
        explicit ? { explicit: true, ...(evict ? { evict } : {}) } : undefined, check);
      if (this.actionSession !== this.session) return this.report(ran, [...stale], failed, cancelled);
      // not sent at all (remote approval): stale, not run, not an error; what reads it waits too
      if (r.notRun === "unstarted") {
        this.unstarted = r.note ?? "";
        stopped = true;
        stale.add(id);
        this.markStale(id, "unstarted", this.unstarted);
        continue;
      }
      if (r.notRun) {
        stale.add(id);
        this.markStale(id, r.notRun === "wait" ? "ancestor" : "approval", r.note);
        continue;
      }
      ran.push(id);
      this.stale.delete(id);
      this.redefined(id, r);
      // (what it ran against first: rememberFiles's own checks see it)
      this.noteModules(id, r.files);
      this.rememberFiles(id, r.files, order, ran, followUp);
      this.noteShown(id, r, order, ran, outFollow);
      this.times.set(id, r.ms);
      if (isAuto) autoMs += r.ms;
      if (r.stopped) {
        // Stop (interrupted): the cells reading it wait for it to run again, and
        // it is not rerun for them.  The interpreter restarted or lost: stale,
        // like every cell then, so that Run stale computes it again.
        this.outcome.set(id, "stopped");
        stopped = true;
        this.host.status(id, { state: "done", ok: false, ms: r.ms });
        if (!r.interrupted) {
          stale.add(id);
          this.markStale(id, "interrupted");
        }
        continue;
      }
      this.outcome.set(id, r.ok ? "ok" : "exception");
      this.host.status(id, { state: "done", ok: r.ok, ms: r.ms });
      if (this.refusedModules(id, r, stale)) continue;
      // (checked at once, so that what depends on a cell that isn't fresh waits)
      this.recheckModules(stale, new Set(order.slice(order.indexOf(id) + 1)));
      if (!r.ok) {
        failed.push(id);
        if (this.stopAtFailure && this.graph.invalidates(id).size) raisedOpaque.add(id);
        this.cancelDescendants(id, { by: id, why: "exception" }, blockedBy, order);
      }
    }
    if (forgetLater.length && this.actionSession === this.session) await this.forgetNames(forgetLater, forgetLaterCells);
    // readers of files written in this run (once: a writer they lead back to is not rerun)
    const more = this.refreshFollowUps(this.followUps(followUp, outFollow, followAgain, stale), stale);
    if (more.length && !stopped) {
      // (the first round: every reader; later ones: only cells not yet run in the action, so it ends: followUps)
      this.laterRound = followAgain;
      const r2 = await this.execute(new Set(), more, all ? Infinity : Math.max(0, budget - autoMs), all, true);
      return this.report([...ran, ...r2.ran], [...new Set([...stale, ...r2.stale])], [...failed, ...r2.failed], [...cancelled, ...r2.cancelled]);
    }
    this.recheckModules(stale);
    return this.report(ran, [...stale], failed, cancelled);
  }

  // The action as one wave (the host sends it, or answers null: then nothing was built, sent or charged).  Each cell
  // of `order` is an entry: its parents as the loop would see them (in the wave, or outside it: blocking it, or
  // stale), the entries a failure of it cancels (its descendants: the graph's closure, in the wave), and its code;
  // or a placeholder, never sent: gone, not approved (`notSent`), or kept from running by an ancestor outside the
  // wave (or a placeholder before it), so that only cells that may run are checked and sent.
  private async wave(order: string[], required: Set<string>, held: Set<string>, notSent: Map<string, string>, budget: number, all: boolean,
    forget: { names: string[]; cells: string[] } | null): Promise<WaveResult | null> {
    // (opaque cells' invalidation edges, which a wave's parents can't say (wait if stale, but never cancelled by a
    // failure): cell by cell)
    if (order.some((id) => this.graph.invalidatedBy(id).size)) return null;
    // (nor what `_` is from, once a cell of the wave shows no value any more, with cells left alone above it)
    if (this.leave.size && order.some((id) => this.registered.get(id)?.analysis?.outputs?.size)) return null;
    const index = new Map(order.map((id, k) => [id, k]));
    const certain = new Set<number>();
    const entries: WaveEntry[] = [];
    for (let k = 0; k < order.length; k++) {
      const id = order[k];
      const parents: WaveParent[] = [];
      let never = false;
      for (const p of this.graph.parents(id)) {
        const j = index.get(p);
        if (j !== undefined) {
          parents.push({ in: j });
          if (certain.has(j) && entries[j].place !== "gone") never = true;
          continue;
        }
        // (the loop's checks of a parent outside the action, in its order)
        let block: { by: string; why: "exception" | "error" | "interrupted" } | undefined;
        if (this.errors.has(p) && this.suppliesOnly(p, id)) block = { by: p, why: "error" };
        else if (this.outcome.get(p) === "exception") block = { by: p, why: "exception" };
        else if (this.outcome.get(p) === "stopped") block = { by: p, why: "interrupted" };
        else if (this.outcome.get(p) === "cancelled" && this.cancelledBy.has(p)) block = this.cancelledBy.get(p);
        if (block) {
          parents.push({ block });
          never = true;
        } else if (held.has(p)) {
          parents.push({ stale: true });
          never = true;
        }
      }
      const desc: number[] = [];
      for (const d of this.graph.closure([id], { inclusive: false })) {
        const j = index.get(d);
        if (j !== undefined) desc.push(j);
      }
      desc.sort((a, b) => a - b);
      if (desc.some((j) => j <= k)) return null; // (not in dependency order: cell by cell)
      const base = { cell: id, auto: !required.has(id), est: this.times.get(id) ?? 0, parents, desc, defs: this.defsOf(id) };
      const spec = this.registered.has(id) ? this.runSpec(id) : undefined;
      if (!spec) entries.push({ ...base, place: "gone" });
      else if (notSent.has(id)) entries.push({ ...base, place: "approval", note: notSent.get(id) });
      else if (never) entries.push({ ...base, place: "never" });
      else {
        entries.push({ ...base, run: spec });
        continue;
      }
      certain.add(k);
    }
    // (an unlimited budget is null: the wave goes as JSON)
    return this.host.executeWave!({ entries, policy: { budget: Number.isFinite(budget) ? budget : null, all }, forget });
  }

  // A wave's decisions and results, applied as the loop in execute applies its own, entry by entry; then, as there,
  // the readers of files it wrote (a second action: a follow-up wave, or cell by cell).
  private async afterWave(w: { decisions: WaveDecision[]; results: (ExecResult | undefined)[]; kept?: boolean }, order: string[], required: Set<string>, stale: Set<string>,
    budget: number, all: boolean, followAgain: boolean): Promise<RunReport> {
    const ran: string[] = [], failed: string[] = [], cancelled: string[] = [];
    const followUp = new Set<string>();
    // (readers of `_`, `__`, `___` whose sources moved: noteShown)
    const outFollow = new Set<string>();
    let autoMs = 0, stopped = false;
    for (let k = 0; k < order.length; k++) {
      const id = order[k];
      const isAuto = !required.has(id);
      const d = w.decisions[k] ?? ({ kind: "stale", why: "interrupted" } as const);
      if (d.kind === "gone") continue;
      if (d.kind === "stale") {
        stale.add(id);
        this.markStale(id, d.why, d.note);
        continue;
      }
      if (d.kind === "cancelled") {
        const block = { by: typeof d.by === "number" ? order[d.by] : d.by, why: d.why };
        cancelled.push(id);
        this.outcome.set(id, "cancelled");
        this.cancelledBy.set(id, block);
        this.host.status(id, { state: "cancelled", ...block });
        continue;
      }
      const r = w.results[k] ?? { ok: false, ms: 0, stopped: true };
      ran.push(id);
      this.stale.delete(id);
      this.redefined(id, r);
      // (what it ran against first: rememberFiles's own checks see it)
      this.noteModules(id, r.files);
      this.rememberFiles(id, r.files, order, ran, followUp);
      this.noteShown(id, r, order, ran, outFollow);
      this.times.set(id, r.ms);
      if (isAuto) autoMs += r.ms;
      if (r.stopped) {
        this.outcome.set(id, "stopped");
        stopped = true;
        this.host.status(id, { state: "done", ok: false, ms: r.ms });
        if (!r.interrupted) {
          stale.add(id);
          this.markStale(id, "interrupted");
        }
        continue;
      }
      this.outcome.set(id, r.ok ? "ok" : "exception");
      this.host.status(id, { state: "done", ok: r.ok, ms: r.ms });
      if (this.refusedModules(id, r, stale)) continue;
      // (checked at once, so that what depends on a cell that isn't fresh waits)
      this.recheckModules(stale, new Set(order.slice(order.indexOf(id) + 1)));
      if (!r.ok) failed.push(id);
    }
    // (the names of the entries it cancelled were deleted by the gateway at the wave's end: nothing to send, unless it
    // didn't get there)
    if (w.kept) this.owe({ names: cancelled.flatMap((id) => this.defsOf(id)), cells: cancelled });
    const more = this.refreshFollowUps(this.followUps(followUp, outFollow, followAgain, stale), stale);
    if (more.length && !stopped) {
      this.laterRound = followAgain;
      const r2 = await this.execute(new Set(), more, all ? Infinity : Math.max(0, budget - autoMs), all, true);
      return this.report([...ran, ...r2.ran], [...new Set([...stale, ...r2.stale])], [...failed, ...r2.failed], [...cancelled, ...r2.cancelled]);
    }
    this.recheckModules(stale);
    return this.report(ran, [...stale], failed, cancelled);
  }

  // An automatic run the kernel refused a workspace module (web/worker.ts's import rule): the cell is stale, kind
  // "module", until the person runs it, even if it caught the ImportError; what depends on it doesn't run on its
  // partial state (stale too, as below a stale cell), and no automatic run takes it up again.
  private refusedModules(id: string, r: ExecResult, stale: Set<string>): boolean {
    const paths = r.files?.refused;
    if (!paths?.length) return false;
    this.moduleStale.set(id, new Set(this.moduleStale.get(id)));
    stale.add(id);
    this.markStale(id, "module", `run it yourself to load ${paths.join(", ")}`);
    return true;
  }

  // Import searches stay out of the graph's writer-to-reader edges.
  private rememberFiles(id: string, io: ExecResult["files"], order: string[], ran: string[], followUp: Set<string>) {
    this.moduleStale.delete(id);
    // The cache belongs to the interpreter, even if the cell that loaded
    // a module has since been deleted. Keep only the latest snapshot.
    if (io?.moduleCache) {
      const { moduleCache, ...cell } = io;
      this.moduleCache = moduleCache;
      io = cell;
    }
    const prev = this.files.get(id);
    if (io?.reads.length || io?.writes.length || io?.imports?.length || io?.roots?.length) this.files.set(id, io);
    else this.files.delete(id);
    if (io?.reads.length || io?.writes.length || prev?.reads.length || prev?.writes.length) this.graph.setFiles(this.files);
    if (!io?.writes.length) return;
    this.modulesChanged(new Set(io.writes));
    // A reader that ran before this write read the old file: it reruns too.
    for (const f of io.writes) for (const reader of this.graph.readersOf(f)) {
      if (reader !== id && (!order.includes(reader) || ran.includes(reader)) && !this.errors.has(reader)) followUp.add(reader);
    }
  }

  // Mutation tracking: an updater in a run runs with its family, however it
  // got there (run, rerun automatically, a file, a widget): the definer of
  // what it changes, every updater of it, and what depends on them, so that
  // no change is applied twice.  So does a cell reading or deleting a name
  // that a cell deletes: the name is gone until its definer runs again.
  // Added cells are automatic ones.
  private withFamilies(required: Set<string>, optional: string[]): string[] {
    const inRun = new Set([...required, ...optional]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const id of [...inRun]) {
        const a = this.registered.get(id)?.analysis;
        const deleted = [...(a?.refs ?? []), ...(a?.deleted ?? []), ...(a?.unbinds ?? [])].filter((n) => (this.graph.deletersOf.get(n) ?? []).some((x) => !this.errors.has(x)));
        for (const n of [...(a?.mutations ?? []), ...deleted]) {
          const ds = (this.graph.definers.get(n) ?? []).filter((d) => !this.errors.has(d));
          if (ds.length !== 1) continue;
          const family = [ds[0], ...(this.graph.updatersOf.get(n) ?? [])];
          // (a cell that must run needs its family, whatever the budget)
          if (required.has(id)) for (const f of family) if (!required.has(f) && !this.errors.has(f)) { required.add(f); inRun.add(f); grew = true; }
          for (const f of this.graph.closure(family)) {
            if (!inRun.has(f) && !this.errors.has(f)) {
              inRun.add(f);
              grew = true;
            }
          }
        }
      }
    }
    return [...inRun].filter((id) => !required.has(id) && !this.errors.has(id));
  }

  // (Run stale: a follow-up would run cells its plan didn't (current ones): none run; they are stale)
  private refreshFollowUps(more: string[], stale: Set<string>): string[] {
    if (!this.refreshOnly) return more;
    for (const id of more) {
      stale.add(id);
      this.markStale(id, "ancestor");
    }
    return [];
  }

  // Whether a cell with an error is the only definer of a name `id` reads
  // (else, as a second definition, it takes nothing from it).
  private suppliesOnly(p: string, id: string): boolean {
    const refs = this.registered.get(id)?.analysis?.refs;
    // (`except E as x` defines x too: unbinds)
    for (const n of [...this.defsOf(p), ...(this.registered.get(p)?.analysis?.unbinds ?? [])]) {
      if (!refs?.has(n)) continue;
      if (!(this.graph.definers.get(n) ?? []).some((d) => d !== p && !this.errors.has(d))) return true;
    }
    return false;
  }

  private cancelDescendants(id: string, block: { by: string; why: "exception" | "error" | "interrupted" }, blockedBy: Map<string, typeof block>, order: string[]): void {
    // (only the cells depending on it: an opaque cell's invalidation edges make the cells below it rerun, not wait on it)
    for (const d of this.graph.closure([id], { inclusive: false, invalidation: false })) if (order.includes(d) && !blockedBy.has(d)) blockedBy.set(d, block);
  }

  // The cells a run's follow-up round runs: in the action's first follow-up, every reader of a file it wrote and of an
  // output name whose sources moved; in a later one, only those not yet run in the action, as a cell run again there
  // would be a loop (a writer and a reader, a value that moves its own output name): those are left stale, never
  // current with what moved.  Each round runs cells not run before it, so the rounds end.
  private actionRan = new Set<string>();
  // (whether the follow-up round execute() is called for comes after another follow-up: set just before the call)
  private laterRound = false;
  // Returns the cells to run: the readers and what depends on them (in a later round, none that already ran: those,
  // a reader's or a dependency's, are left stale, and so is everything that depends on them and doesn't run now, so
  // that nothing reading an old value looks current).
  private followUps(files: Set<string>, outs: Set<string>, followAgain: boolean, stale: Set<string>): string[] {
    const all = [...new Set([...files, ...outs])];
    const left = followAgain ? all.filter((id) => this.actionRan.has(id)) : [];
    let more = [...this.graph.closure(followAgain ? all.filter((id) => !this.actionRan.has(id)) : all)].filter((id) => !this.errors.has(id));
    if (followAgain) {
      for (const id of more) if (this.actionRan.has(id)) left.push(id);
      more = more.filter((id) => !this.actionRan.has(id));
    }
    if (left.length) {
      const run = new Set(more);
      for (const id of this.graph.closure(left)) if (!run.has(id) && !this.errors.has(id)) { stale.add(id); this.markStale(id, "ancestor"); }
    }
    return more;
  }

  // Whether the cell showed a value this time (a kernel that doesn't say: one that completed may have), in the graph's
  // facts.  A cell that starts or stops showing one moves `_`, `__`, `___` for the readers below it, its children or
  // not (a `___` two showing cells further down): every reader whose names now come from other cells and that
  // didn't run after this in the action reruns (a follow-up, as the readers of a file written).
  private noteShown(id: string, r: ExecResult, order: string[], ran: string[], followUp: Set<string>): void {
    const now = r.shown ?? (r.ok && !r.stopped);
    this.actionRan.add(id);
    this.graph.markRan(id);
    if (now === this.shown.has(id)) return;
    const before = this.graph.outputProviders();
    if (now) this.shown.add(id);
    else this.shown.delete(id);
    this.graph.setShown(this.shown);
    for (const c of this.movedReaders(before)) {
      if (c !== id && (!order.includes(c) || ran.includes(c)) && !this.errors.has(c)) followUp.add(c);
    }
  }

  // The readers of output names whose names come from other cells than in `before` (graph.outputProviders()).
  private movedReaders(before: ReadonlyMap<string, string>): string[] {
    const out: string[] = [];
    for (const [c, from] of this.graph.outputProviders()) if (before.has(c) && before.get(c) !== from) out.push(c);
    return out;
  }
}
