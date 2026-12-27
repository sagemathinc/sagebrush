// ci: web-artifacts.1 order=59 runner=bun chrome
// TimeTravel of a host's files in every browser paired with it: two browsers (nothing of the one's in the other), a real
// host. What one types the other sees, with whose browser it was; a host too old for it, stopped, or started again; versions
// from before; a file renamed; a new browser; and a sign-out, which says what the host hasn't got.
//   (build web/dist first: SAGEBRUSH_AGENTS=1 bun web/build.ts)
//   CHROME=google-chrome bun web/agents/test-agents-host-timetravel.mjs        (SHOTS=folder: pictures)
import "../own-home.mjs";
import "../workspace/tt-on-suites.mjs";
import { existsSync, readdirSync } from "node:fs";
import { hostAgain, ok, openPage, sleep, suite } from "./notebook-behind-rig.mjs";
import { HOST, on, proj, put, store } from "./host-timetravel-rig.mjs";

put("notes.md", "# Notes\n\nThe first line.\n"); put("both.md", "# Both\n"); put("late.md", "# Late\n");

await suite(async (first) => {
  const A = on(first), B = on(await openPage(true));

  // ---- one edits, the other sees it
  await A.openFile("notes.md"); await A.type("\nTyped in A.\n");
  ok("HT-sent", await A.all("/proj/notes.md") >= 2, "typed in one browser: its versions are read back from the host", [await A.kept(), await A.sent()]);
  await B.openFile("notes.md"); await B.type("\nTyped in B.\n"); const b1 = await B.all("/proj/notes.md"); await B.travel();
  ok("HT-both", await B.manyAre(b1 + 2) && /Typed in B/.test(await B.body()), "in the other browser TimeTravel has the versions of both", [b1, await B.info(), await B.note()]);
  await B.shot("both");
  const older = await B.back(/^(?!.*Typed in B)[^]*Typed in A/s);
  ok("HT-older", / · Chrome on Linux$/.test(older ?? "") || / · this browser/.test(older ?? ""), "…each as it was", older);
  const oldest = await B.back(/^(?!.*Typed in)[^]*The first line/s);
  ok("HT-whose", / · Chrome on Linux/.test(oldest ?? ""), "…with the browser that made it", oldest);
  await B.dark(true); await B.shot("both-dark"); await B.dark(false);
  await A.travel();
  ok("HT-other", await A.manyAre(b1 + 2), "…and in the first one", await A.info());
  await B.leave(); const were = await A.many(); await B.type("\nMore from B.\n");
  ok("HT-live", await A.manyAre(were + 1, 8000) && await A.seen(`/More from B/.test(document.querySelector("#artifacts .tt-panel:not([hidden]) .tt-body")?.innerText ?? "")`), "both open: what the other one types comes into the panel by itself", [were, await A.info()]);
  await A.leave();
  ok("HT-place", existsSync(store) && !readdirSync(proj).some((n) => /history|jsonl|timetravel/i.test(n)), "kept in the host's own folder, and nothing beside the file", readdirSync(proj));

  // ---- a host from before it kept versions
  HOST.old = true;
  await hostAgain(); await A.online(); await B.online();
  await A.openFile("both.md"); await A.type("\nFrom A.\n"); await A.travel();
  ok("HT-old", await A.manyAre(2) && (await A.sent())["/proj/both.md"] === undefined && /aren't shown now/.test(await A.info()), "a host too old for it: this browser's own versions, and said that others' aren't shown", await A.info());
  await A.shot("old-host"); await A.leave();
  await B.openFile("both.md"); await B.type("\nFrom B.\n"); await sleep(500);
  const waits = [(await A.kept())["/proj/both.md"], (await B.kept())["/proj/both.md"]];
  HOST.old = false;
  await hostAgain(); await A.online(); await B.online();
  const went = [await A.all("/proj/both.md", 8000), await B.all("/proj/both.md", 8000)];
  ok("HT-updated", waits.every((n, i) => n >= 2 && went[i] >= n), "the host updated and started again: what waited in both browsers goes there at once", [waits, went]);
  await A.travel(); await B.travel();
const every = went[0] + went[1] - 1;
  ok("HT-updated-both", await A.manyAre(every) && await B.manyAre(every) && (await sleep(700), await A.many() === every && await B.many() === every), "…and both have both: what the second browser found in the file is the first one's version, shown once", [went, await A.info(), await B.info()]);
  await A.leave(); await B.leave();

  // ---- renamed, and a new browser
  await A.openFile("notes.md"); await A.travel(); await A.manyAre(were + 1); const all = await A.many(); await A.leave();
  await A.rename(A.row("notes.md"), "renamed.md"); await A.until(`!!${A.row("renamed.md")}`, 10000); await sleep(1000);
  const C = on(await openPage(true));
  await C.openFile("renamed.md"); await C.travel();
  const first1 = await C.manyAre(all) && await C.back(/^(?!.*Typed in)[^]*The first line/s);
  ok("HT-new-browser", !!first1, "a browser paired just now, the file renamed and only opened: every version is there, back to the first", [all, await C.info(), first1]);
  await C.shot("new-browser"); await C.leave();
  await C.type("\nTyped in C.\n"); await C.all("/proj/renamed.md");

  // ---- a page closed before the host answered
  HOST.silent = true;
  await C.openFile("late.md"); await C.type("\nLate.\n"); await sleep(600);
  const before = (await C.sent())["/proj/late.md"], url = await C.ev("location.href.replace(/#.*/, '')");
  await C.send("Page.navigate", { url: "about:blank" }); await sleep(300); HOST.silent = false;
  await C.go(url);
  ok("HT-closed", !before && await C.all("/proj/late.md", 40000) >= 2, "the page closed in the middle of it: they go once it's open again", [before, await C.kept(), await C.sent()]);

  // ---- a sign-out
  // (what is there is noted a moment after the host has it: till then it's said to wait)
  await C.until(`Promise.resolve(__sbAccountHooks.versions()).then((w) => !w)`, 20000);
  HOST.old = true;
  await hostAgain(); await C.online();
  await C.openFile("both.md"); await C.type("\nOnly in C.\n"); await sleep(500);
  const words = await C.ev(`__sbAccountHooks.versions()`), had = await C.kept();
  ok("HT-said", /^Past versions \(TimeTravel\) of a file on your hosts haven't reached its host yet\. They stay in this browser/.test(words), "before a sign-out it says what hasn't reached a host", words);
  await C.ev(`(localStorage.removeItem("sb-hosts-v1"), new BroadcastChannel("sagebrush-hosts-forget").postMessage("forget"), true)`);
  await sleep(2500);
  const left = await C.kept();
  ok("HT-signed-out", had["/proj/renamed.md"] > 0 && had["/proj/both.md"] > 0 && Object.keys(had).every((p) => left[p] === had[p]), "a sign-out: no version goes from this browser, sent or not", [had, left]);
  ok("HT-out-of-sight", !(await C.ev(`/renamed\\.md|both\\.md|Typed in|Only in C/.test(document.body.innerText)`)), "…and none is in sight", await C.ev("document.body.innerText.slice(0, 600)"));
  ok("HT-quiet", ![A, B, C].flatMap((P) => P.exceptions).length, "nothing thrown in the pages", [A, B, C].map((P) => P.exceptions));
});
