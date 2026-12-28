// ci: web-artifacts.1 order=62 runner=bun chrome
// TimeTravel of a space (.space.json): a host's, open beside a chat in two browsers paired with it, over a real host; one of
// this browser's own; and one on its own page (/space/?file=...). What is saved in the 3D view is a version, the object one
// selects is none; a version is shown as the space was, in 3D, where nothing is run or changed; put back, it's the file's
// again, as a new version. First the form its history has, without a page.
//   (build web/dist first: SAGEBRUSH_AGENTS=1 bun web/build.ts)
//   CHROME=google-chrome bun web/agents/test-agents-space-timetravel.mjs        (SHOTS=folder: pictures)
import "../own-home.mjs";
import "./with-gl.mjs";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ok, openPage, sleep, suite } from "./notebook-behind-rig.mjs";
import { on, proj, put } from "./host-timetravel-rig.mjs";
import { createImmerDbCodec, PatchHistory } from "../notebook/patch-history.js";
import { cayley } from "../space/src/cayley.ts";
import { TextLog } from "../timetravel/log.ts";
import { SPACE } from "../timetravel/space-form.ts";

const space = (nodes, more = {}) => ({ format: "sagebrush-space", version: 1, title: "Plan", nodes, edges: [{ from: "a", to: "b" }], ...more });
const NODES = [{ id: "a", kind: "note", title: "Start", text: "The first words.", groundPosition: [0, 0] }, { id: "b", kind: "note", title: "Second", text: "Another note.", groundPosition: [8, 0] },
  { id: "c", kind: "code", title: "Sum", lang: "python", text: "print(6 * 7)", groundPosition: [0, 8] }];
const pretty = (s) => JSON.stringify(s, null, 1) + "\n", PLAN = pretty(space(NODES));

// ---- its history, without a page
{
  const store = () => { const rows = []; return { rows, loadInitial: async () => ({ patches: structuredClone(rows), hasMore: false }), append(env) { rows.push(structuredClone(env)); return true; }, subscribe: () => () => {}, async clear() { rows.length = 0; } }; };
  const log = await new TextLog({ PatchHistory, createImmerDbCodec }, store(), SPACE).init(), J = JSON.parse, text = (i) => log.textAt(log.versions()[i].time);
  log.begin(PLAN, null);
  ok("ST-whole", text(0) === PLAN, "a space someone wrote is kept as it was written");
  const s = J(PLAN), said = (o) => JSON.stringify({ ...s, ...o });
  log.typed(said({ selected: "a" }), PLAN); log.came(said({ selected: "b" }), { elsewhere: true }); log.came(said({ selected: null }), { elsewhere: true });
  ok("ST-selected", log.versions().length === 1, "an object selected in it is no change", log.versions().length);
  log.typed(said({ title: "Other", selected: "a" }), said({ selected: "a" }));
  ok("ST-change", log.versions().length === 2 && J(text(1)).title === "Other" && !("selected" in J(text(1))), "a change is a version, without what was selected", text(1).slice(0, 80));
  const other = await new TextLog({ PatchHistory, createImmerDbCodec }, store(), SPACE).init();
  other.begin(said({ title: "Other", selected: "b" }), null);
  ok("ST-one-sign", other.head() === text(1), "…the same text in every browser, whatever is selected there");
  const own = pretty({ ...s, title: "By hand", selected: "a" }); log.came(own, { elsewhere: true });
  ok("ST-raw", log.head() === own, "a text written some other way than the 3D view's is kept to the letter", log.head());
  log.came("{ half a spa", { elsewhere: true });
  ok("ST-not", log.head() === "{ half a spa", "what isn't a space for a moment is kept too");
}

const DOT = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const folder = (...more) => pretty({ format: "sagebrush-space", version: 1, title: "Folder", tree: { name: "repo", commit: null, base: "", files: [["src/a.py", 10, "file"], ["src/b.py", 5, "file"], ["c.py", 5, "file"], ...more.map((n) => [n, 5, "file"])], imports: [] } });
// (a space with nothing to show in it: no objects)
const NOTHING = JSON.stringify({ format: "sagebrush-space", version: 1 });
put("tree.space.json", folder());
put("plan.space.json", PLAN); put("math.space.json", pretty(space([{ id: "m", kind: "math", title: "Surface", code: cayley, mode: "sage" }, { id: "t", kind: "code", title: "Clouds", pattern: "julia", png: DOT }, { id: "p", kind: "code", title: "Sum", lang: "python", text: "print(6 * 7)", output: "42" }], { edges: [], textures: { sky: "t" } })));

await suite(async (first) => {
  const A = on(first), B = on(await openPage(true));
  const file = (n) => readFileSync(join(proj, n), "utf8"), disk = (n = "plan.space.json") => JSON.parse(file(n));
  const wait = async (f, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) { const r = await Promise.resolve().then(f).catch(() => null); if (r) return r; } return null; };
  const P0 = `document.querySelector("#artifacts .pane-host:not([hidden])")`, LIVE = `${P0}?.querySelector(".space-frame")?.contentWindow`, LOOK = `${P0}?.querySelector(".tt-panel iframe")?.contentWindow`;
  const allAre = (P, n) => wait(async () => await P.all("/proj/plan.space.json") === n);
  const words = (P, w = LOOK) => P.ev(`${w}?.space3d?.space?.nodes.map((n) => n.text ?? n.code ?? n.kind).join("|")`), wordsAre = (P, re, w = LOOK) => wait(async () => re.test(await words(P, w)));
  const T = (s) => `${P0}?.querySelector(".tt-panel:not([hidden])")?.querySelector(${JSON.stringify(s)})`;
  const REVERT = `[...document.querySelectorAll(".tt-panel:not([hidden]) button")].find((b) => b.textContent === "Revert to this version" && b.offsetParent)`;
  /** pressed as soon as it can be: once the version is there */
  const revert = async () => { await wait(() => A.ev(`!!${REVERT} && !${REVERT}.disabled`)); await A.press(REVERT); };
  /** as a person: Edit, the object, Text, its new words, Apply, Save, Done */
  const edit = async (P, id, text, w = LIVE) => {
    const el = (n) => `${w}.document.querySelector('[data-c="${n}"]')`, click = (n) => P.ev(`(${el(n)}.click(), true)`);
    await wait(() => P.ev(`!!${w}?.space3d?.space && !${el("edit")}.hidden && ${el("edit")}.textContent === "Edit"`));
    await click("edit");
    await P.ev(`(() => { const p = ${el("pick")}, i = ${w}.space3d.space.nodes.findIndex((n) => n.id === ${JSON.stringify(id)}); p.value = "n" + i; p.dispatchEvent(new Event("change", { bubbles: true })); return i; })()`);
    await click("text");
    await P.ev(`(() => { const t = ${el("draft")}.querySelector("textarea"); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event("input", { bubbles: true })); ${el("compose")}.querySelector("form").requestSubmit(); return true; })()`);
    await click("save");
    const saved = await wait(() => P.ev(`${el("saved")}.textContent === "✓ Saved"`), 10000);
    edit.said = await P.ev(`${el("hint")}.textContent`);
    await click("edit");
    return saved;
  };

  // ---- a host's, beside a chat
  await A.openFile("plan.space.json"); await wordsAre(A, /^The first words\./, LIVE);
  const e1 = await edit(A, "a", "Second words."); await edit(A, "b", "Another one.");
  ok("ST-sent", !!e1 && await wait(() => disk().nodes[1].text === "Another one.") && await allAre(A, 3), "each save of a host's space is a version", [e1, await A.kept(), await A.sent()]);
  await A.ev(`(${LIVE}.space3d.select("b"), true)`);
  ok("ST-picked", await wait(() => disk().selected === "b") && (await sleep(1200), (await A.kept())["/proj/plan.space.json"]) === 3, "the object selected goes into the file, and is no version", await A.kept());
  await A.travel();
  ok("ST-panel", await A.many() === 3 && await wordsAre(A, /^Second words\.\|Another one\./), "⋯ has TimeTravel, and it shows the space", [await A.info(), await words(A)]);
  await wait(() => A.ev(`${LOOK}.space3d.frames > 5`)); await sleep(1200);
  await A.shot("space"); await A.dark(true); await A.shot("space-dark"); await A.dark(false);
  ok("ST-bar", await A.ev(`(() => { const c = ${T(".tt-bar")}; return c.scrollWidth <= c.clientWidth + 1 && !/Source|Changes/.test(c.innerText); })()`), "…with a space's own bar", await A.ev(`${T(".tt-bar")}?.innerText`));
  const CAM = `JSON.stringify(${LOOK}.space3d.camera.position.toArray().map((x) => Math.round(x * 100) / 100))`;
  await A.ev(`(Object.assign(${LOOK}, { __same: 1 }), ${LOOK}.space3d.setGround(true), true)`); const cam = await A.ev(CAM);
  await A.older(); await A.older();
  ok("ST-older", await wordsAre(A, /^The first words\.\|Another note\./) && await A.ev(`${LOOK}.__same === 1`) && await A.ev(CAM) === cam, "stepping back shows it as it was, from the same place", [await words(A), cam, await A.ev(CAM)]);
  await A.shot("space-first");
  const hiddenIn = (...l) => l.map((n) => `!${LOOK}.document.querySelector('[data-c="${n}"]').offsetParent`).join(" && ");
  ok("ST-look", await A.ev(`${hiddenIn("edit", "runall", "agent", "chatfab")} && (() => { ${LOOK}.space3d.select("c"); const o = ${LOOK}.document.querySelector('[data-c="overlay"]'), t = o.querySelector("textarea"); return t?.readOnly && t.value === "print(6 * 7)" && !o.querySelector(".run")?.offsetParent && /isn't run/.test(o.innerText); })()`), "nothing there can be run or changed: its code is only shown", await A.ev(`${LOOK}.document.querySelector('[data-c="overlay"]').innerText`));
  await A.shot("space-code");
  await A.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(600); await A.shot("space-narrow");
  await A.send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  await revert();
  ok("ST-revert", await wait(() => disk().nodes[0].text === "The first words.") && disk().selected === "b" && disk().nodes[1].text === "Another note.", "put back: the file has it, and what is selected now", disk());
  ok("ST-revert-shown", await wordsAre(A, /^The first words\.\|Another note\./, LIVE) && await A.ev(`!${T(".tt-bar")} && !!${P0}.querySelector(".space-frame").offsetParent`), "…and the space shows it, to go on from");
  ok("ST-revert-version", await allAre(A, 4), "…as a new version", await A.kept());

  // ---- the other browser, and an agent on the host
  await B.openFile("plan.space.json"); await wordsAre(B, /^The first words/, LIVE); await edit(B, "b", "From B."); await wait(() => disk().nodes[1].text === "From B."); await B.all("/proj/plan.space.json");
  await B.travel();
  const last = [await B.info(), await wordsAre(B, /From B\./) && await words(B)]; await B.older();
  ok("ST-each", await B.many() === 2 && /From B\./.test(last[1]) && await wordsAre(B, /^The first words\.\|Another note\./), "another browser has its own: the space as it was opened there, and what was changed there", [last, await B.info(), await words(B)]);
  await B.leave();
  await wordsAre(A, /From B\./, LIVE);
  put("plan.space.json", JSON.stringify(space([{ id: "a", kind: "note", title: "Start", text: "An agent wrote this." }], { edges: [] })));
  ok("ST-agent", await wordsAre(A, /^An agent wrote this\.$/, LIVE), "an agent's change comes into the space");
  await A.travel(); await wordsAre(A, /^An agent wrote this\.$/);
  ok("ST-agent-version", /changed elsewhere/.test(await A.info()) && await words(A) === "An agent wrote this.", "…and is a version, said as such", [await A.info(), await words(A)]);
  await A.leave();
  // (not saved yet in the 3D view: not lost to a version)
  { const el = (n) => `${LIVE}.document.querySelector('[data-c="${n}"]')`;
    await A.ev(`(${el("edit")}.click(), ${el("add")}.click(), true)`); await A.ev(`(${el("note")}.click(), true)`); await wait(() => A.ev(`${LIVE}.space3d.unsaved`));
    const was = file("plan.space.json");
    await A.travel(); await A.older(); await wordsAre(A, /./); await revert(); await sleep(500);
    ok("ST-unsaved", file("plan.space.json") === was && await A.ev(`${LIVE}.space3d.unsaved && /Save or undo your changes/.test(document.body.innerText)`), "with changes in the view that aren't saved, no version is put over them");
    await A.leave(); await A.ev(`(() => { for (let i = 0; i < 5; i++) ${el("undo")}.click(); if (${el("edit")}.textContent !== "Edit") ${el("edit")}.click(); return ${LIVE}.space3d.unsaved; })()`); }

  // ---- a version that can't be opened: it isn't the file's again, nor half of it
  put("plan.space.json", PLAN); await wordsAre(A, /^The first words\./, LIVE); const n0 = await A.all("/proj/plan.space.json");
  put("plan.space.json", NOTHING); await allAre(A, n0 + 1); put("plan.space.json", PLAN); await allAre(A, n0 + 2);
  await A.travel(); await wordsAre(A, /^The first words\./); await A.older();
  await wait(() => A.ev(`/can't be shown/.test(${P0}.querySelector(".tt-body").innerText)`));
  ok("ST-refused", await A.ev(`!!${REVERT}?.disabled && /can't be shown/.test(${P0}.querySelector(".tt-body").innerText)`) && file("plan.space.json") === PLAN && await wordsAre(A, /^The first words\./, LIVE), "a version without objects: not reverted to, and the file is as it was", [file("plan.space.json").slice(0, 100), await words(A, LIVE)]);
  if (await A.ev(`!!${T(".tt-bar")}`)) await A.leave();

  // ---- a folder's rooms: another version, looked at from in one of them, is that version
  await A.openFile("tree.space.json"); await wait(() => A.ev(`${LIVE}?.space3d?.space?.nodes.length === 2`), 30000); await A.all("/proj/tree.space.json");
  put("tree.space.json", folder("d.py")); await allAre(A, 2);
  await A.travel(); await wait(() => A.ev(`${LOOK}?.space3d?.space?.nodes.length === 3`));
  await A.ev(`${LOOK}.space3d.enter("d:src").then(() => true)`); const inRoom = await A.ev(`${LOOK}.space3d.room`);
  await A.older();
  ok("ST-room", !!inRoom && await wait(() => A.ev(`${LOOK}.space3d.room === null && !${LOOK}.space3d.space.nodes.some((n) => n.path === "src/a.py")`), 8000), "from a room of the folder to the version before: that is shown, not the room", [inRoom, await A.info(), await A.ev(`[${LOOK}.space3d.room, ${LOOK}.space3d.space.nodes.map((n) => n.path)]`)]);
  await A.leave();

  // ---- the viewer's own programs, which the space runs by itself as it's opened, aren't run in a version
    const at = (w) => `${w}.performance.getEntriesByType("resource").filter((r) => /sagebrush-(notebook|worker)\\.js/.test(r.name)).length`;
  await A.openFile("math.space.json"); await wait(() => A.ev(`!!${LIVE}?.space3d?.space && ${at(LIVE)} > 0`), 30000);
  await wait(() => A.ev(`/Clouds · \\d+ ms/.test(${LIVE}.document.body.textContent)`), 60000);
  await A.travel();
  ok("ST-own-picture", await wait(() => A.ev(`/Clouds · Saved output/.test(${LOOK}.document.body.textContent)`), 8000), "a pattern drawn again since: the version has the picture it had", await A.ev(`${LOOK}.document.body.textContent.match(/Clouds · .{0,20}/)?.[0]`));
  await A.leave();
  // (and what this browser keeps of it is gone by then: it's the file's)
  await A.ev(`(Object.keys(localStorage).filter((k) => k.startsWith("space3d:edit:")).forEach((k) => localStorage.removeItem(k)), true)`);
  await A.travel(); await wait(() => A.ev(`!!${LOOK}?.space3d?.space`));
  // (nor by the button that isn't shown)
  await A.ev(`(() => { ${LOOK}.space3d.select("p"); ${LOOK}.document.querySelector('[data-c="overlay"] .run').click(); return true; })()`); await sleep(3000);
  ok("ST-none-run", await A.ev(`${at(LIVE)} > 0 && ${at(LOOK)} === 0 && !/running|refining|Starting/i.test(${LOOK}.document.body.innerText)`), "a pattern and a surface: the space starts the engine, a version of it doesn't", await A.ev(`[${at(LIVE)}, ${at(LOOK)}]`));
  ok("ST-output", await A.ev(`${LOOK}.document.querySelector('[data-c="overlay"] .output').innerText.trim() === "42"`), "…and the output it had stays, whatever is pressed", await A.ev(`${LOOK}.document.querySelector('[data-c="overlay"] .output').innerText`));
  ok("ST-pattern", await A.ev(`/Clouds · Saved output/.test(${LOOK}.document.body.textContent)`), "…and a pattern is the picture it had", await A.ev(`${LOOK}.document.body.textContent.match(/Clouds.*/)?.[0]`));
  await A.leave();

  // ---- this browser's own
  const REG = `globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser")`, own = `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.dataset.place === "browser" && r.dataset.path === "/Own.space.json")`;
  const mine = `${REG}.read("/Own.space.json").then((r) => JSON.parse(new TextDecoder().decode(r.bytes)))`;
  await A.ev(`${REG}.create("/Own.space.json", new TextEncoder().encode(${JSON.stringify(PLAN)})).then(() => true)`);
  if (!(await A.seen(`!!${own}`, 2500))) await A.press(`[...document.querySelectorAll("#side-files-body .ft-row.ft-place")].find((r) => r.dataset.place === "browser")`);
  await A.until(`!!${own}`, 10000); await A.press(own);
  await wordsAre(A, /^The first words\./, LIVE); await edit(A, "a", "And then.");
  await A.travel();
  ok("ST-own", await A.infoIs(/^Version 2 of 2/) && await wordsAre(A, /^And then\./), "a space of this browser's: TimeTravel in the same ⋯", [await A.info(), await words(A)]);
  await A.older(); await wordsAre(A, /^The first words\./); await revert();
  ok("ST-own-revert", await wait(async () => (await A.ev(mine)).nodes[0].text === "The first words."), "…and put back, it's the file's");

  // ---- on its own page
  await sleep(1000);
  const site = await A.ev(`location.origin`);
  await A.send("Page.navigate", { url: `${site}/space/?file=${encodeURIComponent("/Own.space.json")}` });
  await wait(() => A.ev(`location.pathname === "/space/" && window.space3d?.space?.nodes.length === 3 && space3d.frames > 5 && !document.querySelector('[data-c="timetravel"]').hidden`), 30000);
  const S = (s) => `document.querySelector(".space3d > .tt-panel:not([hidden])")?.querySelector(${JSON.stringify(s)})`, LOOK2 = `${S("iframe")}?.contentWindow`, info = () => A.ev(`${S(".tt-info")}?.textContent`);
  await A.press(`document.querySelector('[data-c="timetravel"]')`);
  ok("ST-page", await wait(async () => /^Version 3 of 3/.test(await info())) && await wordsAre(A, /^The first words\./, LOOK2), "on its own page: a button for TimeTravel, and the versions it has beside a chat", [await info(), await words(A, LOOK2)]);
  await wait(() => A.ev(`${LOOK2}.space3d.frames > 5`)); await sleep(1200); await A.shot("space-page"); await A.dark(true); await sleep(300); await A.shot("space-page-dark"); await A.dark(false);
  await A.press(S('button[title="Older version"]'));
  ok("ST-page-older", await wordsAre(A, /^And then\./, LOOK2), "…stepping shows it as it was", await words(A, LOOK2));
  const pos = `JSON.stringify(space3d.camera.position.toArray())`, before = await A.ev(pos);
  await A.ev(`(document.activeElement?.blur(), true)`); await A.send("Input.dispatchKeyEvent", { type: "keyDown", key: "w", code: "KeyW" }); await sleep(400); await A.send("Input.dispatchKeyEvent", { type: "keyUp", key: "w", code: "KeyW" });
  await revert();
  ok("ST-page-revert", await wordsAre(A, /^And then\./, "window") && await A.ev(`!${S(".tt-bar")}`) && await A.ev(pos) === before, "put back: the space shows it, from where one stood", [await words(A, "window"), before, await A.ev(pos)]);
  ok("ST-page-edit", !!(await edit(A, "b", "On its page.", "window")), "…and can be edited and saved again");
  await A.press(`document.querySelector('[data-c="timetravel"]')`);
  ok("ST-page-kept", await wait(async () => /^Version 5 of 5/.test(await info())), "both are versions", await info());
  await A.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(600); await A.shot("space-page-narrow");
  await A.send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  // Another tab changes the file and puts the very same bytes back. The revision advanced even though the text didn't.
  const tab = await A.tab(`${site}/agents/?editor=plain&speed=20`);
  const putBack = () => tab.ev(`(async () => {
    const l = ${REG}, p = "/Own.space.json", r = await l.read(p), s = JSON.parse(new TextDecoder().decode(r.bytes));
    s.nodes[0].text = "Other tab.";
    const w = await l.writeIfUnchanged(p, new TextEncoder().encode(JSON.stringify(s)), r.sha256);
    const back = await l.writeIfUnchanged(p, r.bytes, w.sha256);
    return w.ok && back.ok && back.version !== r.version && back.sha256 === r.sha256;
  })()`);
  try {
    if (!await tab.seen(`!!${REG}`, 30000)) throw new Error("My files did not open in the second tab");
    await A.press(S('button[title="Older version"]'));
    await wordsAre(A, /^And then\.\|Another note\./, LOOK2);
    const during = await putBack();
    await revert();
    ok("ST-page-during", during && await wait(async () => (await tab.ev(mine)).nodes[1].text === "Another note."), "changed and put back while TimeTravel is open: Revert still works", await words(A, "window"));
    const prior = await putBack();
    await A.press(`document.querySelector('[data-c="timetravel"]')`);
    await wait(() => info());
    await A.press(S('button[aria-label="Close TimeTravel"]'));
    ok("ST-page-before", prior && await edit(A, "b", "Saved again.", "window") && (await tab.ev(mine)).nodes[1].text === "Saved again.", "changed and put back before opening TimeTravel: an edit saves over the new revision");

    // ---- the file changed elsewhere, to one this page can't show, or while its versions are looked at
    const raw = () => tab.ev(`${REG}.read("/Own.space.json").then((r) => new TextDecoder().decode(r.bytes))`);
    const elsewhere = (t) => tab.ev(`(async () => { const l = ${REG}, p = "/Own.space.json"; return (await l.writeIfUnchanged(p, new TextEncoder().encode(${JSON.stringify(t)}), (await l.read(p)).sha256)).ok; })()`);
    const past = async () => { await A.press(`document.querySelector('[data-c="timetravel"]')`); await wait(async () => /^Version/.test(await info())); await wait(() => A.ev(`!!${LOOK2}?.space3d?.space || /can't be shown/.test(${S(".tt-body")}.innerText)`)); };
    const back = () => A.press(S('button[aria-label="Close TimeTravel"]'));
    const C = (n) => `document.querySelector('[data-c="${n}"]')`;
    const undone = () => A.ev(`(() => { for (let i = 0; i < 5 && space3d.unsaved; i++) ${C("undo")}.click(); if (${C("edit")}.textContent !== "Edit") ${C("edit")}.click(); return space3d.unsaved; })()`);
    /** whether these words can be read: in what is on top there */
    const canRead = (re) => A.ev(`[...document.querySelectorAll("body *")].some((e) => { if (e.children.length || !${re}.test(e.textContent)) return false; const b = e.getBoundingClientRect(), x = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return !!x && e.contains(x); })`);
    const good = await raw();
    await elsewhere(NOTHING); await past(); await back();
    const over = await edit(A, "b", "Not over it.", "window");
    ok("ST-page-theirs", !over && await raw() === NOTHING && /was changed elsewhere/.test(edit.said) && await A.ev(`space3d.unsaved`) && /Not over it\./.test(await words(A, "window")), "changed elsewhere to one that can't be shown, TimeTravel opened and closed: the space as it was isn't saved over it, and what was typed stays", [over, edit.said, (await raw()).slice(0, 200), await words(A, "window")]);
    await undone(); await elsewhere(good);
    await past(); for (let i = 0; i < 6 && !(await A.ev(`/can't be shown/.test(${S(".tt-body")}.innerText)`)); i++) { await A.press(S('button[title="Older version"]')); await sleep(1500); }
    ok("ST-page-refused", await A.ev(`!!${REVERT}?.disabled && /can't be shown/.test(${S(".tt-body")}.innerText)`) && await raw() === good && await wordsAre(A, /Saved again\./, "window"), "a version that can't be shown: not reverted to, and the file is as it was", [(await raw()).slice(0, 200), await words(A, "window")]);
    await back();
    if (await raw() !== good) await elsewhere(good);
    // (not saved yet here)
    await A.ev(`(${C("edit")}.click(), ${C("add")}.click(), true)`); await A.ev(`(${C("note")}.click(), true)`); await wait(() => A.ev(`space3d.unsaved`)); await A.ev(`(${C("edit")}.click(), true)`);
    // The immediately preceding version is the one that cannot be displayed. Choose a
    // known good version so it is the unsaved edit that prevents reverting to it.
    await past();
    await A.ev(`(() => { const slider = ${S('input[aria-label="Version"]')}; slider.value = "0"; slider.dispatchEvent(new Event("input")); return true; })()`);
    await wordsAre(A, /^The first words\./, LOOK2); await revert();
    ok("ST-page-unsaved", await wait(() => canRead(/Save or undo your changes/), 5000) && await raw() === good, "with changes that aren't saved: why it isn't reverted can be read", await A.ev(`${S(".tt-bar")}?.innerText`));
    await A.shot("space-page-unsaved");
    await back(); await undone();
    // (cleared: the text that's kept is the file's, not the one before it)
    await A.ev(`(window.confirm = () => true, true)`);
    await past(); const many = await info();
    await elsewhere(pretty({ ...JSON.parse(good), nodes: [{ ...NODES[0], text: "Three." }], edges: [] }));
    const CLEAR = `[...document.querySelectorAll(".tt-panel:not([hidden]) button")].find((b) => /^Clear/.test(b.textContent))`;
    await A.press(CLEAR); await wait(() => A.ev(`!${CLEAR}.disabled`)); await sleep(500);
    const refused = await canRead(/has moved or changed/) && await info() === many;
    await back(); await past(); const now = [await info(), await words(A, LOOK2)];
    ok("ST-page-clear", refused && now[1] === "Three.", "the file changed elsewhere under it: its history isn't cleared to the text before that, and it says so", [many, refused, now]);
    await A.press(CLEAR); await wait(async () => /^Version 1 of 1/.test(await info())); await back(); await past();
    ok("ST-page-cleared", /^Version 1 of 1/.test(await info()) && await words(A, LOOK2) === "Three.", "…opened again and cleared: only the file's own is left", [await info(), await words(A, LOOK2)]);
    await back();
  } finally { await tab.close(); }
  await A.ev(`(() => { const s = document.querySelector('[data-c="space"]'); s.value = "intro.space.json"; s.dispatchEvent(new Event("change")); return true; })()`);
  ok("ST-page-example", await wait(() => A.ev(`/space=intro/.test(location.search) && document.querySelector('[data-c="timetravel"]').hidden`)), "an example of the page's has none");
  ok("ST-quiet", ![A, B].flatMap((P) => P.exceptions).length, "nothing thrown in the pages", [A, B].map((P) => P.exceptions));
});
