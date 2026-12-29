// The whiteboards' tools of an agent in the browser (board/agent-ops.ts has what each does), on the files and by the rules
// of file-tools.ts: the same places, the same leave, the same author. Loaded only for a whiteboard operation.
//
// A change is a small step ("this item, these fields"), made in the board as it is right then: if the person or another
// agent saved it in between, the step is made again in what is there now, never a whole board written over theirs. Its
// TimeTravel has the version before and the result, with the agent's name (workspace/api.ts authored).
import { addTo, BoardToolError, changeIn, deleteFrom, ownMath, parseBoard, readBoard, remember, runOf, textOf, type Done, type Seen } from "../../board/agent-ops";
import { lookAtBoard, lookAtStep } from "../../board/agent-check";
import { roundedNumber } from "../../board/numbers";
import { formatError, isBoard, LANGUAGE_NAMES } from "../../board/doc";
import type { Resolved } from "../../workspace/address";
import type { ChangeBy } from "../../workspace/locations";
import type { FileToolsDeps } from "./file-tools";
import { PAGE_READ_MAX } from "./read-format";
import { RESULT_MAX } from "./harness";
import type { EditError } from "../../workspace/file-edit";

export { lookAtBoard, parseBoard, roundedNumber };
// (for file-tools.ts notebook_check, which reads formulas by the same reader)
export { markdownLines } from "./nb-check";
export function opensAsBoard(text: string) {
  // (past a byte order mark, as the page opens a file)
  try { const d = JSON.parse(text.replace(/^\ufeff/, "")); return isBoard(d) && !formatError(d); } catch { return false; }
}

// The file tools share a set only within a chat and model. Keep the last
// read of each item with that set, separately for each location and path.
const reads = new WeakMap<Set<string>, Map<string, Seen>>();

/** What file-tools.ts gives: its own checks, so there is one set of them. */
export type FileRules = {
  d: FileToolsDeps;
  // Use the caller's class across bundles so it recognizes a full answer to a refused edit.
  EditError: typeof EditError;
  where(input: unknown): Promise<Resolved>;
  current(r: Resolved): Promise<{ bytes: Uint8Array; sha256: string; rev: string } | null>;
  mustWrite(r: Resolved): ChangeBy;
  live(signal: AbortSignal | undefined, r: Resolved): void;
  seen: Set<string>;
  /** the agent's own last change: that version of the file is one it knows */
  seenFile(r: Resolved, sha256: string): void;
};
// A local board can be saved at every keystroke. Make more attempts between those saves
// in about the same total wait as for a file on another computer (1.25 seconds).
const LOCAL_TRIES = 16, REMOTE_TRIES = 6;
const enc = new TextEncoder(), dec = new TextDecoder("utf-8", { fatal: true });
/** The runtimes that aren't run on a copy: they may differ there. */
const NOT_RUN = new Set(["cpython", "gnur"]);

export async function whiteboardTool(name: string, a: Record<string, unknown>, f: FileRules, signal?: AbortSignal): Promise<string> {
  const { EditError } = f;
  const path = typeof a.path === "string" && a.path.trim() ? a.path : null;
  if (!path) throw new EditError("give path, the whiteboard's address (browser:/NAME.board.json)");
  const r = await f.where(path), changes = name !== "whiteboard_read" && name !== "whiteboard_run";
  if (!/\.board\.json$/i.test(r.path)) throw new EditError(`${r.shown} isn't a whiteboard (NAME.board.json)`);
  const by = changes ? f.mustWrite(r) : null, max = RESULT_MAX - r.shown.length - 300;
  let files = reads.get(f.seen);
  if (!files) reads.set(f.seen, files = new Map());
  const file = JSON.stringify([r.loc.id, r.path]);
  let seen = files.get(file);
  if (!seen) files.set(file, seen = new Map());
  const now = async () => {
    const c = await f.current(r);
    if (!c) throw new EditError(`${r.shown} isn't there. Make a new whiteboard with write.`);
    let text: string;
    // (a byte that isn't UTF-8 would be written back as another)
    try { text = dec.decode(c.bytes); } catch { throw new BoardToolError("it isn't a whiteboard as it is now (it isn't UTF-8 text)"); }
    return { sha256: c.sha256, text, board: parseBoard(text) };
  };
  try {
    if (name === "whiteboard_read") return `${r.shown}\n${readBoard((await now()).board, a, seen, max)}`;
    if (name === "whiteboard_run") return await run(r, (await now()).board, a, f, signal);
    const local = r.loc.kind === "browser";
    for (let i = 0; ; i++) {
      const { sha256, text, board } = await now();
      const done: Done = name === "whiteboard_add" ? addTo(board, a) : name === "whiteboard_change" ? changeIn(board, a, seen, max) : deleteFrom(board, a, seen, max);
      f.live(signal, r);
      const bytes = enc.encode(textOf(board));
      if (bytes.length > PAGE_READ_MAX) throw new BoardToolError("that would make this whiteboard too big to read here");
      const w = await r.loc.writeIfUnchanged(r.path, bytes, sha256, by!);
      if ("missing" in w) throw new EditError(`${r.shown} was removed meanwhile. Nothing was written.`);
      if ("conflict" in w) {
        // An arrow id contains its ordinal. After a save it may refer to its neighbour.
        if (done.targetsArrow) throw new EditError("The whiteboard changed. Read its arrows again before editing them.");
        if (i + 1 >= (local ? LOCAL_TRIES : REMOTE_TRIES)) throw new EditError(`${r.shown} is being changed all the time just now. Nothing was written: try again in a moment.`);
        const wait = local ? Math.min(100, 10 * 2 ** i) : 40 * 2 ** i;
        await new Promise((ok) => setTimeout(ok, wait));
        f.live(signal, r);
        continue;
      }
      for (const k of done.wrote) remember(seen, k);
      f.seenFile(r, w.sha256);
      f.d.wrote?.(r.shown, "edited");
      if (w.late) f.d.missed?.(r.shown, w.late);
      const gone = name === "whiteboard_delete" ? " The person can bring it back: TimeTravel has the version before." : "";
      const math = ownMath(board, done.own), katex = math ? (await f.d.katex?.().catch(() => null)) ?? null : null;
      // (written already: a look that fails says nothing, and is no failure of the change)
      let look = "";
      try { look = lookAtStep(dec.decode(bytes), text, katex, done.own); } catch (e) { console.warn("board: the look at an agent's change failed:", e); }
      return `${done.said}${w.late ? ` Note: ${w.late}.` : ""}${gone}${look}${math && !katex ? " (Its formulas weren't typeset to check them: KaTeX couldn't be loaded.)" : ""}`;
    }
  } catch (e) {
    if (e instanceof BoardToolError) throw new EditError(`${r.shown}: ${e.message}.${changes ? " Nothing was changed." : ""}`);
    throw e;
  }
}
/** A code item run on a copy, as notebook_check's cells are: the same limits, the same stop, nothing kept. */
async function run(r: Resolved, board: any, a: Record<string, unknown>, f: FileRules, signal?: AbortSignal): Promise<string> {
  const { id, mode, cells, keys, seed } = runOf(board, a), language = LANGUAGE_NAMES[mode] ?? mode;
  if (NOT_RUN.has(mode)) return `${r.shown}: [${id}] is ${language}, which isn't run here: its code is unchecked. The person can run it on the whiteboard.`;
  const ran = f.d.runCells ? await f.d.runCells(cells, signal, mode, { keys, seed }).catch(() => null) : null;
  if (!ran) return `${r.shown}: code isn't run here, so [${id}] is unchecked.`;
  const last = ran[cells.length - 1], before = ran.slice(0, -1).filter((x) => !x.ok), text = (last?.text ?? "").trim();
  const first = before.length ? `\n(${before.length} of the ${cells.length - 1} before it failed; the first: ${(before[0].error ?? "failed").slice(0, 300)})` : "";
  const cut = RESULT_MAX - r.shown.length - first.length - 300;
  return `${r.shown}: [${id}] (${language}) was run on a copy${cells.length > 1 ? `, after the ${cells.length - 1} before it` : ""}; the whiteboard isn't changed. ${last?.ok
    ? text ? `Its output:\n${text.length > cut ? `${text.slice(0, cut)}\n(cut: ${text.length} characters)` : text}` : "It has no output."
    : `It failed: ${text ? `\n${text.slice(-cut)}` : last?.error ?? "not run"}`}${first}`;
}
