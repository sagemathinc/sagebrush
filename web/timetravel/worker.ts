// Every browser's versions of one file, read off the page's own thread: its logs unpacked, checked and given to patchflow
// (web/workspace/tt-logs.ts, tt-history.ts), and the document at one version as it's asked for. And
// the lines a history's versions are sent as, where a whole document is to go with them (web/workspace/tt-sender.ts).
import type { Session } from "patchflow";
import { createImmerDbCodec } from "patchflow";
import { fromRecords as boardOf } from "../board/history";
import { fromRecords as notebookOf, notebookCodec } from "../notebook/history.js";
import { boardCodec } from "../workspace/tt-board";
import { envLine, historyOf, linesFor, openHistory, shownMs, valueAt } from "../workspace/tt-history";
import { readLogs, type LogFiles } from "../workspace/tt-logs";
import { recordsOf, type Codec } from "../workspace/tt-records";
import { parted, type Env, type Kind } from "../workspace/tt-store";
import { signOf } from "./once";

/** A version, for the list: `base`, the one it was made on (none, or several: null); `name`, its
 *  browser's. */
export type Theirs = { time: string; ms: number; meta: object | null; base: string | null; name: string;
  /** the log it is in (a browser's own) */
  log: string };
export type ToWorker = { files: LogFiles; kind: Kind } | { value: string } | { signs: string[] } | { lines: { kind: Kind; all: Env[]; fresh: Env[]; since: number | null; left: string[] } };
export type FromWorker = Awaited<ReturnType<typeof linesFor>> | { list: Theirs[]; whole: boolean } | { value: string; records: object[] | null } | { signs: [string, string][] } | { error: string };
/** How long signs are worked out for before those there are said: a version asked for meanwhile comes between. */
const SIGN_MS = 100;
/** A version's document, as the pages have it (everywhere.ts `sign`). */
const DOC: Record<Kind, (d: any) => unknown> = { notebook: notebookOf, board: boardOf, text: (d) => d.getOne({ type: "text" })?.text ?? "" };
/** How much a history may come to, unpacked: what a host gives may be anything. */
const MOST = 256 << 20;
const CODECS: Record<Kind, Codec> = { notebook: notebookCodec as Codec, board: boardCodec, text: createImmerDbCodec({ primaryKeys: ["type"], stringCols: ["text"] }) };

export function serve(): void {
  let s: Session | null = null, codec = CODECS.text, kind: Kind = "text", turn: Promise<unknown> = Promise.resolve();
  const say = (m: FromWorker) => (postMessage as (m: unknown) => void)(m);
  const on = async (m: ToWorker) => {
    if ("lines" in m) { const { kind, all, fresh, since, left } = m.lines, c = CODECS[kind]; return say(await linesFor(historyOf(all.map(envLine), c), fresh, c, since, new Set(left))); }
    if ("signs" in m) {
      const out: [string, string][] = [];
      for (const t = Date.now(), l = m.signs.values(); Date.now() - t < SIGN_MS; ) {
        const n = l.next();
        if (n.done) break;
        // (one that can't be read is like no other)
        let d: any = null; try { d = s && valueAt(s, [n.value]); } catch {}
        out.push([n.value, d ? signOf(DOC[kind](d)) : `? ${n.value}`]);
      }
      return say({ signs: out });
    }
    if ("value" in m) {
      const d = s && valueAt(s, [m.value]);
      return say({ value: m.value, records: d ? recordsOf(codec, d) : null });
    }
    const r = await readLogs(m.files, { unpacked: MOST }), { versions, who } = parted(r), h = historyOf(versions, (codec = CODECS[(kind = m.kind)]));
    s?.close();
    s = await openHistory(h, codec);
    // (what a notebook's runs left isn't a version: web/notebook/patch-history.js editTimes)
    const list = h.envs.filter((e) => !(e.meta as { journal?: unknown } | undefined)?.journal);
    say({ whole: !r.damaged.length && !r.unread.length && !h.aside.length, list: list.map((e) => ({ time: e.time, ms: shownMs(e), meta: (e.meta as object) ?? null, base: e.parents?.length === 1 ? e.parents[0] : null, name: who.get(r.from.get(`e ${e.time}`) ?? "") ?? "", log: r.from.get(`e ${e.time}`) ?? "" })) });
  };
  onmessage = (ev) => { turn = turn.then(() => on(ev.data as ToWorker)).catch((e) => say({ error: String((e as Error)?.message ?? e) })); };
}
