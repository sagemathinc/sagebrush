// TimeTravel's panel for a text file, over its view: the notebook's own (web/agents/notebook-chrome.ts), its bar, words
// and dates the same, on the text as it was: as it looks (Markdown), its source, or what changed since the version before.
import { authorOf, versionLine } from "../workspace/author";
import { reviewLineDiff } from "../workspace/review/line-diff";
import { everywhere, isAt, sliderAt, type Everywhere } from "./everywhere";
import { keptWhere } from "../workspace/tt-on";
import { boardText } from "./board-form";
import type { Chosen } from "./chosen";
import type { TextLog } from "./log";
import type { By, TextHistoryOptions } from "./text-history";

type View = "looks" | "source" | "changes";
const CSS = `
.tt-panel[hidden] { display: none; }
.tt-panel { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 4px 18px 0; font: 14px/1.4 system-ui, sans-serif; color: var(--ink, #222); background: var(--bg, #fff); }
.tt-bar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.tt-bar input { flex: 1 1 140px; min-width: 100px; padding: 0; border: 0; accent-color: light-dark(#4a6b49, #96b495); }
/* (its words on a line of their own: the slider and the buttons stay where they are from version to version) */
.tt-info { flex: 1 0 100%; box-sizing: border-box; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: var(--muted, #6b6458); font-size: 13px; font-variant-numeric: tabular-nums; }
.tt-panel button { font: 13px system-ui, sans-serif; border: 1px solid var(--line, #d4d4cb); background: var(--card, #fff); color: inherit; border-radius: 8px; padding: 4px 10px; min-height: 30px; cursor: pointer; }
.tt-panel button.primary { background: #4a6b49; border-color: light-dark(#4a6b49, #95b593); color: #fff; } .tt-panel button:disabled { opacity: .45; cursor: default; }
.tt-views { display: inline-flex; } .tt-views[hidden] { display: none; } .tt-panel .tt-views button { border-radius: 0; margin-left: -1px; } .tt-panel .tt-views button:first-child { border-radius: 8px 0 0 8px; margin: 0; } .tt-panel .tt-views button:last-child { border-radius: 0 8px 8px 0; }
.tt-views button[aria-pressed="true"] { background: var(--side, #efede4); font-weight: 600; }
.tt-note { font-size: 12px; margin: 6px 0; color: var(--muted, #6b6458); }
.tt-panel .tt-saved { border: 0; background: none; padding: 0; min-height: 24px; font-size: 12px; text-decoration: underline; } .tt-panel .tt-saved[hidden] { display: none; }
.tt-body { flex: 1 1 auto; min-height: 120px; overflow: auto; border-top: 1px solid var(--line, #d4d4cb); }
.tt-body.tt-board { overflow: hidden; display: flex; flex-direction: column; } .tt-board > .board-host { flex: 1; min-height: 0; }
.tt-body pre, .tt-panel .tt-body pre.code { margin: 0; padding: 10px 2px; font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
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

export function panel(log: TextLog, o: TextHistoryOptions, at: { key: string; why(): string; close(): void }) {
  let all: Everywhere<string> | null = null;
  // (a board or a space is shown by the frame it is shown in, the same one from version to version)
  const looks = o.board ?? o.space, its = o.board ? "whiteboard" : o.space ? "space" : "file";
  let look: ReturnType<NonNullable<typeof looks>> | null = null, /** whether it shows the one last drawn */ up = true;
  let sec: HTMLElement | null = null, /** the one chosen; none: the newest */ chosen: Chosen | null = null, /** one gone to that is still to come */ coming = false, /** what is on the screen, which Revert makes the file's */ seen: { time: string; text: string; n: number; of: number } | null = null, view: View = o.looks ? "looks" : "source", drawn = "";
  const prev = btn("◀", "Older version"), next = btn("▶", "Newer version"), slider = Object.assign(el("input"), { type: "range", min: "0", max: "0", value: "0", step: "1" });
  slider.setAttribute("aria-label", "Version");
  const info = el("span", "tt-info"), revert = btn("Revert to this version", looks ? `Make the ${its} this version again (as a new version: nothing is lost)` : "Make this version the file's text (as a new version: nothing is lost)"), clear = btn("Clear history…", `Forget every past version of this ${its}`), close = btn("✕", `Back to the ${its}`, "Close TimeTravel");
  revert.classList.add("primary"); info.setAttribute("aria-live", "polite");
  const views = el("span", "tt-views"), body = el("div", "tt-body");
  const saved = Object.assign(el("button", "tt-saved"), { type: "button", hidden: true, onclick: () => void o.saved!(true) });
  views.setAttribute("role", "group"); views.setAttribute("aria-label", "Show");
  body.tabIndex = 0; body.setAttribute("aria-label", `The ${its} as it was`);
  for (const [v, text, title] of [["looks", "Text", "As it looked"], ["source", "Source", "Its source"], ["changes", "Changes", "What changed since the version before"]] as [View, string, string][]) {
    if (looks || (v === "looks" && !o.looks)) continue;
    const b = btn(text, title); b.dataset.view = v; b.onclick = () => { view = v; draw(); }; views.append(b);
  }
  const make = () => {
    if (!document.getElementById("sb-tt-style")) document.head.append(Object.assign(el("style"), { id: "sb-tt-style", textContent: CSS }));
    sec = el("section", "tt-panel"); sec.hidden = true; sec.setAttribute("aria-label", "TimeTravel");
    const head = el("div", "tt-bar");
    head.append(el("b", "", "TimeTravel"), prev, slider, next, info, views, revert, clear, close);
    const note = el("p", "tt-note", `The ${looks ? its : "text"} as it was, version by version${keptWhere()}. Reverting adds a new version, so it can be undone here too. `);
    if (looks) { views.hidden = true; body.classList.add("tt-board"); }
    note.append(saved); sec.append(head, note, body);
    o.place(sec);
  };
  const list = () => all!.versions().map((x) => { const by = (x.meta ?? {}) as By; return { ...x, by, ms: Number.isFinite(by.at) ? by.at! : x.ms }; });
  const choose = (v: { time: string; ms: number; index: number }, of: number) => { chosen = { time: v.time, ms: v.ms, end: v.index === of - 1 }; };
  function draw(toEnd = false) {
    if (!sec || !all || (sec.hidden && !toEnd)) return;
    all.compare(null);
    const vs = list();
    if (toEnd) chosen = null;
    const now = sliderAt(slider, vs, chosen, all), v = now && vs[now.index], before = all.earlier, of = before + vs.length;
    seen = null;
    if (!v && vs.length) { info.textContent = "Loading earlier versions…"; revert.disabled = true; return; }
    // (kept as it was chosen: where it has gone, another stands for it only until it's back)
    if (v && (!chosen || coming)) choose(v, vs.length);
    coming = false;
    clear.hidden = all.placed;
    clear.style.visibility = all.looked ? "" : "hidden";
    prev.disabled = !v || before + v.index === 0;
    next.disabled = !v || v.index === vs.length - 1;
    for (const b of views.children) b.setAttribute("aria-pressed", String((b as HTMLElement).dataset.view === view));
    if (!v) { info.textContent = at.why() || (all.looked ? all.words || "No versions yet." : "Loading the history…"); revert.disabled = true; body.replaceChildren(); drawn = ""; seen = null; return; }
    // (what is before the first in the list is read for it: what's there stays till then)
    if (view === "changes" && v.base === null && v.index === 0 && before) { info.textContent = "Loading earlier versions…"; revert.disabled = true; return all.compare(() => { view = "source"; }); }
    // (what it was made on, if that is here: another browser's may lie between)
    const gap = view === "changes" && v.gap, prior = view !== "changes" || gap ? null : vs.find((x) => isAt(x, v.base))?.time ?? (v.far ? v.base! : vs[v.index - 1]?.time), was = prior ? all.docAt(prior) : "", text = was === undefined ? undefined : all.docAt(v.time), a = authorOf(v.by.author);
    // (in a few words; in full as it's pointed at)
    const who = a ? `${v.by.step === "before" ? "before a change by" : "changed by"} ${a.label}${typeof a.place === "string" ? "" : ` on ${a.place.host}`}` : v.by.elsewhere ? "changed elsewhere" : null;
    info.title = versionLine(vs.map((x) => x.by), v.index) ?? "";
    revert.disabled = typeof text !== "string" || log.same(text, o.text() ?? "");
    info.textContent = `Version ${(before + v.index + 1).toLocaleString()} of ${of.toLocaleString()} · ${[new Date(v.ms).toLocaleString(), v.where, who, at.why(), all.words].filter(Boolean).join(" · ")}`;
    // The list can arrive before a document. Keep a mounted frame, but never put the new
    // version's label over the old document or offer that document for Revert.
    body.style.visibility = text === undefined ? "hidden" : "";
    if (text === undefined) { info.title = ""; info.textContent = "Loading version…"; return; }
    if (chosen && text !== null && isAt(v, chosen.time)) chosen.says = text;
    // (only another version, comparison or look is drawn again: what's read stays where it is)
    const id = `${view} ${v.time} ${gap ? "gap" : prior ?? ""}`;
    const is = text === null ? null : { time: v.time, text, n: before + v.index + 1, of };
    if (id === drawn) { if (up) seen = is; else revert.disabled = true; return; }
    seen = is; up = true;
    const y = drawn.startsWith(`${view} `) ? body.scrollTop : 0;
    drawn = id;
    if (looks && text !== null) {
      look ??= looks();
      if (body.firstChild !== look.el || body.childNodes.length > 1) body.replaceChildren(look.el);
      // (what is in the frame till then is another version: nothing to revert to yet)
      seen = null; up = false; revert.disabled = true;
      void look.show(text).then((is) => { if (is !== false && drawn === id && !up) { up = true; draw(); } });
      return;
    }
    const page = el("div");
    if (gap) page.append(el("p", "tt-note", "The version this one was made on isn't here, so its changes can't be shown."));
    else if (text === null || was === null) page.append(el("p", "tt-note", "This version can't be read."));
    else if (view === "looks") o.looks!(page, text);
    else if (view === "changes") page.append(changes(was!, text));
    else { const pre = el("pre", o.source ? "code" : ""); if (o.source) o.source(pre, text); else pre.textContent = text; page.append(pre); }
    body.replaceChildren(page);
    body.scrollTop = y;
  }
  const go = (i: number) => { const v = all?.goTo(Math.max(0, i)), l = v ? list() : []; coming = !v; if (v) choose(l[v.index], l.length); draw(); };
  slider.oninput = () => go(+slider.value);
  prev.onclick = () => go(+slider.value - 1);
  next.onclick = () => go(+slider.value + 1);
  revert.onclick = () => {
    const its = seen;
    if (!its) return;
    const may = o.may();
    if (may !== true) return o.say(may || "This file can't be changed here right now.");
    at.close();
    const said = o.revert(its.text), done = `Reverted to version ${its.n} of ${its.of}`;
    if (said) void said.then((why) => o.say(why || done), (e) => o.say(`Not reverted: ${String(e?.message ?? e)}`)); else o.say(done);
  };
  clear.onclick = async () => {
    const opened = all;
    clear.disabled = true;
    try {
      const check = await o.clearCheck?.();
      if (!opened || opened !== all || clear.hidden || !confirm(`Forget every past version of "${typeof o.name === "string" ? o.name : o.name()}"? The file itself stays as it is.`)) return;
      const text = o.text();
      if (text === null) return;
      await log.clear(text, check && (async () => {
        const kept = await check();
        if (opened !== all || clear.hidden || o.text() !== text) throw new Error("Open the file again and try once more.");
        return kept;
      }));
      draw(true);
    } catch (e) {
      o.say(`Couldn't clear history. ${e instanceof Error ? e.message : String(e)}`);
    } finally { clear.disabled = false; }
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
      drawn = ""; seen = null;
      look?.end(); look = null;
      all?.close();
      all = on ? everywhere<string>({ key: () => at.key, kind: o.board ? "board" : "text", doc: (l) => (o.board ? boardText(l) : l.find((r) => r.type === "text")?.text ?? ""), changed: () => draw(), ...(o.board ? { sign: (t: string) => JSON.parse(t) } : {}),
        local: () => ({ versions: () => log.versions(), docAt: (t) => log.textAt(t), metaOf: (t) => log.byOf(t), earlier: () => log.earlier(), back: (n) => log.back(n) }) }) : null;
      if (on) draw(true); else body.replaceChildren();
    },
    close() { off(); look?.end(); look = null; all?.close(); all = null; sec?.remove(); sec = null; },
  };
}
