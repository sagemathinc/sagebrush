// ci: web-hosts.1 order=72 runner=bun chrome
// The browser dies at any moment of a message's way (page/host-agents.ts sending, first, dontWait; page/send.ts), in headless
// Chromium against an assembled host whose every answer takes a while: written in a chat that is there, in a new one, while
// the host was away, two at once, taken back, or in a chat of this browser's own. Back again, each message is in one place:
// at the host once, or in a box. The moments come from a seed, which is said (SEED=<n> does the same again; ROUNDS=<n>).
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-crash.mjs
import "../own-home.mjs";
import { hostPage } from "./host-page-kit.mjs";
import { VerbTable } from "../../host/src/verbs.ts";

const SEED = Number(process.env.SEED ?? Date.now() % 1e6), ROUNDS = Number(process.env.ROUNDS ?? 18);
let x = SEED || 1;
const rnd = (n) => { x = (x * 48271) % 2147483647; return x % n; };
let slow = 0;
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), register = VerbTable.prototype.register;
VerbTable.prototype.register = function (v) { return register.call(this, { ...v, handler: async (p, c) => { if (slow) await wait(Math.random() * slow); const r = await v.handler(p, c); if (slow) await wait(Math.random() * slow); return r; } }); };

await hostPage("agents-host-crash", { ms: 5 }, async (K) => {
  const { ok, ev, seen, until, sleep } = K, js = JSON.stringify, NAME = "lab box";
  const OFF = `!document.querySelector("#threads .thost .conn.on")`, ON = `!!document.querySelector("#threads .thost .conn.on")`;
  let H = K.host(NAME), n = 0;
  /** typed in the box, and not sent */
  const write = async (text) => {
    if (!(await ev(`!!document.querySelector("#editor textarea")`))) {
      const [x, y] = await ev(`(() => { const q = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [q.x + q.width / 2, q.y + q.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await K.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      await seen(`!!document.querySelector("#editor textarea")`, 5000);
    }
    await ev(`(document.querySelector("#editor textarea").focus(), true)`);
    await K.send("Input.insertText", { text });
  };

  // ---- a chat of this browser's own (no host here yet): its record takes a moment to be written
  for (const at of [0, 20, 60, 200]) {
    const t = `own words ${at}`, HAS = `document.querySelector("#log").innerText.includes(${js(t)})`;
    await K.go(`${K.origin}/agents/?ui=next&speed=${950 + ++n}`);
    // (Home comes up first)
    const own = await ev(`(() => { const t = document.querySelector("#threads .thread"); t.click(); return t.dataset.thread; })()`);
    await until(`!!document.querySelector("#editor .mb-block, #editor textarea")?.checkVisibility()`);
    await sleep(300); await write(t); await sleep(500);
    // (a note, which goes the way of any message there and needs no agent)
    await ev(`(document.querySelector("#note").click(), true)`); await until(HAS, 5000); await sleep(at);
    void K.send("Page.crash"); await sleep(600);
    await K.go(`${K.origin}/agents/?ui=next&chat=${own}&speed=${950 + ++n}`); await sleep(500);
    const w = await ev(`[${HAS}, document.querySelector("#editor").innerText.includes(${js(t)}) || (document.querySelector("#editor textarea")?.value ?? "").includes(${js(t)})]`);
    ok(`HD-own-${at}`, w[0] || w[1], `a chat of this browser's own, dead ${at} ms after its note was shown: it's in the chat, or in the box`, w);
    await ev(`(() => { const d = JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}"); delete d[${js(own)}]; localStorage.setItem("sagebrush-agents-drafts-v1", JSON.stringify(d)); return true; })()`);
  }

  await K.pair(H);
  console.log(`seed ${SEED}`);
  const away = async () => { H.stop(); await until(OFF); await sleep(1500); }, fresh = async () => { await ev(`(document.querySelector('#threads .thost[data-key^="host:"] .tnew-host').click(), true)`); await until(`document.querySelector("#threads .thread.on")?.dataset.thread.startsWith("host-")`); };
  const there = () => H.chats.list().flatMap((c) => K.said(H, c.id));
  /** how many times each is at the host, waits in a new chat, is in the record of those on their way, and is in a box */
  const where = async (all) => {
    const s = await ev(`(() => { const r = (k, d) => JSON.parse(localStorage.getItem(k) ?? d); return { q: r("sb-host-new-v1", "[]").flatMap((x) => x.queue ?? []).map((x) => x.text), s: r("sb-host-sent-v1", "[]").filter((x) => !x.done && !x.taken).map((x) => x.text), d: Object.values(r("sagebrush-agents-drafts-v1", "{}")) }; })()`), h = there();
    return all.map((t) => [h.filter((y) => y === t).length, s.q.filter((y) => y === t).length, s.s.filter((y) => y === t).length, s.d.filter((y) => y.split("\n\n").includes(t)).length]);
  };
  const one = (w) => js(w) === "[1,0,0,0]" || js(w) === "[0,0,0,1]";
  const settled = async (all, ms) => { let w; for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(100)) { w = await where(all); if (w.every(one)) break; } await sleep(300); w = await where(all); return { ok: w.every(one), w }; };
  const die = async () => { void K.send("Page.crash"); await sleep(600); slow = 0; await K.go(`${K.origin}/agents/?ui=next&home&speed=${500 + ++n}`); };

  const every = [], KINDS = ["there", "new", "waited", "two", "back", "typed"];
  for (let i = 0; i < ROUNDS; i++) {
    const kind = KINDS[i % KINDS.length], mine = kind === "two" || kind === "typed" ? [`m${i}-a`, `m${i}-b`] : [`m${i}-a`], at = rnd(1100);
    if (kind === "there") await K.chat(H); else await fresh();
    if (kind === "there" || kind === "new") { slow = 250; await K.say(mine[0]); }
    else if (kind === "typed") {
      // (the next message begun while the chat is made: it moves to that chat's box)
      slow = 700; await K.say(mine[0]); await until(`document.querySelectorAll("#log .user").length === 1`);
      await write(mine[1]);
      await sleep(500); // (typed words are kept a moment after the last key)
    } else {
      await away();
      for (const [j, t] of mine.entries()) { await K.say(t); await until(`document.querySelectorAll("#log .user").length === ${j + 1}`); }
      slow = 250;
      if (kind === "back") await ev(`([...document.querySelectorAll("#log .att-actions button")].find((b) => b.textContent === "Don't send").click(), true)`);
      H = K.host(NAME);
      if (kind !== "back") await until(ON, 30000);
    }
    await sleep(at); await die(); await until(ON, 30000);
    every.push(...mine);
    const r = await settled(mine, 15000);
    ok(`HD-${kind}-${i}`, r.ok, `${kind}, dead after ${at} ms: each in one place (at the host, waiting, on its way, in a box)`, r.w);
  }
  await K.go(`${K.origin}/agents/?ui=next&home&speed=900`); await until(ON, 30000); await sleep(1500);
  const end = await settled(every, 5000);
  ok("HD-all", end.ok, "all of them after one more reload", every.map((t, i) => [t, end.w[i]]).filter((y) => !one(y[1])));

});
