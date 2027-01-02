// For the tests of large files where the built core has no calls for them (web/workspace/cloud-core.ts Parts): the same calls made of
// what it has. What is added is stored as files of a version that nobody names, each called by its hash; a file made of pieces is written
// whole. So only for made-up files that fit in memory. With a core that has them, it is given back as it is.
import { createHash } from "node:crypto";

const MIB = 1 << 20, sha = (b) => createHash("sha256").update(b).digest("hex");
export function withParts(core) {
  // (what is stored, by the version it's in: for all volumes of a test together, looked up by the index files that a repo has loaded)
  const stored = new Map(), made = new Map();
  const wrap = (repo) => {
    if (repo.parts) return repo;
    let open = new Map(), index = [];
    const known = (id) => index.some((i) => stored.get(i)?.has(id));
    const bytesOf = (id) => { for (const i of index) { const b = stored.get(i)?.get(id); if (b) return b; } return null; };
    const kind = (k) => Object.assign(new Error(k), { kind: k });
    const own = {
      loadIndex: async (ids, fetch) => { if (open.size) throw kind("BadPieces"); await repo.loadIndex(ids, fetch);
        // (one that says what several say: host/src/drive/repo-key.ts mergeIndexes)
        for (const i of ids) if (!stored.has(i)) stored.set(i, new Map(index.flatMap((x) => [...(stored.get(x) ?? [])])));
        index = [...ids]; },
      edit: async (base, changes, fetch, o) => {
        if (open.size) throw kind("BadPieces");
        const out = [];
        for (const { pieces, ...c } of changes) {
          if (!pieces) { out.push(c); continue; }
          const l = pieces.ids.map((id) => { const b = bytesOf(id); if (!b) throw kind("MissingBlob"); return b; }), b = Buffer.concat(l);
          if (b.length !== pieces.size) throw kind("BadPieces");
          out.push({ ...c, bytes: new Uint8Array(b) });
        }
        const s = await repo.edit(base, out, fetch, o), fresh = s.index.filter((i) => !index.includes(i)), had = new Map();
        for (const c of changes) if (c.pieces) for (const id of c.pieces.ids) had.set(id, bytesOf(id)); else if (c.bytes) for (let i = 0; i < c.bytes.length; i += MIB) { const b = c.bytes.subarray(i, i + MIB); had.set(sha(b), b.slice()); }
        for (const i of fresh) stored.set(i, had);
        index = [...s.index];
        return s;
      },
    };
    const parts = {
      add: async (part) => { const ids = []; for (let i = 0; i < part.length; i += MIB) { const b = part.subarray(i, i + MIB), id = sha(b); ids.push(id); if (!known(id)) open.set(id, b.slice()); } return { ids, objects: [] }; },
      step: async (head) => {
        if (head.join() !== index.join()) throw kind("OtherIndex");
        if (!open.size) return { objects: [], index, snapshot: "" };
        const s = await repo.edit(null, [...open].map(([id, bytes]) => ({ path: id, bytes, mtime_ms: 0 })), async () => { throw new Error("nothing is read for this"); }, { device: "", time_ms: Date.now() });
        for (const i of s.index) if (!index.includes(i)) stored.set(i, open);
        open = new Map(); index = [...s.index];
        return { ...s, objects: s.objects.filter((x) => x.role !== "snapshot"), snapshot: "" };
      },
      letGo: async () => { open = new Map(); },
      missing: async (ids) => ids.flatMap((id, i) => (known(id) ? [] : [i])),
      pieces: async (snap, path, fetch) => { const b = await repo.read(snap, path, fetch), l = []; for (let i = 0; i < b.length; i += MIB) { const x = b.subarray(i, i + MIB), id = sha(x); made.set(id, x.slice()); l.push({ id, bytes: x.length }); } return l; },
      part: async (ids) => new Uint8Array(Buffer.concat(ids.map((id) => made.get(id)))),
    };
    return new Proxy(repo, { get: (t, k) => (k === "parts" ? parts : k in own ? own[k] : typeof t[k] === "function" ? t[k].bind(t) : t[k]) });
  };
  return new Proxy(core, { get: (t, k) => (/^open/.test(String(k)) ? async (...a) => wrap(await t[k](...a)) : typeof t[k] === "function" ? t[k].bind(t) : t[k]) });
}
