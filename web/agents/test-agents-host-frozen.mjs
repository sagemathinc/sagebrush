// ci: web-artifacts-files.1 order=20 runner=bun chrome
// A connection to a host that freezes with a message in it (a laptop asleep, a network gone), in the real page
// (page/host-agents.ts, host-live.ts; host-frozen-kit.mjs). The message stays in its chat, in doubt, with Take back; it's
// never said not to be sent; the page finds the connection dead, opens another, and the message runs once, also over a
// reload and in its order; an answer to the agent's question is given once; and a host from before all this is sent
// nothing again by itself, and says it can't take a message back.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-frozen.mjs
import "../own-home.mjs";
import { Beats } from "../../host/src/beat.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { frozenHost } from "./host-frozen-kit.mjs";

await frozenHost(async ({ ok, sleep, origin, H, held, thaw, send, ev, until, seen, go, text, log, click, enter, box, say, turns, inBox, said, row, press, inDoubt, once, A, watch, count, settled, connected }, line) => {
  // ---- one line frozen, the network itself is there: found out, opened anew, and the message runs once
  line.frozen = true;
  await say("into the ice");
  ok("HZ-doubt", await seen(inDoubt("into the ice"), 20000), "a message without an answer: in its chat, said to be in doubt, with Take back", await ev(`${row("into the ice")}?.innerText`));
  ok("HZ-box", !/into the ice/.test(await ev(inBox)) && !once("into the ice"), "…not in the box, and the host hasn't had it", await ev(inBox));
  ok("HZ-dot", await seen(`!document.querySelector("#threads .thost .conn.on")`, 15000), "…and the computer isn't shown as connected any more");
  await sleep(1500); // (the frozen line's own time for it is over)
  thaw();
  ok("HZ-goes", await seen(`!!${row("into the ice")} && !/No answer/.test(${row("into the ice")}.innerText) && !!document.querySelector("#threads .thost .conn.on")`, 60000) && await seen(turns(2), 15000), "the line is there again: connected by itself, and the message goes", await ev(log));
  await sleep(500);
  ok("HZ-once", once("into the ice") === 1 && (await ev(`[...document.querySelectorAll("#log .user")].filter((x) => x.innerText.includes("into the ice")).length`)) === 1, "…once, there and here", said(A));

  // ---- taken back while nothing is reached, the page loaded again, then the line delivers everything
  line.frozen = true;
  await say("never mind this");
  await seen(inDoubt("never mind this"), 20000);
  await press("never mind this", "Take back");
  ok("HZ-back", await seen(`/never mind this/.test(${inBox}) && !${row("never mind this")}`, 9000), "taken back: its words are in the box again, and it's out of the chat", { box: await ev(inBox), log: await ev(log) });
  ok("HZ-never-not-sent", !(await ev(`window.__said`)).length, "nowhere was it ever said that a message wasn't sent", await ev(`window.__said`));
  await go(`${origin}/agents/?speed=20&chat=${A}`);
  ok("HZ-back-kept", await seen(`/never mind this/.test(${inBox})`, 5000), "…also after the page is loaded again", await ev(inBox));
  const kept = await ev(`localStorage.getItem("sb-host-sent-v1") ?? ""`);
  thaw();
  await until(`!!document.querySelector("#threads .thost .conn.on")`, 60000);
  await sleep(1500);
  ok("HZ-back-never", !once("never mind this") && /never mind this/.test(await ev(inBox)), "connected again, and the frozen line's words delivered: it never runs, and stays the person's", { said: said(A), kept });
  await box(); await enter();
  ok("HZ-back-again", await seen(turns(3), 15000) && once("never mind this") === 1, "…sent now, it runs", said(A));

  // ---- on its way as the page is loaded again
  line.frozen = true;
  await say("over a reload");
  await sleep(400);
  await go(`${origin}/agents/?speed=20&chat=${A}`);
  ok("HZ-reload-doubt", await seen(inDoubt("over a reload"), 8000) && !/over a reload/.test(await ev(inBox)), "on its way as the page is loaded again: in the chat, in doubt", { log: await ev(log), box: await ev(inBox) });
  thaw();
  ok("HZ-reload-once", await seen(turns(4), 60000) && (await sleep(800), once("over a reload") === 1) && (await ev(`[...document.querySelectorAll("#log .user")].filter((x) => x.innerText.includes("over a reload")).length`)) === 1, "…connected again: it ran once, and is there once", said(A));
  // ---- an answer to the agent's question that the host has, its own answer lost
  await watch();
  const asks = `document.querySelector("#ask-drawer .ask")`;
  await H.tools.call(A, "ask_person", { questions: [{ question: "Red or blue?", options: ["Red", "Blue"] }] });
  if (!(await seen(`!!document.querySelector("#host-ask button")`, 10000))) throw new Error(`the question isn't shown: ${await ev(`document.body.innerText`)}`);
  await click("#host-ask button");
  await until(`[...(${asks}?.querySelectorAll(".ask-opt") ?? [])].length === 2`, 8000);
  await ev(`([...${asks}.querySelectorAll(".ask-opt")].find((b) => /Blue/.test(b.innerText)).click(), true)`);
  line.mute = true;
  await ev(`(${asks}.querySelector(".ask-send").click(), true)`);
  ok("HZ-answer-doubt", await seen(`/No answer from lab box yet: it may have arrived/.test(${asks}?.querySelector(".ask-note")?.innerText ?? "")`, 40000) && once("Blue") === 1 && !(await ev(`window.__said`)).length, "an answer the host has, but nothing heard of it: never said to be not sent", { note: await ev(`${asks}?.innerText`), said: said(A), not: await ev(`window.__said`) });
  thaw();
  ok("HZ-answer-once", await seen(`!${asks} || document.querySelector("#ask-drawer").hidden`, 60000) && (await sleep(500), once("Blue") === 1), "…heard again: the question is answered, once", { said: said(A), asks: await ev(`${asks}?.innerText`) });

  // ---- one without an answer and the next on its way, as the page is loaded again
  line.frozen = true;
  await say("step one");
  await until(inDoubt("step one"), 20000);
  await say("step two");
  await sleep(300);
  // (the page may have found the line dead by now: then it's in the box, not on its way)
  const went = await ev(`!!${row("step two")}`);
  held.splice(0); // (that line never delivers anything: the second would still be in time)
  await go(`${origin}/agents/?speed=20&chat=${A}`);
  thaw(); await connected();
  { const t0 = Date.now(); while (!(once("step one") && (!went || once("step two"))) && Date.now() - t0 < 20000) await sleep(100); }
  await settled();
  ok("HZ-order", went ? said(A).slice(-2).join() === "step one,step two" : said(A).at(-1) === "step one" && /step two/.test(await ev(inBox)), `one unanswered and the next ${went ? "on its way" : "in the box"} as the page is loaded again: ${went ? "both go, in the order they were sent" : "the first goes, the next stays there"}`, { went, said: said(A), box: await ev(inBox) });
  if (!went) { const n = count(); await box(); await enter(); await until(turns(n + 1), 15000); }
  // ---- a host from before calls had a time and could be taken back
  {
    const now = Beats.prototype.now, late = Beats.prototype.late, call = VerbTable.prototype.call;
    Beats.prototype.now = () => undefined; Beats.prototype.late = () => false;
    // (its list of chats comes a while after what's in them: the chat has been drawn by then)
    let slow = false;
    VerbTable.prototype.call = async function (name, ...a) { if (slow && name === "chat.list") await sleep(700); return call.call(this, name === "chat.cancel" ? "chat.no-such" : name, ...a); };
    await ev(`(window.__told = [], new MutationObserver(() => { for (const m of document.body.innerText.matchAll(/[^\\n]*(older host program|already started on)[^\\n]*/g)) if (!window.__told.includes(m[0])) window.__told.push(m[0]); }).observe(document.body, { childList: true, subtree: true, characterData: true }), true)`);
    line.frozen = true;
    await say("to an older one");
    await until(inDoubt("to an older one"), 20000);
    await until(`!document.querySelector("#threads .thost .conn.on")`, 15000);
    held.splice(0); // (that line never delivers anything)
    slow = true; thaw(); await connected(); await sleep(2500); slow = false;
    ok("HZ-old-stays", !once("to an older one") && await ev(inDoubt("to an older one")), "an older host, connected again: nothing is sent again by itself, and the message stays in doubt", { said: said(A), row: await ev(`${row("to an older one")}?.innerText`) });
    ok("HZ-old-send", await ev(`[...${row("to an older one")}.querySelectorAll("button")].some((b) => b.textContent === "Send again")`), "…with Send again beside it, though the list of chats came last", await ev(`${row("to an older one")}?.innerText`));
    // (its answer doesn't come: a second press would do nothing meanwhile)
    const offered = `[...(${row("to an older one")}?.querySelectorAll(".att-actions button") ?? [])].map((b) => b.textContent).join()`;
    line.frozen = true;
    const key = async () => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: " ", code: "Space", windowsVirtualKeyCode: 32, ...(type === "keyDown" ? { text: " " } : {}) }); };
    await ev(`([...${row("to an older one")}.querySelectorAll("button")][0].focus(), true)`);
    await key();
    ok("HZ-again-going", await seen(`${offered} === "Sending again…,Take back"`, 3000), "…pressed: it says that it's being sent again", await ev(`${row("to an older one")}?.innerText`));
    const at = await ev(`document.activeElement?.textContent`);
    await key(); await sleep(300);
    ok("HZ-again-twice", at === "Sending again…" && await ev(inDoubt("to an older one")) && !/to an older one/.test(await ev(inBox)), "…and a second press of the key doesn't take it back", { at, box: await ev(inBox) });
    await until(`!document.querySelector("#threads .thost .conn.on")`, 20000);
    held.splice(0);
    await until(`${offered} === "Take back"`, 30000);
    const gone = await ev(`document.activeElement?.className`);
    await key(); await sleep(300);
    ok("HZ-again-away", gone === "att-actions" && await ev(inDoubt("to an older one")) && !/to an older one/.test(await ev(inBox)), "…its computer away, and Send again with it: the focus waits on that message, and the key takes nothing back", { gone, box: await ev(inBox) });
    thaw(); await connected();
    ok("HZ-again-offered", await seen(`${offered} === "Send again,Take back"`, 20000) && !once("to an older one"), "…that try got no answer either: Send again is offered again", { row: await ev(`${row("to an older one")}?.innerText`), said: said(A) });
    ok("HZ-again-focus", await seen(`document.activeElement?.textContent === "Send again"`, 3000), "…and has the focus", await ev(`document.activeElement?.outerHTML.slice(0, 200)`));
    await key();
    const t0 = Date.now(); while (!once("to an older one") && Date.now() - t0 < 10000) await sleep(100);
    await settled();
    ok("HZ-old-again", once("to an older one") === 1 && !(await ev(inDoubt("to an older one"))), "…it goes when the person says so, once", said(A));
    // (a finger, or the focus, on Take back as Send again comes beside it, on a computer's screen and a phone's)
    for (const [how, width, height] of [["finger", 1600, 900], ["finger", 390, 844], ["key", 1600, 900]]) {
      const words = `held ${how} ${width}`, back = `[...(${row(words)}?.querySelectorAll("button") ?? [])].find((b) => b.textContent === "Take back")`;
      const again = `[...(${row(words)}?.querySelectorAll("button") ?? [])].some((b) => b.textContent === "Send again")`;
      await box();
      line.frozen = true;
      await say(words);
      await until(inDoubt(words), 20000);
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
      await until(`!document.querySelector("#threads .thost .conn.on")`, 15000);
      held.splice(0);
      slow = true; thaw(); await until(`(${back}?.scrollIntoView({ block: "center" }), !!document.querySelector("#threads .thost .conn.on"))`, 60000);
      const early = !(await ev(again)), at = await ev(`(() => { const r = ${back}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      if (how === "finger") await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] }); else await ev(`(${back}.focus(), true)`);
      await until(again, 10000); slow = false;
      const on = await ev(`document.activeElement?.textContent`);
      if (how === "finger") await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      else for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: " ", code: "Space", windowsVirtualKeyCode: 32, ...(type === "keyDown" ? { text: " " } : {}) });
      const got = await seen(`${inBox}.includes(${JSON.stringify(words)}) && !${row(words)}`, 8000);
      await sleep(600);
      ok(`HZ-old-held-${how}-${width}`, early && got && !once(words), `${how === "finger" ? "a finger down on" : "the focus on"} Take back as Send again comes beside it, ${width} px wide: it's taken back, and never sent`, { early, on, got, sent: once(words), box: await ev(inBox) });
      await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
      await box();
      await ev(`(document.querySelector("#editor textarea").select(), true)`); await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
      await until(`!${inBox}.includes(${JSON.stringify(words)})`, 5000);
    }
    line.frozen = true;
    await say("back from an older one");
    await until(inDoubt("back from an older one"), 20000);
    await press("back from an older one", "Take back");
    await until(`!document.querySelector("#threads .thost .conn.on")`, 15000);
    held.splice(0);
    thaw(); await connected();
    ok("HZ-old-told", await seen(`window.__told.some((x) => /lab box runs an older host program.*may still run/.test(x))`, 8000) && /back from an older one/.test(await ev(inBox)), "taken back while an older host was away: once it's there, the person is told that it may still run", await ev(`window.__told`));
    // (and it comes)
    const mid = JSON.parse(await ev(`(dispatchEvent(new Event("pagehide")), localStorage.getItem("sb-host-sent-v1") ?? "[]")`)).find((x) => x.text === "back from an older one")?.id;
    H.chats.send(A, { id: mid, text: "back from an older one" });
    ok("HZ-old-ran", await seen(`window.__told.some((x) => /already started on the message you took back/.test(x)) && !!${row("back from an older one")} && !/back from an older one/.test(${inBox})`, 8000), "…and when it does run, they're told that too: it's in the chat, and no longer in the box", { told: await ev(`window.__told`), box: await ev(inBox), mid });
    await settled();
    Object.assign(Beats.prototype, { now, late }); VerbTable.prototype.call = call;
  }
});
