// In which order a chat's artifacts are listed: the newest first, by when each was written last or last opened beside the
// chat, whichever is later. The tabs keep their own order (thread.artifacts). When the person opened which is kept in this
// browser, one record a chat, each file by a hash of its id: no name or path is in it.
import { sha256Hex } from "../../../src/runtime/sha256";
import type { Artifact, Thread, Turn } from "../../workspace/agent-chat/events";
import { ART_MARKS, ART_OPENED } from "../../workspace/hostlink/sign-out";
import { hooks } from "./hooks";

/** how many of a chat's are kept, those opened last */
const KEPT = 300;
const hashes = new Map<string, string>();
const keyOf = (id: string) => { let k = hashes.get(id); if (!k) hashes.set(id, (k = sha256Hex(new TextEncoder().encode(id)).slice(0, 16))); return k; };
const isTime = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;

function openings(chat: string): Record<string, number> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(ART_OPENED + chat) ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter((x): x is [string, number] => isTime(x[1]))) : {};
  } catch { return {}; }
}
hooks.fileOpened.push((t, id) => {
  const l = Object.entries({ ...openings(t.id), [keyOf(id)]: Date.now() }).sort((a, b) => b[1] - a[1]).slice(0, KEPT);
  // (no room: the order is then that of what was written)
  try { localStorage.setItem(ART_OPENED + t.id, JSON.stringify(Object.fromEntries(l))); } catch {}
});
/** What is kept of a chat's files, when each was opened and its marks (art-marks.ts). The chat is gone; with `to`, it has another id (a new one, which its host named). */
export function moveOpened(chat: string, to?: string) {
  for (const kind of [ART_OPENED, ART_MARKS]) try {
    const raw = localStorage.getItem(kind + chat);
    if (raw === null) continue;
    localStorage.removeItem(kind + chat);
    if (to !== undefined) localStorage.setItem(kind + to, raw);
  } catch {}
}

/** The chat's artifacts among `l`, the newest first, each with its time (0: none is known; those are last, the one added last first). */
export function newestFirst(t: Thread, l: readonly Artifact[] = t.artifacts): { a: Artifact; at: number }[] {
  const opened = openings(t.id), turns = new Map(t.entries.filter((e): e is Turn => e.kind === "turn").map((e) => [e.turn_id, e.finished ?? e.started]));
  // (one kept from before artifacts had a time: its turn's)
  const written = (a: Artifact) => (isTime(a.at) ? a.at : a.turn_id ? turns.get(a.turn_id) ?? 0 : 0);
  return l.map((a, i) => ({ a, i, at: Math.max(written(a), opened[keyOf(a.id)] ?? 0) })).sort((x, y) => y.at - x.at || y.i - x.i).map(({ a, at }) => ({ a, at }));
}
