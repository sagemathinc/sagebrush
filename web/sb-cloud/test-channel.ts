// The page: master's PageChannel serving the worker with routeByMount: /home/user/cloud from the sb cloud volume
// (read-only, through proxy.mjs), everything else from a tiny in-memory fallback (standing in for today's handler).
//   bun test-channel.ts <test volume> <local copy of its folder>   (with proxy.mjs on 127.0.0.1:8787)
import { PageChannel } from "../term-sync.ts";
import { volumeHandler, routeByMount } from "./volume-handler.ts";
import { loadWasm, Volume } from "./client.mjs";
import nodefs from "node:fs";

const vol = process.argv[2];
const kf = nodefs.readdirSync(`${process.env.HOME}/.cache/sb-cloud`).find((f) => f.endsWith(`-${vol}.masterkey`))!;
const mk = JSON.parse(nodefs.readFileSync(`${process.env.HOME}/.cache/sb-cloud/${kf}`, "utf8"));
const key = new Uint8Array([...Buffer.from(mk.encrypt, "base64"), ...Buffer.from(mk.mac.k, "base64"), ...Buffer.from(mk.mac.r, "base64")]);
const v = new Volume(`http://127.0.0.1:8787/v/${vol}`, key, await loadWasm(new URL("./sbwasm.wasm", import.meta.url).pathname));
(v as any).useLocator = true;
await v.open();

// (the fallback: one local file, /home/user/notes.txt)
const notes = new TextEncoder().encode("local notes");
const fallback = async (h: any) => {
  const p = h.args.path;
  if (h.op === "stat") return p === "/home/user/notes.txt" ? { json: { kind: "file", size: notes.length, mtime: 0, fid: "n", rev: 0 } } : ["/", "/home", "/home/user"].includes(p) ? { json: { kind: "folder", size: 0, mtime: 0, fid: p, rev: 0 } } : { error: { code: "ENOENT", message: p } };
  if (h.op === "open") return p === "/home/user/notes.txt" ? { json: { fid: "n", rev: 0, size: notes.length } } : { error: { code: "ENOENT", message: p } };
  if (h.op === "read") return { bytes: notes.subarray(h.args.pos, h.args.pos + h.args.max) };
  return { error: { code: "EACCES", message: "the fallback is read-only in this test" } };
};

const r0 = v.requests, b0 = v.fetched;
const page = new PageChannel(3, routeByMount("/home/user/cloud", volumeHandler("/home/user/cloud", v as any), fallback));
const w = new Worker(new URL("./fs-worker.ts", import.meta.url).href);
const t0 = performance.now();
const out: any[] = await new Promise((resolve) => {
  w.onmessage = async (e) => {
    if (e.data.msg) await page.onMessage(e.data.msg);
    else if (e.data.end) { w.terminate(); resolve(e.data.end); }
  };
  w.postMessage({ control: page.control, data: page.data, gen: 3, local: process.argv[3] });
});
for (const [name, r] of out) console.log(name.padEnd(48), r);
console.log(`volume traffic: ${v.requests - r0} requests, ${v.fetched - b0} bytes, ${(performance.now() - t0).toFixed(0)} ms for all of the above`);
