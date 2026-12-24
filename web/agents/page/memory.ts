// The Agents page (web/agents/page.ts): the memory of the person's computers (the next UI only). A window (memory/view.ts),
// a file fetched when it's first opened, from a computer's own page (Memory…) and from Remember on one of the person's
// messages in a chat there, or on the part of it they selected.
import { HOSTS_CHANGED } from "../../workspace/hostlink/hosts";
import { HOSTS_FORGOTTEN, HOSTS_KEY } from "../../workspace/hostlink/sign-out";
import { openMemory } from "../memory/data";
import { toast } from "./dom";
import { hooks } from "./hooks";
import { linkOf, onOurs, openLink, ourHosts } from "./host-live";
import { hostAgents } from "./state";
import { uiNext } from "./ui-flag";

type Mod = typeof import("../memory/view");
type View = import("../memory/view").View;
let view: View | null = null, opening: Promise<View | null> | null = null;

async function load(): Promise<View | null> {
  if (view) return view;
  opening ??= (import(new URL("./memory.js", import.meta.url).href) as Promise<Mod>).then((m) => {
    const memory = openMemory({ hosts: ourHosts, link: linkOf, open: (r) => openLink(r), changed: () => view?.changed() });
    const sync = () => memory.sync();
    onOurs.add(sync);
    window.addEventListener(HOSTS_CHANGED, sync);
    window.addEventListener("storage", (e) => { if (e.key === null || e.key === HOSTS_KEY) sync(); });
    // (signed out, here or in another tab: nothing of it stays on the page, words being typed neither)
    window.addEventListener(HOSTS_FORGOTTEN, () => { view?.gone(); sync(); });
    return (view = m.mountMemory({ memory }));
  }, () => { opening = null; return null; });
  return opening;
}
export async function openMemoryWindow(where?: Parameters<View["open"]>[0]) {
  const v = await load();
  if (v) v.open(where); else toast("This couldn't be loaded. Check your connection, then try again.", 5000);
}

if (typeof window !== "undefined" && uiNext()) {
  hooks.hostPanel.push({ label: "Memory…", run: (id) => void openMemoryWindow({ host: id }) });
  hooks.entryNode.push((node, thread, e) => {
    if (e.kind !== "user" || e.marker || e.mode === "note" || !node.matches(".user")) return;
    const host = hostAgents?.about(thread.id)?.host;
    if (!host) return;
    const b = Object.assign(document.createElement("button"), { type: "button", className: "copy-msg remember-msg", textContent: "Remember", title: "Keep this, or the part of it you selected, for the agents there" });
    let part = "";
    // (the selection goes as the button is pressed)
    b.onpointerdown = () => { const s = getSelection(), r = s?.rangeCount ? s.getRangeAt(0) : null; part = r && node.contains(r.commonAncestorContainer) ? s!.toString().trim() : ""; };
    b.onclick = () => { const text = part || e.text; part = ""; void openMemoryWindow({ fresh: { host, text } }); };
    node.append(b);
  });
}
