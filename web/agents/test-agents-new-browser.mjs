// ci: web-hosts.1 order=79 runner=bun chrome
// A browser that comes in at a host sees nothing until the person says that it's theirs (page/new-browser.ts, page/host-live.ts),
// in headless Chrome with two hosts and three browsers: the question on their other browser, the code typed there, one No
// that ends it, what a No came to at each host, a host that's away, an older host. The hosts are real ones.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-new-browser.mjs
import { VerbError, VerbTable } from "../../host/src/verbs.ts";
import { browserCode } from "../workspace/hostlink/device-code.ts";
import { rig, sleep, until } from "./projects-kit.mjs";

/** What the suite changes at a host, by verb table: `refuse`: its words for a No that it doesn't do; `old`: it says nothing of
 *  who is answered for, as one from before this; and what was typed and removed there. */
const states = new Map(), stateOf = (t) => states.get(t) ?? (states.set(t, { refuse: "", old: false, removes: 0, answers: [] }), states.get(t));
const real = VerbTable.prototype.register;
VerbTable.prototype.register = function (v) {
  const s = stateOf(this);
  return real.call(this, { ...v, handler: async (p, ctx) => {
    if (v.name === "device.remove") { s.removes++; if (s.refuse) throw new VerbError(-32001, s.refuse); }
    if (v.name === "device.answer") s.answers.push(p);
    const r = await v.handler(p, ctx), bare = ({ answered: _, mayAnswer: _m, ends: _e, over: _o, tries: _t, ...x }) => x;
    return !s.old ? r : v.name === "device.list" ? { devices: r.devices.map(bare), left: r.left.map(bare), waiting: r.waiting } : v.name === "hello" ? bare(r) : r;
  } });
};
/** …and at its sessions: here nobody says yes for the person (host/test/host-yes.mjs does, in the kit's other suites). */
const asks = (H, s) => {
  const S = H.transport.sessions; delete S.hello;
  s.yes = { has: (k) => S.list().devices.some((d) => d.key === k && !d.unanswered), get size() { return S.list().devices.filter((d) => !d.unanswered).length; } };
  /** its request ends this soon, from the next one on (the host's clock is set as one begins) */
  s.lasts = (ms) => { S.o.askTtlMs = ms; };
  /** three others wait, as far as it knows */
  s.crowd = (on) => { if (on) S.crowded = () => true; else delete S.crowded; };
};

await rig("agents-new-browser", async (K) => {
  const { ok, H1, H2 } = K, js = JSON.stringify, s1 = stateOf(H1.verbs ?? [...states.keys()][0]), s2 = stateOf(H2.verbs ?? [...states.keys()][1]);
  asks(H1, s1); asks(H2, s2);
  const bar = (R) => R.P.ev(`document.querySelector("#new-browser")?.innerText ?? ""`), has = (R, re, ms = 8000) => R.seen(`${re}.test(document.querySelector("#new-browser")?.innerText ?? "")`, ms), none = (R, ms = 8000) => R.seen(`!document.querySelector("#new-browser")`, ms);
  const press = async (R, label) => { const p = await R.P.ev(`(() => { const b = [...document.querySelectorAll("#new-browser button")].find((x) => x.textContent === ${js(label)}); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`); if (!p) throw new Error(`no ${label}`); await R.mouse("mousePressed", p); await R.mouse("mouseReleased", p); await sleep(60); };
  /** a browser pairs by the host's link; it isn't answered for */
  const come = async (R, H) => {
    const q = new URLSearchParams(String(H.transport.pairing().query)); q.delete("relay");
    await R.P.navigate(`${R.origin}/agents/?speed=20&n=${Math.random()}#${q}`);
    await R.P.until(`!!document.querySelector("dialog[open] .sb-yes")`); await R.P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
  };
  const on = (R, H) => R.seen(`!!document.querySelector('#threads .thost[data-key="host:${H.transport.keys.id}"] .conn.on')`, 10_000);
  K.chat(H1, "A secret plan"); await K.pair(H1); await K.pair(H2); await K.size(1280, 900);
  ok(await none(K, 3000), "NB-none: nobody asks: no bar");

  const Q = await K.another(); await Q.size(1280, 900); await come(Q, H1);
  ok(await has(K, "/A new browser asks to come in on lite at .*Was this you\\?/"), "NB-asks: the other browser asks, with the host and the time", await bar(K));
  ok(await K.P.ev(`(() => { const b = [...document.querySelectorAll("#new-browser button")]; return b[0]?.textContent === "No, lock it out" && b[1]?.textContent === "It's me" && !document.activeElement.closest("#new-browser") && !b[1].className; })()`), "…No first, neither has the keyboard, and the yes isn't the one that stands out");
  await K.shot("new-browser-asks");
  ok(await has(Q, "/lite shows nothing here until you say that this browser is yours/"), "NB-held: the new one says what to do", await bar(Q));
  const code = await Q.P.ev(`document.querySelector("#new-browser .nb-code").textContent`), its = H1.transport.sessions.list().devices.find((d) => !s1.yes.has(d.key));
  ok(code === browserCode(H1.transport.keys.id, new Uint8Array(Buffer.from(its.key, "base64url"))) && code !== its.fingerprint && (await bar(Q)).includes(`.sagebrush-host/bin/current browsers yes ${code}`), "…with its code for this host, as the host makes it, and the line to type", [code, its.fingerprint]);
  ok(!(await Q.P.ev(`document.body.innerText`)).includes("A secret plan"), "NB-nothing: it shows no chat");
  await Q.shot("new-browser-held");
  ok(!(await K.P.ev(`document.documentElement.outerHTML`)).includes(code.slice(0, 9)), "NB-secret: the browser that is asked shows the code nowhere: it's read off the new one");

  // (Yes: what the new one shows, typed)
  await sleep(1100); await press(K, "It's me");
  ok(await has(K, "/The code it shows:[^]*Type it from the screen of the device in front of you\\. Never from a message or a call\\./") && s1.yes.size === 1, "NB-type: It's me asks for the code first");
  const type = async (t) => { await K.P.ev(`(document.querySelector("#new-browser input").value = "", document.querySelector("#new-browser input").focus(), true)`); await K.P.send("Input.insertText", { text: t }); await press(K, "Let it in"); };
  await type(code.slice(0, 9));
  ok(await has(K, "/The code has 12 characters/") && !s1.answers.length, "NB-part: a part of the code is not enough, and is no try", await bar(K));
  await type("ABCD-EFGH-JKMN");
  ok(await has(K, "/That isn't the code of the browser that asks[^]*4 tries left/") && s1.yes.size === 1 && s1.answers.length === 1, "NB-wrong: another code: not let in, and what that means", await bar(K));
  await K.shot("new-browser-wrong");
  await type(code.toLowerCase().replaceAll("-", " "));
  ok(await none(K) && s1.yes.size === 2 && s1.answers.at(-1).key === its.key && s1.answers.at(-1).code === code, "NB-yes: the right one: let in, and the bar goes", await bar(K));
  ok(await on(Q, H1) && await none(Q) && await Q.seen(`document.querySelector("#threads").innerText.includes("A secret plan")`), "…the new one has everything at once, without a reload", await bar(Q));

  // (five wrong ones, then ten minutes: over, and only the new browser asks again)
  const V = await K.another(); await V.size(1280, 900); await come(V, H1); await has(K, "/asks to come in/"); await sleep(1100); await press(K, "It's me"); await has(K, "/The code it shows/");
  const vCode = await V.P.ev(`document.querySelector("#new-browser .nb-code").textContent`), vKey = H1.transport.sessions.list().devices.find((d) => !s1.yes.has(d.key)).key;
  for (const left of ["4 tries", "3 tries", "2 tries", "1 try"]) { await type("ABCD-EFGH-JKMN"); if (!(await has(K, `/${left} left/`))) ok(false, `NB-tries: ${left} left`, await bar(K)); }
  await type("ABCD-EFGH-JKMN");
  ok(await has(K, "/Too many wrong codes, so it can't come in with this request/") && !(await bar(K)).includes("It's me") && (await bar(K)).includes("No, lock it out"), "NB-tries: five wrong ones: over, and it can still be locked out", await bar(K));
  ok(await has(V, "/Too many wrong codes were typed[^]*Ask again/") && !(await bar(V)).includes(vCode) && !s1.yes.has(vKey), "…the new one says so, and shows no code", await bar(V));
  await K.shot("new-browser-over"); await V.shot("new-browser-over-held");
  await V.P.navigate(`${V.origin}/agents/?speed=20&n=${Math.random()}`); ok(await has(V, "/Too many wrong codes were typed/"), "NB-over: opened again it's still over", await bar(V));
  s1.lasts(6000); await press(V, "Ask again"); ok(await has(V, `/${vCode}/`) && await has(K, "/It's me/"), "NB-again: asked again by a press: both have the question", [await bar(V), await bar(K)]);
  ok(await has(V, "/Nobody typed the code in 10 minutes/", 15_000), "NB-time: so too when the time is up", await bar(V));
  ok(await has(K, "/Nobody typed its code in 10 minutes/") && !(await bar(K)).includes("It's me"), "…and the other browser offers no yes any more", await bar(K));
  s1.crowd(true); await press(V, "Ask again"); await sleep(400); const crowded = await bar(V), n1 = H1.transport.sessions.list().devices.length;
  // (nor does another new one get in; the pairing code is good for the next)
  const W = await K.another(); await W.size(390, 780); await come(W, H1); const told = await W.seen(`/wait|today/i.test([...document.querySelectorAll("dialog[open], #toast, .toast")].map((e) => e.innerText).join(" "))`, 8000), says = await W.P.ev(`[...document.querySelectorAll("dialog[open], #toast, .toast")].map((e) => e.innerText).join(" ")`); await W.shot("new-browser-many"); s1.crowd(false);
  ok(told && H1.transport.sessions.list().devices.length === n1, "NB-many-new: one more new browser is refused in the host's words", says);
  ok(/Ask again/.test(crowded) && crowded.length > (await V.P.ev(`document.querySelector("#new-browser p").textContent`)).length + 20, "NB-many: it can't ask now: the host's words, and it may be tried again", crowded);
  ok(await has(K, "/lite turned 1 more away today, without asking you/"), "…the other browser hears how many the host turned away", await bar(K));
  // (the third request in a day, and nobody answers that either)
  s1.lasts(6000); await press(V, "Ask again"); await has(K, "/It's me/"); await sleep(1100); await press(K, "It's me"); await has(K, "/The code it shows/"); s1.lasts(1);
  await type(vCode); ok(await has(K, "/Not let in on lite: It has asked too often today/") && !s1.yes.has(vKey), "NB-late: the right code a moment too late: the host says no, and so does the bar", await bar(K));
  ok(await has(V, "/asked too often today[^]*browsers yes/") && (await bar(V)).includes(vCode) && !(await bar(V)).includes("Ask again"), "NB-often: asked three times: only that computer's command is left, with this browser's code", await bar(V));
  await press(K, "Close"); ok(await has(K, "/asked too often today/") && !(await bar(K)).includes("It's me") && (await bar(K)).includes("No, lock it out"), "…the other browser says so", await bar(K));
  await K.shot("new-browser-often"); await V.shot("new-browser-often-held"); s1.lasts(600_000);
  const typed = H1.transport.sessions.answerByCode(vCode); ok(!!typed.device && await on(V, H1) && await none(V) && await none(K), "NB-command: the code typed on that computer lets it in all the same", [typed, await bar(V), await bar(K)]);
  H1.transport.sessions.removeHere(vKey); await sleep(300); s1.removes = 0;

  // (No)
  const R = await K.another(); await R.size(390, 780); await come(R, H1); await has(K, "/asks to come in/"); await has(Q, "/asks to come in/");
  await press(K, "No, lock it out"); ok(s1.removes === 0, "NB-early: a press in the first second does nothing");
  await sleep(1100); await press(K, "No, lock it out");
  ok(await has(K, "/Locked out of lite\\./") && H1.transport.sessions.list().devices.length === 2, "NB-no: one press: out, and said so once the host has done it", await bar(K));
  ok(await none(Q), "NB-elsewhere: answered on one, the question goes on the other");
  ok(await has(R, "/^This browser was locked out of lite\\.\\s+Close$/") && !(await on(R, H1)), "…the one locked out says so, isn't connected, and asks no more", await bar(R)); await R.shot("new-browser-locked-out"); await press(R, "Close"); ok(await none(R), "…till that's put away", await bar(R));
  await press(K, "Close"); await none(K);

  // (a host that refuses, then does it as it's asked again)
  s2.refuse = "Only a browser of this host can remove another."; const T = await K.another(); await T.size(1280, 900); await come(T, H2); await has(K, "/asks to come in on big-server/"); await sleep(1100); await press(K, "No, lock it out");
  ok(await has(K, "/NOT locked out of big-server: Only a browser of this host.*browsers remove [A-Z2-7-]+/s"), "NB-refused: said in so many words, with the line to type there", await bar(K));
  await K.shot("new-browser-refused");
  s2.refuse = ""; await K.open(); await has(K, "/Locked out of big-server/");
  ok(H2.transport.sessions.list().devices.length === 1 && !(await K.P.ev(`localStorage.getItem("sb-new-browser-due-v1")`)), "NB-due: the page opened again: asked again by itself, till the host has done it", await bar(K));

  // (a No that the host hasn't done, and a yes at that computer before this page is back: the later word stands)
  await press(K, "Close"); await none(K);
  s2.refuse = "Not now."; const S = await K.another(); await S.size(1280, 900); await come(S, H2); await has(K, "/asks to come in on big-server/"); await has(S, "/big-server shows nothing here/");
  const sCode = await S.P.ev(`document.querySelector("#new-browser .nb-code").textContent`), sKey = H2.transport.sessions.list().devices.find((d) => !s2.yes.has(d.key)).key;
  await sleep(1100); await press(K, "No, lock it out"); await has(K, "/NOT locked out of big-server: Not now/");
  await K.P.send("Page.navigate", { url: "about:blank" }); await K.P.until(`location.href === "about:blank"`); s2.refuse = ""; s2.removes = 0; const let2 = H2.transport.sessions.answerByCode(sCode); await K.open();
  ok(!!let2.device && await has(K, "/NOT locked out of big-server: it was let in there in the meantime\\. To lock it out, type this[^]*browsers remove [A-Z2-7-]+/") && s2.removes === 0 && s2.yes.has(sKey), "NB-later-yes: let in since the No: it isn't removed any more, and that's said", [let2, s2.removes, await bar(K)]);
  ok(await on(S, H2) && !(await K.P.ev(`localStorage.getItem("sb-new-browser-due-v1")`)), "…it stays connected, and the old No is over", await bar(S)); await K.shot("new-browser-later-yes");
  await press(K, "Close"); await none(K); await K.open(); await sleep(500); ok(await none(K) && s2.yes.has(sKey), "…nor later", await bar(K));

  // (narrow)
  const U = await K.another(); await U.size(320, 640); await come(U, H1); await has(K, "/asks to come in/");
  for (const [w, h] of [[390, 780], [320, 640], [223, 446]]) {
    await K.size(w, h); await U.size(w, h); await sleep(250);
    const wide = (X) => X.P.ev(`(() => { const b = document.querySelector("#new-browser"), r = b.getBoundingClientRect(); return b.scrollWidth <= b.clientWidth && r.right <= innerWidth && r.height <= innerHeight * .71; })()`);
    ok(await wide(K) && await wide(U), `NB-${w}: both at ${w} px, nothing past the edge`); await K.shot(`new-browser-${w}`); await U.shot(`new-browser-held-${w}`);
  }
  // (a host from before)
  s1.old = s2.old = true; await K.size(1280, 900); await K.open(); await sleep(500);
  ok(await none(K), "NB-older: a host that keeps no such thing: nobody is asked about, and nothing is promised", await bar(K));
});
