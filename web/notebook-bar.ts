// The notebook's toolbar, one for both pages that show a notebook with it: the notebook page (index.html's .bar, its
// markup in the page for the first paint, and its own wiring, which these follow: web/test-notebook-bar.mjs) and the
// Agents page's notebooks beside a chat (agents/notebook-chrome.ts, which draws the same toolbar with notebookBar()
// below, William, Dec 19: "all the controls are gone at the top"). What both share: Run all and Stop, one shown by
// whether a cell runs; the reactive notebook's Auto (its time budget) and Run stale; the language, with the question
// before code changes language; the File and ⋯ menus' placement and keys (menuOf); the function search
// (docsearch-ui.ts). Each page keeps what only it has (the notebook page's interpreter choice, its workspace's files,
// TimeTravel, ...).

/** The languages' names, as the toolbar and the search say them. */
export const LANG_NAME: Record<string, string> = { python: "Python", sage: "Sage", matlab: "MATLAB", magma: "Magma", r: "R", cpython: "Python (CPython)", gnur: "R (GNU R)" };
// (the language menu's tooltip says what the selected language does: sage's n8 walkthrough found the Sage line shown
// with Python selected)
export const MODE_TITLE: Record<string, string> = {
  python: "Python mode: Python as it is, 2**3 is 8 and 2/3 is 0.666…",
  sage: "Sage mode: 2^3 is 8, 2/3 is an exact rational, factor() and friends are built in",
  magma: "Magma mode: Magma's language, 2^3 is 8 and statements end with ;",
  matlab: "MATLAB mode: MATLAB's language, 2^3 is 8 and [1 2; 3 4] is a matrix",
  r: "R mode: R's language, x <- c(1, 2, 3) and x * 2; a subset so far, and what isn't implemented yet says so",
  cpython: "Python (CPython): standard Python, run by Pyodide in this browser (a temporary option; it loads when chosen)",
  gnur: "R (GNU R): standard R, run by webR in this browser (a temporary option; it loads when chosen)",
};
/** The language menu's entries, in its order (index.html's #mode has the same). */
export const MODES = ["python", "sage", "magma", "matlab", "r"] as const;
/** Auto's entries (index.html's #autorun has the same), and the toolbar's words: one place for both pages. */
export const AUTORUN = [["10000", "10 s"], ["2000", "2 s"], ["always", "Always"], ["never", "Never"], ["about", "About…"]] as const;
export const BAR_TEXT = {
  runall: ["Run all", "Run every cell in order"],
  stop: ["Stop", "Interrupt the running program (KeyboardInterrupt; variables are kept)"],
  add: ["+ Code", "Add a code cell at the end (B in command mode adds one below)"],
  runstale: ["Run stale", "Run the cells that are stale (left by the time limit, or manual)"],
  autorun: ["Auto: automatic reruns", "Auto: Sagebrush is reactive: when a cell runs, the cells that depend on it rerun automatically while they fit in this time; slower ones wait, marked stale"],
  search: ["Search functions  /", "Search Sagebrush's functions and their documentation"],
  mode: ["Language", MODE_TITLE.python],
  file: ["File", "New, open, examples, download, upload and share notebooks"],
  more: ["More", "Text cells, the interpreter, files, console, TimeTravel, keys"],
  // (⋯'s 3D view, where the page offers it: the notebook as a space in 3D, laid out by its cells' dependencies (the
  //  Agents page's notebooks; the 3D view's code, web/workspace/space3d.ts, fetched then))
  view3d: ["View in 3D", "This notebook as a space in 3D: its cells laid out by what each one reads from another"],
} as const;

/** The toolbar's menus (File, and ⋯): under their button, within the window. `signal`: its listeners end with it (a
 *  toolbar that goes away with its notebook). */
export function menuOf(btn: HTMLElement, menu: HTMLElement, signal?: AbortSignal) {
  const available = () => [...menu.querySelectorAll<HTMLElement>("button:enabled, select:enabled, a[href]")].filter(x => !x.closest("[hidden]"));
  menu.tabIndex = -1; // Escape still belongs to the menu when all its commands are disabled.
  const toggle = (open = menu.hidden) => {
    menu.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    if (!open) return;
    place();
    (available()[0] ?? menu).focus();
  };
  // (fixed, as its button is in the toolbar that stays in view: kept under it
  // as the page scrolls or the window changes, and no taller than the window
  // leaves, scrolling within itself), and clear of what is
  // fixed at the window's foot ABOVE the menus: the alpha notice and a preview
  // host's notice gutter (the ⋯ menu's last entry went under the alpha notice
  // in a 420 px window once the Terminal made it an entry longer).  The
  // menus are above the console and the terminal's dock (z-index 41 > the
  // dock's 40), so those take no height from them (B380-1/2)
  const place = () => {
    const r = btn.getBoundingClientRect();
    // (what is fixed at the foot and painted above the menu, stacked: from the window's bottom middle up, each one's
    // top, then what is just above it; a preview host lifts the alpha notice above its own.  Not named here:
    // build-cli strips the alpha notice by its name and refuses the page if the name is left anywhere else)
    const z = (e: Element) => parseInt(getComputedStyle(e).zIndex) || 0;
    let foot = 0;
    for (let y = innerHeight - 1, i = 0; i < 4 && y > 0; i++) {
      const top = Math.min(...document.elementsFromPoint(innerWidth / 2, y)
        .filter((e) => e !== menu && !menu.contains(e) && getComputedStyle(e).position === "fixed" && z(e) > z(menu)).map((e) => e.getBoundingClientRect().top));
      if (!(top <= y)) break;
      foot = innerHeight - top;
      y = top - 1;
    }
    // (under its button; above it instead when less than 120 px is left below and more is above: a short window
    // with the toolbar low, which a floor of 120 px would have put over the foot's notices)
    const below = innerHeight - r.bottom - 12 - foot, up = below < 120 && r.top - 12 > below;
    menu.style.position = "fixed";
    menu.style.top = up ? "" : `${r.bottom + 4}px`;
    menu.style.bottom = up ? `${innerHeight - r.top + 4}px` : "";
    menu.style.maxHeight = `${up ? r.top - 12 : Math.max(120, below)}px`;
    menu.style.overflowY = "auto";
    menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8))}px`;
  };
  for (const t of ["scroll", "resize"]) addEventListener(t, () => { if (!menu.hidden) place(); }, { passive: true, signal });
  btn.onclick = () => toggle();
  document.addEventListener("pointerdown", (e) => { if (!menu.hidden && !menu.contains(e.target as Node) && !btn.contains(e.target as Node)) toggle(false); }, { signal });
  menu.addEventListener("keydown", async (e) => {
    const active = () => document.activeElement as HTMLElement | null;
    const items = available(), i = items.indexOf(active()!);
    // (a selector has its own keys, which choose in it; Tab goes on from it)
    if (active()?.matches("select")) {
      if (e.key === "Tab" && items.length) { e.preventDefault(); items[(i + (e.shiftKey ? items.length - 1 : 1)) % items.length].focus(); return; }
      if (e.key !== "Escape") return;
    }
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && items.length) {
      e.preventDefault();
      const next = i < 0 ? (e.key === "ArrowDown" ? 0 : items.length - 1) : (i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
      items[next].focus();
    }
    else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      items[e.key === "Home" ? 0 : items.length - 1]?.focus();
    }
    else if (e.key === "ArrowRight" && active()?.matches("button[data-group]")) {
      e.preventDefault();
      if (active()!.getAttribute("aria-expanded") !== "true") { active()!.click(); await Promise.resolve(); }
      const group = active()?.nextElementSibling;
      available().find(x => group?.contains(x))?.focus();
    } else if (e.key === "ArrowLeft" && active()?.closest(".fmgroup")) {
      e.preventDefault();
      const group = active()!.closest(".fmgroup")!, button = group.previousElementSibling as HTMLElement | null;
      if (button?.matches("button[data-group]")) { if (button.getAttribute("aria-expanded") === "true") button.click(); button.focus(); }
    }
    else if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); toggle(false); btn.focus(); }
  });
  return toggle;
}

/** In a narrow pane (a phone), Run stale, Auto and the language are in ⋯, at its top, and back in the bar in a wide one:
 *  the same controls, moved. `signal`: its observer ends with it. */
export function narrowBar(T: NotebookBar, toggleMore: (open?: boolean) => void, signal?: AbortSignal) {
  const row = (text: string, control: HTMLElement) => { const l = h("label", { className: "sbnb-row" }); l.append(h("span", { textContent: text }), control); return l; };
  const box = h("div", { className: "sbnb-narrow", hidden: true }), search = T.search.parentElement!;
  let narrow = false;
  const size = new ResizeObserver(([entry]) => {
    const width = entry.contentRect.width, now = width < NARROW;
    if (!width || now === narrow) return;
    narrow = now;
    // (⋯ open as its entries change: shut; the keyboard, if it was in it or on what goes into it, on its button)
    const on = document.activeElement, had = !!on && (T.moreMenu.contains(on) || now && [T.runStale, T.autorun, T.mode].includes(on as any));
    if (!T.moreMenu.hidden) toggleMore(false);
    if (had) T.moreBtn.focus();
    box.hidden = !now;
    if (now) box.replaceChildren(T.runStale, row("Reruns", T.autorun), row("Language", T.mode), h("hr"));
    else { search.before(T.runStale, T.autorun); T.fileBtn.before(T.mode); }
  });
  // (used there, they are used in the notebook: the menu is outside its pane, which keeps the notebook's tab once it is)
  const used = () => T.bar.dispatchEvent(new Event("input", { bubbles: true }));
  box.addEventListener("input", used);
  T.runStale.addEventListener("click", () => { if (box.contains(T.runStale)) used(); });
  T.moreMenu.prepend(box);
  size.observe(T.bar);
  signal?.addEventListener("abort", () => size.disconnect());
}
const NARROW = 480;

const autoPlain = (opt: HTMLOptionElement) => opt.textContent!.replace(/^Auto /, "");
/** Auto's list closed: the chosen time says "Auto 10 s". */
export function labelAuto(auto: HTMLSelectElement) {
  const chosen = auto.selectedOptions[0];
  for (const opt of auto.options) {
    const text = (opt === chosen && opt.value !== "about" ? "Auto " : "") + autoPlain(opt);
    if (opt.textContent !== text) opt.textContent = text;
  }
}
/** Auto's value as a time budget (ms; Infinity: always, 0: never). */
export const budgetOf = (v: string) => (v === "always" ? Infinity : v === "never" ? 0 : Number(v) || 10000);
/**
 * The reactive notebook's controls: the time budget for automatic reruns (kept in the notebook), and running what is
 * stale. `nb`: the notebook (web/notebook/notebook.js); `about()`: Auto's last entry, what Auto is; `shown(on)`: after
 * each update, whether the notebook is reactive (the page's own items that follow it). Returns the update, which runs
 * by itself on the notebook's status and budget changes.
 */
export function reactiveControls(o: { nb: any; readOnly?(): boolean; autorun: HTMLSelectElement; runStale: HTMLButtonElement; about(): void; shown?(on: boolean): void }) {
  const { nb, autorun: autorunEl, runStale: runStaleEl } = o;
  // (its entries just the times, "2 s", "Always", …; closed, the chosen one says "Auto 2 s" (decided Nov 12: "Auto",
  //  beside the Run buttons, with About to explain it): the prefix put on the chosen entry, and taken off as it opens)
  const autoLabel = () => labelAuto(autorunEl);
  for (const ev of ["pointerdown", "keydown"]) autorunEl.addEventListener(ev, (e) => { if (ev === "keydown" && !/^(ArrowUp|ArrowDown| |Enter|F4)$/.test((e as KeyboardEvent).key)) return; for (const opt of autorunEl.options) opt.textContent = autoPlain(opt); });
  autorunEl.addEventListener("blur", autoLabel);
  autorunEl.onchange = () => {
    // (its last entry explains what Auto is, and changes nothing)
    if (autorunEl.value === "about") { show(); autoLabel(); o.about(); return; }
    nb.setBudget(budgetOf(autorunEl.value));
    autoLabel();
  };
  runStaleEl.onclick = () => { const s = nb.reactive?.staleSummary(); if (s?.cells.length) nb.runCells(s.cells, { budget: Infinity }); };
  function show() {
    const r = nb.reactive;
    // fitBar observes labels and visibility. Writing the same values still makes it measure the whole bar.
    if (autorunEl.hidden !== !nb.reactiveOn) autorunEl.hidden = !nb.reactiveOn;
    o.shown?.(!!nb.reactiveOn);
    if (nb.reactiveOn) {
      const b = nb.budget, v = b === Infinity ? "always" : b === 0 ? "never" : String(b);
      if (![...autorunEl.options].some((x) => x.value === v)) autorunEl.add(new Option(`${b / 1000} s`, v), autorunEl.querySelector('option[value="about"]') as HTMLOptionElement);
      autorunEl.value = v;
      autoLabel();
    }
    // (there as long as the notebook is reactive, greyed with nothing stale, and as wide whatever it counts: a run moves
    //  none of the buttons beside it. How long it would take is in its tooltip)
    const s = r?.staleSummary(), n = s?.cells.length ?? 0;
    if (runStaleEl.hidden !== !nb.reactiveOn) runStaleEl.hidden = !nb.reactiveOn;
    runStaleEl.disabled = !n || !!o.readOnly?.();
    const label = n ? `Run ${n} stale` : BAR_TEXT.runstale[0];
    if (runStaleEl.textContent !== label) runStaleEl.textContent = label;
    runStaleEl.title = n ? "" : BAR_TEXT.runstale[1];
    if (s && n) {
      // (an estimate from the cells' last run times: "+" when some were never timed)
      const t = s.ms < 1000 ? "under 1 s" : s.ms < 90000 ? `${Math.round(s.ms / 1000)} s` : `${Math.round(s.ms / 60000)} min`;
      const est = s.untimed === s.cells.length ? "" : `${s.ms < 1000 ? "<1 s" : `~${t}`}${s.untimed ? "+" : ""}`;
      runStaleEl.title = `Run the ${n === 1 ? "stale cell" : `${n} stale cells`}` + (est ? `: about ${t} by their last runs${s.untimed ? ` (${s.untimed} not timed yet)` : ""}` : " (not timed yet)");
    }
  }
  let shown = 0;
  nb.on("status", () => { cancelAnimationFrame(shown); shown = requestAnimationFrame(show); });
  nb.on("budget", show);
  return show;
}

/** Run all and Stop: one shows, by whether a cell in `cells` is running or waiting to. Returns its end. */
export function runOrStop(cells: HTMLElement, runAll: HTMLElement, stop: HTMLElement) {
  const showBusy = () => {
    const busy = !!cells.querySelector(".cell.running, .cell.queued");
    if (runAll.hidden !== busy) runAll.hidden = busy;
    if (stop.hidden !== !busy) stop.hidden = !busy;
  };
  const watch = new MutationObserver(showBusy);
  watch.observe(cells, { subtree: true, attributes: true, attributeFilter: ["class"], childList: true });
  return () => watch.disconnect();
}

// A notebook's language changes only when its user chooses another, and for
// one with code only once they confirm it: its code is written in the old
// language and won't run in the new one until rewritten.  Nothing else
// changes it (search, an agent): only opening or receiving a document.
/** Whether the notebook may go from language `from` to `to`: asked first when it has code (`base`: a language's base,
 *  the same language on another runtime, whose code still runs as it is). */
export function mayChangeLanguage(from: string, to: string, hasCode: boolean, base = (m: string) => m): boolean {
  if (to === from) return false;
  return !(hasCode && base(to) !== base(from) && !confirm(`Change this notebook's language from ${LANG_NAME[from] ?? from} to ${LANG_NAME[to] ?? to}?\n\nIts code is written in ${LANG_NAME[from] ?? from}: it won't run as ${LANG_NAME[to] ?? to} until it is rewritten.`));
}

/** Auto's About…: what makes the notebook reactive, in a few lines (index.html's #reactivedlg says the same). */
export const REACTIVE_ABOUT = {
  title: "Sagebrush notebooks are reactive",
  paras: [
    "When you run a cell, the cells that use what it defines run again by themselves, so every result on the page agrees with the code above it. You don't have to remember what to rerun.",
    "<b>Auto</b> sets how long those automatic reruns may take: cells that would take longer wait, marked <i>stale</i>, and <b>Run stale</b> runs them when you're ready. <b>Always</b> reruns everything that depends on a change; <b>Never</b> reruns nothing by itself.",
  ],
};
/** That dialog, for a page that hasn't it in its markup. */
export function reactiveAbout(): HTMLDialogElement {
  styleNotebookBar();
  const d = document.createElement("dialog");
  d.className = "sb-docdlg sbnb-about";
  d.setAttribute("aria-label", REACTIVE_ABOUT.title);
  d.innerHTML = `<form method="dialog" class="dhead"><h2>${REACTIVE_ABOUT.title}</h2><button aria-label="Close">✕</button></form>` + REACTIVE_ABOUT.paras.map((p) => `<p>${p}</p>`).join("") + `<p><a href="/articles/notebook/01-how-cells-run" target="_blank" rel="noopener">How cells run <span aria-hidden="true">↗</span></a></p>`;
  return d;
}

/**
 * The toolbar on one row wherever it can be: the search shrinks first (CSS); if the row still wraps, the bar tightens
 * one step at a time (.fit1, .fit2) until it fits, and loosens again when there is room; never while `free()` (a phone,
 * a narrow window: their own rows on purpose). And the search's placeholder, as much of it as its width shows: the
 * whole, "Search", or nothing beside the icon. `signal`: its observers end with it.
 */
export function fitBar(bar: HTMLElement, search: HTMLInputElement, free = () => false, signal?: AbortSignal) {
  const oneRow = () => { const items = ([...bar.children] as HTMLElement[]).filter((e) => e.offsetParent && !e.classList.contains("sp")); const t = items[0]?.offsetTop; return items.every((e) => Math.abs(e.offsetTop - t) < 4); };
  const fit = () => {
    bar.classList.remove("fit1", "fit2");
    if (free()) return;
    for (const step of ["fit1", "fit2"]) { if (oneRow()) return; bar.classList.remove("fit1", "fit2"); bar.classList.add(step); }
  };
  // The bar's own width, including its first layout. Fitting also changes its height, and its parent's.
  let wide = -1;
  const size = new ResizeObserver(([entry]) => {
    const width = entry.contentRect.width;
    if (width !== wide) { wide = width; if (width) fit(); }
  });
  size.observe(bar);
  const full = search.placeholder, ctx = document.createElement("canvas").getContext("2d")!;
  // When the bar wraps, the magnifier may be at either end of a row. Let the focused field
  // expand to its right as far as the bar allows, then to its left.
  const box = search.parentElement!;
  const placeSearch = () => {
    if (document.activeElement !== search) return;
    const r = bar.getBoundingClientRect();
    search.style.setProperty("--nbb-limit", `${r.width - 16}px`);
    search.style.setProperty("--nbb-room", `${r.right - box.getBoundingClientRect().left - 8}px`);
  };
  search.addEventListener("focus", placeSearch, { signal });
  const room = new ResizeObserver(() => {
    placeSearch();
    const cs = getComputedStyle(search), room = search.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    ctx.font = `${cs.fontSize} ${cs.fontFamily}`;
    const fits = (t: string) => ctx.measureText(t).width + 16 <= room; // (and the room the search field's own decoration keeps)
    const want = fits(full) ? full : fits("Search") ? "Search" : "";
    if (search.placeholder !== want) search.placeholder = want;
  });
  room.observe(search);
  room.observe(box);
  room.observe(bar);
  const changed = new MutationObserver(fit);
  changed.observe(bar, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["hidden"] });
  signal?.addEventListener("abort", () => { size.disconnect(); room.disconnect(); changed.disconnect(); });
  return fit;
}

// ---- the toolbar drawn by a page that hasn't it in its markup (the Agents page's notebook on a host)
const h = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, attrs: Record<string, string> = {}): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(tag), props);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};
const caret = () => h("span", { className: "sb-caret" }, { "aria-hidden": "true" });
export type NotebookBar = {
  bar: HTMLElement; runAll: HTMLButtonElement; stop: HTMLButtonElement; add: HTMLButtonElement; runStale: HTMLButtonElement;
  autorun: HTMLSelectElement; search: HTMLInputElement; results: HTMLUListElement; mode: HTMLSelectElement;
  fileBtn: HTMLButtonElement; fileMenu: HTMLElement; moreBtn: HTMLButtonElement; moreMenu: HTMLElement;
};
/**
 * The notebook page's toolbar, the same controls in the same order, with the same words and titles, as index.html's
 * .bar (web/test-notebook-bar.mjs checks they stay the same), each found by its data-nb (runall, stop, add, runstale,
 * autorun, docsearch, mode, filebtn, morebtn; the menus' filemenu and moremenu) rather than an id: a page may show
 * several. `modes`: the languages offered. The menus are drawn empty, for the page to fill.
 */
export function notebookBar(o: { modes?: readonly string[] } = {}): NotebookBar {
  styleNotebookBar();
  const T = BAR_TEXT;
  const bar = h("div", { className: "bar sbnb-bar" }, { role: "toolbar", "aria-label": "Notebook" });
  const btn = (key: keyof typeof T, cls = "") => h("button", { type: "button", className: cls, textContent: T[key][0], title: T[key][1] }, { "data-nb": key });
  const runAll = btn("runall", "primary"), stop = btn("stop", "stop"), add = btn("add"), runStale = btn("runstale");
  stop.hidden = add.hidden = runStale.hidden = true;
  const autorun = h("select", { title: T.autorun[1], hidden: true }, { "data-nb": "autorun", "aria-label": T.autorun[0] });
  for (const [v, t] of AUTORUN) autorun.add(new Option(t, v));
  const box = h("div", { className: "nb-docsearchbox" }, { role: "search" });
  const id = "sbnbr" + Math.random().toString(36).slice(2, 8);
  // (no "/" here: a page with several notebooks has no one search for it to go to)
  const search = h("input", { type: "search", placeholder: "Search functions", autocomplete: "off", spellcheck: false }, { "data-nb": "docsearch", "aria-label": T.search[1], "aria-controls": id, "aria-expanded": "false", "aria-autocomplete": "list" });
  const results = h("ul", { id, hidden: true, className: "nb-docresults" }, { role: "listbox", "aria-label": "Matching functions" });
  box.append(search, results);
  const mode = h("select", { title: T.mode[1] }, { "data-nb": "mode", "aria-label": T.mode[0] });
  for (const m of o.modes ?? MODES) mode.add(new Option(LANG_NAME[m] ?? m, m));
  const fileMenu = h("div", { className: "menu sbnb-menu", hidden: true }, { role: "menu", "aria-label": "File", "data-nb": "filemenu" });
  const moreMenu = h("div", { className: "menu sbnb-menu", hidden: true }, { role: "menu", "aria-label": "More", "data-nb": "moremenu" });
  fileMenu.id = id + "f"; moreMenu.id = id + "m";
  const fileBtn = h("button", { type: "button", title: T.file[1] }, { "data-nb": "filebtn", "aria-haspopup": "menu", "aria-expanded": "false", "aria-controls": fileMenu.id });
  fileBtn.append(T.file[0], caret());
  const moreBtn = h("button", { type: "button", textContent: "⋯", title: T.more[1] }, { "data-nb": "morebtn", "aria-haspopup": "menu", "aria-expanded": "false", "aria-controls": moreMenu.id, "aria-label": T.more[0] });
  bar.append(runAll, stop, add, runStale, autorun, box, h("span", { className: "sp" }), mode, fileBtn, moreBtn);
  return { bar, runAll, stop, add, runStale, autorun, search, results, mode, fileBtn, fileMenu, moreBtn, moreMenu };
}

// The toolbar's look, the notebook page's (index.html's rules for .bar, its buttons and selects, .menu, the function
// search and its dialog), for a page whose own styles are another's: scoped to .sbnb-bar, .sbnb-menu and .sb-docdlg,
// in the notebook page's light colors (--nbb-*), each a page's own if it sets it.
const CSS = `
.sbnb-bar, .sbnb-menu, .sb-docdlg { --nbb-bg: var(--nb-bg, #fbfaf7); --nbb-fg: var(--nb-fg, #1f2421); --nbb-muted: var(--nb-muted, #5d645f); --nbb-line: var(--nb-line, #d4d4cb); --nbb-cell: var(--nb-cell, #ffffff); --nbb-accent: var(--nb-accent, #4a6b49); --nbb-accent2: var(--nb-accent2, #8aa37b); --nbb-on-accent: var(--nb-on-accent, #ffffff); --nbb-err: var(--nb-err, #b3261e); --nbb-code: var(--nb-code, #f3f2ec); }
.sbnb-bar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin: 0 0 6px; padding: 6px 0; position: sticky; top: 0; z-index: 9; background: var(--nbb-bg); font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--nbb-fg); }
.sbnb-bar:has(.nb-docresults:not([hidden])) { z-index: 21; }
.sbnb-bar [hidden], .sbnb-menu[hidden], .sbnb-menu [hidden] { display: none !important; }
.sbnb-bar .sp { flex: 1; }
.sbnb-bar.fit1, .sbnb-bar.fit2 { gap: 6px; }
.sbnb-bar:is(.fit1, .fit2) > :is(button, select) { padding-left: 9px; padding-right: 9px; }
.sbnb-bar:is(.fit1, .fit2) > select { padding-right: 26px; }
.sbnb-bar.fit2 > [data-nb="runstale"] { max-width: 9.5em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sbnb-bar :is(button, select), .sb-docdlg button { font: inherit; border: 1px solid var(--nbb-line); background: var(--nbb-cell); color: var(--nbb-fg); border-radius: 6px; padding: 5px 12px; cursor: pointer; margin: 0; line-height: 1.5; }
.sbnb-bar select { -webkit-appearance: none; appearance: none; background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 8'%3E%3Cpath d='M1.5 1.5l4.5 4.5 4.5-4.5' fill='none' stroke='%237a807b' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E"); background-repeat: no-repeat; background-position: right 10px center; background-size: 11px 7px; padding-right: 30px; align-self: stretch; }
.sbnb-bar :is(button, select):hover { border-color: var(--nbb-accent2); }
.sbnb-bar :focus-visible, .sbnb-menu :focus-visible { outline: 2px solid var(--nbb-accent); outline-offset: 2px; }
.sbnb-bar button.primary, .sb-docdlg button.primary { background: var(--nbb-accent); border-color: var(--nbb-accent); color: var(--nbb-on-accent); }
.sbnb-bar button.stop { color: var(--nbb-err); }
.sbnb-bar [data-nb="runall"]::before { content: "▶ "; } .sbnb-bar [data-nb="stop"]::before { content: "■ "; }
.sbnb-bar [data-nb="runstale"] { border-color: var(--nbb-accent2); color: var(--nbb-accent); font-variant-numeric: tabular-nums; }
.sbnb-bar [data-nb="runstale"]:disabled { border-color: var(--nbb-line); color: var(--nbb-muted); opacity: .6; cursor: default; }
/* (Stop is as wide as the Run all it stands in for, Run stale as with two digits: a line of no height holds that width) */
.sbnb-bar :is([data-nb="stop"], [data-nb="runstale"])::after { content: "▶ ${BAR_TEXT.runall[0]}"; display: block; height: 0; overflow: hidden; visibility: hidden; white-space: nowrap; }
.sbnb-bar [data-nb="runstale"]::after { content: "Run 88 stale"; }
.sbnb-bar [data-nb="autorun"] { padding-left: 10px; }
.sbnb-bar .sb-caret { display: inline-block; width: .38em; height: .38em; margin: 0 .15em 0 .55em; border-right: 1.6px solid currentColor; border-bottom: 1.6px solid currentColor; transform: translateY(-.22em) rotate(45deg); vertical-align: middle; }
.sbnb-bar .nb-docsearchbox { position: relative; flex: 6 1 2.4em; min-width: 2.4em; max-width: 22em; align-self: stretch; display: flex; }
.sbnb-bar .nb-docsearchbox { container: sbnbsearch / inline-size; }
@container sbnbsearch (max-width: 8em) {
  .sbnb-bar [data-nb="docsearch"]:not(:focus) { cursor: pointer; }
  .sbnb-bar [data-nb="docsearch"]:focus { --wide: min(18em, 60vw, var(--nbb-limit, 100vw)); position: absolute; left: min(0px, var(--nbb-room, 100vw) - var(--wide)); top: 0; bottom: 0; width: var(--wide); z-index: 21; }
}
.sbnb-bar [data-nb="docsearch"] { width: 100%; box-sizing: border-box; font: inherit; padding: 5px 10px 5px 29px; border: 1px solid var(--nbb-line); border-radius: 6px; color: var(--nbb-fg); background: var(--nbb-cell) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Ccircle cx='6.8' cy='6.8' r='4.6' fill='none' stroke='%23767b77' stroke-width='1.6'/%3E%3Cpath d='M10.3 10.3 14 14' stroke='%23767b77' stroke-width='1.6' stroke-linecap='round'/%3E%3C/svg%3E") no-repeat 9px 50% / 14px 14px; }
.sbnb-bar .nb-docresults { position: absolute; right: 0; top: calc(100% + 4px); z-index: 20; width: min(600px, 92vw); max-height: 70vh; overflow-y: auto; margin: 0; padding: 4px; list-style: none; background: var(--nbb-cell); border: 1px solid var(--nbb-line); border-radius: 8px; box-shadow: 0 6px 24px rgba(0,0,0,.18); font-size: 14px; }
.sbnb-bar .nb-docresults li { padding: 5px 8px; border-radius: 5px; cursor: pointer; }
.sbnb-bar .nb-docresults li[aria-selected=true] { background: var(--nbb-code); }
.sbnb-bar .nb-docresults .sig { font: 13px ui-monospace, Menlo, monospace; overflow-wrap: anywhere; }
.sbnb-bar .nb-docresults .sum { font-size: 13px; color: var(--nbb-muted); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.sbnb-bar .nb-docresults li.area { cursor: default; border-bottom: 1px solid var(--nbb-line); border-radius: 0; margin-bottom: 2px; }
.sbnb-bar .nb-docresults li.area .sig { font: 600 13px system-ui, sans-serif; }
.sbnb-bar .nb-docresults li.area .sum { -webkit-line-clamp: 4; }
.sbnb-bar .nb-docresults .none { color: var(--nbb-muted); font-size: 13px; cursor: default; }
.sbnb-bar .nb-docresults .req a, .sb-docdlg [data-d="request"] { font-size: 13px; }
.sbnb-bar .badge { font: 11px system-ui, sans-serif; border: 1px solid var(--nbb-accent2); color: var(--nbb-accent2); border-radius: 4px; padding: 0 4px; margin-left: 6px; white-space: nowrap; }
.sbnb-bar .badge.st-works { border-color: #2e7d32; color: #2e7d32; } .sbnb-bar .badge.st-partly { border-color: #9a6b00; color: #9a6b00; } .sbnb-bar .badge.st-not-yet { border-color: #b3261e; color: #b3261e; }
.sb-docdlg { border: 1px solid var(--nbb-line); border-radius: 10px; background: var(--nbb-cell); color: var(--nbb-fg); padding: 14px 16px; width: min(780px, 94vw); font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
.sb-docdlg::backdrop { background: rgba(0,0,0,.35); }
.sb-docdlg .dhead { display: flex; gap: 12px; align-items: baseline; }
.sb-docdlg.sbnb-about { width: min(560px, 92vw); } .sb-docdlg.sbnb-about h2 { font-family: system-ui, sans-serif; }
.sb-docdlg h2 { flex: 1; margin: 0; font: 600 15px ui-monospace, Menlo, monospace; overflow-wrap: anywhere; }
.sb-docdlg pre { max-height: 62vh; overflow: auto; white-space: pre-wrap; font: 13px/1.45 ui-monospace, Menlo, monospace; background: var(--nbb-code); padding: 10px 12px; border-radius: 6px; }
.sb-docdlg .dfoot { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; font-size: 13px; color: var(--nbb-muted); }
.sbnb-menu { position: fixed; z-index: 1000; min-width: 210px; background: var(--nbb-cell); border: 1px solid var(--nbb-line); border-radius: 8px; padding: 4px; box-shadow: 0 6px 24px rgba(0,0,0,.18); font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--nbb-fg); }
.sbnb-menu button, .sbnb-menu a { display: flex; width: 100%; justify-content: space-between; align-items: center; gap: 18px; border: 0; border-radius: 5px; background: none; padding: 5px 10px; text-align: left; font: inherit; font-size: 14px; color: var(--nbb-fg); text-decoration: none; cursor: pointer; }
.sbnb-menu button:hover, .sbnb-menu button:focus, .sbnb-menu a:hover, .sbnb-menu a:focus { background: var(--nbb-code); outline: none; }
.sbnb-menu .sbnb-row { display: flex; justify-content: space-between; align-items: center; gap: 18px; padding: 3px 4px 3px 10px; font-size: 14px; }
.sbnb-menu .sbnb-row:has(> [hidden]) { display: none; }
.sbnb-menu .sbnb-row select { font: inherit; border: 1px solid var(--nbb-line); background: var(--nbb-cell); color: var(--nbb-fg); border-radius: 6px; padding: 5px 8px; min-width: 8.5em; }
.sbnb-menu hr { border: 0; border-top: 1px solid var(--nbb-line); margin: 4px 0; }
.sbnb-menu .danger { color: var(--nbb-err); }
.sbnb-menu button[aria-pressed="true"]::after, .sbnb-menu button[aria-checked="true"]::after { content: "✓"; color: var(--nbb-accent); }
.sbnb-menu button:disabled { opacity: .45; cursor: default; }
.sbnb-menu kbd { font-size: 11px; color: var(--nbb-muted); }
.sbnb-menu .note { padding: 5px 10px; color: var(--nbb-muted); font-size: 12px; max-width: 340px; }
`;
let styled = false;
/** The toolbar's styles, in the page once (last: scoped to the toolbar, they win over a page's rules for any button). */
export function styleNotebookBar() {
  if (styled || typeof document === "undefined") return;
  styled = true;
  const s = document.createElement("style");
  s.dataset.sbnbBar = "";
  s.textContent = CSS;
  document.head.append(s);
}
