// ci: web-sync.1 order=65 runner=bun
// The account's list of hosts (web/workspace/account-list.ts): its form and bounds, how two browsers' changes become one
// (a host removed while another browser is away, both changing the order at once, one paired again since), who added a
// host, and moving one.
//   bun web/workspace/test-account-list.mjs
import { emptyList, HOST_ENTRY_LABEL, hostEntryText, inOrder, LIST, listName, mergeLists, moveIn, NewerList, readList, sameList, SIGNER_ENTRY_LABEL, signerEntryText, writeList } from "./account-list.ts";
import { LABELS } from "./e2e/labels.ts";
import { RECORD_MAX, RECORD_OVERHEAD, RECORD_SIZES } from "./e2e/account-record.mjs";

let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail)?.slice(0, 400) : "")); if (!c) failures++; };
const B32 = "abcdefghijklmnopqrstuvwxyz234567", id = (n) => { let s = ""; for (let i = 0; i < 26; i++) { s = B32[n % 32] + s; n = Math.floor(n / 32); } return s; };
const key = (n) => String(n).padStart(43, "K"), D = id(900), E = id(901);
const host = (n, o = {}) => ({ id: id(n), key: key(n), name: `host ${n}`, relay: "wss://relay.example/r", place: n, at: 1000 + n, by: D, ...o });
const L = (hosts, o = {}) => ({ ...emptyList(), hosts, ...o });
const ids = (l) => inOrder(l).map((h) => h.id), want = (...n) => n.map(id);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- its form
{
  const l = L([host(2), host(1, { port: 4000 })], { here: 1.5, pins: [{ host: id(1), chat: "c-1", at: 5 }], vouchers: [{ host: id(2), to: E, by: D, at: 6, sig: "s".repeat(86) }] });
  const back = readList(writeList(l));
  ok(sameList(l, back) && eq(back.hosts[0], { id: id(1), key: key(1), name: "host 1", relay: "wss://relay.example/r", port: 4000, place: 1, at: 1001, by: D }) && back.here === 1.5 && back.pins.length === 1 && back.vouchers.length === 1, "written and read back whole", back);
  ok(eq([...writeList(L([host(1), host(2)]))], [...writeList(L([host(2), host(1)]))]), "the same list is the same bytes, whatever order it was in");
  ok(sameList(readList(null), emptyList()) && sameList(readList(new Uint8Array(0)), emptyList()), "no data: an empty list");
  const text = (x) => new TextEncoder().encode(typeof x === "string" ? x : JSON.stringify(x)), throws = (x) => { try { readList(text(x)); return null; } catch (e) { return e; } };
  ok(throws("{") && throws([]) && throws({}) && !(throws({}) instanceof NewerList), "data that isn't a list: an error, never an empty list");
  ok(throws({ v: 2, hosts: [] }) instanceof NewerList, "a newer version's: said, and nothing of it read");
  const bad = [{ id: "x" }, { key: "x" }, { name: "" }, { name: "a\nb" }, { name: "a\u202eb" }, { name: "a\u2028b" }, { name: "a\u2029b" }, { name: "x".repeat(81) }, { relay: "https://x" }, { relay: `wss://${"x".repeat(200)}` }, { relay: undefined }, { port: 0 }, { port: 70000 }, { place: null }, { place: 1e300 }, { at: -1 }, { by: "me" }];
  ok(bad.every((o) => eq(ids(readList(text({ v: 1, hosts: [host(1), host(2, o)] }))), want(1))), "a host that isn't one is left out, and the others stay", bad.filter((o) => !eq(ids(readList(text({ v: 1, hosts: [host(1), host(2, o)] }))), want(1))));
  let e = null; try { writeList(L([host(1, { name: "a\nb" })])); } catch (x) { e = x; }
  ok(e && /that host/.test(e.message), "and one that isn't is never written: an error for whoever tries");
  e = null; try { writeList(L([host(1)], { here: 1e15 })); } catch (x) { e = x; }
  ok(e && /that place/.test(e.message) && readList(writeList(L([host(1)], { here: 1e15 - 1 }))).here === 1e15 - 1, "a place past what is read back isn't written either, for the browser's own chats too: never another place in silence", e?.message);
  const odd = readList(text({ v: 1, hosts: [host(1)], pins: [{ host: id(1), chat: "a b", at: 1 }, { host: id(1), chat: "ok", at: 1 }, { host: id(7), chat: "gone", at: 1 }], vouchers: [{ host: id(1), to: E, by: D, at: 1, sig: "short" }, { host: id(7), to: E, by: D, at: 1, sig: "s".repeat(86) }, 5] }));
  ok(eq(odd.pins.map((p) => p.chat), ["ok"]) && odd.vouchers.length === 0, "pins and vouchers likewise, and none of a host that isn't there", odd);
  ok(listName(" a\nb\u202e ") === "a b" && listName("a\u2028b\u2029") === "a b" && listName("") === "a host" && [...listName("\u{1f600}".repeat(200))].length === 80 && readList(writeList(L([host(1, { name: listName("\u{1f600}".repeat(200)) })]))).hosts.length === 1, "any name can be made one the list takes");
}
// ---- its bounds: the largest there can be still fits
{
  const wide = "\u{1f600}".repeat(LIST.name), hosts = Array.from({ length: 60 }, (_, i) => host(i, { name: wide, relay: `wss://${"r".repeat(LIST.relay - 6)}`, port: 65535, place: -(i + 1) / 3, at: 9e15 - i, sig: "s".repeat(86) }));
  const pins = Array.from({ length: 900 }, (_, i) => ({ host: id(20 + (i % 40)), chat: "~".repeat(74) + String(i).padStart(6, "0"), at: 9e15 - 900 + i }));
  const vouchers = Array.from({ length: 900 }, (_, i) => ({ host: id(20 + (i % 40)), to: id(2000 + i), by: D, at: 9e15 - 900 + i, sig: "s".repeat(86) }));
  const signers = Array.from({ length: 200 }, (_, i) => ({ by: id(3000 + i), key: String(i).padStart(87, "S"), at: 9e15 - 200 + i, sig: "s".repeat(86) }));
  const data = writeList(L(hosts, { pins, vouchers, signers })), l = readList(data);
  ok(l.hosts.length === LIST.hosts && l.pins.length === LIST.pins && l.vouchers.length === LIST.vouchers && l.signers.length === LIST.signers && data.length <= RECORD_MAX, `40 hosts, 500 pins, 400 vouchers and 120 signing keys with the longest texts fit the record (${data.length} of ${RECORD_MAX} bytes)`, [l.hosts.length, l.pins.length, l.vouchers.length]);
  ok(l.pins.some((p) => p.at === 9e15 - 1) && !l.pins.some((p) => p.at === 9e15 - 900) && !l.vouchers.some((v) => v.at === 9e15 - 900), "past the bound the oldest pins and vouchers go");
  const usual = writeList(L(Array.from({ length: 40 }, (_, i) => host(i)), { pins: pins.slice(0, 100).map((p, i) => ({ ...p, host: id(i % 40), chat: `c${i}` })) }));
  ok(usual.length + RECORD_OVERHEAD <= RECORD_SIZES[0], `40 hosts and 100 pins are in the smaller size, as none are (${usual.length} bytes)`);
}
// ---- the forty-first
{
  const full = L(Array.from({ length: 40 }, (_, i) => host(i + 1))), mine = L([...full.hosts, host(50, { at: 1 })]);
  const m = mergeLists(full, mine, full);
  ok(m.list.hosts.length === 40 && !m.list.hosts.some((h) => h.id === id(50)) && eq(m.left.map((h) => h.id), want(50)), "a 41st host, though it was paired earlier: not in the account's list, and said; none of the 40 gives way", m.left);
  const less = L(full.hosts.slice(1)), m2 = mergeLists(full, mine, less);
  ok(m2.list.hosts.length === 40 && m2.left.length === 0 && m2.list.hosts.some((h) => h.id === id(50)), "one of the 40 removed elsewhere: there's room for it now");
}
// ---- merging: hosts come and go
{
  const base = L([host(1), host(2), host(3)]);
  const both = mergeLists(base, L([...base.hosts, host(4)]), L([...base.hosts, host(5)])).list;
  ok(eq(ids(both), want(1, 2, 3, 4, 5)), "one paired here, another there: both");
  const away = L([host(1), host(2, { name: "renamed here", place: 9 }), host(3)]);
  ok(eq(ids(mergeLists(base, away, L([host(1), host(3)])).list), want(1, 3)), "removed there while this browser was away: gone here, though it was moved and renamed here");
  ok(eq(ids(mergeLists(base, L([host(1), host(3)]), L([host(1), host(2, { name: "renamed there", place: 9 }), host(3)])).list), want(1, 3)), "…and removed here, whatever was changed there");
  const again = mergeLists(base, L([host(1), host(2, { at: 5000, key: key(77) }), host(3)]), L([host(1), host(3)])).list;
  ok(eq(ids(again), want(1, 2, 3)) && again.hosts.find((h) => h.id === id(2)).key === key(77), "removed there, but paired again here since: it stays, as paired here");
  ok(eq(ids(mergeLists(base, L([host(1), host(3)]), L([host(1), host(2, { at: 5000 }), host(3)])).list), want(1, 2, 3)), "removed here, but paired again there since: it stays");
  ok(eq(ids(mergeLists(null, L([host(1), host(2)]), L([host(2, { place: 0 }), host(3)])).list), want(2, 1, 3)), "a browser's first time: its own hosts are added to the account's, whose order counts");
  const gone = mergeLists(base, L([host(1), host(2), host(3)], { pins: [{ host: id(2), chat: "p", at: 1 }] }), L([host(1), host(3)])).list;
  ok(gone.pins.length === 0, "what was pinned on a host that went goes with it");
}
// ---- merging: keys
{
  const base = L([host(1)]), evil = L([host(1, { key: key(66) })]);
  const m = mergeLists(base, base, evil);
  ok(eq(m.otherKey, [id(1)]), "a host whose key there isn't the one known here: said", m);
  const m2 = mergeLists(null, L([host(1, { at: 7 })]), evil);
  ok(eq(m2.otherKey, [id(1)]), "…also for a browser that never took a list");
  const m3 = mergeLists(base, L([host(1, { key: key(66), at: 7000 })]), base);
  ok(m3.otherKey.length === 0 && m3.list.hosts[0].key === key(66), "paired again here, with the host's new key: that is what the others get", m3);
}
// ---- merging: names, order, pins
{
  const base = L([host(1), host(2), host(3), host(4)]);
  const mine = moveIn(base, id(4), id(1)), theirs = moveIn(base, id(1), id(4));
  const a = mergeLists(base, mine, theirs).list, b = mergeLists(base, theirs, mine).list;
  ok(eq(ids(a), want(4, 2, 3, 1)) && sameList(a, b), "two browsers move different hosts at once: both moves count, and both end with the same order", [ids(a), ids(b)]);
  const x = moveIn(base, id(1), null), y = moveIn(base, id(1), id(3));
  // (y's write comes first; x's browser merges and writes; then y's browser reads that)
  const second = mergeLists(base, x, y).list, first = mergeLists(y, y, second).list;
  ok(eq(ids(second), ids(x)) && sameList(first, second), "the same host moved in both: the later write counts, in both");
  const named = mergeLists(base, L([host(1, { name: "mine" }), host(2), host(3), host(4)]), L([host(1), host(2, { name: "theirs" }), host(3), host(4)])).list;
  ok(named.hosts.find((h) => h.id === id(1)).name === "mine" && named.hosts.find((h) => h.id === id(2)).name === "theirs", "names likewise");
  const P = (...c) => c.map((chat) => ({ host: id(1), chat, at: 1 })), pins = (m, t) => mergeLists({ ...base, pins: P("a", "b") }, { ...base, pins: m }, { ...base, pins: t }).list.pins.map((p) => p.chat).join("");
  ok(pins(P("a", "b", "c"), P("a", "b", "d")) === "abcd" && pins(P("a"), P("a", "b")) === "a" && pins(P("a", "b"), P("b")) === "b" && pins(P("b"), P("a")) === "", "pins: those made in either browser are there, those taken away in either are not");
  ok(mergeLists({ ...base, here: 0 }, { ...base, here: 7 }, { ...base, here: 0 }).list.here === 7 && mergeLists({ ...base, here: 0 }, { ...base, here: 0 }, { ...base, here: 2.5 }).list.here === 2.5 && mergeLists(null, { ...base, here: 7 }, { ...base, here: 2.5 }).list.here === 2.5, "the place of the browser's own chats too");
  ok(mergeLists(null, { ...base, here: 7 }, emptyList()).list.here === 7, "…and as this browser has it, when it brings the first hosts there");
  const V = (at, sig = "s") => [{ host: id(1), to: E, by: D, at, sig: sig.repeat(86) }], vs = (bv, m, t) => mergeLists({ ...base, vouchers: bv }, { ...base, vouchers: m }, { ...base, vouchers: t }).list.vouchers;
  ok(vs(V(1), V(9), V(1))[0].at === 9 && vs(V(1), V(1), V(9))[0].at === 9 && vs(V(1), V(3), V(9))[0].at === 9 && vs(V(5), V(5), V(3))[0].at === 3 && vs(V(5), V(3), V(5))[0].at === 3 && vs(V(1), V(1), []).length === 0 && vs(V(1), [], V(1)).length === 0, "vouchers: the newer of two for one browser, when both changed; else the one that did; used in one browser, gone in all");
  ok(eq(vs(V(1), V(9, "a"), V(9, "b")), vs(V(1), V(9, "b"), V(9, "a"))) && eq(vs(V(1), V(7), V(9)), vs(V(1), V(9), V(7))), "…the same one whichever browser merges, also of two made at one time");
}
// ---- the keys the browsers sign with
{
  const S = (by, n, at = n) => ({ by, key: String(n).padStart(87, "S"), at }), of = (l) => l.signers.map((s) => `${s.by === D ? "D" : s.by === E ? "E" : "?"}${s.at}`).sort().join(), base = L([], { signers: [S(D, 1)] });
  ok(of(mergeLists(base, L([], { signers: [S(D, 1), S(D, 2)] }), L([], { signers: [S(D, 1), S(E, 3)] })).list) === "D1,D2,E3" && of(mergeLists(base, base, L([])).list) === "", "signing keys: those added in either browser are there; one taken out in one is gone");
  ok(sameList(readList(writeList(base)), base) && of(readList(new TextEncoder().encode(JSON.stringify({ v: 1, hosts: [], here: 0, pins: [], vouchers: [], signers: [S(D, 1), { ...S(D, 2), key: "short" }, { ...S(D, 3), by: "x" }] })))) === "D1" && readList(new TextEncoder().encode('{"v":1,"hosts":[]}')).signers.length === 0, "…read as they were written; one that isn't a key is left out, and a list without any has none");
  const many = readList(writeList(L([], { signers: Array.from({ length: LIST.each + 3 }, (_, i) => S(D, i + 1)).concat(S(E, 1000, 0)) })));
  ok(many.signers.length === LIST.each + 1 && !many.signers.some((s) => s.by === D && s.at <= 3) && many.signers.some((s) => s.by === E), "…of one browser the newest few, so none pushes out another's", of(many));
}
// ---- two at one place, each moved at once
{
  const all = [1, 2, 3, 4, 5], base = L(all.map((n, i) => host(n, { place: [1, 1, 2, 3, 4][i] }))), from = mergeLists(null, base, emptyList()).list;
  for (const [what, l] of [["as two browsers added them", base], ["as the list has them since", from]]) {
    const a = moveIn(l, id(4), id(2)), b = moveIn(l, id(5), id(1)), got = [mergeLists(l, a, b).list, mergeLists(l, b, a).list];
    ok(got.every((x) => eq(ids(x), want(5, 1, 4, 2, 3))) && sameList(...got), `two at one place, ${what}: one browser moves another before the second, one before the first: both moves count, whoever merges`, got.map((x) => ids(x).map((h) => all.find((n) => id(n) === h)).join("")));
  }
  ok(new Set(from.hosts.map((h) => h.place)).size === 5 && eq(ids(from), want(...all)) && sameList(from, readList(writeList(base))), "two at one place get one each, in the same order, and the same in every browser", from.hosts.map((h) => h.place));
}
// ---- at random: two browsers, each with its own changes to one list
{
  let seed = Number(process.env.SEED ?? 7);
  // (the low bits of these numbers go round in a few steps: a choice made by them would be the same few changes for ever)
  const r = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648, (seed >>> 16) % n);
  const did = { adds: 0, removals: 0, moves: 0, renames: 0, vouchers: 0, pins: 0 }, read = (l) => readList(writeList(l));
  let fresh = 100;
  /** `l` as a browser leaves it that touches only what is `its` */
  const change = (l, its, times) => {
    const c = { moved: new Set(), added: new Set(), gone: new Set(), named: new Map(), vouched: new Map() }, mine = l.hosts.map((h) => h.id).filter(its);
    for (let i = 0; i < times; i++) {
      const k = r(12), left = [...mine, ...c.added].filter((x) => !c.gone.has(x)), at = left[r(Math.max(1, left.length))], h = l.hosts.find((x) => x.id === at), more = (o) => { l = { ...l, hosts: l.hosts.map((x) => (x === h ? { ...x, ...o } : x)) }; };
      if (k === 0) { const n = host(++fresh, { place: Math.max(l.here, ...l.hosts.map((x) => x.place)) + 1 }); l = { ...l, hosts: [...l.hosts, n] }; c.added.add(n.id); did.adds++; }
      else if (!h) continue;
      else if (k === 1) { l = { ...l, hosts: l.hosts.filter((x) => x !== h) }; c.gone.add(at); did.removals++; }
      else if (k < 6) { const o = [...l.hosts.map((x) => x.id), "browser", null].filter((x) => x !== at), was = ids(l).join(); l = moveIn(l, at, o[r(o.length)]); if (ids(l).join() !== was) did.moves++; c.moved.add(at); }
      else if (k < 8) { const name = `n${++fresh}`; more({ name }); c.named.set(at, name); did.renames++; }
      else if (k < 10) { const v = { host: at, to: E, by: D, at: r(20), sig: String(++fresh).padStart(86, "s") }; l = { ...l, vouchers: [...l.vouchers.filter((x) => x.host !== at), v] }; c.vouched.set(at, v); did.vouchers++; }
      else { l = { ...l, pins: [...l.pins, { host: at, chat: `c${++fresh}`, at: r(20) }] }; did.pins++; }
    }
    return { l: read(l), c };
  };
  const bad = {}, no = (what, ...x) => { bad[what] ??= x; }, N = 1500;
  for (let i = 0; i < N; i++) {
    // (places of few numbers, as lists written side by side have them: some hosts are at one place)
    const n = 3 + r(6), base = read(L(Array.from({ length: n }, (_, k) => host(k + 1, { place: r(5) })), { here: r(5), vouchers: Array.from({ length: n }, (_, k) => ({ host: id(k + 1), to: E, by: D, at: r(20), sig: "s".repeat(86) })) }));
    const A = change(base, (x) => id(1) <= x && B32.indexOf(x.at(-1)) % 2 === 1, 1 + r(4)), B = change(base, (x) => B32.indexOf(x.at(-1)) % 2 === 0, 1 + r(4));
    const m = mergeLists(base, A.l, B.l).list, back = mergeLists(base, B.l, A.l).list;
    // (whoever merges, and again after a page that closed in the middle; and the other, which reads what was merged)
    if (!sameList(m, back)) no("either", ids(m), ids(back));
    if (!sameList(mergeLists(base, m, B.l).list, m) || !sameList(mergeLists(B.l, m, B.l).list, m)) no("again");
    if (!sameList(mergeLists(B.l, B.l, m).list, m)) no("ends");
    // (each one's changes are there, and stand as that browser put them among all that the other left where it was)
    for (const [me, o] of [[A, B], [B, A]]) {
      if ([...me.c.named].some(([h, name]) => !me.c.gone.has(h) && m.hosts.find((x) => x.id === h)?.name !== name)) no("names");
      if ([...me.c.vouched].some(([h, v]) => !me.c.gone.has(h) && !eq(m.vouchers.find((x) => x.host === h), v))) no("vouchers", [...me.c.vouched]);
      if ([...me.c.gone].some((h) => m.hosts.some((x) => x.id === h)) || [...me.c.added].some((h) => !me.c.gone.has(h) && !m.hosts.some((x) => x.id === h))) no("hosts");
      const all = (l) => [...l.hosts.map((h) => [h.id, h.place]), ["browser", l.here]].sort((x, y) => x[1] - y[1]).map((x) => x[0]).filter((x) => !o.c.moved.has(x) && !o.c.added.has(x) && !o.c.gone.has(x));
      if (!eq(all(m), all(me.l))) no("order", all(me.l), all(m));
    }
  }
  ok(Object.values(did).every((x) => x > N / 5) && did.moves > N, `(at random, ${N} times: ${Object.entries(did).map(([k, x]) => `${x} ${k}`).join(", ")})`, did);
  ok(!bad.either, "two browsers' changes to one list: the same list, whichever of them merges", bad.either);
  ok(!bad.again, "…merged again after a page that closed in the middle, the same", bad.again);
  ok(!bad.ends, "…and the other browser ends with the very same list", bad.ends);
  ok(!bad.hosts && !bad.names, "…every host added, removed or renamed in either is so", bad);
  ok(!bad.vouchers, "…a voucher made anew in one is the one there is, though its time is an earlier one", bad.vouchers);
  ok(!bad.order, "…and each host moved stands where it was put, among all those the other browser didn't move", bad.order);
}
// ---- a browser's own word in an entry
{
  const sig = "s".repeat(86), S = { by: D, key: "S".repeat(87), at: 1 }, l = readList(writeList(L([host(1, { sig }), host(2)], { signers: [{ ...S, sig }] })));
  ok(l.hosts[0].sig === sig && !("sig" in l.hosts[1]) && l.signers[0].sig === sig, "an entry keeps its browser's signature, and one without stays without", l);
  const odd = readList(new TextEncoder().encode(JSON.stringify({ v: 1, here: 0, hosts: [host(1, { sig: "short" })], pins: [], vouchers: [], signers: [{ ...S, sig: 5 }] })));
  ok(odd.hosts.length === 1 && !("sig" in odd.hosts[0]) && odd.signers.length === 1 && !("sig" in odd.signers[0]), "…one that isn't a signature is left out, not the entry");
  const of = { site: "https://sagebrush.space", account: "a", generation: "g" }, h = host(1, { by: D }), t = hostEntryText(of, h), k = signerEntryText(of, S);
  ok(t.startsWith(`${LABELS.accountHost}\n[`) && k.startsWith(`${LABELS.accountSigner}\n[`) && HOST_ENTRY_LABEL === LABELS.accountHost && SIGNER_ENTRY_LABEL === LABELS.accountSigner, "what is signed begins with a label of its own, which is in the list of them all");
  const others = [{ ...of, site: "https://x.example" }, { ...of, account: "b" }, { ...of, generation: "h" }].map((o) => [hostEntryText(o, h), signerEntryText(o, S)]);
  ok(new Set([t, k, ...others.flat(), ...[{ by: E }, { id: id(2) }, { key: "z".repeat(43) }, { at: 5 }].map((x) => hostEntryText(of, { ...h, ...x })), ...[{ by: E }, { key: "T".repeat(87) }, { at: 2 }].map((x) => signerEntryText(of, { ...S, ...x }))]).size === 15, "…and names the account, the browser, the host or the key, and when");
  ok(hostEntryText(of, { ...h, name: "other", relay: "wss://y.example", place: 9 }) === t, "…a name, an address or a place changes without it");
}
// ---- moving
{
  const l = L([host(1), host(2), host(3)], { here: 10 });
  ok(eq(ids(moveIn(l, id(3), id(1))), want(3, 1, 2)) && eq(ids(moveIn(l, id(1), null)), want(2, 3, 1)) && eq(ids(moveIn(l, id(1), id(3))), want(2, 1, 3)), "before another, and to the end");
  const m = moveIn(l, id(3), id(1));
  ok(m.hosts.filter((h, i) => h.place !== l.hosts[i].place).length === 1, "only the moved one's place changes");
  const tight = L([host(1), host(2, { place: 1 + Number.EPSILON }), host(3), host(4), host(5)]), one = moveIn(tight, id(5), id(2));
  ok(eq(ids(one), want(1, 5, 2, 3, 4)) && one.hosts.find((h) => h.id === id(3)).place === 3 && one.hosts.find((h) => h.id === id(4)).place === 4, "no number left between two: only those next to it get others", one.hosts.map((h) => h.place));
  ok(moveIn(l, "browser", id(2)).here === 1.5 && moveIn(l, id(9), id(1)) === l && moveIn(l, id(1), id(9)) === l && moveIn(l, id(1), id(1)) === l, "the browser's own section too; one that isn't there moves nothing");
  let x = l; for (let i = 0; i < 200; i++) x = moveIn(x, i % 2 ? id(3) : id(2), i % 2 ? id(2) : id(3));
  ok(eq(ids(x), want(1, 3, 2)) && new Set(x.hosts.map((h) => h.place)).size === 3, "200 moves into one gap: still in order, each at a place of its own", x.hosts.map((h) => h.place));
}
console.log(failures ? `account-list: ${failures} of ${count} FAILED` : `account-list: all ${count} passed`);
process.exit(failures ? 1 : 0);
