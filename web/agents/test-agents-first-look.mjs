// ci: web-hosts.1 order=66 runner=bun chrome
// What a person who has never seen the Agents page is told, in headless Chromium against an assembled host with stand-ins
// for its agents: red and orange only where there is something to do. A chat that works, and Activity while it does, are
// green; an agent that isn't signed in is red until a later message was answered; what an agent asked is orange while it
// can be answered, and grey while its host is offline.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-first-look.mjs
//   SHOTS=<a folder that is there>: pictures, wide, narrow and dark
import "../own-home.mjs";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hostPage } from "./host-page-kit.mjs";

await hostPage("agents-first-look", { ms: 5 }, async (K) => {
  const { ok, ev, seen, until, sleep } = K, js = JSON.stringify;
  const shot = async (name) => {
    if (!process.env.SHOTS) return;
    const take = async (n) => { await sleep(250); writeFileSync(join(process.env.SHOTS, `${n}.png`), Buffer.from((await K.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
    const size = (width, height) => K.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    await take(name);
    await K.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] }); await take(`${name}-dark`);
    await K.send("Emulation.setEmulatedMedia", { features: [] }); await size(390, 844); await take(`${name}-narrow`); await size(1400, 900); await sleep(200);
  };
  /** red or orange (a hue near it, and not a grey), as the page has it drawn: `pseudo`'s, `prop` of it */
  const warm = (sel, prop = "color", pseudo = null) => ev(`(() => { const e = document.querySelector(${js(sel)}); if (!e) return null; const c = document.createElement("canvas").getContext("2d"); c.fillStyle = getComputedStyle(e, ${js(pseudo)}).getPropertyValue(${js(prop)}); c.fillRect(0, 0, 1, 1); const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data; return a > 0 && r > g * 1.3 && r > b * 1.3; })()`);
  const row = (id) => `#threads .thread[data-thread="${id}"]`, out = join(K.home, "signed-out");
  process.env.STUB_OUT = out;
  const H = K.host("lab box");
  ok("FL-paired", await K.pair(H), "a host is there");

  // ---- Memory with nothing in it yet
  await until(`!!document.querySelector("#side-memory")`);
  await ev(`(document.querySelector("#side-memory").click(), true)`);
  const empty = `document.querySelector("dialog.win[open] .win-body")`;
  await until(`!!${empty}?.querySelector("button")`);
  const places = () => ev(`[...${empty}.querySelectorAll("button")].slice(0, 2).map((e) => { const r = e.getBoundingClientRect(); return [e.textContent, r.x, r.y].join(); }).join(" ")`), before = await places();
  await seen(`/No notes yet/.test(${empty}.innerText) && !/Reading/.test(${empty}.innerText)`);
  ok("FL-memory-still", (await places()) === before, "Memory being read, and then found empty: what can be pressed stays where it is", [before, await places()]);
  ok("FL-memory-empty", await ev(`[...${empty}.querySelectorAll("button, input, select")].filter((e) => e.getClientRects().length).map((e) => e.textContent).join()`) === "Remember something…,Upload…", "Memory with no notes: only the ways to have one", await ev(`${empty}.innerText`));
  await shot("memory-empty");
  await ev(`(document.querySelector("dialog.win[open]").close(), true)`);

  // ---- a chat that works
  const a = await K.chat(H);
  H.chats.send(a, { id: "w1", text: "slower hello" });
  await until(`!!document.querySelector(${js(`${row(a)} .dot`)}) && !!document.querySelector("#log .spinner")`);
  const works = { dot: await warm(`${row(a)} .dot`, "background-color"), spinner: await warm("#log .spinner", "border-top-color"), activity: await warm("#activity-btn"), mark: await warm("#activity-btn", "background-color", "::after"), on: await ev(`document.querySelector("#activity-btn").classList.contains("on")`) };
  ok("FL-works", works.on && !works.dot && !works.spinner && !works.activity && !works.mark, "a chat that works: nothing red or orange in the list, the chat or Activity", works);
  await shot("works");
  await seen(`/stub reply to: slower hello/.test(document.querySelector("#log").innerText)`, 15000);

  // ---- an agent that isn't signed in, and then is
  writeFileSync(out, "");
  const b = await K.chat(H);
  H.chats.send(b, { id: "s1", text: "hello" });
  await until(`!!document.querySelector("#log .turn-error")`);
  ok("FL-signin", await warm("#log .turn-error") && await seen(`[...document.querySelectorAll("#log .retry")].some((x) => x.textContent === "Sign in")`, 3000), "an agent that isn't signed in: red, with Sign in under it", await ev(`document.querySelector("#log").innerText`));
  rmSync(out);
  H.chats.send(b, { id: "s2", text: "again" });
  await seen(`/stub reply to/.test(document.querySelector("#log").innerText)`, 15000);
  ok("FL-signin-past", await seen(`!!document.querySelector("#log .turn-error.past")`, 3000) && !(await warm("#log .turn-error")), "…once a later message was answered it's no longer red", await ev(`document.querySelector("#log .turn-error").outerHTML`));

  // ---- a turn that failed, and a usage limit reached
  const f = await K.chat(H);
  H.chats.send(f, { id: "f1", text: "fail" });
  await until(`!!document.querySelector("#log .turn-error")`);
  // (as it is seen: what only a screen reader has is a pixel wide)
  const err = await ev(`(() => { const e = document.querySelector("#log .turn-error"), h = e.querySelector(".sr-only"); return { all: e.textContent, hidden: h && h.getBoundingClientRect().width <= 1 ? h.textContent : "" }; })()`);
  ok("FL-error", err.all === "Error: stub failure" && err.hidden === "Error: ", "a turn that failed: why, without \"Error:\" before it, which a screen reader still says", err);
  const u = await K.chat(H), ends = Math.floor(Date.now() / 1000) + 3 * 86400;
  H.chats.send(u, { id: "u1", text: `limit ${ends}` });
  await seen(`/usage limit is reached/.test(document.querySelector("#log").innerText)`);
  const limit = (await ev(`document.querySelector("#log .turn-error").textContent`)).replace(/\s/g, " "), when = await ev(`new Date(${ends * 1000}).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })`);
  ok("FL-limit", limit === `Claude Code's usage limit is reached. It resets ${when.replace(/\s/g, " ")}.`, "a usage limit reached: until when", { limit, when });
  await shot("limit");
  // (the buttons are there once the host's list says how the turn ended)
  await seen(`!!document.querySelector('#log [data-retry="other"]')`);
  // (a real press: the page takes no other. In sight first, and still)
  await ev(`(document.querySelector('#log [data-retry="other"]')?.scrollIntoView({ block: "center" }), true)`); await sleep(400);
  const [x, y] = await ev(`(() => { const b = document.querySelector('#log [data-retry="other"]'); b?.scrollIntoView({ block: "center" }); const r = b?.getBoundingClientRect(); return r ? [r.x + r.width / 2, r.y + r.height / 2] : [0, 0]; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await K.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  ok("FL-limit-models", await seen(`!!document.querySelector(".om-menu [role=menuitemradio]")`, 3000), "…and its other models to choose from", await ev(`document.querySelector("#log .retry-row").innerText`));
  await ev(`(document.querySelector(".om-menu")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), true)`);

  // ---- a question, its host there and offline
  const c = await K.chat(H);
  H.chats.set(c, { mode: "default" });
  H.chats.send(c, { id: "q1", text: "ask touch made.txt" });
  await until(`!!document.querySelector("#threads .asks-row") && !!document.querySelector(${js(`${row(c)} .twait`)})`);
  const asked = async () => ({ head: await warm("#threads .asks-h"), count: await warm("#threads .asks-n", "background-color"), mark: await warm(`${row(c)} .twait`, "background-color"), body: await ev(`document.body.classList.contains("asks-wait")`) });
  const there = await asked();
  ok("FL-asks", there.head && there.count && there.mark && there.body, "a question that can be answered is orange", there);
  const top = () => ev(`document.querySelector(${js(row(c))}).getBoundingClientRect().top`), was = await top();
  H.stop();
  await until(`!document.querySelector("#threads .thost .conn.on")`);
  await sleep(300);
  const gone = await asked();
  ok("FL-asks-offline", !gone.head && !gone.count && !gone.mark && !gone.body, "…its host offline: not orange anywhere", gone);
  ok("FL-asks-says", /You can answer when lab box is back\./.test(await ev(`document.querySelector("#threads .asks-row").title`)), "…and says when it can be answered", await ev(`document.querySelector("#threads .asks-row").title`));
  ok("FL-asks-still", (await top()) === was, "…with nothing in the list moved", [was, await top()]);
  await shot("asked-offline");
  // (one word for it, wherever it's said: the list, the chat's head, the message box, their titles)
  const words = () => ev(`(document.body.innerText + " " + [...document.querySelectorAll("[title], [placeholder]")].map((e) => (e.title || "") + " " + (e.placeholder || "")).join(" ")).match(/[^.\\n]*(not connected|isn't connected|\\bcomputers?\\b)[^.\\n]*/gi) ?? []`);
  ok("FL-words", (await words()).length === 0 && await ev(`/lab box: offline/.test(document.querySelector("#who").innerText)`), "a host is a host and is offline, never a computer that isn't connected", await words());
  await ev(`(document.querySelector("#who").click(), true)`);
  ok("FL-ways", await ev(`(() => { const d = document.querySelector("#who-info .who-connect details"); return !!d && !d.open && d.querySelector("summary").textContent === "More ways" && /^Connect sagebrush-agent/.test(d.querySelector("button").textContent); })()`), "a chat's ways to an agent: the terminal's under More ways", await ev(`document.querySelector("#who-info").innerText`));
  await ev(`(document.querySelector("#who").click(), true)`);
  await ev(`(document.querySelector("#threads .thost .thost-name").click(), true)`);
  await seen(`!!document.querySelector("dialog.host-page-dlg[open] .hp-now")`); await sleep(500);
  await shot("window-offline");
  await ev(`([...document.querySelectorAll("dialog.host-page-dlg[open] button")].find((b) => b.textContent === "Memory…").click(), true)`);
  const mem = `(document.querySelector("dialog.win[open] .win-body")?.innerText ?? "")`;
  ok("FL-memory-offline", await seen(`/lab box is offline\\./.test(${mem})`, 5000) && !(await ev(`/No note/.test(${mem})`)), "Memory, its only host offline: says that, and not that there are no notes", await ev(mem));
  await shot("memory-offline");
});
