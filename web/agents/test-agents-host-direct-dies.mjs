// ci: web-artifacts-files.1 order=19 runner=bun chrome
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
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConversationLog } from "../../host/src/chats/log.ts";
import { DEFAULTS } from "../../host/src/defaults.ts";
import { hostPage } from "./host-page-kit.mjs";

// (a turn told to hold goes on while this file is there)
const HOLD = join(mkdtempSync(join(tmpdir(), "sb-dies-")), "hold");
process.env.STUB_HOLD = HOLD;
/** a process and all it started (Linux) */
function tree(pid) {
  const of = new Map();
  for (const p of readdirSync("/proc")) if (/^\d+$/.test(p)) try { const up = Number(/^PPid:\s*(\d+)/m.exec(readFileSync(`/proc/${p}/status`, "utf8"))[1]); of.set(up, [...(of.get(up) ?? []), Number(p)]); } catch {}
  const all = [pid];
  for (let i = 0; i < all.length; i++) all.push(...(of.get(all[i]) ?? []));
  return all;
}
/** which events of a chat's log the page was given as it asked for them: when, after which one, the first and the last */
const given = [];
for (const how of ["after", "end"]) {
  const was = ConversationLog.prototype[how], short = how === "after" ? 3 : 4;
  ConversationLog.prototype[how] = function (...x) { const r = was.apply(this, x); if (x[short]) given.push([Date.now(), how, x[0], r[0]?.seq ?? null, r.at(-1)?.seq ?? null]); return r; };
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
  const die = async (how, meanwhile, ms = 20000) => {
    if (how === "relay cut") { takes(false); if (T.direct.pid) process.kill(T.direct.pid, "SIGKILL"); if (!(await byRelay(ms))) return false; }
    else { await again(); if (!(await isDirect(ms))) return false; }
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

  // ---- guidance for a turn, lost with the way it went, the turn over by then; and a message sent after it, which waits for
  //      it: all are in the box again, in the order they were sent, and that's said
  {
    writeFileSync(HOLD, "hold this"); await again();
    const up = await isDirect(), pid = T.direct.pid;
    await K.say("hold this one.");
    const runs = await wait(() => said(H, id).includes("hold this one."), 10000);
    await sleep(1500);
    process.kill(pid, "SIGSTOP");
    await ev(`(window.told = [], true)`);
    await K.say("guide a."); await K.say("guide b.");
    rmSync(HOLD);
    const moved = await wait(() => far.size > 0, 10000);
    await K.seen(`document.querySelector("#log").innerText.includes("stub reply to: hold this one.")`, 10000);
    // (the second takes its time to come back; Send pressed meanwhile, with only the first there: they wait for each other)
    await ev(`(() => {
      const locks = navigator.locks, was = locks.request.bind(locks), e = document.querySelector("#editor"); let n = 0;
      locks.request = (name, ...x) => (name.startsWith("sb-sent:") && ++n === 2 ? new Promise((r) => setTimeout(r, 2500)).then(() => was(name, ...x)) : was(name, ...x));
      const o = new MutationObserver(() => { if (!e.innerText.includes("guide a.")) return; o.disconnect(); setTimeout(() => { window.pressed = e.innerText.trim(); document.querySelector("#send").click(); }, 1500); });
      o.observe(e, { childList: true, subtree: true, characterData: true });
      return true;
    })()`);
    await K.say("then c.");
    const boxed = await K.seen(`/^guide a\\.\\s+guide b\\.\\s+then c\\.$/.test(document.querySelector("#editor").innerText.trim())`, 15000);
    process.kill(pid, "SIGKILL");
    ok("HDD-box-order", up && runs && moved && boxed && (await ev(`window.pressed`)) === "guide a." && !said(H, id).some((x) => /guide|then c/.test(x)) && (await ev(`window.told.length`)) > 0, "guidance lost with the way, and the message after it: all back in the box, in order, also when Send is pressed with only the first there", { up, moved, pressed: await ev(`window.pressed`), box: await ev(`document.querySelector("#editor").innerText`), host: said(H, id).slice(-3), told: await ev(`window.told`) });
    await K.say("");
    ok("HDD-box-sent", await wait(() => said(H, id).some((x) => /^guide a\.\s+guide b\.\s+then c\.$/.test(x)), 10000), "…and they go together", said(H, id).slice(-3));
    await wait(() => T.direct.size === 0, 10000);
  }

  // ---- messages one after another, faster than anybody writes: what was guidance for a turn that ended as the way died is
  //      in the box again (host-agents.ts), and may go with a later one; every one is somewhere, once
  let typing = true, n = 0;
  const writing = (async () => { while (typing) { await K.say(`fast ${++n}.`); await sleep(100); } })();
  let died = 0;
  for (const how of ["killed", "silent", "relay cut"]) if (await die(how, async () => {}, 60000)) died++;
  await sleep(3000);
  typing = false; await writing;
  const numbers = (x) => [...x.matchAll(/fast (\d+)\./g)].map((m) => Number(m[1]));
  const all = async () => [...said(H, id), await ev(`document.querySelector("#editor").innerText`)].flatMap(numbers);
  // (all there, and still so a second later: what was in the box may just have gone, and is in neither till the host has it)
  let every = [];
  for (const t = Date.now(); Date.now() - t < 30000; ) {
    const there = (await all()).length === n;
    await sleep(there ? 1000 : 200);
    every = (await all()).sort((a, b) => a - b);
    if (there && every.length === n) break;
  }
  ok("HDD-fast", died === 3 && every.join() === Array.from({ length: n }, (_, i) => i + 1).join() && n > 20, "sent as fast as can be while the ways die: none is lost, and none is there twice", { died, n, got: every.length, lost: Array.from({ length: n }, (_, i) => i + 1).filter((x) => !every.includes(x)), twice: every.filter((x, i) => every[i - 1] === x) });
  // (what is in the box again goes now. All as they came, not sorted)
  const box = `document.querySelector("#editor").innerText.trim()`, came = () => said(H, id).flatMap(numbers), left = numbers(await ev(box)).length;
  // (guidance whose turn ends just then is in the box again, and said: then once more, as a person does)
  for (let i = 0; i < 4 && came().length < n; i++) { if (await ev(box)) await K.say(""); await wait(() => came().length === n, 6000); }
  ok("HDD-fast-order", came().join() === Array.from({ length: n }, (_, i) => i + 1).join() && (await ev(box)) === "", "…and the host gets them in the order they were sent, what was in the box again too", { left, came: came(), box: await ev(box) });

  // ---- the relay gone, the direct way up; then the reverse; then neither
  await again();
  ok("HDD-again", await isDirect(), "direct again", [T.direct.size, far.size]);
  await sleep(1500); await K.listen();
  far.hold(true); far.cut();
  await K.talk(H, id, "one", 40, 50);
  const one = await K.heard("one", 40);
  ok("HDD-relay-down", one.ok && await K.quiet() && await isDirect(100), "the relay gone: the direct way goes on, and nothing is said", [one.got, await ev(`window.away`)]);
  /** An answer isn't on the page: whether the host has it, what the page was given, what's drawn there, and for how long it isn't. */
  const missing = async (word, n, got) => {
    const t0 = Date.now(), print = (what, x) => console.log(`     ${what}: ${typeof x === "string" ? x : JSON.stringify(x)}`), none = (l) => Array.from({ length: n }, (_, i) => i + 1).filter((i) => !l.includes(i));
    const drawn = (i) => ev(`(() => { const u = [...document.querySelectorAll("#log .user")].find((x) => x.innerText.includes("${word} ${i}.")), l = []; for (let x = u; x && l.length < 4; x = x.nextElementSibling) l.push(x.className + ": " + x.innerText.slice(0, 120)); return l; })()`);
    const lost = none(got), there = await Promise.all(lost.slice(0, 3).map(drawn)), events = H.chats.get(id).after(0, 1e6);
    print("not on the page", lost);
    print("empty boxes in the chat", await ev(`document.querySelectorAll("#log .not-yet").length`));
    for (const [k, i] of lost.slice(0, 3).entries()) {
      print(`drawn from message ${i} on`, there[k]);
      const its = (e) => e.params.id === `m-${word}-${i}`, turns = new Set(events.filter((e) => e.params.turn_id && (its(e) || e.params.messages?.includes(`m-${word}-${i}`) || e.params.event?.text?.includes(`${word} ${i}.`))).map((e) => e.params.turn_id));
      for (const e of events) if (its(e) || turns.has(e.params.turn_id)) print("host", JSON.stringify([e.seq, e.t - t0, e.method, e.params.state ?? e.params.event ?? e.params.text]).slice(0, 240));
    }
    print("the page was given (ms, how, after, first, last)", given.filter((x) => x[0] > t0 - 40_000).map(([t, ...x]) => [t - t0, ...x]).slice(-40));
    for (const s of [1, 5]) { await sleep(t0 + s * 1000 - Date.now()); print(`not on the page ${s} s later`, none((await K.heard(word, n, 0)).got)); }
  };
  const second = K.talk(H, id, "two", 100, 100);
  await sleep(500);
  process.kill(T.direct.pid, "SIGKILL");
  ok("HDD-neither", await K.seen(`window.away.length > 0`, 12000), "that one too: the host is shown as not connected", await ev(`window.away`));
  await second;
  far.hold(false); await again();
  const two = await K.heard("two", 100);
  if (!two.ok) await missing("two", 100, two.got);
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
