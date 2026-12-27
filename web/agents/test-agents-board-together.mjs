// ci: web-artifacts.1 order=62 runner=bun chrome
// A host's whiteboard beside a chat. Two browsers and an agent writing the file. Check the file and both frames
// against a list of notes, including after a host restart. Build web/dist with SAGEBRUSH_AGENTS=1 first.
//   CHROME=google-chrome bun web/agents/test-agents-board-together.mjs   (SEED=481)
import "../own-home.mjs";
import "../workspace/tt-on-suites.mjs";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hostAgain, ok, openPage, sleep, suite } from "./notebook-behind-rig.mjs";
import { on, proj, put } from "./host-timetravel-rig.mjs";

const seed = Number(process.env.SEED ?? 481);
let state = seed;
const pick = (n) => Math.floor(((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32) * n);
const name = "pair.board.json", notes = [
  { id: "a", text: "Drag me", x: 0, y: 0 },
  { id: "b", text: "Type here", x: 420, y: 0 },
  { id: "c", text: "Three", x: 0, y: 260 },
];
const other = [{ id: "b", text: "Another", x: 0, y: 0 }];
const disk = () => JSON.parse(readFileSync(join(proj, name), "utf8"));
const write = (d) => put(name, JSON.stringify(d, null, 1) + "\n");
write({ format: "sagebrush-board", version: 1, title: "Test", pages: [
  { id: "first", title: "First", nodes: notes, edges: [] },
  { id: "other", title: "Other", nodes: other, edges: [] },
] });
const wait = async (f, ms = 12000) => {
  for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) try { if (await f()) return true; } catch {}
  return false;
};

await suite(async (first) => {
  console.log("seed", seed);
  const A = on(first), B = on(await openPage(true));
  const frame = (P, x) => P.inFrame("window.sagebrushEdit && !sagebrushEdit.isEnded && window.sagebrush?.board?.snapshot()?.doc?.pages", x);
  const snap = (P) => frame(P, "sagebrush.board.snapshot().doc");
  const open = async (P) => {
    await P.openFile(name);
    if (!await wait(() => snap(P))) throw Error("no frame");
    await frame(P, `(() => { const b = document.querySelector('[data-sbb="edit"]'); if (b.getAttribute("aria-pressed") !== "true") b.click(); return true; })()`);
  };
  for (const P of [B, A]) { await P.frameCalls(); await open(P); }
  await A.send("Page.bringToFront"); await sleep(500);
  const at = async (text) => {
    const [x, y] = await frame(A, `(() => { const r = [...document.querySelectorAll('#board *')].reverse().find(e => e.textContent.trim() === ${JSON.stringify(text)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    const [fx, fy] = await A.ev(`(() => { const r = document.querySelector("#artifacts iframe.board-frame").getBoundingClientRect(); return [r.x, r.y]; })()`);
    return { x: x + fx, y: y + fy };
  };
  const mouse = (type, p, clickCount = 1) => A.send("Input.dispatchMouseEvent", { type, ...p, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount });
  const typeIn = async (text, suffix) => {
    const p = await at(text);
    for (const c of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, p, c);
    await sleep(500);
    await A.send("Input.dispatchKeyEvent", { type: "keyDown", key: "End", code: "End", windowsVirtualKeyCode: 35, modifiers: 2 });
    await A.send("Input.insertText", { text: suffix });
  };
  // Wait for the edit to reach A's channel while the pointer is down or the text editor is open.
  const agent = async (f) => {
    const rev = await frame(A, "sagebrushEdit.revision"), d = disk();
    f(d.pages[0].nodes); write(d);
    if (!await wait(async () => (await frame(A, "sagebrushEdit.revision")) !== rev)) throw Error("agent edit never arrived");
    await sleep(150);
  };
  const all = async (f) => wait(async () => f(disk()) && f(await snap(A)) && f(await snap(B)));
  const firstPage = (d) => d.pages[0].nodes;
  const details = async () => [disk(), await snap(A), await snap(B)].map(firstPage);

  const p = await at(notes[0].text), q = { x: p.x + 70 + pick(30), y: p.y + 45 };
  await mouse("mousePressed", p); await mouse("mouseMoved", q);
  notes[2].text = "Agent " + pick(1000);
  await agent((ns) => { ns[2].text = notes[2].text; });
  await mouse("mouseReleased", q);
  const moved = await all((d) => firstPage(d)[0].x > 0 && firstPage(d)[2].text === notes[2].text);
  const undo = () => frame(A, `document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }))`);
  await undo();
  ok("pair-drag", moved && await all((d) => firstPage(d)[0].x === 0 && firstPage(d)[2].text === notes[2].text), "a drag finishes across an update, and undo moves it back and keeps the agent's change", await details());

  await typeIn(notes[1].text, " Typed.");
  await agent((ns) => { ns[1].title = "From agent"; ns[1].text = "Agent " + ns[1].text; });
  await frame(A, `(document.querySelector('[data-sbb="pgnext"]').click(), true)`);
  notes[1].title = "From agent"; notes[1].text = "Type here Typed.\n\nAgent Type here";
  ok("pair-type", await all((d) => firstPage(d)[1].text === notes[1].text && firstPage(d)[1].title === notes[1].title && d.pages[1].nodes[0].text === "Another") && await frame(A, "sagebrush.board.snapshot().page === 1"), "switching pages keeps both ends of the text and the new title on the right page", await details());

  const edit = (P, js) => frame(P, `sagebrush.board.edit(d => { ${js} }).then(() => true)`);
  await edit(A, "d.pages[1].nodes[0].x = 150");
  if (!await all((d) => d.pages[1].nodes[0].x === 150)) throw Error("move not saved");
  await agent((ns) => { ns[0].title = "Another edit"; });
  await undo();
  ok("pair-later-undo", await all((d) => d.pages[1].nodes[0].x === 0 && firstPage(d)[0].title === "Another edit"), "undo after an agent's edit still takes back one's own move", await details());

  // Same item id on a different page, this time close the file tab while writing it.
  notes[0].title = "Another edit";
  await typeIn(other[0].text, " at close");
  const before = await frame(A, "sagebrushEdit.revision");
  const d = disk(); d.pages[1].nodes[0].title = other[0].title = "At close"; write(d);
  if (!await wait(async () => (await frame(A, "sagebrushEdit.revision")) !== before)) throw Error("agent edit missed");
  await sleep(150);
  await A.press(`document.querySelector('#artifacts .tab-x[data-close$="/pair.board.json"]')`);
  other[0].text += " at close";
  await A.until('!document.querySelector("#artifacts iframe.board-frame")', 12000);
  await open(A);
  // A plain list per page. Compare every note in order at each stop, including the other browser's copy.
  const values = (ns) => ns.map(({ id, x, y, text, title }) => [id, x, y, text, title]);
  const rows = (d) => JSON.stringify(d.pages.map((p) => values(p.nodes)));
  const check = async (round) => {
    const want = JSON.stringify([values(notes), values(other)]);
    if (await all((d) => rows(d) === want)) return true;
    for (const [who, d] of [["file", disk()], ["A", await snap(A)], ["B", await snap(B)]]) {
      const seen = values(firstPage(d)), k = values(notes).findIndex((row, i) => JSON.stringify(row) !== JSON.stringify(seen[i]));
      console.log({ seed, round, who, length: seen.length, k, expected: notes[k], actual: firstPage(d)[k], other: d.pages[1].nodes[0] });
    }
    return false;
  };
  const closed = await check("reopen");
  ok("pair-close", closed, "closing mid-note keeps both edits on reopening");
  if (!closed) return;

  // Grow past the threshold where the host replaces the whole board. Then both browsers move random
  // notes as the agent rewrites one of them. The moves are on different axes even if the notes coincide.
  const big = disk();
  for (let i = 0; i < 996; i++) {
    const n = { id: "n" + i, x: 300 * (i % 32), y: 400 + 150 * Math.floor(i / 32), text: "Note " + i };
    notes.push(n); firstPage(big).push(n);
  }
  write(big);
  if (!await check("large")) throw Error("the large board did not arrive");
  const restart = pick(5);
  for (let i = 0; i < 6; i++) {
    const k = pick(notes.length), j = pick(notes.length), changed = pick(2) ? k : j;
    const dx = pick(80) + 1, dy = pick(80) + 1, text = "Agent " + i;
    notes[k].x += dx; notes[j].y += dy; notes[changed].text = text;
    const round = async () => {
      const moves = [edit(A, `d.pages[0].nodes[${k}].x += ${dx}`), edit(B, `d.pages[0].nodes[${j}].y += ${dy}`)];
      const file = disk(); firstPage(file)[changed].text = text; write(file);
      await Promise.all(moves);
    };
    if (i === restart) {
      await hostAgain(async () => { await round(); await sleep(1200); });
      await Promise.all([A.online(), B.online()]);
    } else await round();
    if (!await check(i)) throw Error("the browsers and file diverged");
  }
});
