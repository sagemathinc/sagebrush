// ci: web-runner order=494 runner=bun chrome
// Something typed in a file of this browser's, the file deleted in Files at once, and that undone by the notice's Undo, at
// once or later: what was typed is in the file, nothing is asked, and its editor goes on: what's typed next is saved too.
// And a folder deleted with a file open in it whose saving never ends: every editor can be typed in again.
// In headless Chrome on the built pages, for a notebook, Markdown, code and plain text.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/page/test-deleted-back.mjs
import { check } from "../../host/test/kit.mjs";
import { sleep, go, J, B, W, PANE, FIELD, EDIT, A, read, write, until, seen, row, open, end } from "./typed-back-kit.mjs";

const { ok, done } = check("deleted-back"), only = process.env.ONLY;
const text = (f) => (/ipynb$/.test(f) ? A.ev(`${W}.read(${J(f)}).then((r) => r.content.cells[0].code, (e) => "ERR " + e.message)`) : read(f));
try {
  for (const ext of [".ipynb", ".md", ".py", ".txt"]) for (const how of ["Undo at once", "Undo, later"]) {
    if (only && !ext.includes(only)) continue;
    const f = `/${how === "Undo at once" ? "z" : "u"}${ext}`, nb = ext === ".ipynb", P = await B.tab();
    if (nb) await A.ev(`${W}.create(${J(f)}, { content: { name: "n", mode: "python", cells: [{ id: "c1", code: "a" }] } }).then(() => 1)`); else await write(f, "a");
    const field = nb ? `(${PANE})?.querySelector(".nb-root .cell textarea")` : FIELD(false);
    const type = async (t) => {
      if (!nb && !(await P.ev(`!!(${field})`)) && (await seen(P, `!!(${EDIT(false)})`, 5000))) await P.ev(`(${EDIT(false)}.click(), 1)`);
      // (a notebook just opened may draw its cells once more)
      for (let i = 0, on = 0; i < 80 && on < 5; i++) { on = await P.ev(`(() => { const e = ${field}; if (!e || e.readOnly) return false; const was = document.activeElement === e; e.focus(); return was; })()`) ? on + 1 : 0; await sleep(100); }
      await P.ev(`(() => { const e = ${field}; if (!e) return 0; if (e.setSelectionRange) e.setSelectionRange(e.value.length, e.value.length); else { const s = getSelection(); s.selectAllChildren(e); s.collapseToEnd(); } return 1; })()`);
      await P.send("Input.insertText", { text: t });
    };
    const key = async (k, vk) => { for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: vk }); };
    await open(P, f, false); await P.send("Page.bringToFront"); await type("mine");
    await P.ev(`(${row(f)}.focus(), 1)`); await key("Delete", 46);
    const went = await seen(P, `/Trash/.test(document.querySelector("#toast:not([hidden])")?.textContent ?? "")`);
    if (how !== "Undo at once") { await until(async () => /^ERR/.test(await text(f))); await sleep(1500); }
    await P.ev(`(document.querySelector("#toast .toast-act").click(), 1)`);
    const back = await until(async () => /mine/.test(await text(f))), first = await text(f);
    await sleep(2500);
    const asks = await P.ev(`/changed elsewhere|deleted or moved|went to Trash|Not saved/.test(document.querySelector("#artifacts").innerText)`);
    await type("more");
    const on = await until(async () => /mine/.test(await text(f)) && /more/.test(await text(f)));
    ok(went && back && !asks && on, `a ${ext} typed in, deleted at once, and back by ${how}: what was typed is in it, nothing is asked, and what's typed next is saved`, { went, first, asks, now: await text(f), shown: (await P.ev(`document.querySelector("#artifacts").innerText`)).slice(0, 200) });
    await P.send("Page.close").catch(() => {});
  }
  // ---- a folder with two files open and typed in, where one's saving never ends: deleted all the same, both editors free
  if (!only || only === "folder") {
    const P = await B.tab();
    await A.ev(`${W}.mkdir("/d").then(() => 1)`); for (const f of ["/d/a.txt", "/d/b.txt"]) await write(f, "a");
    await go(P, "/agents/?ui=next&home", `!!window.__pageFiles?.w`);
    await P.send("Page.bringToFront");
    await P.until(`!!${row("/d")}`, 15_000); await P.ev(`(${row("/d")}.click(), 1)`);
    // (each write of b.txt waits for letIt())
    await P.ev(`(() => { const w = ${W}, was = w.write; const wait = new Promise((r) => (window.letIt = r)); w.write = async function (p, ...x) { if (p === "/d/b.txt") await wait; return was.call(this, p, ...x); }; return 1; })()`);
    const type = async (t) => { const f = FIELD(false); await P.until(`!!(${f})`, 15_000); await P.ev(`(() => { const e = ${f}; e.focus(); e.setSelectionRange?.(e.value.length, e.value.length); return 1; })()`); await P.send("Input.insertText", { text: t }); };
    for (const f of ["/d/a.txt", "/d/b.txt"]) {
      await P.until(`!!${row(f)}`, 15_000); await P.ev(`(${row(f)}.click(), 1)`);
      await P.until(`(${PANE})?.textContent.includes(${J(f.slice(3))})`, 15_000);
      if (!(await P.ev(`!!(${FIELD(false)})`)) && (await seen(P, `!!(${EDIT(false)})`, 5000))) await P.ev(`(${EDIT(false)}.click(), 1)`);
      await type("mine");
      if (f === "/d/a.txt") await until(async () => /mine/.test(await read(f)));
    }
    const inert = `[...document.querySelectorAll("#artifacts .pane-host")].filter((h) => h.closest("[inert]")).length`;
    await P.ev(`(${row("/d")}.focus(), 1)`); for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 });
    const held = await seen(P, `${inert} === 2`, 2000), went = await seen(P, `/Trash/.test(document.querySelector("#toast:not([hidden])")?.textContent ?? "")`, 10_000) && await until(async () => /^ERR/.test(await read("/d/a.txt")), 6000);
    ok(held && went, "a folder with two files open, one of which never ends its saving: both can't be typed in for the moment, and it goes to the Trash", { held, went });
    await P.ev(`(document.querySelector("#toast .toast-act").click(), 1)`);
    const back = await until(async () => /mine/.test(await read("/d/a.txt"))), free = await seen(P, `${inert} === 0`, 3000);
    ok(back && free, "...Undo: it's back, and both can be typed in, though that one still saves", { back, inert: await P.ev(inert) });
    await P.ev(`(letIt(), 1)`); await type("more");
    ok(await until(async () => /mine/.test(await read("/d/b.txt")) && /more/.test(await read("/d/b.txt"))) && (await P.ev(inert)) === 0, "...and once that one saves, what was typed in it is in its file", { b: await read("/d/b.txt"), said: (await P.ev(`document.querySelector("#artifacts").innerText`)).slice(0, 200) });
    await P.send("Page.close").catch(() => {});
  }
  // ---- an Undo that is refused: the notebook, which let go of its file, stays as it is, with what's in it
  if (!only || only === "refused") {
    const P = await B.tab(), f = "/r.ipynb";
    await A.ev(`${W}.create(${J(f)}, { content: { name: "n", mode: "python", cells: [{ id: "c1", code: "mine" }] } }).then(() => 1)`);
    await open(P, f, false); await P.send("Page.bringToFront");
    const cell = `(${PANE})?.querySelector(".nb-root .cell textarea")?.value`;
    await P.until(`${cell} === "mine"`, 15_000);
    await P.ev(`(() => { ${W}.restore = () => Promise.reject(new Error("no room for it")); window.wasHost = ${PANE}; return 1; })()`);
    await P.ev(`(${row(f)}.focus(), 1)`); for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 });
    await seen(P, `/Trash/.test(document.querySelector("#toast:not([hidden])")?.textContent ?? "")`);
    const let_ = await seen(P, `/moved or removed|went to Trash/.test(document.querySelector("#artifacts .pane-bar:not([hidden])")?.textContent ?? "")`);
    await P.ev(`(document.querySelector("#toast .toast-act").click(), 1)`);
    const said = await seen(P, `/Not put back: no room for it/.test(document.querySelector("#toast")?.textContent ?? "")`);
    await sleep(2500);
    const now = await P.ev(`({ same: window.wasHost === ${PANE}, text: ${cell} })`);
    ok(let_ && said && now.same && now.text === "mine", "an Undo that is refused: said, and the notebook stays as it was, with what's in it", { let_, said, now });
    await P.send("Page.close").catch(() => {});
  }
} finally { await end(); }
done();
