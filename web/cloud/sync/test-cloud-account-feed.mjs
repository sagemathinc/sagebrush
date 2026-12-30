// ci: web-sync.15 order=246
// The drive's feed (web/cloud/sync/feed.ts, GET /api/cloud/v1/feed), in Miniflare with real Durable Objects:
//   - who gets one: this site's page, signed in, with this session's cloud token, for this account; nobody else;
//   - each commit is told once to every open feed of its account, as a volume's id and generation and nothing more, and
//     to no other account's; commits close together are told as the newest; a browser that connects later hears where
//     each volume is;
//   - it takes only pings;
//   - a sign-out closes that session's feeds and no other's, and one on its way is refused; a sign-out everywhere, or a
//     disabled account, closes all of the account's;
//     a session that is gone with no word is found before the next message; at a session's known end its feed is closed;
//   - the account can't say what a device is: nothing is told, and the browser connects again;
//   - at most FEED.sockets an account (the oldest goes), and FEED.connectBurst connections at once;
//   - the object goes out of memory with feeds open, and they are told of the next commit;
//   - a volume's own change feed, open beside it, goes on as it does alone;
//   - an account that may no longer have a drive is told nothing more, and its feeds are closed.
// (Devices, and one removed: test-cloud-device.mjs. A volume's change feed: test-cloud-feed.mjs.)
//
//   node web/cloud/sync/test-cloud-account-feed.mjs
import { createHash } from "node:crypto";
import { startCloud } from "./test-harness.mjs";

const A = "c1c1c1c1-0031-4c1c-8c1c-c1c1c1c1c131", B = "c1c1c1c1-0032-4c1c-8c1c-c1c1c1c1c132", C = "c1c1c1c1-0033-4c1c-8c1c-c1c1c1c1c133", D = "c1c1c1c1-0034-4c1c-8c1c-c1c1c1c1c134", E = "c1c1c1c1-0035-4c1c-8c1c-c1c1c1c1c135";
const SOCKETS = 20, BURST = 40; // (FEED's)
let count = 0, failures = 0;
const J = JSON.stringify;
function ok(cond, what, detail) {
  count++;
  if (!cond) { failures++; console.log("FAIL", what, detail === undefined ? "" : J(detail).slice(0, 600)); }
}
const sha = (b) => createHash("sha256").update(b).digest("hex");
const hashOf = (id) => sha("sagebrush-account\n" + id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 15000) => { const t = Date.now(); while (!(await f()) && Date.now() - t < ms) await sleep(25); return !!(await f()); };

async function drive(h) {
  const own = async (id) => { const ns = await h.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync"); return ns.get(ns.idFromName("own:" + hashOf(id))); };
  const browser = async (id) => {
    const cookie = await h.signIn(id);
    const call = async (method, path, o = {}) => {
      const body = o.json !== undefined ? J(o.json) : o.body;
      const r = await h.fetchAt(h.url, "/api/cloud/v1/" + path, { method, headers: { cookie, origin: h.url, ...(o.token === null ? {} : { authorization: "Bearer " + (o.token ?? token) }), ...(o.json !== undefined ? { "content-type": "application/json" } : {}), ...(body !== undefined ? { "content-length": String(Buffer.byteLength(body)) } : {}) }, ...(body !== undefined ? { body } : {}) });
      return { status: r.status, ...(await r.json().catch(() => ({}))) };
    };
    const token = (await call("GET", "token", { token: null })).token;
    const headers = { cookie, origin: h.url, upgrade: "websocket", "sec-websocket-protocol": `sagebrush-drive-feed, token.${token}, account.${hashOf(id)}` };
    const ask = (change = {}) => h.fetchAt(h.url, "/api/cloud/v1/feed", { headers: Object.fromEntries(Object.entries({ ...headers, ...change }).filter(([, v]) => v !== null)) });
    const feed = async () => {
      const r = await ask();
      if (r.status !== 101) return { status: r.status };
      const s = { status: 101, protocol: r.headers.get("sec-websocket-protocol"), told: [], closed: null, ws: r.webSocket, moves: () => s.told.filter((m) => m.t === "volume") };
      s.ws.addEventListener("message", (e) => s.told.push(JSON.parse(e.data)));
      s.ws.addEventListener("close", (e) => (s.closed = e.code));
      s.ws.accept();
      await until(() => s.told.length > 0 || s.closed !== null);
      // (as the page does: a ping once it has said hello, whose answer isn't kept here)
      if (s.closed === null) {
        s.ws.send('{"t":"ping"}');
        await until(() => s.told.length > 1);
        s.pong = s.told.pop();
      }
      return s;
    };
    const volume = async () => (await call("POST", "volumes", { json: { sealed_meta: "sealed", config: Buffer.from("config").toString("base64"), key_commitment: "kc" } })).vid;
    const commit = async (vid, base, tag = "s" + base) => {
      const { push_id } = await call("POST", `volumes/${vid}/pushes`, { json: { base_generation: base } });
      const snap = tag + " " + vid;
      await call("PUT", `volumes/${vid}/pushes/${push_id}/objects/${sha(snap)}`, { body: snap });
      return call("POST", `volumes/${vid}/commit`, { json: { push_id, base_generation: base, snapshot: sha(snap), index: [], packs: [], locator: null, declared_bytes: 1 } });
    };
    return { id, cookie, token, call, ask, feed, volume, commit };
  };
  return { own, browser };
}

const h = await startCloud({ accounts: [A, B, C, D, E], cloud: true });
try {
  const { own, browser } = await drive(h);
  const a1 = await browser(A), a2 = await browser(A), b = await browser(B);

  // ---- who gets one (sync was never turned on for any of them)
  const offer = (token, account) => ["sagebrush-drive-feed", ...(token ? ["token." + token] : []), ...(account ? ["account." + account] : [])].join(", ");
  for (const [what, change, status] of [
    ["no upgrade", { upgrade: null }, 426],
    ["another site's page", { origin: "https://elsewhere.example" }, 403],
    ["no origin", { origin: null, "sec-fetch-site": "same-origin" }, 403],
    ["not signed in", { cookie: null }, 401],
    ["no subprotocols", { "sec-websocket-protocol": null }, 400],
    ["no token", { "sec-websocket-protocol": offer(null, hashOf(A)) }, 400],
    ["no account", { "sec-websocket-protocol": offer(a1.token, null) }, 400],
    ["another session's token", { "sec-websocket-protocol": offer(a2.token, hashOf(A)) }, 401],
    ["a page for another account", { "sec-websocket-protocol": offer(a1.token, hashOf(B)) }, 403],
    // (its request is cloud-cli.ts's, closed here: no way in on any route)
    ["a command-line device's token, which is no way in here", { cookie: null, authorization: "Bearer sbd1.a.b.c.1.d" }, 404],
    ["a client's own word for who it is", { cookie: null, "x-feed-account": A, "x-feed-owner": hashOf(A), "x-feed-session": "s", "x-feed-expires": String(Date.now() + 1e6) }, 401],
  ]) { const r = await a1.ask(change); ok(r.status === status, `${what}: ${status}`, r.status); }
  ok((await a1.call("POST", "feed", { json: {} })).status === 405, "only GET");
  const f1 = await a1.feed(), f2 = await a2.feed(), fb = await b.feed();
  ok([f1, f2, fb].every((f) => f.status === 101 && f.pong?.t === "pong" && f.protocol === "sagebrush-drive-feed" && J(f.told) === J([{ t: "hello", volumes: [] }])), "a page's own: connected, told hello, no volume moved yet", [f1.told, f2.told, fb.told]);

  // ---- a commit: every feed of the account, once, the id and the generation
  const vid = await a1.volume();
  ok((await a1.commit(vid, 0)).generation === 1, "(a commit)");
  await until(() => f1.moves().length && f2.moves().length);
  await sleep(1500); // (past the gap: a second telling would have come)
  ok([f1, f2].every((f) => J(f.moves()) === J([{ t: "volume", vid, generation: 1 }])), "a commit is told once to each open browser of the account, its id and generation and nothing more", [f1.told, f2.told]);
  ok((await a2.commit(vid, 1)).generation === 2 && (await until(() => f1.moves().length === 2 && f2.moves().length === 2)) && f1.moves()[1].generation === 2, "the next one too, whichever browser made it", f1.told);
  ok((await a1.commit(vid, 0, "stale")).status === 409, "(a commit on a stale base)");
  await sleep(1200);
  ok(f1.moves().length === 2 && fb.told.length === 1, "a commit that didn't happen isn't told; another account hears of none", [f1.told, fb.told]);
  const late = await a1.feed();
  ok(J(late.told) === J([{ t: "hello", volumes: [{ vid, generation: 2 }] }]), "a browser that connects later hears where the volume is", late.told);

  // ---- a volume's own change feed (volume.ts) beside it, on objects of the same class
  {
    const e = await browser(E), v = await e.volume(), f = await e.feed();
    const r = await h.fetchAt(h.url, `/api/cloud/v1/volumes/${v}/feed?since=0`, { headers: { cookie: e.cookie, origin: h.url, upgrade: "websocket", "sec-websocket-protocol": "sagebrush-cloud, " + e.token } });
    const s = { heads: [], pong: false, closed: null };
    r.webSocket.addEventListener("message", (m) => (m.data === "pong" ? (s.pong = true) : s.heads.push(JSON.parse(m.data).generation)));
    r.webSocket.addEventListener("close", (m) => (s.closed = m.code));
    r.webSocket.accept();
    r.webSocket.send("ping");
    await until(() => s.pong);
    await e.commit(v, 0);
    ok((await until(() => s.heads.length === 1 && f.moves().length === 1)) && s.heads[0] === 1 && J(f.moves()) === J([{ t: "volume", vid: v, generation: 1 }]), "a commit is told on both, each in its own words", [s, f.told]);
    r.webSocket.send('{"t":"ping"}');
    ok((await until(() => s.closed === 4400)) && f.closed === null, "each takes its own ping only, and one closed leaves the other open", [s, f.closed]);
    f.ws.send("ping");
    ok(await until(() => f.closed === 4400), "(the account's too)", f.closed);
  }

  // ---- many at once: the newest, at most one round every gapMs
  {
    const o = await own(A), n0 = f1.moves().length;
    await sleep(1100);
    for (let g = 3; g <= 30; g++) await o.accountFeedMoved({ vid, generation: g });
    await o.accountFeedMoved({ vid, generation: 12 }); // (an older one's word, come late)
    await until(() => f1.moves().at(-1).generation === 30);
    await sleep(1200);
    const got = f1.moves().slice(n0).map((m) => m.generation);
    ok(got.at(-1) === 30 && got.length <= 3 && got.every((g, i) => i === 0 || g >= got[i - 1]), "28 moves at once: told at most three times, the newest last", got);
  }

  // ---- it takes pings (above), and nothing else
  late.ws.send('{"t":"hello"}');
  ok((await until(() => late.closed !== null)) && late.closed === 4400, "anything else ends it", late.closed);

  // ---- the account can't say what the device is: nothing told, to connect again
  {
    const f = await a2.feed(), accounts = await h.mf.getDurableObjectNamespace("SYNC_ACCOUNT", "sync");
    await sleep(1100);
    const n = f.moves().length;
    await accounts.get(accounts.idFromName("acct:" + hashOf(A))).testFailDevice();
    await (await own(A)).accountFeedMoved({ vid, generation: 31 });
    ok((await until(() => f.closed !== null)) && f.closed === 4411 && f.moves().length === n, "what the device is can't be read: told nothing, to connect again", [f.closed, f.told]);
  }

  // ---- a sign-out: that session's, and no other's
  {
    const g1 = await a1.feed(), g2 = await a2.feed();
    const out = await h.fetchAt(h.url, "/auth/logout", { method: "POST", headers: { cookie: a2.cookie, origin: h.url } });
    ok(out.status === 200 && (await until(() => g2.closed !== null)) && g2.closed === 4401, "signed out: its feed is closed", [out.status, g2.closed]);
    ok((await a2.ask()).status === 401, "and it gets no other");
    ok((await a1.commit(vid, 2)).generation === 3, "(a commit)");
    await (await own(A)).accountFeedMoved({ vid, generation: 40 });
    ok((await until(() => g1.moves().at(-1)?.generation === 40)) && g1.closed === null && !g2.moves().some((m) => m.generation === 40), "the account's other browser goes on", [g1.told, g2.told]);
    // (a connection checked before the sign-out reaches the object after it: D1 still has the session then)
    const db = await h.mf.getD1Database("SHARE_DB", "sync"), a3 = await browser(A);
    const row = await db.prepare("SELECT token_hash, expires FROM sessions WHERE account_id = ?1 ORDER BY created DESC, rowid DESC LIMIT 1").bind(A).first();
    await (await own(A)).accountFeedEnd({ sessions: [{ session: row.token_hash, expires: row.expires * 1000 }] });
    ok((await a3.call("GET", "own")).status === 200 && (await a3.ask()).status === 403, "one on its way as the session was signed out: refused by the object itself");
  }

  // ---- an account disabled: every session of its at once
  {
    const d1 = await browser(D), d2 = await browser(D), x = await d1.feed(), y = await d2.feed();
    ok((await h.fetchAt(h.url, "/__test/disable?account=" + D)).status === 200 && (await until(() => x.closed !== null && y.closed !== null)) && x.closed === 4401 && y.closed === 4401, "an account disabled: all its feeds are closed", [x.closed, y.closed]);
  }

  // ---- the limits
  {
    const c = await browser(C), feeds = [];
    for (let i = 0; i < SOCKETS + 2; i++) feeds.push(await c.feed());
    await until(() => feeds[1].closed !== null);
    ok(feeds[0].closed === 4408 && feeds[1].closed === 4408 && feeds.slice(2).every((f) => f.closed === null), `${SOCKETS} feeds at most: the oldest goes`, feeds.map((f) => f.closed));
    let refused = 0;
    for (let i = 0; i < BURST; i++) if ((await c.ask()).status === 429) refused++;
    ok(refused > 10 && (await c.call("GET", "own")).status === 200, "connecting over and over: 429, and the drive itself goes on", refused);
    ok(fb.closed === null, "another account's feeds aren't touched", fb.closed);
  }

  // ---- out of memory while nothing changes, the feeds kept; the next commit is told
  {
    // (nothing asked of the object by name before: a test's own handle on it would keep it in memory)
    const f = await b.feed(), v = await b.volume(), t = Date.now();
    await sleep(20_000);
    ok((await b.commit(v, 0)).generation === 1 && (await until(() => f.moves().length === 1)), "after a quiet while a commit is told as ever", f.told);
    const born = await (await own(B)).testBorn();
    ok(born > t + 5000 && f.closed === null, "the object had gone out of memory meanwhile, its feeds open", born - t);
    f.ws.send('{"t":"ping"}');
    ok(await until(() => f.told.length === 3 && f.told[2].t === "pong"), "and a ping is answered still", f.told);
  }
} finally { await h.stop(); }

// ---- the session asked for again: one that is gone with nobody saying so, and one at its known end
{
  const h = await startCloud({ accounts: [A], cloud: true, bindings: { SYNC_TEST_RECHECK_MS: "1" } });
  try {
    const { own, browser } = await drive(h), a = await browser(A), db = await h.mf.getD1Database("SHARE_DB", "sync");
    const f = await a.feed(), vid = "a".repeat(26);
    await (await own(A)).accountFeedMoved({ vid, generation: 1 });
    ok(await until(() => f.moves().length === 1), "(told)");
    await db.prepare("DELETE FROM sessions").run();
    await sleep(1100);
    await (await own(A)).accountFeedMoved({ vid, generation: 2 });
    ok((await until(() => f.closed !== null)) && f.closed === 4401 && f.moves().length === 1, "a session gone with nobody saying so: found before the next message, which it never gets", [f.closed, f.told]);
    const a2 = await browser(A);
    await db.prepare("UPDATE sessions SET expires = ?1").bind(Math.floor(Date.now() / 1000) + 3).run();
    const g = await a2.feed(), t = Date.now(), on = await (await browser(A)).feed();
    ok(g.status === 101 && (await until(() => g.closed !== null)) && g.closed === 4411, "at the session's known end its feed is closed, with nothing moving", [g.closed, Date.now() - t]);
    await sleep(500);
    ok(on.status === 101 && on.closed === null, "another session's feed stays open", on.closed);
    ok((await a2.ask()).status === 401, "and an ended session gets no other");
  } finally { await h.stop(); }
}

// ---- the drive no longer open to the account, its feeds still open
{
  const h = await startCloud({ accounts: [A, B], cloud: true });
  try {
    const { own, browser } = await drive(h), f = await (await browser(A)).feed(), fb = await (await browser(B)).feed(), o = await own(A), vid = "a".repeat(26);
    await o.accountFeedMoved({ vid, generation: 1 });
    ok(await until(() => f.moves().length === 1), "(told)", f.told);
    await o.testEnv({ SYNC_ACCOUNTS: B });
    await sleep(1100);
    await o.accountFeedMoved({ vid, generation: 2 });
    ok((await until(() => f.closed !== null)) && f.closed === 4401 && f.moves().length === 1, "the drive isn't open to the account any more: its feed is closed, and told nothing", [f.closed, f.told]);
    await (await own(B)).accountFeedMoved({ vid, generation: 3 });
    ok((await until(() => fb.moves().length === 1)) && fb.closed === null, "another account's goes on", [fb.closed, fb.told]);
  } finally { await h.stop(); }
}

// ---- signed out everywhere: every session of the account at once, and no other account's
{
  const h = await startCloud({ accounts: [A, B], cloud: true, bindings: { AUTH_PROVIDER: "workos", SIGN_OUT_EVERYWHERE: "1" } });
  try {
    const { browser } = await drive(h), a1 = await browser(A), a2 = await browser(A), f1 = await a1.feed(), f2 = await a2.feed(), fb = await (await browser(B)).feed();
    const out = await h.fetchAt(h.url, "/auth/logout-everywhere", { method: "POST", headers: { cookie: a1.cookie, origin: h.url, "content-type": "application/json" }, body: J({ account: A }) });
    ok(f1.status === 101 && f2.status === 101 && out.status === 200 && (await until(() => f1.closed !== null && f2.closed !== null)) && f1.closed === 4401 && f2.closed === 4401, "signed out everywhere: the feeds of all its browsers are closed", [out.status, f1.closed, f2.closed]);
    ok((await a1.ask()).status === 401 && (await a2.ask()).status === 401 && fb.status === 101 && fb.closed === null, "they get no other, and another account's stays open", fb.closed);
  } finally { await h.stop(); }
}
console.log(failures ? `FAIL: ${failures} of ${count} checks` : `ok: the drive's feed, ${count} checks`);
process.exit(failures ? 1 : 0);
