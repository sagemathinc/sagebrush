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

  // ---- one written as waiting by another version of the page
  T.cut(true);
  await T.seen(OFF);
  await P.ev(`(() => { const at = Date.now(), host = JSON.parse(localStorage.getItem("sb-hosts-v1"))[0].id; addEventListener("pagehide", () => localStorage.setItem("sb-host-sent-v1", JSON.stringify([{ host, chat: ${JSON.stringify(id)}, id: "m-waits", text: "water the fig", at, held: at }]))); return true; })()`);
  await T.later(8 * DAY, `?chat=${id}`);
  const waits = await T.seen(`${LOG}.includes("water the fig")`, 8000);
  await back();
  ok(waits && await T.seen(`${BOX}.includes("water the fig") && !${LOG}.includes("water the fig")`) && times(id, "water the fig") === 0, "one that another version of the page wrote as waiting: in its chat, then in its box", { waits, record: await record(), log: await P.ev(LOG) });
  ok(!P.errors.length, "no errors on the page", P.errors);
}).catch((e) => ok(false, "stopped", String(e?.stack ?? e).slice(0, 600)));
done();
