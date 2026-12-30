// ci: web-hosts.1 order=72 runner=bun chrome
// What the person chose stays in front on a phone (page/home.ts), in headless Chrome: a file opened while a new chat on a
// host is being made, a file's address whose chat is listed late, words typed before the page's script has come, a message
// gone to and the phone turned, and a file in full screen left by Back.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-phone-chosen.mjs
//   SHOTS=<a folder that is there>: pictures;  ONLY=<words of a part>: that part alone
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { VerbTable } from "../../host/src/verbs.ts";
import { rig, sleep } from "./projects-kit.mjs";

await rig("agents-phone-chosen", async (K) => {
  const { ok, P, B, H1, origin, home, seen } = K, js = JSON.stringify;
  const at = Date.now() - 600_000, note = (id, title) => ({ id, kind: "markdown", title, body: `# ${title}`, turn_id: "b1", created_at: at, updated_at: at });
  const user = (id, text) => ({ kind: "user", id, text, mode: "sent", time: at }), turn = (id, text, artifacts = []) => ({ kind: "turn", turn_id: id, state: "completed", outcome: "completed", parts: [{ kind: "text", text, ended: true }, ...artifacts.map((a) => ({ kind: "artifact", id: a.id }))], tools: {}, attention: {}, files: [], started: at, ended: at + 50 });
  const chat = (id, title, artifacts, entries) => ({ id, title, named: true, applied_seq: 0, artifacts, entries });
  const n1 = [note("n1", "One")], l1 = [note("l1", "Beside a long chat")];
  const CHATS = [chat("mine", "With a file", n1, [user("mine-u", "begin"), turn("b1", "Written.", n1)]), chat("plain", "With none", [], [user("plain-u", "begin"), turn("b2", "Said.")]),
    chat("long", "Many questions", l1, Array.from({ length: 21 }, (_, i) => [user(`q${i + 1}`, `Question ${i + 1}?`), turn(i ? `a${i + 1}` : "b1", `Answer ${i + 1}.`, i ? [] : l1)]).flat())];
  await P.send("Page.navigate", { url: `${origin}/agents/no-such-page` });
  await P.until(`location.pathname === "/agents/no-such-page" && document.readyState === "complete"`);
  await P.ev(`(localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), localStorage.setItem("sagebrush-agents-preview-v1", ${js(js({ current: "mine", threads: CHATS }))}), true)`);
  writeFileSync(join(home, "results.txt"), "what came of it\n");
  await K.pair(H1);

  const NOW = `(() => { const b = document.body.classList, q = new URLSearchParams(location.search), file = b.contains("has-artifact") ? document.querySelector("#artifacts .tab-wrap.on .tab")?.dataset.tab ?? "(empty)" : ""; return { chat: b.contains("file-main") ? "home" : document.querySelector("#threads .thread.on")?.dataset.thread ?? "?", file: file.split("/").pop(), says: (q.get("chat") ?? "home") + (q.has("file") ? "+file" : ""), full: b.contains("fullscreen"), steps: history.length }; })()`;
  const now = () => P.ev(NOW), said = async () => js(await now()), click = (sel) => P.ev(`(document.querySelector(${js(sel)}).click(), true)`);
  const is = async (chat, file, ms = 6000) => { await seen(`(() => { const s = ${NOW}; return s.chat === ${js(chat)} && s.file === ${js(file)}; })()`, ms); await sleep(400); const s = await now(); return s.chat === chat && s.file === file; };
  const load = async (q, id) => { await P.navigate(`${origin}/agents/?${q}&n=${Math.random()}`); if (id) { await P.until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(id)}`, 20_000); await sleep(1000); } };
  const card = () => P.ev(`(document.querySelector("#log [data-artifact]").click(), true)`), back = () => P.ev("(history.back(), true)");
  /** a host's verb answered late, as on a slow line */
  const slow = async (verb, ms, f) => {
    const call = VerbTable.prototype.call; let asked = 0;
    VerbTable.prototype.call = async function (method, params, ...rest) { if (method === verb) { asked++; await sleep(ms); } return call.call(this, method, params, ...rest); };
    try { return await f(() => asked); } finally { VerbTable.prototype.call = call; }
  };
  const part = async (words, f) => { if (!process.env.ONLY || words.includes(process.env.ONLY)) { await K.size(390, 844, true); await f(); } };

  await part("made", async () => {
    // (the file list is there, and one was read once)
    await load("chat=plain", "plain");
    const F = `#side-files-body .ft-row[data-path$="/results.txt"]`; await P.until(`!!document.querySelector(${js(F)})`, 20_000);
    for (const typed of [false, true]) await slow("chat.create", 4000, async (asked) => {
      await K.press("#new"); if (await seen(`!!document.querySelector(".new-menu")`, 1500)) await K.item("On lite");
      await seen(`document.querySelector("#threads .thread.on")?.dataset.thread?.startsWith("host-")`);
      const was = (await now()).chat;
      await P.draft("Begin this, please"); await sleep(200); await click("#send");
      for (let i = 0; i < 100 && !asked(); i++) await sleep(50);
      await click(F); const before = await is(was, "results.txt");
      const made = await seen(`(() => { const id = document.querySelector("#threads .thread.on")?.dataset.thread; return !!id && id !== ${js(was)}; })()`, 15_000), id = (await now()).chat;
      if (typed) await sleep(2500); // (its answer comes too)
      const stays = await is(id, "results.txt"), s = await now();
      ok(asked() > 0 && before && made && stays && s.says === `${id}+file`, `PC-made${typed ? "-answered" : ""}: a file opened while a new chat is being made on its host stays in front once it is${typed ? ", and as it answers" : ""}  ${js([before, made, stays])} ${js(s)}`);
      await back();
      ok(await is(id, "") && (await now()).says === id, `PC-made${typed ? "-answered" : ""}-back: …and one Back is that chat  ${await said()}`);
    });
  });

  await part("listed", async () => {
    for (const act of ["", "pressed"]) {
      await load("chat=plain", "plain");
      const file = `late${act}.md`, id = await (async () => { await P.send("Page.navigate", { url: `${origin}/agents/no-such-page` }); await sleep(500); const c = K.chat(H1, `Never listed here ${act}`); H1.chats.send(c, { id: `first-${act}`, text: `tool ${file}` }); for (let i = 0; i < 200 && !(H1.chats.get(c)?.last > 0 && !H1.chats.isRunning(c)); i++) await sleep(50); return c; })();
      await slow("chat.list", 8000, async (asked) => {
        await load(`chat=${id}&file=${encodeURIComponent("host:/" + file)}`);
        for (let i = 0; i < 200 && !asked(); i++) await sleep(50);
        if (act) { await sleep(2500); for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x: 195, y: 420, button: "left", clickCount: 1 }); }
        // (a press in the page: the chat isn't brought any more, it's in the list)
        await seen(act ? `!!document.querySelector(${js(K.row(id))})` : `document.querySelector("#threads .thread.on")?.dataset.thread === ${js(id)}`, 25_000);
        if (act) { await click(K.row(id)); await seen(`!!document.querySelector("#log [data-artifact], #log .sb-chip")`, 10_000); await sleep(1500); }
        const s = await is(id, act ? "" : file, 10_000);
        ok(asked() > 0 && s && (await now()).says === id + (act ? "" : "+file"), `PC-listed${act && "-pressed"}: a file's address in a chat this browser hasn't heard of, its host's list 8 s late: ${act ? "the person has pressed in the page by then, and then the chat's row: the chat is in front" : "the file is in front once the chat is there"}  ${js([asked(), s])} ${await said()}`);
      });
    }
  });

  await part("typed", async () => {
    // (the page's own script held back, as on a slow line; the first box is there before it)
    let held = [], hold = true;
    const on = (m) => { if (m.sessionId !== P.sessionId || m.method !== "Fetch.requestPaused") return; if (hold) held.push(m.params.requestId); else void P.send("Fetch.continueRequest", { requestId: m.params.requestId }); };
    B.handlers.add(on);
    try {
      for (const words of ["", "Hello there"]) {
        await load("chat=mine", "mine"); held = []; hold = true;
        await P.send("Network.enable"); await P.send("Network.setBypassServiceWorker", { bypass: true }); await P.send("Network.setCacheDisabled", { cacheDisabled: true });
        await P.send("Fetch.enable", { patterns: [{ urlPattern: "*/agents/agents*.js*" }] });
        await P.send("Page.navigate", { url: `${origin}/agents/?chat=mine&file=n1&n=${Math.random()}` });
        const box = await seen(`!!document.querySelector("#first-box")`, 10_000);
        await P.ev(`(document.querySelector("#first-box")?.focus(), true)`); if (words) await P.send("Input.insertText", { text: words });
        await sleep(300); hold = false; const n = held.length; for (const requestId of held) await P.send("Fetch.continueRequest", { requestId });
        await P.until(`document.querySelector("#threads .thread.on")?.dataset.thread === "mine"`, 20_000);
        await sleep(3000); const s = await is("mine", words ? "" : "n1"), text = await P.ev(`document.querySelector("#editor .mb")?.innerText.trim() ?? ""`);
        await P.send("Fetch.disable");
        ok(box && n > 0 && s && (!words || text === words), `PC-typed${words ? "" : "-not"}: a file's address${words ? ", a message begun before the page's script came: the chat stays in front, the words in its box" : " on a slow line, nothing typed: the file is in front"}  ${js([box, n, s, text])} ${await said()}`);
      }
    } finally { B.handlers.delete(on); await P.send("Fetch.disable"); await P.ev(`(localStorage.removeItem("sagebrush-agents-drafts-v1"), true)`); }
  });

  await part("turned", async () => {
    const SIGHT = `(() => { const L = document.querySelector("#log").getBoundingClientRect(), n = [...document.querySelectorAll("#log .user")].find((e) => /Question 11\\?/.test(e.innerText)), r = n?.getBoundingClientRect(); return r ? { sight: r.top >= L.top - 1 && r.bottom <= L.bottom + 1, y: [Math.round(r.top), Math.round(r.bottom)], log: [Math.round(L.top), Math.round(L.bottom)] } : { sight: false }; })()`;
    for (const [w, h] of [[430, 932], [412, 915]]) {
      await K.size(w, h, true); await load("chat=long&msg=q11", "long"); await sleep(1500);
      const s0 = await P.ev(SIGHT); await K.size(h, w, true); await sleep(1000); const s1 = await P.ev(SIGHT); await K.shot(`phone-chosen-turned-${w}`);
      await K.size(w, h, true); await sleep(1000); const s2 = await P.ev(SIGHT);
      ok(s0.sight && s1.sight && s2.sight, `PC-turned-${w}: a message gone to in a long chat with a file, the phone turned on its side and back: it stays in sight  ${js([s0, s1, s2])}`);
    }
    // (read on since: where the person is stays theirs)
    await K.size(430, 932, true); await load("chat=long&msg=q11", "long"); await sleep(1500);
    await P.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 200, y: 400, deltaX: 0, deltaY: -4000 }); await sleep(600);
    await K.size(932, 430, true); await sleep(1000); const top = await P.ev(`document.querySelector("#log").scrollTop`);
    ok(top < 100, `PC-turned-read: …the person has moved to the chat's start since: turned, it stays there  ${top}`);
  });

  await part("full", async () => {
    for (const [w, h] of [[430, 932]]) {
      await K.size(w, h, true); await load("chat=plain", "plain"); await click(K.row("mine")); await is("mine", "");
      await card(); const s0 = await is("mine", "n1"); await click("#artifacts #full"); await sleep(300); const f0 = (await now()).full;
      await back(); const s1 = await is("mine", ""); await K.size(h, w, true); const s2 = await is("mine", "n1"), s = await now();
      const CHAT = await P.ev(`(() => { const r = document.querySelector("#log").getBoundingClientRect(); return r.width > 200 && !document.elementFromPoint(r.x + r.width / 2, r.y + 40)?.closest("#artifacts"); })()`);
      await K.shot("phone-chosen-full");
      ok(s0 && f0 && s1 && s2 && !s.full && CHAT && s.says === "mine", `PC-full: a file in full screen, Back, the phone turned: the chat, its file beside it  ${js([s0, f0, s1, s2, CHAT])} ${js(s)}`);
    }
  });
});
