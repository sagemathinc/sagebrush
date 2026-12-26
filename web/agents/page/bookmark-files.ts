// The Agents page's next UI: bookmarks of files, notebooks and whiteboards (design/bookmarks.md): the icon in the head of
// the pane that shows one, what is kept of it (its name, its first lines, where it is), whether it's still there, and
// opening it. It's kept by its address (web/workspace/address.ts: `lite:~/notes.md`), so one bookmark is of one file
// whichever chat it was opened beside; a file renamed or moved in Sagebrush takes its bookmark along.
//   - This browser's own files are another's `browser:/…` too: unless they are the person's My files, the same in all of
//     their browsers, the address has which browser it is before it.
import type { Artifact } from "../../workspace/agent-chat/events";
import { addressOf, BROWSER_PLACE, resolve, tryParse } from "../../workspace/address";
import { locations, type FileLocation } from "../../workspace/locations";
import type { Mark, Now } from "../bookmarks/view";
import type { Thing } from "../global/marks";
import { openAddress } from "./addresses";
import { markButton, marksChanged } from "./bookmark-button";
import { globalNow } from "./global";
import { hooks } from "./hooks";
import { hereName, onMyFiles } from "./my-files";
import { shownHost } from "./pane";
import { PROJECT_TAG } from "../project-names";
import { fileMode } from "./home";
import { current } from "./session";
import { hostAgents } from "./state";
import { uiNext } from "./ui-flag";

const KINDS = new Set(["file", "board"]), OWN = /^in-([A-Za-z0-9_-]{4,64})\/(.*)$/s;
export const isFile = (m: Pick<Thing, "kind">) => KINDS.has(m.kind);
/** An address as it's kept; null: not known yet which browser this is. */
function kept(text: string): string | null {
  if (!text.startsWith(`${BROWSER_PLACE}:`) || hereName() === "My files") return text;
  const me = globalNow()?.copy.me;
  return me ? `in-${me}/${text}` : null;
}
/** The address here of one that's kept; null: another browser's own file. */
function here(to: string): string | null {
  const m = OWN.exec(to);
  return !m ? to : m[1] === globalNow()?.copy.me ? m[2] : null;
}
const locOf = (place: string | undefined) => locations().find((l) => l.id === (place ?? "browser"));
const isBoard = (path: string) => /\.board\.json$/i.test(path);
/** Where a file is kept, by its place and path. */
export function fileTo(place: string | undefined, path: string): string | null {
  const loc = locOf(place), text = loc && addressOf(loc, path);
  return text ? kept(text) : null;
}
const folderOf = (loc: FileLocation, path: string) => { const t = addressOf(loc, path.slice(0, path.lastIndexOf("/")) || "/") ?? loc.label; return loc.kind === "browser" ? `${hereName()}${path.lastIndexOf("/") > 0 ? ` · ${path.slice(1, path.lastIndexOf("/"))}` : ""}` : t; };
/** What a whiteboard says, from its file: its headings and texts, in their order. */
function boardWords(json: string): string {
  const out: string[] = [];
  let n = 0;
  const walk = (x: unknown) => {
    if (n > 600 || !x || typeof x !== "object") return;
    for (const [k, v] of Object.entries(x)) if (typeof v === "string") { if (/^(title|heading|text|label)$/.test(k) && v.trim()) { out.push(v.trim()); n += v.length; } } else walk(v);
  };
  try { walk(JSON.parse(json)); } catch {}
  return out.join("\n");
}
/** What is kept of the file at `path` of a place, with its text where it's shown. */
export function fileThing(place: string | undefined, path: string, text = ""): Thing | null {
  const loc = locOf(place), to = fileTo(place, path);
  if (!loc || !to) return null;
  const t = fileMode ? null : current(), project = !t ? undefined : (hostAgents?.agentIn(t.id)?.tags.find((x) => PROJECT_TAG.test(x)) ?? (t as { project?: string }).project);
  const board = isBoard(path), lines = board ? boardWords(text) : text;
  return { kind: board ? "board" : "file", to, title: path.split("/").pop() || path, where: folderOf(loc, path), ...(lines.trim() ? { lines } : {}), ...(project && PROJECT_TAG.test(project) ? { project } : {}) };
}
/** The icon of the file a pane shows, in its head; null: it's no file with an address. */
export function fileMark(a: Artifact): HTMLButtonElement | null {
  if (!uiNext() || !a.path) return null;
  const path = a.path, loc = locOf(a.location);
  // (a place that isn't connected as the head is drawn: its address is the same once it is)
  if (loc && !addressOf(loc, path)) return null;
  const b = markButton({ key: () => fileTo(a.location, path), thing: () => fileThing(a.location, path, shownHost()?.copy() ?? "") });
  b.id = "mark-file";
  return b;
}

// ---- what is known of one now
/** The files looked for and not found, by address: asked as the bookmarks are opened. */
let missing = new Set<string>();
/** Look for them, where their place can say. True: something is known that wasn't. */
export async function lookFor(ms: Mark[]): Promise<boolean> {
  const by = new Map<FileLocation, { to: string; path: string }[]>(), next = new Set<string>();
  for (const m of ms) {
    const a = isFile(m) ? tryParse(here(m.to) ?? "") : null;
    try { const r = a && resolve(a); if (r && r.loc.status() === "online") by.set(r.loc, [...(by.get(r.loc) ?? []), { to: m.to, path: r.path }]); } catch {}
  }
  await Promise.all([...by].map(async ([loc, xs]) => {
    // (so many at a time: a place's answer is one message)
    for (let i = 0; i < xs.length; i += 100) {
      const some = xs.slice(i, i + 100), v = await loc.versions(some.map((x) => x.path)).catch(() => null);
      if (v?.length === some.length) some.forEach((x, k) => { if ("missing" in v[k]) next.add(x.to); });
    }
  }));
  const news = next.size !== missing.size || [...next].some((x) => !missing.has(x));
  missing = next;
  return news;
}
export function fileNow(m: Mark): Now {
  const at = here(m.to), words = "What it said when you bookmarked it stays here until you remove the bookmark.";
  if (at === null) return globalNow() ? { gone: "in another browser", why: "That file is in the browser it was made in, and isn't here." } : {};
  const a = tryParse(at);
  let r: ReturnType<typeof resolve> | null = null;
  try { r = a && resolve(a); } catch {}
  if (!r) { const name = a?.place ?? "Its place"; return { gone: `${name} isn't connected here`, why: `That file is on ${name}, which this browser isn't connected to. ${words}` }; }
  if (missing.has(m.to)) return { gone: "it isn't there any more", why: `${r.shown} isn't there any more: it was deleted, or renamed outside Sagebrush. ${words}` };
  return r.loc.status() === "online" ? {} : { off: `${r.loc.label} is ${r.loc.status() === "locked" ? "locked" : "off"}` };
}
export const openFile = (m: Mark) => { const at = here(m.to); if (at !== null) void openAddress(at); };

if (typeof window !== "undefined" && uiNext()) {
  // (a file or a folder renamed or moved here: the bookmarks of it, and of what's in it, go along)
  hooks.fileMoved.push((from, to) => {
    const p = globalNow();
    for (const m of p?.marks.all() ?? []) {
      const at = isFile(m) ? tryParse(here(m.to) ?? "") : null;
      let r: ReturnType<typeof resolve> | null = null;
      try { r = at && resolve(at); } catch {}
      if (!r || r.loc.id !== from.place || !(r.path === from.path || r.path.startsWith(from.path + "/"))) continue;
      const path = to.path + r.path.slice(from.path.length), next = fileThing(to.place, path);
      if (next && next.to !== m.to) void p!.marks.move(m.to, { ...m, kind: next.kind, to: next.to, title: next.title, where: next.where }).then(marksChanged);
    }
  });
  onMyFiles(marksChanged);
}
