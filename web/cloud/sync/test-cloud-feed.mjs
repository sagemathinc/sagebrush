// ci: web-sync.12 order=56
// A cloud volume's change feed (web/cloud/sync/cloud-route.ts .../feed, volume.ts), in Miniflare with real Durable
// Objects and sockets: each new HEAD told once and in order; HEAD at once to a client that has another generation; the
// token as a subprotocol, this session's; and closed, with nothing more told, when the session ends, the device is
// removed, the token lapses, the account can't say, or the volume is deleted.
//
//   node web/cloud/sync/test-cloud-feed.mjs
import { createHash } from "node:crypto";
import { startCloud } from "./test-harness.mjs";
import { b64u, chainOf, e2eIdOf, hashOf } from "./test-chain.mjs";
import { cloudTokenMessage } from "../../workspace/e2e/cloud-token.mjs";

const A = "c1c1c1c1-0021-4c1c-8c1c-c1c1c1c1c121", B = "c1c1c1c1-0022-4c1c-8c1c-c1c1c1c1c122", N = "c1c1c1c1-0023-4c1c-8c1c-c1c1c1c1c123";
let count = 0, failures = 0;
function ok(cond, what) {
  count++;
  if (!cond) { failures++; console.log("FAIL", what); }
}
const sha = (b) => createHash("sha256").update(b).digest("hex");
const b64 = (s) => Buffer.from(s).toString("base64");
const J = JSON.stringify;

const h = await startCloud({ accounts: [A, B, N], cloud: true, bindings: { SYNC_E2E: "1", R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) }, outbound: async () => new Response("", { status: 503 }) });
try {
  const req = async (cookie, method, path, o = {}) => {
    const body = o.json !== undefined ? J(o.json) : o.body;
    const r = await h.fetchAt(h.url, path, { method, headers: { cookie, origin: h.url, ...(o.token ? { authorization: "Bearer " + o.token } : {}), ...(o.json !== undefined ? { "content-type": "application/json" } : {}), ...(body !== undefined ? { "content-length": String(Buffer.byteLength(body)) } : {}) }, ...(body !== undefined ? { body } : {}) });
    const v = await r.json().catch(() => ({}));
    return { status: r.status, ...v };
  };
  const cloud = (cookie, token, method, path, o = {}) => req(cookie, method, "/api/cloud/v1/" + path, { ...o, token });
  // (each client pings as it connects, as a page's does. One that has sent nothing gets the server's close at once too,
  //  but workerd here finishes its handshake, which is what "close" waits for, only 10 to 30 seconds later)
  const wrap = async (r) => {
    if (r.status !== 101) return { status: r.status };
    const ws = r.webSocket, got = [];
    let closed = null, wake = () => {};
    ws.accept();
    ws.addEventListener("message", (e) => { got.push(e.data); wake(); });
    ws.addEventListener("close", (e) => { closed = e.code; wake(); });
    const until = async (f, ms = 5000) => {
      for (const end = Date.now() + ms; !f() && Date.now() < end; ) await new Promise((ok) => { const t = setTimeout(ok, end - Date.now()); wake = () => { clearTimeout(t); ok(); }; });
      return f();
    };
    const s = {
      status: 101, ws, protocol: r.headers.get("sec-websocket-protocol"), got, heads: () => got.filter((m) => m !== "pong").map((m) => JSON.parse(m).generation), closed: () => closed,
      hears: (g) => until(() => got.some((m) => m !== "pong" && JSON.parse(m).generation === g)), closes: () => until(() => closed !== null).then(() => closed),
      // (everything sent before this point has arrived: the answer to a ping comes after it)
      quiet: async () => { const n = got.filter((m) => m === "pong").length; ws.send("ping"); await until(() => got.filter((m) => m === "pong").length > n || closed !== null); },
    };
    await s.quiet();
    return s;
  };
  const feed = async (cookie, token, vid, since, o = {}) => wrap(await h.fetchAt(h.url, `/api/cloud/v1/volumes/${vid}/feed${since === undefined ? "" : "?since=" + since}`, { headers: { cookie, origin: h.url, upgrade: "websocket", ...(token ? { "sec-websocket-protocol": "sagebrush-cloud, " + token } : {}), ...(o.headers ?? {}) } }));
  const tokenOf = async (cookie) => (await cloud(cookie, null, "GET", "token")).token;

  const c1 = await h.signIn(A), c2 = await h.signIn(A), cB = await h.signIn(B);
  for (const c of [c1, c2, cB]) ok((await h.enable(c)).status === 200, "sync on");
  const t1 = await tokenOf(c1), t2 = await tokenOf(c2), tB = await tokenOf(cB);
  const newVolume = async (c, t) => (await cloud(c, t, "POST", "volumes", { json: { sealed_meta: "m", config: b64("config"), key_commitment: "kc" } })).vid;
  const vid = await newVolume(c1, t1);
  const ns = await h.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync"), volume = (v) => ns.get(ns.idFromName("vol:" + v)), V = volume(vid);
  const accounts = await h.mf.getDurableObjectNamespace("SYNC_ACCOUNT", "sync"), account = accounts.get(accounts.idFromName("acct:" + hashOf(A)));
  let gen = 0;
  const commit = async (c, t) => {
    const tag = " " + (gen + 1), [snap, index, pack] = ["snap" + tag, "index" + tag, "pack" + tag];
    const { push_id } = await cloud(c, t, "POST", `volumes/${vid}/pushes`, { json: { base_generation: gen } });
    await Promise.all([snap, index, pack].map((x) => cloud(c, t, "PUT", `volumes/${vid}/pushes/${push_id}/objects/${sha(x)}`, { body: x })));
    const r = await cloud(c, t, "POST", `volumes/${vid}/commit`, { json: { push_id, base_generation: gen, snapshot: sha(snap), index: [sha(index)], packs: [sha(pack)], locator: null, declared_bytes: 1 } });
    ok(r.status === 200 && r.generation === gen + 1, "a commit: " + J(r));
    gen++;
    return sha(snap);
  };

  // ---- who may listen
  for (const [what, s, status] of [
    ["no token", await feed(c1, null, vid, 0), 401],
    ["another session's token", await feed(c1, t2, vid, 0), 401],
    ["the token in Authorization, not offered as a protocol", await feed(c1, null, vid, 0, { headers: { authorization: "Bearer " + t1 } }), 401],
    ["the token under another protocol", await feed(c1, null, vid, 0, { headers: { "sec-websocket-protocol": "other, " + t1 } }), 401],
    ["another origin", await feed(c1, t1, vid, 0, { headers: { origin: "https://elsewhere.example" } }), 403],
    ["another account", await feed(cB, tB, vid, 0), 403],
    ["a volume there isn't", await feed(c1, t1, "a".repeat(26), 0), 404],
    ["a since that isn't a generation", await feed(c1, t1, vid, "x"), 400],
    ["no upgrade", { status: (await cloud(c1, t1, "GET", `volumes/${vid}/feed`)).status }, 426],
  ]) ok(s.status === status, `${what}: ${status} (${s.status})`);

  // ---- each new HEAD, once, in order, to every socket; HEAD at once where the client has another generation
  const s1 = await feed(c1, t1, vid, 0), s2 = await feed(c2, t2, vid, 0);
  ok(s1.status === 101 && s2.status === 101 && s1.protocol === "sagebrush-cloud", "two sessions listen; the protocol answered is the name, never the token: " + s1.protocol);
  const snap1 = await commit(c1, t1);
  ok((await s1.hears(1)) && (await s2.hears(1)), "both are told of the commit");
  const e = JSON.parse(s2.got.find((m) => m !== "pong"));
  ok(e.type === "head" && e.snapshot === snap1 && /^[0-9a-f]{32}$/.test(e.device) && Math.abs(e.time_ms - Date.now()) < 60_000 && Object.keys(e).length === 5, "what it is told: " + J(e));
  await commit(c2, t2);
  await commit(c1, t1);
  ok((await s1.hears(3)) && (await s2.hears(3)) && J(s1.heads()) === "[1,2,3]" && J(s2.heads()) === "[1,2,3]", "each generation once, in order: " + J([s1.heads(), s2.heads()]));
  const same = await feed(c1, t1, vid, 3), behind = await feed(c1, t1, vid, 1), none = await feed(c1, t1, vid), ahead = await feed(c1, t1, vid, 99);
  ok((await behind.hears(3)) && (await none.hears(3)) && (await ahead.hears(3)), "a client behind, one that says nothing and one ahead: told HEAD at once");
  await commit(c1, t1);
  await Promise.all([same, behind, none, ahead].map((s) => s.hears(4)));
  ok(J([same, behind, none, ahead].map((s) => s.heads())) === "[[4],[3,4],[3,4],[3,4]]", "the one that has HEAD is told only what comes after; HEAD alone, not each generation between: " + J([same, behind, none, ahead].map((s) => s.heads())));
  await same.quiet();
  ok(same.got.at(-1) === "pong" && same.closed() === null, "a ping: answered");
  same.ws.send("hello");
  ok((await same.closes()) === 4400, "anything else sent: closed 4400 (" + same.closed() + ")");

  // ---- a session signed out: closed at once
  const c3 = await h.signIn(A), t3 = await tokenOf(c3), s3 = await feed(c3, t3, vid, 4);
  ok(s3.status === 101 && (await h.fetchAt(h.url, "/auth/logout", { method: "POST", headers: { cookie: c3, origin: h.url } })).status < 400, "a third session listens, then signs out");
  ok((await s3.closes()) === 4401 && s1.closed() === null, "its socket is closed 4401, the others not (" + s3.closed() + ")");
  // (and with the volume never told: at the next commit it is asked about, closed, and told nothing)
  const c4 = await h.signIn(A), t4 = await tokenOf(c4), s4 = await feed(c4, t4, vid, 4);
  await s4.quiet();
  await V.testDeaf({ deaf: true });
  await h.fetchAt(h.url, "/auth/logout", { method: "POST", headers: { cookie: c4, origin: h.url } });
  await s4.quiet();
  ok(s4.closed() === null, "(the volume wasn't told of the sign-out)");
  await commit(c1, t1);
  ok((await s4.closes()) === 4401 && s4.heads().length === 0, "an ended session is told nothing at the next commit: " + J([s4.closed(), s4.heads()]));
  await V.testDeaf({ deaf: false });

  // (the two records of a session's end, each alone. The account's own: revoked there, sharing's row still in D1)
  {
    const c = await h.signIn(A), s = await feed(c, await tokenOf(c), vid, gen);
    await account.revoke({ session: sha(c.slice(c.indexOf("=") + 1)), expires: Date.now() + 600_000 });
    ok((await s.closes()) === 4401 && "token" in (await cloud(c, null, "GET", "token")), "revoked at the account, still in D1: closed 4401 (" + s.closed() + ")");
  }
  // (and D1's: an account that never turned sync on keeps no record of its own)
  {
    const c = await h.signIn(N), t = await tokenOf(c), v = await newVolume(c, t), s = await feed(c, t, v, 0);
    ok(s.status === 101, "an account without sync has volumes, and listens");
    await h.fetchAt(h.url, "/auth/logout", { method: "POST", headers: { cookie: c, origin: h.url } });
    await volume(v).feedCheck();
    ok((await s.closes()) === 4401, "signed out there: closed when next asked about (" + s.closed() + ")");
  }

  // ---- what the volume itself holds to: the token's end, and at most 64 sockets
  const session = sha(c1.slice(c1.indexOf("=") + 1));
  const raw = (v, until, since) => volume(v).fetch("https://volume/feed", { headers: { upgrade: "websocket", "sec-websocket-protocol": "sagebrush-cloud", "x-cloud-owner": hashOf(A), "x-cloud-account": A, "x-cloud-session": session, "x-cloud-device": "0".repeat(32), "x-cloud-until": String(until), "x-cloud-since": String(since) } });
  const direct = async (v, until, since) => wrap(await raw(v, until, since));
  const short = await direct(vid, Date.now() + 1500, gen);
  await short.quiet();
  ok(short.closed() === null, "a socket whose token is about to lapse is open");
  ok((await short.closes()) === 4411 && short.heads().length === 0, "at its token's end, with nothing committed: closed 4411 to connect again: " + J([short.closed(), short.heads()]));
  await commit(c1, t1);
  ok(short.heads().length === 0 && (await s1.hears(gen)), "and hears nothing after");
  {
    const full = await newVolume(c1, t1), later = Date.now() + 600_000, first = await direct(full, later + 5000, 0), rest = await Promise.all(Array.from({ length: 63 }, () => direct(full, later + 1000, 0)));
    ok(rest.every((s) => s.status === 101) && first.closed() === null, "64 sockets on a volume");
    const over = await direct(full, later + 1000, 0);
    ok(over.status === 101 && (await first.closes()) === 4408 && rest.every((s) => s.closed() === null), "one more: the oldest, whose token lasts longest, is closed 4408, the others stay");
    // (several at once; and the sockets just closed are not counted, though their clients may not have answered yet)
    const more = await Promise.all(Array.from({ length: 4 }, () => direct(full, later, 0)));
    await Promise.all(rest.map((s) => s.quiet()));
    ok(more.every((s) => s.status === 101 && s.closed() === null) && rest.filter((s) => s.closed() === 4408).length === 4 && over.closed() === null, "four more at once: four closed: " + rest.filter((s) => s.closed() === 4408).length);
    for (const s of [...rest, ...more, over]) if (s.closed() === null) s.ws.close(1000);
    // (the two oldest have clients that don't answer: each newcomer closes another one, not the same again)
    const mute = await newVolume(c1, t1), [m1, m2] = [await raw(mute, later, 0), await raw(mute, later + 1, 0)];
    const others = await Promise.all(Array.from({ length: 62 }, () => direct(mute, later + 1000, 0)));
    for (let i = 0; i < 2; i++) others.push(await direct(mute, later + 1000, 0));
    const [w1, w2] = [await wrap(m1), await wrap(m2)];
    ok((await w1.closes()) === 4408 && (await w2.closes()) === 4408 && others.every((s) => s.closed() === null), "two more, while the oldest's client hasn't answered: the two oldest are closed: " + J([w1.closed(), w2.closed()]));
    for (const s of others) s.ws.close(1000);
  }

  // ---- slow answers: nothing is told late, out of order or to a socket whose token lapsed meanwhile
  {
    // (a volume of its own, HEAD moved here by committing to it)
    const v = await newVolume(c1, t1), W = volume(v);
    let g = 0;
    const move = async (lose) => {
      const tag = ` ${v} ${++g}`, [snap, index, pack] = ["snap" + tag, "index" + tag, "pack" + tag];
      const { push_id } = await cloud(c1, t1, "POST", `volumes/${v}/pushes`, { json: { base_generation: g - 1 } });
      await Promise.all([snap, index, pack].map((x) => cloud(c1, t1, "PUT", `volumes/${v}/pushes/${push_id}/objects/${sha(x)}`, { body: x })));
      if (lose) await W.testLosePut({ suffix: "/HEAD" });
      return cloud(c1, t1, "POST", `volumes/${v}/commit`, { json: { push_id, base_generation: g - 1, snapshot: sha(snap), index: [sha(index)], packs: [sha(pack)], locator: null, declared_bytes: 1 } });
    };
    const later = () => Date.now() + 600_000, wait = (ms) => new Promise((r) => setTimeout(r, ms));
    // (commit 1's question is answered only after commit 2)
    const a = await direct(v, later(), 0);
    await a.quiet();
    await wait(100);
    await account.testHoldFeed();
    await move();
    await move();
    await a.quiet();
    ok(a.heads().length === 0, "(nothing is told while the account hasn't answered)");
    await account.testOpenFeed();
    ok((await a.hears(2)) && J(a.heads()) === "[1,2]", "two commits, the first one's answer late: both told, in order: " + J(a.heads()));
    // (a client ahead of HEAD: HEAD is read for it, then a commit makes the very generation it named)
    await W.testHoldHead();
    const b = await direct(v, later(), 3);
    await W.testHeadRead();
    const c = await direct(v, later(), 2);
    await move();
    await W.testOpenHead();
    ok((await b.hears(3)) && J(b.heads()) === "[2,3]", "a commit while a new socket's HEAD is read: it ends on the new one: " + J(b.heads()));
    // (a token that lapses while its socket's HEAD is read, and one while the account is asked; the alarm late both times)
    await W.testLateAlarm({ late: true });
    await W.testHoldHead();
    const e1 = await direct(v, Date.now() + 700, 0);
    await W.testHeadRead();
    await wait(900);
    await W.testOpenHead();
    ok((await e1.closes()) === 4411 && e1.heads().length === 0, "lapsed while HEAD was read: told nothing, closed 4411: " + J([e1.closed(), e1.heads()]));
    // (the only socket there, so the question held is its own)
    for (const x of [a, b, c]) { x.ws.close(1000); await x.closes(); }
    const e2 = await direct(v, Date.now() + 900, 3);
    await wait(150);
    await account.testHoldFeed();
    await move();
    await wait(1000);
    await account.testOpenFeed();
    ok((await e2.closes()) === 4411 && e2.heads().length === 0, "lapsed while the account was asked: the same: " + J([e2.closed(), e2.heads()]));
    ok((await direct(v, Date.now() - 1, 4)).status === 401, "a token lapsed already: no socket");
    await W.testLateAlarm({ late: false });
    // (HEAD moved, and the volume never got R2's answer)
    const l = await direct(v, later(), 4);
    await l.quiet();
    const lost = await move(true);
    ok(lost.status >= 500 && (await l.closes()) === 4411, "a HEAD whose write's answer was lost: the client is made to connect again: " + J([lost.status, l.closed()]));
    const back = await direct(v, later(), 4);
    ok(await back.hears(5), "and is told the new one then");
    back.ws.close(1000);
    await back.closes();
    // (the very first question about a new socket answered only after two commits; and the first HEAD read only then)
    await account.testHoldFeed();
    const n1 = await direct(v, later(), 5);
    await n1.quiet();
    await move();
    await move();
    ok(n1.heads().length === 0, "(nothing is told while the account hasn't answered the first time)");
    // (and a third commit while HEAD, read as the second left it, is on its way)
    await W.testHoldHead();
    await account.testOpenFeed();
    await W.testHeadRead();
    await move();
    await W.testOpenHead();
    ok((await n1.hears(8)) && J(n1.heads()) === "[6,7,8]", "a new socket, its first answer late: every commit since it opened, in order: " + J(n1.heads()));
    n1.ws.close(1000);
    await n1.closes();
    await account.testHoldFeed();
    const n2 = await direct(v, later(), 2);
    await n2.quiet();
    await move();
    await account.testOpenFeed();
    await n2.hears(9);
    await move();
    ok((await n2.hears(10)) && J(n2.heads()) === "[9,10]", "one that was behind too: from the first commit after it opened: " + J(n2.heads()));
    n2.ws.close(1000);
  }

  // ---- the account can't say: nothing is told; the client connects again
  {
    const s = await feed(c1, t1, vid, gen);
    await s.quiet();
    await Promise.all([s1, s2, behind, none, ahead].map((x) => x.quiet()));
    for (const x of [s1, behind, none, ahead]) x.ws.close(1000);
    await account.testFailDevice();
    await V.feedCheck();
    await Promise.race([s.closes(), s2.closes()]);
    ok(J([s.closed(), s2.closed()].sort()) === "[4411,null]", "one that couldn't be asked about is closed 4411: " + J([s.closed(), s2.closed()]));
  }

  // ---- the key chain begins: a session is no device now. Then a device removed
  const last = await feed(c2, t2, vid, gen);
  await last.quiet();
  const { ctx, device, genesis, add, remove } = await chainOf(e2eIdOf(A), (json) => req(c1, "POST", "/api/sync/v1/e2e/chain", { json }), ok);
  const lap = await device("laptop"), phone = await device("phone");
  await genesis(lap);
  ok((await last.closes()) === 4401, "the key chain begins: a session's socket is closed (" + last.closed() + ")");
  await add(lap, phone);
  const prove = async (cookie, d) => {
    const { challenge } = await cloud(cookie, null, "GET", "token");
    return (await cloud(cookie, null, "POST", "token", { json: { device: d.id, challenge, sig: b64u(await d.sign.sign(cloudTokenMessage({ ...ctx, challenge, signer: d.id }))) } })).token;
  };
  const tL = await prove(c1, lap), tP = await prove(c2, phone);
  const sL = await feed(c1, tL, vid, gen), sP = await feed(c2, tP, vid, gen);
  await commit(c1, tL);
  ok((await sL.hears(gen)) && (await sP.hears(gen)) && JSON.parse(sP.got.find((m) => m !== "pong")).device === lap.id, "two devices are told, by whom too");
  await remove(lap, phone);
  ok((await sP.closes()) === 4401 && sL.closed() === null, "a device removed: its socket is closed at once, the other's not (" + sP.closed() + ")");
  ok((await feed(c2, tP, vid, 0)).status === 403, "and it can't listen again: 403");
  await commit(c1, tL);
  ok((await sL.hears(gen)) && !sP.heads().includes(gen), "and hears nothing after");
  const refused = await direct(vid, Date.now() + 60_000, 0);
  ok(refused.status === 403, "the volume asks too, whatever the Worker found: 403 (" + refused.status + ")");

  // ---- the volume deleted
  await V.purge({ vid, owner: hashOf(A) });
  ok((await sL.closes()) === 4410 && (await feed(c1, tL, vid, 0)).status === 410, "the volume deleted: closed 4410, and 410 after (" + sL.closed() + ")");
} finally {
  await h.stop();
}
console.log(failures ? `FAIL: ${failures} of ${count} checks` : `ok: a cloud volume's change feed, ${count} checks`);
process.exit(failures ? 1 : 0);
