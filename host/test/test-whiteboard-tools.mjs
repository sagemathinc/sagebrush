// The whiteboard tools of a host's agents (host/src/tools/whiteboard-tools.ts): the browser's five, by the same names and the
// same code, on this host's files. A field this doesn't know stays as it is; a text nobody showed the agent is never written
// over; a save by the person at the same moment is kept; what an agent takes away that it didn't write itself is in the Trash;
// code runs on a copy, in the sagebrush program, and nothing of the run stays; an open model has them by its own rule for
// files. And at random: a person with the board open and two agents, and no word of the person's is lost.
//   bun host/test/test-whiteboard-tools.mjs   (SEEDS=n, SEED=one)
// ci: checks.1 order=93 runner=bun
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { openTools, toolSpecs } from "../src/agents/openmodel/tools.ts";
import { Place } from "../src/files/place.ts";
import { registerFileTools } from "../src/tools/file-tools.ts";
import { ToolTable } from "../src/tools/table.ts";
import { HostWhiteboards, registerWhiteboardTools } from "../src/tools/whiteboard-tools.ts";
import { FILE_TOOLS } from "../../web/agents/om/file-tools.ts";
import { cleanDoc, layout, pageView } from "../../web/board/doc.ts";
import { takeIn } from "../../web/board/take.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("whiteboard-tools");
const home = realpathSync(tempHome("sbwb-")), dir = join(home, ".sagebrush-host"), tmp = join(home, "tmp");
for (const d of ["work", "tmp"]) mkdirSync(join(home, d), { recursive: true });
mkdirSync(dir, { recursive: true });
process.env.TMPDIR = tmp;
const place = new Place({ home, dir }), T = new ToolTable(), files = registerFileTools(T, { place, placeName: () => "lab" });
let held = false, ran = [], reply = null, ended = [];
const boards = new HostWhiteboards({ place, held: () => held, run: () => ({
  run: async (chat, args, cwd, at) => { ran.push({ chat, args, cwd, at, board: JSON.parse(readFileSync(args[2], "utf8")) }); return reply ? reply(ran.at(-1)) : { out: "", err: "Error: no such thing", late: false }; },
  ended: (chat) => ended.push(chat),
}) });
registerWhiteboardTools(T, boards, files);
const P = "lab:~/work/plan.board.json", FILE = join(home, "work", "plan.board.json"), copy = (x) => JSON.parse(JSON.stringify(x));
const put = (d) => writeFileSync(FILE, typeof d === "string" ? d : JSON.stringify(d)), get = () => JSON.parse(readFileSync(FILE, "utf8"));
const wb = (name, a = {}, chat = "c1") => T.call(chat, `whiteboard_${name}`, { path: P, ...a });
const canon = (x) => JSON.stringify(x, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
const node = (d, id) => { let out; const walk = (l) => { for (const n of l ?? []) { if (n.id === id) out = n; walk(n.children); } }; for (const p of d.pages ?? [d]) walk(p.nodes); return out; };
const trash = () => place.trashList().map((t) => ({ ...t, text: readFileSync(join(place.trashDir, t.id), "utf8") }));
const noTrash = () => rmSync(place.trashDir, { recursive: true, force: true });
const PLAN = { format: "sagebrush-board", version: 1, title: "Week 3", mode: "sage", zoo: { later: [1, 2] }, nodes: [
  { id: "n1", title: "Plan", text: "Compute the rank first.", x: 40, y: 60, glow: "soft" }, { id: "n2", text: "And the torsion." },
  { id: "f1", kind: "group", title: "Steps", children: [{ id: "c1", code: "E = EllipticCurve([0,-1])" }, { id: "c2", code: "E.rank()" }] },
  { id: "p1", code: "1 + 1", mode: "cpython" },
], edges: [{ from: "n1", to: "f1", label: "then", curve: 3 }] };

// ================= the same tools as in the browser
{
  const web = FILE_TOOLS.filter((t) => t.name.startsWith("whiteboard_")), here = T.list().filter((t) => t.name.startsWith("whiteboard_"));
  ok(here.length === 5 && here.every((t, i) => t.name === web[i].name && t.description === web[i].doc && Object.keys(t.inputSchema.properties).sort().join() === Object.keys(web[i].args).sort().join()), "the browser's five, told the same way", here.map((t) => t.name));
  ok(here.every((t) => T.uses(t.name) === undefined), "never offered to an open model by this table: it has them by its own rule for files");
}
// The only thing removed is the person's labelled arrow. Its two endpoints stay.
{
  put(PLAN);
  await wb("read", {}, "arrows");
  const r = await wb("delete", { ids: ["n1->f1"] }, "arrows"), t = trash();
  ok(!r.isError && !get().edges.length && canon(get().nodes) === canon(PLAN.nodes) &&
    t.length === 1 && canon(JSON.parse(t[0].text)) === canon(PLAN),
    "deleting only a labelled arrow keeps the original whiteboard in the Trash", [r.text, t]);
  noTrash();
}
// ================= the look at what was written: only what the step brought, by the item's id
{
  put({ ...PLAN, nodes: [...PLAN.nodes, { id: "old", text: "$x^{2", colour: "red" }] });
  await wb("read", {}, "look");
  let r = await wb("add", { kind: "note", text: "so $$\nabla f$$" }, "look");
  const id = get().nodes.at(-1).id;
  ok(!r.isError && r.text.includes(`\nProblems now, to put right:\n- [${id}], text: `) && /a lost \\n/.test(r.text) && !/\[old\]/.test(r.text), "a formula that lost its backslash is told, by the note's id; what was wrong before isn't", r.text);
  r = await wb("change", { id, text: "so $$\\nabla f$$" }, "look");
  ok(!r.isError && !/right/.test(r.text), "…and put right: nothing said", r.text);
  const NEW = "lab:~/work/looked.board.json";
  r = await T.call("look", "write", { path: NEW, content: JSON.stringify({ format: "sagebrush-board", version: 1, nodes: [{ id: "a", text: "one", colour: "red" }] }) });
  ok(!r.isError && /to put right:\n- nodes\[0\].*\(item "a"\).*colour/.test(r.text), "a new whiteboard written as text: its unknown field is told", r.text);
  rmSync(join(home, "work", "looked.board.json"), { force: true });
  noTrash();
}
// ================= numbers digit for digit, find, several in one call
{
  put('{"format":"sagebrush-board","version":1,"nodes":[{"id":"a","text":"The rank","x":12.50,"y":0,"big":9007199254740993},{"id":"b","text":"two","x":300,"y":1e2}]}');
  let r = await wb("read", { find: "RANK" }, "many");
  ok(!r.isError && /\[a\]/.test(r.text) && !/\[b\]/.test(r.text), "find: the item with the words", r.text);
  r = await wb("add", { items: [{ kind: "note", text: "three", as: "t" }, { kind: "arrow", from: "b", to: "t" }] }, "many");
  const text = readFileSync(FILE, "utf8"), d = JSON.parse(text);
  ok(!r.isError && d.edges[0].to === d.nodes[2].id && /"x": 12\.50/.test(text) && /"big": 9007199254740993/.test(text) && /"y": 1e2/.test(text) && !trash().length, "two added in one call, every number in the file as it was", [r.text, text]);
  r = await wb("change", { items: [{ id: "a", text: "The rank is 1" }, { id: "b", text: "2" }] }, "many");
  ok(r.isError && readFileSync(FILE, "utf8") === text, "one of two not read: neither changed", r.text);
  await wb("read", {}, "many"); r = await wb("change", { items: [{ id: "a", text: "The rank is 1" }, { id: "b", text: "2" }] }, "many");
  ok(!r.isError && trash().length === 1 && trash()[0].text === text, "both changed: the whiteboard as it was, byte for byte, is in the Trash", r.text);
  noTrash();
}
// ================= read, add, change, delete
{
  put(PLAN);
  let r = await wb("read");
  ok(!r.isError && r.text.startsWith(P) && /\[n1\] note, at 40,60 "Plan"\n  \| Compute the rank first\./.test(r.text) && /\[n1->f1\] "then"/.test(r.text), "a whiteboard as text, its items by id", r.text);
  r = await wb("add", { kind: "note", text: "Then $L(E,1)$." });
  const n = get().nodes.at(-1), rest = get(); rest.nodes.pop();
  ok(!r.isError && r.text.includes(`[${n.id}]`) && n.text === "Then $L(E,1)$." && canon(rest) === canon(PLAN), "a note added; the rest as it was, a field this doesn't know too", [r.text, rest]);
  r = await wb("change", { id: "n1", x: 300, y: 10 });
  ok(node(get(), "n1").x === 300 && node(get(), "n1").glow === "soft" && !trash().length, "a note moved: nothing is taken away, so nothing is in the Trash", r.text);
  r = await wb("change", { id: "n1", text: "over it" }, "c2");
  ok(r.isError && /It is:\nCompute the rank first\./.test(r.text) && node(get(), "n1").text === PLAN.nodes[0].text, "a text the conversation wasn't shown: not written over", r.text);
  r = await wb("change", { id: "n1", text: "Compute the rank, then the rest." });
  let t = trash();
  ok(!r.isError && t.length === 1 && t[0].path === join(home, "work", "plan (before an agent's change).board.json") && node(JSON.parse(t[0].text), "n1").text === PLAN.nodes[0].text, "the person's text changed: the whiteboard as it was is in the Trash first", t);
  r = await wb("delete", { ids: ["n2"] });
  ok(!r.isError && !node(get(), "n2") && trash().length === 1 && /the Trash in Files has the whiteboard as it was/.test(r.text), "a note deleted that the copy there has: no second copy, and the agent can say where it is", [r.text, trash().length]);
  await wb("add", { kind: "note", text: "for a moment" }); r = await wb("delete", { ids: [get().nodes.at(-1).id] });
  ok(!r.isError && trash().length === 1 && !/Trash/.test(r.text), "one the agent wrote itself: no copy", r.text);
  const d = get(); node(d, "c1").code = "E = EllipticCurve([1,2])  # the person's"; put(d);
  r = await wb("delete", { ids: ["c1"] });
  ok(r.isError && /haven't read \[c1\]/.test(r.text) && node(get(), "c1"), "…one the person changed since: not deleted unseen", r.text);
  r = await wb("delete", { ids: ["c1"] }); t = trash();
  ok(!r.isError && t.length === 2 && t.some((x) => x.text.includes("# the person's")), "…and with it in view, a new copy, for it's in none", [r.text, t.length]);
  const back = place.restore(t.find((x) => x.text.includes("# the person's")).id);
  ok(back.path === t[0].path && node(JSON.parse(readFileSync(back.path, "utf8")), "c1") && !node(get(), "c1"), "the person restores it: beside the other, which stays as it is", back);
  rmSync(back.path);
  boards.compacted("c1"); r = await wb("change", { id: "c2", text: "0" });
  ok(r.isError && /haven't read the code of \[c2\]/.test(r.text), "the conversation compacted: a text is shown again before it's changed", r.text);
  ok(JSON.stringify(get().zoo) === '{"later":[1,2]}' && get().edges.length === 1 && get().edges[0].curve === 3, "what this doesn't know is there to the end", get());
}
// An addition stays the conversation's own only until someone else edits it.
{
  noTrash(); put({ nodes: [] });
  const call = (name, a) => wb(name, a, "own-note");
  await call("add", { kind: "note", text: "Draft" });
  const d = get(), id = d.nodes[0].id;
  for (let i = 1; i <= 20; ++i) await call("change", { id, text: `Draft ${i}` });
  const draft = get(), copies = trash().length;
  draft.nodes[0].text += " with the person's words"; put(draft);
  await call("read");
  const r = await call("change", { id, text: "Final" }), saved = trash();
  ok(!r.isError && copies === 0 && saved.length === 1 && node(JSON.parse(saved[0].text), id).text === "Draft 20 with the person's words" &&
    node(get(), id).text === "Final", "twenty edits of an agent's note need no copy, then one after the person edits it", [copies, saved.length]);
}
// One copy protects the person's words through successive edits by the same conversation.
{
  noTrash();
  put({ nodes: [{ id: "c", title: "Keep this title", code: "print(0)" }] });
  const call = (name, a) => wb(name, a, "revisions");
  const revise = async (id, start) => {
    for (let i = start; i < start + 10; i++) if ((await call("change", { id, text: `print(${i})` })).isError) return false;
    return node(get(), id).code === `print(${start + 9})`;
  };
  await call("read");
  const edited = await revise("c", 1), first = trash();
  ok(edited && first.length === 1 && node(JSON.parse(first[0].text), "c").code === "print(0)",
    "ten edits of one code item keep one copy of the original", first.length);
  await call("add", { kind: "code", text: "print(0)" });
  const own = get().nodes.at(-1).id;
  ok(await revise(own, 1) && trash().length === first.length, "ten edits of an item the agent added need no copy", trash().length);
  const d = get(); node(d, "c").title = "The person's new title"; put(d);
  const refused = await call("change", { id: "c", text: "print(11)" });
  await call("read");
  const again = await revise("c", 11), second = trash();
  ok(refused.isError && again && second.length === first.length + 1 && second.some((t) => t.text.includes("The person's new title")),
    "when the person changes the same item's title, the next ten edits keep one new copy", second.length);
  noTrash();
  const last = await revise("c", 21), removed = await call("delete", { ids: ["c"] }), saved = trash();
  ok(last && !removed.isError && !node(get(), "c") && saved.length === 1 && node(JSON.parse(saved[0].text), "c").title === "The person's new title",
    "after emptying the Trash, one fresh copy protects the title through edits and deletion", saved.length);
  noTrash();
  put({ title: "Original", nodes: [{ id: "a", text: "A" }, { id: "b", text: "B" }], edges: [{ from: "a", to: "b", label: "Original" }] });
  await call("read");
  for (const title of ["Draft", "Final"]) {
    await call("change", { title });
    await call("change", { id: "a->b", text: title });
  }
  ok(get().title === "Final" && get().edges[0].label === "Final" && trash().length === 1,
    "revising a board title and an arrow label together keeps the same copy", trash().length);
  noTrash();
}
// ================= at the same moment
{
  put(PLAN); await wb("read");
  const write = place.write.bind(place);
  const between = (f, times = 1) => { place.write = (...a) => { if (times-- > 0) f(); else place.write = write; return write(...a); }; };
  between(() => { const x = get(); node(x, "n2").text = "by the person"; x.nodes.push({ id: "new", text: "theirs" }); put(x); });
  let r = await wb("add", { kind: "note", text: "mine" });
  ok(!r.isError && node(get(), "n2").text === "by the person" && node(get(), "new") && get().nodes.at(-1).text === "mine", "the person saves between the look and the write: both are there", [r.text, get().nodes]);
  between(() => { const x = get(); node(x, "n1").text = "theirs again"; put(x); });
  r = await wb("change", { id: "n1", text: "over it" });
  ok(r.isError && node(get(), "n1").text === "theirs again", "…of the same text: theirs, and the agent is told", r.text);
  let k = 0; between(() => { const x = get(); x.title = `t${++k}`; put(x); }, 99);
  r = await wb("add", { kind: "note", text: "never" });
  ok(r.isError && /changed all the time/.test(r.text) && !readFileSync(FILE, "utf8").includes("never"), "saved again and again: it gives up, and says so", r.text);
  place.write = write;
}
// ================= what isn't a whiteboard, and the other file tools
{
  put(PLAN); const was = readFileSync(FILE, "utf8"), rev = /revision (sha256:[0-9a-f]+)/.exec((await T.call("c1", "read", { path: P })).text)[1];
  const w = await T.call("c1", "write", { path: P, content: "{}", expected_revision: rev }), e = await T.call("c1", "edit", { path: P, old_string: "Week 3", new_string: "Week 4", expected_revision: rev });
  ok(w.isError && e.isError && [w, e].every((x) => /whiteboard_change/.test(x.text)) && readFileSync(FILE, "utf8") === was, "write and edit over a whiteboard: refused, naming its tools", [w.text, e.text]);
  const bad = await T.call("c1", "write", { path: "lab:~/work/new.board.json", content: '{"title":"x"}' }), good = await T.call("c1", "write", { path: "lab:~/work/new.board.json", content: '{"nodes":[{"id":"a","text":"hi"}]}' });
  ok(bad.isError && /The smallest one: \{"format"/.test(bad.text) && !good.isError && !(await wb("read", { path: "lab:~/work/new.board.json" })).isError, "a new one that wouldn't open isn't made, and the answer shows one that does", bad.text);
  put('{"nodes":[}'); const r0 = await wb("add", { kind: "note", text: "x" }), rv = /revision (sha256:[0-9a-f]+)/.exec((await T.call("c1", "read", { path: P })).text)[1];
  const fix = await T.call("c1", "edit", { path: P, old_string: "[}", new_string: "[]}", expected_revision: rv });
  ok(r0.isError && /isn't a whiteboard as it is now/.test(r0.text) && !fix.isError && !(await wb("read")).isError, "one that doesn't open is left alone by these tools, and can be repaired as text", [r0.text, fix.text]);
  writeFileSync(join(dir, "x.board.json"), JSON.stringify(PLAN));
  const no = await Promise.all([wb("read", { path: "lab:~/.sagebrush-host/x.board.json" }), wb("read", { path: "other:~/work/plan.board.json" }), wb("read", { path: "lab:~/work/gone.board.json" }), wb("read", { path: "lab:~/work" }), wb("add", { kind: "note" })]);
  ok(no.every((r) => r.isError) && /own folder/.test(no[0].text) && /isn't this host/.test(no[1].text) && /with write, as \{/.test(no[2].text) && /isn't a whiteboard/.test(no[3].text) && !no[0].text.includes("Week"), "the host's own folder, another place, one that isn't there, a folder: refused with why", no.map((r) => r.text));
}
// File tools can repair a damaged board. Keep its original bytes first,
// including both notes that would otherwise share a single id.
{
  const O = openTools("repairs", { cwd: join(home, "work"), strict: () => true, secrets: () => [], hostDir: dir, boards });
  const original = '{"nodes":[{"id":"a","text":"A"},{"id":"a","text":"B"}]}';
  for (const via of ["host", "open model"]) for (const how of ["remove", "rename", "replace"]) {
    noTrash(); put(original);
    const file = (name, args) => via === "host" ? T.call("repairs", name, { path: P, ...args })
      : O.call(name, { path: "plan.board.json", ...args }, new AbortController().signal);
    const expected_revision = /revision (sha256:[0-9a-f]+)/.exec((await file("read")).text)?.[1];
    const repair = how === "replace" ? await file("write", { expected_revision, content: '{"nodes":[]}' })
      : how === "rename" ? await file("edit", { expected_revision, old_string: '"id":"a","text":"B"', new_string: '"id":"b","text":"B"' })
      : await file("edit", { expected_revision, old_string: '{"id":"a","text":"A"},', new_string: "" });
    const saved = trash(), now = get().nodes;
    ok(expected_revision && !repair.isError && saved.length === 1 && saved[0].text === original &&
      (how === "replace" ? !now.length : how === "rename" ? now[1]?.id === "b" : now.length === 1 && now[0].text === "B"),
      `${via} keeps both original notes in Trash before a repair (${how})`, [repair.text, saved.length, now]);
  }
  noTrash();
}
// ================= a code item run on a copy
{
  put(PLAN); ran = []; const was = readFileSync(FILE, "utf8");
  reply = ({ board }) => ({ out: JSON.stringify({ items: board.nodes.map((n) => ({ id: n.id, status: "ok", stdout: n.id === "c2" ? "a line\n" : "", stderr: "", outputs: n.id === "c2" ? [{ type: "text/plain", text: "0" }] : [] })) }), err: "", late: false });
  let r = await wb("run", { id: "c2" }); const x = ran[0];
  ok(!r.isError && /\[c2\] \(Sage\) was run on a copy, after the 1 before it; the whiteboard isn't changed\. Its output:\na line\n0$/.test(r.text), "its output, after the code before it", r.text);
  ok(x.args.slice(0, 2).join() === "board,run" && x.board.mode === "sage" && x.board.nodes.map((n) => n.code).join() === "E = EllipticCurve([0,-1]),E.rank()" && x.cwd === x.at && !existsSync(x.cwd) && readFileSync(FILE, "utf8") === was && !readdirSync(tmp).length, "in a folder of its own, gone after; the whiteboard isn't touched", x);
  reply = ({ board }) => ({ out: JSON.stringify({ items: board.nodes.map((n) => ({ id: n.id, status: "failed", error: "Traceback\nNameError: E", outputs: [] })) }), err: "", late: false });
  r = await wb("run", { id: "c2" });
  ok(!r.isError && /It failed: Traceback\nNameError: E\n\(1 of the 1 before it failed; the first: NameError: E\)/.test(r.text), "a failure is said with its error", r.text);
  reply = null; r = await wb("run", { id: "c1" });
  ok(r.isError && /didn't finish: Error: no such thing/.test(r.text) && !readdirSync(tmp).length, "the program fails: said, nothing stays", r.text);
  const n = ran.length; r = await wb("run", { id: "p1" });
  ok(!r.isError && /isn't run here/.test(r.text) && ran.length === n, "standard Python: the answer says it isn't run here", r.text);
  held = true; r = await wb("run", { id: "c1" }); held = false;
  ok(r.isError && /sagebrush board run '\/.*plan\.board\.json' --json/.test(r.text) && ran.length === n, "an agent that's held back runs it itself, by its program's own rules", r.text);
}
// ================= an open model on this host
{
  const cwd = join(home, "work"), strict = { cwd, strict: () => true, secrets: () => [], hostDir: dir, boards, chat: "o1" }, free = { ...strict, strict: () => false }, sig = new AbortController();
  const names = (o) => toolSpecs(o).map((t) => t.name).filter((n) => n.startsWith("whiteboard_"));
  ok(names(strict).length === 4 && !names(strict).includes("whiteboard_run") && names(free).length === 5 && !names({ ...free, boards: undefined }).length, "strict: it reads and changes whiteboards, and runs no code", [names(strict), names(free)]);
  put(PLAN); const S = openTools("o1", strict), F = openTools("o1", free), call = (t, n, a, s = sig.signal) => t.call(`whiteboard_${n}`, a, s);
  let r = await call(S, "add", { path: "plan.board.json", kind: "note", text: "from the open model" });
  ok(!r.isError && get().nodes.at(-1).text === "from the open model", "a path as its file tools take it", r.text);
  writeFileSync(join(home, "out.board.json"), JSON.stringify(PLAN));
  r = await call(S, "read", { path: "../out.board.json" });
  ok(r.isError && /strict mode/.test(r.text) && !/Week/.test(r.text) && !(await call(F, "read", { path: "../out.board.json" })).isError && (await call(S, "run", { path: "plan.board.json", id: "c1" })).isError, "strict: only in its working folder, and no run even if it asks", r.text);
  const w = await S.call("write", { path: "plan.board.json", content: "{}", expected_revision: "x" }, sig.signal), e = await S.call("edit", { path: "plan.board.json", old_string: "Week 3", new_string: "x" }, sig.signal);
  ok(w.isError && e.isError && get().title === "Week 3" && /whiteboard_change/.test(e.text), "its write and edit leave a whiteboard to these tools", [w.text, e.text]);
  const stop = new AbortController(); ended = []; reply = async () => { await until(() => ended.length); throw new Error("stopped: the turn it was for ended"); };
  const going = call(F, "run", { path: "plan.board.json", id: "c1" }, stop.signal); setTimeout(() => stop.abort(), 20);
  r = await going; reply = null;
  ok(r.isError && /stopped/.test(r.text) && ended.join() === "o1" && !readdirSync(tmp).length, "the person's Stop ends the run too", [r.text, ended]);
}
// The caller can act on a refusal only if its answer really gave the new words.
{
  const O = openTools("reader", { cwd: join(home, "work"), strict: () => true, secrets: () => [], hostDir: dir, boards });
  const call = (name, a = {}, signal = new AbortController().signal) => O.call("whiteboard_" + name, { path: "plan.board.json", ...a }, signal);
  put({ nodes: [{ id: "a", text: "old" }] });
  await call("read");
  put({ nodes: [{ id: "a", text: "new words\nsecond line" }] });
  const r = await call("change", { id: "a", text: "mine" });
  ok(r.isError && r.text.includes("new words\nsecond line") && get().nodes[0].text.startsWith("new words"), "an open model sees the whole changed text", r.text);
  for (const stage of ["write:placed", "drop:done"]) {
    const adding = stage === "write:placed";
    put({ nodes: [{ id: "a" }, { id: "b" }], edges: [{ from: "a", to: "b" }, { from: "a", to: "b" }] });
    await call("read");
    let fired = false;
    place.race = (s) => { if (!fired && s === stage) { fired = true; put({ ...get(), title: "ours too" }); } };
    try { await (adding ? call("add", { kind: "note", text: "once" }) : call("delete", { ids: ["a->b"] })); }
    finally { place.race = () => {}; }
    const d = get();
    ok(fired && d.title === "ours too" && (adding ? d.nodes.length === 3 : d.edges.length === 1), "a save after " + stage + " never applies a step twice", d);
  }
  put({ nodes: [{ id: "a" }, { id: "b" }], edges: [{ from: "a", to: "b" }, { from: "a", to: "b" }] });
  await call("read");
  place.race = (s) => { if (s === "write:before-capture") { place.race = () => {}; put({ ...get(), edges: get().edges.slice(1) }); } };
  const result = await call("delete", { ids: ["a->b"] });
  ok(result.isError && get().edges.length === 1, "a retry never deletes an identical successor", result);
  const stop = new AbortController();
  place.race = (s) => { if (s === "write:before-capture") { place.race = () => {}; put({ nodes: [], title: "typed" }); setTimeout(() => stop.abort(), 5); } };
  const stopped = await call("add", { text: "late" }, stop.signal);
  ok(stopped.isError && stop.signal.aborted && !get().nodes.length, "Stop during the retry leaves the saved board alone", stopped);
}
{
  const chat = "twice", call = (name, a) => wb(name, a, chat);
  noTrash();
  put({ pages: [{ nodes: [{ id: "a", text: "new" }] }, { nodes: [{ id: "a", text: "old" }] }] });
  await call("read");
  const d = get(); d.pages[1].nodes[0].text = "new"; put(d);
  const first = await call("delete", { page: 2, ids: ["a"] });
  await call("read");
  const second = await call("delete", { page: 2, ids: ["a"] });
  ok(first.isError && !second.isError && trash().some((t) => canon(JSON.parse(t.text)) === canon(d)), "equal words on two pages need separate reads and a backup before deletion", [first, second]);
  noTrash();
  place.race = (s) => { if (s === "write:before-capture") { place.race = () => {}; put({ nodes: [], title: "typed" }); setTimeout(() => boards.stop(chat), 5); } };
  const stopped = await call("add", { kind: "note", text: "late" });
  ok(stopped.isError && !get().nodes.length, "an end to the turn cancels retries without a signal too", stopped);
}
{
  const chat = "restored", call = (name, a) => wb(name, a, chat);
  noTrash(); put({ nodes: [{ id: "a", text: "A" }, { id: "b", text: "B" }] });
  await call("read");
  await call("delete", { ids: ["a"] });
  const back = place.restore(trash()[0].id);
  const r = await call("delete", { ids: ["b"] });
  ok(!r.isError && trash().some((t) => node(JSON.parse(t.text), "b")?.text === "B"), "after a restore, a fresh copy before deleting the next note", r.text);
  rmSync(back.path);
  noTrash();
  put({ nodes: [{ id: "n", text: "a" }] });
  await call("read"); await call("change", { id: "n", text: "b" });
  put({ ...get(), steps: [{ focus: "n", say: "new tour words" }] });
  const first = await call("delete", { ids: ["n"] });
  await call("read"); const second = await call("delete", { ids: ["n"] });
  ok(first.isError && !second.isError && trash().some((t) => t.text.includes("new tour words")), "new tour narration is read and backed up before removal", [first, second]);
  noTrash();
  put({ nodes: [{ id: "a", text: "A" }, { id: "a", text: "B" }] });
  const rev = /revision (sha256:[0-9a-f]+)/.exec((await T.call(chat, "read", { path: P })).text)[1];
  const fix = await T.call(chat, "edit", { path: P, old_string: '"id":"a","text":"B"', new_string: '"id":"b","text":"B"', expected_revision: rev });
  ok(!fix.isError && node(get(), "b")?.text === "B", "a revision-checked repair of a repeated id", fix.text);
  const seed = "1".repeat(64);
  put({ seed, nodes: [{ id: "roll", code: "import random\nprint(random.random())" }] });
  ran = []; reply = () => ({ out: '{"items":[{"id":"roll","status":"ok","stdout":"1"}]}', err: "" });
  const run = await call("run", { id: "roll" }); reply = null;
  ok(!run.isError && ran[0]?.board.seed === seed && ran[0]?.board.nodes[0].id === "roll", "the copy keeps the seed and cell key used by board run", ran[0]);
  const huge = JSON.stringify({ nodes: [{ id: "a", text: "hi" }], padding: "" });
  put(huge.replace('""', '"' + "x".repeat((16 << 20) - 16 - huge.length) + '"'));
  const big = await call("add", { kind: "note", text: "too far" });
  ok(big.isError && get().nodes.length === 1 && !(await call("read")).isError, "an addition cannot make the file too big to read", big.text.slice(0, 180));
}
// ================= the assembled host has them, and says so
{
  const H = startHost({ dir: join(home, "h2"), name: "lab", home, work: join(home, "work"), origins: ["http://127.0.0.1:1"], site: "http://127.0.0.1:1", given: {}, log: () => {} });
  put(PLAN); const c = H.chats.create("claude", "one").id, r = await H.tools.call(c, "whiteboard_add", { path: P, kind: "note", text: "here" });
  ok(!r.isError && get().nodes.at(-1).text === "here", "in an assembled host", r.text);
  ok(/whiteboard_read shows its items by id/.test(H.chats.claude.o.system(c)), "an agent is told of them");
  await H.stop();
}

// ================= at random: a person with the whiteboard open, a Claude and an open model
const words = (text) => text.match(/\bp\d+z\b/g) ?? [];
// Count only words recoverable from disk at the end, never the person's old view.
// Each round starts from the last save. Sometimes the agent acts on an out-of-date read.
{
  let seed = 1741, deleted = 0;
  const pick = (n) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % n;
  const written = [], word = () => { const w = `p${written.length}z`; written.push(w); return w; };
  noTrash(); put({ nodes: [], steps: [] });
  for (let i = 0; i < 36; i++) {
    const id = `p${i}`, chat = "saved";
    const start = get(); start.nodes.push({ id, text: word() }); put(start);
    await wb("read", {}, chat);
    await wb("change", { id, text: "A suggestion" }, chat);
    const board = get();
    board.steps.push({ focus: id, say: word() });
    if (pick(3) === 0) board.nodes[0].text += " " + word();
    put(board);
    if (pick(2)) await wb("read", {}, chat);
    if ((await wb("delete", { ids: [id] }, chat)).isError) {
      await wb("read", {}, chat);
      await wb("delete", { ids: [id] }, chat);
    }
    if (!get().nodes.length) deleted++;
    else break;
  }
  const saved = new Set(words([readFileSync(FILE, "utf8"), ...trash().map((t) => t.text)].join(" ")));
  const missing = written.filter((w) => !saved.has(w));
  ok(deleted === 36 && !missing.length, "random saves in turns: every word the person wrote remains on the board or in the Trash", { deleted, missing });
  noTrash();
}
async function random(seed) {
  let fine = true; const sure = (c, what, detail) => { if (!c && fine) ok(fine = false, `seed ${seed}: ${what}`, detail); };
  let x = seed * 7919 + 17; const rnd = (n) => { x = (Math.imul(x, 1103515245) + 12345) >>> 0; return (x >>> 8) % n; }, pick = (l) => l[rnd(l.length)];
  noTrash(); boards.forget("r1"); boards.forget("r2");
  let count = 0; const word = () => `p${++count}z`, live = new Set(), mark = (t) => { for (const w of words(t)) live.add(w); return t; };
  const all = (d) => { const out = [], walk = (l, p) => { for (const n of l ?? []) { out.push({ n, l, p }); walk(n.children, p); } }; for (const p of d.pages ?? [d]) walk(p.nodes, p); return out; };
  let doc = { title: "R", keep: { me: seed }, nodes: [{ id: "a", text: mark(`one ${word()}`), mystery: 1 }, { id: "b", code: mark(`x = 1 # ${word()}`) }, { id: "g", kind: "group", children: [{ id: "c", text: mark(`in ${word()}`) }] }], edges: [{ from: "a", to: "b", label: mark(word()) }] };
  if (rnd(3) === 0) doc = { title: "R", keep: { me: seed }, pages: [{ id: "q1", nodes: doc.nodes, edges: doc.edges }, { id: "q2", nodes: [{ id: "d", text: mark(word()) }], edges: [] }] };
  put(doc);
  let base = copy(doc), mine = copy(doc);
  const O = openTools("r2", { cwd: join(home, "work"), strict: () => true, secrets: () => [], hostDir: dir, boards }), sig = new AbortController().signal;
  const agents = [(n, a) => wb(n, a, "r1"), (n, a) => O.call(`whiteboard_${n}`, { path: "plan.board.json", ...a }, sig)];
  // (what the person took away themselves, by the words that went from what they see)
  const edit = (f) => { const before = words(JSON.stringify(mine)); f(mine); const now = new Set(words(JSON.stringify(mine))); for (const w of before) if (!now.has(w)) live.delete(w); for (const w of now) if (!before.includes(w)) live.add(w); };
  const person = () => edit((d) => {
    const l = all(d), it = l.length ? pick(l) : null, pages = d.pages ?? [d];
    switch (rnd(6)) {
      case 0: case 1: pick(pages).nodes.push({ id: `u${count}`, text: word() }); break;
      case 2: if (it && typeof it.n.text === "string") it.n.text += `\n${word()}`; break;
      case 3: if (it && typeof it.n.code === "string") it.n.code = `y = 2 # ${word()}`; break;
      case 4: if (it) { it.n.x = rnd(900); it.n.y = rnd(900); } break;
      default: if (it && it.n.kind !== "group" && l.length > 3) { it.l.splice(it.l.indexOf(it.n), 1); it.p.edges = (it.p.edges ?? []).filter((e) => e.from !== it.n.id && e.to !== it.n.id); }
    }
  });
  // (as an open whiteboard does: what's in the file is taken in, and the two together saved)
  const sync = () => { const theirs = get(), r = takeIn(base, mine, theirs); if (!r) throw new Error("not taken in"); mine = copy(r.doc); base = copy(r.doc); put(r.doc); };
  const said = [];
  for (let i = 0; i < 24; i++) {
    const who = rnd(3);
    if (who === 0) { person(); if (rnd(2)) sync(); }
    else {
      const a = agents[who - 1], l = all(get()), it = l.length ? pick(l) : null, id = it?.n.id ?? "none";
      const step = async () => { switch (rnd(8)) {
        case 0: return a("read", {});
        case 1: return a("read", { id });
        case 2: return a("add", { kind: "note", text: `an agent's ${i}` });
        case 3: return a("add", { kind: "arrow", from: id, to: l.length ? pick(l).n.id : "none", text: "so" });
        case 4: return a("change", { id, x: rnd(500), y: rnd(500) });
        case 5: case 6: return a("change", { id, text: `rewritten by an agent ${i}` });
        default: return a("delete", { ids: [id], with_contents: rnd(2) === 1 });
      } };
      const was = get(), r = await step(), now = get(); said.push(r.text);
      if (r.isError) sure(JSON.stringify(was) === JSON.stringify(now), `a step refused changes nothing`, r.text);
      sure(!/ failed: /.test(r.text.slice(0, 40)), `an answer, not a fault`, r.text);
    }
    // (the person's words: in the file, in what the person has open and hasn't saved, or in the Trash)
    const there = new Set(words([readFileSync(FILE, "utf8"), JSON.stringify(mine), ...trash().map((t) => t.text)].join(" "))), lost = [...live].filter((w) => !there.has(w));
    sure(!lost.length, `step ${i}: no word of the person's is lost`, { lost, said: said.at(-1) });
    if (lost.length) return { copies: 0, fine };
  }
  sync();
  const d = get();
  let opens = ""; try { for (let p = 0; p < (d.pages?.length || 1); p++) layout(pageView(cleanDoc(d), p), undefined, { deferRoutes: true }); } catch (e) { opens = String(e); }
  sure(!opens && d.keep?.me === seed && all(d).every(({ n }) => n.id !== "a" || n.mystery === 1), `it opens, with what this doesn't know`, opens || d.keep);
  return { copies: trash().length, fine };
}
// ================= notes of very many lines: every tool answers soon (nothing else of the host runs meanwhile)
for (const [what, line] of [["a paragraph", "2026-12-29 12:00:01 cost $5 ok\n"], ["a quote", "> cost $5 ok\n"]]) {
  put({ ...PLAN, nodes: [...PLAN.nodes, { id: "log", text: line.repeat(60_000) }, { id: "o", shape: "circle", text: "round", w: 90, h: 90 }] });
  const took = [], call = async (name, a) => { const t = performance.now(), r = await wb(name, a, "long " + what); took.push(`${name} ${Math.round(performance.now() - t)} ms`); return r; };
  const rs = [await call("read"), await call("read", { id: "log" }), await call("add", { kind: "note", text: "short $x$" }), await call("change", { id: "o", x: 900, y: 900 }), await call("add", { kind: "note", text: line.repeat(60_000) }), await call("delete", { ids: ["n2"] })];
  ok(rs.every((r) => !r.isError) && /more than 10,000 lines, so its formulas weren't checked/.test(rs[4].text) && !/weren't checked/.test(rs[2].text) && took.every((t) => Number(/ (\d+) ms/.exec(t)[1]) < 8000), `${what} of 60,000 lines: ${took.join(", ")}`, rs.map((r) => r.text.slice(-200)));
}
const only = process.env.SEED ? [Number(process.env.SEED)] : Array.from({ length: Number(process.env.SEEDS ?? 60) }, (_, i) => i + 1);
let copies = 0, good = 0; for (const s of only) { const r = await random(s); copies += r.copies; good += r.fine; }
ok(good === only.length, `${only.length} random whiteboards: no word of the person's lost, nothing changed by a step refused, each opens`, good);
ok(process.env.SEED || copies > only.length / 2, "…and the steps did take away what the person wrote, often enough to say so", copies);
console.log(`${only.length} random whiteboards, ${(copies / only.length).toFixed(1)} copies in the Trash each`);
done();
