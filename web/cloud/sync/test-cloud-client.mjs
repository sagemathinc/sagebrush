// ci: web-sync.10 order=46
// The browser's client of /api/cloud/v1 (web/workspace/cloud-client.ts) against the real route in Miniflare: its token
// (fetched once, shared by concurrent calls, fetched again before it lapses and after a 401), a volume made, a push
// staged and committed, reads (whole and ranged), and the route's refusals as CloudError (a stale commit's 409 carrying
// HEAD; another account's 403; bad names refused before any request).
//
//   node web/cloud/sync/test-cloud-client.mjs
import { createHash } from "node:crypto";
import { buildEntry, startCloud } from "./test-harness.mjs";

// (the client as a page gets it: bundled by bun, as the harness bundles the Worker)
const { CloudClient, CloudError } = await import("data:text/javascript," + encodeURIComponent(buildEntry("../../workspace/cloud-client.ts")));

const A = "c1c1c1c1-0003-4c1c-8c1c-c1c1c1c1c103", B = "c1c1c1c1-0004-4c1c-8c1c-c1c1c1c1c104";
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
const refused = async (p) => {
  try {
    await p;
    return null;
  } catch (e) {
    return e;
  }
};

const h = await startCloud({ accounts: [A, B], cloud: true });
try {
  // (a browser's fetch, as this page's: its cookie, its origin, a body's length; and a count of what went)
  const browser = (cookie) => {
    const sent = [];
    const f = (u, init = {}) => {
      const path = u.slice(h.url.length);
      sent.push(`${init.method ?? "GET"} ${path}`);
      const headers = { ...(init.headers ?? {}), cookie, origin: h.url };
      if (init.body !== undefined) headers["content-length"] = String(Buffer.byteLength(init.body));
      return h.fetchAt(h.url, path, { ...init, headers });
    };
    return { f, sent, cookie, tokens: () => sent.filter((s) => s.endsWith("/token")).length };
  };
  let clock = Date.now();
  const bA = browser(await h.signIn(A)), bB = browser(await h.signIn(B));
  const a = new CloudClient(h.url, { fetch: bA.f, now: () => clock }), b = new CloudClient(h.url, { fetch: bB.f });

  // ---- the token: one load, shared by calls that start together
  const { vid, generation } = await a.createVolume({ sealed_meta: "sealed", config: b64("restic-config"), key_commitment: "kc" });
  ok(/^[a-z2-7]{26}$/.test(vid) && generation === 0, "a volume made: " + vid + " " + generation);
  ok(bA.tokens() === 1, "(one token so far)");
  // (a second page of the same session, its first three calls at once)
  const bA2 = browser(bA.cookie), a2 = new CloudClient(h.url, { fetch: bA2.f });
  const heads = await Promise.all([a2.head(vid), a2.head(vid), a2.head(vid)]);
  ok(heads.every((x) => x.generation === 0 && x.snapshot === null), "HEAD at generation 0, three times at once");
  ok(bA2.tokens() === 1, "one token for all of them: " + bA2.tokens());

  // ---- a push: staged, committed
  const pack = Buffer.from("a pack's sealed bytes"), idx = Buffer.from("an index file"), snap = Buffer.from("a snapshot file");
  const { push_id, lease_ms } = await a.push(vid, 0);
  ok(/^[a-z2-7]{26}$/.test(push_id) && lease_ms > 0, "a push: " + push_id);
  for (const x of [pack, idx, snap]) await a.putObject(vid, push_id, sha(x), new Uint8Array(x));
  ok((await a.renew(vid, push_id)).lease_ms > 0, "its lease renewed");
  const e400 = await refused(a.putObject(vid, push_id, sha(Buffer.from("other")), new Uint8Array(pack)));
  ok(e400 instanceof CloudError && e400.status === 400, "an object whose bytes aren't its name: CloudError 400: " + e400?.status);
  const c = await a.commit(vid, { push_id, base_generation: 0, snapshot: sha(snap), index: [sha(idx)], packs: [sha(pack)], locator: null, declared_bytes: 100, on_conflict: "reject" });
  ok(c.generation === 1, "the commit: generation 1: " + JSON.stringify(c));
  const head = await a.head(vid);
  ok(head.generation === 1 && head.snapshot === sha(snap) && head.index[0] === sha(idx), "HEAD names the snapshot: " + JSON.stringify(head));

  // ---- reads
  ok(Buffer.from(await a.read(vid, "config")).toString() === "restic-config", "the config read back");
  ok(Buffer.from(await a.read(vid, "data", sha(pack))).equals(pack), "a data object read back");
  ok(Buffer.from(await a.read(vid, "data", sha(pack), [2, 5])).equals(pack.subarray(2, 6)), "a range of it: those bytes");
  for (const [what, status, sent, want] of [["the whole object", 200, "0123456789", "2345"], ["a whole object that ends in it", 200, "0123", "23"], ["another part than asked for", 206, "0123456789", "0123456789"]]) {
    const odd = new CloudClient(h.url, { fetch: async (u, init) => init?.headers?.range ? new Response(sent, { status }) : bA.f(u, init) });
    ok(Buffer.from(await odd.read(vid, "data", sha(pack), [2, 5])).toString() === want, `…${what}, answered ${status}: ${want}`);
  }
  const e404 = await refused(a.read(vid, "snapshots", sha(Buffer.from("never"))));
  ok(e404 instanceof CloudError && e404.status === 404, "an object not there: CloudError 404: " + e404?.status);

  // ---- a stale commit: 409, and the error carries HEAD as it is
  const p2 = (await a.push(vid, 1)).push_id;
  const s2 = Buffer.from("a second snapshot");
  await a.putObject(vid, p2, sha(s2), new Uint8Array(s2));
  const e409 = await refused(a.commit(vid, { push_id: p2, base_generation: 0, snapshot: sha(s2), index: [], packs: [], declared_bytes: 1, on_conflict: "reject" }));
  ok(e409 instanceof CloudError && e409.status === 409 && e409.head?.generation === 1 && e409.head?.snapshot === sha(snap),
    "a stale base: CloudError 409 with HEAD: " + e409?.status + " " + JSON.stringify(e409?.head));
  ok(JSON.stringify(Object.keys(e409?.head ?? {}).sort()) === JSON.stringify(["generation", "snapshot"]), "…its head: the generation and snapshot only (ConflictHead): " + JSON.stringify(e409?.head));

  // ---- the commit names every pack it adds: two named, one staged and none stored: 410, HEAD unchanged
  {
    const p3 = (await a.push(vid, 1)).push_id;
    const s3 = Buffer.from("a third snapshot"), staged = Buffer.from("a staged pack"), missing = Buffer.from("a pack never staged");
    for (const x of [s3, staged]) await a.putObject(vid, p3, sha(x), new Uint8Array(x));
    const e410 = await refused(a.commit(vid, { push_id: p3, base_generation: 1, snapshot: sha(s3), index: [], packs: [sha(staged), sha(missing)], declared_bytes: 1, on_conflict: "reject" }));
    ok(e410 instanceof CloudError && e410.status === 410 && (await a.head(vid)).generation === 1, "a commit naming a pack never staged: CloudError 410, HEAD unchanged: " + e410?.status);
  }

  // ---- another account: 403, nothing of the volume
  const e403 = await refused(b.head(vid));
  ok(e403 instanceof CloudError && e403.status === 403 && e403.head === undefined, "another account's HEAD read: CloudError 403: " + e403?.status);
  ok((await refused(b.read(vid, "config")))?.status === 403, "another account's read: 403");

  // ---- the token again: before it lapses (a fake clock), and after a 401 (one retry, with a fresh one)
  const before = bA.tokens();
  await a.head(vid);
  ok(bA.tokens() === before, "a live token reused");
  clock = a.token.expires - 30_000;
  await a.head(vid);
  ok(bA.tokens() === before + 1, "a token near its end fetched again: " + (bA.tokens() - before));
  // (the clock well inside the new token's life, so the next fresh one is the 401's)
  clock = a.token.expires - 5 * 60_000;
  a.token.value = a.token.value.replace(/.$/, (ch) => (ch === "0" ? "1" : "0"));
  const n = bA.sent.length;
  ok((await a.head(vid)).generation === 1 && bA.tokens() === before + 2, "a refused token: one fresh one, the call answered");
  ok(bA.sent.length === n + 3, "…in three requests (the refused call, the token, the call again): " + (bA.sent.length - n));
  // (two calls sent with the same token, both refused; the second refusal arrives after the first call's fresh token is in:
  // it uses that one, no second load)
  {
    const bA3 = browser(bA.cookie);
    // (the next two HEAD requests are refused; the second refusal is held until released)
    let refuse = 0, refusals = 0, release = null;
    const late = new Promise((r) => (release = r));
    const g = async (u, i) => {
      if (refuse > 0 && u.endsWith("/head")) {
        refuse--;
        if (++refusals === 2) await late;
        return new Response("{}", { status: 401 });
      }
      return bA3.f(u, i);
    };
    const a3 = new CloudClient(h.url, { fetch: g });
    await a3.head(vid);
    const t0 = bA3.tokens(), h0 = bA3.sent.filter((x) => x.endsWith("/head")).length;
    refuse = 2;
    const first = a3.head(vid), second = a3.head(vid);
    const one = await first;
    release();
    const two = await second;
    ok(one.generation === 1 && two.generation === 1 && bA3.tokens() === t0 + 1, "two calls refused with the same token, the second refusal late: one fresh token, both answered: " + (bA3.tokens() - t0));
    ok(bA3.sent.filter((x) => x.endsWith("/head")).length === h0 + 2, "…each sent once more (the refusals weren't counted as sent)");
  }
  const always401 = new CloudClient(h.url, { fetch: async (u, i) => (u.endsWith("/token") ? bA.f(u, i) : new Response("{}", { status: 401 })) });
  ok((await refused(always401.head(vid)))?.status === 401, "a 401 after the fresh token: CloudError 401, no loop");

  // (an error whose body isn't the route's: a proxy's page, or JSON that is no object: its status alone, #13440)
  for (const body of ["<html>down</html>", "null", '"down"', "[]", "7", ""]) {
    const down = new CloudClient(h.url, { fetch: async (u, i) => (u.endsWith("/token") ? bA.f(u, i) : new Response(body, { status: 503 })) });
    const e = await refused(down.head(vid));
    ok(e instanceof CloudError && e.status === 503 && e.code === "http" && e.message === "HTTP 503", "a 503 with the body " + (body || "(none)") + ": CloudError 503: " + e);
  }

  // ---- refused before any request: a bad volume id, object name, range
  const m = bA.sent.length;
  ok((await refused(a.head("../x")))?.code === "invalid", "a bad volume id: refused");
  ok((await refused(a.putObject(vid, p2, "nothex", new Uint8Array(1))))?.code === "invalid", "a bad object name: refused");
  ok((await refused(a.read(vid, "data", "../" + sha(pack))))?.code === "invalid", "a bad object id: refused");
  ok((await refused(a.read(vid, "data", sha(pack), [5, 2])))?.code === "invalid", "a backwards range: refused");
  const commitOf = (o) => ({ push_id: p2, base_generation: 1, snapshot: sha(s2), index: [], packs: [], declared_bytes: 1, ...o });
  ok((await refused(a.commit(vid, commitOf({ packs: ["bad"] }))))?.code === "invalid", "a commit naming a bad pack: refused");
  ok((await refused(a.commit(vid, commitOf({ snapshot: "bad" }))))?.code === "invalid", "a commit naming a bad snapshot: refused");
  ok((await refused(a.commit(vid, commitOf({ index: ["bad"] }))))?.code === "invalid", "a commit naming a bad index: refused");
  ok(bA.sent.length === m, "…none of them sent: " + (bA.sent.length - m));
} finally {
  await h.stop();
}
console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
