// What the dev server serves that isn't in the repo, fetched once from each publisher and checked before it's kept:
//   - unkernel's Debian image, for this unkernel version: unkernel's own fetchDistro (its GitHub release, checked against
//     its distros.json) into ~/.cache/unkernel/v<version>/, where server.mjs serves /linux-proto/distro/ from;
//   - Claude Code for linux-arm64 (the guest's architecture), from downloads.claude.ai, its sha256 checked against
//     public/agents/manifest.json's binary_sha256, kept gzipped as the page fetches it;
//   - Codex for linux-arm64, npm's platform tarball, its sha512 checked against client.mjs's CODEX_PIN.
// Each step is skipped when its file is there and checks out. Nothing is run. Nothing secret is read or written.
//   npm run provision        (or: node provision.mjs)
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, gzipSync, zstdDecompressSync } from "node:zlib";

const here = new URL(".", import.meta.url).pathname;
const AGENTS = join(here, "public/agents");
const manifest = JSON.parse(readFileSync(join(AGENTS, "manifest.json"), "utf8"));
const client = readFileSync(join(here, "public/client.mjs"), "utf8");

const sha = (alg, b) => createHash(alg).update(b).digest();
async function get(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`GET ${url}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}
// (written beside, then renamed: a file is there whole or not at all)
function keep(path, bytes) { writeFileSync(path + ".part", bytes); renameSync(path + ".part", path); }

// 1. The Debian image
{
  const { fetchDistro } = await import("unkernel/node");
  const path = await fetchDistro("debian");
  console.log(`image: ${path}`);
}

// 2. Claude Code
{
  const m = manifest.claude, out = join(AGENTS, m.served);
  const good = (bin) => bin.length === m.binary_size && sha("sha256", bin).toString("hex") === m.binary_sha256;
  // (a damaged file (cut short, not gzip) counts as not there: replaced by a checked download)
  const have = () => { try { return good(gunzipSync(readFileSync(out))); } catch { return false; } };
  if (existsSync(out) && have()) console.log(`claude: ${out} (already there, checked)`);
  else {
    const bin = zstdDecompressSync(await get(m.source));
    if (!good(bin)) throw new Error(`Claude Code from ${m.source} didn't match the manifest's sha256 and size`);
    keep(out, gzipSync(bin));
    console.log(`claude: ${out} (from ${m.source}, sha256 checked)`);
  }
}

// 3. Codex: the pin as client.mjs has it (its url and npm's sha512), for the arm64 guest
{
  const pin = /aarch64:\s*\{\s*url:\s*"([^"]+)",\s*size:\s*(\d+),\s*integrity:\s*"sha512-([^"]+)"/.exec(client);
  if (!pin) throw new Error("no aarch64 Codex pin in client.mjs");
  const [, url, size, b64] = pin, m = manifest.codex, out = join(AGENTS, m.served);
  if (url !== m.source) throw new Error(`client.mjs pins ${url} but the manifest says ${m.source}`);
  const good = (b) => b.length === Number(size) && sha("sha512", b).toString("base64") === b64;
  if (existsSync(out) && good(readFileSync(out))) console.log(`codex: ${out} (already there, checked)`);
  else {
    const b = await get(url);
    if (!good(b)) throw new Error(`Codex from ${url} didn't match its pinned sha512 and size`);
    mkdirSync(AGENTS, { recursive: true });
    keep(out, b);
    console.log(`codex: ${out} (from ${url}, sha512 checked)`);
  }
}
console.log("provisioned: start the server with node server.mjs");
