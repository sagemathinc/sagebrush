// ci: web-hosts.1 order=67 runner=bun chrome
// A message written to a host that is offline (page/host-agents.ts waitFor), in headless Chromium against an assembled
// host that is stopped and started again: it's in its chat at once, saying that it goes when the host is back, with Don't
// send; it's still there after a reload; the host back, it goes once, in order, whatever somebody else sent meanwhile;
// Don't send puts its words in the box; the same for a new chat's first message; the same for one sent while the host is
// being tried again; one over a day old asks before it goes.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-waits.mjs
//   SHOTS=<a folder that is there>: pictures
import "../own-home.mjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { hostPage } from "./host-page-kit.mjs";
import { VerbTable } from "../../host/src/verbs.ts";

// (a host that takes a message in only once it's let go on)
let door = null;
const register = VerbTable.prototype.register;
VerbTable.prototype.register = function (v) { return register.call(this, v.name !== "chat.send" ? v : { ...v, handler: async (p, c) => { if (door) { door.came++; await door.open; } return v.handler(p, c); } }); };

await hostPage("agents-host-waits", { ms: 5 }, async (K) => {
  const { ok, ev, seen, until, sleep } = K, js = JSON.stringify;
  const shot = async (n) => { if (process.env.SHOTS) { await sleep(250); writeFileSync(join(process.env.SHOTS, `${n}.png`), Buffer.from((await K.send("Page.captureScreenshot", { format: "png" })).data, "base64")); } };
  let H = K.host("lab box"), n = 0;
  const NAME = "lab box", OFF = `!document.querySelector("#threads .thost .conn.on")`, ON = `!!document.querySelector("#threads .thost .conn.on")`;
  const away = async () => { H.stop(); await until(OFF); await sleep(1500); }; // (known to be offline: it was tried again)
  const back = async () => { H = K.host(NAME); };
  /** the messages of the person's in the chat: their words, and what is said under each */
  const mine = () => ev(`[...document.querySelectorAll("#log .user")].map((u) => [u.querySelector(".bubble").innerText.trim(), u.querySelector(".tag")?.innerText.trim() ?? "", [...u.querySelectorAll(".att-actions button")].map((b) => b.textContent).join("/")])`);
  const box = () => ev(`(document.querySelector("#editor textarea")?.value.trim() || document.querySelector("#editor").innerText.trim())`);
  const press = (words) => ev(`([...document.querySelectorAll("#log .user .att-actions button")].find((b) => b.textContent === ${js(words)}).click(), true)`);
  const again = async () => { const at = await ev(`location.href.replace(/([?&])speed=\\d+/, "$1speed=" + ${200 + ++n})`); await K.go(at); };
  const WAITS = "Not sent yet: it goes when lab box is back.";
  await K.pair(H);

  // ---- a chat that is there
  const a = await K.chat(H);
  await away();
  await K.say("first words");
  ok("HW-waits", await seen(`/Not sent yet: it goes when lab box is back\\./.test(document.querySelector("#log").innerText)`, 5000) && js(await mine()) === js([["first words", WAITS, "Don't send"]]) && (await box()) === "", "a message to a host that is offline is in the chat, says so, and the box is empty", [await mine(), await box()]);
  ok("HW-no-notice", await ev(`document.querySelector("#toast")?.hidden !== false || !/Not connected|offline/.test(document.querySelector("#toast").innerText)`), "…and nothing passing says that it isn't connected", await ev(`document.querySelector("#toast")?.innerText`));
  await K.say("second words");
  await until(`document.querySelectorAll("#log .user").length === 2`);
  await shot("waits");
  await again();
  await until(`document.querySelectorAll("#log .user").length === 2`);
  ok("HW-reload", js(await mine()) === js([["first words", WAITS, "Don't send"], ["second words", WAITS, "Don't send"]]), "both are there after a reload, in order", await mine());
  await back();
  H.chats.send(a, { id: "other-1", text: "from elsewhere" });
  await until(ON, 30000);
  await seen(`!/Not sent yet/.test(document.querySelector("#log").innerText) && !!document.querySelector("#log .user")`, 15000);
  await sleep(3000);
  const said = K.said(H, a), all = said.join("\n");
  ok("HW-goes", all.indexOf("first words") >= 0 && all.indexOf("first words") < all.indexOf("second words") && all.split("first words").length === 2 && all.split("second words").length === 2 && all.includes("from elsewhere"), "the host back: each went once, in order, though somebody else had sent something", said);
  const now = await mine();
  ok("HW-gone", now.filter((x) => x[0] === "first words").length === 1 && now.filter((x) => x[0] === "second words").length === 1 && now.every((x) => !/Not sent/.test(x[1]) && !x[2]), "…and in the chat each is there once, waiting no more", now);

  // ---- Don't send
  await away();
  await K.say("changed my mind");
  await until(`/Not sent yet/.test(document.querySelector("#log").innerText)`);
  await press("Don't send");
  ok("HW-dont", await seen(`!/changed my mind/.test(document.querySelector("#log").innerText)`, 5000) && (await box()) === "changed my mind", "Don't send: it's in the box again, and not in the chat", [await mine(), await box()]);
  await back(); await until(ON, 30000); await sleep(2000);
  ok("HW-dont-kept", !K.said(H, a).join("\n").includes("changed my mind") && (await box()) === "changed my mind", "…the host back: it isn't sent", [K.said(H, a), await box()]);

  // ---- a new chat's first message
  const chats = H.chats.list().length;
  await away();
  await ev(`(document.querySelector('#threads .thost[data-key^="host:"] .tnew-host').click(), true)`);
  await until(`document.querySelector("#threads .thread.on")?.dataset.thread.startsWith("host-")`);
  await K.say("begin with this");
  ok("HW-new", await seen(`/Not sent yet: it goes when lab box is back\\./.test(document.querySelector("#log").innerText)`, 5000) && js(await mine()) === js([["begin with this", WAITS, "Don't send"]]), "a new chat's first message waits the same way", await mine());
  await again();
  ok("HW-new-reload", await seen(`/Not sent yet/.test(document.querySelector("#log").innerText)`, 5000), "…also after a reload", await mine());
  await back(); await until(ON, 30000);
  ok("HW-new-goes", await seen(`/stub reply to: begin with this/.test(document.querySelector("#log").innerText)`, 15000) && H.chats.list().length === chats + 1, "…the host back: the chat is made there, once, and answered", [await mine(), H.chats.list().map((c) => c.title)]);
  const b = await ev(`document.querySelector("#threads .thread.on").dataset.thread`);

  // ---- several to a new chat: each is kept, and goes in its order
  const newChat = async () => { await ev(`(document.querySelector('#threads .thost[data-key^="host:"] .tnew-host').click(), true)`); await until(`document.querySelector("#threads .thread.on")?.dataset.thread.startsWith("host-")`); };
  /** all of the box, whichever of its paragraphs is being written in */
  const boxed = () => ev(`(() => { const e = document.querySelector("#editor"), t = e.querySelector("textarea"); return (e.innerText + (t ? "\\n" + t.value : "")).split("\\n").map((x) => x.trim()).filter((x, i, l) => x && l.indexOf(x) === i).sort().join(); })()`);
  const texts = async () => (await mine()).map((x) => x[0]).join(), wait3 = (want) => seen(`[...document.querySelectorAll("#log .user .bubble")].map((x) => x.innerText.trim()).join() === ${js(want)}`, 8000);
  await away(); await newChat();
  for (const [i, t] of ["one", "two", "three", "four"].entries()) { await K.say(t); await until(`document.querySelectorAll("#log .user").length === ${i + 1}`); }
  ok("HW-new-all", js(await mine()) === js(["one", "two", "three", "four"].map((t) => [t, WAITS, "Don't send"])) && (await box()) === "", "more written to a new chat whose first message waits: each waits too, in order", await mine());
  await again();
  ok("HW-new-all-reload", await wait3("one,two,three,four"), "…all of them after a reload", await mine());
  const dont = (t) => ev(`([...document.querySelectorAll("#log .user")].find((u) => u.querySelector(".bubble").innerText.trim() === ${js(t)}).querySelector(".att-actions button").click(), true)`);
  await dont("one"); await wait3("two,three,four"); await dont("three");
  ok("HW-new-all-dont", await wait3("two,four") && (await boxed()) === "one,three", "Don't send on the first and on one between: those are in the box, the others wait", [await mine(), await boxed()]);
  await again(); await wait3("two,four"); await sleep(500);
  ok("HW-new-all-box", (await boxed()) === "one,three", "…also after a reload", [await boxed(), await ev(`JSON.stringify(Object.entries(localStorage).filter(([k, v]) => /three/.test(v)))`)]);
  const had = new Set(H.chats.list().map((c) => c.id));
  await back(); await until(ON, 30000);
  await seen(`/stub reply to: four/.test(document.querySelector("#log").innerText)`, 20000);
  const made = H.chats.list().filter((c) => !had.has(c.id));
  ok("HW-new-all-go", made.length === 1 && K.said(H, made[0].id).join() === "two,four" && (await texts()) === "two,four" && (await boxed()) === "one,three", "…the host back: one chat is made, and each goes once, in order", [made.length, made[0] && K.said(H, made[0].id), await mine(), await boxed()]);

  // ---- the host back, and the first on its way without an answer yet: the one after it still waits, and can be taken back
  for (const where of ["new", "there"]) {
    await away(); if (where === "new") await newChat(); else { await ev(`(document.querySelector('#threads .thread[data-thread="${b}"]').click(), true)`); await until(`document.querySelector("#threads .thread.on")?.dataset.thread === "${b}"`); }
    const one = `${where}: goes first`, two = `${where}: comes behind`, old = new Set(H.chats.list().map((c) => c.id));
    await K.say(one); await until(`/goes first/.test(document.querySelector("#log").innerText)`); await K.say(two); await until(`/comes behind/.test(document.querySelector("#log").innerText)`);
    let go; door = { came: 0, open: new Promise((r) => (go = r)) };
    await back(); await until(ON, 30000); for (let i = 0; i < 300 && !door.came; i++) await sleep(50);
    await sleep(1500);
    const then = (await mine()).slice(-2);
    ok(`HW-behind-${where}`, door.came === 1 && js(then.map((x) => x[0])) === js([one, two]) && !/Not sent yet/.test(then[0][1]) && js(then[1].slice(1)) === js([WAITS, "Don't send"]), "the first on its way: the one behind it waits, and says so", then);
    if (then[1][2]) await dont(two); await sleep(300); go(); door = null; await sleep(2500);
    const l = where === "new" ? H.chats.list().filter((c) => !old.has(c.id)) : [{ id: b }], had = l.flatMap((c) => K.said(H, c.id));
    ok(`HW-behind-${where}-dont`, l.length === 1 && had.filter((x) => x === one).length === 1 && !had.includes(two) && (await box()) === two, "…taken back then: in the box, and never sent", [had.slice(-3), await box()]);
    await until(`!!document.querySelector("#editor textarea")`).catch(() => {}); for (let i = 0; i < 20 && (await box()); i++) { await ev(`(document.querySelector("#editor textarea")?.focus(), document.querySelector("#editor textarea")?.select(), true)`); for (const type of ["keyDown", "keyUp"]) await K.send("Input.dispatchKeyEvent", { type, key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 }); await sleep(100); }
  }

  // ---- sent while the host is being tried again (a chat of its shown does that), which then fails
  await away(); K.far.ms = 550;
  const tried = () => ev(`/^Connecting to lab box/.test(document.querySelector("#toast")?.innerText ?? "")`);
  const there = `(document.querySelector('#threads .thread[data-thread="${b}"]').click(), true)`, isOn = `document.querySelector("#threads .thread.on")?.dataset.thread === "${b}"`;
  // (another first, so that showing this one asks for its host)
  await newChat(); await ev(there); await until(isOn);
  await ev(`(document.querySelector('#threads .thost[data-key^="host:"] .tnew-host').click(), true)`); await until(`!(${isOn})`);
  await K.say("while it is tried");
  const t1 = await tried(), shown1 = await seen(`document.querySelectorAll("#log .user").length === 1`, 15000);
  ok("HW-tried-new", t1 && shown1 && js(await mine()) === js([["while it is tried", WAITS, "Don't send"]]) && (await box()) === "", "a new chat's first message sent while the host is tried in vain is in the chat, and waits", [t1, await mine(), await box(), await ev(`document.querySelector("#log").innerText`)]);
  await sleep(3000); await ev(there); await until(isOn);
  await K.say("and in this one");
  const t2 = await tried(), shown2 = await seen(`/Not sent yet/.test([...document.querySelectorAll("#log .user")].at(-1)?.innerText ?? "")`, 15000);
  ok("HW-tried-old", t2 && shown2 && js((await mine()).at(-1)) === js(["and in this one", WAITS, "Don't send"]) && (await box()) === "", "…and so in a chat that is there", [t2, await mine(), await box()]);
  K.far.ms = 5; await back(); await until(ON, 30000);
  ok("HW-tried-go", await (async () => { for (let i = 0; i < 150; i++) { if (K.said(H, b).includes("and in this one") && H.chats.list().some((c) => K.said(H, c.id).join() === "while it is tried")) return true; await sleep(100); } return false; })(), "…the host back: both go", H.chats.list().map((c) => K.said(H, c.id)));

  // ---- a new chat that waited for longer than new chats are kept
  await away(); await newChat();
  await K.say("very old"); await until(`document.querySelectorAll("#log .user").length === 1`);
  await K.say("old too"); await until(`document.querySelectorAll("#log .user").length === 2`);
  const old = 30 * 86400000;
  await K.send("Page.navigate", { url: `${K.origin}/favicon.ico` }); await sleep(500);
  // (this tab's own copy gone too, as in a browser opened again)
  await ev(`(sessionStorage.clear(), localStorage.setItem("sb-host-new-v1", JSON.stringify(JSON.parse(localStorage.getItem("sb-host-new-v1")).map((x) => ({ ...x, at: x.at - ${old}, typed: (x.typed ?? x.at) - ${old}, queue: x.queue?.map((y) => ({ ...y, at: y.at - ${old} })) })))), true)`);
  await K.go(`${K.origin}/agents/?ui=next&home&speed=${300 + ++n}`);
  const list = `[...document.querySelectorAll('#threads .thread[data-thread^="host-"]')].find((x) => /very old/.test(x.innerText))`;
  const kept = await seen(`!!${list}`, 15000);
  if (kept) await ev(`(${list}.click(), true)`);
  ok("HW-new-old", kept && await wait3("very old,old too"), "a new chat whose messages have waited for 30 days is still there, with them", await ev(`[document.querySelector("#threads").innerText, localStorage.getItem("sb-host-new-v1")]`));
  const before = new Set(H.chats.list().map((c) => c.id));
  await back(); await until(ON, 30000); await sleep(1500);
  const send = (t) => ev(`([...[...document.querySelectorAll("#log .user")].find((u) => u.querySelector(".bubble").innerText.trim() === ${js(t)}).querySelectorAll(".att-actions button")].find((b) => b.textContent === "Send").click(), true)`);
  const asked2 = await seen(`document.querySelectorAll("#log .user").length === 2 && [...document.querySelectorAll("#log .user")].every((u) => /more than a day ago/.test(u.innerText) && [...u.querySelectorAll(".att-actions button")].some((b) => b.textContent === "Send"))`, 8000);
  ok("HW-new-old-asks", asked2 && H.chats.list().every((c) => before.has(c.id)), "…each asks before it goes", await mine());
  if (asked2) await send("very old");
  await seen(`/stub reply to: very old/.test(document.querySelector("#log").innerText)`, 15000);
  const m2 = H.chats.list().find((c) => !before.has(c.id));
  ok("HW-new-old-one", !!m2 && K.said(H, m2.id).join() === "very old" && /more than a day ago/.test((await mine()).find((x) => x[0] === "old too")?.[1] ?? ""), "…Send on one sends that one, and the other asks still", [m2 && K.said(H, m2.id), await mine()]);
  if (m2) await send("old too");
  await sleep(2500);
  ok("HW-new-old-two", !!m2 && K.said(H, m2.id).join() === "very old,old too", "…until it's sent too, once", m2 && K.said(H, m2.id));
  await ev(`(document.querySelector('#threads .thread[data-thread="${b}"]').click(), true)`); await sleep(500);

  // ---- one that waited for more than a day
  await away();
  await K.say("from long ago");
  await until(`/Not sent yet/.test(document.querySelector("#log").innerText)`);
  // (the page writes its record as it goes: changed from another page of the site)
  const url = await ev(`location.href`);
  await K.send("Page.navigate", { url: `${K.origin}/favicon.ico` }); await sleep(500);
  await ev(`(localStorage.setItem("sb-host-sent-v1", JSON.stringify(JSON.parse(localStorage.getItem("sb-host-sent-v1")).map((x) => (x.held ? { ...x, held: x.held - 90000000, doubt: x.held - 90000000 } : x)))), true)`);
  await K.go(url);
  await back(); await until(ON, 30000);
  const asks = await seen(`/you wrote this more than a day ago/.test(document.querySelector("#log").innerText) && [...document.querySelectorAll("#log .user .att-actions button")].some((x) => x.textContent === "Send")`, 10000);
  await sleep(1500);
  ok("HW-day", asks && !K.said(H, b).join("\n").includes("from long ago"), "one over a day old isn't sent by itself: it says so, with Send and Don't send", [await mine(), K.said(H, b)]);
  await shot("asks");
  if (asks) await press("Send");
  await sleep(2500);
  ok("HW-day-send", K.said(H, b).join("\n").split("from long ago").length === 2, "…Send: it goes, once", K.said(H, b));
});
