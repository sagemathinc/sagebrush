// ci: web-sync.10 order=52 chrome
// The person's hosts in all their browsers, end to end: the built page (web/dist) in three browsers (headless Chromiums, each
// its own profile and session) against the real key chain and record in Miniflare, and a real host (host/src, in a process
// of its own, stopped and started again), reached on this machine:
//   - a host paired in the first; a second browser approved from it while the host is off, and the first closed: once the host
//     runs, the second is connected to it, without a link; the first gets back what the second moves and pins;
//   - removed from the account while the host is off: said so; the host refuses it once the first browser has reached it;
//   - signed out and in again: the hosts are back;
//   - in by the recovery code: the hosts are listed, and none lets it in till another browser is asked and says so; the
//     others removed there: which hosts still have to hear it;
//   - forgotten in one: gone in all, and the host lets none of them in any more;
//   - nothing of a host, its name or address, is sent to the site in the clear.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome node web/cloud/sync/test-hosts-follow.mjs
import { A, follow, home2, J, lab, ok, ON, DLG, origins, SECTIONS, sleep, start, stop } from "./hosts-follow-kit.mjs";

await follow("hosts-follow", 4, async ({ h, load, pair, tab, text, now, title, has, seen, press, type, gone, menu, saved, look, keepCode, approve, sent, said }) => {
  await lab.start();
  // ---- the first browser, and a host paired there
  const a = await tab(0);
  const code = await keepCode(a); await gone(a); await saved(a);
  ok(await pair(a, lab.host), "a: a host paired by its link, and connected", await now(a));
  const devices = () => lab.host.ask("devices");
  let D = [];
  for (let i = 0; i < 100 && !(D[0]?.identity); i++) { await sleep(100); D = await devices(); }
  ok(D.length === 1 && !!D[0].identity, "…it knows who this browser is in the account", D);
  let onList = -1;
  await sleep(1500); onList = await lab.host.ask("listed");
  ok(onList === -1, "…and nothing of the account's other browsers: no list", onList);
  const chat = await lab.host.ask("chat one");

  // ---- a second one, approved while the host is off, and the first closed
  await lab.stop();
  let b = await tab(1);
  const r = await approve(a, b);
  ok(/It gets your files and your hosts: my lab\./.test(r.said), "a: before the digits it says what the other gets", r.said);
  ok(/It opens your files, and uses your hosts, now/.test(r.end), "a: …and after", r.end);
  await a.send("Page.navigate", { url: "about:blank" });
  ok(await seen(b, `${SECTIONS}.includes("On my lab")`), "b: the host is there, without a link", await now(b));
  await lab.start();
  ok(await seen(b, ON, 60000), "b: the host started, and the first browser closed: it lets this one in", [await now(b), await devices()]);
  D = await devices();
  ok(D.length === 2 && D.every((d) => d.identity) && D[0].identity !== D[1].identity, "…as a browser of its own", D);

  // ---- what the second moves and pins is so in the first
  const drag = (P, from, to) => P.ev(`(() => { const H = [...document.querySelectorAll("#threads .thost")], f = H.find((x) => x.dataset.key.startsWith(${J(from)})), t = H.find((x) => x.dataset.key.startsWith(${J(to)})), dataTransfer = new DataTransfer(); for (const [e, n] of [[f, "dragstart"], [t, "dragover"], [t, "drop"], [f, "dragend"]]) e.dispatchEvent(new DragEvent(n, { bubbles: true, cancelable: true, dataTransfer })); return true; })()`);
  await b.until(`!!document.querySelector('#threads .thread[data-thread="${chat}"]')`, 30000);
  await drag(b, "browser", "host:");
  await b.ev(`(() => { const row = document.querySelector('#threads .thread[data-thread="${chat}"]').closest(".trow"); [...row.querySelectorAll("button")].at(-1).click(); const m = [...document.querySelectorAll("[role=menuitem], .menu button, .tmenu button")].find((x) => /^Pin/.test(x.textContent.trim())); m?.click(); return !!m; })()`);
  const pinned = `Object.keys(JSON.parse(localStorage.getItem("sb-host-chat-pins-v1") ?? "{}")).includes(${J(chat)})`;
  ok(await seen(b, pinned, 5000), "b: a chat pinned there", await b.ev(`document.querySelector("#threads").innerHTML.slice(0, 600)`));
  await sleep(1500);
  await load(a, 0);
  ok(await seen(a, `${SECTIONS}[0] === "In this browser" && ${SECTIONS}[1] === "On my lab" && ${pinned}`), "a: the order and the pinned chat are here too", [await now(a), await a.ev(`JSON.stringify(localStorage)`)]);

  // ---- removed while the host is off
  await lab.stop();
  await a.until(`!${ON}`, 60000);
  await b.send("Page.navigate", { url: "about:blank" });
  await menu(a, "Browsers and recovery…");
  await a.until(`(${DLG}?.querySelectorAll(".mfk-row").length ?? 0) === 2`, 30000);
  await press(a, "Remove");
  await a.until(`/^Remove “/.test(${DLG}?.querySelector("h3")?.textContent ?? "")`);
  const asks = await text(a);
  await press(a, "Remove");
  await has(a, "Removed “");
  const words = await text(a);
  ok(/or use your hosts/.test(asks) && /my lab isn't connected, and still lets it in until one of your browsers reaches it/.test(words), "a: removed; it says that the host is off, and what that means", [asks, words]);
  await press(a, "Close"); await gone(a);
  await lab.start();
  ok((await devices()).length === 2, "(the host started again still knows it)");
  let left = [];
  for (let i = 0; i < 300 && left.length !== 1; i++) { await sleep(200); left = await devices(); }
  ok(left.length === 1 && left[0].identity === D[0].identity, "…once a has reached the host, it knows it no more", left);
  await sleep(1500); onList = await lab.host.ask("listed");
  ok(onList === -1, "…by its name alone: the account's list of its browsers was never sent", onList);
  await load(b, 1);
  await title(b, "This browser was removed", 60000);
  ok(!(await b.ev(SECTIONS)).includes("On my lab") && !(await b.ev(`localStorage.getItem("sb-hosts-v1") ?? ""`)).includes("my lab"), "b: told that it was removed; the host has gone there", await now(b));

  // ---- approved again, signed out and in again
  await press(b, "Approve it again");
  await approve(a, b);
  ok(await seen(b, ON, 60000), "b: approved again: the host lets it in", await now(b));
  {
    await saved(b);
    const n = b.loads, key0 = (await devices()).length;
    // (while My files is still opening here, that is said first, under the same title: it goes by itself, then the question)
    await menu(b, "Sign out"); await title(b, "Sign out?"); await b.until(`[...document.querySelectorAll("dialog[open] button")].some((x) => x.textContent === "Sign out")`, 40000); await press(b, "Sign out");
    for (let t = 0; t < 400 && b.loads === n; t++) await sleep(100);
    await b.until(`document.readyState === "complete" && !!document.querySelector("#acctslot .sbacct-in")`, 30000);
    ok((await b.ev(`localStorage.getItem("sb-hosts-v1")`)) === null, "b: signed out: no host here");
    origins[1].session(await h.signIn(A)); await load(b, 1);
    ok(await seen(b, ON, 60000) && (await devices()).length === key0, "b: signed in again: the host is back, and connected, as the same browser", [await now(b), await devices()]);
  }

  // ---- in by the recovery code
  const c = await tab(2);
  await title(c, "Approve this browser"); await has(c, "Open Sagebrush in a browser you already use");
  await press(c, "Use my recovery code"); await title(c, "Use my recovery code"); await type(c, code); await press(c, "Go on");
  const code2 = await keepCode(c);
  await title(c, "Your other browsers"); await has(c, "Keep all");
  // (loaded again before it's said which others stay: asked again, and the hosts are listed then too)
  await load(c, 2);
  await title(c, "Your other browsers"); await has(c, "Keep all"); await press(c, "Keep all");
  await title(c, "Your hosts");
  const listed = await text(c);
  ok(/Your hosts are listed again: my lab\. The list may be a little old/.test(listed) && /doesn't open them/.test(listed), "c: in by the recovery code: the hosts are listed, and it says that the code doesn't open them", listed);
  await press(c, "Go on"); await gone(c);
  await sleep(3000);
  ok((await c.ev(SECTIONS)).includes("On my lab") && !(await c.ev(ON)) && (await devices()).length === 2, "c: listed, and not let in", [await now(c), await devices()]);
  await look(a);
  // (c had asked to be approved first: a stops asking about that by itself)
  await title(a, "Is this browser yours?", 90000);
  const q = await text(a);
  ok(/came in with the recovery code on /.test(q) && /It can't use your hosts: my lab\./.test(q) && /current pair/.test(q) && !(await a.ev(`!!${DLG}.querySelector("button.primary")`)), "a: says that it came, and how it's paired; no button is highlighted", q);
  await press(a, "Leave it so"); await gone(a); await look(a); await sleep(4000);
  ok(!(await c.ev(ON)) && (await devices()).length === 2, "…pressed through: the host doesn't let it in", [await now(c), await devices()]);
  ok(await pair(c, lab.host), "c: in by the host's link", await now(c));

  // ---- nothing in the clear
  const id = await a.ev(`JSON.parse(localStorage.getItem("sb-hosts-v1"))[0].id`), clear = (s) => ["my lab", id, `:${lab.port}`].filter((x) => String(s).includes(x));
  const posts = sent.filter((s) => /"sealed"/.test(s));
  ok(posts.length > 3 && !sent.some((s) => clear(s).length), "no name, id or address of a host is sent to the site in the clear", [posts.length, sent.filter((s) => clear(s).length).map((s) => s.slice(0, 300))]);

  // ---- what the list of hosts says of each and the person's other browsers
  const LIST = `document.querySelector("dialog.sb-hosts-dlg .sb-hosts-list")`;
  const about = async (P) => {
    await P.ev(`(document.querySelectorAll("dialog.sb-hosts-dlg").forEach((d) => d.close()), document.querySelector("#sb-hosts-btn").click(), true)`);
    await P.until(`!!${LIST}?.querySelector(".arts-item")`, 10000);
    return P.ev(`Object.fromEntries([...${LIST}.querySelectorAll(".arts-item")].map((x) => [x.querySelector("b").textContent, x.querySelector(".sb-host-others")?.innerText.trim() ?? ""]))`);
  };
  const says = async (P, name, re, ms = 30000) => { for (let t = 0; ; t += 500) { const x = await about(P); if (re.test(x[name] ?? "")) return true; if (t > ms) { said.push(J(x)); return false; } await sleep(500); } };
  const shut = (P) => P.ev(`(document.querySelectorAll("dialog.sb-hosts-dlg").forEach((d) => d.close()), true)`);
  ok(await seen(b, `!!document.querySelector("#sb-hosts-btn")`, 5000), "b: the way to its hosts is there, though none was paired since the page opened");
  ok(await says(b, "my lab", /^Added in /), "b: its list says where a host was added", await now(b));
  const two = await start("old box", home2, 0, { OLDER: "1" });
  await pair(a, two, 2);
  ok(await says(a, "old box", /^It needs an update before your other browsers can use it\.$/), "a: a host from before this works here as ever, and its line says that it needs an update", await now(a));
  await look(b);
  ok(await seen(b, `${SECTIONS}.includes("On old box")`, 90000), "b: it's listed there");
  await sleep(3000);
  ok((await two.ask("devices")).length === 1 && await b.ev(`document.querySelectorAll("#threads .thost .conn.on").length === 1`), "…and not let in: nothing breaks", [await two.ask("devices"), await now(b)]);
  await stop(two.p); await shut(a); await shut(b);
  {
    // (as if paired while signed out: its record, and that it's this browser's own)
    const rec = (n) => ({ id: "a".repeat(24) + "bcdefghijklmnop"[n >> 4] + "a", name: `m${n}`, key: Buffer.from(Array.from({ length: 32 }, (_, i) => (i ? 7 : n))).toString("base64url"), port: 39000 + n, paired: 1_790_000_000_000 + n });
    const add = (P, l, alone) => P.ev(`(() => { const add = ${J(l)}; localStorage.setItem("sb-hosts-v1", JSON.stringify([...JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]"), ...add])); if (${!!alone}) localStorage.setItem("sb-hosts-alone-v1", JSON.stringify(Object.fromEntries(add.map((r) => [r.id, r.paired])))); return true; })()`);
    const own = { ...rec(0), name: "own" };
    await add(b, [own], true); await load(b, 1);
    ok(await says(b, "own", /^Only in this browser: it was paired while you were signed out\. Keep it in your account$/), "b: one paired while signed out is this browser's own, and that's said", await now(b));
    await look(a); await sleep(2000);
    ok(!(await a.ev(SECTIONS)).includes("On own"), "a: …and not here");
    await b.ev(`(${LIST}.querySelector(".sb-keep").click(), true)`); await sleep(1500); await load(a, 0);
    ok(await seen(a, `${SECTIONS}.includes("On own")`), "…kept in the account by a click: it's here too", await now(a));
    const many = Array.from({ length: 38 }, (_, i) => ({ ...rec(i + 1), id: "b".repeat(23) + "abcdefghijklmnopqrstuvwxyz234567"[i % 32] + "ab"[i >> 5] + "a" }));
    await shut(b); await add(b, many); await load(b, 1);
    const full = `[...${LIST}.querySelectorAll(".sb-host-others")].filter((x) => x.innerText === "Your account keeps 40 hosts. This one stays in this browser only. Forget one to keep it.").length`;
    let n = 0;
    for (let t = 0; t < 60 && n !== 1; t++) { await sleep(500); await about(b); n = await b.ev(full); }
    await load(a, 0);
    ok(n === 1 && await seen(a, `${SECTIONS}.length === 41`), "b: a 41st host stays in this browser only, and that's said; the others have the 40", [n, (await a.ev(SECTIONS)).length]);
  }

  // ---- forgotten in one; text typed in its .tex files and kept only in this browser (tex-kept.ts) goes with it, another host's stays
  const LAB = await lab.host.ask("id"), DRAFTS = `(async () => { const l = []; for (const n of ["sagebrush-tex-kept", "sagebrush-tex-kept-own"]) l.push(...await new Promise((ok) => { const r = indexedDB.open(n); r.onsuccess = () => { const q = r.result.transaction("drafts").objectStore("drafts").getAll(); q.onsuccess = () => { r.result.close(); ok(q.result.map((x) => x.id)); }; }; })); return l.sort().join(); })()`;
  await b.ev(`(async () => { for (const [n, place, id] of ${J([["sagebrush-tex-kept", LAB, "lab1"], ["sagebrush-tex-kept-own", LAB, "lab2"], ["sagebrush-tex-kept", "a".repeat(27), "other"]])}) await new Promise((ok, no) => { const r = indexedDB.open(n, 1); r.onupgradeneeded = () => r.result.createObjectStore("drafts", { keyPath: ["file", "id"] }); r.onerror = no; r.onsuccess = () => { const t = r.result.transaction("drafts", "readwrite"); t.objectStore("drafts").put({ file: JSON.stringify(["machine:" + place, "/a.tex"]), id, at: Date.now(), place: "machine:" + place, text: "typed", was: [], base: null }); t.oncomplete = () => { r.result.close(); ok(); }; }; }); return true; })()`);
  ok((await b.ev(DRAFTS)) === "lab1,lab2,other", "(text typed in .tex files of two hosts, kept in b)", await b.ev(DRAFTS));
  await about(b);
  await b.ev(`([...${LIST}.querySelectorAll(".arts-item")].find((x) => x.querySelector("b").textContent === "my lab").querySelector(".sb-forget").click(), true)`);
  await b.until(`!${SECTIONS}.includes("On my lab")`, 30000);
  for (let t = 0; t < 50 && (await b.ev(DRAFTS)) !== "other"; t++) await sleep(100);
  ok((await b.ev(DRAFTS)) === "other", "forgotten in b: what was typed in its .tex files and kept there is gone, another host's isn't", await b.ev(DRAFTS));
  for (const P of [a, c]) await look(P);
  ok(await seen(a, `!${SECTIONS}.includes("On my lab")`, 90000) && await seen(c, `!${SECTIONS}.includes("On my lab")`, 90000) && (await devices()).length === 0, "forgotten in b: gone in a and c too, and the host lets none of them in", [await now(a), await now(c), await devices()]);
  await load(a, 0); await sleep(3000);
  ok(!(await a.ev(SECTIONS)).includes("On my lab") && !a.errors.length && !b.errors.length && !c.errors.length, "…also after the page is loaded again; no error in the pages", [await now(a), a.errors, b.errors, c.errors]);

  // ---- all others lost: a fourth one in by the recovery code, which removes them
  const d = await tab(3);
  await title(d, "Approve this browser"); await has(d, "Open Sagebrush in a browser you already use");
  await press(d, "Use my recovery code"); await title(d, "Use my recovery code"); await type(d, code2); await press(d, "Go on");
  await keepCode(d);
  await title(d, "Your other browsers"); await has(d, "Keep all"); await press(d, "Remove the ticked ones");
  await has(d, "until one of your browsers reaches");
  const undone = await text(d);
  await press(d, "Go on"); await title(d, "Your hosts"); const last = await text(d); await press(d, "Go on"); await gone(d);
  ok(/aren't connected, and still let it in until one of your browsers reaches them\./.test(undone) && /listed again: .*own/.test(last) && (await d.ev(SECTIONS)).includes("On own") && !d.errors.length, "d: in by the recovery code, the others removed: it says which hosts don't know that yet, and has them all", [undone, last, await now(d), d.errors]);
});
