// ci: web-runner order=612 runner=bun chrome
// A host's chats in the Agents page (page/host-chats.ts), in headless Chromium against the assembled host
// (host/src/main.ts) with the stand-in agents: pairing over loopback from the host's link, then the host's chats
// window: a new chat, a message and its reply drawn as the page draws every chat, Stop and the steer switch while a
// turn runs, a message queued behind a running turn, the model menu (the host's choices), what the agent asked the
// person (ask_person) and its answer, and the chat list per host.
//   CHROME=google-chrome bun web/agents/test-host-chats-page.mjs
import { join } from "node:path";
import { browser } from "./a14-cases.mjs";
import { pairingUrl } from "../../host/src/link/pair-link.ts";
import { startHost } from "../../host/src/main.ts";
import { check, tempHome } from "../../host/test/kit.mjs";

const here = new URL(".", import.meta.url).pathname;
const { ok, done } = check("host-chats-page");
const built = await Bun.build({ entrypoints: [join(here, "test-host-chats-page-entry.ts")], target: "browser", format: "esm", define: { __SB_RELAYS__: "[]" } });
if (!built.success) throw new Error("the test entry didn't build: " + built.logs.join("\n"));
const js = await built.outputs[0].text();
const html = `<!doctype html><html><head><link rel="stylesheet" href="/page.css"></head><body><div class="top"><span class="top-actions"></span></div><script type="module" src="/entry.js"></script></body></html>`;
// (the page's own styles, so the window is laid out as it is on the page)
const page = await Bun.file(join(here, "index.html")).text();
const css = [...page.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => { const p = new URL(r.url).pathname; return p === "/entry.js" ? new Response(js, { headers: { "content-type": "text/javascript" } }) : p === "/page.css" ? new Response(css, { headers: { "content-type": "text/css" } }) : new Response(html, { headers: { "content-type": "text/html" } }); } });
const site = `http://127.0.0.1:${server.port}`;

const home = tempHome();
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const H = startHost({ dir: join(home, "state"), name: "lab box", work: join(home, "work"), port: 0, origins: [site], site, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });

const B = await browser();
const seen = async (P, expr, ms = 10_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
const click = (P, sel) => P.ev(`(document.querySelector(${JSON.stringify(sel)}).click(), true)`);
const type = (P, text) => P.ev(`(() => { const f = document.querySelector(".hc-text"); f.value = ${JSON.stringify(text)}; document.querySelector(".hc-compose").requestSubmit(); return true; })()`);
try {
  const P = await B.tab();
  const n = P.loads;
  await P.send("Page.navigate", { url: site + "/" });
  for (const t = Date.now(); P.loads === n && Date.now() - t < 10_000; ) await new Promise((r) => setTimeout(r, 50));
  await P.until(`window.ready === true`, 10_000);
  const { query } = H.transport.pairing();
  const paired = await P.ev(`t.pair(${JSON.stringify(pairingUrl(site, query))})`);
  ok(paired?.id === H.transport.keys.id, "the page pairs with the host over loopback, from its link", paired);

  // (from the Hosts list: the host's row has Chats)
  await P.ev(`(t.hosts(), true)`);
  ok(await seen(P, `!!document.querySelector(".sb-hosts-list .sb-chats")`, 5000), "H-1: the Hosts list: the paired host, with Chats");
  await click(P, ".sb-hosts-list .sb-chats");
  ok(await seen(P, `!!document.querySelector("dialog.sb-hostchats[open]") && /Chats on lab box/.test(document.querySelector(".sb-hostchats h3").textContent)`), "C-1: the host's chats window opens, named for the host");
  ok(await seen(P, `/No chats on this host yet/.test(document.querySelector(".hc-list").textContent) && document.querySelector(".hc-state").textContent === ""`), "C-2: connected, no chats yet");

  await click(P, ".hc-create");
  ok(await seen(P, `document.querySelectorAll(".hc-item").length === 1 && document.querySelector(".hc-item.on") !== null && !document.querySelector(".hc-compose").hidden`), "C-3: New chat: in the list, shown, with a composer");
  await type(P, "hello host");
  ok(await seen(P, `/stub reply to: hello host/.test(document.querySelector(".hc-log").textContent)`, 15_000), "C-4: a message and the agent's reply, in the chat");
  ok(await seen(P, `/hello host/.test(document.querySelector(".hc-log").textContent) && document.querySelector(".hc-text").value === ""`), "C-5: the person's message is shown, and the composer cleared");

  // ---- a running turn: Stop and the steer switch, a queued message
  await type(P, "slow and long");
  ok(await seen(P, `!document.querySelector(".hc-stop").hidden && !document.querySelector(".hc-steer-l").hidden`, 5000), "R-1: while a turn runs: Stop, and the steer switch");
  await P.ev(`(document.querySelector(".hc-steer").checked = false, true)`);
  await type(P, "queued behind");
  ok(await seen(P, `/stub reply to: queued behind/.test(document.querySelector(".hc-log").textContent)`, 15_000), "R-2: steer off: the message waits, then runs as the next turn");
  await type(P, "slow stop me");
  ok(await seen(P, `!document.querySelector(".hc-stop").hidden`, 5000), "(another slow turn)");
  await click(P, ".hc-stop");
  ok(await seen(P, `document.querySelector(".hc-stop").hidden`, 5000), "R-3: Stop ends the running turn");

  // ---- the model menu: the host's choices
  const models = await P.ev(`[...document.querySelectorAll(".hc-model option")].map((o) => o.value).join()`);
  ok(models === ",opus,sonnet,haiku", "M-1: the model menu: the default, then the host's Claude Code models", models);
  await P.ev(`(() => { const s = document.querySelector(".hc-model"); s.value = "sonnet"; s.dispatchEvent(new Event("change")); return true; })()`);
  ok(await seen(P, `document.querySelector(".hc-model")?.value === "sonnet"`, 5000), "M-2: choosing one sets it on the host (the list shows it)");
  ok((await (async () => { const r = H.chats.list().find((c) => c.model === "sonnet"); return !!r; })()), "M-3: …the host has it for the conversation");

  // ---- ask_person
  const conv = H.chats.list()[0].id;
  await H.tools.call(conv, "ask_person", { question: "Which dataset?" });
  ok(await seen(P, `!document.querySelector(".hc-ask").hidden && /Which dataset\\?/.test(document.querySelector(".hc-ask").textContent)`, 5000), "A-1: what the agent asked is shown above the composer");
  ok(await seen(P, `/needs you/.test(document.querySelector(".hc-list").textContent)`, 5000), "A-2: …and the chat list says it needs the person");
  await type(P, "the 2025 one");
  ok(await seen(P, `document.querySelector(".hc-ask").hidden`, 5000), "A-3: the person's next message answers it");

  // ---- a second chat, the list per host
  await P.ev(`(document.querySelector(".hc-agent").value = "codex", true)`);
  await click(P, ".hc-create");
  ok(await seen(P, `document.querySelectorAll(".hc-item").length === 2 && /Codex/.test(document.querySelector(".hc-item.on").textContent)`), "L-1: a Codex chat beside it, in this host's list");
  const codexModels = await P.ev(`[...document.querySelectorAll(".hc-model option")].map((o) => o.value).join()`);
  ok(codexModels === ",gpt-stub,gpt-stub-mini", "L-2: a Codex chat's model menu: the host's Codex catalog", codexModels);
} finally {
  await B.close();
  H.stop();
  server.stop(true);
}
done();
