// The Agents page (web/agents/page.ts): what the person's agents used, what was paid for it and what a subscription's
// part would cost through the API (the next UI only). A button beside the sidebar's Agents heading and a line in the box a click on a message's tokens opens
// (agent-chat/use-box.ts) open the window (usage/view.ts), a file fetched when it's first opened.
import { HOSTS_CHANGED } from "../../workspace/hostlink/hosts";
import { HOSTS_FORGOTTEN, HOSTS_KEY, hostsHidden } from "../../workspace/hostlink/sign-out";
import type { Thread } from "../../workspace/agent-chat/events";
import { costOf } from "../../workspace/agent-chat/prices";
import { modelsOf } from "../../workspace/agent-chat/usage";
import type { Turn } from "../usage/data";
import { leaveBoard } from "./board";
import { $, toast } from "./dom";
import { fileMode, showChat } from "./home";
import { hooks } from "./hooks";
import { linkOf, onOurs, openLink, ourHosts } from "./host-live";
import { openPricesSoon } from "./open-models";
import { drawAnew } from "./render";
import { current, state } from "./session";
import { hostAgents } from "./state";
import { uiNext } from "./ui-flag";

type Data = typeof import("../usage/data");
type Mod = typeof import("../usage/view") & Pick<Data, "openUsage">;
type View = import("../usage/view").View;
let usage: import("../usage/data").Usage | null = null, view: View | null = null, opening: Promise<View | null> | null = null, forgotten = 0, side: HTMLButtonElement;

/** What this browser's own chats used, turn by turn (a computer's chats are its own to count; the scripted demo's aren't
 *  anyone's). */
function* mine(): Generator<Turn> {
  for (const t of state.threads) {
    if (hostAgents?.has(t.id)) continue;
    for (const e of t.entries) if (e.kind === "turn" && (e.models?.length || (e.usage && e.agent))) yield { chat: t.id, agent: e.agent ?? "", at: e.finished ?? e.started, event: { models: e.models, usage: e.usage, paid: e.paid }, model: e.info?.model };
  }
}
/** Whether a turn here ran on a model of OpenRouter's whose cost it didn't say, with no price of it kept yet. */
const unpriced = (t: Pick<Thread, "entries">) => t.entries.some((e) => e.kind === "turn" && modelsOf(e.models).some((m) => m.from === "openrouter" && costOf(m) === undefined));
/** …or a computer has said of such turns, which it had no price for either. */
const hostUnpriced = () => !!usage?.places().some((p) => p.id && p.answer?.days.some((d) => d.src === "openrouter" && d.none));
let asking: Promise<void> | null = null;
/** Refresh both the visible window and already drawn turns, whichever asked for prices first. */
function priceOld(threads: Pick<Thread, "entries">[]) {
  if (asking || !(threads.some(unpriced) || hostUnpriced())) return;
  asking = openPricesSoon().then(() => {
    view?.pricesChanged();
    drawAnew();
  }, () => { asking = null; });
}
async function load(): Promise<View | null> {
  if (view) return view;
  opening ??= (import(new URL("./usage.js", import.meta.url).href) as Promise<Mod>).then((m) => { usage = m.openUsage({ hosts: ourHosts, link: linkOf, open: (r) => openLink(r), mine, changed: () => { view?.changed(); priceOld([]); } }); return (view = m.mountUsage({
    usage,
    // (a chat is its own computer's: one that names another's has no name here)
    title: (place, id) => { if (!place) return state.threads.find((t) => t.id === id)?.title ?? null; const l = hostAgents?.about(id); return l?.host === place ? l.title : null; },
    openChat(id) { leaveBoard(id === state.current && !fileMode); if (hostAgents?.about(id)) hostAgents.open(id); else void showChat(id); },
  })); }, () => { opening = null; return null; });
  return opening;
}
async function show() {
  const at = forgotten, v = await load();
  if (at !== forgotten) return;
  if (v) { v.open(); priceOld(state.threads.filter((t) => !hostAgents?.has(t.id))); } else toast("This couldn't be loaded. Check your connection, then try again.", 5000);
}

if (typeof window !== "undefined" && uiNext()) {
  side = Object.assign(document.createElement("button"), { id: "usage-btn", type: "button", hidden: true, title: "Usage and cost" });
  side.setAttribute("aria-label", "Usage and cost"); side.setAttribute("aria-haspopup", "dialog");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), bars = document.createElementNS("http://www.w3.org/2000/svg", "path");
  for (const [k, v] of Object.entries({ viewBox: "0 0 16 16", width: "16", height: "16", fill: "none", stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round", "aria-hidden": "true" })) svg.setAttribute(k, v);
  bars.setAttribute("d", "M3 13.2V9.4M8 13.2V2.8M13 13.2V6.4"); svg.append(bars); side.append(svg);
  side.onclick = () => { document.body.classList.remove("nav-open"); void show(); };
  // (once shown it stays: nothing beside it moves again)
  const row = () => { if (side.hidden && (ourHosts()?.length || !mine().next().done)) side.hidden = false; };
  hooks.start.push(() => { $("#side-agents .sec-h").after(side); row(); });
  hooks.sideRender.push(row);
  // (out of sight for now, or for as long as nobody is signed in: the window and what it had of the hosts go)
  onOurs.add(() => { if (hostsHidden()) { forgotten++; view?.gone(); } row(); });
  const changed = () => { row(); view?.changed(); };
  window.addEventListener(HOSTS_CHANGED, changed);
  window.addEventListener("storage", (e) => { if (e.key === null || e.key === HOSTS_KEY) changed(); });
  // (signed out, here or in another tab: nothing of it stays on the page)
  window.addEventListener(HOSTS_FORGOTTEN, () => { forgotten++; view?.gone(); side.hidden = true; row(); });
  // (the box a click on a turn's tokens opens: a turn of before with no cost gets its estimate)
  document.addEventListener("toggle", (e) => { const d = e.target as HTMLDetailsElement; if (d.open && d.dataset?.k === "meta:tokens") priceOld([current()]); }, true);
  document.addEventListener("click", (e) => { if ((e.target as Element | null)?.closest?.("[data-use-all]")) void show(); });
}
