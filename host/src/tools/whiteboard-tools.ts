// The whiteboard tools of this host's agents: the five an agent in the browser has, by the same names, told the same way
// (web/agents/om/whiteboard-specs.ts) and by the same code (web/board/agent-ops.ts): a whiteboard (.board.json) read as
// text with its items' ids; one item added, changed or deleted by its id; a code item run on a copy.
//   - A step is made in the whiteboard as it is right then, over that version of the file only (its etag). Saved by the
//     person or another agent in between, an uncommitted step can be tried again against the new version.
//   - A text is changed or deleted only by a conversation that was shown it as it is now (agent-ops.ts `Seen`).
//   - TimeTravel is the browsers' own (each keeps what it shows), and none may have this file open. So before a step takes
//     away something the conversation didn't write itself, the whiteboard as it was goes to this host's Trash, where the
//     person can restore it beside the other: once, for all that's in it, not once a step.
//   - A code item runs in the sagebrush program, as notebook_check's cells do (check-tools.ts): the same limits, the same
//     stop, and not here for an agent that's held back. It runs in a folder of its own, removed after.
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { addTo, BoardToolError, changeIn, contentsOf, deleteFrom, ownText, parseBoard, readBoard, remember, runOf, type Seen, type Args, type Done } from "../../../web/board/agent-ops.ts";
import { boardText, formatError, isBoard, LANGUAGE_NAMES } from "../../../web/board/doc.ts";
import { lookAtBoard, lookAtStep } from "../../../web/board/agent-check.ts";
import { BOARD_FORM, WHITEBOARD_TOOLS } from "../../../web/agents/om/whiteboard-specs.ts";
import { EditError } from "../files/edit.ts";
import { FsError, type Place } from "../files/place.ts";
import type { registerFileTools } from "./file-tools.ts";
import type { CheckTools } from "./check-tools.ts";
import type { ToolTable } from "./table.ts";

export { WHITEBOARD_TOOLS };
/** A whiteboard's file at most; an answer to Claude Code or Codex; how often a step is made again in a board that others keep
 *  saving; a code item's seconds; what's remembered of one conversation (forgotten, a text is shown again before it's changed). */
const FILE_MAX = 16 << 20, ANSWER = 40_000, TRIES = 6, ITEM_S = 60, SEEN_MAX = 200_000;
/** The runtimes that aren't run on a copy, as in the browser: they may differ there. */
const NOT_RUN = new Set(["cpython", "gnur"]);
export const isBoardFile = (p: string) => /\.board\.json$/i.test(p);
const short = (s: string) => createHash("sha256").update(s).digest("base64").slice(0, 16);

/** Why a file tool doesn't write `next` to this file (null: a part of it changed), or null. `now`: what's there. A whiteboard
 *  has tools of its own, and one that wouldn't open isn't made; one that doesn't open now can be repaired as text. */
export function notByWrite(abs: string, addr: string, now: Uint8Array | string | null, next: string | null): string | null {
  if (!isBoardFile(abs)) return null;
  const opens = (t: string) => { try { return !!parseBoard(t); } catch { return false; } };
  // A valid board with an unrepresentable number is still a board, not a damaged file.
  if (now !== null) {
    let d: any;
    try { d = JSON.parse((typeof now === "string" ? now : Buffer.from(now).toString("utf8")).replace(/^\uFEFF/, "")); } catch {}
    if (isBoard(d) && !formatError(d)) return `${addr} is a whiteboard, and it's there already: change it with whiteboard_read, whiteboard_add, whiteboard_change and whiteboard_delete, item by item. Nothing was written.`;
  }
  return next === null || opens(next.replace(/^\uFEFF/, "")) ? null : `${addr} wouldn't open as a whiteboard. Nothing was written. The smallest one: ${BOARD_FORM}`;
}

/** What an agent is told of a whiteboard it wrote as text, "" for another file and where nothing is
 *  wrong: the page's own words for it (web/board/agent-check.ts), its formulas not typeset here. */
export function lookOf(abs: string, text: string): string {
  if (!isBoardFile(abs)) return "";
  try { return lookAtBoard(text, null).told; } catch { return ""; }
}

/** Before a repair even the ids can be ambiguous. Preserve the file byte for byte. */
export function keepBoard(place: Place, abs: string, data: Uint8Array) {
  return place.keep(abs, `${basename(abs).replace(/\.board\.json$/i, "")} (before an agent's change).board.json`, data);
}

export class HostWhiteboards {
  // Per conversation and resolved file. A backup is identified by its Trash
  // entry, separately from what the model saw. False means the conversation wrote it all.
  private chats = new Map<string, Map<string, { seen: Seen; safe: Map<string, string | false> }>>();
  constructor(private o: {
    place: Place;
    /** the sagebrush program run for a conversation (check-tools.ts); null: not yet, or none */
    run: () => Pick<CheckTools, "run" | "ended"> | null;
    /** whether the conversation's agent is held back */
    held: (chat: string) => boolean;
    editStillLive?: (chat: string) => () => boolean;
  }) {}
  /** An open model's file tools have checked the replacement. Commit over
   * the version they checked, only after the original is recoverable. */
  repair(abs: string, data: Uint8Array, etag: string, next: string) {
    keepBoard(this.o.place, abs, data);
    const w = this.o.place.write(abs, Buffer.from(next), { etag });
    if ("conflict" in w) throw new EditError(`${abs} changed meanwhile: read it again`);
  }

  /** What it read may be gone from the agent's context: it's shown again before it's changed. */
  compacted(chat: string) { this.forget(chat); }
  /** The conversation is gone. */
  forget(chat: string) { this.chats.delete(chat); }
  /** Invalidate any retry still waiting for this turn, keeping its reads for the next one. */
  stop(chat: string) {
    const files = this.chats.get(chat);
    if (files) this.chats.set(chat, new Map(files));
    this.o.run()?.ended(chat);
  }

  private read(abs: string, addr: string) {
    const st = this.o.place.stat(abs);
    if ((st.target ?? st.kind) !== "file") throw new FsError(`${addr} isn't a file`);
    const rd = this.o.place.read(abs, 0, FILE_MAX);
    if (rd.more) throw new FsError(`${addr} is too big for this`, "too_large");
    let text: string;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(rd.data); } catch { throw new BoardToolError("it isn't a whiteboard as it is now (it isn't UTF-8 text)"); }
    return { board: parseBoard(text), text, etag: rd.etag, data: rd.data };
  }

  /** One tool's call, on a file the caller found may be reached. `max`: the answer's characters. */
  async call(name: string, chat: string, a: Args, at: { abs: string; addr: string }, max = ANSWER, signal?: AbortSignal): Promise<string> {
    const { abs, addr } = at, changes = name === "whiteboard_add" || name === "whiteboard_change" || name === "whiteboard_delete";
    if (!isBoardFile(abs)) throw new FsError(`${addr} isn't a whiteboard (NAME.board.json)`);
    let files = this.chats.get(chat);
    if (!files) this.chats.set(chat, files = new Map());
    let mine = files.get(abs);
    if (!mine || mine.seen.size > SEEN_MAX || mine.safe.size > SEEN_MAX) files.set(abs, mine = { seen: new Map(), safe: new Map() });
    const { seen, safe } = mine, room = max - addr.length - 400;
    const stillHere = changes && this.o.editStillLive?.(chat);
    const live = () => {
      if (signal?.aborted || this.chats.get(chat) !== files || (stillHere && !stillHere())) throw new EditError("Stopped before the whiteboard was changed.");
    };
    live();
    try {
      if (name === "whiteboard_read") return `${addr}\n${readBoard(this.read(abs, addr).board, a, seen, room)}`;
      if (name === "whiteboard_run") return await this.runItem(chat, a, at, room);
      if (!changes) throw new FsError(`there's no ${name}`);
      for (let i = 0; ; i++) {
        live();
        const { board, text, etag, data } = this.read(abs, addr), before = contentsOf(board).map(short);
        const done: Done = name === "whiteboard_add" ? addTo(board, a) : name === "whiteboard_change" ? changeIn(board, a, seen, room) : deleteFrom(board, a, seen, room);
        const bytes = Buffer.from(boardText(board), "utf8");
        if (bytes.length > FILE_MAX) throw new BoardToolError("that would make this whiteboard too big to read here");
        const after = new Set(contentsOf(board).map(short)), was = new Set(before);
        const lost = before.filter((x) => !after.has(x));
        const checked = new Set<string>();
        const covered = (x: string) => {
          const id = safe.get(x);
          if (id === false) return true;
          if (!id) return false;
          if (!checked.has(id)) {
            const dir = this.o.place.trashDir;
            if (!existsSync(join(dir, id)) || !existsSync(join(dir, ".meta", id + ".json"))) return false;
            checked.add(id);
          }
          return true;
        };
        if (!lost.every(covered)) {
          const copy = keepBoard(this.o.place, abs, data);
          for (const x of before) if (safe.get(x) !== false) safe.set(x, copy.id);
        }
        live();
        const w = this.o.place.write(abs, bytes, { etag });
        if ("conflict" in w) {
          // Another writer may already have saved our addition or deletion.
          // A second application could add twice or take the next parallel arrow.
          if (w.placed) throw new EditError(`${addr} was saved again as the change went in. It may already include the change. Read it before doing anything else.`);
          if (w.etag === null) throw new EditError(`${addr} was removed meanwhile. Nothing was written.`);
          // An arrow id contains its ordinal. After a save it may refer to its neighbour.
          if (done.targetsArrow) throw new EditError("The whiteboard changed. Read its arrows again before editing them.");
          if (i + 1 >= TRIES) throw new EditError(`${addr} is being changed all the time just now. Nothing was written: try again in a moment.`);
          await new Promise((ok) => setTimeout(ok, 40 * 2 ** i));
          continue;
        }
        const backed = lost.some((x) => safe.get(x));
        // A change replaces one item, arrow or title. What remains of the
        // person's work (say, the caption beside new code) still depends on
        // the same copy. Carry that requirement only through a saved edit.
        // Never do this for a deletion: it can renumber surviving arrows.
        if (name !== "whiteboard_delete" && lost.length <= 1) {
          const cover = lost.length ? safe.get(lost[0]) : false;
          if (cover !== undefined) for (const x of after) if (!was.has(x)) safe.set(x, cover);
        }
        for (const x of lost) safe.delete(x);
        for (const k of done.wrote) remember(seen, k);
        const back = name === "whiteboard_delete" && backed ? " The person can recover their work because the Trash in Files has the whiteboard as it was before your edits." : "";
        // (written already: a look that fails says nothing, and is no failure of the change)
        let look = "";
        try { look = lookAtStep(bytes.toString("utf8"), text, null, ownText(a, done)); } catch {}
        return `${done.said}${back}${look}`;
      }
    } catch (e) {
      if (e instanceof BoardToolError) throw new EditError(`${addr}: ${e.message}.${changes ? " Nothing was changed." : ""}`);
      if (e instanceof FsError && e.reason === "not_found") throw new FsError(`${addr} isn't there. Make a new whiteboard with write, as ${BOARD_FORM}`, "not_found");
      throw e;
    }
  }

  private async runItem(chat: string, a: Args, { abs, addr }: { abs: string; addr: string }, room: number): Promise<string> {
    const { id, mode, cells, keys, seed } = runOf(this.read(abs, addr).board, a), language = LANGUAGE_NAMES[mode] ?? mode;
    if (NOT_RUN.has(mode)) return `${addr}: [${id}] is ${language}, which isn't run here: its code is unchecked. The person can run it on the whiteboard.`;
    if (this.o.held(chat)) throw new FsError(`the person holds back what you may do here, so run it yourself: sagebrush board run '${abs.replaceAll("'", "'\\''")}' --json --timeout ${ITEM_S}`);
    const run = this.o.run();
    if (!run) throw new FsError("code isn't run on this host just now");
    const tmp = mkdtempSync(join(tmpdir(), "sb-whiteboard-run-"));
    try {
      const file = join(tmp, "run.board.json"), items = cells.map((code, i) => ({ id: keys[i], code }));
      writeFileSync(file, boardText({ format: "sagebrush-board", version: 1, mode, seed, nodes: items, edges: [] } as any), { mode: 0o600 });
      const r = await run.run(chat, ["board", "run", file, "--json", "--timeout", String(ITEM_S)], tmp, tmp);
      let j: any = null;
      try { j = JSON.parse(r.out); } catch {}
      const list: any[] = Array.isArray(j?.items) ? j.items : [], last = list.find((x) => x?.id === keys.at(-1));
      if (!last) throw new FsError(`the run didn't finish${r.late ? " in time" : ""}: ${(r.err || r.out).trim().split("\n").slice(-3).join(" ").slice(0, 400)}`);
      const said = (x: any) => String(x?.error ?? x?.status ?? "failed").trim(), before = list.filter((x) => x !== last && x?.status !== "ok");
      const shown = (o: any) => (typeof o?.text === "string" ? o.text : `(${String(o?.figure?.title ?? o?.type ?? "an output")})`);
      const text = [String(last.stdout ?? "").trimEnd(), ...(Array.isArray(last.outputs) ? last.outputs.map(shown) : []), String(last.stderr ?? "").trimEnd()].filter(Boolean).join("\n");
      const cut = (s: string) => (s.length > room ? `${s.slice(0, room)}\n(cut: ${s.length} characters)` : s);
      return `${addr}: [${id}] (${language}) was run on a copy${cells.length > 1 ? `, after the ${cells.length - 1} before it` : ""}; the whiteboard isn't changed. ${
        last.status === "ok" ? (text ? `Its output:\n${cut(text)}` : "It has no output.") : `It failed: ${last.status === "failed" || last.status === "error" ? "" : `${last.status}: `}${said(last).slice(-room)}`}${
        before.length ? `\n(${before.length} of the ${cells.length - 1} before it failed; the first: ${said(before[0]).split("\n").at(-1)!.slice(0, 300)})` : ""}`;
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  }
}

/** The five, for the agents that name files by address (Claude Code, Codex); an open model's are in agents/openmodel/tools.ts,
 *  by its own rule for what it may reach. */
export function registerWhiteboardTools(t: ToolTable, boards: HostWhiteboards, files: ReturnType<typeof registerFileTools>) {
  for (const w of WHITEBOARD_TOOLS) t.register({
    name: w.name, description: w.doc,
    inputSchema: { type: "object", properties: { ...w.args, path: { type: "string", description: "an address: <host>:~/path (under the home folder) or <host>:/path" } }, required: w.required, additionalProperties: false },
    handler: files.answer((a, chat) => boards.call(w.name, chat, a, files.resolve(a.path))),
  });
}
