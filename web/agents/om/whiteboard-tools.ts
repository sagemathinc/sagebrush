// The whiteboards' tools of an agent in the browser (board/agent-ops.ts has what each does), on the files and by the rules
// of file-tools.ts: the same places, the same leave, the same author. In the open models' chunk (chunk.ts), as only a chat
// that uses a whiteboard needs them.
//
// A change is a small step ("this item, these fields"), made in the board as it is right then: if the person or another
// agent saved it in between, the step is made again in what is there now, never a whole board written over theirs. Its
// TimeTravel has the version before and the result, with the agent's name (workspace/api.ts authored).
import { addTo, BoardToolError, changeIn, deleteFrom, mathSaid, parseBoard, readBoard, runOf, type Done, type Seen } from "../../board/agent-ops";
import { boardText, LANGUAGE_NAMES } from "../../board/doc";
import { recordInto, SCHEMA } from "../../board/history";
import type { Resolved } from "../../workspace/address";
import type { ChangeBy } from "../../workspace/locations";
import type { FileToolsDeps } from "./file-tools";
import { RESULT_MAX } from "./harness";
import { markdownProblems } from "./nb-check";
import { EditError } from "../../workspace/file-edit";

export { parseBoard };

/** What file-tools.ts gives: its own checks, so there is one set of them. */
export type FileRules = {
  d: FileToolsDeps;
  where(input: unknown): Promise<Resolved>;
  current(r: Resolved): Promise<{ bytes: Uint8Array; sha256: string; rev: string } | null>;
  mustWrite(r: Resolved): ChangeBy;
  live(signal: AbortSignal | undefined, r: Resolved): void;
  seen: Seen;
  /** the agent's own last change: that version of the file is one it knows */
  seenFile(r: Resolved, sha256: string): void;
};
// A local board can be saved at every keystroke. Make more attempts between those saves
// in about the same total wait as for a file on another computer (1.25 seconds).
const LOCAL_TRIES = 16, REMOTE_TRIES = 6;
const enc = new TextEncoder(), dec = new TextDecoder();
/** The runtimes that aren't run on a copy: they may differ there. */
const NOT_RUN = new Set(["cpython", "gnur"]);

export async function whiteboardTool(name: string, a: Record<string, unknown>, f: FileRules, signal?: AbortSignal): Promise<string> {
  const path = typeof a.path === "string" && a.path.trim() ? a.path : null;
  if (!path) throw new EditError("give path, the whiteboard's address (browser:/NAME.board.json)");
  const r = await f.where(path), changes = name !== "whiteboard_read" && name !== "whiteboard_run";
  if (!/\.board\.json$/i.test(r.path)) throw new EditError(`${r.shown} isn't a whiteboard (NAME.board.json)`);
  const by = changes ? f.mustWrite(r) : null, max = RESULT_MAX - r.shown.length - 300;
  const now = async () => {
    const c = await f.current(r);
    if (!c) throw new EditError(`${r.shown} isn't there. Make a new whiteboard with write.`);
    return { sha256: c.sha256, board: parseBoard(dec.decode(c.bytes)) };
  };
  try {
    if (name === "whiteboard_read") return `${r.shown}\n${readBoard((await now()).board, a, f.seen, max)}`;
    if (name === "whiteboard_run") return await run(r, (await now()).board, a, f, signal);
    const local = r.loc.kind === "browser";
    for (let i = 0; ; i++) {
      const { sha256, board } = await now();
      const done: Done = name === "whiteboard_add" ? addTo(board, a) : name === "whiteboard_change" ? changeIn(board, a, f.seen, max) : deleteFrom(board, a, f.seen);
      f.live(signal, r);
      const w = await r.loc.writeIfUnchanged(r.path, enc.encode(boardText(board)), sha256, by!);
      if ("missing" in w) throw new EditError(`${r.shown} was removed meanwhile. Nothing was written.`);
      if ("conflict" in w) {
        if (i + 1 >= (local ? LOCAL_TRIES : REMOTE_TRIES)) throw new EditError(`${r.shown} is being changed all the time just now. Nothing was written: try again in a moment.`);
        const wait = local ? Math.min(100, 10 * 2 ** i) : 40 * 2 ** i;
        await new Promise((ok) => setTimeout(ok, wait));
        f.live(signal, r);
        continue;
      }
      for (const k of done.wrote) f.seen.add(k);
      f.seenFile(r, w.sha256);
      f.d.wrote?.(r.shown, "edited");
      if (w.late) f.d.missed?.(r.shown, w.late);
      const gone = name === "whiteboard_delete" ? " The person can bring it back: TimeTravel has the version before." : "";
      const katex = typeof a.text === "string" && /[\\$]/.test(a.text) ? (await f.d.katex?.().catch(() => null)) ?? null : null;
      return `${done.said}${w.late ? ` Note: ${w.late}.` : ""}${gone}${mathSaid(board, a, done, (md) => markdownProblems(md, katex))}`;
    }
  } catch (e) {
    if (e instanceof BoardToolError) throw new EditError(`${r.shown}: ${e.message}.${changes ? " Nothing was changed." : ""}`);
    throw e;
  }
}
/** A code item run on a copy, as notebook_check's cells are: the same limits, the same stop, nothing kept. */
async function run(r: Resolved, board: any, a: Record<string, unknown>, f: FileRules, signal?: AbortSignal): Promise<string> {
  const { id, mode, cells } = runOf(board, a), language = LANGUAGE_NAMES[mode] ?? mode;
  if (NOT_RUN.has(mode)) return `${r.shown}: [${id}] is ${language}, which isn't run here: its code is unchecked. The person can run it on the whiteboard.`;
  const ran = f.d.runCells ? await f.d.runCells(cells, signal, mode).catch(() => null) : null;
  if (!ran) return `${r.shown}: code isn't run here, so [${id}] is unchecked.`;
  const last = ran[cells.length - 1], before = ran.slice(0, -1).filter((x) => !x.ok), text = (last?.text ?? "").trim();
  const first = before.length ? `\n(${before.length} of the ${cells.length - 1} before it failed; the first: ${(before[0].error ?? "failed").slice(0, 300)})` : "";
  const cut = RESULT_MAX - r.shown.length - first.length - 300;
  return `${r.shown}: [${id}] (${language}) was run on a copy${cells.length > 1 ? `, after the ${cells.length - 1} before it` : ""}; the whiteboard isn't changed. ${last?.ok
    ? text ? `Its output:\n${text.length > cut ? `${text.slice(0, cut)}\n(cut: ${text.length} characters)` : text}` : "It has no output."
    : `It failed: ${text ? `\n${text.slice(-cut)}` : last?.error ?? "not run"}`}${first}`;
}

/** A whiteboard's TimeTravel for an agent's change (workspace/agent-history.ts): `store` is the page's own, for that
 *  board; `mod`, the history's classes. */
export async function boardHistory(mod: any, store: any): Promise<{ keep(doc: any, meta: unknown): Promise<unknown>; close(): void }> {
  const h = new mod.PatchHistory(store, mod.createImmerDbCodec(SCHEMA));
  await h.init();
  return {
    // (the board as it is, over whatever the history has: its own, brought together from all tabs as it was opened)
    async keep(doc, meta) {
      await store.allowed?.();
      const env = recordInto(h, doc, { noVersions: true }, (_base, _head, local) => ({ records: local }), meta) as any;
      if (env === null) return null;
      const out = env?.time && !h.paused ? await store.appended(env.time) : null;
      if (!out?.kept && !out?.duplicate) throw new Error(String(out?.refused ?? "TimeTravel is paused for this whiteboard").slice(0, 200));
      return env.time;
    },
    close() { h.close(); },
  };
}
