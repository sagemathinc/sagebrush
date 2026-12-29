// A chat's working folder in this browser (/Agents/<name> <id>), and what "Clear context" does to it: the agent starts
// in a new folder, named only by what is sent after the clear; the folder before it, and its files, stay where they are.
// Its files' tabs stay open for the person, but the agent isn't told of them (their names are from before the clear)
// until the person opens one again. Pure, over the chat's record: the page and the open models' chunk both use it.
import type { Thread, UserEntry } from "../../workspace/agent-chat/events";
import type { OMThread } from "./label";

type Chat = Pick<OMThread, "id" | "omFolder" | "omFolderAt" | "omOld" | "omBack"> & { entries?: Thread["entries"] };

/** The last "Context cleared" line's id ("" for a chat never cleared). */
export const lastClear = (t: { entries?: Thread["entries"] }): string => (t.entries ?? []).findLast((e): e is UserEntry => e.kind === "user" && e.marker === "context-cleared")?.id ?? "";
const lastClearAt = (t: { entries?: Thread["entries"] }) => (t.entries ?? []).findLastIndex((e) => e.kind === "user" && e.marker === "context-cleared");

/** What a chat's working folder is named by, as the model is told the name: the first message sent since the context was
 *  last cleared, its first line (a new chat's title), never the title itself, which may be a note's, or the name of the
 *  chat it was cloned from. Nothing sent since (Retry of a message from before the clear): no name, so "chat". */
const sentName = (t: { entries?: Thread["entries"] }): string => {
  const first = (t.entries ?? []).slice(lastClearAt(t) + 1).find((e) => e.kind === "user" && e.mode !== "note" && e.mode !== "queued" && !e.marker);
  return first?.kind === "user" ? first.text.split("\n")[0].slice(0, 48) : "";
};
/** The name a chat's working folder starts from (a path): /Agents/<its name, then its id>, no other chat's. */
export const folderFor = (t: { id: string; entries?: Thread["entries"] }) => `/Agents/${(sentName(t) || "chat").replace(/[^\w .()-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40).trim().replace(/^\.+/, "") || "chat"} ${t.id.replace(/[^\w-]/g, "") || "0000"}`;

/** The chat's working folder now: the one named since its last clear; undefined before it has one. (A folder kept
 *  without saying when it was named, in a chat cleared since or not, counts as from before the clear.) */
export function folderOf(t: Chat): string | undefined {
  const at = lastClear(t);
  return t.omFolder && (!at || t.omFolderAt === at) ? t.omFolder : undefined;
}
/** Every folder of its own the chat has or had. */
export const foldersOf = (t: Chat): string[] => [...new Set([...(Array.isArray(t.omOld) ? t.omOld : []), ...(t.omFolder ? [t.omFolder] : [])])];
/** `from`, one of them or a folder it is in, is at `to` now: whether the chat has any there. */
export function folderMoved(t: Chat, from: string, to: string): boolean {
  const now = (p: string) => (p === from || p.startsWith(from + "/") ? to + p.slice(from.length) : p), had = foldersOf(t).join("\n");
  if (Array.isArray(t.omOld)) t.omOld = t.omOld.map(now);
  if (t.omFolder) t.omFolder = now(t.omFolder);
  return foldersOf(t).join("\n") !== had;
}
/** The folders this chat had before its last clear. */
export const oldFolders = (t: Chat): string[] => [...(Array.isArray(t.omOld) ? t.omOld : []), ...(t.omFolder && !folderOf(t) ? [t.omFolder] : [])];

/** The working folder named, once per clear, and kept with the chat: never a name this chat used, nor one `taken` (a
 *  folder of My files now): a number at its end then. */
export function nameFolder(t: Chat, taken: (path: string) => boolean = () => false): string {
  const now = folderOf(t);
  if (now) return now;
  const old = oldFolders(t), used = new Set(old.map((x) => x.toLowerCase())), base = folderFor(t);
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()) || taken(name); n++) name = `${base}-${n}`;
  t.omOld = old;
  t.omFolder = name;
  t.omFolderAt = lastClear(t);
  return name;
}

const inside = (path: string, dirs: string[]) => dirs.some((d) => path === d || path.startsWith(d + "/"));
/** An address's path ("browser:/Agents/x/a.py"), or a path as it is. */
const pathOf = (a: string) => a.replace(/^[^/:]*:/, "");
/** Whether an open file (its address or path) is left out of what the agent is told is open: in a folder from before
 *  the last clear, and not opened again by the person since. */
export function leftOut(t: Chat, address: string): boolean {
  const p = pathOf(address), back = t.omBack;
  return inside(p, oldFolders(t)) && !(back && back.at === lastClear(t) && Array.isArray(back.paths) && back.paths.includes(p));
}
/** The person opened a file (its tab, its card, the Files tree): said to the agent from now on. True when that changed
 *  the chat's record. */
export function openedAgain(t: Chat, path: string | undefined): boolean {
  if (!path || !leftOut(t, path)) return false;
  const at = lastClear(t);
  t.omBack = { at, paths: [...(t.omBack?.at === at ? t.omBack.paths : []), pathOf(path)].slice(-200) };
  return true;
}

/** A clone given its source's tabs (`files`): its agent is told of them as the source's was, until the clone's own first
 *  clear; the source's folders are never the clone's. */
export function tabsOfClone(clone: Chat, from: Chat, files: { path?: string }[]): void {
  const dirs = [...oldFolders(from), folderOf(from) ?? ""].filter((d) => d && files.some((f) => f.path && inside(f.path, [d])));
  if (!dirs.length) return;
  clone.omOld = dirs;
  clone.omBack = { at: lastClear(clone), paths: files.flatMap((f) => (f.path && inside(f.path, dirs) && !leftOut(from, f.path) ? [f.path] : [])) };
}

/** The files this chat's agents created or changed (since its last "Context cleared", none in a folder from before it), from their tool rows: a write or
 *  an edit that succeeded, and what run_python saved, an error after it or not (as its row keeps it; a row from before
 *  it did, from its output). Never from what another tool's answer says. For a model taking over the chat. */
export const filesMade = (t: Thread): string[] => made(t).filter((a) => !leftOut(t, a)).slice(-40);
function made(t: Thread): string[] {
  let es = t.entries;
  const cut = es.map((e) => e.kind === "user" && e.marker === "context-cleared").lastIndexOf(true);
  if (cut >= 0) es = es.slice(cut + 1);
  const out = new Set<string>();
  for (const e of es) {
    if (e.kind !== "turn") continue;
    for (const c of Object.values(e.tools ?? {})) {
      if ((c.tool === "write" || c.tool === "edit" || c.tool === "whiteboard_edit") && c.status === "ok" && c.summary) out.add(c.summary);
      if (c.tool !== "run_python") continue;
      if (c.saved) for (const a of c.saved) out.add(a);
      else for (const m of String(c.output ?? "").matchAll(/^\[saved: (.+)\]$/gm)) for (const a of m[1].split(", ")) out.add(a.trim());
    }
  }
  return [...out];
}

/** Where the files made since the last clear are, for the next one's line in the log ("" with none in a working folder). */
export function leftWords(t: Thread): string {
  const at = [...new Set([...oldFolders(t), folderOf(t) ?? ""])].filter((d) => d && made(t).some((a) => inside(pathOf(a), [d])));
  return at.length ? ` · its files stay in My files ▸ ${at.map((d) => d.slice(1).split("/").join(" ▸ ")).join(" and ")}` : "";
}
