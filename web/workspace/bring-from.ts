// The contents of a file of My files that is listed here without them (cloud-marks.ts), read from its volume and put in
// (contents.ts install). In the Cloud chunk (cloud-boot.ts), for the core and the keys are there; bring.ts loads it when a
// file is first asked for, on any page: the sync itself may be running in another tab, or not at all.
//
// The volume is the one this browser's files are bound to, opened with this browser's own keys, as My files opens it.
// Nothing is written there. A mark names the snapshot its contents are in, so they are the ones the mark says, whatever
// the volume has at that path by now.
import type { Entry, Workspace } from "./api";
import { WorkspaceError, notHere } from "./api";
import { CoreError, type Bytes, type Core, type Repo } from "./cloud-core";
import { CloudClient, CloudError } from "./cloud-client";
import type { Mark } from "./cloud-marks";
import { volumeFetch } from "./cloud-volume";
import type { Doc } from "./contents";
import { NeedsKeys, NoKeys, timedFetch } from "./my-files";
import { readMyFiles } from "./my-files-bind";
import { DriveKeys } from "./my-files-keys";
import { docBytes, identOf } from "./my-files-ws";
import { nameOf, TRASH, within } from "./paths";
import { fromFile } from "../notebook/ipynb.js";
import { boardJson } from "./upload";

/** A volume opened to read from: the index files loaded are those of the last HEAD looked at. */
export type Source = { client: Pick<CloudClient, "head" | "read">; repo: Repo; index: Promise<unknown> | null };
const open = new Map<string, Promise<Source>>();

/** The volume `vid`, the one these files are bound to, opened with this browser's keys. */
export const ownSource = (core: Core) => async (ws: Workspace, vid: string): Promise<Source> => {
  const b = await readMyFiles(ws);
  if (!b || b === "unreadable" || b.vid !== vid) throw new Error("these files are another account's My files, or none's by now");
  const key = `${b.account} ${vid}`;
  let s = open.get(key);
  if (!s) {
    const client: CloudClient = new CloudClient("", { fetch: timedFetch, device: () => keys.device() }), keys = new DriveKeys({ hash: b.account, core, client, reads: true });
    // (said with every request: with another account signed in by now, the route refuses it)
    client.account = b.account;
    s = keys.open(vid).then(({ repo }) => ({ client, repo, index: null }));
    open.set(key, s);
    s.catch(() => { if (open.get(key) === s) open.delete(key); });
  }
  return s;
};

/** The bytes `m` names. */
async function read(s: Source, m: Mark, progress: (bytes: number) => void): Promise<Bytes> {
  const { client, repo } = s, plain = volumeFetch(client as CloudClient, m.vid);
  let got = 0;
  const load = () => (s.index = client.head(m.vid).then((h) => repo.loadIndex(h.index, plain, h)));
  for (let again = false; ; again = true) {
    // (its index files are HEAD's, which a commit since may have added to: looked at once more before anything is missing)
    const index = !again && s.index ? s.index : load();
    await index.catch((e) => { s.index = null; throw e; });
    try {
      const snap = await repo.snapshot(m.v, plain);
      got = 0;
      return await repo.read(snap, m.at, async (key, range) => {
        const b = await plain(key, range);
        if (key.startsWith("data/")) progress((got += b.length));
        return b;
      });
    } catch (e) {
      if (!(e instanceof CoreError && (e.kind === "MissingBlob" || e.kind === "Unsupported")) || again) throw e;
    }
  }
}

/** Why the contents of `path` can't be had, in words. */
function why(path: string, e: unknown): WorkspaceError {
  if (e instanceof WorkspaceError) return e;
  const said = (e as { message?: string } | null)?.message ?? String(e), code = e instanceof CloudError ? e.code : "";
  const offline = globalThis.navigator?.onLine === false || /fetch|network|Load failed|in time/i.test(said);
  const w = offline ? `${path} is only in Cloud, and this device is offline`
    : e instanceof NeedsKeys || e instanceof NoKeys || code === "device" ? `${path} is only in Cloud, which isn't open in this browser: open My files first`
    : code === "account" ? `${path} is only in the Cloud of the account it is from, and another is signed in here`
    : code === "signin" || (e instanceof CloudError && e.status === 401) ? `${path} is only in Cloud: sign in to open it`
    : e instanceof CoreError && (e.kind === "MissingBlob" || e.kind === "Unsupported") ? `${path} isn't in Cloud any more as it was: look at My files again`
    : `${path} couldn't be fetched from Cloud: ${said}`;
  return new WorkspaceError("missing", w);
}

/** `bytes` as the document `e` is, read as one; undefined for a data file. */
function docOf(e: Entry, bytes: Bytes): Doc | undefined {
  if (e.kind === "file") return undefined;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { content: e.kind === "notebook" ? fromFile(nameOf(e.path), text) : boardJson(text), text: (r) => docBytes(e.kind, r) };
  } catch {
    throw new WorkspaceError("invalid", `${e.path} isn't a ${e.kind} that can be read here; it is in Cloud as it was`);
  }
}

/** The contents of `e`, listed here without them, put in; wherever the entry is by then, and whatever it stands for. */
export async function bringFrom(ws: Workspace, e: Entry, source: (ws: Workspace, vid: string) => Promise<Source>, progress: (bytes: number) => void): Promise<void> {
  const id = identOf(e), C = await ws.cloudFiles();
  for (let tries = 0; ; tries++) {
    if (!e.remote || !e.cloud) return;
    const was = e.cloud;
    try {
      const s = await source(ws, was.vid), bytes = await read(s, was, progress);
      const doc = docOf(e, bytes);
      if (await C.install(ws, id, was, bytes, doc)) return;
    } catch (x) {
      open.clear(); // (opened anew the next time: signed in, or let in, by then perhaps)
      throw why(e.path, x);
    }
    // (moved, changed elsewhere, or fetched by another tab, meanwhile)
    const now = await C.byIdent(ws, id);
    if (!now) throw new WorkspaceError("missing", `${e.path} is gone`);
    if (now.remote && tries >= 5) throw new WorkspaceError("missing", notHere(now.path));
    if (within(now.path, TRASH) && !within(e.path, TRASH)) throw new WorkspaceError("missing", `${e.path} was deleted`);
    e = now;
  }
}
