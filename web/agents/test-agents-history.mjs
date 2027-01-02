// ci: web-artifacts.1 order=100 runner=bun chrome
// The history of what the person opened (page/history.ts, bookmarks/view.ts), in real Chrome with two
// hosts: a chat and a file looked at for five seconds are listed, one passed by isn't, nor one an agent opened; by day,
// with what another of their browsers had; this device alone; searched from the bookmarks' tab too; a line's bookmark; one
// removed, all of it cleared, and turned off; and written at once, so that a reload loses none.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-history.mjs   (SHOTS=<folder>: pictures)
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { openHistory } from "./global/history.ts";
import { rig, sleep, until } from "./projects-kit.mjs";
import { browser, clock, pair, settle } from "./test-global-kit.mjs";

await rig("agents-history", async (K) => {
  const { ok, P, H1, H2, seen } = K, js = JSON.stringify, home = dirname(process.env.STUB_LOG);
  writeFileSync(join(home, "notes.md"), "# Notes\n");
  const sums = K.chat(H1, "Partial sums"), relay = K.chat(H2, "Relay tests"), passed = K.chat(H1, "Passed by");
  H1.chats.send(sums, { id: "u1", text: "hello" }); H2.chats.send(relay, { id: "u2", text: "hello" }); H1.chats.send(passed, { id: "u3", text: "hello" });
  await K.pair(H1); await K.pair(H2); await K.open();
  const go = async (id) => { await K.press(K.row(id)); await P.until(`!!document.querySelector("#log .turn") && document.querySelector("#threads .thread.on")?.dataset.thread === ${js(id)}`, 20_000); };
  // (the page looks once a second, and notes what has been in view for five: at most one look till it's first seen, and six more.
  //  Counted in the page's own seconds, as a slow computer's come late)
  const looked = (T = P) => T.ev(`new Promise((r) => { let n = 0; const i = setInterval(() => { if (++n === 8) { clearInterval(i); r(true); } }, 1000); })`);
  const LIST = `[...document.querySelectorAll("#marks-page .k-e")].map((e) => e.innerText.replace(/\\s+/g, " ").trim())`, list = () => P.ev(LIST);
  const all = (re, ms = 10_000) => seen(`${re}.test(${LIST}.join("\\n"))`, ms), tab = async (t) => { await P.until(`!!document.querySelector('#marks-page [data-tab="${t}"]')`); await K.press(`#marks-page [data-tab="${t}"]`); }, row = (path) => `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.dataset.place === ${js(`machine:${K.idOf(H1)}`)} && r.dataset.path === ${js(path)})`;
  const recs = () => [...H1.global.all()].filter((r) => r.rec.kind === "seen");
  await P.send("Page.bringToFront");

  // ---- looked at, and passed by
  await go(sums); await P.until(`!!${row("/notes.md")}`, 15_000); await P.ev(`(${row("/notes.md")}.click(), true)`); await looked();
  await go(passed); await sleep(1000); await go(relay); await looked();
  // (its file couldn't be fetched: said, and the next press tries again)
  await P.send("Network.enable"); await P.send("Network.setBlockedURLs", { urls: ["*/bookmarks.js*"] }); await K.press("#side-marks");
  const failed = await seen(`/couldn't be loaded/.test(document.querySelector("#marks-page").innerText)`); await P.send("Network.setBlockedURLs", { urls: [] }); await K.press("#side-marks");
  ok(failed && await seen(`!!document.querySelector('#marks-page [data-tab="history"]')`), "it couldn't be loaded: a second press loads it", await P.ev(`document.querySelector("#marks-page").innerText`));
  await K.press("#side-marks"); await tab("history");
  // (the chat and the file beside it are both at five seconds within one: either may be first)
  ok(await all(/^Relay tests/) && /^Relay tests big-server /.test((await list())[0]) && (await list()).slice(1).sort().join("\n").replace(/ \d.*/g, "") === "Partial sums lite\nnotes.md lite:~" && !(await list()).some((x) => /Passed by/.test(x)), "a chat and a file looked at for five seconds, the last first; one passed by isn't there", await list());
  ok((await P.ev(`[...document.querySelectorAll("#marks-page .k-day")].map((x) => x.textContent).join()`)) === "Today" && /bookmarks=history/.test(await P.ev("location.search")), "under its day, at an address of its own", await P.ev("location.search"));

  // ---- written at once, and once: a page loaded again right after has it
  const kept = () => JSON.stringify(recs().map((r) => r.rec.data));
  ok(await until(() => /Relay tests/.test(kept()), 8000), "it's on the hosts at once, for the other browsers", kept());
  const n = H1.global.all().length; await P.ev(`(() => { const f = Date.now; Date.now = () => f() + 61_000; return true; })()`); await sleep(2500);
  ok(H1.global.all().length === n, "…and nothing is written again while nothing new was opened", [n, H1.global.all().length]);
  await go(passed); await sleep(9000); await K.open(); await K.press("#side-marks"); await tab("history");
  ok(await all(/^Passed by/m, 8000) && await all(/Partial sums/), "one opened just before the page is loaded again is there after", await list());
  await K.press("#marks-page .k-e .k-del"); await seen(`!${LIST}.some((x) => /Passed by/.test(x))`);

  // ---- another browser of theirs
  const O = await browser(), L = await pair(H1), Y = openHistory(O.copy, { name: "Firefox on macOS", now: () => Date.now() + clock.ahead });
  O.carry.met(L); await settle(O, L);
  clock.ahead = -40 * 86_400_000; Y.saw({ kind: "file", to: "lite:/midterm.tex", title: "midterm.tex", where: "lite:/" });
  clock.ahead = 0; Y.saw({ kind: "chat", to: relay, title: "Relay tests", who: "Claude", where: "big-server", host: K.idOf(H2) }); await Y.flush(); await settle(O, L);
  await sleep(500);
  ok(!(await list()).some((x) => /midterm/.test(x)), "one that a browser nobody knows signed isn't shown");
  // (said in both lists, with the way to say whose it is)
  const MISS = `document.querySelector("#marks-page .k-miss")?.innerText.replace(/\\s+/g, " ")`, words = /^Another browser signed (something|\d+ things) here as you\. If it's yours, say so in Memory\. Open Memory$/;
  await seen(`!!document.querySelector("#marks-page .k-miss")`); const said = [await P.ev(MISS)]; await tab(""); await sleep(300); said.push(await P.ev(MISS), await P.ev(`document.querySelector("#marks-page").innerText`));
  ok(words.test(said[0]) && words.test(said[1]) && !/Nothing yet|pair both browsers/.test(said[2]), "…that another browser signed something is said, in the history and among the bookmarks, not that there is nothing", said);
  await K.shot("another-browser"); await tab("history"); await K.press("#marks-page .k-miss button");
  ok(await seen(`!!document.querySelector("dialog.win .mem-browser")`), "…with a button that opens Memory, where they say whose it is");
  await P.until(`[...document.querySelectorAll("dialog.win button")].some((b) => /It's my browser/.test(b.textContent))`, 15_000);
  // (their own press: a script's makes nobody theirs)
  await sleep(600); const yes = await K.at('dialog.win [data-key^="browser true"]', "center"); await K.mouse("mousePressed", yes); await K.mouse("mouseReleased", yes); await seen(`!document.querySelector("dialog.win .mem-browser")`); await P.ev(`(document.querySelector("dialog.win")?.close(), true)`);
  ok(await seen(`!document.querySelector("#marks-page .k-miss")`), "…and once they have, that's no longer said", await P.ev(MISS));
  ok(await all(/midterm\.tex .*on Firefox on macOS/) && (await list()).filter((x) => /Relay tests/.test(x)).length === 1, "known to be theirs, what was opened there is here, with where; a thing opened on both that day is one line", await list());
  ok(await seen(`[...document.querySelectorAll("#marks-page .k-day")].length === 2`), "40 days back, under its own day");
  await K.shot("history");
  const pick = (label, text) => P.ev(`(() => { const s = document.querySelector('#marks-page select[aria-label=${js(label)}]'); s.value = [...s.options].find((o) => o.textContent === ${js(text)}).value; s.dispatchEvent(new Event("change")); return s.checkVisibility(); })()`);
  ok(await pick("Device", "This device") && await seen(`!${LIST}.some((x) => /midterm/.test(x)) && ${LIST}.some((x) => /Partial sums/.test(x))`), "this device only", await list());
  await tab(""); await tab("history");
  ok(!(await list()).some((x) => /midterm/.test(x)), "…and that choice is kept", await list());
  const find = (w) => P.ev(`(() => { const i = document.querySelector("#marks-page input"); i.value = ${js(w)}; i.dispatchEvent(new Event("input")); return true; })()`);
  await tab(""); await find("midterm"); await sleep(400);
  ok(!(await P.ev(`[...document.querySelectorAll("#marks-page .k-more")].some((b) => /in History/.test(b.textContent))`)), "…and what it leaves out isn't offered among the bookmarks"); await find(""); await tab("history");
  await pick("Device", "All devices");

  // ---- the two tabs
  const press = async (n) => { await P.ev(`(document.querySelectorAll("#marks-page .k-e .mark-b")[${n}].click(), true)`); await sleep(500); return P.ev(`[...document.querySelectorAll("#marks-page .k-e .mark-b")].map((b) => b.getAttribute("aria-pressed") === "true").join()`); };
  const icons = [await press(0), await press(1), await press(1)];
  ok(icons.every((x, i) => x.startsWith(["true,false,false", "true,true,false", "true,false,false"][i])), "a line's icon says its own, whichever is pressed", icons);
  await tab("");
  ok(await all(/^Relay tests/) && (await list()).length === 1, "a line's icon bookmarks it", await list());
  // (what was opened first is bookmarked last: by when it was bookmarked, and nothing is kept of the visit)
  const mark = () => [...H1.global.all()].filter((r) => r.rec.kind === "mark" && !r.rec.data.gone).map((r) => r.rec.data), t0 = Date.now();
  await tab("history"); await P.ev(`([...document.querySelectorAll("#marks-page .k-e")].find((e) => /midterm/.test(e.innerText)).querySelector(".mark-b").click(), true)`);
  await until(() => mark().some((m) => /midterm/.test(m.to)), 8000); await tab("");
  const mid = mark().find((m) => /midterm/.test(m.to));
  ok(await all(/^midterm/) && mid?.at >= t0 && !["device", "r", "h", "here"].some((k) => k in mid), "one opened 40 days ago and bookmarked now: the newest bookmark, with nothing of that visit", [await list(), mid]);
  await K.press("#marks-page .k-e .mark-b"); await tab("history"); await tab("");
  await P.ev(`(() => { const i = document.querySelector("#marks-page input"); i.value = "midterm"; i.dispatchEvent(new Event("input")); return true; })()`);
  ok(await seen(`[...document.querySelectorAll("#marks-page .k-more")].some((b) => b.textContent === "1 in History")`), "searched among the bookmarks, what is in the history is said");
  await P.ev(`([...document.querySelectorAll("#marks-page .k-more")].find((b) => /History/.test(b.textContent)).click(), true)`);
  ok(await all(/^midterm\.tex/) && (await list()).length === 1, "…and one press shows it", await list());

  // ---- removed, cleared, off
  await K.press("#marks-page .k-e .k-del");
  ok(await until(() => !JSON.stringify(recs().map((r) => r.rec.data)).includes("midterm"), 20_000) && await seen(`${LIST}.length === 0`), "a line removed is gone, from the other browser's record too", await list());
  await P.ev(`(() => { const i = document.querySelector("#marks-page input"); i.value = ""; i.dispatchEvent(new Event("input")); return true; })()`);
  const foot = (t) => P.ev(`([...document.querySelectorAll("#marks-page .k-foot button")].find((b) => b.textContent === ${js(t)}).click(), true)`);
  await foot("Clear all history"); ok((await list()).length > 0, "clearing asks first"); await K.shot("history-clear"); await foot("Clear");
  ok(await seen(`${LIST}.length === 0`) && await until(() => !/Partial sums|notes\.md|Relay/.test(JSON.stringify(recs().map((r) => r.rec.data))), 20_000), "cleared, everywhere", await list());
  await P.ev(`(document.querySelector("#marks-page .k-foot input").click(), true)`);
  await go(sums); await looked(); await K.press("#side-marks"); await tab("history");
  ok((await list()).length === 0 && /Nothing is noted here/.test(await P.ev(`document.querySelector("#marks-page").innerText`)), "turned off, nothing is noted", await list());
  // ---- …in all this browser's tabs at once
  await P.ev(`(document.querySelector("#marks-page .k-foot input").click(), true)`);
  const Q = await K.B.tab(); await Q.navigate(`${K.origin}/agents/?speed=20&n=q`); await Q.until(`document.querySelectorAll("#threads .conn.on").length === 2`, 20_000);
  await P.send("Page.bringToFront"); await P.ev(`(document.querySelector("#marks-page .k-foot input").click(), true)`);
  await Q.send("Page.bringToFront"); await Q.ev(`(document.querySelector(${js(K.row(relay))}).click(), true)`); await looked(Q);
  await Q.ev(`(document.querySelector("#side-marks").click(), true)`); await Q.until(`!!document.querySelector('#marks-page [data-tab="history"]')`); await Q.ev(`(document.querySelector('#marks-page [data-tab="history"]').click(), true)`); await sleep(500);
  ok((await Q.ev(LIST)).length === 0 && !(await Q.ev(`document.querySelector("#marks-page .k-foot input").checked`)), "turned off in one tab, another that was open notes nothing either, and says so", await Q.ev(LIST));
  await Q.ev(`(document.querySelector("#marks-page .k-foot input").click(), true)`);
  ok(await seen(`document.querySelector("#marks-page .k-foot input")?.checked === true`), "…and turned on again there, it's on here", await P.ev(`document.querySelector("#marks-page .k-foot")?.innerText`));
  await Q.ev(`(document.querySelector("#marks-page .k-foot input").click(), true)`); await seen(`document.querySelector("#marks-page .k-foot input")?.checked === false`);
  await P.send("Page.bringToFront");
  await K.size(390, 844, true); await P.ev(`(document.querySelector("#marks-page .k-foot input").click(), true)`); await go(sums); await looked(); await K.press("#side-marks"); await tab("history"); await all(/Partial sums/);
  ok(await P.ev(`document.querySelector("#marks-page").scrollWidth <= innerWidth && document.querySelector("#marks-page .k-side").checkVisibility()`), "on a phone it fits, with a way to the left panel");
  await K.shot("history-phone");

  // ---- what couldn't be listed is said, and to nobody who signs in here next
  await K.size(1280, 900); const odd = `ghp_${"a1B2c3D4e5".repeat(4)}.md`, says = () => P.ev(`document.querySelector("#marks-page").innerText`);
  ok((await says()).includes("are also kept on the computers you connected, where your agents can search them."), "where it's kept is said under it");
  writeFileSync(join(home, odd), "x\n"); await go(relay); await P.ev(`(document.querySelector('#side-files-body .ft-row[data-place="machine:${K.idOf(H1)}"] .ft-dots, #side-files-body .ft-row[data-place="machine:${K.idOf(H1)}"]').focus(), true)`);
  await P.until(`!!${row("/" + odd)}`, 20_000); await P.ev(`(${row("/" + odd)}.click(), true)`);
  // (from when it is in view, not from the press)
  await P.until(`(document.querySelector("#artifacts .tab.on")?.innerText ?? "").includes("ghp_")`, 20_000); await looked();
  await K.press("#side-marks"); await tab("history");
  ok(await seen(`/ghp_.*isn't listed here/.test(document.querySelector("#marks-page").innerText)`), "a file whose name looks like a key isn't listed, and that's said", await says());
  // (what is listed after it doesn't take the words away before they were read; once they were, the next that is listed does)
  const open = async (path) => { await P.until(`!!${row(path)}`, 20_000); await P.ev(`(${row(path)}.click(), true)`); await P.until(`(document.querySelector("#artifacts .tab.on")?.innerText ?? "").includes(${js(path.slice(1, 6))})`, 20_000); await looked(); };
  const odd2 = odd.replace("ghp_a", "ghp_b"); writeFileSync(join(home, odd2), "x\n"); await open("/" + odd2); await open("/notes.md"); await K.press("#side-marks"); await tab("history");
  ok(await seen(`/ghp_b.*isn't listed here/.test(document.querySelector("#marks-page").innerText)`), "…also when another was listed before the tab is opened", await says());
  await K.signed(null); await seen(`document.querySelector("#side-marks").hidden`, 20_000); await K.signed("acct-2");
  await seen(`!document.querySelector("#side-marks").hidden`, 20_000); await K.press("#side-marks"); await tab("history"); await sleep(1500);
  ok(/Keep history in this browser/.test(await says()) && !/ghp_|isn't listed/.test(await says()), "signed out, and another account in: it says nothing of that file", await says());
  Y.stop(); O.copy.stop();
});
