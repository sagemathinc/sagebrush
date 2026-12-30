// ci: web-runner order=374 runner=bun
// The merge of two copies of a chat (web/workspace/agent-chat/thread-merge.ts) as a join: copies that several tabs changed
// at random, connected to one agent or to two, or with an open model and its working folder, merged in any order and grouping, give one chat; a copy merged with what it is
// already part of changes nothing, to the byte, so no tab writes it again; and tabs that merge and write in any order
// come to one copy and stop writing.
//   bun web/workspace/agent-chat/test-thread-merge.mjs [sequences] [first seed]
const { mergeThread, places, putRuns, runsOf } = await import("./thread-merge.ts");
const { isNamed, retitle, titled, titleOf } = await import("./title.ts");
const N = Number(process.argv[2] ?? 6000), FIRST = Number(process.argv[3] ?? 1);
const mulberry32 = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const sorted = (_k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v);
// (each entry's place, whether kept with it or its time says it)
const canon = (x) => { const p = places(x.entries); return JSON.stringify({ ...x, entries: x.entries.map((e, i) => ({ ...e, pos: p[i] })) }, sorted); };
const clone = (x) => JSON.parse(JSON.stringify(x));

function sequence(seed) {
  const rnd = mulberry32(seed), int = (n) => Math.floor(rnd() * n), chance = (p) => rnd() < p, pick = (xs) => xs[int(xs.length)];
  let time = 1000, n = 0;
  const at = () => (time += int(3)); // (often the same millisecond)
  // ---- the agents: each its own log, one run after another
  const agents = ["Claude", "Other"].map((name, i) => ({ name, run: `${i}-1`, runs: 1, since: 1, log: [], turn: null, answers: {} }));
  const speak = (a) => {
    const seq = a.log.length + 1;
    if (!a.turn) { a.turn = "T" + ++n; a.answers[a.turn] = chance(0.2) ? "" : "u" + String(int(n)).padStart(4, "0"); a.log.push({ seq, turn: a.turn, type: "start", time: at() }); return; }
    const type = pick(["text", "text", "text", "tool", "card", "revise", "art", "end"]);
    a.log.push({ seq, turn: a.turn, type, time: at(), text: "w" + seq + " " });
    if (type === "end") a.turn = null;
  };
  // ---- a tab's copy changes: by the log of the agent it is connected to, or by the person
  const ops = {
    hear: (t, a) => {
      const own = () => (t.agent_instance === a.run ? t : t.agent_runs?.[a.run]);
      if (!own()) { putRuns(t, runsOf(t).set(a.run, { agent_seq: 0, agent_since: a.since, agent_name: a.name })); t.agent = true; }
      const c = own(), e = a.log[c.agent_seq];
      if (!e) return;
      c.agent_seq = e.seq;
      let turn = t.entries.find((x) => x.turn_id === e.turn);
      if (!turn) t.entries.push((turn = { kind: "turn", turn_id: e.turn, state: "running", parts: [], tools: {}, attention: {}, started: e.time + int(2), agent: a.name }));
      if (turn.outcome && !turn.left) return;
      if (turn.left) { if (e.type !== "end") { turn.v = (turn.v ?? 0) + 1; return; } delete turn.left; }
      if (turn.away) { delete turn.away; turn.v = (turn.v ?? 0) + 1; }
      turn.seq = e.seq;
      turn.answers = a.answers[e.turn];
      const m = turn.parts.findLast((p) => p.kind === "message");
      if (e.type === "text") { if (m) m.text += e.text; else turn.parts.push({ kind: "message", id: "m", revision: 1, text: e.text }); }
      if (e.type === "revise" && m) { m.revision++; m.text = ""; }
      if (e.type === "tool") { const open = Object.values(turn.tools).find((x) => x.status === "running"); if (open) { open.status = "ok"; open.output = e.text; } else turn.tools["k" + e.seq] = { id: "k" + e.seq, status: "running" }; }
      if (e.type === "card") { const open = Object.values(turn.attention).find((x) => x.state === "open"); if (open) open.state = "approved"; else turn.attention["c" + e.seq] = { id: "c" + e.seq, state: "open" }; }
      if (e.type === "art") { const x = { id: "a", title: "A", body: e.text, turn_id: e.turn, seq: e.seq }; t.artifacts = [...t.artifacts.filter((y) => y.id !== "a"), x]; }
      if (e.type === "end") Object.assign(turn, { state: "completed", outcome: "completed", finished: e.time });
    },
    write: (t, a) => { const id = "u" + String(++n).padStart(4, "0"); t.entries.push({ kind: "user", id, text: id, mode: "queued", time: at(), to: { agent: a.name, run: a.run }, ...(chance(0.2) ? { ahead: time } : {}) }); t.queue = [...(t.queue ?? []), id]; retitle(t); },
    send: (t) => { const id = t.queue?.[0], e = id && t.entries.find((x) => x.id === id); if (!e) return; e.mode = "sent"; delete e.to; delete e.ahead; dequeue(t, id); },
    unsend: (t) => { const id = pick(t.queue ?? [""]), e = t.entries.find((x) => x.id === id); if (!e) return; e.unsent = true; e.v = (e.v ?? 0) + 1; if (chance(0.5)) e.unsent_why = "run"; dequeue(t, id); },
    again: (t, a) => { const e = t.entries.find((x) => x.unsent); if (!e) return; delete e.unsent; delete e.unsent_why; e.to = { agent: a.name }; e.v = (e.v ?? 0) + 1; t.queue = [...(t.queue ?? []), e.id]; },
    remove: (t) => { const e = t.entries.find((x) => x.kind === "user" && x.mode === "queued"); if (!e) return; const named = isNamed(t); t.entries = t.entries.filter((x) => x !== e); if (!named) titled(t, titleOf(t)); t.removed = [...(t.removed ?? []), e.id].sort(); dequeue(t, e.id); },
    steer: (t) => { const turn = t.entries.findLast((x) => x.kind === "turn" && !x.outcome); if (!turn) return; const id = "s" + String(++n).padStart(4, "0"); t.entries.push({ kind: "user", id, text: id, mode: "steer", time: at(), receipt: "delivered" }); turn.parts.push({ kind: "steer", id }); retitle(t); },
    // (one on its way into a turn that runs in a page, then given to its agent, or not)
    word: (t) => { const id = "w" + String(++n).padStart(4, "0"); t.entries.push({ kind: "user", id, text: id, mode: "queued", steers: true, time: at(), to: { here: true } }); retitle(t); },
    given: (t) => { const e = t.entries.find((x) => x.steers); if (!e) return; delete e.steers; delete e.to; if (chance(0.5)) { e.mode = "steer"; e.receipt = "delivered"; } else { e.unsent = true; e.v = (e.v ?? 0) + 1; e.unsent_why = "turn"; } },
    away: (t) => { const x = t.entries.findLast((x) => x.kind === "turn" && !x.outcome); if (x) { x.away = true; x.v = (x.v ?? 0) + 1; } },
    leave: (t) => { const x = t.entries.findLast((x) => x.kind === "turn" && !x.outcome); if (x) { delete x.away; Object.assign(x, { left: true, state: "interrupted", outcome: "interrupted", finished: at(), v: (x.v ?? 0) + 1 }); } },
    // (an open model's chat: its context cleared, its working folder named, a file of an older folder opened again; and a
    //  turn whose message an earlier page guessed)
    clear: (t) => { t.entries.push({ kind: "user", id: "c" + String(++n).padStart(4, "0"), text: "Context cleared", mode: "note", marker: "context-cleared", time: at() }); if (t.openModel) delete t.openModel.preamble; },
    folder: (t) => { const line = cleared(t); if (t.omFolder && (t.omFolderAt ?? "") === line) return; if (t.omFolder) t.omOld = [...(t.omOld ?? []), t.omFolder]; t.omFolder = "/A/" + ++n; t.omFolderAt = line; },
    back: (t) => { if (!t.omFolder) return; const line = cleared(t), paths = t.omBack?.at === line ? t.omBack.paths : [], p = "/A/file" + int(5); if (!paths.includes(p)) t.omBack = { at: line, paths: [...paths, p].slice(-3) }; },
    model: (t) => { t.openModel = { ...t.openModel, id: "model " + ++n }; },
    guess: (t) => { const x = t.entries.find((x) => x.kind === "turn" && x.seq === undefined && x.answers === undefined); if (x) x.answers = "guessed"; },
    move: (t) => { if (t.entries.length < 3) return; const i = int(t.entries.length - 1), [e] = t.entries.splice(i, 1); delete e.pos; t.entries.splice(i + 1, 0, e); },
  };
  const cleared = (t) => t.entries.findLast((e) => e.marker === "context-cleared")?.id ?? "";
  const dequeue = (t, id) => { t.queue = (t.queue ?? []).filter((x) => x !== id); if (!t.queue.length) delete t.queue; };
  // (the fields a person changes, merged three ways against a base: only where there is one)
  const fields = { title: (t) => { t.title = "title " + ++n; if (chance(0.5)) t.named = true; }, pin: (t) => { if (t.pinned) delete t.pinned; else t.pinned = true; }, close: (t) => { t.closed = chance(0.5) || !t.closed?.length ? [...(t.closed ?? []), "f" + int(4)].filter((x, i, xs) => xs.indexOf(x) === i) : t.closed.slice(1); } };
  const live = (t, k) => {
    for (let i = int(12); i > 0; i--) {
      const a = k === 2 ? pick(agents) : agents[k];
      if (chance(0.4)) speak(a);
      if (chance(0.03)) { a.run = `${a.run[0]}-${++a.runs}`; a.since = ++time; a.log = []; a.turn = null; }
      const [f] = pick([[ops.hear], [ops.hear], [ops.hear], [ops.hear], ...Object.values(ops).map((f) => [f])]);
      f(t, a);
    }
  };
  const fail = (what, ...x) => { throw Object.assign(new Error(what), { more: x }); };
  const first = { id: "c", title: chance(0.3) ? "Chat" : "New chat", entries: [], artifacts: [], applied_seq: 0, ...(chance(0.4) ? { openModel: { id: "model", preamble: "summary" } } : {}) };
  live(first, 2);
  // ---- as a join, without a base
  const [a, b, c] = [0, 1, 2].map((k) => { const t = clone(first); live(t, k); return t; });
  const m = (x, y) => clone(mergeThread(undefined, clone(x), clone(y)));
  const all = m(m(a, b), c), way = { "b a, c": m(m(b, a), c), "a, b c": m(a, m(b, c)), "c, a b": m(c, m(a, b)), "b, a c": m(b, m(c, a)) };
  if (canon(m(a, b)) !== canon(m(b, a))) fail("the order of two copies changes their merge", m(a, b), m(b, a));
  // (a message removed in one copy and sent in another stays: where it goes, a grouping that dropped it first can't say)
  const kept = all.removed?.some((id) => all.entries.some((e) => e.id === id));
  // (nor of two turns' writes to one artifact, which turn was later, where each tab has its own time for its start)
  const most = (x) => canon({ ...x, artifacts: x.artifacts.length });
  // (and what stood beside a removed message in the same millisecond has its place by it in the copies that had it)
  if (!all.removed) for (const [k, x] of Object.entries(way)) if (most(x) !== most(all)) fail("the order of merging changes the merge", k, all, x);
  if (!kept) for (const x of [a, b, c, all, m(a, b)]) if (JSON.stringify({ ...m(x, all), artifacts: all.artifacts }) !== JSON.stringify(all)) fail("merging what is in already changes the chat", all, m(x, all));
  for (const x of [a, b, c]) if (JSON.stringify(m(x, x)) !== JSON.stringify(x)) fail("a chat merged with itself changes", x, m(x, x));
  // ---- tabs over one store, each with its base, reading and writing in any order
  let stored = { rev: 1, json: JSON.stringify(first) }, writes = 0, given = 0;
  const tabs = [0, 1, 2].map(() => ({ t: clone(first), base: { ...stored } }));
  const sync = (x) => {
    if (x.base.rev !== stored.rev) x.t = clone(mergeThread(JSON.parse(x.base.json), x.t, JSON.parse(stored.json)));
    const json = JSON.stringify(x.t);
    if (json !== stored.json) { stored = { rev: stored.rev + 1, json }; writes++; }
    x.base = { ...stored };
  };
  for (let i = 0; i < 6; i++) { const k = int(3); live(tabs[k].t, k); if (chance(0.4)) { const f = pick(Object.values(fields)); f(tabs[k].t); if (tabs[k].t.named) given++; } if (chance(0.6)) sync(tabs[k]); }
  for (let i = 0; i < 3; i++) for (const x of [...tabs].sort(() => rnd() - 0.5)) sync(x);
  const was = writes;
  for (let i = 0; i < 3; i++) for (const x of [...tabs].sort(() => rnd() - 0.5)) sync(x);
  if (writes !== was) fail("the tabs go on writing", stored);
  // (a name the person gave is never written over by a title the page made)
  if (given && !/^title /.test(tabs[0].t.title)) fail("a name the person gave is lost", given, tabs[0].t);
  for (const x of tabs) if (JSON.stringify(x.t) !== stored.json) fail("the tabs' copies differ", x.t, JSON.parse(stored.json));
  return all.entries.length;
}

const failures = new Map();
let entries = 0;
for (let seed = FIRST; seed < FIRST + N; seed++) {
  try { entries += sequence(seed); } catch (e) { const f = failures.get(e.message) ?? { n: 0, seed, more: e.more, stack: e.more ? "" : e.stack }; f.n++; failures.set(e.message, f); }
}
for (const [what, f] of failures) console.log("FAIL", what, `(${f.n} of ${N}, first seed ${f.seed})`, process.env.TRACE ? JSON.stringify(f.more, null, 1) : (JSON.stringify(f.more) ?? "").slice(0, 300), f.stack);
// What a web tool was given isn't kept: a copy an earlier page wrote with it doesn't bring it back, whichever is merged into which
// (the one that has it is further on: its row is the one taken).
{
  const copy = (input) => ({ id: "k", title: "K", artifacts: [], entries: [{ kind: "turn", turn_id: "t", state: "completed", outcome: "completed", parts: [{ kind: "tool", call: "a" }, { kind: "tool", call: "b" }], attention: {}, started: 1, finished: 2, tools: {
    a: { call: "a", tool: "WebSearch", name: "WebSearch", summary: "", status: "ok", output: input ? "further on" : "", ...(input ? { input } : {}) },
    b: { call: "b", tool: "run_python", name: "run_python", summary: "", status: "ok", output: "", input: "print(1)" } } }] });
  for (const [mine, theirs] of [["orchid colors", ""], ["", "orchid colors"], ["orchid colors", "orchid colors"]]) for (const old of [false, true]) {
    // (and the copies merged stay as they were)
    const [x, y] = [copy(mine), copy(theirs)], were = JSON.stringify([x, y]);
    mergeThread(undefined, x, y, old);
    if (JSON.stringify([x, y]) !== were) { console.log("FAIL a merge changed what it merged", [mine, theirs, old]); process.exit(1); }
    const got = JSON.stringify(mergeThread(undefined, copy(mine), copy(theirs), old));
    if (/orchid/.test(got) || !/print\(1\)/.test(got)) { console.log("FAIL a search's words came back in a merge", [mine, theirs, old], got); process.exit(1); }
  }
}

console.log(failures.size ? "test-thread-merge: failed" : `ok: the merge of a chat's copies, ${N} sequences (${entries} entries)`);
process.exit(failures.size ? 1 : 0);
