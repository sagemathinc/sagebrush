// ci: web-runner order=494 runner=bun
// `?cloud=mock` (DEV; web/cloud-volume/mock-demo.ts, through the page's lazy cloud chunk web/workspace/cloud-boot.ts):
// the mock Cloud's volumes registered as Files locations, and seen by the Files section even though the chunk is built
// apart from the page (each bundle has its own copy of locations.ts: the registry is one per page). No browser.
//   bun web/cloud-volume/test-mock-demo.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { CLOUD_KIND } from "./location.ts";

const here = dirname(fileURLToPath(import.meta.url));
// (each built on its own, as web/build.ts builds the page and sagebrush-cloud.js)
const out = mkdtempSync(join(tmpdir(), "sb-cloud-mock-"));
const bundle = async (entry, name) => {
  const file = join(out, name);
  writeFileSync(file, execFileSync("bun", ["build", join(here, entry), "--format", "esm", "--target", "browser"], { encoding: "utf8" }));
  return import(file);
};
const chunk = await bundle("../workspace/cloud-boot.ts", "sagebrush-cloud.mjs");
const page = await bundle("../workspace/locations.ts", "page.mjs");

let failures = 0, checks = 0;
const ok = (c, msg, detail) => { checks++; if (!c) { failures++; console.log("FAIL " + msg + (detail !== undefined ? "  " + JSON.stringify(detail) : "")); } };
const ids = () => page.locations().map((l) => l.id);

// (an address that isn't ?cloud=mock: nothing registered; the workspace never touched)
for (const search of ["", "?cloud=", "?cloud=mockx", "?cloud=MOCK", "?other=mock"]) {
  const ws = new Proxy({}, { get: () => { throw new Error("the workspace was touched"); } });
  ok((await chunk.bootCloud(ws, { search, device: "d" })) === null && ids().length === 0, `${JSON.stringify(search)}: nothing registered, the workspace untouched`, ids());
}

// (?cloud=mock: the demo's volumes registered from the chunk, seen by the page's own copy of the registry)
let told = 0;
const off = page.onLocations(() => told++);
const ws = new Proxy({}, { get: () => { throw new Error("the workspace was touched"); } });
ok((await chunk.bootCloud(ws, { search: "?cloud=mock", device: "d" })) === null, "?cloud=mock: booted without the workspace or a passphrase");
ok(JSON.stringify(ids()) === JSON.stringify(["cloud:mock-research", "cloud:mock-locked"]) && told === 2, "…its volumes seen by the page's registry (a bundle built apart), and its listeners told", { ids: ids(), told });
const [research, locked] = page.locations();
ok(research.kind === CLOUD_KIND && research.writable() === false && research.status() === "online" && locked.status() === "locked", "one volume online and read-only, one locked");
const top = await research.list("/");
ok(JSON.stringify(top.map((e) => e.path)) === JSON.stringify(["/data", "/papers", "/README.txt"]), "the demo's top folder", top.map((e) => e.path));
const papers = await research.list("/papers");
ok(papers.every((e) => e.pinned) && papers.find((e) => e.path === "/papers/draft.tex").pending === "uploading" && papers.find((e) => e.path === "/papers/refs.bib").cached === "all", "a folder kept on this device, a file going up, one all here", papers);
ok((await research.list("/data")).find((e) => e.path === "/data/old-run.bin").error?.includes("damaged"), "a damaged file says so");
ok((await research.list(research.trashDir)).map((e) => e.path.replace(/^trash:\d+/, "trash:")).join() === "trash:/notes.txt", "something in Trash");
let lockedSaid = "";
try { await locked.list("/"); } catch (e) { lockedSaid = e.code; }
ok(lockedSaid === "locked", "the locked one refuses (never empty)");
off();
rmSync(out, { recursive: true, force: true });

console.log(failures ? `FAIL: ${failures} of ${checks} checks` : `ok: ?cloud=mock, ${checks} checks`);
process.exit(failures ? 1 : 0);
