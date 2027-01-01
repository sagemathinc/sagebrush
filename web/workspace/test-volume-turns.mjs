// ci: web-runner order=362 runner=bun chrome
// The next keys of a volume (e2e/volume-keys.ts: make, sealAgain, known), one for each epoch in which something is saved, in
// headless Chromium with real WebCrypto and IndexedDB, against rows kept as the server keeps them (web/sync/e2e-chain.ts:
// none is replaced, and a number's first one is of the epoch that asks for it) and a chain that the test moves on:
// two browsers and one key; the older keys sealed on for browsers that come later; an epoch that ends meanwhile; a row
// that doesn't open; a browser that was away, or never opened the volume; and one that had seen another key.
//   CHROME=google-chrome bun web/workspace/test-volume-turns.mjs
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browser } from "../agents/a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname, J = JSON.stringify;
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail).slice(0, 600) : "")); if (!c) failures++; };

const dir = mkdtempSync(join(tmpdir(), "sb-volume-turns-"));
writeFileSync(join(dir, "entry.ts"), [`export * from ${J(join(here, "e2e/volume-keys.ts"))};`, `export { firstSeen } from ${J(join(here, "e2e/volume-seen.ts"))};`, `export { deriveEpochKeys } from ${J(join(here, "e2e/keys.ts"))};`].join("\n"));
const built = await Bun.build({ entrypoints: [join(dir, "entry.ts")], target: "browser", format: "esm" });
rmSync(dir, { recursive: true, force: true });
if (!built.success) throw new Error("the page's module didn't build: " + built.logs.join("\n"));
const js = await built.outputs[0].text();
const html = `<!doctype html><script type="module">
const API = "/api/sync/v1/e2e/volume-key";
let browsers = 0;
/** An account whose chain is at \`epoch\`, and the server's rows. */
window.site = () => {
  const s = { epoch: 0, head: 1, list: [], rows: [], secrets: [], puts: 0, before: null, hold: null };
  const secret = (n) => (s.secrets[n] ??= crypto.getRandomValues(new Uint8Array(32)));
  s.send = async (method, path, body) => {
    const vid = path.slice(API.length + 1);
    if (method === "GET" && !vid) {
      const by = new Map();
      for (const r of s.rows) by.set(r.vid, Math.max(by.get(r.vid) ?? 0, r.key_gen));
      return { status: 200, json: { volumes: [...by].map(([v, key_gen]) => ({ vid: v, key_gen, epoch: Math.max(...s.rows.filter((r) => r.vid === v && r.key_gen === key_gen).map((r) => Number(r.recipient_id))) })) } };
    }
    if (method === "GET") return { status: 200, json: { vid, keys: s.rows.filter((r) => r.vid === vid).map(({ vid: _, ...r }) => r) } };
    s.puts++;
    const f = s.before; s.before = null; await f?.(body);
    if (s.refuse) return { status: 403, json: { error: s.refuse } };
    const its = s.rows.filter((r) => r.vid === vid && r.key_gen === body.key_gen);
    if (body.recipient_id !== String(s.epoch)) return { status: 409, json: { error: "conflict", reason: "epoch_over" } };
    if (body.key_gen > 1 && !its.length && body.key_gen !== s.epoch + 1) return { status: 400, json: { error: "invalid" } };
    if (its.length && its[0].commitment !== body.commitment) return { status: 409, json: { error: "conflict", reason: "commit_mismatch" } };
    if (its.some((r) => r.recipient_id === body.recipient_id)) return { status: 409, json: { error: "conflict", reason: "key_exists" } };
    s.rows.push({ vid, ...body });
    return { status: 201, json: {} };
  };
  /** The keys of the epoch that comes next: what an entry that begins it seals the volumes' keys for. */
  s.coming = (m, account) => m.deriveEpochKeys(secret(s.epoch + 1), account, s.epoch + 1);
  /** One of its browsers: the page's module once more, with a record of its own. */
  s.browser = async (account = "a".repeat(26)) => {
    const m = await import("/s.js?b=" + ++browsers), chain = async () => ({ currentEpoch: s.epoch, generation: "g" });
    const keys = { account, device: { id: "d", sign: async () => new Uint8Array(64) }, chain, chainAsPinned: chain, epochKeys: async (n) => (n > s.epoch ? null : m.deriveEpochKeys(secret(n), account, n)) };
    // (which key the files are under: by the number that Cloud says, once HEAD's snapshot opened with that key)
    const its = new m.VolumeKeys(keys, s.send), used = async (vid) => {
      const number = s.says ?? s.head; (await its.open(vid, number)).mk.fill(0);
      if (number !== s.head) throw new Error("HEAD isn't under that key");
      return { number, before: s.list.map((n) => ({ number: n, print: s.wrong ?? s.rows.find((r) => r.vid === vid && r.key_gen === n).commitment })) };
    };
    return { m, keys, its, seen: m.firstSeen(account), finish: (turns = true) => m.sealAgain(keys, s.send, turns, used), left: (turns = true) => m.unfinished(keys, s.send, turns, used), blind: () => m.sealAgain(keys, s.send, true) };
  };
  return s;
};
window.hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
window.said = async (f) => { try { return await f(); } catch (e) { return "refused: " + (e.why ?? e.code ?? e.message); } };
window.ready = true;</script>`;
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => {
  const u = new URL(r.url);
  return u.pathname === "/s.js" ? new Response(js.replaceAll("sagebrush-volume-seen-v1", "sagebrush-volume-seen-v1-" + u.searchParams.get("b")), { headers: { "content-type": "text/javascript" } }) : new Response(html, { headers: { "content-type": "text/html" } });
} });

const B = await browser();
try {
  const P = await B.tab();
  await P.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
  await P.until(`window.ready === true`, 10000);
  /** `body` in the page, with a fresh account `s`, two of its browsers `a` and `b`, a volume `v` made by `a` and opened by both,
   *  and `V`, a host's copy. */
  const run = (body) => P.ev(`(async () => {
    const s = site(), a = await s.browser(), b = await s.browser(), v = "v".repeat(25) + "a", h = (x) => hex(x.mk ?? x), fill = (n) => new Uint8Array(64).fill(n), numbers = () => s.rows.filter((r) => r.vid === v).map((r) => r.key_gen + "@" + r.recipient_id).sort().join();
    await a.its.store(v, fill(1)); await b.its.open(v);
    ${body}
  })()`);

  {
    const r = await run(`const before = await a.left(), n0 = await a.its.needed(); s.epoch = 1;
      const off = [await a.left(false), await a.finish(false), numbers()], due = await a.left(), n1 = await a.its.needed(), done = await a.finish(), one = await a.its.open(v), other = await b.finish(), two = await b.its.open(v), c = await s.browser(), late = await c.its.open(v), first = await c.its.open(v, 1);
      return { before, n0, off, due, n1, done, rows: numbers(), after: await a.left(), same: h(one) === h(two) && h(one) === h(late), is: [one.number, one.current, h(one) !== h(first)], first: h(first) === hex(fill(1)), other };`);
    ok(r.n0 === 1 && J(r.before) === "[]", "in the first epoch the first key is all there is, and nothing is unfinished", r);
    ok(J(r.off[0]) === J(["v".repeat(25) + "a"]) && r.off[1].left === 0 && r.off[2] === "1@0,1@1", "switched off: a new epoch has the same key sealed for it, as before", r.off);
    ok(r.n1 === 2 && r.due.length === 1 && r.done.left === 0 && r.rows === "1@0,1@1,2@1" && J(r.after) === "[]", "switched on: a key of its own, stored for the epoch that asks for it", r);
    ok(r.is[0] === 2 && r.is[1] && r.is[2] && r.same && r.other.left === 0, "one key for every browser, also one that comes later", r);
    ok(r.first, "which can open the first one too: what was saved under it stays readable");
  }
  {
    const r = await run(`s.epoch = 1; const [x, y] = await Promise.all([a.its.make(v, 2), b.its.make(v, 2)]); return { same: h(x) === h(y), n: [x.number, y.number], rows: s.rows.filter((r) => r.key_gen === 2).length, prints: x.print === y.print };`);
    ok(r.same && r.prints && r.rows === 1 && J(r.n) === "[2,2]", "two browsers at once: the first one stored is the key, for both", r);
  }
  {
    const r = await run(`s.epoch = 3; const done = await a.finish(), n = await a.its.numbers(v); s.epoch = 4; await a.finish(); return { done, n, rows: numbers(), all: await Promise.all((await a.its.numbers(v)).map(async (n) => { const o = await a.its.open(v, n); return [o.number, o.current]; })) };`);
    ok(r.done.left === 0 && J(r.n) === "[4,1]", "epochs in which nobody saved have no key: 1, then 4", r);
    ok(J(r.all) === "[[5,true],[4,true],[1,true]]", "each older key is sealed for the newest epoch, for browsers that come later", r);
  }
  {
    const r = await run(`s.epoch = 1; s.before = async (body) => { if (body.key_gen === 2) s.epoch = 2; else s.before = async (b) => { if (b.key_gen === 2) s.epoch = 2; }; }; const done = await a.finish(), x = await a.its.open(v), c = await s.browser(); return { done, rows: numbers(), n: x.number, late: [(await c.its.open(v)).number, h(await c.its.open(v, 1)) === hex(fill(1))] };`);
    ok(r.done.left === 0 && r.n === 3 && !/2@/.test(r.rows.replace("3@2", "")), "an epoch that ends while its key is stored: the next one's is made, and no other", r);
    ok(/1@2/.test(r.rows) && J(r.late) === "[3,true]", "…once the first key is sealed for that epoch too: a browser that comes later opens both", r);
  }
  for (const turns of [true, false]) {
    // (the server lists the last key alone: whoever stops in between leaves that one unsealed, so that the next look finds it)
    const r = await run(`s.epoch = 1; await a.finish(); await b.its.open(v); s.epoch = 2; let n = 0; const stop = async () => { if (n++) s.refuse = "server"; else s.before = stop; }; s.before = stop;
      const cut = (await a.finish(${turns})).left, half = numbers(), due = (await b.left(${turns})).length; s.refuse = null; const then = (await b.finish(${turns})).left, c = await s.browser(); return { cut, half, due, then, rows: numbers(), first: h(await c.its.open(v, 1)) === hex(fill(1)) };`);
    ok(r.cut === 1 && /1@2/.test(r.half) && !/2@2/.test(r.half) && r.due === 1 && r.then === 0 && r.first, `sealing that stops half way${turns ? "" : " (switched off)"}: the last key is still to do, and another browser finishes`, r);
  }
  {
    const r = await run(`s.epoch = 1; await b.finish(); const row = s.rows.find((r) => r.key_gen === 2); row.sealed = s.rows[0].sealed;
      const puts = s.puts, c = await s.browser(), bad = [await said(() => c.its.make(v, 2)), (await c.finish()).left], after = s.puts - puts; s.epoch = 2; const done = await a.finish(), next = await said(async () => (await a.its.open(v)).number); return { bad, after, done, next, rows: numbers() };`);
    ok(/^refused/.test(r.bad[0]) && r.after === 0, "a stored key that doesn't open: an error, and no other is made for its number", r);
    ok(r.done.left === 0 && r.next === 3 && /1@2/.test(r.rows) && !/2@2/.test(r.rows), "the next epoch's key is made all the same, and the first key sealed on", r);
  }
  {
    const r = await run(`s.epoch = 1; const c = await s.browser(), late = await c.finish(), rows = numbers(), left = await c.left(); await a.finish(); return { late, rows, left, then: (await c.finish()).left, opens: (await c.its.open(v)).number };`);
    ok(r.late.left === 1 && r.late.why === "unseen" && r.rows === "1@0" && r.left.length === 1, "a browser that never opened the volume makes no key for it: one that has must", r);
    ok(r.then === 0 && r.opens === 2, "…after which it has them", r);
  }
  {
    const r = await run(`s.epoch = 1; s.refuse = "fresh_auth_required"; const no = await a.finish(); s.refuse = null; return { no, then: (await a.finish()).left, rows: numbers() };`);
    ok(r.no.left === 1 && r.no.why === "sign_in" && r.then === 0 && r.rows === "1@0,1@1,2@1", "a sign-in asked for first: said, and done after it", r);
  }
  {
    const r = await run(`const V = "v_" + "h".repeat(21) + "a"; const H = await said(async () => { const k = new a.m.VolumeKeys(a.keys, s.send, /^v_[a-z2-7]{22}$/); await k.store(V, fill(3)); return "stored"; }); s.epoch = 1; const done = await a.finish(); return { H, done, rows: s.rows.filter((r) => r.vid === V).map((r) => r.key_gen + "@" + r.recipient_id).join(), left: await a.left() };`);
    ok(r.H !== "stored" || (r.rows === "1@0,1@1" && r.done.left === 0 && !r.done.copies && J(r.left) === "[]"), "a host's saved copy keeps its one key", r);
    ok(r.H === "stored", "(a host's copy was there)", r.H);
  }
  {
    // (another key was given to this browser once, for number 2)
    const r = await run(`s.epoch = 1; await b.finish(); const theirs = await b.its.open(v), wrong = s.rows.map((x) => ({ ...x })), held = s.rows; s.rows = held.filter((x) => x.key_gen === 1); await a.finish(); const mine = await a.its.open(v); s.rows = held;
      const stops = await said(() => a.its.open(v)); s.epoch = 2; const makes = await a.finish(); await b.finish(); const now = await a.its.open(v), list = [{ number: 1, print: held[0].commitment }, { number: 2, print: theirs.print }];
      const older = await said(() => a.its.known(v, list, 2)), kept = await a.seen.get(v, 2) === mine.print, fine = await said(async () => (await b.its.known(v, list, 3), "fine"));
      let e = null; try { await a.its.known(v, list, 3); } catch (x) { e = x; } s.epoch = 3; const past = await said(() => a.its.known(v, list, 3)); s.epoch = 2; const early = await a.seen.get(v, 2) === mine.print; await e?.accept?.(); const after = await said(async () => (await a.its.known(v, list, 3), "fine"));
      return { past, differs: h(theirs) !== h(mine), stops, opens: now.number, older, kept, fine, why: e?.why, early, after, first: await a.seen.get(v, 1) === held[0].commitment };`);
    ok(r.differs && r.stops === "refused: other_commitment", "another key than the one this browser saw first: refused", r);
    ok(r.opens === 3, "the next epoch's key opens there all the same", r);
    ok(r.older === "refused: other_commitment" && r.past === r.older && r.kept, "a list under a key that isn't the one asked for now changes nothing", r);
    ok(r.fine === "fine" && r.why === "earlier_other" && r.early && r.after === "fine" && r.first, "one under that key says which was right: taken only when it is accepted, and only for that number", r);
  }
  // ---- three orders in which nobody may lose the way to the files, which are under the first key all the while (every order of
  //      such things: test-volume-key-orders.mjs)
  const tries = `const each = async (x) => { const out = {}; for (const n of await x.its.numbers(v)) out[n] = await said(async () => { const o = await x.its.open(v, n); return h(o) === hex(fill(1)) || n !== 1 ? o.current : "another key"; }); return out; },
    rm = (x) => ({ ...x.keys, removeDevice: async () => {
      // (as DeviceKeys.removeDevice does it by the person's word, with those that come: every key is opened, and sealed for the epoch that the entry begins)
      const its = await x.m.sealedForNext(x.keys, s.send, { keys: await s.coming(x.m, x.keys.account), chainGeneration: "g", signer: x.keys.device }, true).then((r) => r.keys, () => []);
      s.epoch++;
      for (const { vid, ...row } of its) s.rows.push({ vid, ...row });
    } });`;
  {
    const r = await run(tries + `s.epoch = 1; await a.finish(); const c = await s.browser(); await c.m.openAll(c.keys, s.send); s.epoch = 2;
      const f = await c.finish(), d = await s.browser(); return { left: f.left, after: await c.left(), c: await each(c), d: await each(d) };`);
    ok(r.left === 0 && !r.after.length && J(r.c) === J({ 1: true, 2: true, 3: true }) && J(r.d) === J(r.c), "a browser removed, nothing saved since, and then the recovery code in a new browser: it opens every key, and so does the next one", r);
  }
  {
    const r = await run(tries + `s.epoch = 1; await a.finish(); s.epoch = 2; await a.finish(); const c = await s.browser(); await c.m.removeBrowser(rm(c), "a", s.send);
      const f = await c.finish(), d = await s.browser(); return { left: f.left, c: await each(c), d: await each(d) };`);
    ok(r.left === 0 && J(r.c) === J({ 1: true, 2: true, 3: true, 4: true }) && J(r.d) === J(r.c), "removed by a browser that never opened the files, the one that did: it has met every key by then", r);
  }
  for (const meanwhile of [false, true]) {
    const r = await run(tries + `const d = await s.browser(); await d.its.open(v); await b.m.removeBrowser(rm(b), "x", s.send); ${meanwhile ? "" : "await d.finish();"}
      const late = { ...b.keys, removeDevice: async () => { ${meanwhile ? "await d.finish();" : ""} s.epoch++; } }; await b.m.removeBrowser(late, "d", s.send);
      const f = await b.finish(), e = await s.browser(); return { rows: numbers(), left: f.left, one: (await each(b))[1], last: (await b.its.open(v)).number, e: [(await each(e))[1], (await e.its.open(v)).number] };`);
    ok(/2@1/.test(r.rows) && r.left === 0 && r.one === true && r.last === 3 && J(r.e) === J([true, 3]), `two removed in one go, the second makes a key ${meanwhile ? "just before it goes, which nobody else has seen: that one is passed over" : "in between"}`, r);
  }
  // (keys 1, 2 and 3, the files under `head`; b has seen 1 and 3 but not 2, and that one isn't sealed for the epoch there is)
  const gap = tries + `const d = await s.browser(); await d.its.open(v); s.epoch = 1; await d.finish(); s.epoch = 2;
      const c = await s.browser(); await c.its.open(v, 1).catch(() => {}); const made = await d.its.make(v, 3); await b.its.open(v, 1); await b.its.open(v, 3);`;
  {
    const r = await run(gap + `s.head = 3; s.list = [1, 2]; const f = await b.finish(), of2 = () => s.rows.filter((r) => r.key_gen === 2).map((r) => r.recipient_id).join();
      const mine = (await b.left()).length, whose = (await d.left()).length, was = of2(); await d.finish(); return { left: f.left, mine, whose, was, then: of2(), due: (await d.left()).length };`);
    ok(r.left === 0 && r.mine === 0 && r.whose === 1 && r.was === "1" && r.then === "1,2" && r.due === 0, "an earlier key never seen here that the list has: passed over, and still unfinished for a browser that has seen it, which seals it", r);
  }
  {
    const r = await run(gap + `s.head = 3; s.list = [1, 2]; s.wrong = "x".repeat(43); const f = await b.finish(); delete s.wrong; const blind = await b.blind(), g = await b.finish(); return { f: [f.left, f.error?.why], blind: blind.left, g: g.left };`);
    ok(J(r) === J({ f: [1, "other_commitment"], blind: 1, g: 0 }), "…not where the list has another key by that number, nor where it can't be looked for: nothing is said to be finished", r);
  }
  for (const head of [1, 2]) for (const by of [-1, 1]) if (head + by > 0) {
    const r = await run(gap + `s.head = ${head}; s.list = ${J(head === 2 ? [1] : [])}; s.epoch = 3; s.says = ${head + by}; const f = await b.finish(), newer = s.rows.some((r) => r.key_gen === 4); delete s.says; const g = await b.finish(), z = await d.finish(), e = await s.browser(); return { f: f.left, newer, g: [g.left, g.why ?? ""], z: z.left, e: await each(e) };`);
    ok(r.f === 1 && !r.newer && J(r.g) === J(head === 2 ? [1, "unseen"] : [0, ""]) && r.z === 0 && J(r.e) === J({ 1: true, 2: true, 3: true, 4: true }), `Cloud says key ${head + by} and the files are under ${head}, after a removal: it stops, and by the right number all of it opens`, r);
  }
  for (const by of [-1, 1]) {
    const r = await run(gap + `await d.finish(); s.head = 2; s.list = [1]; s.says = ${2 + by}; const c2 = await s.browser(); await c2.m.openAll(c2.keys, s.send); s.epoch = 3; await c2.finish(); delete s.says; const f = await c2.finish(), e = await s.browser(); return { f: f.left, c: await each(c2), e: await each(e) };`);
    ok(r.f === 0 && J(r.c) === J({ 1: true, 2: true, 3: true, 4: true }) && J(r.e) === J(r.c), `…and says key ${2 + by} at a recovery: all of them opened before it, so all open`, r);
  }
  {
    const r = await run(gap + `const c2 = await s.browser(); return { all: await said(() => c2.m.openAll(c2.keys, s.send)), waits: await c2.m.openAll(c2.keys, s.send).then(() => false, (e) => c2.m.waitsForRemoval(e)), leave: await said(() => c2.m.openAll(c2.keys, s.send, true)) };`);
    ok(/^refused/.test(r.all) && r.waits && r.leave === undefined, "a recovery while one of the keys waits for a removal: said before anything is begun, and it goes on only by the person's word", r);
  }
  {
    // (the same, but the files are under that key by then: it isn't passed over, and nothing newer is made)
    const r = await run(tries + `const d = await s.browser(); await d.its.open(v); await b.m.removeBrowser({ ...b.keys, removeDevice: async () => { s.epoch++; await d.finish(); s.head = 2; s.epoch++; } }, "x", s.send);
      const f = await b.finish(), g = await b.finish(); return { rows: numbers(), f: [f.left, f.why, g.left, g.why], due: (await b.left()).length, look: hex((await b.its.openOlder(v, 2)).mk).length };`);
    ok(J(r.f) === J([1, "unseen", 1, "unseen"]) && r.due === 1 && !/3@/.test(r.rows) && r.look === 128, "the files under a key that this browser never saw: said each time, no newer key is made, and they open to look and copy", r);
  }
} catch (e) { ok(false, "the test ran to its end: " + String(e?.stack ?? e).slice(0, 500)); } finally {
  await B.close();
  server.stop(true);
}
console.log(failures ? `FAIL: ${failures} of ${count} checks` : `ok: a volume's next keys, ${count} checks`);
process.exit(failures ? 1 : 0);
