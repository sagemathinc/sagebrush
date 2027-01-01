// A host's own window: how it is, who its Claude Code and Codex are signed in as, its version, and what can be done with
// it. Nothing in it moves once it's drawn: each line has its place and its height from the start, whatever comes to be in
// it, and is filled from what was last known here (host-facts.ts), then corrected in place.
//   - Its longer parts, the list of sign-ins and the version with its updates, are shown in its place, as large as it is,
//     with a way back; what's longer scrolls in there.
//   - "Details" (its id, how it's reached, the browsers it's paired with (host-browsers.ts), whether it
//     works with the person's other hosts (host-together.ts), how often its agents may be woken (host-wakes.ts), forgetting it) is closed: opened by the person,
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
import { notesOf } from "./host-notes";
import { wakesOf } from "./host-wakes";
import { updatesOf, versionLine } from "./host-update";
import { hooks, saysWaits } from "./hooks";
import { watchWay, wayOf } from "./host-way";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
export type HostView = "main" | "signins" | "updates";
/** …or its main part, with Details open: at its start, or with the keyboard on one thing in it. */
export type HostAt = HostView | "details" | "wakes" | "paid-wakes" | "pause" | "agents" | "hold" | "message-limit" | "hosts" | "browsers" | "forget";
type Host = { link: HostLink; chats: () => ChatSummary[]; /** "connected", "connecting…", … */ words: () => string; state: () => "on" | "wait" | "off"; create: () => void; terminal: () => void; forget: (d: HTMLDialogElement) => void };

/** The keyboard on `to`, and `to` in sight, though the window's lines are still being filled: until the person does
 *  something there. One that can't be used yet, or not at all (its line says why): on its line meanwhile, never on another. `instead`: what stands
 *  there where a computer has no such thing. */
function aim(d: HTMLDialogElement, to: HTMLElement, instead?: HTMLElement) {
  const its = to.closest("dd") ?? to, there = (e?: HTMLElement) => !!e?.getClientRects().length;
  const go = () => {
    const line = there(instead) ? instead! : its, on = to.matches(":disabled") || !there(to) ? line : to;
    if (on === line) line.tabIndex = -1;
    if (document.activeElement !== on) { on.focus({ preventScroll: true }); if (on instanceof HTMLInputElement && on.type === "text") on.select(); }
    (on === to ? to.closest("label") ?? to : line).scrollIntoView({ block: "center" });
  };
  const seen = new MutationObserver(go), acts = ["pointerdown", "keydown", "wheel", "touchstart"];
  const off = () => { seen.disconnect(); for (const e of acts) d.removeEventListener(e, off, true); };
  for (const e of acts) d.addEventListener(e, off, { capture: true, passive: true });
  d.addEventListener("close", off, { once: true });
  seen.observe(d, { subtree: true, childList: true, attributes: true, attributeFilter: ["disabled", "hidden"] });
  go();
}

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

  const dot = el("span"), state = el("span", { className: "hp-v" }), again = button("Reconnect now", () => { void openLink(r, link); draw(); }, "hp-act");
  state.setAttribute("role", "status");
  const si = signIns(link, () => show("signins"));
  let words = "";
  const none = el("p", { className: "muted" });
  const version = el("span", { className: "hp-v" }), up = button("Updates…", () => show("updates"), "hp-act"), whole = versionLine(link, d, (t) => { words = t; drawVersion(); });
  function drawVersion() {
    const t = words || facts.version || (link.client ? "…" : "not known");
    version.textContent = t; version.title = words;
    const old = needsUpdate(link);
    up.classList.toggle("new", !!updates.ready || old);
    up.textContent = old ? "How to update" : updates.ready ? "Update…" : "Updates…";
    none.textContent = words ? "" : link.client ? "Asking…" : `Shown when ${r.name} is connected.`;
  }

  const id = el("dd", { textContent: r.id }), reached = el("dd"), paired = pairedBrowsers(link, facts), others = together(link), may = agentsMay(link), notes = notesOf(link), wakes = wakesOf(link), down = el("p", { className: "muted" }), forget = button(`Forget ${r.name}`, () => h.forget(d));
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
    el("dl", {}, el("dt", { textContent: "Wakes a day" }), wakes.el, el("dt", { textContent: "Computer id" }), id, el("dt", { textContent: "Reached" }), reached, el("dt", { textContent: "Paired with" }), paired.el, el("dt", { textContent: "Other computers" }), others.el, el("dt", { textContent: "Its agents" }), may.el, el("dt", { textContent: "With messages" }), notes.el), paired.note,
    el("div", { className: "row" }, ...added(true), forget), down);

  // (what its agents can reach: both of the ways it may be said have their place at once, so it's as high whichever shows)
  const lines = (l: string[]) => el("p", {}, ...l.map((textContent) => el("span", { textContent }))), plain = lines(asYou(`on ${r.name}`)), other = lines(NOT_KNOWN), no = el("p", { className: "hp-no" });

  views.main = el("section", { className: "hp-main" },
    el("div", { className: "hp-row hp-state" }, dot, state, again),
    el("div", { className: "hp-row hp-h" }, el("span", { className: "hp-v", textContent: "Sign-ins" }), button("Manage…", () => show("signins"), "hp-act")),
    ...si.rows,
    el("div", { className: "hp-row hp-ver" }, el("span", { className: "hp-k", textContent: "Version" }), version, up),
    el("div", { className: "hp-reach" }, plain, other, no),
    el("div", { className: "row" }, Object.assign(button("New chat", () => { d.close(); h.create(); }, "primary"), { autofocus: true, title: `A new chat on ${r.name}` }), Object.assign(button("Terminal", () => { d.close(); h.terminal(); }), { title: `Your shell on ${r.name}` }), ...added(false)),
    details);
  details.addEventListener("toggle", () => { watch(details.open); if (details.open) { void may.read(); void notes.read(); void wakes.read(); } });
  views.signins = el("section", { className: "hp-over" }, si.view);
  views.updates = el("section", { className: "hp-over" }, whole, none);
  const x = Object.assign(button("✕", () => d.close(), "hp-x"), { title: "Close" });
  x.setAttribute("aria-label", "Close");
  d.prepend(el("div", { className: "hp-head" }, back, head, x));
  d.append(el("div", { className: "hp-views" }, views.main, views.signins, views.updates));

  function draw() {
    if (!d.isConnected) return;
    const chats = h.chats(), n = chats.length, working = link.client ? chats.filter((c) => c.running).length : 0, why = h.state() === "off" && link.down && !link.no ? whyAway(r.name, link.down) : "";
    const t = `${h.words()} · ${n} ${n === 1 ? "chat" : "chats"}${working ? ` (${working} working now)` : ""}${why ? ` · ${why}` : ""}`;
    if (state.textContent !== t) state.textContent = state.title = t;
    dot.className = `conn ${h.state()}`;
    // (its place is kept while there's nothing to press)
    again.classList.toggle("off", !!link.client);
    again.disabled = !!link.client || h.state() === "wait";
    // (why it lets this browser in no more, or not yet: there, as nothing is known of it then)
    no.textContent = link.client ? "" : link.no?.text ?? "";
    no.classList.toggle("on", !!no.textContent);
    plain.classList.toggle("on", !no.textContent && facts.deployment === "account");
    other.classList.toggle("on", !no.textContent && !!facts.deployment && facts.deployment !== "account");
    down.textContent = why ? `Not connected: ${why}` : "";
    paired.draw(); others.draw(); notes.draw(); wakes.draw(); si.draw(); drawVersion(); drawReached();
  }
  link.state.add(draw); link.notify.add(others.told); link.notify.add(wakes.told); link.notify.add(notes.told); link.tried.add(draw); facts.told.add(draw); panels.add(draw);
  d.addEventListener("close", () => { watch(false); link.state.delete(draw); link.notify.delete(others.told); link.notify.delete(wakes.told); link.notify.delete(notes.told); link.tried.delete(draw); facts.told.delete(draw); panels.delete(draw); });
  // (its times, "resets in 14 minutes", go on)
  const ticks = setInterval(draw, 20_000);
  d.addEventListener("close", () => clearInterval(ticks));
  const PARTS: Partial<Record<HostAt, HTMLElement>> = { wakes: wakes.box, "paid-wakes": wakes.paid, pause: wakes.pause, agents: may.reads, hold: may.holds, "message-limit": may.day, hosts: others.box, browsers: paired.el, forget }, part = PARTS[first];
  show(first in views ? first as HostView : "main"); draw();
  d.showModal();
  if (part) { details.open = true; if (part === wakes.paid) wakes.askPaid(); aim(d, part, part === wakes.paid ? wakes.noPaid : undefined); }
  if (first === "details") { details.open = true; details.scrollIntoView({ block: "start" }); details.querySelector("summary")!.focus(); }
  if (link.client) void facts.afresh(); else { void openLink(r, link); draw(); }
}
