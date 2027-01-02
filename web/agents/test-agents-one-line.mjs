// ci: web-hosts.1 order=70 runner=bun chrome
// The chat's top bar and the bar over an open turn stay one line, in headless Chromium against an assembled host (#27960):
// their height and the text's place are the same with none, 9, 10 and 100 unread, with and without artifacts, with a short
// and a long name, from a phone to a wide window (a window zoomed to 200 % is one half as wide), and nothing runs out of them.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-one-line.mjs
//   SHOTS=<a folder that is there>: pictures
import "../own-home.mjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { hostPage } from "./host-page-kit.mjs";

await hostPage("agents-one-line", { ms: 5 }, async (K) => {
  const { ok, ev, until, sleep } = K, js = JSON.stringify;
  const shot = async (n) => { if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `${n}.png`), Buffer.from((await K.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const H = K.host("lab box");
  await K.pair(H);
  const id = await K.chat(H), idle = async () => { for (let i = 0; i < 400 && H.chats.isRunning(id); i++) await sleep(50); await sleep(200); };
  for (let i = 1; i <= 3; i++) { H.chats.send(id, { id: `m-${i}`, text: `turn ${i}` }); await idle(); }
  await until(`document.querySelectorAll("#log .turn").length >= 3`);
  await ev(`(document.querySelector('.rd-toggle [data-view="turns"]').click(), true)`);
  await until(`document.querySelectorAll("#reader-list .rl-row").length >= 3`);
  await ev(`(document.querySelectorAll("#reader-list .rl-row")[1].click(), true)`);
  await until(`!document.querySelector("#reader-bar").hidden && /\\d:\\d\\d/.test(document.querySelector("#reader-bar .rb-pos").textContent)`);
  /** each of the cases drawn, and what they measure: the page's own elements, with the numbers and the turn's time put in as it writes them */
  const all = (names) => ev(`(() => {
    const q = (s) => document.querySelector(s), top = q("main > .top"), bar = q("#reader-bar"), badge = q(".rd-n"), un = bar.querySelector(".rb-unreadn"), arts = q("#arts-top"), pos = bar.querySelector(".rb-pos"), who = q("#who"), out = [];
    let ip = q("#in-project"); if (!ip) { ip = document.createElement("button"); ip.id = "in-project"; q("#who-info").after(ip); } ip.hidden = false;
    for (const name of ${js(names)}) for (const a of [0, 11]) for (const n of [0, 9, 10, 100]) {
      ip.innerHTML = ""; const s = document.createElement("span"); s.className = "ip-as"; s.textContent = "@" + name; ip.append(name, s);
      if (who.dataset.chat) who.dataset.chat = name;
      arts.hidden = !a; arts.innerHTML = '☰<span class="arts-w"> Artifacts</span> (' + a + ')';
      badge.hidden = !n; badge.textContent = n > 99 ? "99+" : n; un.hidden = !n; un.innerHTML = n + '<span class="rb-w"> unread, 3 high</span>';
      pos.textContent = { 0: "9:11 AM", 9: "12:58 PM", 10: "Yesterday 12:58 PM", 100: "Dec 30, 2025, 12:58 PM" }[n];
      const r = (e) => e.getBoundingClientRect(), seen = (box) => [...box.querySelectorAll("button, .rb-pos")].filter((e) => e.checkVisibility() && r(e).width > 0 && !e.closest("#who-info"));
      const gone = [...seen(top), ...seen(bar)].filter((e) => r(e).right > r(top).right + 0.5 || r(e).left < r(top).left - 0.5).map((e) => e.id || e.className || e.textContent);
      const two = (box) => { const l = seen(box).map((e) => r(e)); return l.some((x) => l.some((y) => x.top >= y.bottom - 1)); };
      out.push({ case: [name.length, a, n].join(), top: Math.round(r(top).height), bar: Math.round(r(bar).height), log: Math.round(r(q("#log")).top), gone, two: two(top), two2: two(bar), order: who.scrollWidth <= who.clientWidth || !ip.checkVisibility() || r(ip).width < 40, badge: !badge.checkVisibility() ? null : Math.round(r(badge).width),
        keep: [".rd-toggle [data-view=turns]", ".rd-toggle [data-view=log]", ".mark-chat", ".sb-find-btn", "#chat-close"].filter((s) => { const e = top.querySelector(s); return !e || !(e.checkVisibility() && r(e).width > 0); }).concat([".rb-back", ".rb-prev", ".rb-next", ".rb-mark"].filter((s) => { const e = bar.querySelector(s); return !e || !(e.checkVisibility() && r(e).width >= 14); })) });
    }
    return out; })()`);
  // (the widths as they come, then with a wider font than this computer has: the bars hold in both. The page keeps the width of
  //  what the chat runs on as it was: let go of, since no page's font changes while it's open)
  for (const wide of [false, true]) for (const [w, touch] of [[1600], [1280], [1100], [1000], [901], [900], [800], [700], [600], [481], [390, true], [320, true], [281, true], [277, true], [261, true], [223, true]]) {
    await K.send("Emulation.setDeviceMetricsOverride", { width: w, height: 800, deviceScaleFactor: 1, mobile: !!touch }); await K.send("Emulation.setTouchEmulationEnabled", { enabled: !!touch }); await sleep(250);
    const as = `${w}${wide ? "-wide" : ""}`;
    await ev(`(() => { document.querySelector("#wide-font")?.remove(); document.querySelector("#who").style.width = ""; if (${wide}) document.head.append(Object.assign(document.createElement("style"), { id: "wide-font", textContent: "body, button, input { letter-spacing: .7px }" })); return true; })()`);
    const l = await all(["tests", "the relay's tests and what they found on the second machine"]), a = l[0], off = l.filter((x) => x.top !== a.top || x.bar !== a.bar || x.log !== a.log);
    ok(`OL-still-${as}`, !off.length, `${w} px: the two bars as tall and the text in its place, whatever the numbers and the names`, { a, off: off.slice(0, 3), n: off.length });
    // (a window that wide has no ✕ on its chat)
    if (w > 900) for (const x of l) x.keep = x.keep.filter((s) => s !== "#chat-close");
    const bad = l.filter((x) => x.gone.length || x.keep.length || x.two2 || (!touch && x.two));
    ok(`OL-whole-${as}`, !bad.length, touch ? "…the turn's bar one line, nothing past the edge, the buttons there" : "…each one line, nothing past the edge, the buttons there", { bad: bad.slice(0, 3), n: bad.length });
    ok(`OL-badge-${as}`, new Set(l.map((x) => x.badge).filter((x) => x !== null)).size <= 1, "…the unread number as wide with one, two and more digits", l.map((x) => x.badge));
    if (!touch) { const cut = l.filter((x) => !x.order); ok(`OL-order-${as}`, !cut.length, "…what the chat runs on is whole as long as the second name has room to give", { cut: cut.slice(0, 3), n: cut.length }); }
    await shot(`one-line-${as}`);
  }
});
