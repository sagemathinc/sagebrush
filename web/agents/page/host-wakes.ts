// How often a host's agents may be started by what they watch or have on a schedule, in its own window (host-page.ts,
// Details): how many wakes a day, changed here; how many were used; and all of them paused. What is shown is what the
// host says (sensor.list), asked for as Details is opened and again when it says that something changed. A number being
// typed is the person's: no answer replaces it.
import { toast } from "./dom";
import { callerOf, type HostLink } from "./host-live";
import { why } from "../../workspace/hostlink/host-chats";
import { NO_METHOD } from "../window/computers";
import type { Budget } from "../activity/data";

/** What the limit is for, and what raising it does. */
export const WAKES_ARE = "What your agents watch, and their schedules, can start them while you're away. Each wake starts a turn, which uses your subscription or costs money. A higher number breaks nothing.";
const MOST = 100_000;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const num = (n: number) => n.toLocaleString("en");

export function wakesOf(link: HostLink) {
  const host = link.record.name, h = callerOf(link);
  const box = el("input", { type: "text", inputMode: "numeric", autocomplete: "off", disabled: true });
  box.setAttribute("aria-label", `Wakes a day on ${host}, at most`);
  const press = (textContent: string, onclick: () => void) => el("button", { type: "button", textContent, onclick, disabled: true });
  // (each chat on a paid model has its own limit within the host's; a host from before it has none, and no line for it)
  const paid = el("input", { type: "text", inputMode: "numeric", autocomplete: "off", disabled: true }), setPaid = press("Set", () => void typed(paid));
  paid.setAttribute("aria-label", `Wakes a day on ${host} for each chat with a paid OpenRouter model, at most`);
  const paidRow = el("div", { className: "hp-wakes-paid", hidden: true }, el("div", { className: "hp-wakes-set" }, "At most", paid, setPaid), el("small", { textContent: "for each chat with a paid OpenRouter model, within the number above." }));
  // (asked for on a host that hasn't it: said here, and no other number gets the caret)
  const noPaid = el("small", { className: "hp-wakes-old", hidden: true, tabIndex: -1, textContent: `${host} runs an older host program, which has no limit for each paid chat. Update it there to set one.` });
  const set = press("Set", () => void typed(box)), more = press("1,000 more for 24 hours", () => void change({ raise: true })), usual = press("Usual number", () => void change({ daily: null }));
  const used = el("small"), said = el("small", { className: "ha-note" }), pause = el("input", { type: "checkbox", disabled: true });
  said.setAttribute("role", "status");
  let now: { budget: Budget; paused: boolean } | null = null, busy = false, asked = 0, changes = 0, wants: HTMLInputElement | null = null, gen = -1;
  /** the boxes the person is typing in */
  const typing = new Set<HTMLInputElement>();
  /** it was asked for: so it is again on each new connection */
  let shown = false;
  /** the person's number, or the host's own, without what was allowed for 24 hours */
  const daily = (b: Budget) => b.daily ?? b.limit - (b.raised ?? 0);

  function draw() {
    if (shown && link.client && link.gen !== gen) void read();
    const on = !!now && !!link.client && !busy;
    // (the box keeps the caret while it's saved)
    for (const b of [box, paid]) { b.disabled = !now || !link.client; b.readOnly = busy; }
    for (const b of [set, setPaid, more, usual]) b.disabled = !on;
    pause.disabled = !on;
    if (now) {
      const { budget: b } = now, extra = b.limit - daily(b);
      if (!typing.has(box)) box.value = String(daily(b));
      paidRow.hidden = b.paidDaily === undefined;
      if (!paidRow.hidden) noPaid.hidden = true;
      if (!typing.has(paid)) paid.value = String(b.paidDaily ?? "");
      used.textContent = `${num(b.used)} used in the last 24 hours${extra > 0 ? `, of ${num(b.limit)}: ${num(extra)} more are allowed for now` : ""}.`;
      pause.checked = now.paused;
      usual.hidden = b.daily === null;
    } else used.textContent = link.client ? "…" : `Shown when ${host} is connected.`;
  }
  async function read() {
    const c = link.client, mine = ++asked, was = changes;
    shown = true; gen = link.gen;
    if (!c) return draw();
    const r = await c.call("sensor.list", {});
    // (one asked for later, or begun before a change made here, says nothing any more)
    if (mine !== asked || was !== changes || link.client !== c) return;
    const l = r.result as { budget?: Budget; paused?: unknown } | undefined;
    if (l && Number.isSafeInteger(l.budget?.limit)) { now = { budget: l.budget!, paused: l.paused === true }; said.textContent = ""; }
    else { now = null; draw(); used.textContent = r.error?.code === NO_METHOD ? `${host} runs an older host program, which has no such limit. Update it there.` : `Not read from ${host}: ${why(r)}.`; return; }
    draw();
    const w = wants; wants = null;
    if (w === paid && paidRow.hidden) { noPaid.hidden = false; noPaid.scrollIntoView({ block: "nearest" }); noPaid.focus(); }
    else if (w) { w.focus(); w.select(); }
  }
  /** One change, sent; false: the host doesn't have it, which is said. */
  async function send(verb: string, p: object, done: (r: any) => void) {
    busy = true; changes++; said.textContent = ""; draw();
    const r = await h.call(verb, p);
    busy = false; changes++;
    if (r.result) done(r.result); else said.textContent = `Not changed: ${why(r)}.`;
    draw();
    // (no answer: it may have been done all the same)
    if (!r.result) { const words = said.textContent; await read(); said.textContent = words; }
    return !!r.result;
  }
  const change = (p: { daily?: number | null; paidDaily?: number; raise?: true }) => send("sensor.budget", p, (r: { budget: Budget }) => {
    typing.delete("paidDaily" in p ? paid : box); now = { ...now!, budget: r.budget };
    said.textContent = "paidDaily" in p ? `Saved: ${num(r.budget.paidDaily ?? 0)} for each of those chats.` : `Saved: ${num(r.budget.limit)} for now.`;
  });
  function typed(b: HTMLInputElement) {
    const t = b.value.trim().replace(/,/g, ""), n = Number(t), least = b === paid ? 100 : 1;
    if (!/^\d+$/.test(t) || n < least || n > MOST) { said.textContent = `Give a whole number from ${least} to ${num(MOST)}.`; b.focus(); return; }
    return change(b === paid ? { paidDaily: n } : { daily: n });
  }
  for (const b of [box, paid]) {
    b.oninput = () => { typing.add(b); };
    b.onkeydown = (e) => {
      if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); if (!set.disabled) void typed(b); }
      // (Escape gives back the number that holds, and leaves the window open)
      else if (e.key === "Escape" && typing.has(b)) { e.preventDefault(); e.stopPropagation(); typing.delete(b); said.textContent = ""; draw(); }
    };
  }
  pause.onchange = async () => {
    const on = pause.checked;
    if (await send("sensor.pause", { paused: on }, () => { now = { ...now!, paused: on }; })) toast(on ? `Nothing on ${host} wakes an agent until you untick this. What comes up is kept.` : `Wake-ups on ${host} are on again.`, 5000);
  };
  return {
    el: el("dd", { className: "hp-wakes" }, el("div", { className: "hp-wakes-set" }, "At most", box, set), used, el("small", { textContent: WAKES_ARE }), el("div", { className: "hp-wakes-more" }, more, usual), paidRow, noPaid,
      el("label", { className: "clq-tick" }, pause, el("span", {}, "Pause all wake-ups", el("small", { textContent: "What comes up is kept until you untick this." }))), said),
    draw, read,
    /** the caret in the number, once it's known; `its`: in the one for each chat on a paid model */
    focus: (its = false) => { wants = its ? paid : box; },
    told: (method: string) => { if (method === "sensor.changed" && now && !busy) void read(); },
  };
}
