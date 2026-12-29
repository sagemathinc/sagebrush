// Load the agent file dialogs only when the person chooses Import or Export.
import type { HostRecord } from "../../workspace/hostlink/hosts";
import { HOSTS_FORGOTTEN, linkEpoch } from "../../workspace/hostlink/sign-out";
import { headFor } from "../dialog-head";
import { aboutChat } from "./chat-about";
import { toast } from "./dom";
import { hooks } from "./hooks";
import type { Cloner } from "./host-clone";
import type { HostLink } from "./host-live";
import { lacksVerb, olderWords } from "./keeps";

type Host = { record: HostRecord; link: HostLink };
/** What this needs of the page's hosts (host-agents.ts). `hosts`: those here, by name. */
export type Filer = Pick<Cloner, "of" | "runs" | "making" | "dialog"> & { hosts(): Host[] };

let A: Filer | null = null;
async function openFile(chat?: string, host?: string) {
  if (!A) return;
  const a = A, epoch = linkEpoch(), stop = new AbortController();
  const d = a.dialog("host-chat-dlg", chat ? "Export" : "Import an agent");
  if (chat) headFor(d.querySelector("h3")!, "Export", aboutChat(chat));
  const note = document.createElement("p"), cancel = document.createElement("button");
  note.textContent = "Loading…";
  cancel.textContent = "Cancel";
  cancel.onclick = () => d.close();
  d.append(note, cancel);
  d.addEventListener("close", () => stop.abort(), { once: true });
  window.addEventListener(HOSTS_FORGOTTEN, () => stop.abort(), { signal: stop.signal });
  d.showModal();
  try {
    const its = chat ? a.of(chat) : undefined;
    const [m, old] = await Promise.all([import(new URL("./agent-file.js", import.meta.url).href) as Promise<typeof import("./host-agent-file")>, its?.link.client ? lacksVerb(its.link, "agentfile.export") : false]);
    if (!d.open || !d.isConnected || stop.signal.aborted) return;
    // (said here, not once the person has chosen what goes into the file)
    if (old) { note.textContent = olderWords([its!.record.name], "export a chat"); note.setAttribute("role", "status"); cancel.textContent = "Close"; cancel.focus(); return; }
    note.remove(); cancel.remove();
    if (chat) {
      const p = a.of(chat);
      if (!p?.link.client) { d.close(); toast("That chat is no longer connected.", 5000); return; }
      m.exportIt(d, stop, p, chat);
    } else {
      // Closing an import lets the host finish. After sign-out its result belongs to the previous account.
      m.importInto(d, stop, a, (text, ms) => { if (epoch === linkEpoch()) toast(text, ms); }, host);
    }
  } catch {
    if (d.open && d.isConnected) { d.close(); toast("Couldn’t open the agent file window. Try again.", 6000); }
  }
}

/** Import an agent…, from ＋ New chat: on the host chosen in the dialog. */
export const importAgent = () => void openFile();
export function mountAgentFiles(a: Filer) {
  A = a;
  hooks.sideMenuItems.push({ label: "Export…", host: true, shows: (t) => { const p = A!.of(t.id); return !!p?.link.client && p.agent !== "open"; }, run: (t) => void openFile(t.id) });
  hooks.hostPanel.push({ label: "Import an agent…", more: true, run: (id) => void openFile(undefined, id) });
}
