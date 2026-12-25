// ci: web-runner order=495 runner=bun
// A mounted cloud volume gone from the server (404/410: deleted elsewhere, or swept), in the page's lazy chunk
// (web/workspace/cloud-boot.ts: recreate and push again, never "empty, so delete local"). Taken as gone only when the
// volume's own config, asked for directly, says so; then its sync stopped, everything kept, the person asked once,
// told how many files go up and that notebooks and boards stay here; yes: a new volume (its own passphrase) and the
// very folder asked about renamed to the new one's before its first sync, the address changed only once it's mounted;
// no, or the passphrase cancelled: nothing changed. The same for one already gone when the page is reopened on it, asked
// before its passphrase, and only when this browser has its folder. No browser.
//   bun web/cloud-volume/test-recreate.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = mkdtempSync(join(tmpdir(), "sb-cloud-recreate-"));
const file = join(out, "sagebrush-cloud.mjs");
writeFileSync(file, execFileSync("bun", ["build", join(here, "../workspace/cloud-boot.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8" }));
const { bootCloud, recreateQuestion, volumeGone, CloudError, CloudClient } = await import(file);
rmSync(out, { recursive: true, force: true });
// (the pull timer: never due during this test's checks unless a check makes the page visible; and the address bar)
globalThis.document = { visibilityState: "hidden" };
const addresses = [];
globalThis.location = { href: "http://page/?cloud=x" };
globalThis.history = { state: null, replaceState: (_s, _t, u) => addresses.push(String(u)) };

let failures = 0, checks = 0;
const ok = (c, msg, detail) => { checks++; if (!c) { failures++; console.log("FAIL " + msg + (detail !== undefined ? "  " + JSON.stringify(detail) : "")); } };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const OLD = "a".repeat(26), NEW = "b".repeat(26);

// (a sync as VolumeSync shows itself: its state's listeners, stop, sync)
function fakeSync() {
  const subs = new Set();
  let last = { state: "idle", generation: 1, conflicts: [] };
  const s = { stopped: false, syncs: 0, onState(f) { subs.add(f); f(last); return () => subs.delete(f); }, stop() { s.stopped = true; }, sync() { s.syncs++; return Promise.resolve(last); }, tell(x) { last = x; for (const f of [...subs]) f(x); } };
  return s;
}
// (the workspace: folders by path with their identity; what's inside /Cloud/<OLD>; rename refuses a taken path or a
//  folder that isn't the one expected, as the workspace's own move does, holding its lock; every call recorded)
function fakeWs(inside = [{ path: `/Cloud/${OLD}/mine.txt`, kind: "file", size: 5 }]) {
  const calls = [], folders = new Map([[`/Cloud/${OLD}`, { fid: "fid-old", created: 1 }]]);
  const entry = (p) => ({ path: p, kind: "folder", fid: folders.get(p).fid, created: folders.get(p).created, ref: null });
  return {
    calls, folders,
    identity: { workspace: "w", generation: 1 },
    mkdir: async (p) => { calls.push(["mkdir", p]); if (!folders.has(p)) folders.set(p, { fid: "fid:" + p, created: 2 }); return entry(p); },
    stat: async (p) => (folders.has(p) ? entry(p) : undefined),
    list: async (p) => (p === `/Cloud/${OLD}` ? inside : []),
    rename: async (a, b, opts) => {
      calls.push(["rename", a, b, opts?.expect?.fid]);
      if (folders.has(b)) throw Object.assign(new Error(`${b} is there already`), { code: "exists" });
      const f = folders.get(a);
      if (!f || (opts?.expect && opts.expect.fid !== f.fid)) throw Object.assign(new Error(`${a} was moved or replaced meanwhile`), { code: "conflict" });
      folders.delete(a); folders.set(b, f);
      return entry(b);
    },
    watch: () => () => {},
  };
}
// (the mount: the first, the gone volume; "new", a new one: as mountCloud, the address set as soon as it's made, then
//  its files asked for)
function fakeMount(o = {}) {
  const mounts = [];
  const mount = async (param, host) => {
    mounts.push(param);
    if (param !== "new" && o.openFails) throw o.openFails;
    const follow = (sync) => { if (host.onState) sync.onState(host.onState); return sync; };
    if (param !== "new") return { vid: param, sync: (o.first = follow(fakeSync())) };
    if (o.cancel) return null;
    host.setVolumeInUrl?.(NEW);
    const files = await host.files(NEW);
    o.files = files;
    const sync = follow(fakeSync());
    if (!o.second) o.second = sync;
    o.addressesWhenMounted = addresses.length;
    return { vid: NEW, sync, files };
  };
  return { mount, mounts, o };
}
// (gone, unless a check says otherwise: there when the page opens it, gone once it's mounted)
const boot = (ws, m, o = {}) => bootCloud(ws, { search: "?cloud=" + OLD, device: "d", mount: o.line ?? {}, ask: o.ask ?? (() => true), mountWith: m.mount, gone: o.gone ?? (async () => m.mounts.length > 0) });

// ---- yes: a new volume, the folder asked about renamed to it before its first sync, the address changed after
{
  const ws = fakeWs(), m = fakeMount(), asked = [], line = {};
  addresses.length = 0;
  const first = await boot(ws, m, { line, ask: (q) => { asked.push(q); return true; } });
  ok(first.vid === OLD && asked.length === 0, "mounted; nothing asked while the volume is there");
  m.o.first.tell({ state: "volume-missing", status: 404 });
  ok(/no longer exists/.test(line.textContent) && /kept here/.test(line.textContent), "the volume gone: said, with its files kept", line.textContent);
  await tick(10);
  ok(m.o.first.stopped, "…confirmed gone: its sync stopped");
  ok(asked.length === 1 && asked[0] === recreateQuestion(OLD, { files: 1, documents: 0 }) && asked[0].includes("/Cloud/" + OLD) && /nothing here changes/.test(asked[0]), "the person asked once, naming the folder kept and what no means", asked);
  ok(JSON.stringify(m.mounts) === JSON.stringify([OLD, "new"]), "yes: a new volume made (its own passphrase, mountCloud's)", m.mounts);
  const renamed = ws.calls.find((c) => c[0] === "rename");
  ok(JSON.stringify(renamed) === JSON.stringify(["rename", "/Cloud/" + OLD, "/Cloud/" + NEW, "fid-old"]), "…the very folder asked about (its identity expected) renamed to the new one's", renamed);
  ok(m.o.files?.scope?.includes("fid-old") && !ws.calls.some((c) => c[0] === "mkdir" && c[1] === "/Cloud/" + NEW), "…and synced as that folder, by its identity, not whatever is at the path", m.o.files?.scope);
  ok(addresses.length === 1 && addresses[0].endsWith("?cloud=" + NEW), "…the address the new drive's, once it's mounted", addresses);
  m.o.first.tell({ state: "volume-missing", status: 410 });
  await tick(10);
  ok(asked.length === 1, "asked once per volume, however often it says so");
  globalThis.document.visibilityState = "visible";
  await tick(2300);
  globalThis.document.visibilityState = "hidden";
  ok(m.o.first.syncs === 0 && m.o.second.syncs >= 1, "the pulls go to the new volume, never the gone one", { gone: m.o.first.syncs, now: m.o.second.syncs });
  m.o.second.tell({ state: "volume-missing", status: 410 });
  await tick(10);
  ok(asked.length === 2 && asked[1].startsWith(`The cloud drive ${NEW} `) && m.o.second.stopped, "the new volume gone in turn: its own question", asked.length);
}

// ---- a 404 from somewhere else (the volume's config still answers): nothing asked, nothing stopped, pulls go on
{
  const ws = fakeWs(), m = fakeMount(), asked = [];
  let confirms = 0, goneNow = false;
  await boot(ws, m, { ask: (q) => { asked.push(q); return false; }, gone: async () => { confirms++; return goneNow; } });
  ok(confirms === 1 && m.mounts.length === 1, "opened: its config looked at once, and it's there: mounted as usual", { confirms, mounts: m.mounts });
  confirms = 0;
  m.o.first.tell({ state: "volume-missing", status: 404 });
  await tick(10);
  ok(confirms === 1 && asked.length === 0 && !m.o.first.stopped, "a missing state the volume's own config doesn't confirm: not asked, the sync not stopped", { confirms, asked: asked.length });
  globalThis.document.visibilityState = "visible";
  await tick(2300);
  globalThis.document.visibilityState = "hidden";
  ok(m.o.first.syncs >= 1, "…and its pulls go on", m.o.first.syncs);
  goneNow = true;
  m.o.first.tell({ state: "volume-missing", status: 404 });
  await tick(10);
  ok(confirms === 2 && asked.length === 1 && m.o.first.stopped, "…a later missing state that is confirmed: then asked", { confirms, asked: asked.length });
}
{
  // (the check itself: only the volume's config answering 404 or 410 is gone; anything else isn't)
  const asked = [];
  const say = (status, code = "missing") => ({ read: async (vid, kind) => { asked.push([vid, kind]); if (status) throw new CloudError(status, code, "x"); return new Uint8Array(); } });
  ok(!(await volumeGone(say(0), OLD)) && JSON.stringify(asked[0]) === JSON.stringify([OLD, "config"]), "volumeGone asks for the volume's own config; read: not gone", asked);
  ok((await volumeGone(say(404), OLD)) && (await volumeGone(say(410), OLD)), "…404 or 410: gone");
  ok(!(await volumeGone(say(410, "gone"), OLD)) && !(await volumeGone(say(403), OLD)) && !(await volumeGone(say(500), OLD)), "…a staged object gone (410 gone), 403, 500: not gone");
  ok(!(await volumeGone({ read: async () => { throw new Error("network"); } }, OLD)), "…a network error: not gone");
}

// ---- the real client: a refusal from the token route (getting access) is never "gone", only the volume's own config
//      answering 404/410 is
{
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const client = (token, config) => new CloudClient("", { fetch: async (url) => (String(url).endsWith("/token") ? token() : config()), now: () => 0 });
  const tok = () => json(200, { token: "t", expires_ms: 1e15 });
  ok(!(await volumeGone(client(() => json(404, { error: { code: "missing" } }), () => json(200, {})), OLD)), "the token route answering 404 (access not had): not gone");
  ok(!(await volumeGone(client(() => json(410, { error: { code: "missing" } }), () => json(404, {})), OLD)), "…410 from it too: not gone (the volume was never asked)");
  ok(await volumeGone(client(tok, () => json(404, { error: { code: "missing" } })), OLD), "access had, the config answering 404: gone");
  ok(!(await volumeGone(client(tok, () => new Response(new Uint8Array([1]), { status: 200 })), OLD)), "access had, the config read: not gone");
}
{
  // (the page's own check, through bootCloud and the real client on the page's fetch: a token outage, then service back)
  const ws = fakeWs(), m = fakeMount(), asked = [];
  let tokenDown = true;
  globalThis.fetch = async (url) => (String(url).endsWith("/token")
    ? (tokenDown ? new Response(JSON.stringify({ error: { code: "missing" } }), { status: 404 }) : new Response(JSON.stringify({ token: "t", expires_ms: 1e15 }), { status: 200 }))
    : new Response(new Uint8Array([1]), { status: 200 }));
  await bootCloud(ws, { search: "?cloud=" + OLD, device: "d", mount: {}, ask: (q) => { asked.push(q); return true; }, mountWith: m.mount });
  m.o.first.tell({ state: "volume-missing", status: 404 });
  await tick(20);
  ok(asked.length === 0 && !m.o.first.stopped, "a token outage after a good sync: never asked, the sync not stopped", { asked: asked.length });
  tokenDown = false;
  globalThis.document.visibilityState = "visible";
  await tick(2300);
  globalThis.document.visibilityState = "hidden";
  ok(m.o.first.syncs >= 1, "…and once access is back, its pulls go on", m.o.first.syncs);
  delete globalThis.fetch;
}

// ---- documents: the question says how many files go up and that notebooks and boards stay here
{
  const ws = fakeWs([{ path: `/Cloud/${OLD}/mine.txt`, kind: "file", size: 5 }, { path: `/Cloud/${OLD}/book.ipynb`, kind: "notebook" }, { path: `/Cloud/${OLD}/drawing.board.json`, kind: "board" }, { path: `/Cloud/${OLD}/d`, kind: "folder" }, { path: `/Cloud/${OLD}/old.txt`, kind: "file", size: 5, trashed: { from: "x", at: 1 } }]);
  const m = fakeMount(), asked = [];
  await boot(ws, m, { ask: (q) => { asked.push(q); return false; } });
  m.o.first.tell({ state: "volume-missing", status: 404 });
  await tick(10);
  ok(/upload its 1 file to it\?/.test(asked[0] ?? "") && /Its 2 notebooks and boards stay only in this browser/.test(asked[0] ?? ""), "the question: 1 file goes up; 2 notebooks and boards stay here (folders and Trash not counted)", asked[0]);
  ok(/Its 1 notebook or board stays only in this browser/.test(recreateQuestion(OLD, { files: 2, documents: 1 })) && !/notebook/.test(recreateQuestion(OLD, { files: 2, documents: 0 })), "…one, said as one; none, not mentioned");
}

// ---- files over the per-file limit (64 MiB) are never sent: not counted as going up, said to stay here; one whose size
//      isn't known isn't promised either
{
  const MAX = 64 * 1024 * 1024, f = (name, size) => ({ path: `/Cloud/${OLD}/${name}`, kind: "file", ...(size === undefined ? {} : { size }) });
  const askedFor = async (inside) => {
    const ws = fakeWs(inside), m = fakeMount(), asked = [];
    await boot(ws, m, { ask: (q) => { asked.push(q); return false; } });
    m.o.first.tell({ state: "volume-missing", status: 404 });
    await tick(10);
    return asked[0] ?? "";
  };
  const one = await askedFor([f("a", 1), f("empty", 0), f("max", MAX), f("big", MAX + 1)]);
  ok(/upload its 3 files to it\? Its 1 file over 64 MiB stays only in this browser: a cloud drive doesn't sync files that big\. You'll/.test(one), "one too big: 3 go up (one of exactly the limit, one empty), 1 stays here", one);
  const two = await askedFor([f("a", 1), f("big", MAX + 1), f("bigger", 2 * MAX), { path: `/Cloud/${OLD}/n.ipynb`, kind: "notebook" }]);
  ok(/upload its 1 file to it\? Its 2 files over 64 MiB stay only in this browser: a cloud drive doesn't sync files that big\. Its 1 notebook or board stays/.test(two), "two too big, and a notebook: each said", two);
  const unknown = await askedFor([f("a", 1), f("b", 1), f("c")]);
  ok(/upload its 2 files to it\? Its 1 file of unknown size may stay only in this browser: a cloud drive doesn't sync files over 64 MiB\. You'll/.test(unknown), "a size not known: not counted as going up", unknown);
  ok(/Its 2 files of unknown size may stay/.test(await askedFor([f("c"), f("d")])), "…two, said as two");
  const far = (name, more) => ({ ...f(name, 7), remote: true, ...more });
  const arriving = await askedFor([far("a")]);
  ok(/upload its 0 files to it\? Its 1 file that hasn't finished arriving in this browser goes up once it has\. You'll/.test(arriving), "listed from the server, its bytes not here yet: not counted as going up now", arriving);
  const mixed = await askedFor([far("a"), far("b"), far("c", { sha256: "00" }), f("d", 1), far("e", { size: MAX + 1 })]);
  ok(/upload its 1 file to it\? Its 3 files that haven't finished arriving in this browser go up once they have\. Its 1 file over 64 MiB stays/.test(mixed), "…with its hash known too; too big: stays here whatever else", mixed);
  ok(!/MiB|unknown|arriving/.test(await askedFor([f("a", 1)])), "…none, not mentioned");
}

// ---- gone already when the page is reopened on it: the same offer, before its passphrase is asked for
const missing = () => new CloudError(404, "missing", "no such volume");
const kept = (ws) => ws.calls.every((c) => c[0] === "mkdir" && c[1] === "/Cloud") && ws.folders.get(`/Cloud/${OLD}`)?.fid === "fid-old" && !ws.folders.has(`/Cloud/${NEW}`);
{
  const ws = fakeWs(), m = fakeMount({ openFails: missing() }), asked = [], line = {};
  addresses.length = 0;
  let before = null;
  const got = await boot(ws, m, { line, gone: async (vid) => vid === OLD, ask: (q) => { asked.push(q); before = { kept: kept(ws), line: line.textContent }; return true; } }).catch((e) => e);
  ok(asked.length === 1 && asked[0] === recreateQuestion(OLD, { files: 1, documents: 0 }), "gone on reopening: the person asked, once", asked);
  ok(before?.kept && /no longer exists/.test(before.line), "…with nothing made or renamed before the answer, and the line saying it's gone", before);
  ok(JSON.stringify(m.mounts) === JSON.stringify(["new"]), "…yes: only a new volume opened (the gone one's passphrase never asked for)", m.mounts);
  const renames = ws.calls.filter((c) => c[0] === "rename");
  ok(JSON.stringify(renames) === JSON.stringify([["rename", "/Cloud/" + OLD, "/Cloud/" + NEW, "fid-old"]]), "…the very folder asked about renamed, by its identity", renames);
  ok(got?.vid === NEW && m.o.files?.scope?.includes("fid-old"), "…and synced as that folder", m.o.files?.scope);
  ok(m.o.addressesWhenMounted === 0 && addresses.length === 1 && addresses[0].endsWith("?cloud=" + NEW), "…the address the new drive's, only after it's mounted", { when: m.o.addressesWhenMounted, addresses });
  globalThis.document.visibilityState = "visible";
  await tick(2300);
  globalThis.document.visibilityState = "hidden";
  ok(m.o.second?.syncs >= 1 && asked.length === 1, "…its pulls go on, and nothing is asked again", { syncs: m.o.second?.syncs, asked: asked.length });
}
{
  // (the new drive gone in turn: followed as any other)
  const ws = fakeWs(), m = fakeMount({ openFails: missing() }), asked = [];
  await boot(ws, m, { gone: async () => true, ask: (q) => { asked.push(q); return asked.length === 1; } }).catch(() => {});
  m.o.second?.tell({ state: "volume-missing", status: 410 });
  await tick(10);
  ok(asked.length === 2 && asked[1].startsWith(`The cloud drive ${NEW} `) && m.o.second.stopped, "a drive made on reopening, gone in turn: its own question", asked.length);
}
for (const [how, o] of [["no", { ask: false }], ["yes, then the passphrase cancelled", { ask: true, cancel: true }]]) {
  const ws = fakeWs(), m = fakeMount({ openFails: missing(), cancel: o.cancel }), asked = [], line = {};
  addresses.length = 0;
  const got = await boot(ws, m, { line, gone: async () => true, ask: (q) => { asked.push(q); return o.ask; } }).catch((e) => e);
  await tick(10);
  ok(got === null && asked.length === 1 && JSON.stringify(m.mounts) === JSON.stringify(o.cancel ? ["new"] : []), `gone on reopening, ${how}: asked once, nothing mounted`, { asked: asked.length, mounts: m.mounts });
  ok(kept(ws) && addresses.length === 0, "…no folder made, renamed or removed, the address unchanged", { calls: ws.calls, addresses });
  ok(/no longer exists/.test(line.textContent) && /kept here/.test(line.textContent), "…and the line says it's gone, its files kept", line.textContent);
}
{
  // (no folder of it here: nothing to upload, so nothing is offered, whatever the server says)
  const ws = fakeWs(), m = fakeMount({ openFails: missing() }), asked = [], line = {};
  ws.folders.delete(`/Cloud/${OLD}`);
  const got = await boot(ws, m, { line, gone: async () => true, ask: (q) => { asked.push(q); return true; } }).catch((e) => e);
  ok(got === m.o.openFails && asked.length === 0 && JSON.stringify(m.mounts) === JSON.stringify([OLD]) && /couldn't sync/.test(line.textContent), "gone, with no folder here: not offered, opened and refused as before", { asked, mounts: m.mounts, line: line.textContent });
  ok(!ws.folders.has(`/Cloud/${OLD}`) && !ws.folders.has(`/Cloud/${NEW}`), "…and no folder made for it");
}
{
  // (the page's own check, the real client on the page's fetch: only the volume's own config answering 404 or 410 is
  //  offered; anything else opens as usual, and its failure is said)
  const err = (status) => () => new Response(JSON.stringify({ error: { code: "missing" } }), { status });
  const token = () => new Response(JSON.stringify({ token: "t", expires_ms: 1e15 }), { status: 200 });
  const down = () => { throw new TypeError("network"); };
  for (const [what, tok, config, offered] of [
    ["the config answering 404", token, err(404), true], ["the config answering 410", token, err(410), true],
    ["a token outage, 404", err(404), err(404), false], ["a token outage, 410", err(410), err(404), false],
    ["403", token, err(403), false], ["500", token, err(500), false], ["a network error", down, down, false],
  ]) {
    const ws = fakeWs(), m = fakeMount({ openFails: new Error("refused") }), asked = [], line = {};
    addresses.length = 0;
    globalThis.fetch = async (url) => (String(url).endsWith("/token") ? tok() : config());
    await bootCloud(ws, { search: "?cloud=" + OLD, device: "d", mount: line, ask: (q) => { asked.push(q); return false; }, mountWith: m.mount }).catch(() => {});
    delete globalThis.fetch;
    ok(asked.length === (offered ? 1 : 0) && kept(ws) && addresses.length === 0, `on reopening, ${what}: ${offered ? "offered" : "not offered"}, nothing changed`, { asked: asked.length, calls: ws.calls });
    if (!offered) ok(JSON.stringify(m.mounts) === JSON.stringify([OLD]) && line.textContent === "Cloud: couldn't sync: refused", "…opened as usual, its failure said", { mounts: m.mounts, line: line.textContent });
  }
}

// ---- the folder asked about moved aside and replaced while the passphrase is asked for: refused, never uploaded
{
  const ws = fakeWs(), m = fakeMount(), line = {};
  addresses.length = 0;
  const mount = async (param, host) => {
    if (param === "new") { ws.folders.set(`/Cloud/${OLD}`, { fid: "fid-unrelated", created: 9 }); }
    return m.mount(param, host);
  };
  await bootCloud(ws, { search: "?cloud=" + OLD, device: "d", mount: line, ask: () => true, mountWith: mount, gone: async () => m.mounts.length > 0 });
  m.o.first.tell({ state: "volume-missing", status: 404 });
  await tick(10);
  ok(/moved or replaced meanwhile/.test(line.textContent) && !m.o.second && ws.folders.get(`/Cloud/${OLD}`).fid === "fid-unrelated", "a replaced folder: refused and said; nothing mounted, the replacement left where it is", line.textContent);
  ok(addresses.length === 0, "…and the address unchanged", addresses);
}

// ---- no: nothing changed, nothing more synced
{
  const ws = fakeWs(), m = fakeMount(), asked = [];
  await boot(ws, m, { ask: (q) => { asked.push(q); return false; } });
  m.o.first.tell({ state: "volume-missing", status: 404 });
  await tick(10);
  ok(asked.length === 1 && JSON.stringify(m.mounts) === JSON.stringify([OLD]) && !ws.calls.some((c) => c[0] === "rename") && m.o.first.stopped, "no: no new volume, no folder renamed, the gone volume's sync stopped", { mounts: m.mounts, calls: ws.calls });
  globalThis.document.visibilityState = "visible";
  await tick(2300);
  globalThis.document.visibilityState = "hidden";
  ok(m.o.first.syncs === 0, "…and no more pulls at a volume that isn't there", m.o.first.syncs);
}

// ---- yes, then the passphrase cancelled: nothing changed
{
  const ws = fakeWs(), m = fakeMount({ cancel: true });
  addresses.length = 0;
  await boot(ws, m);
  m.o.first.tell({ state: "volume-missing", status: 404 });
  await tick(10);
  ok(JSON.stringify(m.mounts) === JSON.stringify([OLD, "new"]) && !ws.calls.some((c) => c[0] === "rename") && addresses.length === 0, "the passphrase cancelled: no folder renamed, the address unchanged", ws.calls);
}

// ---- the new volume's folder already there (a second tab first): refused, both kept, the address unchanged
{
  const ws = fakeWs(), m = fakeMount(), line = {};
  ws.folders.set("/Cloud/" + NEW, { fid: "fid-theirs", created: 3 });
  addresses.length = 0;
  await boot(ws, m, { line });
  m.o.first.tell({ state: "volume-missing", status: 404 });
  await tick(10);
  ok(/couldn't sync: \/Cloud\/b+ is there already/.test(line.textContent), "a rename refused: said", line.textContent);
  ok(!m.o.second && ws.folders.get("/Cloud/" + NEW).fid === "fid-theirs" && ws.folders.get(`/Cloud/${OLD}`).fid === "fid-old", "…nothing mounted on the folder already there; both kept (never merged)", [...ws.folders]);
  ok(addresses.length === 0, "…and the address still the gone drive's (no drive was mounted)", addresses);
}

// ---- other states: never asked, never checked
{
  const ws = fakeWs(), m = fakeMount(), asked = [];
  let confirms = 0;
  await boot(ws, m, { ask: (q) => { asked.push(q); return true; }, gone: async () => { confirms++; return m.mounts.length > 0; } });
  confirms = 0;
  for (const s of [{ state: "error", message: "x" }, { state: "pulling" }, { state: "needs-compaction" }]) m.o.first.tell(s);
  await tick(10);
  ok(asked.length === 0 && confirms === 0 && !m.o.first.stopped, "an error, a pull, compaction: never checked, asked or stopped", { asked: asked.length, confirms });
}

// ---- reopening, the first request for access never answered: opened after the wait with a client of its own, so what a
// new request is told (refused here) is reported, not waited for behind the first
{
  const ws = fakeWs(), line = {}, asked = [], real = globalThis.fetch;
  let calls = 0;
  let dropped = false;
  globalThis.fetch = async (_i, n) => (++calls === 1 ? new Promise((_r, no) => n.signal.addEventListener("abort", () => { dropped = true; no(n.signal.reason); })) : new Response(JSON.stringify({ error: "forbidden" }), { status: 403, headers: { "content-type": "application/json" } }));
  const mountWith = async (vid, host) => { await host.client.read(vid, "config"); return null; };
  const got = await Promise.race([bootCloud(ws, { search: "?cloud=" + OLD, device: "here", mount: line, ask: (q) => { asked.push(q); return true; }, mountWith }).then(() => "opened", (e) => e), tick(8000).then(() => "still waiting")]);
  globalThis.fetch = real;
  ok(got instanceof Error && got.status === 403 && calls === 2 && dropped && /couldn't sync/.test(line.textContent) && asked.length === 0, "access never answered, then refused: the refusal said, not waited for behind the first", { got: String(got), calls, line: line.textContent });
}

// ---- reopening, the server never answering whether the drive is gone: opened as usual after a bounded wait, not asked
{
  const ws = fakeWs(), m = fakeMount(), asked = [];
  const t0 = Date.now(), first = await Promise.race([boot(ws, m, { ask: (q) => { asked.push(q); return true; }, gone: () => new Promise(() => {}) }), tick(8000).then(() => "still waiting")]);
  ok(first?.vid === OLD && asked.length === 0 && Date.now() - t0 >= 4900, "no answer whether it's gone: opened as usual after 5 s, nothing asked", { first: first?.vid ?? first, asked: asked.length });
}

console.log(failures ? `FAIL: ${failures} of ${checks} checks` : `ok: a cloud volume gone from the server, made again only on the person's word, ${checks} checks`);
process.exit(failures ? 1 : 0);
