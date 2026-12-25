// A stand-in for the registry the agents' programs are downloaded from (host/src/agents/programs.ts), for the suites that
// install one: a package each for Claude Code and Codex, the stand-ins in test/stubs inside, made big with random bytes.
//   R.programs     startHost's `programs`: none on the PATH, these pins, short waits between tries
//   R.limit        how many bytes of a package may go out so far (a slow line: raise it to let more through)
//   R.breakAt      the connection is broken there, once, and it's null again; R.then: R.status from then on
//   R.status       another answer than the package (404, 503); R.ranges: false, one that knows nothing of ranges
//   R.asked        each request: {name, from}
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

const STUBS = new URL("./stubs/", import.meta.url).pathname;
export async function registry(home, { mb = 4 } = {}) {
  const files = {};
  for (const name of ["claude", "codex"]) {
    const top = join(home, "registry", name), dir = join(top, "package");
    mkdirSync(dir, { recursive: true });
    copyFileSync(join(STUBS, name), join(dir, name)); chmodSync(join(dir, name), 0o755);
    writeFileSync(join(dir, "padding"), randomBytes(mb * 1e6));
    const tgz = join(top, `${name}.tgz`);
    if (Bun.spawnSync(["tar", "-czf", tgz, "-C", top, "package"]).exitCode !== 0) throw new Error("tar");
    files[name] = readFileSync(tgz);
  }
  const R = { files, limit: Infinity, breakAt: null, then: null, status: 200, ranges: true, asked: [] };
  const server = createServer(async (req, res) => {
    const name = /^\/(claude|codex)\.tgz$/.exec(req.url)?.[1], all = files[name];
    const from = R.ranges ? Number(/^bytes=(\d+)-$/.exec(req.headers.range ?? "")?.[1] ?? 0) : 0;
    R.asked.push({ name, from });
    if (R.status !== 200) { res.writeHead(R.status); return res.end(); }
    res.writeHead(from ? 206 : 200, { "content-type": "application/octet-stream", "content-length": all.length - from, ...(from ? { "content-range": `bytes ${from}-${all.length - 1}/${all.length}` } : {}) });
    res.flushHeaders();
    let gone = false;
    res.on("close", () => (gone = true));
    for (let at = from; at < all.length && !gone;) {
      if (R.breakAt !== null && at >= R.breakAt) { R.breakAt = null; R.status = R.then ?? R.status; await new Promise((r) => setTimeout(r, 50)); return res.destroy(); } // (what was written goes out first)
      const to = Math.min(all.length, at + (32 << 10), R.limit, R.breakAt ?? Infinity);
      if (to <= at) { await new Promise((r) => setTimeout(r, 10)); continue; }
      res.write(all.subarray(at, to)); at = to;
      await new Promise((r) => setTimeout(r, 1));
    }
    if (!gone) res.end();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const pin = (name, version) => ({ version, platforms: { "test-x": { tarball: `http://127.0.0.1:${server.address().port}/${name}.tgz`, integrity: `sha512-${createHash("sha512").update(files[name]).digest("base64")}`, bin: `package/${name}`, size: files[name].length } } });
  R.pins = { claude: pin("claude", "2.1.354"), codex: pin("codex", "0.171.0") };
  R.programs = { which: () => null, pins: R.pins, platform: "test-x", retryMs: 20 };
  R.stop = () => { server.closeAllConnections?.(); server.close(); };
  return R;
}
