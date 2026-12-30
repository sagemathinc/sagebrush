// ci: web-hosts.1 order=61 runner=bun chrome
// Projects in the chat list (page/projects.ts, page/sidebar.ts; host/docs/global.md, Projects), in headless Chrome with two
// assembled hosts: a chat put in a new project with a name for its agent, one of the other host's beside it, what the
// window says of who may write to whom, a closed project's counts, a new chat inside one, renaming, dragging, this
// browser's own chats, removing one, the page loaded again, and a sign-out.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-projects.mjs
//   SHOTS=<a folder that is there>: pictures of the list and the window, wide and narrow
import { spawn } from "node:child_process";
import { chmodSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { projectsOf } from "../../host/src/global/projects.ts";
import { check, tempHome, until } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url)), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
const { ok, done } = check("agents-projects");
let dist, who = "acct-1";
const port = await startServe(() => (dist = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const site = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch: async (r) => {
  const u = new URL(r.url);
  if (u.pathname === "/api/share/me") return who ? Response.json({ account_id: who, name: "Ada", email: "ada@example.com", usage: 0, limits: null }) : new Response("{}", { status: 401 });
  if (u.pathname === "/auth/logout") { who = ""; return Response.json({ ok: true }); }
  const a = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), headers = new Headers(a.headers);
  for (const h of ["content-encoding", "content-length", "transfer-encoding"]) headers.delete(h);
  return new Response(a.body, { status: a.status, headers });
} });
const origin = `http://127.0.0.1:${site.port}`, home = tempHome("sb-agents-projects-");
chmodSync(join(STUBS, "claude"), 0o755);
process.env.STUB_LOG = join(home, "stub.log");
const mk = (name) => startHost({ dir: join(home, name), name, home, work: join(home, `${name}-w`), port: 0, origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: null }, log: () => {} });
const H1 = mk("lite"), H2 = mk("big-server"), names = (H) => [...projectsOf(H.global.all()).values()];
const chat = (H, title) => H.chats.create("claude", title).id;
const relay = chat(H1, "Relay tests"), docs = chat(H2, "Docs"), loose = chat(H1, "Try something"), other = chat(H2, "Upgrade the kernels");

const B = await browser();
try {
  const P = await B.tab(), seen = async (expr, ms = 10_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
  B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: true }); });
  const shot = async (name) => { if (process.env.SHOTS) await sleep(200), writeFileSync(join(process.env.SHOTS, `${name}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const pair = async (H) => {
    const q = new URLSearchParams(String(H.transport.pairing().query)); q.delete("relay");
    await P.navigate(`${origin}/agents/?speed=20&n=${Math.random()}#${q}`);
    await P.until(`!!document.querySelector("dialog[open] .sb-yes")`);
    await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
    await P.until(`!!document.querySelector('#threads .thost[data-key="host:${H.transport.keys.id}"] .conn.on')`, 20_000);
  };
  const h1 = `host:${H1.transport.keys.id}`, h2 = `host:${H2.transport.keys.id}`, D = `document.querySelector("dialog.project-dlg[open]")`;
  /** The list: each section's name, closed or not, and its chats. */
  const LIST = `(() => { const out = []; for (const e of document.querySelectorAll("#threads > *")) { if (e.matches(".thost")) out.push([e.querySelector(".thost-name").textContent + (e.querySelector(".tcaret").textContent === "▸" ? " (closed)" : "")]); else if (e.matches(".trow")) (out.at(-1) ?? (out.push(["-"]), out.at(-1))).push(e.querySelector(".tname").textContent + (e.querySelector(".tplace") ? " @" + e.querySelector(".tplace").textContent : "")); } return out; })()`;
  const list = () => P.ev(LIST), is = async (want, ms) => seen(`JSON.stringify(${LIST}) === ${JSON.stringify(JSON.stringify(want))}`, ms);
  /** how many turns of a chat on the first host have ended */
  const answered = (id) => (id && !H1.chats.isRunning(id) ? H1.chats.get(id).after(0, 1000).filter((e) => e.params.event?.type === "turn_finished").length : 0);
  const press = (sel) => P.ev(`(document.querySelector(${JSON.stringify(sel)}).click(), true)`), row = (id) => `#threads .thread[data-thread="${id}"]`;
  const item = async (label) => { await P.until(`[...document.querySelectorAll(".tmenu button, .new-menu button")].some((b) => b.textContent.startsWith(${JSON.stringify(label)}))`); await P.ev(`([...document.querySelectorAll(".tmenu button, .new-menu button")].find((b) => b.textContent.startsWith(${JSON.stringify(label)})).click(), true)`); };
  const windowOf = async (id) => { await P.ev(`(document.querySelector('${row(id)}').parentElement.querySelector(".thread-more").click(), true)`); await item([H1, H2].some((h) => h.chats.list().some((c) => c.id === id)) ? "Name and project…" : "Project…"); await P.until(`!!${D}`); };
  /** Fill the open window: selects and inputs by their row's label. */
  const fill = (label, value) => P.ev(`(() => { const r = [...${D}.querySelectorAll(".hcs-row")].find((x) => x.firstChild.textContent === ${JSON.stringify(label)}), x = r.lastElementChild, v = ${JSON.stringify(value)}; if (x.tagName === "SELECT") { x.value = [...x.options].find((o) => o.textContent === v).value; x.dispatchEvent(new Event("change")); } else { x.value = v; x.dispatchEvent(new Event("input")); } return true; })()`);
  const has = (label) => P.ev(`[...${D}.querySelectorAll(".hcs-row")].find((x) => x.firstChild.textContent === ${JSON.stringify(label)})?.lastElementChild.value`), says = () => P.ev(`${D}.querySelector(".pj-says").textContent`), no = () => P.ev(`${D}.querySelector(".pj-no").textContent`);
  const go = (label = "Save") => P.ev(`([...${D}.querySelectorAll(".row button")].find((b) => b.textContent === ${JSON.stringify(label)}).click(), true)`), shut = () => seen(`!${D}`);
  const sec = (id) => `#threads .thost[data-key="project:${id}"]`;

  await P.navigate(`${origin}/agents/?speed=20&setup=1`);
  await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await pair(H1); await pair(H2);
  await P.until(`document.querySelectorAll("#threads .trow").length >= 5 && document.querySelectorAll("#threads .conn.on").length === 2`, 20_000);
  // (this browser's own chat has a name: one with nothing in it is listed only while it's shown)
  await press('#threads .thost[data-key="browser"] .tnew-host');
  await P.until(`!!document.querySelector('#threads .thost[data-key="browser"] ~ .trow .thread-more')`);
  await P.ev(`(document.querySelector('#threads .thost[data-key="browser"] ~ .trow .thread-more').click(), true)`);
  await item("Rename"); await P.until(`!!document.querySelector("#threads input")`);
  await P.ev(`(() => { const i = document.querySelector("#threads input"); i.value = "My notes"; i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); return true; })()`);
  await seen(`JSON.stringify(${LIST}).includes("My notes")`);
  const first = await list();
  ok(first.length === 3 && first[0][0] === "On big-server" && first[1][0] === "On lite" && first[1].includes("Relay tests") && first[2][0] === "In this browser", "PJ-none: no project: the list as it was", first);

  // ---- a chat put in a new project
  await windowOf(relay);
  ok((await has("Project")) === "" && (await has("Name for messages")) === "relay-tests" && (await says()) === "In no project: no other agent can write to it, nor it to them.", "PJ-window: a chat in no project: its name, and what being in none means");
  await fill("Project", "New project…"); await fill("New project", "Sagebrush");
  ok((await has("Name for messages")) === "relay-tests" && (await says()) === "In project Sagebrush: no other agent is there yet.", "PJ-says: what it may do there then, in one line", [await has("Name for messages"), await says()]);
  ok(await P.ev(`${D}.querySelector("h3").textContent === "Name and project Relay tests on lite" && ${D}.querySelector("h3").title === "Relay tests on lite"`), "PJ-whose: the window says whose it is", await P.ev(`${D}.querySelector("h3").textContent`));
  await fill("Name for messages", "tests"); await go();
  ok(await shut() && await is([["Sagebrush", "Relay tests @lite"], first[0], first[1].filter((x) => x !== "Relay tests"), first[2]]), "PJ-made: the project above the others, the chat in it, everything else where it was", await list());
  const SB = names(H1)[0]?.id ?? (await until(() => names(H1)[0]), names(H1)[0]?.id);
  ok(await until(() => names(H2)[0]?.name === "Sagebrush") && H1.messages.handleOf(relay) === "tests" && H1.messages.tagsOf(relay).join() === SB && [...H1.global.of(SB)].every((k) => k.person), "PJ-record: its name is one record the browser signed, on both hosts; the chat has its id", [names(H2), H1.messages.directory()]);

  // ---- the other host's chat beside it
  await windowOf(docs); await fill("Project", "Sagebrush");
  const apart = "In project Sagebrush, with @tests. big-server doesn't work with lite now, so it and the agents there can't write to each other yet.", line = (t) => seen(`${D}?.querySelector(".pj-says").textContent === ${JSON.stringify(t)}`);
  ok(await line(apart), "PJ-both-hosts: who is there, and that the two computers don't work together", await says());
  await shot("window");
  await fill("Name for messages", "docs"); await go();
  ok(await shut() && (await list())[0].slice(1).sort().join() === "Docs @big-server,Relay tests @lite", "PJ-spans: one project over two hosts, each chat with its host's name", await list());
  await windowOf(loose); await fill("Project", "Sagebrush"); await fill("Name for messages", "tests"); await go();
  ok(await seen(`/@tests already there/.test(${D}?.querySelector(".pj-no").textContent)`) && !H1.messages.tagsOf(loose).length, "PJ-same-name: a name another agent there has: refused, in the window", await no());
  await go("Cancel"); await shut();

  // ---- a second one, of the same name, and of another
  await windowOf(other); await fill("Project", "New project…"); await fill("New project", " sagebrush "); await go();
  ok(await seen(`/There is a project called sagebrush already/.test(${D}?.querySelector(".pj-no").textContent)`), "PJ-same-project: two projects of one name: refused", await no());
  await fill("New project", "CoCalc"); await fill("Name for messages", "tests"); await go();
  ok(await shut() && await is([["CoCalc", "Upgrade the kernels @big-server"], (await list())[1], ...(await list()).slice(2)]) && H2.messages.handleOf(other) === "tests", "PJ-two: a second project, with a tests of its own", await list());
  const CC = H2.messages.tagsOf(other)[0];
  await windowOf(docs);
  ok(await P.ev(`${D}.querySelector("details") && !${D}.querySelector("details").hidden && ${D}.querySelector(".pj-others").textContent === "CoCalc"`), "PJ-others: with two there, whom else it may write to can be ticked");
  await P.ev(`(${D}.querySelector(".pj-others input").click(), true)`);
  ok(await line(`${apart} Also with those in CoCalc.`), "…and the line says all of them", await says());
  await go(); await shut();
  ok(await until(() => H2.messages.tagsOf(docs).join() === `${SB},${CC}`) && (await list()).filter((s) => s.some((x) => x.startsWith("Docs"))).length === 1, "PJ-home: it's listed once, in its own project", await list());

  // (two computers that work together, as the one says)
  {
    const call = VerbTable.prototype.call;
    VerbTable.prototype.call = async function (name, ...a) { return name === "peer.list" ? { result: { on: true, relay: true, hosts: [{ id: H1.transport.keys.id }] } } : call.call(this, name, ...a); };
    await windowOf(docs);
    ok(await line("In project Sagebrush: it and @tests can write to each other, also on lite. Also with those in CoCalc."), "PJ-together: …on two that do: with whom, and on which other computer", await says());
    VerbTable.prototype.call = call; await go("Cancel"); await shut();
  }

  // ---- the header
  await press(row(docs));
  ok(await seen(`document.querySelector("#in-project")?.textContent === "Sagebrush · @docs" && !document.querySelector("#in-project").hidden`), "PJ-header: the chat's header says both, and opens the window", await P.ev(`document.querySelector("#in-project")?.textContent`));
  await press("#in-project"); ok(await seen(`!!${D}`), "…"); await go("Cancel"); await shut();
  if (process.env.SHOTS) await P.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 1250, deviceScaleFactor: 1, mobile: false });
  await shot("wide");

  // ---- how many there are, and how many work now: open and closed the same, and nothing of it where none works
  const counts = () => P.ev(`[".truns", ".tcount"].map((x) => document.querySelector('${sec(SB)} ' + x)?.textContent ?? "")`), dotSize = () => P.ev(`(getComputedStyle(document.querySelector('${sec(SB)} .truns > span'), "::before").width)`);
  ok((await counts()).join() === ",2", "PJ-count: an open project says how many agents it has", await counts());
  H1.chats.send(relay, { id: "count-1", text: "slower tests" });
  ok(await until(async () => (await counts()).join() === "1 of,2") && (await dotSize()) === "7px", "PJ-running: …and how many of them work now, beside a dot", await counts());
  await press(`${sec(SB)} .tcaret`);
  ok(await until(async () => (await counts()).join() === "1 of,2"), "…closed too", await counts());
  await shot("running-closed"); await press(`${sec(SB)} .tcaret`); await shot("running-open");
  ok(await until(async () => (await counts()).join() === ",2", 15_000), "…and no longer, once it ended", await counts());

  // ---- closed: what waits inside
  await H1.tools.call(relay, "ask_person", { question: "Which port may it use?" });
  await P.until(`!!document.querySelector('${row(relay)} .twait')`);
  await press(`${sec(SB)} .tcaret`);
  ok(await seen(`document.querySelector('${sec(SB)} .tasks')?.textContent === "?" && document.querySelector('${sec(SB)} .tcount')?.textContent === "2"`) && !(await P.ev(`!!document.querySelector('${row(relay)}')`)), "PJ-closed: closed, its heading says that a chat waits for the person, and how many there are", await P.ev(`document.querySelector('${sec(SB)}').textContent`));
  await shot("closed"); await P.send("Emulation.clearDeviceMetricsOverride");

  // ---- loaded again
  const before = await list(); await sleep(800);
  await P.navigate(`${origin}/agents/?speed=20&n=again`);
  await P.until(`document.querySelectorAll("#threads .thost-name").length >= 5`, 20_000);
  ok(await is(before, 15_000), "PJ-again: loaded again: the same list, the closed one closed", [before, await list()]);
  ok(await P.ev(`JSON.parse(localStorage.getItem("sb-projects-v1")).map((p) => p.name).join()`) === "CoCalc,Sagebrush", "…with the names it kept for the start");
  ok(await seen(`(localStorage.getItem("sb-first-paint-v1") ?? "").includes("project:${SB}")`, 8000), "PJ-first-paint: the record of the page's look has the projects' places");
  await press(`${sec(SB)} .tcaret`);

  // ---- a new chat inside
  await press(`${sec(SB)} .tnew-host`); await P.until(`!!document.querySelector("dialog.new-where[open]")`);
  ok(await P.ev(`document.querySelector("dialog.new-where h3").textContent === "New chat in Sagebrush" && !document.querySelector("dialog.new-where").textContent.includes("New project")`), "PJ-new-where: + on a project asks where it runs");
  await item("On lite");
  ok(await seen(`JSON.stringify(${LIST}).includes("New chat @lite")`) && (await list()).find((s) => s[0] === "Sagebrush")?.includes("New chat @lite"), "PJ-new: it's in the project at once", await list());
  await P.ev(`(document.querySelector("#editor [contenteditable], #editor .ProseMirror, #editor").focus(), true)`); await P.send("Input.insertText", { text: "Fix the login page" }); await P.ev(`(document.querySelector("#send").click(), true)`);
  ok(await until(() => H1.chats.list().some((c) => c.title === "Fix the login page" && H1.messages.tagsOf(c.id).join() === SB), 15_000), "PJ-new-sent: …and once it's sent, on its host too", H1.messages.directory());
  const made = H1.chats.list().find((c) => c.title === "Fix the login page")?.id;
  ok(await seen(`JSON.stringify(${LIST}).includes("Fix the login page @lite")`), "(listed there still)", await list());

  // ---- dragged
  {
    const at = (sel) => P.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return { x: Math.round(r.left + 40), y: Math.round(r.top + r.height / 2) }; })()`), mouse = (type, p) => P.send("Input.dispatchMouseEvent", { type, ...p, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
    await sleep(1500); // (the list as it is once the new chat has its title)
    const from = await at(row(loose)); await mouse("mousePressed", from); await mouse("mouseMoved", { x: from.x + 9, y: from.y + 9 });
    const to = await at(sec(CC)); await mouse("mouseMoved", to); await mouse("mouseReleased", to);
  }
  ok(await until(() => H1.messages.tagsOf(loose).join() === CC) && (await shut()), "PJ-drag: a chat dragged onto a project: it's in it, with no window (test-agents-project-drag.mjs has the rest)", H1.messages.directory());
  await seen(`(${LIST}.find((s) => s[0] === "CoCalc") ?? []).includes("Try something @lite")`); await windowOf(loose);
  ok((await has("Name for messages")) === "try-something" && H1.messages.handleOf(loose) === "try-something", "…under a name from its title", H1.messages.directory()); await go("Cancel"); await shut();

  // ---- renamed
  await press(`${sec(CC)} .thread-more`);
  ok(await P.ev(`[...document.querySelectorAll(".tmenu button")].map((b) => b.textContent).join()`) === "About…,Rename,Sort by latest activity", "PJ-menu: one with chats can be renamed, not removed");
  await item("Rename"); await P.until(`!!${D}`); await fill("Name", "CoCalc server"); await go("Rename"); await shut();
  ok(await seen(`document.querySelector('${sec(CC)} .thost-name')?.textContent === "CoCalc server"`) && await until(() => names(H1).some((p) => p.name === "CoCalc server") && names(H2).some((p) => p.name === "CoCalc server")) && H1.global.of(CC).length === 2 && H2.messages.tagsOf(other).join() === CC, "PJ-rename: one record more, and every chat is where it was", names(H1));

  // ---- this browser's own
  const own = await P.ev(`document.querySelector('#threads .thost[data-key="browser"]') && [...document.querySelectorAll("#threads .thread")].at(-1).dataset.thread`), calls = H1.messages.directory().length;
  await windowOf(own); await fill("Project", "Sagebrush");
  ok((await has("Name for messages")) === undefined && /only listed there: it has no name for messages, and gets none/.test(await says()), "PJ-own: a chat of this browser's own: only listed, and the window says so", await says());
  await go(); await shut();
  ok(await seen(`JSON.stringify(${LIST}).includes("@this browser")`) && H1.messages.directory().length === calls, "…it's in the list there, and no host is told", await list());
  await sleep(600); await P.navigate(`${origin}/agents/?speed=20&n=own`);
  ok(await seen(`JSON.stringify(${LIST}).includes("@this browser")`, 15_000), "…also once the page is loaded again", await list());

  // ---- a host's word names nothing
  H1.messages.setAgent(made, { tags: ["pj-" + "z".repeat(16)] });
  ok(await seen(`JSON.stringify(${LIST}.find((s) => s[0] === "On lite")).includes("Fix the login page")`), "PJ-unknown: a chat its host says is in a project not known here: on its host, as any other", await list());
  // (the windows say the name too)
  await press("#side-memory");
  const news = `document.querySelector('button[data-key="new"]')`;
  await P.until(`!!${news}`); await P.ev(`(${news}.click(), true)`);
  const pick = `document.querySelector('select[data-key="scope new"]')`;
  // (the window opens on one of the computers, or on every one: from there to big-server's agents)
  await P.until(`(() => { const s = ${pick}, l = [...(s?.options ?? [])]; if (l.some((o) => o.value === "host" && o.textContent === "Every agent on big-server")) return true; const o = l.find((x) => x.textContent === "Every agent on big-server") ?? l.find((x) => x.value.startsWith("to ")); if (o) { s.value = o.value; s.dispatchEvent(new Event("change")); } return false; })()`, 8000);
  ok(await seen(`[...(${pick}?.options ?? [])].some((o) => o.textContent === "Project Sagebrush") && ![...${pick}.options].some((o) => /pj-/.test(o.textContent))`), "PJ-memory: a note for a project's agents: chosen by its name", await P.ev(`[...(${pick}?.options ?? [])].map((o) => o.textContent)`));
  // (…the clone window too, and an agent's request for one)
  const asked = await H1.tools.call(relay, "clone_agent", { reason: "Run them twice" });
  await P.navigate(`${origin}/agents/?speed=20&n=clone`);
  await P.until(`!!document.querySelector('${row(relay)}')`, 20_000); await press(row(relay));
  ok(await seen(`/in Sagebrush/.test(document.querySelector(".clq")?.innerText ?? "") && !/pj-/.test(document.querySelector(".clq").textContent)`), "PJ-clone: an agent asks for a clone: the card says the project's name", [asked, await P.ev(`document.querySelector(".clq")?.innerText`)]);
  await P.navigate(`${origin}/agents/?speed=20&n=narrow`);
  await P.until(`document.querySelectorAll("#threads .thost-name").length >= 5 && document.querySelectorAll("#threads .conn.on").length === 2`, 20_000);
  await P.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 2, mobile: true });
  await P.ev(`(document.body.classList.add("nav-open"), true)`); await sleep(500); await shot("narrow");
  ok(await P.ev(`[...document.querySelectorAll("#threads .thost, #threads .trow")].every((e) => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= innerWidth)`), "PJ-narrow: on a phone nothing is wider than the list");
  await windowOf(docs); await sleep(200); await shot("window-narrow");
  ok(await P.ev(`(() => { const r = ${D}.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && ${D}.scrollWidth <= ${D}.clientWidth + 1; })()`), "…and the window fits");
  await go("Cancel"); await shut();
  await P.send("Emulation.clearDeviceMetricsOverride"); await P.ev(`(document.body.classList.remove("nav-open"), true)`);

  // ---- a new chat: the name others will write to stands in the menu, and is the person's to change there
  {
    const NAME = `document.querySelector(".new-menu .new-name input")`, was = new Set(H1.messages.directory().map((a) => a.conversation));
    await press("#new"); await P.until(`!!${NAME}`);
    const stands = await P.ev(`${NAME}.value`), had = [...H1.messages.directory(), ...H2.messages.directory()].map((a) => a.handle);
    ok(/^agent-\d+$/.test(stands) && !had.includes(stands), "PJ-new-name: New chat shows the name it will have for messages, one that no other has", [stands, had]);
    await P.ev(`(${NAME}.value = "@Proofs", true)`); await item("On lite");
    await P.until(`!!document.querySelector("#editor textarea, #editor .cm-content")`); await P.ev(`(document.querySelector("#editor textarea, #editor .cm-content").focus(), true)`);
    await P.send("Input.insertText", { text: "Look at the proof of the lemma" }); await sleep(200); await press("#send-primary");
    const its = () => H1.messages.directory().find((a) => !was.has(a.conversation));
    ok(await until(() => its()?.handle === "proofs", 10_000) && await seen(`[...document.querySelectorAll("#threads .tas")].some((e) => e.textContent === "@proofs")`), "PJ-new-named: the one typed there is its name from the start, and the list says it", [its(), await list()]);
    // (named before its message reaches it: removed only once that has been answered)
    const id = its()?.conversation;
    ok(await until(() => answered(id) === 1, 15_000), "…and its message reaches it"); H1.chats.remove(id);
    await seen(`!document.querySelector('${row(id)}')`);
  }

  // ---- a new chat removed on its host while this page still makes it: what was written is back in the box, once, and
  //      what was typed for the next message with it; so it is after a reload.
  //      Sent again it goes at the first press, also where the name it had in a project is used up by the one removed
  for (const [when, verb, named] of [["as its messages are read", "chat.events"], ["before they are", "chat.list"], ["in a project, by a name of its own", "chat.events", "lemma"]]) {
    const words = `Compare both proofs ${verb} ${named ?? ""}`.trim(), next = "and then the third", was = new Set(H1.chats.list().map((c) => c.id)), call = VerbTable.prototype.call;
    const made = () => H1.chats.list().filter((c) => !was.has(c.id)), errors = P.errors.length;
    // (the box shows a text's paragraphs one by one, the one being written in a field)
    const box = `[...document.querySelectorAll("#editor .mb-block, #editor textarea")].map((e) => e.value ?? e.innerText).join(" ").replace(/\\s+/g, " ").trim()`;
    const caret = async () => { await P.until(`!!document.querySelector("#editor textarea, #editor .mb-block")`); await P.ev(`(() => { const e = document.querySelector("#editor"); (e.querySelector("textarea") ?? (e.querySelector(".mb-block").click(), e.querySelector("textarea"))).focus(); return true; })()`); };
    let gone = null, go2 = null;
    VerbTable.prototype.call = async function (name, raw, ctx) {
      if (!gone && name === verb && made().length) { gone = made()[0].id; await new Promise((f) => { go2 = f; }); }
      return call.call(this, name, raw, ctx);
    };
    try {
      await press("#new"); await P.until(`!!document.querySelector(".new-menu .new-name input")`); await item("On lite"); await caret();
      const call1 = async (name) => {
        await P.ev(`(document.querySelector("#threads .thread.on").parentElement.querySelector(".thread-more").click(), true)`); await item("Name and project…"); await P.until(`!!${D}`);
        await fill("Project", "Sagebrush"); await fill("Name for messages", name); await go(); await shut();
      };
      if (named) { await call1(named); await caret(); }
      await P.send("Input.insertText", { text: words }); await sleep(200); await press("#send-primary");
      ok(await until(() => go2, 10_000), "a new chat is being made", gone);
      await caret(); await P.send("Input.insertText", { text: next }); await sleep(200);
      H1.chats.remove(gone); await sleep(300); go2();
      const both = `((b) => b.split(${JSON.stringify(words)}).length === 2 && b.split(${JSON.stringify(next)}).length === 2)(${box})`;
      ok(await seen(both) && P.errors.length === errors, `PJ-new-removed: a new chat removed on its host ${when}: its message is back in the box, with what was typed since`, [await P.ev(box), await P.ev(`document.querySelector("dialog[open] textarea")?.value`), P.errors.slice(errors)]);
      const its = await P.ev(`document.querySelector("#threads .thread.on").dataset.thread`);
      if (verb === "chat.events") {
        await sleep(600); await P.navigate(`${origin}/agents/?ui=next&speed=20&n=${verb}${named}`); await P.until(`document.querySelectorAll("#threads .conn.on").length === 2`, 20_000);
        ok(await seen(`!!document.querySelector('${row(its)}')`), "…in the list after a reload", await list()); await press(row(its));
        ok(await seen(both), "…with both in its box", [await P.ev(box), await list()]);
      } else ok(await P.ev(`document.querySelector("#toast").textContent.startsWith("Not sent: ")`), "…and it says that it wasn't sent", await P.ev(`document.querySelector("#toast").textContent`));
      if (named) {
        // (a name the person gives it since is theirs: one that another agent there has is refused, as ever)
        await call1("tests"); await press("#send-primary");
        ok(await seen(`/^Not sent: another agent is @tests already/.test(document.querySelector("#toast").textContent) && ${both}`) && !H1.messages.directory().some((a) => a.handle === "tests-2"), "PJ-new-removed-other: another name given to it since, which an agent there has: said, no other taken, and the words stay", [await P.ev(`document.querySelector("#toast").textContent`), H1.messages.directory()]);
        await call1(named);
      }
      await press("#send-primary");
      ok(await until(() => made().length === 1 && answered(made()[0].id) === 1, 15_000) && H1.chats.get(made()[0].id).after(0, 1000).filter((e) => e.params.event?.type === "turn_started").length === 1
        && await seen(`${box} === "" && document.querySelectorAll("#log .user").length === 1 && ((t) => t.includes(${JSON.stringify(words)}) && t.includes(${JSON.stringify(next)}))(document.querySelector("#log .user").innerText)`), "…and sent again it makes one chat, with one message in it", [made(), await P.ev(box), await P.ev(`document.querySelector("#log")?.innerText.slice(0, 300)`)]);
      if (named) ok(H1.messages.handleOf(made()[0]?.id) === `${named}-2` && H1.messages.tagsOf(made()[0]?.id).join() === SB && await seen(`document.querySelector("#toast").textContent === ${JSON.stringify(`Its agent is called @${named}-2: @${named} was the name of the chat that is gone.`)}`), "PJ-new-removed-name: it's in its project, by the next name, and the page says so", [H1.messages.directory(), await P.ev(`document.querySelector("#toast").textContent`)]);
      else ok(await P.ev(`document.querySelector("#toast").hidden || !/Not sent/.test(document.querySelector("#toast").textContent)`), "…and nothing says any more that it wasn't sent", await P.ev(`document.querySelector("#toast").textContent`));
    } finally { VerbTable.prototype.call = call; }
    for (const c of made()) { H1.chats.remove(c.id); await seen(`!document.querySelector('${row(c.id)}')`); }
  }

  // ---- the same with the name still on its way, used up further on, that of the chat's own title, and with words refused after
  {
    const call = VerbTable.prototype.call, was = new Set(H1.chats.list().map((c) => c.id)), made = () => H1.chats.list().filter((c) => !was.has(c.id));
    const said = () => P.ev(`document.querySelector("#toast").hidden ? "" : document.querySelector("#toast").textContent`), says = (t, ms) => seen(`!document.querySelector("#toast").hidden && document.querySelector("#toast").textContent.includes(${JSON.stringify(t)})`, ms);
    const nextName = (a, b) => `Its agent is called @${b}: @${a} was the name of the chat that is gone.`;
    const caret = async () => { await P.until(`!!document.querySelector("#editor textarea, #editor .mb-block")`); await P.ev(`(() => { const e = document.querySelector("#editor"); (e.querySelector("textarea") ?? (e.querySelector(".mb-block").click(), e.querySelector("textarea"))).focus(); return true; })()`); };
    const named = async (name) => {
      await P.ev(`(document.querySelector("#threads .thread.on").parentElement.querySelector(".thread-more").click(), true)`); await item("Name and project…"); await P.until(`!!${D}`);
      await fill("Project", "Sagebrush"); await fill("Name for messages", name); await go(); await shut();
    };
    /** a new chat with these words in its box, not sent */
    const begin = async (name, words, title) => {
      await press("#new"); await P.until(`!!document.querySelector(".new-menu .new-name input")`);
      await item("On lite"); await named(name);
      if (title) {
        await P.ev(`(document.querySelector("#threads .thread.on").parentElement.querySelector(".thread-more").click(), true)`); await item("Rename"); await P.until(`!!document.querySelector("#threads input")`);
        await P.ev(`(() => { const i = document.querySelector("#threads input"); i.value = ${JSON.stringify(title)}; i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); return true; })()`); await seen(`!document.querySelector("#threads input")`);
      }
      await caret(); await P.send("Input.insertText", { text: words }); await sleep(200);
      return P.ev(`document.querySelector("#threads .thread.on").dataset.thread`);
    };
    /** the next call of `verb` waits, before its host does it or (`after`) once it has: let go with what this gives */
    const holds = (verb, after = false) => { const h = { on: false, go: null }; VerbTable.prototype.call = async function (name, ...x) {
      if (h.on || name !== verb) return call.call(this, name, ...x);
      h.on = true; const r = after ? await call.call(this, name, ...x) : null; await new Promise((f) => { h.go = f; }); return r ?? call.call(this, name, ...x);
    }; return h; };
    /** sent, and its chat removed on its host while that one waits */
    const removed = async (verb, after) => { const h = holds(verb, after); await press("#send-primary"); const at = await until(() => h.go, 10_000); for (const c of made()) H1.chats.remove(c.id); await sleep(300); h.go?.(); VerbTable.prototype.call = call; return at && says("Not sent: "); };
    const one = (name) => until(() => made().length === 1 && answered(made()[0].id) === 1 && H1.messages.handleOf(made()[0].id) === name, 10_000), clear = async () => { for (const c of made()) { H1.chats.remove(c.id); await seen(`!document.querySelector('${row(c.id)}')`); } };
    try {
      for (const reload of [false, true]) {
        const name = reload ? "delta" : "gamma", id = await begin(name, `Removed as it's named ${name}`);
        ok(await removed("messages.set", true), "a new chat is removed once it has its name, before the page hears of that", await said());
        if (reload) { await sleep(600); await P.navigate(`${origin}/agents/?ui=next&speed=20&n=${name}`); await P.until(`document.querySelectorAll("#threads .conn.on").length === 2 && !!document.querySelector('${row(id)}')`, 20_000); await press(row(id)); await caret(); }
        await press("#send-primary");
        ok(await one(`${name}-2`) && await says(nextName(name, `${name}-2`)), `PJ-new-removed-unheard: …sent again it goes at one press, by the next name${reload ? ", after a reload too" : ""}`, [H1.messages.directory(), await said()]);
        await clear();
      }
      {
        for (let n = 2; n <= 14; n++) { const c = chat(H1, "for a number"); H1.messages.setAgent(c, { handle: `sigma-${n}`, tags: [SB] }); H1.chats.remove(c); }
        await begin("sigma", "Many went before it"); await removed("chat.events"); await press("#send-primary");
        ok(await one("sigma-15") && await says(nextName("sigma", "sigma-15")), "PJ-new-removed-numbers: with a dozen numbers used up, it gets the first that's free", [H1.messages.directory(), await said()]); await clear();
      }
      {
        await begin("kappa", "Called by its title", "Kappa"); await removed("chat.events");
        // (asked once the page's list has the chat, with the name its host gave it)
        const h = holds("messages.set"); await press("#send-primary"); await until(() => h.go, 10_000); const by = H1.messages.handleOf(made()[0]?.id); await seen(`!!document.querySelector('${row(made()[0]?.id)}')`, 1500); await sleep(500); h.go?.(); VerbTable.prototype.call = call;
        ok(await one("kappa-2") && await says(nextName("kappa", "kappa-2")), "PJ-new-removed-title: the name that its host gave it by its title is its own: it keeps that one", [by, H1.messages.directory(), await said()]); await clear();
      }
      {
        // (its host takes no messages for a moment, once the chat has its next name)
        await begin("omega", "Refused for a moment"); await removed("chat.events"); VerbTable.prototype.call = async function (name, ...x) { return name === "chat.send" ? { error: { code: -32000, message: "restarting" } } : call.call(this, name, ...x); }; await press("#send-primary");
        ok(await says("restarting"), "sent again as its host takes nothing for a moment: said", await said());
        VerbTable.prototype.call = call; await caret(); await press("#send-primary");
        ok(await one("omega-2") && await says(nextName("omega", "omega-2")) && !/Not sent/.test(await said()), "PJ-new-removed-paused: …once it goes, the page says its name, and no more that it wasn't sent", [H1.messages.directory(), await said()]); await clear();
      }
      {
        // (two of them refused by the same words: the one that goes takes only its own line away)
        const NO = "Not sent: another agent is @tests already", a = await begin("tests", "The first of two"); await press("#send-primary"); await says(NO); await sleep(300);
        await named("rho"); const h = holds("chat.send"); await press("#send-primary"); await until(() => h.go, 10_000);
        const b = await begin("tests", "The second of two"); await P.ev(`([...document.querySelector("#toast").children].forEach((x) => (x.dataset.before = "1")), true)`); await press("#send-primary");
        const at = await seen(`[...document.querySelector("#toast").children].some((x) => !x.dataset.before && x.textContent.startsWith(${JSON.stringify(NO)}))`); h.go?.(); VerbTable.prototype.call = call;
        ok(at && await until(() => made().some((c) => H1.messages.handleOf(c.id) === "rho" && answered(c.id) === 1), 10_000) && (await sleep(400), (await said()).startsWith(NO)), "PJ-new-line-of-another: a chat that goes takes no other chat's line away", [a, b, await said(), H1.messages.directory()]);
        await clear(); if (await P.ev(`!!document.querySelector('${row(b)}')`)) { await P.ev(`(document.querySelector('${row(b)}').parentElement.querySelector(".thread-more").click(), true)`); await item("Delete"); await seen(`!document.querySelector('${row(b)}')`); }
      }
    } finally { VerbTable.prototype.call = call; for (const c of made()) H1.chats.remove(c.id); }
  }

  // (one named and not written in yet: it's there still as another is shown)
  {
    const NAME = `document.querySelector(".new-menu .new-name input")`;
    await press("#new"); await P.until(`!!${NAME}`); await P.ev(`(${NAME}.value = "later-on", true)`); await item("On lite");
    await P.until(`!!document.querySelector("#threads .thread.on")`); const id = await P.ev(`document.querySelector("#threads .thread.on").dataset.thread`);
    await press(row(docs)); await sleep(500);
    ok(id.startsWith("host-") && await P.ev(`!!document.querySelector('${row(id)}')`), "PJ-named-unsent: a new chat that was given a name stays in the list as another is opened", [id, await list()]);
    await P.ev(`(document.querySelector('${row(id)}').parentElement.querySelector(".thread-more").click(), true)`); await item("Delete"); await seen(`!document.querySelector('${row(id)}')`);
  }

  // ---- taken out of the lists, once it's empty
  const hid = (await H2.tools.call(other, "memory_write", { kind: "fact", description: "The kernels need 8 GB", scope: `group:${CC}` })).text;
  for (const id of [other, loose]) { await windowOf(id); await fill("Project", "None"); await go(); await shut(); }
  ok(await seen(`document.querySelectorAll('${sec(CC)} ~ .trow').length >= 0 && !!document.querySelector('${sec(CC)}')`) && await until(() => !H2.messages.tagsOf(other).length), "PJ-out: taken out of its project: back on its host", await list());
  await windowOf(docs); await P.ev(`(${D}.querySelector(".pj-others input").checked && ${D}.querySelector(".pj-others input").click(), true)`); await go(); await shut();
  await press(`${sec(CC)} .thread-more`); await item("Remove");
  ok(await seen(`!document.querySelector('${sec(CC)}')`) && await until(() => names(H2).find((p) => p.id === CC)?.gone) && [...H2.memory.all()].some((n) => n.scope === `group:${CC}`), "PJ-remove: an empty one removed: gone from the list, its notes where they were", [names(H2), hid]);

  // ---- the classic page
  // (the classic page keeps its chats in a record of its own: one there that was put in a project)
  const old = await P.ev(`(() => { const had = localStorage.getItem("sagebrush-agents-preview-v1"); localStorage.setItem("sagebrush-agents-preview-v1", JSON.stringify({ current: "t-old", threads: [{ id: "t-old", title: "My notes", named: true, project: "${SB}", entries: [], artifacts: [], applied_seq: 0 }] })); return had; })()`);
  await P.navigate(`${origin}/agents/?ui=classic&speed=20`);
  ok(await seen(`[...document.querySelectorAll("#threads .thread")].some((x) => x.textContent.includes("My notes"))`, 15_000), "PJ-classic: the classic page, which has no projects, lists it too", await P.ev(`document.querySelector("#threads")?.innerText`));
  await P.ev(`(${old === null ? 'localStorage.removeItem("sagebrush-agents-preview-v1")' : `localStorage.setItem("sagebrush-agents-preview-v1", ${JSON.stringify(old)})`}, true)`);
  await P.navigate(`${origin}/agents/?ui=next&speed=20&n=next`); await P.until(`document.querySelectorAll("#threads .conn.on").length === 2`, 20_000);

  // ---- signed out
  await P.until(`!!document.querySelector("#acctslot .sbacct-btn")`); await press("#acctslot .sbacct-btn");
  await P.until(`[...document.querySelectorAll(".sbacct-menu button, #acctslot [role=menuitem]")].some((b) => b.textContent === "Sign out")`);
  await P.ev(`([...document.querySelectorAll(".sbacct-menu button, #acctslot [role=menuitem]")].find((b) => b.textContent === "Sign out").click(), true)`);
  // (it says first what goes from this browser)
  await P.until(`[...document.querySelectorAll("dialog[open] button")].some((b) => b.textContent === "Sign out")`);
  await P.ev(`([...document.querySelectorAll("dialog[open] button")].find((b) => b.textContent === "Sign out").click(), true)`);
  ok(await seen(`(localStorage.getItem("sb-hosts-v1") ?? "[]") === "[]" && localStorage.getItem("sb-projects-v1") === null && !/Sagebrush/.test(document.querySelector("#threads").textContent)`) && !(await P.ev(`JSON.stringify([localStorage.getItem("sb-side-order"), localStorage.getItem("sb-side-folded")])`)).includes("project:"), "PJ-signed-out: signed out: no project's name is left in this browser", await list());
  ok(!P.errors.length, "PJ-errors: no error on the page", P.errors);
} catch (e) { ok(false, `it ran to its end: ${e.stack}`); }
await B.close(); H1.stop(); H2.stop(); site.stop(true); dist.kill();
done();
