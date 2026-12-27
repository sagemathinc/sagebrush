// ci: web-hosts.1 order=71 runner=bun chrome
// A narrow window has room for the chat or a file, not both (page/home.ts, takeFront), in headless Chrome: a chat always
// opens with the chat in front, whatever its agent wrote, and its files wait under Artifacts. A file opened (its card,
// Artifacts, the file list) is a step of its own: Back closes it and leaves the chat, Forward shows it again, its ✕ takes
// the step away. In a chat of this browser and one on a host. In a wide window all is as before, and a window made wide
// or narrow meanwhile loses no file and gets no step. The narrow header names the chat, and who waits for the person is in
// sight as the list opens.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-phone-steps.mjs
//   SHOTS=<a folder that is there>: pictures
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { rig, sleep } from "./projects-kit.mjs";

await rig("agents-phone-steps", async (K) => {
  const { ok, P, H1, origin, home, seen } = K, js = JSON.stringify;
  const narrow = () => K.size(390, 844), wide = () => K.size(1400, 900);
  await wide();
  const at = Date.now() - 600_000, note = (id, title) => ({ id, kind: "markdown", title, body: `# ${title}`, turn_id: "b1", created_at: at, updated_at: at });
  const chat = (id, title, artifacts) => ({ id, title, named: true, applied_seq: 0, artifacts, entries: [{ kind: "user", id: `${id}-u`, text: "begin", mode: "sent", time: at }, { kind: "turn", turn_id: "b1", state: "completed", outcome: "completed", parts: [{ kind: "text", text: "Written.", ended: true }, ...artifacts.map((a) => ({ kind: "artifact", id: a.id }))], tools: {}, attention: {}, files: [], started: at, ended: at }] });
  const CHATS = [chat("mine", "With two files", [note("n1", "One"), note("n2", "Two")]), chat("other", "With one file", [note("n3", "Three")]), chat("plain", "With none", [])];
  await P.send("Page.navigate", { url: `${origin}/agents/no-such-page` });
  await P.until(`location.pathname === "/agents/no-such-page" && document.readyState === "complete"`);
  await P.ev(`(localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), localStorage.setItem("sagebrush-agents-preview-v1", ${js(js({ current: "mine", threads: CHATS }))}), true)`);
  writeFileSync(join(home, "results.txt"), "what came of it\n");
  const relay = K.chat(H1, "Relay tests"), notes = K.chat(H1, "Its notes"), bare = K.chat(H1, "No files");
  let n = 0;
  const say = async (id, text) => { const was = H1.chats.get(id)?.last ?? 0; H1.chats.send(id, { id: `said-${++n}`, text }); for (let i = 0; i < 200 && !((H1.chats.get(id)?.last ?? 0) > was && !H1.chats.isRunning(id)); i++) await sleep(50); };
  await say(relay, "tool relay-one.md"); await say(relay, "tool relay-two.md"); await say(notes, "tool notes-one.md"); await say(bare, "hello");
  await K.pair(H1);

  // where the person is: the chat, and the file over it (or beside it)
  const NOW = `(() => { const b = document.body.classList, q = new URLSearchParams(location.search), file = b.contains("has-artifact") ? document.querySelector("#artifacts .tab-wrap.on .tab")?.dataset.tab ?? "(empty)" : ""; return { chat: b.contains("file-main") ? "home" : document.querySelector("#threads .thread.on")?.dataset.thread ?? "?", file: file.split("/").pop(), says: (q.get("chat") ?? "home") + (q.has("file") ? "+file" : ""), steps: history.length }; })()`;
  const now = () => P.ev(NOW), is = async (chat, file) => { const r = await seen(`(() => { const s = ${NOW}; return s.chat === ${js(chat)} && s.file === ${js(file)}; })()`, 6000); await sleep(350); const s = await now(); return r && s.chat === chat && s.file === file; };
  const click = (sel) => P.ev(`(document.querySelector(${js(sel)}).click(), true)`), row = (id) => click(K.row(id));
  const back = () => P.ev("(history.back(), true)"), forward = () => P.ev("(history.forward(), true)");
  const card = (i) => P.ev(`([...document.querySelectorAll("#log [data-artifact]")].at(${i}).click(), true)`);
  const arts = async (i) => { await click("#arts-top"); await P.until(`!!document.querySelector("dialog.arts-dlg .arts-item")`); await P.ev(`(document.querySelectorAll("dialog.arts-dlg .arts-item")[${i}].click(), true)`); };
  const load = async (id) => { await P.navigate(`${origin}/agents/?chat=${id}&n=${Math.random()}`); await P.until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(id)}`, 20_000); await sleep(1000); };
  const said = async () => js(await now());

  for (const [kind, a, b, none, one, two, theirs] of [["browser", "mine", "other", "plain", "n1", "n2", "n3"], ["host", relay, notes, bare, "relay-one.md", "relay-two.md", "notes-one.md"]]) {
    const it = (s, words) => `ST-${kind}-${s}: ${words}`;
    await wide(); await load(b); await load(a);
    ok(await is(a, two), it("wide", `(a wide window: a chat with files has the last one beside it)  ${await said()}`));

    // ---- the chat first
    await narrow(); await load(none); await row(a);
    ok(await is(a, ""), it("first", `narrow: a chat whose agent wrote files opens with the chat in front  ${await said()}`));
    await row(b); const s1 = await is(b, ""); await row(a);
    ok(s1 && await is(a, "") && await P.ev(`/\\(2\\)/.test(document.querySelector("#arts-top").innerText)`), it("again", `…each time it is shown, its files counted in the header  ${await said()}`));

    // ---- a step of its own
    const from = (await now()).steps;
    if (kind === "browser") await card(0); else await card(-1);
    const f = kind === "browser" ? one : two;
    ok(await is(a, f) && (await now()).says === `${a}+file` && (await now()).steps === from + 1, it("card", `its card pressed: the file in front, one step  ${await said()}`));
    if (kind === "host") await K.shot("phone-steps-file");
    await back();
    ok(await is(a, "") && (await now()).says === a, it("back", `Back closes the file and leaves the chat  ${await said()}`));
    await back();
    ok(await is(b, ""), it("back-on", `…and Back again goes to the chat before, its own chat in front  ${await said()}`));
    await forward(); const s2 = await is(a, ""); await forward();
    ok(s2 && await is(a, f), it("forward", `Forward: the chat, then its file  ${await said()}`));
    await P.navigate(await P.ev("location.href")); await sleep(1200);
    ok(await is(a, f), it("reload", `loaded again: the same file in front  ${await said()}`));
    await back();
    ok(await is(a, ""), it("reload-back", `…and Back is the chat  ${await said()}`));

    // ---- its ✕ takes the step away
    await arts(1); const s3 = await is(a, two);
    await click("#artifacts #close"); const s4 = await is(a, ""), url = (await now()).says; await back();
    ok(s3 && s4 && url === a && await is(b, ""), it("shut", `from Artifacts, closed by its ✕: the chat, and Back is the chat before  ${js([s3, s4, url])} ${await said()}`));

    // ---- another tab of it is the same step
    await row(a); await is(a, ""); await arts(0); await is(a, one); const c0 = (await now()).steps;
    await arts(1).catch(() => {}); const s5 = await is(a, two), c1 = (await now()).steps; await back();
    ok(s5 && c0 === c1 && await is(a, ""), it("tab", `another of its files: the same step, so one Back is the chat  ${js([s5, c0, c1])} ${await said()}`));

    // ---- made wide and narrow
    await arts(0); await is(a, one); const w0 = (await now()).steps;
    await wide(); const s6 = await is(a, one); await narrow(); const s7 = await is(a, one), w1 = (await now()).steps; await back();
    ok(s6 && s7 && w0 === w1 && await is(a, ""), it("turned", `a file in front, the window made wide and narrow: still there, no step more, Back is the chat  ${js([s6, s7, w0, w1])} ${await said()}`));
    const w2 = (await now()).steps; await wide(); const s8 = await is(a, one); await narrow();
    ok(s8 && await is(a, "") && (await now()).steps === w2, it("turned-chat", `the chat in front, made wide: its file beside it; made narrow: the chat in front  ${s8} ${await said()}`));
    await row(b); await is(b, ""); await row(a); await is(a, ""); await arts(1); await is(a, two);
    await wide(); await is(a, two); await back();
    ok(await is(b, theirs), it("turned-back", `opened narrow, made wide: Back goes to the chat before, as ever there  ${await said()}`));
    await row(a); await is(a, two); const w3 = (await now()).steps; await arts(0); const s9 = await is(a, one);
    ok(s9 && (await now()).steps === w3 && (await now()).says === a, it("wide-step", `wide: a file opened is no step  ${await said()}`));
    await narrow();
    ok(await is(a, one) && (await now()).steps === w3, it("made-narrow", `…and made narrow it is still shown, no step more  ${await said()}`));
    await click("#artifacts #close"); await is(a, ""); await arts(1); await is(a, two); // (open again, for the next)
  }

  // ---- the agent writes a file while the chat is read
  await back(); await is(relay, "");
  await say(relay, "tool relay-three.md");
  ok(await seen(`/\\(3\\)/.test(document.querySelector("#arts-top").innerText)`) && await is(relay, ""), `ST-agent: the agent writes a file while the chat is read: the chat stays, Artifacts counts it  ${await said()}`);

  // ---- what its agent is told is shown: a file that is, never one behind the chat (codex-2's reading)
  const told = () => readFileSync(`${process.env.STUB_LOG}.told`, "utf8").trim().split("\n").map((l) => JSON.parse(l).text);
  const shownTo = async (msg) => {
    const was = told().length;
    await P.draft(msg); await sleep(150); await click("#send");
    for (let i = 0; i < 100 && (told().length === was || H1.chats.isRunning(relay)); i++) await sleep(80);
    const t = told().at(-1);
    return t.includes(msg) ? /shown beside this chat:([^;]*)/.exec(t)?.[1].trim() ?? "none" : "not sent";
  };
  const t1 = await shownTo("What came of it?");
  await arts(0); await is(relay, "relay-one.md"); await back(); await is(relay, "");
  const t2 = await shownTo("And this file?");
  await wide(); await is(relay, "relay-one.md"); const t3 = await shownTo("And here?"); await narrow(); await is(relay, "");
  ok(t1 === "none" && t2 === "none" && t3.includes("relay-one.md"), `ST-told: the agent is told of no file as shown while the chat is in front, also after one was opened and closed; in a wide window, of the one beside it  ${js([t1, t2, t3])}`);

  // ---- from the file list
  const F = `#side-files-body .ft-row[data-path$="/results.txt"]`;
  await P.until(`!!document.querySelector(${js(F)})`, 20_000);
  await click(F);
  ok(await is(relay, "results.txt") && (await now()).says === `${relay}+file`, `ST-list: a file pressed in the file list: in front of the chat, by an address of its own  ${await said()}`);
  await back();
  ok(await is(relay, "") && !(await P.ev(`!!document.querySelector(${js(F + ".shown")})`)), `ST-list-back: Back: the chat, the file marked as open no more  ${await said()}`);
  // ---- Home and back
  await forward(); await is(relay, "results.txt");
  await click("#brand"); await is("home", ""); await back();
  ok(await is(relay, "results.txt"), `ST-home: Home from there, and Back: the file again  ${await said()}`);
  await back();
  ok(await is(relay, ""), `ST-home-back: …and Back once more: its chat  ${await said()}`);

  // ---- the chat's name in the narrow header, first, in one line that is as tall before it is known
  const long = "A long talk about elliptic curves and what they are good for";
  const talk = K.chat(H1, long); await say(talk, "hello");
  const HEAD = `(() => { const w = document.querySelector("#who"), b = getComputedStyle(w, "::before"), t = document.querySelector("main > .top").getBoundingClientRect(), r = w.getBoundingClientRect(); return { name: b.content, shown: b.display !== "none" && b.position === "static", cut: w.scrollWidth > w.clientWidth, h: Math.round(r.height), top: Math.round(t.height), words: w.textContent.trim() }; })()`;
  const head = () => P.ev(HEAD);
  for (const width of [390, 360]) {
    await K.size(width, 844, true); await load(relay); await K.shot(`phone-name-${width}`);
    const a = await head(); await load(talk); await K.shot(`phone-name-long-${width}`); const b = await head();
    ok(a.name === '"Relay tests"' && a.shown && /^Claude Code/.test(a.words) && b.name === js(long) && b.cut && a.h === b.h && a.top === b.top, `ST-name-${width}: the chat's name first in the header, then what it runs on; a long one is cut, the line as tall  ${js([a, b])}`);
  }
  // (every frame of a load: the header's height, once it's drawn, and where the chat begins)
  const s = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__h = []; { const look = () => { const t = document.querySelector("main > .top"), l = document.querySelector("#log"); if (t && l && document.readyState !== "loading") { const x = Math.round(document.querySelector("#who").getBoundingClientRect().top) + "/" + Math.round(l.getBoundingClientRect().top); if (__h.at(-1) !== x) __h.push(x); } requestAnimationFrame(look); }; look(); }` });
  for (const [k, id] of [["browser", "plain"], ["host", talk]]) { await load(id); await load(id); const h = await P.ev("window.__h"); ok(h.length === 1, `ST-name-still-${k}: nothing in the header or under it moves as the name comes  ${js(h)}`); }
  await P.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: s.identifier });
  await K.size(1400, 900); await load(relay);
  ok((await head()).name === "none", `ST-name-wide: a wide header is as it was  ${js(await head())}`);

  // ---- somebody waits for the person: in sight as the list is opened, wherever the chat shown is in it
  for (let i = 0; i < 25; i++) { const id = K.chat(H1, `Chat ${i}`); await say(id, "hello"); }
  await H1.tools.call(notes, "ask_person", { questions: [{ title: "Branch", question: "Which branch?", options: [{ label: "main" }, { label: "next" }] }] });
  await K.size(390, 844, true); await load(relay); await seen(`!!document.querySelector("#threads .asks-h")`);
  await click("#menu"); await sleep(600);
  const ASKS = `(() => { const l = document.querySelector("#threads"), r = document.querySelector("#threads .asks-row").getBoundingClientRect(), b = l.getBoundingClientRect(); return { inSight: r.top >= b.top && r.bottom <= b.bottom && r.left >= 0, long: l.scrollHeight > l.clientHeight * 2 }; })()`, w = await P.ev(ASKS);
  await K.shot("phone-waiting");
  ok(w.inSight && w.long, `ST-waits: an agent asked: "Waiting for you" is in sight as the list opens  ${js(w)}`);
});
