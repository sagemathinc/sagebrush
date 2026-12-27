// ci: web-sync.10 order=52 chrome
// The person's hosts in a browser approved before this version came, and who gets none of them, end to end (the kit:
// hosts-follow-kit.mjs):
//   - two hosts paired in the first browser, with chats on both and a project over them; a second browser approved, all of
//     it before there was a list of hosts, and with hosts from before it too;
//   - only the second has the newer page: it says where the hosts come from, and never that there's nothing;
//   - the page is a newer one in both, the hosts aren't yet: listed in the second, which says "Needs an update" everywhere,
//     and shows how;
//   - the hosts are updated, one while the first browser is closed: the second finds out by itself, and says which browser
//     lets it in; once that one is open it's let in at both, and has the chats and the project, with nothing clicked anywhere;
//   - signed in as the same person and not approved, or with other digits: no host, and none lets it in;
//   - the sign-in run out: no host is shown or connected, till the same person is back;
//   - another account in the same browser: nothing of the first one's hosts, its list or what let it in.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome node web/cloud/sync/test-hosts-follow-before.mjs
//   (OLD: a tree of an earlier version, built: its page and its hosts are the ones before. SHOTS: a folder for pictures)
import { A, build, DLG, follow, home2, J, lab, ok, origins, SECTIONS, sleep, start, stop } from "./hosts-follow-kit.mjs";

const A2 = "b8e1b8e1-0022-4b8e-9b8e-b8e1b8e1b822", OLD = process.env.OLD, BEFORE = OLD ? { HOST: OLD } : { OLDER: "1" };
const CONNECTED = `document.querySelectorAll("#threads .thost .conn.on").length`, KEPT = `JSON.stringify([localStorage.getItem("sb-hosts-v1"), localStorage.getItem("sb-hosts-account-v1")])`;
/** The keys this browser holds for its hosts, by name, and the public half of the one it signs with. */
const HELD = `(async () => { const none = { ids: [], sign: "" }; if (!(await indexedDB.databases()).some((d) => d.name === "sagebrush-host-device-v1")) return none; return new Promise((r) => { const o = indexedDB.open("sagebrush-host-device-v1"); o.onsuccess = () => { const db = o.result; if (!db.objectStoreNames.length) { db.close(); return r(none); } const s = db.transaction("keys").objectStore("keys"), ids = s.getAllKeys(), sign = s.get("p256-sign"); sign.onsuccess = async () => { db.close(); r({ ids: ids.result, sign: sign.result ? (await crypto.subtle.exportKey("jwk", sign.result.publicKey)).x : "" }); }; }; }); })()`;
/** The chat list: each section's name and its chats. */
const LIST = `(() => { const out = []; for (const e of document.querySelectorAll("#threads > *")) { if (e.matches(".thost")) out.push([e.querySelector(".thost-name").textContent]); else if (e.matches(".trow")) out.at(-1)?.push(e.querySelector(".tname").textContent); } return out; })()`;

await follow("hosts-follow-before", 3, async ({ h, load, tab, pair, shot, text, now, title, has, seen, press, type, gone, saved, look, keepCode, approve, said }) => {
  const RECORD = /^\/api\/sync\/v1\/e2e\/record/;
  const earlier = (on, which = origins) => { build(on && OLD); for (const o of which) o.refuse(on && !OLD ? (_m, url) => RECORD.test(url) : null); };
  earlier(true);
  await lab.start(BEFORE);
  let two = await start("big box", home2, 0, BEFORE);
  const devices = async () => [await lab.host.ask("devices"), await two.ask("devices")];

  // ---- before: two hosts in the first browser, a project over them; a second browser approved
  const a = await tab(0);
  await keepCode(a); await gone(a); await saved(a);
  await pair(a, lab.host); await pair(a, two, 2);
  const one = await lab.host.ask("chat Tests"), docs = await two.ask("chat Docs");
  const D = `document.querySelector("dialog.project-dlg[open]")`;
  const fill = (label, value) => a.ev(`(() => { const r = [...${D}.querySelectorAll(".hcs-row")].find((x) => x.firstChild.textContent === ${J(label)}), x = r.lastElementChild; if (x.tagName === "SELECT") { x.value = [...x.options].find((o) => o.textContent === ${J(value)}).value; x.dispatchEvent(new Event("change")); } else { x.value = ${J(value)}; x.dispatchEvent(new Event("input")); } return true; })()`);
  const put = async (chat, name, made) => {
    await a.until(`!!document.querySelector('#threads .thread[data-thread="${chat}"]')`, 30000);
    await a.ev(`(document.querySelector('#threads .thread[data-thread="${chat}"]').parentElement.querySelector(".thread-more").click(), true)`);
    const item = `[...document.querySelectorAll(".tmenu button")].find((b) => /^(Name and p|P)roject/.test(b.textContent))`;
    await a.until(`!!${item}`); await a.ev(`(${item}.click(), true)`); await a.until(`!!${D}`);
    if (made) await fill("Project", name); else { await fill("Project", "New project…"); await fill("New project", name); }
    await a.ev(`(${D}.querySelector("button.primary").click(), true)`); await a.until(`!${D}`);
  };
  await put(one, "Sagebrush"); await sleep(1000); await put(docs, "Sagebrush", true);
  const ALL = `(${LIST}.find((s) => s[0] === "Sagebrush") ?? []).slice(1).sort().join() === "Docs,Tests"`;
  await a.until(ALL, 30000);
  const b = await tab(1);
  await approve(a, b);
  await sleep(1500);
  ok(!(await b.ev(SECTIONS)).some((x) => /^On /.test(x)) && (await devices()).every((l) => l.length === 1), "before: b is approved, and has none of a's hosts", [await now(b), await devices()]);

  // ---- the second alone has this page: the first hasn't said which hosts there are
  const UNTOLD = "If you added hosts in another browser, open Sagebrush there once: they come from there.", side = `document.querySelector("#threads").innerText`, marks = `document.querySelector("#marks-page").innerText`;
  earlier(false, [origins[1]]);
  // (as where the site offers the hosts' installer)
  await b.ev(`(localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await load(b, 1);
  ok(await seen(b, `${side}.includes(${J(UNTOLD)})`, 30000), "b: its first list is empty, and it says where hosts would come from, if there are any", await b.ev(side));
  await shot(b, "untold", [1280, 800]); await shot(b, "untold-narrow", [390, 760]); await shot(b, "x", [1280, 800]);
  await b.ev(`(document.querySelector("#side-marks").click(), true)`);
  ok(await seen(b, `${marks}.includes(${J(UNTOLD)})`, 10000) && !/Nothing yet/.test(await b.ev(marks)), "…and so do the bookmarks, not that there are none", await b.ev(marks));
  await b.ev(`(document.querySelector("#sb-hosts-btn").click(), true)`);
  ok(await seen(b, `document.querySelector("dialog.sb-hosts-dlg")?.innerText.includes(${J(UNTOLD)})`, 10000), "…and the window of the hosts", await b.ev(`document.querySelector("dialog.sb-hosts-dlg")?.innerText`));
  await b.ev(`(document.querySelector("dialog.sb-hosts-dlg").close(), document.querySelector("#threads .tnone-x").click(), true)`);
  ok(await seen(b, `!${side}.includes(${J(UNTOLD)})`, 5000), "…one with none puts the line away", await b.ev(side));
  ok(await seen(b, `/Nothing yet/.test(${marks}) && !${marks}.includes(${J(UNTOLD)})`, 5000), "…and it's gone from the bookmarks too, then and there", await b.ev(marks));
  await b.ev(`(document.querySelector("#sb-hosts-btn").click(), true)`); await b.until(`!!document.querySelector("dialog.sb-hosts-dlg .sb-hosts-add")?.innerText`, 10000);
  ok(!(await b.ev(`document.querySelector("dialog.sb-hosts-dlg").innerText`)).includes(UNTOLD), "…and from the window of the hosts", await b.ev(`document.querySelector("dialog.sb-hosts-dlg").innerText`));
  await b.ev(`(document.querySelector("dialog.sb-hosts-dlg").close(), document.querySelector("#side-memory").click(), true)`); await b.until(`!!document.querySelector("dialog.win[open]")?.innerText`, 10000); await sleep(500);
  ok(!(await b.ev(`document.querySelector("dialog.win[open]").innerText`)).includes(UNTOLD), "…and from the notes", await b.ev(`document.querySelector("dialog.win[open]").innerText`));
  await b.ev(`(document.querySelector("dialog.win[open]").close(), true)`);
  await load(b, 1); await sleep(6000);
  ok(!(await b.ev(side)).includes(UNTOLD), "…also after a reload", await b.ev(side));

  // ---- the page is this one in both, the hosts aren't yet
  earlier(false);
  await load(a, 0); await load(b, 1);
  ok(await seen(a, `${CONNECTED} === 2`), "a: the new page works with the older hosts", await now(a));
  // (b may have looked just before the first wrote its list: looked at again, as when the person comes back to it)
  for (let i = 0; i < 4 && !(await seen(b, `["On my lab", "On big box"].every((x) => ${SECTIONS}.includes(x))`, 11000)); i++) await look(b);
  ok(await seen(b, `["On my lab", "On big box"].every((x) => ${SECTIONS}.includes(x))`, 100), "b: both are listed", await now(b));
  const panel = `document.querySelector("dialog.host-page-dlg[open]")`;
  ok(await seen(b, `${LIST}.length === 3 && [...document.querySelectorAll("#threads .tnone")].filter((x) => x.textContent === "Needs an update. How to update").length === 2`, 30000), "…each with a few words of why it isn't connected, and the way to what to do", await b.ev(side));
  const file = `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.querySelector(".ft-name")?.textContent === "my lab")`;
  ok(await seen(b, `(${file}?.querySelector(".ft-status")?.textContent ?? ${file}?.querySelector(".ft-dot")?.title) === "needs an update"`, 10000), "…the same words among the files, not that it's offline", await b.ev(`${file}?.outerHTML`));
  await b.ev(`(document.querySelector("#side-marks").click(), true)`);
  ok(await seen(b, `/my lab needs an update before[^]*How to update/.test(${marks})`, 10000) && !/Nothing yet|offline/.test(await b.ev(marks)), "…and the bookmarks say what they wait for", await b.ev(marks));
  await shot(b, "old-marks", [1280, 800]);
  const WIN = `document.querySelector("dialog.win[open]")`, BOARD = `document.querySelector("#board-page")`;
  await b.ev(`(document.querySelector("#side-memory").click(), true)`);
  ok(await seen(b, `/my lab needs an update before[^]*How to update/.test(${WIN}?.innerText)`, 10000) && !/No notes yet|offline|isn't connected/.test(await b.ev(`${WIN}.innerText`)), "…and the notes", await b.ev(`${WIN}?.innerText`));
  await shot(b, "old-notes", [1280, 800]);
  await b.ev(`(${WIN}.close(), document.querySelector("#side-board").click(), true)`);
  ok(await seen(b, `/my lab needs an update before[^]*How to update/.test(${BOARD}.innerText)`, 10000) && !/Nothing on the board|offline|not connected/.test(await b.ev(`${BOARD}.innerText`)), "…and the board", await b.ev(`${BOARD}.innerText`));
  await shot(b, "old-board", [1280, 800]);
  // (a post for one of them, begun before: the form says the same as the list, never that it's offline)
  const compose = `([...${BOARD}.querySelectorAll("button")].find((x) => x.textContent === "Post an instruction").click(), true)`, posting = `${BOARD}.querySelector(".form")?.innerText ?? ""`;
  await b.ev(compose);
  ok(await seen(b, `/Every host/.test(${posting})`, 5000) && !/offline/.test(await b.ev(posting)), "…and a new post's form", await b.ev(posting));
  await b.ev(`(sessionStorage.setItem("sb-host-board-drafts-v1", JSON.stringify({ "new/host": JSON.parse(localStorage.getItem("sb-hosts-v1")).find((h) => h.name === "my lab").id })), true)`);
  await b.ev(`([...${BOARD}.querySelectorAll("button")].find((x) => x.textContent === "Cancel").click(), true)`); await b.ev(compose);
  ok(await seen(b, `/my lab needs an update before/.test(${posting}) && /my lab \\(needs an update\\)/.test(${posting})`, 5000) && !/offline/.test(await b.ev(posting)), "…also for a post begun for that host", await b.ev(posting));
  await b.ev(`(sessionStorage.removeItem("sb-host-board-drafts-v1"), true)`);
  await b.ev(`(document.querySelector("#side-marks").click(), true)`); await b.until(`!!document.querySelector("#marks-page .k-none .k-more")?.checkVisibility()`, 10000);
  await b.ev(`(document.querySelector("#marks-page .k-none .k-more").click(), true)`);
  ok(await seen(b, `(() => { const d = document.querySelector("dialog.host-page-dlg[open]"); return !!d && /^Version on /.test(d.querySelector("h3").textContent) && /Needs an update/.test(d.innerText) && !!d.querySelector(".host-ver details[open]") && /Then open Sagebrush in “[^”]+” once/.test(d.innerText); })()`, 10000), "…where a press shows how to update it", await b.ev(`document.querySelector("dialog.host-page-dlg[open]")?.innerText`));
  await shot(b, "old-how", [1280, 800]); await shot(b, "old-how-narrow", [390, 760]); await shot(b, "x", [1280, 800]);
  await b.ev(`(document.querySelector("dialog.host-page-dlg[open]").close(), true)`);
  await b.ev(`([...document.querySelectorAll("#threads .thost")].find((x) => x.querySelector(".thost-name").textContent === "On my lab").querySelector(".thost-name").click(), true)`);
  await b.until(`!!${panel}`, 10000);
  const older = /my lab needs an update before this browser can use it\. You can update it in “[^”]+”\./;
  ok(await seen(b, `${older}.test(${panel}.innerText)`, 30000), "b: its window says that it needs an update first, and where", [await b.ev(`${panel}.innerText`), await now(b)]);
  await shot(b, "old-host", [1280, 800]); await shot(b, "old-host-dark", [1280, 800, "dark"]); await shot(b, "old-host-narrow", [390, 760]); await shot(b, "x", [1280, 800]);
  await b.ev(`(${panel}.close(), true)`);
  ok((await devices()).every((l) => l.length === 1), "…and none let it in", await devices());

  // ---- b reloaded on a slow line: what it says of them from its first moment on, as the account's list comes long after they said no
  await b.ev(`(document.querySelector("#side-marks").click(), true)`); await b.until(`!!document.querySelector("#marks-page")?.checkVisibility()`);
  const WATCH = `(() => { const S = window.__said = []; setInterval(() => { const list = [...document.querySelectorAll("#threads .thost")].filter((x) => /^On /.test(x.querySelector(".thost-name")?.textContent ?? "")).map((x) => x.querySelector(".thost-name").title.split(". ")[0] + " | " + (x.nextElementSibling?.matches(".tnone") ? x.nextElementSibling.textContent : "")); const files = [...document.querySelectorAll("#side-files-body .ft-row")].filter((r) => /^(my lab|big box)$/.test(r.querySelector(".ft-name")?.textContent)).map((r) => "files: " + (r.querySelector(".ft-status")?.textContent || r.querySelector(".ft-dot")?.title)); const marks = document.querySelector("#marks-page"), l = [...list, ...files, marks?.checkVisibility() ? "marks: " + marks.innerText.replace(/\\s+/g, " ").slice(0, 300) : ""]; if (JSON.stringify(l) !== JSON.stringify(S.at(-1))) S.push(l); }, 20); })()`;
  const { identifier } = await b.send("Page.addScriptToEvaluateOnNewDocument", { source: `addEventListener("DOMContentLoaded", () => ${WATCH})` });
  const line = (latency, rate) => b.send("Network.emulateNetworkConditions", { offline: false, latency, downloadThroughput: rate, uploadThroughput: rate });
  await line(300, 200e3);
  await b.send("Page.reload");
  const HOW = `(window.__said?.at(-1) ?? []).filter((x) => /needs an update/i.test(x)).length === 5`;
  ok(await seen(b, HOW, 30000), "b, loaded again on a slow line: it says what they need in the chat list, the files and the bookmarks", await b.ev(`window.__said?.at(-1)`));
  const said1 = (await b.ev(`window.__said`)) ?? [];
  ok(said1.some((l) => /connecting/i.test(l.join())) && !said1.some((l) => /offline|not connected|nothing yet/i.test(l.join())), "…and till it knows, that it's connecting: never that they're offline", said1.filter((l) => /offline|not connected|nothing yet/i.test(l.join())).slice(0, 2));
  await line(0, -1); await b.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });

  // ---- the hosts are updated
  const port = two.port;
  await a.send("Page.navigate", { url: "about:blank" });
  await stop(two.p); two = await start("big box", home2, port);
  ok(await seen(b, `[...document.querySelectorAll("#threads .tnone")].map((x) => x.textContent).sort().join() === "Doesn't know this browser yet,Needs an update. How to update"`, 60000), "b: one was updated while a is closed: b finds out by itself, and no longer says that it needs one", await b.ev(side));
  await lab.stop(); await lab.start();
  await load(a, 0);
  ok(await seen(b, `${CONNECTED} === 2`, 90000), "b: once the hosts are this version and a was opened, both let it in: approved before, and nothing clicked in either browser", [await now(b), await devices(), await b.ev(`document.querySelector("#threads").innerText`)]);
  ok(!(await a.ev(`!!${DLG}`)) && !(await b.ev(`!!${DLG}`)), "…and nothing asked", [await text(a), await text(b)]);
  ok(await seen(b, ALL, 30000), "b: the project is there, with the chats of both hosts", await b.ev(LIST));
  ok(J((await b.ev(LIST)).map((s) => s[0])) === J((await a.ev(LIST)).map((s) => s[0])), "…and the sections in the first one's order", [await a.ev(LIST), await b.ev(LIST)]);
  await shot(b, "b-after", [1280, 800]); await shot(b, "b-after-dark", [1280, 800, "dark"]); await shot(b, "b-after-narrow", [390, 760]); await shot(b, "x", [1280, 800]);
  await a.ev(`([...document.querySelectorAll("#threads .thost")].find((x) => x.querySelector(".thost-name").textContent === "On my lab").querySelector(".thost-name").click(), true)`);
  await a.until(`!!${panel}`, 10000);
  await a.ev(`(${panel}.querySelector("details").open = true, true)`);
  ok(await seen(a, `/Chrome on Linux/.test(${panel}.querySelector(".hp-details").innerText)`, 10000), "a: the host's window lists the browsers it knows", await a.ev(`${panel}.innerText`));
  await shot(a, "a-host", [1280, 800]); await shot(a, "a-host-dark", [1280, 800, "dark"]); await shot(a, "a-host-narrow", [390, 760]); await shot(a, "x", [1280, 800]);
  await a.ev(`(${panel}.close(), document.querySelector("#sb-hosts-btn").click(), true)`); await b.ev(`(document.querySelector("#sb-hosts-btn").click(), true)`);
  const names = `[...document.querySelectorAll("dialog.sb-hosts-dlg .sb-hosts-list > *")].map((x) => ["my lab", "big box"].find((n) => x.textContent.includes(n)))`;
  await sleep(1500);
  ok(J(await b.ev(names)) === J(["my lab", "big box"]) && J(await a.ev(names)) === J(["my lab", "big box"]), "…and the window of the hosts has them in one order in both", [await a.ev(names), await b.ev(names)]);
  await shot(a, "a-list", [1280, 800]); await shot(b, "b-list", [1280, 800]);
  for (const P of [a, b]) await P.ev(`(document.querySelectorAll("dialog.sb-hosts-dlg").forEach((d) => d.close()), true)`);
  const both = await devices();
  ok(both.every((l) => l.length === 2 && l.every((d) => d.identity)), "…each host knows two browsers of the account", both);

  // ---- the same person's sign-in, not approved
  const c = await tab(2);
  await title(c, "Approve this browser"); await title(a, "Is this you?");
  await sleep(2000);
  const none = async (P) => !(await P.ev(SECTIONS)).some((x) => /^On /.test(x)) && !/my lab|big box/.test(await P.ev(KEPT));
  ok(await none(c) && J(await devices()) === J(both), "c: signed in and not approved: no host", [await c.ev(KEPT), await devices()]);
  await press(a, "Show code");
  await c.until(`!!${DLG}?.querySelector(".mfk-digits")`, 30000); await has(a, "Type the six digits");
  const six = await c.ev(`${DLG}.querySelector(".mfk-digits").textContent.replace(/\\D/g, "")`), other = String((Number(six) + 1) % 1e6).padStart(6, "0");
  for (let i = 0; i < 3; i++) { await type(a, other); await press(a, "Go on"); if (i < 2) await has(a, "Not those digits"); }
  await sleep(4000);
  ok(await none(c) && J(await devices()) === J(both), "c: the digits typed were others: no host, and neither lets it in", [await c.ev(KEPT), await text(a), await devices()]);
  for (const P of [a, c]) if (await text(P)) await P.ev(`([...${DLG}.querySelectorAll("button")].at(-1).click(), true)`);
  await c.send("Page.navigate", { url: "about:blank" });

  // ---- the sign-in runs out, and comes back
  origins[1].session(""); await load(b, 1, undefined, `document.querySelector("#acctslot .sbacct-in")`);
  await sleep(2000);
  ok(!(await b.ev(SECTIONS)).some((x) => /^On /.test(x)) && (await b.ev(CONNECTED)) === 0, "b: its sign-in ran out: no host is shown, or connected", await b.ev(LIST));
  origins[1].session(await h.signIn(A)); await load(b, 1);
  ok(await seen(b, `${CONNECTED} === 2`, 60000) && (await devices()).every((l) => l.length === 2), "b: signed in again: both are back, as the same browser", [await now(b), await devices()]);

  // ---- another account in the same browser
  const held = await b.ev(HELD);
  ok(held.ids.length >= 3 && held.ids.includes("p256-sign"), "(b holds a key for each of the two hosts, and one to sign with)", held);
  origins[1].session(await h.signIn(A2)); await load(b, 1, undefined, `document.querySelector("#acctslot .sbacct-btn")`);
  await b.until(`localStorage.getItem("sb-hosts-owner") === ${J(A2)}`, 40000);
  await sleep(3000);
  const words = await b.ev(`document.body.innerText`), now2 = await b.ev(HELD);
  ok(await none(b) && !/my lab|big box|Sagebrush · /.test(words) && now2.ids.join() === "p256-sign" && now2.sign !== held.sign, "b: another account in it: no host, nothing of their list, no key they know this browser by, and another one to sign with", [await b.ev(KEPT), held, now2, words.slice(0, 600)]);
  await look(a); await sleep(1500);
  ok(await a.ev(`${CONNECTED} === 2`) && (await a.ev(SECTIONS)).includes("On my lab"), "a: …and its own are as they were", await now(a));
  ok(![a, b, c].some((P) => P.errors.length), "no error in the pages", [a.errors, b.errors, c.errors]);
  if (process.env.SAID) console.log(said.join("\n"));
  await stop(two.p);
}, { accounts: [A, A2] });
