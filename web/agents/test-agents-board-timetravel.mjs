// ci: web-artifacts.1 order=61 runner=bun chrome
// TimeTravel of a whiteboard open beside a chat (page/place-board.ts, web/timetravel/board-form.ts): a host's, in two
// browsers paired with it, over a real host: each change a version; the board as it was, in the frame boards are
// shown in, its code not run; put back into the file as a new version, with all the file has that the board doesn't show; an
// agent's change; a host that is away; a rename. And one of this browser's own, whose versions its own page shows. First the
// form its history has, without a page.
//   (build web/dist first: SAGEBRUSH_AGENTS=1 bun web/build.ts)
//   CHROME=google-chrome bun web/agents/test-agents-board-timetravel.mjs        (SHOTS=folder: pictures)
import "../own-home.mjs";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { hostAgain, ok, openPage, sleep, suite } from "./notebook-behind-rig.mjs";
import { on, proj, put } from "./host-timetravel-rig.mjs";
import { createImmerDbCodec, PatchHistory } from "../notebook/patch-history.js";
import { TextLog } from "../timetravel/log.ts";
import { BOARD } from "../timetravel/board-form.ts";
import { BoardHistory } from "../board/history.ts";
import { asWas } from "./page/place-board.ts";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAXklEQVR4nA3JIQEAQQhFQZKgCUEI9Cb5SdAvBCHQJLobO2aGG2k8Q0YbY5xhFniQwQsUdDDBxR+FF1m8QkUXU1z9IVykeEKixYjTH+CQ8EDQMHD8sfiSy1u09DLLLR+InURxBXkSbQAAAABJRU5ErkJggg==", PIC = "i" + "ab".repeat(16), SRC = "data:image/png;base64," + PNG;
const board = (nodes, more = {}) => JSON.stringify({ format: "sagebrush-board", version: 1, title: "Plan", nodes, edges: [], ...more }, null, 1) + "\n";
const PLAN = board([{ id: "a", kind: "note", text: "The first words.", x: 0, y: 0 }, { id: "b", kind: "note", text: "Another note.", x: 420, y: 0 }, { id: "c", kind: "note", code: "print(6 * 7)", x: 0, y: 260 }],
  { edges: [{ id: "mine", from: "a", to: "b" }], images: { [PIC]: { w: 8, h: 6, src: SRC } }, mode: "python" });

/** A picture of one colour, `w` by `h`. */
const large = (w, h) => {
  const part = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, "latin1"); data.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 0, 0, 0, 0], 8);
  return "data:image/png;base64," + Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), part("IHDR", head), part("IDAT", deflateSync(Buffer.alloc((w + 1) * h, 90))), part("IEND", Buffer.alloc(0))]).toString("base64");
};

// ---- its history, without a page
{
  const store = () => { const rows = []; return { rows, loadInitial: async () => ({ patches: structuredClone(rows), hasMore: false }), append(env) { rows.push(structuredClone(env)); return true; }, subscribe: () => () => {}, async clear() { rows.length = 0; } }; };
  const mod = { PatchHistory, createImmerDbCodec }, shelf = store(), log = await new TextLog(mod, shelf, BOARD).init(), J = JSON.parse;
  const edit = (t, f) => { const d = J(t); f(d); return JSON.stringify(d, null, 1) + "\n"; };
  log.begin(PLAN, null);
  const one = edit(PLAN, (d) => { d.nodes[0].text = "Other words."; }), two = edit(one, (d) => { d.nodes[1].x = 500; });
  log.typed(one, PLAN); log.typed(two, one); log.typed(two, two); log.typed(JSON.stringify(J(two)), two);
  const vs = log.versions(), at = (i) => J(log.textAt(vs[i].time));
  ok("BT-versions", vs.length === 3 && at(0).nodes[0].text === "The first words." && at(1).nodes[0].text === "Other words." && at(1).nodes[1].x === 420 && at(2).nodes[1].x === 500, "each change is a version; the same board written in another way is none", vs.length);
  ok("BT-whole", JSON.stringify(at(0).edges) === JSON.stringify([{ from: "a", to: "b", id: "mine" }]) && at(0).images[PIC].src === SRC && at(0).nodes[2].code === "print(6 * 7)" && at(0).mode === "python", "with its code, its pictures, and an edge's own name", at(0));
  ok("BT-small", JSON.stringify(shelf.rows[2]).length < 900, "a note moved is a small patch, whatever pictures the board has", JSON.stringify(shelf.rows[2]).length);
  log.came("{ half a boa", { elsewhere: true }); log.came("", { elsewhere: true });
  ok("BT-not", log.versions().length <= 4 && J(log.textAt(log.versions()[2].time)).nodes.length === 3, "a file that isn't a board for a moment makes no version of its own", log.versions().length);
  log.came(two, { elsewhere: true });
  const mine = edit(two, (d) => { d.nodes[0].text = "Mine."; }), theirs = edit(two, (d) => { d.nodes[1].text = "Theirs."; });
  log.came(theirs, { elsewhere: true }); log.typed(mine, two);
  const both = J(log.head());
  ok("BT-merged", both.nodes[0].text === "Mine." && both.nodes[1].text === "Theirs.", "made on an older one than the last: both sides' changes are in it", both.nodes);
  const own = await new BoardHistory(mod, shelf).init(), d = own.docAt(own.versions()[0].time);
  ok("BT-one-history", d.nodes[0].text === "The first words." && d.edges[0].id === "mine" && own.versions().length === log.versions().length, "the board's own page reads the same history", d);
  const now = edit(two, (x) => { x.tools = ["note"]; x.images[PIC].src = SRC; }), bare = edit(log.textAt(vs[0].time), (x) => { delete x.images[PIC].src; }), back = asWas(bare, now);
  ok("BT-as-was", J(back).tools[0] === "note" && J(back).images[PIC].src === SRC && J(back).nodes[0].text === "The first words." && back.endsWith("}\n"), "put back: the file's toolbar as it is, and a picture that the version only names", J(back));
  // (a version keeps no field that is null: history.ts keptRecord)
  const unknown = asWas(board([{ id: "a", kind: "note", text: "before" }], { edges: [{ from: "a", to: "b" }] }), board([{ id: "a", kind: "note", text: "after", detail: "new", assignee: null, due: { on: null } }, { id: "b", kind: "note", text: "since", who: 1 }], { owner: null, edges: [{ from: "a", to: "b", seen: null }] }));
  ok("BT-as-was-fields", JSON.stringify(J(unknown).nodes) === JSON.stringify([{ id: "a", kind: "note", text: "before", assignee: null, due: { on: null } }]) && J(unknown).owner === null && J(unknown).edges[0].seen === null, "…and what the file says of a note, an edge or itself that this editor doesn't know of; what it does know is as the version has it", J(unknown));
}

const WIDE = "i" + "cd".repeat(16);
put("asked.board.json", board([{ id: "a", kind: "note", text: "One.", x: 0, y: 0, assignee: null }, { id: "q", kind: "ask", input: "check", text: "Agreed?", answer: false, x: 0, y: 200 }, { id: "p", kind: "note", image: WIDE, x: 500, y: 0 }], { images: { [WIDE]: { w: 2000, h: 2000, src: large(2000, 2000) } } }));
put("plan.board.json", JSON.stringify({ ...JSON.parse(PLAN), tools: ["note"] }, null, 1) + "\n"); put("plain.md", "# Plain\n");

await suite(async (first) => {
  const A = on(first), B = on(await openPage(true));
  await A.frameCalls(); await B.frameCalls();
  const disk = (n = "plan.board.json") => JSON.parse(readFileSync(join(proj, n), "utf8")), told = async (f, ms = 10000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) try { if (f(disk())) return true; } catch {} return false; };
  const EDIT = `location.pathname === "/frame/board/" && !/look=1/.test(location.search) && window.sagebrushEdit && !sagebrushEdit.isEnded && sagebrush.board.snapshot()?.doc?.nodes`, LOOK = `location.pathname === "/frame/board/" && /look=1/.test(location.search) && window.sagebrush?.board?.snapshot()?.doc?.nodes`;
  const wait = async (f, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) { const r = await f().catch(() => null); if (r) return r; } return null; };
  const change = async (P, js) => { await wait(() => P.inFrame(EDIT, "true")); await P.inFrame(EDIT, `sagebrush.board.edit((d) => { ${js} }).then(() => true)`); await sleep(900); };
  const looks = (P, x) => P.inFrame(LOOK, x), words = (P) => looks(P, `sagebrush.board.snapshot().doc.nodes.map((n) => n.text ?? n.code).join("|")`), wordsAre = (P, re) => wait(async () => re.test(await words(P)));
  const T = (s) => `document.querySelector("#artifacts .pane-host:not([hidden]) .tt-panel:not([hidden])")?.querySelector(${JSON.stringify(s)})`;
  const revert = (P) => P.press(`[...document.querySelectorAll("#artifacts .pane-host:not([hidden]) .tt-panel:not([hidden]) button")].find((b) => b.textContent === "Revert to this version")`);

  // ---- a host's whiteboard
  await A.openFile("plan.board.json"); await wait(() => A.inFrame(EDIT, "true"));
  await change(A, `d.nodes[0].text = "Second words.";`); await change(A, `d.nodes[1].x = 520;`);
  ok("BT-sent", await told((d) => d.nodes[1].x === 520) && await A.all("/proj/plan.board.json") === 3, "each change to a whiteboard on a host is a version", [await A.kept(), await A.sent()]);
  ok("BT-one-place", (await A.kept(["sagebrush-board-history"]))["/proj/plan.board.json"] === 3 && !(await A.kept(["sagebrush-history"]))["/proj/plan.board.json"], "…kept in this browser where the board's own page keeps them", await A.kept(["sagebrush-history"]));
  await A.travel();
  ok("BT-panel", await A.many() === 3 && await wordsAre(A, /^Second words\.\|/), "⋯ has TimeTravel, and it shows the board", [await A.info(), await words(A).catch(String)]);
  await A.shot("board"); await A.dark(true); await A.shot("board-dark"); await A.dark(false);
  await looks(A, `(window.__same = 1)`); await A.older(); await A.older();
  ok("BT-older", await wordsAre(A, /^The first words\.\|Another note\./) && await looks(A, `window.__same === 1`), "stepping back shows it as it was, in the same frame", [await A.info(), await words(A).catch(String)]);
  ok("BT-no-code", await looks(A, `sagebrush.board.outputs().then((o) => !JSON.stringify(o).includes("42") && !['edit', 'filebtn', 'menubtn'].some((x) => document.querySelector('[data-sbb="' + x + '"]').offsetParent))`), "its code is shown, not run, and nothing can be changed on it", await looks(A, `sagebrush.board.outputs()`));
  await A.shot("board-first");
  await A.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await A.shot("board-narrow");
  await A.send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  await revert(A);
  ok("BT-revert", await told((d) => d.nodes[0].text === "The first words." && d.nodes[1].x === 420 && d.edges[0].id === "mine" && d.images[PIC].src === SRC && d.tools?.join() === "note"), "put back: the file has it, with its picture, its toolbar and what the board doesn't show", disk());
  ok("BT-revert-shown", await wait(() => A.inFrame(EDIT, `sagebrush.board.snapshot().doc.nodes[0].text === "The first words."`)) && await A.ev(`!${T(".tt-bar")}`), "…and the board shows it, to go on from");
  ok("BT-revert-version", await A.all("/proj/plan.board.json") === 4, "…as a new version", await A.kept());

  // ---- the other browser, and an agent on the host
  await B.openFile("plan.board.json"); await change(B, `d.nodes.push({ id: "z", kind: "note", text: "From B.", x: 0, y: 500 });`); await B.all("/proj/plan.board.json");
  await B.travel();
  const last = [await B.info(), await wait(() => wordsAre(B, /From B\./)) && await words(B)]; await B.older();
  ok("BT-each", await B.many() === 2 && /From B\./.test(last[1]) && await wordsAre(B, /^The first words\.\|Another note\.\|print\(6 \* 7\)$/), "another browser has its own: the board as it was opened there, and what was changed there", [last, await B.info(), await words(B).catch(String)]);
  await B.leave();
  put("plan.board.json", JSON.stringify(JSON.parse(board([{ id: "a", kind: "note", text: "An agent wrote this.", x: 0, y: 0 }]))));
  ok("BT-agent", await wait(() => A.inFrame(EDIT, `sagebrush.board.snapshot().doc.nodes[0].text === "An agent wrote this."`)), "an agent's change comes into the board");
  await A.travel(); await wait(() => wordsAre(A, /^An agent wrote this\.$/));
  ok("BT-agent-version", /changed elsewhere/.test(await A.info()) && await words(A) === "An agent wrote this.", "…and is a version, said as such", await A.info());
  ok("BT-agent-same", await A.ev(`[...document.querySelectorAll("#artifacts .pane-host:not([hidden]) .tt-panel:not([hidden]) button")].find((b) => b.textContent === "Revert to this version").disabled`), "…the file as it is, though written another way: nothing to go back to");
  await A.leave();

  // ---- from the board's own menu
  await A.inFrame(EDIT, `(document.querySelector('[data-sbb="menubtn"]').click(), true)`);
  await sleep(300); // (laid out, on a busy machine too)
  const item = await A.inFrame(EDIT, `(() => { const b = document.querySelector('[data-sbb="timetravel"]').getBoundingClientRect(); return b.width ? [b.x + b.width / 2, b.y + b.height / 2] : null; })()`);
  const box = await A.ev(`(() => { const r = [...document.querySelectorAll("#artifacts iframe.board-frame")].find((f) => f.offsetParent).getBoundingClientRect(); return [r.x, r.y]; })()`);
  await A.shot("board-menu");
  if (item) for (const type of ["mousePressed", "mouseReleased"]) await A.send("Input.dispatchMouseEvent", { type, x: box[0] + item[0], y: box[1] + item[1], button: "left", clickCount: 1 });
  ok("BT-own-menu", !!item && await A.infoIs(/^Version/), "the board's own ⋯ has TimeTravel too, and it's the same", item);
  await A.leave();

  // ---- the host away, and a rename
  await hostAgain(async () => { await change(A, `d.nodes[0].text = "Written while the host was away.";`); await sleep(500); });
  await A.online(); await B.online();
  const n = await A.all("/proj/plan.board.json", 40000);
  ok("BT-away", n >= 6 && await told((d) => d.nodes[0].text === "Written while the host was away."), "written while the host was away: a version at once", [n, await A.kept(), await A.sent()]);
  await A.rename(A.row("plan.board.json"), "renamed.board.json"); await A.until(`!!${A.row("renamed.board.json")}`, 10000); await sleep(1500);
  await A.openFile("renamed.board.json"); await A.travel();
  ok("BT-renamed", await A.manyAre(n) && (await A.kept())["/proj/renamed.board.json"] >= n, "renamed: its versions go along", [n, await A.info(), await A.kept()]);
  await A.leave();

  // ---- a question, a large picture, and a version that takes a while to be drawn
  await A.openFile("asked.board.json"); await wait(() => A.inFrame(EDIT, "true"));
  await change(A, `d.nodes[0].text = "Two.";`); await change(A, `d.nodes[0].text = "Three.";`);
  await A.travel(); await wordsAre(A, /^Three\./); await A.older(); await wordsAre(A, /^Two\./);
  const off = `[...document.querySelectorAll("#artifacts .pane-host:not([hidden]) .tt-panel:not([hidden]) button")].find((b) => b.textContent === "Revert to this version").disabled`;
  const box1 = `document.querySelector('.board-ask input[type="checkbox"]')`, asked = await wait(() => looks(A, `(${box1} && ({ off: ${box1}.disabled, on: (${box1}.click(), ${box1}.checked) }))`));
  ok("BT-look-only", asked?.off === true && asked.on === false, "a question on a board as it was can't be answered", asked);
  await A.until(`!(${off})`, 10000);
  const pictures = () => looks(A, `[Object.keys(sagebrush.board.snapshot().doc.images ?? {}).length, sagebrush.board.snapshot().doc.nodes.some((n) => n.image)]`);
  let left = await pictures(), looked = 0;
  for (; looked < 26 && left[0] === 1; looked++) { const up = looked % 2 === 1; await A.press(T(`button[title="${up ? "Newer" : "Older"} version"]`)); await wordsAre(A, up ? /^Two\./ : /^One\./); left = await pictures(); }
  ok("BT-look-picture", looked === 26 && left[0] === 1 && left[1], "back and forth 26 times: its picture of 2000 by 2000 is still there", [looked, left]);
  // (its picture's bytes are read before it's drawn: that waits here)
  await looks(A, `(() => { const d = crypto.subtle.digest.bind(crypto.subtle); crypto.subtle.digest = async (...a) => { if (window.__slow) await window.__slow; return d(...a); }; window.__slow = new Promise((r) => { window.__go = () => { window.__slow = null; r(); return true; }; }); return true; })()`);
  await A.older(); await A.infoIs(/^Version 1 of 3/); await sleep(600);
  const slow = [await A.ev(off), await words(A)];
  await revert(A); await sleep(900); // (as somebody who had it under the finger)
  ok("BT-look-slow", slow[0] === true && /^Two\./.test(slow[1]) && disk("asked.board.json").nodes[0].text === "Three.", "a version that isn't drawn yet: Revert is off, and does nothing", [slow, disk("asked.board.json").nodes[0].text]);
  await looks(A, "window.__go()"); await wordsAre(A, /^One\./); await A.until(`!(${off})`, 10000);
  await A.until(`!(${off})`, 10000); await revert(A);
  const back = await wait(async () => { const d = disk("asked.board.json"); return d.nodes[0].text === "One." && d; });
  ok("BT-revert-fields", !!back && back.nodes[0].assignee === null && back.nodes[1].answer === false && Object.values(back.images)[0].w === 2000, "put back: what the board says of a note that this editor doesn't know of is still there, and the answer as it was shown", back?.nodes ?? disk("asked.board.json").nodes);

  // ---- this browser's own
  const REG = `globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser")`, own = `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.dataset.place === "browser" && r.dataset.path === "/Own.board.json")`;
  await A.ev(`${REG}.create("/Own.board.json", new TextEncoder().encode(${JSON.stringify(board([{ id: "a", kind: "note", text: "At first.", x: 0, y: 0 }]))})).then(() => true)`);
  if (!(await A.seen(`!!${own}`, 2500))) await A.press(`[...document.querySelectorAll("#side-files-body .ft-row.ft-place")].find((r) => r.dataset.place === "browser")`);
  await A.until(`!!${own}`, 10000); await A.press(own);
  const F = `[...document.querySelectorAll("#artifacts iframe.board-frame")].find((f) => f.offsetParent)`, P0 = `document.querySelector("#artifacts .pane-host:not([hidden])")`, at = (x) => `${F}.contentDocument.querySelector('[data-sbb="${x}"]')`;
  await A.until(`!!${F}?.contentWindow.sagebrush?.board?.snapshot()?.doc?.nodes?.length`, 30000);
  await A.ev(`${F}.contentWindow.sagebrush.board.edit((d) => { d.nodes[0].text = "And then."; }).then(() => true)`); await sleep(800);
  const more = `${P0}.querySelector(".place-head .place-more")`, travelItem = `document.querySelector('[data-f="timetravel"]')`;
  await A.press(more); await A.until(`!!${travelItem}`, 5000); await A.press(travelItem);
  ok("BT-own", await A.seen(`!${at("tt")}.hidden && /^Version 2 of 2/.test(${at("ttwhen")}.textContent)`), "a whiteboard of this browser's: TimeTravel in the same ⋯, over the board", await A.ev(`${at("ttwhen")}?.textContent ?? ""`));
  await A.ev(`(() => { const s = ${at("ttslider")}; s.value = "0"; s.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  ok("BT-own-older", await A.seen(`/^Version 1 of 2/.test(${at("ttwhen")}.textContent) && /At first/.test(${F}.contentDocument.body.innerText)`), "…stepping shows it as it was");
  await A.shot("board-own");
  await A.press(at("ttrevert"));
  ok("BT-own-revert", await A.seen(`${REG}.read("/Own.board.json").then((r) => JSON.parse(new TextDecoder().decode(r.bytes)).nodes[0].text === "At first.")`), "…and put back, it's the file's");
  await A.press(more); await A.until(`!!${travelItem}`, 5000); await A.press(travelItem); await A.until(`!${at("tt")}.hidden`, 5000); await A.press(at("ttclose"));
  await A.press(more); await A.until(`!!${travelItem}`, 5000);
  ok("BT-own-closed", await A.ev(`${travelItem}.getAttribute("aria-pressed")`) === "false", "closed in the board: the head's ⋯ knows");
  await A.press(travelItem);
  ok("BT-quiet", ![A, B].flatMap((P) => P.exceptions).length, "nothing thrown in the pages", [A, B].map((P) => P.exceptions));
});
