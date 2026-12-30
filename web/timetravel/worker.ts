// Every browser's versions of one file, read off the page's own thread: its logs unpacked, checked and given to patchflow
// (web/workspace/tt-logs.ts, tt-history.ts), and the document at one version as it's asked for. And
// the lines a history's versions are sent as, where a whole document is to go with them (web/workspace/tt-sender.ts).
import { createImmerDbCodec } from "patchflow";
import { fromRecords as boardOf } from "../board/history";
import { fromRecords as notebookOf, notebookCodec } from "../notebook/history.js";
import { boardCodec } from "../workspace/tt-board";
import { envLine, historyOf, linesFor, shownMs } from "../workspace/tt-history";
import type { LogFiles } from "../workspace/tt-logs";
import { Reader } from "../workspace/tt-reader";
import { logsOf, type Listed, type Opened } from "../workspace/tt-snap";
import { recordsOf, type Codec } from "../workspace/tt-records";
import { Changed, openedOf, type Env, type Kind } from "../workspace/tt-store";
import { BACK, signOf } from "./once";

/** A version, for the list: `base`, the one it was made on, whether that is there or not (none, or several: null); `name`,
 *  its browser's. */
export type Theirs = { time: string; ms: number; meta: object | null; base: string | null; name: string;
  /** the log it is in (a browser's own) */
  log: string };
/** A history's files by name: the worker asks for those it needs (`get`), and is given them (`got`; none: they have changed). */
export type ListedOnly = { parts: Listed[]; snaps: Listed[] };
export type ToWorker = { files: LogFiles; kind: Kind } | { open: ListedOnly; kind: Kind; to?: number; first?: string; copies?: boolean } | { got: number; files: LogFiles | null; why?: string }
  /** the versions before those there are, back to that number at least */
  | { back: number }
  /** a snapshot of a history (`late`: only if some version needs more than the last one) */
  | { snap: ListedOnly; kind: Kind; late: boolean }
  | { value: string } | { signs: string[]; unsent?: boolean } | { lines: { kind: Kind; all: Env[]; fresh: Env[]; since: number | null; left: string[]; other: string[] } };
export type FromWorker = Awaited<ReturnType<typeof linesFor>> | { list: Theirs[]; whole: boolean; earlier: number; more: boolean; several: boolean; again?: boolean } | { get: string[]; n: number } | { snap: Awaited<ReturnType<Reader["snapshot"]>> } | { value: string; records: object[] | null } | { signs: [string, string][] } | { error: string; changed?: boolean };
/** How long signs are worked out for before those there are said: a version asked for meanwhile comes between. */
const SIGN_MS = 100;
/** A version's document, as the pages have it (everywhere.ts `sign`). */
const DOC: Record<Kind, (d: any) => unknown> = { notebook: notebookOf, board: boardOf, text: (d) => d.getOne({ type: "text" })?.text ?? "" };
const isRun = (e: Env | undefined) => !!(e?.meta as { journal?: unknown } | undefined)?.journal;
/** How much a history may come to, unpacked: what a host gives may be anything. */
const MOST = 256 << 20;
const CODECS: Record<Kind, Codec> = { notebook: notebookCodec as Codec, board: boardCodec, text: createImmerDbCodec({ primaryKeys: ["type"], stringCols: ["text"] }) };

/** Back until number `n` is there. (Of a snapshot's versions the last is there with it.) */
const backTo = async (r: Reader, n: number) => { while (r.more && r.earlier > n) await r.back(n + 1); };
export function serve(): void {
  // A bundle may also call serve() in its own entry. A page can run successive workers in-process in tests.
  if (typeof document === "undefined" && typeof onmessage === "function") return;
  let r: Reader | null = null, several = false, codec = CODECS.text, kind: Kind = "text", turn: Promise<unknown> = Promise.resolve(), gets = 0;
  const say = (m: FromWorker) => (postMessage as (m: unknown) => void)(m), waits = new Map<number, { ok(f: LogFiles): void; no(e: Error): void }>();
  const from = (l: ListedOnly): Opened => ({ ...l, get: (names) => (names.length ? new Promise((ok, no) => { waits.set(++gets, { ok, no }); say({ get: names, n: gets }); }) : Promise.resolve(new Map())) });
  // (what a notebook's runs left isn't among them: web/notebook/patch-history.js editTimes)
  const list = (again = false) => say({ whole: r!.whole, earlier: r!.earlier, more: r!.more, several, ...(again ? { again } : {}), list: r!.list().map(({ env: e, log }) => ({ time: e.time, ms: shownMs(e), meta: (e.meta as object) ?? null, base: r!.base(e.time), name: r!.nameOf(log), log })) });
  /** `f`, and the list again if more was read for it. */
  const maybe = async <T>(f: () => Promise<T>): Promise<T> => {
    const was = r?.earlier, more = r?.more, x = await f();
    if (r && (r.earlier !== was || r.more !== more)) {
      if (r.short) await r.settle();
      list(true);
    }
    return x;
  };
  const on = async (m: ToWorker) => {
    if ("lines" in m) { const { kind, all, fresh, since, left, other } = m.lines, c = CODECS[kind]; return say(await linesFor(historyOf(all.map(envLine), c), fresh, c, since, new Set(left), new Set(other))); }
    if ("snap" in m) return say({ snap: await (await Reader.open(from(m.snap), CODECS[m.kind], MOST)).snapshot(m.late) });
    if ("back" in m) {
      // (straight to where that one is, however far)
      if (r) await maybe(() => backTo(r!, m.back));
      return;
    }
    if ("signs" in m) {
      const out: [string, string][] = [];
      for (const t = Date.now(), l = m.signs.values(); Date.now() - t < SIGN_MS; ) {
        const n = l.next();
        if (n.done) break;
        // (one that can't be read is like no other; nor is one skipped while opening the end)
        let d: any = null; try { d = await r?.quick(n.value, m.unsent); } catch {}
        out.push([n.value, d ? signOf(DOC[kind](d)) : `? ${n.value}`]);
      }
      return say({ signs: out });
    }
    if ("value" in m) {
      const d = r && (await maybe(() => r!.value(m.value)));
      return say({ value: m.value, records: d ? recordsOf(codec, d) : null });
    }
    if ("got" in m) return;
    r?.close();
    r = null;
    codec = CODECS[(kind = m.kind)];
    const opened = "files" in m ? openedOf(m.files) : from(m.open);
    r = await Reader.open(opened, codec, MOST);
    several = r.earlier > 0 && logsOf(opened.parts).size > 1;
    if ("open" in m) {
      // Back as far as before the refresh, and far enough that no local ID can be counted in the hidden prefix.
      if (m.to !== undefined) await backTo(r, m.to);
      if (m.first && r.earlier && m.first < r.list()[0].env.time) await r.back(Infinity, m.first);
      if (m.first && m.copies && r.earlier) {
        // Include the same comparison window as once(), before showing any slider positions.
        const first = m.first, rows = r.list(), i = rows.findIndex(v => v.env.time >= first);
        const preceding = i < 0 ? rows.length : i;
        if (preceding < BACK) await backTo(r, Math.max(0, r.earlier + preceding - BACK));
      }
    }
    // (all of it is here: what is lost is known)
    if (r.short) await r.settle();
    list();
  };
  onmessage = (ev) => {
    const m = ev.data as ToWorker;
    if ("got" in m) { const w = waits.get(m.got); waits.delete(m.got); if (m.files) w?.ok(m.files); else w?.no(m.why === "changed" ? new Changed() : new Error(m.why ?? "the history's files can't be read now")); return; }
    turn = turn.then(() => on(m)).catch((e) => say({ error: String((e as Error)?.message ?? e), ...((e as Error)?.name === "Changed" ? { changed: true } : {}) }));
  };
}
