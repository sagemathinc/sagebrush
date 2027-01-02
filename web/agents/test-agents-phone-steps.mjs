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
import { VerbTable } from "../../host/src/verbs.ts";
import { rig, sleep } from "./projects-kit.mjs";

await rig("agents-phone-steps", async (K) => {
  const { ok, P, H1, origin, home, seen } = K, js = JSON.stringify;
  const narrow = () => K.size(390, 844), wide = () => K.size(1400, 900);
  await wide();
  const at = Date.now() - 600_000, note = (id, title) => ({ id, kind: "markdown", title, body: `# ${title}`, turn_id: "b1", created_at: at, updated_at: at });
  const chat = (id, title, artifacts) => ({ id, title, named: true, applied_seq: 0, artifacts, entries: [{ kind: "user", id: `${id}-u`, text: "begin", mode: "sent", time: at }, { kind: "turn", turn_id: "b1", state: "completed", outcome: "completed", parts: [{ kind: "text", text: "Written.", ended: true }, ...artifacts.map((a) => ({ kind: "artifact", id: a.id }))], tools: {}, attention: {}, files: [], started: at, ended: at }] });
  const CHATS = [chat("mine", "With two files", [note("n1", "One"), note("n2", "Two")]), chat("other", "With one file", [note("n3", "Three")]), chat("plain", "With none", []), { ...chat("model", "With a model", []), openModel: { provider: "endpoint", base: "http://127.0.0.1:1/v1", model: "tiny", name: "tiny" } }];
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
  const arts = async (i) => { await click("#arts-top"); await P.until(`!!document.querySelector("dialog.arts-dlg .arts-item")`); await P.ev(`([...document.querySelectorAll("dialog.arts-dlg .arts-item")].find((b) => /\\b${["one", "two"][i]}\\b/i.test(b.querySelector(".t").textContent)).click(), true)`); };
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

  // ---- what the person asked to see in the chat is seen: no file of that chat comes over it, soon or late
  const OVER = `!!document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest("#artifacts")`;
  /** the chat in front, now and for as long as a file may still come (first-paint.ts letPane: 3 s) */
  const stays = async (id) => { const there = await is(id, ""); let over = 0; for (let i = 0; i < 40; i++) { if (await P.ev(OVER)) over++; await sleep(100); } return there && !over && await is(id, ""); };
  const late = K.chat(H1, "Read by nobody yet"); await say(late, "tool late-one.md"); await say(late, "the pangolin words");
  for (const [w, h] of [[390, 844], [360, 740]]) {
    await K.size(w, h, true);
    for (const [kind, id, msg] of [["browser", "mine", "mine-u"], ["host", relay, "said-1"]]) {
      await P.navigate(`${origin}/agents/?chat=${id}&msg=${msg}&n=${Math.random()}`); await P.until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(id)}`, 20_000);
      const marked = await seen(`!!document.querySelector("#log .msg-here")`, 8000), s1 = await stays(id);
      ok(marked && s1, `ST-msg-${kind}-${w}: ${w} px, the address of a message in a chat with files: the message is shown, and no file comes over it  ${js([marked, s1])} ${await said()}`);
    }
    // (a chat's own bookmark, pressed from another chat)
    for (const [kind, id, from] of [["browser", "mine", "other"], ["host", relay, notes]]) {
      await row(id); await is(id, "");
      if (w === 390) { await click(".top .mark-chat"); await sleep(400); }
      await row(from); await is(from, "");
      const title = kind === "browser" ? "With two files" : "Relay tests", its = `[...document.querySelectorAll("#marks-page .k-e")].find((e) => e.innerText.includes(${js(title)}))`;
      await click("#side-marks"); await P.until(`!!${its}`, 15_000); await P.ev(`(${its}.querySelector(".k-go").click(), true)`);
      ok(await stays(id), `ST-mark-${kind}-${w}: ${w} px, the bookmark of a chat with files, pressed from another chat: the chat is shown  ${await said()}`);
    }
  }
  // (a phone turned: what the person was shown stays in sight, its file only beside it while there's room)
  for (const [kind, id, msg] of [["browser", "mine", "mine-u"], ["host", relay, "said-1"]]) {
    await K.size(932, 430, true);
    await P.navigate(`${origin}/agents/?chat=${id}&msg=${msg}&n=${Math.random()}`); await P.until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(id)}`, 20_000);
    const shows = `document.body.classList.contains("has-artifact")`, beside = await seen(shows, 8000); await K.size(430, 932, true); const s1 = await stays(id);
    await K.size(932, 430, true); const again = await seen(shows, 8000); await arts(0); const its = (await now()).file; await K.size(430, 932, true);
    ok(beside && s1 && again && !!its && await is(id, its), `ST-turn-${kind}: a phone turned upright at a message: its chat is in front, and a file the person opened is, once they have  ${js([beside, s1, again, its])} ${await said()}`);
  }
  // (a result in a host's chat this browser has never shown: its files are known only later)
  await row("plain"); await is("plain", "");
  await P.ev(`(document.querySelector(".sb-cs input[type=search]") ?? document.querySelector(".sb-cs-btn")).click()`); await P.until(`!!document.querySelector(".sb-cs input[type=search]")`);
  await P.ev(`(() => { const i = document.querySelector(".sb-cs input[type=search]"); i.value = "pangolin"; i.dispatchEvent(new Event("input")); i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); return true; })()`);
  const HIT = `.sb-cs-group[data-chat=${js(late)}] .sb-cs-hit`;
  await P.until(`!!document.querySelector(${js(HIT)})`, 20_000); await click(HIT);
  ok(await stays(late) && await seen(`/\\(1\\)/.test(document.querySelector("#arts-top").innerText)`), `ST-search: a search result in a host's chat never shown here: its words, also once its files are known  ${await said()}`);

  // (a slow phone: a result pressed while the page still starts, whose own first files come after it)
  for (const rate of [4, 12]) {
    await P.send("Emulation.setCPUThrottlingRate", { rate });
    try {
      await P.navigate(`${origin}/agents/?chat=mine&n=${Math.random()}`);
      await P.until(`!!(document.querySelector(".sb-cs input[type=search]") ?? document.querySelector(".sb-cs-btn"))`, 60_000);
      await P.ev(`(document.querySelector(".sb-cs input[type=search]") ?? document.querySelector(".sb-cs-btn")).click()`); await P.until(`!!document.querySelector(".sb-cs input[type=search]")`, 60_000);
      await P.ev(`(() => { const i = document.querySelector(".sb-cs input[type=search]"); i.value = "begin"; i.dispatchEvent(new Event("input")); i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); return true; })()`);
      const first = `.sb-cs-group[data-chat="other"] .sb-cs-hit`;
      await P.until(`!!document.querySelector(${js(first)})`, 60_000); await click(first); await P.until(`document.querySelector("#threads .thread.on")?.dataset.thread === "other"`, 60_000);
      ok(await stays("other"), `ST-slow-${rate}: a phone ${rate} times slower, a search result pressed as the page starts: its chat stays in front  ${await said()}`);
    } finally { await P.send("Emulation.setCPUThrottlingRate", { rate: 1 }); }
  }

  // (loaded at a file's address, and a result of its chat pressed before the page's start is done)
  const seek = async (words, id) => {
    const h = `.sb-cs-group[data-chat=${js(id)}] .sb-cs-hit`, box = `document.querySelector(".sb-cs input[type=search]")`;
    await P.until(`!!(${box} ?? document.querySelector(".sb-cs-btn"))`, 60_000); await P.ev(`(${box} ?? document.querySelector(".sb-cs-btn")).click()`); await P.until(`!!${box}`, 60_000);
    await P.ev(`(() => { const i = ${box}; i.value = ${js(words)}; i.dispatchEvent(new Event("input")); i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); return true; })()`);
    await P.until(`!!document.querySelector(${js(h)})`, 60_000); await click(h);
  };
  await row("mine"); await is("mine", ""); await card(0); await is("mine", "n1");
  await P.navigate(await P.ev("location.href")); await seek("begin", "mine");
  ok(await stays("mine") && (await now()).says === "mine", `ST-load-search: a page loaded at a file, a search result of its chat pressed at once: the chat in front  ${await said()}`);
  // (a message gone to with the file beside it, then the window made narrow)
  for (const [kind, id] of [["same chat", "mine"], ["another chat", "other"]]) {
    await wide(); await row("mine"); await is("mine", (await now()).file); await seek("begin", id); await is(id, (await now()).file); await narrow();
    ok(await is(id, ""), `ST-turned-search: a wide window, a search result of ${kind}, made narrow: the chat in front, its words in sight  ${await said()}`);
  }

  // ---- a file's own address on a slow line, its chat read for the first time: the file, once the chat is here; not once
  //  the person has done something in the chat meanwhile, been at another, or begun to write
  {
    const call = VerbTable.prototype.call; let slow = "", asked = 0;
    VerbTable.prototype.call = async function (method, params, ...rest) { if (method === "chat.events" && params?.conversation === slow) { asked++; await sleep(8000); } return call.call(this, method, params, ...rest); };
    try {
      for (const act of ["", "touched", "left", "typed"]) {
        const id = K.chat(H1, `Slow to come ${act}`), file = `slow-one${act}.md`; await say(id, `tool ${file}`);
        slow = id; asked = 0;
        await P.navigate(`${origin}/agents/?chat=${id}&file=${encodeURIComponent("host:/" + file)}&n=${Math.random()}`);
        for (let i = 0; i < 200 && !asked; i++) await sleep(50);
        if (act === "left") { await is(id, ""); await row("other"); await is("other", ""); await row(id); }
        if (act === "typed") { await is(id, ""); await P.until(`!!document.querySelector("#editor .mb")`); await P.ev(`(document.querySelector("#editor .mb").focus(), true)`); await P.send("Input.insertText", { text: "abc" }); }
        if (act === "touched") { await sleep(6500); await P.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 195, y: 420, button: "left", clickCount: 1 }); await P.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 195, y: 420, button: "left", clickCount: 1 }); }
        const came = await seen(`/\\(1\\)/.test(document.querySelector("#arts-top")?.innerText ?? "") || document.body.classList.contains("has-artifact")`, 20_000), s = act ? await stays(id) : await is(id, file);
        ok(asked > 0 && came && s, `ST-slow-file${act && `-${act}`}: a file's address, its chat read 8 s later${{ "": ": the file is in front", touched: ", the person at the chat by then: the chat stays in front", left: ", the person at another chat and back by then: the chat stays in front", typed: ", a message begun at once: the chat stays in front" }[act]}  ${js([asked, came, s])} ${await said()}`);
      }
    } finally { VerbTable.prototype.call = call; }
  }

  // ---- the file in front, at a phone's widths and with wide letters: its ✕ is in reach and nothing is wider than the screen
  for (const [w, h] of [[390, 844], [360, 740]]) for (const font of ["", "DejaVu Sans"]) {
    await K.size(w, h, true); await row(relay); await is(relay, "");
    await P.ev(`((document.querySelector("#wide-font") ?? document.head.appendChild(Object.assign(document.createElement("style"), { id: "wide-font" }))).textContent = ${js(font ? `* { font-family: "${font}" !important; }` : "")}, true)`);
    await arts(0); const s = await is(relay, "relay-one.md");
    const fits = await P.ev(`(() => { const b = document.querySelector("#artifacts #close"), r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) && r.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth; })()`);
    await K.shot(`phone-steps-${w}${font ? "-wide-letters" : ""}`);
    await back();
    ok(s && fits && await is(relay, ""), `ST-fits-${w}${font ? "-dejavu" : ""}: ${w} px${font ? ", wide letters" : ""}: the file in front with its ✕ in reach, and Back is the chat  ${js([s, fits])}`);
  }
  await P.ev(`(document.querySelector("#wide-font")?.remove(), true)`); await narrow();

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
  const HEAD = `(() => { const w = document.querySelector("#who"), b = getComputedStyle(w, "::before"), t = document.querySelector("main > .top").getBoundingClientRect(), r = w.getBoundingClientRect(), chat = w.dataset.chat; delete w.dataset.chat; const bare = Math.round(document.querySelector("main > .top").getBoundingClientRect().height); if (chat !== undefined) w.dataset.chat = chat; const n = w.querySelector("b"); return { name: n?.textContent, twice: b.display !== "none" && b.content !== "none", cut: !!n && n.scrollWidth > n.clientWidth, h: Math.round(r.height), top: Math.round(t.height), bare, words: w.textContent.trim() }; })()`;
  const head = () => P.ev(HEAD);
  for (const width of [390, 360]) {
    await K.size(width, 844, true); await load(relay); await K.shot(`phone-name-${width}`);
    const a = await head(); await load(talk); await K.shot(`phone-name-long-${width}`); const b = await head();
    ok(a.name === "Relay tests" && !a.twice && /^Relay tests on /.test(a.words) && b.name === long && b.cut && a.h === b.h && a.top === a.bare && b.top === b.bare, `ST-name-${width}: the chat's name first in the header, then its computer; a long one is cut, the line as tall, and the header as tall as without it  ${js([a, b])}`);
  }
  // (from a chat without an agent to one whose line is written otherwise: a long name has the whole line again)
  await load("plain");
  const WHO = `(() => { const w = document.querySelector("#who"); return { choose: w.hasAttribute("data-choose"), name: w.dataset.chat, words: w.textContent.trim() }; })()`;
  const unset = await P.ev(WHO); await row("model"); await seen(`${WHO}.name === "With a model" && /^tiny/.test(${WHO}.words)`, 6000); const freed = await P.ev(WHO);
  ok(unset.choose && unset.words === "Choose an agent" && !freed.choose && freed.name === "With a model" && /^tiny/.test(freed.words), `ST-name-choose: no room is kept for "Choose an agent" once the header says something else  ${js([unset, freed])}`);
  // (every frame of a load: the header's height, once it's drawn, and where the chat begins)
  const s = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__h = []; { const look = () => { const t = document.querySelector("main > .top"), l = document.querySelector("#log"); if (t && l && document.readyState !== "loading") { const x = Math.round(document.querySelector("#who").getBoundingClientRect().top) + "/" + Math.round(l.getBoundingClientRect().top); if (__h.at(-1) !== x) __h.push(x); } requestAnimationFrame(look); }; look(); }` });
  for (const [k, id] of [["browser", "plain"], ["host", talk]]) { await load(id); await load(id); const h = await P.ev("window.__h"); ok(h.length === 1, `ST-name-still-${k}: nothing in the header or under it moves as the name comes  ${js(h)}`); }
  await P.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: s.identifier });
  await K.size(1400, 900); await load(relay);
  ok((await head()).name === "Relay tests", `ST-name-wide: and in a wide one  ${js(await head())}`);

  // ---- somebody waits for the person: in sight as the list is opened, wherever the chat shown is in it
  for (let i = 0; i < 25; i++) { const id = K.chat(H1, `Chat ${i}`); await say(id, "hello"); }
  await H1.tools.call(notes, "ask_person", { questions: [{ title: "Branch", question: "Which branch?", options: [{ label: "main" }, { label: "next" }] }] });
  await K.size(390, 844, true); await load(relay); await seen(`!!document.querySelector("#threads .asks-h")`);
  await click("#menu"); await sleep(600);
  const ASKS = `(() => { const l = document.querySelector("#threads"), r = document.querySelector("#threads .asks-row").getBoundingClientRect(), b = l.getBoundingClientRect(); return { inSight: r.top >= b.top && r.bottom <= b.bottom && r.left >= 0, long: l.scrollHeight > l.clientHeight * 2 }; })()`, w = await P.ev(ASKS);
  await K.shot("phone-waiting");
  ok(w.inSight && w.long, `ST-waits: an agent asked: "Waiting for you" is in sight as the list opens  ${js(w)}`);
  // (a wider window in which a file beside the chat puts the list over it: the same)
  await K.size(920, 844); await load(relay); await click("#menu"); await sleep(600);
  const over = await P.ev(`({ ...${ASKS}, over: document.body.classList.contains("nav-open") })`);
  ok(over.over && over.inSight && over.long, `ST-waits-920: …and where the list opens over the chat because a file is beside it  ${js(over)}`);
});
