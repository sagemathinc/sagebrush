// ci: none (imported by the page's global memory suites, not one itself)
// The page's part of the global memory without a browser (web/agents/global/): a browser of the person's with its store in
// memory and a real signing key, two assembled hosts, and a page's pairing with one.
import { webcrypto } from "node:crypto";
import { join } from "node:path";
import { startHost } from "../../host/test/host-yes.mjs";
import { newDevice, pairedClient } from "../../host/test/client.mjs";
import { openBoard } from "./global/board.ts";
import { openCarry } from "../../host/src/global/carry.ts";
import { idOf, openCopy } from "./global/copy.ts";
import { storedIn } from "./global/stored.ts";
import { openNotes } from "./global/notes.ts";
import { openServe } from "./global/serve.ts";
import { openTogether } from "./global/together.ts";
import { openTools } from "./global/tools.ts";

export const signer = async () => {
  const k = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  const key = Buffer.from(await webcrypto.subtle.exportKey("raw", k.publicKey)).toString("base64url");
  return { key, sign: async (t) => Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.privateKey, Buffer.from(t))).toString("base64url") };
};
let ids = 0;
/** as db.ts, in memory: a transaction at a time, all of it or nothing (rows: what's stored) */
export const memStore = () => {
  const rows = new Map(), meta = new Map(), id = `page-${String(++ids).padStart(12, "0")}`, copy = structuredClone;
  let last = Promise.resolve();
  const use = (write, run) => (last = last.catch(() => {}).then(async () => {
    const r = new Map(rows), m = new Map(meta), can = () => { if (!write) throw new Error("only reads"); };
    const table = (t, key) => ({ get: async (k) => copy(t.get(k)), put: (v, k) => { can(); t.set(key ? v.id : k, copy(v)); }, delete: (k) => { can(); t.delete(k); }, all: async () => copy([...t.values()]) });
    const out = await run({ records: table(r, true), meta: table(m) });
    for (const [x, y] of [[rows, r], [meta, m]]) { x.clear(); for (const [k, v] of y) x.set(k, v); }
    return out;
  }));
  return { rows, meta, use, newId: () => id };
};
const memDb = () => { const s = memStore(); return { rows: s.rows, meta: s.meta, ...storedIn(s.use, s.newId) }; };
/** the page's clock: ms ahead of the real one. `stop`: it stands still while that runs, so what two tabs say of one moment
 *  can be compared to the millisecond */
export const clock = {
  ahead: 0, still: undefined,
  now: () => (clock.still ?? Date.now()) + clock.ahead,
  stop: (run) => {
    if (clock.still !== undefined) return run();
    clock.still = Date.now();
    const go = () => { clock.still = undefined; };
    let r; try { r = run(); } catch (e) { go(); throw e; }
    return typeof r?.then === "function" ? r.finally(go) : (go(), r);
  },
};
const now0 = clock.now;
/** (db, key: those of another, for the same browser once more; now: a clock of its own; most, share, tell: copy.ts) */
export const browser = async (o = {}) => {
  const now = o.now ?? now0;
  const db = o.db ?? memDb(), key = o.key ?? (await signer()), copy = await openCopy({ db, signer: async () => key, theirs: o.theirs, now, most: o.most, share: o.share, tell: o.tell }), notes = openNotes(copy, now);
  const carry = openCarry(copy, o.laterMs), board = await openBoard(copy, notes, { peers: carry.peers, flush: carry.flush, told: db.told, tell: () => o.tell?.([]), now });
  return { db, key, copy, notes, board, carry, together: openTogether(copy), tools: openTools(notes, board), call: openServe(notes, board) };
};
/** Tabs of one browser, which tell each other as global/index.ts has it: each as `browser`'s; `heard`: once all told is taken. */
export const tabsOf = () => {
  const l = [], last = new Map();
  return {
    open: async (o = {}) => { let x = null; x = await browser({ ...(l[0] ? { db: l[0].db, key: l[0].key } : {}), ...o, tell: (ids) => { for (const y of l) if (y !== x) last.set(y, y.copy.heard(ids).then(y.board.heard).catch(() => {})); } }); l.push(x); return x; },
    shut: (x) => { l.splice(l.indexOf(x), 1); x.carry.stop(); x.copy.stop(); },
    heard: async () => { for (let was; was !== [...last.values()].at(-1); ) { was = [...last.values()].at(-1); await Promise.all(last.values()); } },
  };
};
export const host = (home, name) => startHost({ dir: join(home, name), name, work: join(home, `${name}-w`), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: null, codex: null }, log: () => {} });
/** A page's connection to a host, as carry.ts has it. */
export const pair = async (H, device = newDevice()) => {
  const c = (await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device }, { kind: "browser", code: H.pairingLink().code })).client;
  return { id: H.transport.keys.id, client: c, call: (m, p) => c.call(m, p, 20_000) };
};
/** What is new goes to the hosts and comes from them. */
export const settle = async (P, ...peers) => {
  for (let i = 0; i < 3; i++) { for (const p of peers) P.carry.news(p.id); await new Promise((r) => setTimeout(r, 400)); await P.carry.settled(); }
};
/** What a record says it comes after: records, or their ids. */
export const after = (...l) => ({ after: l.map((r) => (typeof r === "string" ? r : idOf(r))), n: 1 + Math.max(0, ...l.map((r) => r.n ?? 0)) });
/** What a host's agent wrote, as a record. */
export const said = (kind, of, data, by = {}, ...l) => ({ v: 2, kind, of, ...after(...l), by: { host: "hostA", name: "lite", conversation: "x", ...by }, data });
