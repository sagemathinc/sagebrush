// ci: web-runner-sync.1 order=56 runner=bun chrome
// Messages for a host that is off: how the record of them (workspace/hostlink/sent-record.ts) is read by a page that is
// loaded eight days later, in headless Chromium against the assembled host, through a line that can be cut, on a held
// clock (host-line.mjs): one that never reached its host, and one that did, though its answer didn't come back.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-sent-record.mjs
import "../own-home.mjs";
import { check } from "../../host/test/kit.mjs";
import { OFF, ON, withHostLine } from "./host-line.mjs";

const { ok, done } = check("agents-host-sent-record");
const DAY = 86_400_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 10_000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(20)) if (f()) return true; return false; };
await withHostLine(async (T) => {
  const { P } = T, LOG = `(document.querySelector("#log")?.innerText ?? "")`, BOX = `((document.querySelector("#editor textarea")?.value ?? "") + (document.querySelector("#editor")?.innerText ?? ""))`;
  const times = (id, text) => (T.H.chats.get(id)?.after(0, 1000, 1e7) ?? []).filter((e) => e.method === "chat.message" && e.params.text === text).length;
  const record = () => P.ev(`JSON.parse(localStorage.getItem("sb-host-sent-v1") ?? "[]").filter((x) => !x.done && !x.taken).map((x) => x.text)`);
  const focus = async () => {
    const [x, y] = await P.ev(`(() => { const r = document.querySelector("#editor .mb-block, #editor textarea").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    await P.until(`!!document.querySelector("#editor textarea")`, 5000);
    await P.ev(`(document.querySelector("#editor textarea").focus(), true)`);
  };
  const enter = async () => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 }); };
  const say = async (text) => { await focus(); await P.send("Input.insertText", { text }); await enter(); };
  const back = async () => { T.cut(false); await T.online(); await T.seen(ON); await T.run(3000); };
  await T.pair();
  const id = T.H.chats.create("claude", "A chat").id;
  T.H.chats.send(id, { id: "m-first", text: "good evening" });
  await T.load(`?chat=${id}`);
  // (its chat read to its end)
  await T.seen(`${ON} && /reply to: good evening/.test(${LOG}) && document.querySelector("#stop").hidden && document.querySelector("#threads .thread.on")?.dataset.thread === ${JSON.stringify(id)}`);
  await T.run(3000);

  // ---- it never reached its host
  T.freeze(true);
  await say("are the lamps lit");
  const shown = await T.seen(`${LOG}.includes("are the lamps lit")`);
  T.cut(true); T.freeze(false);
  await T.later(8 * DAY, `?chat=${id}`);
  const off = await T.seen(OFF), there = await T.seen(`${LOG}.includes("are the lamps lit")`, 8000);
  ok(shown && off && there && times(id, "are the lamps lit") === 0, "sent as the host went off, the page loaded again eight days later: it's in its chat", { shown, off, there, record: await record() });
  await T.later(8 * DAY, `?chat=${id}`);
  ok(await T.seen(`${LOG}.includes("are the lamps lit")`, 8000), "…and eight days after that", await record());
  await back();
  const boxed = await T.seen(`${BOX}.includes("are the lamps lit") && !${LOG}.includes("are the lamps lit")`), told = await P.ev(`/never reached/.test(document.body.innerText)`);
  await sleep(500);
  ok(boxed && told && times(id, "are the lamps lit") === 0, "the host is back: so old, it isn't sent by itself; it's in its chat's box, and the page says that it never got there", { boxed, told, times: times(id, "are the lamps lit") });
  await focus(); await enter();
  await until(() => times(id, "are the lamps lit"));
  await T.seen(`${LOG}.includes("are the lamps lit") && !${BOX}.includes("are the lamps lit")`);
  await T.load(`?chat=${id}`); await T.seen(ON); await sleep(1000);
  ok(times(id, "are the lamps lit") === 1 && !(await record()).length, "sent from there: it arrives once, and nothing of it waits in the record", { times: times(id, "are the lamps lit"), record: await record() });

  // ---- its host has it, and the answer didn't come
  await T.seen(`document.querySelector("#stop").hidden`);
  T.at["chat.send"] = async (raw, real) => { await real(); T.freeze(true); return new Promise(() => {}); };
  await say("and the gate shut");
  await until(() => times(id, "and the gate shut"));
  T.cut(true); T.freeze(false); delete T.at["chat.send"];
  await T.later(8 * DAY, `?chat=${id}`);
  await T.seen(OFF);
  await back();
  await T.seen(`${LOG}.includes("and the gate shut")`); await sleep(1000);
  ok(times(id, "and the gate shut") === 1 && await P.ev(`${LOG}.split("and the gate shut\\n").length <= 3 && !${BOX}.includes("and the gate shut")`) && !(await record()).length, "one its host had all the same: there once, not in the box, and nothing of it waits in the record", { times: times(id, "and the gate shut"), log: await P.ev(LOG), record: await record() });

  // ---- …and another tab has read the reply, and kept the chat, meanwhile
  await T.seen(`document.querySelector("#stop").hidden`);
  // (it was open before that was sent: it knows nothing of one on its way)
  const Q = await T.tab(`?chat=${id}`);
  await Q.until(`${ON} && /reply to: and the gate shut/.test(${LOG})`, 30_000);
  T.at["chat.send"] = async (raw, real) => { await real(); T.freeze(true); return new Promise(() => {}); };
  await say("switch the lights");
  await until(() => times(id, "switch the lights"));
  T.cut(true); T.freeze(false); delete T.at["chat.send"]; T.cut(false);
  await Q.ev(`(window.dispatchEvent(new Event("online")), true)`); await Q.ev(`__run(3000)`);
  await Q.until(`/reply to: switch the lights/.test(${LOG})`, 30_000); await Q.ev(`__run(5000)`); await sleep(500);
  await Q.close();
  T.cut(true);
  await T.later(8 * DAY, `?chat=${id}`);
  await T.seen(OFF); await T.seen(`${LOG}.includes("switch the lights")`, 8000); await sleep(500);
  await back(); await sleep(1500);
  const told2 = (await P.ev(LOG)).split("switch the lights").length - 1;
  ok(times(id, "switch the lights") === 1 && told2 === 2 && !(await P.ev(`${BOX}.includes("switch the lights")`)) && !(await record()).length, "one that another tab has read the reply to: there once, not in the box", { told: told2, box: await P.ev(BOX), log: await P.ev(LOG), record: await record() });

  // ---- one written as waiting by another version of the page
  T.cut(true);
  await T.seen(OFF);
  await P.ev(`(() => { const at = Date.now(), host = JSON.parse(localStorage.getItem("sb-hosts-v1"))[0].id; addEventListener("pagehide", () => localStorage.setItem("sb-host-sent-v1", JSON.stringify([{ host, chat: ${JSON.stringify(id)}, id: "m-waits", text: "water the fig", at, held: at }]))); return true; })()`);
  await T.later(8 * DAY, `?chat=${id}`);
  const waits = await T.seen(`${LOG}.includes("water the fig")`, 8000);
  await back();
  ok(waits && await T.seen(`${BOX}.includes("water the fig") && !${LOG}.includes("water the fig")`) && times(id, "water the fig") === 0, "one that another version of the page wrote as waiting: in its chat, then in its box", { waits, record: await record(), log: await P.ev(LOG) });
  // ---- one that never reached its host, in two tabs that ask it at once: the first one's answer is late
  await P.ev(`(localStorage.removeItem("sb-host-sent-v1"), true)`);
  const id2 = T.H.chats.create("claude", "Another chat").id;
  await T.load(`?chat=${id2}`); await T.seen(`${ON} && document.querySelector("#threads .thread.on")?.dataset.thread === ${JSON.stringify(id2)}`); await T.run(3000);
  T.freeze(true); await say("feed the cat"); await T.seen(`${LOG}.includes("feed the cat")`);
  T.cut(true); T.freeze(false);
  await T.later(8 * DAY, `?chat=${id2}`); await T.seen(OFF); await T.seen(`${LOG}.includes("feed the cat")`, 8000);
  const R = await T.tab(`?chat=${id2}`); await R.until(`${OFF} && ${LOG}.includes("feed the cat")`, 8000);
  let answer, asked = 0; const gate = new Promise((r) => (answer = r));
  T.at["chat.cancel"] = async (raw, real) => { if (!asked++) await gate; return real(); };
  await P.send("Page.bringToFront"); T.cut(false); await T.online(); await T.run(1600); await until(() => asked);
  await R.send("Page.bringToFront"); await R.ev(`(window.dispatchEvent(new Event("online")), true)`); await R.ev(`__run(2200)`); await sleep(900);
  answer(); await sleep(1000);
  await P.send("Page.bringToFront"); await T.run(3000); await R.send("Page.bringToFront"); await R.ev(`__run(3000)`); await sleep(300);
  const at2 = `[${BOX}.includes("feed the cat"), ${LOG}.includes("feed the cat")]`, one = await P.ev(at2), two = await R.ev(at2);
  delete T.at["chat.cancel"];
  ok(asked && +one[0] + +two[0] === 1 && !one[1] && !two[1] && times(id2, "feed the cat") === 0, "one that never got there, in two tabs, the first one's answer late: in one tab's box, once", { asked, one, two });
  await R.close();
  ok(!P.errors.length, "no errors on the page", P.errors);
}).catch((e) => ok(false, "stopped", String(e?.stack ?? e).slice(0, 600)));
done();
