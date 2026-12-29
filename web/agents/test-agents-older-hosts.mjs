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
/** a host asked what it can keep answers once this is over, by id; the rest goes on */
const slow = new Map(); let slowAll = false; // (slowAll: so do the records it's given)
const call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) {
  const is = old.has(whose.get(this));
  if (name === "global.give" && (slowAll || raw?.records?.some((r) => r?.by?.name === "asks"))) await slow.get(whose.get(this));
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

  // ---- one that keeps them, slow to say so: it's never said that they're in this browser only, and the words change as it answers
  const gate = (...ids) => { let open; const p = new Promise((r) => { open = r; }); for (const id of ids) slow.set(id, p); return () => { slow.clear(); open(); }; };
  const KEPT = `(${DLG}?.querySelector(".prj-kept:not([hidden])")?.innerText ?? "")`, NOT_YET = "Whether big-server keeps them isn't known yet.";
  let answer = gate(h2);
  await K.open(); await marksPage();
  const open1 = await where(/^Your bookmarks and your history are kept in this browser\. Whether big-server keeps them isn't known yet\. lite runs an older host program, which can't keep them\. Update it there\.$/), words1 = await P.ev(WHERE);
  await go(sums); await hush(); await P.ev(`(document.querySelector("#log .user > .mark-msg").click(), true)`);
  const toast1 = await said(/can't keep bookmarks\. Update it there\. Until then bookmarks are kept in this browser\. Whether big-server keeps them isn't known yet\./), words2 = await K.said();
  await P.ev(`(document.querySelector("#log .user > .mark-msg").click(), true)`);
  await K.press("#new"); await K.item("New project…");
  const line1 = await seen(`${KEPT}.endsWith("Until then projects are kept in this browser. ${NOT_YET}")`), words3 = await P.ev(KEPT);
  await K.shot("older-waiting");
  answer();
  ok(open1 && toast1 && line1 && ![words1, words2, words3].some((x) => / only\b/.test(x)), "one that hasn't answered yet: it's said so, never that they're in this browser only (Bookmarks, a bookmark made, New project)", [words1, words2, words3]);
  ok(await seen(`${KEPT}.endsWith("Until then projects are kept on big-server, and in this browser.")`), "…and New project's words change as it answers", await P.ev(KEPT));
  await shut(); await marksPage();
  ok(await where(/^Your bookmarks, with their first lines, and your history are also kept on big-server, /), "…and those of Bookmarks", await P.ev(WHERE));

  // ---- New project pressed before they have answered
  const made = (name) => P.ev(`JSON.stringify({ ...localStorage }).includes(${js(name)})`), NO = `(${DLG}?.querySelector(".pj-no")?.innerText ?? "")`;
  const soon = (name) => seen(`JSON.stringify({ ...localStorage }).includes(${js(name)})`, 5000);
  const make = async (name) => { await K.press("#new"); await K.item("New project…"); await seen(`!!${DLG}?.querySelector("input")`); await P.send("Input.insertText", { text: name }); await go2(); }, go2 = () => P.ev(`([...${DLG}.querySelectorAll("button")].find((b) => b.textContent === "Make it").click(), true)`);
  old.add(h2); answer = gate(h2); await K.open(); await go(sums); await sleep(1500);
  await K.press("#new"); await K.item("New project…");
  ok(await seen(`${KEPT}.endsWith("Until then projects are kept in this browser. ${NOT_YET}")`), "a bookmark refused before it has answered: nothing is said to be kept there for that", await P.ev(KEPT));
  await shut(); answer(); answer = gate(h1, h2); await K.open(); await go(sums);
  await make("Early bird"); await sleep(600);
  const waits = [await P.ev(`!!${DLG}`), await P.ev(KEPT), await made("Early bird")];
  answer();
  const told = await seen(`/^Not made yet: .*press Make it again/.test(${NO}) && /can't keep projects\\. .* in this browser only\\./.test(${KEPT})`), not = !(await made("Early bird"));
  await K.shot("older-pressed");
  ok(waits[0] && !waits[1] && !waits[2] && told && not, "Make it before they have answered: it waits, and what they can't keep is said before it's made", [waits, told, not, await P.ev(NO), await P.ev(KEPT)]);
  await go2();
  ok(await seen(`!${DLG}`) && await soon("Early bird"), "…and the next press makes it");
  slowAll = true; answer = gate(h1, h2); await K.open(); await go(sums); await hush();
  await make("Night owl"); const t0 = Date.now(), done = await seen(`!${DLG}`, 8000), took = Date.now() - t0, quiet = await P.ev(`document.querySelector("#toast").hidden || !/older/.test(document.querySelector("#toast").innerText)`);
  answer();
  ok(done && took > 1500 && took < 6000 && quiet && await soon("Night owl") && await said(/run older host programs, which can't keep projects\. Update them there\. Until then projects are kept in this browser only\./), "no answer within three seconds: it's made, and the words come by themselves with the answer", [done, took, quiet, await K.said()]);
  // (the window closed, or another name typed, while it waits)
  answer = gate(h1, h2); await K.open(); await go(sums); await hush();
  await make("Gone wren"); await sleep(600); await P.ev(`([...${DLG}.querySelectorAll("button")].find((b) => b.textContent === "Cancel").click(), true)`);
  await sleep(3200); const cancelled = !(await made("Gone wren"));
  await make("Grey wren"); await sleep(400); await P.send("Input.insertText", { text: " two" });
  const changed = await seen(`/^Not made yet: something here was changed meanwhile/.test(${NO})`, 6000) && !(await made("Grey wren"));
  ok(cancelled && changed, "Cancel while it waits: nothing is made; nor with another name typed meanwhile, till the next press", [cancelled, changed, await P.ev(NO)]);
  await shut(); answer(); await hush();
  // (one is known to be too old, the other hasn't answered)
  answer = gate(h2); await K.open(); await go(sums); await K.press("#new"); await K.item("New project…"); await seen(`${KEPT}.includes("lite runs")`);
  await P.send("Input.insertText", { text: "Mixed finch" }); const part = await P.ev(KEPT); await go2(); await sleep(600); const early = await made("Mixed finch");
  answer();
  ok(part.endsWith(NOT_YET) && !early && await seen(`/^Not made yet: .*press Make it again/.test(${NO}) && ${KEPT}.includes("run older host programs")`) && !(await made("Mixed finch")), "one known to be too old, one still to answer: Make it waits for that one too", [part, early, await P.ev(NO), await P.ev(KEPT)]);
  await shut(); await hush(); old.delete(h2); slowAll = false;

  // ---- two computers of one name
  await P.ev(`(() => { const k = "sb-hosts-v1", l = JSON.parse(localStorage.getItem(k)); l.forEach((r, i) => { r.name = "desk"; r.paired = Date.UTC(2026, 10, 3 + i, 12); }); localStorage.setItem(k, JSON.stringify(l)); return true; })()`);
  await K.open(); await marksPage();
  const at = (id) => P.ev(`(() => { const r = JSON.parse(localStorage.getItem("sb-hosts-v1")).find((x) => x.id === ${js(id)}); return r.name + " (added " + new Date(r.paired).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric" }) + ")"; })()`);
  const [n1, n2] = [await at(h1), await at(h2)];
  ok(n1 !== n2 && await seen(`(${WHERE}).includes(${js(`also kept on ${n2}, `)}) && (${WHERE}).includes(${js(`${n1} runs an older host program`)})`), "two computers of one name: when each was added is beside it", [n1, n2, await P.ev(WHERE)]);
  await P.ev(`(() => { const k = "sb-hosts-v1", l = JSON.parse(localStorage.getItem(k)); for (const r of l) r.name = r.id === ${js(h1)} ? "lite" : "big-server"; localStorage.setItem(k, JSON.stringify(l)); return true; })()`);

  // ---- both as new as the page: as ever
  old.clear(); await K.open(); await marksPage();
  ok(await where(/^Your bookmarks, with their first lines, and your history are also kept on the computers you connected, where your agents can search them\.$/), "both updated: as ever, and nothing of updates", await P.ev(WHERE));
  await go(sums); await hush(); await P.ev(`(document.querySelector("#log .user > .mark-msg").click(), true)`);
  ok(await until(() => kept(H1).filter((k) => k === "mark").length >= 3, 15_000) && !/older/.test(await K.said()), "a bookmark: kept there, and nothing said", [kept(H1), await K.said()]);
  await K.press("#new"); await K.item("New project…"); await sleep(600);
  ok(await P.ev(`!!${DLG}.querySelector(".prj-kept[hidden]")`), "New project: no such line"); await shut();
  const askedOnes = (H) => [...H.global.all()].some((r) => js(r.rec.data).includes("asks"));
  ok(!askedOnes(H1) && !askedOnes(H2), "what the hosts were asked with is on neither");

  // ---- an older one is updated, and slow to answer as it's back
  old.add(h1); old.add(h2); await K.open(); await marksPage();
  const before = await where(/in this browser only\. .* run older host programs/), port = H2.transport.loopbackPort, online = (is) => P.until(`document.querySelector('#threads .thost[data-key="host:${h2}"] .conn')?.classList.contains("on") === ${is}`, 60_000);
  await K.stop(H2); await online(false); const gone = await P.ev(WHERE);
  old.delete(h2); answer = gate(h2);
  const again = K.start("big-server", port);
  try {
    await online(true);
    const waits2 = await where(/^Your bookmarks and your history are kept in this browser\. Whether big-server keeps them isn't known yet\. lite runs/), words = await P.ev(WHERE);
    answer();
    ok(before && / only\b/.test(gone) && waits2 && await where(/also kept on big-server, /), "an older one, updated and back: what it said before isn't said of it, and its answer is", [before, gone, words, await P.ev(WHERE)]);
  } finally { await again.stop(); }

  ok(recordOk({ v: 2 }).why === "not a record this version reads", "a host's words to what it doesn't know are the ones the page looks for");
  ok(!P.errors?.length, "no error in the page", P.errors);
});
