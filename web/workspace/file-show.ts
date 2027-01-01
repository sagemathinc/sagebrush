// A file shown as it is, read only (the Agents prototype's host-files.ts renderHostFile, without its host transport):
// a notebook as its cells, outputs filtered as the review page filters them (text, and PNG, JPEG or WebP pictures; HTML,
// SVG run as a page and everything else taken out), Markdown rendered by the page's own renderer, a picture as a picture,
// text as code in colour, anything else with its size; and Download, its bytes as a file of its name. What a place sends
// is content an agent may have written: shown, never run.
import { filterOutputs } from "./review/outputs";
import { colorBlock } from "../agents/code-color";
import { drawPicture } from "./picture";

export type ShownFile = { path: string; name: string; bytes: Uint8Array; mime: string; size: number; mtime: number };

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const textOf = (v: unknown) => (Array.isArray(v) ? v.join("") : typeof v === "string" ? v : "");
const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;
const TEXTY = /^(text\/|application\/(json|x-ipynb\+json|javascript|xml|x-tex|x-sh))/;
/** A file's type by its extension, for what is shown and downloaded. */
export const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", pdf: "application/pdf", ipynb: "application/x-ipynb+json", md: "text/markdown", json: "application/json", txt: "text/plain" };

/** Download: the file's bytes, as a file of its name. */
export function downloadButton(f: ShownFile): HTMLButtonElement {
  const b = el("button", "host-dl", "Download");
  b.type = "button";
  b.onclick = () => {
    const url = URL.createObjectURL(new Blob([f.bytes as BlobPart], { type: "application/octet-stream" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: f.name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  return b;
}

/** The file, shown in `box`. `md` is the page's Markdown renderer (it returns safe HTML). Returns its text, if it's text. */
export function renderShownFile(box: HTMLElement, f: ShownFile, md: (src: string) => string): string {
  const text = () => new TextDecoder().decode(f.bytes);
  const ext = (/\.([A-Za-z0-9]+)$/.exec(f.name)?.[1] ?? "").toLowerCase();
  if (ext === "ipynb") {
    let doc: any;
    try { doc = JSON.parse(text()); } catch { box.append(el("pre", "code", text())); return text(); }
    // (the review page's filter decides only whether its outputs are too large to show; each output is drawn here, as
    //  text or as a picture (PNG, JPEG, WebP, or SVG in an <img>, where it can't run anything); HTML and the rest not)
    const raw = JSON.parse(text());
    const r = filterOutputs(doc, "(an output this view doesn't show)");
    doc = raw;
    const nb = el("div", "host-nb");
    if ("refused" in r) nb.append(el("p", "muted", `Its outputs are too large to show here (${r.refused}); the cells' sources follow.`));
    for (const c of Array.isArray(doc?.cells) ? doc.cells : []) {
      const src = textOf(c?.source);
      if (c?.cell_type === "markdown") { const d = el("div", "host-nb-md"); d.innerHTML = md(src); nb.append(d); continue; }
      const cell = el("div", "host-nb-cell");
      const n = c?.execution_count;
      cell.append(el("div", "host-nb-in", Number.isInteger(n) ? `[${n}]` : "[ ]"), el("pre", "code", src));
      if (!("refused" in r)) for (const o of Array.isArray(c?.outputs) ? c.outputs : []) {
        const out = el("div", "host-nb-out");
        if (o?.output_type === "stream") out.append(el("pre", `out ${o.name === "stderr" ? "err" : ""}`, textOf(o.text)));
        else if (o?.output_type === "error") out.append(el("pre", "out err", (textOf(o.traceback) || `${textOf(o.ename)}: ${textOf(o.evalue)}`).replace(ANSI, "")));
        else {
          const data = o?.data ?? {};
          const pic = ["image/png", "image/jpeg", "image/webp"].find((m) => typeof textOf(data[m]) === "string" && textOf(data[m]));
          const svg = textOf(data["image/svg+xml"]);
          if (pic) { const img = el("img", "host-nb-img"); img.alt = "output"; img.src = `data:${pic};base64,${textOf(data[pic]).replace(/\s+/g, "")}`; out.append(img); }
          else if (svg && svg.length < 4 << 20) { const img = el("img", "host-nb-img"); img.alt = "plot"; img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; out.append(img); }
          else if (data["text/plain"] !== undefined) out.append(el("pre", "out", textOf(data["text/plain"])));
          else if (Object.keys(data).length) out.append(el("p", "muted", "(an output this view doesn't show)"));
        }
        if (out.childNodes.length) cell.append(out);
      }
      nb.append(cell);
    }
    box.append(nb);
    return text();
  }
  if (/^image\/(png|jpeg|gif|webp|svg\+xml)$/.test(f.mime)) {
    const img = el("img", "host-img");
    img.alt = f.name;
    drawPicture(img, f.mime, f.bytes, (w) => el("p", "muted", `This picture can't be drawn here (${w}): download it.`));
    box.append(img);
    return "";
  }
  // (a PDF: this page shows no frame of its own content, so it opens in a tab of its own, as the browser shows PDFs)
  if (f.mime === "application/pdf") {
    const p = el("div", "host-pdf");
    const open = Object.assign(el("button", "host-dl", "Open"), { type: "button", title: "The PDF in a new tab, as your browser shows it" }) as HTMLButtonElement;
    open.onclick = () => { const url = URL.createObjectURL(new Blob([f.bytes as BlobPart], { type: "application/pdf" })); window.open(url, "_blank", "noopener"); setTimeout(() => URL.revokeObjectURL(url), 60_000); };
    p.append(el("p", "muted", `${f.name}: a PDF, ${f.size.toLocaleString("en")} bytes.`), open);
    box.append(p);
    return "";
  }
  if (ext === "md" || ext === "markdown") { const d = el("div", "host-md"); d.innerHTML = md(text()); box.append(d); return text(); }
  // (text: in colour, as the chat's code blocks are (its extension says the language, else it's guessed); escaped, never
  //  markup; a large file plain)
  if (TEXTY.test(f.mime) || f.mime === "application/octet-stream" && f.size < 2 << 20 && !f.bytes.slice(0, 4096).includes(0)) {
    const pre = el("pre", "code");
    if (f.size < 512 << 10) pre.innerHTML = colorBlock(text(), ext); else pre.textContent = text();
    box.append(pre); return text();
  }
  box.append(el("p", "muted", `${f.name}: ${f.size.toLocaleString("en")} bytes, not shown here.`));
  return "";
}
