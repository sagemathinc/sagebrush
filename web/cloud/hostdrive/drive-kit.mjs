// What the drive suites share: the real store (web/cloud/store/serve.ts, on a folder), and a stand-in for the site's one
// route a host calls (POST /api/drive/v1/token), which mints with the volume's owner key as the site does with its own.
import { createHash, createHmac, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { spawnTracked, until } from "../../../host/test/kit.mjs";

export const ROOT = new URL("../../..", import.meta.url).pathname;

export async function startStore(dir, env = {}, args = []) {
  mkdirSync(dir, { recursive: true });
  const p = spawnTracked(process.execPath, [join(ROOT, "web/cloud/store/serve.ts"), "--port", "0", "--data", join(dir, "data"), "--key-file", join(dir, "store.key"), "--open-create", ...args], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "inherit"] });
  let out = "";
  p.stdout.on("data", (d) => { out += d; });
  await until(() => /listening on (\S+)/.test(out), 15_000);
  const url = /listening on (\S+)/.exec(out)?.[1];
  if (!url) throw new Error(`the store didn't start: ${out}`);
  const volume = async () => {
    const r = await fetch(`${url}/v1/volumes`, { method: "POST", body: "{}" });
    if (!r.ok) throw new Error(`a volume: ${r.status}`);
    return r.json();
  };
  const mint = async (v, o = {}) => {
    const t = String(Math.floor(Date.now() / 1000)), mode = o.mode ?? "rw", body = JSON.stringify({ volume: v.volume, mode, ttlSec: o.ttl ?? 3600 });
    const msg = `sb-mint\n${v.volume}\n${mode}\n${t}\n${createHash("sha256").update(body).digest("hex")}`;
    const r = await fetch(`${url}/v1/tokens`, { method: "POST", body, headers: { "x-sb-time": t, authorization: `SBOwner ${createHmac("sha256", Buffer.from(v.ownerKey, "base64url")).update(msg).digest("base64url")}` } });
    if (!r.ok) throw new Error(`a token: ${r.status} ${await r.text()}`);
    return r.json();
  };
  return { url, volume, mint, stop: () => p.kill() };
}

/** The site's token route for these grants: {grant: volume}. `down` answers 503, `gone` 401. */
export function startSite(store) {
  const grants = new Map(), site = { down: false, minted: 0, ttl: 3600, grants, give(v) { const g = "hd_" + randomBytes(32).toString("base64url"); grants.set(g, v); return g; } };
  const s = Bun.serve({
    port: 0, hostname: "127.0.0.1",
    async fetch(req) {
      if (site.down) return new Response("down", { status: 503 });
      if (site.odd) return new Response("<html>sign in</html>", { status: site.odd });
      const v = grants.get((req.headers.get("authorization") ?? "").replace(/^Bearer /, ""));
      if (new URL(req.url).pathname !== "/api/drive/v1/token" || req.method !== "POST") return new Response("no", { status: 404 });
      if (!v) return Response.json({ error: "no such grant" }, { status: 401 });
      site.minted++;
      return Response.json(await store.mint(v, { ttl: site.ttl }));
    },
  });
  site.url = `http://127.0.0.1:${s.port}`;
  site.stop = () => s.stop(true);
  return site;
}
