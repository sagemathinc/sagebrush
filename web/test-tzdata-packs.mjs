// ci: web-browser/board-unit.2 order=132 runner=bun
// The pinned zone data's packs (web/tzdata-chunks.mts) as the worker reads them (web/lib-lazy.ts): every zone and alias
// gives exactly its file in tzdata/zoneinfo; a pack is fetched once for all its zones; a failed or wrong fetch gives
// its error, keeps nothing and can be tried again; and the files are few, as the offline catalog's cap needs.
//   bun web/test-tzdata-packs.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { packZones, tzdataChunks } from "./tzdata-chunks.mts";

let fails = 0;
const ok = (c, what) => { if (!c) fails++; console.log((c ? "ok   " : "FAIL ") + what); };
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const zoneFile = (name) => readFileSync(join(root, "tzdata", "zoneinfo", name));
const built = tzdataChunks(root);
const index = JSON.parse(Buffer.from(built.files.get(built.ref.file)).toString());
const names = Object.keys(index.zones);
const count = JSON.parse(readFileSync(join(root, "tzdata", "source.json"), "utf8")).zones;

let n = 0;
// A fresh worker (lib-lazy is module state), its fetches counted by file; `serve` may answer one otherwise, or throw
async function worker(serve = () => undefined) {
  const g = globalThis, fetched = [];
  g.__SB_LIB__ = { build: "b", files: {}, chunks: {}, modes: {}, packages: { registry: { packages: {} }, dirs: {} }, tzdata: built.ref };
  g.__SB_FILES__ = Object.fromEntries([...built.files.keys()].map((f) => [f, "x:" + f]));
  g.__SAGEBRUSH_FETCH_SYNC__ = (url) => {
    const f = url.slice(2);
    fetched.push(f);
    return serve(f, fetched.length) ?? new Uint8Array(built.files.get(f));
  };
  await import("./lib-lazy.ts?tz=" + ++n);
  return { zone: g.__SAGEBRUSH_TZDATA__, zones: g.__SAGEBRUSH_TZDATA_ZONES__, fetched };
}
const said = (f) => { try { f(); return null; } catch (e) { return e.message; } };
const same = (a, b) => a !== null && Buffer.from(a).equals(b);

{
  const w = await worker();
  ok(names.length === count && JSON.stringify(w.zones()) === JSON.stringify(names), `the index lists all ${count} zones`);
  const wrong = names.filter((z) => !same(w.zone(z), zoneFile(z)));
  ok(wrong.length === 0, `every zone and alias gives exactly its file's bytes (${names.length - wrong.length} of ${names.length})${wrong.length ? ": not " + wrong.slice(0, 5).join(", ") : ""}`);
  ok(w.fetched.length === built.files.size && new Set(w.fetched).size === w.fetched.length, `all of them fetch each file once (${w.fetched.length} fetches)`);
  ok(w.zone("Europe/Nowhere") === null && w.zone("__proto__") === null && w.fetched.length === built.files.size, "a name the data has not: null, and nothing fetched");
}
{
  const w = await worker();
  const [a, b] = names.filter((z) => index.zones[z] === index.zones["Europe/London"] && z !== "Europe/London");
  const london = w.zone("Europe/London");
  ok(w.fetched.length === 2 && w.fetched[1] === `lib/tzdata/${index.zones["Europe/London"]}.tzif`, "one zone fetches the index and its own pack");
  london.fill(0);
  ok(same(w.zone(a), zoneFile(a)) && same(w.zone(b), zoneFile(b)) && w.fetched.length === 2, `${a} and ${b}, in the same pack, fetch nothing more`);
  ok(same(w.zone("Europe/London"), zoneFile("Europe/London")), "a caller that writes to a zone's bytes changes only its own copy");
}
{
  const w = await worker((f, i) => { if (i === 2) throw new Error("HTTP 503"); });
  ok(said(() => w.zone("Asia/Tokyo")) === "HTTP 503", "a failed fetch of a pack says its own error");
  ok(same(w.zone("Asia/Tokyo"), zoneFile("Asia/Tokyo")) && w.fetched.length === 3, "the next use fetches the pack again, and has the zone");
}
{
  const w = await worker((f, i) => { if (i === 2) { const b = new Uint8Array(built.files.get(f)); b[b.length - 1] ^= 1; return b; } });
  ok(said(() => w.zone("Asia/Tokyo")) === "the zone data's Asia/Tokyo is not the one this worker was built with", "a pack with one bit changed: refused");
  ok(same(w.zone("Asia/Tokyo"), zoneFile("Asia/Tokyo")), "and not kept: the next use has the zone");
}
{
  const w = await worker();
  globalThis.__SB_FILES__ = { [built.ref.file]: "x:" + built.ref.file };
  ok(said(() => w.zone("Asia/Tokyo")) === "the zone data is not in this file's engine", "a downloaded file without the pack says so");
}
{
  ok(built.files.size <= 20, `the zone data is at most 20 files (${built.files.size})`);
  const all = new Map(names.map((z) => [z, zoneFile(z)]));
  const packs = packZones(all), again = packZones(new Map([...all].reverse()));
  ok(packs.length === again.length && packs.every((p, i) => Buffer.from(p.bytes).equals(again[i].bytes)), "the packs don't depend on the order the files are read in");
  ok(index.zones["US/Eastern"] === index.zones["America/New_York"], "names with the same file share its one copy (US/Eastern, America/New_York)");
  ok(packZones(new Map([["Mars/Olympus", Buffer.from("TZif")]])).length === 1, "a region with no group of its own is still packed");
}
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
