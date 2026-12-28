// ci: web-hosts.1 order=55 runner=bun chrome
// The Board's memory of the threads it read (agents/board/threads.ts), in headless Chromium: the view and the page's part of
// it as they are, with the page's own board (agents/global/board.ts) over a store in memory, and one host that is made here,
// so that its answers can be held back, come in another order, or be about another moment. What was read is shown at once and
// says nothing that isn't so any more: how many have a post, one whose date has passed, a thread put right or gone; an answer
// to an older question never counts; the place, the focus and what is typed stay; the first rows are read ahead, a few at a
// time, and once; all of it goes with its host and with its thread; and the view works in a page that was opened before it.
//   CHROME=google-chrome bun web/agents/test-agents-board-kept.mjs
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url)), dir = mkdtempSync(join(tmpdir(), "sb-board-kept-")), src = (f) => JSON.stringify(join(here, f));
/** what runs in the page */
async function inPage({ openBoards, mountBoard, openCopy, storedIn, openNotes, openBoard, openServe }) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), frame = () => new Promise((r) => requestAnimationFrame(r)), b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const memStore = () => {
    const rows = new Map(), meta = new Map(), copy = (x) => (x === undefined ? x : structuredClone(x)); let last = Promise.resolve();
    return { newId: () => "page-000000000001", use: (write, run) => (last = last.catch(() => {}).then(() => { const table = (t, key) => ({ get: async (k) => copy(t.get(k)), put: (v, k) => { t.set(key ? v.id : k, copy(v)); }, delete: (k) => { t.delete(k); }, all: async () => copy([...t.values()]) }); return run({ records: table(rows, true), meta: table(meta) }); })) };
  };
  const NONE = { error: { code: -32601, message: "no such method" } }, GONE = { error: { code: -32602, message: "there's no such thread" } };
  const link = (id) => ({ record: { id, name: id }, client: null, gen: 0, down: undefined, notify: new Set(), state: new Set(), tried: new Set(), letGo: new Set(), opening: null, quiet: false, refused: false, removed: false, stopped: false });
  const on = (l, client) => { l.client = client; l.gen++; l.down = undefined; for (const f of [...l.state]) f(); };
  const tell = (l, thread) => { for (const f of [...l.notify]) f("board.changed", { thread }); };
  /** a host: its threads as `threads`, each {title, posts, …}; `hold(method, params, answer)`: what its answer waits for */
  function host(id) {
    const H = { id, link: link(id), threads: new Map(), log: [], n: 0, most: 0, hold: null };
    const holds = (p) => !!p.by.person && !p.ended && !(p.until && p.until <= Date.now()), out = (t, p) => (p.by.person ? { to: [], scope: "host", version: 1, thread: t.id, title: t.title, ...p, holds: holds(p), ...(holds(p) ? { seen: { n: 1, of: 2 } } : {}) } : p);
    const head = (t) => ({ id: t.id, title: t.title, scope: "host", created: 1, updated: t.updated ?? 1, state: "open", by: t.posts[0].by, replies: t.posts.length - 1, ...(t.untrusted ? { untrusted: true } : {}) });
    const verbs = {
      "board.list": () => ({ threads: [...H.threads.values()].map(head).sort((a, b) => b.updated - a.updated), more: false }),
      "board.mine": () => ({ posts: [...H.threads.values()].flatMap((t) => t.posts.filter(holds).map((p) => out(t, p))), trouble: null, limit: "", answers: true }),
      "board.proposals": () => ({ proposals: [] }), "board.reach": () => ({ agents: 2, wakes: 1 }), "messages.list": () => ({ agents: [] }), "board.seen": () => ({ agents: [], posts: {} }),
      "board.thread": (p) => { const t = H.threads.get(p.thread); if (!t) return H.others?.(p) ?? null; const end = p.before === undefined ? t.posts.length : t.posts.findIndex((x) => x.id === p.before), at = Math.max(0, end - p.max); return { thread: head(t), posts: t.posts.slice(at, end).map((x) => out(t, x)), more: at > 0 }; },
    };
    H.call = async (m, p = {}) => {
      if (m === "board.thread" && Object.keys(p).some((k) => !["thread", "max", "before"].includes(k))) return { error: { code: -32602, message: "there's no such field" } };
      const r = verbs[m] ? verbs[m](p) : undefined, a = structuredClone(r === undefined ? NONE : r === null ? GONE : { result: r });
      H.log.push({ m, thread: p.thread }); H.n++;
      const reads = m === "board.thread"; if (reads) H.most = Math.max(H.most, (H.now = (H.now ?? 0) + 1));
      try { await (H.hold?.(m, p, a) ?? sleep(2)); } finally { H.n--; if (reads) H.now--; }
      return a;
    };
    H.on = () => on(H.link, { call: H.call, get waiting() { return H.n; } });
    H.off = () => { H.link.client = null; H.link.down = "it went away"; for (const f of [...H.link.state]) f(); };
    H.tell = (t) => tell(H.link, t);
    H.asked = (t) => H.log.filter((x) => x.m === "board.thread" && x.thread === t).length;
    return H;
  }
  const agent = { conversation: "c1", handle: "tests" }, person = { person: true };
  let nth = 0;
  const idOf = (c) => `${c}${(++nth).toString(16).padStart(10, "0")}`;
  const post = (text, by = agent, x = {}) => ({ id: idOf("p"), n: ++nth, at: Date.now() - 60_000 + nth, by, ...(by === agent ? { kind: "note" } : {}), text, ...x });
  let S;
  /** a board as a page gives it that was opened before this view: it doesn't say whether its host let this browser go */
  const olderOf = (b) => b && new Proxy(b, { get: (x, k) => (k === "removed" ? undefined : x[k]), has: (x, k) => k !== "removed" && k in x });
  /** The page anew: the host K, the page's own board G, the view. `older`: what the page gives the view is as it was before it */
  async function open({ older = false, threads = [], first = async () => {} } = {}) {
    S?.view.gone(); document.querySelector("#board-page")?.remove(); sessionStorage.clear();
    const K = host("k"), G = { link: link("global"), peers: [{ id: "k", call: K.call }] }, k = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), s = memStore();
    const key = { key: b64(await crypto.subtle.exportKey("raw", k.publicKey)), sign: async (t) => b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.privateKey, typeof t === "string" ? new TextEncoder().encode(t) : t)) };
    const db = storedIn(s.use, s.newId), copy = await openCopy({ db, signer: async () => key }), notes = openNotes(copy), board = await openBoard(copy, notes, { peers: () => G.peers, flush: async () => {}, told: db.told }), serve = openServe(notes, board);
    G.log = []; G.call = async (m, p) => { G.log.push({ m, thread: p?.thread }); return serve(m, p); };
    /** the person's own, for every host */
    G.post = async (p) => { const r = await serve("board.post", p); if (r.error) throw new Error(r.error.message); tell(G.link, r.result.thread.id); return r.result; };
    for (const t of threads) K.threads.set(t.id, t);
    let list = [G.link.record, K.link.record]; await first(G, K);
    let view = null;
    const boards = openBoards({ hosts: () => list, link: (r) => (r.id === "k" ? K.link : G.link), open: async () => false, changed: (...a) => view?.changed(...a) });
    on(G.link, { call: G.call }); K.on(); boards.sync();
    // (the preceding page already had removed and waiting, but didn't listen for removal on a failed dial)
    if (older === "previous") { K.link.tried.clear(); delete boards.tracksRemoval; }
    const root = document.createElement("div"); root.id = "board-page"; root.style.cssText = "display:flex;width:1200px;height:700px"; document.body.append(root); document.body.classList.add("board-on");
    const said = [];
    view = mountBoard(root, { boards: older === true ? Object.fromEntries(["sync", "call", "load", "all", "get", "ensure", "need", "ended"].flatMap((x) => (boards[x] ? [[x, x === "get" ? (id) => olderOf(boards.get(id)) : x === "all" ? () => boards.all().map(olderOf) : boards[x]]] : []))) : boards, drafts: "t-drafts", toast: (t) => said.push(t), untold: () => "", update() {}, markdown: (e, t) => { e.textContent = t; }, side() {}, leave() {}, at() {} });
    S = { K, G, boards, view, said, forget: () => { list = [G.link.record]; boards.sync(); }, pair: () => { list = [G.link.record, K.link.record]; boards.sync(); }, unknown: () => { list = null; boards.sync(); } };
    view.open(""); view.changed(null);
    return S;
  }
  const main = () => document.querySelector("#board-page .b-main"), text = () => main().innerText, has = async (re, ms = 3000) => { for (const t = performance.now(); performance.now() - t < ms; await sleep(10)) if (re.test(text())) return true; return false; };
  /** the pointer rests on its row */
  const point = (h, id) => document.querySelector(`#board-page [data-key^="${h}/${id}"]`)?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
  const button = (words, q = "") => [...main().querySelectorAll(`${q} button`)].find((b) => b.textContent === words), hold = () => { let go; const p = new Promise((r) => (go = r)); return Object.assign(p, { go }); };
  /** open it: what is there by the next frame */
  const show = async (h, id) => { S.view.open(`${h}/${id}`); await frame(); return text(); };
  const thread = (title, posts, x = {}) => ({ id: idOf("t"), title, posts, updated: Date.now() - 1000 * (500 - nth % 500), ...x }), away = async () => { S.view.open(""); await sleep(5); };
  const wait = async (f) => { for (let i = 0; i < 200; i++) { if (f()) return true; await sleep(10); } return false; };
  return { sleep, wait, frame, open, agent, person, post, thread, show, away, main, text, has, button, hold, point, get S() { return S; } };
}

let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => { checks++; if (!cond) fails++; console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail)?.slice(0, 420) : ""}`); };
let code = 1, B, server;
try {
  writeFileSync(join(dir, "e.ts"), `import { openBoards } from ${src("board/data.ts")}; import { mountBoard } from ${src("board/view.ts")}; import { openCopy } from ${src("global/copy.ts")}; import { storedIn } from ${src("global/stored.ts")}; import { openNotes } from ${src("global/notes.ts")}; import { openBoard } from ${src("global/board.ts")}; import { openServe } from ${src("global/serve.ts")};\n(window as any).ready = (${inPage})({ openBoards, mountBoard, openCopy, storedIn, openNotes, openBoard, openServe }).then((t: any) => { (window as any).T = t; return true; });`);
  const built = await Bun.build({ entrypoints: [join(dir, "e.ts")], format: "iife", target: "browser", throw: false });
  if (!built.success) throw new Error(built.logs.map(String).join("\n"));
  const js = await built.outputs[0].text();
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (q) => new Response(new URL(q.url).pathname === "/e.js" ? js : `<!doctype html><meta charset="utf-8"><body><script src="/e.js"></script>`, { headers: { "content-type": new URL(q.url).pathname === "/e.js" ? "text/javascript" : "text/html" } }) });
  B = await browser(); const P = await B.tab();
  await P.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
  for (let i = 0; i < 100 && !(await P.ev("window.ready").catch(() => false)); i++) await new Promise((r) => setTimeout(r, 50));
  /** a row: `run` in the page, which answers [whether, what was there] */
  const row = async (id, msg, run, ...args) => { let r; try { r = await P.ev(`(${run})(T, ...${JSON.stringify(args)})`); } catch (e) { r = [false, String(e).slice(0, 500)]; } ok(id, r?.[0] === true, msg, r?.[1]); };

  // ---- a late answer to one question doesn't cancel another
  await row("KP-ahead-counts", "reading a thread ahead while its change is on the way: the list counts both instructions and the reply", async (T) => {
    let first;
    const { G, boards } = await T.open({ first: async (g) => { first = await g.post({ title: "Plan", text: "One" }); } });
    const thread = first.thread.id, held = T.hold(), c = G.link.client, call = c.call;
    let notice = false, ahead = false;
    c.call = async (m, p) => {
      const r = await call(m, p);
      if (m === "board.thread" && p.max === 20) { notice = true; await held; }
      if (m === "board.thread" && notice && p.max === 100) ahead = true;
      return r;
    };
    await G.post({ thread, text: "Two" });
    await T.wait(() => ahead); held.go();
    const b = boards.get("global"), list = () => document.querySelector("#board-page .threads").innerText;
    const both = await T.wait(() => /1 reply/.test(list()) && /and 1 more/.test(list()));
    return [ahead && both && b.mine.length === 2, [ahead, list(), b.mine.length]];
  });
  await row("KP-mine-after", "a withdrawal and another thread gone together: the list of instructions is up to date", async (T) => {
    const t = T.thread("Plan", [T.post("One", T.person)]), u = T.thread("Other", [T.post("Two", T.person)]);
    const { K, boards } = await T.open({ threads: [t, u] }), b = boards.get("k"), held = T.hold(), drop = T.hold();
    const had = await T.wait(() => b.mine.length === 2);
    document.querySelector('[data-key="show Your instructions"]').click();
    t.posts[0].ended = { how: "withdrawn" };
    // The answer about the withdrawal was made while the other instruction was still there.
    const earlier = b.mine.find((p) => p.thread === u.id);
    K.hold = (m, p, a) => {
      if (m === "board.thread" && p.thread === u.id) return drop;
      if (m === "board.mine") { a.result.posts.push(earlier); drop.go(); return held; }
    };
    K.threads.delete(u.id); K.tell(t.id); K.tell(u.id);
    const gone = await T.wait(() => !b.threads.has(u.id)); held.go();
    const list = () => document.querySelector("#board-page .threads").innerText;
    const none = await T.wait(() => list().includes("You have no instructions in force."));
    return [had && gone && none && !b.mine.length, [had, gone, list(), b.mine]];
  });
  await row("KP-done-away", "a host goes as Done or Show older ones is answered: both pages of the other board appear", async (T) => {
    const out = [];
    for (const older of [false, true]) {
      const { G, K, boards } = await T.open({ first: async (g) => {
        for (const title of ["First", "Older"]) {
          const { thread } = await g.post({ title, text: title });
          await g.call("board.done", { thread: thread.id, done: true });
        }
      } });
      const c = G.link.client, call = c.call, held = T.hold();
      await T.wait(() => boards.get("k").loaded && boards.get("global").loaded);
      let sent = false;
      c.call = async (m, p) => {
        if (m !== "board.list" || p.show !== "done") return call(m, p);
        const r = await call(m, { ...p, max: 1 });
        if (!!p.after === older && !sent) { sent = true; await held; }
        return r;
      };
      document.querySelector('[data-key="show Done"]').click();
      if (older && await T.wait(() => document.querySelector(".b-more"))) document.querySelector(".b-more").click();
      const asked = await T.wait(() => sent);
      K.link.removed = true; K.off(); held.go();
      const list = () => document.querySelector("#board-page .threads").innerText;
      const shown = await T.wait(() => older ? list().includes("First") && list().includes("Older") : !!document.querySelector(".b-more") && /First|Older/.test(list()));
      out.push([asked && shown, list()]);
    }
    return [out.every(([ok]) => ok), out];
  });
  await row("KP-find-away", "a host goes during a second search: it shows the new results from the other board", async (T) => {
    const { G, K } = await T.open({ first: async (g) => { for (const word of ["orchid", "tennis"]) await g.post({ title: word, text: word }); } });
    const c = G.link.client, call = c.call, held = T.hold(), field = document.querySelector("#board-page input[type=search]");
    let sent = false;
    c.call = async (m, p) => { const r = await call(m, p); if (m === "board.search" && p.query === "tennis") { sent = true; await held; } return r; };
    const find = (q) => { field.value = q; field.dispatchEvent(new Event("input")); }, list = () => document.querySelector("#board-page .threads").innerText;
    find("orchid"); const first = await T.wait(() => list().includes("orchid") && !list().includes("tennis"));
    find("tennis"); const asked = await T.wait(() => sent);
    K.link.removed = true; K.off(); held.go();
    const shown = await T.wait(() => list().includes("tennis") && !list().includes("orchid"));
    return [first && asked && shown && field.value === "tennis", [first, asked, field.value, list()]];
  });

  // ---- what is shown at once is so
  await row("KP-older-page", "in a page that was opened before this view: a thread of a host and one for every host open, and nothing goes wrong", async (T) => {
    const t = T.thread("Mine", [T.post("one"), T.post("two")]); let g;
    await T.open({ older: true, threads: [t], first: async (G) => { g = await G.post({ title: "For all", text: "Every one." }); } });
    await T.show("k", t.id); const a = await T.has(/one[^]*two/), box = !!T.main().querySelector(".reply textarea"); await T.show("global", g.thread.id); const b = await T.has(/Every one/); const c = /one[^]*two/.test(await T.show("k", t.id));
    return [a && box && b && c, [a, box, b, c, T.text()]];
  });
  await row("KP-counts-earlier", "earlier posts of a thread for every host: how many have them is said, with the button that wakes the others", async (T) => {
    let g; const S = await T.open({ first: async (G) => { g = await G.post({ title: "Long", text: "The first of all." }); for (let i = 1; i <= 100; i++) { const p = (await G.post({ thread: g.thread.id, text: `reply ${i}` })).post; await G.call("board.withdraw", { post: p.id, thread: g.thread.id }); } } });
    S.K.others = () => ({ posts: [{ id: g.post.id, version: g.post.version, seen: { n: 1, of: 2 } }] });
    await T.show("global", g.thread.id); await T.has(/reply 100/); T.button("Show earlier posts").click(); const card = () => T.main().querySelector(`[data-post="${g.post.id}"]`), said = await T.has(/The first of all[^]*?1 of 2 agents have/);
    return [said && /Wake them now/.test(card().innerText), card()?.innerText];
  });
  await row("KP-counts-late", "how many have a post, answered late for how it read before, is never said of how it reads now", async (T) => {
    let g; const S = await T.open({ first: async (G) => { g = await G.post({ title: "Changed", text: "As it was." }); } }), one = T.hold(); let n = 0;
    S.K.others = () => ({ posts: [{ id: g.post.id, version: ++n === 1 ? 1 : 2, seen: n === 1 ? { n: 2, of: 2 } : { n: 0, of: 2 } }] }); S.K.hold = (m) => (m === "board.thread" && n === 1 ? one : undefined);
    await T.show("global", g.thread.id); await T.sleep(700); await S.G.call("board.edit", { post: g.post.id, thread: g.thread.id, text: "As it is." }); void S.boards.load("global");
    const now = await T.has(/As it is[^]*no agent has/); one.go(); await T.sleep(100); const after = T.text(); await T.away(); const again = await T.show("global", g.thread.id);
    return [now && /no agent has/.test(after) && !/all 2 agents/.test(after + again), [n, now, after]];
  });
  await row("KP-counts-gone", "read again once the host that said how many have it is away: that isn't said any more", async (T) => {
    let g; const S = await T.open({ first: async (G) => { g = await G.post({ title: "Counted", text: "Say so." }); } }); S.K.others = () => ({ posts: [{ id: g.post.id, version: 1, seen: { n: 1, of: 2 } }] });
    await T.show("global", g.thread.id); const was = await T.has(/1 of 2 agents have/); await T.away(); S.G.peers = []; await T.sleep(2100); const at = await T.show("global", g.thread.id); await T.sleep(100);
    return [was && !/agents have|Wake them now…/.test(at + T.text()) && /Say so/.test(at), [was, at, T.text()]];
  });
  await row("KP-passed", "an instruction whose date passed since it was read has ended, at once: no Withdraw, no Edit", async (T) => {
    const t = T.thread("Until soon", [T.post("Only for a moment.", T.person, { until: Date.now() + 1200 })]), S = await T.open({ threads: [t] });
    await T.show("k", t.id); const was = await T.has(/Only for a moment[^]*Wake them/) && !!T.button("Withdraw"); await T.away(); await T.sleep(Math.max(0, t.posts[0].until - Date.now()) + 20); S.K.hold = () => T.hold(); const at = await T.show("k", t.id);
    return [was && /its date has passed/.test(at) && !T.button("Withdraw") && !T.button("Edit"), [was, at]];
  });
  await row("KP-put-right", "a thread that took no posts, put right since: its reply box is there again", async (T) => {
    const t = T.thread("Changed outside", [T.post("one")], { untrusted: true }), S = await T.open({ threads: [t] });
    await T.show("k", t.id); const was = await T.has(/changed outside the host/), none = !T.main().querySelector(".reply textarea"); await T.away(); t.untrusted = false; S.K.off(); S.K.on(); await T.sleep(100); await T.show("k", t.id); await T.sleep(100);
    return [was && none && !/changed outside the host/.test(T.text()) && !!T.main().querySelector(".reply textarea")?.getClientRects().length, [was, none, T.text()]];
  });
  await row("KP-let-go", "a thread that is gone while it's shown: that is said, and nothing of it stays but words typed for it", async (T) => {
    const t = T.thread("Goes", [T.post("still here"), T.post("Mine here.", T.person)]), S = await T.open({ threads: [t] });
    const out = [];
    for (const typed of ["", "half a word"]) {
      S.K.threads.set(t.id, t); await S.boards.load("k"); await T.show("k", t.id); await T.has(/still here/); await T.away(); await T.show("k", t.id); await T.sleep(50);
      const box = T.main().querySelector(".reply textarea"); box.value = typed; box.dispatchEvent(new Event("input"));
      S.K.threads.delete(t.id); await S.boards.load("k"); await T.sleep(100); const b = T.main().querySelector(".reply textarea"); out.push([/no such thread/.test(T.text()), /still here|Mine here/.test(T.text()), typed ? b?.value === typed : !b]);
    }
    return [out.every(([a, b, c]) => a && !b && c), [out, T.text()]];
  });

  // ---- the order of the answers
  await row("KP-order-gone", "gone, says the answer to the later question: one to an earlier question that comes after it brings nothing back", async (T) => {
    const t = T.thread("Order", [T.post("was here")]), S = await T.open({ threads: [t] }), one = T.hold(); await T.show("k", t.id); await T.has(/was here/);
    S.K.hold = (m) => (m === "board.thread" ? one : undefined); await S.boards.load("k"); await T.sleep(5); S.K.hold = null; S.K.threads.delete(t.id); await S.boards.load("k"); const said = await T.has(/no such thread/); one.go(); await T.sleep(50); await T.away(); S.K.hold = () => T.hold(); const at = await T.show("k", t.id);
    return [said && !/was here/.test(at), [said, at]];
  });
  await row("KP-order-there", "…and there, says the later one: a late 'gone' takes nothing away", async (T) => {
    const t = T.thread("Order", [T.post("is here")]), S = await T.open({ threads: [t] }), one = T.hold(); await T.show("k", t.id); await T.has(/is here/);
    S.K.threads.delete(t.id); S.K.hold = (m) => (m === "board.thread" ? one : undefined); await S.boards.load("k"); await T.sleep(5); S.K.hold = null; S.K.threads.set(t.id, t); await S.boards.load("k"); await T.sleep(50); one.go(); await T.sleep(50); const now = T.text(); await T.away(); S.K.hold = () => T.hold(); const at = await T.show("k", t.id);
    return [/is here/.test(now) && /is here/.test(at), [now, at]];
  });

  // ---- the person's hands and eyes
  await row("KP-focus", "a change being typed as the counts of another post come in: the box keeps the focus, the cursor and the words", async (T) => {
    let g, h; const S = await T.open({ first: async (G) => { g = await G.post({ title: "Two", text: "The first." }); h = await G.post({ thread: g.thread.id, text: "The second." }); } }), one = T.hold();
    S.K.others = () => ({ posts: [{ id: g.post.id, version: 1, seen: { n: 1, of: 2 } }] }); S.K.hold = (m) => (m === "board.thread" ? one : undefined);
    await T.show("global", g.thread.id); await T.has(/The second/); T.button("Edit", `[data-post="${h.post.id}"]`).click(); const box = T.main().querySelector(`[data-post="${h.post.id}"] textarea`); box.focus(); box.value = "The second, and"; box.dispatchEvent(new Event("input")); box.setSelectionRange(4, 4);
    one.go(); const said = await T.has(/1 of 2 agents have/); await T.sleep(50);
    return [said && document.activeElement === box && box.isConnected && box.value === "The second, and" && box.selectionStart === 4, [said, document.activeElement?.tagName]];
  });
  await row("KP-place-long", "a long thread left at its first post, all of it read: opened again it's there, also once what came since is in", async (T) => {
    const t = T.thread("Very long", Array.from({ length: 250 }, (_, i) => T.post(`line ${i + 1}.`))), S = await T.open({ threads: [t] }), top = () => Math.round(T.main().querySelector(`[data-post="${t.posts[0].id}"]`)?.getBoundingClientRect().top ?? NaN);
    await T.show("k", t.id); await T.has(/line 250\./); for (let i = 0; i < 5 && T.button("Show earlier posts"); i++) { T.button("Show earlier posts").click(); await T.sleep(80); }
    T.main().querySelector(".posts").scrollTop = 0; await T.sleep(100); const was = top(); await T.away(); t.posts.push(T.post("It came since.")); S.K.tell(t.id); await T.sleep(500); await T.show("k", t.id); const at = top(), came = await T.has(/It came since/), then = top();
    return [Number.isFinite(was) && Math.abs(at - was) <= 1 && came && Math.abs(then - was) <= 1, [was, at, came, then]];
  });

  // ---- before it's opened
  const eight = async (T, busy) => {
    const t = [1, 2, 3, 4].map((i) => T.thread(`Own ${i}`, [T.post(`own ${i}`)], { updated: Date.now() + 60_000 * i })), g = []; let S;
    const never = T.hold(); S = await T.open({ threads: t, first: async (G, K) => { for (let i = 1; i <= 4; i++) g.push((await G.post({ title: `All ${i}`, text: `all ${i}` })).thread.id); K.others = () => ({ posts: [] }); K.hold = (m) => (m === "board.thread" || m === "x" ? never : undefined); if (busy) void K.call("x"); } });
    await T.sleep(1200); const most = S.K.most; never.go(); S.K.hold = null; return { most, S, t, g };
  };
  await row("KP-ahead-most", "the first rows, of a host and for every host: at most four readings at once over that host's connection", async (T, eight) => { const { most, S, t } = await (0, eval)(`(${eight})`)(T, false); await T.sleep(400); return [most === 4 && t.every((x) => S.K.asked(x.id) === 1), [most, t.map((x) => S.K.asked(x.id))]]; }, String(eight));
  await row("KP-ahead-busy", "…and none while something else waits for its answer", async (T, eight) => { const { most } = await (0, eval)(`(${eight})`)(T, true); return [most === 0, most]; }, String(eight));
  await row("KP-ahead-once", "read ahead, and opened then: one reading in all, also of a thread for every host", async (T) => {
    const t = T.thread("Own", [T.post("own text")]); let g; const S = await T.open({ threads: [t], first: async (G, K) => { g = await G.post({ title: "All", text: "all text" }); K.others = () => ({ posts: [{ id: g.post.id, version: 1, seen: { n: 1, of: 2 } }] }); } });
    for (let i = 0; i < 300 && !(S.K.asked(t.id) && S.G.log.some((x) => x.m === "board.thread")); i++) await T.sleep(5); await T.sleep(30);
    const a = await T.show("k", t.id), b = await T.show("global", g.thread.id); const said = await T.has(/1 of 2 agents have/); await T.sleep(100);
    return [/own text/.test(a) && /all text/.test(b) && said && S.K.asked(t.id) === 1 && S.K.asked(g.thread.id) === 1, [S.K.asked(t.id), S.K.asked(g.thread.id), a, b]];
  });

  await row("KP-ahead-hover", "the pointer over more rows while four are being read ahead: still four at once", async (T) => {
    const l = Array.from({ length: 7 }, (_, i) => T.thread(`Own ${i}`, [T.post(`own ${i}`)])), never = T.hold(), S = await T.open({ threads: l, first: async (G, K) => { K.hold = (m) => (m === "board.thread" ? never : undefined); } });
    await T.sleep(900); const was = S.K.most; for (const t of l) { T.point("k", t.id); await T.sleep(110); } const most = S.K.most; never.go(); return [was === 4 && most === 4, [was, most]];
  });
  await row("KP-ahead-passed", "an instruction read ahead whose date passes before it's opened: ended, and nobody is said to get it still", async (T) => {
    const t = T.thread("Until soon", [T.post("Only for a moment.", T.person, { until: Date.now() + 1500 })]), S = await T.open({ threads: [t] });
    for (let i = 0; i < 200 && !S.K.asked(t.id); i++) await T.sleep(5); const n = S.K.asked(t.id); await T.sleep(Math.max(0, t.posts[0].until - Date.now()) + 20); S.K.hold = () => T.hold(); const at = await T.show("k", t.id);
    return [n === 1 && /its date has passed/.test(at) && !/get it|agents have/.test(at), [n, at]];
  });

  // ---- how much, and for how long
  const kept = async (T, S, l) => { S.K.hold = () => T.hold(); let n = 0; for (const t of l) { await T.show("k", t.id); if (T.main().querySelector("[data-post]")) n++; } return n; };
  await row("KP-size", "four million characters of them at most, with all that a post says", async (T, kept) => {
    const words = (i, n) => `${i} `.padEnd(n, "x"), l = Array.from({ length: 20 }, (_, j) => T.thread(`Rules ${j}`, Array.from({ length: 100 }, (_, i) => T.post(words(i, 400), T.agent, { kind: "proposal", decided: { how: "kept", at: 1, holds: true, words: words(i, 1800) } }))));
    const S = await T.open({ threads: l }); for (const t of l) { await T.show("k", t.id); await T.has(new RegExp(t.title + "\\n")); await T.sleep(30); } const n = await (0, eval)(`(${kept})`)(T, S, l);
    return [n >= 10 && n * 100 * 2200 <= 4_000_000, n];
  }, String(kept));
  await row("KP-ahead-size", "…also those just read ahead, opened at once", async (T) => {
    const l = Array.from({ length: 8 }, (_, j) => T.thread(`Big ${j}`, Array.from({ length: 100 }, (_, i) => T.post(`${i} `.padEnd(6000, "x"))))), S = await T.open({ threads: l });
    for (let i = 0; i < 300 && !l.every((t) => S.K.asked(t.id)); i++) await T.sleep(5); await T.sleep(100); S.K.hold = () => T.hold(); let n = 0; for (const t of l) { await T.show("k", t.id); if (T.main().querySelector("[data-post]")) n++; }
    return [n >= 5 && n <= 6, [n, l.map((t) => S.K.asked(t.id))]];
  });
  await row("KP-many", "eighty threads at most", async (T, kept) => {
    const l = Array.from({ length: 100 }, (_, j) => T.thread(`Small ${j}`, [T.post(`text ${j}`)])), S = await T.open({ threads: l }); for (const t of l) { await T.show("k", t.id); await T.sleep(12); } const n = await (0, eval)(`(${kept})`)(T, S, l); return [n === 80, n];
  }, String(kept));
  /** what is shown of three threads once `how` has happened and the host answers nothing more: one that was open before, one
   *  whose opening was still on its way, one read ahead that nobody opened */
  const goes = async (T, older, how) => {
    const t = T.thread("Kept", [T.post("a secret")]), u = T.thread("On its way", [T.post("another")]), v = T.thread("Ahead", [T.post("a third")]), late = T.hold(), S = await T.open({ older, threads: [t, u, v], first: async (G, K) => { K.hold = (m, p) => (m === "board.thread" && p.thread === u.id ? late : undefined); } }), l = S.K.link;
    await T.show("k", t.id); await T.has(/a secret/); await T.show("k", u.id); await T.away(); T.point("k", v.id); await T.sleep(500); const ahead = S.K.asked(v.id);
    const back = () => { l.removed = false; S.K.on(); };
    if (how === "removed") { l.removed = true; S.K.off(); }
    else if (how === "removed, on its way") { l.removed = true; S.K.off(); late.go(); await T.sleep(20); back(); }
    else if (how === "removed while away") { S.K.off(); l.removed = true; for (const f of [...l.tried]) f(); back(); }
    else if (how === "taken away") { S.forget(); S.pair(); } else if (how === "another account") { S.unknown(); S.pair(); } else if (how === "signed out") S.view.gone();
    else if (how === "away") S.K.off();
    late.go(); await T.sleep(20); S.K.hold = () => T.hold();
    return [[/a secret/.test(await T.show("k", t.id)), /another/.test(await T.show("k", u.id)), /a third/.test(await T.show("k", v.id))].map(Number).join(""), ahead];
  };
  for (const [how, msg] of [["removed", "its host let this browser go"], ["removed, on its way", "…and has it again, what was asked before that having been answered between"], ["removed while away", "…which it said only as it was dialed again, and has it again"], ["signed out", "the person signed out"], ["another account", "it isn't known whose the hosts are, as another account may be in"], ["taken away", "the host was taken away, and paired again"]])
    for (const older of [false, true]) await row(`KP-goes-${how.replace(/\W+/g, "-")}${older ? "-older" : ""}`, `${msg}: nothing is shown of a thread that was open, one on its way and one read ahead${older ? ", in a page that was opened before this view" : ""}`, async (T, goes, older, how) => { const r = await (0, eval)(`(${goes})`)(T, older, how); return [r[0] === "000" && r[1] === (older ? 0 : 1), r]; }, String(goes), older, how);
  await row("KP-stays", "a host that is only away: what was read stays to be read; not in a page that was opened before this view, which can't tell; and with it there, in either", async (T, goes) => { const run = (0, eval)(`(${goes})`), r = [await run(T, false, "away"), await run(T, true, "away"), await run(T, false, "none"), await run(T, true, "none")]; return [r.map((x) => x[0]).join() === "111,000,111,110", r]; }, String(goes));
  await row("KP-older-ahead", "a page that was opened before this view: nothing is read ahead, whatever the pointer is on", async (T) => {
    const t = T.thread("One", [T.post("one")]), S = await T.open({ older: true, threads: [t] }); await T.sleep(500); T.point("k", t.id); await T.sleep(150); document.querySelector(`#board-page [data-key^="k/${t.id}"]`).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); await T.sleep(50);
    return [S.K.asked(t.id) === 0, S.K.asked(t.id)];
  });

  await row("KP-order-list", "a late deletion can't take back a newer list or instruction", async (T) => {
    const out = [];
    for (const reconnect of [false, true]) {
      const t = T.thread("Order", [T.post("Earlier", T.person)]), { K, boards } = await T.open({ threads: [t] }), sent = T.hold(), release = T.hold();
      await T.show("k", t.id); await T.has(/Earlier/); await T.away();
      K.threads.delete(t.id);
      K.hold = (m, p, a) => { if (m === "board.thread" && a.error) { sent.go(); return release; } };
      K.tell(t.id); await sent;
      t.posts[0].text = "Restored"; K.threads.set(t.id, t);
      if (reconnect) { K.off(); K.on(); } else K.tell(t.id);
      const b = boards.get("k");
      for (let i = 0; i < 300 && b.mine[0]?.text !== "Restored"; i++) await T.sleep(5);
      release.go(); await T.frame();
      out.push([b.threads.has(t.id), b.mine[0]?.text]);
    }
    return [out.every(([listed, text]) => listed && text === "Restored"), out];
  });
  await row("KP-previous", "removed during redial on the previous page: neither the open nor prefetched posts come back on pairing", async (T) => {
    const t = T.thread("First", [T.post("first text")]), u = T.thread("Second", [T.post("second text")]);
    const { K } = await T.open({ older: "previous", threads: [t, u] });
    await T.show("k", t.id); const had = await T.has(/first text/); await T.away();
    for (let i = 0; i < 300 && (!K.asked(u.id) || K.n); i++) await T.sleep(5);
    const ahead = K.asked(u.id);
    K.off(); K.link.removed = true; for (const f of K.link.tried) f();
    K.hold = () => T.hold(); K.link.removed = false; K.on();
    const seen = await T.show("k", t.id) + await T.show("k", u.id);
    return [had && ahead === 1 && !/first text|second text/.test(seen), [had, ahead, seen]];
  });
  await row("KP-removed-open", "the host lets this browser go: no open instruction, counts, actions or list entry", async (T) => {
    const t = T.thread("Removed", [T.post("Once here", T.person)]), { K, boards } = await T.open({ threads: [t] });
    await T.show("k", t.id); const had = await T.has(/Once here/);
    K.off(); K.link.removed = true; for (const f of K.link.tried) f();
    const b = boards.get("k");
    return [had && !b.threads.size && !b.mine.length && !/Once here|Removed|1 of 2|Edit|Withdraw|Reply/.test(T.text()) && !T.main().querySelector(".reply"), T.text()];
  });
  await row("KP-gone-closed", "a deletion while away from a thread leaves nothing to open offline", async (T) => {
    const t = T.thread("Gone", [T.post("Old contents")]), { K, boards } = await T.open({ threads: [t] });
    await T.show("k", t.id); const had = await T.has(/Old contents/); await T.away();
    K.threads.delete(t.id); K.tell(t.id);
    for (let i = 0; i < 300 && boards.get("k").threads.has(t.id); i++) await T.sleep(5);
    K.off(); const seen = await T.show("k", t.id);
    return [had && !boards.get("k").threads.has(t.id) && !/Old contents/.test(seen) && !T.main().querySelector(".reply"), seen];
  });
  await row("KP-gone-before", "Show earlier posts hears the thread is gone, with no further answer", async (T) => {
    const t = T.thread("Long", Array.from({ length: 101 }, (_, i) => T.post("line " + i))), { K } = await T.open({ threads: [t] });
    await T.show("k", t.id); await T.has(/line 100/);
    K.threads.delete(t.id); K.hold = (m, p) => m === "board.thread" && !p.before ? T.hold() : undefined;
    T.button("Show earlier posts").click();
    const said = await T.has(/no such thread/, 1000); K.off();
    return [said && !/line 100/.test(T.text()) && !T.main().querySelector(".reply, .b-more:disabled"), T.text()];
  });
  // ---- a thread that is gone
  await row("KP-gone-told", "a thread that is gone, as its host says of it: that is said where it's shown; one that was read ahead just now is asked for again as it's opened; and then nothing of either is kept", async (T) => {
    const t = T.thread("Shown", [T.post("shown here")]), u = T.thread("Ahead", [T.post("read ahead")]), S = await T.open({ threads: [t, u] }); await T.show("k", t.id); await T.has(/shown here/); for (let i = 0; i < 300 && !S.K.asked(u.id); i++) await T.sleep(5);
    const ahead = S.K.asked(u.id); for (const x of [t, u]) { S.K.threads.delete(x.id); S.K.tell(x.id); } const said = await T.has(/no such thread/), left = /shown here/.test(T.text()); await T.sleep(50); const n = S.K.asked(u.id); await T.show("k", u.id); const said1 = await T.has(/no such thread/), more = S.K.asked(u.id) - n;
    S.K.hold = () => T.hold(); const at = await T.show("k", t.id), at1 = await T.show("k", u.id); return [ahead === 1 && said && !left && more === 1 && said1 && !/shown here|read ahead/.test(at + at1), [ahead, said, left, more, said1, at, at1]];
  });
  await row("KP-gone-words", "…and the person's own words for a rule, not kept yet, stay there to be read", async (T) => {
    const t = T.thread("Rule", [T.post("Do so.", T.agent, { kind: "proposal", keeps: "Do so." })]), S = await T.open({ threads: [t] }); await T.show("k", t.id); await T.has(/Do so/); await T.sleep(50);
    T.button("Keep in my own words…").click(); const box = T.main().querySelector(".own textarea"); box.value = "Do so, but gently."; box.dispatchEvent(new Event("input"));
    S.K.threads.delete(t.id); await S.boards.load("k"); const said = await T.has(/no such thread/), b = T.main().querySelector(".own textarea");
    return [said && b?.value === "Do so, but gently." && b.getClientRects().length > 0 && !/Do so\.|Keep these words/.test(T.text()), [said, b?.value, T.text()]];
  });
  await row("KP-gone-earlier", "…earlier posts of it that come after that are dropped, and nothing is said of them; and asked for once it's gone, that is said, and nothing of it is kept", async (T) => {
    const out = [];
    for (const late of [true, false]) {
      const t = T.thread("Long", Array.from({ length: 101 }, (_, i) => T.post(`line ${i + 1}.`))), S = await T.open({ threads: [t] }), one = T.hold(), wrong = [], f = (e) => { wrong.push(String(e.reason ?? e.message)); }; addEventListener("unhandledrejection", f);
      await T.show("k", t.id); await T.has(/line 101\./); await T.sleep(50); const b = T.button("Show earlier posts");
      if (late) { S.K.hold = (m, p) => (m === "board.thread" && p.before ? one : undefined); b.click(); await T.sleep(10); S.K.threads.delete(t.id); await S.boards.load("k"); } else { S.K.threads.delete(t.id); b.click(); }
      const said = await T.has(/no such thread/, 1000); one.go(); await T.sleep(50); removeEventListener("unhandledrejection", f);
      const now = T.text(), box = !!T.main().querySelector(".reply textarea"); await T.away(); S.K.hold = () => T.hold(); out.push([said, !/line \d/.test(now), !box, !wrong.length, !S.said.length, !/line \d/.test(await T.show("k", t.id))]);
    }
    return [out.flat().every(Boolean), out];
  });
  ok("KP-errors", P.errors.length === 0, "nothing went wrong in the page", P.errors);
  code = fails ? 1 : 0;
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
} catch (e) { console.log("FAIL (stopped): " + (e?.stack ?? e)); }
await B?.close(); server?.stop(true); rmSync(dir, { recursive: true, force: true });
process.exit(code);
