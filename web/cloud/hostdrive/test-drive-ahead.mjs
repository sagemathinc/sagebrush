// A save of a host's folder (host/src/drive/save.ts) seals its next step while the one before is on its way: at every HEAD
// all that it names is stored, HEADs come in order, no more than one step waits, and what goes wrong leaves whole versions.
//   bun web/cloud/hostdrive/test-drive-ahead.mjs
// ci: checks.3 order=61 runner=bun
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAll, Pace, VolumeStore } from "../../../host/src/drive/s3.ts";
import { check } from "../../../host/test/kit.mjs";
import { workshop } from "./drive-kit.mjs";

const { ok, done } = check("drive-ahead");
const root = mkdtempSync(join(tmpdir(), "sbahead-"));
const { store, core, put, volumeStore, saveIn, copyOf, same } = await workshop(root);
const unhandled = []; process.on("unhandledRejection", (e) => unhandled.push(String(e)));
let folders = 0;
/** `n` files of 100 kB, all in one folder: each step reads the list that the one before made */
const filled = (n) => { const dir = join(root, `f${++folders}`), want = {}; for (let i = 0; i < n; i++) { const b = randomBytes(100_000); put(dir, `in/f${i}.bin`, b); want[`in/f${i}.bin`] = b; } return { dir, want, state: join(root, `s${folders}`) }; };
const STEP = { bytes: 200_000 }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** The store, and what is asked of it: `create` runs before each object is stored, `swap` before each HEAD, which is looked at first */
async function watched(v, o = {}) {
  const real = await volumeStore(v), log = { stored: new Set(), heads: [], bad: [], open: 0 };
  return { real, log, get: (p) => real.get(p), names: (p) => real.names(p),
    create: async (p, b, sum) => { log.open++; try { await o.create?.(p, log); const r = await real.create(p, b, sum); log.stored.add(p); return r; } finally { log.open--; } },
    swap: async (p, b, e) => {
      const h = JSON.parse(new TextDecoder().decode(b)), had = log.heads.at(-1);
      if (log.open) log.bad.push("an object was on its way");
      for (const k of [...h.index.map((i) => `repo/index/${i}`), `repo/snapshots/${h.snapshot}`]) if (!log.stored.has(k) && !(await real.get(k))) log.bad.push(`${k} isn't stored`);
      if (had && h.generation !== had.generation + 1) log.bad.push("not the next one");
      await o.swap?.(h, log);
      const r = o.other?.(h) ? null : await real.swap(p, b, e); if (r) log.heads.push(h); return r;
    } };
}
/** The core, with `edit` told of each step that's sealed (from 1) before it is */
const telling = (edit) => { let n = 0; return { ...core, open: async (...a) => { const r = await core.open(...a), was = r.edit.bind(r); r.edit = async (...x) => { await edit(++n); return was(...x); }; return r; } }; };

{
  // (answers late by chance, few index files wanted, and the versions read back)
  let bad = [], heads = 0;
  for (let seed = 0; seed < 4; seed++) {
    const v = await store.volume(), f = filled(16), s = await watched(v, { create: () => wait(Math.random() * 12) });
    const r = await saveIn(v, f.dir, { state: f.state, step: { ...STEP, index: 2 }, store: s });
    if (r.error) bad.push(r.error.message); bad.push(...s.log.bad); heads += s.log.heads.length;
    if (!same((await copyOf(v)).files, f.want)) bad.push("not what was saved");
    // (the host's list lost: all is read again, in steps in which nothing is new between some in which something is)
    for (const i of [3, 9, 15]) put(f.dir, `in/f${i}.bin`, (f.want[`in/f${i}.bin`] = randomBytes(100_000)));
    const s2 = await watched(v, { create: () => wait(Math.random() * 12) }), r2 = await saveIn(v, f.dir, { step: { ...STEP, index: 2 }, store: s2 });
    if (r2.error) bad.push(`again: ${r2.error.message}`); bad.push(...s2.log.bad);
    if (!same((await copyOf(v)).files, f.want)) bad.push("again: not what was saved");
  }
  ok(!bad.length && heads > 26, "steps sealed ahead: at every HEAD all that it names is stored, in order, and the copy is the folder", [heads, bad.slice(0, 5)]);
}
{
  // (nothing of the first step is stored before the second is sealed; and as long as it isn't, the third isn't begun)
  const v = await store.volume(), f = filled(10); let sealed = 0, second, most = 0, stored = false; const two = new Promise((r) => { second = r; });
  const s = await watched(v, { create: async (p) => { if (!p.startsWith("repo/data/") || stored) return; await Promise.race([two, wait(4000)]); await wait(300); most = Math.max(most, sealed); stored = true; } });
  const r = await saveIn(v, f.dir, { state: f.state, step: STEP, store: s, core: telling((n) => { sealed = n; if (n === 2) second(); }) });
  ok(!r.error && most === 2 && same((await copyOf(v)).files, f.want) && !s.log.bad.length, "the second step is sealed while the first is on its way, and the third waits", [r.error?.message, most, s.log.bad]);
}
{
  // (an object of the second step can't be stored, the third being sealed: that is what's told, and the first stays)
  const v = await store.volume(), f = filled(10);
  const s = await watched(v, { create: async (p, log) => { if (log.heads.length === 1) { await wait(60); throw new Error("the line is gone"); } } });
  const r = await saveIn(v, f.dir, { state: f.state, step: STEP, store: s }), c = await copyOf(v);
  await wait(50);
  const kept = Object.keys(c.files).length, then = await saveIn(v, f.dir, { state: f.state, step: STEP });
  ok(r.error?.message === "the line is gone" && s.log.heads.length === 1 && kept === 2 && !then.error && same((await copyOf(v)).files, f.want), "an object that can't be stored: no HEAD for its step or a later one, and the next save finishes", [r.error?.message, s.log.heads.length, kept, then.error?.message]);
}
{
  // (the third step can't be sealed, the second being on its way)
  const v = await store.volume(), f = filled(10), s = await watched(v, { create: () => wait(30) });
  const r = await saveIn(v, f.dir, { state: f.state, step: STEP, store: s, core: telling((n) => { if (n === 3) throw new Error("no more"); }) }), kept = Object.keys((await copyOf(v)).files).length;
  const then = await saveIn(v, f.dir, { state: f.state, step: STEP });
  ok(r.error?.message === "no more" && s.log.heads.length === 2 && kept === 4 && !then.error && then.sent < 800_000 && same((await copyOf(v)).files, f.want), "a step that can't be sealed: the one before it still ends, with its HEAD, and isn't sent again", [r.error?.message, s.log.heads.length, kept, then.sent]);
}
{
  // (another wrote HEAD between the first step and the second)
  const v = await store.volume(), f = filled(10), s = await watched(v, { other: (h) => h.generation === 2 });
  const r = await saveIn(v, f.dir, { state: f.state, step: STEP, store: s });
  ok(r.error?.code === "moved" && s.log.heads.length === 1 && Object.keys((await copyOf(v)).files).length === 2, "HEAD is another's by now: nothing that was sealed after it gets one", [r.error?.code, s.log.heads.length]);
}
{
  // (several at once: a store that says of each when it began and ended)
  const objects = Array.from({ length: 9 }, (_, i) => ({ path: `p${i}`, bytes: new Uint8Array(1000), sha256: "" }));
  const go = async (beside, fails) => { let open = 0, most = 0, begun = 0; const e = await createAll({ ...(beside ? { beside } : {}), create: async () => { const n = ++begun; most = Math.max(most, ++open); await wait(10 + n); open--; if (n === fails) throw new Error(`the ${n}th`); return true; } }, objects).then(() => null, (x) => x.message); return [most, begun, open, e].join(); };
  const got = [await go(() => true), await go(() => false), await go(null), await go((open) => open < 2000), await go(() => true, 2)];
  ok(got[0] === "4,9,0," && got[1] === "1,9,0," && got[2] === "1,9,0," && got[3] === "2,9,0," && /^4,[4-5],0,the 2th$/.test(got[4]), "four at once at most, fewer where the store says so; one that fails is told once none is on its way, and no other is begun", got);
}
{
  // (when there may be another: by what the line did, never on a slow one)
  let slow = 0, ms = 0;
  const s = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) { const b = Buffer.from(await req.arrayBuffer()); await wait(ms); return slow-- > 0 ? new Response("<Code>SlowDown</Code>", { status: 503, headers: { "retry-after": "1" } }) : new Response("", { headers: { etag: `"${createHash("sha256").update(b).digest("hex")}"` } }); } });
  const of = (rate = 0, creds = {}) => new VolumeStore({ volume: "v", pace: new Pace(rate), creds: async () => ({ accessKeyId: "a", secretAccessKey: "b", endpoint: `http://127.0.0.1:${s.port}`, bucket: "c", region: "auto", expires: 1e12, ...creds }) });
  const MB = 1_000_000, body = new Uint8Array(2 * MB), pack = 16 * MB, may = (x) => x.beside(pack, pack);
  const fast = of(), first = may(fast); await fast.create("repo/data/a", body); const then = may(fast);
  slow = 1; await fast.create("repo/data/b", body); const asked = may(fast);
  // (2 MB in 5 s are 400 kB/s: two packs would take 80 s)
  ms = 5000; const lazy = of(); await lazy.create("repo/data/a", body); ms = 0;
  const own = of(300_000); own.up.rate = 100 * MB; const parts = of(0, { may_add: 1e12 }); await parts.create("repo/data/a", body);
  s.stop(true);
  const got = [first, then, asked, may(lazy), lazy.beside(MB, MB), may(own), may(parts)];
  ok(got.join() === "false,true,false,false,true,false,false", "another beside it: not before the line is known, nor on a slow one, at a low rate of the person's, after a \"slow down\", or where room comes in parts", got);
}
ok(!unhandled.length, "nothing goes wrong unheard", unhandled);
done();
