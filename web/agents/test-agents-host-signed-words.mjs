// ci: web-hosts.1 order=70 runner=bun chrome
// What the person sends from the page to a chat on their host is signed in their browser, with what the page had of the
// agent's words as they pressed Send (workspace/hostlink/press.ts, signed-words.ts), in headless Chromium against an
// assembled host, which checks it and says so (its find_message). Nothing waits for it, and what goes again keeps it.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-signed-words.mjs
import "../own-home.mjs";
import { messageLink } from "../workspace/message-link.ts";
import { hostPage } from "./host-page-kit.mjs";

await hostPage("agents-host-signed-words", { ms: 60, site: "sagebrush.test" }, async (K) => {
  const { ok, ev, seen, until, sleep } = K;
  const H = K.host("lab box");
  await K.pair(H);
  const id = await K.chat(H);
  const msgs = (c = id) => H.chats.get(c).after(0, 1e9).filter((e) => e.method === "chat.message" && e.params.author === "person").map((e) => e.params);
  const find = async (text, c = id, ms = 15000) => { let m; for (const t = Date.now(); !(m = msgs(c).findLast((x) => x.text === text)) && Date.now() - t < ms; ) await sleep(50); return m; };
  const idle = async (c = id) => { await sleep(100); for (let i = 0; i < 400 && H.chats.isRunning(c); i++) await sleep(50); await sleep(400); };
  const show = async (m, c = id) => (await H.tools.call(c, "find_message", { link: messageLink(c, m.id) })).text;
  const row = async (name, text, want, c = id) => { const m = await find(text, c), s = m && await show(m, c); return ok(name, !!m?.stamp?.sig && /Signed by that browser, checked by Sagebrush on this computer/.test(s) && want(m.stamp, s), text, { stamp: m?.stamp, s }) && m; };

  // (the browser's key is said to its host as the shared notes' copy opens, a second after the page)
  await sleep(4000);
  await K.say("the first"); await row("SW-none", "the first", (s) => s.answered.is === "none" && s.answered.writing === false && s.pressed <= s.signed);
  await idle(); await K.say("the second"); await row("SW-after", "the second", (s, t) => s.answered.is === "after" && /> stub reply to: the first/.test(t) && !/didn't have/.test(t));
  await idle(); await K.say("slow third"); await find("slow third"); await sleep(500);
  await K.say("while it runs"); await row("SW-running", "while it runs", (s, t) => s.answered.is === "after" && s.answered.writing === true && /> stub reply to: the second/.test(t));
  await idle(); await idle();

  // ---- the page goes with one on its way: it's kept with its signature, and that's the one it comes with
  {
    const press = K.say("on its way"); await seen(`document.querySelector("#log").innerText.includes("on its way")`, 3000); await ev(`dispatchEvent(new PageTransitionEvent("pagehide")), true`); await press;
    const kept = await ev(`JSON.parse(localStorage.getItem("sb-host-sent-v1") ?? "[]").find((x) => x.text === "on its way") ?? null`);
    await K.go(`${K.origin}/agents/?speed=99&chat=${id}`);
    const m = await row("SW-kept", "on its way", () => true);
    ok("SW-same", !kept || kept.signed?.sig === m?.stamp?.sig, "kept as the page went with the signature that its host has", { kept, m }); console.log("     kept:", !!kept);
    await idle();
  }
  // ---- an answer to a question
  {
    await H.tools.call(id, "ask_person", { questions: [{ question: "Which colour?", options: ["Red", "Blue"] }] });
    await until(`!!document.querySelector("#threads .asks-row")`, 10000); await K.press(`document.querySelector("#threads .asks-row")`);
    await until(`!!document.querySelector("#ask-drawer .ask .ask-opts button, #ask-drawer .ask .ask-opts input, #ask-drawer .ask .ask-opts label")`, 8000); await sleep(1500);
    await ev(`(document.querySelector("#ask-drawer .ask .ask-opts :is(button, input, label)").click(), true)`); await sleep(200);
    await ev(`([...document.querySelectorAll("#ask-drawer .ask button")].find((b) => /^(Send|Answer)/.test(b.textContent.trim()))?.click(), true)`);
    await row("SW-answer", "Red", (s, t) => s.answered.is === "question" && /> Which colour\?/.test(t)); await idle();
  }
  // ---- a new chat's first message: signed once the chat is made
  {
    await sleep(3500); const had = new Set(H.chats.list().map((c) => c.id));
    await K.press(`document.querySelector('#threads .thost[data-key^="host:"] .tnew-host')`); await sleep(800); await K.say("in a new chat");
    let c; for (let i = 0; i < 200 && !(c = H.chats.list().map((x) => x.id).find((x) => !had.has(x))); i++) await sleep(50);
    if (ok("SW-new-made", !!c, "a new chat is made")) await row("SW-new", "in a new chat", (s) => s.answered.is === "not loaded" || s.answered.is === "none", c);
  }
  // ---- one that waited for its host: signed as it was pressed, with what the page had then
  {
    await K.go(`${K.origin}/agents/?speed=98&chat=${id}`); await until(`!!document.querySelector("#threads .thost .conn.on")`); await sleep(3500);
    await K.say("before the break"); await find("before the break"); await idle();
    K.far.hold(true); K.far.cut(); await seen(`!document.querySelector("#threads .thost .conn.on")`, 8000);
    H.chats.send(id, { id: "meanwhile", text: "said meanwhile" }); await idle();
    await K.say("it waits for its host"); K.far.hold(false);
    await row("SW-waited", "it waits for its host", (s, t) => s.answered.is === "after" && s.pressed < s.signed && /> stub reply to: before the break/.test(t) && /came before this one did, which that page didn't have/.test(t)); await idle();
  }
  // ---- …and a new chat's first message that did: there was nothing in it
  {
    const had = new Set(H.chats.list().map((c) => c.id)); K.far.hold(true); K.far.cut(); await seen(`!document.querySelector("#threads .thost .conn.on")`, 8000);
    await K.press(`document.querySelector('#threads .thost[data-key^="host:"] .tnew-host')`); await sleep(300); await K.say("a new chat that waits"); K.far.hold(false);
    let c; for (let i = 0; i < 300 && !(c = H.chats.list().map((x) => x.id).find((x) => !had.has(x))); i++) await sleep(50);
    if (ok("SW-new-waited-made", !!c, "a new chat is made once its host is back")) { await row("SW-new-waited", "a new chat that waits", (s, t) => s.answered.is === "none" && !/hadn't loaded/.test(t), c); await idle(c); }
    await K.go(`${K.origin}/agents/?speed=97&chat=${id}`); await until(`!!document.querySelector("#threads .thost .conn.on")`); await sleep(3500);
  }
  // ---- the page's own words aren't the person's: "Go on" isn't signed
  {
    await K.say("do:step,odd"); await find("do:step,odd"); await idle();
    const go = `document.querySelector("#log [data-go-on]")`;
    if (ok("SW-go-offered", await seen(`!!${go}`, 5000), "a turn that failed: Go on is offered", await ev(`[...document.querySelectorAll("#log .turn:last-child button")].map((b) => b.textContent)`))) {
      // (only a real press counts there)
      const [x, y] = await ev(`(() => { ${go}.scrollIntoView({ block: "center" }); const r = ${go}.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await K.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      let m; for (let i = 0; i < 200 && !(m = msgs().find((x) => /^Go on\./.test(x.text))); i++) await sleep(50); await idle(); ok("SW-go", !!m && m.stamp === undefined, "…and goes unsigned", [m, await ev(`document.querySelector("#log .turn:last-child")?.innerText.slice(-200)`)]);
    }
  }
  // ---- Retry says the person's own message again, signed; one of a chat that came from someone else's file isn't theirs to sign
  for (const [who, theirs] of [["own", false], ["other", true]]) {
    const c = H.chats.create("claude", `Retry ${who}`).id, log = H.chats.get(c), text = `do:filter ${who} words`, was = log.append;
    if (theirs) log.append = function (m, e, ...r) { return was.call(this, m, m === "chat.message" ? { ...e, theirs: true } : e, ...r); };
    H.chats.send(c, { id: `retry-${who}`, text }); await idle(c); delete log.append;
    await K.go(`${K.origin}/agents/?speed=${theirs ? 95 : 96}&chat=${c}`); await until(`!!document.querySelector("#threads .thost .conn.on")`); await sleep(3500);
    const retry = `document.querySelector("#log button[data-retry]")`;
    if (!ok(`SW-retry-${who}-offered`, await seen(`!!${retry}`, 8000), "Retry is offered", [log.after(0, 1e9).map((e) => [e.method, e.params]).slice(-6), await ev(`document.querySelector("#log").innerText.slice(-400)`)])) continue;
    const [x, y] = await ev(`(() => { ${retry}.scrollIntoView({ block: "center" }); const r = ${retry}.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await K.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    let m; for (let i = 0; i < 200 && (m = msgs(c)).length < 2; i++) await sleep(50);
    ok(`SW-retry-${who}`, m.length === 2 && !!m[0].theirs === theirs && m[1].text === text && !!m[1].stamp?.sig === !theirs, theirs ? "someone else's words said again go unsigned" : "the person's own are signed again", m); await idle(c);
  }
  // ---- a host that hasn't been told this browser's key gets a message without a signature, not one it can only call wrong
  {
    const S = H.transport.sessions, set = S.setSigner; let asked = 0;
    const back = async (n) => { await K.go(`${K.origin}/agents/?speed=${n}&chat=${id}`); await until(`!!document.querySelector("#threads .thost .conn.on")`); await sleep(4000); };
    S.setSigner = () => { asked++; throw new Error("not now"); };
    await ev(`new Promise((ok, no) => { const o = indexedDB.open("sagebrush-host-device-v1"); o.onerror = no; o.onsuccess = () => { const t = o.result.transaction("keys", "readwrite"); t.objectStore("keys").delete("p256-sign"); t.oncomplete = () => { o.result.close(); ok(true); }; t.onerror = no; }; })`);
    await back(94); await K.say("its key isn't known there"); const m = await find("its key isn't known there");
    ok("SW-unknown", asked > 0 && !!m && m.stamp === undefined, "a new key its host hasn't got: the message goes without a signature", { asked, m }); await idle();
    delete S.setSigner; if (S.setSigner !== set) S.setSigner = set;
    await back(93); await K.say("and now it is"); await row("SW-known", "and now it is", () => true); await idle();
  }
  // ---- no message waits for its signature for long, nor is lost for one
  for (const [how, f] of [["never comes", "new Promise(() => {})"], ["fails", 'Promise.reject(new Error("no"))']]) {
    await ev(`(SubtleCrypto.prototype.sign = () => ${f}, true)`); const t = Date.now(); await K.say(`a signature that ${how}`);
    const m = await find(`a signature that ${how}`); ok(`SW-${how.split(" ")[0]}`, !!m && m.stamp === undefined && Date.now() - t < 5000, `a signature that ${how}: the message goes without`, { m, ms: Date.now() - t }); await idle();
  }
});
