// ci: web-runner order=490 chrome
// A data file's preview, its versions, and the Storage panel
// (web/workspace/preview.ts, design/workspace-files.md §4, §2.5, §6.3), in
// headless Chromium against the built site: a table's first rows, a
// picture (within its header's pixel limits; an SVG as an image, its script not run), a text, a binary file not shown; a PDF's
// pages (the lazy chunk sagebrush-pdf.js, its renderPdfPage too; a malformed PDF said); a file's earlier versions,
// restored (what was there kept as a version too) and deleted by the
// person after confirming; "Delete older versions in this folder"; the
// Storage panel's numbers, Free (old versions), Trash, asking
// the browser to keep the storage; the meter at the foot; and the same
// preview on the board page.  SHOT_DIR=dir saves screenshots there.
// Serve web/dist first (python3 web/serve.py 8765), then
//   node web/workspace/test-workspace-preview.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { devtoolsPort } from "../test-port.mjs";

const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const shots = process.env.SHOT_DIR;
let port = Number(process.env.CDP_PORT) || 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "sb-ws-preview-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", `--remote-debugging-port=${port}`, "--window-size=1280,800", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
if (!port) port = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(100); } }
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0; const waiting = new Map(); const errors = []; const dialogs = []; const requests = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
  // (every request the page makes: an SVG preview's pictures from elsewhere must never be one)
  if (m.method === "Network.requestWillBeSent") requests.push(m.params.request.url);
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? JSON.stringify(m.params.exceptionDetails));
  // (a confirmation: what it says kept, then accepted, or with `refuse` set, refused)
  if (m.method === "Page.javascriptDialogOpening") { dialogs.push(m.params.message); send("Page.handleJavaScriptDialog", { accept: !refuse }); }
};
let refuse = false;
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 1500)); return r.result?.value; };
const until = async (expr, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(100); } return false; };
const go = async (url) => { await send("Page.navigate", { url }); await sleep(300); };
const shot = async (name) => {
  if (!shots) return;
  await sleep(400);
  const r = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(shots, name + ".png"), Buffer.from(r.data, "base64"));
};
const fails = [];
let checks = 0;
// (a failure printed when it happens as well as in the summary: in CI the summary's lines, on stderr, can land after
// the runner's FAILED line, where they were missed)
const check = (ok, what) => { checks++; if (!ok) { fails.push(what); console.log("FAIL " + what); } };
const W = "window.sagebrush?.workspace";
const S = "document.querySelector('#wssidebar')";
// (PNGs: a real 80 x 40 one, and one whose header says 10000 x 10000 though its file is tiny)
const crc32 = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
const chunk = (type, data) => { const t = Buffer.from(type), len = Buffer.alloc(4), crc = Buffer.alloc(4); len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, crc]); };
const png = (w, h, real = true) => {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const rows = real ? deflateSync(Buffer.concat(Array.from({ length: h }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 0x60)])))) : Buffer.alloc(64);
  return [...Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", rows), chunk("IEND", Buffer.alloc(0))])];
};
// (a generic two-page PDF 1.4, written here: each page 400 x 300 points with one filled rectangle, 320 x 240 at its
// centre, page 1's red and page 2's blue; its xref by the objects' byte offsets)
const PDF_COLOURS = [[204, 51, 51], [51, 102, 204]];
const pdf = () => {
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>"];
  for (const [i, c] of PDF_COLOURS.entries()) {
    const draw = c.map((x) => (x / 255).toFixed(1)).join(" ") + " rg 40 30 320 240 re f";
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Resources << >> /Contents ${4 + 2 * i} 0 R >>`, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
  }
  return pdfOf(objs);
};
// (a PDF of these objects, numbered from 1, 1 the catalog; a stream's bytes as latin1 text)
const pdfOf = (objs) => {
  let out = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
  const offsets = objs.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return [...Buffer.from(out, "latin1")];
};
const stream = (data, dict = "") => `<< ${dict} /Length ${Buffer.from(data, "latin1").length} >>\nstream\n${data}\nendstream`;
// (one page, w x h points, drawing `content` with these resources, then any more objects from 5)
const onePage = (w, h, content, resources = "<< >>", more = []) => pdfOf(["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources ${resources} /Contents 4 0 R >>`, stream(content), ...more]);
const PDF = pdf();
// (text in a CJK font that isn't embedded, by a predefined CMap: 日本語 as UTF-16 codes through UniJIS-UCS2-H, which only
// PDF.js's CMaps map; without them nothing is drawn)
const PDF_CJK = onePage(200, 100, "BT /F1 48 Tf 10 30 Td <65E5672C8A9E> Tj ET", "<< /Font << /F1 5 0 R >> >>", [
  "<< /Type /Font /Subtype /Type0 /BaseFont /HeiseiMin-W3 /Encoding /UniJIS-UCS2-H /DescendantFonts [6 0 R] >>",
  "<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HeiseiMin-W3 /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /FontDescriptor 7 0 R /DW 1000 >>",
  "<< /Type /FontDescriptor /FontName /HeiseiMin-W3 /Flags 6 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>"]);
// (a 16 x 16 JPEG 2000 image, lossless, of one colour, written for this test, filling a 200 x 200 point page: drawn
// only by the JPEG 2000 decoder)
const JPX_COLOUR = [199, 30, 90];
const JPX = Buffer.from("/0//UQAvAAAAAAAQAAAAEAAAAAAAAAAAAAAAEAAAABAAAAAAAAAAAAADBwEBBwEBBwEB/1IADAAAAAEABAQEAAH/XAAQQEBISFBISFBISFBISFD/ZAAlAAFDcmVhdGVkIGJ5IE9wZW5KUEVHIHZlcnNpb24gMi41LjT/kAAKAAAAAAApAAH/k8+0CARxz7QICJ/H1AQGv4CAgICAgICAgICAgP/Z", "base64").toString("latin1");
const PDF_JPX = onePage(200, 200, "q 200 0 0 200 0 0 cm /Im1 Do Q", "<< /XObject << /Im1 5 0 R >> >>", [stream(JPX, "/Type /XObject /Subtype /Image /Width 16 /Height 16 /Filter /JPXDecode")]);
// (a small page, 72 x 72 points, whose Fit width is past the largest zoom; and a very wide one, 7200 x 3600, whose Fit
// width is below the least)
const PDF_SMALL = onePage(72, 72, "0.2 0.4 0.8 rg 0 0 72 72 re f");
const PDF_WIDE = onePage(7200, 3600, "0.2 0.4 0.8 rg 0 0 7200 3600 re f");
// (a 14400 x 10 point strip, the widest a PDF page is: at Fit width less than a pixel high)
const PDF_STRIP = onePage(14400, 10, "0.2 0.4 0.8 rg 0 0 14400 10 re f");
const P = "document.querySelector('.sbfprev')";
const rowSel = (p) => `#wssidebar .frow[data-path=${JSON.stringify(p)}]`;
const click = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error("no " + ${JSON.stringify(sel)}); e.click(); return 1; })()`);
const menu = (label) => ev(`(() => { const b = [...document.querySelectorAll(".sbfmenu button")].find((x) => x.textContent === ${JSON.stringify(label)}); if (!b) throw new Error("no menu item " + ${JSON.stringify(label)}); b.click(); return 1; })()`);
// (waits for the button: the storage panel redraws in two steps, its usage line at once and its list after an await, so
// a check that saw the first can come before the second's buttons are there)
const panelButton = async (re) => { const find = `[...document.querySelectorAll(".sbfprev button")].find((x) => ${re}.test(x.textContent))`; await until(`!!${find}`); return ev(`(() => { const b = ${find}; if (!b) throw new Error("no button " + ${JSON.stringify(String(re))}); b.click(); return 1; })()`); };
const closePanel = () => ev(`(() => { document.querySelector(".sbfprev .ph .x")?.click(); return 1; })()`);
const history = (p) => ev(`${W}.history(${JSON.stringify(p)}).then((h) => h.length)`);
const text = (p) => ev(`${W}.read(${JSON.stringify(p)}).then((r) => new TextDecoder().decode(r.content))`);
const openRow = async (p) => { await until(`!!document.querySelector(${JSON.stringify(rowSel(p))})`); await click(rowSel(p)); };
// (a code or text file's row opens its own page, the code page (web/code/page.ts): its preview is the row's menu item)
// (the PDF viewer: the page it drew last, and the share of its canvas's pixels within 8 of a colour)
const V = `${P}?.querySelector(".sbpdf")`;
const pdfPage = () => ev(`({ drawn: ${V}?.dataset.page ?? null, label: ${V}?.querySelector(".sbpdf-page")?.textContent ?? null, width: ${V}?.querySelector("canvas")?.width ?? 0 })`);
// (the canvas's shares of several colours in one read, read again until ok holds or ms is up; the last read is
//  returned. The viewer's dataset.page names the page drawn last, and a Fit-width redraw (its ResizeObserver, as the
//  panel's layout settles) sizes the canvas again, which clears it, before it draws: one read right after dataset.page
//  can see a blank canvas (master runs 48168477418 and 48170253335: [0,0], and a JPEG 2000 page read before it was drawn))
const shares = (cs) => ev(`(() => { const cs = ${JSON.stringify(cs)}, n = cs.map(() => 0), cv = ${V}?.querySelector("canvas"); if (!cv?.width) return n; const d = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data; for (let i = 0; i < d.length; i += 4) for (let k = 0; k < cs.length; k++) if (Math.abs(d[i] - cs[k][0]) <= 8 && Math.abs(d[i + 1] - cs[k][1]) <= 8 && Math.abs(d[i + 2] - cs[k][2]) <= 8) n[k]++; return n.map((x) => x / (d.length / 4)); })()`);
const settled = async (cs, ok, ms = 15000) => { const t = Date.now(); let s = await shares(cs); while (!ok(s) && Date.now() - t < ms) { await sleep(100); s = await shares(cs); } return s; };
const pdfButtonSel = (label) => `.sbfprev .sbpdf-bar button[aria-label=${JSON.stringify(label)}]`;
const pdfButton = (label) => click(pdfButtonSel(label));
const previewRow = async (p) => { await until(`!!document.querySelector(${JSON.stringify(rowSel(p))})`); await ev(`(() => { document.querySelector(${JSON.stringify(rowSel(p))}).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); return 1; })()`); await until(`[...document.querySelectorAll(".sbfmenu button")].some((x) => x.textContent === "Preview and versions")`); await menu("Preview and versions"); };

try {
  for (const m of ["Page.enable", "Runtime.enable", "Network.enable"]) await send(m);
  await go(base);
  await until(`!!${W}`, 60000);
  // files to preview; primes.csv written over once (a version, by the page's agent)
  const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="#4a6b49"/><script>window.__svgRan = 1</script></svg>`;
  await ev(`(async () => {
    const w = ${W};
    await w.create("/data/primes.csv", { content: "n,p\\n1,2\\n2,3\\n3,5\\n" });
    await w.write("/data/primes.csv", "n,p\\n1,2\\n2,3\\n3,5\\n4,7\\n");
    await w.create("/data/notes.txt", { content: "Primes below ten: 2, 3, 5, 7." });
    await w.create("/pic.svg", { content: ${JSON.stringify(SVG)} });
    // (SVGs: one with a script, an onload and pictures from elsewhere; one a byte past a preview's 2 MB; nested <use>,
    // 7 levels of 10 (2.7 KB, minutes to draw); and one at the preview's budget, 14998 markers, 29999 elements drawn
    // (web/workspace/test-svg-budget.mjs))
    const H = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="80" height="40"';
    await w.create("/inert.svg", { content: H + ' onload="window.__svgOnload = 1"><script>window.__svgRan = 1</script><rect width="80" height="40" fill="#4a6b49" onclick="window.__svgRan = 2"/><image href="' + location.origin + '/svg-probe-image.png" width="9" height="9"/><use href="' + location.origin + '/svg-probe-use.svg#a"/></svg>' });
    await w.create("/big.svg", { content: H + "><!--" + "x".repeat(2 * 2 ** 20 - H.length - 1 - 4 - 9 + 1) + "--></svg>" });
    let bomb = H + '><defs><rect id="l0" width="1" height="1"/>';
    for (let k = 1; k <= 7; k++) bomb += '<g id="l' + k + '">' + ('<use xlink:href="#l' + (k - 1) + '"/>').repeat(10) + "</g>";
    await w.create("/bomb.svg", { content: bomb + '</defs><use xlink:href="#l7"/></svg>' });
    await w.create("/budget.svg", { content: H + '><defs><path id="m" d="M0 0 L4 4 L0 4 Z"/></defs>' + '<use href="#m"/>'.repeat(14998) + "</svg>" });
    await w.create("/pic.png", { content: new Uint8Array(${JSON.stringify(png(80, 40))}) });
    // (SVGs without a size a page can use, small ones, a WebP of 28 bytes, 60 x 30 and all transparent, and SVGs no browser draws)
    const N = '<svg xmlns="http://www.w3.org/2000/svg" ', R = '><script>window.__svgRan = 1</script><image href="' + location.origin + '/svg-probe-size.png" width="9" height="9"/><rect width="100%" height="100%" fill="#4a6b49"/></svg>';
    await w.create("/s-viewbox.svg", { content: N + 'viewBox="0 0 200 100"' + R });
    await w.create("/s-icon.svg", { content: '<?xml version="1.0"?>\\n<!-- a > b -->\\n' + N + 'width="100%" height="100%" viewBox="0 0 24 24"' + R });
    await w.create("/s-window.svg", { content: N + 'width="50vw" height="20vh"' + R });
    await w.create("/s-tiny.svg", { content: N + 'width="0.5" height="0.5"' + R });
    await w.create("/s-28bytes.webp", { content: new Uint8Array([82, 73, 70, 70, 20, 0, 0, 0, 87, 69, 66, 80, 86, 80, 56, 76, 8, 0, 0, 0, 47, 59, 64, 7, 0, 136, 136, 8]) });
    await w.create("/s-noname.svg", { content: '<svg width="80" height="40"/>' });
    await w.create("/s-broken.svg", { content: N + 'width="80" height="40"><g xlink:href="#a"/></svg>' });
    await w.create("/huge.png", { content: new Uint8Array(${JSON.stringify(png(10000, 10000, false))}) });
    await w.create("/blob.bin", { content: new Uint8Array([0, 1, 2, 0, 255]) });
    await w.create("/raw.txt", { content: new Uint8Array([104, 105, 0, 1, 2]) });
    await w.create("/Algebra.ipynb");
    return 1;
  })()`);
  await go(base);
  await until(`!!document.querySelector("#wsfilesbtn") && !document.querySelector("#wsfilesbtn").hidden`, 60000);
  if (await ev(`${S}.hidden`)) await click("#wsfilesbtn");
  await until(`!${S}.hidden`);
  await openRow("/data");
  // a table: its first rows
  await openRow("/data/primes.csv");
  check(await until(`!!${P}?.querySelector("table")`), "clicking a CSV file opens its preview, a table");
  const table = await ev(`({ head: [...${P}.querySelectorAll("th")].map((x) => x.textContent), rows: [...${P}.querySelectorAll("tbody tr")].map((r) => [...r.cells].map((c) => c.textContent)) })`);
  check(JSON.stringify(table.head) === '["n","p"]' && table.rows.length === 4 && table.rows[3].join() === "4,7", "…its header and rows: " + JSON.stringify(table));
  check(await until(`/Earlier versions \\(1\\)/.test(${P}.textContent) && / · an agent in this page · /.test(${P}.querySelector(".vr").textContent)`), "…and its earlier version, by whom, in plain words (the page's agent)");
  await shot("preview-table");
  // restoring the earlier version: what was there kept as a version too
  await ev(`(() => { [...${P}.querySelectorAll(".vr button")].find((b) => b.textContent === "Restore").click(); return 1; })()`);
  check(await until(`${W}.read("/data/primes.csv").then((r) => !new TextDecoder().decode(r.content).includes("4,7"))`), "Restore puts the earlier version back");
  check((await history("/data/primes.csv")) === 2 && !(await ev(`!!${P}`)), "…keeping what was there as a version too; the preview closes");
  // deleting older versions: confirmed, said, and only then
  await openRow("/data/primes.csv");
  await until(`/Earlier versions \\(2\\)/.test(${P}?.textContent ?? "")`);
  await shot("preview-versions");
  refuse = true;
  await panelButton(/^Delete older versions/);
  await sleep(500);
  check((await history("/data/primes.csv")) === 2 && /Delete the 2 earlier versions of "primes\.csv"/.test(dialogs.at(-1) ?? ""), "Delete older versions asks first, saying what it deletes; refused, nothing goes: " + dialogs.at(-1));
  refuse = false;
  await panelButton(/^Delete older versions/);
  check(await until(`${W}.history("/data/primes.csv").then((h) => h.length === 0)`), "…confirmed, they go");
  check(await until(`/None yet/.test(${P}.textContent) && /old versions of "primes\\.csv" deleted/.test(document.querySelector("#wssidebar .ftoast")?.textContent ?? "")`), "…the preview and the file browser say so");
  check((await text("/data/primes.csv")).includes("3,5") && !(await text("/data/primes.csv")).includes("4,7"), "…the file as it is stays");
  await ev(`(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); return 1; })()`);
  check(await until(`!${P}`), "Esc closes the preview");
  // a text; a binary file isn't shown as one; a picture, in an <img> (an SVG's script doesn't run)
  await previewRow("/data/notes.txt");
  check(await until(`${P}?.querySelector("pre")?.textContent === "Primes below ten: 2, 3, 5, 7."`), "a text file's preview: its text");
  await closePanel();
  await previewRow("/raw.txt");
  check(await until(`/isn't text/.test(${P}?.textContent ?? "") && !${P}.querySelector("pre")`), "a binary file isn't shown as text, whatever its name");
  await closePanel();
  await openRow("/blob.bin");
  check(await until(`/No preview for this kind of file/.test(${P}?.textContent ?? "") && /Download/.test(${P}.textContent)`), "a kind of file with no preview says so, and offers Download");
  await closePanel();
  // (every Blob URL the page makes and lets go of, counted from here)
  await ev(`(() => { const c = URL.createObjectURL.bind(URL), r = URL.revokeObjectURL.bind(URL); window.__urls = { made: 0, revoked: 0 }; URL.createObjectURL = (b) => (window.__urls.made++, c(b)); URL.revokeObjectURL = (u) => (window.__urls.revoked++, r(u)); return 1; })()`);
  await openRow("/pic.png");
  check(await until(`${P}?.querySelector("img")?.complete && ${P}.querySelector("img").naturalWidth === 80`), "a picture's preview: the picture");
  check(await ev(`${P}.querySelector("img").src.startsWith("blob:")`), "…as an image, from a Blob URL");
  await shot("preview-image");
  await closePanel();
  check(await ev(`window.__urls.made === 1 && window.__urls.revoked === 1`), "…let go of when the preview closes", await ev(`window.__urls`));
  // a picture whose header says it is too many pixels: refused from its header, before any URL is made or decoded
  await openRow("/huge.png");
  check(await until(`/can't be previewed here \\(it is 10000 × 10000 pixels\\)/.test(${P}?.textContent ?? "") && !${P}.querySelector("img")`), "a picture of 10000 × 10000 pixels (a small file) isn't previewed: its size said, from its header", await ev(`${P}?.textContent`));
  check(await ev(`window.__urls.made === 1`), "…and no URL is made for it", await ev(`window.__urls`));
  await closePanel();
  // an SVG: shown as an image, in an <img>, so its script doesn't run
  await openRow("/pic.svg");
  check(await until(`${P}?.querySelector("img")?.complete && ${P}.querySelector("img").naturalWidth === 80`), "an SVG's preview: the picture");
  check(await ev(`window.__svgRan === undefined && ${P}.querySelector("img").src.startsWith("blob:")`), "…as an image, so an SVG's script doesn't run");
  await closePanel();
  check(await ev(`window.__urls.made === 2 && window.__urls.revoked === 2`), "…let go of when the preview closes", await ev(`window.__urls`));
  // an SVG with a <script>, an onload, a handler and pictures from elsewhere: previewed, and none of it runs or loads
  await openRow("/inert.svg");
  check(await until(`${P}?.querySelector("img")?.complete && ${P}.querySelector("img").naturalWidth === 80`), "an SVG with a <script>, an onload and pictures from elsewhere: previewed, as an image");
  await ev(`(() => { ${P}.querySelector("img").click(); return 1; })()`);
  await sleep(500);
  check(await ev(`window.__svgRan === undefined && window.__svgOnload === undefined`) && !requests.some((u) => /svg-probe-/.test(u)), "…its script, onload and onclick never run, and nothing is loaded from elsewhere", requests.filter((u) => /svg/.test(u)));
  await closePanel();
  // past the preview's budget: Download, no URL made
  await openRow("/big.svg");
  check(await until(`/isn't previewed here \\(it is larger than a preview's 2 MB\\)/.test(${P}?.textContent ?? "") && !${P}.querySelector("img") && /Download/.test(${P}.textContent)`), "an SVG a byte past a preview's 2 MB: Download is offered", await ev(`${P}?.textContent`));
  await closePanel();
  await openRow("/bomb.svg");
  check(await until(`/isn't previewed here \\(it is too complex to preview\\)/.test(${P}?.textContent ?? "") && !${P}.querySelector("img") && /Download/.test(${P}.textContent)`), "an SVG of nested <use> (2.7 KB, minutes to draw): too complex to preview, Download is offered", await ev(`${P}?.textContent`));
  check(await ev(`window.__urls.made === 3`), "…and no URL is made for either", await ev(`window.__urls`));
  await closePanel();
  // shown at a size a person can see, drawn (its middle's colour, from the screen; the WebP has none), whatever size it says
  for (const [name, w, h, rgb] of [["s-viewbox.svg", 300, 150, [74, 107, 73]], ["s-icon.svg", 150, 150, [74, 107, 73]], ["s-window.svg", 300, 150, [74, 107, 73]], ["s-tiny.svg", 16, 16, [74, 107, 73]], ["s-28bytes.webp", 60, 30, null]]) {
    await openRow("/" + name);
    const shown = await until(`${P}?.querySelector("img")?.complete`);
    const r = shown ? await ev(`(() => { const q = ${P}.querySelector("img").getBoundingClientRect(); return [q.x, q.y, q.width, q.height]; })()`) : null;
    let mid = null;
    if (r) {
      const s = await send("Page.captureScreenshot", { format: "png", clip: { x: r[0] + r[2] / 2 - 2, y: r[1] + r[3] / 2 - 2, width: 4, height: 4, scale: 1 } });
      mid = await ev(`(async () => { const b = await createImageBitmap(new Blob([Uint8Array.from(atob("${s.data}"), (c) => c.charCodeAt(0))])); const c = new OffscreenCanvas(4, 4).getContext("2d"); c.drawImage(b, 0, 0); return [...c.getImageData(1, 1, 1, 1).data].slice(0, 3); })()`);
    }
    check(r && Math.abs(r[2] - w) < 1 && Math.abs(r[3] - h) < 1 && (!rgb || mid.every((v, i) => Math.abs(v - rgb[i]) <= 3)), `${name}: drawn at ${w} × ${h}`, { r, mid });
    await closePanel();
  }
  check(await ev(`window.__svgRan === undefined`) && !requests.some((u) => /svg-probe-/.test(u)), "…and none of their scripts ran, nor is anything loaded from elsewhere");
  for (const [name, re] of [["s-noname.svg", "its <svg> has no xmlns="], ["s-broken.svg", "it isn't a well-formed SVG"]]) {
    await openRow("/" + name);
    check(await until(`(${P}?.textContent ?? "").includes(${JSON.stringify("can't be drawn here (" + re)}) && !${P}.querySelector("img")`), `${name}: said in words`, await ev(`${P}?.textContent`));
    await closePanel();
  }
  // at the preview's budget: previewed, and drawn in well under a second (from its URL to two frames after it is in
  // the page, measured in the page)
  await openRow("/budget.svg");
  check(await until(`${P}?.querySelector("img")?.complete`), "an SVG at the preview's budget (14998 markers, 29999 elements drawn): previewed");
  const drawMs = await ev(`(async () => {
    const t = performance.now(), img = new Image();
    img.src = ${P}.querySelector("img").src;
    img.style.cssText = "position:fixed;left:0;top:0;width:800px;height:400px";
    document.body.append(img);
    await img.decode();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const ms = performance.now() - t;
    img.remove();
    return Math.round(ms);
  })()`);
  console.log(`an SVG at the preview's budget drawn in ${drawMs} ms`);
  // (210 ms on an idle machine, web/workspace/svg-budget.ts's table; a full-picture shape at the budget, up to 2 s)
  check(drawMs < 1000, `…drawn at 800 x 400 in well under a second (${drawMs} ms)`, drawMs);
  await closePanel();
  // a folder's older versions, from its ⋯
  await ev(`(async () => { const w = ${W}; await w.write("/data/notes.txt", "v2"); await w.write("/data/notes.txt", "v3"); await w.write("/data/primes.csv", "n,p\\n"); return 1; })()`);
  await click(rowSel("/data") + " .more");
  await menu("Delete older versions in this folder…");
  check(await until(`${W}.history("/data/notes.txt").then(async (a) => a.length === 0 && (await ${W}.history("/data/primes.csv")).length === 0)`), "Delete older versions in this folder: its files' versions go");
  check(/Delete the 3 earlier versions of the files in \/data/.test(dialogs.at(-1) ?? ""), "…after saying how many, and asking: " + dialogs.at(-1));
  check((await text("/data/notes.txt")) === "v3", "…the files as they are stay");
  // the Storage panel: what is here; freeing old versions; Trash; keeping the storage
  await ev(`(async () => { const w = ${W}; await w.write("/data/notes.txt", "v4"); await w.write("/data/notes.txt", "v5"); await w.remove("/blob.bin"); return 1; })()`);
  check(await until(`/ of /.test(document.querySelector("#wssidebar .fmeter")?.textContent ?? "")`), "the file browser's foot shows the storage meter: " + (await ev(`document.querySelector("#wssidebar .fmeter")?.textContent`)));
  await click("#wssidebar .fmeter");
  check(await until(`/Storage in this browser/.test(${P}?.textContent ?? "") && /used of/.test(${P}.textContent)`), "the meter opens the Storage panel, with the browser's estimate");
  // (its numbers come after its estimate: counted from the files, which take longer the more there are)
  await until(`${P}.querySelectorAll("dt").length >= 4`);
  const st = await ev(`Object.fromEntries([...${P}.querySelectorAll("dt")].map((d) => [d.textContent, d.nextElementSibling.textContent]))`);
  const docs = await ev(`${W}.list("/", { recursive: true }).then((l) => l.filter((e) => (e.kind === "notebook" || e.kind === "board") && !e.path.startsWith("/Trash")).length)`);
  check(st["Notebooks and boards"] === String(docs) && docs >= 2 && /^17 · /.test(st["Data files"]) && /^2 · 4 B/.test(st["Old versions"]) && /^1 item · 5 B of files/.test(st["Trash"]), "…what this browser holds: " + JSON.stringify(st));
  check(await ev(`!!${P}.querySelector(".keep")`), "…and whether the browser keeps it");
  // (one short line each, the explanations in the docs: no list and no long note in the panel, and its link into /docs/storage)
  check(await ev(`!${P}.querySelector("ul") && [...${P}.querySelectorAll("p.note")].every((p) => p.textContent.length <= 90)`), "…no wall of text: every note one short line: " + JSON.stringify(await ev(`[...${P}.querySelectorAll("p.note")].map((p) => p.textContent)`)));
  check(await ev(`(() => { const a = ${P}.querySelector("p.learn a.learn"); return !!a && new URL(a.href).pathname === "/docs/storage" && new URL(a.href).origin === location.origin && a.target === "_blank"; })()`), "…and Learn more opens /docs/storage, on this site, in a new tab");
  await shot("storage");
  // (a version kept after the panel showed them: not among those freed, CORR-AC5-1)
  await ev(`${W}.write("/data/notes.txt", "v6").then(() => 1)`);
  await panelButton(/^Free…$/);
  check(await until(`${W}.history("/data/notes.txt").then((h) => h.length === 1)`), "Free N of old versions: those shown go, after asking; one kept since stays");
  check(await ev(`${W}.version("/data/notes.txt", 0).then((b) => new TextDecoder().decode(b) === "v5")`), "…the one kept since: v5");
  check(/Delete all 2 earlier versions of data files/.test(dialogs.at(-1) ?? ""), "…saying how many: " + dialogs.at(-1));
  check(await until(`/^1 · /.test([...${P}.querySelectorAll("dt")].find((d) => d.textContent === "Old versions")?.nextElementSibling.textContent ?? "")`), "…and the panel shows what is left");
  await ev(`(() => { Object.defineProperty(navigator.storage, "persisted", { value: async () => window.__kept === true, configurable: true }); Object.defineProperty(navigator.storage, "persist", { value: async () => (window.__kept = true), configurable: true }); return 1; })()`);
  await closePanel();
  await click("#wssidebar .fmeter");
  await until(`!!${P}?.querySelector(".keep button")`);
  await panelButton(/^Keep$/);
  check(await until(`(${P}?.querySelector(".keep")?.textContent ?? "") === " · kept"`), "Keep asks the browser to keep it: kept, said on the usage line");
  await panelButton(/^Show$/);
  check(await until(`!${P} && !!document.querySelector(${JSON.stringify(rowSel("/Trash/blob.bin"))})`), "the panel's Trash Show opens Trash");
  await click("#wssidebar .ffoot button");
  // the person's first own edit of a notebook asks the browser to keep the
  // storage (counted from before the page's own scripts run)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__asked = 0; Object.defineProperty(navigator.storage, "persist", { value: async () => { window.__asked++; return true; }, configurable: true });` });
  await go(base);
  await until(`!!${W} && !!document.querySelector("#cells textarea")`, 60000);
  const asked = await ev(`(async () => { await new Promise((r) => setTimeout(r, 1500)); const before = window.__asked; const ta = document.querySelector("#cells textarea"); ta.value += " "; ta.dispatchEvent(new Event("input", { bubbles: true })); ta.value += " "; ta.dispatchEvent(new Event("input", { bubbles: true })); return [before, window.__asked]; })()`);
  check(asked[0] === 0 && asked[1] === 1, "a page opened asks nothing; the first edit asks the browser to keep the storage, once: " + JSON.stringify(asked));
  // what a preview reads (LIMIT-F85-1): a file too large to preview, or a
  // kind with none, isn't read at all; Download reads it
  // Finish supplying the new files to Python before counting what Preview itself reads.
  await ev(`(async () => {
    const k = sagebrush.kernel, post = k.post.bind(k);
    window.__sent = new Set();
    k.post = (m) => {
      post(m);
      if (m.fsPut && m.data) __sent.add(m.fsPut);
      if (__sent.has("/huge.csv") && __sent.has("/other.bin")) k.post = post;
    };
    await ${W}.create("/huge.csv", { content: new Uint8Array(5 * 2 ** 20).fill(44) });
    await ${W}.create("/other.bin", { content: new Uint8Array([1, 2, 3]) });
  })()`);
  check(await until('__sent.has("/huge.csv") && __sent.has("/other.bin")'), "both files sent to the interpreter before preview");
  await ev(`(() => { window.__reads = []; const g = IDBObjectStore.prototype.get; IDBObjectStore.prototype.get = function (k) { if (this.name === "files" || this.name === "fileBytes") __reads.push(String(k)); return g.apply(this, arguments); }; return 1; })()`);
  // (a data file's bytes are read by its path where kept the old way, by its fid beside the index: capabilities §2a)
  const readOf = (p) => `${W}.stat(${JSON.stringify(p)}).then((e) => __reads.includes(${JSON.stringify(p)}) || (!!e?.fid && __reads.includes(e.fid)))`;
  await openRow("/huge.csv");
  check(await until(`/too large to preview here \\(5\\.0 MB\\)/.test(${P}?.textContent ?? "")`) && !(await ev(readOf("/huge.csv"))), "a 5 MB table isn't read to be previewed: too large, said: " + JSON.stringify(await ev(`__reads`)));
  await panelButton(/^Download$/);
  check(await until(readOf("/huge.csv")), "…Download reads it");
  await closePanel();
  await openRow("/other.bin");
  check(await until(`/No preview/.test(${P}?.textContent ?? "")`) && !(await ev(readOf("/other.bin"))), "a kind with no preview isn't read");
  await closePanel();
  // a stale preview's actions never touch another file put at its path (CORR-F85-1, -2)
  await ev(`(async () => { const w = ${W}; await w.create("/victim.txt", { content: "original" }); await w.write("/victim.txt", "original current"); await w.create("/v2.txt", { content: "old" }); await w.write("/v2.txt", "current"); return 1; })()`);
  await previewRow("/victim.txt");
  await until(`/Earlier versions \\(1\\)/.test(${P}?.textContent ?? "")`);
  await ev(`(async () => { const w = ${W}; await w.rename("/victim.txt", "/moved.txt"); await w.create("/victim.txt", { content: "replacement" }); await w.write("/victim.txt", "replacement 2"); return 1; })()`);
  await panelButton(/^Delete older versions/);
  await sleep(600);
  const hv = [await history("/moved.txt"), await history("/victim.txt")];
  check(hv[0] === 1 && hv[1] === 1 && /changed since it was shown/.test(await ev(`document.querySelector("#wssidebar .ftoast")?.textContent ?? ""`)), "Delete older versions in a preview of a file renamed, another put at its path: neither's versions go, and it says so: " + JSON.stringify(hv));
  await previewRow("/v2.txt");
  await until(`/Earlier versions \\(1\\)/.test(${P}?.textContent ?? "")`);
  await ev(`(async () => { let entered; const ready = new Promise((r) => (entered = r)); const gate = new Promise((r) => (window.__releaseLock = r)); window.__held = navigator.locks.request("sagebrush-workspace", async () => { entered(); await gate; }); await ready; const w = ${W}; window.__moving = w.rename("/v2.txt", "/moved2.txt"); window.__replacing = w.create("/v2.txt", { content: "replacement" }); return 1; })()`);
  await until(`navigator.locks.query().then((q) => q.pending.filter((x) => x.name === "sagebrush-workspace" && x.mode === "exclusive").length >= 2)`);
  await ev(`(() => { [...document.querySelectorAll(".sbfprev .vr button")].find((b) => b.textContent === "Restore").click(); return 1; })()`);
  check(await until(`navigator.locks.query().then((q) => q.pending.filter((x) => x.name === "sagebrush-workspace" && x.mode === "exclusive").length >= 3)`), "(Restore's write waiting third for the lock, after the rename and the replacement)");
  await ev(`(async () => { __releaseLock(); await __held; await __moving; await __replacing; await new Promise((r) => setTimeout(r, 800)); return 1; })()`);
  const after = [await text("/v2.txt"), await text("/moved2.txt")];
  check(after[0] === "replacement" && after[1] === "current" && /changed since it was shown/.test(await ev(`document.querySelector("#wssidebar .ftoast")?.textContent ?? ""`)), "Restore in a preview, the file renamed and another put at its path first: nothing written, said: " + JSON.stringify(after));
  // a PDF: nothing of PDF.js fetched until a PDF's preview opens; then drawn by its lazy chunk, one page at a time
  await ev(`(async () => { const w = ${W}; await w.create("/doc.pdf", { content: new Uint8Array(${JSON.stringify(PDF)}) }); await w.create("/bad.pdf", { content: "This is not a PDF.\\n" }); return 1; })()`);
  check(!requests.some((u) => /sagebrush-pdf/.test(u)), "the PDF preview's chunk isn't fetched before a PDF is previewed", requests.filter((u) => /pdf/.test(u)));
  await openRow("/doc.pdf");
  check(await until(`${V}?.dataset.page === "1"`, 30000), "clicking a PDF opens its preview: its first page drawn", await ev(`${P}?.textContent`));
  const p1 = await pdfPage();
  check(p1.label === "Page 1 of 2" && p1.width > 0, "…on a canvas, saying Page 1 of 2: " + JSON.stringify(p1));
  const s1 = await settled([PDF_COLOURS[0], PDF_COLOURS[1]], (s) => s[0] > 0.3 && s[1] < 0.01);
  check(s1[0] > 0.3 && s1[1] < 0.01, "…page 1's red rectangle drawn: " + JSON.stringify(s1));
  check(requests.some((u) => /\/sagebrush-pdf\.js$/.test(u)) && requests.some((u) => /\/sagebrush-pdf-worker\.js$/.test(u)), "…its chunk and PDF.js's worker beside it fetched now", requests.filter((u) => /pdf/.test(u)));
  await shot("preview-pdf");
  await pdfButton("Next page");
  check(await until(`${V}?.dataset.page === "2"`), "Next draws page 2");
  const s2 = await settled([PDF_COLOURS[1], PDF_COLOURS[0]], (s) => s[0] > 0.3 && s[1] < 0.01);
  check((await pdfPage()).label === "Page 2 of 2" && s2[0] > 0.3 && s2[1] < 0.01, "…Page 2 of 2, its blue rectangle: " + JSON.stringify([await pdfPage(), s2]));
  const before = (await pdfPage()).width, scale = await ev(`${V}.dataset.scale`);
  await pdfButton("Zoom in");
  check(await until(`${V}?.dataset.scale !== ${JSON.stringify(scale)} && ${V}.querySelector("canvas").width > ${before}`), "Zoom in draws the page larger", [before, await pdfPage()]);
  await ev(`(() => { ${V}.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })); return 1; })()`);
  check(await until(`${V}?.dataset.page === "1" && ${V}.querySelector(".sbpdf-page").textContent === "Page 1 of 2"`), "ArrowLeft goes back to page 1");
  await closePanel();
  check(await until(`!${P} && !document.querySelector(".sbpdf")`), "closing the preview lets go of the viewer");
  // (renderPdfPage, which other tests reuse: page 2 at scale 1, 400 x 300 pixels, its centre page 2's blue; a page out
  // of range and bytes that aren't a PDF, each a clear error)
  const rp = await ev(`(async () => {
    const m = await import(new URL("sagebrush-pdf.js", location.href).href), bytes = new Uint8Array(${JSON.stringify(PDF)});
    const img = await m.renderPdfPage(bytes, 2), at = (Math.floor(img.height / 2) * img.width + Math.floor(img.width / 2)) * 4;
    const error = (f) => f().then(() => "", (e) => String(e?.message ?? e));
    return { w: img.width, h: img.height, px: [...img.data.slice(at, at + 4)], kept: bytes.length, range: await error(() => m.renderPdfPage(bytes, 3)), notPdf: await error(() => m.renderPdfPage(new TextEncoder().encode("This is not a PDF."), 1)) };
  })()`);
  check(rp.w === 400 && rp.h === 300 && rp.px.slice(0, 3).every((x, i) => Math.abs(x - PDF_COLOURS[1][i]) <= 8) && rp.px[3] === 255 && rp.kept === PDF.length, "renderPdfPage(bytes, 2): 400 x 300 pixels, its centre page 2's blue, the caller's bytes kept: " + JSON.stringify(rp));
  check(/out of range/.test(rp.range) && /isn't a PDF/.test(rp.notPdf), "…a page out of range and bytes that aren't a PDF, each a clear error: " + JSON.stringify([rp.range, rp.notPdf]));
  // (PDF.js's data: a CJK font's text by a predefined CMap, and a JPEG 2000 image, each drawn, by the preview and by
  // renderPdfPage; the CMaps' pack and the decoder fetched from beside the chunk)
  const data = await ev(`(async () => {
    const m = await import(new URL("sagebrush-pdf.js", location.href).href);
    const dark = (img) => { let n = 0; for (let i = 0; i < img.data.length; i += 4) if (img.data[i + 3] >= 128 && img.data[i] + img.data[i + 1] + img.data[i + 2] < 384) n++; return n; };
    const cjk = await m.renderPdfPage(new Uint8Array(${JSON.stringify(PDF_CJK)}), 1), jpx = await m.renderPdfPage(new Uint8Array(${JSON.stringify(PDF_JPX)}), 1);
    const at = (100 * jpx.width + 100) * 4;
    // (whether this browser has a font for 日本語 at all: drawn on a canvas, it differs from a private-use character no
    // font draws; without one (a CI runner's), PDF.js can't draw the glyphs either, and only the text is checked)
    const draw = (t) => { const c = new OffscreenCanvas(200, 60), x = c.getContext("2d"); x.font = "40px serif"; x.fillText(t, 4, 46); return x.getImageData(0, 0, 200, 60).data.join(); };
    const canCjk = draw("日本語") !== draw("\uE000\uE001\uE002");
    return { cjkDark: dark(cjk), canCjk, text: await m.pdfPageText(new Uint8Array(${JSON.stringify(PDF_CJK)}), 1), jpx: [...jpx.data.slice(at, at + 3)] };
  })()`);
  check(data.text === "日本語", "pdfPageText: 日本語 read through the predefined CMap UniJIS-UCS2-H: " + JSON.stringify(data.text));
  check(!data.canCjk || data.cjkDark > 50, "renderPdfPage: 日本語 in a CJK font by a predefined CMap is drawn (not a white page), where the browser has a CJK font: " + JSON.stringify(data));
  check(data.jpx.every((x, i) => Math.abs(x - JPX_COLOUR[i]) <= 8), "renderPdfPage: a JPEG 2000 image is drawn, its colour: " + JSON.stringify(data.jpx));
  check(requests.some((u) => /\/sagebrush-pdf-cmaps\.bin$/.test(u)) && requests.some((u) => /\/sagebrush-pdf-openjpeg\.wasm$/.test(u)), "…the CMaps' pack and the JPEG 2000 decoder fetched from beside the chunk", requests.filter((u) => /pdf/.test(u)));
  await ev(`(async () => { const w = ${W}; await w.create("/cjk.pdf", { content: new Uint8Array(${JSON.stringify(PDF_CJK)}) }); await w.create("/jpx.pdf", { content: new Uint8Array(${JSON.stringify(PDF_JPX)}) }); await w.create("/small.pdf", { content: new Uint8Array(${JSON.stringify(PDF_SMALL)}) }); await w.create("/wide.pdf", { content: new Uint8Array(${JSON.stringify(PDF_WIDE)}) }); await w.create("/strip.pdf", { content: new Uint8Array(${JSON.stringify(PDF_STRIP)}) }); return 1; })()`);
  await openRow("/jpx.pdf");
  const jx = (await until(`${V}?.dataset.page === "1"`, 30000)) ? await settled([JPX_COLOUR], (s) => s[0] > 0.5) : null;
  check(jx !== null && jx[0] > 0.5, "the preview of a JPEG 2000 image's PDF: its colour drawn: " + JSON.stringify(jx));
  await closePanel();
  await openRow("/cjk.pdf");
  // (read until the glyphs are drawn, as the other colour checks are: a redraw (Fit width) may leave the canvas
  //  transparent or white for a while after dataset.page; only opaque dark pixels count, and a canvas mostly dark is
  //  not glyphs: { dark, all } of the canvas, polled until 50 < dark < all / 2)
  const glyphs = `(() => { const cv = ${V}?.querySelector("canvas"); if (!cv || !cv.width) return { dark: 0, all: 0 }; const d = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] >= 128 && d[i] + d[i + 1] + d[i + 2] < 384) n++; return { dark: n, all: d.length / 4 }; })()`;
  const drawn = (g) => g.dark > 50 && g.dark < g.all / 2;
  let cjkShown = { dark: 0, all: 0 };
  if (await until(`${V}?.dataset.page === "1"`, 30000) && data.canCjk) {
    const t = Date.now();
    cjkShown = await ev(glyphs);
    while (!drawn(cjkShown) && Date.now() - t < 15000) { await sleep(100); cjkShown = await ev(glyphs); }
  }
  check(!data.canCjk || drawn(cjkShown), "the preview of a CJK font's PDF: its text drawn (opaque dark pixels, not a blank or a dark canvas), where the browser has a CJK font: " + JSON.stringify(cjkShown));
  await closePanel();
  // (zoom, through the viewer's own drawing: a small page's Fit width is past the largest zoom, and Zoom in from it
  // draws it no smaller. Deterministic (#13505): the scroll area's scrollbar is kept on, so its width can't change
  // between the two, and each reading waits for the viewer's next drawing (data-draws), never for a time. The rule's
  // arithmetic, and a width changed between Fit width and Zoom in: web/pdf/test-pdf-zoom.mjs, no browser)
  await openRow("/small.pdf");
  await until(`${V}?.dataset.page === "1"`, 30000);
  const SV = `${V}.querySelector(".sbpdf-view")`;
  const zoomRead = `[parseFloat(${V}.querySelector("canvas").style.width), Number(${V}.dataset.scale), ${SV}.clientWidth]`;
  const drawAfter = async (label) => {
    // A pending Fit width redraw can finish between two evaluations. Read and click in the same task.
    const before = await ev(`(() => {
      const draws = Number(${V}.dataset.draws ?? 0);
      document.querySelector(${JSON.stringify(pdfButtonSel(label))}).click();
      return draws;
    })()`);
    if (!(await until(`Number(${V}.dataset.draws ?? 0) > ${before}`, 10000))) {
      throw new Error(`${label}: no drawing after ${before}: ` + JSON.stringify(await ev(`({ viewer: { ...${V}?.dataset }, label: ${V}?.querySelector(".sbpdf-page")?.textContent })`)));
    }
  };
  await ev(`(() => { const v = ${SV}; v.style.overflowY = "scroll"; return 1; })()`);
  await drawAfter("Fit width");
  // (a width that changes just then, a scrollbar come beside the viewer, is drawn again: for a moment the canvas has the
  //  new size and data-scale is still the drawing's before. Read once the two agree, and fit the viewer as it is)
  await until(`(() => { const [w, s, v] = ${zoomRead}; return w === v - 8 && w === Math.round(72 * s); })()`);
  const [zw0, zs0, zv0] = await ev(zoomRead);
  await drawAfter("Zoom in");
  const [zw1, zs1, zv1] = await ev(zoomRead);
  check(zv0 === zv1 && zw0 > 0 && zw1 >= zw0 && zs1 >= zs0, "a 72-point page at Fit width: Zoom in draws it no smaller: " + JSON.stringify({ zw0, zw1, zs0, zs1, zv0, zv1 }));
  await closePanel();
  // (on a very wide page Fit width fits it in the viewer, below the least zoom)
  await openRow("/wide.pdf");
  await until(`${V}?.dataset.page === "1"`, 30000);
  await drawAfter("Zoom in");
  const [zoomed, , view] = await ev(zoomRead);
  check(zoomed > view, "the wide page overflows before Fit width: " + JSON.stringify({ zoomed, view }));
  await drawAfter("Fit width");
  const wide = await ev(`(() => { const v = ${V}.querySelector(".sbpdf-view"); return { canvas: parseFloat(v.querySelector("canvas").style.width), view: v.clientWidth, scroll: v.scrollWidth - v.clientWidth }; })()`);
  check(wide.canvas > 0 && wide.canvas <= wide.view && wide.scroll <= 0, "a 7200-point-wide page: Fit width fits it in the viewer, no scrolling across: " + JSON.stringify(wide));
  await closePanel();
  await openRow("/strip.pdf");
  await until(`${V}?.dataset.page === "1"`, 30000);
  const strip = await ev(`(() => { const v = ${V}.querySelector(".sbpdf-view"), c = v.querySelector("canvas"), r = c.getBoundingClientRect(); return { w: r.width, h: r.height, view: v.clientWidth }; })()`);
  check(strip.h >= 1 && strip.w > 0 && strip.w <= strip.view, "a 14400 x 10 point page at Fit width: a visible strip, at least a pixel high, within the viewer: " + JSON.stringify(strip));
  await closePanel();
  // (closed while it loads: the load stopped, nothing drawn after; mountPdfViewer's signal aborted at once rejects with
  // AbortError, its host left empty)
  await openRow("/doc.pdf");
  await closePanel();
  await sleep(1500);
  check(!(await ev(`!!document.querySelector(".sbpdf")`)), "a PDF's preview closed at once: no viewer drawn after it");
  // (closed while mountPdfViewer loads: the panel's close aborts the signal the Files panel passes it, which stops the
  //  load (the loading task destroyed) and so draws nothing into the closed panel (#6346). PDF.js's worker held: what the
  //  page posts it delayed 2.4 s, in order, so the load waits; the panel closed once that worker is made, then waited on
  //  until the worker is let go of (terminated: once the abort's destroy reaches it, or, without the signal, only after
  //  the viewer was drawn and disposed). The closed panel is detached, so a query of the document can't see it: kept,
  //  and watched for anything added to it after the close, each with its ms after the close. The load stopped: after
  //  the close the worker sends nothing of its own (a message with an action, its "ready" handshake aside), only
  //  replies; a load left running reports the document read (DataLoaded, GetDoc) though nothing is drawn after)
  await ev(`(() => { const W0 = window.Worker; window.__W0 = W0; window.__pdfWorkers = 0; window.__ended = undefined; window.__t0 = undefined; window.__said = []; window.Worker = class extends W0 { constructor(u, o) { super(u, o); if (!/sagebrush-pdf-worker/.test(String(u))) return; window.__pdfWorkers++; this.addEventListener("message", (e) => { const a = e.data?.action; if (window.__t0 !== undefined && a && a !== "ready") window.__said.push(a + "@" + Math.round(performance.now() - window.__t0)); }); this.postMessage = (...a) => setTimeout(() => W0.prototype.postMessage.apply(this, a), 2400); this.terminate = () => { window.__ended ??= Math.round(performance.now() - window.__t0); W0.prototype.terminate.call(this); }; } }; return 1; })()`);
  await openRow("/doc.pdf");
  const loading = await until(`window.__pdfWorkers > 0 && !!${P}?.querySelector(".pdf")`);
  await ev(`(() => { window.__added = []; window.__watch = new MutationObserver((ms) => { for (const m of ms) for (const x of m.addedNodes) window.__added.push((x.className || x.nodeName) + "@" + Math.round(performance.now() - window.__t0)); }); window.__watch.observe(${P}, { childList: true, subtree: true }); window.__t0 = performance.now(); return 1; })()`);
  await closePanel();
  await until(`window.__ended !== undefined`, 30000);
  await sleep(500);
  const held = await ev(`(() => { window.__watch.disconnect(); window.Worker = window.__W0; return { added: window.__added, said: window.__said, ended: window.__ended ?? null }; })()`);
  check(loading && held.ended !== null && held.added.length === 0 && held.said.length === 0, "a PDF's preview closed while the PDF loads (its worker held): its load stopped (the worker reports nothing after), nothing added to the closed panel after: " + JSON.stringify({ loading, ...held }));
  const ab = await ev(`(async () => {
    const m = await import(new URL("sagebrush-pdf.js", location.href).href), host = document.createElement("div"), c = new AbortController();
    document.body.append(host);
    const p = m.mountPdfViewer(host, new Uint8Array(${JSON.stringify(PDF)}), c.signal);
    c.abort();
    const r = await p.then(() => "resolved", (e) => e?.name ?? String(e));
    await new Promise((f) => setTimeout(f, 800));
    const kids = host.childElementCount;
    host.remove();
    return { r, kids };
  })()`);
  check(ab.r === "AbortError" && ab.kids === 0, "mountPdfViewer with its signal aborted while loading: AbortError, nothing drawn: " + JSON.stringify(ab));
  await openRow("/bad.pdf");
  check(await until(`/This PDF can't be shown/.test(${P}?.textContent ?? "") && !${P}.querySelector(".sbpdf")`, 30000), "a malformed PDF: This PDF can't be shown", await ev(`${P}?.textContent`));
  await closePanel();
  // the board page: the same preview
  await go(base + "board/?new=python");
  await until(`!!window.sagebrush?.board?.snapshot() && !!document.querySelector('[data-sbb="files"]')`, 60000);
  if (await ev(`${S}?.hidden !== false`)) await click('[data-sbb="files"]');
  // (the folder open as it was left, remembered; else opened)
  await until(`!!document.querySelector(${JSON.stringify(rowSel("/data"))})`);
  if (await ev(`document.querySelector(${JSON.stringify(rowSel("/data"))}).getAttribute("aria-expanded") !== "true"`)) await click(rowSel("/data"));
  await previewRow("/data/notes.txt");
  check(await until(`${P}?.querySelector("pre")?.textContent === "v6"`), "the board page's file browser previews a file the same way");
  await shot("board-preview");
  await closePanel();
  await openRow("/doc.pdf");
  check(await until(`${V}?.dataset.page === "1"`, 30000) && (await pdfPage()).label === "Page 1 of 2" && (await settled([PDF_COLOURS[0]], (s) => s[0] > 0.3))[0] > 0.3, "…and a PDF, its first page drawn", await ev(`${P}?.textContent`));
  await closePanel();
  for (const e of errors) fails.push("page error: " + e);
} catch (e) {
  fails.push("threw: " + (e?.stack ?? e));
} finally {
  chrome.kill();
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
if (fails.length) {
  console.error(`FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  "));
  process.exit(1);
}
console.log(`ok: previews, versions and storage, ${checks} checks`);
process.exit(0);
