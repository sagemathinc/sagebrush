// The Agents page (web/agents/page.ts): what the person's agents used, what was paid for it and what a subscription's
// part would cost through the API (the next UI only). A button beside the sidebar's Agents heading and a line in the box a click on a message's tokens opens
// (agent-chat/use-box.ts) open the window (usage/view.ts), a file fetched when it's first opened.
import { HOSTS_CHANGED } from "../../workspace/hostlink/hosts";
import { HOSTS_FORGOTTEN, HOSTS_KEY, hostsHidden } from "../../workspace/hostlink/sign-out";
import type { Thread } from "../../workspace/agent-chat/events";
import { costOf } from "../../workspace/agent-chat/prices";
import { modelsOf } from "../../workspace/agent-chat/usage";
import type { Turn } from "../usage/data";
import { $, toast } from "./dom";
import { fileMode, leavePlaces, showChat } from "./home";
import { hooks } from "./hooks";
import { factsOf, text } from "./host-facts";
import { linkOf, onOurs, openLink, ourHosts } from "./host-live";
import { leftLine, paidLine } from "../usage/line";
import { type Its, numberOf, weeksFrom } from "../usage/weeks";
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
    usage, computers: { hosts: ourHosts, link: linkOf, open: (r) => openLink(r) },
    // (a chat is its own computer's: one that names another's has no name here)
    title: (place, id) => { if (!place) return state.threads.find((t) => t.id === id)?.title ?? null; const l = hostAgents?.about(id); return l?.host === place ? l.title : null; },
    subs: () => (ourHosts() ?? []).flatMap((r) => factsOf(linkOf(r)).programs.flatMap((p) => (p.installed ? p.accounts : []).flatMap((s) => (s.usage && s.signedIn ? [{ place: r.id, where: r.name, program: p.name, name: s.id === "default" ? `${r.name}'s own` : text(s.id, 64), own: s.id === "default", who: s.who, usage: s.usage }] : [])))),
    closed() { for (const f of watched) f.delete(subsChanged); watched.clear(); },
    openChat(id) { leavePlaces(id === state.current && !fileMode); if (hostAgents?.about(id)) hostAgents.open(id); else void showChat(id); },
  })); }, () => { opening = null; return null; });
  return opening;
}
/** while the window is open, whose facts redraw it */
const watched = new Set<Set<() => void>>(), subsChanged = () => view?.changed();
async function show(for_?: import("../usage/weeks").At) {
  const at = forgotten, v = await load();
  if (at !== forgotten) return;
  // (how much of the subscriptions is used: as it's known, and asked for now)
  if (v) for (const r of ourHosts() ?? []) { const f = factsOf(linkOf(r)); f.told.add(subsChanged); watched.add(f.told); if (linkOf(r).client) void f.afresh(); }
  if (v) { v.open(for_); priceOld(state.threads.filter((t) => !hostAgents?.has(t.id))); } else toast("This couldn't be loaded. Check your connection, then try again.", 5000);
}

/** What was last heard for that line, by computer, and what an open model cost, by computer and model; nothing of it is kept. */
const lines = { its: new Map<string, Its[]>(), paid: new Map<string, string | null>(), clear() { this.its.clear(); this.paid.clear(); } };
hooks.usageLine = ({ record, agent, signIn, model }) => {
  const open = agent === "open", k = JSON.stringify([record.id, model?.id]);
  // (only of computers that are linked now, as in the window: also an answer that comes after one was forgotten)
  const mine = () => ourHosts() ?? [record], linked = () => { const l = mine(); for (const id of lines.its.keys()) if (!l.some((r) => r.id === id)) lines.its.delete(id); return lines.its; };
  const words = () => (open ? lines.paid.get(k) : leftLine(agent === "claude" ? "Claude" : "Codex", numberOf(linked(), { place: record.id, agent, id: signIn }))) ?? "Show usage";
  return {
    t: words(),
    live(say) {
      const at = forgotten;
      if (open ? !model : signIn === undefined) return;
      const d = new Date(), day = (by: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + by).getTime();
      // (its subscription may be signed in on others too, and heard of there since: as the window has it, all that are connected)
      for (const r of open ? [record] : mine()) void (open ? linkOf(r).client?.call("usage.get", { from: day(-6), to: day(1), tz: Intl.DateTimeFormat().resolvedOptions().timeZone }, 30_000) : linkOf(r).client?.call("usage.weeks", {}, 30_000))?.then((x) => {
        // (signed out meanwhile: it's nobody's here)
        if (at !== forgotten || !x.result || !mine().some((h) => h.id === r.id)) return;
        if (open) lines.paid.set(k, paidLine(model!.name, x.result, model!.id)); else lines.its.set(r.id, weeksFrom(x.result, r.name));
        say(words());
      });
    },
    run: () => void show({ place: record.id, agent, ...(open ? {} : { id: signIn }) }),
  };
};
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
  onOurs.add(() => { if (hostsHidden()) { forgotten++; lines.clear(); view?.gone(); } row(); });
  const changed = () => { row(); view?.changed(); };
  window.addEventListener(HOSTS_CHANGED, changed);
  window.addEventListener("storage", (e) => { if (e.key === null || e.key === HOSTS_KEY) changed(); });
  // (signed out, here or in another tab: nothing of it stays on the page)
  window.addEventListener(HOSTS_FORGOTTEN, () => { forgotten++; lines.clear(); view?.gone(); side.hidden = true; row(); });
  // (the box a click on a turn's tokens opens: a turn of before with no cost gets its estimate)
  document.addEventListener("toggle", async (e) => {
    const d = e.target as HTMLDetailsElement;
    if (!d.open || !["meta:time", "meta:tokens"].includes(d.dataset?.k ?? "")) return;
    if (d.dataset.k === "meta:tokens") priceOld([current()]);
    // Keep addresses out of the thread, exports and usage reports. A missing answer leaves just the recorded name.
    const slot = d.querySelector<HTMLElement>("[data-identity]");
    if (!slot) return;
    slot.textContent = ""; // (asked each time it opens: the name may be forgotten since)
    const host = hostAgents?.about(current().id)?.host, record = ourHosts()?.find((h) => h.id === host);
    if (!record) return;
    const link = linkOf(record), client = link.client;
    if (!client) return;
    const r = await client.call("accounts.who", { identity: slot.dataset.identity });
    const who = text((r.result as { who?: unknown } | undefined)?.who, 120);
    if (who && d.open && slot.isConnected && client === link.client) slot.textContent = ` · ${who}`;
  }, true);
  document.addEventListener("click", (e) => { if ((e.target as Element | null)?.closest?.("[data-use-all]")) void show(); });
  boxesOver();
}

/** What a click on a turn's time or tokens opens lies over the page (index.html): over its line where there's no room under
 *  it, and within the messages' width; shut by a press anywhere else, and by Escape. */
function boxesOver() {
  const OPEN = 'details.meta[open][data-k^="meta:"]', log = $("#log");
  // (before the messages' own listener, which looks where their end is: render.ts mountToEnd)
  document.addEventListener("toggle", (e) => {
    const d = e.target as HTMLElement;
    if (!d.matches?.(OPEN) || !log.contains(d)) return;
    const box = d.lastElementChild as HTMLElement, line = d.parentElement!.getBoundingClientRect(), all = log.getBoundingClientRect();
    d.classList.remove("over"); box.style.marginLeft = "";
    const r = box.getBoundingClientRect(), at = d.getBoundingClientRect();
    d.classList.toggle("over", r.bottom > all.bottom - 4 && at.top - r.height - 10 > all.top);
    if (r.right > line.right) box.style.marginLeft = `${Math.max(line.left - r.left, line.right - r.right)}px`;
  }, true);
  document.addEventListener("pointerdown", (e) => { for (const d of log.querySelectorAll<HTMLDetailsElement>(OPEN)) if (!d.contains(e.target as Node)) d.open = false; }, true);
  document.addEventListener("keydown", (e) => {
    const d = e.key === "Escape" ? document.activeElement?.closest<HTMLDetailsElement>(OPEN) : null;
    if (!d) return;
    e.preventDefault(); e.stopPropagation();
    d.open = false; d.querySelector("summary")!.focus();
  }, true);
}
