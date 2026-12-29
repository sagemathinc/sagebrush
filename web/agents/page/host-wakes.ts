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
/** A whole number as it was typed, also as it's written here: 5,000. Null: anything else, 1,5 too. */
const whole = (s: string) => (/^(\d+|\d{1,3}(,\d{3})+)$/.test(s.trim()) ? Number(s.replace(/,/g, "")) : null);
const num = (n: number) => n.toLocaleString("en");

export function wakesOf(link: HostLink) {
  const host = link.record.name, h = callerOf(link);
  const box = el("input", { type: "text", inputMode: "numeric", autocomplete: "off", disabled: true });
  box.setAttribute("aria-label", `Wakes a day on ${host}, at most`);
  const press = (textContent: string, onclick: () => void) => el("button", { type: "button", textContent, onclick, disabled: true });
  const set = press("Set", () => void typed()), more = press("1,000 more for 24 hours", () => void change({ raise: true })), usual = press("Usual number", () => void change({ daily: null }));
  const used = el("small"), said = el("small", { className: "ha-note" }), pause = el("input", { type: "checkbox", disabled: true });
  said.setAttribute("role", "status");
  let now: { budget: Budget; paused: boolean } | null = null, typing = false, busy = false, asked = 0, changes = 0, gen = -1;
  /** why there is no number, once it was asked for; and whether something changed there while a change of ours was sent */
  let none = "", missed = false;
  /** it was asked for: so it is again on each new connection */
  let shown = false;
  /** the person's number, or the host's own, without what was allowed for 24 hours */
  const daily = (b: Budget) => b.daily ?? b.limit - (b.raised ?? 0);

  function draw() {
    if (shown && link.client && link.gen !== gen) void read();
    const on = !!now && !!link.client && !busy;
    // (the box keeps the caret while it's saved)
    box.disabled = !now || !link.client; box.readOnly = busy;
    for (const b of [set, more, usual]) b.disabled = !on;
    pause.disabled = !on;
    if (now) {
      const { budget: b } = now, extra = b.limit - daily(b);
      if (!typing) box.value = String(daily(b));
      used.textContent = `${num(b.used)} used in the last 24 hours${extra > 0 ? `, of ${num(b.limit)}: ${num(extra)} more are allowed for now` : ""}.`;
      pause.checked = now.paused;
      usual.hidden = b.daily === null;
    } else used.textContent = link.client ? none || "…" : `Shown when ${host} is connected.`;
  }
  async function read() {
    const c = link.client, mine = ++asked, was = changes;
    shown = true; gen = link.gen;
    if (!c) { none = ""; return draw(); }
    const r = await c.call("sensor.list", {});
    // (one asked for later, or begun before a change made here, says nothing any more)
    if (mine !== asked || link.client !== c) return;
    if (was !== changes) { if (busy) missed = true; else void read(); return; }
    const l = r.result as { budget?: Budget; paused?: unknown } | undefined;
    if (l && Number.isSafeInteger(l.budget?.limit)) {
      // (what was said of a change made here goes once the number is another)
      if (now?.budget.limit !== l.budget!.limit) said.textContent = "";
      now = { budget: l.budget!, paused: l.paused === true }; none = "";
    } else { now = null; none = r.error?.code === NO_METHOD ? `${host} runs an older host program, which has no such limit. Update it there.` : `Not read from ${host}: ${why(r)}.`; }
    draw();
  }
  /** One change, sent; false: the host doesn't have it, which is said. */
  async function send(verb: string, p: object, done: (r: any) => void) {
    busy = true; changes++; said.textContent = ""; draw();
    const r = await h.call(verb, p);
    busy = false; changes++;
    if (r.result) done(r.result); else said.textContent = `Not changed: ${why(r)}.`;
    draw();
    // (no answer: it may have been done all the same)
    if (!r.result) { missed = false; const words = said.textContent; await read(); said.textContent = words; }
    else if (missed) { missed = false; void read(); }
    return !!r.result;
  }
  const change = (p: { daily?: number | null; raise?: true }) => send("sensor.budget", p, (r: { budget: Budget }) => { typing = false; now = { ...now!, budget: r.budget }; said.textContent = `Saved: ${num(r.budget.limit)} for now.`; });
  function typed() {
    const n = whole(box.value);
    if (n === null || n < 1 || n > MOST) { said.textContent = `Give a whole number from 1 to ${num(MOST)}.`; box.focus(); return; }
    return change({ daily: n });
  }
  box.oninput = () => { typing = true; };
  box.onkeydown = (e) => {
    if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); if (!set.disabled) void typed(); }
    // (Escape gives back the number that holds, and leaves the window open)
    else if (e.key === "Escape" && typing) { e.preventDefault(); e.stopPropagation(); typing = false; said.textContent = ""; draw(); }
  };
  pause.onchange = async () => {
    const on = pause.checked;
    if (await send("sensor.pause", { paused: on }, () => { now = { ...now!, paused: on }; })) toast(on ? `Nothing on ${host} wakes an agent until you untick this. What comes up is kept.` : `Wake-ups on ${host} are on again.`, 5000);
  };
  return {
    el: el("dd", { className: "hp-wakes" }, el("div", { className: "hp-wakes-set" }, "At most", box, set), used, el("small", { textContent: WAKES_ARE }), el("div", { className: "hp-wakes-more" }, more, usual),
      el("label", { className: "clq-tick" }, pause, el("span", {}, "Pause all wake-ups", el("small", { textContent: "What comes up is kept until you untick this." }))), said),
    draw, read,
    /** its controls, to go to */
    box, pause,
    told: (method: string) => { if (method !== "sensor.changed" || !now) return; if (busy) missed = true; else void read(); },
  };
}
