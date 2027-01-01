// ci: web-hosts.1 order=60 runner=bun chrome
// The Usage window (web/agents/usage/view.ts, page/usage.ts), in headless Chromium against two assembled hosts
// (host/src/main.ts), one of them too old to say what it used, and with chats of this browser's own: what was paid and,
// never added to it, the API price of what a subscription includes, the bars by day, the models and the chats, for the days and the place chosen; what isn't counted is said; the
// file; opened from the sidebar and from a message's box; nothing kept once signed out. PICS=<folder>: pictures too.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-usage.mjs
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { UsageBook } from "../../host/src/chats/usage-book.ts";
import { ConversationLog } from "../../host/src/chats/log.ts";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { plainBox } from "./plain-box.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 700) : ""}`);
};
const J = JSON.stringify;

// (OpenRouter's public list: what an old turn, whose cost it wasn't asked for, is estimated by)
let lists = 0;
const router = createServer((req, res) => { if (req.url === "/api/v1/models") lists++; res.writeHead(200, { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "application/json" }); res.end(JSON.stringify({ data: [{ id: "tiny/one", name: "One", context_length: 8000, pricing: { prompt: "0.0000001", completion: "0.0000004", input_cache_read: "0.00000001" }, supported_parameters: ["tools"] }] })); });
await new Promise((r) => router.listen(0, "127.0.0.1", r));
let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-usage-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// ---- a host with 40 days of chats in its logs, and one that knows nothing of usage
const home = mkdtempSync(join(tmpdir(), "sb-agents-husage-")), home2 = mkdtempSync(join(tmpdir(), "sb-agents-husage2-")), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const opts = (h, name) => ({ dir: join(h, ".sagebrush-host"), name, home: h, work: join(h, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
const DAY = 86_400_000, realNow = Date.now, NOW = Date.UTC(2026, 11, 24, 12), START = NOW - 60_000;
const OPUS = "claude-opus-5-6", ASTRA = "gpt-6.3-astra", TITLES = ["Porting the old build scripts", "<b>Notes</b> & figures", "Reading group", "Elliptic curves", "Taxes", "Trip", "Kernel tests", "Slides", "A poem", "Sorting mail"];
{
  const chats = join(home, ".sagebrush-host", "chats");
  mkdirSync(chats, { recursive: true });
  let turn = 0;
  for (const [i, title] of TITLES.entries()) {
    const id = `chat${"abcdefghij"[i]}aaaaaaaaaaa`, agent = i % 3 === 2 ? "codex" : "claude", log = new ConversationLog(join(chats, id), { id, agent, title, created: START - 40 * DAY, updated: START, session: `00000000-0000-4000-8000-00000000000${i}`, log: 1, started: true });
    for (let d = 39; d >= 0; d--) {
      if ((d * 7 + i * 3) % 5 > 1 && d) continue;
      Date.now = () => START - d * DAY + i;
      const t = `t${++turn}`, size = (i === 0 ? 6 : 1) * (1 + ((d * 13 + i) % 7)), say = (event) => log.append("turn.event", { turn_id: t, agent, event });
      say({ type: "turn_started" });
      say({ type: "turn_usage", usage: { input_tokens: 1000 * size, output_tokens: 400 * size }, paid: agent === "claude" ? "plan" : "key", models: agent === "claude"
        ? [{ model: OPUS, effort: "medium", input_tokens: 1000 * size, cache_read_tokens: 90_000 * size, cache_write_tokens: 4000 * size, output_tokens: 400 * size, cost_usd: 0.25 * size }, { model: "claude-haiku-5-5", by: "subagent", input_tokens: 500, output_tokens: 90, cost_usd: 0.002 }]
        : [{ model: ASTRA, effort: "high", input_tokens: 3000 * size, cache_read_tokens: 20_000 * size, output_tokens: 900 * size, est_usd: 0.1 * size, prices: "2026-12-24" }] });
      say({ type: "turn_finished", outcome: "completed" });
    }
    Date.now = realNow;
    log.close?.();
  }
  // (and one whose log can't be read, so the host doesn't open it: its closed chunk is a folder)
  const torn = new ConversationLog(join(chats, "chattornaaaaaaaa"), { id: "chattornaaaaaaaa", agent: "claude", title: "Old proofs", created: START - 50 * DAY, updated: START - 50 * DAY, session: "00000000-0000-4000-8000-0000000000ff", log: 1, started: true });
  torn.append("turn.event", { turn_id: "t0", agent: "claude", event: { type: "turn_finished", outcome: "completed" } }); torn.close();
  const [chunk] = readdirSync(join(chats, "chattornaaaaaaaa", "chunks"));
  rmSync(join(chats, "chattornaaaaaaaa", "chunks", chunk)); mkdirSync(join(chats, "chattornaaaaaaaa", "chunks", chunk));
}
const H = startHost({ ...opts(home, "lab box"), port: 0 });
// (one from before the host said what it used: without those verbs)
const register = VerbTable.prototype.register;
VerbTable.prototype.register = function (v) { if (!v.name.startsWith("usage.")) register.call(this, v); };
const H2 = startHost({ ...opts(home2, "old mac"), port: 0 });
VerbTable.prototype.register = register;
/** how often a page asked a host for what its own window shows */
let askedFacts = 0;
const callVerb = VerbTable.prototype.call;
VerbTable.prototype.call = function (name, ...a) { if (name === "host.facts") askedFacts++; return callVerb.call(this, name, ...a); };
/** a chat's turn begins, as pages hear it: with the sign-ins on show they ask which one is in use */
const begins = async () => { const n = askedFacts; H.transport.notify("chat.event", { conversation: "chatnowhereaaaaa", event: { method: "turn.event", params: { event: { type: "turn_started" } } } }); await sleep(1500); return askedFacts - n; };
let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0, exceptions = [];
  const waiting = new Map();
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(J({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(J({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch { return false; } };
  await send("Runtime.enable"); await send("Page.enable"); await plainBox(send);
  const size = (width, height, mobile = false) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
  await size(1280, 900);
  const downs = join(home, "downs"); mkdirSync(downs);
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downs });
  const go = async (url) => { await send("Page.navigate", { url }); await sleep(300); await until(`document.readyState === "complete" && !!document.querySelector("#editor .mb, #editor textarea")`); await sleep(300); };
  const shot = async (name) => { if (process.env.PICS) writeFileSync(join(process.env.PICS, `${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const D = "dialog.win", text = (q) => ev(`(document.querySelector(${J(q)})?.innerText ?? "")`), press = (k) => ev(`(document.querySelector(${J(`${D} [data-key="${k}"]`)})?.click(), true)`);
  const PAID = `${D} .use-sum.paid .use-big`, API = `${D} .use-sum.api .use-big`;
  const big = (re, ms, q = API) => seen(`${re}.test(document.querySelector("${q}")?.innerText ?? "") && ![...document.querySelectorAll("${D} .use-not")].some((x) => /adding up/.test(x.innerText))`, ms);
  const table = (c) => ev(`[...document.querySelectorAll("${D} .use-table.${c} tbody tr")].map((r) => [...r.cells].map((x) => x.innerText.trim()))`);
  const pick = (v) => ev(`(() => { const s = document.querySelector("${D} .use-place"); s.value = ${J(v)}; s.dispatchEvent(new Event("change")); return true; })()`);
  const money = (s) => Number(s.replace(/[^0-9.]/g, ""));

  const line = () => text(`${D} .use-line`), arrow = async (key) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code: key }); };
  // Keep the fixture and the page on one clock, independent of the test runner's time zone.
  const clock = (at = NOW) => ev(`(Date.now = () => ${at}, true)`);
  const zone = (timezoneId) => send("Emulation.setTimezoneOverride", { timezoneId });
  await zone("UTC");
  // ---- this browser's own chats: one of a model here, one with a cost
  await go(`${origin}/agents/?speed=20&setup=1`);
  const own = (id, title, agent, models, more) => ({ id, title, entries: [{ kind: "user", id: `u-${id}`, text: "hello", time: START - 1000 }, { kind: "turn", turn_id: `t-${id}`, state: "completed", outcome: "completed", parts: [], tools: {}, attention: {}, started: START - 900, finished: START, agent, usage: { input_tokens: 5, output_tokens: 5 }, models, ...more }], artifacts: [], applied_seq: 0 });
  const threads = [own("t-free", "Here and free", "Open model", [{ model: "qwen3-4b", from: "browser", input_tokens: 2000, output_tokens: 300 }], { usage: { input_tokens: 5, output_tokens: 5, prefill_tps: 800, decode_tps: 40 } }), own("t-odd", "An odd model", "Codex", [{ model: "made-up-9", input_tokens: 700, output_tokens: 77 }], { paid: "plan" }),
    own("t-open", "On OpenRouter", "Open model", [{ model: "tiny/one", from: "openrouter", input_tokens: 1e6, output_tokens: 1e5, cost_usd: 0.31 }]), own("t-before", "From before", "Open model", [{ model: "tiny/one", from: "openrouter", input_tokens: 2e6, cache_read_tokens: 1e6, output_tokens: 1e6 }]), { id: "t-none", title: "Nothing in it", entries: [], artifacts: [], applied_seq: 0 }];
  await ev(`(localStorage.clear(), sessionStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);
  await go(`${origin}/agents/?speed=20&next=1`);
  ok("US-none", await ev(`document.querySelector("#usage-btn").hidden`), "nothing used and no host: no button");
  await go("about:blank").catch(() => {});
  await go(`${origin}/agents/connect/`).catch(() => {});
  await ev(`(localStorage.setItem("sagebrush-agents-preview-v1", ${J(J({ threads, current: "t-before" }))}), localStorage.setItem("sb-open-model-openrouter", "http://127.0.0.1:${router.address().port}/api/v1"), true)`);
  await go(`${origin}/agents/?speed=20&next=2&chat=t-before`);
  const summary = "#log details[data-k='meta:tokens'] > summary";
  await until(`document.querySelector("${summary}")?.getBoundingClientRect().height > 0`);
  exceptions = [];
  ok("US-button", await seen(`!document.querySelector("#usage-btn").hidden`), "with chats that used something: the button beside Agents");
  ok("US-lazy", !(await ev(`performance.getEntriesByType("resource").some((x) => x.name.includes("/agents/usage.js"))`)), "its file isn't fetched before it's opened");
  await clock();
  await ev(`(document.querySelector("#usage-btn").click(), true)`);
  ok("US-own", await big("/^Not known$/") && !(await ev(`!!document.querySelector("${D} .use-place")`)), "no host: only this browser's, and no place to choose", await text(D));
  // (0.31 as it was charged, and 2 at $0.10, 1 at $0.01 and 1 at $0.40 a million by the list, asked for once: $0.61)
  ok("US-own-paid", (await big("/^About \\$0\\.92$/", 10000, PAID)) && /^OpenRouter; \$0\.61 of it an estimate$/.test(await text(`${D} .use-sum.paid .use-sub`)) && lists === 1, "what OpenRouter charged, and an old turn it didn't say it of: an estimate by its list, called one", [await text(D), lists]);
  const models0 = await table("models");
  ok("US-own-models", models0.some((r) => /qwen3-4b in this browser/.test(r[0]) && r[4] === "free") && models0.some((r) => r[0] === "made-up-9" && r[4] === "–" && r[5] === "not known") && models0.some((r) => /^tiny\/one OpenRouter/.test(r[0]) && r[4] === "≈$0.92" && r[5] === "–") && /777 tokens aren't in the cost/.test(await text(D)), "a model in the browser is free; one with no price is said to have none, with its tokens", [models0, await text(`${D} .use-note`)]);
  const ownChats = await table("chats");
  ok("US-own-estimates", ownChats.some((r) => r[0] === "From before" && r[2] === "≈$0.61") && ownChats.some((r) => r[0] === "On OpenRouter" && r[2] === "$0.31"),
    "the price list gives an estimate, only the amount reported by OpenRouter is exact", ownChats);
  // The box was drawn before the window asked for the list. It must now show the same estimate, without a reload.
  await press("close");
  await until(`!document.querySelector("${D}")`);
  await ev(`(document.querySelector("${summary}").click(), true)`);
  const estimated = `[...document.querySelectorAll("#log details[open] .use-box dt")].some((label) =>
    label.innerText === "Paid" && label.getBoundingClientRect().height > 0 &&
    label.nextElementSibling?.innerText === "about $0.61" && label.nextElementSibling.getBoundingClientRect().height > 0)`;
  ok("US-window-first", await seen(estimated, 3000) && lists === 1,
    "opening Usage first updates the already drawn message box with one price lookup", [await text("#log details[open] .use-box"), lists]);
  await ev(`(document.querySelector("#usage-btn").click(), true)`);
  await until(`!!document.querySelector("${D}[open] .use-big")`);
  await press("chat /t-free");
  ok("US-own-open", await seen(`!document.querySelector("${D}") && /Here and free/.test(document.querySelector("header")?.innerText + document.querySelector("#threads .on, #threads [aria-current]")?.innerText)`), "a chat's title opens it", await text("header"));
  // (what the time and the tokens open lies over the page: every piece of the line, and what's under it, stays where it was)
  const pieces = `[...document.querySelectorAll("#log .status.done > *, #log .status.done summary")].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 10) / 10).join(); }).concat(document.querySelector("#log").scrollHeight)`;
  const opened = async (k) => {
    const was = await ev(pieces);
    await ev(`(document.querySelector("#log details[data-k='${k}'] > summary").click(), true)`); await sleep(150);
    const now = await ev(pieces), box = await ev(`(() => { const r = document.querySelector("#log details[data-k='${k}']").lastElementChild.getBoundingClientRect(), l = document.querySelector("#log").getBoundingClientRect(), s = document.querySelector("#log details[data-k='${k}'] summary").getBoundingClientRect(); return { inside: r.left >= l.left && r.right <= l.right && r.top >= l.top && r.bottom <= l.bottom, clear: r.top >= s.bottom - 1 || r.bottom <= s.top + 1, high: r.height > 20 }; })()`);
    return { same: J(was) === J(now), count: was.length, was, now, ...box };
  };
  const over = [];
  for (const height of [900, 600]) {
    await send("Emulation.setDeviceMetricsOverride", { width: 1200, height, deviceScaleFactor: 1, mobile: false }); await sleep(200);
    // (the low window: the line at the end of a long chat, no room under it)
    await ev(`(document.querySelector("#log .turn").style.paddingTop = "${height < 900 ? 700 : 0}px", document.querySelector("#log").scrollTop = 1e6, true)`); await sleep(100);
    for (const k of ["meta:time", "meta:tokens"]) {
      const o = await opened(k); await shot(`box-${height}-${k.slice(5)}`);
      const at = await ev(`(() => { const r = document.querySelector("#log").getBoundingClientRect(); return [r.x + 30, r.y + r.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button: "left", clickCount: 1 });
      over.push({ height, k, ...o, up: await ev(`!!document.querySelector("#log details.meta.over")`), shut: await seen(`!document.querySelector("#log details[data-k='${k}'][open]")`, 2000) });
    }
  }
  ok("US-box-over", over.every((o) => o.same && o.count > 5 && o.inside && o.clear && o.high && o.shut && o.up === o.height < 900), "the time's and the tokens' boxes lie over the page, in sight, over their line where there's no room under it, and the line where it was; a press elsewhere shuts them", over.map(({ was, now, ...o }) => (o.same ? o : { ...o, was, now })));
  await ev(`(document.querySelector("#log .turn").style.paddingTop = "", true)`);
  await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  // (from a message's box)
  await ev(`(document.querySelector("#log details[data-k='meta:tokens'] > summary").click(), true)`);
  await ev(`(document.querySelector("#log .use-box .use-all").click(), true)`);
  ok("US-box", await seen(`!!document.querySelector("${D}[open] .use-big")`), "All usage, in the box a click on a message's tokens opens, opens it too");
  await press("close");
  // (the box of the old turn itself, the list forgotten: asked for as it's opened, and the box drawn again, open still)
  await ev(`(localStorage.removeItem("sb-open-model-prices-v1"), true)`);
  await go(`${origin}/agents/?speed=20&next=3&chat=t-before`);
  await until(`!!document.querySelector("#log details[data-k='meta:tokens'] > summary")`);
  await ev(`(document.querySelector("#log details[data-k='meta:tokens'] > summary").click(), true)`);
  ok("US-box-old", await seen(`/Paid\\s+about \\$0\\.61[\\s\\S]*An estimate: OpenRouter didn't say what it charged, so it's by its prices of /.test(document.querySelector("#log details[open] .use-box")?.innerText ?? "")`), "an old turn's own box: the same estimate", await text("#log .use-box"));
  await shot("box-old");

  // Keep the window open as each midnight passes. The browser's only usage was Dec 24 in both zones.
  await until(`!document.querySelector("${D}")`);
  const midnight = Date.UTC(2026, 11, 25);
  for (const [where, offset] of [["America/Los_Angeles", -8], ["Asia/Tokyo", 9]]) {
    await zone(where);
    const local = midnight - offset * 3_600_000;
    for (const today of [true, false]) {
      const samples = [];
      for (const edge of [midnight, local]) {
        await clock(edge - 300);
        await ev(`(document.querySelector("#usage-btn").click(), true)`);
        await until(`!!document.querySelector("${D}[open] .use-big")`);
        await press(today ? "range today" : "range 7");
        const read = async () => {
          if (today) return ev(`[...document.querySelectorAll("${D} .use-big")].map((x) => x.innerText).join(" / ")`);
          await ev(`(document.querySelector("${D} .use-plot").focus(), true)`);
          await arrow("End"); const last = await line();
          await arrow("ArrowLeft"); const previous = await line();
          return [last, previous].join(" / ");
        };
        const before = await read();
        await clock(edge + 300);
        await sleep(450);
        const after = await read();
        samples.push({ before, after });
        await press("close"); await until(`!document.querySelector("${D}")`);
      }
      const used = today ? /^About \$0\.92 \/ Not known$/ : /^Dec 24: paid about \$0\.92, some not known, .*tokens \/ Dec 23: nothing$/;
      const empty = today ? /^Nothing used$/ : /^Dec 25: nothing \/ Dec 24: paid about \$0\.92, some not known, .*tokens$/;
      const utcDay = offset < 0 ? used : empty;
      ok(today ? "US-midnight-today" : "US-midnight-arrows", utcDay.test(samples[0].before) && utcDay.test(samples[0].after) &&
        used.test(samples[1].before) && empty.test(samples[1].after), `${where}: ${today ? "Today" : "the last two bars"} change at local midnight only`, samples);
    }
  }
  await zone("UTC");

  // Exercise the built Usage window with a charge-only day, an older host without a split and
  // a host that could price its OpenRouter tokens but not the searches.
  await clock();
  const turn = (chat, model, paid, at = START - DAY) => ({ chat, agent: "x", at, event: { models: [model], paid } });
  const localTurns = [
    turn("charge", { model: "tiny/one", from: "openrouter", input_tokens: 0, output_tokens: 0, cost_usd: 0.03 }, "", START),
    turn("unknown", { model: "z/unknown", from: "openrouter", input_tokens: 10_000, output_tokens: 1000 }),
    turn("both", { model: "other", input_tokens: 1, cost_usd: 0.03 }),
    turn("both", { model: "other", input_tokens: 1, cost_usd: 0.02 }, "plan"),
  ];
  const day = { day: "2026-12-24", agent: "x", model: "z/one", src: "openrouter", paid: "", input: 1 };
  const search = { ...day, usd: 0.14, guess: 0.14, missingSearches: 2 };
  const answers = {
    legacy: { days: [{ ...day, usd: 0.2 }, { ...day, src: "", paid: "plan", usd: 0.4 }], chats: [{ chat: "mixed", usd: 0.6, input: 2 }] },
    recent: { days: [search], chats: [{ chat: "search", spent: search.usd, ...search }], split: true, byPayment: true },
  };
  await ev(`(async () => {
    const { openUsage, mountUsage } = await import("${origin}/agents/usage.js"), answers = ${J(answers)};
    const usage = openUsage({
      hosts: () => Object.keys(answers).map((id) => ({ id, name: id })),
      link: ({ id }) => ({ client: { call: async (method) => ({ result: method === "usage.get"
        ? { ...answers[id], more: 0, first: ${START} }
        : { rows: answers[id].days.map((r) => ({ ...r, chat: answers[id].chats[0].chat })), next: null } }) } }),
      mine: () => ${J(localTurns)}, changed: () => view.changed(),
    });
    const view = mountUsage({ usage, computers: { hosts: () => [], link: () => ({}), open: async () => false }, title: (_, chat) => chat, openChat() {}, subs: () => [] });
    view.open();
  })()`);
  const lastDay = async () => {
    await ev(`document.querySelector("${D} .use-plot")?.focus()`);
    await arrow("End");
    return line();
  };
  await pick("legacy");
  const legacy = await table("chats");
  ok("US-old-split", (await text(PAID)) === "$0.20" && (await text(API)) === "About $0.40" &&
    legacy.some((r) => r[0].includes("split unknown") && !r.join().includes("$0.60")),
    "older host with a mixed chat shows separate totals and flags the unknown split", legacy);
  await pick("recent");
  const searchDay = await lastDay();
  ok("US-search-bound", (await text(PAID)) === "At least $0.14" && searchDay.includes("paid at least $0.14") &&
    (await table("models"))[0]?.[4] === "at least ≈$0.14" && (await table("chats"))[0]?.[2] === "at least ≈$0.14",
    "unpriced searches make the paid estimate a lower bound everywhere", [searchDay, await text(D)]);
  await pick("");
  const localChats = await table("chats"), localModels = await table("models");
  ok("US-no-price", [localChats, localModels].every((l) => l.some((r) => r[0].includes("unknown") && r.at(-2) === "not known" && r.at(-1) === "–")),
    "unpriced OpenRouter tokens are unknown under Paid for the model and chat", [localChats, localModels]);
  ok("US-no-method", (await text(API)) === "About $0.02" && (await text(`${D} .use-head`)).includes("Payment unknown · $0.03") &&
    [localChats, localModels].every((l) => l.some((r) => r[0].includes("Payment unknown · $0.03") && r.at(-1) === "$0.02")),
    "only explicit subscription use contributes to API price", await text(D));
  const chargeDay = await lastDay();
  await press("range today");
  ok("US-charge", chargeDay.includes("paid $0.03, 0 tokens") && (await text(PAID)) === "$0.03" && (await table("chats"))[0]?.[2] === "$0.03" &&
    await ev(`document.querySelector('${D} [data-key="csv"]').disabled === false`),
    "a charge with no token counts appears in Usage and can be downloaded", [chargeDay, await text(D)]);
  await press("range 7"); await pick("*");
  await press("csv");
  let sample;
  for (let i = 0; i < 100 && !sample; i++) { sample = readdirSync(downs).find((f) => f.endsWith(".csv")); await sleep(50); }
  const sampleRows = sample ? readFileSync(join(downs, sample), "utf8").split("\r\n").map((r) => r.split(",")) : [];
  ok("US-payment-file", sampleRows[0]?.[18] === "US dollars with unknown payment method" &&
    sampleRows.some((r) => r[2] === "both" && r[7] === "unknown" && r[14] === "0" && r[16] === "0" && r[18] === "0.03") &&
    sampleRows.some((r) => r[2] === "both" && r[7] === "plan" && r[16] === "0.02") &&
    sampleRows.some((r) => r[2] === "charge" && r[14] === "0.03") &&
    sampleRows.some((r) => r[2] === "search" && r[15] === "0.14" && r[19] === "2" && r[20] === "at least"),
    "CSV separates unknown payments and distinguishes a lower bound from a complete estimate", sampleRows);
  if (sample) rmSync(join(downs, sample));
  await press("close"); await until(`!document.querySelector("${D}")`);

  // ---- with the hosts
  for (const h of [H, H2]) {
    await go(`${origin}/agents/?speed=20&p=${h === H ? 1 : 2}#${h.transport.pairing().query}`);
    await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000); await ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
    await until(`[...document.querySelectorAll("#threads .thost")].some((x) => /${h === H ? "lab box" : "old mac"}/i.test(x.innerText) && x.querySelector(".conn.on"))`, 15000);
  }
  await clock();
  await ev(`(document.querySelector("#usage-btn").click(), true)`);
  ok("US-cost", await big("/^(About|At least) \\$\\d/"), "the API price, over all of them", await text(D));
  await until(`document.querySelectorAll("${D} .use-table.chats tbody tr").length > 5`).catch(() => {});
  await shot("usage-week");
  ok("US-unread", /Not all counted: lab box couldn't read one chat\./.test(await text(`${D} .use-not`)), "a chat whose log can't be read there: said to be not counted", await text(`${D} .use-not`));
  ok("US-old", /Not counted: old mac runs an older Sagebrush/.test(await text(`${D} .use-not`)), "a host too old to say: named as not counted", await text(`${D} .use-not`));
  const sub = [await text(`${D} .use-sum.paid`), await text(`${D} .use-sum.api`)];
  ok("US-paid", /^Paid\s+About \$[\d.]+\s+Your API keys about \$[\d.]+, OpenRouter about \$0\.92; \$[\d.]+ of it an estimate$/.test(sub[0]) && /^API price\s+(About|At least) \$[\d.]+\s+Of what your subscriptions include$/.test(sub[1]), "two totals: what was paid, and by what; and the API price of what a subscription includes", sub);
  const cols = () => ev(`document.querySelectorAll("${D} .use-col").length`), bar = () => ev(`[...document.querySelectorAll("${D} .use-bar")].map((b) => b.getBoundingClientRect().height)`), bars2 = () => ev(`[...document.querySelectorAll("${D} .use-col")].filter((c) => [...c.children].filter((b) => b.getBoundingClientRect().height > 2).length === 2).length`);
  ok("US-bars", (await cols()) === 7 && (await bar()).filter((h) => h > 2).length >= 5, "a bar per day", await bar());
  ok("US-bars-two", (await bars2()) >= 2 && (await ev(`[...document.querySelectorAll("${D} .use-key")].map((x) => x.innerText).join()`)) === "Paid,API price", "…two, side by side, on a day with both, named over them", await bars2());
  const m = await table("models"), c = await table("chats"), total = money(await text(API)), paid = money(await text(PAID));
  const come = (l, i) => l.reduce((s, r) => s + (/\$/.test(r[i]) ? money(r[i]) : 0), 0);
  ok("US-models", m[0][0] === "Opus 5.6" && m.some((r) => r[0] === "GPT-6.3-Astra") && m.some((r) => r[0] === "Haiku 5.5") && Math.abs(come(m, 5) - total) < 0.03 && Math.abs(come(m, 4) - paid) < 0.03, "by model, the dearest first; each column comes to its own total", [m, total, paid]);
  ok("US-chats", c.length === 8 && c[0][0] === TITLES[0] && c[0][1] === "lab box" && c.every((r) => r.length === 5), "the chats that used most, with where they are", c);
  await press("all chats");
  const every = await table("chats");
  ok("US-all", every.length === 14 && every.some((r) => r[0] === TITLES[1]) && Math.abs(come(every, 4) - total) < 0.07 && Math.abs(come(every, 3) - paid) < 0.07 && !(await ev(`!!document.querySelector("${D} .use-table b")`)), "…all of them, a title as text; they come to the whole too", every.length);
  // (the keyboard's way through the bars)
  await ev(`(document.querySelector("${D} .use-plot").focus(), true)`);
  const l0 = await line(); await arrow("End"); const l1 = await line(); await arrow("ArrowLeft"); const l2 = await line();
  ok("US-arrows", /^Cost per day\s+Paid\s*API price$/.test(l0) && /^[A-Z][a-z]{2} \d+: paid about \$[\d.]+, API price \$[\d.]+, .*tokens$/.test(l1) && l2 !== l1 && /: (paid|API|nothing)/.test(l2), "each day by the arrow keys, in words", [l0, l1, l2]);
  const top = () => ev(`(() => { const r = document.querySelector("${D} .use-plot").getBoundingClientRect(); return r.top; })()`), t0 = await top();
  const p = await ev(`(() => { const r = document.querySelectorAll("${D} .use-col")[3].getBoundingClientRect(); return [r.x + r.width / 2, r.y + 5]; })()`);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: p[0], y: p[1] });
  ok("US-hover", (await seen(`/^[A-Z][a-z]{2} \\d+: /.test(document.querySelector("${D} .use-line").innerText)`)) && (await top()) === t0, "…and by the pointer; nothing moves");

  // ---- other days, another place
  await press("range 30"); await big("/\\$/");
  await until(`document.querySelectorAll("${D} .use-col").length === 30`).catch(() => {});
  await shot("usage-month");
  ok("US-30", (await cols()) === 30 && money(await text(API)) > total, "30 days: more bars, and more");
  await press("range all"); await until(`document.querySelectorAll("${D} .use-col").length === 40`).catch(() => {});
  ok("US-every", (await cols()) === 40, "all of it, from the first day there was any", await cols());
  await press("range today"); await until(`!document.querySelector("${D} .use-col")`).catch(() => {});
  ok("US-today", (await cols()) === 0 && await big("/\\$/"), "today alone: no bars");
  await press("range 7"); await big("/\\$/");
  await pick("");
  ok("US-place", (await big("/^Not known$/")) && (await table("chats")).every((r) => r.length === 4), "this browser alone", await text(D));
  await pick("*"); await big("/\\$/");

  // ---- the file
  await press("csv");
  ok("US-file-said", await seen(`/^\\d+ rows in usage-.*csv/.test(document.querySelector("${D} .win-said").innerText)`), "Download says what's in it", await text(`${D} .win-said`));
  let file; for (let i = 0; i < 100 && !file; i++) { file = readdirSync(downs).find((f) => f.endsWith(".csv")); await sleep(50); }
  const rows = file ? readFileSync(join(downs, file), "utf8").trim().split("\r\n") : [];
  ok("US-file", rows[0]?.startsWith("day,place,chat,title,agent,model") && [[16, total], [14, paid]].every(([i, x]) => Math.abs(rows.slice(1).reduce((s, r) => s + Number(r.split(",").at(i)), 0) - x) < 0.02) && rows.some((r) => r.includes(",Here and free,")) && rows.some((r) => r.includes(",lab box,")), "…each day, chat and model, what was paid and the API price each coming to the same", [rows.length, rows[1], total, paid]);

  // (another computer of the same name: a chat's title is still found)
  const called = (from, to) => ev(`(() => { for (const k of Object.keys(localStorage)) if (localStorage[k].includes(${J(H2.transport.keys.id)}) && localStorage[k].includes(${J(`"${from}"`)})) { const l = JSON.parse(localStorage[k]); for (const r of l) if (r.id === ${J(H2.transport.keys.id)}) r.name = ${J(to)}; localStorage[k] = JSON.stringify(l); return true; } return false; })()`);
  const named = await called("old mac", "lab box");
  await press("range today"); await big("/\\$/"); await press("range 7"); await big("/\\$/");
  const both = await seen(`[...document.querySelectorAll("${D} .use-place option")].filter((x) => x.innerText === "lab box").length === 2`);
  for (const f of readdirSync(downs)) rmSync(join(downs, f));
  await press("csv");
  let file2; for (let i = 0; i < 100 && !file2; i++) { file2 = readdirSync(downs).find((f) => f.endsWith(".csv")); await sleep(50); }
  const its = file2 ? readFileSync(join(downs, file2), "utf8").split("\r\n").filter((r) => r.includes(",lab box,chata")) : [];
  ok("US-file-names", named && both && its.length > 0 && its.every((r) => r.includes(TITLES[0])), "two computers of one name: the file has the chats' titles all the same", [named, both, its.slice(0, 2)]);
  await called("lab box", "old mac"); await press("range today"); await big("/\\$/"); await press("range 7"); await big("/\\$/");

  // At midnight the browser has its new sum before the computer replies.
  await press("close"); await until(`!document.querySelector("${D}")`);
  await clock(midnight - 300);
  await ev(`(document.querySelector("#usage-btn").click(), true)`);
  await big("/\\$/");
  const get = UsageBook.prototype.get;
  let release;
  const wait = new Promise((done) => { release = done; });
  UsageBook.prototype.get = async function (a) { await wait; return get.call(this, a); };
  await clock(midnight + 300);
  await big("/^Not known$/", 4000);
  const partial = await text(`${D} .use-head`);
  UsageBook.prototype.get = get; release();
  ok("US-partial", /Paid\s+About \$0\.92/.test(partial) && /API price\s+Not known/.test(partial) && /waiting/i.test(partial) && await big("/\\$/") && !/waiting/i.test(await text(`${D} .use-head`)), "a partial total says a computer has yet to answer until it does", partial);

  // A host's new totals arrive after the change of day. Keep using the arrows without refocusing the chart.
  await press("close"); await until(`!document.querySelector("${D}")`);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
  await clock(midnight - 300);
  await ev(`(document.querySelector("#usage-btn").click(), true)`);
  await big("/\\$/"); await pick(H.transport.keys.id);
  await ev(`(document.querySelector("${D} .use-plot").focus(), true)`);
  await arrow("End"); const last = await line();
  await clock(midnight + 300);
  const rolled = await seen(`document.querySelector("${D} .use-line")?.innerText === "Dec 25: nothing"`, 4000);
  await arrow("End"); const next = await line();
  await arrow("ArrowLeft"); const prev = await line();
  ok("US-midnight-host", rolled && /^Dec 24: paid about \$[\d.]+, API price \$[\d.]+, .*tokens$/.test(last) && next === "Dec 25: nothing" && prev === last, "the chart keeps keyboard focus as the computer answers for the new day", [last, next, prev]);
  await pick("*");

  // ---- only a computer has turns without a cost: the list is asked for them too, once
  await go("about:blank").catch(() => {}); await go(`${origin}/agents/connect/`).catch(() => {});
  await ev(`(localStorage.removeItem("sb-open-model-prices-v1"), localStorage.setItem("sagebrush-agents-preview-v1", ${J(J({ threads: threads.filter((t) => t.id !== "t-before"), current: "t-free" }))}), true)`);
  await go(`${origin}/agents/?speed=20&next=4&chat=t-free`);
  await until(`[...document.querySelectorAll("#threads .thost")].some((x) => /lab box/i.test(x.innerText) && x.querySelector(".conn.on"))`, 15000);
  await clock();
  const lists0 = lists, theirs = { model: "tiny/one", input: 1e6, output: 1e6, none: 2e6 };
  UsageBook.prototype.get = () => ({ days: [{ day: "2026-12-24", agent: "open", src: "openrouter", paid: "", ...theirs }], chats: [{ chat: "chataaaaaaaaaaaa", ...theirs, paidNone: 2e6, unpriced: [theirs] }], more: 0, first: START, split: true, byPayment: true });
  await ev(`(document.querySelector("#usage-btn").click(), true)`);
  await until(`!!document.querySelector("${D} .use-place")`); await pick(H.transport.keys.id);
  // (1 at $0.10 and 1 at $0.40 a million)
  ok("US-host-list", (await big("/^About \\$0\\.50$/", 10000, PAID)) && lists === lists0 + 1, "a computer's turns that no price was known for get their estimate, the browser having none of its own to price", [await text(D), lists - lists0]);
  UsageBook.prototype.get = get;
  await pick("*"); await press("range 30"); await press("range 7");
  await until(`document.querySelectorAll("${D} .use-table.chats tbody tr").length > 5`);
  // (open over more days than its range, and nothing used: it goes on, without the chart)
  const had = await cols(), thrown = exceptions.length;
  await clock(NOW + 8 * DAY); await pick(H.transport.keys.id); await pick("*"); await sleep(200);
  ok("US-days-later", had === 7 && (await cols()) === 0 && await ev(`document.querySelector("${D} .use-place").value === "*" && !!document.querySelector("${D} .use-subs")`) && exceptions.length === thrown, "left open till none of the days it knows is in its range: it is drawn all the same", { had, now: await cols(), exceptions: exceptions.slice(thrown, thrown + 2) });
  await clock();

  // ---- how much of the subscriptions is used, as the host was told it
  {
    const S = `[...document.querySelectorAll("${D} .use-subscription")].map((x) => x.innerText.replace(/\\s+/g, " ").trim())`, at = Math.floor(Date.now() / 1000);
    ok("US-subs-none", await seen(`${S}.length >= 2 && ${S}.every((x) => /Not known until its first message/.test(x))`), "each subscription of the hosts, with nothing said of it yet: not 0%", await ev(S));
    // (all the time there was: the real day may be more than a week after the last one of these chats)
    await press("range all"); await until(`document.querySelectorAll("${D} .use-table.chats tbody tr").length > 5`);
    await clock(at * 1000); // (the host says when these reset by the real clock)
    await sleep(500); const facts0 = askedFacts;
    H.accounts.report("claude", "default", { rateLimitType: "five_hour", utilization: 0.42, resetsAt: at + 14 * 60 + 20 }); H.accounts.report("claude", "default", { status: "rejected", rateLimitType: "seven_day", resetsAt: at + 48 * 3600 });
    ok("US-subs", await seen(`${S}.some((x) => /^Claude Code lab box's own .*5-hour 42% resets in 14 minutes At its limit until .* Updated just now$/.test(x))`), "…as the host is told more, the window says it: its 5 hours, their reset, the limit (its week is told above)", await ev(S));
    ok("US-subs-told", askedFacts === facts0, "…from what it was told: the page asked for nothing", [facts0, askedFacts]);
    const open = await begins(); ok("US-subs-asks", open > 0, "a turn begins with the window open: the page asks which sign-in is in use", open);
    await ev(`(document.querySelector("${D} .use-subs").scrollIntoView({ block: "center" }), true)`); await shot("usage-subs-1280-light");
    await size(390, 800, true); await ev(`(document.documentElement.dataset.theme = "dark", document.querySelector("${D} .use-subs").scrollIntoView({ block: "center" }), true)`); await sleep(300); await shot("usage-subs-390-dark");
    ok("US-subs-phone", await ev(`document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("${D} .lim *")].every((x) => { const r = x.getBoundingClientRect(); return !r.width || (r.right <= innerWidth && x.scrollWidth <= x.clientWidth + 1); })`), "on a phone all of it can be read");
    ok("US-subs-even", await ev(`new Set([...document.querySelectorAll("${D} .use-subscription .lim-heard")].map((x) => Math.round(x.closest(".use-subscription").getBoundingClientRect().bottom - x.getBoundingClientRect().bottom))).size === 1`), "…and what isn't known yet leaves no empty space: the last line is as far from the next entry in all");
    await ev(`(delete document.documentElement.dataset.theme, true)`); await size(1280, 900); await clock();
  }

  // ---- a phone
  await size(390, 800, true); await sleep(300);
  await shot("usage-phone");
  ok("US-phone", await ev(`document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("${D} .use-table, ${D} .use-plot, ${D} .use-filters")].every((x) => { const r = x.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 0.5; })`), "on a phone all of it fits");
  await size(1280, 900);

  // ---- a host's chat, opened from it; one away
  await press(`chat ${H.transport.keys.id}/chataaaaaaaaaaaa`);
  ok("US-open", await seen(`!document.querySelector("${D}") && [...document.querySelectorAll("#threads .on, #threads [aria-current]")].some((x) => x.innerText.includes(${J(TITLES[0])}))`), "a host's chat opens too", await text("#threads .on"));
  const shut = await begins(); ok("US-subs-shut", shut === 0, "…and with the window closed it asks no more as turns begin", shut);
  await H.stop();
  await seen(`![...document.querySelectorAll("#threads .thost")].some((x) => /lab box/i.test(x.innerText) && x.querySelector(".conn.on"))`, 15000);
  await clock();
  await ev(`(document.querySelector("#usage-btn").click(), true)`);
  ok("US-away", await seen(`/lab box isn't connected/.test(document.querySelector("${D} .use-not")?.innerText ?? "")`, 30000), "one that's away: said, beside what is known", await text(`${D} .use-not`));
  await shot("usage-away");
  ok("US-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  for (const h of [H, H2]) try { h.stop(); } catch {}
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL"); router.close();
  await sleep(200);
  for (const d of [profile, home, home2]) rmSync(d, { recursive: true, force: true });
}
process.exit(code);
