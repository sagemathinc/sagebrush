// Settings opens from the account menu or, when signed out, from the foot of the sidebar.
// Choices take effect immediately and stay in this browser.
import { row, settingsDialog, tick, note, type Section } from "../om/settings";
import { setTheme, theme, onTheme, type Theme } from "../../workspace/theme";
import { signedInHere } from "../../workspace/signed-in";
import { HOSTS_KEY } from "../../workspace/hostlink/sign-out";
import { DICTATION_COPY, dictationOn, onDictationChange, setDictation } from "../dictation";
import { onTermLook, setTermLook, termLook, type TermLook } from "./host-term";
import { dictation } from "./state";
import { uiNext } from "./ui-flag";

const CSS = `
.set-seg { display: inline-flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; font-size: 13.5px; }
dialog.om-set-dlg .set-seg label { position: relative; display: block; padding: 5px 13px; }
.set-seg label + label { border-left: 1px solid var(--line); }
dialog.om-set-dlg .set-seg input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: inherit; }
.set-seg label:has(input:checked) { background: var(--accent2); color: var(--on-accent); }
@media (forced-colors: active) { .set-seg label:has(input:checked) { text-decoration: underline 2px; text-underline-offset: 3px; } }
.set-seg label:has(input:focus-visible) { outline: 2px solid var(--ink); outline-offset: -3px; }
`;
const styled = () => { if (!document.getElementById("sb-set-css")) document.head.append(Object.assign(document.createElement("style"), { id: "sb-set-css", textContent: CSS })); };

/** One of a few, side by side. */
function oneOf<T extends string>(label: string, of: [T, string][], now: T, set: (v: T) => void): HTMLElement {
  const box = Object.assign(document.createElement("div"), { className: "set-seg" });
  box.setAttribute("role", "radiogroup"); box.setAttribute("aria-label", label);
  for (const [value, text] of of) {
    const i = Object.assign(document.createElement("input"), { type: "radio", name: `set-${label}`, value, checked: value === now });
    i.onchange = () => { if (i.checked) set(value); };
    const l = document.createElement("label"); l.append(i, text); box.append(l);
  }
  return box;
}
const hasHosts = () => { try { return (JSON.parse(localStorage.getItem(HOSTS_KEY) ?? "[]") as unknown[]).length > 0; } catch { return false; } };

export function openSettings(returnTo: () => HTMLElement | null) {
  styled();
  document.body.classList.remove("nav-open");
  const look = oneOf<Theme>("Appearance", [["light", "Light"], ["dark", "Dark"], ["system", "System"]], theme(), setTheme);
  const sections: Section[] = [{ title: "Appearance", body: [row(look)] }];
  const terminal = hasHosts() ? oneOf<TermLook>("Terminal", [["light", "Light"], ["dark", "Dark"], ["page", "As the page"]], termLook(), setTermLook) : null;
  if (terminal) sections.push({ title: "Terminal", body: [row(terminal)] });
  // (turned off while it listens: it stops, and what was heard is in the draft, as by its own Turn off)
  const voice = (on: boolean) => { if (!on) dictation.finish(); setDictation(on); };
  if (dictation?.available) sections.push({ title: "Voice", body: [tick("set-voice", "Dictate with the microphone by Send", dictationOn(), voice), note(DICTATION_COPY.ask)] });
  // (each host's own, in Activity: page/activity.ts)
  const act = document.getElementById("activity-btn");
  if (act && !act.hidden && hasHosts()) sections.push({ title: "Wake-ups", body: [row("How often your agents may start by themselves, on each host", Object.assign(document.createElement("button"), { type: "button", className: "om-change", textContent: "Activity…", onclick: () => { d.close(); act.click(); } }))] });
  const d: HTMLDialogElement = settingsDialog(sections, returnTo, "Settings");
  // (changed in another tab meanwhile)
  const off = onTheme(() => { for (const i of look.querySelectorAll("input")) i.checked = i.value === theme(); });
  const mic = d.querySelector<HTMLInputElement>(".set-voice");
  if (mic) d.addEventListener("close", onDictationChange(() => { mic.checked = dictationOn(); }));
  if (terminal) {
    const refresh = () => { for (const i of terminal.querySelectorAll("input")) i.checked = i.value === termLook(); };
    onTermLook.add(refresh);
    d.addEventListener("close", () => onTermLook.delete(refresh));
  }
  d.addEventListener("close", off);
  d.querySelector<HTMLElement>("input:checked")?.focus();
}

/** Its row at the sidebar's foot: for who has no account's menu to open it from. */
export function mountSettings() {
  const b = document.getElementById("side-settings");
  if (!b || !uiNext()) return;
  b.onclick = () => openSettings(() => b);
  // Match the first paint while the account is being read.
  b.hidden = !!signedInHere();
}

/** Once the site has answered, the menu itself decides, even if the last sign-in is still remembered. */
export function settingsInMenu(shown: boolean) {
  const b = document.getElementById("side-settings");
  if (b && uiNext()) b.hidden = shown;
}
