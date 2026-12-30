// A folder, a record and a cloud in memory, for the tests in which one read fails (test-cloud-one-read.mjs, test-cloud-old-name.mjs).
import { buildEntry } from "./test-harness.mjs";
export const M = await import("data:text/javascript," + encodeURIComponent(buildEntry("test-cloud-reads-fail-entry.ts")));
const { CloudError, sha256 } = M, enc = new TextEncoder(), dec = new TextDecoder();
/** `fault(what, path)` is asked before each look at the folder, and throws where that is to fail. */
export function folder(fault) {
  const m = new Map(), trash = [];
  const still = async (p, x) => { const was = m.get(p), sha = was ? await sha256(was) : null; return x === undefined || (m.get(p) === was && sha === x); };
  const blocked = (p) => [...m.keys()].some((q) => q.startsWith(p + "/") || p.startsWith(q + "/"));
  return { m, trash,
    async list() { fault("list"); const o = new Map(); for (const [p, b] of m) o.set(p, await sha256(b)); return o; },
    async sha(p) { fault("sha", p); return m.has(p) ? sha256(m.get(p)) : null; },
    async read(p) { fault("read", p); if (!m.has(p)) throw new Error("no " + p); return m.get(p); },
    async write(p, b, x) { if (!(await still(p, x)) || blocked(p)) return false; m.set(p, new Uint8Array(b)); return true; },
    async remove(p, x) { if (!(await still(p, x))) return false; trash.push(dec.decode(m.get(p))); m.delete(p); return true; },
    async rename(a, b, x) { if (!(await still(a, x))) return "changed"; if (m.has(b) || blocked(b)) return "taken"; m.set(b, m.get(a)); m.delete(a); return "done"; },
    watch() { return () => {}; },
    now() { return Object.fromEntries([...m].sort(([a], [b]) => (a < b ? -1 : 1)).map(([p, b]) => [p, dec.decode(b)])); } };
}
export const memStore = () => { const m = new Map(); return { get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, v) }; };
export function cloud() {
  const objects = new Map(); let head = { generation: 0, snapshot: null, index: [] };
  return { objects, head: async () => ({ ...head, index: [...head.index] }), push: async () => ({ push_id: "p", lease_ms: 60000 }), renew: async () => ({ lease_ms: 60000 }),
    putObject: async (_v, _p, n, b) => { objects.set(n, new Uint8Array(b)); },
    commit: async (_v, c) => { if (c.base_generation !== head.generation) throw new CloudError(409, "conflict", "HEAD moved", head); head = { generation: head.generation + 1, snapshot: c.snapshot, index: c.index }; return { generation: head.generation }; },
    read: async (_v, _k, id, r) => { if (!objects.has(id)) throw new CloudError(404, "missing", id); return r ? objects.get(id).slice(r[0], r[1] + 1) : objects.get(id).slice(); } };
}
