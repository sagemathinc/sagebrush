// ci: web-sync.10 order=45
// /api/cloud/v1 (web/cloud/sync/cloud-route.ts and volume.ts; plans/cloud-drive-interfaces.md §1–§3, the DEV subset of
// A1): the token, ownership on every call, the staging PUT's rules (its name is its SHA-256, its length declared and
// counted, at most 64 MiB, a live lease of this device's), the commit (verify, copy, compare-and-swap HEAD; 409 on a
// stale base or a lost race; a missing staged object fails with HEAD unchanged), reads as attachments with one range at
// most, no delete route, the volume_head notice on the account's sockets, and the account's own volume (GET and POST own).
//
//   node web/cloud/sync/test-cloud.mjs
import { createHash, createHmac } from "node:crypto";
import { request } from "node:http";
import { startCloud } from "./test-harness.mjs";

const A = "c1c1c1c1-0001-4c1c-8c1c-c1c1c1c1c101", B = "c1c1c1c1-0002-4c1c-8c1c-c1c1c1c1c102";
let count = 0, failures = 0;
function ok(cond, what) {
  count++;
  if (!cond) {
    failures++;
    console.log("FAIL", what);
  }
}
const sha = (b) => createHash("sha256").update(b).digest("hex");
const b64 = (s) => Buffer.from(s).toString("base64");

// ---- off without the flag's bindings: every route is 404
{
  const h = await startCloud({ accounts: [A] });
  try {
    const c = await h.signIn(A);
    const r = await h.fetchAt(h.url, "/api/cloud/v1/token", { headers: { cookie: c, origin: h.url } });
    ok(r.status === 404, "without CLOUD_VOLUMES: 404: " + r.status);
  } finally {
    await h.stop();
  }
}

const h = await startCloud({ accounts: [A, B], cloud: true });
try {
  const cA1 = await h.signIn(A), cA2 = await h.signIn(A), cB = await h.signIn(B);
  const tokenOf = async (cookie) => (await (await h.fetchAt(h.url, "/api/cloud/v1/token", { headers: { cookie, origin: h.url } })).json()).token;
  const tA1 = await tokenOf(cA1), tA2 = await tokenOf(cA2), tB = await tokenOf(cB);
  const call = (cookie, token, method, path, o = {}) => {
    const headers = { cookie, origin: h.url, ...(token ? { authorization: "Bearer " + token } : {}), ...(o.headers ?? {}) };
    let body = o.body;
    if (o.json !== undefined) {
      body = JSON.stringify(o.json);
      headers["content-type"] = "application/json";
    }
    if (body !== undefined && typeof body !== "object" || body instanceof Uint8Array) headers["content-length"] ??= String(Buffer.byteLength(body));
    return h.fetchAt(h.url, "/api/cloud/v1/" + path, { method, headers, ...(body !== undefined ? { body } : {}) });
  };
  const A1 = (m, p, o) => call(cA1, tA1, m, p, o), A2 = (m, p, o) => call(cA2, tA2, m, p, o), Bc = (m, p, o) => call(cB, tB, m, p, o);

  // ---- the token: same-origin and the cookie open only it; every other route needs this session's own token
  ok(typeof tA1 === "string" && /^\d+\.[0-9a-f]{64}$/.test(tA1), "a token");
  ok((await h.fetchAt(h.url, "/api/cloud/v1/token", { headers: { cookie: cA1, origin: "https://elsewhere.example" } })).status === 403, "the token from another origin: 403");
  ok((await call(cA1, null, "POST", "volumes", { json: {} })).status === 401, "no token: 401");
  ok((await call(cA1, tA2, "POST", "volumes", { json: {} })).status === 401, "another session's token: 401");
  ok((await call(cA1, tA1.replace(/.$/, (c) => (c === "0" ? "1" : "0")), "POST", "volumes", { json: {} })).status === 401, "a token altered: 401");
  const cross = await call(cA1, tA1, "POST", "volumes", { json: {}, headers: { origin: "https://elsewhere.example" } });
  ok(cross.status === 403 && cross.headers.get("access-control-allow-origin") === null, "a request from another origin: 403, no CORS headers");

  const vol = await h.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync");
  const volume = (id) => vol.get(vol.idFromName("vol:" + id));
  const bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
  const stored = async (id) => (await bucket.get(`v/${id}/HEAD`)).text();
  const beforeResult = (signal, request) => Promise.race([
    signal,
    request.then(() => { throw new Error("request finished before its gate"); }),
  ]);

  // ---- hold a creator after its config write, just before its HEAD write; another create of the same id (another
  // config) meanwhile is refused and writes nothing; HEAD and config are then both the first creator's
  {
    const id = "a".repeat(26), v = volume(id);
    const create = (sealed_meta) => v.create({ vid: id, owner: sha(A), device: "one", sealed_meta, config: b64("config " + sealed_meta), key_commitment: "kc" });
    const config = async () => (await bucket.get(`v/${id}/config`))?.text();
    await v.testHold({ name: "create" });
    const held = create("first");
    await beforeResult(v.testReached(), held);
    const racing = await create("racing");
    ok(racing.error?.status === 409 && (await config()) === "config first" && (await bucket.head(`v/${id}/HEAD`)) === null, "a racing create while one is in progress: 409, nothing of it written");
    await v.testOpen({ name: "create" });
    const won = await held, before = await stored(id);
    ok(won.ok?.generation === 0 && JSON.parse(before).sealed_meta === "first" && (await config()) === "config first", "…the first create completes: its HEAD and its config");
    ok((await create("again")).error?.status === 409 && (await stored(id)) === before && (await config()) === "config first", "a repeated create: 409, HEAD and config unchanged");
  }
  // ---- a create held at its first await (its HEAD check): another create of the same id meanwhile is refused and writes
  // nothing, so the lock is taken before that await
  {
    const id = "e".repeat(26), v = volume(id);
    await v.testHold({ name: "create-check" });
    const held = v.create({ vid: id, owner: sha(A), device: "one", sealed_meta: "held", config: b64("config held"), key_commitment: "kc" });
    await beforeResult(v.testReached(), held);
    const other = await v.create({ vid: id, owner: sha(A), device: "one", sealed_meta: "other", config: b64("config other"), key_commitment: "kc" });
    const objects = (await bucket.list({ prefix: `v/${id}/` })).objects.length;
    ok(other.error?.status === 409 && objects === 0, "a create held at its HEAD check: another create of the id meanwhile is 409, nothing written: " + JSON.stringify({ other: other.error?.status ?? "ok", objects }));
    await v.testOpen({ name: "create-check" });
    const won = await held;
    ok(won.ok?.generation === 0 && JSON.parse(await stored(id)).sealed_meta === "held" && (await (await bucket.get(`v/${id}/config`)).text()) === "config held", "…the held create then completes: its HEAD and config");
  }
  // ---- creates of one id all at once, none held: before any of them reaches its HEAD check. One wins, and HEAD and
  // config are both its own (the lock is taken before the first await, so no other create writes anything)
  {
    const id = "b".repeat(26), v = volume(id);
    const results = await Promise.all(Array.from({ length: 16 }, (_, i) => v.create({ vid: id, owner: sha(A), device: "one", sealed_meta: "m" + i, config: b64("config " + i), key_commitment: "kc" })));
    const won = results.map((r, i) => (r.ok ? i : -1)).filter((i) => i >= 0);
    const head = JSON.parse(await stored(id)), cfg = await (await bucket.get(`v/${id}/config`)).text();
    ok(won.length === 1 && results.every((r) => r.ok || r.error?.status === 409) && head.sealed_meta === "m" + won[0] && cfg === "config " + won[0],
      "16 creates of one id at once: one wins; HEAD and config are both its own: " + JSON.stringify({ won, head: head.sealed_meta, cfg }));
  }

  // ---- a volume: created with its config; HEAD at generation 0
  const config = "restic-config-bytes";
  let r = await A1("POST", "volumes", { json: { sealed_meta: "sealed", config: b64(config), key_commitment: "kc" } });
  const { vid } = await r.json();
  ok(r.status === 201 && /^[a-z2-7]{26}$/.test(vid ?? ""), "a volume made: " + r.status + " " + vid);
  const V = volume(vid);
  const cookie = cA1.slice(cA1.indexOf("=") + 1), session = sha(cookie);
  const device = createHmac("sha256", "cloud-url-key").update("cloud-device\n" + session).digest("hex").slice(0, 32);
  ok(JSON.parse(await stored(vid)).device === device && !cookie.startsWith(device) && !session.startsWith(device), "initial HEAD: the session's cloud HMAC");
  r = await A1("GET", `volumes/${vid}/head`);
  let head = await r.json();
  ok(r.status === 200 && head.generation === 0 && head.snapshot === null, "HEAD at generation 0: " + JSON.stringify(head));
  r = await A1("GET", `volumes/${vid}/objects/config`);
  ok(r.status === 200 && (await r.text()) === config && r.headers.get("content-type") === "application/octet-stream" && r.headers.get("content-disposition") === "attachment" && r.headers.get("x-content-type-options") === "nosniff",
    "its config read back: the bytes, as an attachment, octet-stream, nosniff");

  // ---- the account's volumes: a row for each, written before anything of the volume is stored
  {
    const owner = sha("sagebrush-account\n" + A), own = vol.get(vol.idFromName("own:" + owner)), rows = async () => own.volumeRows({ owner });
    const first = await rows();
    ok(first.length === 1 && first[0].vid === vid && first[0].state === "live" && Math.abs(first[0].created_ms - Date.now()) < 600_000, "a volume made: its row, live: " + JSON.stringify(first));
    ok((await A1("POST", "volumes", { json: { sealed_meta: "s", config: "%%%", key_commitment: "kc" } })).status === 400 && (await rows()).length === 1, "a malformed create: refused, no row kept");
    // (the row comes first: when it can't be written, nothing of the volume is)
    const objects = async () => (await bucket.list({ prefix: "v/" })).objects.length, had = await objects();
    await own.testFailIntent();
    const norow = await A1("POST", "volumes", { json: { sealed_meta: "s", config: b64("cfg"), key_commitment: "kc" } }).then((x) => x.status, () => "threw");
    ok(norow !== 201 && (await objects()) === had && (await rows()).length === 1, "a volume whose row can't be written isn't made, and nothing of it is stored: " + norow);
    await own.volumeIntent({ owner, vid: "d".repeat(26) });
    const died = (await rows()).find((x) => x.vid === "d".repeat(26));
    ok(died?.state === "creating", "a creation that got no further than its row: listed, creating");
    ok((await own.volumeRows({ owner: sha(B) })).length === 0, "another account's: none of them");
    await own.volumeRefused({ owner, vid });
    ok((await rows()).some((x) => x.vid === vid && x.state === "live"), "a live volume's row isn't dropped as refused");
    // (as many as an account may have: the last place asked for twice at once)
    const fill = [];
    for (let i = (await rows()).length; i < 99; i++) fill.push(String(i).replace(/\d/g, (d) => "abcdefghij"[d]).padStart(26, "z"));
    for (const v of fill) await own.volumeIntent({ owner, vid: v });
    const make = () => A1("POST", "volumes", { json: { sealed_meta: "s", config: b64("cfg"), key_commitment: "kc" } }), stored = await objects();
    const two = await Promise.all([make(), make()]), no = two.find((x) => x.status !== 201), said = await no?.json();
    ok(two.map((x) => x.status).sort().join() === "201,409" && said.error.code === "limit" && said.error.message === "this account has 100 cloud drives, as many as it can have", "an account's last volume asked for twice at once: one is made, the other refused in words: " + JSON.stringify(said));
    ok((await rows()).length === 100 && (await objects()) === stored + 2, "…and nothing of the refused one is kept (config and HEAD of the other)");
    ok((await Bc("POST", "volumes", { json: { sealed_meta: "s", config: b64("cfg"), key_commitment: "kc" } })).status === 201, "another account's: made");
    for (const v of fill) await own.volumeRefused({ owner, vid: v });
    ok((await make()).status === 201, "fewer again: made");
  }

  // ---- ownership on every call: another account sees nothing of it
  ok((await Bc("GET", `volumes/${vid}/head`)).status === 403, "another account's HEAD read: 403");
  ok((await Bc("GET", `volumes/${vid}/objects/config`)).status === 403, "another account's object read: 403");

  // ---- the key file: at most one, at creation, at keys/<its SHA-256>; listed and read by the owner only
  {
    ok(JSON.stringify((await (await A1("GET", `volumes/${vid}/keys`)).json()).keys) === "[]", "a volume made without a key file: no keys listed");
    const keyFile = Buffer.from('{"kdf":"scrypt","N":32768,"r":8,"p":1,"salt":"c2FsdA==","data":"c2VhbGVk"}');
    let rk = await A1("POST", "volumes", { json: { sealed_meta: "sealed", config: b64("cfg"), key_commitment: "kc", key: keyFile.toString("base64") } });
    const made = await rk.json();
    ok(rk.status === 201 && made.key === sha(keyFile), "a volume made with its key file: the key's id is its SHA-256: " + JSON.stringify(made));
    rk = await A1("GET", `volumes/${made.vid}/keys`);
    ok(rk.status === 200 && JSON.stringify((await rk.json()).keys) === JSON.stringify([sha(keyFile)]), "its keys listed: that one id");
    rk = await A1("GET", `volumes/${made.vid}/objects/keys/${sha(keyFile)}`);
    ok(rk.status === 200 && Buffer.from(await rk.arrayBuffer()).equals(keyFile) && rk.headers.get("content-disposition") === "attachment", "the key file read back: its bytes, as an attachment");
    ok((await Bc("GET", `volumes/${made.vid}/keys`)).status === 403, "another account's key list: 403");
    ok((await Bc("GET", `volumes/${made.vid}/objects/keys/${sha(keyFile)}`)).status === 403, "another account's key read: 403");
    for (const [what, key] of [["empty", ""], ["not base64", "%%%"], ["over 16 KiB", Buffer.alloc(16 * 1024 + 1, 1).toString("base64")], ["not a string", 7]]) {
      rk = await A1("POST", "volumes", { json: { sealed_meta: "sealed", config: b64("cfg"), key_commitment: "kc", key } });
      ok(rk.status === 400, `a key file ${what}: 400: ` + rk.status);
    }
    // (a create whose key or HEAD write fails: nothing of it left behind, and the same id created again works)
    const objectsOf = async (id) => (await bucket.list({ prefix: `v/${id}/` })).objects.map((o) => o.key).sort();
    for (const [what, suffix] of [["key", "/keys/" + sha(keyFile)], ["HEAD", "/HEAD"]]) {
      const id = (what === "key" ? "k" : "h").repeat(26), v = volume(id);
      const args = { vid: id, owner: sha(A), device: "one", sealed_meta: "s", config: b64("cfg " + what), key_commitment: "kc", key: keyFile.toString("base64") };
      await v.testFailPut({ suffix });
      const failed = await v.create(args).then(() => "created", (e) => "threw: " + e.message);
      ok(/^threw/.test(failed) && JSON.stringify(await objectsOf(id)) === "[]", `a create whose ${what} write fails: it fails, and nothing of it is left: ` + JSON.stringify({ failed, left: await objectsOf(id) }));
      const again = await v.create(args);
      ok(again.ok?.key === sha(keyFile) && JSON.stringify((await v.keyIds({ owner: sha(A) })).ok?.keys) === JSON.stringify([sha(keyFile)]) && (await v.head({ owner: sha(A) })).ok?.generation === 0, `…the same id created again: its HEAD, config and key`);
    }
    // (a HEAD or config write that landed and whose answer was lost: removed too, so nothing is left without an owner)
    for (const [c, suffix] of [["m", "/HEAD"], ["n", "/config"]]) {
      const id = c.repeat(26), v = volume(id), args = { vid: id, owner: sha(A), device: "one", sealed_meta: "s", config: b64("cfg"), key_commitment: "kc" };
      await v.testLosePut({ suffix });
      const lost = await v.create(args).then(() => "created", () => "threw"), left = await objectsOf(id);
      ok(lost === "threw" && left.length === 0 && (await v.create(args)).ok?.generation === 0, `a create whose ${suffix} write lands with its answer lost: it fails, nothing is left, and the id can be made again: ` + JSON.stringify({ lost, left }));
    }
    // (the key's checksum: bytes altered on the way to the bucket are refused by it, and the create leaves nothing)
    {
      const id = "c".repeat(26), v = volume(id);
      await v.testCorruptPut({ suffix: "/keys/" + sha(keyFile) });
      const bad = await v.create({ vid: id, owner: sha(A), device: "one", sealed_meta: "s", config: b64("cfg"), key_commitment: "kc", key: keyFile.toString("base64") }).then(() => "created", (e) => "threw");
      ok(bad === "threw" && JSON.stringify(await objectsOf(id)) === "[]", "a key file altered on its way to the bucket: refused by its SHA-256, nothing left: " + JSON.stringify({ bad, left: await objectsOf(id) }));
    }
    // (the key list: at most 100 ids, however many key files the prefix holds)
    {
      for (let i = 0; i < 105; i++) await bucket.put(`v/${made.vid}/keys/${sha("extra key " + i)}`, "k");
      const listed = (await (await A1("GET", `volumes/${made.vid}/keys`)).json()).keys;
      ok(listed.length === 100 && listed.every((x) => /^[0-9a-f]{64}$/.test(x)), "106 key files: 100 ids listed: " + listed.length);
    }
  }
  ok((await Bc("POST", `volumes/${vid}/pushes`, { json: { base_generation: 0 } })).status === 403, "another account's push: 403");

  // ---- a push, and its staging PUTs
  r = await A1("POST", `volumes/${vid}/pushes`, { json: { base_generation: 0 } });
  const { push_id } = await r.json();
  ok(r.status === 201 && /^[a-z2-7]{26}$/.test(push_id ?? ""), "a push: " + push_id);
  const renew = `volumes/${vid}/pushes/${push_id}/renew`;
  for (const path of ["volumes", `volumes/${vid}/pushes`, renew, `volumes/${vid}/commit`]) {
    const res = await h.fetchAt(h.url, "/api/cloud/v1/" + path, {
      method: "POST", headers: { cookie: cA1, origin: h.url, authorization: "Bearer " + tA1, "content-type": "application/json" },
      body: new ReadableStream({ start(c) { c.enqueue(Buffer.from("{}")); c.close(); } }), duplex: "half" });
    ok(res.status === 411, `chunked JSON without a length on ${path}: 411`);
  }
  ok((await A1("POST", renew, { json: {} })).status === 200, "a renewal with a length");
  ok((await A1("POST", renew, { body: "" })).status === 200, "a zero-length renewal");
  ok((await A1("POST", renew, { body: "{" })).status === 400, "malformed renewal JSON refused");
  ok((await A1("POST", renew, { json: { pad: "a".repeat(256 * 1024) } })).status === 400, "oversized JSON refused");
  const pack = Buffer.from("a pack's sealed bytes"), idx = Buffer.from("an index file"), snap = Buffer.from("a snapshot file");
  const put = (who, bytes, name = sha(bytes), pid = push_id, extra = {}) => who("PUT", `volumes/${vid}/pushes/${pid}/objects/${name}`, { body: bytes, ...extra });
  ok((await put(A1, pack, sha(Buffer.from("other")))).status === 400, "a PUT whose bytes aren't its name: 400");
  // (a body longer or shorter than its declared length can't be sent by this client at all; the Worker's own count is
  // FixedLengthStream's.  The bound itself: 64 MiB is taken, with a real body)
  {
    const at = Buffer.alloc(64 << 20, 0x41);
    const own = (await (await A1("POST", `volumes/${vid}/pushes`, { json: { base_generation: 0 } })).json()).push_id; // (its own: the commit below names all of its push)
    ok((await put(A1, at, undefined, own)).status === 200, "a PUT of exactly 64 MiB: 200");
    // (one byte more is refused by its declared length, before any of its body: only the headers are sent.  With the body,
    //  the Worker closed the connection while it was still being written, and the answer could be lost: ECONNRESET)
    const r413 = await new Promise((done) => {
      const q = request(`${h.url}/api/cloud/v1/volumes/${vid}/pushes/${push_id}/objects/${"a".repeat(64)}`, {
        method: "PUT", agent: false, headers: { cookie: cA1, origin: h.url, authorization: "Bearer " + tA1, "content-length": String((64 << 20) + 1) } });
      const end = (what) => (clearTimeout(timer), q.destroy(), done(what));
      const timer = setTimeout(() => end("no answer in 20 s"), 20_000);
      q.on("response", (r) => (r.resume(), end(r.statusCode))).on("error", (e) => end(e.message));
      q.flushHeaders();
    });
    ok(r413 === 413, "a PUT of 64 MiB and one byte: 413: " + r413);
  }
  const chunked = await h.fetchAt(h.url, `/api/cloud/v1/volumes/${vid}/pushes/${push_id}/objects/${sha(pack)}`, {
    method: "PUT", headers: { cookie: cA1, origin: h.url, authorization: "Bearer " + tA1 }, body: new ReadableStream({ start(c) { c.enqueue(pack); c.close(); } }), duplex: "half" });
  ok(chunked.status === 411, "a PUT with no length (chunked): 411: " + chunked.status);
  ok((await put(A2, pack)).status === 410, "another device's PUT under this push: 410 (the lease is this device's)");
  ok((await put(A1, pack, "../" + sha(pack))).status !== 200, "a PUT naming a path: refused");
  for (const x of [pack, idx, snap]) ok((await put(A1, x)).status === 200, "a staged object: 200");
  ok((await A1("DELETE", `volumes/${vid}/pushes/${push_id}/objects/${sha(pack)}`)).status === 404, "no delete route");

  // ---- the commit: a stale base is 409 with HEAD; a commit naming what isn't staged fails, HEAD unchanged
  const commit = (who, o) => who("POST", `volumes/${vid}/commit`, { json: { push_id, base_generation: 0, snapshot: sha(snap), index: [sha(idx)], packs: [sha(pack)], locator: null, declared_bytes: 100, on_conflict: "reject", ...o } });
  r = await commit(A1, { base_generation: 3 });
  let j = await r.json();
  ok(r.status === 409 && j.head?.generation === 0, "a stale base: 409, HEAD as it is: " + JSON.stringify(j));
  // (a push opened on another generation than HEAD's: its objects can't be committed under HEAD's number, #22836.
  //  Opened behind HEAD, as when another device commits meanwhile: below, once HEAD has moved)
  {
    const p = (await (await A1("POST", `volumes/${vid}/pushes`, { json: { base_generation: 7 } })).json()).push_id, before = await stored(vid);
    for (const x of [pack, idx, snap]) await put(A1, x, sha(x), p);
    const re = await commit(A1, { push_id: p }), rj = await re.json();
    ok(re.status === 409 && rj.head?.generation === 0 && (await stored(vid)) === before && (await bucket.head(`v/${vid}/snapshots/${sha(snap)}`)) === null, "a push opened on another generation, committed under HEAD's: 409, HEAD unchanged, nothing copied: " + JSON.stringify(rj));
  }
  r = await commit(A1, { snapshot: sha(Buffer.from("never staged")) });
  ok(r.status === 410, "a snapshot not staged (its staging expired): 410: " + r.status);
  ok((await (await A1("GET", `volumes/${vid}/head`)).json()).generation === 0, "…HEAD unchanged");
  ok((await commit(A2, {})).status === 410, "another device committing this device's push: 410");
  r = await commit(A1, { packs: [sha(Buffer.from("a pack never staged"))] });
  ok(r.status === 410, "a pack the commit names that isn't staged or stored (its staging lost): 410: " + r.status);
  for (const [what, o] of [
    ["the snapshot also an index file", { index: [sha(snap)] }],
    ["the snapshot also a pack", { packs: [sha(snap)] }],
    ["an index file also a pack", { packs: [sha(idx)] }],
    ["a snapshot that isn't a string", { snapshot: [sha(snap)] }],
    ["packs missing", { packs: undefined }],
    ["a pack that isn't 64 hex", { packs: ["x"] }],
  ]) {
    r = await commit(A1, o);
    ok(r.status === 400, `${what}: 400: ` + r.status);
  }
  ok((await (await A1("GET", `volumes/${vid}/head`)).json()).generation === 0, "…HEAD unchanged by all of them");

  // ---- a copy's put cancels the stream and fails; the same push can be retried
  {
    let unhandled = 0;
    const rejected = () => unhandled++;
    process.on("unhandledRejection", rejected);
    try {
      await V.testFailCopy();
      const failed = await commit(A1, {});
      ok(failed.status === 503 && (await failed.json()).error?.code === "unavailable", "a failed copy: 503 JSON");
      ok(JSON.parse(await stored(vid)).generation === 0, "a failed copy keeps HEAD");
      ok((await V.testUnhandled()) === 0 && unhandled === 0, "a cancelled copy: no unhandled rejection in the Worker or Node");
    } finally {
      process.off("unhandledRejection", rejected);
    }
  }

  // ---- a commit's checks and copies: a few at a time, and none still running once a failed one is answered
  {
    const v2 = (await (await A1("POST", "volumes", { json: { sealed_meta: "m", config: b64("config"), key_commitment: "kc" } })).json()).vid, S = volume(v2);
    const p = (await (await A1("POST", `volumes/${v2}/pushes`, { json: { base_generation: 0 } })).json()).push_id, many = Array.from({ length: 24 }, (_, i) => Buffer.from("parallel " + i));
    await Promise.all(many.map((x) => A1("PUT", `volumes/${v2}/pushes/${p}/objects/${sha(x)}`, { body: x })));
    const go = () => A1("POST", `volumes/${v2}/commit`, { json: { push_id: p, base_generation: 0, snapshot: sha(many[0]), index: [], packs: many.slice(1).map(sha), locator: null, declared_bytes: 1 } });
    await S.testSlow({ ms: 400 });
    await S.testFailPut({ suffix: sha(many[2]) });
    const failed = await go(), at = await S.testRan();
    ok(failed.status === 503 && at.now === 0 && at.most === 5, "a copy fails among others: 503 once they have ended, five at once at most: " + JSON.stringify([failed.status, at]));
    await S.testSlow({ ms: 0 });
    const fine = await go(), copied = (await bucket.list({ prefix: `v/${v2}/data/` })).objects.length;
    ok(fine.status === 200 && copied === 23, "sent again: committed, every pack in place: " + JSON.stringify([fine.status, copied]));
  }

  // ---- another device's socket hears the commit
  ok((await h.enable(cA1)).status === 200, "(sync on for the account, so its sockets open)");
  const s2 = await h.socket(cA2);
  ok(s2.status === 101, "(the other device's account socket: " + s2.status + ")");
  s2.send({ t: "hello", v: 3, device: "cloud-device-two", name: "two", index_after: 0 });
  await s2.next((m) => m.t === "welcome" || m.t === "error");
  const fresh = await tokenOf(cA1);
  r = await commit((m, p, o) => call(cA1, fresh, m, p, o), {});
  j = await r.json();
  ok(r.status === 200 && j.generation === 1, "the commit: generation 1: " + JSON.stringify(j));
  const note = await s2.next((m) => m.t === "volume_head");
  ok(note?.vid === vid && note.generation === 1 && note.snapshot === sha(snap), "the account's other socket is told: volume_head");
  ok(fresh !== tA1 && note?.device === device && JSON.parse(await stored(vid)).device === device, "a new token for the same session: one device in the notice and HEAD");
  ok((await Bc("GET", `volumes/${vid}/head`)).status === 403, "another account's committed HEAD: 403");
  head = await (await A1("GET", `volumes/${vid}/head`)).json();
  ok(head.generation === 1 && head.snapshot === sha(snap) && JSON.stringify(head.index) === JSON.stringify([sha(idx)]), "HEAD names the snapshot and its index: " + JSON.stringify(head));
  for (const [kind, x] of [["data", pack], ["index", idx], ["snapshots", snap]]) {
    ok((await Bc("GET", `volumes/${vid}/objects/${kind}/${sha(x)}`)).status === 403, `another account's ${kind} read: 403`);
    r = await A1("GET", `volumes/${vid}/objects/${kind}/${sha(x)}`);
    ok(r.status === 200 && Buffer.from(await r.arrayBuffer()).equals(x), `the ${kind} object, canonical now: its bytes`);
  }
  const rangeOf = (range) => A1("GET", `volumes/${vid}/objects/data/${sha(pack)}`, { headers: { range } });
  r = await rangeOf("bytes=2-5");
  ok(r.status === 206 && (await r.text()) === pack.subarray(2, 6).toString() && r.headers.get("content-range") === `bytes 2-5/${pack.length}`, "a range read: 206, those bytes");
  ok((await A1("GET", `volumes/${vid}/objects/data/${sha(pack)}`, { headers: { range: "bytes=0-1,4-5" } })).status === 416, "two ranges: 416");
  for (const range of [`bytes=${pack.length}-`, `bytes=${pack.length + 2}-${pack.length + 3}`, "bytes=-0"]) {
    r = await A1("GET", `volumes/${vid}/objects/data/${sha(pack)}`, { headers: { range } });
    ok(r.status === 416 && r.headers.get("content-range") === `bytes */${pack.length}`, `${range}, outside the object: 416, bytes */size: ` + r.status);
  }
  r = await A1("GET", `volumes/${vid}/objects/data/${sha(pack)}`, { headers: { range: "Bytes=0-1" } });
  ok(r.status === 206 && (await r.text()) === pack.subarray(0, 2).toString(), "the unit's name in any case (Bytes=0-1): 206: " + r.status);
  r = await A1("GET", `volumes/${vid}/objects/data/${sha(pack)}`, { headers: { range: `bytes=${pack.length - 1}-${pack.length + 50}` } });
  ok(r.status === 206 && r.headers.get("content-range") === `bytes ${pack.length - 1}-${pack.length - 1}/${pack.length}`, "an end past the object: clamped to its last byte: 206");
  r = await A1("GET", `volumes/${vid}/objects/data/${sha(pack)}`, { headers: { range: "bytes=-3" } });
  ok(r.status === 206 && (await r.text()) === pack.subarray(-3).toString(), "a suffix range: its last bytes");
  for (const range of ["bytes=0-1,4-5", "bytes=3-2", "bytes=-"]) {
    r = await rangeOf(range);
    ok(r.status === 416 && !r.headers.has("content-range"), `${range}: invalid syntax, 416 without a size`);
  }
  for (const range of [`bytes=${pack.length}-`, "bytes=999-1000", "bytes=-0"]) {
    r = await rangeOf(range);
    ok(r.status === 416 && r.headers.get("content-range") === `bytes */${pack.length}`, `${range}: 416 with size`);
  }
  const last = pack.length - 1;
  for (const range of [`bytes=${last}-`, "bytes=-1"]) {
    r = await rangeOf(range);
    ok(r.status === 206 && r.headers.get("content-range") === `bytes ${last}-${last}/${pack.length}` && (await r.text()) === pack.subarray(last).toString(), `${range}: 206, the last byte`);
  }
  ok((await put(A1, pack)).status === 410, "a PUT under a committed push: 410 (its lease ended with the commit)");

  // ---- the swap itself: a commit held just before it, HEAD moved under it (as a second writer would): 409, HEAD kept
  {
    const p = (await (await A1("POST", `volumes/${vid}/pushes`, { json: { base_generation: 1 } })).json()).push_id;
    const sb = Buffer.from("snapshot held at the swap");
    ok((await put(A1, sb, undefined, p)).status === 200, "(staged)");
    await V.testHold({ name: "swap" });
    const held = commit(A1, { push_id: p, base_generation: 1, snapshot: sha(sb), index: [] });
    await beforeResult(V.testReached(), held);
    const cur = JSON.parse(await stored(vid));
    await bucket.put(`v/${vid}/HEAD`, JSON.stringify({ ...cur, generation: 7 }));
    await V.testOpen({ name: "swap" });
    const rh = await held, jh = await rh.json();
    ok(rh.status === 409 && jh.head?.generation === 7, "HEAD moved between the read and the swap: 409, HEAD as it now is: " + rh.status + " " + JSON.stringify(jh));
    // (put back as it was, for the rows after)
    await bucket.put(`v/${vid}/HEAD`, JSON.stringify(cur));
  }

  // ---- a lease that ends while its commit is held at the swap: 410, HEAD unchanged; a staged object lost between the
  // listing and its check: 410, HEAD unchanged
  {
    const vol = await h.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync");
    const V = vol.get(vol.idFromName("vol:" + vid));
    const bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
    const held = async (gate, during) => {
      const p = (await (await A1("POST", `volumes/${vid}/pushes`, { json: { base_generation: 1 } })).json()).push_id;
      const sb = Buffer.from("snapshot held at " + gate);
      ok((await put(A1, sb, undefined, p)).status === 200, "(staged)");
      await V.testHold({ name: gate });
      const c = commit(A1, { push_id: p, base_generation: 1, snapshot: sha(sb), index: [], packs: [] });
      let waiting = false;
      for (let i = 0; i < 200 && !waiting; i++) waiting = await V.testWaiting({ name: gate });
      await during(p, sb);
      await V.testOpen({ name: gate });
      const r = await c;
      return { waiting, status: r.status, generation: (await (await A1("GET", `volumes/${vid}/head`)).json()).generation };
    };
    let x = await held("swap", (p) => V.testEndLease({ push_id: p }));
    ok(x.waiting && x.status === 410 && x.generation === 1, "the lease ended during the commit: 410, HEAD unchanged: " + JSON.stringify(x));
    x = await held("listed", (p, sb) => bucket.delete(`up/${vid}/${p}/${sha(sb)}`));
    ok(x.waiting && x.status === 410 && x.generation === 1, "a staged object gone after the listing: 410, HEAD unchanged: " + JSON.stringify(x));
  }

  // ---- the race: two pushes on generation 1, committed at once: one moves HEAD, the other is 409
  const pushOf = async () => (await (await A1("POST", `volumes/${vid}/pushes`, { json: { base_generation: 1 } })).json()).push_id;
  const [p1, p2] = [await pushOf(), await pushOf()];
  const s1b = Buffer.from("snapshot one"), s2b = Buffer.from("snapshot two");
  ok((await put(A1, s1b, undefined, p1)).status === 200 && (await put(A1, s2b, undefined, p2)).status === 200, "(two pushes staged)");
  await V.testHold({ name: "swap" });
  const first = commit(A1, { push_id: p1, base_generation: 1, snapshot: sha(s1b), index: [] });
  await beforeResult(V.testReached(), first);
  const second = commit(A1, { push_id: p2, base_generation: 1, snapshot: sha(s2b), index: [] });
  const during = await beforeResult(V.testSecond(), second);
  ok(during.started === 1 && during.swaps === 1, "the second commit arrived but waits behind the held swap");
  await V.testOpen({ name: "swap" });
  const [r1, r2] = await Promise.all([first, second]);
  const conflict = await r2.json();
  ok(r1.status === 200 && r2.status === 409 && conflict.head?.generation === 2 && conflict.head.snapshot === sha(s1b), "the first wins; the second gets 409 with the new HEAD");
  ok((await V.testSwaps()) === 1, "only the winner reached the swap");
  // (and the loser's push, opened at generation 1, isn't taken under HEAD's new number)
  const forward = await commit(A1, { push_id: p2, base_generation: 2, snapshot: sha(s2b), index: [] }), fj = await forward.json();
  ok(forward.status === 409 && fj.head?.generation === 2 && fj.head.snapshot === sha(s1b), "opened at generation 1, committed at 2: 409, with HEAD: " + JSON.stringify(fj));
  head = await (await A1("GET", `volumes/${vid}/head`)).json();
  ok(head.generation === 2 && head.snapshot === sha(s1b), "HEAD at generation 2, the winner's snapshot: " + JSON.stringify(head));
  // ---- two tabs committing large packs at once (~60 MiB each, from one base): both finish, one 200, one 409; the
  // volume's object still answers after (commits run one at a time, each pack streamed, never held whole)
  {
    const g = (await (await A1("GET", `volumes/${vid}/head`)).json()).generation;
    const big = (fill) => Buffer.alloc(60 << 20, fill);
    const tabs = [];
    for (const [who, fill] of [[A1, 0x61], [A1, 0x62]]) {
      const p = (await (await who("POST", `volumes/${vid}/pushes`, { json: { base_generation: g } })).json()).push_id;
      const pack = big(fill), sn = Buffer.from("snapshot over a big pack " + String.fromCharCode(fill));
      ok((await put(who, pack, undefined, p)).status === 200 && (await put(who, sn, undefined, p)).status === 200, "(a 60 MiB pack staged)");
      tabs.push({ who, p, sn, pack: sha(pack) });
    }
    const rs = await Promise.all(tabs.map((t) => commit(t.who, { push_id: t.p, base_generation: g, snapshot: sha(t.sn), index: [], packs: [t.pack] })));
    const sts = rs.map((r) => r.status).sort();
    ok(sts[0] === 200 && sts[1] === 409, "two concurrent commits with 60 MiB packs: one 200, one 409: " + sts);
    const after = await A1("GET", `volumes/${vid}/head`);
    ok(after.status === 200 && (await after.json()).generation === g + 1, "…and the volume still answers, HEAD one generation on");
  }

  // ---- the account's own volume (My files): none at first; claimed once, by the first claim, which stays; only a
  // volume of the account's own; each account its own; the token required, as on every route
  {
    // (each claim says which account it is for, as the page does)
    const hash = (id) => sha("sagebrush-account\n" + id), forA = { "x-sagebrush-account": hash(A) }, forB = { "x-sagebrush-account": hash(B) };
    const mk = async (c) => (await (await c("POST", "volumes", { json: { sealed_meta: "own", config: b64("own config"), key_commitment: "kc" } })).json()).vid;
    const own = async (c) => { const r = await c("GET", "own"); return { status: r.status, ...(await r.json()) }; };
    ok(JSON.stringify(await own(A1)) === JSON.stringify({ status: 200, vid: null, account: hash(A) }), "own: none at first (200, vid null), and whose it is");
    ok((await call(cA1, null, "GET", "own")).status === 401 && (await call(cA1, null, "POST", "own", { json: { vid: "a".repeat(26) } })).status === 401, "own: the token required (401 without)");
    const [v1, v2, vB] = [await mk(A1), await mk(A2), await mk(Bc)];
    // (a page left open for one account while the session is another's: refused on every route, and nothing is made or
    //  claimed; a claim that doesn't say its account is refused too)
    const stale = [
      await Bc("GET", "own", { headers: forA }),
      await Bc("POST", "own", { headers: forA, json: { vid: vB } }),
      await Bc("POST", "volumes", { headers: forA, json: { sealed_meta: "own", config: b64("own config"), key_commitment: "kc" } }),
      await Bc("GET", `volumes/${vB}/head`, { headers: forA }),
      await Bc("POST", `volumes/${vB}/pushes`, { headers: forA, json: { base_generation: 0 } }),
    ];
    const said = await Promise.all(stale.map(async (r) => [r.status, (await r.json()).error?.code]));
    ok(said.every(([st, code]) => st === 403 && code === "account"), "own: a request for another account than the session's: refused on every route (403): " + JSON.stringify(said));
    const unsaid = await Bc("POST", "own", { json: { vid: vB } });
    ok(unsaid.status === 400 && (await own(Bc)).vid === null, "own: a claim that doesn't say its account: 400, nothing claimed");
    ok((await Bc("GET", `volumes/${vB}/head`, { headers: forB })).status === 200, "own: a request for the session's own account: served");
    // (two of the account's sessions claim at once: one wins, both are told the winner)
    const [r1, r2] = await Promise.all([A1("POST", "own", { headers: forA, json: { vid: v1 } }), A2("POST", "own", { headers: forA, json: { vid: v2 } })]);
    const [j1, j2] = [await r1.json(), await r2.json()];
    ok(r1.status === 200 && r2.status === 200 && j1.vid === j2.vid && [v1, v2].includes(j1.vid), "own: two sessions claiming at once agree on one, the first claim's: " + JSON.stringify({ j1, j2 }));
    const won = j1.vid;
    ok((await own(A2)).vid === won && (await own(A1)).vid === won, "own: then read as that volume from every session of the account");
    const again = await A1("POST", "own", { headers: forA, json: { vid: won === v1 ? v2 : v1 } });
    ok(again.status === 200 && (await again.json()).vid === won, "own: a later claim of another volume leaves it as it was");
    ok((await A1("POST", "own", { headers: forA, json: { vid: vB } })).status === 403 && (await own(A1)).vid === won, "own: another account's volume can't be claimed (403), and nothing changes");
    ok((await A1("POST", "own", { headers: forA, json: { vid: "z".repeat(26) } })).status === 404, "own: a volume that doesn't exist can't be claimed (404)");
    ok((await A1("POST", "own", { headers: forA, json: { vid: "not a vid" } })).status === 400, "own: not a volume id: 400");
    ok((await own(Bc)).vid === null, "own: another account has its own (none yet), never this one's");
    const rb = await Bc("POST", "own", { headers: forB, json: { vid: vB } });
    ok(rb.status === 200 && (await rb.json()).vid === vB && (await own(A1)).vid === won, "own: that account claims its own; this one's unchanged");
    ok((await A1("DELETE", "own")).status === 405, "own: no route moves or drops it (DELETE 405)");
    const cross = await call(cA1, tA1, "GET", "own", { headers: { origin: "https://elsewhere.example" } });
    ok(cross.status === 403, "own: from another origin: 403");
  }
} finally {
  await h.stop();
}

console.log(failures ? `${failures} FAILED` : `${count}/${count} passed`);
process.exit(failures ? 1 : 0);
