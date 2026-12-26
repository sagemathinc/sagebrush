// What a conversation under way has of the words that stand for it: the host's own (its name here, the folder it works in)
// and the person's notes (a decision, a pinned note, a project's). The same rows for Claude Code, Codex and an open
// model: after a change its next turn has them as they are now, with no old one left standing; where nothing changed,
// nothing is said again and the request begins as it did. On an assembled host, with stand-ins that keep the words a
// session began with, as the real programs do.
//   bun host/test/test-standing.mjs
// ci: checks.1 order=96 runner=bun
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openStanding } from "../src/agents/standing.ts";
import { startHost } from "../src/main.ts";
import { ownEntries } from "../src/release/own.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("standing");
const home = tempHome("sbst-"), work = join(home, "work"), STUBS = new URL("./stubs/", import.meta.url).pathname;
for (const d of ["work", "kept"]) mkdirSync(join(home, d));
const LOG = process.env.STUB_LOG = join(home, "stub.log");
Object.assign(process.env, { CLAUDE_CONFIG_DIR: join(home, "cc"), CODEX_HOME: join(home, "cx") });
const lines = (f) => readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l));

const seen = [];
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
  if (req.method === "GET") return Response.json({ data: {} });
  seen.push(await req.json());
  const ch = (delta, finish = null) => `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  return new Response(ch({ role: "assistant", content: "done" }) + ch({}, "stop") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
} });
const opts = (name) => ({ dir: join(home, "state"), name, home, work, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, openModels: { openRouterBase: `http://127.0.0.1:${server.port}/api/v1` }, log: () => {} });
let H = startHost(opts("lab"));
const again = (name) => { H.stop(); H = startHost(opts(name)); };
const P = { by: "person" }, note = (x) => { const r = H.memory.write(x, P); if (!r.ok) throw new Error(r.why); return r.note.id; };
const must = (r) => { if (!r?.ok) throw new Error(r?.why ?? "no"); return r; };

let n = 0;
const say = async (chat, text) => { H.chats.send(chat, { id: `m${++n}`, text }); if (!await until(() => !H.chats.isRunning(chat), 20_000)) throw new Error("the turn didn't end"); };
const told = () => lines(`${LOG}.told`);
const textOf = (m) => (typeof m.content === "string" ? m.content : (m.content ?? []).map((x) => x.text ?? "").join(""));
/** What the last request of the conversation gives its agent as standing now: the last said, where a later one replaces
 *  the earlier. `last`: that request's newest message; `head`: what comes before all messages. */
const AGENTS = {
  claude: () => { const t = told().at(-1); return { now: t.words, head: t.words, last: t.text }; },
  codex: () => {
    const t = told().at(-1), all = told().filter((x) => x.id === t.id).map((x) => x.text), block = (start) => all.flatMap((x) => { const i = x.indexOf(start); return i < 0 ? [] : [x.slice(i, x.indexOf("\n\n---\n", i))]; }).at(-1);
    // (the words it began with stand till others came that say they replace them; the stand-in compacts to the words now)
    const words = block("[What this host tells its agents");
    if (words && !/replaces what it told you before/.test(words)) throw new Error("two of the host's words side by side");
    return { now: (words ?? t.words) + (block("[The person's standing notes") ?? ""), head: t.words, last: t.text };
  },
  open: () => {
    const m = seen.at(-1).messages, texts = m.filter((x) => x.role === "user").map(textOf), notes = new Map();
    for (const t of texts) {
      for (const [l, id] of t.matchAll(/^- (?:.*?)\[([\w-]+)\] .*$/gm)) notes.set(id, l);
      const over = /no longer so: ([^.]*)\./.exec(t); if (over) for (const [, id] of over[1].matchAll(/\[([\w-]+)\]/g)) notes.delete(id);
    }
    return { now: textOf(m[0]) + [...notes.values()].join("\n"), head: textOf(m[0]), last: texts.at(-1) };
  },
};
const model = H.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", name: "D", key: "sk-or-v1-0123456789abcdef0123456789abcdef" });

for (const kind of ["claude", "codex", "open"]) {
  const it = (what) => `${kind}: ${what}`, has = AGENTS[kind], open = kind === "open";
  again("lab");
  const C = H.chats.create(kind, kind).id;
  if (open) H.chats.set(C, { model: model.id });
  const rule = note({ kind: "decision", description: "Quokka releases need two keys" }), pin = note({ kind: "fact", description: "Quokka builds run on machine seven" });
  must(H.memory.change(pin, { pinned: true }, P));
  // (an open model is given a decision with the message it matches)
  await say(C, "quokka releases need which keys, and quokka builds run on which machine?");
  const first = has();
  ok(first.now.includes("lab") && first.now.includes("two keys") && first.now.includes("machine seven"), it("its first turn has the host's words and the person's notes"), first);
  await say(C, "thanks");
  const same = has();
  ok(same.head === first.head && same.now === first.now && same.last === "thanks", it("nothing changed: nothing is said again, and the request begins as it did"), same);

  must(H.memory.edit(rule, { description: "Quokka releases need three keys" }, P));
  await say(C, "go on");
  ok(has().now.includes("three keys") && !has().now.includes("two keys"), it("a decision changed: the new one, and the old one doesn't stand beside it"), has());
  must(H.memory.change(rule, { archived: true }, P));
  await say(C, "go on");
  ok(!/(two|three) keys/.test(has().now) && has().now.includes("machine seven"), it("a decision put away: it stands no more, the others do"), has());
  must(H.memory.change(pin, { archived: true }, P));
  await say(C, "go on");
  ok(!has().now.includes("machine seven"), it("the last one put away"), has());
  await say(C, "go on");
  ok(has().last === "go on", it("…which is said once"), has().last);

  // (the host's own words: another name for it; an upgrade is another text the same way)
  again("attic"); await say(C, "go on");
  ok(has().now.includes("attic") && !/\blab\b/.test(has().now), it("the host started with other words: those, and not the old ones"), has());
  again("attic"); const was = has(); await say(C, "go on");
  ok(has().head === was.head && has().last === "go on", it("a restart with nothing changed: nothing is said again"), has().last);
  if (open) continue;

  // (a project's note goes with the project)
  const group = note({ kind: "decision", description: "The numbat paper is in French", scope: "group:numbat" });
  must(H.messages.setAgent(C, { tags: ["numbat"] })); await say(C, "go on");
  ok(has().now.includes("in French"), it("put in a project: its decisions"), has());
  must(H.messages.setAgent(C, { tags: [] })); await say(C, "go on");
  ok(!has().now.includes("in French"), it("taken out of it: they stand no more"), has());
  must(H.memory.change(group, { archived: true }, P));
  // (put away while the host was off)
  const late = note({ kind: "decision", description: "Bilby data stays private" }); await say(C, "go on");
  const had = has().now.includes("Bilby data"); must(H.memory.change(late, { archived: true }, P)); again("attic"); await say(C, "go on");
  ok(had && !has().now.includes("Bilby data"), it("put away just before a restart: it stands no more after it"), has());
  // (held back to a folder)
  H.chats.set(C, { mode: kind === "claude" ? "acceptEdits" : "workspace-write/never", folder: join(home, "kept") }); await say(C, "go on");
  ok(/You work in \S*kept: keep the files/.test(has().now), it("held back to a folder: it's told which"), has());
  H.chats.set(C, { mode: "" }); await say(C, "go on");
  ok(!/You work in \S*kept/.test(has().now), it("…and no longer once it isn't"), has());
  // (compacted: Codex has the host's words in its instructions again, as they are now, and is given the notes again)
  note({ kind: "decision", description: `The wombat list is final for ${kind}` }); await say(C, "go on");
  await say(C, kind === "claude" ? "compact now" : "please compact"); await say(C, "go on");
  const c = has();
  ok(c.head.includes("attic") && !/\blab\b|kept: keep/.test(c.head) && !c.last.includes("[What this host tells") && (kind === "codex" ? c.last : c.now).includes(`final for ${kind}`), it("compacted: the words and the notes as they are now, the host's not said twice"), c);
}

// ================= Codex: a conversation from before this was kept; a turn that never began; the file
{
  const C = H.chats.create("codex", "older").id;
  await say(C, "hello");
  const f = join(home, "state", "state", "standing.json"), text = () => told().at(-1).text;
  H.stop(); rmSync(f); H = startHost(opts("attic")); await say(C, "go on");
  const one = text(); await say(C, "go on");
  ok(one.includes("[What this host tells its agents") && one.includes("[The person's standing notes") && text() === "go on", "a thread this host has no record for is given all of it, once", [one, text()]);
  H.stop(); writeFileSync(f, "{ not json"); H = startHost(opts("attic")); await say(C, "go on");
  ok(text().includes("[What this host tells its agents"), "…and when the record can't be read", text());
  ok(!/attic|wombat/.test(readFileSync(f, "utf8")), "the record has hashes, none of the words");
}
{
  const f = join(home, "one.json"), open = () => openStanding({ file: f, key: "k", log: () => {} });
  let S = open();
  ok(S.forTurn("a", false, "W1", "") === "", "a new thread has the host's words itself");
  S.started("a", false);
  ok(S.forTurn("a", true, "W2", " N").includes("W2") && (S.started("a", false), S.forTurn("a", true, "W2", " N")).includes("W2"), "a turn that didn't reach its agent: given again");
  S.started("a", true); S = open();
  ok(S.forTurn("a", true, "W2", " N") === "" && S.forTurn("b", true, "W2", " N") !== "", "kept over a restart, each conversation's own");
  S.started("a", true); S.compacted("a");
  ok(/none now/.test(S.forTurn("a", true, "W2", "")) && !S.forTurn("a", true, "W2", "").includes("W2"), "compacted, then the last note put away: told so, as an earlier message may be left");
  S.forget("a"); S.forget("b"); S = open();
  ok(S.forTurn("a", true, "W2", "").includes("W2"), "a removed conversation leaves nothing");
}
{ const d = join(home, "state"); ok(existsSync(join(d, "state", "standing.json")) && ownEntries(d).other.length === 0, "uninstall knows its file for the host's", ownEntries(d).other); }
H.stop(); server.stop(true);
done();
