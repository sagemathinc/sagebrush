// The same workspace as the other pages, opened only on an explicit copy or when opening a person's file.
// A chat's frame writes through its parent, which alone knows the workspace, path and current revision.
import { checkSpace, LIMITS } from "./read.ts";
import type { Entry, Workspace } from "../../workspace/api.ts";
import { seenAtLoad } from "../../workspace/seen-at-load.ts";

let workspace: Promise<Workspace> | undefined;
// The save under way, and why nothing is saved any more: another account, or nobody, is signed in here since.
let saving: Promise<unknown> | undefined, gone = "";
function files() {
  if (gone) return Promise.reject(new Error(gone));
  return workspace ??= import(new URL("/sagebrush-share-copy.js", location.href).href)
    .then((m) => m.openWorkspace({ seen: seenAtLoad, flush: () => saving, close: (why: string) => { gone = why; } })).catch((e) => { workspace = undefined; throw e; });
}

export type WriteSpace = (space: unknown) => Promise<void>;
/** A person's file open on this page: its text as last read or written, and what it is. */
export type Own = {
  path: string; ws: Workspace; readonly fid: string | undefined; readonly rev: number | undefined; readonly text: string; readonly data: any;
  /** What saves the view that shows this text: over it only, whatever is read of the file later. */
  writer(): WriteSpace;
  /** Refresh the revision and report whether the text changed. null if another file has taken this name. */
  again(): Promise<boolean | null>;
  /** this text written, over the revision given, or the newest known here */
  put(text: string, base?: number): Promise<void>;
  /** told of what was written here */
  wrote?: (text: string) => void;
};
function own(ws: Workspace, path: string, entry: Entry, text: string): Own {
  const o: Own = {
    path, ws, wrote: undefined,
    get fid() { return entry.fid; }, get rev() { return entry.rev; }, get text() { return text; }, get data() { return JSON.parse(text); },
    async put(now, base = entry.rev) {
      if (gone) throw new Error(gone);
      const write = ws.write(path, now, { base, fid: entry.fid });
      saving = write.catch(() => {});
      const result = await write;
      entry = { ...result.entry, rev: result.rev };
      text = now;
      o.wrote?.(now);
    },
    writer() {
      let on = entry.rev, its = text;
      return async (space) => {
        // (changed and put back meanwhile: still this text)
        await o.put(JSON.stringify(checkSpace(space)), its === text ? entry.rev : on);
        on = entry.rev; its = text;
      };
    },
    async again() {
      const r = await ws.readUpTo(path, LIMITS.bytes), now = new TextDecoder().decode(r.content);
      if (r.entry.fid !== entry.fid) return null;
      entry = r.entry;
      if (now === text) return false;
      text = now;
      return true;
    },
  };
  return o;
}

export async function readOwn(path: string): Promise<Own> {
  if (!/\.space\.json$/i.test(path)) throw new Error("choose a .space.json file");
  const ws = await files(), { entry, content } = await ws.readUpTo(path, LIMITS.bytes);
  return own(ws, path, entry, new TextDecoder().decode(content));
}

export async function copyOwn(name: string, data): Promise<Own> {
  if (!name || /[/\\]/.test(name)) throw new Error("Choose a file name without slashes.");
  const path = "/" + name + (/\.space\.json$/i.test(name) ? "" : ".space.json");
  const ws = await files(), text = JSON.stringify(checkSpace(data)), entry = await ws.create(path, { content: text });
  return own(ws, path, entry, text);
}
let seq = 0;
export function hostWriter(revision: number): WriteSpace {
  return (space) => new Promise((resolve, reject) => {
    const id = ++seq;
    const finish = (error?: string) => {
      clearTimeout(timer);
      removeEventListener("message", reply);
      if (error) reject(new Error(error)); else resolve();
    };
    const reply = (e: MessageEvent) => {
      const m = e.data;
      if (e.source === parent && e.origin === location.origin && m?.version === 1 && m.sagebrush === "space-saved" && m.id === id) finish(m.error);
    };
    const timer = setTimeout(() => finish("The page didn't answer."), 60000);
    addEventListener("message", reply);
    parent.postMessage({ sagebrush: "space-save", version: 1, id, revision, space }, location.origin);
  });
}
