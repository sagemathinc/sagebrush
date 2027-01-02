// The DEV drive on the notebook page, loaded only for ?cloud=. (?cloud=mock: the mock Cloud in the Files section.)
import type { Entry, Workspace } from "./api.ts";
import { mockCore } from "./cloud-core-mock.ts";
import { wasmCore } from "./cloud-core-wasm.ts";
import { MAX_FILE_BYTES, type Core } from "./cloud-core.ts";
import { cloudParam, mountCloud, PASSPHRASE_COPY, type MountHost } from "./cloud-mount.ts";
import { CloudClient, CloudError } from "./cloud-client.ts";
import { pageDevice } from "./cloud-device.ts";
// (the chunk's own CloudError and CloudClient, for its tests: volumeGone compares by class)
export { CloudError, CloudClient };
// (a host's folder saved in Cloud, opened while the host is off: hostlink/host-copy.ts)
export { openCopy } from "./copy-reader.ts";
import type { SyncState, VolumeSync } from "./cloud-volume.ts";
import { workspaceFiles } from "./cloud-volume-ws.ts";
import { bootMockCloud } from "../cloud-volume/mock-demo.ts";
import { MyFiles, timedFetch, type MyFilesHost } from "./my-files.ts";
import { DriveKeys } from "./my-files-keys.ts";
import { KeysUI } from "./my-files-keys-ui.ts";
import { bringFrom, ownSource } from "./bring-from.ts";
import { AccountHosts } from "./hostlink/account-hosts.ts";
export { showDeleted, showVersions } from "./files-history.ts";
import type { Asker } from "./new-browser-ask.ts";

export const CORE: Core = wasmCore;
/** the stand-in core (tests only now) stores files unencrypted: the dialog would say so if it were the one in use */
const UNENCRYPTED = (CORE as unknown) === mockCore;

const askPassphrase = ({ creating, again }: { creating: boolean; again?: string }): Promise<string | null> =>
  new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "pick";
    const form = document.createElement("form");
    form.method = "dialog";
    const title = document.createElement("b");
    title.textContent = creating ? "Create a cloud drive" : "Open your cloud drive";
    dialog.setAttribute("aria-label", title.textContent);
    const copy = document.createElement("p");
    copy.textContent = PASSPHRASE_COPY;
    const warning = document.createElement("p");
    warning.textContent = "DEV preview: files in /Cloud sync without encryption. Use test files and a test passphrase only.";
    form.append(title, copy);
    if (UNENCRYPTED) form.append(warning);
    if (again) {
      const problem = document.createElement("p");
      problem.textContent = again;
      form.append(problem);
    }
    const label = document.createElement("label");
    label.textContent = "Passphrase";
    const input = document.createElement("input");
    input.type = "password";
    input.autocomplete = "off";
    label.append(input);
    const ok = document.createElement("button");
    ok.textContent = "OK";
    ok.value = "ok";
    const cancel = document.createElement("button");
    cancel.textContent = "Cancel";
    form.append(label, ok, cancel);
    dialog.append(form);
    dialog.onclose = () => {
      dialog.remove();
      resolve(dialog.returnValue === "ok" ? input.value : null);
    };
    document.body.append(dialog);
    dialog.showModal();
  });

function statusLine() {
  const line = document.createElement("div");
  line.role = "status";
  line.style.cssText = "position:fixed;right:8px;bottom:8px;z-index:100;max-width:95vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:4px 8px;background:var(--cell);color:var(--fg);font-size:13px";
  document.body.append(line);
  return line;
}

/** up to three names, then how many more: "a.bin, b.bin, c.bin and 2 more" */
function named(paths: string[]): string {
  const shown = paths.slice(0, 3).join(", ");
  return paths.length > 3 ? `${shown} and ${paths.length - 3} more` : shown;
}

function words(s: SyncState): string {
  switch (s.state) {
    case "pulling": return "Cloud: checking…";
    case "pushing": return `Cloud: uploading ${s.staged} of ${s.total}`;
    case "idle":
      return `Cloud: in sync (generation ${s.generation})` + (s.conflicts.length ? ` — ${s.conflicts.length} conflict copies` : "") +
        (s.too_large?.length ? ` — not synced, over 64 MiB, kept here: ${named(s.too_large)}` : "") +
        (s.name_taken?.length ? ` — not synced, the name is in use here by something else: ${named(s.name_taken)}` : "") +
        (s.trouble ? ` — couldn't be synced, tried again: ${named(Object.keys(s.trouble))}` : "") +
        (s.deletions ? ` — deletions that wait for that: ${s.deletions}` : "") +
        (s.replaced ? ` — replaced here, and that waits for it too: ${named(s.replaced)}` : "");
    case "error": return navigator.onLine === false ? "Cloud: offline" : `Cloud: couldn't sync: ${s.message}`;
    case "volume-missing": return "Cloud: this volume no longer exists on the server; every file in its folder is kept here";
    case "needs-compaction": return "Cloud: the volume needs compacting before more changes can be sent; your files are kept here";
  }
}

/** This browser's name in conflict copies and snapshots: made once and kept, so two browsers on one drive differ. */
export function deviceName(store: Pick<Storage, "getItem" | "setItem"> = localStorage): string {
  const key = "sagebrush-cloud-device";
  let name = store.getItem(key);
  if (!name || !/^browser-[0-9a-f]{6}$/.test(name)) {
    name = "browser-" + Array.from(crypto.getRandomValues(new Uint8Array(3)), (b) => b.toString(16).padStart(2, "0")).join("");
    store.setItem(key, name);
  }
  return name;
}

/** How often the drive looks for others' changes while the page is open (DEV: no push notice from the server yet). */
export const PULL_MS = 2000;

/** The folder a volume is mounted on: its own, under /Cloud, named by its whole id (two volumes never share one). */
export function cloudFolder(vid: string): string {
  return "/Cloud/" + vid;
}

/** A folder made again at the same path gets a fresh base too. */
export async function cloudFiles(ws: Workspace, vid: string) {
  const dir = await ws.mkdir(cloudFolder(vid));
  return workspaceFiles(ws, dir);
}

/** The page's mount host: each volume on its own folder, and a first sync of a folder that holds files asks first
 *  (files the drive already has, or that are too large, aren't sent, so the question says "may"). */
export function cloudHost(ws: Workspace, o: { device: string; onState?: (s: SyncState) => void; ask?: (q: string) => boolean }): MountHost {
  const ask = o.ask ?? ((q: string) => confirm(q));
  return {
    core: CORE, device: o.device, askPassphrase, ...(o.onState ? { onState: o.onState } : {}),
    async confirmFirstSync({ vid, files }) {
      return ask(`${cloudFolder(vid)} already holds ${files} file${files === 1 ? "" : "s"}; any this drive doesn't have may be uploaded to it. Continue?`);
    },
    files: (vid) => cloudFiles(ws, vid),
    setVolumeInUrl(vid) {
      const url = new URL(location.href);
      url.searchParams.set("cloud", vid);
      history.replaceState(history.state, "", url);
    },
  };
}

type Mounted = { vid: string; sync: VolumeSync };

/** What the person is asked when a volume is gone from the server (deleted elsewhere, or swept): everything in its
 *  folder is still here; how many files would go up to a new drive, which only once they've arrived here (listed from the
 *  account's own sync, their bytes not fetched yet), and what stays only in this browser: files over the per-file limit
 *  (and, perhaps, those whose size isn't known), notebooks and boards (a drive doesn't sync them yet). */
export function recreateQuestion(vid: string, n: { files: number; documents: number; large?: number; unknown?: number; arriving?: number } = { files: 0, documents: 0 }): string {
  const files = `${n.files} file${n.files === 1 ? "" : "s"}`;
  const docs = n.documents === 1 ? " Its 1 notebook or board stays only in this browser: a cloud drive doesn't sync those yet."
    : n.documents > 1 ? ` Its ${n.documents} notebooks and boards stay only in this browser: a cloud drive doesn't sync those yet.` : "";
  const mib = MAX_FILE_BYTES / (1024 * 1024), large = n.large ?? 0, unknown = n.unknown ?? 0, arriving = n.arriving ?? 0;
  const big = large === 1 ? ` Its 1 file over ${mib} MiB stays only in this browser: a cloud drive doesn't sync files that big.`
    : large > 1 ? ` Its ${large} files over ${mib} MiB stay only in this browser: a cloud drive doesn't sync files that big.` : "";
  const unsized = unknown > 0 ? ` Its ${unknown} file${unknown === 1 ? "" : "s"} of unknown size may stay only in this browser: a cloud drive doesn't sync files over ${mib} MiB.` : "";
  const later = arriving === 1 ? " Its 1 file that hasn't finished arriving in this browser goes up once it has."
    : arriving > 1 ? ` Its ${arriving} files that haven't finished arriving in this browser go up once they have.` : "";
  return `The cloud drive ${vid} no longer exists on the server. Everything in ${cloudFolder(vid)} is still here, in this browser. ` +
    `Make a new cloud drive and upload its ${files} to it?${later}${big}${unsized}${docs} You'll choose a passphrase for it. If you don't, nothing here changes and nothing is synced.`;
}

/** Whether a volume is gone from the server: its own config, asked for directly, answers 404 or 410. Anything else (the
 *  token route refusing access, any other failure, a network error) isn't taken as gone. */
export async function volumeGone(client: CloudClient, vid: string): Promise<boolean> {
  try { await client.read(vid, "config"); return false; }
  catch (e) { return e instanceof CloudError && !e.fromToken && (e.status === 404 || e.status === 410) && e.code !== "gone"; }
}

/** A volume gone from the server, made again from this device's copy (recreate and
 *  push again, never "empty, so delete local"), only on the person's word: a new volume (its own passphrase), and the
 *  gone volume's folder renamed to the new one's before its first sync, so every file in it goes up to it (a new
 *  volume's first sync starts from its own folder: no base, nothing pulled over it). Null, and nothing changed, if the
 *  person says no or cancels the passphrase. (The folder is renamed only once the new volume exists and opens; if the
 *  rename fails, the error goes on and the files stay where they were: the new, empty volume is the server's orphan
 *  sweep's.) */
export async function recreateVolume(ws: Workspace, gone: string, host: MountHost, o: { ask: (q: string) => boolean; mount?: typeof mountCloud }): Promise<Mounted | null> {
  // (the folder as it is when the person is asked: only that folder is renamed and synced. One moved aside and
  //  replaced meanwhile is refused (the workspace's own identity check, holding its lock), never uploaded in its place)
  const folder = await ws.stat(cloudFolder(gone));
  if (!folder || folder.kind !== "folder") return null;
  const inside = (await ws.list(folder.path, { recursive: true })).filter((e) => !e.trashed);
  // (by the size each entry has: a file over the limit isn't sent, and one of unknown size isn't promised; nor one
  //  whose bytes aren't here yet)
  const n = { files: 0, large: 0, unknown: 0, arriving: 0 };
  for (const e of inside) if (e.kind === "file") n[e.size !== undefined && e.size > MAX_FILE_BYTES ? "large" : e.remote ? "arriving" : e.size === undefined ? "unknown" : "files"]++;
  const documents = inside.filter((e) => e.kind === "notebook" || e.kind === "board").length;
  if (!o.ask(recreateQuestion(gone, { ...n, documents }))) return null;
  let made: string | null = null;
  const mounted = await (o.mount ?? mountCloud)("new", {
    ...host,
    // (the address changes only once the new drive is mounted, never for one that couldn't be)
    setVolumeInUrl: (vid) => { made = vid; },
    files: async (vid) => {
      const moved = await ws.rename(cloudFolder(gone), cloudFolder(vid), { expect: { kind: folder.kind, ref: folder.ref, fid: folder.fid, created: folder.created } });
      // (synced as the folder just renamed, by its identity: not whatever is at that path a moment later)
      return workspaceFiles(ws, moved);
    },
  });
  if (mounted && made) host.setVolumeInUrl?.(made);
  return mounted;
}

/** How long opening waits to hear whether the drive is gone, before it opens as usual. */
export const GONE_CHECK_MS = 5000;

export async function bootCloud(ws: Workspace, o: { search: string; device?: string; mount?: HTMLElement; ask?: (q: string) => boolean; mountWith?: typeof mountCloud; gone?: (vid: string) => Promise<boolean> }) {
  // (`?cloud=mock`: the mock Cloud's volumes as nodes of the Files section (C1); no workspace folder, no passphrase,
  //  nothing synced)
  if (new URLSearchParams(o.search).get("cloud") === "mock") { await bootMockCloud(); return null; }
  const param = cloudParam(o.search);
  if (param === null) return null;
  let line = o.mount;
  const onState = (s: SyncState) => { (line ??= statusLine()).textContent = words(s); };
  try {
    await ws.mkdir("/Cloud"); // keeps an existing folder, refuses a file of that name
    const ask = o.ask ?? ((q: string) => confirm(q));
    const mount = o.mountWith ?? mountCloud;
    // (its requests can be given up: Chrome keeps a second request for the same address waiting behind the first)
    const giveUp = new AbortController();
    let client = new CloudClient("", { device: pageDevice, fetch: (i, n) => fetch(i, { ...n, signal: giveUp.signal }) });
    const host: MountHost = { ...cloudHost(ws, { device: o.device ?? deviceName(), onState, ask }), client };
    const gone = o.gone ?? ((vid: string) => volumeGone(client, vid));
    const goneSoon = async (vid: string) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      // (no answer in time: that request given up, and opened with a new client, which asks for access afresh)
      const late = () => { host.client = client = new CloudClient("", { device: pageDevice }); giveUp.abort(); return false; };
      try { return await Promise.race([gone(vid), new Promise<boolean>((r) => { timer = setTimeout(() => r(late()), GONE_CHECK_MS); })]); }
      finally { clearTimeout(timer); }
    };
    // (reopened after it went: asked before its passphrase, and only when this browser has its folder. Any answer but
    //  gone, a failed check or one slow to answer too, opens it as usual. No, or a passphrase cancelled, leaves the line saying it's gone)
    const lost = param !== "new" && (await ws.stat(cloudFolder(param)))?.kind === "folder" && (await goneSoon(param));
    if (lost) onState({ state: "volume-missing", status: 404 });
    const mounted = lost ? await recreateVolume(ws, param, host, { ask, mount }) : await mount(param, host);
    let current: Mounted | null = mounted;
    // (a sync that says the volume is missing: checked first with the volume's own config; only when that too says it's
    //  gone (404 or 410) is its sync stopped and the person asked, once, whether to make a new one from what's here.
    //  Anything else (a failure elsewhere, a network error) leaves the sync as it was, and the next one tries again)
    const follow = (m: Mounted) => {
      let asked = false, checking = false;
      m.sync.onState((s) => {
        if (s.state !== "volume-missing" || asked || checking) return;
        checking = true;
        setTimeout(async () => {
          try {
            if (!(await gone(m.vid))) return;
            asked = true;
            m.sync.stop();
            if (current === m) current = null;
            const again = await recreateVolume(ws, m.vid, host, { ask, mount });
            if (again) { current = again; follow(again); }
          } catch (e) {
            onState({ state: "error", message: e instanceof Error ? e.message : String(e) });
          } finally { checking = false; }
        }, 0);
      });
    };
    if (mounted) {
      follow(mounted);
      // (others' changes, every PULL_MS while the page is visible; syncs never overlap)
      setInterval(() => { if (current && document.visibilityState === "visible") void current.sync.sync(); }, PULL_MS);
    }
    return mounted;
  } catch (e) {
    // Opening the drive can fail before VolumeSync starts reporting its state.
    onState({ state: "error", message: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}

/** The questions about a new browser alone (new-browser-ask.ts), for the account with this hash, on a page that doesn't run
 *  My files; null if this browser isn't one of the account's. */
export async function bootAsker(hash: string): Promise<Asker | null> {
  const client: CloudClient = new CloudClient("", { fetch: timedFetch, device: () => keys.device() }), keys = new DriveKeys({ hash, core: CORE, client });
  // (removed meanwhile: what is being asked is over too)
  const recheck = async () => { await keys.need(); if (!keys.current) ui.stop(); };
  // (a page with a dialog of its own open isn't asked over it: approving a browser from the Storage panel is one, and
  //  File → Open, which is no <dialog>, another; but over the Storage panel itself it is, where sync was just turned on)
  const open = () => [...document.querySelectorAll<HTMLElement>("dialog[open], [aria-modal=true]:not([aria-label=Storage])")].some((x) => x.getClientRects().length > 0);
  const ui: KeysUI = new KeysUI({
    view: { state: "saved", need: null, vid: null, pending: 0 }, onChange: () => () => {}, unlock: async () => false,
    recheck, clear: async () => ({ done: false, wiped: 0, kept: 0, open: [], typed: [] }), lookOther: async () => null, useHere: async () => null,
  }, keys, "", open);
  const stop = () => { ui.stop(); keys.close(); };
  try { if (await keys.need()) { stop(); return null; } } catch (e) { stop(); throw e; }
  return { get over() { return keys.current === null; }, stop };
}

/** My files for the signed-in account (my-files.ts), on the Agents page's next UI: the account's own volume, this
 *  browser's workspace as its copy, and what the person is asked about its keys (`ui`). Started here, in the Cloud chunk, so
 *  the core and the sync load only where it's used; the page shows its view (page/my-files.ts). */
export function bootMyFiles(ws: Workspace, o: { account: string; email?: string; since?: number; nudgeWorkspaceSync?: () => void; finishRead?: MyFilesHost["finishRead"]; chats?: MyFilesHost["chats"]; device?: string; leave?: MyFilesHost["leave"]; open?: MyFilesHost["open"];
  /** whether this browser's hosts are this account's by now; with it, they're the same in all the account's browsers */
  ours?: () => Promise<boolean> }): { mf: MyFiles; ui: KeysUI; hosts: AccountHosts | null } {
  const client: CloudClient = new CloudClient("", { fetch: timedFetch, device: () => keys.device() }), keys = new DriveKeys({ account: o.account, core: CORE, client });
  const host: MyFilesHost = {
    ws, account: o.account, client, keys, device: o.device ?? deviceName(), ...(o.since !== undefined ? { since: o.since } : {}),
    removed: async (r) => { await hosts?.gone(keys.byOlder); return ui.removed(r); },
    leave: (over) => { ui.clearing(over); return o.leave?.(over) ?? { files: [], left: Promise.resolve([]) }; },
    ...(o.open ? { open: o.open } : {}), bring: (e) => bringFile(ws, e, () => {}),
    ...(o.chats ? { chats: o.chats } : {}), ...(o.nudgeWorkspaceSync ? { nudgeWorkspaceSync: o.nudgeWorkspaceSync } : {}), ...(o.finishRead ? { finishRead: o.finishRead } : {}),
  };
  const hosts = o.ours ? new AccountHosts({ account: o.account, keys, ours: o.ours }) : null;
  const mf = new MyFiles(host), ui: KeysUI = new KeysUI(mf, keys, o.email, undefined, hosts);
  void mf.start().catch((e) => console.warn("my files:", e));
  return { mf, ui, hosts };
}

const own = ownSource(CORE);
/** The contents of a file of My files that is listed here without them, fetched (bring.ts asks, on any page). */
export const bringFile = (ws: Workspace, e: Entry, progress: (bytes: number) => void): Promise<void> => bringFrom(ws, e, own, progress);
