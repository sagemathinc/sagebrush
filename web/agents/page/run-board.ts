// whiteboard_run (om/file-tools.ts) in the page: the code of a whiteboard the person has open beside the chat whose
// agent asks, run in that board, where they see it. Nothing is opened, approved or run elsewhere for it:
//   - only this browser's boards, in the board page's own frame (pane-hosts.ts), only while the chat is the one shown and
//     the board is what's shown beside it;
//   - the board itself decides right before its code is given (web/board/mount.ts runFor): not while the person looks at
//     its earlier versions or is changing its code, nor where its code waits for their approval (web/board/capability.ts);
//   - only the code the agent read, and only if the chat may still change the file then (`may`);
//   - Stop stops the board's code as the person's Stop does, and nothing asked for before it runs after it.
import { cleanDoc, codeOrder, type BoardDoc, type BoardMode } from "../../board/doc";
import type { FileLocation } from "../../workspace/locations";
import { current } from "./session";
import { hosts, workspace } from "./state";
import { hostKey, shownHost, type Host } from "./pane";

/** A code item as it is after a run: `state` "" when it ran and is up to date, else why not (failed, stale, …). */
export type RanItem = { id: string; page: number; state: string; output: string };
export type RanBoard = { items: RanItem[] } | { why: string };
/** What of the board (web/board/mount.ts) is used, and nothing else. */
export type BoardApi = {
  doc(): BoardDoc | null;
  runFor(want: { id: string; mode: BoardMode; code: string }[], ids: string[] | null, may: () => string | null): Promise<{ why: string } | { ran: string[]; items: { id: string; state: string; output: string }[] }>;
};

/** How long the open board has to load, and to show what was just written to its file; and a tab just asked for, to be there. */
const FOLLOWS_MS = 20_000, TAB_MS = 1500;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const cellsOf = (d: BoardDoc | null) => (d ? codeOrder(d) : []);
const sameCode = (a: BoardDoc | null, b: BoardDoc) => { const f = (d: BoardDoc | null) => JSON.stringify(cellsOf(d).map((c) => [c.id, c.mode, c.code])); return !!a && f(a) === f(b); };
const STOPPED = "stopped: its code wasn't run", AWAY = "it is no longer shown beside this chat: its code wasn't run";
/** Whether the person has it before them: the tab shown of the pane, and the pane there (a phone shows one or the other). */
const shown = (h: Host) => shownHost() === h && h.el.getClientRects().length > 0;

/** `may`: why the agent may not run it now (the chat's permission for the file), or null. */
export async function runOpenBoard(chat: string, loc: FileLocation, path: string, text: string, ids: string[] | null, may: () => string | null, signal?: AbortSignal): Promise<RanBoard> {
  if (loc.kind !== "browser" || !workspace) return { why: "its code can be run only in a board of this browser's files" };
  const e = await workspace.stat(path).catch(() => undefined);
  const open = () => { if (current().id !== chat) return null; for (const [k, h] of hosts) if (k.startsWith(hostKey(chat, "")) && h.board && e?.ref && h.board.ref === e.ref) return shown(h) ? h : null; return null; };
  // (opened a moment ago: its tab, then its page, on their way)
  for (const t0 = Date.now(); !open()?.board?.api() && !signal?.aborted && Date.now() - t0 < (open() || (current().id === chat && hosts.has(hostKey(chat, path))) ? FOLLOWS_MS : TAB_MS); ) await wait(100);
  const h = open(), api = h?.board?.api();
  if (!h || !api) return { why: "it isn't open beside this chat, where the person sees its code run: show it with open, then run it" };
  const doc = cleanDoc(JSON.parse(text.replace(/^\ufeff/, ""))), cells = cellsOf(doc);
  if (!cells.length) return { why: "it has no code" };
  // (an item's id, as the agent knows it: on a board of pages it may be one item's on each)
  const want = ids ? cells.filter((c) => ids.includes(c.item)) : cells, none = ids?.filter((id) => !cells.some((c) => c.item === id)) ?? [];
  if (none.length) return { why: `no code in ${none.slice(0, 5).map((x) => JSON.stringify(x)).join(", ")}` };
  const not = () => (signal?.aborted ? STOPPED : open() !== h ? AWAY : may());
  let ended!: (r: RanBoard) => void, given = false, settled = false;
  const over = new Promise<RanBoard>((r) => (ended = r));
  const stop = () => {
    h.code?.()?.stop();
    // (this run's code on its way to the interpreter as Stop was pressed: stopped as it begins; never a run after it)
    if (given) for (const ms of [500, 1500]) setTimeout(() => { if (!settled && h.code?.()?.state === "running") h.code()?.stop(); }, ms);
    ended({ why: given ? "stopped while its code ran" : STOPPED });
  };
  signal?.addEventListener("abort", stop, { once: true });
  // (closed meanwhile: its frame is gone, and its answer with it)
  const watch = setInterval(() => { if (![...hosts.values()].includes(h)) ended({ why: given ? "it was closed while its code ran" : "it was closed: its code wasn't run" }); }, 500);
  try {
    // (what was just written reaches the open board in a moment; what never does is the person's own, not saved yet)
    for (const t0 = Date.now(); !sameCode(api.doc(), doc); await wait(100)) {
      const why = not();
      if (why) return { why };
      if (Date.now() - t0 > FOLLOWS_MS) return { why: "the open board's code isn't what the file has (the person may be changing it): its code wasn't run. Read it again" };
    }
    if (signal?.aborted) return { why: STOPPED };
    return await Promise.race([over, api.runFor(cells.map(({ id, mode, code }) => ({ id, mode, code })), ids ? want.map((c) => c.id) : null, () => { const why = not(); given = !why; return why; }).finally(() => { settled = true; }).then((out): RanBoard => {
      if ("why" in out) return out;
      // (those asked for, and what ran with them)
      const by = new Map(out.items.map((o) => [o.id, o])), ran = new Set(out.ran), asked = new Set(want);
      return { items: cells.filter((c) => asked.has(c) || ran.has(c.id)).map((c) => {
        const o = by.get(c.id), of = { id: c.item, page: c.page + 1 };
        if (!o) return { ...of, state: ran.has(c.id) ? "ran, its result not known" : "not run", output: "(it was changed or taken off the board meanwhile)" };
        return { ...of, state: ran.has(c.id) ? String(o.state) : o.state || "not run", output: String(o.output) };
      }) };
    })]);
  } finally { clearInterval(watch); signal?.removeEventListener("abort", stop); }
}
