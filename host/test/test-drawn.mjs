// A picture Codex draws (its imageGeneration item) in a chat on a host, against an assembled host and the stand-in Codex:
// kept in Attachments and named in the chat's log, never its bytes there; one that failed, isn't a picture or is too large
// says so; no file that Codex names is ever read; it's in the agent's file, for oneself and for someone else, and there again
// once that is taken in. And what Codex does that this version doesn't know: said, never silent.
//   bun host/test/test-drawn.mjs
// ci: checks.1 order=99 runner=bun
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { imageSizeOf } from "../../web/image-size.ts";
import { open } from "../../web/zip/read.ts";
import { DRAWN_MAX, MAX_DRAWN } from "../../web/workspace/drawn.ts";
import { keepDrawn } from "../src/agents/drawn.ts";
import { startHost } from "../src/main.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("drawn");
process.exitCode = 1;
const said = [];
const home = tempHome("sbdr-"), work = join(home, "work"), dir = join(home, "state"), att = join(home, "Attachments"), cx = join(home, "cx"), STUBS = new URL("./stubs/", import.meta.url).pathname, CLI = new URL("../src/cli.ts", import.meta.url).pathname;
mkdirSync(work); mkdirSync(cx);
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), CODEX_HOME: cx, CLAUDE_CONFIG_DIR: join(home, "cc") });
const start = () => startHost({ dir, name: "attic", home, work, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, release: { version: "0.0.0-dev", service: false }, log: (s) => said.push(s) });
let H = start(), n = 0;
const ends = (chat) => until(() => !H.chats.isRunning(chat), 20_000);
const send = (chat, text) => H.chats.send(chat, { id: `m${++n}`, text });
const evs = (chat) => H.chats.get(chat).after(0, 1e9).filter((e) => e.method === "turn.event").map((e) => e.params.event);
const calls = (chat) => evs(chat).filter((e) => e.type === "tool_call_finished"), began = (chat) => evs(chat).filter((e) => e.type === "tool_call_started");
const ask = async (chat, text) => { send(chat, text); if (!await ends(chat)) throw new Error("the turn didn't end"); return calls(chat).at(-1); };
const kept = () => (existsSync(att) ? readdirSync(att) : []);
const logged = (chat) => { const d = join(dir, "chats", chat); return [...readdirSync(join(d, "chunks")).map((f) => join(d, "chunks", f)), join(d, "live.jsonl")].filter((f) => existsSync(f)).map((f) => readFileSync(f, "utf8")).join(""); };
const cli = async (...a) => { const p = Bun.spawn(["bun", CLI, "agent", ...a, "--dir", dir], { stdout: "pipe", stderr: "pipe", env: { ...process.env, HOME: home } }); const [out, err] = [await new Response(p.stdout).text(), await new Response(p.stderr).text()]; return { code: await p.exited, out: out + err }; };
const unzip = async (f) => { const z = open(new Uint8Array(readFileSync(f)), { accept: () => true, caps: { entries: 100, perEntry: () => 1e7, total: 1e8 } }), o = {}; for (const e of z.entries) if (!e.name.endsWith("/")) o[e.name] = Buffer.from(await z.read(e.name)); return o; };

try {
  const A = H.chats.create("codex", "Numbats").id;
  // ---- drawn
  writeFileSync(join(home, "drawing"), "");
  send(A, "draw wait a numbat at dusk");
  await until(() => began(A).length, 10_000);
  ok(began(A)[0]?.name === "Drew a picture" && !calls(A).length, "while it draws: a step that says so", began(A));
  rmSync(join(home, "drawing"));
  await ends(A);
  const c = calls(A)[0], file = c?.picture && join(home, c.picture.path), its = file && existsSync(file) ? readFileSync(file) : Buffer.alloc(0);
  ok(c?.status === "ok" && /^Attachments\/drawn-[0-9a-f]{12}\.png$/.test(c.picture?.path ?? "") && c.picture.w === 1536 && c.picture.h === 1024 && c.summary === "a numbat at dusk", "drawn: its step has what it is of, the kept file's path and its size", c);
  const own = readdirSync(join(cx, "generated_images"), { recursive: true }).filter((f) => f.endsWith(".png")).map((f) => join(cx, "generated_images", f));
  ok(own.length === 1 && its.equals(readFileSync(own[0])) && imageSizeOf("image/png", its)?.w === 1536, "the file is the picture Codex drew, whole, and Codex's own stays where it was");
  ok(logged(A).includes(c?.picture?.path ?? "?") && !logged(A).includes("iVBOR") && !logged(A).includes("generated_images"), "the chat's log has its path, never its bytes nor where Codex keeps its own");

  // ---- not drawn, or nothing that can be shown
  const failed = await ask(A, "draw failed a quoll"), limit = await ask(A, "draw limit a quoll");
  ok(failed?.status === "error" && failed.summary === "not drawn" && /^a quoll\n/.test(failed.body) && !failed.picture, "it failed: said so at its step", failed);
  ok(limit?.status === "error" && /^not drawn: its picture limit is reached until 20\d\d-\d\d-\d\d \d\d:\d\d UTC$/.test(limit.summary), "its limit for pictures reached: said, and until when", limit);
  const before = kept().length, text = await ask(A, "draw text a quoll"), large = await ask(A, "draw large a quoll"), wide = await ask(A, "draw wide a quoll");
  ok(text?.status === "error" && !text.picture && /isn't a picture that can be shown/.test(text.summary) && /Codex has it at .*generated_images/.test(text.body), "what came is no picture, by its first bytes: said, with where Codex has it", text);
  ok(large?.status === "error" && !large.picture && /too large to show here: 9\.0 MB/.test(large.summary) && wide?.status === "error" && !wide.picture && /too large to show here: 9000 × 9000 pixels/.test(wide.summary), "too large, in bytes or in pixels: said", [large, wide]);
  ok(kept().length === before, "none of these is kept", kept());

  // ---- only a file's path in it: never read, wherever it leads
  const secret = join(cx, "auth.json"), png = readFileSync(own[0]), out = join(home, "outside.png"), link = join(cx, "generated_images", "link.png");
  writeFileSync(secret, "THE SIGN-IN"); writeFileSync(out, png); symlinkSync(out, link);
  for (const [at, what] of [[out, "a real picture outside its folder"], [link, "a link in its folder"], [secret, "its sign-in"], [own[0], "one in its folder"]]) {
    process.env.STUB_AWAY = at;
    const B = H.chats.create("codex", "Away").id, x = await ask(B, "draw away a quoll");
    ok(x?.status === "error" && !x.picture && /didn't come with it/.test(x.summary) && kept().length === before && !logged(B).includes("SIGN-IN"), `no picture in what Codex said, only a path (${what}): the file isn't read`, x);
  }

  // ---- stopped
  const S = H.chats.create("codex", "Stopped").id;
  writeFileSync(join(home, "drawing"), "");
  send(S, "draw wait a bilby");
  await until(() => began(S).length, 10_000);
  H.chats.interrupt(S);
  await ends(S);
  rmSync(join(home, "drawing"));
  ok(!calls(S).length && kept().length === before && evs(S).at(-1).outcome === "interrupted", "stopped while it draws: no picture, and the turn ends");
  await ask(S, "draw ok a bilby");
  send(S, "slower one"); await until(() => H.chats.isRunning(S), 5000); H.chats.interrupt(S); await ends(S);
  ok(calls(S).at(-1)?.picture && existsSync(join(home, calls(S).at(-1).picture.path)), "drawn, and a later turn stopped: the picture stays");

  // ---- very many in one turn
  {
    const M = H.chats.create("codex", "Many").id, had = kept().length;
    await ask(M, `drawmany ${MAX_DRAWN + 2} a potoroo`);
    const all = calls(M), over = all.slice(MAX_DRAWN);
    ok(all.length === MAX_DRAWN + 2 && all.slice(0, MAX_DRAWN).every((x) => x.picture) && over.every((x) => x.status === "error" && !x.picture && x.summary === "drawn, but only 50 of a turn's pictures are shown" && /Codex has it at /.test(x.body)), "more than 50 in one turn: the first 50 are shown, the others said, with where Codex has them", over);
    ok(kept().length === had + MAX_DRAWN, "...and only those are kept here", kept().length - had);
    ok((await ask(M, "draw small a potoroo"))?.picture, "...its next turn's is shown again");
    for (const x of calls(M)) if (x.picture) rmSync(join(home, x.picture.path));
  }

  // ---- the place it's kept in can't be written
  const T = join(home, "taken"); writeFileSync(T, "");
  ok(/couldn't be kept here \(\w+\)/.test(keepDrawn(T, png.toString("base64")).why ?? "") && "why" in keepDrawn(att, "") && "why" in keepDrawn(att, undefined) && "why" in keepDrawn(att, { length: 5 }) && kept().length === before + 1, "it can't be kept, or nothing came: why, and nothing half written");
  ok("why" in keepDrawn(att, "A".repeat(DRAWN_MAX * 2)) && kept().length === before + 1, "far too much of it is refused before it's read");

  // ---- the host starts again, and the chat has it
  H.stop(); H = start();
  ok(calls(A).find((x) => x.picture)?.picture.path === c.picture.path, "the host started again: the chat's log has it still");

  // ---- the agent as a file
  H.messages.setAgent(A, { handle: "numbats", tags: [] });
  for (const [who, args] of [["oneself", []], ["someone else", ["--for-other"]]]) {
    const f = join(home, `${who.split(" ")[0]}.sbagent`), r = await cli("export", "numbats", f, ...args), z = r.code === 0 ? await unzip(f) : {}, l = (z["log.jsonl"] ?? "").toString(), name = c.picture.path.split("/").pop();
    ok(r.code === 0 && z[`files/${name}`]?.equals(its) && l.includes(`agentfile:files/${name}`) && !l.includes("Attachments/") && z["transcript.md"].toString().includes(`![A picture it drew](files/${name})`), `exported for ${who}: the picture is in the file, and in its transcript`, [r.out.slice(0, 200), Object.keys(z)]);
    if (args.length) ok(!l.includes("a numbat at dusk\\\"") && !/"(?:summary|body|input)"/.test(l) && !l.includes("not drawn"), "...for someone else: the picture alone, without its step's words, and no other step", l.slice(0, 300));
    const had = new Set(kept()), i = await cli("import", f, "--mine", "--copy", "--again"), got = H.chats.list().sort((a, b) => a.created - b.created).at(-1).id, p = calls(got).find((x) => x.picture)?.picture;
    ok(i.code === 0 && got !== A && p && !had.has(p.path.split("/").pop()) && p.path.startsWith(`${att}/`) && readFileSync(p.path).equals(its) && p.w === 1536, "...and taken in again: the picture is there, as a file of the new chat's", [i.out.slice(0, 200), p]);
  }

  // ---- what else it does
  const O = H.chats.create("codex", "Odd").id;
  const l = await ask(O, "look");
  ok(l?.status === "ok" && l.summary === "/w/plot.png" && began(O).at(-1).name === "Looked at", "a picture it looked at: a step, with which", l);
  await ask(O, "odd");
  const rows = began(O).slice(1).map((e) => [e.name, e.summary]);
  ok(JSON.stringify(rows) === JSON.stringify([["Codex did something this version can't show:", "dreamJournal"], ["Codex did something this version can't show:", "unnamed"], ["Waited", "5 s"]]), "of a kind this version doesn't know: a step that says so, once a turn", rows);
  await ask(O, "odd");
  ok(said.filter((s) => /can't show: dreamJournal/.test(s)).length === 1 && !said.join("\n").includes("NOT FOR THE LOG") && !logged(O).includes("NOT FOR THE LOG"), "...and once in the host's log, by its kind alone", said.filter((s) => /can't show/.test(s)));
  process.exitCode = 0;
} catch (e) { ok(false, "ran to its end", String(e?.stack ?? e)); }
finally { H.stop(); }
done();
