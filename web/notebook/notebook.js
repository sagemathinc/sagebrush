// Sagebrush's notebook: cells as in Jupyter (prompts, command and edit mode,
// Jupyter's keys, drag to reorder, + Code / + Text between cells), outputs
// (text, pictures, typeset math, 3D views, animations, @interact controls),
// Markdown cells with math, and Tab completion.  No framework: plain DOM in an
// element you give it.  Two plug-in points (web/notebook/types.ts):
//
//   - a Kernel runs code: WorkerKernel (worker-kernel.js) is Sagebrush in a
//     Web Worker, in this page; a CoCalc project kernel can be another.
//   - a Store keeps the document: IndexedDB, a file, CoCalc's Jupyter syncdb,
//     ...  attach(store) loads it, saves changes to it, and applies changes
//     from elsewhere (another tab, a collaborator, an agent) as they come.
//
//   const nb = createNotebook(document.querySelector("#cells"), { kernel, mode: "sage" });
//   await nb.attach(store);      // or nb.load(doc) and nb.on("change", (doc) => ...)
//
// See web/notebook/README.md.
import { codeMark } from "../../src/code-mark.ts";
import css from "./notebook.css" with { type: "text" };
import { render as renderMarkdown, renameAttachmentRefs } from "../markdown.ts";
import { BlockEditor } from "../board/blocks.ts";
import { cocalcBlobUrl, loadRemotePicture, pictureOf, safeHtml, safeImage } from "../safe-html.ts";
import { fetchEditor, mdWanted } from "../mdedit/option.ts";
import { closePickerWithin, openColorPicker, openPicker, parseColor, toHex } from "../color-picker.ts";
import { PixelBudget, dataUrl, imageSize, imageSizeOf, pictureKey } from "../image-size.ts";
import { FILE_KEY, IMAGE_BYTES_MAX, IMAGE_COPY, IMAGES_AT_ONCE, embedAttachmentsWith, filePathOf, imageType, isFileEntry, referencedPaths, toBase64 } from "../workspace/image-store.ts";
import { ImageUrls } from "../workspace/image-urls.ts";
import { safeSvg, RASTER_URL, XLINK_NS } from "../safe-svg.js";
import { createOutputFrames, PACKAGED_SHELL, OUTPUT_MATH, mathSrcdoc } from "./output-frames.js";
import { LIMITS as FRAME_PROTOCOL } from "../output-shell/protocol.js";
import { analysisFromWire } from "../../src/analysis-wire.ts";
import { attachmentNotes, exactAttachments, exactMetadata, markedAttachments, withAttachmentNotes, withAttachments, withMark } from "../../src/exact-json.ts";
export { safeSvg };
import { fallbackOf } from "./fallback-kernel.js";
import { cellId } from "./ipynb.js";
import { FALLBACK_BASE, fitCells, fitSource, joinNote, splitNote, withCellIds } from "./nbformat.js";
import { PLOTLY, figureJSON } from "../plotly/figure.mjs";
import "../plotly/output.js";
import { Reactive, SCOPE_SEP, renameFlags, renameTaken } from "../../src/notebook-reactive.ts";

// A remote kernel's rich output (HTML, Markdown, SVG), isolated (OUT-ISO phase 2 for host kernels, issue #3539): the
// page's origin holds the device's signing key, and same-origin script could use it, so markup a host sent is never
// put in the page's DOM.  It is drawn by the renderer shell in an opaque frame (output-frames.js: sandbox
// "allow-scripts", never allow-same-origin; the packaged srcdoc form until the hosted shell site exists), which
// sanitizes it again (safe-html.ts, safe-svg.js).  The element keeps the outputs and holds a frame area only while it
// is in the document: moved (a cell's buffer swapped in, a parked result shown) it remounts; removed (any clear) its
// area, frame and port are gone.  Without the shell (a bundle built without it) the output is its text, never inline.
let hostFrames = null, hostSeq = 0;
// (the frames follow the page's theme: its own choice, data-theme on the root, else the system's)
const pageTheme = () => {
  const t = document.documentElement.dataset.theme;
  return t === "dark" || t === "light" || t === "contrast" ? t : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
};
const followTheme = (frames) => {
  const follow = () => frames.setTheme(pageTheme());
  follow();
  new MutationObserver(follow).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", follow);
  return frames;
};
const outputFrames = () => {
  if (!PACKAGED_SHELL) return null;
  return (hostFrames ??= followTheme(createOutputFrames({ srcdoc: PACKAGED_SHELL })));
};
// A remote kernel's math (issue #3601): typeset by KaTeX inside the frame, never on this page. Only a frame showing math
// gets KaTeX (output-frames.js mathSrcdoc: fetched with integrity, inlined into that frame's srcdoc). These frames are
// their own set, at most MATH_FRAME_CAP live (each parses about 600 KB of srcdoc; the rest wait as placeholders, as any
// frame past a cap). Until the files are in, or if they can't be, the math is its text.
export const MATH_FRAME_CAP = 8;
let mathFramesP = null;
// (a failed load isn't kept: the next math output tries again, so a passing network error doesn't turn math off for
//  the rest of the page's life)
const mathFrames = () => (mathFramesP ??= mathSrcdoc(PACKAGED_SHELL).then((srcdoc) => {
  if (!srcdoc) { mathFramesP = null; return null; }
  return followTheme(createOutputFrames({ srcdoc, cap: MATH_FRAME_CAP }));
}));
// (a host's math as its text: its TeX, or the whole of a text with several equations in it)
const hostTex = (el) => (el.sbOutputs?.length > 1 ? el.sbBundle?.["text/latex"] : null) ?? el.sbOutputs?.find((o) => o.kind === "math")?.body;
const hostText = (el) => {
  const pre = document.createElement("pre");
  pre.className = "txt";
  pre.textContent = (el.sbBundle?.["text/plain"] ?? hostTex(el) ?? "(output from a remote kernel)") + "\n";
  return el.replaceChildren(pre);
};
class HostOutput extends HTMLElement {
  connectedCallback() {
    const math = !!this.sbOutputs?.some((o) => o.kind === "math");
    const frames = math ? null : outputFrames();
    if (!this.sbOutputs || (!math && !frames)) return hostText(this);
    if (!math) return this.place(frames);
    // (math: its text until the math frames are ready; placed then, if this element is still where it was put)
    hostText(this);
    const mine = (this.sbMounting = {});
    mathFrames().then((f) => { if (f && this.sbMounting === mine && this.isConnected) this.place(f); });
  }
  place(frames) {
    this.sbArea = frames.area(`host-${++hostSeq}`, this, { title: "Output from a remote kernel" });
    this.sbArea.render(this.sbOutputs);
  }
  disconnectedCallback() { this.sbMounting = null; this.sbArea?.dispose(); this.sbArea = null; }
}
if (globalThis.customElements && !customElements.get("sb-host-output")) customElements.define("sb-host-output", HostOutput);

export const SCENE3D = "application/vnd.sagebrush.scene3d+json";
export const GRAPH = "application/vnd.sagebrush.graph+json";
// (a remote kernel's 3D scene, as text, past which it isn't parsed on this page: its picture is shown in the isolated
//  frame instead; the viewer's own limits, web/viewer3d.js LIMITS, then bound what a parsed scene may draw)
const REMOTE_SCENE_MAX = 64_000_000;
// the most characters of a cell's HTML outputs that outputText gives (a page of a large table would fill an agent's context)
const HTML_TEXT_MAX = 10_000;
// (characters as Python counts them: an emoji is one)
const chars = (t) => { let n = 0; for (const _ of t) n++; return n; };
// t, of n characters, in at most about max: its start and its end, in whole lines where they are short, and what was left out.
function shortText(t, n, max) {
  if (n <= max) return t;
  const half = max >> 1;
  let a = [...t.slice(0, 2 * half)].slice(0, half).join(""), b = [...t.slice(-2 * half)].slice(-half).join("");
  const i = a.lastIndexOf("\n"), j = b.indexOf("\n");
  if (i > a.length / 2) a = a.slice(0, i);
  if (j >= 0 && j < b.length / 2) b = b.slice(j + 1);
  return `${a}\n[... ${n - chars(a) - chars(b)} of ${n} characters left out: print the part you need ...]\n${b}`;
}
// An HTML output's text, in the room its cell's have left (too little for a useful part of it: "", only counted).
function inRoom(t, room) {
  const n = chars(t);
  if (n > room.left && room.left < 200) { room.skipped++; return ""; }
  const s = shortText(t, n, room.left) + "\n";
  room.left -= Math.min(n, room.left);
  return s;
}
// (a text form that only names the object: IPython's "<IPython.core.display.HTML object>", "<__main__.f.<locals>.T at 0x7f..>")
const NAMES_OBJECT = /^<(?:[\p{L}\p{M}\p{N}\p{Pc}.]|<locals>|<lambda>)+(?: object| at 0x[\da-f]+| object at 0x[\da-f]+)>$/iu;
// An HTML output's text as shown, a table's rows as lines: of a copy laid out off screen, so it is the same while the
// output is hidden (TimeTravel open, a board's item out of view).
function shownText(el) {
  const at = document.createElement("div");
  at.setAttribute("aria-hidden", "true");
  at.style.cssText = "position:fixed;left:-20000px;top:0;width:1000px";
  at.append(el.cloneNode(true));
  document.body.append(at);
  try { return at.innerText; } finally { at.remove(); }
}
const STOP_MESSAGE = "\nStopped: it did not stop when interrupted, so the interpreter was restarted; variables are gone.\n";

// ------------------------------------------------------------ highlighting
// (web/notebook/highlight.js, which the board's editor uses too)
import { esc, highlight, highlightMarkdown } from "./highlight.js";
import { HEADINGS, headingOf } from "./heading-links.js";
import { highlightMatlab } from "./highlight-matlab.js";
import { highlightMagma } from "./highlight-magma.js";
import { highlightR } from "./highlight-r.js";
import { hasOverstrike, newLine, rewrite, take } from "./overstrike.js";
import { frameOutputs, latexParts } from "./latex-parts.js";
import { armStop, disarmStop, stopIgnored, requestRemoteRun } from "./stop-guard.js";
export { esc, highlight, highlightMarkdown };

// ------------------------------------------------------------ page-wide pieces
let styled = false;
function addStyle() {
  if (styled || document.querySelector("style[data-sbnb]")) return;
  styled = true;
  const s = document.createElement("style");
  s.dataset.sbnb = "";
  s.textContent = css;
  document.head.prepend(s); // first: the page's own styles win
}
const h = (tag, cls, props = {}) => Object.assign(document.createElement(tag), cls ? { className: cls } : {}, props);


// An animation (an SVG with one <g class="sb-frame"> per frame): play/pause,
// a frame slider and speed.  Without this page the SVG plays itself by CSS.
function player(fig, svg) {
  const frames = [...svg.querySelectorAll(":scope > g.sb-frame")];
  if (!frames.length) return;
  const delay = +svg.dataset.delay || 200, iterations = +svg.dataset.iterations || 0;
  const bar = fig.appendChild(h("div", "player"));
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", "Animation controls");
  const btn = bar.appendChild(document.createElement("button"));
  const range = bar.appendChild(h("input", "", { type: "range", min: 0, max: frames.length - 1, step: 1, value: 0 }));
  range.setAttribute("aria-label", "Frame");
  const label = bar.appendChild(document.createElement("output"));
  const speed = bar.appendChild(document.createElement("select"));
  speed.setAttribute("aria-label", "Speed");
  for (const v of [0.25, 0.5, 1, 2, 4]) speed.add(new Option(v + "×", v, false, v === 1));
  let i = 0, timer = null, loops = 0;
  const show = (k) => {
    i = k;
    frames.forEach((f, j) => { f.style.animation = "none"; f.style.visibility = j === k ? "visible" : "hidden"; });
    range.value = k;
    label.textContent = `${k + 1} / ${frames.length}`;
  };
  const stopPlay = () => { clearInterval(timer); timer = null; btn.textContent = "▶"; btn.classList.remove("pause"); btn.setAttribute("aria-label", "Play"); };
  const play = () => {
    stopPlay();
    btn.textContent = ""; btn.classList.add("pause");
    btn.setAttribute("aria-label", "Pause");
    loops = 0;
    timer = setInterval(() => {
      if (!fig.isConnected) return stopPlay();
      if (i + 1 < frames.length) return show(i + 1);
      if (iterations && ++loops >= iterations) return stopPlay();
      show(0);
    }, delay / +speed.value);
  };
  btn.onclick = () => (timer ? stopPlay() : play());
  range.oninput = () => { stopPlay(); show(+range.value); };
  speed.onchange = () => { if (timer) play(); };
  show(0);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) stopPlay(); else play();
}

// Coordinates under the mouse, for plots made by _graphics (each panel
// carries its data ranges and pixel box): one tooltip for the page.
let tipInstalled = false;
function installPlotTip() {
  if (tipInstalled) return;
  tipInstalled = true;
  const tip = document.body.appendChild(h("div", "sbnb-pop sbnb-tip", { hidden: true }));
  let cross = null;
  const hide = () => { tip.hidden = true; cross?.remove(); cross = null; };
  const fmt = (v) => String(+v.toPrecision(5));
  document.addEventListener("pointermove", (e) => {
    const svg = e.target.closest?.("svg.sb-plot");
    const ctm = svg?.getScreenCTM();
    if (!ctm) return hide();
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    for (const g of svg.querySelectorAll("g.sb-panel")) {
      const [bx, by, bw, bh] = g.dataset.box.split(" ").map(Number);
      if (pt.x < bx || pt.x > bx + bw || pt.y < by || pt.y > by + bh) continue;
      const [x0, x1] = g.dataset.xr.split(" ").map(Number), [y0, y1] = g.dataset.yr.split(" ").map(Number);
      const at = (a, b, f, log) => (log ? 10 ** (Math.log10(a) + f * (Math.log10(b) - Math.log10(a))) : a + f * (b - a));
      const x = at(x0, x1, (pt.x - bx) / bw, g.dataset.xlog), y = at(y0, y1, 1 - (pt.y - by) / bh, g.dataset.ylog);
      tip.textContent = `x = ${fmt(x)}, y = ${fmt(y)}`;
      tip.hidden = false;
      tip.style.left = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 4) + "px";
      tip.style.top = e.clientY + 16 + "px";
      if (!cross || cross.ownerSVGElement !== svg) {
        cross?.remove();
        cross = svg.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "path"));
        cross.setAttribute("stroke", "currentColor");
        cross.setAttribute("stroke-opacity", "0.35");
        cross.setAttribute("stroke-dasharray", "3,3");
        cross.setAttribute("pointer-events", "none");
      }
      cross.setAttribute("d", `M${pt.x} ${by}V${by + bh}M${bx} ${pt.y}H${bx + bw}`);
      return;
    }
    hide();
  });
}

const TRASH_SVG = '<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.5" d="M2.5 4h11M6 4V2.5h4V4M4 4l.8 9.5h6.4L12 4M6.8 6.5v5M9.2 6.5v5"/></svg>';
const MENU_HTML = `<button role="menuitem" data-m="above">Insert cell above <kbd>A</kbd></button><button role="menuitem" data-m="below">Insert cell below <kbd>B</kbd></button><hr>
<button role="menuitem" data-m="up">Move up <kbd>Alt+↑</kbd></button><button role="menuitem" data-m="down">Move down <kbd>Alt+↓</kbd></button><hr>
<button role="menuitem" data-m="type">Change to Markdown</button><button role="menuitem" data-m="split">Split at the cursor <kbd>Ctrl+;</kbd></button><button role="menuitem" data-m="clear">Clear output</button><button role="menuitem" data-m="manual" aria-checked="false">Run only by hand</button><button role="menuitem" data-m="delete" class="danger">Delete cell <kbd>D D</kbd></button>`;
const k = (...keys) => keys.map((x) => `<kbd>${x}</kbd>`).join("+");
const KEYS_HTML = `<form method="dialog"><b>Keyboard shortcuts</b><button aria-label="Close">✕</button></form>
<p>As in Jupyter: ${k("Esc")} leaves the editor for <b>command mode</b>, where single keys act on cells; ${k("Enter")} goes back to editing.</p>
<div class="cols"><div><h3>Both modes</h3><table>
<tr><td>${k("Shift", "Enter")}</td><td>run the cell, go to the next</td></tr>
<tr><td>${k("Ctrl", "Enter")}</td><td>run the cell</td></tr>
<tr><td>${k("Alt", "Enter")}</td><td>run, insert a cell below</td></tr>
<tr><td>${k("Alt", "↑")} ${k("↓")}</td><td>move the cell up or down</td></tr></table>
<h3>Edit mode</h3><table>
<tr><td>${k("Esc")} or ${k("Ctrl", "M")}</td><td>command mode</td></tr>
<tr><td>${k("↑")} ${k("↓")} at the first or last line</td><td>previous or next cell</td></tr>
<tr><td>${k("Tab")}</td><td>complete a name, or indent (${k("Esc")}, then ${k("Tab")} leaves the cell)</td></tr>
<tr><td>${k("Shift", "Tab")}</td><td>dedent</td></tr>
<tr><td>${k("Ctrl", "]")} ${k("[")}</td><td>indent, dedent</td></tr>
<tr><td>${k("Ctrl", "/")}</td><td>comment or uncomment lines</td></tr>
<tr><td>${k("Ctrl", "Shift", "-")} or ${k("Ctrl", ";")}</td><td>split the cell at the cursor</td></tr></table></div>
<div><h3>Command mode</h3><table>
<tr><td>${k("Enter")}</td><td>edit the cell</td></tr>
<tr><td>${k("↑")} ${k("↓")} or ${k("K")} ${k("J")}</td><td>select the cell above or below</td></tr>
<tr><td>${k("A")} ${k("B")}</td><td>insert a cell above, below</td></tr>
<tr><td>${k("D")} ${k("D")}</td><td>delete the cell</td></tr>
<tr><td>${k("Z")}</td><td>undo the cell deletion</td></tr>
<tr><td>${k("X")} ${k("C")} ${k("V")}</td><td>cut, copy, paste below (${k("Shift", "V")}: above)</td></tr>
<tr><td>${k("M")} ${k("Y")} ${k("R")}</td><td>to Markdown, to code, to raw</td></tr>
<tr><td>${k("Shift", "M")}</td><td>merge with the cell below</td></tr>
<tr><td>${k("I")} ${k("I")}</td><td>interrupt</td></tr>
<tr><td>${k("0")} ${k("0")}</td><td>restart the interpreter</td></tr>
<tr><td>${k("H")}</td><td>this list</td></tr></table></div></div>
<p>Drag a cell by its prompt (or the ⠿ handle) to move it. On a Mac, ${k("Cmd")} works where ${k("Ctrl")} is shown, except in ${k("Ctrl", "M")}.</p>`;

let saveTab, saveSequence = 0;
function nextAutosaveId() {
  saveTab ??= crypto.getRandomValues(new Uint32Array(4)).join("-");
  return saveTab + "." + ++saveSequence + "." + Date.now();
}

/**
 * A notebook in `root`.
 * @param {HTMLElement} root
 * @param {object} [opts]
 * @param {import("./types").Kernel} [opts.kernel] runs code (none: cells cannot run)
 * @param {"python"|"sage"|"magma"|"matlab"|"r"} [opts.mode]
 * @param {string} [opts.assetBase] where sagebrush-math.js and sagebrush-viewer3d.js are (default: the page)
 * @param {(name: string) => string | undefined} [opts.assetUrl] the URL of one of them, if not under assetBase (a blob: in a downloaded file)
 * @param {boolean} [opts.readOnly]
 * @param {boolean} [opts.runOnly] its edits locked, its cells still run as ever: Run, input(), the prompts and offers
 *   around a run (setRunOnly; a CoCalc project's file that can't be written here, #6276)
 * @param {boolean} [opts.errorInOutput] an error found without running a cell is drawn in its output's place, not said over
 *   it: for a page that shows only the outputs (a board)
 * @param {(mode: string) => boolean} [opts.cantRun] a language this page can't run: nothing is run in it, and no error
 *   takes an output's place
 * @param {() => Promise<object | null>} [opts.mystBook] a MyST notebook's book (the workspace page's: web/workspace/book-cap.ts)
 * @param {{ save(bytes: Uint8Array): Promise<{ path: string } | { refused: string }>, read(path: string): Promise<Uint8Array | null>, say(text: string): void, folder(): string | null }} [opts.images]
 *   (folder: the folder of the document being shown, imageFolder of its owner, read at each load: only references into
 *   it are shown, embedded or kept)
 *   images in Markdown cells kept as workspace files (#1872, web/workspace/image-store.ts): the host saves a pasted or
 *   dropped image and reads one to show it; none: pasting files does nothing, and such attachments show as missing.
 *   save() takes the document shown when it is called, which addImages calls only while the cell pasted into is
 *   still shown (another document loaded takes its cells out)
 * @returns {import("./types").Notebook}
 */
export function createNotebook(root, opts = {}) {
  addStyle();
  installPlotTip();
  // the interpreter; a page may give each notebook its own (setKernel)
  let kernel = opts.kernel ?? null;
  let drawingHost = false; // (the output being drawn is a host's: appendDisplay)
  const asset = (name) => opts.assetUrl?.(name) ?? new URL(name, new URL(opts.assetBase ?? "./", location.href)).href;
  let mode = opts.mode ?? "python";
  let meta = {}; // the document's other fields (name, ...), kept as they are
  // (the pixels of the pictures this document shows: image-size.ts)
  let pixels = new PixelBudget();
  // (images in Markdown cells kept as workspace files: shown through blob: URLs the page makes once loaded and checked,
  //  each cell drawn again when one arrives; only the host's workspace is read, only under /Attachments)
  const images = opts.images ?? null;
  const imageUrls = images ? new ImageUrls(images.read, () => redrawImages()) : null;
  const fileImage = imageUrls ? (p) => imageUrls.url(p) : undefined;
  // (the folder of the document shown, from the host at each load (its owner's, never the document's own say): the only
  //  one whose files its references may name)
  let fileFolder = null;
  const hasFileImages = (cell) => cell.type === "markdown" && !!cell.attachments && Object.values(cell.attachments).some(isFileEntry);
  function redrawImages() {
    for (const cell of cells()) {
      if (!hasFileImages(cell)) continue;
      if (cell.el.classList.contains("rendered")) void renderMd(cell);
      // (a cell being written: its blocks drawn again only while the person isn't in them, so nothing moves under the caret)
      else if (cell.blocks && !cell.blocks.el.contains(document.activeElement)) cell.blocks.value = cell.ta.value;
      if (cell.blocks?.editor) cell.blocks.editor.refresh(); // (the new editor keeps its caret)
    }
  }
  // Remote pictures in Markdown: shown at once in a document written in this
  // browser (its host's store says so: `here`, which a document from
  // elsewhere never brings, index.html's openDocument), else each when
  // clicked, as one can't be measured before it is decoded (William, SEC-89C-3)
  const remotePictures = () => (opts.remotePictures ?? (meta.here === true ? true : "click"));
  // CoCalc's pasted pictures (/blobs/...): from CoCalc's site on the entry inside cocalc.ai, which says so
  // (opts.cocalcBlobs, its origin: plan v3.24 §7); elsewhere, a placeholder (web/safe-html.ts cocalcBlobMarkup)
  const cocalcBlobs = typeof opts.cocalcBlobs === "string" ? opts.cocalcBlobs : null;
  root.addEventListener("click", loadRemotePicture);
  let execCount = 0;
  const listeners = {};
  const emit = (event, ...args) => { for (const f of listeners[event] ?? []) f(...args); };
  // (cells queued or running: "running" true as the first of them starts, per cell, and false as each settles; a
  //  run's outputs are about to change the document, so a store that reloads changes from elsewhere waits on them;
  //  counted once per cell, as an interact's rerun shown on a cell can be followed by the cell's own run before it settles)
  //  Each event names the store whose document the cell is in (the one attached when its run began), so a page that
  //  switches documents counts each run against its own document, even when it ends while another one is shown.
  const runsUnderWay = new Map();
  const runBegan = (cell) => { if (!runsUnderWay.has(cell)) { runsUnderWay.set(cell, store); emit("running", true, store); } };
  const runOver = (cell) => { if (runsUnderWay.has(cell)) { const owner = runsUnderWay.get(cell); runsUnderWay.delete(cell); emit("running", false, owner); queueMicrotask(() => asideRun(cell)); } };
  const isSage = () => mode === "sage";
  const isMagma = () => mode === "magma";
  const isMatlab = () => lang() === "matlab";
  // (a fallback runtime's mode (fallback-kernel.js: "cpython", "gnur", "octave") is its base language's for everything but where
  //  it runs: highlighting, indentation, the reactive analysis)
  const lang = () => FALLBACK_BASE[mode] ?? mode;
  const isR = () => lang() === "r";
  // (a fallback runtime (web/notebook/fallback-kernel.js): CPython, GNU R or GNU Octave, chosen as the notebook's
  //  language; it runs in this page whatever interpreter is selected, a remote one included)
  const isFallback = () => Object.hasOwn(FALLBACK_BASE, mode);
  const remoteRuns = () => !!kernel?.remote && !isFallback();

  root.classList.add("sbnb");
  root.replaceChildren();
  // (another tab writes the notebook shown, and what this page had of it unsaved is set aside (`asides`): said for as long)
  const asideNote = root.appendChild(h("div", "setaside"));
  asideNote.setAttribute("role", "status");
  asideNote.hidden = true;
  const ASIDE = "Another tab writes this notebook now. What you changed or computed here isn't saved yet: it comes back once you edit here. If you close or reload this page before that, only the text you typed is kept.";
  const cellsEl = root.appendChild(h("div", "cells"));
  // (a link to a heading: shown here, the page's own address left alone; the heading's cell, if it is being edited)
  cellsEl.addEventListener("click", (e) => {
    const to = headingOf(e, cells(), (cell) => renderMarkdown(cell.ta.value, { headingIds: true, myst: mystFor(cell, true) }));
    if (!to) return;
    e.preventDefault();
    select(to.cell);
    const at = (to.cell.el.classList.contains("rendered") && to.cell.md.querySelectorAll(HEADINGS)[to.n]) || to.cell.el;
    // (one in a closed <details>: opened, as the browser does for an id)
    for (let d = at.closest("details"); d && cellsEl.contains(d); d = d.parentElement.closest("details")) d.open = true;
    at.scrollIntoView({ block: "center" });
  });
  // (a run's marks (the ring, Stop in place of the prompt) only once the cell has been queued or running a second:
  // .slow, notebook.css. A cell rerun many times a second (a Play's reader, a slider's) keeps its prompt still, where
  // it flashed between [106] and Stop with each rerun)
  const SLOW_MS = 1000;
  const slowTimers = new WeakMap();
  const runMarked = (el) => el.classList.contains("running") || el.classList.contains("queued");
  const runWatch = new MutationObserver((list) => {
    for (const { target: el } of list) {
      if (!(el instanceof HTMLElement) || !el.classList.contains("cell")) continue;
      if (runMarked(el)) {
        if (!slowTimers.has(el) && !el.classList.contains("slow")) slowTimers.set(el, setTimeout(() => { slowTimers.delete(el); if (runMarked(el)) el.classList.add("slow"); }, SLOW_MS));
      } else {
        if (slowTimers.has(el)) { clearTimeout(slowTimers.get(el)); slowTimers.delete(el); }
        // (only when it is there: a remove() always writes the attribute, and would wake this observer again)
        if (el.classList.contains("slow")) el.classList.remove("slow");
      }
    }
  });
  runWatch.observe(cellsEl, { subtree: true, attributes: true, attributeFilter: ["class"] });
  const addend = root.appendChild(h("div", "addend"));
  addend.append(h("button", "", { textContent: "+ Code", title: "Add a code cell at the end", onclick: () => addCell("", null, true) }),
    h("button", "", { textContent: "+ Text", title: "Add a Markdown (text) cell at the end", onclick: () => addCell("", null, true, "markdown") }));
  const live = root.appendChild(h("div", "sbnb-sr"));
  live.setAttribute("aria-live", "polite");
  const announce = (text) => (live.textContent = text);
  const completer = document.body.appendChild(h("ul", "sbnb-pop sbnb-completer", { hidden: true }));
  completer.setAttribute("role", "listbox");
  completer.setAttribute("aria-label", "Completions");
  const menu = document.body.appendChild(h("div", "sbnb-pop sbnb-menu", { hidden: true, innerHTML: MENU_HTML }));
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Cell actions");
  const dropline = document.body.appendChild(h("div", "sbnb-pop sbnb-dropline", { hidden: true }));
  const keysDlg = document.body.appendChild(h("dialog", "sbnb-pop sbnb-keys", { innerHTML: KEYS_HTML }));
  keysDlg.setAttribute("aria-label", "Keyboard shortcuts");
  root.classList.toggle("readonly", !!opts.readOnly);
  root.classList.toggle("runonly", !!opts.runOnly);
  // (nothing may be edited: read-only, or run-only)
  const locked = () => !!(opts.readOnly || opts.runOnly);
  // (read-only as asked (setReadOnly), or while an edit lock is held (lockEdits))
  let wantReadOnly = !!opts.readOnly, editLocks = 0, lockedBefore = false, reopen = false;
  // (held with a reason (lockEdits' `why`): nothing outside this component changes the document then. Everything that does
  //  passes `asked` (the page's buttons and menus, an agent's tools): refused, told ("refused"), and thrown, so that none
  //  goes on as if it were made. This component's own keys and buttons ask locked())
  let heldWhy = null;
  const asked = (f) => (...a) => { if (!heldWhy) return f(...a); emit("refused", heldWhy); throw new Error(heldWhy); };
  // (what a program notes in the document's fields meanwhile, its share's or its file's name, is no edit to refuse: made,
  //  and made again once this page can write the document, if another's came over it: the field as it was before)
  let noted = [];
  function patchMeta(patch) {
    if (heldWhy) for (const [k, now] of Object.entries(patch)) noted.push({ id: saveKey(store), k, was: meta[k], now });
    meta = { ...meta, ...patch };
    gateCfg = null;
    schedule();
  }
  // (a Run asked for meanwhile: waits, said in its cell, and made as the hold ends; not if another tab writes by then)
  let waitingRuns = [];
  const sayRun = (cell, text) => {
    cell.el.querySelector(":scope .heldrun")?.remove();
    if (text) cell.out.before(Object.assign(document.createElement("div"), { className: "heldrun", textContent: text }));
  };
  function runLater(of, go) {
    for (const c of of) sayRun(c, "Runs in a moment: sync is being turned on.");
    return new Promise((ok) => waitingRuns.push({ of, go: () => ok(go()), not: () => ok({ ok: false, ms: 0, stopped: true }) }));
  }
  function runWaiting() {
    const l = waitingRuns;
    waitingRuns = [];
    for (const { of, go, not } of l) {
      const here = of.filter((c) => c.el.isConnected);
      for (const c of here) sayRun(c, opts.readOnly ? "Not run: another tab writes this notebook. Run it again." : null);
      if (opts.readOnly || !here.length) not(); else go();
    }
  }
  function noteAgain() {
    if (!noted.length || !store || loading) return;
    const id = saveKey(store), mine = noted.filter((x) => x.id === id);
    if (!mine.length) return;
    noted = noted.filter((x) => x.id !== id);
    const to = { ...meta };
    for (const { k, was, now } of mine) if (same(to[k], was)) to[k] = now;
    if (!same(to, meta)) { meta = to; gateCfg = null; schedule(); }
  }
  // (the numbers of a notebook loaded while it was read-only, still to be stored (load): once it can be edited)
  let renumberLater = null;
  function applyReadOnly() {
    const ro = wantReadOnly || editLocks > 0, held = editLocks > 0, changed = ro !== !!opts.readOnly;
    if (ro) for (const c of cells()) if (c.blocks?.editor) c.blocks.settle(); // (what an input method has so far: written before the lock)
    opts.readOnly = ro; root.classList.toggle("readonly", ro);
    // (a Markdown cell being written as blocks, when the first edit lock is taken: its editor closed (the text is in
    //  the cell's own, now read-only), and opened again once no lock is held and the notebook is editable, so nothing
    //  can be typed while a reconnect reads or a sign-out runs. setReadOnly alone leaves an open editor as it is,
    //  read-only (a notebook frozen after a failed close keeps it shown, its keys inert))
    const close = held && !lockedBefore, open = reopen && !ro;
    for (const c of cells()) {
      c.ta.readOnly = locked();
      if (close) closeBlocks(c); else if (open) ensureBlocks(c);
    }
    if (close) reopen = true; else if (open) reopen = false;
    lockedBefore = held;
    dropGestures();
    guard();
    if (!ro) { const go = renumberLater; renumberLater = null; go?.(); noteAgain(); }
    // (the page's own controls of the notebook, its title and settings, follow)
    if (changed) emit("readonly", ro);
  }

  // (an edit begun before the notebook was locked, a cell menu open or a cell being dragged, can't be finished after:
  //  #14811, #14812)
  function dropGestures() {
    if (!locked()) return;
    closeMenu(menu.contains(document.activeElement));
    endDrag();
  }

  const cells = () => [...cellsEl.children].map((el) => el.cell).filter(Boolean);
  const index = (cell) => cells().indexOf(cell);
  function paint(cell) {
    // (R: plain text until it has a highlighter of its own)
    cell.hl.innerHTML = cell.type === "code" ? (isMatlab() ? highlightMatlab(cell.ta.value) : isMagma() ? highlightMagma(cell.ta.value) : isR() ? highlightR(cell.ta.value) : highlight(cell.ta.value, isSage())) : cell.type === "markdown" ? highlightMarkdown(cell.ta.value, isSage()) : esc(cell.ta.value) + "\n";
    // (a Markdown cell's blocks: its text changed elsewhere, merged, undone, an agent's)
    if (cell.blocks && cell.ta.value !== cell.blocksText) { cell.blocksText = cell.ta.value; cell.blocks.value = cell.ta.value; }
  }

  // ---------------------------------------------------------- output areas
  // Text goes into <pre> runs; pictures (Jupyter MIME bundles) into <figure>s.
  // (`kind`: the text is a run's error ({exception: {ename, evalue}}) or its value ({result: true}), as the kernel says:
  //  in a <pre> of its own, marked (sbKind, sbError), which saveOutputs saves as Jupyter's error or execute_result;
  //  its `mark` says which one: a marked <pre> goes on only with the same mark, so two values in a row are two outputs,
  //  and one without a mark (a loaded output) is always its own.
  //  A stream's stdout and stderr are blocks of their own, as in Jupyter)
  function appendText(box, text, isErr, kind = null) {
    const k = kind?.exception ? "error" : kind?.result ? "result" : null, mark = k ? kind.mark ?? null : null, err = !!isErr;
    let pre = box.lastElementChild;
    if (!pre || pre.tagName !== "PRE" || pre.sbBundle || (pre.sbKind ?? null) !== k || (k ? mark === null || pre.sbMark !== mark : pre.sbErr !== err)) {
      pre = box.appendChild(h("pre", "txt"));
      if (k) { pre.sbKind = k; pre.sbMark = mark; }
      else pre.sbErr = err;
      if (k === "error") pre.sbError = { ename: String(kind.exception.ename ?? ""), evalue: String(kind.exception.evalue ?? "") };
    }
    if (!k && (pre.lastChild?.sbLine || hasOverstrike(text))) overstrike(pre, text, err);
    else pre.appendChild(textNode(text, err));
    return pre;
  }
  const textNode = (text, err) => (err ? h("span", "e", { textContent: text }) : document.createTextNode(text));
  // (a stream with carriage returns or backspaces in it (overstrike.js): from the first one on, its last node is the
  //  line being written (an element), sbLine its state, only what a write changes of it replaced; each write's finished lines go in
  //  a node before it. What the stream wrote, for saving, is kept on that last node (sbRaw), and "" on the others)
  function overstrike(pre, text, err) {
    let run = pre.lastChild?.sbLine ? pre.lastChild : null;
    if (!run) {
      // (the line so far, in however many writes it came: taken into the state, so a return goes to its start)
      let line = "";
      for (let n; (n = pre.lastChild) && n.sbRaw === undefined && !n.sbRelabel; ) {
        const t = n.textContent, j = t.lastIndexOf("\n") + 1;
        line = t.slice(j) + line;
        if (j) { n.textContent = t.slice(0, j); break; }
        n.remove();
      }
      run = pre.appendChild(h("span", err ? "e" : ""));
      run.sbLine = newLine();
      run.sbRaw = line;
      run.sbLength = rewrite(run, 0, 0, 0, take(run.sbLine, line).mid);
    }
    run.sbRaw += text;
    const { done, keep, tail, mid } = take(run.sbLine, text);
    if (done) {
      const lines = textNode(done, err);
      lines.sbRaw = "";
      run.before(lines);
    }
    run.sbLength = rewrite(run, run.sbLength, keep, tail, mid);
  }
  // 3D graphics: an interactive WebGL view (web/viewer3d.js, loaded on first
  // use) over the SVG, which stays for saving, agents and when WebGL fails.
  let viewer3d = null;
  // (onFail: told when no view was shown, so a remote kernel's figure, which has no SVG of its own here, shows its
  //  picture in the isolated frame instead; a remote scene's text is refused past REMOTE_SCENE_MAX before it is parsed)
  function mount3d(fig, sceneText, onFail = null) {
    viewer3d ??= import(asset("sagebrush-viewer3d.js")).then(() => {
      // (its headset mode, web/viewer3d-xr.js, where this page has it: a host that maps its own assets (a downloaded
      //  board's) offers it only if it maps that file too; the viewer shows "Enter VR" only with it)
      const v = window.SagebrushViewer3d;
      const xr = opts.assetUrl ? opts.assetUrl("sagebrush-viewer3d-xr.js") : asset("sagebrush-viewer3d-xr.js");
      if (v && xr && !v.xrModule) v.xrModule = xr;
      return v;
    });
    if (onFail && (typeof sceneText !== "string" || sceneText.length > REMOTE_SCENE_MAX)) return onFail();
    viewer3d.then((v) => v?.mount(fig, JSON.parse(sceneText))).then((shown) => { if (!shown) onFail?.(); }, () => onFail?.());
  }
  // A graph's picture (Graph.plot): a canvas whose vertices can be dragged
  // (web/graph/view.ts, loaded on first use) over the SVG, which stays
  // (onFail as mount3d's; the view bounds the graph's text itself, MAX_JSON)
  let graphView = null;
  function mountGraph(fig, graph, onFail = null) {
    graphView ??= import(asset("sagebrush-graphview.js")).then(() => window.SagebrushGraphView);
    graphView.then((v) => v?.mount(fig, graph)).then((shown) => { if (!shown) onFail?.(); }, () => onFail?.());
  }
  // KaTeX (sagebrush-math.js), fetched the first time math is shown; once it and its stylesheet are in, math is
  // typeset in the same step as the text around it, so no paint shows the TeX source (William: "visually disturbing")
  let mathModule = null, mathNow = null;
  const loadMath = () => (mathModule ??= import(asset("sagebrush-math.js")).then(async (m) => { await m.ready?.(); return (mathNow = m); }));
  // (math in `el` typeset now if KaTeX is in, else hidden until it is: never its source first)
  // (`together`: its equations are one display's, and what one defines (\newcommand) the later ones know)
  function typesetMath(el, together = false) {
    if (mathNow) { try { mathNow.typeset(el, { together }); } catch {} return; }
    el.classList.add("mathwait");
    loadMath().then((m) => m.typeset(el, { together }), () => {}).finally(() => el.classList.remove("mathwait"));
  }
  // A Jupytext MyST notebook (a copy of a MyST .md: web/notebook/myst.js): its Markdown's directives and roles
  // drawn by sagebrush-myst.js (web/myst), fetched only for such a notebook, once; until it has come, plain Markdown.
  // (`editing`: a block of a cell being written, drawn as it is typed)
  let myst = null, mystLoading = null;
  function mystFor(cell, editing = false) {
    const m = meta.metadata?.sagebrush?.myst;
    if (!m) return undefined;
    if (myst) return myst.hookFor(cell, editing, +m.chapter || 0);
    mystLoading ??= import(asset("sagebrush-myst.js")).then((mod) => {
      myst = mod.attach({ root, cells, renderMd, h, book: opts.mystBook });
      for (const c of cells()) if (c.type === "markdown" && c.el.classList.contains("rendered")) renderMd(c);
    }, () => { mystLoading = null; });
  }
  // A display's own LaTeX (IPython.display.Latex, a saved notebook's text/latex): text with equations in it
  // (latex-parts.js), each typeset, the text around them as text.
  function appendLatexText(box, b) {
    const parts = latexParts(b["text/latex"]), math = parts.filter((p) => typeof p !== "string");
    // (a remote kernel's: in its isolated frame, as appendLatex's, each part a block of its own there; one with no
    //  equation, or that a frame can't take, as its text: not text/plain, which for IPython's Latex names the object)
    if (drawingHost) {
      const outputs = PACKAGED_SHELL && OUTPUT_MATH ? frameOutputs(parts, FRAME_PROTOCOL) : null;
      if (outputs) return drawHostOutputs(box, b, outputs);
    }
    const el = h("div", "latex-out");
    el.sbBundle = { ...b };
    if (drawingHost) el.append(h("div", "math", { textContent: parts.map((p) => (typeof p === "string" ? p : p.raw)).join("") }));
    else for (const p of parts) {
      if (typeof p === "string") { el.append(p); continue; }
      const m = h("span", p.display ? "math display" : "math", { textContent: p.raw });
      m.dataset.tex = p.tex;
      el.append(m);
    }
    box.appendChild(el);
    if (!drawingHost && math.length) typesetMath(el, true);
  }
  // Typeset math (show(expr), integrate_steps): text/latex through KaTeX,
  // with the text form until KaTeX has loaded (and if it cannot).
  function appendLatex(box, b) {
    const tex = b["text/latex"].trim().replace(/^\$\$([\s\S]*)\$\$$|^\$([\s\S]*)\$$/, (_, d, i) => d ?? i);
    // (a remote kernel's math: typeset inside its isolated frame (issue #3601), never by KaTeX on this page's origin,
    //  which holds the device's keys (#3539); past the frame's TeX cap (65,536 UTF-16 code units), or with no shell,
    //  its text below)
    if (drawingHost && PACKAGED_SHELL && OUTPUT_MATH && tex.length <= FRAME_PROTOCOL.mathChars) return appendHostOutput(box, b, "math", tex);
    const el = h("div", "latex-out");
    el.sbBundle = { "text/latex": b["text/latex"], "text/plain": b["text/plain"] ?? tex, "application/vnd.sagebrush.typeset": "1" };
    const m = h("div", "math display", { textContent: b["text/plain"] ?? tex });
    el.appendChild(m);
    box.appendChild(el);
    // (a remote kernel's math that couldn't go to a frame stays its text: never KaTeX on this page for a host. A local
    //  kernel's is the person's own.)
    if (drawingHost) return;
    m.dataset.tex = tex;
    typesetMath(el);
  }
  // (what a host's output is drawn as and this page's isn't: its isolated element, its math left as its text)
  const HOST_DRAWN = "sb-host-output, .latex-out > .math:not([data-tex])";
  // (a cell's outputs, the same bytes, drawn again for a mark changed by a synced copy: each from the bundle its
  //  element was drawn from (sbFull), never its saved form, which may lack a large 3D scene; marked now (host), every
  //  one but a picture (a figure with no SVG: drawn alike either way), isolated, a 3D view or a graph with it (its SVG
  //  was in this page); unmarked now, only those a host's drawing changed (HOST_DRAWN), so a 3D view, a graph or a
  //  picture keeps its live state. An element with no bundle (an interact): marked now, the whole cell drawn again
  //  from `outs`)
  function redrawAs(box, host, outs) {
    const els = [...box.children];
    if (host && els.some((el) => !el.sbFull && !el.sbBundle && el.tagName !== "PRE")) {
      forgetInteracts(box);
      box.replaceChildren();
      return loadOutputs(box, outs);
    }
    const L = box.sbLoaded;
    for (const el of els) {
      if (!el.sbFull && !el.sbBundle) continue;
      if (host ? el.tagName === "FIGURE" && !el.querySelector("svg") : !(el.matches(HOST_DRAWN) || el.querySelector(HOST_DRAWN))) continue;
      // (drawn in the element's place, attached: a view that falls back to its picture at once checks it is)
      const tmp = document.createElement("div");
      el.replaceWith(tmp);
      appendDisplay(tmp, { ...(el.sbBundle ?? {}), ...(el.sbFull ?? {}) }, el.sbMd ?? {}, !!el.sbResult, host);
      const fresh = [...tmp.children];
      if (Object.hasOwn(el, "sbLoadedExecutionCount")) for (const child of fresh) child.sbLoadedExecutionCount = el.sbLoadedExecutionCount;
      tmp.replaceWith(...fresh);
      // (the loaded outputs' elements, for saveOutputs: still the same outputs, saved as loaded)
      const i = L ? L.els.indexOf(el) : -1;
      if (i >= 0) L.els.splice(i, 1, ...fresh);
    }
  }
  // (a remote kernel's markup: in its isolated element, never this page's DOM; kind and body as the renderer shell takes them)
  // (html: it is an HTML output, whose text counts in the cell's limit, outputText; Markdown, drawn as HTML too, isn't)
  const appendHostOutput = (box, b, kind, body, html = false) => drawHostOutputs(box, b, [{ id: "o1", kind, body }], html);
  function drawHostOutputs(box, b, outputs, html = false) {
    const el = document.createElement("sb-host-output");
    el.className = "host-out";
    el.sbBundle = { ...b };
    el.sbOutputs = outputs;
    el.sbHtml = html;
    box.appendChild(el);
  }
  // Markdown output (mo.md, IPython.display.Markdown): drawn as Markdown cells are
  function appendMarkdown(box, b) {
    if (drawingHost) return appendHostOutput(box, b, "html", renderMarkdown(b["text/markdown"], { highlight: mdHighlight, remote: false, pixels }));
    const el = h("div", "md-out");
    el.sbBundle = { "text/markdown": b["text/markdown"], "text/plain": b["text/plain"] ?? b["text/markdown"] };
    // (no images from other sites: code made this, and an image's address could carry away what it read)
    el.innerHTML = renderMarkdown(b["text/markdown"], { highlight: mdHighlight, remote: false, pixels });
    box.appendChild(el);
    if (el.querySelector(".math")) typesetMath(el);
  }
  // HTML output (IPython.display.HTML, tables): the restricted HTML of
  // web/safe-html.ts (formatting only, nothing that runs), no images from
  // other sites
  function appendHtml(box, b, safe = null) {
    // (sanitized here as a string, never put in this DOM, with this document's pixels; the shell sanitizes it again)
    if (drawingHost) return appendHostOutput(box, b, "html", safe ?? safeHtml(b["text/html"], { remote: false, pixels }), true);
    const el = h("div", "html-out");
    el.sbBundle = { ...b };
    el.innerHTML = safe ?? safeHtml(b["text/html"], { remote: false, pixels });
    box.appendChild(el);
  }
  // A picture past the document's pixels: says why, and shows it when asked.
  // (`src`: the picture's data: address, to show it when counted again in
  // another budget it fits: recountPictures)
  function bigPicture(why, show, src = null) {
    const p = h("div", "big-picture");
    p.sbShow = show;
    p.sbSrc = src;
    p.textContent = `A picture not shown: ${why}. `;
    const go = h("button");
    go.type = "button";
    go.textContent = "Show it";
    go.onclick = () => p.replaceWith(show());
    p.append(go);
    return p;
  }
  // The pictures the code cells show, counted again in the budget now (a
  // board shows another document with them kept, SEC-4DF-1): those past it
  // become placeholders, kept as they were for saving.
  // (each picture's key as it was counted when shown: a figure's raster by
  // its bytes, a Markdown or HTML picture by its address)
  const keyOf = (d, src, inFigure) => d.type + "\n" + (inFigure ? d.base64 : pictureKey(src));
  function recountPictures() {
    for (const c of cells()) {
      if (c.type !== "code") continue;
      for (const img of [...c.out.querySelectorAll("img")]) {
        const src = img.getAttribute("src") ?? "", d = dataUrl(src);
        if (!d) continue;
        const fig = img.parentElement?.tagName === "FIGURE" ? img.parentElement : null;
        const why = pixels.take(imageSize(d.type, d.base64), keyOf(d, src, !!fig));
        if (!why) continue;
        if (fig) fig.sbBundle ??= { [d.type]: d.base64, "text/plain": img.alt };
        img.replaceWith(bigPicture(why, () => img, src));
      }
      // (and a picture not shown before, that fits now: shown, CORR-A48-2)
      for (const p of [...c.out.querySelectorAll(".big-picture")]) {
        const d = p.sbSrc ? dataUrl(p.sbSrc) : null;
        if (d && pixels.take(imageSize(d.type, d.base64), keyOf(d, p.sbSrc, p.parentElement?.tagName === "FIGURE")) === null) p.replaceWith(p.sbShow());
      }
      for (const im of [...c.out.querySelectorAll("svg image")]) {
        const href = im.getAttribute("href") ?? im.getAttributeNS(XLINK_NS, "href") ?? "", m = RASTER_URL.exec(href);
        if (!m || pixels.take(imageSize("image/" + m[1], href.slice(href.indexOf(",") + 1)), "image/" + m[1] + "\n" + pictureKey(href)) !== null) im.remove();
      }
    }
  }
  // (an output that can't be drawn, however malformed: said, with its text, the rest of the document drawn all the same)
  // A picture's size to show it at, from a display's metadata ({mime: {width, height}}): both finite positive numbers
  // (at most 100,000 each), else none, and the picture is shown at its own size.
  function pictureShownSize(md, mime) {
    const m = md && typeof md === "object" ? md[mime] : null;
    const w = m && typeof m === "object" ? m.width : undefined, ht = m && typeof m === "object" ? m.height : undefined;
    const ok = (x) => typeof x === "number" && Number.isFinite(x) && x > 0 && x <= 1e5;
    return ok(w) && ok(ht) ? { width: Math.round(w), height: Math.round(ht) } : null;
  }
  // (md: the display's metadata, Jupyter's: a picture's width and height to show it at, a PNG drawn at twice its
  // size, lib/_graphics.py; taken only as finite positive numbers, pictureShownSize)
  // (`result`: the run's value, Jupyter's execute_result: its element marked so, sbResult)
  // (a host's output, drawn isolated (drawingHost): one a remote kernel sends now, or one in a cell a remote kernel
  //  last ran, marked in the cell's own metadata (sagebrush.hostOutputs, setHostOutputs), which only this page writes,
  //  never a kernel: so a reload, a reopened notebook or a synced copy, with this browser's interpreter bound, still
  //  never puts it in the page's DOM, and the outputs' own metadata is saved exactly as it came)
  // (sinkHost: the kernel of the run it came from is a remote one, whatever kernel the page has bound now)
  function appendDisplay(box, b, md, result = false, sinkHost = false) {
    const before = box.lastElementChild;
    const host = sinkHost || hostCell(box);
    const outer = drawingHost;
    drawingHost = host;
    try {
      drawDisplay(box, b, md);
    } catch (e) {
      const el = h("div", "html-out");
      el.sbBundle = { ...b };
      const plain = typeof b["text/plain"] === "string" ? b["text/plain"] : "";
      el.textContent = `(this output couldn't be shown: ${String(e?.message ?? e).slice(0, 200)})` + (plain ? "\n" + plain : "");
      el.style.whiteSpace = "pre-wrap";
      box.appendChild(el);
    } finally {
      drawingHost = outer;
    }
    // (the display as it came, for saving: every MIME type in its bundle and its metadata, whatever the element drawn
    //  shows of it (a figure shows its picture, Markdown its text): saveOutputs saves these, not only what was drawn)
    const el = box.lastElementChild;
    if (el && el !== before) {
      el.sbFull = { ...b };
      // Plotly exports must retain the validated, sanitized figure.
      if (el.classList.contains("plotly")) el.sbFull[PLOTLY] = el.sbBundle[PLOTLY];
      if (md && typeof md === "object" && Object.keys(md).length) el.sbMd = md;
      if (result) el.sbResult = true;
    }
  }
  function showsSomething(html) {
    const t = document.createElement("template");
    t.innerHTML = html;
    return !!t.content.textContent.trim() || !!t.content.querySelector("img, svg, video, audio, canvas, picture");
  }
  const RICHER_THAN_LATEX = [PLOTLY, SCENE3D, GRAPH, "application/json", "text/html", "text/markdown", "image/svg+xml", "image/png", "image/jpeg", "image/webp"];
  function drawDisplay(box, b, md) {
    if (b["text/latex"] && b["application/vnd.sagebrush.typeset"]) return appendLatex(box, b);
    // (a display with LaTeX and nothing richer this page can draw, whatever else is in its bundle, is typeset, as
    //  Jupyter does)
    if (typeof b["text/latex"] === "string" && b["text/latex"].trim() && !RICHER_THAN_LATEX.some((t) => b[t])) return appendLatexText(box, b);
    // (HTML before Markdown, as Jupyter orders them: a table whose Markdown can't hold a cell's text, a | in it say,
    //  shows from its HTML; an empty one, R's 0 x 0 frame's say, isn't drawn: its text is)
    if (b["text/markdown"] && typeof b["text/markdown"] === "string" && !b["image/svg+xml"] && !b["image/png"] && !b["image/jpeg"] && !b["image/webp"]) {
      // (the HTML only when, made safe, it still shows something: MathML, say, which the safe subset drops, leaves
      //  the Markdown to be shown)
      const safe = typeof b["text/html"] === "string" && b["text/html"] ? safeHtml(b["text/html"], { remote: false, pixels }) : "";
      if (safe && showsSomething(safe)) return appendHtml(box, b, safe);
      return appendMarkdown(box, b);
    }
    const fig = h("figure", "plot");
    if (b[PLOTLY] !== undefined) {
      const figure = figureJSON(b[PLOTLY]);
      fig.classList.add("plotly");
      fig.sbBundle = { ...b, [PLOTLY]: figure };
      const view = document.createElement("sb-plotly-output");
      view.rendererUrl = opts.loadAsset ? () => opts.loadAsset("sagebrush-plotly.js") : asset("sagebrush-plotly.js");
      const png = b["image/png"];
      if (typeof png === "string" && !pixels.take(imageSize("image/png", png), "image/png\n" + pictureKey(png))) view.savedPng = png;
      view.figure = figure;
      view.onFigure = (value) => {
        fig.sbBundle[PLOTLY] = value;
        if (fig.sbFull) fig.sbFull[PLOTLY] = value;
        box.sbLoaded = null;
      };
      view.onImage = (png) => {
        fig.sbBundle["image/png"] = png;
        if (fig.sbFull) fig.sbFull["image/png"] = png;
        // A freshly generated static image belongs in exports even for loaded outputs.
        box.sbLoaded = null;
      };
      fig.appendChild(view);
      box.appendChild(fig);
      return;
    }
    const svg = b["image/svg+xml"] && safeSvg(b["image/svg+xml"], pixels);
    // (a remote kernel's 3D scene or graph: our viewer over its data, its labels as text; its SVG never in this page,
    //  drawn in the isolated frame only when no view could be shown)
    const graphData = typeof b[GRAPH] === "string" || (b[GRAPH] && typeof b[GRAPH] === "object") ? b[GRAPH] : null;
    if (svg && drawingHost && (b[SCENE3D] || graphData !== null)) {
      const scene = !!b[SCENE3D];
      fig.classList.add(scene ? "plot3d" : "plotgraph");
      fig.sbBundle = scene ? { [SCENE3D]: b[SCENE3D], "image/svg+xml": b["image/svg+xml"], "text/plain": b["text/plain"] ?? "3D plot" }
        : { [GRAPH]: graphData, "image/svg+xml": b["image/svg+xml"], "text/plain": b["text/plain"] ?? "graph" };
      const picture = new XMLSerializer().serializeToString(svg);
      box.appendChild(fig);
      const still = () => { if (fig.isConnected && !fig.querySelector("sb-host-output")) appendHostOutput(fig, b, "svg", picture); };
      if (scene) mount3d(fig, b[SCENE3D], still); else mountGraph(fig, graphData, still);
      return;
    }
    if (svg && b[SCENE3D]) {
      fig.classList.add("plot3d");
      fig.sbBundle = { [SCENE3D]: b[SCENE3D], "image/svg+xml": b["image/svg+xml"], "text/plain": b["text/plain"] ?? "3D plot" };
      fig.appendChild(svg);
      box.appendChild(fig);
      mount3d(fig, b[SCENE3D]);
      return;
    }
    // (as text, or as JSON when an .ipynb file kept it as JSON: passed as it
    // is, the view checks its size or its fields before reading it, HARD-4D6-1)
    const graph = typeof b[GRAPH] === "string" || (b[GRAPH] && typeof b[GRAPH] === "object") ? b[GRAPH] : null;
    if (svg && graph !== null) {
      fig.classList.add("plotgraph");
      fig.sbBundle = { [GRAPH]: graph, "image/svg+xml": b["image/svg+xml"], "text/plain": b["text/plain"] ?? "graph" };
      fig.appendChild(svg);
      box.appendChild(fig);
      mountGraph(fig, graph);
      return;
    }
    // (WebP: a board's previews of pictures, web/board/preview.ts)
    const raster = ["image/png", "image/jpeg", "image/webp"].map((t) => [t, b[t]]).find(([, v]) => typeof v === "string") ?? null;
    // (the picture safeSvg made, with this document's pixels, serialized: never put in this DOM)
    if (svg && drawingHost) return appendHostOutput(box, b, "svg", new XMLSerializer().serializeToString(svg));
    if (svg) {
      fig.appendChild(svg);
      if (svg.classList.contains("sb-anim")) player(fig, svg);
    }
    else if (raster) {
      // (within the bounds its header gives, and this document's pixels in
      // all: image-size.ts; else a placeholder, the picture kept as it was)
      // (shown at the size its metadata gives, when it gives one: a PNG drawn at twice it is sharp on a dense screen)
      const size = pictureShownSize(md, raster[0]);
      if (size) fig.sbMeta = { [raster[0]]: size };
      const show = () => Object.assign(new Image(), { src: `data:${raster[0]};base64,${raster[1]}`, alt: b["text/plain"] || "image" }, size ?? {});
      const why = pixels.take(imageSize(raster[0], raster[1]), raster[0] + "\n" + pictureKey(raster[1]));
      if (!why) fig.appendChild(show());
      else {
        fig.sbBundle = { ...b };
        fig.appendChild(bigPicture(why, show, `data:${raster[0]};base64,${raster[1]}`));
      }
    }
    else if (b["text/html"] && typeof b["text/html"] === "string" && !b["application/json"]) return appendHtml(box, b);
    else {
      // nothing to draw: shown as text (JSON pretty-printed), and the whole
      // bundle kept for saving (an application/json result was saved as its
      // text repr only: the systematic review's R2-DOC-F2)
      const json = b["application/json"];
      let text = b["text/plain"] ?? "";
      if (json !== undefined) {
        try {
          text = JSON.stringify(typeof json === "string" ? JSON.parse(json) : json, null, 2);
        } catch {}
      }
      const el = h("pre", "txt rich-out", { textContent: text + "\n" });
      el.sbBundle = { ...b };
      box.appendChild(el);
      return;
    }
    box.appendChild(fig);
  }
  // nbformat keeps JSON MIME types (application/json, */*+json) as JSON
  const isJsonMime = (k) => k === "application/json" || k.endsWith("+json");
  // Where output goes: {out, display, interact, clear} for a box.
  // (waiting(on): an input() field shown, then answered or gone; a run's
  // sink uses it to pause its timer)
  // (k: the kernel the output comes from, the run's own, never the one bound later)
  function areaSink(box, waiting, k = null, beforeDisplay = null) {
    if (!box) return null;
    return {
      out(text, isErr, kind) { beforeDisplay?.(); return appendText(box, text, isErr, kind); },
      display(b, md, result) { beforeDisplay?.(); return appendDisplay(box, b, md, result, !!k?.remote); },
      interact(spec) { beforeDisplay?.(); return renderInteract(box, spec, !!k?.remote, k ?? kernel); },
      clear() { beforeDisplay?.(); forgetInteracts(box); box.replaceChildren(); },
      input(prompt, reply) { beforeDisplay?.(); return askInput(box, prompt, reply, waiting); },
    };
  }
  // input(): a text field under the cell, as in Jupyter.  Enter sends the
  // line; the run then writes the prompt and the line as its output.  A Stop
  // ends the wait in the worker and removes the field at once (the kernel
  // retires the question: reply.onretire); so does the run's end (settle).
  function askInput(box, prompt, reply, waiting) {
    if (opts.readOnly) return reply(null);
    const row = h("div", "stdin");
    let open = true;
    const close = () => {
      row.remove();
      if (open) waiting?.(false);
      open = false;
    };
    reply.onretire = close;
    waiting?.(true);
    const field = h("input", "stdin-field", { type: "text", spellcheck: false, autocomplete: "off" });
    field.setAttribute("aria-label", prompt ? `input: ${prompt}` : "input");
    row.append(h("span", "stdin-prompt", { textContent: prompt }), field);
    field.addEventListener("keydown", (e) => {
      // (the notebook's own keys don't act while typing an answer)
      e.stopPropagation();
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      close();
      reply(field.value);
    });
    box.appendChild(row);
    field.focus({ preventScroll: true });
  }

  // A cell's output as Jupyter outputs (stream and display_data).
  function saveOutputs(box, executionCount = null) {
    // outputs loaded from a file and not changed since are saved as they
    // were: every MIME type, metadata, errors and execution counts (the
    // page shows only some of them)
    const L = box?.sbLoaded;
    if (L && box.children.length === L.els.length && L.els.every((e, i) => box.children[i] === e) && writtenText(box) === L.text) {
      return JSON.parse(L.json);
    }
    const outs = [];
    const stream = (name, text) => {
      const last = outs.at(-1);
      if (last?.output_type === "stream" && last.name === name) last.text += text;
      else outs.push({ output_type: "stream", name, text });
    };
    // (a drawn display's data: the bundle it was drawn from (sbFull), over what its element kept (sbBundle: a default
    //  text/plain, say), a JSON MIME type's text as its JSON (Jupyter keeps the object); its metadata as it came)
    const dataOf = (el) => {
      const data = {};
      for (const [k, v] of Object.entries({ ...(el.sbBundle ?? {}), ...(el.sbFull ?? {}) })) {
        data[k] = v;
        if (isJsonMime(k) && typeof v === "string") {
          try {
            data[k] = JSON.parse(v);
          } catch {}
        }
      }
      return data;
    };
    const metaOf = (el) => el.sbMd ?? el.sbMeta ?? {};
    // (a run's value: Jupyter's execute_result, its execution_count the cell's (withCount); any other display,
    //  display_data)
    const countOf = (el) => Object.hasOwn(el, "sbLoadedExecutionCount") ? el.sbLoadedExecutionCount : executionCount;
    const shown = (el, data) => (el.sbResult ? { output_type: "execute_result", execution_count: countOf(el), data, metadata: metaOf(el) } : { output_type: "display_data", data, metadata: metaOf(el) });
    for (const el of box?.children ?? []) {
      if (el.tagName === "PRE" && el.sbBundle) {
        outs.push(shown(el, dataOf(el)));
      } else if (el.tagName === "PRE" && el.sbKind === "error") {
        // (its traceback as loaded, if the text is still that; else the lines shown)
        const text = el.textContent;
        const traceback = el.sbTraceback && el.sbTracebackText === text ? el.sbTraceback : text.replace(/\n$/, "").split("\n");
        outs.push({ output_type: "error", ename: el.sbError?.ename ?? "", evalue: el.sbError?.evalue ?? "", traceback });
      } else if (el.tagName === "PRE" && el.sbKind === "result") {
        outs.push({ output_type: "execute_result", execution_count: countOf(el), data: { "text/plain": el.textContent.replace(/\n$/, "") }, metadata: el.sbMd ?? {} });
      } else if (el.tagName === "PRE") {
        for (const n of el.childNodes) stream(n.nodeType === 1 && n.classList.contains("e") ? "stderr" : "stdout", n.sbRaw ?? n.textContent);
      } else if ((el.tagName === "FIGURE" || el.classList.contains("latex-out") || el.classList.contains("md-out") || el.classList.contains("html-out") || el.classList.contains("host-out")) && (el.sbBundle || el.sbFull)) {
        // a big 3D scene (a mesh of millions of triangles) is not kept with the
        // notebook: its picture is, and running the cell again restores the view
        // (measured as the text it came as, before dataOf parses it; one loaded as an object, as its JSON)
        const b = dataOf(el), scene = { ...(el.sbBundle ?? {}), ...(el.sbFull ?? {}) }[SCENE3D];
        if (scene != null && (typeof scene === "string" ? scene : JSON.stringify(scene)).length > 8e6) delete b[SCENE3D];
        outs.push(shown(el, b));
      } else if (el.tagName === "FIGURE") {
        const svg = el.querySelector("svg"), img = el.querySelector("img"), data = {};
        if (svg) { data["image/svg+xml"] = new XMLSerializer().serializeToString(svg); data["text/plain"] = svg.getAttribute("aria-label") || "picture"; }
        else if (img) { const [head, b64] = img.src.split(","); data[head.slice(5, head.indexOf(";"))] = b64; data["text/plain"] = img.alt; }
        outs.push({ output_type: "display_data", data, metadata: (img && el.sbMeta) || {} });
      } else if (el.classList.contains("interact")) {
        stream("stdout", "[interactive controls: run the cell to use them]\n");
        outs.push(...saveOutputs(el.querySelector(".iout"), executionCount));
      }
    }
    return outs;
  }
  // Even before done(), a departure save can see output already streamed by this run.
  const savesOutput = (c) => !c.excluded && !(c.executing && !sameInput(c.ta.value, mode, c.executing));
  // (a code cell's outputs as saved: saveOutputs', a run's value (execute_result) with the cell's execution count)
  function cellOutputs(c) {
    if (!savesOutput(c)) return [];
    const outs = saveOutputs(c.out, countOfCell(c));
    // Loaded bundles can carry an old count, including after a move. Keep their data and metadata intact.
    if (c.position != null) for (const o of outs) if (o.output_type === "execute_result") o.execution_count = c.position;
    return outs;
  }
  const joinText = (t) => (Array.isArray(t) ? t.join("") : t ?? "");
  // (the text the notebook writes into a cell's output in place: a stream is appended to the last <pre> (appendText),
  //  so a loaded box can change without a new child. Rendered output (Markdown, LaTeX, a figure) is drawn once from its
  //  bundle; KaTeX typesetting it later rewrites its text, which is not a change to the output and must not make the
  //  loaded outputs be rebuilt from the page's partial bundles, losing their other MIME types, metadata and counts)
  //  (a stream's carriage returns and backspaces as written: a write may change nothing shown)
  const writtenText = (box) => [...box.children].map((e) => (e.tagName === "PRE" ? [...e.childNodes].map((n) => n.sbRaw ?? n.textContent).join("") : "")).join("\u0000");
  function loadOutputs(box, outs) {
    loadOutputsInto(box, outs);
    if (box) {
      // Plotly may discard unsupported template defaults. Never reuse the
      // original loaded JSON in place of its validated saved output.
      box.sbLoaded = box.querySelector("sb-plotly-output") ? null : { json: JSON.stringify(outs ?? []), els: [...box.children], text: writtenText(box) };
    }
  }
  function loadOutputsInto(box, outs) {
    for (const o of outs ?? []) {
      if (o.output_type === "stream") appendText(box, joinText(o.text), o.name === "stderr");
      else if (o.output_type === "error") {
        // (marked as the error it is, its traceback as written kept (its colours), for saving: appendText's sbKind)
        const tb = Array.isArray(o.traceback) ? o.traceback.map(String) : [];
        const pre = appendText(box, tb.join("\n").replace(/\x1b\[[0-9;]*m/g, "") + "\n", true, { exception: { ename: o.ename ?? "", evalue: o.evalue ?? "" } });
        pre.sbTraceback = tb;
        pre.sbTracebackText = pre.textContent;
      } else if (o.data) {
        const before = box.lastElementChild;
        const b = {};
        // (a JSON MIME type's value, saved as its JSON (dataOf): as its text again, as the kernel sends it and as the
        //  3D viewer and the others read it; a list of lines, any other type's text)
        for (const [key, v] of Object.entries(o.data)) b[key] = isJsonMime(key) ? (typeof v === "string" ? v : JSON.stringify(v)) : joinText(v);
        const result = o.output_type === "execute_result";
        // (a value's text (execute_result) as the run's value; a display of text alone, display_data, as a block of its
        //  own (drawDisplay), never run into the stream before it, as Jupyter shows it)
        if (result && Object.keys(b).every((k) => k === "text/plain")) {
          const pre = appendText(box, (b["text/plain"] ?? "") + "\n", false, result ? { result: true } : null);
          if (result && o.metadata && typeof o.metadata === "object" && Object.keys(o.metadata).length) pre.sbMd = o.metadata;
        } else appendDisplay(box, b, o.metadata, result);
        if (result && box.lastElementChild && box.lastElementChild !== before) box.lastElementChild.sbLoadedExecutionCount = o.execution_count;
      }
    }
  }

  // ---------------------------------------------------------- @interact
  // Controls drawn from the kernel's spec; each change reruns the function
  // (one update in flight at a time, always with the latest values).  A rerun's
  // new output replaces the old in one step, so dragging a slider does not
  // flicker; one still running after INTERACT_SWAP_MS shows its output as it
  // comes instead.  While it runs, its cell shows that it is running, as for a
  // run of the cell (its time counting, its ▶ a Stop), and a change made then
  // interrupts it: the latest values run once it has stopped.
  const INTERACT_SWAP_MS = 150;
  const interacts = new Map(); // "generation:id" -> state
  let destroyed = false; // (destroy() was called: interactLive)
  let controlCount = 0;
  // (which interpreter, and which start of it: interacts drawn by another are stale)
  // (an interpreter's interacts are keyed by it: two notebooks' interpreters number their interacts alike)
  const genOf = (k) => (k ? `${k.uid ?? 0}.${k.generation}` : "0");
  const generation = () => genOf(kernel);
  // (an interact drawn off the page by a run of a notebook not shown (its output kept for when it is shown again):
  // found by its interpreter's output and updates, never by api.interacts, and kept (adoptInteracts) once shown)
  const away = new Map();
  const findInteract = (key) => interacts.get(key) ?? away.get(key);
  function interactBox(iid, k = kernel) {
    const it = findInteract(genOf(k) + ":" + iid);
    return it ? (it.buffer ?? it.out) : null;
  }
  // An output is stale when this interpreter did not produce it: after a
  // restart, or loaded from storage, or from another tab (opts.staleOnLoad).
  // It stays visible, dimmed, until the cell runs again.
  // With opts.staleWhenChanged (a page that shows what somebody published) only a change of the code makes it stale:
  // an output saved with the code beside it, or left by an interpreter that is gone, is that code's (`asSaved`).
  // (whether its output is of the code in it: by the code it ran, or by the mark (src/code-mark.ts) that the store kept of
  //  the code an output is from, for one that was changed after and saved so: `ranMarks`)
  const asRan = (cell) => (cell.ranMark ? codeMark(cell.ta.value) === cell.ranMark : cell.ta.value === cell.ranText);
  const CHANGED_TITLE = "The code was changed since: run the cell to update it";
  const stoppedText = (ms) => `stopped after ${secs(ms)}; the interpreter restarted`;
  const STOPPED_TITLE = "It did not stop when interrupted, so the interpreter was restarted: run the cells you need again";
  function markStale(cell, asSaved = false) {
    if (asSaved && opts.staleWhenChanged && cell.stoppedAfter == null && (asRan(cell) || cell.changedFrom)) return;
    if (cell.type !== "code" || nothingYet(cell)) return;
    cell.el.classList.add("stale");
    // (the cell the restart stopped keeps saying so, UI-D1D-1)
    if (cell.stoppedAfter != null) {
      cell.time.textContent = stoppedText(cell.stoppedAfter);
      cell.time.title = cell.stoppedTitle;
      return;
    }
    cell.staleWhy = null;
    cell.time.textContent = "stale";
    cell.time.title = "Not computed by the current interpreter: run the cell to update it";
  }
  // (…as saved, in a cell with no time of its own)
  const SAVED_NOT_RUN = /^Not run: [^\n]*, which this cell depends on, (raised an error|has an error|was interrupted)\.\n?$/;
  /** Whether it has run, as far as is known: here, or as the notebook or the page's record of its kernel (kernel.hadRun)
   *  says, also with other code than is in it now. (A reactive notebook's prompt is the cell's place, not a run's number.) */
  const hasRun = (cell) => !!(cell.ranHere || cell.ranMark || cell.changedFrom || cell.ms != null || kernel?.ran?.has(cell.id) || kernel?.hadRun?.has(cell.id)) || (!reactive() && /\d/.test(cell.n.textContent));
  /** Whether there's nothing of the cell's to be out of date: no output (that it wasn't run, said in its place, is none),
   *  and it's empty or never ran. */
  const nothingYet = (cell) => (!cell.out.childNodes.length || cell.out.childNodes.length === 1 && (cell.saidNotRun === cell.out.firstChild || SAVED_NOT_RUN.test(cell.out.textContent)))
    && (!cell.ta.value.trim() || !hasRun(cell));
  /** The stale cells, as Run stale counts and runs them (null: not a reactive notebook). */
  const staleNow = () => {
    if (!reactive() || !kernel.reactive) return null;
    const by = new Map(cells().map((c) => [c.id, c]));
    return kernel.reactive.staleSummary((id) => { const c = by.get(id); return !!c && !nothingYet(c); });
  };
  /** Run stale: those counted, each cell by its text now. One that never ran isn't run, nor what needs it, which says so. */
  function runStale(o = {}) {
    const s = staleNow();
    if (!s?.cells.length) return Promise.resolve(null);
    const r = kernel.reactive, counted = new Set(s.cells), all = r.staleSummary().cells;
    const typed = cells().filter((c) => c.type === "code" && c.ta.value.trim() && r.submitted(c.id) === undefined && nothingYet(c)).map((c) => c.id);
    return api.runCells(all, { budget: Infinity, ...o, pending: typed, leave: [...all.filter((id) => !counted.has(id)), ...typed] });
  }
  const freshen = (cell) => { cell.excluded = false; cell.changedFrom = null; cell.el.classList.remove("stale"); cell.time.title = ""; };
  function clearTiming(cell) {
    cell.stoppedAfter = cell.stoppedTitle = cell.ms = null;
    cell.time.textContent = cell.time.title = "";
  }
  // Remote approval's view of this page (remote-gate.js): each cell's text and
  // its text version (cell.version: a frozen {text}, replaced with the text:
  // setText, the input listener), and the settings as one frozen object,
  // replaced whenever one of them changes (gateCfg = null right after every
  // write of mode, meta or reactiveOn).
  let gateCfg = null;
  const gatePage = (k) => ({
    reactive: () => k.reactive,
    displayed: (id) => cellById(id)?.ta.value,
    version: (id) => cellById(id)?.version,
    // (a version whose text isn't what is shown: a new one, from what is shown)
    repair: (id, text) => {
      const v = Object.freeze({ text });
      const c = cellById(id);
      if (c) c.version = v;
      return v;
    },
    config: () => (gateCfg ??= Object.freeze({ mode, seedNamespace: meta.seed ?? "", reactive: reactive() })),
    mode: () => mode,
    seedNamespace: () => meta.seed ?? "",
    reactiveFlag: () => reactive(),
    seed: async (ns, id) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${ns}:${id}`)))].map((b) => b.toString(16).padStart(2, "0")).join(""),
  });
  // A person's run of these cells, on a remote kernel: their consent, captured now (the notebook's seed
  // made first).  Only a Run gesture's handler calls it (run(cell, true), runAll(true)), synchronously.
  function consentFor(ids) {
    if (!kernel?.remoteGate) return {};
    needSeed();
    return { consent: kernel.remoteGate.capture(ids) };
  }
  // (a remote kernel runs only in the reactive notebook: there is nothing to check a run against otherwise)
  const REMOTE_NEEDS_REACTIVE = "(a remote kernel runs cells only in the reactive notebook)\n";
  // (how a run ended, as the reactive notebook's scheduler says it (its outcome): kept with the interpreter, not the
  // cell shown, so the notebook switched away from and back, or a run that ended meanwhile, still says so)
  const ending = (info) => (info?.interrupted ? "stopped" : info?.error ? "exception" : "ok");
  function bindKernel(k) {
    kernel = k;
    if (!k) return;
    // (a remote kernel runs only what this page approved: web/notebook/remote-gate.js, given by the page that made the kernel)
    if (k.remote && opts.remoteGate && !k.remoteGate) k.remoteGate = opts.remoteGate(k, gatePage(k));
    k.targetSink = (target) => areaSink(interactBox(target, k), undefined, k);
    k.interactUpdate = (u) => updateInteract(u, k);
    k.execCount ??= 0;
    k.ran ??= new Set(); // the cells whose output this interpreter computed
    k.ended ??= new Map(); // and how each one's last run in it ended (graph()'s state outside the reactive notebook)
    if (!k.__sbnbBound) {
      k.__sbnbBound = true;
      k.on("restart", () => {
        k.execCount = 0;
        k.ran = new Set();
        k.ended = new Map();
        // (what a run kept while its notebook wasn't shown is that interpreter's: gone with it, never shown as fresh)
        for (const r of k.parked?.values() ?? []) dropParked(r);
        k.parked?.clear();
        k.lastCellRun?.clear();
        k.reactive?.restarted();
        if (k === kernel) for (const c of cells()) markStale(c, true);
      });
      // (a mode's library being fetched before its first run, web/lib-lazy.ts:
      // said where the user is looking, on the cells waiting for it)
      k.on("loading", (what) => {
        if (k !== kernel) return;
        for (const c of cells()) if (c.el.classList.contains("queued")) c.time.textContent = what ? `loading ${what}…` : "";
      });
    }
  }
  bindKernel(kernel);
  // (an interact's output gone: its rerun, if one shows on the cell, no longer does)
  // (only its own entry: one of another notebook's run with the same key, drawn off the page, never takes the place of
  // the page's, nor is the page's forgotten with it)
  const forgetInteracts = (box) => (closePickerWithin(box), box).querySelectorAll(".interact").forEach((el) => {
    if (el.sbIt && away.get(el.dataset.key) === el.sbIt) away.delete(el.dataset.key);
    const it = interacts.get(el.dataset.key);
    if (!it || (el.sbIt && it !== el.sbIt)) return;
    if (it.cell?.interactRun === it) {
      releaseInteract(it.cell);
      settle(it.cell);
    }
    interacts.delete(el.dataset.key);
  });
  // (the cell stops showing an interact's rerun: its timer ends; what the cell shows is then its own)
  function releaseInteract(cell) {
    const it = cell.interactRun;
    if (!it) return;
    clearInterval(it.timer);
    cell.interactRun = null;
  }
  function renderInteract(box, spec, remote = false, k = kernel) {
    if (!spec || typeof spec !== "object") return;
    // (its dictionaries without a prototype: a control may be named __proto__ or constructor)
    const it = { iid: spec.id, gen: genOf(k), name: spec.name, values: Object.create(null), setters: Object.create(null), ctls: Object.create(null), remote: !!remote, busy: false, dirty: false, buffer: null, waiters: [] };
    const el = h("div", "interact");
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", `Controls of ${spec.name}`);
    const form = el.appendChild(h("div", "controls"));
    // (each control in its own wrapper (display: contents, the grid's cells its own), so that Python's change to the
    //  widget redraws just it: updateInteract)
    // (laid out by the boxes each is in (ipywidgets' HBox: a row, VBox: a column, GridBox: its grid), outermost first:
    //  [n, kind, columns]; a box made when its first control is met, inside its parent's)
    const boxes = new Map();
    const placeIn = (path) => {
      let parent = form, key = "";
      for (const b of Array.isArray(path) ? path.slice(0, 8) : []) {
        if (!Array.isArray(b) || !Number.isInteger(b[0])) break;
        key += "/" + b[0];
        let el = boxes.get(key);
        if (!el) {
          const kind = b[1] === "h" || b[1] === "grid" ? b[1] : "v";
          el = parent.appendChild(h("div", `box box-${kind}`));
          // (a grid's columns as Python's own check let them through (lib/ipywidgets: units, repeat(), minmax(), fr), and
          // as CSS takes them, else the default)
          if (kind === "grid" && typeof b[2] === "string" && /^[0-9a-z.%(), -]{1,200}$/.test(b[2])) el.style.gridTemplateColumns = b[2];
          boxes.set(key, el);
        }
        parent = el;
      }
      return parent;
    };
    for (const c of Array.isArray(spec.controls) ? spec.controls : []) { const w = placeIn(c?.box).appendChild(h("div", "ctl")); drawControl(w, c, it); it.ctls[c?.name] = w; }
    it.out = el.appendChild(h("div", "iout"));
    it.out.setAttribute("aria-live", "polite");
    box.appendChild(el);
    el.dataset.key = it.gen + ":" + it.iid;
    it.el = el;
    el.sbIt = it;
    // (kept only where it is part of this notebook's page, or of the buffered output of an interact that is: one a
    // run of a notebook since replaced (load) or of a page since destroyed draws isn't kept, nor what is typed into it)
    if (interactLive(box)) interacts.set(el.dataset.key, it);
    else if (!destroyed && interactAway(box)) away.set(el.dataset.key, it);
  }
  // (off the page as a run's output kept for its notebook is: in a cell's output, or the rerun buffer of an interact
  // found)
  function interactAway(box) {
    let n = box;
    while (n.parentNode) n = n.parentNode;
    if (n.classList?.contains("cell")) return true;
    const owner = n.sbBufferOf;
    return !!owner && findInteract(owner.el?.dataset.key) === owner;
  }
  // (a result kept for its notebook, never to be shown: the interacts in it forgotten too. One shown all the same,
  // in its notebook reopened with another interpreter (saveParked), is that cell's: left where it is)
  function dropParked(r) {
    if (!r || r.shown) return;
    const box = document.createDocumentFragment();
    box.append(...r.nodes);
    forgetInteracts(box);
  }
  // Output moved onto the page (a run that ended while its notebook wasn't shown, execCell's done and showParked):
  // the interacts it drew off the page kept now, so that they work; never in place of one the page shows.
  function adoptInteracts(box) {
    for (const el of box.querySelectorAll(".interact")) {
      const it = el.sbIt, key = el.dataset.key;
      if (away.get(key) === it) away.delete(key);
      if (it && key && !interacts.get(key)?.el?.isConnected) interacts.set(key, it);
    }
  }
  // (an interact forgotten with its notebook: what was typed into its Password and the files chosen in its FileUpload
  // let go, on the page and in its values, so that showing the notebook again neither shows nor sends them)
  function scrubInteract(it) {
    for (const [name, kind] of Object.entries(it?.unkept ?? {})) {
      const blank = kind === "password" ? "" : [];
      if (!(name in it.values)) continue;
      it.setters[name]?.(blank);
      it.values[name] = blank;
    }
  }
  // Whether output in `box` is the page's: in the document, or in the rerun buffer of an interact kept (whose own
  // place is checked the same way when it was drawn, and is forgotten with its notebook).
  function interactLive(box) {
    if (destroyed) return false;
    if (box.isConnected) return true;
    let n = box;
    while (n.parentNode) n = n.parentNode;
    const owner = n.sbBufferOf;
    return !!owner && interacts.get(owner.el?.dataset.key) === owner;
  }
  // A widget changed from Python (lib/ipywidgets: its value, bounds, options, while the cell runs): its controls redrawn
  // where they are shown, as given ({id, controls: {name: spec}}); the function isn't run again.
  function updateInteract(u, k = kernel) {
    if (!u || typeof u !== "object" || u.controls == null || typeof u.controls !== "object") return;
    const it = findInteract(genOf(k) + ":" + u.id);
    if (!it) return;
    for (const [name, spec] of Object.entries(u.controls)) {
      const old = it.ctls[name];
      // (the control where it is, shown or not yet (a rerun's output held in its buffer until it is swapped in))
      if (!old?.parentNode || !spec || typeof spec !== "object") continue;
      // An earlier callback can redraw a control with a newer edit in flight.
      // Keep the new input on the redrawn control until its own callback responds.
      const edit = it.edits?.get(name), newer = (edit && edit !== u.edit) || it.newer?.has(name) || it.sent?.has(name);
      // (a choice is its place among the options (`rev` says which): given others, it isn't what was chosen, and the new
      // spec's value stands)
      const keep = newer && old.sbSpec?.rev === spec.rev;
      if (newer && !keep) { it.newer?.delete(name); it.sent?.delete(name); }
      const w = h("div", "ctl");
      drawControl(w, { ...spec, name, value: keep ? it.values[name] : spec.value }, it);
      // (a color picker open for the old control closes with it: the corrected value is what is shown)
      closePickerWithin(old);
      old.replaceWith(w);
      it.ctls[name] = w;
    }
  }
  // (a control its description can't draw (a kernel's mistake, or a crafted notebook's): said in its place, the others
  // drawn; never an exception out of the kernel's message, nor half a control)
  function drawControl(w, c, it) {
    try {
      if (!c || typeof c !== "object") throw new TypeError("not a control");
      control(w, c, it);
      w.sbSpec = c;
      // (disabled=True: shown, its text still scrolled and selected, and nothing of it can be used; inert where more
      // than the inputs takes the pointer, or its buttons are made again)
      if (c.disabled === true) {
        w.classList.add("off");
        w.inert = ["range", "tags", "color"].includes(c.kind);
        for (const el of w.querySelectorAll("input, select, textarea, button")) el.disabled = true;
      }
    } catch {
      w.replaceChildren(h("div", "note", { textContent: "(a control that couldn't be drawn)" }));
      if (c && typeof c === "object" && typeof c.name === "string") { delete it.values[c.name]; delete it.setters[c.name]; }
    }
  }
  // HTMLMath's math: in the text of already sanitized HTML, $$...$$, \[...\] (display) and $...$, \(...\) (inline). A
  // dollar after an odd number of backslashes (\$) is a dollar, never a delimiter (shown as $ outside math); math may
  // span lines of one text. Each text node is read on its own: a pair split by an element (<b>, <br>, a paragraph)
  // is never joined, deliberately (MathJax joins across <br>; here a dollar in one element can't pair with one in
  // the next and turn the prose between into math). Math in <code> or <pre> stays text. It becomes the elements
  // web/math.ts typesets (.math[data-tex], their source as text); never markup made from the text.
  const EVEN = String.raw`(?<=(?:^|[^\\])(?:\\\\)*)`;
  const MATH_IN_TEXT = new RegExp(String.raw`${EVEN}\$\$((?:\\[\s\S]|[^\\])+?)${EVEN}\$\$|${EVEN}\\\[([\s\S]+?)\\\]|${EVEN}\\\(([\s\S]+?)\\\)|${EVEN}\$((?:\\[\s\S]|[^$\\])+?)\$`, "g");
  const DOLLAR = new RegExp(String.raw`${EVEN}\\\$`, "g");
  // (an opening delimiter left open at the end of a text: what closes it, by kind)
  const CLOSER = { "$$": "$$", "$": "$", "\\[": "\\]", "\\(": "\\)" };
  const OPENER = new RegExp(String.raw`${EVEN}(\$\$|\$|\\\[|\\\()`, "g");
  const closerAt = (s, close, from) => {
    const re = new RegExp(EVEN + close.replace(/[$\\[\]()]/g, (c) => "\\" + c), "g");
    re.lastIndex = from;
    const m = re.exec(s);
    return m ? m.index + close.length : -1;
  };
  // (whether text node b follows text node a with only <br>s between them)
  const brJoined = (a, b) => {
    if (!a || a.parentNode !== b.parentNode) return false;
    let n = b.previousSibling;
    while (n && n !== a) { if (!(n instanceof HTMLBRElement)) return false; n = n.previousSibling; }
    return n === a;
  };
  function markMath(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const texts = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (!n.parentElement?.closest("code, pre, script, style")) texts.push(n);
    // (which texts follow the one before with only <br>s between: read before any is replaced below)
    const joined = texts.map((t, i) => i > 0 && brJoined(texts[i - 1], t));
    let found = false, open = null;
    for (const [i, node] of texts.entries()) {
      const s = node.nodeValue;
      // (a pair cut by a <br> is left as text, deliberately (MathJax would join it): its closer here is text too, never
      // the opener of new math; cut by any other element, the opener is dropped)
      let start = 0;
      if (open && joined[i]) {
        const k = closerAt(s, open, 0);
        start = k < 0 ? s.length : k;
        if (k >= 0) open = null;
      } else open = null;
      const list = [];
      MATH_IN_TEXT.lastIndex = start;
      for (let m; (m = MATH_IN_TEXT.exec(s)); ) list.push(m);
      const tail = list.length ? list.at(-1).index + list.at(-1)[0].length : start;
      if (open === null) { OPENER.lastIndex = tail; const o = OPENER.exec(s); open = o ? CLOSER[o[1]] : null; }
      if (!list.length && !s.includes("\\$")) continue;
      found ||= list.length > 0;
      const frag = document.createDocumentFragment();
      let pos = 0;
      for (const m of list) {
        if (m.index > pos) frag.append(s.slice(pos, m.index).replace(DOLLAR, () => "$"));
        const display = m[1] !== undefined || m[2] !== undefined;
        const el = h(display ? "div" : "span", display ? "math display" : "math", { textContent: m[0] });
        el.dataset.tex = (m[1] ?? m[2] ?? m[3] ?? m[4]).trim();
        frag.append(el);
        pos = m.index + m[0].length;
      }
      if (pos < s.length) frag.append(s.slice(pos).replace(DOLLAR, () => "$"));
      node.replaceWith(frag);
    }
    return found;
  }
  // The characters a slider's readout needs at most (its font is monospaced): its values' widest, read at every
  // step (or 2000 of them, evenly, on a finer slider); a range's two and the dash between them.
  function readoutWidth(c, fmt) {
    const lo = +c.min, hi = +c.max, step = c.step === "any" || !(+c.step > 0) ? (hi - lo) / 2000 : +c.step;
    const m = Number.isFinite(lo) && Number.isFinite(hi) && hi >= lo ? Math.floor((hi - lo) / step + 1e-9) : 0;
    // (a range so wide, or a step so small, that the count of steps is past the largest number: counting to it would
    // never end, so 2000 numbers evenly between its ends are read instead)
    const n = Number.isFinite(m) ? m : 0;
    const every = Math.max(1, Math.ceil(n / 2000));
    let w = 1;
    const see = (x) => { const s = fmt(x); if (s != null) w = Math.max(w, String(s).length); };
    see(lo); see(hi);
    for (let k = 0; k <= n; k += every) see(lo + k * step);
    if (n !== m) for (let k = 1; k < 2000; k++) see(lo * (1 - k / 2000) + hi * (k / 2000));
    // (an arbitrary step's values: up to six significant digits)
    if (c.step === "any" && !c.labels && !c.ints) w = Math.max(w, 8);
    // (and one to spare: a range's dash, from a fallback font, is a little wider than a digit)
    return c.kind === "range" ? 2 * w + 4 : w;
  }
  // Where numbers lie between lo and hi: at(f) the number a fraction f of the way, of(x) the fraction x is at, span the
  // distance and scale what it is measured in. (FloatSlider(max=sys.float_info.max) is a slider: from -1e308 to 1e308
  // the distance itself is past the largest number, so it is taken of a quarter of each.)
  function between(lo, hi) {
    const scale = Number.isFinite(hi - lo) ? 1 : 4, a = lo / scale, span = hi / scale - a || 1;
    return { scale, span, of: (x) => (x / scale - a) / span, at: (f) => (scale === 1 ? lo + f * (hi - lo) : Math.min(hi, Math.max(lo, (a + f * span) * scale))) };
  }
  function control(form, c, it) {
    const id = `sbnb-ctl${++controlCount}`;
    const set = (v) => { it.values[c.name] = v; changed(it, [c.name], c.kind === "button"); };
    it.values[c.name] = c.value;
    // (a Password's value and an upload's bytes are never kept: not in the journal (worker-kernel.js interact), nor
    // in the text agents read)
    if (c.password || c.kind === "upload") (it.unkept ??= Object.create(null))[c.name] = c.password ? "password" : "upload";
    else if (it.unkept) delete it.unkept[c.name];
    if (c.kind === "text") return form.appendChild(h("div", "note", { textContent: c.value }));
    // (shown only, never a value of the page's: a progress bar, HTML, an image, a check mark)
    if (c.kind === "progress" || c.kind === "html" || c.kind === "media" || c.kind === "valid") {
      delete it.values[c.name];
      form.appendChild(h("label", "", { textContent: c.label ?? "" }));
      const v = form.appendChild(h("div", "v"));
      if (c.kind === "html") {
        // (a local kernel's HTML, sanitized, as its other HTML output is; a remote kernel's as text, never markup)
        const d = v.appendChild(h("div", "html"));
        if (c.plain === true) { d.textContent = String(c.value ?? ""); return; } // (a Label's text)
        if (it.remote) d.textContent = String(c.value ?? "");
        else {
          d.innerHTML = safeHtml(String(c.value ?? ""), { remote: false, pixels: null });
          // (HTMLMath: the math in its text typeset, as a cell's Markdown math is)
          if (c.math === true && markMath(d)) typesetMath(d);
        }
        return;
      }
      if (c.kind === "valid") {
        const ok = !!c.value, m = v.appendChild(h("span", "valid" + (ok ? " ok" : " bad"), { textContent: ok ? "✓" : "✗ " + String(c.readout ?? "") }));
        m.setAttribute("role", "status");
        if (ok) m.setAttribute("aria-label", "Valid");
        return;
      }
      if (c.kind === "media") {
        // (an image, a video or a sound, given as base64 in one of the formats a browser shows; any other is not drawn)
        const kinds = { img: ["image", /^(png|jpeg|gif|webp|svg\+xml|bmp)$/], video: ["video", /^(mp4|webm|ogg)$/], audio: ["audio", /^(mpeg|wav|ogg|webm)$/] };
        const k = kinds[c.tag], data = String(c.value ?? "");
        if (!k || !k[1].test(String(c.format)) || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) return void v.appendChild(h("span", "note", { textContent: "(media in a format not shown)" }));
        const m = v.appendChild(h(c.tag, "media", { src: `data:${k[0]}/${c.format};base64,${data}` }));
        const size = (x) => (/^\d{1,5}(px|%)?$/.test(String(x)) ? (/^\d+$/.test(String(x)) ? x + "px" : String(x)) : "");
        if (size(c.width)) m.style.width = size(c.width);
        if (size(c.height)) m.style.height = size(c.height);
        if (c.tag === "img") m.alt = String(c.label || "image");
        else {
          m.controls = c.controls !== false;
          m.loop = !!c.loop;
          // (a browser starts a video by itself only muted)
          if (c.autoplay) { m.muted = c.tag === "video"; m.autoplay = true; }
        }
        return;
      }
      const lo = Number(c.min) || 0, hi = Number(c.max), x = Number(c.value) || 0;
      const frac = hi > lo ? Math.min(1, Math.max(0, between(lo, hi).of(x))) : 0;
      const bar = v.appendChild(h("div", "progress" + (c.vertical ? " vertical" : "") + (c.bar_style ? " " + String(c.bar_style).replace(/[^a-z]/g, "") : "")));
      bar.setAttribute("role", "progressbar");
      bar.setAttribute("aria-valuemin", String(lo));
      bar.setAttribute("aria-valuemax", String(hi));
      bar.setAttribute("aria-valuenow", String(x));
      if (c.label) bar.setAttribute("aria-label", String(c.label));
      const fill = bar.appendChild(h("div", "fill"));
      fill.style[c.vertical ? "height" : "width"] = (frac * 100).toFixed(2) + "%";
      if (c.color && /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}|(rgb|rgba|hsl|hsla)\([0-9.,%\s]+\))$/.test(String(c.color))) fill.style.background = String(c.color);
      return;
    }
    form.appendChild(h("label", "", { htmlFor: id, textContent: c.label }));
    const v = form.appendChild(h("div", "v"));
    if (c.kind === "slider" || c.kind === "range") {
      // (a log slider moves its exponent, and shows base to it)
      const fmt = (x) => (c.labels ? c.labels[x] : c.base ? String(+(Number(c.base) ** +x).toPrecision(4)) : c.ints ? String(Math.round(x)) : String(+(+x).toPrecision(6)));
      const one = (val, suffix) => {
        const inp = h("input", "", { type: "range", id: id + suffix, min: c.min, max: c.max, step: c.step, value: val });
        inp.setAttribute("aria-valuetext", fmt(val));
        return inp;
      };
      const show = document.createElement("output");
      // (the readout as wide as its widest value, so that a value's length never moves the track: else, as the
      // readout grew and shrank, the track narrowed and widened, and the handle not dragged shifted back and forth)
      show.style.minWidth = `${readoutWidth(c, fmt)}ch`;
      if (c.kind === "slider") {
        // ▶ steps the slider through its values, rerunning the function for
        // each one as fast as it computes (at most 30 frames a second)
        const playBtn = v.appendChild(h("button", "play", { textContent: "▶" }));
        playBtn.setAttribute("aria-label", `Play ${c.label}`);
        const inp = v.appendChild(one(c.value, ""));
        v.appendChild(show).textContent = fmt(c.value);
        const update = (x) => { inp.value = x; show.textContent = fmt(x); inp.setAttribute("aria-valuetext", fmt(x)); };
        let playing = false;
        const halt = () => { playing = false; playBtn.textContent = "▶"; playBtn.classList.remove("pause"); playBtn.setAttribute("aria-label", `Play ${c.label}`); };
        const step = () => {
          if (!playing || !inp.isConnected || it.gen !== generation()) return halt();
          // (a step of "any": a hundredth of the range per frame; one that is no step: 1, as the browser's slider takes it)
          const d = between(+c.min, +c.max), by = c.step === "any" ? (d.span / 100) * d.scale : +c.step > 0 ? +c.step : 1;
          let x = +inp.value + by;
          // (past the largest number, or no number: from the start again)
          if (!Number.isFinite(x) || x > +c.max + 1e-9 * Math.min(by, d.span * d.scale)) x = +c.min;
          x = Math.min(x, +c.max); // (.2 + .1 is a little past .3)
          update(x);
          const t0 = performance.now();
          it.waiters.push(() => setTimeout(step, Math.max(0, 33 - (performance.now() - t0))));
          set(+x);
        };
        playBtn.onclick = () => { if (playing) return halt(); playing = true; playBtn.textContent = ""; playBtn.classList.add("pause"); playBtn.setAttribute("aria-label", `Pause ${c.label}`); step(); };
        inp.oninput = () => { halt(); update(inp.value); set(+inp.value); };
        it.setters[c.name] = (x) => { update(x); it.values[c.name] = +x; };
      } else {
        // (one track with two handles, as ipywidgets draws a range: two range inputs laid over each other, each moving
        // its own end and stopping at the other's, the part between them filled)
        // (a pair given high first, as Python accepts (SelectionRangeSlider(index=(2, 1))), is drawn low first)
        const order = (x) => (+x[0] <= +x[1] ? [x[0], x[1]] : [x[1], x[0]]);
        const v0 = order(c.value);
        const wrap = v.appendChild(h("div", "range2"));
        const fill = wrap.appendChild(h("div", "track")).appendChild(h("div", "fill"));
        const lo = wrap.appendChild(one(v0[0], "")), hi = wrap.appendChild(one(v0[1], "b"));
        lo.setAttribute("aria-label", c.label + " lower");
        hi.setAttribute("aria-label", c.label + " upper");
        v.appendChild(show).textContent = `${fmt(v0[0])} – ${fmt(v0[1])}`;
        const line = between(+c.min, +c.max);
        // (a range input holds only its steps' values: an end between two steps, as .23 of a step of .1, is kept here,
        // drawn at its own place and sent as it is, until that end is moved. An integer's are kept by lib/_interact.py)
        const exact = new Map();
        const place = (inp, x) => {
          inp.value = x;
          exact.delete(inp);
          if (!c.ints && Number.isFinite(+x) && +x >= +c.min && +x <= +c.max && +x !== +inp.value) exact.set(inp, +x);
        };
        const val = (inp) => exact.get(inp) ?? +inp.value;
        const paint = () => {
          // (each handle's own input shifted: it draws only its thumb)
          for (const inp of [lo, hi]) inp.style.transform = exact.has(inp) ? `translateX(calc(${line.of(val(inp)) - line.of(+inp.value)} * (100% - var(--thumb))))` : "";
          const a = line.of(val(lo)), b = line.of(val(hi));
          fill.style.left = `calc(${a} * (100% - var(--thumb)) + var(--thumb) / 2)`;
          fill.style.width = `calc(${b - a} * (100% - var(--thumb)))`;
        };
        // (the pointer is the track's, not a handle's: a press moves the handle nearer to it, so two handles on one
        // value, or a pixel apart, are each still reachable; on one value, the first move's direction picks: left the
        // lower, right the upper. The keyboard moves the focused handle, as a range input does.)
        const thumb = () => parseFloat(getComputedStyle(wrap).getPropertyValue("--thumb")) || 16;
        const at = (x) => {
          const r = wrap.getBoundingClientRect(), t = thumb();
          const f = Math.min(1, Math.max(0, (x - r.left - t / 2) / Math.max(1, r.width - t)));
          return line.at(f);
        };
        let drag = null;
        const moveTo = (inp, x) => {
          const was = val(inp);
          exact.delete(inp);
          inp.value = String(at(x));
          if (+inp.value !== was) inp.oninput(); // (still on its value: no move)
        };
        wrap.onpointerdown = (e) => {
          if (e.button !== 0 || lo.disabled) return;
          e.preventDefault();
          const x = at(e.clientX), away = (y) => Math.abs(x / line.scale - y / line.scale), dl = away(val(lo)), dh = away(val(hi));
          // (a press on the knob where both handles sit, anywhere within it, waits for the first move to choose: a
          // press a fraction of a value left of its middle took the lower handle, which then couldn't go right)
          const r = wrap.getBoundingClientRect(), knob = (thumb() / 2 / Math.max(1, r.width - thumb())) * line.span;
          const which = val(lo) === val(hi) ? (dl <= knob ? null : x < val(lo) ? lo : hi) : dl <= dh ? lo : hi;
          // (a finger may be starting to scroll the page: its press moves nothing until it moves sideways or lifts, and
          // a vertical scroll takes the pointer away (pointercancel), so it never changes the range)
          drag = { id: e.pointerId, which, x0: e.clientX, waits: e.pointerType === "touch" };
          try { wrap.setPointerCapture(e.pointerId); } catch {}
          if (which && !drag.waits) { which.focus({ focusVisible: false }); moveTo(which, e.clientX); }
        };
        wrap.onpointermove = (e) => {
          if (!drag || e.pointerId !== drag.id) return;
          if (drag.waits && Math.abs(e.clientX - drag.x0) < 4) return;
          if (!drag.which || drag.waits) {
            if (e.clientX === drag.x0) return;
            drag.which ??= e.clientX < drag.x0 ? lo : hi;
            drag.waits = false;
            drag.which.focus({ focusVisible: false });
          }
          moveTo(drag.which, e.clientX);
        };
        wrap.onpointerup = (e) => {
          if (!drag || e.pointerId !== drag.id) return;
          const { which, waits, x0 } = drag;
          drag = null;
          if (waits && which) { which.focus({ focusVisible: false }); moveTo(which, x0); } // (a tap)
        };
        wrap.onpointercancel = (e) => { if (drag && e.pointerId === drag.id) drag = null; };
        const read = () => {
          const a = Math.min(val(lo), val(hi)), b = Math.max(val(lo), val(hi));
          show.textContent = `${fmt(a)} – ${fmt(b)}`;
          lo.setAttribute("aria-valuetext", fmt(a));
          hi.setAttribute("aria-valuetext", fmt(b));
          paint();
          return [a, b];
        };
        // (from an end between two steps, a key first goes to the step it is drawn from, the browser's own for it: a key
        // towards that one would skip it, or, at the end of the track, do nothing)
        wrap.onkeydown = (e) => {
          const inp = e.target, up = ["ArrowRight", "ArrowUp", "PageUp", "End"].includes(e.key);
          if (!exact.has(inp) || !(up || ["ArrowLeft", "ArrowDown", "PageDown", "Home"].includes(e.key)) || e.ctrlKey || e.altKey || e.metaKey) return;
          const step = inp.value, x = val(inp);
          inp.value = up ? c.max : c.min;
          const last = inp.value === step;
          inp.value = step;
          if (!(last || e.key.startsWith("Arrow")) || !(up ? +step > x : +step < x)) return;
          e.preventDefault();
          inp.oninput();
        };
        lo.oninput = () => { exact.delete(lo); if (val(lo) > val(hi)) place(lo, val(hi)); set(read()); };
        hi.oninput = () => { exact.delete(hi); if (val(hi) < val(lo)) place(hi, val(lo)); set(read()); };
        place(lo, v0[0]);
        place(hi, v0[1]);
        paint();
        it.setters[c.name] = (x) => { const [a, b] = order(x); place(lo, a); place(hi, b); it.values[c.name] = read(); };
      }
    } else if (c.kind === "selector" && c.buttons) {
      const seg = v.appendChild(h("div", "seg", { id }));
      seg.setAttribute("role", "group");
      seg.setAttribute("aria-label", c.label);
      const buttons = c.options.map((o, i) => {
        const b = seg.appendChild(h("button", "", { textContent: o }));
        b.setAttribute("aria-pressed", String(i === c.value));
        b.onclick = () => { press(i); set(i); };
        return b;
      });
      const press = (i) => buttons.forEach((b, j) => b.setAttribute("aria-pressed", String(i === j)));
      // (null: nothing selected)
      it.setters[c.name] = (i) => { const k = i == null ? null : +i; press(k); it.values[c.name] = k; };
    } else if (c.kind === "selector" && c.radio) {
      const group = v.appendChild(h("div", "radios", { id }));
      group.setAttribute("role", "radiogroup");
      group.setAttribute("aria-label", c.label);
      const radios = c.options.map((o, i) => {
        const l = group.appendChild(h("label", ""));
        const r = l.appendChild(h("input", "", { type: "radio", name: id, value: i, checked: i === c.value }));
        l.append(String(o));
        r.onchange = () => { if (r.checked) set(i); };
        return r;
      });
      it.setters[c.name] = (i) => { const k = i == null ? null : +i; radios.forEach((r, j) => { r.checked = j === k; }); it.values[c.name] = k; };
    } else if (c.kind === "multi") {
      const sel = v.appendChild(h("select", "", { id, multiple: true, size: Math.max(1, Math.min(100, Math.floor(+c.rows) || 5)) }));
      const chosen = new Set((c.value ?? []).map(Number));
      c.options.forEach((o, i) => sel.add(new Option(o, i, false, chosen.has(i))));
      sel.onchange = () => set([...sel.selectedOptions].map((o) => +o.value));
      it.setters[c.name] = (x) => { const on = new Set((x ?? []).map(Number)); for (const o of sel.options) o.selected = on.has(+o.value); it.values[c.name] = [...on]; };
    } else if (c.kind === "selector") {
      const sel = v.appendChild(h("select", "", { id }));
      if (c.rows) sel.size = Math.max(1, Math.min(100, Math.floor(+c.rows) || 1));
      c.options.forEach((o, i) => sel.add(new Option(o, i, false, i === c.value)));
      // (a value of null: nothing selected, as Python has it, until one is chosen)
      if (c.value == null) sel.selectedIndex = -1;
      sel.onchange = () => set(+sel.value);
      it.setters[c.name] = (i) => { if (i == null) sel.selectedIndex = -1; else sel.value = i; it.values[c.name] = i == null ? null : +i; };
    } else if (c.kind === "button") {
      // (ipywidgets' Button: the value counts the clicks)
      if (c.manual) it.manual = c.name;
      const b = v.appendChild(h("button", "", { id, textContent: c.text }));
      b.onclick = () => set((it.values[c.name] ?? 0) + 1);
      it.setters[c.name] = (x) => { it.values[c.name] = +x; };
    } else if (c.kind === "toggle") {
      const b = v.appendChild(h("button", "toggle" + (/^(primary|success|info|warning|danger)$/.test(c.button_style) ? " " + c.button_style : ""), { id, textContent: c.text || c.label || "" }));
      if (c.tooltip) b.title = String(c.tooltip);
      let on = !!c.value;
      const draw = () => b.setAttribute("aria-pressed", String(on));
      draw();
      b.onclick = () => { on = !on; draw(); set(on); };
      it.setters[c.name] = (x) => { on = !!x; draw(); it.values[c.name] = on; };
    } else if (c.kind === "play") {
      // (ipywidgets' Play: counts from min to max by step every interval ms, each value run before the next is taken)
      const lo = +c.min, hi = +c.max, by = Math.max(1, Math.abs(+c.step) || 1), every = Math.max(10, +c.interval || 100);
      const playBtn = v.appendChild(h("button", "play", { id, textContent: "▶" }));
      const stopBtn = v.appendChild(h("button", "play", { textContent: "■" }));
      const repBtn = v.appendChild(h("button", "play", { textContent: "↻" }));
      stopBtn.setAttribute("aria-label", `Stop ${c.label}`);
      repBtn.setAttribute("aria-label", `Repeat ${c.label}`);
      const show = v.appendChild(document.createElement("output"));
      let x = +c.value, playing = false, repeat = !!c.repeat, run = 0;
      const draw = () => { show.textContent = String(x); repBtn.setAttribute("aria-pressed", String(repeat)); };
      if (c.show_repeat === false) repBtn.hidden = true;
      const label = () => { playBtn.textContent = playing ? "" : "▶"; playBtn.classList.toggle("pause", playing); playBtn.setAttribute("aria-label", `${playing ? "Pause" : "Play"} ${c.label}`); };
      const halt = () => { playing = false; run++; label(); };
      // (each start a run of its own: a pause and a resume within one interval leave one timer, not two)
      const later = (r, t0) => it.waiters.push(() => setTimeout(() => step(r), Math.max(0, every - (performance.now() - t0))));
      const step = (r) => {
        if (r !== run) return;
        if (!playing || !playBtn.isConnected || it.gen !== generation()) return halt();
        let n = x + by;
        if (n > hi) { if (!repeat) return halt(); n = lo; }
        x = n;
        draw();
        later(r, performance.now());
        set(x);
      };
      playBtn.onclick = () => {
        if (playing) return halt();
        playing = true;
        const r = ++run;
        label();
        // (from its end: back to the start, shown for an interval first)
        if (x >= hi) { x = lo; draw(); later(r, performance.now()); return set(x); }
        step(r);
      };
      stopBtn.onclick = () => { halt(); x = lo; draw(); set(x); };
      repBtn.onclick = () => { repeat = !repeat; draw(); };
      draw();
      label();
      it.setters[c.name] = (y) => { x = +y; draw(); it.values[c.name] = x; };
    } else if (c.kind === "date") {
      // (a date, a time or both: ISO text; with tz, the page's own offset added, as ipywidgets' DatetimePicker is aware)
      const type = ["date", "time", "datetime-local"].includes(c.type) ? c.type : "date";
      const pad = (n) => String(n).padStart(2, "0");
      const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
      const shown = (x) => { if (!x || !c.tz) return String(x ?? "").replace(/(\.\d{3})\d+$/, "$1"); const d = new Date(String(x)); return isNaN(d) ? "" : local(d) + (d.getMilliseconds() ? "." + String(d.getMilliseconds()).padStart(3, "0") : ""); };
      const sent = (x) => {
        if (!x || !c.tz) return x;
        const d = new Date(x), off = -d.getTimezoneOffset(), a = Math.abs(off);
        return isNaN(d) ? "" : `${local(d)}${off < 0 ? "-" : "+"}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
      };
      const inp = v.appendChild(h("input", "", { type, id, value: shown(c.value) }));
      // (the widget's step: days for a date, seconds for a time, to the millisecond; a date and time to the second)
      if (c.step !== undefined && c.step !== "" && Number(c.step) > 0) inp.step = String(Number(c.step));
      else if (type !== "date") inp.step = "1";
      if (c.min) inp.min = shown(c.min);
      if (c.max) inp.max = shown(c.max);
      it.values[c.name] = c.value ?? "";
      inp.onchange = () => set(sent(inp.value));
      it.setters[c.name] = (x) => { inp.value = shown(x); it.values[c.name] = x ?? ""; };
    } else if (c.kind === "upload") {
      // (files chosen here are read and sent to the kernel, at most 10 MB together; none is sent to any server)
      const inp = h("input", "", { type: "file", id, multiple: !!c.multiple, accept: String(c.accept ?? "") });
      inp.hidden = true;
      const b = v.appendChild(h("button", "upload", { textContent: `${c.text || "Upload"} (${+c.count || 0})` }));
      v.appendChild(inp);
      const note = v.appendChild(h("span", "note"));
      b.onclick = () => inp.click();
      const b64 = (buf) => { const u = new Uint8Array(buf); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
      inp.onchange = async () => {
        const files = [...inp.files];
        const total = files.reduce((n, f) => n + f.size, 0);
        if (total > 10 * 1024 * 1024) { note.textContent = "At most 10 MB of files together"; inp.value = ""; return; }
        note.textContent = "";
        const value = [];
        for (const f of files) value.push({ name: f.name, type: f.type, size: f.size, last_modified: f.lastModified, content: b64(await f.arrayBuffer()) });
        b.textContent = `${c.text || "Upload"} (${value.length})`;
        inp.value = "";
        set(value);
      };
      it.setters[c.name] = (x) => { it.values[c.name] = x; };
    } else if (c.kind === "tags") {
      // (TagsInput and its kinds: the tags, each removed with its ×, added by typing one and Enter)
      const box = v.appendChild(h("div", "tags"));
      box.setAttribute("role", "group");
      box.setAttribute("aria-label", c.label);
      const allowed = Array.isArray(c.allowed) ? c.allowed.map(String) : [];
      let tags = Array.isArray(c.value) ? [...c.value] : [];
      // (colors chosen with the picker, unless only some are allowed: then typed, those suggested)
      const picker = c.type === "color" && !allowed.length;
      const inp = h("input", "", { type: picker ? "color" : "text", id, placeholder: picker ? "" : "add…", spellcheck: false });
      const addBtn = picker ? h("button", "play", { textContent: "+" }) : null;
      if (addBtn) addBtn.setAttribute("aria-label", `Add to ${c.label}`);
      if (allowed.length) {
        const list = h("datalist", "", { id: id + "l" });
        for (const t of allowed) list.appendChild(h("option", "", { value: t }));
        v.appendChild(list);
        inp.setAttribute("list", id + "l");
      }
      const draw = () => {
        box.replaceChildren();
        tags.forEach((t, i) => {
          const chip = box.appendChild(h("span", "tag"));
          if (c.type === "color" && /^#[0-9a-fA-F]{3,8}$|^[a-zA-Z]{3,20}$/.test(String(t))) chip.appendChild(h("span", "swatch")).style.background = String(t);
          chip.append(String(t));
          const x = chip.appendChild(h("button", "", { textContent: "×" }));
          x.setAttribute("aria-label", `Remove ${t}`);
          x.onclick = () => { tags.splice(i, 1); draw(); set([...tags]); };
        });
        box.appendChild(inp);
        if (addBtn) box.appendChild(addBtn);
      };
      const add = () => {
        const raw = inp.value.trim();
        if (!raw) return;
        let t = raw;
        const num = c.type === "int" || c.type === "float";
        if (num) {
          t = Number(raw);
          if (!Number.isFinite(t) || (c.type === "int" && !Number.isInteger(t))) return;
          if ((c.min != null && t < +c.min) || (c.max != null && t > +c.max)) return;
        }
        if (allowed.length && !(num ? allowed.some((a) => Number(a) === t) : allowed.includes(String(raw)))) return;
        if (!c.dups && tags.some((u) => String(u) === String(t))) return;
        tags.push(t);
        if (!picker) inp.value = "";
        draw();
        inp.focus();
        set([...tags]);
      };
      inp.onkeydown = (e) => { if (e.key === "Enter" || (e.key === "," && !picker)) { e.preventDefault(); add(); } else if (e.key === "Backspace" && !inp.value && tags.length) { tags.pop(); draw(); inp.focus(); set([...tags]); } };
      if (addBtn) addBtn.onclick = add;
      draw();
      it.setters[c.name] = (x) => { tags = Array.isArray(x) ? [...x] : []; draw(); it.values[c.name] = [...tags]; };
    } else if (c.kind === "checkbox") {
      const box = v.appendChild(h("input", "", { type: "checkbox", id, checked: !!c.value }));
      box.onchange = () => set(box.checked);
      it.setters[c.name] = (x) => { box.checked = !!x; it.values[c.name] = !!x; };
    } else if (c.kind === "color") {
      // (the color as text, typed as hex or a CSS name, and its swatch, which opens Sagebrush's color picker
      // (web/color-picker.ts): the color follows a drag in it, as a slider's value does)
      const box = v.appendChild(h("span", "colorpick"));
      const txt = box.appendChild(h("input", "", { type: "text", id, spellcheck: false, autocomplete: "off" }));
      const swatch = box.appendChild(h("button", "swatch", { type: "button" }));
      swatch.setAttribute("aria-haspopup", "dialog");
      let cur = "", picker = null;
      const show = (x) => {
        cur = String(x ?? "");
        txt.value = cur;
        swatch.style.background = parseColor(cur) ? cur : "transparent";
        swatch.setAttribute("aria-label", `${c.label ? c.label + ": " : ""}${cur}. Choose a color`);
      };
      show(c.value);
      // (Sage's color_selector takes hex only (its spec says so): what is typed is sent as #rrggbb, and shown so)
      const pick = (x) => { const v = c.hex ? toHex(parseColor(x) ?? { r: 0, g: 0, b: 0 }) : x; show(v); set(v); };
      swatch.onclick = () => {
        if (picker && openPicker() === picker) { picker.close(); picker = null; return; }
        // (Esc puts back the color it opened with as it was written: "blue", not its hex)
        const opened = cur, openedHex = parseColor(opened) ? toHex(parseColor(opened)) : null;
        picker = openColorPicker({ anchor: swatch, value: cur, label: c.label, input: pick, close: (x, reverted) => { if (reverted && x === openedHex && cur !== opened) pick(opened); } });
      };
      txt.onchange = () => { const x = txt.value.trim(); if (!parseColor(x)) { txt.value = cur; return; } pick(x); };
      // (Python's correction of a value sent from the page redraws the whole control (updateInteract), which closes a
      // picker open for it: closePickerWithin; this setter is for a redraw in place)
      it.setters[c.name] = (x) => { show(x); it.values[c.name] = x; };
    } else {
      // (a text box: Text, a Textarea (rows), a Password, a Combobox (options suggested))
      const inp = v.appendChild(c.rows ? h("textarea", "", { id, value: c.value, rows: Math.max(1, Math.min(40, +c.rows)), spellcheck: false })
        : h("input", "", { type: c.password ? "password" : "text", id, value: c.value, spellcheck: false }));
      if (c.placeholder) inp.placeholder = String(c.placeholder);
      if (Array.isArray(c.options) && c.options.length) {
        const list = v.appendChild(h("datalist", "", { id: id + "l" }));
        for (const o of c.options) list.appendChild(h("option", "", { value: String(o) }));
        inp.setAttribute("list", id + "l");
      }
      if (c.password) inp.autocomplete = "off";
      // (Combobox's ensure_option: text that isn't one of the options is not taken; the box shows the value again)
      let kept = String(c.value ?? "");
      inp.onchange = () => {
        if (c.ensure && Array.isArray(c.options) && !c.options.map(String).includes(inp.value)) { inp.value = kept; return; }
        kept = inp.value;
        set(inp.value);
      };
      it.setters[c.name] = (x) => { inp.value = x; kept = String(x); it.values[c.name] = String(x); };
    }
  }
  // One trailing move per fallback interpreter. Only consecutive changes to the same
  // control can replace it, even when several controls share an interact.
  // Clicks and multi-control changes have no coalescing key.
  const lastMoves = new WeakMap();
  function flushMove(last) {
    if (!last?.pending) return;
    const { it, pending } = last;
    if (it.gen === generation() && interacts.get(it.el.dataset.key) === it) it.enqueue(pending);
    else it.edits.delete(last.name);
  }
  // The values sent, with which options each choice was made among (its control's `rev`): Python drops a choice made
  // among options it has replaced meanwhile (lib/_interact.py _update).
  function withRevs(it, values) {
    const revs = Object.keys(values).filter((n) => Number.isInteger(it.ctls[n]?.sbSpec?.rev)).map((n) => [n, it.ctls[n].sbSpec.rev]);
    return revs.length ? { ...values, $rev: Object.fromEntries(revs) } : values;
  }
  // `clicked`: the values of a click of Run Interact that waited for the run before it
  function changed(it, names = [], click = false, clicked = null) {
    // (one forgotten (its notebook replaced, the page destroyed, its output replaced) sends nothing more: a change
    // queued while it ran, an upload read after)
    if (interacts.get(it.el?.dataset.key) !== it) {
      it.dirty = false;
      it.clicks = null;
      for (const w of it.waiters.splice(0)) w(); // (a setInteract waiting on it settles)
      return;
    }
    if (!kernel || it.gen !== generation()) {
      it.out.replaceChildren();
      appendText(it.out, "The interpreter restarted: run this cell again.\n", true);
      it.clicks = null;
      for (const w of it.waiters.splice(0)) w();
      return;
    }
    // Keep the previous output while editing a manual interact. A click
    // submits all its values together, even on a page sending partial edits.
    if (it.manual && names.length) {
      if (!names.includes(it.manual)) {
        if (!it.busy) for (const w of it.waiters.splice(0)) w();
        return;
      }
      names = Object.keys(it.values);
      click = true; // (each click is a run of its own: never merged with the next)
    }
    const fb = fallbackOf(kernel);
    let move;
    if (fb?.owns(it.iid)) {
      // Only send this edit. A queued form would replay siblings that Python
      // changed in the meantime (a link, or a button resetting a slider).
      const name = !click && names.length === 1 ? names[0] : null;
      const values = withRevs(it, Object.fromEntries(names.map(n => [n, it.values[n]])));
      const edit = { names }; // local identity for redraws, never sent to the frame
      it.edits ??= new Map();
      for (const n of names) it.edits.set(n, edit);
      move = { values, edit };
      const last = lastMoves.get(fb);
      if (name != null && last?.it === it && last.name === name) {
        last.pending = { values: structuredClone(values), edit };
        return;
      }
      flushMove(last);
      lastMoves.set(fb, { it, name });
      if (it.busy) return it.enqueue(move);
    } else {
      // (what was changed here since the values Python has: a redraw it sends before it has these keeps them)
      it.newer ??= new Set();
      for (const n of names) it.newer.add(n);
    }
    if (!move && it.busy) {
      // (a click of Run Interact is never superseded: it waits, with the values as they are now)
      if (it.manual && click) { (it.clicks ??= []).push(withRevs(it, { ...it.values })); return; }
      it.dirty = true;
      // (a rerun already showing its output is superseded: interrupted, what it still prints dropped, and the
      // latest values run when it has stopped; only where a Stop keeps the interpreter and stops nothing else)
      if (it.streaming && !it.superseded && kernel.pending?.size === 1 && (kernel.interruptFlag || kernel.worker?.interrupt)) {
        it.superseded = true;
        it.buffer = document.createElement("div");
        it.buffer.sbBufferOf = it;
        kernel.interrupt(STOP_MESSAGE);
      }
      return;
    }
    // A flushed move joins the kernel queue immediately. Callbacks on this
    // interact share a sink, each taking over its buffer and timer in turn.
    let own, queued = 0;
    const begin = () => {
      it.busy = true;
      it.buffer = document.createElement("div");
      it.buffer.sbBufferOf = it;
      // (the cell showing it, unless the cell itself is being run)
      const cell = it.out.closest(".cell")?.cell;
      own = cell && !cell.el.classList.contains("queued") && !cell.el.classList.contains("running") ? cell : null;
      if (own) {
        it.cell = own;
        own.interactRun = it;
        own.el.classList.add("queued");
        runBegan(own);
        armStop(own);
      }
    };
    begin();
    let swap = 0;
    const ours = () => own && own.interactRun === it;
    // (the run is over: the cell shows its time, or nothing if it didn't finish)
    const end = (ms) => {
      clearTimeout(swap);
      if (!ours()) return;
      releaseInteract(own);
      settle(own);
      own.time.title = "";
      own.time.textContent = ms == null ? "" : `${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms`;
    };
    const finish = (stopped = false) => {
      it.busy = false;
      it.streaming = false;
      const last = fb && lastMoves.get(fb);
      if (last?.it === it && (stopped || !queued)) {
        lastMoves.delete(fb);
        if (!stopped) flushMove(last);
        else if (last.pending) it.edits.delete(last.name);
      }
      if (queued) {
        queued--;
        begin();
        return sink.start();
      }
      it.enqueue = null;
      if (it.dirty) { it.dirty = false; return changed(it); }
      const next = it.clicks?.shift();
      if (next) return changed(it, [], true, next);
      for (const w of it.waiters.splice(0)) w();
    };
    // (where its output goes now: the buffer until it is shown, then the interact's own output)
    const box = () => it.buffer ?? it.out;
    const ik = kernel;
    const sink = {
      start() {
        const t0 = performance.now();
        if (ours()) {
          own.el.classList.replace("queued", "running");
          const tick = () => { own.time.textContent = `running… ${((performance.now() - t0) / 1000).toFixed(1)} s`; };
          tick();
          it.timer = setInterval(tick, 250);
        }
        swap = setTimeout(() => {
          if (!it.buffer || it.superseded) return;
          if (ours()) keepResult(own); // (what it has so far shows from here on)
          forgetInteracts(it.out);
          it.out.replaceChildren(...it.buffer.childNodes);
          it.buffer = null;
          it.streaming = true;
        }, INTERACT_SWAP_MS);
      },
      out: (text, isErr) => appendText(box(), text, isErr),
      display: (b, md) => appendDisplay(box(), b, md, false, !!ik?.remote),
      interact: (spec) => renderInteract(box(), spec, !!ik?.remote, ik),
      clear: () => { forgetInteracts(box()); box().replaceChildren(); },
      input: (prompt, reply) => askInput(box(), prompt, reply),
      done(ms, info) {
        if (it.superseded) {
          it.superseded = false;
          it.buffer = null;
          end(null);
          return finish();
        }
        if (it.buffer) { forgetInteracts(it.out); it.out.replaceChildren(...it.buffer.childNodes); }
        it.buffer = null;
        end(ms);
        // (a Stop: the changes made while it ran are dropped with it)
        if (info?.interrupted) { it.dirty = false; it.clicks = it.newer = null; }
        // widgets are inputs: the cells reading the ones that changed rerun (not the cell showing them)
        if (info?.names?.length && reactive() && kernel.reactive) {
          const owner = it.out.closest(".cell")?.cell;
          kernel.reactive.namesChanged(info.names, owner ? [owner.id] : []);
        }
        finish(info?.interrupted);
      },
      stopped(message) { end(null); it.buffer = null; it.superseded = false; appendText(it.out, message, true); it.dirty = false; it.clicks = it.newer = it.sent = null; finish(true); },
    };
    if (move) {
      const send = ({ values, edit }, start) => {
        const clear = () => {
          for (const n of edit.names) if (it.edits.get(n) === edit) it.edits.delete(n);
        };
        ik.interact(it.iid, values, { ...sink, start, edit,
          done(ms, info) { clear(); sink.done(ms, info); },
          stopped(message) { clear(); sink.stopped(message); },
        });
      };
      it.enqueue = (next) => { queued++; send(next, undefined); };
      return send(move, sink.start);
    }
    it.sent = it.newer;
    it.newer = null;
    ik.interact(it.iid, clicked ?? withRevs(it, it.values), { ...sink, start() { it.sent = null; sink.start(); } }, { figures: figures(), ...(it.unkept ? { unkept: { ...it.unkept } } : {}) });
  }

  // ---------------------------------------------------------- running cells
  // (the whole cell's height, not its output's: an empty output and an empty time line take no room at all)
  function holdHeight(cell) {
    // (its exact height, fractions of a pixel too: offsetHeight rounds, and the page below moved by the remainder)
    const h = cell.el.getBoundingClientRect().height;
    if (h > 0) cell.el.style.minHeight = `${h}px`;
  }
  // (the count a cell is saved with: a queued cell's ([*]) is the one it had, its outputs still that run's until its own
  //  run starts and clears them (execCell, the scheduler's queued status), as Jupyter keeps a queued cell's count)
  const countText = (c) => (c.n.textContent === "[*]" && c.nBefore !== undefined ? c.nBefore : c.n.textContent);
  function settle(cell) {
    cell.el.style.minHeight = "";
    clearInterval(cell.timer);
    disarmStop(cell);
    const ran = underRun(cell);
    cell.el.classList.remove("queued", "running");
    runOver(cell);
    cell.kept = cell.wasOf = null;
    // (its result: saved soon, also while others still run, though not once for each of many quick ones, nor later than
    //  what is typed waits for)
    if (ran && cell.el.isConnected && !loading && !(timer > 0)) arm(underWayHere() ? RESULTS_WAIT : 500);
    // (an input() field still waiting: its run ended, by a Stop or a restart)
    for (const row of cell.out.querySelectorAll(".stdin")) row.remove();
  }
  // A run that takes a cell's result off the page keeps it (outputs, count, metadata) until it ends: a save made meanwhile
  // has that for the cell (snapshot), so a crash loses no result, and none is stored half done as if it were whole.
  // `take`: the output's nodes themselves, moved out of the cell, read only if a save comes (a slider's reruns are many)
  const underRun = (c) => c.el.classList.contains("queued") || c.el.classList.contains("running");
  const underWayHere = () => !!cellsEl.querySelector(".cell.queued, .cell.running");
  function keepResult(c, take = false) {
    if (c.type !== "code" || (c.kept && underRun(c))) return;
    const n = countOfCell(c), kept = c.kept = { n: n?.toString() ?? null, metadata: c.metadata, after: c.metadata };
    if (!take || !savesOutput(c)) { kept.outputs = cellOutputs(c); return; }
    const box = document.createElement("div");
    box.sbLoaded = c.out.sbLoaded;
    box.append(...c.out.childNodes);
    kept.read = () => saveOutputs(box, n);
  }
  function keptOutputs(kept) {
    if (kept.read) { kept.outputs = kept.read(); kept.read = null; }
    return kept.outputs;
  }
  // (`after`: its metadata once the run cleared its marks; another by now was changed since: that, with the marks it had)
  function keptMetadata(c) {
    const { metadata, after } = c.kept;
    if (c.metadata === after) return metadata;
    const m = { metadata: c.metadata };
    setHostOutputs(m, metadata?.sagebrush?.hostOutputs === true);
    setFailed(m, metadata?.sagebrush?.failed === true);
    return m.metadata;
  }
  function keptResult(c) {
    // (its parts in resultOf's order: the document's text says whether anything changed)
    const outputs = keptOutputs(c.kept).map((o) => (c.position != null && o.output_type === "execute_result" ? { ...o, execution_count: c.position } : { ...o }));
    return { code: c.ta.value, outputs, n: c.position != null ? String(c.position) : c.kept.n };
  }
  // A cell the scheduler queued that never started (the page left the reactive notebook, into R): its marks go and
  // its count is as before, so it runs as any cell does when a person runs it. Not a cell a run of is on its way
  // (a person ran it meanwhile): its queued mark and Stop are that run's.
  function unqueue(cell) {
    if (!cell.el.classList.contains("queued") || cell.el.classList.contains("running") || cell.execs > 0) return;
    settle(cell);
    if (cell.classicPrompt === "[*]") setPrompt(cell, cell.nBefore ?? "[ ]");
  }
  // A code cell's last run time, kept in the document (for the estimates of
  // stale cells, and the time limit's choices, after a reload): two
  // significant digits, changed only when it changes noticeably (a rerun
  // taking about as long leaves the document as it was). `cell.timed`: the
  // code it is of. A cell edited since is saved without it where the page asks
  // for that (opts.timesOfCode: a notebook that is a file, web/agents/place-notebook.ts),
  // so the file says whether the code in it was run.
  const timeOf = (cell) => (opts.timesOfCode && cell.timed !== cell.ta.value ? null : cell.ms ?? null);
  function rememberTime(cell, ms) {
    const r = ms < 10 ? Math.round(ms) : Number(ms.toPrecision(2));
    if (cell.ms == null || Math.abs(r - cell.ms) > Math.max(50, cell.ms / 4)) cell.ms = r;
  }
  // (the scheduler learns the times kept in the document, where it has none)
  function seedTimes() {
    const r = kernel?.reactive;
    if (r) for (const c of cells()) if (c.type === "code" && c.ms != null && !r.times.has(c.id)) r.times.set(c.id, c.ms);
  }
  // ---- a Run's upstream (the reactive notebook): the cells it needs run first, said, and asked about when slow
  // (cells this interpreter never ran whose text the scheduler doesn't have yet: typed, not run)
  function pendingCells(except) {
    const r = kernel?.reactive;
    return cells().filter((c) => c !== except && c.type === "code" && !kernel?.ran?.has(c.id) && c.version.text.trim() !== "" && r?.submitted(c.id) !== c.version.text).map((c) => c.id);
  }
  // (cells this interpreter ran and that were edited since: a Run runs them first, as it does the never-run ones)
  function editedCells(except) {
    const r = kernel?.reactive;
    return cells().filter((c) => c !== except && c.type === "code" && kernel?.ran?.has(c.id) && r?.submitted(c.id) !== undefined && r.submitted(c.id) !== c.version.text).map((c) => c.id);
  }
  // (after a Run: one line under the cell while a cell it needs stays unrun, whatever the reason, and a button that
  //  runs them, then this one; gone once none is.  A remote kernel's Run runs only the cell: the line, no button.
  //  `shown`: only update a line already there)
  async function saySkipped(cell, shown = false) {
    const r = kernel?.reactive;
    if (!r || opts.readOnly || !reactive() || (shown && !cell.el.querySelector(".upstream.skipped"))) return;
    const need = await r.plan([cell.id], [...pendingCells(cell), ...editedCells(cell)]);
    cell.el.querySelector(".upstream.skipped")?.remove();
    if (!need.length || !cell.el.isConnected) return;
    const n = need.length, total = need.reduce((a, id) => a + (r.times.get(id) ?? 0), 0);
    const last = !total ? "" : n === 1 ? ` (took ${secs(total)} last time)` : ` (${secs(total)} in all last time)`;
    const bar = h("div", "upstream fixes skipped", { textContent: `Ran without re-running ${n} earlier cell${n === 1 ? "" : "s"} it needs${last}.` });
    if (!remoteRuns()) {
      bar.append(" ");
      const b = bar.appendChild(h("button", "", { textContent: `Run ${n === 1 ? "it" : "them"} too` }));
      b.onclick = () => { b.disabled = true; return run(cell, true, true); };
    }
    cell.out.before(bar);
  }
  let skippedSoon = false;
  function refreshSkipped() {
    if (skippedSoon) return;
    skippedSoon = true;
    setTimeout(() => { skippedSoon = false; for (const c of cells()) void saySkipped(c, true); });
  }
  // (one line over the cell while what it needs runs; null takes it away)
  function sayUpstream(cell, n) {
    cell.el.querySelector(".upstream:not(.skipped)")?.remove();
    if (n) cell.out.before(h("div", "upstream", { textContent: `Running ${n} cell${n === 1 ? "" : "s"} this needs…` }));
  }
  // (cells that last took over 10 s: asked once first, in the cell; resolves to whether to run)
  const UPSTREAM_SLOW_MS = 10000;
  function askUpstream(cell, n, slow) {
    return new Promise((resolve) => {
      cell.el.querySelector(".upstream")?.remove();
      const total = slow.reduce((a, b) => a + b, 0);
      const it = n === 1 ? "it" : "them";
      const text = slow.length === 1 ? `This needs ${n} earlier cell${n === 1 ? "" : "s"}; ${n === 1 ? "it" : "one"} took ${secs(slow[0])}. Run ${it}?` : `This needs ${n} earlier cells; ${slow.length} of them took over 10 s, ${secs(total)} in all. Run them?`;
      const bar = h("div", "upstream fixes", { textContent: text + " " });
      const done = (go) => { bar.remove(); resolve(go); };
      bar.appendChild(h("button", "", { textContent: `Run ${it}`, onclick: () => done(true) }));
      bar.appendChild(h("button", "", { textContent: "Not now", onclick: () => done(false) }));
      cell.out.before(bar);
    });
  }
  // (the cells to run first; null when a slow one was asked about and declined; `ask` false: none asked)
  async function upstreamFirst(cell, pending, ask = true) {
    const r = kernel?.reactive;
    if (!r || opts.readOnly) return [];
    const session = r.session;
    const need = await r.plan([cell.id], pending);
    if (r !== kernel?.reactive || session !== r.session) return null;
    if (!need.length) return need;
    const slow = need.map((id) => r.times.get(id) ?? 0).filter((ms) => ms > UPSTREAM_SLOW_MS);
    if (ask && slow.length && !(await askUpstream(cell, need.length, slow))) return null;
    return need;
  }
  // (where the dependencies the analyzer sees miss one, exec, globals(), a star import: a NameError for a name another
  //  cell defines offers that cell's run, then this one's)
  async function definerOf(cell, name) {
    const order = cells().filter((c) => c.type === "code" && c.version.text.trim() !== "");
    const i = order.indexOf(cell), others = [...order.slice(0, i).reverse(), ...order.slice(i + 1)];
    const r = kernel?.reactive;
    const analysis = async (c) => { try { const a = await r?.host.analyze(c.version.text); return a && !a.error ? a : null; } catch { return null; } };
    const word = new RegExp(`(^|[^\\w])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^\\w]|$)`);
    const found = [];
    for (const c of others) found.push([c, await analysis(c)]);
    // (sure: the analysis says it defines the name; otherwise a cell that may: the name written where the analysis
    //  doesn't count it as a read, or a star import, exec, globals(), load or attach above)
    const sure = found.find(([, a]) => a?.defs.has(name));
    if (sure) return { cell: sure[0], sure: true };
    const may = found.find(([c, a]) => word.test(c.version.text) && !a?.refs.has(name))
      ?? found.slice(0, i).find(([c]) => /\bimport\s+\*|\bexec\s*\(|\bglobals\s*\(\s*\)|\bload\s*\(|\battach\s*\(/.test(c.version.text));
    return may ? { cell: may[0], sure: false } : null;
  }
  async function offerDefiner(cell) {
    if (opts.readOnly || cell.out.querySelector(".definer")) return;
    const m = /NameError: name '([^']+)' is not defined\s*$/.exec(cell.out.textContent);
    const name = m?.[1] && kernel?.reactive ? kernel.reactive.written(m[1]) : null;
    if (!name) return;
    const found = await definerOf(cell, name);
    if (!found || !cell.el.isConnected || !/NameError/.test(cell.out.textContent)) return;
    const d = found.cell, bar = cell.out.appendChild(h("div", "fixes definer"));
    const b = bar.appendChild(h("button", "", { title: `Run ${label(d.id)}, then try this cell again` }));
    b.append(found.sure ? "Run the cell that defines " : "Run a cell that may define ", h("code", "", { textContent: name }));
    b.onclick = async () => { b.disabled = true; await run(d, true); await run(cell, true); };
  }

  // (`gesture`: a person's Run, from its handler: their consent to run the cell as shown is captured)
  // (`too`: the cells it needs run first, none asked about)
  // (`seen`: what the person saw as they pressed it, when this is a Run they pressed earlier: seenNow)
  function run(cell, gesture = false, too = false, extra = null, seenThen = undefined) {
    if (cell.type === "markdown") return renderMd(cell);
    if (cell.type === "raw") return Promise.resolve(); // raw text is not run
    // (a Run the page knows its interpreter would refuse: no cell touched, its outputs kept; the page says why instead)
    if (opts.refuseRun?.(cell)) return Promise.resolve({ ok: false, ms: 0, stopped: true });
    if (heldWhy) return waitingRuns.some((w) => w.of.includes(cell)) ? Promise.resolve() : runLater([cell], () => run(cell, gesture, too, extra, seenThen));
    sayRun(cell, null);
    // On a remote kernel a Run can be in flight for a round trip or more before the cell even shows it queued.
    // A person's Run of a text whose Run is already requested and not yet settled (pending, queued or running)
    // is a double click: nothing more.  A Run of any other text is their new run: it is queued behind the ones
    // in flight, with their consent to the text as it is now.  (A local kernel keeps the rule below.)
    if (remoteRuns() && gesture && reactive()) {
      return requestRemoteRun(cell, () => engine().run([cell.id], consentFor([cell.id])))
        .then(async (report) => { if (report) await saySkipped(cell); return report; });
    }
    // (a cell showing an interact's rerun isn't being run: it can be)
    if (!cell.interactRun && (cell.el.classList.contains("queued") || cell.el.classList.contains("running"))) return Promise.resolve();
    // (an explicit run, synchronously, before anything is asked of the kernel: the page's moment to start a new
    // interpreter for a permission widened since this one started (confinement phase 2); never the reactive
    // scheduler's own reruns)
    if (gesture) opts.onExplicitRun?.([cell.id]);
    // the reactive notebook: the cell, its stale ancestors and the never-run or edited cells it needs (said, and asked about
    // when slow), its descendants (within the budget)
    if (reactive()) {
      // (a Run that waits behind an action begun in another language (in flight when the page switched): the cell
      // shows it queued meanwhile, so it isn't started twice)
      // (and what the actions before it say of the cell meanwhile doesn't clear that: showStatus, until its own action
      // queues it)
      const scheduler = engine(), session = scheduler.session;
      if (scheduler.busy && shownActionMode !== null && shownActionMode !== mode) { cell.waitingRun = true; cell.el.classList.add("queued"); armStop(cell); }
      // Planning itself waits behind earlier actions. A restart while waiting cancels this Run too.
      // (and it runs the texts the person sees now: `seen`)
      const pending = [...pendingCells(cell), ...editedCells(cell)], seen = seenThen ?? scheduler.seenNow();
      return upstreamFirst(cell, pending, !too).then((need) => need === null || scheduler !== kernel?.reactive || scheduler.session !== session ? undefined
        : scheduler.run([cell.id], { ...(gesture ? consentFor([cell.id, ...need]) : {}), pending, seen, first: (ids) => sayUpstream(cell, ids.length) })
          .then((report) => {
            // (its own action left it stale (held while it waited): said now)
            if (cell.waitingRun && report?.stale?.includes(cell.id)) { cell.waitingRun = false; showStatus(cell, { state: "stale", why: "ancestor" }); }
            for (const id of report?.failed ?? []) { const c = cellById(id); if (c) void offerDefiner(c); }
            return report;
          }))
        .finally(() => { sayUpstream(cell, null); if (cell.waitingRun) { cell.waitingRun = false; unqueue(cell); } })
        .then(async (report) => { if (report && !report.notRun?.includes(cell.id)) await saySkipped(cell); return report; });
    }
    if (remoteRuns()) { appendText(cell.out, REMOTE_NEEDS_REACTIVE, true); return Promise.resolve(); }
    return execCell(cell, cell.ta.value, [], null, extra);
  }
  // Run a cell's code (`forget`: global names to delete first); resolves to
  // {ok, ms, stopped} when it is done.
  // (`extra`: more for the kernel, a remote run's gate)
  // (`viaWave`: a remote kernel's wave sends it (remote-kernel.js executeWave): called with the code, the options
  // and the sink instead of the kernel's execute; the cell's old output is cleared only when its run starts, or
  // when it is told something, so that one the wave doesn't run keeps it, as one the scheduler doesn't run does)
  // (runK: the kernel this run is on, as the caller saw it: its outputs and the cell's mark follow it, not the page's
  //  kernel when they arrive)
  function execCell(cell, code, forget = [], scoped = null, extra = null, viaWave = null, runK = kernel, stillPlanned = null) {
    // (the document the run is for, by its id: a run that ends while another one is shown on this interpreter is kept
    //  for it, never given to the document shown)
    const docAtStart = meta.id ?? null, owner = shown;
    let cleared = false;
    // (an R cell whose run ended in R's error (stop(), a runtime error, a function not implemented yet; Sagebrush's R or
    // GNU R, reactive or not) is marked failed, as a cell with an error is, and kept so across a reopen: whoever checks
    // the notebook, a person or an agent, sees it (graph()'s "failed"); a warning isn't an error, nor is a Stop)
    const rRun = mode === "r" || mode === "gnur";
    const rFailed = (info) => rRun && !!info?.error && !info?.interrupted;
    let swapClear = 0;
    const clear = () => {
      if (cleared) return;
      clearTimeout(swapClear);
      cleared = true;
      // (the output's height held while the cell runs again: its new output, usually as tall, fills it in place, and
      // nothing below moves up and back down, as it did on every slider move; let go when the run ends: settle)
      holdHeight(cell);
      const had = underRun(cell) ? cell.kept : null;
      forgetInteracts(cell.out); // (which settles the cell if it shows an interact's rerun: what it kept is this run's to keep)
      if (had) cell.kept = had;
      else keepResult(cell, true);
      const kept = cell.kept;
      cell.out.textContent = "";
      cell.nBefore = undefined;
      const same = cell.metadata === kept?.after;
      setHostOutputs(cell, !!runK?.remote);
      setFailed(cell, false);
      if (kept && same) kept.after = cell.metadata;
      cell.time.textContent = "";
      cell.stoppedAfter = cell.notRun = null;
      freshen(cell);
      cell.errorRun = null;
      clearProblem(cell);
      cell.el.classList.remove("cancelled", "error", "edited");
    };
    // (a rerun a widget's move caused, of a cell showing output: its old output stays until the new one's first part
    //  arrives (or INTERACT_SWAP_MS, or the run's end), then is replaced in the same step: dragging a slider never
    //  flashes the cell empty between frames, as an interact's own area never does)
    const deferClear = !viaWave && !!runK?.reactive?.widgetDriven?.has(cell.id) && cell.out.childNodes.length > 0;
    // A board replay may spend seconds loading a new fallback runtime.
    // Keep the previous result until its first replacement, or a silent end.
    const replay = opts.keepFallbackOutput && isFallback();
    const keep = replay || deferClear;
    // (a Run all's run (stopGroup) keeps the cell's outputs and count until it starts (start clears them): one the
    // interpreter skips, after an earlier cell of the Run all failed, ends as it was, as a cell Jupyter's Run all
    // doesn't reach keeps its saved outputs and execution count)
    const grouped = typeof extra?.stopGroup === "string";
    // (the run prompt it had: a reactive cell shows its position instead, setPrompt)
    const before = cell.position == null ? cell.n.textContent : cell.classicPrompt, ranBefore = cell.ranText, timedBefore = cell.timed, markBefore = cell.ranMark;
    if (!viaWave && !grouped && !keep && !stillPlanned) clear();
    else if (grouped && before !== "[*]") cell.nBefore = before;
    // (the code its output will be from: outside the reactive notebook, an edit after it marks the cell edited)
    // Page-order scoping renames variables before execution. Match the registered
    // input that produced this code, even if the editor has changed since submission.
    const registered = scoped && runK.reactive?.registration(cell.id);
    const source = registered?.code === code ? registered.source : code;
    cell.ranText = cell.timed = source;
    cell.ranMark = null;
    // (a blank cell runs nothing and isn't counted, as in Jupyter: its output cleared, no execution count; not in the
    // reactive notebook or a remote wave, whose runs the engine plans)
    if (!code.trim() && !reactive() && !viaWave) {
      clear();
      cell.kept = null;
      setPrompt(cell, "[ ]");
      // (its output now none this interpreter computed: graph()'s "not run", as its prompt says)
      kernel?.ran?.delete(cell.id);
      kernel?.ended?.delete(cell.id);
      // (no run follows to let go of the held height: let go now)
      cell.el.style.minHeight = "";
      return Promise.resolve({ ok: true, ms: 0 });
    }
    if (!kernel) {
      clear();
      cell.kept = null;
      cell.el.style.minHeight = "";
      appendText(cell.out, "(no kernel: this notebook cannot run code)\n", true);
      return Promise.resolve({ ok: false, ms: 0, stopped: true });
    }
    // (an interact's rerun shown on the cell: the cell's own run shows instead)
    if (cell.interactRun) {
      releaseInteract(cell);
      cell.el.classList.remove("running");
    }
    // (the code the result it still has is from, till this run ends: another one meanwhile doesn't change that)
    cell.wasOf ??= markBefore || (ranBefore == null ? null : codeMark(ranBefore));
    cell.el.classList.add("queued");
    runBegan(cell);
    setPrompt(cell, "[*]");
    armStop(cell);
    let failed = false;
    let waited = 0, waitFrom = null;
    // (the language it runs in, as the page's was when it was sent: an R run's error marks its cell failed (done))
    const runMode = mode, executed = { code: source, mode, numbered: reactive(), token: Symbol() };
    const k = runK;
    // The interpreter can restart while the reactive seed is being computed.
    const scheduler = k.reactive, session = scheduler?.session;
    const send = viaWave ?? ((c, o, sink) => {
      if (session !== scheduler?.session) return sink.stopped("");
      // The file can change during cellSeed, after the scheduler queued this run.
      if (stillPlanned) {
        if (!stillPlanned()) return sink.skipped({ notRun: "wait" });
        if (!keep && !grouped) clear();
      }
      if (runMode === "gnur") o.doc = docAtStart ?? owner;
      return k.execute(c, o, sink);
    });
    // (a run of this cell is on its way: unqueue() leaves its marks and Stop alone until it ends)
    // (the cell object counted, not `cell` as done() may rebind it to the one a reopened notebook shows)
    const counted = cell, input = store?.inputJournal;
    // Only a started run owns the output. A queued Run all cell still shows the previous run.
    const replaceOutput = () => { clear(); counted.executing = executed; };
    let started = false, below;
    const begin = () => {
      started = true;
      // If the running assignment is deleted, its position will be gone at completion.
      if (runMode === "gnur" && !executed.numbered && owner === shown) {
        const all = cells(), i = all.indexOf(cell);
        if (i >= 0) below = new Set(all.slice(i + 1).map((c) => c.id));
      }
      (k.lastCellRun ??= new Map()).set(cell.id, executed.token);
      dropParked(k.parked?.get(cell.id));
      counted.ranHere = true;
      k.parked?.delete(cell.id);
    };
    counted.execs = (counted.execs || 0) + 1;
    const ended = () => {
      if (counted.executing === executed) counted.executing = null;
      counted.execs = Math.max(0, (counted.execs || 0) - 1);
    };
    // (the number its run will show, [N], for a syntax error of the cell said as IPython says it, Cell In[N]: the
    // kernel's count after the runs sent to it before this one, which end first; taken as it is sent. A reactive cell
    // shows its position, so its syntax error names that: Cell In[position])
    let sent = false;
    const countNow = () => { sent = true; k.cellsSent = (k.cellsSent || 0) + 1; return (k.execCount || 0) + k.cellsSent; };
    const unsent = () => { if (sent) { sent = false; k.cellsSent = Math.max(0, (k.cellsSent || 0) - 1); } };
    return cellSeed(cell).then((seed) => new Promise((resolve) => send(code, { mode: runMode, cell: cell.id, count: ((n) => cell.position ?? n)(countNow()), forget, mangle: reactive(), ...(reactive() ? { above: cellsAbove(cell) } : {}), figures: figures(), ...(seed ? { seed } : {}), ...(scoped ? { scoped } : {}), ...(extra ?? {}) }, {
      start() {
        begin();
        if (!keep && !grouped) keepResult(cell); // (asked for again while an earlier run of it was under way: that one's result)
        if (deferClear && !replay) swapClear = setTimeout(replaceOutput, INTERACT_SWAP_MS);
        else if (!keep) replaceOutput();
        cell.el.classList.replace("queued", "running");
        const t0 = (cell.t0 = performance.now());
        cell.timer = setInterval(() => {
          if (waitFrom === null) cell.time.textContent = `running… ${((performance.now() - t0 - waited) / 1000).toFixed(1)} s`;
        }, 250);
      },
      // (while input() waits for a person, the timer stops and says so; the
      // wait isn't the cell's time, shown or remembered for the estimates)
      ...areaSink(cell.out, (on) => {
        if (on && waitFrom === null) {
          waitFrom = performance.now();
          cell.time.textContent = "waiting for input";
        } else if (!on && waitFrom !== null) {
          waited += performance.now() - waitFrom;
          waitFrom = null;
        }
      }, k, keep ? replaceOutput : null),
      out(text, isErr, kind) { if (keep) replaceOutput(); failed ||= isErr; appendText(cell.out, text, isErr, kind); },
      done(ms, info) {
        unsent();
        // Some kernels report a startup error without a start event.
        if (!started) begin();
        if (keep) clear();
        if (waitFrom !== null) waited += performance.now() - waitFrom;
        input?.run(cell, failed || info?.error, { mode: runMode, source: code, typed: source });
        ms = Math.max(0, ms - waited);
        settle(cell);
        // The interpreter ran the submitted code even if its output is no longer eligible.
        if (runMode === "gnur" && !executed.numbered) invalidateBelow(k, owner, docAtStart, cell.id, below);
        if (!currentRun(k, cell.id, executed)) {
          k.execCount++;
          return resolve({ ok: false, ms, stopped: true });
        }
        if (owner === shown && cell.el.isConnected && !sameInput(cell.ta.value, mode, executed)) {
          k.execCount++;
          // The live transcript still tells the person what ran (including a queued
          // Run all or a Python exception). It is never a result of the edited input.
          cell.excluded = true;
          clearTiming(cell);
          setPrompt(cell, "[ ]");
          markStale(cell);
          cell.time.title = "The code or language changed during this run. This output will not be saved.";
          forgetRun(k, cell.id);
          return resolve({ ok: false, ms, stopped: true });
        }
        // (the notebook was switched away from while this ran: its output went to
        // the cell as it was then; if the notebook is shown, the cell shown now
        // gets it; if it isn't, the output is kept with its interpreter and put in
        // the cell when the notebook is shown again (load), so a run that outlives
        // the time away ends as it ended, not lost; a cell gone meanwhile from the
        // notebook shown: its run counts as stopped)
        // (another document shown on this same interpreter (a switch half done: the notebook's interpreter bound again
        // before its document is loaded): the run is kept for its own document as when the notebook is away, never put
        // in the shown document's cell of that id; and it counts as stopped, so a Run all goes no further in the
        // document shown. A document reloaded (the same id) is not another one: a cell deleted there counts as stopped)
        // File > New detaches the store and switches interpreters before replacing the old cells.
        // A cell still connected in that gap has no store left to observe its output.
        if (!cell.el.isConnected || owner !== shown) {
          const elsewhere = kernel === k && docAtStart !== null && (meta.id ?? null) !== docAtStart;
          const left = owner.left && withLateResult(owner, owner.left.doc);
          const away = kernel !== k || elsewhere || (left && !store);
          const live = away ? null : cellById(cell.id);
          const before = left?.cells.find((c) => c.id === cell.id && cellType(c) === "code");
          // An edit before departure is already in the snapshot. It cannot identify what ran.
          if ((left && (!before || !sameInput(before.code, left.mode, executed))) ||
              (live && !acceptsRun(live, executed, before))) {
            k.execCount++;
            if (!live?.execs) forgetRun(k, cell.id);
            return resolve({ ok: false, ms, stopped: true });
          }
          const persist = rRun && left?.id === docAtStart;
          if (away || persist) {
            const n = ++k.execCount;
            k.ran?.add(cell.id);
            k.ended?.set(cell.id, ending(info));
            (k.parked ??= new Map()).set(cell.id, { nodes: [...cell.out.childNodes], n, ms, executed, end: ending(info), before: persist ? undefined : before, failed: rFailed(info), interrupted: !!info?.interrupted, doc: docAtStart, host: !!k?.remote });
            // R also saves while away. Use the same checked write if the editor already reopened.
            if (persist) saveParked(owner, cell, k.parked.get(cell.id), k);
            return resolve({ ok: !info?.error, ms, ...(info?.interrupted ? { stopped: true, interrupted: true } : {}), ...(elsewhere ? { stopped: true } : {}), ...(info?.files ? { files: info.files } : {}), ...(typeof info?.shown === "boolean" ? { shown: info.shown } : {}) });
          }
          // (a cell deleted while it ran: its run still counts, as a Jupyter kernel's does and as TimeTravel's replay of
          // it does, so the runs sent after it show the numbers they were sent with, a syntax error's Cell In[N])
          if (!live) {
            k.execCount = (k.execCount || 0) + 1;
            return resolve({ ok: false, ms, stopped: true });
          }
          forgetInteracts(live.out);
          live.out.replaceChildren(...cell.out.childNodes);
          adoptInteracts(live.out);
          setHostOutputs(live, !!k?.remote); // (the outputs moved here are the run's: its kernel's mark with them)
          settle(live);
          freshen(live);
          live.el.classList.remove("cancelled", "error");
          cell = live;
        }
        setPrompt(cell, `[${kernel ? ++kernel.execCount : ++execCount}]`);
        kernel?.ran?.add(cell.id);
        kernel?.ended?.set(cell.id, ending(info));
        if (reactive()) refreshSkipped();
        if (!info?.interrupted) rememberTime(cell, ms);
        cell.timed = source;
        cell.time.textContent = `${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms`;
        if (rFailed(info)) setFailed(cell, true);
        // (a fallback runtime says how the run ended: its stderr is also R's messages and Python's warnings, not errors)
        announce(`Cell ${cell.position ?? index(cell) + 1} ${(isFallback() ? info?.error : failed || info?.error) ? "raised an error" : "finished"}`);
        resolve({ ok: !info?.error, ms, ...(info?.interrupted ? { stopped: true, interrupted: true } : {}), ...(info?.files ? { files: info.files } : {}), ...(typeof info?.shown === "boolean" ? { shown: info.shown } : {}) });
      },
      stopped(message, title = STOPPED_TITLE) {
        unsent();
        if (deferClear && !replay) clear();
        // (a running cell whose interpreter was ended, Stop's last resort:
        // how long it ran, and why it stopped, rather than no time at all)
        // (less any wait for a person at input(), as for a finished run)
        if (waitFrom !== null) waited += performance.now() - waitFrom;
        waitFrom = null;
        const ran = cell.el.classList.contains("running") && cell.t0 != null ? Math.max(0, performance.now() - cell.t0 - waited) : null;
        if (message) clear();
        settle(cell);
        setPrompt(cell, "[ ]");
        if (ran != null) input?.run(cell, failed, { mode: runMode, source: code, typed: source });
        cell.stoppedAfter = ran;
        cell.stoppedTitle = title;
        cell.time.textContent = ran != null ? stoppedText(ran) : "";
        if (ran != null) cell.time.title = cell.stoppedTitle;
        if (message) appendText(cell.out, message, true);
        resolve({ ok: false, ms: 0, stopped: true });
      },
      skipped(info) {
        unsent();
        // (a deferred clear (a widget's rerun) that never started: the old output goes now, as without one, never left
        //  under a [ ] as if this run had made it)
        if (deferClear && !grouped && !replay) clear();
        settle(cell);
        if ((grouped || stillPlanned) && !cleared) {
          setPrompt(cell, before === "[*]" ? cell.nBefore ?? "[ ]" : before);
          cell.ranText = ranBefore;
          cell.ranMark = markBefore;
          cell.timed = timedBefore;
          // (GNU R: a cell above it ran again, so its output may be out of date: stale, as done says of the cells below)
          if (runMode === "gnur" && cell.el.isConnected) {
            markStale(cell);
            kernel?.ran?.delete(cell.id);
          }
        } else setPrompt(cell, "[ ]");
        // (not sent at all: a remote run that wasn't approved, or changed; the scheduler marks it stale)
        if (info?.notRun) {
          if (info.note) {
            clear();
            appendText(cell.out, info.note, true);
          }
          return resolve({ ok: false, ms: 0, notRun: info.notRun, ...(info.note ? { note: info.note } : {}) });
        }
        resolve({ ok: false, ms: 0, stopped: true });
      },
    }))).finally(ended);
  }
  // Classic GNU R has no def/use analysis. Invalidate the cells below the run in
  // its own notebook, including when only the departure snapshot is available.
  function invalidateBelow(k, owner, doc, id, below) {
    const visible = kernel === k && (owner === shown || (doc !== null && doc === meta.id));
    const all = visible ? cells() : owner.left?.doc.cells ?? owner.synced?.doc.cells ?? [];
    const i = all.findIndex((c) => c.id === id);
    for (const c of i < 0 ? all.filter((c) => below?.has(c.id)) : all.slice(i + 1)) {
      if (visible && (c.el.classList.contains("running") || c.el.classList.contains("queued"))) continue;
      k.ran?.delete(c.id);
      if (!visible || c.el.classList.contains("stale")) continue;
      markStale(c);
      if (c.el.classList.contains("stale") && c.stoppedAfter == null) c.time.title = "R has no dependency analysis yet: a cell above ran again, so this output may be out of date. Run it to update it";
    }
  }
  // (a reactive cell's `above`: the keys of the code cells above it, nearest first, as the worker keys each cell's
  // shown value; _, __ and ___ in it are the values shown by the nearest of them that showed one)
  function cellsAbove(cell) {
    const code = cells().filter((c) => c.type === "code");
    const i = code.findIndex((c) => c.id === cell.id);
    return i < 0 ? [] : code.slice(0, i).reverse().map((c) => String(c.id).replace(/[^A-Za-z0-9]/g, ""));
  }
  // The reactive notebook's per-cell seed: SHA-256 of the notebook's seed (made
  // once, kept in the document) and the cell's id, so a cell draws the same
  // random numbers however often and in whatever order it runs, and verify()
  // recomputes them exactly.  (Python's random, numpy.random, Sage's: not os.urandom.)
  async function cellSeed(cell) {
    if (!reactive() || !crypto.subtle) return null;
    needSeed();
    const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${meta.seed}:${cell.id}`));
    return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  // (the kernel runs them in order; the reactive notebook in graph order)
  // (`gesture`: a person's Run all: their consent to every code cell as shown)
  // (refused: nothing ran, so no report, as a page reading one (a version's recompute) expects)
  // (an R notebook's Run all stops at the first cell that fails, as Jupyter's does: its runs are queued together, as
  // any notebook's are, as one group (stopGroup), and the interpreter skips the group's runs after a failed one)
  let runAllGroups = 0;
  // (GNU R, the fallback runtime, too: its kernel sends a group's runs one after another and skips them after a failed
  // one, fallback-kernel.js. In the reactive notebook the scheduler stops below a failed R cell)
  // (a blank cell, which runs nothing and is cleared (execCell), is cleared only once the group's cells before it have
  // all succeeded: one after a failed cell keeps its outputs and count, as the cells Run all doesn't reach do)
  const runAll = (gesture = false, seen = undefined) => opts.refuseRun?.(null) ? Promise.resolve(null) : heldWhy ? runLater(cells().filter((c) => c.type === "code"), () => runAll(gesture, seen)) : (gesture && opts.onExplicitRun?.(), reactive() ? engine().runAll({ ...(gesture ? consentFor(cells().filter((c) => c.type === "code").map((c) => c.id)) : {}), stopAtFailure: true, ...(seen ? { seen } : {}) }) : seen ? runSeen(cells().filter((c) => c.type === "code"), seen, [...seen.keys()]) : runEach(mode === "r" || mode === "gnur" ? { stopGroup: `all${++runAllGroups}` } : null));
  /** What the person sees now, for a Run that starts later: its `seen` (run, runAll, runCells). */
  const seenNow = () => new Map(cells().filter((c) => c.type === "code").map((c) => [c.id, { code: c.version.text, version: c.version }]));
  // Cells whose Run was pressed earlier, in a notebook that isn't reactive: what each needs isn't known here, so none runs
  // from the first one on whose text another program wrote since, or that it took away.  (`asked`: the ids of all that
  // the Run was for)
  const NOT_RUN = "not run: changed in the file after you pressed Run";
  /** For a Run pressed earlier (`seen`, in the language `was`) that hasn't begun: what was edited, added or deleted here
   *  since is as what another program wrote or took away. It isn't run, nor what needs it. */
  const leaveEdited = (seen, was = mode) => {
    const leave = (c) => { fromElsewhere.add(c.version); editedSince.add(c.version); sinceHere = true; };
    for (const c of cells()) {
      if (c.type !== "code" || (fromElsewhere.has(c.version) && seen.get(c.id)?.version !== c.version)) continue;
      if (was !== mode) c.version = Object.freeze({ text: c.version.text });
      else if (c.version.text === seen.get(c.id)?.code) continue;
      leave(c);
    }
    for (const id of seen.keys()) if (cellById(id)?.type !== "code" && !goneThere.has(id)) { goneThere.add(id); sinceHere = true; }
  };
  const runSeen = (which, seen, asked = which.map((c) => c.id)) => {
    const order = [...seen.keys()], gone = order.findIndex((id) => asked.includes(id) && goneThere.has(id) && cellById(id)?.type !== "code");
    const written = (c) => fromElsewhere.has(c.version) && seen.get(c.id)?.version !== c.version;
    const theirs = which.findIndex((c) => written(c) || (gone >= 0 && order.indexOf(c.id) > gone));
    if (theirs >= 0) for (const [k, c] of which.slice(theirs).entries()) showStatus(c, { state: "stale", why: "changed", note: k || !written(c) ? "not run: a cell above it changed in the file after you pressed Run" : NOT_RUN });
    return Promise.all((theirs < 0 ? which : which.slice(0, theirs)).map((c) => run(c)));
  };
  const runEach = (extra) => {
    const runs = [], owner = shown, k = kernel;
    for (const c of cells()) {
      if (extra && c.type === "code" && !c.ta.value.trim()) {
        const blank = resultOf(c), executed = { code: blank.code, mode, token: k?.lastCellRun?.get(c.id) };
        // (blank when Run all was asked for: cleared as a blank cell, never run with text typed into it meanwhile)
        runs.push(Promise.all(runs).then((rs) => {
          if (rs.some((r) => r?.ok === false)) return { ok: false, ms: 0, stopped: true };
          if (owner === shown) return unchangedSince(c, executed, blank) ? execCell(c, "", [], null, extra) : { ok: true, ms: 0 };
          if (owner.left) saveParked(owner, c, { blank, executed, failed: false, host: !!k?.remote }, k);
          return { ok: true, ms: 0 };
        }));
      } else runs.push(run(c, false, false, extra));
    }
    return Promise.all(runs);
  };

  // ---------------------------------------------------------- the reactive notebook
  // (design/reactive-notebook.md; the scheduler is src/notebook-reactive.ts,
  // the analysis a worker's: opts.analyzer.analyze(code, lang()))
  let reactiveOn = !!opts.reactive;
  let budget = opts.budget ?? 10000;
  // (R too: until R has a def/use analysis its cells are opaque (src/dataflow.ts), so running one reruns every R cell
  // below it, or marks it stale, and none keeps a result from before it)
  const reactive = () => reactiveOn && !!kernel && !!opts.analyzer;
  // (the language of the action in flight on the shown interpreter, if any: a Run waits behind one begun in another
  // language, before a switch, marked queued; run())
  let shownActionMode = null;
  // (the texts another program wrote (applyRemote, where opts.holdRemote says so), by their versions: a Run pressed before
  // one came doesn't run it)
  const fromElsewhere = new WeakSet();
  // (…and those left alone the same way that were typed here: leaveEdited)
  const editedSince = new WeakSet();
  let sinceHere = false;
  // (…and the code cells it took away, or made prose)
  const goneThere = new Set();
  const analyses = new Map(); // mode + code -> Promise<analysis>
  const cellById = (id) => cells().find((c) => c.id === id);
  // The scheduler of the interpreter's state: one per interpreter (kept on it).
  function engine() {
    if (kernel.reactive) kernel.reactive.budget = budget; // (the notebook's, when interpreters are switched)
    if (!kernel.reactive) {
      // (the notebook shown may change: this scheduler acts only while its
      // interpreter is the one shown; otherwise its runs stop, it sees the
      // cells it last saw, and it touches no other notebook's cells)
      const k = kernel;
      const shown = () => kernel === k;
      // (runs only while the notebook is reactive, and in the language its action began in: a run in flight when the
      // page turned reactivity off, or switched language (into R or out of it), doesn't rerun its readers)
      let actionMode = null;
      const live = () => shown() && reactive() && (actionMode === null || actionMode === mode);
      let lastCells = [];
      const baseHost = {
        beginAction() { actionMode = mode; if (shown()) shownActionMode = mode; },
        endAction() { actionMode = null; if (shown()) shownActionMode = null; },
        // (a cell's code is its text version's text: what a consent captured is what is registered)
        cells: () => (shown() ? (lastCells = cells().filter((c) => c.type === "code").map((c) => ({ id: c.id, code: c.version.text, version: c.version, manual: !!c.metadata?.sagebrush?.manual }))) : lastCells),
        ...(opts.holdRemote ? { elsewhere: (v) => fromElsewhere.has(v), deleted: (id) => goneThere.has(id) } : {}),
        analyze(code) {
          const key = mode + "\0" + code;
          if (!analyses.has(key)) {
            if (analyses.size > 2000) analyses.clear();
            analyses.set(key, opts.analyzer.analyze(code, lang(), mode === "octave").then((a) => {
              // (the analyzer failed, not the code: not kept, so that the next run asks again)
              if (a.error?.kind === "analyzer") analyses.delete(key);
              return a.error ? a : analysisFromWire(a);
            }));
          }
          return analyses.get(key);
        },
        execute(id, code, forget, scoped, extra, stillPlanned) {
          // (nor a Run the page refuses (opts.refuseRun), however it was asked for: an automatic rerun too)
          if (!live() || opts.refuseRun?.(null)) {
            const c = shown() && (actionMode === null || actionMode === mode) ? cellById(id) : null;
            if (c) unqueue(c);
            return Promise.resolve({ ok: false, ms: 0, stopped: true });
          }
          const cell = cellById(id);
          return cell ? execCell(cell, code, forget, scoped, extra, null, k, stillPlanned).then((x) => { markEdited(cell); return x; }) : Promise.resolve({ ok: false, ms: 0, stopped: true });
        },
        // (each fallback language has an interpreter of its own; Sagebrush's share one)
        runtime: () => (isFallback() ? mode : ""),
        // (a Stop meanwhile is the whole action's, not this step's, which has often done its work already: heard from the
        // kernel ("interrupt"), or said in the step's own end: interrupted, or skipped in the queue. Not run for another
        // reason (`kept`: no connection, say), it isn't a Stop: the cells are asked for, and say why they don't run)
        forget: (names, ids = [], extra) => !live() ? Promise.resolve() : new Promise((ok) => {
          let stopped = false;
          const off = k.on?.("interrupt", () => { stopped = true; });
          const resolve = (over, kept) => { off?.(); ok({ stopped: stopped || over, kept }); };
          k.execute("", { mode, forget: names, ...(extra ?? {}) }, {
            start() {}, out() {}, display() {}, interact() {}, clear() {}, done: (_ms, info) => resolve(!!info?.interrupted, false), skipped: (info) => resolve(!info?.notRun, true),
            stopped(message, title) {
              // A standalone removal has no execCell sink. Its owners may
              // include cells that have already been deleted.
              if (title && live() && mode === "gnur") for (const id of ids) {
                const cell = cellById(id);
                if (cell) appendText(cell.out, message, true);
              }
              // (`title`: the removal itself failed, as said above, and would again)
              resolve(false, !title);
            },
          });
        }),
        // one wave (a remote kernel that sends them: remote-kernel.js executeWave; the gate's host checks it): each
        // entry that runs gets its cell's sink (execCell, its output cleared only when it starts); the others are
        // placeholders.  null if a cell to run is gone (nothing was sent): the scheduler runs cell by cell.
        ...(k.executeWave ? {
          async executeWave(plan, extra) {
            // (a fallback runtime's cells: run here, cell by cell, never sent in a remote wave)
            if (!live() || isFallback()) return null;
            const cells = plan.entries.map((e) => (e.run ? cellById(e.cell) : null));
            if (plan.entries.some((e, i) => e.run && !cells[i])) return null;
            const regs = plan.entries.map(() => null);
            let registered;
            const all = new Promise((r) => (registered = r));
            let pending = plan.entries.filter((e) => e.run).length;
            if (!pending) registered();
            const results = plan.entries.map((e, i) => (e.run ? execCell(cells[i], e.run.code, e.run.forget, e.run.scoped, extra, (code, opts, sink) => {
              regs[i] = { code, opts, sink };
              if (--pending === 0) registered();
            }, k) : Promise.resolve(undefined)));
            await all;
            const policy = (e) => ({ cell: e.cell, auto: e.auto, est: e.est, parents: e.parents, desc: e.desc, defs: e.defs });
            let stopped = false; // (a Stop meanwhile: forget's, above)
            const off = k.on?.("interrupt", () => { stopped = true; });
            const r = await k.executeWave({
              entries: plan.entries.map((e, i) => (e.run ? { ...policy(e), ...regs[i] } : { ...policy(e), place: e.place, ...(e.note ? { note: e.note } : {}) })),
              policy: plan.policy, forget: plan.forget, mode,
            }, extra?.gate).finally(() => off?.());
            const res = await Promise.all(results);
            cells.forEach((c) => c && markEdited(c));
            if (r.refused) return { refused: r.refused };
            return { decisions: r.decisions, results: res.map((x, i) => (r.decisions[i]?.kind === "run" ? x : undefined)), kept: stopped || !!r.kept };
          },
        } : {}),
        // page-order scoping (src/rename.ts in the analyzer's worker)
        ...(opts.analyzer?.rename ? { rename: (q) => opts.analyzer.rename({ ...q, mode: lang(), octave: mode === "octave", sep: SCOPE_SEP }) } : {}),
        refused: () => live() && !!opts.cantRun?.(mode),
        status(id, st) {
          if (!shown()) return;
          // (out of the reactive notebook: nothing is shown for its runs, and a cell it had queued is runnable again)
          if (!reactive()) { const c = cellById(id); if (c) unqueue(c); return; }
          const cell = cellById(id);
          if (cell) { showStatus(cell, st); markEdited(cell); }
          emit("status", id, st);
        },
      };
      // (a remote kernel: every run is checked and admitted by its gate)
      const r = (kernel.reactive = new Reactive(k.remoteGate ? k.remoteGate.host(baseHost) : baseHost));
      r.budget = budget;
    }
    return kernel.reactive;
  }
  const label = (id) => { const c = cellById(id); return c ? `cell ${c.position ?? index(c) + 1}` : "a deleted cell"; };
  const labels = (ids) => ids.map(label).join(", ").replace(/, ([^,]*)$/, " and $1");
  const secs = (ms) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)} s`);
  function errorText(e) {
    if (e.name) e = { ...e, name: kernel?.reactive ? kernel.reactive.written(e.name) : e.name };
    switch (e.kind) {
      case "analyzer":
        return `This cell could not be analyzed (${e.message}). Run it again.`;
      case "multiple-definition":
        return e.reading
          ? `${e.name} is defined by ${labels(e.cells)}, so this cell cannot tell which one it reads. Rename it in all but one of them.`
          : `${e.name} is also defined by ${labels(e.cells)}. A name read by other cells can be defined by only one cell: rename it in one of them, or start it with _ to keep it private to its cell.`;
      case "cycle":
        return `${labels(e.cells)} depend on each other in a cycle, so none of them can run first. Move a definition to break it.`;
      case "import-star":
        return e.message;
      default:
        return /^SyntaxError\b/.test(e.message ?? "") ? e.message : `SyntaxError: ${e.message}`;
    }
  }
  // Only our diagnostics carry a formatter. Never rewrite ordinary stderr that happens to mention a cell.
  function diagnostic(cell, format) {
    // (a node of its own, never a stream's line being written)
    const span = appendText(cell.out, "", true).appendChild(textNode(format() + "\n", true));
    span.sbRelabel = () => { span.textContent = format() + "\n"; };
  }
  // A cell's error as the last analysis found it (cell.problem, its list of errors), said over the cell's output and not
  // in it, so never part of the document.
  const clearProblem = (cell) => { cell.problem = null; cell.problemSource = undefined; cell.el.querySelector(".problem")?.remove(); };
  // (an error of the text the cell had when it was last analyzed: nothing to say of another it has now, until undone)
  const problemOf = (cell) => {
    const code = cell.problemSource ?? kernel?.reactive?.submitted(cell.id);
    return cell.problem && cell.type === "code" && (code === undefined || code === cell.ta.value) ? cell.problem.map(errorText).join("\n") : null;
  };
  // (whether an output's text says the error `m`: on lines of its own, or after an interpreter's "…Error: " and before its
  //  "(line 2)"; not text a cell printed that happens to hold the error's words)
  const tellsError = (text, m) => {
    for (let i = m ? text.indexOf(m) : -1; i >= 0; i = text.indexOf(m, i + 1)) {
      const before = text.slice(text.lastIndexOf("\n", i - 1) + 1, i), after = text.slice(i + m.length).split("\n", 1)[0];
      if ((before === "" || /error: /i.test(before)) && /^\s*(\([^()]*\))?\s*$/.test(after)) return true;
    }
    return false;
  };
  function sayProblem(cell) {
    if (opts.errorInOutput) return;
    const said = problemOf(cell), was = cell.el.querySelector(".problem"), out = cell.out.firstChild;
    // (its own run said it: the output is this error, with its fixes; the same output, not another drawn since)
    const own = out && cell.errorRun?.out === out && cell.errorRun.errors === JSON.stringify(cell.problem);
    if (said === null || own) { was?.remove(); return; }
    // (a saved output that has this error, as the interpreter's own lines about it do: said once, only its fixes over it)
    const text = [...cell.out.querySelectorAll(":scope > pre")].map((p) => p.textContent).join("");
    const same = cell.problem.every((e) => tellsError(text, errorText(e).trim().replace(/^SyntaxError: /, "")));
    if (!same) cell.el.classList.toggle("stale", !!out);
    if (was?.sbSaid === said && was.sbSame === same) return;
    was?.remove();
    const at = h("div", "problem");
    Object.assign(at, { sbSaid: said, sbSame: same });
    if (!same) at.appendChild(h("div")).textContent = said;
    sayRename(cell, cell.problem, at);
    if (at.firstChild) cell.out.before(at);
  }
  function showStatus(cell, st) {
    const cls = cell.el.classList;
    // (a Run waiting behind another action: what the action before its own says (the one in flight: done; a reset after
    // a language switch: stale) doesn't clear its queued mark; its own action's queued, or an error (which never
    // queues it) or why it isn't run (a note), ends the wait, and is shown)
    if (cell.waitingRun) {
      if ((st.state === "stale" && !(st.why === "changed" && st.note)) || st.state === "running" || st.state === "done") return;
      cell.waitingRun = false;
    }
    clearProblem(cell);
    if (st.note === NOT_RUN && editedSince.has(cell.version)) st = { ...st, note: "not run: changed after you pressed Run" };
    else if (sinceHere && st.note?.startsWith("not run: a cell ")) st = { ...st, note: st.note.replace(" changed in the file after ", " changed after ") };
    if (st.state === "stale" && st.why === "changed" && st.note) {
      // (said aloud, once for each Run (`left`): the person who pressed it may be typing in the cell, or be elsewhere on the page)
      if (st.note.startsWith("not run: changed ") && !(st.left && cell.notRunSaid === st.left)) announce(`Cell ${cell.position ?? index(cell) + 1} ${st.note}`);
      cell.notRun = st.note;
      cell.notRunSaid = st.left;
    }
    // (why it wasn't run stays said until it is run again, whatever else makes it stale meanwhile: another cell's Run, the
    // cells gone through again in the notebook's new language (setMode))
    else if (st.state === "stale" && cell.notRun) st = { state: "stale", why: "changed", note: cell.notRun };
    else if (st.state === "queued" || (st.state === "error" && st.submitted)) cell.notRun = cell.notRunSaid = null;
    if (st.state === "queued") {
      cls.remove("stale", "cancelled", "error");
      cls.add("queued");
      runBegan(cell); // (queued by the reactive scheduler: its run's outputs are coming too)
      if (cell.classicPrompt !== "[*]") cell.nBefore = cell.classicPrompt;
      setPrompt(cell, "[*]");
      armStop(cell);
      return;
    }
    if (st.state === "running" || st.state === "done") return; // (execCell's sink)
    settle(cell);
    if (st.state === "stale") {
      // (an R cell whose last run raised (setFailed) keeps its mark: its output is still that error, stale)
      cls.remove("cancelled");
      if (cell.metadata?.sagebrush?.failed !== true) cls.remove("error");
      // (an error drawn in the output's place, mended, and the cell not run again by itself (opts.errorInOutput: a board's
      // held or slow item): the output it was drawn over is back, stale, unless something else has been drawn since)
      const over = cell.drawnOver;
      cell.drawnOver = null;
      if (over && over.at === cell.out.firstChild) { cell.out.textContent = ""; loadOutputs(cell.out, over.outputs); }
      const ms = kernel?.reactive?.times.get(cell.id);
      const why = { module: st.note?.trim() || "an imported module changed", budget: `not rerun automatically${ms ? ` (it takes about ${secs(ms)})` : ""}`, manual: "a manual cell: run it yourself", ancestor: "a cell it depends on is stale", raised: "a cell above it raised an error, so it wasn't run after it", interrupted: "interrupted", loaded: "not computed in this session", restart: "the interpreter restarted", approval: st.note?.trim() || "not run on the remote kernel: run it to approve it", changed: st.note ?? "it, or a cell it depends on, changed since it last ran" }[st.why] ?? "";
      const nothing = nothingYet(cell);
      cls.toggle("stale", !nothing);
      cell.staleWhy = st.why;
      // (with how long it took last time, if known)
      const est = ms != null && ms > 0 && st.why !== "budget" ? ` (~${secs(ms)})` : "";
      cell.time.textContent = st.why === "changed" && st.note ? why : "stale" + (st.why === "budget" || st.why === "manual" || (st.why === "module" && st.note) ? ": " + why : "") + est;
      cell.time.title = `Stale: ${why}. Run the cell to update it.`;
      // (never stale before it has run: only why a Run left it out)
      if (nothing) {
        const left = cell.ta.value.trim() && ["manual", "module", "raised", "interrupted", "approval", "budget", "ancestor"].includes(st.why);
        if (!(st.why === "changed" && st.note)) cell.time.textContent = left ? "not run" : "";
        cell.time.title = cell.time.textContent ? `Not run: ${why}` : "";
      }
      // (the cell the restart stopped says so, not merely stale)
      if (cell.stoppedAfter != null) {
        cell.time.textContent = stoppedText(cell.stoppedAfter);
        cell.time.title = cell.stoppedTitle;
      }
      // (one not run after a failed R cell above it, as Run all stops at a cell that fails: its count kept, with its outputs)
      if (cell.classicPrompt === "[*]") setPrompt(cell, st.why === "raised" ? cell.nBefore ?? "[ ]" : "[ ]");
      return;
    }
    if (st.state === "error" && cell.type !== "code") return; // (made Markdown while it was analyzed)
    // (an error of a cell nobody ran just now: found by opening the notebook, or made or reported again by another cell's
    // run. Only running a cell replaces its output (#2891): it stays, dimmed as stale, with the error said over it; as
    // it is if it already is this error. Where nothing runs in this language (opts.cantRun), one just run too)
    if (st.state === "error" && (opts.cantRun?.(mode) || (!st.submitted && !opts.errorInOutput))) {
      cls.remove("cancelled");
      cls.add("error");
      cell.problem = st.errors;
      cell.problemSource = st.source; // a cycle may be in the file edit, before it is submitted
      markEdited(cell);
      return;
    }
    // (what this is drawn over, as it would be saved: drawn again from that, as a 3D view off the page gives its context up)
    const was = cell.drawnOver;
    const outputs = !opts.errorInOutput ? null : was && was.at === cell.out.firstChild ? was.outputs : cellOutputs(cell);
    forgetInteracts(cell.out);
    cell.out.textContent = "";
    cell.time.textContent = "";
    freshen(cell);
    setPrompt(cell, "[ ]");
    const drawnOver = () => { cell.drawnOver = outputs && { at: cell.out.firstChild, outputs }; };
    if (st.state === "cancelled") {
      cls.remove("error");
      cls.add("cancelled");
      const what = { exception: "raised an error", error: "has an error", interrupted: "was interrupted" }[st.why];
      diagnostic(cell, () => `Not run: ${label(st.by)}, which this cell depends on, ${what}.`);
      cell.saidNotRun = cell.out.firstChild;
      drawnOver();
    } else if (st.state === "error") {
      // (its output is now this error)
      const ownError = () => { cell.problem = st.errors; cell.errorRun = { errors: JSON.stringify(st.errors), out: cell.out.firstChild }; sayProblem(cell); };
      cls.remove("cancelled");
      cls.add("error");
      // a syntax error in a cell just run: the interpreter shows it (where, and in
      // its language's words); such a cell defines nothing, so running it is harmless.
      // (Not on a remote kernel: it runs only what a person's Run approved, through the gate, so the
      // analyzer's own message is shown, below, and nothing is sent.)
      if (st.submitted && st.errors.every((e) => e.kind === "syntax") && !kernel?.remote) {
        execCell(cell, cell.ta.value).then(() => { cls.add("error"); ownError(); });
        markEdited(cell);
        return;
      }
      for (const e of st.errors) diagnostic(cell, () => errorText(e));
      sayRename(cell, st.errors, cell.out);
      ownError();
      drawnOver();
      markEdited(cell);
    }
  }
  function sayRename(cell, errors, into) {
    // the fix of a name several cells define: the later definitions get new names, in page order
    const names = [...new Set(errors.filter((e) => e.kind === "multiple-definition").map((e) => e.name))];
    if (names.length && opts.analyzer?.rename && !locked()) {
      const bar = into.appendChild(h("div", "fixes"));
      for (const n of names) {
        const b = bar.appendChild(h("button", "", { textContent: `Rename the later definitions of ${n} (${n}_2, …)`, title: `Keep the meaning of the cells in page order: each cell below the first that defines ${n} defines ${n}_2, ${n}_3, …, and the cells below it read that one` }));
        b.onclick = async () => {
          b.disabled = true;
          const r = await fixRedefinitions(n);
          if (!r) { b.disabled = false; b.textContent = `Cannot rename ${n} automatically here: rename it by hand`; }
        };
      }
    }
  }
  // Give `name` one defining cell, keeping the meaning of the cells in page
  // order (src/rename.ts), and run what changed.  Resolves to the run's
  // report, or null if it cannot be done automatically.
  async function fixRedefinitions(name) {
    if (!reactive() || !opts.analyzer?.rename) return null;
    const r = engine();
    const code = cells().filter((c) => c.type === "code");
    const analyses = [];
    const info = await Promise.all(code.map(async (c) => {
      const a = await r.host.analyze(c.ta.value);
      analyses.push({ code: c.ta.value, ...(a.error ? {} : { analysis: a }) });
      // (the scheduler's rule for what the renamer is told: src/notebook-reactive.ts, renameFlags)
      return { id: c.id, code: c.ta.value, ...(a.error ? { defines: false, soft: false, reads: false } : renameFlags(a, name)) };
    }));
    // (the scheduler's rule for the names it must not make: renameTaken, with every name the cells write)
    const sources = await opts.analyzer.rename({ name, cells: info, taken: [...renameTaken(analyses)], mode: lang() });
    if (!sources) return null;
    return (await applyEdits({ set: sources.map(([id, c]) => ({ id, code: c })) })).report ?? {};
  }
  // (a cell's own sagebrush metadata, an object; anything else there (a file's) taken as none, never spread into keys)
  const sbOf = (cell) => { const v = cell.metadata?.sagebrush; return v && typeof v === "object" && !Array.isArray(v) ? v : {}; };
  // (whether a cell's outputs are a host's: set when a run starts, by the kernel that runs it, in the cell's metadata,
  //  sagebrush.hostOutputs; only exactly true marks it)
  function setHostOutputs(cell, on) {
    if (on === (cell.metadata?.sagebrush?.hostOutputs === true)) return;
    cell.metadata = withMark(cell.metadata, "hostOutputs", on || undefined);
  }
  // (an R cell whose run ended in R's error (execCell): marked failed, and kept so in its metadata, sagebrush.failed, so
  //  that the mark is shown again when the notebook is (load); only exactly true marks it)
  function setFailed(cell, on) {
    if (on) cell.el?.classList.add("error");
    if (on === (cell.metadata?.sagebrush?.failed === true)) return;
    cell.metadata = withMark(cell.metadata, "failed", on || undefined);
  }
  // (the outputs in `box` are a host's: the cell holding it is marked so)
  function hostCell(box) {
    return cells().find((c) => c.out === box || c.out?.contains(box))?.metadata?.sagebrush?.hostOutputs === true;
  }
  // A manual cell (kept in its metadata, sagebrush.manual) never reruns automatically.
  function setManual(cell, on) {
    cell.metadata = withMark(cell.metadata, "manual", on || undefined);
    if (on) kernel?.reactive?.waitsForRun.add(cell.id);
    showManual(cell);
    schedule();
  }
  function showManual(cell) {
    const on = reactive() && cell.type === "code" && !!cell.metadata?.sagebrush?.manual;
    cell.el.classList.toggle("manual", on);
    cell.runb.title = on ? "A manual cell: it runs only when you run it (Shift+Enter)" : cell.type === "code" ? "Run (Shift+Enter)" : cell.runb.title;
    // (the mark gone: a cell stale for it says so no longer)
    if (!on && cell.type === "code" && cell.staleWhy === "manual" && (cell.el.classList.contains("stale") || cell.time.textContent === "not run")) showStatus(cell, { state: "stale", why: "changed" });
  }
  // A cell whose code differs from what last ran ("edited": its output and
  // what other cells see are the old code's)
  function markEdited(cell) {
    // (outside the reactive notebook: a cell with an output whose code was changed since, by a run or as loaded;
    // its output is the old code's, as the notebook page shows)
    if (!reactive()) {
      const edited = cell.el.classList.toggle("edited", cell.type === "code" && !!cell.out.firstChild && cell.ranText != null && !asRan(cell));
      // (stale by its change alone, and not once the code is as it was)
      if (opts.staleWhenChanged && edited && !cell.el.classList.contains("stale")) {
        cell.changedFrom = [cell.time.textContent, cell.time.title];
        markStale(cell);
        cell.time.title = CHANGED_TITLE;
      } else if (!edited && cell.changedFrom) {
        const [text, title] = cell.changedFrom;
        freshen(cell);
        cell.time.textContent = text;
        cell.time.title = title;
      }
      return;
    }
    const r = kernel?.reactive;
    const sub = reactive() && r ? r.submitted(cell.id) : undefined;
    // (or never ran, with code)
    cell.el.classList.toggle("edited", reactive() && cell.type === "code" && (sub !== undefined ? sub !== cell.ta.value : cell.ta.value.trim() !== ""));
    if (cell.problem) sayProblem(cell);
    // (all of a stale cell erased: nothing of it is stale but an output it has; and written in again)
    if (!r?.stale.has(cell.id)) cell.erased = false;
    else if (cell.erased ? cell.ta.value.trim() : cell.el.classList.contains("stale") && !cell.ta.value.trim()) {
      cell.erased = !cell.erased;
      showStatus(cell, { state: "stale", why: cell.staleWhy ?? "changed" });
      emit("status", cell.id, { state: "stale" });
    }
  }
  // The page changed outside the scheduler (cells moved, deleted elsewhere, a document loaded).
  // (`hold`: by nobody here, where that may run nothing (opts.holdRemote: its code has a host's files): what it
  // affects is stale, till a Run)
  function reactiveSync(hold = false) {
    if (!reactive() || !kernel.reactive) return;
    // (with page-order scoping, a move can change what a cell reads: those rerun)
    kernel.reactive.reordered({ hold });
    for (const c of cells()) if (c.type === "code") markEdited(c);
  }
  const interrupt = () => kernel?.interrupt(STOP_MESSAGE);
  function clearOutputs() {
    if (opts.readOnly) return;
    for (const c of cells()) if (c.type === "code") { forgetInteracts(c.out); c.out.textContent = ""; clearTiming(c); setPrompt(c, "[ ]"); freshen(c); markEdited(c); }
    schedule(); // (the person's, while a cell runs too)
  }

  // A browser that sizes a textarea from its content already follows wrapping, font and width changes.
  // Reading offsetParent and scrollHeight here would force it to lay out every new cell during the load.
  const autoHeight = globalThis.CSS?.supports?.("field-sizing", "content");
  function autosize(ta) {
    if (autoHeight && ta.parentElement?.classList.contains("ed")) return;
    if (sizing) { sizing.push(ta); return; }
    if (!ta.offsetParent) return; // hidden: measured when it shows (the ResizeObserver below)
    ta.style.height = "auto";
    ta.style.height = ta.scrollHeight + "px";
  }
  // Many cells made in one go: their editors are sized together after it, so the page is laid out once, not for each.
  let sizing = null;
  function sizedOnce(make) {
    if (sizing) return make();
    sizing = [];
    try { return make(); } finally {
      const all = new Set(sizing); sizing = null;
      const shown = [...all].filter((ta) => ta.offsetParent);
      for (const ta of shown) ta.style.height = "auto";
      if (shown.length) {
        const fit = () => {
          const heights = shown.map((ta) => ta.scrollHeight);
          shown.forEach((ta, i) => { ta.style.height = heights[i] + "px"; });
        };
        const width = cellsEl.clientWidth;
        fit();
        // Restoring the heights can bring back a scrollbar. Measure the
        // wrapped lines at that narrower width without collapsing them again.
        if (cellsEl.clientWidth < width) fit();
      }
    }
  }
  // Wrapped lines change with the width (phone rotation) and the font (web
  // fonts load after the first layout), so size every editor again then.
  let resizing = 0;
  const resizeAll = () => {
    cancelAnimationFrame(resizing);
    resizing = requestAnimationFrame(() => {
      const editors = cellsEl.querySelectorAll(autoHeight ? ".mb-edit textarea" : ".ed textarea, .mb-edit textarea");
      if (!editors.length) return;
      const size = () => editors.forEach(autosize);
      // (together only where nothing is scrolled, as when it's just been opened: all of them low for a moment, the
      // place being read could be lost)
      let top = true;
      for (let el = cellsEl; el && top; el = el.parentElement) top = el.scrollTop === 0;
      if (top) sizedOnce(size); else size();
    });
  };
  addEventListener("resize", resizeAll);
  // Reading fonts.ready here can force a layout before the first cell exists. The first resize
  // covers fonts already loaded. Measure again if the browser finishes loading fonts later.
  document.fonts?.addEventListener("loadingdone", resizeAll, { once: true });
  // ...and when the notebook itself changes width, or shows after being hidden
  let lastWidth = -1;
  const sizeObserver = typeof ResizeObserver === "function" ? new ResizeObserver(([e]) => {
    const w = Math.round(e.contentRect.width);
    if (w !== lastWidth) { lastWidth = w; if (w > 0) resizeAll(); }
  }) : null;
  sizeObserver?.observe(root);

  // ---------------------------------------------------------- Tab completion
  // Tab after a name or `obj.` asks the kernel (src/interactive.ts complete());
  // one match or a longer common prefix is inserted, several are listed below
  // the caret and filtered as you type: ↑/↓ choose, Tab/Enter accept, Esc closes.
  let comp = null; // { cell, start, matches, sel }
  const LANG_NAME = { cpython: "Python (CPython)", gnur: "R (GNU R)", octave: "MATLAB (GNU Octave)", python: "Python", sage: "Sage", magma: "Magma", matlab: "MATLAB", r: "R" };
  let tabAsked = 0; // the latest Tab's number: only its answer takes the loading note away
  function closeCompleter() {
    comp = null;
    completer.hidden = true;
    completer.textContent = "";
  }
  function caretBox(ta) {
    // a hidden copy of the editor text up to the caret, ending in a marker
    const pre = h("pre");
    pre.style.visibility = "hidden";
    pre.textContent = ta.value.slice(0, ta.selectionStart);
    const mark = pre.appendChild(h("span", "", { textContent: "​" }));
    ta.parentElement.appendChild(pre);
    const r = mark.getBoundingClientRect();
    pre.remove();
    return r;
  }
  function showCompleter() {
    const { cell, matches, sel, start } = comp;
    const word = cell.ta.value.slice(start, cell.ta.selectionStart);
    const dot = word.lastIndexOf(".") + 1; // list attribute names without `obj.`
    // (a kernel's names, a remote one's too: as text, never markup)
    completer.replaceChildren(...matches.slice(0, 500).map((m, i) => {
      const li = h("li", "", { id: `sbnb-comp${i}`, textContent: m.slice(dot) });
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", String(i === sel));
      return li;
    }));
    completer.hidden = false;
    const r = caretBox(cell.ta);
    completer.style.left = Math.max(0, Math.min(r.left + scrollX, scrollX + document.documentElement.clientWidth - completer.offsetWidth - 4)) + "px";
    completer.style.top = r.bottom + scrollY + 2 + "px";
    cell.ta.setAttribute("aria-activedescendant", "sbnb-comp" + sel);
    completer.children[sel]?.scrollIntoView({ block: "nearest" });
  }
  // execCommand sends its input event synchronously, with type insertText.
  function insertCompletion(cell, text) {
    const input = store?.inputJournal;
    if (input) input.completing = cell.ta;
    try { document.execCommand("insertText", false, text); }
    finally { if (input) input.completing = null; }
  }
  function acceptCompletion(i = comp.sel) {
    const { cell, start, matches } = comp;
    const word = cell.ta.value.slice(start, cell.ta.selectionStart);
    closeCompleter();
    if (matches[i]?.startsWith(word)) insertCompletion(cell, matches[i].slice(word.length));
  }
  // Re-filter the list as the word under the caret changes.
  function refilter(cell) {
    if (!comp || comp.cell !== cell) return;
    const word = cell.ta.value.slice(comp.start, cell.ta.selectionStart);
    const valid = mode === "gnur" ? /^[\p{ID_Continue}.:$]*$/u : mode === "cpython" ? /^[\p{ID_Continue}.]*$/u : /^[\w.]*$/;
    if (cell.ta.selectionStart < comp.start || !valid.test(word) || word.lastIndexOf(".") !== comp.dot) return closeCompleter();
    comp.matches = comp.all.filter((m) => m.startsWith(word));
    if (!comp.matches.length) return closeCompleter();
    comp.sel = Math.min(comp.sel, comp.matches.length - 1);
    showCompleter();
  }
  const indent = () => document.execCommand("insertText", false, "    "); // keeps undo working
  async function tabComplete(cell) {
    const ta = cell.ta, pos = ta.selectionStart, value = ta.value;
    const before = value.slice(value.lastIndexOf("\n", pos - 1) + 1, pos);
    const language = mode;
    const name = isFallback() ? /[\p{ID_Continue}.]$/u : /[\w.]$/;
    const context = (mode === "gnur" && /(?:\$|::|[(,]\s*)$/.test(before))
      || (mode === "cpython" && /^\s*from\s+[\w.]+\s+import\s+(?:\(\s*)?(?:\w+(?:\s+as\s+\w+)?\s*,\s*)*$/.test(before));
    if (!kernel?.ask || !(name.test(before) || context)) return indent();
    // (the first Tab in a language may wait for its environment to load, a few seconds on a cold start: after
    // 300 ms that wait is shown at the caret, in the list's place, until the answer replaces it)
    const asked = ++tabAsked;
    const waiting = setTimeout(() => {
      // (a later Tab's question is its own, its list or note already shown or still to come: this older one stays
      // quiet; only the latest Tab sets a list, after its own timer is cleared, so no list is open here)
      if (asked !== tabAsked || ta.value !== value || ta.selectionStart !== pos || document.activeElement !== ta) return;
      completer.innerHTML = `<li class="sbnb-comp-wait" aria-disabled="true">loading ${esc(LANG_NAME[mode] ?? mode)}…</li>`;
      completer.hidden = false;
      const r = caretBox(ta);
      completer.style.left = Math.max(0, Math.min(r.left + scrollX, scrollX + document.documentElement.clientWidth - completer.offsetWidth - 4)) + "px";
      completer.style.top = r.bottom + scrollY + 2 + "px";
    }, 300);
    let m;
    // (a fallback runtime completes the names the cell itself sees: its own private names, _ and the rest as its run
    // would set them)
    const question = isFallback() ? { complete: before, cell: cell.id, mangle: reactive(), ...(reactive() ? { above: cellsAbove(cell) } : {}) } : { complete: before };
    if (mode === "gnur") {
      const k = kernel, doc = meta.id ?? shown, id = cell.id;
      question.doc = doc;
      question.onFatal = (message) => {
        const live = kernel === k && (meta.id ?? shown) === doc && language === mode ? cellById(id) : null;
        if (live?.type !== "code") return;
        clearTiming(live);
        appendText(live.out, message, true);
      };
    }
    try { m = await kernel.ask(question, mode, {}); } catch { /* unavailable */ }
    clearTimeout(waiting);
    // (a later Tab's question is its own: this older answer leaves that one's note alone)
    if (asked !== tabAsked) return true;
    if (!comp) closeCompleter();
    if (language !== mode || ta.value !== value || ta.selectionStart !== pos || ta.selectionEnd !== pos || document.activeElement !== ta) return true; // stale
    if (!Array.isArray(m?.matches)) return indent();
    const matches = m.matches, prefix = m.prefix ?? "";
    if (!matches.length) return true;
    let common = matches[0];
    for (const x of matches) while (!x.startsWith(common)) common = common.slice(0, -1);
    // (never half a character: a surrogate pair's first half dropped)
    if (/[\uD800-\uDBFF]$/.test(common)) common = common.slice(0, -1);
    // (the kernel's common prefix of all its matches, when it listed only some: never longer than theirs)
    if (typeof m.common === "string" && m.common.startsWith(prefix) && common.startsWith(m.common)) common = m.common;
    if (common.length > prefix.length) insertCompletion(cell, common.slice(prefix.length));
    if (matches.length > 1) {
      comp = { cell, start: pos - prefix.length, all: matches, matches, sel: 0, dot: prefix.lastIndexOf(".") };
      showCompleter();
    }
    return true;
  }
  completer.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li");
    if (!li || !comp) return;
    e.preventDefault(); // keep the focus in the editor
    acceptCompletion([...completer.children].indexOf(li));
  });

  // ---------------------------------------------------------- cells, as in Jupyter
  // A cell is a gutter (the prompt [n]:, a run button, the drag handle), the
  // editor or its rendered Markdown, and the output; a toolbar shows at the top
  // right of the active or hovered cell, + Code / + Text below it.  Edit mode is
  // the focus in the editor; command mode (Esc) is the focus on the cell, where
  // single keys act on cells as in Jupyter (A, B, D D, M, Y, ...).
  // A cell's editor text: the only assignment of it, with its text version (remote approval's: a frozen
  // object replaced with the text; the input listener replaces it for typing and execCommand).
  function setText(cell, text) {
    cell.ta.value = text;
    cell.version = Object.freeze({ text: cell.ta.value });
    fitNote(cell);
    cell.given = /\r/.test(text) ? text : null;
  }
  // (its file's text, noted when that has other line ends (nbformat.js), goes with the text it was of)
  const fitNote = (cell) => { cell.metadata = fitSource(cell.metadata, cell.ta.value); };
  // (a cell's text as saved: the editor ends every line in LF; a raw cell's is kept as it was given while it isn't edited)
  const textOf = (cell) => (cell.type === "raw" && cell.given?.replace(/\r\n?/g, "\n") === cell.ta.value ? cell.given : cell.ta.value);
  function addCell(code = "", where = null, focus = false, type = "code", id = null, labelNow = true) {
    const el = h("div", "cell");
    el.tabIndex = -1;
    el.setAttribute("role", "group");
    el.innerHTML = `<div class="gutter" draggable="true" title="Drag to move the cell"><span class="n">[ ]</span><button class="runb" data-a="run" draggable="false">▶</button></div>`
      + `<div class="body"><div class="ed"><pre aria-hidden="true"></pre><textarea rows="1" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea></div><div class="mdout" tabindex="0" title="Double-click or press Enter to edit"></div><div class="out"></div><div class="time"></div></div>`
      + `<div class="head" role="toolbar"><span class="drag" draggable="true" title="Drag to move the cell" aria-hidden="true">⠿</span><select data-a="type" aria-label="Cell type" title="Cell type (M: Markdown, Y: code, R: raw)"><option value="code">Code</option><option value="markdown">Markdown</option><option value="raw">Raw</option></select><button data-a="up" title="Move up (Alt+↑)" aria-label="Move up">↑</button><button data-a="down" title="Move down (Alt+↓)" aria-label="Move down">↓</button><button data-a="del" title="Delete (D D; Z undoes)" aria-label="Delete">${TRASH_SVG}</button><button data-a="menu" aria-haspopup="menu" aria-expanded="false" title="Cell actions">⋯</button></div>`
      + `<div class="adder"><button data-a="addcode" title="Insert a code cell below">+ Code</button><button data-a="addmd" title="Insert a Markdown (text) cell below">+ Text</button></div>`;
    const q = (s) => el.querySelector(s);
    const cell = { id: id ?? cellId(), el, type: "code", ta: q("textarea"), hl: q(".ed pre"), out: q(".out"), md: q(".mdout"), time: q(".time"), n: q(".n"), runb: q(".runb"), typeSel: q('[data-a="type"]'), menuBtn: q('[data-a="menu"]'), attachments: null, metadata: null, blocks: null, blocksText: null };
    el.cell = cell;
    // (the page's own button for a cell, at the end of its toolbar: a bookmark, web/agents/page/bookmark-files.ts)
    const more = opts.cellButton?.(cell);
    if (more) q(".head").append(more);
    cell.md.addEventListener("dblclick", (e) => { if (!locked()) editMd(cell, { x: e.clientX, y: e.clientY }); });
    setText(cell, code);
    cell.ta.readOnly = locked();
    // (typing and execCommand edits: a new text version first)
    cell.ta.addEventListener("input", () => { cell.version = Object.freeze({ text: cell.ta.value }); fitNote(cell); autosize(cell.ta); paint(cell); refilter(cell); markEdited(cell); });
    // (an image pasted or dropped into a Markdown cell: before the editor's own paste, which takes text only)
    el.addEventListener("paste", (e) => takeImages(cell, e), true);
    el.addEventListener("drop", (e) => takeImages(cell, e), true);
    el.addEventListener("dragover", (e) => { if (images && !locked() && cell.type === "markdown" && e.dataTransfer?.types.includes("Files")) e.preventDefault(); }, true);
    cell.ta.addEventListener("blur", () => { if (comp?.cell === cell) closeCompleter(); });
    cell.ta.addEventListener("click", () => { if (comp?.cell === cell) closeCompleter(); });
    cell.ta.addEventListener("keydown", (e) => editKey(cell, e));
    // (Stop, while the cell is queued or running; not the second click of a double click, nor one just after the
    // button turned into Stop: stop-guard.js)
    cell.runb.onclick = (e) => {
      if (!(el.classList.contains("running") || el.classList.contains("queued"))) return run(cell, true);
      if (!stopIgnored(cell.stopArmedAt, performance.now(), e?.detail ?? 0)) interrupt();
    };
    cell.menuBtn.onclick = () => openMenu(cell);
    cell.typeSel.onchange = () => { setType(cell, cell.typeSel.value); schedule(); edit(cell); };
    q('[data-a="up"]').onclick = () => move(cell, -1);
    q('[data-a="down"]').onclick = () => move(cell, 1);
    q('[data-a="del"]').onclick = () => remove(cell, true);
    q('[data-a="addcode"]').onclick = () => addCell("", { after: el }, true);
    q('[data-a="addmd"]').onclick = () => addCell("", { after: el }, true, "markdown");
    // a click on the gutter or the cell's margin selects it (command mode)
    el.addEventListener("click", (e) => { if (e.target === el || (e.target.closest(".gutter") && !e.target.closest("button"))) select(cell); });
    if (where?.before) where.before.before(el);
    else if (where?.after) where.after.after(el);
    else if (where?.first) cellsEl.prepend(el);
    else cellsEl.appendChild(el);
    setType(cell, type, labelNow);
    autosize(cell.ta);
    if (focus) focusInput(cell, "start");
    return cell;
  }

  // The active cell (the bar on the left): the last one focused or clicked.
  let active = null;
  function activate(cell) {
    if (active === cell) return;
    active?.el.classList.remove("active");
    active = cell ?? null;
    active?.el.classList.add("active");
    emit("active", active?.id ?? null);
  }
  cellsEl.addEventListener("focusin", (e) => { const c = e.target.closest(".cell")?.cell; if (c) activate(c); });
  cellsEl.addEventListener("pointerdown", (e) => { const c = e.target.closest(".cell")?.cell; if (c) { activate(c); if (e.isTrusted && c.type === "code") warm(); } });
  // X1: the language's environment loaded at the user's first action in a
  // code cell (pointing at it, typing in it, moving onto it with the
  // keyboard) or their choice of the language (nb.warm, index.html's menu),
  // not at opening: never from focus (element.focus() makes trusted focus
  // events) nor from load or restore.  The kernel sends one warm-up per
  // language and interpreter while it is pending or done (worker-kernel.js
  // warm), so this is a Map lookup for every later action.
  function warm() {
    if (kernel?.warm) kernel.warm(mode);
  }
  // command mode on a cell, or edit mode in it
  function select(cell) {
    if (!cell) return;
    activate(cell);
    (cell.el.classList.contains("rendered") ? cell.md : cell.el).focus({ preventScroll: true });
    cell.el.scrollIntoView({ block: "nearest" });
  }
  function edit(cell, where) {
    if (!cell) return;
    if (cell.el.classList.contains("rendered")) return select(cell); // rendered Markdown: Enter edits it
    opts.editing?.(cell.el); // (a page that folds code away shows it first: what isn't shown takes no caret)
    if (ensureBlocks(cell)) { cell.blocks.focus(where === "start" ? "start" : "end"); cell.el.scrollIntoView({ block: "nearest" }); return; }
    cell.ta.focus({ preventScroll: true });
    if (where === "start") cell.ta.setSelectionRange(0, 0);
    else if (where === "end") cell.ta.setSelectionRange(cell.ta.value.length, cell.ta.value.length);
    cell.el.scrollIntoView({ block: "nearest" });
  }
  const prevCell = (cell) => cell.el.previousElementSibling?.cell;
  const nextCell = (cell) => cell.el.nextElementSibling?.cell;

  // The caret is on the first (last) visual row of the editor: ↑ (↓) leaves the cell.
  function atEdge(ta, up) {
    if (ta.selectionStart !== ta.selectionEnd) return false;
    const p = ta.selectionStart, v = ta.value;
    if (up ? v.lastIndexOf("\n", p - 1) >= 0 : v.indexOf("\n", p) >= 0) return false;
    const r = caretBox(ta), t = ta.getBoundingClientRect(), cs = getComputedStyle(ta), lh = parseFloat(cs.lineHeight) || 20;
    return up ? r.top - t.top < parseFloat(cs.paddingTop) + lh / 2 : t.bottom - r.bottom < parseFloat(cs.paddingBottom) + lh / 2 + 4;
  }

  // Line edits (indent, dedent, comment) on the lines the selection touches, undoably.
  function editLines(ta, f) {
    const v = ta.value, s0 = ta.selectionStart, s1 = ta.selectionEnd;
    const a = v.lastIndexOf("\n", s0 - 1) + 1;
    let b = v.indexOf("\n", s1 > s0 && v[s1 - 1] === "\n" ? s1 - 1 : s1);
    if (b < 0) b = v.length;
    const old = v.slice(a, b), next = f(old.split("\n")).join("\n");
    if (next === old) return;
    ta.setSelectionRange(a, b);
    document.execCommand(next ? "insertText" : "delete", false, next);
    if (s0 === s1 || !old.includes("\n")) { const p = Math.max(a, s0 + next.length - old.length); ta.setSelectionRange(p, p); }
    else ta.setSelectionRange(a, a + next.length);
  }
  const indentLines = (ls) => ls.map((l) => (l.trim() ? "    " + l : l));
  const dedentLines = (ls) => ls.map((l) => l.replace(/^( {1,4}|\t)/, ""));
  function commentLines(ls) {
    const cm = isMagma() ? "//" : isMatlab() ? "%" : "#", full = ls.filter((l) => l.trim());
    if (!full.length) return ls;
    if (full.every((l) => l.trimStart().startsWith(cm))) return ls.map((l) => l.replace(new RegExp(`^(\\s*)${cm} ?`), "$1"));
    const ind = Math.min(...full.map((l) => /^\s*/.exec(l)[0].length));
    return ls.map((l) => (l.trim() ? l.slice(0, ind) + cm + " " + l.slice(ind) : l));
  }

  // Split a cell at the caret (or around the selection): Ctrl+Shift+- as in Jupyter, Ctrl+; as in CoCalc.
  function split(cell) {
    const v = cell.ta.value, s0 = cell.ta.selectionStart, s1 = cell.ta.selectionEnd;
    const parts = (s1 > s0 ? [v.slice(0, s0), v.slice(s0, s1), v.slice(s1)] : [v.slice(0, s0), v.slice(s0)]).map((p) => p.replace(/^\n/, "").replace(/\n$/, ""));
    setText(cell, parts[0]);
    autosize(cell.ta); paint(cell); markEdited(cell);
    let last = cell, lastNew = null;
    for (const p of parts.slice(1)) lastNew = last = addCell(p, { after: last.el }, false, cell.type);
    edit(parts.length === 3 ? nextCell(cell) : lastNew, "start");
    announce("Cell split");
  }
  // (a Markdown or raw cell's attachments are its content: the clipboard and a merge carry them, as deep copies, so two
  //  pasted cells never share one; a code cell has none, #21932 #21933. With their numbers that JSON doesn't keep, whose
  //  notes are in the cell's metadata: marked while they are carried, noted again in the cell they are put in)
  const keepsAttachments = (type) => type === "markdown" || type === "raw";
  const copyOf = (cell) => ({ type: cell.type, code: cell.ta.value, attachments: keepsAttachments(cell.type) ? exactAttachments(cell) : null });
  function putAttachments(cell, attachments) { Object.assign(cell, withAttachments(cell.metadata, attachments)); }
  // An attachment as a text to compare: the order of its types has no meaning but for which picture of several is shown
  // (safe-html.ts pictureOf), nor have the line ends of an image's base64 or a text's being a list of its lines; one kept
  // as a workspace file is that file's image (loaded by now: merge).
  function attachmentKey(a) {
    if (!isObject(a)) return sortedJSON(a);
    const path = filePathOf(a, fileFolder);
    const bytes = path && imageUrls?.bytes(path);
    if (bytes) a = { [imageType(bytes).mime]: toBase64(bytes) };
    const text = (v) => (Array.isArray(v) && v.every((x) => typeof x === "string") ? v.join("") : v);
    return sortedJSON([pictureOf(a) ?? null, Object.fromEntries(Object.entries(a).map(([mime, v]) => {
      if (/^application\/(?:.*\+)?json$/.test(mime)) return [mime, v];
      v = text(v);
      return [mime, /^image\/(?!svg)/.test(mime) && typeof v === "string" ? v.replace(/\s+/g, "") : v];
    }))]);
  }
  // The lower cell's attachments added to the upper's (both exactAttachments'): a name both hold with the same content is
  // kept once; with other content, the lower's is renamed (image.png -> image-2.png, the first number free in both).
  // -> {attachments, renames}
  function mergeAttachments(upper, lower) {
    const out = new Map(Object.entries(upper ?? {})), add = new Map(Object.entries(lower ?? {})), renames = new Map();
    for (const [name, value] of add) {
      if (!out.has(name)) { out.set(name, value); continue; }
      if (attachmentKey(out.get(name)) === attachmentKey(value)) continue;
      const dot = name.lastIndexOf("."), stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : "";
      let k = 2, fresh = `${stem}-${k}${ext}`;
      while (out.has(fresh) || add.has(fresh)) fresh = `${stem}-${++k}${ext}`;
      out.set(fresh, value);
      renames.set(name, fresh);
    }
    return { attachments: out.size ? Object.fromEntries(out) : null, renames: Object.fromEntries(renames) };
  }
  // The text of a Markdown cell merged with the one below, showing what the two show, image by image; null if none does.
  // The boundary is a blank line, as in Jupyter: with less, the lower text could go on the upper's last paragraph. That
  // isn't enough for every text (a fence left open, a [label] both define, an indented line after a list), so each text
  // is drawn and compared with the two cells'. Only a list that goes on in the lower cell may become one list.
  // (`lower`'s other type, `asText`: its text wasn't shown as Markdown, so only what the upper shows is compared)
  function mergedMarkdown(upper, lower, { attachments, renames }, own, theirs, asText) {
    // (each attachment by its place in the merged cell, drawn as an address of its own. An image a cell names but doesn't
    //  have is the other's, as when a cell is split and merged again)
    const directives = meta.metadata?.sagebrush?.myst ? myst : null;
    const folder = "/Attachments/merge", names = Object.keys(attachments ?? {});
    const file = (name) => ({ [FILE_KEY]: `${folder}/${names.indexOf(name)}.png` });
    const as = (list, to = {}) => Object.fromEntries(list.map((n) => [n, file(Object.hasOwn(to, n) ? to[n] : n)]));
    const up = as(own), low = as(theirs, renames);
    const drawn = (text, attachments) => {
      if (!text.trim()) return ""; // (nothing of its own, as in renderMd)
      const t = document.createElement("template");
      t.innerHTML = renderMarkdown(text, { attachments, fileFolder: folder, fileImage: (p) => ({ url: `blob:${p}`, w: 1, h: 1 }), cocalcBlobs, myst: directives?.plainHook() });
      return t.innerHTML.replace(/\s+(?=<)|(?<=>)\s+/g, "");
    };
    const u = drawn(upper, { ...low, ...up }), l = asText ? null : drawn(lower, { ...up, ...low });
    const same = (got, u, l) => (l === null ? got.startsWith(u) : got === u + l);
    // (one list: the upper's end and the lower's start gone, and its items spaced alike)
    const list = /<\/([ou]l)>$/.exec(u)?.[1], rest = l?.replace(new RegExp(`^<${list}(?: [^>]*)?>`), "") ?? null;
    const items = (s) => s?.replace(/<\/?p>/g, " ").replace(/\s+/g, " ").replace(/ ?(<[^>]*>) ?/g, "$1") ?? null;
    const oneList = (got) => !!list && (l === null || rest !== l) && same(items(got), items(u.slice(0, -5)), items(rest));
    // (a renamed image's references: those the page resolves, and in a MyST notebook a directive's too, which are
    //  written out in what is code to Markdown: every one with that name, right only if all else is shown as it was)
    const changed = Object.keys(renames).sort((a, b) => b.length - a.length), texts = [lower];
    if (changed.length) {
      texts[0] = renameAttachmentRefs(lower, renames);
      const any = changed.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
      if (directives) texts.push(lower.replace(new RegExp(`attachment:(${any})(?![\\w.-])`, "g"), (_, n) => `attachment:${renames[n]}`));
    }
    const all = as(names), join = (text, by) => [upper, text].filter((s) => s.trim()).join(by);
    for (const text of texts) {
      if (text === null) continue;
      const apart = join(text, "\n\n"), close = join(text, "\n"), got = drawn(apart, all);
      if (same(got, u, l)) return apart;
      if (oneList(drawn(close, all))) return close;
      if (oneList(got)) return apart;
    }
    return null;
  }
  // Merge with the cell below (Shift+M in command mode).
  function merge(cell) {
    const below = nextCell(cell);
    if (!below) return;
    // (two attachments of one name kept as files: each file read first, to tell whether they are the same)
    const files = keepsAttachments(cell.type) && keepsAttachments(below.type) && imageUrls ? Object.keys(cell.attachments ?? {}).filter((n) => Object.hasOwn(below.attachments ?? {}, n))
      .flatMap((n) => [cell.attachments[n], below.attachments[n]]).map((a) => filePathOf(a, fileFolder)).filter((p) => p && !imageUrls.settled(p)) : [];
    if (!files.length) return mergeNow(cell, below);
    // (still these two cells then, one after the other, and still to be edited)
    void Promise.all(files.map((p) => imageUrls.load(p))).then(() => { if (cell.el.isConnected && nextCell(cell) === below && !locked()) mergeNow(cell, below); });
  }
  function mergeNow(cell, below) {
    const chosen = active === cell; // (the person may have gone on to another cell while a file was read)
    // (nothing changed, and why: shown too where the page has a place for it)
    const refuse = (why) => { announce(`Not merged: ${why}`); images?.say(`Not merged: ${why}`); };
    const both = keepsAttachments(cell.type) && keepsAttachments(below.type), own = both ? exactAttachments(cell) : null, theirs = both ? exactAttachments(below) : null;
    const m = mergeAttachments(own, theirs), clash = Object.keys(m.renames).length > 0;
    // (a Markdown cell and a raw cell whose attachments clash: refused. The merged cell takes the upper's type, so the
    //  raw text's reference would show the other cell's image once rendered as Markdown, and a raw text is never
    //  rewritten. Two raw cells: the texts have no references, kept as they are)
    if (cell.type !== below.type && clash) return refuse("a Markdown cell and a raw cell whose images share a name");
    let text;
    if (cell.type === "markdown") {
      if (clash && meta.metadata?.sagebrush?.myst && !myst) return refuse("this notebook's figures are still loading");
      text = mergedMarkdown(cell.ta.value, below.ta.value, m, Object.keys(own ?? {}), Object.keys(theirs ?? {}), below.type !== "markdown");
      if (text === null) return refuse("as one cell, their text or images would be shown differently");
    } else {
      // (a raw text is content whatever it is, spaces too)
      const raw = cell.type === "raw" || below.type === "raw";
      text = [cell.ta.value, below.ta.value].filter((s) => (raw ? s : s.trim())).join("\n");
    }
    if (theirs) putAttachments(cell, m.attachments);
    setText(cell, text);
    below.el.remove();
    forgetInteracts(cell.out); cell.out.textContent = ""; cell.time.textContent = "";
    autosize(cell.ta); paint(cell); relabel();
    if (cell.el.classList.contains("rendered")) renderMd(cell);
    if (chosen) select(cell);
    announce("Cells merged");
  }

  // Edit mode keys: run, leave, move between cells, indent, comment, split.
  function editKey(cell, e) {
    if (e.isTrusted && cell.type === "code" && !(isFallback() && e.key === "Tab")) warm();
    // (a key while a Tab's answer is still loading: the "loading" note goes, the answer then shows only if still due)
    if (!comp && !completer.hidden) closeCompleter();
    const ta = cell.ta, mod = e.ctrlKey || e.metaKey;
    if (comp?.cell === cell) {
      const n = comp.matches.length;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        comp.sel = (comp.sel + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
        return showCompleter();
      }
      if ((e.key === "Tab" || e.key === "Enter") && !e.shiftKey && !mod) {
        e.preventDefault();
        return acceptCompletion();
      }
      if (e.key === "Escape") {
        e.preventDefault();
        return closeCompleter();
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End" || e.key === "PageUp" || e.key === "PageDown") closeCompleter();
    }
    const done = () => e.preventDefault();
    if (e.key === "Enter" && (e.shiftKey || mod || e.altKey)) {
      done();
      run(cell, true);
      if (e.shiftKey) advance(cell);
      else if (e.altKey && !locked()) addCell("", { after: cell.el }, true);
    } else if (e.key === "Escape" || (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "m")) {
      done();
      select(cell); // command mode; Tab from there leaves the cell (no keyboard trap)
    } else if (locked()) {
      // nothing else changes a read-only notebook
    } else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      done();
      move(cell, e.key === "ArrowUp" ? -1 : 1);
    } else if (mod && (e.key === ";" || (e.shiftKey && (e.key === "-" || e.key === "_" || e.code === "Minus")))) {
      done();
      split(cell);
    } else if (mod && !e.shiftKey && e.key === "/") {
      done();
      editLines(ta, commentLines);
    } else if (mod && (e.key === "]" || e.key === "[")) {
      done();
      editLines(ta, e.key === "]" ? indentLines : dedentLines);
    } else if (e.key === "Tab" && e.shiftKey && !mod) {
      done();
      editLines(ta, dedentLines);
    } else if (e.key === "Tab" && !mod && !e.altKey) {
      done();
      const v = ta.value, s0 = ta.selectionStart, s1 = ta.selectionEnd;
      if (v.slice(s0, s1).includes("\n")) editLines(ta, indentLines);
      else if (cell.type === "code" && s0 === s1) tabComplete(cell);
      else indent();
    } else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !mod && !e.shiftKey && !e.altKey) {
      const up = e.key === "ArrowUp", to = up ? prevCell(cell) : nextCell(cell);
      if (to && atEdge(ta, up)) { done(); edit(to, up ? "end" : "start"); }
    } else if (e.key === "Enter" && cell.type === "code" && !e.isComposing) {
      // keep the indentation; one more level after a colon, one less after return/pass/...
      done();
      const v = ta.value, p = ta.selectionStart, line = v.slice(v.lastIndexOf("\n", p - 1) + 1, p);
      let ind = /^[ \t]*/.exec(line)[0];
      const atEol = ta.selectionEnd === (v.indexOf("\n", p) < 0 ? v.length : v.indexOf("\n", p));
      if (isMatlab() ? /^\s*(if|for|parfor|while|function|switch|case|otherwise|try|catch|else|elseif)\b(?!.*\bend\b)/.test(line) : isR() ? /\{\s*(#.*)?$/.test(line) : !isMagma() && /:\s*(#.*)?$/.test(line)) ind += isR() ? "  " : "    ";
      else if (atEol && /^\s*(return|pass|break|continue|raise)\b/.test(line)) ind = ind.slice(0, Math.max(0, ind.length - 4));
      document.execCommand("insertText", false, "\n" + ind);
    } else if (e.key === "Backspace" && !mod && !e.altKey && ta.selectionStart === ta.selectionEnd) {
      // in the leading spaces, back to the previous multiple of four
      const v = ta.value, p = ta.selectionStart, before = v.slice(v.lastIndexOf("\n", p - 1) + 1, p);
      if (before.length && /^ +$/.test(before)) {
        done();
        ta.setSelectionRange(p - (before.length % 4 || 4), p);
        document.execCommand("delete");
      }
    }
  }

  // Command mode keys, on the selected cell (or its rendered Markdown).
  let lastKey = "", lastKeyAt = 0, clip = null;
  const trash = [];
  const twice = (key) => { const t = performance.now(), hit = lastKey === key && t - lastKeyAt < 800; lastKey = hit ? "" : key; lastKeyAt = t; return hit; };
  function remove(cell, command = false) {
    const next = nextCell(cell) ?? prevCell(cell);
    trash.push({ el: cell.el, next: cell.el.nextElementSibling, prev: cell.el.previousElementSibling });
    if (trash.length > 50) trash.shift();
    if (comp?.cell === cell) closeCompleter();
    cell.el.remove();
    dropNew(cell);
    runOver(cell); // (a deleted cell's run, queued or under way, no longer counts)
    if (active === cell) activate(null);
    if (!cells().length) addCell("", null, true);
    else if (command) select(next);
    else edit(next);
    relabel();
    announce("Cell deleted" + (command ? "; Z undoes" : ""));
    // its names go; the cells reading them rerun
    if (reactive() && cell.type === "code") engine().remove([cell.id]);
  }
  function undelete() {
    const t = trash.pop();
    if (!t) return;
    if (t.next?.isConnected) t.next.before(t.el);
    else if (t.prev?.isConnected) t.prev.after(t.el);
    else cellsEl.appendChild(t.el);
    adoptInteracts(t.el); // (a widget its run drew while it was deleted)
    relabel();
    ensureBlocks(t.el.cell); // (one deleted while it was written in, its editor closed since)
    select(t.el.cell);
    announce("Cell restored");
    reactiveSync();
  }
  function paste(cell, above, e) {
    if (!clip) return;
    let at = cell, first = null;
    for (const c of above ? [...clip].reverse() : clip) {
      const n = addCell(c.code, above ? { before: (first ?? at).el } : { after: at.el }, false, c.type);
      if (c.attachments) putAttachments(n, c.attachments);
      store?.inputJournal?.pasteCell(e, n.id, n.ta.value);
      if (n.type === "markdown") renderMd(n);
      if (above) first = n; else at = n;
    }
    select(above ? first : at);
  }
  cellsEl.addEventListener("keydown", (e) => {
    const cell = e.target.closest?.(".cell")?.cell;
    if (!cell || (e.target !== cell.el && e.target !== cell.md)) return;
    // (command mode: a key that lands on a code cell, the one selected after it)
    if (e.isTrusted) queueMicrotask(() => { if (active?.type === "code") warm(); });
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === "Enter" && (e.shiftKey || mod || e.altKey)) {
      e.preventDefault();
      run(cell, true);
      if (e.shiftKey) advance(cell);
      else if (e.altKey && !locked()) addCell("", { after: cell.el }, true);
      return;
    }
    if (mod) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const ro = locked();
    if (e.altKey) {
      if (!ro && (key === "ArrowUp" || key === "ArrowDown")) { e.preventDefault(); move(cell, key === "ArrowUp" ? -1 : 1); }
      return;
    }
    switch (key) {
      case "Enter": if (ro) return; if (cell.el.classList.contains("rendered")) editMd(cell); else edit(cell); break;
      case "ArrowUp": case "k": select(prevCell(cell) ?? cell); break;
      case "ArrowDown": case "j": select(nextCell(cell) ?? cell); break;
      case "c": clip = [copyOf(cell)]; announce("Cell copied"); break;
      case "i": if (twice("i")) interrupt(); break;
      case "0": if (twice("0")) api.restart(); break;
      case "h": keysDlg.showModal(); break;
      default:
        if (ro) return;
        switch (key) {
          case "a": select(addCell("", { before: cell.el })); break;
          case "b": select(addCell("", { after: cell.el })); break;
          case "d": if (twice("d")) remove(cell, true); break;
          case "z": undelete(); break;
          case "x": clip = [copyOf(cell)]; remove(cell, true); break;
          case "v": paste(cell, e.shiftKey, e); break;
          case "m": if (e.shiftKey) merge(cell); else if (cell.type !== "markdown") { setType(cell, "markdown"); schedule(); select(cell); } break;
          case "y": if (cell.type !== "code") { setType(cell, "code"); schedule(); select(cell); } break;
          case "r": if (cell.type !== "raw") { setType(cell, "raw"); schedule(); select(cell); } break;
          default: return;
        }
    }
    e.preventDefault();
  });

  // Drag a cell by its prompt (or the ⠿ in its toolbar) to move it.
  let dragCell = null;
  function dropBefore(y) {
    for (const c of cells()) { const r = c.el.getBoundingClientRect(); if (y < r.top + r.height / 2) return c.el; }
    return null;
  }
  function endDrag() {
    dragCell?.el.classList.remove("dragging");
    dragCell = null;
    dropline.hidden = true;
  }
  cellsEl.addEventListener("dragstart", (e) => {
    const cell = !locked() && e.target.closest?.(".gutter, .drag") && e.target.closest(".cell")?.cell;
    if (!cell) return; // e.g. text dragged out of an editor
    dragCell = cell;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", cell.ta.value);
    e.dataTransfer.setDragImage(cell.el, 30, 16);
    requestAnimationFrame(() => { if (dragCell === cell) cell.el.classList.add("dragging"); }); // (the drag may be over by then)
  });
  cellsEl.addEventListener("dragover", (e) => {
    if (!dragCell) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const before = dropBefore(e.clientY), box = cellsEl.getBoundingClientRect();
    const y = before ? before.getBoundingClientRect().top : cellsEl.lastElementChild.getBoundingClientRect().bottom;
    Object.assign(dropline.style, { top: `${y + scrollY - 2}px`, left: `${box.left + scrollX}px`, width: `${box.width}px` });
    dropline.hidden = false;
  });
  // (seen before a Markdown cell's own editor sees it, which would take the dragged cell's text in)
  cellsEl.addEventListener("drop", (e) => {
    if (!dragCell) return;
    e.preventDefault();
    e.stopPropagation();
    const cell = dragCell, before = dropBefore(e.clientY);
    endDrag();
    if (before === cell.el || before === cell.el.nextElementSibling) return;
    if (before) before.before(cell.el); else cellsEl.appendChild(cell.el);
    relabel();
    reactiveSync();
    select(cell);
    announce(`Moved to position ${cell.position ?? index(cell) + 1}`);
  }, true);
  cellsEl.addEventListener("dragend", endDrag);

  // ---------------------------------------------------------- Markdown cells
  // An image pasted or dropped into a Markdown cell (#1872): saved by the host as a workspace file (image-store.ts's
  // rules: PNG, JPEG, GIF or WebP by their bytes, within the cap, an exclusive create), then referred to by an
  // attachment entry {"sagebrush/file": path} and `![image](attachment:<name>)` at the caret: Jupyter's own form,
  // so the source never changes on export (which embeds the bytes) or import. A paste that also has text (a
  // document's selection) keeps its text: the editor pastes it, as before.
  function takeImages(cell, e) {
    if (!images || locked() || cell.type !== "markdown") return;
    const dt = e.type === "paste" ? e.clipboardData : e.dataTransfer;
    const files = dt ? [...dt.files] : [];
    if (!files.length) return;
    if (!(e.type === "paste" && dt.getData("text/plain"))) { e.preventDefault(); e.stopPropagation(); }
    // (a paste's screen scale, read when it is made: a screenshot has that many pixels per CSS pixel; a dropped file
    //  isn't a screenshot of this screen and keeps its pixel size: null)
    void addImages(cell, files, e.type === "paste" ? (window.devicePixelRatio || 1) : null);
  }
  async function addImages(cell, files, scale = null) {
    if (files.length > IMAGES_AT_ONCE) return images.say(IMAGE_COPY.tooMany);
    const lines = [];
    // (the cell pasted into still shown, still Markdown: another document loaded takes it out of the page)
    const still = () => cell.el.isConnected && cell.type === "markdown";
    for (const f of files) {
      // (the size first, from the file itself: nothing over the cap is read)
      if (f.size > IMAGE_BYTES_MAX) { images.say(IMAGE_COPY.refused("tooBig", f.size)); continue; }
      let u;
      try { u = new Uint8Array(await f.arrayBuffer()); } catch { images.say(IMAGE_COPY.refused("read")); continue; }
      // (another document shown meanwhile, or this cell gone: nothing more saved, nothing put anywhere; checked just
      //  before save, with no wait between, so save() sees the document the paste was made in)
      if (!still()) return;
      const r = await images.save(u);
      if (!still()) return;
      if (heldWhy) return images.say(`The picture wasn't put in: ${heldWhy}`);
      if (!r || !("path" in r)) { images.say(r?.refused === "noPlace" ? IMAGE_COPY.noPlace : IMAGE_COPY.refused(r?.refused ?? "other", u.length)); continue; }
      const name = r.path.slice(r.path.lastIndexOf("/") + 1);
      imageUrls.put(r.path, u);
      cell.attachments = { ...(cell.attachments ?? {}), [name]: { [FILE_KEY]: r.path } };
      lines.push(imageLine(name, r.path, u, scale));
    }
    // (the cell may have gone, or stopped being Markdown, while the images were saved: the files stay, nothing is
    //  written into another cell)
    if (!lines.length || !still()) return;
    insertMd(cell, lines.join("\n\n"));
  }
  // The Markdown for a pasted image: Jupyter's `![image](attachment:<name>)`, or for a paste made on a HiDPI screen
  // (scale, its devicePixelRatio when pasted, above 1) `<img src="attachment:<name>" alt="image" width="<w>">`, w its
  // pixel width over that scale, so a screenshot shows at the size it was copied at on any screen (on a 2x screen it
  // has twice the pixels of what was seen). Jupyter takes that form too. The width is read from the file's header,
  // never decoded (so the decode limits hold and pastes keep their order); a header that can't be read keeps the
  // plain form. A pasted PNG whose density says it was taken at 2x, 3x or 4x (pngScale) is scaled by that when it's
  // more than the screen's: a Retina screenshot pasted on a 1x screen shows at the size it was copied at too. (Without
  // that, the pasted bytes don't say which screen they were captured on: a 1x screenshot pasted on a 2x screen shows
  // at half its size, inherent to this rule, as the coordinator ruled.) A dropped file (scale null) keeps its size.
  function imageLine(name, path, bytes, scale) {
    const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
    const type = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" }[ext];
    if (scale !== null) scale = Math.max(scale, type === "image/png" ? pngScale(bytes) : 1);
    if (scale > 1) {
      // (a size only for a picture whose bytes reach its format's end: one cut short keeps the plain form, its drawn
      //  size not to be counted on (a PNG cut after its header shows at 0 x 0; one cut in its data at its full size,
      //  part blank); bytes after the end, as a phone's motion photo's video, change nothing)
      const size = type && whole(type, bytes) ? imageSizeOf(type, bytes) : null;
      // (a JPEG or PNG turned by its EXIF orientation, 5 to 8, is shown a quarter turn round: its width is the stored
      //  height)
      const w = size && ((type === "image/jpeg" && jpegTurned(bytes)) || (type === "image/png" && pngTurned(bytes))) ? size.h : size?.w;
      if (w > 0) return `<img src="attachment:${name}" alt="image" width="${Math.max(1, Math.round(w / scale))}">`;
    }
    return `![image](attachment:${name})`;
  }
  // The screen scale a PNG's density (its pHYs chunk, before its image data) says it was captured at: 2, 3 or 4 for
  // 144, 216 or 288 dots per inch (72 a scale, as macOS writes a Retina screenshot's), its pixels a meter that
  // density's to the nearest one (5669 or 5670 for 144), its unit meters, the same both ways; else 1 (none, 72 dpi,
  // Windows' 96, any other density).
  function pngScale(b) {
    const u32 = (i) => b[i] * 16777216 + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]);
    for (let i = 8; i + 8 <= b.length; ) {
      const len = u32(i), t = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
      if (t === "IDAT" || t === "IEND") break;
      if (t === "pHYs" && len === 9 && i + 17 <= b.length) {
        const x = u32(i + 8), k = [2, 3, 4].find((k) => Math.abs(x - (72 * k) / 0.0254) < 1);
        return x === u32(i + 12) && b[i + 16] === 1 && k ? k : 1;
      }
      i += 12 + len;
    }
    return 1;
  }
  // Whether a picture's bytes reach its format's end, read from its structure without decoding it (anything after
  // the end allowed, as browsers allow it): a PNG's chunks, by their lengths, to IEND; a JPEG's segments to its scan,
  // its markers in order, each segment by its length, to its end of image (FF D9) (coded data can't hold FF D9; a thumbnail's or a comment's is inside a segment);
  // a GIF's blocks to its trailer (3B); a WebP's RIFF length all there.
  function whole(type, b) {
    const n = b.length, u16 = (i) => (b[i] << 8) | b[i + 1];
    if (type === "image/png") {
      for (let i = 8; i + 8 <= n; ) {
        const len = b[i] * 16777216 + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]);
        if (b[i + 4] === 0x49 && b[i + 5] === 0x45 && b[i + 6] === 0x4e && b[i + 7] === 0x44) return i + 12 + len <= n;
        i += 12 + len;
      }
      return false;
    }
    if (type === "image/jpeg") {
      // (as a decoder reads it: stray bytes and fill bytes passed over, standalone markers (TEM, RST) taken alone, each
      //  segment by its length, a COM's bytes included; after a scan's header, its coded data up to the next marker,
      //  FF 00 and RST being data; whole at a marker FF D9 so found)
      for (let i = 2; i + 1 < n; ) {
        if (b[i] !== 0xff) { i++; continue; }
        const m = b[i + 1];
        if (m === 0xff) { i++; continue; }
        if (m === 0xd9) return true;
        if (m === 0x00 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
        if (i + 4 > n) return false;
        i += 2 + u16(i + 2);
        if (m === 0xda) while (i + 1 < n && !(b[i] === 0xff && b[i + 1] !== 0x00 && b[i + 1] !== 0xff && !(b[i + 1] >= 0xd0 && b[i + 1] <= 0xd7))) i++;
      }
      return false;
    }
    if (type === "image/gif") {
      // (its header and screen, then its global color table if it has one)
      let i = 13 + (n > 10 && b[10] & 0x80 ? 3 << ((b[10] & 7) + 1) : 0);
      const blocks = () => { while (i < n && b[i] !== 0) i += b[i] + 1; i++; };
      while (i < n) {
        if (b[i] === 0x3b) return true;
        if (b[i] === 0x21) { i += 2; blocks(); }
        else if (b[i] === 0x2c) { const flags = b[i + 9]; i += 10 + (flags & 0x80 ? 3 << ((flags & 7) + 1) : 0) + 1; blocks(); }
        else return false;
      }
      return false;
    }
    if (type === "image/webp") return n >= 12 && (b[4] | (b[5] << 8) | (b[6] << 16)) + b[7] * 16777216 + 8 <= n;
    return false;
  }
  // Whether a JPEG's EXIF orientation (APP1 "Exif", tag 0x0112) turns it a quarter turn (values 5 to 8), as browsers
  // draw it; false for none or anything that can't be read.
  function jpegTurned(b) {
    if (b[0] !== 0xff || b[1] !== 0xd8) return false;
    for (let i = 2; i + 4 < b.length; ) {
      if (b[i] !== 0xff) return false;
      const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
      if (m === 0xff) { i++; continue; } // (a fill byte before a marker, as JPEG allows)
      if (m === 0xda || m === 0xd9) return false;
      if (m === 0xe1 && String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]) === "Exif") return exifTurned(b, i + 10, i + 2 + len);
      i += 2 + len;
    }
    return false;
  }
  // (a PNG's EXIF orientation, its eXIf chunk before its image data, as browsers read it: 5 to 8, a quarter turn;
  //  a chunk whose CRC doesn't match is passed over, as a browser does, the picture shown as stored)
  function pngTurned(b) {
    const u32 = (i) => b[i] * 16777216 + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]);
    for (let i = 8; i + 8 <= b.length; ) {
      const len = u32(i), t = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
      if (t === "IDAT" || t === "IEND") return false;
      if (t === "eXIf") return i + 12 + len <= b.length && crc32(b.subarray(i + 4, i + 8 + len)) === u32(i + 8 + len) && exifTurned(b, i + 8, i + 8 + len);
      i += 12 + len;
    }
    return false;
  }
  let crcTable = null;
  function crc32(u) {
    crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    let c = 0xffffffff;
    for (const v of u) c = crcTable[(c ^ v) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  // (whether the EXIF (TIFF) data from t to end says a quarter turn: its orientation, 5 to 8, as browsers read it:
  //  under a TIFF header (II*0 or MM0*), one value of type SHORT; anything else, not turned)
  function exifTurned(b, t, end) {
    const le = b[t] === 0x49 && b[t + 1] === 0x49 && b[t + 2] === 42 && b[t + 3] === 0;
    if (!le && !(b[t] === 0x4d && b[t + 1] === 0x4d && b[t + 2] === 0 && b[t + 3] === 42)) return false;
    const u16 = (o) => (le ? b[t + o] | (b[t + o + 1] << 8) : (b[t + o] << 8) | b[t + o + 1]);
    const u32 = (o) => (le ? (b[t + o] | (b[t + o + 1] << 8) | (b[t + o + 2] << 16)) + b[t + o + 3] * 16777216 : b[t + o] * 16777216 + ((b[t + o + 1] << 16) | (b[t + o + 2] << 8) | b[t + o + 3]));
    const ifd = u32(4);
    if (t + ifd + 2 > end) return false;
    for (let k = 0, n = u16(ifd); k < n; k++) {
      const e = ifd + 2 + k * 12;
      if (t + e + 12 > end) return false;
      if (u16(e) === 0x0112) { const v = u16(e + 8); return u16(e + 2) === 3 && u32(e + 4) === 1 && v >= 5 && v <= 8; }
    }
    return false;
  }
  // Markdown put into a cell as the person would type it: at the caret of the block or editor being written in, else
  // after the cell's text (kept as it is, every space of it), then drawn; an input event, so it is saved and recorded.
  function insertMd(cell, text) {
    if (cell.blocks?.editor) return cell.blocks.insert(text);
    const field = cell.blocks?.field ?? (cell.el.classList.contains("rendered") ? null : cell.ta);
    if (field && field.isConnected) {
      // (an image is a paragraph of its own: a blank line before and after it, unless the caret is already there)
      const a = field.selectionStart, b = field.selectionEnd, v = field.value;
      const before = a === 0 || v.slice(0, a).endsWith("\n\n") ? "" : v.slice(0, a).endsWith("\n") ? "\n" : "\n\n";
      const after = b === v.length || v.slice(b).startsWith("\n\n") ? "" : v.slice(b).startsWith("\n") ? "\n" : "\n\n";
      field.setRangeText(before + text + after, a, b, "end");
      field.dispatchEvent(new Event("input"));
      return;
    }
    const v = cell.ta.value;
    setText(cell, (v ? v + (v.endsWith("\n\n") ? "" : v.endsWith("\n") ? "\n" : "\n\n") : "") + text);
    cell.ta.dispatchEvent(new Event("input"));
    if (cell.el.classList.contains("rendered")) void renderMd(cell);
  }
  function setType(cell, type, labelNow = true) {
    // raw cells (nbformat's): text kept as it is, never run
    cell.type = type === "markdown" || type === "raw" ? type : "code";
    cell.el.classList.toggle("markdown", cell.type === "markdown");
    cell.el.classList.toggle("raw", cell.type === "raw");
    cell.el.classList.remove("rendered");
    setPrompt(cell, cell.type !== "code" ? "" : "[ ]");
    cell.runb.title = cell.type === "markdown" ? "Show the text (Shift+Enter)" : cell.type === "raw" ? "Raw text: not run" : "Run (Shift+Enter)";
    cell.typeSel.value = cell.type;
    if (cell.type !== "code") { clearProblem(cell); forgetInteracts(cell.out); cell.out.textContent = ""; clearTiming(cell); freshen(cell); }
    // (a Markdown cell being written is blocks; one about to be shown rendered,
    // as a notebook's are when it opens, is not made blocks first)
    if (cell.type === "markdown") queueMicrotask(() => ensureBlocks(cell));
    else closeBlocks(cell);
    showManual(cell);
    paint(cell);
    if (labelNow) relabel();
  }
  // Highlight fenced Python/Sage (MATLAB, Magma, R) code in Markdown as in code cells.
  const mdHighlight = (code, lang) => (/^(matlab|m)$/i.test(lang ?? "") || (!lang && isMatlab()) ? highlightMatlab(code).replace(/\n$/, "")
    : /^(magma|mag)$/i.test(lang ?? "") || (!lang && isMagma()) ? highlightMagma(code).replace(/\n$/, "")
    : /^r$/i.test(lang ?? "") || (!lang && isR()) ? highlightR(code).replace(/\n$/, "")
    : !lang || /^(python|py|python3|sage|ipython)$/i.test(lang) ? highlight(code, /sage/i.test(lang) || (!lang && isSage())).replace(/\n$/, "") : null);
  // (a fence the selection is in (a caret inside it, or a range over some of its text) isn't drawn again while it is:
  // its nodes, and so the selection and the browser's state for it, stay as they are; it is drawn in the notebook's
  // language once the selection leaves it)
  const staleFences = new Set();
  function fenceCovered(code) {
    const sel = document.getSelection();
    for (let i = 0; i < (sel?.rangeCount ?? 0); i++) {
      const r = sel.getRangeAt(i);
      if (r.collapsed ? code.contains(r.startContainer) : r.intersectsNode(code)) return true;
    }
    return false;
  }
  function paintFence(code) {
    const src = code.textContent, html = mdHighlight(src, "") ?? esc(src);
    code.innerHTML = html;
  }
  function rehighlightFences(root) {
    for (const code of root.querySelectorAll("pre.code > code:not([data-lang])")) {
      if (fenceCovered(code)) staleFences.add(code);
      else paintFence(code);
    }
  }
  const onSelectionChange = () => {
    for (const code of staleFences) {
      if (!code.isConnected) staleFences.delete(code);
      else if (!fenceCovered(code)) { staleFences.delete(code); paintFence(code); }
    }
  };
  document.addEventListener("selectionchange", onSelectionChange);
  async function renderMd(cell) {
    closeBlocks(cell);
    // (a MyST notebook's index read first, an empty cell too: a cleared cell's targets and headings go from it)
    const mystHook = mystFor(cell);
    cell.md.innerHTML = cell.ta.value.trim() ? renderMarkdown(cell.ta.value, { highlight: mdHighlight, attachments: cell.attachments, fileImage, fileFolder, pixels, remote: remotePictures(), cocalcBlobs, myst: mystHook }) : '<p class="hc">Empty Markdown cell: double-click to edit.</p>';
    cell.el.classList.add("rendered");
    if (cell.md.querySelector(".math")) typesetMath(cell.md);
    schedule();
  }
  // (at: where it was double-clicked: that block, the caret there; nothing
  // moves, as the blocks are laid out as the text was shown)
  function editMd(cell, at) {
    cell.el.classList.remove("rendered");
    if (ensureBlocks(cell)) return cell.blocks.focus(at ?? "end");
    autosize(cell.ta);
    cell.ta.focus();
  }
  // A Markdown cell being written: its text as blocks (web/board/blocks.ts),
  // each shown rendered until it is clicked, then its own Markdown, as a
  // board's text is.  The cell's textarea keeps the text: what is saved,
  // merged, recorded and run; the blocks write to it, and follow it (paint).
  // (with the option on (web/mdedit/option.ts), in the new Markdown editor instead: md-editor.ts, fetched the first time a
  // cell is written in; the blocks until it is there. A MyST notebook keeps the blocks: they draw its directives)
  let mdModule = null, mdLoading = null, composing = false;
  const mdNew = new Set(); // (the cells open in it)
  for (const t of ["compositionstart", "compositionend"]) root.addEventListener(t, (e) => { composing = e.type === "compositionstart"; if (!composing && mdModule) setTimeout(swapBlocks, 0); }, true);
  function newEditor() {
    if (!mdWanted() || meta.metadata?.sagebrush?.myst) return null;
    mdLoading ??= fetchEditor(asset("sagebrush-mdeditor.js")).then((m) => { mdModule = m; swapBlocks(); }, () => { mdLoading = null; });
    return mdModule;
  }
  // (what is being written goes on in the new editor, its caret and focus too; never under an input method's work)
  function swapBlocks() {
    if (composing || locked() || !newEditor()) return;
    for (const cell of cells()) {
      const b = cell.blocks, f = b?.field;
      if (!b || b.editor) continue;
      const text = cell.ta.value; // (a block left drops an empty one at its end: the text stays as it was written)
      const at = f && document.activeElement === f && b.caretIn(text), past = b.past;
      closeBlocks(cell);
      if (cell.ta.value !== text) { setText(cell, text); cell.ta.dispatchEvent(new Event("input")); }
      if (openBlocks(cell, past) && at) cell.blocks.focus(at);
    }
  }
  function openNew(cell, module, past) {
    // (a cell deleted, or another notebook shown: its editor listens to nothing more)
    for (const c of mdNew) if (!c.el.isConnected) closeBlocks(c);
    const b = module.open({
      value: cell.ta.value, past, locked,
      placeholder: "Text: Markdown, with math: $x^2$",
      onChange: (v, how) => {
        if (locked() || how.refused) { queueMicrotask(() => { if (cell.blocks === b && b.value !== cell.ta.value) b.refuse(cell.ta.value); }); return; }
        store?.inputJournal?.typed(how, cell.id, b.editor.m.f);
        typed = true; cell.blocksText = v; setText(cell, v); cell.ta.dispatchEvent(new Event("input"));
      },
      onCaret: (e, at) => { if (!locked()) store?.inputJournal?.moved(e, cell.id, at); },
      onKey: (e) => mdKey(cell, e),
      onEdge: (up) => { const to = up ? prevCell(cell) : nextCell(cell); if (!to) return false; edit(to, up ? "end" : "start"); return true; },
      picture: (src) => cocalcBlobUrl(src, cocalcBlobs) ?? safeImage(src, { attachments: cell.attachments, fileImage, fileFolder, pixels, remote: false }),
      remote: remotePictures() === true,
      typeset: (el) => typesetMath(el),
    });
    mdNew.add(cell);
    return b;
  }
  const ensureBlocks = (cell) => (cell.type === "markdown" && !cell.el.classList.contains("rendered") && cell.el.isConnected ? openBlocks(cell) : cell.blocks);
  function openBlocks(cell, past) {
    if (cell.blocks || locked()) return cell.blocks;
    const module = newEditor(), b = module ? openNew(cell, module, past) : new BlockEditor(cell.ta.value, {
      render: (src) => renderMarkdown(src, { highlight: mdHighlight, attachments: cell.attachments, fileImage, fileFolder, pixels, remote: remotePictures(), cocalcBlobs, myst: mystFor(cell, true) }),
      typeset: (el) => typesetMath(el),
      highlight: (src) => highlightMarkdown(src, isSage()),
      placeholder: "Text: Markdown, with math: $x^2$",
      tabIndents: true,
      // (the person's own edit: the block editor's paste, a block split or joined, has no input event of its own, so it
      // counts as typed here, for the leave prompt)
      // (read-only (setReadOnly, an edit lock): nothing typed is taken, the blocks shown as the cell's text again)
      onChange: (v) => {
        if (locked()) { queueMicrotask(() => { if (cell.blocks && cell.blocks.value !== cell.ta.value) cell.blocks.value = cell.ta.value; }); return; }
        if (mdLoading && !mdModule) { // (the new editor on its way: its Undo goes back through what is typed until then)
          const p = (b.past ??= []);
          if (p.at(-1) !== cell.ta.value) p.push(cell.ta.value);
          p.push(v);
          if (p.length > 200) p.splice(0, p.length - 200);
        }
        typed = true; cell.blocksText = v; setText(cell, v); cell.ta.dispatchEvent(new Event("input"));
      },
      onKey: (e) => mdKey(cell, e),
      onBlockKey: (e, from, to) => { if (!locked()) store?.inputJournal?.blockKey(e, cell.id, from, to); },
      onEdge: (up) => { const to = up ? prevCell(cell) : nextCell(cell); if (!to) return false; edit(to, up ? "end" : "start"); return true; },
    });
    cell.blocks = b;
    cell.blocksText = cell.ta.value;
    cell.ta.closest(".ed").before(b.el);
    cell.el.classList.add("blocks");
    b.settled?.();
    return b;
  }
  // (a cell taken off the page: its new editor listens to nothing more, its menu gone; undelete opens it again)
  const dropNew = (cell) => { if (mdNew.has(cell)) closeBlocks(cell); };
  function closeBlocks(cell) {
    if (!cell.blocks) return;
    if (mdNew.delete(cell)) cell.blocks.destroy();
    cell.blocks.el.remove();
    cell.blocks = cell.blocksText = null;
    cell.el.classList.remove("blocks");
  }
  // The notebook's keys in a block being written: Shift/Ctrl/Alt+Enter show
  // the text (and go on), Esc is command mode, Alt+↑/↓ move the cell.
  function mdKey(cell, e) {
    const mod = e.ctrlKey || e.metaKey;
    if (e.isComposing) return false; // (an input method's own)
    if (e.key === "Enter" && (e.shiftKey || mod || e.altKey)) {
      e.preventDefault();
      run(cell, true);
      if (e.shiftKey) advance(cell);
      else if (e.altKey && !locked()) addCell("", { after: cell.el }, true);
    } else if (e.key === "Escape" || (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "m")) {
      e.preventDefault();
      select(cell);
    } else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      move(cell, e.key === "ArrowUp" ? -1 : 1);
    } else return false;
    return true;
  }
  // Write in a cell: its blocks (Markdown) or its editor.
  function focusInput(cell, where = "end") {
    if (ensureBlocks(cell)) return cell.blocks.focus(where);
    cell.ta.focus();
    if (where === "start") cell.ta.setSelectionRange(0, 0);
  }

  // Keep the classic prompt across mode switches. In a reactive notebook only a structural edit
  // changes the number, never a run, a clear, or an execution count coming from another tab.
  function setPrompt(c, classic) {
    if (c.type !== "code") classic = "";
    c.classicPrompt = classic;
    const text = c.position == null ? classic : `[${c.position}]`;
    if (c.n.textContent !== text) c.n.textContent = text;
  }
  function countOfCell(c) {
    if (c.position != null) return c.position;
    // (a queued cell's count is the one it had, countText)
    const m = /\[(\d+)\]/.exec(countText(c));
    return m ? Number(m[1]) : null;
  }
  function relabel() {
    let n = 0;
    const numbered = reactive();
    cells().forEach((c, i) => {
      // Classic TimeTravel replay can also write the prompt directly.
      const classic = c.position == null ? c.n.textContent : c.classicPrompt;
      c.position = numbered && c.type === "code" ? ++n : null;
      c.n.classList.toggle("position", c.position != null);
      setPrompt(c, classic);
      const name = numbered && c.type !== "code" ? (c.type === "raw" ? "Raw cell" : "Markdown cell") : `Cell ${c.position ?? i + 1}`;
      c.el.setAttribute("aria-label", name + (!numbered && c.type === "markdown" ? " (Markdown)" : ""));
      c.md.setAttribute("aria-label", `${name} text`);
      c.ta.setAttribute("aria-label", numbered && c.type !== "code" ? `${name} text` : `${name} code`);
      c.runb.setAttribute("aria-label", numbered && c.type !== "code" ? `Show ${name}` : `Run cell ${c.position ?? i + 1}`);
      c.menuBtn.setAttribute("aria-label", `${name} actions`);
    });
    // A reader can precede its definition, so finish numbering before formatting any references.
    for (const span of cellsEl.querySelectorAll(".out > pre > .e")) span.sbRelabel?.();
    for (const c of cells()) if (c.problem) sayProblem(c);
  }
  // Move to the next cell, making one at the end.
  function advance(cell) {
    const next = nextCell(cell) ?? (locked() ? null : addCell("", { after: cell.el }));
    if (!next) return;
    if (next.el.classList.contains("rendered")) next.md.focus();
    else focusInput(next, "start");
    next.el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  function move(cell, d) {
    // (read-only or run-only: the cells stay in their order, whichever editor the keys came from)
    if (locked()) return;
    const sib = d < 0 ? cell.el.previousElementSibling : cell.el.nextElementSibling;
    if (!sib) return;
    const hadFocus = cell.el.contains(document.activeElement) ? document.activeElement : null;
    if (d < 0) sib.before(cell.el); else sib.after(cell.el);
    hadFocus?.focus();
    cell.el.scrollIntoView({ block: "nearest" });
    relabel();
    reactiveSync();
    announce(`Moved to position ${cell.position ?? index(cell) + 1}`);
  }

  // ---------------------------------------------------------- the cell menu
  let menuCell = null;
  function openMenu(cell) {
    if (menuCell === cell) return closeMenu(true);
    closeMenu(false);
    if (locked()) return; // (every item is an edit)
    menuCell = cell;
    const r = cell.menuBtn.getBoundingClientRect();
    menu.hidden = false;
    menu.style.top = `${r.bottom + scrollY + 4}px`;
    menu.style.left = `${Math.max(8, r.right + scrollX - menu.offsetWidth)}px`;
    cell.menuBtn.setAttribute("aria-expanded", "true");
    menu.querySelector('[data-m="type"]').textContent = cell.type === "markdown" ? "Change to Code" : "Change to Markdown";
    // (the reactive notebook: a manual cell never reruns automatically)
    const man = menu.querySelector('[data-m="manual"]');
    man.hidden = !reactive() || cell.type !== "code";
    man.setAttribute("role", "menuitemcheckbox");
    man.setAttribute("aria-checked", String(!!cell.metadata?.sagebrush?.manual));
    man.textContent = (cell.metadata?.sagebrush?.manual ? "✓ " : "") + "Run only by hand";
    menu.querySelector("button").focus();
  }
  function closeMenu(refocus) {
    if (!menuCell) return;
    menuCell.menuBtn.setAttribute("aria-expanded", "false");
    if (refocus) menuCell.menuBtn.focus();
    menu.hidden = true;
    menuCell = null;
  }
  menu.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || !menuCell) return;
    const cell = menuCell;
    closeMenu(false);
    switch (b.dataset.m) {
      case "above": return void addCell("", { before: cell.el }, true);
      case "below": return void addCell("", { after: cell.el }, true);
      case "up": move(cell, -1); return cell.menuBtn.focus();
      case "down": move(cell, 1); return cell.menuBtn.focus();
      case "type": setType(cell, cell.type === "markdown" ? "code" : "markdown"); schedule(); return focusInput(cell);
      case "split": return split(cell);
      case "clear": if (cell.type === "markdown") return focusInput(cell); forgetInteracts(cell.out); cell.out.textContent = ""; cell.time.textContent = ""; setPrompt(cell, "[ ]"); schedule(); return cell.ta.focus();
      case "delete": return remove(cell);
      case "manual": setManual(cell, !cell.metadata?.sagebrush?.manual); return cell.menuBtn.focus();
    }
  });
  menu.addEventListener("keydown", (e) => {
    const items = [...menu.querySelectorAll("button")];
    const i = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      items[e.key === "Home" ? 0 : items.length - 1].focus();
    } else if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      closeMenu(true);
    }
  });
  const onPointerDown = (e) => { if (menuCell && !menu.contains(e.target) && e.target !== menuCell.menuBtn) closeMenu(false); };
  document.addEventListener("pointerdown", onPointerDown);

  // ---------------------------------------------------------- the document
  // A document is {mode, cells: [{id, type?, code, outputs?, n?, attachments?, metadata?}], ...meta}.
  // A cell's metadata (nbformat's: tags, ...) is kept as it is.
  // (`timer`, for a run's own changes: something to save, at the run's end or on leaving, with no time set)
  const AFTER_RUN = -1, RESULTS_WAIT = 2000;
  let loading = false, timer = null, lastJson = null, store = null, unsubscribe = null, saveChain = Promise.resolve(), savesPending = 0, guarded = false, typed = false, attachSeq = 0, attaching = null, moveOver = null;
  // The document shown, from when it is loaded until another is (or it is
  // detached): what is known of it, which its saves keep to, even one still
  // waiting its turn when another document is shown (CORR-989-1).
  // - synced: the document last known to be the store's (loaded, received,
  //   or saved here): its revision and cells by id, the base of three-way
  //   merges with changes from elsewhere (stores.js: revisions)
  // - remoteSeen: documents applied from elsewhere so far: a save waiting
  //   its turn, made before one, is made again from what is here then, which
  //   has that change merged in, so it never writes the change back over
  //   (CORR-0B0-2); only while this document is the one shown
  let shown = { synced: null, remoteSeen: 0 };
  // (the page's: keeps a save of a document no longer shown that met a change made elsewhere)
  let detachedConflict = null;
  // (such saves the page couldn't keep, the latest of each showing: tried
  // again by saved(), which rejects while any is not kept; a save of
  // another document doesn't make them kept, CORR-E46-1.  Every keeping,
  // first or again, runs in turn with the saves (saveChain), so an older
  // one never lands after a newer one, CORR-900-1)
  const unkept = new Map();
  // (documents left with saves still to make, or not kept: at most
  // MAX_LEFT; past it, no other document is shown until they are, so what
  // is held for them is bounded, LIMIT-900-2)
  const MAX_LEFT = 4;
  const outstanding = new Set();
  const leftCount = () => new Set([...outstanding].filter((s) => s !== shown).map((s) => s.departure ?? s)).size;
  // ("left": how many, said whenever it may have changed: the page asks
  // before closing while there are any, their saves only here)
  const leftChanged = () => emit("left", leftCount());
  // (one whose save was busy stays outstanding until it is sent again: counted, asked about before closing)
  const leftSettled = (s) => { if (!s.inflight && !unkept.has(s) && !busy.has(s) && !failed.has(s)) { outstanding.delete(s); s.followers = s.last = null; } leftChanged(); };
  // (a save that failed, thrown or refused ("not saved: ..."), kept with ITS notebook, shown or left, with what it sent:
  // only a later save of that same notebook that succeeds clears it, never another notebook's; saved() sends a left one
  // again, and rejects, naming it, while any is still failed; a left one stays counted (LIMIT-900-2))
  const failed = new Map();
  // (documents whose unsaved edits were discarded (discardUnsaved): a save of theirs still out keeps nothing when it fails)
  const discarded = new WeakSet();
  // (the notebook last shown, let go while its cells stay on screen, until another is shown: `key` its showing, `st` its
  // store, `typed`)
  let onScreen = null;
  let failures = 0; // (each failure numbered: the later of two)
  function saveFailed(mine, st, sent, json, seq, afterMerge, autosaveId, error) {
    if (discarded.has(mine)) return;
    if ((failed.get(mine)?.seq ?? 0) > seq) return;
    failed.set(mine, { st, sent, json, seq, afterMerge, autosaveId, error, landed: landed.get(saveKey(st)) ?? 0, n: ++failures });
    outstanding.add(mine);
    // (its latest save: due again, also if what is shown was taken as stored meanwhile (applyRemote), else it would be
    // said not to be saved, and sent by nothing, until the next edit; so is the last text of a notebook left that is
    // shown again (follow), unless a save of its own is on its way, which answers for both)
    if (seq !== mine.saveSeq || (mine !== shown && (!mine.followers?.has(shown) || shown.inflight))) return;
    lastJson = null;
    if (mine !== shown && store) sendAgain(store);
  }
  // (what is shown is the text of a notebook left whose save failed: sent by itself, once, whether that save failed before
  // it was opened again or after, unless another that was left after it still has that text on its way)
  function sendAgain(s) {
    const me = shown;
    Promise.resolve().then(() => {
      if (shown !== me || store !== s || s.readOnly || me.inflight || [...outstanding].some((m) => m.followers?.has(me) && m.inflight && failed.get(m)?.seq !== m.saveSeq)) return;
      lastJson = null;
      if (!(timer > 0)) schedule(); // (AFTER_RUN, a cell under way, is no timer: it may wait for its input for long)
    });
  }
  // (whether a save of `mine` has nothing but what its notebook had stored when it was last read or saved)
  const nothingNew = (mine, { cells: list, mode: m, name, metadata }) => !!mine.synced && !failed.has(mine) && JSON.stringify(baseOf(m, list)) === JSON.stringify(mine.synced.doc) && name === mine.synced.meta?.name && same(metadata, mine.synced.meta?.metadata);
  function saveSucceeded(mine, seq) {
    aside.delete(mine);
    if (unkept.get(mine)?.why?.shown) unkept.delete(mine); // (an earlier text of it, refused, its copy not kept)
    if ((failed.get(mine)?.seq ?? Infinity) <= seq) failed.delete(mine);
  }
  // (`left`: of a notebook left, which stands until what it had is saved or kept (unsaved), whatever is said of the one
  // shown)
  const leftSays = (doc, why) => `not saved: ${doc.name ?? "a notebook"}, a notebook you left: ${why}`;
  const sayLeft = (doc, why) => emit("saved", leftSays(doc, why), { left: true });
  const unkeptSays = (doc, what, e) => `not saved: ${doc.name ?? "a notebook"} ${what}, and your changes to it couldn't be kept (${e?.message ?? e})`;
  // (`why`: absent for a conflict (changed elsewhere); for a save refused or failed again when sent once more,
  // { refused, message }, passed to the page so that what it names and says is what happened)
  const aside = new WeakMap(); // (a document whose last save was kept as a copy only, until one of it is made: saveFailure)
  async function keepDetached(key, doc, theirs, why = null) {
    if (discarded.has(key)) return;
    const what = why ? `couldn't be saved${why.shown ? "" : " after it was closed here"} (${why.refused ? "refused" : "failed"}: ${why.message})` : "changed elsewhere after it was closed here";
    try {
      if (!detachedConflict) throw new Error(`${what}, and not kept`);
      await detachedConflict(doc, theirs, key, why);
      aside.set(key, new Error(`${doc.name ?? "a notebook"} ${what}: your changes are in a copy`));
      unkept.delete(key);
      leftSettled(key);
      guard();
    } catch (e) {
      unkept.set(key, { doc, theirs, why, error: e ?? new Error("not kept"), says: unkeptSays(doc, what, e) });
      outstanding.add(key);
      leftChanged();
      guard();
      emit("saved", unkeptSays(doc, what, e), { left: !(why?.shown && key === shown) });
    }
  }
  const cellType = (c) => (c.type === "markdown" || c.type === "raw" ? c.type : "code");
  // A move changes execution_count alone. Don't replace or mark a local result stale on that account.
  // (the order of an object's keys has no meaning in JSON: an output another program wrote is the same output, #15134)
  // (no recursion, as a file's metadata may nest thousands deep; `todo`: texts to write, and values, each in an array)
  const sortedJSON = (value) => {
    const todo = [[value]], flat = (x) => !x || typeof x !== "object";
    let out = "";
    while (todo.length) {
      const x = todo.pop();
      if (typeof x === "string") { out += x; continue; }
      const v = x[0];
      if (flat(v)) { out += JSON.stringify(v) ?? "null"; continue; }
      if (Array.isArray(v)) {
        if (v.every(flat)) { out += JSON.stringify(v); continue; }
        todo.push("]");
        for (let i = v.length - 1; i >= 0; i--) todo.push([v[i]], i ? "," : "[");
      } else {
        const keys = Object.keys(v).filter((k) => v[k] !== undefined).sort();
        todo.push("}");
        for (let i = keys.length - 1; i >= 0; i--) todo.push([v[keys[i]]], (i ? "," : "") + JSON.stringify(keys[i]) + ":");
        out += "{";
      }
    }
    return out;
  };
  // Compare what a notebook shows, without changing the outputs saved to disk.
  // Jupyter may split a text into lines and one stream into several messages.
  // JSON arrays (including +json displays) and traceback lines are data.
  function outputKey(outs = [], numbered = reactive(), svg) {
    const outputs = [];
    for (const { id, transient, ...o } of outs) {
      if (numbered) {
        if (o.output_type === "execute_result") o.execution_count = null;
        else delete o.execution_count;
      }
      if (o.data) {
        o.metadata ??= {};
        o.data = Object.fromEntries(Object.entries(o.data).map(([mime, value]) => {
          const v = Array.isArray(value) && !isJsonMime(mime) ? joinText(value) : value;
          return [mime, svg && mime === "image/svg+xml" && typeof v === "string" ? svg(v) : v];
        }));
      }
      if (!o.data && o.metadata && !Object.keys(o.metadata).length) delete o.metadata;
      if (Array.isArray(o.text)) o.text = joinText(o.text);
      if (o.output_type === "stream" && !o.metadata) {
        const last = outputs.at(-1);
        if (last?.output_type === "stream" && !last.metadata && last.name === o.name) {
          last.text += o.text;
          continue;
        }
      }
      outputs.push(o);
    }
    return sortedJSON(outputs);
  }
  // (the numbers JSON doesn't keep marked in the attachments and the metadata (src/exact-json.ts), so that they are
  //  compared and merged exactly, and an attachment's never as a change of the metadata, where its notes are)
  const cellKey = (c) => ({ code: c.code ?? "", attachments: markedAttachments(c), outputs: outputKey(c.outputs ?? []), type: cellType(c), metadata: JSON.stringify(exactMetadata(c.metadata)), ms: c.ms ?? null });
  // (`doc`: the versioned part of that document, exactly: the base a version of what is typed here is merged from
  // (web/notebook/history.js record), so a change the history has and this page doesn't show yet is never recorded
  // back out)
  const baseOf = (m, list) => ({ mode: m, cells: (list ?? []).map((c) => ({ id: c.id, code: c.code ?? "", ...(keepsAttachments(c.type) ? { type: c.type } : {}), ...(keepsAttachments(c.type) && c.attachments ? { attachments: c.attachments, ...((numbers) => (numbers ? { numbers } : {}))(attachmentNotes(c)) } : {}) })) });
  // A revision can have independent cell and result counts, or none. Remember just the
  // numbers beside the merge keys, without retaining another copy of the output bundles.
  const countsOf = (c) => ({ n: c.n ?? null, results: c.outputs?.map((o) => o.execution_count) });
  const syncedOf = (rev, { cells: list, mode: m, rev: _r, baseRev: _b, ...rest }, stored = list) => ({
    meta: rest, rev, cells: new Map((list ?? []).map((c, i) => [c.id, { ...cellKey(c), ...countsOf(stored[i] ?? c) }])), doc: baseOf(m, list),
  });
  // How this notebook's figures are shown (the page's Figures choice, in every language): "auto" (an SVG, or a sharp
  // PNG for one whose SVG would be over 1 MiB), "svg" or "png"; kept in the notebook's metadata, sagebrush.figures,
  // only when it isn't "auto", and given to the interpreter with each run (lib/_graphics.py figures).
  const FIGURES = ["auto", "svg", "png"];
  function figures() {
    const f = meta.metadata?.sagebrush?.figures;
    return FIGURES.includes(f) ? f : "auto";
  }
  // m with sagebrush.figures set to f in its metadata (undefined: removed), and no empty metadata left; m itself unchanged
  function withFigures(m, f) {
    const { metadata, ...r } = m;
    const md = withMark(metadata, "figures", f);
    return md ? { ...r, metadata: md } : r;
  }
  function setFigures(f) {
    if (!FIGURES.includes(f) || f === figures()) return;
    meta = withFigures(meta, f === "auto" ? undefined : f);
    gateCfg = null;
    schedule();
  }
  // Keep the departure snapshot for recovery only. Each late write changes just the completed
  // cell in the current record, preserving edits, other results and unrelated cell metadata.
  const resultOf = (c) => ({ code: c.ta.value, outputs: cellOutputs(c), n: countOfCell(c)?.toString() ?? null });
  // Imported counts can be numbers. A textarea normalizes line endings before Run all sees the blank.
  const countKey = (n) => n?.toString() ?? null;
  const sameCode = (a = "", b = "") => a === b || (!a.trim() && !b.trim()) ||
    a.replace(/\r\n?/g, "\n") === b.replace(/\r\n?/g, "\n");
  const sameInput = (code, language, executed) => language === executed.mode && sameCode(code, executed.code);
  const unchangedSince = (c, executed, before) => c?.type === "code" && !c.execs && sameInput(c.ta.value, mode, executed) &&
    (!before || sameResult(resultOf(c), before, executed.numbered));
  // A run that ended after its notebook was opened again: not for a cell run again since, as that run is the newer one,
  // whatever it printed.  (Run all clearing a blank of the notebook still open asks unchangedSince: `c` ran before it.)
  const acceptsRun = (c, executed, before) => !c?.ranHere && unchangedSince(c, executed, before);
  const currentRun = (k, id, executed) => k?.lastCellRun?.get(id) === executed.token;
  function forgetRun(k, id) {
    k?.ran?.delete(id);
    k?.ended?.delete(id);
    k?.reactive?.staleFromElsewhere(id);
  }
  // A reactive prompt and its execute_result counts describe layout, not run order.
  const sameResult = (target, before, numbered = false) => sameCode(target.code, before.code) &&
    (numbered || countKey(target.n) === countKey(before.n)) &&
    outputKey(target.outputs ?? [], numbered) === outputKey(before.outputs ?? [], numbered);
  // A rerun can leave before its predecessor commits. Compare against the
  // same result that the queued departure save carries, even after reopening.
  const withLateResult = (mine, doc) => mine.mergeLate?.(doc) ?? doc;
  function saveParked(mine, cell, result, k) {
    const { st } = mine.left;
    const doc = withLateResult(mine, mine.left.doc);
    const current = () => !discarded.has(mine) && currentRun(k, cell.id, result.executed);
    function release() {
      result.pending = false;
      if (k.parked?.get(cell.id) !== result) return;
      dropParked(result);
      k.parked.delete(cell.id);
      if (currentRun(k, cell.id, result.executed)) forgetRun(k, cell.id);
    }
    if (!current()) return release();
    const targetOf = (d) => d.cells.find((c) => c.id === cell.id && cellType(c) === "code");
    let before = targetOf(doc);
    if (!before || !sameInput(before.code, doc.mode, result.executed)) return release();
    if (result.blank) {
      if (!sameResult(before, result.blank)) return;
      if (before.n === null && !before.outputs.length && sbOf(before).failed !== true && (sbOf(before).hostOutputs === true) === result.host) return;
    }
    // The interpreter still advances in reactive mode, but the document uses code positions.
    const numbered = result.executed.numbered;
    const outputs = result.blank ? [] : saveOutputs(cell.out, result.n);
    const merge = (current) => {
      const i = current.cells.findIndex((c) => c.id === cell.id && cellType(c) === "code");
      // Don't replace a newer run or apply the result to a different cell.
      const target = current.cells[i];
      if (!target || !sameInput(target.code, current.mode, result.executed) || !sameResult(target, before, numbered)) return null;
      const n = numbered ? current.cells.slice(0, i + 1).filter((c) => cellType(c) === "code").length : result.n;
      const updated = { ...target, n: countKey(n), outputs: numbered ? outputs.map((o) =>
        o.output_type === "execute_result" ? { ...o, execution_count: n } : o) : outputs };
      setFailed(updated, result.failed);
      setHostOutputs(updated, result.host);
      if (!updated.metadata) delete updated.metadata;
      if (!result.blank && !result.interrupted) rememberTime(updated, result.ms);
      return { ...current, cells: current.cells.map((c, j) => j === i ? updated : c) };
    };
    const next = merge(doc);
    if (!next) return release();
    mine.left.doc = next;
    // Do not let showParked publish this result before the reopened writer has checked
    // the current revision. Its opening read may itself have missed a concurrent save.
    result.pending = true;
    const opening = attaching?.store.id === doc.id ? attaching : null;
    if (opening) opening.late = true;
    const destination = { id: doc.id, late: true, async save() {
      if (opening) await opening.done;
      // The predecessor may have committed while this save waited in the queue.
      before = targetOf(withLateResult(mine, doc));
      const writer = store?.id === doc.id ? store : st;
      // (one let go that still has saves to wait for, those queued behind this one, still writes: waiting for it to be
      // done would be waiting for them, and they for this. A release meanwhile waits for this one too)
      const turn = writer.queued?.(true) ?? null, reopen = writer.journaled && writer.released && !turn;
      try {
        if (reopen) await writer.draining;
        const opts = { patches: writer.patches, recover: reopen ? () => writer.load() : null, turn };
        return await saveResult(writer, opts);
      } finally {
        if (result.pending) release();
        turn?.();
        // (a save queued behind this one meanwhile (one that failed before, sent again by saved()) is waited for by the
        // release, and waits for this: it lets go after that one)
        if (reopen) {
          const gone = writer.release();
          if (writer.saving) gone.catch(() => {}); else await gone;
        }
      }
    } };
    function liveTarget() {
      const c = cellById(cell.id);
      return (!result.blank || !reactive()) && acceptsRun(c, result.executed, before) ? c : null;
    }
    async function saveResult(writer, opts) {
      const editor = store === writer ? shown : null;
      for (;;) {
        let proposed;
        const out = await writer.updateExisting((record) => {
          if (!current() || (store === writer && !liveTarget())) return null;
          proposed = merge(record);
          return proposed;
        }, opts);
        if (!current() && !out?.saved) return;
        if (out?.conflict) {
          // A concurrent edit won the compare and swap. Re-read and recheck the original
          // result so an unrelated edit survives alongside the clear. A failed match is final.
          if (result.blank && proposed && out.conflict.rev > (proposed.rev ?? 0)) continue;
          if (store === writer) applyRemote(out.conflict);
          return result.blank ? undefined : out;
        }
        if (out?.rev === undefined || !out.saved) return out;
        // A retry can succeed after the first failure released the parked nodes.
        if (!result.blank && !result.pending && current()) {
          k.parked.set(cell.id, result);
          k.ran.add(cell.id);
          k.ended.set(cell.id, result.end);
        }
        result.rev = out.rev;
        result.pending = false;
        if (store !== writer) {
          if (result.blank && current()) forgetRun(k, cell.id);
        } else {
          const c = liveTarget();
          if (result.blank) {
            if (c && current()) execCell(c, "");
          } else if (kernel?.parked?.get(cell.id) === result) {
            kernel.parked.delete(cell.id);
            if (c) showResult(c, result);
            else {
              dropParked(result);
              if (!cellById(cell.id)?.execs) forgetRun(k, cell.id);
            }
          } else if (c && kernel !== k) {
            // Reopened with another interpreter: shown as well, but stale, as this one never ran it. Left out, the
            // next save would write the cell as shown, without the result, over the record.
            forgetRun(kernel, cell.id);
            result.shown = true;
            showResult(c, result);
          }
          // A save queued behind this write must take a fresh snapshot, including edits
          // made while the write was in flight. Leave the editor's autosave pending.
          shown.remoteSeen++;
        }
        // A rerun can leave while this write is already committing. Its queued save
        // still derives from this editor. Advance only across our own revision.
        if (editor && proposed.rev === editor.synced.rev && (!out.doc ||
            JSON.stringify(baseOf(out.doc.mode, out.doc.cells)) === JSON.stringify(editor.synced.doc))) {
          const saved = proposed.cells.find((item) => item.id === cell.id);
          // Saves are serialized, so only this write can straddle departure.
          // Advance queued snapshots along with the revision, but only for
          // the same input and unchanged result, just as for the record.
          if (editor !== shown) editor.mergeLate = merge;
          editor.synced.rev = out.rev;
          editor.synced.cells.set(cell.id, { ...cellKey(saved), ...countsOf(saved) });
        }
        return out;
      }
    }
    // Serialize with the edits, but give each cell write its own retry state. It cannot
    // supersede a whole document (or another cell), even when it succeeds.
    queueSave({ departure: mine, release }, destination, next, JSON.stringify(next));
    const pending = unsettled.get(doc.id);
    lateSaves.set(doc.id, pending);
    pending.then(() => { if (lateSaves.get(doc.id) === pending) lateSaves.delete(doc.id); });
  }
  // A journal compares the live document with its actual revision and must also write a
  // requested replacement verbatim. Neither uses classic run order or projected positions.
  // Only touch counts on a fresh snapshot, keeping edits to the text, outputs and metadata.
  function useCounts(doc, byId) {
    for (const c of doc.cells) {
      const stored = byId?.get(c.id);
      if (!stored || !c.outputs) continue;
      c.n = stored.n?.toString() ?? null;
      c.outputs.forEach((o, i) => {
        if (o.output_type === "execute_result") o.execution_count = stored.results?.[i];
      });
    }
    return doc;
  }
  function storeSnapshot(storedCounts = !!store?.loadRecord) {
    const doc = snapshot();
    return reactive() && storedCounts ? useCounts(doc, shown.synced?.cells) : doc;
  }
  // (`timed`: for a save made by the timer. A cell under way is in it with the result it had before; in any other, as on
  //  leaving the page, one that has started is there with what it has so far)
  function snapshot(timed = false) {
    const held = (c) => c.kept && underRun(c) && (timed || !c.el.classList.contains("running"));
    return {
      ...meta, mode,
      cells: fitCells(cells().map((c) => ({
        ...(c.type === "markdown"
          ? { id: c.id, type: "markdown", code: c.ta.value, ...(c.attachments ? { attachments: c.attachments } : {}) }
          : c.type === "raw"
            ? { id: c.id, type: "raw", code: textOf(c), ...(c.attachments ? { attachments: c.attachments } : {}) }
            : { id: c.id, ...(held(c) ? keptResult(c) : resultOf(c)), ...(timeOf(c) !== null ? { ms: c.ms } : {}) }),
        ...((metadata) => (metadata ? { metadata } : {}))(c.type === "code" && held(c) ? keptMetadata(c) : c.metadata),
      }))),
    };
  }
  // Changes (edits, cells added, moved or removed, new output) are reported
  // half a second after the last one, and only if the document changed.
  function schedule() {
    if (!loading) arm(500);
  }
  function arm(ms) {
    clearTimeout(timer);
    emit("dirty");
    timer = setTimeout(() => flush(undefined, true), ms);
    guard();
  }
  // (the notebook's seed, made as a run needs it: saved with that run's result, so a countdown under way with nothing to
  //  save (a notebook just opened) isn't left to save it)
  function needSeed() {
    if (/^[0-9a-f]{64}$/.test(meta.seed ?? "")) return;
    if (timer > 0 && JSON.stringify(snapshot(true)) === lastJson) { clearTimeout(timer); timer = null; }
    meta = { ...meta, seed: [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("") };
    gateCfg = null;
    dueAfterRun();
  }
  // What a run itself changes is saved with its result, or with what is typed meanwhile: it asks for no save of its own.
  function dueAfterRun() {
    if (timer || loading) return;
    timer = AFTER_RUN;
    guard();
  }
  // The journal can merge an insertion or move into the save, after snapshot(). Its
  // merged cells are fresh but their outputs can still be shared with the original save.
  function numberMerged(doc) {
    let n = 0;
    for (const c of doc.cells) {
      if (cellType(c) !== "code") continue;
      n++;
      if (c.n === String(n)) continue;
      c.n = String(n);
      if (c.outputs) c.outputs = c.outputs.map((o) => o.output_type === "execute_result" ? { ...o, execution_count: n } : o);
    }
  }
  function flush(replacement, timed = false) { try { return flushNow(replacement, timed); } finally { guard(); } }
  function flushNow(replacement, timed) {
    clearTimeout(timer);
    timer = null;
    if (loading) return;
    // (what the cells under way have so far isn't in this one: due still, so that leaving saves it)
    if (timed && underWayHere()) timer = AFTER_RUN;
    // (images no cell refers to any more: let go)
    if (imageUrls) imageUrls.retain(referencedPaths({ cells: cells().map((c) => ({ type: c.type, attachments: c.attachments })) }, fileFolder));
    // (a journal's store that follows another tab's (focus takeover): nothing saved from here, nothing refused to say;
    // this page is read-only, so nothing typed waits, and it reloads the document when it writes)
    if (store?.journaled && store.readOnly === "other") return;
    const doc = snapshot(timed), json = JSON.stringify(doc), mine = shown, seen = mine.remoteSeen;
    if (json === lastJson) return;
    lastJson = json;
    // lastJson describes the editor so a later flush without edits leaves the replacement alone.
    if (replacement && reactive()) useCounts(doc, replacement);
    // Stamp once, before history and storage take their separate paths.
    const autosaveId = store?.journaled ? undefined : nextAutosaveId();
    emit("change", doc, mine.synced?.doc ?? null, autosaveId ? { autosaveId } : undefined);
    if (store) queueSave(mine, store, doc, json, seen, store.journaled && reactive() && !replacement ? numberMerged : null, autosaveId, timed);
  }
  // (a save the workspace's lock didn't let through in time, "busy" (notebook/stores.js LOCK_WAIT): kept by
  // document, and sent again as it was by the next saved(), whether that document is still shown or was left;
  // nothing of it is lost while another tab holds the lock)
  const busy = new Map();
  // (each stored notebook's latest save not yet answered, whichever showing of it asked: its next save runs after it,
  // and attach() reads after it; never another notebook's, whose save may be waiting for a connection)
  const unsettled = new Map();
  const lateSaves = new Map(); // (those of a late result, by notebook: saveParked)
  // (each notebook's saves not yet answered, in their order, {mine, doc, seen}; another array whenever one lands or is
  // answered: attach)
  const underWay = new Map();
  // The last of the saves left under way (behind a lock, or a slow disk), or failed and to be sent again, for a notebook in
  // this browser being opened, if it was made from `record`: the notebook opens with its text. Shown as the record has it,
  // the person would type into an older text, and each save landing after would count as a change made elsewhere: put in
  // place of what was typed (#23356). Not when something else wrote the record meanwhile: those saves are then kept beside
  // it, as ever.
  function lastUnsaved(key, record) {
    if (!record.cells) return null;
    // (the revision each follows; of a notebook made here and not saved since, its first)
    const own = [...[...failed].filter(([, f]) => !f.st.late && saveKey(f.st) === key).map(([mine, f]) => ({ mine, doc: f.sent, seen: mine.remoteSeen })), ...(underWay.get(key) ?? [])]
      .filter(({ mine, seen }) => !discarded.has(mine) && !mine.superseded && (mine.last || seen === mine.remoteSeen) && record.rev === (mine.synced?.rev ?? 1));
    // (an older one sent again may wait behind a save of what followed it)
    return own.findLast((e) => !own.some((x) => e.mine.followers?.has(x.mine))) ?? null;
  }
  // The notebook shown is left with saves waiting, or failed, that were made before a change from elsewhere it has taken in since: they
  // send what it has now, as they would were it still shown, never the older text over that change.
  function keepLast() {
    if (store?.appliesSaves && !store.journaled && shown.remoteSeen && (shown.inflight || failed.has(shown))) shown.last = snapshot();
  }
  // The document just loaded, `last`'s text, is an edit of `record` that `last`'s showing saves. This one follows it, and
  // those it follows: `followers`, kept on the one left until all its saves are answered (leftSettled).
  function follow(last, record, s) {
    const list = record.cells;
    shown.synced = { ...syncedOf(record.rev, { ...record, cells: withCellIds(record.id, list) }), doc: baseOf(record.mode ?? mode, list) };
    if (last.mine.joined) shown.joined = last.mine.joined;
    for (const m of new Set([last.mine, ...outstanding])) if (m === last.mine || m.followers?.has(last.mine)) (m.followers ??= new Set()).add(shown);
    // (its save failed, with none on its way: unsaved here, and tried again)
    if (!last.mine.inflight || failed.get(last.mine)?.seq === last.mine.saveSeq) sendAgain(s);
  }
  // `sent`, saved from the showing `mine`, is the record now, its revision `rev`; `made`: without the late results merged
  // into it as its save started. What follows `mine` was typed from that text or a later one, so it is their base too,
  // if theirs was the revision it replaced: an exact test, as a change from elsewhere has a revision of its own.
  function saveLanded(mine, rev, sent, made) {
    if (rev === undefined || rev <= (mine.synced?.rev ?? 0)) return;
    mine.synced = syncedOf(rev, sent);
    for (const f of mine.followers ?? []) {
      if (f.synced?.rev !== rev - 1) continue;
      // (a late result isn't in the text they started from: a change for the one shown to take in, told by its store)
      if (made === sent) f.synced = { ...mine.synced, cells: new Map(mine.synced.cells) };
      else if (f === shown) f.synced = syncedOf(rev - 1, made);
    }
    holds(mine);
  }
  // The text of `mine` is stored, or kept as a copy, and what it follows is all in it: an edit of those that failed isn't
  // sent again.
  function holds(mine) {
    for (const m of [...outstanding]) {
      if (!m.followers?.has(mine)) continue;
      m.superseded = true;
      if (failed.has(m) && !failed.get(m).st.late) { failed.delete(m); busy.delete(m); m.busyError = null; leftSettled(m); }
    }
  }
  // (how many saves of each file have succeeded: a file has no revision to check, so one that failed before another
  // succeeded, a Save As over it or a later showing's, is never sent again over that one)
  const landed = new Map();
  const landedNow = (st) => { if (st.id === undefined && st.saveKey !== undefined) landed.set(st.saveKey, (landed.get(st.saveKey) ?? 0) + 1); };
  // (the page has let go the notebook shown while the next waits for its own save: nothing typed into it until the next
  // one is shown would be kept, so it is held read-only; a detach, or another opening, ends that)
  let endHold = null;
  function holdEdits() {
    endHold?.();
    api.lockEdits(true);
    endHold = () => { endHold = null; api.lockEdits(false); };
  }
  const saveKey = (st) => st.id ?? st.saveKey ?? st;
  function settles(key, done) {
    const pending = done.then(() => {}, () => {}).then(() => { if (unsettled.get(key) === pending) unsettled.delete(key); });
    unsettled.set(key, pending);
  }
  function queueSave(mine, st, doc, json, seen, afterMerge, autosaveId, timed = false) {
    {
      // (this document's saves numbered: a busy one is kept only if no later save of it was asked for since, and
      // a later one that succeeds supersedes it, so an older edit is never sent again over a newer one: the correctness review's
      // CORR-9D7-1)
      const seq = mine.saveSeq = (mine.saveSeq ?? 0) + 1;
      mine.autosaveId = autosaveId;
      busy.delete(mine);
      let sent = doc;
      mine.inflight = (mine.inflight ?? 0) + 1;
      outstanding.add(mine);
      leftChanged();
      // saves of a notebook run one after another (a slow earlier write cannot land after
      // a later one), and a failed save is retried by the next flush; each
      // is made from the synced revision when it starts (stores.js)
      // (the document and its base taken together, when the save starts: the base is the one the document derives
      // from, never a later one (a change from elsewhere applied meanwhile is in both, or in neither))
      // (a late result's save aside: it is merged into the record as it finds it)
      const entry = { mine, doc, seen }, underWayKey = saveKey(st);
      if (!st.late) underWay.set(underWayKey, [...(underWay.get(underWayKey) ?? []), entry]);
      const start = () => {
        if (mine === shown && seen !== mine.remoteSeen) { sent = snapshot(timed); entry.seen = mine.remoteSeen; try { stamp = st.stamp?.() ?? stamp; } catch {} }
        else if (mine.last && seen !== mine.remoteSeen) sent = mine.last;
        // (a later showing that follows this one has saved: this text is in that, or replaced there)
        if (mine.superseded && !st.late) return Promise.resolve({ superseded: true });
        const made = sent;
        entry.doc = sent = withLateResult(mine, sent);
        if (st.appliesSaves && !st.journaled) entry.committed = (rev) => {
          entry.committed = null;
          underWay.set(underWayKey, [...(underWay.get(underWayKey) ?? [])]);
          saveLanded(mine, rev, sent, made);
        };
        const base = mine.synced?.rev;
        // (`stamp`: where this document is in its store's one order (I1): an older one never replaces a newer one there,
        //  whichever showing of the document asked for it)
        const opts = { base: mine.synced?.doc ?? null, ...(turn ? { turn } : {}), ...(autosaveId ? { autosaveId } : {}), ...(stamp !== undefined ? { stamp } : {}), ...(afterMerge ? { afterMerge } : {}), ...(entry.committed ? { committed: entry.committed } : {}) };
        try { return Promise.resolve(st.save(base !== undefined ? { ...sent, baseRev: base } : sent, opts)); } catch (e) { return Promise.reject(e); }
      };
      // (waiting behind an earlier save: the store is told of this newer document now, so it is kept (a draft) and is
      //  what this file shows if attached again before the earlier save is answered (the CoCalc entry's store,
      //  web/cocalc/store.js noteQueued; a Codex review: queued edits lost across a switch))
      // (the document's stamp, from its store: one order per store across every showing of it, I1)
      let stamp;
      try { stamp = st.stamp?.(); } catch {}
      const key = saveKey(st), before = unsettled.get(key);
      if (before) { try { st.noteQueued?.(doc, stamp); } catch { /* (a store's own error: the save still follows) */ } }
      // (started at once when no earlier save of this notebook is pending)
      // (one that waits: the journal's store told, so a release of it meanwhile waits for this save too)
      const turn = before ? st.queued?.() ?? null : null;
      const p = before ? before.then(start) : start();
      if (turn) p.then(turn, turn);
      const others = savesPending++ ? saveChain : null;
      const done = p.then((t) => {
        if (t?.superseded) return saveSucceeded(mine, seq);
        // (an older busy one, superseded by this save: its error no longer stands, and it isn't sent again)
        if ((busy.get(mine) ?? Infinity) <= seq) busy.delete(mine);
        if (mine.busyError && mine.busySeq <= seq) mine.busyError = null;
        if (t && typeof t === "object" && t.policy === "ask") {
          // (a store that asks rather than merges: a notebook opened from a cocalc.ai project, web/cocalc/store.js.
          //  Nothing is merged and nothing is applied here; the page asks Overwrite / Reload / Cancel (the plan's
          //  "changed on disk" rule) with the disk's document, and the store keeps this edit until it's answered)
          if (lastJson === json) lastJson = null;
          emit("diskChanged", t.conflict ?? null);
          return;
        }
        if (t && typeof t === "object" && t.conflict) {
          // (answered, not failed: an older failure of this notebook no longer stands; what it had is merged, or kept)
          saveSucceeded(mine, seq);
          // written elsewhere first: merge that, then save the merge; a
          // document no longer shown has nothing here to merge into: what
          // this save had is kept by the page, beside the other, never over
          // it, before saved() resolves (CORR-B54-1)
          if (mine !== shown || store !== st) {
            // (and shown again since: the change is merged there, if its store hasn't told of it yet)
            if (store && mine.followers?.has(shown)) applyRemote(t.conflict);
            return keepDetached(mine, sent, t.conflict);
          }
          if (lastJson === json) lastJson = null;
          applyRemote(t.conflict, true, true);
          return;
        }
        // (a save the store refused, answered rather than thrown ("not saved: ...", the journal's way): nothing of it was
        // kept, so nothing here is taken as saved (not its revision, not its cells as the base), it is sent again with the
        // next save, and saved() rejects with why, as for a thrown one: a page leaving for elsewhere stays, its edit kept)
        const refused = (t && typeof t === "object" ? t.saved : t);
        if (typeof refused === "string" && /^not saved\b/.test(refused)) {
          if (lastJson === json) lastJson = null;
          // (refused by a journal's store that, still this page's, isn't the writer, or isn't ready again yet: the focus
          // takeover's moment, while another tab writes; this page follows, and reloads the document when it writes
          // again, the keys typed meanwhile passed on (web/page/handover.ts): nothing to say or send again, as flush
          // sends nothing while it follows; a store let go (another notebook opened) is a failed save, as any)
          // (only the one shown and attached: one left, or let go to be opened again, is a failed save too, if it had
          // anything that isn't stored)
          if (((mine === shown && store === st) || nothingNew(mine, sent)) && st.journaled && !st.released && (!st.writer || !st.ready)) return;
          // (for any notebook, shown or just left, as a thrown one is: saved() names it; said only for the one shown)
          saveFailed(mine, st, sent, json, seq, afterMerge, autosaveId, Object.assign(new Error(refused.replace(/^not saved:?\s*/, "") || "not saved"), { refused: true }));
          // (one left meanwhile: held until saved() sends it again (or keeps it as a copy), and said, as a thrown one is)
          if (mine !== shown) return sayLeft(sent, refused.replace(/^not saved:?\s*/, ""));
          if (store !== st) return;
          emit("saved", refused);
          return;
        }
        // (its revision kept for its next save, shown or not; what the store saved, which a journal store merged
        // with changes from elsewhere this page doesn't show yet: shown here at once, typed text kept, and the base
        // from then on (never an older one))
        const r = t && typeof t === "object" ? t.rev : undefined, kept = (t && typeof t === "object" && t.doc) || sent;
        if (kept === sent) entry.committed?.(r); // (by a store that doesn't say when)
        const newer = r === undefined || mine.synced?.rev === undefined || r > mine.synced.rev;
        if (newer && kept !== sent && mine === shown && store === st && JSON.stringify(baseOf(kept.mode, kept.cells)) !== JSON.stringify(baseOf(sent.mode, sent.cells))) {
          if (lastJson === json) lastJson = null;
          applyRemote({ ...kept, rev: r }, true, true);
        } else if (newer) mine.synced = syncedOf(r, kept);
        saveSucceeded(mine, seq);
        // (what was set aside is stored, with what it was joined to; the showing that follows had it from this one)
        for (const f of mine.joined ? mine.followers ?? [] : []) if (f.joined === mine.joined) f.joined = null;
        mine.joined = null;
        landedNow(st);
        if (mine !== shown || store !== st) return;
        // (`more`: something typed since isn't in this one: a later save of it is asked for, or due)
        emit("saved", (t && typeof t === "object" ? t.saved : t) ?? "saved", mine.saveSeq > seq || timer > 0 ? { more: true } : undefined);
      }, (e) => {
        // (a file changed since by something else, after a save of it that failed: its store writes nothing over that,
        // whichever save asks, the notebook shown or left; what this one had is kept as a copy, always the same one, before
        // it counts as answered; the one shown is tried again with the next save asked for: the file may be as it was)
        if (e?.replaced) {
          if (lastJson === json) lastJson = null;
          saveSucceeded(mine, seq);
          if (mine === shown) emit("saved", "not saved: " + e.message);
          return keepDetached(mine, sent, null, { ...whyNot(e), shown: mine === shown });
        }
        if (lastJson === json) lastJson = null;
        // (a busy one superseded by a later save of this document, asked for since: that one answers for it)
        if (e?.busy && seq !== mine.saveSeq) return;
        if (e?.busy) { busy.set(mine, seq); mine.busyError = e; mine.busySeq = seq; }
        saveFailed(mine, st, sent, json, seq, afterMerge, autosaveId, e ?? new Error("not saved"));
        if (mine !== shown) return sayLeft(sent, e?.message ?? e);
        emit("saved", "not saved: " + (e?.message ?? e));
      }).finally(() => {
        const rest = underWay.get(underWayKey)?.filter((e) => e !== entry);
        if (rest?.length) underWay.set(underWayKey, rest); else underWay.delete(underWayKey);
        savesPending--; mine.inflight--; leftSettled(mine); guard(); });
      settles(key, done);
      saveChain = others ? Promise.all([others, done]) : done;
    }
  }
  const whyNot = (e) => ({ refused: !!e?.refused, message: String(e?.message ?? e ?? "not saved") });
  let resending = null;
  async function resendLeft() {
    // (failed ones of documents left sent again once, as they were, through their own store: a refusal that has
    // passed recovers here; one that fails again (refused, or a store that can no longer write it) is kept as a
    // copy beside it, as a conflict's is, never written over it; a copy not kept is unkept, tried again below)
    const resent = new Map();
    // Keep the busy retries first, in lock refusal order. A busy save is also in failed:
    // queue it just once, even though queueSave clears its busy flag.
    for (const m of new Set([...busy.keys(), ...failed.keys()])) {
      // (a later save of it still under way answers first: this older text sent after it would take its place)
      for (let i = 0; m.inflight && i < 5; i++) await saveChain;
      let f = failed.get(m);
      if (!f || m === shown || m.inflight) continue;
      // (a file has no revision to check. Its saves still under way first; then, if a save of it succeeded since, it is
      // shown again (or being read to be), or a later text of it failed too, this one is kept as a copy, never written
      // over that; changed by anything else, its store refuses it, and it is kept so by its save)
      if (f.st.id === undefined && f.st.saveKey !== undefined) {
        const key = f.st.saveKey;
        while (unsettled.has(key)) await unsettled.get(key);
        f = failed.get(m);
        if (!f || m === shown) continue;
        if ((landed.get(key) ?? 0) > f.landed || [store, attaching?.store].some((s) => s && saveKey(s) === key) || [...failed.values()].some((x) => x.n > f.n && saveKey(x.st) === key)) {
          failed.delete(m);
          busy.delete(m);
          saveChain = Promise.all([saveChain, keepDetached(m, f.sent, null, whyNot(f.error))]);
          continue;
        }
      }
      // (a later text of it is still on its way: that save answers for this one, which sent after it would replace it)
      // (so does that of a notebook opened from it, with its text)
      if ((m.inflight && f.seq < m.saveSeq) || [...(m.followers ?? [])].some((x) => x.inflight || failed.has(x))) continue;
      resent.set(m, f.seq);
      // A fresh load may omit its revision. Guard the whole-document retry even
      // when a reopen saved the late result instead of the detached writer.
      if (m.left) m.synced.rev ??= 0;
      queueSave(m, f.st, m.last ?? f.sent, f.json, m.remoteSeen, f.afterMerge, f.autosaveId);
    }
    await saveChain;
    for (const [m, seq] of resent) {
      const f = failed.get(m);
      if (!f || f.seq <= seq || m === shown || busy.has(m)) continue;
      failed.delete(m);
      holds(m);
      saveChain = saveChain.then(() => keepDetached(m, f.sent, null, whyNot(f.error)));
    }
    await saveChain;
  }
  // Every change so far saved: resolves once the saves asked for (this one
  // too, and a merge a conflict asked for) are done; rejects with why, if
  // the last one failed, or if what is here is still not saved after a few
  // rounds (written elsewhere each time, CORR-7F9-1).  For leaving the page
  // (the notebook's Whiteboard)
  async function saved() {
    for (let i = 0; i < 5; i++) {
      flush();
      // (one such round at a time, counted as a save from its start until each is written or its copy is kept: another
      // saved() waits for it, then looks again)
      while (resending) await resending;
      if ([...busy.keys(), ...failed.keys()].some((m) => m !== shown)) {
        savesPending++;
        resending = resendLeft().finally(() => { resending = null; savesPending--; guard(); });
        await resending;
      } else await saveChain;
      await saveChain; // (and a save one of those led to, a late result's)
      // (still failed: the shown notebook's, said as it is; else the first notebook left, named)
      if (failed.has(shown)) throw failed.get(shown).error;
      if (failed.size) {
        const [m, f] = [...failed][0];
        throw Object.assign(new Error(`${f.sent?.name ?? "a notebook"}, a notebook you left: ${f.error?.message ?? f.error}`), { left: m });
      }
      // (saves of documents no longer shown that couldn't be kept: tried
      // again, in turn with the saves; one kept or replaced meanwhile isn't)
      if (unkept.size) {
        saveChain = saveChain.then(async () => { for (const [key, u] of [...unkept]) if (unkept.get(key) === u) await keepDetached(key, u.doc, u.theirs, u.why); });
        await saveChain;
      }
      if (unkept.size) throw [...unkept.values()].at(-1).error;
      if ((!timer || timer === AFTER_RUN) && !savesPending) return;
    }
    // (`more`: each save asked for was answered; changed since, typed in say)
    throw Object.assign(new Error("changed elsewhere each time it was saved"), { more: true });
  }
  cellsEl.addEventListener("input", schedule);
  // (while a cell runs or waits to: a change in any cell's output, clock, count or Run button (Stop until the cell ends,
  //  which is seen here once it no longer counts as under way), or in one under way but for its text, is
  //  a run's own, however often it comes: a clock four times a second, a progress bar. What is typed waits for none of it.
  //  Every cell that ends is seen to by settle)
  const byRun = ({ target: t }) => {
    const el = t.nodeType === 1 ? t : t.parentElement;
    if (!el?.isConnected) return true;
    const c = el.closest(".cell");
    return !!c && (!!el.closest(".out, .time, .runb") || !!c.cell?.n.contains(el) || (underRun(c.cell) && !el.closest(".ed")));
  };
  const observer = new MutationObserver((rs) => { if (underWayHere() && rs.every(byRun)) dueAfterRun(); else schedule(); });
  observer.observe(cellsEl, { childList: true, subtree: true, characterData: true });
  const onHidden = () => { if (document.visibilityState === "hidden" && timer) flush(); };
  addEventListener("visibilitychange", onHidden);
  // (the page going away (a reload, a closed tab) with an edit not yet saved: a waiting save flushed, and the browser's
  // leave prompt requested, since a save can't finish once the page is gone; if the person leaves anyway, the last
  // edit may not be kept)
  // (unsaved: a save running, the last one failed or was busy (kept to send again), or a change waiting that differs
  // from what was last saved (typed and undone before its save asks nothing); a notebook left, with its saves still
  // to make, is the page's to ask about (its "left" listener))
  // (and only once the person has typed here since everything was last saved (`typed`: a trusted input event, or a
  // Markdown cell's block editor's change); while this notebook's saves fail or are busy, any of the person's own
  // keys, clicks, pastes or drops too, as a cell moved, deleted or retyped then can't be saved either. A run's output,
  // a change from elsewhere or one a script made do not arm it by themselves; once `typed` is set, though, any work
  // still to save keeps it armed. So a script that hasn't set `typed` (a test, an automation) isn't held by the
  // prompt; one that sends trusted input (CDP Input.*, as a person types) sets it, and must answer the prompt or let
  // its saves finish first. Notebooks left are the page's own prompt's, as before)
  // (`lost`: the shown notebook's last save failed, or was refused with its text kept nowhere else)
  const lost = () => failed.has(shown) || unkept.has(shown);
  // (and what is set aside while another tab writes, of this notebook or one shown before, is in this page alone)
  const unsaved = (dirty) => asides.size > 0 || (!!store && !!shown.joined) || typed && !!store && (!store.readOnly || lost()) && !!(savesPending || lost() || busy.size || dirty());
  root.addEventListener("input", (e) => { if (e.isTrusted) typed = true; }, true);
  // (armed at once: such a key or click may change nothing that schedules a save, so nothing else would call guard())
  for (const t of ["keydown", "pointerdown", "paste", "drop"]) root.addEventListener(t, (e) => { if (e.isTrusted && store && (lost() || busy.size)) { typed = true; guard(); } }, true);
  function onBeforeUnload(ev) {
    if (!unsaved(() => timer && JSON.stringify(snapshot()) !== lastJson)) return;
    if (timer) flush();
    ev.preventDefault();
    ev.returnValue = "";
  }
  // (the listener there only while something may be unsaved, and taken away once nothing is: a page with any
  // beforeunload listener is navigated away from more slowly, so a clean notebook's page reloads exactly as before)
  function guard() {
    if (!(savesPending || lost() || busy.size || timer)) typed = false; // (all saved: the person's typing kept)
    const aside = !!store?.readOnly && asides.has(saveKey(store));
    if (asideNote.hidden === aside) { asideNote.hidden = !aside; asideNote.textContent = aside ? ASIDE : ""; }
    const want = unsaved(() => timer);
    if (want === guarded) return;
    guarded = want;
    (want ? addEventListener : removeEventListener)("beforeunload", onBeforeUnload);
  }

  function fill(cell, c) {
    cell.metadata = fitSource(c.metadata, cell.ta.value) ?? null;
    showManual(cell);
    // (a raw cell isn't rendered, but its attachments are its content as a Markdown cell's are: kept, so a save keeps
    //  them, #21909)
    if (cell.type === "raw") { cell.attachments = c.attachments ?? null; return; }
    if (cell.type === "markdown") {
      cell.attachments = c.attachments ?? null;
      renderMd(cell);
    } else {
      loadOutputs(cell.out, c.outputs);
      cell.ranText = cell.timed = cell.ta.value;
      cell.ranMark = ranMarks?.get(cell.id) ?? null;
      if (c.n != null) setPrompt(cell, `[${c.n}]`);
      cell.ms = typeof c.ms === "number" && c.ms >= 0 ? c.ms : null;
      if (cell.ranMark) markEdited(cell);
      // (and one this interpreter's scheduler left stale while the notebook wasn't shown: a run it stopped then)
      if (opts.staleOnLoad && (!kernel?.ran?.has(cell.id) || kernel?.reactive?.stale?.has(cell.id))) markStale(cell, true);
    }
  }
  // Show a document, replacing what is there.
  let ranMarks = null; // (a Map: the cells of the document shown whose output is of other code, each with that code's mark)
  function load(doc, source) {
    ranMarks = source?.ranMarks ?? null;
    // (another document, or this one again: the images held for the last one let go, read again as shown)
    fileFolder = images?.folder?.() ?? null;
    imageUrls?.clear(fileFolder);
    loading = true;
    onScreen = null;
    shown = { synced: null, remoteSeen: 0 }; // (another document: its own)
    renumberLater = null;
    leftChanged();
    pixels = new PixelBudget();
    const { cells: list, mode: m, rev, baseRev: _b, ...rest } = doc;
    meta = rest;
    gateCfg = null;
    kernel?.remoteGate?.documentReplaced(); // (another document: approvals and records start over)
    setMode(m ?? mode, false);
    closeCompleter(); closeMenu(false); activate(null);
    // (the outgoing notebook's controls forgotten with it: their values, a typed password or an upload's bytes among
    // them, aren't kept past it)
    for (const el of cellsEl.querySelectorAll(".interact")) scrubInteract(el.sbIt);
    forgetInteracts(cellsEl);
    // (and those drawn off the page, in a rerun's buffer not yet shown)
    for (const [k, it] of interacts) if (!it.el?.isConnected) { scrubInteract(it); interacts.delete(k); }
    trash.length = 0; // (a cell deleted from the notebook replaced isn't Z's to restore into this one)
    cellsEl.textContent = "";
    execCount = 0; // (without a kernel; an interpreter keeps its own count)
    // (a stored cell without an id shown with one, the same on every device and load (nbformat.js cellIdFor), never one
    // made at random: the history matches cells by id; and saved once by the writer, below, so the ids are stored)
    const stored = list ?? [], given = withCellIds(rest.id, stored), idsGiven = given !== stored;
    // Number the whole document once, before taking the snapshot. Renumbering every prefix visits n(n+1)/2 cells.
    sizedOnce(() => {
      for (const c of given.length ? given : [{ code: "" }]) fill(addCell(c.code ?? "", null, false, c.type, c.id, false), c);
      relabel();
    });
    // (an R cell whose last run failed, as its metadata says (setFailed), is shown marked failed again)
    for (const c of cells()) if (c.type === "code" && sbOf(c).failed === true) c.el.classList.add("error");
    const snap = snapshot();
    lastJson = JSON.stringify(snap);
    // (the base: the document as loaded, not as shown: an empty one is shown with a blank cell it doesn't have; and
    // its cells as stored, without the ids given here, so the save that stores them is a change of the base)
    shown.synced = { ...syncedOf(rev, snap, given), doc: baseOf(snap.mode, list ?? []) };
    Promise.resolve().then(() => {
      loading = false;
      showParked();
      // (the ids given here stored by the notebook's writer, once; a page that isn't its writer only shows them)
      // A local workspace record can predate numbering or contain an unnumbered insertion.
      // Bring it up to date once, like missing ids. A journal must keep the incoming revision
      // intact until an edit, as a whole write may already be based on it.
      // (read-only now, as while the page is still opening it: once it no longer is, if it is still the one shown)
      const renumber = source === store && source?.loadRecord && !source.journaled && reactive() &&
        given.some((c, i) => cellType(c) === "code" && (String(c.n) !== snap.cells[i].n ||
          c.outputs?.some((o) => o.output_type === "execute_result" && o.execution_count !== Number(snap.cells[i].n))));
      // (and a cell's file text that its text no longer is, which an older page kept: out of the stored record too)
      const save = () => { if (store && !store.readOnly) { lastJson = null; schedule(); } }, me = shown;
      if (idsGiven || fitCells(given) !== given || (renumber && !opts.readOnly)) save();
      else if (renumber) renumberLater = () => { if (shown === me && source === store) save(); };
    }); // after the observer's records for this
    reactiveLoad();
    typed = false; // (another document shown: nothing typed in it yet; one left with saves to make is the page's to ask)
    guard(); // (its own failed save, or none)
  }
  // A notebook that another tab came to write while this page had changes of it unsaved (moveTo), by its key: the document
  // as it was here, and the store's that it was changed from.
  const asides = new Map();
  // Such a notebook opened again, now that this page writes it: as it was here, and the store's `doc` merged into it as a
  // change made elsewhere, so what each changed is there, and saved.
  function loadAside(doc, s, { doc: mine, base }) {
    asides.delete(saveKey(s));
    load(mine, s);
    store = s;
    shown.synced = base;
    shown.back = true;
    // (asked about before the page is left till a save that holds it has succeeded, whatever else is due or typed)
    shown.joined = {};
    applyRemote(doc, true, true);
    // (a cell computed on both sides since, with other results: the merge took the other's, and this one's is kept in a
    //  copy beside it; of a cell removed there, in its place)
    const theirs = new Map(doc.cells.map((c) => [c.id, c]));
    let copies = 0, prev = null;
    for (const m of mine.cells) {
      const key = (c) => outputKey(c?.outputs ?? []), b = base.cells.get(m.id), t = theirs.get(m.id), here = cellById(m.id);
      if (cellType(m) === "code" && m.outputs?.length && key(m) !== (b?.outputs ?? key(null)) && !(here && outputKey(cellOutputs(here)) === key(m)) && !(t && key(t) === key(m))) {
        const k = addCell(m.code ?? "", prev?.el.isConnected || here ? { after: (here ?? prev).el } : { first: true }, false);
        fill(k, { ...m, id: k.id, metadata: { ...(m.metadata ?? {}), tags: [...(m.metadata?.tags ?? []), "conflict"] } });
        emit("conflict", { id: m.id, copy: k.id });
        copies++;
        prev = k;
      } else if (here) prev = here;
    }
    if (copies) relabel();
    // (saved in any case, once load's and applyRemote's own steps are done)
    Promise.resolve().then(() => { if (store === s) { lastJson = null; schedule(); guard(); } });
    return { ...doc, ...meta };
  }
  // (a run still under way then, which ends while the other tab writes: its result too, if its cell is as it ran)
  function asideRun(cell) {
    const aside = store?.readOnly && asides.get(saveKey(store)), i = aside ? aside.doc.cells.findIndex((c) => c.id === cell.id && cellType(c) === "code") : -1;
    if (i < 0 || !cell.el.isConnected || !sameCode(aside.doc.cells[i].code, cell.ta.value)) return;
    const { metadata: _m, ...was } = aside.doc.cells[i], ms = timeOf(cell);
    aside.doc.cells[i] = { ...was, ...resultOf(cell), ...(ms !== null ? { ms } : {}), ...(cell.metadata ? { metadata: cell.metadata } : {}) };
  }
  // The notebook on screen, let go and opened again (an open that failed goes back to it), a save of it having failed
  // meanwhile (`f`): shown with what that save had, as if never left, merged with the store's `doc`. The failed save goes
  // on being one, now of this showing (`shown`), until a save of it is made or a copy kept: this page may not be the
  // notebook's writer now, and then sends nothing. Not if the record has all of it by now, written by another: it is
  // stored, and nothing is sent.
  function loadUnsaved(doc, s, { key, typed: was }, f) {
    const { baseRev: _b, ...sent } = withLateResult(key, f.sent), base = key.synced;
    load(sent, s);
    store = s;
    shown.synced = base;
    let stored = false;
    if (doc.rev !== undefined ? doc.rev !== base.rev : JSON.stringify(baseOf(doc.mode, doc.cells)) !== JSON.stringify(base.doc)) stored = applyRemote(doc, true, true) && doc.rev !== undefined;
    if (!stored) failed.set(shown, { ...f, st: s, seq: 0 });
    keepFailed();
    outstanding.add(shown);
    // (what `key` followed, this showing follows: once it is stored, an older text of those isn't sent again)
    for (const m of outstanding) if (m.followers?.has(key)) m.followers.add(shown);
    failed.delete(key);
    busy.delete(key);
    leftSettled(key);
    typed = was;
    if (stored) {
      holds(shown);
      leftSettled(shown);
      Promise.resolve().then(() => { if (store === s && !failed.has(shown)) emit("saved", "saved"); });
      return { ...doc, ...meta };
    }
    lastJson = null;
    Promise.resolve().then(() => { if (store === s) { lastJson = null; schedule(); } });
    return { ...doc, ...meta };
  }
  // (a failed save of the notebook shown has what is shown now, changes from elsewhere since it failed merged in, so it is
  // never sent again over them)
  function keepFailed() {
    const f = failed.get(shown);
    if (f && !shown.inflight) { f.sent = snapshot(); f.json = JSON.stringify(f.sent); }
  }
  // (the runs of this notebook that ended while it wasn't shown (execCell's done): their output, prompt number and
  // time put in their cells, once loaded, as a change of the document, so it is saved)
  function showParked() {
    const p = kernel?.parked;
    if (!p?.size) return;
    // (only this document's: a run kept for another document shown on the same interpreter waits for that one)
    for (const [id, r] of p) {
      if (r.doc !== null && r.doc !== (meta.id ?? null)) continue;
      if (r.pending) continue;
      p.delete(id);
      // A later save may already have replaced this output. Trust the loaded record then.
      const c = cellById(id);
      if (!acceptsRun(c, r.executed, r.before)) {
        dropParked(r);
        if (!c?.execs) forgetRun(kernel, id);
        continue;
      }
      if (r.rev !== undefined && r.rev !== shown.synced?.rev) { dropParked(r); continue; }
      showResult(c, r);
    }
  }
  function showResult(c, r) {
    forgetInteracts(c.out);
    c.out.replaceChildren(...r.nodes);
    adoptInteracts(c.out);
    setHostOutputs(c, r.host); // (marked as the kernel that ran it was, whatever the copy loaded says)
    c.excluded = false;
    settle(c);
    c.el.classList.remove("cancelled", "error");
    setFailed(c, r.failed);
    // (a reactive run's count is its cell's place, also with no interpreter to number the cells)
    const place = r.executed?.numbered && c.position == null ? cells().filter((x) => x.type === "code").indexOf(c) + 1 : r.n;
    setPrompt(c, `[${place}]`);
    if (!r.interrupted) rememberTime(c, r.ms);
    c.timed = c.ta.value;
    freshen(c);
    c.time.textContent = `${r.ms < 10 ? r.ms.toFixed(1) : Math.round(r.ms)} ms`;
    // Another GNU R run or the scheduler may have invalidated this parked result.
    if (!kernel?.ran?.has(c.id) || kernel.reactive?.stale?.has(c.id)) markStale(c);
  }
  // The reactive notebook takes the document's cells as they are: their
  // code registered, stale unless this interpreter computed them.
  function reactiveLoad() {
    if (!reactive()) return;
    const a = meta.autorun;
    budget = a === "always" ? Infinity : a === "never" ? 0 : typeof a === "number" && a >= 0 ? a : opts.budget ?? 10000;
    for (const c of cells()) if (c.type === "code") showManual(c);
    if (kernel.reactive) reactiveSync();
    else {
      // (`ranAs`: an interpreter taken back from an earlier page: a cell is as it ran only if it would be sent as the same
      // code, in the same language)
      const ran = kernel.ran ?? new Set(), as = kernel.ranAs, r = engine();
      // Until analysis knows the dependencies, even matching results may read a changed cell.
      const pending = as ? cells().filter((c) => ran.has(c.id) && c.out.firstChild) : [];
      for (const c of pending) c.el.classList.add("stale");
      r.load({ fresh: as ? { has: (id) => ran.has(id) && (as(id, mode, r.effective(id)) || (ran.delete(id), false)) } : ran }).then(() => {
        for (const c of pending) if (kernel?.ran === ran && ran.has(c.id) && !r.stale.has(c.id) && !r.errors.has(c.id)) c.el.classList.remove("stale");
      });
    }
    seedTimes();
    emit("budget", budget); // (after: a listener may ask for the engine)
  }
  // A field of the document's metadata (the title, a setting), merged: changed on one side only, that change; on both,
  // each part of an object by itself, else what was typed or chosen here (a share's fields: theirs, whose claim it is).
  const same = (a, b) => a === b || sortedJSON(a ?? null) === sortedJSON(b ?? null);
  const isObject = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  function mergeMeta(base, mine, theirs) {
    const out = {};
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const b = base?.[k], m = mine[k], t = theirs[k];
      const v = same(m, b) || same(m, t) || /^share_/.test(k) ? t : isObject(m ?? {}) && isObject(t ?? {}) ? mergeMeta(isObject(b) ? b : {}, m ?? {}, t ?? {}) : m;
      if (v !== undefined) out[k] = v;
    }
    return Object.keys(out).length ? out : undefined;
  }
  // A cell's attachments changed here (`mine`) and elsewhere (`theirs`) since `base`, merged by name: one added, replaced
  // or taken out on one side only keeps that change; of one replaced on one side and taken out on the other, the replaced
  // one stays.  `clash`: one name replaced on both, by different ones (theirs is taken: this side's go into a copy)
  function mergeAttachments3(base, mine, theirs) {
    if (mine === base || same(mine, theirs) || same(mine, base)) return { attachments: theirs, clash: false };
    if (same(theirs, base)) return { attachments: mine, clash: false };
    const out = {};
    let clash = false;
    for (const k of new Set([...Object.keys(theirs ?? {}), ...Object.keys(mine ?? {})])) {
      const own = (a) => (a && Object.hasOwn(a, k) ? a[k] : undefined), b = own(base), m = own(mine), t = own(theirs);
      const v = same(m, b) || same(m, t) ? t : same(t, b) ? m : t === undefined ? m : m === undefined ? t : (clash = true, t);
      if (v !== undefined) Object.defineProperty(out, k, { value: v, enumerable: true, configurable: true, writable: true });
    }
    return { attachments: Object.keys(out).length ? out : null, clash };
  }
  // Apply a document changed elsewhere (another tab, a collaborator, an agent):
  // cells are matched by id; what changed is updated in place, so the cell
  // being edited keeps its caret and a running cell its output.  With
  // keepLocal, a three-way merge from the synced document (the one both
  // sides started from): a cell changed on one side only takes that change;
  // changed on both, the other side's text is taken and this side's kept in
  // a new cell after it, tagged "conflict"; cells inserted here stay, and a
  // cell edited on one side and deleted on the other stays (the systematic
  // review's R2-DOC-F1: a second unrelated change restored an old value, an
  // unrelated change deleted a new cell).  Without keepLocal (a revert), the
  // incoming document replaces this one.
  // `record`: the notebook's stored record, as its store tells it (never a merge or a take-back made here). Returns
  // whether all that is shown now is in `doc`.
  function applyRemote(doc, keepLocal = true, fromConflict = false, record = false) {
    const { cells: list, mode: m, rev, baseRev: _b, ...rest } = doc;
    // an older revision than the synced one (a late message) changes nothing
    if (keepLocal && rev !== undefined && shown.synced?.rev !== undefined && rev <= shown.synced.rev && !fromConflict) return;
    // (an edit made here merged with one made there, as CoCalc's set_cell_input does (plan-exact-only r1): the journal
    // store's mergeText (cocalc-ai's mergeText, from the lazily loaded history bundle).  None for a revert, nor for a
    // store without it (a page's local store before the journal, the embed's memory store: no sync), which keeps the
    // older rule: theirs, and this one in a copy)
    const merge = keepLocal ? store?.mergeText : undefined;
    const replacedOutputs = [];
    shown.remoteSeen++;
    loading = true;
    const base = keepLocal ? shown.synced?.cells ?? null : null;
    let dirty = false, half = false;
    // An opening read can miss another write. When merging revisions, keep a local
    // title, setting, language, move or paste if that field is unchanged from the merge base.
    // An unversioned update can explicitly request the old order or settings.
    const prior = base && (rev !== undefined || fromConflict) ? shown.synced : null;
    // (a field the incoming document doesn't have at all: this side's, as ever; but no metadata there is none left, as
    // after its last part, the Figures choice, was taken back: a change like any other. Of a document with no revision
    // to merge from, or a revert, only the Figures choice goes)
    const both = { ...meta, ...rest }, theirs = "metadata" in rest ? both : prior ? { ...both, metadata: undefined } : withFigures(both, undefined);
    const merged = prior ? mergeMeta(prior.meta, meta, theirs) ?? {} : theirs;
    // (to save: what differs from the incoming document, a field missing there if it was changed here since the base)
    if (prior && Object.keys({ ...theirs, ...merged }).some((k) => !same(merged[k], rest[k]) && (k in rest || !same(merged[k], prior.meta?.[k])))) dirty = true;
    meta = merged;
    gateCfg = null;
    if (!keepLocal) kernel?.remoteGate?.documentReplaced(); // (a revert replaces the document)
    // (the language, the same way: the one chosen here since the base stays. A base with none, or with one this page
    // doesn't know, shown as Python, was not left by a choice)
    const was = prior?.doc.mode;
    if (m && m !== mode) { if (prior && (was === m || (was in LANG_NAME && was !== mode))) dirty = true; else {
      const waits = reactive() ? cells().filter((c) => c.el.classList.contains("queued")) : [];
      setMode(m, false);
      // (code in another language, its text the same: a Run already waiting never had that on the page)
      if (opts.holdRemote?.()) {
        for (const c of cells()) if (c.type === "code") fromElsewhere.add(c.version = Object.freeze({ text: c.version.text }));
        for (const c of waits) c.notRun = NOT_RUN;
      }
    } }
    const order = cells().map((c) => c.id);
    const sameOrder = prior && prior.doc.cells.length === list?.length && prior.doc.cells.every((c, i) => c.id === list[i].id);
    const mine = new Map(cells().map((c) => [c.id, c]));
    let prev = null;
    for (let rc of list ?? []) {
      if (cellType(rc) === "code") goneThere.delete(rc.id);
      else if (opts.holdRemote?.() && mine.get(rc.id)?.type === "code") goneThere.add(rc.id);
      const b = base?.get(rc.id);
      let c = mine.get(rc.id);
      rc = withAttachmentNotes(rc, c?.metadata); // (a version's, of its history: its attachments' numbers as they were)
      if (!c) {
        // deleted here and unchanged there: stays deleted (with the merge: unless its input or attachments changed there; new outputs
        // alone don't bring a cell back, as in dbMerge3)
        if (b && b.code === (rc.code ?? "") && same(b.attachments, markedAttachments(rc)) && (merge || b.outputs === outputKey(rc.outputs ?? []))) { dirty = true; continue; }
        c = addCell(rc.code ?? "", prev ? { after: prev } : { first: true }, false, rc.type, rc.id);
        fill(c, rc);
        if (c.metadata !== (rc.metadata ?? null)) dirty = true; // (an older page's file text, as below)
        if (opts.holdRemote?.()) fromElsewhere.add(c.version);
        prev = c.el;
        continue;
      }
      mine.delete(rc.id);
      const attached = keepsAttachments(c.type) ? markedAttachments(c) : null, noted = attachmentNotes(c), L = textOf(c); // (before its type changes: a raw cell's own line ends)
      // type and metadata: a change here only is kept
      if (cellType(rc) !== c.type) {
        if (b && b.type === cellType(rc)) dirty = true;
        else {
          setType(c, rc.type);
          // (prose made code there, its text the same: code that a Run already waiting never had on the page)
          if (opts.holdRemote?.()) fromElsewhere.add(c.version = Object.freeze({ text: c.version.text }));
        }
      }
      // (the host mark goes with the outputs it marks, whichever side's are kept, not with the metadata's merge)
      const localMark = c.type === "code" && sbOf(c).hostOutputs === true;
      // (a synced copy is a whole snapshot, which leaves out a cell's empty metadata: there, none is none; a revert's
      //  cells (TimeTravel's, a board's) may leave it out and keep this side's)
      const remoteMark = "metadata" in rc || (keepLocal && c.type === "code") ? sbOf(rc).hostOutputs === true : localMark;
      // (the base's mark, when there is a base: with equal outputs the mark merges as a field does, a change on one side
      //  kept (a run here that cleared it, its outputs the same bytes, stays cleared); with no base, either side's)
      const baseMark = b ? sbOf({ metadata: JSON.parse(b.metadata) }).hostOutputs === true : null;
      // (TimeTravel's versions have none, and a replacement keeps this side's then; a synced copy leaves out an empty one)
      const named = "metadata" in rc || !!b;
      // (the note of a file's line ends (nbformat.js) goes with the text it is of, not with the metadata's merge: an edit
      //  there drops it, which is no change of the metadata)
      // (a cell under way here: merged as it was before the run, whose cleared marks are its own until it ends)
      const kept = c.type === "code" && underRun(c) ? c.kept : null, failedMark = sbOf(c).failed === true;
      const keptMark = !!kept && sbOf(kept).hostOutputs === true;
      if (kept) c.metadata = keptMetadata(c);
      if (named && JSON.stringify(c.metadata ?? null) !== JSON.stringify(rc.metadata ?? null)) {
        const [lm, ln] = splitNote(exactMetadata(c.metadata)), [rm, rn] = splitNote(exactMetadata(rc.metadata)), [bm, bn] = b ? splitNote(JSON.parse(b.metadata)) : [];
        const theirs = JSON.stringify(rm);
        const changed = JSON.stringify(lm) !== theirs, mine = changed && b && JSON.stringify(bm) === theirs; // (changed here only: kept)
        const there = rc.code ?? "", note = b && (L === there ? bn === rn : b.code === there) ? ln : rn;
        if (mine || note !== rn) dirty = true;
        // (the note dropped below if the merged text is another)
        c.metadata = note === (mine ? ln : rn) ? (mine ? c : rc).metadata ?? null : withAttachments(joinNote(mine ? lm : rm, note), null).metadata;
        if (changed && !mine) showManual(c);
      }
      if (kept) {
        kept.metadata = c.metadata;
        setHostOutputs(c, localMark);
        setFailed(c, failedMark);
        kept.after = c.metadata;
        // (its result replaced there meanwhile: that is the one it has until this run's)
        const theirs = outputKey(rc.outputs ?? []);
        let mark = keptMark; // (with the outputs kept, as below)
        if (theirs === outputKey(keptOutputs(kept))) mark = keptMark || remoteMark;
        else if (b?.outputs !== theirs) { kept.outputs = rc.outputs ?? []; kept.n = countKey(rc.n ?? null); mark = remoteMark; }
        const m = { metadata: kept.metadata };
        setHostOutputs(m, mark);
        kept.metadata = m.metadata;
      }
      // the last run time (a cache, never a conflict): a change here only is
      // kept; otherwise the incoming one, unless it has none (cleared by a replacement that says so, `ms: null`, or by a
      // synced copy that no longer has the one both had)
      if (c.type === "code") {
        const lt = timeOf(c), rt = typeof rc.ms === "number" && rc.ms >= 0 ? rc.ms : null, code = (rc.code ?? "").replace(/\r\n?/g, "\n");
        // (the same time on both: of the code there, unless only this side changed it)
        if (rt !== null && lt === rt && (L === code || b?.code !== rc.code)) c.timed = code;
        if (lt !== rt) {
          if (rt === null && (keepLocal ? b?.ms === lt : rc.ms === null)) c.ms = null;
          else if (rt === null || (b && b.ms === rt)) dirty = true;
          else {
            c.ms = rt;
            c.timed = code;
            kernel?.reactive?.times.set(c.id, rt);
          }
        }
      }
      const Rt = rc.code ?? "";
      let textChanged = false, conflictText = null, text = Rt, sel = null;
      if (L !== Rt) {
        if (b && b.code === Rt) dirty = true; // changed here only: kept
        else if (b && b.code !== L) { // changed on both sides
          dirty = true;
          if (merge) {
            // (the two merged, the selection mapped onto the result; no copy)
            ({ text, sel } = merge({ base: b.code, local: L, remote: Rt, sel: [c.ta.selectionStart, c.ta.selectionEnd] }));
            textChanged = text !== L;
          } else { textChanged = true; conflictText = L; }
        } else { // changed there only
          textChanged = true;
          // (theirs, the selection mapped onto it as above: text inserted before the caret moves it, as a person
          // expects; without the merge (no sync, a revert), the caret keeps its offset)
          if (merge) ({ text, sel } = merge({ base: L, local: L, remote: Rt, sel: [c.ta.selectionStart, c.ta.selectionEnd] }));
        }
      }
      if (textChanged) {
        const dir = c.ta.selectionDirection;
        setInput(c, text);
        if (opts.holdRemote?.()) fromElsewhere.add(c.version);
        if (sel && document.activeElement === c.ta) c.ta.setSelectionRange(sel[0], sel[1], dir);
      }
      if (c.type === "markdown" || c.type === "raw") {
        const attachments = markedAttachments(rc);
        const m = prior && b ? mergeAttachments3(b.attachments, attached, attachments) : { attachments, clash: false };
        if (m.attachments !== attachments) dirty = true;
        if (m.clash) { dirty = true; conflictText ??= L; }
        if (noted || attachmentNotes(rc)) putAttachments(c, m.attachments); else c.attachments = m.attachments;
        if (c.type === "markdown" && textChanged && c.el.classList.contains("rendered")) renderMd(c);
      } else if (c.type === "code" && !c.el.classList.contains("running") && !c.el.classList.contains("queued")) {
        const lo = outputKey(cellOutputs(c)), ro = outputKey(rc.outputs ?? []);
        if (lo !== ro) {
          if (b && b.outputs === ro) { dirty = true; setHostOutputs(c, localMark); } // new output here only: kept, with its mark
          else {
            forgetInteracts(c.out);
            c.out.replaceChildren();
            setHostOutputs(c, remoteMark); // (theirs, with their mark, set before they are drawn)
            c.excluded = false;
            loadOutputs(c.out, rc.outputs);
            replacedOutputs.push(c.id);
            c.ranText = rc.code ?? "";
            c.ranMark = null;
            markEdited(c);
            if (opts.staleOnLoad) { markStale(c); kernel?.reactive?.staleFromElsewhere(c.id); }
            setPrompt(c, rc.n != null ? `[${rc.n}]` : "[ ]");
            // (stale before it had this output, or while it had one: whether that shows is asked again, now of this one)
            if (reactive() && kernel?.reactive?.stale.has(c.id) && !c.problem && !c.el.classList.contains("cancelled") && c.el.classList.contains("stale") === nothingYet(c)) showStatus(c, { state: "stale", why: c.staleWhy ?? "changed" });
          }
        } else {
          // An unchanged result can arrive with its position as the count. Keep the local run prompt.
          // A classic rerun can have identical output and only a new count. Keep that local
          // change when merging an unrelated revision, just as for changed output above.
          if (!reactive() && !textChanged && b && countKey(rc.n) === countKey(b.n) && countKey(rc.n) !== countKey(countOfCell(c))) dirty = true;
          else if (!reactive() || !keepLocal || textChanged) setPrompt(c, rc.n != null ? `[${rc.n}]` : "[ ]");
          // (a replacement that names the metadata: its mark, or none)
          const mark = !keepLocal && "metadata" in rc ? remoteMark : baseMark === null ? localMark || remoteMark : localMark !== baseMark ? localMark : remoteMark;
          // (set even when unchanged: the metadata merged above may be the other side's; the same outputs, now marked
          //  otherwise than they were drawn: drawn again as the mark says (redrawAs))
          setHostOutputs(c, mark);
          if (mark !== localMark) redrawAs(c.out, mark, rc.outputs);
        }
        if (JSON.stringify(c.metadata ?? null) !== JSON.stringify(rc.metadata ?? null) && named) dirty = true;
      } else if (c.type === "code") {
        setHostOutputs(c, localMark); // (running here: its own outputs and mark stay)
        // (saved as it had only part of them: its result is saved at its end, also when that's the one it had before)
        if (outputKey((c.kept ? keptResult(c) : resultOf(c)).outputs) !== outputKey(rc.outputs ?? [])) half = true;
      }
      const fit = fitSource(c.metadata, c.ta.value); // (an older page's edit, which kept the file's text: not kept here)
      if (fit !== c.metadata) { c.metadata = fit; dirty = true; }
      if (c.el.previousElementSibling !== prev) {
        if (sameOrder) dirty = true;
        else prev ? prev.after(c.el) : cellsEl.prepend(c.el);
      }
      prev = c.el;
      if (conflictText !== null) {
        const k = addCell(conflictText, { after: c.el }, false, c.type);
        k.metadata = { ...(fitSource(c.metadata, conflictText) ?? {}), tags: [...(c.metadata?.tags ?? []), "conflict"] };
        if (attached) putAttachments(k, attached); // (this side's, with its own numbers)
        emit("conflict", { id: c.id, copy: k.id });
        prev = k.el;
      }
    }
    // cells here that the incoming document does not have
    for (const c of mine.values()) {
      const b = base?.get(c.id);
      // inserted here, or edited here (its text, its attachments) and deleted there
      const keep = base && (!b || b.code !== textOf(c) || (keepsAttachments(c.type) && !same(b.attachments, markedAttachments(c))));
      if (keep) { dirty = true; continue; }
      if (active === c) activate(null);
      if (opts.holdRemote?.() && c.type === "code") goneThere.add(c.id);
      c.el.remove();
      dropNew(c);
      runOver(c); // (a cell gone with its run queued or under way: that run no longer counts)
    }
    // kept cells go back after the cell they followed here
    for (const c of mine.values()) {
      if (!c.el.isConnected) continue;
      const i = order.indexOf(c.id);
      let after = null;
      for (let j = i - 1; j >= 0 && !after; j--) {
        const p = cells().find((x) => x.id === order[j]);
        if (p && p.el.isConnected && p !== c) after = p.el;
      }
      if (after) after.after(c.el);
      else cellsEl.prepend(c.el);
    }
    if (!cells().length) addCell("");
    relabel();
    // (a revert is not the store's document: the base stays until it is saved)
    if (keepLocal) shown.synced = syncedOf(rev, { ...doc, mode: m ?? mode });
    lastJson = dirty || half ? null : JSON.stringify(snapshot(true)); // a merged change still has to be saved
    // (a save of it was refused, and what it had is in this record, written by another: no longer unsaved)
    const stored = record && prior && rev !== undefined && !dirty && !shown.inflight, refused = stored && failed.has(shown);
    if (refused) { failed.delete(shown); busy.delete(shown); shown.busyError = null; }
    Promise.resolve().then(() => { loading = false; if (dirty) schedule(); });
    if (stored) holds(shown);
    if (refused) { leftSettled(shown); guard(); emit("saved", "saved"); }
    // (a mode from there that the reactive notebook takes, out of R, with no scheduler yet: started, as load does it)
    if (reactive() && !kernel.reactive) reactiveLoad(); else reactiveSync(!!opts.holdRemote?.());
    seedTimes(); // (cells new from there)
    emit("remote", doc, replacedOutputs);
    return !dirty;
  }
  // Replace the cells with a document's (TimeTravel's revert): matched by id
  // and updated in place as for a change made elsewhere, but this one is a
  // change made here, so it is saved (and recorded).
  function replace(doc, { stored = false } = {}) {
    applyRemote(doc, false); // a revert replaces the local text too
    lastJson = null;
    const counts = stored && new Map(doc.cells.map((c) => [c.id, countsOf(c)]));
    Promise.resolve().then(() => flush(counts)); // after applyRemote's own microtask
  }
  // Take back a replacement made here that couldn't be saved: `was`, the document before it, merged in as a change made
  // elsewhere, from `wrote`, the document as the replacement left it, so what was changed here since stays; and saved.
  // (a cell whose text both the replacement and a change since made stays as it is now, whole: a merge could drop typing)
  function takeBack(was, wrote) {
    const { synced } = shown, now = snapshot(), rev = synced?.rev ?? 0;
    const mine = new Map(now.cells.map((c) => [c.id, c])), its = new Map(wrote.cells.map((c) => [c.id, c.code]));
    const typedOver = (c) => its.has(c.id) && mine.has(c.id) && its.get(c.id) !== (c.code ?? "") && mine.get(c.id).code !== its.get(c.id);
    const back = { cells: was.cells.map((c) => (typedOver(c) ? mine.get(c.id) : c)) };
    for (const k of Object.keys({ ...was, ...wrote })) if (k !== "cells") back[k] = JSON.stringify(now[k]) === JSON.stringify(wrote[k]) ? was[k] : now[k];
    shown.synced = syncedOf(rev, wrote);
    applyRemote({ ...back, rev }, true, true);
    shown.synced = synced; // (what the store has didn't change)
    lastJson = null;
    Promise.resolve().then(() => flush()); // after applyRemote's own microtask
  }
  // The store's own document, replacing what's here ("Reload (discard my changes)" after a change on disk): applied as
  // a revert, and taken as the synced base, so a later change from elsewhere merges against it, never against what
  // was discarded. Nothing to save: it is the store's document.
  function adopt(doc) {
    applyRemote(doc, false);
    shown.synced = syncedOf(doc.rev, { ...doc, mode: doc.mode ?? mode });
  }
  // (the changes made elsewhere to the document shown, told by its store `s`)
  function listen(s) {
    unsubscribe = s.subscribe?.((d, o) => { if (o?.clean && !timer) shown.synced = syncedOf(undefined, snapshot()); applyRemote(d, true, false, !!s.appliesSaves); }) ?? null;
    // (2c-3: another device's changes reached this notebook's history: merged with the record by the store, then with
    // what this page shows, its unsaved edits merged cell by cell (applyRemote), and saved.  Every edit is kept, as in
    // CoCalc's Jupyter (plan-exact-only r1): nothing to say)
    if (s.journaled) s.onremote = async () => {
      if (store !== s) return;
      const rec = await s.loadRecord();
      if (!rec || store !== s) return;
      const { j: _j, hash: _h, rev: _r, unjournaled: _u, ...mine } = rec;
      const { doc: merged } = await s.mergeRemote(mine);
      // (`gapHold`, tests only: the merge done, not yet shown (test-doc-sync.mjs 12e))
      if (s.gapHold) await s.gapHold;
      if (store !== s) return;
      // (the merge is not yet the record: shown against the record's own revision, the base its save then needs (a
      // change typed meanwhile kept by applyRemote, cell by cell), and saved: after applyRemote's loading phase,
      // marked unsaved, so even a clean remote change is saved (the correctness review's CORR-2C3-5))
      // (fromConflict: past the check that drops a document no newer than the one shown: the record's revision is it)
      applyRemote({ ...merged, rev: rec.rev }, true, true);
      Promise.resolve().then(() => { if (store !== s) return; lastJson = null; schedule(); });
    };
  }
  // Set a cell's text, keeping the caret where it was if it is being edited.
  function setInput(cell, text, agent) {
    if (agent && cell.ta.value !== text) store?.inputJournal?.agent(agent, cell.id, cell.ta.value, text);
    const focused = document.activeElement === cell.ta, s0 = cell.ta.selectionStart, s1 = cell.ta.selectionEnd;
    setText(cell, text);
    if (focused) cell.ta.setSelectionRange(Math.min(s0, text.length), Math.min(s1, text.length));
    autosize(cell.ta);
    paint(cell);
    markEdited(cell);
    schedule();
  }
  function setMode(m, notify = true) {
    const before = mode, wasReactive = reactive();
    mode = ["python", "sage", "magma", "matlab", "r", "cpython", "gnur", "octave"].includes(m) ? m : "python";
    gateCfg = null;
    for (const c of cells()) paint(c);
    // (a rendered Markdown cell's unlabelled fences are highlighted in the notebook's language: only they are highlighted
    // again, in place, so nothing else in the cell (its pictures, their gates and budgets) is drawn again)
    if (mode !== before) for (const c of cells()) if (c.type === "markdown" && c.el.classList.contains("rendered")) rehighlightFences(c.md);
    // (into R or out of it: the reactive notebook goes off or on, as setReactive does it)
    if (wasReactive && !reactive()) { for (const c of cells()) { clearProblem(c); c.el.classList.remove("cancelled", "error"); unqueue(c); markEdited(c); } emit("budget", budget); }
    if (notify) { emit("mode", mode); schedule(); }
    // (the reactive notebook: its cells are analyzed again in the new language, and stale)
    if (mode !== before && reactive() && kernel.reactive) {
      // (an action in flight runs only in the language it began in: the cells it had queued won't run)
      if (wasReactive) for (const c of cells()) unqueue(c);
      kernel.reactive.reset();
      kernel.remoteGate?.documentReplaced();
    }
    // (a document being shown starts it once its cells are in: load, applyRemote)
    if (!wasReactive && reactive() && !loading) reactiveLoad();
  }

  // ---------------------------------------------------------- for agents
  // An agent's batch of changes, applied together and then run once (the
  // reactive notebook: what they affect reruns, in graph order):
  //   {set: [{id, code?, type?}], insert: [{code, type?, after?: id | null (first), id?}], remove: [id]}
  // `run: false`: nothing runs; with `register` too (a language this page can't run, opts.cantRun), the reactive notebook's
  // scheduler is still told of the cells changed, added and removed, and of no others.
  // Resolves to {ids (of inserted cells), report (the run's), outputs (id -> text of the cells that ran)}.
  async function applyEdits(changes = {}, { run: doRun = true, register = false, budget: b, agent } = {}) {
    const changed = [];
    for (const c of changes.set ?? []) {
      const cell = cellById(c.id);
      if (!cell) throw new Error(`no cell ${c.id}`);
      if (c.type && c.type !== cell.type) {
        if (agent && (c.code == null || c.code === cell.ta.value)) store?.inputJournal?.agent(agent, cell.id, "", "");
        setType(cell, c.type);
      }
      if (typeof c.code === "string" && c.code !== cell.ta.value) setInput(cell, c.code, agent);
      if (cell.type === "markdown") renderMd(cell);
      else if (cell.type === "code") changed.push(cell.id);
    }
    const ids = [];
    for (const c of changes.insert ?? []) {
      const after = c.after === null ? null : c.after !== undefined ? cellById(c.after) : cells().at(-1);
      if (c.after && !after) throw new Error(`no cell ${c.after}`);
      const cell = addCell(c.code ?? "", after ? { after: after.el } : { first: true }, false, c.type ?? "code", c.id ?? null);
      if (agent) store?.inputJournal?.agent(agent, cell.id, "", cell.ta.value);
      ids.push(cell.id);
      if (cell.type === "markdown") renderMd(cell);
      else if (cell.type === "code") changed.push(cell.id);
    }
    const removed = [];
    for (const id of changes.remove ?? []) {
      const cell = cellById(id);
      if (!cell) continue;
      if (agent) store?.inputJournal?.agent(agent, cell.id, cell.ta.value, "");
      if (active === cell) activate(null);
      cell.el.remove();
      dropNew(cell);
      runOver(cell);
      if (cell.type === "code") removed.push(id);
    }
    if (!cells().length) addCell("");
    relabel();
    schedule();
    let report = null;
    if (doRun && reactive()) report = await engine().run(changed, { remove: removed, ...(b !== undefined ? { budget: b } : {}) });
    else if (doRun) for (const id of changed) await run(cellById(id));
    else if (register && reactive()) await engine().run(changed, { remove: removed });
    const ran = report ? report.ran : changed;
    return { ids, report, outputs: Object.fromEntries(ran.map((id) => [id, cellById(id) ? outputText(cellById(id).out) : ""])) };
  }
  // The dependency graph, for agents: each code cell's names and edges, and its state.
  function graph() {
    const r = reactive() ? engine() : null;
    return cells().filter((c) => c.type === "code").map((c, i) => {
      const a = r?.graph.analysis(c.id);
      const cls = c.el.classList;
      // (how its last run ended, from the scheduler: raised, interrupted, waiting)
      // (without a scheduler (R, the reactive notebook off, no kernel): the interpreter's record, the cells whose output
      // it computed, and how the cell's last run in it ended; not the prompt, which a loaded output's count also fills)
      const ran = !!kernel?.ran?.has(c.id);
      const end = r ? r.outcome.get(c.id) : ran ? kernel.ended?.get(c.id) : undefined;
      // Registration alone cannot certify a run. A loaded cell may also
      // have run on this interpreter before reactivity was enabled.
      const unrun = kernel?.parked?.get(c.id)?.pending || (r ? r.submitted(c.id) === undefined || (!end && !ran) : !ran);
      // (an R cell whose run raised (setFailed) is marked as an error is, but its state is a raised run's, as Python's)
      const state = cls.contains("running") ? "running" : cls.contains("queued") ? "queued" : cls.contains("error") ? (c.metadata?.sagebrush?.failed === true ? "failed" : "error") : end === "cancelled" || cls.contains("cancelled") ? "cancelled" : cls.contains("stale") ? "stale" : end === "exception" ? "failed" : end === "stopped" ? "interrupted" : unrun ? "not run" : "ok";
      const written = (n) => (r ? r.written(n) : n);
      return {
        id: c.id, index: index(c), ...(r ? { n: c.position } : {}), state, edited: cls.contains("edited"),
        // (names as written: page-order scoping's xʹ2 is x)
        defines: a ? [...new Set([...a.defs].map(written))] : [], reads: a ? [...new Set([...a.refs].filter((n) => r.graph.definers.has(n)).map(written))] : [],
        ...(a?.mutations?.size ? { mutates: [...new Set([...a.mutations].filter((n) => r.graph.definers.has(n)).map(written))] } : {}),
        parents: r ? [...r.graph.parents(c.id)] : [], children: r ? [...r.graph.children(c.id)] : [],
        ...(r?.errors.has(c.id) ? { errors: r.errors.get(c.id).map(errorText) } : {}),
        ...(r?.times.has(c.id) ? { ms: Math.round(r.times.get(c.id)) } : {}),
        ...(c.metadata?.sagebrush?.manual ? { manual: true } : {}),
      };
    });
  }
  // Recompute everything from scratch in a fresh interpreter and compare
  // with what was shown: resolves to {same, changed: [{id, before, after}], report}.
  // (A difference means an output depended on something besides the code:
  // a mutation the graph does not see, the clock, an unseeded random number.)
  async function verify() {
    if (!kernel) throw new Error("no kernel");
    // (compared whole: pictures by their data, not only their descriptions)
    // (with the ids that pictures number from counters made the same, in
    // their SVG only: the plot's sbclip7, and safeSvg's per-picture prefix s12-)
    // (one to one, in order of first use, so that each reference keeps pointing at its own)
    // (in the parsed SVG's id attributes and references only, not its text)
    const ids = (svg) => {
      const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
      if (doc.querySelector("parsererror")) return svg;
      const names = new Map();
      const norm = (id) => {
        id = id.replace(/^s\d+-/, "");
        if (!/^sbclip\d+$/.test(id)) return id;
        if (!names.has(id)) names.set(id, `sbclip#${names.size}`);
        return names.get(id);
      };
      for (const el of doc.querySelectorAll("*")) {
        for (const { name, value } of [...el.attributes]) {
          if (name === "id") el.setAttribute(name, norm(value));
          else if (/(^|:)href$/.test(name) && value.startsWith("#")) el.setAttribute(name, "#" + norm(value.slice(1)));
          else if (/url\(\s*#/i.test(value)) el.setAttribute(name, value.replace(/url\(\s*#([^)\s]*)/gi, (_, id) => "url(#" + norm(id)));
        }
      }
      return new XMLSerializer().serializeToString(doc);
    };
    // A loaded result has the file's count, one computed here none.
    const whole = (c) => outputKey(saveOutputs(c.out), true, ids);
    const before = new Map(cells().filter((c) => c.type === "code").map((c) => [c.id, [outputText(c.out), whole(c), outputText(c.out, HTML_TEXT_MAX, false), outputText(c.out, Infinity, false)]]));
    const ready = new Promise((resolve) => { const off = kernel.on("ready", () => { off(); resolve(); }); });
    kernel.restart();
    await ready;
    const report = reactive() ? await engine().runAll() : (await Promise.all(cells().map((c) => run(c))), null);
    const same = [], changed = [];
    for (const c of cells()) {
      if (c.type !== "code") continue;
      const after = outputText(c.out), [beforeText, beforeWhole, beforeShort, beforeFull] = before.get(c.id) ?? ["", "", "", ""];
      if (whole(c) === beforeWhole) same.push(c.id);
      else changed.push({ id: c.id, before: beforeText, after, ...(outputText(c.out, HTML_TEXT_MAX, false) !== beforeShort ? {} : outputText(c.out, Infinity, false) === beforeFull ? { pictures: true } : { left_out: true }) }); // (left_out: they differ in the part shortText left out)
    }
    return { same, changed, report };
  }
  // A cell's output as text: pictures by their descriptions, controls by their values, HTML in at most htmlMax characters
  // for all of the cell's HTML outputs, its controls' too; without the controls' ids (a run's own) if !ids.
  function outputText(box, htmlMax = HTML_TEXT_MAX, ids = true, room = { left: htmlMax, skipped: 0 }) {
    const parts = [], outer = arguments.length < 4;
    for (const el of box.children) {
      if (el.tagName === "PRE") parts.push(el.textContent);
      else if (el.tagName === "FIGURE") parts.push(`[picture: ${el.querySelector("svg")?.getAttribute("aria-label") ?? el.querySelector("img")?.alt ?? ""}]\n`);
      else if (el.classList.contains("latex-out") || el.classList.contains("md-out")) parts.push((el.sbBundle?.["text/plain"] ?? el.sbBundle?.["text/latex"] ?? "") + "\n");
      // (HTML, a table say: its text form, else its text as shown, each row a line; a text form that only names the
      // object, as IPython's HTML has ("<IPython.core.display.HTML object>"), says nothing of what is shown)
      else if (el.classList.contains("html-out")) {
        const plain = el.sbBundle?.["text/plain"];
        parts.push(inRoom((typeof plain === "string" && plain.trim() && !NAMES_OBJECT.test(plain.trim()) ? plain : shownText(el)).replace(/\n$/, ""), room));
      }
      // (a remote kernel's isolated markup: its text only; what the frame drew isn't readable from here, by design)
      // (a host's output: its text form; a math one with none, its TeX, as a page-drawn one's text was before #3601)
      // (its HTML's text form in the cell's same limit; a text sent as a list of lines, joined)
      else if (el.classList.contains("host-out")) {
        const t = String(joinText(el.sbBundle?.["text/plain"] ?? hostTex(el) ?? "[output from a remote kernel]"));
        parts.push(el.sbHtml ? inRoom(t.replace(/\n$/, ""), room) : t + "\n");
      }
      else if (el.classList.contains("interact")) {
        const it = interacts.get(el.dataset.key);
        const shown = { ...(it?.values ?? {}) };
        for (const [name, kind] of Object.entries(it?.unkept ?? {})) {
          if (!(name in shown)) continue;
          if (kind === "password") shown[name] = "(a password, not shown)";
          else if (Array.isArray(shown[name])) shown[name] = shown[name].map((f) => (f && typeof f === "object" ? { ...f, content: "(not shown)" } : f));
        }
        parts.push(`[interact ${it?.name ?? ""} id=${ids ? el.dataset.key : ""} values=${JSON.stringify(shown)}]\n` + outputText(el.querySelector(".iout"), htmlMax, ids, room));
      }
    }
    if (outer && room.skipped) parts.push(`[... ${room.skipped} more HTML output${room.skipped > 1 ? "s" : ""} left out ...]\n`);
    return parts.join("");
  }
  // Pictures in an output as PNG (what multimodal agents take), drawn from the SVG.
  async function pictures(box) {
    const out = [];
    // an animation contributes a few of its frames (first, middle, last)
    const svgs = [];
    // a 3D view as it is on the screen (its SVG is only the bounding box)
    for (const canvas of box.querySelectorAll("figure.plot3d canvas")) {
      try { out.push({ type: "image", data: canvas.toDataURL("image/png").split(",")[1], mimeType: "image/png" }); } catch {}
    }
    for (const svg of box.querySelectorAll("figure.plot svg")) {
      if (svg.closest("figure.plot3d")?.querySelector("canvas")) continue;
      const frames = svg.querySelectorAll(":scope > g.sb-frame");
      if (!frames.length) { svgs.push(svg); continue; }
      for (const f of [...new Set([0, frames.length >> 1, frames.length - 1])]) {
        const copy = svg.cloneNode(true);
        copy.querySelectorAll(":scope > g.sb-frame").forEach((g, j) => (j === f ? g.setAttribute("style", "") : g.remove()));
        svgs.push(copy);
      }
    }
    for (const svg of svgs.slice(0, 6)) {
      const w = svg.viewBox.baseVal?.width || 640, ht = svg.viewBox.baseVal?.height || 480;
      const img = new Image();
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(svg));
      try {
        await img.decode();
        const canvas = h("canvas", "", { width: w, height: ht });
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, ht);
        ctx.drawImage(img, 0, 0, w, ht);
        out.push({ type: "image", data: canvas.toDataURL("image/png").split(",")[1], mimeType: "image/png" });
      } catch {}
    }
    return out;
  }
  // Change an @interact's controls and rerun it; resolves to its output box.
  async function setInteract(key, values) {
    const it = interacts.get(key);
    if (!it) return null;
    const names = [];
    for (const [name, v] of Object.entries(values ?? {})) if (it.setters[name]) {
      it.setters[name](v);
      names.push(name);
    }
    await new Promise((resolve) => { it.waiters.push(resolve); changed(it, names); });
    return it.out;
  }

  const api = {
    root,
    /** Every image file this document's Markdown cells refer to, loaded (or found missing): before an export. */
    imagesReady: async () => {
      // Plotly's static image is generated by the real renderer before an export reads the MIME bundle.
      await Promise.all([...root.querySelectorAll("sb-plotly-output")].map((v) => v.prepareImage()));
      if (!imageUrls) return;
      // (the paths of the document as it is now, again after each wait: one reloaded meanwhile, or a new image in it,
      //  is waited for too, until a wait ends with every image it refers to settled)
      //  (always one pass at least: it reads each held image again, so what is exported is what the workspace has now)
      for (let first = true; ; first = false) {
        // (the notebook destroyed meanwhile: nothing more is read)
        if (imageUrls.disposed) return;
        const paths = referencedPaths(snapshot(), fileFolder);
        if (!first && paths.every((p) => imageUrls.settled(p))) return;
        await imageUrls.ready(paths);
      }
    },
    /** `doc` with its file images embedded as Jupyter's {mime: base64}, from the bytes loaded (imagesReady first), and
     * the names of any that couldn't be (image-store.ts embedAttachmentsWith): for an export that leaves this browser. */
    embedImages: (doc) => embedAttachmentsWith(doc, fileFolder, (p) => imageUrls?.bytes(p) ?? null),
    resultKey: (c) => outputKey(c.out ? cellOutputs(c) : c.outputs ?? [], true),
    get kernel() { return kernel; },
    get mode() { return mode; },
    get meta() { return meta; },
    get active() { return active; },
    // (run and runAll: programmatic, so with no person's consent; runAllGesture: only from a person's Run all handler)
    cells, addCell: asked(addCell), seenNow, leaveEdited, run: (cell, { seen } = {}) => (opts.onExplicitRun?.([cell.id], seen), seen && !reactive() ? runSeen([cell], seen) : run(cell, false, false, null, seen)), runAll: ({ seen } = {}) => (opts.onExplicitRun?.(undefined, seen), runAll(false, seen)), runAllGesture: () => runAll(true), interrupt, clearOutputs: asked(clearOutputs),
    /** A fresh interpreter; the outputs stay, marked stale until their cells run again. */
    restart() { kernel?.restart(); },
    /** Use another interpreter (each notebook its own, on the full page): the outputs shown become stale unless it made them. */
    setKernel(k, { stale = true } = {}) { if (k === kernel) return; bindKernel(k); relabel(); if (stale) for (const c of cells()) markStale(c); },
    /** The reactive notebook (design/reactive-notebook.md): on or off, and its budget (ms; Infinity: autorun, 0: lazy). */
    setReactive(on) { reactiveOn = !!on; gateCfg = null; relabel(); if (on) reactiveLoad(); else for (const c of cells()) { clearProblem(c); c.el.classList.remove("cancelled", "error"); markEdited(c); } if (!on) emit("budget", budget); },
    /** the scheduler (null until the document is loaded, or when off); reactiveOn: whether the notebook is reactive */
    get reactive() { return reactive() ? kernel.reactive ?? null : null; },
    get reactiveOn() { return reactive(); },
    get budget() { return budget; },
    setBudget(ms, { save = true } = {}) {
      budget = ms;
      if (kernel?.reactive) kernel.reactive.budget = ms;
      // (kept in the document: "always", "never" or milliseconds)
      if (save) patchMeta({ autorun: ms === Infinity ? "always" : ms <= 0 ? "never" : ms });
      emit("budget", ms);
    },
    setManual,
    /** Files changed outside the notebook's cells (uploaded, deleted): the cells that read them rerun (the reactive notebook). */
    filesChanged(paths) { return reactive() && kernel.reactive ? kernel.reactive.filesChanged(paths) : Promise.resolve(null); },
    // (what each cell's last run read, by cell id: the Share dialog's runtime evidence, share-ux-plan r2 §2.1)
    fileReads() { return reactive() && kernel.reactive ? new Map([...kernel.reactive.files].map(([id, io]) => [id, [...(io.found ?? io.reads)]])) : new Map(); },
    /**
     * Each code cell's output key, time from root, whether a widget moved
     * since it ran, and how many files its last run, and those of the cells
     * it depends on, read (design/outputs.md):
     * {id: {key, ms, fromRoot, untimed, widget, reads}}, or null when the
     * notebook is not reactive.  A key is null for
     * a cell with an error or a missing file lookup, or reading from one.
     */
    async outputKeys() {
      const r = reactive() ? kernel.reactive : null;
      if (!r || !crypto.subtle) return null;
      const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
      const keys = await r.keys({ mode, seed: (id) => `${meta.seed ?? ""}:${id}`, hash: async (t) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))) });
      // (built from entries: an id is any string, "__proto__" too, SEC-781-1)
      return Object.fromEntries(cells().filter((c) => c.type === "code").map((c) => {
        const { ms, untimed } = r.fromRoot(c.id);
        // (files read by it or by anything it depends on: its key doesn't say their bytes, SEC-B88-2)
        let reads = 0, key = keys.get(c.id) ?? null;
        for (const a of r.graph.closure([c.id], { children: false })) {
          const io = r.files.get(a);
          if (!io) continue;
          reads += (io.found ?? io.reads).length;
          if (io.found) key = null; // a missing path can appear: don't cache this output either
        }
        return [c.id, { key, ms: r.times.get(c.id) ?? null, fromRoot: ms, untimed, widget: r.widgetDriven.has(c.id), reads }];
      }));
    },
    /** Run cells (ids) and delete others as one action, then what depends on them (the reactive notebook; resolves to its report). */
    // (programmatic: never with a person's consent)
    // (an explicit run, as run and runAll are (Run stale's, the page's): a permission widened since this interpreter
    // started starts a new one first (confinement phase 2), whose restart makes every cell stale)
    runCells(ids, { consent: _consent, ...o } = {}) { if (opts.refuseRun?.(null)) return Promise.resolve(null); if (heldWhy) return runLater(ids.map((id) => cellById(id)).filter(Boolean), () => this.runCells(ids, o)); opts.onExplicitRun?.(ids, o.seen); const which = () => ids.map((id) => cellById(id)).filter(Boolean); return reactive() ? engine().run(ids, o) : o.seen ? runSeen(which(), o.seen, ids) : Promise.all(which().map((c) => run(c))); },
    applyEdits: async (...a) => asked(applyEdits)(...a), graph, verify, fixRedefinitions: asked(fixRedefinitions),
    setMode: asked(setMode), setType: asked(setType), setInput: asked(setInput), renderMd, select, edit, figures, setFigures: asked(setFigures),
    /** X1: load the language's environment now, for the user's choice of it (index.html's menu). */
    warm,
    staleNow, runStale,
    /** Measure every editor again now (after the notebook was hidden). */
    resize() { cellsEl.querySelectorAll(".ed textarea").forEach(autosize); },
    load, snapshot, storeSnapshot, applyRemote, replace: asked(replace), takeBack, adopt, flush, saved,
    setMeta: patchMeta,
    /** Count this document's pictures in `budget` (a board's: shared by its
     * pictures, notes and code, afresh for each document shown, image-size.ts). */
    usePictures(budget) { pixels = budget; },
    /** Count the pictures the code cells show in the budget now (another document shown, keeping them): past it, placeholders; placeholders that fit, shown. */
    recountPictures,
    /** The next run's prompt number less one (after TimeTravel replayed runs). */
    setExecCount(k) { if (kernel) kernel.execCount = k; else execCount = k; },
    /** Use a store: show its document, save changes to it, apply its changes from elsewhere. */
    // (`read`: called once it is read, right before it is shown: the page's edit hold, let go as this one's own is)
    async attach(s, read) {
      // (I3: an attach that a later one overtakes while it loads shows nothing: the later one decides what's shown)
      const my = ++attachSeq;
      moveOver?.();
      let finish;
      const opening = attaching = { store: s, done: new Promise((resolve) => { finish = resolve; }) };
      endHold?.();
      const overtaken = async () => {
        if (s.journaled && s !== store && s !== attaching?.store) try { await s.release(); } catch {}
        finish(false);
        throw Object.assign(new Error("another notebook was opened here meanwhile"), { navWon: true });
      };
      if (timer) flush();
      // This notebook's own saves still under way, a late result's too, must land before the read (and release its
      // journal lock), else what they hold is shown as it was before, as saved, and the next edit saved over it. A store
      // told of what is queued (noteQueued) shows that itself, and a save to a project may take long, or be offline.
      // (Until a result ends that waits for this opening to finish: it can't be waited for here.)
      // (A notebook kept in this browser waits only for a late result, which nothing applies here once it has landed: an
      // edit's save is applied to the notebook shown when it lands (subscribe), its revision checked by the next one, and
      // it may wait long for the lock another tab holds, with nothing opened meanwhile. A store isn't told of its own
      // saves: the one shown opened again itself waits for them)
      const pending = s.appliesSaves && s !== store ? lateSaves : unsettled;
      for (let own; !s.noteQueued && !opening.late && (own = pending.get(saveKey(s)));) {
        // (the notebook shown opened again itself is held too: what was typed into it would be replaced by the read; what
        // changes it all the same, a run's output, is saved, and waited for, before the read)
        if (!endHold && (!store || saveKey(store) === saveKey(s))) holdEdits();
        await own;
        if (my !== attachSeq) return overtaken();
        if (timer) flush();
      }
      // (while the next document loads, the one shown stays shown, editable, and attached to its own store: an edit typed
      //  meanwhile is saved to it, never dropped (a Codex review: a keystroke in B lost mid-switch))
      // (a journal's store reads and merges by its own rules)
      const kept = s.appliesSaves && !s.journaled;
      let doc, saves;
      try {
        // (read again if a save of it landed or was answered during the read, which may be from before it)
        do { saves = underWay.get(saveKey(s)); doc = await s.load(); } while (kept && my === attachSeq && saves !== underWay.get(saveKey(s)));
      } catch (e) {
        if (attaching === opening) attaching = null;
        if (my === attachSeq) endHold?.();
        finish(false);
        throw e;
      }
      // (an attach whose read is overtaken by a later attach or detach shows nothing and rejects: a slow read (a
      //  project file read again on reconnect) never replaces the notebook opened meanwhile, #6278)
      //  A journal's store overtaken so is let go (its writer lock, its history), as the page lets go a store it leaves
      //  (switchJournal): never shown, nothing else would; not when it is the store shown or attaching now
      if (my !== attachSeq) return overtaken();
      attaching = null;
      if (timer) flush();
      keepLast();
      unsubscribe?.();
      unsubscribe = null;
      store = null;
      endHold?.();
      read?.();
      // (the notebook on screen, let go and opened again, a save of it having failed: as if never left; not a store that
      // shows what is queued itself (noteQueued))
      const was = onScreen && !s.noteQueued && !onScreen.key.inflight && saveKey(onScreen.st) === saveKey(s) ? onScreen : null, unsaved = was && failed.get(was.key);
      const last = kept && !unsaved ? lastUnsaved(saveKey(s), doc) : null, record = doc;
      if (last) doc = { ...withLateResult(last.mine, last.mine.last ?? last.doc), rev: record.rev };
      const aside = s.readOnly || unsaved || last ? null : asides.get(saveKey(s));
      if (unsaved) doc = loadUnsaved(doc, s, was, unsaved);
      else if (aside) doc = loadAside(doc, s, aside);
      else load(doc, s);
      if (last) follow(last, record, s);
      store = s;
      finish(true);
      // (another document now shown, said even when no cell is active (no "active" event then): what follows a document
      //  (the CoCalc entry's "changed on disk" dialog) puts itself away or comes back, web/cocalc/entry-writes.js)
      emit("attached", s);
      guard();
      // (`clean`, from a store that asks rather than merges: nothing here was unsaved, so what is shown is the base, however
      //  it was saved (the dialog's Overwrite isn't one of this notebook's own saves: an older base made the text it wrote
      //  a conflict, kept in a second cell))
      listen(s);
      return doc;
    },
    /** The notebook shown goes on in `s`, a store of the same record (sync's journal, turned on under it; or the one it
     * has, read again): its cells, the cursor and what runs stay as they are. What was typed, or came of a run, since its
     * last save is merged with the record, as with a change made elsewhere, and saved there. If another
     * tab writes the record by now, that is shown ("overtaken" said first, with this page's text still there). Rejects, this
     * notebook as it was, if `s` can't be read or another is opened meanwhile (`navWon`). */
    async moveTo(s) {
      const was = store, key = saveKey(s), my = attachSeq;
      if (!was || saveKey(was) !== key) throw new Error("another notebook is shown");
      if (timer) flush();
      while (unsettled.has(key)) await unsettled.get(key);
      // (another opened meanwhile isn't kept waiting for this read, which may never end)
      const doc = await Promise.race([s.load(), new Promise((r) => { moveOver = r; })]);
      moveOver = null;
      if (my !== attachSeq || store !== was) {
        if (s !== was) try { await s.release?.(); } catch {}
        throw Object.assign(new Error("another notebook was opened here meanwhile"), { navWon: true });
      }
      // (another tab writes it: what this page has and its store doesn't, a run's result or a picture among it, is joined
      //  with what that one wrote once this page writes: attach)
      if (s.readOnly && shown.synced) {
        const mine = snapshot();
        if (timer || failed.has(shown) || busy.has(shown) || runsUnderWay.size || JSON.stringify(mine) !== lastJson) asides.set(key, { doc: mine, base: shown.synced });
      }
      clearTimeout(timer);
      timer = null;
      // (a save refused since the record went over to `s`: what it had is here, and is saved there)
      failed.delete(shown); busy.delete(shown); shown.busyError = null;
      leftSettled(shown); // (and not waited for once another showing takes its place)
      unsubscribe?.();
      unsubscribe = null;
      // (what was typed here and isn't saved: kept by the page (page/cells-kept.ts), and put back once this tab writes)
      // (and it can't be edited from this step on, so that it isn't put back before)
      if (s.readOnly) { emit("overtaken"); wantReadOnly = true; applyReadOnly(); }
      if (s !== was) was.onHistoryCommit = null;
      store = s;
      for (const [cell, st] of runsUnderWay) if (st === was && s !== was) { emit("running", false, was); runsUnderWay.set(cell, s); emit("running", true, s); }
      // (another tab writes it: shown as that has it)
      if (s.readOnly) adopt(doc);
      else {
        applyRemote(doc, true, true);
        lastJson = null;
        Promise.resolve().then(() => { if (store === s) schedule(); }); // after applyRemote's own microtask
      }
      emit("attached", s, true);
      guard();
      listen(s);
    },
    /** A save of a document no longer shown here met a change made
     * elsewhere: `f(doc, theirs, key)` keeps `doc` (what that save had)
     * somewhere of its own, never over theirs; `key` is the same for every
     * such save of one showing of a document, so a later one can go where
     * the first went.  saved() waits for it, and tries again what it failed
     * to keep (rejecting while any isn't kept).  Returns the one it replaces. */
    /** Before another document is shown: resolves if this one may be left;
     * else (MAX_LEFT documents left with saves not yet made or kept) tries
     * those again and rejects, saying why, if they still aren't (LIMIT-900-2). */
    async mayLeave() {
      if (leftCount() < MAX_LEFT) return;
      await saved().catch(() => {});
      const n = leftCount();
      if (n >= MAX_LEFT) throw Object.assign(new Error(`changes to ${n} notebooks you left aren't saved or kept yet${unkept.size ? ` (${[...unkept.values()].at(-1).error?.message ?? "not kept"})` : ""}: another opens once they are`), { leaving: true });
    },
    /** Resolves once no save of `st`'s notebook is under way, whether they were made or not. */
    async storeSettled(st) { for (let p; (p = unsettled.get(saveKey(st)));) await p; },
    /** What isn't saved and waits for no save, a sentence for each notebook: those left, and the one shown while another
     * tab writes it (nothing is sent from here then). What the one shown says of its own save is not here ("saved"). */
    get unsaved() {
      const out = new Map([...unkept].filter(([key, u]) => !(u.why?.shown && key === shown)).map(([key, u]) => [key, u.says]));
      for (const [key, f] of failed) {
        if (key !== shown) out.set(key, leftSays(f.sent, f.error?.message ?? f.error));
        else if (store?.readOnly) out.set(key, `not saved: ${meta.name ?? "this notebook"}, shown here: another tab is writing it, and your changes are saved once this one can`);
      }
      return [...out.values()];
    },
    /** Documents left here with saves not yet made, or not kept (LIMIT-900-2). */
    get leftOutstanding() { return leftCount(); },
    /** Saves of documents no longer shown that met a change made elsewhere and couldn't be kept: only in this page. */
    get unkeptCount() { return unkept.size; },
    /** The document shown now, as a key (a new one each time a document is shown): the `left` of what saved() rejects
     * with, when it names a notebook left. */
    get docKey() { return shown; },
    /** Why nothing may change the document just now (lockEdits' `why`), or null. */
    get heldWhy() { return heldWhy; },
    /** Whether the document shown was opened with what this page had of it as another tab came to write it (loadAside). */
    get broughtBack() { return !!shown.back; },
    /** The cells of the document shown as its store has them, as far as is known here: id, type and text; null: not known. */
    get savedCells() { return shown.synced?.doc?.cells.map(({ id, type, code }) => ({ id, ...(type ? { type } : {}), code })) ?? null; },
    // A run can start after flush() and before this version reaches TimeTravel.
    get pendingAutosaveId() { return store?.onHistoryCommit && shown.inflight ? shown.autosaveId : undefined; },
    /** Why the saves of the document `key` (docKey, taken while it was shown) aren't made, said as saved() says it, or
     * that a copy of it couldn't be kept; null if neither (saved, or still to save): saved() names only one notebook. */
    saveFailure(key) {
      const f = failed.get(key);
      if (f) return key === shown ? f.error : Object.assign(new Error(`${f.sent?.name ?? "a notebook"}, a notebook you left: ${f.error?.message ?? f.error}`), { left: key });
      return unkept.get(key)?.error ?? aside.get(key) ?? null;
    },
    /** Resolves once no save of the notebook or file `key` (its store's id or saveKey) is under way. */
    async settled(key) { while (unsettled.has(key)) await unsettled.get(key); },
    /** Replace what `st` holds with `write()`, in its turn: after the saves of that notebook still under way (else one
     *  of them, older, would land over it), and before any later save or opening of it. Resolves as `write` does. */
    replaceStored(st, write) {
      const key = saveKey(st), before = unsettled.get(key);
      // (the shown file written again by Save As: a save of it that failed before this is answered, said and counted so)
      const mine = store && saveKey(store) === key ? shown : null, seq = mine?.saveSeq ?? 0, own = store, doc = mine && snapshot();
      const done = (before ? before.then(write) : Promise.resolve().then(write)).then((r) => {
        landedNow(st);
        if (mine) {
          own.unsure?.(st);
          const said = failed.has(mine);
          saveSucceeded(mine, seq);
          if ((busy.get(mine) ?? Infinity) <= seq) busy.delete(mine);
          leftSettled(mine);
          if (said && mine === shown && !failed.has(mine)) emit("saved", "saved");
        }
        return r;
      }, (e) => {
        // (it may be cut short now: the notebook that was shown from it, left since or not, is saved again, whole, as any
        // save after one that failed: never over what something else wrote there since)
        if (mine) {
          own.unsure?.(st);
          if (mine === shown && store === own) { lastJson = null; flush(); }
          else if ((mine.saveSeq ?? 0) === seq) queueSave(mine, own, doc, JSON.stringify(doc), mine.remoteSeen);
        }
        throw e;
      });
      settles(key, done);
      // (saved() waits for it, as for any save)
      savesPending++;
      saveChain = Promise.all([saveChain, done.catch(() => {}).finally(() => { savesPending--; guard(); })]);
      return done;
    },
    onDetachedConflict(f) { const was = detachedConflict; detachedConflict = f; return was; },
    detach() {
      attachSeq++; attaching = null;
      moveOver?.();
      endHold?.();
      if (timer) flush();
      // A queued departure save writes the editor's positions. The previous revision's
      // counts (storeSnapshot) only describe the record when no save is in flight.
      if (store?.updateExisting && store.id === meta.id && [...runsUnderWay.values()].includes(store))
        shown.left = { st: store, doc: shown.inflight ? snapshot() : storeSnapshot() };
      keepLast();
      unsubscribe?.(); unsubscribe = null;
      if (store?.journaled) store.onremote = null;
      if (store) { keepFailed(); onScreen = { key: shown, st: store, typed }; }
      store = null; shown = { synced: null, remoteSeen: 0 }; leftChanged(); guard();
    },
    get store() { return store; },
    /** Forget every unsaved document, shown or left, and what its failed saves sent (a confirmed discard: signing out
     *  of a CoCalc project): nothing of it is kept, sent again or asked about before leaving. */
    discardUnsaved() {
      if (timer) { clearTimeout(timer); timer = null; }
      discarded.add(shown);
      asides.clear(); shown.joined = null;
      for (const k of outstanding) { discarded.add(k); if (k.departure) { discarded.add(k.departure); k.release(); } }
      failed.clear(); unkept.clear(); busy.clear(); outstanding.clear(); leftChanged(); guard();
    },
    on(event, f) { (listeners[event] ??= []).push(f); return () => { listeners[event] = listeners[event].filter((g) => g !== f); }; },
    showKeys() { keysDlg.showModal(); },
    setReadOnly(ro) { wantReadOnly = !!ro; applyReadOnly(); },
    /** Read-only now, as asked or while an edit lock is held ("readonly" says each change). */
    get readOnly() { return !!opts.readOnly; },
    /** Whether a cell runs here or waits to: also one whose Run was asked for and is still being planned. */
    get underWay() { return runsUnderWay.size > 0 || underWayHere() || !!kernel?.reactive?.busy; },
    /** Hold the editor read-only (on) or let one hold go (off), whatever setReadOnly asks meanwhile: read-only while any
     *  hold is out, then as setReadOnly last asked (#6279: a reconnect's read and a sign-out each hold it). */
    lockEdits(on, why) { editLocks = Math.max(0, editLocks + (on ? 1 : -1)); if (why) heldWhy = on ? why : null; applyReadOnly(); if (why && !on) runWaiting(); },
    /** Lock the edits (cells' text, adding, moving, deleting, retyping cells) while every run goes on as ever (#6276). */
    // (changed, every field follows it; unchanged (the page calls it right after setReadOnly each time the writer
    //  changes), a field is only ever locked again, never unlocked: one held read-only since (a field that can't take
    //  its kept input yet) stays so, and a notebook already run-only still has every field locked and its guard checked)
    setRunOnly(on) {
      const changed = !!opts.runOnly !== !!on;
      opts.runOnly = !!on; root.classList.toggle("runonly", !!on);
      for (const c of cells()) c.ta.readOnly = changed ? locked() : (c.ta.readOnly || locked());
      dropGestures();
      guard();
    },
    get runOnly() { return !!opts.runOnly; },
    // outputs, for other places (a console's picture panel) and agents
    output: { text: appendText, display: appendDisplay, interact: renderInteract, forget: forgetInteracts, sink: areaSink },
    /** Why a cell can't run (its syntax error, a cycle, a name defined twice), or null. */
    problemOf,
    outputText, pictures, interacts, setInteract, saveOutputs, loadOutputs,
    destroy() {
      api.detach();
      // (the images held for showing and exporting let go: their blob: URLs revoked, their bytes dropped)
      imageUrls?.dispose();
      observer.disconnect();
      runWatch.disconnect();
      sizeObserver?.disconnect();
      removeEventListener("resize", resizeAll);
      document.fonts?.removeEventListener("loadingdone", resizeAll);
      removeEventListener("visibilitychange", onHidden);
      removeEventListener("beforeunload", onBeforeUnload);
      guarded = false;
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("selectionchange", onSelectionChange);
      for (const c of [...mdNew]) closeBlocks(c);
      for (const el of [completer, menu, dropline, keysDlg]) el.remove();
      activate(null);
      forgetInteracts(root);
      interacts.clear();
      away.clear();
      trash.length = 0;
      cellsEl.textContent = ""; // (its cells, and what was typed into their controls, not kept by cells() either)
      destroyed = true; // (a run still going draws no interact that is kept: interactLive)
      root.replaceChildren();
      root.classList.remove("sbnb", "readonly");
    },
  };
  return api;
}
