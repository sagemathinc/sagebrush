// The DEV drive on the notebook page, loaded only for ?cloud=. (?cloud=mock: the mock Cloud in the Files section.)
import type { Workspace } from "./api.ts";
import { mockCore } from "./cloud-core-mock.ts";
import { wasmCore } from "./cloud-core-wasm.ts";
import type { Core } from "./cloud-core.ts";
import { cloudParam, mountCloud, PASSPHRASE_COPY, type MountHost } from "./cloud-mount.ts";
import type { SyncState, VolumeSync } from "./cloud-volume.ts";
import { workspaceFiles } from "./cloud-volume-ws.ts";
import { bootMockCloud } from "../cloud-volume/mock-demo.ts";

export const CORE: Core = wasmCore;
/** the stand-in core (tests only now) stores files unencrypted: the dialog would say so if it were the one in use */
const UNENCRYPTED = (CORE as unknown) === mockCore;

const askPassphrase: MountHost["askPassphrase"] = ({ creating, again }) =>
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
        (s.too_large?.length ? ` — not synced, over 64 MiB, kept here: ${named(s.too_large)}` : "");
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

/** What the person is asked when a mounted volume answers 404 or 410: it's gone from the server (deleted elsewhere,
 *  or swept), and every file in its folder is still here. */
export function recreateQuestion(vid: string): string {
  return `The cloud drive ${vid} no longer exists on the server. Every file in ${cloudFolder(vid)} is still here, in this browser. ` +
    "Make a new cloud drive from them? You'll choose a passphrase for it. If you don't, nothing here changes and nothing is synced.";
}

/** A volume gone from the server, made again from this device's copy (plans/cloud-drive-interfaces.md §6: recreate and
 *  push again, never "empty, so delete local"), only on the person's word: a new volume (its own passphrase), and the
 *  gone volume's folder renamed to the new one's before its first sync, so every file in it goes up to it (a new
 *  volume's first sync starts from its own folder: no base, nothing pulled over it). Null, and nothing changed, if the
 *  person says no or cancels the passphrase. (The folder is renamed only once the new volume exists and opens; if the
 *  rename fails, the error goes on and the files stay where they were: the new, empty volume is the server's orphan
 *  sweep's.) */
export async function recreateVolume(ws: Workspace, gone: string, host: MountHost, o: { ask: (q: string) => boolean; mount?: typeof mountCloud }): Promise<Mounted | null> {
  if (!o.ask(recreateQuestion(gone))) return null;
  return (o.mount ?? mountCloud)("new", {
    ...host,
    files: async (vid) => {
      await ws.rename(cloudFolder(gone), cloudFolder(vid));
      return cloudFiles(ws, vid);
    },
  });
}

export async function bootCloud(ws: Workspace, o: { search: string; device?: string; mount?: HTMLElement; ask?: (q: string) => boolean; mountWith?: typeof mountCloud }) {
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
    const host = cloudHost(ws, { device: o.device ?? deviceName(), onState, ask });
    const mounted = await mount(param, host);
    let current: Mounted | null = mounted;
    // (the volume gone from the server: its sync stopped (no more tries at a volume that isn't there), every file kept,
    //  and the person asked, once, whether to make a new one from them; asked after the state is said, never inside it)
    const follow = (m: Mounted) => {
      let asked = false;
      m.sync.onState((s) => {
        if (s.state !== "volume-missing" || asked) return;
        asked = true;
        m.sync.stop();
        if (current === m) current = null;
        setTimeout(async () => {
          try {
            const again = await recreateVolume(ws, m.vid, host, { ask, mount });
            if (again) { current = again; follow(again); }
          } catch (e) {
            onState({ state: "error", message: e instanceof Error ? e.message : String(e) });
          }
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
