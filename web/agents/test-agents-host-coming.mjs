// ci: web-hosts.1 order=74 runner=bun chrome
// A computer that hasn't answered yet since the page opened is "connecting…" in the chat list, Files, Memory, the Board and Activity,
// never "offline" till that has failed; and what waits for the person on one that is offline is grey, not orange, as nothing
// can be done about it then. In headless Chrome, with a port that takes the call and says nothing.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-coming.mjs
//   SHOTS=<a folder that is there>: pictures
import { createServer } from "node:net";
import { rig, sleep } from "./projects-kit.mjs";

await rig("agents-host-coming", async (K) => {
  const { ok, P, H1, origin, seen } = K, js = JSON.stringify, port = H1.transport.loopbackPort, id = K.idOf(H1);
  const asks = K.chat(H1, "Its question"), calm = K.chat(H1, "Its notes");
  for (const c of [asks, calm]) { H1.chats.send(c, { id: `m-${c}`, text: "hello" }); for (let i = 0; i < 200 && !((H1.chats.get(c)?.last ?? 0) && !H1.chats.isRunning(c)); i++) await sleep(50); }
  await H1.tools.call(asks, "ask_person", { questions: [{ title: "Branch", question: "Which branch?", options: [{ label: "main" }, { label: "next" }] }] });
  await K.pair(H1);

  // ---- what waits on it: orange while it's there
  const MARKS = `(() => { const g = (s, p) => { const e = document.querySelector(s); return e && getComputedStyle(e)[p]; }; const m = document.querySelector("#threads .asks-row"); return { head: g("#threads .asks-h", "color"), count: g("#threads .asks-n", "backgroundColor"), row: g(${js(K.row(asks) + " .twait")}, "backgroundColor"), tip: document.querySelector(${js(K.row(asks) + " .twait")})?.title ?? "", rowTip: m?.title ?? "", menu: document.body.classList.contains("asks-wait") }; })()`;
  // (a colour that asks for something: more red than green by far)
  const warm = (c) => { const [r, g, b] = (c ?? "").match(/[\d.]+/g)?.map(Number) ?? []; return r - g > 40 && g > b; };
  await seen(`!!document.querySelector("#threads .asks-row") && ${MARKS}.menu`);
  const on = await P.ev(MARKS); await K.shot("waits-online");
  ok(warm(on.head) && warm(on.count) && warm(on.row) && on.menu && /^Waiting for you/.test(on.tip), "what waits on a computer that's there asks for the person", on);

  // ---- the page opened while its port takes the call and says nothing, then as that has failed: every word said meanwhile
  await K.stop(H1);
  const silence = async () => {
    const socks = new Set(), silent = createServer((s) => { socks.add(s); s.on("error", () => {}); s.on("close", () => socks.delete(s)); });
    await new Promise((r) => silent.listen(port, "127.0.0.1", r));
    return () => new Promise((r) => { silent.close(r); for (const s of socks) s.destroy(); });
  };
  // (`none`: "there's nothing", with what was said of the computer then)
  const SAID = (press) => `window.__said = { files: [], win: [], none: [] }; { const add = (k, t) => { t = t.replace(/\\s+/g, " ").trim(); if (t && __said[k].at(-1) !== t) __said[k].push(t); }; let pressed = false;
    const look = () => { const b = document.querySelector(${js(press)}); if (b && !b.hidden && !pressed && !document.body.classList.contains("first")) { pressed = true; b.click(); }
      const row = [...document.querySelectorAll(".ft-row.ft-place")].find((r) => r.innerText.includes("lite")); if (row) add("files", row.title + " " + row.innerText);
      for (const p of document.querySelectorAll("dialog.win .mem-none, #board-page p.off, .act-none")) if (p.getClientRects().length && p.innerText.startsWith("lite")) add("win", p.innerText);
      const none = [...document.querySelectorAll("dialog.win .mem-none, #board-page p.none")].find((p) => p.getClientRects().length && /^(No notes yet|Nothing on the board yet)/.test(p.innerText)); if (none) add("none", __said.win.at(-1) ?? "nothing");
      requestAnimationFrame(look); }; look(); }`;
  for (const [what, press] of [["Memory", "#side-memory"], ["Board", "#side-board"], ["Activity", "#activity-btn"]]) {
    const s = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: SAID(press) });
    const cut = await silence();
    await P.navigate(`${origin}/agents/?speed=20&n=${Math.random()}`);
    await seen(`__said.files.length > 0 && __said.win.length > 0`); await sleep(500); await K.shot(`coming-${what.toLowerCase()}`);
    await cut();
    const came = await seen(`__said.files.some((x) => /offline/.test(x)) && __said.win.some((x) => /not connected|isn't connected/.test(x))`, 20_000), all = await P.ev("__said");
    const first = (l) => l.findIndex((x) => /connecting…/.test(x)), off = (l) => l.findIndex((x) => /offline|not connected|isn't connected/.test(x));
    ok(came && first(all.files) >= 0 && first(all.files) < off(all.files), `${what} opened, Files: "connecting…" till the first try has failed, then offline`, all.files);
    ok(came && first(all.win) === 0 && off(all.win) > 0, `${what}: the same, in its own words`, all.win);
    if (what !== "Activity") ok(await seen(`__said.none.length > 0`) && !(await P.ev(`__said.none`)).some((x) => x === "nothing" || /connecting…/.test(x)), `${what} doesn't say that there's nothing while it's connecting, only once that has failed`, await P.ev("__said.none"));
    await K.shot(`gone-${what.toLowerCase()}`);
    await P.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: s.identifier });
  }

  // ---- what waits there now: grey, and said why
  await P.navigate(`${origin}/agents/?speed=20&n=${Math.random()}`);
  await seen(`!!document.querySelector("#threads .asks-row") && !!document.querySelector('#threads .thost[data-key="host:${id}"] .conn.off, #threads .thost[data-key="host:${id}"] .conn:not(.on, .wait)')`, 20_000); await sleep(300);
  const gone = await P.ev(MARKS); await K.shot("waits-offline");
  ok(gone.count && !warm(gone.head) && !warm(gone.count) && !warm(gone.row) && !gone.menu, "what waits on one that is offline is grey, and the button that opens the list has no dot", gone);
  ok(/You can answer when lite is back\.$/.test(gone.tip) && /You can answer when lite is back\.$/.test(gone.rowTip), "…and its tip says when it can be answered", [gone.tip, gone.rowTip]);
  await K.dark(true); await sleep(200); await K.shot("waits-offline-dark");
});
