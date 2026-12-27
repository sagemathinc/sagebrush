// The menu of a text file's ⋯ (text-history.ts moreButton): TimeTravel.
import { everywhereOn } from "../workspace/tt-on";
import type { MenuLook, TextHistory } from "./text-history";

let open: { b: HTMLButtonElement; close(): void } | null = null;
/** Opens it below `b`, or closes it. `keys`: opened from the keyboard. */
export function moreMenu(b: HTMLButtonElement, h: Pick<TextHistory, "shown" | "show">, cls: MenuLook, keys: boolean) {
  const was = open?.b;
  open?.close();
  if (was === b || !b.isConnected) return;
  const menu = Object.assign(document.createElement("div"), { className: cls.menu });
  const close = () => { menu.remove(); open = null; b.setAttribute("aria-expanded", "false"); removeEventListener("pointerdown", away, true); removeEventListener("keydown", key, true); };
  const away = (e: Event) => { if (!b.isConnected || !(menu.contains(e.target as Node) || b.contains(e.target as Node))) close(); };
  const key = (e: KeyboardEvent) => { if (e.key === "Escape" || e.key === "Tab") { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); } close(); b.focus(); } };
  menu.setAttribute("role", "menu");
  if (cls.css) menu.style.cssText = cls.css;
  const it = Object.assign(document.createElement("button"), { type: "button", textContent: "TimeTravel", title: `Every past version of this file${everywhereOn() ? "" : " edited here (kept in this browser)"}: look at one, or go back to it` });
  it.setAttribute("role", "menuitem"); it.setAttribute("aria-pressed", String(h.shown)); it.dataset.f = "timetravel";
  it.onclick = () => { close(); void h.show(!h.shown); };
  menu.append(it);
  document.body.append(menu);
  const r = b.getBoundingClientRect();
  menu.style.top = `${r.bottom + 4}px`;
  menu.style.left = `${Math.max(4, Math.min(r.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 4))}px`;
  b.setAttribute("aria-expanded", "true");
  addEventListener("pointerdown", away, true); addEventListener("keydown", key, true);
  if (keys) it.focus();
  open = { b, close };
}
