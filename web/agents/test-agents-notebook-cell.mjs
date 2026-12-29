// ci: web-artifacts-files.1 order=52 runner=bun chrome
// A notebook beside a chat whose Markdown cell is written in the new Markdown editor, with the message box in that editor
// too (?ui=next, which has it with nothing asked for), whichever was opened first:
// - nothing moves as the cell is opened to be written in: each kind of block sits where it was shown, to half a pixel, and
//   the cell is as high (the box's styles and the cell's are the page's together);
// - one click shows its Markdown as plain text, one more the text as it looks: the cell stays where it is, what's below it
//   too unless the Markdown is taller, and the choice is kept for the next cell;
// - a picture pasted into the cell is a file of this browser's, and is in the .ipynb that File > Download gives, as
//   Jupyter keeps it (base64), and so another program shows it.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-notebook-cell.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname, JS = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, n = 0, server;
const ok = (id, c, msg, detail) => { n++; if (!c) failures++; console.log(`${c ? "ok  " : "FAIL"} ${id}: ${msg}${!c && detail !== undefined ? "  " + JS(detail).slice(0, 900) : ""}`); };
const site = `http://127.0.0.1:${await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port}`;
const B = await browser();
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGM4IScHQQxwFgBBAAYZPEVBlgAAAABJRU5ErkJggg==";
const MD = ["# Numbers and motion", "Every numeric widget, each wired to something you can watch change: moving a control reruns the cells that read it, so the cell below shows its value without an `observe`.", "- foo\n- bar with `code`\n  - inner", "1. one\n2. two", "## Second", "> quoted\n>\n> more of it", "### Third", "```python\nx = 1\nprint(x)\n```", "| a | b |\n|---|---|\n| c | d |", "$$x^2+1$$", "---", "- [ ] task\n- [x] done", "- loose\n\n- list", "#### Fourth", "last [link](https://a.b) and $x^2$ math **bold**"].join("\n\n");
const CELL = `document.querySelector("#artifacts .pane-host:not([hidden]) .nb-root .cell.markdown")`;
const until = async (P, x, ms = 15000) => { const t = Date.now(); for (;;) { if (await P.ev(x).catch(() => false)) return true; if (Date.now() - t > ms) return false; await sleep(40); } };
/** where each text begins in the cell, and the cell's height */
const lay = (P, root) => P.ev(`(() => {
  const c = ${CELL}, r0 = c.getBoundingClientRect(), at = {}, w = document.createTreeWalker(c.querySelector(${JS(root)}), NodeFilter.SHOW_TEXT);
  for (let t; (t = w.nextNode()); ) {
    if (!t.data.trim() || t.parentElement.closest(".me-ch, .me-more, .katex, button")) continue;
    const g = document.createRange(), i = t.data.search(/\\S/); g.setStart(t, i); g.setEnd(t, i + 1);
    const r = g.getBoundingClientRect(), k = t.data.trim().split(/\\s/)[0]; if (r.width && !(k in at)) at[k] = [r.left - r0.left, r.top - r0.top];
  }
  for (const [k, q] of [["(formula)", ".katex-display .katex-html"], ["(line)", "hr"]]) { const r = c.querySelector(root ?? "x")?.querySelector(q)?.getBoundingClientRect(); if (r) at[k] = [r.left - r0.left, r.top - r0.top]; }
  return { at, h: r0.height };
})()`.replace('c.querySelector(root ?? "x")', `c.querySelector(${JS(root)})`));
const write = (P) => P.ev(`(${CELL}.querySelector(".mdout").dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true })), true)`);

try {
  const doc = JS({ cells: [{ cell_type: "markdown", id: "m1", metadata: {}, source: [MD] }, { cell_type: "code", execution_count: null, id: "c1", metadata: {}, outputs: [], source: ["z = 3"] }], metadata: {}, nbformat: 4, nbformat_minor: 5 });
  const open = async (name, first) => {
    const P = await B.tab();
    await P.navigate(`${site}/agents/?ui=next${first ? "&editor=new" : ""}&speed=20&setup=0`);
    await until(P, `document.readyState === "complete" && !!document.querySelector("#editor textarea, #editor .mb-block")`);
    if (first) { await until(P, `(${"(() => { const e = document.querySelector('#editor textarea, #editor .mb-block'); for (const t of ['pointerdown', 'pointerup']) e?.dispatchEvent(new PointerEvent(t, { bubbles: true })); return !!document.querySelector('#editor .me'); })()"})`); }
    // (the browser's own files, there a moment after the page)
    await until(P, `!!globalThis[Symbol.for("sagebrush.file-locations.v1")]?.registered.get("browser")`);
    await P.ev(`(async () => { const R = globalThis[Symbol.for("sagebrush.file-locations.v1")]; await R.registered.get("browser").createByPerson(${JS("/" + name)}, new TextEncoder().encode(${JS(doc)})); return true; })()`);
    const row = `[...document.querySelectorAll("nav.side *")].find((e) => !e.children.length && e.textContent.trim() === ${JS(name)})`;
    await until(P, `!!${row}`);
    await P.ev(`(${row}.click(), true)`);
    await until(P, `!!${CELL}?.querySelector(".mdout .katex") && !!${CELL}.querySelector(".mdout table")`);
    await sleep(400);
    return P;
  };
  // ---- nothing moves, whichever editor came first
  for (const first of [true, false]) {
    const P = await open(first ? "Box.ipynb" : "Cell.ipynb", first);
    // Browser notebooks use a different tab handler from host notebooks. Stand in for TimeTravel hiding the live editor.
    if (first) ok("NC-hidden", await P.ev(`(() => {
      const editor = ${CELL}.closest(".nb-artifact");
      editor.hidden = true;
      document.querySelector("#artifacts .tab.on").click();
      const kept = !editor.offsetWidth && editor.hidden;
      editor.hidden = false;
      return kept;
    })()`), "selecting a browser tab leaves the editor's own visibility alone");
    const a = await lay(P, ".mdout");
    await write(P);
    ok("NC-open", await until(P, `!!${CELL}.querySelector(".me .katex")`) && (await P.ev(`!!document.querySelector("#editor .me")`)) === first, `the cell is written in the new editor${first ? ", the message box's opened before it" : ", the first one in the page"}`);
    await sleep(300);
    const b = await lay(P, ".me"), off = Object.entries(a.at).filter(([k, [x, y]]) => !b.at[k] ? k !== "print" && k !== "1" && k !== "(x)" : Math.abs(b.at[k][0] - x) > 0.5 || Math.abs(b.at[k][1] - y) > 0.5).map(([k, p]) => [k, p, b.at[k]]);
    ok("NC-still", Object.keys(a.at).length > 20 && !off.length, `${Object.keys(a.at).length} places in it: none moves`, off);
    ok("NC-high", Math.abs(a.h - b.h) < 0.6, "the cell is as high as it was, so what's below stays too", [a.h, b.h]);
    ok("NC-menu", await P.ev(`getComputedStyle(${CELL}.querySelector(".me-corner")).position === "absolute" && ${CELL}.querySelectorAll(".me-corner button").length === 2`), "its small buttons take no room of their own");
    // ---- the Markdown itself, and back
    const place = () => P.ev(`(() => { const c = ${CELL}, n = c.closest(".nb-root").querySelector(".cell:not(.markdown)"); return { top: c.getBoundingClientRect().top, h: c.getBoundingClientRect().height, below: n.getBoundingClientRect().top, src: c.querySelector(".me textarea")?.value ?? null, focus: c.querySelector(".me").contains(document.activeElement) }; })()`);
    const flip = () => P.ev(`(${CELL}.querySelector(".me-plain").click(), true)`), p0 = await place();
    await flip(); await sleep(100);
    const p1 = await place();
    ok("NC-plain", p1.src === MD && p1.focus, "Markdown: one click, and the cell is plain text, written in", p1);
    ok("NC-plain-still", Math.abs(p1.top - p0.top) < 0.6 && p1.h >= p0.h - 0.6 && Math.abs(p1.below - p0.below - (p1.h - p0.h)) < 0.6, "…it's where it was, and never less high", { p0, p1 });
    await P.ev(`(${CELL}.querySelector(".me textarea").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true, cancelable: true })), true)`);
    await until(P, `!!${CELL}.querySelector(".mdout .katex") && ${CELL}.classList.contains("rendered")`);
    ok("NC-plain-shown", Math.abs((await P.ev(`${CELL}.getBoundingClientRect().height`)) - a.h) < 0.6, "…shown: as high as at first");
    await write(P); await until(P, `!!${CELL}.querySelector(".me")`);
    ok("NC-plain-kept", (await place()).src === MD, "…written in again: plain text, as it was left");
    // (its start is out of sight above now, the caret in its last line: that line is what stays)
    const last = () => P.ev(`(() => { const el = ${CELL}.querySelector(".me textarea") ? ${CELL}.querySelector(".me-rawh") : [...${CELL}.querySelectorAll(".me-c p")].at(-1), t = document.createTreeWalker(el, 4).nextNode(), i = t.data.lastIndexOf("last "), r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 4); const b = r.getBoundingClientRect(); return b.top + b.height / 2; })()`);
    const p3 = await place(), y3 = await last(); await flip(); await sleep(100);
    const p2 = await place(), y2 = await last();
    ok("NC-plain-back", p2.src === null && p3.top < 0 && Math.abs(y2 - y3) < 4 && Math.abs(p2.h - p0.h) < 0.6, "Markdown again: as it looks, as high as before, the line written in where it was", { p0, p3, p2, y3, y2 });
    if (first) {
      // (the toolbar stays in sight while the kernel's line scrolls away with the first cell)
      const pane = `${CELL}.closest(".pane-host")`;
      const details = await P.ev(`(() => {
        const p = ${pane}, button = p.querySelector(".hnb-kstate"), bar = p.querySelector(".hnb-bar");
        p.scrollTop = p.scrollHeight;
        const away = button.getBoundingClientRect().bottom < bar.getBoundingClientRect().top;
        bar.querySelector("[data-nb=morebtn]").click();
        document.querySelector("[data-nb=moremenu]:not([hidden]) [data-nb=kernel]").click();
        const pop = p.querySelector(".hnb-kpop"), r = pop.getBoundingClientRect();
        return { away, focus: pop.contains(document.activeElement), top: r.top, bar: bar.getBoundingClientRect().bottom, bottom: r.bottom, end: p.getBoundingClientRect().bottom };
      })()`);
      ok("NC-interpreter", details.away && details.focus && details.top >= details.bar && details.bottom <= details.end, "⋯ > Interpreter brings the details into view below the toolbar and focuses them", details);
      for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      ok("NC-dismiss", await P.ev(`${pane}.querySelector(".hnb-kpop").hidden && document.activeElement === ${pane}.querySelector(".hnb-kstate")`), "Escape closes the details and returns to the kernel button");
      const kernel = `${pane}.querySelector(".hnb-kstate")`, pop = `${pane}.querySelector(".hnb-kpop")`;
      await P.ev(`(${kernel}.click(), ${pop}.querySelector("button").click(), true)`);
      await P.until(`${kernel}.dataset.state === "idle"`, 60000);
      await P.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 425, deviceScaleFactor: 1, mobile: true });
      await P.until(`${pane}.clientWidth <= 375 && ${pane}.clientHeight <= 425`);
      await P.ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))`);
      const phone = await P.ev(`(() => {
        const p = ${pane}, bar = p.querySelector(".hnb-bar");
        p.scrollTop = p.scrollHeight;
        bar.querySelector("[data-nb=morebtn]").click();
        document.querySelector("[data-nb=moremenu]:not([hidden]) [data-nb=kernel]").click();
        const r = ${pop}.getBoundingClientRect();
        return { top: r.top, bar: bar.getBoundingClientRect().bottom, bottom: r.bottom, end: p.getBoundingClientRect().bottom };
      })()`);
      ok("NC-short", phone.top >= phone.bar && phone.bottom <= phone.end, "the started interpreter's details fit below the sticky toolbar on a short phone", phone);
      await P.ev(`(${kernel}.click(), true)`);
      await P.send("Emulation.clearDeviceMetricsOverride");
      const code = `${pane}.querySelector(".nb-root .cell:not(.markdown)")`;
      await P.ev(`(${code}.querySelector("textarea").select(), true)`);
      await P.send("Input.insertText", { text: "import time; print(41); time.sleep(2); print(42)" });
      await P.ev(`(${code}.querySelector(".runb").click(), true)`);
      await P.until(`${kernel}.dataset.state === "busy" && ${code}.querySelector(".out").innerText.includes("41")`, 30000);
      await P.ev(`(${kernel}.click(), true)`);
      const press = async (key, vk) => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: vk }); };
      await press("Tab", 9);
      const restart = `document.activeElement === ${pop}.querySelector("button") && document.activeElement.textContent === "Restart"`;
      const during = await P.ev(`${kernel}.dataset.state === "busy" && ${restart}`);
      await P.until(`${kernel}.dataset.state === "idle" && ${code}.querySelector(".out").innerText.includes("42")`, 30000);
      const after = await P.ev(restart);
      await press("Escape", 27);
      ok("NC-finish", during && after && await P.ev(`${pop}.hidden && document.activeElement === ${kernel}`), "Restart keeps focus through the end of a run and Escape returns to the kernel button", { during, after });
      // ---- a picture pasted there is in the file downloaded
      await P.ev(`(() => { const dt = new DataTransfer(); dt.items.add(new File([Uint8Array.from(atob(${JS(PNG)}), (c) => c.charCodeAt(0))], "p.png", { type: "image/png" })); ${CELL}.querySelector(".me-c").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
      ok("NC-paste", await until(P, `/attachment:[0-9a-f]{24}\\.png/.test(${CELL}.querySelector("textarea").value)`), "a picture pasted into it");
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
      ok("NC-download", out.name === "Box.ipynb" && att.length === 1 && att[0]["image/png"] === PNG && !/sagebrush\/file/.test(out.text), "File > Download: the .ipynb has the picture in it, as Jupyter keeps it", [out.name, cell?.attachments]);
      // At phone width the magnifier can be at the end of the first row or at the start of the next one.
      await P.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      const search = 'document.querySelector(".pane-host:not([hidden]) [data-nb=docsearch]")';
      await P.until(`${search}?.offsetWidth > 0`);
      await P.ev(`${search}.focus()`);
      await P.send("Input.insertText", { text: "linear_sum_assignment" });
      await P.until(`${search}.getAttribute("aria-expanded") === "true"`);
      const field = await P.ev(`(() => {
        const q = ${search}, r = q.getBoundingClientRect();
        return { focus: q === document.activeElement, text: q.value, left: r.left, right: r.right, screen: innerWidth };
      })()`);
      ok("NC-search", field.focus && field.text === "linear_sum_assignment" && field.left >= 0 && field.right <= field.screen, "on a phone the expanded function search fits, including its right end", field);
    }
    if (!first) {
      // (its cells are sized together: one after the other, the page was laid out anew for each, a long notebook stopping it)
      const cells = Array.from({ length: 80 }, (_, k) => ({ cell_type: "code", id: `k${k}`, metadata: {}, source: [`x${k} = 1\ny = 2`], execution_count: null, outputs: [] }));
      await P.ev(`(async () => { await globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser").createByPerson("/Many.ipynb", new TextEncoder().encode(${JS(JS({ cells, metadata: {}, nbformat: 4, nbformat_minor: 5 }))})); return true; })()`);
      const row = `[...document.querySelectorAll("nav.side *")].find((e) => !e.children.length && e.textContent.trim() === "Many.ipynb")`, eds = `[...document.querySelectorAll("#artifacts .pane-host:not([hidden]) .nb-root .cell .ed textarea")]`;
      await until(P, `!!${row}`); await sleep(300);
      await P.send("Performance.enable");
      const layouts = async () => (await P.send("Performance.getMetrics")).metrics.find((m) => m.name === "LayoutCount").value, was = await layouts();
      await P.ev(`(window.__labels = 0, window.__refits = 0, new MutationObserver((l, o) => {
        window.__refits += l.filter(r => r.attributeName === "hidden" && r.oldValue !== null && r.target.matches('[data-nb="stop"][hidden]')).length;
        window.__labels += l.filter(r => r.attributeName === "aria-label" && r.target.matches(".cell")).length;
        if (${eds}.length === 80) { window.__made = true; window.__done = () => o.disconnect(); }
      }).observe(document.querySelector("#artifacts"), { childList: true, subtree: true, attributeOldValue: true, attributeFilter: ["aria-label", "hidden"] }), ${row}.click(), true)`);
      await until(P, `window.__made`); const now = await layouts();
      await sleep(400);
      const [labels, refits] = await P.ev("(window.__done(), [window.__labels, window.__refits])");
      ok("NC-toolbar", !refits, "drawing idle cells leaves Stop hidden without asking the toolbar to fit it again", refits);
      ok("NC-labels", labels <= cells.length && await P.ev(`${eds}.every((t, i) => t.closest(".cell").getAttribute("aria-label") === "Cell " + (i + 1))`), "opening labels all 80 cells without renumbering earlier ones for each insertion", labels);
      const heights = await P.ev(`${eds}.map((t) => [t.scrollHeight, t.clientHeight])`);
      ok("NC-sized-once", now - was < 60 && heights.length === cells.length && heights.every(([text, h]) => h > 25 && text <= h + 1),
        "all 80 editors fit their text without the page laid out for each of them", { layouts: now - was, heights: heights.slice(0, 5) });
      // A width change can wrap lines before the next resize callback. The editor must grow with them and shrink back.
      const wrapped = await P.ev(`(() => {
        if (!CSS.supports("field-sizing", "content")) return true;
        const t = ${eds}[0], before = t.clientHeight;
        t.style.width = "50px";
        const high = t.clientHeight, needed = t.scrollHeight;
        t.style.width = "";
        return high > before && high + 1 >= needed && t.clientHeight === before;
      })()`);
      ok("NC-wrap", wrapped, "in a browser with automatic sizing the cell fits wrapped text immediately");
    }
    if (!first) {
      // (a name Sage has, in a Python notebook: offered under Run all's first error, one press)
      const cells = ["1/2", "print(EllipticCurve([0,1,1,-2,0]).rank())"].map((source, k) => ({ cell_type: "code", id: `s${k}`, metadata: {}, source: [source], execution_count: null, outputs: [] }));
      await P.ev(`(async () => { await globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser").createByPerson("/Curve.ipynb", new TextEncoder().encode(${JS(JS({ cells, metadata: {}, nbformat: 4, nbformat_minor: 5 }))})); return true; })()`);
      const row = `[...document.querySelectorAll("nav.side *")].find((e) => !e.children.length && e.textContent.trim() === "Curve.ipynb")`, pane = `document.querySelector("#artifacts .pane-host:not([hidden])")`;
      const mode = `${pane}.querySelector('[data-nb="mode"]').value`, outs = `[...${pane}.querySelectorAll(".nb-root .cell .out")].map((o) => o.innerText.trim())`, offer = `${pane}.querySelector(".nb-root .definer button")`;
      await until(P, `!!${row}`); await P.ev(`(${row}.click(), true)`);
      await until(P, `${pane}?.querySelectorAll(".nb-root .cell").length === 2 && /EllipticCurve/.test(${pane}.querySelectorAll(".nb-root .cell textarea")[1].value)`);
      await P.ev(`(${pane}.querySelector('[data-nb="runall"]').click(), true)`);
      const offered = await until(P, `${offer}?.textContent === "Run this notebook as Sage"`, 60000), was = await P.ev(`[${mode}, ...${outs}]`);
      await P.ev(`(${offer}?.click(), true)`);
      const ran = await until(P, `${outs}[1] === "2"`, 60000), now = await P.ev(`[${mode}, ...${outs}]`);
      ok("NC-as-sage", offered && was[0] === "python" && was[1] === "0.5" && ran && now[0] === "sage" && now[1] !== "0.5" && now[1] !== "" && !(await P.ev(`!!${offer}`)), "a name Sage has, in a Python notebook: Run this notebook as Sage is offered, and one press runs all of it so", { was, now });
    }
    ok("NC-errors", !P.errors.length, "no error in the page", P.errors);
  }
} finally { await B.close(); server?.kill(); }
console.log(failures ? `notebook-cell: ${failures} of ${n} FAILED` : `notebook-cell: all ${n} passed`);
process.exit(failures ? 1 : 0);
