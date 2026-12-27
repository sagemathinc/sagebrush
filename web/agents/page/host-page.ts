// A host's own window: how it is, who its Claude Code and Codex are signed in as, its version, and what can be done with
// it. Nothing in it moves once it's drawn: each line has its place and its height from the start, whatever comes to be in
// it, and is filled from what was last known here (host-facts.ts), then corrected in place.
//   - Its longer parts, the list of sign-ins and the version with its updates, are shown in its place, as large as it is,
//     with a way back; what's longer scrolls in there.
//   - "Details" (its id, how it's reached, the browsers it's paired with (host-browsers.ts), whether it
//     works with the person's other hosts (host-together.ts), forgetting it) is closed: opened by the person,
//     it makes the window longer below everything else.
import type { ChatSummary } from "../../workspace/hostlink/host-chats";
import { openLink, type HostLink, whyAway } from "./host-live";
import { needsUpdate } from "./host-state";
import { signIns } from "./host-accounts";
import { asYou, NOT_KNOWN } from "../../workspace/hostlink/deployment";
import { pairedBrowsers } from "./host-browsers";
import { factsOf } from "./host-facts";
import { together } from "./host-together";
import { agentsMay } from "./host-names";
import { updatesOf, versionLine } from "./host-update";
import { hooks, saysWaits } from "./hooks";
import { watchWay, wayOf } from "./host-way";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
export type HostView = "main" | "signins" | "updates";
/** …or its main part, with what holds for all its agents open. */
export type HostAt = HostView | "agents";
type Host = { link: HostLink; chats: () => ChatSummary[]; /** "connected", "connecting…", … */ words: () => string; state: () => "on" | "wait" | "off"; create: () => void; terminal: () => void; forget: (d: HTMLDialogElement) => void };

/** The hosts' windows open now: `draw` is told as their chats change (page/host-agents.ts). */
export const panels = new Set<() => void>();
export function openHostPage(d: HTMLDialogElement, h: Host, first: HostAt = "main") {
  const { link } = h, r = link.record, facts = factsOf(link), updates = updatesOf(link), head = d.querySelector("h3")!;
  const views = {} as Record<HostView, HTMLElement>, TITLES: Record<HostView, string> = { main: r.name, signins: `Sign-ins on ${r.name}`, updates: `Version on ${r.name}` };
  let at: HostView = "main", came: HTMLElement | null = null;
  const button = (textContent: string, onclick: () => void, className = "") => el("button", { type: "button", textContent, onclick, className });
  const back = Object.assign(button("‹", () => show("main"), "hp-back"), { title: "Back" });
  back.setAttribute("aria-label", "Back");
  function show(v: HostView) {
    if (v !== at && v !== "main") came = d.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
    at = v;
    head.textContent = TITLES[v];
    back.hidden = v === "main";
    for (const k of Object.keys(views) as HostView[]) { views[k].inert = k !== v; views[k].classList.toggle("on", k === v); }
    if (!d.open) return;
    if (v === "main") { came?.focus(); came = null; } else back.focus();
  }

  const dot = el("span"), state = el("span", { className: "hp-v" }), now = el("p", { className: "hp-now" }), again = button("Try now", () => { void openLink(r, link); draw(); }, "hp-act");
  state.setAttribute("role", "status");
  const signs = el("span", { className: "hp-v", textContent: "Sign-ins" });
  const si = signIns(link, () => show("signins"));
  let words = "";
  const none = el("p", { className: "muted" });
  const version = el("span", { className: "hp-v" }), up = button("Updates…", () => show("updates"), "hp-act"), whole = versionLine(link, d, (t) => { words = t; drawVersion(); });
  function drawVersion() {
    const t = words || facts.version || (link.client ? "…" : "not known");
    version.textContent = t; version.title = words;
    const old = needsUpdate(link);
    up.classList.toggle("new", !!updates.ready || old);
    up.textContent = old || updates.ready ? "Update…" : "Updates…";
    none.textContent = words ? "" : link.client ? "Asking…" : `Shown when ${r.name} is connected.`;
  }

  const id = el("dd", { textContent: r.id }), reached = el("dd"), paired = pairedBrowsers(link, facts), others = together(link), may = agentsMay(link), down = el("p", { className: "muted" });
  // (the way it is now, and how far: asked only while Details is open. Two lines are kept for it, whatever it says)
  reached.style.minHeight = "2lh";
  const drawReached = () => {
    const w = wayOf(r), ms = w?.ms === undefined ? "" : `, ${/[^·]*$/.exec(w.text)![0].trim()} there and back`;
    const t = (w?.way === "direct" ? "straight over the network, encrypted end to end" : r.relay && w?.way !== "near" ? `through the relay ${r.relay.replace(/^wss?:\/\//, "")}, encrypted end to end` : `on this device, port ${link.port?.port ?? r.port}`) + ms;
    if (reached.textContent !== t) reached.textContent = t;
    reached.title = w?.title ?? "";
  };
  let unwatch: (() => void) | undefined;
  const watch = (on: boolean) => { unwatch?.(); unwatch = on ? watchWay(r, drawReached) : undefined; };
  const added = (more: boolean) => hooks.hostPanel.filter((b) => !!b.more === more).map((b) => Object.assign(button(saysWaits(b, r.id), () => { d.close(); b.run(r.id); }), { name: b.label, value: r.id }));
  const details = el("details", { className: "hp-details" }, el("summary", { textContent: "Details" }),
    el("dl", {}, el("dt", { textContent: "Host id" }), id, el("dt", { textContent: "Reached" }), reached, el("dt", { textContent: "Paired with" }), paired.el, el("dt", { textContent: "Other hosts" }), others.el, el("dt", { textContent: "Its agents" }), may.el), paired.note,
    el("div", { className: "row" }, ...added(true), button("Forget this host", () => h.forget(d))), down);

  // (what its agents can reach: both of the ways it may be said have their place at once, so it's as high whichever shows)
  const lines = (l: string[]) => el("p", {}, ...l.map((textContent) => el("span", { textContent }))), plain = lines(asYou("on this host")), other = lines(NOT_KNOWN), no = el("p", { className: "hp-no" });

  views.main = el("section", { className: "hp-main" },
    el("div", { className: "hp-row hp-state" }, dot, state, again), now,
    el("div", { className: "hp-row hp-h" }, signs, button("Manage…", () => show("signins"), "hp-act")),
    ...si.rows,
    el("div", { className: "hp-row hp-ver" }, el("span", { className: "hp-k", textContent: "Version" }), version, up),
    el("div", { className: "hp-reach" }, plain, other, no),
    el("div", { className: "row" }, Object.assign(button("New chat", () => { d.close(); h.create(); }, "primary"), { autofocus: true, title: `A new chat on ${r.name}` }), Object.assign(button("Terminal", () => { d.close(); h.terminal(); }), { title: `Your shell on ${r.name}` }), ...added(false)),
    details);
  details.addEventListener("toggle", () => { watch(details.open); if (details.open) void may.read(); });
  views.signins = el("section", { className: "hp-over" }, si.view);
  views.updates = el("section", { className: "hp-over" }, whole, none);
  const x = Object.assign(button("✕", () => d.close(), "hp-x"), { title: "Close" });
  x.setAttribute("aria-label", "Close");
  d.prepend(el("div", { className: "hp-head" }, back, head, x));
  d.append(el("div", { className: "hp-views" }, views.main, views.signins, views.updates));

  function draw() {
    if (!d.isConnected) return;
    const chats = h.chats(), n = chats.length, working = link.client ? chats.filter((c) => c.running).length : 0, why = h.state() === "off" && link.down && !link.no ? whyAway(r.name, link.down) : "";
    const put = (e: HTMLElement, t: string) => { if (e.textContent !== t) e.textContent = t; }, old = needsUpdate(link), off = h.state() === "off";
    // (a line that is always there: its chats, or, while it's offline, what to do about it)
    put(state, off && !old ? "offline" : h.words());
    put(now, old ? "Its chats show here once it's updated." : !why ? `${n} ${n === 1 ? "chat" : "chats"}${working ? `, ${working} working now` : ""}` : why === whyAway(r.name) && !/^this device/.test(why) ? `Turn ${r.name} on; this page connects by itself.` : `${why[0].toUpperCase()}${why.slice(1)}.`);
    state.title = now.title = why;
    // (what is known of them is from then: never said as if it were now)
    put(signs, off ? "Sign-ins when last connected" : "Sign-ins");
    dot.className = `conn ${h.state()}`;
    // (its place is kept while there's nothing to press)
    again.classList.toggle("off", !!link.client);
    again.disabled = !!link.client || h.state() === "wait";
    // (why it lets this browser in no more, or not yet: there, as nothing is known of it then)
    no.textContent = link.client ? "" : link.no?.text ?? "";
    no.classList.toggle("on", !!no.textContent);
    plain.classList.toggle("on", !no.textContent && facts.deployment === "account");
    other.classList.toggle("on", !no.textContent && !!facts.deployment && facts.deployment !== "account");
    down.textContent = why ? `Offline: ${why}` : "";
    paired.draw(); others.draw(); si.draw(); drawVersion(); drawReached();
  }
  link.state.add(draw); link.notify.add(others.told); link.tried.add(draw); facts.told.add(draw); panels.add(draw);
  d.addEventListener("close", () => { watch(false); link.state.delete(draw); link.notify.delete(others.told); link.tried.delete(draw); facts.told.delete(draw); panels.delete(draw); });
  // (its times, "resets in 14 minutes", go on)
  const ticks = setInterval(draw, 20_000);
  d.addEventListener("close", () => clearInterval(ticks));
  show(first === "agents" ? "main" : first); draw();
  d.showModal();
  if (first === "agents") { details.open = true; may.el.scrollIntoView({ block: "center" }); may.focus(); }
  if (link.client) void facts.afresh(); else { void openLink(r, link); draw(); }
}
