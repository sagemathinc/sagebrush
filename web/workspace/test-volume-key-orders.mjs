// ci: web-runner order=363 runner=bun
// Every order of the few things that change a volume's keys (e2e/volume-keys.ts), up to so many in a row, each state met once:
// a save; a browser removed, by one that finishes that or closes right after, also while another one is making a key; one that
// is lost; one let in; the recovery code used in a new one; a new recovery code; sealing (sealAgain) stopped after each of its
// requests, with the request lost or only its answer, or while another browser does the same; a stored key that no browser can
// open; and a browser whose page makes no new keys beside one whose page does. The real volume-keys.ts and volume-wrap.ts with
// real WebCrypto, on rows kept as the server keeps them (web/sync/e2e-chain.ts); what a browser has seen is in memory.
//
// In every state, for each browser that is left:
// - one that has opened the key the files are under (HEAD's) finishes what is unfinished, opens that key, and saves under the
//   next one; a browser let in then opens both: a file from before, and one from after;
// - one that hasn't is told that it can't, for as long as it can't, and makes nothing newer meanwhile; it can look and copy;
// - none says that all is finished while HEAD's key isn't sealed for the current epoch;
// - and none opens less than it would if no new keys were ever made (the same order is done without them beside it), but where
//   a browser that saved under a new key began a removal and closed before it was finished: those are counted, and said.
//
//   bun web/workspace/test-volume-key-orders.mjs [actions in a row] [seconds at most]
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const DEPTH = Number(process.argv[2] ?? 4), SECONDS = Number(process.argv[3] ?? 50), J = JSON.stringify;
/** whether the list says which keys aren't sealed, as the server does now: with UNSEALED=0 it doesn't, as before */
const UNSEALED = process.env.UNSEALED !== "0";
const here = new URL(".", import.meta.url).pathname, dir = mkdtempSync(join(tmpdir(), "sb-key-orders-"));
writeFileSync(join(dir, "entry.ts"), [`export * from ${J(join(here, "e2e/volume-keys.ts"))};`, `export { deriveEpochKeys } from ${J(join(here, "e2e/keys.ts"))};`].join("\n"));
const built = await Bun.build({ entrypoints: [join(dir, "entry.ts")], target: "browser", format: "esm", plugins: [{ name: "seen", setup(b) {
  b.onLoad({ filter: /e2e\/volume-seen\.ts$/ }, () => ({ loader: "ts", contents: `export const firstSeen = (account) => globalThis.seenBy(account); export const seenAny = async () => false;` }));
} }] });
if (!built.success) throw new Error(built.logs.join("\n"));
writeFileSync(join(dir, "m.mjs"), await built.outputs[0].text());
const m = await import(pathToFileURL(join(dir, "m.mjs")).href);
rmSync(dir, { recursive: true, force: true });

const API = "/api/sync/v1/e2e/volume-key", VID = "v".repeat(25) + "a", ACCOUNT = "a".repeat(26);
const secrets = [], secret = (n) => (secrets[n] ??= crypto.getRandomValues(new Uint8Array(32))), derived = [];
const epochKeys = (n) => (derived[n] ??= m.deriveEpochKeys(secret(n), ACCOUNT, n));
/** which browser's module calls now: each call of ours names it (nothing here runs side by side) */
let current = null;
globalThis.seenBy = () => { const x = current; return {
  get: async (_, n) => x.seen[n] ?? null,
  keep: async (_, c, n) => (x.seen[n] ??= c),
  replace: async (_, was, c, n) => { if (x.seen[n] === was) x.seen[n] = c; },
}; };

// ---- a state: the epoch, the rows, the key HEAD is under, the browsers. `makes`: the page's switch
const start = (epoch, makes) => ({ epoch, code: false, head: 1, before: [], rows: [], on: true, browsers: [makes, makes].map((on) => ({ in: true, lost: false, makes: on, seen: {} })) });
const copy = (s) => ({ ...s, before: [...s.before], rows: [...s.rows], browsers: s.browsers.map((x) => ({ ...x, seen: { ...x.seen } })) });
/** what of it matters: which keys are there and for which epochs, and which of them each browser has seen (its record of one that
 *  isn't the stored one is another thing) */
const nameOf = (s) => {
  const is = Object.fromEntries(s.rows.map((r) => [r.key_gen, r.commitment]));
  return J([s.epoch, s.code, s.head, s.before, s.rows.map((r) => `${r.key_gen}@${r.recipient_id}${r.dead ? "!" : ""}`).sort(),
    s.browsers.filter((x) => x.in).map((x) => `${x.lost ? "lost" : ""}${x.makes ? "+" : "-"}${Object.entries(x.seen).map(([n, c]) => (is[n] === c ? n : `${n}?`)).join()}`).sort()]);
};
class Cut extends Error {}
const calls = { n: 0, puts: 0 };
/** The requests of browser x. `at`: the number of the one that something befalls; `what`: "lost", "unanswered", or what happens first. */
const via = (s, { at = -1, what } = {}) => {
  let n = 0;
  const t = async (method, path, body) => {
    const i = n++; calls.n++;
    if (i > at && at >= 0 && typeof what === "string") throw new Cut();
    if (i === at && what === "lost") throw new Cut();
    if (i === at && typeof what === "function") { const was = current; await what(); current = was; }
    const out = answer(s, method, path.slice(API.length + 1), body);
    if (i === at && what === "unanswered") throw new Cut();
    return out;
  };
  t.count = () => n;
  return t;
};
function answer(s, method, vid, body) {
  const mine = (r) => r.key_gen === body.key_gen;
  if (method === "GET" && !vid) {
    const last = Math.max(...s.rows.map((r) => r.key_gen));
    return { status: 200, json: { volumes: [{ vid: VID, key_gen: last, ...(UNSEALED ? { unsealed: [...new Set(s.rows.map((r) => r.key_gen))].filter((n) => !s.rows.some((r) => r.key_gen === n && r.recipient_id === String(s.epoch))) } : {}), epoch: Math.max(...s.rows.filter((r) => r.key_gen === last).map((r) => Number(r.recipient_id))) }] } };
  }
  if (method === "GET") return { status: 200, json: { vid, keys: s.rows } };
  calls.puts++;
  const its = s.rows.filter(mine), no = (reason) => ({ status: 409, json: { error: "conflict", reason } });
  if (body.recipient_id !== String(s.epoch)) return no("epoch_over");
  if (!its.length && body.key_gen !== 1 && body.key_gen !== s.epoch + 1) return no("epoch_over");
  if (!its.length && s.rows.some((r) => r.key_gen > body.key_gen)) return no("key_over");
  if (its.length && its[0].commitment !== body.commitment) return no("commit_mismatch");
  if (its.some((r) => r.recipient_id === body.recipient_id)) return no("key_exists");
  s.rows.push({ ...body });
  return { status: 201, json: {} };
}
const keysOf = (s) => ({
  account: ACCOUNT, device: { id: "d", sign: async () => new Uint8Array(64) },
  chain: async () => ({ currentEpoch: s.epoch, generation: "g" + s.epoch }), chainAsPinned: async () => ({ currentEpoch: s.epoch, generation: "g" + s.epoch }),
  epochKeys: async (n) => (n > s.epoch ? null : epochKeys(n)),
  get codeUnfinished() { return s.code; },
  finishCode: async () => { if (s.code) next(s); },
});
const next = (s) => { s.epoch++; s.code = false; };
const as = async (x, f) => { const was = current; current = x; try { return await f(); } finally { current = was; } };
const said = (e) => e?.why ?? e?.code ?? String(e);
/** x opens key n; or why not */
const opens = (s, x, n) => as(x, async () => { try { (await new m.VolumeKeys(keysOf(s), via(s)).open(VID, n)).mk.fill(0); return true; } catch (e) { return said(e); } });
const looks = (s, x, n) => as(x, async () => { try { (await new m.VolumeKeys(keysOf(s), via(s)).openOlder(VID, n)).mk.fill(0); return true; } catch (e) { return said(e); } });
/** The key the files are under, as the page finds it: HEAD's own opened, and the older ones its list has. */
const used = (s) => async (vid) => {
  (await new m.VolumeKeys(keysOf(s), via(s)).open(vid, s.head)).mk.fill(0);
  return { number: s.head, before: s.before.map((number) => ({ number, print: s.rows.find((r) => r.key_gen === number).commitment })) };
};
const finish = (s, x, befalls) => as(x, async () => { const t = via(s, befalls), r = await m.sealAgain(keysOf(s), t, x.makes && s.on, used(s)); return { ...r, asked: t.count() }; });
/** A save, as volume-following.ts makes it: HEAD's key opened, and the current epoch's taken if there is one. */
async function save(s, x) {
  if ((await opens(s, x, s.head)) !== true) return "HEAD's key doesn't open";
  if (!x.makes || !s.on) return true;
  const need = s.epoch + 1;
  if (need <= s.head) return true;
  if (!s.rows.some((r) => r.key_gen === need)) await finish(s, x);
  if (!s.rows.some((r) => r.key_gen === need)) return "no key yet";
  if ((await opens(s, x, need)) !== true) return "the new key doesn't open";
  s.before.push(s.head);
  s.head = need;
  return true;
}
const joins = (s, makes) => { const x = { in: true, lost: false, makes, seen: {} }; s.browsers.push(x); return x; };
const alive = (s) => s.browsers.filter((x) => x.in && !x.lost);

// ---- what may happen in a state: [what, what it does to it]. `i`, `j`: which browsers
function actions(s) {
  const out = [], live = s.browsers.map((x, i) => i).filter((i) => s.browsers[i].in && !s.browsers[i].lost), there = s.browsers.map((x, i) => i).filter((i) => s.browsers[i].in);
  // (`brings`: the keys go with the entry, as DeviceKeys.removeDevice sends them; else they were opened for it, and not in time)
  const removal = (by, who, brings, meanwhile) => async (s) => {
    const x = s.browsers[by];
    await as(x, () => m.removeBrowser({ removeDevice: async () => {
      let its;
      // (an epoch that began meanwhile: the entry is refused, and made again on the chain as it is then)
      for (let at = -1; at !== s.epoch; ) {
        at = s.epoch;
        // (by the person's word, so without those that don't come: else nothing is sent, and there is nothing to look at)
        its = (await m.sealedForNext(keysOf(s), via(s), { keys: await epochKeys(at + 1), chainGeneration: "g" + (at + 1), signer: keysOf(s).device }, true).catch(() => ({ keys: [] }))).keys;
        if (meanwhile !== undefined) { const j = s.browsers[meanwhile]; meanwhile = undefined; await finish(s, j); }
      }
      s.browsers[who].in = false; next(s);
      if (brings) for (const { vid, ...row } of its) if (answer(s, "PUT", vid, row).status !== 201) throw new Error("a key that came with the entry wasn't taken");
    } }, "x"));
  };
  for (const i of live) {
    out.push([`${i} saves`, async (s) => { await save(s, s.browsers[i]); }], [`${i} finishes`, async (s) => { await finish(s, s.browsers[i]); }]);
    if (live.length > 1) out.push([`${i} is lost`, async (s) => { s.browsers[i].lost = true; }]);
    if (s.epoch < MOST) for (const j of there) if (j !== i) {
      out.push([`${i} removes ${j}`, removal(i, j, true)], [`${i} removes ${j}, the keys not in time`, removal(i, j, false)]);
      if (live.includes(j)) for (const brings of [true, false]) out.push([`${i} removes ${j}, which makes a key meanwhile${brings ? "" : ", the keys not in time"}`, removal(i, j, brings, j)]);
    }
    if (s.epoch < MOST && !s.code) out.push([`${i} replaces the code`, async (s) => { s.code = true; }]);
    if (there.length < 3) out.push([`${i} lets one in`, async (s) => { joins(s, s.browsers[i].makes); }]);
  }
  if (s.epoch < MOST) out.push(["the code is used in a new one, the others gone", async (s) => {
    const x = { in: true, lost: false, makes: s.browsers.some((x) => x.makes), seen: {} };
    await as(x, async () => { try { await m.openAll(keysOf(s), via(s)); } catch (e) { if (!m.waitsForRemoval(e)) throw e; await m.openAll(keysOf(s), via(s), true); } });
    s.browsers.push(x);
    for (const y of s.browsers) if (y !== x) y.lost = true;
    next(s);
  }]);
  if (s.on && !s.rows.some((r) => r.key_gen === s.epoch + 1) && s.epoch > 0) out.push(["a key that nobody can open is stored", async (s) => {
    const its = s.rows[0], c = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
    s.rows.push({ ...its, key_gen: s.epoch + 1, recipient_id: String(s.epoch), commitment: c, dead: true });
  }]);
  return out;
}
/** …and sealing by browser i cut off, or met by browser j, at its request k: as many as it makes */
async function cuts(s) {
  const out = [];
  for (let i = 0; i < s.browsers.length; i++) {
    if (!s.browsers[i].in || s.browsers[i].lost) continue;
    const t = copy(s), { asked } = await finish(t, t.browsers[i]);
    if (nameOf(t) === nameOf(s)) continue;
    for (let k = 0; k < asked; k++) {
      for (const what of ["lost", "unanswered"]) out.push([`${i}'s sealing: request ${k} ${what}`, async (s) => { await finish(s, s.browsers[i], { at: k, what }); }]);
      for (let j = 0; j < s.browsers.length; j++) if (j !== i && s.browsers[j].in && !s.browsers[j].lost) {
        out.push([`${i}'s sealing: ${j} does it too before request ${k}`, async (s) => { await finish(s, s.browsers[i], { at: k, what: () => finish(s, s.browsers[j]) }); }]);
      }
      if (s.epoch < MOST && k % 2 === 0) out.push([`${i}'s sealing: an epoch begins before request ${k}`, async (s) => { await finish(s, s.browsers[i], { at: k, what: async () => next(s) }); }]);
    }
  }
  return out;
}
const MOST = 4;

let bad = 0, judged = 0;
const less = { waits: 0, alone: 0, path: {} };
const fail = (path, what, more) => { if (bad++ < 12) console.log(`FAIL ${path.join("; ") || "(at first)"}: ${what} ${J(more)}`); };
/** What has to hold in s, `off` the same order without new keys (null: not done beside it). */
async function judge(s, off, path) {
  judged++;
  const used = s.head, sealed = (t, n) => t.rows.some((r) => r.key_gen === n && r.recipient_id === String(t.epoch));
  for (let i = 0; i < s.browsers.length; i++) {
    if (!s.browsers[i].in || s.browsers[i].lost) continue;
    const t = copy(s), x = t.browsers[i], had = used in x.seen, before = Math.max(...t.rows.map((r) => r.key_gen)), r = await finish(t, x), o = await opens(t, x, used), more = { state: nameOf(s), after: nameOf(t), left: r.left, why: r.why, error: r.error && said(r.error), opens: o };
    if (r.left === 0 && !sealed(t, used)) fail(path, `browser ${i} says all is finished, and the key of the files isn't sealed`, more);
    // (the next epoch's key may be one that nobody can open: said, and the files stay as they are until another epoch)
    const dead = t.rows.some((r) => r.dead && r.key_gen === t.epoch + 1);
    if (had && (o !== true || (r.left !== 0 && !dead))) fail(path, `browser ${i} has had the key of the files, and doesn't finish or open it`, more);
    if (o === true && (r.left === 0 || had)) {
      const y = joins(t, x.makes), first = r.left === 0 || sealed(t, used) ? await opens(t, y, used) : true, w = dead ? true : await save(t, x), then = w === true ? await opens(t, joins(t, x.makes), t.head) : w;
      if (first !== true || then !== true) fail(path, `a browser let in after ${i} finished: a file from before, one from after`, { ...more, first, then });
    } else if (r.left === 0) fail(path, `browser ${i} can't open the files, and isn't told`, more);
    else {
      const l = await looks(t, x, used);
      if (l !== true || Math.max(...t.rows.map((r) => r.key_gen)) > before) fail(path, `browser ${i} can't open the files: it can look and copy, and makes no newer key`, { ...more, looks: l });
    }
    if (off && o !== true) {
      const u = copy(off), y = u.browsers[i];
      if (y?.in && !y.lost) { await finish(u, y); if ((await opens(u, y, u.head)) === true) {
        // (the one order in which new keys open less: whoever saved under a new key removed a browser, and closed before the
        //  second in which that key is sealed again. One that hasn't opened it meanwhile waits for that one, and can look and
        //  copy: with one key it had opened it long ago)
        if (used in s.browsers[i].seen || sealed(s, used) || used === 1) fail(path, `browser ${i} would open the files if no new keys were made`, { ...more, off: nameOf(off) });
        else {
          const z = alive(s).some((x) => used in x.seen), k = z ? "waits" : "alone"; less[k]++;
          if (!(less.path[k]?.length <= path.length)) less.path[k] = path;
        }
      } }
    }
  }
}

const began = Date.now(), over = () => Date.now() - began > SECONDS * 1000;
let states = 0, depth = 0, whole = true;
// (a volume made in the first epoch, and in a later one; with a page beside it that makes no keys)
for (const [epoch, mixed] of [[0, false], [2, false], [0, true]]) {
  const s0 = start(epoch, true);
  if (mixed) s0.browsers[1].makes = false;
  await as(s0.browsers[0], () => new m.VolumeKeys(keysOf(s0), via(s0)).store(VID, crypto.getRandomValues(new Uint8Array(64))));
  await opens(s0, s0.browsers[1], 1);
  const off0 = copy(s0); off0.on = false;
  const seen = new Set([nameOf(s0) + nameOf(off0)]);
  let level = [[s0, off0, []]];
  await judge(s0, off0, []);
  for (let d = 1; d <= DEPTH && level.length; d++) {
    const after = [];
    for (const [s, off, path] of level) {
      if (over()) { whole = false; break; }
      for (const [set, beside] of [[actions(s), true], [d < DEPTH || DEPTH < 3 ? await cuts(s) : [], false]]) for (const [what, f] of set) {
        const t = copy(s), u = off && beside ? copy(off) : null, p = [...path, what];
        try { await f(t); if (u) await f(u); } catch (e) { fail(p, "an error", String(e?.stack ?? e).slice(0, 300)); continue; }
        const name = nameOf(t) + (u ? nameOf(u) : "");
        if (seen.has(name)) continue;
        seen.add(name); states++; depth = Math.max(depth, d);
        await judge(t, u, p);
        after.push([t, u, p]);
      }
    }
    level = after;
  }
}
console.log(`${states} states, up to ${depth} actions in a row${whole ? "" : " (not all of them: out of time)"}; ${judged} judged, ${calls.n} requests, ${calls.puts} of them keys stored; ${((Date.now() - began) / 1000).toFixed(1)} s`);
for (const [k, what] of [["waits", "until another browser finishes a removal"], ["alone", "as none is left that could finish a removal"]]) if (less[k]) console.log(`(${less[k]} times a browser can only look and copy ${what}, and would open the files if there were one key. The shortest: ${less.path[k].join("; ")})`);
console.log(bad ? `FAIL: ${bad}` : "ok: a file from before and one from after open in every order");
process.exit(bad || (!whole && process.argv[3] === undefined) ? 1 : 0);
