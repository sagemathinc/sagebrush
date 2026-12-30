// The Settings window, a file of its own that the page fetches when it's first opened (page/settings.ts, which hands in what
// it reads and changes there). Choices take effect at once and stay in this browser.
import { note, row, settingsDialog, tick, type Section } from "../om/settings";
import type { Theme } from "../../workspace/theme";
import type { TermLook } from "../page/host-term";
import type { NOTICES, noticeChoice } from "../page/notices";
import { findBox } from "./box";
import { allSettings, type Live } from "./list";

/** A choice kept by the page: what it is, a new one, and being told of one made elsewhere (its answer ends that). */
type Kept<T> = { now: () => T; set: (v: T) => void; on: (f: () => void) => () => void };
export type Parts = {
  theme: Kept<Theme>;
  /** null: no terminal to colour, no microphone to listen */
  terminal: Kept<TermLook> | null;
  voice: (Kept<boolean> & { about: string }) | null;
  /** desktop notifications (page/notices.ts) */
  notices: { choice: typeof noticeChoice; words: typeof NOTICES };
  live: () => Live;
  /** told when what `live` says may be another: another chat shown, its agent's line drawn. Its answer ends that */
  changed: (f: () => void) => () => void;
};

const CSS = `
dialog.om-set-dlg .om-set-sec h3 { overflow-wrap: anywhere; }
dialog.om-set-dlg .om-set-body > [hidden] { display: none; }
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

export function openSettings(p: Parts, returnTo: () => HTMLElement | null): HTMLDialogElement {
  styled();
  const look = oneOf<Theme>("Appearance", [["light", "Light"], ["dark", "Dark"], ["system", "System"]], p.theme.now(), p.theme.set);
  const sections: Section[] = [{ title: "Appearance", body: [row(look)] }];
  const terminal = p.terminal && oneOf<TermLook>("Terminal", [["light", "Light"], ["dark", "Dark"], ["page", "As the page"]], p.terminal.now(), p.terminal.set);
  if (terminal) sections.push({ title: "Terminal", body: [row(terminal)] });
  const mic = p.voice && tick("set-voice", "Dictate with the microphone by Send", p.voice.now(), p.voice.set);
  if (mic) sections.push({ title: "Voice", body: [mic, note(p.voice!.about)] });
  // (turned on, the browser asks: the box is ticked once it allowed them)
  const { choice: tells, words } = p.notices, may = tells.can();
  const desk = tick("set-notices", words.on, tells.now(), (on) => { bell.checked = tells.now(); tells.set(on); }), bell = desk.querySelector("input")!, quiet = tick("set-notices-hide", words.hide, tells.hidden(), tells.hide), says = note("");
  says.setAttribute("role", "status");
  const drawTells = () => { bell.checked = tells.now(); bell.disabled = !may; quiet.querySelector("input")!.checked = tells.hidden(); quiet.hidden = !tells.now(); says.textContent = tells.says(); says.hidden = !says.textContent; };
  drawTells();
  sections.push({ title: "Notifications", body: [desk, says, quiet] });
  // (each host's own, in its window: page/host-page.ts)
  const away = (go: () => void) => { d.addEventListener("close", go, { once: true }); d.close(); };
  const { hosts, hostAgents } = p.live();
  if (hostAgents) for (const h of hosts) sections.push({ title: h.name, body: [row("Wakes a day, sign-ins, version, what its agents may do", Object.assign(document.createElement("button"), { type: "button", className: "om-change", textContent: "Open…", title: `The settings of ${h.name}`, onclick: () => away(() => hostAgents.panel(h.id, "details")) }))] });
  const d = settingsDialog(sections, returnTo, "Settings");
  const to = findBox(d, () => allSettings([
    { name: "Appearance", where: "Settings", also: "dark light mode theme color colour colors night system look", go: () => to(look) },
    ...(terminal ? [{ name: "Terminal colours", where: "Settings", also: "dark light theme colors shell console", go: () => to(terminal) }] : []),
    ...(mic ? [{ name: "Voice", where: "Settings", also: "dictation dictate microphone mic speak speech talk", go: () => to(mic) }] : []),
    { name: "Notifications", where: "Settings", also: "desktop notify notice alert tell ask question hide text locked screen turn on off sound open tab server push service", go: () => to(desk) },
  ], p.live()).map((x) => (x.where === "Settings" ? x : { ...x, go: () => away(x.go) })), p.changed);
  // (changed elsewhere meanwhile: in another tab, or by the microphone's own Turn off)
  const pick = <T extends string>(box: HTMLElement, k: Kept<T>) => k.on(() => { for (const i of box.querySelectorAll("input")) i.checked = i.value === k.now(); });
  const offs = [tells.on(drawTells), pick(look, p.theme), ...(terminal ? [pick(terminal, p.terminal!)] : []), ...(mic ? [p.voice!.on(() => { mic.querySelector("input")!.checked = p.voice!.now(); })] : [])];
  d.addEventListener("close", () => { for (const off of offs) off(); });
  d.querySelector<HTMLElement>("input:checked")?.focus();
  return d;
}
