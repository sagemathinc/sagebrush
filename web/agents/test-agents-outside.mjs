// ci: web-hosts.1 order=69 runner=bun chrome
// The person's agents outside in the page (page/outside.ts, outside/view.ts), in headless Chrome with two hosts, a relay and
// the agent's own program: its link, signed out and in; what the person compares, chooses and allows; a message both ways;
// the list, a project's window and Settings; its name, projects and last day changed; its end, and what's left behind.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-outside.mjs
import { join } from "node:path";
import { spawnTracked } from "../../host/test/kit.mjs";
import { came, tool } from "../../host/test/outside-kit.mjs";
import { wordOf, readAsking } from "../../host/src/outside/link.ts";
import { rig, sleep, until } from "./projects-kit.mjs";

const js = JSON.stringify, DAY = 86_400_000;
await rig("agents-outside", async (K) => {
  const { ok, P, H1, H2, seen, origin } = K;
  const CLI = new URL("../../host/src/cli.ts", import.meta.url).pathname;
  const run = (...args) => { const p = spawnTracked(process.execPath, [CLI, "outside", ...args], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, SAGEBRUSH_SITE: origin, SAGEBRUSH_OUTSIDE_HOME: join(K.home, "agents") } }), r = { out: "", err: "", code: null }; p.stdout.on("data", (d) => { r.out += d; }); p.stderr.on("data", (d) => { r.err += d; }); r.over = new Promise((f) => p.on("close", (c) => { r.code = c; f(r); })); return r; };
  const go = (...args) => run(...args).over, linkIn = (t) => /^http:\S+$/m.exec(t)?.[0], connect = async (name, ...more) => { const link = linkIn((await go("connect", name, "--computer", "work laptop", "--no-wait", ...more)).out); return { link, a: readAsking(new URL(link).hash, origin, Date.now()).asks }; };
  const D = `document.querySelector("dialog.win[open]")`, text = () => P.ev(`${D}?.innerText ?? ""`), has = (re, ms) => seen(`${re}.test(${D}?.innerText ?? "")`, ms), key = (k) => `dialog.win[open] [data-key="${k}"]`;
  /** a real press, as the person's */
  const press = async (sel) => { await P.until(`!!document.querySelector(${js(sel)}) && !document.querySelector(${js(sel)}).disabled`); const at = await K.at(sel); await K.mouse("mousePressed", at); await K.mouse("mouseReleased", at); };
  const type = (sel, v) => P.ev(`(() => { const i = document.querySelector(${js(sel)}); i.value = ${js(v)}; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
  const shut = async () => { await P.ev(`(${D}?.close(), true)`); await seen(`!${D}`); };
  /** the page left for that link, as from a terminal: a load of its own */
  const visit = async (link) => { await P.send("Page.navigate", { url: "about:blank" }); await sleep(200); await P.navigate(link); };
  const docs = K.chat(H1, "Write the docs"), tests = K.chat(H2, "Relay tests");
  await K.pair(H1); await K.pair(H2);
  const S = await K.project("Sagebrush"), T = await K.project("Landing page");
  H1.messages.setAgent(docs, { handle: "docs", tags: [S] }); H2.messages.setAgent(tests, { handle: "tests", tags: [S] });
  await until(() => H1.transport.link?.up && H2.transport.link?.up, 15_000);

  // ---- signed out: no way to sign in has what's after the address's #, whatever that is
  await K.signed(null); await sleep(300);
  await visit(`${K.origin}/agents/?ui=next#aside=NOT-FOR-THE-SITE`);
  await seen(`!!document.querySelector('a[href*="/auth/login"]')`);
  const ways = JSON.parse(await P.ev(`JSON.stringify([...document.querySelectorAll('a[href*="/auth/login"]')].map((a) => a.href))`));
  ok(ways.length > 0 && !ways.some((x) => x.includes("NOT-FOR")), "OU-hash: signed out, no Sign in on the page has the address's fragment", ways);

  // ---- its link, opened signed out: nothing of it goes to the site, and it's there again after the sign-in
  const one = await connect("sagebrush"), code = one.a.code;
  await K.signed(null); await sleep(300);
  K.asks.length = 0;
  await visit(one.link);
  ok(await has("/You're signed out/") && !(await P.ev(`location.href`)).includes("outside") && !(await P.ev(`history.length ? location.hash : ""`)), "OU-out: opened signed out: it says so, and the address bar has nothing of it", await text());
  await K.shot("outside-signed-out");
  const hrefs = await P.ev(`JSON.stringify([...document.querySelectorAll("a[href]")].map((a) => a.href))`);
  await press(key("signin"));
  await P.until(`document.readyState === "complete" && !!${D}`, 20_000);
  ok(K.asks.some((x) => x.includes("/auth/login")) && !K.asks.some((x) => x.includes(code) || x.includes("outside%3D") || x.includes("sig=")) && !hrefs.includes(code), "OU-code: Sign in pressed: no request has the link or its code, nor has a link on the page", K.asks.filter((x) => x.includes("login")));
  ok(await has("/It and the agents of these projects/", 20_000), "OU-kept: signed in, the link is still there", await text());

  // ---- what's compared and chosen
  ok((await text()).includes(wordOf(one.a)) && /^([A-Z2-7]{4}-){2}[A-Z2-7]{4}$/.test(wordOf(one.a)) && /sagebrush on work laptop asks/.test(await text()), "OU-asks: who asks, where from, and the code its program shows", await text());
  ok(await P.ev(`document.querySelector(${js(key("allow"))}).disabled`) && /Choose at least one project/.test(await text()) && /@docs, @tests/.test(await text()), "OU-choose: no project is chosen for them, and each says who is in it");
  await press(key(`p ${S}`));
  await seen(`!document.querySelector(${js(key("allow"))}).disabled`);
  await K.shot("outside-allow"); await K.dark(true); await K.shot("outside-allow-dark"); await K.dark(false);
  await P.ev(`(document.querySelector(${js(key("allow"))}).click(), true)`); await sleep(400);
  ok(!K.keys.size && !!(await P.ev(`!!document.querySelector(${js(key("allow"))})`)), "OU-press: a press made by a script allows nothing");

  // ---- Allow. First in a browser that can't sign: then the site's relay isn't asked for anything
  await P.ev(`(window.__sign = SubtleCrypto.prototype.sign, SubtleCrypto.prototype.sign = () => Promise.reject(new Error("this browser's key can't be used")), true)`); K.asks.length = 0;
  await press(key("allow"));
  ok(await has("/this browser's key can't be used/") && !K.keys.size && !K.asks.some((x) => x.startsWith("POST") && x.includes("/api/relay/")), "OU-sign: a browser that can't sign what lets it in leaves no key at the relay", await text());
  await P.ev(`(SubtleCrypto.prototype.sign = window.__sign, true)`);
  // …then with somebody else signed in in another tab a moment ago, and with its key taken by another account
  K.as("acct-2"); K.asks.length = 0; await press(key("allow"));
  ok(await has("/Another account is signed in here now, so nothing was let in/") && !K.keys.size && K.asks.some((x) => x.startsWith("POST") && x.includes('"account":"acct-1"')) && ![...H1.global.all()].some((k) => k.rec.kind === "outside"), "OU-other: another account signed in since: its key isn't let in for that one, and no record is made", [await text(), K.asks]);
  K.as("acct-1"); K.keys.set(one.a.id, { id: one.a.id, taken: true }); await press(key("allow"));
  ok(await has("/If you didn't do that, somebody else has used the link/"), "OU-taken: let in for another account: it says what that may mean", await text());
  K.keys.clear();
  const waits = run("connect", "sagebrush", "--wait");
  await press(key("allow"));
  ok(await has("/^Connected$/m", 30_000) && /It can write to @docs, @tests, and they to it/.test(await text()), "OU-allow: let in, and connected: whom it can write to", await text());
  await K.shot("outside-connected");
  ok((await waits.over).code === 0 && /you are sagebrush@outside, in Sagebrush/.test(waits.out), "…and its own program says so too", waits);
  ok(await P.ev(`sessionStorage.getItem("sb-outside-asks-v1") === null`), "…the link is gone from the tab");
  await press(key("ok"));
  const sent = await go("send", "docs,tests", "The numbers are in."), got = await until(() => came(H1, docs).length && came(H2, tests).length);
  ok(sent.code === 0 && !!got, "OU-to: it writes to an agent on each host", sent);
  await tool(H1, docs, "send_message", { to: "sagebrush@outside", text: "Thanks, reading them." });
  ok(/Thanks, reading them/.test((await go("inbox", "--wait", "--for", "20s")).out), "OU-from: and they to it");

  // ---- where it's shown
  await K.press(`.trow:has([data-thread="${docs}"]) .thread-more`); await K.item("Name and project…");
  ok(await seen(`/it, @tests and @sagebrush@outside can write to each other, also on big-server/.test(document.querySelector("dialog.project-dlg[open] .pj-says")?.innerText ?? "")`), "OU-named: a chat's window says that its agent can write with it too", await P.ev(`document.querySelector("dialog.project-dlg[open]")?.innerText`));
  await P.ev(`(document.querySelector("dialog.project-dlg[open]")?.close(), true)`);
  await P.ev(`(document.querySelector('${K.sec(S)} .thost-name').click(), true)`);
  ok(await seen(`/sagebrush.*@sagebrush@outside.*on work laptop.*connected/s.test(document.querySelector("dialog.project-page[open] .pp-outs")?.innerText ?? "")`), "OU-project: in its project's window: who, where, and how it is", await P.ev(`document.querySelector("dialog.project-page[open]")?.innerText`));
  await K.shot("outside-project");
  await P.ev(`(document.querySelector("dialog.project-page[open] .pp-outs button").click(), true)`);
  ok(await has("/lite\\s+Connected/") && await has("/big-server\\s+Connected/") && /1 not read yet/.test(await text()), "OU-one: a press shows it: what each host says of it, and what it hasn't read", await text());
  await K.shot("outside-one");
  await go("done", "all");
  ok(await seen(`!/not read yet/.test(${D}.innerText)`), "OU-live: read there, and it changes here by itself", await text());

  // ---- changed
  const D2 = new Date(Date.now() + 2 * DAY), two = (n) => String(n).padStart(2, "0"), soon = `${D2.getFullYear()}-${two(D2.getMonth() + 1)}-${two(D2.getDate())}`;
  await press(key("change")); await type(key("name"), "sage-out"); await press(key(`p ${T}`)); await type(key("until"), soon);
  await K.shot("outside-change");
  await press(key("save"));
  ok(await has("/Sagebrush and Landing page/") && /sage-out/.test(await text()) && !!(await until(() => H1.peers.outside().some((x) => x.name === "sage-out" && x.projects.length === 2 && x.until))), "OU-change: another name, one more project and a last day: the hosts have it", await text());
  ok(await seen(`/sage-out, your agent outside, can write to your agents for 3 more days/.test(document.querySelector("#toast")?.innerText ?? "")`), "OU-ends: a last day that's near is said by itself", await K.said());
  await press(key("back"));
  ok(await has("/It ends in 3 days/"), "…and in the list");
  await K.shot("outside-list");
  await K.open();
  ok(!(await seen(`/more days/.test(document.querySelector("#toast")?.innerText ?? "")`, 2500)), "…once: not again as the page is opened again", await K.said());

  // ---- another of that name: it takes the first one's place
  const other = await connect("sage-out");
  await visit(other.link);
  await press(key(`p ${S}`));
  ok(await has("/You have an agent outside called sage-out already/") && await P.ev(`document.querySelector(${js(key("allow"))}).disabled`), "OU-same: the name of one there is: not without a choice", await text());
  await press(key("instead")); await K.shot("outside-instead"); await press(key("allow"));
  ok(await has("/^Connected$/m", 30_000) && !!(await until(() => { const l = H2.peers.outside(); return l.length === 1 && l[0].id === other.a.id; })) && !!(await until(() => K.keys.size === 1 && K.keys.has(other.a.id))), "OU-place: it takes the place of the first, on the hosts and at the relay", [await text(), [...K.keys]]);
  await press(key("ok"));

  // ---- its end; and what a stopped Allow left at the relay
  K.keys.set("a".repeat(26), { id: "a".repeat(26), label: "old-one", created: 1_780_000_000, last_used: null });
  await K.press("#side-settings"); await seen(`!!document.querySelector("dialog.om-set-dlg[open]")`);
  ok(await seen(`/One agent, connected/.test(document.querySelector("dialog.om-set-dlg")?.innerText ?? "")`), "OU-settings: Settings says how many there are", await P.ev(`document.querySelector("dialog.om-set-dlg")?.innerText`));
  await K.shot("outside-settings");
  const all = () => P.ev(`([...document.querySelectorAll("dialog.om-set-dlg button")].find((b) => b.textContent === "Open…").click(), true)`);
  K.as("acct-2"); K.asks.length = 0; await all(); await until(() => K.asks.some((x) => x.startsWith("GET") && x.includes("/relay/v1/keys"))); await sleep(500);
  ok(await has("/sage-out/") && !/old-one/.test(await text()), "OU-theirs: another account signed in since: what the site has for that one isn't shown", await text());
  K.as("acct-1"); await shut(); await K.press("#side-settings"); await seen(`!!document.querySelector("dialog.om-set-dlg[open]")`); await all();
  ok(await has("/The site still has a key for old-one/"), "OU-left: a key at the relay that nothing lets in is shown", await text());
  await K.shot("outside-left");
  await press(key(`left ${"a".repeat(26)}`));
  ok(await seen(`!/old-one/.test(${D}.innerText)`) && !K.keys.has("a".repeat(26)), "…and removed with a press");
  await press(key(`one ${other.a.key}`)); await press(key("end")); await K.shot("outside-end");
  ok(/Disconnect sage-out\?/.test(await text()) && H1.peers.outside().length === 1, "OU-sure: Disconnect asks first");
  await press(key("sure"));
  ok(await has("/sage-out is disconnected/") && !!(await until(() => !H1.peers.outside().length && !H2.peers.outside().length && !K.keys.size)), "OU-end: ended on both hosts, and its key at the relay is gone", await text());
  ok((await go("inbox", "--wait", "--for", "15s", "--as", "sage-out")).code === 4, "…and its program is told");

  // ---- how one is connected; a bad link; narrow
  await press(key("connect"));
  ok(await has("/outside connect my-agent/"), "OU-how: how to connect one", await text());
  await type(key("called"), "Bad Name!"); ok(await has("/small letters, digits and dashes/"), "…with a name it can have");
  await type(key("called"), "docs-bot"); await K.shot("outside-connect"); await shut();
  await visit(`${one.link}x`); ok(await has("/isn't complete/"), "OU-bad: a link that isn't whole says so", await text());
  await shut();
  const third = await connect("third"); await visit(third.link); await has("/It and the agents of these projects/");
  await K.size(390, 800, true); await K.shot("outside-narrow");
  ok(await P.ev(`${D}.scrollWidth <= ${D}.clientWidth + 1`), "OU-narrow: on a phone nothing in it is wider than it");
  await press(key("cancel")); await K.open();
  ok(!(await P.ev(`!!${D}`)) && !K.keys.size, "OU-no: Cancel: nothing is let in, and the link doesn't come back");
}, { relay: true });
