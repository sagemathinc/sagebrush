// ci: web-runner order=491 runner=bun chrome
// What is typed in a whiteboard's open note, and its page reloaded, left, closed or crashed before the note is left
// (web/board/note-kept.ts, web/page/notes-kept.ts), in headless Chrome on the built pages: the note is open again with it,
// nothing asked and the board where it was, not saved till the note is left, and Undo after. For a board of this browser
// and a shared one with changes of one's own; the note changed or deleted elsewhere meanwhile (both are there); two tabs;
// another account's (kept, out of sight); a board beside a chat, which takes no focus; storage full; and at random, crashes
// in the middle of typing: at most the last half second is lost. First the rule itself, without a page. A whiteboard on one
// of the person's computers: agents/test-agents-note-kept.mjs.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/board/test-note-kept.mjs
// (SEED=n, RUNS=n: the random part; ONLY=word: the parts whose name has it)
import { spawn } from "node:child_process";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "../agents/a14-cases.mjs";
import { allKnown, codeChanged, folded, givenUp, fieldsOf, hasTyped, pageOfTyped, putBack, readKept, readTyped, typedNote } from "./note-kept.ts";

const { ok, done } = check("note-kept", { limitMs: 900_000 }), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), J = JSON.stringify, ONLY = process.env.ONLY ?? "";
const part = async (name, f) => { if (name.includes(ONLY)) try { await f(); } catch (e) { ok(false, `${name}: ${String(e?.message ?? e).slice(-300)}`); } };

// ---- the rule
await part("rule", () => {
  const node = { id: "a", title: "T", text: "one\n\ntwo", x: 5, y: 6 }, typed = (now, n = node) => { const f = fieldsOf(n); return typedNote(n.id, { at: 0 }, n, f, { ...f, ...now }); };
  const back = (d, t) => { const c = structuredClone(d); putBack(c, t); return c; };
  const t = typed({ text: "one\n\ntwo MINE" });
  ok(typed({}) === null && J(Object.keys(t.now)) === '["text"]', "only the fields typed in are kept, and nothing where nothing was", t);
  ok(back({ nodes: [node] }, t).nodes[0].text === "one\n\ntwo MINE" && !hasTyped({ nodes: [node] }, t), "the note as it was: it has what was typed");
  ok(back({ nodes: [{ ...node, text: "one, theirs\n\ntwo", x: 90, title: "New" }] }, t).nodes[0].text === "one, theirs\n\ntwo MINE", "another line changed elsewhere: both");
  const both = back({ nodes: [{ ...node, text: "one\n\ntwo, theirs" }] }, t).nodes[0];
  ok(both.text.includes("two MINE") && both.text.includes("two, theirs"), "the same line changed elsewhere: both texts", both);
  const once = back({ nodes: [node] }, t);
  ok(hasTyped(once, t) && J(back(once, t)) === J(once), "put back twice: once");
  const gone = back({ nodes: [] }, t).nodes[0];
  ok(gone.text === "one\n\ntwo MINE" && gone.title === "T" && gone.x === 5, "the note deleted elsewhere: there again, with it, at its place", gone);
  ok(!back({ nodes: [] }, typed({ text: undefined })).nodes.length, "…but not one whose words were cleared");
  const g = back({ nodes: [] }, typed({ title: "G2" }, { id: "g", kind: "group", title: "G", children: [node], w: 100, h: 100 })).nodes[0];
  ok(g.title === "G2" && g.children.length === 0, "a group deleted elsewhere: itself, not what was in it", g);
  const two = { now: { ...node, title: "mine / theirs2" }, t: { id: "a", page: { at: 0 }, node: { ...node, title: "mine / theirs" }, was: { title: "mine / theirs" }, now: { title: "mine2 / theirs" } } };
  ok(back({ nodes: [two.now] }, two.t).nodes[0].title === "mine2 / theirs2", "a title with both sides' words, each changed since: each side's part once", back({ nodes: [two.now] }, two.t).nodes[0].title);
  const p = { ...t, page: { at: 0, id: "p1" } };
  ok(pageOfTyped({ pages: [{ id: "p0", nodes: [] }, { id: "p1", nodes: [node] }] }, p) === 1 && back({ pages: [{ id: "p0", nodes: [] }] }, p).pages[0].nodes[0].text.endsWith("MINE"), "its page moved: found; its page gone: on another");
  const d0 = { nodes: [node] }, d1 = back(d0, t);
  ok(givenUp({ nodes: [] }, t, false) && givenUp({ pages: [{ id: "p0", nodes: [] }] }, p, false) && givenUp(d0, t, true) && !givenUp(d0, t, false) && !givenUp(d1, t, true) && !givenUp({ nodes: [{ ...node, text: d1.nodes[0].text + "!" }] }, t, false), "given up: its note or page deleted, or its words undone; not the note written on in, nor something else undone");
  const code = { id: "c", code: "" };
  ok(back({ nodes: [code] }, typedNote("c", { at: 0 }, code, fieldsOf(code), { code: "1+1" })).nodes[0].code === "1+1", "code, in an empty code item");
  const cell = { id: "c", title: "T", code: "print(1)" }, of = (now) => typed(now, cell), at2 = { ...of({ title: "T2" }), page: { at: 0, id: "p1" } };
  const brought = (d, x) => J(codeChanged(d, x).map((c) => (c.out ? "-" : "") + c.code)), P1 = J(["print(1)"]), P2 = J(["print(2)"]);
  ok(brought({ nodes: [cell] }, of({ code: "print(2)" })) === P2 && brought({ nodes: [] }, of({ code: "print(2)" })) === P2 && brought({ nodes: [] }, of({ title: "T2" })) === P1 && brought({ pages: [{ id: "p1", nodes: [] }, { id: "p2", nodes: [cell] }] }, at2) === P1, "the code it brings: what was typed, and that of an item that isn't on its page");
  ok([[[cell], of({ title: "T2" })], [[{ ...cell, code: "print(2)" }], of({ code: "print(2)" })], [[], t]].every(([nodes, x]) => brought({ nodes }, x) === "[]"), "…none with a title of one that's there, code the board has, or an item without code");
  ok(brought({ nodes: [cell] }, of({ code: undefined })) === J(["-print(1)"]), "…and the code that would be taken out");
  { const d = { nodes: [{ ...cell, code: "print(9)" }] }, x = of({ code: undefined }); ok(brought(d, x) === "[]" && back(d, x).nodes[0].code === "print(9)", "…changed elsewhere since: it stays"); }
  { const ask = { id: "q", kind: "ask", check: "x == 1", hints: ["h", { code: "y" }] }; ok(codeChanged({ nodes: [] }, { id: "q", page: { at: 0 }, node: ask, was: { title: null }, now: { title: "Q" } }).length === 2, "…a question's check and hints too"); }
  {
    const n = (now, node) => { const f = fieldsOf(node); return typedNote("c", { at: 0 }, node, f, { ...f, ...now }); }, c2 = { ...cell, code: "print(2)" }, d = { nodes: [cell] }, one = (l, on = d) => folded(on, l.map((x, i) => [i, x]));
    const [back1] = one([n({ code: "print(2)" }, cell), n({ code: "print(1)" }, c2)]), [on3] = one([n({ code: "print(2)" }, cell), n({ code: "print(3)", title: "New" }, c2)]), [two3] = one([n({ code: "print(2)", text: "A" }, cell), n({ code: "print(3)", text: "B" }, cell)]);
    ok(brought(d, back1.t) === "[]" && J(back1.earlier) === P2 && J(back1.keys) === "[0,1]", "code typed twice in an item, the second time as it was: the board's stays, and the first is known", back1);
    ok(brought(d, on3.t) === J(["print(3)"]) && J(on3.earlier) === P2 && back(d, on3.t).nodes[0].title === "New", "…another the second time: that one", on3);
    ok(brought(d, two3.t) === J(["print(3)"]) && J(two3.earlier) === P2 && /A/.test(two3.t.now.text) && /B/.test(two3.t.now.text), "…both over the board's: the last code, and the words of both", two3);
    {
      const has2 = { nodes: [c2] }, a = n({ code: "print(2)", text: "A" }, cell), [b1] = one([a, n({ code: "print(1)" }, c2)], has2), [b3] = one([a, n({ code: "print(3)" }, c2)], has2), [b0] = one([a, n({ code: undefined }, c2)], has2), [f0] = one([a, n({ code: undefined }, c2)]);
      ok(brought(has2, b1.t) === P1 && brought(has2, b3.t) === J(["print(3)"]) && brought(has2, b0.t) === J(["-print(2)"]) && [b1, b3, b0].every((x) => !x.earlier.length && back(has2, x.t).nodes[0].text === "A"), "…the board has the first already: the last goes over it", [b1, b3, b0]);
      ok(brought(d, f0.t) === J(["-print(1)"]) && J(f0.earlier) === P2, "…taken out the second time: it's taken out, and the first is known", f0);
      const c3 = { ...cell, code: "print(3)" }, all3 = [a, n({ code: "print(3)" }, c2), n({ code: "print(1)" }, c3)];
      ok([d, has2, { nodes: [c3] }].every((x) => back(x, one(all3, x)[0].t).nodes[0].code === "print(1)"), "…three times, whichever of them the board has: the last");
      const nl = { ...cell, code: "print(1)\n" }, [e] = one([n({ code: "print(2)" }, nl), n({ code: "print(1)" }, c2)], { nodes: [nl] });
      ok(brought({ nodes: [nl] }, e.t) === "[]", "…as it was but for the end of its last line: nothing changes", e);
      const nine = { nodes: [{ ...cell, code: "print(9)" }] }, [x9] = one([a, n({ code: "print(1)" }, c2)], nine), [y9] = one([a, n({ code: "print(3)" }, c2)], nine), at9 = back(nine, y9.t).nodes[0].code;
      ok(brought(nine, x9.t) === "[]" && /3/.test(at9) && /9/.test(at9) && !/2/.test(at9), "…and changed elsewhere: that stays, with the last if it says something new", [x9, at9]);
      const say = (text, node) => n({ text }, node), w = { ...cell, text: "one" }, w2 = { ...w, text: "one two" }, words = [say("one two", w), say("one two three", w2), n({ code: "print(2)" }, w)];
      ok([w, w2].every((x) => back({ nodes: [x] }, one(words, { nodes: [x] })[0].t).nodes[0].text === "one two three"), "…its words too, whichever the board has");
      const apart = [say("one A", w), say("one B", w), n({ code: "print(2)" }, w)], got = ["one", "one A"].map((text) => back({ nodes: [{ ...w, text }] }, one(apart, { nodes: [{ ...w, text }] })[0].t).nodes[0].text);
      ok(got.every((x) => /A/.test(x) && /B/.test(x)), "…and the words of both, each typed on what was there first", got);
    }
    {
      const two = { pages: [{ id: "page-1", nodes: [cell] }, { id: "page-2", nodes: [] }] }, moved = { pages: [two.pages[1], two.pages[0]] }, none = { pages: [{ id: "page-1", nodes: [] }, two.pages[1]] }, l = [n({ code: "print(2)" }, cell), { ...n({ code: undefined }, cell), page: { at: 0, id: "page-1" } }], l3 = [l[0], { ...n({ code: "print(3)" }, cell), page: l[1].page }];
      ok([two, moved].every((x) => { const f = one(l, x), g = one(l3, x); return f.length === 1 && brought(x, f[0].t) === J(["-print(1)"]) && J(f[0].earlier) === P2 && g.length === 1 && brought(x, g[0].t) === J(["print(3)"]); }) && one(l3, none).length === 1, "…once before the board had pages, and once after: one item");
      ok(one([l[0], { ...l3[1], page: { at: 1, id: "page-2" } }], { pages: [two.pages[0], { id: "page-2", nodes: [cell] }] }).length === 2, "…items of one name on two pages: two");
    }
    ok(one([typed({ text: "x" }), typed({ text: "y" }), n({ code: "print(2)" }, cell)]).length === 3, "…words alone, and other items, stay each by itself");
  }
  { const x = of({ code: "print(1)\nmine" }), d = { nodes: [{ ...cell, code: "print(1)\ntheirs" }] }; ok(brought(d, x) === J([back(d, x).nodes[0].code]) && /theirs/.test(brought(d, x)), "…changed elsewhere too: as it would stand in the board", brought(d, x)); }
  ok(readTyped(J([t])).length === 1 && [`{`, `{}`, `[1]`, J([{ ...t, id: "b" }]), J([{ ...t, now: { text: 5, onload: "x" } }]), J([{ ...t, page: { at: -1 } }])].every((x) => !readTyped(x).length), "what is no such text is no note");
  const newer = { ...t, caret: 7, now: { ...t.now, caption: "C" }, was: { ...t.was, caption: null } }, own = { ...newer, now: { caption: "C" }, was: { caption: null } }, odd = { kind: "ink", strokes: [1] }, r = readKept(J([newer, odd, t]));
  ok(r.notes.length === 2 && J(r.notes[0]) === J(t) && allKnown(r.notes[0]) && J(r.rest) === J([own, odd]), "a field only a newer page knows stays kept by itself, with what can't be read; the rest is a note as any other", r);
  ok(J(readKept(J(r.rest))) === J({ notes: [], rest: r.rest }), "…and stays so, read again");
  const caret = readKept(J([{ ...t, caret: 7 }])).notes[0];
  ok(caret.caret === 7 && !allKnown(caret), "what else a newer page said of it is said on", caret);
});

// ---- how long it is kept (agents/page/kept-files.ts), by a page loaded anew each time
await part("time", async () => {
  const DAY = 86_400_000, all = new Map(), was = [globalThis.localStorage, globalThis.sessionStorage], real = Date.now;
  const store = (m) => new Proxy({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k) }, { ownKeys: () => [...m.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });
  Object.defineProperty(globalThis, "localStorage", { value: store(all), configurable: true });
  Object.defineProperty(globalThis, "sessionStorage", { value: store(new Map()), configurable: true });
  let n = 0;
  const page = () => { delete globalThis[Symbol.for("sagebrush.kept-files.v1")]; return import(`../agents/page/kept-files.ts?${++n}`); };
  const { FILE_KEPT_PREFIX: F, UNSAVED_PREFIX: U } = await import("../workspace/hostlink/sign-out.ts"), key = (path) => F + J(["browser", path, "d-1"]), file = (path) => U + J(["browser", path]);
  const put = (path, more = {}, days = 40) => { all.clear(); all.set(key(path), J({ text: "typed", base: null, old: 0, at: real() - days * DAY, ...more })); }, row = () => { const v = [...all].find(([k]) => k.startsWith(F)); return v && JSON.parse(v[1]); };
  try {
    for (const path of ["board:mine", "/a.board.json/a whiteboard's note"]) {
      put(path);
      const K = await page(), there = K.mayBeLeft(file(path)), at = row()?.found;
      Date.now = () => real() + 29 * DAY;
      const later = (await page()).mayBeLeft(file(path));
      Date.now = () => real() + 31 * DAY;
      const over = (await page()).mayBeLeft(file(path));
      Date.now = real;
      ok(there && at >= real() - 10_000 && later && !over && !row(), `40 days old, never found by a page that can show it: there, and for 30 days from then (${path})`, { there, at, later, over });
      put(path);
      const found = await (await page()).takeLeft(file(path), "text");
      ok(found?.text === "typed", "…and given to its board", found);
    }
    put("/a.txt");
    ok(!(await page()).mayBeLeft(file("/a.txt")) && !row(), "a file's text goes after 30 days, as before");
    put("/a.txt", { as: "drawing" });
    ok((await page()).mayBeLeft(file("/a.txt")) && row()?.text === "typed", "one for a view this page doesn't know stays, however old", row());
    put("/a.txt", { later: { by: "a newer page" } }, 1);
    { const K = await page(), v = await K.takeLeft(file("/a.txt"), "text"); globalThis.window = globalThis; K.keepFile(file("/a.txt"), { text: v.text + " on", base: null }); K.flush(); }
    ok(row()?.text === "typed on" && row().later?.by === "a newer page", "what a record says that this page doesn't know is still said of the text typed on from it", row());
    // (kept in the tab alone, as where the browser's store is full: a page loaded in it again, with its events)
    const tab = globalThis.sessionStorage, inTab = (path, more = {}, days = 40) => { all.clear(); tab.removeItem(file(path)); tab.setItem(file(path), J({ text: "typed", base: null, old: 0, page: "d-1", at: real() - days * DAY, ...more })); }, its = (path) => JSON.parse(tab.getItem(file(path)) ?? "null");
    const events = {}, loaded = async () => {
      for (const t of Object.keys(events)) delete events[t];
      globalThis.window = { addEventListener: (t, f) => (events[t] ??= []).push(f), setTimeout, setInterval: () => 0 };
      globalThis.window.parent = globalThis.window;
      globalThis.document = { addEventListener: () => {}, hidden: false };
      const K = await page();
      await K.settling();
      return K;
    };
    for (const path of ["board:mine", "/a.board.json/a whiteboard's note"]) {
      inTab(path);
      const K = await loaded(), there = K.tabText(file(path))?.text, at = its(path)?.found;
      ok(there === "typed" && at >= real() - 10_000, `40 days old, in the tab alone: there, and for 30 days from then (${path})`, { there, at });
      Date.now = () => real() + 31 * DAY;
      const later = (await loaded()).tabText(file(path));
      Date.now = real;
      ok(later === null && its(path) === null, "…and gone after those", later);
    }
    inTab("/a.txt");
    ok((await loaded()).tabText(file("/a.txt")) === null && its("/a.txt") === null, "a file's text in the tab alone goes after 30 days, as before");
    for (const days of [1, 40]) {
      inTab("board:mine", { as: "drawing" }, days);
      const K = await loaded();
      K.keepInTab(file("board:mine"), { text: "another", base: null });
      K.keepFile(file("board:mine"), { text: "another", base: null }); K.flush();
      ok(its("board:mine")?.text === "typed" && its("board:mine").as === "drawing" && row()?.text === "another", `one in the tab for a view this page doesn't know, ${days} days old, stays beside what is typed next`, [its("board:mine"), row()]);
    }
    {
      inTab("board:mine", { later: { v: 7 } }, 1);
      const K = await page(), v = K.takeTab(file("board:mine"));
      K.keepFile(file("board:mine"), { text: v.text + " on", base: null }); K.flush();
      ok(row()?.text === "typed on" && row().later?.v === 7, "…nor is it lost where the tab's copy is taken by itself", row());
      put("board:mine", { later: { v: 7 } }, 1);
      tab.removeItem(file("board:mine"));
      const L = await loaded(), left = await L.takeLeft(file("board:mine"), "text");
      for (const f of events.pagehide) f({});
      all.clear(); for (const x of [key("board:mine")]) all.set(x, J({ text: "typed more", base: null, old: 0, at: real() + 1000 }));
      for (const f of events.pageshow) f({});
      L.keepFile(file("board:mine"), { text: left.text + " back", base: null }); L.flush();
      const back = [...all.values()].map((x) => { try { return JSON.parse(x); } catch { return null; } }).find((x) => x?.text === "typed back");
      ok(back?.later?.v === 7, "…nor on a page come back to, whose text another page has since", [...all]);
    }
  } finally { Date.now = real; delete globalThis.window; delete globalThis.document; for (const [i, k] of ["localStorage", "sessionStorage"].entries()) Object.defineProperty(globalThis, k, { value: was[i], configurable: true }); }
});

// ---- in the page
let dist;
const port = await startServe(() => (dist = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const NODES = [{ id: "a", title: "Plan", text: "first line\n\nlast line", x: 0, y: 0 }, { id: "b", text: "a second note", x: 340, y: 0 }, { id: "c", code: "1+1", x: 680, y: 0 }, { id: "g", kind: "group", title: "Group", children: [], x: 0, y: 300, w: 300, h: 200 }];
const BOARD = { format: "sagebrush-board", version: 1, title: "Shared", nodes: NODES, edges: [] };
const site = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 120, fetch: async (r) => {
  const u = new URL(r.url);
  if (u.pathname === "/shared.board.json") return Response.json(BOARD);
  // (a page with a board beside what the person writes in, as the Agents page has it)
  if (u.pathname === "/beside.html") return new Response(`<!doctype html><textarea autofocus></textarea><iframe style="width:1000px;height:700px" src="${u.search.slice(1)}"></iframe>`, { headers: { "content-type": "text/html", "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" } });
  const a = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), headers = new Headers(a.headers);
  for (const h of ["content-encoding", "content-length", "transfer-encoding"]) headers.delete(h);
  headers.set("cache-control", "no-cache");
  return new Response(a.body, { status: a.status, headers });
} });
const origin = `http://127.0.0.1:${site.port}`, B = await browser(), asked = [], KEPT = "sb-host-file-kept:";
B.handlers.add((m) => { if (m.method === "Page.javascriptDialogOpening") { asked.push(m.params.type); void B.send("Page.handleJavaScriptDialog", { accept: true }, m.sessionId); } });
const S = "window.sagebrush.board.snapshot()", W = "window.sagebrush.workspace";
const seen = (P, e, ms = 8000) => P.until(e, ms).then(() => true, () => false);
/** what the fields of the note open say, one after another; null: none is open */
const OPEN = `(() => { const e = document.querySelector(".board-editing"); return e && [...e.querySelectorAll("textarea, .me-c, .be-block, [contenteditable]")].filter((x) => !x.parentElement.closest(".me-c")).map((x) => x.value ?? x.innerText).join("|"); })()`;
const find = (d, id) => { let f; const walk = (l) => { for (const n of l ?? []) { if (n.id === id) f = n; walk(n.children); } }; for (const p of d.pages ?? [d]) walk(p.nodes); return f; };
const node = async (P, id) => find((await P.ev(`${S}.doc`)), id);
const key = async (P, key, mods = 0) => { const code = key.length === 1 ? "Key" + key.toUpperCase() : key, vk = key.length === 1 ? key.toUpperCase().charCodeAt(0) : { Escape: 27, End: 35, Delete: 46 }[key]; for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, modifiers: mods }); };
const type = (P, text) => P.send("Input.insertText", { text });
const saved = (P) => P.ev(`(async () => { const f = window.sagebrush.wsFlush; if (!f) return; for (let q; (q = f()), await q, f() !== q; ); })()`);

const A = await B.tab(); // (another tab: an agent, or the person in another place)
await A.send("Page.navigate", { url: `${origin}/` });
await A.until(`!!${W}`, 60_000);
const rows = () => A.ev(`Object.keys(localStorage).filter((k) => k.startsWith(${J(KEPT)}) && /"board:/.test(k)).map((k) => [k, localStorage.getItem(k)])`);
const forget = () => A.ev(`(Object.keys(localStorage).filter((k) => k.startsWith(${J(KEPT)})).forEach((k) => localStorage.removeItem(k)), 1)`);

/** A new board: its address, what an agent reads and writes of it. */
const make = async (nodes = NODES, more = {}) => {
  const N = await B.tab();
  await N.send("Page.navigate", { url: `${origin}/board/?new=python` });
  await N.until(`/doc=local:/.test(location.search) && !!window.sagebrush?.board?.snapshot?.()?.doc`, 60_000);
  const id = await N.ev(`new URLSearchParams(location.search).get("doc").slice(6)`);
  await A.until(`${W}.list("/").then((l) => l.some((e) => e.kind === "board" && e.ref === ${J(id)}))`, 20_000);
  await N.send("Page.close").catch(() => {});
  const path = await A.ev(`${W}.list("/").then((l) => l.find((e) => e.kind === "board" && e.ref === ${J(id)}).path)`);
  const file = () => A.ev(`${W}.read(${J(path)}).then((r) => r.content)`);
  const agent = (f) => A.ev(`(async () => { for (;;) { const r = await ${W}.read(${J(path)}), d = structuredClone(r.content); (${f})(d); try { return (await ${W}.write(${J(path)}, d, { base: r.rev })).rev; } catch (e) { if (e.code !== "conflict") throw e; } } })()`);
  await agent(`(d) => { for (const k of Object.keys(d)) if (k !== "mode") delete d[k]; Object.assign(d, ${J({ ...BOARD, title: "Kept", nodes, ...more })}); ${more.pages ? "delete d.nodes; delete d.edges;" : ""} }`);
  return { at: `/board/?doc=local:${id}`, id, path, file, agent };
};
const shared = { at: "/board/?doc=/shared.board.json" };
const open = async (P, b, edit = true) => {
  await P.send("Page.navigate", { url: origin + b.at });
  await P.until(`document.readyState === "complete" && !!window.sagebrush?.board?.snapshot?.()?.doc && ${S}.items.length > 0`, 60_000);
  if (edit) { await P.ev(`(document.querySelector('[data-sbb="edit"]').getAttribute("aria-pressed") !== "true" && document.querySelector('[data-sbb="edit"]').click(), window.board.setCamera({ x: -120, y: -260, z: 1 }), window.board.render(), 1)`); await sleep(400); }
};
const again = async (P) => { await sleep(300); await P.until(`document.readyState === "complete" && !!window.sagebrush?.board?.snapshot?.()?.doc && ${S}.items.length > 0`, 60_000); await sleep(600); };
const write = async (P, id) => {
  const p = await P.ev(`(() => { window.board.render(); const s = ${S}, i = s.items.find((i) => i.id === ${J(id)}), r = window.board.el.getBoundingClientRect(), c = s.camera; return { x: r.left + (i.x + Math.min(i.w / 2, 120) - c.x) * c.z, y: r.top + (i.y + (i.kind === "group" ? 12 : Math.min(i.h / 2, 60)) - c.y) * c.z }; })()`);
  await P.send("Page.bringToFront");
  for (const n of [1, 2]) for (const t of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type: t, x: p.x, y: p.y, button: "left", buttons: t === "mousePressed" ? 1 : 0, clickCount: n });
  if (!(await seen(P, `!!document.querySelector(".board-editing")`))) throw new Error(`note ${id} isn't open: ${J(await P.ev(`({ at: ${J(p)}, on: document.elementFromPoint(${p.x}, ${p.y})?.outerHTML.slice(0, 120), edit: document.querySelector('[data-sbb="edit"]').getAttribute("aria-pressed"), item: ${S}.items.find((i) => i.id === ${J(id)}) })`)).slice(0, 280)}`);
  await sleep(500);
};
/** A press in the text of the note open. */
const press = async (P) => {
  const p = await P.ev(`(() => { const r = document.querySelector(".board-editing .me-c, .board-editing .be-block, .board-editing textarea")?.getBoundingClientRect(); return r && { x: r.left + 20, y: r.top + 8 }; })()`);
  if (p) for (const t of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type: t, ...p, button: "left", buttons: t === "mousePressed" ? 1 : 0, clickCount: 1 });
};
/** `b` opened, note `id` written in: `text` typed at its text's end. */
const typeIn = async (b, id, text, P) => { P ??= await B.tab(); await open(P, b); await write(P, id); await key(P, "End", 2); await type(P, text); return P; };
const HOW = {
  async reload(P) { await P.send("Page.reload"); await again(P); return P; },
  async "a link"(P, b) { await P.ev(`(location.href = "/version.json", 1)`).catch(() => {}); await P.until(`location.pathname === "/version.json"`, 20_000); await open(P, b, false); await sleep(600); return P; },
  async "closed and opened"(P, b) { await B.send("Target.closeTarget", { targetId: P.targetId }); const Q = await B.tab(); await open(Q, b, false); await sleep(600); return Q; },
  async "a crash"(P, b) { void P.send("Page.crash").catch(() => {}); await sleep(300); await B.send("Target.closeTarget", { targetId: P.targetId }).catch(() => {}); const Q = await B.tab(); await open(Q, b, false); await sleep(600); return Q; },
};
const close = (P) => P.send("Page.close").catch(() => {});

for (const [how, go] of Object.entries(HOW)) for (const kind of ["this browser's", "a shared one"]) await part(`${how}, ${kind}`, async () => {
  const b = kind === "a shared one" ? shared : await make(), name = `${kind}, ${how}`;
  await forget();
  let P = await typeIn(b, "b", " MINE");
  await sleep(500);
  const cam = J(await P.ev(`${S}.camera`));
  asked.length = 0;
  P = await go(P, b);
  const back = await seen(P, `/a second note MINE/.test(${OPEN} ?? "")`);
  ok(back && !asked.length, `${name}: the note is open again, with what was typed in it, and nothing was asked`, [await P.ev(OPEN), (await P.ev(`${S}.doc.nodes`)).map((n) => n.text), asked, (await rows()).map((r) => r[1].slice(0, 300))]);
  ok((await node(P, "b")).text === "a second note" && (!b.file || find(await b.file(), "b").text === "a second note"), `${name}: …not saved in the board till the note is left`);
  if (how === "reload") ok(J(await P.ev(`${S}.camera`)) === cam || kind === "a shared one", `${name}: …the board where it was`, [cam, await P.ev(`${S}.camera`)]);
  await P.ev(`window.focus(), 1`); await type(P, " MORE");
  await key(P, "Escape");
  await seen(P, `!document.querySelector(".board-editing")`);
  await saved(P);
  const now = (await node(P, "b")).text;
  ok(/MINE/.test(now) && /MORE/.test(now) && (!b.file || find(await b.file(), "b").text === now), `${name}: …typed on in, left, and saved`, now);
  await sleep(700);
  ok(!(await rows()).length, `${name}: …and no longer kept beside the board`, await rows());
  await P.ev(`document.activeElement?.blur(), 1`);
  await key(P, "z", 2);
  ok(await seen(P, `${S}.doc.nodes.find((n) => n.id === "b").text === "a second note"`), `${name}: …Undo takes back what was typed, and only that`, (await P.ev(`${S}.doc.nodes`)));
  await key(P, "z", 10);
  ok(await seen(P, `/MORE/.test(${S}.doc.nodes.find((n) => n.id === "b").text)`), `${name}: …and Redo brings it`);
  await sleep(300); await saved(P);
  if (b === shared) await P.ev(`(Object.keys(localStorage).filter((k) => /shared\\.board/.test(k)).forEach((k) => localStorage.removeItem(k)), 1)`);
  await close(P);
});

await part("fields", async () => {
  // (each part of a note, and what is no note; code typed isn't run till it is left)
  const b = await make();
  let P = await typeIn(b, "c", "\nopen('x')");
  await sleep(500);
  const typed = await P.ev(`document.querySelector(".board-editing .be-code")?.value`);
  P = await HOW["a crash"](P, b);
  ok(/open\('x'\)/.test(typed ?? "") && await seen(P, `document.querySelector(".sbb-waits")?.textContent === ${J(typed)}`, 15_000) && (await node(P, "c")).code === "1+1" && await P.ev(OPEN) === null, "code: shown as it was typed, not the board's yet, so not run", [typed, await P.ev(OPEN)]);
  await P.ev(`([...document.querySelectorAll('[data-sbb="say"] button')].find((x) => x.textContent === "Save").click(), 1)`); await seen(P, `!document.querySelector(".sbb-waits")`); await saved(P);
  await close(P);
  P = await B.tab(); await open(P, b); await write(P, "g"); await key(P, "End"); await type(P, " of mine"); await sleep(500);
  P = await HOW["a crash"](P, b);
  ok(await seen(P, `/of mine/.test(${OPEN} ?? "")`) && (await node(P, "g")).title === "Group", "a group's title", await P.ev(OPEN));
  await key(P, "Escape"); await saved(P);
  ok(/of mine/.test((await node(P, "g")).title), "…in the group once it's left", await node(P, "g"));
  // (a new note, its first words)
  await P.ev(`(document.querySelector('[data-tool="note"], .board-toolbar [title^="Add a note"]').click(), 1)`);
  await P.until(`!!document.querySelector(".board-editing")`); await sleep(400); await type(P, "A new one"); await sleep(500);
  P = await HOW["a crash"](P, b);
  ok(await seen(P, `/A new one/.test(${OPEN} ?? "")`), "a new note: open again with its first words", await P.ev(OPEN));
  await key(P, "Escape"); await saved(P);
  await close(P);
});

// (code comes into the board, and runs, only as the person saves it, wherever what was typed can't be shown in its item:
//  in the runner, and in a page where the board's code runs once the person has let it)
for (const [where, q] of [["in the runner", ""], ["unconfined, allowed", "&runner=0"]]) {
  const CODE = [{ id: "a", text: "words", x: 0, y: 0 }], C = { id: "c", title: "Cell", code: "print(1)", x: 340, y: 0 }, E = { id: "e", code: "print(5)", x: 340, y: 300 };
  const SAVE = `[...document.querySelectorAll('[data-sbb="say"] button')].find((x) => x.textContent === "Save")`, RUN = `document.querySelector("[data-sbb=runpaused]")`;
  const outs = (P) => P.ev(`window.sagebrush.board.outputs()`), out = async (P, id) => (await outs(P)).find((o) => o.id === id)?.output.trim();
  const shows = async (P, id, text) => { for (let i = 0; i < 240; i++) { if (await out(P, id) === text) return true; await sleep(250); } return false; };
  /** print(9), which somebody else put there: run in the runner; without it, held till the person lets it run */
  const theirs = async (P) => (q ? await seen(P, `!${RUN}.hidden`, 15_000) && (await sleep(1500), !(await out(P, "c"))) : shows(P, "c", "9"));
  const crash = async (P) => { void P.send("Page.crash").catch(() => {}); await sleep(300); await B.send("Target.closeTarget", { targetId: P.targetId }).catch(() => {}); };
  /** `text` typed over the field of item `id`, half a second in the note */
  const over = async (P, id, field, text) => { await write(P, id); await P.ev(`(document.querySelector(".board-editing ${field}").focus(), document.querySelector(".board-editing ${field}").select(), 1)`); await type(P, text); await sleep(500); };
  const start = async (more, nodes = []) => {
    const b = await make(nodes, more), P = await B.tab(), last = more.pages ? "#p2" : "";
    b.at += q;
    await open(P, { at: b.at + last });
    // (code the person has let run once is let run in the next board too)
    if (q && await seen(P, `!${RUN}.hidden`, 3000)) await P.ev(`(${RUN}.click(), 1)`);
    if (!(await shows(P, "c", "1"))) throw new Error("the board's own code didn't run: " + J(await outs(P)));
    await saved(P);
    return [b, P];
  };
  const TWO = { pages: [{ id: "p1", title: "1", nodes: CODE }, { id: "p2", title: "2", nodes: [C] }] };
  for (const [what, more, nodes, act, before, after] of [
    ["on another page", TWO, [], (P) => over(P, "c", ".be-code", "print(2)"), "1", "2"],
    ["on the page shown", {}, [...CODE, C], (P) => over(P, "c", ".be-code", "print(2)"), "1", "2"],
    ["taken out on another page", TWO, [], async (P) => { await over(P, "c", ".be-code", "x"); await P.ev(`(document.querySelector(".board-editing .be-code").select(), 1)`); await key(P, "Delete"); await sleep(500); }, "1", undefined],
    ["two at once", {}, [...CODE, C, E], (P) => over(P, "c", ".be-code", "print(2)"), "1", "2"],
    ["its item deleted", {}, [...CODE, C], (P) => over(P, "c", ".be-code", "print(2)"), undefined, "2"],
    ["its item deleted, only the title typed", {}, [...CODE, C], (P) => over(P, "c", ".be-title", "Mine"), undefined, "1"],
  ]) await part(`code waits ${where}, ${what}`, async () => {
    const name = `code typed, ${what}, ${where}`, typedIn = /taken out/.test(what) ? /code[\\"]+:null/ : /print\(2\)|Mine/;
    await forget();
    const [b, P0] = await start(more, nodes);
    let P = P0;
    await act(P);
    await crash(P);
    // (one page can leave two: a note left whose save failed, and the one open after it. The second with words beside its code)
    if (what === "two at once") await A.ev(`(() => { const k = Object.keys(localStorage).find((k) => k.startsWith(${J(KEPT)}) && /"board:/.test(k)), r = JSON.parse(localStorage.getItem(k)), l = JSON.parse(r.text); l.push({ id: "e", page: { at: 0 }, node: ${J(E)}, was: { code: "print(5)", text: null }, now: { code: "print(6)", text: "beside it" } }); localStorage.setItem(k, JSON.stringify({ ...r, text: JSON.stringify(l) })); })()`);
    if (/deleted/.test(what)) await b.agent(`(d) => { d.nodes = d.nodes.filter((n) => n.id !== "c"); }`);
    P = await B.tab(); await open(P, more.pages ? { at: b.at + "#p1" } : b, false);
    const offered = await seen(P, `!!${SAVE}`, 15_000); // (a crashed page may take a few seconds to be known as gone)
    if (before) await shows(P, "c", before);
    await sleep(2500);
    const now = await outs(P), d = J(await P.ev(`${S}.doc`)), clean = (o, t) => !o.some((x) => ["2", "6"].includes(x.output.trim())) && (o.find((x) => x.id === "c")?.output.trim() === before) && !/print\((2|6)\)|Mine|beside it/.test(t);
    ok(clean(now, d) && await P.ev(`${RUN}.hidden`), `${name}: not in the board, and nothing ran but the board's own`, [now, d.slice(0, 300)]);
    ok(offered && typedIn.test(J(await rows())) && (what !== "two at once" || /beside it/.test(J(await rows()))), `${name}: …it is kept whole, and Save offered`, [await P.ev(`document.querySelector('[data-sbb="say"]')?.innerText`), (await rows()).map((r) => r[1].slice(0, 300))]);
    const SHOWN = what === "two at once" ? ["print(2)", "beside it", "print(6)"] : /taken out/.test(what) ? ["Taken out:", "print(1)"] : /title/.test(what) ? ["Mine", "print(1)"] : ["print(2)"];
    ok(J(await P.ev(`[...document.querySelectorAll(".sbb-waits > *")].map((x) => x.textContent)`)) === J(SHOWN), `${name}: …and shown, all that would go in`, await P.ev(`document.querySelector(".sbb-waits")?.innerText`));
    if (what === "on another page") {
      const Q = await B.tab(); await open(Q, { at: b.at + "#p1" }, false); await sleep(4000);
      ok(!(await P.ev(`document.hidden && !${SAVE}`)) && !(await Q.ev(`!!${SAVE}`)) && clean(await outs(Q), J(await Q.ev(`${S}.doc`))), `${name}: …by one tab of two`, await outs(Q));
      await close(Q); await P.send("Page.bringToFront");
    }
    await P.send("Page.reload"); await again(P);
    if (what === "on another page") { await P.ev(`(() => { const s = document.querySelector('[data-sbb="pgsel"]'); s.value = "1"; s.dispatchEvent(new Event("change")); return 1; })()`); await P.until(`${S}.items.some((i) => i.id === "c")`, 10_000); }
    ok(await seen(P, `!!${SAVE}`, 15_000) && clean(await outs(P), J(await P.ev(`${S}.doc`))), `${name}: …so too after a reload${what === "on another page" ? ", on its own page" : ""}`, await outs(P));
    if (what === "on the page shown") {
      const press = async (at) => { const p = await P.ev(at); await P.send("Page.bringToFront"); for (const t of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type: t, ...p, button: "left", buttons: t === "mousePressed" ? 1 : 0, clickCount: 1 }); };
      const still = async () => { await sleep(1500); await saved(P); return clean(await outs(P), J([await P.ev(`${S}.doc`), await b.file()])) && await P.ev(`!!${SAVE} && !document.querySelector(".board-editing")`) && (await rows()).length === 1; };
      await press(`(() => { const r = window.board.el.getBoundingClientRect(); return { x: r.right - 40, y: r.top + 120 }; })()`);
      ok(await still(), `${name}: …a press on the empty board changes nothing`, [await outs(P), await P.ev(OPEN)]);
      await key(P, "Escape");
      ok(await still(), `${name}: …nor does Escape`, await outs(P));
      await P.ev(`(document.querySelector('[data-sbb="edit"]').getAttribute("aria-pressed") !== "true" && document.querySelector('[data-sbb="edit"]').click(), window.board.setCamera({ x: -120, y: -260, z: 1 }), window.board.render(), 1)`); await sleep(400);
      await write(P, "a"); await type(P, " more"); await key(P, "Escape"); await seen(P, `/more/.test(JSON.stringify(${S}.doc.nodes))`);
      ok(await still(), `${name}: …nor another item written in and left`, await outs(P));
      await P.send("Page.reload"); await again(P); await seen(P, `!!${SAVE}`, 15_000);
      ok(await still(), `${name}: …loaded a second time, the same`, await outs(P));
      await press(`(() => { const r = (${SAVE}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    } else await P.ev(`(${SAVE}?.click(), 1)`);
    const all = await shows(P, "c", after) && (what !== "two at once" || await shows(P, "e", "6") && (await node(P, "e")).text === "beside it");
    await saved(P); await sleep(700);
    ok(all && (/taken out/.test(what) ? !/print/.test(J(await b.file())) : typedIn.test(J(await b.file()))) && !(await rows()).length && !(await P.ev(`!!${SAVE}`)), `${name}: …saved, it's in the board and its file, and runs`, [await outs(P), await rows(), await P.ev(`document.querySelector('[data-sbb="say"]')?.innerText`)]);
    await close(P);
  });
  // (typed twice in one item before it was saved: the last goes in, by itself, and the first is shown beside it. What is shown
  //  is what goes in, word for word)
  const LABEL = "Typed before that, not saved with it:", shownNow = (P) => P.ev(`[...document.querySelectorAll(".sbb-waits > *")].map((x) => x.textContent)`);
  const empty = async (P) => { await write(P, "c"); await P.ev(`(document.querySelector(".board-editing .be-code").focus(), document.querySelector(".board-editing .be-code").select(), 1)`); await key(P, "Delete"); await sleep(500); };
  // (`own`: what the board has by then: its first save hadn't come, had come, or somebody else's is there)
  for (const [what, last, own, lost] of [
    ["a save that didn't come, and typed back", "print(1)", "print(1)"], ["a save that didn't come, and typed on", "print(3)", "print(1)"], ["a save that didn't come, and cleared", undefined, "print(1)"],
    ["a save that came late, and typed back", "print(1)", "print(2)"], ["a save that came late, and typed on", "print(3)", "print(2)"], ["a save that came late, and cleared", undefined, "print(2)"],
    ["the page gone twice", "print(3)", "print(1)", true], ["the page gone twice, and changed elsewhere", "print(3)", "print(9)", true],
  ]) await part(`code twice ${where}, ${what}`, async () => {
    const name = `code typed twice, ${what}, ${where}`, elsewhere = own === "print(9)", late = own === "print(2)", again2 = (P) => (last ? over(P, "c", ".be-code", last) : empty(P));
    await forget();
    let [b, P] = await start({}, [...CODE, C]);
    if (lost) {
      await over(P, "c", ".be-code", "print(2)"); await crash(P);
      P = await B.tab(); await open(P, b); await seen(P, `!!${SAVE}`, 15_000);
      await again2(P); await crash(P);
    } else {
      await A.ev(`(window.letGo = null, void navigator.locks.request("sagebrush-workspace", () => new Promise((r) => (window.letGo = r))), 1)`); await A.until(`!!window.letGo`);
      await over(P, "c", ".be-code", "print(2)"); await key(P, "Escape"); await P.until(`!document.querySelector(".board-editing") && /print\\(2\\)/.test(JSON.stringify(${S}.doc.nodes))`, 8000);
      await again2(P); await crash(P);
      await A.ev(`(window.letGo(), 1)`);
    }
    if (!lost || elsewhere) await b.agent(`(d) => { d.nodes.find((n) => n.id === "c").code = ${J(own)}; }`);
    P = await B.tab(); await open(P, b, false);
    const offered = await seen(P, `!!${SAVE}`, 15_000), box = await shownNow(P);
    const right = elsewhere ? box.length === 3 && /print\(3\)/.test(box[0]) && /print\(9\)/.test(box[0]) && !/2/.test(box[0]) && box[1] === LABEL && box[2] === "print(2)"
      : J(box) === J([...(last === undefined ? ["Taken out:", own] : last === own ? [] : [last]), ...(late ? [] : [LABEL, "print(2)"])]);
    ok(offered && await (elsewhere ? theirs(P) : shows(P, "c", /\d/.exec(own)[0])) && right && (await node(P, "c")).code === own, `${name}: shown, the last and what was before it, and nothing ran but the board's own`, [box, await outs(P), await rows()]);
    const goes = elsewhere ? box[0] : last;
    await P.ev(`(window.CODES = new Set(), setInterval(() => CODES.add(${S}.doc.nodes.find((n) => n.id === "c").code ?? ""), 5), ${SAVE}.click(), 1)`);
    const all = await seen(P, `!${SAVE}`) && (elsewhere ? await seen(P, `/print\\(3\\)/.test(${S}.doc.nodes.find((n) => n.id === "c").code)`) && (q ? theirs(P) : shows(P, "c", box[0].replace(/print\((\d)\)/g, "$1").replace(/\n+/g, "\n"))) : await shows(P, "c", last && /\d/.exec(last)[0]));
    await saved(P); await sleep(1000);
    const codes = await P.ev(`[...CODES]`);
    ok(all && find(await b.file(), "c").code === goes && !(await rows()).length && codes.every((x) => x === own || x === (goes ?? "")), `${name}: …saved with one press, just that is in the board and its file, and runs`, [codes, await b.file(), await rows()]);
    await close(P);
  });
  for (const [what, last] of [["cleared", undefined], ["typed on", "print(3)"]]) await part(`code twice ${where}, the page gone twice, pages added between, and ${what}`, async () => {
    const name = `code typed, the board given pages by another browser, then ${what}, ${where}`, codeOf = async () => (await P.ev(`JSON.stringify(${S}.doc)`)).match(/print\(\d\)/g);
    await forget();
    let [b, P] = await start({}, [...CODE, C]);
    await over(P, "c", ".be-code", "print(2)"); await crash(P);
    await b.agent(`(d) => { d.pages = [{ id: "page-1", title: "1", nodes: d.nodes, edges: d.edges ?? [] }, { id: "page-2", title: "2", nodes: [], edges: [] }]; delete d.nodes; delete d.edges; }`);
    P = await B.tab(); await open(P, b); await seen(P, `!!${SAVE}`, 15_000);
    await (last ? over(P, "c", ".be-code", last) : empty(P)); await crash(P);
    P = await B.tab(); await open(P, b, false);
    const offered = await seen(P, `!!${SAVE}`, 15_000), box = await shownNow(P);
    ok(offered && J(box) === J([...(last ? [last] : ["Taken out:", "print(1)"]), LABEL, "print(2)"]), `${name}: shown as one, the last of it`, [box, await rows()]);
    await P.ev(`(${SAVE}.click(), 1)`);
    const all = await seen(P, `!${SAVE}`); await saved(P); await sleep(1500);
    ok(all && J(await codeOf()) === J(last ? [last] : null) && find(await b.file(), "c").code === last && (!last || await shows(P, "c", "3")) && !(await outs(P)).some((o) => o.output.trim() === "2") && !(await rows()).length, `${name}: …and Save puts just that in, with one press`, [await codeOf(), await b.file(), await outs(P), await rows()]);
    await close(P);
  });
  await part(`code cleared, changed elsewhere, ${where}`, async () => {
    const name = `code cleared, and changed by another browser once the page was gone, ${where}`;
    await forget();
    let [b, P] = await start({}, [...CODE, C]);
    await empty(P); const kept = await rows(); await crash(P);
    await b.agent(`(d) => { d.nodes.find((n) => n.id === "c").code = "print(9)"; }`);
    P = await B.tab(); await open(P, b, false);
    const ran = await theirs(P); await sleep(3000); await saved(P);
    ok(/"code":null/.test(J(kept).replaceAll("\\", "")) && ran && (await node(P, "c")).code === "print(9)" && find(await b.file(), "c").code === "print(9)" && !(await P.ev(`!!${SAVE}`)), `${name}: the changed code is there, and in the file`, [kept, await outs(P), await b.file(), await shownNow(P)]);
    await close(P);
  });
  // (changed after it was shown, before Save, and while the first of two is being saved: what would go in is shown first)
  await part(`code changed ${where}`, async () => {
    const name = `code that waits, ${where}`;
    await forget();
    let [b, P] = await start({}, [...CODE, C, E]);
    await over(P, "c", ".be-code", "print(2)"); await crash(P);
    await A.ev(`(() => { const k = Object.keys(localStorage).find((k) => k.startsWith(${J(KEPT)}) && /"board:/.test(k)), r = JSON.parse(localStorage.getItem(k)), l = JSON.parse(r.text); l.push({ id: "e", page: { at: 0 }, node: ${J(E)}, was: { code: "print(5)" }, now: { code: "print(6)" } }); localStorage.setItem(k, JSON.stringify({ ...r, text: JSON.stringify(l) })); })()`);
    P = await B.tab(); await open(P, b, false); await seen(P, `!!${SAVE}`, 15_000); await shows(P, "c", "1");
    await b.agent(`(d) => { d.nodes.find((n) => n.id === "c").code = "print(9)"; }`);
    await seen(P, `${S}.doc.nodes.find((n) => n.id === "c").code === "print(9)"`, 15_000);
    await P.ev(`(${SAVE}.click(), 1)`); await sleep(1500);
    const box = await shownNow(P), d = J(await P.ev(`${S}.doc.nodes`));
    ok(box.length === 2 && /print\(2\)/.test(box[0]) && /print\(9\)/.test(box[0]) && box[1] === "print(6)" && !/print\((2|6)\)/.test(d), `${name}: the item changed elsewhere since it was shown: Save shows what would go in now, first`, [box, d]);
    await P.ev(`(${SAVE}.click(), void window.sagebrush.board.edit((d) => { d.nodes.find((n) => n.id === "e").code = "print(7)"; }), 1)`);
    await sleep(2500);
    // (the first is in as it was shown, or waits on: with the other's change, or after it)
    const box2 = await shownNow(P), c = (await node(P, "c")).code, e = (await node(P, "e")).code, cIn = c === box[0], eNext = box2.at(-1);
    ok((cIn ? box2.length === 1 : c === "print(9)" && box2.length === 2 && box2[0] === box[0]) && e === "print(7)" && /print\(6\)/.test(eNext) && /print\(7\)/.test(eNext), `${name}: …the second changed while the first goes in: that one is shown anew, not put in`, [box2, c, e]);
    await P.ev(`(${SAVE}?.click(), 1)`);
    await seen(P, `!${SAVE}`); await saved(P); await sleep(700);
    ok(find(await b.file(), "e").code === eNext && find(await b.file(), "c").code === box[0] && !(await rows()).length, `${name}: …and goes in as shown with the next press`, [await b.file(), await rows()]);
    await close(P);
  });
}

await part("code shown", async () => {
  // (as text, whatever it holds, and in a box of its own: long code scrolls in it, and the board stays in sight)
  await forget();
  const evil = `<img src=x onerror="window.EVIL=1"></script><script>window.EVIL=1</script>`, long = Array.from({ length: 2000 }, (_, i) => `x${i} = ${"1 + ".repeat(i % 50 ? 1 : 80)}${i}`).join("\n");
  const b = await make([{ id: "a", text: "words", x: 0, y: 0 }, { id: "c", code: "print(1)", x: 340, y: 0 }]);
  let P = await typeIn(b, "c", " "); await type(P, "x"); await sleep(500);
  void P.send("Page.crash").catch(() => {}); await sleep(300); await B.send("Target.closeTarget", { targetId: P.targetId }).catch(() => {});
  const put = (l) => A.ev(`(() => { const k = Object.keys(localStorage).find((k) => k.startsWith(${J(KEPT)}) && /"board:/.test(k)), r = JSON.parse(localStorage.getItem(k)); const t = JSON.parse(r.text)[0]; localStorage.setItem(k, JSON.stringify({ ...r, text: JSON.stringify(${J(l)}.map((code) => ({ ...t, now: { code } }))) })); })()`);
  await put([evil]);
  P = await B.tab(); await open(P, b, false);
  ok(await seen(P, `document.querySelector(".sbb-waits > pre")?.textContent === ${J(evil)}`, 15_000) && (await sleep(500), await P.ev(`window.EVIL === undefined && !document.querySelector(".sbb-waits > pre").childElementCount`)), "code with tags in it stands there as text, and does nothing", await P.ev(`document.querySelector(".sbb-waits")?.innerHTML.slice(0, 200)`));
  await close(P); await sleep(500); await put([long]);
  P = await B.tab();
  for (const [name, w, h] of [["wide", 1200, 800], ["on a phone", 390, 780]]) {
    await P.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
    await open(P, b, false);
    const there = await seen(P, `document.querySelector(".sbb-waits > pre")?.textContent.length === ${long.length}`, 15_000);
    const m = await P.ev(`(() => { const e = document.querySelector(".sbb-waits"), t = document.querySelector('[data-sbb="tour"]').getBoundingClientRect(), s = [...document.querySelectorAll('[data-sbb="say"] button')].find((x) => x.textContent === "Save").getBoundingClientRect(); e.scrollTop = 1e9; e.scrollLeft = 1e9; const at = document.elementFromPoint(s.left + s.width / 2, s.top + s.height / 2); return { box: e.clientHeight, all: e.scrollHeight, end: e.scrollTop > 1000, side: e.scrollLeft > 100, tour: t.height, left: t.left, right: innerWidth - t.right, page: document.documentElement.scrollWidth <= innerWidth, save: at?.textContent }; })()`);
    ok(there && m.box <= 190 && m.all > 10_000 && m.end && m.side && m.tour < h * 0.4 && m.left >= 0 && m.right >= 0 && m.page && m.save === "Save", `2,000 lines, ${name}: whole, scrolled in their box, Save and the board in sight`, m);
    if (process.env.PICTURES) { await P.ev(`(document.querySelector(".sbb-waits").scrollTo(0, 0), 1)`); const { data } = await P.send("Page.captureScreenshot", { format: "png" }); (await import("node:fs")).writeFileSync(join(process.env.PICTURES, `waits-${w}.png`), Buffer.from(data, "base64")); }
  }
  await close(P);
});

await part("code saved, another board", async () => {
  // (two wait, and another board is opened as they are being saved: neither goes into that one)
  await forget();
  const b = await make([{ id: "a", text: "words", x: 0, y: 0 }, { id: "c", code: "print(1)", x: 340, y: 0 }, { id: "e", code: "print(5)", x: 340, y: 300 }]);
  let P = await typeIn(b, "c", " + 2"); await sleep(500);
  void P.send("Page.crash").catch(() => {}); await sleep(300); await B.send("Target.closeTarget", { targetId: P.targetId }).catch(() => {});
  await A.ev(`(() => { const k = Object.keys(localStorage).find((k) => k.startsWith(${J(KEPT)}) && /"board:/.test(k)), r = JSON.parse(localStorage.getItem(k)), l = JSON.parse(r.text); l.push({ id: "e", page: { at: 0 }, node: { id: "e", code: "print(5)", x: 340, y: 300 }, was: { code: "print(5)" }, now: { code: "print(6)" } }); localStorage.setItem(k, JSON.stringify({ ...r, text: JSON.stringify(l) })); })()`);
  P = await B.tab(); await open(P, b, false); await seen(P, `document.querySelectorAll(".sbb-waits > pre").length === 2`, 15_000);
  await P.ev(`([...document.querySelectorAll('[data-sbb="say"] button')].find((x) => x.textContent === "Save").click(), window.sagebrush.board.load({ format: "sagebrush-board", version: 1, title: "Other", nodes: [{ id: "z", text: "another board", x: 0, y: 0 }], edges: [] }).then(() => 1))`);
  await seen(P, `${S}.doc.nodes.some((n) => n.id === "z")`); await sleep(2000);
  const d = J(await P.ev(`${S}.doc.nodes`));
  ok(/another board/.test(d) && !/print/.test(d), "two wait to be saved, and another board is opened meanwhile: neither goes into it", d);
  await close(P);
});

await part("elsewhere", async () => {
  await forget();
  for (const [what, change, test] of [
    ["another line of the note changed elsewhere", `(d) => { d.nodes.find((n) => n.id === "a").text = "first line, theirs\\n\\nlast line"; }`, (t) => t === "first line, theirs\n\nlast line MINE"],
    ["the same words changed elsewhere", `(d) => { d.nodes.find((n) => n.id === "a").text = "first line\\n\\nlast line, theirs"; }`, (t) => /last line MINE/.test(t) && /last line, theirs/.test(t)],
    ["the note deleted elsewhere", `(d) => { d.nodes = d.nodes.filter((n) => n.id !== "a"); }`, (t) => t === "first line\n\nlast line MINE"],
  ]) {
    const b = await make();
    let P = await typeIn(b, "a", " MINE");
    await sleep(500);
    void P.send("Page.crash").catch(() => {}); await sleep(300); await B.send("Target.closeTarget", { targetId: P.targetId }).catch(() => {});
    await b.agent(change);
    P = await B.tab(); await open(P, b, false);
    await sleep(2500);
    await P.ev(`window.focus(), 1`); await key(P, "Escape"); await sleep(500); await saved(P);
    const n = find(await b.file(), "a");
    ok(n && test(n.text), `${what} while the page was gone: both are there`, n);
    ok(!(await rows()).length, "…and nothing is left to put back", await rows());
    await close(P);
  }
  // (put back where the note can't be opened: on another page. One undo step)
  const b = await make([], { pages: [{ id: "p1", title: "1", nodes: NODES }, { id: "p2", title: "2", nodes: [{ id: "z", text: "zed", x: 0, y: 0 }] }] });
  let P = await typeIn(b, "b", " MINE");
  await sleep(500);
  void P.send("Page.crash").catch(() => {}); await sleep(300); await B.send("Target.closeTarget", { targetId: P.targetId }).catch(() => {});
  P = await B.tab(); await open(P, { at: b.at + "#p2" }, false);
  const there = await seen(P, `${S}.doc.pages[0].nodes.find((n) => n.id === "b").text === "a second note MINE"`);
  ok(there && (await P.ev(`location.hash`)).startsWith("#p2"), "opened on another page of the board: put into its note there, the page shown stays", [await P.ev(`location.hash`), await P.ev(`${S}.doc.pages[0].nodes.map((n) => n.text)`)]);
  await saved(P); await sleep(500);
  ok(!(await rows()).length && find(await b.file(), "b").text === "a second note MINE", "…and saved", await rows());
  await close(P);
});

await part("tabs", async () => {
  await forget();
  const b = await make();
  let P = await typeIn(b, "a", " ONE"), Q = await typeIn(b, "b", " TWO");
  await sleep(600);
  ok((await rows()).length === 2, "one board in two tabs, a note open in each: each kept", (await rows()).map((r) => r[1].slice(0, 200)));
  const R = await B.tab(); await open(R, b, false); await sleep(2200);
  ok((await R.ev(OPEN)) === null && !/ONE|TWO/.test(J((await R.ev(`${S}.doc`)).nodes)), "…a third tab takes neither: they are being written", await R.ev(OPEN));
  await close(R);
  for (const T of [P, Q]) void T.send("Page.crash").catch(() => {});
  await sleep(400);
  for (const T of [P, Q]) await B.send("Target.closeTarget", { targetId: T.targetId }).catch(() => {});
  // (a crashed page may take a few seconds to be known as gone)
  P = await B.tab(); await open(P, b, false); await seen(P, `/ONE|TWO/.test(${OPEN} ?? "")`, 15_000);
  Q = await B.tab(); await open(Q, b, false); await seen(Q, `/ONE|TWO/.test(${OPEN} ?? "")`, 15_000);
  // (a note open again in a tab that wasn't in front hasn't the focus)
  for (const T of [P, Q]) {
    await T.send("Page.bringToFront");
    // Give the second page the first one's write before leaving the note. Otherwise both saves can be over the same
    // revision, and the second is kept as a separate board.
    if (T === Q) { await T.until(`/ONE|TWO/.test(JSON.stringify(${S}.doc.nodes))`, 15_000); await saved(T); }
    await press(T); await key(T, "Escape"); await sleep(500); await saved(T);
  }
  const f = await b.file();
  ok(/ONE/.test(find(f, "a").text) && /TWO/.test(find(f, "b").text), "both tabs crashed, and opened again: both texts are on the board", [find(f, "a").text, find(f, "b").text, await P.ev(OPEN), await Q.ev(OPEN)]);
  await sleep(700);
  ok(!(await rows()).length, "…and nothing is left to put back", await rows());
  await close(P); await close(Q);
  // (the page that was writing goes only after the board was opened again: a crash may be known late)
  P = await typeIn(b, "a", " LATE"); await sleep(500);
  Q = await B.tab(); await open(Q, b, false); await sleep(2500);
  const before = await Q.ev(OPEN);
  void P.send("Page.crash").catch(() => {}); await sleep(300); await B.send("Target.closeTarget", { targetId: P.targetId }).catch(() => {});
  ok(before === null && await seen(Q, `/LATE/.test(${OPEN} ?? "")`, 12_000), "a page gone only after the board was opened again: its text comes then", [before, await Q.ev(OPEN)]);
  await close(Q);
});

await part("order", async () => {
  // (a text only put back is as old as it was: opened in another tab, it isn't newer than what was typed since)
  await forget();
  const b = await make(), at = async (w) => (await rows()).map((r) => JSON.parse(r[1])).find((r) => r.text.includes(w))?.at, gone = async (P) => { void P.send("Page.crash").catch(() => {}); await sleep(400); await B.send("Target.closeTarget", { targetId: P.targetId }).catch(() => {}); };
  await gone(await typeIn(b, "b", " ONE").then(async (P) => { await sleep(500); return P; }));
  const one = await at("ONE");
  await b.agent(`(d) => { d.nodes.find((n) => n.id === "b").title = "Titled"; }`);
  const P = await B.tab(); await open(P, b, false);
  ok(await seen(P, `/ONE/.test(${OPEN} ?? "")`) && (await sleep(1200), await at("ONE")) === one, "put back in a tab, and nothing typed there: kept as old as it was, also with the note changed elsewhere", [one, await at("ONE"), await P.ev(OPEN)]);
  const Q = await typeIn(b, "a", " TWO"); await sleep(500);
  await gone(Q); await gone(P);
  const R = await B.tab(); await open(R, b, false);
  ok(await seen(R, `/TWO/.test(${OPEN} ?? "")`), "…and what was typed later in another tab comes first", await R.ev(OPEN));
  await key(R, "Escape"); await sleep(600); await saved(R); await close(R);
  const T = await B.tab(); await open(T, b, false);
  ok(await seen(T, `/ONE/.test(${OPEN} ?? "")`), "…the older one the next time the board is opened", await T.ev(OPEN));
  await type(T, " THREE"); await sleep(600);
  ok((await at("THREE")) > one, "typed on in: newer", [one, await at("THREE")]);
  await key(T, "Escape"); await sleep(600); await saved(T); await close(T);
});

await part("kept before", async () => {
  // (what is kept of a page that is gone, made 40 days old, and said in part by a newer page: `f` changes the record)
  let last;
  const left = async (f) => {
    await forget();
    const b = (last = await make()), P = await typeIn(b, "b", " MINE");
    await seen(A, `Object.keys(localStorage).some((k) => k.startsWith(${J(KEPT)}) && localStorage[k].includes("MINE"))`);
    void P.send("Page.crash").catch(() => {}); await sleep(300); await B.send("Target.closeTarget", { targetId: P.targetId }).catch(() => {});
    await A.ev(`(() => { for (const k of Object.keys(localStorage)) if (k.startsWith(${J(KEPT)})) { const r = JSON.parse(localStorage[k]); (${f})(r); localStorage[k] = JSON.stringify(r); } return 1; })()`);
    const Q = await B.tab(); await open(Q, b, false);
    return Q;
  };
  let P = await left(`(r) => { r.at -= 40 * 86400000; }`);
  ok(await seen(P, `/a second note MINE/.test(${OPEN} ?? "")`, 20_000), "typed 40 days ago, and never shown since: the note is open with it", [await P.ev(OPEN), await rows()]);
  await close(P);
  P = await left(`(r) => { const l = JSON.parse(r.text); l[0].now.caption = "NEWER"; l[0].was.caption = null; l.push({ kind: "ink", strokes: [1] }); r.text = JSON.stringify(l); r.later = 5; }`);
  ok(await seen(P, `/a second note MINE/.test(${OPEN} ?? "")`, 20_000), "a field a newer page kept with it: the note is open with what was typed in the others", await P.ev(`${S}.doc.nodes`));
  await key(P, "Escape"); await sleep(600); await saved(P); await sleep(700);
  const its = (r) => r.length === 1 && r[0].later === 5 && (([n, ink, ...more]) => n.id === "b" && J(n.now) === '{"caption":"NEWER"}' && J(ink) === '{"kind":"ink","strokes":[1]}' && !more.length)(JSON.parse(r[0].text)), kept = async () => (await rows()).map((x) => JSON.parse(x[1]));
  let r = await kept();
  ok((await node(P, "b")).text === "a second note MINE" && its(r), "…the board has it once the note is left, and what this page can't read is still kept, by itself", r);
  await P.ev(`document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true })), 1`); await P.until(`!/MINE/.test(JSON.stringify(${S}.doc.nodes))`, 5000); await saved(P);
  await close(P); P = await B.tab(); await open(P, last, false); await sleep(4000);
  r = await kept();
  ok((await node(P, "b")).text === "a second note" && (await P.ev(OPEN)) === null && its(r), "…taken back, and the board opened again: it stays taken back, and the other kept", [await P.ev(OPEN), r]);
  await close(P);
  await forget();
});

await part("given up", async () => {
  // (a note deleted in it, or its words undone, cut or deleted right after it's left, while the board's save still waits:
  //  the page crashing at once brings none of it back. The save waits for the files' lock, as with another tab writing)
  const undo = (P) => P.ev(`document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true })), 1`), crash = async (P) => { void P.send("Page.crash").catch(() => {}); await sleep(300); await B.send("Target.closeTarget", { targetId: P.targetId }).catch(() => {}); };
  const hold = async () => { await A.ev(`(window.letGo = null, void navigator.locks.request("sagebrush-workspace", () => new Promise((r) => (window.letGo = r))), 1)`); await A.until(`!!window.letGo`); return () => A.ev(`(window.letGo(), 1)`); };
  const gone = (P, id) => P.until(`!JSON.stringify(${S}.doc.nodes).includes('"id":${J(id)}')`, 5000);
  const WAYS = {
    "deleted in the note": async (P) => { await P.ev(`document.querySelector(".ip-bar .ip-delete").click(), 1`); await gone(P, "b"); },
    "left, and undone": async (P) => { await key(P, "Escape"); await P.until(`/MINE/.test(JSON.stringify(${S}.doc.nodes))`, 5000); await undo(P); await P.until(`!/MINE/.test(JSON.stringify(${S}.doc.nodes))`, 5000); },
    "undone while it's written": async (P) => { await undo(P); await P.until(`!document.querySelector(".board-editing") && !/MINE/.test(JSON.stringify(${S}.doc.nodes))`, 5000); },
    "left, selected and deleted": async (P) => { await key(P, "Escape"); await P.until(`/MINE/.test(JSON.stringify(${S}.doc.nodes))`, 5000); await key(P, "Delete"); await gone(P, "b"); },
    "left, selected and cut": async (P) => { await key(P, "Escape"); await P.until(`/MINE/.test(JSON.stringify(${S}.doc.nodes))`, 5000); await P.ev(`(document.dispatchEvent(new ClipboardEvent("cut", { bubbles: true, cancelable: true, clipboardData: new DataTransfer() })), 1)`); await gone(P, "b"); },
    "left, and an earlier version put back": async (P) => {
      await key(P, "Escape"); await P.until(`/MINE/.test(JSON.stringify(${S}.doc.nodes))`, 5000);
      await P.ev(`document.querySelector('[data-sbb="timetravel"]').onclick(), 1`); await P.until(`!document.querySelector('[data-sbb="tt"]').hidden && Number(document.querySelector('[data-sbb="ttslider"]').max) > 0`, 8000);
      await P.ev(`(() => { const s = document.querySelector('[data-sbb="ttslider"]'); s.value = "0"; s.dispatchEvent(new Event("input", { bubbles: true })); return 1; })()`);
      await P.until(`!document.querySelector('[data-sbb="ttrevert"]').disabled`, 5000); await sleep(200);
      await P.ev(`document.querySelector('[data-sbb="ttrevert"]').click(), 1`); await P.until(`!/MINE/.test(JSON.stringify(${S}.doc.nodes))`, 5000);
    },
    "a new board instead": async (P) => { await P.ev(`window.sagebrush.board.load({ format: "sagebrush-board", version: 1, title: "Other", nodes: [{ id: "z", text: "another board", x: 0, y: 0 }], edges: [] }).then(() => 1)`); await gone(P, "b"); },
  };
  for (const [how, f] of Object.entries(WAYS)) for (const held of [false, true]) {
    await forget();
    const b = await make(), P = await typeIn(b, "b", " MINE");
    await seen(A, `Object.keys(localStorage).some((k) => k.startsWith(${J(KEPT)}) && localStorage[k].includes("MINE"))`);
    const letGo = held ? await hold() : null;
    await f(P);
    const kept = (await rows()).length;
    if (!held) await saved(P);
    await crash(P); if (letGo) await letGo();
    const Q = await B.tab(); await open(Q, b, false); await sleep(2500); await saved(Q);
    const at = JSON.stringify([await Q.ev(OPEN), await b.file()]);
    ok(kept === 0 && !/MINE/.test(at) && (held || !/deleted|cut/.test(how) || !find(await b.file(), "b")), `${how}, and the page crashed ${held ? "before that was saved" : "at once"}: none of it is back`, [kept, at.slice(0, 500)]);
    await close(Q);
  }
  // (left, and nothing else: kept till the board is saved, so the crash then loses nothing)
  await forget();
  const b = await make(), P = await typeIn(b, "b", " MINE"); await sleep(500);
  const letGo = await hold(); await key(P, "Escape"); await P.until(`/MINE/.test(JSON.stringify(${S}.doc.nodes))`, 5000); await sleep(600);
  const kept = (await rows()).length; await crash(P); await letGo();
  const Q = await B.tab(); await open(Q, b, false);
  // (in the note open again, or in the board, which keeps an edit whose save waits)
  ok(kept === 1 && await seen(Q, `/MINE/.test((${OPEN} ?? "") + JSON.stringify(${S}.doc.nodes))`), "only left, and the page crashed before the board was saved: there again", [kept, await Q.ev(OPEN), await Q.ev(`${S}.doc.nodes`)]);
  await close(Q);
});

await part("beside", async () => {
  await forget();
  const b = await make(), at = `${origin}/beside.html?${b.at}&embed=1`, F = `document.querySelector("iframe")?.contentWindow`, up = (P) => P.until(`${F}?.sagebrush?.board?.snapshot?.()?.items?.length > 0`, 60_000);
  const its = (x) => `((document) => ${x})(${F}.document)`;
  let P = await typeIn(b, "b", " MINE");
  await sleep(500);
  void P.send("Page.crash").catch(() => {}); await sleep(300); await B.send("Target.closeTarget", { targetId: P.targetId }).catch(() => {});
  P = await B.tab();
  await P.send("Page.bringToFront"); await P.send("Page.navigate", { url: at });
  await P.until(`!!document.querySelector("textarea")`); await P.ev(`(document.querySelector("textarea").focus(), 1)`); await up(P);
  ok(await seen(P, `/a second note MINE/.test(${its(`document.querySelector(".board-editing")?.innerText`)} ?? "")`), "a board beside a chat: the note is open again there with what was typed", await P.ev(its(`document.querySelector(".board-editing")?.innerText`)));
  ok(await P.ev(`!${F}.document.querySelector(".ip-bar")?.getClientRects().length`), "the recovered note shows no editing toolbar while the chat has focus");
  await sleep(800);
  await type(P, "to the agent");
  ok((await P.ev(`document.querySelector("textarea").value`)) === "to the agent", "…and what the person writes meanwhile stays where they write it", await P.ev(`document.activeElement.tagName`));
  await P.send("Page.reload"); await sleep(500); await up(P);
  ok(await seen(P, `/a second note MINE/.test(${its(`document.querySelector(".board-editing")?.innerText`)} ?? "")`), "…also after a reload, not left yet");
  await close(P);
});

await part("whose", async () => {
  await forget();
  const b = await make(), mark = (of) => A.ev(`(() => { const [k] = Object.keys(localStorage).filter((k) => k.startsWith(${J(KEPT)})); const r = JSON.parse(localStorage.getItem(k)); r.of = ${J(of)}; localStorage.setItem(k, JSON.stringify(r)); return k; })()`);
  let P = await typeIn(b, "b", " SECRET");
  await sleep(600);
  void P.send("Page.crash").catch(() => {}); await sleep(300); await B.send("Target.closeTarget", { targetId: P.targetId }).catch(() => {});
  await mark("0".repeat(64));
  P = await B.tab(); await open(P, b, false); await sleep(2500);
  ok(!/SECRET/.test(await P.ev(`document.documentElement.innerText`)) && (await P.ev(OPEN)) === null && (await rows()).length === 1, "what another account typed isn't shown, and stays kept for that account", [await P.ev(OPEN), (await rows()).length]);
  await close(P); await forget();
});

await part("full", async () => {
  await forget();
  const b = await make(), fill = (P) => P.ev(`(() => { for (const s of [localStorage]) for (let n = 1 << 20; n > 8; n = Math.floor(n / 2)) for (;;) try { s.setItem("fill" + Math.random(), "x".repeat(n)); } catch { break; } return 1; })()`);
  let P = await B.tab(); await open(P, b); await write(P, "b"); await fill(P); await key(P, "End", 2); await type(P, " MINE"); await sleep(700);
  P = await HOW.reload(P);
  ok(await seen(P, `/a second note MINE/.test(${OPEN} ?? "")`), "this browser's storage full: kept in the tab, and there after a reload", [await P.ev(OPEN), await P.ev(`Object.keys(sessionStorage)`)]);
  // (the tab's too: said)
  await P.ev(`(() => { for (let n = 1 << 20; n > 8; n = Math.floor(n / 2)) for (;;) try { sessionStorage.setItem("fill" + Math.random(), "x".repeat(n)); } catch { break; } return 1; })()`);
  await type(P, " AND MORE ".repeat(20));
  ok(await seen(P, `/no room to keep/.test(document.body.innerText)`), "the tab's full too: said", (await P.ev(`document.querySelector('[data-sbb="say"]')?.innerText`)));
  await P.ev(`(() => { for (const s of [localStorage, sessionStorage]) for (const k of Object.keys(s)) if (k.startsWith("fill")) s.removeItem(k); return 1; })()`);
  await key(P, "Escape"); await saved(P);
  ok(/MINE.*AND MORE/s.test(find(await b.file(), "b").text), "…and all of it saved once there's room and the note is left", find(await b.file(), "b").text);
  const inTab = `Object.keys(sessionStorage).filter((k) => /"board:/.test(k))`;
  await seen(P, `!${inTab}.length`);
  ok(!(await rows()).length && !(await P.ev(inTab)).length, "…nothing left to put back", [await rows(), await P.ev(inTab)]);
  await close(P);
});

await part("random", async () => {
  await forget();
  const seed = Number(process.env.SEED ?? 1), RUNS = Number(process.env.RUNS ?? 12);
  let x = seed * 7919 + 1; const rnd = (n) => { x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff; return (x >> 8) % n; };
  const WORDS = ["plan", "déjà", "$x^2$", "你好", "**bold**", "`code`", "- item", "<b>", "\\\\", "\"q\"", "end.", "🙂", "a|b", "#tag", "1. one"];
  const b = await make([{ id: "n", text: "start", x: 0, y: 0 }, { id: "m", text: "other", x: 400, y: 0 }]);
  const lost = []; let most = 0;
  for (let run = 0; run < RUNS; run++) {
    let P = await B.tab(); await open(P, b); await sleep(300);
    // (one put back by the opening is left first)
    if (await P.ev(`!!document.querySelector(".board-editing")`)) { await key(P, "Escape"); await sleep(400); }
    const id = rnd(4) ? "n" : "m";
    await write(P, id); await key(P, "End", 2);
    // (each word with the time it was in the page: a crash loses none older than half a second)
    const typed = [], end = Date.now() + 200 + rnd(2500);
    for (let i = 0; Date.now() < end; i++) { const w = `w${run}x${i}`; await type(P, ` ${w}${rnd(3) ? "" : " " + WORDS[rnd(WORDS.length)]}`); typed.push([w, Date.now()]); if (!rnd(12)) { await key(P, "Escape"); await sleep(50 + rnd(300)); await write(P, id); await key(P, "End", 2); } await sleep(rnd(120)); }
    const at = Date.now();
    if (rnd(4)) { void P.send("Page.crash").catch(() => {}); await sleep(300); await B.send("Target.closeTarget", { targetId: P.targetId }).catch(() => {}); }
    else await B.send("Target.closeTarget", { targetId: P.targetId });
    P = await B.tab(); await open(P, b, false); await sleep(1200);
    const has = (await P.ev(OPEN) ?? "") + J(await P.ev(`${S}.doc.nodes`));
    for (const [w, t] of typed) if (!new RegExp(`${w}(?!\\d)`).test(has)) { most = Math.max(most, at - t); if (at - t > 500) lost.push([run, w, at - t]); }
    await P.ev(`window.focus(), 1`); await key(P, "Escape"); await sleep(400); await saved(P);
    await close(P);
  }
  ok(!lost.length, `${RUNS} times (seed ${seed}) a page crashed or was closed in the middle of typing: every word older than half a second is there (the newest lost: ${most} ms)`, lost.slice(0, 10));
  const f = await b.file(), all = J(f.nodes), twice = [...all.matchAll(/w\d+x\d+/g)].map((m) => m[0]).filter((w, i, l) => l.indexOf(w) !== i);
  ok(!twice.length && f.nodes.length === 2, "…and none is there twice, nor any note", twice.slice(0, 10));
  ok(!(await rows()).length, "…and nothing is left to put back", await rows());
});

await B.close(); site.stop(true); dist.kill("SIGKILL");
done();
