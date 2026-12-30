// ci: web-runner order=488 chrome
// A notebook's and a board's page whose file is deleted while it is open, by another tab of the browser (web/page/deleted-here.ts,
// Workspace.takeOut): said, with Restore; it stays in Trash, with what is written in it, till the person takes it out: the same
// document under its old name, or beside what has that name now, and alone out of a folder deleted with it. Trash emptied: said,
// and "Keep it" makes it a file again, as it is shown, a change on its way included; another tab's older one isn't put over it.
//
//   node web/page/test-deleted-here.mjs
import { devtoolsPort, launchChrome } from "../test-port.mjs";

const base = process.env.SB_URL ?? "http://127.0.0.1:8765/", J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { profile, close } = launchChrome("sb-deleted-here-", ["--headless", "--no-sandbox", "--remote-debugging-port=0", "--window-size=1280,860", "about:blank"]);
const port = await devtoolsPort(profile);
let checks = 0, failed = 0;
const ok = (id, v, what, detail) => { checks++; if (!v) failed++; console.log(`${v ? "ok   " : "FAIL "}${id}: ${what}${v ? "" : "  " + J(detail)?.slice(0, 600)}`); };
const errors = [];
async function tab() {
  const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json(), ws = new WebSocket(t.webSocketDebuggerUrl), waiting = new Map();
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(J({ id, method, params })); });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { waiting.get(m.id)?.(m.result ?? m.error); waiting.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") errors.push(String(m.params.exceptionDetails?.exception?.description).slice(0, 300));
    if (m.method === "Page.javascriptDialogOpening") void send("Page.handleJavaScriptDialog", { accept: true });
  };
  await send("Page.enable"); await send("Runtime.enable"); await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 400)); return r?.result?.value; };
  const seen = async (js, ms = 10_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await ev(js).catch(() => false)) return true; return false; };
  const until = async (js, ms = 40_000) => { if (!(await seen(js, ms))) throw new Error(`never: ${js}`); };
  const type = async (s) => { for (const k of s) { await send("Input.dispatchKeyEvent", { type: "keyDown", text: k, key: k, unmodifiedText: k }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: k }); } };
  const go = async (path) => { await send("Page.navigate", { url: new URL(path, base).href }); };
  return { send, ev, seen, until, type, go };
}
const W = "window.__pageFiles.w", BAR = `document.querySelector("#sb-deleted")`;
const press = (P) => P.ev(`(${BAR}.querySelector("button").click(), true)`);
try {
  // (the other tab: whose workspace is looked at and changed)
  const O = await tab(), P = await tab();
  await O.go("/agents/?ui=next&chat&setup=0");
  await O.until(`!!${W}`);
  const make = (p, kind, text) => O.ev(`${W}.create(${J(p)}, { content: ${J(kind === "nb" ? { mode: "python", cells: [{ id: "c1", type: "code", code: text }] } : { title: "B", nodes: [{ id: "n1", x: 40, y: 40, w: 300, h: 80, text }] })} }).then((e) => e.ref)`);
  /** where the document is, and its text */
  const at = (kind, ref) => O.ev(`${W}.pathOf(${J(kind)}, ${J(ref)}).then((p) => p ?? null)`);
  const text = (p) => O.ev(`${W}.read(${J(p)}).then((r) => (r.content.cells ?? r.content.nodes ?? r.content.pages[0].nodes).map((c) => c.code ?? c.text).join("|"), (e) => "none: " + e.message)`);
  const settled = async (f, want, ms = 10_000) => { let v; for (const end = Date.now() + ms; J(v = await f()) !== J(want) && Date.now() < end; ) await sleep(50); return v; };
  const nb = async (ref) => { await P.go("/?nb=" + encodeURIComponent(ref)); await P.until(`document.querySelectorAll("#cells .cell textarea").length >= 1 && window.sagebrush?.notebook?.store?.id === ${J(ref)}`); await sleep(500); };
  const caret = () => P.ev(`(() => { const t = document.querySelector("#cells .cell textarea"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`);

  // ---- a notebook
  let ref = await make("/one.ipynb", "nb", "a = 1");
  await nb(ref);
  await O.ev(`${W}.remove("/one.ipynb").then(() => true)`);
  ok("DH-said", await P.seen(`/it's in Trash/.test(${BAR}?.innerText)`), "a notebook deleted in another tab: its page says so");
  await sleep(800);
  ok("DH-stays", (await at("notebook", ref)) === "/Trash/one.ipynb", "…and only shown, it stays in Trash", await at("notebook", ref));
  await press(P);
  ok("DH-restore", (await settled(() => at("notebook", ref), "/one.ipynb")) === "/one.ipynb" && await P.seen(`!${BAR}`), "Restore puts it back where it was", await at("notebook", ref));

  const SAVED = `[...document.querySelectorAll("body *")].some((x) => !x.children.length && x.checkVisibility() && x.textContent.trim() === "saved in this browser")`;
  await O.ev(`${W}.remove("/one.ipynb").then(() => true)`);
  await P.until(`!!${BAR}`);
  await caret(); await P.type(" + 22");
  ok("DH-typed", (await settled(() => text("/Trash/one.ipynb"), "a = 1 + 22")) === "a = 1 + 22" && await P.ev(`/it's in Trash, and gone once Trash is emptied/.test(${BAR}?.innerText)`), "written in after that: kept in Trash with the file, and the page still says so", [await at("notebook", ref), await P.ev(`${BAR}?.innerText`)]);
  // (typed, and restored before that is saved; and its name another's meanwhile)
  await make("/one.ipynb", "nb", "another = 1");
  await P.type("3");
  await press(P);
  ok("DH-name", (await settled(() => at("notebook", ref), "/one (2).ipynb")) === "/one (2).ipynb" && (await settled(() => text("/one (2).ipynb"), "a = 1 + 223")) === "a = 1 + 223" && (await text("/one.ipynb")) === "another = 1", "Restore, another having its name now: beside that, with what was typed just before", [await at("notebook", ref), await text("/one (2).ipynb")]);

  // (in a folder deleted with it)
  await O.ev(`${W}.mkdir("/dir/sub").then(() => true)`);
  ref = await make("/dir/sub/in.ipynb", "nb", "b = 1"); const other = await make("/dir/other.ipynb", "nb", "c = 1");
  await nb(ref);
  await O.ev(`${W}.remove("/dir").then(() => true)`);
  ok("DH-folder-said", await P.seen(`!!${BAR}`), "the folder it is in deleted: said too");
  await press(P);
  ok("DH-folder", (await settled(() => at("notebook", ref), "/dir/sub/in.ipynb")) === "/dir/sub/in.ipynb" && (await at("notebook", other)) === "/Trash/dir/other.ipynb" && await P.seen(`!${BAR}`), "Restore: it alone is back in a folder of that name, the rest stays in Trash", [await at("notebook", ref), await at("notebook", other)]);

  // (nothing takes it out but the person: a result doesn't, nor what is typed after Trash was emptied)
  await caret(); await P.type("1; print(41 + 1)");
  const code = await settled(() => text("/dir/sub/in.ipynb"), "b = 11; print(41 + 1)");
  if (code !== "b = 11; print(41 + 1)") throw new Error("the cell has " + code);
  await O.ev(`${W}.remove("/dir/sub/in.ipynb").then(() => true)`);
  await P.until(`!!${BAR}`);
  const result = async () => { await P.ev(`(document.querySelector("#cells .cell .runb").click(), true)`); await sleep(300); await P.until(`!document.querySelector("#cells .cell.running, #cells .cell.queued") && /\\b42\\b/.test(document.querySelector("#cells").innerText)`, 90_000); await sleep(1500); };
  await result();
  ok("DH-run", /^\/Trash\//.test(await at("notebook", ref)) && await P.ev(`/it's in Trash/.test(${BAR}?.innerText)`), "a result alone: it stays in Trash, and that is said", await at("notebook", ref));
  await O.ev(`${W}.emptyTrash().then(() => true)`);
  ok("DH-emptied", await P.seen(`/deleted for good/.test(${BAR}?.innerText) && !(${SAVED})`), "Trash emptied: said, and nowhere that it is saved", await P.ev(`${BAR}?.innerText`));
  await result();
  const stored = (id) => O.ev(`${W}.mainTx("notebooks", "readonly", (st) => st.get(${J(id)})).then((r) => !!r)`);
  ok("DH-emptied-result", (await at("notebook", ref)) === null && !(await stored(ref)) && await P.ev(`/isn't kept anywhere/.test(${BAR}?.innerText) && !(${SAVED})`), "a result after that: still said, nowhere that it is saved, and nothing of it is stored", [await at("notebook", ref), await stored(ref), await P.ev(`${BAR}?.innerText`)]);
  // (typed, Keep it before that is saved, and typed on at once: each letter once)
  await caret(); await P.type("# x");
  await press(P); await P.type("y");
  await P.until(`!${BAR}`); await P.type("z");
  const kept = await settled(async () => !!(await at("notebook", ref)), true) && await at("notebook", ref), want = code + "# xyz";
  ok("DH-keep", kept && !/^\/Trash/.test(kept) && (await settled(() => text(kept), want)) === want && await P.seen(`!${BAR} && (${SAVED})`), "Keep it: a file again, as shown, and said to be saved", [kept, kept && await text(kept), await P.ev(`document.querySelector("#saved").textContent`)]);
  await sleep(1500);
  await caret(); await P.type("2");
  ok("DH-goes-on", (await settled(() => text(kept), want + "2")) === want + "2" && (await P.ev(`document.querySelectorAll("#cells .cell").length`)) === 1, "…and what is written then is saved in it, in its one cell", await text(kept));
  // (typed after that without a button: a file again by its first save, as a board is)
  await O.ev(`${W}.remove(${J(kept)}).then(() => ${W}.emptyTrash()).then(() => true)`);
  await P.until(`/deleted for good/.test(${BAR}?.innerText)`);
  await caret(); await P.type("3");
  const again = await settled(async () => !!(await at("notebook", ref)), true) && await at("notebook", ref);
  ok("DH-emptied-typed", again && !/^\/Trash/.test(again) && (await settled(() => text(again), want + "23")) === want + "23" && await P.seen(`!${BAR} && (${SAVED})`), "written in after it was deleted for good: a file again with all of it, and said", [again, again && await text(again), await P.ev(`${BAR}?.innerText`)]);

  // (open in two tabs: kept again in one and written in there; then the other, which has the older one, writes too)
  {
    const two = await make("/two.ipynb", "nb", "x=1"), Q = await tab();
    const end = (T, s) => T.ev(`(() => { const t = document.querySelector("#cells .cell textarea"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`).then(() => T.type(s));
    for (const T of [Q, P]) { await T.go("/?nb=" + encodeURIComponent(two)); await T.until(`document.querySelectorAll("#cells .cell textarea").length >= 1 && window.sagebrush?.notebook?.store?.id === ${J(two)}`); }
    await sleep(500);
    await O.ev(`${W}.remove("/two.ipynb").then(() => ${W}.emptyTrash()).then(() => true)`);
    await P.until(`/deleted for good/.test(${BAR}?.innerText)`);
    await press(P);
    await settled(() => at("notebook", two).then((p) => !!p), true);
    await end(P, "23");
    const p = await at("notebook", two);
    await settled(() => text(p), "x=123");
    ok("DH-two-said", await Q.seen(`!${BAR}`), "kept again in one of two tabs: the other no longer says that it is gone");
    await end(Q, "99");
    await sleep(3000);
    const all = await O.ev(`(async () => { const r = []; for (const e of await ${W}.list("/", { recursive: true })) if (e.kind === "notebook") r.push(((await ${W}.read(e.path)).content.cells ?? []).map((c) => c.code).join("|")); return r; })()`);
    ok("DH-two", all.some((c) => /^x=1(2399|9923)$/.test(c)) || (all.some((c) => c.split("|").includes("x=123")) && all.some((c) => c.split("|").includes("x=199"))), "…and what each of them writes then is there", all);
  }

  // (one made in this page: its file came after the page was open)
  {
    await P.go("/?new"); await P.until(`document.querySelectorAll("#cells .cell textarea").length >= 1`); await sleep(500);
    const id = () => P.ev(`window.sagebrush?.notebook?.store?.id ?? null`), before = await id();
    await P.ev(`(document.querySelector('[data-f="new"]').click(), true)`); await P.until(`window.sagebrush?.notebook?.store?.id !== ${J(before)} && document.querySelectorAll("#cells .cell textarea").length >= 1`); await sleep(500);
    await caret(); await P.type("x=42");
    const mine = await id(), p = await settled(async () => !!(await at("notebook", mine)), true) && await at("notebook", mine);
    await settled(() => text(p), "x=42");
    await O.ev(`${W}.remove(${J(p)}).then(() => ${W}.emptyTrash()).then(() => true)`);
    ok("DH-new", p && mine !== before && await P.seen(`/deleted for good/.test(${BAR}?.innerText) && !(${SAVED})`), "a new notebook deleted for good: said too", [before, mine, p, await P.ev(`${BAR}?.innerText`)]);
  }

  // ---- a board
  ref = await make("/b.board.json", "board", "one");
  const open = async () => { await P.go("/board/?doc=local:" + ref); await P.until(`window.sagebrush?.board?.snapshot?.().items?.length === 1`); await sleep(800); };
  const write = (s) => P.ev(`(() => { const d = window.sagebrush.board.snapshot().doc; return true; })()`).then(async () => {
    await P.ev(`(window.sagebrush.board.editing(true), window.board.setCamera({ x: -120, y: -120, z: 1 }), window.board.render(), 1)`); await sleep(300);
    const q = await P.ev(`(() => { const r = window.board.clientRect("n1"); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    for (const n of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x: q[0], y: q[1], button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: n });
    await P.until(`!!document.querySelector(".board-editing")`); await sleep(300);
    for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "End", code: "End", windowsVirtualKeyCode: 35, modifiers: 2 });
    await P.type(s);
  });
  await open();
  await O.ev(`${W}.remove("/b.board.json").then(() => true)`);
  ok("DH-board-said", await P.seen(`/This board was deleted: it's in Trash/.test(${BAR}?.innerText)`), "a board deleted in another tab: said");
  await write(" two");
  const leave = async () => { for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x: 700, y: 560, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 }); };
  await leave();
  await sleep(800);
  ok("DH-board-typed", (await text("/Trash/b.board.json")) === "one" && await P.ev(`/What you change here is saved once it's restored/.test(${BAR}?.innerText)`), "written in: a board in Trash takes nothing, and that is said", [await at("board", ref), await text("/Trash/b.board.json"), await P.ev(`${BAR}?.innerText`)]);
  await press(P);
  ok("DH-board-restore", (await settled(() => text("/b.board.json"), "one two")) === "one two" && await P.seen(`!${BAR}`), "Restore: back, and what was written is saved in it", [await at("board", ref), await text("/b.board.json")]);
  // (restored elsewhere: so too)
  await O.ev(`${W}.remove("/b.board.json").then(() => true)`);
  await P.until(`!!${BAR}`);
  await write("!"); await leave(); await sleep(500);
  await O.ev(`${W}.restore("/Trash/b.board.json").then(() => true)`);
  ok("DH-board-restored", (await settled(() => text("/b.board.json"), "one two!")) === "one two!" && await P.seen(`!${BAR}`), "restored in another tab: so too", await text("/b.board.json"));
  // (kept again with a change on its way: that one, not the board before it)
  await O.ev(`${W}.remove("/b.board.json").then(() => ${W}.emptyTrash()).then(() => true)`);
  ok("DH-board-emptied", await P.seen(`/deleted for good/.test(${BAR}?.innerText)`), "deleted for good: said", await P.ev(`${BAR}?.innerText`));
  await write(" three");
  await O.ev(`(window.__held = ${W}.locked(() => new Promise((r) => { window.__go = r; })), true)`);
  await sleep(200);
  await leave(); await press(P); await sleep(700);
  await O.ev(`(window.__go(), true)`);
  const bat = await settled(async () => !!(await at("board", ref)), true) && await at("board", ref);
  await sleep(1000);
  ok("DH-board-keep", bat && (await settled(() => text(bat), "one two! three")) === "one two! three" && await P.seen(`!${BAR}`), "Keep it, pressed as the note just left is still being saved: a file again, with that", [bat, bat && await text(bat)]);
  // (changed after it was deleted for good: a board kept nowhere is made one again by its first save, and nothing says otherwise)
  await O.ev(`${W}.remove(${J(bat)}).then(() => ${W}.emptyTrash()).then(() => true)`);
  await P.until(`/deleted for good/.test(${BAR}?.innerText)`);
  await write(" four"); await leave();
  const bat2 = await settled(async () => !!(await at("board", ref)), true) && await at("board", ref);
  ok("DH-board-again", bat2 && (await settled(() => text(bat2), "one two! three four")) === "one two! three four" && await P.seen(`!${BAR}`), "written in after that: a file again, and no longer said to be gone", [bat2, bat2 && await text(bat2), await P.ev(`${BAR}?.innerText`)]);
  // ---- its contents removed once more in the moment it is kept (by sync, say): stored again, so its file has them
  {
    const id = await make("/m.ipynb", "nb", "m=1");
    await nb(id);
    await O.ev(`${W}.remove("/m.ipynb").then(() => ${W}.emptyTrash()).then(() => true)`);
    await P.until(`/deleted for good/.test(${BAR}?.innerText)`);
    await caret(); await P.type("2");
    await P.ev(`(() => {
      const s = window.sagebrush.notebook.store, load = s.loadRecord.bind(s);
      s.loadRecord = async () => {
        const r = await load();
        if (r && !window.__removed) {
          window.__removed = true;
          await new Promise((ok, no) => { const q = indexedDB.open("sagebrush"); q.onerror = () => no(q.error); q.onsuccess = () => { const t = q.result.transaction("notebooks", "readwrite"); t.objectStore("notebooks").delete(s.id); t.oncomplete = () => { q.result.close(); ok(); }; t.onerror = () => no(t.error); }; });
        }
        return r;
      };
      return true;
    })()`);
    await press(P);
    await P.until(`!${BAR}`); await P.type("3");
    const p = await settled(async () => !!(await at("notebook", id)), true) && await at("notebook", id);
    ok("DH-removed-again", (await P.ev(`!!window.__removed`)) && !!p && (await settled(() => text(p), "m=123")) === "m=123", "its contents removed again as it is kept: they are stored again", [p, p && await text(p), await P.ev(`${BAR}?.innerText`)]);
  }

  // ---- it covers none of the page's own buttons: on a phone, in a narrow window and in a wide one, and as a notebook scrolls
  {
    const size = (width, height, mobile) => P.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
    const OWN = "header button, header input, header select, header a, .bar button, .bar select, [data-sbb=bar] button, [data-sbb=name], .sbb > div button, .board-toolbar button, .ip-bar button, [data-sbb=find] button, .ink-row button";
    /** the page's buttons that the bar lies over at any point of a grid, how many were looked at, and whether the bar is all in view */
    const over = () => P.ev(`(() => { const bar = ${BAR}, b = bar.getBoundingClientRect(), own = [...document.querySelectorAll(${J(OWN)})].filter((x) => !bar.contains(x) && x.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && x.getBoundingClientRect().width);
      const under = own.filter((x) => { const r = x.getBoundingClientRect(); for (let i = 1; i < 6; i++) for (let j = 1; j < 6; j++) if (bar.contains(document.elementFromPoint(r.left + (r.width * i) / 6, r.top + (r.height * j) / 6))) return true; return false; });
      const restore = bar.querySelector("button"), q = restore.getBoundingClientRect();
      return { under: under.map((x) => x.id || x.title || x.textContent.slice(0, 20)), own: own.length > 2, inView: b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight, reach: document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2) === restore }; })()`);
    const mouse = async (x, y) => { for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); await sleep(250); };
    const click = async (what) => { const [x, y] = await P.ev(`(() => { const r = (${what}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`); await mouse(x, y); };
    /** the menu `menu`, opened by `button` and closed again: which of its items in view aren't reached at their middle */
    const menuOver = async (button, menu) => {
      const shows = `[...document.querySelectorAll(${J(menu)})].some((x) => x.checkVisibility())`;
      // (a page just loaded may not listen yet)
      for (let i = 0; i < 3 && !(await P.ev(shows)); i++) { await click(`document.querySelector(${J(button)})`); await P.seen(shows, 1500); }
      const r = await P.ev(`(() => { const m = [...document.querySelectorAll(${J(menu)})].find((x) => x.checkVisibility()); if (!m) return "no menu"; const all = [...m.querySelectorAll("button, a, input")].filter((x) => x.checkVisibility() && x.getBoundingClientRect().height); const f = m.getBoundingClientRect();
        const seen = all.filter((x) => { const r = x.getBoundingClientRect(), y = r.top + r.height / 2; return y > Math.max(0, f.top) && y < Math.min(innerHeight, f.bottom); });
        return { some: seen.length > 1, not: seen.filter((x) => { const r = x.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return ${BAR}.contains(at); }).map((x) => x.textContent.slice(0, 30)) }; })()`);
      // (its button closes it, or, Edit's More, a press anywhere else)
      if (menu.startsWith(".board")) await mouse(...(await P.ev(`[innerWidth / 2, innerHeight - 60]`))); else await click(`document.querySelector(${J(button)})`);
      return [r, await P.seen(`!(${shows})`, 1500), (await over()).reach];
    };
    const free = J([{ some: true, not: [] }, true, true]);
    const good = J({ under: [], own: true, inView: true, reach: true });
    const nb = await make("/narrow.ipynb", "nb", "a = 1\n".repeat(120)), board = await make("/narrow.board.json", "board", "a note");
    for (const [name, w, h, phone] of [["a phone, 390 px wide", 390, 844, 1], ["a window 390 px wide", 390, 844, 0], ["a window 500 px wide", 500, 844, 0], ["a window 1280 px wide", 1280, 860, 0]]) {
      await size(w, h, !!phone);
      await P.go(`/?phone=${phone}&nb=` + encodeURIComponent(nb)); await P.until(`window.sagebrush?.notebook?.store?.id === ${J(nb)} && !document.body.classList.contains("opening")`); await sleep(500);
      await O.ev(`${W}.remove("/narrow.ipynb").then(() => true)`); await P.until(`!!${BAR}`); await sleep(300);
      await P.send("Page.bringToFront");
      const top = await over(), menus = [await menuOver("#filebtn", "#filemenu"), await menuOver("#morebtn", "#moremenu")];
      await P.ev(`(window.scrollTo(0, 900), true)`); await sleep(300);
      const scrolled = [await P.ev(`Math.round(scrollY) > 300`), await over()];
      ok("DH-room", J(top) === good && scrolled[0] && scrolled[1].under.length === 0 && scrolled[1].inView && scrolled[1].reach, `${name}: a notebook's bar covers no button of the page, and stays in sight as it scrolls`, [top, scrolled]);
      ok("DH-menus", menus.every((x) => J(x) === free), `${name}: the notebook's menus lie over it, and Restore is there once they're closed`, menus);
      await press(P); await P.until(`!${BAR}`);
      await P.go("/board/?doc=local:" + board); await P.until(`window.sagebrush?.board?.snapshot?.().items?.length === 1`); await sleep(800);
      await O.ev(`${W}.remove("/narrow.board.json").then(() => true)`); await P.until(`!!${BAR}`); await sleep(300);
      // (a tab behind another draws nothing, so nothing in it learns of a new size)
      await P.send("Page.bringToFront");
      const seen = await over(), menu = await menuOver("[data-sbb=menubtn]", "[data-sbb=top] .menu"), before = await P.ev(`!!document.querySelector(".board-toolbar:not([hidden])")?.getBoundingClientRect().height`); await P.ev(`(window.sagebrush.board.editing(true), true)`); await sleep(500);
      const tools = await P.ev(`!!document.querySelector(".board-toolbar:not([hidden])")?.getBoundingClientRect().height`), editing = await over(), panels = [menu, await menuOver("[data-sbb=menubtn]", "[data-sbb=top] .menu"), await menuOver(".board-toolbar > button:last-of-type", ".board-toolbar-panel")];
      ok("DH-room", J(seen) === good && J(editing) === good && tools, `${name}: a board's covers none, with Edit's toolbar too`, [seen, before, tools, editing]);
      ok("DH-menus", panels.every((x) => J(x) === free), `${name}: a board's menu and Edit's More lie over it, and Restore is there once they're closed`, panels);
      await click(`${BAR}.querySelector("button")`); await P.until(`!${BAR}`);
    }
    await P.ev(`(localStorage.removeItem("sagebrush-phone"), true)`); await P.send("Emulation.clearDeviceMetricsOverride");
  }

  // ---- sync's journal on (as Workspace.activateJournal leaves it), which saves in its own way: typed and kept again just the same
  {
    const id = await make("/j.ipynb", "nb", "x=1");
    await P.go("/?nb=" + encodeURIComponent(id)); await P.until(`window.sagebrush?.notebook?.store?.id === ${J(id)}`); await sleep(800);
    const on = await P.ev(`(async () => {
      const F = "__sagebrush-workspace__", open = (n) => new Promise((ok, no) => { const r = indexedDB.open(n); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
      const db = await open("sagebrush"), f0 = await new Promise((ok) => { const r = db.transaction("notebooks").objectStore("notebooks").get(F); r.onsuccess = () => ok(r.result); });
      if (!f0) return false;
      const f = { ...f0, phase: "journal", journal: 1 }, { id: _id, ...fence } = f;
      await new Promise((ok) => { const t = db.transaction("notebooks", "readwrite"); t.objectStore("notebooks").put(f); t.oncomplete = ok; }); db.close();
      for (const n of ["sagebrush-history", "sagebrush-board-history"]) {
        if (!(await indexedDB.databases()).some((d) => d.name === n)) continue;
        const h = await open(n); await new Promise((ok, no) => { const t = h.transaction("history", "readwrite"); t.objectStore("history").put({ nb: F, time: "", fence }); t.oncomplete = ok; t.onerror = () => no(t.error); }); h.close();
      }
      return true;
    })()`);
    await O.go("/agents/?ui=next&chat&setup=0"); await O.until(`!!${W}`);
    await nb(id);
    const journaled = await P.ev(`!!window.sagebrush.notebook.store.journaled`);
    await O.ev(`${W}.remove("/j.ipynb").then(() => ${W}.emptyTrash()).then(() => true)`);
    await P.until(`/deleted for good/.test(${BAR}?.innerText)`);
    await caret(); await P.type("23"); await press(P); await P.type("4");
    await P.until(`!${BAR}`); await P.type("5");
    const p = await settled(async () => !!(await at("notebook", id)), true) && await at("notebook", id);
    const got = await settled(() => text(p), "x=12345"); await sleep(1500);
    ok("DH-journal", on && journaled && got === "x=12345" && (await text(p)) === "x=12345" && (await P.ev(`[...document.querySelectorAll("#cells .cell textarea")].map((t) => t.value).join("|")`)) === "x=12345", "with sync's journal: kept again with what is typed around it, each letter once", [on, journaled, p, got, await text(p)]);
  }

  ok("DH-no-errors", !errors.length, "no page exceptions", errors);
} catch (e) { failed++; console.log("FAIL (stopped):", e?.stack ?? e); } finally { await close(); }
console.log(failed ? `deleted-here: ${failed} FAILED of ${checks}` : `deleted-here: all ${checks} passed`);
process.exit(failed ? 1 : 0);
