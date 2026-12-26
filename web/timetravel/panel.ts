// TimeTravel's panel for a text file, over its view: the notebook's own (web/agents/notebook-chrome.ts), its bar, words
// and dates the same, on the text as it was: as it looks (Markdown), its source, or what changed since the version before.
import { authorOf, versionLine } from "../workspace/author";
import { reviewLineDiff } from "../workspace/review/line-diff";
import type { TextLog } from "./log";
import type { TextHistoryOptions } from "./text-history";

type View = "looks" | "source" | "changes";
const CSS = `
.tt-panel[hidden] { display: none; }
.tt-panel { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 4px 18px 0; font: 14px/1.4 system-ui, sans-serif; color: var(--ink, #222); background: var(--bg, #fff); }
.tt-bar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.tt-bar input { flex: 1 1 140px; min-width: 100px; accent-color: light-dark(#4a6b49, #96b495); }
/* (its words on a line of their own: the slider and the buttons stay where they are from version to version) */
.tt-info { flex: 1 0 100%; box-sizing: border-box; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: var(--muted, #6b6458); font-size: 13px; font-variant-numeric: tabular-nums; }
.tt-panel button { font: 13px system-ui, sans-serif; border: 1px solid var(--line, #d4d4cb); background: var(--card, #fff); color: inherit; border-radius: 8px; padding: 4px 10px; min-height: 30px; cursor: pointer; }
.tt-panel button.primary { background: #4a6b49; border-color: light-dark(#4a6b49, #95b593); color: #fff; } .tt-panel button:disabled { opacity: .45; cursor: default; }
.tt-views { display: inline-flex; } .tt-panel .tt-views button { border-radius: 0; margin-left: -1px; } .tt-panel .tt-views button:first-child { border-radius: 8px 0 0 8px; margin: 0; } .tt-panel .tt-views button:last-child { border-radius: 0 8px 8px 0; }
.tt-views button[aria-pressed="true"] { background: var(--side, #efede4); font-weight: 600; }
.tt-note { font-size: 12px; margin: 6px 0; color: var(--muted, #6b6458); }
.tt-panel .tt-saved { border: 0; background: none; padding: 0; min-height: 24px; font-size: 12px; text-decoration: underline; } .tt-panel .tt-saved[hidden] { display: none; }
.tt-body { flex: 1 1 auto; min-height: 120px; overflow: auto; border-top: 1px solid var(--line, #d4d4cb); }
.tt-body pre { margin: 0; padding: 10px 2px; font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
.tt-diff { padding: 8px 0; font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; } .tt-diff > div { white-space: pre-wrap; overflow-wrap: anywhere; padding: 0 8px 0 24px; text-indent: -16px; min-height: 1lh; }
.tt-diff .add { background: light-dark(#e6f4e4, #202d1f); color: light-dark(#1d5a24, #96ca97); } .tt-diff .del { background: light-dark(#fbe7e3, #372623); color: light-dark(#8a2a1a, #f79b89); } .tt-diff .same { color: var(--muted, #6b6458); font: 12px system-ui, sans-serif; padding: 4px 8px 4px 24px; }
@media (max-width: 600px) { .tt-info { white-space: normal; min-height: 2lh; } }
@media (pointer: coarse) { .tt-panel button, .tt-panel .tt-saved { min-height: 36px; } }
`;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") => Object.assign(document.createElement(tag), { className, ...(text ? { textContent: text } : {}) });
const btn = (text: string, title: string, label = title) => { const b = Object.assign(el("button", "", text), { type: "button", title }) as HTMLButtonElement; if (!/[a-z]/i.test(text)) b.setAttribute("aria-label", label); return b; };

/** What changed from `a` to `b`, by lines, with three lines around each change. */
export function changes(a: string, b: string): HTMLElement {
  const box = el("div", "tt-diff"), row = (cls: string, mark: string, t: string) => box.append(el("div", cls, `${mark} ${t.replace(/\r?\n$/, "")}`));
  if (a === b) { box.append(el("div", "same", "Nothing changed.")); return box; }
  const d = reviewLineDiff(a, b), around = 3;
  if (!d.ok) { box.append(el("div", "same", "Too much changed to compare it here.")); return box; }
  const same = (n: number) => box.append(el("div", "same", `${n.toLocaleString()} line${n === 1 ? "" : "s"} unchanged`));
  d.segs.forEach((s, i) => {
    if (s.t === "-") for (let k = 0; k < s.n; k++) row("del", "-", d.a[s.a + k]);
    else if (s.t === "+") for (let k = 0; k < s.n; k++) row("add", "+", d.b[s.b + k]);
    else {
      const head = i ? Math.min(around, s.n) : 0, tail = i < d.segs.length - 1 ? Math.min(around, s.n - head) : 0, cut = s.n - head - tail;
      for (let k = 0; k < head; k++) row("", " ", d.a[s.a + k]);
      if (cut > 1) same(cut); else if (cut) row("", " ", d.a[s.a + head]);
      for (let k = s.n - tail; k < s.n; k++) row("", " ", d.a[s.a + k]);
    }
  });
  return box;
}

export function panel(log: TextLog, o: TextHistoryOptions, at: { why(): string; close(): void }) {
  let sec: HTMLElement | null = null, view: View = o.looks ? "looks" : "source", drawn = "";
  const prev = btn("◀", "Older version"), next = btn("▶", "Newer version"), slider = Object.assign(el("input"), { type: "range", min: "0", max: "0", value: "0", step: "1" });
  slider.setAttribute("aria-label", "Version");
  const info = el("span", "tt-info"), revert = btn("Revert to this version", "Make this version the file's text (as a new version: nothing is lost)"), clear = btn("Clear history…", "Forget every past version of this file"), close = btn("✕", "Back to the file", "Close TimeTravel");
  revert.classList.add("primary"); info.setAttribute("aria-live", "polite");
  const views = el("span", "tt-views"), body = el("div", "tt-body");
  const saved = Object.assign(el("button", "tt-saved"), { type: "button", hidden: true, onclick: () => void o.saved!(true) });
  views.setAttribute("role", "group"); views.setAttribute("aria-label", "Show");
  body.tabIndex = 0; body.setAttribute("aria-label", "The file as it was");
  for (const [v, text, title] of [["looks", "Text", "As it looked"], ["source", "Source", "Its source"], ["changes", "Changes", "What changed since the version before"]] as [View, string, string][]) {
    if (v === "looks" && !o.looks) continue;
    const b = btn(text, title); b.dataset.view = v; b.onclick = () => { view = v; draw(); }; views.append(b);
  }
  const make = () => {
    if (!document.getElementById("sb-tt-style")) document.head.append(Object.assign(el("style"), { id: "sb-tt-style", textContent: CSS }));
    sec = el("section", "tt-panel"); sec.hidden = true; sec.setAttribute("aria-label", "TimeTravel");
    const head = el("div", "tt-bar");
    head.append(el("b", "", "TimeTravel"), prev, slider, next, info, views, revert, clear, close);
    const note = el("p", "tt-note", "The text as it was, version by version, kept in this browser. Reverting adds a new version, so it can be undone here too. ");
    note.append(saved); sec.append(head, note, body);
    o.place(sec);
  };
  function draw(toEnd = false) {
    if (!sec || (sec.hidden && !toEnd)) return;
    const vs = log.versions(), atEnd = +slider.value === +slider.max;
    slider.max = String(Math.max(0, vs.length - 1));
    if (toEnd || atEnd) slider.value = slider.max;
    const v = vs[+slider.value];
    prev.disabled = !v || v.index === 0;
    next.disabled = !v || v.index === vs.length - 1;
    for (const b of views.children) b.setAttribute("aria-pressed", String((b as HTMLElement).dataset.view === view));
    if (!v) { info.textContent = at.why() || "No versions yet."; revert.disabled = true; body.replaceChildren(); drawn = ""; return; }
    const text = log.textAt(v.time), a = authorOf(v.by.author);
    // (in a few words; in full as it's pointed at)
    const who = a ? `${v.by.step === "before" ? "before a change by" : "changed by"} ${a.label}${a.place === "this browser" ? "" : ` on ${a.place.host}`}` : v.by.elsewhere ? "changed elsewhere" : null;
    info.title = versionLine(vs.map((x) => x.by), v.index) ?? "";
    revert.disabled = text === o.text();
    info.textContent = `Version ${v.index + 1} of ${vs.length} · ${new Date(v.ms).toLocaleString()}${who ? ` · ${who}` : ""}${at.why() ? ` · ${at.why()}` : ""}`;
    // (only another version's, or another look, is drawn again: what's read stays where it is)
    const id = `${view} ${v.time}`;
    if (id === drawn) return;
    const y = drawn.startsWith(`${view} `) ? body.scrollTop : 0;
    drawn = id;
    const page = el("div");
    if (view === "looks") o.looks!(page, text);
    else if (view === "changes") page.append(changes(v.index ? log.textAt(vs[v.index - 1].time) : "", text));
    else { const pre = el("pre"); if (o.source) o.source(pre, text); else pre.textContent = text; page.append(pre); }
    body.replaceChildren(page);
    body.scrollTop = y;
  }
  slider.oninput = () => draw();
  prev.onclick = () => { slider.value = String(Math.max(0, +slider.value - 1)); draw(); };
  next.onclick = () => { slider.value = String(Math.min(+slider.max, +slider.value + 1)); draw(); };
  revert.onclick = () => {
    const vs = log.versions(), v = vs[+slider.value];
    if (!v) return;
    if (!o.may()) return o.say("This file can't be changed here right now.");
    const text = log.textAt(v.time);
    at.close();
    o.revert(text);
    o.say(`Reverted to version ${v.index + 1} of ${vs.length}`);
  };
  clear.onclick = async () => {
    if (!confirm(`Forget every past version of "${o.name}"? The file itself stays as it is.`)) return;
    await log.clear(o.text() ?? "");
    draw(true);
  };
  close.onclick = () => at.close();
  const off = log.on(() => draw());
  return {
    draw,
    show(on: boolean) {
      if (!sec) { if (!on) return; make(); }
      if (on === !sec!.hidden) return;
      sec!.hidden = !on;
      o.shown(on);
      if (on) void Promise.resolve().then(() => o.saved?.()).catch(() => null).then((s) => { saved.hidden = !s; saved.textContent = s ?? ""; });
      if (on) { drawn = ""; draw(true); } else { body.replaceChildren(); drawn = ""; }
    },
    close() { off(); sec?.remove(); sec = null; },
  };
}
