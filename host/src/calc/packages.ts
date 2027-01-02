// The packages of Sagebrush's own published list (pandas and the others) for a calculation under the lock: fetched by the host, outside
// the lock, the first time a model's code names one. The list is pinned here by its sum and names each file by its own, so what comes is
// what was published with this version or it isn't kept. Each file is one text that is only laid down: nothing is unpacked, no step of a
// package runs, and a file's name is its sum and never one that the list or a package says. The program checks the sums again as it
// reads them (src/pkgset.ts). Any other package isn't fetched.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type PackageSet = { /** the list's own SHA-256 */ id: string; /** what its packages are imported as */ names: string[]; /** the notebook program it goes with (kernels/program.json): an older one refuses a newer list */ goesWith?: string };
export const SET: PackageSet = { id: "be23ddce1bb116fb729e114f45fb6a2dd91a1fdfae8ebb0dda265bb25ea2a497", goesWith: "0.10.12", names: ["pandas", "sklearn", "PIL", "numba"] };
export const FROM = "https://sagebrush.space", LIST_MOST = 256 << 10, FILE_MOST = 8 << 20, FILES_MOST = 64;
const HEX = /^[0-9a-f]{64}$/, sum = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

export type Packages = {
  /** the ones of the list that this code names */ named(code: string): string[];
  /** the folder to read and the list's file; fetched first where it isn't here. Throws, in words, where it can't be had */ ready(signal: AbortSignal): Promise<{ dir: string; file: string }>;
};
export function openPackages(o: { dir: string; from?: string; set?: PackageSet; waitMs?: number }): Packages {
  const set = o.set ?? SET, from = o.from ?? FROM, lists = join(o.dir, "pkgset"), files = join(o.dir, "pkg"), list = join(lists, `${set.id}.json`);
  if (!HEX.test(set.id)) throw new Error("the list's name is its sum");
  /** a file that is here and whole; null: fetch it */
  const here = (p: string, id: string): Uint8Array | null => { try { if (!lstatSync(p).isFile()) return null; const b = readFileSync(p); return sum(b) === id ? b : null; } catch { return null; } };
  async function get(what: string, id: string, most: number, size: number | null, signal: AbortSignal): Promise<Uint8Array> {
    const r = await fetch(`${from}/${what}/${id}.json`, { redirect: "error", headers: { "accept-encoding": "identity" }, signal: AbortSignal.any([signal, AbortSignal.timeout(o.waitMs ?? 60_000)]) });
    if (r.status !== 200 || !r.body) { await r.body?.cancel(); throw new Error(`it answered ${r.status}`); }
    const parts: Uint8Array[] = []; let n = 0;
    for await (const b of r.body as unknown as AsyncIterable<Uint8Array>) { n += b.length; if (n > (size ?? most)) throw new Error("it sent more than it should"); parts.push(b); }
    const b = Buffer.concat(parts); if (sum(b) !== id || (size !== null && b.length !== size)) throw new Error("what it sent isn't what was published");
    return b;
  }
  const keep = (p: string, b: Uint8Array) => { const t = `${p}.${process.pid}.part`; rmSync(t, { force: true }); writeFileSync(t, b, { mode: 0o600, flag: "wx" }); renameSync(t, p); };
  /** the files a list names: their sums and sizes, and nothing else of it is used */
  function refs(b: Uint8Array): { id: string; size: number }[] {
    const l = new Map<string, number>(), all = (JSON.parse(Buffer.from(b).toString("utf8")) as { packages?: Record<string, { src?: unknown; js?: unknown; pre?: Record<string, unknown> }> }).packages ?? {};
    for (const p of Object.values(all)) for (const r of [p.src, p.js, ...Object.values(p.pre ?? {})] as ({ sha256?: unknown; size?: unknown } | undefined)[]) if (r) {
      if (typeof r.sha256 !== "string" || !HEX.test(r.sha256) || !Number.isSafeInteger(r.size) || (r.size as number) < 1 || (r.size as number) > FILE_MOST) throw new Error("its list isn't in order");
      l.set(r.sha256, r.size as number);
    }
    if (!l.size || l.size > FILES_MOST) throw new Error("its list isn't in order");
    return [...l].map(([id, size]) => ({ id, size }));
  }
  let whole = false, going: Promise<void> | null = null;
  async function fetchAll(signal: AbortSignal) {
    for (const d of [o.dir, lists, files]) { mkdirSync(d, { recursive: true, mode: 0o700 }); if (!lstatSync(d).isDirectory()) throw new Error("its folder here isn't a folder"); }
    const was = here(list, set.id), b = was ?? await get("pkgset", set.id, LIST_MOST, null, signal);
    for (const r of refs(b)) { const p = join(files, `${r.id}.json`); if (!here(p, r.id)) keep(p, await get("pkg", r.id, FILE_MOST, r.size, signal)); }
    if (!was) keep(list, b); // (last: where the list lies, all its files do)
    whole = true;
  }
  const word = new RegExp(`\\b(?:${set.names.join("|")})\\b`, "g");
  return {
    named: (code) => [...new Set(code.match(word) ?? [])],
    async ready(signal) {
      if (!whole || !existsSync(list)) {
        // (two chats at once: one fetch. If the one that began it is stopped, the other begins anew)
        while (going) { await Promise.race([going.catch(() => {}), new Promise<void>((go) => signal.addEventListener("abort", () => go(), { once: true }))]); signal.throwIfAborted(); }
        if (!whole || !existsSync(list)) try { await (going = fetchAll(signal)); } finally { going = null; }
      }
      return { dir: o.dir, file: list };
    },
  };
}
