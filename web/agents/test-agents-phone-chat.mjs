// ci: web-hosts.1 order=73 runner=bun chrome
// A narrow window's header names the chat first, then what it runs on, on one line that is as tall before either is known;
// and the chat list opens where somebody waits for the person, in headless Chrome. At 390 and 360 pixels, in the page's
// letters and in wider ones (another system's font).
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-phone-chat.mjs
//   SHOTS=<a folder that is there>: pictures
import { rig, sleep } from "./projects-kit.mjs";

await rig("agents-phone-chat", async (K) => {
  const { ok, P, H1, origin, seen } = K, js = JSON.stringify;
  const at = Date.now() - 600_000, plainChat = { id: "plain", title: "With none", named: true, applied_seq: 0, artifacts: [], entries: [{ kind: "user", id: "plain-u", text: "begin", mode: "sent", time: at }] };
  await P.send("Page.navigate", { url: `${origin}/agents/no-such-page` });
  await P.until(`location.pathname === "/agents/no-such-page" && document.readyState === "complete"`);
  await P.ev(`(localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), localStorage.setItem("sagebrush-agents-preview-v1", ${js(js({ current: "plain", threads: [plainChat] }))}), true)`);
  const relay = K.chat(H1, "Relay tests"), notes = K.chat(H1, "Its notes");
  let n = 0;
  const say = async (id, text) => { const was = H1.chats.get(id)?.last ?? 0; H1.chats.send(id, { id: `said-${++n}`, text }); for (let i = 0; i < 200 && !((H1.chats.get(id)?.last ?? 0) > was && !H1.chats.isRunning(id)); i++) await sleep(50); };
  await say(relay, "hello"); await say(notes, "hello");
  await K.pair(H1);
  const click = (sel) => P.ev(`(document.querySelector(${js(sel)}).click(), true)`);
  const load = async (id) => { await P.navigate(`${origin}/agents/?chat=${id}&n=${Math.random()}`); await P.until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(id)}`, 20_000); await sleep(1000); };

  // ---- the chat's name in the narrow header, first, in one line that is as tall before it is known
  const long = "A long talk about elliptic curves and what they are good for";
  const talk = K.chat(H1, long); await say(talk, "hello");
  const HEAD = `(() => { const w = document.querySelector("#who"), b = getComputedStyle(w, "::before"), t = document.querySelector("main > .top").getBoundingClientRect(), r = w.getBoundingClientRect(); return { name: b.content, shown: b.display !== "none" && b.position === "static", cut: w.scrollWidth > w.clientWidth, h: Math.round(r.height), top: Math.round(t.height), words: w.textContent.trim() }; })()`;
  const head = () => P.ev(HEAD);
  // (the page's own letters, and wider ones, as another system has them)
  const letters = (font) => P.ev(`((document.querySelector("#wide-font") ?? document.head.appendChild(Object.assign(document.createElement("style"), { id: "wide-font" }))).textContent = ${js(font ? `* { font-family: "${font}" !important; }` : "")}, true)`);
  // (what the header's words and buttons may not do: run out of the window, or lie over each other)
  const OVER = `(() => { const t = document.querySelector("main > .top"), all = [...t.querySelectorAll("button, a")].filter((b) => b.getClientRects().length && getComputedStyle(b).visibility !== "hidden" && !b.closest("#who-info, .vh")).map((b) => [b.id || b.title || b.textContent.trim(), b.getBoundingClientRect()]).filter(([, r]) => r.width > 1); const bad = []; for (const [i, [n, r]] of all.entries()) { if (r.left < -.5 || r.right > innerWidth + .5) bad.push([n, "out of the window"]); for (const [m, q] of all.slice(i + 1)) if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 1) bad.push([n, "over", m]); } return bad; })()`;
  for (const width of [390, 360, 780]) for (const font of ["", "DejaVu Sans"]) {
    const tag = `${width}${font ? "-dejavu" : ""}`;
    await K.size(width, width === 780 ? 360 : 844, true); await load(relay); await letters(font); await sleep(200); await K.shot(`phone-name-${tag}`);
    const a = await head(), o = await P.ev(OVER); await load(talk); await letters(font); await sleep(200); await K.shot(`phone-name-long-${tag}`); const b = await head(), p = await P.ev(OVER);
    ok(a.name === '"Relay tests"' && a.shown && /^Claude Code/.test(a.words) && b.name === js(long) && b.cut && a.h === b.h && a.top === b.top && !o.length && !p.length, `ST-name-${tag}: the chat's name first in the header, then what it runs on; a long one is cut, the line as tall, nothing over anything  ${js([a, b, o, p])}`);
  }
  // (every frame of a load: the header's height, once it's drawn, and where the chat begins)
  const s = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__h = []; { const look = () => { const t = document.querySelector("main > .top"), l = document.querySelector("#log"); if (t && l && document.readyState !== "loading") { const x = Math.round(document.querySelector("#who").getBoundingClientRect().top) + "/" + Math.round(l.getBoundingClientRect().top); if (__h.at(-1) !== x) __h.push(x); } requestAnimationFrame(look); }; look(); }` });
  for (const [k, id] of [["browser", "plain"], ["host", talk]]) { await load(id); await load(id); const h = await P.ev("window.__h"); ok(h.length === 1, `ST-name-still-${k}: nothing in the header or under it moves as the name comes  ${js(h)}`); }
  await P.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: s.identifier });
  await K.size(1400, 900); await load(relay);
  ok((await head()).name === "none", `ST-name-wide: a wide header is as it was  ${js(await head())}`);

  // ---- somebody waits for the person: in sight as the list is opened, wherever the chat shown is in it
  for (let i = 0; i < 25; i++) { const id = K.chat(H1, `Chat ${i}`); await say(id, "hello"); }
  await H1.tools.call(notes, "ask_person", { questions: [{ title: "Branch", question: "Which branch?", options: [{ label: "main" }, { label: "next" }] }] });
  await K.size(390, 844, true); await load(relay); await seen(`!!document.querySelector("#threads .asks-h")`);
  await click("#menu"); await sleep(600);
  const ASKS = `(() => { const l = document.querySelector("#threads"), r = document.querySelector("#threads .asks-row").getBoundingClientRect(), b = l.getBoundingClientRect(); return { inSight: r.top >= b.top && r.bottom <= b.bottom && r.left >= 0, long: l.scrollHeight > l.clientHeight * 2 }; })()`, w = await P.ev(ASKS);
  await K.shot("phone-waiting");
  ok(w.inSight && w.long, `ST-waits: an agent asked: "Waiting for you" is in sight as the list opens  ${js(w)}`);
});
