// The host's copy of a program's own record, packed (agents/record-packed.ts): a host reads it wherever it read the plain
// one, and one that isn't whole counts as not there. The packed files are made here, by what the file's own comment says.
//   bun host/test/test-record-packed.mjs
// ci: checks.1 order=65 runner=bun
import "../../web/own-home.mjs";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { BadRecord, PIECE, recordCopy, recordText, unpacked } from "../src/agents/record-packed.ts";
import { copyRecord } from "../src/agents/turn.ts";
import { make } from "../src/agentfile/make.ts";
import { startHost } from "../src/main.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("record-packed");
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname, CLAUDE = join(home, "claude"), CODEX = join(home, "codex");
const u32 = (...n) => { const b = Buffer.alloc(4 * n.length); n.forEach((x, i) => b.writeUInt32LE(x, 4 * i)); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const piece = (b, n = b.length) => { const z = zstdCompressSync(b); return Buffer.concat([u32(0x184d2a50, 40, z.length, n), createHash("sha256").update(b).digest(), z]); };
const ending = (n) => Buffer.concat([u32(0x184d2a5f, 8), u64(n)]);
const pack = (b, size = PIECE) => { const out = []; for (let i = 0; i < b.length; i += size) out.push(piece(b.subarray(i, i + size))); return Buffer.concat([...out, ending(b.length)]); };
const failed = (f) => { try { f(); return null; } catch (e) { return e; } };
const all = (f) => Buffer.concat([...unpacked(f)]);

await part("the file", () => {
  const d = join(home, "one"); mkdirSync(d);
  const at = (n, b) => { const f = join(d, n); writeFileSync(f, b); return f; };
  const text = Buffer.from(Array.from({ length: 4000 }, (_, i) => JSON.stringify({ i, text: `line ${i} é ∑` })).join("\n") + "\n");
  const big = Buffer.concat([randomBytes(PIECE + 7), text]);
  for (const [what, b, size] of [["a small record", text], ["many pieces, cut in the middle of a letter", text, 1001], ["more than one full piece, what can't be made smaller too", big], ["an empty one", Buffer.alloc(0)]]) {
    const f = at("a.jsonl.zst", pack(b, size)); utimesSync(f, 1_700_000_000, 1_700_000_001.5);
    const to = join(d, "out.jsonl"); rmSync(to, { force: true }); copyRecord(f, to, 0o600);
    ok(readFileSync(to).equals(b) && statSync(to).mtimeMs === 1_700_000_001_500 && (process.platform === "win32" || (statSync(to).mode & 0o777) === 0o600), `${what}: unpacked to the same bytes, as old as it is, the host's alone`);
  }
  ok([...unpacked(at("a.jsonl.zst", pack(big)))].every((b) => b.length <= PIECE), "a piece at a time");
  if (Bun.which("zstd")) ok(Bun.spawnSync(["zstd", "-dcq", at("a.jsonl.zst", pack(text, 1001))]).stdout.equals(text), "the zstd program reads it too");

  const good = pack(text, 20_000), cut = piece(text.subarray(0, 20_000)).length, to = join(d, "never.jsonl");
  const bad = [["nothing in it", Buffer.alloc(0)], ["no end", good.subarray(0, -16)], ["half an end", good.subarray(0, -5)], ["cut between two pieces", good.subarray(0, cut)], ["something after it", Buffer.concat([good, Buffer.from("x")])],
    ["a piece gone", good.subarray(cut)], ["another length at the end", Buffer.concat([good.subarray(0, -8), u64(text.length + 1)])], ["a plain record under that name", text],
    ["a piece that says it's shorter than it is", Buffer.concat([piece(text, 10), ending(10)])], ["a piece that says it's longer", Buffer.concat([piece(text, text.length + 1), ending(text.length + 1)])],
    ["a piece larger than one may be", Buffer.concat([piece(Buffer.alloc(PIECE + 1)), ending(PIECE + 1)])], ["a length beyond the file", Buffer.concat([u32(0x184d2a50, 40, 5000, 5000), Buffer.alloc(32), ending(5000)])]];
  for (const [what, b] of bad) {
    const f = at("b.jsonl.zst", b), e = failed(() => copyRecord(f, to));
    ok(e instanceof BadRecord && !existsSync(to) && !readdirSync(d).some((n) => n.endsWith(".part")) && recordText(join(d, "b.jsonl")) === null, `not whole, ${what}: it's refused, and nothing is left of it`, e);
  }
  let through = 0, tried = 0;
  for (let i = 0; i < good.length; i += 37) { const b = Buffer.from(good); b[i] ^= 1 << (i % 8); const e = failed(() => all(at("c.jsonl.zst", b))); tried++; if (!(e instanceof BadRecord) && !(e === null && all(join(d, "c.jsonl.zst")).equals(text))) through++; }
  ok(tried > 100 && through === 0, `a bit turned over, in ${tried} places: refused, or the record is the same`, through);
  through = 0; for (let i = 0; i < good.length; i += 41) if (!(failed(() => all(at("c.jsonl.zst", good.subarray(0, i)))) instanceof BadRecord)) through++;
  ok(through === 0, "cut off anywhere: refused", through);

  const p = join(d, "p.jsonl"); ok(recordCopy(p) === null && recordText(p) === null, "no copy: none");
  writeFileSync(`${p}.zst`, pack(text)); ok(recordCopy(p) === `${p}.zst` && recordText(p) === text.toString(), "only a packed one: that");
  writeFileSync(p, "new\n"); utimesSync(p, 2000, 2000); utimesSync(`${p}.zst`, 1000, 1000); ok(recordText(p) === "new\n", "both, the plain one newer: the plain one");
  utimesSync(`${p}.zst`, 2000, 2000); ok(recordCopy(p) === p, "both of the same time: the plain one");
  utimesSync(`${p}.zst`, 3000, 3000); ok(recordText(p) === text.toString(), "both, the packed one newer: the packed one");
});

for (const x of ["claude", "codex"]) chmodSync(join(STUBS, x), 0o755);
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), STUB_STRICT_RESUME: "1", CODEX_HOME: CODEX, CLAUDE_CONFIG_DIR: CLAUDE });
const start = (dir) => startHost({ dir: join(home, dir), name: "Studio", work: join(home, `${dir}-w`), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") } });
let n = 0;
const log = (H, c) => H.chats.get(c).after(0, 100_000), ends = (H, c) => log(H, c).filter((e) => e.params.event?.type === "turn_finished").map((e) => e.params.event);
const notices = (H, c) => log(H, c).filter((e) => e.method === "chat.notice").map((e) => e.params.text);
const say = async (H, c, text) => { const k = ends(H, c).length; H.chats.send(c, { id: `p${++n}`, text }); await until(() => ends(H, c).length > k && !H.chats.isRunning(c), 15_000); return ends(H, c).at(-1); };
const told = () => readFileSync(`${process.env.STUB_LOG}.told`, "utf8").trim().split("\n").map((l) => JSON.parse(l).text);
const files = (d) => (existsSync(d) ? readdirSync(d, { recursive: true }).map(String).filter((f) => f.endsWith(".jsonl")).map((f) => join(d, f)) : []);
const lose = () => { for (const f of [...files(join(CLAUDE, "projects")), ...files(join(CODEX, "sessions"))]) rmSync(f); };

for (const kind of ["claude", "codex"]) await part(`${kind}: a host whose copy is packed`, async () => {
  const d = `h-${kind}`, name = kind === "claude" ? "claude-transcript.jsonl" : "codex-rollout.jsonl";
  let H = start(d);
  const { id: c } = H.chats.create(kind, "The greenhouse"), agent = join(home, d, "chats", c, "agent"), plain = join(agent, name);
  await say(H, c, "the tomatoes are in bed four"); H.stop();
  /** The plain copy, packed as a later host leaves it: of the same time, and the plain one gone. */
  const packIt = (change = (b) => b) => { const t = statSync(plain), b = readFileSync(plain); writeFileSync(`${plain}.zst`, change(pack(b)), { mode: 0o600 }); utimesSync(`${plain}.zst`, t.atimeMs / 1000, t.mtimeMs / 1000); rmSync(plain); return b; };
  const was = packIt();
  lose(); H = start(d);
  ok((await say(H, c, "still there?")).outcome === "completed" && !notices(H, c).length && !/tomatoes/.test(told().at(-1)), "its program's own is gone: it goes on as it was, and nothing is said", [notices(H, c), told().at(-1)]);
  ok(existsSync(plain) && readFileSync(plain).subarray(0, was.length).equals(was) && readFileSync(plain).length > was.length && recordCopy(plain) === plain, "…the copy after that turn has all of it, and is the one that counts");
  H.stop();

  // (as Claude Code writes them: the stand-in's own lines hold no conversation)
  if (kind === "claude") { const U = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, l = (i, type, content) => JSON.stringify({ parentUuid: i > 1 ? U(i - 1) : null, isSidechain: false, type, uuid: U(i), sessionId: U(0), timestamp: "2026-12-01T00:00:00.000Z", cwd: "/", version: "2.1.0", message: { role: type, content, ...(type === "assistant" ? { id: `m${i}`, type: "message", model: "m" } : {}) } }); writeFileSync(plain, [l(1, "user", "the tomatoes are in bed four"), l(2, "assistant", [{ type: "text", text: "Noted." }])].join("\n") + "\n"); }
  packIt();
  const out = join(home, `${kind}.sbagent`), made = await make({ out, chat: join(home, d, "chats", c), other: false, context: true, attachments: join(home, "none"), known: [], agent: { program: kind, title: "The greenhouse" }, from: { name: "Studio", id: "x" }, by: "x" });
  ok(made.context > 0, "an agent's file made from it has what its agent had in its context", made);

  H = start(d); H.chats.clear(c);
  ok(!existsSync(`${plain}.zst`) && !existsSync(plain), "cleared: the packed copy goes too");
  await say(H, c, "the beans are in bed two"); H.stop();
  packIt((b) => b.subarray(0, -9)); lose(); H = start(d);
  const e = await say(H, c, "where are the beans?");
  ok(e.outcome === "completed" && notices(H, c).filter((t) => /new session/.test(t)).length === 1 && /beans in bed two|beans are in bed two/.test(told().at(-1)), "a packed copy that isn't whole: a new session with the end of the chat, and the chat says so", [e, notices(H, c), told().at(-1)]);
  const aside = readdirSync(agent).filter((x) => x.startsWith("lost-"));
  ok(aside.length === 1 && existsSync(join(agent, aside[0], `${name}.zst`)), "…and that copy is put aside, not removed", readdirSync(agent));
  H.stop();
});
done();
