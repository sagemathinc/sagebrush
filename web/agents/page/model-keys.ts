// The Agents page: what this browser has for open models that doesn't say whose it is, or was typed while nobody was signed in
// (om/kept-for.ts offered). Whoever is here now is asked once whether it's theirs; not answered, or not now, the key's row in
// the model picker offers it. Asked with the page in view and nothing else open over it.
import { askedBefore, FULL, nowAsked, offered, onKept, take } from "../om/kept-for";
import { whoseNow } from "../../workspace/signed-in";
import { el } from "../window/window";

const SOON_MS = 1500;
let timer: ReturnType<typeof setTimeout> | undefined;
/** the question's, while it's open: what is kept, or who is here, has changed */
let changed: (() => void) | null = null;
const nameOf = (slot: string) => { if (slot === "openrouter") return "OpenRouter"; try { return new URL(slot).host; } catch { return slot; } };
const list = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(", ")} and ${l.at(-1)}` : l[0]);
const toAsk = () => { const o = offered(); return !askedBefore() && (o.keys.length || o.always.length) ? o : null; };
function look(): void {
  clearTimeout(timer);
  if (changed || !toAsk()) return;
  timer = setTimeout(() => (document.visibilityState === "hidden" || document.querySelector("dialog[open]") ? look() : ask()), SOON_MS);
}
function ask(): void {
  const o = toAsk(), whose = whoseNow();
  if (!o) return;
  const { keys, always } = o, many = keys.length > 1, train = `whose providers may train on your prompts`;
  const title = el("h3", "", { id: "sb-mkeys-t", tabIndex: -1 }, many ? "Are these keys yours?" : keys.length ? "Is this key yours?" : "Is this choice yours?");
  const words = keys.length ? `This browser has ${many ? "keys" : "a key"} for ${list(keys.map(nameOf))} from before${always.length ? `, and “Always allow” for ${list(always)}, ${train}` : ""}.` : `This browser has “Always allow” from before for ${list(always)}, ${train}.`;
  const said = el("p", "sb-mkeys-full", { role: "alert", hidden: true });
  const say = (label: string, cls: string, run: () => boolean) => el("button", cls, { type: "button", onclick: () => { if (whoseNow() === whose && !run()) { said.textContent = FULL; said.hidden = false; return; } d.close(); } }, label);
  const d = el("dialog", "arts-dlg sb-hosts-dlg sb-mkeys", { "aria-labelledby": "sb-mkeys-t", "aria-describedby": "sb-mkeys-p" }, title, el("p", "", { id: "sb-mkeys-p" }, words), said,
    el("div", "row", {}, say("Not now", "sb-no", () => true), " ", say(many || (keys.length && always.length) ? "Use them" : "Use it", "sb-yes", () => take(o))));
  changed = () => { if (whoseNow() !== whose || !toAsk()) d.close(); };
  d.addEventListener("close", () => { changed = null; d.remove(); if (whoseNow() === whose) nowAsked(); else look(); });
  document.body.append(d);
  // (it opens by itself, maybe as they type: no answer has the focus)
  d.showModal(); title.focus();
}
/** From here on; `draw`: who is here is known now, or another, or what is kept has changed: what shows something of a key is
 *  drawn anew. */
export function watchModelKeys(draw: () => void): void {
  onKept(() => { changed?.(); draw(); look(); });
  look();
}
