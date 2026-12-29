// ci: web-runner order=532 runner=bun solo
// Two writers, with the editor's own steps and Done button. The model keeps only
// labels, words and a position, independently of the board's records.
//   ROUNDS=4000 bun web/board/test-take-steps.mjs
import { pageOf } from "./doc.ts";
globalThis.window = new EventTarget();
globalThis.innerWidth = 1000;
globalThis.innerHeight = 700;
globalThis.matchMedia = () => ({ matches: false });
const fields = {};
globalThis.document = Object.assign(new EventTarget(), {
  body: { append() {} },
  createElement: () => Object.assign(new EventTarget(), {
    style: {}, remove() {}, querySelector: k => fields[k] ??= Object.assign(new EventTarget(), { focus() {} }),
  }),
});
const { Editor } = await import("./edit.ts");
const rounds = Number(process.env.ROUNDS ?? 200);
let doc, index, checks = 0, mistakes = 0;
const page = d => pageOf(d, index);
const board = {
  el: Object.assign(new EventTarget(), { classList: { toggle() {} }, getBoundingClientRect: () => ({ left: 0, top: 0 }) }),
  camera: { x: 0, y: 0, z: 1 }, request() {}, select() {}, edgePoints: () => [0, 0, 1, 1],
  edgeList: () => page(doc).edges.map((_, src) => ({ src, id: "arrow" + src })),
};
const editor = new Editor(board, () => doc, async d => { doc = d; }, page);
editor.setOn(true);
const other = (change) => {
  // (as mount.ts takes a board in: what is open here put over it)
  const was = doc, before = page(was), old = index, theirs = structuredClone(was);
  change(theirs, page(theirs));
  const now = index, its = d => pageOf(d, !!d.pages === !!was.pages ? old : now);
  index = old;
  const open = editor.joinOpen(was, was, theirs, theirs, its);
  doc = open?.doc ?? theirs;
  index = now;
  editor.took(was, doc, before, open?.bare(was), open?.bare(theirs) ?? doc);
  open?.shown();
};
const link = label => ({ from: "a", to: "b", label });
for (let seed = 1; seed <= rounds; seed++) {
  let s = Math.imul(seed, 7919);
  const rand = n => ((s = Math.imul(s, 1664525) + 1013904223 | 0) >>> 8) % n;
  const x = 1 + rand(999), text = "text" + rand(100000), mine = "mine" + rand(100000), next = "next" + rand(100000);
  const check = (labels, at) => {
    const p = page(doc);
    checks++;
    if (p.nodes.length === 2 && p.nodes[1].text === text && p.nodes[0].x === at &&
        p.edges.map(e => e.label).sort().join() === labels.sort().join()) return;
    if (++mistakes <= 5) console.error("FAIL", { seed, labels, at, p: JSON.stringify(p) });
  };
  index = 0;
  doc = { nodes: [{ id: "a", x: 0 }, { id: "b", text: "b" }, { id: "c" }], edges: [link("first")] };
  editor.forget();
  await editor.commit(d => { d.nodes[0].x = x; });
  await editor.commit(d => { d.edges = []; });
  other(d => {
    d.nodes[1].text = text;
    d.nodes.pop();
    d.edges.push({ ...link(next), line: ["thick", "dotted"][rand(2)] });
  });
  await editor.undo(); check(["first", next], x);
  await editor.redo(); check([next], x);
  await editor.undo(); await editor.undo(); check(["first", next], 0);
  await editor.redo(); await editor.redo(); check([next], x);

  const add = () => other(d => {
    const original = { title: "Original", nodes: d.nodes, edges: d.edges };
    if (rand(3)) original.id = rand(3) ? "custom" : "page-1";
    index = rand(2);
    d.pages = [{ id: "empty", nodes: [], edges: [] }];
    d.pages.splice(index, 0, original);
    delete d.nodes; delete d.edges;
  });
  const remove = () => other((d, p) => { d.nodes = p.nodes; d.edges = p.edges; delete d.pages; index = 0; });
  if (rand(3)) add();
  editor.openEdge(0);
  fields[".be-label"].value = mine;
  for (let i = 1 + rand(4); i; i--) doc.pages ? remove() : add();
  const extra = rand(3) ? "outside" + seed : "";
  if (extra) other((d, p) => { p.edges.splice(rand(2), 0, link(extra)); });
  fields[".be-done"].onclick();
  await editor.still();
  const keep = extra ? [extra] : [];
  check([mine, ...keep], x);
  await editor.undo(); check([next, ...keep], x);
  await editor.redo(); check([mine, ...keep], x);
}
await editor.destroy();
console.log("two writers", { rounds, checks, mistakes });
if (mistakes) process.exit(1);
