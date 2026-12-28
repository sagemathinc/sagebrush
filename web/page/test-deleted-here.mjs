// ci: web-runner order=488 chrome
// A notebook's and a board's page whose file is deleted while it is open, by another tab of the browser (web/page/deleted-here.ts,
// Workspace.takeOut): said, with Restore; written in after that, the file is out of Trash with all of it, the same document
// under its old name, or beside what has that name now, and alone out of a folder deleted with it; Trash emptied with nothing
// written since: said, and "Keep it" makes it a file again. A result that arrives takes nothing out of Trash. And a notebook
// beside a chat on the Agents page, typed in as it is deleted (web/agents/notebook-artifact.ts).
// Serve web/dist first (python3 web/serve.py 8765), then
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

  await O.ev(`${W}.remove("/one.ipynb").then(() => true)`);
  await P.until(`!!${BAR}`);
  await caret(); await P.type(" + 22");
  ok("DH-typed", (await settled(() => at("notebook", ref), "/one.ipynb")) === "/one.ipynb" && (await settled(() => text("/one.ipynb"), "a = 1 + 22")) === "a = 1 + 22" && await P.seen(`!${BAR} && /was deleted while you worked on it, so it's back/.test(document.body.innerText)`), "written in after that: out of Trash with what was written, and said", [await at("notebook", ref), await text("/one.ipynb")]);

  // (typed, and deleted before that is saved)
  await caret(); await P.type("3");
  await O.ev(`${W}.remove("/one.ipynb").then(() => true)`);
  ok("DH-under-way", (await settled(() => text("/one.ipynb"), "a = 1 + 223")) === "a = 1 + 223", "what was on its way to the file as it was deleted: so too", await text("/one.ipynb"));

  // (its name another's meanwhile)
  await P.until(`!${BAR}`);
  await O.ev(`${W}.remove("/one.ipynb").then(() => true)`);
  await make("/one.ipynb", "nb", "another = 1");
  await P.until(`!!${BAR}`);
  await caret(); await P.type("4");
  ok("DH-name", (await settled(() => at("notebook", ref), "/one (2).ipynb")) === "/one (2).ipynb" && (await settled(() => text("/one (2).ipynb"), "a = 1 + 2234")) === "a = 1 + 2234" && (await text("/one.ipynb")) === "another = 1", "another has its name now: beside it, and that one as it was", [await at("notebook", ref), await text("/one.ipynb")]);

  // (in a folder deleted with it)
  await O.ev(`${W}.mkdir("/dir/sub").then(() => true)`);
  ref = await make("/dir/sub/in.ipynb", "nb", "b = 1"); const other = await make("/dir/other.ipynb", "nb", "c = 1");
  await nb(ref);
  await O.ev(`${W}.remove("/dir").then(() => true)`);
  ok("DH-folder-said", await P.seen(`!!${BAR}`), "the folder it is in deleted: said too");
  await caret(); await P.type("1");
  ok("DH-folder", (await settled(() => at("notebook", ref), "/dir/sub/in.ipynb")) === "/dir/sub/in.ipynb" && (await settled(() => text("/dir/sub/in.ipynb"), "b = 11")) === "b = 11" && (await at("notebook", other)) === "/Trash/dir/other.ipynb", "written in: it alone is back in a folder of that name, the rest stays in Trash", [await at("notebook", ref), await at("notebook", other)]);

  // (a result isn't something written)
  await O.ev(`${W}.remove("/dir/sub/in.ipynb").then(() => true)`);
  await P.until(`!!${BAR}`);
  await P.ev(`(document.querySelector("#cells .cell .runb").click(), true)`);
  await P.until(`!document.querySelector("#cells .cell.running, #cells .cell.queued")`, 60_000);
  await sleep(1500);
  ok("DH-run", /^\/Trash\//.test(await at("notebook", ref)), "a cell only run: it stays in Trash", await at("notebook", ref));
  ok("DH-run-said", await P.ev(`/it's in Trash, and gone once Trash is emptied/.test(${BAR}?.innerText)`), "…and the page still says where it is, and until when", await P.ev(`${BAR}?.innerText`));

  // (Trash emptied)
  await O.ev(`${W}.emptyTrash().then(() => true)`);
  ok("DH-emptied", await P.seen(`/deleted for good/.test(${BAR}?.innerText)`) && !(await P.ev(`[...document.querySelectorAll("body *")].some((x) => !x.children.length && x.checkVisibility() && x.textContent.trim() === "saved in this browser")`)), "Trash emptied: said, and nowhere that it is saved", await P.ev(`${BAR}?.innerText`));
  await P.ev(`(document.querySelector("#cells .cell .runb").click(), true)`);
  await sleep(300);
  await P.until(`!document.querySelector("#cells .cell.running, #cells .cell.queued")`, 60_000);
  await sleep(1500);
  ok("DH-emptied-run", (await at("notebook", ref)) == null && await P.ev(`/isn't kept anywhere/.test(${BAR}?.innerText) && ![...document.querySelectorAll("body *")].some((x) => !x.children.length && x.checkVisibility() && x.textContent.trim() === "saved in this browser")`), "a cell run then: still said that nothing of it is kept, and nowhere that it is saved", [await at("notebook", ref), await P.ev(`${BAR}?.innerText`)]);
  await press(P);
  const kept = await settled(async () => !!(await at("notebook", ref)), true) && await at("notebook", ref);
  ok("DH-keep", kept && !/^\/Trash/.test(kept) && (await settled(() => text(kept), "b = 11")) === "b = 11" && await P.seen(`!${BAR}`), "Keep it: a file again, as shown", [kept, kept && await text(kept)]);
  await caret(); await P.type("2");
  ok("DH-goes-on", (await settled(() => text(kept), "b = 112")) === "b = 112", "…and what is written then is saved in it", await text(kept));
  await O.ev(`${W}.remove(${J(kept)}).then(() => ${W}.emptyTrash()).then(() => true)`);
  await P.until(`/deleted for good/.test(${BAR}?.innerText)`);
  await caret(); await P.type("3");
  const again = await settled(async () => !!(await at("notebook", ref)), true) && await at("notebook", ref);
  ok("DH-emptied-typed", again && (await settled(() => text(again), "b = 1123")) === "b = 1123", "written in after Trash was emptied: a file again, with all of it", [again, again && await text(again)]);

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
  // (the note still open)
  ok("DH-board-note", (await settled(() => at("board", ref), "/b.board.json")) === "/b.board.json", "written in, its note still open: out of Trash", await at("board", ref));
  for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x: 700, y: 560, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
  ok("DH-board-typed", (await settled(() => text("/b.board.json"), "one two")) === "one two", "…and the text is in the file", await text("/b.board.json"));
  await O.ev(`${W}.remove("/b.board.json").then(() => ${W}.emptyTrash()).then(() => true)`);
  ok("DH-board-emptied", await P.seen(`/deleted for good/.test(${BAR}?.innerText)`), "deleted for good: said", await P.ev(`${BAR}?.innerText`));
  await press(P);
  const bat = await settled(async () => !!(await at("board", ref)), true) && await at("board", ref);
  ok("DH-board-keep", bat && (await settled(() => text(bat), "one two")) === "one two" && await P.seen(`!${BAR}`), "Keep it: a file again", [bat, bat && await text(bat)]);
  // ---- a notebook beside a chat on the Agents page, typed in as it is deleted
  ref = await make("/pane.ipynb", "nb", "d = 1");
  await P.go("/agents/?ui=next&chat&setup=0");
  const row = `[...document.querySelectorAll("#side-files-body .ft-row")].find((x) => x.querySelector(".ft-name")?.textContent === "pane.ipynb")`, TA = `[...document.querySelectorAll("#artifacts .nb-root .cell textarea")].find((x) => x.checkVisibility())`;
  await P.until(`!!${row}`);
  await P.ev(`(${row}.click(), true)`);
  await P.until(`!!${TA}`); await sleep(1000);
  await P.ev(`(() => { const t = ${TA}; t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`);
  await P.type(" + 55");
  await O.ev(`${W}.remove("/pane.ipynb").then(() => true)`);
  ok("DH-pane", (await settled(() => at("notebook", ref), "/pane.ipynb")) === "/pane.ipynb" && (await settled(() => text("/pane.ipynb"), "d = 1 + 55")) === "d = 1 + 55", "beside a chat, typed in as it is deleted: out of Trash with what was typed", [await at("notebook", ref), await text("/pane.ipynb"), await P.ev(`document.querySelector("#artifacts").innerText.slice(0, 300)`)]);
  await P.type("6");
  ok("DH-pane-on", (await settled(() => text("/pane.ipynb"), "d = 1 + 556")) === "d = 1 + 556", "…and it goes on being saved there", await text("/pane.ipynb"));
  await sleep(1500);
  await O.ev(`${W}.remove("/pane.ipynb").then(() => true)`);
  ok("DH-pane-idle", await P.seen(`/What's shown here isn't saved anymore/.test(document.querySelector("#artifacts").innerText)`) && /^\/Trash/.test(await at("notebook", ref)), "nothing typed since: it stays in Trash, and that is said", await at("notebook", ref));
  ok("DH-no-errors", !errors.length, "no page exceptions", errors);
} catch (e) { failed++; console.log("FAIL (stopped):", e?.stack ?? e); } finally { await close(); }
console.log(failed ? `deleted-here: ${failed} FAILED of ${checks}` : `deleted-here: all ${checks} passed`);
process.exit(failed ? 1 : 0);
