// File ▸ Gradescope template… (the same chunk as the student's dialog, sagebrush-gradescope.js): the instructor's side.
// The handout's exercises (its saved outline, else the headings), each with its page budget, which the instructor
// adjusts, renames, merges into the one before or splits at the selected cell; Save outline writes them into the
// notebook's metadata, so every student's copy carries them.  The template PDF is the handout itself (no outputs) in
// exactly the students' layout, and the page list is the text for Gradescope's outline.

import { detect, headingOf, headingText, LIMITS, outlineFor, outlineHash, readOutline, sections, withOutline, type Exercise, type Outline, type Paper } from "./outline";
import { build, contentPages, fits, measure, printView, type Item } from "./render";
import type { Host } from "./dialog";
import { dialogStyle, el, plural } from "./ui";

const CSS = `
dialog.gs-tpl { width: min(720px, 95vw); max-height: 92vh; }
.gs-tpl td input[type=text] { width: 100%; box-sizing: border-box; }
.gs-tpl td input[type=number] { width: 4.2em; }
.gs-tpl pre.list { margin: 0; padding: 8px 10px; border: 1px solid #8884; border-radius: 6px; font-size: .88rem; white-space: pre-wrap; max-height: 10em; overflow: auto; }
.gs-tpl .row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.gs-tpl .row .grow { flex: 1; }
.gs-tpl label.paper { display: flex; gap: 8px; align-items: center; }
`;
let styled = false;
// (per notebook, a Save or Remove outline still being written, with that outline, and why the last one wasn't, each with
// the document it was for: a dialog opened again on that document says "Saving…" or "Not saved", not "Saved"; another document shown in the
// page meanwhile has its own status, and the first's comes back with it)
type Write = { done: Promise<void>; outline: Outline | null };
const writings = new WeakMap<object, Map<unknown, Write>>();
// (with the notebook's own key of that document, to ask it later whether that is still so)
type Failure = { text: string; key: unknown };
const faileds = new WeakMap<object, Map<unknown, Failure>>();
const per = <V>(m: WeakMap<object, Map<unknown, V>>, nb: object): Map<unknown, V> => {
  let x = m.get(nb);
  if (!x) m.set(nb, (x = new Map()));
  return x;
};
// (the document shown, as the notebook's store names it: its id, the same each time it is opened; else the store itself)
const docOf = (nb: { store?: unknown }): unknown => {
  const s = nb.store as { id?: unknown } | null | undefined;
  return s && typeof s.id === "string" ? `id:${s.id}` : (s ?? nb);
};
// (all of what the layout's short name is made of, and the titles: two layouts may share a short name)
const layoutOf = (o: Outline) => JSON.stringify([o.v, o.paper, o.exercises.map((e) => [e.id, e.cell, e.pages, e.title])]);
const same = (a: Outline | null, b: Outline | null) => (a && b ? layoutOf(a) === layoutOf(b) : a === b);

export async function openTemplate(host: Host): Promise<void> {
  dialogStyle();
  if (!styled) document.head.append(Object.assign(document.createElement("style"), { textContent: CSS }));
  styled = true;
  document.querySelector("dialog.gs-dlg")?.remove();
  const dlg = document.body.appendChild(el("dialog", { className: "gs-dlg gs-tpl" }));
  dlg.setAttribute("aria-label", "Gradescope template");
  const form = dlg.appendChild(el("form", { method: "dialog" }));
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.addEventListener("cancel", () => dlg.remove());
  const status = el("p", { className: "sub" });
  form.append(el("h2", { textContent: "Gradescope template" }), status);
  dlg.showModal();

  const nb = host.nb;
  // (this dialog's document, taken as it opens: what it shows about writes stays this document's, whatever the page
  // shows by the time the exercises are measured)
  const mine = docOf(nb);
  const writing = per(writings, nb), failed = per(faileds, nb);
  const mineStore = nb.store;
  const failedHere = () => failed.get(mine)?.text ?? null;
  const doc = () => nb.snapshot();
  const savedNow = () => { const o = readOutline(doc().metadata); return o && !("error" in o) ? o : null; };
  let saved = savedNow();
  // (what is saved in this dialog's document once `w` has settled: read from it while the page shows it; when the page
  // shows another by then, whose outline is not this one's, what was written, if it was)
  const savedBy = (w: Write) => (docOf(nb) === mine ? savedNow() : failedHere() === null ? w.outline : saved);
  let found = outlineFor(doc());
  let paper: Paper = found.outline?.paper ?? "letter";
  // (budgets not chosen yet: those of an outline found from the headings, set to the content's pages plus one)
  let rows: Exercise[] = (found.outline?.exercises ?? []).map((e) => ({ ...e }));
  let fresh = found.source !== "saved";
  // (the instructor has changed the exercises, a budget or the paper since the dialog opened)
  let edited = false;
  // (the rows were read again as a write landed, and aren't measured yet: Save outline and the PDF held until they are)
  let reloading = false;
  // (rows read again from the headings as a write landed whose budgets haven't been measured yet, nor set by the
  // instructor since: their measure sets them, even once another row's budget has been set)
  let unbudgeted = new Set<Exercise>();
  const contentOf = new Map<string, number>();

  const paperSel = el("select", {}, el("option", { value: "letter", textContent: "Letter" }), el("option", { value: "a4", textContent: "A4" }));
  paperSel.value = paper;
  const table = el("table");
  const list = el("pre", { className: "list" });
  const advice = el("p", { className: "note", textContent: "Each exercise gets the pages the handout takes, plus one for the answer. Give an exercise whose answer prints long output or a figure two more." });
  const note = el("p", { className: "note" });
  // (why the last Save or Remove outline didn't save, shown in place of the saved note)
  let problem: string | null = failedHere();
  // (a write under way when the dialog opens, taken now: it may settle while the exercises are measured)
  const pending = writing.get(mine);
  let busy = !!pending;
  const saveBtn = el("button", { type: "button", className: "primary", textContent: "Save outline" });
  const removeBtn = el("button", { type: "button", textContent: "Remove outline" });
  const pdfBtn = el("button", { type: "button", textContent: "Template PDF…" });
  const copyBtn = el("button", { type: "button", className: "link", textContent: "Copy" });
  const addBtn = el("button", { type: "button", textContent: "Start an exercise at the selected cell" });
  const detectBtn = el("button", { type: "button", textContent: "Find from headings again" });
  form.append(
    el("div", { className: "row" }, el("label", { className: "paper" }, "Paper", paperSel), el("span", { className: "grow" }), detectBtn, addBtn),
    table,
    advice,
    el("div", { className: "row" }, el("span", { className: "grow", textContent: "Page list, for the assignment's outline in Gradescope:" }), copyBtn),
    list, note,
    el("div", { className: "acts" }, el("button", { type: "button", textContent: "Close", onclick: close }), removeBtn, pdfBtn, saveBtn),
  );

  const outline = (): Outline | null => (rows.length ? { v: 1, paper, exercises: rows.map((e) => ({ ...e })) } : null);
  const live = () => new Map(nb.cells().map((c) => [c.id, c]));

  // (the handout's own pages per exercise, without outputs; a fresh outline's budgets follow them. Only the last
  // measure begun counts: one begun before it, of other rows or paper, changes nothing and says so)
  let measuring = 0;
  async function remeasure(): Promise<boolean> {
    const o = outline(), gen = ++measuring;
    if (!o) { contentOf.clear(); return true; }
    const { sections: secs } = sections(doc().cells, o.exercises);
    const measured = await measure(secs, live(), paper, { outputs: false });
    if (gen !== measuring) return false;
    contentOf.clear();
    secs.forEach((s, i) => contentOf.set(s.exercise.id, contentPages(measured[i], paper)));
    for (const e of rows) if (fresh || unbudgeted.has(e)) e.pages = Math.min(LIMITS.pages, Math.max(1, (contentOf.get(e.id) ?? 0) + 1));
    unbudgeted.clear();
    return true;
  }

  function draw() {
    const o = outline();
    table.replaceChildren(el("tr", {}, el("th", { textContent: "Exercise" }), el("th", { textContent: "Pages" }), el("th", { textContent: "Handout takes" }), el("th")));
    rows.forEach((e, i) => {
      const title = el("input", { type: "text", value: e.title, maxLength: LIMITS.title });
      title.setAttribute("aria-label", `Exercise ${i + 1}'s title`);
      title.addEventListener("input", () => { e.title = title.value.trim() || e.title; edited = true; drawList(); });
      const pages = el("input", { type: "number", min: "1", max: String(LIMITS.pages), value: String(e.pages) });
      pages.setAttribute("aria-label", `${e.title}'s pages`);
      pages.addEventListener("input", () => { const n = Math.round(Number(pages.value)); if (n >= 1 && n <= LIMITS.pages) { e.pages = n; fresh = false; unbudgeted.delete(e); edited = true; drawList(); } });
      const c = contentOf.get(e.id);
      const go = el("button", { type: "button", className: "link", textContent: "Go to", onclick: () => { close(); const l = live().get(e.cell); if (l) nb.select(l); } });
      const merge = el("button", { type: "button", className: "link", textContent: i ? "Merge up" : "Remove", title: i ? "Its cells join the exercise before" : "Its cells are left out of the PDF, as the front matter is", onclick: () => { rows.splice(i, 1); edited = true; void redraw(); } });
      table.append(el("tr", {}, el("td", {}, title), el("td", {}, pages), el("td", { textContent: c === undefined ? "heading not found" : plural(c, "page") }), el("td", {}, go, " ", merge)));
    });
    drawList();
    removeBtn.hidden = !saved;
    removeBtn.disabled = busy;
    saveBtn.disabled = busy || reloading || !o;
    pdfBtn.disabled = reloading || !o;
    copyBtn.disabled = reloading;
  }
  function drawStatus() {
    const total = 1 + rows.reduce((a, e) => a + e.pages, 0);
    status.textContent = !rows.length
      ? "No exercises yet: each starts at a Markdown heading such as “Exercise 1.” or “Question 2:”, or at a cell you select and add here."
      : `${plural(rows.length, "exercise")}, ${plural(total, "page")} on ${paper === "a4" ? "A4" : "Letter"} paper: page 1 is the student's name, then each exercise has its pages. Every student's PDF has exactly these pages.`;
  }
  // (the status line, the page list and the saved note follow every change of a title or a budget)
  function drawList() {
    drawStatus();
    const o = outline();
    const total = 1 + rows.reduce((a, e) => a + e.pages, 0);
    let at = 2;
    list.textContent = o ? ["Name: page 1", ...rows.map((e) => { const first = at; at += e.pages; return `${e.title}: ${e.pages === 1 ? `page ${first}` : `pages ${first}–${at - 1}`}`; })].join("\n") + `\n(${plural(total, "page")})` : "";
    drawNote();
  }
  // (an outline in the notebook's metadata this code can't read, as the metadata is now: said whatever else the note
  // says, a write under way or why one failed with it, until one this code can read replaces it; the metadata read only
  // while the page shows this dialog's document, another one's is not this outline's)
  let unreadable = found.error ?? null;
  const unread = () => {
    if (docOf(nb) === mine) { const r = readOutline(doc().metadata); unreadable = r && "error" in r ? r.error : null; }
    return unreadable ? `The saved outline couldn't be read (${unreadable}); Save outline replaces it.` : null;
  };
  const withUnread = (text: string, keep: boolean) => { const u = unread(); return !u ? text : keep && text ? `${text} ${u}` : u; };
  function drawNote() {
    const o = outline();
    note.textContent = withUnread(busy ? "Saving…" : problem ?? (!o ? "" : same(o, saved) ? `Saved in this notebook (layout ${o.v}·${outlineHash(o)}): every copy made from it now has these pages.` : saved ? "Changed since it was saved: Save outline, then hand it out again. Copies made before keep the pages they had." : "Not saved yet: Save outline before you hand the notebook out, so every copy has these pages."), busy || problem !== null);
  }
  async function redraw() {
    status.textContent = "Measuring the exercises…";
    if (!(await remeasure())) return;
    reloading = false;
    draw();
  }

  paperSel.addEventListener("change", () => { paper = paperSel.value === "a4" ? "a4" : "letter"; edited = true; void redraw(); });
  detectBtn.addEventListener("click", () => {
    const keep = new Map(rows.map((e) => [e.cell, e]));
    rows = detect(doc().cells).map((e) => ({ ...e, ...(keep.has(e.cell) ? { title: keep.get(e.cell)!.title, pages: keep.get(e.cell)!.pages } : {}) }));
    fresh = !rows.some((e) => keep.has(e.cell));
    edited = true;
    void redraw();
  });
  addBtn.addEventListener("click", () => {
    const cell = (nb as { active?: { id: string } | null }).active;
    const cells = doc().cells;
    const at = cell ? cells.findIndex((c) => c.id === cell.id) : -1;
    if (at < 0) { status.textContent = "Select a cell in the notebook first (click it), then choose this again."; return; }
    if (rows.some((e) => e.cell === cell!.id)) { status.textContent = "An exercise already starts at the selected cell."; return; }
    if (rows.length >= LIMITS.exercises) return;
    const c = cells[at];
    const hd = c.type === "markdown" ? headingOf(c.code) : null;
    const ids = new Set(rows.map((e) => e.id));
    let id = hd ? `${hd.kind.toLowerCase()}-${hd.num}` : `part-${rows.length + 1}`;
    for (let k = 2; ids.has(id); k++) id = `${id.replace(/-\d+$/, "")}-${k}`;
    const title = (hd ? `${hd.kind} ${hd.num}` : (c.type === "markdown" ? headingText(c.code) : "") || `Exercise ${rows.length + 1}`).slice(0, LIMITS.title);
    const order = new Map(cells.map((x, i) => [x.id, i]));
    rows.push({ id, title, cell: c.id, pages: 1 });
    rows.sort((a, b) => (order.get(a.cell) ?? 1e9) - (order.get(b.cell) ?? 1e9));
    edited = true;
    void redraw();
  });
  // (Save outline and Remove outline: "Saved" only once the notebook's store has written it; a tab that may not write
  // (another tab of this browser is editing the notebook) changes nothing and says so)
  const store = async (outline: Outline | null): Promise<boolean> => {
    if (!nb.setMeta) return false;
    if (nb.store?.readOnly) {
      problem = "Not saved: this notebook is open for editing in another tab of this browser. Save the outline there.";
      draw();
      return false;
    }
    if (nb.store !== mineStore) {
      // (the page shows another document than this dialog's: its outline would be written into that one)
      problem = "Not saved: the page now shows another notebook. Open the Gradescope template again from it.";
      draw();
      return false;
    }
    failed.delete(mine);
    const key = nb.docKey;
    const metadata = withOutline(doc().metadata, outline), written = readOutline(metadata);
    nb.setMeta({ metadata });
    // (this document's own failure, asked of the notebook, whether the page shows it still or not: saved() says nothing of
    // a write kept only as a copy, as one made through a store left before the document was opened again is)
    const said = (x: unknown) => `Not saved: ${(x as Error)?.message ?? x}`;
    const gone = () => (key !== undefined ? nb.saveFailure?.(key) ?? null : null);
    const done = (async () => {
      try {
        await nb.saved?.();
        // (the notebook saved: every document's writes, those of documents left too, but for one kept only as a copy)
        for (const [d, f] of [...failed]) { const still = f.key !== undefined && nb.saveFailure?.(f.key); if (still) failed.set(d, { text: said(still), key: f.key }); else failed.delete(d); }
        const own = gone();
        if (own) failed.set(mine, { text: said(own), key });
      } catch (e) {
        // (the notebook says whose failure it is: one of a notebook left behind (left) names it, and saved() names only
        // the first; it is this write's if it names this document, else the notebook says whether this document's
        // own saves failed (it may have saved); a notebook that names no document: this write's, if made through a
        // store no longer shown (this document's opened before too). Any other failure is the document shown's)
        const left = (e as { left?: unknown })?.left;
        if (left) {
          const own = key === undefined ? (mineStore !== nb.store ? e : null) : left === key ? e : nb.saveFailure?.(key) ?? null;
          if (own) failed.set(mine, { text: said(own), key });
        } else {
          failed.set(docOf(nb), { text: said(e), key: nb.docKey });
          const own = gone();
          if (own) failed.set(mine, { text: said(own), key });
        }
      }
    })();
    const w = { done, outline: written && !("error" in written) ? written : null };
    writing.set(mine, w);
    void done.then(() => { if (writing.get(mine) === w) writing.delete(mine); });
    await follow(w);
    return failedHere() === null;
  };
  // (a write under way: Saving… and the buttons held until it settles, then Saved or why not)
  async function follow(w: Write) {
    busy = true;
    draw();
    await w.done;
    busy = false;
    saved = savedBy(w);
    problem = failedHere();
    draw();
  }
  saveBtn.addEventListener("click", async () => {
    const o = outline();
    if (o && (await store(o))) fresh = false;
  });
  removeBtn.addEventListener("click", () => void store(null));
  copyBtn.addEventListener("click", () => { void navigator.clipboard?.writeText(list.textContent ?? "").then(() => (copyBtn.textContent = "Copied"), () => {}); });
  pdfBtn.addEventListener("click", async () => {
    const o = outline();
    if (!o) return;
    const { sections: secs } = sections(doc().cells, o.exercises);
    const measured = await measure(secs, live(), paper, { outputs: false });
    const fitted = fits(measured, paper);
    const at = new Map(secs.map((s, i) => [s.exercise.id, i]));
    const items: Item[] = o.exercises.map((e) => (at.has(e.id) ? { title: e.title, budget: e.pages, ex: measured[at.get(e.id)!], fit: fitted[at.get(e.id)!] } : { title: e.title, budget: e.pages, ex: null, fit: null }));
    const r = build({ title: host.title, name: "", collaborators: "", date: "", paper, mode: "fixed", layout: `${o.v}·${outlineHash(o)}` }, items);
    if ("error" in r) { note.textContent = /too long to print/.test(r.error) ? `${r.error}. Shorten that line in the handout.` : `${r.error}: give it more pages.`; return; }
    close();
    await printView(r.el, paper, host.print);
  });

  if (found.error) status.textContent = `${found.error[0].toUpperCase()}${found.error.slice(1)}: it is shown as found from the headings.`;
  // (an outline this code can't read: said from the start, and Remove outline shown only for one it can, so an
  // unreadable one isn't removed before the user has seen why)
  // (while the exercises are first measured: Saving… and the buttons held if a write is under way, Save outline held
  // until there is an outline to save, and Remove outline held, as hidden, without a saved outline this page reads)
  saveBtn.disabled = true;
  removeBtn.hidden = !saved;
  removeBtn.disabled = busy || !saved;
  note.textContent = withUnread(busy ? "Saving…" : "", true);
  // (a write under way as the dialog opens followed as soon as it settles, the exercises measured or not: Saved or
  // why not then, not once they are. One that lands in this document after the dialog read it (made through a store
  // left before this document was opened again from disk) changes the saved outline: the dialog then shows the outline
  // as it would open now, unless the instructor has edited the one shown: shown at once, so that an edit is made to
  // them, and measured, a measure under way of the rows read at open giving way)
  let measured = false;
  if (pending) {
    const before = saved;
    void pending.done.then(() => {
      busy = false;
      saved = savedBy(pending);
      problem = failedHere();
      const reload = !edited && nb.store === mineStore && !same(saved, before);
      if (reload) {
        found = outlineFor(doc());
        paperSel.value = paper = found.outline?.paper ?? "letter";
        rows = (found.outline?.exercises ?? []).map((e) => ({ ...e }));
        fresh = found.source !== "saved";
        unbudgeted = new Set(fresh ? rows : []);
        reloading = true;
        // (the page list, its PDF and Save outline held until the rows read again are measured, drawn or not yet)
        saveBtn.disabled = pdfBtn.disabled = copyBtn.disabled = true;
      }
      if (measured) draw();
      else { drawNote(); removeBtn.hidden = !saved; removeBtn.disabled = false; }
      if (reload) void redraw();
    });
  }
  await redraw();
  measured = true;
}
