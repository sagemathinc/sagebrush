// ci: web-hosts.1 order=61 runner=bun chrome
// The page takes its hosts' chat lists as changes, and the events of the chats it has open (host-chats.ts: changed,
// follow; of others only what its notices need), in real Chrome with two hosts: a chat that isn't open goes on, is renamed, made and removed, and the list here
// shows it, with no list asked for again; opened, all of it is there, and what comes after as it comes.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-list-changes.mjs
import { ListChanges } from "../../host/src/chats/list-changes.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { rig, sleep, until } from "./projects-kit.mjs";

/** what the page asked for, and what each note told it: [method, conversation, the event's kind] */
const asked = [], told = [];
const call0 = VerbTable.prototype.call;
VerbTable.prototype.call = function (name, raw, ctx) { if (/^chat\.(list|follow|events)$/.test(name)) asked.push([name, raw]); return call0.call(this, name, raw, ctx); };
for (const m of ["tell", "happened"]) {
  const f = ListChanges.prototype[m];
  ListChanges.prototype[m] = function (...a) {
    const each = this.each;
    this.each = (make) => each((w) => { const n = make(w); if (n) { const e = n.params.event?.params; told.push([n.method, e?.conversation, e?.event?.type ?? e?.author]); } return n; });
    try { return f.apply(this, a); } finally { this.each = each; }
  };
}

await rig("agents-list-changes", async (K) => {
  const { ok, P, H1, seen } = K, js = JSON.stringify, NAMES = `[...document.querySelectorAll("#threads .thread .tname")].map((e) => e.textContent)`;
  const a = K.chat(H1, "Open one"), b = K.chat(H1, "Other one");
  let n = 0;
  const say = async (id, text) => { H1.chats.send(id, { id: `m${++n}`, text }); await until(() => H1.chats.list().find((x) => x.id === id)?.running === false && H1.chats.list().find((x) => x.id === id).last > 2, 10_000); };
  await say(a, "first in the open one"); await say(b, "first in the other");
  await K.pair(H1); await K.pair(K.H2); await K.open();
  await K.press(K.row(a)); await seen(`/first in the open one/.test(document.querySelector("#log").innerText)`); await sleep(1500);
  ok(asked.some(([m, p]) => m === "chat.list" && p.changes === true) && asked.some(([m, p]) => m === "chat.follow" && p.conversations.includes(a) && !p.conversations.includes(b)), "the page asks for the list's changes, and names the chat it has open", asked.filter(([m]) => m !== "chat.events").slice(-6));
  asked.length = told.length = 0;
  await say(b, "second in the other"); H1.chats.set(b, { title: "Other one, renamed" }); const c = K.chat(H1, "Made meanwhile");
  ok(await seen(`${NAMES}.includes("Made meanwhile")`), "a chat made elsewhere is in the list", await P.ev(NAMES));
  ok(await seen(`${NAMES}.includes("Other one, renamed")`), "…and one renamed has its new name", await P.ev(NAMES));
  ok(told.some(([m]) => m === "chat.changed") && !told.some(([m]) => m === "chat.list") && told.filter(([m, x]) => m === "chat.event" && x === b).map((x) => x[2]).join() === "person,turn_finished", "…told as changes; of a chat that isn't open here only the person's message and the turn's end", [...new Set(told.map(String))]);
  ok(!asked.some(([m]) => m === "chat.list"), "…and the list isn't asked for again", asked);
  H1.chats.remove(c); ok(await seen(`!${NAMES}.includes("Made meanwhile")`), "one removed goes", await P.ev(NAMES));
  await K.press(K.row(b));
  ok(await seen(`/first in the other[^]*second in the other/.test(document.querySelector("#log").innerText)`), "opened: all of it is there");
  await sleep(300); const f = asked.findIndex(([m, p]) => m === "chat.follow" && p.conversations.includes(b)), e = asked.findIndex(([m, p]) => m === "chat.events" && p.conversation === b);
  ok(f >= 0 && e > f, "…its events asked for once the host knows to tell of it", asked.map(([m]) => m));
  await say(b, "third in the other"); await say(a, "second in the open one");
  ok(await seen(`/third in the other/.test(document.querySelector("#log").innerText)`), "…and what comes after, as it comes");
  await K.press(K.row(a)); ok(await seen(`/second in the open one/.test(document.querySelector("#log").innerText)`), "the one opened before goes on being told of");
});
