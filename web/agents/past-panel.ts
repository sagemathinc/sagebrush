// TimeTravel of a notebook of this browser's own, in its chrome (notebook-chrome.ts): the versions there are
// (notebook-past.ts), looked at one by one in place of the notebook, and one made the notebook again. It looks as a place's
// (the chrome's timeTravel), which this browser keeps by itself. Here only what is kept already is shown, and nothing forgotten.
import { cellsBack, type Past, type PastVersion } from "./notebook-past";
import { versionLine } from "../workspace/author";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const btn = (label: string, title: string, f: () => void, name = "") => {
  const b = Object.assign(el("button", "hnb-b", label), { type: "button", title, onclick: f });
  if (name) b.setAttribute("aria-label", name);
  return b;
};
const words = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 200);

export function pastPanel(o: { art: HTMLElement; assetBase: string; comp(): any; mod(): any; flush(): Promise<void>; past(): Promise<Past>; say(text: string, ms?: number): void; images?(): object | null; toggled(on: boolean): void; language(mode: string): void }) {
  const sec = el("section", "hnb-tt"), viewRoot = el("div", "nb-root"), viewEl = el("div", "nb-artifact"), line = el("p", "muted hnb-ttnote hnb-ttcloud"), info = el("span", "hnb-ttinfo");
  sec.setAttribute("aria-label", "TimeTravel");
  sec.hidden = true;
  const slider = Object.assign(el("input"), { type: "range", min: "0", max: "0", value: "0", step: "1" }) as HTMLInputElement;
  slider.setAttribute("aria-label", "Version");
  const go = (by: number) => { at = versions()[Math.min(+slider.max, Math.max(0, +slider.value + by))]?.time ?? at; draw(); };
  const prev = btn("◀", "Older version", () => go(-1), "Older version"), next = btn("▶", "Newer version", () => go(1), "Newer version");
  const revert = btn("Revert to this version", "Make this version the notebook (as a new version: nothing is lost)", () => void back()), close = btn("✕", "Back to the notebook", () => show(false), "Close TimeTravel");
  revert.classList.add("primary");
  info.setAttribute("aria-live", "polite");
  const head = el("div", "hnb-tthead");
  head.append(el("b", "", "TimeTravel"), prev, slider, next, info, el("span", "sp"), revert, close);
  viewEl.append(viewRoot);
  sec.append(head, el("p", "muted hnb-ttnote", "The notebook as it was, version by version. Reverting adds a new version, so it can be undone here too."), line, viewEl);

  let p: Past | null = null, view: any = null, why = "", turn = 0, off: (() => void)[] = [];
  /** the version looked at, by its id; the one that is drawn, and as what */
  let at = "", drawn = "", doc: any = null;
  const versions = (): PastVersion[] => p?.versions(at) ?? [];

  function draw() {
    const vs = versions(), c = p?.cloud();
    // (gone: every version forgotten in another tab, say)
    if (at && !vs.some((x) => x.time === at)) at = vs.at(-1)?.time ?? "";
    const v = vs.find((x) => x.time === at);
    line.hidden = !c?.said;
    if (c?.said !== line.firstChild?.textContent) { line.replaceChildren(c?.said ?? ""); if (c?.more) line.append(" ", btn("Look further back", "", c.more)); }
    slider.max = String(Math.max(0, vs.length - 1));
    slider.value = String(v?.index ?? 0);
    prev.disabled = !v || v.index === 0;
    next.disabled = !v || v.index === vs.length - 1;
    if (!v) { revert.disabled = true; info.textContent = why || (p ? "No versions yet." : "Loading the history…"); return; }
    const by = p!.metaOf(v.time)?.author ? versionLine(vs.map((x) => p!.metaOf(x.time)), v.index) : null, of = `Version ${v.index + 1} of ${vs.length} · ${new Date(v.ms).toLocaleString()}${v.cloud ? " · from Cloud" : ""}${by ? ` · ${by}` : ""}`;
    if (drawn !== v.time) {
      drawn = v.time; doc = null;
      const put = (d: any) => {
        doc = d;
        viewEl.dataset.mode = d.mode; // (its language then: notebook-chrome.ts names it on paper, and in its menu)
        o.language(d.mode);
        view ??= o.mod().createNotebook(viewRoot, { readOnly: true, mode: d.mode, assetBase: o.assetBase, remotePictures: "click", images: o.images?.() ?? undefined });
        view.load(d);
      };
      let d: any;
      try { d = p!.docAt(v.time); } catch (e) { d = Promise.reject(e); }
      if (typeof d?.then !== "function") put(d);
      else {
        const its = p;
        delete viewEl.dataset.mode; // (until it's read, the menu says the notebook's: not the language of the version before)
        o.language(o.comp()?.mode ?? "python");
        view?.load({ mode: o.comp()?.mode ?? "python", cells: [] });
        d.then((x: any) => { if (p === its && drawn === v.time) { put(x); draw(); } }, (e: unknown) => { if (p === its && drawn === v.time) { info.textContent = `${of} · couldn't be read: ${words(e)}`; drawn = ""; } });
      }
    }
    info.textContent = doc ? of : `${of} · reading it…`;
    // (what the notebook is already is nothing to go back to)
    revert.disabled = !doc || !!o.comp()?.readOnly || p!.isHead(doc, true);
  }
  /** Versions came: the one looked at stays that one, but the newest made here (`newest`, before) gives way to a newer. */
  function came(newest: string) {
    const last = versions().filter((v) => !v.cloud).at(-1)?.time ?? "";
    if (!at || at === newest) at = last || versions().at(-1)?.time || "";
    draw();
    return last;
  }
  async function open() {
    const n = ++turn;
    try {
      await o.flush().catch(() => {}); // (what can't be saved is said by the pane)
      if (n !== turn) return;
      const its = await o.past();
      if (n !== turn) return its.close();
      const late = (e: unknown) => console.warn("history: queued for retry", e);
      await its.catchUp().catch(late);
      if (n !== turn) return its.close();
      p = its;
      let newest = came("");
      off = [its.on(() => { newest = came(newest); }), ...["saved", "remote"].map((ev) => o.comp().on(ev, () => void its.catchUp().catch(late))), o.comp().on("readonly", draw)];
    } catch (e) { if (n !== turn) return; why = `TimeTravel couldn't load: ${words(e)}`; draw(); }
  }
  function away() {
    turn++;
    for (const f of off.splice(0)) f();
    p?.close();
    view?.destroy?.();
    p = view = doc = null;
    delete viewEl.dataset.mode;
    at = drawn = why = "";
  }
  async function back() {
    const its = p, comp = o.comp(), old = doc, v = versions().find((x) => x.time === at), n = versions().length;
    if (!its || !old || !v || !comp) return;
    // (only once the notebook as it is now is a version: nothing is lost by going back)
    revert.disabled = true;
    let no: string | null = null;
    try {
      await o.flush();
      await its.catchUp();
      if (!its.isHead(comp.snapshot())) no = "";
    } catch (e) { no = ` (${words(e)})`; }
    if (p !== its || sec.hidden) return;
    if (no === null && comp.readOnly) no = " (it can't be changed here now)";
    if (no !== null) { draw(); return o.say(`Not reverted: the notebook as it is now couldn't be kept as a version first${no}.`, 8000); }
    const cells = cellsBack(old.cells, comp.snapshot().cells, old.made);
    show(false);
    comp.replace({ mode: old.mode, cells });
    o.language(comp.mode);
    o.say(`Reverted to version ${v.index + 1} of ${n}`, 3000);
  }
  slider.oninput = () => { at = versions()[+slider.value]?.time ?? at; draw(); };
  function show(on: boolean) {
    if (on !== sec.hidden) return;
    sec.hidden = !on;
    o.art.hidden = on;
    o.toggled(on);
    if (!on && o.comp()) o.language(o.comp().mode);
    if (on) { draw(); void open(); } else { away(); o.comp()?.resize?.(); }
  }
  return { el: sec, get shown() { return !sec.hidden; }, show, close: away };
}
