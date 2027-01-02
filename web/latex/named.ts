// The files a document in the page names, read for its preview: \input's and \include's (inputs.ts) and its images
// (images.ts), asked for by the engine's replies, or by the text itself before a long document's first render. Part of the
// chunk /sagebrush-latex-drawn.js (drawn.ts): none is read before there is a preview.
import type { Entry, Workspace } from "../workspace/api";
import { includedCount, type Known } from "./inputs";
import { IMAGE_EXTS } from "./images";
import { EDIT_MAX } from "./save";
import type { Token } from "./gate";
import type { buildDeps } from "./page";

declare const __SB_LATEX_TEST__: boolean | undefined;

/** The files a document's text names, as the engine will ask for them once it has read it (the names \input, \include,
 * \bibliography, \usepackage and \documentclass have there), and its pictures: for the host to look for beforehand. */
export function namesIn(text: string, jobname: string) {
  const files = new Set<string>(), images = new Set<string>();
  for (const m of text.matchAll(/\\(documentclass|usepackage|RequirePackage|input|include|bibliography|includegraphics)\b\*?\s*(?:\[[^\]]{0,2000}\]\s*)?(?:\{([^{}]{0,4000})\}|(?<=\\input\s+)([\w./-]{1,200}))/g)) {
    if (files.size > 256 || images.size > 256) break;
    // (in a comment)
    if (/(^|[^\\])(\\\\)*%/.test(text.slice(text.lastIndexOf("\n", m.index) + 1, m.index))) continue;
    const c = m[1], names = (m[2] ?? m[3]).split(/graphics|in|class/.test(c) ? "\n" : ",").map((n) => n.trim()).filter((n) => n && !/[\\#]/.test(n));
    if (c === "bibliography" && names.length) files.add(jobname + ".bbl");
    for (const n of names) if (c === "includegraphics") images.add(n); else files.add(/^in/.test(c) ? n : c === "bibliography" ? (/\.bib$/i.test(n) ? n : n + ".bib") : n + (c === "documentclass" ? ".cls" : ".sty"));
  }
  return { files: [...files], images: [...images] };
}

export function namedFiles(o: {
  ws: Workspace;
  /** the .tex's path now, and its text */
  path(): string; text(): string;
  /** a long document: rendered as seldom as can be */
  long: boolean;
  /** filled here, given to the engine with each request (editor.ts) */
  inputs: { known: Map<string, Known>; version: number }; images: Record<string, string | { why: string }>;
  request(): void; sameDoc(t: Token): boolean; signal: AbortSignal;
  /** the page's own copies of what these files are read by (page.ts) */
  deps: typeof buildDeps;
}) {
  const { ws, path, inputs, images, signal } = o;
  const [, imageCandidates, graphicsPathOf, notFoundWhy, sniffImage, admitImageBytes, IMAGE_BOUNDS, engineInputs, admitInput] = o.deps;
  let inputBytes = 0, readingInputs = false, inputsAsked: string[] = [];
  const inputsWanted = new Set<string>();
  // (all that can be known now, before the document is rendered again: where a name's first place holds no file, the next)
  const moreInputs = () => { if (inputs.known.size < 1024) for (const p of engineInputs(path(), inputs.known).wanted(inputsAsked)) inputsWanted.add(p); return inputsWanted.size; };
  // (a long document takes seconds to render: what its files and its images bring comes in one go)
  let bring = false;
  const brought = () => { if (bring && !(o.long && (readingInputs || resolving))) { bring = false; o.request(); } };
  const readInputs = async (refs: string[], tok: Token) => {
    inputsAsked = refs;
    if (!moreInputs() || readingInputs) return;
    readingInputs = true;
    let changed = false;
    try {
      for (let at = new Map<string, Promise<Entry | undefined>>(); inputsWanted.size || moreInputs();) for (const p of inputsWanted) {
        for (const q of inputsWanted) if (!at.has(q) && at.size < 1024) at.set(q, ws.stat(q).catch(() => undefined));
        inputsWanted.delete(p);
        if (inputs.known.has(p) || inputs.known.size >= 1024) continue;
        const e = await at.get(p);
        if (!alive(tok)) { inputsWanted.clear(); return; }
        let k: Known;
        if (!e || e.kind !== "file" || e.trashed) k = { absent: true };
        else if (e.remote && !e.cloud) k = { why: "it is in the cloud; open it on the device that made it" };
        else {
          let r: { entry: Entry; content: Uint8Array } | null = null;
          try { r = await ws.readUpTo(p, EDIT_MAX + 1); } catch {}
          const now = await ws.stat(p).catch(() => undefined);
          if (!alive(tok)) { inputsWanted.clear(); return; }
          if (!r) k = { why: "not readable" };
          else if (!now || now.fid !== e.fid || r.entry.fid !== e.fid || now.updated !== e.updated) k = { why: "changed while it was read" };
          else {
            const count = includedCount(inputs.known);
            k = admitInput(r.content, inputBytes, count, undefined, p);
            if ("text" in k) inputBytes += r.content.length;
          }
        }
        inputs.known.set(p, k); changed = true;
      }
    } finally { readingInputs = false; }
    if (changed && alive(tok)) { inputs.version++; bring = true; }
    brought();
  };
  // (a file the document read, or looked for, changed: forgotten, so the next render asks for it and it is read again)
  const unwatchInputs = ws.watch((c) => {
    let again = false;
    for (const op of c.ops ?? []) for (const q of [op.path, op.to]) if (q && inputs.known.has(q)) {
      const k = inputs.known.get(q)!; if ("text" in k) inputBytes -= new TextEncoder().encode(k.text).length;
      inputs.known.delete(q); again = true;
    }
    if (again) { inputs.version++; o.request(); }
  });
  signal.addEventListener("abort", () => unwatchInputs());

  // ---- images (r5 §3): resolved as TeX does (images.ts), read by identity, checked, shown from blob: URLs
  const blobs = new Set<string>();
  let imageBytes = 0;
  // One resolver at a time (i1c01 A3-1): a reply's names join the queue, and only the running loop reads, counts and
  // keeps images, so no two resolutions are admitted against the same count or bytes, and a name is read once.
  const wanted = new Set<string>();
  let resolving = false;
  // (a read that completes after this page was disposed of keeps nothing: E.destroy leaves the gate's document current)
  const alive = (tok: Token) => !signal.aborted && o.sameDoc(tok);
  // (\graphicspath, from the source: when it changes, every name is resolved again)
  let source: string | undefined, search = { doc: "", dirs: [] as string[] };
  const imageSearch = () => {
    const text = o.text(), doc = path();
    if (text === source && doc === search.doc) return search;
    source = text;
    const dirs = graphicsPathOf(text);
    if (doc !== search.doc || JSON.stringify(dirs) !== JSON.stringify(search.dirs)) {
      search = { doc, dirs };
      wanted.clear(); everywhere = null;
      for (const n of Object.keys(images)) delete images[n];
      dropImages(); imageBytes = 0;
    }
    return search;
  };
  // (a name not found: the files of the same name elsewhere, from one listing of the workspace per resolution)
  let everywhere: Promise<Entry[]> | null = null;
  const elsewhere = async (name: string) => {
    everywhere ??= ws.list("/", { recursive: true }).catch(() => [] as Entry[]);
    const leaf = name.replace(/^.*\//, ""), want = /\.[A-Za-z0-9]+$/.test(leaf) ? [leaf] : IMAGE_EXTS.map((x) => leaf + x);
    return (await everywhere).filter((e) => e.kind === "file" && !e.trashed && !e.path.startsWith("/Trash/") && want.includes(e.path.replace(/^.*\//, ""))).map((e) => e.path).slice(0, 3);
  };
  const resolveImages = async (refs: string[], tok: Token) => {
    imageSearch();
    for (const name of refs) if (!Object.hasOwn(images, name)) wanted.add(name);
    if (resolving) return;
    resolving = true;
    everywhere = null;
    let changed = false;
    try {
      // (a Set visits names added while it is iterated: those from replies that came during an await)
      for (const name of wanted) {
        wanted.delete(name);
        if (Object.hasOwn(images, name)) continue;
        if (Object.keys(images).length >= IMAGE_BOUNDS.perDocument) { images[name] = { why: "too many images" }; changed = true; continue; }
        // A new search can join this loop during any read. Each answer belongs to the search that asked for it.
        const at = search;
        const c = imageCandidates(name, at.doc, at.dirs);
        if (!c.ok) { images[name] = { why: c.why }; changed = true; continue; }
        let found: Entry | undefined;
        for (const p of c.paths) { const e = await ws.stat(p).catch(() => undefined); if (e && e.kind === "file" && !e.trashed) { found = e; break; } }
        if (!alive(tok)) { wanted.clear(); return; }
        if (at !== imageSearch()) continue;
        if (!found) {
          const why = notFoundWhy(at.doc, c.searched, await elsewhere(name), false, name);
          if (!alive(tok)) { wanted.clear(); return; }
          if (at !== imageSearch()) continue;
          images[name] = { why }; changed = true; continue;
        }
        if ((found.size ?? 0) > IMAGE_BOUNDS.perImage || imageBytes + (found.size ?? 0) > IMAGE_BOUNDS.total) { images[name] = { why: "too large" }; changed = true; continue; }
        let r: { entry: Entry; content: Uint8Array };
        // (the test build only: the page test can hold an image read here; elsewhere this folds away)
        if (typeof __SB_LATEX_TEST__ !== "undefined" && __SB_LATEX_TEST__) await (globalThis as any).__sbTexImageRead?.(found.path);
        try { r = await ws.readUpTo(found.path, IMAGE_BOUNDS.perImage); } catch { if (alive(tok) && at === imageSearch()) { images[name] = { why: "not readable" }; changed = true; } continue; }
        // (the same file, by identity, when the read completes; else dropped)
        const now = await ws.stat(found.path).catch(() => undefined);
        if (!alive(tok)) { wanted.clear(); return; }
        if (at !== imageSearch()) continue;
        if (!now || now.fid !== found.fid || r.entry.fid !== found.fid || now.updated !== found.updated) { images[name] = { why: "changed while it was read" }; changed = true; continue; }
        // (the bytes actually read, against the size admitted and what is kept, before any blob is made)
        const why = admitImageBytes(r.content.length, found.size, imageBytes);
        if (why) { images[name] = { why }; changed = true; continue; }
        const sn = sniffImage(r.content);
        if (!sn.ok) { images[name] = { why: sn.why }; changed = true; continue; }
        if (sn.pixels !== null && sn.pixels > IMAGE_BOUNDS.megapixels * 1e6) { images[name] = { why: "too large" }; changed = true; continue; }
        imageBytes += r.content.length;
        const url = URL.createObjectURL(new Blob([r.content as BlobPart], { type: sn.mime }));
        blobs.add(url); images[name] = url; changed = true;
      }
    } finally { resolving = false; }
    if (changed && alive(tok)) bring = true;
    brought();
  };
  const dropImages = () => { for (const u of blobs) URL.revokeObjectURL(u); blobs.clear(); };
  signal.addEventListener("abort", dropImages);
  window.addEventListener("pagehide", dropImages, { signal });
  // (back in this tab, an image not found is looked for again: the file may have been moved or added meanwhile)
  window.addEventListener("focus", () => {
    let again = false;
    for (const [n, v] of Object.entries(images)) if (typeof v !== "string" && v.why.startsWith("not found")) { delete images[n]; again = true; }
    if (again) o.request();
  }, { signal });
  return {
    images: resolveImages, inputs: readInputs,
    // The editor sends the cache before the engine can ask for the new source's images.
    currentImages() { imageSearch(); return images; },
    /** The files the text names itself, looked for now. */
    ahead: async (tok: Token) => { const n = namesIn(o.text(), engineInputs(path(), inputs.known).jobname); await Promise.all([readInputs(n.files, tok), resolveImages(n.images, tok)]); },
  };
}
