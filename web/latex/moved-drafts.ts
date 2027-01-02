// What was typed in a .tex of a place that knows its files by name (a computer, My files) and isn't in the file yet, when the
// file, or a folder it's in, is renamed or moved in Files: its drafts (drafts.ts) are found by an id made of that name, so they
// go along to the id of the new one. One of an editor that is open still stays that editor's.
import { signedInHere } from "../workspace/signed-in";
import { sha256Hex } from "../workspace/sha256-hex";
import { browserDrafts, DRAFT_OPEN, draftsHere } from "./drafts";

type At = { place: string; path: string };
/** The id by which a place's .tex finds its drafts: the same each time the file of this name is opened, for this account. */
export const docOf = async (place: string, path: string, who = signedInHere()) => (await sha256Hex(new TextEncoder().encode(`${who ?? ""}\0${place}\0${path}`))).slice(0, 16);

const CLOSING_MS = 1500;
/** The writers of `l` whose editor is open. (One just closed may take a moment to end.) */
async function openOnes(l: string[]): Promise<Set<string>> {
  for (const end = Date.now() + CLOSING_MS; ; await new Promise((ok) => setTimeout(ok, 50))) {
    const q = await navigator.locks?.query().catch(() => null), held = new Set((q?.held ?? []).map((x) => x.name ?? "")), open = l.filter((w) => held.has(DRAFT_OPEN + w));
    if (!open.length || Date.now() > end) return new Set(open);
  }
}
async function move(from: At, to: At) {
  const base = from.path === "/" ? "/" : from.path + "/", its = [], who = signedInHere();
  for (const d of (await draftsHere()).drafts) if ((d.path === from.path || d.path.startsWith(base)) && d.fid === (await docOf(from.place, d.path, who))) its.push(d);
  if (!its.length) return;
  const open = await openOnes(its.map((d) => d.writerId)), store = browserDrafts();
  for (const d of its) if (!open.has(d.writerId)) {
    const path = to.path + d.path.slice(from.path.length), fid = await docOf(to.place, path, who);
    // (another account here meanwhile: they stay that one's, where they were)
    if (signedInHere() !== who) return;
    // (there first; with no room for it, it stays where it was. A gen later: moved back, it isn't the one that is over there)
    try { await store.put({ ...d, gen: d.gen + 1, fid, path }); } catch { continue; }
    await store.drop(d.fid, d.writerId, d.gen);
  }
}
let moving: Promise<void> = Promise.resolve();
/** `from` is at `to` now. One move after another, as they were made. */
export function moveDrafts(from: At, to: At) { moving = moving.then(() => move(from, to)).catch((e) => console.warn("unsaved LaTeX text of a moved file:", e)); }
/** Once they're where their files are, for an editor about to look for them; not waited for long. */
export const draftsMoved = (): Promise<unknown> => Promise.race([moving, new Promise((ok) => setTimeout(ok, 3000))]);
