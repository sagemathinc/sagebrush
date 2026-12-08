// ci: web-runner order=200 runner=bun chrome
// Images in notebook Markdown cells (#1872), on the real notebook page with this browser's workspace:
//  N1. a PNG pasted into a Markdown cell: saved as /Attachments/nb-<the notebook's ref>/<random>.png with its bytes,
//      the cell gets `![image](attachment:<name>)` and an attachment entry {"sagebrush/file": path};
//  N2. drawn: an <img> with a blob: URL, sized within the page's pixel budget;
//  N3. Download's .ipynb embeds it as Jupyter's {"image/png": base64} of the very bytes, the source unchanged;
//  N4. a drop works the same; a paste of an SVG is refused, said in the status line, nothing saved; a code cell takes
//      no image;
//  N5. an .ipynb uploaded with PNG, GIF and SVG attachments: the raster ones extracted to files (the cells refer to
//      them), the SVG kept inline; exported again, the attachments and sources are the same (round trip);
//  N6. an ill-formed reference ({"sagebrush/file": "/private/..."}) shows as missing and is never read;
//  N13. Files > Duplicate of such a notebook: the copy has the images embedded (its own folder), shows and exports them.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/workspace/test-notebook-images.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { startServe } from "../test-port.mjs";
import { browser } from "../agents/a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname;
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 800) : "")); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
// (a w x h PNG, 1-bit grayscale, all black, whole: its rows deflated, so a large one is a few kilobytes; base64;
//  phys: a pHYs chunk's [x, y, unit], its density; turn: an eXIf chunk's orientation, 1 to 8)
function grayPng(w, h, phys, turn) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const v of buf) c = crcTable[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const head = Buffer.alloc(4); head.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]), sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([head, body, sum]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 1; ihdr[9] = 0;
  const raw = Buffer.alloc(h * (1 + Math.ceil(w / 8)));
  const ph = Buffer.alloc(9);
  if (phys) { ph.writeUInt32BE(phys[0], 0); ph.writeUInt32BE(phys[1], 4); ph[8] = phys[2]; }
  // (EXIF, big-endian: its header, then one entry, the orientation (0112), a short)
  const exif = Buffer.from([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, turn ?? 1, 0, 0, 0, 0, 0, 0, 0, 0]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), ...(phys ? [chunk("pHYs", ph)] : []), ...(turn ? [chunk("eXIf", exif)] : []), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]).toString("base64");
}

let server;
const sitePort = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const site = `http://127.0.0.1:${sitePort}`;
const B = await browser();
// (a real 3x2 PNG, so a drawn image can be decoded: its pixels, not only its header)
const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGM4IScHQQxwFgBBAAYZPEVBlgAAAABJRU5ErkJggg==";
const PNG_JS = `Uint8Array.from(atob("${PNG_B64}"), (c) => c.charCodeAt(0))`;
const PNG = new Uint8Array(Buffer.from(PNG_B64, "base64"));
/** whether every <img> matched by `sel` decodes, and their natural widths */
const decoded = (P, sel) => P.ev(`Promise.all([...document.querySelectorAll(${JSON.stringify(sel)})].map((i) => i.decode().then(() => i.naturalWidth, () => 0)))`);
const b64 = (u) => Buffer.from(u).toString("base64");
const NB = "window.sagebrush.notebook", T = "window.sagebrush.imagesTest", W = "window.sagebrush.workspace";
try {
  const P = await B.tab();
  await P.send("Page.navigate", { url: `${site}/` });
  await P.until(`!!(window.sagebrush?.notebook && window.sagebrush.workspace && ${T}.ref() && document.querySelector("#cells .cell"))`, 30000);
  await sleep(1000);
  const ref = await P.ev(`${T}.ref()`);

  // ---- N1: paste into a Markdown cell
  const at = await P.ev(`(() => { const c = ${NB}.addCell("Look:", null, false, "markdown"); return ${NB}.cells().indexOf(c); })()`);
  const cellJs = `${NB}.cells()[${at}]`;
  /** a paste or drop of `files` (bytes expressions) on a cell's element; true if the page took it (preventDefault) */
  const give = (i, files, { drop = false, text = "" } = {}) => P.ev(`(() => {
    const dt = new DataTransfer();
    for (const [bytes, name, type] of ${files}) dt.items.add(new File([bytes], name, { type }));
    if (${J(text)}) dt.setData("text/plain", ${J(text)});
    const el = ${NB}.cells()[${i}].el.querySelector("textarea") ?? ${NB}.cells()[${i}].el;
    const e = ${drop} ? new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }) : new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
    el.dispatchEvent(e);
    return e.defaultPrevented;
  })()`);
  const took = await give(at, `[[${PNG_JS}, "shot.png", "image/png"]]`);
  await P.until(`/attachment:/.test(${cellJs}.ta.value)`, 10000).catch(() => {});
  const c1 = await P.ev(`(() => { const c = ${cellJs}; return { text: c.ta.value, att: c.attachments }; })()`);
  const name = /attachment:([^)]+)\)/.exec(c1.text)?.[1];
  const path = c1.att?.[name]?.["sagebrush/file"];
  ok(took && new RegExp(`^/Attachments/nb-${ref}/[0-9a-f]{24}\\.png$`).test(path ?? "") && /^Look:\n\n!\[image\]\(attachment:[0-9a-f]{24}\.png\)$/.test(c1.text) && Object.keys(c1.att[name]).join() === "sagebrush/file", "N1: a pasted PNG: saved in /Attachments/nb-<ref>/, the cell refers to it as Jupyter's attachment:name", { c1, ref });
  const saved = await P.ev(`(async () => { const r = await ${W}.read(${J(path ?? "/none")}).catch(() => null); return r?.content ? [...r.content] : null; })()`);
  ok(J(saved) === J([...PNG]), "N1: …the file has the pasted bytes");

  // ---- N2: drawn from the workspace, as a blob: image
  await P.ev(`(${NB}.run(${cellJs}), true)`).catch(() => {});
  await P.until(`!!${cellJs}.md.querySelector('img[src^="blob:"]')`, 10000).catch(() => {});
  const img = await P.ev(`(() => { const i = ${cellJs}.md.querySelector("img"); return i ? { src: i.getAttribute("src").slice(0, 5), alt: i.alt } : ${cellJs}.md.innerHTML.slice(0, 200); })()`);
  const w2 = await P.ev(`(() => { const i = ${cellJs}.md.querySelector("img"); return i ? i.decode().then(() => [i.naturalWidth, i.naturalHeight], () => null) : null; })()`);
  ok(img?.src === "blob:" && img.alt === "image" && J(w2) === J([3, 2]), "N2: the cell shows it, from a blob: URL, and it decodes as the 3x2 image pasted", { img, w2 });

  // ---- N3: Download embeds it
  await sleep(500);
  const nbJson = JSON.parse(await P.ev(`${T}.exportIpynb()`));
  const out = nbJson.cells.find((c) => c.cell_type === "markdown" && /attachment:/.test([].concat(c.source).join("")));
  ok(out && J(Object.keys(out.attachments[name])) === J(["image/png"]) && out.attachments[name]["image/png"] === b64(PNG) && [].concat(out.source).join("") === c1.text, "N3: Download's .ipynb embeds the image as {\"image/png\": base64} of its bytes, the source unchanged", out);

  // ---- N4: a drop; an SVG refused; a code cell takes nothing
  const took4 = await give(at, `[[${PNG_JS}, "d.png", "image/png"]]`, { drop: true });
  await P.until(`(${cellJs}.ta.value.match(/attachment:/g) ?? []).length === 2`, 10000).catch(() => {});
  ok(took4 && Object.keys(await P.ev(`${cellJs}.attachments`)).length === 2, "N4: a dropped image is added the same way");
  const filesBefore = await P.ev(`(async () => (await ${W}.list(${J(`/Attachments/nb-${ref}`)})).length)()`);
  await give(at, `[[new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"), "a.svg", "image/svg+xml"]]`);
  await sleep(800);
  const filesAfter = await P.ev(`(async () => (await ${W}.list(${J(`/Attachments/nb-${ref}`)})).length)()`);
  ok(filesAfter === filesBefore && /Only PNG, JPEG, GIF and WebP/.test(await P.ev(`document.querySelector("#status").textContent`)), "N4: an SVG pasted: refused, said in the status line, nothing saved");
  const codeAt = await P.ev(`(() => { const c = ${NB}.addCell("x = 1", null, false, "code"); return ${NB}.cells().indexOf(c); })()`);
  const took4c = await give(codeAt, `[[${PNG_JS}, "c.png", "image/png"]]`);
  await sleep(500);
  ok(!took4c && (await P.ev(`${NB}.cells()[${codeAt}].ta.value`)) === "x = 1" && !(await P.ev(`${NB}.cells()[${codeAt}].attachments`)), "N4: a code cell takes no image");

  // ---- N5: import an .ipynb with attachments, then export it again
  // (a real 1x1 GIF)
  const gif = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
  const svg = { "image/svg+xml": Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>").toString("base64") };
  const src = { cells: [
    { cell_type: "markdown", id: "m1", metadata: {}, source: ["![p](attachment:p.png) ![g](attachment:g.gif) ![s](attachment:s.svg)"], attachments: { "p.png": { "image/png": b64(PNG) }, "g.gif": { "image/gif": gif.toString("base64") }, "s.svg": svg } },
    { cell_type: "code", id: "c1", metadata: {}, source: ["1 + 1"], outputs: [], execution_count: null },
  ], metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 };
  const r5 = await P.ev(`(async () => { const r = await ${T}.importIpynb("imported.ipynb", ${J(J(src))}); return { made: r.made.map((e) => ({ path: e.path, ref: e.ref })), refused: r.refused }; })()`);
  const made = r5.made[0];
  const doc5 = made && (await P.ev(`(async () => (await ${W}.read(${J(made.path)})).content)()`));
  const att5 = doc5?.cells?.[0]?.attachments ?? {};
  const pp = att5["p.png"]?.["sagebrush/file"], gp = att5["g.gif"]?.["sagebrush/file"];
  ok(made && new RegExp(`^/Attachments/nb-${made.ref}/[0-9a-f]{24}\\.png$`).test(pp ?? "") && /\.gif$/.test(gp ?? "") && J(att5["s.svg"]) === J(svg) && doc5.cells[0].code === src.cells[0].source[0], "N5: an uploaded .ipynb: PNG and GIF extracted to files in its own folder, the SVG kept inline, the source as it was", { r5, att5 });
  await P.ev(`window.sagebrush.open(${J(made?.ref)})`);
  await P.until(`${T}.ref() === ${J(made?.ref)}`, 15000).catch(() => {});
  await sleep(800);
  const back = JSON.parse(await P.ev(`${T}.exportIpynb()`));
  ok(J(back.cells[0].attachments) === J(src.cells[0].attachments) && [].concat(back.cells[0].source).join("") === src.cells[0].source[0], "N5: exported again: the same attachments, byte for byte, and the same source (round trip)", back.cells[0].attachments);
  await P.until(`[...document.querySelectorAll("#cells .mdout img")].filter((i) => i.getAttribute("src").startsWith("blob:")).length === 2`, 10000).catch(() => {});
  const w5 = await decoded(P, '#cells .mdout img[src^="blob:"]');
  ok(J(w5) === J([3, 1]), "N5: the imported notebook shows its two raster images from files, and both decode (3 and 1 pixels wide)", w5);

  // ---- N7: an image over the page's pixel budget (9000 px wide): saved and exported, but not drawn
  const big = `(() => { const u = new Uint8Array(64).fill(7); u.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x23, 0x28, 0, 0, 0, 10]); return u; })()`;
  const at7 = await P.ev(`(() => { const c = ${NB}.addCell("", null, false, "markdown"); return ${NB}.cells().indexOf(c); })()`);
  await give(at7, `[[${big}, "big.png", "image/png"]]`);
  await P.until(`/attachment:/.test(${NB}.cells()[${at7}].ta.value)`, 10000).catch(() => {});
  await P.ev(`(${NB}.run(${NB}.cells()[${at7}]), true)`).catch(() => {});
  await sleep(1000);
  const shown7 = await P.ev(`(() => { const c = ${NB}.cells()[${at7}]; return { img: !!c.md.querySelector("img"), name: /attachment:([^)]+)\\)/.exec(c.ta.value)?.[1] }; })()`);
  const ex7 = JSON.parse(await P.ev(`${T}.exportIpynb()`));
  const embedded7 = ex7.cells.some((c) => c.attachments?.[shown7.name]?.["image/png"]);
  ok(shown7.name && !shown7.img && embedded7, "N7: an image over the pixel budget (9000 px wide): not drawn, but saved and exported", { shown7, embedded7 });

  // ---- N8: an export after the file changed in the workspace embeds what the workspace has now
  const p8 = await P.ev(`(() => { const c = ${NB}.cells()[${at7}]; return Object.values(c.attachments)[0]["sagebrush/file"]; })()`);
  await P.ev(`(async () => { const u = new Uint8Array(64).fill(5); u.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 3, 0, 0, 0, 2]); await ${W}.write(${J(p8)}, u); return true; })()`);
  const ex8 = JSON.parse(await P.ev(`${T}.exportIpynb()`));
  const b8 = ex8.cells.map((c) => c.attachments?.[shown7.name]?.["image/png"]).find(Boolean);
  ok(b8 && Buffer.from(b8, "base64")[40] === 5, "N8: the file changed in the workspace: Download embeds its new bytes, not the ones held before");

  // ---- N9: the real File > Download: captured as the page writes it, after the file changed again
  await P.ev(`(async () => { const u = new Uint8Array(64).fill(4); u.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 3, 0, 0, 0, 2]); await ${W}.write(${J(p8)}, u); return true; })()`);
  await P.ev(`(() => { window.__dl = null; const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) { window.__dl = { name: this.download, href: this.href }; fetch(this.href).then((r) => r.text()).then((t) => (window.__dl.text = t)); return; } return click.call(this); }; return true; })()`);
  await P.ev(`(document.querySelector('[data-f="ipynb"]').click(), true)`);
  await P.until(`!!window.__dl?.text`, 10000).catch(() => {});
  const dl = await P.ev(`window.__dl`);
  const b9 = dl?.text ? JSON.parse(dl.text).cells.map((c) => c.attachments?.[shown7.name]?.["image/png"]).find(Boolean) : null;
  ok(/\.ipynb$/.test(dl?.name ?? "") && b9 && Buffer.from(b9, "base64")[40] === 4, "N9: File > Download writes the .ipynb with the image's current bytes embedded", dl && { name: dl.name });

  // ---- N10: a paste still being saved when another notebook is opened: the image goes to the notebook it was pasted
  //  into (its folder), and nothing is put into the one now shown
  const refA = await P.ev(`${T}.ref()`);
  const atA = await P.ev(`(() => { const c = ${NB}.addCell("A", null, false, "markdown"); return ${NB}.cells().indexOf(c); })()`);
  await sleep(700);
  const otherRef = made?.ref === refA ? ref : made?.ref;
  await P.ev(`(() => { window.__release = null; navigator.locks.request("sagebrush-workspace", { mode: "exclusive" }, () => new Promise((r) => (window.__release = r))); return true; })()`);
  await P.until(`typeof window.__release === "function"`);
  await give(atA, `[[${PNG_JS}, "late.png", "image/png"]]`);
  await sleep(300);
  await P.ev(`window.sagebrush.open(${J(otherRef)})`).catch(() => {});
  await sleep(300);
  await P.ev(`(window.__release(), true)`);
  await P.until(`${T}.ref() === ${J(otherRef)}`, 15000).catch(() => {});
  await sleep(1500);
  const shownRef = await P.ev(`${T}.ref()`);
  const inShown = await P.ev(`${NB}.cells().some((c) => /late|attachment:[0-9a-f]{24}/.test(c.ta.value) && c.attachments && Object.values(c.attachments).some((a) => a["sagebrush/file"]?.includes(${J(refA)})))`);
  const otherFolder = await P.ev(`(async () => (await ${W}.list(${J(`/Attachments/nb-${otherRef}`)}).catch(() => [])).length)()`);
  const otherBefore = 2; // (the imported notebook's PNG and GIF, N5)
  ok(shownRef === otherRef && !inShown && otherFolder === otherBefore, "N10: a paste saved after another notebook was opened: nothing put into the notebook now shown, nothing in its folder", { shownRef, otherRef, inShown, otherFolder });

  // ---- N10b: another notebook opened while the pasted file is still being read: nothing saved anywhere
  await P.ev(`window.sagebrush.open(${J(refA)})`).catch(() => {});
  await P.until(`${T}.ref() === ${J(refA)}`, 15000).catch(() => {});
  await sleep(800);
  const atB = await P.ev(`(() => { const c = ${NB}.addCell("B", null, false, "markdown"); return ${NB}.cells().indexOf(c); })()`);
  const countA = async () => P.ev(`(async () => (await ${W}.list(${J(`/Attachments/nb-${refA}`)}).catch(() => [])).length)()`);
  const countO = async () => P.ev(`(async () => (await ${W}.list(${J(`/Attachments/nb-${otherRef}`)}).catch(() => [])).length)()`);
  const a0 = await countA(), o0 = await countO();
  await P.ev(`(() => { const ab = Blob.prototype.arrayBuffer; Blob.prototype.arrayBuffer = function () { const self = this; Blob.prototype.arrayBuffer = ab; return new Promise((r) => (window.__abRelease = () => r(ab.call(self)))); }; return true; })()`);
  await give(atB, `[[${PNG_JS}, "slow.png", "image/png"]]`);
  await P.until(`typeof window.__abRelease === "function"`, 5000).catch(() => {});
  await P.ev(`window.sagebrush.open(${J(otherRef)})`).catch(() => {});
  await P.until(`${T}.ref() === ${J(otherRef)}`, 15000).catch(() => {});
  await P.ev(`(window.__abRelease?.(), true)`);
  await sleep(1500);
  const a1 = await countA(), o1 = await countO();
  ok(a1 === a0 && o1 === o0, "N10b: another notebook opened while the file was read: nothing saved, in either notebook's folder", { a0, a1, o0, o1 });

  // ---- N11: the notebook reloaded while an export prepares, now with an image at a path not referred to before: the
  //  export waits for that one too, and embeds it
  {
    const doc = await P.ev(`${NB}.snapshot()`);
    // (a file that exists, in the folder of the notebook shown now: only its own folder is ever followed (H1))
    const extraPath = `/Attachments/nb-${await P.ev(`${T}.ref()`)}/n11extra.png`;
    await P.ev(`${W}.create(${J(extraPath)}, { content: ${PNG_JS} }).then(() => true, () => true)`);
    const reloaded = { ...doc, cells: [...doc.cells, { id: "n11", type: "markdown", code: "![n](attachment:n11.png)", attachments: { "n11.png": { "sagebrush/file": extraPath } } }] };
    await P.ev(`${NB}.load(${J(doc)})`);
    await sleep(300);
    await P.ev(`${T}.holdReads()`);
    await P.ev(`(() => { window.__ex = null; ${T}.exportIpynb().then((t) => (window.__ex = t)); return true; })()`);
    await sleep(300);
    await P.ev(`(${NB}.load(${J(reloaded)}), true)`);
    await sleep(300);
    await P.ev(`(window.__imagesGo(), true)`);
    await P.until(`!!window.__ex`, 15000).catch(() => {});
    const ex11 = JSON.parse((await P.ev(`window.__ex`)) ?? "{}");
    const got11 = (ex11.cells ?? []).find((c) => c.id === "n11")?.attachments?.["n11.png"]?.["image/png"];
    ok(!!got11, "N11: reloaded during an export's preparation, with an image at a new path: the export waits for it and embeds it", ex11.cells?.find((c) => c.id === "n11"));
  }

  // ---- N6: an ill-formed reference: missing, never read
  await P.ev(`(() => { window.__reads = []; const w = ${W}; const r = w.read.bind(w); w.read = (p, ...a) => { window.__reads.push(p); return r(p, ...a); }; return true; })()`);
  await P.ev(`(() => { const c = ${NB}.addCell("![x](attachment:x.png)", null, false, "markdown"); c.attachments = { "x.png": { "sagebrush/file": "/private/notes.png" } }; ${NB}.run(c); return true; })()`);
  await sleep(800);
  const reads = await P.ev(`window.__reads`);
  const shown6 = await P.ev(`(() => { const cs = ${NB}.cells(); const c = cs[cs.length - 1]; return { img: !!c.md.querySelector("img"), text: c.md.textContent }; })()`);
  ok(!reads.some((p) => p.startsWith("/private")) && !shown6.img && /x/.test(shown6.text), "N6: an ill-formed reference: shown as missing (its alt text), never read", { reads, shown6 });
  // ---- N12 (H1): a reference into ANOTHER notebook's folder, or a chat's, is never read, shown or embedded: a saved
  //  notebook (as an agent or an edit could make it), its Download, and an import that brings such references
  const OTHER = "/Attachments/nb-someoneelse/secret.png", CHAT = "/Attachments/chat-x1/secret.png";
  for (const p of [OTHER, CHAT]) await P.ev(`${W}.create(${J(p)}, { content: ${PNG_JS} }).then(() => true, () => true)`);
  await P.ev(`(() => { window.__reads = []; return true; })()`);
  await P.ev(`(() => { const c = ${NB}.addCell("![o](attachment:o.png) ![c](attachment:c.png)", null, false, "markdown"); c.attachments = { "o.png": { "sagebrush/file": ${J(OTHER)} }, "c.png": { "sagebrush/file": ${J(CHAT)} } }; ${NB}.run(c); return true; })()`);
  await sleep(800);
  const shown12 = await P.ev(`(() => { const cs = ${NB}.cells(); const c = cs[cs.length - 1]; return { img: c.md.querySelectorAll("img").length, text: c.md.textContent }; })()`);
  const ex12 = JSON.parse(await P.ev(`${T}.exportIpynb()`));
  const cell12 = ex12.cells.find((c) => [].concat(c.source).join("").includes("attachment:o.png"));
  const reads12 = await P.ev(`window.__reads`);
  ok(shown12.img === 0 && !reads12.includes(OTHER) && !reads12.includes(CHAT), "N12: a notebook's reference into another notebook's folder, or a chat's: not shown, never read", { shown12, reads12 });
  ok(cell12 && !cell12.attachments?.["o.png"] && !cell12.attachments?.["c.png"] && !JSON.stringify(ex12).includes(b64(PNG).slice(0, 40) + "secret"), "N12: …and Download embeds neither (left out, as a missing one is)", cell12?.attachments);
  // (an import that brings references: removed, never followed, not even into its own new folder)
  const src12 = { cells: [{ cell_type: "markdown", id: "m12", metadata: {}, source: ["![o](attachment:o.png)"], attachments: { "o.png": { "sagebrush/file": OTHER } } }], metadata: {}, nbformat: 4, nbformat_minor: 5 };
  await P.ev(`(() => { window.__reads = []; return true; })()`);
  const r12 = await P.ev(`(async () => { const r = await ${T}.importIpynb("brings-refs.ipynb", ${J(J(src12))}); return r.made.map((e) => ({ path: e.path, ref: e.ref })); })()`);
  const doc12 = r12[0] && (await P.ev(`(async () => (await ${W}.read(${J(r12[0].path)})).content)()`));
  const reads12b = await P.ev(`window.__reads.filter((p) => p.startsWith("/Attachments/"))`);
  ok(r12[0] && !JSON.stringify(doc12?.cells?.[0]?.attachments ?? null).includes("sagebrush/file") && reads12b.length === 0, "N12: an imported .ipynb's own sagebrush/file references are removed on import, and nothing under /Attachments is read", { att: doc12?.cells?.[0]?.attachments, reads12b });
  // ---- N13: Files > Duplicate of a notebook with images in its own folder: the copy is another notebook with its own
  //  folder, so its images go into it embedded (read from the source's folder), never as references it couldn't follow;
  //  the copy shows them, and its export carries the same bytes
  const dup = await P.ev(`(async () => { const e = await ${W}.duplicate(${J(made?.path ?? "/none")}); return { path: e.path, ref: e.ref }; })()`).catch((e) => ({ err: String(e) }));
  const doc13 = dup?.path && (await P.ev(`(async () => (await ${W}.read(${J(dup.path)})).content)()`));
  const att13 = doc13?.cells?.[0]?.attachments ?? {};
  ok(dup?.ref && dup.ref !== made?.ref && J(att13["p.png"]) === J({ "image/png": b64(PNG) }) && J(att13["g.gif"]) === J({ "image/gif": gif.toString("base64") }) && J(att13["s.svg"]) === J(svg) && !J(att13).includes("sagebrush/file"), "N13: Files > Duplicate: the copy (its own ref) has the source's images embedded, the same bytes, and no reference into the source's folder", { dup, att13 });
  const src13 = await P.ev(`(async () => (await ${W}.read(${J(made?.path ?? "/none")})).content.cells[0].attachments)()`);
  ok(src13?.["p.png"]?.["sagebrush/file"] === pp, "N13: …the source is unchanged", src13);
  await P.ev(`window.sagebrush.open(${J(dup?.ref)})`);
  await P.until(`${T}.ref() === ${J(dup?.ref)}`, 15000).catch(() => {});
  await P.ev(`(${NB}.cells().forEach((c) => c.md && ${NB}.run(c)), true)`).catch(() => {});
  await P.until(`${NB}.cells()[0]?.md?.querySelectorAll("img").length >= 2`, 10000).catch(() => {});
  const shown13 = await decoded(P, "#cells .cell img");
  const ex13 = JSON.parse(await P.ev(`${T}.exportIpynb()`));
  ok(shown13.filter((w) => w > 0).length >= 2 && J(ex13.cells[0].attachments) === J(src.cells[0].attachments), "N13: …opened, the copy shows them, and its export has the same attachments, byte for byte", { shown13, att: ex13.cells[0].attachments });
  // ---- N2b (last, so the extra cell and file change no other case): a paste on a HiDPI screen (devicePixelRatio 2, a 6x4 PNG): its width over the ratio recorded
  const PNG2X_JS = `Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAYAAAAECAIAAAAiZtkUAAAAOklEQVR4nBXKQQ0AMAwDscApiIAonMApiIA4WNOeliwkRqyIOPEtM2ZNzBksFCZsSLjws8qULSlX6APR0CSRaRi1VgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0))`;
  await P.ev(`(Object.defineProperty(window, "devicePixelRatio", { value: 2, configurable: true }), true)`);
  const at2 = await P.ev(`(() => { const c = ${NB}.addCell("Retina:", null, false, "markdown"); return ${NB}.cells().indexOf(c); })()`);
  const cell2Js = `${NB}.cells()[${at2}]`;
  await give(at2, `[[${PNG2X_JS}, "hi.png", "image/png"]]`);
  await P.until(`/attachment:/.test(${cell2Js}.ta.value)`, 10000).catch(() => {});
  const t2 = await P.ev(`${cell2Js}.ta.value`);
  ok(/^Retina:\n\n<img src="attachment:[0-9a-f]{24}\.png" alt="image" width="3">$/.test(t2), "N2b: a paste at devicePixelRatio 2: the cell records the image's width over the ratio, 6 / 2 = 3", { t2 });
  await P.ev(`(${NB}.run(${cell2Js}), true)`).catch(() => {});
  await P.until(`!!${cell2Js}.md.querySelector('img[src^="blob:"]')`, 10000).catch(() => {});
  const s2 = await P.ev(`(() => { const i = ${cell2Js}.md.querySelector("img"); return i ? i.decode().then(() => ({ shown: i.getBoundingClientRect().width, natural: [i.naturalWidth, i.naturalHeight] }), () => null) : null; })()`);
  ok(s2?.shown === 3 && J(s2.natural) === J([6, 4]), "N2b: …shown 3 CSS pixels wide (the size copied), decoding as the 6x4 image pasted", { s2 });
  // (a drop at ratio 2 keeps the plain form: a dropped file is not a screenshot of this screen)
  const at2d = await P.ev(`(() => { const c = ${NB}.addCell("Dropped:", null, false, "markdown"); return ${NB}.cells().indexOf(c); })()`);
  await give(at2d, `[[${PNG2X_JS}, "file.png", "image/png"]]`, { drop: true });
  await P.until(`/attachment:/.test(${NB}.cells()[${at2d}].ta.value)`, 10000).catch(() => {});
  const t2d = await P.ev(`${NB}.cells()[${at2d}].ta.value`);
  ok(/^Dropped:\n\n!\[image\]\(attachment:[0-9a-f]{24}\.png\)$/.test(t2d), "N2b: a drop at devicePixelRatio 2 keeps the plain form (its pixel size)", { t2d });
  // (the ratio is the one when pasted: changed to 1 at once after the paste, the width is still 6 / 2)
  const at2s = await P.ev(`(() => { const c = ${NB}.addCell("Switched:", null, false, "markdown"); return ${NB}.cells().indexOf(c); })()`);
  await P.ev(`(() => { const dt = new DataTransfer(); dt.items.add(new File([${PNG2X_JS}], "s.png", { type: "image/png" })); const el = ${NB}.cells()[${at2s}].el.querySelector("textarea") ?? ${NB}.cells()[${at2s}].el; el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); Object.defineProperty(window, "devicePixelRatio", { value: 1, configurable: true }); return true; })()`);
  await P.until(`/attachment:/.test(${NB}.cells()[${at2s}].ta.value)`, 10000).catch(() => {});
  const t2s = await P.ev(`${NB}.cells()[${at2s}].ta.value`);
  ok(/width="3">$/.test(t2s), "N2b: the ratio is read when the paste is made (2), not after the save (1)", { t2s });
  // (a 9000-pixel-wide PNG pasted at ratio 2: its width read from the header, never decoded: width 4500)
  await P.ev(`(Object.defineProperty(window, "devicePixelRatio", { value: 2, configurable: true }), true)`);
  const at2w = await P.ev(`(() => { const c = ${NB}.addCell("Wide:", null, false, "markdown"); return ${NB}.cells().indexOf(c); })()`);
  // (every way the page could decode a picture, counted while the paste is made: createImageBitmap, an <img>'s
  //  decode(), an <img>'s src set)
  await P.ev(`(() => {
    window.__decodes = 0;
    const cib = window.createImageBitmap, dec = HTMLImageElement.prototype.decode, src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
    window.__undecode = () => { window.createImageBitmap = cib; HTMLImageElement.prototype.decode = dec; Object.defineProperty(HTMLImageElement.prototype, "src", src); };
    window.createImageBitmap = function (...a) { window.__decodes++; return cib.apply(this, a); };
    HTMLImageElement.prototype.decode = function () { window.__decodes++; return dec.call(this); };
    Object.defineProperty(HTMLImageElement.prototype, "src", { ...src, set(v) { window.__decodes++; src.set.call(this, v); } });
    return true;
  })()`);
  await give(at2w, `[[Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAIygAAAACCAIAAAC61eC8AAAAVklEQVR4nO3OMQkAAAgAMKMYxWhGt4KfCIMFWHQlAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMALcT4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFga1mGJlEkvntEAAAAASUVORK5CYII="), (c) => c.charCodeAt(0)), "wide.png", "image/png"]]`);
  await P.until(`/attachment:/.test(${NB}.cells()[${at2w}].ta.value)`, 10000).catch(() => {});
  const t2w = await P.ev(`${NB}.cells()[${at2w}].ta.value`);
  const decodes = await P.ev(`(() => { const n = window.__decodes; window.__undecode(); return n; })()`);
  ok(/width="4500">$/.test(t2w) && decodes === 0, "N2b: a 9000-pixel-wide paste at ratio 2: width 4500 from its header, no picture decoded", { t2w, decodes });
  // (a 240x80 JPEG with EXIF orientation 6, shown a quarter turn round as 80x240, pasted at ratio 2: width 80 / 2 = 40;
  //  the same with a fill byte (FF) before its APP1 marker, then before its APP0 one, as JPEG allows)
  const TURNED_JPG = `Uint8Array.from(atob("/9j/4AAQSkZJRgABAQAAAQABAAD/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCABQAPADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDIooorlPrQooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKAP/2Q=="), (c) => c.charCodeAt(0))`;
  const padded = (k) => `((b) => Uint8Array.from([...b.slice(0, ${k}), 0xff, ...b.slice(${k})]))(${TURNED_JPG})`;
  // (bytes put in just after a JPEG's frame header (SOF0-2), found by walking its segments in the page)
  const afterSof = (jpg, ins) => `((b) => { let i = 2; while (![0xc0, 0xc1, 0xc2].includes(b[i + 1])) i += 2 + ((b[i + 2] << 8) | b[i + 3]); const e = i + 2 + ((b[i + 2] << 8) | b[i + 3]); return Uint8Array.from([...b.slice(0, e), ...${J(ins)}, ...b.slice(e)]); })(${jpg})`;
  // (and with 4000 bytes after its end of image, as a phone's motion photo has its video: whole, its width kept)
  for (const [label, bytes] of [["Turned:", TURNED_JPG], ["Padded APP1:", padded(20)], ["Padded APP0:", padded(2)],
    ["Trailing:", `((b) => Uint8Array.from([...b, ...new Uint8Array(4000).fill(7)]))(${TURNED_JPG})`],
    // (a stray 00 byte, then a standalone FF 01 marker, after its frame header: browsers pass over both, whole)
    ["Stray byte:", afterSof(TURNED_JPG, [0x00])], ["Standalone marker:", afterSof(TURNED_JPG, [0xff, 0x01])]]) {
    const at2j = await P.ev(`(() => { const c = ${NB}.addCell(${J(label)}, null, false, "markdown"); return ${NB}.cells().indexOf(c); })()`);
    await give(at2j, `[[${bytes}, "turned.jpg", "image/jpeg"]]`);
    await P.until(`/attachment:/.test(${NB}.cells()[${at2j}].ta.value)`, 10000).catch(() => {});
    const t2j = await P.ev(`${NB}.cells()[${at2j}].ta.value`);
    ok(/width="40">$/.test(t2j), `N2b: ${label} a JPEG turned by its EXIF orientation: the width as shown (80) over the ratio, 40`, { t2j });
  }
  // (a PNG with 100 bytes after its IEND, pasted at ratio 2: whole, so its width, 6 / 2 = 3)
  const at2t = await P.ev(`(() => { const c = ${NB}.addCell("After:", null, false, "markdown"); return ${NB}.cells().indexOf(c); })()`);
  await give(at2t, `[[Uint8Array.from([...${PNG2X_JS}, ...new Uint8Array(100)]), "after.png", "image/png"]]`);
  await P.until(`/attachment:/.test(${NB}.cells()[${at2t}].ta.value)`, 10000).catch(() => {});
  const t2t = await P.ev(`${NB}.cells()[${at2t}].ta.value`);
  ok(/width="3">$/.test(t2t), "N2b: a PNG with bytes after its end: whole, width 3", { t2t });
  // (a PNG cut short after its header, pasted at ratio 2: it can't be shown, so the plain form, no width)
  const at2c = await P.ev(`(() => { const c = ${NB}.addCell("Cut:", null, false, "markdown"); return ${NB}.cells().indexOf(c); })()`);
  await give(at2c, `[[${PNG2X_JS}.subarray(0, 24), "cut.png", "image/png"]]`);
  await P.until(`/attachment:/.test(${NB}.cells()[${at2c}].ta.value)`, 10000).catch(() => {});
  const t2c = await P.ev(`${NB}.cells()[${at2c}].ta.value`);
  ok(/^Cut:\n\n!\[image\]\(attachment:[0-9a-f]{24}\.png\)$/.test(t2c), "N2b: a PNG cut short after its header: the plain form, no width", { t2c });
  // (two pastes, a 3800x3000 PNG then a 48x30 one, one right after the other: in the order pasted, 1900 then 24)
  const at2o = await P.ev(`(() => { const c = ${NB}.addCell("Two:", null, false, "markdown"); return ${NB}.cells().indexOf(c); })()`);
  await give(at2o, `[[Uint8Array.from(atob(${J(grayPng(3800, 3000))}), (c) => c.charCodeAt(0)), "big.png", "image/png"]]`);
  await give(at2o, `[[Uint8Array.from(atob(${J(grayPng(48, 30))}), (c) => c.charCodeAt(0)), "small.png", "image/png"]]`);
  await P.until(`(${NB}.cells()[${at2o}].ta.value.match(/attachment:/g) || []).length === 2`, 15000).catch(() => {});
  const t2o = await P.ev(`${NB}.cells()[${at2o}].ta.value`);
  ok(/width="1900">[\s\S]*width="24">$/.test(t2o), "N2b: two pastes, a large picture then a small one: in the order pasted (1900, then 24)", { t2o });
  // ---- N2c: a PNG whose density says the screen it was captured on (pHYs: 5669 pixels a meter is 144 dpi, a
  // Retina screenshot's), pasted at ratios 1, 2 and 3: scaled by the larger of the two; any other density, a JPEG's,
  // or a drop: as before
  const paste = async (label, bytes, name, o) => {
    const at = await P.ev(`(() => { const c = ${NB}.addCell(${J(label)}, null, false, "markdown"); return ${NB}.cells().indexOf(c); })()`);
    await give(at, `[[${bytes}, ${J(name)}, ${J(name.endsWith(".png") ? "image/png" : "image/jpeg")}]]`, o);
    await P.until(`/attachment:/.test(${NB}.cells()[${at}].ta.value)`, 10000).catch(() => {});
    return P.ev(`${NB}.cells()[${at}].ta.value`);
  };
  const dpiPng = (phys, turn) => `Uint8Array.from(atob(${J(grayPng(432, 120, phys, turn))}), (c) => c.charCodeAt(0))`;
  const plain = (t) => /\n!\[image\]\(attachment:[0-9a-f]{24}\.(png|jpg)\)$/.test(t);
  await P.ev(`(Object.defineProperty(window, "devicePixelRatio", { value: 1, configurable: true }), true)`);
  for (const [label, phys, want] of [["144 dpi:", [5669, 5669, 1], 216], ["144 dpi, rounded up:", [5670, 5670, 1], 216], ["216 dpi:", [8504, 8504, 1], 144], ["288 dpi:", [11339, 11339, 1], 108]]) {
    const t = await paste(label, dpiPng(phys), "s.png");
    ok(new RegExp(`width="${want}">$`).test(t), `N2c: a ${label.slice(0, -1)} PNG pasted at ratio 1: its density's scale, 432 / ${432 / want} = ${want}`, { t });
  }
  for (const [label, phys] of [["72 dpi:", [2835, 2835, 1]], ["96 dpi:", [3780, 3780, 1]], ["150 dpi:", [5906, 5906, 1]], ["Near 144 dpi, 5650:", [5650, 5650, 1]], ["Near 144 dpi, 5671:", [5671, 5671, 1]], ["Not square:", [5669, 2835, 1]], ["No unit:", [5669, 5669, 0]], ["No density:", undefined]]) {
    const t = await paste(label, dpiPng(phys), "s.png");
    ok(plain(t), `N2c: ${label.slice(0, -1)}: a PNG pasted at ratio 1 keeps the plain form`, { t });
  }
  // (a JPEG whose JFIF density says 144 dpi: only a PNG's is read)
  const jfif144 = `((b) => { b = Uint8Array.from(b); b[13] = 1; b[14] = 0; b[15] = 144; b[16] = 0; b[17] = 144; return b; })(${TURNED_JPG})`;
  ok(plain(await paste("JPEG 144 dpi:", jfif144, "s.jpg")), "N2c: a JPEG at 144 dpi pasted at ratio 1 keeps the plain form");
  ok(plain(await paste("Dropped 144 dpi:", dpiPng([5669, 5669, 1]), "s.png", { drop: true })), "N2c: a 144-dpi PNG dropped keeps the plain form (its pixel size)");
  ok(/width="60">$/.test(await paste("Turned 144 dpi:", dpiPng([5669, 5669, 1], 6), "s.png")), "N2c: a 144-dpi PNG turned by its EXIF orientation pasted at ratio 1: the width shown (120) over 2, 60");
  await P.ev(`(Object.defineProperty(window, "devicePixelRatio", { value: 2, configurable: true }), true)`);
  ok(/width="216">$/.test(await paste("2x, 144 dpi:", dpiPng([5669, 5669, 1]), "s.png")), "N2c: a 144-dpi PNG pasted at ratio 2: 432 / 2, as before");
  ok(/width="216">$/.test(await paste("2x, 72 dpi:", dpiPng([2835, 2835, 1]), "s.png")), "N2c: a 72-dpi PNG pasted at ratio 2: 432 / 2, as before (a density never scales less than the screen)");
  ok(/width="144">$/.test(await paste("2x, 216 dpi:", dpiPng([8504, 8504, 1]), "s.png")), "N2c: a 216-dpi PNG (a 3x screen's) pasted at ratio 2: the larger scale, 432 / 3");
  ok(/width="108">$/.test(await paste("2x, 288 dpi:", dpiPng([11339, 11339, 1]), "s.png")), "N2c: a 288-dpi PNG (a 4x screen's) pasted at ratio 2: the larger scale, 432 / 4");
  // (a PNG turned a quarter turn by its EXIF orientation (6) is shown 120 wide: that over the scale, at 2x as at 1x
  //  with 144 dpi; orientation 1 isn't turned)
  ok(/width="60">$/.test(await paste("2x, turned:", dpiPng([2835, 2835, 1], 6), "s.png")), "N2c: a PNG turned by its EXIF orientation pasted at ratio 2: the width shown (120) over 2, 60");
  ok(/width="216">$/.test(await paste("2x, not turned:", dpiPng([2835, 2835, 1], 1), "s.png")), "N2c: a PNG with EXIF orientation 1 pasted at ratio 2: 432 / 2");
  // (an orientation a browser passes over, the picture shown as stored, 432 wide: its eXIf chunk's CRC damaged, its
  //  TIFF header not one, or the orientation of the wrong type (LONG): not turned, 432 / 2 as on master)
  const damaged = (f) => { const b = Buffer.from(grayPng(432, 120, [2835, 2835, 1], 6), "base64"), x = b.indexOf("eXIf"); f(b, x + 4, x + 4 + b.readUInt32BE(x - 4)); return `Uint8Array.from(atob(${J(b.toString("base64"))}), (c) => c.charCodeAt(0))`; };
  for (const [label, f] of [["bad CRC", (b, d, end) => { b[end] ^= 1; }], ["no TIFF header", (b, d) => { b[d + 2] = 43; }], ["orientation a LONG", (b, d) => { b[d + 13] = 4; }]]) {
    ok(/width="216">$/.test(await paste(`2x, turned, ${label}:`, damaged(f), "s.png")), `N2c: a PNG whose EXIF orientation a browser passes over (${label}) pasted at ratio 2: as stored, 432 / 2`);
  }
  await P.ev(`(Object.defineProperty(window, "devicePixelRatio", { value: 3, configurable: true }), true)`);
  ok(/width="144">$/.test(await paste("3x, 144 dpi:", dpiPng([5669, 5669, 1]), "s.png")), "N2c: a 144-dpi PNG pasted at ratio 3: the larger scale, 432 / 3");
  await P.ev(`(delete window.devicePixelRatio, true)`);

  ok(P.errors.length === 0, "no page errors", P.errors);
} catch (e) {
  ok(false, "the run threw: " + String(e?.stack ?? e).slice(0, 600));
} finally {
  await B.close();
  server?.kill();
}
console.log(failures ? `${failures} FAILED` : "test-notebook-images: all passed");
process.exit(failures ? 1 : 0);
