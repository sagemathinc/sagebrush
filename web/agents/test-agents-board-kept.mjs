// ci: web-hosts.1 order=55 runner=bun chrome
// The Board's memory of the threads it read (agents/board/threads.ts), in headless Chromium: the view and the page's part of
// it as they are, with the page's own board (agents/global/board.ts) over a store in memory, and one host that is made here,
// so that its answers can be held back, come in another order, or be about another moment. What was read is shown at once and
// says nothing that isn't so any more: how many have a post, one whose date has passed, a thread put right or gone; an answer
// to an older question never counts; the place, the focus and what is typed stay; the first rows are read ahead, a few at a
// time, and once; and the view works in a page that was opened before it.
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
    const boards = openBoards({ hosts: () => list, link: (r) => (r.id === "k" ? K.link : G.link), open: async () => false, changed: (h, t) => view?.changed(h, t) });
    on(G.link, { call: G.call }); K.on(); boards.sync();
    const root = document.createElement("div"); root.id = "board-page"; root.style.cssText = "display:flex;width:1200px;height:700px"; document.body.append(root); document.body.classList.add("board-on");
    const said = [];
    view = mountBoard(root, { boards: older ? Object.fromEntries(["sync", "call", "load", "all", "get", "ensure", "need", "ended"].flatMap((x) => (boards[x] ? [[x, boards[x]]] : []))) : boards, drafts: "t-drafts", toast: (t) => said.push(t), untold: () => "", update() {}, markdown: (e, t) => { e.textContent = t; }, side() {}, leave() {}, at() {} });
    S = { K, G, boards, view, said, forget: () => { list = [G.link.record]; boards.sync(); }, pair: () => { list = [G.link.record, K.link.record]; boards.sync(); } };
    view.open(""); view.changed(null);
    return S;
  }
  const main = () => document.querySelector("#board-page .b-main"), text = () => main().innerText, has = async (re, ms = 3000) => { for (const t = performance.now(); performance.now() - t < ms; await sleep(10)) if (re.test(text())) return true; return false; };
  const button = (words, q = "") => [...main().querySelectorAll(`${q} button`)].find((b) => b.textContent === words), hold = () => { let go; const p = new Promise((r) => (go = r)); return Object.assign(p, { go }); };
  /** open it: what is there by the next frame */
  const show = async (h, id) => { S.view.open(`${h}/${id}`); await frame(); return text(); };
  const thread = (title, posts, x = {}) => ({ id: idOf("t"), title, posts, updated: Date.now() - 1000 * (500 - nth % 500), ...x }), away = async () => { S.view.open(""); await sleep(5); };
  return { sleep, frame, open, agent, person, post, thread, show, away, main, text, has, button, hold, get S() { return S; } };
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
    await T.show("k", t.id); const was = await T.has(/changed outside Sagebrush/), none = !T.main().querySelector(".reply textarea"); await T.away(); t.untrusted = false; S.K.off(); S.K.on(); await T.sleep(100); await T.show("k", t.id); await T.sleep(100);
    return [was && none && !/changed outside Sagebrush/.test(T.text()) && !!T.main().querySelector(".reply textarea")?.getClientRects().length, [was, none, T.text()]];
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

  // ---- how much, and for how long
  const kept = async (T, S, l) => { S.K.hold = () => T.hold(); let n = 0; for (const t of l) { await T.show("k", t.id); if (T.main().querySelector("[data-post]")) n++; } return n; };
  await row("KP-size", "four million characters of them at most, with all that a post says", async (T, kept) => {
    const words = (i, n) => `${i} `.padEnd(n, "x"), l = Array.from({ length: 20 }, (_, j) => T.thread(`Rules ${j}`, Array.from({ length: 100 }, (_, i) => T.post(words(i, 400), T.agent, { kind: "proposal", decided: { how: "kept", at: 1, holds: true, words: words(i, 1800) } }))));
    const S = await T.open({ threads: l }); for (const t of l) { await T.show("k", t.id); await T.has(new RegExp(t.title + "\\n")); await T.sleep(30); } const n = await (0, eval)(`(${kept})`)(T, S, l);
    return [n >= 10 && n * 100 * 2200 <= 4_000_000, n];
  }, String(kept));
  await row("KP-many", "eighty threads at most", async (T, kept) => {
    const l = Array.from({ length: 100 }, (_, j) => T.thread(`Small ${j}`, [T.post(`text ${j}`)])), S = await T.open({ threads: l }); for (const t of l) { await T.show("k", t.id); await T.sleep(12); } const n = await (0, eval)(`(${kept})`)(T, S, l); return [n === 80, n];
  }, String(kept));
  await row("KP-goes", "its host forgotten, or one that let this browser go, or the person signed out: nothing of its threads is kept, nor what was on its way", async (T) => {
    const out = [];
    for (const how of ["none", "forgotten", "let go", "signed out"]) {
      const t = T.thread("Kept", [T.post("a secret")]), u = T.thread("On its way", [T.post("another")]), S = await T.open({ threads: [t, u] }); await T.sleep(600); await T.show("k", t.id); await T.has(/a secret/); const late = T.hold(); S.K.hold = () => late; await T.show("k", u.id); await T.away();
      if (how === "forgotten") { S.forget(); S.pair(); } else if (how === "let go") { S.K.link.removed = true; S.K.off(); } else if (how === "signed out") S.view.gone();
      late.go(); await T.sleep(20); S.K.hold = () => T.hold(); out.push([/a secret/.test(await T.show("k", t.id)), /another/.test(await T.show("k", u.id))].join());
    }
    return [out.join(" ") === "true,true false,false false,false false,false", out];
  });
  ok("KP-errors", P.errors.length === 0, "nothing went wrong in the page", P.errors);
  code = fails ? 1 : 0;
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
} catch (e) { console.log("FAIL (stopped): " + (e?.stack ?? e)); }
await B?.close(); server?.stop(true); rmSync(dir, { recursive: true, force: true });
process.exit(code);
