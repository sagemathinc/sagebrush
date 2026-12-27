// ci: checks.1 order=63 runner=bun
// Nothing that somebody wrote on the shared board is lost, and nothing the person asked for goes unseen, whatever is cleared
// out and whenever a connection is cut: two hosts with their own boards on disk, two browsers of the person's with two tabs
// each, at random. They post, answer, end and open again; take from each other what they lack, cut at any point; are
// restarted; are on or off for two weeks or two months; can't write their board for a while; and a tab hears late.
//   bun web/agents/test-agents-global-kept.mjs [first seed] [seeds]
import { renameSync } from "node:fs";
import { join } from "node:path";
import { openBoard } from "../../host/src/board/store.ts";
import { openPerson } from "../../host/src/board/person.ts";
import { bridgeBoard, withSigned } from "../../host/src/global/board.ts";
import { openCarry } from "../../host/src/global/carry.ts";
import { openGlobal } from "../../host/src/global/store.ts";
import { check, tempHome } from "../../host/test/kit.mjs";
import { browser } from "./test-global-kit.mjs";

const { ok, done } = check("agents-global-kept");
const home = tempHome(), first = Number(process.argv[2] ?? 0), SEEDS = Number(process.argv[3] ?? 40), DAY = 86_400_000, STEPS = 60;
const rng = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const scopes = new Set(["global"]), mac = new Uint8Array(32).fill(7), ALL = ["open", "claimed", "done", "quiet"];

function openHost(dir, id, now, signers, share) {
  const G = openGlobal({ dir: join(dir, "global"), macKey: mac, signers, now, share }), person = withSigned(openPerson({ dir: join(dir, "board"), seqFile: join(dir, "seq.json"), macKey: mac, host: id, now }), G, now);
  const B = bridgeBoard({ global: G, board: () => board, me: () => ({ host: id, name: id }), now }), open = () => openBoard({ dir: join(dir, "board"), macKey: mac, person, global: B.write, claims: B.claims, over: B.over, place: G.place, now }), board = open();
  B.start(); G.begin();
  return { id, G, board, /** its board as the disk has it */ disk: open };
}
/** A host as whoever connects to it has it: a few records at a time, and after so many calls the line is cut, maybe in the
 *  middle of what it's given. */
function line(h, any, cut) {
  let left = cut ? any(7) : Infinity;
  return { id: h.id, call: async (m, p) => {
    const last = left-- <= 0;
    if (last && (m !== "global.give" || any(2))) return { closed: true };
    if (m === "global.hello") return { result: { digest: h.G.digest(), words: h.G.words() } };
    if (m === "global.have") return { result: { ids: h.G.ids(), more: false } };
    if (m === "global.take") { const l = p.ids.flatMap((id) => h.G.get(id) ?? []), n = 1 + any(6); return { result: { records: l.slice(0, n).map((k) => k.rec), ages: l.slice(0, n).map(h.G.age), left: Math.max(0, l.length - n) } }; }
    const n = last ? any(p.records.length + 1) : p.records.length, r = await h.G.addAll(p.records.slice(0, n), "page", p.ages);
    return last ? { closed: true } : { result: r };
  } };
}
const meet = async (copy, h, any, cut) => { const c = openCarry(copy, 1e9, () => {}); await c.met(line(h, any, cut)); await c.settled(); c.stop(); };

/** What the person's own records in a copy ask for, told from what each says it comes after and nothing else: by the post,
 *  the words that may be shown of it. */
function asked(rows, keys) {
  const mine = rows.filter((r) => keys.has(r.rec.by.key)), by = new Map(rows.map((r) => [r.id, r])), out = new Map();
  const before = (r) => { const s = new Set(), todo = [...r.rec.after]; for (let id = todo.pop(); id; id = todo.pop()) if (!s.has(id)) { s.add(id); todo.push(...(by.get(id)?.rec.after ?? [])); } return s; };
  const seen = new Map(mine.map((r) => [r.id, before(r)])), ends = mine.filter((r) => r.rec.kind === "done" && !r.rec.data.open);
  for (const r of mine) if (r.rec.kind === "post") { const k = `${r.rec.of} ${r.rec.data.post}`; out.set(k, [...(out.get(k) ?? []), r]); }
  for (const [k, l] of out) {
    const tips = l.filter((r) => !l.some((x) => seen.get(x.id).has(r.id))), ends1 = (r) => !!r.rec.data.ended || ends.some((e) => e.rec.of === r.rec.of && seen.get(e.id).has(r.id));
    // (changed in two browsers at once: every copy shows the same one of the two; whether that one ended isn't told here)
    if (tips.some(ends1)) out.delete(k); else out.set(k, tips.map((r) => r.rec.data.text));
  }
  return out;
}

async function run(seed) {
  const r = rng(seed * 7919 + 17), any = (n) => Math.floor(r() * n), pick = (l) => l[any(l.length)], t = { now: Date.UTC(2026, 11, 20) }, now = () => t.now, dir = join(home, String(seed)), log = [], share = seed % 4 === 3 ? 24 : undefined;
  const keys = new Set(), hosts = [0, 1].map((i) => ({ dir: join(dir, `h${i}`), id: `host${i}` })), people = [];
  const start = (h) => Object.assign(h, { away: null }, openHost(h.dir, h.id, now, () => [...keys], share));
  const tab = async (p) => { const x = { p, news: [] }; Object.assign(x, await browser({ db: p.db, key: p.key, now, share, tell: (ids) => { for (const y of p.tabs) if (y !== x) y.news.push(ids); } })); p.db = x.db; p.key = x.key; p.tabs.push(x); return x; };
  const shut = (x) => { x.carry.stop(); x.copy.stop(); x.p.tabs.splice(x.p.tabs.indexOf(x), 1); }, hear = async (x) => { for (const ids of x.news.splice(0)) { await x.copy.heard(ids); await x.board.heard(); } };
  for (const h of hosts) start(h);
  for (let i = 0; i < 2; i++) { const p = { tabs: [] }; people.push(p); await tab(p); await tab(p); keys.add(p.key.key); }
  for (const [i, p] of people.entries()) await p.tabs[0].copy.vouch(people[1 - i].key.key, true);
  const tabsAll = () => people.flatMap((p) => p.tabs), said = new Map(), shown = hosts.map(() => new Set()), titles = hosts.map(() => new Map()); let n = 0;
  const word = () => `word${++n}x`, chat = (i) => "ab"[i].repeat(16);
  /** what a board shows: each post's words, by the thread and the post */
  const posts = (b, h) => new Map((h ? b.list(undefined, ALL) : b.list(ALL)).flatMap((x) => (x.posts.map((p) => [`${x.id} ${p.id}`, h ? b.textOf(x, p) : p.text]))));
  function wrong() {
    const where = [...hosts.map((h) => new Set([...h.G.all()].map((k) => k.rec.data.text))), ...people.map((p) => new Set([...p.db.rows.values()].map((x) => x.rec.data.text)))], disks = hosts.map((h) => h.away ?? posts(h.disk(), true));
    for (const [k, text] of said) if (!where.some((s) => s.has(text)) && !disks.some((d) => d.get(k) === text)) return `${text} (${k}) is nowhere`;
    for (const [i, h] of hosts.entries()) {
      const has = posts(h.board, true);
      for (const k of h.G.all()) if (k.rec.kind === "post") shown[i].add(`${k.rec.of} ${k.rec.data.post}`);
      if (!h.away) for (const k of shown[i]) if (!has.has(k)) return `${h.id} doesn't show ${k}, which it had`;
      for (const x of h.board.list(undefined, ALL)) { const was = titles[i].get(x.id); if (was && was !== x.title) return `${h.id} has ${x.id} as ${x.title}, which was ${was}`; if (/^T /.test(x.title)) titles[i].set(x.id, x.title); }
      const rows = [...h.G.all()], open = new Map(h.board.person.all().filter((x) => h.board.person.holds(x)).map((x) => [`${x.thread} ${x.id}`, x.text])), must = asked(rows, keys);
      for (const [k, l] of must) if (!l.includes(open.get(k))) return `${h.id} has ${l} (${k}), which holds, and gives its agents ${open.get(k)}`;
      for (const k of open.keys()) if (!must.has(k) && !rows.some((x) => x.rec.data.post === k.split(" ")[1] && rows.some((y) => y !== x && y.rec.data.post === x.rec.data.post))) return `${h.id} gives its agents ${k}, which ended`;
    }
    for (const x of tabsAll()) {
      const rows = [...x.copy.rows()], own = new Set([...x.copy.all()].filter((k) => k.person).map((k) => k.rec.by.key)), has = new Map(x.board.list(ALL).flatMap((th) => th.posts.filter((p) => p.by === "person" && !p.ended).map((p) => [`${th.id} ${p.id}`, p.text]))), it = `tab ${people.indexOf(x.p)}${x.p.tabs.indexOf(x)}`;
      for (const [k, l] of asked(rows, own)) if (!l.includes(has.get(k))) return `${it} has ${l} (${k}), which holds, and shows ${has.get(k)}`;
      const all = posts(x.board); for (const y of rows) if (y.rec.kind === "post" && !x.copy.over(y.rec.of) && !all.has(`${y.rec.of} ${y.rec.data.post}`)) return `${it} doesn't show ${y.rec.data.text}`;
    }
    return "";
  }
  /** …and a tab that has heard all is as one opened now. */
  async function sameTabs() {
    const look = (x) => JSON.stringify([x.copy.ids(), [...posts(x.board)].sort(), [...said.keys()].map((k) => k.split(" ")[0]).filter((y) => x.copy.over(y)), x.board.forMessage("never")]);
    for (const p of people) { for (const x of p.tabs) await hear(x); const f = await tab(p), l = p.tabs.map(look); shut(f); const y = l.find((z) => z !== l.at(-1)); if (y) { let i = 0; while (y[i] === l.at(-1)[i]) i++; return `a tab of ${people.indexOf(p)} isn't as one opened now: ${[y, l.at(-1)].map((z) => z.slice(Math.max(0, i - 90), i + 110)).join(" / ")}`; } }
    return "";
  }
  /** what a host's agent said: there's a record of it, whatever it was told */
  const noted = (h, w) => { const k = [...h.G.all()].find((x) => x.rec.data.text === w); if (k) said.set(`${k.rec.of} ${k.rec.data.post}`, w); return !!k; };
  const threads = (h) => join(h.dir, "board", "threads"), back = (h) => { if (h.away) renameSync(`${threads(h)}.away`, threads(h)); };
  const thread = (l) => pick(l)?.id, ops = {
    async host() { const h = pick(hosts), who = { conversation: chat(any(2)) }, w = word(), id = any(3) ? thread(h.board.list(undefined, ALL)) : undefined, kind = pick(["note", "note", "note", "question", "proposal"]); const r1 = id ? h.board.reply(id, { text: w, kind }, who, scopes) : h.board.post({ title: `T ${w}`, text: w, scope: "global", kind }, who, scopes); return `${h.id} ${id ?? "new"} ${w} ${r1.ok} ${noted(h, w)}`; },
    async hostEnd() { const h = pick(hosts), id = thread(h.board.list(undefined, ["open", "claimed", "quiet"])), who = { conversation: chat(any(2)) }, w = word(); if (!id) return ""; h.board.claim(id, who, scopes); const r1 = h.board.done(id, w, who, scopes); return `${h.id} ends ${id} ${r1.ok} ${noted(h, w)}`; },
    async agent() { const x = pick(tabsAll()), w = word(), id = any(3) ? thread(x.board.list(ALL)) : undefined, r1 = await x.board.tool(`chat${any(2)}`, id ? "board_reply" : "board_post", { ...(id ? { thread: id } : { title: `T ${w}` }), text: w }); if (!r1.isError) { const [k] = [...posts(x.board)].find(([, v]) => v === w) ?? ["nowhere shown"]; said.set(k, w); } return `agent in a tab ${id ?? "new"} ${w} ${!r1.isError}`; },
    async person() { const x = pick(tabsAll()), w = word(), id = any(4) ? thread(x.board.list(ALL)) : undefined, r1 = await x.call("board.post", { ...(id ? { thread: id } : { title: `T ${w}` }), text: w }); if (r1.result) said.set(`${r1.result.thread.id} ${r1.result.post.id}`, w); return `the person ${id ?? "new"} ${w} ${!!r1.result}`; },
    async change() { const x = pick(tabsAll()), p = pick((await x.call("board.mine", {})).result.posts); if (!p) return ""; const w = word(), a = any(3), r1 = await (a ? x.call("board.withdraw", { post: p.id, thread: p.thread }) : x.call("board.edit", { post: p.id, thread: p.thread, text: w })); if (r1.result && !a) said.set(`${p.thread} ${p.id}`, w); return `the person ${a ? "withdraws" : "changes"} ${p.id} ${!!r1.result}`; },
    async ends() { const x = pick(tabsAll()), id = thread(x.board.list(ALL)); if (!id) return ""; const is = any(4) > 0; await x.call("board.done", { thread: id, done: is }); return `the person ${is ? "ends" : "opens"} ${id}`; },
    async decide() { const x = pick(tabsAll()), p = pick((await x.call("board.proposals", {})).result.proposals); if (!p) return ""; await x.call("board.decide", { post: p.post.id, thread: p.thread.id, keep: false }); return `the person drops ${p.post.id}`; },
    async page(cut = any(3) > 0) { const x = pick(tabsAll()), h = pick(hosts); await meet(x.copy, h, any, cut); return `tab ${people.indexOf(x.p)}${x.p.tabs.indexOf(x)} meets ${h.id}${cut ? ", cut" : ""}`; },
    async link(cut = any(3) > 0) { const [a, b] = any(2) ? hosts : [...hosts].reverse(), G = a.G; await meet({ digest: G.digest, get: G.get, gone: G.gone, add: (l, id, ages) => G.addAll(l, id, ages), onChange: () => () => {} }, b, any, cut); return `${a.id} takes from ${b.id}${cut ? ", cut" : ""}`; },
    async restart() { const h = pick(hosts); h.G.stop(); back(h); start(h); return `${h.id} starts again`; },
    async disk() { const h = pick(hosts); if (h.away) return ""; h.away = posts(h.disk(), true); renameSync(threads(h), `${threads(h)}.away`); return `${h.id} can't write its board`; },
    async reload() { const p = pick(people); shut(pick(p.tabs)); await tab(p); return "a tab is opened again"; },
    async hears() { await hear(pick(tabsAll())); return "a tab hears"; },
    async days() { const d = pick([1, 15, 15, 61, 61]), on = [...hosts.map((h) => h.G), ...tabsAll().map((x) => x.copy)].filter(() => any(4) > 0); for (let i = 0; i < d; i++) { t.now += DAY; for (const c of on) await c.clear(); } return `${d} days, ${on.length} on`; },
  };
  const often = ["host", "host", "host", "agent", "person", "person", "change", "ends", "ends", "decide", "hostEnd", "page", "page", "page", "page", "link", "link", "link", "restart", "restart", "disk", "reload", "hears", "hears", "days", "days", "days"];
  try {
    for (let i = 0; i < STEPS; i++) {
      t.now += 1000 * any(3_600);
      const op = pick(often); log.push(`${i} ${op}: ${await ops[op]()}`);
      const bad = wrong() || (i % 10 === 9 ? await sameTabs() : "");
      if (bad) return { bad, log };
    }
    // (all connected for a while: every copy shows what the person asks for)
    for (const h of hosts) if (h.away) { h.G.stop(); back(h); start(h); }
    for (let i = 0; i < 4; i++) { t.now += 2 * 3_600_000; for (const p of people) for (const h of hosts) await meet(p.tabs[0].copy, h, any, false); for (let k = 0; k < 2; k++) await ops.link(false); }
    const bad = wrong() || await sameTabs(); if (bad) return { bad: `at the end: ${bad}`, log };
    const open = asked([...new Map([...hosts.flatMap((h) => [...h.G.all()]), ...people.flatMap((p) => [...p.db.rows.values()])].map((x) => [x.id, x])).values()], keys);
    for (const [k, l] of open) {
      for (const h of hosts) if (!l.includes(posts(h.board, true).get(k))) return { bad: `at the end ${h.id} doesn't show ${l}`, log };
      for (const x of tabsAll()) if (!l.includes(posts(x.board).get(k))) return { bad: `at the end a tab doesn't show ${l}`, log };
    }
    return { bad: "", log, n: said.size, went: hosts.reduce((s, h) => s + [...said.keys()].filter((k) => h.G.over(k.split(" ")[0])).length, 0) };
  } finally { for (const h of hosts) h.G.stop(); for (const x of tabsAll()) { x.carry.stop(); x.copy.stop(); } }
}
let n = 0, went = 0; const bad = [];
for (let s = first; s < first + SEEDS && bad.length < 3; s++) { const r = await run(s).catch((e) => ({ bad: e.stack, log: [] })); if (r.bad) bad.push([s, r.bad, r.log.slice(-60)]); else { n += r.n; went += r.went; } }
ok(!bad.length && went > 0, `${SEEDS} times two hosts and two browsers, at random: every post is on a host's board or in a copy, and what the person asks for is shown wherever it is (${n} posts, ${went} of them cleared out somewhere)`, bad);
done();
