// ci: web-hosts.1 order=63 runner=bun chrome
// The ways to a host dying under the person's hands (page/host-way.ts, host-live.ts, hostlink/direct.ts), in headless
// Chromium against the assembled host and a relay that is 100 ms away each way:
//   - a message sent as the direct connection is killed, or goes silent, or the relay's is cut, time and again: the host
//     gets each of them once and in order, one that never left once it's sent again, for it's back in the box and that's
//     said; and many in a row: none is lost, none doubled
//   - the relay gone while the page is direct: nothing is noticed; then the direct one too: said, and all of it is there
//     once the relay is back
//   - the laptop asleep for longer than a connection lasts, with a chat going on all the while
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-direct-dies.mjs
import "../own-home.mjs";
import { readdirSync, readFileSync } from "node:fs";
import { DEFAULTS } from "../../host/src/defaults.ts";
import { hostPage } from "./host-page-kit.mjs";

/** a process and all it started (Linux) */
function tree(pid) {
  const of = new Map();
  for (const p of readdirSync("/proc")) if (/^\d+$/.test(p)) try { const up = Number(/^PPid:\s*(\d+)/m.exec(readFileSync(`/proc/${p}/status`, "utf8"))[1]); of.set(up, [...(of.get(up) ?? []), Number(p)]); } catch {}
  const all = [pid];
  for (let i = 0; i < all.length; i++) all.push(...(of.get(all[i]) ?? []));
  return all;
}
const signal = (pids, s) => { for (const p of pids) try { process.kill(p, s); } catch {} };

await hostPage("host-direct-dies page", { ms: 100 }, async (K) => {
  const { ok, ev, sleep, far, said } = K;
  // (more offers in a minute than a host takes from one browser)
  DEFAULTS.direct.offersPerDevice = DEFAULTS.direct.offers = 100;
  const H = K.host("lab box", { origins: [], direct: "local" }), T = H.transport;
  const offer = T.direct.offer, takes = (on) => { T.direct.offer = on ? offer : async () => { throw new Error("none now"); }; };
  const again = () => ev(`(window.dispatchEvent(new Event("online")), true)`);
  const wait = async (is, ms) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (is()) return true; return false; };
  const isDirect = (ms = 20000) => wait(() => T.direct.pid && T.direct.size === 1 && far.size === 0, ms), byRelay = (ms) => wait(() => far.size > 0 && T.direct.size === 0, ms);
  ok("HDD-paired", await K.pair(H), "paired through the relay");
  const id = await K.chat(H);
  await K.listen();
  ok("HDD-direct", await isDirect(), "direct", [T.direct.size, far.size]);

  // ---- a message as each way in use dies: on its way already, or sent just after
  const die = async (how, meanwhile) => {
    if (how === "relay cut") { takes(false); if (T.direct.pid) process.kill(T.direct.pid, "SIGKILL"); if (!(await byRelay(20000))) return false; }
    else { await again(); if (!(await isDirect())) return false; }
    await sleep(500);
    const pid = T.direct.pid, after = await meanwhile();
    if (how === "relay cut" || how === "both") far.cut();
    if (how === "killed" || how === "both") process.kill(pid, "SIGKILL");
    if (how === "silent") process.kill(pid, "SIGSTOP");
    takes(true);
    await after?.();
    if (how !== "relay cut") await wait(() => far.size > 0, 10000);
    if (how === "silent") process.kill(pid, "SIGKILL");
    return true;
  };
  await ev(`(() => { window.told = []; const t = document.querySelector("#toast"); new MutationObserver(() => window.told.push(t.textContent)).observe(t, { childList: true }); return true; })()`);
  const sent = [], deaths = [], back = [], log = `document.querySelector("#log").innerText`, notes = () => said(H, id).filter((x) => x.startsWith("note"));
  for (const [i, how] of ["killed", "silent", "relay cut", "killed", "both", "relay cut", "silent"].entries()) {
    const note = `note ${i + 1}.`, before = i % 2 === 0;
    await ev(`(window.told = [], true)`);
    if (!(await die(how, async () => { if (!before) return () => K.say(note); await K.say(note); }))) break;
    deaths.push(how); sent.push(note);
    // (cut before it left this browser, it's back in the box, and the person is told: they send it again)
    const answered = `${log}.includes("stub reply to: ${note}")`, boxed = `document.querySelector("#editor").innerText.trim() === "${note}"`, told = `window.told.some((x) => /^(Not sent|Not connected): |^Your message never reached /.test(x))`;
    await K.seen(`${answered} || (${boxed} && ${told})`, 30000);
    if (!(await ev(answered)) && (await ev(`${boxed} && ${told}`))) { back.push({ note, how, atHost: notes().includes(note), told: await ev(`window.told`) }); await K.say(""); }
    if (!(await K.seen(answered, 30000))) break;
  }
  await sleep(1000);
  const shown = async () => [...(await ev(`[...document.querySelectorAll("#log .user")].map((x) => x.innerText).join(" ")`)).matchAll(/note \d+\./g)].map((m) => m[0]);
  ok("HDD-deaths", deaths.length === 7, "the ways died seven times, each with a message", [deaths, await ev(`${log}.slice(-300)`)]);
  ok("HDD-notes", notes().join() === sent.join() && (await shown()).join() === sent.join(), "each message arrived once, in order, and is in the chat once", { host: notes(), chat: await shown(), back, box: await ev(`document.querySelector("#editor").innerText`), told: await ev(`window.told`) });
  ok("HDD-notes-back", back.every((x) => !x.atHost), "one that came back to the box wasn't at the host", back);

  // ---- messages one after another, faster than anybody writes: what was guidance for a turn that ended as the way died is
  //      in the box again (host-agents.ts), and may go with a later one; every one is somewhere, once
  let typing = true, n = 0;
  const writing = (async () => { while (typing) { await K.say(`fast ${++n}.`); await sleep(100); } })();
  let died = 0;
  for (const how of ["killed", "silent", "relay cut"]) if (await die(how, async () => {})) died++;
  await sleep(3000);
  typing = false; await writing;
  const all = async () => [...said(H, id), await ev(`document.querySelector("#editor").innerText`)].flatMap((x) => [...x.matchAll(/fast (\d+)\./g)].map((m) => Number(m[1])));
  // (all there, and still so a second later: what was in the box may just have gone, and is in neither till the host has it)
  let every = [];
  for (const t = Date.now(); Date.now() - t < 30000; ) {
    const there = (await all()).length === n;
    await sleep(there ? 1000 : 200);
    every = (await all()).sort((a, b) => a - b);
    if (there && every.length === n) break;
  }
  ok("HDD-fast", died === 3 && every.join() === Array.from({ length: n }, (_, i) => i + 1).join() && n > 20, "sent as fast as can be while the ways die: none is lost, and none is there twice", { died, n, got: every.length, lost: Array.from({ length: n }, (_, i) => i + 1).filter((x) => !every.includes(x)), twice: every.filter((x, i) => every[i - 1] === x) });
  // (what is in the box again there would go with a later message: taken out, also when the box isn't being edited)
  const box = `document.querySelector("#editor").innerText.trim()`;
  for (let i = 0; i < 20 && (await ev(box)); i++) {
    if (!(await ev(`!!document.querySelector("#editor textarea")`))) {
      const [x, y] = await ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await K.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      await K.seen(`!!document.querySelector("#editor textarea")`, 5000);
    }
    await ev(`(() => { const t = document.querySelector("#editor textarea"); t?.focus(); t?.select(); document.execCommand("delete"); return true; })()`);
    await sleep(200);
  }
  ok("HDD-box", (await ev(box)) === "", "(the box is empty for what follows)", await ev(box));

  // ---- the relay gone, the direct way up; then the reverse; then neither
  await again();
  ok("HDD-again", await isDirect(), "direct again", [T.direct.size, far.size]);
  await sleep(1500); await K.listen();
  far.hold(true); far.cut();
  await K.talk(H, id, "one", 40, 50);
  const one = await K.heard("one", 40);
  ok("HDD-relay-down", one.ok && await K.quiet() && await isDirect(100), "the relay gone: the direct way goes on, and nothing is said", [one.got, await ev(`window.away`)]);
  const second = K.talk(H, id, "two", 100, 100);
  await sleep(500);
  process.kill(T.direct.pid, "SIGKILL");
  ok("HDD-neither", await K.seen(`window.away.length > 0`, 12000), "that one too: the host is shown as not connected", await ev(`window.away`));
  await second;
  far.hold(false); await again();
  const two = await K.heard("two", 100);
  ok("HDD-back", two.ok, "the relay is back: all of the chat is there, once", two.got);

  // ---- asleep, for longer than a connection lasts
  await again();
  ok("HDD-third", await isDirect(), "direct again", [T.direct.size, far.size]);
  if (process.platform === "linux") {
    const third = K.talk(H, id, "three", 50, 1000);
    await sleep(1000);
    const procs = tree(K.chrome.pid);
    signal(procs, "SIGSTOP");
    await sleep(45_000);
    ok("HDD-slept", T.direct.size === 0, "asleep for 45 seconds: the host has closed that connection", T.direct.size);
    signal(procs, "SIGCONT");
    const t0 = performance.now(), woke = await K.seen(`/stub reply to: three 4\\d\\./.test(document.querySelector("#log").innerText)`, 20000), ms = Math.round(performance.now() - t0);
    ok("HDD-woke", woke && ms < 15000, "awake: what was missed is there within seconds", ms);
    await K.say("good morning");
    await third;
    const three = await K.heard("three", 50);
    ok("HDD-all", three.ok && (await wait(() => said(H, id).includes("good morning"), 10000)) && said(H, id).filter((x) => x === "good morning").length === 1, "…all of it, once; and what's sent then goes", { got: three.got, there: said(H, id).slice(-4), box: await ev(`document.querySelector("#editor").innerText`) });
  }
});
