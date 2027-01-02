// ci: web-artifacts-files.1 order=60 runner=bun chrome
// What was typed in an open note of a whiteboard and is kept in this browser apart from it (page/notes-left.ts), on the Agents
// page, in headless Chrome on the built page, with records made here: it's in its note as the page is opened, or in a note
// beside one that was changed since; a note that's gone is there again; the record goes once the whiteboard with it is stored,
// and stays where that can't be, or where it's another account's or doesn't say whose it is; a computer's whiteboard too. And one
// the whiteboard's own page made: code being typed there as the page crashes (board/inplace.ts).
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-notes-left.mjs
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";
import { putTyped, readTyped } from "./page/notes-left.ts";

const here = dirname(fileURLToPath(import.meta.url)), J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, c, msg, detail) => { checks++; if (!c) fails++; console.log(`${c ? "ok  " : "FAIL"} ${id}: ${msg}${!c && detail !== undefined ? "  " + J(detail)?.slice(0, 900) : ""}`); };
const note = (id, node, was, now, page = { at: 0 }) => ({ id, page, node: { id, ...node }, was, now });

// ---- the rule by itself
{
  const put = (d, t, old) => { const c = structuredClone(d), r = putTyped(c, t, old); return [c, r.beside]; };
  const d = { nodes: [{ id: "a", text: "one" }, { id: "g", kind: "group", children: [{ id: "b", title: "T", code: "1 + 1", x: 10, y: 5, w: 300 }] }], edges: [{ from: "a", to: "b" }] };
  let [c, by] = put(d, note("a", { text: "one" }, { text: "one" }, { text: "one two" }));
  ok("NL-same", !by && c.nodes[0].text === "one two" && J({ ...c, nodes: c.nodes.slice(1) }) === J({ ...d, nodes: d.nodes.slice(1) }), "a note that's as it was has what was typed, and nothing else is changed", c);
  [c, by] = put(d, note("b", { title: "T", code: "1" }, { code: "1" }, { code: "1 +\n2```" }));
  const l = c.nodes[1].children;
  ok("NL-code", by && l[0].code === "1 + 1" && l.length === 2 && l[1].code === undefined && l[1].text === "````\n1 +\n2```\n````" && l[1].x === 334 && l[1].y === 5, "code changed since stays as it is, and what was typed is text in a note beside it, in the same group", l);
  const [twice] = put(c, note("b", { title: "T", code: "1" }, { code: "1" }, { code: "1 +\n2```" }));
  ok("NL-twice", J(twice) === J(c), "the same record again changes nothing", twice);
  [c, by] = put({ nodes: [{ id: "a", text: "one, and more typed by another" , title: "new" }] }, note("a", { text: "one" }, { text: "one", title: null }, { text: "one, and more", title: "mine" }));
  ok("NL-has", by && c.nodes.length === 2 && c.nodes[1].title === "mine" && c.nodes[1].text === undefined, "what the note has already isn't put in again; its title, changed on both sides, is beside it", c);
  [c] = put({ nodes: [{ id: "x", text: "other" }] }, note("a", { text: "one", color: "red", x: 7, y: 8, image: "p", preview: {} }, { text: "one" }, { text: "one two" }));
  ok("NL-gone", J(c.nodes[1]) === J({ text: "one two", color: "red", x: 7, y: 8, id: "a" }) || (c.nodes[1]?.text === "one two" && c.nodes[1].x === 7 && !("image" in c.nodes[1]) && !("preview" in c.nodes[1])), "a note that's gone is there again with what was typed", c);
  [c] = put({ pages: [{ id: "p", nodes: [{ id: "a", text: "first" }] }, { id: "q", nodes: [{ id: "a", text: "one" }] }] }, note("a", { text: "one" }, { text: "one" }, { text: "one two" }, { at: 0, id: "q" }));
  ok("NL-page", c.pages[0].nodes[0].text === "first" && c.pages[1].nodes[0].text === "one two", "on its own page, wherever that is now", c);
  const P2 = { pages: [{ id: "p", nodes: [{ id: "b", text: "x" }] }, { id: "q", nodes: [{ id: "a", text: "one" }] }, { id: "r", nodes: [{ id: "a", text: "one, newer" }] }] };
  [c] = put(P2, note("a", { text: "one" }, { text: "one" }, { text: "one two" }, { at: 0, id: "p" }));
  ok("NL-moved", c.pages[0].nodes.length === 1 && c.pages[1].nodes[0].text === "one two" && c.pages[2].nodes[0].text === "one, newer", "…moved to another page of it since: there, and no second one is made", c);
  [c] = put({ pages: [{ id: "p", nodes: [] }, { id: "q", nodes: [{ id: "a", text: "another note" }] }] }, note("a", { text: "one" }, { text: "one" }, { text: "one two" }, { at: 0, id: "p" }));
  ok("NL-other", c.pages[0].nodes[0].text === "one two" && c.pages[1].nodes.length === 1 && c.pages[1].nodes[0].text === "another note", "…gone from its page, and another note with its id on another page: that one is left as it is", c);
  const cut = [["text", "one two three", "one two"], ["code", "a = 1\nb = 2", "a = 1"], ["title", "A long title", "A long"], ["text", "one", null]].map(([k, was, now]) => { const [x, y] = put({ nodes: [{ id: "a", [k]: was, color: "red" }] }, note("a", { [k]: was }, { [k]: was }, { [k]: now })); return !y && x.nodes.length === 1 && (x.nodes[0][k] ?? null) === now; });
  ok("NL-cut", cut.every(Boolean), "a text made shorter, or taken away: shorter, or gone, in the note", cut);
  [c, by] = put(d, note("a", { text: "one" }, { text: "one" }, { text: "one t" }), true);
  ok("NL-old", by && c.nodes[0].text === "one" && c.nodes[1].text === "one t", "a text that isn't the last one typed is only ever beside it", c);
  ok("NL-read", !readTyped("{").length && !readTyped("[1, null, {}]").length && !readTyped(J([{ id: "a", node: {}, now: { text: 3 } }])).length && readTyped(J([note("a", {}, {}, { text: "x", other: "y" })]))[0].now.other === undefined, "only what is such a record is read as one");
}

let server, B;
try {
  const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
  const origin = `http://127.0.0.1:${port}`;
  B = await browser();
  const P = await B.tab();
  const go = async (path, ready) => { await P.ev("(window.__was = 1, true)"); await P.send("Page.navigate", { url: origin + path }); await P.until(`!window.__was && location.pathname === ${J(path.split("?")[0])} && document.readyState === "complete" && (${ready})`, 60_000); };
  const blank = () => go("/agents/connect/", "true"), W = "window.__pageFiles.w";
  const until = async (f, ms = 15_000) => { for (const end = Date.now() + ms; ; await sleep(100)) { if (await f()) return true; if (Date.now() > end) return false; } };
  /** the page opened, and the records looked through: what was typed for account "one" in a page of this tab, which has its turn
   *  after them, is a notebook by then, or is said */
  let n = 0;
  const agents = async () => {
    await blank();
    n++;
    await P.ev(`(sessionStorage.setItem("sagebrush-typed", ${J(J([{ id: "m" + n, of: "one", doc: { name: "mark " + n, mode: "python", cells: [{ id: "c1", code: "1" }] } }]))}), true)`);
    await go("/agents/?home", `!!${W}`);
    await until(() => P.ev(`sessionStorage.getItem("sagebrush-typed") === null || /typed in this tab/.test(document.querySelector("#kept-said")?.textContent ?? "")`), 20_000);
  };
  const board = (path, doc) => P.ev(`${W}.create(${J(path)}, { content: ${J(doc)} }).then((e) => e.ref)`);
  const nodes = (path) => P.ev(`${W}.read(${J(path)}).then((r) => r.content.nodes)`);
  const keep = (place, path, id, notes, more) => P.ev(`(localStorage.setItem("sb-host-file-kept:" + JSON.stringify([${J(place)}, ${J(path)}, ${J(id)}]), JSON.stringify({ text: ${J(J(notes))}, base: null, old: 0, at: Date.now() - 1000, ...${J(more)} })), true)`);
  const left = (id) => P.ev(`Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:") && k.includes(${J(J(id))})).length`);
  const said = () => P.ev(`document.querySelector("#kept-said")?.textContent ?? ""`);
  const typed = note("n1", { text: "abc" }, { text: "abc" }, { text: "abc typed" }), DOC = { title: "B", nodes: [{ id: "n1", text: "abc" }, { id: "n2", text: "second" }] };

  // (the files here are account "one"'s, and it is signed in)
  await go("/agents/?home", `!!${W}`);
  await P.ev(`(async () => { const d = await new Promise((ok, no) => { const r = indexedDB.open("sagebrush-workspace"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    await new Promise((ok, no) => { const t = d.transaction("meta", "readwrite"); t.objectStore("meta").put({ account: "one", vid: "v", at: 1, held: [] }, "myfiles-keys"); t.oncomplete = ok; t.onerror = () => no(t.error); }); d.close();
    localStorage.setItem("sagebrush-signed-in", "one"); return true; })()`);
  await go("/agents/?home", `!!${W}`);
  const refs = {};
  for (const x of ["same", "changed", "gone", "other", "nobody", "trash", "full"]) refs[x] = await board(`/${x}.board.json`, DOC);
  const at = (x) => "board:local:" + refs[x], MINE = { of: "one" };
  for (const x of ["same", "changed", "gone", "trash"]) await keep("browser", at(x), "d-" + x, [typed], MINE);
  await keep("browser", at("other"), "d-other", [typed], { of: "two" });
  await keep("browser", at("nobody"), "d-nobody", [typed], { seen: { n: 0, who: "" } });
  await P.ev(`(async () => { const w = ${W}; for (const [p, l] of [["/changed.board.json", [{ id: "n1", text: "newer" }]], ["/gone.board.json", [{ id: "n2", text: "second" }]]]) { const r = await w.read(p); await w.write(p, { ...r.content, nodes: l }, { base: r.rev }); } await w.remove("/trash.board.json"); return true; })()`);
  await agents();
  await until(async () => !(await left("d-same")) && !(await left("d-changed")) && !(await left("d-gone")));
  const same = await nodes("/same.board.json"), changed = await nodes("/changed.board.json"), gone = await nodes("/gone.board.json"), words = await said();
  ok("NL1", J(same) === J([{ id: "n1", text: "abc typed" }, { id: "n2", text: "second" }]) && !(await left("d-same")), "what was typed in an open note is in it, and no longer kept apart", { same, left: await left("d-same") });
  ok("NL2", changed.length === 2 && changed[0].text === "newer" && changed[1].text === "abc typed" && !(await left("d-changed")), "a note changed since is as it was changed, and what was typed is in a note beside it", changed);
  ok("NL3", gone.some((x) => x.id === "n1" && x.text === "abc typed") && gone.some((x) => x.id === "n2") && !(await left("d-gone")), "a note that's gone is there again with what was typed", gone);
  ok("NL4", ["same", "changed", "gone"].every((x) => words.includes(`a note of ${x}.board.json`)) && !/(other|nobody|trash)\.board/.test(words), "each is said, and nothing of the others", words);
  ok("NL5", J(await nodes("/other.board.json")) === J(DOC.nodes) && (await left("d-other")) === 1, "another account's stays, and isn't shown", await nodes("/other.board.json"));
  ok("NL6", J(await nodes("/nobody.board.json")) === J(DOC.nodes) && (await left("d-nobody")) === 1, "one that doesn't say whose it is stays, and isn't shown", await nodes("/nobody.board.json"));
  ok("NL7", (await left("d-trash")) === 1, "one of a whiteboard that isn't there stays");
  // (the page that put it in went before it could let go of it)
  await keep("browser", at("changed"), "d-changed", [typed], MINE);
  await agents(); await until(async () => !(await left("d-changed")));
  ok("NL8", J(await nodes("/changed.board.json")) === J(changed) && J(await nodes("/same.board.json")) === J(same) && !(await left("d-changed")), "the page opened again, and the same record there again: nothing is put in twice", await nodes("/changed.board.json"));
  // (the whiteboard with it can't be stored)
  await keep("browser", at("full"), "d-full", [typed], MINE);
  const { identifier } = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, ...a) { if (this.name === "boards" && JSON.stringify(v ?? null).includes("abc typed")) { window.__refused = 1; throw new DOMException("no room", "QuotaExceededError"); } return put.call(this, v, ...a); }; })()` });
  await agents(); const refused = await P.until("window.__refused === 1", 15_000).then(() => true, () => false); await sleep(1000);
  const still = [await left("d-full"), J(await nodes("/full.board.json")) === J(DOC.nodes), await said()];
  await P.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  await agents(); const then = await until(async () => !(await left("d-full")));
  ok("NL9", refused && still[0] === 1 && still[1] && !/full/.test(still[2]) && then && (await nodes("/full.board.json"))[0].text === "abc typed", "where the whiteboard can't be stored the record stays, and the next page puts it in", { refused, still, then });

  // (the whiteboard's own page opened first: once only looked at, once its note typed in there)
  for (const x of ["looked", "written"]) { refs[x] = await board(`/${x}.board.json`, DOC); await keep("browser", at(x), "d-" + x, [typed], MINE); }
  const own = {};
  for (const x of ["looked", "written"]) {
    await go(`/board/?doc=local:${refs[x]}`, `window.sagebrush?.board?.snapshot?.()?.doc?.nodes.length === 2`);
    if (x === "written") await P.ev(`(window.sagebrush.board.editing(true), window.sagebrush.board.edit((d) => { d.nodes[0].text = "typed there"; }).then(() => true))`);
    await sleep(1500);
    own[x] = [await left("d-" + x), await P.ev(`window.sagebrush.board.snapshot().doc.nodes[0].text`)];
  }
  await agents(); await until(async () => !(await left("d-looked")) && !(await left("d-written")));
  const looked = await nodes("/looked.board.json"), written = await nodes("/written.board.json");
  ok("NL11", J(own) === J({ looked: [1, "abc"], written: [1, "typed there"] }) && looked.length === 2 && looked[0].text === "abc typed" && written.length === 3 && written[0].text === "typed there" && written[1].text === "abc typed" && !(await left("d-looked")) && !(await left("d-written")), "the whiteboard's own page opened first, and written in: the record is still there, and what was typed there last stays, the other beside it", { own, looked, written });

  // (two of a whiteboard in the Trash, two that don't say whose they are, newer than one that does; and what comes after them)
  await keep("browser", at("trash"), "d-trash2", [typed], { ...MINE, at: Date.now() - 5000 });
  refs.three = await board("/three.board.json", DOC);
  for (const i of [1, 2]) await keep("browser", at("three"), "d-three" + i, [note("n1", { text: "abc" }, { text: "abc" }, { text: "abc of nobody" + i })], { seen: { n: 0, who: "" } });
  await keep("browser", at("three"), "d-three", [typed], { ...MINE, at: Date.now() - 60_000 });
  await agents();
  const after = await P.ev(`/typed in this tab/.test(document.querySelector("#kept-said")?.textContent ?? "") || sessionStorage.getItem("sagebrush-typed") === null`), lists = await P.ev(`(async () => { let n = 0; const w = ${W}, l = w.list; w.list = function (...a) { n++; return l.apply(this, a); }; await new Promise((r) => setTimeout(r, 1500)); w.list = l; return n; })()`);
  ok("NL12", after && lists < 20 && (await left("d-trash")) === 1 && (await left("d-trash2")) === 1, "two of a whiteboard that isn't there: both stay, looked at once, and what comes after them has its turn", { after, lists });
  ok("NL13", (await nodes("/three.board.json"))[0].text === "abc typed" && !(await left("d-three")) && (await left("d-three1")) === 1 && (await left("d-three2")) === 1, "two that don't say whose they are, and an older one that does: that one is put in, the two stay", await nodes("/three.board.json"));

  // ---- made by the whiteboard's own page: code isn't in the whiteboard till its note is left
  refs.code = await board("/code.board.json", { title: "B", nodes: [{ id: "k", title: "Sum", code: "1+1", x: 0, y: 0, w: 300 }, { id: "n2", text: "second", x: 400, y: 0, w: 300 }] });
  const records = (x) => P.ev(`Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:") && k.includes(${J(J(at(x)))})).length`);
  const typing = async (words) => {
    const Q = await B.tab();
    await Q.send("Page.navigate", { url: `${origin}/board/?doc=local:${refs.code}` });
    await Q.until(`window.sagebrush?.board?.snapshot?.()?.doc?.nodes.length === 2`, 60_000);
    await Q.ev(`(window.sagebrush.board.editing(true), window.board.setCamera({ x: -200, y: -200, z: 1 }), window.board.render(), 1)`);
    await Q.send("Page.bringToFront");
    const r = await Q.ev(`(() => { const r = window.board.clientRect("k"); return { x: r.left + 30, y: r.top + 14 }; })()`);
    for (const c of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await Q.send("Input.dispatchMouseEvent", { type, x: r.x, y: r.y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: c });
    await Q.until(`window.board.editing === "k"`, 10_000);
    await Q.ev(`(() => { const t = document.querySelector(".board-editing .be-code"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return 1; })()`);
    await Q.send("Input.insertText", { text: words });
    return Q;
  };
  let Q = await typing("+5");
  const apart = await until(async () => (await records("code")) === 1), inBoard = (await Q.ev(`window.sagebrush.board.snapshot().doc.nodes[0].code`));
  await Promise.race([Q.send("Page.crash").catch(() => {}), sleep(1500)]); await B.send("Target.closeTarget", { targetId: Q.targetId }).catch(() => {});
  await P.send("Page.bringToFront");
  await agents(); const back = await until(async () => !(await records("code")));
  ok("NL14", apart && inBoard === "1+1" && back && (await nodes("/code.board.json"))[0].code === "1+1+5" && (await nodes("/code.board.json")).length === 2, "code being typed in a note as the whiteboard's page crashes: it's in its note once the Agents page is opened", { apart, inBoard, back, nodes: await nodes("/code.board.json") });
  Q = await typing("+6");
  const again = await until(async () => (await records("code")) === 1);
  for (const type of ["mousePressed", "mouseReleased"]) await Q.send("Input.dispatchMouseEvent", { type, x: 1100, y: 750, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 });
  const gone2 = await until(async () => !(await records("code")));
  ok("NL15", again && gone2 && await until(async () => (await nodes("/code.board.json"))[0].code === "1+1+5+6"), "...and the note left: the code is in the whiteboard, and nothing is kept apart any more", { again, gone2, nodes: await nodes("/code.board.json") });
  await B.send("Target.closeTarget", { targetId: Q.targetId }).catch(() => {}); await P.send("Page.bringToFront");

  // ---- a computer's whiteboard: once the computer is there, and only if it's written
  const FILE = J({ title: "M", nodes: [{ id: "n1", text: "abc" }], more: 1 }, null, 2) + "\n";
  await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const enc = new TextEncoder(), sha = async (b) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join(""), cbs = new Set();
    const t = window.__m = { on: false, text: localStorage.getItem("test-file") ?? ${J(FILE)}, writes: 0, other: false, tell: () => { for (const f of [...cbs]) f(); } };
    const loc = { id: "machine:test", label: "Test", kind: "machine", caps: {}, writable: () => true, status: () => (t.on ? "online" : "offline"), onChange: (f) => { cbs.add(f); return () => cbs.delete(f); }, list: async () => [], versions: async (l) => l.map((path) => ({ path, missing: true })),
      read: async () => { const bytes = enc.encode(t.text); return { bytes, version: "v" + t.writes, sha256: await sha(bytes) }; },
      writeIfUnchanged: async (p, bytes, base) => { if (!t.other) { t.other = true; t.text = t.text.replace('"M"', '"M2"'); } const now = await sha(enc.encode(t.text)); if (now !== base) return { conflict: true, current: { version: "x", sha256: now } }; t.writes++; t.text = new TextDecoder().decode(bytes); localStorage.setItem("test-file", t.text); return { ok: true, version: "v" + t.writes, sha256: await sha(bytes) }; } };
    globalThis[Symbol.for("sagebrush.file-locations.v1")] = { registered: new Map([[loc.id, loc]]), watchers: new Set() }; })()` });
  await keep("machine:test", "/m.board.json/a whiteboard's note", "d-machine", [typed], {});
  await agents(); await sleep(500);
  const before = [await left("d-machine"), await P.ev("window.__m.writes")];
  await P.ev("(window.__m.on = true, window.__m.tell(), true)");
  const went = await until(async () => !(await left("d-machine"))), file = await P.ev("window.__m.text");
  ok("NL10", J(before) === "[1,0]" && went && file === J({ title: "M2", nodes: [{ id: "n1", text: "abc typed" }], more: 1 }, null, 2) + "\n", "a computer's whiteboard: kept while the computer is away, then in its file, with what was changed there meanwhile", { before, went, file });
  ok("NL-errors", !P.errors.length, "no error in the page", P.errors);
} catch (e) {
  fails++;
  console.log("FAIL NL: " + String(e?.stack ?? e).slice(0, 1500));
} finally {
  await B?.close().catch(() => {});
  server?.kill();
}
console.log(fails ? `FAIL: ${fails} of ${checks} checks` : `ok: all ${checks} checks`);
process.exit(fails ? 1 : 0);
