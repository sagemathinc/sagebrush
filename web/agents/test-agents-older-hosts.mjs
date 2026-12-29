// ci: web-artifacts.1 order=100 runner=bun chrome
// A computer whose host program is older than the page (page/keeps.ts), in real Chrome with two hosts, one or both of
// which answer as 0.1.22 did: it refuses projects, bookmarks and history without a word, and can't clear a chat's context
// or export it. The page says so, with the computer's name, before the person relies on it.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-older-hosts.mjs   (SHOTS=<folder>: pictures)
import { check as recordOk } from "../../host/src/global/records.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { rig, sleep, until } from "./projects-kit.mjs";

/** the hosts that answer as an older one, by id; whose each table is, as its hello says */
const old = new Set(), whose = new Map(), asked = [];
const NOT_THEN = new Set(["project", "mark", "seen", "order", "outside", "host"]), LACKS = /^(chat\.clear|agentfile\..*)$/;
const call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) {
  const is = old.has(whose.get(this));
  if (LACKS.test(name)) asked.push([name, raw]);
  if (is && LACKS.test(name)) return { error: { code: -32601, message: `no method "${name}"` } };
  if (is && name === "global.give" && Array.isArray(raw?.records)) {
    const at = raw.records.map((_, i) => i), then = at.filter((i) => !NOT_THEN.has(raw.records[i]?.kind)), r = await call0.call(this, name, { records: then.map((i) => raw.records[i]), ages: then.map((i) => raw.ages?.[i] ?? 0) }, ctx);
    if (r.result) r.result.refused = [...r.result.refused.map((x) => ({ ...x, at: then[x.at] })), ...at.filter((i) => !then.includes(i)).map((i) => ({ at: i, why: "not a record this version reads" }))];
    return r;
  }
  const r = await call0.call(this, name, raw, ctx);
  if (name === "hello" && r.result?.host?.id) whose.set(this, r.result.host.id);
  return r;
};

await rig("agents-older-hosts", async (K) => {
  const { ok, P, H1, H2, seen } = K, js = JSON.stringify, h1 = K.idOf(H1), h2 = K.idOf(H2);
  const sums = K.chat(H1, "Partial sums"), relay = K.chat(H2, "Relay tests"), T = "#log .turn > .mark-msg";
  for (const [H, c] of [[H1, sums], [H2, relay]]) { H.chats.send(c, { id: "u1", text: "Hello there" }); await until(() => H.chats.list().find((x) => x.id === c)?.running !== true && true); }
  const kept = (H) => [...H.global.all()].filter((r) => NOT_THEN.has(r.rec.kind) && r.rec.kind !== "host").map((r) => r.rec.kind);
  const go = async (id) => { await K.press(K.row(id)); await P.until(`!!document.querySelector(${js(T)}) && document.querySelector("#threads .thread.on")?.dataset.thread === ${js(id)}`, 20_000); await sleep(200); };
  const said = (re, ms = 8000) => seen(`(() => { const t = document.querySelector("#toast"); return !!t && !t.hidden && ${re}.test(t.innerText); })()`, ms);
  const hush = () => P.ev(`(document.querySelector("#toast").hidden = true)`);
  const WHERE = `document.querySelector("#marks-page .k-where")?.innerText ?? ""`, where = (re) => seen(`${re}.test(${WHERE})`, 8000);
  const marksPage = async () => { await K.press("#side-marks"); await seen(`!!document.querySelector("#marks-page .k-where")`); };
  const menu = async (id, label) => { await P.ev(`(document.querySelector(${js(K.row(id))}).closest(".trow").querySelector("[aria-label^='More for']").click(), true)`); await K.item(label); };
  const DLG = `[...document.querySelectorAll("dialog[open]")].at(-1)`;
  const shut = () => P.ev(`(() => { for (const d of document.querySelectorAll("dialog[open]")) d.close(); return true; })()`);

  // ---- both older: nothing of it is kept but in this browser
  old.add(h1); old.add(h2);
  await K.pair(H1); await K.pair(H2); await K.open();
  await marksPage();
  ok(await where(/^Your bookmarks and your history are kept in this browser only\. (lite and big-server|big-server and lite) run older host programs, which can't keep them\. Update them there\.$/), "both computers older: Bookmarks says that they're in this browser only, and which to update", await P.ev(WHERE));
  const list = () => P.ev(`document.querySelector("#marks-page").innerText`);
  ok(/Nothing yet/.test(await list()) && !/pair both browsers/.test(await list()), "…and nothing of pairing another browser with them", await list());
  await K.shot("older-both");
  await go(sums); await hush(); await P.ev(`(document.querySelector(${js(T)}).click(), true)`);
  ok(await said(/^Bookmarked\. .*can't keep bookmarks\. Update them there\. Until then bookmarks are kept in this browser only\./), "a bookmark made: said at once that it's kept in this browser only", await K.said());
  await sleep(1200);
  ok(!kept(H1).length && !kept(H2).length, "…and so it is: neither host has it", [kept(H1), kept(H2)]);
  await K.press("#new"); await K.item("New project…");
  ok(await seen(`/can't keep projects\\. Update them there\\. Until then projects are kept in this browser only\\./.test(${DLG}?.querySelector(".prj-kept:not([hidden])")?.innerText ?? "")`), "New project says it before it's made", await P.ev(`${DLG}?.innerText`));
  await K.shot("older-project"); await shut();

  // ---- a chat there: before the question
  asked.length = 0;
  await hush(); await menu(sums, "Clear context…");
  ok(await said(/^lite runs an older host program, which can't clear a chat's context\. Update it there\. Nothing was cleared\.$/) && await P.ev(`!document.querySelector(".cl-clear-go")`), "Clear context…: said before the question, which isn't asked", await K.said());
  await menu(sums, "Export…");
  ok(await seen(`/lite runs an older host program, which can't export a chat\\. Update it there\\./.test(${DLG}?.innerText ?? "")`) && await P.ev(`![...${DLG}.querySelectorAll("button, input")].some((b) => b.type === "radio" || b.textContent === "Export")`), "Export…: said before there's anything to choose", await P.ev(`${DLG}?.innerText`));
  await K.shot("older-export"); await shut();
  ok(asked.length === 2 && asked.every(([, p]) => js(p) === "{}"), "…each found out by asking with nothing", asked);

  // ---- one of them updated: told apart by name
  old.delete(h2); await K.open(); await marksPage();
  ok(await where(/^Your bookmarks, with their first lines, and your history are also kept on big-server, where your agents can search them\. lite runs an older host program, which can't keep them\. Update it there\.$/), "one updated: which keeps them, and which doesn't", await P.ev(WHERE));
  ok(await until(() => kept(H2).includes("mark"), 15_000) && !kept(H1).length, "…and what was made before is given to the one that keeps it", [kept(H1), kept(H2)]);
  await go(relay); await hush(); await P.ev(`(document.querySelector(${js(T)}).click(), true)`);
  ok(await said(/lite runs an older host program, which can't keep bookmarks\. Update it there\. Until then bookmarks are kept on big-server, and in this browser\./), "a bookmark made then: where it's kept", await K.said());
  await hush(); await menu(relay, "Clear context…");
  ok(await seen(`!!document.querySelector(".cl-clear-go")`), "a chat on the one that can: Clear context… asks as ever"); await P.ev(`(document.querySelector(".cl-foot button").click(), true)`);
  await menu(relay, "Export…");
  ok(await seen(`[...(${DLG}?.querySelectorAll("button") ?? [])].some((b) => b.textContent === "Export")`), "…and Export… too"); await shut();

  // ---- both as new as the page: as ever
  old.clear(); await K.open(); await marksPage();
  ok(await where(/^Your bookmarks, with their first lines, and your history are also kept on the computers you connected, where your agents can search them\.$/), "both updated: as ever, and nothing of updates", await P.ev(WHERE));
  await go(sums); await hush(); await P.ev(`(document.querySelector("#log .user > .mark-msg").click(), true)`);
  ok(await until(() => kept(H1).filter((k) => k === "mark").length >= 3, 15_000) && !/older/.test(await K.said()), "a bookmark: kept there, and nothing said", [kept(H1), await K.said()]);
  await K.press("#new"); await K.item("New project…"); await sleep(600);
  ok(await P.ev(`!!${DLG}.querySelector(".prj-kept[hidden]")`), "New project: no such line"); await shut();
  const askedOnes = (H) => [...H.global.all()].some((r) => js(r.rec.data).includes("asks"));
  ok(!askedOnes(H1) && !askedOnes(H2), "what the hosts were asked with is on neither");
  ok(recordOk({ v: 2 }).why === "not a record this version reads", "a host's words to what it doesn't know are the ones the page looks for");
  ok(!P.errors?.length, "no error in the page", P.errors);
});
