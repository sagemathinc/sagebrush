// ci: web-runner order=488 chrome
// A notebook's and a board's page whose file is deleted while it is open, by another tab of the browser (web/page/deleted-here.ts,
// Workspace.takeOut): said, with Restore; it stays in Trash, with what is written in it, till the person takes it out: the same
// document under its old name, or beside what has that name now, and alone out of a folder deleted with it. Trash emptied: said,
// and "Keep it" makes it a file again, as it is shown, a change on its way included; another tab's older one isn't put over it.
// What was written in it after it was deleted outlives the emptying of Trash: it is in Recovered then, its page open or not.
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
  {
    // (on a phone: over none of the page's menus)
    const Q = await tab();
    await Q.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await Q.go("/?nb=" + encodeURIComponent(ref)); await Q.until(`!!${BAR}`);
    const r = await Q.ev(`(() => { const r = ${BAR}.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, over: [...document.querySelectorAll("button, select, a")].filter((b) => b.checkVisibility() && !${BAR}.contains(b)).filter((b) => { const q = b.getBoundingClientRect(); return q.width && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top; }).map((b) => (b.id || b.className || b.textContent).slice(0, 40)) }; })()`);
    ok("DH-phone", r.left >= 0 && r.right <= 390 && r.bottom <= 844 && !r.over.length, "on a phone it covers no button", r);
    if (process.env.SHOT) { const { writeFileSync } = await import("node:fs"); writeFileSync(process.env.SHOT, Buffer.from((await Q.send("Page.captureScreenshot", { format: "png" })).data, "base64")); }
    await Q.go("about:blank");
  }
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
  // ---- written in while it is in Trash, and Trash emptied then: in Recovered with that; not so if nothing was written
  const gone = (ref) => O.ev(`(async () => {
    const all = (db, st, r) => new Promise((ok, no) => { const q = indexedDB.open(db); q.onerror = () => no(q.error); q.onsuccess = () => { const g = q.result.transaction(st).objectStore(st).getAll(); g.onsuccess = () => { q.result.close(); ok(g.result); }; }; });
    return { nb: (await all("sagebrush", "notebooks")).some((r) => r.id === ${J(ref)}), history: (await all("sagebrush-history", "history")).filter((r) => r.nb === ${J(ref)}).length, kept: Object.keys(localStorage).filter((k) => k.includes(${J(ref)})) };
  })()`);
  const empty = () => O.ev(`${W}.emptyTrash().then(() => true)`), trash = (p) => O.ev(`${W}.remove(${J(p)}).then(() => true)`);
  const away = async () => { await P.go("about:blank"); await sleep(300); };
  for (const open of [true, false]) {
    const id = await make("/dir/w.ipynb", "nb", "w = 1");
    await nb(id);
    await trash("/dir");
    await P.until(`!!${BAR}`);
    await caret(); await P.type("2");
    await settled(() => text("/Trash/dir/w.ipynb"), "w = 12");
    if (!open) await away();
    await empty();
    const p = await at("notebook", id);
    ok(open ? "DH-written-nb" : "DH-written-nb-closed", p === "/Recovered/w.ipynb" && (await text(p)) === "w = 12" && (await gone(id)).history > 0, `a notebook written in while it's in Trash, ${open ? "still open" : "closed since"}, and Trash emptied: in Recovered, with that and its history`, [p, p && await text(p), await gone(id)]);
    if (open) {
      const back = await P.seen(`!${BAR} && (${SAVED})`);
      await caret(); await P.type("3");
      ok("DH-written-nb-on", back && (await settled(() => text(p), "w = 123")) === "w = 123" && (await at("notebook", id)) === p, "…and its page goes on in it", [back, await text(p), await P.ev(`${BAR}?.innerText`)]);
    }
    // (thrown away there: gone)
    await trash(p); await empty();
    const g = await gone(id);
    ok(open ? "DH-written-nb-off" : "DH-written-nb-closed-off", (await at("notebook", id)) === null && !g.nb && !g.history, "…deleted there, and Trash emptied: gone, with its history", [await at("notebook", id), g]);
  }
  // (typed in just before its page goes, so neither saved nor noted in Trash: kept apart (cells-kept.ts), it counts as written if it was typed after the deletion)
  for (const [what, p0, dir] of [["", "/k.ipynb", "/k.ipynb"], ["-folder", "/kd/k.ipynb", "/kd"]]) for (const after of [true, false]) {
    const id = await make(p0, "nb", "k = 1"), its = "window.sagebrush.notebook.store";
    await nb(id);
    if (after) { await trash(dir); await P.until(`!!${BAR} && !!${its}.typing`); }
    await P.ev(`(${its}.typing = null, ${its}.${after ? "typing" : "save"} = () => new Promise(() => {}), true)`);
    await caret(); await P.type("2"); await away();
    const had = (await gone(id)).kept.length;
    if (!after) await trash(dir);
    await empty();
    const p = await at("notebook", id), g = await gone(id);
    if (!after) { ok("DH-kept-before" + what, had === 1 && !p && !g.nb && !g.history, "a notebook with text typed before it was deleted, and never saved: gone once Trash is emptied", [had, p, g]); continue; }
    const there = p === "/Recovered/k.ipynb" && g.nb && g.history > 0;
    if (there) await nb(id);
    const back = there && await settled(() => text(p), "k = 12") === "k = 12" && await P.ev(`document.querySelector("#cells .cell textarea").value`) === "k = 12", left = await settled(async () => (await gone(id)).kept.length, 0);
    ok("DH-kept-after" + what, had === 1 && back && left === 0, "one typed in after it was deleted, its page gone before the save, and Trash emptied: in Recovered with its history, and opened again it has that text, saved", [had, p, g, back, left]);
    await away(); if (p) { await trash(p); await empty(); }
    ok("DH-kept-off" + what, !(await at("notebook", id)) && !(await gone(id)).nb, "…deleted there, and Trash emptied: gone", [await at("notebook", id), await gone(id)]);
  }
  {
    // (opened in Trash and only looked at; and written in there, put back, and deleted again)
    const a = await make("/a1.ipynb", "nb", "a = 1"), b = await make("/b1.ipynb", "nb", "b = 1");
    await trash("/a1.ipynb"); await nb(a); await P.until(`!!${BAR}`); await sleep(500);
    await trash("/b1.ipynb"); await nb(b); await P.until(`!!${BAR}`);
    await caret(); await P.type("2"); await settled(() => text("/Trash/b1.ipynb"), "b = 12");
    await press(P); await settled(() => at("notebook", b), "/b1.ipynb"); await P.until(`!${BAR}`); await sleep(500);
    await away(); await trash("/b1.ipynb"); await empty();
    const [ga, gb] = [await gone(a), await gone(b)];
    ok("DH-unwritten-nb", !(await at("notebook", a)) && !(await at("notebook", b)) && !ga.nb && !gb.nb, "one only looked at in Trash, and one put back with what was written, then deleted again: gone", [await at("notebook", a), await at("notebook", b), ga, gb]);
  }
  {
    // (only a setting of its own changed there; and Recovered a file of the person's: beside that)
    const id = await make("/fig.ipynb", "nb", "g = 1");
    await nb(id); await trash("/fig.ipynb"); await P.until(`!!${BAR}`);
    await P.ev(`(window.sagebrush.notebook.setFigures("png"), true)`); await sleep(1500); await away();
    await O.ev(`(async () => { if (await ${W}.stat("/Recovered")) await ${W}.remove("/Recovered"); await ${W}.create("/Recovered", { content: new TextEncoder().encode("mine") }); return true; })()`);
    await empty();
    const p = await at("notebook", id), f = p && await O.ev(`${W}.read(${J(p)}).then((r) => r.content.metadata?.sagebrush?.figures)`);
    ok("DH-written-figures", p === "/fig.ipynb" && f === "png", "its Figures changed in Trash, and Trash emptied, a file named Recovered being there: kept, beside that file", [p, f]);
    if (p) await trash(p);
    await trash("/Recovered"); await empty();
  }
  // (a folder with one written in there: put back, or that one alone taken out, and deleted again: gone)
  for (const how of ["restore", "takeOut"]) {
    const id = await make("/fo/in/f.ipynb", "nb", "f = 1");
    await trash("/fo");
    const marked = await O.ev(`${W}.typedInTrash(${J(id)}).then(async () => { const t = await ${W}.pathOf("notebook", ${J(id)}); await ${how === "restore" ? `${W}.restore("/Trash/fo")` : `${W}.takeOut("notebook", ${J(id)})`}; return t; })`);
    const back = await at("notebook", id);
    await trash("/fo"); await empty();
    ok("DH-folder-" + how, marked === "/Trash/fo/in/f.ipynb" && back === "/fo/in/f.ipynb" && !(await at("notebook", id)) && !(await gone(id)).nb, `a folder with a notebook written in while it was in Trash, ${how === "restore" ? "put back" : "and that one alone taken out"}, and deleted again: gone, all of it`, [marked, back, await at("notebook", id)]);
  }
  for (const open2 of [true, false]) {
    ref = await make("/w.board.json", "board", "one");
    await open();
    await trash("/w.board.json");
    await P.until(`!!${BAR}`);
    await write(" two"); await leave(); await sleep(500);
    if (!open2) {
      // (its address again, while it is in Trash: with that, and with the line; then closed)
      await open();
      ok("DH-written-board-shown", await P.seen(`/it's in Trash/.test(${BAR}?.innerText)`) && await P.ev(`/one two/.test(JSON.stringify(window.sagebrush.board.snapshot()))`), "a board written in while it's in Trash, opened again: with that, and said to be in Trash", await P.ev(`[${BAR}?.innerText, JSON.stringify(window.sagebrush.board.snapshot()).slice(0, 300)]`));
      await away();
    }
    await empty();
    const p = await at("board", ref);
    ok(open2 ? "DH-written-board" : "DH-written-board-closed", p === "/Recovered/w.board.json" && (await text(p)) === "one two", `…${open2 ? "still open" : "closed since"}, and Trash emptied: in Recovered, with that`, [p, p && await text(p)]);
    if (open2) {
      await P.until(`!${BAR}`); await sleep(500);
      await write(" three"); await leave();
      ok("DH-written-board-on", (await settled(() => text(p), "one two three")) === "one two three" && (await at("board", ref)) === p && (await O.ev(`${W}.list("/", { recursive: true }).then((l) => l.filter((e) => e.kind === "board" && /w\\b|changes/.test(e.path)).length)`)) === 1, "…and its page goes on in it", [await text(p), await at("board", ref), await O.ev(`${W}.list("/", { recursive: true }).then((l) => l.map((e) => e.path))`)]);
      await away();
    }
    await trash(p); await empty();
    ok(open2 ? "DH-written-board-off" : "DH-written-board-closed-off", (await at("board", ref)) === null && !(await gone(ref)).kept.some((k) => /pending/.test(k)), "…deleted there, and Trash emptied: gone", [await at("board", ref), await gone(ref)]);
  }
  for (const newer of [false, true]) {
    // (a board written in in Trash, its page closed; put back, with a change made there by another or not; deleted again)
    ref = await make("/bk/x.board.json", "board", "one");
    await open(); await trash("/bk"); await P.until(`!!${BAR}`); await write(" two"); await leave(); await sleep(500); await away();
    const had = (await gone(ref)).kept.some((k) => /pending/.test(k));
    await O.ev(`${W}.restore("/Trash/bk").then(() => true)`);
    if (newer) await O.ev(`${W}.read("/bk/x.board.json").then((r) => { (r.content.nodes ?? r.content.pages[0].nodes)[0].text = "newer"; return ${W}.write("/bk/x.board.json", r.content, { base: r.rev }); }).then(() => true)`);
    await trash("/bk"); await empty();
    ok("DH-board-back" + (newer ? "-newer" : ""), had && (await at("board", ref)) === null, `a board written in in Trash, put back${newer ? ", changed there" : ""} and deleted again: gone`, [had, await at("board", ref), await gone(ref)]);
  }
  {
    ref = await make("/u.board.json", "board", "one");
    await trash("/u.board.json"); await open(); await P.until(`!!${BAR}`); await sleep(500); await empty();
    ok("DH-unwritten-board", (await at("board", ref)) === null && await P.seen(`/deleted for good/.test(${BAR}?.innerText)`), "one only looked at in Trash: gone, and said", [await at("board", ref), await P.ev(`${BAR}?.innerText`)]);
  }

  // ---- a board deleted for good, open in two tabs: written in in one and kept again in the other in the same moment
  {
    const Q = await tab(), bad = [];
    for (let i = 1; i <= 6; i++) {
      const had = await O.ev(`${W}.list("/", { recursive: true }).then((l) => l.map((e) => e.path))`);
      ref = await make(`/t${i}.board.json`, "board", "one");
      await open();
      await Q.go("/board/?doc=local:" + ref); await Q.until(`window.sagebrush?.board?.snapshot?.().items?.length === 1`); await sleep(600);
      await trash(`/t${i}.board.json`); await empty();
      for (const T of [P, Q]) await T.until(`/deleted for good/.test(${BAR}?.innerText)`);
      await write(` w${i}`);
      await Promise.all(i % 2 ? [leave(), press(Q)] : [press(Q), leave()]);
      const all = () => O.ev(`(async () => { const r = []; for (const e of await ${W}.list("/", { recursive: true })) if (e.kind === "board" && !${J(had)}.includes(e.path)) r.push([e.path, JSON.stringify((await ${W}.read(e.path)).content).includes("one w${i}")]); return r; })()`);
      for (const end = Date.now() + 5000; Date.now() < end && !((await all()).length === 1 && (await all())[0][1]); ) await sleep(100);
      const l = await all();
      if (l.length !== 1 || !l[0][1]) bad.push(l);
      await away();
    }
    ok("DH-board-two", !bad.length, "a board deleted for good, written in in one tab and kept in another at once: one file, with that", bad);
  }

  // ---- a result that comes once it is deleted for good, and "Keep it" before or after it: kept with it; not kept, nothing is stored
  {
    const out = (id) => O.ev(`(async () => { const p = await ${W}.pathOf("notebook", ${J(id)}); return p ? JSON.stringify((await ${W}.read(p)).content.cells) : null; })()`);
    const seen = async (id, re) => { for (const end = Date.now() + 8000; Date.now() < end; await sleep(100)) if (re.test((await out(id)) ?? "")) return true; return false; };
    const start = async (name, s) => { const id = await make(name, "nb", `import time; time.sleep(${s}); print(40 + 2)`); await nb(id); await P.ev(`(document.querySelector("#cells .cell .runb").click(), true)`); await P.until(`!!document.querySelector("#cells .cell.running")`, 90_000); await trash(name); await empty(); await P.until(`/deleted for good/.test(${BAR}?.innerText)`); return id; };
    const done = () => P.until(`!document.querySelector("#cells .cell.running, #cells .cell.queued") && [...document.querySelectorAll("#cells .out")].some((x) => /\\b42\\b/.test(x.innerText))`, 60_000);
    const a = await start("/r1.ipynb", 3); await done(); await sleep(1200); await press(P);
    ok("DH-result-keep", await seen(a, /\b42\b/), "a result, then Keep it: kept with the result", await out(a));
    const b = await start("/r2.ipynb", 4); await press(P); await P.until(`!${BAR}`); await done();
    ok("DH-keep-result", await seen(b, /\b42\b/), "Keep it, then a result: in the file too", await out(b));
    const c = await start("/r3.ipynb", 3); await done(); await sleep(1200); await away();
    ok("DH-result-gone", !(await gone(c)).nb && !(await at("notebook", c)), "a result, and nothing pressed: nothing of it is stored", [await gone(c), await at("notebook", c)]);
  }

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

  // (and a board: written in in Trash, its page still open or closed since, and Trash emptied, or it put back)
  await O.ev(`(async () => { const db = await new Promise((ok, no) => { const r = indexedDB.open("sagebrush-workspace"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); await new Promise((ok, no) => { const t = db.transaction("meta", "readwrite"); t.objectStore("meta").put({ v: 1, active: true }, "journal"); t.oncomplete = ok; t.onerror = () => no(t.error); }); db.close(); return true; })()`);
  await O.go("/agents/?ui=next&chat&setup=0"); await O.until(`!!${W}`);
  for (const how of ["open", "closed", "back"]) {
    ref = await make(`/jb-${how}.board.json`, "board", "one");
    await open();
    const on = await P.seen(`!!window.sagebrush.boardJournal?.()`);
    await write("!"); await leave(); const first = await settled(() => text(`/jb-${how}.board.json`), "one!");
    await trash(`/jb-${how}.board.json`); await P.until(`!!${BAR}`);
    await write(" two"); await leave(); await sleep(1000);
    if (how !== "open") await away();
    if (how === "back") { await O.ev(`${W}.restore("/Trash/jb-back.board.json").then(() => true)`); await open(); } else await empty();
    const p = await at("board", ref), got = p && await settled(() => text(p), "one! two");
    ok("DH-journal-board-" + how, on && first === "one!" && p === (how === "back" ? "/jb-back.board.json" : `/Recovered/jb-${how}.board.json`) && got === "one! two", `with sync's journal: a board written in in Trash, ${how === "back" ? "put back and opened" : `Trash emptied, its page ${how === "open" ? "still open" : "closed since"}`}: with that`, [on, first, p, got, await gone(ref)]);
    if (how === "open") {
      await P.until(`!${BAR}`); await sleep(500); await write(" three"); await leave();
      const l = async () => (await O.ev(`${W}.list("/", { recursive: true }).then((l) => l.map((e) => e.path).filter((x) => x.includes("jb-open")))`));
      ok("DH-journal-board-on", (await settled(() => text(p), "one! two three")) === "one! two three" && (await l()).length === 1, "…and its page goes on in it", [await text(p), await l()]);
    }
    const n = await O.ev(`${W}.list("/", { recursive: true }).then((l) => l.map((e) => e.path).filter((x) => x.includes("jb-${how}")).length)`);
    if (n !== 1) ok("DH-journal-board-one-" + how, false, "one file", n);
    await away();
  }

  ok("DH-no-errors", !errors.length, "no page exceptions", errors);
} catch (e) { failed++; console.log("FAIL (stopped):", e?.stack ?? e); } finally { await close(); }
console.log(failed ? `deleted-here: ${failed} FAILED of ${checks}` : `deleted-here: all ${checks} passed`);
process.exit(failed ? 1 : 0);
