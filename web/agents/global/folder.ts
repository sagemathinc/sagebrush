// The page's copy as files in My files (workspace/global-folder.ts): this browser's own, `<its id>-<n>.jsonl`, each filled
// up to its size and then left as it is; and the other browsers', as they came. A record that some file has already goes
// in no other. A file's bytes are kept as they are, for its SHA-256 is what the sync goes by.
import type { Folder } from "../../workspace/global-folder";
import { type Copy, type Db, hashOf, type Row, type Shard } from "./copy";

export const SHARD_RECORDS = 256, SHARD_BYTES = 512 * 1024;
const dec = new TextDecoder(), enc = new TextEncoder();
export function openFolder(copy: Copy, db: Db): Folder & { /** how many of the person's and this page's records no file has yet */ unsent(): number } {
  /** What came from hosts waits for the first look into the volume, which most likely has it. */
  let looked = false;
  const mine = (r: Row) => !r.shard && (looked || !r.from);
  async function fill() {
    const list = [...copy.rows()].filter(mine).sort((a, b) => a.got - b.got || (a.id < b.id ? -1 : 1));
    if (!list.length) return;
    const own = (await db.shards()).filter((s) => s.own), num = (s: Shard) => Number(/-(\d+)\.jsonl$/.exec(s.name)![1]);
    let cur = own.sort((a, b) => num(a) - num(b)).at(-1), text = cur?.text ?? "", n = text ? text.split("\n").length - 1 : 0, k = cur ? num(cur) : 1;
    const shards: Shard[] = [], marks: Row[] = [], close = () => { if (text) shards.push({ name: `${copy.me}-${k}.jsonl`, text, sha: hashOf(text), own: true }); };
    for (const r of list) {
      const line = `${JSON.stringify(r.rec)}\n`;
      if (n && (n >= SHARD_RECORDS || text.length + line.length > SHARD_BYTES)) { close(); k++; text = ""; n = 0; }
      text += line; n++;
      marks.push({ ...r, shard: `${copy.me}-${k}.jsonl` });
    }
    close();
    await copy.mark(marks, shards);
  }
  let filling: Promise<void> = Promise.resolve();
  const subs = new Set<() => void>();
  return {
    async list() {
      await (filling = filling.catch(() => {}).then(fill));
      if (!looked) setTimeout(() => { looked = true; for (const f of subs) f(); }, 20_000);
      return new Map((await db.shards()).map((s) => [s.name, s.sha]));
    },
    async read(name) { const s = (await db.shards()).find((x) => x.name === name); if (!s) throw new Error(`no ${name}`); return enc.encode(s.text); },
    async write(name, bytes) {
      const text = dec.decode(bytes), l = text.split("\n").filter(Boolean).slice(0, 20_000).map((x) => { try { return JSON.parse(x); } catch { return null; } });
      const r = await copy.add(l, "my-files", name);
      if (r.refused.length) console.info(`global: ${r.refused.length} of ${l.length} in ${name} aren't taken: ${r.refused[0].why}`);
      // (one of this browser's own, read back: this copy is one it made before it was cleared, so it's left as it is)
      await copy.mark([], [{ name, text, sha: hashOf(bytes), ...(name.startsWith(`${copy.me}-`) ? { own: true as const } : {}) }]);
    },
    // (its records stay here, and go in a file of this browser's)
    async remove(name) { await copy.mark([...copy.rows()].filter((r) => r.shard === name).map(({ shard: _s, ...r }) => r), [], name); },
    watch(f) { subs.add(f); const off = copy.onChange(() => f()); return () => { subs.delete(f); off(); }; },
    unsent: () => [...copy.rows()].filter((r) => !r.from && !r.shard && !r.there).length,
  };
}
