// The same workspace as the other pages, opened only on an explicit copy or when opening a person's file.
// A chat's frame writes through its parent, which alone knows the workspace, path and current revision.
import { checkSpace, LIMITS } from "./read.ts";
import type { Entry, Workspace } from "../../workspace/api.ts";

let workspace: Promise<Workspace> | undefined;
function files() {
  return workspace ??= import(new URL("/sagebrush-share-copy.js", location.href).href)
    .then((m) => m.openWorkspace()).catch((e) => { workspace = undefined; throw e; });
}

export type WriteSpace = (space: unknown) => Promise<void>;
/** A person's file open on this page: its text as last read or written, and what it is. */
export type Own = {
  path: string; ws: Workspace; readonly fid: string | undefined; readonly text: string; readonly data: any; write: WriteSpace;
  /** the file read again: whether it has another text */
  again(): Promise<boolean>;
  /** this text written, over the revision that is known here */
  put(text: string): Promise<void>;
  /** told of what was written here */
  wrote?: (text: string) => void;
};
function own(ws: Workspace, path: string, entry: Entry, text: string): Own {
  const o: Own = {
    path, ws, wrote: undefined,
    get fid() { return entry.fid; }, get text() { return text; }, get data() { return JSON.parse(text); },
    async put(now) {
      const result = await ws.write(path, now, { base: entry.rev, fid: entry.fid });
      entry = { ...result.entry, rev: result.rev };
      text = now;
      o.wrote?.(now);
    },
    write: (space) => o.put(JSON.stringify(checkSpace(space))),
    async again() {
      const r = await ws.readUpTo(path, LIMITS.bytes), now = new TextDecoder().decode(r.content);
      // (another file with this name isn't this one)
      if (r.entry.fid !== entry.fid || now === text) return false;
      entry = r.entry;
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
