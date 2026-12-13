// The DEV drive on the notebook page, loaded only for ?cloud=.
import type { Workspace } from "./api.ts";
import { mockCore } from "./cloud-core-mock.ts";
import { cloudParam, mountCloud, PASSPHRASE_COPY, type MountHost } from "./cloud-mount.ts";
import type { SyncState } from "./cloud-volume.ts";
import { workspaceFiles } from "./cloud-volume-ws.ts";

export const CORE = mockCore;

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
    form.append(title, copy, warning);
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

function words(s: SyncState): string {
  switch (s.state) {
    case "pulling": return "Cloud: checking…";
    case "pushing": return `Cloud: uploading ${s.staged} of ${s.total}`;
    case "idle": return `Cloud: in sync (generation ${s.generation})` + (s.conflicts.length ? ` — ${s.conflicts.length} conflict copies` : "");
    case "error": return navigator.onLine === false ? "Cloud: offline" : `Cloud: couldn't sync: ${s.message}`;
    case "volume-missing": return "Cloud: this volume no longer exists on the server";
  }
}

export async function bootCloud(ws: Workspace, o: { search: string; device: string; mount?: HTMLElement }) {
  const param = cloudParam(o.search);
  if (param === null) return null;
  let line = o.mount;
  const onState = (s: SyncState) => { (line ??= statusLine()).textContent = words(s); };
  try {
    await ws.mkdir("/Cloud"); // keeps an existing folder, refuses a file of that name
    return await mountCloud(param, {
      core: CORE, files: workspaceFiles(ws, "/Cloud"), device: o.device, askPassphrase, onState,
      setVolumeInUrl(vid) {
        const url = new URL(location.href);
        url.searchParams.set("cloud", vid);
        history.replaceState(history.state, "", url);
      },
    });
  } catch (e) {
    // Opening the drive can fail before VolumeSync starts reporting its state.
    onState({ state: "error", message: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}
