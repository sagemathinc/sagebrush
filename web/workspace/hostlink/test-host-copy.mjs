// ci: web-runner order=614 runner=bun
// A host's saved copy as this browser reads it through its site (host-copy.ts), against a stand-in site and reader: what
// counts as no copy, one older than a copy already seen refused, asked again with what was seen, the paths of a saved
// folder below the home folder, and nothing but the head fetched before a folder or a file is wanted.
//   bun web/workspace/hostlink/test-host-copy.mjs
import { check } from "../../../host/test/kit.mjs";
import { pastName, textOf } from "../copied.ts";
import { later } from "./copy-seen.ts";
import { sealAbout } from "../../../host/src/drive/about.ts";
import { hostCopy } from "./host-copy.ts";

const { ok, done } = check("host-copy");
const HEX = (c) => c.repeat(64), HOST = "h".repeat(26);
const access = { row: { volume: "vol", password: "pw", folder: "/home/me/proj", home: "/home/me", generation: 3 }, puts: 0, async get() { return access.row && { ...access.row }; }, async put(_h, a) { access.puts++; access.row = { ...a }; }, async saw(_h, a) { const r = access.row; if (r && r.volume === a.volume && r.password === a.password) access.row = { volume: r.volume, password: r.password, folder: r.folder, home: r.home, ...later(r, a) }; }, async drop() { access.row = null; }, async keepOnly() {} };
let head = { snapshot: HEX("a"), generation: 3, time: 1000, index: [HEX("b")] }, status = 200, asked = [], loads = 0, opened = [], raw = null, inside = 1000, between = null;
const ask = async (u, init) => {
  between?.();
  asked.push([new URL(u, "http://x").searchParams.get("key"), init?.headers?.["if-none-match"] ?? null, init?.credentials]);
  if (status !== 200) return new Response("no", { status });
  const etag = `"${raw ?? JSON.stringify(head).length + head.generation}"`;
  if (init?.headers?.["if-none-match"] === etag) return new Response(null, { status: 304 });
  return new Response(raw ?? JSON.stringify(head), { headers: { etag } });
};
const FILES = { "": [{ name: "a.txt", type: "file", size: 2, mtime_ms: 7 }, { name: "sub", type: "dir", size: 0, mtime_ms: 8 }], sub: [{ name: "b.txt", type: "file", size: 3, mtime_ms: 9 }] };
const TIMES = { a: 1000, c: 2000, 7: 3000 };
const load = async () => (loads++, { openCopy: async () => ({
  async at(v) { opened.push(v.snapshot[0]); return TIMES[v.snapshot[0]] ?? inside; },
  async list(p) { if (!FILES[p]) throw Object.assign(new Error("not there"), { kind: "MissingBlob" }); return FILES[p]; },
  async read(p) { return new TextEncoder().encode(p); },
}) });
const C = hostCopy(HOST, access, load, ask), text = (r) => r && new TextDecoder().decode(r.bytes);

ok(JSON.stringify(await C.look()) === JSON.stringify({ time: 1_000_000 }) && asked.length === 1 && asked[0][0] === "HEAD" && asked[0][2] === "same-origin" && loads === 0, "whether there's a copy: one small request, by the person's session, nothing loaded", asked);
ok((await C.look())?.time === 1_000_000 && asked[1][1], "asked again: with what was seen, answered 304", asked);
ok((await C.list("/home/me")).map((e) => e.name + e.dir).join() === "projtrue" && (await C.list("/home"))[0].name === "me" && loads === 0, "above the saved folder: only the way to it, nothing loaded");
ok((await C.list("/home/me/other")) === null && (await C.list("/home/me/proj2")) === null && (await C.read("/home/me/projx")) === null && (await C.read("/etc/passwd")) === null, "outside it: not in the copy");
ok((await C.list("/home/me/proj")).map((e) => e.name).join() === "a.txt,sub" && loads === 1 && opened.join() === "a", "the folder's entries, the copy opened once", opened);
ok(text(await C.read("/home/me/proj/sub/b.txt")) === "sub/b.txt" && (await C.version("/home/me/proj/sub/b.txt")) === (await C.list("/home/me/proj/sub"))[0].version, "a file, its version the same read and listed");
ok((await C.read("/home/me/proj/sub")) === null && (await C.read("/home/me/proj/nope/x")) === null && (await C.list("/home/me/proj/nope")) === null, "a folder isn't a file; what isn't there isn't there");
FILES[""].push({ name: "l", type: "symlink", size: 0, mtime_ms: 7 });
ok((await C.list("/home/me/proj")).map((e) => `${e.name}:${!!e.link}`).join() === "a.txt:false,sub:false,l:true", "a link in it is said to be one");
FILES[""].pop();
head = { ...head, snapshot: HEX("c"), generation: 5, time: 2000 };
ok((await C.look()).time === 2_000_000 && access.row.generation === 5, "a newer one: shown, and remembered as seen", access.row);
await C.list("/home/me/proj");
ok(opened.join() === "a,c", "…and what's read is that one", opened);
head = { ...head, snapshot: HEX("a"), generation: 4 };
ok((await C.look()) === null && (await C.list("/home/me/proj")) === null, "one older than a copy already seen: none, never shown as the latest");
ok(C.older() === "older" && JSON.stringify(C.asks()) === JSON.stringify({ snapshot: HEX("a"), time: 1000, seen: 2000 }), "…and which it is, from when, and from when the newest one known of is", C.asks());
head = { ...head, snapshot: HEX("7"), generation: 2 };
ok((await C.look()) !== null && !C.older() && access.row.generation === 2 && access.row.at === 3000, "a lower number, and later by its own time: shown without a question, and remembered (the site was put back, and the host has saved since)", access.row);
head = { ...head, generation: 6 };
ok((await C.look()) !== null, "(a newer one again)");
for (const s of [401, 403, 404]) { status = s; ok((await C.look()) === null && (await C.list("/home/me/proj")) === null, `the site says ${s}: no copy`); status = 200; await C.look(); }
status = 503;
ok(await C.look().then(() => false, () => true) && (await C.list("/home/me/proj")) !== null, "the site can't say (503): thrown, and what's open stays");
status = 200;
for (const [what, r] of [["not JSON", "<html>"], ["a snapshot that isn't one", JSON.stringify({ ...head, snapshot: "../x" })], ["an index that isn't one", JSON.stringify({ ...head, index: ["../../HEAD"] })]]) { raw = r; ok((await C.look()) === null, `a head that isn't one (${what}): none`); }
raw = null;

// ---- the number is the site's word, the time inside a version isn't
access.row = { ...access.row, at: 5000, snapshot: undefined }; inside = 5000; head = { ...head, snapshot: HEX("d"), generation: 10 };
await C.look();
ok((await C.list("/home/me/proj")).length === 2 && access.row.at === 5000, "the version the host saved last: open", access.row);
inside = 4000; head = { ...head, snapshot: HEX("8"), generation: 11 };
await C.look();
const old = await C.list("/home/me/proj").catch((e) => e);
ok(old instanceof Error && /older/.test(old.message) && (await C.read("/home/me/proj/a.txt")) === null && C.asks()?.snapshot === HEX("8") && access.row.at === 5000, "an older one under a newer number: said, and nothing of it shown", old);
inside = 6000; head = { ...head, snapshot: HEX("e"), generation: 12 };
await C.look();
ok((await C.list("/home/me/proj")).length === 2 && access.row.at === 6000, "a newer one: open, and its time remembered", access.row);
// (the host tells of another copy, in another folder, while the site is asked of the one before)
head = { ...head, generation: 13 };
between = () => { between = null; access.row = { volume: "vol2", password: "pw2", folder: "/home/me/other", home: "/home/me", generation: 1 }; };
await C.look();
ok(access.row.volume === "vol2" && access.row.password === "pw2" && access.row.generation === 1, "what the host said meanwhile stays", access.row);

// ---- the site says "the same as before", and this browser knows of a later one by now (kept by another tab, or the host's word)
{
  access.row = { volume: "vol4", password: "pw", folder: "/home/me/proj", home: "/home/me", generation: 1 }; inside = 7000;
  head = { ...head, snapshot: HEX("9"), generation: 30 };
  const K = hostCopy(HOST, access, load, ask);
  await K.look(); const first = (await K.list("/home/me/proj")).length;
  asked = [];
  // (an older host's word: a number, and no time)
  access.row = { ...access.row, generation: 31, at: undefined, snapshot: undefined };
  ok(first === 2 && (await K.look()) === null && asked[0][1] && (await K.list("/home/me/proj")) === null, "the same version as before, and a later one is known of by now: none", asked);
  asked = [];
  ok((await K.look()) === null && asked.length === 1, "…and the same asked once more", asked);
  head = { ...head, generation: 31 };
  ok((await K.look()) !== null && (await K.list("/home/me/proj")).length === 2, "…till the site has that one");
  access.row = { ...access.row, at: 8000 };
  ok((await K.look()) === null && (await K.list("/home/me/proj")) === null && K.asks()?.seen === 8000, "a later time is known of by now, under the same number: asked, and nothing of it shown", K.asks());
}

// ---- an older one, opened as the person says so
{
  const row = () => ({ volume: "vol5", password: "pw", folder: "/home/me/proj", home: "/home/me", generation: 40, at: 5000, snapshot: { id: HEX("5"), at: 5000 } });
  Object.assign(TIMES, { 1: 4000, 2: 4100, 5: 5000, 6: 5000 });
  access.row = row(); head = { ...head, snapshot: HEX("1"), generation: 38 };
  const Y = hostCopy(HOST, access, load, ask);
  ok((await Y.look()) === null && Y.asks()?.snapshot === HEX("1") && (await Y.read("/home/me/proj/a.txt")) === null, "older: asked about, and nothing read", Y.asks());
  Y.yes(HEX("1"));
  ok((await Y.look()) !== null && text(await Y.read("/home/me/proj/a.txt")) === "a.txt" && !Y.asks() && !Y.older(), "the person's yes opens it");
  ok(JSON.stringify(access.row) === JSON.stringify(row()), "…and what was seen before stays remembered", access.row);
  ok((await Y.look()) !== null && (await hostCopy(HOST, access, load, ask).look()) === null, "…here for as long as the page is open; elsewhere it's asked again");
  head = { ...head, snapshot: HEX("2"), generation: 39 };
  ok((await Y.look()) === null && Y.asks()?.snapshot === HEX("2"), "another older one after it: a yes is for one version only", Y.asks());
  head = { ...head, snapshot: HEX("1"), generation: 38 };
  await Y.look(); Y.forget();
  ok((await Y.look()) === null && Y.asks() !== null, "let go: the yes goes too");
  head = { ...head, snapshot: HEX("6"), generation: 41 };
  const S = hostCopy(HOST, access, load, ask); await S.look();
  ok((await S.list("/home/me/proj").catch((e) => e)) instanceof Error && (await S.look()) === null && S.asks()?.snapshot === HEX("6"), "the same time and another version, under a later number: asked", S.asks());
  // (the clock of the computer that saved was far ahead once: its later saves are later than that one)
  TIMES[3] = Date.UTC(2099, 0, 1); TIMES[4] = TIMES[3] + 1;
  head = { ...head, snapshot: HEX("3"), generation: 42 }; await S.look(); await S.list("/home/me/proj");
  head = { ...head, snapshot: HEX("4"), generation: 43 };
  ok((await S.look()) !== null && (await S.list("/home/me/proj")).length === 2 && access.row.at === TIMES[4], "a clock that was far ahead once: what's saved after it opens", access.row);
  // (a time that was never told: an older host's word is a number)
  access.row = { volume: "vol6", password: "pw", folder: "/home/me/proj", home: "/home/me", generation: 9 }; head = { ...head, snapshot: HEX("1"), generation: 8 };
  const N = hostCopy(HOST, access, load, ask);
  ok((await N.look()) === null && N.asks()?.seen === undefined && N.asks()?.time === 4000, "a lower number, and no time known of the newest: asked", N.asks());
}
{
  const s = (x, y) => JSON.stringify(later(x, y)), X = { id: "x", at: 5 };
  ok(s({ generation: 9, at: 1 }, { generation: 2, at: 5, snapshot: X }) === '{"generation":2,"at":5,"snapshot":{"id":"x","at":5}}' && s({ generation: 2, at: 5 }, { generation: 9, at: 1, snapshot: { id: "x", at: 1 } }) === '{"generation":2,"at":5}', "the newest of two: by the time inside, whatever the numbers");
  ok(s({ generation: 3, at: 5 }, { generation: 7 }) === '{"generation":3,"at":5,"bare":7}' && s({ generation: 3, at: 5, bare: 7 }, { generation: 7, at: 6 }) === '{"generation":7,"at":6}' && s({ generation: 3 }, { generation: 7 }) === '{"generation":7}' && s({ generation: 3, at: 5 }, { generation: 3, at: 5, snapshot: X }) === '{"generation":3,"at":5,"snapshot":{"id":"x","at":5}}', "…a number told without a time is kept beside it, until that one is seen");
  ok(s({ generation: 6, at: 9, snapshot: X }, { generation: 6, at: 9 }) === '{"generation":6,"at":9}' && s({ generation: 6, at: 9, snapshot: X }, { generation: 6, at: 9, snapshot: { id: "y", at: 9 } }) === '{"generation":6,"at":9,"snapshot":{"id":"y","at":9}}', "…a name that belongs to an earlier time isn't the newest one's");
}

// ---- the newest one itself is never asked about
{
  const base = { volume: "vol7", password: "pw", folder: "/home/me/proj", home: "/home/me" }, seen = { generation: 5, at: 5000, snapshot: { id: HEX("5"), at: 5000 } };
  const about = async (h) => sealAbout("pw", { host: HOST, snapshot: h.snapshot }, { name: "Box", folder: base.folder, home: base.home, generation: h.generation, at: TIMES[h.snapshot[0]] });
  const shown = async (row, h) => { access.row = { ...base, ...row }; head = { ...head, ...h }; delete head.about; head.about = await about(head); const c = hostCopy(HOST, access, load, ask); return (await c.look()) ? "shown" : c.older(); };
  TIMES.b = 6000;
  // (a page from before names were kept writes only the number and the time)
  ok((await shown({ ...seen, generation: 6, at: 6000 }, { snapshot: HEX("b"), generation: 6 })) === "shown" && JSON.stringify(access.row.snapshot) === JSON.stringify({ id: HEX("b"), at: 6000 }), "a time that another page raised without the name: the newest is shown, and its name kept", access.row);
  ok((await shown(seen, { snapshot: HEX("5"), generation: 4 })) === "shown" && access.row.at === 5000, "the newest one under a lower number: shown", access.row);
  ok((await shown(seen, { snapshot: HEX("6"), generation: 4 })) === "older" && (await shown(seen, { snapshot: HEX("6"), generation: 6 })) === "older", "(another one of its time: asked, whatever its number)");
  ok((await shown({ ...seen, bare: 50 }, { snapshot: HEX("5"), generation: 5 })) === "older", "(…and the newest one that was seen, where its host said that it saved more since: asked)");
  delete head.about;
}

// ---- a version that's only tried moves nothing that is being read
{
  let snap = "", go = null; const of = [];
  const slow = async () => ({ openCopy: async () => ({ async at(v) { snap = v.snapshot[0]; return TIMES[snap]; }, async list(p, v) { of.push(v?.[0] ?? snap); await go; return FILES[p]; }, async read(p, v) { of.push(v?.[0] ?? snap); return new TextEncoder().encode(v?.[0] ?? snap); } }) });
  access.row = { volume: "vol8", password: "pw", folder: "/home/me/proj", home: "/home/me", generation: 5 }; head = { ...head, snapshot: HEX("5"), generation: 5 };
  const R = hostCopy(HOST, access, slow, ask); await R.look(); await R.list("/home/me/proj");
  let on; go = new Promise((f) => (on = f)); of.length = 0;
  const reading = R.read("/home/me/proj/a.txt"); await new Promise((f) => setTimeout(f, 5));
  head = { ...head, snapshot: HEX("1"), generation: 4 };
  ok((await R.look()) === null && R.asks()?.snapshot === HEX("1") && snap === "1", "an older one with no time outside it is opened to learn it, and asked about", R.asks());
  on(); ok(text(await reading) === "5" && of.join() === "5,5", "…while a file that was being read is read to its end from the version it was listed in", of);
}

// ---- what's asked where the site doesn't answer, or no time is known
{
  access.row = { volume: "vol9", password: "pw", folder: "/home/me/proj", home: "/home/me", generation: 5 }; head = { ...head, snapshot: HEX("1"), generation: 4 };
  const F = hostCopy(HOST, access, async () => { throw new Error("no code"); }, ask); await F.look();
  ok(JSON.stringify(F.asks()) === JSON.stringify({ snapshot: HEX("1") }), "a version that can't be opened: asked about without a time, as only the site says one", F.asks());
  status = 503; await F.look().catch(() => {}); ok(F.older() === "older" && F.asks()?.snapshot === HEX("1"), "the site can't be asked: the question stays", F.asks());
  status = 404; await F.look(); ok(!F.older() && !F.asks(), "…and goes where there's no copy any more"); status = 200;
}

// ---- a file as it was before
{
  // (the folder's versions, the newest first: v1 has no a.txt, v3 is v4's a.txt still, and v2's went back to the older one)
  const at = (m, size, type = "file") => [{ name: "a.txt", type, size, mtime_ms: m }], V = {
    [HEX("6")]: { time_ms: 600, parent: HEX("5"), files: at(50, 5) }, [HEX("5")]: { time_ms: 500, parent: HEX("4"), files: at(50, 5) },
    [HEX("4")]: { time_ms: 400, parent: HEX("3"), files: [] }, [HEX("3")]: { time_ms: 300, parent: HEX("2"), files: at(50, 5) },
    [HEX("2")]: { time_ms: 200, parent: HEX("1"), files: at(20, 2) }, [HEX("1")]: { time_ms: 100, files: at(20, 3) } };
  let fail = null, seen = [];
  const missing = () => Object.assign(new Error("MissingBlob: cloud volume"), { kind: "MissingBlob" });
  const reader = { async at() { return 9000; }, async past(of) { seen.push(of[0]); if (fail?.(of)) throw fail(of); return V[of]; },
    async list(p, of) { return p === "" ? V[of ?? HEX("6")].files : FILES[p]; }, async read(p, of) { if (fail?.(of)) throw fail(of); return new TextEncoder().encode(`${p} in ${of?.[0]}`); },
    async same(p, a, b) { compared.push(a[0] + b[0]); return bytes(a) === bytes(b); } };
  // (what's in the file, by the folder's version: nothing here says so but same())
  let compared = [], bytes = (v) => JSON.stringify(V[v].files);
  access.row = { volume: "vol3", password: "pw", folder: "/home/me/proj", home: "/home/me", generation: 1 };
  head = { ...head, snapshot: HEX("6"), generation: 20 };
  const P = hostCopy(HOST, access, async () => ({ openCopy: async () => reader }), ask), f = "/home/me/proj/a.txt";
  let told = [];
  const say = (x) => told.push(`${x.time}:${x.size}:${x.of[0]}`), go = async (o = {}) => { told = []; seen = []; return P.earlier(f, say, o); };
  ok((await go()) === null && told.length === 0, "before the site is asked for the copy: none");
  await P.look();
  ok((await go()) === null && told.join() === "300:5:6,200:2:2,100:3:1", "a file's versions, the newest first: each once, with the first save that had it so, also past one without the file", told);
  ok(told.length === 3 && seen.join("") === "654321", "…going from each version to the one it was made from", seen);
  let back = await go({ steps: 2 });
  ok(told.length === 0 && back?.of === HEX("4") && seen.join("") === "65", "no more versions of the folder than asked for at a time", [told, back]);
  back = await go({ from: back, most: 1 });
  ok(told.join() === "300:5:6" && back !== null, "gone on from there: a version found on both sides is one, and no more are told than asked for", told);
  ok((await go({ from: back })) === null && told.join() === "200:2:2,100:3:1", "…to the end, none told twice", told);
  // (the same size and time, and other bytes: another version)
  bytes = (v) => (v === HEX("6") ? "new" : "old"); compared = [];
  ok((await go()) === null && told.join() === "600:5:6,300:5:5,200:2:2,100:3:1" && compared.join() === "56,35", "changed, with its size and its time as they were: a version of its own, compared by its bytes", [told, compared]);
  back = await go({ steps: 1 });
  ok((await go({ from: back })) === null && told.join() === "600:5:6,300:5:5,200:2:2,100:3:1", "…also where it goes on from there", told);
  bytes = (v) => JSON.stringify(V[v].files);
  // (the site stops answering on the way)
  fail = (of) => of === HEX("2") && new Error("503"); back = null; told = []; seen = [];
  const e = await P.earlier(f, say, { looked: (_t, b) => { back = b; } }).catch((x) => x), had = told.slice();
  fail = null;
  ok(e instanceof Error && (await P.earlier(f, say, { from: back })) === null && had.length === 0 && told.join() === "300:5:6,200:2:2,100:3:1", "an error on the way is thrown, and it can go on from where it was", [had, told]);
  fail = (of) => of === HEX("2") && missing();
  ok((await go()) === null && told.join() === "300:5:6", "an older version that isn't kept any more: what's kept begins after it", told);
  fail = (of) => of === HEX("6") && missing();
  ok((await go().catch((x) => x)) instanceof Error, "…but the last one saved has to be there");
  fail = null;
  const stop = new AbortController();
  ok((await go({ signal: stop.signal, looked: () => stop.abort() }).catch((x) => x.name)) === "AbortError" && seen.length === 1, "stopped: nothing more is asked for", seen);
  const [, second] = await (async () => { const all = []; await P.earlier(f, (x) => all.push(x)); return all; })();
  ok(new TextDecoder().decode(await P.readPast(f, second)) === "a.txt in 2", "read as it was then, not as it is now");
  fail = (of) => of === HEX("2") && missing();
  ok(/a part of the saved copy isn't there/.test((await P.readPast(f, second).catch((x) => x)).message), "…a part of it missing: said in words");
  fail = null;
  ok((await P.earlier("/home/me/elsewhere/a.txt", say)) === null && (await P.readPast("/etc/passwd", second).catch((x) => x)) instanceof Error, "a file outside the saved folder: none");
  V[HEX("1")].files = at(20, 3, "symlink");
  ok((await go()) === null && told.join() === "300:5:6,200:2:2", "a link that had its name isn't a version of the file", told);
}
{
  const t = new Date(2026, 11, 4, 9, 5, 7).getTime(), enc = (x) => new TextEncoder().encode(x);
  ok(["notes.txt", "a.tar.gz", "Makefile", ".env"].map((n) => pastName(n, t)).join("|") === "notes 2026-12-04 09.05.07.txt|a.tar 2026-12-04 09.05.07.gz|Makefile 2026-12-04 09.05.07|.env 2026-12-04 09.05.07", "a file downloaded as it was: when is in its name, and its ending stays", pastName("notes.txt", t));
  ok(textOf(enc("ü ∑\n")) === "ü ∑\n" && textOf(enc("a\0b")) === null && textOf(new Uint8Array([0xff, 0xfe, 0x41])) === null && textOf(new Uint8Array(1 << 20).fill(65))?.length === 1 << 20 && textOf(new Uint8Array((1 << 20) + 1).fill(65)) === null, "shown: only what is text, and at most 1 MB");
}
access.row = null; asked = [];
ok((await C.look()) === null && asked.length === 0, "nothing this browser could open: the site isn't asked");
// ---- what the host wrote of its copy
{
  const { sealAbout } = await import("../../../host/src/drive/about.ts");
  const PW = "a password", row = { volume: "v9", password: PW, folder: "", home: "", generation: 0 };
  let kept = { ...row }, H = null;
  const A = { get: async () => ({ ...kept }), saw: async (_h, a) => { kept = { ...kept, generation: Math.max(kept.generation, a.generation), at: a.at }; } };
  const D = hostCopy(HOST, A, load, async () => new Response(JSON.stringify(H)));
  const make = async (snap, generation, time, about = {}, of = {}) => ({ snapshot: HEX(snap), generation, time, index: [HEX("b")], about: await sealAbout(of.password ?? PW, { host: of.host ?? HOST, snapshot: HEX(of.snap ?? snap) }, { name: "lab box", folder: "/home/me/proj", home: "/home/me", generation, at: time * 1000, ...about }) });
  const first = (H = await make("a", 3, 3000));
  ok((await D.look())?.time === 3_000_000 && D.home() === "/home/me" && D.about()?.name === "lab box" && kept.at === 3_000_000 && kept.generation === 3, "opened with the password alone: whose it is and where its files go, from the copy itself", [kept, D.about()]);
  H = await make("c", 4, 4000, { folder: "/home/me/other", name: "lab two" });
  await D.look();
  ok((await D.list("/home/me")).map((e) => e.name).join() === "other" && D.about().name === "lab two", "another folder and name since: followed");
  H = first;
  ok((await D.look()) === null && D.older() && D.home() === null, "an older one after it: none, and told to be older");
  H = { ...first, generation: 9 };
  ok((await D.look()) === null && !D.older(), "its number changed: none");
  H = { ...(await make("d", 9, 9000)), about: first.about };
  ok((await D.look()) === null, "what was written of another version: none");
  H = await make("d", 9, 9000, {}, { snap: "f" });
  ok((await D.look()) === null, "…also of one with the same number");
  H = await make("d", 9, 9000, {}, { host: "z".repeat(26) });
  ok((await D.look()) === null, "…or of another host's copy: none");
  H = { ...(await make("d", 9, 9000)), about: undefined };
  ok((await D.look()) === null && D.older() === "unsaid", "nothing written, and where its files go isn't known: none, and why", D.older());
  { // (its host may be gone: the person's yes shows it, from its own top, and nothing of it is remembered)
    const D = hostCopy(HOST, A, load, async () => new Response(JSON.stringify(H))); await D.look(); const before = JSON.stringify(kept), x = D.asks(); D.yes(x.snapshot); const l = await D.look(), top = (await D.list("/"))?.map((e) => e.name).join();
    ok(x.unsaid === true && l?.time > 0 && D.home() === "/" && top && D.about() === null && JSON.stringify(kept) === before, "…the person's yes opens it, from its own top, and nothing of it is kept as seen", [x, l, D.home(), top, kept]);
    H = { ...(await make("e", 10, 9500)), about: undefined }; ok((await D.look()) === null && D.older() === "unsaid" && D.asks().snapshot === HEX("e"), "…another one after it is asked about again", D.asks());
    H = { ...H, about: "x".repeat(40) }; ok((await D.look()) === null && !D.asks(), "one whose word on itself doesn't open is no such copy: never offered", D.asks()); D.yes("");
  }
  H = await make("d", 9, 3500);
  ok((await D.look()) === null && D.older(), "a later number and an earlier time: older");
  kept = { ...kept, volume: "v10", generation: 0 };
  H = await make("e", 1, 3900);
  ok((await D.look()) === null && D.older(), "another copy of the same host's, from before the one seen last: older");
  H = await make("e", 1, 5000);
  ok((await D.look())?.time === 5_000_000 && !D.older(), "(and one from after it opens)");
  // (a paired host's: where its files go is known here, so a copy an older host wrote opens)
  kept = { volume: "v11", password: PW, folder: "/home/me/proj", home: "/home/me", generation: 1 };
  A.saw = async (_h, a) => { kept = { ...kept, generation: a.generation, at: a.at, ...(a.about ? { about: true } : {}) }; };
  const plain = async (snap, n, t) => ({ ...(await make(snap, n, t)), about: undefined });
  H = await plain("a", 2, 6000);
  ok((await D.look())?.time === 6_000_000 && !kept.about, "a paired host's, with nothing written in it: an older host's, shown");
  H = await make("b", 3, 7000); await D.look();
  ok(kept.about === true && D.about()?.name === "lab box", "one that says whose it is: remembered", kept);
  H = await plain("c", 4, 8000);
  ok((await D.look()) === null && kept.generation === 3 && D.older() === "unsaid", "…then one that doesn't, its host put back to an older version: not opened, whatever its number, and why", [kept, D.older()]);
  ok((await hostCopy(HOST, A, load, async () => new Response(JSON.stringify(H))).look()) === null, "…nor on a later visit");
  { const row = kept; kept = null; A.get = async () => kept && { ...kept }; ok((await D.look()) === null && !D.older(), "nothing opens it here any more: none, and no reason from before", D.older()); kept = row; }
  H = await make("b", 3, 7000);
  ok((await D.look())?.time === 7_000_000 && !D.older(), "(the one before it opens still)");
  D.forget();
  ok(D.home() === null && D.about() === null && (await D.list("/home/me/proj")) === null && (await D.look())?.time === 7_000_000, "let go: nothing is held; looked at anew, it opens");
  let answer; const E = hostCopy(HOST, A, load, () => new Promise((r) => (answer = r))), l = E.look().then(() => "came", (e) => e.message);
  await new Promise((r) => setTimeout(r, 5)); E.forget(); answer(new Response(JSON.stringify(H)));
  ok(/isn't open here/.test(await l) && E.home() === null, "…while the site was being asked: its answer opens nothing", await l);
}
done();
