// whiteboard_run (om/file-tools.ts) in the page: the code of a whiteboard the person has open beside the chat whose
// agent asks, run in that board, where they see it. Nothing is opened, approved or run elsewhere for it:
//   - only this browser's boards, in the board page's own frame (pane-hosts.ts), and only while the chat is the one shown;
//   - through the board's own `run`, which passes the board's gate as any run does (web/board/capability.ts): where its
//     code may only run with the person's approval, it isn't run, and its output says so;
//   - only the code the agent read: the open board must have the file's code items as the file has them;
//   - Stop stops the board's code as the person's Stop does.
import { cleanDoc, codeOrder, type BoardDoc } from "../../board/doc";
import type { FileLocation } from "../../workspace/locations";
import { current } from "./session";
import { hosts, workspace } from "./state";
import { hostKey } from "./pane";

/** A code item as it is after a run: `state` "" when it ran and is up to date, else why not (failed, stale, …). */
export type RanItem = { id: string; page: number; state: string; output: string };
export type RanBoard = { items: RanItem[] } | { why: string };
/** What of the board's agent API (web/board/mount.ts) is used, and nothing else. */
export type BoardApi = { snapshot(): { doc: BoardDoc | null }; run(ids?: string[]): Promise<{ id: string; code: string; state: string; output: string }[]> };

/** How long the open board has to load, and to show what was just written to its file; and a tab just asked for, to be there. */
const FOLLOWS_MS = 20_000, TAB_MS = 1500;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const cellsOf = (d: BoardDoc | null) => (d ? codeOrder(d) : []);
const sameCode = (a: BoardDoc | null, b: BoardDoc) => { const f = (d: BoardDoc | null) => JSON.stringify(cellsOf(d).map((c) => [c.id, c.mode, c.code])); return !!a && f(a) === f(b); };

export async function runOpenBoard(chat: string, loc: FileLocation, path: string, text: string, ids: string[] | null, signal?: AbortSignal): Promise<RanBoard> {
  if (loc.kind !== "browser" || !workspace) return { why: "its code can be run only in a board of this browser's files" };
  const e = await workspace.stat(path).catch(() => undefined);
  const open = () => { if (current().id !== chat) return null; for (const [k, h] of hosts) if (k.startsWith(hostKey(chat, "")) && h.board && e?.ref && h.board.ref === e.ref) return h; return null; };
  // (opened a moment ago: its tab, then its page, on their way)
  for (const t0 = Date.now(); !open()?.board?.api() && !signal?.aborted && Date.now() - t0 < (open() || (current().id === chat && hosts.has(hostKey(chat, path))) ? FOLLOWS_MS : TAB_MS); ) await wait(100);
  const h = open(), api = h?.board?.api();
  if (!h || !api) return { why: "it isn't open beside this chat, where the person sees its code run: show it with open, then run it" };
  const doc = cleanDoc(JSON.parse(text)), cells = cellsOf(doc);
  if (!cells.length) return { why: "it has no code" };
  // (an item's id, as the agent knows it: on a board of pages it may be one item's on each)
  const want = ids ? cells.filter((c) => ids.includes(c.item)) : cells, none = ids?.filter((id) => !cells.some((c) => c.item === id)) ?? [];
  if (none.length) return { why: `no code in ${none.slice(0, 5).map((x) => JSON.stringify(x)).join(", ")}` };
  // (what was just written reaches the open board in a moment; what never does is the person's own, not saved yet)
  for (const t0 = Date.now(); !sameCode(api.snapshot().doc, doc); await wait(100)) {
    if (signal?.aborted) return { why: "stopped: its code wasn't run" };
    if (open() !== h) return { why: "it was closed: its code wasn't run" };
    if (Date.now() - t0 > FOLLOWS_MS) return { why: "the open board's code isn't what the file has (the person may be changing it): its code wasn't run. Read it again" };
  }
  if (signal?.aborted) return { why: "stopped: its code wasn't run" };
  let ended!: (r: RanBoard) => void;
  const over = new Promise<RanBoard>((r) => (ended = r));
  const stop = () => { h.code?.()?.stop(); ended({ why: "stopped while its code ran" }); };
  signal?.addEventListener("abort", stop, { once: true });
  // (closed meanwhile: its frame is gone, and its answer with it)
  const watch = setInterval(() => { if (![...hosts.values()].includes(h)) ended({ why: "it was closed while its code ran" }); }, 500);
  try {
    return await Promise.race([over, api.run(ids ? want.map((c) => c.id) : undefined).then((out): RanBoard => {
      const by = new Map(out.map((o) => [o.id, o]));
      return { items: want.map((c) => { const o = by.get(c.id); return { id: c.item, page: c.page + 1, state: String(o?.state ?? "not run"), output: String(o?.output ?? "") }; }) };
    })]);
  } finally { clearInterval(watch); signal?.removeEventListener("abort", stop); }
}
