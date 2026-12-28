// The real host (main.ts) with agents under keepers and the stand-in programs, in a process of its own, for the suites that
// kill it: told what to do by lines of JSON on its stdin, saying what came of it on its stdout.
//   DIR=... KEEPER=... [DIE=n: it's killed at its n-th step (HALF: half way through a write; SOFT: it's told to stop there)] bun host/test/keeper/a-host.mjs
// A step is anything it does to the disk under its folder (../fs-that-dies.mjs), and, twice each, an action of a keeper's
// side (keeper/side.ts): before it and after.
//   OWN=1: its Claude Code is one it installed itself, so that its version is known
//   LATE=1: every turn waits a moment for its program, as one that's being installed does (agents/prepare.ts)
// What has to be on the disk itself before something else is done, and isn't, goes to $DIR.early, a line each: a message's number
// in its agent's journal, as it's sent (looked at after that: its bytes are only got once that's so); what the conversation's log
// has of the agent's output, before the keeper gives that up.
//   BREAK=n: the keeper's program is gone from its n-th step on (moved aside: the suite puts it back); FAULT=file: while it is there, what gives an agent a unit of its own fails
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync, writeSync } from "node:fs";
import { createInterface } from "node:readline";
import { dirname, join } from "node:path";
import { S, step, whole } from "../fs-that-dies.mjs";

const here = new URL("../", import.meta.url).pathname, src = join(here, "../src/"), { DIR, KEEPER, DIE, HALF, COUNT, SOFT, UNIT, BREAK, FAULT, FLOORS, KEEPER_V, LATE, OWN } = process.env;
S.paths = new RegExp(`^${DIR}/(chats|run)/`);
Bun.plugin({ name: "the disk", setup(b) { b.onLoad({ filter: /\/host\/src\/(chats|keeper|agents|state-file).*\.ts$/ }, async ({ path }) => ({ contents: (await Bun.file(path).text()).replace(/from "node:fs"/g, `from ${JSON.stringify(join(here, "fs-that-dies.mjs"))}`), loader: "ts" })); } });
S.at = COUNT || SOFT ? Infinity : Number(DIE ?? 0) || (Number(BREAK) ? Infinity : 0); S.half = !!HALF;
const out = (x) => writeSync(1, `${JSON.stringify(x)}\n`);
const { startHost } = await import(join(src, "main.ts")), { agentsShare } = await import(join(src, "share.ts")), stub = (n) => join(here, "stubs", n);
// (UNIT: each in a unit of its own, as a host with a systemd of this user starts them)
const share = UNIT ? agentsShare("sagebrush-agent", (l) => appendFileSync(`${DIR}.log`, `${l}\n`)) ?? undefined : undefined;
const noUnit = FAULT ? (_n, argv) => (existsSync(FAULT) ? { argv: [join(here, "stubs/no-unit")], cgroup: "/sys/fs/cgroup/none" } : { argv, cgroup: null }) : undefined;
if (OWN) {
  const { version, platforms } = JSON.parse(readFileSync(join(src, "agents/pins.json"), "utf8")).claude, bin = join(DIR, "agents", `claude-${version}`, platforms[`${process.platform}-${process.arch}`].bin);
  if (!existsSync(bin)) { mkdirSync(dirname(bin), { recursive: true }); writeFileSync(bin, `#!/bin/sh\nexec '${stub("claude")}' "$@"\n`, { mode: 0o755 }); }
}
const early = (when, a, name) => {
  if (when === "after" && a.a === "write") { const f = join(DIR, "run", `${name}.log`), b = readFileSync(f), at = b.lastIndexOf('{"t":"send"'); if (at < 0 || b.indexOf(10, at) + 1 > (whole.get(f) ?? 0)) appendFileSync(`${DIR}.early`, `${name}: message ${a.n} is sent, and its number isn't on the disk\n`); }
  if (when === "after" && a.a === "kept") {
    appendFileSync(`${DIR}.kept`, `${a.to}\n`);
    const d = join(DIR, "chats", name.replace(/(_fresh)?-\d+$/, "")), files = [join(d, "live.jsonl"), ...readdirSync(join(d, "chunks")).map((x) => join(d, "chunks", x)), join(DIR, "run", `${name}.log`)];
    for (const f of files) if (existsSync(f) && statSync(f).size > (whole.get(f) ?? 0)) appendFileSync(`${DIR}.early`, `${name}: output up to ${a.to} is given up, and ${f.slice(DIR.length)} isn't on the disk\n`);
  }
};
const H = startHost({
  dir: DIR, name: "kept", work: `${DIR}-w`, port: 0, origins: [], site: "https://sagebrush.space/", given: { ...(OWN ? {} : { claude: process.env.CLAUDE ?? stub("claude") }), codex: stub("codex") },
  log: (l) => appendFileSync(`${DIR}.log`, `${process.pid} ${new Date().toISOString().slice(11, 23)} ${l}\n`),
  ...(KEEPER ? { keepers: { ...(FLOORS ? { floors: JSON.parse(FLOORS) } : {}), ...(KEEPER_V ? { version: Number(KEEPER_V) } : {}), program: KEEPER, unit: noUnit ?? share?.unit, share, at: (when, a, name) => { early(when, a, name); step(); } } } : {}),
});
if (LATE) H.chats.o.prepare = () => () => Bun.sleep(100);
const all = (chat) => H.chats.get(chat).after(0, 1e9);
// (a host that has stopped hears nobody any more)
let shut = false;
const DO = {
  create: ({ mode }) => { const { id } = H.chats.create("claude", "k"); if (mode) { const l = H.chats.get(id); l.saveMeta({ ...l.meta, mode }); } return id; },
  send: ({ chat, ...m }) => H.chats.send(chat, m), stop: ({ chat }) => H.chats.interrupt(chat),
  /** what a page has of it */
  page: ({ chat }) => ({ events: all(chat), asks: H.chats.openApprovals(chat), running: H.chats.isRunning(chat) }),
  /** (a very long one, without all of it) */
  size: ({ chat }) => ({ commands: all(chat).filter((e) => e.params.event?.type === "tool_call_finished").length, running: H.chats.isRunning(chat) }),
  allow: ({ chat, id, r }) => H.chats.decide(chat, id, r), steps: () => S.step, /** killed so many steps from now */ dies: ({ after }) => { S.at = S.step + after; return S.step; }, wake: ({ chat, ...m }) => H.chats.wake(chat, m),
  retry: ({ chat, turn }) => H.chats.retry(chat, turn), noroom: ({ on }) => { S.noFolders = on ? /\/run\/[^/]+\.\d+$/ : null; }, full: ({ on }) => { S.full = on; },
  programs: ({ chat }) => (H.chats.claude.runs.get(chat) ?? []).map((r) => r.pid), leave: () => { shut = true; H.stop(); setTimeout(() => process.exit(0), 200); return true; },
};
if (Number(BREAK)) S.tell = (n) => { if (n === Number(BREAK)) try { renameSync(KEEPER, `${KEEPER}.gone`); } catch {} };
if (SOFT && Number(DIE)) { const t = setInterval(() => { if (S.step < Number(DIE)) return; clearInterval(t); shut = true; H.stop(); setTimeout(() => process.kill(process.pid, "SIGKILL"), 100); }, 1); }
let doing = Promise.resolve();
createInterface({ input: process.stdin }).on("line", (l) => { const { n, do: what, ...p } = JSON.parse(l); doing = doing.then(async () => { if (shut) return; try { out({ n, r: (await DO[what](p)) ?? null }); } catch (e) { if (!shut) out({ n, e: String(e?.stack ?? e) }); } }); }).on("close", () => process.exit(0));
out({ n: 0, r: "up" });
