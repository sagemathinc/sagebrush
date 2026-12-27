// ci: web-artifacts.1 order=101 runner=bun chrome
// A host's chat opened in a browser that has nothing of it yet (page/host-agents.ts, bare): while it is on its way the page
// says so, never "What should we work on?", which is a new chat's; the same when its host is offline, with the host's name.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-bare.mjs   (SHOTS=<folder>: pictures)
import { VerbTable } from "../../host/src/verbs.ts";
import { rig, sleep, until } from "./projects-kit.mjs";

await rig("agents-bare", async (K) => {
  const { ok, P, H1, H2, seen } = K, js = JSON.stringify;
  // (while `hold` is there, the hosts' answers with a chat's words wait for it)
  let hold = null, asked = 0;
  const call = VerbTable.prototype.call;
  VerbTable.prototype.call = async function (name, ...a) { if (name === "chat.events") { asked++; if (hold) await hold.p; } return call.call(this, name, ...a); };
  const held = () => { let go; const p = new Promise((r) => (go = r)); hold = { p }; return () => { hold = null; go(); }; };
  const one = K.chat(H1, "Partial sums"), two = K.chat(H1, "Homework"), fresh = K.chat(H1, "Nothing said"), far = K.chat(H2, "Relay tests");
  for (const [H, c, id, text] of [[H1, one, "u1", "Why do the partial sums overshoot?"], [H1, two, "u2", "Number seven"], [H2, far, "u3", "Run the relay tests"]]) { H.chats.send(c, { id, text }); await until(() => H.chats.list().find((x) => x.id === c)?.running !== true); }
  await K.pair(H1); await K.pair(H2); await K.open();
  // what the middle of the page shows, and all it showed since `watch` (in each frame)
  const NOW = `(() => { const s = (q) => { const e = document.querySelector(q); return e && e.getClientRects().length && getComputedStyle(e).visibility !== "hidden" ? e.innerText.replace(/\\s+/g, " ").trim() : ""; }; return { bare: s("#bare"), empty: s("#empty"), chat: [...document.querySelectorAll("#log .user")].map((e) => e.innerText).join(" ") }; })()`;
  const watch = () => P.ev(`(window.__was = [], window.__on = true, (function f() { if (!window.__on) return; const s = ${NOW}, l = window.__was; if (document.querySelector("#threads .thread.on")?.dataset.thread === window.__want && JSON.stringify(l.at(-1)) !== JSON.stringify(s)) l.push(s); requestAnimationFrame(f); })(), true)`);
  const was = () => P.ev(`(window.__on = false, window.__was)`), now = () => P.ev(NOW);
  const press = async (id) => { await P.ev(`(window.__want = ${js(id)}, true)`); await K.press(K.row(id)); };

  let go = held();
  await watch(); await press(one);
  ok(await seen(`${NOW}.bare === "Loading…"`), "a chat on its way: the page says Loading…", await now());
  await sleep(1200);
  await K.shot("loading");
  ok(asked > 0 && (await now()).bare === "Loading…", "…as long as it is", await now());
  go();
  ok(await seen(`/overshoot/.test(${NOW}.chat) && !${NOW}.bare`), "then the chat, and no more of that", await now());
  const l = await was();
  ok(l.length >= 2 && !l.some((s) => s.empty), "…and at no moment \"What should we work on?\"", l);

  // ---- its address opened anew, nothing of it kept
  go = held();
  await P.navigate(`${K.origin}/agents/?speed=20&n=7&chat=${two}`);
  const addressed = await seen(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(two)}`, 5000);
  if (!addressed) await press(two);
  ok(await seen(`${NOW}.bare === "Loading…" && !${NOW}.empty`, 20_000), "the page loaded, and such a chat opened: the same", await now());
  go();
  ok(await seen(`/Number seven/.test(${NOW}.chat) && !${NOW}.bare`), "…then the chat", await now());

  // ---- one nothing was said in
  await press(fresh);
  ok(await seen(`/^What should we work on\\?/.test(${NOW}.empty) && !${NOW}.bare`), "a chat nothing was said in is a new one", await now());

  // ---- its host offline
  await K.stop(H2);
  await seen(`document.querySelectorAll("#threads .conn.on").length === 1`, 20_000);
  await press(far);
  ok(await seen(`${NOW}.bare === "big-server is offline. This chat shows here when it's back." && !${NOW}.empty`, 30_000), "its host offline and nothing of it here: it says that", await now());
  await K.shot("offline");
  VerbTable.prototype.call = call;
});
