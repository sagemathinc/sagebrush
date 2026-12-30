// ci: web-sync.4 order=50 runner=bun
// uploadCollection (web/share-client/upload.ts): the batch is sent before the next file is read
// whenever that file would take it over the limit, or its size isn't known, so at most
// max(batchBytes, the largest file) is held (#172 r2's review: the hardening review's LIMIT-SHAREB-1, the correctness review's
// observation).  A fake share API records the order of reads and requests, and the bytes held.
//   bun web/share-client/test-upload.mjs
import { uploadCollection, AttemptError, signInUrl } from "./upload.ts";

let checks = 0;
const fails = [];
const ok = (cond, what) => {
  checks++;
  if (!cond) {
    fails.push(what);
    console.log("FAIL " + what);
  }
};
globalThis.location = { href: "https://sagebrush.test/" };
let events = [], live = new Set(), peak = 0, answer = null, failing = null, oldServer = false, versionGone = false, record = 404;
const track = () => (peak = Math.max(peak, [...live].reduce((n, d) => n + d.length, 0)));
globalThis.fetch = async (url, init = {}) => {
  const u = String(url), body = init.body;
  const json = (v) => new Response(JSON.stringify(v), { status: 200, headers: { "content-type": "application/json" } });
  // (a new share: one request, with its files and attempt, makes it; a title alone, an older page's empty collection)
  if ((u.endsWith("/api/share/first-upload") || u.endsWith("/api/share/collections")) && init.method === "POST") {
    const b = JSON.parse(body);
    if (oldServer && u.endsWith("/api/share/first-upload")) return new Response('{"error":"not found"}', { status: 404 });
    events.push(u.endsWith("/api/share/first-upload") ? `new ${b.files.length} ${b.attempt}` : "create");
    if (answer) return answer(b);
    return json({ collection: "c1", version: "v", url: "/s/c1", frozen: "/s/c1@v" });
  }
  if (u.endsWith("/api/share/check")) {
    if (failing === "check") return new Response("{}", { status: 503 });
    const b = JSON.parse(body);
    events.push(`check ${b.blobs.length}`);
    return json({ missing: b.blobs.map((x) => x.sha256) });
  }
  if (u.includes("/api/share/blob/")) {
    if (failing === "put") return new Response("{}", { status: 503 });
    events.push(`put ${body.length}`);
    return new Response("{}", { status: 200 });
  }
  if (u.includes("/versions")) {
    events.push("version");
    if (versionGone) return new Response('{"error":"no such collection"}', { status: 404 });
    return json({ version: "v", url: "/s/c1", frozen: "/s/c1@v" });
  }
  // (a share's public record: what the page reads to tell a deleted share from any other 404)
  if (u.includes("/api/share/c/") && (init.method ?? "GET") === "GET") {
    events.push("record " + decodeURIComponent(u.slice(u.indexOf("/api/share/c/") + "/api/share/c/".length)));
    // (what the site has of it: one answer, or one for each time it's asked, the last from then on)
    const now = Array.isArray(record) ? (record.length > 1 ? record.shift() : record[0]) : record;
    if (now === "none") throw new TypeError("Failed to fetch");
    return typeof now === "string" ? json({ id: "c9", kind: now }) : new Response("{}", { status: now });
  }
  throw new Error("unexpected " + u);
};
// lazy files that say when they're read, and stay "held" until the batch that holds them is sent
const lazy = (name, n, { listed = true } = {}) => ({
  path: name,
  size: listed ? n : undefined,
  read: async () => {
    const d = new Uint8Array(n).fill(name.charCodeAt(0));
    events.push(`read ${name}`);
    live.add(d);
    track();
    return d;
  },
});
// (a sent batch's bytes are dropped: a PUT forgets the bodies it sent)
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const r = await realFetch(url, init);
  if (String(url).includes("/api/share/blob/")) for (const d of live) if (d === init.body || (d.length === init.body.length && d[0] === init.body[0])) live.delete(d);
  return r;
};
const ATT = "0123456789abcdef0123456789abcdef";
const run = async (files, limit) => {
  events = [];
  live = new Set();
  peak = 0;
  await uploadCollection({ id: null, attempt: ATT, title: "t", files }, () => {}, { batchBytes: limit });
  return { events: events.filter((e) => !e.startsWith("new ")), peak };
};

{
  const r = await run([lazy("a", 8), lazy("b", 8)], 10);
  ok(JSON.stringify(r.events) === JSON.stringify(["read a", "check 1", "put 8", "read b", "check 1", "put 8"]), `astra3's case, limit 10 and two 8-byte files: a is sent before b is read (${JSON.stringify(r.events)})`);
  ok(r.peak === 8, `...so at most 8 bytes are held, not 16 (peak ${r.peak})`);
}
{
  const r = await run([lazy("a", 63), lazy("b", 63)], 64);
  ok(r.peak === 63, `daybreak3's case, a 63-byte batch then a 63-byte file at a limit of 64: peak ${r.peak}, max(64, 63)`);
}
{
  const r = await run([lazy("a", 4), lazy("b", 4), lazy("c", 4)], 10);
  ok(JSON.stringify(r.events) === JSON.stringify(["read a", "read b", "check 2", "put 4", "put 4", "read c", "check 1", "put 4"]), `files that fit are still batched together (${JSON.stringify(r.events)})`);
  ok(r.peak <= 10, `...within the limit (peak ${r.peak})`);
}
{
  const r = await run([lazy("a", 6), lazy("b", 6, { listed: false })], 100);
  ok(JSON.stringify(r.events.slice(0, 3)) === JSON.stringify(["read a", "check 1", "put 6"]) && r.peak === 6, `a file of unknown size: the batch is sent before it is read (${JSON.stringify(r.events)}, peak ${r.peak})`);
}
{
  const r = await run([lazy("a", 30), lazy("b", 50)], 10);
  ok(r.peak === 50, `a file larger than the batch: held alone (peak ${r.peak} = the largest file)`);
}

// ---- a new share is made by the upload's last request, never before (plan-upload-leak r3 §3c)
{
  events = [];
  const r = await uploadCollection({ id: null, attempt: ATT, title: "t", files: [lazy("a", 4), lazy("b", 4)] });
  const made = events.filter((e) => e.startsWith("new ") || e === "create");
  ok(made.length === 1 && made[0] === `new 2 ${ATT}` && events.at(-1) === made[0] && !events.includes("version") && r.id === "c1" && r.version === "v", `U1 a new share: the only request to /api/share/collections is the last, with the files and the attempt (${JSON.stringify(events)})`);
}
{
  const outcomes = [];
  for (const why of ["read", "put", "check"]) {
    events = [];
    failing = why === "read" ? null : why;
    const files = [lazy("a", 4), why === "read" ? { path: "gone", size: 4, read: async () => { throw new Error("gone changed"); } } : lazy("b", 4)];
    const e = await uploadCollection({ id: null, attempt: ATT, title: "t", files }).then(() => null, (x) => x);
    outcomes.push(`${why}:${!!e && !events.some((x) => x.startsWith("new ") || x === "create")}`);
  }
  failing = null;
  ok(outcomes.every((o) => o.endsWith(":true")), `U2 a file that can't be read, a blob PUT or a check that fails: the upload fails, and nothing is sent to /api/share/collections (${outcomes.join(", ")})`);
}
{
  events = []; record = "public";
  await uploadCollection({ id: "c9", title: "t", files: [lazy("a", 4)] });
  record = 404;
  ok(events[0] === "record c9" && events.at(-1) === "version" && !events.some((x) => x.startsWith("new ") || x === "create"), `U3 a new version of a share: as before, only .../versions, once the site has said that it's a public one (${JSON.stringify(events)})`);
  const e = await uploadCollection({ id: null, title: "t", files: [lazy("a", 4)] }).then(() => null, (x) => x);
  ok(e instanceof Error && /attempt/.test(e.message), "U3 ...and a new share without its attempt is refused before anything is sent");
}
{
  const json = (v, status) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
  answer = () => json({ error: "attempt_used", collection: "c7", version: "v7", url: "/s/c7", frozen: "/s/c7@v7" }, 409);
  const used = await uploadCollection({ id: null, attempt: ATT, title: "t", files: [lazy("a", 4)] }).then(() => null, (x) => x);
  answer = () => json({ error: "attempt_retired" }, 410);
  const gone = await uploadCollection({ id: null, attempt: ATT, title: "t", files: [lazy("a", 4)] }).then(() => null, (x) => x);
  answer = null;
  ok(used instanceof AttemptError && used.kind === "used" && used.share?.id === "c7" && used.share.url === "https://sagebrush.test/s/c7" && gone instanceof AttemptError && gone.kind === "retired", "U4 409 attempt_used and 410 attempt_retired: typed errors (the earlier share named), never a result");
}
{
  // the connection broke in the middle of the last answer: its 200 came, its text didn't
  const cut = [];
  for (const text of ["", '{"collection":"c7","ver', "{}", '{"collection":"c7","version":"v7","url":"/s/c7"}']) {
    answer = () => new Response(text, { status: 200, headers: { "content-type": "application/json" } });
    let sending = false;
    const e = await uploadCollection({ id: null, attempt: ATT, title: "t", files: [lazy("a", 4)] }, () => {}, { sending: () => { sending = true; } }).then(() => null, (x) => x);
    cut.push(sending && e instanceof Error && !(e instanceof AttemptError) && e.status === undefined && /broke off/.test(e.message));
  }
  answer = null;
  ok(cut.every(Boolean), `U4 a 200 whose text is cut, or without an address: an error, never a result (${JSON.stringify(cut)})`);
}
{
  // U5 (the hardening review's S2): this page against a server from before this change (a Worker rolled back), which has
  // no first-upload route (404) and whose /api/share/collections would make an empty collection: the upload
  // fails, and nothing is ever sent to that older path
  events = [];
  oldServer = true;
  const e = await uploadCollection({ id: null, attempt: ATT, title: "t", files: [lazy("a", 4)] }).then(() => null, (x) => x);
  oldServer = false;
  ok(e instanceof Error && /not found/.test(e.message) && !events.includes("create"), `U5 against a rolled-back server: the upload fails (${e?.message}), and no empty collection is asked for (${JSON.stringify(events)})`);
}
{
  // U6 (the correctness review's L1): beforeCommit runs before the first-upload request, and its refusal sends nothing
  events = [];
  let called = 0;
  const e = await uploadCollection({ id: null, attempt: ATT, title: "t", files: [lazy("a", 4)] }, () => {}, { beforeCommit: () => { called++; throw new Error("the notebook's share changed"); } }).then(() => null, (x) => x);
  ok(called === 1 && e?.message === "the notebook's share changed" && !events.some((x) => x.startsWith("new ")), `U6 beforeCommit refuses: no first-upload request (${JSON.stringify(events)})`);
}

// A new version refused with 404 is the share deleted (`gone`) only if the share's own public record answers 404 too:
// the same 404 answers a share that is another account's (a sign-in changed), and a record that couldn't be read (a
// 503, or no answer) is never taken for a deletion (the 404/503 rows of web/share/test-share-gone.mjs, moved here)
{
  versionGone = true;
  const attempt = async (rec) => {
    record = rec; events = [];
    const e = await uploadCollection({ id: "c9", title: "t", files: [lazy("a", 4)] }).then(() => null, (x) => x);
    return { e, asked: events.filter((x) => x.startsWith("record ")) };
  };
  // (deleted before it began: not a file is read; and meanwhile, after they were sent)
  const at = await attempt(404);
  ok(at.e instanceof AttemptError && at.e.kind === "gone" && events.length === 1, `G0 a share deleted before: gone, and nothing is read or sent (${JSON.stringify(events)})`);
  for (const [rec, what] of [["private", "it's private"], ["other", "it names another kind"], [503, "it answers 503"], ["none", "no answer"]]) {
    const r = await attempt(rec);
    ok(r.e instanceof Error && !(r.e instanceof AttemptError) && r.e.plain && events.length === 1 && (r.e.code === "other_kind") === (rec === "private"), `G0 a new version that would be public, the site asked what the link is, ${what}: nothing is read or sent (${JSON.stringify(events)})`);
  }
  events = [];
  await uploadCollection({ id: "c9", kind: "private", title: "", files: [lazy("a", 4)] }).catch(() => {});
  ok(events[0] === "read a", "G0 ...and a private one's, which is sealed, isn't asked about");
  const deleted = await attempt(["public", 404]);
  ok(deleted.e instanceof AttemptError && deleted.e.kind === "gone" && JSON.stringify(deleted.asked) === JSON.stringify(["record c9", "record c9"]), "G1 a new version refused 404, the share's own record 404 too: gone (its record read by id)");
  for (const [rec, what] of [["public", "another account's share (its record is there)"], [503, "the record answering 503"], ["none", "the record not answering"]]) {
    const r = await attempt(["public", rec]);
    ok(!(r.e instanceof AttemptError) && r.e?.status === 404 && r.asked.length === 2, `G2 a new version refused 404, ${what}: a plain error (status 404), never gone`);
  }
  versionGone = false; record = 404; failing = null;
}

// Sign in's return never carries a quick link's cells (they'd reach the server, and its sign-in cookie): the fragment
// that holds them is dropped, wherever the link was made (z= deflated, c= plain, after a mode); another fragment stays
{
  const ret = (u) => decodeURIComponent(u.slice("/auth/login?return=".length));
  ok(ret(signInUrl("/?share#z=abc-_123")) === "/?share", "Sign in: a quick link's z= cells are dropped from the return");
  ok(ret(signInUrl("/nb/x/?a=1#m=sage&c=eyJ4")) === "/nb/x/?a=1", "Sign in: a quick link's c= cells, after its mode, are dropped");
  ok(ret(signInUrl("/agents/?a=1#outside=docs&code=ABC")) === "/agents/?a=1" && ret(signInUrl("/agents/#x=1&code=ABC")) === "/agents/", "Sign in: an agent outside's link is dropped, whole");
  ok(ret(signInUrl("/s/abcdefghijkl#k=abc-_123")) === "/s/abcdefghijkl", "Sign in: a private link's key is dropped");
  ok(ret(signInUrl("/x/#host=b&pair=CD34")) === "/x/" && ret(signInUrl("/agents/?a=1#anything")) === "/agents/?a=1", "Sign in: a host's pairing link is dropped, and any fragment of the Agents page");
  ok(ret(signInUrl("/agents#aside")) === "/agents" && ret(signInUrl("/agents?a=1#aside")) === "/agents?a=1" && ret(signInUrl("/agents-guide#intro")) === "/agents-guide#intro", "Sign in: the Agents page without a trailing slash also drops its fragment, a different page keeps it");
  ok(["/agents/fleet/#submit", "/agents/connect/#chat"].every((p) => ret(signInUrl(p)) === p) && ret(signInUrl("/agents/index.html#aside")) === "/agents/index.html", "Sign in: a page under the Agents page (Fleet, Connect) keeps its place");
  ok(ret(signInUrl("/docs/storage#leaves")) === "/docs/storage#leaves", "Sign in: another fragment (a docs anchor) stays");
  ok(ret(signInUrl("/board/?doc=a.json")) === "/board/?doc=a.json", "Sign in: a return with no fragment is unchanged");
}
console.log(`${checks - fails.length}/${checks} passed`);
process.exit(fails.length ? 1 : 0);
