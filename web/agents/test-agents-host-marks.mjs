// ci: web-hosts.1 order=76 runner=bun chrome
// The marks of a host's chat (its view, stars and unread marks) and the record of them by chat, sb-host-reads-v1
// (page/host-reader.ts), in headless Chrome with an assembled host: a chat the record has is shown with the record's marks,
// whether this browser has a copy of the chat or not; what's marked is in the record too, where there is one, with the other
// chats' as they were; a star taken off there is off here; and a chat's go with its host.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-marks.mjs
import { rig, sleep } from "./projects-kit.mjs";

await rig("agents-host-marks", async (K) => {
  const { ok, P, H1, origin } = K, js = JSON.stringify;
  await K.size(1400, 900);
  const id = K.chat(H1, "Relay tests");
  await K.pair(H1);
  let n = 0;
  const say = async (text) => { H1.chats.send(id, { id: `said-${++n}`, text }); await P.until(`document.querySelectorAll("#log .turn").length >= ${n} && document.querySelector("#stop").hidden`, 20_000); };
  const open = async () => { await P.navigate(`${origin}/agents/?chat=${id}&n=${Math.random()}`); await P.until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(id)}`, 20_000); };
  /** a page of the site that is none of the app's, so nothing else writes meanwhile */
  const aside = async () => { await P.send("Page.navigate", { url: `${origin}/agents/no-such-page` }); await P.until(`location.pathname === "/agents/no-such-page" && document.readyState === "complete"`); };
  const LOOK = `(document.querySelector(".rd-toggle [data-view=turns]")?.getAttribute("aria-pressed") === "true" ? [...document.querySelectorAll("#reader-list .rl-row")].map((r) => (r.classList.contains("unread") ? "unread" : "read") + (r.querySelector(".rl-star.on") ? " star" : "")).join() : "the chat")`;
  /** What the Turns view shows, once it's `want` (or as it is after a while). */
  const shows = async (want) => { await K.seen(`${LOOK} === ${js(want)}`, 8000); return P.ev(LOOK); };
  const record = () => P.ev(`JSON.parse(localStorage.getItem("sb-host-reads-v1"))`), put = (r) => P.ev(`(localStorage.setItem("sb-host-reads-v1", ${js(js(r))}), true)`);
  const db = (f) => P.ev(`new Promise((done) => { const q = indexedDB.open("sagebrush-host-chats-v1"); q.onsuccess = () => { const D = q.result, t = D.transaction(["chats", "seen"], "readwrite"), chats = t.objectStore("chats"), seen = t.objectStore("seen"); ${f}; t.oncomplete = () => { D.close(); done(true); }; }; })`);
  const star = (k) => P.ev(`(document.querySelectorAll("#reader-list .rl-row")[${k}].querySelector(".rl-star").click(), true)`);

  await open(); for (const x of ["one", "two", "three"]) await say(x);
  // (this browser's copy of it is written, a second after)
  await P.until(`new Promise((done) => { const q = indexedDB.open("sagebrush-host-chats-v1"); q.onsuccess = () => { const D = q.result, g = D.transaction("chats").objectStore("chats").getAll(); g.onsuccess = () => { D.close(); done(g.result.some((r) => r.json.includes("said-3"))); }; }; })`);
  const MARKS = { v: "turns", w: Date.now() + 60_000, u: ["u:said-2"], s: ["u:said-1"] }, OTHER = { v: "log", w: 5, s: ["u:x"], later: 1 };
  await aside(); await put({ another: OTHER, [id]: { ...MARKS, later: 2 } });
  await open();
  const copy = await shows("read star,unread,read");
  ok(copy === "read star,unread,read", "HM-copy: a chat kept here without marks: the record's view, star and unread mark", copy);
  await aside(); await db(`chats.clear(); seen.clear()`); await put({ another: OTHER, [id]: { ...MARKS, later: 2 } });
  await open();
  const none = await shows("read star,unread,read");
  ok(none === "read star,unread,read", "HM-no-copy: the same with no copy of the chat here", none);

  await P.until(`document.querySelectorAll("#reader-list .rl-row").length === 3`, 3000).catch(() => {});
  await star(2);
  await K.seen(`(JSON.parse(localStorage.getItem("sb-host-reads-v1"))[${js(id)}].s ?? []).length === 2`, 5000);
  const r = await record();
  ok(js(r[id].s) === js(["u:said-1", "u:said-3"]) && js(r[id].u) === js(["u:said-2"]) && r[id].v === "turns", "HM-record: a star given here is in the record, with the marks that were there", r[id]);
  ok(r[id].later === 2 && js(r.another) === js(OTHER), "HM-record-rest: …what it has besides, and the other chats', as they were", r);

  await aside(); await put({ ...r, [id]: { ...r[id], s: ["u:said-3"], u: undefined } });
  await open();
  const off = await shows("read,read,read star");
  ok(off === "read,read,read star", "HM-off: a star taken off in the record, and a turn read there: so here", off);
  await sleep(1500); await open();
  const again = await shows("read,read,read star");
  ok(again === "read,read,read star", "HM-again: …and after a reload", again);

  // (the chat open here while another page writes the record)
  const unread = async (k) => { await P.ev(`(document.querySelectorAll("#reader-list .rl-row")[${k}].click(), true)`); await P.until(`!document.querySelector("#reader-bar").hidden`); await P.ev(`(document.querySelector("#reader-bar .rb-mark").click(), true)`); await P.until(`document.querySelectorAll("#reader-list .rl-row").length === 3`); await sleep(1500); };
  const base = { v: "turns", w: Date.now() + 60_000, s: ["u:said-1"] };
  await aside(); await put({ another: OTHER, [id]: base }); await open(); await shows("read star,read,read"); await sleep(1500);
  await put({ ...(await record()), [id]: { ...base, s: ["u:said-1", "u:said-2"] } });
  await unread(2);
  const both = await P.ev(LOOK), rec = (await record())[id];
  ok(both === "read star,read star,unread" && js(rec.s) === js(["u:said-1", "u:said-2"]) && js(rec.u) === js(["u:said-3"]), "HM-other-gives: a star given by another page while this one has the chat open, then a mark here: both stay", { both, rec });
  await put({ ...(await record()), [id]: { ...rec, s: ["u:said-2"] } });
  await unread(0);
  const less = await P.ev(LOOK), rec2 = (await record())[id];
  ok(less === "unread,read star,unread" && js(rec2.s) === js(["u:said-2"]), "HM-other-takes: …and one it took off stays off", { less, rec2 });
  await open(); const kept = await shows("unread,read star,unread");
  ok(kept === "unread,read star,unread", "HM-other-again: …after a reload too", kept);
  // (no copy here yet: a star of the record's taken off before the first is kept)
  await aside(); await db(`chats.clear(); seen.clear()`); await put({ another: OTHER, [id]: base }); await open(); await shows("read star,read,read"); await star(0); await sleep(2500);
  const early = await P.ev(LOOK), rec3 = (await record())[id];
  await open(); const early2 = await shows("read,read,read");
  ok(early === "read,read,read" && !rec3.s && early2 === early, "HM-early-off: with no copy of the chat here, a star taken off at once stays off", { early, rec3, early2 });
  await star(2); await sleep(1500);

  await aside(); await P.ev(`(localStorage.removeItem("sb-host-reads-v1"), true)`);
  await open(); await shows("read,read,read star"); await star(0); await sleep(1500);
  ok((await record()) === null && (await shows("read star,read,read star")) === "read star,read,read star", "HM-none: where there's no record, none is made");
});
