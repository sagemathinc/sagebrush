// Archiving an agent on a host (host/src/chats/chats.ts): the chat's ⋯ ▸ Archive…, after one question that says what stops,
// and "Archived" at the end of the chat list, closed, where all that can be done with one is to take it back out
// (page/sidebar.ts). If its name was given to another agent meanwhile, a new one is asked for.
import { focusBack } from "../workspace/focus-back";
import { dialogOver } from "./chat-clone";
import { type About, headFor, whoWords } from "./dialog-head";
import { CLOSE_MENUS } from "./page/close-menus";
/** What archiving a chat stops, as its host says. */
export type Stops = { turn: boolean; queued: number; watches: number; sensors: number; jobs: number };
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const and = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);
/** "its turn, 2 watches and 1 job"; "": nothing. */
export const stopsWords = (s: Stops) => and([...(s.turn ? ["its turn"] : []), ...([[s.watches, "watch", "watches"], [s.sensors, "sensor", "sensors"], [s.jobs, "job", "jobs"]] as const).flatMap(([n, one, more]) => (n ? [`${n} ${n === 1 ? one : more}`] : []))]);

function ask<T>(label: string, make: (close: (v: T | null) => void) => { box: HTMLElement; focus: HTMLElement }): Promise<T | null> {
  return new Promise((done) => {
    const from = document.activeElement as HTMLElement | null, none = () => close(null);
    let over = false;
    const close = (v: T | null) => { if (over) return; over = true; removeEventListener(CLOSE_MENUS, none); dlg.remove(); focusBack(() => from, { preventScroll: true }); done(v); };
    const dlg = dialogOver(label, none), { box, focus } = make(close);
    dlg.append(box);
    document.body.append(dlg);
    dlg.showModal();
    addEventListener(CLOSE_MENUS, none);
    focus.focus();
  });
}

/** The one question. */
export async function archiveDialog(about: About, stops: Stops): Promise<boolean> {
  const what = stopsWords(stops), wait = stops.queued;
  return !!(await ask<true>(`Archive: ${whoWords(about)}`, (close) => {
    const go = el("button", { type: "button", className: "primary ca-go", textContent: "Archive", onclick: () => close(true) });
    const box = el("div", { className: "cl-box" }, headFor(el("h2"), "Archive", about),
      el("p", { textContent: "It's off till you take it back out: nothing wakes it, no agent can write to it, and it isn't searched. Its files, messages and name stay." }),
      el("p", { className: "ca-stops", textContent: what ? `This stops ${what}.${stops.watches || stops.sensors || stops.jobs ? " Back out, they're listed, not started again." : ""}` : "Nothing of it runs now." }),
      ...(wait ? [el("p", { className: "cl-err", textContent: `${wait === 1 ? "A message that waits for it isn't" : `${wait} messages that wait for it aren't`} given to it.` })] : []),
      el("div", { className: "cl-foot" }, el("button", { type: "button", textContent: "Cancel", onclick: () => close(null) }), go));
    return { box, focus: go };
  }));
}

/** A new name for one that can't have its own back; null: it stays archived. `why`: its host's words. */
export function newNameDialog(about: About, why: string, was: string): Promise<string | null> {
  return ask<string>(`Take out: ${whoWords(about)}`, (close) => {
    const name = el("input", { type: "text", value: was, className: "ca-name", spellcheck: false, maxLength: 40 });
    name.setAttribute("aria-label", "New name");
    const go = el("button", { type: "submit", className: "primary ca-go", textContent: "Take out" });
    const form = el("form", { className: "cl-box", onsubmit: (e) => { e.preventDefault(); if (name.value.trim()) close(name.value.trim()); } }, headFor(el("h2"), "Take out", about),
      el("p", { className: "ca-why", textContent: `${why[0]!.toUpperCase()}${why.slice(1)}.` }),
      el("dl", {}, el("dt", { textContent: "New name" }), el("dd", {}, name)),
      el("div", { className: "cl-foot" }, el("button", { type: "button", textContent: "Cancel", onclick: () => close(null) }), go));
    return { box: form, focus: name };
  });
}
