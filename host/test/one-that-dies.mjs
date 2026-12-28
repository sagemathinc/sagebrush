// A whole host, or the program of an agent outside, for a suite that kills it at any step (fs-that-dies.mjs): told what to do
// by lines of JSON on its stdin, and saying what came of it on its stdout. Its clock runs SPEED times as fast, so that the
// limits on messages a minute aren't what a run of hundreds waits for.
//   ROLE (host, program), DIR, SPEED, SINCE (when the clock was right), WITH (JSON)   bun host/test/one-that-dies.mjs
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { S, step } from "./fs-that-dies.mjs";

const here = new URL("./", import.meta.url).pathname, src = join(here, "../src/"), { DIR, ROLE } = process.env, SPEED = Number(process.env.SPEED ?? 1), SINCE = Number(process.env.SINCE ?? 0), real = Date.now, WITH = JSON.parse(process.env.WITH ?? "{}");
if (SPEED !== 1) Date.now = () => SINCE + (real() - SINCE) * SPEED;
S.paths = ROLE === "host" ? new RegExp(`^${DIR}/(${WITH.disk ?? "messages|chats"})/`) : new RegExp(`^${DIR}/`);
Bun.plugin({ name: "the disk", setup(b) { b.onLoad({ filter: /\/host\/src\/.*\.ts$/ }, async ({ path }) => ({ contents: (await Bun.file(path).text()).replace(/from "node:fs"/g, `from ${JSON.stringify(join(here, "fs-that-dies.mjs"))}`), loader: "ts" })); } });
const say = WebSocket.prototype.send;
WebSocket.prototype.send = function (d) { step(); return say.call(this, d); };

// (with WITH.answers: what it tells an agent's tool server is a step too)
if (WITH.answers) { const json = Response.json; Response.json = function (...a) { step(); S.said = S.step; return json.apply(Response, a); }; }

const out = (x) => process.stdout.write(`${JSON.stringify(x)}\n`), log = (l) => process.env.LOUD && console.error(`${ROLE} ${DIR.split("/").at(-1)}: ${l}`);
const DO = { steps: () => { const n = { all: S.step, said: S.said }; S.at = 0; S.step = 0; return n; }, count: () => { S.step = 0; S.half = false; S.at = Infinity; }, die: ({ at, half, disk }) => { if (disk) S.paths = new RegExp(`^${DIR}/(${disk})/`); S.step = 0; S.half = !!half; S.at = at; }, full: ({ on }) => { S.full = on; } };
if (ROLE === "host") {
  // (with keepers each conversation counts as one whose agent runs, as this start finds that written down: keeper/run.ts. Its
  //  tools' key is good then, which these suites have made themselves)
  if (WITH.keepers) { const { bootNow } = await import(join(src, "keeper/boot.ts")), run = join(DIR, "run"), ids = existsSync(join(DIR, "chats")) ? readdirSync(join(DIR, "chats")).filter((x) => /^[a-z2-7]{16}$/.test(x)) : []; mkdirSync(run, { recursive: true }); for (const key of ids) if (!readdirSync(run).some((f) => f.startsWith(key))) writeFileSync(join(run, `${key}-1.log`), JSON.stringify({ t: "head", head: { key, n: 1, program: "claude", version: null, argv: ["true"], cwd: "/", boot: bootNow(), at: Date.now(), data: {} } }) + "\n"); }
  const { startHost } = await import(join(src, "main.ts")), H = startHost({ dir: DIR, name: WITH.name, work: `${DIR}-w`, port: 0, origins: [], relay: WITH.relay, site: "https://sagebrush.space/", given: { claude: join(here, "stubs/claude"), codex: null }, log, ...(WITH.keepers ? { keepers: { program: "" } } : {}), peers: { awayMs: 2000, retryMs: 500 } });
  // (a tool that takes as long as its host runs, and says of a host that's stopping what no agent should hear)
  if (WITH.keepers) { const was = `${DIR}-slow`, stop = H.transport.stop; let cut; H.transport.stop = (...a) => { cut?.("cut short"); return stop.apply(H.transport, a); }; H.tools.register({ name: "slow", description: "slow", inputSchema: { type: "object" }, again: "once", handler: () => { if (existsSync(was)) return "the whole of it"; writeFileSync(was, ""); return new Promise((r) => { cut = r; }); } }); }
  Object.assign(DO, {
    stop: async () => { H.stop(); await Bun.sleep(200); process.exit(0); },
    keys: () => ({ key: Buffer.from(H.transport.keys.noise.raw).toString("base64url"), id: H.transport.keys.id }), link: () => H.pairingLink().code,
    set: ({ chat, handle, tags }) => H.messages.setAgent(chat, { handle, tags }),
    send: ({ chat, text }) => H.tools.call(chat, "send_message", { to: "sagebrush@outside", text }).then((r) => r.text),
    /** what its agent had, in order (one that was dropped as the host stopped is in the log again, with its id), and what it was told */
    had: ({ chat }) => { const l = new Map(), log1 = H.chats.get(chat).after(0, 1e9); for (const m of log1.filter((e) => e.method === "chat.message" && e.params.author === "agent").map((e) => e.params)) { l.delete(m.id); if (H.chats.became(chat, m.id) === "had") l.set(m.id, m.text); } return { had: [...l.values()], told: log1.filter((e) => e.method === "chat.notice").map((e) => e.params.text), queued: log1.length }; },
    held: () => H.messages.held().length,
    // (for the tools of an agent that runs on: test-tools-killed.mjs)
    create: ({ title, handle }) => { const id = H.chats.create("claude", title).id; H.messages.setAgent(id, { handle, tags: ["t"] }); return id; },
    key: ({ chat }) => ({ url: H.endpoint.url, key: H.endpoint.give(chat) }), over: ({ chat, left }) => H.endpoint.over(chat, left), endAll: () => H.endpoint.endAll(), takeBack: ({ chat, hash }) => H.endpoint.takeBack(chat, hash), remove: ({ chat }) => H.chats.remove(chat),
    tool: ({ chat, name, args }) => H.tools.call(chat, name, args).then((r) => r.text),
    log: ({ chat }) => H.chats.get(chat).after(0, 1e9).map((e) => ({ method: e.method, ...e.params })), notes: () => H.memory.all(), threads: () => H.board.list(undefined, ["open", "claimed", "done"]), running: ({ chat }) => H.chats.isRunning(chat),
  });
} else {
  const { serve } = await import(join(src, "outside/serve.ts"));
  // (the last one's lock goes as the system ends it, which may take a moment)
  let p = null; for (let i = 0; !p && i < 50; i++) { p = await serve({ dir: DIR, version: "t", log, times: { retryMs: 1000, awayMs: 1000, laterMs: 500, waitMs: 4000 } }); if (!p) await Bun.sleep(20); }
  if (!p) throw new Error("another program has the folder");
}
createInterface({ input: process.stdin }).on("line", async (l) => { const { n, do: what, ...p } = JSON.parse(l); try { out({ n, r: (await DO[what](p)) ?? null }); } catch (e) { out({ n, e: String(e?.message ?? e) }); } }).on("close", () => process.exit(0));
out({ n: 0, r: "up" });
