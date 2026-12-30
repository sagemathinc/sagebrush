// How long a chat on a host takes to open, by its length, in the Agents page in headless Chromium: 200, 5,000 and 50,000
// events, on a computer near its host and at a phone's speed. Not a test: it prints a table.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/bench-host-long.mjs   (N=200,5000: only those)
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chatId, filler, synthChat } from "../../host/test/synth-chats.mjs";
import { hostPage } from "./host-page-kit.mjs";

const SIZES = (process.env.N ?? "200,5000,50000").split(",").map(Number), PER = 17, WAIT = Number(process.env.WAIT ?? 120_000);
const WAYS = [{ name: "computer", ms: 10, rate: 0, cpu: 1, w: 1400, h: 900 }, { name: "phone", ms: 75, rate: 1_250_000, cpu: 4, w: 390, h: 844, mobile: true }].filter((w) => !process.env.WAY || w.name === process.env.WAY);
await hostPage("bench", { ms: 0 }, async (K) => {
  const { ev, send, sleep, far, home } = K, dir = join(home, ".lab-box"), chats = join(dir, "chats");
  mkdirSync(chats, { recursive: true, mode: 0o700 });
  // (each turn 17 events: five tool calls with 3 kB of output, and an answer of some 900 letters)
  const say = (i) => ({ calls: 5, output: filler(i, 480), agent: `Answer ${i}: ${filler(i + 3, 130)}` });
  const its = SIZES.map((n, k) => { const turns = Math.ceil(n / PER); return { n, turns, ...synthChat(chats, { id: chatId(k + 1), title: `Chat of ${n}`, turns, say }) }; });
  synthChat(chats, { id: chatId(90), title: "Small one", turns: 1, at: Date.now() });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const W = WebSocket; window.got = 0; window.WebSocket = class extends W { constructor(...a) { super(...a); this.addEventListener("message", (e) => { window.got += e.data.byteLength ?? e.data.size ?? e.data.length; }); } }; })()` });
  const H = K.host("lab box", { origins: [] });
  await K.pair(H);
  console.log("| events | way | last answer seen | first letter seen | slowest letter | longest freeze | received | host CPU | a piece further up | all loaded |\n|---|---|---|---|---|---|---|---|---|---|");
  for (const w of WAYS) for (const c of its) {
    far.ms = 0; far.rate = 0;
    await send("Emulation.setCPUThrottlingRate", { rate: 1 });
    // (nothing of it kept in this browser: opened as the first time)
    await ev(`(async () => { for (const d of await indexedDB.databases()) if (/chat/i.test(d.name)) await new Promise((r) => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = r; }); return true; })()`);
    await send("Emulation.setDeviceMetricsOverride", { width: w.w, height: w.h, deviceScaleFactor: w.mobile ? 2 : 1, mobile: !!w.mobile });
    await K.go(`${K.origin}/agents/?speed=${100 + its.indexOf(c) + (w.mobile ? 50 : 0)}&chat=${chatId(90)}`);
    await K.until(`!!document.querySelector('#threads .thread[data-thread="${c.id}"]') && /Answer 1/.test(document.querySelector("#log").textContent)`);
    far.ms = w.ms; far.rate = w.rate;
    await send("Emulation.setCPUThrottlingRate", { rate: w.cpu });
    await sleep(1500);
    const cpu = process.cpuUsage();
    await ev(`(() => {
      const m = (window.m = { keys: [], seen: [], blocks: [] }), t0 = performance.now(), got = (m.got0 = window.got), log = document.querySelector("#log"), box = document.querySelector("#editor");
      let n = 0, frame = t0;
      const look = () => {
        const t = performance.now();
        m.blocks.push(t - frame); frame = t;
        // (all of it is there: the chat's count of what it has, by its first message)
        if (m.last === undefined && log.lastElementChild?.textContent && log.textContent.includes("Answer ${c.turns}:")) { const r = log.getBoundingClientRect(), a = [...log.querySelectorAll(".msg")].at(-1)?.getBoundingClientRect(); if (a && a.top < r.bottom && a.bottom > r.top) m.last = t - t0; }
        if (m.all === undefined && m.last !== undefined && log.textContent.includes("Question 1:")) { m.all = t - t0; m.got = window.got - got; }
        const x = ((box.querySelector("textarea")?.value ?? box.innerText).match(/z/g) ?? []).length;
        while (n < x) { if (!n) m.first = t - t0; n++; m.keys.push(Date.now()); }
        requestAnimationFrame(look);
      };
      document.querySelector('#threads .thread[data-thread="${c.id}"]').click();
      requestAnimationFrame(look); return true; })()`);
    // (typed as soon as there's a box: a letter every 300 ms, twenty at least, till the chat is there; ALL=1: till all of it is)
    const t0 = Date.now(), sent = [], block = `document.querySelector("#editor .mb-block")?.getBoundingClientRect()`;
    for (;;) {
      if (!sent.length && !(await ev(`!!document.querySelector("#editor textarea")`))) {
        const at = await ev(`(() => { const r = ${block}; return r ? [r.x + r.width / 2, r.y + r.height / 2] : null; })()`);
        if (at) for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button: "left", clickCount: 1 });
      }
      if (sent.length < 60 && (await ev(`(() => { const a = document.querySelector("#editor textarea"); a?.focus(); return !!a; })()`))) { sent.push(Date.now()); await send("Input.insertText", { text: "z" }); }
      await sleep(sent.length ? 300 : 20);
      const [last, all] = await ev(`[window.m.last !== undefined, window.m.all !== undefined]`);
      if ((last && sent.length >= 20 && (all || !process.env.ALL)) || Date.now() - t0 > WAIT) break;
    }
    await sleep(1500);
    const m = await ev(`window.m`), used = process.cpuUsage(cpu), got = m.got ?? (await ev("window.got")) - m.got0, s = (x) => (x === undefined ? "-" : `${(x / 1000).toFixed(2)} s`);
    // (then up to the top of what's there: till a turn from before it is there)
    const top = `Number(/^Answer (\\d+):/.exec([...document.querySelectorAll("#log .msg")].find((x) => /^Answer \\d+:/.test(x.textContent))?.textContent)?.[1])`, was = await ev(top);
    const up = was > 1 ? await ev(`new Promise((r) => { const t = performance.now(), log = document.querySelector("#log"); log.scrollTop = 0; const look = () => (${top} < ${was} ? r(performance.now() - t) : performance.now() - t > 30000 ? r(null) : requestAnimationFrame(look)); look(); })`) : undefined;
    const slow = sent.map((t, i) => (m.keys[i] ?? Infinity) - t);
    console.log(`| ${c.events} | ${w.name} | ${s(m.last)} | ${s(m.first)} | ${s(Math.max(...slow))} | ${s(Math.max(0, ...m.blocks))} | ${(got / 1e6).toFixed(2)} MB | ${s((used.user + used.system) / 1e6 * 1000)} | ${up === undefined ? "-" : up === null ? "not in 30 s" : s(up)} | ${s(m.all)} |`);
    // (the letters go again: a draft is kept)
    await ev(`(() => { const a = document.querySelector("#editor textarea"); if (a) { a.value = ""; a.dispatchEvent(new Event("input", { bubbles: true })); a.blur(); } return true; })()`); await sleep(1500);
  }
});
