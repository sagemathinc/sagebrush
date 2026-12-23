// The pinned zone data for the browser (tzdata/, scripts/tzdata-import.mjs),
// as engine files: the zones in a few packs, by region, each by its content's
// SHA-256 (lib/tzdata/<sha256>.tzif), and an index, zone name -> its pack's
// SHA-256 (lib/tzdata/index-<sha256>.json; under lib/, a published engine's are
// kept, as the library's chunks are: web/engines.ts). One file per zone was
// 345 of the 600 files the offline catalog may hold (web/offline-inventory.mts).
// A pack is a line of JSON, {"format": "sagebrush-tzpack", "zones": {name:
// [offset, length]}}, and then its zones' TZif files one after another, the
// offsets counted from the line's end; zones whose files are the same share
// one. The worker's library manifest carries only the index's reference
// (web/lib-chunks.mts's LibManifest.tzdata); the browser's time module
// (lib/_pytime.py) fetches the index and its own zone's pack the first time it
// is imported, each checked against its SHA-256 (web/lib-lazy.ts, as the
// library's chunks are).
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, lstatSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { ChunkRef } from "./lib-chunks.mts";

const sha256 = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");

function walk(dir: string, base = dir, out: string[] = []): string[] {
  for (const f of readdirSync(dir).sort()) {
    const p = join(dir, f), st = lstatSync(p);
    if (st.isSymbolicLink()) throw new Error(`${p}: a symbolic link`);
    if (st.isDirectory()) walk(p, base, out);
    else if (st.isFile()) out.push(relative(base, p).split(sep).join("/"));
  }
  return out;
}

// The packs' groups: a zone file goes with the first of these that has one of its names' regions (so US/Eastern's is
// America/New_York's), and any other (Factory, EST5EDT, a region tzdata adds later) with the last
const GROUPS = [["America"], ["Europe"], ["Asia"], ["Africa"], ["Atlantic", "Indian", "Pacific", "Australia", "Antarctica"], []];
const PACK_BYTES = 16 * 1024; // (a group larger than this is cut into even packs of about this)

/** The zone files (name -> bytes) as packs, in a fixed order: each the names it holds and its bytes. */
export function packZones(zoneFiles: Map<string, Uint8Array>): { names: string[]; bytes: Uint8Array }[] {
  const same = new Map<string, { names: string[]; bytes: Uint8Array }>();
  for (const name of [...zoneFiles.keys()].sort()) {
    const bytes = zoneFiles.get(name)!, h = sha256(bytes);
    if (!same.has(h)) same.set(h, { names: [], bytes });
    same.get(h)!.names.push(name);
  }
  const region = (name: string) => name.slice(0, Math.max(0, name.indexOf("/")));
  const groups = GROUPS.map(() => [] as { names: string[]; bytes: Uint8Array }[]);
  for (const f of same.values()) {
    const i = GROUPS.findIndex((g) => f.names.some((n) => g.includes(region(n))));
    groups[i < 0 ? GROUPS.length - 1 : i].push(f);
  }
  const packs: { names: string[]; bytes: Uint8Array }[] = [];
  for (const group of groups) {
    const total = group.reduce((n, f) => n + f.bytes.length, 0), count = Math.ceil(total / PACK_BYTES);
    const cut: (typeof group)[] = Array.from({ length: count }, () => []);
    let at = 0;
    for (const f of group) {
      cut[Math.floor((at * count) / total)].push(f);
      at += f.bytes.length;
    }
    for (const files of cut.filter((c) => c.length)) {
      const zones: Record<string, [number, number]> = {};
      let offset = 0;
      for (const f of files) {
        for (const n of f.names) zones[n] = [offset, f.bytes.length];
        offset += f.bytes.length;
      }
      const head = JSON.stringify({ format: "sagebrush-tzpack", zones }) + "\n";
      packs.push({ names: Object.keys(zones), bytes: Buffer.concat([Buffer.from(head), ...files.map((f) => f.bytes)]) });
    }
  }
  return packs;
}

/** The engine files (name -> bytes) and the index's reference, for the
 * repository at root. */
export function tzdataChunks(root: string): { ref: ChunkRef & { version: string }; files: Map<string, Uint8Array> } {
  const source = JSON.parse(readFileSync(join(root, "tzdata", "source.json"), "utf8"));
  const zoneDir = join(root, "tzdata", "zoneinfo");
  const files = new Map<string, Uint8Array>();
  const names = walk(zoneDir), packOf = new Map<string, string>();
  for (const { names: held, bytes } of packZones(new Map(names.map((name) => [name, readFileSync(join(zoneDir, name))])))) {
    const h = sha256(bytes);
    files.set(`lib/tzdata/${h}.tzif`, bytes);
    for (const name of held) packOf.set(name, h);
  }
  const zones: Record<string, string> = Object.fromEntries(names.map((name) => [name, packOf.get(name)!]));
  if (Object.keys(zones).length !== source.zones) throw new Error(`tzdata/: ${Object.keys(zones).length} zone files, not the ${source.zones} of tzdata ${source.version} (node scripts/tzdata-import.mjs --check)`);
  const index = new TextEncoder().encode(JSON.stringify({ format: "sagebrush-tzdata", version: source.version, zones }));
  const ih = sha256(index);
  const file = `lib/tzdata/index-${ih}.json`;
  files.set(file, index);
  return { ref: { file, sha256: ih, size: index.length, version: source.version }, files };
}
