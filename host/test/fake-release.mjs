// A stand-in for Sagebrush's release address: a program put there is packed with xz and served over loopback, with the
// pin a host would have for it (kernels/program.ts).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import http from "node:http";
import { platformKey } from "../src/release/upgrade.ts";

const bytes = (b) => ({ sha256: createHash("sha256").update(b).digest("hex"), size: b.length });

export async function fakeRelease() {
  const files = new Map(), asked = [];
  let held = null;
  const server = http.createServer((q, r) => { asked.push(q.url); const b = files.get(q.url); if (!b) return void r.writeHead(404).end(); r.writeHead(200, { "content-length": b.length }); const w = held; held = null; if (!w) return void r.end(b); r.write(b.subarray(0, b.length >> 1)); w.then(() => r.end(b.subarray(b.length >> 1))); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    url, asked,
    /** the next answer stops half way until `wait` is over */
    hold(wait) { held = wait; },
    /** `program` (a script's text) as `version`; `serve`: other bytes given in place of the pinned ones */
    put(version, program, serve) {
      const x = spawnSync("xz", ["-c"], { input: program, maxBuffer: 1 << 28 }), b = x.stdout, name = "sagebrush-test.xz";
      if (x.status !== 0) throw new Error("this test needs xz");
      files.set(`/v${version}/${name}`, serve ? serve(b) : b);
      return { url, pinned: { version, files: { [platformKey()]: { name, ...bytes(b), exe: bytes(Buffer.from(program)) } } } };
    },
    close() { server.close(); server.closeAllConnections?.(); },
  };
}
