// ci: web-hosts.1 order=96 runner=bun chrome
// Messages that wait in a new chat for a host that is off, as another version of this page leaves them in the record of new
// chats (`queue`, `back`, `to`: page/host-agents.ts restore, goWaiting), in headless Chromium against an assembled host that
// is stopped and started: they're shown in their order, sent once each when the host is there, and never lost from the
// record, nor is what this page doesn't know in it.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-new-waits.mjs
import "../own-home.mjs";
import { hostPage } from "./host-page-kit.mjs";
import { VerbTable } from "../../host/src/verbs.ts";

/** what a host does with a message that is sent to it, by its words; and before it makes a chat or gives what is in one, by the verb */
let door = async () => {}, before = async () => {};
const register = VerbTable.prototype.register;
VerbTable.prototype.register = function (v) {
  if (v.name === "chat.send") return register.call(this, { ...v, handler: async (p, c) => { await door(p.m.text); return v.handler(p, c); } });
  return register.call(this, !["chat.create", "chat.events"].includes(v.name) ? v : { ...v, handler: async (p, c) => { await before(v.name, p); return v.handler(p, c); } });
};

await hostPage("agents-host-new-waits", { ms: 5 }, async (K) => {
  const { ok, ev, seen, until, sleep } = K, js = JSON.stringify, NEW = "sb-host-new-v1", SENT = "sb-host-sent-v1", DAY = 86_400_000;
  const OFF = `!document.querySelector("#threads .thost .conn.on")`, ON = `!!document.querySelector("#threads .thost .conn.on")`;
  let H = K.host("lab box"), n = 0;
  await K.pair(H);
  const host = H.transport.keys.id;
  const away = async () => { H.stop(); await until(OFF); }, back = async () => { H = K.host("lab box"); await until(ON, 30000); };
  const url = () => `${K.origin}/agents/?speed=${200 + ++n}`;
  /** Another page of the site, so that no page of ours writes meanwhile: `f` there; then the page opened, as in a new tab. */
  const with_ = async (f) => { await K.send("Page.navigate", { url: `${K.origin}/favicon.ico` }); await sleep(400); await ev(`(sessionStorage.clear(), ${f}, true)`); await K.go(url()); };
  const row = (id, o) => ({ id, host, key: id, choice: { agent: "claude", mode: "default", temperature: 0.4 }, artifacts: [], page: "gone", at: Date.now() - 60_000, typed: Date.now() - 60_000, ...o });
  const put = (rows, drafts = {}) => with_(`(localStorage.removeItem("${SENT}"), localStorage.setItem("sagebrush-agents-drafts-v1", ${js(js(drafts))}), localStorage.setItem("${NEW}", ${js(js(rows))}))`);
  const kept = (id) => ev(`JSON.parse(localStorage.getItem("${NEW}") ?? "[]").find((x) => x.id === ${js(id)}) ?? null`);
  const pick = async (id) => { await until(`!!document.querySelector('#threads .thread[data-thread="${id}"]')`); await ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').click(), true)`); await until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(id)}`); await sleep(100); };
  const LIST = `[...document.querySelectorAll("#log .user")].map((u) => [u.querySelector(".bubble").innerText.trim(), u.querySelector(".tag")?.innerText ?? "", [...u.querySelectorAll(".att-actions button")].map((b) => b.textContent).join("/")])`;
  const BOX = `(() => { const e = document.querySelector("#editor"), t = e.querySelector("textarea"); return [e.innerText, t?.value ?? ""].join("\\n"); })()`;
  const press = (t, words) => ev(`([...[...document.querySelectorAll("#log .user")].find((u) => u.querySelector(".bubble").innerText.trim() === ${js(t)}).querySelectorAll(".att-actions button")].find((b) => b.textContent === ${js(words)}).click(), true)`);
  const there = () => H.chats.list().flatMap((c) => K.said(H, c.id));
  const arrive = async (last, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (there().includes(last)) break; await sleep(800); return there(); };
  const id = (x) => `host-${Date.now().toString(36)}-${x}`, wait = (x, text, at = Date.now() - 50_000) => ({ id: `m-${x}`, text, at });
  const WAITS = "Not sent yet: it waits for lab box";

  // ---- as a page that went leaves them, with the host off
  await away();
  const a = id("first"), q = [wait("a1", "alpha one"), wait("a2", "alpha two"), wait("a3", "alpha three")];
  await put([row(a, { queue: q, back: ["words that came back"], sent: { id: "m-old", of: 0 }, later: { x: 1 } })]);
  await pick(a);
  const l = await ev(LIST);
  ok("NW-shown", js(l) === js(q.map((x) => [x.text, WAITS, "Don't send"])), "three that wait are in their chat, in their order, each with Don't send", l);
  ok("NW-back", (await ev(BOX)).includes("words that came back"), "…and the words that came back are in the box", await ev(BOX));
  await K.go(url()); await pick(a);
  const k = await kept(a);
  ok("NW-record", js(k?.queue) === js(q) && js(k?.back) === js(["words that came back"]) && js(k?.later) === js({ x: 1 }) && k?.choice?.temperature === 0.4 && js(await ev(LIST)) === js(l), "opened and loaded again: the record has them all still, and what this page doesn't know", k);

  // ---- the host is there
  const n0 = there().length;
  await back();
  const got = (await arrive("alpha three")).slice(n0);
  ok("NW-sent", js(got) === js(q.map((x) => x.text)) && H.chats.list().length === 1, "the host is there: one chat, and each is sent once, in order", [got, H.chats.list().length]);
  const c1 = H.chats.list()[0].id;
  await seen(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(c1)}`);
  ok("NW-sent-box", (await ev(BOX)).includes("words that came back") && !(await ev(LIST)).some((x) => x[1] === WAITS), "…the words in the box stay there", [await ev(BOX), await ev(LIST)]);
  await K.go(url()); await sleep(1500);
  ok("NW-once", js(there().slice(n0)) === js(q.map((x) => x.text)) && !(await kept(a)), "loaded again: none a second time", there());

  // ---- Don't send; and one that has waited for days
  await away();
  const b = id("second");
  await put([row(b, { queue: [wait("b1", "beta one"), wait("b2", "beta two")] })]); await pick(b);
  await press("beta one", "Don't send"); await seen(`${LIST}.length === 1`);
  const kb = await kept(b);
  ok("NW-dont", /beta one/.test(await ev(BOX)) && js(kb?.queue?.map((x) => x.text)) === js(["beta two"]) && js(kb?.back) === js(["beta one"]), "Don't send: its words are in the box, and the other waits on", [await ev(BOX), kb]);
  await back(); await arrive("beta two");
  ok("NW-dont-sent", there().filter((x) => x === "beta two").length === 1 && !there().includes("beta one"), "…and only that one is sent", there());
  // (pressed while the chat is being made for the first of them, or opened)
  for (const verb of ["chat.create", "chat.events"]) {
    await away();
    const m = id(verb.slice(5)), [one, two, three] = ["one", "two", "three"].map((x) => `${verb.slice(5)} ${x}`);
    const were = new Set(H.chats.list().map((x) => x.id));
    let go; before = (v, p) => (v === verb && !go && !were.has(p.conversation) ? new Promise((r) => (go = r)) : undefined);
    await put([row(m, { queue: [wait(`${m}1`, one), wait(`${m}2`, two), wait(`${m}3`, three)] })]); await pick(m);
    await back(); for (const t = Date.now(); !go && Date.now() - t < 15000; ) await sleep(50);
    const at = await ev(LIST);
    await press(two, "Don't send"); await sleep(300);
    const box = await ev(BOX), km = await kept(m);
    ok(`NW-making-${verb.slice(5)}`, js(at.map((x) => x[2])) === js(["", "Don't send", "Don't send"]) && box.includes(two) && js((await ev(LIST)).map((x) => x[0])) === js([one, three]) && js(km?.queue?.map((x) => x.text)) === js([one, three]) && km.back?.includes(two), `Don't send as the host is asked for ${verb}: its words are in the box, and in the record`, [at, box, km]);
    before = async () => {}; go?.(); await arrive(three);
    ok(`NW-made-${verb.slice(5)}`, there().filter((x) => x === one || x === three).join() === [one, three].join() && !there().includes(two) && (await ev(BOX)).includes(two), "…it isn't sent, the others are, once each in order, and its words stay in the box", [there(), await ev(BOX)]);
  }
  const c = id("third");
  await put([row(c, { queue: [wait("c1", "gamma old", Date.now() - 2 * DAY)] })]); await pick(c); await sleep(1500);
  ok("NW-old", js(await ev(LIST)) === js([["gamma old", WAITS, "Send/Don't send"]]) && !there().includes("gamma old"), "one that waited for two days asks first", await ev(LIST));
  await press("gamma old", "Send"); await arrive("gamma old");
  ok("NW-old-sent", there().filter((x) => x === "gamma old").length === 1, "…Send: it goes, once", there());

  const g = id("again");
  await put([row(g, { queue: [wait("g1", "eta old", Date.now() - 2 * DAY)] })]); await pick(g); await sleep(500);
  await K.say("eta new"); await arrive("eta new"); await sleep(1500);
  ok("NW-old-new", there().filter((x) => x === "eta new").length === 1 && !there().includes("eta old") && (await ev(BOX)).includes("eta old"), "another written while an old one asks: it goes at once, and the old one is in the box", [there(), await ev(BOX)]);

  // ---- made since: the messages are for a chat that is there
  const chat = H.chats.create("claude", "Made").id, d = id("fourth");
  await put([{ id: d, host, to: chat, page: "gone", at: Date.now() - 60_000, typed: Date.now() - 60_000, queue: [{ ...wait("d1", "delta one"), went: 1 }, { ...wait("d2", "delta two"), taken: 1 }] }]);
  await pick(chat); await sleep(2500);
  const all = `${await ev(BOX)}\n${js(await ev(LIST))}\n${K.said(H, chat).join("\n")}`;
  ok("NW-to", ["delta one", "delta two"].every((x) => all.split(x).length === 2 + (x === "delta one" && all.split(js(x)).length === 2 && K.said(H, chat).includes(x) ? 1 : 0)), "messages kept for a chat that is made already are in it, or in its box, once each", all);

  // ---- the browser dies between two of them
  await away();
  const e = id("fifth");
  let shut; door = (t) => (t === "eps two" ? new Promise((r) => (shut = r)) : undefined);
  await put([row(e, { queue: [wait("e1", "eps one"), wait("e2", "eps two"), wait("e3", "eps three")] })]);
  await back(); await arrive("eps one"); for (const t = Date.now(); !shut && Date.now() - t < 15000; ) await sleep(50);
  const disk = await ev(`[localStorage.getItem("${NEW}"), localStorage.getItem("${SENT}")].join()`);
  ok("NW-dies", ["eps two", "eps three"].every((x) => disk.includes(x)), "those not at the host yet are in the browser's record all the while", disk);
  // (as a browser that dies leaves it: what the page would write as it goes isn't there)
  const was = await ev(`JSON.stringify({ ...localStorage })`);
  await K.send("Page.navigate", { url: `${K.origin}/favicon.ico` }); await sleep(400);
  door = async () => {}; H.stop(); shut();
  await ev(`(sessionStorage.clear(), localStorage.clear(), Object.entries(JSON.parse(${js(was)})).forEach(([k, v]) => localStorage.setItem(k, v)), true)`);
  await K.go(url()); await back();
  const ce = H.chats.list().find((x) => K.said(H, x.id).includes("eps one")).id; await pick(ce); await sleep(4000);
  const where = async (t) => [K.said(H, ce).filter((x) => x === t).length, (await ev(BOX)).includes(t) ? 1 : 0, (await ev(LIST)).filter((x) => x[0] === t).length];
  const w = [await where("eps one"), await where("eps two"), await where("eps three")];
  ok("NW-died", H.chats.list().filter((x) => K.said(H, x.id).includes("eps one")).length === 1 && w.every(([h, b, l]) => (h === 1 && b === 0 && l === 1) || (h === 0 && b + l === 1)), "opened again: each is there once, at the host or here", w);

  // ---- a full record: messages that wait go before anything else
  await away();
  const f = id("sixth"), big = "zeta ".repeat(3000).trim();
  await put([row(f, { typed: 1, queue: [wait("f1", big), wait("f2", "zeta end")] }), ...Array.from({ length: 60 }, (_, i) => row(id(`x${i}`), { title: "t".repeat(6000) }))], Object.fromEntries(Array.from({ length: 60 }, (_, i) => [id(`x${i}`), "w"])));
  await pick(f); await sleep(500); await K.go(url());
  const kf = await kept(f);
  ok("NW-full", js(kf?.queue?.map((x) => x.text.length)) === js([big.length, 8]), "with more new chats than there is room for, theirs is whole", kf && { ...kf, queue: kf.queue?.length });
});
