// A whole host, or the program of an agent outside, for a suite that kills it at any step (fs-that-dies.mjs): told what to do
// by lines of JSON on its stdin, and saying what came of it on its stdout. Its clock runs SPEED times as fast, so that the
// limits on messages a minute aren't what a run of hundreds waits for.
//   ROLE (host, program), DIR, SPEED, SINCE (when the clock was right), WITH (JSON)   bun host/test/one-that-dies.mjs
import { join } from "node:path";
import { createInterface } from "node:readline";
import { S, step } from "./fs-that-dies.mjs";

const here = new URL("./", import.meta.url).pathname, src = join(here, "../src/"), { DIR, ROLE } = process.env, SPEED = Number(process.env.SPEED ?? 1), SINCE = Number(process.env.SINCE ?? 0), real = Date.now, WITH = JSON.parse(process.env.WITH ?? "{}");
if (SPEED !== 1) Date.now = () => SINCE + (real() - SINCE) * SPEED;
S.paths = ROLE === "host" ? new RegExp(`^${DIR}/(messages|chats)/`) : new RegExp(`^${DIR}/`);
Bun.plugin({ name: "the disk", setup(b) { b.onLoad({ filter: /\/host\/src\/.*\.ts$/ }, async ({ path }) => ({ contents: (await Bun.file(path).text()).replace(/from "node:fs"/g, `from ${JSON.stringify(join(here, "fs-that-dies.mjs"))}`), loader: "ts" })); } });
const say = WebSocket.prototype.send;
WebSocket.prototype.send = function (d) { step(); return say.call(this, d); };

const out = (x) => process.stdout.write(`${JSON.stringify(x)}\n`), log = (l) => process.env.LOUD && console.error(`${ROLE} ${DIR.split("/").at(-1)}: ${l}`);
const DO = { die: ({ at, half }) => { S.step = 0; S.half = !!half; S.at = at; }, full: ({ on }) => { S.full = on; } };
if (ROLE === "host") {
  const { startHost } = await import(join(src, "main.ts")), H = startHost({ dir: DIR, name: WITH.name, work: `${DIR}-w`, port: 0, origins: [], relay: WITH.relay, site: "https://sagebrush.space/", given: { claude: join(here, "stubs/claude"), codex: null }, log, peers: { awayMs: 2000, retryMs: 500 } });
  Object.assign(DO, {
    keys: () => ({ key: Buffer.from(H.transport.keys.noise.raw).toString("base64url"), id: H.transport.keys.id }), link: () => H.pairingLink().code,
    set: ({ chat, handle, tags }) => H.messages.setAgent(chat, { handle, tags }),
    send: ({ chat, text }) => H.tools.call(chat, "send_message", { to: "sagebrush@outside", text }).then((r) => r.text),
    /** what its agent had, in order (one that was dropped as the host stopped is in the log again, with its id), and what it was told */
    had: ({ chat }) => { const l = new Map(), log1 = H.chats.get(chat).after(0, 1e9); for (const m of log1.filter((e) => e.method === "chat.message" && e.params.author === "agent").map((e) => e.params)) { l.delete(m.id); if (H.chats.became(chat, m.id) === "had") l.set(m.id, m.text); } return { had: [...l.values()], told: log1.filter((e) => e.method === "chat.notice").map((e) => e.params.text), queued: log1.length }; },
    held: () => H.messages.held().length,
  });
} else {
  const { serve } = await import(join(src, "outside/serve.ts"));
  // (the last one's lock goes as the system ends it, which may take a moment)
  let p = null; for (let i = 0; !p && i < 50; i++) { p = await serve({ dir: DIR, version: "t", log, times: { retryMs: 1000, awayMs: 1000, laterMs: 500, waitMs: 4000 } }); if (!p) await Bun.sleep(20); }
  if (!p) throw new Error("another program has the folder");
}
createInterface({ input: process.stdin }).on("line", async (l) => { const { n, do: what, ...p } = JSON.parse(l); try { out({ n, r: (await DO[what](p)) ?? null }); } catch (e) { out({ n, e: String(e?.message ?? e) }); } }).on("close", () => process.exit(0));
out({ n: 0, r: "up" });
