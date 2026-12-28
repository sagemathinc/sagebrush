// ci: web-hosts.1 order=58 runner=bun chrome
// A connection to a host that freezes, and the page is loaded again meanwhile (host-frozen-kit.mjs): a message taken back
// never runs, though the frozen line delivers it, and its words are in the box once, beside another tab's; guidance goes
// into the turn it was for, or is the person's again.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-frozen-back.mjs
import "../own-home.mjs";
import { rmSync, writeFileSync } from "node:fs";
import { frozenHost } from "./host-frozen-kit.mjs";

await frozenHost(async ({ whileFrozen, ok, sleep, origin, H, held, thaw, send, ev, until, seen, go, text, click, enter, box, say, turns, type, inBox, said, row, press, inDoubt, once, A, withdrawn, count, settled, connected, drafts }, line) => {
  // ---- taken back, and the page loaded again before the host could be told
  for (const [ms, lost] of [[200, true], [2500, false]]) {
    const words = `taken back, gone after ${ms}`, before = withdrawn(), n = count(), how = `${ms} ms after, the frozen line ${lost ? "losing" : "delivering"} what it had`;
    line.frozen = true;
    await say(words);
    await whileFrozen(inDoubt(words), 20000, words);
    await press(words, "Take back");
    await sleep(ms);
    if (lost) held.splice(0);
    await go(`${origin}/agents/?speed=20&chat=${A}`);
    const kept = await ev(`localStorage.getItem("sb-host-sent-v1") ?? ""`);
    ok("HZ-gone-box", await seen(`${inBox}.includes(${JSON.stringify(words)}) && !${row(words)}`, 5000), `taken back, and the page loaded again ${how}: its words are in the box, and it's not in the chat`, { box: await ev(inBox), kept });
    thaw(); await connected(); await sleep(1500);
    ok("HZ-gone-never", !once(words) && withdrawn() === before + 1 && (await ev(inBox)).includes(words), "…connected again: the host is told, it never runs, and its words stay", { said: said(A), kept, withdrawn: withdrawn() });
    await box(); await enter();
    ok("HZ-gone-again", await seen(turns(n + 1), 15000) && once(words) === 1, "…sent now, it runs", said(A));
  }
  // ---- taken back into a box whose stored draft is another tab's, and gone on with there: the draft's rules keep all of
  //      it beside that one, so the record of the message keeps no words of its own
  {
    const words = "beside another's words", n = count(), times = () => ev(`${inBox}.split(${JSON.stringify(words)}).length - 1`);
    line.frozen = true;
    await say(words);
    await whileFrozen(inDoubt(words), 20000, words);
    await ev(`(() => { const k = "sagebrush-agents-drafts-v1", d = JSON.parse(localStorage.getItem(k) ?? "{}"); d[${JSON.stringify(A)}] = "typed in another tab"; localStorage.setItem(k, JSON.stringify(d)); return true; })()`);
    await press(words, "Take back");
    await until(`${inBox}.includes(${JSON.stringify(words)})`, 9000);
    // (the caret stays in a paragraph of its own under them)
    await box();
    await ev(`(() => { const t = document.querySelector("#editor textarea"); t.setSelectionRange(t.value.length, t.value.length); return true; })()`);
    await send("Input.insertText", { text: "and more" });
    await sleep(600);
    ok("HZ-beside", (await drafts())[A] === "typed in another tab" && (await ev(`localStorage.getItem("sb-host-early-v1") ?? ""`)).includes(JSON.stringify(`${words}\n\nand more`)), "taken back while another tab has a draft in that chat: that one stays, and these words are kept beside it", { drafts: await drafts(), early: await ev(`localStorage.getItem("sb-host-early-v1")`) });
    held.splice(0);
    await go(`${origin}/agents/?speed=20&chat=${A}`);
    await seen(`${inBox}.includes("typed in another tab") && ${inBox}.includes(${JSON.stringify(`${words}\n\nand more`)})`, 8000);
    thaw(); await connected(); await sleep(1500);
    const now = await ev(inBox);
    ok("HZ-beside-once", (await times()) === 1 && now.includes("typed in another tab") && now.includes(`${words}\n\nand more`) && !once(words), "…and the page loaded again: both are in the box, the message's words once", { box: now, sent: await ev(`localStorage.getItem("sb-host-sent-v1")`) });
    await box(); await enter();
    ok("HZ-beside-again", await seen(turns(n + 1), 15000) && said(A).filter((x) => x.includes(words)).length === 1, "…sent now, it runs once", said(A).slice(-2));
  }
  // ---- guidance for the running turn on its way, as the page is loaded again
  {
    writeFileSync(process.env.STUB_HOLD, "a long one");
    await say("a long one");
    await until(`document.querySelector("#send").textContent === "Steer"`, 10000);
    const n0 = count();
    line.frozen = true;
    await type("go this way"); await click("#send");
    await sleep(400);
    held.splice(0); // (that line never delivers it)
    await go(`${origin}/agents/?speed=20&chat=${A}`);
    thaw(); await connected();
    const t0 = Date.now(); while (!once("go this way") && Date.now() - t0 < 20000) await sleep(100);
    await sleep(500);
    const ev1 = H.chats.get(A).after(0, 1e6), id = ev1.findLast((e) => e.method === "chat.message" && e.params.text === "go this way")?.params.id;
    ok("HZ-steer", ev1.some((e) => e.method === "chat.receipt" && e.params.id === id && e.params.state === "delivered"), "guidance on its way as the page is loaded again: it goes into the turn it was for", ev1.slice(-6));
    rmSync(process.env.STUB_HOLD);
    await settled();
    ok("HZ-steer-one", count() === n0 && once("go this way") === 1, "…and never runs as a turn of its own", { turns: count(), n0, said: said(A) });
  }
  // ---- …and that turn has ended by then, and the next one runs: the words are the person's again
  for (const how of ["the page loaded again", "the page as it was", "sent while nothing is reached"]) {
    const words = `guidance, ${how}`, first = `sales, ${how}`, second = `expenses, ${how}`, n0 = count();
    writeFileSync(process.env.STUB_HOLD, first);
    await say(first);
    await until(`document.querySelector("#send").textContent === "Steer"`, 10000);
    H.chats.send(A, { id: `m-next-${n0}`, text: second });
    await sleep(200);
    const next = async () => { writeFileSync(process.env.STUB_HOLD, second); for (let i = 0; i < 100 && count() < n0 + 2; i++) await sleep(50); };
    line.frozen = true;
    if (how === "sent while nothing is reached") { await whileFrozen(`!document.querySelector("#threads .thost .conn.on")`, 40000); await next(); }
    await type(words); await click("#send");
    // (as it was: until the page has seen that the line is gone)
    if (how === "the page as it was") { await whileFrozen(inDoubt(words), 20000, words); await until(`!document.querySelector("#threads .thost .conn.on")`, 40000); } else await sleep(400);
    held.splice(0); // (that line never delivers it)
    if (how !== "sent while nothing is reached") await next();
    if (how === "the page loaded again") await go(`${origin}/agents/?speed=20&chat=${A}`);
    thaw(); await connected();
    const got = await seen(`${inBox}.includes(${JSON.stringify(words)}) && !${row(words)}`, 20000);
    await sleep(1000);
    ok("HZ-steer-next", got && (await ev(inBox)).includes(words) && !once(words) && count() === n0 + 2, `guidance for a turn that ended, the next one running (${how}): it doesn't go into that one, and is in the box again`, { box: await ev(inBox), said: said(A), turns: [n0, count()] });
    rmSync(process.env.STUB_HOLD);
    await settled();
    ok("HZ-steer-kept", !once(words) && count() === n0 + 2 && (await ev(inBox)).includes(words), "…it stays there, and doesn't run after", { box: await ev(inBox), said: said(A) });
    // (sent now, it's a message like any)
    await box(); await enter(); await until(turns(n0 + 3), 15000);
    ok("HZ-steer-then", once(words) === 1, "…until the person sends it", said(A));
  }
}, { clock: true });
