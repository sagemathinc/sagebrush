// ci: none (imported by the page's global memory suites, not one itself)
// The page's part of the global memory without a browser (web/agents/global/): a browser of the person's with its store in
// memory and a real signing key, two assembled hosts, and a page's pairing with one.
import { webcrypto } from "node:crypto";
import { join } from "node:path";
import { startHost } from "../../host/src/main.ts";
import { newDevice, pairedClient } from "../../host/test/client.mjs";
import { Gone, livedAt } from "../../host/src/global/records.ts";
import { openBoard } from "./global/board.ts";
import { openCarry } from "../../host/src/global/carry.ts";
import { idOf, openCopy } from "./global/copy.ts";
import { openNotes } from "./global/notes.ts";
import { openOutside } from "./global/outside.ts";
import { openServe } from "./global/serve.ts";
import { openTogether } from "./global/together.ts";
import { openTools } from "./global/tools.ts";
/** Asked as the window asks: a change names the records the note is shown from, as it is now where the test names none. */
const asWindow = (serve, notes) => { const as = (x) => (x && x.shown === undefined && notes.get(x.id) ? { ...x, shown: notes.get(x.id).shown } : x); return (m, p) => serve(m, /^memory\.(edit|change)$/.test(m) ? as(p) : m === "memory.confirm" && Array.isArray(p?.notes) ? { ...p, notes: p.notes.map(as) } : p); };

export const signer = async () => {
  const k = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  const key = Buffer.from(await webcrypto.subtle.exportKey("raw", k.publicKey)).toString("base64url");
  return { key, sign: async (t) => Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.privateKey, Buffer.from(t))).toString("base64url") };
};
let ids = 0;
const memDb = () => {
  const rows = new Map(), id = `page-${String(++ids).padStart(12, "0")}`;
  let told, lived, gone = new Gone();
  return { rows, told: async (next) => (next === undefined ? structuredClone(told) : void (told = structuredClone(next))), load: async () => ({ id, rows: [...rows.values()], lived, gone: gone.list() }), put: async (l, back = []) => { for (const r of l) rows.set(r.id, structuredClone(r)); for (const of of back) gone.back(of); }, remove: async (l, went = []) => { for (const id of l) rows.delete(id); for (const [of, ids] of went) gone.add(of, ids); }, lived: async (now) => (lived = lived ? livedAt(lived, now) : { lived: 0, wall: now }) };
};
/** the page's clock: ms ahead of the real one */
export const clock = { ahead: 0 };
const now = () => Date.now() + clock.ahead;
/** (db, key: those of another, for the same browser once more) */
export const browser = async (o = {}) => {
  const db = o.db ?? memDb(), key = o.key ?? (await signer()), copy = await openCopy({ db, signer: async () => key, theirs: o.theirs, now, most: o.most }), notes = openNotes(copy, now);
  const carry = openCarry(copy), board = await openBoard(copy, notes, { peers: carry.peers, flush: carry.flush, told: db.told, now });
  return { db, key, copy, notes, board, carry, together: openTogether(copy), outside: openOutside(copy, now), tools: openTools(notes, board), call: asWindow(openServe(notes, board), notes) };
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
