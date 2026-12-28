// The notebook toolbar's function search (as index.html's, so the Agents page's notebooks (agents/notebook-chrome.ts)
// have the same one): the functions the notebook's language has, and only
// those: Sage's, every public function of Sagebrush's Sage library with its signature and docstring (docs-index.json,
// made by lib/_pyjs_docsearch.py at build time); MATLAB's, its built-ins (docs-index-matlab.json,
// lib/_matlab_docsearch.py); Magma's, the intrinsics Magma mode binds (docs-index-magma.json, lib/_magma_docsearch.py);
// Python's, numpy, scipy and the standard library as Sagebrush has them (docs-index-python.json,
// lib/_python_docsearch.py). Ranked as lib/_pyjs_docsearch.py ranks: every word must match; the name counts most. A
// language without an index says so.
// (the indexes, their ranking and their examples: web/docsearch.ts, shared with the board's code editor)
import { DOC_INDEX, DOC_UPSTREAM, STATUS_WORDS, docHead, docStatus, docWords, entryExamples, findArea, prepareIndex, prepareUpstream, requestUrl, searchIndexes, searchWithUpstream, type DocEntry } from "./docsearch.ts";
import { esc } from "./notebook/highlight.js";
import { LANG_NAME } from "./notebook-bar.ts";

// (each language's index and its upstream names, fetched once for the page, whichever search asks first)
const docIndexes: Record<string, Promise<DocEntry[] | null>> = {}, docUpstream: Record<string, Promise<any> | undefined> = {};
/** The index of `lang` (null: it has none), and its upstream names fetched beside it. `base`: where the indexes are
 *  (default: relative to the page, as on the notebook page). */
export function loadDocIndex(lang: string, base?: string): Promise<DocEntry[] | null> {
  if (!DOC_INDEX[lang]) return Promise.resolve(null);
  const at = (f: string) => (base ? new URL(f, base).href : f);
  docIndexes[lang] ??= fetch(at(DOC_INDEX[lang])).then((r) => r.json()).then((d) => prepareIndex(d, lang)).catch((e) => {
    // (offline, an index never used online isn't kept: the next search tries again)
    delete docIndexes[lang];
    throw e;
  });
  // (with it, the real system's names the index lacks, its Not yet results: web/docsearch.ts DOC_UPSTREAM; without
  // them, as the app has none, the search is the index's alone)
  docUpstream[lang] ??= fetch(at(DOC_UPSTREAM[lang])).then((r) => (r.ok ? r.json() : null)).then((d) => d && prepareUpstream(d, lang)).catch(() => {
    delete docUpstream[lang];
    return null;
  });
  return docIndexes[lang];
}
/** The upstream names of `lang` as loaded so far (a promise), or undefined. */
export const docUpstreamOf = (lang: string) => docUpstream[lang];
// (the agents' search_docs: every language's index, the notebook's own first,
// or the one asked for; an index that doesn't load is left out. The search
// box stays the notebook's language only.)
export async function searchAllDocs(mode: string, query: string, limit: number, only?: string) {
  if (!docWords(query).length) return [];
  const langs = only ? [only] : [mode, ...Object.keys(DOC_INDEX).filter((l) => l !== mode)];
  const idxs = await Promise.all(langs.map((l) => loadDocIndex(l).then((x) => [l, x] as [string, DocEntry[] | null], () => [l, null] as [string, null])));
  const ups = await Promise.all(langs.map((l) => docUpstream[l] ?? null));
  // (every language's documented results, then its undocumented names, then its Not yet ones: as searchWithUpstream)
  const hits = searchIndexes(idxs, query, limit);
  for (const tier of ["present", "absent"]) if (hits.length < limit) hits.push(...searchIndexes(langs.map((l, i) => [l, idxs[i][1] && ups[i] ? ups[i][tier] : null]), query, limit - hits.length));
  return hits;
}

export type DocDialog = { dlg: HTMLDialogElement; title: HTMLElement; body: HTMLElement; close: HTMLButtonElement; insert: HTMLButtonElement; request: HTMLAnchorElement };
/** The function's documentation dialog, as index.html has it (#docdlg), made for a page that hasn't one. */
export function makeDocDialog(cls = "sb-docdlg"): DocDialog {
  const dlg = document.createElement("dialog");
  dlg.className = cls;
  const id = "sbdoct" + Math.random().toString(36).slice(2, 8);
  dlg.setAttribute("aria-labelledby", id);
  dlg.innerHTML = `<div class="dhead"><h2 id="${id}"></h2><button type="button" data-d="close">Close</button></div>
  <pre></pre>
  <div class="dfoot"><button type="button" class="primary" data-d="insert">Insert the examples into a new cell</button><a data-d="request" target="_blank" rel="noopener noreferrer" title="Ask for it: opens a public GitHub issue, in a new tab." hidden>Request it</a><span>In a cell, <code>name?</code> shows this, <code>name??</code> the source.</span></div>`;
  const q = <T extends Element>(s: string) => dlg.querySelector(s) as T;
  return { dlg, title: q("h2"), body: q("pre"), close: q('[data-d="close"]'), insert: q('[data-d="insert"]'), request: q('[data-d="request"]') };
}

/**
 * The search box `input`, its results `list` under it, and the dialog a result opens (`dlg`), for the notebook whose
 * language is `mode()`: a result's examples go into a new cell (`insert`) only in a notebook of its language.
 * Returns the box's controls: hide() closes its results (the language changed), and searchDocs for the page's tools.
 */
export function mountDocSearch(o: { input: HTMLInputElement; list: HTMLElement; dlg: DocDialog; mode(): string; insert(code: string, e: DocEntry): void; base?: string; idPrefix?: string; within?: () => HTMLElement | null; signal?: AbortSignal }) {
  const { input: docInput, list: docList } = o, d = o.dlg;
  const pre = o.idPrefix ?? "doc";
  async function searchDocs(query: string, limit = 20) {
    if (!docWords(query).length) return [];
    const idx = await loadDocIndex(o.mode(), o.base);
    if (!idx) return null;
    const up = await docUpstream[o.mode()];
    // (whether this search had the upstream names, for tests and agents driving the page)
    docInput.dataset.upstream = up ? "loaded" : "none";
    return searchWithUpstream(idx, up, query, limit);
  }
  // (the results under the search box, which is in the toolbar's middle: moved
  // right as far as needed to be within the window, or within `within` (a pane), and no wider than it)
  function placeDocList() {
    docList.style.right = "0px";
    const w = o.within?.()?.getBoundingClientRect();
    if (w) docList.style.maxWidth = `${Math.max(240, w.width - 16)}px`;
    const r = docList.getBoundingClientRect(), left = (w?.left ?? 0) + 8;
    if (r.left < left) docList.style.right = `${r.left - left}px`;
  }
  addEventListener("resize", () => { if (!docList.hidden) placeDocList(); }, { signal: o.signal });
  let docHits: DocEntry[] = [], docSel = 0, docSeq = 0, docNoIndex = false, docFailed = false, docArea: any = null;
  // (a catalog result's status, as a badge)
  const docBadge = (e: DocEntry) => { const st = docStatus(e); return st ? `<span class="badge st-${st}">${STATUS_WORDS[st]}</span>` : ""; };
  // (and as data-status on its row, for tests and agents driving the page: works, partly or not-yet)
  const docData = (e: DocEntry) => { const st = docStatus(e); return st ? ` data-status="${st}"` : ""; };
  // (the area the query names, above the results: its badge, title and evidence, and Request for it; web/coverage-areas.mts)
  const docAreaRow = (a: any) => `<li class="area" data-area="${esc(a.id)}"${a.badge !== "none" ? ` data-status="${esc(a.badge)}"` : ""}><div class="sig">${esc(a.title)}${a.badge !== "none" ? `<span class="badge st-${esc(a.badge)}">${STATUS_WORDS[a.badge as keyof typeof STATUS_WORDS]}</span>` : ""}</div><div class="sum">${esc(a.line)} <a href="${esc(requestUrl(o.mode(), a.title))}" data-request-url="${esc(requestUrl(o.mode(), a.title))}" target="_blank" rel="noopener noreferrer" title="Ask for more of it: opens a public GitHub issue, in a new tab">Request</a></div></li>`;
  function showDocList() {
    const mode = o.mode(), lang = LANG_NAME[mode] ?? mode, q = docInput.value.trim();
    // (a Request link after the results, and after a search with no match: a public GitHub issue, in a new tab)
    // (with an area's line and no function, the area's own Request is the one: no second one for the query)
    const req = !docFailed && !docNoIndex && q && !(docArea && !docHits.length) ? `<li class="none req"><a href="${esc(requestUrl(mode, q))}" data-request-url="${esc(requestUrl(mode, q))}" target="_blank" rel="noopener noreferrer" title="Ask for it: opens a public GitHub issue, in a new tab">${docHits.length ? "Not what you need? " : ""}Request “${esc(q)}” in ${esc(lang)}</a></li>` : "";
    const area = !docFailed && !docNoIndex && docArea ? docAreaRow(docArea) : "";
    docList.innerHTML = area + (docHits.length
      ? docHits.map((e, i) => `<li role="option" id="${pre}${i}" aria-selected="${i === docSel}"${docData(e)}><div class="sig">${esc(docHead(e))}${docBadge(e)}${e.open_problem ? '<span class="badge">open problem</span>' : ""}${e._nex ? `<span class="badge">${e._nex} example${e._nex > 1 ? "s" : ""}</span>` : ""}</div><div class="sum">${esc(docStatus(e) === "not-yet" && e.alternative ? "Instead: " + e.alternative : e.summary || "(no documentation yet)")}</div></li>`).join("") + req
      : `<li class="none">${docFailed ? "The function search couldn't load its index (offline? It is kept for offline use once it has been used online)." : docNoIndex ? `There is no function search for ${lang} notebooks yet: it has Sage's, Python's, Magma's and MATLAB's functions.` : `No ${docArea ? "single " : ""}${LANG_NAME[mode] ?? ""} function's documentation has all of these words.`}</li>` + req);
    docList.hidden = false;
    placeDocList();
    docInput.setAttribute("aria-expanded", "true");
    if (docHits.length) docInput.setAttribute("aria-activedescendant", pre + docSel);
    document.getElementById(pre + docSel)?.scrollIntoView({ block: "nearest" });
  }
  function hideDocList() {
    docList.hidden = true;
    docInput.setAttribute("aria-expanded", "false");
    docInput.removeAttribute("aria-activedescendant");
  }
  docInput.addEventListener("input", async () => {
    const q = docInput.value, seq = ++docSeq;
    if (!q.trim()) return hideDocList();
    let hits: DocEntry[] | null = null, failed = false;
    try {
      hits = await searchDocs(q);
    } catch {
      failed = true;
    }
    if (seq !== docSeq) return; // a later keystroke won
    docHits = hits ?? [];
    docArea = hits ? findArea(await docUpstream[o.mode()] ?? null, q) : null;
    if (seq !== docSeq) return;
    docNoIndex = hits === null && !failed;
    docFailed = failed;
    docSel = 0;
    showDocList();
  });
  docInput.addEventListener("focus", () => { loadDocIndex(o.mode(), o.base).catch(() => {}); if (docInput.value.trim() && docHits.length) showDocList(); });
  docInput.addEventListener("blur", () => setTimeout(hideDocList, 150));
  docInput.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!docHits.length) return;
      docSel = (docSel + (e.key === "ArrowDown" ? 1 : docHits.length - 1)) % docHits.length;
      showDocList();
    } else if (e.key === "Enter" && docHits.length && !docList.hidden) {
      e.preventDefault();
      openDoc(docHits[docSel]);
    } else if (e.key === "Escape") {
      hideDocList();
      docInput.blur();
    }
  });
  docList.addEventListener("mousedown", (e) => {
    const li = (e.target as Element).closest("li[role=option]");
    if (!li) return;
    e.preventDefault();
    openDoc(docHits[+li.id.slice(pre.length)]);
  });
  let docOpen: DocEntry | null = null;
  function openDoc(e: DocEntry) {
    if (!e) return;
    hideDocList();
    docOpen = e;
    d.title.textContent = docHead(e);
    const st = docStatus(e);
    // (a name only the real system's list has: what the result says of it, all there is)
    d.body.textContent = e.upstream ? e.summary : ((st ? `${STATUS_WORDS[st]} in Sagebrush` + (e.differs?.length ? ":\n" + e.differs.map((x) => "- " + x).join("\n") : ".") + (e.alternative ? `\nInstead: ${e.alternative}` : "") + "\n\n" : "") + (e.doc || "(no documentation yet)") + `\n\nModule: ${e.module}   Kind: ${e.kind}` + (e.source ? `\nSource: ${e.source}` : ""));
    // (a Partly or Not yet function can be asked for)
    d.request.hidden = st !== "partly" && st !== "not-yet";
    d.request.href = d.request.dataset.requestUrl = requestUrl(e.lang, e.name);
    // (its examples go into a notebook of its own language only: inserting never changes the notebook's)
    d.insert.hidden = !e._nex || e.lang !== o.mode();
    d.dlg.showModal();
  }
  d.close.onclick = () => d.dlg.close();
  d.insert.onclick = () => {
    // (a catalog entry's examples are its own: catalog/SCHEMA.md; the older
    // indexes' are in the docstring)
    // (each with the imports it needs, its setup: it runs in a fresh notebook, CORR-012-1)
    const code = docOpen ? entryExamples(docOpen) : "";
    d.dlg.close();
    if (!code || !docOpen || docOpen.lang !== o.mode()) return;
    o.insert(code, docOpen);
  };
  // Changing languages or opening TimeTravel also cancels results still on their way.
  return { hide: () => { ++docSeq; docHits = []; hideDocList(); }, searchDocs, load: () => loadDocIndex(o.mode(), o.base) };
}
