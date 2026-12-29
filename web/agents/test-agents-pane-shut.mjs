// ci: web-hosts.1 order=70 runner=bun chrome
// The panel beside a chat, closed by the person (page/pane-tab.ts), in headless Chrome: it stays closed for that chat over
// another one shown meanwhile, Home, a file opened in Home, and a reload, its tabs kept; it opens again as they open
// something in it, and not by itself as the agent makes a file, which the header's count shows. In a chat of this
// browser and one on a host, in a wide window and a narrow one, and in two tabs.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-pane-shut.mjs
//   SHOTS=<a folder that is there>: pictures, light and dark
import { rig, sleep } from "./projects-kit.mjs";

await rig("agents-pane-shut", async (K) => {
  const { ok, P, B, H1, origin, seen } = K;
  await K.size(1400, 900);
  // ---- two chats of this browser with files, and two on a host
  const at = Date.now() - 600_000, note = (id, title) => ({ id, kind: "markdown", title, body: `# ${title}`, turn_id: "b1", created_at: at, updated_at: at });
  const chat = (id, title, artifacts) => ({ id, title, named: true, applied_seq: 0, artifacts, entries: [{ kind: "user", id: `${id}-u`, text: "begin", mode: "sent", time: at }, { kind: "turn", turn_id: "b1", state: "completed", outcome: "completed", parts: [{ kind: "message", id: "m1", revision: 1, text: "done", truncated: false }], tools: {}, attention: {}, started: at, finished: at + 50 }] });
  const CHATS = [chat("mine", "With two files", [note("n1", "One"), note("n2", "Two")]), chat("other", "With one file", [note("n3", "Three")])];
  await P.send("Page.navigate", { url: `${origin}/agents/no-such-page` });
  await P.until(`location.pathname === "/agents/no-such-page" && document.readyState === "complete"`);
  await P.ev(`(localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), localStorage.setItem("sagebrush-agents-preview-v1", ${JSON.stringify(JSON.stringify({ current: "mine", threads: CHATS }))}), true)`);
  const relay = K.chat(H1, "Relay tests"), notes = K.chat(H1, "Its notes");
  let n = 0;
  const turnOver = async (id) => { for (let i = 0; i < 200 && !(H1.chats.get(id)?.last > 0 && !H1.chats.isRunning(id)); i++) await sleep(50); };
  const say = async (id, text) => { H1.chats.send(id, { id: `said-${++n}`, text }); await sleep(100); await turnOver(id); };
  await say(relay, "tool relay-one.md"); await say(relay, "tool relay-two.md"); await say(notes, "tool notes-one.md");
  await K.pair(H1);

  const STATE = `(() => { const b = document.body.classList; return { open: b.contains("has-artifact") && !b.contains("file-main"), tabs: [...document.querySelectorAll("#artifacts .tab-wrap")].filter((e) => e.offsetParent).length, count: document.querySelector("#arts-top").hidden ? 0 : Number(/\\d+/.exec(document.querySelector("#arts-top").textContent)[0]) }; })()`;
  const now = (T = P) => T.ev(STATE), click = (sel, T = P) => T.ev(`(document.querySelector(${JSON.stringify(sel)}).click(), true)`);
  const isOpen = async (on, T = P) => { try { await T.until(`${STATE}.open === ${on}`, 5000); } catch {} await sleep(400); return (await now(T)).open === on; };
  const on = (id) => `document.querySelector("#threads .thread.on")?.dataset.thread === ${JSON.stringify(id)} && !document.body.classList.contains("file-main")`;
  const show = async (id, T = P) => { await click(K.row(id), T); await T.until(on(id), 10_000); await sleep(300); };
  const load = async (id, T = P) => { await T.navigate(`${origin}/agents/?chat=${id}&n=${Math.random()}`); await T.until(on(id), 20_000); await sleep(1200); };
  const shut = async (T = P) => { await click("#artifacts #close", T); await T.until(`!${STATE}.open`, 5000); };
  /** the header's Artifacts, and its first file */
  const again = async () => { await click("#arts-top"); await P.until(`!!document.querySelector("dialog.arts-dlg .arts-item")`); await click("dialog.arts-dlg .arts-item"); };

  for (const [kind, a, b, files] of [["browser", "mine", "other", 2], ["host", relay, notes, 2]]) {
    const it = (s, words) => `PS-${kind}-${s}: ${words}`;
    // (each shown once before: a host's files are known from then on)
    await load(b); await load(a);
    ok(await isOpen(true) && (await now()).tabs === files, it("first", `(a chat with files, shown for the first time: its panel is there, a tab for each)  ${JSON.stringify(await now())}`));
    await shut();
    if (kind === "browser") for (const d of [false, true]) { await K.dark(d); await K.shot(`pane-shut-${d ? "dark" : "light"}`); await K.dark(false); }
    await show(b);
    ok(await isOpen(true), it("other", "another chat has its own panel, open"));
    await show(a);
    ok(await isOpen(false) && (await now()).count === files, it("switch", `closed, another chat shown and back: still closed, its files in the header's count  ${JSON.stringify(await now())}`));
    await click("#brand"); await P.until(`document.body.classList.contains("file-main")`); await sleep(300); await show(a);
    ok(await isOpen(false), it("home", "…and after Home"));
    // (as it loads too: the room beside the chat is never there)
    const s = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__room = 0; { const look = () => { if (document.body?.classList.contains("has-artifact")) window.__room++; requestAnimationFrame(look); }; look(); }` });
    await load(a);
    const room = await P.ev("window.__room");
    await P.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: s.identifier });
    ok(await isOpen(false) && room === 0, it("reload", `…and after a reload, at no moment of which there was room for it  ${JSON.stringify([await now(), room])}`));
    await again();
    ok(await isOpen(true) && (await now()).tabs === files, it("again", `Artifacts, and one of them: open again, with the tabs it had  ${JSON.stringify(await now())}`));
    await show(b); await show(a);
    ok(await isOpen(true), it("again-kept", "…and open when the chat is shown again"));
    await load(a);
    ok(await isOpen(true), it("again-reload", "…and after a reload"));
  }

  // ---- the agent makes a file while it's closed: it stays so, and the count says it; a press on its card opens it
  await shut(); await say(relay, "tool relay-three.md");
  ok(await seen(`${STATE}.count === 3`) && await isOpen(false), `PS-agent: a new file of the agent's: the panel stays closed, the header counts it  ${JSON.stringify(await now())}`);
  await P.ev(`([...document.querySelectorAll("#log [data-artifact], #log .sb-chip")].at(-1).click(), true)`);
  ok(await isOpen(true) && (await now()).tabs === 3, `PS-card: pressed in the chat: open again, with all its tabs  ${JSON.stringify(await now())}`);
  await say(relay, "tool relay-four.md");
  ok(await seen(`${STATE}.tabs === 4`), "PS-agent-open: with the panel open, a new one is shown, as ever");

  // ---- a narrow window
  await K.size(800, 900); await load(relay);
  if (!(await now()).open) await again();
  await isOpen(true); await shut(); await show(notes); await show(relay);
  ok(await isOpen(false), "PS-narrow: in a narrow window: closed, another chat and back: still closed");
  await K.size(1400, 900);

  // ---- two tabs: each goes by what was done in it, a new page by what was done last
  await load(relay); await again(); await isOpen(true);
  const Q = await B.tab();
  await load(relay, Q);
  ok(await isOpen(true, Q), "PS-tabs-new: opened last: another tab begins with it open");
  await shut(Q); await show(notes); await show(relay);
  ok(await isOpen(true), "PS-tabs-own: closed in the other tab: this one keeps its own");
  await load(relay);
  ok(await isOpen(false), "PS-tabs-last: …and loaded again it goes by what was done last");
  // (closed in one tab, and another file opened by the person in the other, which had it open all along)
  await again(); await isOpen(true); await load(relay, Q); await isOpen(true, Q); await shut(Q);
  await click("#artifacts .tab-wrap:not(.on) .tab"); await sleep(400);
  await load(relay);
  ok(await isOpen(true), `PS-tabs-opened: closed in the other tab, then another file pressed in this one: loaded again, it's open  ${JSON.stringify(await now())}`);
  await load(relay, Q);
  ok(await isOpen(true, Q), "PS-tabs-opened-new: …and so in the other, loaded again");

  // ---- signed out: which panels were closed goes with what else is the person's, of this browser's own chats too
  await load("mine"); if (!(await isOpen(true))) { await again(); await isOpen(true); } await shut();
  await P.send("Page.bringToFront"); await K.signed(null);
  // (the page loads again as it notices: the button of the page that stays)
  const OUT = `document.readyState === "complete" && !!document.querySelector("#signed-out .so-remove")`;
  await seen(OUT, 10_000); await sleep(1500); const asked = await seen(OUT, 10_000);
  await P.ev(`(document.querySelector("#signed-out .so-remove")?.click(), true)`);
  const left = await seen(`!Object.keys(JSON.parse(localStorage.getItem("sb-pane-shut-v1") ?? "{}")).length`, 8000);
  await load("mine");
  ok(asked && left && await isOpen(true), `PS-signed-out: signed out: the panel beside a chat of this browser that was closed is as it was at first  ${JSON.stringify([asked, left, await now()])}`);
});
