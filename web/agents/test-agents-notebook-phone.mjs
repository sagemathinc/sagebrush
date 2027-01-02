// ci: web-artifacts-files.1 order=100 runner=bun chrome
// A notebook on a phone, in real Chrome with a host: no cell's toolbar lies over code or text, all of a cell's code takes a
// tap, nothing moves as a cell is chosen, and each button of its toolbar is in reach.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-notebook-phone.mjs   (SHOTS=<folder>: pictures)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { rig, sleep } from "./projects-kit.mjs";

await rig("agents-notebook-phone", async (K) => {
  const { ok, P, H1 } = K, js = JSON.stringify, home = dirname(process.env.STUB_LOG);
  const nb = (cells) => JSON.stringify({ cells: cells.map(([id, source, type = "code"]) => ({ cell_type: type, id, metadata: {}, source, ...(type === "code" ? { outputs: [], execution_count: null } : {}) })), metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 });
  const sums = K.chat(H1, "Partial sums");
  H1.chats.send(sums, { id: "u1", text: "hello" });
  await K.pair(H1); await K.pair(K.H2); await K.open(); await K.press(K.row(sums)); await P.until(`!!document.querySelector("#log .turn")`, 20_000);
  const PLACE = `machine:${K.idOf(H1)}`;
  const row = (path) => `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.dataset.place === ${js(PLACE)} && r.dataset.path === ${js(path)} && !r.classList.contains("ft-place"))`;
  const open = async (path) => { await P.until(`!!${row(path)}`, 15_000); await P.ev(`(${row(path)}.scrollIntoView({ block: "center" }), ${row(path)}.click(), true)`); };
  const cell = (id) => `[...document.querySelectorAll("#artifacts .pane-host:not([hidden]) .cell")].find((e) => e.cell?.id === ${js(id)})`;
  const LONG = "print(a**2 + a**3 + a**4 + 1234567)";
  writeFileSync(join(home, "phone.ipynb"), nb([["one", "a = 7"], ["two", LONG], ["text", "Words, and more words than one line has room for", "markdown"], ["three", LONG]]));
  await open("/phone.ipynb"); await P.until(`!!${cell("three")}?.querySelector(".mark-cell")`, 20_000);
  await P.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  const tap = async ([x, y]) => { await P.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await P.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(250); };
  for (const [width, height] of [[360, 780], [390, 780], [780, 360]]) for (const font of ["", "DejaVu Sans"]) {
    await K.size(width, height, true);
    await P.ev(`((document.querySelector("#wide-font") ?? document.head.appendChild(Object.assign(document.createElement("style"), { id: "wide-font" }))).textContent = ${js(font ? `* { font-family: "${font}" !important; }` : "")}, true)`);
    await sleep(300);
    const wrong = [];
    for (const id of ["one", "two", "three"]) {
      // (a tap on the code's first letter chooses the cell; then along its first line, letter by letter)
      const line = () => P.ev(`(() => { const t = ${cell(id)}.querySelector(".ed textarea"), r = t.getBoundingClientRect(); return { x: r.left + 13, right: r.right, y: r.top + 17, top: r.top }; })()`);
      await P.ev(`(document.activeElement?.blur(), ${cell(id)}.scrollIntoView({ block: "center" }), true)`); await sleep(100);
      const was = await line(); await tap([was.x, was.y]); const is = await line();
      if (Math.abs(is.y - was.y) > 0.5) wrong.push([id, "moved", was.y, is.y]);
      const got = await P.ev(`(() => {
        const c = ${cell(id)}, h = c.querySelector(".head"), b = h.getBoundingClientRect(), out = [];
        if (!c.classList.contains("active") || getComputedStyle(h).visibility !== "visible") out.push("its toolbar isn't shown");
        for (const e of document.querySelectorAll("#artifacts .pane-host:not([hidden]) .cell :is(.ed, .mdout)")) { const r = e.getBoundingClientRect(); if (r.height && r.left < b.right && b.left < r.right && r.top < b.bottom - 0.5 && b.top < r.bottom - 0.5) out.push(["over", e.innerText.slice(0, 20), b.bottom - r.top]); }
        for (let x = ${is.x}; x < ${is.right} - 4; x += 8) for (const y of [${is.top} + 3, ${is.y}]) { const e = document.elementFromPoint(x, y); if (e !== c.querySelector("textarea")) { out.push(["at", x, y, e?.title || e?.tagName]); break; } }
        for (const e of h.querySelectorAll("button, select")) { const r = e.getBoundingClientRect(); if (!r.width || r.left < 0 || r.right > innerWidth || !e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) out.push(["out of reach", e.title]); }
        return out;
      })()`);
      if (got.length) wrong.push([id, ...got.slice(0, 4)]);
    }
    const two = await P.ev(`(() => { ${cell("two")}.scrollIntoView({ block: "center" }); const r = ${cell("two")}.querySelector("textarea").getBoundingClientRect(); return [r.left, r.top]; })()`);
    for (const x of [161, 210]) { await P.ev(`(document.activeElement?.blur(), true)`); await tap([x, two[1] + 17]); const at = await P.ev(`(() => { const t = ${cell("two")}.querySelector("textarea"); return document.activeElement === t ? t.selectionStart : document.activeElement?.title ?? "nothing"; })()`); if (!(at > 4)) wrong.push(["tapped at", x, at]); }
    await K.shot(`phone-${width}${font ? "-dejavu" : ""}`);
    ok(!wrong.length && (await P.ev(`matchMedia("(pointer: coarse)").matches`)), `on a phone${width > height ? " on its side" : ""}, ${width} wide${font ? `, in ${font}` : ""}: all of a cell's code is in sight and takes a tap beside its toolbar, whose buttons are all in reach`, wrong);
  }
  if (process.env.SHOTS) for (const [w, h] of [[667, 375], [844, 390]]) { await K.size(w, h, true); await sleep(300); await K.shot(`phone-${w}`); }

  // ---- narrow: Run stale, Auto and the language are in ⋯, and work there; wide: in the bar
  for (const [width, font] of [[320, ""], [320, "DejaVu Sans"], [390, ""], [390, "DejaVu Sans"], [1280, ""]]) {
    await K.size(width, width < 500 ? 640 : 800, width < 500);
    await P.ev(`(document.querySelector("#wide-font").textContent = ${js(font ? `* { font-family: "${font}" !important; }` : "")}, document.activeElement?.blur(), true)`); await sleep(400);
    const PANE = `document.querySelector("#artifacts .pane-host:not([hidden])")`, MORE = `[...document.querySelectorAll('[data-nb="moremenu"]')].at(-1)`;
    const bar = await P.ev(`(() => { const l = [...${PANE}.querySelector(".hnb-bar").children].filter((e) => e.offsetWidth && !e.classList.contains("sp")); return { rows: new Set(l.map((e) => Math.round((e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2) / 12))).size, in: l.map((e) => e.dataset.nb ?? "search").join() }; })()`);
    await K.shot(`bar-${width}${font ? "-dejavu" : ""}`);
    if (width > 500) { ok(bar.in === "runall,add,runstale,autorun,search,mode,filebtn,morebtn" || bar.in === "runall,runstale,autorun,search,mode,filebtn,morebtn", `${width} wide: Run stale, Auto and the language are in the bar`, bar); continue; }
    await P.ev(`(${PANE}.querySelector('[data-nb="morebtn"]').click(), true)`); await sleep(150);
    const menu = await P.ev(`(() => { const m = ${MORE}, r = m.getBoundingClientRect(); return { open: !m.hidden, fits: r.left >= 0 && r.right <= innerWidth, has: [...m.querySelectorAll('.sbnb-narrow [data-nb]')].filter((e) => { const b = e.getBoundingClientRect(); return b.width && b.right <= r.right; }).map((e) => e.dataset.nb).join() }; })()`);
    await K.shot(`bar-${width}${font ? "-dejavu" : ""}-menu`);
    await P.ev(`(${PANE}.querySelector('[data-nb="morebtn"]').click(), true)`);
    ok(!/runstale|autorun|mode/.test(bar.in) && bar.rows === 1 && menu.open && menu.fits && menu.has === "runstale,autorun,mode", `${width} wide${font ? `, in ${font}` : ""}: Run stale, Auto and the language are in ⋯, and the bar has one row`, { bar, menu });
  }

  // ---- Auto and the language in ⋯, by the keyboard: they choose, and keep the notebook's tab, as in the bar
  {
    await P.ev(`(document.querySelector("#wide-font").textContent = "", window.confirm = () => true, true)`);
    const key = async (k, code, modifiers = 0) => { for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: code, modifiers }); await sleep(100); };
    const BTN = `document.querySelector('#artifacts .pane-host:not([hidden]) [data-nb="morebtn"]')`, MORE = `[...document.querySelectorAll('[data-nb="moremenu"]')].find((m) => !m.hidden)`;
    const tabs = () => P.ev(`[...document.querySelectorAll("#artifacts [data-tab]")].map((b) => b.dataset.tab.split("/").pop()).join()`);
    for (const n of ["used-autorun", "used-mode", "looked-at", "last"]) writeFileSync(join(home, `${n}.ipynb`), nb([[`c-${n}`, "a = 7"]]));
    const show = async (n) => { await K.size(1280, 800, false); await open(`/${n}.ipynb`); await P.until(`!!${cell(`c-${n}`)}`, 20_000); await sleep(500); await K.size(390, 780, false); await sleep(400); };
    for (const which of ["autorun", "mode"]) {
      const NAME = `used-${which}`, sel = `${MORE}?.querySelector('[data-nb="${which}"]')`;
      await show(NAME); await P.ev(`(${BTN}.click(), true)`); await sleep(150); await P.ev(`(${sel}.focus(), true)`);
      const was = await P.ev(`${sel}.selectedIndex`); await key("ArrowDown", 40);
      const is = await P.ev(`[${sel}?.selectedIndex, document.activeElement === ${sel}, ${sel}?.value]`);
      await key("Tab", 9); const next = await P.ev(`[document.activeElement !== ${sel}, !!${MORE}?.contains(document.activeElement)].join()`);
      await (which === "mode" ? key("ArrowUp", 38) : key("Tab", 9, 8)); const back = await P.ev(`document.activeElement === ${sel}`);
      await key("Escape", 27); const shut = await P.ev(`!${MORE} && document.activeElement === ${BTN}`);
      ok(is[0] === was + 1 && is[1] && next === "true,true" && back && shut, `${which === "mode" ? "the language" : "Auto"} in ⋯: the arrow keys choose in it, Tab goes on in the menu, Escape shuts it`, { was, is, next, back, shut });
      if (which === "mode") {
        // (what it says is what the notebook is in, and its file)
        let file = ""; for (let i = 0; i < 100 && !/sage/i.test(file); i++) { await sleep(100); file = JSON.stringify(JSON.parse(readFileSync(join(home, `${NAME}.ipynb`), "utf8")).metadata); }
        ok(is[2] === "sage" && /sage/i.test(file), "the language chosen there is the notebook's, in its file too", { is, file });
      }
    }
    await show("looked-at"); await P.ev(`(${BTN}.click(), true)`); await sleep(100); await key("Escape", 27); await show("last");
    const all = await tabs();
    ok(["used-autorun.ipynb", "used-mode.ipynb", "last.ipynb"].every((n) => all.includes(n)) && !all.includes("looked-at"), "Auto or the language changed in ⋯: the notebook's tab stays as another opens; one only looked at gives its tab to the next", all);
    await K.size(1280, 800, false); await open("/phone.ipynb"); await P.until(`!!${cell("three")}`, 20_000);
  }

  // ---- ⋯ open as the pane becomes wide or narrow: shut, with the keyboard on its button
  {
    await P.ev(`(document.querySelector("#wide-font").textContent = "", true)`);
    const BTN = `document.querySelector('#artifacts .pane-host:not([hidden]) [data-nb="morebtn"]')`, got = [];
    for (const [from, to] of [[390, 844], [844, 390]]) {
      await K.size(from, 700, false); await sleep(300); await P.ev(`(${BTN}.click(), true)`); await sleep(100);
      const open = await P.ev(`${BTN}.getAttribute("aria-expanded")`); await K.size(to, 700, false); await sleep(300);
      got.push(open, await P.ev(`${BTN}.getAttribute("aria-expanded")`), await P.ev(`document.activeElement === ${BTN}`));
    }
    ok(got.join() === "true,false,true,true,false,true", "⋯ open as its pane becomes wide, or narrow: it's shut, with the keyboard on its button", got);
  }

  // ---- not reactive: no Auto, and no words for it in ⋯
  {
    await K.size(390, 780, false); await sleep(300);
    const ROWS = `[...[...document.querySelectorAll('[data-nb="moremenu"]')].find((m) => !m.hidden).querySelectorAll(".sbnb-row")].filter((e) => e.getClientRects().length).map((e) => e.querySelector("span").textContent).join()`, BTN = `document.querySelector('#artifacts .pane-host:not([hidden]) [data-nb="morebtn"]')`, AUTO = `[...document.querySelectorAll('[data-nb="autorun"]')].find((e) => [...document.querySelectorAll('[data-nb="moremenu"]')].find((m) => !m.hidden)?.contains(e))`;
    await P.ev(`(${BTN}.click(), true)`); await sleep(150); const on = await P.ev(ROWS);
    await P.ev(`(${AUTO}.hidden = true)`); const off = await P.ev(ROWS); await P.ev(`(${AUTO}.hidden = false, ${BTN}.click(), true)`);
    ok(on === "Reruns,Language" && off === "Language", "Auto not there, as in a notebook that isn't reactive: its row in ⋯ isn't either", { on, off });
  }

  // ---- its computer away and back: the notebook can only be read meanwhile, and its cells stay where they are
  await K.size(390, 780, true); await P.ev(`(document.activeElement?.blur(), true)`); await sleep(300);
  const NB = `document.querySelector("#artifacts .pane-host:not([hidden]) .sbnb")`, only = (is) => K.seen(`${NB}?.classList.contains("readonly") === ${is}`, 30_000);
  const at = () => P.ev(`(() => { const l = [...${NB}.querySelectorAll(".cell :is(.ed, .mdout)")].filter((e) => e.getBoundingClientRect().height).map((e) => e.getBoundingClientRect().top - ${NB}.querySelector(".cells").getBoundingClientRect().top); return l.map((y) => Math.round(y * 10) / 10); })()`);
  const port = H1.transport.loopbackPort, before = await at();
  await K.stop(H1); const away = await only(true); await sleep(300); const gone = await at(); await K.shot("phone-away");
  const again = K.start("lite", port), back = await only(false); await sleep(300); const after = await at();
  ok(away && back && before.length === 4 && [gone, after].every((l) => l.join() === before.join()), "its computer away and back: no cell moves", { away, back, before, gone, after });
  await again.stop();
});
