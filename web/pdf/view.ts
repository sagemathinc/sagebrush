// A PDF's pages, drawn by PDF.js: the lazy chunk sagebrush-pdf.js (web/build.ts), loaded by the Files panel's preview
// (web/workspace/preview.ts) when a PDF is first opened there, never by a page bundle.
// Vendor provenance and license: vendor/pdfjs/README.md and LICENSE.
// (first: what PDF.js calls that an older browser lacks, ./polyfill.ts)
import "./polyfill";
import * as lib from "../vendor/pdfjs/pdf.min.mjs";
import { needsOnce } from "../needs-once.js";
import { keepChunks } from "../keep-chunk.js";
import { drawScale, fitScale as fitFor, shownWidth, STEP, stepFrom, zoomStep } from "./zoom";

const pdfjs: any = lib;
// (the worker is the vendored one, copied beside this chunk by the build as sagebrush-pdf-worker.js, after the same
// polyfill)
pdfjs.GlobalWorkerOptions.workerSrc = new URL("sagebrush-pdf-worker.js", import.meta.url).href;

// PDF.js's data, beside the chunk (web/build.ts, from web/vendor/pdfjs): the predefined CMaps (a CJK font's text
// without them is drawn as nothing) packed into one file, read once, and the JPEG 2000 and JBIG2 decoders (wasm; an
// image in either drawn as nothing without them).  Asked by the worker through this factory (useWorkerFetch false),
// so only these files are fetched, by their names; the standard fonts stay the system's and ICC profiles aren't used.
export const PDF_DATA = { cmaps: "sagebrush-pdf-cmaps.bin", wasm: { "openjpeg.wasm": "sagebrush-pdf-openjpeg.wasm", "jbig2.wasm": "sagebrush-pdf-jbig2.wasm" } as Record<string, string> };
const here = (name: string) => new URL(name, import.meta.url).href;
// (whether one of them couldn't be had offline: it is kept only once a PDF needed it, web/build.ts KEPT_ONCE)
let lacking = false;
const fetchBytes = async (name: string) => {
  const used = keepChunks(name);
  const r = await fetch(here(name)).catch((e) => { lacking ||= navigator.onLine === false; throw e; });
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  used();
  return new Uint8Array(await r.arrayBuffer());
};
// (the CMaps' pack: a 4-byte little-endian length, that many bytes of JSON { name: [offset, length] } with offsets
// from the end of the JSON, then the files; read once, again after a failure)
let cmapPack: Promise<{ index: Record<string, [number, number]>; data: Uint8Array }> | null = null;
export function unpack(b: Uint8Array): { index: Record<string, [number, number]>; data: Uint8Array } {
  const n = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(0, true);
  return { index: JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + n))), data: b.subarray(4 + n) };
}
class PackedData {
  async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    if (kind === "cMapUrl") {
      cmapPack ??= fetchBytes(PDF_DATA.cmaps).then(unpack, (err) => { cmapPack = null; throw err; });
      const { index, data } = await cmapPack;
      const at = Object.hasOwn(index, filename) ? index[filename] : null;
      if (!at) throw new Error(`No CMap ${filename}`);
      return data.slice(at[0], at[0] + at[1]);
    }
    if (kind === "wasmUrl" && Object.hasOwn(PDF_DATA.wasm, filename)) return fetchBytes(PDF_DATA.wasm[filename]);
    throw new Error(`Not shipped: ${kind} ${filename}`);
  }
}
const dataOptions = () => ({ useWorkerFetch: false, BinaryDataFactory: PackedData, cMapPacked: true, useSystemFonts: true });

/** At most this many pixels on a page's canvas (its width times its height), whatever the zoom: past it, drawn smaller. */
const MAX_PIXELS = 2 ** 24;

// (a copy: PDF.js hands the buffer to its worker, which would leave the caller's bytes empty; no eval. An aborted
// signal destroys the loading task, which rejects the load: nothing is drawn after it)
async function open(bytes: Uint8Array, signal?: AbortSignal): Promise<{ task: any; doc: any }> {
  signal?.throwIfAborted();
  const task = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, ...dataOptions() });
  const stop = () => void task.destroy().catch(() => {});
  signal?.addEventListener("abort", stop, { once: true });
  try {
    const doc = await task.promise;
    signal?.throwIfAborted();
    return { task, doc };
  } catch (err) {
    stop();
    signal?.throwIfAborted();
    throw new Error(`This isn't a PDF that can be read: ${(err as Error)?.message ?? err}`);
  } finally {
    signal?.removeEventListener("abort", stop);
  }
}

// (a scale within MAX_PIXELS for a page of this size at scale 1)
const capped = (w: number, h: number, scale: number) => Math.min(scale, Math.sqrt(MAX_PIXELS / Math.max(1, w * h)));

/** Page `pageNumber` (1-based) of the PDF `bytes`, drawn at `scale` (1: a PDF point a pixel) on a canvas off the page:
 * its pixels.  Throws for a page out of range or bytes that aren't a PDF. */
export async function renderPdfPage(bytes: Uint8Array, pageNumber: number, scale = 1): Promise<ImageData> {
  if (!(scale > 0) || !Number.isFinite(scale)) throw new Error(`The scale must be a positive number, not ${scale}`);
  const { task, doc } = await open(bytes);
  try {
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > doc.numPages) throw new Error(`Page ${pageNumber} is out of range: this PDF has ${doc.numPages} page${doc.numPages === 1 ? "" : "s"}`);
    const page = await doc.getPage(pageNumber);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: capped(base.width, base.height, scale) });
    const w = Math.max(1, Math.floor(viewport.width)), h = Math.max(1, Math.floor(viewport.height));
    const canvas: HTMLCanvasElement | OffscreenCanvas = typeof document !== "undefined" ? Object.assign(document.createElement("canvas"), { width: w, height: h }) : new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    try {
      await page.render({ canvasContext: ctx, viewport }).promise;
      return ctx.getImageData(0, 0, w, h);
    } finally {
      canvas.width = canvas.height = 0;
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
}

/** Page `pageNumber`'s text (1-based), as PDF.js reads it: its items' strings joined.  What a CJK font's codes mean
 * comes from the CMaps, so this is a check of them that no installed font changes. */
export async function pdfPageText(bytes: Uint8Array, pageNumber: number): Promise<string> {
  const { task, doc } = await open(bytes);
  try {
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > doc.numPages) throw new Error(`Page ${pageNumber} is out of range: this PDF has ${doc.numPages} page${doc.numPages === 1 ? "" : "s"}`);
    const page = await doc.getPage(pageNumber);
    try {
      return (await page.getTextContent()).items.map((i: any) => i.str ?? "").join("");
    } finally {
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
}

/** Where a viewer is: its page and its zoom. */
export type PdfAt = { page: number; mode: "fit" | "zoom"; zoom: number };
/** A viewer of the PDF `bytes` in `host`: one page at a time on a canvas, Previous and Next ("Page i of N", and
 * ArrowLeft/ArrowRight, PageUp/PageDown while it has focus), zoom − and + and Fit width, drawn at the screen's pixel
 * ratio.  Rejects if the bytes aren't a PDF or its first page can't be drawn; `dispose` lets go of everything.  An
 * aborted `signal` (the preview closed while the PDF loads) stops the load and rejects with its reason, nothing drawn.
 * `from`: where another viewer was (its `at()`), for a newer version of the same file. */
export async function mountPdfViewer(host: HTMLElement, bytes: Uint8Array, signal?: AbortSignal, from?: PdfAt): Promise<{ dispose(): void; pages: number; at(): PdfAt }> {
  const { task, doc } = await open(bytes, signal);
  const pages: number = doc.numPages;
  if (!(pages >= 1)) {
    void task.destroy();
    throw new Error("This PDF has no pages");
  }
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}) => Object.assign(document.createElement(tag), props);
  const root = el("div", { className: "sbpdf", tabIndex: 0 });
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", "PDF");
  root.style.cssText = "display:flex;flex-direction:column;gap:8px;outline-offset:2px";
  const bar = el("div", { className: "sbpdf-bar" });
  bar.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:6px";
  const btn = (text: string, label: string, onclick: () => void) => {
    const b = el("button", { type: "button", textContent: text, onclick, title: label });
    b.setAttribute("aria-label", label);
    return b;
  };
  const prev = btn("‹", "Previous page", () => go(current - 1));
  const next = btn("›", "Next page", () => go(current + 1));
  const label = el("span", { className: "sbpdf-page" });
  label.setAttribute("aria-live", "polite");
  const out = btn("−", "Zoom out", () => zoomBy(1 / STEP));
  const inn = btn("+", "Zoom in", () => zoomBy(STEP));
  const fit = btn("Fit width", "Fit width", () => { mode = "fit"; redraw(); });
  const spacer = el("span");
  spacer.style.flex = "1";
  bar.append(prev, label, next, spacer, out, inn, fit);
  const view = el("div", { className: "sbpdf-view" });
  view.style.cssText = "overflow:auto;text-align:center";
  const canvas = el("canvas");
  canvas.style.cssText = "display:inline-block;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.25)";
  view.append(canvas);
  root.append(bar, view);
  lacking = false;
  const lacks = el("div", { className: "note", textContent: `Some text or pictures may be missing here. ${needsOnce("A part of the PDF preview")}` });
  host.append(root);

  let current = Math.min(Math.max(1, from?.page ?? 1), pages), mode: "fit" | "zoom" = from?.mode ?? "fit", zoom = from?.zoom ?? 1, shownScale = 0, disposed = false, page: any = null, render: any = null, generation = 0;
  const ctx = canvas.getContext("2d")!;
  // (the scale that fits the page's width in the viewer, and a step from the scale shown: zoom.ts, tested there)
  const fitScale = (w: number) => fitFor(view.clientWidth || host.clientWidth || 600, w);
  const zoomBy = (f: number) => {
    if (!page) return;
    // (from the scale drawn: Fit width's, measured again now, can differ once a scrollbar took some of the width)
    const now = stepFrom(mode, shownScale, () => fitScale(page.getViewport({ scale: 1 }).width), zoom);
    zoom = zoomStep(now, f);
    mode = "zoom";
    redraw();
  };
  const go = (n: number) => {
    if (n < 1 || n > pages || n === current) return;
    current = n;
    redraw();
  };
  // (a page that can't be drawn: said on its label, the viewer still usable)
  const redraw = () => void draw().catch(() => { if (!disposed) label.textContent = `Page ${current} of ${pages} can't be shown`; });
  // (one drawing at a time: a newer one cancels the one in progress; root.dataset.page is the page drawn last)
  async function draw(): Promise<void> {
    const g = ++generation;
    label.textContent = `Page ${current} of ${pages}`;
    prev.disabled = current <= 1;
    next.disabled = current >= pages;
    render?.cancel();
    render = null;
    try {
      const p = await doc.getPage(current);
      if (disposed || g !== generation) return;
      page = p;
      const base = p.getViewport({ scale: 1 });
      const css = drawScale(mode, () => fitScale(base.width), zoom);
      const dpr = Math.max(1, globalThis.devicePixelRatio || 1);
      const viewport = p.getViewport({ scale: capped(base.width, base.height, css * dpr) });
      // (a fresh canvas size clears it; drawn into, then shown at its CSS size)
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      shownScale = css;
      // (at least a pixel each way: a very wide, short page at Fit width is a thin strip, never nothing)
      canvas.style.width = `${shownWidth(base.width, css)}px`;
      canvas.style.height = `${Math.max(1, Math.round(base.height * css))}px`;
      const r = (render = p.render({ canvasContext: ctx, viewport }));
      await r.promise;
      if (disposed || g !== generation) return;
      render = null;
      if (lacking && !lacks.isConnected) root.insertBefore(lacks, view);
      root.dataset.page = String(current);
      root.dataset.scale = String(css);
      // (the drawings landed: a test waits for the next one, never for a time)
      root.dataset.draws = String(Number(root.dataset.draws ?? 0) + 1);
    } catch (err) {
      if (disposed || g !== generation || (err as Error)?.name === "RenderingCancelledException") return;
      throw err;
    }
  }
  const keys = (ev: KeyboardEvent) => {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const d = ev.key === "ArrowLeft" || ev.key === "PageUp" ? -1 : ev.key === "ArrowRight" || ev.key === "PageDown" ? 1 : 0;
    if (!d) return;
    ev.preventDefault();
    go(current + d);
  };
  root.addEventListener("keydown", keys);
  // (Fit width follows the viewer's width)
  let lastWidth = 0, queued = 0;
  const resized = new ResizeObserver(() => {
    const w = view.clientWidth;
    if (mode !== "fit" || w === lastWidth || queued) return;
    lastWidth = w;
    queued = requestAnimationFrame(() => { queued = 0; if (!disposed) redraw(); });
  });
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    generation++;
    resized.disconnect();
    if (queued) cancelAnimationFrame(queued);
    root.removeEventListener("keydown", keys);
    render?.cancel();
    canvas.width = canvas.height = 0;
    root.remove();
    // (the loading task's destroy lets go of the document, its pages and its worker)
    void task.destroy().catch(() => {});
  };
  signal?.addEventListener("abort", dispose, { once: true });
  try {
    await draw();
    signal?.throwIfAborted();
  } catch (err) {
    dispose();
    signal?.throwIfAborted();
    throw err;
  }
  lastWidth = view.clientWidth;
  resized.observe(view);
  return { dispose, pages, at: () => ({ page: current, mode, zoom }) };
}
