// The Agents page: keys for open models typed in this browser while nobody was signed in, once somebody is. The page asks
// once whether their account should use them (om/kept-for.ts has whose each key is); not answered, or not now, the key's row
// in the model picker offers it. Asked with the page in view and nothing else open over it.
import { ASKED, askedBefore, nowAsked, placeOld, takeKeys, typedBefore } from "../om/kept-for";
import { onWhose, whoseNow } from "../../workspace/signed-in";
import { el } from "../window/window";

const SOON_MS = 1500;
let timer: ReturnType<typeof setTimeout> | undefined;
const nameOf = (slot: string) => { if (slot === "openrouter") return "OpenRouter"; try { return new URL(slot).host; } catch { return slot; } };
function look(): void {
  clearTimeout(timer);
  if (askedBefore() || !typedBefore().length) return;
  timer = setTimeout(() => (document.visibilityState === "hidden" || document.querySelector("dialog[open]") ? look() : ask()), SOON_MS);
}
function ask(): void {
  const slots = typedBefore(), whose = whoseNow();
  if (askedBefore() || !slots.length) return;
  const one = slots.length === 1, names = slots.map(nameOf), title = el("h3", "", { id: "sb-mkeys-t", tabIndex: -1 }, one ? "Use the key you typed here?" : "Use the keys you typed here?");
  const say = (label: string, cls: string, run: () => void) => el("button", cls, { type: "button", onclick: () => { if (whoseNow() === whose) { run(); nowAsked(); } d.close(); } }, label);
  const d = el("dialog", "arts-dlg sb-hosts-dlg sb-mkeys", { "aria-labelledby": "sb-mkeys-t", "aria-describedby": "sb-mkeys-p" }, title,
    el("p", "", { id: "sb-mkeys-p" }, `${one ? `A key for ${names[0]} was` : `Keys for ${names.slice(0, -1).join(", ")} and ${names.at(-1)} were`} typed in this browser before you signed in. Should your account use ${one ? "it" : "them"} here? ${one ? "It stays" : "They stay"} in this browser.`),
    el("div", "row", {}, say("Not now", "sb-no", () => {}), " ", say(one ? "Use it" : "Use them", "sb-yes", () => takeKeys(slots))));
  const said = (e: StorageEvent) => { if (e.key === ASKED && askedBefore()) d.close(); }, gone = () => { if (whoseNow() !== whose) d.close(); };
  addEventListener("storage", said); offs.add(gone);
  d.addEventListener("close", () => { removeEventListener("storage", said); offs.delete(gone); d.remove(); if (whoseNow() === whose) nowAsked(); });
  document.body.append(d);
  // (it opens by itself, maybe as they type: no answer has the focus)
  d.showModal(); title.focus();
}
const offs = new Set<() => void>();
/** From here on; `changed`: who is here is known now, or another: what shows something of a key is drawn anew. */
export function watchModelKeys(changed: () => void): void {
  placeOld();
  onWhose(() => { for (const f of [...offs]) f(); changed(); look(); });
  look();
}
