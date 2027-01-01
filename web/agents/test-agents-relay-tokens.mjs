// ci: web-hosts.1 order=60 runner=bun chrome
// "Add a host" and the person's relay tokens (page/relay-tokens.ts), in headless Chrome with the page's own styles, over
// the token routes as web/cloud/hostrelay/server.ts answers them: only an account the relay admits is offered one, and
// one it doesn't admit, or nobody signed in, is told so in place of a line that would end in a refusal; the
// line to copy asks for the token and never has it; Make a token shows it once, in the same room, and keeps it nowhere;
// the tokens are listed folded, by their host's name once one uses it, and Revoke says what it does before it's done;
// a refusal is said; and a sign-out, or somebody else signing in, leaves nothing of the last person's.
//   CHROME=google-chrome bun web/agents/test-agents-relay-tokens.mjs
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { browser } from "./a14-cases.mjs";

const { ok, done } = check("agents-relay-tokens");
const here = import.meta.dirname, HOSTID = "abcdefghijklmnopqrstuvwxyz";
const build = async (release) => {
  const b = await Bun.build({ entrypoints: [join(here, "../workspace/hostlink/test-hostlink-page-entry.ts")], target: "browser", format: "esm", define: { __SB_RELAYS__: "[]", __SB_HOST_RELEASE__: JSON.stringify(release) } });
  if (!b.success) throw new Error("the test entry didn't build: " + b.logs.join("\n"));
  return b.outputs[0].text();
};
const js = { "/entry.js": await build(["/agent-host"]), "/no-installer.js": await build([]) };
const styles = [...readFileSync(join(here, "index.html"), "utf8").matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/g)].map((m) => m[0]).join("\n");
const page = (entry) => `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">${styles}</head><body><div class="top"><span class="top-actions"></span><span id="acct"></span></div><div id="side-files"><div class="sec-hrow"></div></div><div id="home"><div class="start"></div></div><div id="toast" hidden></div><script type="module" src="${entry}"></script></body></html>`;

// (the site: who is signed in, whom its relay admits, and each account's tokens)
let who = "acct-1", asks401 = false, admits = true, stale = false, byList = false, silent = false, slow = null, refuse = 0, held = null, late = null, paged = 0, n = 0;
const kept = { "acct-1": [], "acct-2": [] }, made = [], posts = [];
// (its relay's own word to whoever it doesn't let in, signed in or not: web/cloud/hostrelay/relay.ts)
const websocket = { message(ws) { ws.close(4403, "not admitted: sign in"); } };
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", websocket, fetch: async (r, s) => {
  const u = new URL(r.url), nostore = { headers: { "cache-control": "no-store" } }, me = who;
  if (u.pathname === "/relay/v1/connect") return s.upgrade(r) ? undefined : new Response("no", { status: 426 });
  if (js[u.pathname]) return new Response(js[u.pathname], { headers: { "content-type": "text/javascript" } });
  // (asks401: a site that answers nobody, so says to nobody that it has a relay)
  if (u.pathname === "/api/share/me" && !me && asks401) return Response.json({ error: "sign in first" }, { status: 401, ...nostore });
  if (u.pathname === "/api/share/me") return Response.json({ account_id: me, name: "Ada", email: "ada@example.com", usage: 0, limits: null, relay: "self" }, nostore);
  if (u.pathname === "/auth/logout") { who = null; return Response.json({ ok: true }); }
  if (u.pathname.startsWith("/api/relay/v1/tokens")) {
    await slow;
    if (silent) return new Response("<h1>busy</h1>", { status: 403, headers: { "content-type": "text/html" } });
    const body = r.method === "POST" ? await r.json() : null;
    if (body) posts.push({ path: u.pathname, body, origin: r.headers.get("origin") });
    if (!me) return Response.json({ error: "not signed in", ...(byList ? { invitation: true } : {}) }, { status: 401 });
    if (!admits) return Response.json({ error: "the relay isn't enabled for this account", ...(byList ? { invitation: true } : {}) }, { status: 403 });
    // (late: the list as it is now, on its way for a while)
    if (!body) { const a = Response.json({ tokens: [...kept[me]].reverse() }, nostore); await late; return a; }
    await held;
    // (a page in the answer's place, whatever its status)
    if (paged) return new Response("<h1>Welcome</h1>", { status: paged, headers: { "content-type": "text/html" } });
    if (refuse) return Response.json({ error: "no" }, { status: refuse });
    if (u.pathname.endsWith("/revoke")) { const t = kept[me].find((x) => x.id === body.id); if (!t || t.revoked) return Response.json({ error: "no such token" }, { status: 404 }); t.revoked = 5; return Response.json({ ok: true }); }
    if (stale) return Response.json({ error: "fresh_auth_required", max_age_ms: 900000, reauth: "/auth/login?reauth=1" }, { status: 401, ...nostore });
    const token = "sbr_" + `made${++n}`.padEnd(43, "x"); made.push(token);
    kept[me].push({ id: `rt${n}`.padEnd(18, "a"), label: body.label, created: 1, last_used: null, last_host: null, revoked: null });
    return Response.json({ id: kept[me].at(-1).id, token }, nostore);
  }
  return new Response(page(u.searchParams.has("bare") ? "/no-installer.js" : "/entry.js"), { headers: { "content-type": "text/html" } });
} });
const site = `http://127.0.0.1:${server.port}`, D = `document.querySelector("dialog.sb-hosts-dlg[open]")`;

const B = await browser();
try {
  const P = await B.tab();
  const seen = async (expr, ms = 8000, T = P) => { try { await T.until(expr, ms); return true; } catch { return false; } };
  const open = async (T = P, q = "") => {
    const l = T.loads;
    await T.send("Page.navigate", { url: `${site}/agents/?ui=classic&n=${Math.random()}${q}` });
    for (const t = Date.now(); T.loads === l && Date.now() - t < 10_000; ) await new Promise((r) => setTimeout(r, 30));
    await T.until(`window.ready === true`, 10_000);
    await T.ev(`(localStorage.setItem("sb-hosts-preview", "1"), window.hooksRun(), document.getElementById("sb-hosts-btn").click(), true)`);
    await seen(`!!${D} && !${D}.querySelector(".sb-hosts-wait")`, 8000, T);
  };
  const text = (sel, T = P) => T.ev(`${D}?.querySelector(${JSON.stringify(sel)})?.textContent ?? null`);
  const press = (label, T = P) => T.ev(`(() => { const b = [...${D}.querySelectorAll("button")].find((b) => b.textContent === ${JSON.stringify(label)}); b?.click(); return !!b; })()`);
  // (SHOTS=FOLDER: pictures of it, to look at)
  const shot = async (name) => { if (process.env.SHOTS) await Bun.write(join(process.env.SHOTS, `relay-tokens-${name}.png`), Buffer.from((await P.send("Page.captureScreenshot", {})).data, "base64")); };
  const height = () => P.ev(`${D}.getBoundingClientRect().height`);

  admits = false;
  await open();
  const no = await text(".sb-hosts-add");
  ok(no === "You're signed in as ada@example.com. This account can't connect a computer through this site." && !(await P.ev(`!!${D}.querySelector(".sb-hosts-cmd, .sb-relay-make, .sb-relay-tokens")`)), "an account the relay doesn't admit: that is said, and there's no line to run", no);
  await shot("closed");
  // (one that lets in whom it has invited: that, and whom to ask)
  const INVITED = "You're signed in as ada@example.com. Connecting a computer through this site is by invitation for now, and this account isn't invited. To be invited, ask the person who told you about Sagebrush.";
  byList = true;
  for (const width of [1280, 393]) {
    await P.send("Emulation.setDeviceMetricsOverride", { width, height: 852, deviceScaleFactor: 1, mobile: width < 500 });
    await open();
    const why = await text(".sb-hosts-add");
    ok(why === INVITED && !(await P.ev(`!!${D}.querySelector(".sb-hosts-cmd, .sb-relay-make, .sb-relay-tokens")`)) && (await P.ev(`${D}.scrollWidth <= ${D}.clientWidth && document.documentElement.scrollWidth <= innerWidth`)), `an account that isn't invited, ${width} px wide: as whom they're signed in, that it's by invitation, and whom to ask`, why);
    await shot(`invitation-${width}`);
  }
  await P.send("Emulation.clearDeviceMetricsOverride", {});
  // (a pairing link through this site's relay, pressed: the relay says only to sign in)
  const MSG = `${D}?.querySelector(".sb-hosts-msg")?.textContent ?? ""`, link = `#pair=${"A".repeat(26)}&host=${HOSTID}&key=${Buffer.from([9, ...Array(31).fill(0)]).toString("base64url")}&relay=${encodeURIComponent(site.replace("http", "ws") + "/relay")}`;
  const pairs = async () => { await P.ev(`(${D}?.querySelector(".sb-close, .sb-no")?.click(), location.hash = ${JSON.stringify(link)}, true)`); await seen(`!!${D}?.querySelector(".sb-yes")`); await P.ev(`(${D}.querySelector(".sb-yes").click(), true)`); await seen(`${D}?.querySelector(".sb-yes")?.textContent === "Try again"`, 10_000); return P.ev(MSG); };
  const refusedPair = await pairs();
  ok(refusedPair === `The computer couldn't be reached: not admitted. ${INVITED}`, "…a pairing link through this site: the same words, and not to sign in", refusedPair);
  await shot("invitation-pair");
  // (the session ends, and another tab of this browser finds that out: nobody is named in either dialog any more)
  {
    const S = await B.tab(), ended = async () => {
      who = null; asks401 = true;
      const l = S.loads; await S.send("Page.navigate", { url: `${site}/agents/?ui=classic&n=${Math.random()}` });
      for (const t = Date.now(); S.loads === l && Date.now() - t < 10_000; ) await new Promise((r) => setTimeout(r, 30));
      await S.until(`window.ready === true && localStorage.getItem("sagebrush-signed-in") === ""`, 10_000);
    };
    await ended();
    await seen(`!/@example|invit/.test(${D}?.textContent ?? "")`, 4000);
    const pair = await P.ev(MSG);
    ok(pair.trim() === "The computer couldn't be reached: not admitted.", "…signed out since: the pairing link's dialog names nobody any more", pair);
    who = "acct-1"; asks401 = false;
    await P.ev(`(${D}?.querySelector(".sb-no")?.click(), true)`);
    await open();
    const before = await text(".sb-hosts-add");
    await ended();
    ok(before === INVITED && await seen(`!/@example|invit/.test(${D}?.textContent ?? "")`, 4000) && await seen(`!!${D}?.querySelector(".sb-hosts-add")?.textContent && !${D}.querySelector(".sb-hosts-wait")`), "…nor does Add a host, which says anew how one is added", { before, now: await text(".sb-hosts-add") });
    // Here the site still offers its own relay to signed-out visitors.
    who = "acct-1"; asks401 = false;
    await open();
    const account = await text(".sb-hosts-add");
    who = null;
    await S.ev("h.forget()");
    const back = await seen(`!!${D}?.querySelector(".sb-hosts-signin button")`, 4000);
    const now = await text(".sb-hosts-add");
    ok(account === INVITED && back && !/@example|this account/.test(now) && now.includes("Connecting a computer through this site is by invitation for now."), "sign-out in another tab removes the account and leaves the invitation notice before Sign in", { account, now });
    who = "acct-1"; asks401 = false;
    await S.send("Page.navigate", { url: "about:blank" });
    await P.send("Page.bringToFront");
  }
  admits = true;
  const other = await pairs();
  ok(/not admitted: sign in/.test(other) && !/invit/.test(other), "…one that is invited and refused all the same: nothing of invitations", other);
  who = null;
  await P.send("Emulation.setDeviceMetricsOverride", { width: 320, height: 568, deviceScaleFactor: 1, mobile: true });
  await open();
  const signedOut = await text(".sb-hosts-add");
  ok(signedOut.includes("Connecting a computer through this site is by invitation for now.") && !signedOut.includes("this account"), "before sign-in, an invitation-only site says so without judging an account", signedOut);
  ok(await P.ev(`(() => { const d = ${D}; return d.querySelector(".sb-hosts-what").getBoundingClientRect().top >= 0 && d.querySelector(".sb-hosts-signin button").getBoundingClientRect().bottom <= innerHeight; })()`), "on a phone the explanation and Sign in are in view when the dialog opens");
  for (const width of [320, 390]) {
    await P.send("Emulation.setDeviceMetricsOverride", { width, height: 568, deviceScaleFactor: 1, mobile: true });
    const gap = await P.ev(`(() => { const d = ${D}; return d.querySelector(".sb-close").getBoundingClientRect().top - d.querySelector(".sb-hosts-signin").getBoundingClientRect().bottom; })()`);
    ok(gap >= 0 && gap < 60, `at ${width} px Close follows Sign in without the installer's blank space`, gap);
  }
  await P.send("Emulation.clearDeviceMetricsOverride", {});
  byList = false;
  await open();
  const out = await text(".sb-hosts-add");
  ok(out === "Sign in to connect a computer. Sign in" && !(await P.ev(`!!${D}.querySelector(".sb-hosts-cmd, .sb-relay-make")`)), "nobody signed in: asked to sign in, and no line", out);
  const what = await text(".sb-hosts-what");
  ok(/install/i.test(what) && /Claude Code or Codex/.test(what) && /your own subscription/.test(what), "before sign-in, what runs where and whose subscription it uses", what);
  await shot("signed-out");
  await press("Sign in");
  ok(await seen(`location.pathname.startsWith("/auth/")`), "…Sign in goes to the site's sign-in", await P.ev(`location.href`));
  who = "acct-1";
  silent = true;
  await open();
  const quiet = await text(".sb-hosts-add");
  ok(/install\.sh/.test(quiet) && /Put your relay token in SB_RELAY_TOKEN there first/.test(quiet) && !/Relay token: |not open|Sign in/.test(quiet), "a site that can't say (an error page): the line, and where a token goes", quiet);
  silent = false;
  await open();
  const line = await text(".sb-hosts-cmd code");
  ok(line.startsWith(`bash -c 'printf "Relay token: "; read -rs SB_RELAY_TOKEN && `) && line.includes(`--relay ${site.replace("http", "ws")}/relay `), "one it admits: the line asks for the token", line);
  ok((await text(".sb-relay-row span")) === "It asks for a relay token:" && (await P.ev(`getComputedStyle(${D}.querySelector(".sb-relay-tokens")).visibility`)) === "hidden", "…with a button to make one, and no list while there is none");
  await shot("asks");
  const h0 = await height();
  await press("Make a token");
  ok(await seen(`!!${D}.querySelector(".sb-relay-row code")`), "Make a token: it's shown");
  await seen(`/\\(1\\)/.test(${D}.querySelector(".sb-relay-tokens summary").textContent)`);
  const h1 = await height();
  ok((await text(".sb-relay-row code")) === made[0] && h1 === h0, "…in the same room: the dialog keeps its height", { h0, h1 });
  ok(posts.length === 1 && posts[0].origin === site && /^[A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d\d [AP]M$/.test(posts[0].body.label), "…named for the person by its time", posts);
  ok((await text(".sb-hosts-cmd code")) === line, "…the line still doesn't have it");
  const copied = await P.ev(`(async () => { let got = null; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t) => { got = t; } } }); const b = ${D}.querySelector(".sb-relay-row .sb-copy"); await b.onclick(); await new Promise((r) => setTimeout(r)); return { got, says: b.textContent }; })()`);
  ok(copied.got === made[0] && copied.says === "Copied", "…and Copy copies it");
  ok(!(await P.ev(`JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state, location.href])`)).includes("sbr_"), "…it's nowhere in the browser's storage or the address");
  ok((await text(".sb-relay-tokens summary")) === "Relay tokens (1)" && !(await P.ev(`${D}.querySelector(".sb-relay-tokens").open`)), "the list says how many, folded");
  await P.ev(`(window.row = ${D}.querySelector(".sb-relay-row"), ${D}.querySelector(".sb-close").click(), true)`);
  ok(await seen(`!document.documentElement.outerHTML.includes("sbr_")`, 3000), "closed: the token is gone from the page");
  ok(await seen(`window.row.childNodes.length === 0`, 3000), "…and from the row it was in, wherever that is still held", await P.ev(`window.row.textContent.slice(0, 40)`));
  await P.ev(`h.forget()`);
  ok(await P.ev(`window.row.childNodes.length === 0`), "…which hears no sign-out any more");
  who = "acct-1";

  // (while the site is asked, slowly: "…" at once, and the dialog as high as it is with the answer, whatever that is)
  for (const [what, set, q] of [["a line and a token", () => {}, ""], ["not open to the account", () => { admits = false; }, ""], ["signed out", () => { who = null; }, ""], ["no installer", () => {}, "&bare"], ["an error page", () => { silent = true; }, ""]]) for (const width of [1280, 360]) {
    set();
    await P.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
    let go; slow = new Promise((r) => { go = r; });
    const at = open(P, q);
    await seen(`!!${D}?.querySelector(".sb-hosts-wait")`);
    const first = await P.ev(`({ h: ${D}.getBoundingClientRect().height, wait: ${D}.querySelector(".sb-hosts-add").innerText.trim() })`);
    go(); slow = null; await at;
    const h = await height(), says = await P.ev(`${D}.querySelector(".sb-hosts-add").innerText.trim()`);
    const compact = what === "signed out" && width === 360;
    ok(first.wait === "…" && says !== "…" && (compact ? h < first.h : h === first.h), `waiting, then ${what}, ${width} px wide: "…" at once, and the dialog ${compact ? "shrinks to Sign in" : "keeps its height"}`, { first, h, says });
    admits = true; who = "acct-1"; silent = false;
  }
  await P.send("Emulation.clearDeviceMetricsOverride", {});

  // (one that a host of this browser's uses, one unused, one revoked)
  kept["acct-1"][0].last_used = 1766600000; kept["acct-1"][0].last_host = HOSTID;
  kept["acct-1"].push({ id: "rt" + "b".repeat(16), label: "<b>Dec 1</b>", created: 2, last_used: null, last_host: null, revoked: null }, { id: "rt" + "c".repeat(16), label: "old", created: 2, last_used: null, last_host: null, revoked: 9 });
  await P.ev(`(localStorage.setItem("sb-hosts-v1", ${JSON.stringify(JSON.stringify([{ id: HOSTID, name: "lab box", key: "CQ" + "A".repeat(41), port: 9, paired: 1 }]))}), localStorage.setItem("sb-hosts-owner", "acct-1"), true)`);
  await open();
  await P.ev(`(${D}.querySelector(".sb-relay-tokens").open = true)`);
  const listed = await P.ev(`[...${D}.querySelectorAll(".sb-relay-one > span:first-child")].map((x) => x.textContent)`);
  ok(JSON.stringify(listed) === JSON.stringify(["<b>Dec 1</b> not used yet: use it or revoke it", `lab box last used ${await P.ev(`new Date(1766600000000).toLocaleDateString("en-US", { month: "short", day: "numeric" })`)}`]), "the list: live tokens only, by their host's name or their own, when each was last used, and what to do with one that never was", listed);
  await shot("list");
  const h2 = await height(), before = posts.length;
  await press("Revoke");
  ok(/Its connections end now\./.test(await text(".sb-relay-one")) && posts.length === before && (await height()) === h2, "Revoke: says that its connections end, and does nothing yet");
  await shot("revoke");
  await press("Keep");
  ok(/not used yet/.test(await text(".sb-relay-one")) && posts.length === before, "Keep: as it was");
  refuse = 503;
  await press("Revoke"); await press("Revoke it");
  ok(await seen(`/That didn't work/.test(${D}.querySelector(".sb-relay-one").textContent)`) && (await text(".sb-relay-tokens summary")) === "Relay tokens (2)", "a revoke the site refused: said, and the token stays listed");
  refuse = 0;
  for (const status of [200, 404]) {
    paged = status;
    await P.ev(`(${D}.querySelector(".sb-relay-one small").textContent = "", true)`);
    await press("Revoke"); await press("Revoke it");
    ok(await seen(`/That didn't work/.test(${D}.querySelector(".sb-relay-one").textContent)`) && (await text(".sb-relay-tokens summary")) === "Relay tokens (2)", `a page in the answer's place (${status}): the token isn't called revoked`);
  }
  paged = 0;
  let send; held = new Promise((r) => { send = r; });
  await press("Revoke"); await press("Revoke it"); await press("Keep");
  ok(await P.ev(`(() => { const b = [...${D}.querySelector(".sb-relay-one").querySelectorAll("button")]; return b.length === 2 && b.every((x) => x.disabled); })()`), "Revoke it, on its way: Keep can't be pressed any more", await text(".sb-relay-one"));
  send(); held = null;
  ok(await seen(`${D}.querySelector(".sb-relay-tokens summary").textContent === "Relay tokens (1)"`) && posts.at(-1).body.id === "rt" + "b".repeat(16), "Revoke it: that token is revoked, and leaves the list", posts.at(-1));
  for (const [status, what] of [[409, /as many tokens/], [401, /signed out/], [503, /didn't work/]]) {
    refuse = status;
    await press("Make a token");
    ok(await seen(`${what}.test(${D}.querySelector(".sb-relay-msg").textContent) && !${D}.querySelector(".sb-relay-row button").disabled`), `a token refused (${status}): said, and the button is there again`, await text(".sb-relay-msg"));
  }
  refuse = 0;
  // (a sign-in of long ago: said as that, never as signed out, with the way to confirm it; nothing is made until the button is pressed again)
  {
    stale = true;
    const had = made.length;
    await press("Make a token");
    const itsLink = `${D}.querySelector(".sb-relay-msg a")`;
    ok(await seen(`!!${itsLink}`) && /^First confirm that it's you/.test(await text(".sb-relay-msg")) && !/signed out/.test(await text(".sb-relay-msg")) && await P.ev(`document.activeElement === ${itsLink} && ${itsLink}.target === "_blank" && new URL(${itsLink}.href).pathname + new URL(${itsLink}.href).search`) === "/auth/login?reauth=1&return=%2Fagents%2F%3Fsigned-in-again", "a sign-in of long ago: the way to confirm it, in a tab of its own", await text(".sb-relay-msg"));
    ok(!(await P.ev(`${D}.querySelector(".sb-relay-row button").disabled`)) && await P.ev(`${D}.scrollWidth <= ${D}.clientWidth`), "...the button is there again, and the words fit");
    await shot("confirm");
    await P.ev(`(${itsLink}.addEventListener("click", (e) => e.preventDefault()), ${itsLink}.click(), true)`);
    stale = false;
    await P.ev(`(dispatchEvent(new StorageEvent("storage", { key: "sagebrush-signed-in-again" })), true)`);
    ok(await seen(`!${itsLink}`) && await P.ev(`document.activeElement === ${D}.querySelector(".sb-relay-row button")`) && made.length === had, "...confirmed: the button is next, and no token was made by itself", await text(".sb-relay-msg"));
  }

  // (the token just made, revoked while it's still shown; and a list that was asked for before that)
  const listedNow = () => P.ev(`[...${D}.querySelectorAll(".sb-relay-one b")].map((x) => x.textContent)`);
  await press("Make a token");
  await seen(`!!${D}.querySelector(".sb-relay-row code") && ${D}.querySelectorAll(".sb-relay-one").length === 2`);
  await press("Revoke"); await press("Revoke it");
  ok(await seen(`!${D}.querySelector(".sb-relay-row code") && [...${D}.querySelectorAll(".sb-relay-row button")].map((b) => b.textContent).join() === "Make a token"`) && !(await P.ev(`document.documentElement.outerHTML.includes("sbr_")`)), "the token just made, revoked: it isn't there to be copied any more, and one can be made");
  let come; late = new Promise((r) => { come = r; });
  await press("Make a token");
  await seen(`!!${D}.querySelector(".sb-relay-row code")`);
  await press("Revoke"); await press("Revoke it");
  await seen(`${D}.querySelector(".sb-relay-tokens summary").textContent === "Relay tokens (0)"`);
  come(); late = null;
  await seen(`${D}.querySelectorAll(".sb-relay-one").length > 0`);
  const after = await listedNow();
  ok(after.length === 1 && after[0] !== "lab box", "a list asked for before a token was revoked: it doesn't bring that one back", after);
  await open();
  await press("Make a token");
  await seen(`${D}.querySelectorAll(".sb-relay-one").length === 2`);
  const names = await listedNow();
  ok(new Set(names).size === 2, "two made one after the other: told apart", names);
  // (one used since the list was read, and another made: the list says so, also in a row that was asking to be revoked)
  await open();
  const row0 = `${D}.querySelector(".sb-relay-one:last-child")`, old = kept["acct-1"].find((t) => !t.revoked);
  const label0 = await P.ev(`${row0}.querySelector("b").textContent`);
  await P.ev(`([...${row0}.querySelectorAll("button")].find((b) => b.textContent === "Revoke").click(), true)`);
  old.last_used = 1766600000; old.last_host = HOSTID;
  await press("Make a token");
  await seen(`${row0}.querySelector("b").textContent === "lab box"`);
  const asking = await P.ev(`${row0}.querySelector("small").textContent`);
  await press("Keep");
  const calm = await P.ev(`${row0}.textContent`);
  ok(label0 !== "lab box" && asking === "Its connections end now." && /^lab box last used [A-Z][a-z]{2} \d+ReplaceRevoke$/.test(calm), "a token used while the dialog is open: its row says so as the list is read again, and Keep leaves it so", { label0, asking, calm });

  // (one made before a token was one computer's says so; Replace makes a new one, and the old one works on)
  old.one_host = null;
  await open();
  await P.ev(`(${D}.querySelector(".sb-relay-tokens").open = true)`);
  const which = await P.ev(`[...${D}.querySelectorAll(".sb-relay-one")].map((x) => [x.querySelector("b").textContent, /works on any computer that has it/.test(x.textContent)])`), n0 = made.length;
  ok(which.filter((x) => x[1]).map((x) => x[0]).join() === "lab box" && which.length > 1, "a token from before: its row says that it works on any computer that has it, and no other does", which);
  const can = await P.ev(`[...${D}.querySelectorAll(".sb-relay-one")].map((x) => [...x.querySelectorAll("button")].filter((b) => b.offsetWidth).map((b) => b.textContent).join())`);
  ok(can.at(-1) === "Replace,Revoke" && can.slice(0, -1).every((x) => x === "Revoke"), "Replace is offered for one that is used, and Revoke for each", can);
  await shot("from-before");
  await P.ev(`([...${row0}.querySelectorAll("button")].find((b) => b.textContent === "Replace").click(), true)`);
  await seen(`!!${D}.querySelector(".sb-relay-row code")`);
  ok(made.length === n0 + 1 && (await text(".sb-relay-row code")) === made.at(-1) && (await text(".sb-relay-msg")) === "Use it in place of the token “lab box”. That one works until you revoke it below." && old.revoked === null, "Replace: a new token, and what to do with the old one, which isn't revoked", await text(".sb-relay-msg"));
  await shot("replace");
  ok(await seen(`${D}.querySelectorAll(".sb-relay-one").length === ${which.length + 1}`), "…and both are in the list");

  // (the new one used by the same host, its last use not written)
  const fresh = kept["acct-1"].at(-1);
  Object.assign(fresh, { one_host: 1, bound_host: HOSTID, last_used: null });
  await open();
  const both = await P.ev(`[...${D}.querySelectorAll(".sb-relay-one")].filter((x) => x.querySelector("b").textContent.startsWith("lab box")).map((x) => [x.querySelector("b").textContent, x.querySelector("small").textContent, [...x.querySelectorAll("button")].filter((b) => !b.hidden).map((b) => b.textContent).join()])`);
  ok(both.length === 2 && both[0][0] === `lab box (${fresh.label})` && both[1][0] === `lab box (${old.label})` && both[0][1] === "used" && both[0][2] === "Replace,Revoke", "two tokens of one host: each says which it is, and one with a host can be replaced though its last use isn't known", both);

  // (a site that offers no installer: a host that's there already needs a token as well)
  const N = await B.tab();
  await open(N, "&bare");
  ok(/Computers can't be added/.test(await text(".sb-hosts-add", N)) && /SB_RELAY_TOKEN/.test(await text(".sb-relay-row", N)), "a site with no installer: a token can be made for a host that's there", await text(".sb-hosts-add", N));
  admits = false;
  await open(N, "&bare");
  ok(/Computers can't be added.*This account can't connect a computer/.test(await text(".sb-hosts-add", N)), "…not open to the account: that is said there too", await text(".sb-hosts-add", N));
  admits = true; who = null;
  await open(N, "&bare");
  ok(/Computers can't be added.*Sign in to make a relay token/.test(await text(".sb-hosts-add", N)) && (await N.ev(`!!${D}.querySelector(".sb-hosts-signin button")`)), "…nobody signed in: asked to sign in", await text(".sb-hosts-add", N));
  who = "acct-1";
  await N.ev(`(${D}.querySelector(".sb-close").click(), true)`);

  // (a sign-out while a token is on its way: it isn't shown; and one that is shown goes)
  await open();
  let go; held = new Promise((r) => { go = r; });
  const count = made.length;
  await press("Make a token");
  await P.ev(`h.forget()`);
  go(); held = null;
  for (const t = Date.now(); made.length === count && Date.now() - t < 5000; ) await new Promise((r) => setTimeout(r, 20));
  await new Promise((r) => setTimeout(r, 300));
  ok(made.length === count + 1 && !(await P.ev(`document.documentElement.outerHTML.includes("sbr_")`)) && !(await P.ev(`!!${D}?.querySelector(".sb-relay-one, .sb-relay-row button")`)), "signed out while one was made: it isn't shown, and nothing of theirs is left");
  who = "acct-1";
  await open();
  await press("Make a token");
  await seen(`!!${D}.querySelector(".sb-relay-row code")`);
  await P.ev(`h.forget()`);
  ok(!(await P.ev(`document.documentElement.outerHTML.includes("sbr_")`)), "signed out with one on the screen: it goes");
  ok(await seen(`${D}.querySelector(".sb-hosts-add").textContent === "Sign in to connect a computer. Sign in"`), "…and so does the line that asks for one: the dialog asks to sign in", await text(".sb-hosts-add"));
  // (somebody else signed in, which the page learns as the dialog is open: their tokens, not the last person's)
  await open();
  await press("Make a token");
  await seen(`!!${D}.querySelector(".sb-relay-row code")`);
  who = "acct-2"; kept["acct-2"].push({ id: "rt" + "d".repeat(16), label: "theirs", created: 1, last_used: null, last_host: null, revoked: null });
  // (as another tab says it, sign-out.ts)
  await P.ev(`(new BroadcastChannel("sagebrush-hosts-forget").postMessage("other 1 "), true)`);
  ok(await seen(`[...${D}.querySelectorAll(".sb-relay-one b")].map((x) => x.textContent).join() === "theirs"`) && !(await P.ev(`document.documentElement.outerHTML.includes("sbr_")`)) && (await P.ev(`!!${D}.querySelector(".sb-relay-row button")`)), "somebody else signed in: their tokens, and no token of the last person's", await text(".sb-hosts-add"));

  // (…and with the last person's token still on its way: it comes to nobody)
  who = "acct-1";
  await open();
  let come2; held = new Promise((r) => { come2 = r; });
  const had = made.length;
  await press("Make a token");
  await P.ev(`(window.was = ${D}.querySelector(".sb-relay-row"), true)`);
  for (const t = Date.now(); posts.at(-1).path.endsWith("/revoke") && Date.now() - t < 5000; ) await new Promise((r) => setTimeout(r, 20));
  who = "acct-2";
  await P.ev(`(new BroadcastChannel("sagebrush-hosts-forget").postMessage("other 2 "), true)`);
  await seen(`[...${D}.querySelectorAll(".sb-relay-one b")].map((x) => x.textContent).join() === "theirs"`);
  come2(); held = null;
  for (const t = Date.now(); made.length === had && Date.now() - t < 5000; ) await new Promise((r) => setTimeout(r, 20));
  await new Promise((r) => setTimeout(r, 300));
  ok(made.length === had + 1 && !(await P.ev(`(document.documentElement.outerHTML + window.was.outerHTML).includes("sbr_")`)) && (await seen(`!!${D}.querySelector(".sb-relay-row button")`)), "somebody else signed in while one was made: it's shown nowhere", await text(".sb-hosts-add"));

  // (the same where what this tab had open goes as at a sign-out, for it was somebody else's till now: the site's answer says so
  //  to this tab, with the hosts kept as the next one's by another tab already; and another tab says who it is)
  const theirs = `!!${D}.querySelector(".sb-relay-row button") && ![...${D}.querySelectorAll(".sb-relay-one b")].some((x) => x.textContent === "theirs")`;
  who = "acct-1";
  await P.ev(`(window.whys = [], addEventListener("sb-hosts-forgotten", (e) => window.whys.push(e.detail)), true)`);
  await P.ev(`h.seen("acct-2", true).then(() => { localStorage.setItem("sb-hosts-owner", "acct-1"); window.whys = []; return h.seen("acct-1", true); })`);
  const why1 = await P.ev(`window.whys.join()`);
  ok(why1 === "taken over" && await seen(theirs), "…or learnt from the site by this tab: their own tokens, not asked to sign in", [why1, await text(".sb-hosts-add")]);
  await P.ev(`h.seen("acct-2", true).then(() => { window.whys = []; new BroadcastChannel("sagebrush-hosts-forget").postMessage("other 3 acct-1"); return true; })`);
  ok(await seen(`window.whys[0] === "taken over"`) && await seen(theirs), "…or said by another tab: the same", [await P.ev(`window.whys`), await text(".sb-hosts-add")]);

  // (signed out in the end, and then somebody signs in, in another tab or as this one learns it: the open dialog says what it
  //  would say opened now)
  const Q = await B.tab(), KEY = "sagebrush-signed-in", asks = `${D}.querySelector(".sb-hosts-add").textContent === "Sign in to connect a computer. Sign in"`;
  await Q.send("Page.navigate", { url: `${site}/agents/?ui=classic&other` });
  await Q.until(`window.ready === true`, 10_000);
  const local = `!!${D}.querySelector(".sb-hosts-reach") && !${D}.querySelector(".sb-relay-row button")`, all = [];
  for (const how of ["signed out with it open", "opened signed out"]) for (const told of [true, false]) all.push(["acct-2", how, told, "in another tab", Q, `localStorage.setItem("${KEY}", "h2")`], ["acct-1", how, told, "as this tab learns it", P, `(localStorage.setItem("${KEY}", "h1"), dispatchEvent(new Event("sagebrush:signed-in")))`]);
  for (const [as, how, told, name, T, say] of all) {
    asks401 = !told;
    await Q.ev(`(localStorage.setItem("${KEY}", ""), true)`);
    if (how === "opened signed out") { who = null; await open(); } else { who = as; await open(); await P.ev(`h.forget()`); who = null; }
    // (a relay the page knows of only from the account's answer: with nobody there, the line for this computer's own)
    const before = await seen(told || how !== "opened signed out" ? `${asks} || ${local}` : local);
    await Q.ev(`(localStorage.removeItem("${KEY}"), true)`);
    await new Promise((r) => setTimeout(r, 200));
    const still = !(await P.ev(`!!${D}.querySelector(".sb-relay-row button")`));
    who = as;
    await T.ev(`(${say}, true)`);
    ok(before && still && await seen(`!!${D}.querySelector(".sb-relay-row button") && /--relay/.test(${D}.querySelector(".sb-hosts-add").textContent) && ${as === "acct-2" ? "" : "!"}[...${D}.querySelectorAll(".sb-relay-one b")].some((x) => x.textContent === "theirs")`), `${how}${told ? "" : ", at a site that says nothing of its relay to nobody"}, then somebody signs in ${name}: the open dialog has the line and their own tokens`, [before, still, await text(".sb-hosts-add")]);
  }
  asks401 = false;
  // (…while a token of theirs is on the screen: it stays)
  await press("Make a token");
  await seen(`!!${D}.querySelector(".sb-relay-row code")`);
  const shown = await text(".sb-relay-row code");
  await P.ev(`(dispatchEvent(new Event("sagebrush:signed-in")), true)`);
  await new Promise((r) => setTimeout(r, 300));
  ok(!!shown && (await text(".sb-relay-row code")) === shown, "…and a token of theirs on the screen stays there when the page reads the same account again", [shown, await text(".sb-relay-row code")]);

  // (a phone: one row, no wider than the dialog)
  await open();
  await P.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 740, deviceScaleFactor: 2, mobile: true });
  await press("Make a token");
  await seen(`!!${D}.querySelector(".sb-relay-row code")`);
  const phone = await P.ev(`(() => { const d = ${D}, r = d.querySelector(".sb-relay-row").getBoundingClientRect(), b = d.querySelector(".sb-relay-row .sb-copy").getBoundingClientRect(); return { fits: d.scrollWidth <= d.clientWidth && b.right <= d.getBoundingClientRect().right, h: r.height }; })()`);
  ok(phone.fits && phone.h === 36, "on a phone: the token and Copy fit the row", phone);
  await shot("phone");
  ok(P.errors.length === 0 && N.errors.length === 0, "no exceptions on the page", [P.errors, N.errors]);
} finally { await B.close(); server.stop(true); }
done();
