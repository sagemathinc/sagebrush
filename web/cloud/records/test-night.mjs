// ci: web-sync.1 order=17
// One night of the records, with stand-ins (night.ts, signed.ts): the order of the reads, what is signed, and what is refused.
//   node --test web/cloud/records/test-night.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { LIST_MOST, OTHER, OURS, SITE, V1, V2, V9, decrypt, encrypt, good, lock, nextNumber, night, nightLines, nightList, nightsIn, open, raiseNumber, reader, sign, site, store } from "./rig.mjs";

/** What a night holds: { "own:a": { volumes: [[…]] } } */
async function held(st, number = 1, more) {
  const out = {}; let t;
  for await (const { from, line } of nightLines(reader(st, more), number)) { const l = JSON.parse(line); if (Array.isArray(l)) out[from][t].push(l); else if (l.table) (out[from] ??= {})[t = l.table] = []; }
  return out;
}

test("a night: every account, volume and the database are there, and nothing can be read in the store", async () => {
  const s = site(), st = store(); await s.account("ann", [V1, V2]); await s.account("ben");
  const r = await night(s, st, { partBytes: 500 });
  assert.equal(r.number, 1); assert.ok(r.list.parts.length > 5);
  const h = await held(st);
  assert.deepEqual(Object.keys(h), ["own:ann", `vol:${V1}`, `vol:${V2}`, "acct:ann", "own:ben", "acct:ben", "db:share"]); assert.deepEqual(r.list.between, []);
  const ben = r.list.things.find((t) => t.what === "own:ben").tables; assert.deepEqual([ben.meta, ben.volumes], [0, 0]); assert.equal(r.list.things.at(-1).tables.accounts, 2);
  assert.deepEqual(h["db:share"].accounts.map((a) => a[1]), ["ann@example.org", "ben@example.org"]); assert.deepEqual([0, 6].map((i) => h["acct:ann"].e2e_volume_wraps[0][i]), [V1, { b64: "AQID" }]);
  assert.equal([...st.at.keys()].at(-1), "night/000000000001/list.age"); assert.ok(![...st.at].some(([n, b]) => /ann|vvv/.test(n) || ["ann@example.org", V1, "CREATE TABLE"].some((x) => b.includes(x))));
  assert.equal((await night(s, st)).number, 2);
});
test("a volume made while its account is read: each step of it by its own name", async () => {
  const at = async (when, f, before = async () => {}) => { const s = site(async (what, s) => { if (what === when) await f(s); }), st = store(); await s.account("ann", [V1]); await before(s); const { list } = await night(s, st); return { list, h: await held(st) }; };
  const why = (why) => [{ what: `vol:${V9}`, why }], all = (s) => s.volume("ann", V9);
  // (made after the account's list was read: only its key is there)
  for (const when of ["own:ann", `vol:${V1}`]) { const { list, h } = await at(when, all); assert.deepEqual(list.between, why("made"), when); assert.ok(!h[`vol:${V9}`]); }
  assert.deepEqual((await at("acct:ann", all)).list.between, []);
  // (its row is there; the volume isn't yet, is without its key yet, or all of it came in time)
  const row = (s) => s.begin("ann", V9), made = async (s) => { await row(s); await s.create("ann", V9); };
  assert.deepEqual((await at("", all, row)).list.between, why("being made")); assert.deepEqual((await at("acct:ann", (s) => s.create("ann", V9), row)).list.between, why("being made"));
  // (a creation that was cut short, with a sweep that is still deciding on it)
  assert.deepEqual((await at("own:ann", (s) => { s.look(V9); s.objects.get(`vol:${V9}`).exec("INSERT INTO meta VALUES ('deleting', 'deciding')"); }, row)).list.between, why("being made"));
  assert.deepEqual((await at("own:ann", (s) => s.create("ann", V9), row)).list.between, why("without its key")); assert.deepEqual((await at("acct:ann", (s) => s.key("ann", V9), made)).list.between, why("without its key"));
  assert.deepEqual((await at("own:ann", async (s) => { await s.create("ann", V9); await s.key("ann", V9); }, row)).list.between, []);
});
test("a volume that is deleted: gone, whenever that was seen, with its record kept and its keys taken", async () => {
  // (before the night; begun and not done; done between the list and the volume; begun before and done after the volume was read; all of it after)
  const cases = [["", null, (s) => s.remove("ann", V1)], ["", null, (s) => s.removing("ann", V1)], ["own:ann", (s) => s.remove("ann", V1)], [`vol:${V1}`, (s) => s.removed("ann", V1), (s) => s.removing("ann", V1)], [`vol:${V1}`, (s) => s.remove("ann", V1)]];
  for (const [i, [when, f, before]] of cases.entries()) {
    const s = site(async (what, s) => { if (what === when) await f(s); }), st = store(); await s.account("ann", [V1, V2]); await before?.(s);
    const { list } = await night(s, st), h = await held(st);
    assert.deepEqual(list.between, [{ what: `vol:${V1}`, why: "gone" }], `case ${i}`); assert.ok(h[`vol:${V2}`]); assert.deepEqual(h[`vol:${V1}`].meta.some(([k]) => k === "deleting"), i < 4); assert.ok(h[`vol:${V1}`].meta.some(([k]) => k === "owner"));
    assert.deepEqual(h["acct:ann"].e2e_volume_wraps.map((w) => w[0]), i === 1 ? [V1, V2] : [V2]); assert.deepEqual(h["acct:ann"].e2e_volumes_gone.map((g) => g[0]), i === 1 ? [] : [V1]);
  }
  // (a sweep that hasn't decided removes nothing; a volume that should be there and has no record is said to be so)
  for (const [q, why] of [["INSERT INTO meta VALUES ('deleting', 'deciding')", null], ["DELETE FROM meta", "without its record"]]) {
    const s = site(), st = store(); await s.account("ann", [V1]); s.objects.get(`vol:${V1}`).exec(q);
    assert.deepEqual((await night(s, st)).list.between, why ? [{ what: `vol:${V1}`, why }] : []); await held(st);
  }
});
test("an account closed while the others are read isn't in the database", async () => {
  const s = site((what, s) => { if (what === "acct:ann") s.close("ann"); }), st = store(); await s.account("ann"); await s.account("ben");
  const { list } = await night(s, st), h = await held(st);
  assert.ok(h["acct:ann"]); assert.deepEqual(h["db:share"].accounts.map((a) => a[0]), ["ben"]); assert.deepEqual(list.between, [{ what: "acct:ann", why: "gone" }]);
});
test("a document made after they were listed, one deleted, an account made, a key that isn't there: each is named", async () => {
  let s, st, list;
  s = site((what, s) => { if (what === "documents:ann") s.document("ann", "d2"); }); st = store(); await s.account("ann"); s.document("ann", "d1");
  ({ list } = await night(s, st)); assert.deepEqual(list.between, [{ what: "doc:ann:d2", why: "made" }]); const h = await held(st); assert.deepEqual([h["doc:ann:d1"].meta, h["doc:ann:d2"].meta], [[["epoch", "1"]], [["epoch", "1"]]]);
  s = site((what, s) => { if (what === "documents:ann") s.objects.get("acct:ann").exec("UPDATE docs SET deleted = 1"); }); st = store(); await s.account("ann"); s.document("ann", "d1");
  assert.deepEqual((await night(s, st)).list.between, [{ what: "doc:ann:d1", why: "gone" }]); await held(st);
  s = site((what, s) => { if (what === "own:ben") return s.account("eve"); }); st = store(); await s.account("ben");
  assert.deepEqual((await night(s, st)).list.between, [{ what: "acct:eve", why: "made" }]); await held(st);
  s = site(); st = store(); await s.account("ann", [V1]); s.objects.get("acct:ann").exec("DELETE FROM e2e_volume_wraps");
  assert.deepEqual((await night(s, st)).list.between, [{ what: `vol:${V1}`, why: "without its key" }]); await held(st);
});
test("a read that ends too soon or says other than it holds, and no share database: the night doesn't count", async () => {
  const cut = [(l) => l.slice(0, 1), (l) => l.slice(0, -1), (l) => l.slice(0, -2), (l) => l.filter((x) => !x.startsWith("[")), (l) => [l.at(-1)], () => [], () => ['{"whole":[]}'], (l) => [...l, l[0]], (l) => l.map((x) => (x.startsWith("[") ? x.replace("[", "[1,") : x)), (l) => ["", ...l]];
  for (const [i, f] of cut.entries()) {
    const s = site(), st = store(), was = s.source.read; await s.account("ann");
    s.source.read = async function* (what) { const l = []; for await (const x of was(what)) l.push(x); yield* what === "db:share" ? f(l) : l; };
    await assert.rejects(night(s, st), /doesn't count: one db: couldn't be read whole/, `cut ${i}`); assert.ok(!st.at.has("night/000000000001/list.age"));
  }
  const s = site(), st = store(); await assert.rejects(night(s, st, { databases: [] }), /without the share database/); await assert.rejects(night(s, st, { databases: ["fleet"] }), /without the share database/); assert.equal(st.at.size, 0);
});
test("whatever fails outside, the error is in our own words", async () => {
  const no = async () => { throw new Error("MARKER ann@example.org"); };
  const cases = [(s) => { s.source.accounts = no; }, (s) => { s.source.documents = no; }, (s) => { s.source.hash = no; }, (s) => { s.source.read = async function* () { throw new Error("MARKER"); }; }, (s, st) => { st.add = no; },
    (s) => { s.db = { prepare: () => { throw new Error("MARKER"); } }; }, () => ({ lock: { ...lock, encrypt: no } }), () => ({ signingKey: "MARKER" }),
    (s, st) => { const add = st.add; st.add = async (n, b) => { if (n.endsWith("list.age")) throw new Error("MARKER"); await add.call(st, n, b); }; },
    (s, st) => { let n = 0; return { lock: { ...lock, encrypt: (r, b) => (n++ ? no() : encrypt(r, b)) } }; }];
  for (const [i, f] of cases.entries()) {
    const s = site(), st = store(); await s.account("ann"); const more = f(s, st) ?? {};
    await assert.rejects(night(s, st, more), (e) => /^the night doesn't count: /.test(e.message) && !/MARKER|ann/.test(e.stack + (e.cause ?? "")), `case ${i}`); assert.ok(![...st.at.keys()].some((n) => n.endsWith("list.age")));
  }
});
test("the reader too: what the store, the decryption or the hash says isn't passed on", async () => {
  const no = async () => { throw new Error("MARKER ann@example.org"); }, s = site(), st = store(); await s.account("ann", [V1]); await night(s, st, { partBytes: 500 });
  const only = (name) => ({ ...st, get: (n, most) => (n.endsWith(name) ? no() : st.get(n, most)) }), LIST = "list.age", PART = "part-000002.age";
  const cases = [[{ store: only(LIST) }, /list\.age couldn't be read from the store/], [{ store: only(PART) }, /part-000002\.age couldn't be read from the store/], [{ hash: no }, /an account's hash couldn't be made/], [{ hash: () => { throw new Error("MARKER"); } }, /hash couldn't be made/], [{ decrypt: no }, /can't be decrypted/]];
  for (const [i, [more, says]] of cases.entries()) await assert.rejects(held(st, 1, more), (e) => says.test(e.message) && !/MARKER|example\.org/.test(e.stack + (e.cause ?? "")), `case ${i}`);
  // (a list of ours that isn't one: nothing of it is quoted)
  st.took.set("night/000000000001/list.age", new Date(0)); st.at.set("night/000000000001/list.age", await encrypt("", await sign(OURS.key, { v: 1, kind: "night", site: SITE, at: new Date(0).toISOString(), number: 1 }, "MARKER"))); await assert.rejects(held(st), (e) => /isn't a list/.test(e.message) && !/MARKER/.test(e.stack));
});
test("the list stored and its answer lost: it counts; when that can't be seen, it says so; another in its place: refused", async () => {
  const lost = (st, get) => { const add = st.add; st.add = async (n, b) => { await add.call(st, n, b); if (n.endsWith("list.age")) throw new Error("MARKER"); }; if (get) st.get = get; return st; };
  let st = lost(store()); assert.equal((await night(site(), st)).number, 1); await held(st);
  await assert.rejects(night(site(), lost(store(), async () => { throw new Error("MARKER"); })), /^NightError: it isn't known whether night 1 counts: its list may have been stored$|^Error: it isn't known whether night 1 counts: its list may have been stored$/);
  st = store(); await assert.rejects(night(site((what) => st.at.set("night/000000000001/list.age", Buffer.from("x"))), st), /another list lies in the place/);
});
test("refused by the reader: a signed list that names a thing, a table or a row more or less than its parts hold, or hides what is between", async () => {
  const s = site((what, s) => { if (what === "own:ann") return s.volume("ann", V9); }), st = store(); await s.account("ann", [V1]); await night(s, st); const { list, at } = await nightList(reader(st), 1);
  const again = async (f) => { const l = structuredClone(list); f(l); const x = store(); for (const [n, b] of st.at) x.at.set(n, b); x.at.set("night/000000000001/list.age", await encrypt("", await sign(OURS.key, { v: 1, kind: "night", site: SITE, at, number: 1 }, JSON.stringify(l)))); return held(x); };
  await again(() => {}); await assert.rejects(again((l) => l.things.pop()), /has no share database/);
  for (const f of [(l) => l.things.pop(), (l) => l.things.shift(), (l) => l.things.push({ what: "vol:v7", tables: {} }), (l) => { l.things.at(-1).tables.accounts = 0; }, (l) => { delete l.things.at(-1).tables.grants; }, (l) => { l.between = []; }, (l) => l.between.push({ what: "vol:v7", why: "gone" }), (l) => l.parts.pop()]) await assert.rejects(again(f), /list says|isn't whole|no share database/);
});
test("another public key: nothing is read, nothing written, no number used", async () => {
  const s = site(), st = store(); await s.account("ann");
  await assert.rejects(night(s, st, { lock: { ...lock, recipient: "public-2" } }), /public key isn't the one/);
  assert.deepEqual([s.log, st.at.size, s.share.prepare("SELECT * FROM meta").all().length], [[], 0, 0]);
});
test("one thing that can't be read or stored, or has a table without a mark: no list, so the night doesn't count; the error names nobody", async () => {
  const breaks = [(s) => { s.objects.delete(`vol:${V1}`); }, (s) => { s.objects.get(`vol:${V1}`).exec("CREATE TABLE new_thing (secret)"); }];
  for (const b of breaks) {
    const s = site(), st = store(); await s.account("ann", [V1]); b(s);
    await assert.rejects(night(s, st), (e) => /doesn't count: one vol: /.test(e.message) && !e.cause && !/vvv|ann|new_thing/.test(e.message + (e.cause ?? "")));
    assert.ok(![...st.at.keys()].some((n) => n.endsWith("list.age"))); await assert.rejects(nightList(reader(st), 1), /never finished/);
  }
  const s = site(), st = store((n) => n.endsWith("part-000002.age")); await s.account("ann", [V1]);
  await assert.rejects(night(s, st, { partBytes: 200 }), /doesn't count/); assert.ok(![...st.at.keys()].some((n) => n.endsWith("list.age")));
});

test("refused: a night signed by another key, a night of dev as production's, a running list as a night, one moved to a newer number", async () => {
  const s = site(), st = store(); await s.account("ann"); await night(s, st, { signingKey: OTHER.key });
  await assert.rejects(held(st), /not signed by a key of this site's/);
  const d = store(); await night(site(), d, { site: "https://dev.records.example" });
  await assert.rejects(held(d), /of https:\/\/dev\.records\.example, not of/);
  const put = async (text) => { const x = store(); await x.add("night/000000000001/list.age", await encrypt("", Buffer.from(text))); return x; };
  await assert.rejects(held(await put(await sign(OURS.key, { v: 1, kind: "standing", site: SITE, at: new Date(0).toISOString(), number: 1 }, "{}"))), /signed as "standing"/);
  await assert.rejects(held(await put('{"parts":[]}')), /not a signed list/);
  const m = store(); await night(site(), m); m.at.set("night/000000000007/list.age", m.at.get("night/000000000001/list.age"));
  await assert.rejects(held(m, 7), /list of night 1 lies in the folder of night 7/);
});
test("refused: a true list with a part exchanged, changed, cut or taken away", async () => {
  const s = site(), st = store(); await s.account("ann", [V1]); const { list } = await night(s, st, { partBytes: 500 }), [a, b] = list.parts, was = new Map(st.at);
  const bad = async (f) => { st.at.clear(); for (const [n, x] of was) st.at.set(n, x); f(); await assert.rejects(held(st), /isn't the one its list names/); };
  await bad(() => st.at.set(a.name, was.get(b.name))); await bad(() => st.at.delete(b.name)); await bad(() => st.at.set(a.name, was.get(a.name).subarray(1)));
  const other = await encrypt("", Buffer.from("x".repeat(a.bytes - 28))); assert.equal(other.length, a.bytes); await bad(() => st.at.set(a.name, other));
  await bad(() => { const x = Buffer.from(was.get(b.name)); x[20] ^= 1; st.at.set(b.name, x); });
});
test("a signature holds each word of the head, and the text; nothing is read before it is checked", async () => {
  const head = { v: 1, kind: "night", site: SITE, at: "2026-01-02T03:04:05.678Z", number: 41 }, text = '\ufeff{"a":1}\n\n"b"', made = Buffer.from(await sign(OURS.key, head, text)), want = { kind: "night", site: SITE }, keys = [good(OURS.pub)];
  assert.deepEqual(await open(keys, want, made), { ...head, text });
  for (const [a, b] of [["05.678", "06.678"], ["\n41\n", "\n42\n"], ["\n41\n", "\n041\n"], ['{"a":1}', '{"a":2}'], ['"b"', '"b"\n'], ["-v1", "-v2"], ["\nnight", "\nstanding"]]) { const x = made.toString().replace(a, b); assert.notEqual(x, made.toString()); await assert.rejects(open(keys, want, Buffer.from(x)), /not signed by/); }
  for (const x of [Buffer.alloc(0), made.subarray(0, 88), made.subarray(1), Buffer.from("x" + made), Buffer.from('{"v":1}\n')]) await assert.rejects(open(keys, want, x), /not a signed list/);
  // (bytes that are no text, or a head of another form: refused after the signature, and only then looked at)
  const k = await crypto.subtle.importKey("pkcs8", Buffer.from(OURS.key, "base64"), "Ed25519", false, ["sign"]), raw = async (body) => Buffer.concat([Buffer.from(Buffer.from(await crypto.subtle.sign("Ed25519", k, body)).toString("base64") + "\n"), body]);
  assert.deepEqual(await open(keys, want, await raw(made.subarray(89))), { ...head, text });
  for (const [a, b] of [["\n41\n", "\n041\n"], ["\n41\n", "\n0\n"], ["-v1", "-v2"], ["https://", "http://"], ["05.678Z", "05Z"], ["\nnight", "\nweek"]]) await assert.rejects(open(keys, want, await raw(Buffer.from(made.subarray(89).toString().replace(a, b)))), /malformed head/);
  await assert.rejects(open(keys, want, await raw(Buffer.from([0xff])))); await assert.rejects(open([], want, made), /not signed by/);
  // (each of the copier's words begins with a name of its own, and under another's it's nothing)
  const names = { night: "sagebrush-records-v1", copied: "sagebrush-copy-has-night-v1", here: "sagebrush-copy-has-folder-v1" };
  for (const [kind, name] of Object.entries(names)) {
    const b = Buffer.from((await sign(OURS.key, { ...head, kind }, text)).subarray(89)).toString(); assert.ok(b.startsWith(`${name}\n${kind}\n`)); assert.equal((await open(keys, { ...want, kind }, await raw(Buffer.from(b)))).text, text);
    for (const other of Object.values(names)) if (other !== name) await assert.rejects(open(keys, { ...want, kind }, await raw(Buffer.from(b.replace(name, other)))), /malformed head/);
  }
  await assert.rejects(sign(OURS.key, { ...head, site: SITE + "\nx" }, text), /malformed head/);
});
test("the site's keys: after a restore the first night of the new one is accepted, and the old one's nights as far as it was good", async () => {
  const s = site(), st = store(), at = (t) => ({ now: () => new Date(t) }), D = ["2026-01-01T03:00:00.000Z", "2026-01-02T03:00:00.000Z", "2026-01-05T03:00:00.000Z"], END = "2026-01-03T00:00:00.000Z"; await s.account("ann");
  await night(s, st, at(D[0])); await night(s, st, at(D[1])); await night(s, st, { ...at(D[2]), signingKey: OTHER.key });
  const keys = [good(OURS.pub, { at: END, night: 2, standing: 9 }), good(OTHER.pub, null, END)];
  for (const n of [1, 2, 3]) assert.ok((await held(st, n, { keys }))["acct:ann"], `night ${n}`);
  await assert.rejects(held(st, 3, { keys: keys.slice(0, 1) }), /not signed by/);
  // (a time after its end is refused by itself, whatever its number)
  await assert.rejects(open([good(OURS.pub, { at: END, night: 9, standing: 9 })], { kind: "night", site: SITE }, await sign(OURS.key, { v: 1, kind: "night", site: SITE, at: D[2], number: 3 }, "{}")), /had ended/);
  // (whoever has the old key now: with a true time, with an earlier one; and the new key before its time)
  const forged = async (t, more) => { const x = store(); for (const [n, b] of st.at) if (!n.startsWith("night/000000000003")) x.at.set(n, b); s.share.exec("UPDATE meta SET v = '2' WHERE k = 'records_night'"); await night(s, x, { ...at(t), ...more }); return held(x, 3, { keys }); };
  await assert.rejects(forged(D[2]), /had ended/); await assert.rejects(forged(D[1]), /had ended/); await assert.rejects(forged(D[1], { signingKey: OTHER.key }), /wasn't good then/); await forged(D[2], { signingKey: OTHER.key });
});
test("larger than it may be, in the store or decrypted: refused, before it's looked at", async () => {
  const s = site(), st = store(); await s.account("ann"); const { list } = await night(s, st), asked = [];
  await held(st, 1, { store: { ...st, get: (n, most) => { asked.push([n, most]); return st.get(n, most); } } }); assert.deepEqual(asked, [["night/000000000001/list.age", LIST_MOST], ...list.parts.map((p) => [p.name, p.bytes])]);
  const big = { subarray: () => assert.fail("looked at"), length: LIST_MOST + 1 }; await assert.rejects(held(st, 1, { store: { ...st, get: async () => big } }), /list\.age is larger than it may be/);
  await assert.rejects(held(st, 1, { decrypt: async (b, most) => { assert.equal(most, b.length); return new Uint8Array(b.length + 1); } }), /list\.age is larger than it may be/);
  await assert.rejects(night(s, st, { lock: { ...lock, encrypt: async (r, b) => (b.includes(10) && Buffer.from(b).includes("sagebrush-records-v1") ? big : encrypt(r, b)) } }), /its list is larger than a restore opens/); assert.ok(!st.at.has("night/000000000002/list.age"));
});
test("the database put back to an earlier day: no number is signed again until it's raised; a night begun has used its own", async () => {
  const s = site(), st = store(); await s.account("ann"); for (let i = 0; i < 4; i++) await night(s, st);
  st.at.delete("night/000000000004/list.age"); s.share.exec("UPDATE meta SET v = '2' WHERE k = 'records_night'"); const was = st.at.size, read = s.log.length;
  for (const n of [3, 4]) await assert.rejects(night(s, st), (e) => e.person === true && e.message.includes(`its number, ${n}, isn't above the newest one's, 4. A person must look today: if the database was put back`)); assert.deepEqual([st.at.size, s.log.length], [was, read]);
  // by the newest list that opens, 3's: number 4 was used up by a night that has none
  s.share.exec("UPDATE meta SET v = '1' WHERE k = 'records_night'"); const three = await nightList(reader(st), 3); await raiseNumber(s.db, three); await assert.rejects(night(s, st), /its number, 4,/); assert.equal((await night(s, st)).number, 5); await held(st, 5);
  // (it lowers none, and mends a spoiled one)
  await raiseNumber(s.db, three); assert.equal(await nextNumber(s.db, "night"), 6); for (const v of ["x", "", "1e9"]) { s.share.prepare("UPDATE meta SET v = ? WHERE k = 'records_night'").run(v); await raiseNumber(s.db, await nightList(reader(st), 5)); assert.equal(await nextNumber(s.db, "night"), 6); }
  const e = site(); await raiseNumber(e.db, three); assert.equal(await nextNumber(e.db, "night"), 4);
  await assert.rejects(night(s, st, { store: { ...st, names: async () => { throw new Error("MARKER"); } } }), (e) => /couldn't be listed/.test(e.message) && !/MARKER/.test(e.stack));
  // (what a restore says of them)
  assert.deepEqual(nightsIn([...st.at.keys(), "night/000000000009/part-000001.age", "standing/000000000050.age", "night/x"]), { listed: [5, 3, 2, 1], begun: [9, 4], missing: 3 }); assert.deepEqual(nightsIn([]), { listed: [], begun: [], missing: 0 });
});
test("a number is raised only by a list that was opened: not by a name that somebody put there, a number, or what looks like a list", async () => {
  const s = site(), st = store(); await s.account("ann"); await night(s, st); const said = await nightList(reader(st), 1), v = () => s.share.prepare("SELECT v FROM meta WHERE k = 'records_night'").get().v;
  st.at.set("night/000000000900/list.age", await encrypt("", Buffer.from("x"))); await assert.rejects(nightList(reader(st), 900)); await assert.rejects(night(s, st), (e) => e.person === true && /if not, somebody else may have put 900 there/.test(e.message)); const was = v();
  for (const no of [900, "900", null, undefined, { ...said, number: 900 }, { ...said }, { kind: "night", number: 900 }]) await assert.rejects(raiseNumber(s.db, no), /only by a list that was opened, and is signed/);
  // (nor by what was written into it since it was opened)
  said.number = 900; said.kind = "standing"; await raiseNumber(s.db, said); assert.equal(v(), was); assert.ok(!s.share.prepare("SELECT 1 FROM meta WHERE k = 'records_standing'").get());
  // what ends by itself needs nobody: another night is being written
  s.share.exec("INSERT INTO meta (k, v) VALUES ('records_night_writer', '99999999999999')"); await assert.rejects(night(s, st), (e) => e.person === false && /another one is being written/.test(e.message));
});
/** What is really signed while f runs: "night 3", in order */
async function signing(f) {
  const was = crypto.subtle.sign, out = []; crypto.subtle.sign = function (how, k, b) { const [, kind, , , n] = Buffer.from(b).toString().split("\n"); out.push(`${kind} ${n}`); return was.call(crypto.subtle, how, k, b); };
  try { await f(); } finally { crypto.subtle.sign = was; }
  return out;
}
/** f, held up where it calls `wait` */
const heldUp = (f) => { let go, there; const wait = new Promise((r) => (go = r)), asked = new Promise((r) => (there = r)), done = f(() => { there(); return wait; }); done.catch(() => {}); return { done, asked, go }; };
test("two nights: one at a time; one that was overtaken signs nothing, wherever it stood still", async () => {
  const WRITER = "UPDATE meta SET v = '1' WHERE k = 'records_night_writer'", late = /^(Night)?Error: the night doesn't count: (another one was begun meanwhile|it took too long, and another one may have been begun)$/;
  // (in its reads; and in the last look at the store, or in the encryption after it was signed: there it had just taken the place anew, so only time can end it)
  for (const [where, order] of [["accounts", ["night 2", "night 4"]], ["names", ["night 2", "night 4"]], ["encrypt", ["night 1", "night 2", "night 4"]]]) {
    const s = site(), st = store(), now = Date.now; await s.account("ann"); let looks = 0, ran;
    assert.deepEqual(await signing(async () => {
      const first = heldUp((wait) => night({ ...s, source: { ...s.source, accounts: async () => { if (where === "accounts") await wait(); return s.source.accounts(); } } }, { ...st, names: async (p) => { const l = await st.names(p); if (where === "names" && ++looks === 2) await wait(); return l; } },
        { lock: { ...lock, encrypt: async (r, b) => { if (where === "encrypt" && Buffer.from(b).includes("sagebrush-records-v1")) await wait(); return encrypt(r, b); } } }));
      await first.asked; await assert.rejects(night(s, st), /another one is being written/);
      try {
        // (its time runs out: in the database, and by the clock)
        s.share.exec(WRITER); const t = now(); Date.now = () => t + 11 * 60_000;
        ran = await night(s, st); assert.equal(ran.number, 2); first.go(); await assert.rejects(first.done, late, where); assert.ok(!st.at.has("night/000000000001/list.age"));
      } finally { Date.now = now; }
      // (the place is given back, after a failure too)
      await assert.rejects(night(s, st, { signingKey: "x" }), /couldn't be signed/); assert.equal((await night(s, st)).number, 4);
    }), order, where);
    await held(st, 2); await held(st, 4);
  }
});
test("a newer night that came into the store while one was read: that one isn't signed", async () => {
  const s = site((what) => { if (what === "acct:ann") st.at.set("night/000000000008/part-000001.age", Buffer.from("x")); }), st = store(); await s.account("ann");
  assert.deepEqual(await signing(() => assert.rejects(night(s, st), (e) => e.person === true && /its number, 1, isn't above the newest one's, 8/.test(e.message))), []); assert.ok(!st.at.has("night/000000000001/list.age"));
});
test("the number only grows, also for two at once", async () => {
  const { db, share } = site(); assert.deepEqual(await Promise.all([nextNumber(db, "night"), nextNumber(db, "night"), nextNumber(db, "night")]), [1, 2, 3]);
  share.exec("UPDATE meta SET v = '99' WHERE k = 'records_night'"); assert.equal(await nextNumber(db, "night"), 100);
  for (const v of ["x", "", "1e9", "-5"]) { share.prepare("UPDATE meta SET v = ? WHERE k = 'records_night'").run(v); await assert.rejects(nextNumber(db, "night"), /no number/); }
});

test("a night that the store took more than a day from its signed time isn't used; one that took more than a day isn't signed", async () => {
  const s = site(), st = store(); await s.account("ann"); const { at } = await night(s, st), list = "night/000000000001/list.age", t = Date.parse(at), DAY = 86_400_000;
  for (const d of [DAY, -DAY]) { st.took.set(list, new Date(t + d)); await nightList(reader(st), 1); }
  for (const d of [DAY + 1, -DAY - 1]) { st.took.set(list, new Date(t + d)); await assert.rejects(nightList(reader(st), 1), /more than a day apart/); await assert.rejects(held(st), /more than a day apart/); }
  const took = async (ms) => { let n = 0; const st = store(); await night(s, st, { now: () => new Date(t + (n++ ? ms : 0)) }); return st; };
  await took(DAY); await assert.rejects(took(DAY + 1), /the night doesn't count: it took more than a day/);
});
