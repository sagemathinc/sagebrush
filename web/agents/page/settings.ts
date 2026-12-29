// Settings opens from the account menu or, when signed out, from the foot of the sidebar.
// Choices take effect immediately and stay in this browser.
import { row, settingsDialog, tick, note, type Section } from "../om/settings";
import { setTheme, theme, onTheme, type Theme } from "../../workspace/theme";
import { HOSTS_FORGOTTEN, HOSTS_KEY, hostsHidden } from "../../workspace/hostlink/sign-out";
import { SIGNED_IN_EVENT, SIGNED_IN_KEY, signedInHere } from "../../workspace/signed-in";
import { DICTATION_COPY, dictationOn, onDictationChange, setDictation } from "../dictation";
import { onTermLook, setTermLook, termLook, type TermLook } from "./host-term";
import { hostRecords } from "../../workspace/hostlink/hosts";
import { findBox } from "./settings-box";
import { allSettings } from "./settings-list";
import { dictation, hostAgents } from "./state";
import { uiNext } from "./ui-flag";

const CSS = `
dialog.om-set-dlg .om-set-sec h3 { overflow-wrap: anywhere; }
.set-seg { display: inline-flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; font-size: 13.5px; }
dialog.om-set-dlg .set-seg label { position: relative; display: block; padding: 5px 13px; }
.set-seg label + label { border-left: 1px solid var(--line); }
dialog.om-set-dlg .set-seg input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: inherit; }
.set-seg label:has(input:checked) { background: var(--accent2); color: var(--on-accent); }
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
  // (each host's own, in its window: host-page.ts)
  const away = (go: () => void) => { d.addEventListener("close", go, { once: true }); d.close(); };
  if (hostAgents && !hostsHidden()) for (const h of hostRecords()) sections.push({ title: h.name, body: [row("Wakes a day, sign-ins, version, what its agents may do", Object.assign(document.createElement("button"), { type: "button", className: "om-change", textContent: "Open…", title: `The settings of ${h.name}`, onclick: () => away(() => hostAgents!.panel(h.id, "details")) }))] });
  const d: HTMLDialogElement = settingsDialog(sections, returnTo, "Settings");
  const to = findBox(d, () => {
    const mic = d.querySelector<HTMLElement>(".set-voice");
    return allSettings([
      { name: "Appearance", where: "Settings", also: "dark light mode theme color colour colors night system look", go: () => to(look) },
      ...(terminal ? [{ name: "Terminal colours", where: "Settings", also: "dark light theme colors shell console", go: () => to(terminal) }] : []),
      ...(mic ? [{ name: "Voice", where: "Settings", also: "dictation dictate microphone mic speak speech talk", go: () => to(mic) }] : []),
    ]).map((x) => (x.where === "Settings" ? x : { ...x, go: () => away(x.go) }));
  });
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
  // (signed out: the names of an account's computers go)
  const gone = () => d.close();
  addEventListener(HOSTS_FORGOTTEN, gone); d.addEventListener("close", () => removeEventListener(HOSTS_FORGOTTEN, gone));
  d.querySelector<HTMLElement>("input:checked")?.focus();
}

/** Its row at the sidebar's foot: for who has no account's menu to open it from. */
export function mountSettings() {
  const b = document.getElementById("side-settings");
  if (!b || !uiNext()) return;
  b.onclick = () => openSettings(() => b);
  const draw = () => { b.hidden = !!signedInHere(); };
  draw();
  addEventListener(SIGNED_IN_EVENT, draw);
  addEventListener("storage", (e) => { if (e.key === SIGNED_IN_KEY || e.key === null) draw(); });
}
