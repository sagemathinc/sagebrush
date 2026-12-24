// ci: web-artifacts.1 order=53 runner=bun chrome
// A picture pasted into a Markdown cell of a notebook beside a chat is a file of this browser's; the .ipynb that
// File > Download gives has it inside, as Jupyter keeps it (base64), and so another program shows it.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-notebook-download.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname, JS = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, n = 0, server;
const ok = (id, c, msg, detail) => { n++; if (!c) failures++; console.log(`${c ? "ok  " : "FAIL"} ${id}: ${msg}${!c && detail !== undefined ? "  " + JS(detail).slice(0, 900) : ""}`); };
const site = `http://127.0.0.1:${await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port}`;
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGM4IScHQQxwFgBBAAYZPEVBlgAAAABJRU5ErkJggg==";
const CELL = `document.querySelector("#artifacts .pane-host:not([hidden]) .nb-root .cell.markdown")`, REG = `globalThis[Symbol.for("sagebrush.file-locations.v1")]`;
const until = async (P, x, ms = 15000) => { const t = Date.now(); for (;;) { if (await P.ev(x).catch(() => false)) return true; if (Date.now() - t > ms) return false; await sleep(40); } };
const B = await browser();
try {
  const P = await B.tab(), name = "pictures.ipynb";
  const doc = JS({ cells: [{ cell_type: "markdown", id: "m1", metadata: {}, source: ["look:\n"] }, { cell_type: "code", execution_count: null, id: "c1", metadata: {}, outputs: [], source: ["z = 3"] }], metadata: {}, nbformat: 4, nbformat_minor: 5 });
  await P.navigate(`${site}/agents/?ui=next&speed=20&setup=0`);
  await until(P, `document.readyState === "complete" && !!${REG}?.registered.get("browser")`);
  await P.ev(`(async () => { await ${REG}.registered.get("browser").createByPerson(${JS("/" + name)}, new TextEncoder().encode(${JS(doc)})); return true; })()`);
  const row = `[...document.querySelectorAll("nav.side *")].find((e) => !e.children.length && e.textContent.trim() === ${JS(name)})`;
  await until(P, `!!${row}`);
  await P.ev(`(${row}.click(), true)`);
  ok("ND-open", await until(P, `/look:/.test(${CELL}?.querySelector(".mdout")?.textContent)`), "the notebook is shown beside the chat");
  await sleep(300);
  await P.ev(`(${CELL}.querySelector(".mdout").dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true })), true)`);
  await until(P, `!!${CELL}.querySelector("textarea")?.offsetParent`);
  await P.ev(`(() => { const dt = new DataTransfer(), t = ${CELL}.querySelector("textarea"); dt.items.add(new File([Uint8Array.from(atob(${JS(PNG)}), (c) => c.charCodeAt(0))], "p.png", { type: "image/png" })); t.focus(); t.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
  ok("ND-paste", await until(P, `/attachment:[0-9a-f]{24}\\.png/.test(${CELL}.querySelector("textarea").value)`), "a picture pasted into its Markdown cell", await P.ev(`${CELL}.querySelector("textarea").value`));
  const out = await P.ev(`(async () => {
    const make = URL.createObjectURL, go = HTMLAnchorElement.prototype.click; let blob = null, name = "";
    URL.createObjectURL = (b) => ((blob = b), make.call(URL, b)); HTMLAnchorElement.prototype.click = function () { name = this.download; };
    document.querySelector('#artifacts .pane-host:not([hidden]) [data-nb="filebtn"]').click();
    for (let i = 0; i < 80 && !document.querySelector('[data-f="ipynb"]'); i++) await new Promise((r) => setTimeout(r, 25));
    document.querySelector('[data-f="ipynb"]').click();
    for (let i = 0; i < 200 && !name; i++) await new Promise((r) => setTimeout(r, 25));
    URL.createObjectURL = make; HTMLAnchorElement.prototype.click = go;
    return { name, text: blob && await blob.text() };
  })()`);
  const cell = JSON.parse(out.text ?? "{}").cells?.[0], att = Object.values(cell?.attachments ?? {});
  ok("ND-download", out.name === name && att.length === 1 && att[0]["image/png"] === PNG && !/sagebrush\/file/.test(out.text), "File > Download: the .ipynb has the picture in it, as Jupyter keeps it", [out.name, cell?.attachments]);
  ok("ND-errors", !P.errors.length, "no error in the page", P.errors);
} finally { await B.close(); server?.kill(); }
console.log(failures ? `notebook-download: ${failures} of ${n} FAILED` : `notebook-download: all ${n} passed`);
process.exit(failures ? 1 : 0);
