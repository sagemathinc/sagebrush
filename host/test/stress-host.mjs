// ci: none (the host of web/agents/stress.mjs, in a process of its own: it can be stopped, killed and measured alone)
// An assembled host with stand-in agents, in the folder it's given and nowhere else. What it needs is in $SB_STRESS (JSON).
// A small control port answers the stress test: /pair (a pairing link's query), /tool (a tool call as one of its agents
// makes it, through the tool endpoint), /stats (its longest pauses since asked last, its memory).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";

const o = JSON.parse(process.env.SB_STRESS), STUBS = new URL("./stubs/", import.meta.url).pathname;
delete process.env.SB_STRESS;
if (!process.env.HOME?.startsWith(o.home)) throw new Error("the stress test's host has a home folder of its own");
mkdirSync(join(o.home, "work"), { recursive: true });

// ---- its pauses: a timer that comes late says for how long nothing else could run; `own`: the processor time it used itself
// meanwhile (on a machine busy with other things the rest is waiting for a turn, or for the disk)
let pauses = [], last = performance.now(), used = process.cpuUsage();
setInterval(() => { const now = performance.now(), late = now - last - 10; last = now; const u = process.cpuUsage(), own = (u.user + u.system - used.user - used.system) / 1000; used = u; if (late > 50) pauses.push({ at: Date.now(), ms: Math.round(late), own: Math.round(own) }); }, 10);

const log = [];
const H = startHost({
  dir: join(o.home, ".sagebrush-host"), name: "stress box", home: o.home, work: join(o.home, "work"), origins: [o.origin], site: o.origin, port: o.port,
  relay: { url: o.relay }, given: { claude: join(STUBS, "claude"), codex: null }, watches: { every: { file: 1000 } },
  log: (l) => { log.push(`${new Date().toISOString()} ${l}`); if (log.length > 5000) log.splice(0, 2500); },
});
const stats = () => { const p = pauses; pauses = []; return { pauses: p, memory: process.memoryUsage(), cpu: process.cpuUsage(), log: log.splice(0) }; };
Bun.serve({
  hostname: "127.0.0.1", port: o.control,
  async fetch(req) {
    const at = new URL(req.url).pathname, b = req.method === "POST" ? await req.json() : {};
    if (at === "/pair") { const p = H.transport.pairing(); return Response.json({ query: String(p.query), code: p.code, id: H.transport.keys.id, key: Buffer.from(H.transport.keys.noise.raw).toString("base64url") }); } // (one link: a second ends it)
    if (at === "/tool") return fetch(`${H.endpoint.url}/tools/call`, { method: "POST", headers: { authorization: `Bearer ${H.endpoint.tokenFor(b.chat)}` }, body: JSON.stringify({ name: b.name, arguments: b.args }) });
    if (at === "/stats") return Response.json(stats());
    return new Response("no", { status: 404 });
  },
});
last = performance.now();
const stop = () => { H.stop(); writeFileSync(join(o.home, "host-end.json"), JSON.stringify(stats())); process.exit(0); };
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
console.log("ready");
