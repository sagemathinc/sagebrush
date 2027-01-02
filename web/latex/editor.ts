// The LaTeX editor's core, shared by the file page (page.ts, mount) and the embeddable component (component.ts,
// mountEditor): the source (a textarea, the highlighter's lines drawn behind it), the preview (the engine worker, the
// request gate, the patching of changed groups) and the two kept in sync (Follow, Show, a double-click). It knows no
// files: a host gives it the text, its own elements, a place for messages and, if it shows images, their resolver.
import { RenderGate, type Token } from "./gate";
import { Highlighter } from "./highlight";
import { mark } from "./marks";
import { watchdog, patience } from "./watchdog";
import { autoClose } from "./envclose";
import { loadTools } from "./agent-tools";
import { safePreviewHtml } from "../safe-preview";

declare const __SB_LATEX_TEST__: boolean | undefined;

export const FOLLOW_KEY = "sagebrush-latex-follow";
/** this browser has had the preview's engine once */
const HAD_KEY = "sagebrush-latex-had";
// (this browser's settings: none where it keeps nothing; page.ts's too)
const kept = (k: string) => { try { return localStorage.getItem(k); } catch {} };
export const keep = (k: string, v: string | number) => { try { localStorage.setItem(k, String(v)); } catch {} };

export type EditorOpts = {
  left: HTMLElement;              // the source's box
  right: HTMLElement;             // the preview's scrolling box
  preview: HTMLElement;           // the preview's page (the groups go in here)
  text: string;
  large?: boolean;                // a large file: the highlighter draws it plain
  readOnly?: boolean;
  workerUrl: URL;
  say(t: string): void;
  // the image names: the same object is sent with every request; a host that resolves them fills it and calls request()
  images?: Record<string, string | { why: string }>;
  onImageRefs?(refs: string[], tok: Token): void;
  // the files \input and \include read (inputs.ts): the host fills `known` (by workspace path), bumps `version` and
  // calls request(); they are sent again only when the version changed (or to a new worker), and the names the
  // document asked for come back to onInputRefs
  inputs?: { docPath: string; known: Map<string, unknown>; version: number };
  onInputRefs?(refs: string[], tok: Token): void;
  // the first render waits for begin() (or for an edit)
  later?: boolean;
  // the code items' saved results (`sagebrush latex run`'s file, page.ts): the same object is sent with every request;
  // the host fills it and calls request(); the worker checks its wrapper version, the renderer each result
  sage?: { wrapper: string | null; saved: unknown[] };
  /** The page can run the document's code (Run): a code item not run yet says how */
  run?: boolean;
  onEdit?(): void;                // after each edit by the person (not setText), once the request for it is made
};

export type Editor = ReturnType<typeof createEditor>;

// (the preview's chunks in the page, drawn.ts, and what a long document needs before its first render: a chunk of their own,
//  /sagebrush-latex-drawn.js, fetched with the engine; an agent's latex_build, which shows no page, never does. Asked for
//  again after a failure)
type Drawn = typeof import("./drawn");
const drawnUrl = new URL("sagebrush-latex-drawn.js", import.meta.url).href;
let drawnMod: Promise<Drawn> | null = null, drawnTries = 0;
export const drawnChunk = () => (drawnMod ??= (import(drawnTries++ ? `${drawnUrl}?try=${drawnTries}` : drawnUrl) as Promise<Drawn>).catch((e) => { drawnMod = null; throw e; }));

export function createEditor(o: EditorOpts) {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = ""): HTMLElementTagNameMap[K] => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
  const { right, preview, say } = o;

  // ---- the editor (a textarea, with the highlighter's lines drawn behind it)
  const ed = el("div", "tex-ed");
  const hl = el("div", "tex-hl"); hl.setAttribute("aria-hidden", "true");
  const src = el("textarea", "tex-src"); src.spellcheck = false; src.setAttribute("aria-label", "LaTeX source");
  src.value = o.text;
  if (o.readOnly) src.readOnly = true;
  // (the gutter: the source's diagnostics' markers, beside their lines in the textarea's left padding, above it so a
  //  marker can be hovered: diags.ts)
  const gut = el("div", "tex-gut");
  ed.append(hl, src, gut); o.left.appendChild(ed);
  const highlighter = new Highlighter(hl, o.text, !!o.large);
  src.addEventListener("scroll", () => { hl.scrollTop = src.scrollTop; hl.scrollLeft = src.scrollLeft; gut.style.transform = "translateY(" + -src.scrollTop + "px)"; });
  // (the source's diagnostics: a missing or unsupported package, an undefined control sequence, of the check of the
  //  text now in the editor; an edit clears them until the next reply)
  //  The code that places and draws them, and their styles, are the tools' chunk's (diags.ts sourceMarks,
  //  /sagebrush-latex-tools.js), fetched only when a check has one of their kinds: out of the page module every .tex
  //  open fetches (#15468). `seq` drops a fetch's result once an edit or a later reply came; `marks` is there once a
  //  check had one.
  let marks: { set(text: string, next: any[]): void; fit(): void } | null = null, seq = 0;
  // (diags.ts's KINDS: the check's problems the source marks)
  const SOURCE_KINDS = new Set(["nopkg", "unsupported", "package", "undefined"]);
  const showDiags = (problems: any[] | undefined) => {
    const n = ++seq, text = src.value, ps = (problems ?? []).filter((p) => SOURCE_KINDS.has(p?.kind));
    if (!ps.length) { marks?.set(text, []); return; }
    loadTools().then((m) => { if (n !== seq || destroyed || src.value !== text) return; marks ??= m.sourceMarks(highlighter, gut); marks.set(text, m.place(text, ps)); }, (e) => console.warn("LaTeX source marks:", e));
  };
  // long lines wrap (the textarea and the lines behind it alike), unless a line is over the highlighter's LONG_LINE
  // (16 KiB): then neither wraps, as before (a wrapped line of a MiB is laid out again on every keystroke)
  let wrapped: boolean | null = null;
  const setWrap = () => {
    const w = highlighter.longLines === 0;
    if (w === wrapped) return;
    wrapped = w; src.wrap = w ? "soft" : "off"; ed.classList.toggle("nowrap", !w);
  };
  setWrap();
  // (the lines behind are as wide and tall as the textarea's text, inside its scrollbars, so they wrap at the same width)
  const fit = () => { hl.style.right = src.offsetWidth - src.clientWidth + "px"; hl.style.bottom = src.offsetHeight - src.clientHeight + "px"; marks?.fit(); };
  const fitObs = new ResizeObserver(fit); fitObs.observe(src);

  // ---- the preview: engine worker, gate, patching
  const gate = new RenderGate();
  gate.load(); gate.loaded(gate.token());
  let count: (() => void) | null = null;
  let worker: Worker | null = null, inflight: Token | null = null, queued = false, restartedAt = -1;
  const dog = watchdog();
  // (more of a long document drawn: what reads the preview's elements looks again)
  let V: ReturnType<Drawn["drawnList"]> | null = null;
  const drew = () => { if (!destroyed && posCurrent()) for (const [f, more] of [...rendered]) if (more) f(); };
  let groupPos: number[] = [];   // per group, the source offset where it begins (-1: unknown), from the shown reply
  // (the shown reply's positions sorted, as [offset, group] pairs, ties by group: built once per installed reply)
  let posIndex: [number, number][] = [];
  // the document and revision the shown reply was made for: positions hold only while the source is still that
  // revision (ux2 r2 #1; every edit moves the gate's revision, so the check is O(1), never a comparison of the text)
  let posTok: Token | null = null;
  const rendered = new Map<() => void, boolean>();
  let destroyed = false;
  let inputsSent = -1;
  // ---- till the preview is there for the first time: said in its place, over it, so nothing moves as it comes, and only
  //      when it takes a moment. Its engine is a download, the first time in this browser a new one; without a network it
  //      can't come: said, tried again once there's one, and by the button
  let wait: HTMLElement | null = el("div"), missing = false;
  wait.role = "status"; wait.style.cssText = "position:sticky;top:0;height:0"; right.prepend(wait); // (its look: style.ts)
  const tell = (cls: string, text: string, ...more: HTMLElement[]) => { if (wait) { wait.className = "tex-wait" + cls; wait.replaceChildren(el("span"), ...more); wait.firstChild!.textContent = text; } };
  const came = () => { keep(HAD_KEY, 1); wait?.remove(); wait = null; };
  const waits = () => tell("", kept(HAD_KEY) ? "Preparing the preview…" : "Downloading the LaTeX preview, the first time only…");
  const again = () => { if (missing && !destroyed) { missing = false; waits(); startWorker(); request(); } };
  const cannot = () => {
    missing = true; inflight = null; dog.stop();
    const why = navigator.onLine ? "Couldn't load the LaTeX preview." : "No network: the LaTeX preview comes once you're online.";
    if (!wait) return say(why);
    const b = el("button"); b.textContent = "Try again"; b.onclick = again;
    tell(" no", why, b);
  };
  addEventListener("online", again);
  waits();
  const startWorker = () => {
    worker?.terminate();
    inputsSent = -1;
    const w = worker = new Worker(o.workerUrl, { type: "module", name: "sagebrush-latex" });
    worker.onmessage = (m) => {
      // (replaced since: its reply isn't of what the new one was asked)
      if (w !== worker) return;
      if (m.data?.began) { if (wait) tell("", src.value.length > 2 ** 18 ? "Preparing the preview: a long document takes a few seconds…" : "Preparing the preview…"); return count?.(); }
      // (the test build only: the page test can hold a reply here; elsewhere this folds away)
      // (the first pages alone: the rest is still waited for, by the watchdog too)
      const held = typeof __SB_LATEX_TEST__ !== "undefined" && __SB_LATEX_TEST__ ? (globalThis as any).__sbTexReplyHold?.(m.data?.rev) : undefined;
      const take = () => { if (w === worker && !destroyed) onReply(m.data); };
      if (held) void held.then(take);
      else if (V) take();
      else { if (!m.data?.first) dog.stop(); drawnChunk().then((d) => { if (!V) { V = d.drawnList({ right, preview, drew, safe: safePreviewHtml }); if (paper) V.printMode(true); } take(); }, () => { if (w === worker) cannot(); }); }
    };
    // (an error without words: its script couldn't be had)
    worker.onerror = (e) => { if (e.message) say("the preview's engine stopped"); else cannot(); };
  };
  // (its print layout asked for before there is anything to print)
  let paper = false, part = false; // (part: only the first pages are there)
  let begun = false, signal: ReturnType<typeof setTimeout> | undefined;
  const begin = () => { if (!begun) request(); };
  const request = () => {
    if (missing && !wait) again(); // (it was here before: tried again at each edit)
    if (destroyed || missing || !gate.canSend() || !worker) return;
    if (inflight) { queued = true; return; }
    const t = gate.token();
    inflight = t; queued = false; begun = true;
    // (the watchdog, watchdog.ts: 15 s, more for a long text, then the worker is replaced, but a timer the page's own blocking made late
    //  waits once more for a reply already queued; once per source revision, then it stays stopped)
    // (counted from when the engine has what it needs, never while that's still being downloaded)
    count = () => dog.start(() => {
      inflight = null;
      if (restartedAt === t.rev) { say("stopped: this document takes too long"); wait?.remove(); delete right.dataset.redraw; return; }
      restartedAt = t.rev; startWorker(); request();
    }, patience(src.value.length));
    // (the page shown stays as it is till then; when that takes a moment, a quiet sign beside it: style.ts)
    signal ??= setTimeout(() => { if (!wait) right.dataset.redraw ??= "1"; }, 700);
    mark("tex-request", { rev: t.rev });
    const inputs = o.inputs && o.inputs.version !== inputsSent ? { docPath: o.inputs.docPath, known: [...o.inputs.known], version: o.inputs.version } : undefined;
    if (o.inputs) inputsSent = o.inputs.version;
    const images = o.images ?? {};
    worker.postMessage({ began: 1, diff: 1, ...(version === null ? { first: 1 } : {}), doc: t.doc, rev: t.rev, text: src.value, images, ...(inputs ? { inputs } : {}), ...(o.sage?.saved.length ? { sage: { wrapper: o.sage.wrapper, saved: o.sage.saved } } : {}), ...(o.run ? { run: 1 } : {}) });
  };
  // (the latest current reply's check data, check.ts, and the source it is of: latex_check's, agent-tools.ts)
  let lastCheck: { text: string; rev: number; check: any } | null = null;
  const onReply = (r: any) => {
    if (destroyed) return;
    // (the check of a reply already taken, made exact once the names' chunk came (worker.ts): taken if it is of the
    //  reply now shown and the source is still that reply's)
    if (r.checkOnly) {
      if (lastCheck && lastCheck.rev === r.rev && lastCheck.text === src.value) { lastCheck.check = r.check; showDiags(r.check?.problems); }
      return;
    }
    // (a long document's first pages, while the rest of it is drawn: nothing but what is seen, no places in the source yet)
    if (r.first) {
      if (wait) came();
      right.dataset.redraw = "first"; part = true;
      V!.change(r.diff, null, false); version = r.rev as number;
      return V!.patch(() => mark("tex-first", { rev: r.rev }));
    }
    const tReply = performance.now();
    mark("tex-parse-done", { rev: r.rev });
    dog.stop();
    if (r.missing) return cannot();
    inflight = null;
    if (queued) request();
    if (!inflight) { clearTimeout(signal); signal = undefined; delete right.dataset.redraw; }
    const ok = gate.accept(r);
    if (!ok.patch) return;
    if (wait) came();
    // (a change to something else than the page has: never, but then all of it is asked for again, by a new worker)
    if (r.ok && r.base !== null && r.base !== version) { startWorker(); request(); return; }
    if (r.ok) part = false;
    if (!r.ok) { say("the preview failed: " + String(r.error).slice(0, 200)); return; }
    // (this reply's check kept before its patch: a small patch is done within schedulePatch, and the host's onRendered
    //  listeners, Run's among them, read lastCheck() then; set after, they saw the check of the text before this edit)
    if (ok.current) { lastCheck = { text: src.value, rev: r.rev as number, check: r.check }; showDiags(r.check?.problems); }
    // (the page's text width as the class and geometry set it (engine/page.mjs): the page's usual width stands for the
    //  class's own (its base); another, wider or narrower in proportion, as a4paper with geometry's margins. Set before
    //  the patch, so the page the rendered listeners see has it)
    if (ok.current) { const p = r.page, w = p && p.textwidth > 0 && p.base > 0 && p.textwidth !== p.base ? +(46 * p.textwidth / p.base).toFixed(2) + "em" : ""; if (preview.style.maxWidth !== w) preview.style.maxWidth = w; }
    schedulePatch(r);
    preview.dataset.replyMs = String(Math.round(performance.now() - tReply));
    if (ok.current) { o.onImageRefs?.(r.imageRefs as string[], gate.token()); o.onInputRefs?.((r.inputRefs ?? []) as string[], gate.token()); }
  };

  // the last reply's list is the page's, whatever its revision: each reply is the change from the one before it. Then the
  // page is brought to it (drawn.ts), unless a newer one overtakes
  let version: number | null = null;
  const schedulePatch = (r: any) => {
    const rev = r.rev as number, pos = Array.isArray(r.pos) ? (r.pos as number[]) : [];
    V!.change(r.diff, r.base, !!r.check?.beamer);
    version = rev;
    V!.patch(() => {
      groupPos = pos; posTok = { doc: r.doc as number, rev };
      posIndex = [];
      pos.forEach((q, i) => { if (q >= 0) posIndex.push([q, i]); });
      posIndex.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      // (§6: the patch of this revision done, then the frame after it: the preview's paint)
      mark("tex-patch-done", { rev });
      requestAnimationFrame(() => mark("tex-paint", { rev }));
      // (a Follow put off while the preview was behind: done now, if this reply is of the source as it is)
      if (followPending && follow && posCurrent()) { followPending = false; showCursor(false); }
      // (the host's listeners: the preview now shows the source as it is)
      if (posCurrent()) for (const f of [...rendered.keys()]) f();
    });
  };

  // ---- editing
  const edited = (byPerson: boolean) => {
    gate.edit(); mark("tex-input", { rev: gate.token().rev });
    seq++; marks?.set(src.value, []);
    highlighter.update(src.value);
    setWrap();
    request();
    if (byPerson) o.onEdit?.();
  };
  // (a "}" typed that completes \begin{X}: \end{X} put on the next line as well, envclose.ts, the caret left after the
  //  "}" for X's arguments. The browser's own insertion, a second undo step after the "}" (one undo takes back only the
  //  close); its nested input event is folded into the person's, so one edit, one render. Never for a paste, an IME
  //  composition, a selection or setText)
  let closing = false, typedOver = false;
  // (whether the "}" replaces a selection: known only before the browser applies it, so read in beforeinput, for the
  //  input event that follows it)
  src.addEventListener("beforeinput", () => { typedOver = src.selectionStart !== src.selectionEnd; });
  src.addEventListener("input", (ev) => {
    const e = ev as InputEvent, over = typedOver;
    typedOver = false;
    if (closing || over || src.readOnly || e.isComposing || e.inputType !== "insertText" || e.data !== "}" || src.selectionStart !== src.selectionEnd) return;
    const at = src.selectionStart, ins = autoClose(src.value, at);
    if (!ins) return;
    closing = true;
    // (the caret moved away and back first: the browser then starts a new undo step, not one with the typed "}")
    try { src.setSelectionRange(at - 1, at - 1); src.setSelectionRange(at, at); if (!document.execCommand("insertText", false, ins)) src.setRangeText(ins, at, at, "end"); } finally { closing = false; }
    src.setSelectionRange(at, at);
  });
  src.addEventListener("input", () => { if (!closing) edited(true); });
  // the host's own change of the text: drawn and rendered as an edit is, but not reported back to it (onEdit)
  const setText = (t: string) => { if (t === src.value) return; src.value = t; edited(false); };

  // ---- source and preview in sync
  // the source line of an offset; the textarea scrolled so that line is a third of the way down (the highlighter's
  // line elements give the wrapped lines' real heights)
  const revealSource = (a: number, b: number) => {
    src.focus(); src.setSelectionRange(a, b);
    src.scrollTop = Math.max(0, highlighter.topOf(src.value, a) - src.clientHeight / 3);
  };
  // the positions are of the shown reply's revision: after an edit since (its reply still to come, or one that
  // failed), no sync either way (ux2 r2 #1)
  const posCurrent = () => gate.current(posTok);
  let followPending = false;
  // the index of the first entry whose offset is above off (a binary search; preview.dataset.syncVisits: its probes)
  const above = (off: number) => {
    let lo = 0, hi = posIndex.length, visits = 0;
    while (lo < hi) { const m = (lo + hi) >> 1; visits++; if (posIndex[m][0] <= off) lo = m + 1; else hi = m; }
    preview.dataset.syncVisits = String(visits);
    return lo;
  };
  // the group whose source starts last at or before an offset (of groups starting at the same offset, the last)
  const groupAt = (off: number) => { const i = above(off) - 1; return i >= 0 ? posIndex[i][1] : -1; };
  // a group's source range: from where it begins to where the next group (by offset) does, else the text's end
  const rangeOf = (k: number): { start: number; end: number } | null => {
    const start = groupPos[k];
    if (start === undefined || start < 0) return null;
    const nx = above(start);
    return { start, end: nx < posIndex.length ? posIndex[nx][0] : src.value.length };
  };
  // a word (or any text) from the preview, found in its group's source range; else the group's start
  const findIn = (k: number, text: string) => {
    const r = rangeOf(k);
    if (!r) return null;
    const t = text.trim();
    if (t) { const i = src.value.indexOf(t, r.start); if (i >= 0 && i < r.end) return { start: i, end: i + t.length }; }
    return { start: r.start, end: r.start };
  };
  // inverse: a double-click in the preview puts the cursor at that place in the source (the word clicked, searched
  // from where its group begins to where the next one does; else the group's start)
  preview.addEventListener("dblclick", (ev) => {
    const w = (ev.target as HTMLElement).closest(".ch") as HTMLElement | null;
    const k = V?.indexOf(w) ?? -1;
    if (k < 0 || !rangeOf(k)) return;
    if (!posCurrent()) { say("the preview is behind the source: try again when it has caught up"); return; }
    const at = findIn(k, getSelection()?.toString() ?? "")!;
    revealSource(at.start, at.end);
  });
  // forward: the cursor's group shown in the preview (Follow: only when it is out of view; Show: always, and flashed)
  const showCursor = (force: boolean) => {
    if (!posCurrent()) { if (force) say("the preview is behind the source: try again when it has caught up"); else followPending = true; return; }
    const k = groupAt(src.selectionStart);
    const g = V?.at(k);
    if (!g) return;
    const r = g.getBoundingClientRect(), v = right.getBoundingClientRect();
    if (!force && r.top >= v.top && r.top < v.bottom - 24) return;
    g.scrollIntoView({ block: "center" });
    if (force) { g.classList.add("sync-flash"); setTimeout(() => g.classList.remove("sync-flash"), 900); }
  };
  let follow = kept(FOLLOW_KEY) !== "0";
  const setFollow = (on: boolean) => { follow = on; keep(FOLLOW_KEY, on ? 1 : 0); if (on) showCursor(false); };
  for (const e of ["keyup", "click"]) src.addEventListener(e, () => { if (follow) showCursor(false); });

  drawnChunk().catch(() => {});
  startWorker();
  if (!o.later) request();

  return {
    src, hl, gate, preview, request, begin, setText,
    getText: () => src.value,
    posCurrent, showCursor, setFollow, following: () => follow, revealSource,
    // each group with a known position, in order, with its source range [start, end) (UTF-16 offsets into the text)
    groups: () => { const out: { el: HTMLElement; start: number; end: number }[] = []; (V?.els() ?? []).forEach((g, k) => { const r = rangeOf(k); if (r) out.push({ el: g, ...r }); }); return out; },
    groupOf: (el: Node | null) => V?.indexOf((el instanceof Element ? el : el?.parentElement)?.closest(".ch") ?? null) ?? -1,
    findIn, rangeOf, say, right,
    // the shown groups' elements (`at`: the k-th, drawn), and the one in them with an id, drawn too
    els: () => V?.els() ?? [], at: (k: number) => V?.at(k), find: (id: string) => V?.find(id) ?? null,
    // the check data of the preview now shown, if it is of the source now in the editor (else null: one is coming)
    lastCheck: () => (lastCheck && lastCheck.text === src.value ? lastCheck.check : null),
    // (`more`: also each time more of a long document is drawn, with no change of its text)
    onRendered: (f: () => void, more = false) => { rendered.set(f, more); return () => { rendered.delete(f); }; },
    whole: async (now?: boolean) => (V ? V.whole(now) : () => {}), long: () => !!V?.long(),
    /** the preview alone in the browser's print dialog; in its print layout, for a browser an agent drives (print.ts) */
    print: () => { if (V && !part) void V.print(say); else say("The preview is still on its way: print it once all of it is there."); },
    printMode: (on: boolean) => { paper = on; V?.printMode(on); },
    destroy: () => { destroyed = true; V?.stop(); removeEventListener("online", again); dog.stop(); worker?.terminate(); worker = null; fitObs.disconnect(); rendered.clear(); },
  };
}
