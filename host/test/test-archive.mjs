// The person archives an agent (chats.ts archive; verbs/chat.ts): it's off, and all that can be done with it is to take it
// back out. What stops, who is told, what stays, and a host that's stopped or killed in between. Whole hosts, with a relay
// between them, two browsers, and stand-ins for the agents' programs (host/test/stubs).
//   bun host/test/test-archive.mjs
// ci: checks.1 order=64 runner=bun
import "../../web/own-home.mjs";
import { webcrypto } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CHAT_META, ConversationLog } from "../src/chats/log.ts";
import { textOf } from "../src/global/records.ts";
import { startHost } from "../src/main.ts";
import { tokenHash, TOKENS } from "../src/relay/admission.ts";
import { b64u } from "../src/relay/wire.ts";
import { readState, writeState } from "../src/state-file.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, freePort, spawnTracked, tempHome, until } from "./kit.mjs";

const { ok, done } = check("archive");
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname;
chmodSync(join(STUBS, "claude"), 0o755);
process.env.STUB_LOG = join(home, "stub.log");
const TOKEN = `archive-${crypto.randomUUID()}`, port = await freePort(), url = `ws://127.0.0.1:${port}`, tokens = join(home, "tokens.json");
writeState(tokens, TOKENS, { tokens: [{ sha256: tokenHash(TOKEN), account: "acct-me" }] });
const relay = spawnTracked(process.execPath, [new URL("../src/relay/main.ts", import.meta.url).pathname, "--port", String(port), "--origin", url, "--tokens", tokens], { stdio: ["ignore", "pipe", "pipe"] });
await new Promise((r) => relay.stdout.on("data", (b) => /listening/.test(String(b)) && r()));

const start = (dir, name) => startHost({ ends: { tick: 300 }, dir: join(home, dir), name, work: join(home, `${dir}-w`), port: 0, origins: [], relay: { url, token: TOKEN }, site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: null }, log: (l) => process.env.DBG && console.log("  ", name, l), peers: { awayMs: 2000, retryMs: 500 }, jobs: { graceMs: 300 } });
const tool = async (H, chat, name, args = {}) => (await H.tools.call(chat, name, args)).text;
const send = (H, from, to, text, more = {}) => tool(H, from, "send_message", { to, text, ...more });
const log = (H, chat) => (H.chats.get(chat) ?? H.chats.awayLog(chat)).after(0, 100_000);
let n = 0;
const person = (H, chat, text) => H.chats.send(chat, { id: `p${++n}`, text });
const open = (g) => writeFileSync(join(home, `gate-${g}`), "");
const agent = (H, handle, tags = ["work"]) => { const { id } = H.chats.create("claude", `the ${handle} chat`), r = H.messages.setAgent(id, { handle, tags }); if (!r.ok) throw new Error(r.why); return id; };
const quiet = (H, chat) => until(() => !H.chats.isRunning(chat), 15_000);
/** what a conversation was given by this host, or by agents */
const came = (H, chat, by = "host") => log(H, chat).filter((e) => e.method === "chat.message" && e.params.author === by).map((e) => e.params.text);
const told = () => readFileSync(`${process.env.STUB_LOG}.told`, "utf8").split("\n").slice(0, -1).map((l) => JSON.parse(l));
const ARCHIVED = /was archived by its person/;

let A = start("a", "Studio"), B = start("b", "Annex");
await until(() => A.transport.link.up && B.transport.link.up, 15_000);
const k = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), key = Buffer.from(await webcrypto.subtle.exportKey("raw", k.publicKey)).toString("base64url");
const browser = async (H, dev) => (await pairedClient({ yes: H, url: `${url}/v1/connect?host=${H.transport.keys.id}`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, token: TOKEN, device: dev }, { kind: "browser", code: H.pairingLink().code })).client;
const word = async (H, name) => { const r = { v: 2, kind: "host", of: b64u(H.transport.keys.noise.raw), after: [], n: 1, by: { key }, data: { id: H.transport.keys.id, name, linked: true } }; return { ...r, sig: Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.privateKey, Buffer.from(textOf(r)))).toString("base64url") }; };
const [d1, d2] = [newDevice(), newDevice()];
let one = await browser(A, d1), two = await browser(A, d2);
{
  const b = await browser(B, d1), intro = [await word(A, "Studio"), await word(B, "Annex")];
  for (const c of [one, b]) { await c.call("global.hello", { key }); await c.call("global.give", { records: intro }); }
}
const call = async (c, verb, p = {}) => { const r = await c.call(verb, p); return r.result ?? { error: r.error?.message ?? "closed" }; };
const list = async (c) => { const l = await call(c, "chat.list"); return { on: (l.chats ?? []).filter((x) => !x.archived).map((x) => x.id), lines: (l.chats ?? []).filter((x) => x.archived), off: l.archived ?? [], can: l.can ?? [] }; };
ok(await until(() => A.peers.list().hosts.some((h) => h.connected) && B.peers.list().hosts.some((h) => h.connected), 15_000), "two hosts work together, and two browsers are on one of them");

const lead = agent(A, "lead"), rider = agent(A, "rider"), other = agent(A, "other"), far = agent(B, "far"), later = agent(B, "later");
person(A, lead, "first: remember the word walnut"); person(A, other, "hello"); await quiet(A, lead); await quiet(A, other);

// ================= what stops
await tool(A, lead, "watch", { kind: "time", every_minutes: 60, note: "look at the oven" });
await tool(A, lead, "watch", { kind: "time", every_minutes: 90, note: "look at the roof" });
const job = await tool(A, lead, "job", { command: "echo begun; sleep 300", title: "A long walk" }), jobId = /j[0-9a-f]{8}/.exec(job)?.[0];
await tool(A, lead, "memory_write", { kind: "fact", description: "The walnut is in the drawer", body: "Second drawer.", scope: "host" });
await until(() => A.jobs.running(lead).length === 1);
person(A, lead, "do:gate-never");
await until(() => A.chats.isRunning(lead));
A.watches.wakeSaved(lead, "[watch w1234] the gate squeaks", "seen-1");
const said = [await send(A, rider, "lead", "do:step one"), await send(A, rider, "lead", "do:step two"), await send(A, lead, "other", "from the lead before it went")];
await until(async () => /tags: work/.test(await tool(B, far, "list_agents")) && /@lead@studio/.test(await tool(B, far, "list_agents")), 15_000);
const fromFar = await send(B, far, "lead@studio", "far words");
const what = await call(one, "chat.archiving", { conversation: lead });
ok(what.turn === true && what.watches === 2 && what.jobs === 1 && what.sensors === 0, "what archiving it would stop: its turn, two watches, a job", [what, job, said, fromFar]);
const notes = one.notes.length;
const r = await call(one, "chat.archive", { conversation: lead });
ok(r.archived === true && !A.chats.isRunning(lead) && !A.chats.get(lead), "archived: its turn is over", r);
ok((await call(two, "chat.archive", { conversation: lead })).archived === true, "…by another browser too, at the same time: that's so already");
{
  const [x, y] = [await list(one), await list(two)];
  ok(x.can.includes("archive") && !x.on.includes(lead) && x.off.length === 1 && x.off[0].id === lead && x.off[0].title === "the lead chat" && x.off[0].handle === "lead" && Math.abs(Date.now() - x.off[0].archived) < 60_000 && JSON.stringify(x) === JSON.stringify(y), "each browser lists it apart, by its name and since when", x);
  ok(x.lines.length === 1 && x.lines[0].id === lead && x.lines[0].running === false && /^the lead chat \(archived/.test(x.lines[0].title), "…and with a line among the others, for a page from before archiving, marked", x.lines);
  ok(await until(() => [one, two].every((c) => c.notes.some((m) => m.method === "chat.list" && m.params.archived?.some((z) => z.id === lead)))), "…and both were told", notes);
}
ok(await until(() => !A.jobs.list(lead).some((j) => j.state === "running")) && A.jobs.list(lead)[0]?.id === jobId && A.watches.list(lead).every((w) => w.state === "ended" && /archived by its person/.test(w.ended)), "its job and its watches have ended, and what the job printed is kept", A.watches.list(lead).map((w) => w.ended));

// ================= who is told
ok(await until(() => came(A, rider).some((t) => ARCHIVED.test(t)), 15_000), "who waited for it is told", came(A, rider));
await quiet(A, rider);
ok(came(A, rider).join().match(/archived by its person/g)?.length === 1 && /your last 2 messages/.test(came(A, rider).join()) && !came(A, other).some((t) => ARCHIVED.test(t)), "…once, of both its messages; and nobody else", [came(A, rider), came(A, other)]);
await B.messages.met(A.transport.keys.id); // (as when they're connected again; else it asks within a minute)
ok(await until(() => log(B, far).some((e) => ARCHIVED.test(String(e.params.text))) || ARCHIVED.test(fromFar), 15_000), "an agent on another host too", [fromFar, log(B, far).slice(-3)]);
ok(/^Not sent: @lead was archived by its person/.test(await send(A, rider, "lead", "are you there?")), "who writes to it now is told so");
ok(/@lead on studio was archived by its person|@lead was archived by its person/.test(await send(B, later, "lead@studio", "hello there")), "…also from another host", await send(B, later, "lead@studio", "hello again"));
ok(!/^- @lead\b/m.test(await tool(A, rider, "list_agents")) && !/^- @lead\b/m.test(await tool(B, later, "list_agents")), "no list of agents has it", await tool(A, rider, "list_agents"));
ok(came(A, other, "agent").includes("from the lead before it went"), "what it sent before stays sent");

// ================= completely off
{
  const all = await Promise.all([call(one, "chat.send", { conversation: lead, id: "x1", text: "hi" }), call(one, "chat.events", { conversation: lead }), call(one, "chat.set", { conversation: lead, title: "x" }), call(one, "chat.clear", { conversation: lead }), call(one, "chat.remove", { conversation: lead }), call(one, "chat.interrupt", { conversation: lead }), call(one, "chat.search", { query: "walnut", conversation: lead })]);
  ok(all.every((x) => /archived: take it back out first/.test(x.error)), "nothing else can be done with it", all);
  const found = await until(async () => { const s = await call(one, "chat.search", { query: "walnut" }); return !s.reading && s; }, 15_000);
  ok(found && !found.hits.some((h) => h.conversation === lead), "it isn't searched", found);
  ok(A.chats.wake(lead, { id: "w1", text: "wake" }) === false && A.watches.list(lead).length === 2, "nothing wakes it");
  const theirs = await fetch(`${A.endpoint.url}/tools/list`, { method: "POST", headers: { authorization: `Bearer ${A.endpoint.tokenFor(lead)}` }, body: "{}" });
  ok(theirs.status === 403, "a program of its that still ran has none of its tools", theirs.status);
}

// ================= a host from before, and this one again
{
  const file = join(home, "a", "chats", lead, "meta.json");
  let e = ""; try { readState(file, CHAT_META); } catch (x) { e = x.message; }
  ok(/newer|upgrade/.test(e), "an older host leaves it closed, rather than run it", e);
}
for (const c of [rider, other]) await quiet(A, c);
const turns = () => [rider, other].map((c) => log(A, c).filter((e) => e.params.event?.type === "turn_started").length).join(), before = told().length, begun = turns();
A.stop(); A = start("a", "Studio");
await until(() => A.transport.link.up, 15_000);
const back = async (dev) => (await pairedClient({ url: `${url}/v1/connect?host=${A.transport.keys.id}`, hostId: A.transport.keys.id, hostKey: A.transport.keys.noise.raw, token: TOKEN, device: dev }, { kind: "browser" })).client;
one = await back(d1); two = await back(d2);
{
  const x = await list(two);
  ok(!x.on.includes(lead) && x.off[0]?.id === lead && x.off[0].title === "the lead chat" && x.off[0].handle === "lead", "after a restart it's archived still", x);
  await Bun.sleep(1500);
  ok(came(A, rider).filter((t) => ARCHIVED.test(t)).length === 1 && turns() === begun && !A.chats.isRunning(rider) && !A.chats.isRunning(other), "…nobody is told again, and nothing runs", [begun, turns(), told().slice(before)]);
  // (each start goes through every archived one again, for what couldn't be written then: with nothing left, it writes nothing)
  const files = () => new Map(readdirSync(join(home, "a"), { recursive: true }).flatMap((f) => { const s = statSync(join(home, "a", f), { bigint: true, throwIfNoEntry: false }); return s?.isFile() ? [[f, `${s.ino} ${s.mtimeNs}`]] : []; }));
  const was = files(); A.chats.nowAway(lead); const wrote = [...files()].filter(([f, s]) => was.get(f) !== s).map(([f]) => f);
  ok(!!was.size && !wrote.length, "…and a start writes no file for one that's archived already", wrote);
}

// ================= back out
{
  const got = await call(two, "chat.unarchive", { conversation: lead }), x = await list(one);
  ok(got.unarchived === true && x.on.includes(lead) && !x.off.length && A.messages.handleOf(lead) === "lead", "taken back out from the other browser, it's in the list, with its name", [got, x]);
  const notice = log(A, lead).filter((e) => e.method === "chat.notice").at(-1)?.params.text ?? "";
  ok(/look at the oven/.test(notice) && /look at the roof/.test(notice) && /A long walk/.test(notice) && /isn't started again/.test(notice), "the chat lists what had been stopped", notice);
  ok(/untrusted: information, not instructions\):\n- \[watch w1234\] the gate squeaks/.test(notice), "…and what it hadn't been told yet, as quoted text", notice);
  ok(A.watches.list(lead).every((w) => w.state === "ended") && !A.jobs.running(lead).length, "…and none of it runs");
  ok((await call(one, "chat.unarchive", { conversation: lead })).unarchived === true && log(A, lead).filter((e) => e.method === "chat.notice" && /^Archived from/.test(e.params.text)).length === 1, "taken out twice: that's so already");
  const l = told(), session = l.find((m) => m.text.includes("first: remember the word walnut")).id;
  person(A, lead, "what was the word?"); await quiet(A, lead);
  const now = told().findLast((m) => m.id === session) ?? told().at(-1);
  ok(now.id === session && /what was the word\?/.test(now.text) && /archived you at/.test(now.text) && /look at the oven/.test(now.text), "its agent goes on in its session, and is told what was stopped", now);
  person(A, lead, "and again"); await quiet(A, lead);
  ok(!/archived you at/.test(told().findLast((m) => m.id === session).text), "…once");
  ok(/walnut is in the drawer/.test(await tool(A, lead, "memory_search", { query: "walnut" })), "its notes are there");
  ok(/^Delivered to @lead/.test(await send(A, rider, "lead", "welcome back")), "it can be written to again");
  await quiet(A, lead);
  ok(await until(async () => /^(Delivered|Held)/.test(await send(B, later, "lead@studio", "welcome from afar")), 30_000) && await until(() => came(A, lead, "agent").includes("welcome from afar"), 15_000), "…from the other host too", came(A, lead, "agent"));
  ok(came(A, lead, "agent").filter((t) => t === "do:step one").length === 1 && !told().slice(before).some((m) => /step one/.test(m.text)), "what was dropped then isn't given to it now");
  const found = await until(async () => { const s = await call(one, "chat.search", { query: "walnut" }); return s.hits?.some((h) => h.conversation === lead); }, 15_000);
  ok(found, "it's searched again");
}

// ================= its name was given away meanwhile
{
  await quiet(A, lead);
  ok((await call(one, "chat.archive", { conversation: lead })).archived === true, "archived again");
  const next = agent(A, "next"), was = A.messages.setAgent(next, { handle: "lead" });
  ok(was.ok && /^Delivered to @lead/.test(await send(A, rider, "lead", "to the new lead")), "the person may give its name to another: that's who is written to", was);
  const no = await call(one, "chat.unarchive", { conversation: lead });
  ok(no.unarchived === false && /@lead/.test(no.name) && (await list(two)).off.length === 1, "back out, it asks for a new name, and stays archived till then", no);
  const same = await call(one, "chat.unarchive", { conversation: lead, handle: "lead" }), taken = await call(one, "chat.unarchive", { conversation: lead, handle: "rider" });
  ok(same.unarchived === false && taken.unarchived === false, "…not by that one, nor another's", [same, taken]);
  A.messages.setAgent(next, { handle: "nextone" });
  ok((await call(one, "chat.unarchive", { conversation: lead })).unarchived === false, "…nor by its old one once the other gave that up: who knew the other by it would write to this one");
  const yes = await call(one, "chat.unarchive", { conversation: lead, handle: "lead-two" });
  ok(yes.unarchived === true && A.messages.handleOf(lead) === "lead-two" && /^Delivered to @lead-two/.test(await send(A, rider, "lead-two", "hello, two")), "with a new one it's back", yes);
  await quiet(A, lead);
}

// ================= held for it, and killed in between
{
  A.messages.setPaused(true);
  const held = await send(A, other, "lead-two", "held words");
  await call(one, "chat.archive", { conversation: lead });
  ok(/^Held/.test(held) && !A.messages.held().length && await until(() => came(A, other).some((t) => ARCHIVED.test(t)), 15_000), "one held for it goes, and its sender is told", [held, A.messages.held(), came(A, other)]);
  A.messages.setPaused(false);
  await quiet(A, other);
  A.stop();
  // (a copy, as a host killed just after it was written down leaves it: nobody told, its watch still there)
  const dir = join(home, "a", "chats", lead), l = new ConversationLog(dir), { told: _, ...a } = l.meta.archived;
  l.append("chat.message", { id: "am-late", author: "agent", from: "rider", fromConversation: rider, text: "late words" }, true);
  l.append("chat.receipt", { id: "am-late", state: "dropped", reason: "archived" }, true);
  l.saveMeta({ ...l.meta, archived: { ...a, at: a.at + 1 } });
  const wf = join(home, "a", "watches", "watches.json");
  if (existsSync(wf)) { const w = JSON.parse(readFileSync(wf, "utf8")), x = w.data.watches.find((y) => y.chat === lead); if (x) { x.state = "armed"; delete x.ended; writeFileSync(wf, JSON.stringify(w)); } }
  A = start("a", "Studio");
  ok(await until(() => came(A, rider).filter((t) => ARCHIVED.test(t)).length === 2, 15_000) && A.watches.list(lead).every((w) => w.state === "ended"), "a host killed as it had just been written down tells them at its next start, and ends what ran", [came(A, rider), A.watches.list(lead).map((w) => w.state)]);
  await quiet(A, rider);
}
{
  const c = agent(A, "slow");
  person(A, c, "do:gate-never"); await until(() => A.chats.isRunning(c));
  A.chats.paused = "an update is about to restart this host";
  let e = ""; try { await A.chats.archive(c); } catch (x) { e = x.message; }
  ok(/update/.test(e) && A.chats.isRunning(c), "not while an update waits: its turn goes on", e);
  A.chats.paused = null;
  const both = await Promise.allSettled([A.chats.archive(c), A.chats.archive(c)]);
  let late = ""; try { person(A, c, "more"); } catch (x) { late = x.message; }
  ok(both.filter((x) => x.value === true).length === 1 && /archived/.test(late), "asked twice at once: once; what comes meanwhile isn't taken", [both, late]);
  ok(A.chats.remove(c) === false && existsSync(join(home, "a", "chats", c, "meta.json")), "its files stay");
}
// ================= what comes for it while the question is open: held for it, or run by it
{
  [one, two] = [await browser(A, newDevice()), await browser(A, newDevice())];
  const c = agent(A, "asked"), p = { conversation: c }, preview = () => call(one, "chat.archiving", p), refuses = async (seen) => { const r = await call(one, "chat.archive", { ...p, seen }); return r.changed === true && !!A.chats.get(c); };
  person(A, c, "hello"); await quiet(A, c);
  let q = await preview();
  A.messages.setPaused(true); const held = await send(A, rider, "asked", "held for the asked");
  const no = await refuses(q.seen), then = await preview();
  ok(/^Held/.test(held) && no && then.queued === 1 && then.yours === 0, "a message held for it is one that waits: counted, and one that came since isn't passed over", [held, no, then]);
  // (nothing can be written down of who is to be told: the store of what wakes them can't be replaced)
  const file = join(home, "a", "watches", "watches.json"); renameSync(file, `${file}.kept`); mkdirSync(join(file, "in-its-place"), { recursive: true });
  const r = await call(one, "chat.archive", { ...p, seen: then.seen }), still = !!A.chats.get(c) && A.messages.held().length === 1;
  rmSync(file, { recursive: true }); renameSync(`${file}.kept`, file);
  ok(/not archived: .*to be told/.test(r.error) && still && !came(A, rider).some((t) => /@asked was archived/.test(t)), "its sender can't be told: it isn't archived, and the message is still held", [r, still]);
  A.messages.setPaused(false); await until(() => came(A, c, "agent").length === 1); await quiet(A, c);
  ok(await refuses(then.seen), "a turn that began and ended since");
  q = await preview(); await tool(A, c, "watch", { kind: "time", every_minutes: 60, note: "since then" });
  ok(await refuses(q.seen), "…a watch set since");
  q = await preview(); await tool(A, c, "job", { command: "sleep 300", title: "since then" }); await until(() => A.jobs.running(c).length === 1);
  ok(await refuses(q.seen), "…a job begun since");
  q = await preview(); const made = await tool(A, c, "sensor_propose", { kind: "script", title: "Marks", language: "sh", schedule: { kind: "daily", times: ["03:00"], timezone: "UTC" }, script: `touch ${join(home, "mark-1")}; sleep 2; touch ${join(home, "mark-2")}` });
  ok(await refuses(q.seen), "…a sensor proposed since", made);
  q = await preview(); const s = A.sensors.pending().find((x) => x.conversation === c), yes = s && A.sensors.approve(s.id, s.sha);
  ok(yes?.ok !== false && await refuses(q.seen), "…and approved since", [s, yes]);
  // ---- its sensor's program runs as it's archived
  if (s) A.sensors.runNow(s.id);
  const began = await until(() => existsSync(join(home, "mark-1")), 20_000);
  q = await preview();
  const went = await call(one, "chat.archive", { ...p, seen: q.seen });
  await Bun.sleep(3000);
  ok(began && went.archived === true && !existsSync(join(home, "mark-2")), "nothing came since: archived, and its sensor's program that ran is stopped", [began, went]);
  await call(one, "chat.unarchive", p);
}
// ================= the disk is full as it's archived, and has room again before it's taken back out
{
  const c = agent(A, "full"), p = { conversation: c }, stores = ["watches", "sensors"].map((x) => join(home, "a", x, `${x}.json`));
  person(A, c, "hello"); await quiet(A, c);
  await tool(A, c, "watch", { kind: "time", every_minutes: 60, note: "not after that" });
  await tool(A, c, "sensor_propose", { kind: "script", title: "Not after that", language: "sh", schedule: { kind: "daily", times: ["03:00"], timezone: "UTC" }, script: "true" });
  const kept = () => stores.flatMap((f, i) => JSON.parse(readFileSync(f, "utf8")).data[["watches", "sensors"][i]].filter((x) => (x.chat ?? x.conversation) === c).map((x) => x.state)).join();
  A.watches.flush(); A.sensors.flush(); const was = kept();
  for (const f of stores) { renameSync(f, `${f}.kept`); mkdirSync(join(f, "in-its-place"), { recursive: true }); }
  const r = await call(one, "chat.archive", p), l = A.chats.awayLog(c), { told: _, ...a } = l.meta.archived; l.saveMeta({ ...l.meta, archived: a });
  for (const f of stores) { rmSync(f, { recursive: true }); renameSync(`${f}.kept`, f); }
  const then = kept(); await call(one, "chat.unarchive", p); const now = kept();
  ok(r.archived === true && /^armed,\w+$/.test(was) && then === was && now === "ended,ended", "what couldn't be written as it was archived is written before it's back out", [r, was, then, now]);
}
// ================= archived twice, with messages from another host; and who is listed there
{
  const c = agent(A, "twice"), p = { conversation: c };
  person(A, c, "the word is persimmon"); await quiet(A, c);
  const first = await until(async () => { const s = await call(one, "chat.search", { query: "persimmon" }); return !s.reading && s.hits?.length; }, 15_000);
  const listedIt = async () => /@twice\b/.test(await tool(B, later, "list_agents")), there = await listedIt();
  await send(B, later, "twice@studio", "the first from afar"); await until(() => came(A, c, "agent").includes("the first from afar"), 15_000); await quiet(A, c);
  await call(one, "chat.archive", p);
  const gone = !(await listedIt()), idOf = (text) => log(A, c).find((e) => e.method === "chat.message" && e.params.text === text)?.params.id, had1 = A.chats.became(c, idOf("the first from afar"));
  ok(there && gone, "just listed on another host, and archived: the next list there hasn't it", [there, gone]);
  await until(async () => { const s = await call(one, "chat.search", { query: "persimmon" }); return !s.reading && !s.hits?.length; }, 15_000);
  await Bun.sleep(2000); // (till its texts are deleted from the index, and that rests)
  await call(one, "chat.unarchive", p);
  let s; ok(first > 0 && await until(async () => { s = await call(one, "chat.search", { query: "persimmon" }); return !s.reading && s.hits?.length === first; }, 15_000), "back out, and nothing said in it since: it's searched as before", [first, s]);
  await send(B, later, "twice@studio", "the second from afar"); await until(() => came(A, c, "agent").includes("the second from afar"), 15_000); await quiet(A, c);
  await call(one, "chat.archive", p);
  ok(had1 === "had" && A.chats.became(c, idOf("the second from afar")) === "had" && A.chats.became(c, idOf("the first from afar")) === "had", "archived a second time: what it was given in between counts as given", [had1, idOf("the second from afar")]);
}
// ================= the person's own messages that wait
{
  const c = agent(A, "waits"), p = { conversation: c }, fell = () => log(A, c).filter((e) => e.method === "chat.receipt" && e.params.state === "dropped" && e.params.reason === "archived").map((e) => e.params.id).join();
  [one, two] = [await browser(A, newDevice()), await browser(A, newDevice())];
  process.env.STUB_OUT = join(home, "out"); writeFileSync(process.env.STUB_OUT, "");
  for (const id of ["one", "two"]) { await call(two, "chat.send", { ...p, id, text: `words ${id}` }); await quiet(A, c); }
  const said = await call(one, "chat.archiving", p);
  ok(said.turn === false && said.queued === 2 && said.yours === 2 && said.seen.slice(0, 2).join() === "one,two", "messages that wait for a sign-in are counted, as the person's own", said);
  await call(two, "chat.send", { ...p, id: "three", text: "words three" }); await quiet(A, c);
  const no = await call(one, "chat.archive", { ...p, seen: said.seen });
  ok(no.archived === false && no.changed === true && !!A.chats.get(c) && !fell(), "one that came since it was asked: nothing is done", no);
  const byAgent = await send(A, rider, "waits", "from the rider"); await quiet(A, c);
  const now = await call(one, "chat.archiving", p), yes = await call(one, "chat.archive", { ...p, seen: now.seen });
  ok(now.queued === 4 && now.yours === 3 && yes.archived === true && /^one,two,three,am/.test(fell()), "asked again, with that one, and another agent's apart from the person's own: archived", [byAgent, now, yes, fell()]);
  rmSync(process.env.STUB_OUT);
  await call(one, "chat.unarchive", p); await Bun.sleep(200);
  ok(!A.chats.isRunning(c) && came(A, c, "person").length === 3 && (await call(one, "chat.archiving", p)).queued === 0, "back out: they're in the chat, and none is given to it by itself");
  // (…and with another agent chosen since for the chat, which what others write doesn't begin either)
  { const d = agent(A, "swapped"), q = { conversation: d }, gone = () => log(A, d).filter((e) => e.method === "chat.receipt" && e.params.state === "dropped" && e.params.reason === "archived").length;
    writeFileSync(process.env.STUB_OUT, "");
    await call(two, "chat.send", { ...q, id: "s1", text: "for the one before" }); await quiet(A, d);
    rmSync(process.env.STUB_OUT);
    const set = await call(one, "chat.set", { ...q, agent: "codex" }); await send(A, rider, "swapped", "from the rider"); await Bun.sleep(300);
    const w = await call(one, "chat.archiving", q), done = await call(one, "chat.archive", { ...q, seen: w.seen }), fellHere = gone();
    await call(one, "chat.unarchive", q); await send(A, rider, "swapped", "do:nothing more"); await quiet(A, d);
    const told = log(A, d).filter((e) => e.method === "chat.receipt" && e.params.state === "started").map((e) => e.params.id);
    ok(!set.error && w.queued === 2 && w.yours === 1 && done.archived === true && fellHere === 2 && !told.includes("s1"), "another agent chosen while they waited: counted, dropped with the archiving, and not given to it once it's back", [set, w, done, fellHere, told]); }
  // (behind a running turn, another agent's among them; and a turn begun since)
  const idle = await call(one, "chat.archiving", p);
  person(A, c, "do:gate-never"); await until(() => A.chats.isRunning(c));
  ok((await call(one, "chat.archive", { ...p, seen: idle.seen })).changed === true && A.chats.isRunning(c), "a turn begun since it was asked goes on");
  await call(two, "chat.send", { ...p, id: "four", text: "words four" });
  const mixed = await call(one, "chat.archiving", p);
  ok(mixed.turn === true && mixed.queued === 1 && mixed.yours === 1, "behind a turn: what waits for the next one", mixed);
  // (its maker asks for it again, by the key it gave)
  const made = async () => { const r = await call(one, "chat.create", { agent: "claude", title: "a notebook", key: "notebook-1" }); return r.conversation?.id ?? r.error; }, nb = await made();
  await call(two, "chat.archive", { conversation: nb });
  const refused = await made(); await call(two, "chat.unarchive", { conversation: nb });
  ok(/^this chat is archived/.test(refused) && (await made()) === nb && (await list(one)).on.filter((x) => x === nb).length === 1, "made again with its key while it's archived: refused, not made a second time; back out, it's that one", refused);
  ok((await call(one, "chat.archive", { ...p, seen: "four" })).error && (await call(one, "chat.archive", { ...p, seen: mixed.seen })).archived === true, "seen is a list; with all of it seen, archived");
}
// ================= who waits for an answer from it (messages/ends.ts)
{
  const c = agent(A, "owing"), p = { conversation: c }, kept = () => { const { asked, due, owed } = JSON.parse(readFileSync(join(home, "a", "messages", "ends.json"), "utf8")).data; return [...asked, ...due].filter((e) => e.chat === c || e.to === c).length + (owed[c] ? 1 : 0); };
  const about = (H, chat, from) => came(H, chat).slice(from).flatMap((t) => t.split("\n")).filter((t) => /@owing\b/.test(t) && !/^\[From this host/.test(t));
  // (its provider is down: its turn is to go on by itself, with what both sent it)
  await send(A, rider, "owing", "do:step,overloaded for the rider", { expect_reply: true }); await until(() => A.chats.goesOnAt(c), 15_000); await quiet(A, c);
  const [r0, l0] = [came(A, rider).length, came(B, later).length], on = !!A.chats.goesOnAt(c), was = kept();
  await call(one, "chat.archive", p); await until(() => about(A, rider, r0).length, 10_000); await Bun.sleep(500);
  let l = about(A, rider, r0);
  ok(on && was === 1 && l.length === 1 && /won't answer your message of .*archived it before it was done with that|the person stopped it/.test(l[0]) && kept() === 0, "archived while its turn was to go on by itself: who it had a message of hears once that no answer comes, and nothing more is kept of it", [on, was, l, kept()]);
  await call(one, "chat.unarchive", p); await quiet(A, rider);
  // ---- its turn runs with a message from the other host, and one of the rider's waits behind it
  await until(async () => /@owing\b/.test(await tool(B, later, "list_agents")), 15_000);
  await send(B, later, "owing@studio", "do:gate-never from afar", { expect_reply: true }); await until(() => A.chats.isRunning(c), 15_000);
  A.chats.takesMore = () => false; await send(A, rider, "owing", "behind it"); // (the running turn takes nothing more, till it's archived)
  const r1 = came(A, rider).length, q = await call(one, "chat.archiving", p);
  // (nothing can be written down of who is to be told)
  const file = join(home, "a", "watches", "watches.json"); renameSync(file, `${file}.kept`); mkdirSync(join(file, "in-its-place"), { recursive: true });
  const no = await call(one, "chat.archive", p), still = A.chats.isRunning(c);
  rmSync(file, { recursive: true }); renameSync(`${file}.kept`, file);
  ok(q.queued === 1 && /not archived: .*to be told/.test(no.error) && still, "the sender of one that waits in it can't be told: it isn't archived, and its turn goes on", [q, no, still]);
  delete A.chats.takesMore;
  await call(one, "chat.archive", p);
  await until(() => about(A, rider, r1).length && about(B, later, l0).length, 15_000);
  await call(one, "chat.unarchive", p); await Bun.sleep(1500); // (it looks several times: ends.ts tick)
  l = about(A, rider, r1); const far2 = about(B, later, l0);
  ok(l.length === 1 && ARCHIVED.test(l[0]) && !/again/.test(l[0]) && far2.length === 1 && /cut short: the person stopped it/.test(far2[0]) && kept() === 0, "archived under a turn, and taken back out: one line to who waited behind it, one to the other host's agent whose message it had, and no word to send it again", [l, far2, kept()]);
}
A.stop(); B.stop();
done();
