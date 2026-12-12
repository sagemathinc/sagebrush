// build the locator once (from the full index), then a fresh client reads with it, never loading the index
import { loadWasm, Volume } from "./client.mjs";
import fs from "node:fs";
const vol = process.argv[2];
const kf = fs.readdirSync(`${process.env.HOME}/.cache/sb-cloud`).find((f) => f.endsWith(`-${vol}.masterkey`));
const mk = JSON.parse(fs.readFileSync(`${process.env.HOME}/.cache/sb-cloud/${kf}`, "utf8"));
const key = new Uint8Array([...Buffer.from(mk.encrypt, "base64"), ...Buffer.from(mk.mac.k, "base64"), ...Buffer.from(mk.mac.r, "base64")]);
const wasm = await loadWasm(new URL("./sbwasm.wasm", import.meta.url).pathname);
const base = `http://127.0.0.1:8787/v/${vol}`;
if (process.argv[3] === "build") {
  const b = new Volume(base, key, wasm); await b.open(); await b.loadIndex();
  console.log("locator built:", JSON.stringify(await b.buildLocator()));
}
const v = new Volume(base, key, wasm); v.useLocator = true;
const step = async (what, f) => {
  const b0 = v.fetched, r0 = v.requests, t0 = performance.now();
  const r = await f();
  console.log(`${what.padEnd(46)} ${String(v.requests - r0).padStart(4)} requests ${String(v.fetched - b0).padStart(9)} bytes ${(performance.now() - t0).toFixed(0).padStart(6)} ms  ${r ?? ""}`);
};
await step("open (HEAD, config, snapshot)", async () => { await v.open(); });
await step("ls / (no index loaded)", async () => (await v.ls("")).length + " entries");
await step("ls /d42", async () => (await v.ls("d42")).length + " entries");
await step("read 100 bytes at 1000 of /d42/f0777", async () => (await v.read("d42/f0777", 1000, 100)).length + " bytes");
await step("read /d42/f0778 (same folder)", async () => (await v.read("d42/f0778")).length + " bytes");
await step("read /d07/f0001 (another folder)", async () => (await v.read("d07/f0001")).length + " bytes");
const local = fs.readFileSync(`${process.argv[4]}/d07/f0001`);
console.log("d07/f0001 identical to the original:", Buffer.compare(Buffer.from(await v.read("d07/f0001")), local) === 0);
console.log(`total: ${v.requests} requests, ${v.fetched} bytes; shards loaded: ${v.shards.size}`);
