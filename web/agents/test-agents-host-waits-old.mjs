// ci: web-hosts.1 order=71 runner=bun chrome
// Messages that wait in a chat for their host (page/host-agents.ts `queue`, hostlink/host-chats.ts wait), some of them over
// a day old so that they ask, in headless Chromium against an assembled host that is stopped and started again: a new
// message goes at once and takes none's place; Don't send lets those behind go; and at every step, over reloads and in two
// tabs, each message is in one place: in the list of those that wait, in the box, or at the host.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-waits-old.mjs
import "../own-home.mjs";
import { hostPage } from "./host-page-kit.mjs";
import { VerbTable } from "../../host/src/verbs.ts";

/** while there is one, no message comes further than the host's door */
let door = null;
const register = VerbTable.prototype.register;
VerbTable.prototype.register = function (v) { return register.call(this, v.name !== "chat.send" ? v : { ...v, handler: async (p, c) => { await door; return v.handler(p, c); } }); };

await hostPage("agents-host-waits-old", { ms: 5 }, async (K) => {
  const { ok, ev, seen, until, sleep } = K, js = JSON.stringify, DAY2 = 2 * 86_400_000;
  const NAME = "lab box", OFF = `!document.querySelector("#threads .thost .conn.on")`, ON = `!!document.querySelector("#threads .thost .conn.on")`;
  let H = K.host(NAME), n = 0;
  const away = async () => { H.stop(); await until(OFF); await sleep(1500); }, back = async () => { H = K.host(NAME); await until(ON, 30000); await sleep(800); };
  const reload = async () => { await K.go(await ev(`location.href.replace(/([?&])speed=\\d+/, "$1speed=" + ${200 + ++n})`)); await sleep(500); };
  const fresh = async () => { await ev(`(document.querySelector('#threads .thost[data-key^="host:"] .tnew-host').click(), true)`); await until(`document.querySelector("#threads .thread.on")?.dataset.thread.startsWith("host-")`); };
  const say = async (t) => { const was = await ev(`document.querySelectorAll("#log .user").length`); await K.say(t); await seen(`document.querySelectorAll("#log .user").length > ${was}`, 8000); };
  const LIST = `[...document.querySelectorAll("#log .user")].filter((u) => [...u.querySelectorAll(".att-actions button")].some((b) => b.textContent === "Don't send")).map((u) => [u.querySelector(".bubble").innerText.trim(), [...u.querySelectorAll(".att-actions button")].map((b) => b.textContent).join("/")])`;
  const BOX = `(() => { const e = document.querySelector("#editor"), t = e.querySelector("textarea"); return [e.innerText, t?.value ?? ""].join("\\n"); })()`;
  const press = (t, words, on = ev) => on(`([...[...document.querySelectorAll("#log .user")].find((u) => u.querySelector(".bubble").innerText.trim() === ${js(t)}).querySelectorAll(".att-actions button")].find((b) => b.textContent === ${js(words)}).click(), true)`);
  /** what the person said that the host has, in all its chats, in order */
  const there = () => H.chats.list().flatMap((c) => K.said(H, c.id));
  /** where each is: "list", "box", "host"; all of them, if it's in more than one, or twice */
  const where = async (all, on = ev) => { const l = (await on(LIST)).map((x) => x[0]), b = await on(BOX), h = there(); return all.map((t) => [...l.filter((x) => x === t).map(() => "list"), ...(b.includes(t) ? ["box"] : []), ...h.filter((x) => x === t).map(() => "host")].join("+") || "nowhere"); };
  /** each is where it should be, now and after a reload; `want`: "a:list b:host" */
  const at = async (id, want, msg) => {
    const all = want.split(" ").map((x) => x.split(":")), names = all.map((x) => x[0]), is = async () => js(await where(names)) === js(all.map((x) => x[1]));
    const settle = async () => { for (const t0 = Date.now(); Date.now() - t0 < 12000; await sleep(100)) if (await is()) break; await sleep(700); return is(); };
    const a = await settle(), w1 = await where(names); await reload(); const b = await settle();
    return ok(id, a && b, `${msg}; also after a reload`, [w1, await where(names), await ev(LIST), there()]);
  };
  /** the ones named were written two days ago (the page writes its records as it goes: from another page of the site; this tab's own copy gone, as in a browser opened again) */
  const age = async (...names) => {
    const url = await ev(`location.href`);
    await K.send("Page.navigate", { url: `${K.origin}/favicon.ico` }); await sleep(500);
    await ev(`(() => { sessionStorage.clear(); const old = ${js(names)}, k = "sb-host-new-v1", s = "sb-host-sent-v1", read = (x) => JSON.parse(localStorage.getItem(x) ?? "[]");
      localStorage.setItem(k, JSON.stringify(read(k).map((x) => ({ ...x, queue: x.queue?.map((q) => (old.includes(q.text) ? { ...q, at: q.at - ${DAY2} } : q)) }))));
      localStorage.setItem(s, JSON.stringify(read(s).map((x) => (old.includes(x.text) && x.held ? { ...x, held: x.held - ${DAY2}, doubt: x.held - ${DAY2} } : x)))); return true; })()`);
    await K.go(url); await until(`${LIST}.length >= ${names.length}`);
  };
  const buttons = async () => js(Object.fromEntries(await ev(LIST)));
  const BOTH = "Send/Don't send";
  await K.pair(H);

  // ---- a new chat: an old one, and one sent now
  await away(); await fresh(); await say("a-old"); await at("WO-one", "a-old:list", "one waits in a new chat");
  await age("a-old"); await back();
  await at("WO-one-asks", "a-old:list", "it's over a day old, and the host is back: it waits on"); await seen(`${LIST}[0]?.[1] === ${js(BOTH)}`);
  ok("WO-one-buttons", (await buttons()) === js({ "a-old": BOTH }), "…with Send and Don't send", await buttons());
  const c0 = H.chats.list().length; await say("b-new");
  await at("WO-now", "a-old:list b-new:host", "another sent now: it goes at once, and the old one waits on");
  ok("WO-now-chat", H.chats.list().length === c0 + 1 && (await buttons()) === js({ "a-old": BOTH }) && js(await ev(`[...document.querySelectorAll("#log .user .bubble")].map((x) => x.innerText.trim())`)) === js(["b-new", "a-old"]), "…the chat is made, with the old one last in it, and its two buttons", [await buttons(), await ev(`document.querySelector("#log").innerText`)]);
  await press("a-old", "Send");
  await at("WO-now-send", "a-old:host b-new:host", "…Send on it: it goes too");
  ok("WO-now-order", there().join() === "b-new,a-old", "…after the other", there());

  // ---- Don't send lets those behind it go
  await away(); await fresh(); await say("c-old"); await say("d-behind"); await age("c-old"); await back();
  await at("WO-behind", "c-old:list d-behind:list", "an old one with a newer one behind it: both ask");
  await press("c-old", "Don't send");
  await at("WO-dont", "c-old:box d-behind:host", "Don't send on the old one: it's in the box, and the one behind it goes at once");

  // ---- three old ones, the one between sent first, then a new one
  await fresh(); await away(); await say("e-1"); await say("f-2"); await say("g-3"); await at("WO-three", "e-1:list f-2:list g-3:list", "three wait");
  await age("e-1", "f-2", "g-3"); await back();
  await at("WO-three-ask", "e-1:list f-2:list g-3:list", "three old ones: none goes by itself");
  await press("f-2", "Send");
  await at("WO-three-mid", "e-1:list f-2:host g-3:list", "Send on the second: that one goes, the others wait on");
  await say("h-new");
  await at("WO-three-new", "e-1:list f-2:host g-3:list h-new:host", "a new one written: it goes at once");
  await press("g-3", "Don't send");
  await at("WO-three-dont", "e-1:list f-2:host g-3:box h-new:host", "Don't send on the last: in the box");

  // ---- two tabs
  await fresh(); await away(); await say("i-old"); await say("j-old"); await age("i-old", "j-old"); await back();
  await say("k-new"); await seen(`/stub reply to: k-new/.test(document.querySelector("#log").innerText)`);
  const id = await ev(`document.querySelector("#threads .thread.on").dataset.thread`), T = await K.tab();
  await T.go(`${K.origin}/agents/?speed=900&chat=${id}`); await T.seen(`${LIST}.length === 2`, 15000);
  const names = ["i-old", "j-old", "k-new"];
  ok("WO-tabs", js(await where(names, T.ev)) === js(["list", "list", "host"]) && js(await where(names)) === js(["list", "list", "host"]), "a second tab shows the same two that wait", [await where(names, T.ev), await where(names)]);
  await T.seen(`${LIST}[0]?.[1] === ${js(BOTH)}`); await press("i-old", "Send", T.ev);
  // (a tab in the background is drawn when it's looked at)
  await T.seen(`${LIST}.length === 1`); await sleep(1000);
  const inT = await where(names, T.ev);
  await K.send("Page.bringToFront"); await seen(`${LIST}.length === 1`);
  ok("WO-tabs-send", js(inT) === js(["host", "list", "host"]) && js(await where(names)) === js(["host", "list", "host"]), "sent in one: it's at the host once, and waits in neither", [inT, await where(names)]);
  await press("j-old", "Don't send"); await seen(`${LIST}.length === 0`); await sleep(1000);
  const inK = await where(names); await T.front(); await T.seen(`${LIST}.length === 0`);
  const w = [inK, (await T.ev(LIST)).length, there().filter((x) => x === "j-old").length];
  ok("WO-tabs-dont", js(w) === js([["host", "box", "host"], 0, 0]), "Don't send in the other: in the box there, and it waits in neither", w);
  await K.send("Page.bringToFront"); await T.close();

  // ---- a chat that was there before
  await K.chat(H); await away(); await say("l-old"); await age("l-old"); await back(); await say("m-new");
  await at("WO-there", "l-old:list m-new:host", "in a chat that is there: a new one goes at once, the old one waits on");
  await press("l-old", "Don't send");
  await at("WO-there-dont", "l-old:box m-new:host", "…Don't send: in the box");

  // ---- the browser dies with a message on its way (its host half a second off, each way)
  const die = async (id, t, ready, msg) => {
    await until(ready); const kept = await ev(`Object.keys(localStorage).filter((k) => localStorage.getItem(k).includes(${js(t)}))`), url = await ev(`location.href`);
    void K.send("Page.crash"); await sleep(800); K.far.ms = 5; await K.go(url); await until(ON, 30000);
    ok(`${id}-kept`, kept.length > 0, `${msg}: it's in the browser's storage on its way`, kept);
    await at(id, `${t}:host`, "…the browser died then: it's at the host, once");
  };
  const slow = () => { K.far.ms = 550; }, NEW = `JSON.parse(localStorage.getItem("sb-host-new-v1") ?? "[]")`, shown = (t) => `document.querySelector("#log").innerText.includes(${js(t)})`;
  // (held at the host's door till the page is back: then it comes twice, with one id)
  await K.chat(H); let open; door = new Promise((r) => (open = r)); await K.say("n-there");
  setTimeout(() => { door = null; open(); }, 4000); await die("WO-dies-there", "n-there", shown("n-there"), "sent in a chat that is there");
  await fresh(); slow(); await K.say("o-making"); await die("WO-dies-making", "o-making", shown("o-making"), "a new chat's first message, the chat being made");
  // (at the host's door too: it answers sooner than the storage is looked at)
  await fresh(); slow(); door = new Promise((r) => (open = r)); await K.say("p-sent"); await until(shown("p-sent"));
  setTimeout(() => { door = null; open(); }, 4000); await die("WO-dies-sent", "p-sent", `!${NEW}.some((x) => x.queue?.length)`, "…the chat made, the message sent");
  await fresh(); await away(); await say("q-waited"); slow(); H = K.host(NAME); await until(`!${NEW}.some((x) => x.queue?.length)`, 30000);
  await die("WO-dies-waited", "q-waited", `true`, "one that waited, sent as its host came back");
});
